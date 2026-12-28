// @ts-check
// admin-range-booking.js — the shared skeleton of the two date-range booking cards on admin.html (Annual Leave and
// Absence): range picker → live preview → a checked save via recordRangeOverrides. admin-al.js and admin-sick.js are
// thin wrappers that pass their differences in as config.
//
// Owns: element lookup by prefix, the preview's guard chain (no member / no dates / bad range), and the whole save → feedback → refresh flow, with each kind of failure worded.
// …and when a booking stops at the over-allowance bar (`stopsAtTheBar`), the same for both cards.
// Does NOT own: the AL entitlement maths, the Spare note or which rest days are skipped — admin-al.js injects them (overageFor /
// renderReady / project). NEITHER CARD ASKS ABOUT A REST DAY (owner decision): the leave card skips each, and names it.
//
// ── ONE PICTURE OF THE MEMBER, AND THE SAVE ACTS ON THE ONE ON SCREEN NOW ──
// What a save will do is decided by `_plan`, and the preview draws it. The Save click decides AGAIN, and refuses
// while the member's records are unread: otherwise the over-allowance check, the skipped rest days and the receipt
// come from the cache as it stood while the write decides from what arrived since. The week grid refuses in the same
// state, in the same words.

import { teamMembers } from './roster-data.js';
import { dayKindOn } from './christmas-leave.js';
import { recordRangeOverrides, formatDisplay, buildMemberDateMap, isSaveInFlight, setSaveInFlight,
         hasOverrideAuthorityFor, getAllOverrides } from './admin-overrides.js';
import { loadFailedFor, DELETE_REFUSED } from './admin-override-store.js';
import { unreadLine } from './admin-override-coverage.js';
import { keepWholeHtml, receiptListNode, tuckStops, fmtPeriodDate, fmtPeriodRange } from './admin-period-dates.js';
import { buildRangePicker, getDateRange } from './admin-rangepicker.js';
import { buildSaveReceipt } from './admin-save-receipt.js';
import { rangeSundayCorrections, rangeWorkedSundays, yearShiftWords, sundayShiftWords, workedSundayWords, workedSundayLine, bookingTally,
         replacedWords } from './admin-al-projection.js';
import { holdFeedback, fadeFeedback } from './feedback-line.js';
import { clearedDaysLine, withClearedDays } from './admin-own-write.js';
import { setStatus, offerReload } from './status-text.js';
import { unconfirmedWriteLine, saveFailureMessage, signedOutLine, SIGNED_OUT_CODE } from './claim-retry.js';
import { scrollMotion } from './card-collapse.js';
import { STILL_SAVING_LINE } from './slow-save.js';

/** What a failed save says. @param {unknown} err @param {string} [about] whose and which days, once the card shows others @returns {string} */
function rangeFailureLine(err, about = '') {
    const warn = `⚠ ${about}`;
    const e = /** @type {{ partialCommit?: boolean, code?: string, message?: string }} */ (err ?? {});
    // Signed out while a chunk waited, said of THIS BOOKING, or of the rest of it once a part landed; or refused
    // because an earlier write on this page is unconfirmed.
    const unsure = unconfirmedWriteLine(err, 'this booking', 'Saved Changes');
    if (unsure) return warn + (e.partialCommit && e.code === SIGNED_OUT_CODE ? signedOutLine('the rest of this booking', 'Saved Changes') : unsure);
    // A long range failed after earlier chunks committed; Saved Changes has already been resynced. A later part
    // REFUSED because a colleague had changed a day is said as that, not as the connection.
    if (e.partialCommit) return e.code === DELETE_REFUSED
        ? warn + 'Someone else has changed a day in this range, so it stopped part-way — some days are saved. The saved changes list has been refreshed; check it before trying again.'
        : warn + 'The connection dropped part-way — some days may already be saved. The saved changes list has been refreshed; check it before trying again.';
    // The week grid's own wording: a refusal's own words, or `permission-denied` as a sign-in problem, not the connection.
    return warn + saveFailureMessage(err);
}

/**
 * Bring `el` into view inside the desktop side column, ONLY where that column scrolls inside itself (admin.css →
 * `.col-side`), or on a laptop the Record button can sit under its foot unseen. On a phone nothing moves: a calendar
 * pushed up under a thumb that has just picked a day is worse than a button one swipe below. Instant under reduced
 * motion.
 * @param {HTMLElement} el
 */
