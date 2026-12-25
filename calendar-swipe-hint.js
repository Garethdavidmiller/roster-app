// @ts-check
/**
 * calendar-swipe-hint.js — the Calendar's one-time "swipe for the next month" hint, touch only: when it appears,
 * and retiring it for good (`dismissSwipeHint`: on the first month navigation, or after 6s on screen, or it would
 * return on every reload for somebody who never navigates).
 *
 * Does NOT own: the month moving (`changeMonth`, which calls `dismissSwipeHint`), or the fade's length (index.css,
 * `.swipe-hint`).
 */

import { lsGet, lsSet } from './ls.js';

const HINT_SEEN = 'myb_swipe_hint_seen';
/** How long it is on screen, uncovered, before it counts as seen. */
const SEEN_AFTER_MS = 6000;

/** What puts the month out of sight, by the body's class: Team View, any pop-up or the menu, a Calendar locked again. */
const COVERS = ['team-view-active', 'lb-open', 'calendar-locked'];
const covered = () => document.hidden || COVERS.some(c => document.body.classList.contains(c));

/** Ends the watch for a cover, once the hint is retired. */
let _stopWatching = () => {};

/** @param {{ accessReady: Promise<unknown>, isFirstRun: () => boolean }} deps */
export function initSwipeHint({ accessReady, isFirstRun }) {
    if (lsGet(HINT_SEEN)) return;
    if (!window.matchMedia('(pointer: coarse)').matches) return;
    const hint = document.getElementById('swipeHint');
    if (!hint) return;
    // Only time it could be SEEN counts: a one-time notice opens over the month a moment after the hint does, so the 6s
    // starts again each time a cover goes. Not before access, nor over the first-run prompt (it waits for a name).
    const start = () => {
        /** @type {ReturnType<typeof setTimeout>|undefined} */ let timer;
        const look = () => {
            if (covered()) { clearTimeout(timer); timer = undefined; return; }
            hint.style.display = '';
            timer ??= setTimeout(dismissSwipeHint, SEEN_AFTER_MS);
        };
        const watch = new MutationObserver(look);
        watch.observe(document.body, { attributes: true, attributeFilter: ['class'] });
        document.addEventListener('visibilitychange', look);
        _stopWatching = () => { clearTimeout(timer); watch.disconnect(); document.removeEventListener('visibilitychange', look); };
        look();
    };
    accessReady.then(() => {
        if (!isFirstRun()) start(); else document.getElementById('teamMemberSelect')?.addEventListener('change', start, { once: true });
    });
}

export function dismissSwipeHint() {
    const hint = document.getElementById('swipeHint');
    if (!hint || hint.style.display === 'none') return;
    _stopWatching();
    lsSet(HINT_SEEN, '1');
    hint.classList.add('fade-out');
    // The fade's length is the stylesheet's, read back rather than restated.
    const fadeMs = (parseFloat(getComputedStyle(hint).transitionDuration) || 0) * 1000;
    setTimeout(() => { hint.style.display = 'none'; hint.classList.remove('fade-out'); }, fadeMs + 50);
}
