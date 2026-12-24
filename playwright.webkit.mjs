// @ts-check
/**
 * playwright.webkit.mjs — the smoke suite under Safari's engine. `npm run test:webkit`.
 *
 * ── WHY ─────────────────────────────────────────────────────────────────────────────────────────
 *
 * iOS is served as fully as Android (CLAUDE.md, "Mobile is primary"), and the app carries many documented
 * Safari workarounds (`transitionend` suppressed on a backgrounded tab, `localStorage` throwing in private
 * mode, the 16px focus-zoom rule). Chromium exercises none of them.
 *
 * Playwright's WebKit is not Safari, and not an iPhone. It catches ENGINE differences: CSS, layout, JavaScript,
 * which APIs exist. It does not reproduce the home-screen app, Safari's storage clearing or its own UI:
 * PHONE_RELEASE_CHECKLIST.md is for those.
 *
 * ── WHERE IT RUNS: A FEW TESTS GATE THE RELEASE; THE REST DO NOT ─────────────────────────────────
 *
 * The whole suite in the deploy gate would double every release's wait and let a WebKit-only flake keep staff on
 * an old version. So a few of its tests gate (`deploy-hosting.yml`'s `safari` job; DECISIONS.md → "A few Safari
 * tests gate the release"), the iPhone project runs in branch CI (`e2e.yml`), and desktop Safari runs nightly
 * (`webkit-nightly.yml`).
 *
 * ── ONE RETRY ON CI ─────────────────────────────────────────────────────────────────────────────
 *
 * An engine difference is deterministic: it fails both attempts, so the job stays red. A slow-runner race passes
 * on the retry and is reported as `flaky` (README.md → "How to read a red `webkit` job"). None locally, where a
 * silent retry would hide the failure being looked at.
 *
 * **THE ONE CASE THAT GETS WRONG.** Both attempts run on the SAME machine, so a race that comes from LOAD fails
 * twice and reads as an engine difference. A day-panel test slept 600ms and then read a transform that is set in a
 * `requestAnimationFrame`, which WebKit throttles hard on a page it is not painting. So before concluding
 * "engine", check whether the assertion waits by SLEEPING: anything gated on a frame, a transition or a network
 * reply must be polled, not slept for longer.
 *
 * ── RUNNING IT LOCALLY: THE BROWSER IS NOT THERE UNTIL YOU PUT IT THERE ──────────────────────────
 *
 *     npx playwright install webkit          # the browser binary; try this alone first
 *     npx playwright install-deps webkit     # its system libraries — apt, so it needs root
 *
 * The advice not to run `playwright install` is about CHROMIUM, which the dev container already has. Without the
 * second command the launch can die listing missing shared objects (gstreamer, libwoff2…), which reads like
 * "unsupported" and is not. One-offs per container: never in a script or a hook.
 *
 * ── SHARDS AND WORKERS ──────────────────────────────────────────────────────────────────────────
 *
 * CI cuts each project into shards by measured time (scripts/ci-shards.mjs; how to re-cut: e2e.yml's smoke job),
 * TWO workers each. Never more: contention between browser workers is what makes this engine flake, and another
 * shard buys the same time on another machine. Sharding needs `fullyParallel` (the shared config sets it): without
 * it a shard takes whole FILES. That is safe while no spec uses `beforeAll`, `afterAll`, `describe.serial` or state
 * shared at the top of a file.
 */
import base from './playwright.config.mjs';
import { devices } from '@playwright/test';

// THE PHONE STAFF CARRY NOW. `devices['iPhone 13']` is 390×844; every iPhone Pro since the 15 is 402×874 at the
// same density. The user agent stays the descriptor's: the ENGINE is what this lane tests, and the app never reads
// the iOS number in it (print-guard.js says why).
export const IPHONE_PRO_VIEWPORT = { width: 402, height: 874 };

export default {
    ...base,
    retries: process.env.CI ? 1 : 0,
    /* A LONGER BUDGET PER TEST, NOT PER ASSERTION. The longest specs are flows of twenty-odd steps, and most of
     * their time on this engine is Playwright's own wait before each click, not the app: a tab's handler and the
     * next paint take 30–170ms, as on Chromium. So a long FLOW gets room and no STEP does. */
    timeout: 60_000,
    /* A LONGER EXPECT BUDGET, BECAUSE OF CONTENTION. Two WebKit workers on four cores push a cold page past the
     * default now and then: never the same test twice, and never on an idle machine, which a real fault would be.
     *
     * **15s IS THE CEILING. DO NOT RAISE IT AGAIN.** At 15s a slowdown an iPhone member would feel can already sit
     * green. If WebKit flakes again the lever is CONTENTION (another shard, fewer workers), which costs CI minutes
     * and no sensitivity. */
    expect: { timeout: 15_000 },
    projects: [
        { name: 'webkit', use: { ...devices['Desktop Safari'] } },
        // Mobile Safari — the iPhone shape (viewport: the note above IPHONE_PRO_VIEWPORT).
        { name: 'mobile-safari', use: { ...devices['iPhone 13'], viewport: IPHONE_PRO_VIEWPORT } },
    ],
};
