// @lane hygiene
/**
 * page-visibility-parity.test.mjs — `hidden` must actually hide.
 * Run: node scripts/run-tests.mjs test/page-visibility-parity.test.mjs   (part of `npm run test:hygiene`)
 *
 * ── THE TRAP ────────────────────────────────────────────────────────────────────────────────────
 *
 * The `hidden` attribute works by a UA stylesheet rule of roughly `[hidden] { display: none }`.
 * That is an ATTRIBUTE selector at the lowest possible weight, so ANY author rule that sets
 * `display` on the same element out-specifies it — and the element renders in full while every
 * piece of code around it believes it is hidden.
 *
 * Nothing errors. Nothing warns. No behavioural test catches it, because the JS is correct: it set
 * `hidden = true` and the property really is true. It is visible only by looking at the page.
 *
 * This app has hit it at least twice — `index.css` carries a comment naming both:
 *
 *     "…is `display: flex`, so `nav.controls[hidden]` rendered in full. This is the same trap
 *      `.win-editor[hidden]` hit on the links page…"
 *
 * — and hit it a third time on the Overtime page, where the tab strip and a fixed bottom confirm
 * bar were both permanently on screen. Three occurrences of one defect, each found by eye, is the
 * point at which it earns a static guard rather than another comment.
 *
 * ── WHAT IS CHECKED ─────────────────────────────────────────────────────────────────────────────
 *
 * For every element in a served app page that carries the `hidden` attribute in the MARKUP, if any
 * stylesheet that page loads sets a non-`none` `display` on a selector matching it, that stylesheet
 * must also carry the companion `[hidden]` rule.
 *
 * Elements hidden by JS at runtime are checked too (v22.30). This file used to say they "cannot be
 * found statically", and that turned out to be true in general and false of the shape this app
 * actually uses: nearly every one is fetched by id into a const and then assigned `.hidden`, which
 * resolves mechanically. Measured at 41 elements. The trap is smaller than it was, not abolished —
 * three things still escape, and they are named rather than implied:
 *
 *   · an element reached by query selector, a loop variable, or a reference passed in from elsewhere;
 *   · a variable name bound to two different ids in one file, which is dropped as AMBIGUOUS rather
 *     than guessed at (`admin-app.js` binds `banner` twice, and guessing produced this contract's
 *     first false positive);
 *   · a `display` written into the element's own inline style, which nothing here reads.
 *
 * The false positives are worth recording, because both were in the CHECKER rather than the app and
 * a guard that cries wolf gets muted: the ambiguous-name one above, and `setsDisplay` matching a
 * selector anywhere in a rule head, so `.login-field label { display: block }` read as a display on
 * `.login-field`. It now requires the selector to be the rule's SUBJECT.
 *
 * ── AND THE OPPOSITE FAULT (v20.80) ─────────────────────────────────────────────────────────────
 *
 * The same file also guards hiding that works TOO well. Three pages hide their entire `.container`,
 * and their header with it, until `body.auth-ready` — so until their module graph has loaded
 * and run they are a blank navy screen with nothing on it, not even a burger. That is the intended
 * anti-flash behaviour doing exactly what it should and being indistinguishable from a broken page.
 *
 * So: a page that hides its whole shell must say something in the meantime. Derived from the CSS
 * rather than from a list, because a list is what falls behind — a fourth page that adopts the
 * pattern is caught the moment it does.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { GUIDE_PAGES, STYLESHEET_PARTS } from '../scripts/app-pages.mjs';

/** The whole sheet a file is part of, stripped (a sheet served as PARTS is one cascade, so a rule's [hidden]
 *  companion may sit in another part of it — the Link Designer's split, 19 Dec 2026). @param {string} file */
const wholeSheetOf = (file) => stripCss((Object.values(STYLESHEET_PARTS).find(p => p.includes(file)) ?? [file])
    .map(f => read(`./${f}`)).join('\n'));

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const read = (/** @type {string} */ f) => readFileSync(new URL(f, REPO_ROOT_URL), 'utf8');

