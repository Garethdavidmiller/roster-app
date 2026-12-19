#!/usr/bin/env node
// @ts-check
/**
 * bump-version.mjs — update the app version in the 2 RUNTIME locations (v16.81).
 *
 * Usage:
 *   npm run bump next      — the next number no branch holds (read from the remote): the everyday form
 *   npm run bump 13.48     — a number of your own, refused if a branch holds it
 *
 * `next` (19 Dec 2026): two sessions kept outrunning each other's number, and each renumber was a
 * guess, a refusal, then a second run with the number the refusal named. `next` asks the same question
 * the refusal answers and takes the answer, so a renumber is one command. It needs the branches: offline
 * it refuses rather than guess, since a guessed "next" is exactly the clash it exists to prevent.
 *
 * The 2 locations are:
 *   1. roster-data.js        — APP_VERSION export (authoritative source; drives every runtime read)
 *   2. service-worker.js     — APP_VERSION const (names the SW cache; the actual freshness lever)
 *
 * (The old 7 pure-comment stamps — the SW line-1 comment and six HTML line-2 comments — were
 *  dropped in the v16.81 debt sweep: they were maintenance-only noise that touched 8 files on
 *  ~half of all commits and conflicted across parallel branches, while carrying no runtime effect.
 *  The runtime version is still shown to staff via the About lightbox, which reads APP_VERSION.)
 *
 * EVERYTHING IS CHECKED BEFORE ANYTHING IS WRITTEN (whole-app check, 10 November 2026). It used to
 * write `roster-data.js` and then discover a problem with `service-worker.js`, leaving the two
 * disagreeing — and its own advice for that case failed the same way on the other file. And it took
 * any `digits.digits`: `25.7` read as 25.70 to CI and the hook but as 25.07 to the worker's version
 * ordering, so a 25.69 worker could sweep the newer release's cache; `25.640` outranked every later
 * 25.xx. A version is now exactly two decimals, above the one both files already agree on.
 *
 * AND NOT ONE ANOTHER BRANCH HOLDS (owner, 29 Nov 2026). Two sessions each bumped to 27.47 that
 * morning, and nothing local could see it: CI compared each branch only with main. So before
 * writing, the script reads every branch on the remote (`origin`), refuses a number one of them holds
 * or that main has already passed, and names the next free one — the rule is in
 * scripts/version-claims.mjs. When the branches cannot be read (offline, or not a checkout) it says
 * so and goes on: CI's version job refuses a number another open pull request holds either way.
 * The same goes for ONE branch that could not be read (a timeout, an object the remote would not
 * send): it is named in the warning, never counted as a branch that holds no version. Only git's own
 * "that path is not in this commit" answer means a branch has no `roster-data.js`.
 *
 * AND IT LEAVES .git/config AS IT FOUND IT. The read is a `--filter=blob:none` fetch, and on a FULL
 * clone git records that by marking `origin` a promisor remote (`remote.origin.promisor`,
 * `remote.origin.partialclonefilter`) and raising `core.repositoryformatversion` to 1 — so one bump
 * used to turn a full clone partial for good: later fetches skipped blobs, and an offline `git log -p`
 * or checkout failed. Each key is read before the fetch and put back, or unset, afterwards.
 *
 * AND IT FINISHES A MERGE THAT CONFLICTS ON THE VERSION (4 Dec 2026). Run it on the conflicted files, with
 * the next free number: each conflict block that differs only in the version or in generated lines is
 * resolved, everything git merged cleanly is kept, the new number is written and `generate:copies` runs.
 * A block with any other difference refuses the whole bump (scripts/version-conflict.mjs says why). The
 * number must be above the version being merged IN, the side after `=======`.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { claimRefusal, hundredths, heldVersions, nextFree } from './version-claims.mjs';
import { resolveVersionConflicts } from './version-conflict.mjs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const requested = process.argv[2];
const WANTS_NEXT = requested === 'next';

/** @param {string} msg */
function refuse(msg) {
    console.error(`✗ ${msg}\n  Nothing was written.`);
    process.exit(1);
}

