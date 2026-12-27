// THE DEPLOYMENT HEALTH CHECK, RUN RATHER THAN REMEMBERED (`npm run test:live`).
//
// CLAUDE.md has asked for this check "occasionally, and in every review" for many releases and gave
// no way to perform it — so it was done by hand, or not at all. The warning it sits under is the
// reason it matters: **the installed PWA hides live-site breakage.** A phone that already has the
// app launches from the service-worker cache even when the live site is completely broken, so
// "my phone works" is never evidence the site is up. A real outage went unnoticed exactly that way
// (Firebase stuck on the splash, the Pages mirror 404ing, every installed phone fine).
//
// It hits the REAL DEPLOYED SITE, so it is opt-in and gates nothing: it depends on the network and
// on whatever is deployed right now, which is not a property of the branch under test. Run it after
// a release, and in a review.
// ── TWO ORIGINS, NOT ONE ───────────────────────────────────────────────────────────────────────
// The GitHub Pages mirror was where the majority of staff opened the app, and it serves NO redirects
// and NO HTTP headers. Since it closed (after 17 Dec 2026) every device there is sent to "We've moved"
// (mirror-gate.js), which is asserted here page by page — so it is still checked as a peer of the
// canonical URL, sub-pages as well as the root, because a sub-page is where the two origins diverge.
// ── WHAT IT CANNOT SEE, AND WHY THAT DEPENDS ON HOW IT RAN ─────────────────────────────────────
// Some sandboxes cannot complete a TLS handshake to the open internet from Chromium while `curl`
// gets through (an egress relay that drops the browser's larger ClientHello). Rather than be
// unrunnable there, the suite falls back to fetching each request with `curl` and fulfilling it
// into the page: Chromium still parses and executes the real deployed bytes, over the real URLs,
// with the live response headers.
//
// That fallback is WEAKER and the run says so out loud. Anything that depends on the browser's own
// socket reaching the origin is NOT covered in relayed mode — the API-key HTTP-referrer
// restriction, and a real Firebase round trip. Both are live failure modes this repo has been bitten
// by, so the mode is printed on every run and asserted to be recorded, never quietly assumed.
//
// **DO NOT TRY TO FIX A RELAYED RUN BY CONFIGURING THE PROXY.** That is the obvious next move and it
// was measured on 9 Sep 2026: launching Chromium with `proxy: { server: process.env.HTTPS_PROXY }`
// fails identically to launching it with no proxy at all — `net::ERR_CONNECTION_RESET` both ways —
// while `curl` through that same proxy succeeds, which is why the fallback works. The relay's own
// status endpoint names it: `ws_closed_mid_exchange`, tunnel closed (1006) after 6s with ~1.8 kB
// sent and 39 B received. Thirty-nine bytes is a handshake dying, not a policy denial. So in a
// sandbox that relays, DIRECT is not reachable from the repo — the referrer restriction and the
// Firebase round trip need a human with a browser, and that is the honest hand-off, not a TODO.
// ── AND IT RUNS ON A SCHEDULE (v23.60, `.github/workflows/live-health.yml`) ────────────────────
// The check above was RUN RATHER THAN REMEMBERED for one session and then remembered again: it
// depended on somebody typing `npm run test:live`. The hourly `production-currency.yml` asks a
// different question — is the served VERSION the one on main? — and would read a stuck splash or a
// module 404 as perfectly current, because `roster-data.js` still downloads fine. So a GitHub
// runner now opens these pages, asked every four hours and about three times a day in practice. There the browser reaches the internet on its
// own, and that is the point: the runner sets `LIVE_REQUIRE_DIRECT=1`, under which a run that would
// have to relay FAILS instead. A relayed pass on a schedule would report green while quietly not
// covering the two failure modes the schedule exists for, and nobody would be reading the mode
// line at 03:00. Locally, leave the variable unset and the fallback behaves as before. Before it
// reports anything, the scheduled run looks a second time, a minute later (6 Nov 2026); why that
// is a second run of this file and not a retry inside it is live-health.yml's to say.
import { test, expect, devices } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FILM } from '../newlink-config.js';

