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
 * classes (which switch on the end of shared-cards.css), its head, any approved words, and the moves the design makes to that
 * page's own elements.
 *
 * THE RULE THAT KEEPS IT SAFE, as on the Calendar: every module MOVES and ANNOTATES the page's real controls, never
 * replaces one, so every id, handler and label is kept; what it adds is `aria-hidden`, but for the page's head (its
 * name, a heading, and its line, which are read as the page's own); it writes no data. Where the design changes WORDS,
 * only words the owner has approved are used.
 *
 * ONE MODULE PER PAGE (12 Dec 2026, so legacy can leave a page at a time — docs/SATIN_ONLY_PLAN.md): this file starts a
 * card page's dress and does what every card page shares; what each page does to its own markup is in its own module,
 * satin-dress-<page>.js, named after the page's own files (the Calendar's is the last). A page's
 * move to Satin only deletes its module and its line below, and nothing else here.
 */
import { dressSubMasthead, chipsBesideTitlesOnResize, railWhenWide, startPrintMast, watch, dressShared } from './satin-common.js';

/** Each card page's dress, by the name its app module starts it with (`startSatinPage('pay')`). EMPTY since Admin, the last
 *  card page dressed, moved to Satin only (docs/SATIN_ONLY_PLAN.md 2.9): every card page is in MOVED, below. The table and
 *  the path through it are the machinery Part 3 deletes; a reverted page's line comes back here. */
const PAGES = /** @type {Record<string, { BODY: string[], PRINT_MAST: boolean, start: () => void }>} */ ({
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
    selector: { PRINT_MAST: true },   // 2.2, 13 Dec 2026
    newlink: { PRINT_MAST: true },    // 2.3, 13 Dec 2026
    trains: { PRINT_MAST: true },     // 2.4, 13 Dec 2026
    ops: { PRINT_MAST: true },        // 2.5, 13 Dec 2026
    links: { PRINT_MAST: false },     // 2.6, 14 Dec 2026: its paper keeps its own masthead (link-designer-print-masthead.js)
    pay: { PRINT_MAST: true },        // 2.8, 15 Dec 2026
    admin: { PRINT_MAST: true },      // 2.9, 15 Dec 2026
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
