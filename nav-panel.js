// @ts-check
/**
 * nav-panel.js — Slide-out navigation panel, shared by every app page.
 *
 * Injects overlay + drawer HTML into document.body and wires the burger (#navMenuBtn), with the pushState /
 * popstate pattern of overlay.js's lightboxes, so Android Back closes the panel.
 *
 * Usage (once, after DOM is ready): initNavPanel({ currentPage: 'calendar', memberName, onSignOut }). Omit
 * memberName + onSignOut to suppress the footer; `beforeSignOut` returns false to CANCEL — the push record is
 * released only after it agrees. The footer's bell: nav-bell.js (the push logic is notif.js's).
 *
 * ── WHAT THIS FILE KEEPS, AND WHAT IT HANDS OUT ─────────────────────────────────────────────────
 * This file is the drawer's COORDINATOR: its open/close, its ONE history entry (shared with its two
 * lightboxes, and claimed from overlay.js's stack while live), the delegated click every link, pill and guide
 * row goes through, the Tab trap, sign-out and the reset. The rest, each with its reasoning in its own
 * header, is wired from `initNavPanel`:
 *   · nav-panel-markup.js      — the HTML, drawn from nav-destinations.js's data
 *   · nav-drawer-lightboxes.js — the info panel and App Notices, and their one shared lifecycle
 *   · nav-latest-doc.js        — the Circular and Newsletter rows' one-tap open
 *   · nav-bell.js              — the footer's notification bell
 *   · nav-guide-fold.js        — the Reference fold and the guide search's lazy load
 * Each is handed only what it needs — a getter for a flag, the close it may call — and every flag stays HERE,
 * because the reset and the Back handler read them all at once.
 *
 * ── FOUR ZONES, ONE IDIOM EACH ──────────────────────────────────────────────────────────────────
 * One idiom per zone (five competing treatments were what "cluttered" meant): **pills** = go to a page ·
 * **Latest** = the documents you open on a shift · **Trains** = another website, in a new tab, marked ↗
 * (owner, 20 Dec 2026) · **Reference** = look something up. Three consequences that look like taste and are not:
 *   · **Settings is a PILL, not a pinned link.** It is a page; as an Information-style row it
 *     forced a zone of its own.
 *   · **Pills are one per row, full width — that is ARITHMETIC.** The drawer is 260px, so a 2-col
 *     grid gives 110px while "📅 Calendar" needs 135 and "⚙️ Settings" 118. Content-width flex
 *     cannot pair Calendar with anything either (135 + the smallest, 86, blows the 220px budget).
 *   · **Reference is EXPANDED by default** (owner): a collapsed section is one you have to know is
 *     there, and the guides are exactly what a reader does not know to look for. Measured signed-in,
 *     expanded costs 194px of drawer scroll at 360×640 and NOTHING at 390×844. To collapse it again,
 *     flip `aria-expanded` and re-add `hidden` on the list — and change nothing else, because:
 * **`aria-expanded` is the ONLY state.** The arrow's rotation and the count chip's visibility are both
 * CSS-keyed to it; a second `.open` class drifted from it (the arrow pointed down over an open section for
 * good). The count chip is the COLLAPSED-state affordance, hidden by CSS while expanded, where the rows are the count.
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

// The drawer's destinations — NAV_PAGES, NAV_INFORMATION, NAV_GUIDES, SECTION_MODS — and the pill
// filter are DATA, in nav-destinations.js: imported by the tests rather than read out of this file as
// text, and by the modules that draw them (nav-panel-markup.js, nav-drawer-lightboxes.js, nav-guide-fold.js).

/**
 * This page's bare filename, for the `?from=` hint on a guide link so the guide's ← comes back HERE instead
 * of its default. A directory URL ("/", "/roster-app/") means the calendar; the guide checks it against an
 * allowlist, so an odd value is ignored.
 * @returns {string}
 */
function _currentPageFile() {
    return window.location.pathname.split('/').pop() || 'index.html';
}

/** Is this document the Calendar — the app's root, as a directory or as `index.html`? There a `./#…` link is
 *  only a hash change, so the drawer must not let it navigate (`./#…` from an explicit /index.html resolves
 *  to `/#…`: a full reload where a hash change was meant). */
const _onCalendarPage = () => /(^|\/)(index\.html)?$/.test(window.location?.pathname ?? '');