/**
 * Set by the scheduled workflow: a run that cannot reach the origin with the browser's OWN socket
 * must fail rather than fall back to `curl`. See the header — a relayed pass is a weaker check, and
 * on a schedule nobody reads the line that says so.
 */
const REQUIRE_DIRECT = process.env.LIVE_REQUIRE_DIRECT === '1';

const FIREBASE = 'https://myb-roster.web.app';
const PAGES    = 'https://garethdavidmiller.github.io/roster-app';

/** Root + the two deep links the checklist names. A sub-page is where the origins can diverge.
 *  The mirror's are opened AS A PHONE: since the mirror closed (the end of Thursday 17 December 2026; owner, 16 Dec
 *  2026) every device there is sent to "We've moved", so the three `pages ·` targets expect that page, with the phone's
 *  steps, instead of the app. The computer's own answer has a test of its own below. */
const TARGETS = [
    { name: 'firebase · root',    url: `${FIREBASE}/` },
    { name: 'firebase · admin',   url: `${FIREBASE}/admin.html` },
    { name: 'firebase · paycalc', url: `${FIREBASE}/paycalc.html` },
    { name: 'pages · root',       url: `${PAGES}/`,             phone: true },
    { name: 'pages · admin',      url: `${PAGES}/admin.html`,   phone: true },
    { name: 'pages · paycalc',    url: `${PAGES}/paycalc.html`, phone: true },
];

/**
 * Console noise that is the app working, not failing: the CSP refusing a request the app does not
 * need. `gen_204` came from Firebase Auth's old `apis.google.com` iframe, which the app no longer
 * loads (csp.spec.js says why). `cleardot.gif` has a live source as well (measured 12 Nov 2026):
 * Firestore's transport loads it to test the network when a stream fails, as the Calendar's does when
 * it is left mid-stream. Refusing either is the CSP doing its job. Anything else is a finding.
 */
const IGNORED_CONSOLE = [
    'cleardot.gif',
    'gen_204',
];
const isNoise = (/** @type {string} */ text) => IGNORED_CONSOLE.some(u => text.includes(u));

/**
 * Can this browser reach the open internet on its own? Probed once; the answer sets the mode.
 *
 * **It must probe with the BROWSER's own stack, and the obvious way does not.** `page.request` is
 * Playwright's Node-side client: it honours `HTTPS_PROXY` and succeeded here while every real
 * `page.goto` was reset, so the first cut reported DIRECT and then failed all six navigations. The
 * probe has to travel the same path the thing it is predicting travels — hence a real navigation
 * to the cheapest asset on the origin.
 *
 * Any HTTP answer, an error included, proves the browser reached the origin on its own socket; the
 * page checks then judge that answer, by name, on both origins (10 Nov 2026 review — an error status
 * here used to fail all six tests before any page opened).
 */
let _direct = /** @type {boolean|null} */ (null);
async function canReachDirectly(/** @type {any} */ page) {
    if (_direct !== null) return _direct;
    // In a tab of its OWN (4 Nov 2026). The probe's document is not the page under test, and a full
    // Chrome build asks for /favicon.ico on any page with no icon of its own — robots.txt is one —
    // then logs that request's 404 as a console error. Opened in the test's tab, that error landed in
    // the list each test judges, and all six pages failed with nothing wrong on any of them (measured
    // 3 Nov 2026: Chromium 141 under Playwright 1.63, the route the environment prescribes when the
    // pinned browser is not installed). The headless shell CI runs fetches no favicon, so the
    // scheduled check never saw it. Same context, so it still travels the browser's own stack.
    const probe = await page.context().newPage();
    try {
        const r = await probe.goto(`${FIREBASE}/robots.txt`, { timeout: 20_000 });
        _direct = !!r;
    } catch { _direct = false; } finally { await probe.close(); }
    return _direct;
}

