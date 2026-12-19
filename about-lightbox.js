// @ts-check
/**
 * about-lightbox.js — Shared About (#iconLightbox) panel for every app page.
 *
 * One implementation of the version display, service-worker update status, pre-filled bug-report mailto link
 * and optional print button, for every page coordinator (copies drift — missing focus traps, missing initial focus).
 *
 * Owns: open/close lifecycle (via createLightbox), SW status refresh, bug link, the panel's page links (each
 * replaces the panel's history entry — `followLinkOutOf`, overlay.js), and `wireHeaderLogo` — the sub-page
 * header logo's back-to-calendar wiring.
 * Does NOT own: the trigger that OPENS About — each page wires its drawer logo to the returned `.open` (the
 * calendar header logo opens About; sub-page header logos navigate back to the calendar and only the drawer
 * logo opens About). Store `.open`, never the returned object: Trains stored the object and called it, so its
 * About panel never opened.
 *
 * @module about-lightbox
 */

import { APP_VERSION, CONFIG } from './roster-data.js';
import { createLightbox, confirmDialog, followLinkOutOf } from './overlay.js';
import { printOrExplain, explainNoPrint } from './print-guard.js';
import { setStatus } from './status-text.js';
import { hasPendingUpdate } from './sw-register.js';
import { isIOS, isStandalone } from './display-mode.js';
import { lastErrorLine } from './last-error.js';

/**
 * About's update line: each state's class and words, the one table of them. e2e/axe.spec.js scans every state from
 * here, so a state added or reworded is scanned as it ships, not as a copy remembered it.
 * @type {Readonly<Record<'failed'|'current'|'ready', Readonly<{ cls: string, text: string }>>>}
 */
export const UPDATE_STATUS = Object.freeze({
    failed:  Object.freeze({ cls: 'lightbox-status',              text: 'Couldn’t check for an update' }),
    current: Object.freeze({ cls: 'lightbox-status up-to-date',   text: '✓ Up to date' }),
    ready:   Object.freeze({ cls: 'lightbox-status needs-update', text: '↻ Update ready — it will apply next time you reopen the app' }),
});

/**
 * Show one update state on the line.
 * @param {HTMLElement} el @param {keyof typeof UPDATE_STATUS} state
 */
export function showUpdateStatus(el, state) {
    setStatus(el, UPDATE_STATUS[state].text);
    el.className = UPDATE_STATUS[state].cls;
}

/**
 * Wire up the page's #iconLightbox. Safe no-op (returns null) if the page
 * has no #iconLightbox.
 *
 * @param {object} [opts]
 * @param {string}   [opts.appLabel='Marylebone Roster'] - App name used in the bug-report subject/body
 * @param {Function} [opts.getUserName] - Returns who is reporting, for the bug report's User line:
 *                                        the signed-in user's name (the Calendar also says how it was
 *                                        opened without one); omit on pages without a session (no
 *                                        User line is added)
 * @param {() => string[]} [opts.getReportLines] - Further auto-filled lines for the bug report, each
 *                                        "Label: value", after the User line (the Calendar's says whose
 *                                        calendar was on screen, which need not be the reporter's)
 * @param {Function} [opts.onOpen]      - Page-specific extra work on open (e.g. calendar's
 *                                        team-view content swap), run before the panel shows
 * @param {() => void} [opts.printFn] - Replaces window.print() for the optional
 *                                        #lightboxPrintBtn (e.g. calendar's landscape team print)
 * @returns {{ open: () => void, close: () => void }|null}
 */
