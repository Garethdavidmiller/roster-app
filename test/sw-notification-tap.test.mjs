// @ts-check
// @lane hygiene
// sw-notification-tap.test.mjs — the service worker's `notificationclick`, run as the real worker script
// (Oct 2026 review: "a notification tap navigates the first app window it finds, with no check for
// unsaved or in-flight work", and "notificationclick is untested").
//
// Same sandbox idea as sw-fetch-doc.test.mjs: evaluate the WHOLE of service-worker.js in a vm context
// whose `clients` and `self` are stand-ins, capture the real listener, and dispatch a tap at it.
//
// What it pins:
//   1. A page that answers "busy" is NOT navigated — it is sent `myb-open-later` with the re-based url.
//   2. A page that answers "not busy" is navigated, as before.
//   3. A page that never answers (a release from before the question existed) is navigated after the
//      wait — the tap must still land.
//   4. No open window → a new one, at the re-based url; a payload naming another origin is re-based.
//   5. A window that cannot be brought forward or navigated → a new one: the tap is never dead.
// Part of test:hygiene (no mocks, nothing installed).

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import vm from 'node:vm';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const ROOT = fileURLToPath(REPO_ROOT_URL);
const SW_SRC = readFileSync(join(ROOT, 'service-worker.js'), 'utf8');
const ORIGIN = 'https://myb-roster.web.app';
const SCOPE = `${ORIGIN}/`;
/** An install below the origin's root, as at the Pages mirror, whose bare origin is a different, empty site. */
const SUB_PATH = 'https://garethdavidmiller.github.io/roster-app/';
// THE WORKER'S WAIT FOR AN ANSWER IS HELD, NOT RACED (test audit, Dec 2026). The worker asks the page "busy?" over a
// port and gives up after a wait. Run in real time, that wait raced the port's reply: sped up to 25 ms it lost on a
// loaded machine (an earlier false red), and at its full 500 ms it still lost when the machine was loaded harder —
// "a BUSY page is left where it is" failed on the unchanged worker in the audit's runs. So the timer the worker arms
// straight after its question is caught here and fired by the test: never for a page that answers, and at once, when
// the question has been asked, for the page that stays silent. How long the worker asked to wait is recorded, and the
// silent case holds it to a real wait.

/**
 * Boot the worker and tap one notification.
 * `at` is a window's own address (default: this app's Admin); `focus` and `navigate` make that step fail, as a phone's does.
 * @param {{ windows: Array<{ answer?: 'busy'|'idle'|'silent', at?: string, focus?: 'null'|'reject', navigate?: 'reject' }>, url: string, scope?: string }} o
 */
async function tap(o) {
    const scope = o.scope ?? SCOPE;
    /** @type {Record<string, Function>} */
    const listeners = {};
    const opened = /** @type {string[]} */ ([]);
    let closed = 0;
    /** The worker's wait for the page's answer, once armed. @type {{ fn: Function, ms: number }|null} */
    let busyWait = null;
    let nextTimerIsTheWait = false;   // the worker arms it in the same turn as its question (askIfBusy)
    const wins = o.windows.map(w => {
        const rec = { navigated: /** @type {string[]} */ ([]), messages: /** @type {any[]} */ ([]) };
        const client = {
            url: w.at ?? `${scope}admin.html`,
            focus: async () => { if (w.focus === 'reject') throw new TypeError('a stale handle'); return w.focus === 'null' ? null : client; },
            navigate: async (/** @type {string} */ u) => { if (w.navigate) throw new TypeError('cannot navigate'); rec.navigated.push(u); return client; },
            postMessage(/** @type {any} */ msg, /** @type {any[]} */ ports) {
                rec.messages.push(msg);
                if (msg.type !== 'myb-busy?') return;
                nextTimerIsTheWait = true;
                if (w.answer !== 'silent') ports[0].postMessage({ busy: w.answer === 'busy' });
            },
        };
        return { client, rec };
    });
    const clients = {
        matchAll: async () => wins.map(w => w.client),
        openWindow: async (/** @type {string} */ u) => { opened.push(u); return null; },
        claim: async () => {},
    };
    const ctx = {
        self: {
            registration: { scope, navigationPreload: null, showNotification: async () => {} },
            location: { origin: ORIGIN },
            addEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => { listeners[t] = fn; },
            skipWaiting() {}, clients,
        },
        clients,
        caches: { open: async () => ({ match: async () => undefined, put: async () => {}, keys: async () => [] }), keys: async () => [], match: async () => undefined },
        fetch: async () => new Response('ok'),
        setTimeout: (/** @type {Function} */ fn, /** @type {number} */ ms) => {
            if (!nextTimerIsTheWait) return setTimeout(fn, ms || 0);
            nextTimerIsTheWait = false;
            busyWait = { fn, ms };
            return 0;
        },
        clearTimeout,
        console: { log() {}, warn() {}, error() {} },
        Request, Response, Headers, URL, AbortController, Promise, MessageChannel,
    };
    vm.createContext(ctx);
    vm.runInContext(SW_SRC, ctx, { filename: 'service-worker.js' });
    assert.equal(typeof listeners.notificationclick, 'function', 'the worker registers a notificationclick listener');
    /** @type {Promise<any>|null} */
    let waited = null;
    listeners.notificationclick({
        notification: { close() { closed++; }, data: { url: o.url } },
        waitUntil: (/** @type {Promise<any>} */ p) => { waited = p; },
    });
    if (o.windows.some(w => w.answer === 'silent')) {
        // Nobody will answer: wait until the question HAS been asked and its wait armed, then let the wait run out.
        for (let i = 0; i < 5000 && !busyWait; i++) await new Promise(r => setTimeout(r, 1));
        assert.ok(busyWait, 'the worker asked a page that never answers, and armed no wait: the tap would hang');
        /** @type {{ fn: Function }} */ (busyWait).fn();
    }
    await waited;
    // A port's message is delivered on a later turn; let any stragglers land before reading.
    await new Promise(r => setTimeout(r, 10));
    assert.equal(closed, 1, 'the notification tapped is still in the tray');
    return { opened, wins: wins.map(w => w.rec), waitMs: /** @type {{ ms: number }|null} */ (busyWait)?.ms };
}

