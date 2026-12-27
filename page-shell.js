// @ts-check
/**
 * page-shell.js — what every app page shares AROUND its own content: the menu (a rail beside the page on a wide
 * screen), the pop-ups, the sign-in cards, the pills beside section titles, and the watcher that keeps them right as
 * the page draws. print-masthead.js is started here. The guides have their own shell.
 *
 * THE PAGE NAMES ITSELF AND NOTHING ELSE STARTS THIS: `<body data-app-page="paycalc">` (ids: scripts/app-pages.mjs).
 * A document that names no page — a guide, a unit test — is left alone. A page may use `watch` for a rule of its own.
 *
 * IT STARTS BEFORE THE PAGE'S OWN SCRIPT, which comes after its whole module graph and Firebase, many seconds in on a
 * slow phone. Each card page's head asks for this module by itself, `async` and at high priority (the GENERATED early
 * start). **So it must never import a module that reaches firebase-client.js.** The Calendar has its own splash:
 * calendar-app.js imports this statically. Behind a card page's loading sheet (`.page-waits`, shared-cards.css)
 * nothing shows until the page says it is drawn, or 3 seconds have passed.
 *
 * THE RULE THAT KEEPS IT SAFE: it MOVES and ANNOTATES the page's own elements and never replaces one, so an id, a
 * handler or a label is never lost; it writes no data; and what it adds is `aria-hidden` — but for the sign-in card's
 * heading and its lines, which are read.
 */
import { setNavRail } from './nav-rail.js';
import { emojiOnWindows } from './windows-emoji.js';
import { markFoldedRows } from './card-collapse.js';
import { startPrintMasthead } from './print-masthead.js';
import { acceptFileDrops } from './file-drop.js';

// Safari on an iPhone draws a press (`:active`) only where the document listens for a touch (shared-cards.css → A
// PRESS ANSWERS). Passive: it never holds a scroll.
if (typeof document !== 'undefined') document.addEventListener('touchstart', () => {}, { passive: true });

/** The width at which the menu stands beside the page as a rail (shared-cards.css asks the same). */
export const RAIL_MIN_WIDTH = 1200;

/**
 * On a wide screen the menu is a RAIL, always there down the left (owner decision). Asked of the WINDOW, not the
 * screen, on every change of width. `setNavRail` gives it the rail's role; a drawer built later asks for itself.
 */
