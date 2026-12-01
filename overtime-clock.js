// @ts-check
/**
 * overtime-clock.js — WHETHER AN ACTION IS STILL ALLOWED, which is not the same job as saying when.
 *
 * These six are the DECISIONS a member's own clock may make about a deadline, and each can remove a control
 * from somebody's screen. The words about time (`deadlineLabel`, `deadlineLines`, `printedLabel`, `asAtLine`,
 * `declaredAgo`) stay in `overtime-format.js`: wrong there is a sentence somebody can query; wrong HERE is an
 * absence — a Submit button quietly not there, on a phone whose clock nobody checked, for a member who was in
 * time.
 *
 * ── TWO RULES, ONE FOR EACH CONTROL ─────────────────────────────────────────────────────────────
 *
 * Submit and restore are cheapest to get wrong in opposite directions, so they keep opposite rules (one rule
 * for all six once let an editor nearly "fix" `canRestoreNow` into offering what the server refuses).
 *
 * **Submit: the client never refuses what the server would accept.** It may offer more than the server allows
 * (an extra request costs nothing), never less than the member is owed:
 *
 *   · `SUBMIT_GRACE_MS` keeps Submit live fifteen minutes PAST the deadline — wrong that way costs one
 *   rejected request; wrong the other way, somebody's availability for a week.
 *   · `submitDisposition` never answers `closed` inside that band — it answers `check-with-server`, handing
 *   the decision to the only authoritative clock.
 *
 * **Restore: `canRestoreNow` may be wrong only by offering LESS.** It decides what the reviewer's panel
 * offers, and its server twin is the protection: a yes the server refuses meets the reviewer with a refusal
 * where the panel would have said why not. So it refuses a closed week and an unreadable `withdrawnAt`, as
 * the server does, and `overtime-parity.test.mjs` fails the moment it offers a restore the server refuses.
 * ONE branch runs the other way on purpose: an unreadable deadline returns TRUE, because a wrong refusal puts
 * a SENTENCE on screen explaining a rule that may not apply — the tap costs a moment, the sentence is
 * believed.
 *
 * ── WHAT MOVING THIS MUST NOT BREAK ─────────────────────────────────────────────────────────────
 *
 * 1. Every consumer imports these from HERE, never through `overtime-format.js`, which hands none on
 *    (`overtime-clock.test.mjs` → "the clock has one door"): a re-export let a second declaration hide behind
 *    a working import.
 * 2. `canRestoreNow` has a SERVER twin, and `overtime-parity.test.mjs` compares the two by BEHAVIOUR over a
 *    table of states.
 * 3. Nothing here may import anything: arithmetic over numbers, testable at the boundaries that matter (the
 *    minute either side of noon) with no fixtures.
 *
 * Tested by overtime-clock.test.mjs; the words half in overtime-format.test.mjs.
 */

/**
 * How far past a deadline the corrected clock may read before the client stops offering Submit. Fifteen
 * minutes budgets three things: device clock skew (by far the largest — an unsynced phone can be minutes
 * out), the round trip this module corrects for, and time spent filling the form since the offset was last
 * refreshed. Wrong this way costs one rejected request; the other way, somebody's availability for a week.
 */
export const SUBMIT_GRACE_MS = 15 * 60 * 1000;

/**
 * How close to a deadline the page re-asks the server for authoritative state. Distinct from the grace band:
 * this keeps the page HONEST while it sits open (a form opened at 11:50 must not say "open" at 12:05), and is
 * shorter so the refresh lands before the boundary. `overtime-app.js` resyncs on `visibilitychange` when this
 * says a deadline is near, one read at a time.
 */
export const DEADLINE_SYNC_WINDOW_MS = 5 * 60 * 1000;

/**
 * Server-minus-client offset in ms, with the round trip removed.
 *
 * @param {number} serverNow  the instant the server reported
 * @param {number} tSend      Date.now() immediately before the request
 * @param {number} tReceive   Date.now() immediately after the response
 * @returns {number} add this to `Date.now()` to get corrected server time
 */
