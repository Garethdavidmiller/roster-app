// @lane hygiene
// audit-deps-script.test.mjs — scripts/audit-functions-deps.sh, RUN against canned npm reports.
//
// The script exists to tell "npm audit found a high-severity advisory" from "npm audit could not run";
// workflow-hygiene.test.mjs pins that both callers use it, with their policy. A fake `npm` that prints a
// canned report needs neither npm nor the network, so every verdict is checked here by RUNNING it (these
// replaced five regex reads of the script's text, 18 Dec 2026) — including the one that read `.metadata.vulnerabilities.critical // 0`: a report with
// `metadata` but no `metadata.vulnerabilities` printed "critical=0 high=0" and exited 0 with a
// critical advisory in its own list (whole-app check, 10 November 2026). Part of test:hygiene; skips
// where bash or jq is missing.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, realpathSync, rmSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const SCRIPT = fileURLToPath(new URL('./scripts/audit-functions-deps.sh', REPO_ROOT_URL));
const runs = (/** @type {string} */ cmd) => spawnSync(cmd, ['--version'], { encoding: 'utf8' }).status === 0;
const skip = runs('bash') && runs('jq') ? false : 'bash or jq is not installed here — the audit script was not run';

const COUNTS = (/** @type {number} */ critical, /** @type {number} */ high) =>
    ({ info: 0, low: 0, moderate: 0, high, critical, total: critical + high });

/**
 * Run the script with `npm` replaced by one that prints `report`; `policy` is AUDIT_UNKNOWN_IS_FAILURE.
 * The fake npm WRITES DOWN what it was asked and where it stood (test audit, 22 Dec 2026): it used to print its report
 * whatever the question, so the script could audit the wrong folder, or leave the production dependencies out, with
 * every verdict here unchanged.
 * @param {any} t @param {unknown} report @param {string | null} policy @param {{ brokenJq?: boolean, brokenNpm?: boolean }} [opts]
 */
function audit(t, report, policy, { brokenJq = false, brokenNpm = false } = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'audit-deps-script-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    writeFileSync(join(dir, 'report.json'), typeof report === 'string' ? report : JSON.stringify(report));
    writeFileSync(join(dir, 'npm'), `#!/usr/bin/env bash\nif [ "$1" = "--version" ]; then ${brokenNpm ? 'exit 127' : 'echo 10.9.0; exit 0'}; fi\n`
        + `printf '%s\\n' "$*" >> '${join(dir, 'asked')}'\npwd -P >> '${join(dir, 'where')}'\ncat '${join(dir, 'report.json')}'\n`);
    chmodSync(join(dir, 'npm'), 0o755);
    // A jq that is on the PATH and does not run — the case `command -v` would have passed.
    if (brokenJq) { writeFileSync(join(dir, 'jq'), '#!/usr/bin/env bash\nexit 127\n'); chmodSync(join(dir, 'jq'), 0o755); }
    const env = { ...process.env, PATH: `${dir}${delimiter}${process.env.PATH}` };
    if (policy === null) delete env.AUDIT_UNKNOWN_IS_FAILURE; else env.AUDIT_UNKNOWN_IS_FAILURE = policy;
    const r = spawnSync('bash', [SCRIPT], { encoding: 'utf8', env });
    const noted = (/** @type {string} */ f) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8') : null);
    return { status: r.status, out: r.stdout + r.stderr, asked: noted('asked'), where: noted('where') };
}

test('it asks npm ONE question — the production dependencies, as JSON — standing in functions/', { skip }, (t) => {
    const clean = { vulnerabilities: {}, metadata: { vulnerabilities: COUNTS(0, 0), dependencies: { prod: 10 } } };
    const r = audit(t, clean, '1');
    assert.equal(r.status, 0, r.out);
    assert.equal(r.asked, 'audit --omit=dev --json\n', 'the dev dependencies are not what the Functions run on, and prod must not be left out');
    assert.equal(r.where, `${realpathSync(fileURLToPath(new URL('./functions', REPO_ROOT_URL)))}\n`, 'the root package is the app\'s, not the Functions\'');
    assert.match(r.out, /^audit ran — critical=0 high=0$/m);
});

test('a clean report passes under both policies', { skip }, (t) => {
    const clean = { vulnerabilities: {}, metadata: { vulnerabilities: COUNTS(0, 0), dependencies: { prod: 10 } } };
    for (const policy of ['0', '1']) assert.equal(audit(t, clean, policy).status, 0);
});

