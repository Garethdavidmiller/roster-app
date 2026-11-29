#!/usr/bin/env node
/**
 * bump-version.mjs — update the app version in the 2 RUNTIME locations (v16.81).
 *
 * Usage:
 *   node scripts/bump-version.mjs 13.48
 *   npm run bump 13.48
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
 * so and goes on: CI's version job refuses a number an earlier open pull request holds either way.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { claimRefusal, hundredths, heldVersions } from './version-claims.mjs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const newVersion = process.argv[2];

/** @param {string} msg */
function refuse(msg) {
    console.error(`✗ ${msg}\n  Nothing was written.`);
    process.exit(1);
}

if (!newVersion || !/^\d+\.\d{2}$/.test(newVersion)) {
    console.error('Usage: node scripts/bump-version.mjs <version>  e.g. 13.48 — exactly two decimals:'
        + ' 25.70, never 25.7 (the service worker would order that as 25.07).');
    process.exit(1);
}


const LOCATIONS = [
    // 1. roster-data.js — the APP_VERSION export every runtime read uses.
    { file: 'roster-data.js', pattern: /export const APP_VERSION = '(\d+\.\d+)'/, line: (/** @type {string} */ v) => `export const APP_VERSION = '${v}'` },
    // 2. service-worker.js — the APP_VERSION const that names the SW cache.
    { file: 'service-worker.js', pattern: /const APP_VERSION = '(\d+\.\d+)'/, line: (/** @type {string} */ v) => `const APP_VERSION = '${v}'` },
];

const read = LOCATIONS.map(loc => {
    const src = readFileSync(join(ROOT, loc.file), 'utf8');
    const m = loc.pattern.exec(src);
    if (!m) refuse(`the APP_VERSION line was not found in ${loc.file} (${loc.pattern}) — has it moved?`);
    return { ...loc, src, current: /** @type {RegExpExecArray} */ (m)[1] };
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
if (hundredths(newVersion) <= hundredths(current)) {
    refuse(`${newVersion} is not above the current ${current}. The version names the service-worker`
        + ' cache, so it only ever goes up.');
}

/**
 * Every remote branch's version, read from a commit-and-tree-only fetch into a scratch ref space
 * that is removed again; null when the branches cannot be read.
 * @returns {{ branches: Array<{ name: string, version: string|null }>, here: string|null }|null}
 */
function remoteBranches() {
    const git = (/** @type {string[]} */ args, timeout = 15000) =>
        execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf8', timeout, stdio: ['ignore', 'pipe', 'ignore'] });
    try { git(['rev-parse', '--is-inside-work-tree']); } catch { return null; }
    const SPACE = 'refs/bump-check/';
    try {
        git(['fetch', '--quiet', '--no-tags', '--filter=blob:none', 'origin', `+refs/heads/*:${SPACE}*`], 90000);
        const here = (() => { try { return git(['rev-parse', '--abbrev-ref', 'HEAD']).trim(); } catch { return null; } })();
        const refs = git(['for-each-ref', '--format=%(refname)', SPACE]).split('\n').filter(Boolean);
        const branches = refs.map(ref => {
            let version = null;
            try { version = /APP_VERSION = '(\d+\.\d+)'/.exec(git(['show', `${ref}:roster-data.js`], 30000))?.[1] ?? null; } catch { /* no such file there */ }
            return { name: ref.slice(SPACE.length), version };
        });
        return { branches, here };
    } catch {
        return null;
    } finally {
        try {
            const left = git(['for-each-ref', '--format=delete %(refname)', SPACE]);
            if (left) execFileSync('git', ['-C', ROOT, 'update-ref', '--stdin'], { input: left, stdio: ['pipe', 'ignore', 'ignore'] });
        } catch { /* nothing left to remove */ }
    }
}

const remote = remoteBranches();
if (!remote) {
    console.log('⚠ The other branches could not be read (offline, or not a git checkout), so this number was not\n'
        + '  checked against them. CI\'s version job still refuses one an earlier open pull request holds.');
} else {
    const refusal = claimRefusal({ wanted: newVersion, current, ...heldVersions(remote) });
    if (refusal) refuse(refusal);
}

console.log(`Bumping version ${current} → ${newVersion}…`);
for (const loc of read) {
    // A function replacement, so nothing in the line is read as a `$` pattern.
    writeFileSync(join(ROOT, loc.file), loc.src.replace(loc.pattern, () => loc.line(newVersion)));
    console.log(`  ✓ ${loc.file}`);
}
console.log(`\nDone. Run tests to verify: npm test`);