function railWhenWide() {
    emojiOnWindows(document);
    const mq = window.matchMedia(`(min-width: ${RAIL_MIN_WIDTH}px)`);
    const apply = () => { document.body.classList.toggle('sp-rail', mq.matches); setNavRail(mq.matches); };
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
 * Run `dress` now and after every change the page makes: pickers and the drawer are drawn long after the start. Every
 * step must be idempotent: it looks for its own mark and leaves a finished thing alone.
 *
 * ── ONCE A FRAME WHILE THE PAGE LOADS, BEFORE THE PAINT ONCE IT IS SHOWN ──
 * Once shown, the dress runs in the observer's callback, before that frame's paint: a frame later, a page that draws
 * inside a frame of its own (the Calendar's month) is painted undressed and jumps. Its own writes are taken off the
 * queue (`takeRecords`), not answered. While loading, once a frame instead: a page draws in many small steps,
 * dressing after each was slow, and the splash or loading sheet hides it.
 *
 * "SHOWN" IS EITHER loaded or DRAWN (perf-reporter.js → markPageDrawn): a card page's sheet can lift before load. So
 * it also runs at the moment the page is drawn, for whatever changed while a frame was pending.
 *
 * A PASS MEASURES THE PAGE, AND THAT COSTS NO LAYOUT OF ITS OWN: nothing is written after it, so the paint uses the one
 * it asked for (Pay, a key in an hours box, 25 Dec 2026: one layout with the dress and one without). Choosing which
 * changes to answer was tried: it cost more than the pass.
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
    // The event, not an import: perf-reporter.js imports firebase-client.js.
    if (!shown()) document.addEventListener(PAGE_DRAWN_EVENT, () => { run(); seen.takeRecords(); }, { once: true });
}

/** Dispatched on `document` by perf-reporter.js → markPageDrawn; named in both, held equal by a unit test. */
export const PAGE_DRAWN_EVENT = 'myb:page-drawn';

/**
 * THE DATUM BESIDE ITS TITLE WHERE IT FITS (owner decision: cards no taller than before Satin). The headers are tried
 * with the pill up (`.sp-chip-up`) and keep it only if every title is still one line, so no title ever wraps for a
 * pill. Asked on every pass and on a resize; a class change is not one the pages' observer sees, so this cannot wake
 * itself.
 */
function chipsBesideTitles() {
    // ONE PLACE FOR A PAGE'S PILLS: up for every section only if every one fits.
    const withChip = [];
    for (const h of document.querySelectorAll('.card-header-toggle')) {
        const title = h.querySelector('h2');
        // Drawn at all: no boxes means `display: none`. Not `checkVisibility()`: it throws on the iOS 16.4–17.3 the
        // app supports (test/ios-floor-parity.test.mjs).
        const chip = [...h.querySelectorAll('.card-year-chip')].filter(c => c instanceof HTMLElement).find(c => !c.hidden && (c.textContent ?? '').trim() && c.getClientRects().length > 0);
        if (title && chip) { withChip.push(title); h.classList.add('sp-chip-up'); } else h.classList.remove('sp-chip-up');
    }
    // One line AND the whole of it: a one-word title cannot wrap, so it overflows under its pill instead.
    const fits = withChip.every(title => title.getBoundingClientRect().height <= (parseFloat(getComputedStyle(title).lineHeight) || 18) * 1.5
                                      && title.scrollWidth <= title.clientWidth + 1);
    if (!fits) for (const title of withChip) title.closest('.card-header-toggle')?.classList.remove('sp-chip-up');
}

/**
 * Re-decide where each pill goes when the width changes, and when a section or pill is SHOWN or HIDDEN: the pages'
 * observer watches words and elements, not the `hidden` attribute. This only changes a class, so it cannot wake
 * itself; print-masthead.js watches classes, so nothing it writes may be a `hidden` this hears.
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

/** The full-page sign-in starts at the masthead's foot (shared-cards.css), which is lower where larger text gives its name a second line. */
function followMastheadHeight() {
    const head = /** @type {HTMLElement|null} */ (document.querySelector('.app-header'));
    if (!head || typeof ResizeObserver !== 'function') return;
    new ResizeObserver(() => document.documentElement.style.setProperty('--masthead', `${head.offsetHeight}px`)).observe(head);
}

function dressShared() {
    dressAboutName();
    dressPickers();
    dressViewers();
    dressDoorHeads();
    markFoldedRows();
    chipsBesideTitles();   // last: it measures the titles
}

/** About's name in two weights. */
function dressAboutName() {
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

/** Each page's sign-in card, by the page's id: its emoji, its tile's colour and its name — the drawer pill's own, held
 *  to them by page-shell.test.mjs rather than imported, as this module starts before any other. */
export const PAGE_DOOR = /** @type {Record<string, [string, string, string]>} */ ({
    calendar: ['📅', 'calendar', 'Calendar'], admin: ['📝', 'admin', 'Admin'], settings: ['⚙️', 'settings', 'Settings'],
    selector: ['🗓️', 'selector', 'Links Selector'], newlink: ['🔁', 'newlink', 'New CEA Link'],
    paycalc: ['💷', 'pay', 'Pay Calculator'], operations: ['🔧', 'ops', 'Operations'],
});

/**
 * THE SIGN-IN CARDS' DOOR HEAD (SATIN_DESIGN_LANGUAGE.md §6.1): the page's tile beside the title, a quiet line under
 * it — for the sign-in card, "sign in again", the set-a-password step and a page's refusal card.
 */
function dressDoorHeads() {
    const page = document.body.dataset.appPage ?? 'calendar';   // the page's key in PAGE_DOOR
    /** @param {Element|null} card @param {[string, string]} tile  its emoji, and the page its colour is
     *  @param {Element|string|null} title @param {Element|string|null} line  each the card's own element, or words:
     *  nothing is built until a card needs it, because this runs after every change */
    const door = (card, [emoji, kind], title, line) => {
        if (!card || card.querySelector('.sp-door-head') || !title) return;
        const tile = hide(el('span', 'sp-ptile', emoji));
        tile.dataset.page = kind;
        // `--lone`: the tile and title alone. A CLASS, NOT `:not(:has(…)) > *`, which made the browser restyle the
        // whole page after every change on it (css-scale-parity.test.mjs, block 7).
        const head = el('div', line ? 'sp-door-head' : 'sp-door-head sp-door-head--lone');
        head.append(tile, typeof title === 'string' ? el('h2', 'sp-door-title', title) : title);
        if (line) head.append(typeof line === 'string' ? el('div', 'sp-door-line', line) : line);
        card.prepend(head);
    };
    const [emoji, kind, name] = PAGE_DOOR[page] ?? PAGE_DOOR.calendar;
    const login = document.getElementById('loginCard');
    door(login, [emoji, kind], 'Sign in', name);
    // THE CALENDAR'S FRONT DOOR SAYS WHAT SIGNING IN GIVES YOU (owner decision), for the colleague who has never
    // signed in. The front door only.
    if (page === 'calendar' && login?.closest('#calendarLock') && !login.querySelector('.sp-door-lead')) {
        login.querySelector('.sp-door-head')?.after(el('p', 'sp-door-lead', 'Your shifts, rest days and leave for any month, and who you’re on with each day.'));
    }
    const again = document.querySelector('.cal-lock-card:not(.cal-noconn-card)');
    door(again, ['📅', 'calendar'], 'Sign in', again?.querySelector('.login-subtitle') ?? null);
    // NO CONNECTION (owner decision): headed by the STATE, never "Sign in" — a dropped signal is not a sign-out. Its
    // own title moves into the head, so a retry that retitles it is what the head shows.
    const noconn = document.querySelector('.cal-noconn-card');
    door(noconn, ['📅', 'calendar'], noconn?.querySelector('.login-app-name') ?? null, noconn?.querySelector('.login-subtitle') ?? null);
    const pwf = document.getElementById('pwForceContent');
    door(pwf, ['🔒', 'step'], pwf?.querySelector('.login-app-name') ?? null, null);
    const role = document.querySelector('.role-card:not(.hidden)');
    if (role && !role.querySelector('.sp-door-head')) {
        const icon = role.querySelector('.role-card-icon');
        const glyph = (icon?.textContent ?? '').trim() || emoji;
        icon?.remove();
        door(role, [glyph, kind], role.querySelector('.role-card-title'), null);
    }
}

function start() {
    chipsBesideTitlesOnResize();
    followMastheadHeight();
    railWhenWide();
    startPrintMasthead();
    acceptFileDrops();
    watch(dressShared);
}

/**
 * Run a starter once the document is parsed (an `async` module can arrive before the body exists), and only on a page
 * that names itself. An abandoned document (mirror-gate.js sending the page away) still reports a change of state,
 * with no body. A starter that throws is reported and the page works without it.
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
