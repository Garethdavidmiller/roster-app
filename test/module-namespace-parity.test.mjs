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
import { esmExports } from '../scripts/module-exports.mjs';
import { blockCommentsOutsideStrings } from './lib/source-scan.mjs';

const ROOT = new URL('../', import.meta.url);
const read = (/** @type {string} */ f) => readFileSync(new URL(f, ROOT), 'utf8');
const files = [...readdirSync(new URL('test/', ROOT)).filter(f => /\.m?js$/.test(f)).map(f => `test/${f}`),
               ...readdirSync(new URL('e2e/', ROOT)).filter(f => /\.m?js$/.test(f)).map(f => `e2e/${f}`)];

/** Comments out, so a commented-out read is not checked and a comment inside an export list is not read as a name.
 *  By the string-aware reader (test audit, 22 Dec 2026): the bare pattern took the glob in a browser spec's
 *  `page.route('https://…/**', …)` for a comment's opening, and a wrong name imported after it was never checked.
 *  @param {string} src */
const uncomment = src => blockCommentsOutsideStrings(src).replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');

test('the comment reader takes out block comments and nothing else, whatever a string, a line comment or a pattern holds', () => {
    for (const [src, want] of [
        ["// don't route the glob 'https://a/**' twice\nkeep(1); /* gone */ keep(2);", "// don't route the glob 'https://a/**' twice\nkeep(1);  keep(2);"],
        ['const t = `one\n/** not a comment\n`; keep(1); /* gone */', 'const t = `one\n/** not a comment\n`; keep(1); '],
        ['`${a(/** @type {any} */ (b))} /* text */ ${c ? `/* text */` : \'}\'}`; keep(1); /* gone */', '`${a( (b))} /* text */ ${c ? `/* text */` : \'}\'}`; keep(1); '],
        ["s.replace(/['\"`]/*2, ''); keep(1);", "s.replace(/['\"`]/*2, ''); keep(1);"], ["/* the reader's */ .a {} /* next */", ' .a {} '],
    ]) assert.equal(blockCommentsOutsideStrings(src), want);
});

/** The names a module exports, read from its source (no execution: some need a browser), following `export *`.
 *  THE one reader of a module's exports, scripts/module-exports.mjs `esmExports` — the one FILE_INDEX.md's export
 *  lines are written by; this kept a third copy of its own until 18 Dec 2026, and it had already drifted (it
 *  missed `export var`). `export default` is the one shape that reader leaves out, so it is added here.
 *  @param {string} mod @param {Set<string>} [seen] @returns {Set<string>} */
function exportsOf(mod, seen = new Set()) {
    const names = new Set();
    if (seen.has(mod) || !existsSync(new URL(mod, ROOT))) return names;
    seen.add(mod);
    const src = uncomment(read(mod));
    for (const n of esmExports(src)) {
        const star = /^\* from \.\/(.+\.js)$/.exec(n);
        if (star) for (const x of exportsOf(star[1], seen)) names.add(x);
        else if (!n.startsWith('* from ')) names.add(n);
    }
    if (/^export\s+default\b/m.test(src)) names.add('default');
    return names;
}

/** A specifier as a path from the repository root: './x.js', '../x.js' and '/x.js' (a browser test's absolute URL) alike.
 *  @param {string} spec */
const modOf = spec => spec.replace(/^(?:\.\.?\/|\/)+/, '').replace(/\?.*$/, '');
const IMPORT = String.raw`import\(\s*['"]([^'"]+\.js)(?:\?[^'"]*)?['"]\s*\)`;

/** The top-level comma-separated parts of a list. @param {string} list */
function topLevelParts(list) {
    const parts = []; let depth = 0, cur = '';
    for (const ch of list) {
        if ('([{'.includes(ch)) depth++; else if (')]}'.includes(ch)) depth--;
        if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
    }
    if (cur.trim()) parts.push(cur);
    return parts.map(x => x.trim());
}

/** The names a destructuring pattern `{ a, b: c, d = 1 }` takes from the module (the KEYS, not the local names).
 *  @param {string} pattern */
const destructuredKeys = pattern => topLevelParts(pattern).map(p => p.replace(/^\.\.\./, '').split(/[:=]/)[0].trim()).filter(n => /^[A-Za-z_$][\w$]*$/.test(n));

