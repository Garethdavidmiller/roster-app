// @ts-check
/**
 * calendar-swipe-hint.js — the Calendar's one-time "swipe for the next month" hint on a touch screen (left
 * calendar-app.js on 1 Dec 2026).
 *
 * Owns: whether the hint is offered (touch only, never seen before on this device), when it appears (once the
 *   Calendar is open, and after the first name is picked on a first run), and retiring it for good
 *   (`dismissSwipeHint`: on the first month navigation, or after 6s on screen).
 * Does NOT own: the month moving (calendar-app.js → `changeMonth`, which calls `dismissSwipeHint`), whether the
 *   Calendar is open (`accessReady`, handed in) or a first run (`isFirstRun`, handed in), or the fade's length
 *   (index.css, `.swipe-hint`, read back from the stylesheet).
 * Edit here for: the hint's rules. `myb_swipe_hint_seen` is pre-set by the Calendar's browser specs.
 */

import { lsGet, lsSet } from './ls.js';

// Show a one-time swipe hint on the calendar for first-time visitors.
// Only shown on touch devices — desktop users navigate with Prev/Next buttons.
// Dismissed permanently on the first month navigation (swipe or button), or
// auto-dismissed after 6s — without the timer, a user who saw the hint but
// didn't navigate would be shown it again on every reload.
/**
 * @param {{ accessReady: Promise<unknown>, isFirstRun: () => boolean }} deps
 */
export function initSwipeHint({ accessReady, isFirstRun }) {
    if (lsGet('myb_swipe_hint_seen')) return;
    if (!window.matchMedia('(pointer: coarse)').matches) return;
    const hint = document.getElementById('swipeHint');
    if (!hint) return;
    // Not until the Calendar is OPEN: locked, the hint is hidden with the workspace, and its 6s timer
    // would still mark it seen. Nor over the first-run prompt, which has no month to swipe: it waits
    // for the name to be picked.
    // Nor while Team View is open (index.css hides the hint there): shown then, the 6s timer marked it seen unseen. It
    // waits for the month view instead.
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
    // Hidden once the fade has run. Its length is the stylesheet's (.swipe-hint, index.css), read back
    // rather than restated: a copy of the number here had already drifted from it.
    const fadeMs = (parseFloat(getComputedStyle(hint).transitionDuration) || 0) * 1000;
    setTimeout(() => { hint.style.display = 'none'; hint.classList.remove('fade-out'); }, fadeMs + 50);
}
