// @lane unit
/**
 * Unit tests for notif.js — the shared Web Push state machine + subscribe/unsubscribe.
 * Run with: node --experimental-test-module-mocks scripts/run-tests.mjs test/notif.test.mjs
 *
 * notif.js imports firebase-client.js (which statically imports the Firebase SDK from the gstatic
 * CDN — unloadable in Node) and ls.js. Both are mocked. The browser Push APIs (Notification,
 * navigator.serviceWorker, PushManager, window.matchMedia) are stubbed on globalThis via a small
 * configurable environment the tests drive per-case. notif.js reads these at CALL time (not module
 * load), so the env can be reconfigured before each call.
 */
import { test, describe, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';

// ── the firebase-client mock (spies the tests inspect); ls.js is real, over memory storage ──────────────────────
let _saveCalls = 0;
/** Every endpoint handed to savePushSubscription, in order: a mock that discarded it could not see the wrong subscription saved. @type {string[]} */
const _saved = [];
let _saveThrows = false;   // structural failure — savePushSubscription throws 'push/subscription-missing-keys' (keyless sub — review B2)
let _saveThrowsTransient = false;   // transient failure — an offline/Firestore blip (a DIFFERENT, non-structural error)
let _saveHangs = false;    // the save starts and never settles — a Firestore write with no connection to acknowledge it
let _deleteCalls = 0;
let _deleteThrows = false;   // the rule refused the delete — no owner session on this device
let _deleteHangs = false;    // the delete starts and never settles — a network that stopped answering
let _lastDeletedEndpoint = null;
let _uid = null;             // the signed-in Firebase uid (currentAuthUid) — null in every older test
const { store: _ls } = installMemoryStorage();

mock.module('../firebase-client.js', {
    namedExports: {
        savePushSubscription:   async (/** @type {{ endpoint: string }} */ s) => { _saveCalls++; _saved.push(s.endpoint); if (_saveThrows) throw new Error('push/subscription-missing-keys'); if (_saveThrowsTransient) throw new Error('unavailable'); if (_saveHangs) await new Promise(() => {}); },
        currentAuthUid:         () => _uid,
        deletePushSubscription: async (/** @type {string} */ endpoint) => { _deleteCalls++; _lastDeletedEndpoint = endpoint; if (_deleteThrows) throw new Error('push/no-owner-session'); if (_deleteHangs) await new Promise(() => {}); },
    },
});

const { notifSupported, getNotifState, peekNotifState, enableNotifications, disableNotifications,
    notifOffByChoice, releaseDevicePush, onPagesMirror } = await import('../notif.js');

// ── Configurable browser environment ──────────────────────────────────────────
/**
 * @param {object} cfg
 * @param {boolean} [cfg.apis]        push APIs present (default true)
 * @param {boolean} [cfg.ios]         report an iOS user agent (default false)
 * @param {boolean} [cfg.standalone]  installed-PWA display mode (default true)
 * @param {'default'|'granted'|'denied'} [cfg.permission]
 * @param {'granted'|'denied'|'default'} [cfg.requestResult] what requestPermission resolves to
 * @param {boolean} [cfg.hasSub]      an active subscription exists (default false)
 * @param {boolean} [cfg.swFails]     serviceWorker.ready rejects
 * @param {boolean} [cfg.subscribeFails] pushManager.subscribe rejects
 * @param {string}  [cfg.endpoint]
 * @param {string}  [cfg.hostname]    where the page is served from (default the main address)
 */
function setupEnv(cfg = {}) {
    const {
        apis = true, ios = false, standalone = true, permission = 'default',
        requestResult = 'granted', hasSub = false, swFails = false, subscribeFails = false,
        endpoint = 'https://fcm.googleapis.com/push/ABC', keyless = false, hostname = 'myb-roster.web.app',
    } = cfg;

    // Real PushSubscriptions expose getKey(); a keyless one (some Android builds) returns null.
    const _getKey = /** @param {string} _n */ (_n) => (keyless ? null : new ArrayBuffer(16));
    const sub = { endpoint, getKey: _getKey, unsubscribe: async () => { sub._unsubscribed = true; return true; }, _unsubscribed: false };
    const newSub = { endpoint: endpoint + '-new', unsubscribe: async () => { newSub._unsubscribed = true; return true; }, _unsubscribed: false };
    const pushManager = {
        getSubscription: async () => (hasSub ? sub : null),
        subscribe: async () => { if (subscribeFails) throw new Error('subscribe failed'); return newSub; },
    };
    const registration = { pushManager };

    // `ready` is a lazy getter so the rejecting promise (swFails) is created only when swReady()
    // actually consumes it (inside the Promise.race) — avoids an eager unhandled rejection.
    const serviceWorker = { get ready() { return swFails ? Promise.reject(new Error('SW not ready')) : Promise.resolve(registration); } };

    const nav = {
        userAgent: ios ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)' : 'Mozilla/5.0 (Linux; Android 13)',
        platform: ios ? 'iPhone' : 'Linux armv8l',
        maxTouchPoints: ios ? 5 : 0,
        standalone: ios && standalone ? true : undefined,
    };
    if (apis) /** @type {any} */ (nav).serviceWorker = serviceWorker;   // omit → notifSupported() trips

    const Notification = apis ? { permission, requestPermission: async () => requestResult } : undefined;
    const PushManager  = apis ? function PushManager() {} : undefined;

    // notifSupported() checks `'Notification' in window`, `'serviceWorker' in navigator`,
    // `'PushManager' in window` — so the APIs must live on BOTH window and the globals.
    const win = {
        matchMedia: (/** @type {string} */ q) => ({ matches: q.includes('standalone') ? standalone : false }),
        navigator: nav,
        location: { hostname },
    };
    if (apis) { /** @type {any} */ (win).Notification = Notification; /** @type {any} */ (win).PushManager = PushManager; }

    globalThis.window = /** @type {any} */ (win);
    // navigator is a read-only Node global — must be redefined, not assigned.
    Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true, writable: true });
    if (apis) { globalThis.Notification = /** @type {any} */ (Notification); globalThis.PushManager = /** @type {any} */ (PushManager); }
    else { delete (/** @type {any} */ (globalThis)).Notification; delete (/** @type {any} */ (globalThis)).PushManager; }
    return { sub, newSub, registration };
}

