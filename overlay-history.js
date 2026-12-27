// @ts-check
/**
 * overlay-history.js — The overlay layer's Android Back history: the LIFO stack of close handlers, the popstate
 * listener that drives it, the external pop owners (the nav drawer), `whenHistorySettled`, and `followLinkOutOf` for a
 * link that leaves the page from inside a lightbox. overlay.js RE-EXPORTS every name, so import them from there.
 *
 * Opening any overlay pushes a shallow history entry and registers its close handler on a LIFO stack, so NESTED
 * overlays each have their own entry and Back closes only the topmost. Closing via a button pops that overlay's entry
 * with history.back(); the popstate echo is absorbed so its handler is not re-invoked. CLOSE ONE THING AT A TIME: two
 * closes in one tick are two steps back asked for at once, which Safari's engine may answer with one popstate. Wait for
 * the first (`whenHistorySettled`, or the promise `close()` returns).
 *
 * ONE STACK PER PAGE: the module-level state below is the page's single record of what is open. `followLinkOutOf` lives
 * here because it must read and pop that PRIVATE stack. It imports overlay-tap.js alone, a leaf, so nothing importing
 * overlay.js can make a cycle through it (import-graph.test.mjs).
 */
import { isPlainClick, noteOpened } from './overlay-tap.js';

// One close handler per pushed history entry.
/** @type {Function[]} */
let _backHandlers = [];
// Absorbs the popstate ECHO of a button-initiated history.back(). A counter, so overlapping button-closes stay balanced.
let _suppressPops = 0;
// True only while a popstate-invoked handler runs. Every lightbox's close calls _clearOverlayHistory() on the Back path
// too, where the browser already consumed the entry: it must be a no-op, or it would history.back() a SECOND overlay.
let _handlingPop = false;

/** THE ONE WAY an overlay or the drawer puts its entry in: a new one, or the one nothing answers (below). @param {object} state  its mark */
export function pushEntry(state) {
    if (_stranded()) history.replaceState(state, ''); else history.pushState(state, '');
}

/**
 * Push a shallow history entry so Android Back closes the overlay, and register its close handler. Idempotent per
 * handler: open() twice with no close between stacks no duplicate entry.
 * @param {Function} closeHandler
 */
export function _pushOverlayState(closeHandler) {
    if (_backHandlers.includes(closeHandler)) return;
    noteOpened();   // here and in the close below: Team View locks no scroll, and its button turns into "Month" under the finger
    pushEntry({ mybOverlay: true });
    _backHandlers.push(closeHandler);
}

/**
 * Is this overlay's close handler at the TOP of the stack, the one the user can actually see and use? Every open overlay
 * has its OWN `document` keydown listener, so without this one Escape closed them all: two one-time NOTICES, the one
 * beneath flagged seen by someone who never saw it.
 * **Fails OPEN.** A handler not on the stack is treated as topmost: a wrongly suppressed Escape traps a user in a
 * dialog, far worse than an extra close.
 * @param {Function} closeHandler
 */
export function _isTopOverlay(closeHandler) {
    if (!_backHandlers.includes(closeHandler)) return true;
    return _backHandlers[_backHandlers.length - 1] === closeHandler;
}

/**
 * Remove an overlay's history entry when it is closed by a button (not Back). Pass the overlay's own close handler so
 * its SPECIFIC entry goes: a double-tap on the ✕ during the fade then no-ops rather than popping the overlay BENEATH,
 * and a non-topmost overlay is safe. With no handler it pops the top. Either way it history.back()s ONE entry.
 * @param {Function} [closeHandler]
 */
export function _clearOverlayHistory(closeHandler) {
    if (_handlingPop) return;
    const idx = closeHandler ? _backHandlers.lastIndexOf(closeHandler) : _backHandlers.length - 1;
    if (idx < 0) return;   // already removed (a double-tap), or never registered
    _backHandlers.splice(idx, 1);
    noteOpened();
    _suppressPops++;
    history.back();
}

