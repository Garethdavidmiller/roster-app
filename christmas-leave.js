// @ts-check
/**
 * christmas-leave.js — CHRISTMAS DAY AND BOXING DAY: who is on leave, what it costs, and the day in lieu.
 *
 * ── THE OWNER'S RULES (5 Nov 2026) ── The station is closed, so `getBaseShift` makes both rest days for
 * everybody (`isChristmasRD`, still applied before every override). On top, from Christmas 2026:
 *   1. Somebody DUE AT WORK on either day by their pattern — a SHIFT — is shown on annual leave, listed in
 *      their leave records, at no cost. A spare day is NOT due at work (owner, 19 Nov 2026: "Christmas days
 *      and Boxing days cannot be spare days even if they fall in a usually spare week"): it is a rest day, no
 *      leave, no day in lieu. Nor can a Spare turn be recorded or imported there (admin-day-pills.js,
 *      checkDayRules in admin-shift-rules.js, normaliseCellValue in roster-cell-rules.js).
 *   2. Never on a Sunday (uncontracted: nobody is due at work).
 *   3. Somebody due at work on Boxing Day who WORKS it earns one day of annual leave in lieu, from 27
 *      December to the end of the next year — every grade alike, Dispatchers included since 29 Nov 2026
 *      (their bank-holiday lieu days are the clerks' `lieuDays` now). Working it from a rest day is overtime
 *      and earns none. The day is SPENT WHERE IT IS NEEDED (owner, 25 Nov 2026): its own year when December
 *      leave after it runs past that year's allowance, else the next (`boxingDayLieuYear`, al-entitlement.js,
 *      which needs the leave count).
 *
 * DERIVED, NEVER STORED: it follows from the pattern and the date (a stored copy would go stale with every
 * roster change). Anything recorded on the day still wins (`resolveDayShift`), and `consumesEntitlement`
 * charges neither day for leave somebody DID record.
 *
 * ITS OWN MODULE, AND THE ONE DOOR IT COSTS: it imports roster-data.js and override-utils.js and is imported
 * by al-entitlement.js (no cycle; import-graph.test.mjs). So `getALEntitlement` cannot add the Boxing Day day
 * itself, and the WHOLE allowance is `entitlementFor` — christmas-leave.test.mjs fails if any other module
 * calls `getALEntitlement`. The depot spreadsheet agrees: both days are `Closed` in every grade
 * (AL_WORKBOOK.md §4 and §9).
 */

import { getPatternShift, isChristmasRD, isWorkedShift, getBaseShift, shiftBadgeParts } from './roster-data.js';
import { formatISO, parseISODate } from './date-format.js';
import { resolveEffectiveShift, isOverrideDisplaySuppressed, winnersByDate, isChristmasOrBoxingDay } from './override-utils.js';
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

/** The first Christmas these rules apply to. Earlier years keep showing Rest, as they always did. */
export const CHRISTMAS_LEAVE_FROM_YEAR = 2026;

/**
 * Is `date` one of the member's Christmas leave days — 25 or 26 December from 2026, not a Sunday, on
 * which their PATTERN had them due at work: a shift, never a spare day (rule 1). A day before their
 * start date is a rest day in the pattern, so it is never one (rules 1 and 2).
 * @param {TeamMember|null|undefined} member  teamMembers entry
 * @param {Date} date
 * @returns {boolean}
 */
export function isChristmasLeaveDay(member, date) {
    if (!member || !date || !isChristmasRD(date)) return false;
    return isChristmasDueByPattern(date, getPatternShift(member, date));
}

/**
 * The same rule, asked of a pattern's value for `date` rather than of a member — for a page that draws a pattern nobody
 * is on yet (the Links Selector draws a PROPOSAL's line). `isChristmasLeaveDay` asks this, so the two cannot differ.
 * @param {Date} date
 * @param {string} pattern the pattern's value for that date
 * @returns {boolean}
 */
export function isChristmasDueByPattern(date, pattern) {
    if (!date || !isChristmasRD(date)) return false;
    if (date.getFullYear() < CHRISTMAS_LEAVE_FROM_YEAR) return false;
    if (date.getDay() === 0) return false;               // rule 2: Sundays are uncontracted
    // A shift is due at work; a rest day and a spare day are not — 25 and 26 December cannot be spare
    // days, even in a spare week (owner, 19 Nov 2026).
    return pattern !== 'RD' && pattern !== 'OFF' && pattern !== 'SPARE';
}

