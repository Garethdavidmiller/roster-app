// @lane hygiene
/**
 * page-identity-parity.test.mjs — each page's colour is declared ONCE, and everything that wears it
 * agrees (v25.14). No browser: it reads the served stylesheets and the drawer's page list.
 *
 * WHY THIS FILE EXISTS. Until v25.14 every page restated its colour in two hand-written rules — the
 * header badge (gone since 22 Dec 2026: the page's head carries its tile) and the About badge — and the copies
 * had already drifted: Link Designer's About badge had a full-strength border where every other page's was a
 * 35% tint. v25.14 made the colour three tokens each page declares in its own `:root` (shared.css → "Page
 * identity"), read by the About badge and — since v25.16 — every chosen control. Four
 * things keep that true, one test each:
 *
 *   1. Every card page declares the whole trio, once, at the top level of its own stylesheet. A
 *      missing token is not an error anything reports — the browser falls back to the default, so a
 *      page that forgot `--page-accent-text` reads its About badge in the Calendar's gold on its own
 *      tint, and looks nearly right.
 *   2. No page stylesheet restates a badge's colour. That is exactly the drift the trio replaced,
 *      and it comes back one well-meant rule at a time.
 *   3. The colour a page declares is the colour of the drawer pill that takes you there. The pill you
 *      tap and the badge you arrive at are one identity held in two hand-written places — the page
 *      stylesheets and the drawer's pill rules — so only a check keeps them in step.
 *   4. A CHOSEN control fills with its page's colour (v25.16). Before, a chosen tab was navy on most
 *      pages, raspberry on one Trains row and a gold tint on Link Designer, so one screen could show two
 *      colours for one idea — the owner's screenshots showed Trains' raspberry view above a navy day.
 *      Each chosen colour was right where it was written; only reading them all together showed the
 *      drift, so that is what the test does. A choice with a MEANING (a shift type, yes or no) keeps
 *      its meaning's colour, and is named below with the reason.
 *
 * Admin is the one exception to 3, by decision: its drawer pill is a raised navy with gold text, not a navy fill.
 * Its tile, its page head and its About badge are navy.
 *
 * Part of `npm run test:hygiene`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cardPageFiles, pageStylesheets, sheetFiles } from '../scripts/app-pages.mjs';
import { NAV_PAGES } from '../nav-destinations.js';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

/** The page file a pill's url opens: `./` is the Calendar's `index.html`. */
const pageFileOf = (/** @type {string} */ url) => url.replace(/^\.\//, '') || 'index.html';

const read = (/** @type {string} */ f) => readFileSync(new URL(`./${f}`, REPO_ROOT_URL), 'utf8');
/** A stylesheet whole: every file it is served as, joined in cascade order (STYLESHEET_PARTS, scripts/app-pages.mjs) —
 *  shared.css's badge, picker and drawer-pill rules are in its later files. */
const readSheet = (/** @type {string} */ sheet) => sheetFiles(sheet).map(read).join('\n');
const stripComments = (/** @type {string} */ css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

const TRIO = ['--page-accent', '--page-accent-ink', '--page-accent-text'];
const SHEETS = pageStylesheets();
const CARD_PAGES = cardPageFiles();

/** The one page whose pill is worn differently, and why: see the header above. */
const WORN_DIFFERENTLY = 'admin.html';

/**
 * A SECTION OF A PAGE THAT WEARS ANOTHER MEANING'S COLOUR, by stylesheet and exact selector, each with its reason. The page
 * still declares its own colour once, in its `:root`; these hand a section the token for its own controls to read, so a
 * range picker's chosen days are the colour of what is being recorded. A selector here that stops existing fails the test.
 */
const SECTION_SCOPES = {
    // Satin's, Admin's own since 2.9: the leave card's picker in leave's teal, the absence card's in
    // absence's grey — the colours the days will wear on the Calendar.
    'admin.css': ['#book-annual-leave', '#record-sick-days'],
};

/**
 * Every rule in a stylesheet, with its nesting depth — a small brace walker, enough for this
 * repo's CSS (no braces inside strings). `@media` blocks come back as rules too, and the rules
 * inside them carry depth 1.
 * @param {string} css
 * @returns {Array<{ selector: string, body: string, depth: number }>}
 */
function rules(css) {
    const s = stripComments(css);
    /** @type {Array<{ selector: string, body: string, depth: number }>} */
    const out = [];
    /** @type {Array<{ selector: string, start: number }>} */
    const open = [];
    let preludeStart = 0;
    for (let i = 0; i < s.length; i++) {
        const c = s[i];
        if (c === '{') {
            open.push({ selector: s.slice(preludeStart, i).trim(), start: i + 1 });
            preludeStart = i + 1;
        } else if (c === '}') {
            const block = open.pop();
            if (block) out.push({ selector: block.selector, body: s.slice(block.start, i), depth: open.length });
            preludeStart = i + 1;
        } else if (c === ';') {
            preludeStart = i + 1;
        }
    }
    return out;
}

/**
 * The page-identity tokens a stylesheet declares in a TOP-LEVEL `:root`, name → value text. A
 * `:root` inside a media query is deliberately not read: the colour would hold at some widths only.
 * @param {string} css
 */
function declaredTrio(css) {
    /** @type {Record<string, string>} */
    const found = {};
    for (const r of rules(css)) {
        if (r.depth !== 0 || r.selector !== ':root') continue;
        for (const m of r.body.matchAll(/(--page-accent(?:-ink|-text)?)\s*:\s*([^;]+);/g)) found[m[1]] = m[2].trim();
    }
    return found;
}

/** A top-level rule's declared value for one property, or undefined. */
function declared(/** @type {string} */ css, /** @type {string} */ selector, /** @type {string} */ prop) {
    const rule = rules(css).find(r => r.depth === 0 && r.selector === selector);
    const m = rule && new RegExp(`(?:^|[;\\s])${prop}\\s*:\\s*([^;]+);`).exec(rule.body);
    return m ? m[1].trim() : undefined;
}

// EVERY "for each card page" BELOW IS ONLY AS GOOD AS THE LIST. An empty list passes all of them, so it is counted once.
test('premise: the card pages are read, and the one worn differently is among them', () => {
    assert.ok(CARD_PAGES.length >= 5, `expected the app's card pages, found ${CARD_PAGES.length}`);
    assert.ok(CARD_PAGES.includes(WORN_DIFFERENTLY), `${WORN_DIFFERENTLY} is excused from the pill check and is no longer a card page`);
    for (const page of CARD_PAGES) assert.ok(SHEETS[page], `${page} has no stylesheet of its own to declare a colour in`);
});

test('shared.css declares the page-identity defaults, and they are the Calendar\'s gold', () => {
    const base = declaredTrio(read('shared.css'));
    assert.deepEqual(Object.keys(base).sort(), [...TRIO].sort(),
        'shared.css :root must declare all three defaults — every rule that wears a page colour reads them');
});

test('shared.css\'s About badge reads the page\'s tokens, and the picker\'s current row is Satin\'s raised paper', () => {
    // The other half of the wiring. The page declares; these rules must READ — a badge rule that
    // went back to a literal gold would make every page gold while every declaration stayed right.
    const shared = readSheet('shared.css');
    assert.equal(declared(shared, '.lightbox-badge', 'color'), 'var(--page-accent-text)');
    assert.match(declared(shared, '.lightbox-badge', 'background') ?? '', /var\(--page-accent\)/);
    // A picker sheet's current row. Today's design drew it a pale tint of the page's colour, its tick that colour as text
    // (v25.16); only Satin's is left, in the
    // block that closes shared-cards.css, on every page: RAISED PAPER marked by a navy line, the tick navy — Satin says a
    // choice that way, gold being only where you are (MEANING's Satin entries, below, and satin-pages.spec.js).
    const satin = (read('shared-overlays.css') + read('shared-cards.css')).replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = (/** @type {string} */ sel) => [...satin.matchAll(/([^{}]*)\{([^{}]*)\}/g)]
        .find(m => m[1].split(',').map(x => x.trim()).includes(sel))?.[2] ?? '';
    assert.match(rule('.picker-opt.is-current'), /background:\s*white;[^}]*inset 0 0 0 1\.5px color-mix\(in oklab, var\(--primary-blue\)/,
        'the current row is raised white paper, marked by a navy line');
    assert.match(rule('.picker-opt-tick'), /color:\s*var\(--primary-blue\)/, 'the tick beside it is navy');
});

test('every card page declares its colour — all three tokens, once — at the top of its own stylesheet', () => {
    for (const page of CARD_PAGES) {
        const css = readSheet(SHEETS[page]);   // the whole sheet: a split one declares it in one of its files
        const trio = declaredTrio(css);
        const missing = TRIO.filter(t => !(t in trio));
        assert.deepEqual(missing, [],
            `${SHEETS[page]} must declare ${missing.join(', ')} in a top-level :root. A missing token is ` +
            'silently the default — the Calendar\'s gold — so the page looks nearly right and is not.');
        const scopes = SECTION_SCOPES[SHEETS[page]] ?? [];
        for (const sel of scopes) assert.ok(rules(css).some(r => r.selector === sel), `${sel}: a named section scope that no longer exists`);
        for (const t of TRIO) {
            const count = rules(css).filter(r => !r.selector.startsWith('@') && !scopes.includes(r.selector))
                .reduce((n, r) => n + [...r.body.matchAll(new RegExp(`(?:^|[;\\s{])${t}\\s*:`, 'g'))].length, 0);
            assert.equal(count, 1, `${SHEETS[page]} declares ${t} ${count} times — a page's colour is declared once`);
        }
    }
});

test('no page stylesheet restates the About badge\'s colour — the shared rule reads the page\'s tokens', () => {
    for (const p of CARD_PAGES) assert.match(read(p), /class="lightbox-badge"/, `premise: ${p} has an About badge`);
    const BADGE = /\.lightbox-badge/;
    const COLOUR = /(?:^|[;\s])(?:background(?:-color)?|color|border(?:-color)?)\s*:/;
    const offenders = [];
    for (const sheet of new Set(Object.values(SHEETS))) {
        for (const r of rules(readSheet(sheet))) {
            if (r.selector.startsWith('@') || !BADGE.test(r.selector) || !COLOUR.test(r.body)) continue;
            offenders.push(`${sheet}: ${r.selector}`);
        }
    }
    assert.deepEqual(offenders, [],
        'a page sets its colour in its :root trio, and shared.css\'s badge rule reads it. A page rule ' +
        'colouring a badge is the hand-written copy the trio replaced, and copies drift.');
});

// THE DRAWER SHOWS A PAGE'S COLOUR ON ITS TILE: the pill has no fill of its own, and the tile reads `--k` (test audit,
// 22 Dec 2026 — a tile in the wrong colour once passed this file, which read a fill nothing drew).
test('the colour a page declares is the colour of the tile that takes you there, in the drawer', () => {
    /** @type {Record<string, string>} */
    const pillFor = Object.fromEntries(NAV_PAGES.map(p => [pageFileOf(p.url), p.colorClass]));
    const shared = readSheet('shared.css');
    const all = rules(shared);
    /** A stylesheet rule's declarations, found by its selector — a rule list, not a hand-built page (fake-dom-ratchet
     *  counts the other spelling of this comparison). @param {string} wanted */
    const bodyOf = (wanted) => all.find(r => wanted === r.selector)?.body ?? '';
    /** The tile colour a pill's rule hands down, or undefined. @param {string} pill */
    const tileOf = (pill) => /(?:^|[;\s])--k\s*:\s*([^;]+);/.exec(bodyOf(`.${pill}`))?.[1].trim();
    const plain = bodyOf('.nav-panel-pill');
    assert.match(plain, /background:\s*none/, 'premise: the pill itself has no fill, so its tile is what carries the colour');

    const base = declaredTrio(shared);
    const pages = Object.keys(SHEETS).filter(p => p !== WORN_DIFFERENTLY);
    assert.ok(pages.length >= 6, `expected every page with a stylesheet, found ${pages.length}`);
    for (const page of pages) {
        const pill = pillFor[page];
        assert.ok(pill, `${page} has no drawer pill in nav-destinations.js's NAV_PAGES`);
        const accent = page === 'index.html' ? base['--page-accent'] : declaredTrio(readSheet(SHEETS[page]))['--page-accent'];
        assert.ok(accent, `${page} declares no --page-accent to compare`);
        assert.equal(tileOf(pill), accent, `${page}: the tile on its drawer pill (.${pill}) is not the page's colour`);
    }
    // Admin, by decision: navy in the drawer, gold on the page (the header above).
    assert.equal(tileOf(pillFor[WORN_DIFFERENTLY]), 'var(--primary-blue)', 'Admin\'s tile is navy, by decision');
    assert.equal(declared(readSheet(SHEETS[WORN_DIFFERENTLY]), ':root', '--page-accent'), 'var(--primary-blue)', 'and so is the colour its About badge reads');
});

// A page's badges carry its drawer pill's emoji, and its About badge the pill's whole label (css-tokens.md → "A page
// is one colour and one emoji wherever it is named"; desktop audit, Nov 2026). Compared here until 3 Dec 2026; now
// `npm run generate:copies` (scripts/generate-copies.mjs → page-badges) WRITES the About badge from NAV_PAGES, and generated-copies.test.mjs fails a page that is not what it would write.

// ── 4. A chosen control wears its page's colour ──────────────────────────────────────────────────

/** What says "this one is chosen" in a selector: the pressed, selected and checked states, and the
 *  classes the pages use for the same idea. `.is-current-week` is a marker, not a choice, and the
 *  lookahead keeps it out. `--on` and `.compare-active` joined at v25.20: Operations' month toggle and
 *  Link Designer's compare-mode tile were still navy and gold after v25.16, unseen, because the walk could not
 *  read how they spelled "chosen". The date pickers' chosen day, week and range and Trains' chosen
 *  column joined at v25.21, when they took the page's colour (until then they were navy, outside it). */
const CHOSEN = /\[aria-(?:pressed|selected|checked)="true"\]|\.(?:active|is-active|is-on|is-chosen|is-current|compare-active|dp-sel|dp-inweek|rp-from|rp-to|rp-in-range|tr-col-on)(?![\w-])|--(?:active|on)(?![\w-])/;

/** A rule FILLS a control when it declares a background. A ring, an edge or a text colour is not a
 *  fill, and the brush chips' armed ring (link-designer.css) is one of those, deliberately. */
const FILL = /(?:^|[;\s])background(?:-color)?\s*:\s*([^;]+)/;

/**
 * Every chosen fill that does NOT read --page-accent, by stylesheet and exact selector, each with its
 * reason. A selector here that stops existing fails the test too, so the list cannot outlive its rules.
 */
const MEANING = {
    'admin.css': {
        'an answer about ANNUAL LEAVE (use a leave day on this rest day? which year\'s allowance?), in leave\'s own colour': [
            '.leaveyear-opt[aria-pressed="true"]',
        ],
        // Satin's own since 2.9, opening admin.css: the same meanings, said Satin's way.
        'Satin: the filter or row you picked is RAISED PAPER or a pale tint (a navy LINE marks it, never a navy fill — the solid navy of a button that acts)': [
            '.day-row.active .overwrite-badge',
        ],
        'Satin: a shift TYPE on Admin — the colour is the type, as the Calendar shows it': [
            '.type-pill-btn.active', '.pill-correction.active',
            // A saved day being changed: Rest Day's row is an outline, and its "Updating" tag a warning's orange.
            '.day-row[data-type="correction"]:is(.active, .has-override)',
            '.day-row.active:not(.prefilled-existing) .overwrite-badge',
        ],
        'Satin: the week grid\'s ROW being edited takes a tint of what it will become — a row state, not a chosen control': [
            '.day-row.active', '.day-row.has-override.active',
        ],
        'Satin: an answer about ANNUAL LEAVE, in leave\'s own colour; an Other flavour, coloured as that kind of day': [
            '.al-swap-btn[aria-pressed="true"]', '.other-flavour-btn[aria-pressed="true"]', '.other-flavour-btn.active',
        ],
        'Satin: the leave year you picked is RAISED PAPER in a sunken track, as the grade tabs': [
            '.al-year-chip.is-active',
        ],
    },
    'operations.css': {
        'an answer about ANNUAL LEAVE (was this day swapped?), in leave\'s own colour, as on Admin': [
            '.roster-entry-swap-btn.is-on', '.roster-entry-swap-btn.is-on',
        ],
        // The legacy fills of an Other flavour, an answer and a blocked answer went on 16 Dec 2026 (the Operations
        // drawing audit): Satin's rules below restated every one of them, so none had painted anything since 2.5.
        // Satin's own since 2.5, at the end of operations-reports.css: the same meanings, said Satin's way.
        'Satin: a reading or a period you picked is RAISED PAPER in a sunken track, as the grade tabs — a leave answer\'s words in leave\'s colour': [
            '.speed-toggle-btn--on', '.roster-choice-btn.is-chosen',
            '.roster-choice-btn--skip.is-chosen', '.roster-choice-btn[data-swap].is-chosen',
        ],
        'Satin: a choice the review has BLOCKED: no fill at all, because it cannot be acted on': [
            '.roster-blocked .roster-choice-btn.is-chosen', '.roster-blocked .roster-choice-btn--skip.is-chosen',
            '.roster-blocked .roster-choice-btn[data-swap].is-chosen',
        ],
        'Satin: a shift TYPE or an Other flavour: the colour is the kind of day, as on Admin': [
            '.roster-entry-pill.is-on[data-entry-type]', '.roster-entry-pill.is-on[data-entry-type="correction"]',
            '.roster-entry-flavour.is-on',
        ],
    },
    'index.css': {
        // Satin's language says a choice
        // differently, by design (design/satin/SATIN_DESIGN_LANGUAGE.md): gold
        // is only where you are, so what you PICKED is quieter.
        'Satin: the grade you picked is RAISED PAPER in a sunken track — the tab row is one control, and the tab you are on rises out of it': [
            '.grade-tab.active', '.grade-tab[aria-pressed="true"]', '.grade-tab[aria-selected="true"]',
        ],
    },
    'shared.css': {
        // The new design's pop-ups and card pages (the Satin block that closes shared-cards.css since 2.10), on every page.
        'Satin: the row, week, date or filter you picked is RAISED PAPER or a pale tint (a navy LINE marks it, never a navy fill — the solid navy of a button that acts); today inside a picked week a GOLD ring, since gold is now': [
            '.picker-opt.is-current', '.picker-opt.is-current', '.dp-week .dp-day.dp-inweek:not(.dp-off)', '.dp-week .dp-day.dp-inweek:not(.dp-off)', '.dp-day.dp-sel', '.dp-day.dp-sel', '.dp-week .dp-day.dp-inweek.dp-sel', '.dp-week .dp-day.dp-inweek.dp-sel', '.dp-week .dp-day.dp-inweek.dp-today', '.dp-week .dp-day.dp-inweek.dp-today',
        ],
        // Admin's own (a shift type, the edited row, leave's answers, the leave year) left with its rules for admin.css at 2.9.
    },
    'links-selector.css': {
        'Satin: the view you are on, in the NAVY BAR — raised on the bar, its tile in its own colour mixed into the bar\'s navy, as the Calendar\'s bar draws every tile': [
            '.sp-selbar .selector-view-btn[aria-pressed="true"]', '.sp-selbar .selector-view-btn[aria-pressed="true"] .btn-ico',
        ],
        'Satin: the view you are on, ON A COMPUTER, where the bar is a row in the page — RAISED PAPER in a sunken track, as the grade tabs (owner, 10 Dec 2026: "Do it")': [
            'body .sp-selbar--inpage .selector-view-btn[aria-pressed="true"]',
        ],
    },
    'newlink.css': {
        'Satin: the kind of colleague, or the proposal, you picked is RAISED PAPER in a sunken track, as the grade tabs — today\'s solid teal read as "the new link" (owner, 8 Dec 2026)': [
            '.nl-tile[aria-pressed="true"]', '.nl-tab[aria-pressed="true"]',
        ],
    },
    'paycalc.css': {
        'Satin: the tax year you picked is RAISED PAPER in a sunken track, as every Satin choice of what to look at — green stays the page\'s tile and the money that is yours (9 Dec 2026)': [
            '.ty-tab.active',
        ],
    },
};

/** `sel` with every `:not(...)` removed — a `:not(.active)` hover rule is about the UNCHOSEN ones. */
function dropNot(/** @type {string} */ sel) {
    let out = '';
    for (let i = 0; i < sel.length;) {
        if (sel.startsWith(':not(', i)) {
            let depth = 0, j = i + 4;
            for (; j < sel.length; j++) {
                if (sel[j] === '(') depth++;
                else if (sel[j] === ')' && --depth === 0) break;
            }
            i = j + 1;
        } else out += sel[i++];
    }
    return out;
}

/** A selector list split at its top-level commas. */
function selectorsOf(/** @type {string} */ list) {
    const out = []; let depth = 0, cur = '';
    for (const ch of list) {
        if (ch === '(') depth++;
        if (ch === ')') depth--;
        if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
    }
    out.push(cur.trim());
    return out;
}

/**
 * Is every navy in this fill a PALE TINT — `color-mix(in oklab, var(--primary-blue) N%, white)` with N at most
 * NAVY_TINT_MAX — and never navy itself? The one form of navy a named exception may wear (the chosen-fill test).
 * @param {string} fill
 */
const NAVY_TINT_MAX = 25;
function navyTintOnly(fill) {
    const all = fill.match(/var\(--primary-blue[\w-]*\)/g) ?? [];
    const tints = [...fill.matchAll(/color-mix\(in oklab,\s*var\(--primary-blue\)\s+(\d+(?:\.\d+)?)%,\s*white\)/g)];
    return all.length > 0 && tints.length === all.length && tints.every(m => Number(m[1]) <= NAVY_TINT_MAX);
}

/**
 * A tile IN THE NAVY BAR (Satin's `.sp-bar`) is drawn as its own colour mixed into the bar's navy — on a navy ground
 * the navy is the ground showing through, not "a button that acts". The one other form a named exception may take:
 * `color-mix(in oklab, var(--k) N%, var(--primary-blue))`, in a selector under `.sp-bar` or `.sp-selbar`, and no
 * other navy in the fill.
 * @param {string} sel @param {string} fill
 */
function onTheNavyBar(sel, fill) {
    const all = fill.match(/var\(--primary-blue[\w-]*\)/g) ?? [];
    const mixes = [...fill.matchAll(/color-mix\(in oklab,\s*var\(--k\)\s+\d+(?:\.\d+)?%,\s*var\(--primary-blue\)\)/g)];
    return /\.sp-(?:sel)?bar\b/.test(sel) && all.length > 0 && mixes.length === all.length;
}

test('a tile on the navy bar may be its colour mixed into the bar\'s navy — and nothing else may', () => {
    const mix = 'color-mix(in oklab, var(--k) 48%, var(--primary-blue))';
    assert.equal(onTheNavyBar('.sp-selbar .x[aria-pressed="true"] .btn-ico', mix), true);
    assert.equal(onTheNavyBar('.day-row.active', mix), false, 'off the bar');
    assert.equal(onTheNavyBar('.sp-selbar .x.active', 'var(--primary-blue)'), false, 'solid navy on the bar');
    assert.equal(onTheNavyBar('.sp-selbar .x.active', `${mix}, var(--primary-blue)`), false, 'a mix beside solid navy');
});

test('the navy a named exception may wear is a pale tint, never navy itself', () => {
    assert.equal(navyTintOnly('color-mix(in oklab, var(--primary-blue) 7%, white)'), true);
    assert.equal(navyTintOnly('radial-gradient(closest-side, color-mix(in oklab, var(--primary-blue) 22%, white) 62%, transparent 66%)'), true);
    assert.equal(navyTintOnly('var(--primary-blue)'), false, 'solid navy');
    assert.equal(navyTintOnly('radial-gradient(closest-side, var(--primary-blue) 62%, transparent 66%), color-mix(in oklab, var(--primary-blue) 12%, white)'), false, 'a solid disc beside a tint');
    assert.equal(navyTintOnly('color-mix(in oklab, var(--primary-blue) 60%, white)'), false, 'a tint too strong to read as a breath');
    assert.equal(navyTintOnly('var(--primary-blue-dark)'), false, 'a darker navy');
});

test('a chosen control fills with its page\'s colour — or is a choice with a meaning, named here', () => {
    const sheets = new Set(['shared.css', ...Object.values(SHEETS)]);
    const offenders = [], seen = new Set();
    let accented = 0;
    for (const sheet of sheets) {
        for (const r of rules(readSheet(sheet))) {
            if (r.selector.startsWith('@')) continue;
            const fill = FILL.exec(r.body);
            if (!fill) continue;
            for (const sel of selectorsOf(r.selector)) {
                if (!CHOSEN.test(dropNot(sel))) continue;
                // A pseudo-element is drawn ON the control — today's dot on a chosen date — not the
                // control's fill, so it is not what this rule is about (v25.21).
                if (/::?(?:before|after)\b/.test(sel)) continue;
                // NEVER SOLID NAVY, exceptions included: solid navy is the colour of a button that does
                // something, and a chosen state in it is the very confusion this rule ended. A named exception
                // may take a PALE TINT of navy and nothing stronger (`navyTintOnly`) — Satin's "breath of navy"
                // for the row or date you picked (owner, 7 Dec 2026: grey "would be very boring, and it isn't
                // even a solid blue"). An unnamed rule gets no navy at all, tint or not.
                if (/var\(--primary-blue/.test(fill[1])) {
                    const named = Object.values(MEANING[sheet] ?? {}).some(list => list.includes(sel));
                    if (named && (navyTintOnly(fill[1]) || onTheNavyBar(sel, fill[1]))) { seen.add(`${sheet} ${sel}`); continue; }
                    offenders.push(`${sheet}: ${sel} → ${fill[1].trim()} (navy)`); continue;
                }
                if (/var\(--page-accent\)/.test(fill[1])) { accented++; continue; }
                const named = Object.values(MEANING[sheet] ?? {}).some(list => list.includes(sel));
                if (named) seen.add(`${sheet} ${sel}`);
                else offenders.push(`${sheet}: ${sel} → ${fill[1].trim()}`);
            }
        }
    }
    assert.deepEqual(offenders, [],
        'a chosen control fills with var(--page-accent) and takes var(--page-accent-ink) for its text ' +
        '(shared.css → "CHOSEN = THE PAGE\'S COLOUR"). Navy is for a button that DOES something, so a ' +
        'navy chosen state looks like an action. If this choice has a MEANING of its own — a shift ' +
        'type, a yes or a no — add it to MEANING in this file with the reason.');
    const stale = Object.entries(MEANING).flatMap(([sheet, groups]) =>
        Object.values(groups).flat().map(sel => `${sheet} ${sel}`)).filter(k => !seen.has(k));
    assert.deepEqual(stale, [], 'these exceptions no longer match a chosen fill in their stylesheet — remove them');
    assert.ok(accented >= 9, `only ${accented} chosen fills read --page-accent — the walk has stopped finding them`);
});

// ── 5. A shift type is ONE colour on both pages ──────────────────────────────────────────────────

/** A rule's body by its exact selector. @param {string} css @param {string} selector */
const bodyOfRule = (css, selector) => { const i = css.indexOf(`${selector} {`); return i < 0 ? '' : css.slice(i, css.indexOf('}', i)); };

test('Operations\' type pills wear Admin\'s type colours, type by type — idle and chosen', () => {
    // From v25.16 to v25.21 every chosen type in Operations' hand-entry box was the page's orange, so a chosen AL was
    // orange there and teal in Change a Shift. Each page names a type's two colours in one rule — `--k` fills the chosen
    // pill and tints the idle one, `--ink` is its words — and a copy is what stops matching, so they are compared here.
    const admin = readSheet('admin.css'), ops = readSheet('operations.css');
    const colours = (/** @type {string} */ body) => [/--k:\s*([^;]+);/.exec(body)?.[1], /--ink:\s*([^;]+);/.exec(body)?.[1]];
    const types = [...admin.matchAll(/\.pill-([a-z_]+)\s*\{\s*--k:/g)].map(m => m[1]);
    assert.ok(types.length >= 5, `found only ${types.length} of Admin's type colours — the pattern has stopped matching`);
    for (const type of types) {
        const want = colours(bodyOfRule(admin, `.pill-${type}`));
        assert.ok(want.every(Boolean), `premise: Admin's ${type} pill names both its colours`);
        assert.deepEqual(colours(bodyOfRule(ops, `.roster-entry-pill[data-entry-type="${type}"]`)), want, `a ${type} pill is another colour in Operations' hand entry`);
    }
    for (const [page, css, idle, chosen] of /** @type {const} */ ([['Admin', admin, '.type-pill-btn', '.type-pill-btn.active'],
        ['Operations', ops, '.roster-entry-pill', '.roster-entry-pill.is-on[data-entry-type]']])) {
        assert.match(bodyOfRule(css, chosen), /background:\s*var\(--k\)/, `${page}: a chosen pill is filled with its type's colour`);
        assert.match(css, new RegExp(`${idle.replace(/[.]/g, '\\.')}\\s*\\{[^}]*color:\\s*var\\(--ink\\)`), `${page}: an idle pill's words are its type's ink`);
    }
    // Rest Day has no colour (Satin §3.2): Rest's outline on both, and never Early's orange, which it wore until 22 Dec 2026.
    for (const [page, css, idle, chosen] of /** @type {const} */ ([['Admin', admin, '.pill-correction', '.pill-correction.active'],
        ['Operations', ops, '.roster-entry-pill[data-entry-type="correction"]', '.roster-entry-pill.is-on[data-entry-type="correction"]']])) {
        assert.match(bodyOfRule(css, idle), /background: white; box-shadow: inset 0 0 0 1px var\(--border-mid\)/, `${page}: an idle Rest Day pill is Rest's outline`);
        assert.match(bodyOfRule(css, chosen), /background: white; box-shadow: inset 0 0 0 2px var\(--primary-blue\)/, `${page}: a chosen Rest Day pill is raised paper with a navy edge`);
    }
});
