// @ts-check
/**
 * admin-override-store.js — WHAT ADMIN HAS, HOW IT GETS IT, AND WHAT IT SAYS WHILE GETTING IT: the override cache,
 * what it knows, the Firestore reads that fill it, and the states those reads put on screen.
 *
 * ── THE CLERKS' ALLOWANCES ARE KNOWN, BEING READ, OR UNCHECKED — AND A SAVE ASKS WHICH ──
 * Every load reads the stored allowances beside the records, waiting at most 1.5 s, or not at all once some are held.
 * Unread, the code's figure would stand in silently and a stored LOWER figure let a booking go over with no bar. So the page keeps
 * `allowanceFiguresState` (al-allowance-state.js) from the LATEST read to settle: 'loaded', 'checking', 'stale'
 * (failed after an earlier one landed), else 'unchecked'. A save waits for one still out (`whenAllowanceFigures`),
 * and warns on figures it has not got (`figuresUnchecked`); every settled read is announced
 * (`onAllowanceFiguresSettled`) so a bar already up is re-checked.
 * STALE IS NOT LOADED: the clerks may have LOWERED the figure since. The last known one is still drawn
 * (offline-first), said to be as last checked, and a save counts it unchecked until a read lands.
 *
 * ── THE RENDERERS ARE INJECTED ── A load repaints the table, week grid and banners, which live in modules that
 * import this one, so they arrive through `initOverrideStore`; importing them would be a cycle.
 *
 * ── THREE THINGS THAT ARE SILENT WHEN THEY ARE WRONG ──
 *   · **The in-flight guard is keyed by the QUERY**: one shared flight would leave a member selected during another's
 *     load never fetched.
 *   · **A CAPPED collection read is not a complete one.** It covers the list (with a banner), never a write
 *     (admin-override-coverage.js).
 *   · **Waiting and stuck are different states.** A failed load shown as "Loading…" is a false claim.
 *
 * Tests: `admin-override-store.test.mjs`, `admin-overrides.test.mjs`, `e2e/admin-saves.spec.js`.
 */

import { db, collection, query, where, orderBy, limit, getDocs, getDoc, doc, runTransaction, writeBatch, whenOwnWritesSentFor, COLLECTIONS } from './firebase-client.js';
import { sessionReady } from './session.js';
import { manualOverrideId } from './override-id.js';
import { isRosterImport, withOutrankedManualCopies } from './override-utils.js';
import { sameOverrideRecord, overrideFromSnapshot } from './override-compare.js';
import { unconfirmedWriteLine, failureAdvice, NO_SERVER_CODES as NO_SERVER } from './claim-retry.js';
import { emptyCoverage, withMember, withAll, hasAuthorityFor, coversEveryone, replaceMemberSlice, mergeCappedRead } from './admin-override-coverage.js';
import { ADMIN_YEARS } from './al-allowance-read.js';
import { unreadListHtml, staleListHtml } from './admin-saved-changes-render.js';
import { asksReload } from './status-text.js';
import { readAllowances, allowanceState, allowanceHeld, whenAllowanceKnown, onAllowanceSettled, scopeKey } from './al-allowance-state.js';

/** @type {any[]} The cache itself. */
let _allOverrides = [];

// Kept by al-allowance-state.js, the account the Calendar's leave panel keeps too. Admin's scope is every member's
// years in one read.
const ADMIN_SCOPE = Object.freeze({ years: [...ADMIN_YEARS] });

/** What this page knows of the clerks' allowances. Only 'loaded' may be trusted by a save.
 *  @returns {import('./al-allowance-state.js').AllowanceState} */
export const allowanceFiguresState = () => allowanceState(ADMIN_SCOPE);

/** Does the page hold figures a read landed this visit, whatever came since? @returns {boolean} */
export const allowanceFiguresHeld = () => allowanceHeld(ADMIN_SCOPE);

/** Wait, at most `maxMs`, for an allowances read still out, and answer what is known then. Never rejects.
 *  @param {number} [maxMs] @returns {Promise<import('./al-allowance-state.js').AllowanceState>} */
export const whenAllowanceFigures = (maxMs) => whenAllowanceKnown(ADMIN_SCOPE, maxMs);

/** Call `fn` each time an allowances read settles, landed or failed. @param {() => void} fn */
export function onAllowanceFiguresSettled(fn) {
    const key = scopeKey(ADMIN_SCOPE);
    onAllowanceSettled((settledKey) => { if (settledKey === key) fn(); });
}

