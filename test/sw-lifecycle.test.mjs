// @ts-check
// @lane hygiene
// sw-lifecycle.test.mjs — the service worker's UPDATE steps, run as the real worker script.
//
// What a broken update step costs, and nothing else sees (the weekly offline lane has one fresh cache and every fetch
// succeeds):
//   1. install waiting for the whole precache          (every update held behind it)
//   2. the precache moved inside activate's waitUntil  (every request of the reloaded page queued)
//   3. old caches deleted after a PARTIAL warm-up      (the transition fallback thrown away)
//   4. the completion marker written after a partial   (the missing files are never retried)
//   5. a page served from ANY version's cache          (an old release's HTML over new modules)
//   6. the fallback looked up oldest-first             (the same, on the offline path)
//
// The WHOLE of service-worker.js is evaluated in a vm context whose `self`, `caches` and `fetch` this file controls, as
// sw-fetch-doc.test.mjs does. Nothing is copied out of the worker.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';
import v8 from 'node:v8';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

// A garbage collection on demand, without a command-line flag (the runner passes none): turning the
// flag on in-process and reading `gc` from a fresh context is Node's documented route to it.
v8.setFlagsFromString('--expose-gc');
const collectGarbage = /** @type {() => void} */ (vm.runInNewContext('gc'));

const ROOT = fileURLToPath(REPO_ROOT_URL);
const SW_SRC = readFileSync(join(ROOT, 'service-worker.js'), 'utf8');
const ORIGIN = 'https://myb-roster.web.app';
const SCOPE = `${ORIGIN}/`;
const VERSION = /const APP_VERSION = '([^']+)'/.exec(SW_SRC)?.[1];
const CACHE = `myb-roster-v${VERSION}`;
const OLD_CACHE = 'myb-roster-v1.00';
const MARKER = `${ORIGIN}/__precache-complete`;
/** Worker timers run this much faster, so a 30 s fetch timeout costs 300 ms of test time. */
const SPEED = 100;

/** In-memory Cache Storage keyed by absolute URL, with `delete`. With `readBodies`, `put` reads the
 *  whole body before it resolves, as the real Cache API does — so a body that never ends hangs it.
 *  @param {Record<string, Record<string, string>>} seed @param {boolean} [readBodies] */
function makeCaches(seed, readBodies = false) {
    /** @type {Map<string, Map<string, Response>>} */
    const stores = new Map();
    const key = (/** @type {any} */ req, ignoreSearch = false) => {
        const u = new URL(typeof req === 'string' ? req : req.url, SCOPE);
        if (ignoreSearch) u.search = '';
        return u.href;
    };
    const cacheFor = (/** @type {string} */ name) => {
        if (!stores.has(name)) stores.set(name, new Map());
        const m = /** @type {Map<string, Response>} */ (stores.get(name));
        return {
            async match(/** @type {any} */ req, /** @type {any} */ opts) {
                const hit = m.get(key(req));
                if (hit) return hit.clone();
                if (opts?.ignoreSearch) for (const [k, v] of m) if (key(k, true) === key(req, true)) return v.clone();
                return undefined;
            },
            async put(/** @type {any} */ req, /** @type {Response} */ res) {
                m.set(key(req), readBodies ? new Response(await res.arrayBuffer(), { status: res.status, headers: res.headers }) : res);
            },
            async keys() { return [...m.keys()]; },
        };
    };
    for (const [name, entries] of Object.entries(seed)) {
        if (!stores.has(name)) stores.set(name, new Map());
        const m = /** @type {Map<string, Response>} */ (stores.get(name));
        // Seeded synchronously, not through `put`: the worker reads its marker the moment it boots.
        for (const [path, body] of Object.entries(entries)) m.set(key(path), new Response(body, { headers: { 'content-type': 'text/html' } }));
    }
    return {
        stores,
        api: {
            open: async (/** @type {string} */ n) => cacheFor(n),
            keys: async () => [...stores.keys()],
            delete: async (/** @type {string} */ n) => stores.delete(n),
            // CREATION order, as the platform's is — which is exactly why the worker must not use it.
            match: async (/** @type {any} */ req, /** @type {any} */ opts) => {
                for (const n of stores.keys()) { const r = await cacheFor(n).match(req, opts); if (r) return r; }
                return undefined;
            },
        },
    };
}

/** A 200 with NO content-type (a byte body sets none), which `ctSafe` accepts for every asset kind. */
const okAsset = () => new Response(new Uint8Array([120]), { status: 200 });
const never = () => new Promise(() => {});

