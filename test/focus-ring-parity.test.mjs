// @lane hygiene
/**
 * focus-ring-parity.test.mjs — the focus indicator is the app's only INVISIBLE design system.
 *
 * WHY THIS FILE EXISTS. Every other visual convention in the app has something watching it: the
 * card headers have card-header-parity, the palettes have guide-colour-parity, page composition has
 * the visual baselines. Focus rings have nothing, and they are the one treatment none of those
 * could ever catch — a focus ring is only drawn while a keyboard user is on the element, so it is
 * absent from every screenshot, and axe cannot evaluate indicator quality (it has no rule for it).
 * That combination is why the recipes drifted into ~80 hand-written literals across seven
 * stylesheets, and why two Tab-reachable inputs sat with `outline: none` and nothing in its place
 * without anyone noticing.
 *
 * Two contracts, both static (part of test:hygiene, no browser needed):
 *   1. The recipes come from the tokens, so retuning focus is a one-line change rather than a sweep.
 *   2. A focus rule keeps its outline (a shadow ring alone vanishes in Windows High Contrast) — you can never Tab onto an
 *      element in this app and have no idea where you are.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { APP_PAGES, appStylesheetFiles } from '../scripts/app-pages.mjs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const read = (f) => readFileSync(new URL(f, REPO_ROOT_URL), 'utf8');

/** shared.css and every app page's stylesheet, every file of each, so the tokens are in scope — from
 *  scripts/app-pages.mjs (v25.21: a hand-written seven missed overtime, trains and newlink). */
const APP_CSS = appStylesheetFiles();
/** …and every other, the guides' above all: they name no token of shared.css, and the second contract is theirs too. */
const ALL_CSS = [...APP_CSS, ...readdirSync(REPO_ROOT_URL).filter(f => f.endsWith('.css') && !APP_CSS.includes(f))];

/** shared.css defines the tokens; matching the literal there is the definition, not a use. */
const TOKEN_DEFS = /--focus-(ring|outline|outline-gold|outline-light): [^;]+;/g;

// ── 1. The recipes live in tokens ───────────────────────────────────────────────────────────────
test('no app stylesheet hardcodes a focus recipe that has a token', () => {
    /** Each literal and the token that replaces it. */
    const RECIPES = [
        ['box-shadow: 0 0 0 4px var(--focus-ring-color)', '--focus-ring'],
        ['outline: 2px solid var(--primary-blue)',        '--focus-outline'],
        ['outline: 2px solid var(--accent-gold)',         '--focus-outline-gold'],
        ['outline: 2px solid rgba(255, 255, 255, 0.85)',  '--focus-outline-light'],
    ];
    const offenders = [];
    for (const file of APP_CSS) {
        // Strip the :root definitions first — they are the one legitimate home for the literals.
        const src = read(file).replace(TOKEN_DEFS, '');
        src.split('\n').forEach((line, i) => {
            for (const [literal, token] of RECIPES) {
                if (line.includes(literal)) offenders.push(`${file}:${i + 1} → use var(${token})`);
            }
        });
    }
    assert.deepEqual(offenders, [],
        'hardcoded focus recipes — retuning focus should be one token edit, not a sweep of every stylesheet');
    // NOR IN A COLOUR NO TOKEN NAMES: the Calendar's two "try again"s drew theirs in the error's red (28 Dec 2026).
    const ownColour = (/** @type {string} */ css) => [...css.replace(/\/\*[\s\S]*?\*\//g, '')
        .matchAll(/([^{}]*:focus[^{}]*)\{(?:[^}]*[\s;])?outline:\s*[^;}]*var\(--(?!focus-)[^}]*\}/g)].map(m => m[1].trim());
    assert.deepEqual(APP_CSS.flatMap(file => ownColour(read(file)).map(sel => `${file} → ${sel}`)), [], 'a focus ring in a colour of its own');
    assert.deepEqual(ownColour('.x:focus-visible { outline: 2px solid var(--error-banner); } .y:focus-visible { outline: var(--focus-outline); }'), ['.x:focus-visible'], 'the check sees one');
});

