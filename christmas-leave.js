// @ts-check
/**
 * christmas-leave.js — CHRISTMAS DAY AND BOXING DAY: who is on leave, what it costs, and the day in lieu.
 *
 * ── THE OWNER'S RULES (owner decision) ── The station is closed, so `getBaseShift` makes both rest days for everybody
 * (`isChristmasRD`, applied before every override). On top, from Christmas 2026:
 *   1. Somebody DUE AT WORK on either day by their pattern — a SHIFT — is shown on annual leave, listed in their leave
 *      records, at no cost. A spare day is NOT due at work (owner decision: "Christmas days and Boxing days cannot be
 *      spare days even if they fall in a usually spare week"): it is a rest day, no leave, no day in lieu. Nor can a
 *      Spare turn be recorded or imported there (admin-day-pills.js, checkDayRules in admin-shift-rules.js,
 *      normaliseCellValue in roster-cell-rules.js).
 *   2. Never on a Sunday (uncontracted: nobody is due at work).
 *   3. Somebody due at work on Boxing Day who WORKS it earns one day of annual leave in lieu, from 27 December to the
 *      end of the next year — every grade alike, Dispatchers included. Working it from a rest day is overtime and
 *      earns none. The day is SPENT WHERE IT IS NEEDED (owner decision): `boxingDayLieuYear` (al-entitlement.js).
 *
 * DERIVED, NEVER STORED: a stored copy would go stale with every roster change. Anything recorded on the day still wins
 * (`resolveDayShift`), and `consumesEntitlement` charges neither day for leave somebody DID record.
 *
 * This module is imported by al-entitlement.js, so `getALEntitlement` cannot add the Boxing Day day itself: the WHOLE
 * allowance is `entitlementFor`, and christmas-leave.test.mjs fails if any other module calls `getALEntitlement`. The
 * depot spreadsheet agrees: both days are `Closed` in every grade (AL_WORKBOOK.md §4 and §9).
 */

import { getPatternShift, isChristmasRD, isWorkedShift, getBaseShift, shiftBadgeParts } from './roster-data.js';
import { formatISO, parseISODate, isSunday } from './date-format.js';
import { resolveEffectiveShift, isOverrideDisplaySuppressed, isBeforeMemberStart, winnersByDate, isChristmasOrBoxingDay, christmasDayName } from './override-utils.js';
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

/** The first Christmas these rules apply to. Earlier years keep showing Rest. */
export const CHRISTMAS_LEAVE_FROM_YEAR = 2026;

/**
 * Is `date` one of the member's Christmas leave days (rules 1 and 2)? A day before their start date is a rest day in
 * the pattern, so it is never one.
 * @param {TeamMember|null|undefined} member
 * @param {Date} date
 * @returns {boolean}
 */
export function isChristmasLeaveDay(member, date) {
    if (!member || !date || !isChristmasRD(date)) return false;
    return isChristmasDueByPattern(date, getPatternShift(member, date));
}

/**
 * The same rule, asked of a pattern's value rather than of a member, for a page that draws a pattern nobody is on yet
 * (the Links Selector).
 * @param {Date} date
 * @param {string} pattern the pattern's value for that date
 * @returns {boolean}
 */
export function isChristmasDueByPattern(date, pattern) {
    if (!date || !isChristmasRD(date)) return false;
    if (date.getFullYear() < CHRISTMAS_LEAVE_FROM_YEAR) return false;
    if (date.getDay() === 0) return false;               // rule 2
    // Rule 1: a rest day and a spare day are not due at work.
    return pattern !== 'RD' && pattern !== 'OFF' && pattern !== 'SPARE';
}

/**
 * Is the ISO date Christmas Day or Boxing Day in a year these rules apply to? Leave there never costs a day, so the
 * booking flows never ask about it. The one record a range writes there is leave over WORK recorded on the day, which
 * takes back the day in lieu that work earned (`lieuLost`, admin-al-projection.js) — never a charge.
 * @param {string} dateStr ISO `YYYY-MM-DD`
 * @returns {boolean}
 */
export function isChristmasClosureDate(dateStr) {
    if (!dateStr) return false;
    const d = parseISODate(dateStr);
    return isChristmasRD(d) && d.getFullYear() >= CHRISTMAS_LEAVE_FROM_YEAR;
}

/**
 * Is this day's leave never counted because it falls on Christmas? True for leave shown from the pattern AND for leave
 * somebody recorded there, which must not read as plain "Annual Leave" while the leave panel says it does not count.
 * Every surface that words a day asks this.
 * @param {string} shift the day's effective value
 * @param {string} dateStr ISO `YYYY-MM-DD`
 * @param {boolean} christmasLeave `resolveDayShift`'s flag for the day
 * @returns {boolean}
 */
export function isUncountedChristmasLeave(shift, dateStr, christmasLeave) {
    return christmasLeave === true || (shift === 'AL' && isChristmasClosureDate(dateStr));
}

