// @ts-check
/**
 * trains-journey.js — PURE: the trains that answer a question read by trains-question.js ("Aylesbury, after
 * 17:15"): the first train from Marylebone that stops there and the two after it, on one date.
 *
 * The question at the barrier (owner, Nov 2026). It answers ONE date, as a departure board does; the two
 * timetables side by side are the time-alone lookup's job (trains-render.js → `renderLookup`).
 *
 * NOTHING HERE IS A SECOND COPY: the timetable is `timetablePhase` (`timetableOn`, trains-change.js), the stops
 * `parseStops` (trains-stations.js), and weekday running `runsOn` (trains-weekdays.js).
 *
 * THE ROUTE IS SAID ONLY WHERE THE DATA TELLS TWO APART: only Aylesbury's trains carry one (via High Wycombe
 * 'H' / Amersham 'A'; AVP trains take their line's, `LINES`), read as `LINES[routeKey(row)]?.via ?? row[2]`,
 * and said only where trains of BOTH routes reach (`viaMatters`). "Via Amersham" names the route; whether it
 * stops at Amersham is in its stops.
 *
 * Where the books cannot answer the question asked it says so (`missing`) — never another question's answer.
 * A deadline today offers only trains still to leave.
 *
 * EVERY TIME IS WHEN THE TRAIN LEAVES, AND THE DAY IS THE RAILWAY'S: compared in service minutes from 03:00
 * (`serviceMinutes`), dated by `railwayToday`. With none left that day, the next day's first — from that
 * date's own timetable.
 *
 * A TIME TYPED IN THE SMALL HOURS IS THE NEXT ONE TO COME (`journeyDateAt`); "today"/"tomorrow" count from the calendar.
 */

import { serviceMinutes, timetablePhase, dateWords, routeKey, LINES, railwayToday, RAILWAY_DAY_START_HOUR } from './trains-change.js';
import { callsOf, parseStops } from './trains-stations.js';
import { WEEKDAYS, runsOn } from './trains-weekdays.js';
import { DAY_NAMES_FULL } from './date-format.js';

/** @typedef {import('./trains-change.js').TrainRow} TrainRow */
/** @typedef {'SX'|'SO'|'SU'} DayKind */
/** @typedef {{ change: string, festiveUntil: string, validUntil: string }} TimetableDates  'YYYY-MM-DD' each, as `timetablePhase` takes them */
/** @typedef {import('./trains-question.js').Question} Question */

/**
 * The date a question's day names, or null for none / today ("today", "tonight" — kind from `dayKindAsked`):
 * "tomorrow" is the calendar's next date; a weekday the next date that is one (today, when today is — but "next
 * Wednesday" asked on a Wednesday is a week on: `next`). A DATE TYPED (trains-question.js → `takeDates`; owner, 15 Dec 2026):
 * 'YYYY-MM-DD' is that date, and 'MM-DD' the next time it comes round on the calendar, today included — "5 January" asked in
 * December is next year's, and "29 February" the next leap year's. A date past the books says so (`journey` → `beyond`).
 * @param {string} day  `Question.day` (trains-question.js)
 * @param {Date} now
 * @param {boolean} [next]  the day was said with "next" before it (`Question.dayText`)
 * @returns {Date|null}
 */
export function dayDate(day, now, next = false) {
    if (day === 'tomorrow') return addDays(now, 1);
    const typed = /^(?:(\d{4})-)?(\d\d)-(\d\d)$/.exec(day);
    if (typed) {
        const [m, d] = [Number(typed[2]), Number(typed[3])];
        const on = (/** @type {number} */ y) => new Date(y, m - 1, d, 12);
        if (typed[1]) return on(Number(typed[1]));
        // The first year from this one whose date is real ("29 February") and not yet gone. Eight years hold a leap day.
        for (let y = now.getFullYear(); y < now.getFullYear() + 8; y++) {
            if (on(y).getMonth() === m - 1 && isoDate(on(y)) >= isoDate(now)) return on(y);
        }
        return null;   // no such date: trains-question.js reads none (`dateDay`)
    }
    const k = DAY_NAMES_FULL.findIndex(d => d.toLowerCase() === day);
    return k < 0 ? null : addDays(now, (k - now.getDay() + 7) % 7 || (next ? 7 : 0));
}

