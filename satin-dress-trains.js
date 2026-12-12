// @ts-check
/**
 * satin-dress-trains.js — Satin's DRESS for Trains: what the new design does to this page's own markup once it is drawn
 * (moves and annotations, never a replaced control: satin-dress-cards.js says why). Started by satin-dress-cards.js
 * (`startSatinPage('trains')`); its rules are trains-satin.css (design/satin/trains/screen.css), over the card recipe.
 *
 * TRANSITIONAL: when Trains moves to Satin only (docs/SATIN_ONLY_PLAN.md, Part 2), what this file does becomes the
 * page's own markup, and the file is deleted with its line in satin-dress-cards.js.
 */
import { watch, dressShared, dressPageHead } from './satin-common.js';

/** The body classes that switch this page's Satin rules on: the card pages' shared recipe's, then its own. */
export const BODY = ['satinadmin', 'satintrains', 'satinmast', 'satinnav'];

/** Whether Satin's paper heads this page's printouts (satin-common.js → startPrintMast). */
export const PRINT_MAST = true;

/** The page's head (satin-common.js → dressPageHead): its tile, its kind, its name and its quiet line. */
const HEAD = /** @type {[string, string, string, string]} */ (['🚆', 'trains', 'Trains', 'By station, by time, and where each train stops.']);

/**
 * TRAINS: a card page (trains-satin.css for what only it has). Only the shared dressing here — the countdown chip is
 * NOT moved into its hint, as Admin's datum is: trains-cards.js rewrites that hint's words on every redraw, which would
 * take a moved chip with them, so the stylesheet places it beside the hint instead.
 */
export function start() {
    watch(() => { dressPageHead(HEAD); dressShared(); });
}
