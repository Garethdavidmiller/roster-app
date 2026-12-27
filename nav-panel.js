// @ts-check
/**
 * nav-panel.js — Slide-out navigation panel, shared by every app page.
 *
 * Injects overlay + drawer HTML into document.body and wires the burger (#navMenuBtn). One pushed history entry, as
 * overlay.js's lightboxes have, so Android Back closes the panel.
 *
 * Usage (once, after DOM is ready): initNavPanel({ currentPage: 'calendar', memberName, onSignOut }). Omit memberName +
 * onSignOut to suppress the footer; `beforeSignOut` returns false to CANCEL — the push record is released only after it
 * agrees.
 *
 * ── WHAT THIS FILE KEEPS, AND WHAT IT HANDS OUT ──
 * This file is the drawer's COORDINATOR: its open/close, its ONE history entry (shared with its two lightboxes, and
 * claimed from overlay.js's stack while live), the delegated click every row goes through, the Tab trap, sign-out and
 * the reset. The rest, each with its reasoning in its own header, is wired from `initNavPanel`:
 *   · nav-panel-markup.js      — the HTML, drawn from nav-destinations.js's data
 *   · nav-drawer-lightboxes.js — the info panel and App Notices, and their one shared lifecycle
 *   · nav-latest-doc.js        — the document rows' one-tap open
 *   · nav-bell.js              — the footer's notification bell
 *   · nav-guide-fold.js        — the Reference fold and the guide search's lazy load
 * Every flag stays HERE, because the reset and the Back handler read them all at once.
 *
 * ── FOUR ZONES, ONE IDIOM EACH ──
 * **Pills** = go to a page · **Latest** = the documents you open on a shift · **Travel** = ONE row opening the Travel
 * sheet of websites, each in a new tab, marked ↗ (owner) · **Reference** = look something up. Consequences that look
 * like taste and are not:
 *   · **The current page's pill is drawn inert (`aria-current`), NOT omitted**, so the drawer is a map of the app.
 *   · **Settings is a PILL, not a pinned link.** It is a page; as a row it forced a zone of its own.
 *   · **Pills are one per row, full width — that is ARITHMETIC.** The drawer has 256px for them, so two to a row
 *     leaves 124px each, and a tile with "Links Selector" beside it needs 151.
 *   · **Reference is EXPANDED by default** (owner): a collapsed section is one you have to know is there, and the
 *     guides are what a reader does not know to look for. Signed-in, that costs 194px of drawer scroll at 360×640 and
 *     NOTHING at 390×844. To collapse it again, flip `aria-expanded` and re-add `hidden` on the list, and change
 *     nothing else.
 *   · **`aria-expanded` is the ONLY state.** The arrow's rotation and the count chip (shown only while collapsed) are
 *     both CSS-keyed to it; a second `.open` class drifted from it and left the arrow pointing down over an open
 *     section.
 */

import { releaseDevicePush } from './notif.js';
import { getLatestCircular, getLatestNewsletter, getLatestHuddle } from './firebase-client.js';
import { newsletterInMenu, DOC_DATES_CHANGED } from './newsletter-recency.js';
import { docDateLabel, huddleOpensAsFile } from './doc-dates.js';
import { lockBodyScroll, unlockBodyScroll, suppressNextPop, registerPopInterceptor, whenHistorySettled, watchScrollFade } from './overlay.js';
import { recordOpen } from './usage-reporter.js';
import { injectNavPanel } from './nav-panel-markup.js';
import { createDrawerLightboxes, FOCUS_DELAY_MS } from './nav-drawer-lightboxes.js';
import { readAgainHref } from './notice-archive.js';
import { createLatestDocOpener } from './nav-latest-doc.js';
import { wireNavBell } from './nav-bell.js';
import { wireGuideFold } from './nav-guide-fold.js';
import { isNavRail, setNavRail } from './nav-rail.js';
import { wireDrawerDrag } from './drawer-drag.js';


/**
 * This page's bare filename, for the `?from=` hint on a guide link, so the guide's ← comes back HERE. A directory URL
 * means the calendar; the guide checks it against an allowlist.
 * @returns {string}
 */
function _currentPageFile() {
    return window.location.pathname.split('/').pop() || 'index.html';
}

