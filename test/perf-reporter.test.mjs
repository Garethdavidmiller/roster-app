// @lane unit
/**
 * Unit tests for perf-reporter.js — what a page open records, and above all what it must NOT.
 *
 * The App Speed review (Oct 2026) found two kinds of time in the figures that were nobody waiting
 * for the app: loads nobody was watching (the Calendar's release reload runs while the page is
 * hidden, by design) and time a person spent typing a password. Both are excluded
 * now, and both exclusions are the kind of rule a later edit breaks without any figure looking wrong
 * — a hidden load still produces a perfectly plausible bucket. So most cases below drive the real
 * production path with a page that hides, loads hidden, or waits for typing, and assert ABSENCE.
 *
 * The pure bucketing maths lives in perf-stats.test.mjs.
 *
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/perf-reporter.test.mjs
 */
import { test, describe, mock } from 'node:test';
import assert from 'node:assert/strict';

/** @type {any[]} */ const _samples = [];
const _ss = new Map();

mock.module('../firebase-client.js', {
    namedExports: { recordPerfSample: (/** @type {any} */ s) => { _samples.push(s); } },
});
const _realRosterData = await import('../roster-data.js?real');   // spread first: only what is named is replaced
mock.module('../roster-data.js', {
    namedExports: { ..._realRosterData, CONFIG: { ADMIN_NAMES: ['G. Miller', 'F. Adminexample'], MASTER_ADMIN: 'G. Miller' } },
});

global.sessionStorage = /** @type {any} */ ({
    getItem: k => _ss.has(k) ? _ss.get(k) : null,
    setItem: (k, v) => { _ss.set(k, String(v)); },
    removeItem: k => { _ss.delete(k); },
});

const LOGIN_KEY = 'myb_perf_login_t0';
const SW_KEY = 'myb_perf_sw_reload';
/** Epoch ms at which every simulated load starts (`performance.timeOrigin`). */
const T = 1_790_000_000_000;

/** The simulated `performance.now()` — milliseconds into the load. */
const clock = { now: 0 };
/** @type {Map<string, any>} */ const _marks = new Map();
/** @type {Record<string, Function[]>} */ let _docListeners = {};
/** @type {Function[]} */ let _rafQueue = [];
/** The window's own listeners, by type (`pagehide`). @type {Record<string, Function[]>} */ let _winListeners = {};
/** @type {any} */ let doc = null;

/**
 * A FRESH MODULE INSTANCE per case, with the page's environment in place BEFORE it is imported. The
 * visibility watcher reads `document` at import, and `ready`, the first-visible moment and the typing
 * gate are one-shot module state — right in a browser, where one instance serves one page load, and
 * fatal to tests sharing one. The `mock.module` stubs are keyed on the dependency's resolved URL, so
 * every instance gets them.
 * @param {string} tag
 * @param {{ hidden?: boolean, prerendering?: boolean, nav?: any, paint?: number|null, visTimeline?: any[]|null,
 *           raf?: boolean, standalone?: boolean, ua?: string, readyState?: string }} [env]
 */
async function load(tag, env = {}) {
    const { hidden = false, prerendering = false, nav = null, paint = null, visTimeline = null,
        raf = false, standalone = false, ua, readyState = 'complete' } = env;
    _samples.length = 0; _ss.clear(); _marks.clear(); _docListeners = {}; _rafQueue = []; _winListeners = {};
    clock.now = 0;
    global.performance = /** @type {any} */ ({
        timeOrigin: T,
        now: () => clock.now,
        getEntriesByType: (/** @type {string} */ t) => {
            if (t === 'navigation') return nav ? [nav] : [];
            if (t === 'paint') return paint != null ? [{ name: 'first-contentful-paint', startTime: paint }] : [];
            if (t === 'visibility-state') return visTimeline || [];
            return [];
        },
        getEntriesByName: (/** @type {string} */ n) => (_marks.has(n) ? [_marks.get(n)] : []),
        mark: (/** @type {string} */ n) => { _marks.set(n, { name: n, startTime: clock.now }); },
    });
    doc = {
        visibilityState: hidden ? 'hidden' : 'visible',
        prerendering,
        readyState,
        addEventListener: (/** @type {string} */ type, /** @type {Function} */ fn) => { (_docListeners[type] ||= []).push(fn); },
    };
    global.document = doc;
    global.addEventListener = /** @type {any} */ ((/** @type {string} */ type, /** @type {Function} */ fn) => { (_winListeners[type] ||= []).push(fn); });
    global.window = /** @type {any} */ ({ matchMedia: () => ({ matches: standalone }), navigator: {} });
    Object.defineProperty(global, 'navigator', { value: ua ? { userAgent: ua, maxTouchPoints: 5 } : {}, configurable: true });
    if (raf) global.requestAnimationFrame = /** @type {any} */ ((/** @type {Function} */ cb) => { _rafQueue.push(cb); return 1; });
    else delete global.requestAnimationFrame;
    return import(`../perf-reporter.js?case=${tag}`);
}

