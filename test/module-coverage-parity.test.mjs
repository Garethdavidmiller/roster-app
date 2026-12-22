// @ts-check
// @lane hygiene
/**
 * module-coverage-parity.test.mjs — A RUNTIME MODULE THAT NO TEST HAS HEARD OF.
 * Run with: node scripts/run-tests.mjs test/module-coverage-parity.test.mjs
 *
 * ── WHY THIS EXISTS ─────────────────────────────────────────────────────────────────────────────
 *
 * `admin-range-booking.js` — the shared save skeleton behind BOTH the Annual Leave card and the
 * Absence card, the code that decides which member and which dates reach `recordRangeOverrides` —
 * went untested for its entire life. Not thinly tested: no unit suite, no e2e spec, and neither of
 * its two wrappers driven either. It was found by a sweep during a review, not by the estate.
 *
 * That is a strange thing to be possible in a repo with ~5,000 tests, and the reason is worth
 * naming: **every guard here is aimed at a rule somebody thought to write down.** There was nothing
 * asking the negative question — *is there a module nobody thought about at all?* A file with no
 * tests produces no failures, so the suite is greenest exactly where it is blindest, and the more
 * tests the estate accumulates the more convincing that green looks.
 *
 * So this asks the negative question, once, cheaply, and forever.
 *
 * ── WHAT IT CAN AND CANNOT SEE ──────────────────────────────────────────────────────────────────
 *
 * It matches a module's FILENAME anywhere in the test and e2e sources. That is deliberately crude,
 * and crude in the safe direction: it cannot tell a thorough suite from a passing mention, so it
 * will never claim a module is well covered. It can only report the one thing it is sure of — that
 * nothing in the estate so much as names this file.
 *
 * The inverse is the real risk and is handled by the allowlist rather than by cleverness: a module
 * can be exercised thoroughly through BEHAVIOUR without its name appearing anywhere (the three
 * Operations cards are driven by e2e/operations.spec.js through their DOM, never by filename). A first
 * naive cut of this sweep reported twelve modules and ten of them were that case. So an entry here
 * is not "untested" — it is "unnamed, and here is why that is acceptable".
 *
 * ── THE LIST IS A RATCHET ───────────────────────────────────────────────────────────────────────
 *
 * Shrinking it is free. Adding to it is a decision somebody makes, in the commit that adds it, with
 * a reason a reader can disagree with — the same shape as `coordinator-ratchet.test.mjs` and
 * `focus-ring-parity.test.mjs`'s `NO_INDICATOR_EXEMPT`. A new module that nothing names fails here
 * rather than joining the estate silently, which is the whole point: the next
 * `admin-range-booking.js` announces itself on the commit that creates it.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const here = (/** @type {string} */ f) => new URL('./' + f, REPO_ROOT_URL);
const read = (/** @type {string} */ f) => readFileSync(here(f), 'utf8');

/** Not runtime modules: tooling that ships with the repo but never with the app. */
const NOT_RUNTIME = new Set(['eslint.config.js']);

/**
 * Modules no test or spec NAMES, each with the reason that is acceptable.
 *
 * Three legitimate kinds, and nothing else should be here:
 *   · BOOT SHIM — two lines, no branches, and `page-contract-parity.test.mjs` already asserts every
 *     page has one. There is nothing a unit test could add.
 *   · DRIVEN BY BEHAVIOUR — an e2e spec exercises the module through the DOM it owns, so the
 *     coverage is real and only the NAME is absent. Each entry says which spec.
 *   · EXECUTED THROUGH ITS IMPORTER — a split-out piece whose single importer a unit suite loads
 *     for real (not mocked), so every line of it runs under that suite. Each entry names both.
 */
