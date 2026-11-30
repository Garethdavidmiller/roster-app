// @ts-check
// al-swapped-days.js — which days in an AL booking need the SWAP question, and what to write.
//
// ── THE PROBLEM THIS EXISTS FOR ────────────────────────────────────────────────────────────────
//
// Annual leave on a day the base roster calls REST does not consume entitlement, and that is right:
// it stops a stray booking and a declined overtime day from costing somebody a
// day they never spent. But there is one case where such a day IS real leave — the member SWAPPED
// working days and then booked the swapped-in day off — and the app's only record of it is
// `replacedType: 'shift'` on the AL doc, which until now could be set ONLY as a side effect of
// writing AL over an existing `shift` override.
//
// So the answer existed and the question was never asked. Both booking paths decided it silently and
// in opposite directions: the AL range card SKIPPED rest days without writing anything, and the week
// grid WROTE the AL but left it costing nothing. Neither said so. The balance was simply wrong
// afterwards, and the only way to find out was to compare against the depot's workbook by hand —
// which is how this surfaced (owner, 14 Sep 2026: three days of one member's leave,
// invisible in the app, found only because the workbook disagreed by three).
//
// The fix is not a better default. There is no correct default: only the person booking knows
// whether a swap happened, and they know it at the moment they book. So the app ASKS, and the two
// rules the owner set are both about not being annoying with it:
//
//   1. **Ask only when a day is actually affected.** No rest days in the booking, no question.
//   2. **A question that appears must be ANSWERED** — no default, the save waits. A default is how
//      this went wrong in the first place; a silent default that happens to be visible is still
//      silent.
//
// ── WHY "REST DAY" IS NOT THE WHOLE TEST ───────────────────────────────────────────────────────
//
// The question is only meaningful when the BASE ROSTER is what makes the day free. A day carrying an
// `rdw` override is voluntary work, and declining it is not leave (`VOLUNTARY_WORK_TYPES`) — asking
// "were you swapped onto this?" there would invite an admin to charge somebody for giving back
// overtime. A day carrying a `shift` override is already contracted and already counts, so there is
// nothing to ask. Sundays are uncontracted for every grade and cannot hold AL at all.
//
// So the question is asked on exactly the days where `consumesEntitlement` would fall through to the
// base roster AND find a rest day — which is the same condition, read from the same helpers, so the
// two can never drift apart.
//
// ── BOTH SURFACES ASK THIS, AND THEY DID NOT ALWAYS ────────────────────────────────────────────
//
// The week grid used to decide for itself, on `baseIsRd` alone: "the base roster says rest, so ask".
// That re-asks a question an existing `replacedType: 'shift'` has already answered — and worse, the
// answer could not take effect, because `replacedTypeForSwap` rightly keeps a stronger record than
// its own reconstruction, so a manager choosing "No — rest day, nothing recorded" there changed nothing. The range
// card, reading this function, never asked in the first place.
//
// Since v23.79 the grid sets `row.dataset.alSwapAsk` from `swapDecisionDates` for its one date, so
// both surfaces ask about the same days for the same reason. A UI that offers a choice it cannot
// honour is worse than one that does not offer it. (External review of v23.78.)
//
// ── THE QUESTION BECAME A WARNING, AND THE RANGE STOPPED ASKING (owner, 30 Nov 2026) ───────────
//
// The owner replaced the question on both Admin surfaces, and on the roster import:
//
//   · THE RANGE CARD SKIPS every rest day this module would have asked about — nothing is written,
//     and the preview and the receipt name each one (`projectAlBooking`'s `skipRestDays`). "The
//     multi-day annual leave pickers should continue to skip rest days."
//   · THE WEEK GRID WARNS on one day — "this is a rest day; leave here uses a leave day" — and an
//     accepted warning writes the leave as counting (`replacedType: 'shift'`, what "Yes, swapped" wrote).
//     Unaccepted, the day is not saved. The days it warns about are `restDayLeaveDates`: these, AND a
//     rest day RECORDED on the day (a `correction`), because the Calendar shows that day as rest too.
//   · THE ROSTER IMPORT records leave the PDF shows on a base rest day as leave that counts, unasked
//     (roster-import-save.js). The sheet said it was leave; nobody is left to ask.
//
// The LEAVE SHEET UPLOADER keeps its question (al-leave-compare.js reads `swapDecisionDates` through
// `projectAlBooking`'s `asked`), so neither function's default answer moved.

import { isSunday, getBaseShift, parseISODate } from './roster-data.js';
import { isChristmasClosureDate } from './christmas-leave.js';
import { isRestShift, isContractedWorkOverride, contractEvidence, nextReplacedType, isBeforeMemberStart,
         isOverrideDisplaySuppressed, isChristmasOrBoxingDay } from './override-utils.js';
import { isWorkingDate, lowersAllowance } from './al-entitlement.js';

