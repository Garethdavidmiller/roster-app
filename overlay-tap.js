// @ts-check
/**
 * overlay-tap.js — What a tap means around something that opens: which taps close a lightbox (`closeOnBackdropTap`),
 * and which were never aimed at it at all. overlay.js RE-EXPORTS it: import from there, or from here in a module a test loads with no page.
 *
 * TWO KINDS OF TAP LAND ON A THING NOBODY AIMED AT, and both used to act on it:
 *
 *   1. THE SECOND HALF OF A DOUBLE TAP. Some people double-tap everything. The first tap opened the menu, and the
 *      second landed on whatever the menu had put under the finger: ☰ opened About, and the Calendar bar's 🚆 opened
 *      a railway's website. A ✕ uncovered the day beneath it, and opened that; a folded card opened and shut. So the
 *      second tap of one that changed what is under the finger is the same gesture, and does nothing. Only then: two
 *      quick taps on ▶ open nothing, so both turn the month. WITH A MOUSE THE BROWSER SAYS which click is a
 *      double click's second (`detail`), by the reader's own setting; a finger's taps each say 1, so they are measured
 *      here: the SAME SPOT, within `ONE_GESTURE_MS`.
 *   2. A TAP ALREADY ON ITS WAY WHEN SOMETHING OPENS BY ITSELF, over whatever was about to be tapped. A tap beside a
 *      notice's card closed it for good, marked as seen by somebody who never saw it; one on the unsaved-work offer's
 *      Discard deleted the kept work. So what nobody asked for takes no taps for its first `ONE_GESTURE_MS` (`arriving`).
 *
 * A key press, a screen reader's activation and a click made in code (`detail` 0) are answers and always count; ENTER HELD
 * DOWN is one press. Its repeats are clicks to Chrome and Edge, so half a second on a ✕ answered "Delete?", then "Delete
 * anyway" on the bar that had just taken the keyboard, then the next row's (1 Jan 2027).
 * No imports: a leaf. Tests: overlay-tap.test.mjs, e2e/double-tap.spec.js.
 */

/** A finger's two taps closer than this are one gesture. */
export const ONE_GESTURE_MS = 500;
/** …when they land within this of each other: a finger's width. */
const SAME_SPOT_PX = 40;

/** The last tap that counted, and whether anything has opened since. */
let _last = { at: -Infinity, x: 0, y: 0 };
let _openedSince = false;
/** Was the last press a finger's (or a pen's)? Asked of the press: Safari's `click` does not say. */
let _byTouch = false;

/** A control a tap turns into its OPPOSITE: a card's header, a fold, a menu, a day's type. Not a range's day, whose second
 *  tap is an answer of its own: a range of one. */
const FOLDS = '[aria-expanded], .card-header-toggle, summary, button[aria-pressed]';

/** Something new is under the finger: opened over the page or gone from it (`lockBodyScroll`, `unlockBodyScroll`), or a
 *  control that has just turned into its OPPOSITE in the same place (`FOLDS`; the two notification switches): the second
 *  half of a double tap on "Turn off" pressed "Turn on". */
export function noteOpened() { _openedSince = true; }

/** A press has begun. @param {{ pointerType?: string }} e */
export function notePress(e) { _byTouch = !!e.pointerType && e.pointerType !== 'mouse'; }

/**
 * Whether this click is the second half of the gesture that opened what is now under it. By the browser's own time of
 * the tap, not the time it is heard: a page busy for a second hands both taps over at once.
 * @param {{ detail: number, timeStamp: number, clientX: number, clientY: number }} e
 * @returns {boolean}
 */
export function isSameGesture(e) {
    if (!e.detail) return false;
    const again = _byTouch ? e.timeStamp - _last.at < ONE_GESTURE_MS && Math.hypot(e.clientX - _last.x, e.clientY - _last.y) < SAME_SPOT_PX
        : e.detail > 1;
    if (_openedSince && again) return true;
    _last = { at: e.timeStamp, x: e.clientX, y: e.clientY };
    _openedSince = false;
    return false;
}

// CAPTURE, on the document: before any control hears it.
globalThis.document?.addEventListener?.('pointerdown', notePress, true);
globalThis.document?.addEventListener?.('click', e => {
    if (isSameGesture(e)) { e.preventDefault(); e.stopImmediatePropagation(); }
    else if (/** @type {Element|null} */ (e.target)?.closest?.(FOLDS)) noteOpened();
}, true);

/** A key that is still down presses nothing twice. @param {KeyboardEvent} e */
export const dropHeldEnter = e => { if (e.repeat && e.key === 'Enter' && /** @type {Element|null} */ (e.target)?.closest?.('button, summary, [role="button"]')) { e.preventDefault(); e.stopPropagation(); } };   // stopped too: some hear Enter themselves, and a card opened and shut at every repeat
globalThis.document?.addEventListener?.('keydown', dropHeldEnter, true);

/** Does this click follow a link HERE: the main button, no key asking for a new tab, a window or a download? @param {MouseEvent} e */
export const isPlainClick = e => (e.button ?? 0) === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

/** On <body> while what has just opened by itself takes no taps (shared-overlays.css). */
const ARRIVING = 'overlay-arriving';
/** @type {ReturnType<typeof setTimeout>|undefined} */ let _arrived;
/** Something has opened by itself: hold its card and its backdrop still for one gesture's length, FROM THE FRAME THAT SHOWS
 *  IT: a page still starting can be busy for longer than that, and a tap made before anything was drawn was let through. */
export function arriving() {
    document.body.classList.add(ARRIVING);
    clearTimeout(_arrived);   // a second arrival has its own half second, not what is left of the first's
    const shown = () => { clearTimeout(_arrived); _arrived = setTimeout(() => document.body.classList.remove(ARRIVING), ONE_GESTURE_MS); };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(shown); else shown();
}

/**
 * Close on a tap on the BACKDROP: a press and a release on the overlay itself. A mouse drag from inside the card to the
 * backdrop (selecting a prompt's text) arrives as a `click` on the overlay and must not close it. A click with no press
 * seen (one made in code) still counts.
 * @param {Element} overlay
 * @param {() => void} close
 */
export function closeOnBackdropTap(overlay, close) {
    /** @type {EventTarget|null} */ let pressedOn = null;
    overlay.addEventListener('pointerdown', e => { pressedOn = e.target; });
    overlay.addEventListener('click', e => {
        const from = pressedOn;
        pressedOn = null;
        if (document.body?.classList.contains(ARRIVING)) return;
        if (e.target === overlay && (from === null || from === overlay)) close();
    });
}
