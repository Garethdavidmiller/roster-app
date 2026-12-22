// @ts-check
// @lane hygiene
// sw-internals.test.mjs — unit tests for the PURE helper functions inside service-worker.js.
//
// service-worker.js is a CLASSIC service worker (registered without { type: 'module' } — see
// sw-register.js), so it cannot `import` an ES module and its helpers cannot be imported here the
// normal way. Physically extracting them into an importable module would require an
// `importScripts('./…')` change to the SW, whose real-worker load behaviour cannot be verified in
// this test environment (the e2e suite blocks the service worker) — a change to the highest-outage-
// risk file with no way to prove it here.
//
// So the WHOLE worker is evaluated, as a browser evaluates it, in a `vm` context with a stand-in
// `self` and Cache Storage (the sw-fetch-doc.test.mjs and sw-lifecycle.test.mjs pattern), and each
// helper is read off that context by name: a top-level function declaration in a classic script is
// a global. Until 25 Nov 2026 each helper was sliced out of the source text by brace-matching and run
// through `new Function` — a copy of the function, which broke on any move of code and could not see
// a helper that leant on anything else in the file. A rename now fails at the lookup below.
//
// Covers: _appCacheVersion + compareAppCacheDesc (the v16.86 cross-version cache sort — previously
// only exercised by a one-off render check), ctSafe (content-type guard), unredirect (redirect strip).
// Part of test:hygiene (no mocks).

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const ROOT = fileURLToPath(REPO_ROOT_URL);
const SW = readFileSync(join(ROOT, 'service-worker.js'), 'utf8');

/**
 * The real service worker, evaluated whole in a sandbox that never fires an event, and the named
 * top-level functions read off it. The start-up re-check opens a cache, so Cache Storage answers
 * with an empty cache rather than throwing.
 * @param {string[]} names
 * @returns {Record<string, any>}
 */
function swFunctions(names) {
    const emptyCache = { match: async () => undefined, put: async () => {}, keys: async () => [], delete: async () => false };
    const ctx = {
        self: { registration: { scope: 'https://myb-roster.web.app/', navigationPreload: null },
                location: { origin: 'https://myb-roster.web.app' },
                addEventListener() {}, skipWaiting() {}, clients: { claim: async () => {} } },
        caches: { open: async () => emptyCache, keys: async () => [], delete: async () => false, match: async () => undefined },
        // The warm-up the empty cache starts never settles and arms no timer, so nothing it does can
        // outlive this file or reach a helper under test.
        fetch: () => new Promise(() => {}), setTimeout: () => 0, clearTimeout() {},
        console: { log() {}, warn() {}, error() {} },
        Request, Response, Headers, URL, AbortController, Promise,
    };
    vm.createContext(ctx);
    vm.runInContext(SW, ctx, { filename: 'service-worker.js' });
    /** @type {Record<string, any>} */ const found = {};
    for (const n of names) {
        found[n] = vm.runInContext(`typeof ${n} === 'function' ? ${n} : undefined`, ctx);
        assert.equal(typeof found[n], 'function', `service-worker.js no longer defines function ${n}() — update this test`);
    }
    return found;
}

const SW_FNS = swFunctions(['_appCacheVersion', 'compareAppCacheDesc', 'ctSafe', 'unredirect', 'isOlderVersion']);
const { compareAppCacheDesc, ctSafe, unredirect, isOlderVersion } = SW_FNS;
/** The sandbox's arrays are another realm's, which deepEqual tells apart from this one's, so the pair
 *  is copied into an ordinary array before it is compared. @param {string} name */
const _appCacheVersion = (name) => [...SW_FNS._appCacheVersion(name)];

// A minimal Response-like stub for ctSafe (it only reads headers.get). @param {string|null} ct
const resWithCt = (ct) => ({ headers: { get: () => ct } });