/** The kind of day a date is, as the day tabs name it. @param {Date} date @returns {DayKind} */
export const dayKindOf = (date) => { const dow = date.getDay(); return dow === 6 ? 'SO' : dow === 0 ? 'SU' : 'SX'; };

/**
 * The RAILWAY day a named day and time are in (external review, 2 Dec 2026): the day named (`dayDate`) — but a time
 * from 00:00 to 02:59 is that date's small hours, which the books file under the evening before, so "Saturday after
 * 00:01" is Friday's railway day and its 00:05. A weekday whose small hours have already gone is next week's. Null
 * when no day is named, as `dayDate`.
 * @param {string} day  `Question.day`
 * @param {string|null} time  `Question.time`
 * @param {Date} now
 * @param {boolean} [next]  "next" was said before the day (`dayDate`)
 * @returns {Date|null}
 */
export function railwayDateAsked(day, time, now, next = false) {
    const date = dayDate(day, now, next);
    if (!date || !time || Number(time.slice(0, 2)) >= 3) return date;
    const before = addDays(date, -1);
    if (isoDate(before) >= isoDate(railwayToday(now))) return before;
    // Gone: a weekday's small hours are next week's; a date's, the next time the date comes round (`dayDate`) — and one
    // typed with its year is that date's, as asked.
    if (/^\d{4}-/.test(day)) return before;
    if (!/^\d\d-\d\d$/.test(day)) return addDays(before, 7);
    const again = dayDate(day, addDays(date, 1));
    return again && addDays(again, -1);
}

/**
 * One date's trains of its kind of day: on a weekday, only those that run on that weekday (`runsOn`) — the Tuesday-to-
 * Thursday 17:33 is no Friday's train.
 * @param {TrainRow[]} rows  the date's kind of day
 * @param {Date} date
 * @returns {TrainRow[]}
 */
export function rowsOn(rows, date) {
    const weekday = dayKindOf(date) === 'SX' ? WEEKDAYS[date.getDay() - 1] : null;
    return weekday ? rows.filter(r => runsOn(r[3], weekday)) : rows;
}

/**
 * The kind of day asked about: the day named (`dayDate`), else the chosen tab. "Today"/"tonight" are the
 * railway day's kind whatever tab is pressed. A time alone is asked of this kind too.
 * @param {string} day  `Question.day`
 * @param {Date} now
 * @param {DayKind} chosen  the day tab
 * @returns {DayKind}
 */
export function dayKindAsked(day, now, chosen) {
    const named = dayDate(day, now);
    return named ? dayKindOf(named) : day === 'today' || day === 'tonight' ? dayKindOf(railwayToday(now)) : chosen;
}

/** A date as 'YYYY-MM-DD', on the local calendar — what `dateWords` takes. @param {Date} date */
export const isoDate = (date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** The same date `days` later, at midday, so no clock change can move it. @param {Date} date @param {number} days */
export const addDays = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, 12);

/**
 * `today` (the railway day) when it is the chosen kind, else the next date of that kind.
 * @param {Date} today
 * @param {DayKind} kind
 * @returns {Date}
 */
export function journeyDate(today, kind) {
    for (let i = 0; i < 7; i++) {
        const d = addDays(today, i);
        if (dayKindOf(d) === kind) return d;
    }
    return addDays(today, 0);
}

/**
 * Whether a train the books hold for the railway day `date`, leaving at `dep`, is one that does not run because NO CHILTERN
 * TRAIN RUNS ON CHRISTMAS DAY (owner, 28 Nov 2026): it leaves on Christmas Day's CALENDAR date (from 00:00 on 25 December),
 * or its railway day is Christmas Day's (whose small hours, on the 26th, the page already answers as Christmas Day). The
 * books file the 00:01 to Oxford, the 00:05 to Banbury and the 00:10 to Aylesbury under the evening before, so on Christmas
 * Eve's railway day they leave on Christmas Day — and were offered as "Scheduled": "Last train to Oxford" on 24 December
 * was the 00:01 (4 Dec 2026). A time from 00:00 to 02:59 is the calendar day after its railway day
 * (`serviceMinutes`); a time not known (`null`, coming back) is taken as the railway day's own.
 * @param {Date} date  the railway day
 * @param {string|null} dep  'HH:MM'
 * @returns {boolean}
 */
