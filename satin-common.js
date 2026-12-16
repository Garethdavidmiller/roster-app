// @ts-check
/**
 * satin-common.js — what every Satin page shares: the menu, the pop-ups, the sign-in cards, the sub-pages' masthead, and
 * the watcher that keeps them dressed. Used by satin-dress-cards.js, which every app page starts (the Calendar too, since
 * its move to Satin only, docs/SATIN_ONLY_PLAN.md 2.11: its month's heading and day faces, dressed here until then, are
 * the Calendar's own — calendar-month-head.js and calendar-renderer.js).
 *
 * Owns: the moves and the words-nobody-reads that the shared parts of the design need (the end of shared-cards.css draws them).
 * Like the page modules, it MOVES and ANNOTATES the page's own elements and never replaces one: an id, a handler or a
 * label is never lost, and what it adds is `aria-hidden` — but for the sign-in door's heading and its lines, which are
 * the card's own words and are read.
 */
import { setNavRail } from './nav-rail.js';
import { emojiOnWindows } from './windows-emoji.js';

/** The width at which the menu stands beside the page as a rail (the end of shared-cards.css asks the same). */
export const RAIL_MIN_WIDTH = 1200;

/**
 * On a wide screen the menu is a RAIL: always there, down the left, instead of a drawer behind the ☰ (owner, 9 Dec 2026:
 * "create the app for larger screen sizes"). A computer has the width a phone lacks, and spending it on the menu puts
 * every page one click away — the drawer made the most common move on a computer, going to another page, two clicks and
 * a slide. The body class lets the end of shared-cards.css draw it; `setNavRail` (nav-rail.js) gives it the rail's role.
 * Asked of the WINDOW, not the screen, so a window narrowed beside another app gets the drawer back, and again on every
 * change of width. A page whose drawer is built later (Settings, after its sign-in) is covered: the drawer asks itself.
 * @param {Window} [win]
 */
export function railWhenWide(win = window) {
    emojiOnWindows(win.document);   // the app's own emoji on a Windows computer (windows-emoji.js)
    const mq = win.matchMedia(`(min-width: ${RAIL_MIN_WIDTH}px)`);
    const apply = () => { win.document.body.classList.toggle('sp-rail', mq.matches); setNavRail(mq.matches); };
    mq.addEventListener('change', apply);
    apply();
}

/** @param {string} tag @param {string} cls @param {string} [text] */
export function el(tag, cls, text) {
    const e = document.createElement(tag);
    e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
}

/** Hide an addition from a screen reader: the page already says it. @param {HTMLElement} e */
export function hide(e) { e.setAttribute('aria-hidden', 'true'); return e; }

/**
 * Re-dress after every change the page makes. Every step must be idempotent: it looks for its own mark and leaves a
 * dressed thing alone.
 *
 * TRANSITIONAL: re-dressing after the page's own drawing exists only because Satin is dressed over today's design; a
 * page that draws itself in Satin needs none of it (owner, 10 Dec 2026).
 *
 * ── ONCE A FRAME WHILE THE PAGE LOADS, BEFORE THE PAINT ONCE IT IS SHOWN (the speed audit, 10 Dec 2026) ─────────
 *
 * Once the page is up, the dress runs in the MutationObserver's callback, at the microtask checkpoint after the change
 * and so before that frame's paint. A frame later, a page that draws inside a frame of its own (the Calendar's month)
 * was PAINTED undressed once and re-dressed a frame later, and its month and header jumped. Its own writes are taken off
 * the queue (`takeRecords`) rather than answered: they are the dress, already done.
 *
 * While the document is still loading, it runs once a frame instead. A page draws in many small steps as it starts, and
 * dressing after every one of them cost Trains and Pay about 0.15 seconds each (4G, 4× CPU, median of 5). Nobody sees
 * that frame: until the page has loaded it is behind the Calendar's splash or a card page's loading sheet.
 *
 * "SHOWN" IS EITHER (v28.77): a card page's sheet now lifts when the page has DRAWN (perf-reporter.js → markPageDrawn),
 * which can be before the document has loaded. In that gap a frame's wait was a painted frame — on CI, Pay's payslip
 * title showed once in today's words ("● Paid 23 October 2026 · P32", two lines) and was shortened a frame later,
 * moving everything under it 24px. So once the page is drawn the dress runs before the paint, and it runs once at the
 * moment it is drawn, for whatever changed while the frame's wait was pending.
 * @param {() => void} dress
 */