/** @type {() => void} */            let _renderTable    = () => {};
/** @type {() => void} */            let _renderWeekGrid = () => {};
/** @type {() => void} */            let _recount        = () => {};
/** @type {() => boolean} */         let _holdsWork = () => false;
/** @type {() => void} */            let _onAfterLoad    = () => {};
/** @type {() => void} */            let _onLanded       = () => {};

/**
 * @param {object} deps
 * @param {() => void} deps.renderTable
 * @param {() => void} deps.renderWeekGrid
 * @param {() => void} [deps.recount] says again what the staged week comes to: its rules read days outside the week on screen, so ANY change of records
 *   can turn it, and no row says so
 * @param {() => boolean} deps.holdsWork staged rows on the week grid, or the bulk bar's ticks and type
 * @param {() => void} deps.onAfterLoad refreshes the AL and absence views after a load
 * @param {() => void} [deps.onLanded] a write has landed: the last one's Undo goes (admin-undo.js)
 * @returns {void}
 */
export function initOverrideStore({ renderTable, renderWeekGrid, recount, holdsWork, onAfterLoad, onLanded }) {
    _renderTable    = renderTable;
    _renderWeekGrid = renderWeekGrid;
    _recount        = recount ?? (() => {});
    _holdsWork = holdsWork;
    _onAfterLoad    = onAfterLoad;
    _onLanded       = onLanded ?? _onLanded;
}

// ── INITIAL-LOAD READINESS ── Resolves once the FIRST loadOverrides() has SETTLED, so nothing acts on a cold cache: every
// write waits for it (`writeBlock`, admin-overrides.js), and so do Change a Shift's checks (admin-week-save-flow.js).
// Resolving on FAILURE is deliberate: the write is then refused for want of records, better than a Save hung for ever.
// loadOverrides() always runs in the authorised init branch, so no write waits for good.
/** @type {(v?: any) => void} */
let _resolveOverridesReady = () => {};
const _overridesReady = new Promise(res => { _resolveOverridesReady = res; });

/** Resolves when the initial override load has settled (success or failure). @returns {Promise<void>} */
export function whenOverridesReady() { return _overridesReady; }

// SUCCESS is apart from the settled promise: a failed first read leaves the cache EMPTY, so the write paths ALSO ask
// this and REFUSE. A COVERAGE RECORD, NOT A FLAG, because the load is staged: "the load succeeded" and "we know this
// member" are different questions (admin-override-coverage.js).
/** @type {import('./admin-override-coverage.js').Coverage} */
let _coverage = emptyCoverage();

/** True once the cache has been populated at least once. A TEST SEAM: a WRITE must ask `hasOverrideAuthorityFor`.
 *  @returns {boolean} */
export function isOverrideCacheLoaded() { return _coverage.all || _coverage.members.length > 0; }

/** May a decision about this member be built from the cache? The question every write gate asks.
 *  @param {string|null|undefined} member @returns {boolean} */
export function hasOverrideAuthorityFor(member) { return hasAuthorityFor(_coverage, member); }


// The NEWEST 5000 overrides load (date descending). `_overridesTruncated` lets renderTable say the list is partial.
export const OVERRIDES_QUERY_CAP = 5000;
let _overridesTruncated = false;

export function getAllOverrides()    { return _allOverrides; }

/**
 * Put a write that has landed into the cache, WITHOUT touching what the cache claims to know: through
 * `setAllOverrides` it would silently grant authority over every member. BY ID, because a read can already hold what
 * was just written, and an append would count the day twice in everything that counts rows. Newest first.
 * @param {any[]} written @param {Iterable<string>} gone as `landWrite`
 */
function mergeWritten(written, gone) {
    const out = new Set([...gone, ...written.map(d => d.id)]);
    _allOverrides = [..._allOverrides.filter(o => !out.has(o.id)), ...written].sort(_newestDayFirst);
}

/** What has landed while a load was out, oldest first (`landWrite`). Emptied when none is. @type {Array<{ written: any[], gone: string[] }>} */
let _landed = [];

/**
 * What EVERY save and delete on this page does once it has landed: into the cache and drawn, at once.
 * A LOAD STILL OUT CAN BE OLDER THAN THE WRITE, and would drop it. So a read puts back everything that landed after it BEGAN, in the moment its own
 * answer goes in (`_loadOverridesInner`), and draws the two together. Never a wait here for the load to end: with “All staff” still being read on a slow
 * signal a saved week said “Saving…” and refused its own Undo, and with two reads queued a booking left the page between them (1 Jan 2027).
 * @param {any[]} written the records written @param {Iterable<string>} gone the ids deleted
 * @param {() => void} [draw] redraws what shows them: the Saved Changes list, unless told otherwise
 */
