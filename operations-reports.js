// @ts-check
/**
 * operations-reports.js — what the three reporting cards SHARE, and the one import they present.
 *
 * Owns: the failure/retry helper every card on the page uses, the page and document metadata the cards read
 *   (and `metaFor`, the one lookup into it), the privacy footer, the month toggle and label, the one heading
 *   builder, the relative-time formatter, `staffPageIds` (which pages Usage lists at 0) and `popularityRows`.
 * Does NOT own: any card — `operations-errors.js`, `-usage.js` and `-speed.js`, each imported DIRECTLY by
 *   `operations-app.js`. No re-export barrel: one the cards import from is a cycle (`import-graph.test.mjs`).
 *
 * WHY THE SPLIT: three cards are three unrelated jobs, and the maths is already `perf-stats.js`,
 * `usage-stats.js` and `client-errors.js`. What is here is what two cards would otherwise each spell their own
 * way — a heading, a month, a page's name.
 */
import { formatDayMonth, formatClock } from './date-format.js';
import { NAV_PAGES, NAV_GUIDES, NAV_TRAVEL_SITES, pageName } from './nav-destinations.js';
import { linkDesignerEnabled } from './auth-policy.js';

/** The privacy footer both reporting cards end on — ONE declaration, as a promise worded twice reads approximate.
 *  Anonymity last, the stronger claim. "while signed in as admin": both leave out only a SIGNED-IN admin, never
 *  a selected row (usage-reporter.js), so "your own opens" alone would promise more than either does. */
const PRIVACY_FOOTER = 'Your own opens while signed in as admin are excluded. Anonymous — we never record who.';

/**
 * Emoji + label for each page id — the Usage, App Speed and Error Log cards'. READ FROM THE DRAWER, NOT KEPT
 * BESIDE IT: a hand-kept table hides a missing entry until the page has traffic (raw id, generic 📄), so it is
 * read from each page's nav pill (`NAV_PAGES`; the Pay Calculator's `name` gives its long name).
 * `page-contract-parity.test.mjs` fails when a served page has no entry.
 * @type {Record<string, { emoji: string, label: string }>}
 */
const PAGE_META = Object.fromEntries([
    // A page taken out of the drawer can keep a row here, marked "(archived)", while "Last month" still reads its
    // counts; without one they show as its bare id and a 📄. Overtime has none (owner decision), so its last
    // views read as "overtime" until both months have rolled off (1 February 2027). Trains (retired 20 Dec 2026, v30.28)
    // has one: December's counts hold its views, and a bare "trains" beside a 📄 read as a fault.
    ...NAV_PAGES.map((page) => [page.id, { emoji: page.label.slice(0, page.label.indexOf(' ')), label: pageName(page) }]),
    ['trains', { emoji: '🚆', label: 'Trains (archived)' }],
]);

/**
 * The pages OPEN TO STAFF, whose row Usage shows even at 0 (owner decision) — absent would read as "not
 * counted", not "nobody yet". Every drawer page but the admin's own (Operations: never counted, always 0) and one
 * PAUSED, read from the switch its pill obeys — through auth-policy.js's one reading of the pause
 * (`linkDesignerEnabled`), so its e2e seam reaches this list too.
 * @param {{ linkDesigner?: boolean }} [switches] defaults to the live switch
 * @returns {string[]}
 */
function staffPageIds({ linkDesigner = linkDesignerEnabled() } = {}) {
    return NAV_PAGES.filter(p => !p.adminOnly && !(p.linksDesignerOnly && !linkDesigner)).map(p => p.id);
}

/** Document/guide OPEN counters — in the pv_ counts map with the page ids, drawn as their own "opens" group.
 *  The three documents are written here (no list of them carries an id); every GUIDE is read from `NAV_GUIDES`
 *  — and every Travel link from `NAV_TRAVEL_SITES` — by the `openId` the drawer stamps on its link, for the reason `PAGE_META` reads `NAV_PAGES` — a hand copy
 *  drifts, or is missing, until the guide has opens. `firestore-contract-parity.test.mjs` checks each id
 *  against the rules' analytics allowlist.
 * @type {Record<string, { emoji: string, label: string }>}
 */