export function watch(dress) {
    let scheduled = false;
    const run = () => { try { dress(); } catch (err) { console.error('[satin] dress failed:', err); } };
    run();
    const shown = () => document.readyState === 'complete' || document.documentElement.classList.contains('page-drawn');
    const seen = new MutationObserver(() => {
        if (shown()) { run(); seen.takeRecords(); return; }
        if (scheduled) return;
        scheduled = true;
        requestAnimationFrame(() => { scheduled = false; run(); });
    });
    seen.observe(document.body, { childList: true, subtree: true, characterData: true });
    // perf-reporter.js's event, not its import: that module imports firebase-client.js, and Satin starts before it arrives.
    if (!shown()) document.addEventListener(PAGE_DRAWN_EVENT, () => { run(); seen.takeRecords(); }, { once: true });
}

/** perf-reporter.js → markPageDrawn dispatches it on `document`; named in both, held equal by a unit test. */
export const PAGE_DRAWN_EVENT = 'myb:page-drawn';

/** A sub-page's masthead: the app's name in two weights, the place in full white and the tool a step back. */
export function dressSubMasthead() {
    const h1 = document.querySelector('.app-header h1');
    if (!h1 || h1.querySelector('.sp-w1')) return;
    // A real space between the words, not only a margin: without it the heading's name, spoken and copied, was
    // "MaryleboneRoster" (the review of 10 Dec 2026). Inter's space is the 0.28em the margin was, so it looks the same.
    h1.replaceChildren(el('span', 'sp-w1', 'Marylebone'), ' ', el('span', 'sp-w2', 'Roster'));
}

/**
 * A folded section's datum ("2027: 32 left", a count, a state) leads its hint's line. EVERY chip in one pass, in their
 * order: Pay's Year to Date carries two (its status and its year), and moving one a pass left the second behind on a
 * first visit, where the stylesheet's grid laid it over the hint's first words.
 */
export function chipsIntoHints() {
    for (const h of document.querySelectorAll('.card-header-toggle')) {
        const chips = [...h.querySelectorAll(':scope .card-header-actions > .card-year-chip')], hint = h.querySelector('.hint');
        if (!chips.length || !hint) continue;
        // THE CHIPS ARE THE HINT'S NEIGHBOURS, NEVER ITS CHILDREN. A page rewrites its hint with `textContent`
        // (Settings names the saved work email there; Pay puts back its default) — which deleted a chip inside it,
        // and with it every later status the page wrote to the chip by id: Settings' "✓ Saved" was simply gone.
        // So the hint and its chips share one line element, which takes the hint's place in the header's grid;
        // the hint stays the same element, and its words can be rewritten without touching the chips.
        let line = hint.parentElement?.classList.contains('sp-hintline') ? hint.parentElement : null;
        if (!line) { line = el('div', 'sp-hintline'); hint.before(line); line.append(hint); }
        line.prepend(...chips.reverse());
    }
}

/**
 * THE DATUM BESIDE ITS TITLE WHERE IT FITS (owner, 9 Dec 2026: "excluding the page header the height of the cards should
 * be similar to the legacy design"). Today's puts a section's pill on the title's row; at the start of the hint's line
 * it pushed a one-line hint onto two. So the page's headers are tried with the pill up (`.sp-chip-up`,
 * the end of shared-cards.css) and keep it there only if every title is still one line — a long title, a narrow phone or
 * larger text keep the page's pills on their hints' lines, and no title ever wraps for one. Asked on every pass (a
 * pill's words arrive after load) and on a resize; a class is not a change the pages' observer sees, so this cannot
 * wake itself.
 */
