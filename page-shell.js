// @ts-check
/**
 * page-shell.js — what every app page shares AROUND its own content: the menu (a rail beside the page on a wide screen),
 * the pop-ups, the sign-in cards, a sub-page's masthead, the pills beside section titles, and the watcher that keeps them
 * right as the page draws. The masthead of a printout is print-masthead.js, started here. The guides have their own shell
 * (guide-shell.css, guide-print.js).
 *
 * THE PAGE NAMES ITSELF AND NOTHING ELSE STARTS THIS: `<body data-app-page="paycalc">` (the page ids of
 * scripts/app-pages.mjs), read when this module runs. A document that names no page — a guide, a unit test — is left
 * alone. No page's coordinator calls it; one may use `watch` for a rule of its own (settings-app.js).
 *
 * IT STARTS BEFORE THE PAGE'S OWN SCRIPT. A card page's coordinator comes after its whole module graph and Firebase, many
 * seconds in on a slow phone, so each card page's head asks for this module by itself, `async` and at high priority, with
 * its few imports (the GENERATED early start, written by `npm run generate:copies`). It must therefore never import a
 * module that reaches firebase-client.js. The Calendar has a splash of its own: calendar-app.js imports this statically, so
 * it has run before the first month is drawn. Behind a card page's loading sheet (`.page-waits`, the end of
 * shared-cards.css) nothing shows until the page says it is drawn, or 3 seconds have passed.
 *
 * THE RULE THAT KEEPS IT SAFE: it MOVES and ANNOTATES the page's own elements and never replaces one, so an id, a handler
 * or a label is never lost; it writes no data; and what it adds is `aria-hidden` — but for the sign-in card's heading and
 * its lines, which are the card's own words and are read.
 */
import { setNavRail } from './nav-rail.js';
import { emojiOnWindows } from './windows-emoji.js';
import { markFoldedRows } from './card-collapse.js';
import { startPrintMasthead } from './print-masthead.js';

// Safari on an iPhone draws a press (`:active`) only where the document listens for a touch, so without this no control
// answered a finger there (shared-cards.css → A PRESS ANSWERS). Passive: it never holds a scroll.
if (typeof document !== 'undefined') document.addEventListener('touchstart', () => {}, { passive: true });

/** The width at which the menu stands beside the page as a rail (the end of shared-cards.css asks the same). */
export const RAIL_MIN_WIDTH = 1200;

/**
 * On a wide screen the menu is a RAIL: always there, down the left, instead of a drawer behind the ☰ (owner decision),
 * so every page is one click away. The body class lets the end of shared-cards.css draw it; `setNavRail` (nav-rail.js)
 * gives it the rail's role.
 * Asked of the WINDOW, not the screen, so a window narrowed beside another app gets the drawer back, and again on every
 * change of width. A page whose drawer is built later (Settings, after its sign-in) is covered: the drawer asks itself.
 * @param {Window} [win]
 */
function railWhenWide(win = window) {
    emojiOnWindows(win.document);   // the app's own emoji on a Windows computer (windows-emoji.js)
    const mq = win.matchMedia(`(min-width: ${RAIL_MIN_WIDTH}px)`);
    const apply = () => { win.document.body.classList.toggle('sp-rail', mq.matches); setNavRail(mq.matches); };
    mq.addEventListener('change', apply);
    apply();
}

/** @param {string} tag @param {string} cls @param {string} [text] */
function el(tag, cls, text) {
    const e = document.createElement(tag);
    e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
}

/** Hide an addition from a screen reader: the page already says it. @param {HTMLElement} e */
function hide(e) { e.setAttribute('aria-hidden', 'true'); return e; }

/**
 * Run `dress` now and after every change the page makes: notices, pickers and the drawer are drawn long after the start.
 * Every step must be idempotent: it looks for its own mark and leaves a finished thing alone.
 *
 * ── ONCE A FRAME WHILE THE PAGE LOADS, BEFORE THE PAINT ONCE IT IS SHOWN ─────────
 *
 * Once the page is shown, the dress runs in the MutationObserver's callback, before that frame's paint — a frame later,
 * a page that draws inside a frame of its own (the Calendar's month) is painted undressed and jumps. Its own writes are
 * taken off the queue (`takeRecords`) rather than answered: they are the dress, already done.
 *
 * While the document is still loading it runs once a frame instead: a page draws in many small steps as it starts, and
 * dressing after each was slow. Nobody sees that frame: it is behind the Calendar's splash or a card page's loading sheet.
 *
 * "SHOWN" IS EITHER loaded or DRAWN (perf-reporter.js → markPageDrawn), since a card page's sheet lifts when the page
 * has drawn, which can be before load — else a frame's wait is a painted frame and the page shifts. So it also runs
 * once at the moment the page is drawn, for whatever changed while the frame's wait was pending.
 * @param {() => void} dress
 */
