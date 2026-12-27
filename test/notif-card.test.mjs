// @lane unit
/**
 * notif-card.test.mjs — the Settings Notifications card's WIRING, through the real `initNotificationsCard`.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/notif-card.test.mjs   (part of `npm run test:unit`)
 *
 * notif-card-core.test.mjs proves the words for every state; this proves the card ASKS at the right
 * moments and paints what it hears. Each block is a defect the words could not see:
 *
 *   · it read once, so a member who allowed notifications in the phone's settings came back to
 *     "Blocked" until a reload — the visibility, back/forward-cache and Permissions API re-reads;
 *   · Enable did not wait for the session, so the record was saved with no owner — or not at all;
 *     and then it waited BEFORE asking, outside the tap that iPhone Safari needs the ask inside;
 *   · Chrome's quiet prompt can leave `requestPermission()` unsettled for ever, and the button sat on
 *     "Turning on…" with it;
 *   · Settings never re-registered the device, so "✓ On" could have no record behind it;
 *   · and it must still hear `myb:notif-changed`, which is how the drawer's bell tells it.
 *
 * notif.js is stubbed (it imports the Firebase SDK, unloadable in Node) by a stand-in that keeps the
 * one property under test: enable and disable ANNOUNCE, as the real `_announce` does. The page is
 * settings.html's own body, in a real DOM (test/fake-dom.mjs), so the card paints the markup it ships with.
 */
import { test, describe, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { domFrom, installDom } from './fake-dom.mjs';

// ── notif.js, as the card sees it ────────────────────────────────────────────────────────────────
const env = {
    supported: true, ios: false, standalone: false, offByChoice: false,
    /** what both reads answer @type {string} */ state: 'off-default',
    peeks: 0, gets: 0, enables: 0, subscribes: 0, disables: 0,
    /** when set, enableNotifications waits on this before answering @type {Promise<void>|null} */ enableHold: null,
    /** what the card asked to be told, should the browser's question go unanswered @type {(() => void)|undefined} */ stillAsking: undefined,
    /** how a turn-on that does not work ends: answering 'off-lapsed', as the real one does, or throwing @type {null|'answers'|'throws'} */ enableFails: null,
    /** the browser refuses a turn-off, by the same two ways: still on @type {null|'answers'|'throws'} */ disableFails: null,
    /** each peek waits on the next of these before it answers — with the state as it was when the peek STARTED @type {Promise<void>[]} */ peekHolds: [],
};
const announce = (/** @type {string} */ state) => { globalThis.document.dispatchEvent(new CustomEvent('myb:notif-changed', { detail: { state } })); return state; };
mock.module('../display-mode.js', { namedExports: { isIOS: () => env.ios, isStandalone: () => env.standalone } });
mock.module('../notif.js', { namedExports: {
    notifSupported: () => env.supported,
    notifOffByChoice: () => env.offByChoice,
    peekNotifState: async () => { env.peeks++; const state = env.state; const hold = env.peekHolds.shift(); if (hold) await hold; return state; },
    getNotifState: async () => { env.gets++; return env.state; },
    // Like the real one: the permission request (counted in `enables`) is made before anything is
    // awaited, and `beforeSubscribe` is awaited only after it, before the subscribe (`subscribes`).
    enableNotifications: async (/** @type {{ beforeSubscribe?: () => Promise<unknown>, stillAsking?: () => void }} */ { beforeSubscribe, stillAsking } = {}) => {
        env.enables++; env.stillAsking = stillAsking;
        if (beforeSubscribe) await beforeSubscribe();
        env.subscribes++;
        if (env.enableHold) await env.enableHold;
        if (env.enableFails === 'throws') throw new Error('subscribe failed');
        if (env.enableFails === 'answers') return announce('off-lapsed');
        env.state = 'on'; env.offByChoice = false;
        return announce('on');
    },
    disableNotifications: async () => { env.disables++; if (env.disableFails === 'throws') throw new Error('no service worker'); if (env.disableFails) return announce('on'); env.state = 'off-default'; env.offByChoice = true; return announce('off-default'); },
} });
/** How often the card said "a new control is under the finger" (overlay-tap.js). */
let turned = 0;
mock.module('../overlay.js', { namedExports: { initCardCollapse: () => ({ setOpen() {} }), noteOpened: () => { turned++; } } });

// ── The page: settings.html's own body, with a Home Screen name no page ships ───────────────────
const PAGE = /<body[^>]*>([\s\S]*)<\/body>/.exec(readFileSync(new URL('../settings.html', import.meta.url), 'utf8'))?.[1] ?? '';
/** The page's elements by id, looked up as each is asked for: one the card removed, or a test did, is null. @type {Record<string, any>} */
const els = new Proxy({}, { get: (_, id) => globalThis.document.getElementById(String(id)) });
/** @type {Function[]} */ let permListeners;
/** @type {() => void} */ let restoreDom = () => {};
/** Tell the page something happened to it, as the browser does. */
const tell = (/** @type {any} */ target, /** @type {string} */ type, props = {}) => target.dispatchEvent(Object.assign(new Event(type), props));

/** A fresh page, and the kinds its card lists, in the order it lists them. */
function drawPage() {
    restoreDom();
    permListeners = [];
    const { document, window } = domFrom(PAGE);
    restoreDom = installDom(document, window);
    document.head.insertAdjacentHTML('beforeend', '<meta name="apple-mobile-web-app-title" content="Home Label">');
    /** @type {any} */ (document).visibilityState = 'visible';
    globalThis.window = window;
    Object.defineProperty(globalThis, 'navigator', { configurable: true, writable: true, value: {
        userAgent: 'Mozilla/5.0 (Linux; Android 13; Pixel 5)',
        permissions: { query: async () => ({ addEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => { if (t === 'change') permListeners.push(fn); } }) },
    } });
    globalThis.Notification = /** @type {any} */ ({ permission: 'default' });
    return /** @type {any[]} */ ([...document.querySelectorAll('#notifKinds .notif-kind')]);
}

/** Let every pending promise run. On `setImmediate`, which the ask-limit tests leave real while they hold
 *  `setTimeout` in their own hands — so settling never fires the limit, and only `tick` does. */
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise(r => setImmediate(r)); };