describe('_appCacheVersion', () => {
    test('parses a normal name; a missing minor is 0 and a garbage suffix [0,0], never NaN', () => {
        assert.deepEqual(_appCacheVersion('myb-roster-v16.85'), [16, 85], 'parses a normal cache name to [major, minor]');
        assert.deepEqual(_appCacheVersion('myb-roster-v16'), [16, 0], 'a missing minor defaults to 0 (never NaN)');
        assert.deepEqual(_appCacheVersion('myb-roster-vXYZ'), [0, 0], 'a garbage suffix yields [0,0], never NaN (comparator safety)');
    });
    test('parses a two-digit minor and a .00 minor', () => {
        assert.deepEqual(_appCacheVersion('myb-roster-v17.00'), [17, 0]);
        assert.deepEqual(_appCacheVersion('myb-roster-v16.09'), [16, 9]);
    });
});

describe('compareAppCacheDesc', () => {
    test('sorts real (two-digit-minor) app caches NEWEST-first', () => {
        const names = ['myb-roster-v16.84', 'myb-roster-v17.00', 'myb-roster-v16.85', 'myb-roster-v16.99'];
        assert.deepEqual(
            [...names].sort(compareAppCacheDesc),
            ['myb-roster-v17.00', 'myb-roster-v16.99', 'myb-roster-v16.85', 'myb-roster-v16.84'],
            'major dominates; within 16.x the two-digit minor descends',
        );
    });
    test('major version dominates the minor', () => {
        assert.ok(compareAppCacheDesc('myb-roster-v17.00', 'myb-roster-v16.99') < 0, 'v17.00 sorts before v16.99');
    });
    test('minor compares as an INTEGER — a one-digit minor sorts below a larger two-digit one', () => {
        // Real cache names are always X.YY (2-digit minor from the bump script), so this never occurs
        // in practice; the test pins the documented integer-minor behaviour: 84 > 9, so v16.9 < v16.84.
        assert.ok(compareAppCacheDesc('myb-roster-v16.84', 'myb-roster-v16.9') < 0);
    });
    test('never returns NaN (which would corrupt the sort) even for malformed names', () => {
        const r = compareAppCacheDesc('myb-roster-vXYZ', 'myb-roster-v16.85');
        assert.ok(Number.isFinite(r), `comparator returned ${r}`);
    });
    test('equal versions compare as 0 (stable)', () => {
        assert.equal(compareAppCacheDesc('myb-roster-v16.85', 'myb-roster-v16.85'), 0);
    });
});

describe('ctSafe', () => {
    test('each asset kind accepts its own content-type and rejects the rest', () => {
        for (const [url, ct, safe, title] of /** @type {[string, string|null, boolean, string][]} */ ([
            ['index.html', 'text/html; charset=utf-8', true, 'an .html asset accepts an html content-type'],
            ['index.html', null, true, 'an .html asset accepts a MISSING content-type (offline-first stub tolerance)'],
            ['index.html', 'application/json', false, 'an .html asset REJECTS a non-html content-type'],
            ['./', null, true, 'the scope root ("./" and "/") is treated as html'],
            ['/', 'text/html', true, 'the scope root ("./" and "/") is treated as html'],
            ['calendar-app.js', 'text/html', false, 'a JS asset REJECTS a text/html body (the interstitial-poisoning guard)'],
            ['calendar-app.js', 'text/javascript', true, 'a JS asset accepts its real JS content-type'],
            ['icon-192.png', null, true, 'a non-html asset accepts a MISSING content-type'],
            // Positive-validation tightening (v17.01, Finding #10): a non-html asset served with a
            // wrong-but-not-html content-type used to slip through (only text/html was rejected).
            ['calendar-app.js', 'application/json', false, 'a JS asset REJECTS a wrong non-html content-type (application/json)'],
            ['purify.es.mjs', 'text/javascript', true, 'an .mjs asset accepts a JS content-type but rejects a JSON one'],
            ['purify.es.mjs', 'application/json', false, 'an .mjs asset accepts a JS content-type but rejects a JSON one'],
            ['index.css', 'text/css', true, 'a CSS asset accepts text/css and rejects a mismatch'],
            ['index.css', 'image/png', false, 'a CSS asset accepts text/css and rejects a mismatch'],
            ['./images/notices/balcombe-street-full.webp', 'image/webp', true, 'a notice photo (.webp) accepts image/webp and rejects a mismatch'],
            ['./images/notices/balcombe-street-full.webp', 'text/plain', false, 'a notice photo (.webp) accepts image/webp and rejects a mismatch'],
            ['./images/notices/balcombe-street-full.webp', 'text/html', false, 'a notice photo (.webp) accepts image/webp and rejects a mismatch'],
            ['icon-192.png', 'image/png', true, 'a PNG accepts image/png and rejects a mismatch'],
            ['icon-192.png', 'text/plain', false, 'a PNG accepts image/png and rejects a mismatch'],
            ['fonts/inter-latin.woff2', 'font/woff2', true, 'a woff2 font accepts font/woff2'],
            ['manifest.json', 'application/manifest+json', true, 'manifest.json accepts application/manifest+json and application/json'],
            ['manifest.json', 'application/json', true, 'manifest.json accepts application/manifest+json and application/json'],
            // A future asset kind must never be silently dropped: only a text/html body is rejected.
            ['data.xml', 'application/xml', true, 'an UNKNOWN extension keeps the lenient reject-only-html rule'],
            ['data.xml', 'text/html', false, 'an UNKNOWN extension keeps the lenient reject-only-html rule'],
        ])) assert.equal(ctSafe(url, resWithCt(ct)), safe, `${title} — ${url} served as ${ct}`);
    });
});