/**
 * Is the ISO date Christmas Day or Boxing Day in a year these rules apply to? Leave on such a day
 * never costs anybody a day (`consumesEntitlement`), so the booking flows never ask about it, and the
 * leave a member due at work has there is SHOWN from their pattern, not recorded. The one record a range
 * writes there is leave over WORK recorded on the day, which takes back the day in lieu that work earned
 * (`lieuLost`, admin-al-projection.js) — never a charge.
 * @param {string} dateStr ISO `YYYY-MM-DD`
 * @returns {boolean}
 */
export function isChristmasClosureDate(dateStr) {
    if (!dateStr) return false;
    const d = parseISODate(dateStr);
    return isChristmasRD(d) && d.getFullYear() >= CHRISTMAS_LEAVE_FROM_YEAR;
}

/**
 * Is this day's leave never counted because it falls on Christmas? True for the Christmas leave shown from
 * the pattern (`christmasLeave`, from `resolveDayShift`) AND for leave somebody recorded on 25 or 26 December
 * from 2026, which `consumesEntitlement` does not charge either — a stored record there (an old booking, or a
 * swapped day) must not read as plain "Annual Leave" while the leave panel and Admin say "not counted". Every
 * surface that words a day asks this.
 * @param {string} shift the day's effective value
 * @param {string} dateStr ISO `YYYY-MM-DD`
 * @param {boolean} christmasLeave `resolveDayShift`'s flag for the day
 * @returns {boolean}
 */
export function isUncountedChristmasLeave(shift, dateStr, christmasLeave) {
    return christmasLeave === true || (shift === 'AL' && isChristmasClosureDate(dateStr));
}

/**
 * The allowance a day in lieu for working Boxing Day `year` goes to when December leave does not need it: the
 * NEXT year's (owner, 15 Nov 2026; the clerk: valid for a year — in its own year it could be taken only in
 * the last days of December). Where it IS spent is `boxingDayLieuYear`. The surfaces that word a worked
 * Boxing Day name both years. The same for every grade (owner, 29 Nov 2026); `_member` is still taken so
 * callers need not change if a per-person rule returns.
 * @param {TeamMember|null|undefined} _member  teamMembers entry
 * @param {number|string} year  the Boxing Day's year
 * @returns {number}  the allowance year
 */
export function allowanceForBoxingDay(_member, year) {
    return Number(year) + 1;
}

/**
 * The year of the Boxing Day whose day in lieu is in `year`'s allowance: the year before
 * (`allowanceForBoxingDay`). The Calendar's leave panel reads from that Boxing Day, and the line
 * under an allowance names it, because the 2027 allowance's day was earned in December 2026.
 * @param {number|string} year  the allowance year
 * @returns {number}  the Boxing Day's year
 */
export function boxingDayForAllowance(year) {
    return Number(year) - 1;
}

/**
 * The years whose allowance a record dated `dateStr` can change. Admin's save checks each of them for a
 * member it would leave over their allowance (admin-al-projection.js).
 *
 * Its own year AND THE NEXT: the year's Boxing Day in lieu is spent in that year or the next by how much of
 * that year's leave is left over (`boxingDayLieuYear`, al-entitlement.js), so any day's leave — not only
 * Boxing Day's work — can move it from one to the other. A January day adds the year before too, because it
 * can be charged there (leave-year.js), moving that year's day in lieu the same way.
 * Where a Boxing Day was WORKED the chain runs on past these years: `allowanceYearsReached` (al-entitlement.js),
 * which is what Admin's checks ask.
 * @param {string} dateStr  ISO `YYYY-MM-DD`
 * @returns {number[]}  ascending
 */
export function allowanceYearsOf(dateStr) {
    const y = Number(String(dateStr).slice(0, 4));
    return String(dateStr).slice(5, 7) === '01' ? [y - 1, y, y + 1] : [y, y + 1];
}

