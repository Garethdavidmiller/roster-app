// @ts-check
/**
 * calendar-period-numbers.js — THE SUMS BEHIND "YOUR PERIOD IN NUMBERS" (calendar-period-sheet.js draws them): how many
 * hours and days of each kind one payslip's dates hold, week by week, or a tax year's payslips one by one.
 *
 * ── THE RULES ──
 * 1. A DAY IS COUNTED AS THE CALENDAR DRAWS IT. Every day goes through `dayShown` (christmas-leave.js) and takes its kind
 *    from `shiftBadgeParts`, the badge's own. A second reading of a day here would count what the grid does not show.
 * 2. HOURS ARE START TO FINISH, breaks in (`shiftSpan`), as the Pay Calculator suggests them, and only for a day worked
 *    WITH times (`workedTimes`). A Spare, Training or Rest Day Working day with no times is counted as its kind, is never
 *    given an hour, and is NAMED (`untimed`): a total that leaves days out must say which.
 * 3. A SHIFT BELONGS TO THE DAY IT STARTS, past midnight or not, so to that day's week and payslip.
 * 4. CHRISTMAS LEAVE IS LEAVE on the tile, as on the grid, and `christmas` says how many of them it is, because those
 *    days never come off an allowance. Nor does a Spare week's fifth and sixth, nor leave over a rest day: the note says so, or the leave panel's "Taken" is fewer
 *    than the tile with nothing to say why. WHICH is `consumesEntitlement`'s answer, as it is the leave panel's (2 Jan 2027).
 * 5. A DAY BEFORE A JOINER STARTED IS NOT A DAY OF THEIRS: left out, not counted as Rest.
 * 6. TODAY IS NOT YET WORKED. `soFar` stops at yesterday; it is null unless `today` stands inside the dates.
 *
 * PURE: no page, no Firebase. The caller hands in each day's winning record, and answers for how well it is known.
 */
import { shiftBadgeParts } from './roster-data.js';
import { getPaydaysAndCutoffs } from './special-days.js';
import { dayShown, isUncountedChristmasLeave } from './christmas-leave.js';
import { isBeforeMemberStart } from './override-utils.js';
import { consumesEntitlement, costsWithoutSpareCap, SPARE_WEEK_MAX_DAYS } from './al-entitlement.js';
import { workedTimes, shiftSpan } from './team-overlap.js';
import { OTHER_FLAVOURS, parseOtherValue } from './other-day.js';
import { formatISO } from './date-format.js';

/** @typedef {import('./roster-data.js').TeamMember} TeamMember */
/** @typedef {'early'|'late'|'night'|'rdw'|'spare'|'other'|'al'|'rest'|'sick'|'unknown'} Kind */
/**
 * @typedef {{ mins: number, timedDays: number, days: number, kinds: Record<Kind, number>, untimed: Record<string, number>,
 *   christmas: number, pastFour: number, onRest: number }} Sum
 *   `mins` over `timedDays`; `days` counted in all; `untimed` the words of the worked days with no times ("Spare",
 *   "Training"), each with how many; `christmas`, `pastFour` (a Spare week's fifth and
 *   sixth) and `onRest` the leave that comes off no allowance, a day in one of them or none.
 */
/** @typedef {{ start: Date, end: Date, sum: Sum, now: boolean }} Part  one row: a week, or a payslip's dates */
/** @typedef {'past'|'now'|'future'} When */
/** @typedef {{ sum: Sum, soFar: Sum|null, when: When, parts: Part[] }} Numbers */
/** @typedef {{ payday: Date, start: Date, cutoff: Date }} Payslip */
/** @typedef {(iso: string) => any} RecordFor  the day's winning record, or null */

/** Every kind a day can be, in the bar's order: worked, then not. @type {readonly Kind[]} */
export const KINDS = Object.freeze(/** @type {Kind[]} */ (['early', 'late', 'night', 'rdw', 'spare', 'other', 'al', 'rest', 'sick', 'unknown']));

/** Days in a payslip's dates: four weeks. */
const PERIOD_DAYS = 28;

/**
 * THE PAYSLIP PAID ON A DAY, WITH THE ONES EITHER SIDE, as the Calendar marks them (💷 with its own ✂️, so a payday brought
 * forward by a bank holiday keeps its cut-off). Four weeks ending on the cut-off, a Saturday.
 * @param {string} paydayIso
 * @returns {{ slip: Payslip, before: Payslip|null, after: Payslip|null } | null} null for a date that is not a payday
 */
