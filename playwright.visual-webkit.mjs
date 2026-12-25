/**
 * playwright.visual-webkit.mjs — a SMALL visual baseline set under Safari's engine.
 * `npm run test:visual:webkit`.
 *
 * ── WHY ─────────────────────────────────────────────────────────────────────────────────────────
 *
 * `npm run test:webkit` proves iOS BEHAVIOUR; every other pixel baseline is Chromium's. This is the one place
 * something looks at how the app is DRAWN on Safari's engine.
 *
 * ── SEPARATE BASELINES, NOT SHARED ONES ─────────────────────────────────────────────────────────
 *
 * These are a different engine's pixels and will never equal Chromium's — different font
 * rasterisation, different sub-pixel rounding, different form-control metrics. They live under
 * `e2e/visual-baselines/webkit/`, which is what `snapshotPathTemplate` is for. The Chromium config
 * flattens to `e2e/visual-baselines/{arg}`, so WITHOUT the extra segment every WebKit shot would
 * overwrite its Chromium twin and each lane would clobber the other on alternate runs.
 *
 * ── deviceScaleFactor 1, DELIBERATELY ───────────────────────────────────────────────────────────
 *
 * `devices['iPhone 13']` carries DPR 3, which makes every capture nine times the pixels — bigger
 * committed PNGs, slower diffs, and a stronger sub-pixel shimmer for the tolerance to absorb. What
 * this lane is for is ENGINE LAYOUT differences (a control sized differently, a flex line breaking
 * where it does not in Blink, a font metric shifting a row), and those are all visible at 1×. The
 * viewport and the engine are what matter and both are kept.
 *
 * ── AND IT GATES NOTHING ────────────────────────────────────────────────────────────────────────
 *
 * Same posture as the Chromium visual lane, for the same reason: pixels are environment-sensitive,
 * and a lane that can fail a build on a renderer difference nobody can act on gets muted. It runs
 * report-only in branch CI, over a handful of surfaces.
 */

import { defineConfig, devices } from '@playwright/test';
import { devServer, timezoneId } from './e2e/dev-server.mjs';
import { IPHONE_PRO_VIEWPORT } from './playwright.webkit.mjs';

// Its own port, so a run here cannot adopt — or be adopted by — the Chromium visual lane's server.
const DEV = devServer(4003);

export default defineConfig({
    testDir: './e2e',
    testMatch: 'visual-webkit.spec.js',
    // A stray `test.only` must not quietly shrink this lane to one test on CI (runner-parity.test.mjs).
    forbidOnly: !!process.env.CI,
    timeout: 45_000,
    expect: {
        timeout: 10_000,
        toHaveScreenshot: {
            // THE SAME 0.001 AS THE CHROMIUM LANE. Measured, not assumed: repeat runs on one machine give
            // byte-identical pictures here too. If the rendering environment changes, re-measure rather than loosen:
            // `threshold` already absorbs sub-pixel anti-aliasing.
            threshold: 0.15,
            maxDiffPixelRatio: 0.001,
        },
    },
    snapshotPathTemplate: 'e2e/visual-baselines/webkit/{arg}{ext}',
    fullyParallel: false,
    workers: 1,
    reporter: [['list']],
    use: {
        baseURL: DEV.baseURL,
        timezoneId,
        // As every lane that loads the app through the route-stubbed fixtures: a registered worker
        // `clients.claim()`s the page and fetches past the routes, the Firebase stub's among them
        // (playwright.config.mjs says why). Only the offline lane allows one, on purpose.
        serviceWorkers: 'block',
        ...devices['iPhone 13'],
        // The iPhone 15 Pro–18 Pro geometry (v24.61) — the reasoning is beside IPHONE_PRO_VIEWPORT in
        // playwright.webkit.mjs, which this lane shares so the two cannot drift.
        viewport: IPHONE_PRO_VIEWPORT,
        // See the header: 1× keeps the baselines small and the diff quiet without giving up the
        // engine or the viewport, which are the two things this lane exists for.
        deviceScaleFactor: 1,
        trace: 'retain-on-failure',
    },
    projects: [{ name: 'mobile-safari' }],
    webServer: DEV.webServer,
    globalSetup: DEV.globalSetup,   // a reused server must prove it serves this checkout (e2e/server-identity.mjs)
});