// The guides come from scripts/app-pages.mjs (v24.52); every other page is still read from disk.
const GUIDES = new Set(GUIDE_PAGES.map(p => p.file));
const APP_PAGES = readdirSync(new URL('.', REPO_ROOT_URL))
    .filter(f => f.endsWith('.html') && !GUIDES.has(f)).sort();

/** Strip CSS comments so a selector discussed in prose is not read as a rule. */
const stripCss = (/** @type {string} */ s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ');
/** Strip HTML comments so example markup in a comment is not read as an element. */
const stripHtml = (/** @type {string} */ s) => s.replace(/<!--[\s\S]*?-->/g, ' ');

/** The stylesheets a page actually loads, in order. */
function stylesheetsFor(page) {
    const html = read(`./${page}`);
    return [...html.matchAll(/<link rel="stylesheet" href="\.?\/?([a-z-]+\.css)"/g)].map(m => m[1]);
}

/**
 * Every id and class on an element whose start tag carries a bare `hidden` attribute.
 * `hidden="until-found"` is deliberately included — it hides too.
 */
function hiddenSelectors(html) {
    /** @type {Set<string>} */
    const out = new Set();
    for (const tag of stripHtml(html).match(/<[a-z][^>]*>/g) || []) {
        if (!/\shidden(\s|>|=)/.test(tag)) continue;
        const id = tag.match(/\sid="([^"]+)"/);
        if (id) out.add(`#${id[1]}`);
        const cls = tag.match(/\sclass="([^"]+)"/);
        if (cls) for (const c of cls[1].trim().split(/\s+/)) out.add(`.${c}`);
    }
    return out;
}

/**
 * Does `css` set a NON-none display on a rule whose selector list contains exactly `selector`
 * (not merely as a substring — `.ot-tab` must not match `.ot-tabs`)?
 */
function setsDisplay(css, selector) {
    const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // The selector must be the rule's SUBJECT — the last compound in its own comma-separated part.
    // `.login-field label { display: block }` sets display on the LABEL; reading it as a display on
    // `.login-field` reported a hidden element as broken when nothing was wrong with it. Matching
    // the selector anywhere in the head is the looser reading and it is the wrong one.
    const subject = new RegExp(`(^|[\\s>+~])${esc}(?![\\w-])[^\\s>+~]*$`);
    for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
        const decl = m[2].match(/(^|;)\s*display\s*:\s*([a-z-]+)/i);
        if (!decl || decl[2].toLowerCase() === 'none') continue;
        for (const part of m[1].split(',')) {
            // Ignore an at-rule preamble (`@media …`) that the split can leave attached.
            const head = part.trim().replace(/^@[^{]*$/, '');
            if (head && subject.test(head)) return true;
        }
    }
    return false;
}

/** Does `css` carry a companion rule that restores hiding for this selector? */
function hasHiddenCompanion(css, selector) {
    const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`${esc}\\[hidden\\]`).test(css)
        // A page-wide `[hidden] { display: none !important }` covers everything on that sheet — but only a BARE
        // `[hidden]` selector is page-wide. `.pr-mast [hidden]` (shared-cards.css) covers the masthead alone, and
        // when a descendant one counted, deleting `.nav-notices-list[hidden]` or `.login-back[hidden]` stayed green.
        || /(^|[{},])\s*\[hidden\]\s*(?:,[^{}]*)?\{[^}]*display\s*:\s*none\s*!important/m.test(css);
}

test('the page and selector lists are not empty — guard the guard', () => {
    assert.ok(APP_PAGES.length >= 6);
    const anyHidden = APP_PAGES.some(p => hiddenSelectors(read(`./${p}`)).size > 0);
    assert.ok(anyHidden, 'no markup-hidden elements found at all — the extractor has stopped working');
});

/**
 * The ids a MODULE hides at runtime, resolved through `document.getElementById`.
 *
 * The header above says a JS-hidden element "cannot be found statically". That is true in general
 * and false of the shape this app actually uses: nearly every one is fetched by id into a const in
 * the same file and then assigned `.hidden`. 41 of them resolve this way, so the gap the guard
 * declared is mostly closable — measured, not assumed.
 *
 * What stays out of reach, and is left stated rather than half-covered: an element reached through
 * a query selector, a loop variable, or a reference passed in from another module.
 */
