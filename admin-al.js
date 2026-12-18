// @ts-check
// admin-al.js — Annual Leave Booking section for admin.html
// Thin wrapper over the shared createRangeBookingSection factory (admin-range-booking.js):
// it supplies the AL-specific config — the 60-day range cap, the 🏖️ preview with the
// spare-shift warning, the rest days it skips and names (owner, 30 Nov 2026), the projection of what
// the save will write (admin-al-projection.js), and the over-entitlement pre-save check that
// drives the confirm bar. It owns none of those rules; it brings them to the shared factory.
// Imports data and Firebase directly; receives admin-app.js-owned DOM handles and shared
// functions via initALSection(deps) to avoid circular imports.

import { escapeHtml } from './html-utils.js';
import { parseISODate } from './date-format.js';
import { fmtPeriodDate } from './admin-period-dates.js';
import { getAllOverrides, buildMemberDateMap } from './admin-overrides.js';
import { createRangeBookingSection } from './admin-range-booking.js';
import { projectAlBooking, projectAlOverage, overridesAfterSave, lieuGoesWords, yearShiftWords, alsoNote, rangeSkippedDays, bookingTally } from './admin-al-projection.js';
import { spareShiftNote, spareDaysOf, spareWeekDaysOf } from './admin-al-spare-note.js';
import { SPARE_WEEK_MAX_DAYS } from './al-entitlement.js';
import { roleOn } from './roster-roles.js';

const esc = escapeHtml;

/**
 * What a saved booking says it recorded: `n` days for `m` — the days charged plus `held`, the days that were
 * already leave, so not new (`bookingTally`, the preview's own count); `free` written at no cost. Never
 * "Recorded 5 days" over three already booked, where the balance fell by 2.
 * @param {number} n @param {string} m @param {number} held @param {number} [free]
 * @param {number} [capFreed] how many of `free` are free because their Spare week's four were already
 *        booked (`projectAlBooking`) — the reason a save that charged nothing still wrote a day
 * @param {string} [shift] what the booking did to each year, when a Spare week over New Year moved a day
 *        between them (`yearShiftWords`) — said after the rest, as the preview says it
 * @param {string[]} [lieu] the days written that take a day in lieu back (`lieuLost`) — NAMED, and not in `n` unless
 *        the booking also charged them, as the preview names them
 */
function recordedWords(n, m, held, free = 0, capFreed = 0, shift = '', lieu = []) {
    const said = recordedCore(n, m, held, free, capFreed, lieu);
    return shift ? `${said} — ${shift}` : said;
}

/** `recordedWords` without the years. @param {number} n @param {string} m @param {number} held @param {number} free
 *  @param {number} capFreed @param {string[]} [lieu] the days written that take a day in lieu back (`lieuLost`) */
