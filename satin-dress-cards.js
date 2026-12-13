// @ts-check
/**
 * satin-dress-cards.js — THE NEW DESIGN (Satin) on Admin, Settings, the Links Selector, New CEA Link, Trains, Pay, Operations and
 * the Link Designer,
 * on every device that has not turned it off (satin-flag.js). Each page's coordinator imports it only then; a device
 * that has turned it off never loads it.
 * The Calendar is satin-dress-calendar.js; the menu, pop-ups and sign-in cards every page shares are satin-common.js.
 *
 * Owns: what every card page's dress shares — the sub-page masthead, chips beside titles, the rail on a wide screen and
 * Satin's paper masthead — and the table that hands each page to its own module. Each page's module owns its body
 * classes (which switch on shared-satin.css and the page's own satin part — settings-, links-selector-, newlink-,
 * trains-, paycalc-, operations- and link-designer-satin.css, all inert until then), its head, any approved words, and
 * the moves the design makes to that page's own elements.
 *
 * THE RULE THAT KEEPS IT SAFE, as on the Calendar: every module MOVES and ANNOTATES the page's real controls, never
 * replaces one, so every id, handler and label is kept; what it adds is `aria-hidden`, but for the page's head (its
 * name, a heading, and its line, which are read as the page's own); it writes no data. Where the design changes WORDS,
 * only words the owner has approved are used.
 *
 * ONE MODULE PER PAGE (12 Dec 2026, so legacy can leave a page at a time — docs/SATIN_ONLY_PLAN.md): this file starts a
 * card page's dress and does what every card page shares; what each page does to its own markup is in its own module,
 * satin-dress-<page>.js, named after the page's own files (paycalc, operations, link-designer, links-selector …). A page's
 * move to Satin only deletes its module and its line below, and nothing else here.
 */
import { dressSubMasthead, chipsBesideTitlesOnResize, railWhenWide, startPrintMast, watch, dressShared } from './satin-common.js';
import * as admin from './satin-dress-admin.js';
import * as selector from './satin-dress-links-selector.js';
import * as newlink from './satin-dress-newlink.js';
import * as trains from './satin-dress-trains.js';
import * as pay from './satin-dress-paycalc.js';
import * as ops from './satin-dress-operations.js';
import * as links from './satin-dress-link-designer.js';
// The Links Selector's page passes its own Tips here (links-selector-app.js), so Admin never loads them.
export { satinSelectorTipWords } from './satin-dress-links-selector.js';

/** Each card page's dress, by the name its app module starts it with (`startSatinPage('pay')`). */
const PAGES = /** @type {Record<string, { BODY: string[], PRINT_MAST: boolean, start: () => void }>} */ ({
    admin, selector, newlink, trains, pay, ops, links,
});

/**
 * THE PAGES THAT HAVE MOVED TO SATIN ONLY (docs/SATIN_ONLY_PLAN.md, Part 2). Their own markup now carries what their
 * module used to add (the body classes, the page's head, each section's datum on its hint) and their own stylesheet
 * their rules, so nothing of theirs is dressed. What every card page shares is still started here — the masthead's
 * words, the menu as a rail, the pills beside titles, Satin's paper, the shared dress on each pass — until the shared
 * layer itself moves (step 10). A page leaves PAGES and joins this table in the commit that deletes its module.
 */
const MOVED = /** @type {Record<string, { PRINT_MAST: boolean }>} */ ({
    settings: { PRINT_MAST: true },   // 2.1, 13 Dec 2026
});

/**
 * Switch a page to Satin. Safe to call more than once; only the first does anything.
 * @param {'admin'|'settings'|'selector'|'newlink'|'trains'|'pay'|'ops'|'links'} page
 */
export function startSatinPage(page) {
    if (document.body.dataset.satinPage) return;
    const dress = PAGES[page];
    document.body.classList.add(...(dress?.BODY ?? []));
    document.body.dataset.satinPage = page;
    dressSubMasthead();
    chipsBesideTitlesOnResize();
    railWhenWide();
    if ((dress ?? MOVED[page])?.PRINT_MAST) startPrintMast();   // the pages Satin's paper heads
    if (dress) dress.start();
    else if (MOVED[page]) watch(dressShared);
}
