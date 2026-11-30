// @ts-check
// admin-range-booking.js — shared skeleton for the two admin.html date-range booking
// sections (Annual Leave Booking + Sick Days Recording). Both were near-identical:
// dropdown + range picker → live preview → a checked Firestore save via recordRangeOverrides.
// The per-section differences (range-length rule, preview copy, the AL over-entitlement
// pre-save check, which boxes refresh) are passed in as config/hooks; admin-al.js and
// admin-sick.js are thin wrappers over this factory (they keep their own public exports).
//
// Owns: element lookup by prefix, dropdown population (the remembered member set through its options),
//   the shared preview guard chain (no member / no dates / bad range), rest-day counting
//   via isWorkingDate, the change-listener wiring, and the whole save→feedback→refresh flow
//   incl. the session-expired vs generic error split.
// Does NOT own: the AL entitlement maths, the AL confirm-bar flag, the spare-shift warning or which
//   rest days are skipped — admin-al.js injects them via the preSave / renderReady / project hooks (the
//   rules themselves are admin-al-projection.js, admin-al-spare-note.js and al-swapped-days.js).
//   NEITHER CARD ASKS ABOUT A REST DAY (owner, 30 Nov 2026): the leave card skips each one and its
//   preview and receipt name them; the swap question it asked from v23.75 is gone.
//
// ── ONE PICTURE OF THE MEMBER, AND THE SAVE ACTS ON THE ONE ON SCREEN NOW ──────────────────────
//
// What a save will do is decided by `_plan` — the record as it stands — and the preview draws it.
// The Save click decides AGAIN, at the click, and refuses on what the preview may not have had
// (whole-app check, 10 Nov 2026):
//   · the member's records are not read yet (or the read failed). The over-allowance check, the
//     skipped rest days and the receipt were decided from the cache as it stood, while the write waited
//     for the read and decided again from what arrived — one save, two pictures of the member. The
//     week grid refuses in the same state, in the same words.
//   · (until 30 Nov 2026) a rest day needing the swap question it had not been asked. The card no
//     longer asks: a rest day is skipped and named, at the click as in the preview, from one plan.

import { teamMembers } from './roster-data.js';
import { recordRangeOverrides, formatDisplay, buildMemberDateMap, isWorkingDate, isSaveInFlight, setSaveInFlight,
         hasOverrideAuthorityFor } from './admin-overrides.js';
import { loadFailedFor, DELETE_REFUSED } from './admin-override-store.js';
import { keepWholeHtml, keepWholeParts } from './admin-period-dates.js';
import { buildRangePicker, getDateRange } from './admin-rangepicker.js';
import { buildSaveReceipt } from './admin-save-receipt.js';
import { rangeSundayCorrections, yearShiftWords, sundayShiftWords } from './admin-al-projection.js';
import { holdFeedback, fadeFeedback } from './feedback-line.js';
import { clearedDaysLine, withClearedDays } from './admin-own-write.js';
import { setStatus } from './status-text.js';
import { unconfirmedWriteLine, saveFailureMessage, signedOutLine } from './claim-retry.js';
/** A failed read's way back: the Saved Changes card's own ↻ Retry (admin-override-store.js), never a reload, which
 *  re-runs sign-in and every card and throws away what is staged in the week grid. */
const RETRY_LINE = "Couldn't load this member's saved changes — open Saved Changes and select ↻ Retry.";

/**
 * Why a card cannot yet say anything about `member`'s records — the preview's empty state and the Save click's
 * refusal, in the week grid's words. The PREVIEW redraws itself when the read lands (`_onAfterLoad`), so it asks
 * nothing of the reader while it loads; a refused click is told to press again.
 * @param {string} member @param {{ preview?: boolean }} [o] @returns {string}
 */
function unreadLine(member, { preview = false } = {}) {
    return globalThis.navigator?.onLine === false
        ? "You're offline, so this member's saved changes can't be checked — reconnect, then try again."
        : loadFailedFor(member) ? RETRY_LINE
            : preview ? "Loading this member's saved changes…"
            : "Still loading this member's saved changes — try again in a moment.";
}

