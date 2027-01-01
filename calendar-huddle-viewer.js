// @ts-check
/**
 * calendar-huddle-viewer.js — Daily Huddle overlay for index.html.
 *
 * Owns: Huddle viewer overlay, auto-open on notification tap, live Firestore subscription, HTML sanitising.
 * Does NOT own: Huddle upload (huddle.js), Firestore writes (firebase-client.js), push notifications (notif.js).
 *
 * Two render paths — do NOT collapse into one, and do NOT open the file with window.open/location.href at
 * viewer-open time:
 *   htmlContent present (a DOCX converted to HTML at upload) → render inline in the viewer.
 *   No htmlContent (a PDF, or a DOCX that did not convert) → an in-overlay "📄 Open Huddle" button.
 *     The viewer is reached only via the #huddle hash (a notification tap, or the drawer's row, though the drawer opens
 *     a FILE Huddle itself: nav-panel.js → `huddleOpensAsFile`). A notification tap carries no user activation, so
 *     window.open would be pop-up-blocked and location.href would break standalone mode; tapping the button IS a real
 *     gesture.
 * Full rationale: UPLOADS_REFERENCE.md → "Huddle notification tap behaviour".
 */

// DOMPurify is self-hosted at ./purify.es.mjs (v3.5.2) and loaded LAZILY: only a DOCX-converted Huddle needs its
// ~45 KB. To upgrade: npm pack dompurify@<new>, extract package/dist/purify.es.mjs, replace the file, RE-ADD the
// `// @ts-nocheck` first line (tsc follows this dynamic import despite the jsconfig exclude), and update the version
// here (dependency-pin-parity.test.mjs checks it).
/** @type {Promise<any>|null} */
let _purifyPromise = null;
function _loadPurify() {
    // Reset on rejection: ||= never re-assigns over a rejected (truthy) promise, so one failed load would break every
    // DOCX render until reload.
    return (_purifyPromise ||= import('./purify.es.mjs').then(m => m.default)
        .catch(err => { _purifyPromise = null; throw err; }));
}
import { subscribeToLatestHuddle, resolveDocumentOpenUrl, fetchSignedDocumentUrl } from './firebase-client.js';
import {
    lockBodyScroll, _pushOverlayState, dismissOverlay, trapFocus, holdPageBehind, _isTopOverlay, registerPopInterceptor,
} from './overlay.js';
import { lockCardId } from './calendar-lock-slot.js';
import { savedCopyNote, signInButton, takeCarriedTap, carryTapAcrossUnload, consumeHashEntry } from './doc-viewer-common.js';
import { recordOpen } from './usage-reporter.js';
import { startDocTiming, NO_DOC_TIMING } from './perf-reporter.js';
import { getSession } from './session.js';
import { firstColumnMask } from './huddle-table-grid.js';
import { recordDocDate, recordHuddleForm, huddleForDate } from './doc-dates.js';
import { NAV_INFORMATION } from './nav-destinations.js';

/** Said where there is no Huddle: the menu's own words for it (`NAV_INFORMATION`), as the other two documents'. */
const NONE_YET = NAV_INFORMATION.find(d => d.id === 'huddle')?.body ?? '';

/** Said in the Circular and Newsletter viewer's words (`unopenableText`, calendar-doc-viewer.js). */
const UNOPENABLE_HUDDLE = 'The latest Daily Huddle can’t be opened — please tell the admin.';

/** @type {any} */
let _huddleData  = null;
let _huddleState = 'loading'; // 'loading' | 'ready' | 'none' | 'error' | 'locked'
/** Whether `_huddleData` was answered by this device's cache alone (the listener passes it). */
let _huddleFromCache = false;
/** Set when a waiting tap's deadline passed with no word from the server; cleared by its next answer. While set, a
 *  cached Huddle is shown at once, labelled a saved copy — see `_mustWaitForServer`. */
let _serverWaitExpired = false;
/** The subscription is ATTACHED, so the server was asked: a deadline before that must not set `_serverWaitExpired`. */
let _serverAsked = false;
/** Out of sight since the server last answered: a phone freezes the listener there, so its Huddle may be yesterday's. */
let _awaySinceAnswer = false;
/** The file a Huddle record names: its STORAGE PATH, never its url. Operations → Document links → Replace gives the
 *  same file a new url, and that is not a new Huddle. The url stands in only for a record with no path.
 *  @param {any} h */
const _fileOf = (h) => h?.storagePath ?? h?.storageUrl;

/** How long a tap waits on the Huddle's first answer before it is told it could not be loaded. A late answer still
 *  replaces the message. */
const ANSWER_DEADLINE_MS = 8000;

/** A tap the LOCK was holding when the page unloaded (carried by doc-viewer-common.js), recording whether its open is
 *  still to be counted. Read and written only here. */
const HELD_TAP_KEY = 'myb_held_huddle_tap';