/** Is this document the Calendar — the app's root, as a directory or as `index.html`? There a `./#…` link must be a
 *  hash change, never a navigation: from an explicit /index.html it resolves to `/#…`, a full reload. */
const _onCalendarPage = () => /(^|\/)(index\.html)?$/.test(window.location?.pathname ?? '');

let _panelOpen      = false;
// A single history entry, shared by the panel and any lightbox opened from inside it, so Android Back pops exactly one.
let _historyPushed  = false;
/** This opening's own history-entry marker: a pop that LANDS on it removed an entry ABOVE the drawer (a dialog), so the
 *  drawer stays. Per opening, so a leftover from before a reload never passes for it. */
let _navEntry = 0;
const _landedOnOwnEntry = () => history.state?.mybNavPanel === _navEntry;
/** This page's address, read where the module may run without one (the unit tests' fake window). */
const _hereHref = () => String(globalThis.location?.href ?? '');
/** The address the drawer's entry was pushed at, which the entry BENEATH it has too, so a Back lands there. */
let _entryHref = '';
/** Push the drawer's ONE entry, with a fresh marker. */
function _pushDrawerEntry() {
    _navEntry = Date.now() + Math.random();
    _entryHref = _hereHref();
    history.pushState({ mybNavPanel: _navEntry }, '');
    _historyPushed = true;
}

// ── A NOTIFICATION TAPPED WITH THE DRAWER OPEN ──
// A tap is a hash navigation pushed ON TOP of the drawer's entry; its popstate closes the drawer, but the entry stays
// beneath, and a later Back on it does nothing. A Back lands at the address the drawer was pushed at, a tap somewhere
// else: so a pop at another address marks the entry LEFT BEHIND, and a pop that later lands on it steps off it again.
/** The marker of a drawer entry a tap left in the history beneath it, or 0. */
let _leftBehind = 0;
/** Step off the drawer's left-behind entry when a pop lands on it, and never off any other entry. */
function _stepOffLeftBehind() {
    if (!_leftBehind || history.state?.mybNavPanel !== _leftBehind) return;
    _leftBehind = 0;
    suppressNextPop();
    history.back();
}
let _infoOpen = false;
let _noticesOpen    = false;

// Claim the drawer's live entry with overlay.js's shared popstate handler, or Back also pops an UNRELATED overlay
// handler — unless the pop LANDED on the drawer's own entry: then a dialog above it was popped, which owns that Back.
registerPopInterceptor(() => _historyPushed && !_landedOnOwnEntry());
// Held so resetNavPanel() can remove them: a stale copy would consume the shared flags against a detached panel.
/** @type {any} */ let _docKeydownHandler = null;
/** The live rows' refresh, held so a reset can take its listeners away (`initNavPanel`). @type {(() => void)|null} */ let _liveRowsHandler = null;
/** @type {any} */ let _popstateHandler   = null;
// Held for the same reason: a surviving copy could steal the REBUILT drawer's history entry on Escape.
/** @type {any[]} */ let _navLbKeyHandlers = [];
// The body's "more below" fade, from open to close.
/** @type {() => void} */ let _stopBodyFade = () => {};

const LIVE_ROW_EVENTS = Object.freeze(['visibilitychange', 'myb:notif-changed']);   // the second is notif.js's announcement

/**
 * Tear down an initialised nav panel so initNavPanel() can rebuild it with a different identity (a session ended in
 * place, page-session.js; an in-place sign-in, calendar-drawer.js).
 */
