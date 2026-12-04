// @ts-check
/**
 * module-exports.mjs — the export list at the end of `docs/FILE_INDEX.md`, generated from the code.
 *
 * What a module IS is its row in the file index's tree; what it EXPORTS is read from the module here,
 * so the list cannot drift from the code. That is the whole reason the export lists stopped being prose
 * (17 Nov 2026) — the hand-kept lists had become a second copy of every module's surface, kept current
 * by a pre-commit nag. They lived in a second catalogue, `docs/AI_MAP.md`, until 2 Dec 2026, when the
 * two catalogues became one: the list is now one generated region of the file index.
 *
 * Used by `npm run generate:file-index` (scripts/generate-file-index.mjs), which rewrites the region,
 * and by `doc-parity.test.mjs`, which fails when it is stale. One renderer, so the two cannot disagree.
 *
 * THE FORMAT, owned here and nowhere else: one line per module, root modules first and then
 * `functions/`, each in code-unit order, between the two marker comments —
 *   - `ls.js` — `lsGet` · `lsSet`                  a module and the names it exports, in source order
 *   - `calendar-app.js` — none                     a module with no exports (a boot shim, the worker)
 * Everything outside the markers is left exactly as it is.
 */

/** The comment lines that open and close the generated region. */
export const EXPORTS_START = '<!-- exports:start — written by `npm run generate:file-index` from the code; never edit by hand -->';
export const EXPORTS_END = '<!-- exports:end -->';

/** A generated export line. */
export const EXPORT_LINE = /^- `(?:functions\/)?[A-Za-z0-9_.-]+\.m?js` — .+$/;

/**
 * The names an ES module exports, in source order: `export function|const|let|var|class NAME`,
 * `export { a, b as c }` (re-exports included — they are part of the surface the page imports), and
 * `export * from './x.js'`, listed as `* from ./x.js` because the names it carries are that module's own
 * line (`export * as ns from` is the one name `ns`). Without it a module that forwards a whole module
 * read as exporting none of it, and adding or dropping the forward changed nothing here.
 * @param {string} src
 * @returns {string[]}
 */
export function esmExports(src) {
    const found = [];
    const re = /^export\s+(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z0-9_$]+)|^export\s*\{([^}]*)\}|^export\s*\*\s*(?:as\s+([A-Za-z0-9_$]+)\s+)?from\s*['"]([^'"]+)['"]/gm;
    for (const m of src.matchAll(re)) {
        if (m[1]) { found.push(m[1]); continue; }
        if (m[3]) { found.push(m[3]); continue; }
        if (m[4]) { found.push(`* from ${m[4]}`); continue; }
        for (const part of m[2].replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '').split(',')) {
            const seg = part.trim();
            if (!seg) continue;
            const as = seg.match(/\bas\s+([A-Za-z0-9_$]+)/);
            const name = as ? as[1] : seg.split(/\s+/)[0];
            if (name && name !== 'default' && /^[A-Za-z_$]/.test(name)) found.push(name);
        }
    }
    return [...new Set(found)];
}

/**
 * The names a CommonJS Functions module exports: the keys of `module.exports = { … }` and every
 * `exports.NAME =`. `functions/index.js` also merges builders' endpoints in with
 * `Object.assign(exports, buildX(…))`; those cannot be read statically, so the builder is named
 * instead (`builders`).
 * @param {string} src
 * @returns {{ names: string[], builders: string[] }}
 */
export function cjsExports(src) {
    const names = [];
    const block = src.match(/^module\.exports\s*=\s*\{([\s\S]*?)^\};?/m) || src.match(/^module\.exports\s*=\s*\{([^}]*)\}/m);
    if (block) {
        const body = block[1].replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
        for (const part of body.split(',')) {
            const seg = part.trim();
            if (!seg) continue;
            const key = seg.match(/^([A-Za-z_$][\w$]*)/);
            if (key) names.push(key[1]);
        }
    }
    for (const m of src.matchAll(/^exports\.([A-Za-z_$][\w$]*)\s*=/gm)) names.push(m[1]);
    const builders = [...src.matchAll(/^Object\.assign\(exports,\s*(build[A-Za-z]+)\(/gm)].map(m => m[1]);
    return { names: [...new Set(names)], builders: [...new Set(builders)] };
}

/**
 * The export line for one module.
 * @param {string} path  repo-relative (`functions/push.js`, `ls.js`)
 * @param {string} src
 */
export function exportLine(path, src) {
    let names, tail = '';
    if (path.startsWith('functions/')) {
        const { names: n, builders } = cjsExports(src);
        names = n;
        if (builders.length) tail = ` · and every endpoint ${builders.map(b => `\`${b}\``).join(', ')} returns`;
    } else {
        names = esmExports(src);
    }
    const list = !names.length && !tail ? 'none' : `${names.map(n => `\`${n}\``).join(' · ')}${tail}`.replace(/^ · /, '');
    return `- \`${path}\` — ${list}`;
}

/**
 * The modules the region lists, in its order: root first, then `functions/`, each in code-unit order.
 * @param {{ rootModules: string[], functionsModules: string[] }} disk
 * @returns {string[]}
 */
export function modulePaths({ rootModules, functionsModules }) {
    return [...[...rootModules].sort(), ...[...functionsModules].sort().map(f => `functions/${f}`)];
}

/**
 * The index with its export region regenerated. Text outside the markers is returned unchanged.
 * @param {string} index
 * @param {string[]} paths                     the modules to list, in order (`modulePaths`)
 * @param {(path: string) => string} readSource  throws for a file that does not exist
 * @returns {string}
 */
export function renderExports(index, paths, readSource) {
    const lines = index.split('\n');
    const start = lines.indexOf(EXPORTS_START);
    const end = lines.indexOf(EXPORTS_END);
    if (start < 0 || end < start) throw new Error(`the export region's markers were not found — the file must hold both, in order:\n  ${EXPORTS_START}\n  ${EXPORTS_END}`);
    return [...lines.slice(0, start + 1), ...paths.map(p => exportLine(p, readSource(p))), ...lines.slice(end)].join('\n');
}