if (!requested || (!WANTS_NEXT && !/^\d+\.\d{2}$/.test(requested))) {
    console.error('Usage: npm run bump next  (the next free number), or npm run bump <version>  e.g. 13.48 —'
        + ' exactly two decimals: 25.70, never 25.7 (the service worker would order that as 25.07).');
    process.exit(1);
}


const LOCATIONS = [
    // 1. roster-data.js — the APP_VERSION export every runtime read uses.
    { file: 'roster-data.js', pattern: /export const APP_VERSION = '(\d+\.\d+)'/, line: (/** @type {string} */ v) => `export const APP_VERSION = '${v}'` },
    // 2. service-worker.js — the APP_VERSION const that names the SW cache.
    { file: 'service-worker.js', pattern: /const APP_VERSION = '(\d+\.\d+)'/, line: (/** @type {string} */ v) => `const APP_VERSION = '${v}'` },
];

const read = LOCATIONS.map(loc => {
    const merged = resolveVersionConflicts(readFileSync(join(ROOT, loc.file), 'utf8'));
    if (merged.refused) refuse(`${loc.file}: ${merged.refused}.`);
    const src = merged.text;
    const m = loc.pattern.exec(src);
    if (!m) refuse(`the APP_VERSION line was not found in ${loc.file} (${loc.pattern}) — has it moved?`);
    // Mid-merge, the number to pass is the one being merged in: this branch's own is about to be replaced.
    return { ...loc, src, merged, current: merged.theirs ?? /** @type {RegExpExecArray} */ (m)[1] };
});

const [first, second] = read;
if (first.current !== second.current) {
    // A merge resolution that set one of them by hand. Which one is right is the question the
    // reader must answer; this script will not guess, and a half-bump is worse than none.
    refuse(`${first.file} reads ${first.current} but ${second.file} reads ${second.current}. Set both to\n`
        + '  the version on main (git show origin/main:roster-data.js | grep APP_VERSION), then re-run.');
}
const current = first.current;
if (!/^\d+\.\d{2}$/.test(current)) {
    refuse(`the current version ${current} is not two decimals — correct both files by hand first.`);
}
if (!WANTS_NEXT && hundredths(requested) <= hundredths(current)) {
    refuse(`${requested} is not above the current ${current}. The version names the service-worker`
        + ' cache, so it only ever goes up.');
}

/**
 * The .git/config keys a filtered fetch writes on a full clone, which the read must put back. The
 * format version is restored LAST, after any extension that needed version 1 is gone again.
 */
const FETCH_WRITES = ['remote.origin.promisor', 'remote.origin.partialclonefilter', 'extensions.partialclone', 'core.repositoryformatversion'];

/**
 * git's answer when the path is simply not in that commit — the one failure that means "this branch
 * holds no version". Anything else (a timeout, a missing object, the network) is a branch that could
 * not be READ, and is reported as such.
 * @param {string} stderr
 */
const isNoSuchPath = (stderr) => /does not exist in '|exists on disk, but not in '/.test(stderr);

/**
 * Every remote branch's version, read from a commit-and-tree-only fetch into a scratch ref space
 * that is removed again; null when the branches cannot be read. `unreadable` names each branch whose
 * `roster-data.js` could not be read (as distinct from one that has none).
 * @returns {{ branches: Array<{ name: string, version: string|null }>, here: string|null, unreadable: string[] }|null}
 */
