// @ts-check
/**
 * nav-guide-search.js — the cross-guide search box in the nav drawer's Reference zone.
 *
 * LAZY-LOADED by nav-guide-fold.js when the search input first gains focus, because of the ~100KB generated index. It
 * only renders: matching is guide-search.js's, and navigation is nav-panel.js's delegated guide-link handler.
 *
 * A result row must stay an ordinary `<a class="nav-panel-link--guide" data-open-id href="…#anchor">`, so that the SAME
 * handler gives it the open counter, the `?from=` hint and the Android-Back history dance.
 *
 * Evidence chips: a provisional state the page declares is shown on the row, one chip per state, never merged into a
 * "worst" and never dropped (guide-search.js header, rule 1). A state declared only by ONE CLAIM inside the unit says
 * so — "one rule in conflict" — rather than marking the whole product (scripts/guide-index-lib.mjs → CLAIM_MARKERS).
 *
 * THE COUNT IS THE WHOLE COUNT: "8 of 23 matches" when the rows are capped, "3 matches" when not.
 *
 * SEARCH MODE: while a query is active the drawer's pills and Latest and Travel sections step aside, so the results sit
 * just under the box, not under the iPhone keyboard, which does not resize the page. The rules are beside
 * `syncSearchMode`; the hiding is `.nav-panel--searching` in shared-nav.css.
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

const RESULT_LIMIT = 8;

/**
 * The status line's words for a search.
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
 * Wire the search box. Called once per drawer BUILD: a rebuilt drawer has a fresh box.
 *
 * @param {{ guides: ReadonlyArray<{icon: string, label: string, url: string, openId: string}> }} cfg
 *   the drawer's NAV_GUIDES, handed over, so the results can only ever name a guide the drawer lists
 */
export function initGuideSearch({ guides }) {
    const input    = /** @type {HTMLInputElement|null} */ (document.getElementById('navGuideSearchInput'));
    const _results = document.getElementById('navGuideSearchResults');
    const _status  = document.getElementById('navGuideSearchStatus');
    const _list    = document.getElementById('navGuidesList');
    if (!input || !_results || !_status || !_list) return;
    // Re-bound after the guard so the closures below see non-null types.
    const results = _results, status = _status, list = _list;
    const panel = document.getElementById('navPanel');
    const zone  = document.getElementById('navGuideSearchZone');

    /** Whether the drawer is in search mode; the class is the state. */
    let searching = false;
    /**
     * Put the drawer into search mode while a query is active, and take it out again. Driven by the QUERY, not focus: a
     * box tapped and left empty keeps the drawer's map. Off while Reference is folded, because the fold hides the box.
     * Going IN, the drawer scrolls to its top. Coming OUT with the box still focused, the box is held where it is: the
     * pills and Latest come back ABOVE it and would push it under the keyboard still in use.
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
        if (!g) return null;                        // a page the drawer doesn't list (guide-index-parity contract 2)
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
        // PUBLISHED for the Reference toggle (nav-guide-fold.js), which must not re-derive "is a query active": a
        // second copy of the `tokeniseText` test would disagree the first time somebody typed a comma.
        results.dataset.gsActive = active ? '1' : '';
        // Drop the error tone nav-guide-fold.js gives the "Search is unavailable" line.
        delete status.dataset.state;
        if (!active) {
            results.hidden = true;
            results.textContent = '';
            // The static list FOLLOWS THE FOLD, or a query cleared under a folded Reference would show every guide. The
            // fold hides the search zone, so its state is read from there.
            list.hidden = !!zone?.hidden;
            status.textContent = '';
            syncSearchMode();
            return;
        }
        const all = searchGuideIndex(GUIDE_INDEX, q, { limit: Infinity });
        const hits = all.slice(0, RESULT_LIMIT);
        results.textContent = '';
        for (const r of hits) {
            const row = buildRow(r);
            if (row) results.append(row);
        }
        results.hidden = hits.length === 0;
        list.hidden = true;
        // A live region. The wording leads with the number, never a glyph (status-glyph-parity).
        status.textContent = searchStatusText(hits.length, all.length);
        syncSearchMode();
    }

    input.addEventListener('input', render);
    // Escape with text in the box clears it; only an EMPTY box lets Escape bubble on to close the drawer.
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && input.value) {
            e.stopPropagation();
            input.value = '';
            render();
        }
        // THE KEYBOARD'S SEARCH KEY PUTS THE KEYBOARD AWAY: results arrive as you type, and on an iPhone it covers
        // them. Not mid-IME composition, where Enter commits the characters.
        if (e.key === 'Enter' && !e.isComposing) {
            e.preventDefault();
            input.blur();
        }
    });

    // RESTORED WHEN THE DRAWER NEXT OPENS, not as it closes, or the pills and Latest reappear while it slides away.
    if (panel && typeof MutationObserver === 'function') {
        let wasOpen = panel.classList.contains('open');
        new MutationObserver(() => {
            const open = panel.classList.contains('open');
            if (open && !wasOpen && input.value) { input.value = ''; render(); }
            wasOpen = open;
        }).observe(panel, { attributes: true, attributeFilter: ['class'] });
    }
    // Folding Reference hides the box, so search mode follows it both ways.
    if (zone && typeof MutationObserver === 'function') {
        new MutationObserver(syncSearchMode).observe(zone, { attributes: true, attributeFilter: ['hidden'] });
    }

    render();   // the focus that loaded the module may follow typed characters
}
