// @lane hygiene
/**
 * pre-commit-parity.test.mjs — the enforced hook must be able to READ what it claims to check.
 * Run: node scripts/run-tests.mjs test/pre-commit-parity.test.mjs   (part of `npm run test:hygiene`)
 *
 * `githooks/pre-commit` is part of the enforced workflow (CLAUDE.md) and no other lane can see it: CI installs no hooks.
 * When it breaks, nothing in the suites says so — the wrong way loudly (every commit refused), or, worse, silently: a step
 * that skips what it cannot find passes having checked nothing. Each block below says which of those happened, and when.
 *
 * It reads the hook as text and does not run it: that needs a scratch clone and a staged tree per case. So it pins the
 * mechanisms (what each step reads, that a step which cannot run says so, that something installs the hook), not the
 * verdicts — but for the leave-file step, which leave-file-privacy.test.mjs runs.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { DOC_STAMPS } from '../scripts/doc-stamps.mjs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const ROOT = fileURLToPath(REPO_ROOT_URL);
const HOOK = join(ROOT, 'githooks/pre-commit');
const src = readFileSync(HOOK, 'utf8');

/** Strip `#` and `//` comment lines — the hook's history is written in prose and mentions the old
 *  root filenames on purpose. Only executable lines are policed. */
const code = src
    .split('\n')
    .filter(l => !/^\s*#/.test(l) && !/^\s*\/\//.test(l))
    .join('\n');

// A CLEAN MERGE RUNS NO pre-commit (25 Dec 2026): git asks `pre-merge-commit` instead, and with none a merge was
// recorded with nothing checked, the leave-file check included, which CI is too late for. A real merge, in a scratch
// repository, with a stand-in for pre-commit that says it was asked and answers as told.
test('a merge git completes by itself runs the pre-commit checks, and a refusal stops it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'merge-hook-'));
    try {
        const git = (/** @type {string[]} */ ...args) => {
            const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args],
                // Not the repository this suite may itself be run from, by a hook or a rebase.
                { cwd: dir, encoding: 'utf8', env: Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_'))) });
            return { status: r.status, out: r.stdout + r.stderr };
        };
        git('init', '-q', '-b', 'main');
        const commit = (/** @type {string} */ file) => { writeFileSync(join(dir, file), file); git('add', file); return git('commit', '-q', '-m', file); };
        commit('base'); git('checkout', '-q', '-b', 'side'); commit('side'); git('checkout', '-q', 'main'); commit('main');
        mkdirSync(join(dir, 'hooks'));
        copyFileSync(join(ROOT, 'githooks/pre-merge-commit'), join(dir, 'hooks/pre-merge-commit'));   // keeps its executable bit
        writeFileSync(join(dir, 'hooks/pre-commit'), 'echo "CHECKED"; [ ! -e refuse ]\n');
        git('config', 'core.hooksPath', 'hooks');
        const merges = () => git('log', '--merges', '--oneline').out.trim().split('\n').filter(Boolean).length;
        writeFileSync(join(dir, 'refuse'), '');
        const refused = git('merge', '--no-edit', 'side');
        assert.match(refused.out, /CHECKED/);
        assert.ok(refused.status !== 0 && merges() === 0, refused.out);
        git('merge', '--abort'); rmSync(join(dir, 'refuse'));
        assert.equal(git('merge', '--no-edit', 'side').status, 0);
        assert.equal(merges(), 1, 'CONTROL: a merge that passes is recorded');
    } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ── THE HOOK RUNS THE REPOSITORY'S OWN CODE OVER THE COMMIT, AS STAGED (18 Dec 2026) ─────────────────
//
// The hook used to carry its own copies: the stamped documents' paths and patterns (which sw-asset-check held
// too), a module-listing grep, an export-drift reader and a roster-members build, each reading the commit its
// own way. At v22.47 the documents moved into docs/ and the hook did not follow, in FOUR places at once — the
// module check refused every commit, and the stamp check went SILENT, skipping every document it could not
// find. Since 18 Dec 2026 the hook names no document and keeps no list: the generated copies (FILE_INDEX.md and
// roster-members.json among them) and the stamps are judged by scripts/generate-copies.mjs and
// scripts/doc-stamps.mjs, imported from the commit as staged. What is left to pin is that wiring.
describe('the hook judges the commit with the repository\'s own code, read from the commit', () => {
    test('the commit is written out once, from the index, and the steps read that copy', () => {
        assert.match(code, /git ls-files -z -- \. [^\n]*\n?[^\n]*\| xargs -0 -r git checkout-index --prefix="\$STAGED_TREE" --/,
            'the staged tree is no longer written from the index');
        assert.match(code, /import\(pathToFileURL\(`\$\{root\}scripts\/generate-copies\.mjs`\)\.href\)/,
            'the generated-copies step no longer imports the generator from the commit as staged');
        assert.match(code, /import\(pathToFileURL\(`\$\{root\}scripts\/doc-stamps\.mjs`\)\.href\)/,
            'the stamp step no longer imports the stamped-document table from the commit as staged');
        assert.match(code, /"\$\{STAGED_TREE\}test\/doc-size-ratchet\.test\.mjs"/, 'the size caps no longer measure the staged tree');
        // The export-drift step imported its reader from the WORKING TREE (whole-app check, 18 Dec 2026): a parser
        // changed and staged in part was judged by the unstaged version.
        assert.doesNotMatch(code, /process\.cwd\(\)/, 'a step reads the working tree');
    });

    test('it names no stamped document and keeps no list of its own', () => {
        const named = DOC_STAMPS.map(d => d.file).filter(f => code.includes(f));
        assert.deepEqual(named, [], 'the hook names a stamped document again — a second copy of scripts/doc-stamps.mjs, free to drift');
        assert.doesNotMatch(code, /^export DOC_/m, 'the DOC_* path variables are back');
        assert.doesNotMatch(code, /grep -Eq -- "\(\^\|\[\^A-Za-z0-9/, 'a hand-written module-listing grep is back: FILE_INDEX.md is a generated copy');
    });
});

// ── THE SAME LESSON, ONE STEP ALONG: THE TOOL IT CANNOT FIND (v23.63) ──────────────────────────
//
// The stamp check was fixed for documents and the ESLint step was left with exactly the defect,
// one layer down — it skipped on a missing BINARY rather than a missing file. `git rev-parse
// --show-toplevel` is the WORKTREE root when the commit is made from one, a worktree has no
// `node_modules` (gitignored, so `git worktree add` never copies it and nobody installs into a
// throwaway checkout), and the probe was a bare `./node_modules/.bin/eslint`. So from every
// `.claude/worktrees/*` tree the step printed one line and passed having linted nothing.
//
// Measured, not inferred: with the hook installed and a `no-undef` staged, a commit from a worktree
// was accepted, printing "(node_modules/.bin/eslint not found — run: npm install)". After the fix
// the same commit is refused, naming the error, with eslint resolved out of the main checkout.
//
// Nothing else can see this. CI does not install the hook; a container that never ran
// `core.hooksPath` does not run it; and the one lane that DOES exercise it — a session committing
// from a worktree, which is how this whole sweep was run — reads the skip as success.
describe('a step the hook cannot RUN is not a step that passed', () => {
    test('ESLint is resolved from the main checkout too, not only the current tree', () => {
        // `--git-common-dir` is the only thing in git that names the main checkout from inside a
        // worktree. Requiring it by name is blunt, and blunt is right here: the alternative is
        // asserting on a shell expression, and the failure this guards is somebody simplifying the
        // candidate list back to one entry because it looks redundant in an ordinary checkout.
        assert.match(code, /--git-common-dir/,
            'githooks/pre-commit resolves ESLint without consulting `git rev-parse '
            + '--git-common-dir`, so from a worktree — which never has node_modules — the lint step '
            + 'is skipped and the commit passes unlinted.');
        assert.ok(!/\[\[\s*-x\s*"\.\/node_modules\/\.bin\/eslint"\s*\]\]\s*;\s*then/.test(code),
            'the ESLint probe tests only ./node_modules/.bin/eslint. That path does not exist in a '
            + 'git worktree, and the else branch does not fail — so every worktree commit is '
            + 'unlinted with nothing to say so.');
    });

    test('and when it truly cannot be found, the hook SAYS the check did not run', () => {
        // Deliberately not a refusal: a bare clone with no install must stay committable, which is
        // the same posture `npm run test:nodeps` takes about the test suite. What is not acceptable
        // is a line that reads as advice ("run: npm install") when it is in fact a report that this
        // commit was never checked. The wording is pinned because softening it is a one-word edit
        // and the whole value of the branch is that a person reads it and believes it.
        // To the `fi` that closes the ESLint step, not to the end of the file: the node steps after
        // it say "DID NOT RUN" too, and would otherwise pass this for an ESLint branch gone quiet.
        const tail = code.slice(code.lastIndexOf('ESLINT_BIN'));
        const elseBranch = tail.slice(0, tail.search(/^fi$/m));
        assert.match(elseBranch, /DID NOT RUN/,
            'the ESLint fallback no longer states that the check DID NOT RUN. A missing tool has to '
            + 'read as an unchecked commit, not as a suggestion to install something.');
        assert.match(elseBranch, /NOT linted/,
            'the ESLint fallback no longer says the staged JS was not linted — which is the only '
            + 'fact a reader of that line needs.');
    });
});

// ── WHAT IS BEING COMMITTED, NOT WHAT IS ON DISK (whole-app check, 10 November 2026) ────────────
//
// Run in a scratch clone against staged scenarios, the hook passed: a module whose documentation
// lines were written but not staged (it grepped the documents ON DISK); a new `picker.js` with no
// entry at all (`grep -q picker.js` matched `date-picker.js`); any `.mjs`, Cloud Function or renamed
// file with an undefined name (each step kept its own `.js`-only, ACM-only filter); a worker with a
// top-level `import` on a bare clone (`node --check` parses it as a module here); an unreadable
// APP_VERSION (the stamp check exited 0); and a stale roster-members.json once the CI test's title
// was reworded (it ran that test by a title substring). Without `node` on the PATH every node step
// vanished without a word. These pin the mechanisms that close each one; the scenarios themselves
// need a clone and a staged tree each, which is why they are not run here.
describe('the hook checks the commit, and says when it could not', () => {
    test('one staged list, read once — renames and .mjs included — that every step uses', () => {
        assert.equal((code.match(/git diff --cached --name/g) || []).length, 1,
            'more than one step lists the staged files for itself — that is how lint and export drift '
            + 'came to disagree with the module check about which files a commit holds');
        assert.match(code, /git diff --cached --name-status -M --diff-filter=ACMRD -z/,
            'the staged list must keep renames (R), see deletions (D) and survive a name with a space');
        assert.match(code, /if \[\[ "\$_status" == D\* \]\]; then STAGED_DELETED\+="\$_path"\$'\\n'; continue; fi/,
            'a deleted path goes to STAGED_DELETED, never to the list every other step reads');
        assert.match(code, /case "\$_f" in \*\.js\|\*\.mjs\) ;;/,
            'the ESLint selection must take .mjs as well as .js (tests, scripts and runner configs)');
        assert.doesNotMatch(code, /grep -v '[^']*functions\//,
            'the ESLint selection filters out functions/ again — the Cloud Functions are linted by npm run lint');
    });

    test('the worker is parsed as the classic script it is', () => {
        assert.doesNotMatch(code, /node --check service-worker\.js/,
            '`node --check` parses the worker as a MODULE in this "type": "module" package');
        assert.match(code, /require\('vm'\)\.Script/);
    });

    test('a node step that cannot run says so, and none passes by matching no test', () => {
        // `(&& …)?`: a step that also asks whether the commit touches its files is a node step too, and was the
        // one that skipped in silence (whole-app check, 18 Dec 2026).
        const guarded = (code.match(/(?:if|elif) \[\[ -n "\$HAVE_NODE" \]\]( &&[^;\n]*)?; then/g) || []).length;
        const announced = (code.match(/not_checked "/g) || []).length;
        assert.ok(guarded >= 5 && announced === guarded,
            `${guarded} node steps but ${announced} announce that they did not run — a skipped step must say so`);
        assert.match(code, /not_checked\(\) \{\n\s*echo "[^"]*DID NOT RUN/);
        assert.doesNotMatch(code, /--test-name-pattern/,
            'a test selected by title passes when the title no longer matches anything');
        assert.doesNotMatch(code, /if \(!app\) process\.exit\(0\)/, 'an unreadable APP_VERSION must fail the stamp check');
        assert.doesNotMatch(code, /clientVer|fnVer/, 'the dead SDK comparison is back');
    });
});

// ── A LEAVE FILE IS REFUSED BY WHAT IT IS (15 November 2026) ───────────────────────────────────
//
// The privacy test that finds a tracked leave file runs in CI, after the push, and the repository is
// public — so the hook reads every staged file for one, by content (leave-file-privacy.test.mjs runs
// that block against staged files). What only this file can pin is how the block finds the FORMAT:
// it reads `LEAVE_FILE_FORMAT` out of al-leave-file.js as staged, by a pattern, and a declaration
// reworded so the pattern stops matching makes the hook refuse every commit (loudly, by design —
// it will not pass unchecked). This fails in CI first.
describe('the hook refuses a leave file by what it is, not by its name', () => {
    test('it reads every staged file, and the format out of al-leave-file.js as staged', () => {
        assert.match(code, /staged\('al-leave-file\.js'\)/, 'the leave-file step no longer reads the format from al-leave-file.js as staged');
        assert.match(code, /process\.env\.STAGED_FILES/, 'the leave-file step no longer reads the one staged list');
        assert.doesNotMatch(code, /'myb-annual-leave'|"myb-annual-leave"/, 'the format is written into the hook — a second copy, free to drift');
    });

    test('and al-leave-file.js still declares the format the way the hook reads it', async () => {
        const literal = /match\((\/\^export const LEAVE_FILE_FORMAT[^\n]*?\/m)\)/.exec(code)?.[1];
        assert.ok(literal, 'could not read the leave-file step’s pattern for LEAVE_FILE_FORMAT out of the hook');
        const pattern = new RegExp(literal.slice(1, -2), 'm');
        const declared = pattern.exec(readFileSync(join(ROOT, 'al-leave-file.js'), 'utf8'))?.[1];
        const { LEAVE_FILE_FORMAT } = await import('../al-leave-file.js');
        assert.equal(declared, LEAVE_FILE_FORMAT,
            'githooks/pre-commit cannot read LEAVE_FILE_FORMAT out of al-leave-file.js with its pattern, so every commit '
            + 'would be refused. Keep the declaration on one line, single-quoted, or change the pattern in the hook with it.');
    });
});

// The hook and CI check the same stamped documents, the same WAY: there is one table, scripts/doc-stamps.mjs,
// which both import (18 Dec 2026). The four tests that held two copies equal — which documents, the pattern for
// each, and the reverse — went with the second copy.

describe('and something actually installs it', () => {
    /**
     * The hook being CORRECT and the hook being RUN are different properties, and this repo had the
     * second one wrong for a whole release. Git will not run a hook out of a tracked directory
     * unless `core.hooksPath` says so; CI installs no hooks, and the remote container starts from a
     * bare clone every time. So every commit of v22.47 — including the ones that broke the hook —
     * was made straight past it.
     *
     * The session-start hook now sets it. This is the contract that stops that line being deleted
     * as tidy-up, because nothing else would notice: the hook would simply stop running, and a hook
     * that never runs looks exactly like a hook that always passes.
     */
    const startSrc = readFileSync(join(ROOT, '.claude/hooks/session-start.sh'), 'utf8');

    test('the session-start hook points git at githooks/', () => {
        assert.match(startSrc, /git config core\.hooksPath githooks/,
            '.claude/hooks/session-start.sh must set core.hooksPath — without it the pre-commit '
            + 'hook is checked in, documented, and never executed by anybody.');
    });

    test('it does so before the remote-only early exit', () => {
        // A local checkout needs the hook MORE than the container does — that is where a person
        // commits. Putting the install after the `CLAUDE_CODE_REMOTE` guard would silently make it
        // container-only, which is half of the problem it was written to fix.
        const install = startSrc.indexOf('git config core.hooksPath githooks');
        const earlyExit = startSrc.search(/if \[ "\$\{CLAUDE_CODE_REMOTE:-\}" != "true" \]/);
        assert.ok(install > -1 && earlyExit > -1, 'expected both the install and the remote guard');
        assert.ok(install < earlyExit,
            'the core.hooksPath install sits after the remote-only early exit, so a local checkout '
            + 'never gets it — the environment where somebody is actually committing.');
    });

    test('and it cannot abort the session if git refuses', () => {
        // `set -euo pipefail` is at the top of that file. An unguarded `git config` failure would
        // stop the session starting, which is a worse outcome than an uninstalled hook.
        const line = startSrc.split('\n').find(l => l.includes('git config core.hooksPath githooks'));
        assert.match(line, /if |\|\||2>\/dev\/null/,
            'the core.hooksPath install must be guarded — under `set -e` a bare failure aborts the '
            + 'whole session-start script');
    });
});
