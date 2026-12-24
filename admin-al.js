// @ts-check
// admin-al.js — the Annual Leave booking card on admin.html: the AL configuration of the shared range-booking factory
// (admin-range-booking.js). It supplies the 60-day cap, the preview and receipt words, the projection of what the
// save writes (admin-al-projection.js) and the over-allowance check that drives the confirm bar. It owns none of
// those rules. Page handles arrive through `initALSection(deps)`, to avoid circular imports.

import { escapeHtml } from './html-utils.js';
import { parseISODate } from './date-format.js';
import { christmasDayName } from './override-utils.js';
import { fmtPeriodDate } from './admin-period-dates.js';
import { getAllOverrides, buildMemberDateMap } from './admin-overrides.js';
import { createRangeBookingSection } from './admin-range-booking.js';
import { projectAlBooking, bookingOverage, lieuGoesWords, yearShiftWords, alsoNote, rangeSkippedDays, bookingTally } from './admin-al-projection.js';
import { spareShiftNote, spareDaysOf, spareWeekDaysOf } from './admin-al-spare-note.js';
import { SPARE_WEEK_MAX_DAYS } from './al-entitlement.js';
import { roleOn } from './roster-roles.js';

const esc = escapeHtml;

/**
 * What a saved booking says it recorded: `n` days for `m`, `held` of them already leave and so not new, and `free`
 * written at no cost — the preview's own counts (`bookingTally`). Never "Recorded 5 days" where the balance fell by
 * 2.
 * @param {number} n @param {string} m @param {number} held @param {number} [free]
 * @param {number} [capFreed] how many of `free` are free because their Spare week's four were already booked
 * @param {string} [shift] what a Spare week over New Year did to each year (`yearShiftWords`)
 * @param {string[]} [lieu] the days written that take a day in lieu back (`lieuLost`): NAMED, and in `n` only if also
 *   charged
 */
function recordedWords(n, m, held, free = 0, capFreed = 0, shift = '', lieu = []) {
    const said = recordedCore(n, m, held, free, capFreed, lieu);
    return shift ? `${said} — ${shift}` : said;
}

/** `recordedWords` without the years. @param {number} n @param {string} m @param {number} held @param {number} free
 *  @param {number} capFreed @param {string[]} [lieu] */
function recordedCore(n, m, held, free, capFreed, lieu = []) {
    // A day in lieu taken back is said BESIDE the count, not in it, in the preview's words: so its "No days" is never
    // "Recorded 2 days" here, and a booking of the Boxing Day alone still says what was written.
    const goes = lieu.length ? ` — ${lieuGoesWords(lieu)}` : '';
    if (lieu.length) {
        const fresh = n - held;
        return `${fresh ? `Recorded ${fresh} ${held ? 'new ' : ''}day${fresh !== 1 ? 's' : ''} of Annual Leave` : `No ${held ? 'new ' : ''}days of Annual Leave charged`} for ${m}`
            + (held || free ? ` (${[held ? `${held} already booked` : '', free ? `${free} day${free > 1 ? 's' : ''} at no cost` : ''].filter(Boolean).join(', ')})` : '')
            + goes;
    }
    const noCost = free > 0 ? `${free} day${free > 1 ? 's' : ''} at no cost` : '';
    // NOTHING CHARGED IS NOT NOTHING RECORDED: a day a Spare week's four made free is still written, so never
    // "Recorded 0 days". It says why when the Spare week is the whole reason.
    if (!held && n === 0 && free > 0) {
        const why = capFreed === free ? ` — this Spare week’s ${SPARE_WEEK_MAX_DAYS} days were already booked` : '';
        return `Recorded ${free} day${free > 1 ? 's' : ''} of Annual Leave for ${m} at no cost${why}`;
    }
    if (!held) return `Recorded ${n} day${n !== 1 ? 's' : ''} of Annual Leave for ${m}${noCost ? ` (+ ${noCost})` : ''}`;
    const fresh = n - held;
    // The same with days already booked: never "No new days" for days written free.
    if (fresh === 0 && free > 0) {
        return `Recorded ${free} new day${free > 1 ? 's' : ''} of Annual Leave for ${m} at no cost (${held} already booked)`;
    }
    return `${fresh ? `Recorded ${fresh} new day${fresh > 1 ? 's' : ''} of Annual Leave` : 'No new days of Annual Leave'} for ${m} (${[`${held} already booked`, noCost].filter(Boolean).join(', ')})`;
}