/**
 * The dates in a booking that need the swap question, in order.
 *
 * @param {object} args
 * @param {string[]} args.dates every date the booking covers, ISO `YYYY-MM-DD`
 * @param {any} args.memberObj the team-member object — without it nothing can be judged, so nothing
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
        // Nor a day before the member's start date (whole-app check, 10 Nov 2026): the base roster reads
        // as rest there, but nothing is ever written before the start (`rangeWriteDates`, admin-1-11's
        // week-grid refusal), so the question could only invite leave the Calendar never shows.
        if (isBeforeMemberStart(memberObj, parseISODate(date))) return false;
        // Christmas Day and Boxing Day are never asked about (v25.37): leave there costs nothing
        // whatever the answer (al-entitlement.js), so the question could not change anything —
        // and a member due at work already HAS the leave, shown from the roster (christmas-leave.js).
        if (isChristmasClosureDate(date)) return false;
        const ov = ovByDate && typeof ovByDate.get === 'function' ? ovByDate.get(date) : null;
        // An override that answers the contract question — either way — settles the day. Read THROUGH
        // leave and an absence to what they replaced (review A2), as `consumesEntitlement` does. (It
        // also passes the base, which can only turn a yes into a no — so a rest-day Other day or Spare
        // turn is settled here either way, and never asked: free, like RDW, 10 Nov 2026.)
        if (isContractedWorkOverride(contractEvidence(ov)) !== null) return false;
        // Nothing informative on the day: the base roster decides, and only a REST answer is a question.
        return isRestShift(getBaseShift(memberObj, parseISODate(date)));
    });
}

/**
 * The days the WEEK GRID warns about before it writes leave (owner, 30 Nov 2026): every day the Calendar
 * shows as a rest day. That is `swapDecisionDates` — a base rest day with nothing on record that settles
 * it — AND a rest day recorded on the day (a `correction`), on a base working day or a base rest day
 * alike. Leave written over the second carried `replacedType: 'correction'` and cost nothing, with no
 * word on screen; accepted now, it records contracted work and counts (`replacedTypeForSwap` turns a
 * carried `correction` into `shift`).
 *
 * The same exclusions as the question, and for the same reasons: never a Sunday, a day before the
 * member's start date, or Christmas Day or Boxing Day. A rest day holding RDW, an Other day or a Spare
 * turn is settled by its record and not warned about. NOT the range card's or the leave sheet's set:
 * the range skips `swapDecisionDates`' days and the leave sheet asks about them.
 *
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
 * What `replacedType` to write for a day the admin has declared a SWAPPED working day.
 *
 * Normally `replacedType` carries forward whatever the write replaced. Here there is usually nothing
 * to carry — the day held no override, or held one that says nothing about the contract — and the
 * whole point is to record that the member WAS contracted. So it falls back to `'shift'`, which is
 * the type a swapped-in day would have had if anybody had recorded the swap.
 *
 * An existing chain that already names contracted work is kept rather than overwritten: it is a
 * stronger record than our reconstruction (a retired `swap` or `allocated` stays itself). Kept only
 * if it is contracted work ON A REST DAY, though, because a declared swap always is one — only a rest
 * day is asked about. An Other day or a Spare turn is not, there (owner, 10 Nov 2026: leave over one
 * is free, like RDW), so carrying `other` or `spare_shift` would leave the declared swap free.
 *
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
 * The days of an ABSENCE range where the absence would HIDE what the day holds — a record the Calendar
 * shows, replaced by one it never shows — so the range leaves them as they are (review, Nov 2026).
 *
 * The Calendar hides an absence on a base rest day unless what it replaced was contracted work — a
 * swapped-in shift, an Other day or a Spare turn (`isOverrideDisplaySuppressed`, override-utils.js:
 * being off on a day you were not due in is not an absence). The range's filter was `isWorkingDate`,
 * which reads a record's VALUE, so a rest day holding RDW, or leave that cost nothing, passed it: the
 * absence replaced a record that showed with one that never does, while the preview and the receipt
 * counted it as an absence day. Rest showed where 🏖️ or the RDW had been. The card names each such
 * day, so the manager can deal with it in Change a Shift (`projectAbsenceRange`).
 *
 * ONE KIND OF SUCH DAY IS STILL WRITTEN: work that earned a day in lieu — a worked Boxing Day. The absence there takes the day back (`lowersAllowance`), which
 * the card names and checks against the allowance (review of v26.22, `projectAbsenceRange`); what the
 * Calendar shows there is unchanged by this. Nor is a rest day already holding a hidden absence left
 * out: nothing on it shows, before or after.
 *
 * Only absences: leave on a rest day shows, and which days the leave paths treat as rest days is `swapDecisionDates`'s
 * (the range skips them; the leave sheet asks) and `restDayLeaveDates`' (the week grid warns).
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
 * Which dates of a RANGE booking are written — the range writer's filter (`recordRangeOverrides`).
 *
 * A date this module asks about is written ONLY when declared "swapped" (review A2) — and since 30 Nov 2026
 * the leave card declares none (owner: the range skips rest days), so it is never written from there. The
 * old filter was `isWorkingDate`, which reads the override's VALUE: a rest day holding an absence ('SICK')
 * is not a rest value, so it passed, and leave was written over the absence on a day meant to be left alone.
 * Every other date is `isWorkingDate`'s, as before (Sundays never) — less, for an absence, a day where
 * it would never show (`absenceHiddenDates`). Absence is never asked about. A date before the member's
 * start date is never written, for either type — the Calendar shows nothing there (whole-app check,
 * 10 Nov 2026; admin-1-11).
 *
 * @param {object} args
 * @param {string} args.type `'annual_leave'` | `'sick'`
 * @param {string[]} args.dates every date in the range
 * @param {any} args.memberObj the team-member object; without it nothing is written
 * @param {Map<string, any>} args.ovByDate the member's overrides in play, keyed by date
 * @param {string[]} [args.swappedDates] the dates declared "swapped" (the range card passes none since 30 Nov 2026)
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
