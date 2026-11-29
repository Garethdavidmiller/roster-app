// @ts-check
/**
 * calendar-month-jump.js — the Calendar's month/year jump picker (`#monthJumpOverlay`), opened from
 * the month heading (left calendar-app.js on 25 Nov 2026).
 *
 * Owns: filling the two selects once, opening the picker from the heading (click, Enter, Space),
 *   Go to month and Cancel, and closing it when Calendar access is lost.
 * Does NOT own: the displayed month (calendar-state.js), drawing it (`renderCalendar`, handed in),
 *   announcing it (`announceMonthChange`, handed in), or whether the Calendar is open
 *   (`getAccessType`, handed in; calendar-access.js decides).
 * Edit here for: the picker's behaviour. Its markup is in index.html.
 *
 * THE LINKS SELECTOR'S MONTH HEADING TOO (owner, 28 Nov 2026: "The month doesn't have the drop down selector in links
 * selector"). That page draws the Calendar's month and heading, and keeps its own month: it hands in `month` — what is
 * shown, how to move it, and the years it may reach — and the picker reads and writes that instead of calendar-state.js.
 * Without `month` the Calendar's behaviour is unchanged, its own state and CONFIG's years.
 *
 * ON A PHONE A BOTTOM SHEET (owner, 29 Nov 2026: "Do the pickers too"), as the day and leave panels are: the
 * markup's `lb-sheet` shapes it (shared.css) and its handle, `#monthJumpGrab`, closes it by a press or a drag
 * down through the picker's own close (sheet-drag.js) — so a month dragged away is a Cancel, never a Go. The
 * Links Selector's copy of the markup has no handle, and stays the centred dialog it was.
 */

import { CONFIG, MONTH_NAMES } from './roster-data.js';
import { createLightbox } from './overlay.js';
import { onCalendarAccess } from './calendar-access-state.js';
import { getDisplayMonth, getDisplayYear, setDisplayMonth, setDisplayYear } from './calendar-state.js';
import { wireSheetDrag } from './sheet-drag.js';

/**
 * @typedef {{ get: () => { year: number, month: number }, set: (year: number, month: number) => void,
 *   firstYear: number, lastYear: number }} MonthSource  a page's own month, and the years it may show
 */

/**
 * Wire the picker. A page without `#monthJumpOverlay` gets nothing, and returns null.
 * @param {{ renderCalendar: () => void, announceMonthChange: () => void, getAccessType: () => string, month?: MonthSource }} deps
 * @returns {{ open: () => void, close: () => void }|null} the picker, for a test; the page keeps nothing
 */
export function initMonthJump({ renderCalendar, announceMonthChange, getAccessType, month = undefined }) {
    /** @type {MonthSource} */
    const source = month ?? {
        get: () => ({ year: getDisplayYear(), month: getDisplayMonth() }),
        set: (y, m) => { setDisplayMonth(m); setDisplayYear(y); },
        firstYear: CONFIG.MIN_YEAR, lastYear: CONFIG.MAX_YEAR,
    };
    const overlay    = document.getElementById('monthJumpOverlay');
    const card       = document.getElementById('monthJumpCard');
    const selMonth   = /** @type {HTMLSelectElement} */ (document.getElementById('monthJumpMonth'));
    const selYear    = /** @type {HTMLSelectElement} */ (document.getElementById('monthJumpYear'));
    const btnConfirm = document.getElementById('monthJumpConfirm');
    const btnCancel  = document.getElementById('monthJumpCancel');
    if (!overlay) return null;

    // Populate year select once (CONFIG.MIN_YEAR..MAX_YEAR, or the page's own years)
    for (let y = source.firstYear; y <= source.lastYear; y++) {
        const opt = document.createElement('option');
        opt.value = String(y); opt.textContent = String(y);
        selYear.appendChild(opt);
    }
    // Populate month select once
    MONTH_NAMES.forEach((name, i) => {
        const opt = document.createElement('option');
        opt.value = String(i); opt.textContent = name;
        selMonth.appendChild(opt);
    });

    // Shared canonical lifecycle — adds the focus restore this picker
    // never had (closing used to drop keyboard focus to <body>).
    // No .lb-close button here: Cancel is the close control.
    const picker = createLightbox({
        overlay,
        content: card || undefined,
        initialFocus: () => selMonth || undefined,
        onOpen() {
            const shown = source.get();
            selMonth.value = String(shown.month);
            selYear.value  = String(shown.year);
        },
    });

    // The phone sheet's handle: a press or a drag down is a Cancel (header). No handle (the Links Selector), nothing.
    wireSheetDrag({ handle: document.getElementById('monthJumpGrab'), panel: card, close: picker.close });

    // Delegated click: any .month-year element (rebuilt on each render)
    (/** @type {HTMLElement} */ (document.getElementById('calendarDisplay'))).addEventListener('click', e => {
        if (/** @type {Element} */ (e.target).closest('.month-year')) picker.open();
    });
    (/** @type {HTMLElement} */ (document.getElementById('calendarDisplay'))).addEventListener('keydown', e => {
        if (/** @type {Element} */ (e.target).closest('.month-year') && (/** @type {KeyboardEvent} */ (e).key === 'Enter' || /** @type {KeyboardEvent} */ (e).key === ' ')) {
            e.preventDefault(); picker.open();
        }
    });

    // A LOST GRANT TAKES THE PICKER WITH IT (17 Nov 2026), as it takes the leave and day panels:
    // left open over the lock card, "Go to month" moved and PERSISTED the month behind it, so the
    // member signed back in to a month they had not chosen — the keyboard already refuses
    // (calendar-keyboard.js → `initCalendarShortcuts`), and Go to month refuses below as well.
    onCalendarAccess(({ open }) => { if (!open) picker.close(); });
    btnConfirm?.addEventListener('click', () => {
        if (getAccessType() === 'none') { picker.close(); return; }
        source.set(parseInt(selYear.value, 10), parseInt(selMonth.value, 10));
        picker.close();
        renderCalendar();
        announceMonthChange();
        // renderCalendar() rebuilt the heading the focus restore pointed
        // at — move focus onto the freshly rendered equivalent.
        /** @type {HTMLElement} */ (document.querySelector('.month-year'))?.focus();
    });

    btnCancel?.addEventListener('click', () => picker.close());
    return picker;
}
