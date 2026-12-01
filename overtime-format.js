// @ts-check
/**
 * overtime-format.js — the PURE client side of Overtime: how a window, a phase and a day's answer are put
 * into words, and the one piece of arithmetic the browser is allowed to do about time.
 *
 * No DOM, no Firebase: every branch is Node-testable, and every import must stay Node-loadable — the
 * invariant is Node-testability, not an empty import list.
 *
 * ── THE CLIENT CLOCK IS PRESENTATIONAL, AND THAT IS THE WHOLE POINT OF `clockOffset` ── The server decides
 * whether a submission is in time; the page only SAYS whether a form is open, correcting a device clock by
 * `getMyOvertimeState`'s `serverNow`.
 *  1. **Subtract the round trip.** A naive `serverNow - Date.now()` folds seconds of poor signal into the
 *     offset, on a feature that turns on a 12:00 boundary.
 *  2. **Never let the client refuse.** `submitDisposition` returns `'closed'` only past the deadline by MORE
 *     than the grace band; inside it, `'check-with-server'`. A client refusal denies somebody who was in time
 *     with no recourse; a server rejection at least gives a true message.
 */

// WHERE THE WEEK STANDS is overtime-phase.js's, and THE CLOCK — the six decisions a member's own clock may make about
// a deadline — is overtime-clock.js's: each imported from its own module, never through this one.
import { deadlineLabel } from './overtime-phase.js';
import { getShiftBadge, formatISO, isSunday } from './roster-data.js';
import { releaseRequestLine } from './overtime-sunday-release.js';
import { printedStamp, londonDate, londonClock, MONTH_ABB, MONTH_NAMES, DAY_NAMES_FULL } from './date-format.js';

/**
 * One day's stored Overtime answer, as the server canonicalises it (`normaliseDay`,
 * functions/overtime-core.js). Read from a document, so every reader checks it first.
 * @typedef {{ mode?: string, until?: string, from?: string, start?: string, end?: string, nextDay?: boolean,
 *             fullTwelve?: boolean, releaseRequested?: boolean }} OvertimeDay
 */

/**
 * ANSWERED, or merely started? A picked mode with nothing behind it is not answered — submitting it would put
 * a half-declaration under somebody's name. `start === end` is unfinished, not 24 hours (as
 * `shiftSpanMinutes`).
 * @param {{ mode?: string, start?: string, end?: string }|null|undefined} answer
 * @returns {boolean}
 */
export function dayUnfinished(answer) {
    if (!answer || !answer.mode) return true;
    return answer.mode === 'custom' && (!answer.start || !answer.end || answer.start === answer.end);
}

/**
 * A window's unanswered dates IN WINDOW ORDER — one list for both the count and the day an error walks to, so
 * they cannot disagree.
 * @param {Record<string, any>} answers
 * @param {string[]} dates the window's dates, in order
 * @returns {string[]}
 */
export function unfinishedDates(answers, dates) {
    return dates.filter(d => dayUnfinished(answers?.[d]));
}

/**
 * What a re-read after a TIMED-OUT submission can establish. Aborting stops our wait, not the server's write
 * — so when the re-read fails there is no honest answer, and "it did not save" invites a contradictory second
 * submission.
 * `gone`: a member WITHDRAWN meanwhile no longer sees the window — not "it didn't reach the server".
 * `not-saved`: **the week is still ours and our answer is not in it.**
 * `saved` requires OUR mutation id: every device of a member shares one uid, so another tab's submission is
 * otherwise indistinguishable.
 * @param {boolean} stateOk did the re-read succeed at all?
 * @param {{ lastMutationId?: string|null }|null|undefined} freshSubmission the re-read submission for this week
 * @param {string|null} pendingMutationId the id of the submission whose response we never saw
 * @param {boolean} [windowPresent=true] did the re-read still return this week to this member?
 * @returns {'saved'|'not-saved'|'unknown'|'gone'}
 */