function remoteBranches() {
    const git = (/** @type {string[]} */ args, timeout = 15000) =>
        execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf8', timeout, stdio: ['ignore', 'pipe', 'pipe'] });
    try { git(['rev-parse', '--is-inside-work-tree']); } catch { return null; }
    const SPACE = 'refs/bump-check/';
    /** Each key's value before the fetch; null when it was unset. @type {Map<string, string|null>} */
    const before = new Map();
    for (const key of FETCH_WRITES) {
        try { before.set(key, git(['config', '--local', '--get', key]).replace(/\n$/, '')); } catch { before.set(key, null); }
    }
    try {
        git(['fetch', '--quiet', '--no-tags', '--filter=blob:none', 'origin', `+refs/heads/*:${SPACE}*`], 90000);
        const here = (() => { try { return git(['rev-parse', '--abbrev-ref', 'HEAD']).trim(); } catch { return null; } })();
        const refs = git(['for-each-ref', '--format=%(refname)', SPACE]).split('\n').filter(Boolean);
        /** @type {string[]} */ const unreadable = [];
        const branches = refs.map(ref => {
            const name = ref.slice(SPACE.length);
            let version = null;
            try {
                version = /APP_VERSION = '(\d+\.\d+)'/.exec(git(['show', `${ref}:roster-data.js`], 30000))?.[1] ?? null;
            } catch (e) {
                if (!isNoSuchPath(String(/** @type {{ stderr?: unknown }} */ (e).stderr ?? ''))) unreadable.push(name);
            }
            return { name, version };
        });
        return { branches, here, unreadable };
    } catch {
        return null;
    } finally {
        try {
            const left = git(['for-each-ref', '--format=delete %(refname)', SPACE]);
            if (left) execFileSync('git', ['-C', ROOT, 'update-ref', '--stdin'], { input: left, stdio: ['pipe', 'ignore', 'ignore'] });
        } catch { /* nothing left to remove */ }
        restoreConfig(git, before);
    }
}

/**
 * Put each key back as it was before the fetch: its old value, or unset when it had none.
 * @param {(args: string[]) => string} git @param {Map<string, string|null>} before
 */
function restoreConfig(git, before) {
    for (const [key, value] of before) {
        try {
            if (value === null) git(['config', '--local', '--unset-all', key]);
            else git(['config', '--local', key, value]);
        } catch { /* already unset */ }
    }
}

const remote = remoteBranches();
if (WANTS_NEXT && !remote) {
    refuse('`next` reads every branch to find the free number, and the branches could not be read (offline, or'
        + '\n  not a git checkout). Pass a number instead: npm run bump <version>.');
}
const newVersion = WANTS_NEXT ? nextFree({ current, ...heldVersions(/** @type {NonNullable<typeof remote>} */ (remote)) }) : requested;
if (WANTS_NEXT) console.log(`The next free number is ${newVersion}.`);
if (!remote) {
    console.log('⚠ The other branches could not be read (offline, or not a git checkout), so this number was not\n'
        + '  checked against them. CI\'s version job still refuses one another open pull request holds.');
} else {
    const refusal = claimRefusal({ wanted: newVersion, current, ...heldVersions(remote) });
    if (refusal) refuse(refusal);
    if (remote.unreadable.length) {
        console.log(`⚠ ${remote.unreadable.length} branch(es) could not be read, so this number was NOT checked against them:\n`
            + `    ${remote.unreadable.join('\n    ')}\n`
            + '  Check each by hand (git show origin/<branch>:roster-data.js). CI\'s version job still refuses a\n'
            + '  number another open pull request holds.');
    }
}

console.log(`Bumping version ${current} → ${newVersion}…`);
for (const loc of read) {
    // A function replacement, so nothing in the line is read as a `$` pattern.
    writeFileSync(join(ROOT, loc.file), loc.src.replace(loc.pattern, () => loc.line(newVersion)));
    console.log(`  ✓ ${loc.file}`);
}
if (read.some(loc => loc.merged.conflicted)) {
    console.log('\nThe version conflict blocks were resolved; every line git merged cleanly is as it was.');
    if (read.some(loc => loc.merged.generated)) {
        const generator = join(ROOT, 'scripts', 'generate-copies.mjs');
        if (existsSync(generator)) execFileSync(process.execPath, [generator], { cwd: ROOT, stdio: 'inherit' });
        else console.log('  Generated lines were in dispute: run npm run generate:copies.');
    }
    console.log('  Check git diff, then git add roster-data.js service-worker.js and finish the merge.');
}
console.log(`\nDone. Run tests to verify: npm test`);
