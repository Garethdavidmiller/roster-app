// @ts-check
/**
 * nav-rail.js — the drawer standing as a RAIL: always shown down the left of the page instead of sliding over it, in
 * the new design on a wide screen (satin-common.js `railWhenWide`, from RAIL_MIN_WIDTH; design/satin/shared/desk.css draws it).
 *
 * Owns: whether the drawer is a rail, and the ROLE that follows from it. What it looks like is the stylesheet's.
 *
 * AS A RAIL IT IS THE PAGE'S NAVIGATION, never hidden from a screen reader: a drawer that LOOKS open while `aria-hidden`
 * says closed hides every link on screen from one (axe's `aria-hidden-focus`), so the rail drops `aria-hidden`, and
 * nav-panel.js's close path leaves it off while this says rail. Nor is it a modal dialog: nothing traps the keyboard in
 * it, and Escape has nothing to close. The open/close machinery is untouched — it runs only from the burger, which the
 * rail hides, so the drawer is never "open" and pushes no history entry. A drawer OPEN when the screen widens closes
 * first, by its own ✕, so its entry and scroll lock are given back.
 *
 * AND ITS "MORE BELOW" FADE IS WATCHED HERE. The drawer's body starts `watchScrollFade` when it opens (nav-panel.js), and a
 * rail never opens: on a 1366×768 laptop the guides and their search sat under the fold with nothing saying the rail
 * scrolls (the Satin review, 13 Dec 2026). The rail watches its own body while it stands, and lets go when it is a drawer.
 */
import { watchScrollFade } from './overlay-panel-scroll.js';

/** Stops watching the rail's body for its fade; replaced each time the rail stands (a rebuilt drawer is a new body). */
let stopFade = () => {};

/** Is the drawer standing as a rail? */
let rail = false;

/** @returns {boolean} whether the drawer stands as a rail now (nav-panel.js asks on every close and rebuild) */
export function isNavRail() { return rail; }

/**
 * Stand the drawer as a rail, or return it to a drawer. Safe before the drawer exists: the next one built asks.
 * @param {boolean} on
 * @param {Document} [doc]
 */
export function setNavRail(on, doc = document) {
    rail = !!on;
    const panel = doc.getElementById('navPanel');
    if (!panel) return;
    const open = panel.classList.contains('open');
    if (rail && open) doc.getElementById('navPanelClose')?.click();
    stopFade(); stopFade = () => {};
    if (rail) {
        panel.removeAttribute('aria-hidden');
        panel.removeAttribute('aria-modal');
        panel.setAttribute('role', 'navigation');
        stopFade = watchScrollFade(/** @type {HTMLElement|null} */ (panel.querySelector?.('.nav-panel-body') ?? null));
    } else {
        panel.querySelector?.('.nav-panel-body')?.classList.remove('has-more', 'is-scrolled');
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-modal', 'true');
        if (!open) panel.setAttribute('aria-hidden', 'true');
    }
}
