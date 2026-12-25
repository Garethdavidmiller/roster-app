// @ts-check
// @lane hygiene
/**
 * generated-copies.test.mjs — every copy `npm run generate:copies` writes is committed as it would
 * write it now. Run: node scripts/run-tests.mjs test/generated-copies.test.mjs   (part of `npm run test:hygiene`)
 *
 * scripts/generate-copies.mjs writes the facts this repo needs in more than one file from the one
 * place each is edited (its header lists them). Its output is committed, because nothing runs at
 * deploy or in the browser — so the one way a copy can still be wrong is that somebody edited the
 * source and did not run the generator, or edited a generated region by hand. Either fails here,
 * naming the file, the first line that differs, and the command. The hook (githooks/pre-commit) makes
 * the same comparison over the commit as staged.
 *
 * This file checks CURRENCY only. Whether a copy is RIGHT — the meta CSP being the header minus what
 * a <meta> cannot carry, say — stays in the suite that owns that rule (the generator's header names
 * each one), checked by an independent reading so a bug in the generator cannot pass for a current
 * file.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { repoFiles } from '../scripts/repo-files.mjs';
import { servedSources } from '../scripts/strip-comments.mjs';
import { buildCopies, COPIES, firstDifference, localImports } from '../scripts/generate-copies.mjs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const ROOT = fileURLToPath(new URL('../', import.meta.url));
const read = (/** @type {string} */ f) => readFileSync(join(ROOT, f), 'utf8');

const built = buildCopies(read);

test('every generated fact owns at least one file, and each file is checked once', () => {
    // Guard the guard: a copy whose function returned nothing would make its checks below vacuous.
    for (const [copy] of COPIES)
        assert.ok(built.some(b => b.copy.split(' + ').includes(copy)), `${copy} writes no file — generate-copies.mjs is checking nothing for it`);
    const files = built.map(b => b.file);
    assert.equal(new Set(files).size, files.length, 'buildCopies returned a file twice — the second would undo the first');
});

for (const { copy, file, content } of built) {
    test(`${file} is current (${copy})`, () => {
        const have = read(file);
        assert.ok(have === content,
            `${file} is not what npm run generate:copies writes (${copy}) — run it and commit the result. `
            + `If you edited a GENERATED region by hand, edit its source instead.\n  first difference at ${firstDifference(have, content)}`);
    });
}

// The generator reads imports with patterns, because it runs with nothing installed. A `/*` inside a string would take the
// code after it for a comment, and a module hidden there would be missing from the service worker's list: the page would
// fail offline alone (25 Dec 2026). So a real parser reads the same files wherever there is one.
const parse = await import('acorn').then(m => /** @type {any} */ (m.parse), () => null);
test('the imports the generator reads are the ones the code has, file by file', { skip: parse ? false : 'acorn is not installed (npm ci)' }, () => {
    const imported = (/** @type {any} */ node) => {
        /** @type {string[]} */ const found = [];
        const walk = (/** @type {any} */ n) => {
            if (!n || typeof n !== 'object') return;
            if (Array.isArray(n)) { n.forEach(walk); return; }
            if (/^(?:Import|Export\w+)(?:Declaration|Expression)$/.test(n.type) && typeof n.source?.value === 'string') found.push(n.source.value);
            for (const k of Object.keys(n)) if (k !== 'source') walk(n[k]);
        };
        walk(node);
        return found.filter(p => /^\.\/.*\.m?js$/.test(p)).map(p => p.slice(2));
    };
    const same = (/** @type {string[]} */ list) => [...new Set(list)].sort();
    const files = servedSources(repoFiles(ROOT)).filter(f => f.endsWith('.js'));
    let seen = 0;
    for (const f of files) {
        const real = same(imported(parse(read(f), { ecmaVersion: 'latest', sourceType: 'module' })));
        seen += real.length;
        assert.deepEqual(same(localImports(read(f), true)), real, `${f}: scripts/generate-copies.mjs misreads its imports — is there a "/*" inside a string?`);
    }
    assert.ok(files.length > 200 && seen > 500, `only ${seen} imports in ${files.length} files`);
});

test('a merge left unfinished in a file it owns is refused, by file and line, never written round', () => {
    const torn = (/** @type {string} */ f) => (f === 'docs/FILE_INDEX.md' ? read(f).replace(/^├── overlay\.js .*$/m, m => `<<<<<<< HEAD\n${m}\n=======\n>>>>>>> origin/main`) : read(f));
    assert.throws(() => buildCopies(torn), /^Error: docs\/FILE_INDEX\.md: line \d+ is an unfinished merge/);
});

test('no committed file holds a merge conflict\'s markers', () => {
    const files = repoFiles(ROOT).filter(f => /\.(?:m?js|css|html|md|json|ya?ml|rules|sh|ts)$/.test(f));
    assert.ok(files.length > 900, `only ${files.length} files read`);
    assert.deepEqual(files.filter(f => /^(?:<{7}|>{7}) /m.test(read(f))), []);
});

test('asked to check, it says it writes, and writes nothing', () => {
    const r = spawnSync(process.execPath, [join(ROOT, 'scripts/generate-copies.mjs'), '--check'], { encoding: 'utf8' });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /takes no arguments/);
});