function revealInSideColumn(el) {
    const col = /** @type {HTMLElement|null} */ (el.closest?.('.col-side') ?? null);
    if (!col || col.scrollHeight - col.clientHeight < 1 || !/auto|scroll/.test(getComputedStyle(col).overflowY)) return;
    el.scrollIntoView({ block: 'nearest', behavior: scrollMotion() });
}

/** @typedef {{ headline: string, detail: string, unchecked?: boolean }} Overage  `projectAlOverage`'s answer, as the bar says it */

/** What the writer answered: days written, Sundays set as rest, staged changes cleared.
 *  @typedef {Awaited<ReturnType<typeof recordRangeOverrides>>} RangeWritten */

/**
 * What the booking recorded, by the preview's own tally — only when the writer wrote the plan's days: a receipt may
 * not name a day it did not change. An Absence card's count is the days written.
 * @param {{ toWrite: number, projection: any }} plan @param {number} workingCount
 */
function recordedFigures(plan, workingCount) {
    const proj = workingCount === plan.toWrite ? plan.projection : null;
    const tally = proj ? bookingTally(proj) : null;
    return {
        recorded: tally?.recorded ?? workingCount, held: tally?.held.length ?? 0, free: tally?.free ?? 0,
        capFreed: tally?.capFreed ?? 0, lieu: tally?.lieuWritten ?? [], shift: proj ? yearShiftWords(proj.byYear) : '',
    };
}

/**
 * The receipt's lines once the write has answered. The Sundays are named only when the writer set as many as planned,
 * its count being all that comes back; then any staged change the booking cleared.
 * @param {{ leftAlone: string[], sundays: string[] }} receipt built before the write (`_receipt`)
 * @param {string[]} planned the Sundays the plan would set @param {RangeWritten} written
 */
function writtenLines(receipt, planned, { sundayCount, cleared = [] }) {
    const sundays = sundayCount === planned.length ? receipt.sundays
        : sundayCount ? [`${sundayCount === 1 ? '1 Sunday' : `${sundayCount} Sundays`} in the range set as ${sundayCount === 1 ? 'a rest day' : 'rest days'}`] : [];
    return [...receipt.leftAlone, ...sundays, ...(cleared.length ? [clearedDaysLine(cleared)] : [])];
}

