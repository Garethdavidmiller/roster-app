// @ts-check
/**
 * nav-guide-search.js — the cross-guide search box in the nav drawer's Reference zone.
 *
 * LAZY-LOADED: nav-guide-fold.js imports this module (and, through it, the ~100KB generated index) only when the
 * search input first gains focus — the drawer must stay cheap on every page boot. It renders results; every
 * RULE lives elsewhere: matching in guide-search.js (pure, tested), the index's truth in
 * guide-index-parity.test.mjs, and navigation in nav-panel.js's delegated guide-link handler.
 *
 * That last point is load-bearing: a result row is an ordinary `<a class="nav-panel-link--guide" data-open-id
 * href="…#anchor">`, so the SAME delegated handler gives results the open-counter, the `?from=` back-link
 * hint (the hash survives `searchParams.set`) and the Android-Back history dance. Rendering anything else
 * would fork that behaviour.
 *
 * Evidence chips: a provisional state the page declares is shown on the row, one chip per state, never merged
 * into a "worst" and never dropped (guide-search.js header, rule 1). A state the unit declares only through ONE
 * CLAIM inside it (the Shakespeare Explorer's break of journey, the Vilnius–Riga train on two FIP cards) says so —
 * "one rule in conflict" — rather than marking the whole product as a source conflict (guides check, 16 Dec 2026;
 * scripts/guide-index-lib.mjs → CLAIM_MARKERS).
 *
 * THE COUNT IS THE WHOLE COUNT (guides check, 16 Dec 2026). The rows stop at RESULT_LIMIT, and the line said
 * "8 matches" for any query with more, read out as the whole answer through the live region: now "8 of 23 matches"
 * when capped, "3 matches" when not.
 *
 * SEARCH MODE: while a query is active the drawer's pills and Latest section step aside, so the results sit
 * just under the box rather than ~500px down — under the iPhone keyboard, which does not resize the page. The
 * rules are beside `syncSearchMode`; the hiding is one CSS rule, `.nav-panel--searching` in shared-nav.css.
 */

import { GUIDE_INDEX } from './guide-index.js';
import { searchGuideIndex, tokeniseText } from './guide-search.js';

/** How the three provisional states read on a result row. Wording follows the guides' own pills. */
const EVIDENCE_LABELS = {
    conflict:    '⚠ Source conflict — check the retail system',
    unconfirmed: '⚠ Unconfirmed — check the retail system',
    draft:       'Draft — source not yet verified',
};
/**
 * A guide whose page sends the reader somewhere else: the FIP guide's conflict (the Vilnius–Riga train) is a
 * question for Rail Staff Travel, as its source banner says — a retail system sells no FIP coupon. And a
 * guide whose draft means something else: the Railcard guide's one draft (how long a Jobcentre Plus card
 * lasts) WAS read at its source, which does not say ("not established"), so the Rangers guide's "source not
 * yet verified" would tell a member nobody had looked. Its only draft marker is `rc-unsourced`.
 * @type {Record<string, Partial<Record<keyof typeof EVIDENCE_LABELS, string>>>}
 */
const PAGE_EVIDENCE_LABELS = {
    'fip-guide.html': { conflict: '⚠ Source conflict — ask Rail Staff Travel' },
    'railcard-guide.html': { draft: 'Draft — the source does not say' },
};
/**
 * A state declared only by a claim-level marker: one rule in the card, not the card (header). The page's own
 * advice is kept — the FIP guide's question is still for Rail Staff Travel.
 * @type {Partial<Record<keyof typeof EVIDENCE_LABELS, string>>}
 */
const CLAIM_EVIDENCE_LABELS = { conflict: '⚠ One rule in conflict — see the card' };
/** @type {Record<string, Partial<Record<keyof typeof EVIDENCE_LABELS, string>>>} */
const PAGE_CLAIM_EVIDENCE_LABELS = {
    'fip-guide.html': { conflict: '⚠ One rule in conflict — ask Rail Staff Travel' },
};

const RESULT_LIMIT = 8;

