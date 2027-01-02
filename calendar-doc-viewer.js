// @ts-check
/**
 * calendar-doc-viewer.js — in-app viewer for the Weekly Retail Circular and the Marylebone Newsletter on index.html.
 *
 * Owns: the #docViewer lightbox, opened from a #circular / #newsletter deep link: a notification tap
 * (.claude/rules/notifications.md), or the drawer handing over when no new tab came back (nav-latest-doc.js).
 * Does NOT own: the tap that opens it, until the documents are open (calendar-doc-tap.js); the Huddle viewer
 * (calendar-huddle-viewer.js), uploads (operations-app.js), or the drawer links (nav-latest-doc.js opens these in a new tab).
 *
 * An explicit "Open" button, never window.open() at open time: a notification tap carries no user activation, so
 * opening the file directly would be pop-up-blocked or knock the PWA out of standalone. Tapping the button IS a
 * gesture, so the file opens as a Custom Tab over the intact app. A PDF opens by its own URL; a Word document would
 * download, so it goes through Microsoft's Office Online viewer (officeViewerUrl).
 */
import { createLightbox } from './overlay.js';
import { followDocTaps } from './calendar-doc-tap.js';
import { savedCopyNote, signInButton, openDocFile, docWords } from './doc-viewer-common.js';
import { getLatestCircular, getLatestNewsletter, isSafeStorageUrl, resolveDocumentOpenUrl, fetchSignedDocumentUrl } from './firebase-client.js';
import { recordOpen } from './usage-reporter.js';
import { getSession } from './session.js';
import { recordLatestNewsletter } from './newsletter-recency.js';
import { recordDocDate } from './doc-dates.js';
import { NAV_INFORMATION } from './nav-destinations.js';

/**
 * The documents this viewer opens (the Huddle has its own): each one's read, with its name, emoji and "none yet" words
 * from the drawer's list, by id.
 * @type {Record<string, { emoji: string, label: string, fetch: () => Promise<any>, empty: string } & ReturnType<typeof docWords>>}
 */
const DOCS = Object.fromEntries(Object.entries({ circular: getLatestCircular, newsletter: getLatestNewsletter }).map(([id, fetch]) => {
    const row = /** @type {typeof NAV_INFORMATION[number]} */ (NAV_INFORMATION.find(d => d.id === id));
    return [id, { ...docWords(row.label), emoji: row.icon, label: row.label, fetch, empty: row.body }];
}));

/** Wait this long for a session, then read regardless: the reader is watching a "Loading…" panel. */
const DOC_AUTH_WAIT_MS = 2000;
/** Total deadline for the whole open, as the nav-drawer document path has. */
const DOC_FETCH_TIMEOUT_MS = 8000;

/**
 * WHAT A READ SAID IS KEPT, even by a read a newer tap has superseded: the ☰ menu's Newsletter and Circular rows
 * follow the latest date (newsletter-recency.js, doc-dates.js). Only a read that ANSWERED is kept (a null is the
 * server's "none"); one that failed changes nothing.
 * @param {string} key
 * @returns {(doc: any) => any} passes the document through
 */
const _keepLatest = (key) => (doc) => {
    if (key === 'newsletter') recordLatestNewsletter(doc?.date ?? null);
    else if (key === 'circular') recordDocDate('circular', doc?.date ?? null);
    return doc;
};

/**
 * `p`, or `ms` from now, whichever comes first. The losing timer is CLEARED once `p` settles, on a side branch attached
 * AFTER the race, so the race's own reaction to `p` still runs first.
 * @param {Promise<any>} p
 * @param {number} ms
 */
function _orAfter(p, ms) {
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let timer;
    const raced = Promise.race([p, new Promise(r => { timer = setTimeout(r, ms); })]);
    Promise.resolve(p).then(() => clearTimeout(timer), () => clearTimeout(timer));
    return raced;
}

/**
 * Wire up the document viewer and open it if the page loaded on a #circular/#newsletter deep link.
 * @param {{ authReady?: Promise<any>, accessDecided?: Promise<any>, docAccess?: { has: () => boolean, onChange: (fn: (open: boolean) => void) => (() => void) } }} [deps]
 *   docAccess — THE DOCUMENT GATE (calendar-doc-access.js). While it is shut NO read is issued, cached or live; what a tap is told
 *   then, and what finishes it, is calendar-doc-tap.js's. Defaults to always-open.
 *   authReady — resolves once a Firebase session exists; awaited before the read (AUTH_AND_SESSIONS.md → "The
 *   two-phase load (E1)"). Defaults to already-resolved.
 *   accessDecided — settles at the Calendar's first ANSWER on access (calendar-doc-tap.js).
 */
