// @lane unit
/**
 * module-namespace-parity.test.mjs — A NAME READ OFF A MODULE OBJECT IS ONE THE MODULE EXPORTS.
 * Run: node scripts/run-tests.mjs test/module-namespace-parity.test.mjs   (part of `test:unit`)
 *
 * A named import of a name a module no longer exports fails the moment the module loads. A name read off the module
 * OBJECT — `const rd = await import('./roster-data.js')`, `[bp, rd] = await Promise.all([…])`, `import * as rd` — is only
 * `undefined`, and inside a browser test's `page.evaluate` no lint, typecheck or unit lane can see it. When
 * roster-data.js was split (v29.69), one such read (`rd.isSunday`, e2e/responsive.spec.js) survived the import rewrite
 * and was found only by an outside review. This reads every test and browser test for module objects bound to one of
 * the app's own modules, and fails on any property its module does not export.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';

const ROOT = new URL('../', import.meta.url);
const read = (/** @type {string} */ f) => readFileSync(new URL(f, ROOT), 'utf8');
const files = [...readdirSync(new URL('test/', ROOT)).filter(f => /\.m?js$/.test(f)).map(f => `test/${f}`),
               ...readdirSync(new URL('e2e/', ROOT)).filter(f => /\.m?js$/.test(f)).map(f => `e2e/${f}`)];

/** The names a module exports, read from its source (no execution: some need a browser), following `export *`.
 *  @param {string} mod @param {Set<string>} [seen] @returns {Set<string>} */
function exportsOf(mod, seen = new Set()) {
    const names = new Set();
    if (seen.has(mod) || !existsSync(new URL(mod, ROOT))) return names;
    seen.add(mod);
    const src = read(mod);
    for (const m of src.matchAll(/^export\s*\*\s*from\s*['"]\.\/([^'"]+\.js)['"]/gm)) for (const n of exportsOf(m[1], seen)) names.add(n);
    for (const m of src.matchAll(/^export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
    for (const m of src.matchAll(/^export\s*\{([^}]*)\}/gm)) {
        for (const part of m[1].split(',')) { const n = part.trim().split(/\s+as\s+/).pop()?.trim(); if (n) names.add(n); }
    }
    return names;
}

/** Every module object in a file, bound to an app module at the repository root, with where its binding sits.
 *  `at` is where the binding statement ENDS, so its own name list is not read as a second declaration.
 *  @param {string} src @returns {Array<{ name: string, mod: string, at: number }>} */
function bindings(src) {
    /** @type {Array<{ name: string, mod: string, at: number }>} */ const out = [];
    const mod = (/** @type {string} */ spec) => spec.replace(/^(\.\.?\/)+/, '').replace(/\?.*$/, '');
    for (const m of src.matchAll(/(?:const|let)\s+(\w+)\s*=\s*await\s+import\(\s*['"]([^'"]+\.js)(?:\?[^'"]*)?['"]\s*\)/g)) out.push({ name: m[1], mod: mod(m[2]), at: (m.index ?? 0) + m[0].length });
    for (const m of src.matchAll(/import\s*\*\s*as\s+(\w+)\s+from\s*['"]([^'"]+\.js)['"]/g)) out.push({ name: m[1], mod: mod(m[2]), at: (m.index ?? 0) + m[0].length });
    for (const m of src.matchAll(/\[([^\]]+)\]\s*=\s*await\s+Promise\.all\(\s*\[([^\]]+)\]\s*\)/g)) {
        const names = m[1].split(',').map(x => x.trim());
        const mods = [...m[2].matchAll(/import\(\s*['"]([^'"]+\.js)['"]\s*\)/g)].map(x => mod(x[1]));
        names.forEach((n, i) => { if (mods[i] && /^\w+$/.test(n)) out.push({ name: n, mod: mods[i], at: (m.index ?? 0) + m[0].length }); });
    }
    return out.filter(b => !b.mod.includes('/') && existsSync(new URL(b.mod, ROOT)));
}

/** The text a binding is in scope for: from it to the close of the block that holds it. @param {string} src @param {number} at */
function scopeFrom(src, at) {
    let depth = 0;
    for (let i = at; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}' && --depth < 0) return src.slice(at, i);
    }
    return src.slice(at);
}

test('every property read off an app module object is one that module exports', () => {
    const problems = [];
    let seen = 0;
    for (const file of files) {
        // Comments out: they talk about these reads (this file's own header does).
        const src = read(file).replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1');
        for (const { name, mod, at } of bindings(src)) {
            seen++;
            const scope = scopeFrom(src, at);
            // The same name declared again in its own scope is some other value there (a loop's `m`, a callback's `s`):
            // a reading cannot tell which, so it is left alone rather than guessed at.
            const redeclared = [...scope.matchAll(new RegExp(`(?:\\b(?:const|let|var)\\s+|[(,]\\s*)${name}\\b(?=\\s*[,)=])|\\b${name}\\s*=>`, 'g'))].length > 0;
            if (redeclared) continue;
            const exported = exportsOf(mod);
            for (const m of scope.matchAll(new RegExp(`(?<![\\w$.\\/-])${name}\\.([A-Za-z_$][\\w$]*)(?![\\w$]*\\.m?js\\b)`, 'g'))) {
                if (!exported.has(m[1]) && m[1] !== 'default') problems.push(`${file}: ${name}.${m[1]} — ${mod} exports no "${m[1]}"`);
            }
        }
    }
    assert.ok(seen > 20, `premise: module objects are found in the tests (${seen})`);
    assert.deepEqual([...new Set(problems)], []);
});
