// @ts-check
/**
 * calendar-month-jump.js — the month chooser (`#monthJumpOverlay`), opened from the month heading: one year at a time,
 * its twelve months, and ONE TAP TO GO (owner, 27 Dec 2026: two dropdowns and a button took four). Its card is the date
 * picker's (`.dp-*`, shared-overlays.css); its markup is in index.html.
 *
 * Does NOT own: the displayed month (calendar-state.js), or whether the Calendar is open (`getAccessType`, handed
 * in).
 *
 * THE LINKS SELECTOR'S MONTH HEADING TOO (owner decision). That page keeps its own month, so it hands in `month`
 * (what is shown, how to move it, the years it may reach) in place of calendar-state.js and CONFIG's years.
 *
 * ON A PHONE A BOTTOM SHEET (owner decision), as the day and leave panels are. Its handle, `#monthJumpGrab`, closes
 * it by a press or a drag down, through the picker's own close: a chooser dragged away moves nothing. The Links
 * Selector's copy of the markup is the same.
 */

import { londonNow } from './date-format.js';
import { CONFIG, MONTH_NAMES } from './roster-data.js';
import { createLightbox } from './overlay.js';
import { onCalendarAccess } from './calendar-access-state.js';
import { getDisplayMonth, getDisplayYear, setDisplayMonth, setDisplayYear } from './calendar-state.js';
import { wireSheetDrag } from './sheet-drag.js';

/**
 * A page's own month, and the years it may show.
 * @typedef {{ get: () => { year: number, month: number }, set: (year: number, month: number) => void,
 *   firstYear: number, lastYear: number, covers?: (year: number, month: number) => boolean }} MonthSource `covers`: where its first or last
 *   year is not whole, which months it has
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
    const overlay = document.getElementById('monthJumpOverlay');
    if (!overlay) return null;
    const at      = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
    const card    = at('monthJumpCard');
    const grid    = at('monthJumpGrid');
    const yearEl  = at('monthJumpYear');
    const nowBtn  = /** @type {HTMLButtonElement} */ (at('monthJumpNow'));
    const arrows  = /** @type {Array<[HTMLElement, number]>} */ ([[at('monthJumpPrev'), -1], [at('monthJumpNext'), 1]]);
    const covered = (/** @type {number} */ y) => y >= source.firstYear && y <= source.lastYear;

    const canShow = (/** @type {number} */ y, /** @type {number} */ m) => covered(y) && (source.covers?.(y, m) ?? true);

    let year = 0;   // the year on show
    let stop = 0;   // the month holding the grid's one Tab stop, as the date picker's days do

    function draw() {
        const shown = source.get(), today = londonNow();
        yearEl.textContent = String(year);
        // `aria-disabled`, never `disabled`: that would drop the keyboard's place as the last year is reached.
        for (const [btn, step] of arrows) btn.setAttribute('aria-disabled', String(!covered(year + step)));
        nowBtn.disabled = !canShow(today.getFullYear(), today.getMonth());
        grid.innerHTML = MONTH_NAMES.map((name, m) => {
            const chosen = year === shown.year && m === shown.month;
            const now    = year === today.getFullYear() && m === today.getMonth();
            return `<button type="button" class="month-jump-month${chosen ? ' is-chosen' : ''}${now ? ' is-now' : ''}" data-month="${m}"`
                + ` aria-label="${name} ${year}${now ? ', this month' : ''}" aria-pressed="${chosen}"${canShow(year, m) ? '' : ' aria-disabled="true"'}${m === stop ? '' : ' tabindex="-1"'}>${name}</button>`;
        }).join('');
    }

    const picker = createLightbox({
        overlay, content: card, closeBtn: at('monthJumpClose'),
        onOpen() {
            ({ year, month: stop } = source.get());
            draw();
        },
        initialFocus: () => /** @type {HTMLElement|null} */ (grid.querySelector('[aria-pressed="true"]')) ?? undefined,
    });

    wireSheetDrag({ handle: document.getElementById('monthJumpGrab'), panel: card, close: picker.close });

    // Delegated: the .month-year element is rebuilt on each render.
    at('calendarDisplay').addEventListener('click', e => {
        if (/** @type {Element} */ (e.target).closest('.month-year')) picker.open();
    });
    at('calendarDisplay').addEventListener('keydown', e => {
        if (/** @type {Element} */ (e.target).closest('.month-year') && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault(); picker.open();
        }
    });

    // A LOST GRANT TAKES THE CHOOSER WITH IT: left open over the lock card, a month would move and PERSIST the one
    // behind it. The keyboard refuses too (calendar-keyboard.js), and so does `go` below.
    onCalendarAccess(({ open }) => { if (!open) picker.close(); });

    /** Go to a month: the one act. @param {number} y @param {number} m */
    function go(y, m) {
        if (getAccessType() === 'none') { picker.close(); return; }
        source.set(y, m);
        picker.close();
        renderCalendar();
        announceMonthChange();
        // renderCalendar() rebuilt the heading the focus restore pointed at, so focus its replacement: the month ON
        // SCREEN's, never a parked neighbour's or the stored copy's.
        /** @type {HTMLElement} */ (document.querySelector('#calendarDisplay > .calendar-container:not(.carousel-panel) .month-year'))?.focus();
    }

    grid.addEventListener('click', e => {
        const chosen = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('.month-jump-month'));
        if (chosen && canShow(year, Number(chosen.dataset.month))) go(year, Number(chosen.dataset.month));
    });
    nowBtn.addEventListener('click', () => { const today = londonNow(); go(today.getFullYear(), today.getMonth()); });
    for (const [btn, step] of arrows) btn.addEventListener('click', () => {
        if (!covered(year + step)) return;
        year += step;
        draw();
    });

    // The date picker's keys: the arrows move a month or a row, Home and End to the row's ends, Page Up and Down a year.
    // A month outside the years on offer is never landed on: the key does nothing.
    grid.addEventListener('keydown', e => {
        const from = Number(/** @type {HTMLElement} */ (e.target).dataset?.month ?? NaN);
        if (Number.isNaN(from)) return;
        const tiles = /** @type {HTMLElement[]} */ ([...grid.children]);
        const row   = tiles.filter(t => t.offsetTop === tiles[0].offsetTop).length || 3;   // fewer at very large text
        const step  = /** @type {Record<string, number>} */ ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -row, ArrowDown: row,
            Home: -(from % row), End: row - 1 - (from % row), PageUp: -12, PageDown: 12 })[e.key];
        if (step === undefined) return;
        e.preventDefault();
        const to = year * 12 + from + step;
        if (!covered(Math.floor(to / 12))) return;
        year = Math.floor(to / 12); stop = to % 12;
        draw();
        /** @type {HTMLElement|null} */ (grid.querySelector(`[data-month="${stop}"]`))?.focus();
    });
    return picker;
}