export function landWrite(written, gone, draw = _renderTable) {
    _onLanded();
    const ids = [...gone];
    mergeWritten(written, ids);
    if (_loadInFlight) _landed.push({ written, gone: ids });
    draw();
    _recount();
}
/** @param {{ date?: string }} a @param {{ date?: string }} b */
const _newestDayFirst = (a, b) => String(b.date ?? '').localeCompare(String(a.date ?? ''));

/** Has the collection been read, capped or complete? The LIST's question, never a write's. @returns {boolean} */
export function coversAllStaff() { return coversEveryone(_coverage); }

/** @typedef {import('./admin-override-coverage.js').LoadFailure} LoadFailure */
/** Did this member's last load FAIL, and how? The page's ONE judgement of "offline": no server answered the read.
 *  `navigator.onLine` is true with signal bars and no data. @param {string} member @returns {LoadFailure} */
export function loadFailedFor(member) { return _loadFailedFor.get(member) ?? ''; }

/** Did the last collection read hit the query cap? @returns {boolean} */
export function isTruncated() { return _overridesTruncated; }
/** @param {any[]} arr */
export function setAllOverrides(arr) {
    _allOverrides = arr;
    // A TEST SEAM, and AN ASSERTION OF COMPLETENESS (full coverage). A write uses `landWrite`, which widens nothing.
    _coverage = withAll(_coverage);
    _resolveOverridesReady();
}

/** Is this cached row a MANUAL record of this member's date? @param {any} o @param {string} m @param {string} d */
const _isManualOn = (o, m, d) => o.memberName === m && o.date === d && !isRosterImport(o);

/**
 * The documents a MANUAL write of this member's date replaces: every hand-made record of it, older duplicates
 * included — never the fixed id the write lands on, which it overwrites.
 * A ROSTER PDF'S ENTRY IS NEVER ONE OF THEM: it STANDS UNDER the change, which outranks it (`shouldReplaceOverride`),
 * so deleting the change brings back the turn the roster printed, not the base pattern nobody was rostered for.
 * @param {string} memberName @param {string} date @returns {string[]}
 */
export function idsReplacedBy(memberName, date) {
    const fixed = manualOverrideId(memberName, date);
    return _allOverrides.filter(o => _isManualOn(o, memberName, date) && o.id && o.id !== fixed).map(o => o.id);
}

/**
 * Ids being DELETED, widened by the manual duplicates each OUTRANKS (which would resurface the moment it went) — only
 * those, or the one on screen would go too (`withOutrankedManualCopies`, override-utils.js).
 * @param {Iterable<string>} ids @returns {Set<string>}
 */
export function withManualDuplicates(ids) {
    return withOutrankedManualCopies(_allOverrides, ids);
}

/**
 * A delete of `picked` as chunks of at most `size` ids that NEVER SPLIT A DAY: each row travels with the copies it
 * outranks, so a delete stopped part way cannot leave one to resurface.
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

// ── ONE LOAD AT A TIME, BUT NEVER THE WRONG ONE ── Same query → share the flight (two snapshots out of order would
// let the older win). DIFFERENT query → CHAIN behind it, so a second member is still fetched and a collection read
// cannot land on top of a member read it started before.
/** @type {Promise<void>|null} */
let _loadInFlight = null;
/** @type {string|null} */
let _loadInFlightKey = null;

/** Which members' last load FAILED: stuck, not waiting. @type {Map<string, LoadFailure>} */
const _loadFailedFor = new Map();
/** The one retry waiting for the signal to return. @type {(() => void)|null} */
let _onlineRetry = null;
/** Whether that retry re-reads everybody (`true`) or the member on screen. */
let _onlineRetryEveryone = false;

/**
 * A SUCCESSFUL read answers the waiting retry when it read at least as much: a member read does not answer a
 * whole-collection retry.
 * @param {boolean} everyone  what the read that succeeded covered
 */
function settleOnlineRetry(everyone) {
    if (!_onlineRetry || (_onlineRetryEveryone && !everyone)) return;
    window.removeEventListener('online', _onlineRetry);
    _onlineRetry = null;
}

/** Settles when any in-flight load has finished. @returns {Promise<void>} */
export function whenLoadSettled() { return _loadInFlight ?? Promise.resolve(); }