/**
 * Boot the real worker. `network` answers every fetch the worker makes, and is handed the request's
 * abort signal. `readBodies`: see makeCaches.
 * @param {{ seed: Record<string, Record<string, string>>, network: (url: string, signal?: AbortSignal) => Promise<Response>, readBodies?: boolean, navigationPreload?: any, scope?: string, pushManager?: any, failFirstOpen?: boolean }} o
 */
function boot(o) {
    const { stores, api } = makeCaches(o.seed, o.readBodies);
    if (o.failFirstOpen) { const real = api.open; api.open = async () => { api.open = real; throw new Error('storage is not ready'); }; }
    /** @type {Record<string, Function>} */
    const listeners = {};
    const fetched = /** @type {string[]} */ ([]);
    // Every Request the worker hands to fetch, kept for the life of this worker. A real fetch holds
    // its Request until the response and its body are done; Node's Request makes `request.signal`
    // FOLLOW the worker's signal only while the Request object is alive (undici keeps the inner
    // AbortController behind a WeakRef otherwise). Let go of it here and the first garbage
    // collection silently unhooks the worker's 30 s abort from the body it was meant to stop — the
    // warm-up then hangs forever, exactly the defect the stall test below exists to catch. Measured
    // 10 Nov 2026: one more precache entry moved a collection into that window, and the warm-up
    // stalled at 80 fetches with nothing aborted, every run.
    const held = /** @type {any[]} */ ([]);
    let skipped = false;
    let claims = 0;
    // A worker resolves a relative URL against its own location; Node's Request has no base.
    const Req = class extends Request {
        constructor(/** @type {any} */ input, /** @type {any} */ init) {
            super(typeof input === 'string' ? new URL(input, SCOPE).href : input, init);
        }
    };
    const ctx = {
        self: {
            registration: { scope: o.scope ?? SCOPE, navigationPreload: o.navigationPreload ?? null, pushManager: o.pushManager },
            location: { origin: ORIGIN },
            addEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => { listeners[t] = fn; },
            skipWaiting() { skipped = true; },
            clients: { claim: async () => { claims++; } },
        },
        caches: api,
        fetch: (/** @type {any} */ req) => {
            const url = typeof req === 'string' ? new URL(req, SCOPE).href : req.url;
            fetched.push(url);
            if (typeof req !== 'string') held.push(req);
            return o.network(url, typeof req === 'string' ? undefined : req.signal);
        },
        setTimeout: (/** @type {Function} */ fn, /** @type {number} */ ms) => setTimeout(fn, (ms || 0) / SPEED),
        clearTimeout,
        console: { log() {}, warn() {}, error() {} },
        Request: Req, Response, Headers, URL, AbortController, Promise,
    };
    vm.createContext(ctx);
    vm.runInContext(SW_SRC, ctx, { filename: 'service-worker.js' });
    return {
        listeners, stores, fetched, skippedWaiting: () => skipped,
        /** How many times the worker has claimed the open pages. */
        claimed: () => claims,
        /** Is a warm-up still running? Read from the worker's own state, not guessed from fetches. */
        warming: () => vm.runInContext('_warmupInFlight !== null', ctx),
    };
}

/** Fire a lifecycle event and report whether every promise it was told to wait for settled in time. */
async function fire(/** @type {Function} */ listener, ms = 200) {
    const waits = /** @type {Promise<any>[]} */ ([]);
    listener({ waitUntil: (/** @type {Promise<any>} */ p) => { waits.push(p); } });
    const settled = await Promise.race([
        Promise.allSettled(waits).then(() => true),
        new Promise(r => setTimeout(() => r(false), ms)),
    ]);
    return { waits: waits.length, settled };
}

/** Wait until the warm-up has ENDED, its sweep and its marker included, by the worker's own state. It was taken as over once
 *  15 ms passed with no new fetch, so a loaded machine read "the old cache is kept" before the sweep had been reached. */
async function warmupDone(/** @type {ReturnType<typeof boot>} */ w) {
    for (let i = 0; i < 2000; i++) {
        await new Promise(r => setTimeout(r, 5));
        if (w.fetched.length > 0 && !w.warming()) return;
    }
    throw new Error('the warm-up never settled');
}