/**
 * Wire one date-range booking section (AL or sick).
 * @param {object} cfg
 * @param {string} cfg.prefix Element-id + range-picker prefix ('al' | 'sick').
 * @param {HTMLSelectElement} cfg.memberSelect The (hidden) member dropdown for this section.
 * @param {Function} cfg.syncMemberDisplay
 * @param {Function} cfg.populateMemberDropdown
 * @param {() => 'their'|'your'} [cfg.whose] Whose days they are to the reader, asked live: a colleague's, or their own.
 * @param {string} cfg.previewClass Base class of the preview element (' empty'/' error'/' ready' is appended).
 * @param {string} cfg.overrideType 'annual_leave' | 'sick'
 * @param {string} cfg.overrideValue 'AL' | 'SICK'
 * @param {string} cfg.savingLabel Idle text of the save button.
 * @param {string} cfg.logLabel console.error prefix.
 * @param {(dates: string[]) => (string|null)} cfg.validateRange Range-length rule → error message or null.
 * @param {(ctx: { member: string, dates: string[], memberObj: any, memberOvByDate: Map<string, any>|null,
 *   rangeStr: string, whose: 'their'|'your', projection: any, sundays: string[], sundayNotes: string[] }) => string} cfg.renderReady
 *   Ready-state innerHTML. `sundays` are the ones with a shift on them, which are not rest days: those this save will set
 *   as rest, and those it leaves worked. `sundayNotes` says so in words, for each kind there is.
 * @param {(recorded: number, member: string, alreadyBooked: number, free: number, capFreed: number, shift?: string,
 *   lieu?: string[]) => string} cfg.successFeedback Inline ✓ text. `recorded` is the days charged plus
 *   `alreadyBooked` (written days that already held leave); `free` the days written at no cost.
 * @param {(recorded: number, member: string, alreadyBooked: number, free: number, capFreed: number, shift?: string,
 *   lieu?: string[]) => string} cfg.successToast Bottom-toast text.
 * @param {() => (string|null)} cfg.getCurrentUser A live getter.
 * @param {Function} [cfg.showInChangeAShift]
 * @param {Function} [cfg.showSuccess] The bottom toast.
 * @param {(line: string, landed: import('./admin-undo.js').Landed|undefined, said: string) => void} [cfg.offerUndo] Undo, beside this card's line and in the toast (admin-undo.js).
 * @param {Function} [cfg.beforePreview] Before updatePreview on a date change (AL: hideALConfirm).
 * @param {Function} [cfg.afterDateChange] After updatePreview on a date change.
 * @param {(year:number)=>void} [cfg.onViewYearChange] The YEAR, when the picker's month crosses into a new one.
 * @param {(written: string[]) => void} [cfg.afterSave] After a successful save, with the days it wrote.
 * @param {(ctx: { member: string, dates: string[], memberObj: any, ovByDate: Map<string, any>|null })
 *   => any} cfg.project
 *   WHAT THIS SAVE WILL DO, given the stored state. Handed to `renderReady` as `projection`; its `writing`
 *   decides whether Save has anything to record.
 * @param {(ctx: { projection: any, memberObj: any, ovByDate: Map<string, any>|null, sundays: string[] })
 *   => { skipped: string[], keptLeave: string[] }} [cfg.skippedDays]
 *   The days this save leaves alone that its preview names, and which already hold leave, so the receipt names the
 *   same ones. Omitted, the projection's `answeredFree`.
 * @param {(projection: any, ovByDate: Map<string, any>|null) => string[]} [cfg.leftAloneLines] Receipt lines for
 *   left-alone days the shared receipt does not word (the Absence card's: admin-sick.js).
 * @param {{ state: () => string, whenReady: () => Promise<any>, held?: () => boolean }} [cfg.allowance] What the page
 *   knows of the clerks' allowances (admin-override-store.js). Still being read, a save waits for them (bounded there)
 *   before it checks. Omitted, they are taken as known.
 * @param {(ctx: { member: string, memberObj: any, projection: any }) => Overage|null} [cfg.overageFor] The year this
 *   save would leave over its allowance, on the figures held now; null for none.
 * @param {(q: { msg: string, sub: string, resume: () => void, recheck: () => Overage|null }) => void} [cfg.showALConfirm]
 *   Puts that to the manager on the page's bar; `resume` is what "Save anyway" runs. Without it nothing is asked.
 * @returns {{ updatePreview: () => void }}
 */
