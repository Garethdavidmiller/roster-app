// @ts-check
/**
 * team-overlap.js — "Who's on with me?": which colleagues' duties overlap one member's shift, and for
 * how long. Pure: no DOM, no Firestore, no clock. Team Week View (calendar-team-view.js) resolves every
 * shift through the shared ladder and hands this module the TIMES; this module only does the arithmetic.
 *
 * Owns: reading 'HH:MM-HH:MM' as a span of minutes, the overlap of two spans, the order the card lists
 *   colleagues in, and how a stretch together is said (`togetherWords`).
 * Does NOT own: which shift a member is on (`resolveDayShift` / `getBaseShift`, via Team View), who counts as
 *   a colleague (Team View's filter), or the card's markup.
 *
 * THE RULES, each with the case that makes it necessary (owner, 27 Nov 2026: "if I work 14:00–22:30 and
 * someone else works 06:00–15:00, show 'Together 14:00–15:00'"):
 *
 *   1. A SHIFT THAT ENDS AT OR BEFORE ITS START RUNS INTO THE NEXT DAY. 22:00-06:00 is eight hours ending at
 *      06:00 tomorrow, not a negative span. It is measured from its own day's midnight, so its end is past
 *      1440 minutes.
 *   2. A COLLEAGUE'S OVERNIGHT SHIFT FROM THE DAY BEFORE IS STILL ON IN THE MORNING. Somebody on 22:00-06:00
 *      on Thursday is at work with a Friday 05:00 early for an hour, and that duty is Thursday's, not
 *      Friday's — so the previous day's shift is read too, moved back by a day.
 *   3. THE MEMBER'S OWN OVERNIGHT SHIFT MEETS TOMORROW'S EARLIES. A Friday 21:00-05:00 overlaps a Saturday
 *      04:00 start, so the next day's shift is read too, moved on by a day — and the card says it is
 *      Saturday's.
 *   4. TOUCHING IS NOT OVERLAPPING. A 06:00-14:00 handing over to a 14:00-22:00 shares no minute: the spans
 *      are half-open, [start, end).
 *   5. IN ORDER OF START, AS A DUTY SHEET READS (28 Nov 2026, the card's redesign). The card is read down a
 *      role's list as the day runs: yesterday's overnight first (it started before midnight), then the
 *      earlies, then the lates. A tie goes to whoever finishes first, then to the order the caller gave
 *      (names). "Longest together first" was the first answer, and it put a 06:20 between two lates.
 *   6. A DAY'S TIMES ARE THE TIMES THE CALENDAR SHOWS FOR IT (`workedTimes`, through `hoursSlotTime` in
 *      override-utils.js — the cell's own rule, not a second one). A colleague on Training with no time of
 *      their own on a 06:00–14:00 day is on 06:00–14:00: the ladder carries the base shift's time in
 *      `rdwTime`, and the cell prints it. Reading the value alone called that colleague "not at the same
 *      time" beside a 07:00 start. The member's OWN day is read the same way (calendar-renderer.js), or
 *      their Training day would offer no "Who's on with me" at all.
 *   7. UNKNOWN TIMES ARE NEVER "NOT AT THE SAME TIME". A worked day with no times recorded — Rest Day
 *      Working with no time, a rest-day Other day ('RDW'), a Meeting with none — might overlap or might
 *      not, so it is its own group (`timesUnknown`), listed apart — never dropped with the colleagues whose
 *      times share no minute, whom the card leaves to the grid beneath it.
 *   8. …AND THE SAME ON A NEIGHBOURING DAY (review, 30 Nov 2026). A colleague resting today who worked last night
 *      with no times recorded may still be on this morning, and only the day itself was asked, so an early member
 *      was told "Nobody on at the same time". Untimed work the day before can reach the member's shift only if it
 *      starts before noon (`MAX_DUTY_MINUTES`: a working day is never planned past 12 hours, admin-week-editor.js),
 *      and untimed work the day after only if the member's own shift runs past midnight (rule 3's reach). Such a
 *      colleague, in no other group, is `mayOverlap`: the card names nobody from it, but says "No confirmed overlap"
 *      rather than "Nobody on at the same time".
 *
 * The rules 2 and 3 need no special case in the arithmetic: a previous-day shift that does not cross
 * midnight ends at or before 0 once moved back, and a next-day shift starts at or after 1440, so either can
 * only overlap a span that reaches across the same midnight. The tests pin each one, and a mutation of the
 * day offset fails them (team-overlap.test.mjs).
 */

import { SHIFT_TIME_REGEX } from './roster-data.js';
import { hoursSlotTime } from './override-utils.js';

/** Minutes in a day. */
export const DAY_MINUTES = 1440;
/** The longest a working day is planned (12 hours, admin-week-editor.js's hint): how far into today a duty
 *  begun yesterday can reach (rule 8). */
export const MAX_DUTY_MINUTES = 720;

