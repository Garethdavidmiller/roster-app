// @ts-check
/**
 * satin-dress-link-designer.js — Satin's DRESS for the Link Designer: what the new design does to this page's own markup once it is drawn
 * (moves and annotations, never a replaced control: satin-dress-cards.js says why). Started by satin-dress-cards.js
 * (`startSatinPage('links')`); its rules are link-designer-satin.css (design/satin/link-designer/screen.css), over the card recipe.
 *
 * TRANSITIONAL: when the Link Designer moves to Satin only (docs/SATIN_ONLY_PLAN.md, Part 2), what this file does becomes the
 * page's own markup, and the file is deleted with its line in satin-dress-cards.js.
 */
import { watch, dressShared, dressPageHead } from './satin-common.js';

/** The body classes that switch this page's Satin rules on: the card pages' shared recipe's, then its own. */
export const BODY = ['satinadmin', 'satinlinks', 'satinmast', 'satinnav'];

/** Whether Satin's paper heads this page's printouts (satin-common.js → startPrintMast). */
export const PRINT_MAST = false;

/** The page's head (satin-common.js → dressPageHead): its tile, its kind, its name and its quiet line. */
// The Link Designer (owner, 9 Dec 2026: "apply the highly designed, highly polished satin design to the links
// designer"): its line is the first sentence of its own "How the Link Designer works", shortened to the clause.
const HEAD = /** @type {[string, string, string, string]} */ (['📐', 'links', 'Link Designer', 'Design a link: the rota everyone works through in turn, one line a week.']);

/**
 * THE LINK DESIGNER (owner, 9 Dec 2026: "It must be an obvious improvement on the legacy links designer"): a card page,
 * Admin's recipe (SATIN_DESIGN_LANGUAGE.md §6.2; link-designer-satin.css for what only it has). Here: the page's head.
 */
export function start() {
    watch(() => { dressPageHead(HEAD); dressShared(); });
}
