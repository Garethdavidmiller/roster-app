// @ts-check
/**
 * overlay-panel-scroll.js — A panel that scrolls: its "more below" fade (`watchScrollFade`) and its ✕ kept in reach
 * (`pinCloseButton`). Every createLightbox panel wears both, and so do the drawer's body and App Notices' list
 * (nav-drawer-lightboxes.js), which hand-roll their lifecycle.
 *
 * overlay.js re-exports both. Best-effort decoration: no module state, no imports, and nothing happens with no layout
 * API. shared-overlays.css holds the classes they toggle (`.has-more`, `.is-scrolled`, `.lb-close--pinned`).
 */

/**
 * Mark a panel with more below its fold, for shared.css's fade. Toggled, not always-on: fading the last line of a panel
 * that FITS would say there is more. Re-measured on scroll and on resize (a rotation can make a panel fit).
 * @param {HTMLElement|null} panel the scrolling element
 * @returns {() => void} stops watching
 */
export function watchScrollFade(panel) {
    if (!panel) return () => {};
    let foot = 0;   // the panel's bottom padding: blank, so a panel with only that below its fold has no more to say
    const sync = () => {
        const more = panel.scrollHeight - panel.clientHeight - panel.scrollTop > Math.max(2, foot);
        panel.classList.toggle('has-more', more);
        // A pinned ✕ then takes its disc, so words passing beneath do not show through the glyph (shared.css).
        panel.classList.toggle('is-scrolled', panel.scrollTop > 0);
    };
    /** Tell the fade how deep the panel's foot is. Measured: each panel has its own padding, and a phone's sheet another. */
    const measure = () => {
        if (typeof getComputedStyle === 'function') {
            foot = parseFloat(getComputedStyle(panel).paddingBottom) || 0;
            panel.style?.setProperty?.('--panel-foot', `${foot}px`);
        }
        sync();
    };
    // The `resize` listener is on `window`, so it outlives the panel unless removed, and for a dialog built on the fly
    // it kept a detached node alive. One AbortController per open retires every listener together.
    const ac = new AbortController();
    requestAnimationFrame(() => requestAnimationFrame(measure));
    panel.addEventListener('scroll', sync, { passive: true, signal: ac.signal });
    window.addEventListener('resize', measure, { passive: true, signal: ac.signal });
    // THE PANEL CAN CHANGE SIZE WITH NOTHING SCROLLED OR RESIZED: the picker sheet's search filters its own list. The
    // content observer is the one that matters: a MutationObserver runs as a microtask and `sync` forces the layout it
    // reads, while ResizeObserver rides the rendering loop, which headless WebKit throttles. The box observer stays for
    // a size change with no DOM change (a late font), and `hidden` is watched for a fold (the drawer's Reference).
    if (typeof ResizeObserver === 'function') {
        const ro = new ResizeObserver(sync);
        ro.observe(panel);
        ac.signal.addEventListener('abort', () => ro.disconnect());
    }
    if (typeof MutationObserver === 'function') {
        const mo = new MutationObserver(sync);
        mo.observe(panel, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
        ac.signal.addEventListener('abort', () => mo.disconnect());
    }
    return () => ac.abort();
}

/**
 * Keep a panel's ✕ in reach while the panel scrolls.
 *
 * The shared `.lb-close` is placed ABSOLUTELY inside the panel, so it scrolls away with the words and a long About or
 * notice leaves no close control on screen, and iOS has no system Back. shared-overlays.css's `.lb-close--pinned` makes
 * it sticky. This measures where the shared rule put it, so the pinned ✕ sits on the same spot at rest and the content
 * does not move. Measured on every open, not restated per panel in CSS, where a copy of each padding would drift.
 *
 * Left alone: a ✕ that is not a direct child of the panel (the Tips' and the picker's sit in a sticky top of their
 * own), one a page has placed differently (`position: static` in a full-bleed header), a panel that does not scroll,
 * and a flex ROW or grid panel, where an in-flow ✕ would take a column.
 * @param {Element|null|undefined} panel the scrolling `.lb-content`
 */
export function pinCloseButton(panel) {
    const btn = /** @type {HTMLElement|null} */ (panel?.querySelector?.(':scope > .lb-close') ?? null);
    if (!panel || !btn || typeof getComputedStyle !== 'function') return;
    btn.classList.remove('lb-close--pinned');   // measure where the SHARED rule places it
    const b = getComputedStyle(btn), p = getComputedStyle(panel);
    const flex = /flex/.test(p.display);
    if (b.position !== 'absolute' || !/auto|scroll/.test(p.overflowY)
        || (flex && !p.flexDirection.startsWith('column')) || /grid/.test(p.display)) return;
    const px = (/** @type {string} */ v) => parseFloat(v) || 0;
    const y = px(b.top) - px(p.paddingTop);
    const x = px(b.right) - px(p.paddingRight);
    const gap = flex ? px(p.rowGap) : 0;
    btn.style.setProperty('--lb-pin-y', `${y}px`);
    btn.style.setProperty('--lb-pin-x', `${x}px`);
    btn.style.setProperty('--lb-pin-after', `${-(y + btn.offsetHeight + gap)}px`);
    btn.classList.add('lb-close--pinned');
}
