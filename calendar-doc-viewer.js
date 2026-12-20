// @ts-check
/**
 * calendar-doc-viewer.js — in-app viewer for the Weekly Retail Circular and the Marylebone Newsletter on index.html.
 *
 * Owns: the #docViewer lightbox, opened from a #circular / #newsletter deep link — a notification tap
 * (.claude/rules/notifications.md; the onCircularCreated / onNewsletterCreated Cloud Function triggers), or
 * the drawer handing over when no new tab came back (nav-latest-doc.js).
 * Does NOT own: the Huddle viewer (calendar-huddle-viewer.js — its own full-bleed panel and DOCX
 * inline-render path), uploads (operations-app.js), or the nav-drawer links (nav-latest-doc.js opens these in a new tab).
 *
 * The viewer shows an explicit "Open" button rather than rendering inline or calling window.open() at open
 * time: a notification tap carries no user activation, so opening the file directly would be pop-up-blocked /
 * would knock the PWA out of standalone. Tapping the button IS a real gesture, so it opens the file as a
 * Custom Tab over the intact app. A PDF opens by its own URL; a Word (.docx) document would download, so it
 * goes through Microsoft's Office Online viewer (officeViewerUrl), which renders it with images.
 */
import { createLightbox, registerPopInterceptor } from './overlay.js';
import { savedCopyNote, takeCarriedTap, carryTapAcrossUnload, consumeHashEntry } from './doc-viewer-common.js';
import { getLatestCircular, getLatestNewsletter, isSafeStorageUrl, resolveDocumentOpenUrl, fetchSignedDocumentUrl } from './firebase-client.js';
import { recordOpen } from './usage-reporter.js';
import { startDocTiming, NO_DOC_TIMING } from './perf-reporter.js';
import { getSession } from './session.js';
import { recordLatestNewsletter } from './newsletter-recency.js';
import { recordDocDate } from './doc-dates.js';

/**
 * Per-document config. The emoji matches each feature's in-app icon (nav drawer /
 * Operations card) and its push-notification emoji — the same identity everywhere.
 * @type {Record<string, { emoji: string, label: string, fetch: () => Promise<any>, empty: string }>}
 */
const DOCS = {
    circular:   { emoji: '📰',  label: 'Weekly Retail Circular', fetch: getLatestCircular,
                  empty: 'No Weekly Retail Circular has been uploaded yet — a new one usually arrives on a Friday.' },
    newsletter: { emoji: '🗞️', label: 'Marylebone Newsletter',  fetch: getLatestNewsletter,
                  empty: 'No Marylebone Newsletter has been uploaded yet.' },
};

/**
 * A document that IS uploaded but whose link this app will not open (`isSafeStorageUrl`) — never worded as
 * `empty` ("No … has been uploaded yet"), which sends the reader away believing there is nothing to read and
 * leaves the admin unaware of a broken link.
 * @param {{ label: string }} d
 */
const unopenableText = (d) => `The latest ${d.label} can’t be opened — please tell the admin.`;

/** Wait a moment for a session before reading, then read regardless — the user just tapped a
 *  notification and is watching a "Loading…" panel. */
const DOC_AUTH_WAIT_MS = 2000;
/** Total deadline for the whole open, mirroring the nav-drawer document path's 8s race. */
const DOC_FETCH_TIMEOUT_MS = 8000;