describe('service worker — install and activate never wait for the precache (v15.41)', () => {
    test('install takes over at once, while the warm-up is still fetching', async () => {
        const w = boot({ seed: { [CACHE]: {} }, network: never });   // a hung network — no marker, so a warm-up is running
        await new Promise(r => setTimeout(r, 20));
        assert.ok(w.fetched.length > 0, 'premise: a warm-up is in flight');
        const r = await fire(w.listeners.install);
        assert.equal(w.skippedWaiting(), true, 'install calls skipWaiting');
        assert.equal(r.settled, true, 'install must not hold the update behind ~200 fetches');
    });

    test('activate claims at once — the page\'s requests are not queued behind the warm-up', async () => {
        const w = boot({ seed: { [CACHE]: {} }, network: never });
        await new Promise(r => setTimeout(r, 20));
        const r = await fire(w.listeners.activate);
        assert.ok(r.waits > 0, 'premise: activate waits for the claim');
        // The claim itself, not only that something was waited for (test audit, Dec 2026): with the claim
        // removed this test passed, and no open page would ever have been handed the new worker — the
        // `controllerchange` every update reload waits for (sw-register.js) never fires.
        assert.equal(w.claimed(), 1, 'activate did not claim the open pages');
        assert.equal(r.settled, true, 'every fetch of the reloaded page would wait until the warm-up finished');
    });

    test('activate turns Navigation Preload OFF — the setting outlives the worker that set it', async () => {
        // With HTML served from this version's cache and never re-fetched, a preload is a network
        // request on every open whose answer is thrown away; a release that once enabled it left it on
        // in the registration, so turning it off has to be done, not merely not done.
        const calls = /** @type {string[]} */ ([]);
        const w = boot({ seed: { [CACHE]: { './__precache-complete': '1' } }, network: never,
            navigationPreload: { enable: async () => { calls.push('enable'); }, disable: async () => { calls.push('disable'); } } });
        const r = await fire(w.listeners.activate);
        assert.equal(r.settled, true);
        assert.deepEqual(calls, ['disable']);
    });

    test('a request made while the warm-up runs keeps the worker alive for it', async () => {
        // The warm-up is detached, so nothing else holds it: an idle worker is stopped with its cache half filled.
        const w = boot({ seed: { [CACHE]: {} }, network: never });
        await new Promise(r => setTimeout(r, 20));
        const waits = /** @type {any[]} */ ([]);
        w.listeners.fetch({ request: { url: SCOPE, method: 'POST' }, waitUntil: (/** @type {any} */ p) => waits.push(p) });
        assert.equal(waits.length, 1);
    });

    test('storage that would not open once is asked again, not taken as broken for the worker\'s life', async () => {
        const w = boot({ seed: { [CACHE]: {} }, network: () => Promise.resolve(okAsset()), failFirstOpen: true });
        await new Promise(r => setTimeout(r, 20));
        assert.equal(w.fetched.length, 0, 'premise: the start-up warm-up met the failure');
        await fire(w.listeners.activate);
        await warmupDone(w);
        assert.equal(w.stores.get(CACHE)?.has(MARKER), true);
    });

    test('a page that asks which release is in charge is told this worker\'s version; one that says take over is obeyed', () => {
        const w = boot({ seed: { [CACHE]: { './__precache-complete': '1' } }, network: never });
        const told = /** @type {any[]} */ ([]);
        w.listeners.message({ data: { type: 'myb-version?' }, ports: [{ postMessage: (/** @type {any} */ m) => told.push(m) }] });
        assert.equal(JSON.stringify(told), JSON.stringify([{ version: VERSION }]));
        assert.equal(w.skippedWaiting(), false, 'asking changes nothing');
        w.listeners.message({ data: { type: 'SKIP_WAITING' } });   // sw-register.js, to a new worker left waiting
        assert.equal(w.skippedWaiting(), true, 'told to take over, it stayed waiting');
    });
});

