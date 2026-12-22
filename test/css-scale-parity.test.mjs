// @lane hygiene
/**
 * css-scale-parity.test.mjs — the app's design SCALES are the scales: each token family is defined
 * once, in shared.css, a literal that restates a token's value is written by its name, and each
 * token goes where its name says.
 * Run: node scripts/run-tests.mjs test/css-scale-parity.test.mjs   (part of `npm run test:hygiene`)
 *
 * One file for five rules that each read the app's stylesheets the same way (they were five files,
 * each with its own copy of the stylesheet list and the readers; 1 Dec 2026). A block per rule, in
 * this order, each keeping its own history:
 *
 *   1. TYPE    — `--type-*`: no font-size literal that duplicates a token; no text field under 16px
 *                on touch; three weights and sentence case.
 *   2. CORNERS — `--radius-*`: no corner literal that duplicates a token.
 *   3. CHIPS   — `--radius-xl` is the dialog corner: no chip wears it, and only a dialog does.
 *   4. SHADOWS — the hand-rolled `box-shadow` count is measured, stated in css-tokens.md, and only
 *                comes down; new depth uses `--shadow-*`.
 *   5. ERROR TEXT — error WORDS are `--error-text`; `--error-red` is for what is not read.
 *   6. OVERLAY BANDS — no literal z-index at or above the lowest overlay band; those are `--z-*`.
 *   7. `:has()` — never followed by a bare `*`: that restyles the whole page after every change on it.
 *
 * What is shared: the stylesheet list (shared.css and every app page's own sheet, from
 * scripts/app-pages.mjs — v25.21: a hand-written seven missed overtime, trains and newlink), the
 * comment stripper, and the one helper behind every "defined once in shared.css" check. The guide
 * stylesheets are out of scope for blocks 1–4: they load none of shared.css, so there is no token to
 * read. Blocks 5 and 7 read every root stylesheet, the guides' included. Block 6 reads the app's, as 1–4 do.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { APP_PAGES, appStylesheetFiles, STYLESHEET_PARTS } from '../scripts/app-pages.mjs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const read = (/** @type {string} */ f) => readFileSync(new URL(f, REPO_ROOT_URL), 'utf8');

/** shared.css and every app page's own stylesheet, every file of each, from scripts/app-pages.mjs. */
const APP_CSS = appStylesheetFiles();

/** Every stylesheet at the root: the app's and the guides'. */
const ALL_CSS = readdirSync(new URL('.', REPO_ROOT_URL)).filter(f => f.endsWith('.css')).sort();

const stripComments = (/** @type {string} */ css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

/** A scale's tokens, parsed from shared.css — its one source — rather than restated here:
 *  px value → the token name(s) carrying it. @param {RegExp} re captures (name, px) */
function scaleFromShared(re) {
    /** @type {Map<string, string[]>} */ const found = new Map();
    for (const m of read('shared.css').matchAll(re)) found.set(m[2], [...(found.get(m[2]) || []), m[1]]);
    return found;
}

/** Each app page stylesheet's own declaration of a token in this family — a fork of the scale.
 *  @param {RegExp} re a global pattern for one declaration */
function redefinitions(re) {
    return APP_CSS.filter(f => f !== 'shared.css').flatMap(f => [...stripComments(read(f)).matchAll(re)].map(d => `${f}: ${d[0]}`));
}

// ═══ EACH FAMILY IS DEFINED ONCE, IN shared.css — one table for four families ═══════════════════════
//
// A page stylesheet that redeclares a token forks the scale: that page keeps its own value when the scale
// is retuned, and nothing fails. Four families are held to it, each by its own premise (the family is
// really there, read from shared.css) and its own redefinition pattern. They were four tests, three here
// and the focus rings' in focus-ring-parity.test.mjs, until the hygiene audit's M2 (20 Dec 2026) made them
// one table; every redefinition mutant each caught was re-run against the table first. The focus rings
// keep their stricter premise — each of the four defined EXACTLY once in shared.css, so a second copy in
// the token file itself is refused too.

const SHADOW_PRESET_NAMES = ['--shadow-1', '--shadow-2', '--shadow-3', '--shadow-up', '--shadow-stuck', '--shadow-stuck-up'];
const FOCUS_TOKENS = ['--focus-ring', '--focus-outline', '--focus-outline-gold', '--focus-outline-light'];

/** [family, premise (what is missing from shared.css), redefinition pattern for every other app sheet]. */
const DEFINED_ONCE = [
    {
        family: '--type-*',
        premise: () => (typeTokens().size >= 8 ? [] : [`expected the documented scale, found ${typeTokens().size} tokens`]),
        redefinition: /--type-[a-z]+:\s*[0-9.]+px/g,
    },
    {
        family: '--radius-*',
        premise: () => ['6', '8', '12', '16', '18', '20', '24'].filter(px => !radiusTokens().has(px)).map(px => `no --radius-* token at ${px}px`),
        redefinition: /--radius[a-z-]*:\s*[0-9.]+px/g,
    },
    {
        family: '--shadow-*',
        premise: () => SHADOW_PRESET_NAMES.filter(t => !new RegExp(`${t}:\\s*[^;]+;`).test(stripComments(read('shared.css'))))
            .map(t => `${t} missing`),
        redefinition: /--shadow-(?:[123]|up|stuck|stuck-up):/g,
    },
    {
        family: '--focus-*',
        premise: () => FOCUS_TOKENS.map(t => [t, [...stripComments(read('shared.css')).matchAll(new RegExp(`(?<![-\\w])${t}:`, 'g'))].length])
            .filter(([, n]) => n !== 1).map(([t, n]) => `${t} defined ${n} times, not once`),
        redefinition: /(?<![-\w])--focus-(?:ring|outline|outline-gold|outline-light):/g,
    },
];

test('each token family — type, corners, shadows, focus — is defined once, in shared.css', () => {
    const problems = DEFINED_ONCE.flatMap(({ family, premise, redefinition }) => [
        ...premise().map(p => `${family} in shared.css: ${p}`),
        ...redefinitions(redefinition).map(r => `${family} redefined in ${r}`),
    ]);
    assert.deepEqual(problems, [], 'a token family is declared once, in shared.css :root — a page stylesheet that '
        + `redeclares one forks the scale, and one missing from shared.css leaves its users reading nothing:\n  ${problems.join('\n  ')}`);
});

// ═══ 1. TYPE — the typography scale must actually BE the typography scale ════════════════════════════
//
// `.claude/rules/css-tokens.md` has documented a `--type-*` scale since v11.77, with a per-element mapping
// (card title → --type-label, inputs → --type-medium, and so on). Nothing enforced it, and by v19.01 the app
// CSS held **278 literal px font-sizes against 295 token uses** — `index.css` alone was 98 literal to 26
// token. That is not drift, it is an unfinished migration: the scale was written down, applied to paycalc,
// and never carried across the other pages.
//
// v19.02 migrated the 214 literals whose value EXACTLY equalled a token (a value-preserving change — the
// visual baselines pass untouched). This guard stops them coming back.
//
// WHAT IS AND ISN'T POLICED. Only literals that DUPLICATE a token value are a violation. Genuinely
// off-scale sizes stay legal, because css-tokens.md is explicit that distinct components keep their own
// sizes — the rule is "don't restate a value that already has a name", not "everything must be on the
// scale". (The house precedent is v17.72's `--type-badge: 11px`, minted precisely because 11px was the
// most-repeated off-scale size; there are now zero 11px literals. A repeated off-scale value is a
// candidate for its OWN token, not for being forced onto an existing one.)

/** '13px' → '--type-label' */
const typeTokens = () => new Map([...scaleFromShared(/(--type-[a-z]+):\s*([0-9.]+px)\s*;/g)].map(([px, names]) => [px, names[0]]));

test('no app stylesheet hardcodes a font-size that already has a token', () => {
    const tokens = typeTokens();
    const offenders = [];
    for (const file of APP_CSS) {
        read(file).split('\n').forEach((line, i) => {
            for (const m of line.matchAll(/font-size:\s*([0-9.]+px)(?![0-9])/g)) {
                const tok = tokens.get(m[1]);
                if (tok) offenders.push(`${file}:${i + 1}  ${m[1]} → use var(${tok})`);
            }
        });
    }
    assert.deepEqual(offenders, [],
        'font-size literals that duplicate a token value — restating a size that already has a name is how the scale stopped meaning anything');
});

// ── NO HALF-PIXEL TEXT SIZE — a size BETWEEN two steps of the scale is a nudge, not a decision ──────
//
// Off-scale sizes are legal (css-tokens.md → Typography scale): the titles, the hero figures above the
// scale's end, the tiny-phone calendar. What the test above cannot see is a size half a step from one
// that HAS a name — 9.5, 10.5, 11.5px — which reads as the token's size and is not it. Four of them had
// collected, three on the Operations roster upload and the Calendar's desktop tooltip, each a local
// nudge; v28.26 (owner: "Do 3") put each on its token. The one fractional size that stays was MEASURED:
// the day panel's shift line, one step down at 320px so the commonest line keeps to one line.
const MEASURED_FRACTIONAL = new Set(['index-panels.css 17.5px']);

test('no app stylesheet sets a half-pixel font-size, bar the one that was measured', () => {
    const offenders = [];
    for (const file of APP_CSS) {
        // Comments blanked, not removed, so the line numbers in a failure stay true.
        read(file).replace(/\/\*[\s\S]*?\*\//g, c => c.replace(/[^\n]/g, ' ')).split('\n').forEach((line, i) => {
            for (const m of line.matchAll(/font-size:\s*([0-9]+\.[0-9]+px)/g)) {
                if (!MEASURED_FRACTIONAL.has(`${file} ${m[1]}`)) offenders.push(`${file}:${i + 1}  ${m[1]}`);
            }
        });
    }
    assert.deepEqual(offenders, [],
        'a font-size between two steps of the scale — put it on the nearest --type-* token, or measure why it cannot be');
});