export function christmasTrain(date, dep) {
    const christmas = (/** @type {Date} */ d) => d.getMonth() === 11 && d.getDate() === 25;
    return christmas(date) || (!!dep && Number(dep.slice(0, 2)) < RAILWAY_DAY_START_HOUR && christmas(addDays(date, 1)));
}

/**
 * Whether some trains the books hold for the railway day `date` leave on Christmas Day (`christmasTrain`): Christmas Eve's
 * railway day, whose after-midnight trains do, and Christmas Day's own. A time alone with no day typed on such a day is
 * dated, as Boxing Day's is (trains-cards.js → `renderLookup`), so none of those trains is listed near midnight
 * (5 Dec 2026: "23:50" on Christmas Eve listed the 00:05 to Banbury, and "00:05" then said it does not run).
 * @param {Date} date  the railway day
 * @returns {boolean}
 */
export const runsIntoChristmas = (date) => christmasTrain(date, '00:00');

/** A clock time as 'HH:MM'. @param {Date} d */
const clockOf = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/**
 * A deadline from 03:00 to 04:59 can be the END of a night rather than the start of the next railway day: no train runs
 * then, so "by 4am" asked at 23:00 means tonight's last trains. 03:00 alone was taken this way; 04:00 answered "no train"
 * (the Trains audit, 4 Dec 2026). @param {string|null|undefined} t @returns {boolean}
 */
export const nightEnd = (t) => !!t && /^0[34]:/.test(t);
/**
 * A deadline in railway minutes. One from 03:00 to 04:59 is the night's END, counted past the railway day's 1440, unless
 * it is still to come this morning: asked at 04:00, "by 04:30" is half an hour away, and no train makes it. 03:00 itself is
 * always the night's end, even asked at 03:00: the railway day starts then, so nothing gets there by it this morning.
 * @param {string} t @param {string|null} [from]  the clock time asked at, on the deadline's own railway day; null for none
 */
export const deadlineMinutes = (t, from = null) => nightEnd(t) && (!from || serviceMinutes(t) < serviceMinutes(from) || serviceMinutes(t) === 0)
    ? 1440 + serviceMinutes(t) : serviceMinutes(t);
/**
 * The date a journey is answered for from the clock and the typed time (the header's "small hours"). Outside
 * 00:00–03:00, or with no time, `journeyDate` on the railway day. In the small hours a typed time already
 * passed on the railway day means its next time round; the tab of the railway day's own kind means "the next
 * one", not a week on. The minute now has not passed.
 * A DEADLINE THAT HAS PASSED IS THE NEXT ONE, AT ANY HOUR (`by`): "by 09:00" at 17:40 is tomorrow's question,
 * and the answer says it moved (`renderJourney`, `passed`). A time to leave at keeps today's trains — a small-hours one
 * too: "Banbury after 00:30" at 01:00 is tonight's, then the coming day's first train. Moved to the next night, it
 * looked only at that night's small hours, and the "next day's first" skipped the whole day between (a 31-hour wait;
 * external review, 2 Dec 2026).
 * A TIME READ FROM THE CLOCK ("4.30", "half four": the next one to come round) moves on like a deadline once passed, but is
 * not one: only a real deadline from 03:00 to 04:59 is the night's end (`deadlineMinutes`). Taken as one, "Banbury half
 * four" at 17:00 on a Friday was read as 04:30 and answered with Friday's trains, gone that morning, and on Christmas Eve
 * with Christmas Eve's (6 Dec 2026). So `deadline` says which it is.
 * @param {Date} now
 * @param {DayKind} kind  the day tab chosen
 * @param {string|null} at  the time typed, 'HH:MM', or null
 * @param {boolean} [by]  `at`, once passed, is the next one: a deadline, or a time the clock was asked which it is
 * @param {boolean} [deadline]  `at` is a deadline — when the train must get there, or leave by — so 03:00–04:59 is tonight's end
 * @returns {Date}
 */