/**
 * Load overrides into the cache, then render the table, week grid and banners.
 *
 * STAGED: the selected member first, everyone else when the All-staff view asks. `everyone` defaults to what the
 * cache already claims, so a resync never silently narrows the list.
 *
 * NO READ BEFORE THE SESSION: on an iPhone the page often boots before its silent sign-in lands, and Firestore holds
 * a read only until Auth has STARTED, so the read would go out with no credential and be refused, and nothing would
 * read again.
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
        .finally(() => { if (_loadInFlight === run) { _loadInFlight = null; _loadInFlightKey = null; _landed = []; } });
    _loadInFlight    = run;
    _loadInFlightKey = key;
    return run;
}

const CACHED_READ = 'served-from-cache';

/**
 * A read the SERVER did not answer is not a load. Offline, `getDocs` resolves from this device's cache, which can be
 * EMPTY; coverage from that would say "no saved changes", let a save delete nothing it should, and price a balance
 * too generously. So it is a FAILED load.
 * @param {{ metadata?: { fromCache?: boolean } }|null|undefined} snap  a Firestore snapshot
 */
function refuseCachedRead(snap) {
    if (snap?.metadata?.fromCache) throw Object.assign(new Error('Overrides read was served from the offline cache'), { code: CACHED_READ });
}

// ── A DELETE MAY NOT DESTROY A NEWER EDIT ── Admin's cache never refreshes on its own and a manual record has ONE id
// per member and day, so a delete of a row seen this morning could destroy a colleague's rewrite. Every delete
// compares what it removes with what this page showed (`sameOverrideRecord`) and refuses on any difference.
// THE COMPARISON AND THE DELETE ARE ONE TRANSACTION, never a re-read then a batch, which deletes an edit made between
// the two. The price: a delete needs a connection.

/** A refused delete's words. TRUE only of one transaction: a bulk delete refused after some of its chunks has its own
 *  words (admin-saved-changes.js). */
export const CHANGED_ELSEWHERE_LINE = asksReload('Someone else has changed this since your list loaded, so nothing was deleted. Reload the page to see the latest, then try again.');
/** The words when the check could not reach the server. */
export const UNCHECKED_DELETE_LINE = "Couldn’t check for newer changes, so nothing was deleted. Reconnect and try again.";

/** @typedef {import('firebase/firestore').DocumentReference} DocRef */
/** @typedef {import('firebase/firestore').DocumentData} DocData */
/**
 * The two writes a save of days makes, on a transaction, a batch, or `commitChecked`'s recorder.
 * @typedef {{ set: (ref: DocRef, data: DocData) => unknown, delete: (ref: DocRef) => unknown }} DayWriter
 */

/**
 * The cached rows whose server copy is no longer what this page showed (gone is not a difference). A PRE-CHECK
 * outside any transaction, so a list several chunks long is refused whole rather than part deleted; each chunk is
 * checked again in its own transaction.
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
 * Null when the rows may be deleted, else the line to show. Each item is the ROW the page showed (best) or an id
 * looked up in the cache; an unresolvable id is skipped.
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

/** What a refused delete or rewrite throws with; its `line` is what to show. */
export const DELETE_REFUSED = 'overrides/delete-refused';

/**
 * What a FAILED DELETE says on every Admin surface that deletes. It NEVER says "Couldn't save". In order:
 *   · REFUSED, with words of its own (`DELETE_REFUSED`, or another write still out: `sendAlone`) — nothing deleted;
 *   · OFFLINE (`unavailable`) — never blamed on anything else;
 *   · UNKNOWN OUTCOME (`unconfirmedWriteLine`) — it may still land, so never called a failure;
 *   · anything else — "<what> — " and the fix; a refusal of access is a sign-in, not a poor signal.
 * The ⚠ is part of the line (status-text.js keeps it from screen readers).
 * @param {any} err
 * @param {string} what the lead of the last branch: 'Couldn’t delete', 'Couldn’t delete those changes'
 * @param {string} [whose] whose records they are, NAMED once somebody else is chosen: a delete can fail late
 * @returns {string}
 */
export function deleteFailureLine(err, what, whose = '') {
    const chosen = /** @type {HTMLSelectElement|null|undefined} */ (globalThis.document?.getElementById?.('fieldMember'))?.value;
    const lead = `⚠ ${whose && chosen !== undefined && chosen !== whose ? `${whose}: ` : ''}`;
    if (typeof err?.line === 'string') return lead + err.line;   // a string: Safari gives every Error a line NUMBER
    if (err?.code === 'unavailable') return lead + 'You appear to be offline — reconnect and try again.';
    return lead + (unconfirmedWriteLine(err, 'this delete', 'Saved Changes') ?? `${what} — ${failureAdvice(err)}`);
}

/**
 * The rows as shown NOW: called when the person acts, before any await, so the comparison is with what they SAW.
 * @param {Iterable<string>} ids @returns {Array<string|any>}
 */