// ── NO TEXT-ENTRY FIELD MAY SIT UNDER 16px ON TOUCH, INCLUDING ONE THAT DOES NOT EXIST YET ──────
//
// The rule is old — css-tokens.md has said "never below 16px on a focusable field" since v11.77,
// because iOS force-zooms the page when you focus one — and there IS a guard: the `@a11y` sweep in
// e2e/pages.spec.js walks every `input, select, textarea` on every page at a phone width.
//
// It missed `.picker-search-input` completely, and the reason is structural rather than an
// oversight. That input is created LAZILY: `select-sheet.js` only builds it when a sheet carries
// `SEARCH_FROM` options or more, so on a page at rest it is not in the DOM at all, and the sweep
// skips a zero-box element even when it is. Anything a runtime scan reaches for has to have been
// built by the time it looks — which makes a DOM scan structurally unable to see a control that
// appears on a tap, and lazily-built controls are exactly where this app has been heading (the
// picker sheet, the guide search, the date picker).
//
// So it shipped at 14px for one release, with the comment DIRECTLY ABOVE it stating the 16px rule.
// That is the one kind of comment worse than no comment, and no lane could see it: the computed
// style is right on every page the sweep visits, the visual baselines never open a long sheet, and
// axe has no rule for a focus zoom.
//
// This reads the STYLESHEET instead, so laziness is irrelevant. It resolves `var(--type-*)` to the
// PHONE px (`phoneTypeScale`) and flags any text-entry rule under 16 — UNLESS a `@media (pointer: coarse)` block
// raises the same selector, which is the app's established pattern for controls that are dense on
// a mouse and comfortable on a thumb (`.gen-input`, `.hhmm-field input`). Checkbox/radio and the
// `::before`/`::after` pseudo-elements are out of scope: they carry no text and cannot be typed in,
// so no focus zoom follows.
// The classes the app puts ON a text field, learnt from the markup — every page's HTML and every
// template string a module builds — rather than from the wording of a selector (test audit, 7 Nov
// 2026). `.li-paste` and `.pt-paste` are both textarea classes and neither selector says `textarea`,
// so deleting `.pt-paste`'s touch override passed this test, and `.li-paste` sat at 14px under a
// comment claiming the 16px floor. A field built with createElement is still invisible here.
const NOT_TEXT = /\btype\s*=\s*["'](checkbox|radio|hidden|range|button|submit|reset|color|file|image)["']/i;
const FIELD_SOURCES = [...APP_PAGES.map(p => p.file),
    ...readdirSync(new URL('.', REPO_ROOT_URL)).filter(f => f.endsWith('.js') && !f.includes('.test.'))];
const TEXT_FIELD_CLASSES = new Set();
for (const f of FIELD_SOURCES) {
    for (const m of read(f).matchAll(/<(textarea|input)\b([^>]*)>/gi)) {
        if (m[1].toLowerCase() === 'input' && NOT_TEXT.test(m[2])) continue;
        const cls = /\bclass\s*=\s*["']([^"']+)["']/i.exec(m[2]);
        for (const c of (cls ? cls[1].split(/\s+/) : [])) if (/^[a-z][\w-]*$/i.test(c)) TEXT_FIELD_CLASSES.add(c);
    }
}
const namesTextField = (/** @type {string} */ sel) => /\b(input|textarea)\b|-input\b/i.test(sel)
    || [...TEXT_FIELD_CLASSES].some(c => new RegExp(`\\.${c}(?![\\w-])`).test(sel));

test('the markup scan finds the text fields it is there for', () => {
    // If the scan stopped reading the markup, the class-based half of the test below would check
    // nothing and still pass — so the two classes this was written for must be in it.
    for (const c of ['li-paste', 'pt-paste']) assert.ok(TEXT_FIELD_CLASSES.has(c), `${c} is not recognised as a text field`);
});

/** Each `--type-*` token's PHONE size, in px: shared.css's top-level `:root` alone. The scale is
 *  redefined further down for a computer beside the menu's rail (≥1200px, `--type-body` 16px), and
 *  reading every declaration let that one win — a field at `var(--type-body)`, 14px on every phone,
 *  passed as 16px (whole-app check, 18 Dec 2026). The zoom is a phone's, so the phone's sizes decide. */
function phoneTypeScale() {
    const root = /:root\s*\{([^}]*)\}/.exec(stripComments(read('shared.css')));
    return new Map([...(root?.[1] ?? '').matchAll(/(--type-[a-z]+):\s*([0-9.]+)px/g)].map(m => [m[1], parseFloat(m[2])]));
}

