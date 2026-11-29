// Playwright smoke-test configuration.
// Browser binaries are installed via: npx playwright install --with-deps chromium
// Run locally: npx playwright test
// Run in CI: see .github/workflows/e2e.yml

import { defineConfig, devices } from '@playwright/test';
import { devServer } from './e2e/dev-server.mjs';

// One decision, shared with `baseURL` so the two cannot disagree: which port this
// CHECKOUT serves on, and therefore which running server may be reused. See
// e2e/dev-server.mjs — a fixed port let one worktree's run adopt another's server.
const DEV = devServer(4001);

export default defineConfig({
    testDir: './e2e',
    // These specs are excluded from the smoke run, each because another config owns it:
    //  • csp.spec.js — the deployed-CSP proof (playwright.csp.mjs + `npm run test:csp`): needs the
    //    Firebase Hosting emulator's real CSP header, which this http-server-backed config doesn't serve.
    //  • visual.spec.js and print-visual.spec.js — the visual-regression baselines (playwright.visual.mjs
    //    + `npm run test:visual`): pixel diffs are environment-sensitive, so they're an opt-in tool, not
    //    a behavioural gate. visual-webkit.spec.js is the same for Safari's engine (its own config).
    //  • offline.spec.js — the offline SW integration test (playwright.offline.mjs + `npm run
    //    test:offline`): needs `serviceWorkers: 'allow'`, the opposite of this config's block.
    //  • live.spec.js — the deployment health check against the real site (playwright.live.mjs).
    //  • signed-in.spec.js — the real Firebase SDK against the emulators (e2e/playwright.signed-in.mjs
    //    + `npm run test:signed-in`): it needs the Auth, Firestore and Functions emulators running.
    // EVERY opt-in spec that has its own config must be here, or the behavioural lanes run it —
    // and `playwright.webkit.mjs` spreads this config, so one omission leaks into BOTH. That is not
    // hypothetical: `visual-webkit.spec.js` was added at v23.71 and not listed, so `smoke` and two
    // WebKit shards each tried to run six baselines against the wrong engine's PNGs and failed 12
    // tests apiece. `runner-parity.test.mjs` now DERIVES this requirement from the configs rather
    // than trusting the next person to remember the list.
    testIgnore: ['csp.spec.js', 'visual.spec.js', 'print-visual.spec.js', 'visual-webkit.spec.js', 'offline.spec.js', 'live.spec.js', 'signed-in.spec.js'],

    // The Firebase SDK is stubbed at the network layer (e2e/fixtures.js), so pages
    // load from the local http-server only — no CDN cold-start to wait on. These
    // timeouts are comfortably generous for purely-local hermetic loads.
    timeout: 30_000,
    expect: { timeout: 10_000 },

    // ONE RETRY IN CI, NONE LOCALLY (v23.45). This line read `retries: 0` on the reasoning that
    // "with the CDN dependency removed the tests are deterministic, so a failure is a real failure".
    // The first half is true and the second does not follow: removing the CDN made the suite
    // hermetic with respect to the NETWORK, not with respect to its own webServer. On 9 Sep 2026 the
    // DEPLOY GATE failed on the 1,130th test of a 12.5-minute run with
    //
    //     route.fetch: read ECONNRESET — GET http://127.0.0.1:4001/roster-data.js
    //
    // — the local static server dropping a socket under load, inside `fixtures.js`'s own route
    // handler. Not an assertion, not a timeout, and nothing a test could be written to avoid. It
    // cost a production deploy: v23.42 merged and did not ship until somebody re-ran the job by
    // hand. That is the whole argument — the gate's failures are not all real failures, and the one
    // kind that is not is exactly the kind a retry settles.
    //
    // The old comment's two objections were checked rather than inherited:
    //   · The "exit-code-1-on-pass" behaviour of Playwright 1.51+ does NOT occur at the pinned
    //     1.64.1. Measured with a spec that fails once and passes on retry: reported as `1 flaky`,
    //     process exits 0 — first at 1.56.1, again at the 1.63.0 upgrade (3 Nov 2026), and at
    //     1.64.1 (10 November 2026). Re-measure when the pin moves.
    //   · A retry does not LAUNDER a flaky test. That same run prints `1 flaky` rather than
    //     `1 passed`, so the signal survives — which is the property that makes this safe and the
    //     reason the count is worth reading when a job takes longer than usual.
    //
    // CI ONLY, because a flake in front of a developer should be seen immediately; the run cost is
    // one test, not a second suite. Same shape as `playwright.webkit.mjs`, which has carried
    // `retries: process.env.CI ? 1 : 0` for its own documented flake history.
    //
    // WHAT THIS TRADE ACCEPTS: a test that becomes genuinely flaky now passes the gate while
    // printing `flaky`, and nobody is forced to look. Revisit if a flake count above 1 becomes
    // routine, or if a real regression is ever found to have reached main behind one.
    retries: process.env.CI ? 1 : 0,
    // A stray `test.only` must not quietly shrink this lane to one test on CI (runner-parity.test.mjs).
    forbidOnly: !!process.env.CI,
    // EVERY TEST IS ITS OWN GROUP (12 Nov 2026), so CI can shard each project and the Hosting deploy's
    // gate stops being the longest wait in a release. Playwright shards by test GROUP, and with this off
    // a group is a whole FILE: link-designer.spec.js or operations.spec.js would hold one shard for its full
    // serial time however many shards there were. playwright.webkit.mjs has run the same specs this
    // way since v22.23, which is the evidence it is safe — no spec here uses `beforeAll`, `afterAll`,
    // `describe.serial` or module-level mutable state. Set here, not as a CI flag, so a local run
    // schedules tests the way the gate does; e2e.yml's smoke job has the shard measurements.
    fullyParallel: true,

    // Explicit reporter prevents Playwright 1.50+ from auto-adding the GitHub Actions
    // reporter when GITHUB_ACTIONS=true — that auto-reporter has its own exit-code
    // accounting that can return 1 even when all tests pass.
    // …and `e2e/flaky-reporter.mjs` names any test that passed only on its retry, where it will be seen.
    reporter: process.env.CI ? [['list'], ['html', { open: 'never' }], ['./e2e/flaky-reporter.mjs']] : 'list',

    use: {
        // 127.0.0.1, not "localhost": on CI runners "localhost" can resolve to IPv6
        // ::1 first, while http-server binds IPv4 only — that mismatch makes the
        // webServer readiness probe (and every page.goto) hang then fail. Pinning
        // both sides to 127.0.0.1 removes the ambiguity.
        baseURL: DEV.baseURL,
        // Block service workers in tests: the app's SW (network-first, skipWaiting)
        // would otherwise intercept fetches and compete with the Firebase route stub.
        // Playwright's block makes `register()` resolve to nothing (with a console warning),
        // and sw-register.js's catch absorbs the TypeError reading `registration.waiting`
        // that follows ("[SW] Registration failed" in every smoke test's console). So
        // blocking is safe, and keeps the network fully under page.route's control.
        serviceWorkers: 'block',
        // Keep a trace for any failure so CI runs are debuggable without a retry.
        trace: 'retain-on-failure',
    },

    projects: [
        // Desktop Chromium — catches JS/module bugs at ≥768px
        { name: 'chromium', use: { ...devices['Desktop Chrome'] } },

        // Pixel 5 (Android, 393px wide) — catches mobile-only CSS/layout on Chromium
        { name: 'mobile-chrome', use: { ...devices['Pixel 5'] } },
    ],

    // Start a local static file server before the tests, stop it after.
    // -a 127.0.0.1 forces an IPv4 bind that matches baseURL/url above.
    // -c-1 disables http-server's default 1-hour cache so SW/JS changes are visible.
    // --silent suppresses the per-request log spam during test runs.
    // The command, its url and `baseURL` all come from one call, because a port changed in one
    // of them and not the others is a readiness probe that HANGS rather than an error. Reuse is
    // still on locally, on a port derived from the CHECKOUT — but two checkouts can draw the same
    // port, so the globalSetup makes an adopted server PROVE it serves these files before any test
    // runs. See e2e/dev-server.mjs for what went wrong, twice.
    webServer: DEV.webServer,
    globalSetup: DEV.globalSetup,
});