export function chipsBesideTitles() {
    // ONE PLACE FOR A PAGE'S PILLS: up for every section only if every one fits. Pay's three year sections are one stack,
    // and "26/27" up on one and down on the next, the next title being longer, read as a fault.
    const withChip = [];
    for (const h of document.querySelectorAll('.card-header-toggle')) {
        const title = h.querySelector('h2');
        // Drawn at all: no boxes means `display: none`, its own or a parent's — what `checkVisibility()` answers, which
        // Safari has only from 17.4 and which THREW on the iOS 16.4–17.3 the app supports, stopping the page's dress
        // half-way (the iPhone audit, 9 Dec 2026; test/ios-floor-parity.test.mjs).
        const chip = [...h.querySelectorAll('.card-year-chip')].filter(c => c instanceof HTMLElement).find(c => !c.hidden && (c.textContent ?? '').trim() && c.getClientRects().length > 0);
        if (title && chip) { withChip.push(title); h.classList.add('sp-chip-up'); } else h.classList.remove('sp-chip-up');
    }
    // One line AND the whole of it: a one-word title cannot wrap, so squeezed beside its pill it runs on under it — Operations'
    // "📊 Usage" under "0 this month" at 320px in larger text (plan 2.5, 13 Dec 2026), one line high and three pixels too wide.
    const fits = withChip.every(title => title.getBoundingClientRect().height <= (parseFloat(getComputedStyle(title).lineHeight) || 18) * 1.5
                                      && title.scrollWidth <= title.clientWidth + 1);
    if (!fits) for (const title of withChip) title.closest('.card-header-toggle')?.classList.remove('sp-chip-up');
}

let chipsOnResize = false;
/**
 * Re-decide where each pill goes when the width changes (a phone turned, larger text set) — and when a section or a
 * pill is SHOWN or HIDDEN, which a page does with the `hidden` attribute: the pages' observer watches words and
 * elements, not attributes, so Settings' Install card, shown on an iPhone after the page has loaded, kept its pill on
 * the hint's line while its neighbours' had gone up (CI's iPhone run, 9 Dec 2026). Watching `hidden` alone cannot wake
 * itself: this only ever changes a class. Once per page.
 */
export function chipsBesideTitlesOnResize() {
    if (chipsOnResize) return;
    chipsOnResize = true;
    let pending = false;
    const again = () => {
        if (pending) return;
        pending = true;
        requestAnimationFrame(() => { pending = false; chipsBesideTitles(); });
    };
    window.addEventListener('resize', again);
    new MutationObserver(again).observe(document.body, { attributes: true, attributeFilter: ['hidden'], subtree: true });
}

