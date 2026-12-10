// @ts-check
/**
 * experiments/perf/journeys.mjs — how long each page takes to become USEFUL, journey by journey (owner, 10 Dec 2026:
 * "Audit and improve MYB Roster … page-loading and interaction speed across the Satin app").
 *
 * NOT a test lane: a measuring instrument, run by hand against two checkouts (the live build and a branch), so a
 * before and an after are taken under the same conditions. It reuses what the browser suites already trust:
 *   · the Firebase SDK stub (test-fixtures/e2e-firebase-stub.js) — the app's own code runs, Firestore answers from
 *     the page — padded to the REAL SDK's size and delivered after the time the real one takes to download, so the
 *     weight the phone carries is the real weight;
 *   · its knobs for the two waits the network adds on top: `authRestoreDelayMs` (the `accounts:lookup` round trip
 *     every boot makes — LATENCY.md) and `docsDelayMs` (each Firestore read);
 *   · the suite's session seeding (a signed-in member, every one-time notice already seen).
 * The app's own files come from a local server that compresses as Firebase Hosting does and answers `no-cache` with
 * an ETag, as firebase.json does, through Chromium's real network stack under CDP throttling, so the browser's
 * own queueing and priorities are in the numbers. The service worker runs, as on a phone.
 *
 * "Ready" is observable and per page (READY, below) — never only the app's own mark, which is also recorded.
 *
 * Usage: node experiments/perf/journeys.mjs --root <checkout> --label base|dev --profile 4g|slow [--runs 5]
 *        [--pages calendar,pay] [--journeys cold,warm] [--satin 1|0] > out.json
 */
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, resolve } from 'node:path';
import zlib from 'node:zlib';

const require = createRequire(import.meta.url);
const { chromium } = require(resolve(process.cwd(), 'node_modules/playwright'));

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : '1']);
    return acc;
}, /** @type {[string, string][]} */ ([])));
const ROOT = resolve(args.root ?? '.');
const RUNS = Number(args.runs ?? 5);
const SATIN = (args.satin ?? '1') === '1';

// ── NETWORK AND DEVICE PROFILES ─────────────────────────────────────────────────────────────────────────────
// `4g`: a phone on decent 4G at the station. `slow`: a weak signal on a platform or in a tunnel approach. CPU 4× is a
// mid-range Android; an iPhone of the last five years is nearer 1–2× (both are reported where it matters).
const PROFILES = {
    '4g':   { rtt: 60,  down: 12_000, up: 4_000, cpu: 4, authMs: 250, readMs: 150 },
    slow:   { rtt: 300, down: 1_600,  up: 750,   cpu: 4, authMs: 900, readMs: 600 },
    fast:   { rtt: 10,  down: 100_000, up: 50_000, cpu: 1, authMs: 80, readMs: 40 },
};
const P = PROFILES[/** @type {keyof typeof PROFILES} */ (args.profile ?? '4g')];

// The real Firebase SDK, measured 10 Dec 2026 from gstatic 13.4.0: bytes on the wire (compressed) and unpacked.
const SDK = { app: [25_336, 111_995], auth: [42_081, 158_268], firestore: [187_543, 714_428], storage: [14_141, 46_990] };
const STUB = await readFile(resolve(ROOT, 'test-fixtures/e2e-firebase-stub.js'), 'utf8');

// ── A STATIC SERVER THAT BEHAVES LIKE FIREBASE HOSTING ─────────────────────────────────────────────────────
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
    '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon' };
