// @ts-check
// admin-al.js — Annual Leave Booking section for admin.html
// Thin wrapper over the shared createRangeBookingSection factory (admin-range-booking.js):
// it supplies the AL-specific config — the 60-day range cap, the 🏖️ preview with the
// spare-shift warning, the rest days it skips and names (owner, 30 Nov 2026), the projection of what
// the save will write (admin-al-projection.js), and the over-entitlement pre-save check that
// drives the confirm bar. It owns none of those rules; it brings them to the shared factory.
// Imports data and Firebase directly; receives admin-app.js-owned DOM handles and shared
// functions via initALSection(deps) to avoid circular imports.

import { escapeHtml, parseISODate } from './roster-data.js';
import { fmtPeriodDate } from './admin-period-dates.js';
import { getAllOverrides, buildMemberDateMap } from './admin-overrides.js';
import { createRangeBookingSection } from './admin-range-booking.js';
import { projectAlBooking, projectAlOverage, overridesAfterSave, lieuGoesWords, yearShiftWords, alsoNote, rangeSkippedDays } from './admin-al-projection.js';
import { spareShiftNote, spareDaysOf, spareWeekDaysOf } from './admin-al-spare-note.js';
import { SPARE_WEEK_MAX_DAYS } from './al-entitlement.js';
import { roleOn } from './roster-roles.js';

const esc = escapeHtml;

/**
 * What a saved booking says it recorded: `n` days for `m` — the days charged plus `held`, the days that
 * were already leave, so not new (the preview's own count, renderReady); `free` written at no cost.
 * "Recorded 5 days" over three already booked said 5 where the balance fell by 2.
 * @param {number} n @param {string} m @param {number} held @param {number} [free]
 * @param {number} [capFreed] how many of `free` are free because their Spare week's four were already
 *        booked (`projectAlBooking`) — the reason a save that charged nothing still wrote a day
 * @param {string} [shift] what the booking did to each year, when a Spare week over New Year moved a day
 *        between them (`yearShiftWords`) — said after the rest, as the preview says it
 * @param {string[]} [lieu] the days written that take a day in lieu back (`lieuLost`) — named; the caller has counted them in `n`
 */
function recordedWords(n, m, held, free = 0, capFreed = 0, shift = '', lieu = []) {
    const said = recordedCore(n, m, held, free, capFreed, lieu);
    return shift ? `${said} — ${shift}` : said;
}

/** `recordedWords` without the years. @param {number} n @param {string} m @param {number} held @param {number} free
 *  @param {number} capFreed @param {string[]} [lieu] the days written that take a day in lieu back (`lieuLost`), already counted in `n` */
function recordedCore(n, m, held, free, capFreed, lieu = []) {
    // A DAY IN LIEU TAKEN BACK IS A DAY RECORDED (whole-app review, 24 Nov 2026). Leave over a worked Boxing Day
    // costs this year nothing and next year its day in lieu, and "Recorded 0 days of Annual Leave" said no day was
    // written. Those days are counted — by the caller, in `n`, once (admin-range-booking.js) — and the receipt
    // says what they cost, in the preview's own words.
    const goes = lieu.length ? ` — ${lieuGoesWords(lieu)}` : '';
    if (lieu.length) {
        const fresh = n - held;
        return `Recorded ${fresh} ${held ? 'new ' : ''}day${fresh !== 1 ? 's' : ''} of Annual Leave for ${m}`
            + (held || free ? ` (${[held ? `${held} already booked` : '', free ? `${free} day${free > 1 ? 's' : ''} at no cost` : ''].filter(Boolean).join(', ')})` : '')
            + goes;
    }
    // Days recorded at no cost are named as the preview names them (21 Nov 2026): "Recorded 6 days"
    // over a Spare week the preview had called "4 days (+ 2 days recorded at no cost)" contradicted it.
    const noCost = free > 0 ? `${free} day${free > 1 ? 's' : ''} at no cost` : '';
    // NOTHING CHARGED IS NOT NOTHING RECORDED (review, 22 Nov 2026). The Monday of a Spare week whose
    // other four days were booked is written and costs nothing on balance, and "Recorded 0 days of
    // Annual Leave" said no day was written. It says what was written, at no cost, and — when the
    // Spare week is the whole reason — why, in the words the preview's Spare line uses.
    if (!held && n === 0 && free > 0) {
        const why = capFreed === free ? ` — this Spare week’s ${SPARE_WEEK_MAX_DAYS} days were already booked` : '';
        return `Recorded ${free} day${free > 1 ? 's' : ''} of Annual Leave for ${m} at no cost${why}`;
    }
    if (!held) return `Recorded ${n} day${n !== 1 ? 's' : ''} of Annual Leave for ${m}${noCost ? ` (+ ${noCost})` : ''}`;
    const fresh = n - held;
    // …AND THE SAME WITH DAYS ALREADY BOOKED (external review of v26.58): Monday and Tuesday of a Spare week whose
    // Wednesday to Saturday were booked are written and free on balance, and "No new days" said none was written.
    if (fresh === 0 && free > 0) {
        return `Recorded ${free} new day${free > 1 ? 's' : ''} of Annual Leave for ${m} at no cost (${held} already booked)`;
    }
    return `${fresh ? `Recorded ${fresh} new day${fresh > 1 ? 's' : ''} of Annual Leave` : 'No new days of Annual Leave'} for ${m} (${[`${held} already booked`, noCost].filter(Boolean).join(', ')})`;
}

