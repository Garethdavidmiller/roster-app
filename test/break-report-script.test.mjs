// @ts-check
// @lane hygiene
/**
 * break-report-script.test.mjs — scripts/break-report.mjs and scripts/break-mutants.mjs, tested by running them.
 *
 * Every "this test repeats another" claim rests on that report, so its own answers are checked here on a made-up
 * repository of one rule and three tests, where which test catches which fault can be worked out by hand. Three parts:
 * the faults a script holds, as cases; the sums, with nothing installed; and the runner, from the command line.
 *
 * The parts that read JavaScript need `acorn` and say so where it is absent (`npm test` runs with nothing installed).
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { applyFault, enoughTests, faultsOf, lostFaults, spread } from '../scripts/break-mutants.mjs';

const SCRIPT = fileURLToPath(new URL('../scripts/break-report.mjs', import.meta.url));
/** @type {import('../scripts/strip-comments.mjs').Parse|null} */
const parse = await import('acorn').then(m => /** @type {any} */ (m.parse), () => null);
const skip = parse ? false : 'acorn is not installed (npm ci)';
/** Every way `code` can be broken, as the broken code. */
const broken = (/** @type {string} */ code) => faultsOf(code, /** @type {any} */ (parse)).map(f => applyFault(code, f));

describe('the faults a script can hold', { skip }, () => {
    for (const [name, code, expected] of /** @type {[string, string, string[]][]} */ ([
        ['an operator becomes its neighbour, and a number moves by one', 'const a = b < 5;', ['const a = b <= 5;', 'const a = b < 6;']],
        ['both halves of a compound test', 'const x = a && !b;', ['const x = a || !b;', 'const x = a && b;']],
        ['a guard is forced each way, and what it guards is removed', 'if (ok) go();', ['if (true) go();', 'if (false) go();', 'if (ok) ;']],
        ['a choice is forced each way', 'const x = on ? p : q;', ['const x = true ? p : q;', 'const x = false ? p : q;']],
        ['a string and a template each gain a character', 'const x = [\'al\', `b${c}d`];', ['const x = [\'al~\', `b${c}d`];', 'const x = [\'al\', `b~${c}d`];', 'const x = [\'al\', `b${c}d~`];']],
        ['an operator inside a comment between the operands is not the operator', 'const x = a /* - */ - b;', ['const x = a /* - */ + b;']],
        ['a leading minus is dropped, and true becomes false', 'const x = [-n, true];', ['const x = [n, true];', 'const x = [-n, false];']],
        ['a call becomes its opposite number', 'const x = Math.max(a, b) + list.some(f);',
            ['const x = Math.min(a, b) + list.some(f);', 'const x = Math.max(a, b) - list.some(f);', 'const x = Math.max(a, b) + list.every(f);']],
        ['a running total goes the other way, or is not kept at all', 'total += n;', [';', 'total -= n;']],
        ['a pattern loses or gains one mark, outside its [ ] only', 'const ok = /^\\d{2}:?[+?]$/.test(s);', ['const ok = /\\d{2}:?[+?]$/.test(s);',
            'const ok = /^\\D{2}:?[+?]$/.test(s);', 'const ok = /^\\d{3}:?[+?]$/.test(s);', 'const ok = /^\\d{2}:[+?]$/.test(s);', 'const ok = /^\\d{2}:?[+?]/.test(s);']],
        // Each of these would be noise: nothing reads a console line or an Error's words, and the rest stop the file loading or the run ending.
        ['left alone: an import, a console line and an Error\'s words',
            'import { a } from \'./a.js\';\nconsole.log(\'x\', 1 + 2);\nthrow new Error(\'no\');', []],
        ['left alone: a key and a loop\'s own test, but not the call inside the loop', 'const x = { \'k\': 0n };\nwhile (z) w();', ['const x = { \'k\': 0n };\nwhile (z) ;']],
    ])) test(name, () => assert.deepEqual(broken(code), expected));

    test('every operator and every call in the tables has its neighbour — and a `min` that is not Math\'s has none', () => {
        const code = 'const x = [a === b, a !== b, a == b, a != b, a < b, a <= b, a > b, a >= b, a + b, a - b, a * b, a / b, a % b, a && b, a || b, a ?? b];\n'
            + 'for (;; a += b, a -= b, a *= b, a /= b) {}\n'
            + 'const y = [Math.min(a), Math.max(a), Math.floor(a), Math.ceil(a), Math.round(a), l.some(f), l.every(f), other.min(a)];';
        assert.equal(faultsOf(code, /** @type {any} */ (parse)).map(f => f.id.split(' ').pop()).join(' '),
            '===→!== !==→=== ==→!= !=→== <→<= <=→< >→>= >=→> +→- -→+ *→/ /→* %→* &&→|| ||→&& ??→|| +=→-= -=→+= *=→/= /=→*= min→max max→min floor→ceil ceil→floor round→floor some→every every→some');
    });

    test('each fault has an id of its own, names its line, and is one edit', () => {
        const code = 'const a = 1;\nexport const f = (n) => n > a ? \'big\' : \'small\';\n';
        const faults = faultsOf(code, /** @type {any} */ (parse));
        assert.equal(new Set(faults.map(f => f.id)).size, faults.length);
        assert.deepEqual(faults.map(f => f.id), ['1:11 logic 1→2', '2:25 guard →true', '2:25 guard →false', '2:27 logic >→>=', '2:37 text +~', '2:47 text +~']);
        assert.deepEqual([faults[1].line, faults[1].text], [2, 'export const f = (n) => n > a ? \'big\' : \'small\';']);
    });
});

