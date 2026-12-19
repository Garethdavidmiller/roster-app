// @ts-check
/**
 * classic-scripts.mjs — the page scripts a browser runs as classic SCRIPTS, read from the pages themselves.
 *
 * A root `.js` loaded by a plain `<script src="./x.js">` — no `type` — is a classic script, where an `import`
 * or `export` is a fatal SyntaxError and the page runs none of it. eslint.config.js lints these with
 * `sourceType: 'script'`, and module-parse.test.mjs parses them under the script goal, from this one reading.
 * It was a hand-kept list in eslint.config.js until 18 Dec 2026, which lint-scope.test.mjs held to the pages;
 * read from the pages, a new classic script cannot be left off it. (The service worker is a classic script
 * too, but no page loads it by `<script>`: each reader names it itself.)
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));

/** Every root `.js` a root page loads with a `<script src>` that has no `type`, sorted. @param {string} [root] */
export function classicScripts(root = ROOT) {
    return [...new Set(readdirSync(root).filter(f => f.endsWith('.html'))
        .flatMap(f => [...readFileSync(`${root}/${f}`, 'utf8').matchAll(/<script\b(?![^>]*\btype=)[^>]*\bsrc="\.\/([^"/]+\.js)"/g)]
            .map(m => m[1])))].sort();
}
