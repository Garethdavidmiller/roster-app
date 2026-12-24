// @ts-check
/**
 * calendar-swipe-hint.js — the Calendar's one-time "swipe for the next month" hint, touch only: when it appears,
 * and retiring it for good (`dismissSwipeHint`: on the first month navigation, or after 6s on screen, or it would
 * return on every reload for somebody who never navigates).
 *
 * Does NOT own: the month moving (`changeMonth`, which calls `dismissSwipeHint`), or the fade's length (index.css,
 * `.swipe-hint`). `myb_swipe_hint_seen` is pre-set by the Calendar's browser specs.
 */

import { lsGet, lsSet } from './ls.js';

/**
 * @param {{ accessReady: Promise<unknown>, isFirstRun: () => boolean }} deps
 */
export function initSwipeHint({ accessReady, isFirstRun }) {
    if (lsGet('myb_swipe_hint_seen')) return;
    if (!window.matchMedia('(pointer: coarse)').matches) return;
    const hint = document.getElementById('swipeHint');
    if (!hint) return;
    // Only where it can be SEEN, or its 6s timer marks it seen unseen: not while the Calendar is locked, not over
    // the first-run prompt (it waits for the name to be picked), and not while Team View is open (index.css hides
    // it there).
    const show = () => {
        if (document.body.classList.contains('team-view-active')) {
            const watch = new MutationObserver(() => {
                if (document.body.classList.contains('team-view-active')) return;
                watch.disconnect();
                show();
            });
            watch.observe(document.body, { attributes: true, attributeFilter: ['class'] });
            return;
        }
        hint.style.display = '';
        setTimeout(dismissSwipeHint, 6000);
    };
    accessReady.then(() => {
        if (!isFirstRun()) show(); else document.getElementById('teamMemberSelect')?.addEventListener('change', show, { once: true });
    });
}

export function dismissSwipeHint() {
    const hint = document.getElementById('swipeHint');
    if (!hint || hint.style.display === 'none') return;
    lsSet('myb_swipe_hint_seen', '1');
    hint.classList.add('fade-out');
    // The fade's length is the stylesheet's, read back rather than restated.
    const fadeMs = (parseFloat(getComputedStyle(hint).transitionDuration) || 0) * 1000;
    setTimeout(() => { hint.style.display = 'none'; hint.classList.remove('fade-out'); }, fadeMs + 50);
}
