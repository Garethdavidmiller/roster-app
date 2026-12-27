// @lane hygiene
// pre-commit-run.test.mjs — githooks/pre-commit, RUN by real commits in a scratch repository holding this tree.
//
// pre-commit-parity.test.mjs reads the hook as text and pins how each step finds what it checks; nothing committed
// through it. A step that finds its file and then judges it wrongly, or whose refusal does not stop the commit, passed
// both that suite and CI, which installs no hooks. Each case below is one commit: a clean one goes in, and one with a
// single thing wrong is refused, in the step's own words. A stand-in ESLint is used, so this needs nothing installed.

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { repoFiles } from '../scripts/repo-files.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
// Not the repository this suite may itself be run from, by a hook or a rebase.
const ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
const skip = spawnSync('git', ['--version']).status === 0 ? false : 'git is not installed here — the hook was not run';

let dir = '';
const git = (/** @type {string[]} */ ...args) => {
    const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args],
        { cwd: dir, encoding: 'utf8', env: ENV });
    return { status: r.status, out: r.stdout + r.stderr };
};
const text = (/** @type {string} */ f) => readFileSync(join(dir, f), 'utf8');
const change = (/** @type {string} */ f, /** @type {string|RegExp} */ from, /** @type {string} */ to) => {
    const was = text(f), now = was.replace(from, () => to);
    assert.notEqual(now, was, `premise: ${f} holds ${from}`);
    writeFileSync(join(dir, f), now);
};

describe('the pre-commit hook, committing', { skip }, () => {
    before(() => {
        dir = mkdtempSync(join(tmpdir(), 'pre-commit-run-'));
        // The pictures, PDFs and fonts are what the hook leaves out too, and half the weight.
        for (const f of repoFiles(ROOT, { untracked: true }).filter(p => !/\.(?:png|jpg|pdf|woff2|pptx|xlsx)$/.test(p))) {
            mkdirSync(dirname(join(dir, f)), { recursive: true });
            copyFileSync(join(ROOT, f), join(dir, f));   // keeps the hook's executable bit
        }
        // ESLint, as far as the hook can tell: it fails on a file, or on what it is piped, that holds LINT-ME.
        mkdirSync(join(dir, 'node_modules/.bin'), { recursive: true });
        writeFileSync(join(dir, 'node_modules/.bin/eslint'), '#!/usr/bin/env bash\nlast="${@: -1}"\n'
            + 'if [[ " $* " == *" --stdin "* ]]; then ! grep -q LINT-ME; else ! grep -q LINT-ME "$last"; fi\n', { mode: 0o755 });
        git('init', '-q');
        git('add', '-A');
        git('commit', '-q', '--no-verify', '-m', 'the tree');
        git('config', 'core.hooksPath', 'githooks');
    });
    after(() => rmSync(dir, { recursive: true, force: true }));

    /** Stages everything, commits, and puts the tree back. @param {() => void} [unstaged] a change made after staging */
    const commit = (unstaged) => {
        const was = git('rev-parse', 'HEAD').out;
        git('add', '-A');
        unstaged?.();
        const r = git('commit', '-q', '-m', 'a change');
        const recorded = git('rev-parse', 'HEAD').out !== was;
        git('reset', '-q', '--hard', was.trim());
        git('clean', '-qfd');
        assert.equal(recorded, r.status === 0, 'the exit code and the commit agree');
        return { recorded, out: r.out };
    };

    test('a commit with nothing wrong is recorded, and the commit is what is read, not the working copy', () => {
        appendFileSync(join(dir, 'ls.js'), '\n// a comment\n');
        const r = commit(() => appendFileSync(join(dir, 'ls.js'), '// LINT-ME\n'));
        assert.ok(r.recorded, r.out);
        assert.doesNotMatch(r.out, /DID NOT RUN/);
    });

    test('a leave file is refused, whatever it is called', () => {
        writeFileSync(join(dir, 'holiday notes.txt'), JSON.stringify({ format: /LEAVE_FILE_FORMAT = '([^']+)'/.exec(text('al-leave-file.js'))?.[1] }));
        const r = commit();
        assert.ok(!r.recorded);
        assert.match(r.out, /holiday notes\.txt is a leave file/);
    });

    test('a source whose generated copy was not staged is refused, and the copy named', () => {
        appendFileSync(join(dir, 'ls.js'), '\nexport const lsNew = 1;\n');
        const r = commit();
        assert.ok(!r.recorded);
        assert.match(r.out, /docs\/FILE_INDEX\.md/);
        assert.match(r.out, /npm run generate:copies/);
    });

    test('a lint error is refused: in a file staged whole, and in one with later edits of its own', () => {
        appendFileSync(join(dir, 'ls.js'), '\n// LINT-ME\n');
        const whole = commit();
        appendFileSync(join(dir, 'ls.js'), '\n// LINT-ME\n');
        const half = commit(() => change('ls.js', '// LINT-ME', '//'));
        for (const r of [whole, half]) {
            assert.ok(!r.recorded);
            assert.match(r.out, /ESLint: fix the above/);
        }
    });

    test('a worker that is not a classic script is refused', () => {
        appendFileSync(join(dir, 'service-worker.js'), '\nawait Promise.resolve();\n');
        const r = commit();
        assert.ok(!r.recorded);
        assert.match(r.out, /does not parse as a classic script/);
    });

    test('a version past the documents\' 0.10 checkpoint is refused, and each document behind it named', () => {
        for (const f of ['roster-data.js', 'service-worker.js']) change(f, /const APP_VERSION = '\d+\.\d+'/, "const APP_VERSION = '98.11'");
        const r = commit();
        assert.ok(!r.recorded);
        assert.match(r.out, /reached the v98\.10 0\.10 milestone/);
        assert.match(r.out, /docs\/ROADMAP\.md/);
    });

    test('a document over its cap is refused, with the cap', () => {
        appendFileSync(join(dir, 'docs/ROADMAP.md'), 'x'.repeat(200_000));
        const r = commit();
        assert.ok(!r.recorded);
        assert.match(r.out, /over its cap \(as staged\)/);
        assert.match(r.out, /docs\/ROADMAP\.md: [\d,]+ characters against a cap/);
    });
});
