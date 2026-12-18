// @ts-check
/**
 * calendar-month-nav.js — what the Calendar's month controls show and say once the month has moved: the
 * Prev/Next boundary state, today's pulse, the screen-reader announcement, and the date the 📝 Admin button
 * opens on.
 *
 * Owns: whether the shown month is the first or last the app reaches (`monthAtBoundary`, which the buttons'
 * `aria-disabled` follows), the date Admin is opened on for the month shown (`adminDateFor`), and the three
 * DOM effects the page, the swipe and the month picker hand round: `updateNavButtonState`, `pulseToday`,
 * `announceMonthChange`.
 * Does NOT own: moving the month (calendar-state.js), drawing it (calendar-app.js → `renderCalendar`), or
 * what a press is allowed to do (the page's button handlers, which read these states).
 * Edit here for: the boundary rule, the Admin date, or how a month change is announced. The rules are pure
 * and unit-tested in calendar-month-nav.test.mjs; the effects run in the Calendar's browser specs.
 */

import { CONFIG, MONTH_NAMES } from './roster-data.js';
import { getDisplayMonth, getDisplayYear } from './calendar-state.js';

/**
 * Whether a month is the first or the last the app reaches (`CONFIG.MIN_YEAR` January, `CONFIG.MAX_YEAR`
 * December): Prev is refused at the start, Next at the end.
 * @param {number} year @param {number} month  0-indexed
 * @param {{ MIN_YEAR: number, MAX_YEAR: number }} [bounds]
 * @returns {{ atStart: boolean, atEnd: boolean }}
 */
export function monthAtBoundary(year, month, bounds = CONFIG) {
    return {
        atStart: year === bounds.MIN_YEAR && month === 0,
        atEnd:   year === bounds.MAX_YEAR && month === 11,
    };
}

/**
 * The date the 📝 Admin button opens Admin on, `YYYY-MM-DD`: today while the month shown is today's month,
 * else the first of the month shown — the week the reader was looking at, not one they have to find again.
 * @param {number} year @param {number} month  the month shown, 0-indexed
 * @param {Date} today
 * @returns {string}
 */
export function adminDateFor(year, month, today) {
    const isCurrentMonth = month === today.getMonth() && year === today.getFullYear();
    const targetDate = isCurrentMonth ? today : new Date(year, month, 1);
    const yyyy = String(targetDate.getFullYear()).padStart(4, '0');
    const mm   = String(targetDate.getMonth() + 1).padStart(2, '0');
    const dd   = String(targetDate.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

// Refresh the Prev/Next buttons' state at the MIN_YEAR/MAX_YEAR boundaries (`aria-disabled`; how the end looks is
// the stylesheet's — `paintEndButton`). Called from renderCalendar AND from the swipe commit: a swipe off a boundary
// month onto a cached month does not re-run renderCalendar, and the button would stay sunken and refusing on a
// month where navigation is valid.
export function updateNavButtonState() {
    const { atStart, atEnd } = monthAtBoundary(getDisplayYear(), getDisplayMonth());
    paintEndButton(document.getElementById('prevMonth'), atStart);
    paintEndButton(document.getElementById('nextMonth'), atEnd);
}

/**
 * A month button at the end of the range: `aria-disabled`, never `disabled`, which would drop its focus and leave the
 * keyboard on <body>; the page's own handler refuses the press. The Calendar's and the Links Selector's arrows both wear
 * it (links-selector-app.js), so the two pages' ends cannot look or speak differently. HOW the end looks is the
 * stylesheet's alone (index-loading.css, `[aria-disabled="true"]` in the month's heading — a sunken face, not a fade):
 * the inline 0.4 opacity this once set lost to that rule's `!important` on both pages, where the arrows always stand in
 * the heading, and was removed (the Calendar audit's D5, 16 Dec 2026).
 * @param {HTMLElement|null} btn @param {boolean} atEnd
 */
export function paintEndButton(btn, atEnd) {
    if (!btn) return;
    btn.setAttribute('aria-disabled', atEnd ? 'true' : 'false');
}

// Briefly pulses the today cell - only called when navigating TO today
export function pulseToday() {
    // Wait one frame for the DOM to settle after renderCalendar
    requestAnimationFrame(() => {
        // The month ON SCREEN's today (the audit's D3): not a parked neighbour's, nor the stored copy's.
        const todayCell = document.querySelector('#calendarDisplay > .calendar-container:not(.carousel-panel) .calendar-day.today');
        if (!todayCell) return;
        // Remove class first in case it's already there, then re-add
        todayCell.classList.remove('today-pulse');
        void /** @type {HTMLElement} */ (todayCell).offsetWidth; // Force reflow to restart animation
        todayCell.classList.add('today-pulse');
        todayCell.addEventListener('animationend', () => {
            todayCell.classList.remove('today-pulse');
        }, { once: true });
    });
}

// Announce the new month to screen readers via aria-live region.
// Using a live region avoids programmatic focus on the month title, which
// caused mobile browsers to disturb the flex layout of .calendar-header.
export function announceMonthChange() {
    const announcer = document.getElementById('ariaAnnouncer');
    if (!announcer) return;
    // Clear first so repeated same-direction navigation always fires the announcement
    announcer.textContent = '';
    requestAnimationFrame(() => {
        announcer.textContent = `${MONTH_NAMES[getDisplayMonth()]} ${getDisplayYear()}`;
    });
}