describe('unredirect', () => {
    test('a non-redirected response passes straight through (same object)', () => {
        const res = new Response('x', { status: 200 });
        assert.equal(unredirect(res), res);
    });
    test('a redirected response is re-wrapped as a fresh, non-redirected Response preserving status', () => {
        const orig = new Response('body', { status: 200, statusText: 'OK' });
        Object.defineProperty(orig, 'redirected', { value: true });
        const out = unredirect(orig);
        assert.notEqual(out, orig, 'must be a new Response');
        assert.equal(out.redirected, false, 'the redirected flag is cleared');
        assert.equal(out.status, 200);
    });
});

// ── THE SWEEP DELETES ONLY OLDER CACHES (v25.06, whole-app review) ───────────────────────────────
// The warm-up's sweep used to delete every `myb-roster-v*` cache but its own. An old worker that was
// still re-filling an incomplete cache when the next release installed — the new worker opens its
// cache the moment its script is evaluated — finished, deleted the NEWER cache, and the new worker's
// own sweep then deleted the old one: no app cache left, and an offline launch got the Offline page.
describe('isOlderVersion', () => {
    test('compares dotted numeric versions part by part', () => {
        assert.equal(isOlderVersion('25.05', '25.06'), true);
        assert.equal(isOlderVersion('25.06', '25.05'), false, 'a NEWER version is never older');
        assert.equal(isOlderVersion('25.06', '25.06'), false, 'its own version is not older');
        assert.equal(isOlderVersion('25.09', '25.10'), true, 'numeric, not string order');
        assert.equal(isOlderVersion('24.99', '25.00'), true);
        assert.equal(isOlderVersion('12.18.2', '12.19.0'), true);
        assert.equal(isOlderVersion('12.19.0', '12.19'), false);
    });
    test('an unparseable name is kept, never swept', () => {
        assert.equal(isOlderVersion('test', '25.06'), false);
    });
});

