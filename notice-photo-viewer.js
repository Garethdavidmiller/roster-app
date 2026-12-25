// @ts-check
/**
 * notice-photo-viewer.js — a notice's photo, WHOLE (owner decision). The card shows only a band of it (`.notice-photo`,
 * shared-overlays.css); a tap opens `#photoViewerLb` over the notice, and closing it goes back to that notice.
 *
 * ONE VIEWER, FILLED AT THE TAP. The photo, its alt text and its credit are COPIED from the notice the tap was in, so a
 * notice needs no wiring and the credit is always that notice's. The file is the one the card already shows
 * (images/notices/CREDITS.md: uncropped), so nothing is downloaded twice.
 *
 * A LIGHTBOX OVER A LIGHTBOX, ON PURPOSE: only the TOPMOST answers Escape, Tab and Back (overlay.js), so each closes
 * the photo and leaves the notice up. It is not a notice, so it opens with `open()`, which `openNoticeIfClear` would
 * refuse here, and closing it sets nothing.
 *
 * A TAP ON THE PHOTO CLOSES IT TOO: on a phone it fills most of the screen, and the ✕ is in the corner a thumb reaches
 * last. The credit's links stay links.
 */

import { createLightbox } from './overlay.js';

let _wired = false;

/**
 * Wire every notice photo on this page to the one viewer. Safe with no viewer, and safe twice.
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

    // Delegated, so a notice added later needs nothing here.
    document.addEventListener('click', (e) => {
        const btn = /** @type {Element} */ (e.target)?.closest?.('.notice-photo-open');
        if (!btn) return;
        const figure = btn.closest('.notice-photo');
        const shown = /** @type {HTMLImageElement|null} */ (btn.querySelector('img'));
        if (!shown) return;
        img.src = shown.currentSrc || shown.src;
        img.alt = shown.alt;
        // Its shape, so the paper is as wide as the photo on a wide, short screen: a photo held by its height stood
        // between two white bars, its credit far off to the left (shared-overlays.css).
        const ratio = shown.naturalWidth / shown.naturalHeight;
        if (ratio > 0) content.style.setProperty('--photo-ratio', ratio.toFixed(4));
        overlay.setAttribute('aria-label', `Photo: ${shown.alt}`);
        const credit = figure?.querySelector('.notice-photo-credit');
        caption.replaceChildren(...(credit ? Array.from(credit.childNodes, n => n.cloneNode(true)) : []));
        lb.open();
    });
}
