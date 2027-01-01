// @ts-check
/**
 * nav-search.js — THE MENU'S SEARCH, DRAWN: one box at the top of the drawer that takes a colleague to a screen, a card,
 * a document, a website or a guide, or answers them there and then. What the words MEAN is nav-search-match.js's; what
 * can be reached is nav-places.js's; this draws the result and nothing else.
 *
 * LAZY-LOADED by nav-guide-fold.js when the box first gains focus, because of the ~100KB guide index.
 *
 * ── THE SHAPE: IT ANSWERS, THEN LEADS ON (SATIN_DESIGN_LANGUAGE.md §6.1) ──
 *   1. an ANSWER, on a card in its subject's own colour: what RDW is, when payday is. Nothing on it is pressed;
 *   2. GO TO: the places, each on a tile in the colour of the page it opens, as that page's row in the menu has;
 *   3. IN THE GUIDES: a card a guide, named once at its head, so no row repeats it.
 *
 * ── RULES AN EDIT CAN BREAK ──
 * 1. **NOTHING HERE OPENS ANYTHING BY ITSELF.** A place is a plain link, so the unsaved-work question hears it; what the
 *    menu already has is a CLONE of its own row, so nav-panel.js's one click handler answers both alike; Sign out and
 *    About press the menu's own buttons.
 * 2. **EVIDENCE CHIPS**: a provisional state the guide's page declares is shown on its row, one chip a state, never merged
 *    into a "worst" and never dropped (guide-search.js, rule 1). One declared by ONE CLAIM inside the card says so.
 * 3. **NEVER A DEAD END.** More than fits is behind a button that shows it, and nothing found offers words that work, with
 *    the menu still under them.
 * 4. SEARCH MODE (`.nav-panel--searching`, shared-nav.css): while there are results the menu's own rows step aside, so
 *    they sit under the box and not under the iPhone keyboard, which does not resize the page.
 */

import { londonNow } from './date-format.js';
import { GUIDE_INDEX } from './guide-index.js';
import { GLOSSARY } from './glossary.js';
import { placesFor, inOrder, MENU_ROWS, MENU_BUTTONS } from './nav-places.js';
import { searchApp, searchStatusText } from './nav-search-match.js';
import { hasPlace, isPlainClick } from './overlay.js';
import { canInstall } from './display-mode.js';

/** How the three provisional states read on a result row. Wording follows the guides' own pills. */
const EVIDENCE_LABELS = {
    conflict:    '⚠ Source conflict — check the retail system',
    unconfirmed: '⚠ Unconfirmed — check the retail system',
    draft:       'Draft — source not yet verified',
};
/**
 * A guide whose page sends the reader somewhere else: the FIP guide's conflict is a question for Rail Staff Travel, as
 * a retail system sells no FIP coupon. And one whose draft means something else: the Railcard guide's one draft WAS
 * read at its source, which does not say, so "source not yet verified" would tell a member nobody had looked.
 * @type {Record<string, Partial<Record<keyof typeof EVIDENCE_LABELS, string>>>}
 */
const PAGE_EVIDENCE_LABELS = {
    'fip-guide.html': { conflict: '⚠ Source conflict — ask Rail Staff Travel' },
    'railcard-guide.html': { draft: 'Draft — the source does not say' },
};
/**
 * A state declared only by a claim-level marker: one rule in the card, not the card. The page's own advice is kept.
 * @type {Partial<Record<keyof typeof EVIDENCE_LABELS, string>>}
 */
const CLAIM_EVIDENCE_LABELS = { conflict: '⚠ One rule in conflict — see the card' };
/** @type {Record<string, Partial<Record<keyof typeof EVIDENCE_LABELS, string>>>} */
const PAGE_CLAIM_EVIDENCE_LABELS = {
    'fip-guide.html': { conflict: '⚠ One rule in conflict — ask Rail Staff Travel' },
};

/** The rows drawn at first: few enough to read, and the best of each. Everything else is behind "Show all". */
const PLACES_FIRST = 5, GUIDES_FIRST = 3, GUIDES_ALONE = 8;

