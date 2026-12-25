// @lane hygiene
// @ts-nocheck
/**
 * css-hex-parity.test.mjs — "never hardcode hex" was an architecture decision with nothing behind it.
 *
 * ── WHY THIS EXISTS ─────────────────────────────────────────────────────────────────────────────
 *
 * CLAUDE.md's architecture table has carried this row for most of the app's life:
 *
 *     CSS variables for all colours | Defined in `:root`. Never hardcode hex anywhere in CSS or JS.
 *
 * Nothing enforced it. Found by a mutation audit of every guard in the repo (19 Sep 2026): putting
 * `.mutant-probe { color: #ff0000; background: #123456; }` into `index.css` and running the WHOLE
 * hygiene lane passed. `guide-colour-parity.test.mjs` covers the guide stylesheets and four named
 * `link-designer.css` tokens; the seven app stylesheets had no cover at all, which is where the palette
 * actually lives.
 *
 * That matters more here than the usual tidiness argument, because this app repaints itself from
 * tokens in two directions nobody sees while writing a rule: the three-surface model recolours a
 * control when it becomes active, and `.claude/rules/css-tokens.md` is the one place the Chiltern
 * brand values are stated. A hex typed into a declaration is invisible to both — it renders
 * perfectly and simply stops tracking the system, which is the same failure shape as the ~80
 * hand-written focus recipes `focus-ring-parity.test.mjs` was written for.
 *
 * ── WHAT IS ALLOWED, AND WHY EACH ONE IS NOT A COLOUR CHOICE ────────────────────────────────────
 *
 * The rule as written ("never, anywhere") would fail on day one against 21 existing literals, and
 * reading them is what produced these four exemptions. None is a loophole; each is a place where a
 * hex is either the DEFINITION of the system or not a colour at all.
 *
 *   1. A CUSTOM PROPERTY DEFINITION — `--nav-text: #ffffff`, `--cov-early: #1a7fc1`. This is where
 *      a colour is supposed to exist. The rule is "read the token", so the token has to say
 *      something. Forbidding it here would leave nowhere legal to state a value.
 *
 *   2. A `var()` FALLBACK — `var(--surface, #fff)`. The token is still the source; the literal is
 *      the behaviour when it is missing, which is exactly the case a token cannot cover.
 *
 *   3. A MASK CHANNEL — `mask-image: linear-gradient(to bottom, #000 …)`. `#000` there is an alpha
 *      ramp, not a colour: it never paints, and swapping it for a brand token would be meaningless.
 *
 *   4. INSIDE `@media print` — paper is a different medium. The screen palette (a navy canvas,
 *      tinted surfaces, gold accents) is wrong on a mono printer, and the print greys have no
 *      screen token to read because no screen surface wants them. The alternative — a `--print-*`
 *      token set — is a reasonable thing to want one day and is NOT what this guard is for; it
 *      would be a design change to shipped CSS, not a check.
 *
 * ── AND THE JS HALF, WHICH HAS TWO EXEMPTIONS, EACH NAMED ───────────────────────────────────────
 *
 * `splash-watchdog.js` writes `#001e3c` into inline styles, and must (as does the service worker's offline page). It is a CLASSIC
 * script whose entire purpose is to run when the module graph or the stylesheet did NOT load, so a
 * `var(--navy)` there would resolve to nothing on the one launch it exists for. It is named below
 * with that reason rather than pattern-exempted, so a SECOND file claiming the same licence has to
 * argue for it here.
 *
 * Since the test audit (7 Nov 2026) the JS half reads the colour FUNCTIONS as well as `#…`, and one
 * call is exempt by its own text rather than by file: `avatarHue` in roster-data.js derives a hue
 * from each member's name, and a token cannot be minted per person. The CSS half reads named colours
 * (`darkorange`) too — the one spelling with nothing in it a hex or function scan could see.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { sheetFiles } from '../scripts/app-pages.mjs';

/**
 * Every stylesheet the app serves, the GUIDES' INCLUDED, DERIVED rather than listed — a new page's
 * sheet is covered the day it lands. The guide sheets were left out because rangers-guide.css typed
 * 16 hex literals into its rules; those are tokens in its `:root` now, so every guide sheet passes
 * as the app's do (whole-app check, Nov 2026). Their palettes are token DEFINITIONS (exemption 1),
 * which is where `guide-colour-parity.test.mjs` reads the brand mirrors.
 */
