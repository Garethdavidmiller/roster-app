// @ts-check
/**
 * team-overlap.js — "Who's on with me?": which colleagues' duties overlap one member's shift, and for how long.
 * Pure: no DOM, no Firestore, no clock. Team Week View (calendar-team-view.js) resolves every shift and hands this
 * module the TIMES.
 *
 * Does NOT own: which shift a member is on (`resolveDayShift`, via Team View), who counts as a colleague
 * (calendar-team-onwith.js), or the card's markup.
 *
 * THE RULES (owner decision: "if I work 14:00–22:30 and someone else works 06:00–15:00, show 'Together
 * 14:00–15:00'"):
 *
 * 1. A SHIFT THAT ENDS AT OR BEFORE ITS START RUNS INTO THE NEXT DAY. Measured from its own day's midnight, so its
 *    end is past 1440 minutes.
 * 2. A COLLEAGUE'S OVERNIGHT SHIFT FROM THE DAY BEFORE IS STILL ON IN THE MORNING: Thursday's 22:00-06:00 meets a
 *    Friday 05:00 early for an hour. So the previous day's shift is read too, moved back by a day.
 * 3. THE MEMBER'S OWN OVERNIGHT SHIFT MEETS TOMORROW'S EARLIES: a Friday 21:00-05:00 overlaps a Saturday 04:00
 *    start. So the next day's shift is read too, and the card says it is Saturday's.
 * 4. TOUCHING IS NOT OVERLAPPING. A 06:00-14:00 handing over to a 14:00-22:00 shares no minute: spans are
 *    half-open, [start, end).
 * 5. IN ORDER OF START, AS A DUTY SHEET READS: yesterday's overnight first, then the earlies, then the lates. A tie
 *    goes to whoever finishes first, then to the order the caller gave (names).
 * 6. A DAY'S TIMES ARE THE TIMES THE CALENDAR SHOWS FOR IT (`workedTimes`, through `hoursSlotTime`, the cell's own
 *    rule). A colleague on Training with no time of their own on a 06:00–14:00 day is on 06:00–14:00: the ladder
 *    carries the base shift's time in `rdwTime`. The member's OWN day is read the same way.
 * 7. UNKNOWN TIMES ARE NEVER "NOT AT THE SAME TIME". A worked day with no times recorded might overlap or might
 *    not, so it is its own group (`timesUnknown`), listed apart, never dropped with those who share no minute.
 * 8. …AND THE SAME ON A NEIGHBOURING DAY. Untimed work the day before can reach the member's shift only if that
 *    starts before noon (`MAX_DUTY_MINUTES`), and untimed work the day after only if the member's own shift runs
 *    past midnight. Such a colleague, in no other group, is `mayOverlap`: the card names nobody from it, but says
 *    "No confirmed overlap" rather than "Nobody on at the same time".
 *
 * Rules 2 and 3 need no special case in the arithmetic: a neighbouring day's shift, moved by a day, can only
 * overlap a span that reaches across the same midnight.
 */

import { SHIFT_TIME_REGEX } from './roster-data.js';
import { hoursSlotTime } from './override-utils.js';

export const DAY_MINUTES = 1440;
/**
 * The longest a working day is planned (12 hours, admin-week-editor.js's hint): how far into today a duty begun
 * yesterday can reach (rule 8).
 */
export const MAX_DUTY_MINUTES = 720;

/**
 * A 'HH:MM-HH:MM' shift as minutes from its own day's midnight, half-open [start, end), its `end` past
 * `DAY_MINUTES` when it runs into the next day (rule 1).
 * @param {string|null|undefined} time
 * @returns {{ start: number, end: number } | null} null for anything that is not a shift time
 */
export function shiftSpan(time) {
    if (typeof time !== 'string' || !SHIFT_TIME_REGEX.test(time.trim())) return null;
    const [a, b] = time.trim().split('-');
    const mins = (/** @type {string} */ hm) => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };
    const start = mins(a);
    let end = mins(b);
    if (end <= start) end += DAY_MINUTES;
    return { start, end };
}

/**
 * The TIMES a resolved day is worked, or null when it is not a worked day with times. Takes `resolveDayShift`'s
 * answer, never a raw roster value, and reads it by rule 6.
 * - a timed shift: its own value;
 * - Rest Day Working: the time the change recorded (`rdwTime`), if any;
 * - an Other day (Training, Induction…): its own time or, on a working day, the base shift's (both in `rdwTime`). A
 *   rest-day Other with no time ('RDW'), or a Meeting or Union day with none, has no times.
 * Rest, Spare, annual leave and an absence are never worked, so never listed.
 * @param {{ shift: string, rdwTime?: string }} day
 * @returns {string|null}
 */
export function workedTimes({ shift, rdwTime }) {
    if (typeof shift !== 'string') return null;
    const time = hoursSlotTime(shift, rdwTime);
    return SHIFT_TIME_REGEX.test(time) ? time : null;
}