export function watch(dress) {
    let scheduled = false;
    const run = () => { try { dress(); } catch (err) { console.error('[page-shell] a pass failed:', err); } };
    run();
    const shown = () => document.readyState === 'complete' || document.documentElement.classList.contains('page-drawn');
    const seen = new MutationObserver(() => {
        if (shown()) { run(); seen.takeRecords(); return; }
        if (scheduled) return;
        scheduled = true;
        requestAnimationFrame(() => { scheduled = false; run(); });
    });
    seen.observe(document.body, { childList: true, subtree: true, characterData: true });
    // perf-reporter.js's event, not its import: that module imports firebase-client.js, and this one runs before it arrives.
    if (!shown()) document.addEventListener(PAGE_DRAWN_EVENT, () => { run(); seen.takeRecords(); }, { once: true });
}

/** perf-reporter.js → markPageDrawn dispatches it on `document`; named in both, held equal by a unit test. */
export const PAGE_DRAWN_EVENT = 'myb:page-drawn';

/** A sub-page's masthead: the app's name in two weights, the place in full white and the tool a step back. */
function dressSubMasthead() {
    const h1 = document.querySelector('.app-header h1');
    if (!h1 || h1.querySelector('.sp-w1')) return;
    // A real space between the words, not only a margin, else the name is spoken and copied as "MaryleboneRoster".
    h1.replaceChildren(el('span', 'sp-w1', 'Marylebone'), ' ', el('span', 'sp-w2', 'Roster'));
}

/**
 * THE DATUM BESIDE ITS TITLE WHERE IT FITS (owner decision: cards no taller than before Satin). A pill at the start
 * of the hint's line pushes a one-line hint onto two, so the page's headers are tried with the pill up (`.sp-chip-up`,
 * the end of shared-cards.css) and keep it there only if every title is still one line — a long title, a narrow phone or
 * larger text keep the page's pills on their hints' lines, and no title ever wraps for one. Asked on every pass (a
 * pill's words arrive after load) and on a resize; a class is not a change the pages' observer sees, so this cannot
 * wake itself.
 */
function chipsBesideTitles() {
    // ONE PLACE FOR A PAGE'S PILLS: up for every section only if every one fits — a pill up on one section and down on
    // the next reads as a fault.
    const withChip = [];
    for (const h of document.querySelectorAll('.card-header-toggle')) {
        const title = h.querySelector('h2');
        // Drawn at all: no boxes means `display: none`, its own or a parent's. Not `checkVisibility()`: Safari has it
        // only from 17.4 and it throws on the iOS 16.4–17.3 the app supports (test/ios-floor-parity.test.mjs).
        const chip = [...h.querySelectorAll('.card-year-chip')].filter(c => c instanceof HTMLElement).find(c => !c.hidden && (c.textContent ?? '').trim() && c.getClientRects().length > 0);
        if (title && chip) { withChip.push(title); h.classList.add('sp-chip-up'); } else h.classList.remove('sp-chip-up');
    }
    // One line AND the whole of it: a one-word title cannot wrap, so squeezed beside its pill it overflows under it
    // while still one line high.
    const fits = withChip.every(title => title.getBoundingClientRect().height <= (parseFloat(getComputedStyle(title).lineHeight) || 18) * 1.5
                                      && title.scrollWidth <= title.clientWidth + 1);
    if (!fits) for (const title of withChip) title.closest('.card-header-toggle')?.classList.remove('sp-chip-up');
}

/**
 * Re-decide where each pill goes when the width changes (a phone turned, larger text set) — and when a section or a
 * pill is SHOWN or HIDDEN, which a page does with the `hidden` attribute: the pages' observer watches words and
 * elements, not attributes (e.g. Settings' Install card, shown after load). This only ever changes a class, so it cannot
 * wake itself; but print-masthead.js watches classes, so nothing it writes may be a `hidden` this hears (its
 * `build` says what that cost).
 */
function chipsBesideTitlesOnResize() {
    let pending = false;
    const again = () => {
        if (pending) return;
        pending = true;
        requestAnimationFrame(() => { pending = false; markFoldedRows(); chipsBesideTitles(); });
    };
    window.addEventListener('resize', again);
    new MutationObserver(again).observe(document.body, { attributes: true, attributeFilter: ['hidden', 'aria-expanded'], subtree: true });
}