describe('a notification tap never takes away unsaved work', () => {
    test('a BUSY page is left where it is, and asked instead', async () => {
        const { opened, wins } = await tap({ windows: [{ answer: 'busy' }], url: 'https://myb-roster.web.app/#huddle' });
        assert.deepEqual(wins[0].navigated, [], 'not navigated');
        assert.deepEqual(opened, [], 'and no second window');
        const later = wins[0].messages.find(m => m.type === 'myb-open-later');
        assert.ok(later, 'the page is sent the offer');
        assert.equal(later.url, `${SCOPE}#huddle`);
    });

    test('an idle page is navigated, as before', async () => {
        const { wins } = await tap({ windows: [{ answer: 'idle' }], url: 'https://myb-roster.web.app/paycalc.html?payday=2026-10-23' });
        assert.deepEqual(wins[0].navigated, [`${SCOPE}paycalc.html?payday=2026-10-23`]);
        // The question names where the tap goes, so a page it would not leave holds nothing (sw-register.js).
        assert.equal(wins[0].messages.find((/** @type {any} */ m) => m.type === 'myb-busy?')?.url, `${SCOPE}paycalc.html?payday=2026-10-23`);
    });

    test('a page that never answers (an older release) is still navigated after the wait', async () => {
        const { wins, waitMs } = await tap({ windows: [{ answer: 'silent' }], url: 'https://myb-roster.web.app/#huddle' });
        assert.deepEqual(wins[0].navigated, [`${SCOPE}#huddle`]);
        // The wait itself: long enough for a page to answer (a reply crosses a port, on a phone that is busy
        // drawing), short enough that a tap on an older release is not dead. The figure is the worker's to choose.
        assert.ok(typeof waitMs === 'number' && waitMs >= 250 && waitMs <= 2000, `the worker waits ${waitMs} ms for the page's answer`);
    });
});

// ── THE PUSH ITSELF (test audit, Dec 2026) ───────────────────────────────────────────────────────
// Nothing ran the worker's `push` listener: the payload had its tests (push-notices.test.mjs), the tap had the ones
// above, and the step between them — what a payload is SHOWN as — had nothing that ran it. So: the payload the
// SERVER's own builder makes, handed to the real listener, and what the worker asks the browser to show. The OS draws
// it, so a wrong picture is visible nowhere else.
const require = createRequire(REPO_ROOT_URL);
const { buildPushPayload, NOTIFICATION_FEATURES } = require('./functions/push-notices.js');

/**
 * Boot the worker and deliver one push. `data` is the event's data (`undefined`: a push with none).
 * @param {{ json: () => any }} [data] @param {string} [scope]
 * @returns {Promise<Array<{ title: string, options: any }>>} every notification the worker asked for
 */
async function push(data, scope = SCOPE) {
    /** @type {Record<string, Function>} */
    const listeners = {};
    /** @type {Array<{ title: string, options: any }>} */
    const shown = [];
    const clients = { matchAll: async () => [], openWindow: async () => null, claim: async () => {} };
    const ctx = {
        self: {
            registration: { scope, navigationPreload: null,
                showNotification: async (/** @type {string} */ title, /** @type {any} */ options) => { shown.push({ title, options }); } },
            location: { origin: ORIGIN },
            addEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => { listeners[t] = fn; },
            skipWaiting() {}, clients,
        },
        clients,
        // The warm-up this empty cache starts never settles and arms no timer (as in sw-internals.test.mjs).
        caches: { open: async () => ({ match: async () => undefined, put: async () => {}, keys: async () => [] }), keys: async () => [], match: async () => undefined },
        fetch: () => new Promise(() => {}), setTimeout: () => 0, clearTimeout() {},
        console: { log() {}, warn() {}, error() {} },
        Request, Response, Headers, URL, AbortController, Promise, MessageChannel,
    };
    vm.createContext(ctx);
    vm.runInContext(SW_SRC, ctx, { filename: 'service-worker.js' });
    assert.equal(typeof listeners.push, 'function', 'the worker registers a push listener');
    /** @type {Promise<any>|null} */
    let waited = null;
    listeners.push({ data, waitUntil: (/** @type {Promise<any>} */ p) => { waited = p; } });
    assert.ok(waited, 'the worker must hold the event open until the notification is shown');
    await waited;
    return shown;
}