// THE PAGES MIRROR TAKES NO NOTIFICATIONS (owner, 19 Dec 2026). Its worker gives its own subscription up on
// activate, and does not take a renewed one; the main address's worker does neither.
describe('service worker — the Pages mirror gives up its push subscription; the main address keeps its own', () => {
    const MIRROR = 'https://garethdavidmiller.github.io/roster-app/';
    /** A push manager holding one live subscription, recording what is done to it. */
    const pushManager = (failUnsubscribe = false) => {
        const calls = /** @type {string[]} */ ([]);
        return {
            calls,
            getSubscription: async () => ({ unsubscribe: async () => { calls.push('unsubscribe'); if (failUnsubscribe) throw new Error('no'); return true; } }),
            subscribe: async () => { calls.push('subscribe'); return {}; },
        };
    };
    const settle = () => new Promise(r => setTimeout(r, 20));
    const marker = { [CACHE]: { './__precache-complete': '1' } };

    test('on the mirror, activate unsubscribes — and still waits only for the claim', async () => {
        const pm = pushManager();
        const w = boot({ seed: marker, network: never, scope: MIRROR, pushManager: pm });
        const r = await fire(w.listeners.activate);
        assert.equal(r.settled, true, 'activate must not wait on the unsubscribe');
        await settle();
        assert.deepEqual(pm.calls, ['unsubscribe']);
    });

    test('on the main address, activate leaves the subscription alone', async () => {
        const pm = pushManager();
        const w = boot({ seed: marker, network: never, pushManager: pm });
        await fire(w.listeners.activate);
        await settle();
        assert.deepEqual(pm.calls, []);
    });

    test('a renewed subscription is taken on the main address and refused on the mirror', async () => {
        const event = () => {
            const waits = /** @type {Promise<any>[]} */ ([]);
            return { waits, oldSubscription: { options: { applicationServerKey: new Uint8Array([1]) } }, waitUntil: (/** @type {Promise<any>} */ p) => waits.push(p) };
        };
        const main = pushManager();
        const m = boot({ seed: marker, network: never, pushManager: main });
        const e1 = event(); m.listeners.pushsubscriptionchange(e1); await Promise.all(e1.waits);
        assert.deepEqual(main.calls, ['subscribe'], 'premise: the main address re-subscribes');
        const mirror = pushManager();
        const w = boot({ seed: marker, network: never, scope: MIRROR, pushManager: mirror });
        const e2 = event(); w.listeners.pushsubscriptionchange(e2); await Promise.all(e2.waits);
        assert.deepEqual(mirror.calls, []);
    });

    test('an unsubscribe that fails is swallowed: the worker still activates', async () => {
        const pm = pushManager(true);
        const w = boot({ seed: marker, network: never, scope: MIRROR, pushManager: pm });
        const r = await fire(w.listeners.activate);
        assert.equal(r.settled, true);
        await settle();
        assert.deepEqual(pm.calls, ['unsubscribe']);
    });
});

describe('service worker — a PARTIAL warm-up keeps the fallback and retries (v15.46)', () => {
    const failOne = (/** @type {string} */ url) => Promise.resolve(url.endsWith('/admin.html') ? new Response('', { status: 500 }) : okAsset());

    test('one asset failing: the old version\'s cache is KEPT, and no completion marker is written', async () => {
        const w = boot({ seed: { [CACHE]: {}, [OLD_CACHE]: { './index.html': 'old release' } }, network: failOne });
        await warmupDone(w);
        assert.ok(w.fetched.some(u => u.endsWith('/admin.html')), 'premise: the failing asset was asked for');
        assert.ok(w.stores.has(OLD_CACHE), 'the old cache is the fallback for exactly the files that just failed');
        assert.equal(w.stores.get(CACHE)?.has(MARKER), false, 'a marker now would stop the next wake retrying the gap');
    });

    test('CONTROL: everything cached — the old cache goes, and the marker is written', async () => {
        const w = boot({ seed: { [CACHE]: {}, [OLD_CACHE]: { './index.html': 'old release' } }, network: () => Promise.resolve(okAsset()) });
        await warmupDone(w);
        assert.equal(w.stores.has(OLD_CACHE), false, 'a complete warm-up sweeps the superseded cache');
        assert.equal(w.stores.get(CACHE)?.has(MARKER), true);
    });
});

