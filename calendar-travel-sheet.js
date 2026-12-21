// @ts-check
/**
 * THE TRAVEL SHEET — the bar's 🚆 (owner, 21 Dec 2026): the drawer's Travel websites, one tap from the foot of the
 * Calendar. "Trains is the real disaster" (the usage report that retired the Trains page) asked for live trains
 * where a member already is; the drawer is two taps and a scroll away, the bar is under the thumb.
 *
 * ONE LIST. The rows are drawn from `NAV_TRAVEL_SITES` (nav-destinations.js), the drawer's own data, so the sheet
 * and the drawer can never list different sites; a site is added or dropped there, once. Each row keeps the drawer's
 * idiom: the site's own icon on a tile, its name with ↗ (another website, before the tap), its one line of what it
 * answers, and words for a screen reader saying it opens another website.
 *
 * COUNTED TWICE, APART. The sheet's opening is `travel-sheet` and each site its own id, the drawer's (`train-*`), so
 * the Operations report can tell whether the button is used and which site is, without a second id per site. Both
 * are written as the member signed in on this device (`getSession`), never the Calendar's chosen member — the
 * admin exclusion is about who is reading (usage-reporter.js).
 *
 * A TAP CLOSES THE SHEET, as a tap on a Travel link closes the drawer (nav-panel.js): the site opens in a new tab,
 * this page stays, and coming back to it should show the Calendar, not a list already used. The close is the
 * lightbox's own, so its history entry is popped and no dead Back is left behind.
 *
 * OFFLINE IT SAYS SO. Every row is another website; offline each would open a tab that fails. The sheet still
 * lists them (the member may be about to have a signal) under one line saying they need a connection, asked on
 * every open.
 *
 * On a phone it is a bottom sheet (`lb-sheet`, `wireSheetDrag`), with the leave panel and the day panel; its look is
 * the leave panel's head over the shared picker's rows (index-loading.css → "the Travel sheet").
 */
import { createLightbox } from './overlay.js';
import { wireSheetDrag } from './sheet-drag.js';
import { NAV_TRAVEL_SITES } from './nav-destinations.js';
import { recordOpen } from './usage-reporter.js';
import { getSession } from './session.js';

/** The open-counter id for the sheet itself (firestore.rules → `pvCountIds`, OPEN_META). */
export const TRAVEL_SHEET_OPEN_ID = 'travel-sheet';

/**
 * One row of the sheet, built as elements rather than a string: nothing in it is ever read back as markup.
 * @param {{ icon: string, label: string, sub: string, url: string, openId: string }} site
 * @returns {HTMLLIElement}
 */
export function travelRow(site) {
    const span = (/** @type {string} */ cls, /** @type {string} */ text = '') => {
        const s = document.createElement('span');
        s.className = cls;
        s.textContent = text;
        return s;
    };
    const a = document.createElement('a');
    a.className = 'travel-link';
    a.href = site.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.dataset.openId = site.openId;
    const tile = span('travel-tile', site.icon);
    tile.setAttribute('aria-hidden', 'true');
    const name = span('travel-name', site.label);
    const out = span('travel-out', '↗');
    out.setAttribute('aria-hidden', 'true');
    name.appendChild(out);
    const text = span('travel-text');
    text.append(name, span('travel-sub', site.sub));
    a.append(tile, text, span('visually-hidden', ' (opens another website)'));
    const li = document.createElement('li');
    li.appendChild(a);
    return li;
}

/**
 * Wire the 🚆 button to the sheet. Quietly does nothing on a page without the markup.
 * @param {{ isOnline?: () => boolean }} [opts] `isOnline` is the test's seam; the page reads the browser's.
 * @returns {{ open: () => void, close: () => Promise<void> } | null}
 */
export function initTravelSheet({ isOnline = () => navigator.onLine } = {}) {
    const opener  = document.getElementById('travelBtn');
    const overlay = document.getElementById('travelSheet');
    const content = document.getElementById('travelSheetContent');
    const list    = document.getElementById('travelSheetList');
    const offline = document.getElementById('travelSheetOffline');
    if (!opener || !overlay || !content || !list) return null;

    list.replaceChildren(...NAV_TRAVEL_SITES.map(travelRow));
    const signedIn = () => getSession()?.name ?? null;

    const lb = createLightbox({
        overlay, content,
        closeBtn: /** @type {HTMLElement} */ (document.getElementById('travelSheetClose')),
        onOpen: () => {
            if (offline) offline.hidden = isOnline();
            recordOpen(TRAVEL_SHEET_OPEN_ID, signedIn());
        },
    });
    wireSheetDrag({ handle: document.getElementById('travelSheetGrab'), panel: content, close: lb.close });

    opener.addEventListener('click', () => lb.open());
    list.addEventListener('click', (e) => {
        const link = /** @type {HTMLAnchorElement|null} */ (/** @type {Element} */ (e.target).closest('a.travel-link'));
        if (!link) return;
        if (link.dataset.openId) recordOpen(link.dataset.openId, signedIn());
        lb.close();
    });
    return { open: lb.open, close: lb.close };
}
