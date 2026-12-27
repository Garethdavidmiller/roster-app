// @ts-check
// @lane hygiene
// sw-register.test.mjs — tests for the registerServiceWorker update lifecycle (v16.09; v16.23):
//   · the FIRST-INSTALL claim (no pre-existing registration, page uncontrolled) must NOT reload —
//     the page was just loaded from the network, so it already is the newest version;
//     reloading there double-loaded every brand-new device
//   · a HARD-RELOADED page (registration exists but controller is null — the browser bypassed the
//     SW) must NOT be treated as a first install: when a new SW claims it, that is a genuine
//     update and MUST reload (v16.23 — keying on the controller alone swallowed that update)
//   · a genuine update on an already-controlled page MUST reload, exactly once
//   · beforeReload receives EVERY controllerchange (no {once:true}) — a beforeReload that
//     declines (links' confirm → Cancel) must still get the next update's event
//   · the SKIP_WAITING message is only posted for a waiting SW when a controller exists
//   · registerServiceWorker is once-per-page-life (v16.23) — a re-invoked coordinator init()
//     (in-place sign-in) must not stack a second controllerchange handler/update interval
//   · no update reload runs while a write no page started is on its way (13 Nov 2026) — its own
//     block, driven with claim-retry.js's real counter
//
// No module mocks — runs in test:hygiene. The browser environment (navigator.serviceWorker,
// window, document, timers) is faked with plain objects; registerServiceWorker reads them
// all at call time, so no jsdom is needed.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { localName } from './lib/source-scan.mjs';

// Tests live in test/ but address files from the repository root.
const REPO_ROOT_URL = new URL('../', import.meta.url);

const { registerServiceWorker, reloadWhileHidden, reloadWhenNotBusy, lazyImport, hasPendingUpdate, loadStartEpoch, _resetForTest } = await import('../sw-register.js');
const { APP_VERSION } = await import('../roster-data.js');
const { trackBackgroundWrite, backgroundWritesInFlight } = await import('../claim-retry.js');
import { readFileSync } from 'node:fs';
import { domFrom, installDom } from './fake-dom.mjs';
import { overlayHtml } from '../login-markup.js';

const _realSetInterval   = globalThis.setInterval;
const _realClearInterval = globalThis.clearInterval;

/**
 * Build a fake service-worker environment and install it on globalThis.
 * `hasRegistration` controls what getRegistration() resolves — defaults to `controlled`
 * (a controlled page always has a registration); pass it explicitly for the hard-reload case.
 * @param {{ controlled?: boolean, waiting?: boolean, hasRegistration?: boolean, deferRegister?: boolean }} [opts]
 *   deferRegister — register() returns a promise that resolves ONLY when resolveRegister() is
 *   called, so a test can fire controllerchange in the window between getRegistration resolving
 *   and register resolving (the first-install race).
 */
function makeHarness({ controlled = false, waiting = false, hasRegistration = controlled, deferRegister = false, failRegister = false } = {}) {
    /** @type {Record<string, Function[]>} */
    const swListeners = {};
    const posted = /** @type {any[]} */ ([]);
    const state = { reloads: 0, updates: 0, open: /** @type {any} */ (null), /** @type {Record<string, any>} */ cards: {} };
    /** The registration's own listeners (`updatefound`), kept so a test can fire them. @type {Record<string, Function[]>} */
    const regListeners = {};
    const registration = {
        waiting: waiting ? { postMessage: (/** @type {any} */ m) => posted.push(m) } : null,
        installing: /** @type {any} */ (null),
        addEventListener: (/** @type {string} */ type, /** @type {Function} */ fn) => { (regListeners[type] = regListeners[type] || []).push(fn); },
        update: () => { state.updates++; return Promise.resolve(); },
    };
    /** @type {(() => void)|null} */
    let _resolveRegister = null;
    const container = {
        controller: controlled ? {} : null,
        getRegistration: () => Promise.resolve(hasRegistration ? registration : undefined),
        register: () => deferRegister
            ? new Promise(res => { _resolveRegister = () => res(registration); })
            : (failRegister ? Promise.reject(new Error('register failed')) : Promise.resolve(registration)),
        addEventListener: (/** @type {string} */ type, /** @type {Function} */ fn) => {
            (swListeners[type] = swListeners[type] || []).push(fn);
        },
    };
    // navigator exists as a real global in Node 21+ — replace via defineProperty.
    Object.defineProperty(globalThis, 'navigator', {
        value: { serviceWorker: container }, configurable: true, writable: true,
    });
    /** @type {Record<string, Function[]>} */
    const winListeners = {};
    globalThis.window = /** @type {any} */ ({
        location: { reload: () => { state.reloads++; } },
        addEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => {
            (winListeners[t] = winListeners[t] || []).push(fn);
        },
    });
    /** @type {Record<string, Function[]>} */
    const docListeners = {};
    globalThis.document = /** @type {any} */ ({
        addEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => {
            (docListeners[t] = docListeners[t] || []).push(fn);
        },
        removeEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => {
            docListeners[t] = (docListeners[t] || []).filter(f => f !== fn);
        },
        hidden: false,
        visibilityState: 'visible',
        // The sign-in card and the set-password step, as `signInUnderWay` looks for them: none, unless a test puts one up.
        getElementById: (/** @type {string} */ id) => state.cards[id] ?? null,
        // An open dialog or the open menu, as `beingRead` looks for one.
        querySelector: () => state.open,
    });
    // A real 60-min interval would hold the test process open: kept here instead, for a test to fire.
    /** The intervals still running. @type {Map<number, { fn: Function, ms: number }>} */
    const intervals = new Map();
    let nextInterval = 0;
    globalThis.setInterval   = /** @type {any} */ ((/** @type {Function} */ fn, /** @type {number} */ ms) => { intervals.set(++nextInterval, { fn, ms }); return nextInterval; });
    globalThis.clearInterval = /** @type {any} */ ((/** @type {number} */ id) => { intervals.delete(id); });
    // The update-reload marker `perf-reporter.js` reads on the next load. A Map, not a stub that
    // swallows writes: what these cases assert is the VALUE that was stored and when.
    /** @type {Map<string, string>} */
    const store = new Map();
    globalThis.sessionStorage = /** @type {any} */ ({
        getItem: (/** @type {string} */ k) => (store.has(k) ? store.get(k) : null),
        setItem: (/** @type {string} */ k, /** @type {any} */ v) => { store.set(k, String(v)); },
        removeItem: (/** @type {string} */ k) => { store.delete(k); },
    });

    // Release the once-per-page-life guard so each test case registers fresh (v16.23).
    _resetForTest();

    return {
        state,
        posted,
        container,
        swListeners,
        store,
        fireControllerChange() { (swListeners['controllerchange'] || []).forEach(fn => fn()); },
        /** A new worker found WHILE the page is open: it installs, and its messages land in `posted`. */
        findUpdate() {
            /** @type {Function[]} */ const onState = [];
            const worker = { state: 'installing', postMessage: (/** @type {any} */ m) => posted.push(m),
                addEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => { if (t === 'statechange') onState.push(fn); } };
            registration.installing = worker;
            (regListeners['updatefound'] || []).forEach(fn => fn());
            return { become(/** @type {string} */ s) { worker.state = s; onState.forEach(fn => fn()); } };
        },
        docListeners,
        winListeners,
        intervals,
        /** Background/foreground the fake page, firing visibilitychange like a browser does. */
        setVisibility(/** @type {'visible'|'hidden'} */ v) {
            globalThis.document.visibilityState = v;
            globalThis.document.hidden = v === 'hidden';
            (docListeners['visibilitychange'] || []).forEach(fn => fn());
        },
        /** Resolve a deferred register() (only meaningful with deferRegister: true). */
        resolveRegister() { _resolveRegister?.(); },
        /** Flush the getRegistration().then(register().then(...)) chain (all microtasks). */
        flush: () => new Promise(r => setTimeout(r, 0)),
        restore() {
            globalThis.setInterval   = _realSetInterval;
            globalThis.clearInterval = _realClearInterval;
        },
    };
}