// ── WHAT THE WARM-UP WILL NOT FETCH, AND WILL NOT KEEP (test audit, Dec 2026) ────────────────────
// Two lines of the precache had no test that ran them. "A cached file is never re-fetched" (CLAUDE.md, pwa.md) was
// held on the FETCH path only (sw-fetch-doc.test.mjs): the warm-up could fetch every file again on each wake and
// overwrite what the release had stored. And the content-type guard was tested as a helper (`ctSafe`,
// sw-internals.test.mjs) but not where the warm-up calls it: a Wi-Fi sign-in page answering 200 for a script could be
// stored as that script, in the cache a later open is served from.
describe('service worker — the warm-up keeps what the release holds, and refuses a page where a file should be', () => {
    test('a file this release already holds is not fetched again, and is left as it was', async () => {
        const w = boot({ seed: { [CACHE]: { './admin.html': 'held since the first open' } }, network: () => Promise.resolve(okAsset()) });
        await warmupDone(w);
        assert.ok(w.fetched.some(u => u.endsWith('/paycalc.html')), 'premise: the warm-up ran, and fetched what was missing');
        assert.deepEqual(w.fetched.filter(u => u.endsWith('/admin.html')), [], 'the warm-up fetched a file the release already held');
        assert.equal(await w.stores.get(CACHE)?.get(`${ORIGIN}/admin.html`)?.clone().text(), 'held since the first open');
    });

    test('a 200 that is a web page where a script should be is not stored, and the warm-up is not called complete', async () => {
        const portal = (/** @type {string} */ url) => Promise.resolve(url.endsWith('/session.js')
            ? new Response('<html>Sign in to this Wi-Fi</html>', { status: 200, headers: { 'content-type': 'text/html' } })
            : okAsset());
        const w = boot({ seed: { [CACHE]: {}, [OLD_CACHE]: { './index.html': 'old release' } }, network: portal });
        await warmupDone(w);
        assert.ok(w.fetched.some(u => u.endsWith('/session.js')), 'premise: the script was asked for');
        assert.ok(w.stores.get(CACHE)?.has(`${ORIGIN}/paycalc.html`), 'premise: the files that came back as themselves were stored');
        assert.equal(w.stores.get(CACHE)?.has(`${ORIGIN}/session.js`), false, 'a sign-in page was stored as session.js');
        assert.ok(w.stores.has(OLD_CACHE), 'the old release is still the fallback for the file that was refused');
        assert.equal(w.stores.get(CACHE)?.has(MARKER), false, 'a marker now would stop the next wake fetching it again');
    });
});

// The SDK's sweep is its own (test audit, Dec 2026): `sdkOk` could be dropped from it with every test green, and a
// warm-up whose SDK never arrived then deleted the only copy of the SDK the device held.
describe('service worker — the old SDK goes only once the new one has arrived', () => {
    const OLD_SDK = 'myb-roster-sdk-v1.0.0';
    const seed = () => ({ [CACHE]: {}, [OLD_CACHE]: { './index.html': 'old release' },
        [OLD_SDK]: { 'https://www.gstatic.com/firebasejs/1.0.0/firebase-app.js': 'the old SDK' } });
    const isSdk = (/** @type {string} */ url) => url.startsWith('https://www.gstatic.com/firebasejs/');

    test('the SDK does not arrive: its old cache is KEPT, the app\'s own old cache still goes, and the warm-up will retry', async () => {
        const w = boot({ seed: seed(), network: url => Promise.resolve(isSdk(url) ? new Response('', { status: 503 }) : okAsset()) });
        await warmupDone(w);
        assert.ok(w.fetched.some(isSdk), 'premise: the SDK was asked for');
        assert.ok(w.stores.has(OLD_SDK), 'the only SDK the device holds was deleted');
        assert.equal(w.stores.has(OLD_CACHE), false, 'the CDN must not hold the app\'s own sweep hostage');
        assert.equal(w.stores.get(CACHE)?.has(MARKER), false, 'a marker now would stop the next wake fetching the SDK');
    });

    test('CONTROL: the SDK arrives — its old cache goes with the app\'s', async () => {
        const w = boot({ seed: seed(), network: () => Promise.resolve(okAsset()) });
        await warmupDone(w);
        assert.equal(w.stores.has(OLD_SDK), false);
        assert.equal(w.stores.has(OLD_CACHE), false);
    });
});

