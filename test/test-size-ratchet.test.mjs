// @lane hygiene
/**
 * test-size-ratchet.test.mjs — the test suites may not quietly grow (19 Dec 2026).
 * Run: node scripts/run-tests.mjs test/test-size-ratchet.test.mjs   (part of `npm run test:hygiene`)
 *
 * ── WHY THIS EXISTS ─────────────────────────────────────────────────────────────────────────────
 *
 * The suites are the reason releases do not break, and also the largest thing anyone maintains here:
 * on 19 Dec 2026 about 254,000 lines of tests stood behind about 159,000 lines of app, and they grew by
 * about 3,300 lines in two days. Every module, stylesheet and document already has a ratchet; the tests
 * had none, so a new test was always the cheapest answer — including the one that restates another.
 *
 * ── THE SAME MECHANISM AS THE OTHER RATCHETS ────────────────────────────────────────────────────
 *
 * Read `coordinator-ratchet.test.mjs`'s header for the argument; the rules here are the same shape:
 *   · a cap is SET at the suite's size + 1,000, rounded up to the next 1,000 (`suiteCapFor`,
 *     scripts/ratchet-rules.mjs): 1,000–1,999 lines of room — a few days' honest growth, not a month's;
 *   · caps only go DOWN, and `npm run ratchets:update` lowers them when tests are deleted;
 *   · a raise is a deliberate edit, argued in its commit and in a short comment beside the figure.
 *
 * ── WHAT A GOOD RESPONSE LOOKS LIKE WHEN THIS FAILS ────────────────────────────────────────────
 *
 *   DELETE    — first. A test that restates another (same code path, same inputs, same expectation), a
 *               source-scan that a behaviour test already proves, a case for a feature that has gone.
 *   REPLACE   — several small tests of one helper by ONE test through the production entry point that
 *               reaches the same assertions (CLAUDE.md → "The rule tested, the wiring not").
 *   RAISE     — when the new tests protect something nothing protected before. Legitimate, and deliberate:
 *               raise by what the work needs, say what it guards beside the figure, and let the updater
 *               bring it back down the next time tests leave.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { TEST_SUITES, suiteFiles, suiteLines, suiteCapFor } from '../scripts/ratchet-rules.mjs';

/** Each suite's cap, in lines (`countLines`, summed over `suiteFiles`). Lowered by `npm run ratchets:update`. */
const CAPS = {
    'test/': 183_200,   // 19 Dec 2026: set at 179,934 measured; RAISED 181,000 -> 181,200 (20 Dec, at 181,068 after the not-counted cases were table-driven) for App Speed's `leftBeforeReady` and document-open timing; RAISED 181,200 -> 183,100 (20 Dec, at 183,001) for the sign-in screen, forced password change, About, drawer and roster import's review and entry control driven through their real markup — 355 mutants the suites let through now fail — and the UK-dates, z-index, version-stamp and Google Fonts guards; RAISED 183,100 -> 183,200 (20 Dec, at 183,102) for an outside review of v30.19's four findings — a signed decimal comma, a confirmed premium deleted by a ".", a time alone's holiday note and dates across midnight, and a date past the books — each mutation-proven, nothing else guarding them
    'e2e/':   76_000,   // 19 Dec 2026: set at 72,905 measured; RAISED 74,000 -> 76,000 (the rule's figure at 74,098) for the Pay Calculator's A4 print check and its 1.5x/2x text check (evolution Release 10), which guard what nothing guarded before
};

describe('the test suites may not quietly grow', () => {
    for (const [suite, cap] of Object.entries(CAPS)) {
        test(`${suite} stays within ${cap.toLocaleString('en-GB')} lines`, () => {
            const n = suiteLines(suite);
            assert.ok(n <= cap,
                `${suite} is ${n.toLocaleString('en-GB')} lines, over its ${cap.toLocaleString('en-GB')}-line cap.\n\n`
                + 'Look first for a test that restates another, then for small tests one entry-point test could\n'
                + 'replace. If the new tests guard something nothing guarded before, raise the cap deliberately\n'
                + 'and say what beside it. (This file\'s header has the three responses.)');
        });
    }

    test('every suite is in the table, and every entry is a suite', () => {
        assert.deepEqual(Object.keys(CAPS).sort(), Object.keys(TEST_SUITES).sort());
    });

    test('the measurement reads real files — a suite of none would hold nothing', () => {
        for (const suite of Object.keys(CAPS)) {
            assert.ok(suiteFiles(suite).length > 50, `${suite}: only ${suiteFiles(suite).length} files found — the scan is wrong`);
        }
        assert.ok(suiteFiles('test/').includes('test/test-size-ratchet.test.mjs'), 'this file is in its own suite');
        assert.ok(suiteFiles('test/').some(f => f.startsWith('test/lib/')), 'the helpers in test/lib/ are counted');
        assert.ok(!suiteFiles('e2e/').some(f => f.includes('fixtures/') || f.includes('baselines')), 'data is not counted');
    });

    test('and the caps are not quietly generous', () => {
        // GUARD THE GUARD — a cap far above its suite enforces nothing. Past the rule's own rounding by more
        // than another 1,000 can only mean tests left and the cap did not come down with them.
        const slack = Object.entries(CAPS)
            .filter(([suite, cap]) => cap > suiteCapFor(suiteLines(suite)) + 1000)
            .map(([suite, cap]) => `${suite}: cap ${cap}, suite ${suiteLines(suite)} — run npm run ratchets:update`);
        assert.deepEqual(slack, [], 'a cap has drifted above its suite:\n  ' + slack.join('\n  '));
    });
});
