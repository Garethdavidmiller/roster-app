// @ts-check
/**
 * own-writes.js — how long a checked write waits for this device's OWN queued writes before it answers as offline,
 * and who is told when it waits (`watchOwnWritesWaits`). The Firestore calls are injected, so it runs in Node.
 * Callers import it from claim-retry.js.
 */

export const OWN_WRITES_WAIT_MS = 8000;

/**
 * Wait until every write THIS DEVICE has queued reached the server, or `ms` passes. A queued offline save shows as
 * saved, but a TRANSACTION reads the server: a checked delete would find nothing, say "Deleted", then the queued save
 * would put the record back.
 * `false` means "treat as offline" (offline, the queue never drains): a write-only save is held as a batch BEHIND the
 * queue, so order is kept; anything else is refused.
 * @param {() => Promise<void>} waitForPendingWrites  the SDK's, bound to the page's Firestore — it rejects
 *   ('cancelled') if the account changes while it waits, and that rejection is passed on
 * @param {number} [ms]
 * @param {{ onSettled?: (w: OwnWritesWait) => void, now?: () => number }} [diag]  told once how the wait ended,
 *   before the caller sees the answer; by default every `watchOwnWritesWaits` listener is
 * @returns {Promise<boolean>} true once the queue has drained; false when `ms` passed first
 */
export function ownWritesSent(waitForPendingWrites, ms = OWN_WRITES_WAIT_MS, { onSettled = _announceOwnWritesWait, now = Date.now } = {}) {
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let timer;
    const started = now();
    /** @param {OwnWritesOutcome} outcome */
    const tell = outcome => {
        try { onSettled({ ms: Math.max(0, now() - started), outcome }); } catch { /* a diagnostic never disturbs the save */ }
    };
    const limit = new Promise(resolve => { timer = setTimeout(() => resolve(false), ms); });
    return Promise.race([waitForPendingWrites().then(() => true), limit])
        .then(drained => { tell(drained ? 'drained' : 'ran out'); return drained; },
              err => { tell('failed'); throw err; })
        .finally(() => clearTimeout(timer));
}

// ── WHEN THE WAIT RUNS OUT, ASK THE RECORDS (owner decision) ──
// `waitForPendingWrites` counts every account's queue on this device (`@firebase/firestore` before 4.21.0), so a
// phone holding another account's unsent writes would run out the eight seconds on EVERY checked save. The check
// needs less: that no record THIS save touches has this account's write on its way, which the cache answers per
// record (`metadata.hasPendingWrites`). Clear → the transaction goes ahead; otherwise held or refused, writing
// nothing. Price, accepted: a phone with no data waits about sixteen seconds before a save is held.

/** @typedef {'clear'|'queued'|'unknown'} RecordsState */

/**
 * Does any record a checked save touches still have this account's own write on its way? Cache only. A record the
 * cache never held rejects `unavailable` → 'clear' (a queued write would have put it there); any other failure →
 * 'unknown', treated as 'queued'.
 * IT CANNOT SEE A QUEUED DELETE (it reads as no document, `hasPendingWrites` false). Costless today: offline deletes
 * always travel with a SET to the day's fixed id, which every caller passes; a delete-only held save is refused
 * (`commitChecked`).
 * @param {(ref: any) => Promise<any>} readFromCache  the SDK's `getDocFromCache`
 * @param {Iterable<any>} refs  every document the save writes or deletes
 * @returns {Promise<RecordsState>}
 */
export async function recordsClearOfOwnWrites(readFromCache, refs) {
    try {
        const states = await Promise.all([...refs].map(async ref => {
            try { return (await readFromCache(ref))?.metadata?.hasPendingWrites === true ? 'queued' : 'clear'; }
            catch (err) { return /** @type {{ code?: string }|null|undefined} */ (err)?.code === 'unavailable' ? 'clear' : 'unknown'; }
        }));
        return states.includes('queued') ? 'queued' : states.includes('unknown') ? 'unknown' : 'clear';
    } catch {
        return 'unknown';
    }
}

/** What the diagnostic says after "ran out", per answer. @type {Record<RecordsState, string>} */
const RECORDS_WORDS = { clear: 'its records clear', queued: 'a record still queued', unknown: 'records unreadable' };