const SHEETS = readdirSync('.')
    .filter(f => f.endsWith('.css'))
    .sort();
/** The guide stylesheets among them, named by the shape guide-pages.md's own `paths:` globs use. */
const GUIDE_SHEETS = SHEETS.filter(f => /^guide[-.]|-guide\.css$/.test(f));

/** Root JS modules — the app's own code, not tooling, tests or vendored copies. */
const MODULES = readdirSync('.')
    .filter(f => (f.endsWith('.js') || f.endsWith('.mjs')))
    .filter(f => !f.includes('.test.') && f !== 'purify.es.mjs' && f !== 'eslint.config.js' && !f.startsWith('playwright.'))
    .sort();

/** The modules allowed to write a colour, each with the reason it cannot read a token. */
const JS_EXEMPT = new Map([
    ['splash-watchdog.js',
        'a CLASSIC script that runs when the module graph or the stylesheet did not load — a '
        + 'var(--token) would resolve to nothing on the exact launch it exists to rescue'],
    ['service-worker.js',
        'the page it synthesises when nothing at all is cached and nothing can be fetched: there is no '
        + 'stylesheet to load, so it types the splash\'s navy, as the recovery panel does'],
]);

const HEX = /#[0-9a-fA-F]{3,8}\b/g;
/** The same colour URL-encoded, as it is written inside an SVG data URI: `stroke='%23001e3c'`. */
const URL_HEX = /%23[0-9a-fA-F]{3,8}(?![0-9a-fA-F])/g;

/** A colour written as oklch() — the form the palette itself uses, so a literal one is a token typed out — or by any
 *  other colour function but rgb(), which has the test above it (`color-mix(in oklch, …)` is not a call). */