/** The shared parts every Satin page dresses on each pass. */
export function dressShared() {
    dressMenu();
    dressNotices();
    dressPickers();
    dressViewers();
    dressDoorHeads();
    chipsBesideTitles();   // last: after a page's chipsIntoHints, which runs before this on every pass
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
        // Christmas and the New Year keep today's card, masthead and all (owner, 9 Dec 2026): no tile, no date rewrite.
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
        // replaced the word, and that one notice lost its section (the Satin check, 11 Dec 2026).
        const date = /** @type {HTMLElement|null} */ (head.querySelector('.notice-date'));
        if (date && words.length) date.dataset.section = words.join(' ');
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

/** Which page this is, for the sign-in card's tile: its emoji, its tile's colour and its name. */
const PAGE_DOOR = /** @type {Record<string, [string, string, string]>} */ ({
    calendar: ['📅', 'calendar', 'Calendar'], admin: ['📝', 'admin', 'Admin'], settings: ['⚙️', 'settings', 'Settings'],
    selector: ['🗓️', 'selector', 'Links Selector'], newlink: ['🔁', 'newlink', 'New CEA Link'],
    trains: ['🚆', 'trains', 'Trains'], pay: ['💷', 'pay', 'Pay Calculator'], ops: ['🔧', 'ops', 'Operations'],
    links: ['📐', 'links', 'Link Designer'],
});

/**
 * THE SIGN-IN CARDS' DOOR HEAD (SATIN_DESIGN_LANGUAGE.md §6.1): the page's tile at 48px beside the title, a quiet line
 * under it. The sign-in card, "sign in again", the set-a-password step and a page's refusal card. Today's words only.
 * @param {string} [page] the page's key in PAGE_DOOR
 */
function dressDoorHeads(page = document.body.dataset.satinPage ?? 'calendar') {
    const pageTile = (/** @type {string} */ emoji, /** @type {string} */ kind) => { const t = hide(el('span', 'sp-ptile', emoji)); t.dataset.page = kind; return t; };
    const door = (/** @type {Element|null} */ card, /** @type {HTMLElement} */ tile, /** @type {Element|null} */ title, /** @type {Element|null} */ line) => {
        if (!card || card.querySelector('.sp-door-head') || !title) return;
        const head = el('div', 'sp-door-head');
        head.append(tile, title);
        if (line) head.append(line);
        card.prepend(head);
    };
    const [emoji, kind, name] = PAGE_DOOR[page] ?? PAGE_DOOR.calendar;
    const login = document.getElementById('loginCard');
    if (login && !login.querySelector('.sp-door-head')) door(login, pageTile(emoji, kind), el('h2', 'sp-door-title', 'Sign in'), el('div', 'sp-door-line', name));
    // THE CALENDAR'S FRONT DOOR SAYS WHAT SIGNING IN GIVES YOU (owner, 10 Dec 2026, approving the line proposed on 6 Dec
    // after seeing it beside today's): one quiet sentence under the head, for the colleague who has never signed in.
    // The front door only — a page's own sign-in card is already on the page it names.
    if (page === 'calendar' && login?.closest('#calendarLock') && !login.querySelector('.sp-door-lead')) {
        login.querySelector('.sp-door-head')?.after(el('p', 'sp-door-lead', 'Your shifts, rest days and leave for any month, and who you’re on with each day.'));
    }
    const again = document.querySelector('.cal-lock-card:not(.cal-noconn-card)');
    door(again, pageTile('📅', 'calendar'), el('h2', 'sp-door-title', 'Sign in'), again?.querySelector('.login-subtitle') ?? null);
    // NO CONNECTION (owner, 12 Dec 2026): the same door, headed by the STATE, never "Sign in" — a dropped signal is not a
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

// ═══ SATIN ON PAPER — the printed masthead (owner, 11 Dec 2026: the print prototype approved) ═════════════════════════
//
// Every Satin printout opens with ONE block, so a roster, a team week and a pay estimate laid side by side read as papers
// from the same app (SATIN_DESIGN_LANGUAGE.md §6.12; the end of shared-cards.css draws it, in print only):
//
//     MARYLEBONE ROSTER · <the tool>                       Printed Fri 11 December 2026 · 09:00
//     <whose / what it is>                                  ← the title
//     <which month, week, period or proposal>               ← the context line
//
// IT SAYS NOTHING THE PAGE DOES NOT: every word is read from what the page already stamps for its own printout (the
// Calendar's `data-member-name` and `data-print-date`, Team View's print header, the Selector's print line, Pay's
// `data-print-line`) or from the Satin page head. Only Trains and New CEA Link, which printed no time, get one made here.
//
// BUILT AT LOAD AND KEPT CURRENT, NEVER ONLY AT `beforeprint`: Safari fires no `beforeprint` for AirPrint (CLAUDE.md, the
// iOS hazards), so a masthead built only then would be missing from exactly the phones that print that way. It is
// rebuilt whenever what it reads changes (one rebuild a frame), and again at `beforeprint` where that fires.
//
// `hidden` on screen; only the print block shows it, and only under a Satin body class.

/** @param {Element|null|undefined} e */
const words = (e) => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();

/** "Printed Fri 11 December 2026 · 09:00", the app's own wording for the stamp. @param {Date} [d] */
export function printedStamp(d = new Date()) {
    const day = d.toLocaleDateString('en-GB', { weekday: 'short' });
    const date = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
    const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
    return `Printed ${day} ${date} · ${time}`;
}

/** "…· Printed Wed 15 July 2026 · 09:00" → what comes before, and the stamp. @param {string} s */
function splitPrinted(s) {
    const i = s.indexOf('Printed ');
    return i < 0 ? { before: s, printed: '' } : { before: s.slice(0, i).replace(/[\s·]+$/, ''), printed: s.slice(i) };
}

/**
 * What this page's printout is, read from the page. Exported for its unit test.
 * @param {Document} [doc]
 * @returns {{ tool: string, title: string, sub: string, printed: string } | null} null where no masthead prints
 */
export function printDocument(doc = document) {
    const b = doc.body;
    if (b.classList.contains('satinsel')) {   // before the Calendar: the Selector wears .satinpage too
        const { before, printed } = splitPrinted(words(doc.getElementById('selectorPrintChoice')));
        // "Balanced V6 (MB-26-V6 · 1818a1c2), the year 2027 · …": the name, then the reference and the rest. The Year view's
        // ", the year" printed as ", , the year"; and Compare all names no proposal, so its first phrase is the title and
        // the rest the line beneath, not one title over two lines (the rest of the paper, 11 Dec 2026).
        const m = before.match(/^([^(]+)\(([^)]*)\)[\s,·]*(.*)$/);
        if (m) return { tool: 'Links Selector', title: m[1].trim(), sub: [m[2], m[3]].filter(Boolean).join(' · '), printed };
        const [title, ...rest] = before.split(' · ');
        return { tool: 'Links Selector', title: title.trim(), sub: rest.join(' · '), printed };
    }
    if (b.classList.contains('satinpage')) {
        const header = doc.querySelector('.header');
        const printed = header?.getAttribute('data-print-date') || printedStamp();
        if (b.classList.contains('team-view-active')) {
            const parts = words(doc.querySelector('.tv-print-header')).split('·').map(s => s.trim()).filter(Boolean);
            return { tool: 'Team week', title: parts[2] || 'Team week', sub: parts[1] || '', printed };
        }
        return { tool: 'Roster', title: header?.getAttribute('data-member-name') || 'Calendar', sub: words(doc.querySelector('.week-info-text')), printed };
    }
    // Admin, Settings and Operations print a note, not the page (`.print-notice`; the end of shared-cards.css): the masthead
    // names the page, and the note says the rest.
    const notice = doc.querySelector('body > .print-notice');
    if (notice && b.classList.contains('satinadmin')) {
        return { tool: '', title: words(notice.querySelector('.print-notice-page')), sub: '', printed: printedStamp() };
    }
    if (b.classList.contains('satinpay')) {
        const { before, printed } = splitPrinted(doc.querySelector('.app-header')?.getAttribute('data-print-line') || '');
        return { tool: 'Pay Calculator', title: 'Pay estimate', sub: before, printed: printed || printedStamp() };
    }
    for (const [cls, tool] of /** @type {const} */ ([['satintrains', 'Trains'], ['satinnewlink', 'New CEA Link']])) {
        if (!b.classList.contains(cls)) continue;
        const head = doc.querySelector('.sp-page-head');
        return { tool, title: words(head?.querySelector('.sp-door-title')) || tool, sub: words(head?.querySelector('.sp-door-line')), printed: printedStamp() };
    }
    return null;
}

/** Build the masthead, or bring it up to date. Idempotent. */
function buildPrintMast() {
    const doc = printDocument();
    let mast = /** @type {HTMLElement|null} */ (document.querySelector('.pr-mast'));
    if (!doc) { mast?.remove(); return; }
    if (!mast) {
        mast = el('div', 'pr-mast');
        mast.hidden = true;
        hide(mast);   // the page already says every word of it
        const kicker = el('div', 'pr-kicker');
        const icon = /** @type {HTMLImageElement} */ (el('img', 'pr-icon'));
        icon.src = './icon-v2-192.png';
        icon.alt = '';
        kicker.append(icon, el('span', 'pr-app', 'Marylebone Roster'), el('span', 'pr-tool'));
        mast.append(kicker, el('div', 'pr-printed'), el('div', 'pr-title'), el('div', 'pr-sub'));
    }
    for (const [cls, v] of /** @type {[string, string][]} */ ([['pr-tool', doc.tool], ['pr-printed', doc.printed], ['pr-title', doc.title], ['pr-sub', doc.sub]])) {
        const part = /** @type {HTMLElement} */ (mast.querySelector('.' + cls));
        if (part.textContent !== v) part.textContent = v;
        part.hidden = !v;
    }
    // First in the sheet's flow: a page's printed note, else the Calendar's and the Selector's print container, else the body.
    const host = document.querySelector('body > .print-notice') ?? document.querySelector('body > .container') ?? document.body;
    if (host.firstElementChild !== mast) host.prepend(mast);
}

/**
 * Bring the printed masthead up to date NOW, where this page started one — for a page that has just written what it reads
 * (links-selector-app.js stamps the print time in its own `beforeprint`, which may run after the one below, and the
 * observer's rebuild waits a frame the print snapshot does not). A page with no masthead is left alone.
 */
export function refreshPrintMast() {
    if (!document.body.dataset.printMast) return;
    try { buildPrintMast(); } catch (err) { console.error('[satin] print masthead failed:', err); }
}

/** Start the printed masthead on this page: built now, kept current, and rebuilt at `beforeprint`. */
export function startPrintMast() {
    if (document.body.dataset.printMast) return;
    document.body.dataset.printMast = '1';
    let queued = false;
    const seen = new MutationObserver(() => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(() => {
            queued = false;
            seen.disconnect();   // its own writes are not news
            try { buildPrintMast(); } catch (err) { console.error('[satin] print masthead failed:', err); }
            observe();
        });
    });
    const observe = () => seen.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true,
        attributeFilter: ['class', 'data-print-date', 'data-member-name', 'data-print-line'] });
    try { buildPrintMast(); } catch (err) { console.error('[satin] print masthead failed:', err); }
    observe();
    window.addEventListener('beforeprint', () => { try { buildPrintMast(); } catch (err) { console.error('[satin] print masthead failed:', err); } });
}