beforeEach(() => {
    _saveCalls = 0; _saved.length = 0; _saveThrows = false; _saveThrowsTransient = false; _saveHangs = false; _deleteCalls = 0; _deleteThrows = false; _deleteHangs = false; _lastDeletedEndpoint = null; _ls.clear();
});

// notifSupported reads `'Notification' in window` / `'serviceWorker' in navigator` / `'PushManager' in window`.
// Our win/nav carry those; strip for the unsupported case.

describe('notifSupported', () => {
    test('supported when all push APIs present (non-iOS)', () => {
        setupEnv({ apis: true, ios: false });
        assert.equal(notifSupported(), true);
    });
    test('unsupported when the push APIs are missing', () => {
        setupEnv({ apis: false });
        assert.equal(notifSupported(), false);
    });
    test('iOS in a browser tab (not standalone) is unsupported', () => {
        setupEnv({ ios: true, standalone: false });
        assert.equal(notifSupported(), false);
    });
    test('iOS installed as a PWA is supported', () => {
        setupEnv({ ios: true, standalone: true });
        assert.equal(notifSupported(), true);
    });
});

describe('onPagesMirror', () => {
    test('the Pages mirror is the github.io host, and nothing else', () => {
        setupEnv({ hostname: 'garethdavidmiller.github.io' });
        assert.equal(onPagesMirror(), true);
        for (const host of ['myb-roster.web.app', 'myb-roster.firebaseapp.com', 'localhost', 'github.io.example.com']) {
            setupEnv({ hostname: host });
            assert.equal(onPagesMirror(), false, host);
        }
    });
});