// Module-level state for the AL over-entitlement confirmation flow.
// triggerConfirmedALSave() is called by the confirm bar in admin-app.js when
// the user accepts saving over their AL entitlement.
let _alBookingConfirmed = false;
/** @type {any} */
let _alSaveBtnRef       = null;

/**
 * Called by the AL confirm bar "Save anyway" button in admin-app.js — and the answer is for THIS press
 * only (review, Nov 2026). The click handler takes the flag at its very top, synchronously, so it has
 * been read by the time `.click()` returns; unless the press never reached the handler. A Save the page
 * has disabled since the bar went up (a period deleted below, and a rest day asks its question again)
 * ignores `.click()`, and the flag left set took the NEXT ordinary Save past the allowance check unasked.
 */
export function triggerConfirmedALSave() {
    _alBookingConfirmed = true;
    try { _alSaveBtnRef?.click(); } finally { _alBookingConfirmed = false; }
}

/**
 * Sets up all Annual Leave Booking interactivity.
 *
 * @param {object} deps
 * @param {HTMLSelectElement} deps.alMember            The AL member dropdown
 * @param {Function}          deps.syncMemberDisplay   Updates the AL read-only member label
 * @param {Function}          deps.populateMemberDropdown Fills a <select> with teamMembers
 * @param {string|null}       deps.lastMember          Last-used member name from localStorage
 * @param {Function}          deps.updateALBanner      Refreshes the AL entitlement banner
 * @param {Function}          deps.setALPickerYear     Records the year the range picker is DISPLAYING
 * @param {Function}          deps.updateALBookedBox   Refreshes the AL booked-periods box
 * @param {() => void}        deps.refreshLeaveViews   Redraws every view of the member's leave and absence —
 *   banner, both lists, both previews (admin-app.js) — once a booking is saved
 * @param {() => (string|null)} deps.getCurrentUser     Live getter for the logged-in user name (for the
 *   changedBy field) — a getter, not a value, so an in-place sign-in (Phase 9) is reflected at write time
 * @param {Function}          deps.showALConfirm       Shows the over-entitlement confirmation bar
 * @param {Function}          deps.hideALConfirm       Hides the over-entitlement confirmation bar
 * @param {Function}          deps.showInChangeAShift  Jumps the Change a Shift section to a member + date
 * @param {Function}          deps.showSuccess         Shows the scroll-independent bottom success toast
 * @param {{ state: () => string, whenReady: () => Promise<any>, held?: () => boolean }} [deps.allowance] What the page
 *   knows of the clerks' allowances (admin-override-store.js → `allowanceFiguresState`, `whenAllowanceFigures`,
 *   `allowanceFiguresHeld`). Omitted, they are taken as known — as a page that reads none behaves.
 */