describe('the sums', () => {
    test('spread keeps the ends apart and never invents one', () => {
        assert.deepEqual(spread([1, 2, 3, 4, 5, 6], 3), [1, 3, 5]);
        assert.deepEqual(spread([1, 2], 5), [1, 2]);
        assert.deepEqual(spread([1, 2], 0), [1, 2], 'no limit asked for');
    });

    test('enough tests: the fewest found that still catch every fault caught', () => {
        const caughtBy = new Map([['wide', new Set(['f1', 'f2', 'f3'])], ['repeat', new Set(['f1', 'f2'])], ['only', new Set(['f4'])], ['idle', new Set()]]);
        assert.deepEqual(enoughTests(caughtBy), ['wide', 'only']);
    });

    test('a fault lost is one its own tests caught before and do not now — caught elsewhere, or only by a whole file failing, is not caught', () => {
        const run = (/** @type {Record<string, string>} */ s) => ({ faults: Object.entries(s).map(([id, how]) => ({ id, status: how.split(' ')[0], by: how.split(' ').slice(1) })) });
        const earlier = run({ a: 'own t1', b: 'own t1', c: 'missed', d: 'own t2', e: 'own t1', hung: 'own', far: 'elsewhere', kept: 'elsewhere', home: 'elsewhere', away: 'elsewhere' });
        assert.deepEqual(lostFaults(earlier, run({ a: 'own t3', b: 'elsewhere', c: 'own t1', e: 'own', hung: 'own', far: 'missed', kept: 'elsewhere', home: 'own t1' })),
            ['b', 'd', 'e', 'far', 'away'], 'and one that only another file caught is lost when nothing catches it any more');
        assert.deepEqual(lostFaults(earlier, earlier), []);
    });
});

