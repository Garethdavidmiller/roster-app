// @ts-check
/**
 * satin-dress-operations.js — Satin's DRESS for Operations: what the new design does to this page's own markup once it is drawn
 * (moves and annotations, never a replaced control: satin-dress-cards.js says why). Started by satin-dress-cards.js
 * (`startSatinPage('ops')`); its rules are operations-satin.css (design/satin/operations/screen.css), over the card recipe.
 *
 * TRANSITIONAL: when Operations moves to Satin only (docs/SATIN_ONLY_PLAN.md, Part 2), what this file does becomes the
 * page's own markup, and the file is deleted with its line in satin-dress-cards.js.
 */
import { watch, chipsIntoHints, dressShared, dressPageHead } from './satin-common.js';

/** The body classes that switch this page's Satin rules on: the card pages' shared recipe's, then its own. */
export const BODY = ['satinadmin', 'satinops', 'satinmast', 'satinnav'];

/** Whether Satin's paper heads this page's printouts (satin-common.js → startPrintMast). */
export const PRINT_MAST = true;

/** The page's head (satin-common.js → dressPageHead): its tile, its kind, its name and its quiet line. */
// Operations: "The admin's tools." and no more (owner, 10 Dec 2026, "Only do A and B"): its line listed the sections —
// the Daily Huddle and circulars, the weekly roster upload, staff sign-in accounts — that the page names, in group
// labels, straight under it.
const HEAD = /** @type {[string, string, string, string]} */ (['🔧', 'ops', 'Operations', 'The admin’s tools.']);

/**
 * OPERATIONS (owner, 9 Dec 2026: "start satin design work in operations… highly designed. Cohesive. Consistent and
 * polished"): a card page, Admin's recipe (SATIN_DESIGN_LANGUAGE.md §6.2; operations-satin.css for what only it has).
 * Here: the page's head, and each folded section's datum on its hint, as Pay and Settings.
 */
export function start() {
    watch(() => { dressPageHead(HEAD); chipsIntoHints(); dressShared(); });
}
