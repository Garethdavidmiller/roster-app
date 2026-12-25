// @lane hygiene
/**
 * runner-parity.test.mjs — AN OPT-IN SPEC MUST NOT RUN IN THE BEHAVIOURAL LANES.
 * Run: node scripts/run-tests.mjs test/runner-parity.test.mjs   (part of `npm run test:hygiene`)
 *
 * ── WHY THIS FILE EXISTS ────────────────────────────────────────────────────────────────────────
 *
 * `playwright.config.mjs` points at `./e2e` and runs EVERYTHING in it except what `testIgnore`
 * names. Some specs are opt-in and have their own config — the CSP proof, the offline proof, the
 * live health check, the pixel suites and the signed-in journeys — and each one is kept out of the default run by a
 * entry in that single list — hand-typed until 4 Dec 2026, written by `npm run generate:copies` since.
 *
 * `playwright.webkit.mjs` spreads the base config, so it inherits the same list. **One omission
 * therefore leaks into three lanes at once**, and two of them are gates.
 *
 * That is not a hypothetical. `visual-webkit.spec.js` was added at v23.71 and not listed:
 * `smoke` and both `mobile-safari` shards each picked up its six baselines, compared them against
 * the wrong engine's committed PNGs, and failed twelve tests apiece. The suite itself was correct
 * and passing in its own lane the whole time — `visual-webkit` was green on the same run.
 *
 * The failure is also badly disguised. A pixel spec run in the wrong lane does not error with
 * anything resembling "this should not be here"; it reports a screenshot mismatch, which reads
 * like a genuine visual regression and sends the next person to regenerate baselines that were
 * never wrong.
 *
 * ── THE LIST IS WRITTEN, NOT CHECKED (4 Dec 2026) ───────────────────────────────────────────────
 *
 * Until 4 Dec 2026 this file read every opt-in config's `testMatch` and failed when the base
 * `testIgnore` missed one, or held one no config claimed (a spec that runs NOWHERE). Now
 * `npm run generate:copies` (scripts/generate-copies.mjs → playwright-ignore) WRITES `testIgnore`
 * from those same `testMatch` lists, so the two cannot disagree in either direction, and
 * generated-copies.test.mjs fails when the committed line is stale. What stays here is the reader's
 * one subtle rule — a `testMatch` inside `projects:` narrows a lane and is not a lane of its own —
 * and the two rules that are not copies: no lane can be quietly focused, and a second tab of the
 * app carries the suite's routes.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { PLAYWRIGHT_BASE, laneHead, optInConfigs, specList } from '../scripts/generate-copies.mjs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const ROOT = fileURLToPath(REPO_ROOT_URL);
const BASE = PLAYWRIGHT_BASE;

const configs = optInConfigs().map(f => ({ file: f, src: readFileSync(join(ROOT, f), 'utf8') }));
const baseSrc = readFileSync(join(ROOT, BASE), 'utf8');

describe('the opt-in lanes are read as the generator reads them', () => {
    test('guard the guard — the configs were actually found, the e2e/ one included', () => {
        assert.ok(configs.length >= 4, `only ${configs.length} opt-in configs found — the generator is reading nothing`);
        assert.ok(configs.some(c => c.file.startsWith('e2e/')),
            'no config found in e2e/ — the signed-in lane\'s lives there, so the folder has stopped being read');
    });

    test('a testMatch inside projects narrows a lane — it is not a lane of its own', () => {
        // The shape playwright.webkit.mjs would have with its constant written out: no testMatch at
        // the top, one per project. Read as a lane's, the generator would write the Link Designer
        // specs into testIgnore, and take them out of the deploy gate's Chromium smoke.
        const narrowed = "export default {\n    ...base,\n    projects: [\n"
            + "        { name: 'one-links', testMatch: 'links*.spec.js' },\n    ],\n};";
        assert.equal(specList(laneHead(narrowed), 'testMatch'), null,
            'a project\'s testMatch was read as the lane\'s own specs');
        const lane = "export default {\n    testMatch: ['own.spec.js'],\n    projects: [{ name: 'one' }],\n};";
        assert.deepEqual(specList(laneHead(lane), 'testMatch'), ['own.spec.js'], 'a lane\'s own testMatch is still read');
    });
});

// ── A STRAY `test.only` MUST NOT QUIETLY SHRINK A LANE (test audit, 7 Nov 2026) ─────────────────────
//
// When any `test.only` or `describe.only` is present, Playwright runs ONLY the focused tests and
// reports the result as an ordinary green run. Until this guard no config set `forbidOnly`, so a single
// leftover `.only` would have made branch CI and the Hosting deploy gate run one test and pass — the
// whole suite gone, nothing red, and nothing in the summary to say so. `forbidOnly: !!process.env.CI`
// makes it an error on every CI runner ("item focused with '.only' is not allowed", measured) and
// leaves it usable locally, which is what `.only` is for.
//
// Node's runner does not need this: it ignores `.only` unless started with `--test-only`, and no
// script here passes that flag.
describe('no lane can be quietly focused', () => {
    /** True when a non-comment line of `src` sets forbidOnly from CI. A commented-out line does not count. */
    const forbids = (src) => src.split('\n').some(l => /^\s*forbidOnly:\s*!!process\.env\.CI\s*,/.test(l));
    const all = [{ file: BASE, src: baseSrc }, ...configs];

    test('every Playwright config refuses `.only` on CI, or inherits that from the base', () => {
        assert.ok(forbids(baseSrc), `${BASE} must set \`forbidOnly: !!process.env.CI\``);
        const missing = all.filter(({ src }) => !forbids(src) && !/\.\.\.base\b/.test(src)).map(c => c.file);
        assert.deepEqual(missing, [],
            'these configs do not set `forbidOnly: !!process.env.CI`, so a stray `test.only` would make\n'
            + 'their lane run one test and report green:\n  ' + missing.join('\n  '));
    });

    test('and a config that spreads the base does not switch it back off', () => {
        const overrides = all.filter(({ src }) => /\.\.\.base\b/.test(src)
            && src.split('\n').some(l => /^\s*forbidOnly\s*:/.test(l) && !/!!process\.env\.CI/.test(l)))
            .map(c => c.file);
        assert.deepEqual(overrides, [], `these configs override the base's forbidOnly: ${overrides.join(', ')}`);
    });
});

