// @ts-check
/**
 * admin-override-store.js — WHAT ADMIN HAS, HOW IT GETS IT, AND WHAT IT SAYS WHILE GETTING IT: the override
 * cache, what it knows, the Firestore reads that fill it, and the states those reads put on screen.
 *
 * ── THE CLERKS' ALLOWANCES ARE KNOWN, BEING READ, OR UNCHECKED — AND A SAVE ASKS WHICH ──
 * Every load reads the stored allowances beside the records (al-allowance-read.js, at most 1.5 s). Unread
 * figures once left the code's figure standing silently, so a stored LOWER figure let a booking go over with
 * no bar. The page keeps `allowanceFiguresState` (al-allowance-state.js, shared with the Calendar's leave
 * panel) from the LATEST read to settle: 'loaded', 'checking', 'stale' (failed after an earlier one landed),
 * else 'unchecked'. A save waits for one still out, bounded (`whenAllowanceFigures`), and checks figures it
 * has not got only by warning (`projectAlOverage`'s `figuresUnchecked`); every settled read is announced
 * (`onAllowanceFiguresSettled`) so an over-allowance bar is re-checked.
 * STALE IS NOT LOADED: a figure the clerks have since LOWERED must not be trusted because a refresh failed.
 * The last known figure is kept and drawn (offline-first) but said to be as last checked
 * (`allowanceFiguresHeld`), and a save counts it unchecked until a read lands.
 *
 * ── THE RENDERERS ARE INJECTED, AND THAT IS WHAT KEEPS IT ACYCLIC ── A load repaints the table, week grid
 * and banners, which live in `admin-overrides.js` and `admin-app.js`; importing them would be a cycle
 * (`import-graph.test.mjs`), so they arrive through `initOverrideStore`.
 *
 * ── THREE THINGS HERE ARE EASY TO GET WRONG AND SILENT WHEN THEY ARE ──
 *   · **The in-flight guard is keyed by the QUERY** — one shared flight left a member selected during
 *   another's load never fetched ("Loading…" for ever, and "no saved changes").
 *   · **A CAPPED collection read is not a complete one.** It covers the list (with a banner), never a write.
 *   See `admin-override-coverage.js`.
 *   · **Waiting and stuck are different states.** A failed load shown as "Loading…" is a false claim, in the
 *   patient direction.
 *
 * Tests: `admin-override-store.test.mjs`, `admin-overrides.test.mjs` (the write gates),
 * `e2e/admin-saves.spec.js` (which query runs).
 */

import { db, collection, query, where, orderBy, limit, getDocs, getDoc, doc, runTransaction, writeBatch, whenOwnWritesSentFor, COLLECTIONS } from './firebase-client.js';
import { sessionReady } from './session.js';
import { manualOverrideId } from './override-id.js';
import { withOutrankedManualCopies } from './override-utils.js';
import { sameOverrideRecord, overrideFromSnapshot } from './override-compare.js';
import { unconfirmedWriteLine, failureAdvice, NO_SERVER_CODES as NO_SERVER } from './claim-retry.js';
import { emptyCoverage, withMember, withAll, hasAuthorityFor, coversEveryone, replaceMemberSlice, mergeCappedRead } from './admin-override-coverage.js';
import { ADMIN_YEARS } from './al-allowance-read.js';
import { retryButtonHtml } from './admin-period-dates.js';
import { unreadListHtml } from './admin-saved-changes-render.js';
import { readAllowances, allowanceState, allowanceHeld, whenAllowanceKnown, onAllowanceSettled, scopeKey } from './al-allowance-state.js';

/** @type {any[]} The cache itself. */
let _allOverrides = [];

// ── THE STORED ALLOWANCES' STATE (header) ────────────────────────────────────
// Kept by al-allowance-state.js, the one account the Calendar's leave panel keeps too. Admin's scope is every
// member's years in one read, so these are that account asked about that scope.
const ADMIN_SCOPE = Object.freeze({ years: [...ADMIN_YEARS] });

/** What this page knows of the clerks' allowances — al-allowance-state.js's four states. Only 'loaded' may be
 *  trusted by a save. @returns {import('./al-allowance-state.js').AllowanceState} */
export const allowanceFiguresState = () => allowanceState(ADMIN_SCOPE);

/** @returns {boolean} Does the page hold figures a read landed this visit — the clerks' as last checked, whatever came since? */
export const allowanceFiguresHeld = () => allowanceHeld(ADMIN_SCOPE);

/** Wait for an allowances read still out — at most `maxMs` — and answer what is known then. Never rejects.
 *  @param {number} [maxMs] @returns {Promise<import('./al-allowance-state.js').AllowanceState>} */
export const whenAllowanceFigures = (maxMs) => whenAllowanceKnown(ADMIN_SCOPE, maxMs);

/** Call `fn` each time an allowances read settles, landed or failed — the over-allowance bar's re-check. @param {() => void} fn */
export function onAllowanceFiguresSettled(fn) {
    const key = scopeKey(ADMIN_SCOPE);
    onAllowanceSettled((settledKey) => { if (settledKey === key) fn(); });
}

// ── INJECTED RENDERERS ────────────────────────────────────────────────────────
/** @type {() => void} */            let _renderTable    = () => {};
/** @type {() => void} */            let _renderWeekGrid = () => {};
/** @type {() => boolean} */         let _holdsWork = () => false;
/** @type {() => void} */            let _onAfterLoad    = () => {};