/**
 * Take the held tap this tab's last unload left, if it is recent enough (`takeCarriedTap`).
 * @returns {{ countPending: boolean } | null}
 */
function _takeHeldTap() {
    const count = takeCarriedTap(HELD_TAP_KEY);
    return count === null ? null : { countPending: count === '1' };
}

/**
 * Sanitise HTML from a Huddle document before rendering it in the viewer.
 * A strict tag allowlist plus ONLY colspan/rowspan, which Mammoth emits for merged Word cells: without them a duty
 * board collapses into the wrong columns. The two ALLOW_ flags are needed: DOMPurify passes every `data-*` and `aria-*`
 * attribute BEFORE it consults ALLOWED_ATTR, and a delegated `[data-…]` click handler would be reachable from a
 * document.
 * `style` is deliberately NOT allowed: from Mammoth it carries only fixed column widths that break the mobile layout,
 * and this DOMPurify build passes its values through UNMODIFIED.
 * No SVG, no script, no event handlers, and no `img`: a picture is left out and the reader told (`_picturesNote`).
 * @param {string} html
 * @returns {Promise<string>}
 */
async function sanitiseHtml(html) {
    const DOMPurify = await _loadPurify();
    return DOMPurify.sanitize(html, {
        ALLOWED_TAGS: ['p','h1','h2','h3','h4','h5','h6','ul','ol','li','strong','em','b','i','br','table','thead','tbody','tr','th','td'],
        ALLOWED_ATTR: ['colspan','rowspan'],
        ALLOW_DATA_ATTR: false,
        ALLOW_ARIA_ATTR: false,
    });
}

/**
 * Did the converted document carry a picture? Mammoth writes each as an inline `<img>`, which the sanitiser drops.
 * @param {string} html
 */
function _hasPictures(html) {
    return /<img\b/i.test(html);
}

/**
 * Give every table its own horizontal scroll box, or on a phone a wide table scrolls the WHOLE document sideways.
 * Done HERE, after sanitising: `style` is stripped, so there is no markup hook, and a wrapper inside ALLOWED_TAGS would
 * trust the document to carry its own layout.
 * @param {HTMLElement} root
 */
export function wrapTables(root) {
    for (const table of [...root.querySelectorAll('table')]) {
        // Idempotent: the memoised HTML can be re-rendered on reopen.
        if (table.parentElement?.classList.contains('huddle-table-wrap')) continue;
        const wrap = document.createElement('div');
        wrap.className = 'huddle-table-wrap';
        // THE STICKY JOB COLUMN IS MARKED, NOT SELECTED. The CSS pins column 1 so a scrolled row still says whose it
        // is. `td:first-child` is wrong: a job cell spans three rows, so in the rows beneath it the first cell is the
        // CALL SIGN. So the column is COMPUTED (`firstColumnMask` performs the browser's grid walk).
        // `table.rows` is FLAT, which loses the row-group boundary a span cannot cross, so the starts are passed too.
        const rows = [...table.rows];
        const groupStarts = [];
        let seen = 0;
        for (const section of [table.tHead, ...table.tBodies, table.tFoot]) {
            if (!section) continue;
            groupStarts.push(seen);
            seen += section.rows.length;
        }
        const mask = firstColumnMask(
            rows.map(r => [...r.cells].map(c => ({ rowSpan: c.rowSpan, colSpan: c.colSpan }))),
            { groupStarts },
        );
        rows.forEach((row, r) => {
            [...row.cells].forEach((cell, c) => {
                if (mask[r]?.[c]) cell.classList.add('huddle-shift-col');
            });
        });
        table.replaceWith(wrap);
        wrap.appendChild(table);
    }
}

/**
 * A table too wide for the viewer scrolls inside its own box, and the keyboard must reach that box to scroll it (WCAG
 * 2.1.1). The Huddle holds nothing focusable, so the box is made a Tab stop, measured AFTER the viewer is on screen: a
 * hidden viewer has no widths. MEASURED AGAIN WHENEVER A BOX OR ITS TABLE CHANGES SIZE, for a phone turned under an
 * open Huddle, a frame later (a change made inside a ResizeObserver callback is reported as a loop). Returned so the
 * viewer can end the watch.
 * @param {HTMLElement} root
 * @returns {ResizeObserver|null}
 */
function _watchWideTables(root) {
    const wraps = /** @type {HTMLElement[]} */ ([...root.querySelectorAll('.huddle-table-wrap')]);
    const fit = () => {
        for (const wrap of wraps) {
            if (wrap.scrollWidth > wrap.clientWidth + 1) {
                wrap.tabIndex = 0;
                wrap.setAttribute('role', 'group');
                wrap.setAttribute('aria-label', 'Table');
            } else if (wrap.tabIndex === 0) {   // it fits now: no stop that scrolls nothing
                wrap.removeAttribute('tabindex');
                wrap.removeAttribute('role');
                wrap.removeAttribute('aria-label');
            }
        }
    };
    fit();
    if (!wraps.length || typeof ResizeObserver !== 'function') return null;
    const watch = new ResizeObserver(() => requestAnimationFrame(fit));
    for (const wrap of wraps) {
        watch.observe(wrap);
        const table = wrap.querySelector('table');
        if (table) watch.observe(table);
    }
    return watch;
}

