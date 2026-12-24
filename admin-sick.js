// @ts-check
// admin-sick.js — the Absence card of admin.html: a thin wrapper over createRangeBookingSection
// (admin-range-booking.js). It supplies the 1-year range cap (maternity and long-term absence) and the 🪑 preview.
// Absence is not capped, so nothing here counts absence days.
//
// AN ABSENCE CAN LOWER THE LEAVE ALLOWANCE. Over a day whose WORK earned a day in lieu (a worked Boxing Day) it takes
// that day back, as leave over it does. The preview names those days, and the over-allowance bar goes up when the
// fall leaves the member over. Only a FALLING allowance raises it; the rule is `projectAbsenceRange`
// (admin-al-projection.js), never a copy here.
//
// IT LEAVES A REST DAY'S RDW OR FREE LEAVE AS IT IS. The Calendar shows an absence on a rest day only where it
// replaced contracted work, so one written over Rest Day Working, or over leave that cost nothing, would hide a
// record that showed and be counted as an absence day. Such a day is not written (`absenceHiddenDates`,
// al-swapped-days.js) unless that work earned a day in lieu; the preview and the receipt name it by date, to deal
// with in Change a Shift, and a range with nothing else in it cannot be saved.
//
// Writes go through admin-overrides.js; admin-app.js's handles arrive through initSickSection(deps), avoiding a
// cycle.
//
// NO PER-YEAR FIGURE is shown here, so the picker's `onViewYearChange` is deliberately not wired.

import { escapeHtml } from './html-utils.js';
import { parseISODate } from './date-format.js';
import { isBeforeMemberStart, christmasDayName } from './override-utils.js';
import { isChristmasClosureDate } from './christmas-leave.js';
import { createRangeBookingSection } from './admin-range-booking.js';
import { getAllOverrides, buildMemberDateMap } from './admin-overrides.js';
import { projectAbsenceRange, lieuGoesWords, alsoNote } from './admin-al-projection.js';
import { formatDisplay, namedDays } from './admin-period-dates.js';
import { TYPES } from './admin-shift-types.js';
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

const esc = escapeHtml;

/** What a rest day the range leaves as it is holds, in the app's words, and the pill that removes it. Leave and Rest
 *  Day Working are the two kinds `projectAbsenceRange` names. @param {any} ov */
const heldOn = (ov) => (ov?.type === 'annual_leave' ? { what: 'leave', pill: TYPES.annual_leave.pill }
    : { what: TYPES[ov?.type]?.label ?? 'a change', pill: TYPES[ov?.type]?.pill ?? '' });

/**
 * The preview's words for the rest days an absence range leaves alone (header): one phrase per kind of record, the
 * days named.
 * @param {string[]} dates @param {Map<string, any>|null|undefined} ovByDate @returns {string[]}
 */
function restDayHeldWords(dates, ovByDate) {
    /** @type {Map<string, string[]>} */ const byWhat = new Map();
    for (const d of dates) { const { what } = heldOn(ovByDate?.get(d)); byWhat.set(what, [...(byWhat.get(what) ?? []), d]); }
    return [...byWhat].map(([what, ds]) => ds.length === 1
        ? `${namedDays(ds)} left as it is: ${what} on a rest day, where an absence would not show`
        : `${namedDays(ds)} left as they are: ${what} on rest days, where an absence would not show`);
}

/** The receipt's line for one of those days, in the week grid's receipt form (admin-save-receipt.js).
 *  @param {string} date @param {any} ov */
function leftAloneLine(date, ov) {
    const { what, pill } = heldOn(ov);
    return `${formatDisplay(date)} — rest day; the ${what} recorded here was left as it is, as an absence on a rest day `
        + `does not show on the Calendar${pill ? ` (to remove it, select ${pill} on the day in Change a Shift)` : ''}`;
}

/**
 * Sets up the Absence card.
 *
 * @param {object} deps
 * @param {HTMLSelectElement} deps.sickMember
 * @param {Function} deps.syncSickMemberDisplay
 * @param {Function} deps.populateMemberDropdown
 * @param {string|null} deps.lastMember Last-used member name from localStorage
 * @param {Function} deps.updateSickBookedBox
 * @param {() => void} deps.refreshLeaveViews Redraws every view of the member's leave and absence, once an absence is
 *   saved
 * @param {() => (string|null)} deps.getCurrentUser For changedBy. A getter, so an in-place sign-in is seen at write
 *   time
 * @param {Function} deps.showInChangeAShift
 * @param {Function} deps.showSuccess
 * @param {Function} [deps.showALConfirm] The over-allowance bar; its fifth argument is what "Save anyway" runs, its
 *   sixth the check run again on new figures
 * @param {Function} [deps.hideALConfirm]
 * @param {{ state: () => string, whenReady: () => Promise<any>, held?: () => boolean }} [deps.allowance] What the
 *   page knows of the clerks' allowances (admin-al.js). Omitted, they are taken as known.
 */