export function resetNavPanel() {
    // Balance the scroll lock for ANY open surface: the two lightboxes hold their OWN lock with the panel closed.
    if (_panelOpen || _infoOpen || _noticesOpen) unlockBodyScroll();
    // The clone-replace below drops only the BURGER's listeners; a surviving document or window one would leave the
    // rebuilt drawer stuck open.
    if (_docKeydownHandler) { document.removeEventListener('keydown', _docKeydownHandler); _docKeydownHandler = null; }
    if (_popstateHandler)   { window.removeEventListener('popstate', _popstateHandler);   _popstateHandler = null; }
    if (_liveRowsHandler)   { window.removeEventListener(DOC_DATES_CHANGED, _liveRowsHandler); for (const e of LIVE_ROW_EVENTS) document.removeEventListener(e, _liveRowsHandler); _liveRowsHandler = null; }
    _navLbKeyHandlers.forEach(fn => document.removeEventListener('keydown', fn));
    _navLbKeyHandlers = [];
    _stopBodyFade(); _stopBodyFade = () => {};
    ['navPanel', 'navPanelOverlay', 'navInfoLightbox', 'navNoticesLightbox']
        .forEach(id => document.getElementById(id)?.remove());
    const burger = document.getElementById('navMenuBtn');
    if (burger) {
        // Clone-replace drops every listener; removing the guard attribute lets the next initNavPanel run.
        const fresh = /** @type {HTMLElement} */ (burger.cloneNode(true));
        fresh.removeAttribute('data-nav-panel-init');
        fresh.setAttribute('aria-expanded', 'false');
        burger.replaceWith(fresh);
    }
    // CONSUME A LIVE DRAWER ENTRY, or the next Back pops it and nothing answers. A caller that pushes history straight
    // after waits on `whenHistorySettled`.
    if (_historyPushed) { suppressNextPop(); history.back(); }
    _panelOpen = false;
    _historyPushed = false;
    _infoOpen = false;
    _noticesOpen = false;
}

/** What a drawer row marked `data-opens-over` opens over the page, by that mark. */
const OPENS_OVER = /** @type {Record<string, (authReady: Promise<unknown>) => Promise<void>>} */ ({
    glossary: () => import('./tips-lightbox.js').then(m => m.openGlossary()),
    travel:   (authReady) => import('./travel-sheet.js').then(m => m.openTravelSheet({ ready: authReady })),
});

/**
 * The opener for a tap on (or inside) a row marked `data-opens-over`, or null for any other tap.
 * @param {Element} target
 * @returns {((authReady: Promise<unknown>) => Promise<void>) | null}
 */
function opensOverFor(target) {
    const kind = /** @type {HTMLElement|null} */ (target.closest('[data-opens-over]'))?.dataset.opensOver ?? '';
    return Object.hasOwn(OPENS_OVER, kind) ? OPENS_OVER[kind] : null;
}

/** A click that follows a link here, not into a new tab or window. @param {MouseEvent} e */
const _isPlainClick = e => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

/**
 * Initialise the navigation panel for the current page.
 * @param {{ currentPage?: 'calendar'|'admin'|'paycalc'|'operations'|'settings'|'newlink'|'selector', memberName?: string|null, onSignOut?: (() => void)|null, beforeSignOut?: (() => boolean|Promise<boolean>)|null, isAdmin?: boolean, canOpenNewlink?: boolean, canOpenSelector?: boolean, isNotOtherStaff?: boolean, onLogoClick?: (() => void)|null, onReadNotice?: ((id: string) => boolean)|null, authReady?: Promise<any>, canReadDocuments?: () => boolean }} opts
 *   canReadDocuments — a THUNK: may the document links read? With none it is `!!memberName`, never "yes": offline the
 *   cache answers with no rule asked (calendar-doc-access.js).
 *   authReady — resolves once a Firebase session exists; awaited before a document is read (AUTH_AND_SESSIONS.md → "The
 *   two-phase load (E1)"). Each page passes its own.
 *   onLogoClick — opens the page's About lightbox when the drawer logo is tapped.
 *   onReadNotice — the page that HOLDS the notices (the Calendar) opens one by its record's id; true when it did. Any
 *   other page passes none, and "Read in full" leads to the Calendar (`readAgainHref`, notice-archive.js).
 *   isNotOtherStaff — the one gate that defaults to TRUE (nav-destinations.js → `otherStaffHidden` says why).
 */