test('first install: the claim controllerchange does NOT reload; the next one does', async () => {
    const h = makeHarness({ controlled: false });   // no registration either — true first install
    try {
        registerServiceWorker();
        await h.flush();
        h.fireControllerChange();                       // clients.claim() on first install
        assert.equal(h.state.reloads, 0, 'first-install claim must not reload');
        h.fireControllerChange();                       // a real update later in the session
        assert.equal(h.state.reloads, 1, 'a genuine update must reload');
    } finally { h.restore(); }
});

test('first-install race: a claim that fires BEFORE register() resolves is still suppressed (listener attached pre-register)', async () => {
    // The regression guard for v16.88. With the controllerchange listener attached inside
    // register().then (the old position), a first-install claim firing in the gap before that
    // .then ran was missed → suppressNextClaim stayed true → the NEXT genuine update was wrongly
    // suppressed. The listener is now attached BEFORE register(), so the early claim consumes the
    // flag. Deferring register() reproduces exactly that window.
    const h = makeHarness({ controlled: false, deferRegister: true });
    try {
        registerServiceWorker();
        await h.flush();                 // getRegistration resolves; listener attached; register() pending
        h.fireControllerChange();        // first-install claim arrives BEFORE register() resolves
        assert.equal(h.state.reloads, 0, 'the early first-install claim must not reload');
        h.resolveRegister();             // register() finally resolves
        await h.flush();
        h.fireControllerChange();        // a genuine later update
        assert.equal(h.state.reloads, 1,
            'the suppression flag was consumed by the early claim, so the next update MUST reload');
    } finally { h.restore(); }
});

test('hard reload (registration exists, controller null): the next claim IS an update and reloads', async () => {
    const h = makeHarness({ controlled: false, hasRegistration: true });
    try {
        registerServiceWorker();
        await h.flush();
        h.fireControllerChange();                       // a NEW SW claims the bypassed page
        assert.equal(h.state.reloads, 1,
            'a hard-reloaded page must not be misclassified as a first install — its first claim is a genuine update');
    } finally { h.restore(); }
});

// The About panel asks this (whole-app review, Oct 2026): the worker skipWaiting()s, so
// `registration.waiting` is never set while a release's reload is being held.
test('hasPendingUpdate: false until a genuine update claims the page, never for the first install', async () => {
    const h = makeHarness({ controlled: false });
    try {
        registerServiceWorker({ beforeReload: () => {} });   // a page that HOLDS the reload
        await h.flush();
        assert.equal(hasPendingUpdate(), false);
        h.fireControllerChange();                            // the first-install claim
        assert.equal(hasPendingUpdate(), false, 'the first install is not an update waiting');
        h.fireControllerChange();                            // a release lands; its reload is held
        assert.equal(hasPendingUpdate(), true);
    } finally { h.restore(); }
});

test('controlled page: an update reloads exactly once (double controllerchange guarded)', async () => {
    const h = makeHarness({ controlled: true });
    try {
        registerServiceWorker();
        await h.flush();
        h.fireControllerChange();
        h.fireControllerChange();
        assert.equal(h.state.reloads, 1, 'reloadFired must guard the default path');
    } finally { h.restore(); }
});

// A release that takes over while the page's modules are still loading fires `controllerchange` before anything listens
// (measured in Chromium and WebKit, 24 Dec 2026: about 1 s after the navigation). The page then stayed on the old release.
describe('the claim that came before the page was listening', () => {
    /** Open a page whose worker in charge answers `version`, and see what the page did about it.
     *  @param {string|null} version  null: an older worker, which gives no answer
     *  @param {{ marker?: string }} [opts]  the update-reload marker already in storage */
    async function openUnder(version, { marker } = {}) {
        const h = makeHarness({ controlled: true });
        const asked = /** @type {any[]} */ ([]);
        h.container.controller = { postMessage: (/** @type {any} */ m, /** @type {any[]} */ [port]) => {
            asked.push(m);
            if (version) port.postMessage({ version }); else port.close();
        } };
        if (marker) { h.store.set('myb_perf_sw_reload', marker); _resetForTest(); }
        try {
            registerServiceWorker();
            for (let i = 0; i < 20 && !h.state.reloads; i++) await h.flush();
            const answer = { asked, reloads: h.state.reloads, pending: hasPendingUpdate() };
            h.fireControllerChange();
            return { ...answer, afterClaim: h.state.reloads };
        } finally { h.restore(); }
    }
    const newer = (Number(APP_VERSION) + 0.01).toFixed(2);
    const older = (Number(APP_VERSION) - 0.01).toFixed(2);

    test('a newer release in charge is the update that was missed: one reload, and a late claim adds none', async () => {
        const o = await openUnder(newer);
        assert.deepEqual(o.asked, [{ type: 'myb-version?' }], 'asked once');
        assert.deepEqual([o.reloads, o.pending, o.afterClaim], [1, true, 1]);
    });
    test('this release, an older one or no answer: nothing happens until a claim', async () => {
        for (const v of [APP_VERSION, older, null]) {
            const o = await openUnder(v);
            assert.deepEqual([o.reloads, o.pending, o.afterClaim], [0, false, 1], String(v));
        }
    });
    test('never on a load an update\'s own reload caused, so it cannot loop', async () => {
        const o = await openUnder(newer, { marker: String(Math.round(loadStartEpoch()) - 50) });   // just before THIS load, however slowly it got here
        assert.deepEqual(o.asked, []);
        assert.equal(o.reloads, 0);
    });
    // Audit, 24 Dec 2026: a marker left behind on a sign-in card (only a counted load clears it) stopped the question for
    // the life of the tab, so a release missed on a later load stayed missed.
    test('a marker hours old did not cause this load, so the question is asked again', async () => {
        const o = await openUnder(newer, { marker: String(Date.now() - 3 * 3600 * 1000) });
        assert.deepEqual([o.asked.length, o.reloads], [1, 1]);
    });
});

test('beforeReload: called on EVERY update controllerchange (declining must not swallow the next)', async () => {
    const h = makeHarness({ controlled: true });
    let calls = 0;
    try {
        registerServiceWorker({ beforeReload: () => { calls++; } });
        await h.flush();
        h.fireControllerChange();                       // e.g. links confirm → Cancel
        h.fireControllerChange();                       // the NEXT deploy must still prompt
        assert.equal(calls, 2, 'no {once:true} — every update must reach beforeReload');
        assert.equal(h.state.reloads, 0, 'beforeReload owns the reload decision');
    } finally { h.restore(); }
});

test('first install + beforeReload: claim skipped, update passed through', async () => {
    const h = makeHarness({ controlled: false });
    let calls = 0;
    try {
        registerServiceWorker({ beforeReload: () => { calls++; } });
        await h.flush();
        h.fireControllerChange();                       // first-install claim
        assert.equal(calls, 0, 'first-install claim must not reach beforeReload');
        h.fireControllerChange();
        assert.equal(calls, 1);
    } finally { h.restore(); }
});

test('waiting SW: SKIP_WAITING posted only when a controller already exists', async () => {
    const controlledH = makeHarness({ controlled: true, waiting: true });
    try {
        registerServiceWorker();
        await controlledH.flush();
        assert.deepEqual(controlledH.posted, [{ type: 'SKIP_WAITING' }], 'controlled + waiting → message');
    } finally { controlledH.restore(); }

    const freshH = makeHarness({ controlled: false, waiting: true });
    try {
        registerServiceWorker();
        await freshH.flush();
        assert.deepEqual(freshH.posted, [], 'first install (no controller) → no message');
    } finally { freshH.restore(); }
});

// The update found WHILE the page is open (test audit, Dec 2026). The harness threw the registration's listeners
// away, so nothing ran this path: the whole `updatefound` handler could be deleted with every test green.
test('an update found while the page is open: told to take over once it has INSTALLED — and only on a controlled page', async () => {
    const h = makeHarness({ controlled: true });
    try {
        registerServiceWorker();
        await h.flush();
        const update = h.findUpdate();
        assert.deepEqual(h.posted, [], 'nothing is asked of a worker that is still installing');
        update.become('installed');
        assert.deepEqual(h.posted, [{ type: 'SKIP_WAITING' }]);
        update.become('activating');
        assert.equal(h.posted.length, 1, 'asked once, at "installed" — not at every later state');
    } finally { h.restore(); }
    const first = makeHarness({ controlled: false });
    try {
        registerServiceWorker();
        await first.flush();
        first.findUpdate().become('installed');
        assert.deepEqual(first.posted, [], 'a first install has no old worker to take over from');
    } finally { first.restore(); }
});