test('no text-entry field is under 16px without a coarse-pointer override', () => {
    const px = phoneTypeScale();                // --type-* → number
    assert.ok(px.size > 3, 'no type tokens resolved — this test is checking nothing');
    assert.equal(px.get('--type-body'), 14,
        '--type-body did not resolve to its phone size — the scale must be read from :root, not the desktop rail');

    /** A rule body's font-size on a phone, in px; null when it sets none or one this cannot resolve. @param {string} body */
    const sizeOf = body => {
        // No closing `;` asked for: a rule's LAST declaration need not carry one, and `{ font-size: 12px }` passed.
        const raw = body.match(/font-size:\s*([^;]+)/)?.[1].trim() ?? '';
        const tok = raw.match(/var\((--type-[a-z]+)/);
        return tok ? (px.get(tok[1]) ?? null) : (/^([0-9.]+)px/.test(raw) ? parseFloat(raw) : null);
    };
    const offenders = [];
    for (const file of APP_CSS) {
        const css = stripComments(read(file));
        // Selectors raised inside a coarse-pointer block — the legitimate escape.
        // BRACE-MATCHED, not regex-delimited: a coarse block contains nested rules, so a lazy
        // `}` match ends it at the FIRST inner close and every selector after that is invisible —
        // which is how the first cut of this test reported `.gen-input` as an offender when
        // link-designer.css raises it correctly eleven lines in.
        // A sheet served as PARTS is one cascade (STYLESHEET_PARTS, loaded in order), so an override in this
        // part or any LATER one is below the rule it beats (the Link Designer's split, 19 Dec 2026).
        const parts = Object.values(STYLESHEET_PARTS).find(p => p.includes(file)) ?? [file];
        const below = stripComments(parts.slice(parts.indexOf(file)).map(read).join('\n'));
        const coarse = new Set();
        for (const open of [...below.matchAll(/@media[^{]*pointer:\s*coarse[^{]*\{/g)]) {
            let depth = 1, i = /** @type {number} */ (open.index) + open[0].length;
            const from = i;
            while (i < below.length && depth > 0) {
                if (below[i] === '{') depth++;
                else if (below[i] === '}') depth--;
                i++;
            }
            // RAISED means raised (test audit, 22 Dec 2026): any `font-size` in a coarse block counted, so
            // `.pt-paste { font-size: 12px; }` there excused the 12px rule above it. An override that resolves
            // under 16px excuses nothing; one this cannot resolve (a `max()`, an `em`) is still taken at its word.
            for (const r of below.slice(from, i - 1).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
                const to = sizeOf(r[2]);
                if (/font-size/.test(r[2]) && !(to != null && to < 16)) for (const sel of r[1].split(',')) coarse.add(sel.trim());
            }
        }
        // The body holds no brace, so each rule is read by itself wherever it sits. It was `[^}]*`, which read
        // `@media (max-width: 359px) { .x textarea { font-size: 12px; }` as ONE rule whose selector was the
        // at-rule: the first rule of every `@media` block was never looked at (test audit, 22 Dec 2026).
        for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
            const sel = rule[1].trim().replace(/\s+/g, ' ');
            // Text-entry only: an element/class naming an input or textarea, never a pseudo-element,
            // and never the checkbox/radio family, which cannot receive typed text.
            if (!namesTextField(sel)) continue;
            if (/::(before|after|placeholder|-webkit-)/.test(sel)) continue;
            if (/checkbox|radio/i.test(sel)) continue;
            const fs = rule[2].match(/font-size:\s*([^;]+)/);
            if (!fs) continue;
            const raw = fs[1].trim();
            const size = sizeOf(rule[2]);
            if (size == null || size >= 16) continue;
            if (sel.split(',').some(s => coarse.has(s.trim()))) continue;   // raised on touch
            offenders.push(`${file}  ${sel.slice(0, 64)}  →  ${raw} = ${size}px`);
        }
    }
    assert.deepEqual(offenders, [],
        'these fields will force-zoom the page when focused on iOS. Either use var(--type-medium)\n' +
        '(16px), or raise the same selector in a @media (pointer: coarse) block — and if you take the\n' +
        'second route, put it BELOW the rule it must beat; this repo has broken that three times:\n  ' +
        offenders.join('\n  '));
});

// ── SENTENCE CASE AND THREE WEIGHTS (css-tokens.md → "Sentence case, three weights", owner 29 Nov 2026) ──
// The rule was written and applied across every stylesheet with nothing to hold it: a new `font-weight: 500`
// or an uppercase label would have passed CI. Every declaration in every stylesheet at the root is read; the
// variable font's own range in `@font-face` is not a weight anything is set in.
test('every stylesheet sets text in 400, 600 or 700, and capitals only on the shift badges and the tax code', () => {
    const WEIGHTS = /^(400|600|700|normal|bold|inherit)$/;
    // The owner's exceptions, by selector: codes read at a glance, and a value (the rule's own list).
    const CAPITALS = /\.shift-badge\b|\.ddc-badge\b|\.list-type-pill\b|\.sb\b|#taxCode\b/;
    const bad = [];
    for (const f of ALL_CSS) {
        const css = stripComments(read(f));
        for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
            const selector = m[1].trim();
            if (selector.startsWith('@font-face')) continue;
            for (const w of m[2].matchAll(/(?:^|;)\s*font-weight\s*:\s*([^;!]+)/g)) {
                if (!WEIGHTS.test(w[1].trim())) bad.push(`${f}: ${selector} → font-weight: ${w[1].trim()}`);
            }
            if (/(?:^|;)\s*text-transform\s*:\s*uppercase/.test(m[2]) && !CAPITALS.test(selector)) bad.push(`${f}: ${selector} → text-transform: uppercase`);
        }
    }
    assert.deepEqual(bad, [], `outside the three weights, or in capitals off the owner's list (css-tokens.md):\n${bad.join('\n')}`);
});

// ═══ 2. CORNERS — a corner that already has a name is written by its name ═══════════════════════════
//
// `shared.css :root` names every corner the app uses (`--radius-xs` 6px … `--radius-pill` 999px), and
// css-tokens.md says "use the tokens, never a literal". Nothing held it: the app's stylesheets carried
// 6px, 8px and 16px corners typed out beside `var(--radius-xs)`, `var(--radius-sm)` and
// `var(--radius-md)` doing the same job, so re-toning one corner would have missed its copies. Those
// exact-match literals now read the token (a value-preserving change); this stops them coming back.
//
// The same rule as block 1, for the same reason: only a literal that DUPLICATES a token's value is
// refused. An off-scale corner (2px, 3px, 4px, 10px, a 22px panel) stays legal — a component may keep
// its own corner, and a repeated off-scale value earns its OWN token, never a bend onto a neighbour's.
// 12px has TWO names, `--radius-button` (an action, a field) and `--radius` (a discrete card row): a
// 12px literal is refused with both offered, because which it is is a reading of the element, not of
// the number.

/** The corner scale: '6' → ['--radius-xs'], '12' → ['--radius-button', '--radius']. */
const radiusTokens = () => scaleFromShared(/(--radius[a-z-]*):\s*([0-9.]+)px\s*;/g);

/** A border-radius declaration — the shorthand or one corner's longhand — and the value it sets. */
const RADIUS_DECL = /border(?:-(?:top|bottom|start|end)-(?:left|right|start|end))?-radius\s*:\s*([^;}]+)/g;

/** Every token-valued px literal in the radius declarations of `src`. @param {string} src @param {Map<string, string[]>} tokens */
function radiusOffendersIn(src, tokens) {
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

test('no app stylesheet hardcodes a corner that already has a token', () => {
    const tokens = radiusTokens();
    const found = APP_CSS.flatMap(f => radiusOffendersIn(read(f), tokens).map(o => `${f}:${o}`));
    assert.deepEqual(found, [], 'border-radius literals that duplicate a token value — write the token');
});

test('the corner guard can see: a token value is refused, an off-scale corner and a token are not', () => {
    const tokens = radiusTokens();
    assert.equal(radiusOffendersIn('.a { border-radius: 0 6px 6px 0; }', tokens).length, 2);
    assert.equal(radiusOffendersIn('.a { border-top-left-radius: 16px; }', tokens).length, 1);
    assert.match(radiusOffendersIn('.a { border-radius: 12px; }', tokens)[0], /--radius-button.*--radius\b/);
    assert.equal(radiusOffendersIn('.a { border-radius: 3px 10px; border-radius: var(--radius-sm); border-radius: 50%; }', tokens).length, 0);
    assert.ok(APP_CSS.length > 8, 'premise: the page list found the app\'s stylesheets');
});

// ═══ 3. CHIPS — a chip must not wear the lightbox/panel corner ═══════════════════════════════════════
//
// `shared.css` defines `--radius-xl: 20px` for "large lightbox/panel cards" and `--radius-pill: 999px`
// for "fully-rounded pills/chips". By v19.05, TWELVE chip rules were using the panel token — and nothing
// noticed, because on a short element the two are indistinguishable: when corner radii exceed the box
// height CSS scales them proportionally, so on a 20px-tall chip both resolve to the same 10px
// fully-rounded corner. They only diverge above ~40px tall, which no chip is.
//
// That invisibility is the whole problem. It is the same defect v18.90 fixed in the other direction
// (four overlays wearing `--radius-lg`, the CARD radius), where the note was that "a token hides that in
// a way a literal wouldn't" — `--radius-lg` reads like it belongs to a large panel. Here it ran the
// opposite way and stayed hidden a release longer.
//
// The contract: a rule whose selector names a badge/chip/pill/tag may not set
// `border-radius: var(--radius-xl)`. Off-scale literals are NOT policed — `.conf-badge` (3px) and
// `.source-pill` (8px) are deliberately squarer, which reads as "data tag, not pill", and flattening
// them would change meaning rather than tidy it.

/** Rule blocks whose SELECTOR names a chip-family element. Comments are stripped first so a
 *  mention of "badge" in prose can't drag an unrelated rule into the check. */
const CHIP_RULE = /([^{}]*(?:badge|chip|pill|tag)[^{}]*)\{([^}]*)\}/gi;

/** The chip rules in one stylesheet, and the ones wearing the panel radius. @param {string} css */
function chipRadii(css) {
    const offenders = [];
    let rules = 0;
    for (const m of stripComments(css).matchAll(CHIP_RULE)) {
        rules++;
        if (/border-radius\s*:\s*var\(--radius-xl\)/.test(m[2])) {
            offenders.push(m[1].trim().replace(/\s+/g, ' ').slice(0, 60));
        }
    }
    return { rules, offenders };
}

test('no chip wears the lightbox/panel radius (--radius-xl)', () => {
    const offenders = [];
    for (const file of APP_CSS) {
        for (const o of chipRadii(read(file)).offenders) offenders.push(`${file}: ${o}`);
    }
    assert.deepEqual(offenders, [],
        'chips using --radius-xl (the lightbox/panel corner) — use --radius-pill. They look identical below ~40px tall, which is exactly why this drifts unnoticed');
});

test('the chip scan reads the chip rules, and sees a chip on the panel corner — guard the guard', () => {
    // The test above passes on a scan that finds no chip rules at all (test audit, 7 Nov 2026):
    // 269 were read that day, so a regex edit that matched none would have read as a clean tree.
    const rules = APP_CSS.reduce((n, f) => n + chipRadii(read(f)).rules, 0);
    assert.ok(rules >= 150, `only ${rules} chip/badge/pill/tag rules read — the scan is wrong`);
    assert.equal(chipRadii('.notice-badge { border-radius: var(--radius-xl); }').offenders.length, 1);
    assert.equal(chipRadii('.x-chip,\n.y-pill { padding: 2px; border-radius: var(--radius-xl); }').offenders.length, 1);
    assert.equal(chipRadii('.notice-badge { border-radius: var(--radius-pill); }').offenders.length, 0);
    assert.equal(chipRadii('/* .badge { border-radius: var(--radius-xl) } */ .panel { border-radius: var(--radius-xl); }').offenders.length, 0,
        'a comment is not a rule, and a panel is not a chip');
});

// ── THE CORNER BELONGS TO DIALOGS, WHATEVER A RULE IS CALLED (whole-app check, 10 Nov 2026) ──────
// The scan above reads a rule only when its NAME says badge, chip, pill or tag, so Link Designer's `.btn-set`
// buttons wore the panel corner unseen. css-tokens.md gives `--radius-xl` to one family, the compact
// white dialogs, so this asks the question the other way round: every rule wearing it must be one of
// them. A new dialog joins the list; a button takes `--radius-button`, a chip `--radius-pill`.
/** Each dialog panel rule, written as its selector reads in the stylesheet. */
// The shared pop-ups (the dialog, the picker and date-picker sheets, the sign-in family, Tips) left this list at the
// shared layer's move to Satin only (docs/SATIN_ONLY_PLAN.md 2.10): their corner is Satin's `--radius-panel`, drawn by the
// block that closes shared-cards.css, and the test below holds it there. The Calendar's document viewer and month jump
// followed (22 Dec 2026).
const DIALOG_PANELS = new Set([
    '#designMoreContent, #designPickerContent', '#designBinContent',
]);

/** The selectors of the rules wearing `--radius-xl`. A body holding no brace is a rule's own, so a
 *  rule inside `@media` is read by itself, never as its wrapper. @param {string} css */
function panelCornerRules(css) {
    return [...stripComments(css).matchAll(/([^{}]*)\{([^{}]*)\}/g)]
        .filter(m => /border-radius\s*:\s*var\(--radius-xl\)/.test(m[2]))
        .map(m => m[1].trim().replace(/\s+/g, ' '));
}

test('only a dialog panel wears --radius-xl, whatever its rule is called', () => {
    const worn = APP_CSS.flatMap(f => panelCornerRules(read(f)).map(sel => ({ f, sel })));
    assert.deepEqual(worn.filter(w => !DIALOG_PANELS.has(w.sel)).map(w => `${w.f}: ${w.sel}`), [],
        'not a dialog, on the dialog corner — a button takes --radius-button and a chip --radius-pill; a new dialog joins DIALOG_PANELS');
    // The list's teeth: an entry nothing wears any more has left the family, and leaves the list.
    const seen = new Set(worn.map(w => w.sel));
    assert.deepEqual([...DIALOG_PANELS].filter(s => !seen.has(s)), [],
        'listed in DIALOG_PANELS but no longer on --radius-xl — remove it from the list');
    // Guard the guard: the reader finds a rule inside a media query, by itself.
    assert.deepEqual(panelCornerRules('@media (pointer: coarse) {\n  .btn-x { border-radius: var(--radius-xl); }\n}'), ['.btn-x']);
});

// The shared pop-ups' corner is Satin's since 2.10, so the opposite mistake — a blanket find-and-replace that dragged the
// panels' corner onto another token — is guarded where they are now drawn: every one of them, on every page class, wears
// `--radius-panel` in the Satin block that closes shared-cards.css. (It counted `--radius-xl` uses, at least 8, until the
// legacy corners Satin replaced were deleted at 2.10; the panels still on `--radius-xl` are DIALOG_PANELS, above.)
test('the shared pop-ups wear Satin\'s panel corner (the swap did not overreach)', () => {
    const css = read('shared-cards.css');
    const block = stripComments(css.slice(css.indexOf('/* ══ THE NEW DESIGN (Satin): the layer every app page shares')));
    const rules = [...block.matchAll(/([^{}]*)\{([^{}]*)\}/g)].map(m => ({ sels: m[1].split(',').map(x => x.trim()), body: m[2] }));
    const corner = (/** @type {string} */ sel) => rules.filter(r => r.sels.includes(sel))
        .map(r => r.body.match(/border-radius\s*:\s*([^;]+)/)?.[1]?.trim()).filter(Boolean);
    const panels = ['.dialog-lb-content', '.picker-sheet', '.dp-content', '#tipsLightboxContent', '#loginCard', '#pwForceContent',
        '.cal-lock-card', '.role-card'];
    const wrong = panels.flatMap(p => ['body.satinpage', 'body.satinadmin'].map(b => `${b} ${p}`))
        .concat('body.satinpage #docViewerContent', 'body.satinpage #monthJumpCard')   // the Calendar's own two
        .filter(sel => !corner(sel).includes('var(--radius-panel)'));
    assert.deepEqual(wrong, [], 'a shared pop-up no longer wears Satin\'s panel corner, --radius-panel');
});

// GREY CHIPS — one recipe per tier (owner, 5 Dec 2026: "Complete idea 2", v28.26). A chip's colour
// says what it means — green good news, amber a warning, gold where you are, navy today — and GREY
// means a plain fact. Grey had drifted: "Scheduled" wore a darker edge than "15 Jan", the Link
// Designer's summary chips none. Now a grey chip is a hairline `--border-light` on its tier's fill:
// the STANDARD tier (700, a label to scan) on `--bg-faint` in `--primary-blue`, the QUIET tier (600,
// a reading) on `--surface-sunken` in `--text-mid`. The two tiers stay apart: that is the weight
// table in css-tokens.md, and it carries meaning. A new grey chip joins a list here.
const GREY_CHIPS = /** @type {const} */ ([
    ['shared-cards.css', '.card-year-chip', 'standard'],
    ['link-designer.css', '.sum-chip', 'quiet'],
    ['link-designer-tools.css', '.design-chip', 'quiet'],
]);
const GREY_TIER = {
    standard: { background: 'var(--bg-faint)', color: 'var(--primary-blue)' },
    quiet:    { background: 'var(--surface-sunken)', color: 'var(--text-mid)' },
};

test('every grey chip wears its tier\'s fill and ink, and the same hairline edge', () => {
    const wrong = [];
    for (const [file, sel, tier] of GREY_CHIPS) {
        const css = stripComments(read(file));
        const at = css.search(new RegExp(`(^|[}\\s])${sel.replace('.', '\\.')}\\s*\\{`));
        assert.ok(at >= 0, `${file} no longer has a ${sel} rule — move this entry with it`);
        const body = css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at));
        const decl = (/** @type {string} */ p) => (body.match(new RegExp(`(?:^|[;\\s])${p}\\s*:\\s*([^;]+)`)) || [])[1]?.trim();
        const want = { ...GREY_TIER[tier], border: '1px solid var(--border-light)' };
        for (const [p, v] of Object.entries(want)) if (decl(p) !== v) wrong.push(`${file} ${sel} (${tier}): ${p} is ${decl(p) ?? 'unset'}, not ${v}`);
    }
    assert.deepEqual(wrong, [], 'a grey chip has drifted from its tier — grey means a plain fact, so it looks the same everywhere');
});