export function payslipsAt(paydayIso) {
    const y = Number(paydayIso.slice(0, 4));
    /** @type {Payslip[]} */
    const slips = [y - 1, y, y + 1].flatMap(year => {
        const { paydays, cutoffs } = getPaydaysAndCutoffs(year);
        return paydays.map((/** @type {Date} */ payday, /** @type {number} */ i) => ({ payday, cutoff: daysOn(cutoffs[i], 0), start: daysOn(cutoffs[i], 1 - PERIOD_DAYS) }));
    });
    const i = slips.findIndex(p => formatISO(p.payday) === paydayIso);
    return i < 0 ? null : { slip: slips[i], before: slips[i - 1] ?? null, after: slips[i + 1] ?? null };
}

/** Nothing counted yet. @returns {Sum} */
function emptySum() {
    return {
        mins: 0, timedDays: 0, days: 0, christmas: 0, pastFour: 0, onRest: 0, untimed: {},
        kinds: { early: 0, late: 0, night: 0, rdw: 0, spare: 0, other: 0, al: 0, rest: 0, sick: 0, unknown: 0 },
    };
}

/** What a worked day with no times is called in the note. @param {string} shift @param {Kind} kind @returns {string} */
function untimedWord(shift, kind) {
    if (kind === 'spare') return 'Spare';
    if (kind === 'rdw') return 'Rest Day Working';
    if (kind === 'unknown') return 'Unknown';
    const other = parseOtherValue(shift);
    return other ? OTHER_FLAVOURS[/** @type {keyof typeof OTHER_FLAVOURS} */ (other.flavour)].full.replace(/ Day$/, '') : '';
}

/**
 * Add one day to a sum.
 * @param {Sum} sum @param {TeamMember} member @param {Date} date @param {RecordFor} recordFor
 */
function addDay(sum, member, date, recordFor) {
    if (isBeforeMemberStart(member, date)) return;   // rule 5
    const iso = formatISO(date), day = dayShown(member, date, recordFor(iso) ?? null);
    const kind = /** @type {Kind} */ (shiftBadgeParts(day.shift).cls.replace(/^badge-/, ''));
    sum.days++;
    sum.kinds[kind]++;
    if (isUncountedChristmasLeave(day.shift, iso, day.christmasLeave)) sum.christmas++;
    else if (kind === 'al' && !consumesEntitlement(member, iso, { get: recordFor })) sum[costsWithoutSpareCap(member, iso, { get: recordFor }) ? 'pastFour' : 'onRest']++;
    const span = shiftSpan(workedTimes(day));
    if (span) { sum.mins += span.end - span.start; sum.timedDays++; return; }
    const word = untimedWord(day.shift, kind);
    if (word) sum.untimed[word] = (sum.untimed[word] ?? 0) + 1;
}

/** `n` days on from `date`, by the calendar and so clear of a clock change. @param {Date} date @param {number} n */
const daysOn = (date, n) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + n);

/**
 * Add up every day from `start` to `end`, both ends in.
 * @param {TeamMember} member @param {Date} start @param {Date} end @param {RecordFor} recordFor
 * @returns {Sum}
 */
export function sumDays(member, start, end, recordFor) {
    const sum = emptySum();
    for (let d = daysOn(start, 0); d <= end; d = daysOn(d, 1)) addDay(sum, member, d, recordFor);
    return sum;
}

/** Where `today` stands to a run of dates. @param {Date} start @param {Date} end @param {Date} today @returns {When} */
export function whenIs(start, end, today) {
    const [s, e, t] = [start, end, today].map(formatISO);
    return t > e ? 'past' : t < s ? 'future' : 'now';
}

/**
 * The numbers for a run of `parts`, whose first start and last end are the whole.
 * @param {TeamMember} member @param {Array<{ start: Date, end: Date }>} parts @param {RecordFor} recordFor @param {Date} today
 * @returns {Numbers}
 */
function numbersOver(member, parts, recordFor, today) {
    const start = parts[0].start, end = parts[parts.length - 1].end;
    const when = whenIs(start, end, today);
    return {
        sum: sumDays(member, start, end, recordFor),
        soFar: when === 'now' ? sumDays(member, start, daysOn(today, -1), recordFor) : null,
        when,
        parts: parts.map(p => ({ ...p, sum: sumDays(member, p.start, p.end, recordFor), now: whenIs(p.start, p.end, today) === 'now' })),
    };
}