/**
 * Does `record` put the member to WORK on Christmas Day or Boxing Day? The only day there an absence may be recorded
 * on: it takes the work off, and the day goes back to Annual Leave or a rest day, never Absent (owner, 24 Dec 2026).
 * The one answer for the week grid's Save, Apply and the Absence card. An Other day there is never drawn, so is not work.
 * @param {string} dateStr ISO `YYYY-MM-DD` @param {{ type: string, value: string }|null|undefined} record the day's winning record @returns {boolean}
 */
export function isChristmasWorkRecord(dateStr, record) {
    return isChristmasOrBoxingDay(dateStr) && !!record && record.type !== 'other' && isWorkedShift(record.value);
}

/**
 * The allowance a day in lieu for working Boxing Day `year` goes to when December leave does not need it: the NEXT
 * year's (owner decision; the clerk: valid for a year). Where it IS spent is `boxingDayLieuYear`. The same for every
 * grade (owner decision).
 * @param {number|string} year  the Boxing Day's year
 * @returns {number}  the allowance year
 */
export function allowanceForBoxingDay(year) {
    return Number(year) + 1;
}

/**
 * The year of the Boxing Day whose day in lieu is in `year`'s allowance: the year before (`allowanceForBoxingDay`).
 * @param {number|string} year  the allowance year
 * @returns {number}  the Boxing Day's year
 */
export function boxingDayForAllowance(year) {
    return Number(year) - 1;
}

/**
 * The years whose allowance a record dated `dateStr` can change.
 *
 * Its own year AND THE NEXT: the year's Boxing Day in lieu is spent in one or the other by how much of the year's leave
 * is left (`boxingDayLieuYear`), so any day's leave can move it. A January day adds the year before too, because it can
 * be charged there (leave-year.js). Where a Boxing Day was WORKED the chain runs on past these years:
 * `allowanceYearsReached` (al-entitlement.js), which is what Admin's checks ask.
 * @param {string} dateStr  ISO `YYYY-MM-DD`
 * @returns {number[]}  ascending
 */
export function allowanceYearsOf(dateStr) {
    const y = Number(String(dateStr).slice(0, 4));
    return String(dateStr).slice(5, 7) === '01' ? [y - 1, y, y + 1] : [y, y + 1];
}

/**
 * The day in lieu that `year`'s ALLOWANCE holds, 1 or 0, for the Boxing Day before it (the 2027 allowance holds 26
 * December 2026's). Earned when due at work by pattern and the day's WINNING override is a worked shift. Every grade
 * alike (owner decision).
 * @param {TeamMember|null|undefined} member
 * @param {number|string} year  the ALLOWANCE year, not the Boxing Day's
 * @param {Array<any>} [overrides] the member's overrides (any others are ignored)
 * @returns {number}
 */
export function boxingDayLieuDays(member, year, overrides = []) {
    const y = Number(year);
    if (!member || !Number.isFinite(y)) return 0;
    const from = boxingDayForAllowance(y);
    const boxingDay = new Date(from, 11, 26);
    if (!isChristmasLeaveDay(member, boxingDay)) return 0;   // also every Boxing Day before 2026
    const dateStr = formatISO(boxingDay);
    const winner = winnersByDate(overrides, member.name).get(dateStr) ?? null;
    // A record the Calendar does not DRAW earns nothing (owner decision): an Other day saved there shows as Christmas
    // leave, so it cannot also be work.
    if (!winner || isOverrideDisplaySuppressed(winner, getPatternShift(member, boxingDay), boxingDay.getDay() === 0, true)) return 0;
    return isWorkedShift(winner.value) ? 1 : 0;
}

/**
 * A MEMBER'S DAY AS EVERY SURFACE DRAWS IT: hand it the member, the date and the day's record, nothing else. What the
 * ladder must be told of the date (a Sunday, a Christmas day, leave due on one, a day before they started) is worked
 * out here ONCE, so no surface can get one of them wrong and a new such fact is added in one place. A record dated
 * before the member started is not drawn.
 * @param {TeamMember} member
 * @param {Date} date
 * @param {Parameters<typeof resolveDayShift>[0]} record  the day's winning record, or null
 * @returns {ReturnType<typeof resolveDayShift>}
 */
export function dayShown(member, date, record) {
    const iso = formatISO(date);
    return resolveDayShift(isBeforeMemberStart(member, date) ? null : record ?? null, getBaseShift(member, date), isSunday(iso),
        isChristmasLeaveDay(member, date), isChristmasOrBoxingDay(iso));
}

/**
 * `resolveEffectiveShift` with Christmas leave on top: the ladder under `dayShown`, called by itself only for a day that
 * is not a member's as it stands (a week being edited, a pattern compared). Where `christmasLeave` is true and no override applies (none, or one suppressed), the day
 * is 'AL'. Everything else is the shared ladder, unchanged.
 * @param {any} override  the day's override, or null
 * @param {string} baseShift  `getBaseShift` for the day
 * @param {boolean} sunday
 * @param {boolean} christmasLeave  `isChristmasLeaveDay(member, date)`
 * @param {boolean} christmasDay  `isChristmasOrBoxingDay(date)` — a legacy Spare there is not drawn
 * @returns {{ shift: string, rdwTime: string, derivedRdw: boolean, christmasLeave: boolean }}
 */
