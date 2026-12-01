'use strict';

/**
 * functions/push-notices.js — the push notification DESIGN LANGUAGE: the table of notifying features and
 * the one builder every Web Push payload goes through (`.claude/rules/notifications.md`).
 *
 * roster-parse-helpers.js RE-EXPORTS both names, so a sender importing them from there still works; a
 * new sender imports them from here.
 *
 * Pure: no Firebase, no secrets. Tested in roster-parse-helpers.test.mjs (through the re-export) and by
 * every handler test that sends a push.
 */

// ── Push notification design language ─────────────────────────────────────────
// The leading emoji MUST match the feature's in-app icon (nav drawer / card). Adding a notifying
// feature = one entry here + build via buildPushPayload (never a hand-written literal).

/**
 * One notifying feature. A document arrival carries its own headline and deep link; an event's
 * come from the caller.
 * @typedef {{ emoji: string, tag: string, defaultHeadline?: string, hashPath?: string }} NotificationFeature
 */

/** The name of a notifying feature — a key of the table below. @typedef {keyof typeof NOTIFICATION_FEATURES} NotificationFeatureKey */

const NOTIFICATION_FEATURES = {
    // Document arrivals — title "<emoji> Latest <Doc>", in the document's FULL name, as the Operations
    // card and the nav drawer spell it (owner, 26 Nov 2026). "Latest", never a day-relative word: the
    // Huddle is the next-day plan sent the evening before.
    huddle:     { emoji: '📋',  tag: 'huddle',       defaultHeadline: 'Latest Daily Huddle',            hashPath: '/#huddle' },
    circular:   { emoji: '📰',  tag: 'circular',     defaultHeadline: 'Latest Weekly Retail Circular',  hashPath: '/#circular' },
    newsletter: { emoji: '🗞️', tag: 'newsletter',   defaultHeadline: 'Latest Marylebone Newsletter',   hashPath: '/#newsletter' },
    // Event reminder — title "<emoji> <Event> — <urgency>"; caller passes headline + url.
    pay:        { emoji: '💷',  tag: 'pay-reminder' },
    // Targeted-only — sendTargetedPush to the members a window actually ASKED, or the participants
    // still silent on the deadline's morning. Never fanOutPush: in the restricted beta a broadcast
    // would ping ~50 staff, and at full launch "targeted to participants" IS everyone eligible.
    // Headline + url come from overtime-core's pure notice builders.
    overtime:   { emoji: '⏱️', tag: 'overtime' },
    // Admin-only. The ONE stable tag is load-bearing: a second request REPLACES the first in the
    // Notification Centre, so the headline carries the queue DEPTH ("2 waiting").
    resetRequest: { emoji: '🙋', tag: 'reset-request' },
    // Targeted-only — to the ONE member whose password was just reset, on their OWN devices: it names
    // a person and says their credential changed. A DEFAULT HEADLINE, unlike the other events, because
    // it only ever says one thing, so its wording lives here with the emoji, tag and budgets.
    passwordReset: { emoji: '🔑', tag: 'password-reset', defaultHeadline: 'Password reset — set a new one', hashPath: '/settings.html' },
    // A broadcast, ONCE: the evening before Chiltern's timetable change, a fixed headline like
    // passwordReset's. Sent by sendTimetableReminder (documents.js), guarded to the one date.
    timetable:  { emoji: '🚆', tag: 'timetable', defaultHeadline: 'Timetable — new times from Sunday', hashPath: '/trains.html' },
    // Admin-only — the Error Log is the admin's to read. One stable tag, so the newest notice REPLACES
    // the last: its headline counts what reached the log since. The words are
    // functions/error-log-notice.js's; the sender is functions/error-log-notify.js.
    errorLog:   { emoji: '🐛', tag: 'error-log' },
};

/**
 * The `passwordReset` notice's body, beside its fixed headline, so push-copy's table can hold it to
 * the budgets without running the reset endpoint. Sent by resetMemberPassword (auth-endpoints.js).
 *
 * THE CREDENTIAL IS NEVER IN IT. A push renders on a LOCK SCREEN, so naming the new password would
 * show it to whoever picks the phone up — and the default is derived from a surname on the roster.
 * It says that it changed, and — since a reset signs every device out (AUTH_AND_SESSIONS 23) — that
 * they must sign in again first. Never WHAT with: "your surname" is the derivation rule, as much a
 * leak on a lock screen as the credential itself (auth-endpoints.test.mjs refuses it).
 */
const PASSWORD_RESET_BODY = 'The admin reset your password. Sign in again, then choose your own.';

/**
 * Build a Web Push payload to the notification design language.
 * Guarantees the leading feature emoji, the per-feature tag, and a deep-link URL.
 *
 * @param {object} opts
 * @param {NotificationFeatureKey} opts.feature      - notification feature key
 * @param {string} opts.body                         - the supporting line (no emoji)
 * @param {string} [opts.baseUrl]                    - origin for the default deep link (document features)
 * @param {string} [opts.headline]                   - override the default headline (required for event features)
 * @param {string} [opts.url]                        - override the default deep link (required for event features)
 * @returns {{title: string, body: string, tag: string, url: string}}
 */
function buildPushPayload({ feature, body, baseUrl, headline, url }) {
    /** @type {NotificationFeature} */
    const f = NOTIFICATION_FEATURES[feature];
    if (!f) throw new Error(`Unknown notification feature: ${feature}`);
    const finalHeadline = headline || f.defaultHeadline;
    if (!finalHeadline) throw new Error(`No headline for notification feature: ${feature}`);
    // A hash path needs the origin it hangs from: without one this built "undefined/#huddle" (import-server-8).
    const base = typeof baseUrl === 'string' && baseUrl ? baseUrl : null;
    const finalUrl = url || (f.hashPath && base ? `${base}${f.hashPath}` : undefined);
    if (!finalUrl) throw new Error(`No url for notification feature: ${feature} (an event needs a url, a document a baseUrl)`);
    // The truncation-safe budgets (title ≤ ~40 chars INCLUDING the emoji, body ≤ ~80), GUARANTEED here
    // rather than left to the OS to hard-truncate mid-word.
    return {
        title: _clipNotifText(`${f.emoji} ${finalHeadline}`, 40),
        body:  _clipNotifText(body, 80),
        tag:   f.tag,
        url:   finalUrl,
    };
}

/**
 * Clip notification text to a maximum length with a trailing ellipsis, preferring a word boundary
 * within the last ~12 chars so the cut doesn't land mid-word. Returns the input unchanged when it
 * already fits.
 * @param {string} s @param {number} max @returns {string}
 */
function _clipNotifText(s, max) {
    if (typeof s !== 'string' || s.length <= max) return s;
    const hard = s.slice(0, max - 1);
    const sp = hard.lastIndexOf(' ');
    return (sp >= max - 12 ? hard.slice(0, sp) : hard).trimEnd() + '…';
}

module.exports = { NOTIFICATION_FEATURES, PASSWORD_RESET_BODY, buildPushPayload };