/**
 * 'HH:MM' for a minute count, on the 24-hour clock whatever day it falls in.
 * @param {number} minutes @returns {string}
 */
export function clockAt(minutes) {
    const m = ((minutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/**
 * @template K
 * @typedef {{ key: K, prev?: string|null, day?: string|null, next?: string|null, worksDay?: boolean,
 *   worksPrev?: boolean, worksNext?: boolean }} Colleague
 *   `prev`/`day`/`next`: their worked TIMES on the day before, the day and the day after;
 *   `worksPrev`/`worksDay`/`worksNext`: whether they work that day at all, times or not (rules 7 and 8).
 */
/**
 * @typedef {{ day: -1|0|1, time: string, from: string, to: string, minutes: number, at: number, starts: number }}
 *   Together
 *   one stretch together: whose day the colleague's shift belongs to (−1 the day before, 0 the day, +1 the day
 *   after), that shift, and the shared stretch as clock times. `at` is the stretch's start and `starts` the
 *   SHIFT's, both in minutes from the day's midnight (yesterday's overnight is negative), for ordering (rule 5).
 */

/**
 * WHO IS ON WITH a member whose shift is `mine`. A colleague working at times that share no minute is in no group.
 * @template K
 * @param {string} mine the member's TIMES that day ('HH:MM-HH:MM')
 * @param {Colleague<K>[]} colleagues in the order a tie should keep (the caller sorts by name)
 * @returns {{ together: { key: K, minutes: number, spans: Together[] }[], timesUnknown: K[], mayOverlap: K[] }}
 *   `together`: they share at least one minute, in rule 5's order; `timesUnknown`: working that day with no times
 *   recorded (rule 7); `mayOverlap`: untimed work on a neighbouring day could reach the member's shift (rule 8).
 */
export function whoIsOnWith(mine, colleagues) {
    const me = shiftSpan(mine);
    if (!me) return { together: [], timesUnknown: [], mayOverlap: [] };
    /** @type {{ key: K, minutes: number, starts: number, ends: number, spans: Together[] }[]} */
    const together = [];
    /** @type {K[]} */
    const timesUnknown = [];
    /** @type {K[]} */
    const mayOverlap = [];
    const prevReaches = me.start < MAX_DUTY_MINUTES;
    const nextReaches = me.end > DAY_MINUTES;
    for (const c of colleagues) {
        /** @type {Together[]} */
        const spans = [];
        for (const [day, time] of /** @type {[-1|0|1, string|null|undefined][]} */ ([[-1, c.prev], [0, c.day], [1, c.next]])) {
            const s = shiftSpan(time);
            if (!s || !time) continue;
            const offset = day * DAY_MINUTES;               // rules 2 and 3: moved to this day's clock
            const from = Math.max(me.start, s.start + offset);
            const to   = Math.min(me.end,   s.end   + offset);
            if (to <= from) continue;                       // rule 4
            spans.push({ day, time, from: clockAt(from), to: clockAt(to), minutes: to - from, at: from, starts: s.start + offset });
        }
        if (spans.length) {
            spans.sort((a, b) => a.at - b.at);
            const first = /** @type {string} */ (spans[0].time);
            const ends = /** @type {{ end: number }} */ (shiftSpan(first)).end + spans[0].day * DAY_MINUTES;
            together.push({ key: c.key, minutes: spans.reduce((n, s) => n + s.minutes, 0), starts: spans[0].starts, ends, spans });
        } else if (c.worksDay && !shiftSpan(c.day)) {
            timesUnknown.push(c.key);                       // rule 7
        } else if ((prevReaches && c.worksPrev && !shiftSpan(c.prev)) || (nextReaches && c.worksNext && !shiftSpan(c.next))) {
            mayOverlap.push(c.key);                         // rule 8
        }
    }
    // Rule 5. The sort is stable, so equal shifts keep the caller's (name) order.
    together.sort((a, b) => a.starts - b.starts || a.ends - b.ends);
    return { together: together.map(({ key, minutes, spans }) => ({ key, minutes, spans })), timesUnknown, mayOverlap };
}

/**
 * THE STRETCH TOGETHER, measured against the member's own shift: "whole shift", "until 15:00" (they leave first),
 * "from 22:30" (they arrive later), or the stretch itself when it sits inside. Words, because a second pair of
 * times on every row outshouts the shifts it is about.
 * @param {string} mine the member's TIMES that day ('HH:MM-HH:MM')
 * @param {Together} span one stretch from `whoIsOnWith`
 * @returns {string}
 */
export function togetherWords(mine, span) {
    const me = shiftSpan(mine);
    if (!me) return `${span.from}–${span.to}`;
    const starts = span.at === me.start;
    const ends = span.at + span.minutes === me.end;
    if (starts && ends) return 'whole shift';
    if (starts) return `until ${span.to}`;
    if (ends) return `from ${span.from}`;
    return `${span.from}–${span.to}`;
}
