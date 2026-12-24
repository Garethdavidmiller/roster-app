// @ts-check
/**
 * calendar-overrides.js — the Calendar's Firestore override cache: its reads, its access gate and its write
 * ordering. `rosterOverridesCache`, the fetched-month claims, the read ticket (`answerStillWanted`), the months
 * this device has read whole (`WHOLE_MONTHS`), when the server last answered each (`monthAnsweredAt`), and the
 * legend's month types.
 *
 * Does NOT own: rendering, or member selection. docs/CALENDAR_DATA.md numbers the invariants argued here.
 */

import { db, collection, query, where, getDocs, getDocsFromCache, COLLECTIONS } from './firebase-client.js';
import { isAccessFailure as _isAccessFailure } from './claim-retry.js';
import { getBaseShift, isNightShift } from './roster-data.js';
import { formatISO, isSunday } from './date-format.js';
import { reconcileRangeIntoCache, collectOverrideRecords, isBeforeMemberStart, isOtherValue, isChristmasOrBoxingDay } from './override-utils.js';
import { isChristmasLeaveDay, resolveDayShift } from './christmas-leave.js';
import { noteKnowledge, noteCheckFailed, knowledgeOf, forget as forgetKnowledge } from './calendar-data-state.js';
import { hasCalendarAccess, grantNumber, setCalendarAccess, onCalendarAccess } from './calendar-access-state.js';
import { lsGet, lsSet } from './ls.js';
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

/** The error code of a month read answered by the OFFLINE CACHE. */
export const SERVED_FROM_CACHE = 'served-from-cache';

/**
 * The error code of a read whose answer lands after its access has gone or been replaced. A caller must STAND DOWN
 * on it: it is neither a failure to report nor, above all, a success to record.
 */
export const READ_SUPERSEDED = 'read-superseded';

// Keyed "memberName|YYYY-MM-DD".
export const rosterOverridesCache = new Map();

// ── THE ACCESS GATE (CALENDAR_DATA.md 3) ──
// Every read here refuses until Calendar access is held: a SECOND gate beside the coordinator's, which is only call
// ORDER. It exists for `getDocsFromCache`: the rules run on the SERVER, so yesterday's grant leaves fifty
// colleagues' leave and absences in IndexedDB for the next person at a shared device.
// Deliberately NOT wired to `calendarAccessReady`: the gate would depend on the promise a bypass avoids, and pull
// Firebase into a Node-tested module. THE ANSWER IS NOT KEPT HERE: calendar-access-state.js holds the ONE copy
// (CALENDAR_DATA.md 21) and the grant number.

// A GRANT IS A FRESH START, AND A SHUT FORGETS. Told by the state on every write, so no route has to remember.
onCalendarAccess(({ open }) => {
    // A GRANT (CALENDAR_DATA.md 4): months claimed before access was lost would still be claimed after it returns,
    // every `ensureOverridesCached` would no-op, and, their knowledge forgotten below, the Calendar would wait for
    // ever. EVERY grant, one over an open Calendar included: the grant number has moved, so no read still out can
    // settle the months it claimed. The FIRST LOAD's hold on its months goes too, or a Calendar re-granted under a
    // hung first load says "Checking this month" until that read settles.
    if (open) { fetchedMonths.clear(); _settledAt.clear(); _failureRepainted.clear(); _monthOwner.clear(); _recheckOwed.clear(); _answeredAt.clear(); _initialFetchInProgress = false; }
    // A SHUT FORGETS WHAT EVERY MONTH WAS KNOWN TO BE. Otherwise a month read under the old grant could be drawn as
    // current after the next one, and stay current if the new grant's own read failed.
    else forgetKnowledge();
});

/**
 * Whether override reads are permitted now. No write goes with it: this module's one write is a refused read
 * shutting as it notices (`ensureOverridesCached`). @returns {boolean}
 */
export function hasOverrideAccess() { return hasCalendarAccess(); }

/**
 * Puts the lock card up (calendar-access.js → `handleAccessLost`) when a read is refused because ACCESS has gone.
 * Injected, because this module must not import the access layer it backs up. The SHUT itself is written here,
 * before the call.
 */
/** @type {(() => void)|null} */
let _onAccessLost = null;