test('once-per-page-life: a second call (re-invoked init) does not stack handlers', async () => {
    const h = makeHarness({ controlled: true });
    try {
        registerServiceWorker();
        await h.flush();
        const wakeListeners = (h.docListeners['visibilitychange'] || []).length;
        assert.ok(wakeListeners > 0, 'premise: a registration listens for the page coming back, to check for an update');
        registerServiceWorker();                        // in-place sign-in re-invokes init()
        await h.flush();
        assert.equal((h.swListeners['controllerchange'] || []).length, 1,
            'second registration must be a no-op — one controllerchange handler only');
        // The rest of what a registration sets up (test audit, Dec 2026). `controllerchange` has a latch of its own,
        // so the count above stayed 1 with the once-guard deleted — while the update check on every return to the
        // page, the hourly check and the new worker's "take over" each doubled.
        assert.equal((h.docListeners['visibilitychange'] || []).length, wakeListeners, 'a second update check on every return to the page');
        h.findUpdate().become('installed');
        assert.deepEqual(h.posted, [{ type: 'SKIP_WAITING' }], 'the new worker was told to take over twice');
    } finally { h.restore(); }
});

test('register() failure then re-invocation does NOT stack a second controllerchange listener (B3)', async () => {
    // The controllerchange listener is attached BEFORE register() (v16.88), and the .catch resets
    // `_registered` so the in-place-login re-invocation can RETRY registration. Without the separate
    // latch, that retry re-ran the body and attached a SECOND listener — each with its own beforeReload
    // closure → a DOUBLE "reload?" confirm on the next update.
    const h = makeHarness({ controlled: true, failRegister: true });
    try {
        registerServiceWorker({ beforeReload: () => {} });   // register() rejects → _registered resets
        await h.flush();
        assert.equal((h.swListeners['controllerchange'] || []).length, 1, 'listener attached once despite the failure');
        registerServiceWorker({ beforeReload: () => {} });   // in-place-login retry after the failed register
        await h.flush();
        assert.equal((h.swListeners['controllerchange'] || []).length, 1,
            'the retry must NOT attach a second controllerchange listener (would double-fire beforeReload)');
    } finally { h.restore(); }
});

test('register() failure then re-invocation does NOT stack a second notification-tap listener', async () => {
    // The `message` listener that answers a notification tap is attached before register() as well, so
    // the same retry stacked a second one: one "are you busy?" got two answers, and one "open later"
    // raised two "Open it anyway?" dialogs, so cancelling one left the other on screen.
    const h = makeHarness({ controlled: true, failRegister: true });
    try {
        registerServiceWorker({ isBusy: () => true });   // register() rejects → _registered resets
        await h.flush();
        registerServiceWorker({ isBusy: () => true });   // the in-place sign-in retries it
        await h.flush();
        assert.equal((h.swListeners.message || []).length, 1, 'one listener for the page\'s life');
        const replies = /** @type {any[]} */ ([]);
        const port = { postMessage: (/** @type {any} */ m) => replies.push(m) };
        (h.swListeners.message || []).forEach(fn => fn({ data: { type: 'myb-busy?' }, ports: [port] }));
        assert.deepEqual(replies, [{ busy: true }], 'one question, one answer');
    } finally { h.restore(); }
});

// The harness threw every interval away, so the whole of this could be deleted with every test green (24 Dec 2026): a page
// left open, as on a station PC, would then never learn of a release.
test('an open page asks for a new release hourly, not at all while hidden, and at once on coming back — one timer throughout', async () => {
    const h = makeHarness({ controlled: true });
    try {
        registerServiceWorker();
        await h.flush();
        assert.deepEqual([...h.intervals.values()].map(i => i.ms), [60 * 60 * 1000]);
        for (const { fn } of h.intervals.values()) fn();
        assert.equal(h.state.updates, 1, 'the hour passed and nothing was asked');
        h.setVisibility('hidden');
        assert.equal(h.intervals.size, 0, 'a hidden page goes on asking');
        h.setVisibility('visible');
        assert.deepEqual([h.state.updates, h.intervals.size], [2, 1], 'back on screen: one check now, one timer for the next');
    } finally { h.restore(); }
});

test('bfcache: a RESTORE checks for an update at once; an ordinary load does not ask twice', async () => {
    // `pageshow` fires at the end of every load as well as on a restore. The navigation behind an
    // ordinary load has already made the browser check (web.dev, "The service worker lifecycle"), so
    // the handler's own check belongs to a restore alone, which no navigation precedes.
    const h = makeHarness({ controlled: true });
    try {
        registerServiceWorker({ bfcache: true });
        await h.flush();
        const before = h.state.updates;
        (h.winListeners.pageshow || []).forEach(fn => fn({ persisted: false }));
        assert.equal(h.state.updates - before, 0, 'an ordinary load is not a restore');
        (h.winListeners.pageshow || []).forEach(fn => fn({ persisted: true }));
        assert.equal(h.state.updates - before, 1, 'a page back from the bfcache has missed its checks');
    } finally { h.restore(); }
});


// deferWhileVisible: a release must not take the page away mid-read (v22.90)
// Organised by what each wrong answer COSTS, because they are not symmetrical. Reloading a member
// who is READING is the shipped defect and the expensive one: the roster vanishes, a second full
// boot runs including the auth round trip, and it reads as the app being slow — which is exactly
// the complaint this came from. NEVER reloading is the failure a careless fix produces: the device
// keeps running old JS against the new SW's version cache, which is the mixed-version hazard the
// reload exists to close. So both directions are pinned, and the DEFAULT is pinned too — the pages
// that ask before reloading must not silently acquire this.

describe('deferWhileVisible — the update waits for the member to look away', () => {
    test('a visible page is NOT reloaded when the update lands', async () => {
        const h = makeHarness({ hasRegistration: true, controlled: true });
        try {
            registerServiceWorker({ deferWhileVisible: true });
            await h.flush();
            h.fireControllerChange();
            assert.equal(h.state.reloads, 0,
                'the member was reading; the roster must not vanish and rebuild under them');
        } finally { h.restore(); }
    });

    test('and it reloads the moment they DO look away', async () => {
        const h = makeHarness({ hasRegistration: true, controlled: true });
        try {
            registerServiceWorker({ deferWhileVisible: true });
            await h.flush();
            h.fireControllerChange();
            h.setVisibility('hidden');
            assert.equal(h.state.reloads, 1,
                'deferring must not mean never — the device would run old JS against the new cache');
        } finally { h.restore(); }
    });

    test('an update that arrives while ALREADY hidden reloads at once', async () => {
        const h = makeHarness({ hasRegistration: true, controlled: true });
        try {
            registerServiceWorker({ deferWhileVisible: true });
            await h.flush();
            h.setVisibility('hidden');
            h.fireControllerChange();
            assert.equal(h.state.reloads, 1, 'nobody is watching, which is the whole condition');
        } finally { h.restore(); }
    });

    test('two releases while they read still cost exactly ONE reload', async () => {
        const h = makeHarness({ hasRegistration: true, controlled: true });
        try {
            registerServiceWorker({ deferWhileVisible: true });
            await h.flush();
            h.fireControllerChange();
            h.fireControllerChange();
            h.setVisibility('hidden');
            assert.equal(h.state.reloads, 1, 'a superseded update must not stack a second reload');
        } finally { h.restore(); }
    });

    // THE CASE WITH THE TEETH, and the one above does not have them. Consuming `pendingReload`
    // rather than merely reading it only matters on the SECOND hide, and a single hide cycle passes
    // either way — a mutation that dropped the consume survived the test above and was caught only
    // here. It bites on `beforeReload` pages specifically: the default path is already guarded by
    // `reloadFired`, but a page that supplies its own reload (the Calendar does) has no such guard,
    // so a stale pending entry fires its reload again every time the member backgrounds the app.
    test('backgrounding a SECOND time does not re-fire an update already spent', async () => {
        const h = makeHarness({ hasRegistration: true, controlled: true });
        try {
            let called = 0;
            registerServiceWorker({ deferWhileVisible: true, beforeReload: () => { called++; } });
            await h.flush();
            h.fireControllerChange();
            h.setVisibility('hidden');
            assert.equal(called, 1, 'the update runs when they first look away');
            h.setVisibility('visible');
            h.setVisibility('hidden');
            assert.equal(called, 1,
                'no new release has landed — backgrounding again must not reload them a second time');
        } finally { h.restore(); }
    });

    test('coming back to the foreground does not reload — only hiding does', async () => {
        const h = makeHarness({ hasRegistration: true, controlled: true });
        try {
            registerServiceWorker({ deferWhileVisible: true });
            await h.flush();
            h.fireControllerChange();
            h.setVisibility('visible');
            assert.equal(h.state.reloads, 0, 'a visibilitychange to VISIBLE is the member arriving');
        } finally { h.restore(); }
    });

    test('WITHOUT the flag the reload is immediate — the other pages are untouched', async () => {
        const h = makeHarness({ hasRegistration: true, controlled: true });
        try {
            registerServiceWorker();
            await h.flush();
            h.fireControllerChange();
            assert.equal(h.state.reloads, 1,
                'admin/operations/links must keep reloading as they do today');
        } finally { h.restore(); }
    });

    test('deferral still routes through beforeReload, not around it', async () => {
        const h = makeHarness({ hasRegistration: true, controlled: true });
        try {
            let called = 0;
            registerServiceWorker({ deferWhileVisible: true, beforeReload: () => { called++; } });
            await h.flush();
            h.fireControllerChange();
            assert.equal(called, 0, 'held while visible');
            h.setVisibility('hidden');
            assert.equal(called, 1, 'the page owns HOW it reloads; this only owns WHEN');
            assert.equal(h.state.reloads, 0, 'beforeReload replaces the default reload');
        } finally { h.restore(); }
    });
});