let _panelOpen      = false;
// A single shallow history entry, shared by the panel and any lightbox that
// opens from inside it — so Android Back pops exactly one entry.
let _historyPushed  = false;
/** This opening's own history-entry marker: a pop that LANDS on it removed an entry ABOVE the
 *  drawer (a dialog), so the drawer stays. Per opening, so a pre-reload leftover never passes for it. */
let _navEntry = 0;
const _landedOnOwnEntry = () => history.state?.mybNavPanel === _navEntry;
/** This page's address, read where the module may run without one (the unit tests' fake window). */
const _hereHref = () => String(globalThis.location?.href ?? '');
/** The address the drawer's entry was pushed at — so the entry BENEATH it has it too, and a Back lands there. */
let _entryHref = '';
/** Push the drawer's ONE entry — shared by the panel and its two lightboxes — with a fresh marker. */
function _pushDrawerEntry() {
    _navEntry = Date.now() + Math.random();
    _entryHref = _hereHref();
    history.pushState({ mybNavPanel: _navEntry }, '');
    _historyPushed = true;
}

// ── A NOTIFICATION TAPPED WITH THE DRAWER OPEN ──────────────────────────────────────────────────────────────
// A tap is a hash navigation pushed ON TOP of the drawer's entry; its popstate closes the drawer, but the entry
// stays beneath, and once the page takes the tap's entry off one Back does nothing. A Back lands at the address
// the drawer was pushed at, a tap somewhere else: so a pop at another address marks the entry LEFT BEHIND, and a
// pop that later lands on it (nothing pushed above) steps off it again.
/** The marker of a drawer entry a tap left in the history beneath it, or 0. */
let _leftBehind = 0;
/** Step off the drawer's left-behind entry when a pop lands on it. Never on any other entry: the marker is
 *  per opening, and a viewer pushed above it in the meantime has its own Back. */
function _stepOffLeftBehind() {
    if (!_leftBehind || history.state?.mybNavPanel !== _leftBehind) return;
    _leftBehind = 0;
    suppressNextPop();   // the echo is ours, not a Back press
    history.back();
}
let _comingSoonOpen = false;
let _noticesOpen    = false;

// Claim the drawer's live entry with overlay.js's shared popstate handler, or Back also pops an UNRELATED
// overlay handler. Module level, so it survives resets. …Unless the pop LANDED on the drawer's own entry:
// then a dialog over the drawer (or its two lightboxes) was popped, and that dialog owns its own Back.
registerPopInterceptor(() => _historyPushed && !_landedOnOwnEntry());
// initNavPanel's keydown + popstate handlers, held so resetNavPanel() can remove them: a stale copy
// would consume the shared flags against a detached panel.
/** @type {any} */ let _docKeydownHandler = null;
/** The live rows' refresh, held so a reset can take its listeners away (`initNavPanel`). @type {(() => void)|null} */ let _liveRowsHandler = null;
/** @type {any} */ let _popstateHandler   = null;
// The coming-soon / notices lightbox keydown handlers, held so resetNavPanel can remove them too — a
// surviving copy could steal the REBUILT drawer's history entry on Escape.
/** @type {any[]} */ let _navLbKeyHandlers = [];
// The body's "more below" fade, as every scrolling lightbox wears; open to close.
/** @type {() => void} */ let _stopBodyFade = () => {};

/**
 * Tear down an initialised nav panel so initNavPanel() can rebuild it with a different identity: it
 * self-guards and `injectNavPanel` APPENDS its DOM. Callers: page-session.js (a session ended in place), and
 * the in-place sign-in of calendar-drawer.js. Removes the DOM, drops the burger's
 * listeners (clone-replace) and clears the guard.
 */
