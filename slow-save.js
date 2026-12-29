// @ts-check
/**
 * slow-save.js — say so when a save is waiting for signal.
 *
 * With `persistentLocalCache` (firebase-client.js) a Firestore write lands in the phone's own database FIRST, and
 * `batch.commit()` resolves only when the SERVER acknowledges it, so on a weak signal "Saving 1 change…" reads as a
 * freeze. After SLOW_SAVE_MS without an answer (at once, with no signal) this shows one line: the change is held on
 * this phone and will send by itself or, for a transaction, which no device holds, that it needs the server and the
 * page should stay open. When the write settles the line goes, and the caller's own receipt or error takes over; this
 * module never touches the result.
 *
 * TWO THINGS IT DELIBERATELY DOES NOT DO:
 * 1. It does not say "Saved". A held write can still be REFUSED by the server when it arrives (a signed-out session,
 *    a rule change), and Firestore then quietly undoes the local copy.
 * 2. It does not give the Save button back. A second tap on a write still unconfirmed duplicates a roster import (new
 *    ids) or re-writes a manual record still in flight (override-id.js), which is why every write path disables its
 *    button before its first await.
 *
 * `watchSlowCommit` is pure (timers injected). The DOM half holds one live line and reference-counts, because two
 * writes can wait at once and the first to finish must not take down the notice the second still needs.
 */

import { hasUnconfirmedWrite, backgroundWritesInFlight, watchOwnWritesWaits } from './claim-retry.js';

/** A second save asked for while one is out: a page sends one at a time (`isSaveInFlight`, admin-week-editor.js). */
export const STILL_SAVING_LINE = 'Another change is still saving — try again when it has finished.';

/** How long a write may wait for the server before the app says why. */
export const SLOW_SAVE_MS = 8000;

/** …and how long when the browser already says it is offline: at once, bar a moment for the save to be put on hold, which
 *  decides the line. Eight silent seconds over a greyed Save read as a freeze (UX audit, 29 Dec 2026). */
export const OFFLINE_SAVE_MS = 400;

/**
 * The line while a write is waiting. It never says "saved", nor "You can leave this page": with the app open in a
 * SECOND tab the SDK falls back to a memory-only cache (the IndexedDB lease is single-tab), and a held write later
 * REFUSED can only be retried while the page is open.
 */
export const SLOW_SAVE_TEXT =
    'Waiting for signal — your change is held on this device and will send automatically.';

/**
 * The line for one batch of SEVERAL. The roster upload and a long leave or absence range commit in chunks, and only
 * the chunk in flight is held on the device, so leaving loses every later one without an error. So this one asks them
 * to stay.
 */
export const SLOW_SAVE_TEXT_BATCHED =
    'Waiting for signal — this save is still sending in parts. Keep this page open until it finishes.';

/**
 * The same two lines for a phone that says it IS online. The notice is a TIMER: it knows only that the server has not
 * answered, never why, so signal is named only when the browser reports being offline.
 */
export const SLOW_SAVE_TEXT_ONLINE =
    'Still sending — the server has not confirmed this change yet. It is held on this device and will send automatically.';
export const SLOW_SAVE_TEXT_BATCHED_ONLINE =
    'Still sending — this save is going in parts. Keep this page open until it finishes.';

/**
 * The lines for a write NOT held on the device: one made in a TRANSACTION (a delete that compares what it removes
 * with what the server holds, the week save that includes one, the leave-year move). It reaches the server or nothing
 * happens, so leaving would abandon it: this asks the reader to stay.
 */
export const SLOW_SAVE_TEXT_UNHELD =
    'Waiting for signal — this change needs the server to confirm it. Keep this page open until it finishes.';
export const SLOW_SAVE_TEXT_UNHELD_ONLINE =
    'Still sending — the server has not confirmed this change yet. Keep this page open until it finishes.';

/** Only `false` counts; an unknown is not a known outage. */
const _offline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/**
 * The line for the notice right now. A batched write wins, then one not held on the device: leaving the page would
 * strand either.
 * @param {boolean} batched @param {boolean} [held] false for a transaction (SLOW_SAVE_TEXT_UNHELD)
 */