export function initAboutLightbox({ appLabel = 'Marylebone Roster', getUserName, getReportLines, onOpen, printFn } = {}) {
    const lightbox = document.getElementById('iconLightbox');
    if (!lightbox) return null;
    const content  = document.getElementById('iconLightboxContent');
    const closeBtn = document.getElementById('iconLightboxClose');
    const statusEl = document.getElementById('lightboxUpdateStatus');
    // Every page's panel uses the same ids (about-markup-parity.test.mjs holds them to this list).
    const bugLink  = /** @type {HTMLAnchorElement|null} */ (document.getElementById('bugReportLink'));

    const versionEl = document.getElementById('lightboxVersion');
    if (versionEl) versionEl.textContent = APP_VERSION;

    /** Refresh the update line from the SW registration, in one of `UPDATE_STATUS`'s states. */
    function refreshUpdateStatus() {
        if (!statusEl) return;
        statusEl.textContent = '';
        statusEl.className = 'lightbox-status';
        (navigator.serviceWorker?.getRegistration() ?? Promise.resolve(null))
            .then(reg => {
                // A held release counts too — the worker skipWaiting()s, so `waiting` is never set while
                // a reload waits for the member to look away (hasPendingUpdate, sw-register.js).
                showUpdateStatus(statusEl, !!reg?.waiting || hasPendingUpdate() ? 'ready' : 'current');
            })
            // The CHECK itself failed (registration lookup rejected) — we don't actually know the app
            // is current, so don't show a green "Up to date" tick. A resolved-but-null registration
            // (no waiting worker) is the normal "no update" case and is handled in .then above.
            .catch(() => showUpdateStatus(statusEl, 'failed'));
    }

    /** Rebuild the bug-report mailto with current user/date/browser details. */
    function refreshBugLink() {
        if (!bugLink) return;
        const date  = new Date().toLocaleDateString('en-GB', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
        const user  = getUserName?.();
        const more  = getReportLines?.() ?? [];
        // TWO THINGS AN iPHONE'S REPORT CANNOT SAY FOR ITSELF. Whether it came
        // from the home-screen app — half the iOS behaviour differs there, and the user agent is the same
        // either way — and which iOS: from iOS 26 Safari freezes the version in the user agent at 18_7,
        // so the line below would report every newer iPhone as 18.7. The first is read here; the second
        // only the reporter knows, so it is a line for them to fill, with where to find it, above the
        // auto-filled block (an iPad that reports itself as a Mac is caught by its touch points).
        //
        // FIVE MORE THE ADMIN CANNOT ASK FOR AFTERWARDS (v28.78): which ADDRESS (the main one, or the closed GitHub
        // Pages mirror's one way through — it serves no headers, so it fails differently), which DESIGN, whether the
        // phone thought it was ONLINE, the SCREEN in CSS pixels (most layout faults depend on it), and the last
        // error this page caught — the line that matches the email to its Error Log entry (last-error.js).
        // The design is always Satin since the shared layer moved to Satin only (docs/SATIN_ONLY_PLAN.md 2.10):
        // no device can turn it off (2.0), so the switch is not asked. The line stays, as the Error Log's word does
        // (error-reporter.js), so a report reads as every earlier one did; both go with the machinery (Part 3).
        const installed = isStandalone();
        const ua    = navigator.userAgent;
        const ios   = isIOS();
        const body  = 'Please describe the bug:\n\n\n\n'
            + (ios ? 'iOS version (Settings → General → About): \n\n' : '')
            + '— Auto-filled —\n'
            + `App: ${appLabel} Version ${APP_VERSION}\n`
            + (user ? `User: ${user}\n` : '')
            + more.map(line => `${line}\n`).join('')
            + `Date: ${date}\nInstalled app: ${installed ? 'yes' : 'no'}\n`
            + `Address: ${location.host}\n`
            + 'Design: Satin\n'
            + `Online: ${navigator.onLine === false ? 'no' : 'yes'}\n`
            + `Screen: ${window.innerWidth} × ${window.innerHeight}\n`
            + `${lastErrorLine()}\n`
            + `Browser: ${ua}`;
        bugLink.href = `mailto:${CONFIG.SUPPORT_EMAIL}?subject=${encodeURIComponent(`Bug Report — ${appLabel} Version ${APP_VERSION}`)}&body=${encodeURIComponent(body)}`;
    }

    // ONE TAP, ONE PRINT. The panel stays on screen, and tappable, through its close fade, so each further
    // tap on Print would queue another print (the dialog came back after the first was closed; in a
    // home-screen app two "Printing isn't available here" dialogs stacked). One print per opening; opening
    // again re-arms the button.
    let printQueued = false;

    const lb = createLightbox({
        overlay: lightbox, content: content ?? undefined, closeBtn: closeBtn ?? undefined,
        onOpen() {
            printQueued = false;
            refreshUpdateStatus();
            refreshBugLink();
            onOpen?.();
        },
    });

    // A PAGE LINK REPLACES THE PANEL'S HISTORY ENTRY — "Calendar", a guide, Admin, Operations: followed as
    // plain links, the page they opened sat on top of the panel's own entry, and one Back from it landed on a
    // step of this page nothing answered (`followLinkOutOf`, overlay.js, says why). On the PANEL, so every
    // page's links are covered. The unsaved-work question still comes first: it listens on the document in
    // the capture phase and re-clicks the link on "Leave" (page-session.js). Mail, a new tab and an external
    // `_blank` link are left to the browser.
    content?.addEventListener('click', e => { followLinkOutOf(lb, /** @type {MouseEvent} */ (e)); });

    // Optional print button — close first so the lightbox isn't in the output, then print once the close has
    // LANDED: `lb.close()` resolves when the fade (or its fallback, or the reduced-motion finish) AND the
    // Back echo are both done — no fixed timer making reduced-motion users wait for a close already finished.
    // Through the print guard: in a home-screen app on iOS 27 `window.print()` does nothing, so the tap
    // explains and offers Safari instead — on every page that has this button.
    const printBtn = document.getElementById('lightboxPrintBtn');
    if (printBtn) printBtn.addEventListener('click', () => {
        if (printQueued) return;
        printQueued = true;
        // Landed, not merely started: the close pops the lightbox's history entry, and the dialog the explain
        // path opens pushes its own — before the echo, the echo would consume the dialog's entry and the next
        // hardware Back would leave the page. The print path touches no history.
        lb.close().then(() => printOrExplain({ print: printFn ?? (() => window.print()), explain: () => explainNoPrint(confirmDialog) }));
    });

    return lb;
}

/**
 * THE APP'S NAME IS NEVER CUT FOR THE PAGE BADGE (owner, 27 Nov 2026: "Marylebone Ro…" beside "NEW CEA LINK"
 * on an Android phone with larger text). The header gives the name what the badge leaves, and a width rule
 * cannot see text size, so the header is MEASURED: when the name would be cut, the badge shows its emoji
 * alone (`.app-header--tight`, shared.css) — its colour still says which page, and the words stay for a
 * screen reader. Re-measured whenever the header's size changes (a rotation, a text-size change) — and when
 * the fonts finish loading: Inter arrives with `font-display: swap` (shared.css), which changes the name's
 * WIDTH and not the header's box, so no ResizeObserver sees it. `document.fonts.ready` and every later
 * `loadingdone` re-measure (guide-chips.js's precedent); a browser without `document.fonts` keeps the rest.
 * Every sub-page reaches it through `wireHeaderLogo`; the Calendar has its own header.
 */
function fitHeaderBadge() {
    const header = document.querySelector('.app-header');
    const name = header?.querySelector('h1');
    if (!(header instanceof HTMLElement) || !name || !header.querySelector('.badge-page') || header.dataset.badgeFit) return;
    header.dataset.badgeFit = '1';
    const fit = () => {
        header.classList.remove('app-header--tight');
        if (name.scrollWidth > name.clientWidth + 1) header.classList.add('app-header--tight');
    };
    fit();
    if (typeof ResizeObserver === 'function') new ResizeObserver(fit).observe(header);
    const fonts = document.fonts;
    if (fonts && fonts.ready) fonts.ready.then(fit, () => {});
    if (fonts && typeof fonts.addEventListener === 'function') fonts.addEventListener('loadingdone', fit);
}

/**
 * The sub-page header logo is a BACK-TO-CALENDAR control (About lives on the drawer logo).
 *
 * ONE copy, because the copies were the bug: two later pages shipped the `#appIcon` labelled "Back to
 * calendar" with nobody wiring it. Idempotent (`data-wired`): Overtime's start(), archived 4 Dec 2026, re-ran
 * on an in-place sign-in; no page wires it twice today, and the guard is cheap insurance. The only module allowed to wire `#appIcon`: page-contract-parity.test.mjs refuses any other.
 * @param {() => void} [onActivate] - What a tap does. Default: go to the app root. A page with
 *   unsaved work passes its own confirm-then-go here, exactly as its other exits do.
 */
export function wireHeaderLogo(onActivate = () => { window.location.href = './'; }) {
    fitHeaderBadge();
    const icon = document.getElementById('appIcon');
    if (!icon || icon.dataset.wired) return;
    icon.dataset.wired = '1';
    icon.setAttribute('aria-label', 'Back to calendar');
    // Keyboard-operable: the logo is an interactive control (it was a non-focusable <img>). v18.29.
    icon.setAttribute('role', 'button');
    icon.tabIndex = 0;
    icon.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); icon.click(); } });
    icon.addEventListener('click', () => onActivate());
}