export function journeyDateAt(now, kind, at, by = false, deadline = by) {
    const today = railwayToday(now);
    if (!at || (!by && (isoDate(today) === isoDate(now) || Number(at.slice(0, 2)) < RAILWAY_DAY_START_HOUR))
        || (by && deadline ? deadlineMinutes(at, clockOf(now)) : serviceMinutes(at)) >= serviceMinutes(clockOf(now))) return journeyDate(today, kind);
    const coming = addDays(today, 1);
    return kind === dayKindOf(today) ? coming : journeyDate(coming, kind);
}

/**
 * 'today', 'tomorrow', or 'tonight' (the railway day still running after midnight), else null. From the
 * calendar, never the railway day.
 * @param {Date} date
 * @param {Date} now  the clock, whose calendar date the words count from
 * @returns {'today'|'tomorrow'|'tonight'|null}
 */
export function dayWord(date, now) {
    const at = isoDate(date);
    if (at === isoDate(now)) return 'today';
    if (at === isoDate(addDays(now, 1))) return 'tomorrow';
    return at === isoDate(railwayToday(now)) ? 'tonight' : null;
}

/**
 * The timetable a date runs on (`timetablePhase`), labelled by its date — how a colleague names it to a
 * customer. `festive`: the date is in the page's `#trFestive` window, so the answer carries that caveat.
 * @param {Date} date
 * @param {TimetableDates} dates
 * @returns {{ side: 'now'|'dec', ended: boolean, festive: boolean, label: string }}  ended — both timetables' books have run out
 */
export function timetableOn(date, dates) {
    const p = timetablePhase(date, dates);
    return {
        side: p.started ? 'dec' : 'now',
        ended: p.phase === 'ended',
        festive: p.started && p.festive,
        label: p.started ? `Timetable from ${dateWords(dates.change, 0, { weekday: true })}`
            : `Timetable until ${dateWords(dates.change, -1, { weekday: true })}`,
    };
}

/** A train's route as the station cards read it (the header). @param {TrainRow} row */
const viaOf = (row) => LINES[routeKey(row)]?.via ?? row[2];

/**
 * One train, as the passenger makes the journey.
 * @typedef {object} Departure
 * @property {string|null} dep   when it leaves where the passenger gets on, 'HH:MM': London Marylebone going out, the
 *   station asked about coming back — null only coming back, when its stops are not known
 * @property {string} to         where it ends ('MYB' coming back)
 * @property {string} from       where it starts ('MYB' going out)
 * @property {string} via        its Aylesbury route, 'A', 'H' or ''
 * @property {string|null} arrives  when it gets where the passenger is going: the station asked about going out (null
 *   when its stops are not known), London Marylebone coming back
 * @property {ReadonlyArray<Readonly<{ crs: string, time: string }>>} stops  every stop after Marylebone going out, before
 *   it coming back; empty when not known
 */

/**
 * Every train on `date` calling at `crs` the way asked (`Departure`), in the books' order. Coming back, the
 * station's own time in a train's stops is when it leaves there (trains-data.js), and the row's time is its
 * arrival at Marylebone.
 * @param {TrainRow[]} rows  the date's kind of day, from the date's timetable: `dep` going out, `arr` coming back
 * @param {string} crs
 * @param {Date} date        for its weekday: a Monday runs Monday's trains
 * @param {'out'|'in'} dir
 * @returns {Departure[]}
 */
export function legs(rows, crs, date, dir) {
    return rowsOn(rows, date).filter(r => callsOf(r).includes(crs)).map((r) => {
        const stops = parseStops(r);
        const here = stops.find(s => s.crs === crs)?.time ?? null;
        return dir === 'out' ? { dep: r[0], to: r[1], from: 'MYB', via: viaOf(r), arrives: here, stops }
            : { dep: here, to: 'MYB', from: r[1], via: viaOf(r), arrives: r[0], stops };
    });
}

/** Minutes into the railway day of a time a train is known to have. @param {string|null} t */
const mins = (t) => serviceMinutes(/** @type {string} */ (t));

/**
 * Whether the route is worth saying for `crs` (the header).
 * @param {TrainRow[]} rows
 * @param {string} crs
 */