/**
 * The status line's words for a search: how many rows are shown, of how many matches.
 * @param {number} shown the rows drawn (at most RESULT_LIMIT)
 * @param {number} total every match
 * @returns {string}
 */
export function searchStatusText(shown, total) {
    if (total === 0) return 'No matches in the guides — try a different word';
    const noun = total === 1 ? 'match' : 'matches';
    return shown < total ? `${shown} of ${total} ${noun}` : `${total} ${noun}`;
}

/**
 * Wire the search box. Called once per drawer BUILD, by nav-guide-fold.js on the box's first focus — a
 * rebuilt drawer (`resetNavPanel` then `initNavPanel`) has a fresh box and wires it again.
 *
 * @param {{ guides: ReadonlyArray<{icon: string, label: string, url: string, openId: string}> }} cfg
 *   `guides` is the drawer's NAV_GUIDES (nav-destinations.js), handed over by nav-guide-fold.js, so the
 *   results can only ever name a guide the drawer lists.
 */
export function initGuideSearch({ guides }) {
    const input    = /** @type {HTMLInputElement|null} */ (document.getElementById('navGuideSearchInput'));
    const _results = document.getElementById('navGuideSearchResults');
    const _status  = document.getElementById('navGuideSearchStatus');
    const _list    = document.getElementById('navGuidesList');
    if (!input || !_results || !_status || !_list) return;
    // Re-bound after the guard so the closures below see non-null types (narrowing does not
    // survive into a nested function).
    const results = _results, status = _status, list = _list;
    const panel = document.getElementById('navPanel');
    const zone  = document.getElementById('navGuideSearchZone');

    /** Whether the drawer is in search mode — the class is the state; this only spares a re-read. */
    let searching = false;
    /**
     * Put the drawer into search mode while a query is active, and take it out again. Driven by the QUERY
     * (the attribute `render()` publishes), not focus: a box tapped and left empty keeps the drawer's map.
     * Off while the Reference section is folded, because the fold hides the box.
     * Two scroll rules, one per direction. Going IN, the drawer scrolls to its top, so the box is just under
     * the header. Coming OUT with the box still focused (a cleared query), the box is held where it is: the
     * pills and Latest come back ABOVE it and would push it ~500px down, under the keyboard still in use.
     */
    function syncSearchMode() {
        const on = results.dataset.gsActive === '1' && !zone?.hidden;
        if (!panel || on === searching) return;
        const body = panel.querySelector('.nav-panel-body');
        const holdBox = !on && document.activeElement === input;
        const before = holdBox ? /** @type {HTMLInputElement} */ (input).getBoundingClientRect().top : 0;
        panel.classList.toggle('nav-panel--searching', on);
        searching = on;
        if (!body) return;
        if (on) body.scrollTop = 0;
        else if (holdBox) body.scrollTop += /** @type {HTMLInputElement} */ (input).getBoundingClientRect().top - before;
    }

    /** Guide metadata by basename — result rows join the index to the drawer's own entries. */
    const byPage = new Map(guides.map(g => [g.url.replace(/^\.\//, ''), g]));

    /** @param {import('./guide-search.js').GuideSearchResult} r @returns {HTMLLIElement|null} */
    function buildRow(r) {
        const g = byPage.get(r.page);
        if (!g) return null;                        // an index page the drawer doesn't list — skip (unreachable: guide-index-parity contract 2)
        const li = document.createElement('li');
        const a  = document.createElement('a');
        a.className = 'nav-panel-link nav-panel-link--guide nav-gs-result';
        a.href = `${g.url}#${r.id}`;
        a.dataset.openId = g.openId;

        const icon = document.createElement('span');
        icon.setAttribute('aria-hidden', 'true');
        icon.textContent = g.icon;

        const text = document.createElement('span');
        text.className = 'nav-link-text';
        const title = document.createElement('span');
        title.className = 'nav-link-title';
        title.textContent = r.title;
        const meta = document.createElement('span');
        meta.className = 'nav-link-sub';
        meta.textContent = g.label;
        text.append(title, meta);
        for (const state of r.evidence) {
            const flag = document.createElement('span');
            flag.className = `nav-gs-flag nav-gs-flag--${state}`;
            const key = /** @type {keyof typeof EVIDENCE_LABELS} */ (state);
            const label = (r.claim || []).includes(state)
                ? (PAGE_CLAIM_EVIDENCE_LABELS[r.page]?.[key] ?? CLAIM_EVIDENCE_LABELS[key])
                : undefined;
            flag.textContent = (label ?? PAGE_EVIDENCE_LABELS[r.page]?.[key] ?? EVIDENCE_LABELS[key]) || state;
            text.append(flag);
        }

        a.append(icon, text);
        li.append(a);
        return li;
    }

    function render() {
        const q = input?.value ?? '';
        const active = tokeniseText(q).length > 0;
        // PUBLISHED for the drawer's Reference toggle, which asks this attribute rather than setting `hidden
        // = false` (which un-hid the static list over live results) or re-deriving "is a query active" — that
        // test is `tokeniseText`, one line above, and a second copy would disagree the first time somebody
        // typed a comma. One writer here, one reader there.
        results.dataset.gsActive = active ? '1' : '';
        // Every message this writes is an ordinary one: drop the error tone nav-guide-fold.js gives the
        // "Search is unavailable" line, should this element ever have carried it.
        delete status.dataset.state;
        if (!active) {
            results.hidden = true;
            results.textContent = '';
            // The static list FOLLOWS THE FOLD: clearing a query under a folded
            // Reference — the drawer reopening clears it — showed every guide beneath a heading that
            // still said folded. The fold hides the search zone, so its state is read from there.
            list.hidden = !!zone?.hidden;
            status.textContent = '';
            syncSearchMode();
            return;
        }
        // Every match is counted; the first RESULT_LIMIT are drawn (header: "The count is the whole count").
        const all = searchGuideIndex(GUIDE_INDEX, q, { limit: Infinity });
        const hits = all.slice(0, RESULT_LIMIT);
        results.textContent = '';
        for (const r of hits) {
            const row = buildRow(r);
            if (row) results.append(row);
        }
        results.hidden = hits.length === 0;
        list.hidden = true;
        // A live region, so the count reaches a screen reader without moving focus. Wording leads
        // with the number, never a glyph (status-glyph-parity).
        status.textContent = searchStatusText(hits.length, all.length);
        syncSearchMode();
    }

    input.addEventListener('input', render);
    // Escape with text in the box clears the box; only an EMPTY box lets Escape bubble on to the
    // drawer (which closes). Standard search-field behaviour, and it keeps one keypress from
    // both clearing the query and dismissing the drawer.
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && input.value) {
            e.stopPropagation();
            input.value = '';
            render();
        }
        // THE KEYBOARD'S SEARCH KEY PUTS THE KEYBOARD AWAY: results arrive as you type, so "done typing" is
        // the key's only useful meaning, and on an iPhone the keyboard covers the results. Not mid-IME
        // composition, where Enter commits the characters.
        if (e.key === 'Enter' && !e.isComposing) {
            e.preventDefault();
            input.blur();
        }
    });

    // RESTORED WHEN THE DRAWER NEXT OPENS, not as it closes, or the pills and Latest reappear while the
    // drawer is still sliding away. A drawer re-built by `resetNavPanel` is a new element with no query, and
    // these observers go with the old one.
    if (panel && typeof MutationObserver === 'function') {
        let wasOpen = panel.classList.contains('open');
        new MutationObserver(() => {
            const open = panel.classList.contains('open');
            if (open && !wasOpen && input.value) { input.value = ''; render(); }
            wasOpen = open;
        }).observe(panel, { attributes: true, attributeFilter: ['class'] });
    }
    // Folding Reference hides the box (nav-guide-fold.js's toggle), so search mode follows it both ways.
    if (zone && typeof MutationObserver === 'function') {
        new MutationObserver(syncSearchMode).observe(zone, { attributes: true, attributeFilter: ['hidden'] });
    }

    render();   // the focus that loaded the module may follow typed characters
}
