// @ts-check
/**
 * calendar-month-jump.js — the month/year jump picker (`#monthJumpOverlay`), opened from the month heading: its
 * selects, opening and closing it, and Go to month. Its markup is in index.html.
 *
 * Does NOT own: the displayed month (calendar-state.js), or whether the Calendar is open (`getAccessType`, handed
 * in).
 *
 * THE LINKS SELECTOR'S MONTH HEADING TOO (owner decision). That page keeps its own month, so it hands in `month`
 * (what is shown, how to move it, the years it may reach) in place of calendar-state.js and CONFIG's years.
 *
 * ON A PHONE A BOTTOM SHEET (owner decision), as the day and leave panels are. Its handle, `#monthJumpGrab`, closes
 * it by a press or a drag down, through the picker's own close: a month dragged away is a Cancel, never a Go. The
 * Links Selector's copy of the markup is the same.
 */

import { CONFIG, MONTH_NAMES } from './roster-data.js';
import { createLightbox } from './overlay.js';
import { onCalendarAccess } from './calendar-access-state.js';
import { getDisplayMonth, getDisplayYear, setDisplayMonth, setDisplayYear } from './calendar-state.js';
import { wireSheetDrag } from './sheet-drag.js';

/**
 * A page's own month, and the years it may show.
 * @typedef {{ get: () => { year: number, month: number }, set: (year: number, month: number) => void,
 *   firstYear: number, lastYear: number }} MonthSource
 */

/**
 * Wire the picker. A page without `#monthJumpOverlay` gets null.
 * @param {{ renderCalendar: () => void, announceMonthChange: () => void, getAccessType: () => string, month?: MonthSource }}
 *   deps
 * @returns {{ open: () => void, close: () => void }|null} for a test; the page keeps nothing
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

    for (let y = source.firstYear; y <= source.lastYear; y++) {
        const opt = document.createElement('option');
        opt.value = String(y); opt.textContent = String(y);
        selYear.appendChild(opt);
    }
    MONTH_NAMES.forEach((name, i) => {
        const opt = document.createElement('option');
        opt.value = String(i); opt.textContent = name;
        selMonth.appendChild(opt);
    });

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

    wireSheetDrag({ handle: document.getElementById('monthJumpGrab'), panel: card, close: picker.close });

    // Delegated: the .month-year element is rebuilt on each render.
    (/** @type {HTMLElement} */ (document.getElementById('calendarDisplay'))).addEventListener('click', e => {
        if (/** @type {Element} */ (e.target).closest('.month-year')) picker.open();
    });
    (/** @type {HTMLElement} */ (document.getElementById('calendarDisplay'))).addEventListener('keydown', e => {
        if (/** @type {Element} */ (e.target).closest('.month-year') && (/** @type {KeyboardEvent} */ (e).key === 'Enter' || /** @type {KeyboardEvent} */ (e).key === ' ')) {
            e.preventDefault(); picker.open();
        }
    });

    // A LOST GRANT TAKES THE PICKER WITH IT: left open over the lock card, "Go to month" would move and PERSIST the
    // month behind it. The keyboard refuses too (calendar-keyboard.js), and so does Go to month below.
    onCalendarAccess(({ open }) => { if (!open) picker.close(); });
    btnConfirm?.addEventListener('click', () => {
        if (getAccessType() === 'none') { picker.close(); return; }
        source.set(parseInt(selYear.value, 10), parseInt(selMonth.value, 10));
        picker.close();
        renderCalendar();
        announceMonthChange();
        // renderCalendar() rebuilt the heading the focus restore pointed at, so focus its replacement: the month ON
        // SCREEN's, never a parked neighbour's or the stored copy's.
        /** @type {HTMLElement} */ (document.querySelector('#calendarDisplay > .calendar-container:not(.carousel-panel) .month-year'))?.focus();
    });

    btnCancel?.addEventListener('click', () => picker.close());
    return picker;
}
