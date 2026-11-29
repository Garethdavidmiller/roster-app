// @lane hygiene
// bump-version-script.test.mjs — scripts/bump-version.mjs, tested by RUNNING it on a scratch copy.
//
// Nothing ran the bump script, and every version-ordering test fed it canonical NN.NN strings only.
// It accepted `25.7` — 25.70 to CI and the hook, 25.07 to the service worker's ordering — and a
// version LOWER than the current one; and when one file already held the target (a merge
// resolution) it wrote the other first and then stopped, leaving the two disagreeing (whole-app
// check, 10 November 2026). The script resolves both files from its own folder, so each case copies
// it beside two scratch version files and runs the real code. Part of test:hygiene.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const SCRIPT = fileURLToPath(new URL('./scripts/bump-version.mjs', REPO_ROOT_URL));
const CLAIMS = fileURLToPath(new URL('./scripts/version-claims.mjs', REPO_ROOT_URL));

/**
 * Bump a scratch tree whose two files read `rd` and `sw`; report the exit and what each file says now.
 * @param {any} t @param {string} rd @param {string} sw @param {string} [arg]
 */
function bump(t, rd, sw, arg) {
    const dir = mkdtempSync(join(tmpdir(), 'bump-version-script-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    mkdirSync(join(dir, 'scripts'));
    copyFileSync(SCRIPT, join(dir, 'scripts', 'bump-version.mjs'));
    copyFileSync(CLAIMS, join(dir, 'scripts', 'version-claims.mjs'));
    writeFileSync(join(dir, 'roster-data.js'), `// header\nexport const APP_VERSION = '${rd}';\nexport const X = 1;\n`);
    writeFileSync(join(dir, 'service-worker.js'), `// header\nconst APP_VERSION = '${sw}';\nconst CACHE = 'v' + APP_VERSION;\n`);
    const r = spawnSync(process.execPath, [join(dir, 'scripts', 'bump-version.mjs'), ...(arg ? [arg] : [])], { encoding: 'utf8' });
    const at = (/** @type {string} */ f) => (readFileSync(join(dir, f), 'utf8').match(/APP_VERSION = '([^']*)'/) || [])[1];
    return { status: r.status, out: r.stdout + r.stderr, rd: at('roster-data.js'), sw: at('service-worker.js'),
        rdText: readFileSync(join(dir, 'roster-data.js'), 'utf8') };
}

test('a two-decimal version above the current one is written to both files, and nothing else changes', (t) => {
    const r = bump(t, '25.69', '25.69', '25.70');
    assert.equal(r.status, 0, r.out);
    assert.deepEqual([r.rd, r.sw], ['25.70', '25.70']);
    assert.equal(r.rdText, "// header\nexport const APP_VERSION = '25.70';\nexport const X = 1;\n");
});

test('a version that is not exactly two decimals is refused: 25.7 is 25.07 to the worker', (t) => {
    for (const bad of ['25.7', '25.640', '25', 'v25.70', '25.70.1']) {
        const r = bump(t, '25.69', '25.69', bad);
        assert.equal(r.status, 1, `${bad} must be refused`);
        assert.deepEqual([r.rd, r.sw], ['25.69', '25.69'], `${bad}: nothing may be written`);
    }
    assert.equal(bump(t, '25.69', '25.69').status, 1, 'and no version at all');
});

test('a version that is not ABOVE the current one is refused — the version names the cache', (t) => {
    for (const notAbove of ['25.36', '25.63', '24.99']) {
        const r = bump(t, '25.63', '25.63', notAbove);
        assert.equal(r.status, 1, `${notAbove} over 25.63 must be refused`);
        assert.match(r.out, /not above the current 25\.63/);
        assert.deepEqual([r.rd, r.sw], ['25.63', '25.63']);
    }
    assert.equal(bump(t, '25.99', '25.99', '26.00').status, 0, 'crossing a whole number is fine');
});

test('two files that disagree are refused BEFORE either is written', (t) => {
    // The merge-resolution case, both ways round: the old script wrote one and then stopped.
    for (const [rd, sw] of [['25.65', '25.64'], ['25.64', '25.65']]) {
        const r = bump(t, rd, sw, '25.65');
        assert.equal(r.status, 1, r.out);
        assert.match(r.out, /reads 25\.6\d but service-worker\.js reads 25\.6\d/);
        assert.deepEqual([r.rd, r.sw], [rd, sw], 'neither file was touched');
    }
});

// ── A NUMBER ANOTHER BRANCH HOLDS (owner, 29 Nov 2026) ─────────────────────────────────────────────
// Two sessions each bumped to 27.47 that morning: CI compared each branch only with main, and the bump
// with nothing at all. These run the real script in a scratch checkout whose `origin` is a scratch bare
// repository, so the git reading is the production path, not a stand-in.

/** Run git in `cwd`, as a scratch author. @param {string} cwd @param {string[]} args */
function git(cwd, ...args) {
    const r = spawnSync('git', ['-c', 'user.name=Scratch', '-c', 'user.email=scratch@example.invalid',
        '-c', 'init.defaultBranch=main', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')} (${r.status}): ${r.stderr}${r.stdout}${r.error ?? ''}`);
    return r.stdout;
}

/**
 * A checkout on branch `mine` at `here`, whose origin holds main at `main` and each of `others`.
 * @param {any} t @param {{ here: string, main: string, others: Record<string, string> }} o
 */
function scratchRepo(t, { here, main, others }) {
    const root = mkdtempSync(join(tmpdir(), 'bump-claims-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const remote = join(root, 'origin.git');
    const dir = join(root, 'work');
    mkdirSync(dir);
    git(root, 'init', '--quiet', '--bare', remote);
    git(dir, 'init', '--quiet');
    git(dir, 'remote', 'add', 'origin', remote);
    mkdirSync(join(dir, 'scripts'));
    copyFileSync(SCRIPT, join(dir, 'scripts', 'bump-version.mjs'));
    copyFileSync(CLAIMS, join(dir, 'scripts', 'version-claims.mjs'));
    /** @param {string} v */
    const at = (v) => {
        writeFileSync(join(dir, 'roster-data.js'), `export const APP_VERSION = '${v}';\n`);
        writeFileSync(join(dir, 'service-worker.js'), `const APP_VERSION = '${v}';\n`);
        git(dir, 'add', '-A');
        git(dir, 'commit', '--quiet', '--allow-empty', '-m', v);
    };
    at(here);
    git(dir, 'push', '--quiet', 'origin', 'HEAD:refs/heads/mine');
    for (const [name, v] of Object.entries(others)) { at(v); git(dir, 'push', '--quiet', 'origin', `HEAD:refs/heads/${name}`); git(dir, 'reset', '--quiet', '--hard', 'HEAD~1'); }
    at(main);
    git(dir, 'push', '--quiet', 'origin', 'HEAD:refs/heads/main');
    git(dir, 'checkout', '--quiet', '-B', 'mine', 'origin/mine');
    return dir;
}

/** @param {string} dir @param {string} wanted */
function bumpIn(dir, wanted) {
    const r = spawnSync(process.execPath, [join(dir, 'scripts', 'bump-version.mjs'), wanted], { cwd: dir, encoding: 'utf8' });
    const v = (/** @type {string} */ f) => (readFileSync(join(dir, f), 'utf8').match(/APP_VERSION = '([^']*)'/) || [])[1];
    return { status: r.status, out: r.stdout + r.stderr, rd: v('roster-data.js'), sw: v('service-worker.js'),
        leftover: git(dir, 'for-each-ref', 'refs/bump-check/') };
}

test('a number another branch holds is refused, naming the branch and the next free number', (t) => {
    const dir = scratchRepo(t, { here: '25.60', main: '25.60', others: { 'claude/other-session': '25.61', 'claude/third': '25.62' } });
    const r = bumpIn(dir, '25.61');
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /25\.61 is already held by claude\/other-session/);
    assert.match(r.out, /next free number is 25\.63/, 'past every held number, not merely the one asked for');
    assert.deepEqual([r.rd, r.sw], ['25.60', '25.60'], 'nothing was written');
    assert.equal(r.leftover, '', 'the scratch refs it read the branches into are gone');
    const ok = bumpIn(dir, '25.63');
    assert.equal(ok.status, 0, ok.out);
    assert.deepEqual([ok.rd, ok.sw], ['25.63', '25.63']);
});

test('a number main has already passed is refused, even when this checkout has not caught up', (t) => {
    const dir = scratchRepo(t, { here: '25.60', main: '25.64', others: {} });
    const r = bumpIn(dir, '25.62');
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /main is already at 25\.64/);
    assert.match(r.out, /next free number is 25\.65/);
    assert.deepEqual([r.rd, r.sw], ['25.60', '25.60']);
});

test('this branch\'s own number is never a clash with itself', (t) => {
    const dir = scratchRepo(t, { here: '25.61', main: '25.60', others: {} });
    // Its own remote copy holds 25.61 — re-reading it must not refuse the next bump of the same branch.
    const r = bumpIn(dir, '25.62');
    assert.equal(r.status, 0, r.out);
});

test('when the branches cannot be read the bump says so and goes on — CI is the backstop', (t) => {
    const r = bump(t, '25.69', '25.69', '25.70');   // a scratch folder, not a checkout
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /could not be read/);
    assert.deepEqual([r.rd, r.sw], ['25.70', '25.70']);
});
