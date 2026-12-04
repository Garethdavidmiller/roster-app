// @ts-check
/**
 * notice-photo-viewer.js — a notice's photo, WHOLE (owner, 4 Dec 2026). The card shows the band of a photo its
 * screen's height affords (`.notice-photo`, shared-overlays.css); a tap on it opens `#photoViewerLb` with all of it,
 * over the notice it came from, and closing it goes back to that notice.
 *
 * ONE VIEWER, FILLED AT THE TAP. Every `.notice-photo-open` button on the page shares it: the photo's file, its words
 * for a screen reader (the <img>'s alt) and its credit are COPIED from the notice the tap was in, so a notice needs no
 * wiring of its own and the credit shown is always that notice's. The file is the same one the card already shows
 * (images/notices/CREDITS.md: uncropped), so the viewer never downloads a second copy.
 *
 * A LIGHTBOX OVER A LIGHTBOX, ON PURPOSE. `createLightbox` keeps one history entry per open overlay and lets only
 * the TOPMOST answer Escape and Tab (overlay.js), so Back, Escape, the ✕ and a tap close the photo and leave the
 * notice up. It is not a notice, so it opens with `open()` — `openNoticeIfClear` would refuse it, the screen being
 * the notice's — and closing it sets nothing.
 *
 * A TAP ON THE PHOTO CLOSES IT TOO, as a tap on the dimmed ground does: on a phone the photo fills most of the screen,
 * and the ✕ is in the corner a thumb reaches last. The credit's links stay links.
 */

import { createLightbox } from './overlay.js';

/** Is this lightbox wired already? `initNoticePhotoViewer` runs once per page; a second call adds nothing. */
let _wired = false;

/**
 * Wire every notice photo on this page to the one viewer. Safe to call with no viewer in the page (nothing happens).
 * @returns {void}
 */
export function initNoticePhotoViewer() {
    if (_wired) return;
    const overlay = document.getElementById('photoViewerLb');
    const content = document.getElementById('photoViewerContent');
    const closeBtn = document.getElementById('photoViewerClose');
    const img = /** @type {HTMLImageElement|null} */ (document.getElementById('photoViewerImg'));
    const caption = document.getElementById('photoViewerCaption');
    if (!overlay || !content || !closeBtn || !img || !caption) return;
    _wired = true;

    const lb = createLightbox({ overlay, content, closeBtn });
    img.addEventListener('click', () => lb.close());

    // Delegated, so a notice added later needs nothing here. The tap's own photo and credit, copied as they are.
    document.addEventListener('click', (e) => {
        const btn = /** @type {Element} */ (e.target)?.closest?.('.notice-photo-open');
        if (!btn) return;
        const figure = btn.closest('.notice-photo');
        const shown = /** @type {HTMLImageElement|null} */ (btn.querySelector('img'));
        if (!shown) return;
        img.src = shown.currentSrc || shown.src;
        img.alt = shown.alt;
        overlay.setAttribute('aria-label', `Photo: ${shown.alt}`);
        const credit = figure?.querySelector('.notice-photo-credit');
        caption.replaceChildren(...(credit ? Array.from(credit.childNodes, n => n.cloneNode(true)) : []));
        lb.open();
    });
}