// External pop owners. nav-panel.js manages its OWN history entry (the drawer) outside this stack; uncoordinated, the
// drawer's popstate closed an unrelated overlay. An interceptor returning true claims the pop and leaves this stack
// untouched. Registered once, at module level, by the owner.
/** @type {Array<{ claims: () => boolean, holds: () => boolean }>} */
const _popInterceptors = [];
/** @param {() => boolean} claims  return true iff the current popstate belongs to you.
 *  @param {() => boolean} [holds]  have you an entry of your own in the history now? For an owner that pushes one. */
export function registerPopInterceptor(claims, holds = () => false) { _popInterceptors.push({ claims, holds }); }
/**
 * Absorb the NEXT popstate before it reaches the stack: for an external owner's button-initiated history.back(), whose
 * ownership flag is already cleared, so its interceptor cannot claim the echo.
 */
export function suppressNextPop() { _suppressPops++; }

// ── WHEN HAS A BUTTON-CLOSE ACTUALLY LANDED? ──
// The browser answers our history.back() with a popstate LATER. A history entry pushed in between (a dialog opened from
// a picker's callback) is the one that traversal pops, so the dialog closes as it opens. A fixed timer measures neither
// the fade nor the echo; this does.
/** @type {Array<() => void>} */ let _settleWaiters = [];
/** @type {any} */ let _settleFallback = null;
function _drainSettleWaiters() {
    clearTimeout(_settleFallback); _settleFallback = null;
    const fns = _settleWaiters; _settleWaiters = [];
    for (const fn of fns) {
        try { fn(); } catch (e) { console.error('[overlay] settle callback threw:', e); }
    }
}
/**
 * Run `fn` once no popstate echo from our own `history.back()` is outstanding: SYNCHRONOUSLY when none is (a
 * hardware-Back close issues none), else when it lands. A 500 ms fallback covers a browser that never sends one.
 * @param {() => void} fn
 */
export function whenHistorySettled(fn) {
    if (_suppressPops === 0) { fn(); return; }
    _settleWaiters.push(fn);
    if (!_settleFallback) _settleFallback = setTimeout(_drainSettleWaiters, 500);
}

// ── AN ENTRY NOTHING ANSWERS IS NEVER STOOD ON ──
// With nothing open, an overlay's entry is a Back that does nothing. A page comes to stand on one three ways: a RELOAD
// with something open (the app reloads itself for an update while the phone is put away); a notification TAPPED with
// something open, whose address goes above the entry; and FORWARD. So whatever opens next TAKES THE ENTRY OVER
// (`pushEntry`), and a page with nothing open steps off it, and off the one beneath. NEVER WHILE THE PAGE LOADS: the
// browser answers `history.back()` only afterwards, and by then a notice has an entry of its own, so closing it stepped
// back once more and left the app. ASKED OF THE PAGE EACH TIME, never remembered: a flag set at the start was still up
// after a Back pressed mid-load, and closing two things opened later left the page.
/** Is the page standing on an overlay's entry, or the drawer's (nav-panel.js)? A tapped `#link` stands on its own. */
const _onOverlayEntry = () => !!(globalThis.history?.state?.mybOverlay || globalThis.history?.state?.mybNavPanel);
/** …with nothing open that could answer it, and no Back of ours still on its way? */
const _stranded = () => _onOverlayEntry() && _suppressPops === 0 && _backHandlers.length === 0 && !_popInterceptors.some(o => o.holds());
/** Step off a stranded entry once this event's listeners have run: one may be opening something, which takes the entry over.
 *  Asked NOW as well as then: "Leave" over the About panel or the menu follows its link as the question's Back lands,
 *  letting go of the entry it is about to replace, and a step back there would cancel the leaving. */
