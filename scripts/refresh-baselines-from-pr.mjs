#!/usr/bin/env node
// @ts-check
/**
 * refresh-baselines-from-pr.mjs — refresh the visual baselines a pull request's CI flagged, in one command:
 *
 *   npm run test:visual:from-pr -- <PR number> [--commit]
 *
 * ── WHAT IT REPLACES ───────────────────────────────────────────────────────────────────────────
 *
 * The routine every release with a visual change went through by hand: find the PR's completed Tests run,
 * download its `visual-diffs` (Chromium) and `visual-diffs-webkit` (WebKit) artifacts, check each one's
 * digest, unzip each into its own folder, run `scripts/refresh-visual-baselines.mjs` on the Chromium set,
 * commit, then the WebKit set, commit. Two commits because that script refuses to run over uncommitted
 * baselines (it reports what IT changed, and cannot over somebody else's edits).
 *
 * ── WHAT IT KEEPS ──────────────────────────────────────────────────────────────────────────────
 *
 *   · Only the baselines whose comparison FAILED are rewritten (refresh-visual-baselines.mjs does the
 *     copying; this only fetches and checks).
 *   · A new baseline is a claim that the new pixels are right, and only a person can make it. Without
 *     `--commit` this stops after the first set that changed, names every file and the diff images to look
 *     at, and commits nothing. `--commit` is for after you have looked.
 *   · The artifacts are UNTRUSTED downloads: each zip's SHA-256 must equal the digest GitHub recorded for it,
 *     and each is unzipped into a new, empty folder outside the repository.
 *   · The run must be for the commit checked out here (HEAD) — or for one HEAD adds only baseline commits to,
 *     as the second run after a set committed by hand — or the baselines would belong to other pixels.
 *
 * Needs the `gh` CLI, signed in. Uses REST only (`gh api`).
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const REPO = 'Garethdavidmiller/roster-app';
const SETS = [
    { artifact: 'visual-diffs', label: 'Chromium', job: 'visual' },
    { artifact: 'visual-diffs-webkit', label: 'WebKit', job: 'visual-webkit' },
];

/** The baselines changed so far, for what a refusal may say. */
let changedAny = false;

/** @param {string} msg */
function refuse(msg) {
    console.error(`\n✗ ${msg}\n  ${changedAny ? 'The set committed above stands; nothing after it was written.' : 'Nothing was written.'}\n`);
    process.exit(1);
}

/** `gh api` as JSON. @param {string} path */
const api = (path) => JSON.parse(execFileSync('gh', ['api', path], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }));

/** Baselines that differ from HEAD, repo-relative. */
const dirty = () => execFileSync('git', ['status', '--porcelain', '--', 'e2e/visual-baselines/'], { encoding: 'utf8' })
    .split('\n').map(l => l.slice(3).trim()).filter(Boolean);

/** Every file under `dir`. @param {string} dir @returns {string[]} */
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]);

const args = process.argv.slice(2);
const pr = args.find(a => /^\d+$/.test(a));
const commit = args.includes('--commit');
if (!pr) refuse('Name the pull request: npm run test:visual:from-pr -- <PR number> [--commit]');
if (dirty().length) refuse('e2e/visual-baselines/ already has uncommitted changes. Commit or discard them first.');

const head = api(`repos/${REPO}/pulls/${pr}`).head.sha;
const local = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
// HEAD may be the PR's commit plus the baseline commits an earlier run of this asked you to make ("commit them,
// then run this again"): anything else since it would be other pixels (whole-app check, 18 Dec 2026 — the second
// run was refused, so the documented two-step path could not work).
const onlyBaselinesSince = (/** @type {string} */ base) => spawnSync('git', ['merge-base', '--is-ancestor', base, 'HEAD']).status === 0
    && execFileSync('git', ['diff', '--name-only', base, 'HEAD', '--', '.', ':!e2e/visual-baselines'], { encoding: 'utf8' }).trim() === '';
if (head !== local && !onlyBaselinesSince(head)) {
    refuse(`PR #${pr} is at ${head.slice(0, 8)}, but this checkout is at ${local.slice(0, 8)}, with more than baselines between them. `
        + 'Check out the PR\'s commit first.');
}