const gz = new Map();
const server = http.createServer(async (req, res) => {
    try {
        let path = decodeURIComponent((req.url ?? '/').split('?')[0]);
        if (path.endsWith('/')) path += 'index.html';
        const file = join(ROOT, path);
        if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
        const st = await stat(file);
        const etag = `"${st.size}-${st.mtimeMs}"`;
        const type = TYPES[/** @type {keyof typeof TYPES} */ (extname(file))] ?? 'application/octet-stream';
        const head = { 'Content-Type': type, 'Cache-Control': 'no-cache', ETag: etag };
        if (req.headers['if-none-match'] === etag) { res.writeHead(304, head).end(); return; }
        let body = await readFile(file);
        // A member who has already set their own password — the stubbed Firestore answers every read "not there",
        // which the app takes as a member still on the surname default, and the forced set-password screen then
        // covers the page (and moves it underneath). The e2e suite turns it off the same way (e2e/fixtures.js).
        if (path.endsWith('/roster-data.js')) body = Buffer.from(String(body).replace(/FORCE_PASSWORD_SET:\s*(?:true|false)/, 'FORCE_PASSWORD_SET: false'));
        if (/text|javascript|json|svg/.test(type) && /gzip/.test(String(req.headers['accept-encoding']))) {
            const key = file + etag;
            if (!gz.has(key)) gz.set(key, zlib.gzipSync(body, { level: 6 }));
            body = gz.get(key);
            Object.assign(head, { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' });
        }
        res.writeHead(200, head).end(body);
    } catch { res.writeHead(404).end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', () => r(undefined)));
const BASE = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`;

// ── WHAT "READY" MEANS, PAGE BY PAGE ───────────────────────────────────────────────────────────────────────
// Each is something a person can see and use, checked in the page. `who` is the fixture signed in.
const STAFF = 'C. Francisco-Charles', ADMIN = 'G. Miller';
/** @type {Record<string, { url: string, who: string, ready: () => boolean, label: string }>} */
const READY = {
    calendar: { url: '/', who: STAFF, label: "this month's duties drawn and a day can be opened",
        ready: () => document.querySelectorAll('.calendar-day:not(.other-month)[data-detail-shift-value]').length >= 28 },
    pay: { url: '/paycalc.html', who: STAFF, label: 'the hours boxes take input and take-home pay shows a £ figure',
        ready: () => { const h = /** @type {HTMLInputElement|null} */ (document.querySelector('#satH')); return !!h && !h.disabled && /£\s?\d/.test(document.querySelector('#netDisplay')?.textContent ?? ''); } },
    trains: { url: '/trains.html', who: STAFF, label: 'the four day-type totals drawn',
        ready: () => document.querySelectorAll('#trTotals .tr-total').length === 4 },
    admin: { url: '/admin.html', who: ADMIN, label: "the week's seven rows drawn with their buttons",
        ready: () => document.querySelectorAll('.day-row').length >= 7 && !!document.querySelector('.day-row .type-pill-btn:not([disabled])') },
    operations: { url: '/operations.html', who: ADMIN, label: "the page's own ready mark (its cards drawn)",
        ready: () => performance.getEntriesByName('myb-page-ready').length > 0 },
    settings: { url: '/settings.html', who: STAFF, label: "the page's own ready mark (its cards drawn)",
        ready: () => performance.getEntriesByName('myb-page-ready').length > 0 },
    newlink: { url: '/newlink.html', who: STAFF, label: "the page's own ready mark",
        ready: () => performance.getEntriesByName('myb-page-ready').length > 0 },
    selector: { url: '/links-selector.html', who: STAFF, label: 'a month of the chosen proposal drawn',
        ready: () => !!document.querySelector('.month-year') && performance.getEntriesByName('myb-page-ready').length > 0 },
};

/** Everything a page load reports, read in the page. */
const PROBE = () => {
    const w = /** @type {any} */ (window);
    w.__perf = { cls: 0, long: 0, longN: 0, authReady: null, satin: null, mutationsAfterReady: 0 };
    w.__perf.shifts = [];
    try { new PerformanceObserver(l => { for (const e of /** @type {any[]} */ (l.getEntries())) { if (e.hadRecentInput) continue; w.__perf.cls += e.value;
        if (e.value >= 0.02) w.__perf.shifts.push({ t: Math.round(e.startTime), v: Math.round(e.value * 1000) / 1000, src: (e.sources || []).slice(0, 3).map((/** @type {any} */ x) => { const n = x.node; return (n && n.nodeType === 1 ? n.tagName.toLowerCase() + (n.id ? '#' + n.id : '') + (typeof n.className === 'string' && n.className ? '.' + n.className.trim().split(/\s+/)[0] : '') : '?') + ' ' + Math.round(x.previousRect.y) + '→' + Math.round(x.currentRect.y); }) }); } }).observe({ type: 'layout-shift', buffered: true }); } catch { /* */ }
    try { new PerformanceObserver(l => { for (const e of l.getEntries()) { w.__perf.long += e.duration; w.__perf.longN++; } }).observe({ type: 'longtask', buffered: true }); } catch { /* */ }
    if (w.__TRACE) new MutationObserver(recs => { for (const r of recs) { const n = /** @type {any} */ (r.target); const nm = (/** @type {any} */ e) => e.tagName?.toLowerCase() + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '');
        if (r.type === 'childList') { for (const x of r.removedNodes) if (x.nodeType === 1 && /** @type {any} */ (x).id !== 'splash') (w.__perf.trace ||= []).push(Math.round(performance.now()) + ' -' + nm(x) + ' from ' + nm(n)); for (const x of r.addedNodes) if (x.nodeType === 1 && x.getBoundingClientRect().height > 30) (w.__perf.trace ||= []).push(Math.round(performance.now()) + ' +' + nm(x) + ' h' + Math.round(x.getBoundingClientRect().height)); }
        else if (n.nodeType === 1 && n !== document.body && n !== document.documentElement) { const h = Math.round(n.getBoundingClientRect().height); const was = n.__h; n.__h = h; if (was !== undefined && Math.abs(was - h) > 30) (w.__perf.trace ||= []).push(Math.round(performance.now()) + ' ~' + nm(n) + ' ' + was + '→' + h + ' (' + r.attributeName + ')'); else if (was === undefined) { if (h > 30 && r.attributeName !== 'style') (w.__perf.trace ||= []).push(Math.round(performance.now()) + ' ?' + nm(n) + ' now ' + h + ' (' + r.attributeName + ')'); } } } })
        .observe(document, { subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'style'], childList: true });
    new MutationObserver(() => {
        const b = document.body;
        if (!b) return;
        if (w.__perf.authReady === null && b.classList.contains('auth-ready')) w.__perf.authReady = performance.now();
        if (w.__perf.satin === null && /\bsatin/.test(b.className)) w.__perf.satin = performance.now();
        // THE CALENDAR'S INSTANT COPY (calendar-own-copy.js → #calendarSnapshot): when it was drawn and replaced, and the
        // real month. "Seen" is what is on screen once the splash is gone: the copy only if it was still there.
        if (w.__perf.snapAt === undefined && document.getElementById('calendarSnapshot')) w.__perf.snapAt = performance.now();
        if (w.__perf.snapAt !== undefined && w.__perf.snapGone === undefined && !document.getElementById('calendarSnapshot')) w.__perf.snapGone = performance.now();
        if (w.__perf.monthAt === undefined && document.querySelectorAll('#calendarDisplay .calendar-day:not(.other-month)[data-detail-shift-value]').length >= 28) w.__perf.monthAt = performance.now();
        if (w.__perf.splashGone === undefined && document.readyState !== 'loading' && !document.getElementById('splash')) {
            w.__perf.splashGone = performance.now();
            // The first frame drawn without the splash is the one that REPORTS any change made under it: a shift in
            // that frame compares a layout nobody saw with the one they now see. Only a later frame's shift was seen.
            requestAnimationFrame(() => requestAnimationFrame(() => { w.__perf.splashFrame = performance.now(); }));
        }
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['class'], childList: true });
};

// A RETURNING member by default (`--returning 0` for a first visit): their Pay settings already saved, so the
// first-visit banner is not what is measured. And the signed-in identity carries the member's own sign-in address:
// without it the app's named-session check fails and retries twice (0.3s + 0.6s) — a harness artefact, not a cost
// staff pay (found 10 Dec 2026, when it read as a 1.4s gap on Admin).
const RETURNING = (args.returning ?? '1') === '1';
const { nameToEmail } = await import(resolve(ROOT, 'auth-identity.js'));
const { memberSlug } = await import(resolve(ROOT, 'paycalc-migrations.js'));

/** @param {import('playwright').BrowserContext} ctx @param {string} who */
async function prepareContext(ctx, who) {
    await ctx.addInitScript(([n, satin, authMs, readMs, email, setupKey]) => {
        try {
            if (!localStorage.getItem('myb_admin_session')) {
                localStorage.setItem('myb_admin_session', JSON.stringify({ name: n, ver: 2, expiry: Date.now() + 90 * 864e5 }));
                localStorage.setItem('myb_roster_selected_member', /** @type {string} */ (n));
            }
            if (satin) localStorage.setItem('myb_satin_calendar', '1'); else localStorage.removeItem('myb_satin_calendar');
            localStorage.setItem('myb_pc_ns_migrated', '1');
            localStorage.setItem('myb_pc_ytd_notice_2_shown', '1');
            if (setupKey) localStorage.setItem(/** @type {string} */ (setupKey), '1');
        } catch { /* */ }
        const w = /** @type {any} */ (window);
        w.__E2E = Object.assign(w.__E2E || {}, { authUser: true, authUserEmail: email, authRestoreDelayMs: authMs, docsDelayMs: readMs });
    }, /** @type {[string, boolean, number, number, string, string]} */ ([who, SATIN, P.authMs, P.readMs, nameToEmail(who), RETURNING ? `myb_pc_${memberSlug(who)}_setup` : '']));
    if (args.trace === '1') await ctx.addInitScript(() => { /** @type {any} */ (window).__TRACE = true; });   // `--trace 1`: what appeared, vanished or changed size, and when
    await ctx.addInitScript(PROBE);
    const { NOTICE_FLAGS } = await import(resolve(ROOT, 'e2e/notice-flags.js'));
    await ctx.addInitScript(flags => { try { for (const k of flags) localStorage.setItem(k, '1'); } catch { /* */ } }, [...NOTICE_FLAGS]);
    // The SDK: the stub, padded to the real size, after the real download time. Other outside hosts: refused.
    await ctx.route('https://www.gstatic.com/firebasejs/**', async route => {
        const name = /firebase-(\w+)\.js/.exec(route.request().url())?.[1] ?? 'app';
        const [wire, raw] = SDK[/** @type {keyof typeof SDK} */ (name)] ?? [10_000, 30_000];
        await new Promise(r => setTimeout(r, P.rtt * 2 + (wire * 8) / P.down));
        await route.fulfill({ contentType: 'text/javascript', body: STUB + '\n/*' + 'x'.repeat(Math.max(0, raw - STUB.length - 6)) + '*/\n' });
    });
    await ctx.route(/^https:\/\/(?!www\.gstatic\.com\/firebasejs)/, route => route.abort());
}

/** @param {import('playwright').Page} page */
async function throttle(page) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: P.rtt, downloadThroughput: P.down * 1024 / 8, uploadThroughput: P.up * 1024 / 8 });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: P.cpu });
    return cdp;
}

/**
 * Load `key` in `page` and read the timings.
 * @param {import('playwright').Page} page @param {string} key @param {{ via?: () => Promise<unknown> }} [how]
 */
async function measure(page, key, how = {}) {
    const r = READY[key];
    const t0 = Date.now();
    try {
        if (how.via) await how.via(); else await page.goto(BASE + r.url, { waitUntil: 'commit', timeout: 120_000 });
    } catch (e) { return { ok: false, err: 'navigation: ' + String(e).slice(0, 200), ready: null, wall: Date.now() - t0 }; }
    let ok = true;
    let err = null;
    await page.waitForFunction(r.ready, null, { timeout: 60_000, polling: 100 }).catch(e => { ok = false; err = String(e).slice(0, 300); });
    const readyAt = await page.evaluate(() => performance.now()).catch(() => NaN);
    await page.waitForTimeout(400);   // what moves just after ready counts as content jumping
    const t = await page.evaluate(() => {
        const nav = /** @type {PerformanceNavigationTiming|undefined} */ (performance.getEntriesByType('navigation')[0]);
        const res = /** @type {PerformanceResourceTiming[]} */ (performance.getEntriesByType('resource'));
        const app = res.find(e => /-app\.js$/.test(e.name) || /calendar-app\.js/.test(e.name));
        const w = /** @type {any} */ (window);
        return {
            fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null,
            dcl: nav?.domContentLoadedEventEnd ?? null,
            appScript: app ? app.responseEnd : null,
            authReady: w.__perf?.authReady ?? null,
            satin: w.__perf?.satin ?? null,
            mark: performance.getEntriesByName('myb-page-ready')[0]?.startTime ?? null,
            cls: w.__perf?.cls ?? 0, splashGone: w.__perf?.splashGone ?? null,
            snapAt: w.__perf?.snapAt ?? null, snapGone: w.__perf?.snapGone ?? null, monthAt: w.__perf?.monthAt ?? null, seenCls: (w.__perf?.shifts ?? []).filter((/** @type {any} */ x) => w.__perf.splashGone === undefined || x.t >= (w.__perf.splashFrame ?? w.__perf.splashGone + 20)).reduce((/** @type {number} */ a, /** @type {any} */ x) => a + x.v, 0), shifts: w.__perf?.shifts ?? [], trace: w.__perf?.trace ?? [], long: w.__perf?.long ?? 0, longN: w.__perf?.longN ?? 0,
            requests: res.length, bytes: res.reduce((s, e) => s + (e.transferSize || 0), 0),
            fromSW: res.filter(e => e.transferSize === 0 && e.decodedBodySize > 0).length,
            controlled: !!navigator.serviceWorker?.controller,
            marks: performance.getEntriesByType('mark').filter(m => (m.name.startsWith('sb-') || m.name.startsWith('ad-'))).map(m => `${m.name} ${Math.round(m.startTime)}`),
            satinFiles: res.filter(e => /satin-(boot|calendar|page|common|flag)\.js/.test(e.name)).map(e => `${e.name.split('/').pop()} ${Math.round(e.startTime)}→${Math.round(e.responseEnd)}`),
            bfcache: nav?.type === 'back_forward' && performance.getEntriesByType('navigation').length === 1 ? 'nav' : nav?.type,
        };
    }).catch(() => /** @type {any} */ ({}));
    return { ok, err, ready: ok ? Math.round(readyAt) : null, wall: Date.now() - t0, ...Object.fromEntries(Object.entries(t).map(([k, v]) => [k, typeof v === 'number' ? Math.round(v * 1000) / 1000 : v])) };
}

/** Wait until the service worker controls the page and its warm-up has filled the cache. @param {import('playwright').Page} page */
async function warmUp(page) {
    await page.waitForFunction(() => !!navigator.serviceWorker?.controller, null, { timeout: 120_000 }).catch(() => {});
    let last = -1;
    for (let i = 0; i < 120; i++) {
        const n = await page.evaluate(async () => { let n = 0; for (const k of await caches.keys()) n += (await (await caches.open(k)).keys()).length; return n; }).catch(() => 0);
        if (n > 50 && n === last) break;
        last = n;
        await page.waitForTimeout(1000);
    }
    return last;
}

const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
const pages = (args.pages ?? Object.keys(READY).join(',')).split(',');
const journeys = (args.journeys ?? 'cold,warm,nav,offline').split(',');
const out = { label: args.label, root: ROOT, profile: args.profile ?? '4g', satin: SATIN, returning: RETURNING, runs: RUNS, when: new Date().toISOString(), results: /** @type {any[]} */ ([]) };
const VIEW = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, serviceWorkers: /** @type {'allow'} */ ('allow') };

for (const key of pages) {
    for (let run = 0; run < RUNS; run++) {
        const ctx = await browser.newContext(VIEW);
        await prepareContext(ctx, READY[key].who);
        const page = await ctx.newPage();
        await throttle(page);
        // The first visit is always made — it is what installs the service worker the other journeys need — and
        // reported only when asked for.
        const cold = await measure(page, key);
        if (journeys.includes('cold')) out.results.push({ page: key, journey: 'cold', run, ...cold });
        if (journeys.some(j => j !== 'cold')) {
            const cached = await warmUp(page);
            if (journeys.includes('warm')) {
                const p2 = await ctx.newPage(); await throttle(p2);
                out.results.push({ page: key, journey: 'warm', run, cached, ...(await measure(p2, key)) });
                await p2.close();
            }
            if (journeys.includes('nav') && key !== 'calendar') {
                // In a session: from the Calendar to this page for the first time, then back, then here again.
                const p3 = await ctx.newPage(); await throttle(p3);
                await measure(p3, 'calendar');
                out.results.push({ page: key, journey: 'nav-first', run, ...(await measure(p3, key)) });
                out.results.push({ page: 'calendar', journey: `nav-back-from-${key}`, run, ...(await measure(p3, 'calendar', { via: () => p3.goBack({ waitUntil: 'commit' }) })) });
                out.results.push({ page: key, journey: 'nav-again', run, ...(await measure(p3, key, { via: () => p3.goForward({ waitUntil: 'commit' }) })) });
                await p3.close();
            }
            if (journeys.includes('offline')) {
                await ctx.setOffline(true);
                const p4 = await ctx.newPage(); await throttle(p4);
                out.results.push({ page: key, journey: 'offline', run, ...(await measure(p4, key)) });
                await p4.close();
                await ctx.setOffline(false);
            }
        }
        await ctx.close();
        process.stderr.write(`${args.label} ${out.profile} ${key} run ${run + 1}/${RUNS}\n`);
    }
}
await browser.close();
server.close();
process.stdout.write(JSON.stringify(out, null, 1));
