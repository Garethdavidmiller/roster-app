#!/usr/bin/env node
// @ts-check
/**
 * run-tests.mjs — `node --test`, with the ONE failure mode it does not report (v22.19).
 *
 * A `describe` block whose body THROWS while being built — a typo'd helper, a wrong import name,
 * a ReferenceError — is reported in TAP as `not ok N - <suite name>` and then contributes NOTHING
 * to the counts. Node's own summary reads `# pass N  # fail 0`, and **the process exits 0**,
 * because no TEST failed: none was ever defined. So `npm test`, `npm run check` and CI's unit job
 * all go green while a whole block of assertions is missing.
 *
 * It happened on 1 Sep 2026: a new block used `test(` in a file that imports `it`, so its assertions never ran
 * and the suite reported success. `doc-parity.test.mjs` guards the other half, a file no script runs.
 *
 * Usage: node [node flags] scripts/run-tests.mjs <test files…>  (flags are forwarded)
 *        node [node flags] scripts/run-tests.mjs --lane <lane>  (the files whose `// @lane` names it —
 *        scripts/test-lanes.mjs; how every npm test script names what it runs)
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { filesInLane } from './test-lanes.mjs';

/** The arguments, with each `--lane <lane>` replaced by that lane's files. */
function expandLanes(/** @type {string[]} */ raw) {
    const out = [];
    for (let i = 0; i < raw.length; i++) {
        if (raw[i] !== '--lane') { out.push(raw[i]); continue; }
        const lane = raw[++i];
        try { out.push(...filesInLane(fileURLToPath(new URL('..', import.meta.url)), lane ?? '')); }
        catch (e) { process.stderr.write(`✖ ${/** @type {Error} */ (e).message}\n`); process.exit(1); }
    }
    return out;
}

const args = expandLanes(process.argv.slice(2));
// `process.execArgv` carries the flags the OUTER node was given — `--experimental-vm-modules`,
// `--experimental-test-module-mocks`. Forwarding them is not optional: without it the child runs
// without module mocking, and every suite that mocks an import fails to build… which is exactly the
// failure this wrapper exists to report, so it would be loud rather than silent, but wrong.
// `--test-reporter=tap` is not optional either (v25.30): from Node 23 a PIPED stdout gets the `spec`
// reporter by default, which prints no `not ok` lines, so on Node 24 the check below would read
// nothing and say nothing. Node 22 already chose TAP here; stating it keeps both the same.
// NODE_TEST_CONTEXT is dropped: a `node --test` that inherits it (this wrapper started from inside a test, or by a
// tool a test runs) reports to that parent in a private format, prints no TAP, and EXITS 0 with a test failing.
const { NODE_TEST_CONTEXT: _, ...env } = process.env;
const child = spawn(process.execPath, [...process.execArgv, '--test', '--test-reporter=tap', ...args],
    { stdio: ['inherit', 'pipe', 'inherit'], env });

let out = '';
child.stdout.on('data', (b) => { out += b; process.stdout.write(b); });

child.on('close', (code) => {
    // A top-level `not ok` with no indentation is a FILE or SUITE that did not build. Node's own
    // counts and exit code both miss it; the TAP line is the only evidence.
    // The one exception is a failing `{ todo }` test, which Node passes BY DESIGN and prints as
    // `not ok N - name # TODO`. Its directive is an unescaped `#` after a space; a `#` inside a
    // NAME is written `\#`, so a suite called "… # TODO" that fails to build is still caught.
    const broken = out.split('\n').filter(l => /^not ok \d+ - /.test(l) && !/\s# TODO\b/.test(l));
    if (broken.length && code === 0) {
        process.stderr.write(
            '\n✖ A suite reported `not ok` but the run exited 0 — it FAILED TO BUILD, so its tests\n'
            + '  were never defined and never counted. Almost always a name that does not exist in\n'
            + '  that file (`test` vs `it`, a helper, an import). Look above for the error.\n\n'
            + broken.map(l => '    ' + l).join('\n') + '\n');
        process.exit(1);
    }
    process.exit(code ?? 1);
});