const OPEN_META = Object.fromEntries([
    ['huddle',     { emoji: '📋', label: 'Daily Huddle' }],
    ['circular',   { emoji: '📰', label: 'Weekly Retail Circular' }],
    ['newsletter', { emoji: '🗞️', label: 'Marylebone Newsletter' }],
    ...NAV_GUIDES.map((guide) => [guide.openId, { emoji: guide.icon, label: guide.label }]),
    ...NAV_TRAVEL_SITES.map((link) => [link.openId, { emoji: link.icon, label: link.label }]),
    // The Travel sheet opening, from the Calendar bar's 🚆 or the drawer's row (travel-sheet.js); a site tapped there counts as its own id above.
    ['travel-sheet', { emoji: '🚆', label: 'Travel list (bar or menu)' }],
]);

/**
 * THE ONE LOOKUP into `PAGE_META` or `OPEN_META`: the table's OWN entry, or null. Every key reaching it was
 * written by some signed-in session, and a bare `table['constructor']` is an inherited function. On null the
 * caller draws the raw id — untrusted text — with a 📄.
 * @param {Record<string, { emoji: string, label: string }>} table @param {string|null|undefined} id
 * @returns {{ emoji: string, label: string } | null}
 */
function metaFor(table, id) {
    return typeof id === 'string' && Object.hasOwn(table, id) ? table[id] : null;
}

/**
 * THE ONE WAY a reporting card builds a heading: the emoji hidden from screen readers, the words their own span
 * (a changing month is re-written through `.lastElementChild`), both set as TEXT — so an id any session can
 * write needs no escaping. The caller states the RANK, the bug this exists to stop (hand-built, "By page" once
 * announced itself as a peer of its parent): 3 is a section under the card's `h2`, 4 one rank down. `rule`
 * draws the divider ABOVE — every section but a card's first.
 * @param {3|4} rank @param {string} emoji @param {string} label plain text
 * @param {{ rule?: boolean }} [opts]
 * @returns {HTMLHeadingElement}
 */
function reportHeading(rank, emoji, label, { rule = false } = {}) {
    const h = /** @type {HTMLHeadingElement} */ (document.createElement(rank === 4 ? 'h4' : 'h3'));
    h.className = 'speed-subhead' + (rank === 4 ? ' speed-subhead--sub' : '') + (rule ? ' speed-subhead--rule' : '');
    const icon = document.createElement('span');
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = emoji;
    const text = document.createElement('span');
    text.textContent = label;
    h.append(icon, text);
    return h;
}

/** @typedef {{ page: string, count: number }} PageCount */
/** PAGE POPULARITY'S ROWS for one month: views, busiest first, and document/guide opens apart. THIS month also lists
 *  each staff page nobody opened, at 0, in drawer order (owner decision: quiet, never missing); LAST month is as
 *  counted. @param {{ month: string, prevMonth: string, pageCounts: PageCount[], prevPageCounts: PageCount[] }} stats
 *  @param {'this'|'last'} which @param {ReadonlyArray<string>} [pageIds] `staffPageIds()`
 *  @returns {{ month: string, counts: PageCount[], opens: PageCount[] }} */
function popularityRows(stats, which, pageIds = staffPageIds()) {
    const all = which === 'this' ? stats.pageCounts : stats.prevPageCounts;
    const counts = all.filter(c => !metaFor(OPEN_META, c.page));
    if (which === 'this') counts.push(...pageIds.filter(id => !all.some(c => c.page === id)).map(page => ({ page, count: 0 })));
    return { month: which === 'this' ? stats.month : stats.prevMonth, counts, opens: all.filter(c => metaFor(OPEN_META, c.page)) };
}

/**
 * A card's load failure, with a "Try again" that re-runs JUST this card (one tap, not a page reload). FOCUS
 * GOES TO THE CARD, NOT TO NOTHING: the button disabling, then the re-render removing it, would drop a keyboard
 * user on `<body>`, so a press with the focus on it first moves it to the card's content, which survives.
 * @param {HTMLElement} content the card's content @param {string} message no "reload" — the button IS the retry
 * @param {() => void} retryFn the card's own init function
 */
function cardLoadError(content, message, retryFn) {
    content.innerHTML = '';
    const p = document.createElement('p');
    // The error's words colour is the stylesheet's (`.card-load-error`, operations-accounts.css), not an inline style.
    p.className = 'auth-desc card-load-error';
    p.textContent = message;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-action btn-secondary card-retry-btn';
    btn.textContent = '↻ Try again';
    btn.addEventListener('click', () => {
        if (document.activeElement === btn) {
            content.tabIndex = -1;
            content.focus({ preventScroll: true });
        }
        btn.disabled = true;
        content.setAttribute('aria-busy', 'true');
        retryFn();
    });
    content.append(p, btn);
}

