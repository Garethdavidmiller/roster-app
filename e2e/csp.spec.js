// Deployed-CSP proof — the runtime counterpart to the static csp-hygiene.test.mjs.
//
// Runs ONLY under playwright.csp.mjs (via `npm run test:csp`), which serves the app from the
// Firebase Hosting emulator so firebase.json's real Content-Security-Policy header is applied and
// ENFORCED by Chromium. For each page we:
//   1. assert the CSP header is actually present (proves we're behind the emulator, not a bare server),
//   2. collect every `securitypolicyviolation` the browser fires while the page + Firebase init run,
//   3. assert there were none — i.e. the live policy refuses nothing the app legitimately loads.
//
// This catches the failure class the other suites can't: a directive that is too tight for what the
// app actually requests (the historical `connect-src` gstatic outage), or a policy typo — invisible
// to the http-server smoke suite (no headers) and to the static check (config-only).
//
// NO REFUSAL IS WAIVED (since Oct 2026). Two telemetry beacons from Firebase Auth's `apis.google.com` iframe
// once were (they made this suite fail intermittently, Jul 2026); that iframe is never loaded now
// (`initializeAuth` without a popup resolver, firebase-client.js), so a refused `gen_204` means something
// started loading it again. A refused `cleardot.gif` has a second source: Firestore's own transport loads it
// to test the network after a stream fails — read it as a failed Firestore stream first, the iframe second.
//
// NOTE: this spec is intentionally NOT part of `npm run test:e2e` (playwright.config.mjs excludes it
// via `testIgnore`); it needs the hosting emulator, which `npm run test:csp` wires up.

import { test, expect } from '@playwright/test';
import { APP_PAGES, GUIDE_PAGES, RETIRED_REDIRECTS } from '../scripts/app-pages.mjs';

/**
 * Every app page and guide, from scripts/app-pages.mjs (v24.52). Firebase Hosting 301s '/index.html' -> '/', so the
 * calendar is requested as '/' — its `url` in that list. The list was HAND-MAINTAINED, and
 * `overtime.html` shipped without being added — so the one run that applies the REAL firebase.json
 * header never visited the app's newest page.
 */
const PAGES = [...APP_PAGES, ...GUIDE_PAGES].map(p => p.url);

for (const path of PAGES) {
    test(`CSP: ${path} is served with the policy and the browser refuses nothing`, async ({ page }) => {
        // Capture in-page CSP violations. Installed before any page script so no early violation is missed.
        await page.addInitScript(() => {
            /** @type {any[]} */
            (window).__cspViolations = [];
            document.addEventListener('securitypolicyviolation', e => {
                (window).__cspViolations.push({
                    directive: e.violatedDirective,
                    blocked: e.blockedURI,
                    source: `${e.sourceFile || ''}:${e.lineNumber || ''}`,
                });
            });
        });
        // Console backstop — a few violation types are logged as "Refused to …" text.
        const consoleCsp = [];
        page.on('console', m => {
            const t = m.text();
            if (/content security policy|refused to (load|connect|execute|apply|run)/i.test(t)) consoleCsp.push(t);
        });

        const resp = await page.goto(path, { waitUntil: 'domcontentloaded' });
        // Prove we are actually behind the Hosting emulator's headers, not a header-less server —
        // otherwise "no violations" would be a vacuous pass.
        const cspHeader = resp?.headers()['content-security-policy'];
        expect(cspHeader, `${path} must be served with a Content-Security-Policy header`).toBeTruthy();

        // Every page must ALSO carry the <meta> CSP, which travels with it through the worker's cache and to a server that
        // sends no headers. Its content matching the header is enforced statically by
        // csp-meta-parity.test.mjs; here we prove it's actually present on the served page.
        // Waited for, not read once: a page that sends itself on as it starts is still between documents.
        await expect(page.locator('meta[http-equiv="Content-Security-Policy"]'), `${path} must carry a <meta> CSP`).not.toHaveCount(0);

        // Its scripts asked for, or the quiet below would be a page that had not started.
        await expect.poll(() => page.evaluate(() => performance.getEntriesByType('resource').filter(e => /\.js(?:$|\?)/.test(e.name)).length), `${path}: its scripts`).toBeGreaterThan(0);
        // Give the ES-module graph + the runtime Firebase SDK import/connect time to attempt their
        // loads under the live policy. A CSP refusal fires synchronously when the load is attempted;
        // an unreachable host merely fails the network (NOT a violation), so this stays robust
        // regardless of whether gstatic/Firestore are reachable from the runner.
        await page.waitForTimeout(3000);

        const domViolations = await page.evaluate(() => (window).__cspViolations || []);
        const all = [
            ...domViolations,
            ...consoleCsp.map(t => ({ directive: 'console', blocked: t, source: '' })),
        ];
        expect(all, `CSP violations on ${path}:\n${JSON.stringify(all, null, 2)}`).toEqual([]);
    });
}

// AN OLD ADDRESS IS SENT ON BY THE HOSTING ITSELF. Each had a page of its own that redirected until January 2027; now the 301 in
// firebase.json is the whole of it for a browser with no worker, and this is the one lane that serves that file's rules.
for (const { file, to } of RETIRED_REDIRECTS) {
    test(`/${file}, an old address, is answered with a 301 to ${to}`, async ({ request }) => {
        const res = await request.get(`/${file}`, { maxRedirects: 0 });
        expect([res.status(), res.headers()['location']]).toEqual([301, to]);
        expect((await request.get(`/${file}`)).status(), 'and there is a page there').toBe(200);
    });
}