// ── SHARED BY THE CARD PAGES' DRESS MODULES (satin-dress-*.js): the page's head, and Tips in Satin's words ──

/**
 * THE PAGE'S HEAD (owner, 9 Dec 2026: "There is no actual title saying pay calculator"). Satin's masthead carries only the
 * page's tile, so on a card page the page's NAME was nowhere. The sheet opens on the head every Satin thing about a page
 * wears — the sign-in door's and a guide's (SATIN_DESIGN_LANGUAGE.md §6.1): the page's tile, its name, one quiet line
 * (40px and 18px on a card page: the end of shared-cards.css). Each line is the first clause of that page's own sign-in
 * words, so no new words. Admin too since the owner's "Do your suggestions" (9 Dec 2026): it had kept its name in the
 * masthead (approved 6 Dec), the one card page that did not open on it; its line is its own "What it does". The Links
 * Selector is the Calendar's sister and has its month for a heading.
 *
 * Open the page's sheet on its head, once. The tile says nothing a screen reader needs (the title does), so it is hidden.
 * Each card page's dress module holds its own words (its `HEAD`), so a page's move to Satin only takes them with it.
 * @param {[string, string, string, string]} words the tile's emoji, the page's kind (the tile's `data-page`, which colours
 *   it), the page's name and its quiet line
 * @param {Element|null} [into] where it leads — a card page's <main>; the Links Selector's sheet
 */