/** A tap the LOCK was holding when the page unloaded (doc-viewer-common.js carries it; the record holds the
 *  document's key). `myb_held_doc_tap` is read and written only here. */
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
 * WHAT A READ SAID IS KEPT, even by a read a newer tap has superseded: the ☰ menu's Newsletter row follows
 * the latest issue's date (newsletter-recency.js) and its Circular row shows the latest Circular's
 * (doc-dates.js), which the Calendar asks once a load — and not at all before access, on a page a
 * notification opened on a sign-in card. Only a read that ANSWERED is kept (a null is the server's "none");
 * one that failed changes nothing.
 * @param {string} key
 * @returns {(doc: any) => any} passes the document through
 */
const _keepLatest = (key) => (doc) => {
    if (key === 'newsletter') recordLatestNewsletter(doc?.date ?? null);
    else if (key === 'circular') recordDocDate('circular', doc?.date ?? null);
    return doc;
};

/**
 * `p`, or `ms` from now, whichever comes first. The losing timer is CLEARED once `p` settles — left armed,
 * every open kept a 2s timer alive for nothing, and held the test runner open as long. The clear is a side
 * branch attached AFTER the race, so the race's own reaction to `p` still runs first and settles on the same tick.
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
 *   docAccess — THE DOCUMENT GATE (v23.17, calendar-doc-access.js). A tap while it is shut shows
 *   what to do and issues NO read, cached or live; the tap is remembered and finished when access
 *   arrives, so a notification deep link that landed on a sign-in card still opens the document once
 *   the member signs in — in place, or across the reload a sign-in still makes on a page granted
 *   before (calendar-access.js → `finishSignIn`), which carries it.
 *   Defaults to always-open. authReady — resolves once a Firebase session exists.
 *   Awaited before the document read (AUTH_AND_SESSIONS.md → "The two-phase load (E1)"). Defaults to already-resolved.
 *   accessDecided — settles at the Calendar's first ANSWER on access: a grant, or a refusal. This viewer
 *   is wired BEFORE that answer, so a cold deep link finds the gate shut only because nothing is
 *   answered yet; until this settles a shut gate reads "Loading…", not "sign in", which told
 *   a signed-in member to sign in for the second their identity took to restore. NO ANSWER never settles
 *   it (CALENDAR_DATA.md 11: the no-connection card is the message, and the grant finishes the tap), so this
 *   viewer puts no time limit of its own on it — the 8 s one it had told a member whose decision took its full
 *   10.5 s to sign in (calendar audit 1-1, 18 Dec 2026).
 */
export function initDocViewer({ authReady = /** @type {Promise<any>} */ (Promise.resolve()), accessDecided = /** @type {Promise<any>} */ (Promise.resolve()), docAccess = { has: () => true, onChange: () => () => {} } } = {}) {
    const overlay  = /** @type {HTMLElement|null} */ (document.getElementById('docViewer'));
    const content  = /** @type {HTMLElement|null} */ (document.getElementById('docViewerContent'));
    if (!overlay || !content) return;
    // Cast the inner elements (they exist in index.html markup) so type-narrowing
    // holds inside the nested closures below — matches calendar-huddle-viewer.js.
    const titleEl  = /** @type {HTMLElement} */ (document.getElementById('docViewerTitle'));
    const bodyEl   = /** @type {HTMLElement} */ (document.getElementById('docViewerBody'));
    const closeBtn = /** @type {HTMLElement} */ (document.getElementById('docViewerClose'));
    // ── THE OUTCOME IS SPOKEN ─────────────────────────────────────────
    // Every message goes into ONE status line that stays in the body (index.html), so a change from
    // "Loading…" to the outcome is announced (with no focus move or live region, a screen reader heard the
    // dialog open and then nothing); a button follows it in the body, where focus already takes the reader.
    const statusEl = /** @type {HTMLElement} */ (document.getElementById('docViewerStatus'));

    // Discards a superseded fetch: two rapid taps (#circular then #newsletter) each set the title
    // synchronously then await their fetch, and the first resolving LAST would write its "Open" button under
    // the second's title. Only the latest tap wins.
    // CLOSING THE VIEWER BUMPS IT TOO: dismissal says "this open is no longer wanted" as a newer tap does.
    // Otherwise a late resolve/reject appends a button into the hidden dialog and focuses it — dragging a
    // keyboard or screen-reader user's focus out of where the lightbox restored it, into content not on
    // screen. Declared ABOVE createLightbox so onClose can reach it.
    let _openSeq = 0;
    /**
     * The document a locked tap asked for — finished by the grant. It SURVIVES a close on purpose: the locked
     * message sits over the sign-in card, so closing it is the only way to reach the form, and the reader who
     * then signs in wants the document they tapped. A tap closed while it still said "Loading…" (nothing
     * asked of them yet) is given up (`onClose`).
     *  @type {string|null}
     */
    let _pendingKey = null;
    /** Whether the held tap was the notification that opened the app: the grant's open is then timed from the load,
     *  as the Huddle's is — a cold load is never granted yet, so every such open went through the lock. */
    let _pendingFromLoad = false;
    /** Whether access has been ANSWERED — see `accessDecided`. Not bounded: while there is no answer a tap
     *  waits on "Loading…" for the grant, never told to sign in. */
    let _decided = false;
    let _waitingSeq = -1;
    /** A tap the sign-in's reload carried, while it waits on the decision — see "A CARRIED TAP" below. @type {string|null} */
    let _carried = null;
    /** @param {{ label: string }} d */
    const lockedText = (d) => `Sign in to read the ${d.label}.`;

    const lb = createLightbox({
        overlay, content, closeBtn,
        // ── OPENED OVER THE HUDDLE VIEWER, IT IS DRAWN OVER IT ──────
        // The Huddle viewer is a full-bleed panel in the notice band (index.css, `--z-notice`); this is an
        // ordinary lightbox in the band below it. A document tap does not close the Huddle (the tap is not a
        // Back press — the interceptor below), so opened while it is up this one would sit UNDERNEATH it
        // while being the top of the overlay stack: the tap seeming to do nothing, and Escape and Tab going
        // to a dialog nobody could see. Raised for that open only; the other way round, the Huddle viewer is
        // already drawn over this.
        onOpen: () => {
            const huddleUp = !!document.getElementById('huddleViewer')?.classList.contains('visible');
            overlay.style.zIndex = huddleUp ? 'calc(var(--z-notice) + 1)' : '';
        },
        // Invalidate whatever is in flight: the `seq !== _openSeq` guards on BOTH paths then suppress every
        // late DOM write and focus move. A held locked tap is NOT dropped once the reader has been told what
        // unlocks it (`_pendingKey`). Closed while it still said "Loading…", before access was decided, it
        // IS: closing was "not now", and the grant a moment later would re-open the viewer over whatever they
        // had gone back to. calendar-huddle-viewer.js gives such a tap up the same way.
        onClose: () => {
            if (!_decided && _waitingSeq === _openSeq) _pendingKey = null;
            _openSeq++; _viewing = null;
            _timing.closed();   // closed before the button came: a reader who gave up (App Speed's documents)
        },
        afterClose: () => { overlay.style.zIndex = ''; },
    });
    /** The document on screen, read under access — so a lock can take it down. @type {string|null} */
    let _viewing = null;
    /** This open's App Speed timing (perf-reporter.js → `startDocTiming`): settled once — the button drawn, the
     *  failure said, the viewer closed first — and cancelled by a newer tap, a lock, or nothing to show.
     *  @type {import('./perf-reporter.js').DocTiming} */
    let _timing = NO_DOC_TIMING;

    // THE GRANT FINISHES A TAP THE LOCK HELD BACK — whoever signed in is entitled to
    // the document, and it is the one they came for. A later tap on another document replaces it.
    docAccess.onChange((open) => {
        // A LOCK WHILE A DOCUMENT IS OPEN OR LOADING — as the Huddle viewer does: invalidate the read in
        // flight, so it cannot render an "Open" button for a reader no longer entitled to it, and say what
        // unlocks it instead.
        if (!open && _viewing) {
            _openSeq++;
            _timing.cancel();
            showMessage(lockedText(DOCS[_viewing]), 'doc-viewer-empty');
            _pendingKey = _viewing;   // …and the sign-in it asks for finishes the open, as for a locked tap
            _viewing = null;
            return;
        }
        if (!open || !_pendingKey) return;
        const key = _pendingKey, fromLoad = _pendingFromLoad; _pendingKey = null; _pendingFromLoad = false;
        openDoc(key, { fromLoad });
    });

    // A TAP THE LOCK HELD SURVIVES A RELOAD. A sign-in on a Calendar granted before still reloads
    // (`finishSignIn`), and the hash was consumed at the tap, so "or sign in" would come back to a Calendar
    // with no document. The held tap is written down as the page unloads and taken back at the foot of this
    // function; calendar-huddle-viewer.js has the same pair.
    // Only a tap the LOCK holds has a key: a grant, or an open made with access, clears it.
    carryTapAcrossUnload(HELD_DOC_KEY, () => _pendingKey);

    /** Say a message (no markup) in the status line, and take down any button the body held.
     *  @param {string} text @param {string} cls */
    function showMessage(text, cls) {
        for (const el of [...bodyEl.children]) if (el !== statusEl) el.remove();
        statusEl.className = cls;
        statusEl.textContent = text;
    }

    /** @param {string} key 'circular' | 'newsletter' @param {{ fromLoad?: boolean }} [opts] a notification that
     *  opened the app is timed from the start of the load, the wait the reader actually had */
    async function openDoc(key, { fromLoad = false } = {}) {
        const d = DOCS[key];
        if (!d) return;
        _timing.cancel();   // a newer tap supersedes whatever the last one was waiting for
        _carried = null;   // any open, the grant's included, is no longer the carried tap waiting on the decision
        const seq = ++_openSeq;
        // The emoji is decoration: the dialog is NAMED by this title (aria-labelledby), and its name
        // is the document's, not "Document" as it was whichever one was open.
        const glyph = document.createElement('span');
        glyph.setAttribute('aria-hidden', 'true');
        glyph.textContent = `${d.emoji} `;
        titleEl.textContent = '';
        titleEl.append(glyph, d.label);
        // LOCKED: no read is attempted — not from the server, not from the cache the rules cannot
        // see — and the message says what unlocks it. The key is kept so the unlock can finish this.
        if (!docAccess.has()) {
            _pendingKey = key; _pendingFromLoad = fromLoad;
            if (_decided) showMessage(lockedText(d), 'doc-viewer-empty');
            else { _waitingSeq = seq; showMessage('Loading…', 'doc-viewer-loading'); }
            lb.open();
            return;
        }
        _pendingKey = null; _pendingFromLoad = false;   // an unlocked open supersedes anything a lock held back
        _viewing = key;
        const timing = _timing = startDocTiming(key, getSession()?.name ?? null, { fromLoad });
        showMessage('Loading…', 'doc-viewer-loading');
        lb.open();
        try {
            // BOUNDED, not plain: a visible "Loading…" does not make an unbounded wait RECOVERABLE. On a
            // stalled connection where the session never settles, the fetch was never attempted and the
            // viewer sat on "Loading…" for ever, from an explicit tap, with no failure ever announced. As the
            // nav-drawer path and the calendar retry: wait a moment for a session, then read anyway. Reads DO
            // require access (firestore.rules — a bound member or `admin`), so a read without a session fails
            // into the catch below, which offers a retry.
            const authOrSoon = _orAfter(authReady, DOC_AUTH_WAIT_MS);
            // The short-lived url is requested ALONGSIDE the document read: the server picks the latest
            // document itself, so the request needs nothing the read returns, and in series every open paid
            // two round trips. Its promise never rejects (document-url.js), so it cannot fail the read.
            const signedP = authOrSoon.then(() => (seq === _openSeq ? fetchSignedDocumentUrl(/** @type {any} */ (key)) : null));
            // The deadline timer is CLEARED once the race settles: left armed, every successful open
            // kept an 8 s timer alive for nothing (and held the test runner open for as long).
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
                // ── MINTED HERE, NOT IN THE CLICK HANDLER ──────────────────────────────
                // The short-lived url (getDocumentUrl) is fetched now, while the button is built, because the
                // click below must stay SYNCHRONOUS: awaiting inside it spends the user gesture, and
                // `window.open` without one is pop-up-blocked and knocks the PWA out of standalone. The cost
                // is one request per viewer open rather than per tap; the signing window (15 min) is sized
                // for this chain.
                // A null here is ORDINARY — no IAM grant yet, a lapsed claim, a timeout — and
                // resolveDocumentOpenUrl then uses the stored url.
                const signed = await signedP;
                if (seq !== _openSeq) return;   // a newer tap superseded this one while we waited
                if (!resolveDocumentOpenUrl({ signed, stored: doc.storageUrl, fileType: doc.fileType, storagePath: doc.storagePath })) {
                    timing.cancel();
                    showMessage(unopenableText(d), 'doc-viewer-empty'); return;
                }
                showMessage('', 'doc-viewer-loading');   // the button speaks for itself, and takes focus
                // A COPY THIS DEVICE COULD NOT CHECK IS LABELLED. Offline, the read answers from this
                // device's cache, and an older issue came back as "the latest" unlabelled — a "Latest Retail
                // Circular" notification tapped on a weak signal opened last week's. The Huddle viewer and
                // the month grid say it in these words and this pill (`savedCopyNote`,
                // doc-viewer-common.js; CALENDAR_DATA.md 18).
                if (doc.fromCache) bodyEl.appendChild(savedCopyNote());
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'doc-open-btn';
                const icon = document.createElement('span');
                icon.setAttribute('aria-hidden', 'true');   // decoration: the button is named "Open <document>" (R4-7)
                icon.textContent = '📄';
                btn.append(icon, ` Open ${d.label}`);
                // Real user gesture → window.open opens a Custom Tab over the standalone app. Counted here,
                // not on viewer open, so the count means the document was actually opened — as the nav-drawer
                // path does (admin-excluded, anonymous).
                btn.addEventListener('click', () => {
                    // Identity: the SIGNED-IN member, never the selected one — on the station PC the
                    // selection is whichever row was picked last (by default the admin), so excluding on it
                    // dropped staff opens and counted the admin's own.
                    recordOpen(key, getSession()?.name ?? null);
                    // Resolved AT THE TAP, synchronously so the gesture survives: a member who locked the
                    // phone and came back twenty minutes later would hold a lapsed signed url. One near its
                    // expiry is passed over for the stored one, which never lapses.
                    const open = resolveDocumentOpenUrl({ signed, stored: doc.storageUrl, fileType: doc.fileType, storagePath: doc.storagePath });
                    if (open) window.open(open.url, '_blank', 'noopener');
                });
                bodyEl.appendChild(btn);
                btn.focus();
                timing.shown();
            } else {
                timing.cancel();   // nothing to time: there was no document to show
                // None uploaded, or one whose link this app will not open: two different sentences.
                showMessage(doc ? unopenableText(d) : d.empty, 'doc-viewer-empty');
            }
        } catch (err) {
            if (seq !== _openSeq) return;   // superseded — leave the newer tap's content alone
            console.warn(`[DocViewer] ${key} fetch failed:`, err);
            timing.failed();
            // A RETRY CONTROL, not just text: "please try again" with nothing to press is a dead end — and
            // for a screen-reader user the only thing that replaces "Loading…".
            showMessage('Couldn’t load this document.', 'doc-viewer-empty');
            const againBtn = document.createElement('button');
            againBtn.type = 'button';
            againBtn.className = 'doc-open-btn';
            againBtn.textContent = '↻ Try again';
            // FOCUS TO THE PANEL FIRST: the retry's "Loading…" removes this button, and focus on a removed
            // node falls to the page for the whole wait. The panel (`tabindex="-1"`, createLightbox) keeps it
            // in the dialog until the result takes it.
            againBtn.addEventListener('click', () => { content?.focus({ preventScroll: true }); openDoc(key); });
            bodyEl.appendChild(againBtn);
            againBtn.focus();
        }
    }

    // ── A TAP IS NOT A BACK PRESS, AND LEAVES NO DEAD ENTRY ─────────
    // A hash navigation fires `popstate` before `hashchange`, and overlay.js reads every popstate as Android
    // Back — so a document tap would close whatever was open (the Huddle viewer included) and leave that
    // overlay's entry behind. Claimed here, the tap closes nothing; and the entry it pushed is taken back off
    // once this has the key, not rewritten into a second copy of the page that a Back press would spend doing
    // nothing. calendar-huddle-viewer.js does the same for `#huddle`; `consumeHashEntry` (doc-viewer-common.js) has the argument.
    registerPopInterceptor(() => /^#(circular|newsletter)$/.test(window.location.hash));

    // A notification tap deep-links to #circular / #newsletter: a cold open (the page loads on the hash, its
    // own entry, so the hash is rewritten in place) or a hash-only navigation of an open page (the SW
    // navigates the window — hashchange, no reload — and the tap's own entry is taken off again).
    /** @returns {boolean} whether the page loaded on a document hash */
    function handleColdHash() {
        const key = window.location.hash.slice(1);
        if (key !== 'circular' && key !== 'newsletter') return false;
        // Clear the hash so a manual reload / Back doesn't re-open the viewer.
        history.replaceState(null, '', window.location.pathname + window.location.search);
        openDoc(key, { fromLoad: true });
        return true;
    }
    function handleHash() {
        const key = window.location.hash.slice(1);
        if (key !== 'circular' && key !== 'newsletter') return;
        consumeHashEntry(() => openDoc(key));
    }
    // ── A CARRIED TAP IS FOR THE SIGN-IN'S RELOAD ALONE ───────────────────────────────────────────
    // `pagehide` cannot tell `finishSignIn`'s reload from a manual one, or from leaving and coming back inside the
    // minute, so the record is written on every unload while the lock holds a tap. What tells them apart is the NEXT
    // load: after a sign-in it is granted, and the grant opens the document (`onChange`); otherwise it is still locked.
    // So a carried tap is HELD, not shown, until the decision: granted, it opens; still locked, it is dropped without
    // a word, and the reader is not met by a "Sign in" message for a tap made on an earlier load (calendar audit B3).
    // A tap made on THIS load — a cold deep link — is answered as before.
    // The answer comes: a tap still held on "Loading…" (same open, not closed or superseded)
    // now says what unlocks it. A grant got there first through `onChange` and cleared the key.
    Promise.resolve(accessDecided).catch(() => {}).then(() => {
        _decided = true;
        if (_carried && _pendingKey === _carried && !docAccess.has()) _pendingKey = null;   // not a sign-in's reload
        _carried = null;
        const d = _pendingKey ? DOCS[_pendingKey] : null;
        if (d && !docAccess.has() && _waitingSeq === _openSeq) showMessage(lockedText(d), 'doc-viewer-empty');
    });
    const held = _takeHeldDoc();
    if (!handleColdHash() && held) {
        if (docAccess.has()) openDoc(held);
        else { _pendingKey = held; _carried = held; }   // the grant opens it (`onChange`); the decision drops it otherwise
    }
    window.addEventListener('hashchange', handleHash);
}
