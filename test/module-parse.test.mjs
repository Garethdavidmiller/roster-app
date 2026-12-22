// @lane parse
// Verifies every root JS file parses under the goal its browser uses: an ES module for the app's modules,
// a classic SCRIPT for the page scripts loaded by a plain <script src> and for the service worker.
//
// Added at v12.50 after a leftover fragment of deleted code in settings-app.js
// (orphaned by the v12.28 sw-register.js extraction) shipped a fatal module
// SyntaxError — the entire Settings page ran no JS for ~20 releases and nothing
// caught it: `node --check` parses .js as CommonJS and missed it, and no test
// imported the page coordinators. This test parses each file exactly the way
// browsers do without executing anything, so a file that would brick its page fails CI instead.
//
// THE CLASSIC SCRIPTS ARE PARSED AS SCRIPTS (whole-app check, 18 Dec 2026). Every file was parsed as a module, so an
// `import` in a classic script passed here (it is valid module syntax) and was fatal on the page; and sloppy-only
// syntax there would have failed here wrongly. The list is the one eslint.config.js lints by, read from the pages.
//
// Run with: node --experimental-vm-modules scripts/run-tests.mjs test/module-parse.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import vm from 'node:vm';
import { classicScripts } from '../scripts/classic-scripts.mjs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const ROOT = fileURLToPath(REPO_ROOT_URL);

/** The worker is registered as a classic script (sw-register.js), and no page loads it by <script>. */
const SCRIPTS = new Set([...classicScripts(ROOT), 'service-worker.js']);

test('every root JS file parses under its browser goal: module, or classic script', { skip: !vm.SourceTextModule && 'requires --experimental-vm-modules' }, () => {
    // All root .js files (page coordinators, shared modules, the classic page scripts, the service
    // worker) plus the self-hosted .mjs vendor file. Test files are exercised by the test runner itself.
    const files = readdirSync(ROOT).filter(
        f => (f.endsWith('.js') || f === 'purify.es.mjs') && !f.includes('.test.')
    );
    assert.ok(files.length > 20, `expected to find the app's modules, got ${files.length} files`);
    assert.ok(SCRIPTS.size >= 6 && [...SCRIPTS].every(f => files.includes(f)), `the classic scripts read: ${[...SCRIPTS].join(', ')}`);

    const failures = [];
    for (const f of files) {
        const src = readFileSync(join(ROOT, f), 'utf8');
        try {
            if (SCRIPTS.has(f)) new vm.Script(src, { filename: f });
            else new vm.SourceTextModule(src, { identifier: f });
        } catch (e) {
            failures.push(`${f} (as a ${SCRIPTS.has(f) ? 'classic script' : 'module'}): ${/** @type {Error} */ (e).message}`);
        }
    }
    assert.deepEqual(failures, [], `Files with syntax errors:\n  ${failures.join('\n  ')}`);
});

// THE LANE HANDS NODE THE FLAG, OR THE TEST ABOVE NEVER RUNS (test audit, 22 Dec 2026). Without
// `--experimental-vm-modules` there is no `vm.SourceTextModule`, the test above SKIPS, and the lane ends
// "pass 0, skipped 1" with exit 0: taking the flag out of `test:parse` passed every suite, this one
// included. This test is not skipped, so a lane that lost its flag fails here, by name.
test('the parse lane runs node with the flag the test above needs, so it is never a lane of one skip', () => {
    const scripts = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).scripts;
    assert.match(scripts['test:parse'], /^node (?:--\S+ )*--experimental-vm-modules (?:--\S+ )*scripts\/run-tests\.mjs --lane parse$/,
        '`npm run test:parse` no longer gives node --experimental-vm-modules: every root file\'s syntax check is skipped, and the lane stays green');
});