function recordedCore(n, m, held, free, capFreed, lieu = []) {
    // A DAY IN LIEU TAKEN BACK IS SAID BESIDE THE COUNT, NOT IN IT. Leave over a worked Boxing Day costs this year
    // nothing and next year its day in lieu: the count is the preview's (`bookingTally`), and the receipt names the
    // day and what it costs in the preview's own words — so "No days" there is never "Recorded 2 days" here, and a
    // booking of the Boxing Day alone still says what was written.
    const goes = lieu.length ? ` — ${lieuGoesWords(lieu)}` : '';
    if (lieu.length) {
        const fresh = n - held;
        return `${fresh ? `Recorded ${fresh} ${held ? 'new ' : ''}day${fresh !== 1 ? 's' : ''} of Annual Leave` : `No ${held ? 'new ' : ''}days of Annual Leave charged`} for ${m}`
            + (held || free ? ` (${[held ? `${held} already booked` : '', free ? `${free} day${free > 1 ? 's' : ''} at no cost` : ''].filter(Boolean).join(', ')})` : '')
            + goes;
    }
    // Days recorded at no cost are named as the preview names them: "Recorded 6 days"
    // over a Spare week the preview had called "4 days (+ 2 days recorded at no cost)" contradicted it.
    const noCost = free > 0 ? `${free} day${free > 1 ? 's' : ''} at no cost` : '';
    // NOTHING CHARGED IS NOT NOTHING RECORDED. The Monday of a Spare week whose other four days were booked
    // is written and costs nothing on balance, and "Recorded 0 days" would say no day was written. It says
    // what was written, at no cost, and — when the Spare week is the whole reason — why, in the words the
    // preview's Spare line uses.
    if (!held && n === 0 && free > 0) {
        const why = capFreed === free ? ` — this Spare week’s ${SPARE_WEEK_MAX_DAYS} days were already booked` : '';
        return `Recorded ${free} day${free > 1 ? 's' : ''} of Annual Leave for ${m} at no cost${why}`;
    }
    if (!held) return `Recorded ${n} day${n !== 1 ? 's' : ''} of Annual Leave for ${m}${noCost ? ` (+ ${noCost})` : ''}`;
    const fresh = n - held;
    // …AND THE SAME WITH DAYS ALREADY BOOKED: Monday and Tuesday of a Spare week whose Wednesday to Saturday
    // were booked are written and free on balance, never "No new days".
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
 * Called by the AL confirm bar "Save anyway" button in admin-app.js — and the answer is for THIS press only.
 * The click handler takes the flag at its very top, synchronously, so it has been read by the time `.click()`
 * returns — unless the press never reached the handler: a Save the page has disabled since the bar went up
 * ignores `.click()`, and a flag left set would take the NEXT ordinary Save past the allowance check unasked.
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
    // Did THIS press wait for the clerks' figures (`beforeCheck`)? Set per click, with the latch above.
    let waitedForFigures = false;
    /** The answer the bar last put to the manager — what "Save anyway" agreed to. @type {ReturnType<typeof projectAlOverage>} */
    let asked = null;

    /**
     * AL over-entitlement check.
     *
     * **It is the projection the preview renders and the save writes** (`projectAlBooking`), so the check
     * cannot count a day the save skips or miss one it writes — the rest days this card skips (owner, 30 Nov
     * 2026) included.
     *
     * …AND IT NEVER PASSES ON AN ALLOWANCE THE PAGE HAS NOT GOT: with the clerks' figures unread or failed, a
     * booking that spends a day warns that the sheet could not be checked (`figuresUnchecked`), and the bar
     * it raises is asked again when they arrive (`recheck`, admin-confirm-bar.js).
     *
     * …AND "SAVE ANYWAY" AGREES TO THE ANSWER IT WAS SHOWN, NOT TO WHATEVER ARRIVES AFTER IT (admin audit, 16 Dec
     * 2026, B3). Pressed while the figures are still being read, the save waits for them (`beforeCheck`) — and the
     * bar's own re-check only redraws a bar still up, so a LOWER stored figure landing in that wait was saved
     * past unasked. So a press that waited asks again, once, when the figures it waited for give a REAL overage
     * that is not the one the manager agreed to. A "couldn't be checked" answer after the wait (the read failed)
     * is what they agreed to, and is not asked twice.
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
     *  @param {NonNullable<ReturnType<typeof projectAlOverage>>} overage @returns {true} */
    function ask(ctx, overage) {
        asked = overage;
        // null = AL booking path (not week editor); the last argument asks the bar to re-check on new figures,
        // and what it then shows is what "Save anyway" agrees to.
        showALConfirm(overage.headline, overage.detail, null, [], null, undefined, () => (asked = overageFor(ctx)));
        return true;
    }

    /** The over-allowance answer for a booking, on the figures the page holds now. @param {{ member: string, dates: string[], memberObj: any }} ctx */
    function overageFor({ member, dates, memberObj }) {
        const ovByDate = buildMemberDateMap(member);
        const { consuming, writes } = projectAlBooking({ member: memberObj, dates, ovByDate, skipRestDays: true });
        // Against the allowance AFTER the save: leave over a worked Boxing Day takes back its day in lieu, so
        // the same booking can fit before and not after.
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
     * **IT DESCRIBES THE SAVE, NOT THE ROSTER**. The counts come from `projection`, the one
     * the save writes; nothing here may call a date skipped when Save will count it. The rest days it
     * skips are NAMED, not only counted (owner, 30 Nov 2026), so the reader sees which days get nothing.
     *
     * Two parts, in the order a reader meets them:
     *   how many days of leave this will record;
     *   days that cost nothing → named separately, never folded into the total.
     * Nothing is ever left to answer: the card projects with `skipRestDays` (`project` below), so a rest day
     * is skipped and named rather than asked (owner, 30 Nov 2026).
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
        // BALANCE: a day charged that frees a day of the week already booked (`capFreed`) costs nothing.
        // DAYS THAT ALREADY HOLD LEAVE ARE NOT NEW DAYS: the save writes them again at the cost they already
        // had. Every figure here is the ONE tally the receipt says too (`bookingTally`), so the two cannot
        // give two counts.
        const tally = bookingTally(projection);
        const capFreed = tally.capFreed;
        const held = new Set(tally.held);
        // …AND THE SPARE LINE COUNTS AS THE HEADLINE DOES: a Spare turn saved on a working day is a Spare day
        // outside the rostered week, charged one and never capped, so it joins the days the line counts; and
        // a day already booked is not charged again, so the figure is the new days'.
        const spareCounted = [...new Set([...spareWeek.dates, ...spareDays])];
        const spareCharged = Math.max(0, spareCounted.filter(d => projection.consuming.includes(d) && !held.has(d)).length - capFreed);
        const c = projection.counts;
        const heldNote = held.size ? `${held.size} already booked` : '';
        const days = (/** @type {number} */ n) => `${n}${held.size ? ' new' : ''} day${n === 1 ? '' : 's'}`;
        // WHAT THE BALANCE MOVES BY — the projection's `charged`: the new days charged, except where a
        // Spare week's four moved between days already booked and days booked now. …by the years that
        // RISE (`spent`): a day given back to one year does not cancel a day taken from another.
        const charged = tally.charged ?? 0;
        const label = charged === 0 ? 'No days' : days(charged);
        const parts = heldNote ? [heldNote] : [];
        const shift = yearShiftWords(projection.byYear);
        if (shift) parts.push(shift);
        // A written day that costs nothing is an RDW day — worked, but declining overtime is not leave —
        // or a Spare day past its week's four (owner, 21 Nov 2026). It is reported because it IS being
        // recorded, just not charged.
        // …EXCEPT A WORKED BOXING DAY: its leave is free, but the work it replaces earned a day in lieu,
        // which goes with it, so it is named on its own and the over-allowance check counts the day it
        // takes back. Only a lieu day that is also free comes out of "at no cost" (a Dispatcher's worked
        // bank holiday also earns one, and its leave is charged).
        const lieuDays = /** @type {string[]} */ (projection.lieuLost ?? []);
        // …and a new day charged that only moves the week's four (`capFreed`), which is free on balance.
        const free = tally.free;
        if (free > 0) parts.push(`${free} day${free > 1 ? 's' : ''} recorded at no cost`);
        if (lieuDays.length) parts.push(lieuGoesWords(lieuDays));
        // Christmas Day and Boxing Day are named as themselves: never counted, and for a member due at
        // work already shown as leave, so "rest day" would be the wrong word. A worked Sunday is not
        // skipped either: the save sets it as a rest day. Nor is a day before the member's start date a
        // rest day: they had not started (10 Nov 2026); the range writer never writes one, so it is
        // skipped all the same.
        // NAMED (owner, 30 Nov 2026): the card skips every rest day and asks nothing, so the preview says
        // which — "Sat 13 Jun", as the range's own chips say it, the WEEKDAY being what tells a rest day.
        // From the ONE list the receipt names too (`rangeSkippedDays`), and a rest day already holding
        // leave apart: it stays.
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
        const restNote = alsoNote(parts);
        // BY THE GRADE HELD ON THE DAY, as the cap reads it: read off today's `role`, a CEA that week and a
        // Dispatcher now would have the week capped at four with no line saying why.
        const isSpareRole = !!memberObj && dates.some(d => ['CEA', 'CES'].includes(String(roleOn(memberObj, parseISODate(d)))));
        // Wording, and why a Spare day costs one and a Spare week at most four: admin-al-spare-note.js's
        // header. Upright, not italic: a whole italic sentence on a phone is the hardest line on the card to
        // read.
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
            ? `That’s ${dates.length} days — maximum range is 60 days.`
            : null,
        renderReady,
        // A day that already held leave is written again but is not a new day (renderReady says why).
        successFeedback: (n, m, held = 0, free = 0, capFreed = 0, shift = '', lieu = []) => `✓ ${recordedWords(n, m, held, free, capFreed, shift, lieu)}`,
        successToast:    (n, m, held = 0, free = 0, capFreed = 0, shift = '', lieu = []) => recordedWords(n, m, held, free, capFreed, shift, lieu),
        getCurrentUser, showInChangeAShift, showSuccess,
        beforePreview: () => hideALConfirm?.(),
        // THE RANGE SKIPS EVERY REST DAY, AND ASKS NOTHING (owner, 30 Nov 2026: "The multi-day annual leave
        // pickers should continue to skip rest days"): nothing is written on such a day, and the preview and
        // the receipt name each one. Leave on one rest day that should count is the week grid's, behind its
        // warning (admin-week-editor.js). The SAME projection the over-entitlement check and the write use
        // (admin-al-projection.js).
        project: ({ dates, memberObj, ovByDate }) =>
            projectAlBooking({ member: memberObj, dates, ovByDate, skipRestDays: true }),
        // …and the receipt names the days the preview named, from the same list (`rangeSkippedDays`).
        skippedDays: ({ projection, memberObj, ovByDate, sundays }) => {
            const left = rangeSkippedDays({ projection, member: memberObj, sundays, ovByDate });
            return { skipped: [...left.rest, ...left.christmas].sort(), keptLeave: left.keptLeave };
        },
        afterDateChange: () => { updateALBanner(); updateALBookedBox(); },
        // The picker crossing into another year is a change of SUBJECT, not of selection: the figures above
        // it describe a year, and the reader is now looking at a different one. THE LIST TOO: it opens on the
        // banner's year (`pickBookedYear`'s preferred rung), so re-running only the banner leaves the figures
        // for 2027 above a list still showing 2026 (pinned by e2e).
        onViewYearChange: (/** @type {number} */ y) => { setALPickerYear(y); updateALBanner(); updateALBookedBox(); },
        // EVERY view of the member's leave and absence, the Absence card's preview included — a hand-typed
        // list here left it drawn over the days just booked.
        afterSave: () => refreshLeaveViews(),
        onClick: () => { confirmedOverLimit = _alBookingConfirmed; _alBookingConfirmed = false; waitedForFigures = false; },
        // The clerks' allowances still being read: the check waits for them, bounded (admin-override-store.js),
        // and a press of "Save anyway" that waited is asked again on what arrived (`checkEntitlement`).
        beforeCheck: () => {
            if (allowance?.state() !== 'checking') return null;
            waitedForFigures = true;
            return allowance.whenReady();
        },
        preSave: checkEntitlement,
    });
    _alSaveBtnRef = section.saveBtn;

    // Expose the preview refresher so admin-app.js can re-run it when the staff member changes at the top bar
    // — otherwise the preview keeps naming the previous person and their rest-day count until the date inputs
    // are touched again.
    return { updateAlPreview: section.updatePreview };
}
