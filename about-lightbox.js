// @ts-check
/**
 * about-lightbox.js — the About panel (#iconLightbox) on every app page.
 *
 * Owns: its open/close (createLightbox), the version and update status, the bug-report mailto, the optional print
 * button, the panel's page links (each replaces the panel's history entry), and `wireHeaderLogo`, the sub-page
 * header logo's back-to-calendar wiring.
 * Does NOT own: the trigger that opens About — each page wires its drawer logo to the returned `.open` (on the
 * Calendar the header logo opens it too). Store `.open`, never the returned object: calling the object opens nothing.
 *
 * @module about-lightbox
 */

import { londonNow } from './date-format.js';
import { APP_VERSION } from './app-version.js';
import { CONFIG } from './roster-data.js';
import { createLightbox, confirmDialog, followLinkOutOf } from './overlay.js';
import { printOrExplain, explainNoPrint } from './print-guard.js';
import { setStatus } from './status-text.js';
import { hasPendingUpdate } from './sw-register.js';
import { isIOS, isStandalone } from './display-mode.js';
import { lastErrorLine } from './last-error.js';

/**
 * About's update line: each state's class and words, the one table of them. e2e/axe.spec.js scans them all.
 * @type {Readonly<Record<'failed'|'current'|'ready', Readonly<{ cls: string, text: string }>>>}
 */
export const UPDATE_STATUS = Object.freeze({
    failed:  Object.freeze({ cls: 'lightbox-status',              text: 'Couldn’t check for an update' }),
    current: Object.freeze({ cls: 'lightbox-status up-to-date',   text: '✓ Up to date' }),
    ready:   Object.freeze({ cls: 'lightbox-status needs-update', text: '↻ Update ready — it will apply next time you reopen the app' }),
});

/** Show one update state on the line. @param {HTMLElement} el @param {keyof typeof UPDATE_STATUS} state */
export function showUpdateStatus(el, state) {
    setStatus(el, UPDATE_STATUS[state].text);
    el.className = UPDATE_STATUS[state].cls;
}

/**
 * Wire up the page's #iconLightbox. Returns null (and does nothing) if the page has none.
 *
 * @param {object} [opts]
 * @param {string}   [opts.appLabel='Marylebone Roster'] - app name in the bug report
 * @param {Function} [opts.getUserName] - who is reporting, for the User line; omit on pages without a session
 * @param {() => string[]} [opts.getReportLines] - further "Label: value" lines, after the User line
 * @param {Function} [opts.onOpen] - page-specific work on open, run before the panel shows
 * @param {() => void} [opts.printFn] - replaces window.print() for #lightboxPrintBtn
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
                // A held release counts too: the worker skipWaiting()s, so `waiting` is never set while a
                // reload waits for the member to look away. With no signal nothing has been asked, so nothing is promised.
                showUpdateStatus(statusEl, !!reg?.waiting || hasPendingUpdate() ? 'ready' : navigator.onLine === false ? 'failed' : 'current');
            })
            // The CHECK failed, so we do not know the app is current: no green tick. (No registration at all is
            // the normal "no update" case, handled above.)
            .catch(() => showUpdateStatus(statusEl, 'failed'));
    }

    /** Rebuild the bug-report mailto with current user/date/browser details. */
    function refreshBugLink() {
        if (!bugLink) return;
        const date  = londonNow().toLocaleDateString('en-GB', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
        const user  = getUserName?.();
        const more  = getReportLines?.() ?? [];
        // What the admin cannot ask for afterwards. INSTALLED APP: half of iOS behaviour differs there and the user
        // agent is the same. iOS VERSION: Safari froze the user agent's at 18_7, so only the reporter can fill it in.
        // ADDRESS: the page it was on. ONLINE. SCREEN, in CSS pixels:
        // most layout faults depend on it. The LAST ERROR matches the email to its Error Log entry.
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
            + `Online: ${navigator.onLine === false ? 'no' : 'yes'}\n`
            + `Screen: ${window.innerWidth} × ${window.innerHeight}\n`
            + `${lastErrorLine()}\n`
            + `Browser: ${ua}`;
        bugLink.href = `mailto:${CONFIG.SUPPORT_EMAIL}?subject=${encodeURIComponent(`Bug Report — ${appLabel} Version ${APP_VERSION}`)}&body=${encodeURIComponent(body)}`;
    }

    // ONE PRINT PER OPENING: the panel stays tappable through its close fade, and each further tap would queue
    // another print (or stack another "Printing isn't available here" dialog).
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

    // A PAGE LINK REPLACES THE PANEL'S HISTORY ENTRY (`followLinkOutOf` says why). On the PANEL, so every page's
    // links are covered. The unsaved-work question still comes first: it listens in the capture phase and re-clicks
    // the link on "Leave" (page-session.js). Mail and new-tab links are left to the browser.
    content?.addEventListener('click', e => { followLinkOutOf(lb, /** @type {MouseEvent} */ (e)); });

    // Close first, so the panel is not in the printout; `lb.close()` resolves once the fade AND the Back echo are
    // done. Through the print guard: in a home-screen app on iOS 27 `window.print()` does nothing, so the tap
    // explains and offers Safari instead.
    const printBtn = document.getElementById('lightboxPrintBtn');
    if (printBtn) printBtn.addEventListener('click', () => {
        if (printQueued) return;
        printQueued = true;
        // Landed, not merely started: the explain path's dialog pushes its own history entry, which the close's
        // echo would otherwise consume, and the next hardware Back would leave the page.
        lb.close().then(() => printOrExplain({ print: printFn ?? (() => window.print()), explain: () => explainNoPrint(confirmDialog) }))
            .catch(err => console.error('[about-lightbox] could not print:', err));
    });

    return lb;
}

/**
 * The sub-page header logo is a BACK-TO-CALENDAR control (About lives on the drawer logo). ONE copy, and the only
 * module allowed to wire `#appIcon` (page-contract-parity.test.mjs). Idempotent (`data-wired`).
 * @param {() => void} [onActivate] - what a tap does; a page with unsaved work passes its own confirm-then-go
 */
export function wireHeaderLogo(onActivate = () => { window.location.href = './'; }) {
    const icon = document.getElementById('appIcon');
    if (!icon || icon.dataset.wired) return;
    icon.dataset.wired = '1';
    icon.setAttribute('aria-label', 'Back to calendar');
    icon.setAttribute('role', 'button');
    icon.tabIndex = 0;
    icon.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); icon.click(); } });
    icon.addEventListener('click', () => onActivate());
}