function runtimeHiddenIds() {
    /** @type {Map<string, Set<string>>} id → the files that hide it */
    const out = new Map();
    const add = (/** @type {string} */ id, /** @type {string} */ f) => {
        if (!out.has(id)) out.set(id, new Set());
        (out.get(id) || new Set()).add(f);
    };
    const files = readdirSync(new URL('.', REPO_ROOT_URL))
        .filter(f => f.endsWith('.js') && !f.endsWith('.test.mjs'));
    for (const f of files) {
        let src;
        try { src = read(`./${f}`); } catch { continue; }
        src = src.replace(/\/\*[\s\S]*?\*\//g, ' ');
        src = src.split('\n').map(l => l.replace(/\/\/.*$/, '')).join('\n');
        // A name bound to MORE THAN ONE id in the same file is AMBIGUOUS and is dropped.
        // Scoped names are reused — `admin-app.js` binds `banner` to `#unsavedBanner` in one IIFE
        // and to `#alBanner` in another — and a file-global first-wins map then attributes the
        // second one's `.hidden` to the first. That is not hypothetical: it is exactly what the
        // first cut of this contract reported, a false positive on an element toggled purely
        // through `style.display`. A guard that cries wolf gets muted, so ambiguity loses the
        // element rather than guessing at it.
        /** @type {Map<string, Set<string>>} name → the ids it is bound to */
        const bindings = new Map();
        for (const m of src.matchAll(/(?:const|let|var)\s+(\w+)\s*=\s*(?:\/\*\*[^*]*\*\/\s*)?\(?\s*document\.getElementById\(\s*['"]([\w-]+)['"]/g)) {
            if (!bindings.has(m[1])) bindings.set(m[1], new Set());
            (bindings.get(m[1]) || new Set()).add(m[2]);
        }
        for (const m of src.matchAll(/(\w+)\.hidden\s*=/g)) {
            const ids = bindings.get(m[1]);
            if (ids && ids.size === 1) add([...ids][0], f);
        }
        for (const m of src.matchAll(/document\.getElementById\(\s*['"]([\w-]+)['"]\s*\)\s*\.hidden\s*=/g)) {
            add(m[1], f);
        }
    }
    return out;
}

/** Every place an element's start tag can be written: the served pages, and the modules that
 *  inject markup as template literals. */
function markupSources() {
    const files = readdirSync(new URL('.', REPO_ROOT_URL))
        .filter(f => (f.endsWith('.html') && !GUIDES.has(f)) || (f.endsWith('.js') && !f.endsWith('.test.mjs')));
    /** @type {string[]} */
    const out = [];
    for (const f of files) {
        try { out.push(f.endsWith('.html') ? stripHtml(read(`./${f}`)) : read(`./${f}`)); } catch { /* unreadable */ }
    }
    return out;
}

test('the runtime-hidden extractor still finds elements — guard the guard', () => {
    assert.ok(runtimeHiddenIds().size >= 20,
        'the getElementById → .hidden extractor found almost nothing — it has stopped working, '
        + 'and this contract would then pass by looking at an empty list');
});

// The same rule as the markup contract below, for elements JS hides instead. The trap is
// identical and so is the silence: the code sets `hidden = true`, the property really is true,
// and an author `display` out-specifies the UA rule so the element stays on screen. No
// behavioural test can see it, because nothing is wrong with the behaviour.
//
// Every element is checked against EVERY app stylesheet rather than only the ones its own page
// loads, because a runtime-hidden element is often injected (the nav drawer, the forced-password
// overlay) and so has no page of its own to look up. That is deliberately the stricter reading:
// a shared component's rule lives in shared.css and reaches every page that loads it.
test('a JS-hidden element with a display rule also has its [hidden] companion', () => {
    const sheets = [...new Set(APP_PAGES.flatMap(stylesheetsFor))]
        .map(f => ({ file: f, css: stripCss(read(`./${f}`)) }));
    // Read and stripped ONCE, not once per hidden id: inside the loop this re-read every root page and
    // module for each of the ids, which was nearly all of the file's four seconds (20 Dec 2026).
    const sources = markupSources();
    /** @type {string[]} */
    const broken = [];
    for (const [id, files] of runtimeHiddenIds()) {
        // The element's own classes, where it IS in served markup — a class rule is the commoner
        // way this breaks, since ids rarely carry a display and classes usually do.
        /** @type {Set<string>} */
        const sels = new Set([`#${id}`]);
        // …from the served pages AND from the JS that INJECTS them. The nav drawer, the
        // forced-password overlay and the login overlay build their markup in template literals,
        // so an id-only lookup misses every class they carry — and the class is where a `display`
        // usually lives. Leaving the JS out is what let the first teeth-check pass with the
        // `.pwf-escape[hidden]` companion deleted.
        for (const src of sources) {
            const tag = src.match(new RegExp(`<[a-z][^>]*\\sid="${id}"[^>]*>`));
            const cls = tag && tag[0].match(/\sclass="([^"]+)"/);
            if (cls) for (const c of cls[1].trim().split(/\s+/)) sels.add(`.${c}`);
        }
        for (const sel of sels) {
            for (const { file, css } of sheets) {
                if (!setsDisplay(css, sel)) continue;
                if (hasHiddenCompanion(wholeSheetOf(file), sel)) continue;
                broken.push(`#${id} (hidden by ${[...files].join(', ')}): "${sel}" gets a display rule in `
                    + `${file} with no ${sel}[hidden] companion — it will render in full while the code `
                    + 'believes it is hidden');
            }
        }
    }
    assert.deepEqual(broken, [], `\n  ${broken.join('\n  ')}\n`);
});

/**
 * Hidden on screen and SHOWN ON PAPER, by design: its display rule is the print block's, and a `[hidden]` companion
 * would stop it printing. `.print-notice` is what Admin, Settings and Operations print instead of themselves
 * (shared-cards.css, "WHAT ADMIN, SETTINGS AND OPERATIONS PRINT"). Before the page-wide match was narrowed to a bare
 * `[hidden]`, `.pr-mast [hidden]` passed it by accident.
 */
const PRINT_ONLY = new Set(['.print-notice']);

test('a markup-hidden element with a display rule also has its [hidden] companion', () => {
    /** @type {string[]} */
    const broken = [];
    for (const page of APP_PAGES) {
        const html = read(`./${page}`);
        const sheets = stylesheetsFor(page).map(f => ({ file: f, css: stripCss(read(`./${f}`)) }));
        for (const sel of hiddenSelectors(html)) {
            for (const { file, css } of sheets) {
                if (!setsDisplay(css, sel) || PRINT_ONLY.has(sel)) continue;
                if (hasHiddenCompanion(wholeSheetOf(file), sel)) continue;
                broken.push(`${page}: "${sel}" gets a display rule in ${file} with no ${sel}[hidden] companion `
                    + '— the element will render in full while the code believes it is hidden');
            }
        }
    }
    assert.deepEqual(broken, [], `\n  ${broken.join('\n  ')}\n`);
});

// ── THE [hidden] RULE HAS TO WIN, NOT MERELY BE THERE (test audit, 22 Dec 2026) ─────────────────────────────────
//
// The two contracts above ask whether the text `<selector>[hidden]` appears in the sheet. That is satisfied by a rule
// that does not hide (`.login-back[hidden] { opacity: 0 }` passed) and by one too WEAK to beat the display it answers:
// `.nav-panel-bell[hidden]` loses to `body.satinnav .nav-panel-bell { display: grid }`, which is the header's own trap —
// an author `display` out-specifying the rule that hides — one layer up, and it passed too. So each hidden ELEMENT is
// read once more, as the cascade reads it: every rule that shows it must be answered by a rule on that element that
// declares `display: none` under `[hidden]` and is at least as specific (or `!important`, or the page-wide rule).
// Per element, not per selector: `.gen-sets-retry[hidden] !important` rightly answers `.btn-set { display }`.

/** A sheet's style rules, flat, each with the at-rules around it — a brace walker, enough for this repo's CSS.
 *  @param {string} css @param {string} file */
function styleRules(css, file) {
    const s = stripCss(css);
    /** @type {{ selector: string, body: string, at: string, file: string }[]} */ const out = [];
    /** @type {{ selector: string, start: number }[]} */ const open = [];
    let prelude = 0;
    for (let i = 0; i < s.length; i++) {
        if (s[i] === '{') { open.push({ selector: s.slice(prelude, i).trim(), start: i + 1 }); prelude = i + 1; }
        else if (s[i] === '}') {
            const b = open.pop();
            if (b && !b.selector.startsWith('@')) out.push({ selector: b.selector, body: s.slice(b.start, i), at: open.map(o => o.selector).join(' '), file });
            prelude = i + 1;
        } else if (s[i] === ';') prelude = i + 1;
    }
    return out;
}

/** A selector list split at its top-level commas. @param {string} list */
function selectorParts(list) {
    const out = []; let depth = 0, cur = '';
    for (const ch of list) {
        if (ch === '(') depth++;
        if (ch === ')') depth--;
        if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
    }
    return [...out, cur.trim()].filter(Boolean);
}

/** A selector's specificity as one comparable number: ids, then classes/attributes/pseudo-classes, then elements.
 *  `:where()` adds nothing; `:not()`, `:is()` and `:has()` add what is inside them. @param {string} sel */
function specificity(sel) {
    let s = sel.replace(/:where\((?:[^()]|\([^()]*\))*\)/g, '').replace(/:(?:not|is|has)\(/g, ' (');
    const ids = (s.match(/#[\w-]+/g) ?? []).length;
    const pseudoEls = (s.match(/::[\w-]+/g) ?? []).length;
    s = s.replace(/::[\w-]+/g, '');
    const classes = (s.match(/\.[\w-]+|\[[^\]]*\]|:[\w-]+/g) ?? []).length;
    const els = (s.replace(/#[\w-]+|\.[\w-]+|\[[^\]]*\]|:[\w-]+(?:\([^)]*\))?/g, ' ').match(/(?:^|[\s>+~(])[a-zA-Z][\w-]*/g) ?? []).length;
    return ids * 10_000 + classes * 100 + els + pseudoEls;
}

/**
 * The rules that would SHOW an element carrying `hidden`, each with nothing on that element strong enough to hide it.
 * @param {string[]} sels  the element's own id and classes, as selectors
 * @param {ReturnType<typeof styleRules>} sheetRules  every rule that can reach it
 * @returns {string[]} one line per unanswered rule; empty when `hidden` hides
 */
function shownWhileHidden(sels, sheetRules) {
    const own = new Set(sels);
    /** @type {{ part: string, weight: number, important: boolean, at: string, file: string }[]} */ const shows = [], hides = [];
    let pageWide = false;
    for (const r of sheetRules) {
        const d = /(?:^|;)\s*display\s*:\s*([a-z-]+)(\s*!important)?/i.exec(r.body);
        if (!d) continue;
        const none = d[1].toLowerCase() === 'none';
        for (const part of selectorParts(r.selector)) {
            if (part === '[hidden]' && none && d[2]) { pageWide = true; continue; }
            // The rule's SUBJECT: its last compound. It is about this element when every id and class it asks for is one
            // the element is written with (so `a.login-back` is about `.login-back`; `.bar.bar--open` is not about a
            // `.bar` that is not open) — and not when it styles a pseudo-element drawn ON it.
            const subject = subjectCompound(part);
            const positive = subject.replace(/:(?:not|is|has|where)\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/g, '');
            const asked = positive.match(/[#.][\w-]+/g) ?? [];
            if (!asked.length || !asked.every(a => own.has(a)) || /::|:(?:before|after)\b/.test(positive)) continue;
            const rule = { part, weight: specificity(part), important: !!d[2], at: r.at, file: r.file };
            // `[hidden]` on the element itself, and not inside a `:not()`, makes it a rule ABOUT being hidden.
            if (positive.includes('[hidden]')) { if (none) hides.push(rule); continue; }
            if (none || subject.includes(':not([hidden])')) continue;   // it hides, or it excuses itself from a hidden one
            shows.push(rule);
        }
    }
    return shows.filter(show => !(pageWide && !show.important) && !hides.some(hide =>
        // …wherever the show applies: a hide at the top level, in the screen block, or beside the show itself.
        (hide.at === '' || hide.at === '@media screen' || hide.at === show.at)
        && ((hide.important && !show.important) || (hide.important === show.important && hide.weight >= show.weight))))
        .map(show => `"${show.part}" (${show.file}${show.at ? `, ${show.at}` : ''}) sets a display that no [hidden] rule on ${sels.join(' ')} beats`);
}

/** A selector's last compound — what the rule is ABOUT — cut at the last combinator outside any brackets. @param {string} part */
function subjectCompound(part) {
    let depth = 0;
    for (let i = part.length - 1; i >= 0; i--) {
        if (part[i] === ')' || part[i] === ']') depth++;
        else if (part[i] === '(' || part[i] === '[') depth--;
        else if (depth === 0 && /[\s>+~]/.test(part[i])) return part.slice(i + 1);
    }
    return part;
}

/** The start tags in a piece of markup that carry `hidden` — written plainly, or by a template literal's own condition
 *  (`${back ? '' : ' hidden'}`, login-markup.js) — each as its id and classes. @param {string} markup */
function hiddenTags(markup) {
    /** @type {string[][]} */ const out = [];
    for (const tag of markup.match(/<[a-z][^<>`]*>/g) || []) {
        const bare = tag.replace(/="[^"]*"/g, '');   // the ATTRIBUTE, never the word inside a class list
        if (!/\shidden(\s|>|=)/.test(bare) && !/['"] hidden['"]/.test(bare)) continue;
        const id = tag.match(/\sid="([\w-]+)"/)?.[1];
        const classes = tag.match(/\sclass="([\w\s-]+)"/)?.[1].trim().split(/\s+/) ?? [];
        const sels = [...(id ? [`#${id}`] : []), ...classes.map(c => `.${c}`)];
        if (sels.length) out.push(sels);
    }
    return out;
}

test('the winning-rule reader has teeth — guard the guard', () => {
    const shown = (/** @type {string} */ css, sels = ['#bell', '.nav-bell']) => shownWhileHidden(sels, styleRules(css, 'fixture.css')).length;
    const show = 'body.satin .nav-bell { color: red; display: grid; }';
    assert.equal(shown(show), 1, 'a display with no [hidden] rule at all');
    assert.equal(shown(`${show} .nav-bell[hidden] { display: none; }`), 1, 'a [hidden] rule too weak to beat the display it answers');
    assert.equal(shown(`${show} body.satin .nav-bell[hidden] { opacity: 0; }`), 1, 'a [hidden] rule that does not hide');
    assert.equal(shown(`${show} body.satin .other[hidden] .nav-bell { display: none; }`), 1, 'a rule about a hidden ANCESTOR, not this element');
    assert.equal(shown(`${show} @media (min-width: 900px) { body.satin .nav-bell[hidden] { display: none; } }`), 1, 'a [hidden] rule that holds at some widths only');
    assert.equal(shown(`@media (min-width: 900px) { .nav-bell { display: flex; } }`), 1, 'the FIRST rule inside a media block is read');
    assert.equal(shown(`${show} body.satin .nav-bell[hidden] { display: none; }`), 0, 'as specific as the display: it hides');
    assert.equal(shown(`@media screen { ${show} body.satin .nav-bell[hidden] { display: none; } }`), 0, 'both in the screen block');
    assert.equal(shown(`${show} #bell[hidden] { display: none; }`), 0, 'the element\'s own id answers its class');
    assert.equal(shown(`${show} .nav-bell[hidden] { display: none !important; }`), 0, '!important beats any weight');
    assert.equal(shown(`${show} [hidden] { display: none !important; }`), 0, 'the page-wide rule');
    assert.equal(shown('body.satin .nav-bell:not([hidden]) { display: grid; }'), 0, 'a display that excuses itself from a hidden element');
    assert.equal(shown('.nav-bell-label { display: block; } .nav-bell span { display: inline; }'), 0, 'another element\'s display');
    assert.equal(shown('@media (pointer: coarse) { a.nav-bell { display: inline-flex; } } .nav-bell[hidden] { opacity: 0; }'), 1, 'a display on the element by its tag and class');
    assert.equal(shown('.nav-bell::after { display: block; } .nav-bell.is-open { display: grid; }'), 0, 'a pseudo-element, and a state it is not written in');
    assert.deepEqual(hiddenTags('<a class="x y"${on ? \'\' : \' hidden\'}> <p id="k" hidden> <i class="hidden z"> <b hidden>'), [['.x', '.y'], ['#k']],
        'hidden by a template\'s own condition, or plainly — and never by a CLASS called hidden');
});

test('…and on every hidden element, in markup or by script, the [hidden] rule is the one that wins', () => {
    /** @type {string[]} */ const broken = [];
    let elementsRead = 0;
    for (const page of APP_PAGES) {
        const sheetRules = stylesheetsFor(page).flatMap(f => styleRules(read(`./${f}`), f));
        for (const sels of hiddenTags(stripHtml(read(`./${page}`)))) {
            if (sels.some(sel => PRINT_ONLY.has(sel))) continue;
            elementsRead++;
            for (const line of shownWhileHidden(sels, sheetRules)) broken.push(`${page}: ${line}`);
        }
    }
    assert.ok(elementsRead >= 40, `only ${elementsRead} markup-hidden elements were read — the walk has stopped finding them`);

    // What a MODULE writes or hides has no page of its own (the drawer, the sign-in card, the forced-password overlay),
    // so it is read against every app sheet. First the tags a module writes already hidden — several have a class and
    // no id, so neither contract above ever read them (the sign-in card's Back link among them).
    const everyRule = [...new Set(APP_PAGES.flatMap(stylesheetsFor))].flatMap(f => styleRules(read(`./${f}`), f));
    const modules = readdirSync(new URL('.', REPO_ROOT_URL)).filter(f => f.endsWith('.js'));
    let written = 0;
    for (const f of modules) {
        for (const sels of hiddenTags(read(`./${f}`))) {
            written++;
            for (const line of shownWhileHidden(sels, everyRule)) broken.push(`${f}: ${line}`);
        }
    }
    assert.ok(written >= 8, `only ${written} hidden tags were read out of the modules that write markup`);

    const sources = markupSources();
    for (const [id, files] of runtimeHiddenIds()) {
        const sels = new Set([`#${id}`]);
        for (const src of sources) {
            const cls = src.match(new RegExp(`<[a-z][^>]*\\sid="${id}"[^>]*>`))?.[0].match(/\sclass="([^"]+)"/);
            if (cls) for (const c of cls[1].trim().split(/\s+/)) sels.add(`.${c}`);
        }
        for (const line of shownWhileHidden([...sels], everyRule)) broken.push(`#${id} (hidden by ${[...files].join(', ')}): ${line}`);
    }
    assert.deepEqual([...new Set(broken)], [], `\n  ${[...new Set(broken)].join('\n  ')}\n`);
});

test('the fixes that prompted this guard are still in place', () => {
    // Named individually so that removing one fails HERE, with its history attached, rather than
    // only inside the general sweep above where it would read as an anonymous regression.
    // Each rule is read from the file of its split sheet it now lives in (STYLESHEET_PARTS, scripts/app-pages.mjs).
    assert.match(stripCss(read('./index-loading.css')), /#calendarControls\[hidden\]/,
        'the calendar controls fix (nav.controls rendered in full behind display:flex)');
});


// ── A page that hides its whole shell must say something meanwhile (v20.80) ─────────────────────

/** Pages whose own stylesheets hide `.container` until a class arrives. */
function pagesHidingTheirShell() {
    return APP_PAGES.filter(page => stylesheetsFor(page).some(css => {
        const c = stripCss(read(css));
        // The pattern: `.container { … display: none … }` with a `body.<class> .container` rule
        // restoring it. Matching the pair rather than the bare `display:none` keeps this away from
        // an unrelated container that is hidden for good.
        return /\.container\s*\{[^}]*display\s*:\s*none/.test(c) &&
               /body\.[\w-]+\s+\.container\s*\{[^}]*display\s*:/.test(c);
    }));
}

test('the shell-hiding page list is not empty — guard the guard', () => {
    // If the CSS pattern is ever reworded, this fails loudly rather than passing over zero pages,
    // which is the failure mode every derived-list guard in this repo has had to learn.
    assert.ok(pagesHidingTheirShell().length >= 3,
        `expected at least the three known shell-hiding pages, found ${JSON.stringify(pagesHidingTheirShell())}`);
});

test('every page that hides its whole shell carries a boot placeholder', () => {
    for (const page of pagesHidingTheirShell()) {
        const html = stripHtml(read(page));
        assert.ok(/id="bootPlaceholder"/.test(html),
            `${page} hides .container until a class arrives, so it is a BLANK page until its JS ` +
            `runs — measured at 622ms locally with no network, and seconds on a phone. It needs ` +
            `the #bootPlaceholder block (see shared.css .boot-placeholder).`);
        // Outside `.container`, or it would be hidden by the very rule it exists to cover.
        const before = html.slice(0, html.indexOf('id="bootPlaceholder"'));
        assert.ok(!/<main[^>]*class="[^"]*container/.test(before),
            `${page}'s boot placeholder is inside .container, where the hide rule reaches it — it ` +
            `would never be seen, and nothing would say so.`);
    }
});

test('the placeholder is removed by CSS, not by a coordinator', () => {
    // The point of the whole thing is that it survives a page whose JS never arrives. If clearing it
    // ever became a JS call, the one case it was built for would be the one case it fails.
    const shared = stripCss(read('shared-login.css'));   // shared.css's sign-in card file
    assert.ok(/body\.auth-ready\s+\.boot-placeholder\s*\{[^}]*display\s*:\s*none/.test(shared),
        'shared.css no longer hides .boot-placeholder on auth-ready');
    // EVERY module, not the three coordinators by name: page-start.js starts all three pages, and a line there that
    // cleared the placeholder passed a list that did not name it (test audit, 22 Dec 2026).
    const modules = readdirSync(new URL('.', REPO_ROOT_URL)).filter(f => f.endsWith('.js'));
    for (const known of ['admin-app.js', 'operations-app.js', 'link-designer-app.js', 'page-start.js']) {
        assert.ok(modules.includes(known), `premise: ${known} is among the modules read`);
    }
    for (const f of modules) {
        assert.ok(!/bootPlaceholder|boot-placeholder/.test(read(f)),
            `${f} touches #bootPlaceholder — it must be pure CSS in both directions, or a ` +
            `coordinator that never finishes strands it`);
    }
});

// THE CALENDAR'S WORKSPACE GATE (calendar-lock-slot.js → `setWorkspaceHidden`) hides each of `WORKSPACE_IDS` behind a
// sign-in card, and index.css's `[hidden]` list is the only layer that makes it stick (three carry an inline `display`).
// The two lists are written separately, so an id added to one and not the other leaves a workspace part on screen behind
// the card — over a re-lock, still holding what the grant drew. Each id has its `!important` rule, and nothing more.
test('every id the Calendar\'s workspace gate hides has its [hidden] rule in index.css, and the list has no stragglers', () => {
    const ids = JSON.parse((/const WORKSPACE_IDS = (\[[^\]]*\]);/.exec(read('calendar-lock-slot.js'))?.[1] ?? '[]').replace(/'/g, '"'));
    assert.ok(ids.length >= 6, 'premise: WORKSPACE_IDS was found in calendar-lock-slot.js');
    const block = /((?:#[A-Za-z]+\[hidden\],?\s*)+)\{ display: none !important; \}/.exec(
        read('index-loading.css').slice(read('index-loading.css').indexOf('The workspace gate has to BEAT')))?.[1] ?? '';
    const css = [...block.matchAll(/#([A-Za-z]+)\[hidden\]/g)].map(m => m[1]);
    assert.deepEqual([...css].sort(), [...ids].sort(), 'WORKSPACE_IDS and index.css\'s workspace [hidden] list disagree');
});