/**
 * @param {object} deps
 * @param {() => void} deps.renderTable
 * @param {() => void} deps.renderWeekGrid
 * @param {() => boolean} deps.holdsWork  the admin has work on the week grid: staged rows, or the bulk bar's ticks and type
 * @param {() => void} deps.onAfterLoad  refreshes the AL/absence banners after a load
 * @returns {void}
 */
export function initOverrideStore({ renderTable, renderWeekGrid, holdsWork, onAfterLoad }) {
    _renderTable    = renderTable;
    _renderWeekGrid = renderWeekGrid;
    _holdsWork = holdsWork;
    _onAfterLoad    = onAfterLoad;
}

// ── INITIAL-LOAD READINESS ── Resolves once the FIRST loadOverrides() has SETTLED (success OR failure), so
// nothing acts on an empty cold cache:
//   • The WRITE functions (executeSave, recordRangeOverrides) gate INTERNALLY: from an empty cache an import
//     doc is not deleted (duplicates), an unloaded worked Sunday could be erased, and a late initial snapshot
//     could clobber the post-write cache. Save is disabled synchronously before the first await (by
//     executeSave, or for a range by admin-range-booking.js), so no double-tap window.
//   • The Change-a-Shift handler (admin-week-save-flow.js) gates its PRE-write reads (validateShiftRules, the
//     AL over-entitlement check), disabling Save BEFORE the await.
//   • The RANGE cards refuse until `hasOverrideAuthorityFor(member)` (admin-range-booking.js), so
//     their pre-save reads never come from a cold cache.
// Resolving on FAILURE is deliberate: the write fails its own commit anyway, better than a Save hung for
// ever. loadOverrides() runs unconditionally in the AUTHORISED init branch, after `sessionReady`, so no write
// path pends indefinitely.
/** @type {(v?: any) => void} */
let _resolveOverridesReady = () => {};
const _overridesReady = new Promise(res => { _resolveOverridesReady = res; });

/** @returns {Promise<void>} Resolves when the initial override load has settled (success or failure). */
export function whenOverridesReady() { return _overridesReady; }

// SUCCESS state, separate from the settled promise: a failed initial read leaves the cache EMPTY, so the
// cache-reading write paths ALSO check this and REFUSE (with a "reload" message). Set by a successful load or
// setAllOverrides; a later failure keeps the last-good data.
// IT IS A COVERAGE RECORD, NOT A FLAG: the load is STAGED (selected member first, everyone on the All-staff
// view), so "the load succeeded" and "we know this member" are different questions. The rules are in
// `admin-override-coverage.js`, pure and tested — an empty slice and an unfetched member look identical.
/** @type {import('./admin-override-coverage.js').Coverage} */
let _coverage = emptyCoverage();

/** @returns {boolean} True once the override cache has been authoritatively populated at least once.
 *  A TEST SEAM: nothing in the app asks it any more; a WRITE must ask `hasOverrideAuthorityFor`. */
export function isOverrideCacheLoaded() { return _coverage.all || _coverage.members.length > 0; }

/** @param {string|null|undefined} member @returns {boolean} May a decision about this member be
 *  built from the cache? The question every write gate asks. */
export function hasOverrideAuthorityFor(member) { return hasAuthorityFor(_coverage, member); }

// One name, one question: `coversAllStaff()` below. Do not add a second export with the same body.

// Saved-Changes list query cap. orderBy('date','desc') + this limit means the NEWEST 5000 overrides
// load. `_overridesTruncated` records a cap hit so renderTable can tell the admin the list is partial.
export const OVERRIDES_QUERY_CAP = 5000;
let _overridesTruncated = false;

// ── PUBLIC STATE ACCESSORS ────────────────────────────────────────────────────
export function getAllOverrides()    { return _allOverrides; }

/**
 * Replace the cache through a transform WITHOUT touching what it claims to know — the door for post-write
 * updates, which learn nothing. Through `setAllOverrides` (an assertion of completeness) a save would
 * silently grant authority over every member.
 * @param {(rows: any[]) => any[]} fn
 * @returns {void}
 */
export function mutateCache(fn) { _allOverrides = fn(_allOverrides); }

/** @returns {boolean} True when the collection has been read — capped or complete. The LIST's
 *  question, never a write's. */
export function coversAllStaff() { return coversEveryone(_coverage); }

/** @param {string} member @returns {boolean} Did this member's last load FAIL? */
export function loadFailedFor(member) { return _loadFailedFor.has(member); }

/** @returns {boolean} Did the last collection read hit the query cap? */
export function isTruncated() { return _overridesTruncated; }
/** @param {any[]} arr */
export function setAllOverrides(arr) {
    _allOverrides = arr;
    // A TEST SEAM (the app drops rows through `removeFromCache`): seeding the cache is itself a "ready"
    // signal for whenOverridesReady().
    // AN ASSERTION OF COMPLETENESS — FULL coverage. To DROP rows use `removeFromCache`: a delete must not
    // widen the claim.
    _coverage = withAll(_coverage);
    _resolveOverridesReady();
}

/** Is this cached row a MANUAL record of this member's date? @param {any} o @param {string} m @param {string} d */
const _isManualOn = (o, m, d) => o.memberName === m && o.date === d && (o.source || '') !== 'roster_import';

