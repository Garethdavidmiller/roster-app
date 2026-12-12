// @ts-check
/**
 * satin-dress-newlink.js — Satin's DRESS for New CEA Link: what the new design does to this page's own markup once it is drawn
 * (moves and annotations, never a replaced control: satin-dress-cards.js says why). Started by satin-dress-cards.js
 * (`startSatinPage('newlink')`); its rules are newlink-satin.css (design/satin/newlink/screen.css), over the card recipe.
 *
 * TRANSITIONAL: when New CEA Link moves to Satin only (docs/SATIN_ONLY_PLAN.md, Part 2), what this file does becomes the
 * page's own markup, and the file is deleted with its line in satin-dress-cards.js.
 */
import { watch, dressShared, dressPageHead } from './satin-common.js';

/** The body classes that switch this page's Satin rules on: the card pages' shared recipe's, then its own. */
export const BODY = ['satinadmin', 'satinnewlink', 'satinmast', 'satinnav'];

/** Whether Satin's paper heads this page's printouts (satin-common.js → startPrintMast). */
export const PRINT_MAST = true;

/** The page's head (satin-common.js → dressPageHead): its tile, its kind, its name and its quiet line. */
const HEAD = /** @type {[string, string, string, string]} */ (['🔁', 'newlink', 'New CEA Link', 'The three shortlisted proposals for the new CEA link, to read and compare.']);

/**
 * NEW CEA LINK (owner, 8 Dec 2026: "Do your suggestions"): a card page, Admin's recipe (SATIN_DESIGN_LANGUAGE.md §6.2,
 * newlink-satin.css for what only it has). Here, only what the stylesheet cannot do: the way to the Links Selector leads
 * with THAT page's tile, as the Selector's own note leads with this page's — on every draw, since the weeks' panel is
 * drawn again whenever another proposal is chosen.
 */
export function start() {
    watch(() => {
        for (const icon of document.querySelectorAll('.nl-onward .nl-file-icon')) {
            icon.className = 'sp-ptile';
            /** @type {HTMLElement} */ (icon).dataset.page = 'selector';
        }
        dressPageHead(HEAD);
        dressShared();
    });
}
