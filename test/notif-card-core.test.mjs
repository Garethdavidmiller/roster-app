// @lane hygiene
/**
 * notif-card-core.test.mjs — what the Settings Notifications card says, for every device it can meet.
 * Run: node scripts/run-tests.mjs test/notif-card-core.test.mjs   (part of `npm run test:hygiene`)
 *
 * Organised by the ways the card has been WRONG, each once: a device that cannot get notifications
 * promised a list of them; an iPhone given the install steps twice (once here, once on the Install
 * card); a blocked phone sent to a padlock in "Chrome’s" address bar; the timetable change listed after
 * its one reminder had been sent. The words are a pure function, so every platform is checked here
 * without a browser; the wiring that feeds them is notif-card.test.mjs's.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { notifCardWords, homeScreenLabel, punctuateKinds, STILL_ASKING_LINE, ENABLE_FAILED_LINE, DISABLE_FAILED_LINE } from '../notif-card-core.js';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

/** A device, Android in a browser tab on the main address, with push — override what a case needs.
 *  @param {Partial<import('./notif-card-core.js').NotifDevice>} [o] @returns {import('./notif-card-core.js').NotifDevice} */
const device = (o = {}) => ({ supported: true, state: 'off-default', offByChoice: false, ios: false, android: true,
    installed: false, appLabel: 'Home Label', ...o });
const IPHONE_TAB = { supported: false, state: /** @type {const} */ ('unsupported'), ios: true, android: false };

describe('a device that cannot get notifications is promised none', () => {
    test('an iPhone in a browser: "Home Screen first", the installed app\'s list, and a POINTER to the Install card', () => {
        const w = notifCardWords(device(IPHONE_TAB));
        assert.equal(w.chip, 'Home Screen first');
        assert.equal(w.report, 'n/a', 'the to-do is the Install card\'s, not a second one here');
        assert.equal(w.kinds, 'after-install');
        assert.equal(w.button, null);
        // The steps live on the Install card. Two sets of instructions on one page is the regression this pins.
        assert.match(w.status, /see “Install on this device” below/);
        assert.doesNotMatch(w.status, /Share|Add to Home Screen|web\.app/, 'the steps are repeated');
        assert.match(w.status, /open it and turn notifications on there\.$/);
    });
    test('the iPhone line names the app by the label under its icon, and manages without one', () => {
        assert.match(notifCardWords(device({ ...IPHONE_TAB })).status, /find Home Label \(the name under its icon\) on your Home Screen/);
        const bare = notifCardWords(device({ ...IPHONE_TAB, appLabel: null })).status;
        assert.match(bare, /open the roster from your Home Screen \(find it by the name under its icon\)/);
        assert.doesNotMatch(bare, /null|undefined/);
    });
    test('an iPhone already on the Home Screen with no push needs a newer iOS — and is listed nothing', () => {
        const w = notifCardWords(device({ ...IPHONE_TAB, installed: true }));
        assert.equal(w.status, 'Notifications need iOS 16.4 or later. Update in Settings →\u00a0General →\u00a0Software Update.');
        assert.equal(w.chip, 'Not available');
        assert.equal(w.kinds, 'hidden');
    });
    test('any other browser without push says so, names browsers that can — and lists nothing', () => {
        for (const o of [{ android: true }, { android: false }]) {
            const w = notifCardWords(device({ supported: false, state: 'unsupported', ...o }));
            assert.equal(w.status, 'This browser can’t show notifications from the roster — try a recent Chrome, Edge or Firefox.');
            assert.equal(w.chip, 'Not available');
            assert.equal(w.kinds, 'hidden');
            assert.equal(w.report, 'n/a');
        }
    });
    test('a device that CAN get them lists them, in every state', () => {
        for (const state of /** @type {const} */ (['on', 'off-default', 'off-lapsed', 'denied'])) {
            assert.equal(notifCardWords(device({ state })).kinds, 'shown', state);
        }
    });
});

describe('each state says what it is, and the status lines point at the member\'s own list', () => {
    test('on / off / chosen off / lapsed', () => {
        const on = notifCardWords(device({ state: 'on' }));
        assert.deepEqual([on.report, on.chip, on.button], ['ok', '✓ On', 'disable']);
        assert.equal(on.status, 'Notifications are on for this device — you’ll get each one listed above.');
        const off = notifCardWords(device());
        assert.deepEqual([off.report, off.chip, off.button], ['action', 'Off', 'enable']);
        assert.equal(off.status, 'Select “Turn on notifications” to get the ones listed above.');
        const chosen = notifCardWords(device({ offByChoice: true }));
        assert.deepEqual([chosen.report, chosen.chip, chosen.tone, chosen.button], ['ok', 'Off', 'plain', 'enable'],
            'switched off here is nothing to do, and not coloured as good news');
        assert.equal(chosen.status, 'Notifications are off on this device. Select “Turn on notifications” to start them again.');
        const lapsed = notifCardWords(device({ state: 'off-lapsed', offByChoice: true }));
        assert.equal(lapsed.report, 'action', 'a lapse outranks an old choice: the browser lost a subscription');
        assert.equal(lapsed.status, 'Notifications were on but have stopped. Select “Turn on notifications” to start them again.');
        assert.deepEqual([lapsed.chip, lapsed.button], ['Off', 'enable']);
    });
    test('the lines the card adds after a tap: the browser still asking, a turn-on that failed, and a turn-off', () => {
        // Imported by the card and by its test, so each was only ever compared with itself (test audit, 22 Dec 2026).
        assert.equal(STILL_ASKING_LINE, 'Your browser is still asking whether to allow notifications. Choose Allow in its prompt to turn them on.');
        assert.equal(ENABLE_FAILED_LINE, 'Couldn’t turn notifications on. Check your connection and try again — if it keeps failing, contact the admin.');
        assert.equal(DISABLE_FAILED_LINE, 'Couldn’t turn notifications off, so they are still on. Check your connection and try again — if it keeps failing, contact the admin.');
    });
    test('blocked: no button, the summary told it is blocked, and the line leads into the steps', () => {
        const w = notifCardWords(device({ state: 'denied' }));
        assert.deepEqual([w.report, w.chip, w.button], ['blocked', 'Blocked', null]);
        assert.equal(w.status, 'Notifications are blocked on this device, so this page can’t turn them on. To allow them:');
        assert.ok(w.steps);
    });
});