/** @param {(() => void)|null} fn */
export function setOverrideAccessLostHandler(fn) { _onAccessLost = fn; }


const fetchedMonths        = new Set();
// Month key → when its last server read settled, or when the initial fetch pre-claimed it: what
// `releaseStaleMonths` measures age from.
/** @type {Map<string, number>} */
const _settledAt = new Map();
// Month key → when the SERVER last answered for it: the age of what the month SHOWS. Unlike `_settledAt`, never a
// claim time, and kept when a month is released for a re-read. The member's stored copy is stamped with it
// (calendar-snapshot.js → MAX_AGE_MS), so a page left open cannot re-stamp a month nobody has re-read.
/** @type {Map<string, number>} */
const _answeredAt = new Map();
// Months a failed check left drawn as a labelled saved copy. `releaseStaleMonths` hands them back however recent
// the failure, so the label clears itself when the page next comes into view with a connection.
/** @type {Set<string>} */
const _recheckOwed = new Set();
// Memoised getShiftTypesInMonth() results, keyed "memberName|year|month". EVERY write to rosterOverridesCache must
// clear it, or the legend serves a stale type set (an AL cell with no AL item).
const shiftTypesMonthCache = new Map();

// Keeps ensureOverridesCached() from a competing fetch while the initial 3-month load is in flight.
export let _initialFetchInProgress = false;

/** @param {boolean} v */
export function setInitialFetchInProgress(v) { _initialFetchInProgress = v; }

/**
 * Pre-claim months as fetched before awaiting: the initial 3-month fetch's guard against redundant reads.
 * @param {string[]} keys
 */
export function addFetchedMonths(keys) { const now = Date.now(); keys.forEach(k => { fetchedMonths.add(k); _settledAt.set(k, now); }); }

/**
 * Release a month so the next render retries it, and re-arm its failure repaint: a fresh attempt must be allowed to
 * report its outcome.
 * @param {string} key
 */
export function clearFetchedMonth(key) { fetchedMonths.delete(key); _settledAt.delete(key); _failureRepainted.delete(key); }

/**
 * Release the first load's months for a later read (its failure paths), EXCEPT a month with a read of its own still
 * out: that read settles the month, and releasing the claim under it would start a second one.
 * @param {string[]} keys
 */
export function releaseFirstLoadMonths(keys) { for (const key of keys) if (!_monthWaiters.has(key)) clearFetchedMonth(key); }

/**
 * When the server last answered for a month under this grant (`_answeredAt`), or undefined.
 * @param {string} key @returns {number|undefined}
 */
export function monthAnsweredAt(key) { return _answeredAt.get(key); }

/**
 * Release every SETTLED month older than `maxAgeMs`, so the next render re-reads it (CALENDAR_DATA.md 18): else a
 * shared PC or a resumed iPhone shows the morning's roster as current. A failed re-read keeps the grid as the
 * labelled saved copy. In-flight months are left, and nothing is released while the initial fetch runs. A month
 * whose last check failed over a saved copy is handed back WHATEVER ITS AGE, or "couldn't check for changes" stays
 * until Try again.
 * @param {number} maxAgeMs
 * @param {number} [now]
 * @returns {string[]} the month keys the next render should read again
 */
export function releaseStaleMonths(maxAgeMs, now = Date.now()) {
    if (_initialFetchInProgress) return [];
    // A Set: a month can be both stale and owed a re-check.
    /** @type {Set<string>} */
    const released = new Set();
    for (const key of [...fetchedMonths]) {
        // In flight. Reachable: the first load's retry re-claims its window over a month a navigation is reading.
        if (_monthWaiters.has(key)) continue;
        const at = _settledAt.get(key);
        if (at === undefined || now - at < maxAgeMs) continue;
        fetchedMonths.delete(key);
        _settledAt.delete(key);
        released.add(key);
    }
    // Not one claimed again since it failed: the retry already out will settle it.
    for (const key of _recheckOwed) if (!fetchedMonths.has(key)) released.add(key);
    _recheckOwed.clear();
    return [...released];
}

/**
 * Owe a re-check, on the next return to the page, to each of these months drawn as the SAVED COPY: for the first
 * load, whose failure releases its months unread.
 * @param {string[]} keys
 */
export function oweRecheck(keys) { keys.forEach(_oweIfSavedCopy); }