// The focus tokens are defined exactly once, in shared.css: css-scale-parity.test.mjs → "each token family
// … is defined once", one table for the four families (the hygiene audit's M2, 20 Dec 2026).

// ── 2. Nothing focusable is left without an indicator ───────────────────────────────────────────
// `outline: none` inside a :focus / :focus-visible rule is how a focus indicator disappears. It is
// legitimate ONLY when another element wears the indicator or when the element is not
// a Tab stop at all. Both exemptions are named below, so a NEW suppression has to be argued for
// rather than merely typed.
// EXACT SELECTORS, one per entry, compared with each selector of a rule's list (test audit, 7 Nov
// 2026). These were substrings, so `.lb-content .picker-opt:focus-visible { outline: none }` — a
// real Tab stop inside every overlay panel — matched '.lb-content' and passed the whole lane.
const NO_INDICATOR_EXEMPT = [
    // Programmatically focused panel wrapper — never a Tab target (see overlay.js).
    '.lb-content:focus',
    '.lb-content:focus-visible',
    // The PDF viewer's panel (newlink.html): the same programmatically focused wrapper, tabindex="-1".
    '.pdf-viewer-panel:focus',
    '.pdf-viewer-panel:focus-visible',
    // New CEA Link's weeks: focused by an arrival from elsewhere, tabindex="-1"; its scrolling frame is the Tab stop, with a ring.
    '#nlWeeksPanel .nl-weeks-one:focus',
    // #hourlyRate is the only .pfx--readonly field and carries tabindex="-1".
    '.pfx--readonly input:not([type="checkbox"]):not([type="radio"]):focus',
    // The option ROWS carry the ring (`:has(input:focus-visible)` on the row) because the row is
    // what is being chosen; the app-drawn box inside (shared.css, v23.50) would otherwise draw a
    // second ring 10px away. Each of these is a Tab stop with a visible indicator — on the row.
    '.bp-mode-opt input[type="radio"]:focus-visible',
    '.hpp-mode-opt input[type="radio"]:focus-visible',
    // The new design (links-selector.css, its own since v29.19): the Links Selector's two pickers are ROWS, and the row carries
    // the ring (`.sp-choice > .control-group--stacked:has(.fieldpick:focus-visible)`), as the option rows above.
    '#selectorControls .fieldpick:focus-visible',
    // Settings' work email from 381px: the ROW is the field (its "@chilternrailways.co.uk" inside it), so the row wears
    // the outline and the ring (`.contact-email-row:has(.contact-email-input:focus-visible)`, settings.css), as above.
    '.contact-email-row > .contact-email-input:focus-visible',
    // The FIP guide's country search: its edge and ring, and in a forced-colours theme its outline again (asserted below).
    '.cf-input:focus-visible',
];

/** A selector list split at its top-level commas — not the ones inside `:not(…)` or `[…]`. */
function selectorList(/** @type {string} */ selector) {
    const out = [];
    let depth = 0, start = 0;
    for (let i = 0; i < selector.length; i++) {
        const c = selector[i];
        if (c === '(' || c === '[') depth++;
        else if (c === ')' || c === ']') depth--;
        else if (c === ',' && depth === 0) { out.push(selector.slice(start, i).trim()); start = i + 1; }
    }
    out.push(selector.slice(start).trim());
    return out.filter(Boolean);
}

/** The ways an outline is taken away. `none` and `0` always were; a transparent colour, a zero
 *  width and a `none` style draw exactly as little and passed until the test audit (7 Nov 2026). */