export function initNavPanel({ currentPage = 'calendar', memberName = null, onSignOut = null, beforeSignOut = null, isAdmin = false, canOpenNewlink = false, canOpenSelector = false, isNotOtherStaff = true, onLogoClick = null, onReadNotice = null, authReady = Promise.resolve(), canReadDocuments = () => !!memberName } = {}) {
    // For the anonymous open-counters' exclusion: the SIGNED-IN name, never a selected member. Never stored —
    // only asked of `leftOutOfCounts` (usage-reporter.js).
    const _usageId = memberName;
    const burger = /** @type {HTMLElement} */ (document.getElementById('navMenuBtn'));
    if (!burger) return;
    if (burger.dataset.navPanelInit) return;
    burger.dataset.navPanelInit = '1';
    burger.setAttribute('aria-haspopup', 'dialog');
    burger.setAttribute('aria-controls', 'navPanel');
    burger.setAttribute('aria-expanded', 'false');

    injectNavPanel(currentPage, memberName, onSignOut, { isAdmin, canOpenNewlink, canOpenSelector, isNotOtherStaff });

    const panel    = /** @type {HTMLElement} */ (document.getElementById('navPanel'));
    const overlay  = /** @type {HTMLElement} */ (document.getElementById('navPanelOverlay'));
    const closeBtn = document.getElementById('navPanelClose');
    if (!panel || !overlay) return;
    if (isNavRail()) setNavRail(true);   // a rebuilt drawer is written closed

    function openPanel() {
        if (_panelOpen) return;   // ONCE: two taps on a busy page locked the scroll twice, and one close left it locked
        _panelOpen = true;
        panel.removeAttribute('aria-hidden');
        overlay.removeAttribute('aria-hidden');
        overlay.classList.add('open');
        panel.classList.add('open');
        burger.setAttribute('aria-expanded', 'true');
        lockBodyScroll();
        if (!_historyPushed) _pushDrawerEntry();
        _stopBodyFade(); _stopBodyFade = watchScrollFade(/** @type {HTMLElement|null} */ (panel.querySelector('.nav-panel-body')));
        _refreshLiveRows();
        // Once the slide has started, so a screen reader announces the dialog, not the ✕ alone — and unless the drawer
        // has closed since. A browser refuses what is still hidden, as the drawer is until its first frame, so on a phone
        // held up at that moment it is asked again, a frame at a time: asked once, the keyboard stayed behind the menu.
        let asks = 30;
        const takeKeyboard = () => {
            if (!_panelOpen) return;
            closeBtn?.focus();
            if (document.activeElement !== closeBtn && asks-- > 0) requestAnimationFrame(takeKeyboard);
        };
        setTimeout(takeKeyboard, FOCUS_DELAY_MS);
    }

    // Shared closed-state DOM mutations. Focus inside the panel moves OUT first, so aria-hidden never lands on it.
    function _applyClosedState() {
        if (panel.contains?.(document.activeElement)) burger.focus();
        _panelOpen = false;
        _stopBodyFade(); _stopBodyFade = () => {};
        if (!isNavRail()) panel.setAttribute('aria-hidden', 'true');   // a rail is never hidden (nav-rail.js)
        overlay.setAttribute('aria-hidden', 'true');
        overlay.classList.remove('open');
        panel.classList.remove('open');
        burger.setAttribute('aria-expanded', 'false');
    }

    // Close via ✕, overlay tap, Escape or a swipe. Pops the entry we pushed.
    function closePanel() {
        burger.focus();          // move focus out before aria-hidden (a11y)
        _applyClosedState();
        unlockBodyScroll();
        if (_historyPushed) {
            _historyPushed = false;
            // The flag is already false when the echo pop arrives, so absorb it or it pops an unrelated handler.
            suppressNextPop();
            history.back();
        }
    }

    // From popstate: history.back() has already happened.
    function closePanelFromBack() {
        _historyPushed = false;
        burger.focus();
        _applyClosedState();
        unlockBodyScroll();
    }

    // Visual-only close for a link click: NO history.back(), which would race a hash-only link's navigation.
    function closePanelForNavigation() {
        _historyPushed = false; // consumed — popstate won't reopen the panel
        _applyClosedState();
        unlockBodyScroll();
    }

    // Visual-only close that KEEPS the entry, for the info panel opened from inside to reuse.
    function _closePanelVisualOnly() {
        _applyClosedState();
        unlockBodyScroll();
    }

    burger.addEventListener('click', openPanel);
    closeBtn?.addEventListener('click', closePanel);
    overlay.addEventListener('click', closePanel);
    wireDrawerDrag({ panel, overlay, isOpen: () => _panelOpen && !isNavRail(), close: closePanel });

    // The two lightboxes share the drawer's ONE history entry, so they are handed the three moves on it.
    const { openInfo: _openInfo, openNotices: _openNotices, infoLb, noticesLb } = createDrawerLightboxes({
        burger,
        entry: { isPushed: () => _historyPushed, push: _pushDrawerEntry, forget: () => { _historyPushed = false; } },
        info: { isOpen: () => _infoOpen, setOpen: v => { _infoOpen = v; } },
        notices: { isOpen: () => _noticesOpen, setOpen: v => { _noticesOpen = v; } },
        // Signed in only: on a locked Calendar the gate holds a notice until somebody signs in, so the tap would do
        // nothing now and open it unasked later.
        readAgain: memberName ? _readNoticeAgain : null,
    });

    /**
     * "Read in full" on an App Notices record (owner decision). On the page that holds the notice, App Notices CLOSES
     * and the notice opens once it has gone and that close's Back has landed: left under it, the drawer's entry would
     * be the step a Back from the notice's own link landed on. From any other page the entry is REPLACED with the
     * Calendar asked to open it.
     *
     * That leave goes through a LINK in the drawer, clicked here, never a bare `location.replace`: the unsaved-work
     * question (`askBeforeLeavingByDrawer`, page-session.js) hears only a link's click. The panel's own click handler
     * then leaves (`.nav-panel-read-again`).
     * @param {string} id  the record's id — one `noticeReadsAgain` names
     */
    function _readNoticeAgain(id) {
        if (onReadNotice) {
            // Faded and the scroll unlocked, or `openNoticeIfClear` finds the screen taken.
            noticesLb.close(() => whenHistorySettled(() => { onReadNotice(id); }));
            return;
        }
        // One link, kept in the panel: the question clicks it again once answered, and a detached link is not followed.
        let link = /** @type {HTMLAnchorElement|null} */ (panel.querySelector('a.nav-panel-read-again'));
        if (!link) {
            link = document.createElement('a');
            link.className = 'nav-panel-read-again';
            link.hidden = true;
            link.tabIndex = -1;
            panel.appendChild(link);
        }
        link.href = readAgainHref(id);
        link.click();
    }

    /** Leave for the Calendar asked to open a notice, once nothing stops it. @param {string} href */
    function _leaveToReadAgain(href) {
        _noticesOpen = false;
        if (_historyPushed) { _historyPushed = false; location.replace(href); }   // overwrite the drawer's same-URL entry
        else location.assign(href);
    }

    const _openLatestDoc = createLatestDocOpener({
        panel, isPanelOpen: () => _panelOpen, closePanel, _closePanelVisualOnly, _openInfo,
        canReadDocuments, authReady, _usageId,
    });

    // Close the panel before navigating so it doesn't flash behind the new page.
    panel.addEventListener('click', e => {
        const target = /** @type {Element} */ (e.target);
        const on = (/** @type {string} */ row) => /** @type {HTMLElement|null} */ (target.closest(row));
        const readAgainLink = /** @type {HTMLAnchorElement|null} */ (on('a.nav-panel-read-again'));
        if (readAgainLink) { e.preventDefault(); _leaveToReadAgain(readAgainLink.href); return; }
        const circular = on('.nav-panel-link--circular');
        if (circular) { _openLatestDoc(circular, getLatestCircular, 'circular'); return; }
        const newsletter = on('.nav-panel-link--newsletter');
        if (newsletter) { _openLatestDoc(newsletter, getLatestNewsletter, 'newsletter'); return; }
        // THE DAILY HUDDLE, IN ONE TAP WHEN IT IS A FILE (owner decision; doc-dates.js says how it knows): else the row
        // is the link to the viewer, which, locked, says why it cannot.
        const huddle = on('.nav-panel-link--huddle');
        if (huddle && huddleOpensAsFile() && canReadDocuments()) { e.preventDefault(); _openLatestDoc(huddle, getLatestHuddle, 'huddle'); return; }
        // The glossary and the Travel sheet open over this page once the drawer's popped entry has landed. Imported at
        // the tap: the drawer keeps no dependency on either. Each counts its own opening.
        const openOver = opensOverFor(target);
        if (openOver) {
            closePanel();
            whenHistorySettled(() => { openOver(authReady).catch(err => console.error('[nav-panel] opening over the page:', err)); });
            return;
        }
        if (on('.nav-panel-link--notices')) { _closePanelVisualOnly(); _openNotices(); return; }
        const guideLink = /** @type {HTMLAnchorElement|null} */ (on('.nav-panel-link--guide'));
        if (guideLink) { _followGuide(e, guideLink); return; }
        const navTarget = on('.nav-panel-pill, .nav-panel-link');
        if (navTarget) _followNav(e, navTarget);
    });

    /**
     * Guide links navigate IN THE SAME WINDOW: from the installed PWA a new tab leaves the standalone window. The same
     * replace-the-drawer-entry dance as the page pills below.
     * @param {MouseEvent} e @param {HTMLAnchorElement} guideLink
     */
    function _followGuide(e, guideLink) {
        // Anonymous open-counter (admin-excluded). The guides have no Firebase, so the ~120ms defer lets the write
        // reach the LOCAL queue. Counted when the navigation COMMITS, by `data-open-id`, never the href.
        const { openId } = guideLink.dataset;
        const _countGuideOpen = () => { if (openId) recordOpen(openId, _usageId); };
        const plainClick = _isPlainClick(e);
        // Only this page's filename, which the guide allowlists (guide-back.js).
        const dest = new URL(guideLink.href);
        dest.searchParams.set('from', _currentPageFile());
        if (plainClick && _historyPushed) {
            e.preventDefault();
            // KEEP the drawer's claim on its entry until the navigation fires, or a Back in the ~120ms runs an
            // UNRELATED overlay's close; Back cancels the navigation instead.
            _closePanelVisualOnly();   // unlocks body scroll too
            let _navTimer = 0;
            const _cancelNav = () => { clearTimeout(_navTimer); window.removeEventListener('popstate', _cancelNav); };
            _navTimer = window.setTimeout(() => {
                window.removeEventListener('popstate', _cancelNav);
                _countGuideOpen();
                _historyPushed = false;                  // consumed by the replace below
                location.replace(dest.href);
            }, 120);
            window.addEventListener('popstate', _cancelNav);
            return;
        }
        // Counted at once. A new tab: this page stays, so the drawer pops its entry, or a dead one swallows the next
        // Back. A plain click with no pushed entry (the rail) goes now, carrying `from`.
        _countGuideOpen();
        if (plainClick) { e.preventDefault(); closePanelForNavigation(); location.assign(dest.href); }
        else if (_panelOpen) closePanel();
    }

    /**
     * Same-tab page navigation (pills, real info links). A plain <a> nav would stack the destination on top of the
     * drawer's own entry, a phantom duplicate that swallows one Back, so a plain left-click REPLACES that entry (no
     * race, unlike history.back()+nav).
     * THE OTHER TWO WAYS OUT POP THE ENTRY INSTEAD: a `./#…` link on the Calendar is a hash change, set once the
     * close's Back echo has landed; and a click that leaves this page where it is (a new tab, the inert "you are here"
     * pill) closes the drawer properly.
     * @param {MouseEvent} e @param {HTMLElement} navTarget
     */
    function _followNav(e, navTarget) {
        const anchor  = navTarget.tagName === 'A' ? /** @type {HTMLAnchorElement} */ (navTarget) : null;
        const rawHref = anchor?.getAttribute('href') || '';
        const navigatesHere = !!anchor && !!rawHref && _isPlainClick(e) && anchor.target !== '_blank';
        if (navigatesHere && rawHref.startsWith('./#') && _onCalendarPage()) {
            e.preventDefault();
            if (_panelOpen) closePanel();
            whenHistorySettled(() => { location.hash = rawHref.slice(2); });
        } else if (navigatesHere && _panelOpen && _historyPushed) {
            e.preventDefault();
            closePanelForNavigation();
            location.replace(anchor.href);
        } else if (_panelOpen) {            // a hand-off click can come with the drawer shut
            if (navigatesHere) closePanelForNavigation();   // no entry of ours to replace: the <a> navigates
            else closePanel();              // this page stays: pop the entry, as ✕ does
        }
    }

    const signOutBtn = document.getElementById('navSignOutBtn');
    let signingOut = false;   // a second tap during the close fade stacked two "Sign out anyway?"
    signOutBtn?.addEventListener('click', async () => {
        if (signingOut) return;
        signingOut = true;
        // POP the drawer's history entry and let it land first, or it is a ghost entry under the dialog.
        closePanel();
        await new Promise((resolve) => whenHistorySettled(() => resolve(undefined)));
        try {   // a throw re-arms the button rather than leaving it dead until a reload
            // Ask FIRST: a cancelled sign-out must keep the push record.
            if (beforeSignOut && await beforeSignOut() === false) { signingOut = false; return; }
            // Release this device's push record WHILE still signed in (only its owner may delete it), so targeted
            // notices stop reaching a device they have left. Best-effort; never blocks sign-out.
            await releaseDevicePush();
            onSignOut?.();
        } catch (err) { signingOut = false; console.error('[nav-panel] sign-out failed:', err); }
    });

    // About pushes its OWN entry: it opens only once the drawer's pop has LANDED, or the queued back() consumes it.
    const brandBtn = document.getElementById('navPanelBrand');
    brandBtn?.addEventListener('click', () => {
        closePanel();
        whenHistorySettled(() => onLogoClick?.());
    });

    wireGuideFold();

    const _refreshBell = wireNavBell({ currentPage, isPanelOpen: () => _panelOpen, _closePanelVisualOnly, _openInfo });

    /** THE ROWS THAT CHANGE WITH THE PAGE OPEN — the bell, the Newsletter's row and each document's date. Refreshed on
     *  opening, when a date or notifications change, when the page comes back into view, AND once as it is built: on a
     *  wide screen the menu is a RAIL that never opens (nav-rail.js). */
    function _refreshLiveRows() {
        _refreshBell();
        const nl = panel.querySelector('.nav-panel-link--newsletter')?.parentElement; if (nl) nl.hidden = !newsletterInMenu();
        panel.querySelectorAll('[data-doc-date]').forEach(el => {
            const words = docDateLabel(/** @type {any} */ (/** @type {HTMLElement} */ (el).dataset.docDate));
            if (el.textContent !== words) el.textContent = words;
        });
    }
    _liveRowsHandler = () => { if (document.visibilityState === 'visible') _refreshLiveRows(); };
    window.addEventListener(DOC_DATES_CHANGED, _liveRowsHandler); for (const e of LIVE_ROW_EVENTS) document.addEventListener(e, _liveRowsHandler);
    // After the first frame, so it never holds the splash.
    (globalThis.requestAnimationFrame ?? setTimeout)(() => setTimeout(_refreshLiveRows));

    // For resetNavPanel's teardown.
    _navLbKeyHandlers = [infoLb.onKey, noticesLb.onKey];

    // Escape closes; Tab is trapped in the open panel (escaped focus is pulled back).
    _docKeydownHandler = (/** @type {KeyboardEvent} */ e) => {
        if (!_panelOpen) return;
        // ONLY THE TOPMOST SURFACE TAKES THE KEYBOARD: under a dialog, one Escape would close both and Tab leave it.
        if (document.querySelector('.lb-overlay.open')) return;
        if (e.key === 'Escape') { closePanel(); return; }
        if (e.key === 'Tab') {
            // The guide search box is a stop too, or in a drawer with no footer Tab leaves the drawer from it.
            const focusable = /** @type {HTMLElement[]} */ (Array.from(panel.querySelectorAll(
                'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
            ))).filter(el => el.offsetParent !== null); // visible only — skip the collapsed Guides links
            if (focusable.length === 0) return;
            const first  = focusable[0];
            const last   = focusable[focusable.length - 1];
            const active = document.activeElement;
            if (e.shiftKey) {
                if (active === first || !panel.contains(active)) {
                    e.preventDefault();
                    last.focus();
                }
            } else {
                if (active === last || !panel.contains(active)) {
                    e.preventDefault();
                    first.focus();
                }
            }
        }
    };
    document.addEventListener('keydown', _docKeydownHandler);

    // Android Back closes whichever is open — the two lightboxes first, as they share the entry.
    _popstateHandler = () => {
        if (!_historyPushed) { _stepOffLeftBehind(); return; }
        // What was popped sat ABOVE the drawer's entry — a dialog's Back, or the echo of its Cancel, which overlay.js
        // absorbs but cannot stop reaching this listener. Not ours.
        if (_landedOnOwnEntry()) return;
        // Not at the address the entry was pushed at: a tap's hash navigation sits above it, so the entry is still
        // there beneath. The drawer closes all the same, and steps off the entry later.
        if (_hereHref() !== _entryHref) _leftBehind = _navEntry;
        if (_infoOpen) { infoLb.closeFromBack(); return; }
        if (_noticesOpen)   { noticesLb.closeFromBack(); return; }
        closePanelFromBack();
    };
    window.addEventListener('popstate', _popstateHandler);
}