export function dressPageHead(words, into = document.querySelector('main')) {
    const main = into;
    if (!main || !words) return;
    const [emoji, kind, name, fixedLine] = words;
    // A page whose line changes hands it over on <main> (New CEA Link, once a proposal is chosen: newlink-config.js →
    // pageLine); every other page's line is the fixed one in its HEAD. A head already drawn follows it: Satin can draw the
    // head before the page's own script has said which proposal was chosen (satin-boot.js). The watcher observes no
    // attributes: the head follows on the page's next drawing, which comes with the line (newlink-app.js draws as it
    // sets it).
    const line = main.getAttribute('data-sp-line') || fixedLine;
    const drawn = main.querySelector(':scope > .sp-page-head .sp-door-line');
    if (drawn) {
        const want = line.replace(/ (\S+)$/, '\u00a0$1');
        if (drawn.textContent !== want) drawn.textContent = want;   // only on a change: the watch would see its own write
        return;
    }
    if (main.querySelector(':scope > .sp-page-head')) return;
    const tile = hide(el('span', 'sp-ptile', emoji));
    tile.dataset.page = kind;
    const head = el('div', 'sp-door-head sp-page-head');
    // The last two words held together: the line wraps plainly (as full as each line will go, in every engine), and
    // this keeps its last word from standing alone.
    head.append(tile, el('h2', 'sp-door-title', name), el('div', 'sp-door-line', line.replace(/ (\S+)$/, '\u00a0$1')));
    main.prepend(head);
}

/**
 * Replace today's words with Satin's, in a Tips object, wherever today's are still found.
 * @param {Record<string, { sections?: { items?: { html?: string }[] }[] }>} tips
 * @param {[string, string][]} swaps today's words and Satin's, in pairs — each page's dress module holds its own
 * @param {string} [page] the page, named in the warning; empty where a line may rightly be absent
 */
export function satinTipWords(tips, swaps, page = '') {
    let missing = 0;
    for (const [was, now] of swaps) {
        let found = false;
        for (const card of Object.values(tips)) for (const section of card.sections ?? []) for (const item of section.items ?? []) {
            if (typeof item.html === 'string' && item.html.includes(was)) { item.html = item.html.replace(was, now); found = true; }
        }
        if (!found) missing++;
    }
    if (missing && page) console.warn(`[satin] ${missing} of ${page}'s Tips lines were not found; they keep today's words`);
}
