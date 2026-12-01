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
 * Wait until every write THIS DEVICE has queued has reached the server — or `ms` passes first.
 *
 * ── WHY A CHECKED WRITE WAITS FOR IT ────────────────────────────────────────────────────
 *
 * A save made offline waits in the device's queue — across a closed app too, in the persistent
 * cache — and every read on the device shows it as saved. A TRANSACTION reads the server, never that
 * queue. So in the moments after the signal returned, a checked delete of such a record found
 * nothing there, counted it already gone and said "Deleted"; then the queued save landed and the
 * record was back. A checked rewrite was worse placed still: refused as somebody else's change, or
 * — where the day held nothing before — written, and then put back by the older queued save
 * (recorded in KNOWN_LIMITATIONS at v25.94, closed here). Asked after the queue has drained, the
 * server holds what the device shows, and the check compares like with like.
 *
 * `ms` bounds the wait: offline, the queue never drains. `false` then says "treat this as an offline
 * transaction" — a save that only writes is held as a batch, which joins the queue BEHIND what is
 * already there, so the order the device made them in is the order they land; anything else is
 * refused, writing nothing. With nothing queued the SDK answers at once, offline included.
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

// ── WHEN THE WAIT RUNS OUT, ASK THE RECORDS ───────────────────────────────────────────
//
// The wait above is for the WHOLE queue, and the SDK's queue can hold another ACCOUNT's unsent write:
// `waitForPendingWrites` finds the highest unsent batch without bounding the search to the signed-in
// account (`getHighestUnacknowledgedBatchId`, `@firebase/firestore` 4.19–4.20 — an IDBKeyRange with an
// upper bound and no lower one). A phone left holding the retired staff PIN's page views therefore ran
// out its eight seconds on EVERY checked save, online, and every checked removal was refused as
// offline — confirmed by the first "ran out" reading of the diagnostic below. Nobody can
// sign that account in now to send its queue.
//
// What the check needs is narrower than an empty queue: that none of the records THIS save touches
// still has a write of this account's on its way, because that is the write the transaction would
// misread. Firestore answers that per record — a document this account has written and not yet sent
// reads from the cache with `metadata.hasPendingWrites` — and another account's queue is not part of
// this account's view, so the leftover never shows there. So when the wait runs out, the records are
// asked (owner's choice of fix, 24 Nov 2026). Clear: the transaction goes ahead and asks the server as
// it would have. Anything else keeps the old answer — held or refused, writing nothing. The price: a
// phone with full bars and no data now spends the wait AND a transaction's own retries (about eight
// seconds more) before a save is held — sixteen in all, accepted.

/** @typedef {'clear'|'queued'|'unknown'} RecordsState */

/**
 * Does any record a checked save will touch still have this account's own write on its way?
 * Read from this device's cache alone, so it never waits on the network. A record the cache has never
 * held rejects with `unavailable` — nothing of ours can be queued for it, since a queued write puts the
 * record in the cache — and that is 'clear'. Any other failure is 'unknown', which the caller treats as
 * 'queued': a check the device cannot answer never lets a transaction through.
 *
 * IT CANNOT SEE A QUEUED DELETE. The SDK answers a record whose unsent write is a
 * DELETE as no document at all, with `hasPendingWrites` false (`@firebase/firestore` 4.20.0), so such a
 * record reads 'clear'. Today that costs nothing: the only deletes queued offline are the "copy it
 * replaces" deletes of a held Admin batch (admin-overrides.js), which always travel with a SET to the
 * day's fixed id in the same batch, and every caller passes that id, which does read as queued. A held
 * save that only deletes is refused rather than queued (`commitChecked`, admin-override-store.js).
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

// ── ONLINE, THE RECORDS FIRST — ON EVERY PHONE (owner, 27 Nov 2026) ──────────────────────────────────
//
// The fallback above rescued the save but not the eight seconds, and the leftover never leaves: nobody
// can sign the retired PIN account in to send its queue, and `@firebase/firestore` 4.20.0 — the newest
// release, checked in the published package — still looks past the signed-in account. A per-phone
// NOTE let a phone that had once seen it ask the records first; but every affected phone
// still spent eight seconds on its first checked save, and again each week when the note lapsed, and
// sent a "Slow save (diagnostic)" for each.
//
// So online, EVERY checked save asks its own records first. The records are the question the wait was
// standing in for — is a write of THIS account's to a record this save touches still on its way? —
// and a clear answer goes straight to the server, with no wait at all. The SDK's wait is now only for
// a record that IS still queued, or one the cache cannot answer, exactly as before.
//
// OFFLINE, the wait still comes first: an offline save that only writes is held as a batch BEHIND what
// is already queued, and an offline wait running out is this account's own queue, which the signal will
// send — not a leftover.
//
// The price (accepted for affected phones on 25 Nov 2026, now for every phone): this account's own
// unsent write to a record the save does NOT touch is not waited for. The transaction reads only the
// records it touches, so that write cannot be misread by it. The old note's key, `myb_queue_leftover`,
// is read by nothing now and stays where it was set: a dozen bytes, cleared with the site's data.

/**
 * Whether this device's own unsent writes to `refs` have reached the server, for a checked save.
 * ONLINE: `refs` are asked first, from the cache; clear → true at once ("skipped, its records clear").
 * A record still queued, or one the cache cannot answer, waits for the queue (`ownWritesSent`), and when
 * that runs out the records are asked again. OFFLINE: the wait first, then the records, as before.
 * Told ONCE how it ended — "skipped, its records clear", "drained", "failed", or "ran out, <what the
 * records said>" — so the slow-save line shows which way a save went.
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