export function slowSaveText(batched, held = true) {
    const off = _offline();
    if (batched) return off ? SLOW_SAVE_TEXT_BATCHED : SLOW_SAVE_TEXT_BATCHED_ONLINE;
    if (!held) return off ? SLOW_SAVE_TEXT_UNHELD : SLOW_SAVE_TEXT_UNHELD_ONLINE;
    return off ? SLOW_SAVE_TEXT : SLOW_SAVE_TEXT_ONLINE;
}

/**
 * The event a SLOW save announces twice, both carrying the save's `id`: `{ phase: 'slow', batched }` the moment it
 * passes SLOW_SAVE_MS (OFFLINE_SAVE_MS with no signal), and `{ phase: 'done', ms, hiddenMs, ownWrites, onlineWhenSlow, batched, ok }` when it settles
 * (`hiddenMs`: trackHiddenTime; `ownWrites`: trackOwnWritesWaits). A diagnostic: error-reporter.js records the case
 * signal cannot explain. An event rather than an import, because this module must stay free of Firebase so its rules
 * can be unit-tested.
 */
export const SLOW_SAVE_EVENT = 'myb-slow-save';

/**
 * Watch a write promise and report when it is slow. Returns the SAME promise, so a caller's `await` sees exactly the
 * result or error it would have seen. `onSlow` fires at most once, only if the promise is still unsettled after `ms`;
 * `onDone` fires once on settlement, ONLY if `onSlow` fired.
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

/** Is the page hidden now? `null` when the browser cannot say, never read as "on screen". @returns {boolean|null} */
const _pageHidden = () => {
    const state = /** @type {{ document?: Document }} */ (globalThis).document?.visibilityState;
    return typeof state === 'string' ? state === 'hidden' : null;
};

/**
 * Listen for the page going into or out of the background. Returns the way to stop, or `null` when there is nothing
 * to listen on.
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
 * A stopwatch for the time the page spends HIDDEN, in the background or behind a locked screen, from now until
 * `stop()`.
 *
 * WHY: iOS FREEZES an installed app it has backgrounded and the wall clock runs on, so a save the server would
 * confirm in a second can read as a minute. The hidden time beside the total says whether the wait was the phone's or
 * the connection's.
 *
 * It counts by the clock from the hidden moment to the visible one, so the frozen stretch counts although no code
 * ran. A frozen page can resume, run its overdue timers and settle the save BEFORE the queued `visibilitychange`
 * arrives, so `stop()` closes a stretch still open at its own moment.
 *
 * `stop()` returns the hidden milliseconds, or `null` when they cannot be measured, never a 0, which would claim "on
 * screen throughout".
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
        // A wall clock set backwards mid-save must not subtract time that was hidden.
        const close = () => { if (since !== null) { total += Math.max(0, now() - since); since = null; } };
        const unsubscribe = subscribe(() => {
            if (isHidden()) { if (since === null) since = now(); }
            else close();
        });
        if (typeof unsubscribe !== 'function') return unmeasured;
        // Nothing can open a stretch again, so a later call returns the same figure.
        return { stop() { try { unsubscribe(); } catch { /* the figure stands without it */ } close(); return total; } };
    } catch {
        return unmeasured;   // a diagnostic must never disturb the save it describes
    }
}

/**
 * Hear the own-saves waits (`ownWritesSent`, own-writes.js) that END from now until `stop()`, and sum them up as the
 * one that best explains a slow save.
 *
 * WHY: a checked save waits up to OWN_WRITES_WAIT_MS for this device's earlier saves to reach the server, so a wait
 * that never drains reads as an 8s save. The line says whether a wait ran and how.
 *
 * WHICH WAITS: those that END inside the save's span, not those that start in it: the wait runs while the save's
 * promise is being built, BEFORE it reaches withSlowSaveNotice. THE PRICE: when two saves overlap, each hears the
 * other's wait, and nothing here can tell whose it was. So `count` is waits heard, not saves, and
 * `withSlowSaveNotice` SAYS when the span overlapped another save (`overlapped: true`, D-L4).
 *
 * THE SUMMARY: a wait that RAN OUT wins (the longest of them), because it alone puts eight seconds into a save;
 * otherwise the longest. `count` is how many ended in the span. `null` when none did, or when listening failed.
 * @param {{ subscribe?: (cb: (w: { ms: number, outcome: string }) => void) => (() => void) }} [deps]
 * @returns {{ stop: () => ({ ms: number, outcome: string, count: number }|null) }}
 */