/** The page becomes hidden or visible `at` ms into the load. @param {'hidden'|'visible'} state @param {number} at */
function setVisibility(state, at) {
    clock.now = at;
    doc.visibilityState = state;
    (_docListeners.visibilitychange || []).forEach(f => f());
}
/** Let every deferred recorder run (promise chains, the DCL re-read, the frame wait). */
const settle = () => new Promise(r => setTimeout(r, 0));
const metrics = () => _samples.map(s => s.metric);
const sample = (/** @type {string} */ m) => _samples.find(s => s.metric === m);

describe('markLoginStart / clearLoginStart', () => {
    test('markLoginStart stamps the session marker; clearLoginStart removes it', async () => {
        const { markLoginStart, clearLoginStart } = await load('login-marker');
        markLoginStart();
        assert.equal(_ss.has(LOGIN_KEY), true);
        clearLoginStart();
        assert.equal(_ss.has(LOGIN_KEY), false);
    });
});

describe('the developer\'s own loads are excluded at every point', () => {
    test('an ADMIN load records NOTHING, yet still consumes both one-shot markers', async () => {
        const { recordPageLatency, markPageReady, markMilestone } = await load('admin', { nav: { domContentLoadedEventEnd: 700 }, paint: 300 });
        _ss.set(LOGIN_KEY, String(T - 1000));
        _ss.set(SW_KEY, String(T - 200));
        clock.now = 800;
        markMilestone('rosterSnapshot');
        recordPageLatency('calendar', 'G. Miller');
        clock.now = 2000;
        markPageReady();
        await settle();
        assert.deepEqual(_samples, [], 'no sample of any kind');
        assert.equal(_ss.has(LOGIN_KEY), false, 'so it cannot mis-time a later staff load');
        assert.equal(_ss.has(SW_KEY), false, 'so it cannot mis-label a later staff load');
    });

    test('another admin\'s loads are timed, except on Operations', async () => {
        const { leftOutOfCounts } = await import('../usage-stats.js');
        assert.deepEqual(['calendar', 'admin', '', 'operations'].map(p => leftOutOfCounts('F. Adminexample', p)), [false, false, false, true]);
        assert.deepEqual(['calendar', 'operations'].map(p => leftOutOfCounts('G. Miller', p)), [true, true]);
        assert.deepEqual(['operations', ''].map(p => leftOutOfCounts('S. Siexample', p)), [false, false]);
        assert.equal(leftOutOfCounts(null, 'operations'), false);
    });
    for (const [page, timed] of /** @type {[string, boolean][]} */ ([['operations', false], ['calendar', true]])) test(`…through the real call: ${page}`, async () => {
        const { recordPageLatency, markPageReady } = await load(`other-admin-${page}`, { nav: { domContentLoadedEventEnd: 700 }, paint: 300 });
        clock.now = 800;
        recordPageLatency(page, 'F. Adminexample');
        clock.now = 2000;
        markPageReady();
        await settle();
        assert.equal(_samples.length > 0, timed);
    });

    test('a load with no name (a sign-in page, signed out) is a staff load, not the developer\'s', async () => {
        const { recordPageLatency, markPageReady } = await load('unnamed');
        recordPageLatency('calendar', null);
        clock.now = 900;
        markPageReady();
        await settle();
        assert.deepEqual([sample('ready')?.bucket, sample('ready')?.page], ['500ms-1s', 'calendar']);
    });
});

