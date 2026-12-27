// @lane hygiene
/**
 * page-css-parity.test.mjs — a page may only use classes its OWN stylesheets define (v20.09).
 *
 * `settings.html` carried `<p class="card-explainer">` for nine releases, a class defined in paycalc.css, which it does not
 * load: the card's one explanatory paragraph was drawn at the browser's own size and colour. An absent class throws nothing
 * and fails no behavioural test, and a first reference picture calls whatever it finds correct.
 *
 * WHY ONLY BORROWING ACROSS PAGES, NOT "EVERY CLASS EXISTS": state classes are added by JS and some classes are hooks with
 * no styling, so that would need an allowlist long enough to hide the case that matters. A class defined in exactly one
 * PAGE-SPECIFIC sheet and used by a page that does not load it is always a mistake: either the class belongs in shared.css,
 * or the markup on the other page.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pageStylesheets, APP_PAGES, sheetFiles } from '../scripts/app-pages.mjs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

/** Every app page and the page-specific stylesheet it loads — scripts/app-pages.mjs (v24.52). `shared.css` is universal. */
const PAGES = pageStylesheets();

const read = (/** @type {string} */ f) => readFileSync(new URL(f, REPO_ROOT_URL), 'utf8');
/** A stylesheet whole: every file it is served as, joined (STYLESHEET_PARTS, scripts/app-pages.mjs). */
const readSheet = (/** @type {string} */ sheet) => sheetFiles(sheet).map(read).join('\n');

/** Strip comments so a class named only in prose is not read as a definition or a use. */
const stripCss  = (/** @type {string} */ s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ');
const stripHtml = (/** @type {string} */ s) => s.replace(/<!--[\s\S]*?-->/g, ' ');

/**
 * Every class SELECTOR a stylesheet defines. Deliberately includes classes inside media queries and
 * compound selectors — a rule that only applies at one breakpoint is still a definition, and the
 * bug is about the file being absent entirely, not about which rules within it match.
 * @param {string} css
 * @returns {Set<string>}
 */
function definedClasses(css) {
    const out = new Set();
    // Selector text only: everything before a `{`, so a class-looking token inside a declaration
    // value (a url, a content string) is never mistaken for a definition.
    for (const m of stripCss(css).matchAll(/([^{}]*)\{/g)) {
        for (const c of m[1].matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) out.add(c[1]);
    }
    return out;
}

/**
 * Every class a page's static markup APPLIES. Only `class` attributes — classes a page's JS
 * adds at runtime are out of scope here (they are the general problem this test declines to solve).
 *
 * EVERY SPELLING A BROWSER READS (test audit, 22 Dec 2026): the attribute was looked for as ` class="…"`
 * alone, so a borrowed class written `class='…'`, unquoted, as `CLASS=` or hard against the attribute before
 * it was applied by the browser and never seen here. `data-class` and the like are not the attribute.
 * @param {string} html
 * @returns {Set<string>}
 */
function usedClasses(html) {
    const out = new Set();
    for (const m of stripHtml(html).matchAll(/(?<![\w-])class\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) {
        for (const c of (m[1] ?? m[2] ?? m[3]).split(/\s+/)) if (c) out.add(c);
    }
    return out;
}

const SHARED = definedClasses(readSheet('shared.css'));
/** @type {Record<string, Set<string>>} */
const PAGE_CSS = {};
for (const css of Object.values(PAGES)) PAGE_CSS[css] = definedClasses(readSheet(css));
/** Another page's stylesheet a page ALSO loads, by decision (`alsoCss` in scripts/app-pages.mjs) — the Links Selector
 *  draws the Calendar's grid with index.css. Its classes count as loaded for that page alone. @type {Record<string, Set<string>>} */
const ALSO = Object.fromEntries(APP_PAGES.map(p => [p.file, new Set((p.alsoCss ?? []).flatMap(c => [...definedClasses(readSheet(c))]))]));

test('no page uses a class defined only in ANOTHER page\'s stylesheet', () => {
    /** @type {string[]} */
    const problems = [];

    for (const [html, ownCss] of Object.entries(PAGES)) {
        const used = usedClasses(read(html));
        for (const cls of used) {
            if (SHARED.has(cls) || PAGE_CSS[ownCss].has(cls) || ALSO[html]?.has(cls)) continue;
            // Not defined anywhere this page loads. Is it defined in some OTHER page's CSS?
            const elsewhere = Object.entries(PAGE_CSS)
                .filter(([css, set]) => css !== ownCss && set.has(cls))
                .map(([css]) => css);
            if (elsewhere.length) {
                problems.push(
                    `${html} uses ".${cls}", which is defined only in ${elsewhere.join(' + ')} — a ` +
                    `file it does not load. It renders unstyled and nothing errors. Move the rule to ` +
                    `shared.css, or move the markup.`);
            }
        }
    }

    assert.deepEqual(problems, [], '\n' + problems.join('\n'));
});

// GUARD THE GUARD. Every assertion above is a `continue` away from vacuous: an extraction bug that
// returned no definitions would pass the moment nothing was "defined elsewhere" either, and an
// extraction bug that returned no USES would pass unconditionally. Both are pinned with figures
// loose enough not to churn and tight enough to catch an empty set.
test('the extraction actually found selectors and classes', () => {
    assert.ok(SHARED.size > 120, `shared.css yielded only ${SHARED.size} classes — the selector scan is broken`);
    for (const [css, set] of Object.entries(PAGE_CSS)) {
        // A page that also loads another page's sheet by decision (`alsoCss`) keeps only a few rules of its own — the Links
        // Selector's is a handful on top of index.css — so its floor is "not empty", not "a page's worth".
        const small = APP_PAGES.some(p => p.css === css && (p.alsoCss ?? []).length);
        assert.ok(set.size > (small ? 2 : 10), `${css} yielded only ${set.size} classes`);
    }
    for (const html of Object.keys(PAGES)) {
        assert.ok(usedClasses(read(html)).size > 20, `${html} yielded too few used classes`);
    }
    // Each spelling of the attribute is read, and a look-alike is not.
    assert.deepEqual([...usedClasses('<p class="a b"><p class=\'c\'><p class=d><p id="x"class="e"><p CLASS="f"><p data-class="g">')],
        ['a', 'b', 'c', 'd', 'e', 'f']);
    // And the fixed bug, named: settings.html really does use it, and shared.css really defines it.
    assert.ok(usedClasses(read('./settings.html')).has('card-explainer'),
        'settings.html no longer uses .card-explainer — if the markup went, this sentinel should too');
    assert.ok(SHARED.has('card-explainer'),
        '.card-explainer must live in shared.css: paycalc.html and settings.html both use it');
});