/**
 * A failed check owes a re-check where it left a saved copy on screen: the server's earlier answer, or this
 * device's cache when the FIRST check failed. A month with no copy has its failure panel and Try again.
 * @param {string} key
 */
function _oweIfSavedCopy(key) {
    if (_monthOwner.has(key) || knowledgeOf(key) === 'cached') _recheckOwed.add(key);
}

// ── The failed-month repaint, exactly once ──
// A withheld grid has to move from "Checking this month" to the failure panel, so the catch below must repaint, and
// unguarded that is a LOOP: the catch releases the month, the repaint renders, and `renderCalendar` fetches it
// again. So: one automatic second attempt per claim, then the panel's "Try again" (`clearFetchedMonth`, which
// re-arms this). Deliberately NOT the same flag as the release: one is whether we may fetch again, the other
// whether anyone still needs telling.
const _failureRepainted = new Set();

// Month key → the repaint callbacks waiting on its IN-FLIGHT read. Present only while a read that
// `ensureOverridesCached` started is out.
/** @type {Map<string, Set<Function>>} */
const _monthWaiters = new Map();

// Team View never writes the cache itself: it uses the shared month fetch, so there is ONE authoritative reconciler
// per month (CALENDAR_DATA.md 6).

/**
 * @param {number} year
 * @param {number} month - 0-indexed
 * @returns {string}
 */
export function monthKey(year, month) {
    return `${year}-${String(month + 1).padStart(2, '0')}`;
}

// ── WHO OWNS A MONTH'S CACHE ENTRY (CALENDAR_DATA.md 5) ──
// `reconcileRangeIntoCache` is AUTHORITATIVE for its range: right for one read, wrong for two that settle out of
// order, where a slow older read evicts what a newer one loaded. Ordering the RENDER without ordering the WRITE is
// half a fix, so every authoritative read takes a sequence number at ISSUE and may reconcile only months no NEWER
// read has written. PER MONTH, deliberately: a superseded three-month boot read still holds the only data for the
// other two.
let _readSeq = 0;
/** monthKey → the sequence number of the authoritative read that last wrote it. */
const _monthOwner = new Map();

// ── THE READ TICKET: one rule for "is this answer still wanted?" (CALENDAR_DATA.md 20) ──
// While a read is out, access can be lost, or lost and given back, or a later read of the month can answer first.
// So every read takes a TICKET when it is ISSUED (its grant and its place in the issue order), and whatever handles
// the outcome (a success, a failure, a time limit, a paint) asks `answerStillWanted` first. The first load's chip
// adds one question of its own: whether a newer attempt has begun (calendar-initial-fetch.js → `standing`).

/** @typedef {{ grant: number, seq: number }} ReadTicket */

/**
 * Take a ticket at the moment a read is issued.
 * @returns {ReadTicket}
 */
export function issueReadTicket() { return { grant: grantNumber(), seq: ++_readSeq }; }

/**
 * Is this ticket's answer still wanted? Only under the same grant and not shut since; never for `READ_SUPERSEDED`.
 * ONCE NO, ALWAYS NO (a shut is undone only by a new grant, with a new number), so any catch, timer or late paint
 * may ask and trust it.
 * @param {ReadTicket} ticket
 * @param {unknown} [err] the read's failure, when it failed
 * @returns {boolean}
 */
export function answerStillWanted(ticket, err) {
    return hasCalendarAccess() && ticket.grant === grantNumber()
        && /** @type {{ code?: string }|null|undefined} */ (err)?.code !== READ_SUPERSEDED;
}

// ── THE MONTHS THIS DEVICE HAS READ WHOLE ──
// An offline range read is answered from EVERY matching document in the device's Firestore cache, and the leave
// panel, Admin and the Pay Calculator fill that one MEMBER at a time. So a month the Calendar never loaded could be
// drawn for everybody from one member's rows, a colleague's leave missing. A month is a saved copy only where the
// Calendar's own every-member read of it once landed here.
// In localStorage, because the case is an OFFLINE OPEN. A sign-out clears neither this nor the Firestore cache:
// what keeps the next person from the cached rows is the access gate, not a wipe (DECISIONS.md → "The Calendar's
// offline cache survives a sign-out").
// A device with NO record names no month (owner decision): do not add a fallback that reads its rows as a copy. The
// cost is one "Couldn't check" panel on a long-idle device opened offline.
const WHOLE_MONTHS = 'myb_cal_whole_months';
/** How many months the record keeps, newest first: far beyond what the Calendar reads at once. */
const WHOLE_MONTHS_KEPT = 48;