describe('`ready` — the page usable, timed from the start of the load', () => {
    test('it is its own metric, and it is NOT domReady', async () => {
        // The real shape: the code loaded at 700ms, the roster on screen at 2630ms. A fallback to
        // domReady would republish the very number this metric exists to contradict.
        const { recordPageLatency, markPageReady } = await load('ready-own', { nav: { domContentLoadedEventEnd: 700 } });
        recordPageLatency('calendar', 'S. Siexample');
        clock.now = 2630;
        markPageReady();
        await settle();
        assert.equal(sample('ready')?.bucket, '1-3s');
        assert.equal(sample('domReady')?.bucket, '500ms-1s');
        assert.equal(sample('ready')?.page, 'calendar');
    });

    test('a mark that arrives AFTER the reading still records (v21.16)', async () => {
        const { recordPageLatency, markPageReady } = await load('ready-late');
        recordPageLatency('calendar', 'S. Siexample');
        await settle();
        assert.equal(sample('ready'), undefined, 'nothing to record yet');
        clock.now = 640;
        markPageReady();
        await settle();
        assert.equal(sample('ready')?.bucket, '500ms-1s', 'bucketed from the mark, not from when it was noticed');
    });

    test('a page that never marks records no `ready` — a gap, never a borrowed figure', async () => {
        const { recordPageLatency } = await load('ready-none', { nav: { domContentLoadedEventEnd: 700 } });
        recordPageLatency('paycalc', 'S. Siexample');
        await settle();
        assert.ok(metrics().includes('domReady'));
        assert.ok(!metrics().includes('ready'));
    });

    test('markPageReady is idempotent, and a re-render cannot re-time the page', async () => {
        const { recordPageLatency, markPageReady } = await load('ready-once');
        clock.now = 500;
        markPageReady();
        clock.now = 4000;
        markPageReady();
        recordPageLatency('calendar', 'S. Siexample');
        await settle();
        assert.equal(_samples.filter(s => s.metric === 'ready').length, 1);
        assert.equal(sample('ready').bucket, '500ms-1s', 'the FIRST call decided it');
    });

    test('markPageReady is silent where the Performance API is missing', async () => {
        const { markPageReady } = await load('ready-noapi');
        global.performance = /** @type {any} */ ({});
        assert.doesNotThrow(() => markPageReady());
    });

    test('it stamps after the frame that SHOWS the page, not before it is drawn', async () => {
        // Four pages marked ready with synchronous work still to run in the same task, so the mark
        // landed before the screen did. A visible page now waits for a frame and one more turn.
        const { markPageReady } = await load('ready-frame', { raf: true });
        clock.now = 300;
        markPageReady();
        assert.equal(_marks.size, 0, 'nothing stamped while the frame is pending');
        clock.now = 316;
        _rafQueue.forEach(cb => cb());
        await settle();
        assert.equal(_marks.get('myb-page-ready')?.startTime, 316);
    });

    test('a hidden page draws no frames, so it stamps at once', async () => {
        const { markPageReady } = await load('ready-hidden-stamp', { raf: true, hidden: true });
        clock.now = 300;
        markPageReady();
        assert.equal(_marks.get('myb-page-ready')?.startTime, 300);
    });
});

describe('a load nobody was watching records no timings (App Speed review, Oct 2026)', () => {
    test('a page that LOADED hidden — the Calendar\'s release reload — records none of the ordinary metrics', async () => {
        const { recordPageLatency, markPageReady, markMilestone } = await load('hidden-load',
            { hidden: true, nav: { domContentLoadedEventEnd: 900 }, paint: 400 });
        clock.now = 1200;
        markMilestone('rosterSnapshot');
        recordPageLatency('calendar', 'S. Siexample');
        clock.now = 2500;
        markPageReady();
        await settle();
        assert.deepEqual(metrics(), [], 'a hidden page is slowed or frozen by the phone — its times measure the absence');
    });

    test('a page hidden part-way records what came before, and nothing after', async () => {
        const { recordPageLatency, markPageReady } = await load('hidden-mid',
            { nav: { domContentLoadedEventEnd: 700 }, paint: 300 });
        recordPageLatency('calendar', 'S. Siexample');
        setVisibility('hidden', 1000);
        clock.now = 9000;
        markPageReady();                        // stamped while hidden
        setVisibility('visible', 9500);
        await settle();
        assert.ok(metrics().includes('fcp') && metrics().includes('domReady'), 'both landed while somebody watched');
        assert.ok(!metrics().includes('ready'), 'usable came after the page was hidden');
    });

    test('a hide BEFORE the module ran is read back from the browser\'s visibility timeline', async () => {
        const { recordPageLatency, markPageReady } = await load('hidden-early', {
            paint: 30, nav: { domContentLoadedEventEnd: 600 },
            visTimeline: [{ name: 'visible', startTime: 0 }, { name: 'hidden', startTime: 50 }],
        });
        recordPageLatency('calendar', 'S. Siexample');
        clock.now = 800;
        markPageReady();
        await settle();
        assert.deepEqual(metrics(), ['fcp'], 'only the paint at 30ms came before the hide at 50ms');
    });

    test('a Chrome PRERENDER is left out by the same rule', async () => {
        const { recordPageLatency, markPageReady } = await load('prerender',
            { prerendering: true, nav: { domContentLoadedEventEnd: 600 }, paint: 200 });
        recordPageLatency('calendar', 'S. Siexample');
        clock.now = 900;
        markPageReady();
        await settle();
        assert.deepEqual(metrics(), []);
    });
});