/** One pass over the shared parts. */
function dressShared() {
    dressMenu();
    dressNotices();
    dressPickers();
    dressViewers();
    dressDoorHeads();
    markFoldedRows();
    chipsBesideTitles();   // last: it measures the titles the parts above may have changed
}

/** The menu: each page's emoji on its own tile. */
function dressMenu() {
    for (const p of document.querySelectorAll('.nav-panel-pill')) {
        if (p.querySelector('.sp-ico')) continue;
        const t = (p.textContent ?? '').trim();
        const i = t.indexOf(' ');
        if (i < 1) continue;
        p.replaceChildren(hide(el('span', 'sp-ico', t.slice(0, i))), el('span', '', t.slice(i + 1)));
    }
}

/** A notice's section as a page tile beside its title, its word leading the date; About's name in two weights. */
function dressNotices() {
    for (const head of document.querySelectorAll('.notice-head')) {
        // Christmas and the New Year keep today's card, masthead and all (owner decision): no tile, no date rewrite.
        if (head.closest('.notice-lb-content--christmas, .notice-lb-content--newyear')) continue;
        const badge = head.querySelector('.notice-badge');
        if (!badge || head.querySelector('.sp-ptile')) continue;
        const [emoji, ...words] = (badge.textContent ?? '').trim().split(/\s+/);
        const page = (badge.className.match(/notice-badge--(\w+)/) || [])[1] || 'general';
        const tile = hide(el('span', 'sp-ptile', emoji));
        tile.dataset.page = page;
        head.prepend(tile);
        // The section's word leads the date, drawn from an attribute (the end of shared-cards.css), never written into
        // the date's text: a notice that rewrites its own date as it opens (the timetable countdown's "Posted …")
        // would otherwise lose its section.
        const date = /** @type {HTMLElement|null} */ (head.querySelector('.notice-date'));
        if (date && words.length) date.dataset.section = words.join(' ');
        // …and the day is read whole: beside the section it wrapped as "Posted 20 / December 2026" on a phone.
        const said = date?.firstChild;
        if (said?.nodeType === 3) said.textContent = (said.textContent ?? '').replace(/(\d{1,2}) ([A-Z][a-z]+) (\d{4})/, '$1\u00a0$2\u00a0$3');
    }
    const name = document.querySelector('#iconLightboxContent > .lightbox-app-name');
    if (name && !name.querySelector('.sp-w1')) name.replaceChildren(el('span', 'sp-w1', 'Marylebone'), ' ', el('span', 'sp-w2', 'Roster'));
}

/** A list's group label carries its count. */
function dressPickers() {
    for (const g of document.querySelectorAll('.picker-group')) {
        const l = /** @type {HTMLElement|null} */ (g.querySelector('.picker-group-label'));
        const n = String(g.querySelectorAll('.picker-opt').length);
        if (l && l.dataset.count !== n) l.dataset.count = n;
    }
}

/** The document viewers: the document's emoji as a tile beside its title. */
function dressViewers() {
    const tile = (/** @type {string} */ glyph) => { const t = hide(el('span', 'sp-ptile', glyph)); t.dataset.page = 'doc'; return t; };
    const head = document.getElementById('huddleViewerHeader'), title = document.getElementById('huddleViewerTitle');
    const em = title?.querySelector('[aria-hidden="true"]');
    if (head && title && em) {
        head.querySelector(':scope > .sp-ptile')?.remove();
        head.prepend(tile((em.textContent ?? '').trim()));
        em.remove();
        title.textContent = (title.textContent ?? '').trim();
    }
    const dt = document.getElementById('docViewerTitle');
    if (dt && (dt.textContent ?? '').trim() && !dt.querySelector('.sp-ptile')) {
        const e2 = dt.querySelector('[aria-hidden="true"]');
        const glyph = (e2?.textContent ?? '').trim() || '📄';
        e2?.remove();
        dt.replaceChildren(tile(glyph), el('span', '', (dt.textContent ?? '').trim()));
    }
}

/** Each page's sign-in card, by the page's id: its emoji, its tile's colour and its name. */
const PAGE_DOOR = /** @type {Record<string, [string, string, string]>} */ ({
    calendar: ['📅', 'calendar', 'Calendar'], admin: ['📝', 'admin', 'Admin'], settings: ['⚙️', 'settings', 'Settings'],
    selector: ['🗓️', 'selector', 'Links Selector'], newlink: ['🔁', 'newlink', 'New CEA Link'],
    paycalc: ['💷', 'pay', 'Pay Calculator'], operations: ['🔧', 'ops', 'Operations'],
});

