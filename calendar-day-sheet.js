// @ts-check
/**
 * calendar-day-sheet.js — the day panel's LIFT on a phone (owner, 29 Nov 2026): while the day panel is a bottom
 * sheet, the tapped day is kept in view above it.
 *
 * Owns: the lift (`liftDayAboveSheet`) and the decision it makes as a pure function (`liftFor`, for
 * calendar-day-sheet.test.mjs).
 * Does NOT own: the sheet — whether a panel is one, and the drag on its handle — which is every sheet's, in
 * sheet-drag.js (moved there when the pickers became sheets too), nor its shape and slide (shared.css,
 * `.lb-sheet`), the panel's content (calendar-al-lightbox.js) or its lifecycle (`createLightbox`, overlay.js).
 *
 * THE TAPPED DAY STAYS ABOVE THE SHEET — the day panel's alone: every other sheet opens from a button, so it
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

import { isSheet } from './sheet-drag.js';

/** The space kept between the tapped day and the sheet's top edge. */
export const SHEET_GAP_PX = 12;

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

