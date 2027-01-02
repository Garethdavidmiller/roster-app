// @ts-check
/**
 * admin-shift-rules.js — the three rules a shift change must not break, and the days that take no change at all,
 * decided without a DOM.
 *
 * ── IT DECIDES; THE CALLER PAINTS ──
 * A longest shift, a shortest rest and a longest run of days are the only checks between a saved override and somebody
 * being rostered a duty they should not work. What comes back is the sentences, the dates that failed, so the caller
 * marks exactly those rows (re-deriving them is how message and highlight disagree), and WHICH rules broke.
 *
 * ── WHAT THE MASTER ADMIN MAY OVERRIDE ──
 * Too little rest, too many days in a row, and a night of 12 hours by the clock that lasts 13 as the clocks go BACK
 * (`clocks`), may be saved by the master admin (`CONFIG.MASTER_ADMIN`) after reading the warning; everybody else is
 * refused, other admins included (owner decisions). Any other shift over 12 hours is refused to everybody. Who is
 * asking is admin-week-save-flow.js's; `canOverride` here says only which rules allow it.
 *
 * ── DAYS IN A ROW (`checkDaysInARow`) ──
 * A day at work is a shift, RDW or an Other day (`isWorkedShift`). A Spare day not yet given a shift is NOT counted:
 * counted, the ordinary roster itself runs to 14 days and more, and nobody could save a change beside a Spare week.
 * Only a save that puts work on a day that had none is refused: a new finish time inside a run already saved makes it
 * no longer. Like the rest rule, it is asked of what is SAVED; removing a change, and the roster PDF, are not asked.
 *
 * ── THE ADJACENT DAY IS RESOLVED BY THE CALLER, ON PURPOSE ──
 * `checkShiftRules` never reads a cache; it asks `resolveShift(dateISO)`. The caller knows whether the cache holds
 * that member authoritatively (admin-override-coverage.js); from in here a missed rest gap and an unloaded cache look
 * identical.
 *
 * ── WHAT AN "OTHER" DAY CONSTRAINS ──
 * The Other family's grammar is `FLAVOUR[" RDW"][" HH:MM-HH:MM"]`:
 *   · TIMED → its own times
 *   · untimed RDW → exempt: a rest day with an event on it, hours unknowable
 *   · untimed base → the BASE shift, because the member attends during it
 * The day being SAVED is read the same way as the day next door (`constrainingTime`), or which of the two was saved last
 * would decide the answer. A naive `split('-')` on `TRG 09:00-17:00` gives NaN and silently skips every check on that day.
 *
 * ── AND THE DAYS THAT REFUSE A CHANGE (`checkDayRules`) ──
 *   · a day before the member's start date: the Calendar, its legend and Team Week never show a change there
 *     (`isBeforeMemberStart`), so it would be receipted and then invisible for ever;
 *   · an Other day on Christmas Day or Boxing Day (owner decision);
 *   · a Spare turn on either, even in a usually Spare week (owner decision);
 *   · an absence on either, unless it takes recorded work off (`isChristmasWorkRecord`; owner decision).
 * The first three are refused at the grid's pills too, as a Sunday's are; this is the backstop at Save. The absence
 * is refused ONLY at Save, because the pill is how one already saved there is removed.
 *
 * Also here: the weeks the grid may be moved to (`weekStepAllowed`) and whether a picked date is a move at all
 * (`sameWeek`), over the one week start (`weekSunday`).
 *
 * Pure. Tests: admin-shift-rules.test.mjs.
 */

import { parseOtherValue, isRestShift, isBeforeMemberStart, christmasDayName } from './override-utils.js';
import { CONFIG, isWorkedShift } from './roster-data.js';
import { isChristmasWorkRecord } from './christmas-leave.js';
import { formatISO, londonClock, parseISODate, sundayOf } from './date-format.js';

