// @ts-check
/**
 * scripts/app-pages.mjs — THE ONE LIST OF THE APP'S PAGES, for the tests and tools.
 *
 * ── WHY ────────────────────────────────────────────────────────────────────────────────────────
 *
 * Adding a page used to mean editing about eight hand-kept lists, and the TESTS carried several of
 * them: csp-meta-parity, card-header-parity, page-css-parity, select-sheet-parity, csp-hygiene and
 * the deployed-CSP proof each spelled the pages out again. `page-contract-parity.test.mjs` existed to
 * notice when one fell behind — and one HAD: csp-hygiene read six of the seven app pages and never
 * Overtime, so the network calls that page makes were never checked against the CSP. A list a test
 * keeps for itself is a list that test can be wrong about without failing (external technical-debt
 * review, 5 Oct 2026). Those suites now READ this file instead.
 *
 * ── WHAT IT IS NOT ─────────────────────────────────────────────────────────────────────────────
 *
 * Not a runtime file, and nothing in the app imports it. The app has no build step, so the lists
 * that live IN the app are written out where they are, because each is the real contract in its own
 * file. Three are WRITTEN from this list by `npm run generate:copies` — the service worker's precache,
 * the analytics ids the Firestore rules allow, and the guide back-arrow allowlist; the rest — the auth
 * policy, the nav pills, the Operations report names — are hand-kept, and `page-contract-parity.test.mjs`
 * checks each against THIS list. It is not a security control either: who may open a page is
 * `auth-policy.js` and the rules.
 *
 * ── THE SAFEGUARD THAT KEEPS IT HONEST ─────────────────────────────────────────────────────────
 *
 * One list read by every check has one failure mode the scattered lists did not: a page left off
 * it would vanish from all of them at once. So `page-contract-parity.test.mjs` still enumerates
 * the HTML files ON DISK and fails on any page this list does not declare, in either direction.
 * That check deliberately does not read from here.
 *
 * ── ADDING A PAGE ──────────────────────────────────────────────────────────────────────────────
 *
 * Add its entry below and run `npm run generate:copies`, which writes it into the generated lists; then
 * `node scripts/run-tests.mjs test/page-contract-parity.test.mjs` names every hand-kept list (auth policy,
 * nav pill, report names) the page has not joined yet.
 */
import { NAV_GUIDES } from '../nav-destinations.js';

/**
 * @typedef {object} AppPage
 * @property {string} file         the served HTML file
 * @property {'app'} kind
 * @property {string} id           the page id the app uses — auth-policy, nav pills, analytics
 * @property {string} url          how a browser test reaches it ('/' for the calendar, the app root)
 * @property {string} css          the page's own stylesheet
 * @property {string} coordinator  the page's main module
 * @property {string|null} boot    its CSP bootstrap shim (`null`: the calendar loads its coordinator directly)
 * @property {boolean} cards       built from `.card` blocks (the calendar is a grid, not cards)
 * @property {string} authBarrier  what its coordinator waits on before any write — see
 *                                 page-contract-parity's "each after-auth writer runs INSIDE its page's auth barrier"
 * @property {string[]} [alsoCss]  another page's stylesheet this page ALSO loads, by decision: the Links Selector draws the
 *                                 Calendar's grid, so it loads index.css (page-css-parity accepts its classes there)
 * @property {string} [pausedBy]   a CONFIG switch (roster-data.js) that, while false, switches the page off for everyone:
 *                                 its boot then shows a card and imports the coordinator only dynamically, and the warm-up
 *                                 leaves the coordinator's graph out (scripts/generate-copies.mjs → `pausedPages`)
 * @property {boolean} preloads    the page preloads its WHOLE local module graph, not only the Firebase SDK.
 *                                 `npm run generate:copies` writes the list (scripts/generate-copies.mjs →
 *                                 modulePreloads). Only the deepest graphs carry one — a page-load decision,
 *                                 measured; the reasoning is in each page's comment above its preloads
 */
/**
 * @typedef {object} GuidePage
 * @property {string} file           the served HTML file
 * @property {'guide'} kind
 * @property {string} url            how a browser test reaches it
 * @property {boolean} documentStyle one of the two DOCUMENT guides (Staff, Pay Calculator): guide-doc.css,
 *                                   two columns from 641px, their own printed banner. The other three are
 *                                   the CARD guides, which end with the footer back link (`.guide-back-link`)
 *                                   and hold their prose to a reading measure on a desktop.
 * @property {string} column         the selector of the element whose padding is the content column's
 *                                   text edge, which the header and chip bar line up with from 800px
 */
/** @typedef {{ file: string, kind: 'redirect', to: string }} RedirectPage */

/** @param {string} file @param {string} id @param {Partial<AppPage>} [more] @returns {AppPage} */
const app = (file, id, more = {}) => ({
    file, kind: 'app', id, url: `/${file}`, css: file.replace(/\.html$/, '.css'),
    coordinator: `${id}-app.js`, boot: `${id}-boot.js`, cards: true, authBarrier: 'sessionReady', preloads: false, ...more,
});

