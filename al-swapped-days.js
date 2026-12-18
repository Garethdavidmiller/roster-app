// @ts-check
// al-swapped-days.js — which days of leave fall on a REST day the booking must settle, and what to write.
//
// AL on a base rest day costs nothing — right for a stray booking or declined overtime — except when the
// member SWAPPED and booked the swapped-in day off; the only record is `replacedType: 'shift'`, and only the
// person booking knows. A silent default lost three days of one member's leave (owner, 14 Sep 2026).
//
// The days are exactly those where `consumesEntitlement` falls through to the base roster AND finds rest
// (same helpers, so no drift): not an `rdw` day (declining overtime is not leave — `VOLUNTARY_WORK_TYPES`),
// not a `shift` day (already counts), never a Sunday.
//
// WHAT EACH SURFACE DOES (owner, 30 Nov 2026):
//   · THE RANGE CARD SKIPS every such day, naming each in preview and receipt (`skipRestDays`).
//   · THE WEEK GRID WARNS on one day with ONE answer, "Use a leave day" (writes `replacedType: 'shift'`);
//   unaccepted, it is not saved. Its days are `restDayLeaveDates`: these AND a recorded rest day
//   (`correction`).
//   · THE ROSTER IMPORT records leave on a base rest day as counting, unasked (roster-import-save.js).
//   · THE LEAVE SHEET UPLOADER keeps its question (`swapDecisionDates` via `projectAlBooking`'s `asked`).
// A question that appears must be ANSWERED — no default. A surface never offers a choice it cannot honour: a
// day an existing `replacedType: 'shift'` settles is not asked again.

import { getBaseShift } from './roster-data.js';
import { isSunday, parseISODate } from './date-format.js';
import { isChristmasClosureDate } from './christmas-leave.js';
import { isRestShift, isContractedWorkOverride, contractEvidence, nextReplacedType, isBeforeMemberStart,
         isOverrideDisplaySuppressed, isChristmasOrBoxingDay } from './override-utils.js';
import { isWorkingDate, lowersAllowance } from './al-entitlement.js';

/**
 * The dates in a booking that need the swap question, in order.
 *
 * @param {object} args
 * @param {string[]} args.dates every date the booking covers, ISO `YYYY-MM-DD`
 * @param {import('./roster-data.js').TeamMember|null|undefined} args.memberObj the team-member object — without it nothing can be judged, so nothing
 *        is asked (the caller has no member selected and cannot save either)
 * @param {Map<string, any>|null} [args.ovByDate] the overrides in play, keyed by date. **Pass it.**
 *        Omitting it makes an already-swapped day look like a rest day and re-asks a settled
 *        question — the same trap `consumesEntitlement` documents on its own signature.
 * @returns {string[]} ISO dates, ascending
 */
export function swapDecisionDates({ dates, memberObj, ovByDate = null }) {
    if (!memberObj || !Array.isArray(dates)) return [];
    return [...new Set(dates)].sort().filter(date => {
        if (isSunday(date)) return false;                     // never holds AL at all
        // Nor a day before the member's start date: the base roster reads as rest there, but nothing is ever
        // written before the start (`rangeWriteDates`, the week grid's refusal), so the question could only
        // invite leave the Calendar never shows.
        if (isBeforeMemberStart(memberObj, parseISODate(date))) return false;
        // Christmas Day and Boxing Day are never asked about: leave there costs nothing
        // whatever the answer (al-entitlement.js), so the question could not change anything —
        // and a member due at work already HAS the leave, shown from the roster (christmas-leave.js).
        if (isChristmasClosureDate(date)) return false;
        const ov = ovByDate && typeof ovByDate.get === 'function' ? ovByDate.get(date) : null;
        // An override that answers the contract question — either way — settles the day. Read THROUGH leave
        // and an absence to what they replaced, as `consumesEntitlement` does. (It also passes the base,
        // which can only turn a yes into a no — so a rest-day Other day or Spare turn is settled here either
        // way, and never asked: free, like RDW, owner 10 Nov 2026.)
        if (isContractedWorkOverride(contractEvidence(ov)) !== null) return false;
        // Nothing informative on the day: the base roster decides, and only a REST answer is a question.
        return isRestShift(getBaseShift(memberObj, parseISODate(date)));
    });
}

