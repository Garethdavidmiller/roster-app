// @ts-check
/**
 * own-writes.js — how long a checked write waits for this device's OWN queued writes before it answers as
 * offline (`ownWritesSent`, `ownWritesSentFor`, `recordsClearOfOwnWrites`), and who is told when it waits
 * (`watchOwnWritesWaits`). The Firestore calls are injected, so it runs in a Node test. Re-exported by
 * claim-retry.js, the one place callers import it from.
 */

/** How long a checked write waits for this device's own queued writes before it answers as offline. */
export const OWN_WRITES_WAIT_MS = 8000;

/**
 * Wait until every write THIS DEVICE has queued reached the server, or `ms` passes. A queued offline save
 * shows as saved, but a TRANSACTION reads the server: a checked delete found nothing, said "Deleted", then
 * the queued save put the record back. Asked after the queue drains, server and device agree.
 * `ms` bounds it (offline, the queue never drains): `false` means "treat as offline" — a write-only save is
 * held as a batch BEHIND the queue, so order is kept; anything else is refused. With nothing queued the SDK
 * answers at once.
 * @param {() => Promise<void>} waitForPendingWrites  the SDK's, bound to the page's Firestore — it
 *        rejects ('cancelled') if the account changes while it waits, and that rejection is passed on
 * @param {number} [ms]
 * @param {{ onSettled?: (w: OwnWritesWait) => void, now?: () => number }} [diag]  told once how the
 *        wait ended and how long it took (below); by default every `watchOwnWritesWaits` listener is.
 *        Told as the answer settles, before the caller sees it; a throw from it changes nothing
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

// ── WHEN THE WAIT RUNS OUT, ASK THE RECORDS ── `waitForPendingWrites` looks past the signed-in account
// (`getHighestUnacknowledgedBatchId`, `@firebase/firestore` 4.19–4.20: an IDBKeyRange with no lower bound),
// so a phone holding the retired staff PIN's unsent writes ran out its eight seconds on EVERY checked save —
// and nobody can sign that account in to send them.
// The check needs less than an empty queue: that no record THIS save touches has this account's write on its
// way — answered per record from the cache (`metadata.hasPendingWrites`), where another account's queue does
// not show. So on running out, the records are asked (owner, 24 Nov 2026): clear → the transaction goes
// ahead; otherwise held or refused, writing nothing. Price: a phone with no data waits about sixteen seconds
// before a save is held — accepted.

/** @typedef {'clear'|'queued'|'unknown'} RecordsState */

/**
 * Does any record a checked save touches still have this account's own write on its way? Cache only, never
 * the network. A record the cache never held rejects `unavailable` → 'clear' (a queued write would have put
 * it there); any other failure → 'unknown', treated as 'queued'.
 * IT CANNOT SEE A QUEUED DELETE (read as no document, `hasPendingWrites` false, `@firebase/firestore`
 * 4.20.0). Costless today: offline deletes always travel with a SET to the day's fixed id, which every caller
 * passes; a delete-only held save is refused (`commitChecked`).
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

// ── ONLINE, THE RECORDS FIRST — ON EVERY PHONE (owner, 27 Nov 2026) ── The leftover never leaves (4.20.0
// still looks past the account), and a per-phone note still cost eight seconds and a "Slow save (diagnostic)"
// each week. So online, EVERY checked save asks its own records first; clear goes straight to the server, and
// the SDK wait is only for a record still queued or unanswerable. OFFLINE, the wait still comes first (held
// saves queue behind, and a run-out there is this account's own queue).
// Price (accepted): this account's unsent write to a record the save does NOT touch is not waited for — the
// transaction never reads it. The old `myb_queue_leftover` key is read by nothing and left in place.

/**
 * Whether this device's own unsent writes to `refs` have reached the server, for a checked save. ONLINE:
 * records first, clear → true at once; otherwise the queue wait (`ownWritesSent`), then the records again.
 * OFFLINE: the wait first, then the records. Told ONCE how it ended ("skipped, its records clear", "drained",
 * "failed", "ran out, <records>") for the slow-save line.
 * @param {() => Promise<void>} waitForPendingWrites
 * @param {(ref: any) => Promise<any>} readFromCache
 * @param {Iterable<any>} refs  every document the save writes or deletes
 * @param {number} [ms]
 * @param {{ onSettled?: (w: OwnWritesWait) => void, now?: () => number, online?: () => boolean }} [diag]
 *        `online`: whether the device says it is online (by default, and when it throws, it is)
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
    // Offline, or one of ours is still on its way, or unreadable: wait for it, exactly as before.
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

// ── HOW EACH WAIT WENT, FOR THE SLOW-SAVE DIAGNOSTIC ──────────────────────────────────
//
// An installed iPhone app sent three "Slow save (diagnostic)" reports in one day, each EXACTLY 8.1s
// to be confirmed, on screen, its sign-in token back in 0.0s. Eight seconds is OWN_WRITES_WAIT_MS:
// one reading is that `waitForPendingWrites` never answers on that phone, the limit fires, and the
// save is then held as a batch the server confirms at once — every checked save ≥8s, and a checked
// removal refused, writing nothing. Another is Firestore's own transaction retries, which also take
// about eight seconds to give up. The report could not tell them apart, so every wait now says how
// it went: `ownWritesSent` hands `onSettled` its outcome, and by default announces it here, where
// slow-save.js listens for the span of each save (`trackOwnWritesWaits`) and error-reporter.js
// writes it on the diagnostic line. A plain in-module list rather than a DOM event: both modules
// import this one, and Node can run it.

/** @typedef {'drained'|'ran out'|'failed'|`ran out, ${string}`|`skipped, ${string}`} OwnWritesOutcome  'failed': the SDK abandoned the wait (the account changed); "ran out, …" adds what the per-record check found (`ownWritesSentFor`); "skipped, …": online, the records were asked first and were clear, so it did not wait */
/** @typedef {{ ms: number, outcome: OwnWritesOutcome }} OwnWritesWait */

/** @type {Set<(w: OwnWritesWait) => void>} */
const _ownWritesWatchers = new Set();

/**
 * Hear how every own-saves wait ends, from now until the returned unsubscribe is called.
 * @param {(w: OwnWritesWait) => void} cb
 * @returns {() => void}
 */
export function watchOwnWritesWaits(cb) {
    _ownWritesWatchers.add(cb);
    return () => { _ownWritesWatchers.delete(cb); };
}

/** Tell every watcher; one that throws silences nobody else, and never the save. @param {OwnWritesWait} w */
function _announceOwnWritesWait(w) {
    for (const cb of [..._ownWritesWatchers]) {
        try { cb(w); } catch { /* a diagnostic never disturbs the save */ }
    }
}