export function resetNavPanel() {
    // Balance the scroll lock for ANY open surface: the coming-soon / notices lightboxes hold their
    // OWN lockBodyScroll with the panel closed (unlockBodyScroll is depth-counted and depth-0-safe).
    if (_panelOpen || _comingSoonOpen || _noticesOpen) unlockBodyScroll();
    // Remove the previous init's document/window listeners (the clone-replace below drops only the
    // BURGER's): a surviving copy would fire first and leave the rebuilt drawer stuck open.
    if (_docKeydownHandler) { document.removeEventListener('keydown', _docKeydownHandler); _docKeydownHandler = null; }
    if (_popstateHandler)   { window.removeEventListener('popstate', _popstateHandler);   _popstateHandler = null; }
    if (_liveRowsHandler)   { window.removeEventListener(DOC_DATES_CHANGED, _liveRowsHandler); document.removeEventListener('visibilitychange', _liveRowsHandler); _liveRowsHandler = null; }
    _navLbKeyHandlers.forEach(fn => document.removeEventListener('keydown', fn));
    _navLbKeyHandlers = [];
    _stopBodyFade(); _stopBodyFade = () => {};
    ['navPanel', 'navPanelOverlay', 'navComingSoonLightbox', 'navNoticesLightbox']
        .forEach(id => document.getElementById(id)?.remove());
    const burger = document.getElementById('navMenuBtn');
    if (burger) {
        // Clone-replace drops every listener wired in the previous initNavPanel; removing the guard
        // attribute lets the next initNavPanel treat the fresh burger as un-initialised.
        const fresh = /** @type {HTMLElement} */ (burger.cloneNode(true));
        fresh.removeAttribute('data-nav-panel-init');
        fresh.setAttribute('aria-expanded', 'false');
        burger.replaceWith(fresh);
    }
    // CONSUME A LIVE DRAWER ENTRY: left behind, the next Back popped it and nothing answered.
    // The echo is absorbed; a caller that pushes history straight after waits on `whenHistorySettled`.
    if (_historyPushed) { suppressNextPop(); history.back(); }
    _panelOpen = false;
    _historyPushed = false;
    _comingSoonOpen = false;
    _noticesOpen = false;
}

/**
 * Initialise the navigation panel for the current page.
 * @param {{ currentPage?: 'calendar'|'admin'|'paycalc'|'operations'|'settings'|'links'|'trains'|'newlink'|'selector', memberName?: string|null, onSignOut?: (() => void)|null, beforeSignOut?: (() => boolean|Promise<boolean>)|null, isAdmin?: boolean, isLinksDesigner?: boolean, canOpenNewlink?: boolean, canOpenSelector?: boolean, isNotOtherStaff?: boolean, onLogoClick?: (() => void)|null, onReadNotice?: ((id: string) => boolean)|null, authReady?: Promise<any>, canReadDocuments?: () => boolean }} opts
 *   canReadDocuments — a THUNK: may the two document links read? With none it is `!!memberName`, never
 *   "yes": offline the cache answers with no rule asked (calendar-doc-access.js).
 *   authReady — resolves once a Firebase session exists; awaited before the Circular/Newsletter
 *   read (AUTH_AND_SESSIONS.md → "The two-phase load (E1)"). Each page passes its own (calendar: `calendarAuthReady`; the
 *   authenticated pages: `sessionReady`). Defaults to already-resolved.
 *   onLogoClick — opens the page's About lightbox when the drawer logo is tapped (a sub-page's
 *   header logo goes back to the calendar, so About lives here).
 *   onReadNotice — the page that HOLDS the notices App Notices can show again (the Calendar) opens one by its
 *   record's id, once the drawer has gone; true when it did. Any other page passes none, and "Read in full" leads to
 *   the Calendar instead (`readAgainHref`, notice-archive.js).
 *   isNotOtherStaff — the one gate that defaults to TRUE (nav-destinations.js → `otherStaffHidden` says why).
 */