/**
 * Fetch through `curl`, which reaches the network where the browser cannot. Returns the live
 * status, headers and body so the page sees what a real visitor would.
 * @param {string} url
 */
function curlFetch(url) {
    const hdrFile = join(tmpdir(), `live-h-${Math.random().toString(36).slice(2)}.txt`);
    const body = execFileSync('curl', ['-sS', '-L', '-D', hdrFile, '--max-time', '30', url],
        { maxBuffer: 64 * 1024 * 1024 });
    const blocks = readFileSync(hdrFile, 'latin1').split(/\r?\n\r?\n/).filter(b => b.trim());
    unlinkSync(hdrFile);
    const last = blocks[blocks.length - 1].split(/\r?\n/);
    const status = parseInt(last[0].split(/\s+/)[1], 10);
    /** @type {Record<string,string>} */
    const headers = {};
    for (const line of last.slice(1)) {
        const i = line.indexOf(':');
        if (i <= 0) continue;
        const k = line.slice(0, i).trim().toLowerCase();
        // curl has already decoded and de-chunked; re-declaring these would corrupt the body.
        if (['content-encoding', 'content-length', 'transfer-encoding'].includes(k)) continue;
        headers[k] = line.slice(i + 1).trim();
    }
    return { status, headers, body };
}

/** Open a page the way a visitor would — the browser's own socket, or curl's where it cannot reach (the mode).
 * @param {import('@playwright/test').Page} page @param {string} url @param {string[]} errs */
async function openLive(page, url, errs) {
    page.on('console', m => {
        if (m.type() === 'error' && !isNoise(m.text())) errs.push(m.text().slice(0, 200));
    });
    page.on('pageerror', e => errs.push('PAGEERROR ' + String(e).slice(0, 200)));
    const direct = await canReachDirectly(page);
    if (REQUIRE_DIRECT) {
        expect(direct, 'LIVE_REQUIRE_DIRECT is set and the browser could not reach the origin on its '
            + 'own socket — a relayed run would pass without covering the referrer restriction or a '
            + 'Firebase round trip, so on a schedule it must fail instead').toBe(true);
    }
    if (!direct) {
        await page.route('**/*', async (route) => {
            const u = route.request().url();
            if (!/^https?:/.test(u)) return route.abort();
            try {
                const r = curlFetch(u);
                await route.fulfill({ status: r.status, headers: r.headers, body: r.body });
            } catch { await route.abort(); }
        });
    }
    const resp = await page.goto(url, { waitUntil: 'load', timeout: 90_000 });
    return { resp, direct };
}