/** A payslip's four weeks, Sunday to Saturday. @param {{ start: Date, cutoff: Date }} period @returns {Array<{ start: Date, end: Date }>} */
export function weeksOf(period) {
    const weeks = [];
    for (let s = daysOn(period.start, 0); s <= period.cutoff; s = daysOn(s, 7)) weeks.push({ start: s, end: daysOn(s, 6) });
    return weeks;
}

/**
 * ONE PAYSLIP'S DATES, week by week (`weeksOf`), the last ending on the cut-off.
 * @param {{ member: TeamMember, period: { start: Date, cutoff: Date }, recordFor: RecordFor, today: Date }} args
 * @returns {Numbers}
 */
export function periodNumbers({ member, period, recordFor, today }) {
    return numbersOver(member, weeksOf(period), recordFor, today);
}

/**
 * A TAX YEAR'S PAYSLIPS SO FAR, one part each.
 * @param {{ member: TeamMember, periods: Array<{ start: Date, cutoff: Date }>, recordFor: RecordFor, today: Date }} args
 *   `periods` in order and touching, never empty
 * @returns {Numbers}
 */
export function yearNumbers({ member, periods, recordFor, today }) {
    return numbersOver(member, periods.map(p => ({ start: p.start, end: p.cutoff })), recordFor, today);
}

// ── THE WORDS ── here with the sums, so a test reads the sentence a member reads.

/** "132h 50m", "8h", as the Pay Calculator writes hours; "1,204h" in a long year. @param {number} mins */
export function hoursText(mins) {
    const m = mins % 60;
    return `${Math.floor(mins / 60).toLocaleString('en-GB')}h${m ? ` ${m}m` : ''}`;
}

/** The same, said: "132 hours 50 minutes". @param {number} mins */
export function hoursSaid(mins) {
    const h = Math.floor(mins / 60), m = mins % 60;
    return `${h} hour${h === 1 ? '' : 's'}${m ? ` ${m} minute${m === 1 ? '' : 's'}` : ''}`;
}

/** "1 day", "19 days". @param {number} n */
export const daysText = n => `${n} day${n === 1 ? '' : 's'}`;

/** What the big figure is. @param {When} when */
export function heroLabel(when) {
    return when === 'past' ? 'Hours worked' : when === 'future' ? 'Hours to come' : 'Hours worked, and to come';
}

/** "Up to yesterday: 64h over 8 days", or '' where the dates are not running. @param {Sum|null} soFar */
export function soFarLine(soFar) {
    if (!soFar) return '';
    return soFar.timedDays ? `Up to yesterday: ${hoursText(soFar.mins)} over ${daysText(soFar.timedDays)}` : 'Up to yesterday: none yet';
}

/** ["a", "b", "c"] → "a, b and c". @param {string[]} list */
const andList = list => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);

/** The days the hours leave out, or '' for none. @param {Sum} sum */
export function untimedLine(sum) {
    const words = Object.entries(sum.untimed);
    if (!words.length) return '';
    const n = words.reduce((t, [, c]) => t + c, 0);
    return `Not in the hours: ${andList(words.map(([w, c]) => `${c} ${w} day${c === 1 ? '' : 's'}`))}, which ${n === 1 ? 'has' : 'have'} no times on the calendar.`;
}

/** The Christmas days among the leave, or '' for none. @param {Sum} sum */
export function christmasLine(sum) {
    const n = sum.christmas;
    if (!n) return '';
    const all = n === sum.kinds.al;
    return n === 1
        ? `${all ? 'The Annual Leave day is' : 'One of the Annual Leave days is'} Christmas leave, which doesn’t come off your allowance.`
        : `${all ? `The ${n} Annual Leave days are` : `${n} of the Annual Leave days are`} Christmas leave, which doesn’t come off your allowance.`;
}

/** `n` of the leave days that come off no allowance, and why: in one Spare week past its four, or over rest days. @param {number} n @param {string} one @param {string} [many] */
const freeBecause = (n, one, many = one) => n === 0 ? '' : n === 1 ? `One of the Annual Leave days doesn’t come off your allowance: ${one}.`
    : `${n} of the Annual Leave days don’t come off your allowance: ${many}.`;

/** Which of the leave comes off no allowance, and why, or '' for none. @param {Sum} sum */
export const freeLeaveLine = sum => [christmasLine(sum), freeBecause(sum.pastFour, `a Spare week uses at most ${SPARE_WEEK_MAX_DAYS} days`),
    freeBecause(sum.onRest, 'it falls on a rest day', 'they fall on rest days')].filter(Boolean).join(' ');
