// @ts-check
/**
 * slow-save.js — say so when a save is waiting for signal.
 *
 * ── WHY THIS EXISTS ─────────────────────────────────────────────────────────────────────
 *
 * With `persistentLocalCache` (firebase-client.js) a Firestore write lands in the phone's own database FIRST,
 * and `batch.commit()` resolves only when the SERVER acknowledges it — on a weak signal, as long as that
 * takes. A Save button sitting silently on "Saving 1 change…" was reported as a freeze; the write path was
 * correct, the silence was the defect.
 *
 * ── WHAT IT DOES, AND THE TWO THINGS IT DELIBERATELY DOES NOT ─────────────────────────────────────
 *
 * After SLOW_SAVE_MS without an answer it shows one line: the change is held on this phone and will send by
 * itself — or, for a transaction, which no device holds, that it needs the server and the page should stay
 * open. When the write settles the line goes, and the caller's own receipt or error takes over — this module
 * never touches the result.
 *
 *   1. It does not say "Saved". A held write can still be REFUSED by the server when it arrives (a signed-out
 *      session, a rule change), and Firestore then quietly undoes the local copy. "Saved" of a write the
 *      server has not seen is the one claim that could be false.
 *   2. It does not give the Save button back. A second tap on a write still unconfirmed duplicates a roster
 *      import (new ids) or re-writes a manual record still in flight (override-id.js) — which is why every
 *      write path disables its button before its first await. Explaining the wait is the fix; shortening it
 *      is not ours to do.
 *
 * `watchSlowCommit` is pure (timers injected) and unit-tested in slow-save.test.mjs. The DOM half holds one
 * live line and reference-counts, because two writes can wait at once and the first to finish must not take
 * down the notice the second still needs.
 */

import { hasUnconfirmedWrite, backgroundWritesInFlight, watchOwnWritesWaits } from './claim-retry.js';

/** How long a write may wait for the server before the app says why. */
export const SLOW_SAVE_MS = 8000;

/**
 * The one line shown while a write is waiting. It never says "saved" (see the header), nor "You can leave
 * this page": with the app open in a SECOND tab the SDK falls back to a memory-only cache (the IndexedDB
 * lease is single-tab), and a held write later REFUSED can only be retried while the page is open. It states
 * what is true and gives no instruction it cannot stand behind.
 */
export const SLOW_SAVE_TEXT =
    'Waiting for signal — your change is held on this device and will send automatically.';

/**
 * The line for a write that is one batch of SEVERAL. The roster upload and a long leave or absence range
 * commit in chunks, and only the chunk in flight is held on the device: a chunk not yet started exists
 * nowhere, so leaving loses every later one without an error. So this one asks them to stay.
 */
export const SLOW_SAVE_TEXT_BATCHED =
    'Waiting for signal — this save is still sending in parts. Keep this page open until it finishes.';

/**
 * The same two lines for a phone that says it IS online. The notice is a TIMER: it knows only that the server
 * has not answered within SLOW_SAVE_MS, never why — "Waiting for signal" on a phone with full bars was false
 * and sent the reader looking at their signal. So signal is named only when the browser reports being offline
 * (`navigator.onLine === false`), the one case where it is known. Neither line says "saved".
 */
export const SLOW_SAVE_TEXT_ONLINE =
    'Still sending — the server has not confirmed this change yet. It is held on this device and will send automatically.';
/** The online twin of SLOW_SAVE_TEXT_BATCHED. */
export const SLOW_SAVE_TEXT_BATCHED_ONLINE =
    'Still sending — this save is going in parts. Keep this page open until it finishes.';

/**
 * The lines for a write that is NOT held on the device: one made in a TRANSACTION — a delete that compares
 * what it removes with what the server holds, the week save that includes one, the leave-year move. A
 * transaction reaches the server or nothing happens, so "held on this device" would be false and leaving
 * would abandon it — this asks the reader to stay, like the batched lines.
 */
export const SLOW_SAVE_TEXT_UNHELD =
    'Waiting for signal — this change needs the server to confirm it. Keep this page open until it finishes.';