/**
 * The documents a MANUAL write of this member's date replaces: whatever won the day and every manual record
 * of it, an older duplicate included — never the fixed id the write lands on (`manualOverrideId`), which it
 * overwrites.
 * @param {string} memberName @param {string} date @param {string|null|undefined} winnerId @returns {string[]}
 */
export function idsReplacedBy(memberName, date, winnerId) {
    const ids = new Set([winnerId, ..._allOverrides.filter(o => _isManualOn(o, memberName, date)).map(o => o.id)]);
    ids.delete(manualOverrideId(memberName, date));
    return [...ids].filter(Boolean);
}

/**
 * Ids being DELETED, widened by the manual duplicates each OUTRANKS (which would resurface the moment it
 * went) — only those, or the one on screen would go too. The rule is `withOutrankedManualCopies`
 * (override-utils.js), shared with a booked period's ✕.
 * @param {Iterable<string>} ids @returns {Set<string>}
 */
export function withManualDuplicates(ids) {
    return withOutrankedManualCopies(_allOverrides, ids);
}

/**
 * A delete of `picked` as chunks of at most `size` ids that NEVER SPLIT A DAY: each row travels with the
 * older copies it outranks, so a delete stopped part way cannot leave a copy to resurface.
 * @param {string[]} picked @param {number} size @returns {string[][]}
 */
export function deleteChunks(picked, size) {
    const seen = new Set();
    /** @type {string[][]} */
    const chunks = [];
    for (const id of picked) {
        const day = [...withManualDuplicates([id])].filter(x => !seen.has(x));
        day.forEach(x => seen.add(x));
        const last = chunks.at(-1);
        if (!day.length) continue;
        if (last && last.length + day.length <= size) last.push(...day); else chunks.push(day);
    }
    return chunks;
}

/**
 * Drop deleted rows WITHOUT widening what the cache claims to know: through `setAllOverrides` the next "All
 * staff" view would render one member's slice as everybody.
 * @param {Set<string>|string[]} ids Firestore document IDs that no longer exist
 * @returns {void}
 */
export function removeFromCache(ids) {
    const set = ids instanceof Set ? ids : new Set(ids);
    _allOverrides = _allOverrides.filter(o => !set.has(o.id));
}


// ── ONE LOAD AT A TIME, BUT NEVER THE WRONG ONE ── Keyed by the QUERY. Same key → share the flight (two
// snapshots out of order would let the older win). DIFFERENT key → CHAIN behind it: sharing left a second
// member never fetched. Chaining keeps the writes ordered, so a collection read cannot land on top of a
// member read it started before.
/** @type {Promise<void>|null} */
let _loadInFlight = null;
/** @type {string|null} */
let _loadInFlightKey = null;

/** Which members' last load FAILED. A failure is not the same as "not fetched yet" — one is waiting
 *  and one is stuck — and the surfaces that report them have to say different things. */
const _loadFailedFor = new Set();
/** The one retry waiting for the signal to return, if a load failed offline. @type {(() => void)|null} */
let _onlineRetry = null;
/** Whether that retry re-reads everybody (`true`) or the member on screen. */
let _onlineRetryEveryone = false;

/**
 * A SUCCESSFUL read answers the retry waiting for the signal when it read at least what that retry would. A
 * member read does not answer a whole-collection retry; a whole-collection read answers either.
 * @param {boolean} everyone  what the read that succeeded covered
 */
function settleOnlineRetry(everyone) {
    if (!_onlineRetry || (_onlineRetryEveryone && !everyone)) return;
    window.removeEventListener('online', _onlineRetry);
    _onlineRetry = null;
}

/** @returns {Promise<void>} settles when any in-flight load has finished. Awaited by the write paths
 *  so a wholesale collection read cannot resolve on top of a just-committed cache mutation. */
export function whenLoadSettled() { return _loadInFlight ?? Promise.resolve(); }

/**
 * Load overrides into the cache, then render the table, week grid and banners.
 *
 * STAGED: the selected member on the critical path, everyone else when the All-staff view asks (why a member
 * and not a date window: `admin-override-coverage.js`). `everyone` defaults to what the cache already claims,
 * so later resyncs never silently narrow the list.
 *
 * NO READ BEFORE THE SESSION: on an iPhone the page often boots before its silent sign-in lands, and
 * Firestore holds a read only until Auth has STARTED — the read went out with no credential, was refused, and
 * nothing read again. After boot `sessionReady` has resolved, so this costs nothing.
 * @param {{ everyone?: boolean, member?: string }} [opts]
 * @returns {Promise<void>}
 */
export async function loadOverrides(opts = {}) {
    const fieldMember = /** @type {HTMLSelectElement|null} */ (document.getElementById('fieldMember'));
    const everyone = opts.everyone ?? coversEveryone(_coverage);
    const member   = opts.member ?? fieldMember?.value ?? '';
    const key      = everyone ? '*' : member;
    if (_loadInFlight && _loadInFlightKey === key) return _loadInFlight;
    const prev = _loadInFlight;
    const run = (prev ? prev.catch(() => {}) : Promise.resolve())
        .then(() => sessionReady)
        .then(() => _loadOverridesInner({ everyone, member }))
        .finally(() => { if (_loadInFlight === run) { _loadInFlight = null; _loadInFlightKey = null; } });
    _loadInFlight    = run;
    _loadInFlightKey = key;
    return run;
}

