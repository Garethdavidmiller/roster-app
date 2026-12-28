#!/usr/bin/env node
// @ts-check
/**
 * scripts/changed-specs.mjs — the browser tests a pull request changed, for a run in computer Safari before it merges.
 *
 * WHY. Computer Safari runs only at night (webkit-nightly.yml), so a test written for Chromium and wrong in Safari was found
 * the next morning, after it had merged: three times by 23 Dec 2026, each a fault in the test and not in the app (owner,
 * 23 Dec: "Audit the nightly safari test"). Running the whole project on every pull request would add its ten runner-minutes
 * five times over; running what changed costs a few. e2e.yml's `webkit-changed` job does so.
 *
 * WHAT COUNTS AS CHANGED: a line of an e2e/*.spec.js that is not blank or a comment.
 *   · Inside a test: that test (every row of it, where a loop writes several from one line).
 *   · In a loop or a describe but in none of its tests — its rows, a helper, a beforeEach: every test in it.
 *   · Anywhere else in the file — a helper, an import, a table: the whole file, since any test there may use it.
 * A shared helper's callers in OTHER files are not followed: the night run still has them all, and so does anything over
 * MAX_TESTS, which the job says out loud instead of running for an hour.
 *
 *     node scripts/changed-specs.mjs [base]    prints one `file:line` (or `file`) a line; base is HEAD^1 unless said, which on
 *                                              a pull request's merge commit is the branch it merges into. A push has no
 *                                              merge commit, so e2e.yml names where the branch left main
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** More tests than this and the night run has them. An iPhone shard of this size takes 10 to 13 minutes (e2e.yml). */
export const MAX_TESTS = 450;

/** Is a line only a comment, or blank? A cast before code (`/** @type {any} *\/ (window).x = 1`) is code. @param {string} text */
const _quiet = text => /^\s*(?:\/\/|\/?\*|$)/.test(text.replace(/^\s*(?:\/\*.*?\*\/\s*)+/, ''));

/**
 * The lines of each file that changed for a reader of the CODE: `git diff -U0` text in, new-side line numbers out. A hunk
 * whose lines are all comments or blank is no change; one that only removes code counts at the line it left.
 * @param {string} diff @returns {Map<string, number[]>}
 */
export function changedLines(diff) {
    /** @type {Map<string, number[]>} */
    const out = new Map();
    let file = '';
    for (const hunk of diff.split(/^(?=@@ |diff --git )/m)) {
        if (hunk.startsWith('diff --git ')) { file = /^\+\+\+ b\/(.+)$/m.exec(hunk)?.[1] ?? ''; continue; }
        const at = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(hunk);
        if (!at || !file) continue;
        const body = hunk.split('\n').slice(1), start = Number(at[1]);
        const added = body.filter(l => l.startsWith('+')).map((l, i) => ({ n: start + i, text: l.slice(1) })).filter(l => !_quiet(l.text));
        const removed = body.some(l => l.startsWith('-') && !_quiet(l.slice(1)));
        const lines = added.length ? added.map(l => l.n) : removed ? [Math.max(1, start)] : [];
        if (lines.length) out.set(file, [...(out.get(file) ?? []), ...lines]);
    }
    return out;
}

/** The block of code at the file's own margin that holds line `n`: its first and last lines, and whether it is one that
 *  declares tests. @param {string[]} src @param {number} n 1-based */
function _blockAt(src, n) {
    const opens = (/** @type {string} */ l) => /^[^\s})\]/*]/.test(l);
    let from = n;
    while (from > 1 && !opens(src[from - 1])) from--;
    let to = n;
    while (to < src.length && !opens(src[to])) to++;
    return { from, to, tests: /^(?:test(?:\.describe(?:\.\w+)?)?\(|describe\(|for \()/.test(src[from - 1]) };
}

/** The line a test that starts on line `t` closes on: the next one at its own margin that starts by closing something.
 *  A test written on one line closes where it starts. @param {string[]} src @param {number} t */
export function closesAt(src, t) {
    const margin = /^\s*/.exec(src[t - 1])?.[0] ?? '';
    if (/\);\s*(?:\/\/.*)?$/.test(src[t - 1])) return t;
    for (let n = t + 1; n <= src.length; n++) if (new RegExp(`^${margin}[})\\]]`).test(src[n - 1])) return n;
    return src.length;
}

/**
 * What to run for one file: the lines of its changed tests, or null for the whole file.
 * @param {string} source @param {number[]} changed @param {number[]} testLines where the runner says its tests start
 * @returns {number[]|null}
 */
export function testsToRun(source, changed, testLines) {
    const src = source.split('\n'), run = new Set();
    for (const n of changed) {
        const block = _blockAt(src, n);
        const inside = testLines.filter(t => t >= block.from && t <= block.to);
        if (!block.tests || !inside.length) return null;
        const own = inside.filter(t => t <= n && n <= closesAt(src, t)).pop();
        for (const t of own === undefined ? inside : [own]) run.add(t);
    }
    return [...run].sort((a, b) => a - b);
}

/** A spec computer Safari always runs. It is asked for with the changed ones, so that a list this can no longer read is not taken for "nothing changed". */
const SURE = 'e2e/auth.spec.js';

/** Where each file's tests start, and how many each line writes, from the runner's own list. @param {any} json
 *  @returns {Map<string, Map<number, number>>} */
export function testsListed(json) {
    /** @type {Map<string, Map<number, number>>} */
    const at = new Map();
    const walk = (/** @type {any} */ suite) => {
        for (const s of suite.specs ?? []) {
            const file = `e2e/${s.file}`, lines = at.get(file) ?? new Map();
            at.set(file, lines.set(s.line, (lines.get(s.line) ?? 0) + 1));
        }
        for (const inner of suite.suites ?? []) walk(inner);
    };
    for (const suite of json.suites ?? []) walk(suite);
    if (!at.has(SURE)) throw new Error(`Playwright's list does not hold ${SURE}, so no changed test could be found in it either`);
    return at;
}

/** @param {string} base */
function main(base) {
    const diff = execFileSync('git', ['diff', '-U0', '--no-color', '--diff-filter=d', base, 'HEAD', '--', 'e2e/*.spec.js'], { encoding: 'utf8', maxBuffer: 1 << 28 });
    const changed = changedLines(diff);
    if (!changed.size) { console.error('No browser test changed.'); return; }
    // A changed file no computer-Safari test comes from (csp, visual, live…) is not in the list, and is not an error.
    const listed = testsListed(JSON.parse(execFileSync('npx', ['playwright', 'test', '-c', 'playwright.webkit.mjs', '--project=webkit', '--list', '--reporter=json',
        SURE, ...changed.keys()], { encoding: 'utf8', maxBuffer: 1 << 28 }))), args = [];
    let count = 0;
    for (const [file, lines] of changed) {
        const at = listed.get(file);
        if (!at) continue;   // nothing in it runs in this browser
        const run = testsToRun(readFileSync(file, 'utf8'), lines, [...at.keys()].sort((a, b) => a - b));
        for (const n of run ?? at.keys()) count += at.get(n) ?? 0;
        args.push(...(run ? run.map(n => `${file}:${n}`) : [file]));
    }
    console.error(`${count} tests changed, in ${changed.size} files.`);
    if (!args.length) return;   // and print nothing at all: the job asks whether the list is empty
    if (count > MAX_TESTS) {
        console.error(`::warning::${count} browser tests changed, more than the ${MAX_TESTS} this job runs. Computer Safari sees them in the night run (webkit-nightly.yml).`);
        return;
    }
    console.log(args.join('\n'));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv[2] ?? 'HEAD^1');
