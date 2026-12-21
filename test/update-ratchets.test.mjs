// @lane hygiene
// update-ratchets.test.mjs — scripts/update-ratchets.mjs (`npm run ratchets:update`), run over a scratch tree.
//
// The tool edits five tests' figures in place, so what it must never do is the thing a ratchet exists to
// stop: raise a figure, or write one the test would then read differently. Checked here: it lowers each
// kind of figure by its own test's rule, it refuses (and leaves alone) a file over its figure, every
// comment and column survives, `--check` writes nothing, a clean tree is left byte-for-byte, and the
// tables it parses in the REAL tests are exactly the objects those tests enforce.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { TABLES, readTable, rewriteFigure, applyChanges, updateRatchets } from '../scripts/update-ratchets.mjs';
import { lineCapFor, docCapFor, REPO_ROOT_URL } from '../scripts/ratchet-rules.mjs';

const SCRIPT = fileURLToPath(new URL('./scripts/update-ratchets.mjs', REPO_ROOT_URL));

/** `n` lines, as `wc -l` counts them. @param {number} n @param {string} [extra] text on the first line */
const linesOf = (n, extra = '') => extra + 'x\n'.repeat(n);
/** `n` characters. @param {number} n */
const charsOf = (n) => 'a'.repeat(n - 1) + '\n';

// The rows below are written in the real tables' layouts: comments above an entry, a trailing comment
// whose continuation sits under its `//`, left-aligned counts, right-aligned `_` figures with a reason.
const BIG_ROW = "    'big.js':            1050,   // ← a trailing comment";
const BIG_CONT = ' '.repeat(BIG_ROW.indexOf('//')) + '//   that continues under it';

const COORDINATOR = `// @lane hygiene
/** A fixture of the module ratchet. */
const CAPS = {
    // big.js: the history of its cap, kept whatever happens to the figure.
${BIG_ROW}
${BIG_CONT}
    // 1000 → 1000: an older note.
    'functions/fn.js':   1000,

};
`;

const STYLESHEET = `// @lane hygiene
const CAPS = {
    // keep.css: why it is large.
    'keep.css':    950,
    // big.css: moved here from elsewhere.
    'big.css':     1000,   // the sheet
};
`;

const ANY = `// @lane hygiene
/** Each served script's count. */
const ANY_CEILINGS = {
    'functions/other.js': 1,
    'small.js':           2,
};

/** The opt-outs. */
const OPT_OUT_CEILINGS = {
    'functions/other.js': 1,
};
`;

const DOCS = `// @lane hygiene
/** @type {Record<string, number>} */
const CAPS = {
    '.claude/rules/r.md':                 4_000,
    'design/satin/g.md':                  4_000,
    '.claude/skills/s/SKILL.md':          1_000,
    'README.md':                          3_000,
    'docs/A.md':                         11_000,   // 1 Dec 2026: a reason it was raised
    'docs/sub/B.md':                      2_000,
};
`;

const TESTSIZE = `// @lane hygiene
/** Each suite's cap. */
const CAPS = {
    'test/': 2_000,   // the scratch tree's own ratchet tests: suiteCapFor(n < 1,000) = 2,000
    'e2e/':  3_000,   // e2e/big.spec.js
};
`;

const COMMENTS = `// @lane hygiene
/** Comment lines allowed. */
const CAPS = {
    'served code': 1_500,   // notes.js's 600 and the three in small.js and functions/other.js
};
`;

