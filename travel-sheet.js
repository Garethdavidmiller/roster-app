// @ts-check
/**
 * THE TRAVEL SHEET — live trains and the Tube, one tap away (owner, 21 Dec 2026). Two ways in, one sheet: the
 * Calendar bar's 🚆, and the drawer's one Travel row on every page (`openTravelSheet`, from nav-panel.js). "Trains is
 * the real disaster" (the usage report that retired the Trains page) asked for live trains where a member already is;
 * six rows in the drawer pushed Reference out of sight, so the drawer keeps one row and this sheet lists the sites.
 *
 * ONE LIST. The rows are drawn from `NAV_TRAVEL_SITES` (nav-destinations.js), so a site is added or dropped there,
 * once. Each row keeps the drawer's idiom for another website: the site's own icon on a tile, its name with ↗ (before
 * the tap), its one line of what it answers, and words for a screen reader saying it opens another website.
 *
 * ONE MARKUP, BUILT HERE. The sheet is the same on every page, so it is written once, below, and appended to the
 * page the first time it is needed — never copied into each page's HTML. `TRAVEL_SHEET_HTML` holds no data: the rows
 * are elements (`travelRow`), never a string read back as markup.
 *
 * COUNTED: the sheet's opening is `travel-sheet`, from either door, and each site its own id (`train-*`), so the
 * Operations report can tell whether the sheet is used and which site is. Both are written as the member signed in on
 * this device (`getSession`), never the Calendar's chosen member — the admin exclusion is about who is reading
 * (usage-reporter.js).
 *
 * A TAP CLOSES THE SHEET: the site opens in a new tab, this page stays, and coming back to it should show the page,
 * not a list already used. The close is the lightbox's own, so its history entry is popped and no dead Back is left.
 *
 * OFFLINE IT SAYS SO. Every row is another website; offline each would open a tab that fails. The sheet still lists
 * them (the member may be about to have a signal) under one line saying they need a connection, asked on every open.
 *
 * On a phone it is a bottom sheet (`lb-sheet`, `wireSheetDrag`); its look is the leave panel's head over the shared
 * picker's rows (shared-nav.css → "the Travel sheet").
 */
import { createLightbox } from './overlay.js';
import { wireSheetDrag } from './sheet-drag.js';
import { NAV_TRAVEL_SITES } from './nav-destinations.js';
import { recordOpen } from './usage-reporter.js';
import { getSession } from './session.js';

/** The open-counter id for the sheet itself (firestore.rules → `pvCountIds`, OPEN_META). */
export const TRAVEL_SHEET_OPEN_ID = 'travel-sheet';

/** The sheet's markup: static, no data (the rows are built as elements). */
export const TRAVEL_SHEET_HTML = `
    <div id="travelSheet" class="lb-overlay lb-sheet" role="dialog" aria-labelledby="travelSheetTitle" aria-modal="true">
        <div id="travelSheetContent" class="lb-content">
            <button id="travelSheetClose" class="lb-close" type="button" aria-label="Close">✕</button>
            <button id="travelSheetGrab" class="lb-sheet-grab" type="button" tabindex="-1" aria-hidden="true"></button>
            <div class="travel-lb-icon" aria-hidden="true">🚆</div>
            <h2 class="travel-lb-title" id="travelSheetTitle">Travel</h2>
            <p class="travel-lb-intro">Live trains and the Tube, each in a new tab.</p>
            <p class="travel-lb-offline note-box note-box--amber" id="travelSheetOffline" hidden>You’re offline. These websites need a connection.</p>
            <ul class="travel-lb-list" id="travelSheetList"></ul>
        </div>
    </div>`;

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

/** @type {{ open: () => void, close: () => Promise<void> } | null} The page's one sheet, once built. */
let sheet = null;
/** @type {() => boolean} */
let online = () => navigator.onLine;

/**
 * The page's sheet: built and wired the first time it is asked for, the same object after.
 * @returns {{ open: () => void, close: () => Promise<void> }}
 */
function travelSheet() {
    if (sheet) return sheet;
    if (!document.getElementById('travelSheet')) document.body.insertAdjacentHTML('beforeend', TRAVEL_SHEET_HTML);
    const overlay = /** @type {HTMLElement} */ (document.getElementById('travelSheet'));
    const content = /** @type {HTMLElement} */ (document.getElementById('travelSheetContent'));
    const list    = /** @type {HTMLElement} */ (document.getElementById('travelSheetList'));
    const offline = /** @type {HTMLElement} */ (document.getElementById('travelSheetOffline'));
    list.replaceChildren(...NAV_TRAVEL_SITES.map(travelRow));
    const signedIn = () => getSession()?.name ?? null;

    const lb = createLightbox({
        overlay, content,
        closeBtn: /** @type {HTMLElement} */ (document.getElementById('travelSheetClose')),
        onOpen: () => {
            offline.hidden = online();
            recordOpen(TRAVEL_SHEET_OPEN_ID, signedIn());
        },
    });
    wireSheetDrag({ handle: document.getElementById('travelSheetGrab'), panel: content, close: lb.close });

    list.addEventListener('click', (e) => {
        const link = /** @type {HTMLAnchorElement|null} */ (/** @type {Element} */ (e.target).closest('a.travel-link'));
        if (!link) return;
        if (link.dataset.openId) recordOpen(link.dataset.openId, signedIn());
        lb.close();
    });
    sheet = { open: lb.open, close: lb.close };
    return sheet;
}

/** Open the sheet on this page, building it first if this is the first time (the drawer's Travel row). */
export function openTravelSheet() {
    travelSheet().open();
}

/**
 * Wire the Calendar bar's 🚆 to the sheet, built now so its first open is instant. Quietly does nothing on a page
 * without the button.
 * @param {{ isOnline?: () => boolean }} [opts] `isOnline` is the test's seam; the page reads the browser's.
 * @returns {{ open: () => void, close: () => Promise<void> } | null}
 */
export function initTravelSheet({ isOnline } = {}) {
    if (isOnline) online = isOnline;
    const opener = document.getElementById('travelBtn');
    if (!opener) return null;
    const lb = travelSheet();
    opener.addEventListener('click', () => lb.open());
    return lb;
}

/** Forget the built sheet (tests only: each test starts from a fresh page). */
export function _resetTravelSheetForTest() {
    sheet = null;
    online = () => navigator.onLine;
}