// The PULL REQUEST'S own run. The push's stands aside for it, and so completes having drawn nothing (e2e.yml → "One run
// per change").
const runs = api(`repos/${REPO}/actions/runs?head_sha=${head}&per_page=50`).workflow_runs
    .filter((/** @type {any} */ r) => r.name === 'Tests' && r.event === 'pull_request' && r.status === 'completed' && r.conclusion !== 'cancelled');
if (!runs.length) refuse(`No completed Tests run for ${head.slice(0, 8)} yet. Wait for CI to finish.`);
const run = runs[0];
const artifacts = api(`repos/${REPO}/actions/runs/${run.id}/artifacts?per_page=100`).artifacts;

// The jobs never fail the run (`continue-on-error`), so one that stopped before it compared — cancelled in the browser's
// install, 7 Oct 2026 — leaves a completed run and no artifact, which read as "nothing drifted".
const jobs = api(`repos/${REPO}/actions/runs/${run.id}/jobs?per_page=100`).jobs;
const compared = (/** @type {string} */ name) => jobs.find((/** @type {any} */ j) => j.name === name)?.steps
    ?.some((/** @type {any} */ s) => /^Compare against the committed/.test(s.name) && s.conclusion === 'success');

let notCompared = false;
for (const set of SETS) {
    if (!compared(set.job)) {
        console.error(`· ${set.label}: its job stopped before the comparison, so this run says nothing about it. Re-run that job.`);
        notCompared = true;
        continue;
    }
    const a = artifacts.find((/** @type {any} */ x) => x.name === set.artifact);
    if (!a) { console.log(`· ${set.label}: no ${set.artifact} artifact — nothing drifted.`); continue; }
    const dir = mkdtempSync(join(tmpdir(), `baselines-${set.artifact}-`));
    const zip = join(dir, 'artifact.zip');
    writeFileSync(zip, execFileSync('gh', ['api', `repos/${REPO}/actions/artifacts/${a.id}/zip`], { maxBuffer: 1 << 30 }));
    const digest = `sha256:${createHash('sha256').update(readFileSync(zip)).digest('hex')}`;
    if (!a.digest) refuse(`${set.artifact} has no recorded digest, so the download cannot be checked.`);
    if (digest !== a.digest) refuse(`${set.artifact}'s download does not match its recorded digest (${a.digest}).`);
    const out = join(dir, 'out');
    if (spawnSync('unzip', ['-q', zip, '-d', out], { stdio: 'inherit' }).status !== 0) refuse(`Could not unzip ${set.artifact}.`);
    console.log(`\n· ${set.label}: ${set.artifact} (digest checked), unzipped into ${out}`);
    // An artifact with no failed screenshot in it means nothing drifted.
    if (!walk(out).some(f => f.endsWith('-actual.png'))) { console.log(`· ${set.label}: no screenshot failed on this run.`); continue; }
    const r = spawnSync(process.execPath, ['scripts/refresh-visual-baselines.mjs', out], { stdio: 'inherit' });
    if (r.status !== 0) refuse(`refresh-visual-baselines.mjs stopped on the ${set.label} set.`);
    const changed = dirty();
    if (!changed.length) { console.log(`· ${set.label}: no baseline changed.`); continue; }
    changedAny = true;
    const diffs = walk(out).filter(f => f.endsWith('-diff.png'));
    if (!commit) {
        console.log(`\nLook before you commit. The ${set.label} baselines changed:`);
        changed.forEach(f => console.log(`    ${f}`));
        console.log('  and their diff images are:');
        diffs.forEach(f => console.log(`    ${f}`));
        console.log('\nWhen they are right, either commit them and run this again for the next set, or put them back'
            + '\n(git checkout -- e2e/visual-baselines/) and run it again with --commit, which commits both sets.\n');
        process.exit(0);
    }
    execFileSync('git', ['add', '--', ...changed], { stdio: 'inherit' });
    const names = changed.map(f => f.split('/').pop()).join(', ');
    // These paths and no others: anything else already staged is somebody's half-finished work, and stays staged.
    execFileSync('git', ['commit', '-q', '-m', `Visual baselines (${set.label}): CI's render of ${names}`, '--', ...changed], { stdio: 'inherit' });
    console.log(`· ${set.label}: committed ${changed.length} baseline(s).`);
}
if (notCompared) process.exitCode = 1;
else if (!changedAny) console.log('\nNothing to refresh: no baseline failed on this run.');