/** Maximum length of a single shift. */
export const MAX_SHIFT_MINS = 12 * 60;
/** Minimum rest between the end of one shift and the start of the next. */
const MIN_REST_MINS = 12 * 60;
/** The most days at work in a row (owner decision). */
const MAX_DAYS_IN_A_ROW = 13;
/** The limits in words, for every screen that states one, so a changed limit cannot leave a sentence behind. */
export const LIMIT_WORDS = Object.freeze({ shift: hoursWords(MAX_SHIFT_MINS), rest: restWords(MIN_REST_MINS), run: `${MAX_DAYS_IN_A_ROW} days in a row` });

/** @typedef {'length'|'clocks'|'rest'|'run'} ShiftRule */
/** May the master admin save past these broken rules? Never past a shift too long by the clock (`length`). @param {ShiftRule[]} broken @returns {boolean} */
export const canOverride = (broken) => broken.length > 0 && !broken.includes('length');

/** @param {string} timeStr @returns {number} */
export function parseMinutes(timeStr) {
    const [h, m] = timeStr.split(':').map(Number);
    return h * 60 + m;
}

/**
 * End time in minutes, unwrapped past midnight so a night shift's end is later than its start.
 * @param {string} startStr @param {string} endStr @returns {number}
 */
export function effectiveEndMins(startStr, endStr) {
    const s = parseMinutes(startStr), e = parseMinutes(endStr);
    return e >= s ? e : e + 24 * 60;
}

/** @typedef {{ date: string, mins: number }} ClockTime `mins` from that day's midnight; past 24:00 is the next day */
/**
 * The time that REALLY passes between two London clock times, whatever zone this device is in: an hour from what the
 * clocks say over the two weekends they change, which `why` then explains (else '').
 * @param {ClockTime} from @param {ClockTime} to @returns {{ mins: number, why: string }}
 */
function timeBetween(from, to) {
    const wall = (/** @type {ClockTime} */ t) => { const [y, m, d] = t.date.split('-').map(Number); return Date.UTC(y, m - 1, d, 0, t.mins) / 60000; };
    // London's minutes ahead of UTC. Asked twice: a wall time read as if it were UTC can be the wrong side of the change.
    const ahead = (/** @type {number} */ at) => (parseMinutes(londonClock(at * 60000)) - at % 1440 + 1440) % 1440;
    const real = (/** @type {number} */ at) => at - ahead(at - ahead(at));
    const shown = wall(to) - wall(from), mins = real(wall(to)) - real(wall(from));
    return { mins, why: mins === shown ? '' : `, as the clocks go ${mins < shown ? 'forward' : 'back'}` };
}

/**
 * What times, if any, a value constrains by.
 * @param {string} value the effective shift value on the adjacent day
 * @param {() => string} baseShiftFor called only when needed
 * @returns {string|null} an `HH:MM-HH:MM` string, or null for "does not constrain"
 */
export function constrainingTime(value, baseShiftFor) {
    let shift = value;
    const other = parseOtherValue(shift);
    if (other) {
        if (other.time) shift = other.time;
        else if (other.rdw) return null;             // hours unknowable
        else {
            shift = baseShiftFor() || '';
            if (parseOtherValue(shift) || isRestShift(shift)) return null;
        }
    }
    if (!shift || !shift.includes('-')) return null;
    return shift;
}

/** @param {string} date @param {string} time HH:MM-HH:MM @returns {{ start: ClockTime, end: ClockTime }} */
function shiftTimes(date, time) {
    const [s, e] = time.split('-');
    return { start: { date, mins: parseMinutes(s) }, end: { date, mins: effectiveEndMins(s, e) } };
}

/** "12 hours", "1 hour", "11 hours 50 minutes". @param {number} mins @returns {string} */
function hoursWords(mins) {
    const unit = (/** @type {number} */ n, /** @type {string} */ w) => `${n} ${w}${n === 1 ? '' : 's'}`;
    const h = Math.floor(mins / 60), m = Math.round(mins - h * 60);
    return [h || !m ? unit(h, 'hour') : '', m ? unit(m, 'minute') : ''].filter(Boolean).join(' ');
}