const { initNotificationsCard } = await import('../notif-card.js');
const { STILL_ASKING_LINE, ENABLE_FAILED_LINE, DISABLE_FAILED_LINE } = await import('../notif-card-core.js');

/** @type {Array<[string, string, string|undefined]>} */ let reports;
/** @param {Partial<Parameters<typeof initNotificationsCard>[0]>} [o] */
async function openCard(o = {}) {
    reports = [];
    initNotificationsCard({ onState: (s, c, t) => reports.push([s, c, t]), sessionReady: Promise.resolve(true), ...o });
    await settle();
}
const lastReport = () => reports.at(-1);
const shown = (/** @type {any} */ b) => b.hidden === false;

/** @type {any[]} */ let kinds;
beforeEach(() => {
    Object.assign(env, { supported: true, ios: false, standalone: false, offByChoice: false, state: 'off-default',
        peeks: 0, gets: 0, enables: 0, subscribes: 0, disables: 0, enableHold: null, stillAsking: undefined, enableFails: null, disableFails: null, peekHolds: [] });
    kinds = drawPage();
});

describe('Enable and Disable, through the real card — and it hears myb:notif-changed', () => {
    test('Enable turns it on; Disable turns it off as a choice', async () => {
        await openCard();
        assert.ok(shown(els.notifEnableBtn), 'premise: off, with Enable shown');
        assert.deepEqual(lastReport(), ['action', 'Off', undefined]);
        await els.notifEnableBtn.click();
        await settle();
        assert.equal(env.enables, 1);
        assert.deepEqual(lastReport(), ['ok', '✓ On', undefined]);
        assert.ok(shown(els.notifDisableBtn) && !shown(els.notifEnableBtn));
        assert.equal(els.notifStatusMsg.textContent, 'Notifications are on for this device — you’ll get each one listed above.');
        await els.notifDisableBtn.click();
        await settle();
        assert.equal(env.disables, 1);
        assert.deepEqual(lastReport(), ['ok', 'Off', 'plain']);
        assert.equal(els.notifDisableBtn.textContent, 'Turn off notifications', 'the button is not left on "Turning off…"');
    });
    test('another control\'s change — the drawer\'s bell — repaints the card', async () => {
        await openCard();
        const before = env.peeks;
        env.state = 'on';
        globalThis.document.dispatchEvent(new CustomEvent('myb:notif-changed', { detail: { state: 'on' } }));
        await settle();
        assert.ok(env.peeks > before, 'the card re-read on the event');
        assert.deepEqual(lastReport(), ['ok', '✓ On', undefined]);
    });
    // The stand-in only ever SUCCEEDED (test audit, 22 Dec 2026), so the line a failed turn-on leaves could be
    // deleted, and a turn-on that threw could be reported as on, with this file green.
    for (const how of /** @type {const} */ (['answers', 'throws'])) {
        test(`a turn-on that fails (${how}) says so, and gives the button back`, async () => {
            env.enableFails = how;
            await openCard();
            await els.notifEnableBtn.click();
            await settle();
            assert.equal(env.enables, 1, 'premise: the turn-on was tried');
            assert.equal(els.notifStatusMsg.textContent, ENABLE_FAILED_LINE, 'the card was left exactly as it was, as if the tap had not landed');
            assert.deepEqual([shown(els.notifEnableBtn), els.notifEnableBtn.disabled, els.notifEnableBtn.textContent], [true, false, 'Turn on notifications']);
            assert.deepEqual(lastReport(), ['action', 'Off', undefined]);
        });
    }
    for (const how of /** @type {const} */ (['answers', 'throws'])) test(`a turn-off that fails (${how}) says they are still on, and gives the button back`, async () => {
        env.state = 'on'; env.disableFails = how;
        await openCard();
        await els.notifDisableBtn.click();
        await settle();
        assert.equal(env.disables, 1, 'premise: the turn-off was tried');
        assert.equal(els.notifStatusMsg.textContent, DISABLE_FAILED_LINE);
        assert.deepEqual([shown(els.notifDisableBtn), els.notifDisableBtn.disabled], [true, false]);
        assert.deepEqual(lastReport(), ['ok', '✓ On', undefined]);
    });
    // "Turn off" becomes "Turn on" in the same place, so the second half of a double tap turned them straight back on
    // (27 Dec 2026). overlay-tap.js decides which tap that is; the card's part is to say its button has turned, once the
    // answer has landed and not before.
    test('each answer says a new button is under the finger, a failed one too', async () => {
        await openCard();
        turned = 0;
        /** @type {() => void} */ let land = () => {};
        env.enableHold = new Promise(r => { land = () => r(undefined); });
        await els.notifEnableBtn.click();
        await settle();
        assert.equal(turned, 0, 'premise: still turning on');
        land();
        await settle();
        assert.equal(turned, 1);
        env.disableFails = 'answers';
        await els.notifDisableBtn.click();
        await settle();
        assert.equal(turned, 2);
    });
    test('blocked: the steps for THIS device are shown, with the route kept whole — an Android tab\'s, and a computer\'s', async () => {
        env.state = 'denied';
        await openCard();
        assert.equal(els.notifDeniedMsg.hidden, false, 'the steps stayed hidden');
        assert.equal(els.notifDeniedMsg.textContent,
            'On Android: tap the icon at the left of the address bar (a padlock or two sliders)\u00a0→ Site settings →\u00a0Notifications →\u00a0Allow. Then come back to this page — it updates by itself.');
        assert.equal(els.notifDeniedMsg.querySelector('.nav-path')?.textContent, 'Site settings →\u00a0Notifications →\u00a0Allow');
        assert.ok(!shown(els.notifEnableBtn) && !shown(els.notifDisableBtn), 'a blocked device is offered no button');
        drawPage();
        /** @type {any} */ (globalThis.navigator).userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)';
        await openCard();
        const [lead, route, tail] = els.notifDeniedMsg.childNodes;
        assert.match(lead.textContent, /^In Chrome: /);
        assert.deepEqual([route.className, route.textContent], ['nav-path', 'Site settings →\u00a0Notifications →\u00a0Allow']);
        assert.match(tail.textContent, /^\. In another browser, /);
    });
    test('markup missing: the card reports that it could not check, rather than saying nothing', async () => {
        // Silence here froze the Settings summary on "Checking your settings…" (the card's own comment).
        els.notifDeniedMsg.remove();
        await openCard();
        assert.deepEqual(reports, [['error', 'Couldn’t check', undefined]]);
    });
});

