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
const CONFLICT = fileURLToPath(new URL('./scripts/version-conflict.mjs', REPO_ROOT_URL));

/**
 * Bump a scratch tree whose two files read `rd` and `sw`; report the exit and what each file says now.
 * @param {any} t @param {string} rd @param {string} sw @param {string[]} args
 */
function bump(t, rd, sw, ...args) {
    const dir = mkdtempSync(join(tmpdir(), 'bump-version-script-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    mkdirSync(join(dir, 'scripts'));
    copyFileSync(SCRIPT, join(dir, 'scripts', 'bump-version.mjs'));
    copyFileSync(CLAIMS, join(dir, 'scripts', 'version-claims.mjs'));
    copyFileSync(CONFLICT, join(dir, 'scripts', 'version-conflict.mjs'));
    writeFileSync(join(dir, 'app-version.js'), `// header\nexport const APP_VERSION = '${rd}';\nexport const X = 1;\n`);
    writeFileSync(join(dir, 'service-worker.js'), `// header\nconst APP_VERSION = '${sw}';\nconst CACHE = 'v' + APP_VERSION;\n`);
    const r = spawnSync(process.execPath, [join(dir, 'scripts', 'bump-version.mjs'), ...args], { encoding: 'utf8' });
    const at = (/** @type {string} */ f) => (readFileSync(join(dir, f), 'utf8').match(/APP_VERSION = '([^']*)'/) || [])[1];
    return { status: r.status, out: r.stdout + r.stderr, rd: at('app-version.js'), sw: at('service-worker.js'),
        rdText: readFileSync(join(dir, 'app-version.js'), 'utf8') };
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
    const two = bump(t, '25.69', '25.69', '25.70', '25.71');
    assert.deepEqual([two.status, two.rd, two.sw], [1, '25.69', '25.69'], 'and a second word, which was ignored');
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
    copyFileSync(CONFLICT, join(dir, 'scripts', 'version-conflict.mjs'));
    /** @param {string} v */
    const at = (v) => {
        writeFileSync(join(dir, 'app-version.js'), `export const APP_VERSION = '${v}';\n`);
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
    return { status: r.status, out: r.stdout + r.stderr, rd: v('app-version.js'), sw: v('service-worker.js'),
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
    // MAIN'S OWN NUMBER, through the script (test audit, 22 Dec 2026): only a number BELOW main's was asked here, so
    // "at or below" could become "below" in what the script is handed — and the release that ships main's own
    // service worker again, to no device, is the one on exactly main's number.
    const same = bumpIn(dir, '25.64');
    assert.equal(same.status, 1, same.out);
    assert.match(same.out, /main is already at 25\.64/);
    assert.deepEqual([same.rd, same.sw], ['25.60', '25.60']);
    const above = bumpIn(dir, '25.65');
    assert.equal(above.status, 0, above.out);
    assert.deepEqual([above.rd, above.sw], ['25.65', '25.65'], 'one above main is the first number that may be taken');
});

test('this branch\'s own number is never a clash with itself', (t) => {
    const dir = scratchRepo(t, { here: '25.61', main: '25.60', others: {} });
    // Its own remote copy holds 25.61 — re-reading it must not refuse the next bump of the same branch.
    const r = bumpIn(dir, '25.62');
    assert.equal(r.status, 0, r.out);
});

// THE CASE THE TEST ABOVE IS NAMED FOR (test audit, 22 Dec 2026). Asking for 25.62 over an own 25.61 passes whether or
// not the script knows which branch it is on — nobody holds 25.62 — so the script could stop reading its branch's name
// and that test stayed green. The clash only exists when the number wanted IS the one this branch's pushed copy holds:
// a branch restarted from main after its pull request merged (CLAUDE.md → Version bumping), bumping again.
test('…asked for by name: a branch restarted below its own pushed number may take that number, and `next` offers it', (t) => {
    for (const how of ['25.61', 'next']) {
        const dir = scratchRepo(t, { here: '25.61', main: '25.60', others: { 'claude/other-session': '25.62' } });
        for (const [f, line] of [['app-version.js', 'export const APP_VERSION'], ['service-worker.js', 'const APP_VERSION']]) {
            writeFileSync(join(dir, f), `${line} = '25.60';\n`);   // this checkout is back at main's number
        }
        assert.match(git(dir, 'show', 'origin/mine:app-version.js'), /'25\.61'/, 'premise: the pushed copy of THIS branch holds 25.61');
        const r = bumpIn(dir, how);
        assert.equal(r.status, 0, `${how}: ${r.out}`);
        assert.deepEqual([r.rd, r.sw], ['25.61', '25.61'], `${how}: its own number is free to it`);
        // …and a number ANOTHER branch holds is still refused from the same checkout.
        const clash = bumpIn(dir, '25.62');
        assert.equal(clash.status, 1, clash.out);
        assert.match(clash.out, /25\.62 is already held by claude\/other-session/);
    }
});

test('two branches on one number are both named', (t) => {
    const dir = scratchRepo(t, { here: '25.60', main: '25.60', others: { 'claude/one': '25.61', 'claude/two': '25.61' } });
    const r = bumpIn(dir, '25.61');
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /25\.61 is already held by claude\/one, claude\/two\./);
});

// ── `npm run bump next` (19 Dec 2026) ──────────────────────────────────────────────────────────────
// Each renumber was a guess, a refusal and a second run; `next` takes the number the refusal would name.

test('`next` takes the first number above main and every branch\'s, and writes it to both files', (t) => {
    const dir = scratchRepo(t, { here: '25.60', main: '25.62', others: { 'claude/other-session': '25.63', 'claude/third': '25.65' } });
    const r = bumpIn(dir, 'next');
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /next free number is 25\.64/);
    assert.deepEqual([r.rd, r.sw], ['25.64', '25.64'], 'above main, past the held 25.63, into the gap before 25.65');
    assert.equal(r.leftover, '', 'the scratch refs it read the branches into are gone');
});

test('`next` writes two decimals across a whole number and below .10 — never 26.0 or 26.1', (t) => {
    // What `next` writes it also has to be able to read: the script refuses a version that is not NN.NN.
    for (const [here, expected] of [['25.99', '26.00'], ['26.00', '26.01'], ['26.08', '26.09'], ['26.09', '26.10']]) {
        const dir = scratchRepo(t, { here, main: here, others: {} });
        const r = bumpIn(dir, 'next');
        assert.equal(r.status, 0, r.out);
        assert.deepEqual([r.rd, r.sw], [expected, expected], `after ${here}`);
    }
});

test('`next` never guesses: where the branches cannot be read it refuses and writes nothing', (t) => {
    const r = bump(t, '25.69', '25.69', 'next');   // a scratch folder, not a checkout
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /could not be read/);
    assert.deepEqual([r.rd, r.sw], ['25.69', '25.69']);
});

