// @ts-check
/**
 * calendar-day-sheet.js — the day panel's LIFT on a phone (owner, 29 Nov 2026): while the day panel is a
 * bottom sheet, the tapped day is kept in view above it.
 *
 * Owns: the lift (`liftDayAboveSheet`) and the decision it makes as a pure function (`liftFor`, for
 * calendar-day-sheet.test.mjs); and the sheet's KIND, the tint it wears (`daySheetKind`), for the Calendar's and the
 * Links Selector's day panel alike.
 * Does NOT own: the sheet — whether a panel is one, and the drag on its handle — which is every sheet's
 * (sheet-drag.js), nor its shape and slide (shared.css, `.lb-sheet`), the panel's content
 * (calendar-al-lightbox.js) or its lifecycle (`createLightbox`, overlay.js).
 *
 * THE TAPPED DAY STAYS ABOVE THE SHEET — the day panel's alone: every other sheet opens from a button and
 * lifts nothing, and index.css keys the lift to `#dayDetailLightbox`. A sheet rises over the last weeks of
 * the month, where a day near its end is. So before the open the sheet's height is measured (the overlay
 * shown for one synchronous read, invisible, nothing painted between) and the page's `.container` is given
 * the lift that clears the day, `--dd-lift`; index.css raises the page by it while the sheet is up and
 * settles it back as the sheet leaves. A TRANSFORM, NOT A SCROLL, measured on a 375×812 phone: the Calendar
 * there scrolls only 58px, against the 238px a last-row day needs; and `createLightbox` fixes the body at the
 * scroll it finds and restores it on close (overlay.js, `lockBodyScroll`), so a scroll would have to live
 * inside the lock. The transform leaves the lock alone and the page returns to exactly where it was. A day
 * already clear of the sheet lifts nothing, and no lift takes the day's own top off the screen.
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

/**
 * THE DAY SHEET'S KIND, from the day that was tapped (the Satin check, 11 Dec 2026). The sheet's tint must match the cell
 * it opened from (calendar-al-lightbox.js: "the panel can never colour a shift differently from the cell that was
 * tapped"), so it reads the cell's own class — the class the app's `getShiftClass` gave it — and only when no cell is
 * given does it fall back to the sheet's words. Guessed from words alone, a Training day on a rest day ("Training —
 * Rest Day Working") turned RDW pink over a green cell, and a value the app cannot read turned green over a grey one.
 * One function for the Calendar and the Links Selector, whose copies of the word list had already drifted apart.
 * Since the Calendar's move to Satin only (docs/SATIN_ONLY_PLAN.md 2.11) each panel sets it as it opens; Satin's dress
 * set it before (satin-common.js).
 * @param {Element|null} cell the tapped day, if any
 * @param {string} words the sheet's shift words
 * @returns {string} early, late, night, spare, rdw, al, sick, other, rest or unknown
 */
export function daySheetKind(cell, words) {
    const m = (cell?.className ?? '').match(/\b(early|late|night)-shift\b|\b(spare|rdw|al|sick|other|rest|unknown)-day\b/);
    if (m) return m[1] ?? m[2];
    return /Rest Day Working|RDW/i.test(words) ? 'rdw' : /Early/i.test(words) ? 'early' : /Late/i.test(words) ? 'late'
        : /Night/i.test(words) ? 'night' : /Spare/i.test(words) ? 'spare' : /leave/i.test(words) ? 'al' : /Absent/i.test(words) ? 'sick'
        : /Rest/i.test(words) ? 'rest' : /Not recognised|Unknown/i.test(words) ? 'unknown' : 'other';
}
