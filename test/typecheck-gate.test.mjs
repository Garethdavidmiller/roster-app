// @lane hygiene
// typecheck-gate.test.mjs — scripts/typecheck.mjs, RUN beside a stand-in compiler.
//
// typecheck-scope.test.mjs pins which projects it names; nothing asked what it answers. The gate says it fails closed:
// a project with an error, a compiler that was killed or printed nothing, and an install that is missing are each a red
// run. Turned to fail open, it would still print its lines, and every later type error would merge.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const GATE = fileURLToPath(new URL('../scripts/typecheck.mjs', import.meta.url));
const PROJECTS = ['jsconfig.json', 'scripts/jsconfig.sw.json', 'functions/jsconfig.json', 'scripts/jsconfig.helpers.json'];
const NEEDS = ['functions/node_modules/firebase-admin', 'functions/node_modules/firebase-functions', 'functions/node_modules/@types/node',
    'node_modules/@playwright/test', 'node_modules/@types/node'].map(p => `${p}/package.json`);

/**
 * The gate in a tree of its own.
 * @param {any} t @param {string} compiler what the stand-in does, with the project's config in \`config\`; '' installs none
 * @param {string[]} [installed]
 */
function gate(t, compiler, installed = NEEDS) {
    const dir = mkdtempSync(join(tmpdir(), 'typecheck-gate-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const put = (/** @type {string} */ p, /** @type {string} */ body) => { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), body); };
    put('scripts/x', '');
    copyFileSync(GATE, join(dir, 'scripts/typecheck.mjs'));
    put('package.json', '{ "type": "module", "devDependencies": { "typescript": "0.0.0-pin" } }');
    put('asked', '');
    for (const p of installed) put(p, '{}');
    if (compiler) {
        put('node_modules/typescript/package.json', '{ "type": "commonjs" }');
        put('node_modules/typescript/bin/tsc', "const config = process.argv[process.argv.indexOf('-p') + 1];\n"
            + `require('fs').appendFileSync('asked', config + '\\n');\n${compiler}\n`);
    }
    const r = spawnSync(process.execPath, ['scripts/typecheck.mjs'], { cwd: dir, encoding: 'utf8' });
    return { status: r.status, out: r.stdout + r.stderr, asked: readFileSync(join(dir, 'asked'), 'utf8').split('\n').filter(Boolean) };
}

test('it passes only when every project is clean, and asks all four', (t) => {
    const r = gate(t, 'process.exit(0);');
    assert.equal(r.status, 0, r.out);
    assert.deepEqual(r.asked, PROJECTS);
});

for (const broken of PROJECTS) {
    test(`an error in ${broken} alone is a red run, and the others are still asked`, (t) => {
        const r = gate(t, `if (config === '${broken}') { console.log('a.js(1,1): error TS2304: x'); process.exit(2); }`);
        assert.equal(r.status, 1, r.out);
        assert.match(r.out, /error TS2304/);
        assert.match(r.out, new RegExp(`\\[typecheck\\] ${broken.replace(/[./]/g, '\\$&')} — FAILED`));
        assert.deepEqual(r.asked, PROJECTS);
    });
}

test('a compiler that is killed, or stops without a word, is a red run and not a clean one', (t) => {
    for (const end of ["process.kill(process.pid, 'SIGKILL'); setTimeout(() => {}, 9e4);", 'process.exit(3);']) assert.equal(gate(t, end).status, 1, end);
});

test('with an install missing it gives no verdict: it says which, and asks the compiler nothing', (t) => {
    const none = gate(t, '');
    assert.equal(none.status, 1);
    assert.match(none.out, /not installed.*no verdict[\s\S]*typescript@0\.0\.0-pin/);
    for (const gone of NEEDS) {
        const r = gate(t, 'process.exit(0);', NEEDS.filter(p => p !== gone));
        assert.equal(r.status, 1, gone);
        assert.ok(r.out.includes(`${gone} is not installed`), r.out);
        assert.deepEqual(r.asked, [], gone);
    }
});