/**
 * Wire up the Huddle viewer overlay and start the Firestore subscription. Call once on page load.
 * @param {{ authReady?: Promise<any>, accessDecided?: Promise<any>, docAccess?: { has: () => boolean, onChange: (fn: (open: boolean) => void) => (() => void) } }} [deps]
 *   authReady — resolves once a Firebase session exists; awaited before the snapshot listener attaches
 *   (AUTH_AND_SESSIONS.md → "The two-phase load (E1)"). Defaults to already-resolved.
 *   docAccess — THE DOCUMENT GATE (calendar-doc-access.js, CALENDAR_DATA.md 15). The subscription attaches only while
 *   it is open and is torn down when it shuts. A `#huddle` tap while shut shows a message and is FINISHED when access
 *   arrives, in place or across the reload a sign-in makes on a page granted before. Defaults to always-open.
 *   accessDecided — settles at the Calendar's first ANSWER on access, a grant or a refusal. A COLD `#huddle` tap finds
 *   the gate shut only because nothing is answered yet, so it is answered then. NO ANSWER never settles it, and this
 *   viewer sets no time limit of its own: the no-connection card is the message, and the grant finishes the tap.
 *   Defaults to already-settled.
 */
export function initHuddleViewer({ authReady = Promise.resolve(), accessDecided = /** @type {Promise<any>} */ (Promise.resolve()), docAccess = { has: () => true, onChange: () => () => {} } } = {}) {
    const viewer = /** @type {HTMLElement} */ (document.getElementById('huddleViewer'));
    const body   = /** @type {HTMLElement} */ (document.getElementById('huddleViewerBody'));
    const close  = document.getElementById('huddleViewerClose');
    /** The dialog's own status line (visually hidden), so a message replacing "Loading…" is spoken. */
    const status = document.getElementById('huddleViewerStatus');

    // A notification tap arrives as #huddle, and the viewer auto-opens once the subscription delivers. A COLD tap's
    // entry is the page's own, so its hash is rewritten in place; a tap on an open page pushed an entry, which is taken
    // back off (the hashchange handler).
    // A TAP THE LOCK HELD SURVIVES A RELOAD: a sign-in that reloads (`finishSignIn`) needs the tap written down as the
    // page unloads (`carryTapAcrossUnload`, below) and taken back here.
    const held = _takeHeldTap();
    let _autoOpen = window.location.hash === '#huddle';
    // One count per open GESTURE, consumed by the first _triggerAutoOpen it produces. Counted inside _triggerAutoOpen,
    // the server's re-trigger would count twice, and an admin re-upload would count too. A carried tap keeps its own
    // count.
    let _openCountPending = _autoOpen;
    /** Is the waiting tap one an earlier load carried here? Until the access decision (foot of this function). */
    let _carriedTap = false;
    /** Is the waiting tap this load's COLD one? Until the access decision answers it, or a later tap supersedes it. */
    let _coldTap = _autoOpen;
    /**
     * This tap's App Speed timing (perf-reporter.js → `startDocTiming`): settled once, and cancelled by a newer tap, a
     * lock (a sign-in is not the Huddle being slow) or "none uploaded". A cold tap is timed from the start of the load,
     * the wait the reader had; a carried tap is not timed.
     * @type {import('./perf-reporter.js').DocTiming}
     */
    let _docTiming = _autoOpen ? startDocTiming('huddle', getSession()?.name ?? null, { fromLoad: true }) : NO_DOC_TIMING;
    /** Settle this tap's timing with `how`, and hold nothing after. @param {'shown'|'failed'|'closed'|'cancel'} how */
    const _settleTiming = (how) => { _docTiming[how](); _docTiming = NO_DOC_TIMING; };
    if (_autoOpen) history.replaceState(null, '', window.location.pathname + window.location.search);
    else if (held) { _autoOpen = true; _openCountPending = held.countPending; _carriedTap = true; }
    let _autoOpened = false;

    carryTapAcrossUnload(HELD_TAP_KEY, () => (_autoOpen && !_autoOpened && !docAccess.has() ? (_openCountPending ? '1' : '0') : null));

    /** @type {any} */
    let _viewerFocusReturn = null;
    let _viewerOpen = false;  // true from the openViewer call; false from closeViewer call
    /** A close still fading out: its finisher, completed by a re-open (see openViewer). @type {(() => void)|null} */
    let _pendingFinish = null;
    /** The file whose sanitised html `_sanitisedHtml` holds (`_fileOf`). @type {any} */
    let _sanitisedFile = null;
    /** @type {any} */
    let _sanitisedHtml = null;
    /** The watch on the drawn Huddle's tables (`_watchWideTables`), ended with the viewer. @type {ResizeObserver|null} */
    let _tableWatch = null;

    // ── WHICH WRITE TO THE VIEWER IS CURRENT ──
    // Every write to the body takes the next number, and so do a close and a lock. An answer that had to WAIT (a signed
    // url, the sanitiser's first load) compares its number when it wakes and, if anything has happened since, draws,
    // opens and focuses nothing. Otherwise an older Huddle is drawn as the latest, or over the sign-in card, or the
    // viewer re-opens inside a close's fade, leaving the page scroll-locked.
    let _bodySeq = 0;
    /** The body write still waiting on the sanitiser, if it is still current (else -1). */
    let _inlineSeq = -1;
    /** The body write that put "Loading…" up — the deadline answers only a wait still on screen. */
    let _loadingSeq = -1;
    const _inlineWaiting = () => _inlineSeq === _bodySeq;

    let _letPageBack = () => {};
    function openViewer() {
        // RE-OPENED WHILE A CLOSE IS STILL FADING: finish that close first, or its finisher removes `.visible` from the
        // viewer just opened, which then sits invisible with the page scroll-locked.
        if (_pendingFinish) { const finish = _pendingFinish; _pendingFinish = null; finish(); }
        if (!_viewerOpen) {
            // Only on a fresh open: on a stale-Huddle re-trigger the active element is about to be overwritten.
            _viewerFocusReturn = document.activeElement;
            lockBodyScroll();
            // Once per open: a re-trigger would push a duplicate entry, and Android Back would need two presses.
            _pushOverlayState(closeViewer);
            document.addEventListener('keydown', onKey);
        }
        const wasOpen = _viewerOpen;
        _viewerOpen = true;
        viewer.classList.add('visible');
        if (!wasOpen) _letPageBack = holdPageBehind(viewer);
        // A close before this frame retires it: it must not fade the viewer back in.
        requestAnimationFrame(() => { if (_viewerOpen) viewer.classList.add('open'); });
    }
    function closeViewer() {
        // ALREADY CLOSING? Do nothing: the ✕ stays clickable through the fade, and a second `dismissOverlay` unlocks
        // body scroll twice for one lock. (`createLightbox` has the same guard; this viewer is a documented exception
        // to it.)
        if (!_viewerOpen) return;
        _viewerOpen = false;
        ++_bodySeq;   // an answer still on its way must not draw into, or re-open, a closed viewer
        // A tap answered with "none"/"couldn't load"/"Loading…" is DONE when dismissed, or a Huddle landing later would
        // open over whatever the member had moved on to. (A LOCKED tap stays armed: closing it is how the sign-in form
        // is reached.)
        if (_disarmOnClose && !_autoOpened) _autoOpen = false;
        _disarmOnClose = false;
        _settleTiming('closed');
        const focusReturn = _viewerFocusReturn;
        _viewerFocusReturn = null;
        _letPageBack();
        _pendingFinish = dismissOverlay(viewer, {
            onKey, focusReturn, backHandler: closeViewer,
            afterClose: () => { _pendingFinish = null; },
        });
        _tableWatch?.disconnect(); _tableWatch = null;
    }
    /** @param {any} e */
    function onKey(e) {
        // ONLY THE TOPMOST OVERLAY ANSWERS THE KEYBOARD: the Circular's viewer can open over this one, and one Escape
        // would close both. Fails OPEN: a suppressed Escape traps the reader.
        if (!_isTopOverlay(closeViewer)) return;
        if (e.key === 'Escape') { closeViewer(); return; }
        // Tab stops: the ✕, the body (index.html gives it a tabindex) and any table too wide for it.
        trapFocus(viewer, e);
    }

    /** What the dialog's status line says: a message, or nothing over a Huddle. @param {string} words */
    function say(words) { if (status) status.textContent = words; }

    /**
     * A HUDDLE THIS DEVICE COULD NOT CHECK IS LABELLED (owner's default), in the month grid's words (CALENDAR_DATA.md
     * 18) — but only once checking has actually failed: the device is OFFLINE, or a tap has waited out its deadline
     * (`_serverWaitExpired`). On a working connection a cached answer is only the first of two.
     * @returns {HTMLElement|null}
     */
    function _savedCopyNote() {
        if (!_huddleFromCache || (navigator.onLine !== false && !_serverWaitExpired)) return null;
        _savedNote = savedCopyNote();
        return _savedNote;
    }
    /** The saved-copy label on screen, if any — taken down when the server answers. @type {HTMLElement|null} */
    let _savedNote = null;

    /**
     * MUST A WAITING TAP WAIT FOR THE SERVER? A notification says a NEW Huddle has arrived, but the local cache's first
     * answer is yesterday's, and Open would open yesterday's file. So while online a tap waits for the server's answer,
     * within its deadline; past it, or offline, the cached Huddle is shown, labelled a saved copy.
     */
    const _mustWaitForServer = () => _huddleFromCache && navigator.onLine !== false && !_serverWaitExpired;

    /**
     * Wire an "open the file" button. It works from the moment it is drawn and reads whatever url has arrived BY THE
     * TAP.
     * @param {HTMLElement|null} btn @param {any} huddle @param {number} seq
     * @returns {Promise<void>} settles once the short-lived url has been asked for
     */
    async function _wireOpenFile(btn, huddle, seq) {
        /** @type {import('./document-url.js').SignedDocumentUrl|null} */
        let signed = null;
        btn?.addEventListener('click', () => {
            // Resolved AT THE TAP: a url minted when the prompt appeared can have lapsed, and resolveDocumentOpenUrl
            // passes a near-expiry one over for the stored one. Only a recognised Firebase Storage HTTPS url is opened.
            // The SAME FILE's latest record, if one has come since: a replaced link does not redraw the viewer
            // (`_fileOf`).
            const rec = _fileOf(_huddleData) === _fileOf(huddle) ? _huddleData : huddle;
            const open = resolveDocumentOpenUrl({ signed, stored: rec.storageUrl, fileType: rec.fileType, storagePath: rec.storagePath });
            if (open) {
                window.open(open.url, '_blank', 'noopener');
            } else {
                ++_bodySeq;
                body.innerHTML = `<div class="huddle-open-prompt"><p class="huddle-error">${UNOPENABLE_HUDDLE}</p></div>`;
                say(UNOPENABLE_HUDDLE);
                close?.focus();   // the button that was tapped has gone
            }
        });
        // A null is ORDINARY (no IAM grant, a lapsed claim, a timeout): the stored url is used.
        const minted = await fetchSignedDocumentUrl('huddle');
        if (seq === _bodySeq) signed = minted;
    }

    // The PDF path, the DOCX-conversion-failed path, AND the inline-render failure fallback: an explicit button, for
    // the reason the header gives.
    /** @param {any} huddle */
    async function showOpenFileButton(huddle) {
        // A cold tap draws twice, the cached snapshot and then the server's, and the older call's wait could finish
        // second.
        const seq = ++_bodySeq;
        body.innerHTML = '<div class="huddle-open-prompt">'
            + '<p>The latest Daily Huddle is ready.</p>'
            + '<button type="button" id="huddleOpenFileBtn" class="huddle-open-btn"><span aria-hidden="true">📄</span> Open Huddle</button>'
            + '</div>';
        const saved = _savedCopyNote();
        if (saved) body.prepend(saved);
        say('');
        openViewer();
        // THE BUTTON WORKS FROM THE MOMENT IT IS DRAWN, and its click stays synchronous: awaiting inside it would spend
        // the gesture that opens the file as a Custom Tab. Captured by reference, so a later call's button is never
        // touched.
        const openBtn = document.getElementById('huddleOpenFileBtn');
        const minting = _wireOpenFile(openBtn, huddle, seq);
        openBtn?.focus();
        _settleTiming('shown');
        await minting;
    }

    /**
     * A PICTURE IN THE HUDDLE IS NOT LOST WITHOUT A WORD (owner's default): the reader is told, and given the route to
     * the file, which shows it.
     * @param {any} huddle @param {number} seq
     */
    function _picturesNote(huddle, seq) {
        const note = document.createElement('div');
        note.className = 'calendar-snapshot-note';
        note.append('This Huddle has pictures that aren’t shown here. ');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'huddleOpenOriginalBtn';
        btn.className = 'calendar-stale-retry';
        btn.textContent = 'Open the full Huddle';
        note.appendChild(btn);
        body.prepend(note);
        _wireOpenFile(btn, huddle, seq).catch(e => console.error('[Huddle] open-file link failed:', e));
    }

    // Render a DOCX-converted Huddle inline, memoising the sanitised HTML per FILE (`_fileOf`).
    /** @param {any} huddle */
    async function showInlineHuddle(huddle) {
        const seq = ++_bodySeq;
        try {
            if (_fileOf(huddle) !== _sanitisedFile) {
                _inlineSeq = seq;
                const html = await sanitiseHtml(huddle.htmlContent);
                // OVERTAKEN WHILE IT WAITED (a newer Huddle, a close, a lock), or the gate shut: draw nothing. A lock
                // drops the memo too, so it is not written back.
                if (seq !== _bodySeq || !docAccess.has()) return;
                _inlineSeq = -1;
                _sanitisedHtml = html;
                _sanitisedFile = _fileOf(huddle);
            }
            body.innerHTML = _sanitisedHtml;
            wrapTables(body);
            if (_hasPictures(huddle.htmlContent)) _picturesNote(huddle, seq);
            const saved = _savedCopyNote();
            if (saved) body.prepend(saved);
            say('');
            openViewer();
            _tableWatch?.disconnect();
            _tableWatch = _watchWideTables(body);
            close?.focus();
            _settleTiming('shown');
        } catch (err) {
            if (seq !== _bodySeq) return;   // overtaken: whatever replaced it stands
            // Never render unsanitised HTML, and never leave the tap silently consumed: fall back to the Open-file
            // button.
            console.error('[Huddle] inline render failed:', err);
            showOpenFileButton(huddle).catch(e => console.error('[Huddle] open-file fallback failed:', e));
        }
    }

    if (close) {
        close.addEventListener('click', closeViewer);
    }

    // NOT A DEAD TAP: a tap while locked is told why nothing came. Not the error class: this is not a fault.
    function showLockedMessage() {
        _settleTiming('cancel');
        ++_bodySeq;
        _disarmOnClose = false;
        body.innerHTML = '<div class="huddle-open-prompt">'
            + '<p>Sign in to read the Daily Huddle.</p>'
            + '</div>';
        const signIn = signInButton('huddle-open-btn', closeViewer);
        body.querySelector('.huddle-open-prompt')?.appendChild(signIn);
        say('Sign in to read the Daily Huddle.');
        openViewer();
        signIn.focus();
    }

    /** A tap before access has an answer: still opening, or no signal. Never "Loading…", which would have no end. Closed, the tap is given up, as the other two documents'. */
    function showNotOpenYet() {
        const words = 'Your roster hasn’t opened yet. The Daily Huddle will open here when it does.';
        _settleTiming('cancel');
        _loadingSeq = ++_bodySeq;   // a refusal may take its place
        _disarmOnClose = true;
        body.innerHTML = `<div class="huddle-open-prompt"><p>${words}</p></div>`;
        say(words);
        openViewer();
        close?.focus();
    }

    /** Whether closing the viewer should drop the pending tap — see closeViewer. */
    let _disarmOnClose = false;
    /**
     * A tap with nothing to show is ANSWERED, not ignored. It stays armed while the viewer is up, so a Huddle arriving
     * now still opens in place of the message.
     * @param {'none'|'error'} state
     */
    function showStateMessage(state) {
        ++_bodySeq;
        _settleTiming(state === 'none' ? 'cancel' : 'failed');
        body.innerHTML = state === 'none'
            ? `<div class="huddle-open-prompt"><p>${NONE_YET}</p></div>`
            : '<div class="huddle-open-prompt"><p class="huddle-error">Couldn’t load the Daily Huddle.</p>'
              + '<button type="button" id="huddleRetryBtn" class="huddle-open-btn">Try again</button></div>';
        say(state === 'none' ? NONE_YET : 'Couldn’t load the Daily Huddle.');
        const retry = document.getElementById('huddleRetryBtn');
        retry?.addEventListener('click', () => {
            _huddleState = 'loading';
            showLoading();
            _startHuddleSubscriptionSafe();
        });
        openViewer();
        _disarmOnClose = true;
        (retry ?? close)?.focus();
    }

    /**
     * A TAP MADE BEFORE THE FIRST ANSWER IS ANSWERED TOO: "Loading…", with a real end (`_armDeadline`). Closing it
     * gives up the tap, as closing a message does.
     */
    function showLoading() {
        _loadingSeq = ++_bodySeq;
        body.innerHTML = '<p id="huddleViewerLoading">Loading…</p>';
        say('');
        openViewer();
        _disarmOnClose = true;
        close?.focus();
        _armDeadline();
    }

    /** Still waiting on this tap with the viewer up? */
    const _awaitingInViewer = () => _autoOpen && !_autoOpened && _viewerOpen;
    /** A tap still waiting at all, including a COLD one with no viewer up yet. A failure must answer it too, or a later
     *  resubscribe would open the Huddle over whatever the member had moved on to. */
    const _awaitingTap = () => _autoOpen && !_autoOpened && docAccess.has();

    /** @type {ReturnType<typeof setTimeout>|null} */
    let _deadline = null;
    /**
     * Give a waiting tap an end: with no Huddle and no "none" from the server by then, it is told the Huddle could not
     * be loaded. That includes a COLD tap whose offline cache answered empty, or it would open by itself whenever the
     * signal came back.
     */
    function _armDeadline() {
        if (_deadline) clearTimeout(_deadline);
        _deadline = setTimeout(() => {
            _deadline = null;
            // Only once the server was ASKED: see `_serverAsked`.
            if (_serverAsked) _serverWaitExpired = true;
            // Only this device's cache has answered: show what it holds now, labelled a saved copy.
            if (_huddleState === 'ready' && _huddleData && _huddleFromCache) {
                if (_awaitingTap()) _triggerAutoOpen(_huddleData);
                return;
            }
            if (_huddleState !== 'loading' && _huddleState !== 'error') return;   // answered, or locked
            _huddleState = 'error';
            if (!_awaitingTap()) return;
            // Never over a message the member is already reading.
            if (!_viewerOpen || _loadingSeq === _bodySeq) showStateMessage('error');
        }, ANSWER_DEADLINE_MS);
    }
    function _clearDeadline() { if (_deadline) { clearTimeout(_deadline); _deadline = null; } }

    /** @param {any} huddle */
    function _triggerAutoOpen(huddle) {
        _autoOpened = true;
        try {
            // Consumed once per gesture. The SIGNED-IN member, never the selected one (usage-reporter.js header).
            if (_openCountPending) {
                _openCountPending = false;
                recordOpen('huddle', getSession()?.name ?? null);
            }
            if (huddle.htmlContent) {
                showInlineHuddle(huddle);
            } else {
                // Async: the surrounding try only catches what it awaits.
                showOpenFileButton(huddle).catch(e => console.error('[Huddle] open-file failed:', e));
            }
        } catch (err) {
            console.error('[Huddle] Auto-open error:', err);
        }
    }

    // A TAP IS NOT A BACK PRESS, AND LEAVES NO DEAD ENTRY. A hash navigation fires `popstate` before `hashchange`, and
    // overlay.js reads every popstate as Android Back, so a Huddle tap would close whatever was open. Claimed here, it
    // closes nothing, and `consumeHashEntry` (doc-viewer-common.js has the argument) takes the tap's own entry off.
    registerPopInterceptor(() => window.location.hash === '#huddle');

    /** Has access been answered, by a grant or a refusal (`accessDecided`)? */
    let _decided = false;
    // The SW navigated an already open page to #huddle: hash only, no reload.
    window.addEventListener('hashchange', () => {
        if (window.location.hash !== '#huddle') return;
        consumeHashEntry(() => {
            _autoOpen   = true;
            _autoOpened = false;
            _carriedTap = false; _coldTap = false;
            _openCountPending = true;
            _docTiming.cancel();
            _docTiming = startDocTiming('huddle', getSession()?.name ?? null);
            // Locked: say so, and keep `_autoOpen` armed so the grant that follows finishes the tap. With NO ANSWER yet no
            // sign-in is asked for (CALENDAR_DATA.md 11), unless the member has gone to the sign-in card themselves.
            if (!docAccess.has()) { if (_decided || lockCardId() === 'calendarLock') showLockedMessage(); else showNotOpenYet(); return; }
            // Put away since that answer, a kept app is a COLD START: what it holds is a saved copy, so ask again.
            const putAway = _awaySinceAnswer && _huddleState === 'ready' && !_huddleFromCache;
            if (putAway) _huddleFromCache = true;
            if (_huddleState === 'ready' && _huddleData && !_mustWaitForServer()) _triggerAutoOpen(_huddleData);
            else if (_huddleState === 'none' || _huddleState === 'error') showStateMessage(_huddleState);
            else showLoading();   // no answer yet, or only the cache's
            if (putAway) _startHuddleSubscriptionSafe();
        });
    });

    // Real-time listener: the IndexedDB cache answers first, then the server, then any new upload.
    /** @type {any} */
    let _unsubHuddle = null;
    // Every fire-and-forget start goes through this, or a throw would be an UNHANDLED REJECTION, not the error state.
    function _startHuddleSubscriptionSafe() {
        startHuddleSubscription().catch(err => {
            _huddleState = 'error';
            console.warn('[Huddle] Could not start the huddle subscription:', err);
            if (_awaitingTap()) showStateMessage('error');
        });
    }
    let _subGen = 0;
    async function startHuddleSubscription() {
        const _gen = ++_subGen;
        if (_unsubHuddle) { _unsubHuddle(); _unsubHuddle = null; }
        _serverAsked = false;
        // REFUSED AT SOURCE while the gate is shut: no query, cached or live. `onChange(true)` below starts it. A lock
        // landing DURING the wait is caught by the generation guard.
        if (!docAccess.has()) { _huddleState = 'locked'; return; }
        // LISTENING AGAIN MEANS LOADING AGAIN: left 'locked', a tap before the first answer would draw nothing.
        if (_huddleState !== 'ready') _huddleState = 'loading';
        if (_autoOpen && !_autoOpened) _armDeadline();   // a tap is already waiting on this answer
        // Attach only once a session exists: an onSnapshot that hits permission-denied is TERMINATED, not retried, so
        // too early is worse than late. This await is UNBOUNDED; the deadline bounds only a TAP's wait. The generation
        // guard stops the visibilitychange re-subscribe stacking two listeners.
        await authReady;
        if (_gen !== _subGen) return;
        _serverAsked = true;
        _unsubHuddle = subscribeToLatestHuddle(
            /** @param {any} huddle @param {boolean} [fromCache] */ (huddle, fromCache) => {
                if (!docAccess.has()) return;   // a snapshot that outlived a lock delivers nothing
                // The ☰ menu's date is the day the Huddle is FOR (`huddleForDate`). Only the server may say there is
                // none.
                if (huddle) recordDocDate('huddle', huddleForDate(huddle.date, huddle.uploadedAt, huddle.uploadedBy)); else if (!fromCache) recordDocDate('huddle', null);
                // …and whether it opens as a file, so the ☰ row can open a PDF in one tap.
                if (huddle || !fromCache) recordHuddleForm(huddle);
                const prevFile = _fileOf(_huddleData);
                if (!fromCache) {
                    // The server has answered: a label saying it could not be asked comes down.
                    _serverWaitExpired = false;
                    _awaySinceAnswer = document.hidden;
                    _savedNote?.remove(); _savedNote = null;
                }
                if (!huddle) {
                    // ONLY THE SERVER CAN SAY "NONE". An empty cache means this device could not ask, so it is 'error',
                    // never "No Daily Huddle has been uploaded yet". A cold tap waits for the server either way: a
                    // fresh device's empty cache answers first and would flash over a Huddle that exists.
                    const state = fromCache ? 'error' : 'none';
                    _huddleState = state;
                    if (state === 'none') _clearDeadline();
                    if (_awaitingInViewer() || (!fromCache && _awaitingTap())) showStateMessage(state);
                } else {
                    _huddleData  = huddle;
                    _huddleFromCache = !!fromCache;
                    _huddleState = 'ready';
                    // `_mustWaitForServer`: the deadline, still running, shows it labelled if the server never answers.
                    if (_autoOpen && !_autoOpened && _mustWaitForServer()) { if (!_deadline) _armDeadline(); return; }
                    _clearDeadline();
                    if (_autoOpen && !_autoOpened) {
                        _triggerAutoOpen(huddle);
                    } else if (_autoOpen && _autoOpened
                               && (_viewerOpen || _inlineWaiting())
                               && _fileOf(huddle) !== prevFile) {
                        // A stale Huddle is on screen, or still being sanitised, and a fresher one has landed.
                        _triggerAutoOpen(huddle);
                    }
                }
            },
            /** @param {any} err */ (err) => {
                _huddleState = 'error';
                console.warn('[Huddle] Could not fetch latest huddle:', err);
                if (_awaitingTap()) showStateMessage('error');
            }
        );
    }
    _startHuddleSubscriptionSafe();

    // THE GATE MOVES; THE SUBSCRIPTION FOLLOWS. Opening starts the listener, and an armed tap opens on the first
    // snapshot. Shutting tears it down and DROPS what it delivered, so a re-locked screen holds nothing a later tap
    // could show; an open viewer says so, and the sign-in it asks for reopens it.
    docAccess.onChange((open) => {
        if (open) { _startHuddleSubscriptionSafe(); return; }
        ++_subGen;   // a subscription still awaiting authReady must not attach after this
        const showing = _viewerOpen || _inlineWaiting();   // read before the bump below ends a render's wait
        ++_bodySeq;  // …and a render still waiting on the sanitiser must not draw after this
        if (_unsubHuddle) { _unsubHuddle(); _unsubHuddle = null; }
        _huddleData = null; _huddleFromCache = false; _sanitisedHtml = null; _sanitisedFile = null;
        _serverWaitExpired = false; _serverAsked = false; _savedNote = null;   // the next grant's tap waits for its own answer
        _huddleState = 'locked';
        _clearDeadline();
        if (showing) {
            _autoOpen = true; _autoOpened = false;
            showLockedMessage();
        }
    });

    // A COLD TAP ON A LOCKED CALENDAR IS ANSWERED AT THE ANSWER (`accessDecided`). Granted, the subscription opens the
    // Huddle. Refused, the viewer says what unlocks it, never the sign-in card alone. No answer: it keeps waiting,
    // unbounded.
    // A CARRIED TAP IS FOR THE SIGN-IN'S RELOAD ALONE. `pagehide` cannot tell that reload from a manual one, but the
    // next load can: after a sign-in it is granted. So a carried tap still refused at the answer is DROPPED without a
    // word.
    Promise.resolve(accessDecided)
        .catch(() => {})
        .then(() => {
            _decided = true;
            const carried = _carriedTap, cold = _coldTap;
            _carriedTap = false; _coldTap = false;
            if (!_autoOpen || _autoOpened || docAccess.has()) return;   // nothing waiting, or the grant has it
            if (carried) { _autoOpen = false; _openCountPending = false; return; }
            // A tap still waiting in the viewer, or the cold one: a message closed to reach the sign-in form must not come
            // back over that form.
            if (_viewerOpen ? _loadingSeq === _bodySeq : cold) showLockedMessage();
        });

    // Back in sight mid-load, or after an error (which ends an onSnapshot listener): subscribe again. Never stacks.
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) _awaySinceAnswer = true;
        else if (docAccess.has() && (_huddleState === 'loading' || _huddleState === 'error')) {
            _startHuddleSubscriptionSafe();
        }
    });
}
