// @lane hygiene
// mutation-sweep-script.test.mjs — scripts/mutation-sweep.mjs, run, and its manifest, held to its lanes.
// Run: node scripts/run-tests.mjs test/mutation-sweep-script.test.mjs   (part of `npm run test:hygiene`)
//
// The weekly sweep (mutation.yml) breaks each listed WIRING line and expects a test to notice. Two
// ways it could stop meaning anything are checked here, on every branch, rather than on Monday:
//
//   1. THE MANIFEST ROTS. A listed line is edited and the entry no longer applies. Skipped, it would
//      drop out of the table and the sweep would stay green over a guard nobody checks any more; so
//      the sweep refuses a stale entry, and this runs its `--check-only` against the real manifest —
//      the commit that edits a listed line fails here, naming the entry to re-aim.
//   2. THE SWEEP LIES. It reads mutate.mjs's verdict lines, and a sweep that took "no verdict" for
//      "killed", or exited 0 over a survivor, would be a green that proved nothing. So it is run on a
//      scratch manifest whose verdicts are known, and the scratch file must come back unchanged.
//
// And the manifest is held to what mutation.yml installs: every entry's command is one of the Node
// lanes (`test:unit`, `test:hygiene`, `test:functions`), with that lane's own flags, so an entry
// needing a browser or the emulator fails here instead of erroring weekly.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);
const ROOT = fileURLToPath(REPO_ROOT_URL);
const SWEEP = fileURLToPath(new URL('./scripts/mutation-sweep.mjs', REPO_ROOT_URL));

/** Run the sweep with `args`, from the repository root. */
const sweep = (/** @type {string[]} */ ...args) =>
    spawnSync(process.execPath, [SWEEP, ...args], { cwd: ROOT, encoding: 'utf8', timeout: 120_000 });

test('an argument it does not know is refused before anything runs', () => {
    const r = sweep('--help');
    assert.equal(r.status, 2);
    assert.match(r.stderr, /unknown argument --help/);
});

describe('the real manifest', async () => {
    const { MUTATIONS } = await import('../scripts/mutation-manifest.mjs');
    const { LANES: LANE_SCRIPTS, filesInLane } = await import('../scripts/test-lanes.mjs');
    /** The test files an npm script runs — its lane's (scripts/test-lanes.mjs). Each lane is read once: a read
     *  opens every test file, and asking it afresh for every manifest entry made this the slowest test here.
     *  @param {string} name */
    const _laneFiles = new Map();
    const filesOf = (name) => {
        if (!_laneFiles.has(name)) {
            const lane = Object.entries(LANE_SCRIPTS).find(([, script]) => script === name)?.[0];
            _laneFiles.set(name, new Set(lane ? filesInLane(ROOT, lane) : []));
        }
        return _laneFiles.get(name);
    };
    const LANES = /** @type {const} */ ([
        ['test:unit', ['--experimental-test-module-mocks']],
        ['test:hygiene', []],
        ['test:functions', []],
    ]);

    test('is big enough to be the sweep CLAUDE.md asks for, and every id is its own', () => {
        assert.ok(MUTATIONS.length >= 30, `only ${MUTATIONS.length} entries — the manifest has been gutted`);
        const ids = MUTATIONS.map((/** @type {any} */ m) => m.id);
        assert.equal(new Set(ids).size, ids.length, 'two entries share an id');
    });

    test('every entry still applies, exactly once (`--check-only`) — a stale entry fails the commit that makes it', () => {
        const r = sweep('--check-only');
        assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
        assert.match(r.stdout, new RegExp(`all ${MUTATIONS.length} manifest entries apply`));
    });

    test('every entry runs a Node lane that mutation.yml installs, with that lane\'s own flags', () => {
        const wrong = [];
        for (const m of MUTATIONS) {
            const [bin, ...rest] = m.test;
            const file = rest.find((/** @type {string} */ a) => /^test\/.+\.test\.mjs$/.test(a));
            const lane = LANES.find(([name]) => file && filesOf(name).has(file));
            const flags = rest.slice(0, rest.indexOf('scripts/run-tests.mjs'));
            if (bin !== process.execPath) wrong.push(`${m.id}: runs ${bin}, not this node`);
            else if (!rest.includes('scripts/run-tests.mjs')) wrong.push(`${m.id}: not through scripts/run-tests.mjs`);
            else if (!lane) wrong.push(`${m.id}: ${file ?? 'no test file'} is in none of test:unit, test:hygiene, test:functions`);
            else if (JSON.stringify(flags) !== JSON.stringify(lane[1])) wrong.push(`${m.id}: flags ${JSON.stringify(flags)}, but ${lane[0]} runs ${JSON.stringify(lane[1])}`);
        }
        assert.deepEqual(wrong, [], wrong.join('\n'));
    });
});