describe('time spent typing is not load time (App Speed review, Oct 2026)', () => {
    test('a page that asked somebody to type before it was usable records no `ready`', async () => {
        // The sign-in pages sign in on the page, without a reload: `ready` used to include reading the
        // sign-in card and typing.
        const { recordPageLatency, markPageReady, markAwaitingInput } = await load('typed',
            { nav: { domContentLoadedEventEnd: 700 }, paint: 300 });
        recordPageLatency('calendar', null);
        clock.now = 900;
        markAwaitingInput();
        clock.now = 14000;
        markPageReady();
        await settle();
        assert.ok(!metrics().includes('ready'));
        assert.ok(metrics().includes('fcp') && metrics().includes('domReady'), 'neither can include typing, so both are kept');
    });

    test('a sign-in form that appears AFTER the page was usable does not drop it', async () => {
        const { recordPageLatency, markPageReady, markAwaitingInput } = await load('typed-after');
        recordPageLatency('settings', 'S. Siexample');
        clock.now = 700;
        markPageReady();
        clock.now = 900;
        markAwaitingInput();
        await settle();
        assert.equal(sample('ready')?.bucket, '500ms-1s');
    });

    test('the FIRST request to type is the one that counts', async () => {
        const { recordPageLatency, markPageReady, markAwaitingInput } = await load('typed-first');
        recordPageLatency('calendar', null);
        clock.now = 400;
        markAwaitingInput();
        clock.now = 5000;
        markAwaitingInput();                    // a second card later must not move the gate
        clock.now = 2000;
        markPageReady();
        await settle();
        assert.ok(!metrics().includes('ready'), 'usable at 2s came after the first card at 400ms');
    });

    test('the stored-copy paint is held to the same rule', async () => {
        const { recordPageLatency, markMilestone, markAwaitingInput } = await load('typed-snapshot');
        recordPageLatency('calendar', null);
        clock.now = 300;
        markAwaitingInput();
        clock.now = 600;
        markMilestone('rosterSnapshot');
        await settle();
        assert.ok(!metrics().includes('rosterSnapshot'));
    });
});

describe('sign-in time ends when the page is USABLE, not when the reading runs', () => {
    test('timed from pressing "Sign in" to the `ready` mark', async () => {
        // Pressed 300ms into the load, usable at 2.6s: 2.3s. Ending at the call (500ms in) would
        // have read 200ms — "quick" for a sign-in that kept somebody waiting over two seconds.
        const { recordPageLatency, markPageReady } = await load('login-ready');
        _ss.set(LOGIN_KEY, String(T + 300));
        clock.now = 500;
        recordPageLatency('admin', 'S. Siexample');
        await settle();
        assert.equal(sample('loginTotal'), undefined, 'nothing until the page is usable');
        assert.equal(_ss.has(LOGIN_KEY), false, 'the marker is consumed at once regardless');
        clock.now = 2600;
        markPageReady();
        await settle();
        const login = sample('loginTotal');
        assert.equal(login?.bucket, '1-3s');
        assert.equal(login?.page, 'login', 'one number, not split by destination');
    });

    test('a sign-in whose page was hidden before it was usable is not timed', async () => {
        const { recordPageLatency, markPageReady } = await load('login-hidden');
        _ss.set(LOGIN_KEY, String(T - 200));
        recordPageLatency('admin', 'S. Siexample');
        setVisibility('hidden', 1000);
        clock.now = 30000;
        markPageReady();
        await settle();
        assert.equal(sample('loginTotal'), undefined);
    });

    test('an abandoned marker over two minutes old is ignored', async () => {
        const { recordPageLatency, markPageReady } = await load('login-stale');
        _ss.set(LOGIN_KEY, String(T - 3 * 60 * 1000));
        recordPageLatency('admin', 'S. Siexample');
        clock.now = 800;
        markPageReady();
        await settle();
        assert.equal(sample('loginTotal'), undefined);
    });

    test('no marker, no sign-in sample', async () => {
        const { recordPageLatency, markPageReady } = await load('login-none');
        recordPageLatency('calendar', 'S. Siexample');
        clock.now = 800;
        markPageReady();
        await settle();
        assert.equal(sample('loginTotal'), undefined);
    });
});

