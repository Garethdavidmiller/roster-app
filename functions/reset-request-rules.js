'use strict';

/**
 * functions/reset-request-rules.js — the RULES of the password-reset request queue (AUTH_AND_SESSIONS.md → "The
 * reset-request queue"): whether a request is recorded or absorbed as a repeat, whether a recorded one pushes, and the
 * words of that push. Pure. Tests: roster-parse-helpers.test.mjs; auth-endpoints.test.mjs drives the endpoint
 * (./reset-request.js).
 */

const { CODE_TRIES } = require('./recovery-code-rules');

/**
 * Is this request RECORDED (true), or absorbed as a duplicate (false)?
 *
 * One row per member already bounds the collection. The throttle is there because repeated taps must not inflate the
 * `count` the admin reads as "how badly are they stuck", and every recorded request is a potential notification.
 * @param {number|null|undefined} lastRequestedAtMs  previous requestedAt in ms, or null
 * @param {number} nowMs
 * @param {number} throttleMs
 * @returns {boolean}
 */
function shouldRecordResetRequest(lastRequestedAtMs, nowMs, throttleMs) {
    const last = Number(lastRequestedAtMs);
    if (!Number.isFinite(last) || last <= 0) return true;   // never asked (or junk) → record
    return (nowMs - last) >= throttleMs;
}

/**
 * Should this recorded request actually PUSH, or has the admin already been told recently?
 *
 * The per-member throttle does nothing about a caller walking the public roster and filing one request per name: fifty
 * pushes, and a real request then ignored. So push only when no OTHER row records a notification actually SENT inside
 * the window. The admin gets ONE per burst, and its headline carries the queue depth.
 *
 * ── WHY `notifiedAt` AND NOT `requestedAt` ──
 * *Another request arrived recently* is not *the admin was told recently*: if the first request's push failed, the
 * SECOND member would be silenced by a notification that never happened. `notifiedAt` is written only once a
 * subscription ACCEPTED the message. No client can write this collection, so nobody can suppress the admin's
 * notifications.
 *
 * Fails OPEN on an absent or unreadable timestamp: a missed doorbell is worse than a duplicate one.
 * @param {Array<number|null|undefined>} otherNotifiedAtMs  notifiedAt of every OTHER pending row
 * @param {number} nowMs
 * @param {number} windowMs
 * @returns {boolean} true → send the push
 */
function shouldNotifyAdmin(otherNotifiedAtMs, nowMs, windowMs) {
    for (const raw of Array.isArray(otherNotifiedAtMs) ? otherNotifiedAtMs : []) {
        const t = Number(raw);
        if (!Number.isFinite(t) || t <= 0) continue;          // never notified (or junk) → not evidence
        if (t > nowMs) continue;                              // clock skew → ignore, never suppress
        if (nowMs - t < windowMs) return false;               // the admin WAS reached, just now
    }
    return true;
}

/**
 * The headline + body for the admin's "someone asked for a password reset" push.
 *
 * The headline carries the QUEUE DEPTH because the feature shares ONE tag: request #2 replaces request #1 on the lock
 * screen. The body names who just asked, a name from the server-owned roster, never the request body. Deliberately NOT
 * "urgent"/"locked out": the admin decides urgency, and a request is not proof of one.
 * @param {string} member    display name, from the server-owned roster
 * @param {number} pending   uncleared rows in resetRequests (>= 1), the number on the Operations card's count chip
 * @param {{ codeStopped?: boolean }} [why]  they did not ask: their one-time code had too many wrong tries
 * @returns {{ headline: string, body: string }}
 */
function buildResetRequestNotice(member, pending, { codeStopped = false } = {}) {
    const n = Number.isFinite(Number(pending)) && Number(pending) >= 1 ? Math.floor(Number(pending)) : 1;
    const others = n - 1;
    return {
        // "Reset requests", not "Password reset": a COLLAPSED notification shows the title alone, and "Password reset —
        // 1 waiting" reads as something about YOUR password. It matches the card it opens.
        headline: `Reset requests — ${n} waiting`,
        // ONE wording for any queue (owner decision). The longest roster name with 98 others still fits 80 characters.
        body: (codeStopped ? `${member}’s code stopped after ${CODE_TRIES} wrong tries.` : `${member} asked for a password reset.`)
            + (others > 0 ? ` ${others} other${others === 1 ? '' : 's'} waiting.` : ''),
    };
}

module.exports = {
    shouldRecordResetRequest,
    shouldNotifyAdmin,
    buildResetRequestNotice,
};
