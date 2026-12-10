// @ts-check
/**
 * satin-boot.js — starts THE NEW DESIGN (Satin) on a page WITHOUT waiting for the page's own script. Loaded only on a
 * device wearing Satin: satin-early.js adds this module to the page when its own tag names the page
 * (`data-satin-wait="pay"` on a card page, `data-satin-boot="calendar"` on the Calendar), so nobody else downloads it.
 *
 * ── THE CALENDAR TOO (the speed audit, 10 Dec 2026) ─────────────────────────────────────────────────────────
 *
 * The Calendar started its dress the same late way, after calendar-app.js: on a phone (4G, 4× CPU) it drew the member's
 * month at 1.3s in today's design and Satin re-dressed it at 1.5–1.7s — the month and its header moved under the
 * reader's thumb (a layout shift of 0.45–0.52, against "poor" at 0.25; none with Satin off). Started here, the month
 * is drawn into an already-dressed page. It does not wait behind a sheet: the Calendar's own splash covers its load.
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
 * this one fails, and the place page-specific words are applied (the Links Selector's Tips) — and each dress's own
 * guard (startSatinPage, startSatinCalendar) makes the second call do nothing. Satin dresses through watchers (satin-common.js → watch), so a page that is
 * dressed before its script has drawn anything is re-dressed as it draws; nothing here reads the app's state.
 *
 * The page name is read from satin-early.js's tag, never a query string: the service worker caches files by name.
 */
import { satinWanted } from './satin-flag.js';

/** The pages that ask for it, by the name their dress knows them by: the Calendar, and the card pages (startSatinPage). */
export const BOOT_PAGES = /** @type {const} */ (['calendar', 'admin', 'settings', 'selector', 'newlink', 'trains', 'pay', 'ops', 'links']);

/**
 * The page this document names on satin-early.js's tag — `data-satin-wait` on a card page, `data-satin-boot` on the
 * Calendar, whose own splash covers its load — if it is one Satin dresses.
 * @param {Document} doc
 * @returns {typeof BOOT_PAGES[number] | null}
 */
export function bootPage(doc) {
    const tag = doc.querySelector('script[data-satin-wait], script[data-satin-boot]');
    const name = tag?.getAttribute('data-satin-wait') || tag?.getAttribute('data-satin-boot') || '';
    return /** @type {readonly string[]} */ (BOOT_PAGES).includes(name) ? /** @type {typeof BOOT_PAGES[number]} */ (name) : null;
}

/**
 * The page's own dress, loaded: the Calendar's (satin-calendar.js) or a card page's (satin-page.js). Asked for at
 * once, so it downloads while the document is still being read; satin-early.js has already asked for both graphs'
 * files at high priority.
 * @param {typeof BOOT_PAGES[number]} page @returns {Promise<() => void>}
 */
const dressFor = (page) => page === 'calendar'
    ? import('./satin-calendar.js').then(m => () => m.startSatinCalendar())
    : import('./satin-page.js').then(m => () => m.startSatinPage(page));

if (typeof document !== 'undefined') {
    const page = bootPage(document);
    if (page && satinWanted()) {
        const parsed = document.readyState === 'loading'
            ? new Promise(r => document.addEventListener('readystatechange', r, { once: true }))
            : Promise.resolve();
        Promise.all([dressFor(page), parsed])
            .then(([start]) => start())
            .catch(err => console.error('[satin] could not start early:', err));
    }
}