describe('after a release — the wait somebody had (App Speed review, Oct 2026)', () => {
    test('a reload watched from its start records `readyUpdate` BESIDE `ready`, from the same reading', async () => {
        const { recordPageLatency, markPageReady } = await load('rel-visible', { standalone: true, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' });
        _ss.set(SW_KEY, String(T - 150));
        recordPageLatency('admin', 'S. Siexample');
        clock.now = 1800;
        markPageReady();
        await settle();
        const ready = sample('ready'), upd = sample('readyUpdate');
        assert.ok(ready && upd);
        for (const k of ['bucket', 'page', 'mode', 'device']) assert.equal(upd[k], ready[k], k);
        assert.equal(upd.mode, 'standalone');
        assert.equal(upd.device, 'ios', 'the kind of device, from the user agent');
    });

    test('a reload that ran while HIDDEN is timed from the member coming back — minutes later', async () => {
        // The marker is compared with when the load STARTED. The old "within a minute of the reading"
        // check dropped the label from exactly these loads, which stay frozen until the member returns.
        const { recordPageLatency, markPageReady } = await load('rel-hidden', { hidden: true });
        _ss.set(SW_KEY, String(T - 200));
        recordPageLatency('calendar', 'S. Siexample');
        setVisibility('visible', 300000);       // five minutes away
        clock.now = 300400;
        markPageReady();
        await settle();
        assert.equal(sample('readyUpdate')?.bucket, 'lt500ms', '400ms after they came back');
        assert.equal(sample('ready'), undefined, 'not an ordinary open: nobody watched it load');
    });

    test('ready before they came back is a token instant — the fastest band', async () => {
        const { recordPageLatency, markPageReady } = await load('rel-hidden-ready', { hidden: true });
        _ss.set(SW_KEY, String(T - 100));
        recordPageLatency('calendar', 'S. Siexample');
        clock.now = 2000;
        markPageReady();                        // stamped while hidden
        setVisibility('visible', 120000);
        await settle();
        assert.equal(sample('readyUpdate')?.bucket, 'lt500ms');
    });

    test('leaving again before it was usable leaves no wait to report', async () => {
        const { recordPageLatency, markPageReady } = await load('rel-left', { hidden: true });
        _ss.set(SW_KEY, String(T - 100));
        recordPageLatency('calendar', 'S. Siexample');
        setVisibility('visible', 1000);
        setVisibility('hidden', 1500);
        clock.now = 3000;
        markPageReady();
        await settle();
        assert.equal(sample('readyUpdate'), undefined);
    });

    test('typing before it was usable leaves no wait to report either', async () => {
        const { recordPageLatency, markPageReady, markAwaitingInput } = await load('rel-typed', { hidden: true });
        _ss.set(SW_KEY, String(T - 100));
        recordPageLatency('calendar', null);
        setVisibility('visible', 1000);
        clock.now = 1100;
        markAwaitingInput();
        clock.now = 9000;
        markPageReady();
        await settle();
        assert.equal(sample('readyUpdate'), undefined);
    });

    test('a marker written well before this load started is refused — the declined-confirm case', async () => {
        const { recordPageLatency, markPageReady } = await load('rel-stale');
        _ss.set(SW_KEY, String(T - 11 * 1000));
        recordPageLatency('calendar', 'S. Siexample');
        clock.now = 900;
        markPageReady();
        await settle();
        assert.ok(metrics().includes('ready'));
        assert.ok(!metrics().includes('readyUpdate'));
        assert.equal(_ss.has(SW_KEY), false, 'cleared, not left to go on being refused');
    });

    test('a marker from AFTER the load started is refused, beyond a second of clock slack', async () => {
        let mod = await load('rel-future');
        _ss.set(SW_KEY, String(T + 5000));
        mod.recordPageLatency('calendar', 'S. Siexample');
        clock.now = 900;
        mod.markPageReady();
        await settle();
        assert.ok(!metrics().includes('readyUpdate'));

        mod = await load('rel-skew');
        _ss.set(SW_KEY, String(T + 500));
        mod.recordPageLatency('calendar', 'S. Siexample');
        clock.now = 900;
        mod.markPageReady();
        await settle();
        assert.ok(metrics().includes('readyUpdate'), 'half a second of skew between the two clocks is allowed');
    });

    test('no marker, no `readyUpdate`; and the marker is one-shot', async () => {
        const { recordPageLatency, markPageReady } = await load('rel-none');
        recordPageLatency('calendar', 'S. Siexample');
        clock.now = 900;
        markPageReady();
        await settle();
        assert.ok(!metrics().includes('readyUpdate'));

        const mod = await load('rel-oneshot');
        _ss.set(SW_KEY, String(T - 100));
        mod.recordPageLatency('calendar', 'S. Siexample');
        assert.equal(_ss.has(SW_KEY), false, 'consumed by the load it labels');
    });

    test('the answer is SHARED: the usage counter asking first does not take the label from App Speed (v25.00)', async () => {
        // recordUsage runs before recordPageLatency on every page, and since v25.00 it asks too — it
        // does not count a release reload as a page view. The marker can be consumed once; the answer
        // has to survive for the second reader, or every release reload loses its `readyUpdate`.
        const mod = await load('rel-shared');
        _ss.set(SW_KEY, String(T - 100));
        assert.equal(mod.loadFollowedRelease(), true, 'the usage counter asks first');
        assert.equal(_ss.has(SW_KEY), false, 'and the marker is gone');
        assert.equal(mod.loadFollowedRelease(), true, 'the answer is remembered for the load');
        mod.recordPageLatency('calendar', 'S. Siexample');
        clock.now = 900;
        mod.markPageReady();
        await settle();
        assert.ok(metrics().includes('readyUpdate'), 'App Speed still labels the release');
    });

    test('no marker: neither reader sees a release', async () => {
        const mod = await load('rel-shared-none');
        assert.equal(mod.loadFollowedRelease(), false);
        _ss.set(SW_KEY, String(T - 100));   // written AFTER the answer was settled — a later load's
        assert.equal(mod.loadFollowedRelease(), false, 'settled once per load');
    });
});

describe('the stored-copy paint (`rosterSnapshot`, v24.85)', () => {
    test('a paint marked before the reading ran is recorded', async () => {
        const { recordPageLatency, markMilestone } = await load('snap-hit');
        clock.now = 350;
        markMilestone('rosterSnapshot');
        recordPageLatency('calendar', 'S. Siexample');
        await settle();
        assert.equal(sample('rosterSnapshot')?.bucket, 'lt500ms');
    });

    test('an open with no stored copy has no such moment', async () => {
        const { recordPageLatency } = await load('snap-miss');
        recordPageLatency('calendar', 'S. Siexample');
        await settle();
        assert.ok(!metrics().includes('rosterSnapshot'));
    });

    test('the retired rungs cannot be marked any more', async () => {
        const { recordPageLatency, markMilestone } = await load('snap-retired');
        recordPageLatency('calendar', 'S. Siexample');
        for (const id of ['authBoot', 'access', 'rosterCached', 'rosterLive']) markMilestone(/** @type {any} */ (id));
        await settle();
        assert.deepEqual(metrics(), []);
    });
});

describe('code loaded and first paint', () => {
    test('`domReady` read too early waits for the event rather than being dropped', async () => {
        // The fastest opens of all lost the metric: called from inside the boot, the field still read 0.
        const nav = { domContentLoadedEventEnd: 0 };
        const { recordPageLatency } = await load('dcl-wait', { nav, readyState: 'loading' });
        recordPageLatency('calendar', 'S. Siexample');
        await settle();
        assert.ok(!metrics().includes('domReady'));
        nav.domContentLoadedEventEnd = 420;
        (_docListeners.DOMContentLoaded || []).forEach(f => f());
        await settle();
        assert.equal(sample('domReady')?.bucket, 'lt500ms');
    });

    test('a first paint after the page was hidden is not recorded', async () => {
        const { recordPageLatency } = await load('fcp-hidden', {
            paint: 900, visTimeline: [{ name: 'hidden', startTime: 400 }],
        });
        recordPageLatency('calendar', 'S. Siexample');
        await settle();
        assert.ok(!metrics().includes('fcp'));
    });
});

describe('the retired metrics are never written (App Speed review, Oct 2026)', () => {
    test('a full Calendar open writes only the six the card reads', async () => {
        // Navigation Timing carrying everything the boot phases and ttfb were read from, a source
        // passed to markPageReady the old way, and a release marker: none of the retired names may come back.
        const { recordPageLatency, markPageReady, markMilestone } = await load('retired', {
            nav: { responseStart: 220, domContentLoadedEventEnd: 700, workerStart: 40 }, paint: 300,
        });
        _ss.set(LOGIN_KEY, String(T + 100));
        _ss.set(SW_KEY, String(T - 50));
        _marks.set('myb-sdk-ready', { name: 'myb-sdk-ready', startTime: 500 });
        clock.now = 600;
        markMilestone('rosterSnapshot');
        recordPageLatency('calendar', 'S. Siexample');
        clock.now = 1500;
        /** @type {any} */ (markPageReady)('cached');
        await settle();
        assert.deepEqual([...new Set(metrics())].sort(),
            ['domReady', 'fcp', 'loginTotal', 'ready', 'readyUpdate', 'rosterSnapshot']);
    });
});

// ── AN OPEN NOBODY STAYED FOR (App Speed, 20 Dec 2026) ──────────────────────────────────────────────
// `ready` sees only the opens somebody waited for, so a page slow enough to be abandoned looked no worse the
// slower it got. These pin the other side: an open watched from its start and left before it was usable is
// counted, timed to the leaving — and not one that was usable, never watched, or had asked somebody to type.
describe('an open left before it was usable (`leftBeforeReady`)', () => {
    test('a watched open hidden before it was usable is counted, timed to the hide, and sent at once', async () => {
        const { recordPageLatency } = await load('left-hide');
        recordPageLatency('calendar', 'S. Siexample');
        setVisibility('hidden', 4200);
        await settle();
        const s = sample('leftBeforeReady');
        assert.deepEqual([s?.bucket, s?.page], ['3-8s', 'calendar'], 'how long they had waited, and where');
        assert.equal(s?.flush, true, 'this is the moment a page is most likely to go: the write cannot wait for the batch');
    });

    test('left BEFORE the reading ran (it waits on the session), and still gone: counted at its first hide', async () => {
        const { recordPageLatency } = await load('left-before-reading');
        setVisibility('hidden', 1500);
        recordPageLatency('calendar', 'S. Siexample');
        await settle();
        assert.equal(sample('leftBeforeReady')?.bucket, '1-3s');
    });

    test('counted ONCE: a second hide, after coming back, adds nothing', async () => {
        const { recordPageLatency } = await load('left-once');
        recordPageLatency('calendar', 'S. Siexample');
        setVisibility('hidden', 1200); setVisibility('visible', 2000); setVisibility('hidden', 9000);
        await settle();
        assert.equal(_samples.filter(s => s.metric === 'leftBeforeReady').length, 1);
    });

    // Some engines unload a page on a same-tab link without hiding it first, so `pagehide` is a leaving in its own right.
    test('a page that unloads without ever being hidden is a leaving too, and only one', async () => {
        const { recordPageLatency } = await load('left-pagehide');
        recordPageLatency('calendar', 'S. Siexample');
        clock.now = 3500;
        assert.ok(_winListeners.pagehide?.length, 'nothing listens for the page going');
        _winListeners.pagehide.forEach(f => f());
        setVisibility('hidden', 3600);          // an engine that does both must not count it twice
        await settle();
        assert.deepEqual(_samples.filter(s => s.metric === 'leftBeforeReady').map(s => [s.page, s.bucket, s.flush]), [['calendar', '3-8s', true]]);
    });

    /** Opens that are NOT a leaving: [why, load env, what happens]. */
    const NOT_LEFT = /** @type {const} */ ([
        ['it WAS usable, however it ends', {}, (/** @type {any} */ m) => {
            m.recordPageLatency('calendar', 'S. Siexample'); clock.now = 900; m.markPageReady(); setVisibility('hidden', 5000); }],
        ['it loaded hidden: nobody was waiting', { hidden: true }, (/** @type {any} */ m) => {
            m.recordPageLatency('calendar', 'S. Siexample'); setVisibility('visible', 2000); setVisibility('hidden', 6000); }],
        ['it had asked somebody to type: they left a form, not a slow page', {}, (/** @type {any} */ m) => {
            m.recordPageLatency('calendar', 'S. Siexample'); clock.now = 800; m.markAwaitingInput(); setVisibility('hidden', 30000); }],
        ['hidden before the reading ran but back by then: come back to', {}, (/** @type {any} */ m) => {
            setVisibility('hidden', 300); setVisibility('visible', 900); m.recordPageLatency('calendar', 'S. Siexample');
            setVisibility('hidden', 7000); }],
        ["it is the admin's own", {}, (/** @type {any} */ m) => {
            m.recordPageLatency('calendar', 'G. Miller'); setVisibility('hidden', 4000); }],
    ]);
    NOT_LEFT.forEach(([why, env, run], i) => test(`not counted: ${why}`, async () => {
        run(await load(`left-not-${i}`, env));
        await settle();
        assert.ok(!metrics().includes('leftBeforeReady'), metrics().join());
    }));
});

// ── A DOCUMENT OPEN (App Speed, 20 Dec 2026) ─────────────────────────────────────────────────────────
// Timed from the tap — or, for a notification that opened the app, from the start of the load — until the
// reader has the document. Settled ONCE, by the viewer, with the outcome; the rules are the page's: watched
// throughout, nobody asked to type in between, never the admin.
describe('a document open (`startDocTiming`)', () => {
    test('shown: `docOpen` under the document\'s id, timed from the tap', async () => {
        const { startDocTiming } = await load('doc-shown');
        clock.now = 10_000;
        const t = startDocTiming('huddle', 'S. Siexample');
        clock.now = 11_400; t.shown();
        assert.deepEqual(_samples.map(s => [s.page, s.metric, s.bucket]), [['huddle', 'docOpen', '1-3s']]);
    });

    test('from a notification that opened the app, the wait runs from the start of the load', async () => {
        const { startDocTiming } = await load('doc-cold');
        clock.now = 2500;
        const t = startDocTiming('circular', 'S. Siexample', { fromLoad: true });
        clock.now = 3600; t.shown();
        assert.equal(sample('docOpen')?.bucket, '3-8s');
    });

    test('failed and closed are their own outcomes, and are sent at once', async () => {
        const { startDocTiming } = await load('doc-outcomes');
        const a = startDocTiming('newsletter', 'S. Siexample');
        clock.now = 9000; a.failed();
        const b = startDocTiming('huddle', 'S. Siexample');
        clock.now = 9400; b.closed();
        assert.deepEqual(_samples.map(s => [s.page, s.metric, s.bucket, s.flush]),
            [['newsletter', 'docFailed', 'over8s', true], ['huddle', 'docLeft', 'lt500ms', true]]);
    });

    test('settled once: a later outcome, or a cancel, adds nothing; a cancelled one records nothing', async () => {
        const { startDocTiming } = await load('doc-once');
        const a = startDocTiming('huddle', 'S. Siexample');
        clock.now = 300; a.shown(); a.failed(); a.closed();
        const b = startDocTiming('huddle', 'S. Siexample');
        b.cancel(); clock.now = 600; b.shown();
        assert.deepEqual(metrics(), ['docOpen']);
    });

    test('leaving the page before it appeared is `docLeft`, timed to the leaving', async () => {
        const { startDocTiming } = await load('doc-hide');
        clock.now = 1000;
        startDocTiming('huddle', 'S. Siexample');
        setVisibility('hidden', 4500);
        assert.equal(sample('docLeft')?.bucket, '3-8s');
    });

    test('a sign-in long BEFORE the tap does not stop a later open being timed', async () => {
        const { startDocTiming, markAwaitingInput } = await load('doc-typed-before');
        clock.now = 400; markAwaitingInput();
        clock.now = 50_000;
        const t = startDocTiming('circular', 'S. Siexample');
        clock.now = 50_600; t.shown();
        assert.equal(sample('docOpen')?.bucket, '500ms-1s');
    });

    /** Opens that are NOT timed: [why, load env, what happens]. */
    const NOT_TIMED = /** @type {const} */ ([
        ['hidden in between and back: the reading is a frozen tab', {}, (/** @type {any} */ m) => {
            clock.now = 1000; const t = m.startDocTiming('huddle', 'S. Siexample');
            setVisibility('hidden', 1500);
            _samples.length = 0;   // the leaving itself was counted, as `docLeft`; what matters is what follows
            setVisibility('visible', 60_000); clock.now = 60_200; t.shown(); }],
        ['the page loaded hidden', { hidden: true }, (/** @type {any} */ m) => {
            m.startDocTiming('huddle', 'S. Siexample', { fromLoad: true }).shown(); }],
        ['a sign-in came between the tap and the document: a person, not the document', {}, (/** @type {any} */ m) => {
            const t = m.startDocTiming('circular', 'S. Siexample', { fromLoad: true });
            clock.now = 400; m.markAwaitingInput(); clock.now = 30_000; t.shown(); }],
        ["it is the admin's own", {}, (/** @type {any} */ m) => {
            const t = m.startDocTiming('huddle', 'G. Miller'); clock.now = 700; t.shown(); }],
    ]);
    NOT_TIMED.forEach(([why, env, run], i) => test(`not timed: ${why}`, async () => {
        run(await load(`doc-not-${i}`, env));
        assert.deepEqual(metrics(), []);
    }));
});