// THE MARKER THAT SAYS "THIS LOAD FOLLOWED A RELEASE" (v22.92)
// v22.90 deferred the update reload and shipped with the cost it removes unmeasured. This marker is
// the measurement's write half; `perf-reporter.test.mjs` owns the read half and the recency rule.
//
// The rule tested, the WIRING not — that is this repo's named blind spot, and it is exactly the
// shape here: `markUpdateReload` could be perfect and record nothing, because the line that calls it
// sits on one branch of a path with four ways through. So these cases assert the marker is written
// on the paths a member actually takes, and NOT on the ones that are not a reload at all.
//
// WRITTEN WHERE THE RELOAD HAPPENS (App Speed review, Oct 2026). `run()` stamped at controllerchange,
// before a `beforeReload` that may DECLINE (links' confirm offers Cancel) — and the marker then sat
// in sessionStorage and labelled whatever that tab opened next as an update open.
describe('the update-reload marker', () => {
    const KEY = 'myb_perf_sw_reload';

    test('a default-path reload writes the marker before reloading', async () => {
        const h = makeHarness({ hasRegistration: true, controlled: true });
        try {
            registerServiceWorker();
            await h.flush();
            h.fireControllerChange();
            assert.equal(h.state.reloads, 1);
            assert.ok(h.store.has(KEY), 'the load that follows this reload must be attributable');
            assert.ok(Number(h.store.get(KEY)) > 0, 'a timestamp, not a flag — the reader refuses stale ones');
        } finally { h.restore(); }
    });

    test('a beforeReload that DECLINES writes nothing — the declined-confirm case', async () => {
        const h = makeHarness({ hasRegistration: true, controlled: true });
        try {
            registerServiceWorker({ beforeReload: () => {} });
            await h.flush();
            h.fireControllerChange();
            assert.equal(h.state.reloads, 0, 'the page owns the reload, and did not do it');
            assert.equal(h.store.has(KEY), false, 'no reload, so nothing may claim the next load followed one');
        } finally { h.restore(); }
    });

    test('a beforeReload that reloads through reloadWhenNotBusy writes it as it reloads', async () => {
        // The branch a naive placement misses: every page with a beforeReload owns its reload, so the
        // marker is written by whichever helper it reloads through.
        const h = makeHarness({ hasRegistration: true, controlled: true });
        try {
            registerServiceWorker({ beforeReload: () => reloadWhenNotBusy(() => false) });
            await h.flush();
            h.fireControllerChange();
            assert.equal(h.state.reloads, 1);
            assert.ok(h.store.has(KEY), 'an update-caused load when it happens');
        } finally { h.restore(); }
    });

    test('reloadWhenNotBusy writes the marker BEFORE it reloads', () => {
        const h = makeHarness({ hasRegistration: true, controlled: true });
        try {
            /** @type {boolean|null} */ let stampedFirst = null;
            reloadWhenNotBusy(() => false, () => { stampedFirst = h.store.has(KEY); });
            assert.equal(stampedFirst, true, 'the reload is the last thing the page does — the stamp cannot come after it');
        } finally { h.restore(); }
    });

    test('a DEFERRED reload writes it when it finally runs, not when it was held', async () => {
        // The calendar's path since v22.90. Written at hide time, so the timestamp measures the gap
        // to the load that follows — which is what the recency bound is checked against. Written at
        // hold time it could be arbitrarily old by the time the member looks away, and every
        // deferred reload would be refused as stale: the metric would report zero on the one page
        // it was built for, and read as "releases never interrupt anybody".
        const h = makeHarness({ hasRegistration: true, controlled: true });
        try {
            registerServiceWorker({ deferWhileVisible: true });
            await h.flush();
            h.fireControllerChange();
            assert.equal(h.store.has(KEY), false, 'nothing has reloaded yet');
            h.setVisibility('hidden');
            assert.equal(h.state.reloads, 1);
            assert.ok(h.store.has(KEY));
        } finally { h.restore(); }
    });

    test('the FIRST-INSTALL claim writes NOTHING — it is not an update', async () => {
        // The suppressed branch returns before `run()`, and it must: a brand-new device's first
        // controllerchange is not a release landing on anybody. Marking it would file every first
        // open on every new install as an update open — a false positive at exactly the moment a
        // member has no history to compare it against.
        const h = makeHarness({ controlled: false });
        try {
            registerServiceWorker();
            await h.flush();
            h.fireControllerChange();
            assert.equal(h.state.reloads, 0);
            assert.equal(h.store.has(KEY), false);
        } finally { h.restore(); }
    });

    test('sessionStorage throwing does not stop the reload', async () => {
        // iOS private mode throws on every access. The marker is a measurement; the reload is how a
        // device stops running old code against a new cache. Losing the second to the first would
        // trade a real correctness property for a statistic.
        const h = makeHarness({ hasRegistration: true, controlled: true });
        try {
            globalThis.sessionStorage = /** @type {any} */ ({
                getItem: () => { throw new Error('SecurityError'); },
                setItem: () => { throw new Error('SecurityError'); },
                removeItem: () => { throw new Error('SecurityError'); },
            });
            registerServiceWorker();
            await h.flush();
            h.fireControllerChange();
            assert.equal(h.state.reloads, 1, 'the reload is not optional');
        } finally { h.restore(); }
    });
});

