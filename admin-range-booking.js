// @ts-check
// admin-range-booking.js — shared skeleton for the two admin.html date-range booking
// sections (Annual Leave Booking + Sick Days Recording): dropdown + range picker → live preview →
// a checked Firestore save via recordRangeOverrides. The per-section differences (range-length rule,
// preview copy, the AL over-entitlement pre-save check, which boxes refresh) are passed in as
// config/hooks; admin-al.js and admin-sick.js are thin wrappers over this factory (they keep their
// own public exports).
//
// Owns: element lookup by prefix, dropdown population (the remembered member set through its options),
//   the shared preview guard chain (no member / no dates / bad range), rest-day counting
//   via isWorkingDate, the change-listener wiring, and the whole save→feedback→refresh flow
//   incl. the session-expired vs generic error split.
// Does NOT own: the AL entitlement maths, the AL confirm-bar flag, the spare-shift warning or which
//   rest days are skipped — admin-al.js injects them via the preSave / renderReady / project hooks (the
//   rules themselves are admin-al-projection.js, admin-al-spare-note.js and al-swapped-days.js).
//   NEITHER CARD ASKS ABOUT A REST DAY (owner decision): the leave card skips each one and its
//   preview and receipt name them.
//
// ── ONE PICTURE OF THE MEMBER, AND THE SAVE ACTS ON THE ONE ON SCREEN NOW ──────────────────────
//
// What a save will do is decided by `_plan` — the record as it stands — and the preview draws it.
// The Save click decides AGAIN, at the click, and refuses while the member's records are not read
// yet (or the read failed): otherwise the over-allowance check, the skipped rest days and the receipt
// come from the cache as it stood while the write decides again from what arrived — one save, two
// pictures of the member. The week grid refuses in the same state, in the same words.

import { teamMembers } from './roster-data.js';
import { dayKindOn } from './christmas-leave.js';
import { recordRangeOverrides, formatDisplay, buildMemberDateMap, isWorkingDate, isSaveInFlight, setSaveInFlight,
         hasOverrideAuthorityFor, getAllOverrides } from './admin-overrides.js';
import { loadFailedFor, DELETE_REFUSED } from './admin-override-store.js';
import { keepWholeHtml, receiptListNode } from './admin-period-dates.js';
import { buildRangePicker, getDateRange } from './admin-rangepicker.js';
import { buildSaveReceipt } from './admin-save-receipt.js';
import { rangeSundayCorrections, yearShiftWords, sundayShiftWords, bookingTally } from './admin-al-projection.js';
import { holdFeedback, fadeFeedback } from './feedback-line.js';
import { clearedDaysLine, withClearedDays } from './admin-own-write.js';
import { setStatus } from './status-text.js';
import { unconfirmedWriteLine, saveFailureMessage, signedOutLine, SIGNED_OUT_CODE } from './claim-retry.js';
/** A failed read's way back: the Saved Changes card's own ↻ Try again (admin-override-store.js), never a reload, which
 *  re-runs sign-in and every card and throws away what is staged in the week grid. */
const RETRY_LINE = 'Couldn’t load this member’s saved changes — open Saved Changes and select ↻ Try again.';

/**
 * Why a card cannot yet say anything about `member`'s records — the preview's empty state and the Save click's
 * refusal, in the week grid's words. The PREVIEW redraws itself when the read lands (`_onAfterLoad`), so it asks
 * nothing of the reader while it loads; a refused click is told to press again.
 * @param {string} member @param {{ preview?: boolean }} [o] @returns {string}
 */
function unreadLine(member, { preview = false } = {}) {
    return globalThis.navigator?.onLine === false
        ? "You’re offline, so this member’s saved changes can’t be checked — reconnect, then try again."
        : loadFailedFor(member) ? RETRY_LINE
            : preview ? "Loading this member’s saved changes…"
            : "Still loading this member’s saved changes — try again in a moment.";
}

/**
 * What a range booking's failed save says, by what went wrong. Each sends the reader somewhere different.
 * @param {unknown} err
 * @returns {string}
 */