/** "1 hour’s rest", "12 hours’ rest". @param {number} mins @returns {string} */
function restWords(mins) {
    const w = hoursWords(mins);
    return `${w}${w.endsWith('s') ? '’' : '’s'} rest`;
}

/**
 * The refusal for too little rest. A gap below nothing is an OVERLAP, and exactly nothing is back to back
 * (22:00–06:00, then 06:00–14:00); each is said as what happens, not as "-1h rest".
 * @param {string} day the day being saved, as displayed @param {ReturnType<typeof timeBetween>} between the two shifts
 * @param {'after'|'before'} side the neighbour's side @param {string} other the neighbouring day, as displayed
 * @returns {string}
 */
function restGapLine(day, { mins: gap, why }, side, other) {
    const rule = `there must be at least ${LIMIT_WORDS.rest} between shifts`;
    // After the day before, this shift STARTS against its end; before the day after, it ENDS against its start.
    const [mine, theirs, past] = side === 'after' ? ['starts', 'ends', 'before'] : ['ends', 'starts', 'after'];
    if (gap < 0)   return `${day}: ${mine} ${past} the ${other} shift ${theirs} — ${rule}`;
    if (gap === 0) return `${day}: ${mine} as the ${other} shift ${theirs} — ${rule}`;
    // The rule's unit in full here too (owner decision), for a reader new to it.
    return `${day}: only ${restWords(gap)} ${side} the ${other} shift${why} — there must be at least ${LIMIT_WORDS.rest}`;
}

/**
 * Check the maximum-duration and minimum-rest rules across a pending save batch.
 * @param {object} args
 * @param {any[]} args.toSave                       pending entries `{date, value, type}`
 * @param {(type: string) => boolean} args.isFixedType  true for types whose value is not a time
 * @param {(dateISO: string) => string} args.resolveShift  effective shift on any date, batch-aware
 * @param {(dateISO: string) => string} args.baseShiftFor  base roster shift on any date
 * @param {(dateISO: string) => string} args.formatDate    display form for a message
 * @param {(dateISO: string, delta: number) => string} args.shiftDate  date arithmetic, ±1 day
 * @returns {{ errors: string[], failedDates: string[], broken: ShiftRule[] }} `failedDates` is deduplicated: one row can
 *   break both neighbours' gaps. One gap is one sentence, and fails both its days when both are in the save
 */
export function checkShiftRules({ toSave, isFixedType, resolveShift, baseShiftFor, formatDate, shiftDate }) {
    /** @type {string[]} */ const errors = [];
    /** @type {string[]} */ const failedDates = [];
    /** @type {Set<ShiftRule>} */ const broken = new Set();
    /** The gaps already said, by their two days. @type {Set<string>} */ const said = new Set();
    const fail = (/** @type {ShiftRule} */ rule, /** @type {string} */ date) => {
        if (!failedDates.includes(date)) failedDates.push(date);
        broken.add(rule);
    };

    toSave.forEach(entry => {
        const { date, value, type } = entry;
        if (isFixedType(type)) return;
        const checkValue = constrainingTime(value, () => baseShiftFor(date));
        if (!checkValue) return;                     // nothing to check

        const { start, end } = shiftTimes(date, checkValue);
        const long = timeBetween(start, end);
        if (long.mins > MAX_SHIFT_MINS) {
            const byClock = end.mins - start.mins > MAX_SHIFT_MINS;
            fail(byClock ? 'length' : 'clocks', date);
            errors.push(`${formatDate(date)}: shift is ${hoursWords(long.mins)} long${long.why} — the longest allowed is ${LIMIT_WORDS.shift}`);
            if (byClock) return;                      // an over-long shift is the finding; stop here
        }                                             // one that may be overridden has its rest checked too, or it would go unread

        [-1, 1].forEach(delta => {
            const adjISO = shiftDate(date, delta);
            const adjShift = constrainingTime(resolveShift(adjISO), () => baseShiftFor(adjISO));
            if (!adjShift) return;
            const adj = shiftTimes(adjISO, adjShift);
            const gap = delta === -1 ? timeBetween(adj.end, start) : timeBetween(end, adj.start);
            if (gap.mins >= MIN_REST_MINS) return;
            fail('rest', date);
            const pair = [date, adjISO].sort().join('|');
            if (!said.has(pair)) errors.push(restGapLine(formatDate(date), gap, delta === -1 ? 'after' : 'before', formatDate(adjISO)));
            said.add(pair);
        });
    });

    return { errors, failedDates, broken: [...broken] };
}

