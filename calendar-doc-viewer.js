// @ts-check
/**
 * calendar-doc-viewer.js — in-app viewer for the Weekly Retail Circular and the Marylebone Newsletter on index.html.
 *
 * Owns: the #docViewer lightbox, opened from a #circular / #newsletter deep link: a notification tap
 * (.claude/rules/notifications.md), or the drawer handing over when no new tab came back (nav-latest-doc.js).
 * Does NOT own: the Huddle viewer (calendar-huddle-viewer.js), uploads (operations-app.js), or the drawer links
 * (nav-latest-doc.js opens these in a new tab).
 *
 * An explicit "Open" button, never window.open() at open time: a notification tap carries no user activation, so
 * opening the file directly would be pop-up-blocked or knock the PWA out of standalone. Tapping the button IS a
 * gesture, so the file opens as a Custom Tab over the intact app. A PDF opens by its own URL; a Word document would
 * download, so it goes through Microsoft's Office Online viewer (officeViewerUrl).
 */
import { createLightbox, registerPopInterceptor } from './overlay.js';
import { lockCardId } from './calendar-lock-slot.js';
import { savedCopyNote, signInButton, takeCarriedTap, carryTapAcrossUnload, consumeHashEntry } from './doc-viewer-common.js';
import { getLatestCircular, getLatestNewsletter, isSafeStorageUrl, resolveDocumentOpenUrl, fetchSignedDocumentUrl } from './firebase-client.js';
import { recordOpen } from './usage-reporter.js';
import { startDocTiming, NO_DOC_TIMING } from './perf-reporter.js';
import { getSession } from './session.js';
import { recordLatestNewsletter } from './newsletter-recency.js';
import { recordDocDate } from './doc-dates.js';
import { NAV_INFORMATION } from './nav-destinations.js';

/**
 * The documents this viewer opens (the Huddle has its own): each one's read, with its name, emoji and "none yet" words
 * from the drawer's list, by id.
 * @type {Record<string, { emoji: string, label: string, fetch: () => Promise<any>, empty: string }>}
 */
const DOCS = Object.fromEntries(Object.entries({ circular: getLatestCircular, newsletter: getLatestNewsletter }).map(([id, fetch]) => {
    const row = /** @type {typeof NAV_INFORMATION[number]} */ (NAV_INFORMATION.find(d => d.id === id));
    return [id, { emoji: row.icon, label: row.label, fetch, empty: row.body }];
}));

/**
 * A document that IS uploaded but whose link this app will not open (`isSafeStorageUrl`). Never worded as `empty`,
 * which tells the reader there is nothing to read and hides a broken link from the admin.
 * @param {{ label: string }} d
 */
const unopenableText = (d) => `The latest ${d.label} can’t be opened — please tell the admin.`;

/** Wait this long for a session, then read regardless: the reader is watching a "Loading…" panel. */
const DOC_AUTH_WAIT_MS = 2000;
/** Total deadline for the whole open, as the nav-drawer document path has. */
const DOC_FETCH_TIMEOUT_MS = 8000;

/** A tap the LOCK was holding when the page unloaded (carried by doc-viewer-common.js). Read and written only here. */
const HELD_DOC_KEY = 'myb_held_doc_tap';

/**
 * Take the held document tap this tab's last unload left, if it is recent enough and names a document.
 * @returns {string|null} 'circular' | 'newsletter'
 */
