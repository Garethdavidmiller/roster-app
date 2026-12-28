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
// al-swapped-days.js), except on Christmas Day or Boxing Day, whose work an absence always takes away; the preview and the
// receipt name it by date, to deal with in Change a Shift, and a range with nothing else in it cannot be saved.
//
// Writes go through admin-overrides.js; admin-app.js's handles arrive through initSickSection(deps), avoiding a
// cycle.
//
// NO PER-YEAR FIGURE is shown here, so the picker's `onViewYearChange` is deliberately not wired.

import { escapeHtml } from './html-utils.js';
import { parseISODate } from './date-format.js';
import { isBeforeMemberStart, christmasDayName } from './override-utils.js';
import { isChristmasClosureDate, isChristmasLeaveDay } from './christmas-leave.js';
import { createRangeBookingSection } from './admin-range-booking.js';
import { getAllOverrides } from './admin-overrides.js';
import { projectAbsenceRange, figuresTrust, lieuGoesWords, alsoNote, replacedWords } from './admin-al-projection.js';
import { formatDisplay, namedDays, keepWholeHtml } from './admin-period-dates.js';
import { TYPES } from './admin-shift-types.js';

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
 * @param {Function} deps.updateSickBookedBox
 * @param {() => void} deps.refreshLeaveViews Redraws every view of the member's leave and absence
 * @param {(written: string[]) => void} [deps.showBooked] Lets go of a year chosen in the recorded list that would hide them
 * @param {() => (string|null)} deps.getCurrentUser For changedBy. A getter, so an in-place sign-in is seen
 * @param {() => 'their'|'your'} [deps.whose] Whose days they are to the reader
 * @param {Function} deps.showInChangeAShift
 * @param {Function} deps.showSuccess
 * @param {(line: string, landed: import('./admin-undo.js').Landed|undefined, said: string) => void} [deps.offerUndo]
 * @param {(q: any) => void} [deps.showALConfirm] The over-allowance bar (admin-range-booking.js, `cfg.showALConfirm`)
 * @param {Function} [deps.hideALConfirm]
 * @param {{ state: () => string, whenReady: () => Promise<any>, held?: () => boolean }} [deps.allowance] What the
 *   page knows of the clerks' allowances (admin-al.js). Omitted, they are taken as known.
 */
export function initSickSection({
    sickMember,
    syncSickMemberDisplay, populateMemberDropdown, whose,
    updateSickBookedBox, refreshLeaveViews, showBooked, getCurrentUser, showInChangeAShift, showSuccess, offerUndo,
    showALConfirm, hideALConfirm, allowance,
}) {
    const section = createRangeBookingSection({
        prefix: 'sick',
        memberSelect: sickMember,
        syncMemberDisplay: syncSickMemberDisplay,
        populateMemberDropdown, whose,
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
        // one working day is left alone records nothing, and Save is off. And the allowance they leave the member, by
        // the one rule (header).
        project: ({ member, dates, memberObj, ovByDate }) => {
            return projectAbsenceRange({ member: memberObj, memberName: member, overrides: getAllOverrides(), ovByDate, dates, ...figuresTrust(allowance) });
        },
        renderReady: ({ member, dates, memberObj, memberOvByDate, rangeStr, whose: their = 'their', projection: absence, sundays = [], sundayNotes = [] }) => {
            // The count and the days left alone are read from the writer's own rule, never recounted here.
            const written  = absence.writing.length;
            const label    = written === 1 ? '1 absence day' : `${written} absence days`;
            // EVERY DAY LEFT ALONE IS NAMED FOR WHAT IT IS: a Sunday with a shift is set as a rest day, or still shows it;
            // Christmas Day and Boxing Day are themselves, as the Calendar may show them as leave; a day before the
            // start date is not a rest day; a rest day holding RDW or leave is named by date.
            const kept     = /** @type {string[]} */ (absence.leftAlone);
            const left     = dates.filter(d => !absence.writing.includes(d) && !sundays.includes(d) && !kept.includes(d));
            const xmas     = left.filter(d => isChristmasClosureDate(d));
            const early    = left.filter(d => !xmas.includes(d) && isBeforeMemberStart(memberObj, parseISODate(d))).length;
            const rest     = left.length - xmas.length - early;
            const days     = [...new Set(xmas.map(christmasDayName))];
            const replaced = replacedWords({ writing: absence.writing, ovByDate: memberOvByDate, type: 'sick' });
            // An absence over work on Christmas Day or Boxing Day puts the day back; it never shows as Absent (owner).
            const back     = absence.writing.filter((/** @type {string} */ d) => christmasDayName(d))
                .map((/** @type {string} */ d) => `${christmasDayName(d)} goes back to ${isChristmasLeaveDay(memberObj, parseISODate(d)) ? 'Annual Leave' : 'a rest day'}`);
            const parts    = [...replaced.map(w => keepWholeHtml(w)), ...back, ...(rest > 0 ? [`${rest} rest day${rest > 1 ? 's' : ''} skipped`] : []),
                ...(early > 0 ? [`${early} day${early > 1 ? 's' : ''} skipped before ${their} start date`] : []),
                ...sundayNotes, ...(days.length ? [`${days.join(' and ')} skipped`] : []),
                ...restDayHeldWords(kept, memberOvByDate),
                ...(absence.lieuLost.length ? [lieuGoesWords(absence.lieuLost, 'absent')] : [])];
            const restNote = alsoNote(parts);
            return `🪑 <strong>${label}</strong> for <span class="keep-whole">${esc(member)}</span>: ${rangeStr}${restNote}`;
        },
        // …and the receipt names each again, with what to do about it.
        leftAloneLines: (projection, ovByDate) => (projection?.leftAlone ?? []).map((/** @type {string} */ d) => leftAloneLine(d, ovByDate?.get(d))),
        successFeedback: (n, m) => `✓ Recorded ${n} absence day${n > 1 ? 's' : ''} for ${m}`,
        successToast:    (n, m) => `Recorded ${n} absence day${n > 1 ? 's' : ''} for ${m}`,
        getCurrentUser, showInChangeAShift, showSuccess, offerUndo,
        // A changed range makes a showing bar stale: "Save anyway" would record the new range unchecked.
        beforePreview: () => hideALConfirm?.(),
        afterDateChange: () => { updateSickBookedBox(); },
        // An absence can overwrite AL days, so every view of leave is redrawn.
        afterSave: (written) => { showBooked?.(written); refreshLeaveViews(); },
        allowance, showALConfirm,
        overageFor: ({ projection }) => projection.overage,
    });

    // For admin-app.js to refresh the preview when the staff member changes at the top bar.
    return { updateSickPreview: section.updatePreview };
}
