// @lane hygiene
// refresh-from-pr-script.test.mjs — scripts/refresh-baselines-from-pr.mjs, RUN in a scratch repository with a stand-in
// for GitHub (`gh`) and for `unzip`. It commits to a branch, and nothing ran it: a file somebody had staged beside it went
// into the baseline commit, and the way it offered of carrying on after a look was one it then refused.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const skip = spawnSync('git', ['--version']).status === 0 ? false : 'git is not installed here — the script was not run';
const SETS = { 'visual-diffs': 'visual', 'visual-diffs-webkit': 'mobile-safari' };

/**
 * A scratch repository with one committed baseline a lane, and a pull request whose run drew both again.
 * @param {any} t @param {{ digest?: string, jobs?: any[] }} [o] `digest`: what GitHub recorded, when it is not the truth
 */
function scratch(t, { digest, jobs } = {}) {
    const top = mkdtempSync(join(tmpdir(), 'refresh-from-pr-'));
    t.after(() => rmSync(top, { recursive: true, force: true }));
    const dir = join(top, 'repo'), bin = join(top, 'bin');
    const put = (/** @type {string} */ p, /** @type {string} */ body, mode = 0o644) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, body, { mode }); };
    const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_'))), PATH: bin + delimiter + process.env.PATH,
        TMPDIR: top, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid',
        GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'commit.gpgsign', GIT_CONFIG_VALUE_0: 'false' };
    const git = (/** @type {string[]} */ ...a) => { const r = spawnSync('git', a, { cwd: dir, encoding: 'utf8', env }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
    for (const s of ['refresh-baselines-from-pr.mjs', 'refresh-visual-baselines.mjs']) { mkdirSync(join(dir, 'scripts'), { recursive: true }); copyFileSync(join(ROOT, 'scripts', s), join(dir, 'scripts', s)); }
    put(join(dir, 'e2e/visual-baselines/calendar.png'), 'old');
    put(join(dir, 'e2e/visual-baselines/webkit/calendar.png'), 'old');
    put(join(dir, 'notes.md'), 'old');
    git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'base');

    /** @type {Record<string, any>} */ const api = {};
    const sha = git('rev-parse', 'HEAD');
    api['pulls/7'] = { head: { sha } };
    const run = (/** @type {number} */ id, /** @type {string} */ event) => ({ id, name: 'Tests', event, status: 'completed', conclusion: 'success' });
    api[`actions/runs?head_sha=${sha}&per_page=50`] = { workflow_runs: [run(1, 'push'), run(2, 'pull_request')] };
    api['actions/runs/2/jobs?per_page=100'] = { jobs: jobs ?? ['visual', 'visual-webkit'].map(name => ({ name, steps: [{ name: 'Compare against the committed visual baselines', conclusion: 'success' }] })) };
    api['actions/runs/2/artifacts?per_page=100'] = { artifacts: Object.entries(SETS).map(([name, project], i) => {
        const at = join(top, name);
        for (const kind of ['actual', 'expected', 'diff']) put(join(at, `test-results/visual-calendar-${project}/calendar-${kind}.png`), `${name} ${kind}`);
        api[`actions/artifacts/${i}/zip`] = at;   // the "zip" is the folder's path, which the stand-in unzip copies
        return { id: i, name, digest: digest ?? `sha256:${createHash('sha256').update(at).digest('hex')}` };
    }) };
    put(join(top, 'api.json'), JSON.stringify(api));
    put(join(bin, 'gh'), `#!/usr/bin/env node\nconst a = JSON.parse(require('fs').readFileSync(${JSON.stringify(join(top, 'api.json'))}, 'utf8'))[process.argv[3].split('/').slice(3).join('/')];\n`
        + "if (a === undefined) { console.error('unexpected: ' + process.argv[3]); process.exit(1); }\nprocess.stdout.write(typeof a === 'string' ? a : JSON.stringify(a));\n", 0o755);
    put(join(bin, 'unzip'), '#!/usr/bin/env bash\ncp -r "$(cat "$2")" "$4"\n', 0o755);
    const refresh = (/** @type {string[]} */ ...args) => { const r = spawnSync(process.execPath, ['scripts/refresh-baselines-from-pr.mjs', ...args], { cwd: dir, encoding: 'utf8', env }); return { status: r.status, out: r.stdout + r.stderr }; };
    return { dir, git, put, refresh, at: (/** @type {string} */ f) => git('show', `HEAD:${f}`) };
}

test('--commit records each lane\'s baselines on their own, and nothing else that was staged', { skip }, (t) => {
    const s = scratch(t);
    s.put(join(s.dir, 'notes.md'), 'half-finished');
    s.git('add', 'notes.md');
    const r = s.refresh('7', '--commit');
    assert.equal(r.status, 0, r.out);
    assert.deepEqual(s.git('log', '--format=%s', '--name-only').split('\n').filter(Boolean).slice(0, 4), [
        'Visual baselines (WebKit): CI\'s render of calendar.png', 'e2e/visual-baselines/webkit/calendar.png',
        'Visual baselines (Chromium): CI\'s render of calendar.png', 'e2e/visual-baselines/calendar.png']);
    assert.equal(s.at('e2e/visual-baselines/calendar.png'), 'visual-diffs actual');
    assert.equal(s.at('e2e/visual-baselines/webkit/calendar.png'), 'visual-diffs-webkit actual');
    assert.equal(s.git('diff', '--cached', '--name-only'), 'notes.md', 'still staged, as it was');
});

test('without --commit it stops to be looked at, and both ways it offers of carrying on work', { skip }, (t) => {
    const s = scratch(t);
    const first = s.refresh('7');
    assert.equal(first.status, 0, first.out);
    assert.match(first.out, /calendar-diff\.png/);
    assert.equal(s.git('log', '--format=%s'), 'base', 'nothing is committed');
    // One: discard them, with the command it prints, and let it commit.
    const undo = /git checkout -- [\w/-]+/.exec(first.out)?.[0];
    assert.ok(undo, first.out);
    s.git(...undo.split(' ').slice(1));
    assert.equal(s.refresh('7', '--commit').status, 0);
    // Two: commit them by hand, then run it again. HEAD then holds one baseline commit more than the pull request.
    s.git('reset', '-q', '--hard', 'HEAD~2');
    s.refresh('7');
    s.git('commit', '-qam', 'by hand');
    const second = s.refresh('7');
    assert.equal(second.status, 0, second.out);
    assert.match(second.out, /The WebKit baselines changed/);
});

test('a download that is not what GitHub recorded, and a lane that never compared, are both said', { skip }, (t) => {
    const bad = scratch(t, { digest: `sha256:${'0'.repeat(64)}` });
    const r = bad.refresh('7', '--commit');
    assert.equal(r.status, 1);
    assert.match(r.out, /does not match its recorded digest/);
    assert.equal(bad.git('status', '--porcelain'), '', 'nothing written');

    const stopped = scratch(t, { jobs: [{ name: 'visual', steps: [] }, { name: 'visual-webkit', steps: [] }] }).refresh('7', '--commit');
    assert.equal(stopped.status, 1, 'never "nothing to refresh"');
    assert.match(stopped.out, /Chromium: its job stopped before the comparison/);
});
