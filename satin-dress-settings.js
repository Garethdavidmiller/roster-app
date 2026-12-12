// @ts-check
/**
 * satin-dress-settings.js — Satin's DRESS for Settings: what the new design does to this page's own markup once it is drawn
 * (moves and annotations, never a replaced control: satin-dress-cards.js says why). Started by satin-dress-cards.js
 * (`startSatinPage('settings')`); its rules are settings-satin.css (design/satin/settings/screen.css), over the card recipe.
 *
 * TRANSITIONAL: when Settings moves to Satin only (docs/SATIN_ONLY_PLAN.md, Part 2), what this file does becomes the
 * page's own markup, and the file is deleted with its line in satin-dress-cards.js.
 */
import { watch, chipsIntoHints, dressShared, dressPageHead } from './satin-common.js';

/** The body classes that switch this page's Satin rules on: the card pages' shared recipe's, then its own. */
export const BODY = ['satinadmin', 'satinsettings', 'satinmast', 'satinnav'];

/** Whether Satin's paper heads this page's printouts (satin-common.js → startPrintMast). */
export const PRINT_MAST = true;

/** The page's head (satin-common.js → dressPageHead): its tile, its kind, its name and its quiet line. */
const HEAD = /** @type {[string, string, string, string]} */ (['⚙️', 'settings', 'Settings', 'Your password, work email and notifications on this device.']);

/** SETTINGS: each folded section's datum on its hint; the page one sheet; Your data under Your account. */
export function start() {
    document.querySelector('main.app')?.classList.add('sp-sheet');
    watch(() => { dressPageHead(HEAD); chipsIntoHints(); dressShared(); yourDataUnderAccount(); });
}

/**
 * YOUR DATA STANDS UNDER YOUR ACCOUNT (owner, 10 Dec 2026, option A). On a computer Settings is two equal columns
 * (design/satin/settings/screen.css); with Your data in the right-hand one, under This device, a set-up account — its
 * sections folded — had 163px on the left and 344px on the right. Under Your account the two stand 263 / 186. On a
 * phone the order becomes Your account, Your data, This device: the member's own things, then this phone's. Today's
 * design keeps its order, so the move is the dress's, not the page's. Moved only when not already there, so a focused
 * control is never moved under the reader.
 */
function yourDataUnderAccount() {
    const main = document.querySelector('.col-main');
    const label = document.getElementById('payDataLabel'), card = document.getElementById('payDataCard');
    if (!main || !label || !card) return;
    if (label.parentElement === main && label.nextElementSibling === card && main.lastElementChild === card) return;
    main.append(label, card);
}
