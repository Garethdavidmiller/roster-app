// @ts-check
/**
 * calendar-day-sheet.js — the Calendar's panels as BOTTOM SHEETS on a phone (owner, 29 Nov 2026): the day
 * panel ("Do the day panel only for now") and then the leave panel ("Do the annual leave panel"). The drag on
 * a sheet's handle that closes it, and, for the day panel alone, the tapped day kept in view above it.
 *
 * Owns: whether a panel is a sheet NOW (`isSheet`), the drag (`wireSheetDrag`), and the lift that keeps the
 * tapped day clear of the sheet (`liftDayAboveSheet`), with the two decisions they make as pure functions
 * (`dragOutcome`, `liftFor`) for calendar-day-sheet.test.mjs.
 * Does NOT own: the sheets' SHAPE and slide (index.css, "The day and leave panels as SHEETS on a phone"), the
 * panels' content (calendar-al-lightbox.js) or their lifecycle (`createLightbox`, overlay.js), never bypassed.
 *
 * ONE DRAG FOR EVERY SHEET. `wireSheetDrag` takes the panel's own parts — its handle, its `.lb-content` and
 * its lightbox's close — and keeps no state outside the call, so each panel is one call with its own
 * elements (calendar-al-lightbox.js makes two) and the two sheets cannot come to feel different. A new sheet
 * is a `.dd-sheet` overlay, a `.dd-grab` handle and one more call, never a copy of this file.
 *
 * WHETHER IT IS A SHEET IS THE STYLESHEET'S ANSWER. The phone query in index.css sets `--dd-sheet: 1` on each
 * sheet's panel, and this module reads that rather than a width of its own: one breakpoint, written once, so
 * the drag and the lift cannot act on a centred panel the CSS has not made a sheet.
 *
 * A DRAG ENDS IN THE LIGHTBOX'S OWN CLOSE, never a hand-rolled hide: the close is what takes the Back entry
 * off, gives focus back (to the day, or the AL button) and unlocks the page, so a panel dragged away leaves
 * the history exactly as the ✕ does. The drag only moves the panel (`--dd-drag`, which the open rule's
 * transform reads) and decides; while a finger is down the panel wears `.is-dragging`, which takes its
 * transition away so it follows the finger, and giving it back on release is what animates the snap or the
 * slide away. Pointer Events, so a finger, a mouse and a pen are one handler (CLAUDE.md); the handle is
 * outside `#calendarDisplay`, so the month swipe (calendar-swipe.js) never sees the gesture.
 *
 * THE HANDLE IS FOR A POINTER ONLY; THE ✕ IS THE CLOSE (owner, 29 Nov 2026). Named "Close" beside the ✕, a
 * screen reader heard two closes in one dialog, and Tab stopped on both. So the handle is `aria-hidden` and
 * `tabindex="-1"` (index.html): never announced, never a Tab stop, and its press takes no focus
 * (`preventDefault` on `pointerdown`), so focus never lands on a control the accessibility tree does not
 * have. A tap on it still closes, and a drag still drags; the ✕ answers Enter, Space and Escape as before.
 *
 * THE TAPPED DAY STAYS ABOVE THE SHEET — the day panel's alone: the leave panel opens from a button, so it
 * lifts nothing, and index.css keys the lift to `#dayDetailLightbox`. A sheet rises over the last weeks of
 * the month, which is where a day near the end of it is. So before the open the sheet's height is measured
 * (the overlay shown for one synchronous read, invisible, nothing painted between) and the page's
 * `.container` is given the lift that clears the day, `--dd-lift`; index.css raises the page by it while
 * the sheet is up and settles it back as the sheet leaves. A TRANSFORM, NOT A SCROLL, for two reasons
 * measured on a 375×812 phone: the Calendar there scrolls only 58px, against the 238px a last-row day needs;
 * and `createLightbox` fixes the body at the scroll it finds and restores that scroll on close (overlay.js,
 * `lockBodyScroll`), so a scroll made for the sheet would have to live inside the lock. The transform leaves
 * the lock alone and the page returns to exactly where it was. A day already clear of the sheet lifts
 * nothing, and no lift takes the day's own top off the screen.
 */

/** Past this fraction of the sheet's height, a release closes it. */
export const SHEET_CLOSE_FRACTION = 0.25;
/** A downward flick at or above this speed (px/ms) closes it, however short. */
export const FLICK_PX_PER_MS = 0.5;
/** The least travel a flick needs, so a tap's jitter is never a flick. */
export const FLICK_MIN_PX = 12;
/** The space kept between the tapped day and the sheet's top edge. */
export const SHEET_GAP_PX = 12;

/**
 * Whether the panel is drawn as a bottom sheet now — the phone query in index.css says, by `--dd-sheet: 1`.
 * @param {Element|null|undefined} panel
 * @returns {boolean}
 */
export function isSheet(panel) {
    if (!panel || typeof getComputedStyle !== 'function') return false;
    return getComputedStyle(panel).getPropertyValue('--dd-sheet').trim() === '1';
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
 * How far to raise the page so the tapped day clears a sheet rising to `viewportH - sheetH`, never so far
 * that the day's own top leaves the screen.
 * @param {{ cellTop: number, cellBottom: number, viewportH: number, sheetH: number, gap?: number }} m
 * @returns {number} px, 0 when the day is already clear
 */
export function liftFor({ cellTop, cellBottom, viewportH, sheetH, gap = SHEET_GAP_PX }) {
    const over = cellBottom - (viewportH - sheetH - gap);
    if (!(over > 0)) return 0;
    return Math.max(0, Math.min(over, cellTop - gap));
}

/**
 * Before the day panel opens: give the page the lift that keeps the tapped day above the sheet (header
 * note), or none — written on every open, so an earlier day's lift never carries over. Where the panel is
 * centred, or there is no layout to measure, the lift is taken away.
 * @param {Element|null|undefined} cell  the day cell that was opened
 * @param {HTMLElement|null|undefined} overlay  the panel's `.lb-overlay`, still closed
 * @param {HTMLElement|null|undefined} panel  its `.lb-content`
 */
export function liftDayAboveSheet(cell, overlay, panel) {
    const page = /** @type {HTMLElement|null} */ (cell?.closest?.('.container') ?? null);
    if (!page?.style) return;
    if (!cell?.getBoundingClientRect || !overlay?.style || !panel || !isSheet(panel)) {
        page.style.removeProperty('--dd-lift');
        return;
    }
    const o = overlay.style;
    const was = [o.display, o.visibility];
    o.display = 'flex';
    o.visibility = 'hidden';
    const sheetH = panel.offsetHeight;
    [o.display, o.visibility] = was;
    const r = cell.getBoundingClientRect();
    const by = liftFor({ cellTop: r.top, cellBottom: r.bottom, viewportH: window.innerHeight, sheetH });
    page.style.setProperty('--dd-lift', `${Math.round(by)}px`);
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
        if (dy > 4) moved = true;
        trail.push({ y: e.clientY, t: e.timeStamp });
        while (trail.length > 2 && e.timeStamp - trail[0].t > 100) trail.shift();
        panel.style.setProperty('--dd-drag', `${dy}px`);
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
        panel.style.removeProperty('--dd-drag');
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