/**
 * A 'HH:MM-HH:MM' shift as minutes from its own day's midnight, half-open [start, end). A shift whose end
 * is at or before its start runs into the next day (rule 1), so its `end` is past `DAY_MINUTES`.
 * @param {string|null|undefined} time
 * @returns {{ start: number, end: number } | null}  null for anything that is not a shift time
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
 * The TIMES a resolved day is worked, or null when it is not a worked day with times. Takes the shared
 * ladder's answer (`resolveDayShift` → `{ shift, rdwTime }`), never a raw roster value, and reads it by
 * rule 6: the time the Calendar cell shows in its hours slot (`hoursSlotTime`), when that is a shift time.
 *   · a timed shift — its own value;
 *   · Rest Day Working — the time the change recorded (`rdwTime`); none recorded, no times;
 *   · an Other day (Training, Induction…) — its own time, or on a working day with none, the base shift's
 *     (the ladder puts either in `rdwTime`); a rest-day Other with no time ('RDW'), or a Meeting or Union
 *     day with none, has no times.
 * Rest, Spare, annual leave and an absence are never worked (`isWorkedShift`'s list), so never listed.
 * @param {{ shift: string, rdwTime?: string }} day
 * @returns {string|null}
 */
export function workedTimes({ shift, rdwTime }) {
    if (typeof shift !== 'string') return null;
    const time = hoursSlotTime(shift, rdwTime);
    return SHIFT_TIME_REGEX.test(time) ? time : null;
}

/** 'HH:MM' for a minute count, on the 24-hour clock whatever day it falls in.
 *  @param {number} minutes @returns {string} */
export function clockAt(minutes) {
    const m = ((minutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/**
 * @template K
 * @typedef {{ key: K, prev?: string|null, day?: string|null, next?: string|null, worksDay?: boolean,
 *   worksPrev?: boolean, worksNext?: boolean }} Colleague
 *   `prev`/`day`/`next` — the colleague's worked TIMES (`workedTimes`) on the day before, the day and the
 *   day after; `worksDay` — whether they are on a worked shift that day at all, times or not (rule 7);
 *   `worksPrev`/`worksNext` — the same of the day before and the day after (rule 8).
 */
/**
 * @typedef {{ day: -1|0|1, time: string, from: string, to: string, minutes: number, at: number, starts: number }} Together
 *   one stretch together: whose day the colleague's shift belongs to (−1 the day before, 0 the day, +1 the
 *   day after), that shift, and the shared stretch as clock times. `at` is the stretch's start and `starts`
 *   the colleague's SHIFT's start, both in minutes from the day's midnight (yesterday's overnight is
 *   negative), for ordering (rule 5).
 */

/**
 * WHO IS ON WITH a member whose shift is `mine`, from the colleagues given.
 * @template K
 * @param {string} mine  the member's TIMES that day ('HH:MM-HH:MM')
 * @param {Colleague<K>[]} colleagues  in the order a tie should keep (the caller sorts by name)
 * @returns {{ together: { key: K, minutes: number, spans: Together[] }[], timesUnknown: K[], mayOverlap: K[] }}
 *   `together` — every colleague who shares at least one minute, in order of their shift's start (rule 5);
 *   `timesUnknown` — the rest who are working that day with no times recorded, in the order given (rule 7);
 *   `mayOverlap` — the rest whose untimed work on a neighbouring day could reach the member's shift (rule 8).
 *   A colleague working at times that share no minute is in none.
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
    // Rule 8's reach: untimed work yesterday can still be on before noon; tomorrow's only past the member's midnight.
    const prevReaches = me.start < MAX_DUTY_MINUTES;
    const nextReaches = me.end > DAY_MINUTES;
    for (const c of colleagues) {
        /** @type {Together[]} */
        const spans = [];
        for (const [day, time] of /** @type {[-1|0|1, string|null|undefined][]} */ ([[-1, c.prev], [0, c.day], [1, c.next]])) {
            const s = shiftSpan(time);
            if (!s || !time) continue;
            const offset = day * DAY_MINUTES;               // rules 2 and 3: a neighbouring day's shift, moved to this day's clock
            const from = Math.max(me.start, s.start + offset);
            const to   = Math.min(me.end,   s.end   + offset);
            if (to <= from) continue;                       // rule 4: touching ends share no minute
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
    // Rule 5. Array.prototype.sort is stable, so equal shifts keep the caller's (name) order.
    together.sort((a, b) => a.starts - b.starts || a.ends - b.ends);
    return { together: together.map(({ key, minutes, spans }) => ({ key, minutes, spans })), timesUnknown, mayOverlap };
}

/**
 * THE STRETCH TOGETHER, SAID QUIETLY beside a colleague's shift (28 Nov 2026): measured against the member's
 * own shift, so the card says what changes for them — "whole shift", "until 15:00" (they leave first),
 * "from 22:30" (they arrive later), or the stretch itself when it sits inside. Words, not a second pair of
 * times on every row: "Together 14:45–23:55", bold on every row, outshouted the shifts it was about.
 * @param {string} mine  the member's TIMES that day ('HH:MM-HH:MM')
 * @param {Together} span  one stretch from `whoIsOnWith`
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