describe('getNotifState', () => {
    test('unsupported device → "unsupported"', async () => {
        setupEnv({ apis: false });
        assert.equal(await getNotifState(), 'unsupported');
    });
    test('permission denied → "denied"', async () => {
        setupEnv({ permission: 'denied' });
        assert.equal(await getNotifState(), 'denied');
    });
    test('permission default (not yet asked) → "off-default"', async () => {
        setupEnv({ permission: 'default' });
        assert.equal(await getNotifState(), 'off-default');
    });
    test('granted with a current-fingerprint subscription → "on", throttled re-save writes once', async () => {
        setupEnv({ permission: 'granted', hasSub: true });
        _ls.set('myb_vapid_ver', 'BDycpNlvciF7'); // current fingerprint (first 12 chars of the VAPID key)
        assert.equal(await getNotifState(), 'on');
        assert.deepEqual(_saved, ['https://fcm.googleapis.com/push/ABC'], 'first check re-saves the LIVE subscription (no prior throttle stamp)');
        // Second check within the 24h window must NOT re-save.
        assert.equal(await getNotifState(), 'on');
        assert.equal(_saveCalls, 1, 'throttled — no second re-save within ~24h');
        // …and past the window it is saved again: the re-save is what heals a record the server deleted.
        _ls.set('myb_push_resave_at', String(Date.now() - 25 * 3600 * 1000));
        assert.equal(await getNotifState(), 'on');
        assert.equal(_saveCalls, 2, 'a day on, the keep-alive re-save never ran again');
    });
    // The rule the comment in notif.js argues at length, and no test held (test audit, 22 Dec 2026): a fingerprint
    // that cannot be READ is not a changed key. Rotating on it unsubscribed and re-subscribed a working device on
    // every load, and one failed re-subscribe in that churn lapsed it.
    test('a live subscription with NO stored fingerprint is kept as it is — never rotated — and the fingerprint is recorded', async () => {
        const { sub } = setupEnv({ permission: 'granted', hasSub: true });
        assert.equal(_ls.has('myb_vapid_ver'), false, 'premise: nothing stored');
        assert.equal(await getNotifState(), 'on');
        assert.equal(sub._unsubscribed, false, 'a working subscription was dropped because its fingerprint could not be read');
        assert.deepEqual(_saved, [sub.endpoint], 'the LIVE subscription is the one re-saved, not a new one');
        assert.equal(_ls.get('myb_vapid_ver'), 'BDycpNlvciF7', 'and the device now remembers it has subscribed');
    });
    test('a subscription the push service ROTATED is re-saved at once, inside the throttle window (v24.61, iOS audit B4)', async () => {
        setupEnv({ permission: 'granted', hasSub: true, endpoint: 'https://web.push.apple.com/renewed' });
        _ls.set('myb_vapid_ver', 'BDycpNlvciF7');
        _ls.set('myb_push_resave_at', String(Date.now()));                  // saved ten minutes ago…
        _ls.set('myb_push_saved_endpoint', 'https://web.push.apple.com/old'); // …but for a different endpoint
        assert.equal(await getNotifState(), 'on');
        assert.equal(_saveCalls, 1, 'the server record named a dead endpoint — the throttle must not hold the fix');
        assert.equal(_ls.get('myb_push_saved_endpoint'), 'https://web.push.apple.com/renewed', 'and the new endpoint is remembered');
        assert.equal(await getNotifState(), 'on');
        assert.equal(_saveCalls, 1, 'same endpoint, inside the window: throttled again');
    });
    test('a device that CHANGED HANDS re-saves at once, inside the throttle window (Oct 2026)', async () => {
        // The previous member's session expired rather than signing out, so the record is still theirs.
        const { sub } = setupEnv({ permission: 'granted', hasSub: true });
        _ls.set('myb_vapid_ver', 'BDycpNlvciF7');
        _ls.set('myb_push_resave_at', String(Date.now()));
        _ls.set('myb_push_saved_endpoint', sub.endpoint);
        _ls.set('myb_push_saved_owner', 'uid_previous');
        // Nobody signed in is not a new owner: there is no account to save the record under.
        assert.equal(await getNotifState(), 'on');
        assert.equal(_saveCalls, 0, 'a signed-out load re-saved the last member\'s record');
        _uid = 'uid_next';
        try {
            assert.equal(await getNotifState(), 'on');
            assert.equal(_saveCalls, 1, 'a new account on this device must own the record now, not in a day');
            assert.equal(_ls.get('myb_push_saved_owner'), 'uid_next');
            assert.equal(await getNotifState(), 'on');
            assert.equal(_saveCalls, 1, 'same account, inside the window: throttled again');
        } finally { _uid = null; }
    });
    test('VAPID rotation: stale fingerprint unsubscribes the old sub and re-subscribes', async () => {
        const { sub, registration } = setupEnv({ permission: 'granted', hasSub: true });
        _ls.set('myb_vapid_ver', 'STALE_FINGER'); // != current → rotation path
        // The ORDER is the rule (test audit, 22 Dec 2026: only the two outcomes were read, so the two steps could
        // swap). A browser refuses a subscribe under a new key while the old key's subscription still exists.
        /** @type {string[]} */ const order = [];
        const { unsubscribe } = sub, { subscribe } = registration.pushManager;
        sub.unsubscribe = async () => { order.push('old unsubscribed'); return unsubscribe(); };
        registration.pushManager.subscribe = async () => { order.push('new subscribed'); return subscribe(); };
        const state = await getNotifState();
        assert.deepEqual(order, ['old unsubscribed', 'new subscribed']);
        assert.equal(sub._unsubscribed, true, 'old subscription unsubscribed FIRST (avoids InvalidStateError)');
        assert.deepEqual(_saved, ['https://fcm.googleapis.com/push/ABC-new'], 're-subscribe persisted the NEW subscription, never the old one');
        assert.equal(state, 'on');
        assert.equal(_ls.get('myb_vapid_ver'), 'BDycpNlvciF7', 'fingerprint updated so rotation does not retry every check');
    });
    // A service worker that will not answer says nothing about a loss: a device that never had notifications was told
    // they "have stopped" (27 Dec 2026).
    for (const [had, says] of /** @type {const} */ ([['a device that had them', 'off-lapsed'], ['one that never did', 'off-default']])) {
        test(`serviceWorker never ready → never stuck: ${had} reads "${says}", from both reads`, async () => {
            setupEnv({ permission: 'granted', swFails: true });
            if (says === 'off-lapsed') _ls.set('myb_vapid_ver', 'BDycpNlvciF7');
            assert.equal(await getNotifState(), says);
            assert.equal(await peekNotifState(), says);
        });
    }
    // The case above REJECTS at once. The one the bound exists for is a registration that never answers at all
    // (private browsing on some Android builds): without the eight-second limit every state read waits for ever.
    test('a service worker that never answers is given up on after eight seconds — the read does not wait for ever', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        const flush = () => new Promise(r => setImmediate(r));
        setupEnv({ permission: 'granted', hasSub: true });
        _ls.set('myb_vapid_ver', 'BDycpNlvciF7');
        Object.defineProperty(/** @type {any} */ (globalThis.navigator).serviceWorker, 'ready', { get: () => new Promise(() => {}) });
        /** @type {string[]} */ const results = [];
        void getNotifState().then(r => results.push(`state:${r}`));
        void peekNotifState().then(r => results.push(`peek:${r}`));
        await flush();
        t.mock.timers.tick(7_999);
        await flush();
        assert.deepEqual(results, [], 'guard: still waiting inside the limit');
        t.mock.timers.tick(1);
        await flush();
        assert.deepEqual(results.sort(), ['peek:off-lapsed', 'state:off-lapsed']);
    });
    test('a TRANSIENT re-save failure keeps a LIVE subscription "on" (not mislabelled off-lapsed)', async () => {
        // Whole-codebase review, nav/notif finding #1: the throttled best-effort self-heal save must
        // NOT bubble to the outer catch (which returns 'off-lapsed'). A live subscription whose ~daily
        // re-save hits an offline blip must stay 'on', and the throttle stamp must be withheld so it retries.
        setupEnv({ permission: 'granted', hasSub: true });
        _ls.set('myb_vapid_ver', 'BDycpNlvciF7'); // current fingerprint → throttled self-heal path
        _saveThrowsTransient = true;               // the re-save rejects with a transient Firestore/offline error
        assert.equal(await getNotifState(), 'on', 'a live sub must stay on when only the best-effort re-save failed');
        assert.equal(_saveCalls, 1, 'the re-save was attempted');
        assert.equal(_ls.has('myb_push_resave_at'), false, 'the throttle stamp is withheld on failure so it retries next load');
    });
    // The daily re-save is a Firestore write too, so with no connection it never settled and the
    // Calendar's renewal — and anything else awaiting the state — waited for ever (17 Nov 2026). It
    // is given up at the same limit as turning notifications on, and counts as a transient failure:
    // the subscription is live, so the state stays "on" and the next load tries the save again.
    test('a re-save that never settles is given up at the time limit, and the live subscription stays "on"', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        const flush = () => new Promise(r => setImmediate(r));
        const { sub } = setupEnv({ permission: 'granted', hasSub: true });
        _ls.set('myb_vapid_ver', 'BDycpNlvciF7'); // current fingerprint → the throttled re-save path
        _saveHangs = true;
        /** @type {string|null} */ let result = null;
        void getNotifState().then(r => { result = r; });
        await flush();
        assert.equal(_saveCalls, 1, 'guard: the re-save was started');
        assert.equal(result, null, 'guard: still waiting inside the limit');
        t.mock.timers.tick(14_999);
        await flush();
        assert.equal(result, null, 'guard: not given up before the limit');
        t.mock.timers.tick(1);
        await flush();
        assert.equal(result, 'on', 'the state check waited past its limit on a save nobody will answer');
        assert.equal(sub._unsubscribed, false, 'a live subscription is never rolled back for a slow save');
        assert.equal(_ls.has('myb_push_resave_at'), false, 'the throttle stamp is withheld, so the next load tries again');
    });
    test('a STRUCTURAL keyless failure on the self-heal path rolls the sub back and reports "off-lapsed"', async () => {
        // The self-heal guard must swallow ONLY transient errors. A keyless subscription
        // (savePushSubscription throws push/subscription-missing-keys) genuinely cannot receive pushes,
        // so it must surface as off-lapsed — AND be unsubscribed (v17.21) so it doesn't re-trigger the
        // save→throw cycle every load / leave the bell showing 'on' via peekNotifState.
        const { sub } = setupEnv({ permission: 'granted', hasSub: true });
        _ls.set('myb_vapid_ver', 'BDycpNlvciF7'); // current fingerprint → throttled self-heal path
        _saveThrows = true;                        // structural: 'push/subscription-missing-keys'
        assert.equal(await getNotifState(), 'off-lapsed', 'a keyless (structural) failure must not be masked as on');
        assert.equal(sub._unsubscribed, true, 'the dead keyless subscription must be rolled back');
    });
});