// ═══ 4. SHADOWS — the box-shadow rule has a NUMBER in it, and the number was wrong ═══════════════════
//
// `.claude/rules/css-tokens.md` says existing shadows are deliberately NOT routed through
// `--shadow-1/2/3`, because forcing varied hand-rolled recipes onto three presets would restyle depth
// across the app — a redesign, not hygiene. Right rule. But from v17.58 to v22.32 it opened with "~120
// hand-rolled `rgba()` shadows", and that figure was never true of what the sentence describes: ~120 was
// every `box-shadow` DECLARATION in the tree — including the 27 already on the tokens, the 21 focus rings
// on their own tokens, and every `none` — while the hand-rolled recipes the rule is about numbered 28 in
// the app stylesheets. A reader was told the migration was four times the size it is, which is the kind
// of figure that stops anyone starting it.
//
// Same defect class as `doc-parity.test.mjs` guards: prose restating a fact that lives in the files. So
// the figure is now MEASURED here, and the doc must state what the measurement says.
//
// Two contracts, in opposite directions:
//   1. The doc's figure equals the count — the sentence cannot fall behind the stylesheets again.
//   2. The count does not GROW — "use the `--shadow-*` tokens for NEW shadows" has been the rule since
//      v17.58 and nothing enforced it. A ratchet, like `coordinator-ratchet.test.mjs`: removing one is
//      free, adding one fails here, and the doc's figure comes down with the count.
//
// v28.25 MADE THE MIGRATION (owner: "Do 4", the three levels of depth). Every shadow that LIFTS something
// went onto a preset, and the three bars pinned to the bottom of the screen onto one `--shadow-up`; 25
// became 7. What is left is not depth: two white RINGS round the app icon, and five EDGE shadows that mark
// where content scrolls under something pinned (the drawer's side, Admin's sticky member bar, the Link
// Designer's save row, sticky column and table head). Each has a direction or a negative spread that no
// preset has.
//
// WHAT COUNTS. A `box-shadow` whose value carries a literal `rgba(`/`rgb(` colour and no token, or a
// layer that casts depth in a colour mixed to `transparent` (`isMixedDrop` — Satin's spelling, which the
// count missed until the whole-app check of 18 Dec 2026; its four copies of the stuck bar became
// `--shadow-stuck`/`--shadow-stuck-up` then). Not counted: `none`, the `--shadow-*` presets, the
// `--focus-*` rings (focus-ring-parity owns those), an inset edge or a ring with no blur, and recipes
// built entirely from colour tokens (`var(--gold-glow)`, an `oklch(...)` today glow, an inset rule in
// `var(--primary-blue)`) — those already move with the palette, which is what a token is for. Comments
// are stripped first, so a recipe quoted in a comment is not a recipe.
//
// A COLOUR FROM A CUSTOM PROPERTY (hygiene audit D4, 20 Dec 2026). `0 2px 6px var(--shadow-colour,
// transparent)` typed into admin.css passed the ratchet. Not because of the `transparent` fallback: the
// preset exemption was a PREFIX match, `var(--shadow`, so any property whose name began `--shadow` was
// taken for a preset. So the exemption now names the presets exactly, read from shared.css. And the
// shape itself is decided by WHOSE property it is, never by its fallback (a fallback paints only when the
// property is undeclared, which css-var-parity refuses):
//   - a palette token shared.css declares (`var(--gold-glow)`, `var(--gold-glow, transparent)`) moves
//     with the palette — not counted, as before;
//   - a property the page declares for itself (`--lift: color-mix(in srgb, black 20%, transparent)` and
//     then `0 2px 8px var(--lift)`) is a hand-rolled recipe under another name — counted
//     (`isLocalColourDrop`), when it is the colour of a blurred outer layer.
// `isMixedDrop` now asks for the `color-mix(…, transparent)` it was written for, so a `var(--x,
// transparent)` is judged by the rule above and not by an accident of its last word; and a trailing
// `!important` no longer hides a mixed drop. Measured that day: none of the three changed the figure (16).
//
// SCOPE. The stylesheets that load shared.css, where the tokens are in scope. The guide stylesheets carry
// more hand-rolled shadows and have no `--shadow-*` to route to; that is a separate decision (they do not
// import shared.css at all), and counting them here would make the app figure answer a question about the
// guides.