const REMOVES_OUTLINE = [
    /(?:^|[\s;])outline:\s*(?:none|0(?:px|em|rem)?)\b/,
    /(?:^|[\s;])outline:[^;]*\btransparent\b/,
    /(?:^|[\s;])outline-width:\s*0(?:px|em|rem)?\s*(?:!important\s*)?(?:;|$)/,
    /(?:^|[\s;])outline-style:\s*none\b/,
    /(?:^|[\s;])outline-color:\s*transparent\b/,
];

/**
 * Every `:focus` rule in one stylesheet, and the ones that take the outline away and put nothing
 * visible back. Comments are blanked first, keeping line breaks, so a rule's explanation cannot
 * read as its declaration and the line numbers still point at the source.
 * @param {string} css
 */
function focusSuppressions(css) {
    const blank = (/** @type {string} */ c) => c.replace(/[^\n]/g, ' ');
    // PAPER HAS NO FOCUS: a print block is blanked with the comments (one level of rules, all a print block holds).
    const src = css.replace(/\/\*[\s\S]*?\*\//g, blank).replace(/@media print[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, blank);
    /** @type {string[]} */ const offenders = [];
    /** @type {Set<string>} */ const exemptUsed = new Set();
    let rules = 0;
    // Every rule whose selector mentions :focus, captured with its declaration block.
    for (const m of src.matchAll(/([^{}]*:focus(?:-visible)?[^{}]*)\{([^}]*)\}/g)) {
        rules++;
        // After any `;`: a statement or a nested rule's parent declarations can sit before the selector.
        const selector = (m[1].split(';').pop() ?? '').trim().replace(/\s+/g, ' ');
        const body = m[2];
        if (!REMOVES_OUTLINE.some(re => re.test(body))) continue;                     // outline intact
        // A SHADOW RING DOES NOT REPLACE IT (22 Dec 2026): Windows High Contrast draws no shadow, so the roster review's time
        // boxes showed no focus there. Keep the outline; a shadow may sit beside it.
        const notExempt = selectorList(selector).filter(s => !NO_INDICATOR_EXEMPT.includes(s));
        selectorList(selector).filter(s => NO_INDICATOR_EXEMPT.includes(s)).forEach(s => exemptUsed.add(s));
        if (!notExempt.length) continue;
        const line = src.slice(0, m.index).split('\n').length;
        offenders.push(`${line} ${notExempt.join(', ')}`);
    }
    return { rules, offenders, exemptUsed };
}

/** Each stylesheet's scan, run once and shared by the two tests below (the hygiene audit's C3,
 *  20 Dec 2026: each ran the whole scan itself, about 0.8s apiece). @type {Map<string, ReturnType<typeof focusSuppressions>>} */
const SCANS = new Map();
const scanOf = (/** @type {string} */ file) => {
    if (!SCANS.has(file)) SCANS.set(file, focusSuppressions(read(file)));
    return /** @type {ReturnType<typeof focusSuppressions>} */ (SCANS.get(file));
};

test('a focus rule keeps its outline: a shadow in its place is nothing in Windows High Contrast', () => {
    const offenders = [];
    for (const file of ALL_CSS) {
        for (const o of scanOf(file).offenders) offenders.push(`${file}:${o}`);
    }
    assert.deepEqual(offenders, [],
        'focus rules that leave no visible indicator — if the element is not a Tab stop, add it to NO_INDICATOR_EXEMPT with the reason');
});