test('when the branches cannot be read the bump says so and goes on — CI is the backstop', (t) => {
    const r = bump(t, '25.69', '25.69', '25.70');   // a scratch folder, not a checkout
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /could not be read/);
    assert.deepEqual([r.rd, r.sw], ['25.70', '25.70']);
});

// ── IT LEAVES .git/config AS IT FOUND IT ───────────────────────────────────────────────────────────
// The read is a `--filter=blob:none` fetch, and on a FULL clone git records that by marking origin a
// promisor remote and raising the repository format — so a bump turned the owner's full clone partial
// for good, and later fetches skipped blobs. `git init` here makes a full clone's config.

const PARTIAL_KEYS = ['remote.origin.promisor', 'remote.origin.partialclonefilter', 'core.repositoryformatversion', 'extensions.partialclone'];

/** Each key's local value, or null when unset. @param {string} dir */
function partialKeys(dir) {
    return Object.fromEntries(PARTIAL_KEYS.map(k => {
        const r = spawnSync('git', ['config', '--local', '--get', k], { cwd: dir, encoding: 'utf8' });
        return [k, r.status === 0 ? r.stdout.trim() : null];
    }));
}

test('a full clone stays a full clone: the read puts back every key the filtered fetch wrote', (t) => {
    const dir = scratchRepo(t, { here: '25.60', main: '25.60', others: { 'claude/other-session': '25.61' } });
    const was = partialKeys(dir);
    assert.equal(was['remote.origin.promisor'], null, 'the scratch checkout starts as a full clone');
    assert.equal(was['remote.origin.partialclonefilter'], null);
    const configBefore = git(dir, 'config', '--local', '--list');
    for (const wanted of ['25.61', '25.62']) {   // a refused bump and a written one
        const r = bumpIn(dir, wanted);
        assert.match(r.out, wanted === '25.61' ? /already held by claude\/other-session/ : /Bumping version/,
            'the branches were really read, so the filtered fetch really ran');
        assert.deepEqual(partialKeys(dir), was, `after bumping to ${wanted}`);
        assert.equal(git(dir, 'config', '--local', '--list'), configBefore, 'and nothing else in .git/config moved');
    }
});

test('a clone that was ALREADY partial keeps its own settings', (t) => {
    const dir = scratchRepo(t, { here: '25.60', main: '25.60', others: {} });
    git(dir, 'config', 'core.repositoryformatversion', '1');
    git(dir, 'config', 'remote.origin.promisor', 'true');
    git(dir, 'config', 'remote.origin.partialclonefilter', 'tree:0');
    const was = partialKeys(dir);
    const r = bumpIn(dir, '25.61');
    assert.equal(r.status, 0, r.out);
    assert.deepEqual(partialKeys(dir), was);
});