/** The online twin of SLOW_SAVE_TEXT_UNHELD. */
export const SLOW_SAVE_TEXT_UNHELD_ONLINE =
    'Still sending — the server has not confirmed this change yet. Keep this page open until it finishes.';

/** Is the browser reporting itself offline? Only `false` counts; an unknown is not a known outage. */
const _offline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/**
 * The line for the notice right now. A batched write wins, then one not held on the device: both ask
 * the reader to keep the page open, and either would be stranded by leaving it.
 * @param {boolean} batched @param {boolean} [held] false for a transaction (SLOW_SAVE_TEXT_UNHELD)
 */
export function slowSaveText(batched, held = true) {
    const off = _offline();
    if (batched) return off ? SLOW_SAVE_TEXT_BATCHED : SLOW_SAVE_TEXT_BATCHED_ONLINE;
    if (!held) return off ? SLOW_SAVE_TEXT_UNHELD : SLOW_SAVE_TEXT_UNHELD_ONLINE;
    return off ? SLOW_SAVE_TEXT : SLOW_SAVE_TEXT_ONLINE;
}

/**
 * The event a SLOW save announces twice, both carrying the save's `id`: `{ phase: 'slow', batched }` the
 * moment it passes SLOW_SAVE_MS, and `{ phase: 'done', ms, hiddenMs, onlineWhenSlow, batched, ok }` when it
 * settles (`hiddenMs`, the part of `ms` spent in the background — trackHiddenTime; `ownWrites`, how the wait
 * for this device's own unsent saves went — trackOwnWritesWaits). A diagnostic: error-reporter.js records the
 * case signal cannot explain (the browser said online). An event rather than an import, because this module
 * must stay free of Firebase so its rules can be unit-tested.
 */
export const SLOW_SAVE_EVENT = 'myb-slow-save';

/**
 * Watch a write promise and report when it is slow. Returns the SAME promise, so a caller's `await` sees
 * exactly the result or error it would have seen. `onSlow` fires at most once, only if the promise is still
 * unsettled after `ms`. `onDone` fires once on settlement, and ONLY if `onSlow` fired — a quick write shows
 * nothing and clears nothing.
 * @template T
 * @param {Promise<T>} promise
 * @param {{ ms?: number, onSlow?: () => void, onDone?: () => void,
 *           setTimer?: (fn: () => void, ms: number) => any, clearTimer?: (id: any) => void }} [opts]
 * @returns {Promise<T>}
 */
export function watchSlowCommit(promise, opts = {}) {
    const { ms = SLOW_SAVE_MS, onSlow = () => {}, onDone = () => {},
            setTimer = setTimeout, clearTimer = clearTimeout } = opts;
    let settled = false, slow = false;
    const timer = setTimer(() => { if (!settled) { slow = true; onSlow(); } }, ms);
    const finish = () => {
        settled = true;
        clearTimer(timer);
        if (slow) onDone();
    };
    // Observe without consuming: the rejection still reaches the caller through `promise` itself.
    promise.then(finish, finish);
    return promise;
}

/**
 * Is the page hidden right now — in the background, or behind a locked screen? `null` when the
 * browser cannot say, so an unknown is never read as "on screen".
 * @returns {boolean|null}
 */
const _pageHidden = () => {
    const state = /** @type {{ document?: Document }} */ (globalThis).document?.visibilityState;
    return typeof state === 'string' ? state === 'hidden' : null;
};

/**
 * Listen for the page going into or out of the background. Returns the way to stop listening, or
 * `null` when there is nothing to listen on.
 * @param {() => void} onChange
 * @returns {(() => void)|null}
 */
const _onVisibilityChange = onChange => {
    const doc = /** @type {{ document?: Document }} */ (globalThis).document;
    if (typeof doc?.addEventListener !== 'function') return null;
    doc.addEventListener('visibilitychange', onChange);
    return () => doc.removeEventListener('visibilitychange', onChange);
};

