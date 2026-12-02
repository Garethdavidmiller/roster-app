// @ts-check
/**
 * overlay-history.js — The overlay layer's Android Back history: the LIFO stack of close handlers, the
 * popstate listener that drives it, the external pop owners (the nav drawer), `whenHistorySettled`, and
 * `followLinkOutOf` for a link that leaves the page from inside a lightbox.
 *
 * overlay.js RE-EXPORTS every name here, so pages and modules import them from overlay.js, and
 * `createLightbox` — this stack's main client — stays there.
 *
 * Android Back: opening any overlay pushes a shallow history entry and registers its close handler on a LIFO
 * stack, so NESTED overlays (a lightbox over Team Week View) each get their own entry and Back closes only
 * the topmost — the lower one keeps its entry and closes on the next Back. (A single slot let the second
 * overlay clobber the first's registration, leaving the lower one open with no entry.) Closing via a button
 * pops that overlay's entry with history.back(); the popstate echo is absorbed so its handler is not re-invoked.
 *
 * ONE STACK PER PAGE. The module-level state below is the page's single record of what is open, and a module
 * URL is evaluated once, so importing this file directly or through overlay.js reaches the same stack.
 * `followLinkOutOf` lives here because it must read and pop the PRIVATE stack. No imports: a leaf, so nothing
 * importing overlay.js can make a cycle through it (import-graph.test.mjs). overlay-history.test.mjs holds
 * all of it without a DOM, loading a fresh copy per test.
 */

// LIFO stack of overlay close handlers — one per pushed history entry, so nested
// overlays stack instead of clobbering each other's Back registration.
/** @type {Function[]} */
let _backHandlers = [];
// Absorbs the popstate ECHO that a button-initiated history.back() fires (see
// _clearOverlayHistory) — a counter, not a boolean, so overlapping button-closes stay balanced.
let _suppressPops = 0;
// True only while a popstate-invoked handler runs. A _clearOverlayHistory() from inside such a handler (the
// browser already consumed the entry) must be a no-op, or it would history.back() a SECOND overlay — and Team
// view's toggle and every lightbox's close call it on the Back path.
let _handlingPop = false;

/**
 * Push a shallow history entry so Android Back closes the overlay, and register its close handler on the
 * stack. Idempotent per handler: re-registering the SAME overlay's close (open() twice with no close between)
 * stacks no duplicate entry.
 * @param {Function} closeHandler
 */
export function _pushOverlayState(closeHandler) {
    if (_backHandlers.includes(closeHandler)) return;
    history.pushState({ mybOverlay: true }, '');
    _backHandlers.push(closeHandler);
}

/**
 * Is this overlay's close handler at the TOP of the stack — the one the user can actually see and use?
 *
 * WHY. Every open overlay attaches its OWN `document` keydown listener, so one Escape fired all of them.
 * (Back consumes one entry per press, and the ✕ belongs to one overlay; Escape was the odd one out.) With two
 * one-time NOTICES open, one keypress ran both `onClose` callbacks, so the notice underneath was archived and
 * flagged seen by someone who never saw it — measured, not theorised.
 *
 * `_backHandlers` is reused rather than a second stack introduced: it is already the ordered record of what
 * is open, drives Back, and has tests; two stacks would be two things to keep in step.
 *
 * **Fails OPEN.** A handler not on the stack cannot be shown to be underneath anything, so it is treated as
 * topmost — a wrongly suppressed Escape traps a user in a dialog, far worse than an extra close.
 * @param {Function} closeHandler
 */
export function _isTopOverlay(closeHandler) {
    if (!_backHandlers.includes(closeHandler)) return true;
    return _backHandlers[_backHandlers.length - 1] === closeHandler;
}

/**
 * Remove an overlay's history entry when it is closed by a button (not Back). Pass the overlay's own close
 * handler so its SPECIFIC entry is removed: idempotent (a double-tap on the ✕ during the 500ms fade finds it
 * gone and no-ops rather than popping the overlay BENEATH) and safe for a non-topmost overlay. With no
 * handler it pops the top. Either way it history.back()s ONE entry, and _suppressPops absorbs the echo. A
 * no-op inside a popstate-invoked handler (_handlingPop): the browser already consumed that entry.
 * @param {Function} [closeHandler]
 */
export function _clearOverlayHistory(closeHandler) {
    if (_handlingPop) return;
    const idx = closeHandler ? _backHandlers.lastIndexOf(closeHandler) : _backHandlers.length - 1;
    if (idx < 0) return;   // already removed (double-tap) or not registered → idempotent no-op
    _backHandlers.splice(idx, 1);
    _suppressPops++;
    history.back();
}

// External pop owners. nav-panel.js manages its OWN history entry (the drawer) outside this stack, and
// without coordination the drawer's popstate — its history.back(), or a hardware Back while it is open —
// POPPED an unrelated overlay handler (closing the drawer over Team Week View kicked the user out of it). An
// interceptor returning true claims the pop and leaves this stack untouched. Registered once at module level
// by the owner (survives resetNavPanel cycles).
/** @type {Array<() => boolean>} */
const _popInterceptors = [];
/** @param {() => boolean} fn — return true iff the current popstate belongs to you. */
export function registerPopInterceptor(fn) { _popInterceptors.push(fn); }
/** Absorb the NEXT popstate before it reaches the overlay stack — for an external owner's
 *  button-initiated history.back() (its ownership flag is already cleared by then, so the
 *  interceptor can't claim the echo). */