// ── A BRANCH THAT HAS NO VERSION IS NOT A BRANCH THAT COULD NOT BE READ ───────────────────────────
// `git show <ref>:app-version.js` failing used to mean "this branch holds no version", whatever the
// reason — a timeout or a missing object hid a branch that might hold the very number asked for.

test('a branch with no app-version.js holds no version, and is not reported as unreadable', (t) => {
    const dir = scratchRepo(t, { here: '25.60', main: '25.60', others: {} });
    git(dir, 'checkout', '--quiet', '--orphan', 'docs-only');
    git(dir, 'rm', '--quiet', '-r', '--cached', '.');
    writeFileSync(join(dir, 'NOTES.md'), 'no app here\n');
    git(dir, 'add', 'NOTES.md');
    git(dir, 'commit', '--quiet', '-m', 'docs');
    git(dir, 'push', '--quiet', 'origin', 'HEAD:refs/heads/docs-only');
    git(dir, 'checkout', '--quiet', '-f', 'mine');
    const r = bumpIn(dir, '25.61');
    assert.equal(r.status, 0, r.out);
    assert.doesNotMatch(r.out, /could not be read/, r.out);
});

// Goes with HOMES' old home (scripts/bump-version.mjs, which has the date).
test('a branch cut before the version had a file of its own still holds its number, in roster-data.js', (t) => {
    const dir = scratchRepo(t, { here: '25.60', main: '25.60', others: { 'claude/older': '25.61' } });
    git(dir, 'checkout', '--quiet', '-B', 'older', 'origin/claude/older');
    git(dir, 'mv', 'app-version.js', 'roster-data.js');
    git(dir, 'commit', '--quiet', '-m', 'the old layout');
    git(dir, 'push', '--quiet', 'origin', 'HEAD:refs/heads/claude/older');
    git(dir, 'checkout', '--quiet', 'mine');
    const r = bumpIn(dir, '25.61');
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /25\.61 is already held by claude\/older/);
    assert.equal(bumpIn(dir, 'next').rd, '25.62');
});

test('a branch whose app-version.js could not be READ is named in a warning, not counted as empty', (t) => {
    const dir = scratchRepo(t, { here: '25.60', main: '25.60', others: { 'claude/unreachable': '25.66' } });
    // Take that branch's app-version.js out of both object stores, so reading it fails the way a
    // timeout or a blob the remote will not send fails — not with "no such path".
    const blob = git(dir, 'rev-parse', 'origin/claude/unreachable:app-version.js').trim();
    for (const store of [join(dir, '.git', 'objects'), join(dir, '..', 'origin.git', 'objects')]) {
        rmSync(join(store, blob.slice(0, 2), blob.slice(2)));
    }
    const r = bumpIn(dir, '25.61');
    assert.equal(r.status, 0, 'the header promises it says so and goes on — CI is the backstop');
    assert.match(r.out, /1 branch\(es\) could not be read, so this number was NOT checked against them:\n\s+claude\/unreachable\n/, r.out);
    assert.deepEqual([r.rd, r.sw], ['25.61', '25.61']);
});

// ── A MERGE THAT CONFLICTS ON THE VERSION (4 Dec 2026) ─────────────────────────────────────────────
// Resolved by taking one side of each whole file, it dropped a notice photo main had merged in cleanly.
// Only the conflict blocks are resolved, and only where nothing but the version or generated lines differ.

