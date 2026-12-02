// @ts-check
/**
 * calendar-team-week.js — Team Week View's WEEK: which Sunday it opens on, which it moves to when the date
 * turns, its seven dates, and the label between its two arrows.
 *
 * Pure date arithmetic, no DOM and no state (calendar-team-view.js keeps the state and asks this module).
 * Every function is handed the dates it reasons about — none reads the clock — so the boundaries are testable
 * in Node (team-week-start.test.mjs).
 */

import { MONTH_ABB } from './roster-data.js';

/** The Sunday that starts `date`'s week, at LOCAL midnight. Every week this view draws, opens on or
 *  moves to is named by its Sunday from here; it closes over nothing.
 *  @param {Date|number|string} date @returns {Date} */
export function getSunday(date) {
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - d.getDay()); // getDay() 0=Sun, so subtract to reach Sunday
    return d;
}

/**
 * WHICH WEEK the team grid opens on when the reader switches into it (owner report: always today's week moved
 * a reader looking at December three months with no sign of it):
 *   · the displayed month CONTAINS today — open on today's week, or a reader who has gone nowhere
 *     is moved, the same complaint the other way; nearly every reader sees this case.
 *   · any other month — open on the week containing the 1st: the calendar grid's own first row,
 *     so the two surfaces agree where a month starts.
 * `today` is a PARAMETER, not `new Date()`, so the rule can be tested at the boundary.
 * @param {{month: number, year: number}|null|undefined} displayed the calendar's current month
 * @param {Date} today
 * @returns {Date} the local-midnight Sunday the grid should open on
 */
export function weekStartForMonth(displayed, today) {
    // No displayed month is the pre-v23.65 answer, and deliberately so: a caller that cannot say
    // which month it is on has not asked for a different one.
    if (!displayed || typeof displayed.month !== 'number' || typeof displayed.year !== 'number') {
        return getSunday(today);
    }
    if (displayed.month === today.getMonth() && displayed.year === today.getFullYear()) {
        return getSunday(today);
    }
    return getSunday(new Date(displayed.year, displayed.month, 1));
}

/**
 * WHICH WEEK the team grid shows once the date has turned, or the page is back after a long absence — the
 * month grid's rule (`watchLocalDate`, calendar-state.js) applied to a week. A grid on the week that held the
 * old today was showing "now", so it moves to the week holding the new one (else a phone resumed on Sunday
 * morning shows last week, and a reload this week — two answers). A browsed week stays — unless the reader
 * was away longer than BROWSED_MONTH_KEPT_MS, when it returns to this week as the month does. Inside one week
 * nothing moves. Pure: handed the dates, never the clock.
 * @param {Date} shown  the Sunday the grid is on
 * @param {{ was: Date, now: Date, away: boolean }} change  what `watchLocalDate` saw
 * @returns {Date} the Sunday to show
 */
export function weekAfterDateChange(shown, { was, now, away }) {
    return away || shown.getTime() === getSunday(was).getTime() ? getSunday(now) : shown;
}

/** Returns an array of 7 Date objects Sun–Sat starting from `sunday`. */
export function getTeamWeekDates(/** @type {Date} */ sunday) {
    return Array.from({ length: 7 }, (_, i) => {
        const d = new Date(sunday);
        d.setDate(d.getDate() + i);
        return d;
    });
}

/**
 * The week this grid is showing — "12–18 Jul 2026", or "28 Jun–4 Jul 2026" across a month boundary — short
 * enough to stay on ONE line beside the two arrows.
 *
 * SHORT MONTHS, as the Admin week grid writes this row (`MONTH_ABB`, admin-week-editor.js). The full-month
 * form measured 245px against a 167–237px centre column, wrapping at 320, 360 and 390 and stranding "2026"
 * against "← Prev". NO SPACES ROUND THE DASH in the cross-month form ("30 Aug–5 Sep 2026", as
 * admin-week-editor.js writes it): 11px at 20px text was the difference between one line and two at 412px
 * under Android's "Large" setting. Measured.
 *
 * The abbreviation is a WIDTH decision, so it belongs only to the surface that has a width: the screen-reader
 * announcement (`announceTeamWeek`) passes `MONTH_NAMES` and keeps saying "July".
 *
 * STILL SHORT AFTER "A DATE WITH ITS YEAR IS WRITTEN IN FULL" (owner, 22 Nov 2026), as the deliberate short
 * helper that rule asks for (date-format.js → `formatDayMonthYear`). Re-measured for every week 2026–2030
 * with full months: at 320px (a 161px column) two lines for 158 weeks of 261 and THREE across New Year; at
 * 320px under 1.5× text "September" alone overran both arrows. The short form never needs a third line at the
 * default size. This is the WEEK between two arrows; the day panel and the print sheet are where a date is read to keep.
 *
 * ACROSS NEW YEAR, BOTH YEARS: "27 Dec–2 Jan 2027" would put 27 December in 2027. The longest label, and may
 * take two lines on a narrow phone at a large text size — once a year, and a wrapped label grows downward
 * (index.css, `.team-week-text`).
 * @param {Date} sunday  the week's Sunday
 * @param {readonly string[]} [months]  month table — `MONTH_ABB` (default) or `MONTH_NAMES`
 */
export function formatTeamWeekLabel(/** @type {Date} */ sunday, months = MONTH_ABB) {
    const dates = getTeamWeekDates(sunday);
    const s = dates[0], e = dates[6];
    if (s.getMonth() === e.getMonth()) return `${s.getDate()}–${e.getDate()} ${months[e.getMonth()]} ${e.getFullYear()}`;
    const startYear = s.getFullYear() === e.getFullYear() ? '' : ` ${s.getFullYear()}`;
    return `${s.getDate()} ${months[s.getMonth()]}${startYear}–${e.getDate()} ${months[e.getMonth()]} ${e.getFullYear()}`;
}