export function trackOwnWritesWaits({ subscribe = watchOwnWritesWaits } = {}) {
    try {
        /** @type {{ ms: number, outcome: string }|null} */ let best = null;
        let count = 0;
        let listening = true;
        // "ran out" and "ran out, <what the records said>" alike (ownWritesSentFor, own-writes.js).
        const rank = (/** @type {{ ms: number, outcome: string }} */ w) => [String(w.outcome).startsWith('ran out') ? 1 : 0, w.ms];
        const unsubscribe = subscribe(w => {
            if (!listening || typeof w?.ms !== 'number' || !Number.isFinite(w.ms)) return;
            count++;
            const [a, b] = rank(w), [c, d] = best ? rank(best) : [-1, -1];
            if (a > c || (a === c && b > d)) best = { ms: w.ms, outcome: String(w.outcome) };
        });
        // Nothing can be added now, so a later call returns the same summary.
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

/** The visually-hidden recipe (shared-base.css), inline because the notice's own id rule out-specifies a class. */
const _UNSEEN = 'position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0';

/**
 * Draw the notice for the counts as they stand.
 *
 * THE LIVE REGION IS THERE BEFORE ITS WORDS: one that arrives already holding its text is commonly NOT announced. So
 * while any write is on its way the region is in the page empty and unseen; when one turns slow, only its text
 * changes, and the box appears. With nothing in flight it is hidden.
 */
function _render() {
    try {
        const el = _noticeEl();
        if (!el) return;
        const text = _waiting > 0 ? slowSaveText(_batchedWaiting > 0, [..._heldAsks].every(held => held())) : '';
        if (el.textContent !== text) el.textContent = text;   // an unchanged line is not re-announced
        el.style.cssText = _waiting > 0 || _inFlight === 0 ? '' : _UNSEEN;
        el.hidden = _waiting === 0 && _inFlight === 0;
    } catch { /* the notice must never disturb the save it describes */ }
}

/** Writes handed to withSlowSaveNotice and not yet settled, slow or not. */
let _inFlight = 0;
/** Each of those writes, so one can be marked as overlapped by another. @type {Set<{ overlapped: boolean }>} */
const _spans = new Set();
/** Pairs the two announcements of one save. */
let _saveSeq = 0;

/**
 * How many app writes are waiting on the server right now. A page that reloads itself (a service worker update) asks
 * this first: a range booking commits in chunks, and a reload between two of them strands the rest.
 * @returns {number}
 */
export function writesInFlight() { return _inFlight + backgroundWritesInFlight() + (hasUnconfirmedWrite() ? 1 : 0); }
// …PLUS the background writes no page started (`trackBackgroundWrite`, write-gate.js), PLUS one while a write is
// UNCONFIRMED. A write abandoned on sign-out settles its promise here while Firestore still holds the write, in a
// second tab only in memory, so an automatic reload would lose it. Reloading stays the reader's choice.

/** Waiting writes that are part of a batched save. */
let _batchedWaiting = 0;
/** Each waiting write's own answer to "is it held on the device?". ASKED AT EACH DRAW: a save that could not reach the
 *  server as a transaction is then held as a batch (`commitChecked`, admin-override-store.js). @type {Set<() => boolean>} */
const _heldAsks = new Set();

/** Draw the notice again, for a waiting write whose answer has just changed. */
export function redrawSlowSaveNotice() { _render(); }

let _hearsSignal = false;

/**
 * Raise the notice for one more waiting write. The line stays up until the LAST of them settles.
 * @param {boolean} batched @param {() => boolean} held
 */
function _show(batched, held) {
    if (!_hearsSignal) {   // the signal comes and goes under a line that names it
        _hearsSignal = true;
        for (const e of ['online', 'offline']) globalThis.addEventListener?.(e, _render);
    }
    _waiting++;
    if (batched) _batchedWaiting++;
    _heldAsks.add(held);
    _render();
}

/** Lower the notice for one settled write. @param {boolean} batched @param {() => boolean} held */
function _hide(batched, held) {
    _waiting = Math.max(0, _waiting - 1);
    if (batched) _batchedWaiting = Math.max(0, _batchedWaiting - 1);
    _heldAsks.delete(held);
    _render();
}

/**
 * Wrap an app write so a long wait for the server is explained on screen. Pass-through: the caller handles success
 * and failure exactly as before.
 * @template T
 * @param {Promise<T>} promise
 * @param {{ batched?: boolean, held?: boolean|(() => boolean) }} [opts] `batched: true` when this write is one of several batches
 *   committed in sequence (SLOW_SAVE_TEXT_BATCHED); `held: false` when it is a TRANSACTION, never held on the device
 *   (SLOW_SAVE_TEXT_UNHELD); a function when that can change while it waits (`redrawSlowSaveNotice`).
 * @returns {Promise<T>}
 */
export function withSlowSaveNotice(promise, { batched = false, held = true } = {}) {
    // Did another save share any part of this one's span? Then the own-saves wait it heard may be that save's
    // (trackOwnWritesWaits). Marked both ways: this one, if any was already in flight, and every one in flight.
    const span = { overlapped: _spans.size > 0 };
    for (const other of _spans) other.overlapped = true;
    _spans.add(span);
    _inFlight++;
    _render();   // the live region goes into the page now, empty, so its words can be announced later
    // From the START, not the slow moment: a phone usually freezes the app before that, and it is the overdue timer,
    // on the way back, that raises the notice.
    const hidden = trackHiddenTime();
    const ownWrites = trackOwnWritesWaits();   // this save's own-saves wait, which ends inside its span
    const settle = () => { _spans.delete(span); _inFlight = Math.max(0, _inFlight - 1); _render(); hidden.stop(); ownWrites.stop(); };
    const ownWritesSummary = () => {
        const w = ownWrites.stop();
        return w && span.overlapped ? { ...w, overlapped: true } : w;
    };
    promise.then(settle, settle);   // observe only
    // `window.__E2E?.slowSaveMs` is a TEST SEAM. Nothing in production sets __E2E.
    const seam = /** @type {any} */ (globalThis).__E2E?.slowSaveMs;
    const ms = typeof seam === 'number' && seam > 0 ? seam : _offline() ? OFFLINE_SAVE_MS : SLOW_SAVE_MS;
    const started = Date.now();
    const id = ++_saveSeq;   // pairs this save's 'slow' with its 'done' when two overlap
    const heldNow = () => (typeof held === 'function' ? held() : held);
    let onlineWhenSlow = true;
    /** @type {boolean} */ let ok = true;
    promise.then(() => { ok = true; }, () => { ok = false; });
    return watchSlowCommit(promise, {
        ms,
        onSlow: () => {
            onlineWhenSlow = !_offline();
            _show(batched, heldNow);
            // While it still is slow, a listener can measure why: error-reporter.js times a sign-in token here, to
            // tell auth from transport.
            try { globalThis.dispatchEvent?.(new CustomEvent(SLOW_SAVE_EVENT, { detail: { phase: 'slow', id, batched } })); } catch { /* diagnostic only */ }
        },
        onDone: () => {
            _hide(batched, heldNow);
            try {
                globalThis.dispatchEvent?.(new CustomEvent(SLOW_SAVE_EVENT, {
                    detail: { phase: 'done', id, ms: Date.now() - started, hiddenMs: hidden.stop(), ownWrites: ownWritesSummary(), onlineWhenSlow, batched, ok },
                }));
            } catch { /* a diagnostic must never disturb the save it describes */ }
        },
    });
}