/** Bump a scratch tree whose two files hold exactly the given text. @param {any} t @param {string} rd @param {string} sw @param {string} arg */
function bumpTexts(t, rd, sw, arg) {
    const dir = mkdtempSync(join(tmpdir(), 'bump-version-merge-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    mkdirSync(join(dir, 'scripts'));
    for (const [from, name] of [[SCRIPT, 'bump-version.mjs'], [CLAIMS, 'version-claims.mjs'], [CONFLICT, 'version-conflict.mjs']]) copyFileSync(from, join(dir, 'scripts', name));
    writeFileSync(join(dir, 'app-version.js'), rd);
    writeFileSync(join(dir, 'service-worker.js'), sw);
    const r = spawnSync(process.execPath, [join(dir, 'scripts', 'bump-version.mjs'), arg], { encoding: 'utf8' });
    return { status: r.status, out: r.stdout + r.stderr, rd: readFileSync(join(dir, 'app-version.js'), 'utf8'), sw: readFileSync(join(dir, 'service-worker.js'), 'utf8') };
}
const conflict = (/** @type {string} */ ours, /** @type {string} */ theirs) => `<<<<<<< HEAD\n${ours}\n=======\n${theirs}\n>>>>>>> origin/main`;
const RD = (/** @type {string} */ v) => `export const APP_VERSION = '${v}';`;
const SW = (/** @type {string} */ v) => `const APP_VERSION = '${v}';`;

test('mid-merge, the version blocks are resolved, every cleanly merged line is kept, and the new number written', (t) => {
    const sw = ['// header', conflict(SW('28.12'), SW('28.11')), 'const IMAGE_ASSETS = [', "    './images/a.webp',", "    './images/from-main.webp',", '];', ''].join('\n');
    const r = bumpTexts(t, `// header\n${conflict(RD('28.12'), RD('28.11'))}\nexport const X = 1;\n`, sw, '28.12');
    assert.equal(r.status, 0, r.out);
    assert.equal(r.rd, "// header\nexport const APP_VERSION = '28.12';\nexport const X = 1;\n");
    assert.match(r.sw, /const APP_VERSION = '28\.12';/);
    assert.match(r.sw, /from-main\.webp/, 'the line main added outside the conflict is kept');
    assert.doesNotMatch(r.sw + r.rd, /<<<<<<<|=======|>>>>>>>/);
    assert.match(r.out, /git add app-version\.js service-worker\.js/);
});

test('mid-merge, the number must be above the version being merged in, not only this branch\'s', (t) => {
    const r = bumpTexts(t, conflict(RD('28.12'), RD('28.13')) + '\n', conflict(SW('28.12'), SW('28.13')) + '\n', '28.13');
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /not above the current 28\.13/);
    assert.match(r.rd, /<<<<<<< HEAD/, 'nothing was written');
});

test('a conflict in anything but the version or generated lines is refused, and nothing is written', (t) => {
    const rd = `${conflict(`${RD('28.12')}\nexport const X = 1;`, `${RD('28.11')}\nexport const X = 2;`)}\n`;
    const r = bumpTexts(t, rd, conflict(SW('28.12'), SW('28.11')) + '\n', '28.12');
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /app-version\.js: the conflict at line 1 differs in more than the version/);
    assert.equal(r.rd, rd);
    assert.match(r.sw, /<<<<<<< HEAD/, 'the other file was not written either');
});

test('a conflict inside the generated module list is resolved and left for generate:copies', (t) => {
    const sw = ['// header', conflict(SW('28.12'), SW('28.11')), 'const APP_FILES = [', '// GENERATED app files: npm run generate:copies writes these.',
        conflict("    'a.js',\n    'mine.js',", "    'a.js',\n    'theirs.js',"), '// END GENERATED app files', '];', ''].join('\n');
    const r = bumpTexts(t, conflict(RD('28.12'), RD('28.11')) + '\n', sw, '28.12');
    assert.equal(r.status, 0, r.out);
    assert.doesNotMatch(r.sw, /<<<<<<<|>>>>>>>/);
    assert.match(r.out, /run npm run generate:copies/);
    // …but a difference OUTSIDE the generated region is a real conflict, wherever the region's own edges fall: with no
    // region, after it has closed, in the block that closes it, and in the block after that one.
    const END = '// END GENERATED app files', photo = conflict("    './images/mine.webp',", "    './images/theirs.webp',");
    const closes = (/** @type {string} */ mine, /** @type {string} */ theirs) => sw.replace(`'mine.js',`, `'mine.js',\n${END}${mine}`)
        .replace(`'theirs.js',`, `'theirs.js',\n${END}${theirs}`).replace(`origin/main\n${END}`, 'origin/main');
    for (const real of [sw.replace('// GENERATED app files: npm run generate:copies writes these.\n', ''), sw + photo + '\n',
        closes("\n    './images/mine.webp',", "\n    './images/theirs.webp',"), closes('', '') + photo + '\n']) {
        const refused = bumpTexts(t, conflict(RD('28.12'), RD('28.11')) + '\n', real, '28.12');
        assert.match(refused.out, /service-worker\.js: the conflict at line \d+ differs in more than the version/, real);
        assert.equal(refused.sw, real);
    }
    assert.equal(bumpTexts(t, conflict(RD('28.12'), RD('28.11')) + '\n', closes('', ''), '28.12').status, 0, 'premise: closed inside a block, it is still only generated lines');
});

test('a diff3 conflict (with the base section) is read the same way', (t) => {
    const d3 = (/** @type {(v: string) => string} */ f) => `<<<<<<< HEAD\n${f('28.12')}\n||||||| base\n${f('28.10')}\n=======\n${f('28.11')}\n>>>>>>> origin/main\n`;
    const r = bumpTexts(t, d3(RD), d3(SW), '28.12');
    assert.equal(r.status, 0, r.out);
    assert.equal(r.rd, `${RD('28.12')}\n`);
});