export function asShown(ids) {
    const byId = new Map(_allOverrides.map(o => [o.id, o]));
    return [...ids].map(id => byId.get(id) ?? id);
}

/**
 * Commit `write` in ONE transaction that first re-reads every document it deletes or overwrites and REFUSES — writing
 * nothing, `DELETE_REFUSED` with `line` — unless each is still what this page holds. On the server each must be:
 *  - for a row (best: `asShown`): the same record (`sameOverrideRecord`), or gone, unless its id is in `mustExist`;
 *  - for an id the cache does not hold: nothing at all (nobody was shown that record).
 * Firestore re-runs the function when a read document changes, so a late colleague's edit meets the comparison.
 *
 * ITS OWN WRITE IS NOT A COLLEAGUE'S: Firestore also re-runs after a commit whose ANSWER was lost, which may have
 * landed. A REWRITE would then meet its own record and say "nothing was saved": `alreadyDone(latest)`
 * recognises it (`done`).
 *
 * GONE ON THE FIRST ATTEMPT CAN BE A COLLEAGUE'S DELETE: an id in `mustExistFirst` gone at the first read is refused;
 * later, gone may be our own lost-answer delete. The leave sheet's removal needs it (al-leave-save.js): logging a
 * colleague's cancellation as its own would let Undo bring that leave back.
 *
 * A SAVE THAT KEEPS ITS OWN RECORD (`record`: al-line-move-save.js) writes it in the same transaction, so the record
 * IS the answer to "did this land?": read first, and where `landed` says yes nothing is written and `done` is true.
 *
 * An id in `mustBeAbsent` must hold NOTHING on the server whatever the cache now holds: the fixed id of a day shown
 * empty, where a colleague's save lands. A row given for the same id wins.
 *
 * THIS DEVICE'S OWN UNSENT SAVES GO FIRST: the transaction reads the SERVER, so a delete would "succeed" and the
 * queued save then put the record back. It waits until none of its records has this account's write on its way
 * (`whenOwnWritesSentFor`) — per record, because the SDK's whole-queue wait can be held for good by ANOTHER account's
 * leftover write. Still queued at the bound → `unavailable`: `commitChecked` holds a save behind the queue, and a
 * removal is refused.
 * @param {Iterable<string|{id: string}>} items
 * @param {(tx: DayWriter, latest: Map<string, any>) => void} write adds the writes to `tx`; `latest` is each id's
 *   server data (or null). Called again on every re-run
 * @param {{ mustExist?: Iterable<string>, mustBeAbsent?: Iterable<string>, mustExistFirst?: Iterable<string>,
 *           line?: string|((dates: string[]) => string),
 *           alreadyDone?: ((latest: Map<string, any>) => boolean)|null,
 *           record?: { ref: DocRef, landed: (now: DocData|null) => boolean }|null }} [opts]
 *   `line` may be a function of the changed DATES
 * @returns {Promise<{ done: boolean, latest: Map<string, any>, goneFirst: Set<string> }>} `done`: nothing needed writing; `latest`: the
 *   server's copies as the finishing attempt read them; `goneFirst`: ids shown here that were already deleted at the FIRST read, so by somebody
 *   else — an Undo that put those back would bring back leave a colleague had cancelled (1 Jan 2027)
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
    /** @type {Set<string>} */ let goneFirst = new Set();
    let attempt = 0;
    // Every record this commit reads or writes.
    if (!(await whenOwnWritesSentFor([...expected.keys()].map(id => doc(db, COLLECTIONS.overrides, id))))) {
        throw Object.assign(new Error('this device still has saves it has not sent'), { code: 'unavailable', unsent: true });
    }
    await runTransaction(db, async (/** @type {import('firebase/firestore').Transaction} */ tx) => {
        attempt++;
        const ids = [...expected.keys()];
        const [kept, ...snaps] = await Promise.all([record ? tx.get(record.ref) : null, ...ids.map(id => tx.get(doc(db, COLLECTIONS.overrides, id)))]);
        latest = new Map(ids.map((id, i) => [id, snaps[i].exists() ? snaps[i].data() : null]));
        if (attempt === 1) goneFirst = new Set(ids.filter(id => expected.get(id) && !latest.get(id)));
        done = !!record && !!record.landed(kept?.exists() ? kept.data() : null);
        if (done) return;
        const changed = ids.filter(id => {
            const now = latest.get(id), was = expected.get(id);
            return was === null ? now !== null
                : now === null ? required.has(id) || (attempt === 1 && requiredFirst.has(id)) : !sameOverrideRecord(was, now);
        });
        if (changed.length) {
            if (alreadyDone?.(latest)) { done = true; return; }
            const dates = [...new Set(changed.map(id => expected.get(id)?.date ?? latest.get(id)?.date).filter(Boolean))].sort();
            const text = typeof line === 'function' ? line(dates) : line;
            throw Object.assign(new Error(text), { code: DELETE_REFUSED, line: text, dates });
        }
        write(tx, latest);
    });
    return { done, latest, goneFirst };
}