/**
 * THE SIGN-IN CARDS' DOOR HEAD (SATIN_DESIGN_LANGUAGE.md §6.1): the page's tile at 48px beside the title, a quiet line
 * under it. The sign-in card, "sign in again", the set-a-password step and a page's refusal card. Today's words only.
 * @param {string} [page] the page's key in PAGE_DOOR
 */
function dressDoorHeads(page = document.body.dataset.appPage ?? 'calendar') {
    const pageTile = (/** @type {string} */ emoji, /** @type {string} */ kind) => { const t = hide(el('span', 'sp-ptile', emoji)); t.dataset.page = kind; return t; };
    const door = (/** @type {Element|null} */ card, /** @type {HTMLElement} */ tile, /** @type {Element|null} */ title, /** @type {Element|null} */ line) => {
        if (!card || card.querySelector('.sp-door-head') || !title) return;
        // `--lone`: the tile and title alone, centred on each other. A CLASS, NOT `:not(:has(…)) > *`: that one selector made
        // the browser restyle the whole page after every change on it, on every page (measured 21 Dec 2026: 1,550 elements
        // for a change of payslip, 71 without it). css-scale-parity.test.mjs, block 7.
        const head = el('div', line ? 'sp-door-head' : 'sp-door-head sp-door-head--lone');
        head.append(tile, title);
        if (line) head.append(line);
        card.prepend(head);
    };
    const [emoji, kind, name] = PAGE_DOOR[page] ?? PAGE_DOOR.calendar;
    const login = document.getElementById('loginCard');
    if (login && !login.querySelector('.sp-door-head')) door(login, pageTile(emoji, kind), el('h2', 'sp-door-title', 'Sign in'), el('div', 'sp-door-line', name));
    // THE CALENDAR'S FRONT DOOR SAYS WHAT SIGNING IN GIVES YOU (owner decision): one quiet sentence under the head, for
    // the colleague who has never signed in.
    // The front door only — a page's own sign-in card is already on the page it names.
    if (page === 'calendar' && login?.closest('#calendarLock') && !login.querySelector('.sp-door-lead')) {
        login.querySelector('.sp-door-head')?.after(el('p', 'sp-door-lead', 'Your shifts, rest days and leave for any month, and who you’re on with each day.'));
    }
    const again = document.querySelector('.cal-lock-card:not(.cal-noconn-card)');
    door(again, pageTile('📅', 'calendar'), el('h2', 'sp-door-title', 'Sign in'), again?.querySelector('.login-subtitle') ?? null);
    // NO CONNECTION (owner decision): the same door, headed by the STATE, never "Sign in" — a dropped signal is not a
    // sign-out. Its own title moves into the head (as the set-a-password step's does), so a retry that retitles it
    // ("Still no connection") is what the head shows.
    const noconn = document.querySelector('.cal-noconn-card');
    door(noconn, pageTile('📅', 'calendar'), noconn?.querySelector('.login-app-name') ?? null, noconn?.querySelector('.login-subtitle') ?? null);
    const pwf = document.getElementById('pwForceContent');
    door(pwf, pageTile('🔒', 'step'), pwf?.querySelector('.login-app-name') ?? null, null);
    const role = document.querySelector('.role-card:not(.hidden)');
    if (role && !role.querySelector('.sp-door-head')) {
        const icon = role.querySelector('.role-card-icon');
        const glyph = (icon?.textContent ?? '').trim() || emoji;
        icon?.remove();
        door(role, pageTile(glyph, kind), role.querySelector('.role-card-title'), null);
    }
}

/** Start the shell on the page this document names. */
function start() {
    dressSubMasthead();
    chipsBesideTitlesOnResize();
    railWhenWide();
    startPrintMasthead();
    watch(dressShared);
}

/**
 * Run a starter once the document is parsed (an `async` module can arrive before the body exists), and only on a page
 * that names itself. Never on one being left before it had a body: on a computer at the Pages mirror, mirror-gate.js
 * sends the page to moved.html straight away, and the abandoned document still reports a change of state, with no body.
 * A starter that throws is reported and the page works without it.
 * @param {Pick<Document, 'readyState' | 'body' | 'addEventListener'>} doc
 * @param {() => void} starter
 */
export function startWhenParsed(doc, starter) {
    const run = () => {
        if (!doc.body?.dataset?.appPage) return;
        try { starter(); } catch (err) { console.error('[page-shell] could not start:', err); }
    };
    if (doc.readyState === 'loading') doc.addEventListener('readystatechange', run, { once: true });
    else run();
}

if (typeof document !== 'undefined') startWhenParsed(document, start);
