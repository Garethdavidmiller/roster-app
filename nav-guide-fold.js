// @ts-check
/**
 * nav-guide-fold.js — The drawer's Reference section: its fold (`#navGuidesToggle`) and the cross-guide search box,
 * whose module loads on the box's FIRST FOCUS only — `import('./nav-guide-search.js')`, never a static import, so the
 * ~100KB index is in no page's boot (guide-index-parity.test.mjs, contract 7).
 *
 * `aria-expanded` is the fold's ONLY state: the arrow and the count chip are CSS-keyed to it, and a second `.open`
 * class once left the arrow stuck (see nav-panel.js's header). Which list shows while expanded is nav-guide-search.js's
 * answer, read off `#navGuideSearchResults`, never recomputed here.
 *
 * A result row is an ordinary guide link, so nav-panel.js's delegated click counts it and handles `?from=` and Back.
 */

import { NAV_GUIDES } from './nav-destinations.js';

/** Wire the Reference fold and the search box's lazy load, over the DOM nav-panel-markup.js drew. */
export function wireGuideFold() {
    const guidesToggle = document.getElementById('navGuidesToggle');
    const guidesList   = document.getElementById('navGuidesList');
    guidesToggle?.addEventListener('click', () => {
        const isOpen = guidesToggle.getAttribute('aria-expanded') === 'true';
        guidesToggle.setAttribute('aria-expanded', isOpen ? 'false' : 'true');
        // EXPANDING RESTORES THE SECTION, NOT NECESSARILY THE STATIC LIST: a search shows results in its place. Absent
        // = the module never loaded = not filtering.
        const filtering = document.getElementById('navGuideSearchResults')?.dataset.gsActive === '1';
        if (guidesList) guidesList.hidden = isOpen || filtering;
        const searchZone = document.getElementById('navGuideSearchZone');
        if (searchZone) searchZone.hidden = isOpen;
    });

    // If the import fails, the box says so rather than sitting silently dead.
    const gsInput = /** @type {HTMLInputElement|null} */ (document.getElementById('navGuideSearchInput'));
    let _gsRequested = false;
    gsInput?.addEventListener('focus', () => {
        if (_gsRequested) return;
        _gsRequested = true;
        import('./nav-guide-search.js')
            .then(m => m.initGuideSearch({ guides: NAV_GUIDES }))
            .catch(() => {
                _gsRequested = false;   // no signal: the next visit to the box asks again
                const st = document.getElementById('navGuideSearchStatus');
                if (st) { st.textContent = 'Search is unavailable — the guides below still open.'; st.dataset.state = 'error'; }
            });
    });
}
