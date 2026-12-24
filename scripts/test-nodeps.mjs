#!/usr/bin/env node
// @ts-check
/**
 * scripts/test-nodeps.mjs — every suite that runs from a bare checkout, with NOTHING installed.
 * Run: npm run test:nodeps   (or, with no npm at all: node scripts/test-nodeps.mjs)
 *
 * WHY THIS EXISTS. Somebody reviewing this repository from a GitHub ZIP, who cannot tell which suites
 * run there, reasonably reports all of it as unverified. Nearly all of them do run, on nothing but a
 * Node binary, and this says which, with its own count, on every run (README.md points here).
 *
 * WHAT NEEDS INSTALLING, AND ONLY THIS:
 *   · the Cloud Functions handler suites — `functions/node_modules`, because they `require()` the
 *     real Admin SDK, and the roster-geometry suite drives the real PDF parser;
 *   · the two rules suites — the Firebase emulator binary plus @firebase/rules-unit-testing;
 *   · lint, typecheck, and every Playwright suite — root `node_modules`.
 *
 * THE EXCLUSION LIST IS DERIVED, NEVER WRITTEN DOWN. It is the `functions` and `rules` lanes, which
 * each suite names in its own `// @lane` line (scripts/test-lanes.mjs), so a suite added to either is
 * excluded here automatically and a new zero-dependency suite is picked up with no edit at all.
 */
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

import { fileURLToPath } from 'node:url';
import { filesInLane, testFiles } from './test-lanes.mjs';

/** The suites of a lane — those in the functions and rules lanes are the ones with dependencies. */
const namedIn = (/** @type {string} */ lane) => filesInLane(fileURLToPath(new URL('..', import.meta.url)), lane);

/**
 * A SUITE DECLARES ITS OWN DEPENDENCY CONTRACT. Being in the functions lane is too coarse an answer: one suite
 * is there for convenience and needs nothing, another because ONE block drives the real PDF parser and skips
 * itself on a bare checkout. So such a suite carries this marker, beside the `skip:` that makes it true.
 */
const NODEPS_MARKER = '@nodeps-safe';
const selfSkips = (/** @type {string} */ f) => {
    try { return readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').includes(NODEPS_MARKER); }
    catch { return false; }
};
const NEEDS_DEPS = new Set(
    [...namedIn('functions'), ...namedIn('rules')].filter(f => !selfSkips(f)));

const all = testFiles(fileURLToPath(new URL('../', import.meta.url)));
const runnable = all.filter(f => !NEEDS_DEPS.has(f));

if (!runnable.length) {
    console.error('test-nodeps: no test files found — run this from the repository root.');
    process.exit(1);
}
console.log(`test-nodeps: ${runnable.length} of ${all.length} suites need nothing installed.`);
console.log(`             skipping ${[...NEEDS_DEPS].sort().join(', ')}\n`);

// BOTH experimental flags, and neither needs anything installed: several suites mock a module, and without
// `--experimental-vm-modules` module-parse.test.mjs skips itself. Harmless to every other suite.
const res = spawnSync(process.execPath,
    ['--experimental-test-module-mocks', '--experimental-vm-modules', 'scripts/run-tests.mjs', ...runnable],
    { stdio: 'inherit', cwd: new URL('..', import.meta.url) });
process.exit(res.status ?? 1);