export function initALSection({
    alMember,
    syncMemberDisplay,
    populateMemberDropdown, lastMember,
    updateALBanner, updateALBookedBox, refreshLeaveViews, setALPickerYear,
    getCurrentUser, showALConfirm, hideALConfirm, showInChangeAShift, showSuccess, allowance,
}) {
    // Captured at the top of each save click (before the member/dates guard) so an early
    // return never leaves _alBookingConfirmed set true, which would silently skip the
    // entitlement check on the next save attempt.
    let confirmedOverLimit = false;

    /**
     * AL over-entitlement check.
     *
     * **It is the projection the preview renders and the save writes** (`projectAlBooking`, v23.79), so
     * the check cannot count a day the save skips or miss one it writes — the rest days this card skips
     * (owner, 30 Nov 2026) included.
     *
     * …AND IT NEVER PASSES ON AN ALLOWANCE THE PAGE HAS NOT GOT (review, 30 Nov 2026): with the clerks' figures
     * unread or failed, a booking that spends a day warns that the sheet could not be checked (`figuresUnchecked`),
     * and the bar it raises is asked again when they arrive (`recheck`, admin-confirm-bar.js).
     *
     * @param {{ member: string, dates: string[], memberObj: any }} ctx
     */
    function checkEntitlement(ctx) {
        if (confirmedOverLimit) return false;
        const overage = overageFor(ctx);
        if (overage) {
            // null = AL booking path (not week editor); the last argument asks the bar to re-check on new figures.
            showALConfirm(overage.headline, overage.detail, null, [], null, undefined, () => overageFor(ctx));
            return true;
        }
        return false;
    }

    /** The over-allowance answer for a booking, on the figures the page holds now. @param {{ member: string, dates: string[], memberObj: any }} ctx */
    function overageFor({ member, dates, memberObj }) {
        const ovByDate = buildMemberDateMap(member);
        const { consuming, writes } = projectAlBooking({ member: memberObj, dates, ovByDate, skipRestDays: true });
        // Against the allowance AFTER the save (6 Nov 2026 review): leave over a worked Boxing Day
        // takes back its day in lieu, so the same booking can fit before and not after.
        return projectAlOverage({
            member: memberObj, memberName: member, overrides: getAllOverrides(), consuming,
            after: overridesAfterSave(getAllOverrides(), { memberName: member, writes }),
            // Only 'loaded' is trusted: 'stale' (a refresh failed after a figure landed) warns too, naming the last known figure.
            figuresUnchecked: !!allowance && allowance.state() !== 'loaded',
            figuresLastChecked: !!allowance?.held?.(),
        });
    }

    /**
     * The 🏖️ ready-state preview, including the CEA/CES spare-shift warning.
     *
     * **IT DESCRIBES THE SAVE, NOT THE ROSTER** (v23.79). The counts come from `projection`, the one
     * the save writes; nothing here may call a date skipped when Save will count it. The rest days it
     * skips are NAMED, not only counted (owner, 30 Nov 2026), so the reader sees which days get nothing.
     *
     * Three states, in the order a reader meets them:
     *   something still to answer → say so, and say nothing about totals that are not settled yet;
     *   everything answered       → how many days of leave this will record;
     *   days that cost nothing    → named separately, never folded into the total.
     *
     * `projection` is always given: `project` below is always supplied, and `projectAlBooking`
     * returns counts even with no member resolved.
     *
     * @param {{ member: string, dates: string[], memberObj: any, memberOvByDate: Map<string, any>|null,
     *   rangeStr: string, projection?: any, sundays?: string[], sundayNote?: string }} ctx
     */
    function renderReady({ member, dates, memberObj, memberOvByDate, rangeStr, projection, sundays = [], sundayNote = '' }) {
        // A day that is STILL Spare — not one a roster upload has since assigned (admin-al-spare-note.js).
        const spareDays = spareDaysOf(memberObj, dates, memberOvByDate);
        // …the days of a Spare week AS ROSTERED, assigned ones included — what the week's cap counts
        // (owner, 22 Nov 2026), so the note's figure is the headline's…
        const spareWeek = spareWeekDaysOf(memberObj, dates, memberOvByDate);
        // …and how many of those it CHARGES: a Spare week stops costing at four (owner, 21 Nov 2026) — on
        // BALANCE (review, 22 Nov 2026): a day charged that frees a day of the week already booked
        // (`capFreed`) costs nothing, and the note said "It still uses 1 day" under "No days".
        const capFreed = projection.capFreed ?? 0;
        // DAYS THAT ALREADY HOLD LEAVE ARE NOT NEW DAYS (review, Nov 2026). The save writes them again,
        // at the cost they already had, so "5 days" over three days already booked was booked where the
        // balance fell by 2. They are counted apart, by the projection's own `alreadyBooked`.
        const held = new Set(/** @type {string[]} */ (projection.alreadyBooked ?? []));
        // …AND THE SPARE LINE COUNTS AS THE HEADLINE DOES (external review of v26.58): a Spare turn saved on a
        // working day is a Spare day outside the rostered week, charged one and never capped, so it joins the
        // days the line counts; and a day already booked is not charged again, so the figure is the new days'.
        const spareCounted = [...new Set([...spareWeek.dates, ...spareDays])];
        const spareCharged = Math.max(0, spareCounted.filter(d => projection.consuming.includes(d) && !held.has(d)).length - capFreed);
        const c = projection.counts;
        const heldNote = held.size ? `${held.size} already booked` : '';
        const days = (/** @type {number} */ n, /** @type {string} */ tail = '') =>
            `${n}${held.size ? ' new' : ''} day${n === 1 ? '' : 's'}${tail}`;
        let label, restNote;
        if (c.unanswered > 0) {
            // Unanswered days are not counted in or out yet, so the total is deliberately withheld —
            // a figure that is about to change is worse than no figure.
            const settled = c.consuming + c.freeWritten - held.size;
            label = days(settled, ' so far');
            restNote = alsoNote([heldNote, `${c.unanswered} rest day${c.unanswered > 1 ? 's' : ''} to answer below`]);
        } else {
            // WHAT THE BALANCE MOVES BY — the projection's `charged` (21 Nov 2026). The new days charged,
            // except where a Spare week's four moved between days already booked and days booked now.
            // …by the years that RISE (`spent`, external review of v26.55): a day given back to one year does not
            // cancel a day taken from another, so "No days" over a booking that took one from 2026 was untrue.
            const charged = projection.spent ?? projection.charged ?? projection.consuming.filter(/** @param {string} d */ d => !held.has(d)).length;
            label = charged === 0 ? 'No days' : days(charged);
            const parts = heldNote ? [heldNote] : [];
            const shift = yearShiftWords(projection.byYear);
            if (shift) parts.push(shift);
            // A written day that costs nothing is an RDW day — worked, but declining overtime is not
            // leave — or a Spare day past its week's four (owner, 21 Nov 2026). It is reported because
            // it IS being recorded, just not charged.
            // …EXCEPT A WORKED BOXING DAY (6 Nov 2026 review): its leave is free, but the work it
            // replaces earned a day in lieu, which goes with it. "At no cost" was untrue of it, so it
            // is named on its own, and the over-allowance check counts the day it takes back.
            // Only a lieu day that is also free comes out of "at no cost" (7 Nov 2026 review, when a
            // Dispatcher's worked bank holiday also earned one and its leave was charged).
            const lieuDays = /** @type {string[]} */ (projection.lieuLost ?? []);
            // …and a new day charged that only moves the week's four (`capFreed`), which is free on balance.
            const free = projection.freeWritten.filter(/** @param {string} d */ d => !lieuDays.includes(d) && !held.has(d)).length + capFreed;
            if (free > 0) parts.push(`${free} day${free > 1 ? 's' : ''} recorded at no cost`);
            if (lieuDays.length) parts.push(lieuGoesWords(lieuDays));
            // Christmas Day and Boxing Day are named as themselves (v25.37): never counted, and for a
            // member due at work already shown as leave, so "rest day" would be the wrong word. A
            // worked Sunday is not skipped either: the save sets it as a rest day (whole-app check).
            // Nor is a day before the member's start date a rest day: they had not started (whole-app
            // fix, 10 Nov 2026). The range writer never writes one, so it is skipped all the same.
            // NAMED (owner, 30 Nov 2026): the card skips every rest day and asks nothing, so the preview says
            // which — "Sat 13 Jun", as the range's own chips say it, the WEEKDAY being what tells a rest day. From the
            // ONE list the receipt names too (`rangeSkippedDays`), and a rest day already holding leave apart: it stays.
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
                const names = [.../** @type {Set<string>} */ (new Set(projection.christmas.map(/** @param {string} d */ d =>
                    d.endsWith('-12-25') ? 'Christmas Day' : 'Boxing Day')))];
                parts.push(`${names.join(' and ')}, never counted`);
            }
            restNote = alsoNote(parts);
        }
        // BY THE GRADE HELD ON THE DAY, as the cap reads it (external review of v26.58): read off today's `role`, a CEA
        // that week and a Dispatcher now had the week capped at four with no line saying why.
        const isSpareRole = !!memberObj && dates.some(d => ['CEA', 'CES'].includes(String(roleOn(memberObj, parseISODate(d)))));
        // Wording, and why a Spare day costs one and a Spare week at most four: admin-al-spare-note.js's header.
        // Upright, not italic (review, 21 Nov 2026): it is information to read, and a whole italic
        // sentence on a phone is the hardest line on the card to read.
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
        // Range is validated (incl. the too-long case) in the preview; max 60 days.
        validateRange: (dates) => dates.length > 60
            ? `That's ${dates.length} days — maximum range is 60 days.`
            : null,
        renderReady,
        // A day that already held leave is written again but is not a new day (renderReady says why).
        successFeedback: (n, m, held = 0, free = 0, capFreed = 0, shift = '', lieu = []) => `✓ ${recordedWords(n, m, held, free, capFreed, shift, lieu)}`,
        successToast:    (n, m, held = 0, free = 0, capFreed = 0, shift = '', lieu = []) => recordedWords(n, m, held, free, capFreed, shift, lieu),
        getCurrentUser, showInChangeAShift, showSuccess,
        beforePreview: () => hideALConfirm?.(),
        // THE RANGE SKIPS EVERY REST DAY, AND ASKS NOTHING (owner, 30 Nov 2026: "The multi-day annual
        // leave pickers should continue to skip rest days"). The swap question it asked from v23.75 is
        // gone: nothing is written on such a day, and the preview and the receipt name each one. Leave
        // on one rest day that should count is the week grid's, behind its warning (admin-week-editor.js).
        // The SAME projection the over-entitlement check and the write use (admin-al-projection.js).
        project: ({ dates, memberObj, ovByDate }) =>
            projectAlBooking({ member: memberObj, dates, ovByDate, skipRestDays: true }),
        // …and the receipt names the days the preview named, from the same list (`rangeSkippedDays`).
        skippedDays: ({ projection, memberObj, ovByDate, sundays }) => {
            const left = rangeSkippedDays({ projection, member: memberObj, sundays, ovByDate });
            return { skipped: [...left.rest, ...left.christmas].sort(), keptLeave: left.keptLeave };
        },
        afterDateChange: () => { updateALBanner(); updateALBookedBox(); },
        // The picker crossing into another year is a change of SUBJECT, not of selection: the
        // figures above it describe a year, and the reader is now looking at a different one.
        // THE LIST TOO (v23.15): it opens on the banner's year (`pickBookedYear`'s preferred rung),
        // so re-running only the banner left the two naming different years — the figures for 2027
        // above a list still showing 2026. Found by the review; pinned by e2e.
        onViewYearChange: (/** @type {number} */ y) => { setALPickerYear(y); updateALBanner(); updateALBookedBox(); },
        // EVERY view of the member's leave and absence, the Absence card's preview included (25 Nov 2026):
        // the hand-typed list here left it drawn over the days just booked.
        afterSave: () => refreshLeaveViews(),
        onClick: () => { confirmedOverLimit = _alBookingConfirmed; _alBookingConfirmed = false; },
        // The clerks' allowances still being read: the check waits for them, bounded (admin-override-store.js).
        beforeCheck: () => allowance?.state() === 'checking' ? allowance.whenReady() : null,
        preSave: checkEntitlement,
    });
    _alSaveBtnRef = section.saveBtn;

    // Expose the preview refresher so admin-app.js can re-run it when the staff member
    // changes at the top bar — otherwise the preview keeps naming the previous person
    // and their rest-day count until the date inputs are touched again. (stale-preview fix)
    return { updateAlPreview: section.updatePreview };
}