/** Every module object in a file, bound to an app module at the repository root, with where its binding ENDS (so its
 *  own name list is not read as a second declaration) — and every name read directly off an import, which needs no scope.
 *  @param {string} src @returns {{ objects: Array<{ name: string, mod: string, at: number }>, direct: Array<{ key: string, mod: string }> }} */
function bindings(src) {
    /** @type {Array<{ name: string, mod: string, at: number }>} */ const objects = [];
    /** @type {Array<{ key: string, mod: string }>} */ const direct = [];
    const end = (/** @type {RegExpMatchArray} */ m) => (m.index ?? 0) + m[0].length;
    // const rd = await import('./x.js')
    for (const m of src.matchAll(new RegExp(String.raw`(?:const|let)\s+(\w+)\s*=\s*await\s+` + IMPORT, 'g'))) objects.push({ name: m[1], mod: modOf(m[2]), at: end(m) });
    // import * as rd from './x.js'
    for (const m of src.matchAll(/import\s*\*\s*as\s+(\w+)\s+from\s*['"]([^'"]+\.js)['"]/g)) objects.push({ name: m[1], mod: modOf(m[2]), at: end(m) });
    // import('./x.js').then(m => …)  /  .then(({ a, b }) => …)
    for (const m of src.matchAll(new RegExp(IMPORT + String.raw`\s*\.then\(\s*(?:\(\s*)?(\w+)\s*\)?\s*=>`, 'g'))) objects.push({ name: m[2], mod: modOf(m[1]), at: end(m) });
    for (const m of src.matchAll(new RegExp(IMPORT + String.raw`\s*\.then\(\s*\(\s*\{([^}]*)\}\s*\)\s*=>`, 'g'))) for (const key of destructuredKeys(m[2])) direct.push({ key, mod: modOf(m[1]) });
    // const { a, b: c } = await import('./x.js')
    for (const m of src.matchAll(new RegExp(String.raw`(?:const|let)\s*\{([^}]*)\}\s*=\s*await\s+` + IMPORT, 'g'))) for (const key of destructuredKeys(m[1])) direct.push({ key, mod: modOf(m[2]) });
    // (await import('./x.js')).a
    for (const m of src.matchAll(new RegExp(String.raw`\(\s*await\s+` + IMPORT + String.raw`\s*\)\s*\.\s*([A-Za-z_$][\w$]*)`, 'g'))) direct.push({ key: m[2], mod: modOf(m[1]) });
    // const [bp, rd] = await Promise.all([import('./a.js'), import('./b.js'), …]) — paired part by part, so anything
    // other than an import in the list keeps its place and pairs with nothing.
    for (const m of src.matchAll(/\[([^\]]+)\]\s*=\s*await\s+Promise\.all\(\s*\[/g)) {
        const open = end(m) - 1;
        let depth = 0, close = open;
        for (let i = open; i < src.length; i++) { if (src[i] === '[') depth++; else if (src[i] === ']' && --depth === 0) { close = i; break; } }
        const names = topLevelParts(m[1]);
        const mods = topLevelParts(src.slice(open + 1, close)).map(part => { const im = part.match(new RegExp('^' + IMPORT + '$')); return im ? modOf(im[1]) : null; });
        names.forEach((n, i) => {
            const target = mods[i];
            if (!target) return;
            if (/^\w+$/.test(n)) objects.push({ name: n, mod: target, at: close + 1 });
            else if (/^\{[\s\S]*\}$/.test(n)) for (const key of destructuredKeys(n.slice(1, -1))) direct.push({ key, mod: target });
        });
    }
    const app = (/** @type {{ mod: string }} */ b) => !b.mod.includes('/') && existsSync(new URL(b.mod, ROOT));
    return { objects: objects.filter(app), direct: direct.filter(app) };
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

/** Is `name` declared again in this text — so that, somewhere in it, it is a different value? A declaration, a
 *  destructured declaration, an arrow's lone parameter, or a parameter list that a body follows. Passing the module
 *  AS an argument (`check(rd)`, `[a, rd]`) is a use, not a declaration, and leaves the check on.
 *  @param {string} scope @param {string} name */
function redeclared(scope, name) {
    const n = `\\b${name}\\b`;
    return [
        new RegExp(String.raw`\b(?:const|let|var)\s+` + n),
        new RegExp(String.raw`\b(?:const|let|var)\s*[\[{][^\]}=;]*` + n + String.raw`[^\]}=;]*[\]}]\s*=`),
        new RegExp(n + String.raw`\s*=>`),
        new RegExp(String.raw`(?:\bfunction\b[^(]*)?\(([^()]*)` + n + String.raw`([^()]*)\)\s*(?:=>|\{)`),
    ].some(re => {
        if (!re.test(scope)) return false;
        // A parameter list is only a declaration when it belongs to a function or an arrow, not an `if (…) {`.
        if (re.source.startsWith('(?:\\bfunction')) {
            return [...scope.matchAll(new RegExp(re.source, 'g'))].some(m => !/\b(?:if|while|for|switch|catch)\s*$/.test(scope.slice(0, m.index ?? 0)) || /^function/.test(m[0]));
        }
        return true;
    });
}

test('every name read off an app module, as an object or destructured, is one that module exports', () => {
    const problems = [];
    let seen = 0, direct = 0;
    // Not this file: its second test feeds the reader a deliberately wrong name.
    for (const file of files.filter(f => f !== 'test/module-namespace-parity.test.mjs')) {
        const src = uncomment(read(file));
        const found = bindings(src);
        for (const { key, mod } of found.direct) {
            direct++;
            if (!exportsOf(mod).has(key)) problems.push(`${file}: { ${key} } — ${mod} exports no "${key}"`);
        }
        for (const { name, mod, at } of found.objects) {
            seen++;
            const scope = scopeFrom(src, at);
            // The same name declared again in its own scope is some other value there (a loop's `m`, a callback's `s`):
            // a reading cannot tell which, so it is left alone rather than guessed at.
            if (redeclared(scope, name)) continue;
            const exported = exportsOf(mod);
            for (const m of scope.matchAll(new RegExp(`(?<![\\w$.\\/-])${name}\\.([A-Za-z_$][\\w$]*)(?![\\w$]*\\.m?js\\b)`, 'g'))) {
                // `overlay.js` in a string is a file name, not `overlay` + `.js`.
                if (/^(?:m?js|css|html|json)$/.test(m[1])) continue;
                if (!exported.has(m[1])) problems.push(`${file}: ${name}.${m[1]} — ${mod} exports no "${m[1]}"`);
            }
        }
    }
    assert.ok(seen > 100, `premise: module objects are found in the tests (${seen})`);
    assert.ok(direct > 500, `premise: destructured imports are found in the tests (${direct})`);
    assert.deepEqual([...new Set(problems)], []);
});

test('the reading itself: each binding form is found, and an argument is not a declaration', () => {
    const src = uncomment(`
        const fc = await import('/firebase-client.js');
        const { escapeHtml, nope: alias } = await import('./html-utils.js');
        const x = (await import('../number-utils.js')).parseSmartFloat;
        import('./date-format.js').then(df => df.isSunday);
        import('./date-format.js').then(({ formatISO }) => formatISO);
        const [a, other, b] = await Promise.all([import('./html-utils.js'), somethingElse(), import('./email-utils.js')]);
        // const gone = await import('./roster-data.js');
    `);
    const { objects, direct } = bindings(src);
    assert.deepEqual(objects.map(o => `${o.name}:${o.mod}`).sort(), ['a:html-utils.js', 'b:email-utils.js', 'df:date-format.js', 'fc:firebase-client.js']);
    assert.deepEqual(direct.map(d => `${d.key}:${d.mod}`).sort(), ['escapeHtml:html-utils.js', 'formatISO:date-format.js', 'nope:html-utils.js', 'parseSmartFloat:number-utils.js']);
    assert.equal(redeclared('check(rd); const list = [x, rd];', 'rd'), false, 'an argument or an array member is a use');
    assert.equal(redeclared('items.forEach(rd => rd.x);', 'rd'), true, "an arrow's parameter is a new value");
    assert.equal(redeclared('function f(a, rd) { return rd.y; }', 'rd'), true, 'a parameter list is a new value');
    assert.equal(redeclared('if (ready && rd) { rd.y(); }', 'rd'), false, "an if's condition is a use");
    assert.ok(exportsOf('firebase-client.js').has('getDocs'), 'a name after a comment in an export list is still read');
});
