'use strict';

/**
 * functions/push-notices.js — the push notification DESIGN LANGUAGE: the table of notifying features and
 * the one builder every Web Push payload goes through (`.claude/rules/notifications.md`).
 *
 * Pure: no Firebase, no secrets. Tested in push-notices.test.mjs and by every handler test that sends a push.
 */

// ── Push notification design language ─────────────────────────────────────────
// The leading emoji MUST match the feature's in-app icon (nav drawer / card). Adding a notifying
// feature = one entry here + build via buildPushPayload (never a hand-written literal).

/**
 * One notifying feature. A document arrival carries its own headline and deep link; an event's
 * come from the caller. `ttlSeconds` — how long a push service may hold the notice for a phone that is
 * off (functions/push.js `pushSendOptions`): web-push's default is FOUR WEEKS, so a phone switched off over
 * a deadline would show "cut-off today" days later. Each feature says how long its words stay true, HERE,
 * beside the words (docs-notifs proposal A, 18 Dec 2026): it was a second table keyed by tag in push.js, and
 * a feature added here without a row there got a day, caught only by a test. Now one without it cannot load.
 * @typedef {{ emoji: string, tag: string, ttlSeconds: number, defaultHeadline?: string, hashPath?: string }} NotificationFeature
 */
const HOUR = 3600;

/** The name of a notifying feature — a key of the table below. @typedef {keyof typeof NOTIFICATION_FEATURES} NotificationFeatureKey */

const NOTIFICATION_FEATURES = {
    // Document arrivals — title "<emoji> Latest <Doc>", in the document's FULL name, as the Operations
    // card and the nav drawer spell it (owner, 26 Nov 2026). "Latest", never a day-relative word: the
    // Huddle is the next-day plan sent the evening before.
    // TTL: the Huddle is the next day's plan, sent the evening before; the weekly documents are still the
    // latest for days.
    huddle:     { emoji: '📋',  tag: 'huddle',       ttlSeconds: 36 * HOUR, defaultHeadline: 'Latest Daily Huddle',            hashPath: '/#huddle' },
    circular:   { emoji: '📰',  tag: 'circular',     ttlSeconds: 72 * HOUR, defaultHeadline: 'Latest Weekly Retail Circular',  hashPath: '/#circular' },
    newsletter: { emoji: '🗞️', tag: 'newsletter',   ttlSeconds: 72 * HOUR, defaultHeadline: 'Latest Marylebone Newsletter',   hashPath: '/#newsletter' },
    // Event reminder — title "<emoji> <Event> — <urgency>"; caller passes headline + url. "Pay cut-off today"
    // must not outlive the day.
    pay:        { emoji: '💷',  tag: 'pay-reminder', ttlSeconds: 12 * HOUR },
    // Admin-only. The ONE stable tag is load-bearing: a second request REPLACES the first in the
    // Notification Centre, so the headline carries the queue DEPTH ("2 waiting").
    // TTL: "N waiting" is a queue depth that is stale within hours.
    resetRequest: { emoji: '🙋', tag: 'reset-request', ttlSeconds: 6 * HOUR },
    // Targeted-only — to the ONE member whose password was just reset, on their OWN devices: it names
    // a person and says their credential changed. A DEFAULT HEADLINE, unlike the other events, because
    // it only ever says one thing, so its wording lives here with the emoji, tag and budgets.
    // TTL: it tells the member something lasting about their account.
    passwordReset: { emoji: '🔑', tag: 'password-reset', ttlSeconds: 7 * 24 * HOUR, defaultHeadline: 'Password reset — set a new one', hashPath: '/settings.html' },
    // Admin-only — the Error Log is the admin's to read. One stable tag, so the newest notice REPLACES
    // the last: its headline counts what reached the log since. The words are
    // functions/error-log-notice.js's; the sender is functions/error-log-notify.js.
    // TTL: "N new" is still worth reading tomorrow, and the next notice counts what came after.
    errorLog:   { emoji: '🐛', tag: 'error-log', ttlSeconds: 24 * HOUR },
};
// A feature without a TTL, or with a tag another feature has, is refused as this module LOADS — so it fails every
// suite and the deploy, never a send. One tag per feature is what lets the transport read a payload's TTL by its tag.
for (const [name, f] of Object.entries(NOTIFICATION_FEATURES)) {
    if (!(Number.isFinite(f.ttlSeconds) && f.ttlSeconds > 0)) throw new Error(`Notification feature ${name} has no ttlSeconds`);
    if (Object.values(NOTIFICATION_FEATURES).filter(g => g.tag === f.tag).length !== 1) throw new Error(`Notification feature ${name} shares its tag "${f.tag}"`);
}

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