/** Words that work, for somebody whose own did not. */
const EXAMPLES = Object.freeze(['Leave', 'Payslip', 'Railcard']);

/** @param {string} tag @param {string} className @param {string} [text] */
function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

/** A row's tile, its emoji hidden from a screen reader. @param {string} emoji */
function tile(emoji) {
    const t = el('span', '', emoji);
    t.setAttribute('aria-hidden', 'true');
    return t;
}

/** A row's words, as every row in the menu has them. @param {string} title @param {string} sub */
function words(title, sub) {
    const text = el('span', 'nav-link-text');
    text.append(el('span', 'nav-link-title', title));
    if (sub) text.append(el('span', 'nav-link-sub', sub));
    return text;
}

/**
 * Wire the search box. Called once per drawer BUILD: a rebuilt drawer has a fresh box.
 *
 * @param {object} cfg
 * @param {ReadonlyArray<{icon: string, label: string, url: string, openId: string}>} cfg.guides the drawer's NAV_GUIDES,
 *   handed over, so the results can only ever name a guide the drawer lists
 * @param {import('./nav-destinations.js').NavGates} cfg.gates the ones the drawer's own pills were drawn with
 * @param {string} cfg.currentPage
 * @param {(card: string) => void} cfg.openHere closes the menu, then opens a card of the page being looked at
 */