export function reconcileVerdict(stateOk, freshSubmission, pendingMutationId, windowPresent = true) {
    if (!stateOk) return 'unknown';
    if (!windowPresent) return 'gone';
    const last = freshSubmission?.lastMutationId;
    return last && last === pendingMutationId ? 'saved' : 'not-saved';
}

/**
 * Did a WRITE end without saying whether it happened (timeout, cut-off answer, unnamed `http-5xx`)? Then only
 * a re-read can tell — never "it failed". Every Overtime write asks.
 * @param {{ ok: boolean, code?: string, status?: number }} r
 */
export const writeOutcomeUnknown = (r) => !r.ok && (r.code === 'timeout' || r.code === 'network'
    || (Number(r.status) >= 500 && r.code === `http-${r.status}`));

/**
 * Did WE win the write the server now refuses as a conflict? Usually somebody else saved, but this member's
 * own timed-out request may have landed late, and the two want opposite words. Only the server's winning id
 * tells them apart.
 * @param {string|null} pendingMutationId
 * @param {string|null|undefined} lastMutationId the id the server says is stored
 * @returns {boolean}
 */
export function conflictIsOurs(pendingMutationId, lastMutationId) {
    return !!pendingMutationId && lastMutationId === pendingMutationId;
}


/**
 * A duty's length in minutes, overnight-aware ("22:00–07:00" is nine hours — every dispatcher night turn).
 * Null for anything not a pair of HH:MM times, so an unknown day has no length. EQUAL TIMES ARE NOT 24 HOURS:
 * malformed, so null — `offersFullTwelve` needs a POSITIVE fact to withhold.
 * @param {string|null|undefined} start @param {string|null|undefined} end
 * @returns {number|null}
 */
export function shiftSpanMinutes(start, end) {
    const re = /^([01]\d|2[0-3]):([0-5]\d)$/;
    const s = typeof start === 'string' ? start.match(re) : null;
    const e = typeof end === 'string' ? end.match(re) : null;
    if (!s || !e) return null;
    const sm = Number(s[1]) * 60 + Number(s[2]);
    const em = Number(e[1]) * 60 + Number(e[2]);
    if (em === sm) return null;
    return em > sm ? em - sm : em + 1440 - sm;
}

/**
 * The same declaration? Structural and order-independent: the form's and the server's copies may differ in
 * key ORDER only.
 * @param {OvertimeDay|null|undefined} a @param {OvertimeDay|null|undefined} b
 */
export function sameAnswer(a, b) {
    return stableStringify(a ?? null) === stableStringify(b ?? null);
}

// ── Words ───────────────────────────────────────────────────────────────────────────────────────

/**
 * Parse "YYYY-MM-DD" into its parts without going near a timezone.
 * @param {string} iso
 */
