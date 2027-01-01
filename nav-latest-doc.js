// @ts-check
/**
 * nav-latest-doc.js — The drawer's document rows, the Circular and the Newsletter, and the Daily Huddle when it is a
 * file: one tap opens the latest issue in a new tab, or says in the drawer's info panel why it cannot.
 *
 * nav-panel.js builds one opener per `initNavPanel` and calls it from its delegated click. What a tap must get right,
 * each argued below: the document GATE before the blank tab opens (`canReadDocuments`); the blank tab opened ON the
 * gesture; ONE budget for the read and the short-lived link; an access refusal told apart from a connection fault; a
 * phone that gives no tab back handed to the Calendar's in-app viewer; and every late answer dropped unless THIS drawer
 * is still the open surface (`panel.isConnected`: a rebuild removes the old element).
 */

import { isSafeStorageUrl, resolveDocumentOpenUrl, fetchSignedDocumentUrl } from './firebase-client.js';
import { recordLatestNewsletter } from './newsletter-recency.js';
import { recordDocDate, recordHuddleForm, huddleForDate } from './doc-dates.js';
import { isAccessFailure } from './claim-retry.js';
import { recordOpen } from './usage-reporter.js';
import { menuStands } from './nav-rail.js';

/** How long a document tap waits for a session before reading anyway. */
const DOC_AUTH_WAIT_MS = 2000;
/** The most a document tap waits, from the tap: the read and the short-lived link race this one budget, and past it the
 *  stored url (or the fallback) is used. */
const DOC_FETCH_BUDGET_MS = 8000;

/**
 * Build the drawer's document opener, over nav-panel.js's collaborators. `isPanelOpen` reads the drawer's open flag,
 * which stays nav-panel.js's.
 * @param {{ panel: HTMLElement, isPanelOpen: () => boolean, closePanel: () => void, _closePanelVisualOnly: () => void,
 *   _openInfo: (triggerEl?: HTMLElement, overrideBody?: string, failed?: boolean) => void,
 *   canReadDocuments: () => boolean, authReady: Promise<any>, _usageId: string|null }} drawer
 */
