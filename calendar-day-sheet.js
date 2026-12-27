// @ts-check
/**
 * calendar-day-sheet.js — the day panel's LIFT on a phone (owner decision): while the panel is a bottom sheet, the
 * tapped day is kept in view above it.
 *
 * Owns: the lift (`liftDayAboveSheet`), its decision as a pure function (`liftFor`), the tint the sheet wears
 * (`daySheetKind`), where it says "Today" (`sayToday`), and the focus given back to a redrawn day (`refocusDay`).
 * Does NOT own: whether a panel is a sheet, and the drag on its handle (sheet-drag.js), its shape and slide
 * (shared-overlays.css, `.lb-sheet`), its content (calendar-al-lightbox.js) or its lifecycle (`createLightbox`,
 * overlay.js).
 *
 * THE LIFT IS THE DAY PANEL'S ALONE: every other sheet opens from a button (index-panels.css keys it to
 * `#dayDetailLightbox`). A sheet rises over the last weeks of the month. So before the open its height is measured
 * (the overlay shown invisibly for one synchronous read) and `.container` is given the lift that clears the day,
 * `--dd-lift`; index-panels.css raises the page by it and settles it back as the sheet leaves.
 * A TRANSFORM, NOT A SCROLL: a phone's Calendar scrolls far less than a last-row day needs, and `createLightbox`
 * fixes the body at its scroll and restores it on close (`lockBodyScroll`), so a scroll would fight the lock. A day
 * already clear lifts nothing, and no lift takes the day's own top off the screen.
 */

import { isSheet } from './sheet-drag.js';

/** The space kept between the tapped day and the sheet's top edge. */
export const SHEET_GAP_PX = 12;

/**
 * How far to raise the page so the tapped day clears a sheet of height `sheetH`, never so far that the day's own top
 * leaves the screen.
 * @param {{ cellTop: number, cellBottom: number, viewportH: number, sheetH: number, gap?: number }} m
 * @returns {number} px, 0 when the day is already clear
 */
export function liftFor({ cellTop, cellBottom, viewportH, sheetH, gap = SHEET_GAP_PX }) {
    const over = cellBottom - (viewportH - sheetH - gap);
    if (!(over > 0)) return 0;
    return Math.max(0, Math.min(over, cellTop - gap));
}

/**
 * Before the day panel opens: set the page's lift (header note), or remove it where the panel is centred or there is
 * no layout to measure. Written on every open, so an earlier day's lift never carries over.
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
 * THE DAY SHEET'S KIND, from the day that was tapped. The tint must match the cell, so it reads the cell's own class
 * and never the sheet's words: guessed from those, "Training — Rest Day Working" turned RDW pink over a green cell. One function for the Calendar and the Links Selector, so they cannot drift.
 * @param {Element|null} cell the tapped day
 * @returns {string} early, late, night, spare, rdw, al, sick, other, rest or unknown
 */
export function daySheetKind(cell) {
    const m = (cell?.className ?? '').match(/\b(early|late|night)-shift\b|\b(spare|rdw|al|sick|other|rest|unknown)-day\b/);
    return m?.[1] ?? m?.[2] ?? 'unknown';
}

/**
 * GIVE THE FOCUS BACK TO THE DAY A PANEL OPENED FROM. A read landing meanwhile rebuilds the grid, and a detached cell
 * cannot take focus (it falls to <body>, where ← → change month), so the same day in the new grid takes it, or the
 * grid's own entry cell. A cell still in the page is left to the lightbox's own return.
 * @param {HTMLElement|null} was the cell that had the focus
 */
export function refocusDay(was) {
    if (!was || was.isConnected) return;
    const cells = /** @type {HTMLElement[]} */ ([...document.querySelectorAll('#calendarDisplay .calendar-day:not(.other-month)')]);
    const cell = cells.find(c => c.dataset.detailDay === was.dataset.detailDay) ?? cells.find(c => c.tabIndex === 0);
    if (!cell) return;
    for (const c of cells) c.tabIndex = c === cell ? 0 : -1;
    cell.focus({ preventScroll: true });
}

/**
 * Say "Today" in words under the date, the gold ring's own meaning, and answer the markers left for the row of chips: a
 * chip of its own took a row to repeat what the heading can say in a word.
 * @template {{ label?: string }} M
 * @param {HTMLElement|null} el the heading's line @param {M[]} markers the day's, from `dayMarkers` @returns {M[]}
 */
export function sayToday(el, markers) {
    if (!el) return markers;
    el.hidden = !markers.some(m => m.label === 'Today');
    return markers.filter(m => m.label !== 'Today');
}