// The reload asks again when it fires (v24.28)
// The owner's report: a Huddle notification tap brought the Calendar up with no Huddle, sometimes.
// An update that claimed a FROZEN background page ran its controllerchange on resume while still
// hidden, so `deferWhileVisible` let it through; the Calendar's 500ms timer then reloaded the page a
// moment after the member was looking at it, and the viewer had already taken `#huddle` off the URL.
describe('reloadWhenNotBusy — a release waits for the work, and asks again when it would reload (v24.61)', () => {
    test('idle: it reloads at once', () => {
        const h = makeHarness({ hasRegistration: true, controlled: true });
        try {
            reloadWhenNotBusy(() => false);
            assert.equal(h.state.reloads, 1);
        } finally { h.restore(); }
    });

    test('busy: it waits for a hide on which the work has FINISHED — a hide mid-write is not the one', () => {
        const h = makeHarness({ hasRegistration: true, controlled: true });
        try {
            let busy = true;
            reloadWhenNotBusy(() => busy);
            assert.equal(h.state.reloads, 0, 'a save on its way is never reloaded under');
            h.setVisibility('hidden');
            assert.equal(h.state.reloads, 0, 'still busy when hidden: the Operations {once:true} defect would have reloaded here');
            busy = false;
            h.setVisibility('visible');
            // Coming BACK with the work done is not the moment either (test audit, Dec 2026: the hidden half of
            // the check could be deleted with this test green, because `busy` only cleared after the return).
            assert.equal(h.state.reloads, 0, 'the page reloaded in front of the member as they came back to it');
            h.setVisibility('hidden');
            assert.equal(h.state.reloads, 1, 'the next hide with the work done');
            h.setVisibility('visible'); h.setVisibility('hidden');
            assert.equal(h.state.reloads, 1, 'and the listener is spent, not left behind');
            assert.equal((h.docListeners['visibilitychange'] || []).length, 0);
        } finally { h.restore(); }
    });

    test('a dialog or the menu open: not while they read it, but at the next hide', () => {
        const h = makeHarness({ hasRegistration: true, controlled: true });
        try {
            _resetForTest();
            h.state.open = {};
            reloadWhenNotBusy(() => false);
            assert.equal(h.state.reloads, 0, 'the page went from under an open dialog');
            h.setVisibility('hidden');
            assert.equal(h.state.reloads, 1, 'nobody is reading it now');
        } finally { h.restore(); _resetForTest(); }
    });

    test('two releases during one busy spell arm ONE reload, not two (24-hour review)', () => {
        const h = makeHarness({ hasRegistration: true, controlled: true });
        try {
            _resetForTest();
            let busy = true;
            reloadWhenNotBusy(() => busy);
            reloadWhenNotBusy(() => busy);
            assert.equal((h.docListeners['visibilitychange'] || []).length, 1, 'one listener for both');
            busy = false;
            h.setVisibility('hidden');
            assert.equal(h.state.reloads, 1, 'one reload serves both updates');
        } finally { h.restore(); _resetForTest(); }
    });
});

describe('reloadWhileHidden — decided when the reload happens, not when the update arrived', () => {
    test('hidden: it reloads at once', () => {
        const h = makeHarness({ hasRegistration: true, controlled: true });
        try {
            h.setVisibility('hidden');
            reloadWhileHidden();
            assert.equal(h.state.reloads, 1);
        } finally { h.restore(); }
    });

    test('visible: it waits for them to look away, and reloads once', () => {
        const h = makeHarness({ hasRegistration: true, controlled: true });
        try {
            const before = (h.docListeners['visibilitychange'] || []).length;
            reloadWhileHidden();
            reloadWhileHidden();   // a second update while they read
            assert.equal(h.state.reloads, 0, 'the member is looking — never under them');
            assert.equal((h.docListeners['visibilitychange'] || []).length - before, 1,
                'one waiting reload, one listener — a release every hour must not pile them up');
            h.setVisibility('hidden');
            assert.equal(h.state.reloads, 1, 'deferred, not dropped, and one reload serves both');
            h.setVisibility('visible'); h.setVisibility('hidden');
            assert.equal(h.state.reloads, 1, 'the armed reload is spent');
        } finally { h.restore(); }
    });

    test('the frozen-resume sequence: armed while hidden, fires after they are looking — no reload', async () => {
        const h = makeHarness({ hasRegistration: true, controlled: true });
        /** @type {Function[]} */ const timers = [];
        try {
            // The Calendar's own wiring, with its timer held so the test decides when it fires.
            registerServiceWorker({ deferWhileVisible: true,
                beforeReload: () => { timers.push(() => reloadWhileHidden()); } });
            await h.flush();
            h.setVisibility('hidden');
            h.fireControllerChange();                 // queued controllerchange, delivered on resume
            h.setVisibility('visible');               // the notification tap brings the page up
            timers.forEach(fn => fn());               // …and the 500ms timer fires now
            assert.equal(h.state.reloads, 0, 'the Huddle the tap is opening must not be reloaded away');
            h.setVisibility('hidden');
            assert.equal(h.state.reloads, 1, 'the update still lands, the next time they look away');
        } finally { h.restore(); }
    });

    test('a re-armed reload re-stamps the update marker when it finally runs', async () => {
        // On this path the reload can land hours after the update arrived, and perf-reporter compares
        // the marker with when the NEXT load started, refusing one more than ten seconds older — so
        // the stamp has to be as late as the reload it describes.
        const KEY = 'myb_perf_sw_reload';
        const h = makeHarness({ hasRegistration: true, controlled: true });
        /** @type {Function[]} */ const timers = [];
        try {
            registerServiceWorker({ deferWhileVisible: true,
                beforeReload: () => { timers.push(() => reloadWhileHidden()); } });
            await h.flush();
            h.setVisibility('hidden');
            h.fireControllerChange();
            h.setVisibility('visible');
            timers.forEach(fn => fn());
            h.store.set(KEY, '1');                    // what the controllerchange stamp has aged into
            h.setVisibility('hidden');
            assert.equal(h.state.reloads, 1);
            assert.ok(Date.now() - Number(h.store.get(KEY)) < 1000,
                'the marker must be written at the reload, not at the update that armed it');
        } finally { h.restore(); }
    });

    test('the Calendar wires its delayed reload THROUGH reloadWhileHidden', () => {
        // The helper can be perfect and the page still call location.reload() from its timer — the
        // shipped defect. Pinned at the call site, by whatever names it imports the two under.
        const src = readFileSync(new URL('./calendar-app.js', REPO_ROOT_URL), 'utf8');
        const local = (/** @type {string} */ name) => localName(src, name);
        const call = src.match(new RegExp(`${local('registerServiceWorker')}\\(\\{[\\s\\S]*?\\}\\);`))?.[0] ?? '';
        assert.match(call, new RegExp(`beforeReload:[^\\n]*\\b${local('reloadWhileHidden')}\\(`), 'the Calendar reload must re-check visibility');
        assert.doesNotMatch(call, /beforeReload:[^\n]*location\.reload/, 'a bare reload from the timer is the bug');
    });
});

// A lazy import that fails after a release has claimed the page (review F4)
// `deferWhileVisible` can hold the reload for as long as the member keeps reading. Meanwhile the new
// worker serves the NEW release's files, so a module imported lazily now is new code linking against
// the old static modules already loaded — and a missing export fails the import. Left alone that is
// a dead button; the release is already here, so the recovery is to take it.
describe('lazyImport — a failed lazy import after an update reloads onto it', () => {
    test('passes a successful import straight through, and never reloads', async () => {
        const h = makeHarness({ hasRegistration: true, controlled: true });
        try {
            const mod = await lazyImport(async () => ({ ok: 1 }));
            assert.deepEqual(mod, { ok: 1 });
            assert.equal(h.state.reloads, 0);
        } finally { h.restore(); }
    });

    test('a failure with NO update pending rejects to the caller — nothing to reload onto', async () => {
        const h = makeHarness({ hasRegistration: true, controlled: true });
        try {
            await assert.rejects(lazyImport(async () => { throw new SyntaxError('missing export'); }));
            assert.equal(h.state.reloads, 0, 'a network blip is the caller\'s to report, not a reload');
        } finally { h.restore(); }
    });

    test('a failure while a claimed update is held reloads onto the new release', async () => {
        const h = makeHarness({ hasRegistration: true, controlled: true });
        try {
            registerServiceWorker({ deferWhileVisible: true });
            await h.flush();
            h.fireControllerChange();                 // the member is reading: the reload is held
            assert.equal(h.state.reloads, 0);
            await assert.rejects(lazyImport(async () => { throw new SyntaxError('missing export'); }));
            assert.equal(h.state.reloads, 1, 'the control must not go dead under a release it could take');
        } finally { h.restore(); }
    });

    test('the FIRST-INSTALL claim is not an update — a failure then does not reload', async () => {
        const h = makeHarness({ controlled: false });
        try {
            registerServiceWorker();
            await h.flush();
            h.fireControllerChange();
            await assert.rejects(lazyImport(async () => { throw new Error('offline'); }));
            assert.equal(h.state.reloads, 0);
        } finally { h.restore(); }
    });
});

