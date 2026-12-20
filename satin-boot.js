// @ts-check
/**
 * satin-boot.js — starts THE NEW DESIGN (Satin) on a card page WITHOUT waiting for the page's own script. Loaded only on
 * a device wearing Satin: satin-early.js adds this module to the page when its own tag names the page
 * (`data-satin-wait="pay"`), so nobody else downloads a byte of it.
 *
 * TRANSITIONAL: it exists only because Satin is dressed over today's page. When Satin is each page's only design (owner
 * decision), the page draws itself in Satin and this goes.
 *
 * ── IT IMPORTS ITS DRESS, NEVER `import()`s IT ─────────────────────────────────
 *
 * An `import()` made at the top of the page is answered only after the page's own script has run (about a second on a
 * phone for Pay), so the design would arrive that much later. Imported statically, the dress is part of this module's
 * graph, which runs the moment it has arrived.
 *
 * ── WHY IT EXISTS (owner decision) ──────────────────────────────────────────────────
 *
 * Each page's app module starts Satin (`import('./satin-dress-cards.js')` in its init). That module comes after the page's whole
 * module graph — Firebase included — so on a slow connection Satin's own download would not BEGIN until the page's
 * script had arrived, many seconds in. The loading sheet (Satin's shared block, the end of shared-cards.css) gives up
 * after 3 seconds, so the page would show today's design and then change under the reader's thumb. This module's graph
 * is Satin's alone (a few small files), fetched the moment the head is read, so the design is on the page about as soon
 * as the page is.
 *
 * ── WHAT IT MAY DO ──────────────────────────────────────────────────────────────────────────────────────────
 *
 * Exactly what the app's own call does: `startSatinPage(page)`, once the document is parsed (a module added by a script
 * runs as soon as it arrives, which can be before the body exists), and never on a page being left before it had a
 * body (satin-flag.js → startWhenParsed). The app's call stays as it was — the fallback when
 * this one fails, and the place page-specific words are applied (the Links Selector's Tips) — and startSatinPage's own
 * guard makes the second call do nothing. Satin dresses through watchers (satin-common.js → watch), so a page that is
 * dressed before its script has drawn anything is re-dressed as it draws; nothing here reads the app's state.
 *
 * The page name is read from satin-early.js's tag, never a query string: the service worker caches files by name.
 */
// SATIN-FLAG.JS AS A WHOLE, NEVER BY NAME. satin-early.js adds this starter late, so on a
// phone opening an older version as a new one takes over, it can arrive from the NEW version while satin-flag.js was
// already loaded from the OLD one. A named import the older file lacks stops this module linking at all ("Importing
// binding name 'startWhenParsed' is not found"); taken whole, a missing helper is simply not there, the starter does
// nothing, and the page's own call starts the design as it always does. Its own dress (satin-dress-cards.js) is named,
// and so can fail to link the same way across that changeover, when it asks satin-common.js for a helper an older copy
// lacks. Then too the starter does nothing and the page's own import() starts the design, one task later, all from the
// new version — the same graceful failure, never a half-dressed page.
import * as flag from './satin-flag.js';
import { startSatinPage } from './satin-dress-cards.js';

/** The card pages that ask for it, by the name startSatinPage knows them by. */
export const BOOT_PAGES = /** @type {const} */ (['admin', 'settings', 'selector', 'newlink', 'trains', 'pay', 'ops', 'links']);

/**
 * The page this document names on satin-early.js's tag, if it is one Satin dresses.
 * @param {Document} doc
 * @returns {typeof BOOT_PAGES[number] | null}
 */
export function bootPage(doc) {
    const name = doc.querySelector('script[data-satin-wait]')?.getAttribute('data-satin-wait') ?? '';
    return /** @type {readonly string[]} */ (BOOT_PAGES).includes(name) ? /** @type {typeof BOOT_PAGES[number]} */ (name) : null;
}

if (typeof document !== 'undefined') {
    const page = bootPage(document);
    if (page && flag.satinWanted?.()) flag.startWhenParsed?.(document, () => startSatinPage(page));
}
