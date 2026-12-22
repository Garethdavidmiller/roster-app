// @lane hygiene
/**
 * select-sheet-parity.test.mjs — EVERY `<select>` IN THE APP IS EITHER ENHANCED OR NATIVE BY
 * DECISION, and the page's CSS reaches the control that replaced it.
 * Run: node scripts/run-tests.mjs test/select-sheet-parity.test.mjs   (part of `npm run test:hygiene`)
 *
 * ── WHY THIS EXISTS ─────────────────────────────────────────────────────────────────────────────
 *
 * The v23.36 sweep replaced the OS-drawn `<select>` popup across the app and missed two controls:
 * `#rosterType` on Operations (in the markup, and simply not in the list) and `#acctGradeFilter`
 * (built in JS after two Firestore reads, so an id in that list would have been skipped in
 * silence). Both were found by a second manual audit a release later. A third would have found a
 * third — hence a guard.
 *
 * THE FAILURE IS INVISIBLE FROM EVERY OTHER ANGLE, which is the whole argument for a static one:
 * the closed control looks identical either way — the popup is the part that differs, it belongs
 * to the platform, and no screenshot, axe rule or behavioural assertion can see it. Playwright's
 * `selectOption` works on both, so the e2e suite is equally green on a missed select. The only
 * thing that can notice is a scan of the tree.
 *
 * ── AND A SCAN OF THE TREE HAS TO SEE THE WHOLE TREE (v23.40) ───────────────────────────────────
 *
 * The v23.38 first cut looked in two places: `<select id>` in served HTML, and modules calling
 * `createElement('select')`. It shipped green over two families it could not see, because a
 * `<select>` also reaches a user from **a JS template literal** — and both of those are consequential:
 *
 *   · `login-overlay.js`'s `#loginGrade` / `#loginName` — the sign-in cascade, the FIRST dropdown
 *     any member touches, on all six protected pages plus the Calendar's front door.
 *   · `link-designer-generator-targets.js`'s `.gen-slot-time` — one per shift slot in the generator table.
 *
 * The `createElement` half had a second, quieter hole: it asked whether a MODULE calls
 * `enhanceSelect` anywhere, not whether THIS select is enhanced. `link-designer-generator-targets.js` calls
 * it for its saved-setups picker, so its slot times were reported as covered by a module that does
 * enhance — just not them. Both holes are closed by identifying each select individually, at its own
 * construction site, in all three shapes.
 *
 * REPORTING A NATIVE SELECT THAT IS THERE ON PURPOSE costs one row in NATIVE_BY_DECISION, with the
 * reason. That asymmetry is why the table holds reasons rather than bare ids: adding a row is how
 * the decision gets TAKEN, and the alternative is taking it by forgetting.
 *
 * ── AND THE CSS HALF, WHICH IS WHERE THE LIVE DEFECT WAS ────────────────────────────────────────
 *
 * The trigger is a `<button>` wearing the select's own classes, so class-based field styling
 * carries for free. An **ID** rule cannot: `#fieldMember:disabled` in admin.css exists to make the
 * locked member field read as a normal display box rather than a greyed-out control, and after the
 * enhancement it styled a select nobody can see while the trigger the reader actually looks at took
 * the generic `:disabled` grey plus shared.css's `opacity: .55` and `cursor: not-allowed` (measured,
 * both before and after). paycalc.css got this right for `#periodSelect` — all three of its id rules
 * name `#periodSelectTrigger` beside them — so the pattern was already in the tree; it was simply
 * not enforced. That contract, and the `.focus()` one below it, are the two that found live defects
 * rather than undeclared decisions.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { pageStylesheets, GUIDE_PAGES, REDIRECT_PAGES, APP_PAGES as APP_PAGE_LIST, appStylesheetFiles, sheetFiles } from '../scripts/app-pages.mjs';
import { IS_PAGE, pageBlockComments } from './lib/source-scan.mjs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const ROOT = new URL('.', REPO_ROOT_URL);
const read = (/** @type {string} */ f) => readFileSync(new URL(f, ROOT), 'utf8');

/** Block comments, line-leading `//`, and HTML comments — the same stripping card-header-parity
 *  does, and for the same reason: half the modules and both of link-designer.html's masthead comments
 *  DISCUSS `<select>` in prose, and prose is not shipped markup. Leaving HTML comments in was the
 *  first cut, and it reported two selects in link-designer.html that are two sentences about a select that
 *  no longer exists. */
const strip = (/** @type {string} */ s) => (IS_PAGE.test(s) ? pageBlockComments(s) : blockCommentsOutsideStrings(s))
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/^[ \t]*\/\/.*$/gm, '');

// A SLASH-STAR INSIDE A STRING OPENS NO COMMENT (test audit, 22 Dec 2026). The bare pattern took the glob in
// `page.route('https://identitytoolkit.googleapis.com/**', …)` for an opening, and everything from it to the next
// comment's close went unread: about 170 lines across six specs, where a `toBeVisible()` on an enhanced select and a
// `toHaveText` on a trigger each passed contracts 9 and 10 (proved by putting one after the glob in auth.spec.js). So
// an opener with an ODD number of one kind of quote before it on its line is inside a string, and stays. Wrong only in
// the loud direction: a comment kept by mistake (an apostrophe earlier on its line) is read as code, never the reverse.
/** @param {string} s @returns {string} */
function blockCommentsOutsideStrings(s) {
    /** @type {string[]} */ const out = [];
    // `line`: what has been KEPT of the current line — so a comment already taken out lends the next one no quote
    // (`/* the reader's */ .a {} /* next */`), and a stylesheet reads exactly as the bare pattern read it.
    let i = 0, line = '';
    const keep = (/** @type {string} */ text) => { out.push(text); const nl = text.lastIndexOf('\n'); line = nl === -1 ? line + text : text.slice(nl + 1); };
    while (i < s.length) {
        const at = s.indexOf('/*', i);
        if (at === -1) { keep(s.slice(i)); break; }
        keep(s.slice(i, at));
        if (['\'', '"', '`'].some(q => (line.split(q).length - 1) % 2 === 1)) { keep('/*'); i = at + 2; continue; }
        const end = s.indexOf('*/', at + 2);
        if (end === -1) { keep(s.slice(at)); break; }
        i = end + 2;
    }
    return out.join('');
}

// The guide and redirect families come from scripts/app-pages.mjs (v24.52); the app pages are still
// enumerated from disk, so a page that exists is checked whether or not anybody listed it.
const GUIDES = new Set(GUIDE_PAGES.map(p => p.file));
const LEGACY_REDIRECTS = new Set(REDIRECT_PAGES.map(p => p.file));

const APP_PAGES = readdirSync(ROOT)
    .filter(f => f.endsWith('.html') && !GUIDES.has(f) && !LEGACY_REDIRECTS.has(f))
    .sort();

/** Every root module the app ships, minus the enhancer itself — `select-sheet.js` calls
 *  `enhanceSelect` on its own behalf, and counting that would make the resolver's job impossible
 *  for no gain. `service-worker.js` is a classic worker and builds no UI. */
const MODULES = readdirSync(ROOT)
    .filter(f => f.endsWith('.js') && f !== 'select-sheet.js' && f !== 'service-worker.js'
        && f !== 'eslint.config.js')
    .sort();

/** The browser suite's sources for contracts 9 and 10: every spec AND the helpers the specs share (test audit, 22 Dec
 *  2026). Only `*.spec.js` was read, and the helpers assert too (helpers.js, admin-helpers.js, calendar-helpers.js):
 *  a `toBeVisible()` on an enhanced select written into helpers.js passed contract 10. */