/**
 * The days the WEEK GRID warns about (owner, 30 Nov 2026): every day the Calendar shows as rest —
 * `swapDecisionDates` AND a `correction` recorded on the day (leave over one once cost nothing silently;
 * accepted now it counts, as `replacedTypeForSwap` turns `correction` into `shift`). Same exclusions as the
 * question: never a Sunday, before the start date, or 25/26 December; RDW, Other or Spare on a rest day is
 * settled by its record.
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
 * The `replacedType` for a day declared a SWAPPED working day: usually nothing to carry, and the point is to
 * record that the member WAS contracted, so it falls back to `'shift'`. An existing chain naming contracted
 * work ON A REST DAY is kept (a stronger record — a retired `swap`/`allocated` stays itself); `other` or
 * `spare_shift` is not carried, as leave over those is free there (owner, 10 Nov 2026) and would leave the
 * swap free.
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
 * The `replacedType` a write of `newType` over `existing` carries: a declared swap's (`replacedTypeForSwap`), else
 * what `nextReplacedType` carries forward. ONE answer for the week grid's save, the range save and the before → after
 * line beside Save (admin-day-change.js), because an absence on a rest day shows only with a contracted `replacedType`
 * (`isOverrideDisplaySuppressed`): a preview that resolved the day without it said "Rest day" where the Calendar
 * draws Absent.
 * @param {any} existing the override the write replaces, if any @param {string} newType @param {boolean} [swapped]
 * @returns {string|null}
 */
export function replacedTypeOnWrite(existing, newType, swapped = false) {
    return swapped ? replacedTypeForSwap(existing, newType) : nextReplacedType(existing, newType);
}

/** The record an absence range writes. */
const ABSENT = { type: 'sick', value: 'SICK' };

/**
 * The days of an ABSENCE range where the absence would HIDE what the day holds — a record the Calendar shows
 * replaced by one it never shows — left as they are. The Calendar hides a rest-day absence unless it replaced
 * contracted work (`isOverrideDisplaySuppressed`), so a filter by `isWorkingDate` alone would let an absence
 * replace a visible RDW or free leave while preview and receipt counted it. The card names each
 * (`projectAbsenceRange`).
 * STILL WRITTEN: work that earned a day in lieu (a worked Boxing Day) — the absence takes it back
 * (`lowersAllowance`), named and checked. A rest day already holding a hidden absence is not left out
 * (nothing shows either way). Only absences: leave days are `swapDecisionDates`' and `restDayLeaveDates`'.
 * @param {{ dates: string[], memberObj: any, ovByDate?: Map<string, any>|null }} args
 * @returns {string[]} the dates, in the order given
 */
export function absenceHiddenDates({ dates, memberObj, ovByDate = null }) {
    if (!memberObj || !Array.isArray(dates)) return [];
    return dates.filter(d => {
        if (isSunday(d) || isBeforeMemberStart(memberObj, parseISODate(d))) return false;
        const existing = ovByDate && typeof ovByDate.get === 'function' ? ovByDate.get(d) : null;
        if (!existing || !isWorkingDate(memberObj, d, ovByDate)) return false;
        const base = getBaseShift(memberObj, parseISODate(d));
        const absence = { type: ABSENT.type, replacedType: nextReplacedType(existing, ABSENT.type) };
        const xmas = isChristmasOrBoxingDay(d);
        return isOverrideDisplaySuppressed(absence, base, false, xmas) && !isOverrideDisplaySuppressed(existing, base, false, xmas)
            && !lowersAllowance(memberObj, d, ovByDate, ABSENT);
    });
}

/**
 * Which dates of a RANGE booking are written (`recordRangeOverrides`'s filter). A date this module asks about
 * is written ONLY when declared "swapped" — and the leave card declares none (owner, 30 Nov 2026: the range
 * skips rest days). Every other date is `isWorkingDate`'s (Sundays never; never leave over an absence on a
 * rest day), less for an absence its `absenceHiddenDates`. Never before the start date, for either type.
 * @param {object} args
 * @param {string} args.type `'annual_leave'` | `'sick'`
 * @param {string[]} args.dates every date in the range
 * @param {import('./roster-data.js').TeamMember|null|undefined} args.memberObj the team-member object; without it nothing is written
 * @param {Map<string, any>} args.ovByDate the member's overrides in play, keyed by date
 * @param {string[]} [args.swappedDates] the dates declared "swapped". NO PRODUCTION CALLER PASSES IT since 30 Nov 2026 (the
 *        range card skips rest days); kept as the writer's contract the tests pin (al-swapped-days.test.mjs), so a
 *        swap declared again is written by the rule it always had. Admin audit, 16 Dec 2026 (D2).
 * @returns {string[]} the dates to write, in the order given
 */
export function rangeWriteDates({ type, dates, memberObj, ovByDate, swappedDates = [] }) {
    if (!memberObj || !Array.isArray(dates)) return [];
    const swapped = new Set(swappedDates.filter(d => !isSunday(d)));
    const asked = new Set(type === 'annual_leave' ? swapDecisionDates({ dates, memberObj, ovByDate }) : []);
    const hidden = new Set(type === ABSENT.type ? absenceHiddenDates({ dates, memberObj, ovByDate }) : []);
    return dates.filter(d => !isBeforeMemberStart(memberObj, parseISODate(d)) && !hidden.has(d)
        && (asked.has(d) ? swapped.has(d) : isWorkingDate(memberObj, d, ovByDate) || swapped.has(d)));
}
