'use strict';

/**
 * functions/reset-request-rules.js — the RULES of the password-reset request queue
 * (AUTH_AND_SESSIONS.md → "The reset-request queue"): whether a request is recorded or absorbed as a repeat
 * (`shouldRecordResetRequest`), whether a recorded one pushes or the admin was told just now
 * (`shouldNotifyAdmin`), and the words of that push (`buildResetRequestNotice`).
 *
 * Pure: no Firebase, no clock, requires nothing — so the one piece of judgement in an otherwise
 * mechanical public endpoint, and the whole user-visible product of the feature, are unit-tested in
 * roster-parse-helpers.test.mjs; auth-endpoints.test.mjs drives the endpoint (./reset-request.js) for
 * real.
 */

/**
 * Throttle decision for a password-reset REQUEST (AUTH_AND_SESSIONS.md → "The reset-request queue"):
 * true → RECORD it (write the doc + count it), false → silently absorb it as a duplicate.
 *
 * Why throttle when the collection cannot grow (one row per member)? Repeated taps must not inflate
 * the `count` the admin reads as "how badly are they stuck", and every recorded request is a potential
 * notification. The endpoint answers with the same body either way, and no sooner than
 * RESET_REQUEST_ANSWER_FLOOR_MS (reset-request.js), so a throttled request cannot be told from a
 * recorded one by its body or its ordinary timing.
 *
 * A missing/unparseable previous timestamp means "never asked" → record.
 *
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
 * The per-member throttle bounds how often ONE person can ring the phone; it does nothing about a
 * caller walking the public roster and filing one request per name — fifty pushes. The rows are
 * bounded by construction; the notifications are not, and a phone buzzing fifty times is the reason a
 * real request would then be ignored.
 *
 * So: push only when no OTHER row records a notification that was actually SENT inside the window.
 * During a burst the admin gets ONE notification, and because the feature shares a single tag
 * carrying the queue depth, that one summarises the whole queue. A genuine second request later in
 * the day is outside the window and still pushes.
 *
 * ── WHY `notifiedAt` AND NOT `requestedAt` ──────────
 * *Another request arrived recently* is not *the admin was told recently*: if the first request's push
 * failed — a transient push-service error, or an admin whose only subscription has no `owner` stamp
 * and is skipped — the SECOND member inside the window would be silenced by a notification that never
 * happened. `notifiedAt` is written only after `sendTargetedPush` reports a subscription ACCEPTED the
 * message, so the suppression rests on evidence; the first send stamps, the rest coalesce behind it,
 * and when NO send succeeds the next request keeps trying.
 *
 * Derived from data we already hold, on a collection no client can write — no extra collection, no
 * extra rules surface, and nothing a client could write to suppress the admin's notifications.
 *
 * Fails OPEN — an absent or unreadable timestamp notifies rather than stays silent, because a missed
 * doorbell is worse than a duplicate one.
 *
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
 * The headline + body for the admin's "someone asked for a password reset" push
 * (AUTH_AND_SESSIONS.md → "The reset-request queue", the admin push).
 *
 * PURE so the wording is unit-testable without a push service, and the truncation budgets verifiable.
 *
 * The headline carries the QUEUE DEPTH because the feature shares ONE notification tag: request #2
 * replaces request #1 on the lock screen, so the newest notification must state the current total.
 * The body names the member who just asked (safe to render: the name came from the server-owned
 * roster, never the request body) and says when others are also waiting.
 *
 * `pending` is the number of UNCLEARED rows in `resetRequests`, which is exactly the number on the
 * Operations card's count chip — so the notification and the card can never disagree.
 *
 * Tone follows .claude/rules/notifications.md: calm, factual, no exclamation. Deliberately NOT
 * "urgent"/"locked out" — the admin decides urgency, and a request is not proof of one
 * (AUTH_AND_SESSIONS.md → "The reset-request queue").
 *
 * @param {string} member    display name, from the server-owned roster
 * @param {number} pending   uncleared rows in resetRequests (>= 1 — this request is one of them)
 * @returns {{ headline: string, body: string }}
 */
function buildResetRequestNotice(member, pending) {
    const n = Number.isFinite(Number(pending)) && Number(pending) >= 1 ? Math.floor(Number(pending)) : 1;
    const others = n - 1;
    return {
        // "Reset requests", not "Password reset": a COLLAPSED notification shows the title alone, and
        // "Password reset — 1 waiting" on your own lock screen reads as something about YOUR password.
        // It matches the card it opens ("Password Reset Requests"); the body supplies "password".
        headline: `Reset requests — ${n} waiting`,
        // ONE wording for any queue (owner, 26 Nov 2026): the same sentence, with the others added
        // when there are any. The longest roster name with 98 others still fits the 80-character body
        // (the push-copy table, documents-endpoints.test.mjs).
        body: `${member} asked for a password reset.`
            + (others > 0 ? ` ${others} other${others === 1 ? '' : 's'} waiting.` : ''),
    };
}

module.exports = {
    shouldRecordResetRequest,
    shouldNotifyAdmin,
    buildResetRequestNotice,
};