/**
 * Delete `items` only if each is still what this page showed — ONE transaction, all or none. The one delete every
 * Admin surface makes; the week-grid save uses `commitIfUnchanged`.
 * @param {Iterable<string|{id: string}>} items rows as shown (`asShown`), or ids
 * @returns {Promise<Set<string>>} the ids somebody else had already deleted (`goneFirst`), for the Undo to leave alone
 */
export async function deleteIfUnchanged(items) {
    const list = [...items];
    return (await commitIfUnchanged(list, (tx) => {
        for (const x of list) tx.delete(doc(db, COLLECTIONS.overrides, typeof x === 'string' ? x : x.id));
    })).goneFirst;
}

// ── AN ORDINARY SAVE IS CHECKED TOO, WHENEVER THE SERVER CAN BE ASKED ── ONLINE in one transaction that refuses
// unless each day still holds what this page showed; OFFLINE as a batch held on the device, unchecked (offline-first;
// KNOWN_LIMITATIONS.md → "Two editors on one day").
// "Online" is a guess (`navigator.onLine` is true with no data), so a transaction that never reaches the server is
// taken as offline and the save held, rewriting the same fixed ids if a last attempt landed. Likewise when earlier
// saves are still queued: the held batch joins behind them, in order.


/**
 * Commit an ordinary save of days. `write` (sets at fixed ids, deletes of replaced copies) runs first against a
 * recorder, so the check knows each document from the save itself and recognises its own records after a lost answer.
 * @param {(w: DayWriter) => void} write
 * @param {{ shownFor: (memberName: string, date: string) => any, removed?: Iterable<string|{id: string}>,
 *           line: string|((dates: string[]) => string), holdOffline?: boolean, mustExistFirst?: Iterable<string>,
 *           onHeld?: () => void }} opts
 *   `shownFor`: the record the page showed for a day this save writes, or null; `removed`: the days it removes, as
 *   `commitIfUnchanged` takes them; `holdOffline: false` for a save that removes any: with no server it is refused,
 *   never held unchecked; `mustExistFirst`: as `commitIfUnchanged`; `onHeld`: told as the save is held on this device
 * @returns {Promise<{ checked: boolean, done: boolean, goneFirst: Set<string> }>} `checked` false: held unchecked, offline; `done`: the
 *   server already held exactly this save, so nothing was written; `goneFirst`: as `commitIfUnchanged`
 */
export async function commitChecked(write, { shownFor, removed = [], line, holdOffline = true, mustExistFirst = [], onHeld }) {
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
        // leave-sheet Save id or none (`uploadId`) — another writer's mark makes it somebody else's — and every
        // deleted copy gone. Never true of an empty save, whose empty `every` would call a refusal done.
        const stamp = new Date();
        const alreadyDone = (/** @type {Map<string, any>} */ latest) => sets.size > 0
            && [...sets].every(([id, data]) => sameOverrideRecord({ ...data, createdAt: stamp }, latest.get(id))
                && (data.uploadId ?? null) === (latest.get(id)?.uploadId ?? null))
            && [...deletes].every(id => latest.get(id) == null);
        try {
            const { done, goneFirst } = await commitIfUnchanged(items, write, { mustExist, mustBeAbsent, mustExistFirst, line, alreadyDone });
            return { checked: true, done, goneFirst };
        } catch (err) {
            if (!holdOffline || !NO_SERVER.has(/** @type {{ code?: string }|null|undefined} */ (err)?.code)) throw err;
        }
    }
    // HELD OFFLINE, a delete must travel with a set: a queued delete reads as no record, so the next online save's
    // check cannot see it and it would land after that save. A delete-only save is refused.
    const batch = writeBatch(db);
    let sets = 0, deletes = 0;
    write({ set: (/** @type {DocRef} */ ref, /** @type {DocData} */ data) => { sets++; batch.set(ref, data); },
        delete: (/** @type {DocRef} */ ref) => { deletes++; batch.delete(ref); } });
    if (deletes > 0 && sets === 0) {
        throw Object.assign(new Error('a save that only removes is never held offline'), { code: 'unavailable' });
    }
    onHeld?.();
    await batch.commit();
    return { checked: false, done: false, goneFirst: new Set() };
}