const E2E_SOURCES = readdirSync(new URL('e2e/', ROOT)).filter(n => n.endsWith('.js')).sort();

/** shared.css and every app page's stylesheet, from scripts/app-pages.mjs — ONE list for contracts 4,
 *  12 and 13 (test audit, 7 Nov 2026). They each held their own, hand-written, and the three
 *  disagreed with one another and with the registry: none read trains.css or newlink.css, and
 *  contract 12 did not read overtime.css either. */
const APP_STYLESHEETS = appStylesheetFiles();   // every FILE, a split sheet's parts included (STYLESHEET_PARTS)

/**
 * The selects that stay native, and WHY. A key is `<file>#<id>` or `<file>.<first-class>` — whatever
 * identifies the control at its construction site, which is the only handle a static scan has.
 *
 * Adding a row here is a DECISION and is expected to read like one. "It was easier" is not a reason;
 * neither is "nobody asked for it".
 */
const NATIVE_BY_DECISION = {
    'index.html#monthJumpMonth':
        'The month-jump pair sits INSIDE a lightbox. A sheet over a dialog is a second modal layer '
        + 'for a 12-item list, which is more chrome than the list is worth. DECISIONS.md, 8 Sep 2026.',
    'index.html#monthJumpYear':
        'The other half of the month-jump pair, and native for the same reason. DECISIONS.md.',
    'links-selector.html#monthJumpMonth':
        'The Calendar\'s month-jump pair, on the Links Selector (owner, 28 Nov 2026): the same picker, native for the '
        + 'same reason as on index.html.',
    'links-selector.html#monthJumpYear':
        'The other half of the Links Selector\'s month-jump pair, native for the same reason.',

    // `login-overlay.js#loginGrade` / `#loginName` were held here as an OPEN OWNER DECISION rather
    // than an approval. The decision was taken on 9 Sep 2026 (external review) and they are now
    // ENHANCED, so the exemptions are gone rather than reworded — an exemption that outlives its
    // reason is how a guard stops guarding. The review's argument was the one the module was built
    // on, turned back on the app: the Calendar stopped handing a ~50-name roster to Android's
    // full-bleed radio sheet at v23.33, while the sign-in page — the FIRST dropdown anybody touches,
    // the same roster, on all six protected pages plus the Calendar's front door — still did.

    'admin.html#alMember':
        'NOT A CONTROL — a `hidden` value holder the save path reads. The member is chosen ONCE, in '
        + 'the top bar; `.al-member-field` was `display:none` from the member context bar\'s arrival, for '
        + 'the same reason, and was removed on 10 Nov 2026. It WAS enhanced, v23.33 to v23.74, and that built a second, '
        + 'fully operable member picker inside the card: picking a name there moved the value the '
        + 'SAVE writes to while the top bar, "Recording for", the AL banner, the week grid and Saved '
        + 'Changes all stayed on the previous member, so the card would have recorded leave against '
        + 'one person under another person\'s name and entitlement. Owner-reported, 14 Sep 2026. '
        + 'Enhancing it again re-creates that; delete the select instead, if its consumers ever stop '
        + 'needing a value to read.',
    'admin.html#sickMember':
        'The Absence card\'s half of the same pair, hidden and native for the same reason — and it '
        + 'carried the identical phantom picker, just one card further down where it was less likely '
        + 'to be noticed first.',

    'link-designer-generator-targets.js.gen-slot-time':
        'One per shift slot, inside the generator target TABLE — a dense grid of times a designer '
        + 'sets in a run, not fields read one at a time. Replacing every cell of a table with a '
        + 'sheet trigger is a different interaction from replacing a field, and it is a design '
        + 'question for the owner rather than a mechanical conversion. Designer-only surface.',

    // The Link Designer inline grid-cell editor (`link-designer-app.js` then, `link-designer-grid.js` since 25 Nov 2026) WAS
    // listed here, and is not any more: v23.38 converted it, and the conversion is why the
    // detached-select rule above exists. The editor now builds a select purely to parse its own
    // options and hands the groups to `openOptionSheet`, which is the right answer for an ephemeral
    // control the old blur guard would have cancelled.
};

// ────────────────────────────────────────────────────────────────────────────────────────────────
// Reading the tree
// ────────────────────────────────────────────────────────────────────────────────────────────────

/** @typedef {{ key: string, where: string, id: string }} Found */

/** Pull `id` and the first class off a `<select …>` open tag. */
function identify(/** @type {string} */ tag, /** @type {string} */ where) {
    const id = tag.match(/\bid=["']([^"']+)["']/)?.[1] ?? '';
    const cls = tag.match(/\bclass=["']([^"']+)["']/)?.[1]?.trim().split(/\s+/)[1]
             ?? tag.match(/\bclass=["']([^"']+)["']/)?.[1]?.trim().split(/\s+/)[0] ?? '';
    if (id) return { key: `${where}#${id}`, where, id };
    if (cls) return { key: `${where}.${cls}`, where, id: '' };
    return null;
}

