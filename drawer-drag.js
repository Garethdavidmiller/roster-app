// @ts-check
/**
 * drawer-drag.js — the menu drawer SLIDES CLOSED under a finger, as a bottom sheet drags down (owner decision).
 *
 * Owns: the swipe on the open drawer and on the dim behind it (`wireDrawerDrag`), and its two pure decisions
 * (`drawerGesture`, `drawerDragOutcome`).
 * Does NOT own: the drawer's open and close (nav-panel.js — a swipe ends in that close, with its Back entry and focus),
 * its slide (shared-nav.css, `--drawer-drag`), or the rail (never open, so never dragged).
 *
 * THE SAME FEEL AS A SHEET: a release past a quarter of the drawer's width, or a flick, closes it; anything less snaps
 * back. The numbers are sheet-drag.js's (`dragOutcome`), so the two can never come to feel different.
 *
 * A SWIPE, NOT A HANDLE: the drawer is a list you also scroll and tap, so nothing happens until the finger has moved
 * 10px. Then a mostly LEFTWARD move is a drag, and anything else is the browser's for the rest of that touch. A tap
 * stays a tap; once a drag has begun, the click its release would send is swallowed, so a swipe from a pill never opens
 * the page. `touch-action: pan-y` on the drawer (shared-nav.css) is what lets a sideways move reach this file.
 *
 * While dragged the drawer wears `.is-dragging` (no transition, so it follows the finger) and the dim fades with it.
 */
import { dragOutcome } from './sheet-drag.js';

/** Travel before the gesture is read, so a tap's jitter is neither a drag nor a scroll. */
export const DRAWER_SLOP_PX = 10;
/** How long after a drag its release may still send a click. */
const SWALLOW_MS = 500;

/**
 * ZOOMED IN, A SIDEWAYS PAN IS THE READER'S. `touch-action: pan-y` takes sideways panning from the browser, so a reader
 * who had pinched in could not pan, and a leftward pan closed the drawer. While zoomed, `<html>` wears `drawer-zoomed`,
 * which gives panning back (shared-nav.css), and the swipe stands down. Set AHEAD of the touch, because the browser
 * reads `touch-action` when a finger lands. Watched once per page, however often the drawer is rebuilt.
 * @returns {boolean} whether the page is zoomed in now
 */
const zoomed = () => (globalThis.visualViewport?.scale ?? 1) > 1.01;
let watchingZoom = false;
function watchZoom() {
    if (watchingZoom || !globalThis.visualViewport) return;
    watchingZoom = true;
    const mark = () => document.documentElement.classList.toggle('drawer-zoomed', zoomed());
    globalThis.visualViewport.addEventListener('resize', mark);
    mark();
}

/**
 * A moved touch (dx, dy) is: undecided (null), the drawer's drag, or not ours (a scroll, a rightward push).
 * @param {number} dx  px moved right (negative is left)
 * @param {number} dy  px moved down
 * @returns {'drag'|'other'|null}
 */
export function drawerGesture(dx, dy) {
    if (Math.hypot(dx, dy) < DRAWER_SLOP_PX) return null;
    return dx < 0 && Math.abs(dx) > Math.abs(dy) ? 'drag' : 'other';
}

/**
 * What a released drag does: a bottom sheet's rule on its side, against the drawer's width.
 * @param {{ dx: number, width: number, velocity: number }} drag
 *   dx — px moved right (negative is left); width — the drawer's; velocity — px/ms rightward at release
 * @returns {'close'|'snap'}
 */
export function drawerDragOutcome({ dx, width, velocity }) {
    return dragOutcome({ dy: -dx, height: width, velocity: -velocity });
}

/**
 * Wire the swipe on the open drawer and on its dim. Every listener goes on the two elements, which a rebuild
 * (`resetNavPanel`) replaces, so the old listeners go with them.
 * @param {{ panel: HTMLElement|null, overlay: HTMLElement|null, isOpen: () => boolean, close: () => unknown }} parts
 *   isOpen — open as a drawer now (never as a rail); close — its own close, Back entry and all
 */