describe('it re-reads when the answer may have changed outside the page', () => {
    test('coming back to the page: visible again repaints; hidden does not read', async () => {
        env.state = 'denied';
        await openCard();
        assert.deepEqual(lastReport(), ['blocked', 'Blocked', undefined], 'premise: blocked');
        env.state = 'off-default';     // allowed again in the phone's settings — not yet subscribed
        const before = env.peeks;
        globalThis.document.visibilityState = 'hidden';
        tell(document, 'visibilitychange');
        await settle();
        assert.equal(env.peeks, before, 'nothing to read while hidden');
        globalThis.document.visibilityState = 'visible';
        tell(document, 'visibilitychange');
        await settle();
        assert.deepEqual(lastReport(), ['action', 'Off', undefined]);
        assert.ok(shown(els.notifEnableBtn), 'Enable is offered without leaving the page');
        assert.equal(els.notifDeniedMsg.hidden, true, 'the blocked steps are gone');
    });
    test('restored from the back/forward cache repaints; an ordinary pageshow does not read again', async () => {
        await openCard();
        const before = env.peeks;
        tell(window, 'pageshow', { persisted: false });
        await settle();
        assert.equal(env.peeks, before);
        env.state = 'on';
        tell(window, 'pageshow', { persisted: true });
        await settle();
        assert.deepEqual(lastReport(), ['ok', '✓ On', undefined]);
    });
    test('the browser reporting the permission changed repaints', async () => {
        await openCard();
        assert.equal(permListeners.length, 1, 'the card listens to the notifications permission');
        env.state = 'denied';
        permListeners[0]();
        await settle();
        assert.deepEqual(lastReport(), ['blocked', 'Blocked', undefined]);
    });
    test('no Permissions API: the card still opens and reads', async () => {
        /** @type {any} */ (globalThis.navigator).permissions = undefined;
        await openCard();
        assert.deepEqual(lastReport(), ['action', 'Off', undefined]);
    });
    test('a Permissions API that refuses the question — by throwing or by rejecting — costs the card nothing', async () => {
        for (const query of [() => { throw new TypeError('not a permission name'); }, () => Promise.reject(new TypeError('not a permission name'))]) {
            drawPage();
            /** @type {any} */ (globalThis.navigator).permissions = { query };
            await openCard();
            assert.deepEqual(lastReport(), ['action', 'Off', undefined]);
        }
    });
    test('an older read that lands late is not painted over a newer one', async () => {
        // The first read is slow and saw "blocked"; the member comes back having allowed notifications, and the
        // second read answers first. The slow one must not put "Blocked" back.
        /** @type {() => void} */ let release = () => {};
        env.state = 'denied';
        env.peekHolds.push(new Promise(r => { release = () => r(); }));
        await openCard({ sessionReady: Promise.resolve(false) });
        assert.deepEqual(reports, [], 'premise: the first read has not answered');
        env.state = 'on';
        tell(document, 'visibilitychange');
        await settle();
        assert.deepEqual(lastReport(), ['ok', '✓ On', undefined], 'premise: the newer read is painted');
        release();
        await settle();
        assert.deepEqual(reports, [['ok', '✓ On', undefined]], 'the older read was painted when it landed');
    });
});

