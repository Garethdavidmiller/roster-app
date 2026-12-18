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
//  2. guide-doc.css carries a full second shift-type palette (--sb-*). Its VALUES intentionally
//     diverge from the app tokens (deep print-friendly shades — accepted drift, see the colours
//     review; RDW excepted, held to the app's raspberry below), but the SET must stay complete: a missing entry would silently unstyle a shift
//     badge in the printed guides.
//
// Part of `npm run test:hygiene`. Value changes here should be deliberate: if the brand hex
// genuinely changes, update css-tokens.md's table AND this test in the same commit.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const shell = readFileSync(new URL('./guide-shell.css', REPO_ROOT_URL), 'utf8');
const doc   = readFileSync(new URL('./guide-doc.css', REPO_ROOT_URL), 'utf8');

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

// RDW's print red (#c0392b) was not a deeper raspberry but another colour, so the Staff Guide's badge key showed
// a red RDW badge the app never draws (28 Nov 2026). The guides cannot read shared.css, so the value is copied —
// and held to the app's token here.
test('guide-doc\'s RDW badge is the app\'s RDW colour', () => {
    const app = readFileSync(new URL('./shared.css', REPO_ROOT_URL), 'utf8');
    assert.ok(tokenValue(app, '--rdw'), 'shared.css has no --rdw this test can read');
    assert.equal(tokenValue(doc, '--sb-rdw'), tokenValue(app, '--rdw'));
});

test('guide-doc defines the complete --sb-* shift palette', () => {
    const REQUIRED = ['early', 'late', 'night', 'rest', 'spare', 'rdw', 'al', 'absent', 'other'];
    const missing = REQUIRED.filter(k => !tokenValue(doc, `--sb-${k}`));
    assert.deepEqual(missing, [],
        `guide-doc.css is missing --sb-* shift tokens: ${missing.join(', ')}`);
});

// ── link-designer.css must FORWARD the app's shift colours, never restate them (v18.86) ────────────────
// link-designer.css declared its own hex copies of the app's Early/Late colours, labelled "app early" /
// "app late" — and they had drifted measurably from the tokens they claimed to mirror (the early
// orange 10% darker and 13° off hue, the late blue 6% lighter and 11.5° off) because shared.css
// moved to oklch() while the hex literals stayed behind. Same failure this file already guards for
// the guides. The CONTRACT is forwarding, not a value: assert these resolve THROUGH the app tokens
// so a brand change reaches the Link Designer automatically.
const links = readFileSync(new URL('./link-designer.css', REPO_ROOT_URL), 'utf8');

test('link-designer.css forwards the app shift tokens instead of hardcoding its own hex', () => {
    /** @type {Array<[string, string]>} token → the shared.css token it must reference */
    const MUST_FORWARD = [
        ['--shift-early-fill', '--orange'],
        ['--shift-late-fill',  '--blue-sky'],
        ['--shift-early-text', '--orange-text'],
        ['--shift-late-text',  '--blue-sky'],   // derived (color-mix) — still tracks the brand blue
    ];
    for (const [token, source] of MUST_FORWARD) {
        const value = tokenValue(links, token);
        assert.ok(value, `link-designer.css must define ${token}`);
        assert.match(value, new RegExp(`var\\(\\s*${source}\\s*\\)`),
            `${token} must resolve through var(${source}) — a hex literal here silently drifts from the app`);
        assert.doesNotMatch(value, /#[0-9a-fA-F]{3,8}/,
            `${token} must not restate a hex value (it is the app's colour, not the Link Designer's)`);
    }
});
