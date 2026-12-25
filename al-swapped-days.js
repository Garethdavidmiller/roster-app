// @ts-check
// al-swapped-days.js — which days of leave fall on a REST day the booking must settle, and what to write.
//
// AL on a base rest day costs nothing, except when the member SWAPPED and booked the swapped-in day off. The only
// record of that is `replacedType: 'shift'`, and only the person booking knows, so it is asked, never defaulted (owner
// decision): a silent default loses real leave.
//
// The days are exactly those where `consumesEntitlement` falls through to the base roster AND finds rest (same helpers,
// so no drift): not an `rdw` day (declining overtime is not leave), not a `shift` day (already counts), never a Sunday,
// and not one an existing `replacedType: 'shift'` settles.
//
// WHAT EACH SURFACE DOES (owner decision):
//   · THE RANGE CARD SKIPS every such day, naming each in preview and receipt (`skipRestDays`).
//   · THE WEEK GRID WARNS on one day with ONE answer, "Use a leave day" (writes `replacedType: 'shift'`); unaccepted,
//   it is not saved. Its days are `restDayLeaveDates`: these AND a recorded rest day (`correction`).
//   · THE ROSTER IMPORT records leave on a base rest day as counting, unasked (roster-import-save.js).
//   · THE LEAVE SHEET UPLOADER keeps its question (`swapDecisionDates` via `projectAlBooking`'s `asked`).

import { getBaseShift } from './roster-data.js';
import { isSunday, parseISODate } from './date-format.js';
import { isChristmasClosureDate, isChristmasWorkRecord } from './christmas-leave.js';
import { isRestShift, isContractedWorkOverride, contractEvidence, nextReplacedType, isBeforeMemberStart,
         isOverrideDisplaySuppressed, isChristmasOrBoxingDay } from './override-utils.js';
import { isWorkingDate } from './al-entitlement.js';

/**
 * The dates in a booking that need the swap question, ascending.
 *
 * @param {object} args
 * @param {string[]} args.dates every date the booking covers, ISO `YYYY-MM-DD`
 * @param {import('./roster-data.js').TeamMember|null|undefined} args.memberObj without it nothing is asked (the caller
 *        cannot save either)
 * @param {Map<string, any>|null} [args.ovByDate] the overrides in play, keyed by date. **Pass it**: without it an
 *        already-swapped day looks like a rest day and a settled question is asked again.
 * @returns {string[]} ISO dates
 */
export function swapDecisionDates({ dates, memberObj, ovByDate = null }) {
    if (!memberObj || !Array.isArray(dates)) return [];
    return [...new Set(dates)].sort().filter(date => {
        if (isSunday(date)) return false;                     // never holds AL at all
        // The base roster reads as rest before the start date, but nothing is ever written there, so the question
        // could only invite leave the Calendar never shows.
        if (isBeforeMemberStart(memberObj, parseISODate(date))) return false;
        // Leave at Christmas costs nothing whatever the answer, and a member due at work already HAS it, shown from
        // the roster (christmas-leave.js).
        if (isChristmasClosureDate(date)) return false;
        const ov = ovByDate && typeof ovByDate.get === 'function' ? ovByDate.get(date) : null;
        // An override that answers the contract question, either way, settles the day; read THROUGH leave and an
        // absence to what they replaced. (An Other day or Spare turn on a rest day is settled too: free, like RDW,
        // owner decision.)
        if (isContractedWorkOverride(contractEvidence(ov)) !== null) return false;
        // Nothing informative on the day: the base roster decides, and only a REST answer is a question.
        return isRestShift(getBaseShift(memberObj, parseISODate(date)));
    });
}

/**
 * The days the WEEK GRID warns about (owner decision): every day the Calendar shows as rest, so `swapDecisionDates` AND
 * a `correction` recorded on the day, or leave over one would cost nothing silently. Same exclusions as the question.
 * @param {{ dates: string[], memberObj: any, ovByDate?: Map<string, any>|null }} args as `swapDecisionDates`
 * @returns {string[]} ISO dates, ascending
 */
export function restDayLeaveDates({ dates, memberObj, ovByDate = null }) {
    if (!memberObj || !Array.isArray(dates)) return [];
    const asked = new Set(swapDecisionDates({ dates, memberObj, ovByDate }));
    return [...new Set(dates)].sort().filter(date => {
        if (asked.has(date)) return true;
        if (isSunday(date) || isBeforeMemberStart(memberObj, parseISODate(date)) || isChristmasClosureDate(date)) return false;
        const ov = ovByDate && typeof ovByDate.get === 'function' ? ovByDate.get(date) : null;
        return ov?.type === 'correction';
    });
}