/**
 * The day in lieu that `year`'s ALLOWANCE holds — 1 or 0 — for the Boxing Day before it
 * (`boxingDayForAllowance`: the 2027 allowance holds 26 December 2026's). Earned when due at work by pattern
 * (`isChristmasLeaveDay`) and the day's WINNING override (`shouldReplaceOverride`) is a worked shift. Every
 * grade alike (owner, 29 Nov 2026).
 * @param {TeamMember|null|undefined} member  teamMembers entry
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
    // A record the Calendar does not DRAW earns nothing (owner, 25 Nov 2026): an Other day saved there before Save
    // refused one (`isOverrideDisplaySuppressed`) shows as Christmas leave, so it cannot also be work that earns a day.
    if (!winner || isOverrideDisplaySuppressed(winner, getPatternShift(member, boxingDay), boxingDay.getDay() === 0, true)) return 0;
    return isWorkedShift(winner.value) ? 1 : 0;
}

/**
 * `resolveEffectiveShift` with Christmas leave on top — what every surface that DRAWS a day calls (the
 * Calendar, Team Week View, the month legend and Admin's week grid), so no two can
 * show a Christmas day differently. Where `christmasLeave` (`isChristmasLeaveDay(member, date)`) is
 * true and NO override applies — none, or one suppressed as `isOverrideDisplaySuppressed` says (as on any
 * other day, and a Spare, which these two days cannot have, besides) — the
 * day is 'AL' and `christmasLeave` comes back true. Everything else is the shared ladder, unchanged.
 * @param {any} override  the day's override, or null
 * @param {string} baseShift  `getBaseShift` for the day
 * @param {boolean} sunday
 * @param {boolean} christmasLeave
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
 * The KIND of a member's day, exactly as every surface that draws the day shows it: `resolveDayShift`'s shift (the
 * override that applies, Christmas leave on top), named as its badge names it — 'early', 'late', 'night', 'rest',
 * 'spare', 'rdw', 'al', 'sick', 'other', or 'unknown'. For a surface that colours a day by its kind without drawing
 * the day: Admin's leave and absence pickers (admin-range-booking.js), so a rest day — which never uses a leave
 * day — reads as one before it is chosen.
 * @param {import('./roster-data.js').TeamMember} member  a teamMembers entry
 * @param {string} dateStr  YYYY-MM-DD
 * @param {Parameters<typeof resolveDayShift>[0]} override  the day's winning override, or null
 * @returns {string}
 */
export function dayKindOn(member, dateStr, override) {
    const date = parseISODate(dateStr);
    const { shift } = resolveDayShift(override ?? null, getBaseShift(member, date), date.getDay() === 0,
        isChristmasLeaveDay(member, date), isChristmasOrBoxingDay(dateStr));
    return shiftBadgeParts(shift, member).cls.replace(/^badge-/, '');
}

/**
 * The member's CHRISTMAS LEAVE days in `year` (ISO, ascending). Listed in the leave records because the owner
 * asked for it RECORDED, beside the counted days, never among them. Listed exactly when the Calendar shows
 * Christmas LEAVE (both ask `resolveDayShift`): pattern leave on a due day, or leave RECORDED on the day
 * whatever the pattern (else such a record was listed nowhere it could be deleted). A worked Boxing Day is
 * work, a correction rest, a Sunday nothing. One winner per date.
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
 * Year → the member's Christmas leave dates, from the first Christmas these rules apply to up to
 * `thisYear` — Admin's Recorded Annual Leave list grows a year chip for each, and a year still to come
 * must not grow one for a Christmas nobody has reached.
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
 * The day panel's line for 25 or 26 December when the day is due at work — the Calendar's (calendar-al-lightbox.js) and
 * the Links Selector's (links-selector-app.js), one sentence so the two pages explain the rule alike.
 * @param {'Christmas Day'|'Boxing Day'} dayName
 * @returns {string}
 */
export const christmasDueLine = (dayName) => `${dayName}: due at work, so this is annual leave. It does not come off the allowance.`;

/**
 * The words for a member's Christmas leave days, or null when there are none — one phrasing for every surface
 * that lists them. Not "free", and not "not counted" either (counted against what?): the reader's question is
 * whether it came off their allowance, so the line says that, in the day panel's own words. Each day's name
 * is held together by a no-break space: the leave panel balances this line over two, and must not break
 * "Boxing / Day".
 * @param {string[]} dates from `christmasLeaveDates`
 * @returns {string|null}
 */
export function christmasLeaveLine(dates) {
    const names = (dates || [])
        .map(d => d.endsWith('-12-25') ? 'Christmas\u00a0Day' : d.endsWith('-12-26') ? 'Boxing\u00a0Day' : null)
        .filter(Boolean);
    if (!names.length) return null;
    return `${names.join(' and ')}: annual leave that does not come off the allowance`;
}