export function initNavPanel({ currentPage = 'calendar', memberName = null, onSignOut = null, beforeSignOut = null, isAdmin = false, isLinksDesigner = false, canOpenNewlink = false, canOpenSelector = false, isNotOtherStaff = true, onLogoClick = null, onReadNotice = null, authReady = Promise.resolve(), canReadDocuments = () => !!memberName } = {}) {
    // Identity for the anonymous open-counters' admin-exclusion: the SIGNED-IN name, never a selected member
    // (on the station PC, whichever row was picked last). Never stored — only compared against
    // CONFIG.ADMIN_NAMES (usage-reporter.js).
    const _usageId = memberName;
    const burger = /** @type {HTMLElement} */ (document.getElementById('navMenuBtn'));
    if (!burger) return;
    if (burger.dataset.navPanelInit) return;
    burger.dataset.navPanelInit = '1';
    burger.setAttribute('aria-haspopup', 'dialog');
    burger.setAttribute('aria-controls', 'navPanel');
    burger.setAttribute('aria-expanded', 'false');

    injectNavPanel(currentPage, memberName, onSignOut, { isAdmin, isLinksDesigner, canOpenNewlink, canOpenSelector, isNotOtherStaff });

    const panel    = /** @type {HTMLElement} */ (document.getElementById('navPanel'));
    const overlay  = /** @type {HTMLElement} */ (document.getElementById('navPanelOverlay'));
    const closeBtn = document.getElementById('navPanelClose');
    if (!panel || !overlay) return;
    if (isNavRail()) setNavRail(true);   // a rebuilt drawer is written closed; on a wide screen it stands as the rail

    function openPanel() {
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
        // Focus once the slide has started, so a screen reader announces the dialog's heading, not the ✕ alone —
        // unless the drawer has closed since (the ✕ would take focus in a panel already aria-hidden).
        setTimeout(() => { if (_panelOpen) closeBtn?.focus(); }, FOCUS_DELAY_MS);
    }

    // Shared closed-state DOM mutations. Focus inside the panel moves OUT first (to the burger), so aria-hidden never
    // lands on it, the visual-only closes too; it steals nothing (what opens next focuses later; a navigation leaves).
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

    // Close via ✕, overlay tap, Escape or a swipe (drawer-drag.js). Pops the entry we pushed.
    function closePanel() {
        burger.focus();          // move focus out before aria-hidden (a11y)
        _applyClosedState();
        unlockBodyScroll();
        if (_historyPushed) {
            _historyPushed = false;
            // The flag is already false when the echo pop arrives, so absorb it explicitly or it
            // reaches the overlay STACK and pops an unrelated handler.
            suppressNextPop();
            history.back(); // removes the state we pushed — triggers popstate
        }
    }

    // Called from popstate — history.back() already happened, don't call it again.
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

    // The drawer's two lightboxes — the info panel and App Notices — share the drawer's ONE history entry, so
    // they are handed the three moves on it, and their open flags stay here (nav-drawer-lightboxes.js).
    const { openComingSoon: _openComingSoon, openNotices: _openNotices, csLb, noticesLb } = createDrawerLightboxes({
        burger,
        entry: { isPushed: () => _historyPushed, push: _pushDrawerEntry, forget: () => { _historyPushed = false; } },
        comingSoon: { isOpen: () => _comingSoonOpen, setOpen: v => { _comingSoonOpen = v; } },
        notices: { isOpen: () => _noticesOpen, setOpen: v => { _noticesOpen = v; } },
        // Signed in only: on a locked Calendar the gate holds a notice until somebody signs in, so the tap would do
        // nothing now and open it unasked later. The drawer is rebuilt at a sign-in (calendar-drawer.js).
        readAgain: memberName ? _readNoticeAgain : null,
    });

    /**
     * "Read in full" on an App Notices record (owner decision). On the page that holds the notice, App Notices
     * CLOSES and the notice opens once it has gone and that close's Back has landed (`whenHistorySettled`), as the brand opens About:
     * left under it, the drawer's entry would be the step a Back from the notice's own link landed on. From any other
     * page the Calendar holds it, so App Notices' entry is REPLACED with the Calendar asked to open it, as a pill
     * replaces it with its page.
     *
     * That leave goes through a LINK in the drawer, clicked here, never a bare `location.replace`: a page with
     * unsaved work asks before a drawer link leaves (`askBeforeLeavingByDrawer`, page-session.js), and it hears only
     * a link's click — a button that navigated itself would discard unsaved work without a word. The panel's own
     * click handler then leaves, below (`.nav-panel-read-again`).
     * @param {string} id  the record's id — one `noticeReadsAgain` names
     */
    function _readNoticeAgain(id) {
        if (onReadNotice) {
            // Once App Notices has GONE — faded and the scroll unlocked, or `openNoticeIfClear` finds the screen taken
            // — and its Back has landed.
            noticesLb.close(() => whenHistorySettled(() => { onReadNotice(id); }));
            return;
        }
        // One link, kept in the panel: the question clicks it again once answered, and a link no longer in the
        // page is one a click does not follow.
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

    /** Leave for the Calendar asked to open a notice — the link `_readNoticeAgain` clicked, once nothing stops it. @param {string} href */
    function _leaveToReadAgain(href) {
        _noticesOpen = false;
        if (_historyPushed) { _historyPushed = false; location.replace(href); }   // overwrite the drawer's same-URL entry
        else location.assign(href);
    }

    // The Circular and Newsletter rows open the latest issue in one tap, and the Huddle's when it is a file (nav-latest-doc.js).
    const _openLatestDoc = createLatestDocOpener({
        panel, isPanelOpen: () => _panelOpen, closePanel, _closePanelVisualOnly, _openComingSoon, _onCalendarPage,
        canReadDocuments, authReady, _usageId,
    });

    // Close the panel before navigating so it doesn't flash behind the new page. The document rows and "App
    // Notices" are buttons: they open the latest issue or a lightbox instead.
    /**
     * The two rows that open an overlay of THIS page rather than leaving it. The glossary opens in the page's own ?
     * panel (tips-lightbox.js) once the drawer's popped entry has landed, as About does — imported at the tap: the
     * page already holds it, and the drawer keeps no dependency on it.
     * @param {Element} target the click's target @returns {boolean} true when the click was one of them, now handled
     */
    const _openPanelOverlay = (target) => {
        if (target.closest('.nav-panel-link--glossary')) {
            closePanel();
            whenHistorySettled(() => { import('./tips-lightbox.js').then(m => m.openGlossary()).catch(err => console.error('[nav-panel] glossary:', err)); });
            return true;
        }
        if (!target.closest('.nav-panel-link--notices')) return false;
        _closePanelVisualOnly();
        _openNotices();
        return true;
    };

    /**
     * A TRAINS link opens another website in a NEW TAB, and this page stays — so the default is left to happen, the
     * drawer closes properly (popping its entry, or a dead one swallows the next Back), and the tap is counted ON the
     * tap, by `data-open-id`, once a Firebase session exists: an early tap would otherwise be refused by the rules and
     * lost. Counted before the `_panelOpen` check, so a hand-off click still counts.
     * @param {Element} target the click's target @returns {boolean} true when the click was a link out, now handled
     */
    const _leaveForSite = (target) => {
        const outLink = /** @type {HTMLElement|null} */ (target.closest('.nav-panel-link--out'));
        if (!outLink) return false;
        const openId = outLink.dataset.openId;
        if (openId) authReady.then(() => recordOpen(openId, _usageId)).catch(() => { /* best-effort analytics */ });
        if (_panelOpen) closePanel();
        return true;
    };

    panel.addEventListener('click', e => {
        const readAgainLink = /** @type {HTMLAnchorElement|null} */ (/** @type {Element} */ (e.target).closest('a.nav-panel-read-again'));
        if (readAgainLink) { e.preventDefault(); _leaveToReadAgain(readAgainLink.href); return; }
        const circular = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('.nav-panel-link--circular'));
        if (circular) { _openLatestDoc(circular, getLatestCircular, 'circular'); return; }
        const newsletter = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('.nav-panel-link--newsletter'));
        if (newsletter) { _openLatestDoc(newsletter, getLatestNewsletter, 'newsletter'); return; }
        // THE DAILY HUDDLE, IN ONE TAP WHEN IT IS A FILE (owner decision): else the row is the link to the viewer.
        // Why on the tap, from what the device last heard: doc-dates.js. Locked, the viewer says why it cannot.
        const huddle = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('.nav-panel-link--huddle'));
        if (huddle && huddleOpensAsFile() && canReadDocuments()) { e.preventDefault(); _openLatestDoc(huddle, getLatestHuddle, 'huddle'); return; }
        if (_openPanelOverlay(/** @type {Element} */ (e.target))) return;
        if (_leaveForSite(/** @type {Element} */ (e.target))) return;
        // Guide links navigate IN THE SAME WINDOW: from the installed PWA a new tab leaves the standalone
        // window (Android's Custom Tab, iOS's in-app Safari sheet). The same replace-the-drawer-entry dance
        // as the page pills below; an unsaved-changes guard intercepts these like any same-tab navigation.
        const guideLink = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('.nav-panel-link--guide'));
        if (guideLink) {
            // Anonymous open-counter (admin-excluded) — the guides have no Firebase. The ~120ms defer below lets
            // the write reach the LOCAL queue; counted when the navigation COMMITS, by `data-open-id`, never the href.
            const _countGuideOpen = () => {
                const openId = guideLink.dataset.openId;
                if (openId) recordOpen(openId, _usageId);
            };
            const plainGuideClick = e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
            // `from`: the guide's ← comes back HERE (guide-back.js) — only this page's filename, which the guide allowlists.
            const dest = new URL(/** @type {HTMLAnchorElement} */ (guideLink).href);
            dest.searchParams.set('from', _currentPageFile());
            if (plainGuideClick && _historyPushed) {
                e.preventDefault();
                // KEEP the drawer's claim on its entry until the navigation fires, or a Back in the ~120ms runs
                // an UNRELATED overlay's close; Back cancels the navigation instead, which is what Back means.
                _closePanelVisualOnly();   // already unlocks body scroll — do not unlock again here
                let _navTimer = 0;
                const _cancelNav = () => {
                    clearTimeout(_navTimer);
                    window.removeEventListener('popstate', _cancelNav);
                };
                _navTimer = window.setTimeout(() => {
                    window.removeEventListener('popstate', _cancelNav);
                    _countGuideOpen();                       // committed — count it now, not on click
                    _historyPushed = false;                  // consumed by the replace below
                    location.replace(dest.href);             // overwrite the drawer's same-URL entry
                }, 120);
                window.addEventListener('popstate', _cancelNav);
                return;
            }
            // Counted at once. A new tab: this page stays, so the drawer closes properly and pops its entry, or a dead
            // entry swallows the next Back. A plain click with no pushed entry (the rail) goes now, carrying `from`.
            _countGuideOpen();
            if (plainGuideClick) { e.preventDefault(); closePanelForNavigation(); location.assign(dest.href); }
            else if (_panelOpen) closePanel();
            return;
        }
        // Same-tab page navigation (pills, Settings, real info links). The drawer's pushed entry has THIS
        // page's URL, and a plain <a> nav would stack the destination on top of it — a phantom duplicate that
        // swallows one Back. So a plain left-click REPLACES that entry via location.replace (no race, unlike
        // history.back()+nav).
        // THE OTHER TWO WAYS OUT POP THE ENTRY INSTEAD. A `./#…` link on the Calendar (the Daily Huddle) is a
        // hash change: the drawer closes properly and the hash is set once that close's Back echo has landed.
        // A click that leaves this page where it is — a new tab, or the inert "you are here" pill — closes it
        // properly too, or a dead Back press is left behind.
        const navTarget = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('.nav-panel-pill, .nav-panel-link'));
        if (navTarget) {
            const anchor  = navTarget.tagName === 'A' ? /** @type {HTMLAnchorElement} */ (navTarget) : null;
            const rawHref = anchor?.getAttribute('href') || '';
            const plainClick = e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
            const navigatesHere = !!anchor && !!rawHref && plainClick && anchor.target !== '_blank';
            if (navigatesHere && rawHref.startsWith('./#') && _onCalendarPage()) {
                e.preventDefault();
                if (_panelOpen) closePanel();
                whenHistorySettled(() => { location.hash = rawHref.slice(2); });
                return;
            }
            if (navigatesHere && _panelOpen && _historyPushed) {
                e.preventDefault();
                closePanelForNavigation();      // clear _historyPushed + visually close (no history.back)
                location.replace(/** @type {HTMLAnchorElement} */ (anchor).href);   // overwrite the drawer's same-URL entry with the destination
                return;
            }
            if (!_panelOpen) return;            // a hand-off click can come with the drawer shut
            if (navigatesHere) closePanelForNavigation();   // no entry of ours to replace: the <a> navigates
            else closePanel();                  // this page stays: pop the entry, as ✕ does
            return;
        }
    });

    // Sign-out footer button
    const signOutBtn = document.getElementById('navSignOutBtn');
    let signingOut = false;   // a second tap during the close fade stacked two "Sign out anyway?"
    signOutBtn?.addEventListener('click', async () => {
        if (signingOut) return;
        signingOut = true;
        // POP the drawer's history entry and let it land first — left under the dialog it was a ghost entry.
        closePanel();
        await new Promise((resolve) => whenHistorySettled(() => resolve(undefined)));
        try {   // a throw re-arms the button rather than leaving it dead until a reload
            // Ask FIRST: releasing before a cancelled sign-out would leave the device with no push record.
            if (beforeSignOut && await beforeSignOut() === false) { signingOut = false; return; }
            // Release this device's push record WHILE still signed in (only its owner may delete it), so
            // targeted notices stop reaching a device they have left. Best-effort; never blocks sign-out.
            await releaseDevicePush();
            onSignOut?.();
        } catch (err) { signingOut = false; console.error('[nav-panel] sign-out failed:', err); }
    });

    // The brand opens About, which pushes its OWN entry: the drawer's is POPPED first, and About opens once
    // that pop has LANDED (whenHistorySettled), or the queued back() consumes About's entry.
    const brandBtn = document.getElementById('navPanelBrand');
    brandBtn?.addEventListener('click', () => {
        closePanel();
        whenHistorySettled(() => onLogoClick?.());
    });

    // The Reference fold, and the guide search that loads on the box's first focus (nav-guide-fold.js).
    wireGuideFold();

    // Notification toggle — an in-panel action, so the panel stays open (a BLOCKED bell is the exception: its
    // tap explains itself in the info panel). Wired once; `openPanel` refreshes it on every open (nav-bell.js).
    const _refreshBell = wireNavBell({ currentPage, _closePanelVisualOnly, _openComingSoon });

    /** THE ROWS THAT CHANGE WITH THE PAGE OPEN — the bell, the Newsletter's row and each document's date — on opening, AND
     *  when a date changes (doc-dates.js, newsletter-recency.js) or the page comes back into view, AND once as it is built:
     *  on a wide screen the menu is a RAIL that never opens (nav-rail.js), and would otherwise name a stale Huddle and
     *  offer a gone account's session the bell. A closed drawer is hidden, so that first paint shows on a rail alone. */
    function _refreshLiveRows() {
        _refreshBell();
        const nl = panel.querySelector('.nav-panel-link--newsletter')?.parentElement; if (nl) nl.hidden = !newsletterInMenu();
        panel.querySelectorAll('[data-doc-date]').forEach(el => {
            const words = docDateLabel(/** @type {any} */ (/** @type {HTMLElement} */ (el).dataset.docDate));
            if (el.textContent !== words) el.textContent = words;
        });
    }
    _liveRowsHandler = () => { if (document.visibilityState === 'visible') _refreshLiveRows(); };
    window.addEventListener(DOC_DATES_CHANGED, _liveRowsHandler); document.addEventListener('visibilitychange', _liveRowsHandler);
    (globalThis.requestAnimationFrame ?? setTimeout)(() => setTimeout(_refreshLiveRows));   // after the first frame: it held the splash ~15ms

    // Register both with resetNavPanel's teardown list (an earlier init's were removed by its reset).
    _navLbKeyHandlers = [csLb.onKey, noticesLb.onKey];

    // Escape closes; Tab is trapped in the open panel (escaped focus is pulled back). Module level, for the reset.
    _docKeydownHandler = (/** @type {KeyboardEvent} */ e) => {
        if (!_panelOpen) return;
        // ONLY THE TOPMOST SURFACE TAKES THE KEYBOARD: under a dialog such as
        // Admin's "Leave this page anyway?", Tab pulled focus behind the modal and one Escape closed both.
        if (document.querySelector('.lb-overlay.open')) return;
        if (e.key === 'Escape') { closePanel(); return; }
        if (e.key === 'Tab') {
            // The guide search box is a stop too, or in a drawer with no footer one Tab from it leaves the drawer.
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

    // Android Back closes whichever overlay is open — the two lightboxes first, as they share the entry.
    _popstateHandler = () => {
        if (!_historyPushed) { _stepOffLeftBehind(); return; }
        // What was popped sat ABOVE the drawer's entry — a dialog over the drawer or over one of its two
        // lightboxes, by Back or by the echo of its own Cancel, which overlay.js absorbs but cannot stop
        // reaching this listener too. It is the dialog's pop, not ours.
        if (_landedOnOwnEntry()) return;
        // Not at the address the entry was pushed at: a tap's hash navigation pushed above it, so the entry is
        // still there beneath — the drawer closes all the same, and steps off the entry later (above).
        if (_hereHref() !== _entryHref) _leftBehind = _navEntry;
        if (_comingSoonOpen) { csLb.closeFromBack(); return; }
        if (_noticesOpen)   { noticesLb.closeFromBack(); return; }
        closePanelFromBack();
    };
    window.addEventListener('popstate', _popstateHandler);
}