// ── Guard the guard (test audit, 7 Nov 2026) ────────────────────────────────────────────────────
// Every assertion above passes if the scan finds no rules at all, which is indistinguishable from
// stylesheets with nothing wrong in them. So: the scan reads the rules that are there, every
// exemption still names a real rule, and each way of removing an outline is seen.
test('the scan finds the focus rules, every exemption is in use, and each removal is seen', () => {
    let rules = 0;
    const used = new Set();
    for (const file of ALL_CSS) {
        const r = scanOf(file);
        rules += r.rules;
        r.exemptUsed.forEach(s => used.add(s));
    }
    assert.ok(rules >= 90 && ALL_CSS.includes('guide-shell.css'), `only ${rules} :focus rules found across ${ALL_CSS.length} stylesheets — the scan is wrong`);
    assert.match(read('fip-guide.css'), /@media \(forced-colors: active\) \{ \.cf-input:focus-visible \{ outline: 2px solid Highlight/);
    assert.deepEqual(NO_INDICATOR_EXEMPT.filter(s => !used.has(s)), [],
        'an exemption that names no rule any more would excuse the next rule written with that selector — drop it');

    const caught = (/** @type {string} */ css) => focusSuppressions(css).offenders.length;
    assert.equal(caught('.x:focus-visible { outline: none; }'), 1);
    assert.equal(caught('.x:focus-visible { outline: 0px; }'), 1);
    assert.equal(caught('.x:focus-visible { outline: 2px solid transparent; }'), 1);
    assert.equal(caught('.x:focus-visible { outline-width: 0; }'), 1);
    assert.equal(caught('.x:focus-visible { outline-style: none; }'), 1);
    assert.equal(caught('.x:focus-visible { outline-color: transparent; }'), 1);
    assert.equal(caught('.lb-content .picker-opt:focus-visible { outline: none; }'), 1,
        'an exemption is a selector, not a substring');
    assert.equal(caught('.lb-content:focus, .x:focus { outline: none; }'), 1,
        'an exempt selector does not excuse the rest of its list');
    assert.equal(caught('.lb-content:focus, .lb-content:focus-visible { outline: none; }'), 0);
    assert.equal(caught('.x:focus-visible { outline: none; box-shadow: var(--focus-ring); }'), 1, 'High Contrast draws no shadow');
    assert.equal(caught('.x:focus-visible { outline: var(--focus-outline); outline-offset: 2px; }'), 0);
    assert.equal(caught('.x:focus-visible { /* not outline: none */ outline: var(--focus-outline); }'), 0);
});

// ── 3. A control on a NAVY surface never wears the navy ring (desktop audit, Nov 2026) ─────────────
// The fallback ring is `--focus-outline` — navy — so a control on navy with no rule of its own is a
// Tab stop with no visible indicator (1:1). Each control the shared code draws on a dark ground must name
// a ring drawn for one. A static floor beside the e2e (satin-pages.spec.js → "every focus ring stands out
// from its surface"), which reads the computed ring: this one names the rule, that one proves it wins.
test('the controls on a navy surface name a ring drawn for one', () => {
    /** @type {Record<string, string[]>} each stylesheet → the focus selectors on navy that it owns */
    const ON_NAVY = {
        'shared-header.css': ['.app-icon:focus-visible'],
        // The occasion cards, the only pop-ups still on a dark ground.
        'index-panels.css': ['.notice-lb-content--season :is(.lb-close, .btn-action, .notice-main a):focus-visible'],
    };
    const wrong = [];
    for (const [file, selectors] of Object.entries(ON_NAVY)) {
        const src = read(file).replace(/\/\*[\s\S]*?\*\//g, ' ');
        /** @type {Record<string, string>} */ const ring = {};
        for (const m of src.matchAll(/([^{}]*:focus-visible[^{}]*)\{([^}]*)\}/g)) {
            for (const s of selectorList((m[1].split(';').pop() ?? '').trim().replace(/\s+/g, ' '))) {
                const o = /(?:^|[\s;])outline:\s*([^;]+)/.exec(m[2])?.[1].trim();
                if (o) ring[s] = o;
            }
        }
        wrong.push(...selectors.filter(s => !/^var\(--focus-outline-(?:gold|light)\)$/.test(ring[s] ?? ''))
            .map(s => `${file}: ${s} → ${ring[s] ?? 'no rule: the navy fallback'}`));
    }
    assert.deepEqual(wrong, [], 'a control on navy needs --focus-outline-gold or --focus-outline-light');
});

// ── 4. An outline in a BASE rule is a focus decision too (whole-app fix, 10 Nov 2026) ────────────────
// Every scan above reads focus rules. An `outline` written on an element's own rule is drawn whether or
// not it is focused — and at the specificity of its class it can outrank the shared fallback ring, so a
// keyboard landing on it changes nothing on screen (the Link Designer armed brush chip, css-links-paycalc-2). So a
// selector whose base rule sets an outline must have a focus rule of its own, which shows its author
// decided what focus looks like on it — or be named here as a decoration that is never a Tab stop.
/** @type {Record<string, string>} selector → why it is not a Tab stop */
const BASE_OUTLINE_DECORATIONS = {
    '.card.is-drop-target': 'an upload card while a file is held over it (file-drop.js): a card, never a Tab stop; inside its edge, so nothing moves',
    '.calendar-day.dd-open-day': 'the day the day panel is about (index-panels.css): no Tab reaches the month behind it, and its ring IS `.calendar-day:focus-visible`\'s',
    'body:has(> #dayDetailLightbox.lb-sheet.open) .calendar-day.dd-open-day': 'the day a phone sheet is about, under the open modal (29 Nov 2026): no Tab reaches it while the sheet is up, and its ring IS `.calendar-day:focus-visible`\'s',
    'body.card-page :is(.type-pill-btn, .other-flavour-btn, .roster-entry-pill):disabled': 'a kind the day cannot take (shared-header.css): its dashed edge a decoration — a disabled button is never a Tab stop',
    '.ddc-badge': 'Satin\'s day sheet (index-panels.css): its shift pill, a <span> as above, its outline taken off (outline: 0)',
    '.ddm-chip': 'Satin\'s day sheet (index-panels.css): its marker chip, a <span> as above, its outline taken off (outline: 0)',
    '.cmp-table thead th.cmp-chosen': 'Compare\'s column head for the proposal you chose, in a forced-colours theme (links-selector.css): a <th>, never a Tab stop; the outline is how High Contrast tells it from the others',
    '.cmp-table thead th.cmp-mine': 'With mine\'s column head for your own roster, in a forced-colours theme (links-selector.css): a <th>, never a Tab stop; dashed, so it differs from the proposal\'s',
    '.yr-day.yr-today': 'today\'s square in the Year view, in a forced-colours theme (links-selector.css): a <td>, never a Tab stop (the month\'s name above it is the link)',
    '.pdf-viewer-page': 'the PDF viewer\'s page (newlink.css): a <div role="group"> holding a canvas (pdf-viewer.js), no tabindex, never a Tab stop; its hairline the sunken ground\'s edge round a navy title slide',
};

/**
 * Every selector whose base rule sets an outline (`outline`, `-style`, `-width` or `-color`; an offset
 * alone draws nothing), and the base forms of every focus selector (`:focus`, `:focus-visible` and
 * `:focus-within` taken out), across the given stylesheets. Comments are blanked as above.
 * @param {Record<string, string>} sheets file → its CSS
 */
function baseOutlines(sheets) {
    /** @type {{ file: string, line: number, selector: string }[]} */ const found = [];
    /** @type {Set<string>} */ const focusBases = new Set();
    for (const [file, css] of Object.entries(sheets)) {
        const src = css.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));
        for (const m of src.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
            const selector = (m[1].split(';').pop() ?? '').trim().replace(/\s+/g, ' ');
            if (!selector || selector.startsWith('@')) continue;
            const outlined = /(?:^|[\s;])outline(?:-style|-width|-color)?\s*:/.test(m[2]);
            for (const s of selectorList(selector)) {
                if (/:focus/.test(s)) { focusBases.add(s.replace(/:focus(?:-visible|-within)?/g, '')); continue; }
                if (outlined) found.push({ file, line: src.slice(0, m.index + m[0].indexOf('{')).split('\n').length, selector: s });
            }
        }
    }
    return { found, focusBases };
}