// A NOTIFICATION TAP ASKS FIRST (Oct 2026 review)
// The worker's half is sw-notification-tap.test.mjs; this is the page's: it must answer what its
// own update reload already asks, and a predicate that throws must count as busy, never as "go".
describe('the page answers a notification tap\'s "are you busy?"', () => {
    /** @param {() => boolean} [isBusy] */
    const ask = async (isBusy) => {
        const h = makeHarness({ controlled: true });
        try {
            registerServiceWorker(isBusy ? { isBusy } : {});
            await h.flush();
            const replies = /** @type {any[]} */ ([]);
            const port = { postMessage: (/** @type {any} */ m) => replies.push(m) };
            (h.swListeners.message || []).forEach(fn => fn({ data: { type: 'myb-busy?' }, ports: [port] }));
            return replies;
        } finally { h.restore(); }
    };
    test('busy work on screen → busy', async () => assert.deepEqual(await ask(() => true), [{ busy: true }]));
    test('nothing to lose → not busy, answered at once', async () => assert.deepEqual(await ask(() => false), [{ busy: false }]));
    test('a page that passed no check is not busy — it is still answered', async () => assert.deepEqual(await ask(), [{ busy: false }]));
    test('a check that throws counts as busy', async () => assert.deepEqual(await ask(() => { throw new Error('x'); }), [{ busy: true }]));
});

describe('the page takes a notification\'s "open later" offer', () => {
    test('same page, new #hash → straight through, no question (nothing unloads)', async () => {
        const h = makeHarness({ controlled: true });
        const prev = globalThis.location;
        const loc = { origin: 'https://myb-roster.web.app', href: 'https://myb-roster.web.app/operations.html',
            pathname: '/operations.html', search: '', hash: '' };
        globalThis.location = /** @type {any} */ (loc);
        try {
            registerServiceWorker({ isBusy: () => true });
            await h.flush();
            (h.swListeners.message || []).forEach(fn => fn({ data: { type: 'myb-open-later', url: 'https://myb-roster.web.app/operations.html#reset-requests' } }));
            assert.equal(loc.href, 'https://myb-roster.web.app/operations.html#reset-requests');
        } finally { globalThis.location = prev; h.restore(); }
    });

    test('another origin is ignored outright', async () => {
        const h = makeHarness({ controlled: true });
        const prev = globalThis.location;
        const loc = { origin: 'https://myb-roster.web.app', href: 'https://myb-roster.web.app/admin.html',
            pathname: '/admin.html', search: '', hash: '' };
        globalThis.location = /** @type {any} */ (loc);
        try {
            registerServiceWorker({ isBusy: () => true });
            await h.flush();
            (h.swListeners.message || []).forEach(fn => fn({ data: { type: 'myb-open-later', url: 'https://evil.example/#x' } }));
            assert.equal(loc.href, 'https://myb-roster.web.app/admin.html');
            // The address that needs no question on this origin — the same path, a new #hash — must not be the way
            // through on another one (test audit, Dec 2026: with the origin check deleted the case above still
            // passed, because its address reached a question this harness cannot answer).
            (h.swListeners.message || []).forEach(fn => fn({ data: { type: 'myb-open-later', url: 'https://evil.example/admin.html#x' } }));
            assert.equal(loc.href, 'https://myb-roster.web.app/admin.html', 'the page was sent to another origin, unasked');
        } finally { globalThis.location = prev; h.restore(); }
    });

    // THE QUESTION ITSELF, with the real dialog (test audit, Dec 2026). The one test of it anywhere pressed "Reload"
    // (e2e/admin-unsaved-work.spec.js); nothing pressed "Stay here", so the line that makes that answer mean
    // something could be deleted and the member's unsaved week went the moment they declined.
    describe('another page, with work on screen: the member is asked, and the answer is kept', () => {
        const HERE = 'https://myb-roster.web.app/admin.html';
        const THERE = 'https://myb-roster.web.app/operations.html#reset-requests';
        // overlay.js listens for `popstate` ONCE, on the window of the first dialog it opens; each test here has a
        // window of its own, so the listeners are kept across them for the fake Back to reach.
        /** @type {Function[]} */ const popstate = [];

        /** Offer `url` to a busy Admin page and return the question's two buttons. @param {string} url */
        async function offer(url) {
            const h = makeHarness({ controlled: true });
            const g = /** @type {any} */ (globalThis);
            const before = { location: g.location, history: g.history, raf: g.requestAnimationFrame, gcs: g.getComputedStyle };
            const loc = { origin: 'https://myb-roster.web.app', href: HERE, pathname: '/admin.html', search: '', hash: '', reloads: 0, reload() { loc.reloads++; } };
            g.location = loc;
            registerServiceWorker({ isBusy: () => true });
            await h.flush();
            // The dialog needs a real document; the worker's messages and the window's listeners stay the harness's.
            const { document: page, window: win } = domFrom('<main>Admin</main>');
            const uninstall = installDom(page);
            win.Element.prototype.getClientRects = () => [{}];   // the layer rule asks what is on screen; the fake DOM lays nothing out
            /** @type {string[]} */ const announced = [];
            const listen = g.window.addEventListener;
            Object.assign(g.window, { matchMedia: () => ({ matches: true }), scrollY: 0, scrollTo() {}, removeEventListener() {},
                addEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => { if (t === 'popstate') popstate.push(fn); listen(t, fn); },
                dispatchEvent: (/** @type {Event} */ e) => { announced.push(e.type); return true; } });
            g.history = { state: null, pushState() {}, replaceState() {}, back() { popstate.slice().forEach(fn => fn({})); } };
            g.requestAnimationFrame = (/** @type {Function} */ fn) => fn();
            g.getComputedStyle = () => ({ zIndex: 'auto' });
            (h.swListeners.message || []).forEach(fn => fn({ data: { type: 'myb-open-later', url } }));
            /** @type {any} */ let dialog = null;
            for (let i = 0; i < 400 && !dialog; i++) { await new Promise(r => setTimeout(r, 5)); dialog = page.querySelector('[role="alertdialog"]'); }
            assert.ok(dialog, 'the page asked nothing');
            const button = (/** @type {string} */ label) => [...dialog.querySelectorAll('button')].find(b => b.textContent === label);
            return {
                loc, announced, dialog, button,
                held: () => page.body.classList.contains('overlay-arriving'),
                questions: () => page.querySelectorAll('[role="alertdialog"]').length,
                tapAnother: (/** @type {string} */ to) => (h.swListeners.message || []).forEach(fn => fn({ data: { type: 'myb-open-later', url: to } })),
                /** Wait for the question to close, then for whatever its answer starts. */
                async settle() {
                    for (let i = 0; i < 400 && dialog.isConnected; i++) await new Promise(r => setTimeout(r, 5));
                    assert.equal(dialog.isConnected, false, 'the question never closed');
                    for (let i = 0; i < 3; i++) await new Promise(r => setTimeout(r, 0));
                },
                restore() {
                    delete win.Element.prototype.getClientRects;
                    uninstall();
                    Object.assign(g, { location: before.location, history: before.history, requestAnimationFrame: before.raf, getComputedStyle: before.gcs });
                    h.restore();
                },
            };
        }

        test('"Stay here" leaves the page, and its work, exactly where they were', async () => {
            const q = await offer(THERE);
            try {
                assert.match(q.dialog.textContent, /Open the notification\?/);
                assert.match(q.dialog.textContent, /unsaved changes/);
                assert.equal(q.loc.href, HERE, 'nothing moves before the answer');
                q.button('Stay here').click();
                await q.settle();
                assert.equal(q.loc.href, HERE, 'the member said stay, and the page left anyway');
                assert.equal(q.loc.reloads, 0);
                assert.deepEqual(q.announced, [], 'a leave was announced that the member declined');
            } finally { q.restore(); }
        });

        test('"Open it" goes where the notification pointed, and announces the leave as answered', async () => {
            const q = await offer(THERE);
            try {
                q.button('Open it').click();
                await q.settle();
                assert.equal(q.loc.href, THERE);
                assert.deepEqual(q.announced, ['myb-leave-answered'], 'page-session.js must be told, or the browser asks a second time');
            } finally { q.restore(); }
        });

        test('a tap already on its way is not taken for "Open it", and a second notification changes where the one question leads', async () => {
            const q = await offer('https://myb-roster.web.app/settings.html');
            try {
                assert.ok(q.held(), 'the question came up under a finger that had not aimed at it, and "Open it" loses the work');
                q.tapAnother(THERE);
                for (let i = 0; i < 5; i++) await new Promise(r => setTimeout(r, 0));
                assert.equal(q.questions(), 1, 'the same question was asked over itself');
                q.button('Open it').click();
                await q.settle();
                assert.equal(q.loc.href, THERE, 'the notification tapped last');
            } finally { q.restore(); }
            const again = await offer(THERE);   // answered, so the next tap asks afresh
            try { again.button('Stay here').click(); await again.settle(); assert.equal(again.loc.href, HERE); } finally { again.restore(); }
        });

        test('the address the page is already on is offered as "Reload", and is a real reload', async () => {
            const q = await offer(HERE);
            try {
                assert.equal(q.button('Open it'), undefined);
                q.button('Reload').click();
                await q.settle();
                assert.equal(q.loc.reloads, 1, 'assigning the address the page is on reloads nothing');
                assert.equal(q.loc.href, HERE);
            } finally { q.restore(); }
        });
    });
});