export function wireDrawerDrag({ panel, overlay, isOpen, close }) {
    if (!panel || !overlay) return;
    watchZoom();
    /** @type {number|null} */ let pointer = null;
    /** @type {HTMLElement|null} */ let source = null;
    /** @type {'drag'|'other'|null} */ let mode = null;
    let startX = 0, startY = 0, dx = 0, width = 0, swallowUntil = -1;
    /** The last moves, for the release speed. @type {{ x: number, t: number }[]} */
    let trail = [];

    /** @param {number} x @param {number} t */
    const note = (x, t) => {
        trail.push({ x, t });
        while (trail.length > 2 && t - trail[0].t > 100) trail.shift();
    };
    const release = () => {
        panel.classList.remove('is-dragging');
        overlay.classList.remove('is-dragging');
        panel.style.removeProperty('--drawer-drag');
        overlay.style.removeProperty('opacity');
    };

    /** Stop following this pointer, giving back whatever the drag changed. */
    const abandon = () => {
        if (mode === 'drag') release();
        pointer = null;
    };

    /** @param {PointerEvent} e */
    const down = (e) => {
        // A pointer still followed needs no reset: a decided drag holds its pointer, so its release always arrives
        // here, and an undecided one is abandoned by its first move.
        if (pointer !== null || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0) || !isOpen() || zoomed()) return;
        // A drag that starts in a field is the field's: a mouse dragged across the guide search selects its text.
        if (/** @type {Element} */ (e.target).closest?.('input, textarea, select, [contenteditable="true"]')) return;
        pointer = e.pointerId;
        source = /** @type {HTMLElement} */ (e.currentTarget);
        mode = null;
        startX = e.clientX;
        startY = e.clientY;
        dx = 0;
        width = panel.offsetWidth;
        trail = [{ x: e.clientX, t: e.timeStamp }];
    };
    /** @param {PointerEvent} e */
    const move = (e) => {
        if (e.pointerId !== pointer) return;
        // The drawer closed under the finger (Escape, Back), or a mouse is moving with no button down.
        if (!isOpen() || (e.pointerType === 'mouse' && e.buttons === 0)) { abandon(); return; }
        if (mode === null) {
            mode = drawerGesture(e.clientX - startX, e.clientY - startY);
            if (mode === 'other') { pointer = null; return; }   // a scroll or a push: the browser's for the rest of this touch
            if (mode === null) return;
            try { source?.setPointerCapture(e.pointerId); } catch { /* a pointer already gone: its up still ends it */ }
            panel.classList.add('is-dragging');
            overlay.classList.add('is-dragging');
            if (e.pointerType === 'mouse') globalThis.getSelection?.()?.removeAllRanges();   // a mouse had begun selecting text
        }
        dx = Math.min(0, e.clientX - startX);   // rightward does nothing: the drawer is already fully out
        note(e.clientX, e.timeStamp);
        panel.style.setProperty('--drawer-drag', `${-dx}px`);
        overlay.style.opacity = String(width > 0 ? Math.max(0, 1 + dx / width) : 1);
    };
    /** @param {PointerEvent} e @param {boolean} cancelled */
    const end = (e, cancelled) => {
        if (e.pointerId !== pointer) return;
        pointer = null;
        if (mode !== 'drag') return;   // a tap, or a move too small to decide: the click is the page's
        note(e.clientX, e.timeStamp);   // a finger held still before it lets go is no flick
        const first = trail[0], last = trail[trail.length - 1];
        const ms = last.t - first.t;
        const velocity = ms > 0 ? (last.x - first.x) / ms : 0;
        release();
        swallowUntil = e.timeStamp + SWALLOW_MS;
        // isOpen again: Back may have closed it meanwhile, and a second close would undo the first's lock.
        if (!cancelled && isOpen() && drawerDragOutcome({ dx, width, velocity }) === 'close') close();
    };
    /** @param {MouseEvent} e  a drag's release is never also a press on what it ended over */
    const click = (e) => {
        if (swallowUntil < 0 || !(e.timeStamp <= swallowUntil)) return;   // no drag just ended (or no time to tell)
        swallowUntil = -1;
        if (e.detail === 0) return;   // a click a key made (Enter, Space), or one code made, is always a press
        e.preventDefault();
        e.stopImmediatePropagation();
    };

    for (const el of [panel, overlay]) {
        el.addEventListener('pointerdown', down);
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', (e) => end(e, false));
        el.addEventListener('pointercancel', (e) => end(e, true));
        // Only the drag's OWN capture ending cancels it. A touch is first captured by the pill it went down on, and
        // that pill's loss bubbles here as the drag begins: read as a cancel, it ends every such swipe.
        el.addEventListener('lostpointercapture', (e) => { if (e.target === source) end(e, true); });
        el.addEventListener('click', click, true);
    }
    // Pressing a mouse on a link would start the browser's own drag, which cancels the pointer. Nothing in the drawer
    // is dragged that way.
    panel.addEventListener('dragstart', (e) => e.preventDefault());
}