describe('peekNotifState (no side effects)', () => {
    test('granted + subscription → "on" but performs NO Firestore write (even with stale fingerprint)', async () => {
        setupEnv({ permission: 'granted', hasSub: true });
        _ls.set('myb_vapid_ver', 'STALE_FINGER');
        assert.equal(await peekNotifState(), 'on');
        assert.equal(_saveCalls, 0, 'peek never writes');
        assert.equal(_ls.get('myb_vapid_ver'), 'STALE_FINGER', 'peek never runs the rotation migration');
    });
    // Granted with no subscription is "a device that never subscribed reads as off, not lapsed", below.
    test('denied → "denied"; default → "off-default"', async () => {
        setupEnv({ permission: 'denied' });
        assert.equal(await peekNotifState(), 'denied');
        setupEnv({ permission: 'default' });
        assert.equal(await peekNotifState(), 'off-default');
    });
    test('granted + KEYLESS subscription → "off-lapsed" (not "on") — matches getNotifState, no side effect', async () => {
        setupEnv({ permission: 'granted', hasSub: true, keyless: true });
        assert.equal(await peekNotifState(), 'off-lapsed');
        assert.equal(_saveCalls, 0, 'peek still never writes');
    });
});

describe('enableNotifications', () => {
    test('already granted → subscribes → "on"', async () => {
        const { registration } = setupEnv({ permission: 'granted' });
        // What the browser is ASKED for (test audit, 22 Dec 2026): the fake took no arguments, so the key could
        // be dropped or mis-decoded unseen. A visible-only subscription under the app's own key, as 65 raw bytes.
        /** @type {any[]} */ const asked = [];
        const { subscribe } = registration.pushManager;
        registration.pushManager.subscribe = async (/** @type {any} */ options) => { asked.push(options); return subscribe(); };
        assert.equal(await enableNotifications(), 'on');
        assert.equal(asked.length, 1);
        assert.equal(asked[0].userVisibleOnly, true);
        assert.ok(asked[0].applicationServerKey instanceof Uint8Array, 'the key goes over as bytes');
        assert.equal(asked[0].applicationServerKey.length, 65, 'an uncompressed P-256 point');
        assert.equal(Buffer.from(asked[0].applicationServerKey).toString('base64url').slice(0, 12), 'BDycpNlvciF7', 'the app\'s own key, whole');
        assert.deepEqual(_saved, ['https://fcm.googleapis.com/push/ABC-new'], 'the subscription just made is the one saved');
        assert.equal(_ls.get('myb_notif_prompt_done'), '1');
    });
    test('turning on saves the record once: the next check has nothing to save again', async () => {
        const { registration, newSub } = setupEnv({ permission: 'granted' });
        assert.equal(await enableNotifications(), 'on');
        registration.pushManager.getSubscription = async () => /** @type {any} */ (newSub);   // the browser now holds it
        assert.equal(await getNotifState(), 'on');
        assert.equal(_saveCalls, 1);
    });
    test('user grants the prompt → "on"', async () => {
        setupEnv({ permission: 'default', requestResult: 'granted' });
        assert.equal(await enableNotifications(), 'on');
        assert.equal(_saveCalls, 1);
    });
    test('user blocks the prompt → "denied" and marks the prompt dismissed', async () => {
        setupEnv({ permission: 'default', requestResult: 'denied' });
        assert.equal(await enableNotifications(), 'denied');
        assert.equal(_saveCalls, 0);
        assert.equal(_ls.get('myb_notif_prompt_done'), '1');
    });
    test('a prompt closed without an answer is OFF, not blocked — and is not asked again by the strip', async () => {
        // "denied" tells the member to go and unblock the site in the browser's settings; a prompt they only closed is not that.
        setupEnv({ permission: 'default', requestResult: 'default' });
        assert.equal(await enableNotifications(), 'off-default');
        assert.equal(_saveCalls, 0);
        assert.equal(_ls.get('myb_notif_prompt_done'), '1');
    });
    test('subscribe failure after grant → "off-lapsed" (not a throw)', async () => {
        setupEnv({ permission: 'granted', subscribeFails: true });
        assert.equal(await enableNotifications(), 'off-lapsed');
    });
    // The browser asks its own push service for the subscription, which can go unanswered: the button sat on "Turning
    // on…" for as long as the page was open (27 Dec 2026).
    test('a subscribe the push service never answers is given up on at the time limit', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        const flush = async () => { for (let i = 0; i < 4; i++) await new Promise(r => setImmediate(r)); };
        const { registration } = setupEnv({ permission: 'granted' });
        registration.pushManager.subscribe = () => new Promise(() => {});
        /** @type {string|null} */ let answer = null;
        void enableNotifications().then(r => { answer = r; });
        await flush();
        t.mock.timers.tick(14_999);
        await flush();
        assert.equal(answer, null, 'premise: still waiting inside the limit');
        t.mock.timers.tick(1);
        await flush();
        assert.equal(answer, 'off-lapsed');
        assert.equal(_saveCalls, 0, 'nothing was made, so nothing is recorded');
    });
    test('save failure (keyless sub) rolls back the browser subscription → "off-lapsed", not phantom "on" (B2)', async () => {
        const { newSub } = setupEnv({ permission: 'granted' });
        _saveThrows = true;   // savePushSubscription rejects (missing p256dh/auth keys)
        assert.equal(await enableNotifications(), 'off-lapsed');
        assert.equal(newSub._unsubscribed, true, 'the browser subscription must be rolled back so the bell is not stuck "on"');
        assert.equal(_ls.has('myb_vapid_ver'), false, 'the VAPID fingerprint must NOT be recorded when the save failed');
    });
    test('unsupported → "unsupported"', async () => {
        setupEnv({ apis: false });
        assert.equal(await enableNotifications(), 'unsupported');
    });
    // ── NEVER TURNED ON AT THE PAGES MIRROR (owner, 26 Nov 2026) ─────────────────────────────────────────────
    // A subscription made there belongs to an address that will close, and one also made at the main address
    // doubles every broadcast. Refused at the source, so no caller (the drawer's bell was one) reopens it:
    // nothing asked, nothing subscribed, nothing saved, nothing flagged — and 'off-default', off and unchanged.
    test('on the Pages mirror: never asks, never subscribes, answers "off-default"', async () => {
        for (const permission of /** @type {const} */ (['default', 'granted'])) {
            setupEnv({ permission, hostname: 'garethdavidmiller.github.io' });
            let asked = 0, subscribed = 0, waited = 0;
            /** @type {any} */ (globalThis.Notification).requestPermission = async () => { asked++; return 'granted'; };
            const reg = await /** @type {any} */ (navigator).serviceWorker.ready;
            reg.pushManager.subscribe = async () => { subscribed++; return { endpoint: 'x', unsubscribe: async () => true }; };
            assert.equal(await enableNotifications({ beforeSubscribe: async () => { waited++; } }), 'off-default', permission);
            assert.deepEqual([asked, subscribed, waited, _saveCalls], [0, 0, 0, 0], `${permission}: nothing asked, subscribed or saved`);
            assert.equal(_ls.has('myb_notif_prompt_done'), false, `${permission}: nothing was asked, so nothing is flagged`);
        }
    });
    test('on the Pages mirror a device subscribed there can still turn them off', async () => {
        const { sub } = setupEnv({ permission: 'granted', hasSub: true, hostname: 'garethdavidmiller.github.io' });
        assert.equal(await disableNotifications(), 'off-default');
        assert.equal(sub._unsubscribed, true);
        assert.equal(_deleteCalls, 1, 'and its record is removed');
    });
    // ── THE ASK IS INSIDE THE TAP, THE SAVE AFTER THE CALLER'S WAIT (v26.60 review, D-M1) ───────────
    // iPhone Safari honours requestPermission() only while the tap's activation lasts, so it must be
    // made before anything is awaited; Settings' wait for its session belongs before the SAVE alone.
    test('the permission request is made before anything is awaited; beforeSubscribe runs before the save', async () => {
        setupEnv({ permission: 'default' });
        const flush = () => new Promise(r => setImmediate(r));
        let asked = 0;
        /** @type {any} */ (globalThis.Notification).requestPermission = async () => { asked++; return 'granted'; };
        /** @type {() => void} */ let release = () => {};
        const gate = new Promise(r => { release = () => r(undefined); });
        let waited = 0;
        const run = enableNotifications({ beforeSubscribe: () => { waited++; return gate; } });
        assert.equal(asked, 1, 'asked synchronously, while the tap still counts');
        await flush();
        assert.equal(waited, 1, 'the caller\'s wait runs once permission is granted');
        assert.equal(_saveCalls, 0, 'nothing is saved before the caller\'s wait is over');
        release();
        assert.equal(await run, 'on');
        assert.equal(_saveCalls, 1);
    });
    test('a second tap while the browser is still asking waits on the first: one question, one save', async () => {
        const { newSub } = setupEnv({ permission: 'default' });
        let asked = 0; /** @type {(v: any) => void} */ let answer = () => {};
        /** @type {any} */ (globalThis.Notification).requestPermission = () => { asked++; return new Promise(r => { answer = r; }); };
        const bell = enableNotifications(), card = enableNotifications({ beforeSubscribe: async () => {} });
        assert.equal(asked, 1, 'the second tap asked the browser again');
        answer('granted');
        assert.deepEqual(await Promise.all([bell, card]), ['on', 'on']);
        assert.deepEqual(_saved, [newSub.endpoint]);
        const later = enableNotifications();
        assert.equal(asked, 2, 'once it is answered, the next tap asks afresh');
        answer('default');
        assert.equal(await later, 'off-default');
    });
    test('each tap is told once when the question is still unanswered after fifteen seconds — never once it is answered', async (t) => {
        setupEnv({ permission: 'default' });
        t.mock.timers.enable({ apis: ['setTimeout'] });
        /** @type {(v: any) => void} */ let answer = () => {}; let told = 0;
        const N = /** @type {any} */ (globalThis.Notification); N.requestPermission = () => new Promise(r => { answer = r; });
        const first = enableNotifications({ stillAsking: () => { told++; } });
        t.mock.timers.tick(14_999); assert.equal(told, 0);
        t.mock.timers.tick(1); assert.equal(told, 1);
        const second = enableNotifications({ stillAsking: () => { told += 10; } });
        t.mock.timers.tick(15_000); assert.equal(told, 11);
        const third = enableNotifications({ stillAsking: () => { told += 100; } });
        N.permission = 'granted';   // answered: what is slow now is the subscribe, which has its own limits
        t.mock.timers.tick(15_000); assert.equal(told, 11);
        answer('granted');
        assert.deepEqual(await Promise.all([first, second, third]), ['on', 'on', 'on']);
    });
    test('a refused prompt never reaches beforeSubscribe; a rejecting one does not stop the subscribe', async () => {
        setupEnv({ permission: 'default', requestResult: 'denied' });
        let waited = 0;
        assert.equal(await enableNotifications({ beforeSubscribe: async () => { waited++; } }), 'denied');
        assert.equal(waited, 0);
        setupEnv({ permission: 'granted' });
        assert.equal(await enableNotifications({ beforeSubscribe: () => Promise.reject(new Error('no session')) }), 'on');
        assert.equal(_saveCalls, 1);
    });
    // ── A SAVE THE SERVER NEVER ANSWERS (whole-app check, 17 Nov 2026) ──────────────────────────────
    // A Firestore write settles only when the server acknowledges it, so with no connection turning
    // notifications on waited for ever: the Settings card sat on "Enabling…". It is given up at the time
    // limit and rolled back like any failed save, so "off-lapsed" is the device's true state. Mock timers:
    // the limit is ticked by hand, and a regression fails here rather than hanging the suite.
    test('a save that never settles is given up at the time limit and rolled back → "off-lapsed"', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        const flush = () => new Promise(r => setImmediate(r));
        const { newSub } = setupEnv({ permission: 'granted' });
        _saveHangs = true;
        /** @type {string|null} */ let result = null;
        void enableNotifications().then(r => { result = r; });
        await flush();
        assert.equal(_saveCalls, 1, 'guard: the save was started');
        assert.equal(result, null, 'guard: still waiting inside the limit');
        t.mock.timers.tick(14_999);
        await flush();
        assert.equal(result, null, 'guard: not given up before the limit');
        t.mock.timers.tick(1);
        await flush();
        assert.equal(result, 'off-lapsed', 'turning on waited past its limit on a save nobody will answer');
        assert.equal(newSub._unsubscribed, true, 'the browser subscription is rolled back, so "off-lapsed" is true');
        assert.equal(_ls.has('myb_vapid_ver'), false, 'nothing is recorded as on');
    });
});