// A WRITE NO PAGE STARTED HOLDS EVERY UPDATE RELOAD (13 Nov 2026)
// The forced password change can open on any page, and its password write and the record after it
// are counted by `trackBackgroundWrite` (claim-retry.js). Only Admin, Settings and Operations read
// that count, so on every other page an update in the second the write took reloaded the page under
// it, and the member was asked to choose a password again at the next sign-in. sw-register.js now
// asks the count itself, on every reload path. These cases count a REAL write through the real
// `trackBackgroundWrite` — never a stand-in for the counter — so what they test is the wiring
// between the two modules, which is where this went wrong (CLAUDE.md, "the rule tested, the wiring
// not"). Each path is driven the way a page drives it: held at the update, held at a hide while the
// write is still out, then exactly one reload at the first hide after it has landed.
describe('a write no page started holds every update reload', () => {
    const KEY = 'myb_perf_sw_reload';

    /** One write the forced change would start, counted until `land()` settles it. */
    function backgroundWrite() {
        assert.equal(backgroundWritesInFlight(), 0, 'premise: no earlier case left a write counted');
        /** @type {(v?: unknown) => void} */ let resolve = () => {};
        trackBackgroundWrite(new Promise(r => { resolve = r; }));
        assert.equal(backgroundWritesInFlight(), 1, 'premise: the write is counted');
        // Settled, then a macrotask, so claim-retry.js has counted it down before the case goes on.
        return { land: async () => { resolve(); await new Promise(r => setTimeout(r, 0)); } };
    }

    test('the default path (New link, Links Selector): held while the write is out, then ONE reload at the next hide', async () => {
        const h = makeHarness({ hasRegistration: true, controlled: true });
        const w = backgroundWrite();
        try {
            registerServiceWorker();
            await h.flush();
            h.fireControllerChange();
            assert.equal(h.state.reloads, 0, 'the update reloaded the page under the password write');
            h.setVisibility('hidden');
            assert.equal(h.state.reloads, 0, 'hidden is not enough while the write is still on its way');
            assert.equal(h.store.has(KEY), false, 'nothing has reloaded, so nothing may say a release caused the next load');
            h.setVisibility('visible');
            await w.land();
            h.setVisibility('hidden');
            assert.equal(h.state.reloads, 1, 'the first hide after the write landed takes the update');
            assert.ok(h.store.has(KEY), 'stamped as it reloads, not when it was held');
            h.setVisibility('visible'); h.setVisibility('hidden');
            assert.equal(h.state.reloads, 1, 'exactly once');
        } finally { await w.land(); h.restore(); }
    });

    test('reloadWhenNotBusy (Admin, Settings, Operations, Pay): the write is busy though the page\'s own check says idle', async () => {
        const h = makeHarness({ hasRegistration: true, controlled: true });
        const w = backgroundWrite();
        try {
            reloadWhenNotBusy(() => false);   // a page whose own check knows only its form
            assert.equal(h.state.reloads, 0, 'an idle form is not an idle page while the password write is out');
            h.setVisibility('hidden');
            assert.equal(h.state.reloads, 0, 'hidden, and the write still on its way');
            h.setVisibility('visible');
            await w.land();
            h.setVisibility('hidden');
            assert.equal(h.state.reloads, 1, 'the next hide with the write landed');
            h.setVisibility('visible'); h.setVisibility('hidden');
            assert.equal(h.state.reloads, 1, 'exactly once');
            assert.equal((h.docListeners['visibilitychange'] || []).length, 0, 'and its one listener is spent');
        } finally { await w.land(); h.restore(); }
    });

    test('reloadWhileHidden (the Calendar): a hide mid-write does not reload, and landing while they look does not either', async () => {
        const h = makeHarness({ hasRegistration: true, controlled: true });
        const w = backgroundWrite();
        try {
            reloadWhileHidden();
            h.setVisibility('hidden');
            assert.equal(h.state.reloads, 0, 'they looked away, but the password write is still on its way');
            h.setVisibility('visible');
            await w.land();
            assert.equal(h.state.reloads, 0, 'the member is looking: the write landing is not a reason to reload under them');
            h.setVisibility('hidden');
            assert.equal(h.state.reloads, 1, 'tried again at the next hide, and taken');
            assert.ok(h.store.has(KEY));
            h.setVisibility('visible'); h.setVisibility('hidden');
            assert.equal(h.state.reloads, 1, 'exactly once');
        } finally { await w.land(); h.restore(); }
    });

    test('the Calendar\'s own wiring: its delayed reload fires while hidden and mid-write — held, then taken at the next hide', async () => {
        const h = makeHarness({ hasRegistration: true, controlled: true });
        /** @type {Function[]} */ const timers = [];
        const w = backgroundWrite();
        try {
            registerServiceWorker({ deferWhileVisible: true,
                beforeReload: () => { timers.push(() => reloadWhileHidden()); } });
            await h.flush();
            h.fireControllerChange();                 // the member is reading: held, as ever
            h.setVisibility('hidden');                // they lock the phone the moment they press Save…
            timers.forEach(fn => fn());               // …and the 500ms timer fires, hidden, mid-write
            assert.equal(h.state.reloads, 0, 'the password write would be reloaded away');
            h.setVisibility('visible');
            await w.land();
            h.setVisibility('hidden');
            assert.equal(h.state.reloads, 1, 'the update still lands, the next time they look away');
        } finally { await w.land(); h.restore(); }
    });

    test('a page with nothing of its own to wait for: held while the write is out — and two releases arm ONE reload', async () => {
        const h = makeHarness({ hasRegistration: true, controlled: true });
        const w = backgroundWrite();
        try {
            registerServiceWorker({ beforeReload: () => reloadWhenNotBusy(() => false) });
            await h.flush();
            h.fireControllerChange();
            assert.equal(h.state.reloads, 0, 'the password write is still on its way');
            h.fireControllerChange();                 // a beforeReload runs on EVERY update
            h.setVisibility('hidden');
            assert.equal(h.state.reloads, 0, 'hidden, and the write still on its way');
            h.setVisibility('visible');
            await w.land();
            h.setVisibility('hidden');
            assert.equal(h.state.reloads, 1, 'one reload, at the first hide after the write landed');
            h.setVisibility('visible'); h.setVisibility('hidden');
            assert.equal(h.state.reloads, 1, 'two releases while it waited, still one reload');
        } finally { await w.land(); h.restore(); }
    });

    test('with nothing on its way every path is what it was: a write that has landed holds nothing', async () => {
        const h = makeHarness({ hasRegistration: true, controlled: true });
        const w = backgroundWrite();
        try {
            await w.land();
            registerServiceWorker();
            await h.flush();
            h.fireControllerChange();
            assert.equal(h.state.reloads, 1, 'the default path reloads at once, as before');
            reloadWhenNotBusy(() => false);
            assert.equal(h.state.reloads, 2, 'an idle page reloads at once, as before');
            h.setVisibility('hidden');
            reloadWhileHidden();
            assert.equal(h.state.reloads, 3, 'a hidden Calendar reloads at once, as before');
        } finally { await w.land(); h.restore(); }
    });

    test('lazyImport: a failure mid-write keeps the caller\'s fallback rather than reloading; after it lands, it reloads', async () => {
        const h = makeHarness({ hasRegistration: true, controlled: true });
        const w = backgroundWrite();
        try {
            registerServiceWorker({ deferWhileVisible: true });
            await h.flush();
            h.fireControllerChange();                 // the release is held while they read
            await assert.rejects(lazyImport(async () => { throw new SyntaxError('missing export'); }),
                'the caller must still get the rejection, and keep its fallback');
            assert.equal(h.state.reloads, 0, 'a dead tap for a second, never a reload under the password write');
            await w.land();
            await assert.rejects(lazyImport(async () => { throw new SyntaxError('missing export'); }));
            assert.equal(h.state.reloads, 1, 'once it has landed, the failed import reloads onto the release as before');
        } finally { await w.land(); h.restore(); }
    });

    // SIGN-IN AUDIT, 21 Dec 2026: a release arriving as somebody typed their password reloaded Admin, Settings and Pay under
    // them, and the card came back blank. No page's own busy check asks about the card, so it is asked here.
    test('a password being typed holds every update reload until the page is hidden without one — but never lazyImport\'s', async () => {
        const h = makeHarness({ hasRegistration: true, controlled: true });
        const { document: page } = domFrom(`<div id="loginOverlay">${overlayHtml('Admin', null, null)}</div>`);
        const box = /** @type {HTMLInputElement} */ (page.getElementById('loginPassword'));
        box.value = 'mil';
        h.state.cards.loginOverlay = page.getElementById('loginOverlay');
        try {
            registerServiceWorker({ beforeReload: (/** @type {() => void} */ reload) => reloadWhenNotBusy(() => false, reload) });
            await h.flush();
            h.fireControllerChange();
            assert.equal(h.state.reloads, 0, 'the typed password was thrown away');
            h.setVisibility('hidden');
            assert.equal(h.state.reloads, 0, 'away to a password manager and back: still theirs');
            await assert.rejects(lazyImport(async () => { throw new SyntaxError('missing export'); }));
            assert.equal(h.state.reloads, 1, 'a page that cannot load what it needs after a sign-in still reloads');
            h.setVisibility('visible'); box.value = '';
            h.setVisibility('hidden');
            assert.equal(h.state.reloads, 2, 'nothing typed: the held update arrives');
        } finally { h.restore(); }
    });

    test('a notification tap finds the page busy mid-write — with no check of its own, or an idle one', async () => {
        for (const opts of [{}, { isBusy: () => false }]) {   // the Calendar and the default path pass none; a page's own can be idle
            const h = makeHarness({ controlled: true });
            const w = backgroundWrite();
            try {
                registerServiceWorker(opts);
                await h.flush();
                const ask = () => {
                    const replies = /** @type {any[]} */ ([]);
                    const port = { postMessage: (/** @type {any} */ m) => replies.push(m) };
                    (h.swListeners.message || []).forEach(fn => fn({ data: { type: 'myb-busy?' }, ports: [port] }));
                    return replies;
                };
                assert.deepEqual(ask(), [{ busy: true }], 'a tap that navigated would take the page away from the write');
                await w.land();
                assert.deepEqual(ask(), [{ busy: false }], 'and nothing is held once it has landed');
            } finally { await w.land(); h.restore(); }
        }
    });
});