describe('the report, run from the command line on a made-up repository', { skip }, () => {
    /** @type {string} */ let box;
    const RULE = 'export const LIMIT = 16;\nexport function fare(age) {\n    if (age < LIMIT) return 0;\n    return age >= 65 ? 1 : 2;\n}\n';
    const suite = (/** @type {string} */ body) => `// @lane hygiene\nimport { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { LIMIT, fare } from '../rule.js';\n${body}`;
    const OWN = suite('if (LIMIT !== 16) throw new Error(\'the table moved\');\n'
        + 'test(\'a child rides free\', () => assert.equal(fare(10), 0));\ntest(\'an adult pays two\', () => assert.equal(fare(30), 2));\n');
    const PENSIONER = 'test(\'a pensioner pays one\', () => assert.equal(fare(70), 1));\n';
    const put = (/** @type {string} */ f, /** @type {string} */ text) => writeFileSync(join(box, 'repo', f), text);
    /** @param {string} out the folder it writes to, in the box @param {string[]} args */
    const run = (out, ...args) => spawnSync(process.execPath, [SCRIPT, 'rule.js', '--root', join(box, 'repo'), '--jobs', '2', '--out', join(box, out), ...args],
        { encoding: 'utf8', env: { ...process.env, TMPDIR: join(box, 'tmp') } });
    const report = () => JSON.parse(readFileSync(join(box, 'out/rule.js.json'), 'utf8'));
    /** The faults with `status`, as id → the names of the tests that caught each. */
    const caught = (/** @type {string} */ status) => Object.fromEntries(report().faults.filter((/** @type {any} */ f) => f.status === status)
        .map((/** @type {any} */ f) => [f.id, f.by.map((/** @type {string} */ id) => id.replace(/^\S+ /, ''))]));

    before(() => {
        box = mkdtempSync(join(tmpdir(), 'break-report-test-'));
        for (const d of ['repo/test', 'tmp']) mkdirSync(join(box, d), { recursive: true });
        put('rule.js', RULE);
        put('test/rule.test.mjs', OWN + PENSIONER);
        put('test/edge.test.mjs', suite('test(\'sixteen pays\', () => assert.equal(fare(LIMIT), 2));\n'));
    });
    after(() => rmSync(box, { recursive: true, force: true }));

    test('each fault is laid at the door of the tests that failed on it, and the tree is left as it was', () => {
        const r = run('out', '--elsewhere', '--missed');
        assert.equal(r.status, 0, r.stdout + r.stderr);
        assert.deepEqual(caught('own'), {
            '1:22 logic 16→17': [],   // the file refuses to load: caught, but by no test in particular
            '3:9 guard →true': ['an adult pays two', 'a pensioner pays one'], '3:9 guard →false': ['a child rides free'],
            '3:29 logic 0→1': ['a child rides free'],
            '4:12 guard →true': ['an adult pays two'], '4:12 guard →false': ['a pensioner pays one'],
            '4:24 logic 1→2': ['a pensioner pays one'], '4:28 logic 2→3': ['an adult pays two'],
        });
        assert.deepEqual(report().faults[0].whole, ['test/rule.test.mjs']);
        assert.deepEqual(caught('elsewhere'), { '3:13 logic <→<=': [] }, 'only the other file asks about sixteen itself');
        assert.deepEqual(report().faults[3].elsewhere, ['test/edge.test.mjs:5 sixteen pays'], 'and the report names the test that does');
        assert.deepEqual(Object.keys(caught('missed')), ['4:16 logic >=→>', '4:19 logic 65→66'], 'nothing asks about 65 itself');
        assert.match(r.stdout, /faults made 11 · caught by its own tests 8 \(1 only by a whole file failing\) · only by another test file 1 · caught by nothing 2/);
        assert.match(r.stdout, /tests 3 · caught at least one fault 3 · enough to catch all of those 3/);
        assert.match(r.stdout, /missed rule\.js:4:19 logic 65→66 {3}return age >= 65 \? 1 : 2;/);
        assert.equal(readFileSync(join(box, 'repo/rule.js'), 'utf8'), RULE, 'the fault was written into the repository itself');
        assert.deepEqual(readdirSync(join(box, 'tmp')), [], 'a copy was left behind');
    });

    test('--compare passes on the same tests, and names each fault a removed test was the only one to catch', () => {
        const kept = run('again', '--compare', join(box, 'out'), '--others', 'test/edge.test.mjs');
        assert.equal(kept.status, 0, kept.stdout + kept.stderr);
        assert.match(kept.stdout, /every fault its own tests caught before is still caught/);
        assert.match(kept.stdout, /only by another test file 1 · caught by nothing 2/, 'the other files, named and not searched for');
        put('test/rule.test.mjs', OWN);
        const cut = run('again', '--compare', join(box, 'out'));
        assert.equal(cut.status, 1);
        assert.match(cut.stderr, /2 faults its own tests caught before and do not catch now:\n\s+rule\.js:4:12 guard →false\n\s+rule\.js:4:24 logic 1→2\n/);
        assert.match(cut.stdout, /1 fault only another file caught before was not asked about/, 'a run that asked no other file judges only its own');
    });

    test('--compare names a fault only another file\'s test caught, once that test has gone', () => {
        put('test/rule.test.mjs', OWN + PENSIONER);
        put('test/edge.test.mjs', suite('test(\'forty pays\', () => assert.equal(fare(40), 2));\n'));
        const gone = run('again', '--compare', join(box, 'out'), '--others', 'test/edge.test.mjs');
        assert.equal(gone.status, 1, gone.stdout + gone.stderr);
        assert.match(gone.stdout, /every fault its own tests caught before is still caught/);
        assert.match(gone.stderr, /1 fault only another file's tests caught before, and nothing catches now:\n\s+rule\.js:3:13 logic <→<=\n/);
        put('test/edge.test.mjs', suite('test(\'sixteen pays\', () => assert.equal(fare(LIMIT), 2));\n'));
    });

    test('--from takes as read what an earlier report\'s own tests said, and asks the other files only about what they missed', () => {
        const was = report();
        was.faults[1].by = ['a test nobody ran'];   // tried again, this fault would come back under its real witnesses' names
        mkdirSync(join(box, 'read'));
        writeFileSync(join(box, 'read/rule.js.json'), JSON.stringify(was));
        const r = run('wider', '--from', join(box, 'read'), '--others', 'test/edge.test.mjs');
        assert.equal(r.status, 0, r.stdout + r.stderr);
        const wider = JSON.parse(readFileSync(join(box, 'wider/rule.js.json'), 'utf8'));
        assert.deepEqual(wider.faults[1].by, ['a test nobody ran']);
        const told = (/** @type {any} */ rep) => rep.faults.map((/** @type {any} */ f) => [f.id, f.status, f.whole, f.elsewhere]);
        assert.deepEqual(told(wider), told(report()), 'the other file was still asked about what the own tests missed');
        put('test/rule.test.mjs', OWN);
        const others = run('wider', '--from', join(box, 'read'));
        assert.equal(others.status, 1);
        assert.match(others.stderr, /is of another text of it, or of other tests — it cannot be taken as read/);
    });

    test('what it refuses: itself or a changed script to compare with, a test that fails unchanged, a word it does not know', () => {
        const itself = run('out', '--compare', join(box, 'out'));
        assert.equal(itself.status, 2);
        assert.match(itself.stderr, /it would be compared with itself/);
        put('rule.js', RULE.replace('65', '60'));
        assert.match(run('again', '--compare', join(box, 'out')).stderr, /rule\.js itself has changed since/);
        put('test/rule.test.mjs', OWN + PENSIONER.replace('1)', '9)'));
        const failing = run('again');
        assert.equal(failing.status, 1);
        assert.match(failing.stderr, /test\/rule\.test\.mjs does not pass on the UNCHANGED copy .*a pensioner pays one/);
        const unknown = run('again', '--help');
        assert.equal(unknown.status, 2);
        assert.match(unknown.stderr, /unknown argument --help/);
    });

    test('a working copy whose installed packages are a LINK is copied all the same, and its tests still find them', () => {
        // The case that stopped every "after" run of the first real proof: git lists a linked node_modules as a file.
        const repo = join(box, 'linked'), git = (/** @type {string[]} */ ...a) => spawnSync('git', a, { cwd: repo, encoding: 'utf8' });
        mkdirSync(join(repo, 'test'), { recursive: true });
        mkdirSync(join(box, 'packages/two'), { recursive: true });
        writeFileSync(join(box, 'packages/two/index.js'), 'module.exports = 2;\n');
        writeFileSync(join(box, 'packages/two/package.json'), '{ "name": "two", "main": "index.js" }\n');
        symlinkSync(join(box, 'packages'), join(repo, 'node_modules'), 'dir');
        writeFileSync(join(repo, '.gitignore'), 'node_modules/\n');
        writeFileSync(join(repo, 'rule.js'), 'export const adult = (age) => age >= 16;\n');
        writeFileSync(join(repo, 'test/rule.test.mjs'), 'import { test } from \'node:test\';\nimport assert from \'node:assert/strict\';\nimport two from \'two\';\n'
            + 'import { adult } from \'../rule.js\';\ntest(\'sixteen is an adult\', () => assert.equal(adult(8 * two), true));\n');
        assert.equal(git('init', '-q').status, 0, 'git is needed for this one: it is what lists the link as a file');
        assert.match(git('ls-files', '--others', '--exclude-standard').stdout, /^node_modules$/m, 'PREMISE: the link is listed as a file');
        const r = spawnSync(process.execPath, [SCRIPT, 'rule.js', '--root', repo, '--jobs', '1', '--out', join(box, 'linked-out')],
            { encoding: 'utf8', env: { ...process.env, TMPDIR: join(box, 'tmp') } });
        assert.equal(r.status, 0, r.stdout + r.stderr);
        assert.match(r.stdout, /faults made \d+ · caught by its own tests [1-9]/, 'and the test, which needs the linked package, ran in the copy');
    });
});