/** The error code a read served from the OFFLINE CACHE is turned into. */
const CACHED_READ = 'served-from-cache';

/**
 * A read the SERVER did not answer is not a load. With `persistentLocalCache`, `getDocs` offline resolves
 * from this device's cache, which can be EMPTY; coverage from that says "no saved changes" and lets a save
 * delete nothing it should and price a balance too generously. So it is a FAILED load, through the existing
 * failure path.
 * @param {{ metadata?: { fromCache?: boolean } }|null|undefined} snap  a Firestore snapshot
 */
function refuseCachedRead(snap) {
    if (snap?.metadata?.fromCache) throw Object.assign(new Error('Overrides read was served from the offline cache'), { code: CACHED_READ });
}

// ── A DELETE MAY NOT DESTROY A NEWER EDIT ── Admin's cache never refreshes on its own and a manual record
// has ONE id per member and day, so a delete of a row seen this morning could destroy a colleague's rewrite.
// Every delete compares what it removes with what this page showed and refuses on any difference; an ordinary
// save is checked too when the server can be asked (`commitChecked`).
// THE COMPARISON AND THE DELETE ARE ONE TRANSACTION (as a re-read then a batch, an edit between the two was
// deleted — reproduced): Firestore re-runs it whenever a read document changes. The comparison is the whole
// record (`sameOverrideRecord`). The price: a delete needs a connection.

/** What a delete refused because the day changed underneath it says. TRUE only of one transaction:
 *  a bulk delete that refuses after some of its chunks has its own words (admin-saved-changes.js). */
export const CHANGED_ELSEWHERE_LINE = 'Someone else has changed this since your list loaded, so nothing was deleted. Reload the page to see the latest, then try again.';
/** What a delete refused because the check could not reach the server says. */
export const UNCHECKED_DELETE_LINE = "Couldn’t check for newer changes, so nothing was deleted. Reconnect and try again.";

/** @typedef {import('firebase/firestore').DocumentReference} DocRef */
/** @typedef {import('firebase/firestore').DocumentData} DocData */
/**
 * The two writes a save of days makes, on whatever carries them: a transaction, a batch, or the recorder
 * `commitChecked` runs a save against first.
 * @typedef {{ set: (ref: DocRef, data: DocData) => unknown, delete: (ref: DocRef) => unknown }} DayWriter
 */

/**
 * The cached rows whose server copy is no longer what this page showed, or that the server cannot vouch for
 * (gone is not a difference). A PRE-CHECK outside any transaction, so a list several chunks long is refused
 * whole rather than part deleted; each chunk is checked again in its own transaction (`deleteIfUnchanged`).
 * @param {Array<{id: string}>} rows
 * @returns {Promise<Array<any>>}
 */
async function findChangedSince(rows) {
    /** @type {any[]} */
    const changed = [];
    for (let i = 0; i < rows.length; i += 20) {
        const part = rows.slice(i, i + 20);
        const snaps = await Promise.all(part.map(r => getDoc(doc(db, COLLECTIONS.overrides, r.id))));
        snaps.forEach((/** @type {import('firebase/firestore').DocumentSnapshot} */ snap, /** @type {number} */ j) => {
            refuseCachedRead(snap);
            if (!snap.exists()) return;
            const now = snap.data(), was = part[j];
            if (!sameOverrideRecord(was, now)) changed.push({ ...was, now });
        });
    }
    return changed;
}

/**
 * Null when the rows may be deleted, else the line to show. Each item is the ROW the page showed (best) or an
 * id looked up in the cache; an unresolvable id is skipped.
 * @param {Iterable<string|{id: string}>} items
 * @returns {Promise<string|null>}
 */
export async function staleDeleteVerdict(items) {
    const byId = new Map(_allOverrides.map(o => [o.id, o]));
    const rows = [...items].map(x => (typeof x === 'string' ? byId.get(x) : x)).filter(Boolean);
    try {
        return (await findChangedSince(/** @type {any[]} */ (rows))).length ? CHANGED_ELSEWHERE_LINE : null;
    } catch {
        return UNCHECKED_DELETE_LINE;
    }
}

/** The code a refused delete or rewrite throws with; its `line` is what to show. */
export const DELETE_REFUSED = 'overrides/delete-refused';

/**
 * What a FAILED DELETE says on every Admin surface that deletes — one wording. A DELETE NEVER SAYS "Couldn't
 * save". Branches, in order:
 *   · REFUSED (`DELETE_REFUSED`) — nothing deleted; the refusal's line names the days;
 *   · OFFLINE (`unavailable`) — never blamed on anything else;
 *   · UNKNOWN OUTCOME (`unconfirmedWriteLine`) — it may still land, so never called a failure;
 *   · anything else — "<what> — " and the fix; a refusal of access is a sign-in, not a poor signal
 *   (`isAccessFailure`).
 * The ⚠ is part of the line (status-text.js keeps it from screen readers).
 * @param {any} err
 * @param {string} what the lead of the last branch: 'Could not delete', 'Couldn’t delete those changes'
 * @returns {string}
 */
export function deleteFailureLine(err, what) {
    if (err?.code === DELETE_REFUSED) return '⚠ ' + err.line;
    if (err?.code === 'unavailable') return '⚠ You appear to be offline — reconnect and try again.';
    const unsure = unconfirmedWriteLine(err, 'this delete', 'Saved Changes');
    if (unsure) return '⚠ ' + unsure;
    return `⚠ ${what} — ${failureAdvice(err)}`;
}