// Set by the confirm bar's "Save anyway" for one press.
let _alBookingConfirmed = false;
/** @type {any} */
let _alSaveBtnRef       = null;

/**
 * The confirm bar's "Save anyway" — an answer for THIS press only. A Save disabled since the bar went up ignores
 * `.click()`, and a flag left set would take the NEXT Save past the allowance check unasked, hence the `finally`.
 */
export function triggerConfirmedALSave() {
    _alBookingConfirmed = true;
    try { _alSaveBtnRef?.click(); } finally { _alBookingConfirmed = false; }
}

/**
 * Sets up all Annual Leave booking interactivity.
 *
 * @param {object} deps
 * @param {HTMLSelectElement} deps.alMember
 * @param {Function} deps.syncMemberDisplay
 * @param {Function} deps.populateMemberDropdown
 * @param {string|null} deps.lastMember last-used member name from localStorage
 * @param {Function} deps.updateALBanner
 * @param {Function} deps.setALPickerYear records the year the range picker is DISPLAYING
 * @param {Function} deps.updateALBookedBox
 * @param {() => void} deps.refreshLeaveViews redraws every view of the member's leave and absence
 * @param {() => (string|null)} deps.getCurrentUser a getter, not a value, so `changedBy` is right after an in-place
 *   sign-in
 * @param {Function} deps.showALConfirm
 * @param {Function} deps.hideALConfirm
 * @param {Function} deps.showInChangeAShift points Change a Shift at a member and date
 * @param {Function} deps.showSuccess the bottom toast
 * @param {{ state: () => string, whenReady: () => Promise<any>, held?: () => boolean }} [deps.allowance] what the
 *   page knows of the clerks' allowances (admin-override-store.js); omitted, they are taken as known
 */
