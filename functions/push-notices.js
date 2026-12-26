'use strict';

/**
 * functions/push-notices.js — the push notification DESIGN LANGUAGE: the table of notifying features and the one
 * builder every Web Push payload goes through (`.claude/rules/notifications.md`). Pure. Tests: push-notices.test.mjs.
 */


/**
 * One notifying feature. `emoji` MUST match the feature's in-app icon. A document arrival carries its own headline and
 * deep link; an event's come from the caller. `ttlSeconds` — how long a push service may hold the notice for a phone
 * that is off: web-push's default is FOUR WEEKS, so "cut-off today" could arrive days late. It is HERE, beside the
 * words it must stay true for, so a missing one cannot silently get a default.
 * @typedef {{ emoji: string, tag: string, ttlSeconds: number, defaultHeadline?: string, hashPath?: string }} NotificationFeature
 */
const HOUR = 3600;

/** The name of a notifying feature — a key of the table below. @typedef {keyof typeof NOTIFICATION_FEATURES} NotificationFeatureKey */

const NOTIFICATION_FEATURES = {
    // Document arrivals — "Latest <Doc>", the document's FULL name as the Operations card and the drawer spell it
    // (owner decision), never a day-relative word. TTL: the Huddle is the next day's plan, sent the evening before; the
    // weekly documents are still the latest for days.
    huddle:     { emoji: '📋',  tag: 'huddle',       ttlSeconds: 36 * HOUR, defaultHeadline: 'Latest Daily Huddle',            hashPath: '/#huddle' },
    circular:   { emoji: '📰',  tag: 'circular',     ttlSeconds: 72 * HOUR, defaultHeadline: 'Latest Weekly Retail Circular',  hashPath: '/#circular' },
    newsletter: { emoji: '🗞️', tag: 'newsletter',   ttlSeconds: 72 * HOUR, defaultHeadline: 'Latest Marylebone Newsletter',   hashPath: '/#newsletter' },
    // The caller passes headline + url. "Pay cut-off today" must not outlive the day.
    pay:        { emoji: '💷',  tag: 'pay-reminder', ttlSeconds: 12 * HOUR },
    // Admin-only. The ONE stable tag is load-bearing: a second request REPLACES the first, so the headline carries the
    // queue DEPTH ("2 waiting"), which is stale within hours.
    resetRequest: { emoji: '🙋', tag: 'reset-request', ttlSeconds: 6 * HOUR },
    // Targeted-only — to the ONE member whose password was just reset, on their OWN devices. A default headline,
    // because it only ever says one thing. TTL: it says something lasting about their account.
    passwordReset: { emoji: '🔑', tag: 'password-reset', ttlSeconds: 7 * 24 * HOUR, defaultHeadline: 'Password reset — set a new one', hashPath: '/settings.html' },
    // Admin-only — the Error Log is the admin's to read (error-log-notice.js). TTL: "N new" is still worth reading
    // tomorrow.
    errorLog:   { emoji: '🐛', tag: 'error-log', ttlSeconds: 24 * HOUR },
    // Master admin only (site-watch.js), under the Operations page's own icon. TTL: until the next one would be sent.
    siteWatch:  { emoji: '🔧', tag: 'site-watch', ttlSeconds: 6 * HOUR },
};
// A feature without a TTL, or sharing a tag, is refused as this module LOADS, so it fails every suite and the deploy,
// never a send. The transport reads a payload's TTL by its tag.
for (const [name, f] of Object.entries(NOTIFICATION_FEATURES)) {
    if (!(Number.isFinite(f.ttlSeconds) && f.ttlSeconds > 0)) throw new Error(`Notification feature ${name} has no ttlSeconds`);
    if (Object.values(NOTIFICATION_FEATURES).filter(g => g.tag === f.tag).length !== 1) throw new Error(`Notification feature ${name} shares its tag "${f.tag}"`);
}

/**
 * The `passwordReset` notice's body. Sent by resetMemberPassword (auth-endpoints.js).
 *
 * THE CREDENTIAL IS NEVER IN IT. A push renders on a LOCK SCREEN, so naming the new password would show it to whoever
 * picks the phone up. It says that it changed, and that they must sign in again first (a reset signs every device out —
 * AUTH_AND_SESSIONS 23), never WHAT with: "your surname" is the derivation rule, as much a leak as the credential
 * itself.
 */
const PASSWORD_RESET_BODY = 'The admin reset your password. Sign in again, then choose your own.';

/** The same notice when the member's one-time code was USED (recovery-codes.js), in case it was not them: how it was
 *  changed, and what to do. No code and no password, as above. */
const PASSWORD_CHANGED = Object.freeze({ headline: 'Password changed — was it you?',
    body: 'It was changed with a one-time code. If that wasn’t you, tell the admin.' });

/**
 * Build a Web Push payload to the notification design language.
 * @param {object} opts
 * @param {NotificationFeatureKey} opts.feature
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
    // Without an origin this would build "undefined/#huddle".
    const base = typeof baseUrl === 'string' && baseUrl ? baseUrl : null;
    const finalUrl = url || (f.hashPath && base ? `${base}${f.hashPath}` : undefined);
    if (!finalUrl) throw new Error(`No url for notification feature: ${feature} (an event needs a url, a document a baseUrl)`);
    // The length budgets, emoji INCLUDED, GUARANTEED here rather than left to the OS to truncate mid-word.
    return {
        title: _clipNotifText(`${f.emoji} ${finalHeadline}`, 40),
        body:  _clipNotifText(body, 80),
        tag:   f.tag,
        url:   finalUrl,
    };
}

/**
 * Clip to a maximum length with a trailing ellipsis, at a word boundary if one falls within the last ~12 chars.
 * @param {string} s @param {number} max @returns {string}
 */
function _clipNotifText(s, max) {
    if (typeof s !== 'string' || s.length <= max) return s;
    const hard = s.slice(0, max - 1);
    const sp = hard.lastIndexOf(' ');
    return (sp >= max - 12 ? hard.slice(0, sp) : hard).trimEnd() + '…';
}

module.exports = { NOTIFICATION_FEATURES, PASSWORD_RESET_BODY, PASSWORD_CHANGED, buildPushPayload };