function rangeFailureLine(err) {
    const e = /** @type {{ partialCommit?: boolean, code?: string, message?: string }} */ (err ?? {});
    // Signed out while a chunk waited (claim-retry.js), said of THIS BOOKING, or of the rest of it once a part
    // landed; or refused because an earlier write on this page is unconfirmed, said as it is either way.
    const unsure = unconfirmedWriteLine(err, 'this booking', 'Saved Changes');
    if (unsure) return '⚠ ' + (e.partialCommit && e.code === SIGNED_OUT_CODE ? signedOutLine('the rest of this booking', 'Saved Changes') : unsure);
    // A long range failed mid-way after earlier chunks committed. recordRangeOverrides has already resynced the Saved
    // Changes list from Firestore, so the admin can see exactly what did land before retrying. A later part REFUSED
    // because a colleague had changed one of its days is said as that, not as the connection.
    if (e.partialCommit) return e.code === DELETE_REFUSED
        ? '⚠ Someone else has changed a day in this range, so it stopped part-way — some days are saved. The saved changes list has been refreshed; check it before trying again.'
        : '⚠ The connection dropped part-way — some days may already be saved. The saved changes list has been refreshed; check it before trying again.';
    // The initial saved-changes read never succeeded, so recordRangeOverrides refused to write against an empty cache
    // (it would duplicate records or erase a worked Sunday).
    if (e.message === 'cache/load-failed') return `⚠ ${RETRY_LINE}`;
    if (e.message === 'auth/session-expired') return "⚠ You’ve been signed out — please sign in again.";
    // Everything else is the week grid's own wording: a refused write (`permission-denied`) is a
    // sign-in problem, not the connection.
    return '⚠ ' + saveFailureMessage(err);
}

/**
 * Bring `el` into view inside the desktop side column, ONLY where that column scrolls inside itself (admin.css →
 * `.col-side`, from 1024px), else on a laptop the Record button can sit under the column's foot with nothing to
 * say the next step is there. `nearest` moves the column no further than it
 * must, and its scroll padding keeps the button clear of the fades at both edges. On a phone the column does not
 * scroll and nothing moves: the window is the member's own to scroll, and a calendar pushed up under a thumb that
 * has just picked a day is worse than a button one swipe below. Instant under reduced motion.
 * @param {HTMLElement} el
 */
