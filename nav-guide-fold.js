// @ts-check
/**
 * nav-guide-fold.js — Two parts of the drawer: Reference's fold (`#navGuidesToggle`) and the search box at the top, whose
 * module loads on the box's FIRST FOCUS only — `import('./nav-search.js')`, never a static import, so the ~100KB guide
 * index is in no page's boot (guide-index-parity.test.mjs, contract 7).
 *
 * `aria-expanded` is the fold's ONLY state: the arrow and the count chip are CSS-keyed to it, and a second `.open`
 * class once left the arrow stuck (see nav-panel.js's header).
 */

import { NAV_GUIDES } from './nav-destinations.js';

/** Wire the Reference fold, over the DOM nav-panel-markup.js drew. */
export function wireGuideFold() {
    const guidesToggle = document.getElementById('navGuidesToggle');
    const guidesList   = document.getElementById('navGuidesList');
    guidesToggle?.addEventListener('click', () => {
        const isOpen = guidesToggle.getAttribute('aria-expanded') === 'true';
        guidesToggle.setAttribute('aria-expanded', isOpen ? 'false' : 'true');
        if (guidesList) guidesList.hidden = isOpen;
    });
}

/**
 * Load the search on the box's first focus. If it does not arrive, the box says so rather than sitting silently dead.
 * @param {{ gates: import('./nav-destinations.js').NavGates, currentPage: string, openHere: (card: string) => void }} cfg
 */
export function wireSearchBox(cfg) {
    let asked = false;
    document.getElementById('navGuideSearchInput')?.addEventListener('focus', () => {
        if (asked) return;
        asked = true;
        import('./nav-search.js')
            .then(m => m.initNavSearch({ guides: NAV_GUIDES, ...cfg }))
            .catch(() => {
                asked = false;   // no signal: the next visit to the box asks again
                const st = document.getElementById('navGuideSearchStatus');
                if (st) { st.textContent = 'Search is unavailable just now. The menu below still works.'; st.dataset.state = 'error'; }
            });
    });
}