const OKLCH = /(?<![\w-])(?:oklch|oklab|hsla?|hwb|lch|lab)\(/g;
/**
 * The CSS named colours — every keyword the platform paints as a colour — minus `white` and `black`,
 * which are NEUTRAL here exactly as pure white or black rgb() is (the three-surface model writes
 * `white` on purpose). `transparent`, `currentColor` and the system colours are not on it: none is a
 * colour choice. Not followed by `(`, so the `tan()` maths function is not a colour.
 */
const NAMED = new RegExp(`(?<![\\w-])(?:${[
    'aliceblue', 'antiquewhite', 'aqua', 'aquamarine', 'azure', 'beige', 'bisque', 'blanchedalmond', 'blue',
    'blueviolet', 'brown', 'burlywood', 'cadetblue', 'chartreuse', 'chocolate', 'coral', 'cornflowerblue',
    'cornsilk', 'crimson', 'cyan', 'darkblue', 'darkcyan', 'darkgoldenrod', 'darkgray', 'darkgreen', 'darkgrey',
    'darkkhaki', 'darkmagenta', 'darkolivegreen', 'darkorange', 'darkorchid', 'darkred', 'darksalmon',
    'darkseagreen', 'darkslateblue', 'darkslategray', 'darkslategrey', 'darkturquoise', 'darkviolet', 'deeppink',
    'deepskyblue', 'dimgray', 'dimgrey', 'dodgerblue', 'firebrick', 'floralwhite', 'forestgreen', 'fuchsia',
    'gainsboro', 'ghostwhite', 'gold', 'goldenrod', 'gray', 'green', 'greenyellow', 'grey', 'honeydew', 'hotpink',
    'indianred', 'indigo', 'ivory', 'khaki', 'lavender', 'lavenderblush', 'lawngreen', 'lemonchiffon', 'lightblue',
    'lightcoral', 'lightcyan', 'lightgoldenrodyellow', 'lightgray', 'lightgreen', 'lightgrey', 'lightpink',
    'lightsalmon', 'lightseagreen', 'lightskyblue', 'lightslategray', 'lightslategrey', 'lightsteelblue',
    'lightyellow', 'lime', 'limegreen', 'linen', 'magenta', 'maroon', 'mediumaquamarine', 'mediumblue',
    'mediumorchid', 'mediumpurple', 'mediumseagreen', 'mediumslateblue', 'mediumspringgreen', 'mediumturquoise',
    'mediumvioletred', 'midnightblue', 'mintcream', 'mistyrose', 'moccasin', 'navajowhite', 'navy', 'oldlace',
    'olive', 'olivedrab', 'orange', 'orangered', 'orchid', 'palegoldenrod', 'palegreen', 'paleturquoise',
    'palevioletred', 'papayawhip', 'peachpuff', 'peru', 'pink', 'plum', 'powderblue', 'purple', 'rebeccapurple',
    'red', 'rosybrown', 'royalblue', 'saddlebrown', 'salmon', 'sandybrown', 'seagreen', 'seashell', 'sienna',
    'silver', 'skyblue', 'slateblue', 'slategray', 'slategrey', 'snow', 'springgreen', 'steelblue', 'tan', 'teal',
    'thistle', 'tomato', 'turquoise', 'violet', 'wheat', 'whitesmoke', 'yellow', 'yellowgreen',
].join('|')})(?![\\w-]|\\s*\\()`, 'gi');
/** The properties a named colour can paint through. A keyword anywhere else (a selector, a font, an
 *  animation's name) is not a colour, so it is only read in these. */
const COLOUR_PROP = /^(?:-webkit-)?(?:color|background(?:-color|-image)?|border(?:-[a-z]+)*|outline(?:-color)?|box-shadow|text-shadow|fill|stroke|caret-color|accent-color|text-decoration(?:-color)?|text-emphasis(?:-color)?|column-rule(?:-color)?|scrollbar-color|tap-highlight-color|stop-color|flood-color|lighting-color)$/;

/** A colour BUILT in JS by function — the spellings beside `#…` that a style can be handed. */
const JS_COLOUR_FN = /\b(?:rgba?|hsla?|hwb|oklch|oklab|lch|lab|color-mix)\(/g;
/** The colour functions JS may build, each tied to its call and the reason no token can carry it. */
const JS_COLOUR_FN_EXEMPT = /** @type {Array<[string, RegExp, string]>} */ ([
    ['roster-data.js', /oklch\(52% 0\.12 \$\{h\}deg\)/,
        'avatarHue: one hue per member NAME, derived from the name — there is no token per person'],
]);

/** A colour written as rgb()/rgba(); group 1 is what is inside the brackets. */
const RGB = /rgba?\(\s*([^)]*)\)/g;
/** Pure black or white, comma or space syntax, any alpha — neutral, like the `black`/`white` keywords. */
const NEUTRAL_RGB = /^(0\s*[, ]\s*0\s*[, ]\s*0|255\s*[, ]\s*255\s*[, ]\s*255)(\s*[,/]|$)/;
/** Coloured rgb() literals each sheet held on 3 Nov 2026 — may only go DOWN (see the rgb() test). The
 *  guides' joined on 17 Nov 2026, when the guide sheets came under this file: every one is the navy
 *  card shadow (`rgba(0, 30, 60, …)`), the same tint the app sheets' baselines hold. */
const RGB_BASELINE = /** @type {Record<string, number>} */ ({
    // 3 Dec 2026, MOVED, not added: index.css's 8 and shared.css's 3 went with their rules when each sheet was cut
    // into files (STYLESHEET_PARTS, scripts/app-pages.mjs), and shared.css itself now holds none.
    // 5 Dec 2026 (v28.25): index.css 4 → 0, index-team.css 3 → 0 and shared-login.css 1 → 0, their navy
    // shadows moved onto the --shadow-* presets (the three levels of depth, css-tokens.md).
    // 15 Dec 2026 (2.10): shared-nav.css 1 → 0, the drawer's side shadow, which Satin's replaced on every page.
    'shared-overlays.css': 1,
    // Railcard 8 → 0, Rangers 10 → 0 and FIP 5 → 1 (Nov 2026): the card shadow is guide-shell.css's
    // `--shadow-card` token now, a definition (exemption 1).
    // 16 Dec 2026: guide-shell.css 2 → 1, the dead pre-Satin chip hover's shadow (guides check). staff-guide.css went
    // 5 → 4 at 2.11, the Calendar buttons' shadow, which the bar does not draw.
    'guide-doc.css': 2, 'guide-shell.css': 1 });

/** Blank out comments, keeping every byte and newline so offsets and line numbers still hold. */
const blankComments = (/** @type {string} */ src) =>
    src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));