function _takeHeldDoc() {
    const key = takeCarriedTap(HELD_DOC_KEY);
    return key !== null && Object.hasOwn(DOCS, key) ? key : null;
}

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
 *   docAccess — THE DOCUMENT GATE (calendar-doc-access.js). A tap while it is shut shows what to do and issues NO
 *   read, cached or live. The tap is remembered and finished when access arrives, in place or across the reload a
 *   sign-in makes on a page granted before (calendar-access.js → `finishSignIn`). Defaults to always-open.
 *   authReady — resolves once a Firebase session exists; awaited before the read (AUTH_AND_SESSIONS.md → "The
 *   two-phase load (E1)"). Defaults to already-resolved.
 *   accessDecided — settles at the Calendar's first ANSWER on access: a grant, or a refusal. Until then a shut gate
 *   says the roster hasn't opened yet, not "sign in": a signed-in member's identity takes a moment to restore. NO ANSWER never settles
 *   it (CALENDAR_DATA.md 11), so put no time limit on it here: one would tell a member whose decision is merely slow
 *   to sign in.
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
    /**
     * The document a locked tap asked for — finished by the grant. It SURVIVES a close on purpose: the locked message
     * sits over the sign-in card, so closing it is the only way to reach the form. A tap closed while it was
     * still waiting for an answer is given up (`onClose`).
     *  @type {string|null}
     */
    let _pendingKey = null;
    /** Whether the held tap was the notification that opened the app: its open is then timed from the load. */
    let _pendingFromLoad = false;
    /** Whether access has been ANSWERED — see `accessDecided`. */
    let _decided = false;
    let _waitingSeq = -1;
    /** A tap the sign-in's reload carried, while it waits on the decision — see "A CARRIED TAP" below. @type {string|null} */
    let _carried = null;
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
        // Bumping the seq suppresses every late DOM write and focus move. A tap held after the reader was told what
        // unlocks it is kept (`_pendingKey`); closed before access was decided, it is NOT: that was "not now", and the
        // grant would re-open the viewer over whatever they had gone back to. The Huddle viewer does the same.
        onClose: () => {
            if (!_decided && _waitingSeq === _openSeq) _pendingKey = null;
            _openSeq++; _viewing = null;
            _timing.closed();   // closed before the button came: a reader who gave up
        },
        afterClose: () => { overlay.style.zIndex = ''; },
    });
    /** The document on screen, read under access — so a lock can take it down. @type {string|null} */
    let _viewing = null;
    /** This open's App Speed timing (perf-reporter.js → `startDocTiming`): settled once, and cancelled by a newer tap,
     *  a lock, or nothing to show.
     *  @type {import('./perf-reporter.js').DocTiming} */
    let _timing = NO_DOC_TIMING;

    // THE GRANT FINISHES A TAP THE LOCK HELD BACK.
    docAccess.onChange((open) => {
        // A LOCK WHILE A DOCUMENT IS OPEN OR LOADING: invalidate the read in flight, so it cannot render an "Open"
        // button for a reader no longer entitled to it, and say what unlocks it.
        if (!open && _viewing) {
            _openSeq++;
            _timing.cancel();
            showLocked(DOCS[_viewing]);
            _pendingKey = _viewing;   // …and the sign-in it asks for finishes the open, as for a locked tap
            _viewing = null;
            return;
        }
        if (!open || !_pendingKey) return;
        const key = _pendingKey, fromLoad = _pendingFromLoad; _pendingKey = null; _pendingFromLoad = false;
        openDoc(key, { fromLoad });
    });

    // A TAP THE LOCK HELD SURVIVES A RELOAD: a sign-in on a Calendar granted before still reloads (`finishSignIn`), and
    // the hash was consumed at the tap. So it is written down as the page unloads and taken back at the foot of this
    // function. Only a tap the LOCK holds has a key. calendar-huddle-viewer.js has the same pair.
    carryTapAcrossUnload(HELD_DOC_KEY, () => _pendingKey);

    /** Say a message (no markup) in the status line, and take down any button the body held.
     *  @param {string} text @param {string} cls */
    function showMessage(text, cls) {
        for (const el of [...bodyEl.children]) if (el !== statusEl) el.remove();
        statusEl.className = cls;
        statusEl.textContent = text;
    }
    /** What unlocks it, and the way there. @param {{ label: string }} d */
    function showLocked(d) {
        showMessage(`Sign in to read the ${d.label}.`, 'doc-viewer-empty');
        bodyEl.appendChild(signInButton('doc-open-btn', () => lb.close()));
    }

    /** @param {string} key 'circular' | 'newsletter' @param {{ fromLoad?: boolean }} [opts] fromLoad — time it from the
     *  start of the load, the wait a reader who opened the app from a notification had */
    async function openDoc(key, { fromLoad = false } = {}) {
        const d = DOCS[key];
        if (!d) return;
        _timing.cancel();   // a newer tap supersedes whatever the last one was waiting for
        _carried = null;   // any open, the grant's included, is no longer a carried tap waiting on the decision
        const seq = ++_openSeq;
        // The emoji is decoration: this title NAMES the dialog (aria-labelledby).
        const glyph = document.createElement('span');
        glyph.setAttribute('aria-hidden', 'true');
        glyph.textContent = `${d.emoji} `;
        titleEl.textContent = '';
        titleEl.append(glyph, d.label);
        // LOCKED: no read is attempted, not even from the cache, which the rules cannot see.
        if (!docAccess.has()) {
            _pendingKey = key; _pendingFromLoad = fromLoad;
            if (_decided || lockCardId() === 'calendarLock') showLocked(d);   // …or they went to the sign-in card themselves
            else { _waitingSeq = seq; showMessage(`Your roster hasn’t opened yet. The ${d.label} will open here when it does.`, 'doc-viewer-empty'); }   // not "Loading…": with no signal it has no end
            lb.open();
            return;
        }
        _pendingKey = null; _pendingFromLoad = false;   // an unlocked open supersedes anything a lock held back
        _viewing = key;
        const timing = _timing = startDocTiming(key, getSession()?.name ?? null, { fromLoad });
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
                    showMessage(unopenableText(d), 'doc-viewer-error'); return;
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
                    // Resolved AT THE TAP: on a viewer left open the signed url has lapsed. One near its expiry is
                    // passed over for the stored one, which never lapses.
                    const open = resolveDocumentOpenUrl({ signed, stored: doc.storageUrl, fileType: doc.fileType, storagePath: doc.storagePath });
                    if (open) window.open(open.url, '_blank', 'noopener');
                });
                bodyEl.appendChild(btn);
                btn.focus();
                timing.shown();
            } else {
                timing.cancel();
                // None uploaded, or one whose link this app will not open: two different sentences.
                if (doc) showMessage(unopenableText(d), 'doc-viewer-error');
                else showMessage(d.empty, 'doc-viewer-empty');
            }
        } catch (err) {
            if (seq !== _openSeq) return;   // superseded — leave the newer tap's content alone
            console.warn(`[DocViewer] ${key} fetch failed:`, err);
            timing.failed();
            // A RETRY CONTROL, not just text: "try again" with nothing to press is a dead end.
            showMessage(`Couldn’t load the ${d.label}.`, 'doc-viewer-error');
            const againBtn = document.createElement('button');
            againBtn.type = 'button';
            againBtn.className = 'doc-open-btn';
            againBtn.textContent = 'Try again';
            // FOCUS TO THE PANEL FIRST: the retry removes this button, and focus on a removed node falls to the page.
            // The panel (`tabindex="-1"`, createLightbox) keeps it in the dialog until the result takes it.
            againBtn.addEventListener('click', () => { content?.focus({ preventScroll: true }); openDoc(key); });
            bodyEl.appendChild(againBtn);
            againBtn.focus();
        }
    }

    // A TAP IS NOT A BACK PRESS, AND LEAVES NO DEAD ENTRY. A hash navigation fires `popstate` before `hashchange`, and
    // overlay.js reads every popstate as Android Back, so a document tap would close whatever was open. Claimed here,
    // it closes nothing, and `consumeHashEntry` (doc-viewer-common.js has the argument) takes the tap's own entry off.
    registerPopInterceptor(() => /^#(circular|newsletter)$/.test(window.location.hash));

    // A cold open loads on the hash, its own entry, so the hash is rewritten in place. A hash-only navigation of an
    // open page fires hashchange, and the tap's own entry is taken off again.
    /** @returns {boolean} whether the page loaded on a document hash */
    function handleColdHash() {
        const key = window.location.hash.slice(1);
        if (key !== 'circular' && key !== 'newsletter') return false;
        // A manual reload or Back must not re-open the viewer.
        history.replaceState(null, '', window.location.pathname + window.location.search);
        openDoc(key, { fromLoad: true });
        return true;
    }
    function handleHash() {
        const key = window.location.hash.slice(1);
        if (key !== 'circular' && key !== 'newsletter') return;
        consumeHashEntry(() => openDoc(key));
    }
    // A CARRIED TAP IS FOR THE SIGN-IN'S RELOAD ALONE. `pagehide` cannot tell `finishSignIn`'s reload from a manual
    // one, so the record is written on every unload while the lock holds a tap; the NEXT load tells them apart. After
    // a sign-in it is granted, and the grant opens the document (`onChange`); still locked, the tap is dropped without
    // a word. So a carried tap is HELD, not shown, until the decision. A tap made on THIS load, still waiting
    // when the answer comes, now says what unlocks it.
    Promise.resolve(accessDecided).catch(() => {}).then(() => {
        _decided = true;
        if (_carried && _pendingKey === _carried && !docAccess.has()) _pendingKey = null;   // not a sign-in's reload
        _carried = null;
        const d = _pendingKey ? DOCS[_pendingKey] : null;
        if (d && !docAccess.has() && _waitingSeq === _openSeq) showLocked(d);
    });
    const held = _takeHeldDoc();
    if (!handleColdHash() && held) {
        if (docAccess.has()) openDoc(held);
        else { _pendingKey = held; _carried = held; }   // the grant opens it; the decision drops it otherwise
    }
    window.addEventListener('hashchange', handleHash);
}