export function resolveDayShift(override, baseShift, sunday, christmasLeave, christmasDay) {
    if (christmasLeave && (!override || isOverrideDisplaySuppressed(override, baseShift, sunday, christmasDay))) {
        return { shift: 'AL', rdwTime: '', derivedRdw: false, christmasLeave: true };
    }
    return { ...resolveEffectiveShift(override, baseShift, sunday, christmasDay), christmasLeave: false };
}

/**
 * The KIND of a member's day, as every surface that draws the day shows it: 'early', 'late', 'night', 'rest', 'spare',
 * 'rdw', 'al', 'sick', 'other' or 'unknown'. For a surface that colours a day by its kind without drawing it: Admin's
 * leave and absence pickers, so a rest day, which never uses a leave day, reads as one before it is chosen.
 * @param {import('./roster-data.js').TeamMember} member
 * @param {string} dateStr  YYYY-MM-DD
 * @param {Parameters<typeof resolveDayShift>[0]} override  the day's winning override, or null
 * @returns {string}
 */
export function dayKindOn(member, dateStr, override) {
    return shiftBadgeParts(dayShown(member, parseISODate(dateStr), override).shift).cls.replace(/^badge-/, '');
}

/**
 * The member's CHRISTMAS LEAVE days in `year` (ISO, ascending), listed in the leave records because the owner asked for
 * it RECORDED, beside the counted days, never among them. Exactly the days the Calendar shows as Christmas LEAVE:
 * pattern leave on a due day, or leave RECORDED there whatever the pattern (else such a record was listed nowhere it
 * could be deleted). A worked Boxing Day is work, a correction rest, a Sunday nothing.
 * @param {{ member: any, year: number|string, overrides: any[] }} args
 * @returns {string[]}
 */
export function christmasLeaveDates({ member, year, overrides }) {
    const y = parseInt(String(year), 10);
    if (!member || !Number.isFinite(y)) return [];
    const winners = winnersByDate(overrides, member.name);
    return [25, 26]
        .map(day => new Date(y, 11, day))
        .filter(d => {
            const iso = formatISO(d), due = isChristmasLeaveDay(member, d), winner = winners.get(iso) ?? null;
            if (!due && !(winner?.type === 'annual_leave' && isChristmasClosureDate(iso))) return false;
            return resolveDayShift(winner, 'RD', d.getDay() === 0, due, true).shift === 'AL';
        })
        .map(d => formatISO(d));
}

/**
 * Year → the member's Christmas leave dates, up to `thisYear`: Admin's Recorded Annual Leave list grows a year chip for
 * each, and must not grow one for a Christmas nobody has reached.
 * @param {{ member: any, overrides: any[], thisYear: number }} args
 * @returns {Record<string, string[]>}
 */
export function christmasLeaveByYear({ member, overrides, thisYear }) {
    /** @type {Record<string, string[]>} */
    const out = {};
    if (!member) return out;
    for (let y = CHRISTMAS_LEAVE_FROM_YEAR; y <= thisYear; y++) {
        const dates = christmasLeaveDates({ member, year: y, overrides });
        if (dates.length) out[String(y)] = dates;
    }
    return out;
}

/**
 * The day panel's line for 25 or 26 December when the day is due at work: the Calendar's and the Links Selector's.
 * @param {string} dayName
 * @returns {string}
 */
export const christmasDueLine = (dayName) => `Due at work on ${dayName}, so this is annual leave. It doesn’t come off the allowance.`;

/**
 * The line on a Boxing Day worked when due at work: what it earns, and where that day goes (owner decision: it can be
 * taken from 27 December, and is spent where it is needed — boxingDayLieuYear, al-entitlement.js). The day panel's and
 * Change a Shift's; neutral, as the reader may be looking at a colleague. Every grade alike, a Dispatcher included.
 * @param {number|string} year  the Boxing Day's
 */
export const boxingDayWorkedLine = (year) => 'Working Boxing Day when due at work earns one day of leave in lieu: an extra day of annual leave. It can be taken from 27 December. '
    + `If leave later in December ${year} goes over that year’s allowance, the extra day covers it; otherwise it is added to the ${allowanceForBoxingDay(year)} allowance.`;

/**
 * The words for a member's Christmas leave days, or null when there are none. Not "free" or "not counted" (against
 * what?): the reader's question is whether it came off their allowance. Each day's name is held together by a no-break
 * space, because the leave panel balances this line over two.
 * @param {string[]} dates from `christmasLeaveDates`
 * @returns {string|null}
 */
export function christmasLeaveLine(dates) {
    const names = (dates || [])
        .map(d => christmasDayName(d)?.replace(' ', '\u00a0'))
        .filter(Boolean);
    if (!names.length) return null;
    return `${names.join(' and ')}: annual leave that doesn’t come off the allowance`;
}
