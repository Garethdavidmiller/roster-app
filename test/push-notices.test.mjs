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
import { readFileSync } from 'node:fs';
import { createRequire } from 'module';

// Tests live in test/ but address files from the repository root.
const require = createRequire(new URL('../', import.meta.url));
const Module = require('node:module');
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

    test('password reset: its own headline, and a tap opens Settings, where the Password card is', () => {
        const p = buildPushPayload({ feature: 'passwordReset', body: 'x', baseUrl: BASE });
        assert.equal(p.title, '🔑 Password reset — set a new one');
        assert.equal(p.tag, 'password-reset');
        assert.equal(p.url, `${BASE}/settings.html`);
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
        assert.equal(buildPushPayload({ feature: 'passwordReset', body: 'x', url: `${BASE}/settings.html` }).url, `${BASE}/settings.html`,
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

    // THE CLIP, BY WHAT IT RETURNS (test audit, 22 Dec 2026). The test above asks only "no longer than the
    // budget, ending in an ellipsis" of two sentences full of spaces — so the body budget at 81, the
    // word-boundary rule deleted, the rule cutting at ANY space however far back, and a space left before the
    // ellipsis each passed, in this file and in every Functions suite.
    describe('the clip, by what it returns', () => {
        const URL_ = `${BASE}/paycalc.html`;
        const bodyOf = (body) => buildPushPayload({ feature: 'pay', headline: 'Payday Friday', body, url: URL_ }).body;
        const titleOf = (headline) => buildPushPayload({ feature: 'pay', headline, body: 'x', url: URL_ }).title;

        test('a body of exactly 80 characters is sent whole; one more and it is cut to 80 with the ellipsis', () => {
            assert.equal(bodyOf('b'.repeat(80)), 'b'.repeat(80));
            assert.equal(bodyOf('b'.repeat(81)), 'b'.repeat(79) + '…');
        });

        test('a title of exactly 40 is sent whole; one more and it is cut to 40, the emoji still leading', () => {
            const fits = 'H'.repeat(37);                       // "💷 " is three UTF-16 units
            assert.equal(`💷 ${fits}`.length, 40, 'fixture check: exactly on the budget');
            assert.equal(titleOf(fits), `💷 ${fits}`);
            assert.equal(titleOf(fits + 'H'), `💷 ${'H'.repeat(36)}…`);
        });

        test('a space within the last twelve characters is where it cuts — never mid-word, and no space before the ellipsis', () => {
            assert.equal(bodyOf('a'.repeat(70) + ' ' + 'b'.repeat(20)), 'a'.repeat(70) + '…');
            assert.equal(bodyOf('a'.repeat(70) + '  ' + 'b'.repeat(20)), 'a'.repeat(70) + '…', 'two spaces: the first is not left behind');
        });

        test('a space further back than that is NOT where it cuts — the line is not thrown away for one long word', () => {
            assert.equal(bodyOf('word ' + 'x'.repeat(100)), 'word ' + 'x'.repeat(74) + '…');
        });
    });

    test('a caller\'s own headline and url win over the feature\'s defaults', () => {
        // The documented overrides; nothing asked for either against a feature that HAS a default.
        const p = buildPushPayload({ feature: 'huddle', body: 'x', baseUrl: BASE, headline: 'Daily Huddle replaced', url: `${BASE}/guide.html` });
        assert.equal(p.title, '📋 Daily Huddle replaced');
        assert.equal(p.url, `${BASE}/guide.html`);
    });

    // A FEATURE THAT CANNOT LOAD (test audit, 22 Dec 2026). The table refuses, as the module loads, a feature
    // with no TTL (web-push's default holds "cut-off today" for four weeks) and one sharing another's tag (the
    // transport reads the TTL by tag, and a shared tag lets one notice replace another's). Both refusals could
    // be deleted with every suite green: no row is ever broken, so nothing reached them. Each case loads the
    // REAL module with one row changed, as the edit that adds a feature would leave it.
    describe('a feature without a TTL, or sharing a tag, cannot load', () => {
        const path = require.resolve('./functions/push-notices.js');
        const source = readFileSync(path, 'utf8');
        const loadWith = (/** @type {RegExp} */ find, /** @type {string} */ replace) => {
            assert.equal(source.split(find).length - 1, 1, `fixture check: ${find} is in the table once`);
            const changed = new Module(path, null);
            changed.filename = path;
            changed.paths = [];
            changed._compile(source.replace(find, () => replace), path);
            return changed.exports;
        };
        const PAY_TTL = /tag: 'pay-reminder', ttlSeconds: [^,}]+/;   // the row's two public fields, whatever the number is written as

        test('the control: a row changed to another good value loads, and is the table the builder reads', () => {
            const changed = loadWith(PAY_TTL, `tag: 'pay-reminder', ttlSeconds: 13 * 3600`);
            assert.equal(changed.NOTIFICATION_FEATURES.pay.ttlSeconds, 13 * 3600);
            assert.equal(NOTIFICATION_FEATURES.pay.ttlSeconds, 12 * 3600, 'and the real table is untouched');
        });

        for (const [what, ttl] of [['none', ''], ['zero', ', ttlSeconds: 0'], ['a negative one', ', ttlSeconds: -3600'], ['one that is not a number', ', ttlSeconds: \'12h\'']]) {
            test(`a feature whose TTL is ${what} is refused, by name`, () => {
                assert.throws(() => loadWith(PAY_TTL, `tag: 'pay-reminder'${ttl}`), /Notification feature pay has no ttlSeconds/);
            });
        }

        test('a feature given another feature\'s tag is refused, by name', () => {
            assert.throws(() => loadWith(/tag: 'circular',/, `tag: 'huddle',`), /Notification feature (huddle|circular) shares its tag "huddle"/);
        });
    });

    test('design-language invariants hold for every feature, through the builder: one leading emoji, no exclamation, a title that fits unclipped', () => {
        // Through buildPushPayload itself: this test built the title out of `f.emoji` and then asserted it began
        // with `f.emoji`, which could never fail. An event feature carries a realistic caller headline.
        for (const [key, f] of Object.entries(NOTIFICATION_FEATURES)) {
            const p = buildPushPayload({ feature: key, body: 'x', baseUrl: BASE,
                ...(f.defaultHeadline ? {} : { headline: 'Pay cut-off today — payday Friday' }),
                ...(f.hashPath ? {} : { url: `${BASE}/` }) });
            assert.ok(p.title.startsWith(`${f.emoji} `), `${key} title must lead with its feature emoji: ${p.title}`);
            assert.equal(p.title.split(f.emoji).length, 2, `${key} title carries its emoji once: ${p.title}`);
            assert.ok(!p.title.includes('!'), `${key} title must not use an exclamation mark`);
            assert.ok(p.title.length <= 40 && !p.title.endsWith('…'), `${key} title "${p.title}" outgrew the 40-char budget`);
            assert.equal(p.tag, f.tag);
            assert.ok(f.tag.length > 0, `${key} must have a stable tag`);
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
            // A user name alone, and a password alone: with both in one address, either half of the check could go.
            'https://user@fcm.googleapis.com/x', 'https://:pw@fcm.googleapis.com/x',
            '', 'not a url', null, undefined, 42, 'https://fcm.googleapis.com/' + 'a'.repeat(3000),
        ]) assert.equal(isAllowedPushEndpoint(ep), false, String(ep));
    });
});

// ── shouldDeleteSubscription (fan-out dead-subscription decision, v16.15/v16.81) ──────────────
describe('shouldDeleteSubscription', () => {
    // 410 Gone and 404 Not Found are genuinely dead endpoints. A 401 is a VAPID-auth misconfiguration, which
    // returns 401 for EVERY device, so deleting on it would wipe the whole collection; transient and server
    // errors and a missing status are kept too. Both senders are driven through it in push-transport.test.mjs.
    test('deletes on 410 and 404 only', () => {
        for (const code of [410, 404]) assert.equal(shouldDeleteSubscription(code), true, `status ${code} must be deleted`);
        for (const code of [401, 500, 502, 503, 429, 400, 403, undefined, null, 0, NaN])
            assert.equal(shouldDeleteSubscription(code), false, `status ${code} must be kept`);
    });
});