/** Every `<select>` this app ships, from all three shapes. */
function findSelects() {
    const found = /** @type {Found[]} */ ([]);
    const unidentified = /** @type {string[]} */ ([]);

    const fromMarkup = (/** @type {string} */ src, /** @type {string} */ where) => {
        for (const m of strip(src).matchAll(/<select\b[^>]*>/g)) {
            const hit = identify(m[0], where);
            if (hit) found.push(hit);
            else unidentified.push(`${where}: ${m[0]} — no id and no class, so nothing can name it`);
        }
    };

    for (const page of APP_PAGES) fromMarkup(read(page), page);

    for (const f of MODULES) {
        const src = strip(read(f));
        fromMarkup(src, f);                       // shape 3: a <select> inside a template literal
        // shape 2: createElement('select'), identified from the lines that dress it
        for (const m of src.matchAll(/(?:\b(?:const|let|var)\s+)?([A-Za-z_$][\w$]*)\s*=\s*document\.createElement\(\s*['"]select['"]\s*\)/g)) {
            const ident = m[1];
            const after = src.slice(m.index, m.index + 600);
            // A DETACHED select is not a control. `link-designer-grid.js` builds one purely to turn an
            // options string into the sheet's grouped shape via `readGroups`, and never inserts it
            // — so there is no OS popup to replace and nothing for a reader to open. Recognised per
            // SELECT, by this variable reaching `readGroups`, rather than per MODULE by the file
            // importing it: `link-designer-generator-targets.js` both imports the enhancer and ships native
            // selects, which is exactly how a module-level answer reported them as covered.
            if (new RegExp(`readGroups\\(\\s*${ident}\\b`).test(src)) continue;
            const id  = after.match(/\.id\s*=\s*['"]([^'"]+)['"]/)?.[1] ?? '';
            const cls = after.match(/\.className\s*=\s*['"]([^'"]+)['"]/)?.[1]?.split(/\s+/)[0] ?? '';
            if (id) found.push({ key: `${f}#${id}`, where: f, id });
            else if (cls) found.push({ key: `${f}.${cls}`, where: f, id: '' });
            else unidentified.push(`${f}: createElement('select') with no id or className set near it`);
        }
    }
    return { found, unidentified };
}

/** Every select id the app actually enhances, resolved from the call sites. */
function findEnhanced() {
    const ids = new Set();
    const unresolved = /** @type {string[]} */ ([]);
    for (const f of MODULES) {
        const src = strip(read(f));
        for (const m of src.matchAll(/initSelectSheets\(\s*\[([\s\S]*?)\]\s*[,)]/g)) {
            const specs = [...m[1].matchAll(/\bid:\s*['"]([^'"]+)['"]/g)].map(x => x[1]);
            if (!specs.length) unresolved.push(`${f}: initSelectSheets([…]) with no readable ids`);
            for (const id of specs) ids.add(id);
        }
        for (const m of src.matchAll(/\benhanceSelect\(\s*([^,)]+)/g)) {
            const arg = m[1].trim();
            const direct = arg.match(/getElementById\(\s*['"]([^'"]+)['"]/);
            if (direct) { ids.add(direct[1]); continue; }
            const ident = /^[A-Za-z_$][\w$]*$/.test(arg) ? arg : null;
            const decl = ident
                && src.match(new RegExp(`\\b${ident}\\s*=[\\s\\S]{0,200}?getElementById\\(\\s*['"]([^'"]+)['"]`));
            if (decl) { ids.add(decl[1]); continue; }
            // A select resolved by ID but SCOPED to a root: `x = overlay.querySelector('#id')`.
            // Taught to the scan on 9 Sep 2026 rather than reshaped in the source, which is what
            // this file's own instruction says to do when it meets something it cannot name.
            // `login-overlay.js` is right to scope: it mounts either as a fixed modal or INLINE in
            // a host element (the Calendar's front door), so two instances can exist and
            // `document.getElementById` would find whichever came first. Only an `#id` selector is
            // resolved — a class or descendant selector names no single control and must stay
            // unresolved rather than be guessed at.
            const scoped = ident
                && src.match(new RegExp(`\\b${ident}\\s*=[\\s\\S]{0,200}?querySelector\\(\\s*['"]#([\\w-]+)['"]`));
            if (scoped) { ids.add(scoped[1]); continue; }
            // A select the page BUILDS: `x = document.createElement('select'); x.id = '…'`. The
            // account-status filter is this shape because it does not exist until its card's read
            // returns. Resolved from the `.id =` that follows, which is the same handle the
            // construction-site scan above uses.
            const built = ident
                && src.match(new RegExp(`\\b${ident}\\s*=\\s*document\\.createElement\\(\\s*['"]select['"]\\s*\\)[\\s\\S]{0,300}?\\b${ident}\\.id\\s*=\\s*['"]([^'"]+)['"]`));
            if (built) { ids.add(built[1]); continue; }
            unresolved.push(`${f}: enhanceSelect(${arg}) — cannot resolve which select this is`);
        }
    }
    return { ids, unresolved };
}

/** Selector → declarations, for every rule in a stylesheet. Comments stripped first. */
function selectorsOf(/** @type {string} */ css) {
    return (strip(css).match(/[^{}]+\{[^{}]*\}/g) || [])
        .map(r => r.slice(0, r.indexOf('{')).trim().replace(/\s+/g, ' '))
        .filter(Boolean);
}

// ────────────────────────────────────────────────────────────────────────────────────────────────
// Contract 1 — the scan can read what it is checking
// ────────────────────────────────────────────────────────────────────────────────────────────────

test('the guard can read every select and every enhancement call', () => {
    // A check that SKIPS what it cannot parse passes by not looking, which is the failure
    // pre-commit-parity.test.mjs was written about. An unreadable construction site fails here.
    const { unidentified } = findSelects();
    const { unresolved }   = findEnhanced();
    assert.deepEqual([...unidentified, ...unresolved], [],
        'the scan hit something it could not name — fix the source or teach the scan, never skip it');

    assert.ok(APP_PAGES.length >= 7, `expected the app pages, found ${APP_PAGES.join(', ') || 'none'}`);
    assert.ok(MODULES.length > 50, `expected the app modules, found ${MODULES.length}`);
});

// ────────────────────────────────────────────────────────────────────────────────────────────────
// Contract 2 — every select is enhanced, or native by decision
// ────────────────────────────────────────────────────────────────────────────────────────────────

test('every <select> the app ships is enhanced, or native with a reason', () => {
    const { found } = findSelects();
    const { ids }   = findEnhanced();
    const undeclared = found
        .filter(s => !(s.id && ids.has(s.id)))
        .filter(s => !(s.key in NATIVE_BY_DECISION))
        .map(s => s.key);
    assert.deepEqual([...new Set(undeclared)].sort(), [],
        'a native <select>. Enhance it with select-sheet.js, or add it to NATIVE_BY_DECISION with '
        + 'the reason — an undeclared one is indistinguishable from an oversight');
});

test('every reason in NATIVE_BY_DECISION is a real reason, not a placeholder', () => {
    for (const [key, why] of Object.entries(NATIVE_BY_DECISION)) {
        assert.ok(why.trim().length >= 60, `${key}: the reason is too short to BE a reason`);
    }
});

// ────────────────────────────────────────────────────────────────────────────────────────────────
// Contract 3 — a declaration that no longer names anything has stopped guarding
// ────────────────────────────────────────────────────────────────────────────────────────────────

test('no declared native select has been removed or quietly enhanced', () => {
    const { found } = findSelects();
    const { ids }   = findEnhanced();
    const keys = new Set(found.map(s => s.key));
    const stale = Object.keys(NATIVE_BY_DECISION).filter(k => !keys.has(k));
    assert.deepEqual(stale, [],
        'declared native, but no such <select> exists any more — delete the row');
    const contradicted = found.filter(s => s.key in NATIVE_BY_DECISION && s.id && ids.has(s.id));
    assert.deepEqual(contradicted.map(s => s.key), [],
        'declared native AND enhanced — one of the two is wrong');
});

// ────────────────────────────────────────────────────────────────────────────────────────────────
// Contract 4 — an ID rule on an enhanced select needs a #<id>Trigger counterpart
// ────────────────────────────────────────────────────────────────────────────────────────────────

test('every id-level CSS rule on an enhanced select also names its trigger', () => {
    // A class travels to the trigger for free — `select-sheet.js` copies `select.className` onto the
    // button. An id cannot travel, so an id rule styles a control the reader can no longer see, and
    // the trigger silently takes whatever the generic rules give it. Nothing throws; the field just
    // looks wrong, in a state (`:disabled`) that no screenshot baseline captures.
    const { ids } = findEnhanced();
    const misses = /** @type {string[]} */ ([]);
    const allSelectors = APP_STYLESHEETS.flatMap(f => selectorsOf(read(f)).map(s => ({ f, s })));
    let idRules = 0;
    for (const id of ids) {
        for (const { f, s } of allSelectors) {
            for (const m of s.matchAll(new RegExp(`#${id}(:[a-z-]+)?(?![\\w-])`, 'g'))) {
                idRules++;
                const suffix = m[1] ?? '';
                const wanted = `#${id}Trigger${suffix}`;
                // IN THE SAME RULE (test audit, 7 Nov 2026). This asked whether ANY rule anywhere named
                // the trigger, so taking `#periodSelectTrigger` out of `#periodSelect,
                // #periodSelectTrigger {` — the very rule this message points at — passed: another rule
                // mentioned the trigger, and the pay-period picker lost its width, border, 16px text
                // and chevron. A counterpart in another rule can carry different declarations.
                if (new RegExp(`${wanted}(?![\\w-])`).test(s)) continue;
                misses.push(`${f}: "${s}" styles #${id}${suffix} but does not name ${wanted} in the same rule`);
            }
        }
    }
    // Guard the guard: paycalc.css's `#periodSelect` rules are the shape this contract cites, so a
    // scan that read none of them would be checking nothing.
    assert.ok(idRules >= 1, 'no id rule on an enhanced select was found — the scan is wrong');
    assert.deepEqual([...new Set(misses)].sort(), [],
        'add the trigger beside the select in the same rule — see #periodSelect in paycalc.css');
});

// ────────────────────────────────────────────────────────────────────────────────────────────────
// Contract 5 — a classless enhanced select depends on element rules, so the page must extend them
// ────────────────────────────────────────────────────────────────────────────────────────────────

test('a page whose enhanced selects carry no class of their own names .fieldpick in its CSS', () => {
    // Most enhanced selects are bare `<select id="…">` — every pixel of their look comes from the
    // page's `select { … }` element rules, and a class selector cannot inherit an element one. Such
    // a page has to have extended those rules to `.fieldpick`, or its trigger renders as the shared
    // default rather than as that page's field. A select WITH a class is fine: the class travels.
    const { ids } = findEnhanced();
    const PAGE_CSS = pageStylesheets();   // scripts/app-pages.mjs (v24.52)
    const missing = /** @type {string[]} */ ([]);
    let checked = 0;
    for (const [page, css] of Object.entries(PAGE_CSS)) {
        const markup = strip(read(page));
        const classless = [...markup.matchAll(/<select\b[^>]*>/g)]
            .filter(m => !/\bclass=/.test(m[0]))
            .map(m => m[0].match(/\bid=["']([^"']+)["']/)?.[1] ?? '')
            .filter(id => id && ids.has(id));
        // A page's declared second sheet counts (`alsoCss`): the Links Selector's pickers are the Calendar's, styled by index.css.
        const also = (APP_PAGE_LIST.find(p => p.file === page)?.alsoCss ?? []).flatMap(sheetFiles).map(read).join('\n');
        // Read with the comments out: a sentence ABOUT `.fieldpick` is not a rule that styles one.
        if (classless.length) checked++;
        if (classless.length && !strip(sheetFiles(css).map(read).join('\n') + also).includes('.fieldpick')) {
            missing.push(`${page}: ${classless.join(', ')} carry no class, and ${css} never names .fieldpick`);
        }
    }
    // Guard the guard: Admin, the Calendar and the Pay Calculator each have a bare `<select id>` that is enhanced.
    assert.ok(checked >= 3, `only ${checked} pages were found with a classless enhanced select — the scan is reading nothing`);
    assert.deepEqual(missing, [],
        'name .fieldpick beside the page\'s `select` field rules — see admin.css or index.css');
});

// ────────────────────────────────────────────────────────────────────────────────────────────────
// Contract 6 — nothing may FOCUS an enhanced select
// ────────────────────────────────────────────────────────────────────────────────────────────────

test('no ENHANCED select is `hidden` — a hidden select is a value holder, not a control', () => {
    // THE DEFECT THIS EXISTS FOR, reported by the owner on 14 Sep 2026 and reproduced before fixing.
    //
    // `enhanceSelect` builds a NEW element for the trigger, so it inherits the select's classes and
    // nothing else — `hidden` did not carry. Admin's `#alMember` and `#sickMember` are `hidden` on
    // purpose: they are retired dropdowns kept only so the save path has a value to read, the member
    // being chosen once in the top bar. v23.33 put both in the `initSelectSheets` list, and each card
    // grew a second member picker that looked exactly like one of the page's own fields.
    //
    // It was not merely cosmetic. Picking a name there moved `alMember.value` — WHAT THE SAVE WRITES
    // TO — while the top bar, "Recording for", the AL banner, the week grid and Saved Changes all
    // stayed on the previous member. The card would have recorded somebody's leave against another
    // person's name and entitlement figures, and every label on screen agreed with each other and
    // with the wrong answer.
    //
    // `enhanceSelect` now mirrors `hidden` onto its trigger, so this can no longer produce a phantom
    // control. This test refuses the situation one step earlier: a hidden select in an enhancement
    // list is a control nobody can see, which means it was either hidden by mistake or enhanced by
    // mistake. Neither is worth shipping, and the fix is to decide which.
    const { ids } = findEnhanced();
    const offenders = [];
    for (const page of APP_PAGES) {
        const src = strip(read(page));
        for (const tag of src.match(/<select\b[^>]*>/g) || []) {
            const id = tag.match(/\bid=["']([^"']+)["']/)?.[1];
            if (!id || !ids.has(id)) continue;
            if (/\bhidden\b(?!\s*=\s*["']false)/.test(tag)) {
                offenders.push(`${page}#${id} — enhanced, but the markup hides it`);
            }
        }
    }
    assert.deepEqual(offenders, [],
        'a hidden <select> must not be enhanced: either drop it from the initSelectSheets list '
        + '(it is a value holder) or stop hiding it (it is a real control)');
});

test('no module calls .focus() on a select that is enhanced', () => {
    // An enhanced select is 1px, transparent, `pointer-events: none`, `tabindex="-1"` and
    // `aria-hidden` — it is the value holder, not the control. `.focus()` on it therefore sends a
    // keyboard or screen-reader user somewhere that is not on the page: focus leaves the visible
    // UI, nothing throws, nothing renders differently, and the only person who finds out is the one
    // navigating by keyboard. There is no axe rule for it and no screenshot shows it.
    //
    // The app had exactly one of these, and it was introduced by an ENHANCEMENT rather than written
    // wrong: `filterSelect.focus()` on Operations' account-status card was correct for three
    // releases and became wrong the moment the select was enhanced, in the same commit. That is the
    // shape this contract exists for — the call site does not change, so nothing draws the eye to it.
    //
    // Focus the TRIGGER instead: `select-sheet.js` gives it the id `<selectId>Trigger`.
    const { ids } = findEnhanced();
    const offenders = /** @type {string[]} */ ([]);
    for (const f of MODULES) {
        const src = strip(read(f));
        // `.focus(` with or without arguments (test audit, 7 Nov 2026). The pattern was `.focus()`, so
        // `sel.focus({ preventScroll: true })` — the idiom eight modules use — passed on an enhanced
        // select: same wrong destination, one argument longer.
        for (const m of src.matchAll(/([A-Za-z_$][\w$]*)\s*\??\.focus\s*\(/g)) {
            const ident = m[1];
            // Which select is this identifier? ONLY what the FILE says it is — resolved from a
            // `getElementById` or a `createElement` in the same source. Matching the identifier's
            // NAME against the enhanced ids was the first cut and it is wrong in the direction that
            // wastes a maintainer's afternoon: an identifier is file-local and an id is page-global,
            // so `login-overlay.js`'s own `gradeSelect` variable — a select that is native by
            // decision, on a different page — was reported as paycalc's enhanced `#gradeSelect`.
            const decl = src.match(new RegExp(`\\b${ident}\\s*=[\\s\\S]{0,200}?getElementById\\(\\s*['"]([^'"]+)['"]`));
            const built = src.match(new RegExp(`\\b${ident}\\s*=\\s*document\\.createElement\\(\\s*['"]select['"]\\s*\\)[\\s\\S]{0,300}?\\b${ident}\\.id\\s*=\\s*['"]([^'"]+)['"]`));
            const resolved = decl?.[1] ?? built?.[1] ?? '';
            if (resolved && ids.has(resolved)) offenders.push(`${f}: ${ident}.focus() — #${resolved} is enhanced; focus #${resolved}Trigger instead`);
        }
        // …and the inline shape, which has no identifier to resolve at all.
        for (const m of src.matchAll(/getElementById\(\s*['"]([^'"]+)['"]\s*\)\s*\??\.focus\s*\(/g)) {
            if (ids.has(m[1])) offenders.push(`${f}: getElementById('${m[1]}').focus() — enhanced; focus #${m[1]}Trigger instead`);
        }
    }
    assert.deepEqual([...new Set(offenders)].sort(), []);
});

// ────────────────────────────────────────────────────────────────────────────────────────────────
// CONTRACT 8 — A PROGRAMMATIC SELECTION SAYS SO
// ────────────────────────────────────────────────────────────────────────────────────────────────
// `option.selected = true` and `selectedIndex = n` change what a select HOLDS while mutating no
// attribute (`selected` is not reflected to the content attribute) and firing no event. Nothing can
// observe them — not the `change`/`input` listeners, not the MutationObserver — so the enhanced
// trigger, which is the only thing a reader sees, keeps whatever it last painted.
//
// That is not a theoretical shape. Two pages set their selects through a helper built on it, which
// leaves a select as it was when the value is not offered (`.value` would empty it): `_setSelectPeriod`
// (paycalc-periods.js) and `_setSelectValue` (admin-app.js). They were written believing iOS Safari
// ignores `.value` on a select with `<optgroup>`s; WebKit does not (measured 10 Nov 2026, desktop and
// iPhone emulation — select-sheet.js has it). Measured at v23.41, before the fix: ←/→/a tax-year jump left
// the pay-period picker naming "25 Sept 2026" over a page computing 11 Apr 2025, and switching
// member on Change a Shift left the AL and Absence pickers naming the previous person.
//
// The three ACCEPTED signals, in the order they actually occur:
//   · a `dispatchEvent` — the helper saying so, which is the fix;
//   · an option REBUILD in the same function (`createElement('option')` / `new Option` /
//     `innerHTML`) — the childList mutation the observer already watches;
//   · a `disabled` write — an observed attribute, and the reason admin's self-service lock
//     survived this by accident rather than by design.
test('a selection changed in code announces itself, or rebuilds, or disables', () => {
    /** Every id the app enhances — reuses the resolver the contracts above are built on. */
    const ids = findEnhanced().ids;
    const offenders = [];
    for (const f of MODULES) {
        const src = strip(read(f));
        if (!/\.selected\s*=|\.selectedIndex\s*=/.test(src)) continue;
        // Only modules that can reach an enhanced select at all. A module with none of these ids is
        // out of scope — this guards the enhancement, not every select in the world.
        if (![...ids].some(id => src.includes(id)) && !/enhanceSelect|initSelectSheets/.test(src)) continue;

        // Split on function boundaries and judge each body on its own. Crude, and deliberately so:
        // the alternative is a parser, and what this needs to know is only "is the announcement
        // anywhere near the assignment".
        const bodies = src.split(/\n(?=\s*(?:export\s+)?(?:async\s+)?function\s|\s*[A-Za-z_$][\w$]*\s*[:=]\s*(?:async\s*)?\()/);
        for (const body of bodies) {
            if (!/\.selected\s*=\s*(?!false)|\.selectedIndex\s*=/.test(body)) continue;
            const announced = /dispatchEvent\s*\(/.test(body);
            const rebuilds  = /createElement\(\s*['"]option['"]|new Option\(|\.innerHTML\s*=/.test(body);
            const disables  = /\.disabled\s*=/.test(body);
            if (!announced && !rebuilds && !disables) {
                const line = body.split('\n').find(l => /\.selected\s*=|\.selectedIndex\s*=/.test(l)) || '';
                offenders.push(`${f}: ${line.trim().slice(0, 90)} — changes the selection with no signal the trigger can hear`);
            }
        }
    }
    assert.deepEqual(offenders.sort(), [],
        'dispatch an `input` event after setting the selection (see `_setSelectPeriod`)');
});

// ────────────────────────────────────────────────────────────────────────────────────────────────
// CONTRACT 9 — A TEST READS THE FACE, NOT THE BUTTON
// ────────────────────────────────────────────────────────────────────────────────────────────────
// The trigger holds TWO spans: `.fieldpick-face` (what is shown) and `.fieldpick-sizer` (a hidden
// copy of the widest option, added at v23.39 so the control does not resize when its value
// changes). A `toHaveText` on the button therefore sees the label TWICE — "CEA / BilingualCEA /
// Bilingual". Four tests written against the trigger passed before the sizer landed and failed on
// CI after it, which is a whole CI round-trip to learn something a grep can say in a second.
test('no spec asserts text on a trigger button instead of its face', () => {
    const offenders = [];
    assert.ok(E2E_SOURCES.length > 50 && E2E_SOURCES.includes('helpers.js'), `expected the browser suite, found ${E2E_SOURCES.length} files`);
    for (const f of E2E_SOURCES) {
        // Per TEST, not per file. `trigger` is the obvious name for this variable and several tests
        // in one spec use it, so a file-wide search paired one test's locator with another test's
        // assertion — contract 6's lesson (resolve from the declaration, never from the name)
        // arriving a second time by a different route.
        for (const block of strip(read(`e2e/${f}`)).split(/\n(?=test(?:\.\w+)?\s*\()/)) {
            for (const m of block.matchAll(/locator\(\s*['"`]([^'"`]*Trigger)['"`]\s*\)/g)) {
                const sel = m[1];
                if (sel.includes('fieldpick-face')) continue;
                const varName = (block.slice(Math.max(0, m.index - 80), m.index)
                    .match(/(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:[A-Za-z_$][\w$]*\s*\.\s*)?$/) || [])[1];
                const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                // The assertion must be ON the locator, not merely NEAR it. A `{0,40}` window read
                // `expect(trigger).toBeVisible(); await expect(face).toHaveText(…)` as a hit — the
                // same proximity trap paycalc-notice-order.test.mjs records, and it fires on the
                // FIXED code, which is the worst direction for a guard to be wrong in.
                const textAssert = varName
                    ? new RegExp(`expect\\(\\s*${varName}\\s*\\)\\s*(?:\\.not)?\\s*\\.toHaveText`)
                    // `\\)?` for the inline shape's OWN closing paren: `expect(page.locator('#x')).toHaveText`
                    // puts a second `)` between the locator and the assertion, and without it the
                    // whole no-variable branch was unreachable — it passed a reintroduced defect.
                    : new RegExp(`locator\\(\\s*['"\`]${esc}['"\`]\\s*\\)\\s*\\)?\\s*(?:\\.not)?\\s*\\.toHaveText`);
                if (textAssert.test(block)) offenders.push(`e2e/${f}: '${sel}' asserted with toHaveText — read '${sel} .fieldpick-face' (the button also carries the hidden sizer)`);
            }
        }
    }
    assert.deepEqual([...new Set(offenders)].sort(), []);
});

// ────────────────────────────────────────────────────────────────────────────────────────────────
// CONTRACT 10 — A TEST NEVER MEASURES, OR LOOKS AT, THE ENHANCED SELECT
// ────────────────────────────────────────────────────────────────────────────────────────────────
// An enhanced `<select>` is a 1px `aria-hidden` VALUE HOLDER. It still holds the value, and reading
// that is right — `selectOption`, `toHaveValue`, `inputValue`, an `option` count. What it no longer
// has is a BOX. So a geometry or visibility assertion on it is wrong in one of two ways, and the
// two are not equally visible:
//
//   · FALSE FAIL — a measurement returns 1. `settings.spec.js`'s "settings login fields are styled
//     full-width" read `#loginGrade`'s width and went red the moment v23.49 enhanced the sign-in
//     pair, on a card that was rendering perfectly. Loud, and fixed the same hour.
//   · FALSE PASS — `toBeVisible()` keeps passing. Playwright calls a 1px element with no
//     `visibility: hidden` visible, so the assertion survives the enhancement and stops meaning
//     anything: the control the reader actually uses could be absent, unstyled or behind another
//     layer and the line would not notice. **This is the dangerous half**, and there were FIVE of
//     them the day this contract was written — including `calendar-pin.spec.js`'s (now `calendar-access.spec.js`) proof that a
//     LOCKED Calendar shows a name control, in the file whose whole job is that proof.
//
// The fix at every site is the same: assert on `#<id>Trigger`, which is what the reader sees. That
// is strictly stronger than what the select ever proved, because the trigger only exists and only
// fills its field if the enhancement ran AND its CSS resolved.
//
// Scoped to the e2e specs: this is about a rendered page, and the unit suites have no box to read.
test('no e2e assertion measures or looks at an enhanced select', () => {
    const ids = findEnhanced().ids;
    // What a value holder may still be asked. Everything else on this list is about a BOX.
    const BOX = /toBeVisible|toBeHidden|toBeInViewport|boundingBox|toHaveCSS|toHaveScreenshot|scrollIntoView/;
    const offenders = [];
    assert.ok(E2E_SOURCES.length > 50 && E2E_SOURCES.includes('helpers.js'), `expected the browser suite, found ${E2E_SOURCES.length} files`);
    for (const f of E2E_SOURCES) {
        const src = strip(read(`e2e/${f}`));
        src.split('\n').forEach((line, i) => {
            for (const id of ids) {
                const esc = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                // The id must END the selector — `'#loginGrade option'` is a different subject and
                // counting its options is exactly the legitimate use this must not report.
                const onTheSelect = new RegExp(`locator\\(\\s*['"\`]#${esc}['"\`]\\s*\\)\\s*\\)?\\s*(?:\\.not)?\\s*\\.(?:${BOX.source})`);
                if (onTheSelect.test(line)) {
                    offenders.push(`e2e/${f}:${i + 1}: '#${id}' — an enhanced select has no box; `
                        + `assert on '#${id}Trigger'`);
                }
            }
        });
    }
    assert.deepEqual(offenders.sort(), [],
        'assert on the TRIGGER: the select is a 1px aria-hidden value holder, so toBeVisible() on '
        + 'it passes whatever the control looks like');
});

// ────────────────────────────────────────────────────────────────────────────────────────────────
// CONTRACT 11 — `select.value = x` IS ALSO A SILENT SELECTION CHANGE
// ────────────────────────────────────────────────────────────────────────────────────────────────
// Contract 8 covers `.selected =` and `.selectedIndex =`, which is how v23.42's defect was written.
// It is not how the next one will be: `select.value = 'CEA'` is the idiomatic way to set a select,
// and it is exactly as silent — no attribute mutates, no event fires, and the trigger goes on
// showing the previous label while the select holds the new value. That is the v23.42 symptom
// precisely: the pay-period picker naming the wrong TAX YEAR, the AL and Absence pickers the wrong
// PERSON.
//
// Both `.value =` writes in the tree today are safe, and it is worth being honest about why: each
// sits beside an `innerHTML` options rebuild, which is a childList mutation the observer already
// watches, so the repaint happens for a reason the author did not have to think about. Delete the
// rebuild — a perfectly reasonable refactor — and both break with nothing failing anywhere. That is
// adjacency, not a guard, and this is the guard.
//
// The escapes are Contract 8's, plus the paint handle `enhanceSelect` returns, because calling it
// is the direct and honest way to say "repaint now". Scoped to handles this file can PROVE are
// enhanced selects — a bare `.value =` is `passwordInput.value = ''` far more often than it is a
// select, and a contract that cried wolf on those would be switched off within a week.
/**
 * Files whose `.value =` writes are safe because they run BEFORE the select is enhanced — the
 * trigger's very first paint then reads the value they wrote, so there is nothing to announce.
 *
 * That is a real and reasonable pattern, and it is also invisible from the file doing the writing:
 * `paycalc-settings.js`'s `loadSettings` is safe entirely because of two line numbers in
 * `paycalc-app.js`. Move `initSelectSheets` above `loadSettings()`, or call `loadSettings` a second
 * time after boot, and three controls in the Settings card silently show stale labels — one of them
 * the GRADE, which is what the pay rates are read from.
 *
 * So the exemption is not a note, it is a CONDITION: it holds only while the ordering it depends on
 * is still true, checked below. Break the order and the exemption evaporates and this contract
 * fails, which is the whole point of writing it down this way rather than as a sentence.
 */
const SAFE_BY_DECISION = {
    'paycalc-settings.js': {
        why: 'loadSettings() populates the controls at boot, BEFORE initSelectSheets enhances them, '
            + "so the trigger's first paint reads the loaded value",
        // The condition, not a promise: reverse these two and three Settings controls — one of them
        // the GRADE the pay rates are read from — silently show stale labels.
        holds: () => orderedIn('paycalc-app.js', /\bloadSettings\s*\(\s*\)/, /\binitSelectSheets\s*\(/),
        lapsed: 'paycalc-app.js no longer runs loadSettings() before initSelectSheets()',
    },
    // The Grade box's load moved out of loadSettings() with the dated grade (v26.00) and is still
    // CALLED by it, so it is still a write before the enhancement — and only while it stays that.
    'paycalc-grade-setting.js': {
        why: 'loadGradeSetting() is called by loadSettings(), which runs BEFORE initSelectSheets enhances '
            + "the Grade box, so the trigger's first paint reads the loaded grade",
        holds: () => orderedIn('paycalc-app.js', /\bloadSettings\s*\(\s*\)/, /\binitSelectSheets\s*\(/)
            && /export function loadSettings\b[\s\S]*?\bloadGradeSetting\s*\(\s*\)/.test(strip(read('paycalc-settings.js'))),
        lapsed: 'loadGradeSetting() is no longer called by loadSettings(), or paycalc-app.js no longer runs '
            + 'loadSettings() before initSelectSheets()',
    },
    'admin-app.js': {
        why: 'the month filter is written and then renderTable() rebuilds its whole option list, '
            + 'restoring the value it just read — a childList mutation the observer watches',
        // THE MONTH FILTER ONLY (whole-app check, 10 Nov 2026). Unscoped, the row excused every
        // enhanced select in the file, so a silent `fieldMember.value = …` — the member picker, whose
        // stale label is the v23.42 wrong-PERSON symptom — passed this contract. Measured before scoping.
        handles: ['monthFilter'],
        // renderTable lives in another module, which is why this is a row rather than a resolver
        // hop. The condition is the thing that actually makes it safe, so that is what is checked.
        holds: () => {
            const t = strip(read('admin-saved-changes.js'));
            return /overridesMonthFilter\.innerHTML\s*=/.test(t)
                && /prevValue\s*=[\s\S]{0,120}?overridesMonthFilter\.value/.test(t);
        },
        lapsed: 'admin-saved-changes.js renderTable() no longer rebuilds #overridesMonthFilter '
            + 'while preserving its selected value',
    },
};

/** True while `first` still appears before `then` in the named file. */
function orderedIn(/** @type {string} */ file, /** @type {RegExp} */ first, /** @type {RegExp} */ then) {
    const src = strip(read(file));
    const a = src.search(first);
    const b = src.search(then);
    return a !== -1 && b !== -1 && a < b;
}

/** Did this body tell THIS control that its value changed? */
function announces(/** @type {string} */ body, /** @type {string|null} */ h) {
    if (!h) return /dispatchEvent\s*\(/.test(body);
    return new RegExp(`\\b${h}\\.dispatchEvent\\s*\\(`).test(body);
}

/**
 * Was THIS control's option list rebuilt — here, or in a local function this body calls?
 *
 * BOTH ESCAPES ARE HANDLE-SPECIFIC, and that was learned by mutation. The first cut asked only
 * whether the body dispatched or rebuilt ANYTHING, and deleting the grade's `dispatchEvent` from
 * `login-overlay.js` sailed straight through it — the body also calls `syncName()`, which repaints
 * the NAME select. A repaint of a different control is not a repaint of this one, and a guard that
 * accepts one is guarding a coincidence.
 */
function rebuilt(/** @type {string} */ src, /** @type {string} */ body, /** @type {string|null} */ h) {
    const shapes = (/** @type {string} */ n) => new RegExp(
        `\\b${n}\\.innerHTML\\s*=|\\b${n}\\.appendChild\\(|\\b${n}\\.replaceChildren\\(`);
    if (!h) return /\.innerHTML\s*=|\.appendChild\(|\.replaceChildren\(/.test(body);
    if (shapes(h).test(body)) return true;
    // One level, and deliberately only within this file. Following imports was tried and turned
    // into a small static analyser — windows to tune, each one a place to be quietly wrong — which
    // is the clever generalisation this file's own header says failed last time. A cross-module
    // rebuild gets a row in SAFE_BY_DECISION instead, where a person can read the reason.
    for (const m of body.matchAll(/\b([A-Za-z_$][\w$]*)\s*\(/g)) {
        const fn = m[1];
        if (['if', 'for', 'while', 'switch', 'catch', 'return', 'function'].includes(fn)) continue;
        const def = src.match(new RegExp(
            `(?:function\\s+${fn}\\s*\\(|\\b${fn}\\s*=\\s*(?:async\\s*)?\\()[\\s\\S]{0,2500}`));
        if (def && shapes(h).test(def[0])) return true;
    }
    return false;
}

test('a `.value =` on an enhanced select announces itself, or rebuilds, or repaints', () => {
    const enhanced = findEnhanced().ids;
    const offenders = [];
    for (const f of MODULES) {
        const src = strip(read(f));
        if (!/\.value\s*=(?!=)/.test(src)) continue;

        // Resolve the local handles that ARE enhanced selects: a variable passed to
        // `enhanceSelect`, or one assigned from an enhanced id.
        const handles = new Set();
        for (const m of src.matchAll(/\benhanceSelect\(\s*([A-Za-z_$][\w$]*)\s*[,)]/g)) handles.add(m[1]);
        for (const id of enhanced) {
            const esc = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            for (const m of src.matchAll(new RegExp(
                `\\b([A-Za-z_$][\\w$]*)\\s*=[^;]{0,120}?(?:getElementById\\(\\s*['"]${esc}['"]`
                + `|querySelector\\(\\s*['"]#${esc}['"])`, 'g'))) handles.add(m[1]);
        }
        // The INLINE shape, which no handle can catch: `(document.getElementById('studentLoan')).value = sl`.
        // Three of `loadSettings`'s writes are written this way, so a handle-only scan under-reports.
        const inlineIds = [...enhanced].filter(id => new RegExp(
            `getElementById\\(\\s*['"]${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"]\\s*\\)[^;\\n]{0,40}\\.value\\s*=(?!=)`)
            .test(src));
        if (!handles.size && !inlineIds.length) continue;

        // PER FUNCTION BODY, exactly as contract 8 does — and for a reason measured rather than
        // assumed. The first cut used a +/-8 line window and reported both of `paycalc-settings.js`'s
        // writes as defects. They are not: `buildPensionFromSelect` rebuilds the whole option list
        // with `innerHTML`/`appendChild` about 28 lines above its `.value =`, which is the childList
        // mutation the observer already watches. A line window is the wrong unit for "did anything
        // in this operation tell the trigger" — the function is.
        const bodies = src.split(/\n(?=\s*(?:export\s+)?(?:async\s+)?function\s|\s*[A-Za-z_$][\w$]*\s*[:=]\s*(?:async\s*)?\()/);
        for (const body of bodies) {
            const writes = [];
            for (const h of handles) {
                const m = body.match(new RegExp(`^.*\\b${h}\\.value\\s*=(?!=).*$`, 'm'));
                if (m && !/^\s*(?:\/\/|\*)/.test(m[0])) writes.push({ line: m[0].trim(), handle: h });
            }
            for (const id of inlineIds) {
                const esc = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                const m = body.match(new RegExp(`^.*getElementById\\(\\s*['"]${esc}['"]\\s*\\)[^;\\n]{0,40}\\.value\\s*=(?!=).*$`, 'm'));
                // An inline write has no named handle; the id IS the handle for escape purposes.
                if (m && !/^\s*(?:\/\/|\*)/.test(m[0])) writes.push({ line: m[0].trim(), handle: null });
            }
            if (!writes.length) continue;
            const exempt = SAFE_BY_DECISION[f];
            const excused = !!exempt && exempt.holds();
            for (const { line, handle } of writes) {
                // A row that names its handles vouches for those writes only; any other is judged below.
                if (excused && (!exempt.handles || exempt.handles.includes(String(handle)))) continue;
                // BOTH ESCAPES ARE HANDLE-SPECIFIC, and that was learned by mutation. The first cut
                // asked only whether the BODY dispatched or rebuilt ANYTHING, and deleting the
                // grade's `dispatchEvent` from `login-overlay.js` sailed through it — the body also
                // calls `syncName()`, which repaints the NAME select. A repaint of a different
                // control is not a repaint of this one, and a guard that accepts it is guarding a
                // coincidence.
                if (announces(body, handle) || rebuilt(src, body, handle)) continue;
                offenders.push(`${f}: ${line.slice(0, 90)} — sets an enhanced select with nothing `
                    + `the trigger can hear`
                    + (exempt ? `\n    (its SAFE_BY_DECISION row has LAPSED: ${exempt.lapsed})` : ''));
            }
        }
    }
    assert.deepEqual([...new Set(offenders)].sort(), [],
        'dispatch an `input` event after writing .value, or call the paint handle enhanceSelect '
        + 'returned — otherwise the trigger keeps the old label over the new value');
});

// ────────────────────────────────────────────────────────────────────────────────────────────────
// CONTRACT 12 — A BOX THAT COLLAPSES MUST BE A CONTAINING BLOCK
//
// Every enhanced picker keeps the real `<select>` as a 1px `opacity: 0` value holder at
// `position: absolute`. `overflow: hidden` clips an absolutely-positioned descendant ONLY when the
// clipping element is that descendant's CONTAINING BLOCK — and a `position: static` box is not one.
//
// So a card that collapses with `max-height: 0; overflow: hidden` and no `position` does not
// actually clip its selects. They escape, keep the offset they had while the card was open, and
// hold the DOCUMENT open beneath a card that is visibly 56px tall. Measured on the Pay Calculator
// with only Your Settings collapsed: 517px of empty navy below the disclaimer, the document 2,387px
// against content ending at 1,870. Reported by the owner as "a large gap at the bottom".
//
// THE FIX THAT LOOKED RIGHT AND WAS NOT, recorded because it is the tempting one: pinning the
// selects themselves with `top: 0; left: 0`. It cured the page height and moved the Calendar's
// member select onto the ← Prev button — caught by `e2e/calendar-phone-layout.spec.js`'s overlap guard at six
// widths and two projects. The defect is that the CLIP does not reach the select, not that the
// select is in the wrong place, and the fix has to say so. `position: relative` moves nothing.
//
// Derived, not listed: any rule that collapses a box this way is found and required to position
// itself, so a seventh collapsible card inherits the requirement without anybody remembering it.
test('every box that collapses to zero height is a containing block', () => {
    const files = APP_STYLESHEETS;   // the registry's list, shared with contracts 4 and 13
    const offenders = [];
    let examined = 0;
    for (const f of files) {
        const css = readFileSync(new URL('./' + f, REPO_ROOT_URL), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
        for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
            const [sel, body] = [m[1].trim().replace(/\s+/g, ' '), m[2]];
            if (!/max-height:\s*0/.test(body) || !/overflow:\s*hidden/.test(body)) continue;
            examined++;
            if (!/position:\s*(relative|absolute|sticky|fixed)/.test(body)) offenders.push(`${f}  ${sel.slice(0, 70)}`);
        }
    }
    assert.ok(examined > 0, 'no collapse-to-zero rule found — this contract is checking nothing');
    assert.deepEqual(offenders, [],
        'these boxes collapse with `max-height: 0; overflow: hidden` but are `position: static`, so\n'
        + 'the clip does NOT reach an absolutely-positioned descendant. Every enhanced picker leaves a\n'
        + '1px `<select>` value holder inside one, and it escapes and holds the document open beneath\n'
        + 'a card that looks collapsed — the v23.71 "large gap at the bottom". Add `position: relative`:\n  '
        + offenders.join('\n  '));
});

// ────────────────────────────────────────────────────────────────────────────────────────────────
// CONTRACT 13 — A HIDDEN TRIGGER IS HIDDEN
//
// `enhanceSelect` mirrors `select.hidden` onto the trigger (`btn.hidden = select.hidden`) — the
// guard that stops a retired value holder growing a live-looking picker (14 Sep 2026). But the
// trigger is `display: grid` (the widest-option sizer), and ANY author `display` out-specifies the
// UA `[hidden] { display: none }`. So the mirror set a property that hid nothing, and every test of
// it read the property. page-visibility-parity cannot see this one: the trigger is built in JS with
// no id at the line that hides it. Derived, not listed — every stylesheet rule whose SUBJECT is a
// trigger and which sets a non-`none` display requires the `!important` companion, so a page that
// later styles its trigger's display cannot quietly reopen the hole.
test('a trigger with a display rule still honours `hidden`', () => {
    const files = APP_STYLESHEETS;   // the registry's list, shared with contracts 4 and 12
    const setters = [];
    for (const f of files) {
        const css = readFileSync(new URL('./' + f, REPO_ROOT_URL), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
        for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
            const heads = m[1].split(',').map(s => s.trim().replace(/\s+/g, ' '));
            if (!/display:\s*(?!none)[a-z-]+/.test(m[2])) continue;
            for (const h of heads) {
                // The SUBJECT is the last compound — `.fieldpick-face` and `.fieldpick span` are not triggers.
                const subject = h.split(/[\s>+~]+/).pop() ?? '';
                if (/\.fieldpick(?![\w-])/.test(subject) && !/\[hidden\]/.test(subject)) setters.push(`${f}  ${h}`);
            }
        }
    }
    assert.ok(setters.length > 0, 'no display rule on a trigger found — this contract is checking nothing');
    const shared = read('shared-overlays.css').replace(/\/\*[\s\S]*?\*\//g, '');   // shared.css's picker sheet file
    assert.match(shared, /\.fieldpick\[hidden\]\s*\{[^}]*display:\s*none\s*!important/,
        'these rules set `display` on the picker trigger, which beats the UA `[hidden]` rule, so\n'
        + '`btn.hidden = select.hidden` in select-sheet.js hides nothing. Add to shared.css:\n'
        + '  .fieldpick[hidden] { display: none !important; }\n  ' + setters.join('\n  '));
});

// ────────────────────────────────────────────────────────────────────────────────────────────────
// CONTRACT 14 — A SEARCH BOX KEEPS WHAT IS TYPED INTO IT (iPhone audit, 7 Nov 2026)
//
// iOS autocorrects the word before a space unless the field says not to, and capitalises the first
// letter: "Wemb" became a dictionary word the moment a second word began, and the matches went with
// it. The picker's own box (`ensureSheet` in select-sheet.js) was the one search box that said so;
// the drawer's guide search and the FIP guide's country finder did not.
//
// HOUSED HERE, not in a file of its own: this file already reads every served page and every module,
// in all three shapes a control can be built in, and the reference implementation is the enhancer it
// guards. "A search box" is every `type="search"` input (the Trains page's two text boxes that were
// searches in all but their type retired with it, 20 Dec 2026).

test('every search box turns autocorrect off and does not capitalise', () => {
    const misses = /** @type {string[]} */ ([]);
    let seen = 0;
    const check = (/** @type {string} */ where, /** @type {(attr: string, value: string) => boolean} */ says) => {
        seen++;
        if (!says('autocorrect', 'off')) misses.push(`${where}: no autocorrect="off"`);
        if (!says('autocapitalize', 'none')) misses.push(`${where}: no autocapitalize="none"`);
    };
    // Shapes 1 and 3: an <input> in served HTML, or inside a module's template literal.
    const fromMarkup = (/** @type {string} */ src, /** @type {string} */ where) => {
        for (const m of strip(src).matchAll(/<input\b[^>]*>/g)) {
            const tag = m[0];
            const id = tag.match(/\bid=["']([^"']+)["']/)?.[1] ?? '';
            if (!/\btype=["']search["']/.test(tag)) continue;
            check(`${where}${id ? '#' + id : ''}`, (a, v) => new RegExp(`\\b${a}=["']${v}["']`).test(tag));
        }
    };
    for (const page of [...APP_PAGES, ...GUIDES]) fromMarkup(read(page), page);
    // `select-sheet.js` is left out of MODULES for the select scan; its box is the one this copies.
    for (const f of [...MODULES, 'select-sheet.js']) {
        const src = strip(read(f));
        fromMarkup(src, f);
        // Shape 2: `x = document.createElement('input')` … `x.type = 'search'`, dressed in the lines after.
        for (const m of src.matchAll(/([A-Za-z_$][\w$]*)\s*=\s*document\.createElement\(\s*['"]input['"]\s*\)/g)) {
            const ident = m[1];
            const after = src.slice(m.index, (m.index ?? 0) + 800);
            if (!new RegExp(`\\b${ident}\\.type\\s*=\\s*['"]search['"]`).test(after)) continue;
            check(`${f} (${ident})`, (a, v) =>
                new RegExp(`\\b${ident}\\.setAttribute\\(\\s*['"]${a}['"]\\s*,\\s*['"]${v}['"]\\s*\\)`).test(after)
                || new RegExp(`\\b${ident}\\.${a}\\s*=\\s*['"]${v}['"]`).test(after));
        }
    }
    // Guard the guard: the three boxes left of the four this was written for. A scan that found fewer has gone blind.
    assert.ok(seen >= 3, `found ${seen} search boxes — expected the picker's, the drawer's and the FIP guide's at least`);
    assert.deepEqual(misses.sort(), [],
        'an iPhone autocorrects a search box\'s half-typed word at the space and capitalises its first\n'
        + 'letter unless told not to. Add autocorrect="off" autocapitalize="none" (in JS, setAttribute):\n  '
        + misses.join('\n  '));
});
