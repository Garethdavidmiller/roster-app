// @lane hygiene
// guide-colour-parity.test.mjs — guards the guide palettes' contract with the app.
//
// The guide pages deliberately do NOT import shared.css and run their own hardcoded hex
// palettes (offline-print-first, no app chrome). That independence is a documented decision —
// but two pieces of it are CONTRACTS, not free choices, and nothing enforced them until v17.58:
//
//  1. guide-shell.css declares --navy/--gold as MIRRORS of the app brand (its own comment says
//     so). If the brand tokens ever change, or a typo lands in the shell, the guides silently
//     stop matching the app. This test pins them to the brand hex documented in
//     .claude/rules/css-tokens.md → "Brand colours".
//  2. guide-shell.css draws the Staff Guide's badge key with COPIES of the app's shift colours (`.sb-*`), so the key
//     names the badges the app draws. A copy is what stops matching, so each is held to the app's own token here.
//
// Part of `npm run test:hygiene`. Value changes here should be deliberate: if the brand hex
// genuinely changes, update css-tokens.md's table AND this test in the same commit.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const shell = readFileSync(new URL('./guide-shell.css', REPO_ROOT_URL), 'utf8');

/** Extract a token's value from a stylesheet. @param {string} css @param {string} token */
function tokenValue(css, token) {
    const m = css.match(new RegExp(`${token}\\s*:\\s*([^;]+);`));
    return m ? m[1].trim().split('/*')[0].trim() : null;
}

test('guide-shell brand mirrors match the documented Chiltern brand hex', () => {
    // Source of truth: .claude/rules/css-tokens.md → "Brand colours" table.
    assert.equal(tokenValue(shell, '--navy'), '#001e3c',
        'guide-shell --navy must mirror the brand navy (#001e3c)');
    assert.equal(tokenValue(shell, '--gold'), '#f5c800',
        'guide-shell --gold must mirror the brand gold (#f5c800)');
    // ...and the whites it lays on the navy are the app's own, under the app's names.
    const shared = readFileSync(new URL('./shared.css', REPO_ROOT_URL), 'utf8');
    const whites = [...new Set(shell.match(/--on-navy-[\w-]+(?=\s*:)/g))];
    assert.ok(whites.length >= 5, `premise: the shell declares its on-navy whites (${whites.join(', ')})`);
    for (const w of whites) assert.equal(tokenValue(shell, w), tokenValue(shared, w), `guide-shell ${w} must be shared.css's`);
});