/** The record. Missing or unreadable is an empty set, the cautious answer. @returns {Set<string>} */
function _wholeMonths() {
    const raw = lsGet(WHOLE_MONTHS);
    if (raw === null) return new Set();
    try { const a = JSON.parse(raw); return new Set(Array.isArray(a) ? a.filter(k => typeof k === 'string') : []); }
    catch { return new Set(); }
}

/** Record the months a server read has just answered whole. @param {string[]} keys */
function _noteHeldWhole(keys) {
    if (!keys.length) return;
    const whole = _wholeMonths();
    for (const key of keys) whole.add(key);
    lsSet(WHOLE_MONTHS, JSON.stringify([...whole].sort().reverse().slice(0, WHOLE_MONTHS_KEPT)));
}

/**
 * Whether a slice covers its whole month: the record must never call a month whole on part of it.
 * @param {{key: string, from: string, to: string}} s
 */
function _wholeSlice({ key, from, to }) {
    const y = Number(key.slice(0, 4)), m = Number(key.slice(5, 7)) - 1;
    return from === formatISO(new Date(y, m, 1)) && to === formatISO(new Date(y, m + 1, 0));
}

/**
 * Split a date range into per-month slices, each clamped to the range (ISO dates compare as strings). Exported as a
 * test seam.
 * @param {string} startStr @param {string} endStr
 * @returns {{key: string, from: string, to: string}[]}
 */
export function _monthSlices(startStr, endStr) {
    const out = [];
    let y = Number(startStr.slice(0, 4));
    let m = Number(startStr.slice(5, 7)) - 1;
    const endY = Number(endStr.slice(0, 4));
    const endM = Number(endStr.slice(5, 7)) - 1;
    // A malformed input must not spin; the app's widest real range is three months.
    for (let guard = 0; guard < 600 && (y < endY || (y === endY && m <= endM)); guard++) {
        const mStart = formatISO(new Date(y, m, 1));
        const mEnd   = formatISO(new Date(y, m + 1, 0));
        out.push({
            key:  monthKey(y, m),
            from: mStart > startStr ? mStart : startStr,
            to:   mEnd   < endStr   ? mEnd   : endStr,
        });
        if (++m > 11) { m = 0; y++; }
    }
    return out;
}

/**
 * Read every override in a date range from the server and populate the cache. Throws `SERVED_FROM_CACHE` when the
 * server did not answer. Documents with missing required fields are skipped and logged.
 * @param {string} startStr - 'YYYY-MM-DD' inclusive start
 * @param {string} endStr - 'YYYY-MM-DD' inclusive end
 * @param {ReadTicket} [ticket] - pass one only when taken a moment before, for the caller's own questions, never
 *   earlier: the order reads were STARTED in is what the month writes go by.
 */