test('a real high or critical advisory fails under both policies', { skip }, (t) => {
    for (const [critical, high] of [[1, 0], [0, 2]]) {
        const found = { vulnerabilities: { x: { severity: critical ? 'critical' : 'high' } },
            metadata: { vulnerabilities: COUNTS(critical, high), dependencies: { prod: 10 } } };
        for (const policy of ['0', '1']) assert.equal(audit(t, found, policy).status, 1, `${critical}/${high} under ${policy}`);
    }
});

test('an audit that could not run warns for the deploy and fails the weekly run, saying it did NOT run', { skip }, (t) => {
    const outage = { message: 'request to https://registry.npmjs.org failed', error: { summary: 'audit endpoint returned 503' } };
    const deploy = audit(t, outage, '0');
    assert.equal(deploy.status, 0);
    assert.match(deploy.out, /::warning title=Dependency audit did NOT run/);
    const weekly = audit(t, outage, '1');
    assert.equal(weekly.status, 1);
    assert.match(weekly.out, /::error title=Dependency audit did NOT run/);
    // …and it says WHY, in npm's own words where npm gave any (test audit, 22 Dec 2026): the reason was read by a line
    // that could be emptied with this file passing, leaving "did NOT run:: — the production dependencies…".
    for (const r of [deploy, weekly]) assert.match(r.out, /did NOT run::request to https:\/\/registry\.npmjs\.org failed — the production dependencies were NOT checked\./);
    const summaryOnly = audit(t, { error: { summary: 'audit endpoint returned 503' } }, '1');
    assert.match(summaryOnly.out, /did NOT run::audit endpoint returned 503 — the production/);
    assert.match(audit(t, '', '1').out, /did NOT run::npm audit produced no usable report — the production/, 'and its own words where npm gave none');
});

test('an empty or non-JSON answer is an audit that did not run, never a clean one', { skip }, (t) => {
    for (const report of ['', 'npm ERR! network request failed\n', '<html>503</html>']) {
        assert.equal(audit(t, report, '0').status, 0, `deploy, ${JSON.stringify(report)}`);
        const weekly = audit(t, report, '1');
        assert.equal(weekly.status, 1, `weekly, ${JSON.stringify(report)}`);
        assert.match(weekly.out, /did NOT run/);
    }
});

test('a missing or broken tool blames the runner, and stops (exit 2), under both policies', { skip }, (t) => {
    // Neither policy softens it: the unknown policy is about npm being unreachable, not our own toolchain. A broken
    // jq used to land in the unknown branch, so the deploy warned and proceeded for ever, blaming npm.
    const clean = { vulnerabilities: {}, metadata: { vulnerabilities: COUNTS(0, 0) } };
    for (const policy of ['0', '1']) {
        const r = audit(t, clean, policy, { brokenJq: true });
        assert.equal(r.status, 2, `policy ${policy}: ${r.out}`);
        assert.match(r.out, /jq is missing or not working/);
        assert.equal(r.asked, null, 'npm was asked for a report nothing could read');
        // The same for npm itself: unproved, a broken npm printed nothing and read as an outage — a warning, and a deploy.
        const noNpm = audit(t, clean, policy, { brokenNpm: true });
        assert.equal(noNpm.status, 2, `policy ${policy}: ${noNpm.out}`);
        assert.match(noNpm.out, /npm is missing or not working/);
    }
});

test('a report whose counts cannot be read is a FAILURE — never zero', { skip }, (t) => {
    const shapes = {
        'counts that are not integers': { metadata: { vulnerabilities: { critical: { count: 3 }, high: 0 } } },
        'metadata with no vulnerabilities block, a critical in the list': {
            vulnerabilities: { x: { severity: 'critical' } }, metadata: { dependencies: { prod: 10 } } },
    };
    for (const [what, report] of Object.entries(shapes)) {
        for (const policy of ['0', '1']) {
            const r = audit(t, report, policy);
            assert.equal(r.status, 1, `${what} (policy ${policy}) exited ${r.status}: ${r.out}`);
            assert.match(r.out, /report not understood/, what);
        }
    }
});

test('a caller that sets no policy is refused rather than given one', { skip }, (t) => {
    assert.equal(audit(t, { metadata: { vulnerabilities: COUNTS(0, 0) } }, null).status, 2);
});