// ── MOVING A DAY BETWEEN ALLOWANCES REWRITES IT AS LEAVE ── so it goes through `commitIfUnchanged` too
// (admin-leave-year-save.js), or a stale page could RESURRECT cancelled leave or overwrite a new shift.

export const LEAVE_YEAR_CHANGED_LINE = asksReload('This day has changed since the page loaded, so nothing was saved. Reload the page to see the latest, then try again.');

/** Has the page already read what this read asks for? Then the list on screen stays while it is read AGAIN, and if that fails: coming back after five minutes
 *  swapped it for a skeleton, losing the reader's place, and with no signal for “can't be checked”, over records the page still held.
 *  @param {boolean} everyone @param {string} member */
const _held = (everyone, member) => (everyone ? coversEveryone(_coverage) : hasAuthorityFor(_coverage, member));

/** The list's loading skeleton for a member not yet read, nor for somebody no longer on screen, whose failed read draws nothing here: it would load for ever.
 *  @param {HTMLElement|null} tableBody @param {boolean} everyone @param {string} member @param {string} onScreen */
function drawUnread(tableBody, everyone, member, onScreen) {
    if (!everyone && member !== onScreen) return;
    if (!tableBody || _held(everyone, member)) return;
    tableBody.innerHTML = unreadListHtml('');
    const listCount = document.getElementById('listCount');
    if (listCount) listCount.textContent = 'Loading…';   // never “Error” over a list being asked for again
}

/** The list says its read failed, with a way to try again.
 *  @param {HTMLElement|null} tableBody @param {LoadFailure} failed @param {boolean} everyone @param {string} member */
function drawListFailed(tableBody, failed, everyone, member) {
    const held = _held(everyone, member), listCount = document.getElementById('listCount');
    if (held) _renderTable();
    else if (listCount) listCount.textContent = 'Error';
    if (!tableBody) return;
    // RETRY, NOT RELOAD, which re-runs sign-in and every card and discards staged edits. It asks again for what THIS read
    // asked for: a capped "All staff" read never covers a member, and would fail for ever.
    if (!held) tableBody.innerHTML = unreadListHtml(failed, everyone);
    if (failed !== 'offline') { if (held && everyone) tableBody.insertAdjacentHTML('afterbegin', staleListHtml(true)); return; }   // one member's: `renderTable` says it
    // Back online, it tries again by itself. ONE retry waits, the latest, not one per failed load.
    if (_onlineRetry) window.removeEventListener('online', _onlineRetry);
    _onlineRetry = () => { _onlineRetry = null; loadOverrides({ everyone }); };
    _onlineRetryEveryone = everyone;
    window.addEventListener('online', _onlineRetry, { once: true });
}

/** A member whose last read failed is being read again, so waiting and no longer stuck: “Try again” left “Couldn’t load…” up until the answer came, as if
 *  nothing had been pressed (1 Jan 2027). @param {boolean} everyone @param {string} member */
function askedAgain(everyone, member) {
    if (everyone || !_loadFailedFor.delete(member)) return;
    if (_held(everyone, member)) _renderTable();
    if (!_holdsWork()) _renderWeekGrid();
    _onAfterLoad();
}

/** A read's answer has gone in: newest first (a member read has no `orderBy`, so it comes in document-id order), with what landed since it began put back.
 *  @param {number} before how many had landed when it was asked for: those are in its answer, or changed since by somebody else */
function settleCache(before) {
    _allOverrides.sort(_newestDayFirst);
    for (const w of _landed.slice(before)) mergeWritten(w.written, w.gone);
}