export function viaMatters(rows, crs) {
    const vias = new Set(rows.filter(r => callsOf(r).includes(crs)).map(viaOf));
    return vias.has('A') && vias.has('H');
}

/** How many trains an answer lists: the first, then the next alternatives. */
export const JOURNEY_TRAINS = 3;

/** When the railway day starts: a question with no clock looks from here (`serviceMinutes` counts from it). */
const DAY_START = '03:00';

/**
 * @typedef {object} JourneyDay
 * @property {Date} date
 * @property {{ side: 'now'|'dec', ended: boolean, festive: boolean, label: string }} timetable
 * @property {Departure[]} trains  the first, then up to two more
 * @property {number} total        trains that stop there, the way asked, that whole day
 * @property {boolean} via         whether to say each train's route (`viaMatters`)
 * @property {boolean} beyond      the date is after the last day the timetables cover: no train is offered for it
 * @property {'direction'|'times'|null} missing  why the books cannot answer: no trains the way asked at all
 *   ('direction'), or not the time at this station that the question turns on ('times') — no train is offered then
 * @property {{ minutes: number, until: string }|null} leafFall  coming back on the Amersham line, a date whose trains
 *   may leave up to this many minutes earlier than the new timetable says (trains-data.js → `LEAF_FALL`)
 */

/**
 * "Aylesbury, after 17:15": the first train at or after `at` stopping at `crs` on `date`, then the next —
 * leaving Marylebone (`out`) or leaving `crs` for Marylebone (`in`).
 * `by`: the trains that GET THERE by `at`, last first. `leaveBy`: those that LEAVE by `at`, last first.
 * `arriveAfter`: those that GET THERE at or after `at`, the earliest there first (today, only those still to leave);
 * with `last`, the last there first ("last train to Aylesbury arriving after 22:00" — `last` was dropped, 4 Dec 2026).
 * `last`: the day's last trains (at or after `at` if given).
 * A DEADLINE OFFERS NO TRAIN THAT HAS GONE: on today's railway day the page passes the clock as `leaving`
 * (trains already gone were once offered as "Scheduled").
 * `next`, with none left that day: the next day's first (with `last`, its last) from its own timetable; with
 * none by the time, the day's first (or with `leaving`, the next to leave); else null.
 * EVERY TRAIN OFFERED IS ON A DATE THE BOOKS COVER (the train's date, not just the question's): past the end
 * is `beyond`, with no trains. AND NONE LEAVES ON CHRISTMAS DAY (`christmasTrain`): Christmas Eve's after-midnight
 * trains are not offered.
 * NEVER ANOTHER QUESTION'S ANSWER: books without trains the way asked, or the times the question turns on,
 * are `missing`.
 * @param {{ crs: string, at: string|null, date: Date,
 *   timetables: Record<'now'|'dec', Record<DayKind, { dep: TrainRow[], arr?: TrainRow[] }>>,
 *   dates: TimetableDates, count?: number, dir?: 'out'|'in', by?: boolean, leaveBy?: boolean, arriveAfter?: boolean, last?: boolean, leaving?: string|null,
 *   leafFall?: { until: string, minutes: number, stations: readonly string[] } }} o
 *   at — 'HH:MM', or null for the whole day · by — `at` is when the train must get there (ignored with no `at`) ·
 *   leaveBy — `at` is when the train must leave by (ignored with no `at`, and with `by`) ·
 *   arriveAfter — `at` is when the train gets there, at the earliest (ignored with no `at`, and with a deadline) ·
 *   last — the day's last trains (ignored with a deadline; with `arriveAfter`, the last to get there after `at`) ·
 *   leaving — 'HH:MM', with a deadline or `last`: the earliest a train may leave, the clock now on today's railway day; null on another day
 * @returns {JourneyDay & { at: string|null, dir: 'out'|'in', by: boolean, leaveBy: boolean, arriveAfter: boolean, last: boolean, leaving: string|null, next: JourneyDay|null }}
 */