describe('the session', () => {
    test('Settings re-registers the device ONCE, when the session is ready', async () => {
        await openCard();
        assert.equal(env.gets, 1, 'getNotifState re-saves the record when its owner is missing');
        tell(document, 'visibilitychange');
        await settle();
        assert.equal(env.gets, 1, 'every later read is a peek');
    });
    test('no session, no re-registration', async () => {
        await openCard({ sessionReady: Promise.resolve(false) });
        assert.equal(env.gets, 0);
    });
    test('Enable asks for permission inside the tap, and waits for the session before it subscribes', async () => {
        /** @type {(v: boolean) => void} */ let ready = () => {};
        await openCard({ sessionReady: new Promise(r => { ready = r; }) });
        const click = els.notifEnableBtn.click();
        // Read with nothing awaited since the tap: iPhone Safari honours a permission request only
        // while the tap's activation lasts, so one made after an await may show no prompt (v26.53).
        assert.equal(env.enables, 1, 'the permission request waited for something — it must run in the tap itself');
        await settle();
        assert.equal(env.subscribes, 0, 'subscribed before the session was ready');
        assert.equal(els.notifEnableBtn.textContent, 'Turning on…');
        ready(true);
        await click;
        await settle();
        assert.equal(env.enables, 1, 'asked once');
        assert.equal(env.subscribes, 1);
        assert.deepEqual(lastReport(), ['ok', '✓ On', undefined]);
    });
});