// THE PLACEHOLDER READS ON THE FIELD IT SITS IN (bug and regression check, 13 Nov 2026). v23.51 measured
// --placeholder on white (4.83:1); v25.84 gave the FIP country finder the app's sunken field fill, and on it the
// same grey measured 4.34:1, under the 4.5:1 floor. axe does not measure a ::placeholder, so no scan could see
// it, and the comment beside the token went on saying it passed. Measured here on white (a focused field) and on
// every field fill a guide stylesheet declares, so a new fill or a lighter grey fails where it is written.
test('the guides\' placeholder clears 4.5:1 on white and on every guide field fill', () => {
    /** WCAG relative luminance of a #rrggbb colour. @param {string} hex */
    const lum = hex => {
        const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
            .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    /** @param {string} a @param {string} b */
    const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
    const placeholder = tokenValue(shell, '--placeholder');
    assert.match(placeholder ?? '', /^#[0-9a-f]{6}$/i, 'guide-shell.css must declare --placeholder as a six-digit hex');
    const grounds = [['white, a focused field', '#ffffff']];
    for (const f of readdirSync(new URL('./', REPO_ROOT_URL)).filter(n => /guide.*\.css$/.test(n))) {
        const fill = tokenValue(readFileSync(new URL(`./${f}`, REPO_ROOT_URL), 'utf8'), '--field-bg');
        if (fill) grounds.push([`${f} --field-bg`, fill]);
    }
    assert.ok(grounds.length > 1, 'premise: the FIP guide declares a --field-bg — the fill the finder sits on');
    for (const [name, ground] of grounds) {
        assert.match(ground, /^#[0-9a-f]{6}$/i, `${name} must be a six-digit hex for this measurement`);
        const r = ratio(/** @type {string} */ (placeholder), ground);
        assert.ok(r >= 4.5, `the guides' placeholder ${placeholder} is ${r.toFixed(2)}:1 on ${name} (${ground}) — under the 4.5:1 floor`);
    }
});

// THE REDIRECT STUBS WEAR THE BRAND (whole-app check, Nov 2026). A stub (REDIRECT_PAGES) shows for an instant on a host
// that serves no redirects, as the Pages mirror was (guide.html and fip.html until 18 Dec 2026). Their inline style carried a gold that is no brand colour (#c8a951)
// and a system font, and css-hex-parity.test.mjs reads no HTML, so nothing saw either. Every colour a stub's style
// names is the brand's, its link is the brand gold, and its font is the guides' own stack.
test('the legacy redirect stubs use the brand colours and the app\'s font stack', async () => {
    const { REDIRECT_PAGES } = await import('../scripts/app-pages.mjs');
    assert.ok(REDIRECT_PAGES.length >= 2, 'premise: the redirect stubs are declared');
    const BRAND = new Set(['#001e3c', '#f5c800', '#fff', '#ffffff']);   // css-tokens.md → "Brand colours", and white
    const stack = tokenValue(shell, '--font-sans');
    assert.ok(stack, 'guide-shell.css no longer declares --font-sans');
    for (const { file } of REDIRECT_PAGES) {
        const style = readFileSync(new URL(`./${file}`, REPO_ROOT_URL), 'utf8').match(/<style>([\s\S]*?)<\/style>/)?.[1];
        assert.ok(style, `${file}: no inline style was found — read it from wherever it went`);
        const css = style.replace(/\/\*[\s\S]*?\*\//g, ' ');
        const hexes = (css.match(/#[0-9a-f]{3,8}\b/gi) ?? []).map(h => h.toLowerCase());
        assert.deepEqual(hexes.filter(h => !BRAND.has(h)), [], `${file}: a colour that is not the brand's`);
        assert.match(css, /\ba\s*\{[^}]*color:\s*#f5c800/i, `${file}: its link is not the brand gold`);
        assert.equal(css.match(/font-family:\s*([^;]+);/)?.[1].trim(), stack, `${file}: its font is not the app's stack (guide-shell.css → --font-sans)`);
    }
});

// The guides cannot read shared.css, so the key's colours are copied — and held to the app's here, type by type. RDW was
// once a print red (#c0392b): not a deeper raspberry but another colour, so the key showed a badge the app never draws
// (28 Nov 2026). Each type's pair is the one the app's badge names (shared-header.css → THE KINDS OF DAY).
test('the Staff Guide\'s badge key wears the app\'s shift colours, type by type', () => {
    const app = readFileSync(new URL('./shared.css', REPO_ROOT_URL), 'utf8');
    const PAIRS = { early: ['--orange', '--orange-text'], late: ['--blue-sky', null], night: ['--night', '--night'], spare: ['--purple', '--purple'],
        rdw: ['--rdw', '--rdw-text'], al: ['--al', '--al-text'], absent: ['--absence', '--absence-text'], shift: ['--ot', '--ot-text'], other: ['--other', '--other-text'] };
    const badges = readFileSync(new URL('./shared-header.css', REPO_ROOT_URL), 'utf8');
    for (const [type, [fill, ink]] of Object.entries(PAIRS)) {
        const body = shell.match(new RegExp(`\\.sb-${type} \\{([^}]*)\\}`))?.[1] ?? '';
        assert.ok(tokenValue(app, String(fill)), `premise: shared.css declares ${fill}`);
        assert.equal(tokenValue(body, '--k'), tokenValue(app, String(fill)), `.sb-${type} is not the app's ${fill}`);
        if (ink) assert.equal(tokenValue(body, '--ink'), tokenValue(app, ink), `.sb-${type}'s words are not the app's ${ink}`);
        if (type === 'shift') continue;   // the guide's "Shift" is no one badge of the app's
        const worn = badges.match(new RegExp(`\\.shift-badge\\.badge-${type === 'absent' ? 'sick' : type},[^{}]*\\{([^}]*)\\}`))?.[1] ?? '';
        assert.equal(tokenValue(worn, '--k'), `var(${fill})`, `the app's ${type} badge has left ${fill}, which this table and the guide still copy`);
        if (ink) assert.equal(tokenValue(worn, '--ink'), `var(${ink})`, `the app's ${type} badge has left ${ink}`);
    }
    assert.match(shell, /\.sb-rest \{[^}]*background: white/, 'a rest day is an outline, as in the app');
});

// THE SAME ADVICE WEARS ONE COLOUR ON EVERY FIP CARD (fip-guide.css → the boxes; 27 Dec 2026): "buy before you board" was amber
// for Switzerland and red for Romania, and the Hook of Holland metro red on one card and amber on the next. Red: FIP does not
// work here. Amber: it works, if you do something first or pay something extra. Read from a box's title and first sentence.
test('the FIP guide says the same advice in the same colour, in a box and in a tag', () => {
    const page = readFileSync(new URL('./fip-guide.html', REPO_ROOT_URL), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
    const words = (/** @type {string} */ html) => html.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
    const NO = /FIP not valid|FIP is not valid|— not FIP|does not accept FIP|cannot be replaced|not available on any/;
    const FIRST = /\bbuy before\b|before you board|cannot buy a ticket on the train|cannot be bought online|\bno on-board purchase|(?<!no )\bsupplements? (?:applies|on )/i;
    /** @type {string[]} */ const wrong = [];
    let no = 0, first = 0;
    for (const [, colour, html] of page.matchAll(/<div class="box box-(\w+)[^"]*"[^>]*>([\s\S]*?)<\/div>/g)) {
        const end = html.indexOf('</strong>'), title = words(html.slice(0, end)), said = `${title}. ${words(html.slice(end)).split('. ')[0]}`;
        if (NO.test(said)) { no++; if (colour !== 'red') wrong.push(`${colour}, not red: ${title}`); }
        else if (FIRST.test(title)) { first++; if (colour !== 'yellow') wrong.push(`${colour}, not amber: ${title}`); }
    }
    for (const [, colour, html] of page.matchAll(/<span class="tag tag-(\w+)"[^>]*>([\s\S]*?)<\/span>/g)) {
        if (FIRST.test(words(html))) { first++; if (colour !== 'warn') wrong.push(`tag ${colour}, not amber: ${words(html)}`); }
    }
    assert.ok(no >= 15 && first >= 10, `premise: both kinds are found (${no} and ${first})`);
    assert.deepEqual(wrong, []);
});