export function journey({ crs, at, date, timetables, dates, count = JOURNEY_TRAINS, dir = 'out', by = false, leaveBy = false, arriveAfter = false, last = false, leaving = null, leafFall }) {
    const deadline = (by || leaveBy) && at ? at : null;
    const leaves = !by && leaveBy;   // the deadline is when the train leaves, not when it gets there
    const arrival = !deadline && arriveAfter && at ? at : null;   // the earliest it may get there
    const latest = last && !deadline;   // the day's last trains: the last first
    const start = (deadline || latest || arrival) && leaving ? leaving : DAY_START;
    /** @returns {JourneyDay} */
    const on = (/** @type {Date} */ d, /** @type {string} */ from, /** @type {number} */ n, /** @type {string|null} */ until, desc = false, /** @type {string|null} */ reach = null) => {
        const timetable = timetableOn(d, dates);
        const rows = timetables[timetable.side][dayKindOf(d)][dir === 'out' ? 'dep' : 'arr'];
        const base = { date: d, timetable, beyond: timetable.ended };
        if (!rows?.length) return { ...base, trains: [], total: 0, via: false, missing: 'direction', leafFall: null };
        // No train that leaves on Christmas Day is offered, nor counted (`christmasTrain`): on Christmas Eve the last train
        // is the last before midnight, and with none left the next day is Christmas Day's sentence (`renderJourney`).
        const all = legs(rows, crs, d, dir).filter(t => !christmasTrain(d, t.dep));
        // The time the question turns on, for every train that stops there: when it leaves, coming back; when it gets
        // there, for a deadline to arrive by. One not known, and the answer could be a train this page cannot see.
        const missing = all.some(t => !t.dep || ((until && !leaves) || reach) && !t.arrives) ? 'times' : null;
        // Within the deadline. 03:00–04:59 is the railway day's END as a deadline, never its start (`nightEnd`): "by 3am" once
        // took no train at all, and "by 4am" did until the Trains audit of 4 December 2026.
        // Asked at the clock `leaving` — never a time read off `from`: at exactly 03:00 the day's start looked like no clock at all,
        // and "by 4am" offered tonight's last trains there, where at 03:01 it said none (Trains audit, 15 Dec 2026).
        const done = (/** @type {Departure} */ t) => mins(leaves ? t.dep : t.arrives) <= deadlineMinutes(/** @type {string} */ (until), leaving);
        const trains = missing || timetable.ended ? []
            : reach ? all.filter(t => mins(t.dep) >= serviceMinutes(from) && serviceMinutes(t.arrives ?? '') >= serviceMinutes(reach))
                .sort((a, b) => (desc ? -1 : 1) * (serviceMinutes(a.arrives ?? '') - serviceMinutes(b.arrives ?? ''))).slice(0, n)
            : until || desc ? all.filter(t => mins(t.dep) >= serviceMinutes(from) && (!until || done(t))).sort((a, b) => mins(b.dep) - mins(a.dep)).slice(0, n)
            : all.filter(t => mins(t.dep) >= serviceMinutes(from)).sort((a, b) => mins(a.dep) - mins(b.dep)).slice(0, n);
        const leaf = leafFall && dir === 'in' && timetable.side === 'dec' && leafFall.stations.includes(crs)
            && isoDate(d) <= leafFall.until && trains.some(t => t.via !== 'H') ? { minutes: leafFall.minutes, until: leafFall.until } : null;
        return { ...base, trains, total: all.length, via: viaMatters(rows, crs), missing, leafFall: leaf };
    };
    // The last trains leave at or after the time asked and, today, from now: the later of the two.
    const from = deadline || arrival ? start : latest && at && serviceMinutes(at) > serviceMinutes(start) ? at : latest ? start : at ?? DAY_START;
    const day = on(date, from, count, deadline, latest, arrival);
    const later = deadline && day.total ? on(date, start, 1, null) : null;   // a deadline missed: the next train to leave that day
    const next = day.trains.length || day.missing || day.beyond ? null
        : later?.trains.length ? later
        : on(addDays(date, 1), DAY_START, 1, null, latest);
    return { ...day, at, dir, by: !!deadline && !leaves, leaveBy: !!deadline && leaves, arriveAfter: !!arrival, last: latest,
        leaving: deadline || latest || arrival ? leaving : null, next };
}
