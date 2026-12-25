// @ts-check
// @lane hygiene
/**
 * disclosure-arrow-parity.test.mjs — ONE ARROW FOR "THIS OPENS AND CLOSES".
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/disclosure-arrow-parity.test.mjs   (part of `npm run test:hygiene`)
 *
 * @nodeps-safe — runs on a bare checkout with nothing installed.
 *
 * The cards' headers had always shared one ▾ that turns over when the card opens (`.collapse-chevron`). Inside the
 * cards the same job was drawn four other ways: Pay's buttons swapped ▼ for ▲ by script, two wrote "Show days ▼" and
 * "More ▼" into the button's own text, and Operations' leave sheet and Link Designer's quiet checks drew a ▸ that
 * turned to point down (December 2026). They are one recipe now, `.disclosure-arrow` in shared.css: a constant ▾,
 * turned over BY `aria-expanded` — the state a screen reader is told — so no script writes a glyph, and what is
 * drawn cannot disagree with what is said.
 *
 *  1. No served page, script or stylesheet carries another arrow for the job (▼ ▲ ▴ ▸ ►), outside comments.
 *     The Staff Guide's ◀▶ is a picture of the Prev / Next buttons, not a disclosure, and is not matched.
 *  2. Every `.disclosure-arrow` in markup (HTML, or HTML built in a script) is the ▾ and is `aria-hidden`:
 *     the button's words and its `aria-expanded` already say everything, and "black down-pointing small
 *     triangle" read out after them says nothing.
 *  3. shared.css turns it over from `aria-expanded="true"`, and stands its motion down for reduced motion.
 *  4. A fold that is a `<details>` hides the browser's own triangle and draws the same ▾ on its `<summary>`: no glyph is
 *     in the source to find, so 1 cannot see one. Move Your Pay Data's and the save receipt's drew the browser's.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { pageBlockComments } from './lib/source-scan.mjs';

const REPO_ROOT_URL = new URL('../', import.meta.url);
const read = (/** @type {string} */ f) => readFileSync(new URL(f, REPO_ROOT_URL), 'utf8');

/** The served files at the root — the app's pages, scripts and stylesheets (vendored folders are not at the root). */
const SERVED = readdirSync(REPO_ROOT_URL).filter(f => /\.(html|js|css)$/.test(f) && !/\.config\.m?js$/.test(f));

/** A file's text with its comments blanked: a comment may NAME an old arrow, as this file's header does. */
function withoutComments(/** @type {string} */ file, /** @type {string} */ text) {
    let t = file.endsWith('.html') ? pageBlockComments(text) : text.replace(/\/\*[\s\S]*?\*\//g, '');
    if (file.endsWith('.html')) t = t.replace(/<!--[\s\S]*?-->/g, '');
    if (file.endsWith('.js')) t = t.replace(/(^|[^:\\])\/\/.*$/gm, '$1');
    return t;
}

test('premise: the served files are found', () => {
    for (const f of ['paycalc.html', 'paycalc-disclosures.js', 'shared.css', 'operations.css']) {
        assert.ok(SERVED.includes(f), `${f} is not among the served files read`);
    }
});

test('1. no served file draws another arrow for opening and closing', () => {
    // Drawn, or spelt as a character code: CSS `\\25B8`, a script's `\\u25b8`, a page's `&#9656;`.
    const OTHERS = /[▼▲▴▸►]|\\u?(?:25bc|25b2|25b4|25b8|25ba)|&#(?:96(?:60|50|52|56|58)|x25(?:bc|b2|b4|b8|ba));/i;
    for (const s of ['▸', "content: '\\25B8'", "'\\u25bc'", '&#9656;']) assert.match(s, OTHERS, `premise: the scan sees ${s}`);
    const found = [];
    for (const f of SERVED) {
        withoutComments(f, read(f)).split('\n').forEach((line, i) => { if (OTHERS.test(line)) found.push(`${f}:${i + 1}  ${line.trim().slice(0, 100)}`); });
    }
    assert.deepEqual(found, [], 'use <span class="disclosure-arrow" aria-hidden="true">▾</span> (shared.css), turned over by aria-expanded');
});

test('2. every .disclosure-arrow is the ▾, hidden from a screen reader', () => {
    let seen = 0;
    const wrong = [];
    for (const f of SERVED.filter(x => !x.endsWith('.css'))) {
        for (const m of read(f).matchAll(/<span\b[^>]*\bdisclosure-arrow\b[^>]*>([^<]*)<\/span>/g)) {
            seen++;
            if (!/aria-hidden=\\?["']true\\?["']/.test(m[0]) || m[1] !== '▾') wrong.push(`${f}: ${m[0]}`);
        }
    }
    assert.ok(seen >= 9, `premise: Pay's nine arrows are found (saw ${seen})`);
    assert.deepEqual(wrong, []);
});

test('3. shared-cards.css turns the arrow over by aria-expanded, and keeps still for reduced motion', () => {
    const css = read('shared-cards.css').replace(/\s+/g, ' ');   // shared.css's card components (STYLESHEET_PARTS)
    assert.match(css, /\[aria-expanded="true"\] > \.disclosure-arrow \{ transform: rotate\(180deg\); \}/);
    assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ \.disclosure-arrow \{ transition: none; \} \}/);
    // …and no script turns it by hand: the glyph is constant, the state is the attribute.
    for (const f of SERVED.filter(x => x.endsWith('.js'))) {
        assert.doesNotMatch(read(f), /disclosure-arrow[^\n]*textContent\s*=/, `${f} writes a disclosure arrow's glyph`);
    }
});

test('4. every <details> of the app hides the browser\'s triangle and draws the ▾', () => {
    const app = SERVED.filter(f => !/guide/.test(f)), css = app.filter(f => f.endsWith('.css')).map(f => withoutComments(f, read(f))).join('\n');
    const folds = new Set(app.filter(f => !f.endsWith('.css')).flatMap(f => [...withoutComments(f, read(f))
        .matchAll(/<details\b[^>]*?\bclass="([\w-]+)|\('details', '([\w-]+)|details\.className = '([\w-]+)/g)].map(m => m[1] ?? m[2] ?? m[3])));
    assert.ok(folds.has('pt-paste-fold') && folds.has('save-receipt') && folds.size >= 6, `premise: the app's folds are found (${[...folds]})`);
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
    /** @param {string} fold @param {RegExp} pseudo @param {RegExp} sets — a rule for the fold's `> summary`, or for its summary's own `-head` class */
    const has = (fold, pseudo, sets) => rules.some(([, sel, body]) => sets.test(body) && pseudo.test(sel)
        && new RegExp(`\\.${fold}(-head\\b|(?![\\w-])[^{]*summary)`).test(sel));
    for (const fold of folds) {
        assert.ok(has(fold, /::-webkit-details-marker/, /display:\s*none/), `.${fold} shows the browser's own triangle`);
        assert.ok(has(fold, /::(before|after)/, /content:\s*'▾'/), `.${fold} draws no ▾ of its own (shared-cards.css → the folds of words)`);
        assert.ok(has(fold, /\[open\].*::(before|after)/s, /transform:\s*rotate\(180deg\)/), `.${fold}'s ▾ does not turn over when it opens`);
    }
    assert.doesNotMatch(css, /list-style:\s*revert/, 'a summary given its native marker back');
});