/** The ratchet's ceiling. It only ever moves down. */
const SHADOW_CEILING = 16;   // the measured count since the ratchet learnt Satin's color-mix spelling (18 Dec 2026)

/** A `box-shadow` value's layers — split on the commas BETWEEN layers, not those inside a function.
 *  @param {string} value */
function shadowLayers(value) {
    const layers = [''];
    let depth = 0;
    for (const ch of value) {
        if (ch === '(') depth++;
        else if (ch === ')') depth--;
        if (ch === ',' && depth === 0) layers.push('');
        else layers[layers.length - 1] += ch;
    }
    return layers.map(l => l.trim());
}

/** A layer that casts depth in a colour made by hand: outside the box, blurred, and mixed to
 *  `transparent` (`0 2px 8px color-mix(in srgb, var(--primary-blue) 14%, transparent)`). Satin spells
 *  its depth this way, and a ratchet that read only `rgba()` let fifteen of them past (whole-app check,
 *  18 Dec 2026). An inset edge and a spread-only ring cast nothing, so they stay out.
 *  @param {string} layer */
function isMixedDrop(layer) {
    if (/^inset\b/.test(layer) || !/color-mix\(.*,\s*transparent\s*\)\s*$/.test(layer)) return false;
    const lengths = layer.replace(/color-mix\(.*$/, '').trim().split(/\s+/).map(parseFloat);
    return lengths.length >= 3 && lengths[2] > 0;
}

/** Every custom property shared.css (all its files) declares, comments stripped: the palette and the presets. */
const SHARED_PROPS = new Set(STYLESHEET_PARTS['shared.css']
    .flatMap(f => [...stripComments(read(f)).matchAll(/(?<![\w-])(--[\w-]+)\s*:/g)].map(m => m[1])));
/** The depth presets and the focus rings, by their exact names — never a prefix (D4, the header). */
const SHADOW_PRESETS = new Set([...SHARED_PROPS].filter(p => /^--(?:shadow|focus)-/.test(p)));

/** A blurred outer layer whose COLOUR is a custom property shared.css does not declare: the page's own
 *  recipe under another name (`0 2px 8px var(--lift)`, `0 2px 6px var(--shadow-colour, transparent)`).
 *  @param {string} layer */
function isLocalColourDrop(layer) {
    if (/^inset\b/.test(layer)) return false;
    const colour = /^var\(\s*(--[\w-]+)[^()]*\)|var\(\s*(--[\w-]+)[^()]*\)$/.exec(layer);
    if (!colour || SHARED_PROPS.has(colour[1] ?? colour[2])) return false;
    const lengths = layer.replace(/var\([^()]*\)/g, ' ').trim().split(/\s+/).map(parseFloat);
    return lengths.length >= 3 && lengths[2] > 0;
}

/** @param {string} declared the declaration's value, trimmed */
function isHandRolled(declared) {
    const value = declared.replace(/\s*!important\s*$/i, '');
    if (value === 'none' || value.startsWith('none ')) return false;
    if ([...value.matchAll(/var\(\s*(--[\w-]+)/g)].some(m => SHADOW_PRESETS.has(m[1]))) return false;
    return /\brgba?\(/.test(value) || shadowLayers(value).some(l => isMixedDrop(l) || isLocalColourDrop(l));
}

/** Every hand-rolled shadow in the app stylesheets, as `file: value`. */
function handRolledShadows() {
    const out = [];
    for (const f of APP_CSS) {
        for (const m of stripComments(read(f)).matchAll(/box-shadow\s*:\s*([^;}]+)/g)) {
            const value = m[1].trim();
            if (isHandRolled(value)) out.push(`${f}: ${value}`);
        }
    }
    return out;
}

/** The figure the doc states, from the one sentence that states it. */
function documentedShadowCount() {
    const doc = read('.claude/rules/css-tokens.md');
    const m = doc.match(/\*\*(\d+)\*\* hand-rolled shadows/);
    assert.ok(m, 'css-tokens.md no longer states the hand-rolled shadow count in the form this ' +
        'test reads — `**N** hand-rolled shadows`. Keep the sentence, or move this reader.');
    return Number(m[1]);
}

test('css-tokens.md states the hand-rolled shadow count the stylesheets actually carry', () => {
    const measured = handRolledShadows().length;
    assert.equal(documentedShadowCount(), measured,
        `css-tokens.md says ${documentedShadowCount()} hand-rolled shadows; the app stylesheets carry ` +
        `${measured}. Change the figure in the doc — it is a measurement, and this is the measurement.`);
});

test('no NEW hand-rolled shadow — new depth uses the --shadow-* tokens', () => {
    // The ratchet. The figure in the doc IS the cap: it is checked against the count above, so it
    // can only ever be moved down, and moving it up requires editing a sentence that says why the
    // rule exists — which is the moment to notice you are about to break it.
    const shadows = handRolledShadows();
    assert.ok(shadows.length <= SHADOW_CEILING,
        `a hand-rolled box-shadow has been added (${shadows.length} against a ceiling of ${SHADOW_CEILING}). New ` +
        'shadows use var(--shadow-1|2|3|up|stuck|stuck-up) — see css-tokens.md. If another preset is genuinely ' +
        'needed, add it to shared.css rather than a one-off recipe:\n  ' + shadows.join('\n  '));
});

test('the shadow ratchet can see: a hand-rolled recipe by any spelling counts, the presets and palette do not', () => {
    // Guard the guard, for the hygiene audit's D4 (20 Dec 2026) and the shapes beside it.
    for (const v of ['0 2px 8px rgba(0, 30, 60, 0.2)', '0 2px 8px color-mix(in srgb, black 20%, transparent)',
        '0 2px 8px color-mix(in srgb, black 20%, transparent) !important', '0 2px 6px var(--shadow-colour, transparent)',
        '0 2px 8px var(--lift)', 'var(--lift) 0 2px 8px', '0 0 0 1px var(--border-light), 0 4px 12px var(--lift, transparent)']) {
        assert.equal(isHandRolled(v), true, `the ratchet misses ${JSON.stringify(v)}`);
    }
    for (const v of ['none', 'var(--shadow-2)', 'var(--shadow-1), inset 0 0 0 1px var(--border-light)', 'var(--focus-ring)',
        '0 6px 18px var(--gold-glow)', '0 6px 18px var(--gold-glow, transparent)', 'inset 0 0 0 1px var(--lift)',
        '0 0 0 2px var(--lift)', 'inset 0 0 0 1px color-mix(in oklab, var(--k) 46%, white)']) {
        assert.equal(isHandRolled(v), false, `the ratchet wrongly counts ${JSON.stringify(v)}`);
    }
    assert.ok(SHADOW_PRESETS.has('--shadow-stuck-up') && SHADOW_PRESETS.has('--focus-ring') && !SHADOW_PRESETS.has('--gold-glow'),
        'premise: the presets are read from shared.css');
});

test('the shadow ceiling is not quietly generous', () => {
    // GUARD THE GUARD: if shadows are migrated to the tokens, bring the ceiling down with them, or
    // the ratchet above becomes headroom for new one-offs.
    const n = handRolledShadows().length;
    assert.ok(SHADOW_CEILING - n <= 5, `the ceiling (${SHADOW_CEILING}) is ${SHADOW_CEILING - n} above the count (${n}) — lower it`);
});

// ═══ 5. ERROR TEXT — error WORDS are `--error-text`; `--error-red` is for what is not read ═══════════
//
// `--error-red` is the brand's error colour, and it is a fill: a border, a bar, a banner behind white
// words. As the colour OF words it measured 4.24:1 on `--error-bg` and 4.47:1 on `--surface-sunken`,
// under the 4.5:1 AA floor, and 4.29:1 for Admin's 10px time error on the row's gold tint — on 41 rules
// across seven stylesheets, none of which a scan sees until that error state is put in front of it.
// `--error-text` (shared.css :root, the red mixed 82% with black) reads 6.4–7.5:1 on every one of those
// grounds. So the rule is a spelling, and this holds it: in any stylesheet the app serves, and in any
// inline style a module writes, the `color` property never reads `var(--error-red)`.
//
// Borders, bars, fills and mixes (`color-mix(… var(--error-red) …)`) stay legal: they are not text, or
// are a recipe of their own (the drawer's sign-out mixes it with white for the navy footer).

/** The app's own modules, which write inline styles. */
const MODULES = readdirSync(new URL('.', REPO_ROOT_URL)).filter(f => /\.(m?js)$/.test(f) && !f.includes('.test.')).sort();

/** `color: var(--error-red)` — the `color` property only, never `border-color` or `background-color`. And
 *  `--error-banner`, the banner's FILL (5 Dec 2026): as words it slipped past the first spelling on three
 *  Calendar rules, though it is a fill as `--error-red` is. */
const CSS_RED_TEXT = /(?<![\w-])color\s*:\s*var\(\s*--error-(?:red|banner)\s*\)/g;
/** `el.style.color = 'var(--error-red)'`, and the same through setProperty. */
const JS_RED_TEXT = /\.color\s*=\s*['"`]var\(--error-red\)|setProperty\(\s*['"]color['"]\s*,\s*['"]var\(--error-red\)/g;

/** @param {string} src @param {RegExp} re @returns {number[]} the 1-based line of each match */
const linesOf = (src, re) => [...src.matchAll(re)].map(m => src.slice(0, m.index).split('\n').length);

test('no stylesheet colours WORDS with --error-red: error text reads --error-text', () => {
    const found = ALL_CSS.flatMap(f => linesOf(read(f), CSS_RED_TEXT).map(l => `${f}:${l}`));
    assert.deepEqual(found, [], `color: var(--error-red) is below AA on the app's light grounds; use var(--error-text):\n  ${found.join('\n  ')}`);
});

test('no module writes --error-red as an inline text colour', () => {
    const found = MODULES.flatMap(f => linesOf(read(f), JS_RED_TEXT).map(l => `${f}:${l}`));
    assert.deepEqual(found, [], `use var(--error-text) for words:\n  ${found.join('\n  ')}`);
});

test('the error-text guard can see: it finds the spelling it refuses, and leaves a border alone', () => {
    assert.equal(linesOf('.a { color: var(--error-red); }', CSS_RED_TEXT).length, 1);
    assert.equal(linesOf('.a{color:var( --error-red )!important}', CSS_RED_TEXT).length, 1);
    assert.equal(linesOf('.a { color: var(--error-banner); }', CSS_RED_TEXT).length, 1);
    assert.equal(linesOf('.a { border-color: var(--error-red); background-color: var(--error-red); }', CSS_RED_TEXT).length, 0);
    assert.equal(linesOf("p.style.color = 'var(--error-red)';", JS_RED_TEXT).length, 1);
    assert.ok(ALL_CSS.includes('shared.css') && ALL_CSS.includes('admin.css'), 'the sheet list found the app');
    assert.ok(MODULES.includes('operations-reports.js'), 'the module list found the app');
});

// ═══ 6. OVERLAY BANDS — a layer above the page's own content is a `--z-*` token ═══════════════════════
//
// shared.css :root names the overlay bands (`--z-lightbox` 8000 up to `--z-splash` 9999) and says why: the
// layer was hand-picked numbers, and the login overlay and Pay's one-time notices both sat at 9000, a tie
// settled only by source order. calendar-controls-parity #10 held index.css to it; every other sheet was
// free, and the hygiene audit (20 Dec 2026) put `z-index: 9000` (tying `--z-login`) and `9999` into
// admin.css with nothing going red. So the rule is app-wide here: a literal at or above the lowest band
// is refused, and the number to write is the band's name. The literals below it stay legal — Admin's
// staged-changes bar (7400) and AL confirm bar (7600), Pay's 200 — they sit under the drawer, as the
// `--z-drawer` comment states, and stacking within a cell or a table is not a band.
//
// SCOPE: the app's stylesheets, where `--z-*` is in scope. A guide loads none of shared.css, has no
// overlay band and no token to write.

/** The lowest overlay band, read from shared.css rather than restated. */
const lowestBand = () => {
    const bands = [...stripComments(read('shared.css')).matchAll(/--z-(?:lightbox|notice|login|picker|splash):\s*(\d+)\s*;/g)].map(m => Number(m[1]));
    assert.equal(bands.length, 5, `premise: shared.css names the five overlay bands, found ${bands.length}`);
    return Math.min(...bands);
};

/** Every literal z-index in `src`, as `line value`. Comments blanked, keeping line breaks. @param {string} src */
const zLiterals = (src) => {
    const text = src.replace(/\/\*[\s\S]*?\*\//g, c => c.replace(/[^\n]/g, ' '));
    return [...text.matchAll(/(?<![\w-])z-index\s*:\s*(-?\d+)/g)].map(m => ({ line: text.slice(0, m.index).split('\n').length, z: Number(m[1]) }));
};

test('no app stylesheet writes a literal z-index in the overlay bands: those are the --z-* tokens', () => {
    const floor = lowestBand();
    assert.equal(floor, 8000, 'premise: the lowest band is --z-lightbox');
    const all = APP_CSS.flatMap(f => zLiterals(read(f)).map(x => ({ ...x, f })));
    assert.ok(all.filter(x => x.z >= 7000).length >= 2, 'premise: the scan finds Admin\'s two bottom-bar literals');
    const inBand = all.filter(x => x.z >= floor).map(x => `${x.f}:${x.line}  z-index: ${x.z}`);
    assert.deepEqual(inBand, [], 'a literal in the overlay bands is a guess about every other layer — write the '
        + `--z-* token (shared.css :root) that names the band:\n  ${inBand.join('\n  ')}`);
});

test('the z-index guard can see: a band literal is refused, a token and a small literal are not', () => {
    assert.deepEqual(zLiterals('.a { z-index: 9000; }\n.b { z-index:9999 !important }').map(x => x.z), [9000, 9999]);
    assert.deepEqual(zLiterals('.a { z-index: var(--z-login); } /* z-index: 9000 */ .b { --my-z-index: 9 }'), []);
    assert.equal(zLiterals('.a {\n  z-index: 8500;\n}')[0].line, 2);
});

// ═══ 7. `:has()` NEVER STYLES A BARE `*` ═══════════════════════════════════════════════════════════════
//
// A browser answers `X:has(Y) > .z` by restyling the `.z`s when a Y may have come or gone. Give it `> *` and there is
// nothing to narrow by, so it restyles EVERY element, after ANY change anywhere: one such line (`.sp-door-head:not(:has(…))
// > *`, the sign-in cards' heading) cost each tap on every page up to 29% of its response time, with nothing on screen to
// show for it (latency check, 21 Dec 2026). Name the children, or have the script that builds the box set a class.
// `> :last-child` and `> :not(.x)` are the same `*` with the star left out: a pseudo-class alone names nothing. `:is(…)`
// names what it lists. Paper is exempt: a print rule is not in force while anybody is tapping.

/** Each selector where a `:has()` is followed by a compound that starts with the universal `*`. @param {string} css */
function hasThenStar(css) {
    /** @type {string[]} */ const found = [];
    for (const [, prelude] of stripComments(css).matchAll(/([^{}]+)\{/g)) {
        if (prelude.trim().startsWith('@') || !prelude.includes(':has(')) continue;
        let depth = 0, end = -1;   // walk to the close of each `:has(…)`, and of whatever holds it (`:not(:has(…))`)
        for (let i = prelude.indexOf(':has('); i < prelude.length; i++) {
            if (prelude[i] === '(') depth++;
            else if (prelude[i] === ')') { depth--; if (depth <= 0) { end = i; if (/^\)*[^\s>+~,()]*\s*[>+~\s]\s*\*/.test(prelude.slice(i + 1))) { found.push(prelude.trim()); break; } } }
            else if (prelude[i] === ',' && depth <= 0 && end >= 0) { const next = prelude.indexOf(':has(', i); if (next < 0) break; i = next; depth = 0; end = -1; }
        }
    }
    return found;
}

/** Split at `sep`'s matches outside every bracket. @param {string} text @param {RegExp} sep */
function splitOutside(text, sep) {
    const parts = ['']; let depth = 0;
    for (const ch of text) { if ('(['.includes(ch)) depth++; else if (')]'.includes(ch)) depth--; if (!depth && sep.test(ch)) parts.push(''); else parts[parts.length - 1] += ch; }
    return parts.map(p => p.trim()).filter(Boolean);
}
/** Whether a compound selector names an element, class, id or attribute, in every branch of an `:is()`. @param {string} compound @returns {boolean} */
function namesSomething(compound) {
    const is = /^:(?:is|where)\((.*)\)$/.exec(compound);
    if (is) return splitOutside(is[1], /,/).every(branch => namesSomething(splitOutside(branch, /[\s>+~]/).at(-1) ?? ''));
    let bare = '', depth = 0;   // what is left with every pseudo-class's brackets emptied
    for (const ch of compound) { if (ch === '(') depth++; if (!depth) bare += ch; if (ch === ')') depth--; }
    return /^[a-z]|[.#[]/i.test(bare.replace(/::?[\w-]+/g, ''));
}
/** Each selector, off paper, whose last compound names nothing and which holds a `:has()` before it. @param {string} css */
function hasThenNameless(css) {
    /** @type {string[]} */ const found = []; /** @type {string[]} */ const blocks = [];
    for (const [, prelude, brace] of stripComments(css).matchAll(/([^{}]*)([{}])/g)) {
        if (brace === '}') { blocks.pop(); continue; }
        const head = prelude.split(';').at(-1)?.trim() ?? ''; blocks.push(head);
        if (head.startsWith('@') || blocks.some(b => /^@media\s+print\b/.test(b))) continue;
        for (const sel of splitOutside(head, /,/)) {
            const parts = splitOutside(sel, /[\s>+~]/);
            if (parts.slice(0, -1).some(p => p.includes(':has(')) && !namesSomething(parts.at(-1) ?? '')) found.push(sel);
        }
    }
    return found;
}

test('no stylesheet follows a :has() with a bare *', () => {
    assert.ok(ALL_CSS.filter(f => read(f).includes(':has(')).length > 10, 'premise: the scan reads sheets that use :has()');
    const bad = ALL_CSS.flatMap(f => [...hasThenStar(read(f)), ...hasThenNameless(read(f))].map(s => `${f}: ${s.slice(0, 160)}`));
    assert.deepEqual(bad, [], `the whole page is restyled after every change on it — name the children, or set a class:\n  ${bad.join('\n  ')}`);
});

test('the :has() guard can see: the shipped defect and its neighbours, and not a named child', () => {
    for (const css of ['.h:not(:has(> :is(.a, .b))) > * { color: red }', '.h:has(.a) * { color: red }', '.h:has(.a).b > *:hover { color: red }',
        '.x, .h:has(.a) > * { color: red }', '@media print { .h:has(.a) + * { color: red } }']) assert.equal(hasThenStar(css).length, 1, css);
    for (const css of ['.h:has(.a) > .b { color: red }', '.h > *:not(:has(.a)) { color: red }', '.h:has(> *) > .b { color: red }', '.h:has(.a), .c > * { color: red }',
        '.h:has(.a) { width: calc(2px * 3) }']) assert.equal(hasThenStar(css).length, 0, css);
    for (const css of ['.h:has(.a) > :last-child { color: red }', '.h:has(.a) > :not(.b) { color: red }', '.h:not(:has(.a)) :first-child::before { color: red }',
        '.h:has(.a) :is(.b, :not(.c)) { color: red }', '@media screen { .x { color: red } .h:has(.a) + :empty { color: red } }']) assert.equal(hasThenNameless(css).length, 1, css);
    for (const css of ['.h:has(.a) > .b:last-child { color: red }', '.h:has(.a) :is(button, .b > a) { color: red }', '.h:has(.a) :not(.b) > .c { color: red }',
        '.h > :not(:has(.a)) { color: red }', '.h:has(.a), .c > :last-child { color: red }', '.h:has(.a) > [hidden] { color: red }',
        '@media print { .h:has(.a) > :not(.b) { color: red } }']) assert.equal(hasThenNameless(css).length, 0, css);
});

// A PILL'S LINE GROWS WITH ITS WORDS (22 Dec 2026). A fixed 18px line is right at the normal size and too short at larger text: the words
// stand taller than their tint, and a pill that wraps runs into the next line of itself. `max(18px, 1.25em)`, written on the element —
// an `em` in a `:root` token resolves at the root. e2e/calendar-day-detail.spec.js measures one of them at 2×.
test('no rule sets a fixed 18px line: a pill\'s line is max(18px, 1.25em)', () => {
    const ONE_LINE = ['.lightbox-bug-link'];   // a padded one-line row, never a tint round its words
    const wrong = [];
    for (const file of readdirSync(REPO_ROOT_URL).filter(f => f.endsWith('.css'))) {
        const css = readFileSync(new URL(file, REPO_ROOT_URL), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
        for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
            if (/line-height:\s*18px/.test(m[2]) && !ONE_LINE.some(s => m[1].includes(s))) wrong.push(`${file}: ${m[1].trim()}`);
        }
    }
    assert.deepEqual(wrong, []);
});