function parts(iso) {
    const [y, m, d] = String(iso).split('-').map(Number);
    return { y, m, d, dow: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
}

/**
 * "Sat 5 Sep" — the compact form used in rows and chips.
 * @param {string} iso
 */
export function shortDate(iso) {
    const p = parts(iso);
    return `${DAY_NAMES_FULL[p.dow].slice(0, 3)} ${p.d} ${MONTH_ABB[p.m - 1]}`;
}

/**
 * "Saturday 5 September 2026" — the full form used in headings.
 * @param {string} iso
 */
export function longDate(iso) {
    const p = parts(iso);
    return `${DAY_NAMES_FULL[p.dow]} ${p.d} ${MONTH_NAMES[p.m - 1]} ${p.y}`;
}

/**
 * "Week ending Saturday 5 September 2026" — how staff name a roster week, in full.
 * @param {string} weekEnding
 */
export function weekLabel(weekEnding) {
    return `Week ending ${longDate(weekEnding)}`;
}

/**
 * "Sun 30 Aug – Sat 5 Sep".
 * @param {string} weekStart
 * @param {string} weekEnding
 */
export function weekSpan(weekStart, weekEnding) {
    return `${shortDate(weekStart)} – ${shortDate(weekEnding)}`;
}

/**
 * The seven Sunday→Saturday ISO dates of a roster week — the one client copy, mirroring the server's
 * authoritative `weekDates`. UTC arithmetic, so no device time zone moves a date.
 * @param {string} weekStart
 */
export function weekDates(weekStart) {
    const [y, m, d] = String(weekStart).split('-').map(Number);
    return Array.from({ length: 7 }, (_, i) => new Date(Date.UTC(y, m - 1, d + i)).toISOString().slice(0, 10));
}

/**
 * When a printed sheet came out: "Tue 8 Sep 2026 · 14:07". Not `deadlineLabel` with a flag: the YEAR matters,
 * as a printout goes in a folder. London wall-clock.
 * @param {number} ms
 */
export function printedLabel(ms) {
    if (!ms) return '';
    // `printedStamp` owns the WHOLE line including the word "Printed", so every printable surface
    // words it alike. London for both halves (`londonClock`, not `formatClock`), like the deadlines.
    return printedStamp(londonDate(ms), londonClock(ms));
}

/**
 * The line that makes a PRINTED sheet honest about its age: "As at" when the availability was READ — stamped
 * at render, never on `beforeprint` (absent on iOS Safari anyway).
 * @param {number} nowMs corrected server time at the moment the workspace was rendered
 */
export function asAtLine(nowMs) {
    // No directional word ("above"/"below"): this line is authored for a layout it is never seen in.
    return `Availability as at ${deadlineLabel(nowMs)} — it can change until the final deadline.`;
}

/**
 * How long ago a declaration was made, coarse and RELATIVE (a nineteen-day-old answer may predate a roster
 * since planned around), in London DATES — "yesterday" is the day before, not 24 hours. Null when there is
 * nothing to date.
 * @param {number|null|undefined} ms when the declaration was last changed
 * @param {number} nowMs corrected server time
 * @returns {string|null}
 */
export function declaredAgo(ms, nowMs) {
    if (!ms || !nowMs || ms > nowMs) return null;
    // CALENDAR days in London, not elapsed 24-hour blocks, which err toward FRESHER — the costly
    // direction. Both dates sit at local noon, so the rounding absorbs a clock change.
    const days = Math.round((londonDate(nowMs).getTime() - londonDate(ms).getTime()) / 86_400_000);
    // Retention deletes a window ~13 weeks after its Saturday, so an age past 120 days is a corrupt
    // or missing timestamp. Better absent than absurd.
    if (days > 120) return null;
    if (days === 0) return 'today';
    if (days === 1) return 'yesterday';
    return `${days} days ago`;
}

/**
 * The standing receipt: "Submitted · updated Tue 18 Aug · 09:42" — the `✓` line does not survive a reload.
 * Null for an unsubmitted form: no hollow receipt.
 * @param {any} submission the member's own submission head, or null
 * @returns {string|null}
 */
export function receiptLine(submission) {
    if (!submission?.currentRevision) return null;
    const when = submission.updatedAt || submission.firstAcceptedAt;
    return when ? `Submitted · updated ${deadlineLabel(when)}` : 'Submitted';
}

/**
 * The Manager row's words for a planning week. `missed` is deliberately blunt: nobody was asked, and it must
 * not read as "nobody was needed".
 * @param {string} state
 * @returns {{ label: string, tone: 'ok'|'warn'|'bad'|'done' }}
 */
export function rowStateCopy(state) {
    switch (state) {
        // "Form open", never "window" — that is our word for the record, never theirs.
        case 'created':                    return { label: 'Form open',    tone: 'ok'   };
        // A created week whose final deadline has gone. Neutral tone: a closed week is the normal end
        // state, and still worth reading as the record of what was planned from.
        case 'created-closed':             return { label: 'Form closed',  tone: 'done' };
        // The scheduler opens this overnight, so the row must not read as a demand.
        case 'not-created':                return { label: 'Opens automatically overnight', tone: 'warn' };
        // After the overnight that did not come. Naming the Create button is deliberate: the reviewer
        // cannot restart a scheduled job, and the button works whatever stopped it.
        case 'not-created-overdue':        return { label: 'Did not open overnight · create it here', tone: 'bad' };
        // Still opens automatically, but late enough to be worth a look: the first deadline has
        // gone, so anyone answering now misses the draft roster.
        case 'not-created-initial-passed': return { label: 'No form yet · first deadline has passed', tone: 'bad' };
        // Past the last roster year the app holds (`CONFIG.MAX_YEAR`): the server refuses to make it,
        // overnight or by hand, until the admin raises the year — so no promise, and no button.
        case 'not-created-beyond-roster':  return { label: 'Cannot open · past the end of the app\'s roster · tell the admin', tone: 'bad' };
        default:                           return { label: 'Missed · no form was opened, so nobody was asked', tone: 'bad' };
    }
}

/**
 * "1 of 1 received · 0 no response" — the second clause is never dropped. NO RESPONSE IS NOT "UNAVAILABLE":
 * seven unavailable days IS a response; silence is unknown. Merging them lets a clerk read silence as a
 * decision — the misreading this feature exists to prevent.
 * @param {number} expected
 * @param {number} received
 */
export function countsCopy(expected, received) {
    const noResponse = Math.max(0, expected - received);
    const forms = expected === 1 ? 'form' : 'forms';
    return `${received} of ${expected} ${forms} received · ${noResponse} no response`;
}

/**
 * Which availability modes a day may offer.
 * AN OVERNIGHT DUTY OFFERS NO "AFTER" AND NO "BEFORE & AFTER": its `end` is the NEXT morning
 * (OVERTIME_AVAILABILITY.md → "Overnight duties"). Roster-derived shortcuts exist ONLY where an authoritative
 * duty time is known.
 * THE 12-HOUR ANSWER IS NO LONGER A MODE (owner): it is the `fullTwelve` flag; a saved `twelve_hours` still
 * renders.
 * ONE BOTH-SIDES ANSWER PER DAY (owner): on a worked day `before_after` replaces `all_day` (stored clock
 * times; a later roster change is flagged by `answerAnchorStale`); all_day stays where before_after cannot be
 * offered, and a saved one still renders. Single-select: twelve hours is the ceiling every plan is held to,
 * not something granted.
 * @param {{hasTime?: boolean, overnight?: boolean, rosteredMinutes?: number|null}|null} ctx
 * @returns {string[]}
 */
export function modesFor(ctx) {
    if (!ctx || !ctx.hasTime) return ['unavailable', 'all_day', 'custom'];
    if (ctx.overnight) return ['unavailable', 'all_day', 'before', 'custom'];
    return ['unavailable', 'before', 'after', 'before_after', 'custom'];
}

/**
 * Should this day ASK the willingness question? Not when its EFFECTIVE roster already reaches 720 minutes.
 * Withholding needs a POSITIVE fact: an unreadable length shows the tick.
 * @param {{rosteredMinutes?: number|null}|null} ctx
 */
export function offersFullTwelve(ctx) {
    return !(Number.isFinite(ctx?.rosteredMinutes) && /** @type {number} */ (ctx?.rosteredMinutes) >= 720);
}

/**
 * What a failed submit SAYS (pure, every branch pinned). A server refusal IS a response, so no connection
 * advice there. `dayLabel` names the day to re-choose; the caller pairs it with `focusDay`.
 * @param {string} code
 * @param {string|null} dayLabel e.g. "Wed 2 Sep", or null when the refusal names no day
 * @returns {string}
 */
export function submitFailureCopy(code, dayLabel) {
    if (dayLabel) return `Your answer for ${dayLabel} couldn't be accepted — choose that day again and resubmit.`;
    switch (code) {
        // Nothing left the phone: its sign-in could not be refreshed for want of a network.
        // Never "reload" — that throws the unsent answers away. (`network` and a code-less 5xx
        // never arrive here: the form reconciles them, `writeOutcomeUnknown`.)
        case 'offline':    return 'Couldn\'t reach the server, so nothing was sent. Check your connection and try again — your answers are still here.';
        case 'no-session': return 'Your sign-in has expired. Reload the page and sign in again.';
        // Server-side refusals: the request ARRIVED, so connection advice would be a false lead.
        case 'write-failed': return 'The server couldn\'t save just now. Try again in a moment.';
        // NOT a fault and NOT retryable: "try again" would loop on a refusal every time.
        case 'withdrawn':    return 'You\'re no longer being asked about this week. Speak to your manager if that\'s wrong.';
        case 'not-a-participant': return 'This week isn\'t open to you. Speak to your manager if that\'s wrong.';
        case 'no-window':  return 'This week is no longer open, so nothing was saved.';   // gone: "try again" loops
        default:           return `Couldn't save. Try again in a moment — if it keeps happening, tell the admin (code: ${code}).`;
    }
}

/**
 * One day's stored answer, in words. The inverse of what the form writes.
 * @param {OvertimeDay|null|undefined} day
 */
export function answerCopy(day) {
    const base = answerWindowCopy(day);
    // The willingness rides on the END of the window, never in place of it: the window is where a
    // duty may sit, the suffix how far it may run. It attaches ONLY to a real availability window —
    // the server refuses `fullTwelve` beside `unavailable`, and a chip drawing an impossible state
    // makes a reviewer doubt the rest of the panel.
    const attaches = !!day && typeof day === 'object' && day.fullTwelve === true
        && WINDOW_MODES.has(day.mode);
    return attaches ? `${base} · would work up to 12 hours` : base;
}

/** The modes that describe a window a duty could sit in — everything except "not available". Asked with a
 *  day's mode, which a Sunday request alone does not carry. @type {Set<string|undefined>} */
const WINDOW_MODES = new Set(['all_day', 'twelve_hours', 'before', 'after', 'before_after', 'custom']);

/** The WINDOW half, alone. @param {OvertimeDay|null|undefined} day */
function answerWindowCopy(day) {
    if (!day || typeof day !== 'object') return 'Not answered';
    switch (day.mode) {
        case 'unavailable':  return 'Not available';
        case 'all_day':      return 'Available all day';
        // "IN TOTAL" IS THE WHOLE MEANING (owner, Aug 2026): twelve hours including whatever is
        // already rostered, not a twelve-hour turn on top. "FOR A FULL", matching the button the
        // member pressed: the chip follows the BUTTON, never the other way round — the record states
        // what the person was shown when they chose it.
        case 'twelve_hours': return 'Available for a full 12 hours in total';
        case 'before':       return `Available before ${day.until}`;
        case 'after':        return `Available after ${day.from}`;
        case 'before_after': return `Available before ${day.until} and after ${day.from}`;
        case 'custom':       return day.nextDay
            ? `Available ${day.start}–${day.end} next day`
            : `Available ${day.start}–${day.end}`;
        default:             return 'Not answered';
    }
}

/**
 * A frozen participant record withdrawn from its week.
 * ⚠️ THE SAME RULE EXISTS SERVER-SIDE (`isWithdrawn`, functions/overtime-core.js), as reviewers read
 * participants DIRECTLY. Both test the field against `true`; neither may loosen to truthiness — wrongly
 * withdrawn removes a person the reviewer should be chasing.
 * @param {{ withdrawn?: boolean }|null|undefined} participant
 */
export function isWithdrawn(participant) {
    return !!participant && participant.withdrawn === true;
}


/**
 * "Stopped by H. Croft, Wed 12 Aug" — the one action that removes a person from a count, so it must be
 * attributable. Either half may be missing. Avoids "withdrawn" (the field name): the question is whether they
 * are still being ASKED.
 * @param {any} participant  a participant document's fields, or none
 */
export function withdrawnLine(participant) {
    if (!isWithdrawn(participant)) return '';
    const by = typeof participant.withdrawnBy === 'string' && participant.withdrawnBy
        ? ` by ${participant.withdrawnBy}` : '';
    const when = participant.withdrawnAt
        // LONDON's date, not UTC's: a stop between midnight and 1am in summer is not the day before.
        ? `, ${shortDate(formatISO(londonDate(participant.withdrawnAt)))}` : '';
    return `Stopped${by}${when}`;
}

/**
 * Until when a Stop asking pressed NOW can be undone. Stopped on or before the first deadline → until it;
 * after it → while the week is open (`canRestoreNow`; OVERTIME_AVAILABILITY.md). An unknown deadline
 * under-promises.
 * @param {number} initialDeadlineAt @param {number} nowMs
 */
export function putBackWindow(initialDeadlineAt, nowMs) {
    if (Number.isFinite(initialDeadlineAt) && initialDeadlineAt > 0 && Number.isFinite(nowMs)) {
        return nowMs > initialDeadlineAt ? 'while the week is open' : `until the first deadline, ${deadlineLabel(initialDeadlineAt)}`;
    }
    return 'until the first deadline';
}

/**
 * True when a stored answer means the member offered nothing at all that day.
 * @param {OvertimeDay|null|undefined} day
 */
export function isUnavailable(day) {
    return !!day && day.mode === 'unavailable';
}

/**
 * A stored answer that offers SOMETHING. Never `!isUnavailable(day)`, which is true for a MISSING day and
 * would manufacture availability on a ring-round list; an unknown mode (a newer release's) is never positive.
 * @param {OvertimeDay|null|undefined} day
 */
export function isAvailableAnswer(day) {
    if (!day || typeof day !== 'object' || typeof day.mode !== 'string') return false;
    // WINDOW_MODES is exactly "known, and not `unavailable`"; consulting it stops this drifting from
    // the mode list.
    return WINDOW_MODES.has(day.mode);
}

/**
 * One day's roster as the REST of the app draws it: the shared badge (`getShiftBadge`, the one builder) plus
 * the duty times. Here, not in `overtime-roster.js` (Firebase), so `overtime-manager.js` stays Node-loadable.
 * Returns HTML of app-derived values only — no member input.
 * @param {{shift: string, hasTime: boolean, start: string, end: string, permanentShift?: string}|null} ctx
 * @returns {string}
 */
export function rosterBadge(ctx) {
    if (!ctx) return `<span class="ot-day-unknown">Roster unavailable</span>`;
    // ADMIN'S BADGE, NOT THE CALENDAR'S (owner): the TIME in the pill (`showTime`), as admin's
    // Change-a-Shift row draws it — the options beside it ("Before 06:20 / After 14:20") are about the
    // time. Same option and string admin passes, so one shift never renders two ways.
    return getShiftBadge(ctx.shift, { showTime: true, member: { permanentShift: ctx.permanentShift } });
}

/**
 * Has the roster moved under a saved answer anchored to it? Three modes store a duty boundary as a clock
 * time, so a roster change cannot re-point a declaration; the form SAYS SO rather than editing it. **Unknown
 * roster is not a changed roster** (`shift` null → false).
 * @param {OvertimeDay|null|undefined} day the stored answer
 * @param {{hasTime?: boolean, start?: string, end?: string}|null} shift the CURRENT roster context
 * @returns {boolean}
 */
export function answerAnchorStale(day, shift) {
    if (!day || typeof day !== 'object' || !shift) return false;
    switch (day.mode) {
        // A rest day has no boundary to compare against, so a shift-anchored answer has lost its
        // anchor entirely — which is exactly the case worth flagging, not one to skip.
        case 'before':       return !shift.hasTime || day.until !== shift.start;
        case 'after':        return !shift.hasTime || day.from  !== shift.end;
        case 'before_after': return !shift.hasTime || day.until !== shift.start || day.from !== shift.end;
        // The other three carry nothing taken from the roster, so it cannot invalidate them.
        default:             return false;
    }
}

/**
 * The badge tone of an answer. THREE, not two: no and nothing are opposites; `none` is unfilled, not a
 * quieter fill.
 * @param {OvertimeDay|null|undefined} day
 * @returns {'yes'|'no'|'none'}
 */
export function answerTone(day) {
    if (!day || typeof day !== 'object' || !day.mode) return 'none';
    if (day.mode === 'unavailable') return 'no';
    // An UNREADABLE answer is not a green one — the same answer as `isAvailableAnswer`, since the
    // chip's colour and its section are read together.
    return WINDOW_MODES.has(day.mode) ? 'yes' : 'none';
}

/**
 * How a submission MOVED — derived from the immutable revisions, never a stored flag.
 * ⚠️ A DELIBERATE DUPLICATE of `deriveHistory` in `functions/overtime-core.js` (CommonJS cannot import a
 * browser module). `overtime-parity.test.mjs` runs both — a drift is silent. A form opened at or after the
 * initial deadline has no initial boundary (see the server copy).
 * @param {Array<{revision:number, days:object, acceptedAt:number}>} revisions
 * @param {Record<string, any>|null} headDays
 * @param {number} initialDeadlineAt
 * @param {number} [openedAt] when the window was created; 0/absent = unknown, and the rule applies
 * @returns {{ initialRevision: any, lateInitial: boolean, changedSinceInitial: boolean,
 *   dayChangedAt: Record<string, number> }}
 */
export function deriveHistory(revisions, headDays, initialDeadlineAt, openedAt = 0) {
    const sorted = [...(revisions || [])].sort((a, b) => a.revision - b.revision);
    const applies = !(openedAt >= initialDeadlineAt);
    const before = applies ? sorted.filter(r => r.acceptedAt < initialDeadlineAt) : [];
    const initialRevision = before.length ? before[before.length - 1] : null;
    const hasSubmission = sorted.length > 0;
    return {
        initialRevision,
        // No submission at all is NOT a late submission — it is no response, and the two are
        // different answers everywhere else in this feature too.
        lateInitial: applies && hasSubmission && !initialRevision,
        changedSinceInitial: !!(initialRevision && headDays
            && stableStringify(initialRevision.days) !== stableStringify(headDays)),
        dayChangedAt: dayChangedAt(sorted),
    };
}

/**
 * When each DATE's answer last changed (the form's `updatedAt` would call every day fresh). DERIVED, NOT
 * STORED (OVERTIME_AVAILABILITY.md invariant 8). A change is a first appearance or a structural difference
 * from the previous revision. `{}` with no revisions → the caller uses the form's timestamp.
 * @param {any[]} sortedRevisions revisions in ascending `revision` order
 * @returns {Record<string, number>} date → epoch ms
 */
function dayChangedAt(sortedRevisions) {
    /** @type {Record<string, number>} */
    const changedAt = {};
    /** @type {Record<string, string>} */
    const seen = {};
    for (const r of sortedRevisions) {
        const days = r?.days;
        if (!days || typeof days !== 'object') continue;
        for (const date of Object.keys(days)) {
            const shape = stableStringify(days[date]);
            if (seen[date] === shape) continue;
            seen[date] = shape;
            changedAt[date] = r.acceptedAt;
        }
    }
    return changedAt;
}

/**
 * Order-independent structural comparison.
 * @param {any} v
 * @returns {string}
 */
function stableStringify(v) {
    if (v === null || typeof v !== 'object') return JSON.stringify(v);
    if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
    return `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${stableStringify(v[k])}`).join(',')}}`;
}

/** The grades a sheet or a copied summary covers: "All grades" or "CES only". @param {string} grade */
export function gradeScopeLabel(grade) {
    return grade === 'ALL' ? 'All grades' : `${grade} only`;
}

/** The reviewer's flag, worded once — `releaseRequestLine` owns it, so the copy and the screen match. */
const RELEASE_LABEL = releaseRequestLine({ releaseRequested: true });

/**
 * The reviewer's clipboard summary (week or day) as PLAIN TEXT, formatted over EXACTLY what the workspace
 * renders (same filtered participants and submissions), so it cannot disagree with the screen.
 * THE THREE SECTIONS ARE ALWAYS NAMED, EMPTY OR NOT ("nobody"): a missing "No response" reads as "nobody
 * outstanding".
 * A REQUEST TO COME OFF A SUNDAY IS A FOURTH LINE, NEVER FOLDED INTO THE ANSWER: it is about CONTRACTED work
 * (invariant 1). Named every Sunday; other days only if asked.
 * IT STATES ITS GRADE AND ITS AGE, AS THE SHEET DOES.
 * @param {{ weekEnding: string, dates: string[], participants: any[], submissions: Map<string, any>,
 *   day?: string, grade?: string, asAt?: number }} arg  `day` narrows to one date ('ALL' = week);
 *   `grade` is the lens the participants were filtered by; `asAt` when the data was read
 * @returns {string}
 */
export function weekAvailabilitySummary({ weekEnding, dates, participants, submissions, day = 'ALL', grade = 'ALL', asAt = 0 }) {
    const scope = (day && day !== 'ALL') ? [day] : dates;
    const lines = [`Overtime availability — ${weekLabel(weekEnding)}`, gradeScopeLabel(grade),
        ...(asAt ? [asAtLine(asAt)] : [])];
    for (const date of scope) {
        /** @type {string[]} */ const avail = [];
        /** @type {string[]} */ const unavail = [];
        /** @type {string[]} */ const none = [];
        for (const p of participants) {
            const sub = submissions.get(p.memberName);
            const d = sub?.days?.[date];
            // The same three-valued, positively-asked split as the By-day panels — a day neither
            // answer claims is No response, never Available.
            if (isAvailableAnswer(d)) avail.push(`${p.memberName} (${answerCopy(d).replace(/^Available /, '')})`);
            else if (isUnavailable(d)) unavail.push(p.memberName);
            else none.push(p.memberName);
        }
        lines.push('', shortDate(date),
            `  Available: ${avail.length ? avail.join(' · ') : 'nobody'}`,
            `  Not available: ${unavail.length ? unavail.join(' · ') : 'nobody'}`,
            `  No response: ${none.length ? none.join(' · ') : 'nobody'}`);
        const askedOff = participants
            .filter(p => releaseRequestLine(submissions.get(p.memberName)?.days?.[date]))
            .map(p => p.memberName);
        if (askedOff.length || isSunday(date)) {
            lines.push(`  ${RELEASE_LABEL}: ${askedOff.length ? askedOff.join(' · ') : 'nobody'}`);
        }
    }
    return lines.join('\n');
}

/**
 * The reminder-audit line: did the deadline-morning reminder go out, without reading logs? The scheduler
 * (functions/overtime.js) stamps `reminderSentAt`, CLAIMED before the send, so alone it means ATTEMPTED;
 * `outstanding` and `accepted` (devices) are recorded after. Null = not recorded — unknown, never zero.
 * Stamped: none outstanding → not needed; accepted → sent (only devices with notifications on); none accepted
 * → reached nobody (a warning while live); unrecorded → attempted. Unstamped: INITIAL_OPEN → when to expect
 * it; FINAL_OPEN → warn; CLOSED → nothing, or every old window would wear a permanent false alarm.
 * @param {string} phase @param {number} initialDeadlineAt @param {number|null|undefined} reminderSentAt
 * @param {number|null} [outstanding] @param {number|null} [accepted]
 * @returns {{ text: string, tone: 'ok'|'note'|'warn' }|null}
 */
export function reminderLine(phase, initialDeadlineAt, reminderSentAt, outstanding = null, accepted = null) {
    if (reminderSentAt) {
        const when = deadlineLabel(reminderSentAt);
        if (!Number.isInteger(outstanding) || !Number.isInteger(accepted)) return { text: `Reminder to non-responders attempted ${when}.`, tone: 'note' };
        if (outstanding === 0) return { text: `No reminder was needed on ${when}.`, tone: 'ok' };
        if (/** @type {number} */ (accepted) > 0) return { text: `Reminder to non-responders sent ${when}, to those with notifications switched on.`, tone: 'ok' };
        return phase === 'CLOSED'
            ? { text: `The reminder on ${when} reached nobody.`, tone: 'note' }
            : { text: `The reminder on ${when} reached nobody — contact non-responders directly.`, tone: 'warn' };
    }
    if (phase === 'INITIAL_OPEN') return { text: 'Non-responders are reminded on the morning of the first deadline.', tone: 'note' };
    if (phase === 'FINAL_OPEN') return { text: 'No non-responder reminder is recorded for this week.', tone: 'warn' };
    return null;
}