// A COMPUTER AT THE MIRROR (v28.81; owner, 11 Dec 2026): never the app — "We've moved", whose button opens the same
// page at the main address. A mirror that served the app to a computer again, or a moved page whose button pointed
// anywhere else, fails here.
test('live: pages · a computer is sent to "We\'ve moved"', async ({ page }) => {
    /** @type {string[]} */
    const errs = [];
    const { resp, direct } = await openLive(page, `${PAGES}/admin.html`, errs);
    await page.waitForURL(/\/moved\.html\?p=admin\.html$/, { timeout: 30_000 });
    const go = await page.locator('#mmGo').getAttribute('href');
    console.log(`  pages · computer: HTTP ${resp?.status()} · mode ${direct ? 'DIRECT' : 'RELAYED'} · landed ${new URL(page.url()).pathname} · button ${go} · console errors ${errs.length}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('We’ve moved');
    expect(go, 'marked as an arrival from here (old-address.js)').toBe('https://myb-roster.web.app/admin.html?from=old');
    expect(errs, 'console errors on the moved page').toEqual([]);
});

// THE FILM, ASKED FOR AS AN IPHONE ASKS: two bytes first. A server that sends the whole file instead gets no video played
// in Safari, and no lane but this one meets the real server (24 Dec 2026).
// `identity`, as a browser's player asks: two bytes of a compressed film unpack to none.
test('live: firebase · the film answers a request for part of it', async ({ request }) => {
    const r = await request.get(`${FIREBASE}/newlink-pack/${FILM.file}`, { headers: { Range: 'bytes=0-1', 'Accept-Encoding': 'identity' } });
    expect([r.status(), r.headers()['content-type'], (await r.body()).length]).toEqual([206, 'video/mp4', 2]);
});

for (const target of TARGETS) test.describe(target.phone ? 'on a phone' : 'on a computer', () => {
    // Pixel 5 without its defaultBrowserType, which a describe group may not set (it would force a new worker).
    if (target.phone) { const { defaultBrowserType: _b, ...phone } = devices['Pixel 5']; test.use(phone); }
    test(`live: ${target.name}${target.phone ? ' · closed: "We\'ve moved"' : ''}`, async ({ page }) => {
        /** @type {string[]} */
        const errs = [];
        const { resp, direct } = await openLive(page, target.url, errs);
        if (target.phone) {
            // The mirror has closed: a phone lands on "We've moved", whose button opens the same page at the main
            // address, with the phone's steps. A mirror that still served a phone the app, or none of this, fails here.
            const asked = new URL(target.url).pathname.split('/').pop() || '';
            await page.waitForURL(new RegExp(`/moved\\.html\\?p=${asked.replace(/\./g, '\\.')}$`), { timeout: 30_000 });
            const go = await page.locator('#mmGo').getAttribute('href');
            console.log(`  ${target.name} (closed): HTTP ${resp?.status()} · mode ${direct ? 'DIRECT' : 'RELAYED'} · landed ${new URL(page.url()).pathname} · button ${go} · console errors ${errs.length}`);
            await expect(page.getByRole('heading', { level: 1 })).toHaveText('We’ve moved');
            await expect(page.locator('#mmPhone')).toBeVisible();
            expect(go, 'marked as an arrival from here (old-address.js)').toBe(`${FIREBASE}/${asked}?from=old`);
            expect(errs, 'console errors on the moved page').toEqual([]);
            return;
        }
        // The app boots asynchronously — the access decision, the SW registration and the first
        // paint all land after `load`. Waiting here is what makes "the splash came down" mean
        // anything; asserting immediately would pass on a site that then hangs.
        await page.waitForTimeout(8_000);

        const state = await page.evaluate(() => {
            const splash = document.getElementById('splash') || document.querySelector('.splash');
            const cs = splash ? getComputedStyle(splash) : null;
            // A splash that never clears is the exact shape of the outage this exists for.
            return { splashUp: !!splash && !splash.hidden && cs.display !== 'none' && cs.opacity !== '0' };
        });
        // THE FRONT DOOR, NOT JUST TEXT (review, 18 Nov 2026). Every page here greets a visitor with no
        // session with the sign-in card (the Calendar's since v23.19), so its button is what "a reader
        // can use this" means — the grid needs a member session. The check this
        // replaced asked for forty characters of text. Measured on the live site with the card hidden,
        // that caught a bare Calendar (19 characters) and Admin ("Loading…"), but not the Pay
        // Calculator, which draws its whole page behind the card (2,728): a Pay page whose sign-in
        // card never came would have passed.
        const door = page.locator('#loginSubmit');
        const doorShown = await door.isVisible();

        const mode = direct ? 'DIRECT' : 'RELAYED (curl-fulfilled — referrer + Firebase NOT covered)';
        console.log(`  ${target.name}: HTTP ${resp?.status()} · mode ${mode} · `
            + `splashUp=${state.splashUp} · sign-in card ${doorShown ? 'shown' : 'NOT shown'} · console errors ${errs.length}`);
        if (errs.length) console.log(`    ${JSON.stringify(errs.slice(0, 5))}`);

        expect(resp?.status(), 'the page must be served').toBe(200);
        expect(state.splashUp, 'the splash must come down — a stuck splash IS the outage').toBe(false);
        await expect(door, 'a visitor with no session must reach the sign-in card, not an empty page')
            .toBeVisible();
        expect(errs, `console errors on ${target.url}`).toEqual([]);
    });
});