/**
 * A stopwatch for the time the page spends HIDDEN — in the background, or behind a locked screen — from now
 * until `stop()`.
 *
 * WHY: iOS FREEZES an installed app it has backgrounded and the wall clock runs on through the freeze, so a
 * save the server would confirm in a second can read as a minute (an 81.8s save online, its token back in
 * 0.0s). The hidden time beside the total says which: most of the wait hidden is the phone's, none of it the
 * connection's.
 *
 * It counts by the clock from the hidden moment to the visible one, so the frozen stretch counts although no
 * code ran. A frozen page can resume, run its overdue timers and settle the save BEFORE the queued
 * `visibilitychange` back to visible arrives (splash-watchdog.test.mjs pins the same order), so `stop()`
 * closes a stretch still open at its own moment rather than waiting for that event.
 *
 * `stop()` returns the hidden milliseconds, or `null` when they cannot be measured (no Page Visibility API,
 * or nothing to listen on) — never a 0, which would claim "on screen throughout". Pure: the three
 * dependencies are injected for the tests.
 * @param {{ isHidden?: () => boolean|null, subscribe?: (onChange: () => void) => ((() => void)|null),
 *           now?: () => number }} [deps]
 * @returns {{ stop: () => number|null }}
 */
export function trackHiddenTime({ isHidden = _pageHidden, subscribe = _onVisibilityChange, now = Date.now } = {}) {
    const unmeasured = { stop: () => null };
    try {
        const hiddenAtStart = isHidden();
        if (hiddenAtStart === null) return unmeasured;
        let total = 0;
        /** @type {number|null} */ let since = hiddenAtStart ? now() : null;
        // Math.max: a wall clock set backwards mid-save must not subtract time that was hidden.
        const close = () => { if (since !== null) { total += Math.max(0, now() - since); since = null; } };
        const unsubscribe = subscribe(() => {
            if (isHidden()) { if (since === null) since = now(); }
            else close();
        });
        if (typeof unsubscribe !== 'function') return unmeasured;
        // Once it has stopped listening nothing can open a stretch again, so a later call returns the
        // same figure.
        return { stop() { try { unsubscribe(); } catch { /* the figure stands without it */ } close(); return total; } };
    } catch {
        return unmeasured;   // a diagnostic must never disturb the save it describes
    }
}

/**
 * Hear the own-saves waits (`ownWritesSent`, claim-retry.js) that END from now until `stop()`, and sum them
 * up as the one that best explains a slow save.
 *
 * WHY: a checked save waits up to OWN_WRITES_WAIT_MS (eight seconds) for this device's earlier saves to reach
 * the server, so a wait that never drains reads as an 8s save (three reports of EXACTLY 8.1s). The line says
 * whether a wait ran and how.
 *
 * WHICH WAITS: those that END inside the save's span, not those that start in it — the wait runs
 * synchronously while the save's promise is being built, BEFORE it reaches withSlowSaveNotice. THE PRICE:
 * when two saves overlap, each hears the other's wait, so the reported wait can be the OTHER save's, and
 * `count` is waits heard, not saves. Nothing here can tell whose a wait was, so `withSlowSaveNotice` SAYS
 * when the span overlapped another save (`overlapped: true`, D-L4).
 *
 * THE SUMMARY: a wait that RAN OUT wins (the longest of them), because it alone puts eight seconds into a
 * save; otherwise the longest. `count` is how many ended in the span. `null` when none did — a save that does
 * not check never waits — or when listening failed. Pure: `subscribe` is injected for the tests.
 * @param {{ subscribe?: (cb: (w: { ms: number, outcome: string }) => void) => (() => void) }} [deps]
 * @returns {{ stop: () => ({ ms: number, outcome: string, count: number }|null) }}
 */