export function createRangeBookingSection(cfg) {
    const fromInput  = /** @type {HTMLInputElement}  */ (document.getElementById(cfg.prefix + 'From'));
    const toInput    = /** @type {HTMLInputElement}  */ (document.getElementById(cfg.prefix + 'To'));
    const previewEl  = /** @type {HTMLElement} */ (document.getElementById(cfg.prefix + 'Preview'));
    const saveBtn    = /** @type {HTMLButtonElement} */ (document.getElementById(cfg.prefix + 'SaveBtn'));
    const feedbackEl = /** @type {HTMLElement} */ (document.getElementById(cfg.prefix + 'Feedback'));

    cfg.populateMemberDropdown(cfg.memberSelect);
    cfg.syncMemberDisplay();
    const whose = () => cfg.whose?.() ?? 'their';

    // The dropdown is hidden; admin-app.js sets it at sign-in and keeps it in sync, so it needs no change handler.

    /** The raw range; updatePreview validates it. @returns {string[]|null} */
    function getDates() {
        return getDateRange(fromInput.value, toInput.value);
    }

    let saving = false;
    let refusal = '';   // this card's own, by its words: the list below reports its deletes on the same line

    /**
     * Every write to this card's feedback line goes through here, so an earlier message's fade can never hide a later
     * one. The fade is the line's own (`holdFeedback`), shared with the list below that reports its deletes on it.
     * @param {''|'success'|'error'} kind @param {string} [text]
     */
    function _say(kind, text) {
        holdFeedback(feedbackEl);
        feedbackEl.className = kind ? `feedback ${kind}` : 'feedback';
        if (text !== undefined) { setStatus(feedbackEl, text); offerReload(feedbackEl); }
        refusal = kind === 'error' ? feedbackEl.textContent ?? '' : '';
    }

    function _setEmpty(/** @type {string} */ msg) {
        previewEl.className = cfg.previewClass + ' empty';
        previewEl.textContent = msg;
        saveBtn.disabled = true;
    }
    function _setError(/** @type {string} */ msg) {
        previewEl.className = cfg.previewClass + ' error';
        previewEl.textContent = msg;
        saveBtn.disabled = true;
    }

    /**
     * What a save of `dates` for `member` would do NOW: what the preview draws and the Save click checks (header).
     * @param {string} member @param {string[]} dates
     */
    function _plan(member, dates) {
        const memberObj = teamMembers.find(m => m.name === member);
        /** @type {Map<string, any>|null} */
        const ovByDate = memberObj ? buildMemberDateMap(memberObj.name) : null;
        const projection = cfg.project({ member, dates, memberObj, ovByDate });
        const toWrite = projection.writing.length;
        // Rest days only alongside a day of the booking: with none, a Sunday the BASE roster works goes on showing its shift.
        const rostered = rangeSundayCorrections({ dates, memberObj, ovByDate });
        const sundays = toWrite > 0 ? rostered : [];
        const workedSundays = [...rangeWorkedSundays({ dates, memberObj, ovByDate }), ...(toWrite > 0 ? [] : rostered)].sort();
        // For Change a Shift to show once saved: a range can start on a rest day the week before.
        const firstWritten = projection.writing[0] ?? dates[0];
        return { memberObj, ovByDate, projection, toWrite, sundays, workedSundays, firstWritten };
    }

    function updatePreview() {
        const member = cfg.memberSelect.value;
        const dates  = getDates();

        // Nobody, for a member, is somebody who has left the roster: there is no name for them to choose.
        if (!member)                         { _setEmpty(whose() === 'your' ? 'Not available for this account.' : 'Choose a name in Change a Shift first.'); return; }
        if (!fromInput.value || !toInput.value) { _setEmpty('Select a date range to see a preview.'); return; }
        if (dates === null)                  { _setError('The end date must be on or after the start date.'); return; }

        const rangeErr = cfg.validateRange(dates);
        if (rangeErr) { _setError(rangeErr); return; }
        // NO FIGURES FROM RECORDS THAT HAVE NOT BEEN READ (admin-override-coverage.js): an unread member's empty
        // slice would count no leave taken and skip a swapped-in day. The Save click refuses in the same state.
        if (!hasOverrideAuthorityFor(member)) { _setEmpty(unreadLine(loadFailedFor(member), { preview: true, whose: whose() })); return; }

        const fromDisp = formatDisplay(dates[0]);
        const toDisp   = formatDisplay(dates[dates.length - 1]);
        // HTML, each date kept on one line at 320px.
        const rangeStr = keepWholeHtml(dates.length === 1 ? fromDisp : `${fromDisp} – ${toDisp}`);

        const p = _plan(member, dates);
        previewEl.className = cfg.previewClass + ' ready';
        previewEl.innerHTML = tuckStops(cfg.renderReady({
            member, dates, memberObj: p.memberObj, memberOvByDate: p.ovByDate, rangeStr, whose: whose(),
            projection: p.projection, sundays: [...p.sundays, ...p.workedSundays],
            sundayNotes: [sundayShiftWords(p.sundays.length), ...workedSundayWords(p.workedSundays, p.ovByDate, p.memberObj).map(w => keepWholeHtml(w))].filter(Boolean),
        }));

        // `saving` first: this also runs on a date change and a redraw, so while a held save waits it would re-arm
        // Save, and a second tap would book every day again.
        saveBtn.disabled = saving || p.toWrite === 0;
    }

    /**
     * The days this save changes or leaves alone that its headline does not say, as receipt lines: what it replaced
     * (`replacedWords`), the rest days skipped (.claude/rules/admin.md → "AL on a rest day"), named differently where leave already stands, the
     * Sundays set as rest days or left worked, and a card's own (`cfg.leftAloneLines`).
     *
     * From the SAME plan the click checked, and built BEFORE the write: "already holding leave" is a fact about the
     * record the save found. The Sundays are confirmed against the writer's count afterwards.
     * @param {string} member @param {ReturnType<typeof _plan>} plan
     * @returns {{ leftAlone: string[], sundays: string[] }} each in date order
     */
    function _receipt(member, plan) {
        // The same list the card's preview names.
        const named = cfg.skippedDays?.({ projection: plan.projection, memberObj: plan.memberObj, ovByDate: plan.ovByDate, sundays: [...plan.sundays, ...plan.workedSundays] });
        const skipped = named?.skipped ?? plan.projection?.answeredFree ?? [];
        const keptLeave = named?.keptLeave ?? skipped.filter(/** @param {string} d */ d => plan.ovByDate?.get(d)?.type === 'annual_leave');
        // The week grid's own wording, from its own builder.
        const lines = (/** @type {any} */ args) => buildSaveReceipt({ toSave: [], removed: [], memberName: member,
            formatDate: formatDisplay, describe: () => 'Sunday, set as a rest day', ...args }).lines;
        return {
            leftAlone: [...replacedWords({ writing: plan.projection?.writing ?? [], ovByDate: plan.ovByDate, type: cfg.overrideType }),
                ...(skipped.length ? lines({ skipped, keptLeave, fromRange: true }) : []), ...(cfg.leftAloneLines?.(plan.projection, plan.ovByDate) ?? []),
                ...plan.workedSundays.map(d => workedSundayLine(d, plan.ovByDate?.get(d)))],
            sundays: plan.sundays.length ? lines({ toSave: plan.sundays.map(date => ({ date, type: 'correction', value: 'RD' })) }) : [],
        };
    }

    /**
     * The success line, with the member's name in a nowrap span so it stays on ONE line at 390px. Built as nodes,
     * because the name is data.
     * @param {string} text @param {string} member @param {string[]} lines
     */
    function _showSaved(text, member, lines) {
        const at = member ? text.lastIndexOf(member) : -1;
        if (at < 0) { setStatus(feedbackEl, text); }
        else {
            setStatus(feedbackEl, text.slice(0, at));
            const doc  = feedbackEl.ownerDocument;
            const name = doc.createElement('span');
            name.className = 'feedback-name';
            name.textContent = member;
            feedbackEl.appendChild(name);
            const after = text.slice(at + member.length);
            if (after) feedbackEl.appendChild(doc.createTextNode(after));
        }
        if (lines.length) {
            // Shown, not folded: the one part of this save the headline does not say.
            const doc  = feedbackEl.ownerDocument;
            const wrap = doc.createElement('div');
            wrap.className = 'save-receipt';
            wrap.appendChild(receiptListNode(doc, lines));
            feedbackEl.appendChild(wrap);
        }
    }

    function onDateChange() {
        cfg.beforePreview?.();
        // A refusal is about the days it refused (`dropRefusals`, admin-app.js).
        if (refusal && feedbackEl.textContent === refusal) _say('', '');
        updatePreview();
        cfg.afterDateChange?.();
        // A whole range picked: the next step is the Record button.
        if (fromInput.value && toInput.value) revealInSideColumn(saveBtn);
    }
    fromInput.addEventListener('change', onDateChange);
    toInput.addEventListener('change', onDateChange);
    // Each day in the month carries its KIND for the member chosen (`dayKindOn`, saved records included), so a rest
    // day, which never uses leave, reads as one before it is picked (SATIN_DESIGN_LANGUAGE.md §3.4). None while
    // nobody is chosen, AND NONE FROM RECORDS THAT HAVE NOT BEEN READ: a day already holding leave would be painted
    // as the roster's shift.
    //
    // THE DAY MAP IS BUILT ONCE PER CACHE, NOT PER HOVER, which redraws the month. The store replaces its array on
    // every change, so the array's identity says when the map is stale.
    /** @type {{ member: string, rows: any[], onDay: Map<string, any> }|null} */ let kindsFrom = null;
    const dayKinds = (/** @type {string[]} */ isos) => {
        const member = cfg.memberSelect.value;
        const memberObj = member ? teamMembers.find(m => m.name === member) : null;
        /** @type {Map<string, string>} */ const out = new Map();
        if (!memberObj || !hasOverrideAuthorityFor(member)) return out;
        const rows = getAllOverrides();
        if (kindsFrom?.member !== member || kindsFrom.rows !== rows) kindsFrom = { member, rows, onDay: buildMemberDateMap(member) };
        const onDay = kindsFrom.onDay;
        for (const iso of isos) out.set(iso, dayKindOn(memberObj, iso, onDay.get(iso) ?? null));
        return out;
    };
    const picker = buildRangePicker(cfg.prefix, { onViewYearChange: cfg.onViewYearChange, dayKinds });
    updatePreview();

    /** Is the card still on this member and range? The picker stays live while a save waits.
     *  @param {string} member @param {string[]} dates */
    const _stillOn = (member, dates) => cfg.memberSelect.value === member && String(getDates()) === String(dates);

    // ── THE OVER-ALLOWANCE BAR ──
    // "Save anyway" answers ONE press: `resume` marks it and presses Save, and the click takes the mark at its very
    // top. A Save disabled since the bar went up ignores `.click()`, and a mark left set would take the NEXT Save past
    // the check unasked, hence the `finally`.
    let sayingAnyway = false;
    /** The answer the bar last put to the manager: what "Save anyway" agrees to. @type {Overage|null} */
    let asked = null;
    const resume = () => { sayingAnyway = true; try { saveBtn.click(); } finally { sayingAnyway = false; } };

    /**
     * Does this booking stop at the bar? It never passes on an allowance the page has not got (`overageFor` then says
     * the sheet could not be checked). A confirmed press agreed only to the answer it was SHOWN: one that WAITED for
     * the clerks' figures is asked once more when they bring a real overage that is not that one.
     * @param {string} member @param {string[]} dates @param {ReturnType<typeof _plan>} plan
     * @param {{ confirmed: boolean, waited: boolean }} press
     */
    function stopsAtTheBar(member, dates, plan, { confirmed, waited }) {
        if (!cfg.showALConfirm || !cfg.overageFor || (confirmed && !waited)) return false;
        const { overageFor } = cfg;
        const overage = overageFor({ member, memberObj: plan.memberObj, projection: plan.projection });
        if (!overage || (confirmed && (overage.unchecked
            || (asked?.headline === overage.headline && asked.detail === overage.detail)))) return false;
        asked = overage;
        cfg.showALConfirm({ msg: overage.headline, sub: overage.detail, resume, recheck: () => {
            const now = _plan(member, dates);
            return (asked = overageFor({ member, memberObj: now.memberObj, projection: now.projection }));
        } });
        return true;
    }

    /**
     * Say what was recorded, clear the range, and show the days in Change a Shift.
     * @param {RangeWritten} written @param {string} member @param {string[]} dates
     * @param {ReturnType<typeof _plan>} plan @param {ReturnType<typeof _receipt>} receipt
     */
    function _onWritten(written, member, dates, plan, receipt) {
        if (!written.workingCount) {
            _say('error', '⚠ No working days in that range — nothing to record.');
            feedbackEl.scrollIntoView({ behavior: scrollMotion(), block: 'nearest' });
            return;
        }
        const lines = writtenLines(receipt, plan.sundays, written);
        const { recorded, held, free, capFreed, shift, lieu } = recordedFigures(plan, written.workingCount);
        _say('success');
        // Through setStatus: the '✓' arrives from a CONFIG CALL, which status-glyph-parity's regex cannot see.
        _showSaved(cfg.successFeedback(recorded, member, held, free, capFreed, shift, lieu), member, lines);
        // A receipt that names days does not time out: it may be checked against a paper request.
        if (!lines.length) fadeFeedback(feedbackEl, 'feedback', 7000);
        // The page is about to scroll to Change a Shift, so the bottom toast says it too.
        const toast = cfg.successToast(recorded, member, held, free, capFreed, shift, lieu);
        cfg.showSuccess?.(toast);
        cfg.offerUndo?.(cfg.prefix + 'Feedback', written.undo, `✓ ${toast}`);

        // A SAVE THAT LANDS LATE MAY FIND THE PAGE MOVED ON. Clear the range and jump only while the card still shows
        // this member AND this range, or the dates being picked for the next booking are thrown away.
        const stillHere = _stillOn(member, dates);
        // The range clears; the MONTH stays (owner decision): back to today would cross a year after a next-year
        // booking and switch the banner to this year's figures beside "✓ Recorded".
        if (stillHere) picker.reset();
        cfg.afterSave?.(plan.projection.writing);
        if (stillHere) cfg.showInChangeAShift?.(member, plan.firstWritten);
    }

    /**
     * THE BUTTON GOING DISABLED DOES NOT TAKE THE KEYBOARD WITH IT (admin-week-editor.js): a save that cleared the
     * range leaves Record disabled, so focus goes to the line saying what happened.
     */
    function _handFocusOn() {
        const now = globalThis.document?.activeElement;
        if (saveBtn.disabled && (!now || now === saveBtn || now === globalThis.document?.body)
            && feedbackEl.textContent?.trim()) feedbackEl.focus({ preventScroll: true });
    }

    saveBtn.addEventListener('click', async () => {
        // A disabled button ignores a tap AND `.click()`; this guards the listener.
        if (saving) return;
        // Read BEFORE anything disables this button, as an engine may drop focus when it does.
        const hadFocus = globalThis.document?.activeElement === saveBtn;
        const confirmed = sayingAnyway;

        const member = cfg.memberSelect.value;
        const dates  = getDates();
        if (!member || !dates || !dates.length) return;

        // Not on a record that has not been read (header).
        if (!hasOverrideAuthorityFor(member)) { _say('error', `⚠ ${unreadLine(loadFailedFor(member), { whose: whose() })}`); return; }
        // NOR ON AN ALLOWANCE STILL BEING READ, which can arrive after the records: wait, bounded, locked as a save
        // is, then go on only for the member and range still on screen.
        const waited = cfg.allowance?.state() === 'checking';
        if (waited) {
            saving = true;
            saveBtn.disabled = true;
            // The button says why it is held: the wait can be seconds.
            saveBtn.textContent = 'Checking…';
            try { await cfg.allowance?.whenReady(); } finally { saving = false; saveBtn.textContent = cfg.savingLabel; updatePreview(); }
            if (!_stillOn(member, dates)) return;
        }
        // THIS MOMENT'S PLAN, NOT THE PREVIEW'S (header).
        const plan = _plan(member, dates);

        if (stopsAtTheBar(member, dates, plan, { confirmed, waited })) return;

        // ONE WRITE AT A TIME ON THIS PAGE: this card and Change a Shift each replace a day's record, and run
        // together would leave two for the day.
        if (isSaveInFlight()) {
            _say('error', `⚠ ${STILL_SAVING_LINE}`);
            return;
        }
        _say('');
        saving = true;
        setSaveInFlight(true);
        saveBtn.disabled    = true;
        // No count: the range's length is neither the days charged nor the days written.
        saveBtn.textContent = 'Saving…';

        try {
            const receipt = _receipt(member, plan);
            const written = await recordRangeOverrides({
                type: cfg.overrideType, value: cfg.overrideValue, memberName: member, dates, changedBy: cfg.getCurrentUser() ?? '',
            });
            _onWritten(written, member, dates, plan, receipt);
        } catch (err) {
            console.error(`[Admin] ${cfg.logLabel} save failed:`, err);
            // A change staged on a day that DID land was cleared, and is named; so is whose booking it was, once the card has moved on.
            const about = _stillOn(member, dates) ? '' : `${member}, ${dates.length === 1 ? fmtPeriodDate(dates[0]) : fmtPeriodRange(dates[0], dates[dates.length - 1])}: `;
            _say('error', withClearedDays(rangeFailureLine(err, about), /** @type {{ cleared?: any[] }} */ (err ?? {}).cleared ?? []));
        } finally {
            // Only the LABEL: updatePreview() governs the disabled state, right for both outcomes. Forcing
            // disabled=false would leave Record clickable with nothing selected.
            saveBtn.textContent = cfg.savingLabel;
            saving = false;
            setSaveInFlight(false);
            updatePreview();
            if (hadFocus) _handFocusOn();
        }
    });

    // A caller's redraw repaints the days' kinds with the preview, so the two never describe different records.
    return { updatePreview: () => { updatePreview(); picker.refresh(); } };
}
