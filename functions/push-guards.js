'use strict';

/**
 * functions/push-guards.js — the two TRANSPORT guards every Web Push send passes through: may the server send to this
 * stored endpoint at all, and does a failed send mean the subscription is dead. `.claude/rules/notifications.md` →
 * "Only to a push service" and "VAPID fingerprint migration" are the contract. Pure.
 *
 * Tests: roster-parse-helpers.test.mjs and, through the real senders, push-transport.test.mjs.
 */

/**
 * Does a failed Web Push send mean the subscription is DEAD and should be deleted? ONLY 410/404: a gone endpoint. A 401
 * is the push service rejecting our VAPID JWT, a server MISCONFIG in which EVERY send 401s: deleting on it would wipe
 * the whole pushSubscriptions collection in one run, and since the client's VAPID fingerprint would not change, no
 * device would ever re-subscribe — a permanent, silent outage.
 * @param {unknown} statusCode  HTTP status from the push service, as the send's error carried it
 * @returns {boolean} true → delete the subscription doc; false → keep and log
 */
function shouldDeleteSubscription(statusCode) {
    return statusCode === 410 || statusCode === 404;
}

/**
 * The push services browsers hand out endpoints on (audit F4): Google (Chrome, Edge on Android, Samsung Internet),
 * Mozilla, Apple, Microsoft (desktop Edge). Matched as the WHOLE host or a dot-bounded suffix, so
 * `fcm.googleapis.com.evil.example` and `evilfcm.googleapis.com` both fail.
 */
const PUSH_SERVICE_HOSTS = Object.freeze([
    'fcm.googleapis.com', 'android.googleapis.com',
    'push.services.mozilla.com',
    'push.apple.com',
    'notify.windows.com',
]);

/**
 * May the server send to this stored endpoint? (audit F4.)
 *
 * A BROWSER writes the endpoint and the rules can check only its type and length, so a signed-in account could make
 * every later fan-out POST to a URL of its choosing (SSRF). The guard is at the SEND, so it also covers records stored
 * before it. A refused endpoint is SKIPPED, never deleted: an unknown host may be a provider this list has not met yet,
 * and losing a real subscription silently is worse than logging it.
 * @param {unknown} endpoint
 * @returns {boolean}
 */
function isAllowedPushEndpoint(endpoint) {
    if (typeof endpoint !== 'string' || endpoint.length > 2048) return false;
    let u;
    try { u = new URL(endpoint); } catch { return false; }
    if (u.protocol !== 'https:' || u.username || u.password) return false;
    if (u.port && u.port !== '443') return false;
    const host = u.hostname.toLowerCase();
    return PUSH_SERVICE_HOSTS.some(h => host === h || host.endsWith('.' + h));
}

module.exports = {
    shouldDeleteSubscription,
    isAllowedPushEndpoint,
};