export function suppressNextPop() { _suppressPops++; }

// ── WHEN HAS A BUTTON-CLOSE ACTUALLY LANDED? ────────────────────────────────────────────
// `_clearOverlayHistory` calls `history.back()`, and the browser answers with a popstate LATER. Anything that
// pushes a history entry in between (a dialog opened from a picker's callback) pushes it on top of the entry
// the traversal is about to pop, so the traversal pops the NEW entry: the dialog's own Back handler closes it
// as it opens. A fixed timer measures neither the fade nor the echo; this does.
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
 * Run `fn` once no popstate echo from our own `history.back()` is outstanding — SYNCHRONOUSLY when none is (a
 * hardware-Back close issues none), otherwise when the echo lands. A 500 ms fallback covers a browser that
 * never sends one, as `dismissOverlay` does for a missing `transitionend`; a later echo is absorbed as before.
 * @param {() => void} fn
 */
export function whenHistorySettled(fn) {
    if (_suppressPops === 0) { fn(); return; }
    _settleWaiters.push(fn);
    if (!_settleFallback) _settleFallback = setTimeout(_drainSettleWaiters, 500);
}

window.addEventListener('popstate', () => {
    // Absorb the echo from our own button-initiated history.back() (or an external owner's — see
    // suppressNextPop). Checked FIRST so a claimed/suppressed pop can never leak the counter.
    if (_suppressPops > 0) {
        _suppressPops--;
        if (_suppressPops === 0 && _settleWaiters.length) _drainSettleWaiters();
        return;
    }
    // An external owner (the nav drawer) claims pops for its own live history entry.
    for (const claims of _popInterceptors) {
        try { if (claims()) return; } catch (_e) { /* interceptor must never break the stack */ }
    }
    if (_backHandlers.length === 0) return;
    const fn = _backHandlers.pop();
    // Guard so the handler's own _clearOverlayHistory() call is a no-op (the entry is gone).
    _handlingPop = true;
    try { fn?.(); } finally { _handlingPop = false; }
});

// ── A LINK OUT OF THE PAGE FROM INSIDE A LIGHTBOX ──────────────────────────────────────
// An open lightbox holds a history entry with THIS page's address (`_pushOverlayState`), and a plain link
// followed from inside it — a notice's call to action, an About panel's page link — stacks the next page on
// top of that entry. Back then returns to it: from the back/forward cache with the answered lightbox still
// up, or, reloaded, to a page whose stack is empty — so the NEXT Back is a step nothing answers. The drawer
// REPLACES its entry with the destination (nav-panel.js); this is that move for a lightbox: its entry leaves
// the stack WITHOUT a `history.back()`, the lightbox closes as any close does (`onClose` runs), and
// `location.replace` puts the destination where the entry was, so Back lands on the page as it was before the
// lightbox opened.
// Taken over only for a plain click on a link to ANOTHER document in this tab: a new tab or window, a
// download, mail or another scheme, a fragment of this page and a click already handled (`defaultPrevented`)
// are left to the browser. And two cases keep the link's own push:
//   · an echo still on its way is waited for first (`whenHistorySettled`) — "Leave" on the unsaved-work
//     question re-clicks the link as that dialog closes (page-session.js), and a replace issued while the
//     dialog's `history.back()` is pending would land on the wrong entry;
//   · a lightbox that no longer holds the TOP entry — closed by then (a ✕ or Back during the fade, when the
//     card can still be tapped), or under another overlay — has no entry of its own to replace.

/**
 * Is this a link to another document, opened in this tab — not a fragment of this page, mail or another
 * scheme, a new window or a download?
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
 * Follow a click on a link inside an open lightbox by REPLACING the lightbox's history entry with the
 * link's page (the reasoning is above). Wire it as the link's click listener, or the panel's: it finds the
 * link from the event's target.
 * @param {{ close: () => unknown }} lightbox  the `createLightbox` handle the link sits in
 * @param {MouseEvent} e  the click
 * @returns {boolean} true when it took the click over; false when the browser follows the link as it would
 */
export function followLinkOutOf(lightbox, e) {
    const link = /** @type {HTMLAnchorElement|null} */ (/** @type {any} */ (e?.target)?.closest?.('a[href]') ?? null);
    if (!link || e.defaultPrevented || !_leavesThisDocument(link)) return false;
    if ((e.button ?? 0) !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return false;   // a new tab or window
    e.preventDefault();
    const href = link.href;
    whenHistorySettled(() => {
        if (_backHandlers[_backHandlers.length - 1] !== lightbox.close) { location.assign(href); return; }
        _backHandlers.pop();   // its entry becomes the destination below, so nothing is left to pop it
        lightbox.close();      // the close every lightbox makes, without the history.back() it has no entry for
        location.replace(href);
    });
    return true;
}