/**
 * The rows as shown NOW — called when the person acts, before any await, so the comparison is with what they
 * SAW.
 * @param {Iterable<string>} ids @returns {Array<string|any>}
 */
export function asShown(ids) {
    const byId = new Map(_allOverrides.map(o => [o.id, o]));
    return [...ids].map(id => byId.get(id) ?? id);
}

/**
 * Commit `write` in ONE transaction that first re-reads every document it deletes or overwrites and REFUSES —
 * writing nothing, `DELETE_REFUSED` with `line` — unless each is still what this page holds. On the server
 * each must be:
 *  - for a row (best: `asShown`): the same record (`sameOverrideRecord`), or gone — unless its id is in
 *    `mustExist`;
 *  - for an id the cache does not hold: nothing at all (a record there was never shown to anybody).
 * All reads precede writes; Firestore re-runs the function when a read document changes, so a late
 * colleague's edit meets the comparison.
 *
 * ITS OWN WRITE IS NOT A COLLEAGUE'S: Firestore also re-runs after a commit whose ANSWER was lost, which may
 * have landed. A REWRITE would then meet its own record and say "nothing was saved" about a save that was
 * made: `alreadyDone(latest, attempt)` recognises it (`done`). `attempt` counts from 1; on the first nothing
 * of this call can have landed (`commitChecked` → `lostAnswerOnly`).
 *
 * GONE ON THE FIRST ATTEMPT CAN BE A COLLEAGUE'S DELETE: an id in `mustExistFirst` gone at the first read is
 * refused by its date; later, gone stays "no difference" (it may be our own lost-answer delete). The leave
 * sheet's removal passes its rows (al-leave-save.js): logging a colleague's cancellation as its own would let
 * Undo bring that leave back.
 *
 * A SAVE THAT KEEPS ITS OWN RECORD (`record`: the leave-move card's, al-line-move-save.js) writes it in the same
 * transaction, so the record IS the answer to "did this land?": it is read first, and where `landed` says yes
 * nothing is written and `done` is true — after a lost answer as after somebody else's press.
 *
 * An id in `mustBeAbsent` must hold NOTHING on the server whatever the cache now holds — the fixed id of a
 * day shown empty, where a colleague's save lands. A row given for the same id wins. `line` may be a function
 * of the changed DATES.
 *
 * THIS DEVICE'S OWN UNSENT SAVES GO FIRST: an offline save shows as saved but the transaction reads the
 * SERVER, so a delete "succeeded" and the queued save put the record back. The transaction waits until none
 * of its records has this account's write on its way (`whenOwnWritesSentFor`, firebase-client.js → own-writes.js — per record,
 * because the SDK's whole-queue wait can be held for good by ANOTHER account's leftover write). Still queued
 * at the bound → `unavailable`: `commitChecked` holds a save behind the queue, and a removal is refused.
 * @param {Iterable<string|{id: string}>} items
 * @param {(tx: DayWriter, latest: Map<string, any>) => void} write  adds the writes to `tx`; `latest` is each
 *        id's server data (or null) as this attempt read it — called again on every re-run
 * @param {{ mustExist?: Iterable<string>, mustBeAbsent?: Iterable<string>, mustExistFirst?: Iterable<string>,
 *           line?: string|((dates: string[]) => string),
 *           alreadyDone?: ((latest: Map<string, any>, attempt: number) => boolean)|null,
 *           record?: { ref: DocRef, landed: (now: DocData|null) => boolean }|null }} [opts]
 *        `mustExistFirst`: ids that must still exist on the first attempt only (above)
 * @returns {Promise<{ done: boolean, latest: Map<string, any> }>} `done`: nothing written, as nothing
 *          needed to be; `latest`: the server's copies as the attempt that finished read them
 */
export async function commitIfUnchanged(items, write, { mustExist = [], mustBeAbsent = [], mustExistFirst = [], line = CHANGED_ELSEWHERE_LINE, alreadyDone = null, record = null } = {}) {
    const byId = new Map(_allOverrides.map(o => [o.id, o]));
    /** @type {Map<string, any>} the record shown for each id, or null for "nothing shown here" */
    const expected = new Map();
    const fromRow = new Set();
    for (const x of items) {
        const id = typeof x === 'string' ? x : x.id;
        if (typeof x !== 'string') { expected.set(id, x); fromRow.add(id); }   // a row as shown always wins
        else if (!expected.has(id)) expected.set(id, byId.get(id) ?? null);
    }
    for (const id of mustBeAbsent) if (!fromRow.has(id)) expected.set(id, null);
    const required = new Set(mustExist);
    const requiredFirst = new Set(mustExistFirst);
    let done = false;
    /** @type {Map<string, any>} */
    let latest = new Map();
    let attempt = 0;
    // Every record this commit reads or writes: the wait's fallback asks each of them.
    if (!(await whenOwnWritesSentFor([...expected.keys()].map(id => doc(db, COLLECTIONS.overrides, id))))) {
        throw Object.assign(new Error('this device still has saves it has not sent'), { code: 'unavailable', unsent: true });
    }
    await runTransaction(db, async (/** @type {import('firebase/firestore').Transaction} */ tx) => {
        attempt++;
        const ids = [...expected.keys()];
        const [kept, ...snaps] = await Promise.all([record ? tx.get(record.ref) : null, ...ids.map(id => tx.get(doc(db, COLLECTIONS.overrides, id)))]);
        latest = new Map(ids.map((id, i) => [id, snaps[i].exists() ? snaps[i].data() : null]));
        done = !!record && !!record.landed(kept?.exists() ? kept.data() : null);
        if (done) return;
        const changed = ids.filter(id => {
            const now = latest.get(id), was = expected.get(id);
            return was === null ? now !== null
                : now === null ? required.has(id) || (attempt === 1 && requiredFirst.has(id)) : !sameOverrideRecord(was, now);
        });
        if (changed.length) {
            if (alreadyDone?.(latest, attempt)) { done = true; return; }
            const dates = [...new Set(changed.map(id => expected.get(id)?.date ?? latest.get(id)?.date).filter(Boolean))].sort();
            const text = typeof line === 'function' ? line(dates) : line;
            throw Object.assign(new Error(text), { code: DELETE_REFUSED, line: text, dates });
        }
        write(tx, latest);
    });
    return { done, latest };
}