describe('disableNotifications', () => {
    test('unsubscribes the active sub AND removes the server record', async () => {
        const { sub } = setupEnv({ permission: 'granted', hasSub: true });
        const state = await disableNotifications();
        assert.equal(sub._unsubscribed, true);
        assert.equal(_deleteCalls, 1);
        assert.equal(_lastDeletedEndpoint, sub.endpoint);
        assert.equal(state, 'off-default', 'a deliberate off is OFF, not "stopped"');
    });
    test('no active sub → still resolves (off), no delete call', async () => {
        setupEnv({ permission: 'granted', hasSub: false });
        assert.equal(await disableNotifications(), 'off-default');
        assert.equal(_deleteCalls, 0);
    });
    test('permission denied is reported as "denied"', async () => {
        setupEnv({ permission: 'denied', hasSub: false });
        assert.equal(await disableNotifications(), 'denied');
    });
    test('a turn-off the browser refuses is still ON: never "off", and no choice kept that would hide a later lapse', async () => {
        const { sub } = setupEnv({ permission: 'granted', hasSub: true });
        sub.unsubscribe = async () => { throw new Error('refused'); };
        assert.equal(await disableNotifications(), 'on', 'the member was told they were off, and went on getting them');
        assert.equal(notifOffByChoice(), false);
        assert.equal(await peekNotifState(), 'on', 'and that is what the device says');
    });
    test('unsupported → "unsupported"', async () => {
        setupEnv({ apis: false });
        assert.equal(await disableNotifications(), 'unsupported');
    });
});

