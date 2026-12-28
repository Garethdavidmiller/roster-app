// @lane hygiene
/**
 * changed-specs.test.mjs — which browser tests a pull request changed (scripts/changed-specs.mjs), and that the job that
 * runs them in computer Safari uses it. Missing a changed test is the failure that matters: it merges unseen by Safari.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { changedLines, testsListed, testsToRun } from '../scripts/changed-specs.mjs';

const SPEC = [
    "import { test } from './fixtures.js';",       // 1
    'const OPEN = 5;',                              // 2
    'async function openIt(page) {',                // 3
    '    await page.goto(OPEN);',                   // 4
    '}',                                            // 5
    "test('one', async ({ page }) => {",            // 6
    '    await openIt(page);',                      // 7
    '});',                                          // 8
    'for (const w of [',                            // 9
    '    390,',                                     // 10
    ']) {',                                         // 11
    '    test(`at ${w}`, async () => {',            // 12
    '        await x();',                           // 13
    '    });',                                      // 14
    '    test(`again at ${w}`, async () => {',      // 15
    '        await y();',                           // 16
    '    });',                                      // 17
    '}',                                            // 18
].join('\n');
const TESTS = [6, 12, 15];
const run = (/** @type {number[]} */ lines) => testsToRun(SPEC, lines, TESTS);

describe('which tests a changed line belongs to', () => {
    test('a line inside a test is that test', () => {
        assert.deepEqual(run([7]), [6]);
        assert.deepEqual(run([6]), [6], 'its first line');
        assert.deepEqual(run([8]), [6], 'its last');
        assert.deepEqual(run([13]), [12]);
        assert.deepEqual(run([16, 7]), [6, 15]);
    });
    test('a loop’s own rows are every test in the loop', () => assert.deepEqual(run([10]), [12, 15]));
    test('in a loop or a describe but in none of its tests: every test there, wherever it sits', () => {
        const src = ["test.describe('a', () => {", "    test('one', () => {", '        x();', '    });', '    const helper = () => {', '        y();',
            '    };', "    test('two', () => {", '        helper();', '    });', "    test('short', () => z());", '    test.beforeEach(() => {', '        w();', '    });', '});'].join('\n');
        const at = (/** @type {number} */ n) => testsToRun(src, [n], [2, 8, 11]);
        assert.deepEqual(at(3), [2]);
        assert.deepEqual(at(6), [2, 8, 11], 'a helper after the first test');
        assert.deepEqual(at(13), [2, 8, 11], 'a beforeEach after them all');
        assert.deepEqual(at(9), [8]);
        assert.deepEqual(at(11), [11], 'a test on one line');
    });
    test('a helper, a constant or an import is the whole file', () => {
        for (const n of [1, 2, 4]) assert.equal(run([n]), null, `line ${n}`);
        assert.equal(run([7, 4]), null, 'even beside a changed test');
    });
});

describe('which lines changed', () => {
    const diff = (/** @type {string} */ hunks) => `diff --git a/e2e/a.spec.js b/e2e/a.spec.js\nindex 1..2 100644\n--- a/e2e/a.spec.js\n+++ b/e2e/a.spec.js\n${hunks}`;
    const lines = (/** @type {string} */ hunks) => changedLines(diff(hunks)).get('e2e/a.spec.js');
    test('the code lines, by their new numbers', () => assert.deepEqual(lines('@@ -3,1 +4,3 @@ x\n-old();\n+// why\n+a();\n+b();\n'), [5, 6]));
    test('comments and blank lines alone are no change', () => assert.equal(lines('@@ -3,2 +3,2 @@\n-// was\n-\n+ * is\n+    // is too\n'), undefined));
    test('a cast before code is code', () => assert.deepEqual(lines('@@ -3,1 +3,1 @@\n-a();\n+    /** @type {any} */ (window).__E2E = 1;\n'), [3]));
    test('code only removed counts where it was', () => assert.deepEqual(lines('@@ -9,2 +8,0 @@\n-a();\n-b();\n'), [8]));
    test('a file each, and none lost', () => {
        const both = changedLines(diff('@@ -1 +1 @@\n-a\n+b\n') + diff('@@ -1 +1 @@\n-a\n+b\n').replaceAll('a.spec', 'c.spec'));
        assert.deepEqual([...both.keys()], ['e2e/a.spec.js', 'e2e/c.spec.js']);
    });
});

test('the runner\'s list: each file\'s tests by line, nested ones too, and a list this cannot read stops the job', () => {
    const at = (/** @type {string} */ file, /** @type {number[]} */ ...lines) => lines.map(line => ({ file, line }));
    const sure = { specs: at('auth.spec.js', 3) };
    const listed = testsListed({ suites: [sure, { specs: at('a.spec.js', 6), suites: [{ specs: at('a.spec.js', 12, 12, 15) }] }] });
    assert.deepEqual([...listed.get('e2e/a.spec.js') ?? []], [[6, 1], [12, 2], [15, 1]]);
    for (const wrong of [{}, { suites: [] }, { suites: [{ specs: at('e2e/auth.spec.js', 3) }] }]) assert.throws(() => testsListed(wrong), /does not hold e2e\/auth\.spec\.js/, 'an empty list passed the job with nothing run');
});

test('e2e.yml runs them in computer Safari, on a push and on a pull request, from this script', () => {
    const yml = readFileSync(new URL('../.github/workflows/e2e.yml', import.meta.url), 'utf8');
    const job = yml.slice(yml.indexOf('\n  webkit-changed:'), yml.indexOf('\n  # Emulator integration pack'));
    assert.ok(job.length > 500, 'the job was found');
    assert.match(job, /base='HEAD\^1'/);
    assert.match(job, /fetch-depth: 2/, 'a pull request\'s HEAD^1 is the branch it merges into, and must be there to compare with');
    assert.match(job, /if \[ "\$EVENT" = "push" \]; then[\s\S]*compare\/main\.\.\.\$SHA" --jq \.merge_base_commit\.sha[\s\S]*git fetch [^\n]*"\$base"/,
        'a push has no merge commit: it is compared with where the branch left main');
    assert.match(job, /node scripts\/changed-specs\.mjs "\$base"/);
    // A test that passed only on its retry fails either kind of run. This workflow never runs on main.
    assert.match(yml, /branches-ignore:\n\s+- main /);
    assert.equal(yml.match(/PW_FAIL_ON_FLAKY: true$/gm)?.length, 4, 'smoke, webkit, webkit-changed and signed-in each fail on a test that passed only on its retry');
    assert.match(job, /xargs[^\n]*npm run test:webkit -- --project=webkit/);
});
