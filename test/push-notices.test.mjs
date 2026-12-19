// @lane hygiene
/**
 * push-notices.test.mjs — every push notification's PAYLOAD (functions/push-notices.js `buildPushPayload`, the single
 * builder .claude/rules/notifications.md requires) and the transport's two pure guards (functions/push-guards.js):
 * which endpoints a push may go to, and which failures delete a subscription.
 *
 * Pure, so it runs in the no-install lane. Moved out of roster-parse-helpers.test.mjs on 18 Dec 2026 (docs-notifs-12):
 * the notification rules loaded for that file, and for `functions/roster-parse-helpers.js`, which holds nothing about
 * notifications any more. The senders themselves are push-transport.test.mjs's.
 * Run: node scripts/run-tests.mjs test/push-notices.test.mjs   (part of `npm run test:hygiene`)
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'module';

// Tests live in test/ but address files from the repository root.
const require = createRequire(new URL('../', import.meta.url));
const { NOTIFICATION_FEATURES, buildPushPayload } = require('./functions/push-notices.js');
const { shouldDeleteSubscription, isAllowedPushEndpoint } = require('./functions/push-guards.js');

// ── buildPushPayload (notification design language) ───────────────────────────
describe('buildPushPayload', () => {
    const BASE = 'https://myb-roster.web.app';

    test('huddle: "📋 Latest Daily Huddle", huddle tag, scope-relative #huddle deep link', () => {
        const p = buildPushPayload({ feature: 'huddle', body: 'The plan for the day ahead. Tap to read it.', baseUrl: BASE });
        assert.equal(p.title, '📋 Latest Daily Huddle');
        assert.equal(p.tag, 'huddle');
        assert.equal(p.url, `${BASE}/#huddle`);
        assert.equal(p.body, 'The plan for the day ahead. Tap to read it.');
    });

    test('circular and newsletter use their feature emoji + "Latest" headline, in the full document name', () => {
        const c = buildPushPayload({ feature: 'circular', body: 'x', baseUrl: BASE });
        assert.equal(c.title, '📰 Latest Weekly Retail Circular');
        assert.equal(c.url, `${BASE}/#circular`);
        const n = buildPushPayload({ feature: 'newsletter', body: 'x', baseUrl: BASE });
        assert.equal(n.title, '🗞️ Latest Marylebone Newsletter');
        assert.equal(n.url, `${BASE}/#newsletter`);
    });

    test('pay (event): caller-supplied headline + url, pay-reminder tag', () => {
        const p = buildPushPayload({
            feature: 'pay',
            headline: 'Pay cut-off today — payday Friday',
            body: 'Shifts up to today are paid on 28 March. Tap to open the Pay Calculator.',
            url: `${BASE}/paycalc.html?payday=2026-03-28`,
        });
        assert.equal(p.title, '💷 Pay cut-off today — payday Friday');
        assert.equal(p.tag, 'pay-reminder');
        assert.equal(p.url, `${BASE}/paycalc.html?payday=2026-03-28`);
    });

    test('unknown feature throws', () => {
        assert.throws(() => buildPushPayload({ feature: 'bogus', body: 'x', baseUrl: BASE }), /Unknown notification feature/);
    });

    test('event feature without headline/url throws (no silent bad payload)', () => {
        assert.throws(() => buildPushPayload({ feature: 'pay', body: 'x', baseUrl: BASE }), /No headline/);
    });

    test('a hash-path feature with no baseUrl throws — it never builds "undefined/#huddle" (import-server-8)', () => {
        const hashed = Object.entries(NOTIFICATION_FEATURES).filter(([, f]) => f.hashPath).map(([k]) => k);
        assert.ok(hashed.length >= 3, 'premise: the document features deep-link by hash path');
        for (const feature of hashed) {
            assert.throws(() => buildPushPayload({ feature, body: 'x' }), /No url for notification feature/, feature);
            assert.throws(() => buildPushPayload({ feature, body: 'x', baseUrl: '' }), /No url/, `${feature}, empty base`);
        }
        assert.equal(buildPushPayload({ feature: 'passwordReset', body: 'x', url: `${BASE}/trains.html` }).url, `${BASE}/trains.html`,
            'an explicit url still needs no base');
    });

    test('enforces the length budgets: an over-long caller headline/body is clipped with an ellipsis', () => {
        const longHead = 'Payday Friday and a great many extra words that run well past the forty character title budget';
        const longBody = 'Open the Pay Calculator to estimate your pay for this period and also read a lot of additional text far beyond the eighty character body budget line';
        const p = buildPushPayload({
            feature: 'pay', headline: longHead, body: longBody, url: `${BASE}/paycalc.html`,
        });
        assert.ok(p.title.length <= 40, `title clipped to budget (was ${p.title.length})`);
        assert.ok(p.body.length <= 80, `body clipped to budget (was ${p.body.length})`);
        assert.ok(p.title.endsWith('…') && p.body.endsWith('…'), 'clipped text ends with an ellipsis');
        assert.ok(p.title.startsWith('💷'), 'the leading feature emoji is preserved through the clip');
    });

    test('within-budget headline/body are returned unchanged (no spurious ellipsis)', () => {
        const p = buildPushPayload({ feature: 'huddle', body: 'The plan for the day ahead. Tap to read it.', baseUrl: BASE });
        assert.equal(p.title, '📋 Latest Daily Huddle');
        assert.equal(p.body, 'The plan for the day ahead. Tap to read it.');
    });

    test('design-language invariants hold for every feature: one leading emoji, no exclamation, title within budget', () => {
        for (const [key, f] of Object.entries(NOTIFICATION_FEATURES)) {
            const title = f.defaultHeadline ? `${f.emoji} ${f.defaultHeadline}` : `${f.emoji} Pay cut-off today — payday Friday`;
            assert.ok(title.startsWith(f.emoji), `${key} title must lead with its feature emoji`);
            assert.ok(!title.includes('!'), `${key} title must not use an exclamation mark`);
            assert.ok(title.length <= 40, `${key} title "${title}" exceeds the 40-char budget (${title.length})`);
            assert.ok(typeof f.tag === 'string' && f.tag.length > 0, `${key} must have a stable tag`);
        }
    });
});

// ── isAllowedPushEndpoint (v24.48, external audit F4) ────────────────────────────────────────────
describe('isAllowedPushEndpoint — the server sends only to a real push service', () => {
    test('every browser family the staff use is allowed', () => {
        for (const ep of [
            'https://fcm.googleapis.com/fcm/send/abc:def',
            'https://updates.push.services.mozilla.com/wpush/v2/gAAA',
            'https://web.push.apple.com/QGuQ',
            'https://wns2-db5p.notify.windows.com/w/?token=BQYA',
            'https://android.googleapis.com/gcm/send/abc',
        ]) assert.equal(isAllowedPushEndpoint(ep), true, ep);
    });
    test('a lookalike host, a loopback or private address, a plain-http URL, credentials or a port are refused', () => {
        for (const ep of [
            'https://fcm.googleapis.com.evil.example/x', 'https://evilfcm.googleapis.com/x', 'https://googleapis.com/x',
            'https://127.0.0.1:8443/audit-only', 'https://localhost/x', 'https://10.0.0.5/x', 'https://169.254.169.254/latest',
            'http://fcm.googleapis.com/fcm/send/x', 'https://user:pw@fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x',
            '', 'not a url', null, undefined, 42, 'https://fcm.googleapis.com/' + 'a'.repeat(3000),
        ]) assert.equal(isAllowedPushEndpoint(ep), false, String(ep));
    });
});

// ── shouldDeleteSubscription (fan-out dead-subscription decision, v16.15/v16.81) ──────────────
describe('shouldDeleteSubscription', () => {
    test('deletes on 410 Gone and 404 Not Found (genuinely dead endpoints)', () => {
        assert.equal(shouldDeleteSubscription(410), true);
        assert.equal(shouldDeleteSubscription(404), true);
    });
    test('does NOT delete on 401 — a VAPID-auth misconfig would wipe the whole collection', () => {
        assert.equal(shouldDeleteSubscription(401), false);
    });
    test('does NOT delete on transient/server errors (5xx, 429, network) or missing status', () => {
        for (const code of [500, 502, 503, 429, 400, 403, undefined, null, 0, NaN])
            assert.equal(shouldDeleteSubscription(code), false, `status ${code} must be kept`);
    });
});
