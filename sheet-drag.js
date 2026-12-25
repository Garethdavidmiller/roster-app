// @ts-check
/**
 * sheet-drag.js — the app's phone BOTTOM SHEETS: whether a panel is one NOW (`isSheet`), and the drag on its handle
 * that closes it (owner decision): the Calendar's day and leave panels, the month picker, the dropdown lists, the date
 * picker and the Travel sheet.
 *
 * Does NOT own: the sheets' SHAPE and slide (shared-overlays.css, "BOTTOM SHEETS ON A PHONE", `.lb-sheet`), a panel's
 * content, its lifecycle (`createLightbox`, overlay.js, never bypassed), or the day panel's lift of the tapped day
 * (calendar-day-sheet.js).
 * No imports, nothing touched at import, so a module unit-tested in Node (select-sheet.js) can load it.
 *
 * ONE DRAG FOR EVERY SHEET, with no state outside the call, so no two sheets can come to feel different. A new sheet is
 * an `.lb-sheet` overlay, an `.lb-sheet-grab` handle and one more `wireSheetDrag`, never a copy of this file. The menu
 * drawer's swipe (drawer-drag.js) takes `dragOutcome` and `dragTrail` too, for the same reason.
 *
 * WHETHER IT IS A SHEET IS THE STYLESHEET'S ANSWER: shared-overlays.css's phone query sets `--lb-sheet: 1` on every
 * sheet's panel, so the drag cannot act on a centred panel the CSS has not made a sheet.
 *
 * A DRAG ENDS IN THE LIGHTBOX'S OWN CLOSE, never a hand-rolled hide: the close takes the Back entry off, gives focus
 * back and unlocks the page, exactly as the ✕ does, and a picker dragged away has picked nothing. The drag only moves
 * the panel (`--sheet-drag`, which the open rule's transform reads) and decides. While a finger is down the panel wears
 * `.is-dragging`, which removes its transition so it follows the finger; giving it back on release animates the snap or
 * slide. A handle is never inside `#calendarDisplay`, so the month swipe (calendar-swipe.js) never sees the gesture.
 *
 * THE HANDLE IS FOR A POINTER ONLY; THE ✕ IS THE CLOSE (owner decision): a second "Close" would be heard twice and stop
 * Tab twice. So every handle is `aria-hidden` and `tabindex="-1"`, and its press takes no focus (`preventDefault` on
 * `pointerdown`), so focus never lands on a control the accessibility tree does not have. The ✕ (the month picker's
 * Cancel) answers Enter, Space and Escape.
 */

/** Past this fraction of the sheet's height, a release closes it. */
export const SHEET_CLOSE_FRACTION = 0.25;
/** A downward flick at or above this speed (px/ms) closes it, however short. */
export const FLICK_PX_PER_MS = 0.5;
/** The least travel a flick needs, so a tap's jitter is never a flick. */
export const FLICK_MIN_PX = 12;

/**
 * Is the panel drawn as a bottom sheet now? (See the header.)
 * @param {Element|null|undefined} panel
 * @returns {boolean}
 */
export function isSheet(panel) {
    if (!panel || typeof getComputedStyle !== 'function') return false;
    return getComputedStyle(panel).getPropertyValue('--lb-sheet').trim() === '1';
}

/**
 * What a released drag does: close the sheet, or snap it back. Upward travel never closes.
 * @param {{ dy: number, height: number, velocity: number }} drag
 *   dy — px moved down (≤ 0 is none); height — the sheet's; velocity — px/ms downward at release
 * @returns {'close'|'snap'}
 */
export function dragOutcome({ dy, height, velocity }) {
    if (!(dy > 0) || !(height > 0)) return 'snap';
    if (dy >= height * SHEET_CLOSE_FRACTION) return 'close';
    if (velocity >= FLICK_PX_PER_MS && dy >= FLICK_MIN_PX) return 'close';
    return 'snap';
}

/**
 * The last 100 ms of a drag along one axis, and how fast it was let go. The RELEASE is noted too, so a finger held
 * still before it lets go is no flick.
 * @returns {{ start: (at: number, t: number) => void, note: (at: number, t: number) => void, velocity: () => number }}
 *   `velocity` in px/ms, positive the way `at` grows
 */
export function dragTrail() {
    /** @type {{ at: number, t: number }[]} */ let trail = [];
    return {
        start(at, t) { trail = [{ at, t }]; },
        note(at, t) {
            trail.push({ at, t });
            while (trail.length > 2 && t - trail[0].t > 100) trail.shift();
        },
        velocity() {
            const first = trail[0], last = trail[trail.length - 1];
            const ms = last.t - first.t;
            return ms > 0 ? (last.at - first.at) / ms : 0;
        },
    };
}

/**
 * Wire the sheet's handle: a drag down that closes or snaps back (`dragOutcome`), and a tap that closes. A drag never
 * also counts as a tap: the click that ends it is swallowed.
 * @param {{ handle: HTMLElement|null, panel: HTMLElement|null, close: () => unknown }} parts
 */
export function wireSheetDrag({ handle, panel, close }) {
    if (!handle || !panel) return;
    /** @type {number|null} */ let pointer = null;
    let startY = 0, dy = 0, height = 0, moved = false, swallowClick = false;
    const trail = dragTrail();

    handle.addEventListener('pointerdown', (e) => {
        swallowClick = false;
        if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0) || !isSheet(panel)) return;
        e.preventDefault();   // no focus on the handle (header)
        pointer = e.pointerId;
        startY = e.clientY;
        dy = 0;
        moved = false;
        height = panel.offsetHeight;
        trail.start(e.clientY, e.timeStamp);
        try { handle.setPointerCapture(e.pointerId); } catch { /* a pointer already gone: the up still ends it */ }
        panel.classList.add('is-dragging');
    });
    handle.addEventListener('pointermove', (e) => {
        if (e.pointerId !== pointer) return;
        dy = Math.max(0, e.clientY - startY);   // the sheet is already as high as it goes
        // …but upward is still a DRAG, never a tap, or the click a mouse sends on release closes the sheet.
        if (Math.abs(e.clientY - startY) > 4) moved = true;
        trail.note(e.clientY, e.timeStamp);
        panel.style.setProperty('--sheet-drag', `${dy}px`);
    });
    /** @param {PointerEvent} e @param {boolean} cancelled */
    const end = (e, cancelled) => {
        if (e.pointerId !== pointer) return;
        pointer = null;
        trail.note(e.clientY, e.timeStamp);
        panel.classList.remove('is-dragging');
        panel.style.removeProperty('--sheet-drag');
        swallowClick = moved;
        if (!cancelled && dragOutcome({ dy, height, velocity: trail.velocity() }) === 'close') close();
    };
    handle.addEventListener('pointerup', (e) => end(e, false));
    handle.addEventListener('pointercancel', (e) => end(e, true));
    handle.addEventListener('lostpointercapture', (e) => end(e, true));
    handle.addEventListener('click', (e) => {
        // `detail` is 0 for a click a key made, which is always a press.
        if (swallowClick && e.detail !== 0) { swallowClick = false; return; }
        swallowClick = false;
        close();
    });
}