describe('the sweep, on a scratch manifest whose verdicts are known', () => {
    /** A scratch folder with a target file and a manifest built from `entries(target)`. */
    function scratch(/** @type {any} */ t, /** @type {(target: string, dir: string) => object[]} */ entries) {
        const dir = mkdtempSync(join(tmpdir(), 'mutation-sweep-'));
        t.after(() => rmSync(dir, { recursive: true, force: true }));
        const target = join(dir, 'target.txt');
        writeFileSync(target, 'alpha GUARD omega\n');
        const manifest = join(dir, 'manifest.mjs');
        writeFileSync(manifest, `export const MUTATIONS = ${JSON.stringify(entries(target, dir), null, 2)};\n`);
        return { dir, target, manifest };
    }
    /** A command that fails exactly when the target no longer holds GUARD — a guard with teeth. */
    const bites = (/** @type {string} */ target) => [process.execPath, '-e',
        `process.exit(require('fs').readFileSync(${JSON.stringify(target)}, 'utf8').includes('GUARD') ? 0 : 1)`];
    /** A command that never notices — a guard with none. */
    const blind = () => [process.execPath, '-e', ''];
    const entry = (/** @type {string} */ id, /** @type {string} */ file, /** @type {string[]} */ cmd, find = 'GUARD') =>
        ({ id, file, find, replace: 'gone', test: cmd, breaks: `what ${id} would break` });

    test('every mutant killed → exit 0, and the file is put back', (t) => {
        const { target, manifest } = scratch(t, (f) => [entry('one', f, bites(f)), entry('two', f, bites(f))]);
        const r = sweep('--manifest', manifest);
        assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
        assert.match(r.stdout, /2 killed · 0 survived · 0 gave no verdict/);
        assert.equal(readFileSync(target, 'utf8'), 'alpha GUARD omega\n');
    });

    test('a SURVIVOR fails the sweep and is named, with what it would break', (t) => {
        const { target, manifest } = scratch(t, (f) => [entry('caught', f, bites(f)), entry('missed', f, blind())]);
        const r = sweep('--manifest', manifest);
        assert.equal(r.status, 1, 'a surviving mutant must fail the sweep');
        assert.match(r.stdout, /^killed\s+caught\b/m);
        assert.match(r.stdout, /^SURVIVED\s+missed\s+what missed would break$/m);
        assert.equal(readFileSync(target, 'utf8'), 'alpha GUARD omega\n');
    });

    test('a STALE entry fails before anything runs — it is never skipped', (t) => {
        const { dir, manifest } = scratch(t, (f, d) => [
            entry('fine', f, [process.execPath, '-e', `require('fs').writeFileSync(${JSON.stringify(join(d, 'ran'))}, '1')`]),
            entry('stale', f, bites(f), 'NOT THERE'),
        ]);
        const r = sweep('--manifest', manifest);
        assert.equal(r.status, 1);
        assert.match(r.stderr, /1 STALE manifest entry/);
        assert.match(r.stderr, /· stale \(/);
        assert.ok(!existsSync(join(dir, 'ran')), 'no entry may run while any entry is stale');
    });

    test('an AMBIGUOUS find is stale too', (t) => {
        const { manifest } = scratch(t, (f) => [entry('twice', f, bites(f), 'a')]);
        const r = sweep('--manifest', manifest, '--check-only');
        assert.equal(r.status, 1);
        assert.match(r.stderr, /appears \d+ times/);
    });

    test('a command that fails on the UNCHANGED file is no verdict, and fails the sweep', (t) => {
        const { manifest } = scratch(t, (f) => [entry('broken', f, [process.execPath, '-e', 'process.exit(3)'])]);
        const r = sweep('--manifest', manifest);
        assert.equal(r.status, 1);
        assert.match(r.stdout, /^ERROR\s+broken\b/m);
        assert.match(r.stdout, /0 killed · 0 survived · 1 gave no verdict/);
    });

    // Test audit, 22 Dec 2026. The sweep reads mutate.mjs's verdict out of everything the run printed — the command's
    // own output included — so the words alone are not a verdict: mutate.mjs must also have ENDED with one (exit 0).
    // With that half deleted, a test that prints the phrase and then fails to run was counted as a kill, exit 0.
    test('the verdict words in a command\'s OWN output are not a verdict: a run with none is still an ERROR', (t) => {
        const { manifest } = scratch(t, (f) => [entry('echo', f, [process.execPath, '-e',
            "console.log('✓ THE COMMAND FAILED, which is what you want — the guard has teeth.'); process.exit(3)"])]);
        const r = sweep('--manifest', manifest);
        assert.equal(r.status, 1, `${r.stdout}\n${r.stderr}`);
        assert.match(r.stdout, /^ERROR\s+echo\b/m);
        assert.match(r.stdout, /0 killed · 0 survived · 1 gave no verdict/);
    });

    test('--only runs the entries it names and no other', (t) => {
        const ran = (/** @type {string} */ d, /** @type {string} */ id) => [process.execPath, '-e',
            `require('fs').appendFileSync(${JSON.stringify(join(d, `ran-${id}`))}, '1')`];
        const { dir, manifest } = scratch(t, (f, d) => [entry('wanted', f, ran(d, 'wanted')), entry('other', f, ran(d, 'other'))]);
        const r = sweep('--manifest', manifest, '--only', 'wanted');
        assert.match(r.stdout, /all 1 manifest entry applies/);
        assert.match(r.stdout, /^SURVIVED\s+wanted\b/m, 'premise: the named entry ran to a verdict');
        assert.ok(existsSync(join(dir, 'ran-wanted')) && !existsSync(join(dir, 'ran-other')), 'an entry that was not asked for was run');
        assert.doesNotMatch(r.stdout, /\bother\b/);
    });

    test('an entry\'s `in` reaches the tool: the same line in another block is not the one broken', (t) => {
        const { dir, target, manifest } = scratch(t, (f, d) => [{ ...entry('aimed', f, [process.execPath, '-e',
            `require('fs').copyFileSync(${JSON.stringify(f)}, ${JSON.stringify(join(d, 'seen'))})`], 'keep: 1;'), in: '.second {' }]);
        const text = '.first {\n  keep: 1;\n}\n.second {\n  keep: 1;\n}\n';
        writeFileSync(target, text);
        const r = sweep('--manifest', manifest);
        assert.match(r.stdout, /^SURVIVED\s+aimed\b/m, `premise: it ran — ${r.stdout}\n${r.stderr}`);
        assert.equal(readFileSync(join(dir, 'seen'), 'utf8'), '.first {\n  keep: 1;\n}\n.second {\n  gone\n}\n');
        assert.equal(readFileSync(target, 'utf8'), text);
    });

    test('a malformed entry, or an --only naming nothing, is refused outright', (t) => {
        const { manifest } = scratch(t, (f) => [{ ...entry('typo', f, bites(f)), replcae: 'x' }]);
        const bad = sweep('--manifest', manifest);
        assert.equal(bad.status, 1);
        assert.match(bad.stderr, /unknown key "replcae"/);
        // Each of the other shape rules, one manifest apiece (test audit, 22 Dec 2026): only the misspelt key was asked,
        // so an EMPTY manifest — which applies, kills nothing and exits 0 — and a repeated id both passed as well-formed.
        for (const [why, entries, says] of /** @type {Array<[string, (f: string) => unknown, RegExp]>} */ ([
            ['an empty manifest', () => [], /MUTATIONS is not a non-empty array/],
            ['two entries on one id', (f) => [entry('same', f, bites(f)), entry('same', f, bites(f))], /entry 1 \(same\): duplicate id/],
            ['a file that is not there', (f) => [entry('lost', `${f}.gone`, bites(f))], /entry 0 \(lost\): file .*\.gone does not exist/],
            ['no find', (f) => [{ ...entry('aimless', f, bites(f)), find: ' ' }], /"find" must be a non-empty string/],
            ['no command', (f) => [{ ...entry('idle', f, bites(f)), test: [] }], /"test" must be a non-empty array of strings/],
            ['an empty `in`', (f) => [{ ...entry('wide', f, bites(f)), in: '' }], /"in", when given, must be a non-empty string/],
        ])) {
            const made = scratch(t, (f) => /** @type {object[]} */ (entries(f)));
            const r = sweep('--manifest', made.manifest);
            assert.equal(r.status, 1, `${why}: ${r.stdout}`);
            assert.match(r.stderr, says, why);
            assert.doesNotMatch(r.stdout, /manifest entr/, `${why}: nothing may be checked or run from a malformed manifest`);
            assert.equal(readFileSync(made.target, 'utf8'), 'alpha GUARD omega\n');
        }
        const { manifest: fine } = scratch(t, (f) => [entry('real', f, bites(f))]);
        const none = sweep('--manifest', fine, '--only', 'imaginary');
        assert.equal(none.status, 1);
        assert.match(none.stderr, /--only names no such entry: imaginary/);
        // An unset shell variable: `--only "$ids"` swept everything.
        // A comma and nothing else checked no entry, and said all was well.
        for (const nothing of ['', ' , ']) {
            const empty = sweep('--manifest', fine, '--only', nothing);
            assert.equal(empty.status, 2, empty.stdout);
            assert.match(empty.stderr, /--only needs a value/);
        }
    });
});

// 3. THE LINK TO THE TEST ROTS. Each entry's test is the file whose `// @guards <id>` names it
//    (scripts/mutation-guards.mjs), not a file name typed into the manifest — a hand-typed name kept
//    pointing at a file the guarding test had left, and the sweep reported a survivor a week later
//    (21 Dec 2026). A missing or misspelt tag now stops the manifest loading on the commit that made it.
describe('each entry\'s test is read from the tag on the test that guards it', async () => {
    const { withGuardCommands, guardTagsIn } = await import('../scripts/mutation-guards.mjs');
    const MOCKS = '--experimental-test-module-mocks';
    /** A scratch repository root holding `files` under test/. @param {any} t @param {Record<string, string>} files */
    function root(t, files) {
        const dir = mkdtempSync(join(tmpdir(), 'mutation-guards-'));
        t.after(() => rmSync(dir, { recursive: true, force: true }));
        mkdirSync(join(dir, 'test'));
        for (const [name, src] of Object.entries(files)) writeFileSync(join(dir, 'test', name), src);
        return dir;
    }
    const e = (/** @type {string} */ id) => ({ id, file: 'x.js', find: 'a', replace: 'b', breaks: 'something' });

    test('a tag names one entry or several, and the file runs with its own lane\'s flags', (t) => {
        assert.deepEqual(guardTagsIn('// @guards one\n  // @guards two, three\nconst x = "// @guards not-a-line-start";'), ['one', 'two', 'three']);
        const dir = root(t, {
            'a.test.mjs': '// @lane unit\n// @guards one\ntest("x", () => {});\n',
            'b.test.mjs': '// @lane hygiene\n// @guards two\ntest("y", () => {});\n',
        });
        const [one, two] = withGuardCommands([e('one'), e('two')], dir, 'NODE');
        assert.deepEqual(one.test, ['NODE', MOCKS, 'scripts/run-tests.mjs', 'test/a.test.mjs']);
        assert.deepEqual(two.test, ['NODE', 'scripts/run-tests.mjs', 'test/b.test.mjs']);
    });

    test('an entry no test tags, a tag naming no entry, and a file in no mutation lane are refused together', (t) => {
        const dir = root(t, {
            'a.test.mjs': '// @lane unit\n// @guards one, typo-entry\n',
            'c.test.mjs': '// @lane rules\n// @guards three\n',
        });
        assert.throws(() => withGuardCommands([e('one'), e('untagged'), e('three')], dir, 'NODE'), (err) => {
            const msg = /** @type {Error} */ (err).message;
            assert.match(msg, /untagged: no test carries "\/\/ @guards untagged"/);
            assert.match(msg, /@guards typo-entry names no manifest entry/);
            assert.match(msg, /three: test\/c\.test\.mjs is in none of the mutation lanes/);
            return true;
        });
    });

    test('tagged files that need different node flags cannot run as one command', (t) => {
        const dir = root(t, {
            'a.test.mjs': '// @lane unit\n// @guards one\n',
            'b.test.mjs': '// @lane hygiene\n// @guards one\n',
        });
        assert.throws(() => withGuardCommands([e('one')], dir, 'NODE'), /one: its tagged files .* run with different node flags/);
    });
});