export async function fetchOverridesForRange(startStr, endStr, ticket = issueReadTicket()) {
    // THROWS, where the cache read below returns false: a caller reaching the AUTHORITATIVE read without access has
    // an ordering bug, and the sync chip's error path is where it can be seen and retried. Resolving silently would
    // show the base roster as current.
    if (!hasCalendarAccess()) throw new Error('calendar-access-required');
    const q = query(
        collection(db, COLLECTIONS.overrides),
        where('date', '>=', startStr),
        where('date', '<=', endStr)
    );
    const snapshot = await getDocs(q);
    // THE ANSWER BELONGS TO THE GRANT THAT ASKED FOR IT (CALENDAR_DATA.md 20). It must not be written into a locked
    // Calendar, or over a month the new grant's own read has just FAILED for. THROWN, and before either branch
    // below (the cache-served one merges too), so no caller can record a success.
    if (!answerStillWanted(ticket)) {
        throw Object.assign(new Error('Override read outlived the access it was issued under'), { code: READ_SUPERSEDED });
    }
    // ANSWERED BY THE CACHE, NOT THE SERVER (CALENDAR_DATA.md 16): on a dead signal `getDocs` resolves from this
    // device's cache, a possibly stale or empty SUBSET. Reconciled authoritatively it would EVICT leave the device
    // held and mark the month current. So it is merged additively, then THROWN: the month is released for a retry
    // and recorded `cached`, or `error` if it held nothing.
    if (snapshot.metadata?.fromCache) {
        const held = collectOverrideRecords(snapshot);
        const whole = _wholeMonths();
        let painted = false, changed = false;
        for (const { key, from, to } of _monthSlices(startStr, endStr)) {
            if (_monthOwner.has(key)) continue;
            if (reconcileRangeIntoCache(rosterOverridesCache, held.filter(r => r.date >= from && r.date <= to), from, to, { authoritative: false })) changed = true;
            // A copy only where this device once held the month whole.
            painted = painted || (whole.has(key) && held.some(r => r.date >= from && r.date <= to));
        }
        // On what the merge CHANGED, not on whether the month may be called a copy: the rows are in the cache
        // either way, and a legend worked out before them is stale.
        if (changed) shiftTypesMonthCache.clear();
        throw Object.assign(new Error('Override read was served from the offline cache'), { code: SERVED_FROM_CACHE, painted });
    }
    if (snapshot.size >= 1900) console.warn('[Firestore] Override query returned', snapshot.size, 'docs — approaching practical limit. Consider archiving old overrides.');
    // This snapshot is the single source of truth for the range, so each date's winner is rebuilt from it ALONE,
    // never merged against the cache: a merge keeps a deleted higher-priority manual entry alive when only a
    // lower-priority import remains.
    const records = collectOverrideRecords(snapshot);
    // Month by month, only where this read is the newest to have landed. The records are sliced with the range
    // because `reconcileRangeIntoCache` stores EVERY winner it is handed, whatever range it evicts over.
    let wrote = false;
    const slices = _monthSlices(startStr, endStr);
    const answeredAt = Date.now();
    for (const { key, from, to } of slices) {
        if ((_monthOwner.get(key) || 0) > ticket.seq) continue;   // a read issued later owns this month
        _monthOwner.set(key, ticket.seq);
        reconcileRangeIntoCache(rosterOverridesCache, records.filter(r => r.date >= from && r.date <= to), from, to);
        _answeredAt.set(key, answeredAt);
        wrote = true;
    }
    if (wrote) shiftTypesMonthCache.clear();
    _noteHeldWhole(slices.filter(_wholeSlice).map(s => s.key));
}

/**
 * Paint from the LOCAL Firestore cache: phase 1 of the two-phase load (AUTH_AND_SESSIONS.md → "The two-phase load
 * (E1)"). It cannot beat the stored user's `accounts:lookup` (CALENDAR_DATA.md 10).
 * **It is not "no auth"**: a cache hit never consults the rules, so it is gated on Calendar access.
 * **Merged additively, never authoritative**: only the server read evicts.
 * Never throws: a cache miss is the normal empty state, never the sync chip's error.
 * **Which months it knows is reported PER MONTH** (`monthsWithRows`): only one with cached rows that this device
 * once held whole (`WHOLE_MONTHS`).
 * @param {string} startStr - 'YYYY-MM-DD' inclusive start
 * @param {string} endStr - 'YYYY-MM-DD' inclusive end
 * @param {string[]} [monthsWithRows] - filled with the month keys that had cached rows
 * @returns {Promise<boolean>} true if the cache produced anything that changed the display
 */