/**
 * Check that no save leaves more than `MAX_DAYS_IN_A_ROW` days at work in a row (header). One sentence for a run, however
 * many of its days are in the save.
 * @param {object} args
 * @param {Array<{ date: string }>} args.toSave
 * @param {(dateISO: string) => string} args.resolveShift  the shift on any date once this save is in
 * @param {(dateISO: string) => string} args.shiftBefore   the shift on any date as it stands now
 * @param {(dateISO: string) => string} args.formatDate
 * @param {(dateISO: string, delta: number) => string} args.shiftDate
 * @returns {{ errors: string[], failedDates: string[], broken: ShiftRule[] }} `failedDates`: the days this save adds
 */
export function checkDaysInARow({ toSave, resolveShift, shiftBefore, formatDate, shiftDate }) {
    /** @type {string[]} */ const errors = [];
    /** @type {string[]} */ const failedDates = [];
    const added = new Set(toSave.map(e => e.date).filter(d => isWorkedShift(resolveShift(d)) && !isWorkedShift(shiftBefore(d))));
    /** The last day at work from `date`, one way. A year is the most it walks: a pattern with no rest day never ends.
     *  @param {string} date @param {number} step */
    const edge = (date, step) => {
        let at = date;
        for (let n = 0; n < 366 && isWorkedShift(resolveShift(shiftDate(at, step))); n++) at = shiftDate(at, step);
        return at;
    };
    for (const date of [...added].sort()) {
        if (!added.has(date)) continue;               // already in a run said below
        const from = edge(date, -1), to = edge(date, 1);
        /** @type {string[]} */ const run = [from];
        while (run[run.length - 1] !== to) run.push(shiftDate(run[run.length - 1], 1));
        const mine = run.filter(d => added.delete(d));
        if (run.length <= MAX_DAYS_IN_A_ROW) continue;
        failedDates.push(...mine);
        const start = from.slice(0, 4) === to.slice(0, 4) ? formatDate(from).replace(/ \d{4}$/, '') : formatDate(from);   // the year once
        errors.push(`${start} to ${formatDate(to)}: ${run.length} days at work in a row — the most allowed is ${MAX_DAYS_IN_A_ROW}`);
    }
    return { errors, failedDates, broken: errors.length ? ['run'] : [] };
}

/** The override question. The usual sentences go under it, so it does not repeat them. A name
 *  is never split over two lines.
 *  @param {string} memberName @param {ShiftRule[]} broken @returns {string} */
export const overrideHeadline = (memberName, broken) => `Override ${new Set(broken).size > 1 ? 'these rules' : 'this rule'} for ${memberName.replace(/ /g, '\u00a0')}?`;

/** Who can save past a broken rule, said to everybody else: at Save, and in the preview before it. @param {string} admin @returns {string} */
export const ifItIsRight = admin => `If it’s right, ask ${admin.replace(/ /g, '\u00a0')} to save it.`;

// ── THE CONFIGURED YEARS ARE THE EDGE OF THE WEEK GRID ──
// Admin's arrows, swipe, date picker and `?date=` stop at CONFIG.MIN_YEAR–MAX_YEAR, as the Calendar and the
// bank-holiday tables do: beyond them nothing saved could ever be opened on the Calendar.

