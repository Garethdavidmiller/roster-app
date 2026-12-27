// @ts-check
/**
 * calendar-team-week.js — Team Week View's WEEK: which Sunday it opens on, which it moves to when the date turns,
 * its seven dates, and the label between its arrows.
 *
 * Pure date arithmetic: no DOM, no state, and the clock is always handed in, so the boundaries are testable.
 */

import { MONTH_ABB } from './roster-data.js';

/** The Sunday that starts `date`'s week, at LOCAL midnight. @param {Date|number|string} date @returns {Date} */
export function getSunday(date) {
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - d.getDay());
    return d;
}

/**
 * WHICH WEEK the team grid opens on: today's when the displayed month CONTAINS today, else the week holding the
 * 1st, the calendar grid's own first row. Always today's would move a reader looking at December three months with
 * no sign of it.
 * @param {{month: number, year: number}|null|undefined} displayed the calendar's current month; none means this
 *   week
 * @param {Date} today
 * @returns {Date} the local-midnight Sunday the grid should open on
 */
export function weekStartForMonth(displayed, today) {
    if (!displayed || typeof displayed.month !== 'number' || typeof displayed.year !== 'number') {
        return getSunday(today);
    }
    if (displayed.month === today.getMonth() && displayed.year === today.getFullYear()) {
        return getSunday(today);
    }
    return getSunday(new Date(displayed.year, displayed.month, 1));
}

/**
 * WHICH WEEK the grid shows once the date has turned, or the page is back after a long absence: the month grid's
 * rule (`watchLocalDate`, calendar-state.js). A grid on the week that held the old today was showing "now", so it
 * moves. A browsed week stays, unless the reader was away longer than BROWSED_MONTH_KEPT_MS.
 * @param {Date} shown the Sunday the grid is on
 * @param {{ was: Date, now: Date, away: boolean }} change what `watchLocalDate` saw
 * @returns {Date} the Sunday to show
 */
export function weekAfterDateChange(shown, { was, now, away }) {
    return away || shown.getTime() === getSunday(was).getTime() ? getSunday(now) : shown;
}

/** The seven days, Sun–Sat, from `sunday`. */
export function getTeamWeekDates(/** @type {Date} */ sunday) {
    return Array.from({ length: 7 }, (_, i) => {
        const d = new Date(sunday);
        d.setDate(d.getDate() + i);
        return d;
    });
}

/**
 * The week this grid is showing, in its two pieces: "12–18 Jul" and "2026", or "28 Jun–4 Jul" and "2026".
 *
 * SHORT MONTHS, AND NO SPACES ROUND THE DASH, as Admin's week row: a WIDTH decision, to stay on ONE line between
 * the two arrows. Measured: full months wrap at 320, 360 and 390px, and the spaces alone cost a second line at
 * 412px under Android's "Large" text. It is the deliberate short helper the rule "A DATE WITH ITS YEAR IS WRITTEN
 * IN FULL" (owner decision; date-format.js) allows. The screen-reader announcement has no width, so it passes
 * `MONTH_NAMES`.
 *
 * ACROSS NEW YEAR, BOTH YEARS: "27 Dec–2 Jan 2027" would put 27 December in 2027. The longest label, and takes two
 * lines on a narrow phone.
 *
 * A SECOND LINE BEGINS AT THE SECOND PIECE, as Admin's does (`shortWeekLabel`, admin-week-editor.js; owner decision):
 * it takes the YEAR, or across New Year the second date, and never half a date ("27 Dec 2026–2" over "Jan 2027").
 * @param {Date} sunday the week's Sunday
 * @param {readonly string[]} [months] month table: `MONTH_ABB` (default) or `MONTH_NAMES`
 * @returns {[string, string]} joined, they are the label
 */
export function teamWeekLabelPieces(sunday, months = MONTH_ABB) {
    const dates = getTeamWeekDates(sunday);
    const s = dates[0], e = dates[6];
    const day = (/** @type {Date} */ d) => `${d.getDate()} ${months[d.getMonth()]}`;
    if (s.getFullYear() !== e.getFullYear()) return [`${day(s)} ${s.getFullYear()}–`, `${day(e)} ${e.getFullYear()}`];
    return [`${s.getMonth() === e.getMonth() ? s.getDate() : day(s)}–${day(e)} `, `${e.getFullYear()}`];
}

/** The same week as one line of words: "28 Jun–4 Jul 2026". @param {Date} sunday @param {readonly string[]} [months] */
export const formatTeamWeekLabel = (sunday, months) => teamWeekLabelPieces(sunday, months).join('');