describe('a permission question that never settles does not hold the button', () => {
    // When it is told is notif.js's (`stillAsking`, notif.test.mjs); what it then does is the card's.
    test('told the browser is still asking, the button is back and the card says so — and the late answer still lands', async () => {
        /** @type {() => void} */ let release = () => {};
        env.enableHold = new Promise(r => { release = () => r(); });
        await openCard();
        const click = els.notifEnableBtn.click();
        await settle();
        assert.equal(els.notifEnableBtn.textContent, 'Turning on…', 'premise: waiting on the browser');
        env.stillAsking?.();
        await settle();
        assert.equal(els.notifEnableBtn.textContent, 'Turn on notifications');
        assert.equal(els.notifEnableBtn.disabled, false);
        assert.equal(els.notifStatusMsg.textContent, STILL_ASKING_LINE);
        // The answer can land while the card is still reading its state again to say so.
        /** @type {() => void} */ let read = () => {};
        env.peekHolds = [new Promise(r => { read = () => r(); })];
        env.stillAsking?.();
        release();
        await click;
        read();
        await settle();
        assert.notEqual(els.notifStatusMsg.textContent, STILL_ASKING_LINE, 'answered, and still said to be asking');
        assert.deepEqual(lastReport(), ['ok', '✓ On', undefined]);
    });
});

// docs-notifs-4: "no read is painted while a button's action is in flight" (the header) — a re-read that lands mid-Enable
// would put "Turn on notifications" back under the member's finger while the first enable still runs.
describe('a re-read that lands while Enable is in flight does not repaint the button', () => {
    test('coming back to the page mid-Enable leaves "Turning on…", disabled, until the enable answers', async () => {
        /** @type {() => void} */ let release = () => {};
        env.enableHold = new Promise(r => { release = () => r(); });
        await openCard();
        const click = els.notifEnableBtn.click();
        await settle();
        env.state = 'off-default';
        const before = env.peeks;
        tell(document, 'visibilitychange');
        await settle();
        assert.ok(env.peeks > before, 'premise: the card did read');
        assert.equal(els.notifEnableBtn.textContent, 'Turning on…');
        assert.equal(els.notifEnableBtn.disabled, true);
        release();
        await click;
        await settle();
        assert.deepEqual(lastReport(), ['ok', '✓ On', undefined]);
    });
});