export function trackOwnWritesWaits({ subscribe = watchOwnWritesWaits } = {}) {
    try {
        /** @type {{ ms: number, outcome: string }|null} */ let best = null;
        let count = 0;
        let listening = true;
        // "ran out" and "ran out, <what the records said>" alike (ownWritesSentFor, claim-retry.js).
        const rank = (/** @type {{ ms: number, outcome: string }} */ w) => [String(w.outcome).startsWith('ran out') ? 1 : 0, w.ms];
        const unsubscribe = subscribe(w => {
            if (!listening || typeof w?.ms !== 'number' || !Number.isFinite(w.ms)) return;
            count++;
            const [a, b] = rank(w), [c, d] = best ? rank(best) : [-1, -1];
            if (a > c || (a === c && b > d)) best = { ms: w.ms, outcome: String(w.outcome) };
        });
        // Once it has stopped listening nothing can be added, so a later call returns the same summary.
        return { stop() {
            if (listening) { listening = false; try { unsubscribe(); } catch { /* the summary stands without it */ } }
            return best ? { ...best, count } : null;
        } };
    } catch {
        return { stop: () => null };   // a diagnostic must never disturb the save it describes
    }
}

let _waiting = 0;

/** @returns {HTMLElement|null} */
function _noticeEl() {
    if (typeof document === 'undefined') return null;
    let el = document.getElementById('slowSaveNotice');
    if (!el) {
        el = document.createElement('div');
        el.id = 'slowSaveNotice';
        el.setAttribute('role', 'status');
        el.setAttribute('aria-live', 'polite');
        el.hidden = true;
        document.body.appendChild(el);
    }
    return el;
}

/** The usual visually-hidden recipe (`.sr-only` in shared.css), inline because the notice's own id
 *  rule out-specifies a class: present for assistive tech, invisible on screen. */
const _UNSEEN = 'position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0';

/**
 * Draw the notice for the counts as they stand — three states.
 *
 * THE LIVE REGION IS THERE BEFORE ITS WORDS: a region that arrives already holding its text is commonly NOT
 * announced (MDN, "ARIA live regions": "Establish the live region before updating its content. Start with an
 * empty live region…"). So while any write is on its way the region is in the page empty and unseen; when one
 * turns slow, only its text changes, and the box appears. With nothing in flight it is hidden.
 */
function _render() {
    try {
        const el = _noticeEl();
        if (!el) return;
        const text = _waiting > 0 ? slowSaveText(_batchedWaiting > 0, _unheldWaiting === 0) : '';
        if (el.textContent !== text) el.textContent = text;   // an unchanged line is not re-announced
        el.style.cssText = _waiting > 0 || _inFlight === 0 ? '' : _UNSEEN;
        el.hidden = _waiting === 0 && _inFlight === 0;
    } catch { /* the notice must never disturb the save it describes */ }
}

/** Writes handed to withSlowSaveNotice and not yet settled, slow or not. */
let _inFlight = 0;
/** The span of each of those writes, so one can be marked as overlapped by another. @type {Set<{ overlapped: boolean }>} */
const _spans = new Set();
/** A number per save, so a listener can pair the two announcements of one save. */
let _saveSeq = 0;

/**
 * How many app writes are waiting on the server right now. A page that reloads itself (a service
 * worker update) asks this first: a range booking commits in chunks, and a reload between two of
 * them strands the rest (review A13).
 * @returns {number}
 */
export function writesInFlight() { return _inFlight + backgroundWritesInFlight() + (hasUnconfirmedWrite() ? 1 : 0); }
// …PLUS the background writes no page started (`trackBackgroundWrite`, claim-retry.js — the "own password"
// record), PLUS one while a write is UNCONFIRMED. A write abandoned on sign-out settles its promise here
// while Firestore still holds the write — and in a second tab that cache is memory-only, so an automatic
// reload would lose it. The reader is told to reload; that choice stays theirs, not the service worker's.

/** Waiting writes that are part of a batched save — while any is up, the stay-here line wins. */
let _batchedWaiting = 0;
/** Waiting writes not held on the device (transactions) — a stay-here line of their own. */
let _unheldWaiting = 0;

/**
 * Raise the notice for one more waiting write. Reference-counted: two writes can wait at once, and
 * the line must stay up until the LAST of them settles. A batched write anywhere in the set shows
 * the stay-here wording, because leaving would strand its later batches; so does one not held on the
 * device, which leaving would abandon.
 * @param {boolean} batched @param {boolean} held
 */
function _show(batched, held) {
    _waiting++;
    if (batched) _batchedWaiting++;
    if (!held) _unheldWaiting++;
    _render();
}