/** The eight app pages. Order is the nav drawer's, for readability only. @type {ReadonlyArray<AppPage>} */
export const APP_PAGES = Object.freeze([
    app('index.html', 'calendar', { url: '/', css: 'index.css', boot: null, cards: false, authBarrier: 'calendarAuthReady', preloads: true }),
    app('admin.html', 'admin'),
    // paycalc names a LOCAL closure as its barrier, handed to ensureNamedSession — checked as such.
    app('paycalc.html', 'paycalc', { authBarrier: 'afterAuth', preloads: true }),
    app('operations.html', 'operations'),
    app('settings.html', 'settings'),
    // The id stays 'links' (analytics counters, the auth policy, the draft slot); the files took the page's
    // name, Link Designer, in v27.10.
    app('link-designer.html', 'links', { coordinator: 'link-designer-app.js', boot: 'link-designer-boot.js', preloads: true, pausedBy: 'LINK_DESIGNER_ENABLED' }),
    // The new link (the December link until v25.10): the chosen design and the other two shortlisted, for the colleagues who will work the new
    // link. An admin preview from v25.06; open to the normal CEA contract and the managers since v25.60 (auth-policy.js → PAGE_POLICIES.newlink).
    app('newlink.html', 'newlink'),
    // The Links Selector (owner, 27 Nov 2026): the new link drawn as the Calendar draws a month. Not built from cards — it is
    // the Calendar's grid, so it loads index.css as well as its own sheet (`alsoCss`). Open to New CEA Link's audience
    // since v27.28 (auth-policy.js → PAGE_POLICIES.selector).
    app('links-selector.html', 'selector', { coordinator: 'links-selector-app.js', boot: 'links-selector-boot.js', cards: false, alsoCss: ['index.css'] }),
]);

/** How each guide is laid out: document-style or a card guide, and the selector of its content column. WHICH guides
 *  exist, and in what order, is the drawer's (`NAV_GUIDES`, nav-destinations.js) — never restated here (16 Dec 2026).
 *  @type {Record<string, [documentStyle: boolean, column: string]>} */
const GUIDE_LAYOUT = {
    'staff-guide.html':    [true,  '.page'],
    'paycalc-guide.html':  [true,  '.page'],
    'railcard-guide.html': [false, '.content'],
    'rangers-guide.html':  [false, 'main'],
    'fip-guide.html':      [false, '.content'],
};

/** The printable guides — no shared.css, no drawer, no auth, no analytics id. In the drawer's order, read from the
 *  drawer's own list, which the guide search index is built in (scripts/guide-index-lib.mjs reads this list). A guide
 *  in the drawer with no layout here, or a layout for no guide, stops every tool that loads this file.
 *  @type {ReadonlyArray<GuidePage>} */