export function initDocViewer({ authReady = /** @type {Promise<any>} */ (Promise.resolve()), accessDecided = /** @type {Promise<any>} */ (Promise.resolve()), docAccess = { has: () => true, onChange: () => () => {} } } = {}) {
    const overlay  = /** @type {HTMLElement|null} */ (document.getElementById('docViewer'));
    const content  = /** @type {HTMLElement|null} */ (document.getElementById('docViewerContent'));
    if (!overlay || !content) return;
    const titleEl  = /** @type {HTMLElement} */ (document.getElementById('docViewerTitle'));
    const bodyEl   = /** @type {HTMLElement} */ (document.getElementById('docViewerBody'));
    const closeBtn = /** @type {HTMLElement} */ (document.getElementById('docViewerClose'));
    // THE OUTCOME IS SPOKEN: every message goes into ONE status line that stays in the body (index.html), so a change
    // from "Loading…" is announced. A button follows it, where focus already takes the reader.
    const statusEl = /** @type {HTMLElement} */ (document.getElementById('docViewerStatus'));

    // Discards a superseded fetch: of two rapid taps, the first resolving LAST would write its "Open" button under
    // the second's title. CLOSING THE VIEWER BUMPS IT TOO, or a late answer would add a button to the hidden dialog
    // and drag focus into it. Declared ABOVE createLightbox so onClose can reach it.
    let _openSeq = 0;
    const lb = createLightbox({
        overlay, content, closeBtn,
        // OPENED OVER THE HUDDLE VIEWER, IT IS DRAWN OVER IT. The Huddle viewer is in a higher band (`--z-notice`) and
        // a document tap does not close it, so this one would sit UNDERNEATH while being the top of the overlay
        // stack: the tap seeming to do nothing, and Escape and Tab going to a dialog nobody could see. Raised for
        // that open only.
        onOpen: () => {
            const huddleUp = !!document.getElementById('huddleViewer')?.classList.contains('visible');
            overlay.style.zIndex = huddleUp ? 'calc(var(--z-notice) + 1)' : '';
        },
        // Bumping the seq suppresses every late DOM write and focus move.
        onClose: () => { _openSeq++; _viewing = null; _taps.closed(); },
        afterClose: () => { overlay.style.zIndex = ''; },
    });
    /** The document on screen, read under access — so a lock can take it down. @type {string|null} */
    let _viewing = null;

    /** Say a message (no markup) in the status line, and take down any button the body held.
     *  @param {string} text @param {string} cls */
    function showMessage(text, cls) {
        for (const el of [...bodyEl.children]) if (el !== statusEl) el.remove();
        statusEl.className = cls;
        statusEl.textContent = text;
    }
    /** @param {{ emoji: string, label: string }} d */
    function paintTitle(d) {
        // The emoji is decoration: this title NAMES the dialog (aria-labelledby).
        const glyph = document.createElement('span');
        glyph.setAttribute('aria-hidden', 'true');
        glyph.textContent = `${d.emoji} `;
        titleEl.textContent = '';
        titleEl.append(glyph, d.label);
    }
    /** What a tap is told while the documents are shut (calendar-doc-tap.js). @param {string} key @param {'locked'|'waiting'} why */
    function showShut(key, why) {
        const takenDown = _viewing !== null;
        _openSeq++; _viewing = null;
        paintTitle(DOCS[key]);
        showMessage(DOCS[key][why], 'doc-viewer-empty');
        const signIn = why === 'locked' ? signInButton('doc-open-btn', () => lb.close()) : null;
        if (signIn) bodyEl.appendChild(signIn);
        lb.open();
        if (takenDown) (signIn ?? content)?.focus({ preventScroll: true });   // a lock took the document's own button, and the keyboard with it
    }

    /** @param {string} key 'circular' | 'newsletter' @param {import('./perf-reporter.js').DocTiming} timing */
    async function openDoc(key, timing) {
        const d = DOCS[key];
        const seq = ++_openSeq;
        paintTitle(d);
        _viewing = key;
        showMessage('Loading…', 'doc-viewer-loading');
        lb.open();
        try {
            // BOUNDED: with no limit, a stalled connection leaves "Loading…" up for ever with no failure announced.
            // Reads DO require access (firestore.rules), so one without a session fails into the catch below, which
            // offers a retry.
            const authOrSoon = _orAfter(authReady, DOC_AUTH_WAIT_MS);
            // The short-lived url is requested ALONGSIDE the document read, saving a round trip: the server picks the
            // latest document itself. Its promise never rejects (document-url.js), so it cannot fail the read.
            const signedP = authOrSoon.then(() => (seq === _openSeq ? fetchSignedDocumentUrl(/** @type {any} */ (key)) : null));
            /** @type {ReturnType<typeof setTimeout>|undefined} */ let fetchTimer;
            /** @type {any} */ let doc;
            try {
                doc = await Promise.race([
                    authOrSoon.then(() => (seq === _openSeq ? d.fetch().then(_keepLatest(key)) : null)),
                    new Promise((_, reject) => {
                        fetchTimer = setTimeout(() => reject(new Error('doc-fetch-timeout')), DOC_FETCH_TIMEOUT_MS);
                    }),
                ]);
            } finally {
                clearTimeout(fetchTimer);
            }
            if (seq !== _openSeq) return;   // a newer tap superseded this one — don't clobber its content
            if (doc && isSafeStorageUrl(doc.storageUrl)) {
                // MINTED HERE, NOT IN THE CLICK HANDLER. The click below must stay SYNCHRONOUS: awaiting inside it
                // spends the user gesture, and `window.open` without one is pop-up-blocked and knocks the PWA out of
                // standalone. A null is ORDINARY (no IAM grant, a lapsed claim, a timeout): resolveDocumentOpenUrl
                // then uses the stored url.
                const signed = await signedP;
                if (seq !== _openSeq) return;   // a newer tap superseded this one while we waited
                if (!resolveDocumentOpenUrl({ signed, stored: doc.storageUrl, fileType: doc.fileType, storagePath: doc.storagePath })) {
                    timing.cancel();
                    showMessage(d.unopenable, 'doc-viewer-error'); return;
                }
                showMessage('', 'doc-viewer-loading');   // the button speaks for itself, and takes focus
                // A COPY THIS DEVICE COULD NOT CHECK IS LABELLED: offline, the read answers from the cache, and an
                // older issue would pass as "the latest" (`savedCopyNote`; CALENDAR_DATA.md 18).
                if (doc.fromCache) bodyEl.appendChild(savedCopyNote());
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'doc-open-btn';
                const icon = document.createElement('span');
                icon.setAttribute('aria-hidden', 'true');   // decoration: the button is named "Open <document>"
                icon.textContent = '📄';
                btn.append(icon, ` Open ${d.label}`);
                // Counted at the tap, not on viewer open, so the count means the document was actually opened.
                btn.addEventListener('click', () => {
                    // The SIGNED-IN member, never the selected one: on the station PC the selection is whichever row
                    // was picked last, and excluding on it drops staff opens and counts the admin's own.
                    recordOpen(key, getSession()?.name ?? null);
                    openDocFile(doc, signed);
                });
                bodyEl.appendChild(btn);
                btn.focus();
                timing.shown();
            } else {
                timing.cancel();
                // None uploaded, or one whose link this app will not open: two different sentences.
                if (doc) showMessage(d.unopenable, 'doc-viewer-error');
                else showMessage(d.empty, 'doc-viewer-empty');
            }
        } catch (err) {
            if (seq !== _openSeq) return;   // superseded — leave the newer tap's content alone
            console.warn(`[DocViewer] ${key} fetch failed:`, err);
            timing.failed();
            // A RETRY CONTROL, not just text: "try again" with nothing to press is a dead end.
            showMessage(d.failed, 'doc-viewer-error');
            const againBtn = document.createElement('button');
            againBtn.type = 'button';
            againBtn.className = 'doc-open-btn';
            againBtn.textContent = 'Try again';
            // FOCUS TO THE PANEL FIRST: the retry removes this button, and focus on a removed node falls to the page.
            // The panel (`tabindex="-1"`, createLightbox) keeps it in the dialog until the result takes it.
            againBtn.addEventListener('click', () => { content?.focus({ preventScroll: true }); _taps.again(key); });
            bodyEl.appendChild(againBtn);
            againBtn.focus();
        }
    }

    const _taps = followDocTaps({ docs: Object.keys(DOCS), heldKey: 'myb_held_doc_tap', docAccess, accessDecided,
        viewer: { open: (key, { timing }) => openDoc(key, timing), say: showShut,
            // A lock while a document is open or loading: the message moves the seq on, so the read in flight cannot draw an "Open" button for a
            // reader no longer entitled to it.
            showing: () => (_viewing ? { doc: _viewing, counted: false, up: true } : null) } });
}