/** The base-rule outlines in `sheets` with no focus rule of their own. @param {Record<string, string>} sheets */
function unclaimedOutlines(sheets) {
    const { found, focusBases } = baseOutlines(sheets);
    return found.filter(f => !focusBases.has(f.selector));
}

test('an outline set in a base rule has a focus rule beside it, or is a decoration nothing can focus', () => {
    const sheets = Object.fromEntries(APP_CSS.map(f => [f, read(f)]));
    const unclaimed = unclaimedOutlines(sheets).filter(f => !(f.selector in BASE_OUTLINE_DECORATIONS));
    assert.deepEqual(unclaimed.map(f => `${f.file}:${f.line} ${f.selector}`), [],
        'a base-rule outline with no focus rule of its own: give the selector a :focus-visible rule, or, if it is never a '
        + 'Tab stop, name it in BASE_OUTLINE_DECORATIONS with the reason');
    // Guard the guard: the scan sees the outlines that are there, every decoration still names one (an entry that
    // outlived its element would excuse the next rule written with that selector), and each spelling is read.
    const named = new Set(baseOutlines(sheets).found.map(f => f.selector));
    assert.ok(named.size >= 6, `only ${named.size} base-rule outlines found across ${APP_CSS.length} stylesheets — the scan is wrong`);
    assert.deepEqual(Object.keys(BASE_OUTLINE_DECORATIONS).filter(s => !named.has(s)), [],
        'a decoration that names no base-rule outline any more — drop it');
    const caught = (/** @type {string} */ css) => unclaimedOutlines({ 't.css': css }).length;
    assert.equal(caught('.x { outline: 2px solid red; }'), 1);
    assert.equal(caught('.x { outline-color: red; }'), 1);
    assert.equal(caught('.x { outline-width: 2px; }'), 1);
    assert.equal(caught('.x { outline-style: dashed; }'), 1);
    assert.equal(caught('.x { outline-offset: 2px; }'), 0, 'an offset alone draws nothing');
    assert.equal(caught('@media print { .x { outline: 1px solid red; } }'), 1, 'inside an at-rule too');
    assert.equal(caught('.x { outline: 1px solid red; } .x:focus-visible { outline: var(--focus-outline); }'), 0);
    assert.equal(caught('.x, .y { outline: 1px solid red; } .x:focus-visible { outline: var(--focus-outline); }'), 1,
        'a focus rule for one selector of a list does not excuse the rest of it');
});