/**
 * The `replacedType` for a day declared a SWAPPED working day: `'shift'`, recording that the member WAS contracted,
 * unless an existing chain already names contracted work ON A REST DAY (a stronger record). `other` or `spare_shift` is
 * not carried: leave over those is free there (owner decision), which would leave the swap free.
 * @param {any} existing the override currently on the date, if any
 * @param {string} newType the type being written (`annual_leave`)
 * @returns {string} a member of the `replacedType` vocabulary the Firestore rules allow
 */
export function replacedTypeForSwap(existing, newType) {
    const carried = nextReplacedType(existing, newType);
    if (carried && isContractedWorkOverride({ type: carried }, 'RD') === true) return carried;
    return 'shift';
}

/**
 * The `replacedType` a write of `newType` over `existing` carries. ONE answer for the week grid's save, the range save
 * and the before → after line beside Save (admin-day-change.js), because an absence on a rest day shows only with a
 * contracted `replacedType` (`isOverrideDisplaySuppressed`).
 * @param {any} existing the override the write replaces, if any @param {string} newType @param {boolean} [swapped]
 * @returns {string|null}
 */
export function replacedTypeOnWrite(existing, newType, swapped = false) {
    return swapped ? replacedTypeForSwap(existing, newType) : nextReplacedType(existing, newType);
}

/** What an absence is recorded as — data values; staff copy says "absence" (CLAUDE.md). */
export const ABSENT = Object.freeze({ type: 'sick', value: 'SICK' });

/**
 * The days of an ABSENCE range where the absence would HIDE what the day holds, left as they are. The Calendar hides a
 * rest-day absence unless it replaced contracted work (`isOverrideDisplaySuppressed`), so it would replace a visible
 * RDW or free leave with a record nobody sees. The card names each (`projectAbsenceRange`).
 * STILL WRITTEN: work on Christmas Day or Boxing Day, whoever it is for: the day goes back to leave or rest
 * (`isChristmasWorkRecord`). A rest day already holding a hidden absence is not left out (nothing shows either way).
 * @param {{ dates: string[], memberObj: any, ovByDate?: Map<string, any>|null }} args
 * @returns {string[]} the dates, in the order given
 */
export function absenceHiddenDates({ dates, memberObj, ovByDate = null }) {
    if (!memberObj || !Array.isArray(dates)) return [];
    return dates.filter(d => {
        if (isSunday(d) || isBeforeMemberStart(memberObj, parseISODate(d))) return false;
        const existing = ovByDate && typeof ovByDate.get === 'function' ? ovByDate.get(d) : null;
        if (!existing || !isWorkingDate(memberObj, d, ovByDate) || isChristmasWorkRecord(d, existing)) return false;
        const base = getBaseShift(memberObj, parseISODate(d));
        const absence = { type: ABSENT.type, replacedType: nextReplacedType(existing, ABSENT.type) };
        const xmas = isChristmasOrBoxingDay(d);
        return isOverrideDisplaySuppressed(absence, base, false, xmas) && !isOverrideDisplaySuppressed(existing, base, false, xmas);
    });
}

/**
 * Which dates of a RANGE booking are written (`recordRangeOverrides`'s filter). A date `swapDecisionDates` asks about
 * is NEVER written: the range card skips rest days and declares no swap (owner decision). Every other date is
 * `isWorkingDate`'s (Sundays never), less for an absence its `absenceHiddenDates`. Never before the start date.
 * @param {object} args
 * @param {string} args.type `'annual_leave'` | `'sick'`
 * @param {string[]} args.dates every date in the range
 * @param {import('./roster-data.js').TeamMember|null|undefined} args.memberObj without it nothing is written
 * @param {Map<string, any>} args.ovByDate the member's overrides in play, keyed by date
 * @returns {string[]} the dates to write, in the order given
 */
export function rangeWriteDates({ type, dates, memberObj, ovByDate }) {
    if (!memberObj || !Array.isArray(dates)) return [];
    const asked = new Set(type === 'annual_leave' ? swapDecisionDates({ dates, memberObj, ovByDate }) : []);
    const hidden = new Set(type === ABSENT.type ? absenceHiddenDates({ dates, memberObj, ovByDate }) : []);
    return dates.filter(d => !isBeforeMemberStart(memberObj, parseISODate(d)) && !hidden.has(d)
        && !asked.has(d) && isWorkingDate(memberObj, d, ovByDate));
}