describe('two workers sharing one Cache Storage — the newer cache survives', () => {
    test('an old worker finishing its warm-up late does not delete the next release\'s cache', async () => {
        const OLD = /const APP_VERSION = '([^']+)'/.exec(SW)?.[1] ?? '';
        const [maj, min] = OLD.split('.').map(Number);
        const NEW = `${maj}.${String(min + 1).padStart(2, '0')}`;
        const SW_NEW = SW.replace(`const APP_VERSION = '${OLD}'`, `const APP_VERSION = '${NEW}'`);
        const SCOPE = 'https://myb-roster.web.app/';
        /** @type {Map<string, Map<string, any>>} */ const named = new Map();
        const key = (/** @type {any} */ r) => new URL(typeof r === 'string' ? r : r.url, SCOPE).href;
        const makeCache = (/** @type {Map<string, any>} */ store) => ({
            async match(/** @type {any} */ r) { const v = store.get(key(r)); return v ? v.clone() : undefined; },
            async put(/** @type {any} */ r, /** @type {any} */ res) { store.set(key(r), res); },
            async keys() { return [...store.keys()]; },
        });
        // Every store ever opened, by name: a deleted cache's store is still written through its handle, so this is
        // where a warm-up's completion marker can be seen whatever became of the cache's name.
        /** @type {Array<{ name: string, store: Map<string, any> }>} */ const everOpened = [];
        const caches = {   // a deleted cache's handle keeps working but is unreachable by name (spec)
            async open(/** @type {string} */ n) {
                if (!named.has(n)) { named.set(n, new Map()); everOpened.push({ name: n, store: /** @type {any} */ (named.get(n)) }); }
                return makeCache(/** @type {any} */ (named.get(n)));
            },
            async keys() { return [...named.keys()]; },
            async delete(/** @type {string} */ n) { return named.delete(n); },
            async match(/** @type {any} */ r) { for (const st of named.values()) { const v = await makeCache(st).match(r); if (v) return v; } return undefined; },
        };
        const ct = (/** @type {string} */ u) => /\.m?js$/.test(u) ? 'text/javascript' : u.endsWith('.css') ? 'text/css'
            : (u.endsWith('.html') || u.endsWith('/')) ? 'text/html' : u.endsWith('.json') ? 'application/json'
            : u.endsWith('.png') ? 'image/png' : u.endsWith('.webp') ? 'image/webp' : u.endsWith('.woff2') ? 'font/woff2' : 'text/plain';
        const boot = (/** @type {string} */ src, /** @type {number} */ latencyMs) => {
            const ctx = {
                self: { registration: { scope: SCOPE, navigationPreload: null }, location: { origin: 'https://myb-roster.web.app' },
                        addEventListener() {}, skipWaiting() {}, clients: { claim: async () => {} } },
                caches, setTimeout, clearTimeout, console: { log() {}, warn() {}, error() {} },
                fetch: (/** @type {any} */ req) => new Promise(res => setTimeout(() => {
                    const url = typeof req === 'string' ? req : req.url;
                    res(new Response('x', { status: 200, headers: { 'content-type': ct(url) } }));
                }, latencyMs)),
                Request: class extends Request { constructor(/** @type {any} */ i, /** @type {any} */ o) { super(typeof i === 'string' ? new URL(i, SCOPE).href : i, o); } },
                Response, Headers, URL, AbortController, Promise,
            };
            vm.createContext(ctx);
            vm.runInContext(src, ctx);
        };
        boot(SW, 1);                                   // the old worker wakes with its marker missing
        await new Promise(r => setTimeout(r, 5));
        boot(SW_NEW, 4);                               // the next release installs and opens its cache
        // BOTH warm-ups run to completion: each writes its marker into its own cache as its last act, after its sweep.
        // Awaited, not slept through (test audit, Dec 2026): this was a fixed 1.5 s, and on a loaded machine the two
        // warm-ups (some 500 timed fetches each) took longer, so the test failed on the unchanged worker.
        const MARKER = `${SCOPE}__precache-complete`;
        const warmed = (/** @type {string} */ v) => everOpened.some(c => c.name === `myb-roster-v${v}` && c.store.has(MARKER));
        for (let i = 0; i < 12_000 && !(warmed(OLD) && warmed(NEW)); i++) await new Promise(r => setTimeout(r, 5));
        assert.ok(warmed(OLD) && warmed(NEW), `premise: both warm-ups finished (old ${warmed(OLD)}, new ${warmed(NEW)})`);
        assert.ok(named.has(`myb-roster-v${NEW}`), 'the NEWER cache must still be reachable by name');
        assert.ok(!named.has(`myb-roster-v${OLD}`), 'and the new worker, once complete, sweeps the old');
    });
});