export function initNavSearch({ guides, gates, currentPage, openHere }) {
    const input    = /** @type {HTMLInputElement|null} */ (document.getElementById('navGuideSearchInput'));
    const _results = document.getElementById('navGuideSearchResults');
    const _status  = document.getElementById('navGuideSearchStatus');
    const panel = document.getElementById('navPanel');
    if (!input || !_results || !_status || !panel) return;
    const box = input, results = _results, status = _status;   // re-bound after the guard, for the closures below

    /** Guide metadata by basename — result rows join the index to the drawer's own entries. */
    const byPage = new Map(guides.map(g => [g.url.replace(/^\.\//, ''), g]));

    /** What this reader can reach now, the menu's own rows read as they stand. */
    function places() {
        /** @type {import('./nav-places.js').Findable[]} */ const own = [];
        for (const { press, words: also } of MENU_ROWS) {
            const row = /** @type {HTMLElement|null} */ (panel?.querySelector(`.nav-panel-section ${press}`));
            if (row && !row.closest('[hidden]')) own.push({ row, title: row.querySelector('.nav-link-title')?.textContent ?? '', words: also });
        }
        for (const b of MENU_BUTTONS) if (document.querySelector(b.press)) own.push(b);
        // A card the page being looked at is not showing (no newsletter link to rotate yet) is not offered there.
        // Team View while it is on the screen is where the reader IS (`data-place-shown`, calendar-team-chrome.js).
        const all = placesFor(gates, currentPage, { canInstall: canInstall() }).map(p => (p.here && document.querySelector(`[data-place-shown="${p.card}"]`) ? { ...p, current: true } : p));
        return inOrder(all.filter(p => !p.here || p.current || hasPlace(p.card ?? '')), own);
    }

    /** @param {import('./nav-places.js').Findable} p @returns {HTMLLIElement} */
    function placeRow(p) {
        const li = document.createElement('li');
        if (p.row) {                                          // rule 1: the menu's own row, again
            const row = /** @type {HTMLElement} */ (p.row.cloneNode(true));
            row.hidden = false;
            li.append(row);
            return li;
        }
        const { icon = '', sub = '', press = '', href = '', card = '' } = p;
        const row = p.current ? el('span', '') : p.press ? el('button', '') : el('a', '');
        row.className = `nav-panel-link nav-gs-place ${p.colorClass ?? ''}`.trim();
        row.append(tile(icon), words(p.title, sub));
        if (p.current) { row.classList.add('nav-panel-pill--current'); row.setAttribute('aria-current', 'page'); }
        else if (p.press) {
            /** @type {HTMLButtonElement} */ (row).type = 'button';
            row.addEventListener('click', e => { e.stopPropagation(); /** @type {HTMLElement|null} */ (document.querySelector(press))?.click(); });
        } else {
            // A card of THIS page is a bare fragment: nothing is left, so nothing unsaved is asked about (page-session.js).
            /** @type {HTMLAnchorElement} */ (row).href = p.here ? `#${card}` : href;
            if (p.here) row.addEventListener('click', e => {
                if (!isPlainClick(e)) return;
                e.preventDefault(); e.stopPropagation();
                // Beside the page the menu does not shut, so it is put back here, or its own rows stay hidden behind the search. The box
                // takes the keyboard first: the row goes, and a pop-up this opens hands the keyboard back to what had it.
                if (!panel?.classList.contains('open')) { box.focus({ preventScroll: true }); clear(); }
                openHere(card ?? '');
            });
        }
        li.append(row);
        return li;
    }

    /** @param {import('./guide-search.js').GuideSearchResult} r @param {{ url: string, openId: string }} g @returns {HTMLLIElement} */
    function guideRow(r, g) {
        const li = document.createElement('li');
        const a  = document.createElement('a');
        a.className = 'nav-panel-link nav-panel-link--guide nav-gs-part';
        a.href = `${g.url}#${r.id}`;
        a.dataset.openId = g.openId;
        const text = words(r.title, '');
        for (const state of r.evidence) {
            const key = /** @type {keyof typeof EVIDENCE_LABELS} */ (state);
            const label = (r.claim || []).includes(state)
                ? (PAGE_CLAIM_EVIDENCE_LABELS[r.page]?.[key] ?? CLAIM_EVIDENCE_LABELS[key])
                : undefined;
            text.append(el('span', `nav-gs-flag nav-gs-flag--${state}`, (label ?? PAGE_EVIDENCE_LABELS[r.page]?.[key] ?? EVIDENCE_LABELS[key]) || state));
        }
        a.append(text);
        li.append(a);
        return li;
    }

    let groups = 0;
    /** A group: its quiet heading and its rows. @param {string} heading @param {string} icon @param {number} total @param {HTMLLIElement[]} rows @param {string} kind */
    function group(heading, icon, total, rows, kind) {
        const wrap = el('div', `nav-gs-group nav-gs-group--${kind}`), h = el('p', 'nav-gs-heading'), list = el('ul', 'nav-panel-links');
        h.id = `navGsGroup${++groups}`;
        if (icon) { const i = tile(icon); i.className = 'nav-gs-ico'; h.append(i, ' '); }
        h.append(heading);
        if (total) h.dataset.count = String(total);
        list.setAttribute('role', 'list');
        list.setAttribute('aria-labelledby', h.id);
        list.append(...rows);
        wrap.append(h, list);
        return wrap;
    }

    /** @param {{ icon: string, title: string, line: string, kind: string }} a */
    function answerCard(a) {
        const card = el('div', `nav-gs-answer pn-k--${a.kind}`), text = el('div', 'nav-gs-answer-text');
        text.append(el('p', 'nav-gs-answer-title', a.title), el('p', 'nav-gs-answer-line', a.line));
        card.append(tile(a.icon), text);
        return card;
    }

    let showAll = false;

    function render() {
        const q = box.value;
        const found = searchApp({ query: q, places: places(), index: GUIDE_INDEX.filter(u => byPage.has(u.page)), glossary: GLOSSARY, today: londonNow(), paid: gates.isNotOtherStaff !== false });
        const any = !!found.answer || found.places.length > 0 || found.guides.length > 0;
        results.textContent = '';
        results.hidden = !found.active;
        panel?.classList.toggle('nav-panel--searching', found.active && any);
        delete status.dataset.state;                          // the "unavailable" line's tone (nav-guide-fold.js)
        if (!found.active) { status.textContent = ''; return; }

        const near = found.said === '…';
        if (found.said) {
            const p = el('p', 'nav-gs-said', near ? 'Nothing matches all of that. The nearest:' : 'Showing results for ');
            if (!near) p.append(el('strong', '', found.said));
            results.append(p);
        }
        if (found.answer) results.append(answerCard(found.answer));

        const goTo = showAll ? found.places : found.places.slice(0, PLACES_FIRST);
        if (goTo.length) results.append(group('Go to', '', 0, goTo.map(placeRow), 'places'));

        const guidesFirst = showAll ? found.guides : found.guides.slice(0, found.answer || goTo.length ? GUIDES_FIRST : GUIDES_ALONE);
        for (const page of new Set(guidesFirst.map(r => r.page))) {
            const g = /** @type {{ icon: string, label: string, url: string, openId: string }} */ (byPage.get(page));
            results.append(group(g.label, g.icon, found.guides.filter(r => r.page === page).length, guidesFirst.filter(r => r.page === page).map(r => guideRow(r, g)), 'guide'));
        }
        const total = found.places.length + found.guides.length, drawn = goTo.length + guidesFirst.length;
        if (drawn < total) {
            const more = el('button', 'nav-gs-more', `Show all ${total}`);
            /** @type {HTMLButtonElement} */ (more).type = 'button';
            more.addEventListener('click', e => {
                e.stopPropagation();
                const rows = () => /** @type {HTMLElement[]} */ ([...results.querySelectorAll('.nav-panel-link')]), had = new Set(rows().map(r => r.outerHTML));
                showAll = true;
                render();
                // The button has gone: the keyboard goes on from the first row it added, wherever in the groups that is.
                rows().find(r => !had.has(r.outerHTML) && r.matches('a, button'))?.focus({ preventScroll: true });
            });
            results.append(more);
        }
        if (!any) results.append(nothing(q.trim()));
        status.textContent = any ? `${near ? 'Nothing matches all of that. The nearest: ' : found.said ? `Showing results for ${found.said}: ` : ''}${searchStatusText({ answered: !!found.answer, places: found.places.length, guides: found.guides.length })}`
            : `Nothing found for ${q.trim()}. Try one of the words below, or a page in the menu.`;
    }

    /** Nothing found: says so, and offers words that work. The menu stays under it. @param {string} q */
    function nothing(q) {
        const wrap = el('div', 'nav-gs-none'), p = el('p', 'nav-gs-none-line', 'Nothing found for '), chips = el('div', 'nav-gs-tries');
        p.append(el('strong', '', `“${q}”`), '. Try one of these:');
        for (const word of EXAMPLES) {
            const b = el('button', 'nav-gs-try', word);
            /** @type {HTMLButtonElement} */ (b).type = 'button';
            b.addEventListener('click', e => { e.stopPropagation(); box.value = word; showAll = false; render(); box.focus({ preventScroll: true }); });
            chips.append(b);
        }
        wrap.append(p, chips);
        return wrap;
    }

    const clear = () => { box.value = ''; showAll = false; render(); };
    box.addEventListener('input', () => { showAll = false; render(); const body = panel.querySelector('.nav-panel-body'); if (body) body.scrollTop = 0; });
    box.addEventListener('keydown', (e) => {
        // Escape with text in the box clears it; only an EMPTY box lets Escape bubble on to close the drawer.
        if (e.key === 'Escape' && box.value) { e.stopPropagation(); clear(); }
        // THE KEYBOARD'S SEARCH KEY PUTS THE KEYBOARD AWAY: results arrive as you type, and on an iPhone it covers
        // them. Not mid-IME composition, where Enter commits the characters.
        // To the results, or the next Tab starts again at the menu's top.
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); box.blur(); if (!results.hidden) { results.tabIndex = -1; results.focus({ preventScroll: true }); } }
    });

    // RESTORED WHEN THE DRAWER NEXT OPENS, not as it closes, or the menu reappears while it slides away.
    if (typeof MutationObserver === 'function') {
        let wasOpen = panel.classList.contains('open');
        new MutationObserver(() => {
            const open = panel.classList.contains('open');
            if (open && !wasOpen && box.value) clear();
            wasOpen = open;
        }).observe(panel, { attributes: true, attributeFilter: ['class'] });
    }

    render();   // the focus that loaded the module may follow typed characters
}