// ── A BODY THAT STALLS AFTER ITS HEADERS (Nov 2026) ──────────────────────────────────────────────
// The warm-up's 30 s timeout was cleared when the HEADERS arrived, so a body that then stalled — the
// signal dropping half-way through a file — hung `cache.put`, its batch and the whole warm-up for the
// life of the worker: no later file cached, no marker, no sweep, and every fetch event's waitUntil
// keeping the worker pinned. The fake Cache reads bodies here, as the real one does.
describe('service worker — a warm-up body that stalls after its headers', () => {
    test('the 30 s timeout covers the body: that file is abandoned and the warm-up FINISHES', async () => {
        let aborted = 0;
        /** @param {string} url @param {AbortSignal} [signal] */
        const stallOne = (url, signal) => Promise.resolve(url.endsWith('/calendar-app.js')
            ? new Response(new ReadableStream({ start(c) {
                c.enqueue(new TextEncoder().encode('export const x = 1;'));   // half a file, then nothing
                signal?.addEventListener('abort', () => { aborted++; c.error(new DOMException('aborted', 'AbortError')); });
            } }), { status: 200 })
            : okAsset());
        const w = boot({ seed: { [CACHE]: {}, [OLD_CACHE]: { './index.html': 'old release' } }, network: stallOne, readBodies: true });
        // 1,500 s of worker time — fifty times the timeout. A healthy run finishes in well under a second;
        // 3 s ran out twice on 10 Nov 2026, put down to a busy machine at the time — more likely the
        // garbage collection described at `held` in boot(), which no deadline cures. A warm-up that
        // never finishes fails at any deadline, so the margin costs only the wait when it does.
        const deadline = Date.now() + 15000;
        while (!w.fetched.length && Date.now() < deadline) await new Promise(r => setTimeout(r, 5));   // it has started
        assert.ok(w.warming(), 'premise: a warm-up is running');
        // A collection on every turn of the wait, so the harness's own hazard (`held`, in boot) fails
        // here on every run rather than whenever the heap happens to collect at the wrong moment.
        while (w.warming() && Date.now() < deadline) { collectGarbage(); await new Promise(r => setTimeout(r, 15)); }
        assert.equal(w.warming(), false, 'the warm-up never finished — one stalled body held it for the life of the worker');
        assert.ok(aborted > 0, 'the stalled body is aborted by the timeout, not left open');
        assert.ok(w.stores.get(CACHE)?.has(`${ORIGIN}/fip-guide.css`), 'files after the stalled batch are still cached');
        assert.equal(w.stores.get(CACHE)?.has(MARKER), false, 'one file missed, so no marker: the next wake retries it');
        assert.ok(w.stores.has(OLD_CACHE), 'and the old release is kept as the fallback for the file that missed');
    });
});

// Online, this release's page — never an older one at once. Offline, the worker falls back to an
// older copy on purpose (availability), but to the NEWEST one it has: the platform's own
// `caches.match` searches in CREATION order, i.e. oldest first, and an old page over this release's
// modules is a mixed-version page — so the further back, the worse (`matchNewestManagedCache`).
describe('service worker — which release a page comes from', () => {
    /** Send one navigation to a booted worker; resolves with the body the member gets. */
    async function open(/** @type {ReturnType<typeof boot>} */ w, /** @type {string} */ path) {
        /** @type {Promise<Response>|null} */ let responded = null;
        w.listeners.fetch({
            request: { url: `${ORIGIN}${path}`, method: 'GET', headers: new Headers(), mode: 'navigate', destination: 'document', credentials: 'same-origin' },
            respondWith: (/** @type {Promise<Response>} */ p) => { responded = p; },
            waitUntil() {},
        });
        assert.ok(responded, 'the worker answers a navigation');
        return (await /** @type {Promise<Response>} */ (responded)).text();
    }
    // This version's cache is complete except for the page asked for; two older ones hold it,
    // created OLDEST FIRST, as a device that has been through two releases would have them.
    const seed = () => ({
        [CACHE]: { './__precache-complete': '1' },
        [OLD_CACHE]: { './paycalc.html': 'OLDEST RELEASE' },
        'myb-roster-v2.00': { './paycalc.html': 'RECENT RELEASE' },
    });

    test('online: the current release from the network, not the old copy at once', async () => {
        const w = boot({ seed: seed(), network: () => Promise.resolve(new Response('NEW RELEASE', { headers: { 'content-type': 'text/html' } })) });
        const body = await open(w, '/paycalc.html');
        assert.match(body, /NEW RELEASE/, 'an old release\'s HTML over this release\'s modules is a mixed-version page');
    });

    test('offline: the NEWEST older copy — never the oldest', async () => {
        const w = boot({ seed: seed(), network: () => Promise.reject(new TypeError('Failed to fetch')) });
        const body = await open(w, '/paycalc.html');
        assert.match(body, /RECENT RELEASE/, 'the oldest-first global lookup is the one the fallback must not use');
    });

    // A NEWER release's cache exists while this worker still runs: its worker installed in another tab
    // and warmed up, and this one has not been replaced yet. Its file is a different release's, so the
    // fallback never takes it — "newest" means the newest that is not newer than this release.
    test('offline: never a NEWER release\'s copy, which would mix releases the other way', async () => {
        const w = boot({
            seed: { ...seed(), 'myb-roster-v9999.00': { './paycalc.html': 'NEWER RELEASE' } },
            network: () => Promise.reject(new TypeError('Failed to fetch')),
        });
        const body = await open(w, '/paycalc.html');
        assert.match(body, /RECENT RELEASE/, 'a newer release\'s page was served by this release\'s worker');
    });
});