const lineOf = (/** @type {string} */ src, /** @type {number} */ index) =>
    src.slice(0, index).split('\n').length;

/**
 * The `@media … print …` regions of a stylesheet, as [start, end) offsets.
 * Brace-matched rather than regexed, so a nested rule cannot end the block early.
 */
function printRegions(/** @type {string} */ css) {
    const out = [];
    const re = /@media([^{]*)\{/g;
    let m;
    while ((m = re.exec(css))) {
        if (!/\bprint\b/.test(m[1])) continue;
        let depth = 1;
        let i = re.lastIndex;
        while (i < css.length && depth > 0) {
            if (css[i] === '{') depth++;
            else if (css[i] === '}') depth--;
            i++;
        }
        out.push([m.index, i]);
    }
    return out;
}

/**
 * The declaration surrounding an offset — back to the previous `;`/`{`, forward to the next `;`/`}`.
 * Good enough because this only has to name the PROPERTY and see the value around one literal.
 */
function declarationAt(/** @type {string} */ css, /** @type {number} */ index) {
    let start = index;
    while (start > 0 && !'{;}'.includes(css[start - 1])) start--;
    let end = index;
    while (end < css.length && !'{;}'.includes(css[end])) end++;
    return css.slice(start, end);
}

/**
 * Where to read a literal's declaration from. A match inside `url(…)` is read from the `url(` itself:
 * a data URI carries its own `;` (`svg+xml;charset=UTF-8`), which `declarationAt` would stop at, and
 * the property — `--caret-chevron:` for the token definitions — would never be seen.
 */
function declAnchor(/** @type {string} */ css, /** @type {number} */ at) {
    const u = css.lastIndexOf('url(', at);
    return u > -1 && !css.slice(u, at).includes(')') ? u : at;
}

/**
 * Is the hex at `offsetInDecl` inside a `var(…)` group? Paren-depth scan rather than a regex, so a
 * nested `var(--a, var(--b, #fff))` is answered correctly.
 */
function insideVar(/** @type {string} */ decl, /** @type {number} */ offsetInDecl) {
    let depth = 0;
    const varDepths = [];
    for (let i = 0; i < offsetInDecl; i++) {
        if (decl[i] === '(') {
            depth++;
            if (/var\s*$/.test(decl.slice(Math.max(0, i - 4), i))) varDepths.push(depth);
        } else if (decl[i] === ')') {
            if (varDepths[varDepths.length - 1] === depth) varDepths.pop();
            depth--;
        }
    }
    return varDepths.length > 0;
}

describe('colours come from tokens, not from literals typed into a rule', () => {

    test('no stylesheet, app or guide, states a colour as a hex literal', () => {
        const offenders = [];
        for (const file of SHEETS) {
            const css = blankComments(readFileSync(file, 'utf8'));
            const prints = printRegions(css);
            // Both spellings (test audit, 7 Nov 2026): the URL-encoded one passed this test for ever,
            // and eight navy chevrons sat in data URIs beside the token made to end that copying.
            for (const m of [...css.matchAll(HEX), ...css.matchAll(URL_HEX)]) {
                const at = declAnchor(css, m.index);
                if (prints.some(([s, e]) => at >= s && at < e)) continue;      // 4. paper
                const decl = declarationAt(css, at);
                const prop = decl.split(':')[0].trim();
                if (prop.startsWith('--')) continue;                            // 1. the definition
                if (/^(-webkit-)?mask(-image)?$/.test(prop)) continue;          // 3. an alpha ramp
                const declStart = css.lastIndexOf(decl, at);
                if (insideVar(decl, at - declStart)) continue;                  // 2. a fallback
                offenders.push(`${file}:${lineOf(css, at)}  ${decl.trim().slice(0, 90)}`);
            }
        }
        assert.deepEqual(offenders, [],
            'hex literals in a stylesheet — a colour typed into a rule stops tracking the '
            + 'token system, and nothing renders wrongly to say so:\n  ' + offenders.join('\n  ')
            + '\nDefine a token in :root and read it with var(). The four exemptions (a token '
            + 'definition, a var() fallback, a mask channel, @media print) are in this file\'s header.');
    });

    test('no JS module writes a colour into a style', () => {
        const offenders = [];
        for (const file of MODULES) {
            if (JS_EXEMPT.has(file)) continue;
            const src = readFileSync(file, 'utf8')
                .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
                .split('\n')
                .map(l => l.replace(/\/\/.*$/, ''))       // line comments explain; they do not paint
                .join('\n');
            for (const m of src.matchAll(HEX)) {
                offenders.push(`${file}:${lineOf(src, m.index)}  ${m[0]}`);
            }
            // The function spellings too (test audit, 7 Nov 2026): `p.style.color = 'rgb(200, 30,
            // 30)'` paints exactly what '#c81e1e' does, and passed because only `#…` was read.
            for (const m of src.matchAll(JS_COLOUR_FN)) {
                const line = src.split('\n')[lineOf(src, m.index) - 1];
                if (JS_COLOUR_FN_EXEMPT.some(([f, re]) => f === file && re.test(line))) continue;
                offenders.push(`${file}:${lineOf(src, m.index)}  ${line.trim().slice(0, 80)}`);
            }
        }
        assert.deepEqual(offenders, [],
            'hex literals and colour functions in JS — set a class, or read the token with getComputedStyle; a colour '
            + 'built in JS is invisible to every stylesheet guard:\n  ' + offenders.join('\n  ')
            + '\nIf the module genuinely cannot read a token (see splash-watchdog.js), add it to '
            + 'JS_EXEMPT, or the call to JS_COLOUR_FN_EXEMPT, with that reason.');
        for (const [file, re, reason] of JS_COLOUR_FN_EXEMPT) {
            assert.match(readFileSync(file, 'utf8'), re, `${file}'s colour-function exemption names a call that is gone — drop it (${reason})`);
        }
    });

    // ── named colours — the spelling with no digits at all (test audit, 7 Nov 2026) ──────────────
    // `color: darkorange` passed every check in this file: no `#`, no `rgb(`, no `oklch(`. None of the
    // app's stylesheets uses one today, so this is a plain ban rather than a ratchet.
    test('no stylesheet, app or guide, names a colour by keyword', () => {
        const offenders = [];
        for (const file of SHEETS) {
            const css = blankComments(readFileSync(file, 'utf8'));
            const prints = printRegions(css);
            for (const m of css.matchAll(NAMED)) {
                const at = declAnchor(css, m.index);
                if (prints.some(([s, e]) => at >= s && at < e)) continue;      // 4. paper
                const decl = declarationAt(css, at);
                const prop = decl.split(':')[0].trim().toLowerCase();
                if (prop.startsWith('--')) continue;                            // 1. the definition
                if (!COLOUR_PROP.test(prop)) continue;                          // a selector, a font, a name
                const declStart = css.lastIndexOf(decl, at);
                if (insideVar(decl, at - declStart)) continue;                  // 2. a fallback
                offenders.push(`${file}:${lineOf(css, at)}  ${decl.trim().slice(0, 90)}`);
            }
        }
        assert.deepEqual(offenders, [],
            'a named colour typed into a rule — define a token in :root and read it with var():\n  ' + offenders.join('\n  '));
    });

    test('every JS exemption is still a real file with a real reason', () => {
        for (const [file, reason] of JS_EXEMPT) {
            assert.ok(MODULES.includes(file), `${file} is exempted but no longer exists`);
            assert.ok(reason.length > 40 && / /.test(reason),
                `${file}'s exemption is a placeholder, not a reason`);
            assert.match(readFileSync(file, 'utf8'), HEX,
                `${file} no longer contains a hex literal — drop the exemption rather than leaving `
                + 'a licence nobody is using');
        }
    });

    // ── rgb() — the same rule, the other spelling (3 Nov 2026) ─────────────────────────────────
    // The full check that day found ~220 colours written as rgb()/rgba() that this file could not
    // see, because it only read `#…`. Most are pure white or black at some alpha, which is NEUTRAL —
    // the same as the `white`/`black` keywords the app already uses for highlight and shade — and is
    // not a colour choice. The rest are typed tints, nearly all one navy shadow (`rgba(0, 30, 60, …)`)
    // written out rule by rule. They are a RATCHET, not a pardon: each sheet may hold no more coloured
    // rgb() than it did, a sheet not listed may hold none, and a count that falls must come down here.
    test('no stylesheet, app or guide, adds a coloured rgb() literal — and the ones it held only go down', () => {
        const counts = /** @type {Record<string, number>} */ ({});
        const found = /** @type {Record<string, string[]>} */ ({});
        // A white overlay is neutral, unless a token names that very one (`--on-navy-*`): five sheets typed those out (Dec 2026).
        const plain = (/** @type {string} */ v) => v.split(/[\s,/]+/).map(Number).join(' ');
        const named = new Map([...readFileSync('shared.css', 'utf8').matchAll(/(--on-navy-[\w-]+):\s*rgba?\(([^)]*)\)/g)].map(m => [plain(m[2]), m[1]]));
        assert.ok(named.size >= 5, `premise: shared.css's on-navy whites were read (${named.size})`);
        const typed = /** @type {string[]} */ ([]);
        for (const file of SHEETS) {
            const css = blankComments(readFileSync(file, 'utf8'));
            const prints = printRegions(css);
            for (const m of css.matchAll(RGB)) {
                const token = named.get(plain(m[1].trim()));
                if (token && !declarationAt(css, m.index).trim().startsWith('--')) typed.push(`${file}:${lineOf(css, m.index)}  ${m[0]} is var(${token})`);
                if (NEUTRAL_RGB.test(m[1].trim())) continue;                    // white or black, any alpha
                const at = m.index;
                if (prints.some(([s, e]) => at >= s && at < e)) continue;      // 4. paper
                const decl = declarationAt(css, at);
                if (decl.split(':')[0].trim().startsWith('--')) continue;        // 1. the definition
                const declStart = css.lastIndexOf(decl, at);
                if (insideVar(decl, at - declStart)) continue;                  // 2. a fallback
                counts[file] = (counts[file] || 0) + 1;
                (found[file] ||= []).push(`${file}:${lineOf(css, at)}  ${m[0]}`);
            }
        }
        assert.deepEqual(typed, [], 'a white overlay on navy that has a name — write the token');
        const over = SHEETS.filter(f => (counts[f] || 0) > (RGB_BASELINE[f] || 0))
            .map(f => `${f}: ${counts[f]} coloured rgb() literals, ${RGB_BASELINE[f] || 0} allowed\n    ${found[f].join('\n    ')}`);
        assert.deepEqual(over, [],
            'a colour typed as rgb() stops tracking the token system exactly as a hex one does:\n  '
            + over.join('\n  ') + '\nRead a token — for a tint, `color-mix(in oklch, var(--token) N%, transparent)`.');
        const loose = Object.entries(RGB_BASELINE).filter(([f, n]) => (counts[f] || 0) < n)
            .map(([f, n]) => `${f}: holds ${counts[f] || 0}, baseline still says ${n}`);
        assert.deepEqual(loose, [], 'lower these baselines — a ratchet left loose banks the saving:\n  ' + loose.join('\n  '));
    });

    // ── oklch() — the palette's own spelling (test audit, 7 Nov 2026) ───────────────────────────
    // Every token in shared.css is written in oklch(), so a literal one in a rule is a token typed out
    // by hand, and this file could not see it: four sat in the App Notices archive. No ratchet here,
    // because there was nothing to ratchet from — outside a token definition there is none.
    test('no stylesheet, app or guide, types an oklch() colour into a rule, nor hsl(), hwb(), lab() or lch()', () => {
        const offenders = [];
        for (const file of SHEETS) {
            const css = blankComments(readFileSync(file, 'utf8'));
            const prints = printRegions(css);
            for (const m of css.matchAll(OKLCH)) {
                const at = m.index;
                if (prints.some(([s, e]) => at >= s && at < e)) continue;      // 4. paper
                const decl = declarationAt(css, at);
                if (decl.split(':')[0].trim().startsWith('--')) continue;        // 1. the definition
                const declStart = css.lastIndexOf(decl, at);
                if (insideVar(decl, at - declStart)) continue;                  // 2. a fallback
                offenders.push(`${file}:${lineOf(css, at)}  ${decl.trim().slice(0, 90)}`);
            }
        }
        assert.deepEqual(offenders, [],
            'a colour function typed into a rule — define a token in :root and read it with var():\n  ' + offenders.join('\n  '));
    });

    // ── Guard the guard ────────────────────────────────────────────────────────────────────────
    // Every assertion above passes if the extractor finds NOTHING, which is indistinguishable from
    // a stylesheet with no literals. These pin the machinery to literals that ARE there, so a
    // broken regex or an over-eager exemption fails loudly instead of reporting a clean sheet.
    test('the extractor and each exemption are demonstrably working', () => {
        assert.ok(SHEETS.length >= 14, `expected the app and guide stylesheets, found ${SHEETS.length}`);
        assert.ok(GUIDE_SHEETS.length >= 7, `expected the guide stylesheets among them, found ${GUIDE_SHEETS.join(', ')}`);
        // A guide palette is token definitions, and exemption 1 is what lets it pass: guide-shell.css holds
        // the guides' one palette (Nov 2026 — it was rangers-guide.css's own copy this read), with hex only
        // in its :root, so the extractor must see literals there and every one must be a definition.
        // A fresh copy of HEX: `matchAll` starts where the shared regex's lastIndex was left, and an
        // `assert.match` in an earlier test leaves it part-way through another file.
        const palette = blankComments(readFileSync('guide-shell.css', 'utf8'));
        const palettePrint = printRegions(palette);
        const onScreen = [...palette.matchAll(new RegExp(HEX.source, 'g'))].filter(m => !palettePrint.some(([s, e]) => (m.index ?? 0) >= s && (m.index ?? 0) < e));
        assert.ok(onScreen.length > 10 && onScreen.every(m => declarationAt(palette, m.index ?? 0).trim().startsWith('--')),
            'guide-shell.css: its on-screen colours should all be token definitions — the guide sheets are not being read as this file thinks');
        assert.ok(MODULES.length >= 40, `expected the root modules, found ${MODULES.length}`);

        // The whole shared sheet, its parts joined (STYLESHEET_PARTS, scripts/app-pages.mjs): the chevron tokens are
        // its own; the hex token definition below is a guide's palette.
        const shared = blankComments(sheetFiles('shared.css').map(f => readFileSync(f, 'utf8')).join('\n'));
        assert.ok(shared.search(HEX) >= 0, 'shared.css has literals (in token definitions) — the regex sees none');
        // The URL-encoded spelling is seen, and it is the chevron tokens' definitions that hold it.
        const urlDefs = [...shared.matchAll(URL_HEX)].filter(m => declarationAt(shared, declAnchor(shared, m.index)).trim().startsWith('--'));
        assert.ok(urlDefs.length >= 2, 'the URL-encoded extractor sees neither chevron token — data URIs would pass unread');
        assert.equal([...".a { background: url(\"data:image/svg+xml,%3Csvg stroke='%23ff0000'/%3E\") }".matchAll(URL_HEX)].length, 1,
            'the URL-encoded extractor misses a colour in a data URI');
        assert.equal([...'.a { color: oklch(50% 0.1 20deg); fill: hsl(10 50% 50%); stroke: color-mix(in oklch, var(--a) 5%, white) }'.matchAll(OKLCH)].length, 2,
            'the oklch() extractor sees nothing, or takes a mix for one');
        // Named colours: seen as a whole word, never inside a token name or a class, never `tan()`.
        assert.deepEqual([...'.a { color: darkorange; border: 1px solid Teal }'.matchAll(NAMED)].map(m => m[0]), ['darkorange', 'Teal']);
        assert.equal([...'.badge-red { color: var(--error-red); width: calc(tan(45deg) * 1px) }'.matchAll(NAMED)].length, 0,
            'the named-colour extractor reads a class, a token name or a maths function as a colour');
        assert.ok(COLOUR_PROP.test('border-left-color') && COLOUR_PROP.test('background') && !COLOUR_PROP.test('font-family'));
        assert.equal([..."p.style.color = 'rgb(200, 30, 30)'; el.style.background = `hsl(${h} 50% 40%)`".matchAll(JS_COLOUR_FN)].length, 2,
            'the JS colour-function extractor sees nothing');

        // 1 · a token definition is exempt, and is the reason a guide's palette passes at all.
        const guide = blankComments(readFileSync('guide-shell.css', 'utf8'));
        const defs = [...guide.matchAll(new RegExp(HEX.source, 'g'))]
            .filter(m => declarationAt(guide, m.index).trim().startsWith('--'));
        assert.ok(defs.length > 0, 'no token definition found — exemption 1 is not being exercised');

        // 2 · a var() fallback is exempt. index.css carries `var(--surface, #fff)`.
        assert.ok(insideVar('background: var(--surface, #fff)', 'background: var(--surface, '.length),
            'the var()-fallback detector no longer sees a fallback');
        assert.ok(!insideVar('background: #fff', 'background: '.length),
            'the var()-fallback detector calls a bare literal a fallback — everything would pass');

        // 3 · a mask channel is exempt, and only a mask channel.
        assert.match('-webkit-mask-image', /^(-webkit-)?mask(-image)?$/);
        assert.doesNotMatch('background-image', /^(-webkit-)?mask(-image)?$/);

        // rgb(): neutral is white or black only, and the extractor sees a tint.
        assert.match('255, 255, 255, 0.65', NEUTRAL_RGB);
        assert.match('0 0 0 / 0.12', NEUTRAL_RGB);
        assert.doesNotMatch('0, 30, 60, 0.05', NEUTRAL_RGB, 'the navy shadow tint is a COLOUR, not neutral');
        assert.doesNotMatch('255, 200, 0', NEUTRAL_RGB);
        assert.equal([...'a { box-shadow: 0 1px 2px rgba(0, 30, 60, 0.05) }'.matchAll(RGB)].length, 1,
            'the rgb() extractor sees nothing — every sheet would pass');

        // 4 · @media print is exempt, and the region ends where the block ends.
        const sample = '@media print { .a { color: #999; } }\n.b { color: #123456; }';
        const regions = printRegions(sample);
        assert.equal(regions.length, 1, 'the print-region finder found no block');
        const after = sample.indexOf('#123456');
        assert.ok(!regions.some(([s, e]) => after >= s && after < e),
            'the print region swallowed a rule outside it — every literal after a print block would pass');
    });
});