// ── A DELIBERATE OFF IS NOT A LAPSE (Sep 2026 review) ──────────────────────────────────────────────
// Granted + no subscription is what BOTH a lapse and a deliberate Disable look like to the browser, so
// the Settings card told a member who had just switched notifications off that they "have stopped",
// and listed turning them back on as a to-do. The choice is recorded on the device.
describe('a deliberate Disable is remembered as a choice', () => {
    test('after Disable, both state reads say OFF, not lapsed, and the choice is readable', async () => {
        setupEnv({ permission: 'granted', hasSub: true });
        _ls.set('myb_vapid_ver', 'BDycpNlvciF7');   // it HAD been on: without this both reads say "off" whatever was chosen
        await disableNotifications();
        setupEnv({ permission: 'granted', hasSub: false });
        assert.equal(await peekNotifState(), 'off-default');
        assert.equal(await getNotifState(), 'off-default');
        assert.equal(notifOffByChoice(), true);
    });
    test('turning them back on clears the choice, so a LATER lapse is reported as one', async () => {
        setupEnv({ permission: 'granted', hasSub: true });
        await disableNotifications();
        setupEnv({ permission: 'granted', hasSub: false });
        assert.equal(await enableNotifications(), 'on');
        assert.equal(notifOffByChoice(), false);
        assert.equal(_ls.get('myb_vapid_ver'), 'BDycpNlvciF7', 'a turn-on is what the device remembers, so a later loss reads as one');
        setupEnv({ permission: 'granted', hasSub: false });
        assert.equal(await peekNotifState(), 'off-lapsed');
    });
    test('a device that never chose is not reported as having chosen', () => {
        assert.equal(notifOffByChoice(), false);
    });
});