export async function fetchOverridesForRangeFromCache(startStr, endStr, monthsWithRows) {
    // THE ONE THAT MATTERS: this line, not firestore.rules, stops yesterday's overrides painting before today's
    // sign-in. False rather than a throw, because every caller treats "no access yet" as "no cache yet".
    if (!hasCalendarAccess()) return false;
    const ticket = issueReadTicket();
    try {
        const q = query(
            collection(db, COLLECTIONS.overrides),
            where('date', '>=', startStr),
            where('date', '<=', endStr)
        );
        const snapshot = await getDocsFromCache(q);
        // ASKED AGAIN WHEN THE ANSWER LANDS: the Calendar may have locked since.
        if (!answerStillWanted(ticket)) return false;
        if (snapshot.empty) return false;
        const records = collectOverrideRecords(snapshot);
        // Skip any month a SERVER read has written: `reconcileRangeIntoCache` ranks records only against each
        // OTHER, so a late local snapshot could overwrite a fresher server record. It checks ownership without
        // CLAIMING it, on purpose: a server read still in flight must not find its month taken, or its eviction,
        // the only thing that removes a deleted override, would be skipped.
        let changed = false;
        const whole = _wholeMonths();
        for (const { key, from, to } of _monthSlices(startStr, endStr)) {
            if (_monthOwner.has(key)) continue;
            const slice = records.filter(r => r.date >= from && r.date <= to);
            if (slice.length && whole.has(key)) monthsWithRows?.push(key);
            if (reconcileRangeIntoCache(rosterOverridesCache, slice, from, to,
                    { authoritative: false })) changed = true;
        }
        if (changed) shiftTypesMonthCache.clear();
        return changed;
    } catch {
        return false;   // no cache yet, or storage unavailable: phase 2 does the real work
    }
}

/**
 * Ensure a month's overrides are in the cache; a no-op if already fetched. Calls renderFn() when the read SETTLES:
 * on success and, once per claim, on failure too, since a failed month withholds the grid.
 * EVERY caller is called back: one arriving while the month is in flight joins it. The renderFn decides what to
 * repaint; it must not assume the screen is still the one that asked.
 * @param {number} year
 * @param {number} month - 0-indexed
 * @param {Function} [renderFn]
 */
export async function ensureOverridesCached(year, month, renderFn) {
    // BEFORE claiming the month, or a navigation while locked would mark it fetched and the real read after
    // unlocking be skipped. INSURANCE: no test fails without it, because the refused read also stands down and a
    // grant clears every claim. Kept as the one layer that depends on neither.
    if (!hasCalendarAccess()) return;
    const key = monthKey(year, month);
    if (fetchedMonths.has(key)) {
        // In flight: join it. Settled, or pre-claimed by the initial fetch (which repaints itself): nothing to wait
        // for.
        if (renderFn) _monthWaiters.get(key)?.add(renderFn);
        return;
    }
    fetchedMonths.add(key);
    _recheckOwed.delete(key);   // this read IS the re-check
    // Taken here and handed to the read, so the catch asks about the very read that failed.
    const ticket = issueReadTicket();
    // Which server answer this device held when this read was issued (0: none). Still the same when the read fails:
    // nothing newer has landed.
    const ownerAtIssue = _monthOwner.get(key) || 0;
    /** @type {Set<Function>} */
    const waiters = new Set(renderFn ? [renderFn] : []);
    _monthWaiters.set(key, waiters);
    // Only this read's own set: a re-grant can start a newer read of the month under it.
    const settle = () => { if (_monthWaiters.get(key) === waiters) _monthWaiters.delete(key); };
    try {
        const startStr = formatISO(new Date(year, month, 1));
        const endStr   = formatISO(new Date(year, month + 1, 0));
        await fetchOverridesForRange(startStr, endStr, ticket);
        // Recorded here, the one place that can tell a settled server read from a cache hit.
        noteKnowledge(key, 'authoritative');
        _settledAt.set(key, Date.now());
    } catch (err) {
        settle();
        // No longer wanted: nothing is recorded against a Calendar locked since, and the grant holding it now reads
        // the month for itself.
        if (!answerStillWanted(ticket, err)) return;
        const knownBefore = knowledgeOf(key);   // whether this failure changes it decides the repaint, below
        fetchedMonths.delete(key);  // allow a retry
        _settledAt.delete(key);     // a later re-claim's age starts afresh
        if (_monthOwner.has(key)) {
            // THIS DEVICE HOLDS THE SERVER'S EARLIER ANSWER, AND THE RE-CHECK FAILED (CALENDAR_DATA.md 18): the
            // grid stays as the labelled saved copy, never current, ONLY where this failure is the newest news. A
            // slow, superseded failure must not un-confirm a month another read has since answered.
            if ((_monthOwner.get(key) || 0) === ownerAtIssue) noteCheckFailed(key);
            // A month forgotten for "Try again" comes back as the saved copy too: pressing the button must not cost
            // the member the grid they had.
            noteKnowledge(key, 'cached');
        } else {
            // A cache-served read that held this month's records is the labelled last-known grid; anything else is
            // `error`, which earns a Retry where `unknown` waits.
            noteKnowledge(key, /** @type {{ code?: string }|null|undefined} */ (err)?.code === SERVED_FROM_CACHE && /** @type {any} */ (err).painted ? 'cached' : 'error');
        }
        // ACCESS GONE, not a network blip. Without this a revoked or disabled account (a password reset revokes
        // every device's tokens) would draw its next month from the base roster, a shift they are not working, with
        // nothing saying so. The initial fetch has the same recovery; month navigation and Team View come through
        // HERE.
        if (_onAccessLost && _isAccessFailure(err)) {
            setCalendarAccess(false);   // shut before anything can repaint from the cache: the ONE write, so the documents shut with it
            try { _onAccessLost(); } catch (e) { console.error('[Calendar] access-lost handler failed', e); }
            return;
        }
        _oweIfSavedCopy(key);   // ask again when the page comes back
        console.error('[Firestore] Failed to fetch overrides for', key, err);
        // Once per claim (`_failureRepainted`), AND WHENEVER THIS FAILURE CHANGED WHAT THE MONTH IS KNOWN TO BE:
        // else a slow superseded failure could spend the one repaint, and the real failure after it take "current"
        // away and not say so. No loop: between two successes a month's knowledge can change only a few times.
        if (knowledgeOf(key) !== knownBefore || !_failureRepainted.has(key)) { _failureRepainted.add(key); _repaintWaiters(waiters); }
        return;
    }
    settle();
    _failureRepainted.delete(key);   // a later failure of this month is news again
    // Deliberately OUTSIDE the try: a callback throwing mid-render must not be logged as a fetch failure or un-mark
    // the month.
    _repaintWaiters(waiters);
}