/**
 * Delete `items` only if each is still what this page showed — ONE transaction, all or none. The one delete
 * every Admin surface makes; the week-grid save uses `commitIfUnchanged`.
 * @param {Iterable<string|{id: string}>} items rows as shown (`asShown`), or ids
 * @returns {Promise<void>}
 */
export async function deleteIfUnchanged(items) {
    const list = [...items];
    await commitIfUnchanged(list, (tx) => {
        for (const x of list) tx.delete(doc(db, COLLECTIONS.overrides, typeof x === 'string' ? x : x.id));
    });
}

// ── AN ORDINARY SAVE IS CHECKED TOO, WHENEVER THE SERVER CAN BE ASKED ── Every Admin save of a day commits
// through `commitChecked`: ONLINE in one transaction that refuses unless each day still holds what this page
// showed (`shownFor`: the drawn record unchanged, and nothing else at the day's fixed id); OFFLINE as a batch
// held on the device, unchecked (offline-first; KNOWN_LIMITATIONS.md → "Two editors on one day").
// "Online" is a guess (`navigator.onLine` is true with no data), so a transaction that never reaches the
// server (five tries, ~8 s) is taken as offline and the save held — rewriting the same fixed ids if a last
// attempt landed. Likewise when this device's earlier saves are still queued: the held batch joins behind
// them, in order.


/**
 * Commit an ordinary save of days: checked in ONE transaction when the server is reachable, held as a batch
 * when not. `write` (sets at fixed ids, deletes of replaced copies) runs first against a recorder, so the
 * check knows each document from the save itself and recognises its own records after a lost answer.
 * @param {(w: DayWriter) => void} write
 * @param {{ shownFor: (memberName: string, date: string) => any, removed?: Iterable<string|{id: string}>,
 *           line: string|((dates: string[]) => string), holdOffline?: boolean, lostAnswerOnly?: boolean,
 *           mustExistFirst?: Iterable<string> }} opts
 *        `shownFor`: the record the page showed for a day this save writes, or null; `removed`: the days
 *        it removes, as `commitIfUnchanged` takes them; `holdOffline: false` for a save that removes any —
 *        with no server such a save is refused, writing nothing, as a removal always is; never
 *        held unchecked; `lostAnswerOnly`: its own write is recognised on a RE-RUN only, so a record exactly
 *        like it found on the first attempt is somebody else's, and refused (the leave sheet's Save, whose
 *        admin may have booked the same day by hand since the check — al-leave-save.js). On any attempt a
 *        record is this save's only with this save's `uploadId`, or none when the save carries none;
 *        `mustExistFirst`: ids it deletes that must still be there when the check FIRST reads them, gone
 *        then being somebody else's delete — passed on to `commitIfUnchanged`, whose JSDoc says why a
 *        re-run cannot ask it (the leave sheet's removals, al-leave-save.js)
 * @returns {Promise<{ checked: boolean, done: boolean }>} `checked` false: held unchecked, offline;
 *          `done`: the server already held exactly this save, so nothing was written
 */
