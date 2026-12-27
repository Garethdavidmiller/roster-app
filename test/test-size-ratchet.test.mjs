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
    'test/': 171_160,   // ← 27 Dec 2026, raised from 171,152: where a team week's name may break. From 171,000: the v31.37 review's four faults, each line that fixes one broken on purpose; one last day asked for in five time zones.
                        // ← 27 Dec 2026, raised from 170,794: the payslip check's five fixes — January's premium first, the pay before tax first where the tax is rough, what a match lists and asks, and a note that outlives the page; 28 deliberate breaks, each now caught. From 170,782: the day panel's two pay cut-off rows, merged beside the help audit. From 170,739: every ? tip held to the screen it explains (owner's pop-up and help audit), which nothing compared. Lowered before it, from 170,747: the lock's own scroll-bar code and its tests went. Raised before that, from 170,745: both link pages once a start day has gone by unagreed. From 170,730: a guide search in a colleague's own words, and January's line on New CEA Link. From 170,650: the Pay audit's two faults, an ending that hid a shortfall and an emptied row the calendar filled again: every test was green with both. From 170,541: the Settings audit, each fault failing on v31.32. From 170,185: the Operations audit — each fault fails on v31.32, or on a line deleted unnoticed. From 170,004: the Admin audit — nobody chosen, times nobody typed, a refusal put right, a worked Sunday in a range; each fails on v31.31. From 169,775: the step a reload leaves, taken over or stepped off, a double tap told from two taps, and the bell's place in the menu; nothing tested either. From 169,565: the payslip's saving, driven without a browser for the first time. From 169,400: a second hand-chosen grade, kept, half kept, covered and undone, and the prompt's button over it. From 169,120: the Pay audit — a figure typed while the calendar, the year fill or a refused save had hold of it, each lost
                        //   before; what the payslip check says at its end; 730 typed for half past seven.
                        // ← 26 Dec 2026, raised from 169,031: which payslip there is to check, and when, from the page after it too (owner); and its fresh review's faults.
                        // ← 26 Dec 2026, raised from 168,800: the look at the website every half hour (owner), and GitHub's own scripts for one run per
                        //   change and one answer, each run on what GitHub can say (owner). The race detector's tests went.
                        // ← 26 Dec 2026, raised from 168,100: one-time codes (owner), the first public endpoint that changes a password: 44 of its lines broken on purpose;
                        //   then what both screens say of one, and claim. The old reset's own tests go with it (SECURITY_RELEASE_PLAN.md → C6).
                        // ← 26 Dec 2026, 40 more: the railway words a plain-English pass must keep (owner).
                        // ← 26 Dec 2026, raised from 168,000: the new CEA link's table held to the chosen design, and a move onto each of its lines.
                        // ← 25 Dec 2026, raised from 167,000: about 100 faults found by reading v31.04, each fixed with the test that was missing
                        //   (a PDF's entry under a hand change, an upload's receipt, a repeated event, the browser stand-in held to the rules).
                        // ← 25 Dec 2026: the recovery of a page whose script never ran, the wrong grade's sheet, and every
                        //   kind of day an absence can sit on (owner): new rules, each broken on purpose first.
                        // ← 24 Dec 2026, raised from 166,300, the whole-app audit: how each function is started, what an error record holds, the
                        //   other security headers, the clean-ups' clock, 10px text, and the decision map. Each was broken on purpose first.
                        // ← 24 Dec 2026: 13 days in a row, and the admin's override of it and of the 12 hours' rest (owner): new rules.
                        // ← 22 Dec 2026: the TEST AUDIT raised it (and it has come down since). Every Node suite was read
                        //   beside its code and each line that could be broken with its test green was given one that fails: what a
                        //   password, an access tier, a push and a document link are handed; the leave file's validator and its
                        //   builder's refusals; the public member table's vocabulary; scans a comment, a string or an @media block
                        //   had switched off. Nothing here duplicates a test that already held its line (each was proved not to).
    'e2e/':   71_621,   // ← 27 Dec 2026, raised from 71,611: a day's type pills measured as the bulk bar's are, as pills and as reach, and New Year's week on a narrow phone. From 71,533: the v31.37 review's four faults on the real pages: a match and an exact amount through a reload, an Undo after a hand edit, a quote in an amount, and the last day read in Sydney. From 71,427: the same five walked on the real page, a reload and the next payslip's page among them. From 71,400: the day panel's card and the leave panel's, whole at three sizes of text and on a laptop. From 71,363: the day panel's pay cut-off measured edge to edge, at three sizes of text, and a dropdown's rows reached from below. From 71,100: the laptop and desktop audit — a file dragged, Team View's whole week beside the menu, a list walked by keyboard, a page left open past midnight, fourteen screens' silent controls — and the payslip with no Hours column, walked line by line, and its £ at twice the text size. From 70,700: "Your Period in Numbers" counted against the grid's own cells, and what it may show and when, and what a High Contrast theme shows of it. From 70,305: the whole-app check — a double tap on every pressed button, the design guide's own sample form, a week that could not be read again; each fails on v31.34. From 70,301: what "today" means on New CEA Link once the link has started. From 70,204: the code card when an answer is lost, what Shift+Tab reaches under a guide's bar, and a double tap in the Year view, each green before its fix. From 70,174: both again in a browser; the second failed there with its unit test green (the save ran before the row was noted). From 69,971: the same Settings faults in a browser. From 69,849: the same Operations faults in a browser. From 69,682: the same Admin faults in a browser, on held saves and failed reads. From 69,560: a notice closed as a page comes back, and somebody who double-taps everything, in a browser. From 69,460: a read landing behind the open day panel, under a finger and on paper. From 69,390: every sheet of the guides and the pay estimate measured on paper. From 69,360: back to CEA after acting up, priced payslip by payslip. From 68,990: the same audit in a browser, on held answers and refused storage: each fails on v31.24, or on a line its reviewer deleted unnoticed.
                        // ← 26 Dec 2026, raised from 68,750: a kind of day or pay shown in grey fails on every state of every page (satin-colour.js;
                        //   owner: "it is a big issue"), which nothing measured; the payslip check's real taps, where it is on a phone's first screen, and the
                        //   five wrong or lost figures its fresh review found.
                        // ← 26 Dec 2026, raised from 68,400: signing in with a one-time code (and once against the real server), Account status's rows that open, and no
                        //   button wider than its job on any state of any page (owner), which nothing measured before.
                        // ← 25 Dec 2026, raised from 68,100: every state of every page held to "no paper with nothing on it", at normal and
                        //   larger text (owner; the list of states moved in from experiments/), and v31.10's menu and Calendar look, which met it here.
                        // ← 25 Dec 2026: the same recovery on six pages, and the next person's own month (owner).
                        // ← 22 Dec 2026, the same audit: the Pay Calculator's money read off the page, the
                        //   Calendar's and Admin's gaps, the guides' landings with scripts refused, tap reach, and helpers that
                        //   now say what they surveyed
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