const UNNAMED_BY_DESIGN = {
    'operations-boot.js': 'boot shim — 12 lines, no branches; page-contract-parity asserts it exists',
    'admin-boot.js':      'boot shim — 12 lines, no branches; page-contract-parity asserts it exists',
    'settings-boot.js':   'boot shim — 12 lines, no branches; page-contract-parity asserts it exists',
    // These were named by sw-asset-check's preload table until the preloads became generated
    // (scripts/generate-copies.mjs reads them from scripts/app-pages.mjs, which names no file).
    // (link-designer-boot.js left on 18 Dec 2026: link-designer-paused.test.mjs drives the page through it.)
    'paycalc-boot.js':    'boot shim — 12 lines, no branches; page-contract-parity asserts it exists',
    'links-selector-boot.js':     'boot shim — 12 lines, no branches; page-contract-parity asserts it exists',

    'settings-install-card.js': 'driven through its card by e2e/settings.spec.js ("settings: an iPhone in a browser is told to install, not that it is all set"); its rule is installNeed, held by settings-status.test.mjs',

    // ── Added at the v24.28 review, when the corpus stopped counting COMMENTS as coverage ──────
    // Each was "named" only by a comment somewhere. Every reason below was checked against the spec
    // it cites; the three that were NOT covered by anything (calendar-keyboard's arrow keys,
    // error-reporter's wiring, paycalc-sticky-total, calendar-notif-prompt) got suites instead.
    'admin-time-inputs.js':  'driven by e2e/admin-week-grid.spec.js ("admin: a week-grid time box formats as typed, moves on, and flags an impossible time"); its typing rule is clock-input.js, unit-tested by clock-input.test.mjs',
    'admin-week-swipe.js':   'driven by e2e/admin-week-grid.spec.js ("the week label follows the swipe", "the week arrows and the swipe move the same state")',
    // paycalc-card-inputs.js (the two money cards' listeners, 1 Dec 2026) left this list on 19 Dec 2026: paycalc-money-boxes.test.mjs names it.
    // Added 1 Dec 2026: a piece of the Link Designer's page, moved out of link-designer-app.js verbatim. (Its twin,
    // link-designer-paused.js, left this list on 18 Dec 2026 for a suite of its own.)
    'link-designer-save-row.js': 'driven by e2e/link-designer.spec.js ("links: after a save with no server stamp, the masthead and the save row show the same new time", "links: \\"Start with a blank grid\\" says what happened on the empty state, and the line goes once a design opens")',

    // ── THE CLOUD FUNCTIONS (whole-app check, 18 Dec 2026) — the auth, reset and roster-parse endpoints live there,
    // and the sweep read root modules only. A Functions module is NAMED as `functions/<name>` (with or without `.js`).
    'functions/account-reads.js': 'executed through its importer functions/auth-endpoints.js, which auth-endpoints.test.mjs loads for real (getSignInStats, getAccountSetupGaps)',
    'functions/admin-recipients.js': 'executed through its importers functions/error-log-notify.js and functions/pay-reminder.js, which error-log-notify.test.mjs and documents-endpoints.test.mjs load for real (firebase-admin stubbed)',
    'functions/caught.js': 'executed through every Functions module that catches (fieldsOf), each loaded for real by its own suite; one line that reads an unknown caught value',

    // ── NO GENUINE GAPS REMAIN ──────────────────────────────────────────────────────────────────
    // `paycalc-year-card.js` sat here from v23.69 as the one entry that was debt rather than a
    // decision, with the external reviewer's own ordering attached — test it eventually, but
    // nowhere near above the Admin range writer. It was paid at v23.71 by
    // `paycalc-year-card.test.mjs`, and writing that suite found a real defect (a fill that threw
    // left a dead, relabelled button and said nothing), which is the argument for this file in one
    // line: the module nobody had thought about was the module with the bug in it.
    //
    // Every entry above is now a DECISION — a boot shim, or a module an e2e spec drives through
    // its DOM. Keep it that way: a "KNOWN GAP" entry is a legitimate thing to add when the honest
    // answer is not-yet, but it should be uncomfortable to leave, and it should never be the
    // quickest way past a failing run.
};

/** THIS FILE IS EXCLUDED FROM ITS OWN CORPUS, and that is load-bearing rather than tidy.
 *  `UNNAMED_BY_DESIGN` spells out every exempt module's filename, so including this file would make
 *  the allowlist name its own entries — every exemption would read as "covered", the stale check
 *  would fire on all of them at once, and the main check would be satisfied by the very list it is
 *  meant to police. A guard that reads its own answer back is not a guard. */
const SELF = 'module-coverage-parity.test.mjs';

/** …and for the same reason `any-ratchet.test.mjs` is left out: its table names every module that holds
 *  an `{any}` — a count of type-checker gaps, not a test of what the module does. Read as coverage, it
 *  would have answered "named" for well over a hundred modules at once, this check's blind spot. */
const NAMES_WITHOUT_TESTING = new Set([SELF, 'any-ratchet.test.mjs']);

/** COMMENTS ARE NOT COVERAGE (v24.28 review). The corpus used to be the raw text, so a test whose
 *  header merely MENTIONED a module — "see also calendar-keyboard.js", a cross-reference, a history
 *  note — counted as naming it, and the sweep went quiet for exactly the module it exists to find.
 *  Only code counts now. The same strip storage-key-parity.test.mjs uses (a test file cannot be
 *  imported without running its suite, so it is copied rather than shared). */
function stripComments(/** @type {string} */ src) {
    return src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/[^\n]*/g, '$1 ');
}

/** The corpus and the module list are read once and shared by the tests below (the hygiene audit's C3,
 *  20 Dec 2026: each test re-read and re-stripped every test file and spec, about a second apiece). */
let corpusOnce = /** @type {string | null} */ (null);
function testCorpus() {
    corpusOnce ??= readCorpus();
    return corpusOnce;
}

function readCorpus() {
    return [
        ...readdirSync(here('test/')).filter(f => f.endsWith('.test.mjs') && !NAMES_WITHOUT_TESTING.has(f)).map(f => read('test/' + f)),
        ...readdirSync(here('e2e')).filter(f => f.endsWith('.js'))
            .map(f => readFileSync(new URL('./e2e/' + f, REPO_ROOT_URL), 'utf8')),
    ].map(stripComments).join('\n');
}

