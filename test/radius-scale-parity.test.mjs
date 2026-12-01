// @lane hygiene
/**
 * radius-scale-parity.test.mjs — a corner that already has a name is written by its name.
 *
 * `shared.css :root` names every corner the app uses (`--radius-xs` 6px … `--radius-pill` 999px), and
 * css-tokens.md says "use the tokens, never a literal". Nothing held it: the app's stylesheets carried
 * 6px, 8px and 16px corners typed out beside `var(--radius-xs)`, `var(--radius-sm)` and
 * `var(--radius-md)` doing the same job, so re-toning one corner would have missed its copies. Those
 * exact-match literals now read the token (a value-preserving change); this stops them coming back.
 *
 * The same rule as type-scale-parity.test.mjs, for the same reason: only a literal that DUPLICATES a
 * token's value is refused. An off-scale corner (2px, 3px, 4px, 10px, a 22px panel) stays legal — a
 * component may keep its own corner, and a repeated off-scale value earns its OWN token, never a bend
 * onto a neighbour's. 12px has TWO names, `--radius-button` (an action, a field) and `--radius` (a
 * discrete card row): a 12px literal is refused with both offered, because which it is is a reading
 * of the element, not of the number.
 *
 * The guide stylesheets are out of scope: they load none of shared.css, so there is no token to read.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pageStylesheets } from '../scripts/app-pages.mjs';

const REPO_ROOT_URL = new URL('../', import.meta.url);
const read = (/** @type {string} */ f) => readFileSync(new URL(f, REPO_ROOT_URL), 'utf8');

/** shared.css and every app page's own stylesheet, from scripts/app-pages.mjs. */
const APP_CSS = [...new Set(['shared.css', ...Object.values(pageStylesheets())])];

/** The corner scale, parsed from its one source: '6' → ['--radius-xs'], '12' → ['--radius-button', '--radius']. */
function radiusTokens() {
    /** @type {Map<string, string[]>} */ const found = new Map();
    for (const m of read('shared.css').matchAll(/(--radius[a-z-]*):\s*([0-9.]+)px\s*;/g)) {
        found.set(m[2], [...(found.get(m[2]) || []), m[1]]);
    }
    return found;
}

/** A border-radius declaration — the shorthand or one corner's longhand — and the value it sets. */
const RADIUS_DECL = /border(?:-(?:top|bottom|start|end)-(?:left|right|start|end))?-radius\s*:\s*([^;}]+)/g;

/** Every token-valued px literal in the radius declarations of `src`. @param {string} src @param {Map<string, string[]>} tokens */
function offendersIn(src, tokens) {
    /** @type {string[]} */ const out = [];
    src.split('\n').forEach((line, i) => {
        for (const d of line.matchAll(RADIUS_DECL)) {
            for (const v of d[1].matchAll(/(?<![\w.-])([0-9.]+)px(?![\w-])/g)) {
                const names = tokens.get(v[1]);
                if (names) out.push(`${i + 1}  ${v[1]}px → var(${names.join(') or var(')})`);
            }
        }
    });
    return out;
}

test('the corner scale is defined once, in shared.css', () => {
    const tokens = radiusTokens();
    for (const px of ['6', '8', '12', '16', '18', '20', '24']) assert.ok(tokens.has(px), `premise: a --radius-* token at ${px}px`);
    for (const f of APP_CSS.filter(f => f !== 'shared.css')) {
        const defs = [...read(f).matchAll(/--radius[a-z-]*:\s*[0-9.]+px/g)].map(d => `${f}: ${d[0]}`);
        assert.deepEqual(defs, [], 'a page stylesheet redefining a radius token would fork the scale');
    }
});

test('no app stylesheet hardcodes a corner that already has a token', () => {
    const tokens = radiusTokens();
    const found = APP_CSS.flatMap(f => offendersIn(read(f), tokens).map(o => `${f}:${o}`));
    assert.deepEqual(found, [], 'border-radius literals that duplicate a token value — write the token');
});

test('the guard can see: a token value is refused, an off-scale corner and a token are not', () => {
    const tokens = radiusTokens();
    assert.equal(offendersIn('.a { border-radius: 0 6px 6px 0; }', tokens).length, 2);
    assert.equal(offendersIn('.a { border-top-left-radius: 16px; }', tokens).length, 1);
    assert.match(offendersIn('.a { border-radius: 12px; }', tokens)[0], /--radius-button.*--radius\b/);
    assert.equal(offendersIn('.a { border-radius: 3px 10px; border-radius: var(--radius-sm); border-radius: 50%; }', tokens).length, 0);
    assert.ok(APP_CSS.length > 8, 'premise: the page list found the app\'s stylesheets');
});
