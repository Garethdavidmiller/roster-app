// @ts-check
/**
 * satin-boot.js — starts THE NEW DESIGN (Satin) on a card page WITHOUT waiting for the page's own script. Loaded only on
 * a device wearing Satin: satin-early.js adds this module to the page when its own tag names the page
 * (`data-satin-wait="pay"`), so nobody else downloads a byte of it.
 *
 * TRANSITIONAL: it exists only because Satin is dressed over today's page. When Satin is each page's only design (owner,
 * 10 Dec 2026: it replaces today's), the page draws itself in Satin and this goes.
 *
 * ── IT IMPORTS ITS DRESS, NEVER `import()`s IT (the speed audit, 10 Dec 2026) ─────────────────────────────────
 *
 * For one release (v28.74, unmerged) this module served the Calendar too, so it loaded each page's dress with
 * `import()`. That cost Pay 0.7 seconds: an `import()` made at the top of the page is answered only after the page's
 * own script has run, and Pay's runs for about a second on a phone. Satin reached Pay at 1.44s instead of 0.72s, and
 * Pay's first content, which waits behind the loading sheet, at 1.64s instead of 0.94s (4G, 4× CPU, median of 5).
 * Imported statically, the dress is part of this module's graph, which runs the moment it has arrived. The Calendar has
 * its own starter (satin-boot-calendar.js), so neither page downloads the other's dress.
 *
 * ── WHY IT EXISTS (owner, 10 Dec 2026: "Can we fix this?") ──────────────────────────────────────────────────
 *
 * Each page's app module starts Satin (`import('./satin-page.js')` in its init). That module comes after the page's whole
 * module graph — Firebase included — so on a slow connection Satin's own download did not even BEGIN until the page's
 * script had arrived: measured on a throttled phone (300ms, 1.6Mbit/s), 13–16 seconds. The loading sheet
 * (livery-overlays-satin.css → THE LOADING SHEET) gives up after 3 seconds, so the page showed today's design for ten
 * seconds and then changed under the reader's thumb. This module's graph is Satin's alone (a few small files), fetched
 * the moment the head is read, so the design is on the page about as soon as the page is.
 *
 * ── WHAT IT MAY DO ──────────────────────────────────────────────────────────────────────────────────────────
 *
 * Exactly what the app's own call does: `startSatinPage(page)`, once the document is parsed (a module added by a script
 * runs as soon as it arrives, which can be before the body exists). The app's call stays as it was — the fallback when
 * this one fails, and the place page-specific words are applied (the Links Selector's Tips) — and startSatinPage's own
 * guard makes the second call do nothing. Satin dresses through watchers (satin-common.js → watch), so a page that is
 * dressed before its script has drawn anything is re-dressed as it draws; nothing here reads the app's state.
 *
 * The page name is read from satin-early.js's tag, never a query string: the service worker caches files by name.
 */
import { satinWanted } from './satin-flag.js';
import { startSatinPage } from './satin-page.js';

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
    if (page && satinWanted()) {
        const start = () => { try { startSatinPage(page); } catch (err) { console.error('[satin] could not start early:', err); } };
        if (document.readyState === 'loading') document.addEventListener('readystatechange', start, { once: true });
        else start();
    }
}