export function createLatestDocOpener({ panel, isPanelOpen, closePanel, _closePanelVisualOnly, _openInfo, canReadDocuments, authReady, _usageId }) {
    /** The rows with a fetch in flight: a repeated tap on one waits, and its neighbours stay live. @type {Set<string>} */
    const _fetching = new Set();
    /** The row last tapped. Where no tab opens, every row is shown in this page, so only that row's may take it. */
    let _lastTapped = '';

    /**
     * Failure/no-doc fallback, GUARDED on the drawer still being the open surface: the fetch can settle up to 8s later,
     * and over App Notices or About it would unlock THAT lightbox's scroll and stack on its history entry.
     * @param {HTMLElement} triggerEl @param {string} [msg]  none = the row's own "nothing uploaded yet"
     * @param {boolean} [failed] false for an answer that is no fault: nothing uploaded, or a sign-in wanted
     */
    function _docFailureFallback(triggerEl, msg, failed = !!msg) {
        // …and only THIS drawer: a slow answer after a rebuild would close the new drawer's state under it.
        if (!menuStands(isPanelOpen) || panel.isConnected === false) return;
        _closePanelVisualOnly();
        _openInfo(triggerEl, msg, failed);
    }

    /**
     * Open the latest document in a new tab, in one tap. A PDF opens by its own URL; a Word document would DOWNLOAD, so
     * it goes through Microsoft's Office Online viewer. A blank tab opens synchronously, in the gesture's tick, or
     * Safari calls the later navigation a popup (a notification tap has no gesture, so it uses the in-app viewer).
     * @param {HTMLElement} triggerEl
     * @param {() => Promise<any>} fetchFn
     * @param {string} docId - open-counter id ('circular' | 'newsletter' | 'huddle')
     */
    function _openLatestDoc(triggerEl, fetchFn, docId) {
        if (_fetching.has(docId)) return;
        // THE DOCUMENT GATE (calendar-doc-access.js), before the blank tab: one closing a second later looks broken.
        if (!canReadDocuments()) {
            // The viewers' own words (calendar-doc-viewer.js). Until access is ANSWERED (the boot's skeleton, the member's stored copy, the no-connection card) no sign-in is
            // asked for: no answer is not a refusal (CALENDAR_DATA.md 11).
            _docFailureFallback(triggerEl, document.querySelector('#calendarBooting, #calendarSnapshot, #calendarNoConnection') && !document.querySelector('#calendarLock')
                ? `Your roster hasn’t opened yet. Try the ${triggerEl.dataset.infoTitle} again once it has.`
                : `Sign in to read the ${triggerEl.dataset.infoTitle}.`, false);
            return;
        }
        _fetching.add(docId);
        _lastTapped = docId;
        // Visible in-flight state: on a weak signal the tapped link would otherwise look broken.
        triggerEl.classList.add('nav-panel-link--loading');
        triggerEl.setAttribute('aria-busy', 'true');
        const newTab = window.open('', '_blank');
        if (newTab) newTab.opener = null;
        /** Open the Calendar's in-app viewer instead: on the Calendar a hash change after the drawer's Back echo;
         *  elsewhere a navigation, and the drawer's entry goes with the page. */
        const _handOverToViewer = () => {
            if (panel.isConnected === false || (!newTab && (_lastTapped !== docId || !menuStands(isPanelOpen)))) {
                // The drawer has been rebuilt; or no tab opens here, so THIS page would go: to the later tap's document, and
                // nowhere once the menu is closed. Where each row opens its own tab, this tap's is still owed the viewer.
            } else {
                // THROUGH THE DRAWER'S OWN LINK PATH (`_followNav`, nav-panel.js), on the Calendar too: `location.href` would skip the unsaved-work question, which
                // watches `.nav-panel a[href]` (page-session.js).
                const handoff = /** @type {HTMLAnchorElement} */ (panel.querySelector('a[data-doc-handoff]')
                    ?? panel.appendChild(Object.assign(document.createElement('a'), { className: 'nav-panel-link', hidden: true })));
                handoff.setAttribute('data-doc-handoff', ''); handoff.href = `./#${docId}`; handoff.click();
            }
        };
        // A wedged promise would leave the row dead and orphan the blank tab.
        const timed = new Promise((_res, reject) =>
            setTimeout(() => reject(new Error('doc-fetch-timeout')), DOC_FETCH_BUDGET_MS));
        // Wait for a Firebase session before reading (AUTH_AND_SESSIONS.md → "The two-phase load (E1)"), or the read is
        // refused. BOUNDED: pages that sign in in place leave `sessionReady` UNRESOLVED until then. After it, read
        // anyway: a visitor with no session is refused straight into the fallback.
        const authOrSoon = Promise.race([authReady, new Promise(r => setTimeout(r, DOC_AUTH_WAIT_MS))]);
        // The short-lived url is requested ALONGSIDE the read and never rejects (document-url.js). It races the SAME
        // budget, or a token refresh on a weak signal holds the blank tab far past it. Out of time, the stored url
        // opens.
        const signedP = Promise.race([
            authOrSoon.then(() => fetchSignedDocumentUrl(/** @type {any} */ (docId))),
            new Promise(r => setTimeout(() => r(null), DOC_FETCH_BUDGET_MS)),
        ]);
        Promise.race([authOrSoon.then(() => fetchFn()), timed]).then(/** @param {any} data */ async data => {
            // Keep what this read learned of the latest issue (newsletter-recency.js, doc-dates.js).
            if (docId === 'newsletter') recordLatestNewsletter(data?.date ?? null);
            if (docId === 'circular') recordDocDate('circular', data?.date ?? null);
            if (docId === 'huddle') {
                recordDocDate('huddle', data ? huddleForDate(data.date, data.uploadedAt, data.uploadedBy) : null);
                recordHuddleForm(data);
                // A HUDDLE THE APP CONVERTED IS READ IN THE APP, never as a file: the latest has changed since this
                // device last heard it was one.
                if (typeof data?.htmlContent === 'string' && data.htmlContent.trim()) {
                    if (newTab) newTab.close();
                    _handOverToViewer();
                    return;
                }
            }
            const url = data?.storageUrl;
            const safeUrl = isSafeStorageUrl(url) ? url : null;
            if (safeUrl) {
                // Awaiting is safe HERE, inside a click, because `newTab` was opened ON the gesture. `docId` is the
                // KIND the endpoint takes; a null is ordinary (no IAM grant, lapsed claim, timeout), and the stored url
                // is used.
                const signed = await signedP;
                const open = resolveDocumentOpenUrl({ signed, stored: safeUrl, fileType: data.fileType, storagePath: data.storagePath });
                // Unreachable while `safeUrl` is non-null, but this hands a url to window.open, so it fails closed.
                if (!open) { if (newTab) newTab.close(); return _docFailureFallback(triggerEl); }
                const openUrl = open.url;
                if (newTab) {
                    // Count it (anonymous, admin-excluded). The viewer's Open button counts the other.
                    recordOpen(docId, _usageId);
                    // This page stays, so close with a real history.back(), or a dead entry swallows the next Back…
                    newTab.location.href = openUrl;
                    // …but ONLY if this drawer is still the open surface, and no other row's answer is owed to it.
                    if (_fetching.size === 1 && isPanelOpen() && panel.isConnected !== false) closePanel();
                } else {
                    // NO TAB CAME BACK — a popup blocker, or a home-screen app on iOS. Navigating THIS page would leave
                    // an installed app on a bare PDF with no way back.
                    _handOverToViewer();
                }
            } else {
                if (newTab) newTab.close();
                // An uploaded document this app will not open is not "none uploaded yet".
                _docFailureFallback(triggerEl, data ? `The latest ${triggerEl.dataset.infoTitle} can’t be opened — please tell the admin.` : undefined);
            }
        }).catch((/** @type {any} */ err) => {
            if (newTab) newTab.close();
            // AN ACCESS REFUSAL IS NOT A CONNECTION FAULT: the gate answers a page that knows it has no access; this is
            // the SERVER refusing one that thought it had.
            _docFailureFallback(triggerEl, isAccessFailure(err)
                ? 'Couldn’t open — your sign-in may have ended. Sign in again to read it.'
                : 'Couldn’t connect — check your connection and try again.');
        }).finally(() => {
            triggerEl.classList.remove('nav-panel-link--loading');
            triggerEl.removeAttribute('aria-busy');
            _fetching.delete(docId);
        });
    }

    return _openLatestDoc;
}
