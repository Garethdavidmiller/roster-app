// @ts-check
/**
 * nav-rail.js — the drawer standing as a RAIL: always shown down the left of the page instead of sliding over it, on
 * a wide screen (page-shell.js `railWhenWide`, from RAIL_MIN_WIDTH; the end of shared-cards.css draws it).
 *
 * Owns: whether the drawer is a rail, and the ROLE that follows. What it looks like is the stylesheet's.
 *
 * AS A RAIL IT IS THE PAGE'S NAVIGATION, never hidden from a screen reader: `aria-hidden` on a drawer that is on screen
 * hides every link in it, so the rail drops it, and nav-panel.js's close path leaves it off while this says rail. Nor
 * is it a modal dialog: nothing traps the keyboard, and Escape has nothing to close. It is never "open" and pushes no
 * history entry (the burger, hidden by the rail, is all that opens it). A drawer OPEN when the screen widens closes
 * first, by its own ✕, so its entry and scroll lock are given back.
 *
 * ITS "MORE BELOW" FADE IS WATCHED HERE: the drawer starts `watchScrollFade` when it opens, and a rail never opens, so
 * nothing would say that the rail scrolls.
 */
import { watchScrollFade } from './overlay-panel-scroll.js';

/** Stops watching the rail's body for its fade; replaced each time the rail stands. */
let stopFade = () => {};

let rail = false;

/** @returns {boolean} whether the drawer stands as a rail now */
export function isNavRail() { return rail; }

/**
 * Is the menu what the reader is looking at: open, or a RAIL with nothing over it? A rail never "opens". Asked by a
 * tap's late answer (a document, the bell) before it says anything over the page.
 * @param {() => boolean} isPanelOpen
 * @returns {boolean}
 */
export const menuStands = (isPanelOpen) => isPanelOpen() || (rail && !document.querySelector('.lb-overlay.open'));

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