describe('a blocked device is told the route that exists on it — never assuming Chrome', () => {
    const steps = (/** @type {Partial<import('./notif-card-core.js').NotifDevice>} */ o) => notifCardWords(device({ state: 'denied', ...o })).steps;
    test('an iPhone: iOS Settings, under the name under its icon', () => {
        assert.deepEqual(steps({ ios: true, android: false, installed: true }),
            { text: 'On iPhone or iPad: open Settings →\u00a0Notifications, find Home Label (the name under its icon), and turn on Allow Notifications. Then come back to this page — it updates by itself.' });
        assert.deepEqual(steps({ ios: true, android: false, installed: true, appLabel: null }),
            { text: 'On iPhone or iPad: open Settings →\u00a0Notifications, find this app by the name under its icon, and turn on Allow Notifications. Then come back to this page — it updates by itself.' });
    });
    test('an Android tab: the address bar\'s icon, whichever browser draws it', () => {
        // In three parts, as a computer's: as one text a line began "→ Site settings" on a 360px phone (27 Dec 2026).
        assert.deepEqual(steps({}), { lead: 'On Android: tap the icon at the left of the address bar (a padlock or two sliders)\u00a0→ ',
            route: 'Site settings →\u00a0Notifications →\u00a0Allow', tail: '. Then come back to this page — it updates by itself.' });
    });
    test('the installed Android app, which has no address bar: the phone\'s own settings', () => {
        assert.deepEqual(steps({ installed: true }),
            { text: 'On Android: open your phone’s Settings →\u00a0Apps, find Home Label (the name under its icon), and turn on Notifications. Then come back to this page — it updates by itself.' });
    });
    test('the installed app on a computer, which has no address bar either: its own window\'s menu', () => {
        assert.deepEqual(steps({ android: false, installed: true }), { lead: 'In the app’s own window: open the menu at the top right (⋮ or …)\u00a0→ ',
            route: 'App info →\u00a0Settings', tail: ', and turn on Notifications. Then come back to this page — it updates by itself.' });
    });
    test('a computer: Chrome\'s route kept on one line, and a pointer for every other browser', () => {
        const s = /** @type {any} */ (steps({ android: false }));
        assert.equal(s.route, 'Site settings →\u00a0Notifications →\u00a0Allow');
        assert.equal(s.lead, 'In Chrome: click the icon at the left of the address bar (a padlock or two sliders)\u00a0→ ',
            'the icon is described, not named, and the arrow keeps to the word before it (a no-break space)');
        assert.equal(s.tail, '. In another browser, look in its settings for this site’s notifications. Then come back to this page — it updates by itself.');
    });
});

describe('the app is named by the label under its icon, read from the page', () => {
    test('read from the meta, trimmed; null when it is missing or empty', () => {
        const doc = (/** @type {string|null} */ content) => ({ querySelector: (/** @type {string} */ sel) =>
            (sel === 'meta[name="apple-mobile-web-app-title"]' && content !== null ? { getAttribute: () => content } : null) });
        assert.equal(homeScreenLabel(doc('  Label  ')), 'Label');
        assert.equal(homeScreenLabel(doc('')), null);
        assert.equal(homeScreenLabel(doc(null)), null);
        assert.equal(homeScreenLabel(null), null);
    });
    test('Settings carries the meta it is read from, so the iPhone advice has a name to give', () => {
        const meta = /<meta name="apple-mobile-web-app-title" content="([^"]+)">/.exec(readFileSync(new URL('./settings.html', REPO_ROOT_URL), 'utf8'));
        assert.ok(meta?.[1], 'settings.html has no apple-mobile-web-app-title — the advice falls back to "the name under its icon"');
    });
    test('no app name is written into the card\'s own words (app-name-parity covers the rest)', () => {
        const src = readFileSync(new URL('./notif-card-core.js', REPO_ROOT_URL), 'utf8');
        assert.doesNotMatch(src, /\bMYB\b/);
    });
});

describe('the listed kinds end on a kind, never on a separator', () => {
    test('every kind but the last carries " ·"', () => {
        assert.deepEqual(punctuateKinds(['Daily Huddle ·', 'Weekly Retail Circular ·', 'Marylebone Newsletter ·']),
            ['Daily Huddle ·', 'Weekly Retail Circular ·', 'Marylebone Newsletter']);
        assert.deepEqual(punctuateKinds(['A', 'B']), ['A ·', 'B']);
        assert.deepEqual(punctuateKinds([]), []);
    });
});