/** A scratch tree on which every figure is exactly where its rule puts it. */
function cleanTree(/** @type {any} */ t) {
    const dir = mkdtempSync(join(tmpdir(), 'update-ratchets-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const put = (/** @type {string} */ f, /** @type {string} */ text) => {
        mkdirSync(dirname(join(dir, f)), { recursive: true });
        writeFileSync(join(dir, f), text);
    };
    put('test/coordinator-ratchet.test.mjs', COORDINATOR);
    put('test/stylesheet-ratchet.test.mjs', STYLESHEET);
    put('test/any-ratchet.test.mjs', ANY);
    put('test/doc-size-ratchet.test.mjs', DOCS);
    put('test/test-size-ratchet.test.mjs', TESTSIZE);
    put('test/comment-size-ratchet.test.mjs', COMMENTS);
    put('notes.js', '// a comment\n'.repeat(600));                  // 603 comment lines in all: commentCapFor = 1_500
    put('e2e/big.spec.js', linesOf(1_500));                         // suiteCapFor(1500) = 3000
    put('big.js', linesOf(1000));                                   // lineCapFor(1000) = 1050
    put('functions/fn.js', linesOf(920));                           // lineCapFor(920)  = 1000
    put('small.js', '/** @param {any} a @param {any} b */\n');      // 2 {any}
    put('functions/other.js', '// @ts-ignore\n/** @type {any} */\n'); // 1 {any}, 1 opt-out
    put('eslint.config.js', '/** @type {any} */\n'.repeat(5));       // not served: never counted
    put('keep.css', linesOf(880));                                  // lineCapFor(880)  = 950
    put('big.css', linesOf(950));                                   // lineCapFor(950)  = 1000
    put('README.md', charsOf(2_000));                               // docCapFor(2000)  = 3000
    put('docs/A.md', charsOf(10_000));                              // docCapFor(10000) = 11000
    put('docs/sub/B.md', charsOf(1_000));                           // docCapFor(1000)  = 2000
    put('docs/archive/README.md', charsOf(50_000));                 // settled history: never capped
    put('.claude/rules/r.md', charsOf(3_000));                      // docCapFor(3000)  = 4000
    put('design/satin/g.md', charsOf(3_000));
    put('.claude/skills/s/SKILL.md', charsOf(500));                 // docCapFor(500)   = 1000
    return { dir, root: pathToFileURL(dir + '/'), put,
        rm: (/** @type {string} */ f) => rmSync(join(dir, f)),
        read: (/** @type {string} */ f) => readFileSync(join(dir, f), 'utf8') };
}

const TESTS = ['test/coordinator-ratchet.test.mjs', 'test/stylesheet-ratchet.test.mjs', 'test/any-ratchet.test.mjs', 'test/doc-size-ratchet.test.mjs', 'test/test-size-ratchet.test.mjs', 'test/comment-size-ratchet.test.mjs'];

/** Run the tool in-process, quietly, and keep what it said. @param {URL} root @param {boolean} [check] */
function run(root, check = false) {
    /** @type {string[]} */ const out = [];
    /** @type {string[]} */ const err = [];
    const r = updateRatchets({ root, check, log: s => out.push(s), warn: s => err.push(s) });
    return { ...r, out: out.join('\n'), err: err.join('\n') };
}

/** Shrink and remove files so every kind of change is due. @param {ReturnType<typeof cleanTree>} tree */
function makeEveryChangeDue(tree) {
    tree.put('big.js', linesOf(900));                        // 1050 → lineCapFor(900) = 950
    tree.put('small.js', '/** @param {any} a */\n');         // {any} 2 → 1
    tree.put('functions/other.js', '/** @type {string} */\n'); // {any} 1 → 0 and opt-out 1 → 0: both rows go
    tree.rm('big.css');                                      // a capped sheet that is gone
    tree.put('docs/A.md', charsOf(5_000));                   // 11_000 is past DOC_SLACK: → 6_000
    tree.put('README.md', charsOf(1_900));                   // 3_000 is within DOC_SLACK of 2_000: stays
    tree.rm('docs/sub/B.md');                                // a capped document that is gone
    tree.put('docs/new.md', charsOf(2_000));                 // a new document: given 3_000
    tree.put('e2e/big.spec.js', linesOf(400));               // tests deleted: e2e/ 3_000 → suiteCapFor(400) = 2_000
    tree.put('notes.js', 'const a = 1;\n');                  // comments trimmed: 1_500 → commentCapFor(2) = 1_000
}

describe('ratchets:update', () => {
    test('the rules it writes by are the ones the tests\' headers state', () => {
        assert.equal(lineCapFor(1_076), 1_150, 'coordinator-ratchet: "1,150 for a 1,076-line file"');
        assert.equal(lineCapFor(1_200), 1_250, 'a file at a round number still gets its 50 lines of room');
        assert.equal(docCapFor(10_000), 11_000, 'doc-size-ratchet: × 1.05, rounded up to the next 1,000');
    });

    test('on a clean tree it changes nothing, byte for byte, and --check agrees', (t) => {
        const tree = cleanTree(t);
        const before = TESTS.map(tree.read);
        const r = run(tree.root);
        assert.equal(r.exitCode, 0, r.err);
        assert.deepEqual(r.changes, []);
        assert.match(r.out, /nothing to change/);
        assert.deepEqual(TESTS.map(tree.read), before);
        assert.equal(run(tree.root, true).exitCode, 0);
    });

    test('it lowers every kind of figure by its own rule, and keeps every comment and column', (t) => {
        const tree = cleanTree(t);
        makeEveryChangeDue(tree);
        const r = run(tree.root);
        assert.equal(r.exitCode, 0, r.err);

        const lowered = BIG_ROW.replace('1050,   //', '950,    //');
        assert.equal(lowered.indexOf('//'), BIG_ROW.indexOf('//'), 'the trailing comment keeps its column');
        assert.equal(tree.read('test/coordinator-ratchet.test.mjs'), COORDINATOR.replace(BIG_ROW, lowered));

        assert.equal(tree.read('test/stylesheet-ratchet.test.mjs'), STYLESHEET.replace("    'big.css':     1000,   // the sheet\n", ''),
            'a gone sheet loses its row; the comment above it is kept, and named');
        assert.match(r.out, /the comment above 'big\.css' was kept/);

        assert.equal(tree.read('test/any-ratchet.test.mjs'), ANY
            .replace("    'functions/other.js': 1,\n    'small.js':           2,\n", "    'small.js':           1,\n")
            .replace("const OPT_OUT_CEILINGS = {\n    'functions/other.js': 1,\n};", 'const OPT_OUT_CEILINGS = {\n};'),
        'counts are exact; a count of 0 drops its row');

        assert.equal(tree.read('test/doc-size-ratchet.test.mjs'), DOCS
            .replace("'docs/A.md':                         11_000,   // 1 Dec", "'docs/A.md':                          6_000,   // 1 Dec")
            .replace("    'docs/sub/B.md':                      2_000,\n", "    'docs/new.md':                        3_000,\n"),
        'right-aligned figures end where they did, the reason stays, a new document gets its cap in order');

        assert.equal(tree.read('test/test-size-ratchet.test.mjs'), TESTSIZE.replace("'e2e/':  3_000,", "'e2e/':  2_000,"),
            'a suite whose tests left has its cap brought down with them, the reason kept');

        assert.equal(tree.read('test/comment-size-ratchet.test.mjs'), COMMENTS.replace("'served code': 1_500,", "'served code': 1_000,"),
            'comments trimmed bring their cap down, the reason kept in its column');

        assert.match(r.out, /big\.js 1050 → 950 \(measured 900 lines\)/);
        assert.match(r.out, /docs\/new\.md added at 3000/);
    });

    test('it runs to a fixed point: a second run changes nothing', (t) => {
        const tree = cleanTree(t);
        makeEveryChangeDue(tree);
        run(tree.root);
        const r = run(tree.root);
        assert.equal(r.exitCode, 0, r.err);
        assert.deepEqual(r.changes, []);
    });

    test('--check names every change, exits 1 and writes nothing', (t) => {
        const tree = cleanTree(t);
        makeEveryChangeDue(tree);
        const before = TESTS.map(tree.read);
        const r = run(tree.root, true);
        assert.equal(r.exitCode, 1);
        assert.equal(r.changes.length, 10, r.out);
        assert.match(r.out, /would change {2}test\/coordinator-ratchet\.test\.mjs CAPS: big\.js 1050 → 950/);
        assert.deepEqual(TESTS.map(tree.read), before);

        // And from the command line, as `npm run ratchets:update -- --check` runs it.
        const cli = spawnSync(process.execPath, [SCRIPT, '--check', '--root', tree.dir], { encoding: 'utf8' });
        assert.equal(cli.status, 1, cli.stderr);
        assert.match(cli.stdout, /would change/);
        assert.deepEqual(TESTS.map(tree.read), before);
    });

    test('it NEVER raises: a file over its figure is an error naming file, figure and size, and is left alone', (t) => {
        const tree = cleanTree(t);
        tree.put('big.js', linesOf(1_100));                                  // over 1050
        tree.put('small.js', '/** @param {any} a @param {any} b @param {any} c */\n'); // 3 over 2
        tree.put('fresh.js', '/** @type {any} */\n');                        // an {any} with no figure
        tree.put('huge.js', linesOf(1_000));                                 // a new large module
        tree.put('docs/A.md', charsOf(11_500));                              // over 11_000
        tree.put('e2e/big.spec.js', linesOf(3_100));                         // a suite over its 3_000
        tree.put('notes.js', '// a comment\n'.repeat(800));                 // comment lines over the 1_500,
        tree.put('notes2.js', '// a comment\n'.repeat(800));                // each file under LARGE_THRESHOLD
        tree.put('functions/fn.js', linesOf(800));                           // and one that IS due: 1000 → 850
        const before = TESTS.map(tree.read);
        const r = run(tree.root);
        assert.equal(r.exitCode, 1);
        assert.match(r.err, /big\.js is 1100 lines, over its figure of 1050/);
        assert.match(r.err, /small\.js holds 3 `\{any\}`, over its figure of 2/);
        assert.match(r.err, /fresh\.js holds 1 `\{any\}`, over its figure of 0 \(it has none\)/);
        assert.match(r.err, /huge\.js is 1000 lines, over LARGE_THRESHOLD/);
        assert.match(r.err, /docs\/A\.md is 11500 characters, over its figure of 11000/);
        assert.match(r.err, /e2e\/ is 3100 lines, over its figure of 3000/);
        assert.match(r.err, /served code has \d+ comment lines, over its figure of 1500/);
        assert.equal(r.errors.length, 7, r.err);

        // The refused rows are untouched; the one lowering in the same run is still written.
        const coordinator = tree.read('test/coordinator-ratchet.test.mjs');
        assert.equal(coordinator, before[0].replace("'functions/fn.js':   1000,", "'functions/fn.js':   850,"));
        assert.ok(coordinator.includes(BIG_ROW), 'big.js keeps its figure');
        assert.ok(!coordinator.includes('huge.js'), 'a new large module is never added');
        assert.deepEqual(TESTS.slice(1).map(tree.read), before.slice(1));
    });

    test('the write keeps the layout, and refuses a "lowering" that is not lower', () => {
        assert.equal(rewriteFigure("    'a.js':  100,   // why", 99, 'left'), "    'a.js':  99,    // why");
        assert.equal(rewriteFigure("    'a.md':   1_000,", 12_000, 'right'), "    'a.md':  12_000,");
        // A plan that would RAISE big.js, handed straight to the writer past the planner's own guard.
        const lines = COORDINATOR.split('\n');
        assert.throws(() => applyChanges(lines, TABLES[0], [{ type: 'lower', key: 'big.js', from: 1050, to: 1100, measured: 1100 }]),
            /refusing to write big\.js: 1050 → 1100 is not a lowering/);
        assert.equal(lines.join('\n'), COORDINATOR);
    });

    test('the tables it reads in the REAL tests are exactly the objects those tests enforce', () => {
        for (const { test: file, table } of TABLES) {
            const lines = readFileSync(new URL(file, REPO_ROOT_URL), 'utf8').split('\n');
            const { open, close, entries } = readTable(lines, table);
            // The literal itself, evaluated: comments, separators and all.
            const literal = lines.slice(open, close + 1).join('\n').replace(/^const \w+ = /, '').replace(/;\s*$/, '');
            const enforced = new Function(`return ${literal}`)();
            assert.deepEqual(Object.fromEntries(entries.map(e => [e.key, e.value])), enforced,
                `${file} ${table}: a row the tool cannot parse is a figure it would never lower`);
        }
    });
});