// A notification tap is taking the page somewhere: no update reload may cancel the trip
// Owner, 26 Nov 2026, Android: "it almost always takes me to the calendar". A reload started while the
// tap's navigate() is loading cancels it, and the woken page's update reload was doing exactly that.
describe('a notification tap taking the page away holds every update reload', () => {
    /** The worker's "are you busy?", answered as the page answers it. @param {any} h */
    const tapAsks = (h) => {
        const replies = /** @type {any[]} */ ([]);
        const port = { postMessage: (/** @type {any} */ m) => replies.push(m) };
        (h.swListeners.message || []).forEach((/** @type {Function} */ fn) => fn({ data: { type: 'myb-busy?' }, ports: [port] }));
        return replies;
    };
    const realNow = Date.now;

    test('the reported sequence: woken by the tap with an update claimed while asleep — the Calendar does not reload', async () => {
        const h = makeHarness({ hasRegistration: true, controlled: true });
        /** @type {Function[]} */ const timers = [];
        try {
            registerServiceWorker({ deferWhileVisible: true, beforeReload: () => { timers.push(() => reloadWhileHidden()); } });
            await h.flush();
            h.setVisibility('hidden');                 // backgrounded, then frozen
            h.fireControllerChange();                  // the release claimed it while it slept
            assert.deepEqual(tapAsks(h), [{ busy: false }], 'the tap is told the page is free to go');
            timers.forEach(fn => fn());                // the 500ms timer fires, the page still hidden
            assert.equal(h.state.reloads, 0, 'a reload now would cancel the tap\'s trip to its page');
            h.setVisibility('visible'); h.setVisibility('hidden');   // the navigation unloads the page
            assert.equal(h.state.reloads, 0, 'nor as the page unloads for the tap\'s destination');
        } finally { h.restore(); }
    });

    test('the default path (New link, Links Selector): an update landing just after the tap waits too', async () => {
        const h = makeHarness({ hasRegistration: true, controlled: true });
        try {
            registerServiceWorker();
            await h.flush();
            tapAsks(h);
            h.fireControllerChange();
            assert.equal(h.state.reloads, 0, 'the update reloaded the page out from under the tap');
        } finally { h.restore(); }
    });

    test('a tap going to THIS document (#huddle on the Calendar) holds nothing — nothing unloads', async () => {
        for (const [url, held] of [['https://myb-roster.web.app/#huddle', false], ['https://myb-roster.web.app/paycalc.html', true], [undefined, true]]) {
            const h = makeHarness({ hasRegistration: true, controlled: true });
            const prev = globalThis.location;
            globalThis.location = /** @type {any} */ ({ origin: 'https://myb-roster.web.app', href: 'https://myb-roster.web.app/',
                pathname: '/', search: '', hash: '', reload: prev?.reload });
            try {
                registerServiceWorker();
                await h.flush();
                const replies = /** @type {any[]} */ ([]);
                const port = { postMessage: (/** @type {any} */ m) => replies.push(m) };
                (h.swListeners.message || []).forEach((/** @type {Function} */ fn) => fn({ data: { type: 'myb-busy?', url }, ports: [port] }));
                assert.deepEqual(replies, [{ busy: false }]);
                h.fireControllerChange();
                assert.equal(h.state.reloads, held ? 0 : 1,
                    held ? `a tap to ${url ?? 'an unnamed page'} must hold the update reload` : 'a same-document tap held the update reload');
            } finally { globalThis.location = prev; h.restore(); }
        }
    });

    test('a busy page is not leaving — its answer holds nothing', async () => {
        const h = makeHarness({ hasRegistration: true, controlled: true });
        try {
            registerServiceWorker({ isBusy: () => true });
            await h.flush();
            assert.deepEqual(tapAsks(h), [{ busy: true }]);
            h.setVisibility('hidden');
            reloadWhileHidden();
            assert.equal(h.state.reloads, 1, 'nothing is navigating this page, so the update reloads as before');
        } finally { h.restore(); }
    });

    test('a tap that never took the page anywhere lets the held reload run at a later hide', async () => {
        const h = makeHarness({ hasRegistration: true, controlled: true });
        let now = realNow();
        Date.now = () => now;
        try {
            registerServiceWorker({ deferWhileVisible: true, beforeReload: () => reloadWhileHidden() });
            await h.flush();
            tapAsks(h);
            h.setVisibility('hidden');
            h.fireControllerChange();
            assert.equal(h.state.reloads, 0, 'held while the tap may still be taking the page away');
            now += 11_000;                             // the navigate() failed; a new window opened instead
            h.setVisibility('visible'); h.setVisibility('hidden');
            assert.equal(h.state.reloads, 1, 'the update is held, never dropped');
        } finally { Date.now = realNow; h.restore(); }
    });

    test('a page unloading for good never reloads; one going into the back-forward cache still can', async () => {
        for (const persisted of [false, true]) {
            const h = makeHarness({ hasRegistration: true, controlled: true });
            try {
                registerServiceWorker();
                await h.flush();
                (h.winListeners.pagehide || []).forEach((/** @type {Function} */ fn) => fn({ persisted }));
                h.setVisibility('hidden');
                reloadWhileHidden();
                assert.equal(h.state.reloads, persisted ? 1 : 0,
                    persisted ? 'a page kept for Back is not leaving' : 'a reload while unloading would replace where it is going');
            } finally { h.restore(); }
        }
    });
});