/**
 * Call every waiter of a settled month read; one that throws must not stop the rest. @param {Set<Function>} waiters
 */
function _repaintWaiters(waiters) {
    for (const fn of waiters) {
        try { fn(); } catch (e) { console.error('[Calendar] repaint after a month read failed', e); }
    }
}

/**
 * The shift types drawn in the member's month, which updateLegend() shows and hides its items by. Memoised.
 * @param {TeamMember} member
 * @param {number} year
 * @param {number} month - 0-indexed
 * @param {Map<string, any>|null} [snapshot] the member's stored copy of the month (day → record), where the grid
 *   draws it
 * @returns {Set<string>}
 */
export function getShiftTypesInMonth(member, year, month, snapshot = null) {
    const cacheKey = `${member.name}|${year}|${month}`;
    // A month drawn from the STORED COPY is read from it and kept out of the memo: the copy is not what the server
    // said, and the live answer must not inherit it.
    if (!snapshot && shiftTypesMonthCache.has(cacheKey)) return shiftTypesMonthCache.get(cacheKey);

    const types = new Set();
    const days  = new Date(year, month + 1, 0).getDate();

    for (let day = 1; day <= days; day++) {
        const date      = new Date(year, month, day);
        const baseShift = getBaseShift(member, date);
        const dateStr   = formatISO(date);
        const ov = isBeforeMemberStart(member, date) ? null
            : snapshot ? snapshot.get(dateStr) ?? null : rosterOverridesCache.get(`${member.name}|${dateStr}`);
        // The renderer's and Team View's own ladder, so the legend cannot drift from them (e.g. light 'AL' from a
        // legacy Sunday AL override).
        const { shift } = resolveDayShift(ov, baseShift, isSunday(dateStr), isChristmasLeaveDay(member, date), isChristmasOrBoxingDay(dateStr));
        if (shift === 'SPARE') types.add('SPARE');
        else if (shift === 'RDW')  types.add('RDW');
        else if (shift === 'AL')   types.add('AL');
        else if (shift === 'SICK') types.add('SICK');
        else if (isOtherValue(shift)) types.add('OTHER');
        // A day drawn as a NIGHT (the renderer's `night-shift` class). A member with a `permanentShift` is drawn
        // all Early or Late, so never.
        else if (isNightShift(shift) && member.permanentShift !== 'early' && member.permanentShift !== 'late') types.add('NIGHT');
    }

    if (!snapshot) shiftTypesMonthCache.set(cacheKey, types);
    return types;
}