function _stepOffIfStranded() {
    if (!_stranded()) return;
    setTimeout(() => {
        if (document.readyState !== 'complete' || !_stranded()) return;   // still loading: `load` asks again
        _suppressPops++;
        history.back();
    }, 0);
}
if (globalThis.document?.readyState === 'complete') _stepOffIfStranded();
else window.addEventListener('load', _stepOffIfStranded, { once: true });

window.addEventListener('popstate', () => {
    // Our own echo, or an external owner's (suppressNextPop). FIRST, so a claimed pop can never leak the counter.
    if (_suppressPops > 0) {
        _suppressPops--;
        _stepOffIfStranded();   // before the waiters, which may be leaving the page
        if (_suppressPops === 0 && _settleWaiters.length) _drainSettleWaiters();
        return;
    }
    // An external owner (the nav drawer) claims pops for its own live history entry.
    for (const { claims } of _popInterceptors) {
        try { if (claims()) return; } catch (_e) { /* interceptor must never break the stack */ }
    }
    const fn = _backHandlers.pop();
    // So the handler's own _clearOverlayHistory() is a no-op (the entry is gone).
    _handlingPop = true;
    try { fn?.(); } finally { _handlingPop = false; }
    _stepOffIfStranded();
});

// ── A LINK OUT OF THE PAGE FROM INSIDE A LIGHTBOX ──
// An open lightbox holds a history entry with THIS page's address, and a plain link followed from inside it stacks the
// next page on top of that entry, where Back returns: with the answered lightbox still up (from the back/forward cache),
// or to a page that has to step off it. So the lightbox's entry leaves the stack WITHOUT a `history.back()`, the lightbox
// closes as any close does (`onClose` runs), and `location.replace` puts the destination where the entry was.
// Taken over only for a plain click on a link to ANOTHER document in this tab; everything else is the browser's. Two
// cases keep the link's own push:
//   · an echo still on its way is waited for first (`whenHistorySettled`): "Leave" on the unsaved-work question
//     re-clicks the link as that dialog closes (page-session.js), and a replace issued while its `history.back()` is
//     pending would land on the wrong entry;
//   · a lightbox that no longer holds the TOP entry (closed by a ✕ or Back but still tappable in its fade, or under
//     another overlay) has no entry of its own to replace.

/**
 * Is this a link to another document in this tab: no fragment of this page, other scheme, new window or download?
 * @param {HTMLAnchorElement} link
 */
function _leavesThisDocument(link) {
    const raw = link.getAttribute('href') ?? '';
    if (!raw || raw.startsWith('#') || link.hasAttribute('download')) return false;
    if (link.target && link.target !== '_self') return false;
    let to;
    try { to = new URL(link.href); } catch { return false; }
    if (to.protocol !== 'https:' && to.protocol !== 'http:') return false;
    const here = new URL(location.href);
    return to.origin !== here.origin || to.pathname !== here.pathname || to.search !== here.search;
}

/**
 * Follow a click on a link inside an open lightbox by REPLACING the lightbox's history entry with the link's page (why:
 * above). Wire it as the link's click listener, or the panel's: it finds the link from the event's target.
 * @param {{ close: () => unknown }} lightbox  the `createLightbox` handle the link sits in
 * @param {MouseEvent} e  the click
 * @returns {boolean} true when it took the click over; false when the browser follows the link as it would
 */
export function followLinkOutOf(lightbox, e) {
    const link = /** @type {HTMLAnchorElement|null} */ (/** @type {any} */ (e?.target)?.closest?.('a[href]') ?? null);
    if (!link || e.defaultPrevented || !isPlainClick(e) || !_leavesThisDocument(link)) return false;
    e.preventDefault();
    const href = link.href;
    whenHistorySettled(() => {
        if (_backHandlers[_backHandlers.length - 1] !== lightbox.close) { location.assign(href); return; }
        _backHandlers.pop();   // its entry becomes the destination below
        lightbox.close();      // the usual close, but with no entry left it issues no history.back()
        location.replace(href);
    });
    return true;
}