/**
 * Wire one date-range booking section (AL or sick).
 *
 * @param {object} cfg
 * @param {string}            cfg.prefix          Element-id + range-picker prefix ('al' | 'sick').
 * @param {HTMLSelectElement} cfg.memberSelect    The (hidden) member dropdown for this section.
 * @param {Function}          cfg.syncMemberDisplay Updates the read-only member label.
 * @param {Function}          cfg.populateMemberDropdown Fills a <select> with teamMembers.
 * @param {string|null}       cfg.lastMember      Last-used member name from localStorage.
 * @param {string}            cfg.previewClass    Base class for the preview element
 *   (' empty'/' error'/' ready' is appended). AL: 'al-preview'; sick: 'al-preview sick-preview'.
 * @param {string}            cfg.overrideType    recordRangeOverrides type ('annual_leave' | 'sick').
 * @param {string}            cfg.overrideValue   recordRangeOverrides value ('AL' | 'SICK').
 * @param {string}            cfg.savingLabel     Idle/restore text for the save button.
 * @param {string}            cfg.logLabel        console.error prefix ('AL' | 'Sick').
 * @param {(dates: string[]) => (string|null)} cfg.validateRange  Range-length rule → error msg or null.
 * @param {(ctx: { member: string, dates: string[], memberObj: any, memberOvByDate: Map<string, any>|null,
 *   rangeStr: string, workDays: number, restCount: number, projection?: any, sundays?: string[],
 *   sundayNote?: string }) => string} cfg.renderReady  Ready-state innerHTML. `sundays` are the Sundays
 *   this save will set as rest days (`rangeSundayCorrections`) — counted in `restCount`/`skipped`, but
 *   not skipped — and `sundayNote` says so in words, or is '' when there are none.
 * @param {(recorded: number, member: string, alreadyBooked: number, free: number, capFreed: number, shift?: string, lieu?: string[]) => string} cfg.successFeedback  Inline ✓
 *   feedback text. `recorded` is the days charged plus `alreadyBooked`, the written days that already
 *   held leave, and `free` the days written at no cost (`projection`'s, only when the writer wrote
 *   exactly the days the plan did; otherwise the writer's own count, 0 and 0).
 * @param {(recorded: number, member: string, alreadyBooked: number, free: number, capFreed: number, shift?: string, lieu?: string[]) => string} cfg.successToast     Bottom-toast text.
 * @param {() => (string|null)} cfg.getCurrentUser  Live getter for the logged-in user name.
 * @param {Function}          [cfg.showInChangeAShift] Jumps Change a Shift to a member + date.
 * @param {Function}          [cfg.showSuccess]   Scroll-independent bottom success toast.
 * @param {Function}          [cfg.beforePreview] Runs before updatePreview in the change handlers (AL: hideALConfirm).
 * @param {Function}          [cfg.afterDateChange] Runs after updatePreview in the change handlers (refresh boxes).
 * @param {(year:number)=>void} [cfg.onViewYearChange] Called with the YEAR when the picker's displayed month crosses into a new one.
 * @param {Function}          [cfg.afterSave]     Runs after a successful save (refresh banner/boxes).
 * @param {Function}          [cfg.onClick]       Runs at the very top of the save click, before the member/dates
 *   guard (AL: captures + resets the over-limit-confirmed flag, exactly as the old top-of-handler code did).
 * @param {(ctx: { member: string, dates: string[], memberObj: any, ovByDate: Map<string, any>|null })
 *   => any} [cfg.project]  WHAT THIS SAVE WILL DO (v23.79) — given the stored state. Its result is handed to `renderReady`
 *   as `projection` so the preview can describe the save truthfully rather than describing the roster,
 *   and its `counts.writing` decides whether Save has anything to record. Both cards supply one (the
 *   Absence card since Nov 2026, so a range whose days are all left as they are cannot be saved);
 *   omitted, `projection` is null and the rest-day count decides.
 * @param {(ctx: { projection: any, memberObj: any, ovByDate: Map<string, any>|null, sundays: string[] })
 *   => { skipped: string[], keptLeave: string[] }} [cfg.skippedDays]  The days this card's save leaves alone that
 *   its preview names, and which of them already hold leave, for the receipt — so the two name the same days
 *   (the leave card's `rangeSkippedDays`). Omitted, the projection's `answeredFree`.
 * @param {(projection: any, ovByDate: Map<string, any>|null) => string[]} [cfg.leftAloneLines]  Receipt
 *   lines for days this card's save leaves alone that the shared receipt does not word — the Absence
 *   card's rest days holding Rest Day Working or leave, where an absence would never show (admin-sick.js).
 *   Read from the plan the click checked, as every other receipt line is.
 * @param {() => (Promise<any>|null)} [cfg.beforeCheck]  A wait the save needs before `preSave` may judge it, or
 *   null for none — the leave card's, while the clerks' allowances are still being read (bounded by the caller).
 * @param {(ctx: { member: string, dates: string[], memberObj: any }) => boolean} [cfg.preSave]  Runs after the
 *   member/dates guard; return true to abort the save (AL: the over-entitlement check that shows the confirm bar; Absence: the same bar when it takes back a day in lieu).
 * @returns {{ updatePreview: () => void, saveBtn: HTMLButtonElement }}
 */