export function initSickSection({
    sickMember,
    syncSickMemberDisplay, populateMemberDropdown, lastMember,
    updateSickBookedBox, refreshLeaveViews, getCurrentUser, showInChangeAShift, showSuccess,
    showALConfirm, hideALConfirm, allowance,
}) {
    // "Save anyway" sets the flag and clicks Save again; the click takes it into `confirmed` FIRST and clears it, so
    // an early return never carries a confirmation into the next save. The press clears it too, for a Save disabled
    // since the bar went up, which a click never reaches.
    let confirmNext = false, confirmed = false;

    /** The allowance this range leaves the member, by the one rule (header).
     *  @param {string} member @param {TeamMember|null|undefined} memberObj @param {string[]} dates
     *  @param {Map<string, any>|null} [ovByDate] */
    const allowanceAfter = (member, memberObj, dates, ovByDate = buildMemberDateMap(member)) =>
        projectAbsenceRange({ member: memberObj, memberName: member, overrides: getAllOverrides(), ovByDate, dates,
            // Only 'loaded' is trusted: otherwise a day in lieu taken back is warned about.
            figuresUnchecked: !!allowance && allowance.state() !== 'loaded', figuresLastChecked: !!allowance?.held?.() });

    const section = createRangeBookingSection({
        prefix: 'sick',
        memberSelect: sickMember,
        syncMemberDisplay: syncSickMemberDisplay,
        populateMemberDropdown, lastMember,
        previewClass: 'al-preview sick-preview',
        overrideType: 'sick', overrideValue: 'SICK',
        savingLabel: 'Record absence',
        logLabel: 'Sick',
        // For maternity and long-term absence.
        validateRange: (dates) => {
            const from  = parseISODate(dates[0]);
            const maxTo = new Date(from);
            maxTo.setFullYear(maxTo.getFullYear() + 1);
            const to    = parseISODate(dates[dates.length - 1]);
            return to > maxTo ? 'Maximum range is 1 year.' : null;
        },
        // The writer's own dates (`rangeWriteDates`), so Save is live only when a day will be written: a range whose
        // one working day is left alone records nothing, and Save is off.
        project: ({ member, dates, memberObj, ovByDate }) => {
            const absence = allowanceAfter(member, memberObj, dates, ovByDate);
            return { ...absence, counts: { writing: absence.writing.length } };
        },
        renderReady: ({ member, dates, memberObj, memberOvByDate, rangeStr, workDays, restCount, projection, sundays = [], sundayNote = '' }) => {
            // The count and the days left alone are read from the writer's own rule, never recounted here.
            const absence  = projection ?? (memberObj && memberOvByDate ? allowanceAfter(member, memberObj, dates, memberOvByDate) : null);
            const written  = absence ? absence.writing.length : workDays;
            const label    = written === 1 ? '1 absence day' : `${written} absence days`;
            // EVERY DAY LEFT ALONE IS NAMED FOR WHAT IT IS: a worked Sunday is set as a rest day, not skipped;
            // Christmas Day and Boxing Day are themselves, as the Calendar may show them as leave; a day before the
            // start date is not a rest day; a rest day holding RDW or leave is named by date.
            const kept     = /** @type {string[]} */ (absence?.leftAlone ?? []);
            const left     = absence ? dates.filter(d => !absence.writing.includes(d) && !sundays.includes(d) && !kept.includes(d)) : [];
            const xmas     = left.filter(d => isChristmasClosureDate(d));
            const early    = left.filter(d => !xmas.includes(d) && isBeforeMemberStart(memberObj, parseISODate(d))).length;
            const rest     = absence ? left.length - xmas.length - early : restCount - sundays.length;
            const days     = [...new Set(xmas.map(christmasDayName))];
            const parts    = [...(rest > 0 ? [`${rest} rest day${rest > 1 ? 's' : ''} skipped`] : []),
                ...(early > 0 ? [`${early} day${early > 1 ? 's' : ''} skipped before the start date`] : []),
                ...(sundayNote ? [sundayNote] : []), ...(days.length ? [`${days.join(' and ')} skipped`] : []),
                ...restDayHeldWords(kept, memberOvByDate),
                ...(absence?.lieuLost.length ? [lieuGoesWords(absence.lieuLost, 'absent')] : [])];
            const restNote = alsoNote(parts);
            return `🪑 <strong>${label}</strong> for <span class="keep-whole">${esc(member)}</span>: ${rangeStr}${restNote}`;
        },
        // …and the receipt names each again, with what to do about it.
        leftAloneLines: (projection, ovByDate) => (projection?.leftAlone ?? []).map((/** @type {string} */ d) => leftAloneLine(d, ovByDate?.get(d))),
        successFeedback: (n, m) => `✓ Recorded ${n} absence day${n > 1 ? 's' : ''} for ${m}`,
        successToast:    (n, m) => `Recorded ${n} absence day${n > 1 ? 's' : ''} for ${m}`,
        getCurrentUser, showInChangeAShift, showSuccess,
        // A changed range makes a showing bar stale: "Save anyway" would record the new range unchecked.
        beforePreview: () => hideALConfirm?.(),
        afterDateChange: () => { updateSickBookedBox(); },
        // An absence can overwrite AL days, so every view of leave is redrawn.
        afterSave: () => refreshLeaveViews(),
        onClick: () => { confirmed = confirmNext; confirmNext = false; },
        // The clerks' allowances still being read: the check waits for them, bounded.
        beforeCheck: () => allowance?.state() === 'checking' ? allowance.whenReady() : null,
        preSave: ({ member, dates, memberObj }) => {
            const { overage } = confirmed || !showALConfirm ? { overage: null } : allowanceAfter(member, memberObj, dates);
            // The last argument asks the same question again when the clerks' figures arrive (admin-confirm-bar.js).
            if (overage) showALConfirm?.(overage.headline, overage.detail, null, [], () => {
                confirmNext = true;
                try { section.saveBtn.click(); } finally { confirmNext = false; }
            }, () => allowanceAfter(member, memberObj, dates).overage);
            return !!overage;
        },
    });

    // For admin-app.js to refresh the preview when the staff member changes at the top bar.
    return { updateSickPreview: section.updatePreview };
}