function revealInSideColumn(el) {
    const col = /** @type {HTMLElement|null} */ (el.closest?.('.col-side') ?? null);
    if (!col || col.scrollHeight - col.clientHeight < 1 || !/auto|scroll/.test(getComputedStyle(col).overflowY)) return;
    el.scrollIntoView({ block: 'nearest', behavior: globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

/** What the writer answered: the days it wrote, the Sundays it set as rest days, and the staged changes it cleared.
 *  @typedef {Awaited<ReturnType<typeof recordRangeOverrides>>} RangeWritten */

/**
 * What the booking recorded, by the preview's own tally (`bookingTally`) — only when the writer wrote the
 * plan's days: a receipt may not name a day it did not change. An Absence
 * card's projection has no leave lists, so its count is the days written.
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
 * The receipt's lines once the write has answered. The Sundays are named only when the writer set exactly
 * those — the count it returns is the one fact about them that comes back, and a receipt may not name a day it
 * did not change. …And a change staged in Change a Shift on a booked day, which the booking cleared (admin-own-write.js).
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
 *   guard (AL: captures + resets the over-limit-confirmed flag, even on an early return).
 * @param {(ctx: { member: string, dates: string[], memberObj: any, ovByDate: Map<string, any>|null })
 *   => any} [cfg.project]  WHAT THIS SAVE WILL DO — given the stored state. Its result is handed to `renderReady`
 *   as `projection` so the preview can describe the save truthfully rather than describing the roster,
 *   and its `counts.writing` decides whether Save has anything to record. Both cards supply one (the
 *   Absence card's means a range whose days are all left as they are cannot be saved);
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
    // Through the options, not `.value`: a remembered member no longer listed leaves the dropdown as it was, where
    // `.value` would empty it.
    if (cfg.lastMember) {
        for (const o of cfg.memberSelect.options) if (o.value === cfg.lastMember) { o.selected = true; break; }
    }
    cfg.syncMemberDisplay();

    // The member dropdown is kept in sync by the fieldMember change handler in admin-app.js; it is hidden,
    // so it needs no change handler of its own.

    /** The raw range; validation (incl. too-long) happens in updatePreview. @returns {string[]|null} */
    function getDates() {
        return getDateRange(fromInput.value, toInput.value);
    }

    /** True while this card's save is waiting on the server. */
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
        // `isWorkingDate` but is skipped, so writes nothing.
        const toWrite = projection ? projection.counts.writing : workDays;
        // The worked Sundays the writer sets as rest days — only ever alongside a day of the booking.
        const sundays = toWrite > 0 ? rangeSundayCorrections({ dates, memberObj, ovByDate }) : [];
        // The first day WRITTEN, for Change a Shift to show once saved: a range can start on a rest day the week before.
        const firstWritten = projection?.writing?.[0] ?? dates.find(d => !!memberObj && !!ovByDate && isWorkingDate(memberObj, d, ovByDate)) ?? dates[0];
        return { memberObj, ovByDate, restCount, workDays, projection, toWrite, sundays, firstWritten };
    }

    function updatePreview() {
        const member = cfg.memberSelect.value;
        const dates  = getDates();

        if (!member)                         { _setEmpty('Select a staff member in Change a Shift.'); return; }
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

        // "Is there anything to write?". `saving` first: this runs on a date change and admin-app's
        // _refreshAlPreview, so while a held save waits it would re-arm Save from the form alone — and
        // the held save's new documents are not in the cache yet, so a second tap books every day again.
        saveBtn.disabled = saving || p.toWrite === 0;
    }

    /**
     * The days this save changes or leaves alone that its headline does not say, as receipt lines: the rest
     * days the leave card skips (.claude/rules/admin.md → "AL on a rest day": the receipt names the days it
     * left alone) — named differently when leave already stands on one — and the worked Sundays set as rest
     * days. A card adds lines of its own for days only it knows how to word (`cfg.leftAloneLines`: the
     * Absence card's).
     *
     * Read from the SAME plan the click checked, so it cannot disagree with what the write does. Built BEFORE
     * the write, because a day named as already holding leave is a fact about the record the save found. The
     * Sundays are confirmed against the writer's own count afterwards.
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
            leftAlone: [...(skipped.length ? lines({ skipped, keptLeave, fromRange: true }) : []), ...(cfg.leftAloneLines?.(plan.projection, plan.ovByDate) ?? [])],
            sundays: plan.sundays.length ? lines({ toSave: plan.sundays.map(date => ({ date, type: 'correction', value: 'RD' })) }) : [],
        };
    }

    /**
     * The success line, with the member's name kept on ONE line ("Forrester-Blackstock" must not break off at
     * 390px). The name goes in a nowrap span — the Change a Shift preview does the same with its `<strong>` —
     * built as nodes, like `setStatus`, because the name is data. `textContent` still reads back the whole
     * sentence.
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
            wrap.appendChild(receiptListNode(doc, lines));
            feedbackEl.appendChild(wrap);
        }
    }

    function onDateChange() {
        cfg.beforePreview?.();
        updatePreview();
        cfg.afterDateChange?.();
        // A whole range picked: its next step is the Record button, under the preview just drawn.
        if (fromInput.value && toInput.value) revealInSideColumn(saveBtn);
    }
    fromInput.addEventListener('change', onDateChange);
    toInput.addEventListener('change', onDateChange);
    // Each day in the month carries its KIND for the member chosen (`dayKindOn`: what the Calendar draws, a record on
    // the day included), so a design can colour it — Satin's register (SATIN_DESIGN_LANGUAGE.md §3.4): a rest day,
    // which never uses a leave day, reads as one before it is picked. None while nobody is chosen — AND NONE FROM
    // RECORDS THAT HAVE NOT BEEN READ, the preview's own rule (updatePreview): an unread slice is empty, so a day
    // already holding leave would be painted as the roster's shift until the read landed.
    // `refreshLeaveViews` repaints the month once it has.
    //
    // THE MEMBER'S DAY MAP IS BUILT ONCE PER CACHE, NOT PER HOVER: a mouse over a half-drawn range redraws the month
    // on every day it crosses, and each redraw would pass over the whole override cache. The store replaces its array
    // on every change (admin-override-store.js `mutateCache`, `setAllOverrides`, a read), so the array's identity
    // says when the map is stale.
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

    /** Is the card still on this member and range? The picker stays live while a save waits. @param {string} member @param {string[]} dates */
    const _stillOn = (member, dates) => cfg.memberSelect.value === member && String(getDates()) === String(dates);

    /**
     * The write has answered: say what it recorded, clear the range, and show the days in Change a Shift.
     * @param {RangeWritten} written @param {string} member @param {string[]} dates
     * @param {ReturnType<typeof _plan>} plan @param {ReturnType<typeof _receipt>} receipt
     */
    function _onWritten(written, member, dates, plan, receipt) {
        if (!written.workingCount) {
            _say('error', '⚠ No working days in that range — nothing to record.');
            feedbackEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            return;
        }
        const lines = writtenLines(receipt, plan.sundays, written);
        const { recorded, held, free, capFreed, shift, lieu } = recordedFigures(plan, written.workingCount);
        _say('success');
        // Through setStatus even though the string arrives from a CONFIG CALL — `successFeedback`
        // returns '✓ Recorded …', which no regex in status-glyph-parity can see.
        _showSaved(cfg.successFeedback(recorded, member, held, free, capFreed, shift, lieu), member, lines);
        // A receipt that names days does not time out — the week grid's rule: a manager
        // checking it against a paper request can outlast any number picked here.
        if (!lines.length) fadeFeedback(feedbackEl, 'feedback', 7000);
        // The form resets and Change-a-Shift scrolls into view below, so also fire
        // the bottom toast — confirmation must be visible regardless of scroll.
        cfg.showSuccess?.(cfg.successToast(recorded, member, held, free, capFreed, shift, lieu));

        // A SAVE THAT LANDS LATE MAY FIND THE PAGE MOVED ON (slow, or held offline until the signal came
        // back, while the admin went on to somebody else). The range and the jump belong to the member it
        // was for — only while the card is still on them; otherwise the dates being picked for the next
        // person would be cleared, and the page pulled back. And only while the card still shows THIS
        // range: the picker stays live during a save, so an admin can already be picking the same member's
        // next range when a slow one lands, and clearing it would throw that work away.
        const stillHere = _stillOn(member, dates);
        // The range clears; the MONTH stays (owner decision): moving the picker
        // back to today would cross a year after a next-year booking, and switch the banner above to
        // this year's figures beside "✓ Recorded".
        // Its `change` redraws the preview (`onDateChange`); the save's `finally` draws it once more for both outcomes.
        if (stillHere) picker.reset({ keepView: true });
        cfg.afterSave?.();
        // Jump the Change a Shift section to show what was just recorded.
        if (stillHere) cfg.showInChangeAShift?.(member, plan.firstWritten);
    }

    /**
     * THE BUTTON GOING DISABLED DOES NOT TAKE THE KEYBOARD WITH IT (the week grid's rule, admin-week-editor.js):
     * a save that cleared the range leaves Record disabled, so focus goes to the line saying what happened.
     */
    function _handFocusOn() {
        const now = globalThis.document?.activeElement;
        if (saveBtn.disabled && (!now || now === saveBtn || now === globalThis.document?.body)
            && feedbackEl.textContent?.trim()) feedbackEl.focus({ preventScroll: true });
    }

    saveBtn.addEventListener('click', async () => {
        // A disabled button ignores a tap AND `.click()` (HTML), so "Save anyway" pressed while this is
        // disabled never arrives here (the cards clear their flag after the press); this guards the listener.
        if (saving) return;
        // Read BEFORE anything below disables this button (an engine may drop focus as it does): a press from the
        // keyboard, or "Save anyway" handing focus back here (admin-confirm-bar.js), is handed on at the end.
        const hadFocus = globalThis.document?.activeElement === saveBtn;
        // onClick runs before the guard so a section (AL) can capture + reset per-click state
        // even on an early return.
        cfg.onClick?.();

        const member = cfg.memberSelect.value;
        const dates  = getDates();
        if (!member || !dates || !dates.length) return;

        // NOT ON A RECORD THAT HAS NOT BEEN READ (header) — the week grid's refusal, in its words.
        if (!hasOverrideAuthorityFor(member)) { _say('error', `⚠ ${unreadLine(member)}`); return; }
        // …NOR ON AN ALLOWANCE STILL BEING READ: the member's records can be granted before the clerks'
        // allowances arrive, so the leave card hands a wait (`beforeCheck`), bounded, and its check then runs
        // on what arrived. Locked meanwhile, as a save is; and the page may have moved on, so the save goes
        // on only for the member and range still on screen.
        const waitFor = cfg.beforeCheck?.();
        if (waitFor) {
            saving = true;
            saveBtn.disabled = true;
            // The button says why it is held: the wait can be seconds, and the banner's words sit above the picker.
            saveBtn.textContent = 'Checking…';
            try { await waitFor; } finally { saving = false; saveBtn.textContent = cfg.savingLabel; updatePreview(); }
            if (!_stillOn(member, dates)) return;
        }
        // THE SAVE ACTS ON THIS MOMENT'S PLAN, NOT THE PREVIEW'S (header): the receipt names what it skips.
        const plan = _plan(member, dates);

        if (cfg.preSave && cfg.preSave({ member, dates, memberObj: plan.memberObj })) return;

        // ONE WRITE AT A TIME ON THIS PAGE. This card and Change a Shift each read the same day's existing
        // record and each replace it; run together, both would delete the old document and each write a new
        // one, leaving two for the day. The grid's in-flight flag is the shared lock.
        if (isSaveInFlight()) {
            _say('error', '⚠ Another change is still saving — try again when it has finished.');
            return;
        }
        _say('');
        saving = true;
        setSaveInFlight(true);
        saveBtn.disabled    = true;
        // No count on the button: the range's length is neither the days charged nor
        // the days written ("Saving 7 days…" under a preview of "4 days" over a Spare week).
        saveBtn.textContent = 'Saving…';

        // Before the write: see `_receipt`.
        const receipt = _receipt(member, plan);

        try {
            const written = await recordRangeOverrides({
                type: cfg.overrideType, value: cfg.overrideValue, memberName: member, dates, changedBy: cfg.getCurrentUser() ?? '',
            });
            _onWritten(written, member, dates, plan, receipt);
        } catch (err) {
            console.error(`[Admin] ${cfg.logLabel} save failed:`, err);
            // Whatever is said, a change staged on a day that DID land was cleared, and is named (admin-own-write.js).
            _say('error', withClearedDays(rangeFailureLine(err), /** @type {{ cleared?: any[] }} */ (err ?? {}).cleared ?? []));
        } finally {
            // Restore the button LABEL only — updatePreview() governs the disabled state, correct for BOTH
            // outcomes (success → range cleared → empty → disabled; error/no-op → range kept → enabled).
            // Forcing disabled=false would leave the primary action clickable with nothing selected.
            saveBtn.textContent = cfg.savingLabel;
            saving = false;
            setSaveInFlight(false);
            updatePreview();
            if (hadFocus) _handFocusOn();
        }
    });

    // A caller's redraw (another member, a record saved or read: admin-app.js `refreshLeaveViews`) repaints the days'
    // kinds with the preview, so the two never describe different records.
    return { updatePreview: () => { updatePreview(); picker.refresh(); }, saveBtn };
}