/** Every runtime module: the root's, and the Cloud Functions' as `functions/<name>.js`. Read once. */
let modulesOnce = /** @type {string[] | null} */ (null);
const runtimeModules = () => (modulesOnce ??= [
    ...readdirSync(here('')).filter(f => f.endsWith('.js') && !f.includes('.test.') && !NOT_RUNTIME.has(f)),
    ...readdirSync(here('functions/')).filter(f => f.endsWith('.js')).map(f => `functions/${f}`),
]);
/** Does the corpus name `m`? A Functions module is required without its `.js` (`require('../functions/push')`), so it
 *  counts with or without it — but never as the start of a longer name. @param {string} corpus @param {string} m */
const names = (corpus, m) => (m.startsWith('functions/')
    ? new RegExp(`${m.replace(/\.js$/, '').replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&')}(?:\\.js)?(?![\\w-])`).test(corpus)
    : corpus.includes(m));

describe('every runtime module is known to the test estate', () => {
    test('a module nothing names is either a boot shim or declared, with a reason', () => {
        const modules = runtimeModules();
        assert.ok(modules.length > 100, `only ${modules.length} modules found — this test is checking nothing`);
        assert.ok(modules.filter(m => m.startsWith('functions/')).length > 20, 'the Functions modules were not read');

        const corpus = testCorpus();

        const unnamed = modules.filter(m => !names(corpus, m));
        const undeclared = unnamed.filter(m => !(m in UNNAMED_BY_DESIGN));

        assert.deepEqual(undeclared, [],
            'no test and no e2e spec so much as NAMES these modules:\n  ' + undeclared.join('\n  ') +
            '\n\nThat is how admin-range-booking.js — the shared save path behind both booking cards —\n' +
            'went its whole life untested. Give it a suite, or add it to UNNAMED_BY_DESIGN with the\n' +
            'reason it does not need one (a boot shim, or an e2e spec that drives it through the DOM,\n' +
            'named). An entry there is a decision; silence is not.');
    });

    test('the allowlist has no stale entries', () => {
        // A ratchet needs teeth in BOTH directions. An entry left behind after a module gains a
        // suite makes the list read as longer-standing debt than it is, and a guard whose exemptions
        // nobody prunes stops being read at all.
        const modules = new Set(runtimeModules());
        const corpus = testCorpus();

        const stale = Object.keys(UNNAMED_BY_DESIGN).filter(m => !modules.has(m) || names(corpus, m));
        assert.deepEqual(stale, [],
            'these are listed as unnamed but are now named by a test (or no longer exist). Remove\n' +
            'them from UNNAMED_BY_DESIGN — the list may only shrink:\n  ' + stale.join('\n  '));
    });

    // A REASON THAT QUOTES A TEST IS ONLY AS TRUE AS THAT TEST (test audit, 22 Dec 2026). "Driven by e2e/x.spec.js
    // ("…")" is the whole of such a module's coverage, and nothing read it back: renaming or deleting the quoted test left
    // the module with no test at all and this file green. So every spec a reason names is read, each title it quotes
    // must still be a test there, and every suite it names must still be a file.
    test('every spec a reason leans on still holds the test it quotes, and every suite it names exists', () => {
        const stale = [];
        let quoted = 0;
        for (const [m, why] of Object.entries(UNNAMED_BY_DESIGN)) {
            for (const [, spec, list] of why.matchAll(/(e2e\/[\w-]+\.spec\.js) \(((?:"(?:[^"\\]|\\.)*"(?:, )?)+)\)/g)) {
                if (!existsSync(here(spec))) { stale.push(`${m}: ${spec} is gone`); continue; }
                const titles = read(spec).split('\n').filter(l => /^\s*test(?:\.\w+)*\(/.test(l)).join('\n');
                for (const [, title] of list.matchAll(/"((?:[^"\\]|\\.)*)"/g)) {
                    quoted++;
                    if (!titles.includes(title.replace(/\\"/g, '"'))) stale.push(`${m}: ${spec} has no test titled "${title}"`);
                }
            }
            for (const [suite] of why.matchAll(/[\w-]+\.test\.mjs/g)) {
                if (!existsSync(here('test/' + suite))) stale.push(`${m}: test/${suite} is gone`);
            }
        }
        assert.ok(quoted >= 6, `premise: only ${quoted} quoted spec titles were read out of the reasons`);
        assert.deepEqual(stale, [],
            'these reasons name a test that is no longer there, so the module they excuse may have no test at all:\n  '
            + stale.join('\n  '));
    });

    test('every reason is a real sentence, not a placeholder', () => {
        // The list is only worth having if a reader can disagree with an entry. "TODO" cannot be
        // disagreed with.
        const weak = Object.entries(UNNAMED_BY_DESIGN)
            .filter(([, why]) => why.trim().length < 25 || /^(todo|n\/a|none|-)$/i.test(why.trim()))
            .map(([m, why]) => `${m}: ${JSON.stringify(why)}`);
        assert.deepEqual(weak, [], 'these exemptions do not say anything:\n  ' + weak.join('\n  '));
    });
});
