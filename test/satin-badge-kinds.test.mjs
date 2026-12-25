// @ts-check
// @lane hygiene
/**
 * satin-badge-kinds.test.mjs — every shift badge Satin dresses by kind, it dresses EVERY kind.
 *
 * `shared-header.css` gives each kind of shift its badge (`.badge-early` … `.badge-unknown`). Satin re-dresses them as
 * its tile, one rule per kind, in each family that shows a badge: the day sheet's `.ddc-badge` (the end of index-loading.css) and
 * the card pages' `.shift-badge` (the Satin block that closes shared-cards.css: Admin's week AND Operations' roster review wear them, so they stayed shared when Admin's own rules moved). A kind a family leaves out keeps TODAY'S badge inside the Satin page —
 * which is how the unreadable value's white badge with its dashed amber edge survived two Satin sweeps (the third
 * Satin check, 12 Dec 2026). So the list of kinds is read from shared-header.css, never written here.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appStylesheetFiles } from '../scripts/app-pages.mjs';

const read = (/** @type {string} */ f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const KINDS = [...read('shared-header.css').matchAll(/^\.(badge-[a-z]+)\s*\{/gm)].map(m => m[1])
    .filter(k => k !== 'badge-glyph');   // the emoji inside a badge, not a kind of shift

test('shared-header.css still names the shift kinds this test reads', () => {
    for (const k of ['badge-rest', 'badge-early', 'badge-other', 'badge-unknown']) assert.ok(KINDS.includes(k), `${k} not found`);
});

/** A sheet's rules as [selector list, declarations], comments gone. @param {string} f */
const rulesOf = f => [...read(f).replace(/\/\*[\s\S]*?\*\//g, ' ').matchAll(/([^{};]+)\{([^{}]*)\}/g)].map(m => [m[1].trim(), m[2]]);

// The two families that show a badge each name every kind: Rest's outline and the unreadable value's edge in their own
// sheets, the rest in the kinds' one block.
for (const [files, family] of [[['shared-header.css', 'index-loading.css'], '.ddc-badge'], [['shared-header.css', 'shared-cards.css', 'admin.css'], '.shift-badge']]) {
    test(`${family} dresses every kind of shift badge`, () => {
        const selectors = files.flatMap(rulesOf).map(([sel]) => sel).join(', ');
        assert.deepEqual(KINDS.filter(k => !new RegExp(`\\${family}\\.${k}(?![\\w-])`).test(selectors)), [], `no Satin rule for these, so they keep the plain badge (${files.join(', ')})`);
    });
}

test('a kind of day has its colour and its ink written once, for every page and for paper', () => {
    const pairs = appStylesheetFiles().flatMap(f => rulesOf(f).filter(([, body]) => /--ink:/.test(body) && /--k:\s*var\(--(?:orange|blue-sky|night|purple|rdw|al|absence|other|ot)\)/.test(body)).map(([sel, body]) => ({ f, sel, k: /--k:\s*var\((--[\w-]+)\)/.exec(body)?.[1] })));
    const kinds = pairs.filter(p => p.f === 'shared-header.css');
    assert.deepEqual(kinds.map(p => p.k).sort(), ['--absence', '--al', '--blue-sky', '--night', '--orange', '--ot', '--other', '--purple', '--rdw'], 'one rule a kind');
    // …and a surface that draws days draws every kind of them: one left out of a list keeps its default grey.
    const DRAWS = ['.calendar-day.', '#dayDetailContent[data-kind=', '.ddc-badge.', '.tv-cell', '.tv-onwith-shift', '.yr-day', '.legend-color.', '.tv-key-dot.', '.shift-badge.', ':has(.col-base .badge-', '.rp-day[data-kind='];
    for (const { k, sel } of kinds.filter(p => p.k !== '--ot')) assert.deepEqual(DRAWS.filter(d => !sel.includes(d)), [], `not drawn in ${k}`);
    // New CEA Link's "gets harder" is a warning's orange, not an Early.
    assert.deepEqual(pairs.filter(p => p.f !== 'shared-header.css' && p.sel !== '.nl-side--cost').map(p => `${p.f}: ${p.sel}`), [], 'add the selector to its kind in shared-header.css instead');
});