export function createRangeBookingSection(cfg) {
    const fromInput  = /** @type {HTMLInputElement}  */ (document.getElementById(cfg.prefix + 'From'));
    const toInput    = /** @type {HTMLInputElement}  */ (document.getElementById(cfg.prefix + 'To'));
    const previewEl  = /** @type {HTMLElement} */ (document.getElementById(cfg.prefix + 'Preview'));
    const saveBtn    = /** @type {HTMLButtonElement} */ (document.getElementById(cfg.prefix + 'SaveBtn'));
    const feedbackEl = /** @type {HTMLElement} */ (document.getElementById(cfg.prefix + 'Feedback'));

    cfg.populateMemberDropdown(cfg.memberSelect);
    // Through the options, not `.value`: a remembered member no longer listed leaves the dropdown as it was, where `.value` would empty it. (WebKit honours `.value` with <optgroup>s — measured 10 Nov 2026.)
    if (cfg.lastMember) {
        for (const o of cfg.memberSelect.options) if (o.value === cfg.lastMember) { o.selected = true; break; }
    }
    cfg.syncMemberDisplay();

    // The member dropdown is kept in sync by the fieldMember change handler in admin-app.js.
    // No separate change handler here — it was never reachable because the dropdown is hidden.

    /** The raw range; validation (incl. too-long) happens in updatePreview. @returns {string[]|null} */
    function getDates() {
        return getDateRange(fromInput.value, toInput.value);
    }

    /** True while this card's save is waiting on the server (v24.26). */
    let saving = false;

    /**
     * Every write to this card's feedback line goes through here, so a fade started for an earlier
     * message can never hide a later one — an error, or a receipt meant never to time out. The fade
     * is the line's own (`holdFeedback`), shared with the list below that reports its deletes on it.
     * @param {''|'success'|'error'} kind @param {string} [text]
     */
    function _say(kind, text) {
        holdFeedback(feedbackEl);
        feedbackEl.className = kind ? `feedback ${kind}` : 'feedback';
        if (text !== undefined) setStatus(feedbackEl, text);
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
     * What a save of `dates` for `member` would do NOW — the one computation the preview draws and
     * the Save click checks (header).
     * @param {string} member @param {string[]} dates
     */
    function _plan(member, dates) {
        // Count rest days (RD/OFF, and always Sundays) in the range to warn the user.
        // isWorkingDate is the single source that matches what the booking actually writes.
        const memberObj = teamMembers.find(m => m.name === member);
        /** @type {Map<string, any>|null} */
        const ovByDate = memberObj ? buildMemberDateMap(memberObj.name) : null;
        let restCount = 0;
        if (memberObj && ovByDate) dates.forEach(d => { if (!isWorkingDate(memberObj, d, ovByDate)) restCount++; });
        const workDays = dates.length - restCount;
        const projection = cfg.project ? cfg.project({ member, dates, memberObj, ovByDate }) : null;
        // With a projection, "anything to write?" is ITS answer: a rest day holding an absence passes
        // `isWorkingDate` but is skipped, so writes nothing (review A2).
        const toWrite = projection ? projection.counts.writing : workDays;
        // The worked Sundays the writer sets as rest days — only ever alongside a day of the booking.
        const sundays = toWrite > 0 ? rangeSundayCorrections({ dates, memberObj, ovByDate }) : [];
        return { memberObj, ovByDate, restCount, workDays, projection, toWrite, sundays };
    }

    function updatePreview() {
        const member = cfg.memberSelect.value;
        const dates  = getDates();

        if (!member)                         { _setEmpty('Select a staff member above.'); return; }
        if (!fromInput.value || !toInput.value) { _setEmpty('Select a date range to see a preview.'); return; }
        if (dates === null)                  { _setError('The end date must be on or after the start date.'); return; }

        const rangeErr = cfg.validateRange(dates);
        if (rangeErr) { _setError(rangeErr); return; }
        // NO FIGURES FROM RECORDS THAT HAVE NOT BEEN READ (admin-override-coverage.js): an unread member's records are
        // an empty slice, so the preview would count no leave taken and skip a swapped-in day as a rest day. The
        // banner and the Recorded dates list ask the same; the Save click refuses in the same state.
        if (!hasOverrideAuthorityFor(member)) { _setEmpty(unreadLine(member, { preview: true })); return; }

        const fromDisp = formatDisplay(dates[0]);
        const toDisp   = formatDisplay(dates[dates.length - 1]);
        // HTML, each date kept on one line (keepWholeHtml): "4 December 2026 – 6" / "December 2026" at 320px.
        const rangeStr = keepWholeHtml(dates.length === 1 ? fromDisp : `${fromDisp} – ${toDisp}`);

        const p = _plan(member, dates);
        const n = p.sundays.length;
        previewEl.className = cfg.previewClass + ' ready';
        previewEl.innerHTML = cfg.renderReady({
            member, dates, memberObj: p.memberObj, memberOvByDate: p.ovByDate, rangeStr,
            workDays: p.workDays, restCount: p.restCount, projection: p.projection, sundays: p.sundays,
            sundayNote: sundayShiftWords(n),
        });

        // "Is there anything to write?". `saving` first (v24.26): this runs on a date change and admin-app's
        // _refreshAlPreview, so while a held save waits it would re-arm Save from the form alone — and
        // the held save's new documents are not in the cache yet, so a second tap books every day again.
        saveBtn.disabled = saving || p.toWrite === 0;
    }

    /**
     * The days this save changes or leaves alone that its headline does not say, as receipt lines:
     * the rest days the leave card skips (.claude/rules/admin.md → "AL on a rest day": the receipt names
     * the days it left alone) — named differently when
     * leave already stands on one — and the worked Sundays set as rest days (whole-app check: the
     * preview called those "skipped" and the receipt said nothing). A card adds lines of its own for
     * days only it knows how to word (`cfg.leftAloneLines`: the Absence card's, review Nov 2026).
     *
     * Read from the SAME plan the click checked, so it cannot disagree with what the write does.
     * Built BEFORE the write, because a day named as already holding leave is a fact about the
     * record the save found. The Sundays are confirmed against the writer's own count afterwards.
     * @param {string} member @param {ReturnType<typeof _plan>} plan
     * @returns {{ leftAlone: string[], sundays: string[] }} receipt lines, each in date order
     */
    function _receipt(member, plan) {
        // The card's own list of the days it leaves alone, which its preview names too (the leave card's
        // `rangeSkippedDays`); a card without one names the days it asked about and was told are free.
        const named = cfg.skippedDays?.({ projection: plan.projection, memberObj: plan.memberObj, ovByDate: plan.ovByDate, sundays: plan.sundays });
        const skipped = named?.skipped ?? plan.projection?.answeredFree ?? [];
        const keptLeave = named?.keptLeave ?? skipped.filter(/** @param {string} d */ d => plan.ovByDate?.get(d)?.type === 'annual_leave');
        // The week grid's own wording, from its own builder — never a second copy of it here.
        const lines = (/** @type {any} */ args) => buildSaveReceipt({ toSave: [], removed: [], memberName: member,
            formatDate: formatDisplay, describe: () => 'Sunday, set as a rest day', ...args }).lines;
        return {
            leftAlone: [...(skipped.length ? lines({ skipped, keptLeave }) : []), ...(cfg.leftAloneLines?.(plan.projection, plan.ovByDate) ?? [])],
            sundays: plan.sundays.length ? lines({ toSave: plan.sundays.map(date => ({ date, type: 'correction', value: 'RD' })) }) : [],
        };
    }

    /**
     * The success line, with the member's name kept on ONE line (polish round 2): "Recorded 4 days
     * of Annual Leave for R." / "Forrester-Blackstock" broke at 390px. The name goes in a nowrap
     * span — the Change a Shift preview does the same with its `<strong>` — built as nodes, like
     * `setStatus`, because the name is data. `textContent` still reads back the whole sentence.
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
            // Shown, not folded: these are the one part of this save the headline does not say.
            const doc  = feedbackEl.ownerDocument;
            const wrap = doc.createElement('div');
            wrap.className = 'save-receipt';
            const ul = doc.createElement('ul');
            for (const l of lines) {
                const li = doc.createElement('li');
                // Each date and pair of times kept on one line (keepWholeParts); the words read the same.
                for (const [s, whole] of keepWholeParts(l)) {
                    if (!whole) { li.appendChild(doc.createTextNode(s)); continue; }
                    const span = doc.createElement('span');
                    span.className = 'keep-whole';
                    span.textContent = s;
                    li.appendChild(span);
                }
                ul.appendChild(li);
            }
            wrap.appendChild(ul);
            feedbackEl.appendChild(wrap);
        }
    }

    function onDateChange() {
        cfg.beforePreview?.();
        updatePreview();
        cfg.afterDateChange?.();
    }
    fromInput.addEventListener('change', onDateChange);
    toInput.addEventListener('change', onDateChange);
    const picker = buildRangePicker(cfg.prefix, { onViewYearChange: cfg.onViewYearChange });
    updatePreview();

    saveBtn.addEventListener('click', async () => {
        // A disabled button ignores a tap AND `.click()` (HTML), so "Save anyway" pressed while this is
        // disabled never arrives here (the cards clear their flag after the press); this guards the listener.
        if (saving) return;
        // onClick runs before the guard so a section (AL) can capture + reset per-click state
        // even on an early return, exactly as the old top-of-handler code did.
        cfg.onClick?.();

        const member = cfg.memberSelect.value;
        const dates  = getDates();
        if (!member || !dates || !dates.length) return;

        // NOT ON A RECORD THAT HAS NOT BEEN READ (header) — the week grid's refusal, in its words.
        if (!hasOverrideAuthorityFor(member)) { _say('error', `⚠ ${unreadLine(member)}`); return; }
        // …NOR ON AN ALLOWANCE STILL BEING READ (review, 30 Nov 2026): the member's records can be granted before
        // the clerks' allowances arrive, so the leave card hands a wait (`beforeCheck`), bounded, and its check
        // then runs on what arrived. Locked meanwhile, as a save is; and the page may have moved on, so the save
        // goes on only for the member and range still on screen.
        const waitFor = cfg.beforeCheck?.();
        if (waitFor) {
            saving = true;
            saveBtn.disabled = true;
            try { await waitFor; } finally { saving = false; updatePreview(); }
            if (cfg.memberSelect.value !== member || String(getDates()) !== String(dates)) return;
        }
        // THE SAVE ACTS ON THIS MOMENT'S PLAN, NOT THE PREVIEW'S (header): the receipt names what it skips.
        const plan = _plan(member, dates);

        if (cfg.preSave && cfg.preSave({ member, dates, memberObj: plan.memberObj })) return;

        // ONE WRITE AT A TIME ON THIS PAGE (v24.38). This card and Change a Shift each read the same
        // day's existing record and each replace it; run together, both deleted the old document and
        // each wrote a new one, leaving two for the day. The grid's in-flight flag is the shared lock.
        if (isSaveInFlight()) {
            _say('error', '⚠ Another change is still saving — try again when it has finished.');
            return;
        }
        _say('');
        saving = true;
        setSaveInFlight(true);
        saveBtn.disabled    = true;
        // No count on the button (21 Nov 2026): the range's length was neither the days charged nor
        // the days written — "Saving 7 days…" under a preview of "4 days" over a Spare week.
        saveBtn.textContent = 'Saving…';

        // Before the write: see `_receipt`.
        const receipt = _receipt(member, plan);

        try {
            const { workingCount, sundayCount, cleared = [] } = await recordRangeOverrides({
                type: cfg.overrideType, value: cfg.overrideValue, memberName: member, dates, changedBy: cfg.getCurrentUser() ?? '',
            });

            if (!workingCount) {
                _say('error', '⚠ No working days in that range — nothing to record.');
                feedbackEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                return;
            }

            // The Sundays are named only when the writer set exactly those — the count it returns is
            // the one fact about them that comes back, and a receipt may not name a day it did not change.
            const sundays = sundayCount === plan.sundays.length ? receipt.sundays
                : sundayCount ? [`${sundayCount === 1 ? '1 Sunday' : `${sundayCount} Sundays`} in the range set as ${sundayCount === 1 ? 'a rest day' : 'rest days'}`] : [];
            // …and a change staged in Change a Shift on a booked day, which the booking cleared (admin-own-write.js).
            const lines = [...receipt.leftAlone, ...sundays, ...(cleared.length ? [clearedDaysLine(cleared)] : [])];
            // Days that already held leave, as the preview counted them — only when the writer wrote the
            // plan's days, for the Sundays' reason above: a receipt may not name a day it did not change.
            const asPlanned = workingCount === plan.toWrite;
            const proj = asPlanned ? plan.projection : null;
            const held = proj?.counts.alreadyBooked ?? 0;
            // …and the days it CHARGED and wrote at no cost, as the preview said them (21 Nov 2026): the
            // count written read "Recorded 6 days" over a Spare week the preview called "4 days (+ 2 …)".
            const heldSet = new Set(proj?.alreadyBooked ?? []);
            const lieu = new Set(proj?.lieuLost ?? []);
            // An Absence card's projection has no leave lists: nothing written there is "at no cost".
            // …with a new day charged that only moved its Spare week's four, free on balance (`capFreed`).
            const capFreed = typeof proj?.capFreed === 'number' ? proj.capFreed : 0;
            const free = (Array.isArray(proj?.freeWritten) ? proj.freeWritten.filter((/** @type {string} */ d) => !heldSet.has(d) && !lieu.has(d)).length : 0) + capFreed;
            // The years that RISE, a day given back to another year apart (`spent`, external review of v26.55).
            const charged = typeof proj?.spent === 'number' ? proj.spent : proj?.charged;
            // The days written that take a day in lieu back: recorded, and said (whole-app review, 24 Nov 2026).
            const lieuWritten = [...lieu].filter(d => !heldSet.has(d));
            // …counted ONCE (review of v26.72): a lieu day the booking also charges is in `charged` already, and
            // "Recorded 2 days" said two for one (a Dispatcher's worked bank holiday did that until 29 Nov 2026). Only a
            // lieu day the booking does not charge — leave over a worked Boxing Day — is added, or the receipt would say
            // "Recorded 0 days".
            const charging = new Set(proj?.consuming ?? []);
            const recorded = proj && typeof charged === 'number'
                ? charged + held + lieuWritten.filter(d => !charging.has(d)).length : workingCount;
            const shift = proj ? yearShiftWords(proj.byYear) : '';
            _say('success');
            // Through setStatus even though the string arrives from a CONFIG CALL — `successFeedback`
            // returns '✓ Recorded …', which no regex in status-glyph-parity can see (v21.94).
            _showSaved(cfg.successFeedback(recorded, member, held, free, capFreed, shift, lieuWritten), member, lines);
            // A receipt that names days does not time out — the week grid's rule (v21.38): a manager
            // checking it against a paper request can outlast any number picked here.
            if (!lines.length) fadeFeedback(feedbackEl, 'feedback', 7000);
            // The form resets and Change-a-Shift scrolls into view below, so also fire
            // the bottom toast — confirmation must be visible regardless of scroll.
            cfg.showSuccess?.(cfg.successToast(recorded, member, held, free, capFreed, shift, lieuWritten));

            // A SAVE THAT LANDS LATE MAY FIND THE PAGE MOVED ON (review, 21 Nov 2026): slow, or held
            // offline until the signal came back, while the admin went on to somebody else. The range
            // and the jump belong to the member it was for — only while the card is still on them;
            // otherwise the dates being picked for the next person were cleared, and the page pulled back.
            const stillHere = cfg.memberSelect.value === member;
            if (stillHere) {
                // The range clears; the MONTH stays (owner's decided default, 10 Nov 2026). Moving the
                // picker back to today crossed a year after a next-year booking, and the banner above
                // switched to this year's figures beside "✓ Recorded" — it now keeps the year just booked.
                picker.reset({ keepView: true });
                updatePreview();
            }
            cfg.afterSave?.();
            // Jump the Change a Shift section to show what was just recorded.
            if (stillHere) cfg.showInChangeAShift?.(member, dates[0]);
        } catch (err) {
            console.error(`[Admin] ${cfg.logLabel} save failed:`, err);
            // Whatever is said, a change staged on a day that DID land was cleared, and is named (admin-own-write.js).
            _say('error', withClearedDays(unconfirmedWriteLine(err, 'this booking', 'Saved Changes')
                // Signed out while a chunk waited (claim-retry.js): held for that account, and
                // earlier chunks may have landed — the same check either way (v24.37). Or refused
                // because an earlier write on this page is unconfirmed (v24.39).
                ? '⚠ ' + ((/** @type {any} */ (err)).partialCommit ? signedOutLine('the rest of this booking', 'Saved Changes') : saveFailureMessage(err))
                : (/** @type {any} */ (err)).partialCommit
                // A long range failed mid-way after earlier chunks committed. recordRangeOverrides
                // has already resynced the Saved-changes list from Firestore, so the admin can see
                // exactly what did land before retrying (v16.25). A later part REFUSED because a
                // colleague had changed one of its days is said as that, not as the connection (v25.90).
                ? ((/** @type {any} */ (err)).code === DELETE_REFUSED
                    ? '⚠ Someone else has changed a day in this range, so it stopped part-way — some days are saved. The saved changes list has been refreshed; check it before trying again.'
                    : '⚠ The connection dropped part-way — some days may already be saved. The saved changes list has been refreshed; check it before trying again.')
                : (/** @type {any} */ (err)).message === 'cache/load-failed'
                    // The initial saved-changes read never succeeded, so recordRangeOverrides refused to
                    // write against an empty cache (would duplicate overrides / erase a worked Sunday).
                    ? `⚠ ${RETRY_LINE}`
                    : (/** @type {any} */ (err)).message === 'auth/session-expired'
                        ? "⚠ You've been signed out — please sign in again."
                        // Everything else is the week grid's own wording (whole-app check): a refused
                        // write (`permission-denied`) is a sign-in problem, not the connection.
                        : '⚠ ' + saveFailureMessage(err), /** @type {any} */ (err)?.cleared ?? []));
        } finally {
            // Restore the button LABEL only — let updatePreview() govern the disabled state. On the
            // SUCCESS path picker.reset() has already cleared the range and updatePreview() disabled
            // the button (empty selection); forcing disabled=false here left the primary action
            // clickable with nothing selected and an empty-state preview. updatePreview() is correct
            // for BOTH outcomes (success → empty → disabled; error/no-op → range kept → enabled) (v16.19).
            saveBtn.textContent = cfg.savingLabel;
            saving = false;
            setSaveInFlight(false);
            updatePreview();
        }
    });

    return { updatePreview, saveBtn };
}