/**
 * The date the grid lands on when it moves `days` (whole weeks, ±7) from `iso`, or null when it may not. Never
 * further outside the configured years; always back towards them, so an old record's ✎ Edit is not a dead end.
 *
 * THE TARGET WEEK DECIDES, NOT THE DAY SELECTED. A week is open when any of its days is inside the years: a step
 * forward asks about its SUNDAY, a step back its SATURDAY. Asked of "selected day + 7", a week across the last New
 * Year opens from some weekdays and not others. On such a week the date is its first or last day INSIDE the years, so
 * the date field never holds a year the picker and the Calendar refuse.
 * @param {string} iso @param {number} days @returns {string|null}
 */
export function weekStepTarget(iso, days) {
    const d = parseISODate(iso);
    d.setDate(d.getDate() + days);
    const edge = new Date(d);
    edge.setDate(d.getDate() - d.getDay() + (days < 0 ? 6 : 0));   // the target week's Saturday going back, else its Sunday
    if (days < 0 ? edge.getFullYear() < CONFIG.MIN_YEAR : edge.getFullYear() > CONFIG.MAX_YEAR) return null;
    if (days < 0 && d.getFullYear() < CONFIG.MIN_YEAR) return `${CONFIG.MIN_YEAR}-01-01`;
    if (days > 0 && d.getFullYear() > CONFIG.MAX_YEAR) return `${CONFIG.MAX_YEAR}-12-31`;
    return formatISO(d);
}

/** May the week grid move `days` from `iso`? — `weekStepTarget` has somewhere to land.
 *  @param {string} iso @param {number} days @returns {boolean} */
export function weekStepAllowed(iso, days) {
    return weekStepTarget(iso, days) !== null;
}

/** The Sunday that starts a real day's week, or null for anything else: the ONE week start of the grid.
 *  @param {string|null|undefined} s @returns {string|null} */
export function weekSunday(s) {
    if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s) || formatISO(parseISODate(s)) !== s) return null;
    return sundayOf(s);
}

/** Are two days in the same Sunday-to-Saturday week? A date picked inside the week on screen moves the date, not the
 *  week, so nothing staged is lost and nothing is asked. Anything not a real day is never the same week.
 *  @param {string|null|undefined} a @param {string|null|undefined} b @returns {boolean} */
export function sameWeek(a, b) {
    const w = weekSunday(a);
    return w !== null && w === weekSunday(b);
}

/**
 * The staged changes that may not be saved on their day at all (header). Same shape as `checkShiftRules`.
 * @param {{ toSave: Array<{ date: string, type: string }>, member: any, formatDate: (iso: string) => string,
 *   ovByDate: Map<string, any>, whose?: 'their'|'your' }} args  `ovByDate` the member's saved records by date; `whose` they are to the
 *   reader
 * @returns {{ errors: string[], failedDates: string[] }}
 */
export function checkDayRules({ toSave, member, formatDate, ovByDate, whose = 'their' }) {
    /** @type {string[]} */ const errors = [];
    /** @type {string[]} */ const failedDates = [];
    for (const { date, type } of toSave) {
        const why = member && isBeforeMemberStart(member, parseISODate(date)) ? `before ${whose} start date, so a change here would never show on the Calendar`
            : type === 'other' && christmasDayName(date) ? `an Other day can’t be recorded on ${christmasDayName(date)}`
            : type === 'spare_shift' && christmasDayName(date) ? `a Spare turn cannot be recorded on ${christmasDayName(date)}`
            // The station is closed, and for a member due at work the Calendar shows the day as leave never counted
            // (header; owner decision).
            : type === 'sick' && christmasDayName(date) && !isChristmasWorkRecord(date, ovByDate.get(date)) ? `an absence cannot be recorded on ${christmasDayName(date)}` : '';
        if (!why) continue;
        if (!failedDates.includes(date)) failedDates.push(date);
        errors.push(`${formatDate(date)}: ${why}`);
    }
    return { errors, failedDates };
}