// ── FOCUS IS NOT DROPPED (owner, 26 Nov 2026) ─────────────────────────────────────────────────────────
// (The mirror's line went with the mirror: Settings never opens there now, and the bell's is nav-bell.test.mjs's.)
describe('after Turn on or Turn off, focus goes to the button the card now shows', () => {
    test('focus that fell to the page goes to Turn off, then back to Turn on', async () => {
        await openCard();
        await els.notifEnableBtn.click();
        await settle();
        assert.equal(document.activeElement, els.notifDisableBtn, 'focus left on <body> once Turn on was hidden');
        document.activeElement = document.body;
        await els.notifDisableBtn.click();
        await settle();
        assert.equal(document.activeElement, els.notifEnableBtn);
    });
    // SAFARI leaves focus ON a button that is disabled and hidden, where the others drop it to the page (27 Dec 2026).
    test('focus left on the hidden button goes to the one now shown', async () => {
        await openCard();
        els.notifEnableBtn.focus();
        await els.notifEnableBtn.click();
        await settle();
        assert.equal(document.activeElement, els.notifDisableBtn, 'the keyboard was left on a button nobody can see');
    });
    test('a member who has moved focus on keeps their place', async () => {
        await openCard();
        const elsewhere = document.body.appendChild(document.createElement('button'));
        elsewhere.focus();
        await els.notifEnableBtn.click();
        await settle();
        assert.equal(document.activeElement, elsewhere);
    });
});

describe('what the card lists', () => {
    test('a member\'s list ends on a kind — no stray separator after the last one shown', async () => {
        await openCard();
        assert.equal(kinds[2].textContent, 'Marylebone Newsletter ·');
        assert.equal(kinds[4].textContent, 'Password reset', 'the last kind shown carries no "·"');
    });
    test('the pay reminder is listed, in the subtitle and in the list, only to a member who is sent it', async () => {
        await openCard();
        assert.deepEqual([els.notifHintPay.hidden, els.notifKindPay.hidden], [true, true], 'listed to a member who is never sent it');
        kinds = drawPage();
        await openCard({ payReminders: true });
        assert.deepEqual([els.notifHintPay.hidden, els.notifKindPay.hidden], [false, false]);
        assert.deepEqual(kinds.filter(k => !k.hidden).map(k => k.textContent).slice(-2), ['Pay reminder ·', 'Password reset']);
    });
    test('the admin-only kinds are listed to the admin alone, and the list still ends on a kind', async () => {
        await openCard();
        assert.deepEqual([els.notifKindResetRequests.hidden, els.notifKindErrorLog.hidden, els.notifKindSiteWatch.hidden], [true, true, true], 'listed to a member who is never sent them');
        kinds = drawPage();
        await openCard({ adminNotices: true });
        assert.deepEqual([els.notifKindResetRequests.hidden, els.notifKindErrorLog.hidden, els.notifKindSiteWatch.hidden], [false, true, true], 'another admin: the last two are the master admin’s');
        kinds = drawPage();
        await openCard({ adminNotices: true, masterNotices: true });
        assert.deepEqual([els.notifKindResetRequests.hidden, els.notifKindErrorLog.hidden, els.notifKindSiteWatch.hidden], [false, false, false]);
        assert.deepEqual(kinds.filter(k => !k.hidden).map(k => k.textContent).slice(-3), ['Reset requests ·', 'Error Log ·', 'App website']);
    });
    test('an iPhone in a browser: "Home Screen first", and the list is the installed app\'s', async () => {
        Object.assign(env, { supported: false, ios: true, standalone: false });
        await openCard();
        assert.deepEqual(lastReport(), ['n/a', 'Home Screen first', undefined]);
        assert.equal(els.notifKinds.hidden, false);
        assert.equal(els.notifKindsLead.textContent, 'In the Home Screen app, you’ll get:');
        assert.match(els.notifStatusMsg.textContent, /find Home Label \(the name under its icon\)/, 'the label is read from the page');
        assert.equal(env.gets, 0, 'nothing to re-register on a device without push');
    });
    test('a browser that can never get them is promised nothing', async () => {
        env.supported = false;
        await openCard();
        assert.deepEqual(lastReport(), ['n/a', 'Not available', undefined]);
        assert.equal(els.notifKinds.hidden, true);
    });
});