/**
 * Lower the notice for one settled write; it disappears only when none is left waiting, and falls
 * back to the ordinary wording once no batched or unheld write remains.
 * @param {boolean} batched @param {boolean} held
 */
function _hide(batched, held) {
    _waiting = Math.max(0, _waiting - 1);
    if (batched) _batchedWaiting = Math.max(0, _batchedWaiting - 1);
    if (!held) _unheldWaiting = Math.max(0, _unheldWaiting - 1);
    _render();
}

/**
 * Wrap an app write so a long wait for the server is explained on screen. Pass-through: the
 * caller awaits the result and handles success and failure exactly as before.
 * @template T
 * @param {Promise<T>} promise
 * @param {{ batched?: boolean, held?: boolean }} [opts]  `batched: true` when this write is one of several
 *   batches committed in sequence — the notice then asks the reader to stay (see SLOW_SAVE_TEXT_BATCHED);
 *   `held: false` when it is a TRANSACTION, never held on the device (see SLOW_SAVE_TEXT_UNHELD).
 * @returns {Promise<T>}
 */
export function withSlowSaveNotice(promise, { batched = false, held = true } = {}) {
    // Did another save share any part of this one's span? Then the own-saves wait it heard may be
    // that save's (trackOwnWritesWaits), and its report says so. Marked both ways: this one, if any
    // was already in flight, and every one in flight, by this one's arrival.
    const span = { overlapped: _spans.size > 0 };
    for (const other of _spans) other.overlapped = true;
    _spans.add(span);
    _inFlight++;
    _render();   // the live region goes into the page now, empty, so its words can be announced later
    // From the START, the span `ms` below covers: a phone usually freezes the app before the slow
    // moment, and it is the overdue timer, on the way back, that raises the notice (v25.87).
    const hidden = trackHiddenTime();
    const ownWrites = trackOwnWritesWaits();   // this save's own-saves wait, which ends inside its span
    const settle = () => { _spans.delete(span); _inFlight = Math.max(0, _inFlight - 1); _render(); hidden.stop(); ownWrites.stop(); };
    /** This save's own-saves summary, marked when another save overlapped it. */
    const ownWritesSummary = () => {
        const w = ownWrites.stop();
        return w && span.overlapped ? { ...w, overlapped: true } : w;
    };
    promise.then(settle, settle);   // observe only — the caller still sees the result or error
    // `window.__E2E?.slowSaveMs` is a TEST SEAM, the same shape as text-scale.js's: the e2e holds a
    // commit open and would otherwise sit through eight real seconds to see the notice. Nothing in
    // production sets __E2E, so production always waits SLOW_SAVE_MS.
    const seam = /** @type {any} */ (globalThis).__E2E?.slowSaveMs;
    const ms = typeof seam === 'number' && seam > 0 ? seam : SLOW_SAVE_MS;
    const started = Date.now();
    const id = ++_saveSeq;   // pairs this save's 'slow' with its 'done' when two overlap (v24.57)
    let onlineWhenSlow = true;
    /** @type {boolean} */ let ok = true;
    promise.then(() => { ok = true; }, () => { ok = false; });
    return watchSlowCommit(promise, {
        ms,
        onSlow: () => {
            onlineWhenSlow = !_offline();
            _show(batched, held);
            // The moment it BECOMES slow (v24.55), so a listener can measure what is slow while it
            // still is — error-reporter.js times a sign-in token here, to tell auth from transport.
            try { globalThis.dispatchEvent?.(new CustomEvent(SLOW_SAVE_EVENT, { detail: { phase: 'slow', id, batched } })); } catch { /* diagnostic only */ }
        },
        onDone: () => {
            _hide(batched, held);
            try {
                globalThis.dispatchEvent?.(new CustomEvent(SLOW_SAVE_EVENT, {
                    detail: { phase: 'done', id, ms: Date.now() - started, hiddenMs: hidden.stop(), ownWrites: ownWritesSummary(), onlineWhenSlow, batched, ok },
                }));
            } catch { /* a diagnostic must never disturb the save it describes */ }
        },
    });
}
