// @ts-check
/**
 * sheet-drag.js — the app's phone BOTTOM SHEETS: whether a panel is one now, and the drag on its handle that
 * closes it (owner, 29 Nov 2026: the Calendar's day and leave panels, then "Do the pickers too" — the month
 * picker, the dropdown lists and the date picker).
 *
 * Owns: whether a panel is a sheet NOW (`isSheet`), the drag (`wireSheetDrag`) and the decision it makes as a
 * pure function (`dragOutcome`, for sheet-drag.test.mjs).
 * Does NOT own: the sheets' SHAPE and slide (shared.css, "BOTTOM SHEETS ON A PHONE", `.lb-sheet`), a panel's
 * content, its lifecycle (`createLightbox`, overlay.js, never bypassed), or the day panel's lift of the tapped
 * day (calendar-day-sheet.js, the one sheet that moves the page).
 * Every page may import it: no imports, nothing touched at import, so a module unit-tested in Node
 * (select-sheet.js) can load it.
 *
 * ONE DRAG FOR EVERY SHEET. `wireSheetDrag` takes the panel's own parts — its handle, its `.lb-content` and
 * its lightbox's close — and keeps no state outside the call, so each sheet is one call with its own
 * elements and no two sheets can come to feel different. A new sheet is an `.lb-sheet` overlay, an
 * `.lb-sheet-grab` handle in its panel and one more call, never a copy of this file.
 *
 * WHETHER IT IS A SHEET IS THE STYLESHEET'S ANSWER. shared.css's phone query sets `--lb-sheet: 1` on every
 * sheet's panel, and this module reads that rather than a width of its own: the breakpoint lives in the CSS,
 * so the drag cannot act on a centred panel the CSS has not made a sheet.
 *
 * A DRAG ENDS IN THE LIGHTBOX'S OWN CLOSE, never a hand-rolled hide: the close is what takes the Back entry
 * off, gives focus back to the control that opened the panel and unlocks the page, so a panel dragged away
 * leaves the history exactly as the ✕ (or Cancel) does — and a picker dragged away has picked nothing. The
 * drag only moves the panel (`--sheet-drag`, which the open rule's transform reads) and decides; while a
 * finger is down the panel wears `.is-dragging`, which takes its transition away so it follows the finger,
 * and giving it back on release is what animates the snap or the slide away. Pointer Events, so a finger, a
 * mouse and a pen are one handler (CLAUDE.md); a handle is never inside the Calendar's `#calendarDisplay`,
 * so the month swipe (calendar-swipe.js) never sees the gesture.
 *
 * THE HANDLE IS FOR A POINTER ONLY; THE ✕ IS THE CLOSE (owner, 29 Nov 2026). Named "Close" beside the ✕, a
 * screen reader heard two closes in one dialog, and Tab stopped on both. So every handle is `aria-hidden`
 * and `tabindex="-1"`: never announced, never a Tab stop, and its press takes no focus (`preventDefault` on
 * `pointerdown`), so focus never lands on a control the accessibility tree does not have. A tap on it still
 * closes, and a drag still drags; the ✕ (the month picker's Cancel) answers Enter, Space and Escape as before.
 */

/** Past this fraction of the sheet's height, a release closes it. */
export const SHEET_CLOSE_FRACTION = 0.25;
/** A downward flick at or above this speed (px/ms) closes it, however short. */
export const FLICK_PX_PER_MS = 0.5;
/** The least travel a flick needs, so a tap's jitter is never a flick. */
export const FLICK_MIN_PX = 12;

/**
 * Whether the panel is drawn as a bottom sheet now — shared.css's phone query says, by `--lb-sheet: 1`.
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
 * Wire the sheet's handle: a drag down that follows the finger and closes past a quarter of the sheet or on
 * a flick, a snap back otherwise, and a tap that closes. A drag never also counts as a tap: the click that
 * ends it is swallowed (one with no pointer behind it, `detail` 0, is never swallowed).
 * @param {{ handle: HTMLElement|null, panel: HTMLElement|null, close: () => unknown }} parts
 */
export function wireSheetDrag({ handle, panel, close }) {
    if (!handle || !panel) return;
    /** @type {number|null} */ let pointer = null;
    let startY = 0, dy = 0, height = 0, moved = false, swallowClick = false;
    /** The last moves, for the release speed. @type {{ y: number, t: number }[]} */
    let trail = [];

    handle.addEventListener('pointerdown', (e) => {
        swallowClick = false;
        if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0) || !isSheet(panel)) return;
        e.preventDefault();   // no focus on a handle the accessibility tree does not have (header)
        pointer = e.pointerId;
        startY = e.clientY;
        dy = 0;
        moved = false;
        height = panel.offsetHeight;
        trail = [{ y: e.clientY, t: e.timeStamp }];
        try { handle.setPointerCapture(e.pointerId); } catch { /* a pointer already gone: the up still ends it */ }
        panel.classList.add('is-dragging');
    });
    handle.addEventListener('pointermove', (e) => {
        if (e.pointerId !== pointer) return;
        dy = Math.max(0, e.clientY - startY);   // upward does nothing: the sheet is already as high as it goes
        // …but it is still a DRAG, never a tap: travel either way past 4px swallows the click a mouse sends to the
        // captured handle on release, or an upward-only drag closed the sheet on a desktop window (bug check, 30 Nov 2026).
        if (Math.abs(e.clientY - startY) > 4) moved = true;
        trail.push({ y: e.clientY, t: e.timeStamp });
        while (trail.length > 2 && e.timeStamp - trail[0].t > 100) trail.shift();
        panel.style.setProperty('--sheet-drag', `${dy}px`);
    });
    /** @param {PointerEvent} e @param {boolean} cancelled */
    const end = (e, cancelled) => {
        if (e.pointerId !== pointer) return;
        pointer = null;
        // The release joins the trail, so a finger held still before it lets go is no flick.
        trail.push({ y: e.clientY, t: e.timeStamp });
        while (trail.length > 2 && e.timeStamp - trail[0].t > 100) trail.shift();
        const first = trail[0], last = trail[trail.length - 1];
        const ms = last.t - first.t;
        const velocity = ms > 0 ? (last.y - first.y) / ms : 0;
        panel.classList.remove('is-dragging');
        panel.style.removeProperty('--sheet-drag');
        swallowClick = moved;
        if (!cancelled && dragOutcome({ dy, height, velocity }) === 'close') close();
    };
    handle.addEventListener('pointerup', (e) => end(e, false));
    handle.addEventListener('pointercancel', (e) => end(e, true));
    handle.addEventListener('lostpointercapture', (e) => end(e, true));
    handle.addEventListener('click', (e) => {
        // `detail` is 0 for a click a key made (Enter, Space), which is always a press.
        if (swallowClick && e.detail !== 0) { swallowClick = false; return; }
        swallowClick = false;
        close();
    });
}