// ── A DEVICE THAT NEVER SUBSCRIBED HERE HAS LOST NOTHING (owner, 26 Nov 2026) ─────────────────────
// Granted + no subscription is also what a device looks like that was granted permission and never
// subscribed (a turn-on that failed before its first save), and the card told that member their
// notifications "have stopped". The VAPID fingerprint, written only once a subscription exists, is
// the device's memory of having had one: absent → plain off; present → a lapse.
describe('a device that never subscribed reads as off, not lapsed', () => {
    test('granted, no subscription, no fingerprint → "off-default" from both reads', async () => {
        setupEnv({ permission: 'granted', hasSub: false });
        assert.equal(_ls.has('myb_vapid_ver'), false, 'premise: nothing was ever subscribed here');
        assert.equal(await peekNotifState(), 'off-default');
        assert.equal(await getNotifState(), 'off-default');
    });
    test('granted, no subscription, a fingerprint left by an earlier subscribe → "off-lapsed" from both reads', async () => {
        setupEnv({ permission: 'granted', hasSub: false });
        _ls.set('myb_vapid_ver', 'BDycpNlvciF7');
        assert.equal(await peekNotifState(), 'off-lapsed');
        assert.equal(await getNotifState(), 'off-lapsed');
    });
    test('any fingerprint counts, even an old key\'s — it still says a subscription existed', async () => {
        setupEnv({ permission: 'granted', hasSub: false });
        _ls.set('myb_vapid_ver', 'STALE_FINGER');
        assert.equal(await peekNotifState(), 'off-lapsed');
    });
    test('a turn-on whose save fails leaves no fingerprint, so the device still reads as never subscribed', async () => {
        setupEnv({ permission: 'granted', subscribeFails: true });
        assert.equal(await enableNotifications(), 'off-lapsed', 'the attempt itself reports its failure');
        setupEnv({ permission: 'granted', hasSub: false });
        assert.equal(await peekNotifState(), 'off-default', 'but the device lost nothing it ever had');
    });
    test('nothing in notif.js clears the fingerprint — sign-out\'s release keeps it', async () => {
        setupEnv({ permission: 'granted', hasSub: true });
        _ls.set('myb_vapid_ver', 'BDycpNlvciF7');
        await releaseDevicePush();
        await disableNotifications();
        assert.equal(_ls.get('myb_vapid_ver'), 'BDycpNlvciF7');
    });
});