// ── 5. What the shared ring does not reach names one of its own (22 Dec 2026) ──────────────────────────────────────────────
// shared-base.css rings every link, button, fold and `[tabindex="0"]`, so none of them needs a rule. A `<textarea>` is a field:
// with no rule it shows only the browser's own thin ring. The text areas are read off the pages.
test('the shared ring reaches every link, button and fold, and every textarea carries the app\'s focus outline', () => {
    const outlined = APP_CSS.flatMap(f => [...read(f).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^}]*)\}/g)])
        .filter(m => /outline:\s*var\(--focus-outline\)/.test(m[2])).flatMap(m => selectorList(m[1].trim().replace(/\s+/g, ' ')));
    assert.ok(outlined.includes(':where(a, button, summary, [role="button"], [tabindex="0"]):focus-visible'), 'shared-base.css → THE FOCUS RING');
    const textareas = APP_PAGES.flatMap(p => [...read(p.file).matchAll(/<textarea\b[^>]*\bclass="([\w-]+)/g)].map(m => `.${m[1]}`));
    assert.ok(textareas.length >= 3, `premise: the pages' text areas are read (${textareas})`);
    const bare = textareas.filter(sel => !outlined.includes(`${sel}:focus-visible`));
    assert.deepEqual(bare, [], 'no focus outline of its own, and the shared ring does not reach a field');
});
