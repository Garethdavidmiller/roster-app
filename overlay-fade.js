// @ts-check
/**
 * overlay-fade.js — An overlay's fade OUT, the one copy: `dismissOverlay` (overlay.js) and the nav drawer's two
 * hand-rolled lightboxes (nav-drawer-lightboxes.js) both finish a close here. Each rule below was once fixed
 * twice, once per copy (lightbox review R1-4 and R1-10), until the drawer's copy came here (whole-app check,
 * Dec 2026).
 *
 * A leaf — no imports, no module state — so a test that mocks overlay.js still drives the real fade.
 */

/**
 * Take `.open` off `el` and, once its CSS fade has run, take `.visible` off and call `finished` — exactly once.
 * At once where no fade runs: under reduced motion (shared.css turns it off), and for an overlay closed before
 * its first frame added `.open` (NEVER FADED IN: waiting left an invisible layer swallowing every tap for
 * 500 ms). Otherwise on the overlay's OWN `transitionend` — it bubbles, and a child's (a pressed button easing
 * back) finished the fade early — or after 500 ms, as iOS sends none on a backgrounded tab.
 * @param {Element} el the `.lb-overlay`
 * @param {() => void} finished what the close does once the overlay has gone (unlock the scroll, move focus)
 * @returns {(() => void)|null} the idempotent finisher while the fade runs — a re-open during it calls this to
 *   complete the close first — or null when it finished at once
 */
export function fadeOutOverlay(el, finished) {
    const fadedIn = el.classList.contains('open');   // read before it goes
    el.classList.remove('open');
    let done = false;
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let timer;
    /** @param {Event} e */
    const onEnd = (e) => { if (e.target === el) finish(); };
    // Not `{ once: true }` on the listener: a child's event would spend it. `finish` removes it, on EITHER path —
    // left behind by the fallback, it fired on the NEXT opening.
    const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        el.removeEventListener('transitionend', onEnd);
        el.classList.remove('visible');
        finished();
    };
    if (!fadedIn || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { finish(); return null; }
    timer = setTimeout(finish, 500);
    el.addEventListener('transitionend', onEnd);
    return finish;
}