/** The "This month / Last month" pair Usage and App Speed share — a labelled group, each button saying whether it is
 *  pressed. @param {(which: 'this'|'last') => void} onChange the month newly pressed, never the one already on
 *  @returns {HTMLElement} */
function monthToggle(onChange) {
    const group = document.createElement('div');
    group.className = 'speed-toggle';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Time window');
    /** @type {'this'|'last'} */ let active = 'this';
    for (const [key, label] of /** @type {Array<['this'|'last', string]>} */ ([['this', 'This month'], ['last', 'Last month']])) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'speed-toggle-btn' + (key === active ? ' speed-toggle-btn--on' : '');
        btn.textContent = label;
        btn.dataset.month = key;
        btn.setAttribute('aria-pressed', String(key === active));
        btn.addEventListener('click', () => {
            if (active === key) return;
            active = key;
            group.querySelectorAll('.speed-toggle-btn').forEach(b => {
                const on = /** @type {HTMLElement} */ (b).dataset.month === active;
                b.classList.toggle('speed-toggle-btn--on', on);
                b.setAttribute('aria-pressed', String(on));
            });
            onChange(key);
        });
        group.appendChild(btn);
    }
    return group;
}

/** "2026-06" → "June 2026", or "June" with `{ year: false }`; anything else comes back as it was.
 *  @param {string} ym @param {{ year?: boolean }} [opts] @returns {string} */
function monthLabel(ym, { year = true } = {}) {
    const [y, m] = String(ym).split('-').map(Number);
    if (!y || !m) return ym;
    return new Date(y, m - 1, 1).toLocaleString('en-GB', year ? { month: 'long', year: 'numeric' } : { month: 'long' });
}

/** "3h ago · 22 Jun, 14:23" — the Error Log's rows and operations-accounts.js's reset requests alike: one
 *  formatter, as a second would drift. */
function relativeTime(/** @type {Date} */ date) {
    const secs = Math.floor((Date.now() - date.getTime()) / 1000);
    const exact = `${formatDayMonth(date)}, ${formatClock(date)}`;
    let rel;
    // Both callers pass SERVER stamps, which run ahead of a device whose clock is slow — and "-90s ago" is
    // not a time. Anything this device does not yet see as past reads "just now".
    if (secs < 1)          rel = 'just now';
    else if (secs < 60)    rel = `${secs}s ago`;
    else if (secs < 3600)  rel = `${Math.floor(secs / 60)}m ago`;
    else if (secs < 86400) rel = `${Math.floor(secs / 3600)}h ago`;
    else                   rel = `${Math.floor(secs / 86400)}d ago`;
    return `${rel} · ${exact}`;
}

/**
 * Where the reader is in a list about to be drawn again: the rows whose Details they opened, and the control that has the
 * keyboard. Call it before the list is emptied and what it returns once it is full again. A row is known by its
 * `data-row`; one that has gone takes its place with it, and focus the reader has moved elsewhere is never taken.
 * @param {HTMLElement} list
 * @returns {() => void}
 */
function keepPlace(list) {
    const STOPS = 'button, summary, a[href], input, select';
    const rows = () => /** @type {HTMLElement[]} */ ([...list.querySelectorAll('[data-row]')]);
    const open = new Set(rows().filter(r => r.querySelector('details')?.open).map(r => r.dataset.row));
    const at = document.activeElement;
    const home = at && list.contains(at) ? /** @type {HTMLElement|null} */ (at.closest('[data-row]')) : null;
    const stop = home ? { row: home.dataset.row, n: [...home.querySelectorAll(STOPS)].indexOf(/** @type {Element} */ (at)) } : null;
    return () => {
        for (const r of rows()) { const d = r.querySelector('details'); if (d && open.has(r.dataset.row)) d.open = true; }
        if (!stop || (document.activeElement && document.activeElement !== document.body)) return;
        const back = rows().find(r => r.dataset.row === stop.row)?.querySelectorAll(STOPS)[stop.n];
        /** @type {HTMLElement|undefined} */ (back)?.focus({ preventScroll: true });
    };
}

export { keepPlace, PRIVACY_FOOTER, PAGE_META, OPEN_META, metaFor, reportHeading, staffPageIds, popularityRows, cardLoadError, monthToggle, monthLabel, relativeTime };