// ── ONLINE, THE RECORDS FIRST — ON EVERY PHONE (owner decision) ──
// So another account's leftover costs no wait: clear goes straight to the server, and the SDK wait is only for a
// record still queued or unanswerable. OFFLINE, the wait still comes first (held saves queue behind). Price,
// accepted: this account's unsent write to a record the save does NOT touch is not waited for — the transaction never
// reads it. The old `myb_queue_leftover` key is read by nothing and left in place.

/**
 * Whether this device's own unsent writes to `refs` have reached the server, for a checked save. ONLINE: records
 * first, clear → true at once; otherwise the queue wait, then the records again. OFFLINE: the wait first, then the
 * records. Told ONCE how it ended, for the slow-save line.
 * @param {() => Promise<void>} waitForPendingWrites
 * @param {(ref: any) => Promise<any>} readFromCache
 * @param {Iterable<any>} refs  every document the save writes or deletes
 * @param {number} [ms]
 * @param {{ onSettled?: (w: OwnWritesWait) => void, now?: () => number, online?: () => boolean }} [diag]
 *   `online`: whether the device says it is online (by default, and when it throws, it is)
 * @returns {Promise<boolean>}
 */
export async function ownWritesSentFor(waitForPendingWrites, readFromCache, refs, ms = OWN_WRITES_WAIT_MS,
    { onSettled = _announceOwnWritesWait, now = Date.now, online = () => true } = {}) {
    const started = now();
    const list = [...refs];
    // A holder, not a `let`: the wait reports into it from a callback, which a type check cannot follow.
    const heard = { wait: /** @type {OwnWritesWait|null} */ (null) };
    const tell = (/** @type {OwnWritesWait} */ w) => { try { onSettled(w); } catch { /* a diagnostic never disturbs the save */ } };
    const isOnline = (() => { try { return online() !== false; } catch { return true; } })();
    if (isOnline && await recordsClearOfOwnWrites(readFromCache, list) === 'clear') {
        tell({ ms: Math.max(0, now() - started), outcome: 'skipped, its records clear' });
        return true;
    }
    const drained = await ownWritesSent(waitForPendingWrites, ms, { onSettled: w => { heard.wait = w; }, now })
        .catch(err => { tell(heard.wait ?? { ms: Math.max(0, now() - started), outcome: 'failed' }); throw err; });
    if (drained) {
        tell(heard.wait ?? { ms: Math.max(0, now() - started), outcome: 'drained' });
        return true;
    }
    const records = await recordsClearOfOwnWrites(readFromCache, list);
    tell({ ms: heard.wait?.ms ?? Math.max(0, now() - started), outcome: `ran out, ${RECORDS_WORDS[records]}` });
    return records === 'clear';
}

// ── HOW EACH WAIT WENT, FOR THE SLOW-SAVE DIAGNOSTIC ──
// A save that takes about 8 seconds could be `waitForPendingWrites` never answering or Firestore's own transaction
// retries, so every wait says how it went. slow-save.js listens for the span of each save and error-reporter.js
// writes it on the diagnostic line. A plain list, not a DOM event, so Node can run it.

/**
 * @typedef {'drained'|'ran out'|'failed'|`ran out, ${string}`|`skipped, ${string}`} OwnWritesOutcome
 * 'failed': the SDK abandoned the wait (the account changed). "ran out, …" adds what the per-record check found;
 * "skipped, …": the records were asked first and were clear.
 */
/** @typedef {{ ms: number, outcome: OwnWritesOutcome }} OwnWritesWait */

/** @type {Set<(w: OwnWritesWait) => void>} */
const _ownWritesWatchers = new Set();

/**
 * Hear how every wait ends, until the returned unsubscribe is called.
 * @param {(w: OwnWritesWait) => void} cb
 * @returns {() => void}
 */
export function watchOwnWritesWaits(cb) {
    _ownWritesWatchers.add(cb);
    return () => { _ownWritesWatchers.delete(cb); };
}

/** One that throws silences nobody else, and never the save. @param {OwnWritesWait} w */
function _announceOwnWritesWait(w) {
    for (const cb of [..._ownWritesWatchers]) {
        try { cb(w); } catch { /* a diagnostic never disturbs the save */ }
    }
}
