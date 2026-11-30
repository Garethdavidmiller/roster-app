// @ts-check
/**
 * calendar-team-week.js — Team Week View's WEEK: which Sunday it opens on, which it moves to when the date
 * turns, its seven dates, and the label between its two arrows.
 *
 * Pure date arithmetic, with no DOM and no state: it left calendar-team-view.js (Nov 2026), which keeps the
 * state (the shown week, the grade, the mode) and asks this module about it. Every function here is handed
 * the dates it reasons about — none reads the clock — so the boundaries are testable in Node
 * (team-week-start.test.mjs).
 */

import { MONTH_ABB } from './roster-data.js';

/** The Sunday that starts `date`'s week, at LOCAL midnight. Every week this view draws, opens on or
 *  moves to is named by its Sunday from here; it closes over nothing.
 *  @param {any} date @returns {Date} */
export function getSunday(date) {
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - d.getDay()); // getDay() 0=Sun, so subtract to reach Sunday
    return d;
}

/**
 * WHICH WEEK the team grid opens on when the reader switches into it (v23.65).
 *
 * It was always today's, whatever month the calendar was showing — so somebody looking at December
 * tapped Team View and was returned to this week, with no indication that the surface had moved
 * them three months. Reported by the owner; not a decision anybody had made, just how the module
 * was first written.
 *
 * The rule has two cases and the FIRST is the one that keeps the app honest:
 *   · the displayed month CONTAINS today — open on today's week. Anything else would move a reader
 *     who had not gone anywhere, which is the same complaint in the other direction, and it is
 *     what every reader on the current month (nearly all of them, nearly all the time) sees.
 *   · any other month — open on the week containing the 1st. That week is exactly the calendar
 *     grid's own first row, leading days from the previous month included, so the two surfaces
 *     agree about where a month starts rather than each having a private answer.
 *
 * `today` is a PARAMETER, not `new Date()` read inside: the branch is a comparison against the
 * clock, and a rule about the clock that reads it for itself cannot be tested at the boundary.
 *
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
 * WHICH WEEK the team grid shows once the date has turned, or the page is back after a long absence
 * (16 Nov 2026) — the month grid's rule (`watchLocalDate`, calendar-state.js) applied to a week.
 *
 * A grid on the week that held the old today was showing "now", so it moves to the week holding the
 * new one: a phone resumed on Sunday morning showed last week, with no today in it, until somebody
 * pressed a button, and a reload opened on this week — two answers for one question. A week the reader
 * browsed to stays — unless they were away for longer than BROWSED_MONTH_KEPT_MS, when it returns to
 * this week as the month does. Inside one week the date turning moves nothing: the Sunday is the same.
 *
 * Pure, and handed the dates rather than reading the clock, so the boundary is testable.
 * @param {Date} shown  the Sunday the grid is on
 * @param {{ was: Date, now: Date, away: boolean }} change  what `watchLocalDate` saw
 * @returns {Date} the Sunday to show
 */
export function weekAfterDateChange(shown, { was, now, away }) {
    return away || shown.getTime() === getSunday(was).getTime() ? getSunday(now) : shown;
}

/** Returns an array of 7 Date objects Sun–Sat starting from `sunday`. */
export function getTeamWeekDates(/** @type {any} */ sunday) {
    return Array.from({ length: 7 }, (_, i) => {
        const d = new Date(sunday);
        d.setDate(d.getDate() + i);
        return d;
    });
}

/**
 * The week this grid is showing — "12–18 Jul 2026", or "28 Jun–4 Jul 2026" across a month
 * boundary — short enough to stay on ONE line beside the two arrows.
 *
 * SHORT MONTHS, matching the Admin week grid (v22.84). The full-month form measured 245px
 * against a centre column of 167–237px, so it wrapped to two lines at 320, 360 and 390 at the
 * default size and at 412 under any text scaling — stranding "2026" alone on the second line,
 * flush against "← Prev". Reported from a 412px phone. `MONTH_ABB` is the same table
 * `admin-week-editor.js` already uses for exactly this row, and its header records the same
 * defect arriving there first; this is that fix applied to the surface that still had it, not
 * a new abbreviation invented here.
 *
 * NO SPACES ROUND THE DASH in the cross-month form (v22.85) — "30 Aug–5 Sep 2026", exactly as
 * `admin-week-editor.js` writes the same week and as the same-month form here has always done.
 * The two spaces were 11px at 20px text, and 11px was the difference between one line and two
 * at 412px under Android's "Large" setting for the longest label the year produces. Measured.
 *
 * The abbreviation is a WIDTH decision, so it belongs only to the surface that has a width:
 * the screen-reader announcement (`announceTeamWeek`) passes `MONTH_NAMES` and keeps saying
 * "July" — a spoken "Jul" would be a regression bought for a column it does not sit in.
 *
 * STILL SHORT AFTER "A DATE WITH ITS YEAR IS WRITTEN IN FULL" (owner, 22 Nov 2026), and named as
 * the deliberate short helper that rule asks for (date-format.js → `formatDayMonthYear`). Every
 * week 2026–2030 was re-measured in the real label with full months that day: at 320px the
 * centre column is 161px, and the full form took two lines for 158 weeks of 261 (the short form:
 * 47) and THREE for every week across New Year; at 412px under 1.5× text, three lines for 52
 * weeks; at 320px under 1.5×, "September" alone is wider than the column and the label ran over
 * both arrows. The short form never needs a third line at the default size. This is the WEEK
 * between two arrows; the day panel and the print sheet are where a date is read to keep.
 *
 * ACROSS NEW YEAR, BOTH YEARS (18 Nov 2026). The one week a year that starts in December and ends in
 * January read "27 Dec–2 Jan 2027", which puts 27 December in 2027. It is the longest label, and
 * may take two lines on a narrow phone at a large text size — once a year, and a wrapped label
 * grows downward (index.css, `.team-week-text`).
 *
 * @param {Date} sunday  the week's Sunday
 * @param {readonly string[]} [months]  month table — `MONTH_ABB` (default) or `MONTH_NAMES`
 */
export function formatTeamWeekLabel(/** @type {any} */ sunday, months = MONTH_ABB) {
    const dates = getTeamWeekDates(sunday);
    const s = dates[0], e = dates[6];
    if (s.getMonth() === e.getMonth()) return `${s.getDate()}–${e.getDate()} ${months[e.getMonth()]} ${e.getFullYear()}`;
    const startYear = s.getFullYear() === e.getFullYear() ? '' : ` ${s.getFullYear()}`;
    return `${s.getDate()} ${months[s.getMonth()]}${startYear}–${e.getDate()} ${months[e.getMonth()]} ${e.getFullYear()}`;
}