describe('a push is shown as the server built it', () => {
    const BASE = 'https://myb-roster.web.app';

    test('every feature\'s payload: its own title, words and tag, the app\'s two images, and a repeat still alerts', async () => {
        for (const feature of Object.keys(NOTIFICATION_FEATURES)) {
            const payload = buildPushPayload({ feature, body: 'Words for the notice.', baseUrl: BASE,
                headline: 'A headline', url: `${BASE}/operations.html#reset-requests` });
            const shown = await push({ json: () => payload });
            assert.equal(shown.length, 1, `${feature}: one notification per push`);
            const [{ title, options }] = shown;
            assert.equal(title, payload.title, `${feature}: the title`);
            assert.equal(options.body, payload.body, `${feature}: the words`);
            assert.equal(options.tag, NOTIFICATION_FEATURES[feature].tag, `${feature}: the feature's own tag, so a repeat replaces its own kind only`);
            assert.equal(options.renotify, true, `${feature}: a replacement must still alert (notifications.md)`);
            assert.equal(options.icon, `${SCOPE}icon-v2-192.png`);
            assert.equal(options.badge, `${SCOPE}icon-v2-badge.png`, 'the monochrome badge, never the app icon');
            assert.equal(options.data.url, payload.url, `${feature}: the tap is told where the payload goes`);
        }
    });

    test('the two images are looked up under the install, never at the bare origin', async () => {
        const [{ options }] = await push({ json: () => ({ title: 'T', body: 'B', tag: 'huddle' }) }, SUB_PATH);
        assert.deepEqual([options.icon, options.badge], [`${SUB_PATH}icon-v2-192.png`, `${SUB_PATH}icon-v2-badge.png`]);
    });

    test('a push with no data, or data that cannot be read, still shows a notice — and never as a Huddle', async () => {
        for (const [what, data] of /** @type {Array<[string, any]>} */ ([['no data', undefined], ['unreadable data', { json: () => { throw new SyntaxError('not JSON'); } }]])) {
            const shown = await push(data);
            assert.equal(shown.length, 1, `${what}: a push that shows nothing is counted against the app by the browser`);
            assert.equal(shown[0].title, 'Marylebone Roster', what);
            assert.ok(shown[0].options.body, `${what}: it has words`);
            assert.ok(!Object.values(NOTIFICATION_FEATURES).some(f => f.tag === shown[0].options.tag),
                `${what}: tagged "${shown[0].options.tag}", which would replace a real notice of that kind`);
            assert.equal(shown[0].options.data.url, './', `${what}: its tap opens the app`);
        }
    });
});

// The phone's own failures (24 Dec 2026): every window here answered `focus()` and `navigate()` perfectly, so each of
// these could be deleted with every test green — and the tap then did nothing at all.
describe('a tap is never dead', () => {
    for (const [what, win] of /** @type {const} */ ([
        ['a battery-frozen Android window, whose focus() answers null', { focus: 'null' }],
        ['a stale iPhone window, whose focus() is refused', { focus: 'reject' }],
        ['a window that will not navigate', { answer: 'idle', navigate: 'reject' }],
        ['another site\'s window on the same address, never taken over', { answer: 'idle', at: 'https://garethdavidmiller.github.io/other/' }],
    ])) test(`${what} → a new window, at the page the notice named`, async () => {
        const { opened, wins } = await tap({ windows: [win], url: 'https://myb-roster.web.app/#huddle', scope: SUB_PATH });
        assert.deepEqual([opened, wins[0].navigated], [[`${SUB_PATH}#huddle`], []]);
    });
});

describe('the url is the worker\'s, not the payload\'s', () => {
    test('no open window → a new one, re-based onto this scope', async () => {
        const { opened } = await tap({ windows: [], url: 'https://elsewhere.example/paycalc.html' });
        assert.deepEqual(opened, [`${SCOPE}paycalc.html`]);
        // A push names the main address; an install below another origin's root lands on ITS page.
        const { opened: settings } = await tap({ windows: [], url: 'https://myb-roster.web.app/settings.html', scope: SUB_PATH });
        assert.deepEqual(settings, [`${SUB_PATH}settings.html`]);
    });

    test('a page not on the allowlist lands on the app root', async () => {
        const { opened } = await tap({ windows: [], url: 'https://myb-roster.web.app/experiments/x.html' });
        assert.deepEqual(opened, [SCOPE]);
    });
});
