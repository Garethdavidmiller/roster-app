// Playwright config for the VISUAL-REGRESSION baseline suite (e2e/visual.spec.js).
//
// Why a separate config (mirrors playwright.csp.mjs): the smoke run (playwright.config.mjs)
// asserts BEHAVIOUR and must stay fast and environment-agnostic. Pixel screenshots are
// environment-sensitive (font rasteriser, GPU), so they live here as an OPT-IN tool
// (`npm run test:visual`) and are excluded from the smoke run (testIgnore in the main config).
// The baselines committed under e2e/visual-baselines/ are CI's render: a container's differs even on
// the same browser build (README.md → "The test lanes"). Take a changed one from the
// pull request's `visual-diffs` artifact — `node scripts/refresh-visual-baselines.mjs <the unzipped
// artifact>` copies each failed screenshot's CI render over its baseline (README.md, test lanes).
//
// **`=all` is for a deliberate sweep, not the everyday refresh.** A bare `--update-snapshots`
// rewrites a baseline only when its comparison FAILED, so one that drifted but stayed inside the
// tolerance below can never be refreshed that way (found v18.95, three files deep). `=all` rewrites
// unconditionally — 21 baselines for one real change on 14 Sep 2026 — so `git diff` the result and
// keep only the regions you meant to change.
//
// Determinism levers (in the spec): the page clock is pinned to a fixed instant so the
// calendar/pay period are stable; Firebase is stubbed (fixtures.js) so every read is empty;
// a fixed member is seeded and every one-time overlay is pre-dismissed; fonts are awaited
// before capture; animations are disabled. Together these make the pixels reproducible.

import { defineConfig, devices } from '@playwright/test';
import { devServer, timezoneId } from './e2e/dev-server.mjs';

// One decision, shared with `baseURL` so the two cannot disagree: which port this
// CHECKOUT serves on, and therefore which running server may be reused. See
// e2e/dev-server.mjs — a fixed port let one worktree's run adopt another's server.
const DEV = devServer(4001);

export default defineConfig({
    testDir: './e2e',
    // TWO specs, and the second locks PAPER rather than the screen. `print-visual.spec.js` renders
    // the real PDF and rasterises page 1, so it belongs to this lane's tolerances and its
    // report-only CI job rather than to the behavioural smoke run — and it must be named here,
    // because a bare 'visual.spec.js' would have left it matched by nothing and run by nobody.
    testMatch: ['visual.spec.js', 'print-visual.spec.js'],
    timeout: 30_000,
    expect: {
        timeout: 10_000,
        toHaveScreenshot: {
            // threshold = per-pixel colour sensitivity (pixelmatch YIQ); 0.15 ignores sub-pixel anti-aliasing shimmer.
            // maxDiffPixelRatio = how much of the page may differ before we call it a regression.
            //
            // 0.001, on evidence: at 0.003 three baselines had drifted, one of them a visibly different label, and the
            // suite passed. Two renders on one machine are byte-identical, so this is still room to spare.
            //
            // A PASSING COMPARISON IS NOT "NOTHING MOVED". A tick and its short label once moved 240px into the right
            // column and passed: its pixels, counted where they left and where they arrived, came to less than 0.001 of
            // the frame. Where the point of a change is WHERE something sits, assert the geometry and re-baseline with
            // `--update-snapshots=all`; do not read a green lane as agreement.
            threshold: 0.15,
            maxDiffPixelRatio: 0.001,
            animations: 'disabled',
            caret: 'hide',
            scale: 'css',
        },
    },
    retries: 0,
    // A stray `test.only` must not quietly shrink this lane to one test on CI (runner-parity.test.mjs).
    forbidOnly: !!process.env.CI,
    reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
    // One flat folder of baselines, named only by the screenshot arg (one project, so no
    // project/platform suffix needed) — keeps the committed set easy to eyeball in review.
    snapshotPathTemplate: 'e2e/visual-baselines/{arg}{ext}',
    use: {
        baseURL: DEV.baseURL,
        timezoneId,
        serviceWorkers: 'block',
        trace: 'retain-on-failure',
    },
    // Single desktop Chromium project; each test sets its own viewport (desktop or mobile
    // width) so there is exactly one baseline per screenshot call.
    projects: [
        { name: 'visual', use: { ...devices['Desktop Chrome'] } },
    ],
    webServer: DEV.webServer,
    globalSetup: DEV.globalSetup,   // a reused server must prove it serves this checkout (e2e/server-identity.mjs)
});