// ── SIGN-OUT RELEASES THIS DEVICE'S SUBSCRIPTION RECORD (Sep 2026 review) ─────────────────────────
// The record carries `owner` = the signed-in uid, and targeted pushes (a reset request naming a
// locked-out colleague, a "your password was reset") go to every device that uid owns. On a shared
// device that owner outlived sign-out, so the next person to pick it up got them.
describe('releaseDevicePush', () => {
    test('deletes this device\'s server record, keeps the browser subscription, and re-arms the re-save', async () => {
        const { sub } = setupEnv({ permission: 'granted', hasSub: true });
        for (const key of ['resave_at', 'saved_endpoint', 'saved_owner']) _ls.set(`myb_push_${key}`, String(Date.now()));
        await releaseDevicePush();
        assert.equal(_deleteCalls, 1);
        assert.equal(_lastDeletedEndpoint, sub.endpoint);
        assert.equal(sub._unsubscribed, false, 'the device keeps its setting — the next identity re-saves it as its own');
        assert.deepEqual([..._ls.keys()].filter(k => /^myb_push_(resave|saved)/.test(k)), [], 'so the next load re-saves under whoever is signed in then, and nothing here names who left');
    });
    test('a delete the rules REFUSE drops the browser subscription instead (48-hour review)', async () => {
        // The Calendar's member card: a local session that outlived its Firebase identity. Only the
        // record's owner may delete it, so the delete fails — and without this the departed member's
        // personal notices kept arriving on a shared PC. A dropped subscription 410s on the next send
        // and the server deletes the record itself.
        const { sub } = setupEnv({ permission: 'granted', hasSub: true });
        _deleteThrows = true;
        await releaseDevicePush();
        assert.equal(_deleteCalls, 1, 'the owner delete is still tried first');
        assert.equal(sub._unsubscribed, true, 'a record nobody here can delete must not stay reachable');
    });
    test('a delete that never settles is abandoned at the time box AND the browser subscription is dropped (Oct 2026 review)', async () => {
        // The privacy race: the time box expired with the subscription in hand and the record not
        // confirmed gone, and sign-out walked away from both — the departing member's targeted
        // notices kept arriving on a device they had left. Unconfirmed is treated as refused.
        const { sub } = setupEnv({ permission: 'granted', hasSub: true });
        _deleteHangs = true;
        const t0 = Date.now();
        await releaseDevicePush(50);
        assert.ok(Date.now() - t0 < 1000, 'sign-out waited on a delete that will never answer');
        assert.equal(_deleteCalls, 1, 'the owner delete was started');
        assert.equal(sub._unsubscribed, true, 'an unconfirmed delete must not leave the record reachable');
    });
    test('a subscription the browser names only after the time box is still dropped before sign-out goes on (follow-up, 19 Dec 2026)', async () => {
        // A slow service worker (a phone waking it, an update installing): the time box expired before
        // `getSubscription` answered, so there was nothing in hand to drop and sign-out walked on — leaving the
        // record owned by the person leaving AND the browser subscribed, once the page had navigated away.
        const { sub } = setupEnv({ permission: 'granted', hasSub: true });
        const registration = await /** @type {any} */ (globalThis.navigator).serviceWorker.ready;
        Object.defineProperty(/** @type {any} */ (globalThis.navigator).serviceWorker, 'ready',
            { get: () => new Promise(r => setTimeout(() => r(registration), 100)) });
        _deleteHangs = true;
        await releaseDevicePush(50);
        assert.equal(sub._unsubscribed, true, 'the subscription named after the time box was left reachable');
    });
    test('permission never granted → there is nothing to release, and no service worker is waited on', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        setupEnv({ permission: 'default', hasSub: true });
        Object.defineProperty(/** @type {any} */ (globalThis.navigator).serviceWorker, 'ready', { get: () => new Promise(() => {}) });
        let settled = false;
        void releaseDevicePush(50).then(() => { settled = true; });
        for (let i = 0; i < 6; i++) await Promise.resolve();
        assert.equal(settled, true, 'sign-out waited out its time box on a device that never had notifications');
        assert.equal(_deleteCalls, 0);
    });
    test('no subscription → nothing to delete, and it still resolves', async () => {
        setupEnv({ permission: 'granted', hasSub: false });
        await releaseDevicePush();
        assert.equal(_deleteCalls, 0);
    });
    test('it never holds sign-out hostage — a hung service worker is abandoned at the time box and its short grace', async (t) => {
        // On mock timers, with the time box ticked by hand (test audit, 7 Nov 2026). The hung worker
        // leaves `swReady`'s own 8s bound waiting — correctly, since it is still the worker's answer
        // being awaited — and on the real clock that held this file open for eight seconds after its
        // last test. It is also a sharper check: an unbounded wait used to hang the suite rather than
        // fail it.
        t.mock.timers.enable({ apis: ['setTimeout'] });
        setupEnv({ permission: 'granted', hasSub: true });
        Object.defineProperty(/** @type {any} */ (globalThis.navigator).serviceWorker, 'ready', { get: () => new Promise(() => {}) });
        let settled = false;
        const p = releaseDevicePush(50).then(() => { settled = true; });
        for (let i = 0; i < 6; i++) await Promise.resolve();
        assert.equal(settled, false, 'guard: still inside the time box');
        t.mock.timers.tick(50);
        for (let i = 0; i < 6; i++) await Promise.resolve();
        // Past the time box, the lookup alone is given a further second (notif.js → SUB_LOOKUP_GRACE_MS): bounded too.
        assert.equal(settled, false, 'guard: inside the lookup\'s grace');
        t.mock.timers.tick(1000);
        for (let i = 0; i < 6; i++) await Promise.resolve();
        assert.equal(settled, true, 'sign-out waited past its time box and grace on a service worker that will never answer');
        await p;
    });
});

// ── TURNING OFF NEVER WAITS ON THE NETWORK, AND EVERY TOGGLE IS ANNOUNCED (whole-app review) ────────
describe('disable is prompt offline, and both toggles tell the rest of the page', () => {
    test('a server delete that never answers does not hold the control on "Disabling…"', async () => {
        setupEnv({ permission: 'granted', hasSub: true });
        _deleteHangs = true;
        const result = await Promise.race([disableNotifications(), new Promise(r => setTimeout(() => r('HUNG'), 200))]);
        assert.equal(result, 'off-default', 'offline, the Firestore delete waits for a server that is not there');
        assert.equal(_deleteCalls, 1, 'the record is still asked to go — started, not awaited');
    });
    test('enable and disable each dispatch myb:notif-changed, so the drawer bell and the Settings card agree', async () => {
        /** @type {string[]} */ const seen = [];
        /** @type {any} */ (global).document = { dispatchEvent: (/** @type {any} */ e) => { seen.push(`${e.type}:${e.detail.state}`); return true; } };
        try {
            setupEnv({ permission: 'granted', hasSub: true });
            await disableNotifications();
            setupEnv({ permission: 'granted', hasSub: false });
            await enableNotifications();
        } finally { delete /** @type {any} */ (global).document; }
        assert.deepEqual(seen, ['myb:notif-changed:off-default', 'myb:notif-changed:on']);
    });
});