export async function commitChecked(write, { shownFor, removed = [], line, holdOffline = true, lostAnswerOnly = false, mustExistFirst = [] }) {
    if (!holdOffline || globalThis.navigator?.onLine !== false) {
        /** @type {Map<string, any>} */ const sets = new Map();
        /** @type {Set<string>} */ const deletes = new Set();
        write({ set: (/** @type {DocRef} */ ref, /** @type {DocData} */ data) => sets.set(ref.id, data),
            delete: (/** @type {DocRef} */ ref) => deletes.add(ref.id) });
        /** @type {Array<string|any>} */ const items = [...removed, ...deletes];
        /** @type {string[]} */ const mustExist = [];
        /** @type {string[]} */ const mustBeAbsent = [];
        for (const [id, data] of sets) {
            const shown = shownFor(data.memberName, data.date) ?? null;
            if (shown?.id) { items.push(shown); mustExist.push(shown.id); }
            if (shown?.id !== id) { items.push(id); mustBeAbsent.push(id); }
        }
        // The server already holds this save: every record as written (bar the server stamp), with the same
        // leave-sheet Save id or none (`uploadId`, al-leave-log.js) — another writer's mark makes it somebody
        // else's — and every deleted copy gone. Never true of an empty save (an empty `every` would call a
        // refusal done).
        const stamp = new Date();
        const alreadyDone = (/** @type {Map<string, any>} */ latest, /** @type {number} */ attempt) => sets.size > 0
            && (!lostAnswerOnly || attempt > 1)
            && [...sets].every(([id, data]) => sameOverrideRecord({ ...data, createdAt: stamp }, latest.get(id))
                && (data.uploadId ?? null) === (latest.get(id)?.uploadId ?? null))
            && [...deletes].every(id => latest.get(id) == null);
        try {
            const { done } = await commitIfUnchanged(items, write, { mustExist, mustBeAbsent, mustExistFirst, line, alreadyDone });
            return { checked: true, done };
        } catch (err) {
            if (!holdOffline || !NO_SERVER.has(/** @type {{ code?: string }|null|undefined} */ (err)?.code)) throw err;
        }
    }
    // HELD OFFLINE, a delete must travel with a set: a queued delete reads as no record, so the
    // next online save's check (`recordsClearOfOwnWrites`) cannot see it and it would land after that save. A
    // delete-only save is refused rather than held.
    const batch = writeBatch(db);
    let sets = 0, deletes = 0;
    write({ set: (/** @type {DocRef} */ ref, /** @type {DocData} */ data) => { sets++; batch.set(ref, data); },
        delete: (/** @type {DocRef} */ ref) => { deletes++; batch.delete(ref); } });
    if (deletes > 0 && sets === 0) {
        throw Object.assign(new Error('a save that only removes is never held offline'), { code: 'unavailable' });
    }
    await batch.commit();
    return { checked: false, done: false };
}

// ── MOVING A DAY BETWEEN ALLOWANCES REWRITES IT AS LEAVE, SO IT CHECKS FIRST ── The leave-year choice
// (leave-year.js) saves a fresh AL record; on a stale page that could RESURRECT cancelled leave or overwrite
// a manager's new shift. So it goes through `commitIfUnchanged` (admin-leave-year-save.js): the shown record
// unchanged, and nothing unloaded at the fixed manual id.

/** What a refused choice says when the day has changed since the page loaded. */
export const LEAVE_YEAR_CHANGED_LINE = 'This day has changed since the page loaded, so nothing was saved. Reload the page to see the latest, then try again.';

/** The list's loading skeleton, as Saved Changes draws it for a member not yet read — never over ticked rows of a list
 *  already read: `renderTable` ticks them again only if it can still see them (a return to the page after five minutes
 *  lost them). @param {HTMLElement|null} tableBody @param {boolean} everyone @param {string} member */
function drawUnread(tableBody, everyone, member) {
    const reread = everyone ? coversEveryone(_coverage) : hasAuthorityFor(_coverage, member);
    if (tableBody && !(reread && tableBody.querySelector?.('.row-select:checked'))) tableBody.innerHTML = unreadListHtml(false, false);
}