export const GUIDE_PAGES = Object.freeze(NAV_GUIDES.map(({ url }) => {
    const file = url.replace(/^\.\//, '');
    const layout = GUIDE_LAYOUT[file];
    if (!layout) throw new Error(`scripts/app-pages.mjs: NAV_GUIDES names ${file}, and GUIDE_LAYOUT does not lay it out`);
    return /** @type {GuidePage} */ ({ file, kind: 'guide', url: `/${file}`, documentStyle: layout[0], column: layout[1] });
}));
for (const file of Object.keys(GUIDE_LAYOUT)) {
    if (!GUIDE_PAGES.some(p => p.file === file)) throw new Error(`scripts/app-pages.mjs: GUIDE_LAYOUT lays out ${file}, which NAV_GUIDES does not name`);
}

/** The three card guides (not document-style), in GUIDE_PAGES order. @returns {GuidePage[]} */
export const cardGuides = () => GUIDE_PAGES.filter(p => !p.documentStyle);

/**
 * Pages that are nothing but a redirect to a renamed one, written into the HTML because the GitHub
 * Pages mirror serves no redirect rules. Being one is a DECISION, never an inference — "a page with
 * no script" also describes a page whose module tag somebody deleted by accident.
 *
 * A stub leaves this list when the mirror no longer needs it, and its address is then answered by firebase.json's
 * 301 alone: `RETIRED_REDIRECTS` below names each one, and page-contract-parity holds the 301 to it.
 * @type {ReadonlyArray<RedirectPage>}
 */
export const REDIRECT_PAGES = Object.freeze([
    { file: 'links.html', kind: 'redirect', to: './link-designer.html' },
    // Overtime, archived 4 Dec 2026: an installed device mid-update fell back to the PREVIOUS release's cached page,
    // whose modules no longer link, so the old address answers with the Calendar instead.
    { file: 'overtime.html', kind: 'redirect', to: './' },
    // Trains, retired 20 Dec 2026 for websites under Travel in the drawer (NAV_TRAVEL_SITES): the same reason.
    { file: 'trains.html', kind: 'redirect', to: './' },
]);

/**
 * Old addresses whose stub has gone, answered now by a 301 in firebase.json alone. The Pages mirror closed after
 * 17 December 2026 (it sends every device to moved.html), so a stub there redirected nobody, and they went (owner, 16 Dec
 * 2026: remove them after the close). On Firebase Hosting the 301 always answered first — configured redirects come
 * before static files in its order — so bookmarks there land as they did, with their #fragment and ?query.
 * @type {ReadonlyArray<{ file: string, to: string }>}
 */
export const RETIRED_REDIRECTS = Object.freeze([
    { file: 'guide.html', to: '/staff-guide.html' },
    { file: 'fip.html', to: '/fip-guide.html' },
]);

/** @typedef {{ file: string, kind: 'notice' }} NoticePage */

/**
 * Pages that are a MESSAGE, not the app: no drawer, no sign-in, no module — a classic script and two stylesheets.
 * `moved.html` is what every device at the GitHub Pages mirror is sent to instead of any page (mirror-gate.js; owner,
 * 11 Dec 2026). Being one is a decision, like a redirect.
 * @type {ReadonlyArray<NoticePage>}
 */
export const NOTICE_PAGES = Object.freeze([
    { file: 'moved.html', kind: 'notice' },
]);

/** Every served HTML file, all four kinds. @returns {string[]} */
export const servedFiles = () => [...APP_PAGES, ...GUIDE_PAGES, ...REDIRECT_PAGES, ...NOTICE_PAGES].map(p => p.file);

/** The app pages built from cards — every app page but the calendar. @returns {string[]} */
export const cardPageFiles = () => APP_PAGES.filter(p => p.cards).map(p => p.file);

/** `{ 'admin.html': 'admin.css', … }` for every app page. @returns {Record<string, string>} */
export const pageStylesheets = () => Object.fromEntries(APP_PAGES.map(p => [p.file, p.css]));

/**
 * THE STYLESHEETS SERVED AS SEVERAL FILES, each named here by its first file, which keeps the old name (3 Dec 2026).
 * shared.css, index.css, admin.css, operations.css and paycalc.css had reached their size caps, so every visual fix deleted reasoning to make room; each
 * was cut, at component borders and with no rule changed, into files with caps of their own. Everywhere above,
 * `css`, `alsoCss` and the `'shared.css'` every page loads name the WHOLE sheet; this says which files that is.
 * A page links every file, in this order and one after another, because the order IS the cascade (an app page's
 * links are WRITTEN from this by generate-copies.mjs → `stylesheets`; the rest are checked by page-contract-parity). A test that reads a sheet whole reads `sheetFiles(sheet)`.
 */
export const STYLESHEET_PARTS = Object.freeze({
    'shared.css': Object.freeze(['shared.css', 'shared-base.css', 'shared-overlays.css', 'shared-header.css',
        'shared-nav.css', 'shared-login.css', 'shared-cards.css']),   // Satin's shared rules end shared-cards.css since 2.10 (docs/SATIN_ONLY_PLAN.md)
    'index.css': Object.freeze(['index.css', 'index-layouts.css', 'index-team.css', 'index-print.css',
        'index-panels.css', 'index-viewers.css', 'index-loading.css']),   // Satin's rules end index-loading.css since 2.11 (docs/SATIN_ONLY_PLAN.md)
    'admin.css': Object.freeze(['admin.css', 'admin-bulk.css', 'admin-grid.css', 'admin-saved.css',
        'admin-leave.css', 'admin-layouts.css', 'admin-staged.css']),
    'settings.css': Object.freeze(['settings.css']),
    'links-selector.css': Object.freeze(['links-selector.css']),
    'newlink.css': Object.freeze(['newlink.css']),
    'operations.css': Object.freeze(['operations.css', 'operations-roster.css', 'operations-review.css',
        'operations-accounts.css', 'operations-leave.css', 'operations-reports.css']),
    'paycalc.css': Object.freeze(['paycalc.css', 'paycalc-result.css', 'paycalc-cards.css', 'paycalc-hours.css', 'paycalc-layouts.css',
        'paycalc-panels.css', 'paycalc-fields.css', 'paycalc-satin.css', 'paycalc-paper.css']),   // nine since 22 Dec 2026: Satin's screen rules, then paper, end it
    'link-designer.css': Object.freeze(['link-designer.css', 'link-designer-grid.css', 'link-designer-tools.css',
        'link-designer-panels.css', 'link-designer-satin.css']),   // split in five, 19 Dec 2026; Satin's rules end it
});

/** Every file a stylesheet is served as, in cascade order: its parts, or the sheet alone.
 *  @param {string} sheet @returns {readonly string[]} */
export const sheetFiles = (sheet) => /** @type {Record<string, readonly string[]>} */ (STYLESHEET_PARTS)[sheet] ?? [sheet];

/** Every app stylesheet FILE, each once: shared.css's parts, then every page's sheet's. @returns {string[]} */
export const appStylesheetFiles = () => [...new Set(['shared.css', ...Object.values(pageStylesheets())].flatMap(sheetFiles))];

/** The app page declared for a file, or undefined. @param {string} file */
export const appPage = (file) => APP_PAGES.find(p => p.file === file);