export function initALSection({
    alMember,
    syncMemberDisplay,
    populateMemberDropdown, lastMember,
    updateALBanner, updateALBookedBox, refreshLeaveViews, setALPickerYear,
    getCurrentUser, showALConfirm, hideALConfirm, showInChangeAShift, showSuccess, allowance,
}) {
    // Taken at the top of each click, so an early return cannot leave the flag set for the next save.
    let confirmedOverLimit = false;
    // Did THIS press wait for the clerks' figures (`beforeCheck`)?
    let waitedForFigures = false;
    /** The answer the bar last put to the manager — what "Save anyway" agreed to. @type {ReturnType<typeof bookingOverage>} */
    let asked = null;

    /**
     * The over-allowance check, on the projection the preview renders and the save writes, so it cannot count a day
     * the save skips (the rest days, owner decision) or miss one it writes.
     *
     * · It never passes on an allowance the page has not got: figures unread or failed, a booking that spends a day
     *   warns that the sheet could not be checked, and the bar is asked again when they arrive.
     * · "Save anyway" agrees to the answer it was SHOWN. A press can wait for figures still being read, and a LOWER
     *   one landing in that wait would be saved past unasked. So a press that waited asks once more, only for a REAL
     *   overage that is not the one agreed to.
     * @param {{ member: string, dates: string[], memberObj: any }} ctx
     */
    function checkEntitlement(ctx) {
        if (confirmedOverLimit) {
            if (!waitedForFigures) return false;
            const now = overageFor(ctx);
            const agreed = asked && !asked.unchecked && asked.headline === now?.headline && asked.detail === now?.detail;
            return !!now && !now.unchecked && !agreed && ask(ctx, now);
        }
        const overage = overageFor(ctx);
        return !!overage && ask(ctx, overage);
    }

    /** Put `overage` to the manager on the bar. @param {{ member: string, dates: string[], memberObj: any }} ctx
     *  @param {NonNullable<ReturnType<typeof bookingOverage>>} overage @returns {true} */
    function ask(ctx, overage) {
        asked = overage;
        // null: a range card, not the week grid. The last argument is the re-check on new figures; what it then shows
        // is what "Save anyway" agrees to.
        showALConfirm(overage.headline, overage.detail, null, [], null, undefined, () => (asked = overageFor(ctx)));
        return true;
    }

    /** The over-allowance answer for a booking, on the figures held now. @param {{ member: string, dates: string[],
     *  memberObj: any }} ctx */
    function overageFor({ member, dates, memberObj }) {
        const projection = projectAlBooking({ member: memberObj, dates, ovByDate: buildMemberDateMap(member), skipRestDays: true });
        return bookingOverage({
            member: memberObj, memberName: member, overrides: getAllOverrides(), projection,
            // Only 'loaded' is trusted: 'stale' warns too, naming the last known figure.
            figuresUnchecked: !!allowance && allowance.state() !== 'loaded',
            figuresLastChecked: !!allowance?.held?.(),
        });
    }

    /**
     * The 🏖️ ready-state preview. IT DESCRIBES THE SAVE, NOT THE ROSTER: every count comes from `projection`, the
     * one the save writes. Days that cost nothing are named apart from the total, and the rest days skipped are
     * NAMED, not only counted (owner decision). `projection` is always given, with counts even when no member is
     * resolved.
     * @param {{ member: string, dates: string[], memberObj: any, memberOvByDate: Map<string, any>|null,
     *   rangeStr: string, projection?: any, sundays?: string[], sundayNote?: string }} ctx
     */
    function renderReady({ member, dates, memberObj, memberOvByDate, rangeStr, projection, sundays = [], sundayNote = '' }) {
        // Still Spare, not since assigned by a roster upload (admin-al-spare-note.js).
        const spareDays = spareDaysOf(memberObj, dates, memberOvByDate);
        // The Spare week AS ROSTERED, which is what the cap counts (owner decision).
        const spareWeek = spareWeekDaysOf(memberObj, dates, memberOvByDate);
        // How many of those it charges, on balance. Every figure is the ONE tally the receipt also says.
        const tally = bookingTally(projection);
        const capFreed = tally.capFreed;
        const held = new Set(tally.held);
        // A Spare turn saved on a working day is outside the rostered week and never capped, but still a day the
        // Spare line counts; a day already booked is not charged again.
        const spareCounted = [...new Set([...spareWeek.dates, ...spareDays])];
        const spareCharged = Math.max(0, spareCounted.filter(d => projection.consuming.includes(d) && !held.has(d)).length - capFreed);
        const c = projection.counts;
        const heldNote = held.size ? `${held.size} already booked` : '';
        const days = (/** @type {number} */ n) => `${n}${held.size ? ' new' : ''} day${n === 1 ? '' : 's'}`;
        // By the years that RISE: a day given back to one year does not cancel a day taken from another.
        const charged = tally.charged ?? 0;
        const label = charged === 0 ? 'No days' : days(charged);
        const parts = heldNote ? [heldNote] : [];
        const shift = yearShiftWords(projection.byYear);
        if (shift) parts.push(shift);
        // Written but not charged: RDW, or a Spare day past its week's four (owner decision). A worked Boxing Day is
        // named on its own, because the work the leave replaces earned a day in lieu, which goes with it.
        const lieuDays = /** @type {string[]} */ (projection.lieuLost ?? []);
        const free = tally.free;
        if (free > 0) parts.push(`${free} day${free > 1 ? 's' : ''} recorded at no cost`);
        if (lieuDays.length) parts.push(lieuGoesWords(lieuDays));
        // Each kind of skipped day is named as what it is, from the ONE list the receipt uses: Christmas Day and
        // Boxing Day by name, a day before the start date apart, a rest day already holding leave as staying. A
        // worked Sunday is not skipped: the save sets it as rest. Rest days are NAMED with their weekday (owner
        // decision), which is what tells a rest day.
        const left = rangeSkippedDays({ projection, member: memberObj, sundays, ovByDate: memberOvByDate });
        const beforeStart = left.beforeStart.length;
        const named = (/** @type {string[]} */ ds) => ds.map(d => `<span class="keep-whole">${esc(fmtPeriodDate(d))}</span>`).join(', ');
        const bare = left.rest.filter(d => !left.keptLeave.includes(d));
        const kept = left.rest.filter(d => left.keptLeave.includes(d));
        if (bare.length > 0)   parts.push(`${bare.length} rest day${bare.length > 1 ? 's' : ''} not counted, nothing recorded: ${named(bare)}`);
        if (kept.length > 0)   parts.push(`${kept.length} rest day${kept.length > 1 ? 's' : ''} not counted, the leave already recorded there stays: ${named(kept)}`);
        if (beforeStart > 0)   parts.push(`${beforeStart} day${beforeStart > 1 ? 's' : ''} skipped before the start date`);
        if (sundayNote)        parts.push(sundayNote);
        if (c.christmas > 0) {
            const names = [.../** @type {Set<string>} */ (new Set(projection.christmas.map(christmasDayName)))];
            parts.push(`${names.join(' and ')}, never counted`);
        }
        const restNote = alsoNote(parts);
        // By the grade held ON THE DAY, as the cap reads it: today's `role` would leave the week capped with no line
        // saying why.
        const isSpareRole = !!memberObj && dates.some(d => ['CEA', 'CES'].includes(String(roleOn(memberObj, parseISODate(d)))));
        // Wording: admin-al-spare-note.js's header. Upright, not italic: a long italic sentence is hard to read on a
        // phone.
        const noteText  = isSpareRole
            ? spareShiftNote(spareDays.length, dates.length, spareCharged,
                { days: spareCounted.length, weeks: spareWeek.weeks, held: spareCounted.filter(d => held.has(d)).length }) : '';
        const spareNote = noteText ? `<br>${esc(noteText)}` : '';
        return `🏖️ <strong>${label}</strong> of Annual Leave for <span class="keep-whole">${esc(member)}</span>: ${rangeStr}${restNote}${spareNote}`;
    }

    const section = createRangeBookingSection({
        prefix: 'al',
        memberSelect: alMember,
        syncMemberDisplay,
        populateMemberDropdown, lastMember,
        previewClass: 'al-preview',
        overrideType: 'annual_leave', overrideValue: 'AL',
        savingLabel: 'Record annual leave',
        logLabel: 'AL',
        validateRange: (dates) => dates.length > 60
            ? `That’s ${dates.length} days — maximum range is 60 days.`
            : null,
        renderReady,
        successFeedback: (n, m, held = 0, free = 0, capFreed = 0, shift = '', lieu = []) => `✓ ${recordedWords(n, m, held, free, capFreed, shift, lieu)}`,
        successToast:    (n, m, held = 0, free = 0, capFreed = 0, shift = '', lieu = []) => recordedWords(n, m, held, free, capFreed, shift, lieu),
        getCurrentUser, showInChangeAShift, showSuccess,
        beforePreview: () => hideALConfirm?.(),
        // THE RANGE SKIPS EVERY REST DAY, AND ASKS NOTHING (owner decision): nothing is written there, and the
        // preview and receipt name each one. Leave on a rest day that should count is the week grid's, behind its
        // warning.
        project: ({ dates, memberObj, ovByDate }) =>
            projectAlBooking({ member: memberObj, dates, ovByDate, skipRestDays: true }),
        skippedDays: ({ projection, memberObj, ovByDate, sundays }) => {
            const left = rangeSkippedDays({ projection, member: memberObj, sundays, ovByDate });
            return { skipped: [...left.rest, ...left.christmas].sort(), keptLeave: left.keptLeave };
        },
        afterDateChange: () => { updateALBanner(); updateALBookedBox(); },
        // A new year on the picker changes what the figures describe. The list too, or 2027's figures sit above
        // 2026's list.
        onViewYearChange: (/** @type {number} */ y) => { setALPickerYear(y); updateALBanner(); updateALBookedBox(); },
        // EVERY view, the Absence card's preview included: a list typed here would leave one drawn over the days
        // booked.
        afterSave: () => refreshLeaveViews(),
        onClick: () => { confirmedOverLimit = _alBookingConfirmed; _alBookingConfirmed = false; waitedForFigures = false; },
        // Wait, bounded, for the clerks' allowances; a "Save anyway" that waited is asked again (`checkEntitlement`).
        beforeCheck: () => {
            if (allowance?.state() !== 'checking') return null;
            waitedForFigures = true;
            return allowance.whenReady();
        },
        preSave: checkEntitlement,
    });
    _alSaveBtnRef = section.saveBtn;

    // Re-run when the member changes at the top bar, or the preview keeps naming the previous person.
    return { updateAlPreview: section.updatePreview };
}