export function clockOffset(serverNow, tSend, tReceive) {
    const rtt = Math.max(0, tReceive - tSend);
    // The server generated `serverNow` somewhere inside the round trip; the midpoint is the least
    // wrong assumption available without a second exchange.
    return (serverNow + rtt / 2) - tReceive;
}

/**
 * What the SUBMIT control should do, given the corrected clock.
 *
 * @param {number} correctedNow
 * @param {number} finalDeadlineAt
 * @returns {'open'|'check-with-server'|'closed'}
 */
export function submitDisposition(correctedNow, finalDeadlineAt) {
    if (correctedNow < finalDeadlineAt) return 'open';
    if (correctedNow < finalDeadlineAt + SUBMIT_GRACE_MS) return 'check-with-server';
    return 'closed';
}

/**
 * True when the page should re-read authoritative state: a deadline is near, OR one has PASSED since the
 * state on screen was read. The window alone missed a form opened at 11:50 and re-woken at 12:20, which went
 * on saying "open", Submit and all. A crossing makes the screen stale, however long ago.
 * @param {number} correctedNow
 * @param {number[]} deadlines
 * @param {number|null} [readAt]  when the state on screen was read (server time); null = unknown
 */
export function shouldResyncClock(correctedNow, deadlines, readAt = null) {
    return (deadlines || []).some(d =>
        (correctedNow > d - DEADLINE_SYNC_WINDOW_MS && correctedNow < d + DEADLINE_SYNC_WINDOW_MS)
        || (readAt != null && readAt < d && d <= correctedNow));
}

/**
 * May this withdrawal be undone? The CLIENT copy of the rule.
 *
 * ⚠️ THE SAME RULE EXISTS SERVER-SIDE (`canRestoreParticipant`, `functions/overtime-core.js`), and THAT one
 * is the protection — this copy only decides what the panel OFFERS (the `canOverwriteTargetSet` pattern:
 * client may be wrong only by offering less). Kept in step by `overtime-parity.test.mjs`, comparing BEHAVIOUR
 * over a table of states, because a client that quietly loosens puts the button back on a case the server
 * refuses. Full reasoning, including why an unreadable stamp refuses, is in the server module's header.
 * @param {number} initialDeadlineAt
 * @param {number|null|undefined} withdrawnAtMs
 * @param {number} nowMs
 * @param {number} [finalDeadlineAt] when known, a CLOSED week refuses here as it does on the server
 * @returns {boolean}
 */
export function canRestoreNow(initialDeadlineAt, withdrawnAtMs, nowMs, finalDeadlineAt) {
    // A CLOSED WEEK REFUSES, as the server's `canChangeParticipation` does — relying on the panel's separate
    // `closed` flag let this rule say yes where the endpoint says no, the one direction it may not be wrong
    // in. Unknown, it is skipped, as below.
    if (Number.isFinite(finalDeadlineAt) && Number.isFinite(nowMs)
        && nowMs >= /** @type {number} */ (finalDeadlineAt)) return false;
    // AN UNKNOWN DEADLINE ASKS THE SERVER — the one client-only branch, running opposite to the server's
    // unknown case on purpose. The server refuses an unreadable `withdrawnAt` because a wrong yes there
    // writes a false record; here a wrong no puts a SENTENCE on screen ("stopped before the first deadline")
    // explaining a refusal that may not exist. So when the client cannot tell, it offers the button and lets
    // the endpoint answer.
    if (!Number.isFinite(initialDeadlineAt) || !Number.isFinite(nowMs)) return true;
    if (nowMs <= initialDeadlineAt) return true;
    if (!Number.isFinite(withdrawnAtMs)) return false;
    return /** @type {number} */ (withdrawnAtMs) > initialDeadlineAt;
}