// ── EVERY LANE BLOCKS THE SERVICE WORKER, BUT THE ONE THAT TESTS IT (whole-app check, 18 Dec 2026) ─────
// A registered worker `clients.claim()`s the page, and its fetches never reach `page.route` — the Firebase
// stub's included (playwright.config.mjs says why). The WebKit visual lane alone left it allowed, so its
// determinism rested on the worker not registering in time. The offline lane allows it on purpose.
describe('no lane lets the service worker past the routes by accident', () => {
    const ALLOWED = new Map([['playwright.offline.mjs', 'the offline lane tests the worker itself']]);
    const sets = (/** @type {string} */ src, /** @type {string} */ value) =>
        src.split('\n').some(l => new RegExp(`^\\s*serviceWorkers:\\s*'${value}'\\s*,`).test(l));

    test('every config blocks it, or inherits the base\'s block, or is named with why it may not', () => {
        assert.ok(sets(baseSrc, 'block'), `${BASE} must set \`serviceWorkers: 'block'\``);
        const open = configs.filter(({ file, src }) => (ALLOWED.has(file) ? !sets(src, 'allow')
            : !sets(src, 'block') && !(/\.\.\.base\b/.test(src) && !/^\s*serviceWorkers\s*:/m.test(src))))
            .map(c => c.file);
        assert.deepEqual(open, [], `these configs let a service worker take over the page: ${open.join(', ')}`);
        for (const file of ALLOWED.keys()) assert.ok(configs.some(c => c.file === file), `ALLOWED names ${file}, which is gone`);
    });
});

// ── THE EVERYDAY LANES CANNOT REACH THE INTERNET (25 Dec 2026) ─────
// Two throwaway specs importing `@playwright/test`, not ./fixtures.js, had no Firebase stub: they loaded the real SDK, and
// their pages could try to sign in to the real project. The base and its WebKit twin now send all but this machine nowhere.
test('the base config sends everything but this machine to a port nobody listens on, and no lane that spreads it undoes that', () => {
    assert.match(baseSrc, /^\s*proxy: \{ server: 'http:\/\/127\.0\.0\.1:9', bypass: '127\.0\.0\.1,localhost' \},$/m);
    assert.deepEqual(configs.filter(({ src }) => /\.\.\.base\b/.test(src) && /^\s*proxy\s*:/m.test(src)).map(c => c.file), []);
});

// ── A SECOND TAB OF THE APP IS OPENED THROUGH `appTab` (review of v27.14, 27 Nov 2026) ──────────────
// The `page` fixture puts the suite's routes (the Firebase stand-in above all) on the test's own page, and
// a bare `newPage()` has none: that tab loads the real SDK, which needs the network. Two Pay tests passed
// on CI, which has the network, and failed wherever it had not. `appTab`/`freshBrowser` (e2e/fixtures.js)
// carry the routes. The pages that need no app — a blank page that decodes a screenshot, the real site,
// the emulator lane with its own wiring — are named here, each with why.
test('every spec opens a second tab of the app through appTab or freshBrowser, never a bare newPage()', () => {
    const MAY_USE_NEW_PAGE = {
        'calendar-day-detail.spec.js': 'a blank page that decodes a screenshot',
        'live.spec.js': 'the real site, on purpose',
        'signed-in.spec.js': 'the emulator lane, wired by wireToEmulators',
    };
    const bare = readdirSync(join(ROOT, 'e2e')).filter(f => f.endsWith('.spec.js') && !(f in MAY_USE_NEW_PAGE))
        .filter(f => /\.newPage\(\)/.test(readFileSync(join(ROOT, 'e2e', f), 'utf8')));
    assert.deepEqual(bare, [], `these specs open a tab with no routes — use appTab(context) or freshBrowser(browser, info): ${bare.join(', ')}`);
    for (const f of Object.keys(MAY_USE_NEW_PAGE)) {
        assert.match(readFileSync(join(ROOT, 'e2e', f), 'utf8'), /\.newPage\(\)/, `${f} no longer opens a bare tab — take it off the list`);
    }
});