/** @param {{ everyone: boolean, member: string }} opts @returns {Promise<void>} */
async function _loadOverridesInner(opts) {
    const member = opts.member ?? '';
    const everyone = opts.everyone ?? false;
    const tableBody = document.getElementById('overrideTableBody');
    const fieldMember = /** @type {HTMLSelectElement|null} */ (document.getElementById('fieldMember'));
    // Nothing to query, and claiming a load would grant authority over a member never read.
    if (!everyone && !member) { _renderTable(); _resolveOverridesReady(); return; }   // …so the list says nobody is chosen
    // THE ALLOWANCES FROM THE CLERKS' SHEET (owner decision; al-contract.js), every member's, waited for only briefly
    // (header); a late answer redraws the banners and re-checks a bar already up.
    const figures = readAllowances(ADMIN_SCOPE, { waitMs: allowanceFiguresHeld() ? 0 : 1500, onLate: () => _onAfterLoad() });
    drawUnread(tableBody, everyone, member, fieldMember?.value ?? member);
    const before = _landed.length;
    askedAgain(everyone, member);
    try {
        if (everyone) {
            // CAP+1, so "more than CAP exist" is told apart from "exactly CAP".
            const snap = await getDocs(query(collection(db, COLLECTIONS.overrides), orderBy('date', 'desc'), limit(OVERRIDES_QUERY_CAP + 1)));
            refuseCachedRead(snap);
            /** @type {any[]} */ const rows = [];
            snap.forEach(/** @param {import('firebase/firestore').QueryDocumentSnapshot} d */ d => rows.push(overrideFromSnapshot(d)));
            await figures;
            // Say the list is partial rather than show it silently; the probe row goes.
            _overridesTruncated = snap.size > OVERRIDES_QUERY_CAP;
            if (_overridesTruncated) {
                rows.length = OVERRIDES_QUERY_CAP;
                console.warn(`[Admin] Override query hit the ${OVERRIDES_QUERY_CAP}-doc cap — oldest overrides not loaded. Consider archiving old overrides.`);
            }
            // Capped: keep what individually-read members hold from beyond the cap.
            _allOverrides = _overridesTruncated ? mergeCappedRead(_allOverrides, rows, _coverage.members) : rows;
            // A CAPPED read covers the LIST, never a write.
            _coverage = withAll(_coverage, { complete: !_overridesTruncated });
            // A COMPLETE read answers for every member, so no earlier failed read still stands. A capped one does
            // not.
            if (!_overridesTruncated) _loadFailedFor.clear();
            // A member on screen whom only an earlier COMPLETE read covered has just lost cover: queue their own
            // read, or their week sits on "Loading…" for ever.
            const onScreen = fieldMember?.value;
            if (onScreen && !hasAuthorityFor(_coverage, onScreen)) loadOverrides({ everyone: false, member: onScreen });
        } else {
            // ONE MEMBER, EVERY DATE: no cap, so no partial-list flag.
            const snap = await getDocs(query(collection(db, COLLECTIONS.overrides), where('memberName', '==', member)));
            refuseCachedRead(snap);
            /** @type {any[]} */ const fresh = [];
            snap.forEach(/** @param {import('firebase/firestore').QueryDocumentSnapshot} d */ d => fresh.push(overrideFromSnapshot(d)));
            await figures;
            // A replace, not a merge: a document the read does not contain has been deleted.
            _allOverrides = replaceMemberSlice(_allOverrides, member, fresh);
            _coverage = withMember(_coverage, member);
            _loadFailedFor.delete(member);
        }
        // THE CACHE AND THE SCREEN CHANGE TOGETHER: the figures were waited for above, so nothing is awaited in between.
        settleOnlineRetry(everyone);
        settleCache(before);
        _renderTable();
        const fieldDate = /** @type {HTMLInputElement|null} */ (document.getElementById('fieldDate'));
        // Do NOT redraw over the admin's work: on a slow first load they can already have chosen pills or ticked days
        // (`holdsWork`). The cache is updated either way; the week re-syncs on the next save or navigation.
        if (fieldMember?.value && fieldDate?.value && !_holdsWork()) _renderWeekGrid(); else _recount();
        _onAfterLoad();
    } catch (err) {
        console.error('[Admin] Load failed:', err);
        /** @type {LoadFailure} */
        const failed = /** @type {{ code?: string }|null|undefined} */ (err)?.code === CACHED_READ ? 'offline' : 'error';
        if (!everyone && member) _loadFailedFor.set(member, failed);
        // Repaint the week into its failed state rather than leave "Loading…" up — unless edits are staged, which a
        // failed refresh must not wipe.
        if (!_holdsWork()) _renderWeekGrid();
        // A range preview waiting on this member then says the read failed (admin-range-booking.js asks
        // `loadFailedFor`).
        _onAfterLoad();
        // THE LIST IS THE PERSON ON SCREEN'S: a read that fails for somebody they have since moved off says nothing in it.
        if (everyone || member === (fieldMember?.value ?? '')) drawListFailed(tableBody, failed, everyone, member);
    } finally {
        // The first read has settled, either way (later calls are a no-op).
        _resolveOverridesReady();
    }
}

/**
 * Ensure the cache holds this member authoritatively, fetching if not. Already covered, it resolves at once, so
 * switching back flashes no loading state.
 * @param {string} member
 * @returns {Promise<void>}
 */
export async function ensureMemberLoaded(member) {
    if (hasAuthorityFor(_coverage, member)) return;
    await loadOverrides({ everyone: false, member });
}

