// @ts-check
/**
 * calendar-month-nav.js — what the Calendar's month controls show and say once the month has moved: the Prev/Next
 * boundary state, today's pulse, the screen-reader announcement, and the date 📝 Admin opens on.
 *
 * Does NOT own: moving the month (calendar-state.js), drawing it (`renderCalendar`), or what a press may do (the
 * page's handlers, which read these states).
 */

import { CONFIG, MONTH_NAMES } from './roster-data.js';
import { getDisplayMonth, getDisplayYear } from './calendar-state.js';
import { formatISO, sundayOf } from './date-format.js';

/**
 * Whether a month is the first or the last the app reaches.
 * @param {number} year @param {number} month 0-indexed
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
 * The date the 📝 Admin button opens on, `YYYY-MM-DD`, so the reader need not find again the week they were looking at:
 * today while it is on screen, else the first of the month shown, or in Team View the Sunday of its week.
 * @param {number} year @param {number} month the month shown, 0-indexed
 * @param {Date} today
 * @param {Date|null} [weekStart] the Sunday of the week Team View is showing
 * @returns {string}
 */
export function adminDateFor(year, month, today, weekStart = null) {
    const onScreen = weekStart ? sundayOf(formatISO(today)) === formatISO(weekStart)
        : month === today.getMonth() && year === today.getFullYear();
    return formatISO(onScreen ? today : weekStart ?? new Date(year, month, 1));
}

// Called from renderCalendar AND from the swipe commit: a swipe onto a cached month does not re-run renderCalendar,
// and the button would stay sunken and refusing on a month where navigation is valid.
export function updateNavButtonState() {
    const { atStart, atEnd } = monthAtBoundary(getDisplayYear(), getDisplayMonth());
    paintEndButton(document.getElementById('prevMonth'), atStart);
    paintEndButton(document.getElementById('nextMonth'), atEnd);
}

/**
 * A month button at the end of the range: `aria-disabled`, never `disabled`, which would drop its focus and leave
 * the keyboard on <body>; the page's handler refuses the press. Shared with the Links Selector, so the two pages'
 * ends cannot differ. How the end LOOKS is the stylesheet's alone (index-loading.css): no inline opacity, which
 * would lose to its `!important`.
 * @param {HTMLElement|null} btn @param {boolean} atEnd
 */
export function paintEndButton(btn, atEnd) {
    if (!btn) return;
    btn.setAttribute('aria-disabled', atEnd ? 'true' : 'false');
}

// Pulse today's cell: only when navigating TO today.
export function pulseToday() {
    // Wait a frame for renderCalendar's DOM to settle.
    requestAnimationFrame(() => {
        // The month ON SCREEN's today: not a parked neighbour's, nor the stored copy's.
        const todayCell = document.querySelector('#calendarDisplay > .calendar-container:not(.carousel-panel) .calendar-day.today');
        if (!todayCell) return;
        todayCell.classList.remove('today-pulse');
        void /** @type {HTMLElement} */ (todayCell).offsetWidth; // force a reflow, so the animation restarts
        todayCell.classList.add('today-pulse');
        todayCell.addEventListener('animationend', () => {
            todayCell.classList.remove('today-pulse');
        }, { once: true });
    });
}

// Announce the new month through the live region. Never by focusing the month title, which disturbed the layout of
// .calendar-header on mobile browsers.
export function announceMonthChange() {
    const announcer = document.getElementById('ariaAnnouncer');
    if (!announcer) return;
    // Cleared first, so the same words are announced again.
    announcer.textContent = '';
    requestAnimationFrame(() => {
        announcer.textContent = `${MONTH_NAMES[getDisplayMonth()]} ${getDisplayYear()}`;
    });
}