/** @param {{ everyone: boolean, member: string }} opts @returns {Promise<void>} */
async function _loadOverridesInner(opts) {
    const member = opts.member ?? '';
    const everyone = opts.everyone ?? false;
    const tableBody = document.getElementById('overrideTableBody');
    const listCount = document.getElementById('listCount');
    const fieldMember = /** @type {HTMLSelectElement|null} */ (document.getElementById('fieldMember'));
    // Nobody selected and not asking for everyone: there is no query to run, and pretending to have
    // loaded would grant authority over a member we never read.
    if (!everyone && !member) { _resolveOverridesReady(); return; }
    // THE ALLOWANCES FROM THE CLERKS' SHEET (owner decision; al-contract.js), every member's — the leave
    // cards can be pointed at anybody — read beside the records, and waited for only briefly: failed or
    // slow, the code's figures are drawn, said to be unchecked, and never trusted by a save (header); a late
    // answer redraws the banners and re-checks a bar already up.
    const figures = readAllowances(ADMIN_SCOPE, { waitMs: 1500, onLate: () => _onAfterLoad() });
    drawUnread(tableBody, everyone, member);
    try {
        if (everyone) {
            // Fetch CAP+1 (orderBy date DESC) so "genuinely more than CAP exist" is distinguishable from
            // "exactly CAP" — the +1 row only returns in the former case (mirrors getClientErrors' limit+1
            // truncation probe, so the banner never false-alarms at exactly CAP).
            const snap = await getDocs(query(collection(db, COLLECTIONS.overrides), orderBy('date', 'desc'), limit(OVERRIDES_QUERY_CAP + 1)));
            refuseCachedRead(snap);
            /** @type {any[]} */ const rows = [];
            snap.forEach(/** @param {import('firebase/firestore').QueryDocumentSnapshot} d */ d => rows.push(overrideFromSnapshot(d)));   // this device's unsent save is its own copy
            // More than CAP means the OLDEST overrides beyond it aren't shown — surface that rather than
            // silently showing a partial list (no-silent-caps). Trim the probe row so the list is exactly
            // the CAP newest.
            _overridesTruncated = snap.size > OVERRIDES_QUERY_CAP;
            if (_overridesTruncated) {
                rows.length = OVERRIDES_QUERY_CAP;   // drop the +1 probe row (already date-desc sorted)
                console.warn(`[Admin] Override query hit the ${OVERRIDES_QUERY_CAP}-doc cap — oldest overrides not loaded. Consider archiving old overrides.`);
            }
            // Capped: keep what individually-read members hold from beyond the cap.
            _allOverrides = _overridesTruncated ? mergeCappedRead(_allOverrides, rows, _coverage.members) : rows;
            // A CAPPED read covers the LIST, never a write — see admin-override-coverage.js.
            _coverage = withAll(_coverage, { complete: !_overridesTruncated });
            // …and a COMPLETE read answers for every member, so no member's earlier failed read is still the
            // story: the two facts must not disagree. A capped one leaves them.
            if (!_overridesTruncated) _loadFailedFor.clear();
            // So a member on screen whom only an earlier COMPLETE read covered has just lost cover, with
            // no read of their own coming (their week sat on "Loading…" for ever). Queue one.
            const onScreen = fieldMember?.value;
            if (onScreen && !hasAuthorityFor(_coverage, onScreen)) loadOverrides({ everyone: false, member: onScreen });
        } else {
            // ONE MEMBER, EVERY DATE. No cap and no truncation flag: a single member cannot approach
            // the collection cap, so the partial-list banner would be claiming something untrue.
            const snap = await getDocs(query(collection(db, COLLECTIONS.overrides), where('memberName', '==', member)));
            refuseCachedRead(snap);
            /** @type {any[]} */ const fresh = [];
            snap.forEach(/** @param {import('firebase/firestore').QueryDocumentSnapshot} d */ d => fresh.push(overrideFromSnapshot(d)));
            // A replace, not a merge — the read is authoritative for this member, so a document it
            // does not contain has been deleted and must not survive in the cache.
            _allOverrides = replaceMemberSlice(_allOverrides, member, fresh);
            _coverage = withMember(_coverage, member);
            _loadFailedFor.delete(member);
        }
        settleOnlineRetry(everyone);
        await figures;   // the banner, the projection and the over-allowance check all read the allowance
        // NEWEST FIRST, WHICHEVER READ FILLED IT. The member read has no `orderBy`, so it
        // comes in document-id order.
        _allOverrides.sort((a, b) => String(b.date).localeCompare(String(a.date)));
        _renderTable();
        const fieldDate = /** @type {HTMLInputElement|null} */ (document.getElementById('fieldDate'));
        // Do NOT re-render over the admin's work: on a slow first load the admin can already have
        // selected pills, and an unconditional renderWeekGrid() here discarded them while
        // userMadeChanges stayed true. Ticked days and a bulk bar in use count too (`holdsWork`,
        // admin-overrides.js) — a redraw unticks and resets them. The cache is updated either way;
        // the week re-syncs on the next save/navigation.
        if (fieldMember?.value && fieldDate?.value && !_holdsWork()) _renderWeekGrid();
        _onAfterLoad();
    } catch (err) {
        console.error('[Admin] Load failed:', err);
        if (!everyone && member) _loadFailedFor.add(member);
        // The week grid is the DEFAULT focused card, so repaint it into its own failed state rather than
        // leave "Loading…" over a load that has stopped — unless edits are staged: those rows belong to
        // a member already loaded, and a failed refresh must not wipe them.
        if (!_holdsWork()) _renderWeekGrid();
        // …and the leave cards redraw too, so a range preview waiting on this member says the read failed rather than
        // "Still loading" over a load that has stopped (admin-range-booking.js asks `loadFailedFor`).
        _onAfterLoad();
        if (tableBody) {
            // RETRY, NOT RELOAD. Refusing to render a list we could not read is right; a reload re-runs
            // sign-in, the SW handshake and every card, and discards staged edits in the week grid.
            const offline = /** @type {{ code?: string }|null|undefined} */ (err)?.code === CACHED_READ;
            tableBody.innerHTML = `<div class="override-state">${offline
                ? 'You’re offline — saved changes can’t be checked until you reconnect.'
                : 'Couldn’t load saved changes.'}<br>${retryButtonHtml('id="retryLoadLink"')}</div>`;
            const retry = document.getElementById('retryLoadLink');
            // No captured member: after a member switch it would re-fetch the member the admin has
            // already left, so re-resolve from the page when Retry is pressed. But a failed MEMBER read
            // retries as a member read: a capped "All staff" read never covers the member, so Retry would
            // redraw the same failure for ever.
            const again = () => { loadOverrides({ everyone }); };
            // Back online, it tries again by itself. ONE retry waits, the latest — never one per failed load
            // offline, all fired at once when the signal returns.
            if (offline) {
                if (_onlineRetry) window.removeEventListener('online', _onlineRetry);
                _onlineRetry = () => { _onlineRetry = null; again(); };
                _onlineRetryEveryone = everyone;
                window.addEventListener('online', _onlineRetry, { once: true });
            }
            retry?.addEventListener('click', again);   // a <button>: Enter and Space click it
        }
        if (listCount) listCount.textContent = 'Error';
    } finally {
        // Signal write paths that the initial cache read has settled (idempotent — later
        // loadOverrides() calls after saves/resyncs re-resolve the already-resolved promise, a no-op).
        _resolveOverridesReady();
    }
}

/**
 * Ensure the cache holds this member authoritatively, fetching if not — a SYNCHRONOUSLY-resolved no-op when
 * already covered, so switching back flashes no loading state.
 * @param {string} member
 * @returns {Promise<void>}
 */
export async function ensureMemberLoaded(member) {
    if (hasAuthorityFor(_coverage, member)) return;
    await loadOverrides({ everyone: false, member });
}

