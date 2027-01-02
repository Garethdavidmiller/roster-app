// @ts-check
// @lane unit
/**
 * calendar-doc-tap.test.mjs — one tap on a document, from its link to the viewer that answers it (calendar-doc-tap.js).
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/calendar-doc-tap.test.mjs
 *
 * The rules asked here of the ONE piece every document's tap goes through; calendar-huddle-viewer.test.mjs and calendar-doc-viewer.test.mjs ask what
 * each viewer then shows. Two copies of these rules were mended one at a time, and the second was missed (1 Jan 2027).
 */
import { test, describe, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { memoryStorage } from '../test-fixtures/memory-storage.mjs';
import { fakeSession, quietFirebase } from './lib/fake-session.mjs';

/** @type {(() => boolean)[]} */ let claims = [];
/** @type {string[]} */ let steps = [];
/** @type {string|null} */ let card = null;
/** What each timing was settled as, by the tap it was for. @type {string[]} */ let timed = [];
/** …and how many are not settled yet. */ let running = 0;
mock.module('../overlay.js', { namedExports: { registerPopInterceptor: (/** @type {() => boolean} */ f) => { claims.push(f); }, suppressNextPop: () => { steps.push('suppress'); }, whenHistorySettled: (/** @type {() => void} */ f) => f() } });
mock.module('../calendar-lock-slot.js', { namedExports: { lockCardId: () => card } });
fakeSession(mock, { name: 'A. Sample' }); quietFirebase(mock);
mock.module('../perf-reporter.js', { namedExports: {
    NO_DOC_TIMING: { shown() {}, failed() {}, closed() {}, cancel() {} },
    startDocTiming: (/** @type {string} */ doc, /** @type {string} */ who, /** @type {{ fromLoad: boolean }} */ { fromLoad }) => {
        const name = `${doc} ${who} from the ${fromLoad ? 'load' : 'tap'}`; let done = false; running++;
        const as = (/** @type {string} */ how) => () => { if (!done) { done = true; running--; timed.push(`${name}: ${how}`); } };
        return { shown: as('shown'), failed: as('failed'), closed: as('closed'), cancel: as('cancel') };
    },
} });
const { followDocTaps } = await import('../calendar-doc-tap.js');

const KEY = 'held';
/** What the viewer was asked to do, in order. @type {string[]} */ let did = [];
/** @type {any} */ let lastTap = null;
/** @type {Record<string, Function[]>} */ let on = {};
/** @type {Map<string, string>} */ let store;
/** The document on the viewer's screen, as it answers `showing`. @type {{ doc: string, counted: boolean, up: boolean }|null} */ let onScreen = null;

beforeEach(() => {
    claims = []; steps = []; card = null; timed = []; running = 0; did = []; lastTap = null; on = {}; onScreen = null;
    /** @type {any} */ (globalThis).window = { location: { hash: '', pathname: '/', search: '?x=1' }, addEventListener: (/** @type {string} */ t, /** @type {Function} */ f) => { (on[t] ||= []).push(f); } };
    /** @type {any} */ (globalThis).history = { replaceState: (/** @type {any} */ _s, /** @type {any} */ _t, /** @type {string} */ url) => { steps.push(`replace ${url}`); window.location.hash = ''; }, back: () => { steps.push('back'); } };
    const m = memoryStorage(); store = m.store; /** @type {any} */ (globalThis).sessionStorage = m.storage;
});

/** A viewer following taps, and the page around it. @param {{ open?: boolean, quiet?: boolean, docs?: string[], hash?: string }} [o] */
function start({ open = false, quiet = false, docs = ['circular', 'newsletter'], hash = '' } = {}) {
    window.location.hash = hash;
    /** @type {((open: boolean) => void)[]} */ const subs = [];
    /** @type {() => void} */ let decide = () => {};
    let has = open;
    const taps = followDocTaps({ docs, heldKey: KEY, quietFromLoad: quiet, accessDecided: new Promise(r => { decide = () => r(undefined); }),
        docAccess: { has: () => has, onChange: (f) => { subs.push(f); return () => {}; } },
        viewer: { open: (doc, tap) => { did.push(`open ${doc}${tap.onPage ? ' on the page' : ''}${tap.counted ? ' counted' : ''}`); lastTap = tap; }, say: (doc, why) => { did.push(`${why} ${doc}`); },
            showing: () => onScreen, shut: () => { did.push('shut'); }, opened: () => { did.push('opened'); } } });
    return { taps, gate(/** @type {boolean} */ v) { has = v; for (const f of subs) f(v); }, async decide() { decide(); await new Promise(r => setImmediate(r)); },
        tap(/** @type {string} */ doc) { window.location.hash = `#${doc}`; for (const f of on.hashchange) f(); }, unload() { for (const f of on.pagehide) f(); return (store.get(KEY) ?? '').split('|')[1] ?? null; } };
}
/** What was done since the last look. */ const since = () => did.splice(0);

describe('shut, a tap reads nothing and is answered', () => {
    test('no answer yet: “not yet”, never a sign-in, however long; then the refusal says so', async () => {
        const p = start();
        p.tap('circular');
        assert.deepEqual(since(), ['waiting circular']);
        await p.decide();
        assert.deepEqual(since(), ['locked circular']);
        p.tap('newsletter');
        assert.deepEqual(since(), ['locked newsletter'], 'answered by now');
    });
    test('gone to the sign-in card themselves, they are told it is what unlocks it', () => {
        const p = start(); card = 'calendarLock';
        p.tap('circular');
        assert.deepEqual(since(), ['locked circular']);
    });
    test('the tap that opened the app says “not yet” too, or nothing at all where the viewer is quiet; and the refusal is said either way', async () => {
        for (const [quiet, said] of /** @type {[boolean, string[]][]} */ ([[false, ['waiting circular']], [true, []]])) {
            const p = start({ hash: '#circular', quiet });
            assert.deepEqual(since(), said);
            await p.decide();
            assert.deepEqual(since(), ['locked circular']);
        }
    });
    test('quiet is for the tap that opened the app, never for one made on the page', () => {
        const p = start({ quiet: true });
        p.tap('circular');
        assert.deepEqual(since(), ['waiting circular']);
    });
});

describe('the grant finishes the tap, once', () => {
    test('whatever it was told, the viewer’s own start after it; and a second grant opens nothing', async () => {
        for (const refused of [false, true]) {
            const p = start();
            p.tap('circular'); if (refused) await p.decide();
            since();
            p.gate(true);
            assert.deepEqual(since(), ['open circular', 'opened'], String(refused));
            p.gate(false); since(); p.gate(true);
            assert.deepEqual(since(), ['opened']);
        }
    });
    test('the decision landing after the grant says nothing', async () => {
        const p = start({ hash: '#circular', quiet: true });
        p.gate(true); since();
        await p.decide();
        assert.deepEqual(since(), []);
    });
    test('with the documents open a tap goes straight to the viewer, made on the page or the one that opened it', () => {
        const p = start({ open: true, hash: '#newsletter' });
        p.tap('circular');
        assert.deepEqual(since(), ['open newsletter', 'open circular on the page']);
    });
    test('a newer tap replaces the older', () => {
        const p = start();
        p.tap('circular'); p.tap('newsletter'); since();
        p.gate(true);
        assert.deepEqual(since(), ['open newsletter', 'opened']);
    });
    test('Try again is a tap like any other: shut by then, it says what unlocks it', async () => {
        const p = start({ open: true }); await p.decide();
        p.taps.again('circular'); p.taps.again('circular', true);
        assert.deepEqual(since(), ['open circular on the page', 'open circular on the page counted']);
        p.gate(false); since();
        p.taps.again('circular', true);
        assert.deepEqual(since(), ['locked circular']);
        p.gate(true);
        assert.deepEqual(since(), ['open circular counted', 'opened']);
    });
});

describe('closing the message', () => {
    test('“not yet” closed is given up; “sign in” closed is kept, as closing it is the way to the form', async () => {
        const p = start();
        p.tap('circular'); p.taps.closed(); since();
        await p.decide(); p.gate(true);
        assert.deepEqual(since(), ['opened'], 'opened over whatever they went back to');
        p.gate(false); p.tap('circular'); p.taps.closed(); since();
        p.gate(true);
        assert.deepEqual(since(), ['open circular', 'opened']);
    });
});

describe('a lock', () => {
    test('takes down what is on screen, stops what is running FIRST, and the grant brings it back with its own count', async () => {
        const p = start({ open: true });
        p.tap('circular'); since();
        onScreen = { doc: 'circular', counted: true, up: true };
        p.gate(false);
        assert.deepEqual(since(), ['shut', 'locked circular']);
        await p.decide();
        assert.deepEqual(since(), [], 'said already, and not again by the decision');
        p.gate(true);
        assert.deepEqual(since(), ['open circular counted', 'opened']);
    });
    test('a document on its way, with no viewer up, is held without a word', () => {
        const p = start({ open: true });
        onScreen = { doc: 'circular', counted: false, up: false };
        p.gate(false);
        assert.deepEqual(since(), ['shut']);
        p.gate(true);
        assert.deepEqual(since(), ['open circular', 'opened']);
    });
    test('with nothing open, nothing is held', () => {
        const p = start({ open: true });
        p.gate(false); since();
        assert.equal(p.unload(), null);
        p.gate(true);
        assert.deepEqual(since(), ['opened']);
    });
});

describe('carried across the sign-in’s reload', () => {
    test('a held tap is written down with its count, read once, and finished by the grant', () => {
        const p = start();
        p.tap('circular');
        assert.equal(p.unload(), 'circular');
        const q = start({ docs: ['circular'] });
        assert.equal(store.has(KEY), false);
        since(); q.gate(true);
        assert.deepEqual(since(), ['open circular', 'opened']);
        onScreen = { doc: 'circular', counted: true, up: true }; q.gate(false);
        assert.equal(q.unload(), 'circular:counted');
        const r = start(); since(); r.gate(true);
        assert.deepEqual(since(), ['open circular counted', 'opened']);
    });
    // An answer can take 10.5 seconds on a slow line, and a limit of 8 once dropped the tap. Asked of each viewer until they shared this (v31.94).
    test('however slow the answer, the grant finishes it', (t) => {
        t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
        start().tap('circular'); on.pagehide[0]();
        const p = start(); since();
        t.mock.timers.tick(60_000);
        p.gate(true);
        assert.deepEqual(since(), ['open circular', 'opened']);
    });
    test('refused, it was some other reload: dropped without a word, and a later sign-in opens nothing', async () => {
        start().tap('circular'); on.pagehide[0](); since();
        const p = start(); await p.decide(); p.gate(true);
        assert.deepEqual(since(), ['opened']);
    });
    test('the documents open already, it opens at once; the link the page opened on comes before it; another viewer’s is not taken', () => {
        const put = (/** @type {string} */ v) => store.set(KEY, `${Date.now()}|${v}`);
        put('circular:counted'); start({ open: true });
        assert.deepEqual(since(), ['open circular counted']);
        put('circular'); start({ open: true, hash: '#newsletter' });
        assert.deepEqual(since(), ['open newsletter']);
        for (const other of ['huddle', '', 'constructor']) { put(other); const p = start({ open: true }); p.gate(false); p.gate(true); assert.deepEqual(since(), ['shut', 'opened'], other); }
    });
});

test('a Huddle tap carried by the version before this one is still opened, with its count', () => {
    for (const [was, now] of [['1', 'open huddle'], ['0', 'open huddle counted']]) {
        store.set(KEY, `${Date.now()}|${was}`); start({ open: true, docs: ['huddle'] });
        assert.deepEqual(since(), [now]);
        store.set(KEY, `${Date.now()}|${was}`); start({ open: true });
        assert.deepEqual(since(), [], 'the other viewer never wrote one');
    }
});

describe('a tap is not a Back press, and leaves nothing behind it', () => {
    test('its own pop is claimed and its entry taken off; the page’s own entry is rewritten in place', () => {
        const p = start({ hash: '#circular' });
        assert.deepEqual(steps.splice(0), ['replace /?x=1']);
        assert.equal(claims[0](), false);
        p.tap('circular');
        assert.equal(claims[0](), true);
        assert.deepEqual(steps, ['back', 'suppress']);
        window.location.hash = '#huddle';
        assert.equal(claims[0](), false, 'another viewer’s');
        since(); for (const f of on.hashchange) f();
        assert.deepEqual(since(), []);
    });
});

describe('the App Speed timing', () => {
    test('a tap that opened the app is timed from the load, quiet or told to wait; one a lock held is timed from the grant', async () => {
        for (const quiet of [true, false]) {
            const p = start({ hash: '#circular', quiet });
            p.gate(true); lastTap.timing.shown();
            assert.deepEqual([timed.splice(0), running], [['circular A. Sample from the load: shown'], 0], `${quiet}: one left running is “left before it came” when the page goes`);
        }
        const r = start({ hash: '#circular', quiet: true }); await r.decide(); timed = [];
        r.gate(true); lastTap.timing.shown();
        assert.deepEqual(timed.splice(0), ['circular A. Sample from the load: shown'], 'refused first: its own timing is over, and another begins');
        const p = start(); await p.decide();
        p.tap('circular'); p.gate(true); lastTap.timing.failed();
        assert.deepEqual(timed.splice(0), ['circular A. Sample from the tap: failed']);
    });
    test('closed, it was given up; a newer tap, a lock and a refusal are nobody’s slowness', async () => {
        const p = start({ open: true });
        p.tap('circular'); p.taps.closed();
        p.tap('circular'); p.tap('newsletter');
        onScreen = { doc: 'newsletter', counted: false, up: true }; p.gate(false);
        assert.deepEqual(timed.splice(0), ['circular A. Sample from the tap: closed', 'circular A. Sample from the tap: cancel', 'newsletter A. Sample from the tap: cancel']);
        for (const end of [(/** @type {any} */ q) => q.decide(), (/** @type {any} */ q) => q.tap('circular')]) {   // refused; or tapped again on the page
            const q = start({ hash: '#circular', quiet: true }); await end(q);
            assert.deepEqual(timed.splice(0), ['circular A. Sample from the load: cancel']);
        }
    });
});
