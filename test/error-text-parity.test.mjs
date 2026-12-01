// @lane hygiene
/**
 * error-text-parity.test.mjs — error WORDS are `--error-text`; `--error-red` is for what is not read.
 *
 * `--error-red` is the brand's error colour, and it is a fill: a border, a bar, a banner behind white
 * words. As the colour OF words it measured 4.24:1 on `--error-bg` and 4.47:1 on `--surface-sunken`,
 * under the 4.5:1 AA floor, and 4.29:1 for Admin's 10px time error on the row's gold tint — on 41 rules
 * across seven stylesheets, none of which a scan sees until that error state is put in front of it.
 * `--error-text` (shared.css :root, the red mixed 82% with black) reads 6.4–7.5:1 on every one of those
 * grounds. So the rule is a spelling, and this test holds it: in any stylesheet the app serves, and in
 * any inline style a module writes, the `color` property never reads `var(--error-red)`.
 *
 * Borders, bars, fills and mixes (`color-mix(… var(--error-red) …)`) stay legal: they are not text, or
 * are a recipe of their own (the drawer's sign-out mixes it with white for the navy footer).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

/** Every stylesheet at the root: the app's and the guides' (which define no `--error-red` today). */
const SHEETS = readdirSync('.').filter(f => f.endsWith('.css')).sort();
/** The app's own modules, which write inline styles. */
const MODULES = readdirSync('.').filter(f => /\.(m?js)$/.test(f) && !f.includes('.test.')).sort();

/** `color: var(--error-red)` — the `color` property only, never `border-color` or `background-color`. */
const CSS_RED_TEXT = /(?<![\w-])color\s*:\s*var\(\s*--error-red\s*\)/g;
/** `el.style.color = 'var(--error-red)'`, and the same through setProperty. */
const JS_RED_TEXT = /\.color\s*=\s*['"`]var\(--error-red\)|setProperty\(\s*['"]color['"]\s*,\s*['"]var\(--error-red\)/g;

/** @param {string} src @param {RegExp} re @returns {number[]} the 1-based line of each match */
const linesOf = (src, re) => [...src.matchAll(re)].map(m => src.slice(0, m.index).split('\n').length);

test('no stylesheet colours WORDS with --error-red: error text reads --error-text', () => {
    const found = SHEETS.flatMap(f => linesOf(readFileSync(f, 'utf8'), CSS_RED_TEXT).map(l => `${f}:${l}`));
    assert.deepEqual(found, [], `color: var(--error-red) is below AA on the app's light grounds; use var(--error-text):\n  ${found.join('\n  ')}`);
});

test('no module writes --error-red as an inline text colour', () => {
    const found = MODULES.flatMap(f => linesOf(readFileSync(f, 'utf8'), JS_RED_TEXT).map(l => `${f}:${l}`));
    assert.deepEqual(found, [], `use var(--error-text) for words:\n  ${found.join('\n  ')}`);
});

test('the guard can see: it finds the spelling it refuses, and leaves a border alone', () => {
    assert.equal(linesOf('.a { color: var(--error-red); }', CSS_RED_TEXT).length, 1);
    assert.equal(linesOf('.a{color:var( --error-red )!important}', CSS_RED_TEXT).length, 1);
    assert.equal(linesOf('.a { border-color: var(--error-red); background-color: var(--error-red); }', CSS_RED_TEXT).length, 0);
    assert.equal(linesOf("p.style.color = 'var(--error-red)';", JS_RED_TEXT).length, 1);
    assert.ok(SHEETS.includes('shared.css') && SHEETS.includes('admin.css'), 'the sheet list found the app');
    assert.ok(MODULES.includes('operations-reports.js'), 'the module list found the app');
});
