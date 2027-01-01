// @ts-check
/**
 * nav-drawer-lightboxes.js — The nav drawer's two lightboxes, the info panel (`#navInfoLightbox`: a document that
 * cannot open, a blocked bell) and App Notices (`#navNoticesLightbox`), and the ONE lifecycle they share
 * (`_drawerLightbox`).
 *
 * NOT createLightbox, AND NEVER TO BE MIGRATED TO IT (.claude/rules/nav-drawer.md). Both open from inside the drawer
 * and REUSE its one history entry, so Back from either pops that entry and the overlay stack never sees it. The entry
 * is nav-panel.js's, reached only through the three moves in `entry`; the open flags stay nav-panel.js's too, because
 * `resetNavPanel` and the drawer's popstate handler ask them with no lightbox in hand.
 */

import { lockBodyScroll, unlockBodyScroll, holdPageBehind, suppressNextPop, watchScrollFade, closeOnBackdropTap, pinCloseButton, arriving } from './overlay.js';
import { fadeOutOverlay } from './overlay-fade.js';
import { readArchivedNotices, noticeDateInFull, noticeReadsAgain } from './notice-archive.js';
import { SECTION_MODS } from './nav-destinations.js';
import { lsAvailable } from './ls.js';

/** How long after an open focus moves to the ✕: long enough for the CSS transition to have started, so a screen reader
 *  announces the dialog rather than the button alone. */
export const FOCUS_DELAY_MS = 60;
/** An overlay open over a drawer lightbox owns the keyboard: `_isTopOverlay`'s rule, read from the DOM because these
 *  share the drawer's history entry. */
const _overlayAbove = (/** @type {Element|null} */ own) => Array.from(document.querySelectorAll('.lb-overlay.open')).some(el => el !== own);

/**
 * Build the drawer's two lightboxes over the DOM nav-panel-markup.js drew, and hand back the two openers and each
 * lightbox's `closeFromBack` and `onKey`. `burger` takes focus back as either closes; `entry` is the drawer's history
 * entry — is it there, push one, and forget it (popped by the browser or by this close). `readAgain` shows a record's
 * notice again in full, for the records `noticeReadsAgain` names; with none (nobody signed in) no record offers it.
 * @param {{ burger: HTMLElement,
 *   entry: { isPushed: () => boolean, push: () => void, forget: () => void },
 *   info: { isOpen: () => boolean, setOpen: (v: boolean) => void },
 *   notices: { isOpen: () => boolean, setOpen: (v: boolean) => void },
 *   readAgain?: ((id: string) => void)|null }} drawer
 */
export function createDrawerLightboxes({ burger, entry, info, notices: noticesFlag, readAgain = null }) {
    // The info panel.
    const infoLightbox = document.getElementById('navInfoLightbox');
    const infoClose    = document.getElementById('navInfoClose');
    const infoTitle    = document.getElementById('navInfoTitle');
    const infoIcon     = document.getElementById('navInfoIcon');
    const infoBody     = document.getElementById('navInfoBody');

    /**
     * Open the drawer's info panel for the control that was tapped (a document row, the blocked bell).
     * @param {HTMLElement} [triggerEl] its data-info-title / data-info-icon / data-info-body supply the words, and
     *   data-info-page the tile's colour (a document's; the bell has none)
     * @param {string} [overrideBody]
     * @param {boolean} [failed] what was asked for did not happen: said in the red box the documents' viewers use
     */
    function _openInfo(triggerEl, overrideBody, failed = false) {
        if (!infoLightbox) return;
        // Every trigger names itself; these are only a neutral fallback.
        const title = triggerEl?.dataset.infoTitle || 'Menu';
        const icon  = triggerEl?.dataset.infoIcon  || 'ℹ️';
        const body  = overrideBody ?? triggerEl?.dataset.infoBody ?? '';
        if (infoTitle) infoTitle.textContent = title;
        if (infoIcon)  { infoIcon.textContent = icon; infoIcon.dataset.page = triggerEl?.dataset.infoPage ?? ''; }
        if (infoBody)  { infoBody.textContent = body; infoBody.classList.toggle('doc-viewer-error', failed); }
        infoLightbox.setAttribute('aria-label', title);
        infoLb.open();
        arriving();   // it can come 8 seconds after its tap, under a finger on its way to another row
    }

    /**
     * The lifecycle the two lightboxes share (NOT createLightbox — see the header). `scroller` — a panel whose LIST
     * scrolls (App Notices) fades its foot while there is more below (`watchScrollFade`).
     * @param {{ el: HTMLElement|null, closeBtn: HTMLElement|null, isOpen: () => boolean, setOpen: (v: boolean) => void, onTab: (e: KeyboardEvent) => void, scroller?: HTMLElement|null }} cfg
     */
    function _drawerLightbox({ el, closeBtn, isOpen, setOpen, onTab, scroller = null }) {
        let stopFade = () => {};
        /** The close still fading out (its finisher), or null. @type {(() => void)|null} */
        let finishClosing = null;
        /** What held focus as it opened. @type {HTMLElement|null} */
        let opener = null;
        let letPageBack = () => {};
        /**
         * Fade `el` out (overlay-fade.js holds the rules), then unlock the scroll and hand focus to the burger.
         * @param {() => void} [closed] run once it is gone and the scroll unlocked (a notice opens only on a clear
         *   screen, `openNoticeIfClear`). Not for a close a re-open superseded.
         */
        function finishClose(closed = () => {}) {
            if (!el) return;
            letPageBack();
            finishClosing = fadeOutOverlay(el, () => {
                finishClosing = null;
                unlockBodyScroll();
                if (isOpen()) return;   // re-opened during the fade
                // Beside the page as a rail there is no burger: focus goes back to the row that opened this.
                (burger.getClientRects?.().length === 0 && opener?.isConnected ? opener : burger).focus();
                closed();
            });
        }
        function open() {
            // ONCE: open twice and close once would leave the page locked under no panel.
            if (!el || isOpen()) return;
            opener = /** @type {HTMLElement|null} */ (document.activeElement);
            setOpen(true);   // first: the fading close, the frame and the timer below all ask it
            // Re-opened mid-fade: that close finishes NOW, then this one starts clean.
            finishClosing?.();
            lockBodyScroll();
            el.classList.add('visible');
            letPageBack = holdPageBehind(el);
            // A no-op where the ✕ is not directly inside a scrolling panel (App Notices' list scrolls instead).
            pinCloseButton(/** @type {HTMLElement|null} */ (el.querySelector('.lb-content')));
            stopFade(); stopFade = watchScrollFade(scroller);
            // A CLOSE BEFORE THIS FRAME, OR THE TIMER, RETIRES THEM, or the frame would fade the panel back in over the
            // page and the timer move focus into it.
            requestAnimationFrame(() => { if (isOpen()) el.classList.add('open'); });
            document.addEventListener('keydown', onKey);
            // Reuse the drawer's history entry; push one only if missing.
            if (!entry.isPushed()) entry.push();
            setTimeout(() => { if (isOpen()) closeBtn?.focus(); }, FOCUS_DELAY_MS);
        }
        // By ✕, Escape or backdrop: pop the shared entry.
        function close(/** @type {() => void} */ closed = () => {}) {
            if (!el || !isOpen()) return;   // ONCE: a second ✕/backdrop tap mid-fade would unlock twice
            setOpen(false);
            stopFade();
            document.removeEventListener('keydown', onKey);
            if (entry.isPushed()) {
                entry.forget();
                suppressNextPop();   // don't let the echo reach the overlay stack
                history.back();
            }
            finishClose(closed);
        }
        // From popstate: history.back() has already happened.
        function closeFromBack() {
            if (!el || !isOpen()) return;
            setOpen(false);
            stopFade();
            entry.forget();
            document.removeEventListener('keydown', onKey);
            finishClose();
        }
        /** @param {any} e */
        function onKey(e) {
            // A copy surviving a reset-while-open would swallow every Tab, and its Escape would steal the REBUILT
            // drawer's history entry. Self-remove.
            if (!isOpen()) { document.removeEventListener('keydown', onKey); return; }
            if (_overlayAbove(el) || el?.inert) return;   // the panel on top has the keyboard, or a full-page card (nav-panel.js says which)
            if (e.key === 'Escape') { close(); return; }
            if (e.key === 'Tab') { e.preventDefault(); onTab(e); }
        }
        closeBtn?.addEventListener('click', () => close());   // never the event as `closed`
        // The backdrop itself only, and not a text selection dragged out onto it (`closeOnBackdropTap`).
        if (el) closeOnBackdropTap(el, () => close());
        return { open, close, closeFromBack, onKey };
    }

    // One focusable element (the ✕), so Tab stays on it.
    const infoLb = _drawerLightbox({
        el: /** @type {HTMLElement|null} */ (infoLightbox), closeBtn: infoClose,
        isOpen: info.isOpen, setOpen: info.setOpen,
        onTab: () => infoClose?.focus(),
    });

    const noticesLightbox = document.getElementById('navNoticesLightbox');
    const noticesClose    = document.getElementById('navNoticesClose');
    const noticesList     = document.getElementById('navNoticesList');
    const noticesEmpty    = document.getElementById('navNoticesEmpty');
    const noticesIntro    = document.getElementById('navNoticesIntro');

    function _openNotices() {
        if (!noticesLightbox) return;
        // An unreadable archive reads as empty.
        const notices = readArchivedNotices();
        // Offered only where the Calendar can show it: with storage that will not write (a full quota) the Calendar
        // wires no notice at all (`initCalendarNotices`). Asked at each open, since storage can fill mid-session.
        const canReadAgain = !!readAgain && lsAvailable();
        if (noticesList) {
            noticesList.innerHTML = '';
            notices.forEach(/** @param {any} n */ n => {
                const item    = document.createElement('div');
                item.className = 'notices-item';
                const header  = document.createElement('div');
                header.className = 'notices-item-header';
                const sectionEl = document.createElement('span');
                const sectionMod = SECTION_MODS[n.section];   // a section with none stays grey
                sectionEl.className = `notices-item-section${sectionMod ? ' notices-item-section--' + sectionMod : ''}`;
                sectionEl.textContent = n.section || '';
                const dateEl  = document.createElement('span');
                dateEl.className = 'notices-item-date';
                dateEl.textContent = noticeDateInFull(n.date || '');   // stored short: it is the expiry key
                header.appendChild(sectionEl);
                header.appendChild(dateEl);
                const titleEl = document.createElement('div');
                titleEl.className = 'notices-item-title';
                titleEl.setAttribute('role', 'heading');   // a list that can run to fifty is gone through by its titles
                titleEl.setAttribute('aria-level', '3');
                titleEl.textContent = n.title || '';
                const bodyEl  = document.createElement('div');
                bodyEl.className = 'notices-item-body';
                bodyEl.textContent = n.body || '';
                item.appendChild(header);
                item.appendChild(titleEl);
                item.appendChild(bodyEl);
                // "READ IN FULL" (owner decision): a notice that can be shown again says so at its foot, and
                // the WHOLE card takes the tap. The button is what a keyboard and a screen reader reach, named with its
                // notice, since several cards carry the same words.
                if (canReadAgain && readAgain && noticeReadsAgain(n.id)) {
                    item.classList.add('notices-item--reread');
                    const more = document.createElement('button');
                    more.type = 'button';
                    more.className = 'notices-item-more';
                    more.textContent = 'Read in full ›';
                    more.setAttribute('aria-label', `Read in full: ${n.title || 'this notice'}`);
                    item.appendChild(more);
                    const read = readAgain;
                    item.addEventListener('click', () => read(String(n.id)));
                }
                noticesList.appendChild(item);
            });
        }
        if (noticesList)  noticesList.hidden  = notices.length === 0;
        // The intro is about a list; with none, the line below it says the same thing once.
        if (noticesIntro) noticesIntro.hidden = notices.length === 0;
        if (noticesEmpty) noticesEmpty.hidden = notices.length > 0;
        noticesLb.open();
    }

    const noticesLb = _drawerLightbox({
        el: /** @type {HTMLElement|null} */ (noticesLightbox), closeBtn: noticesClose,
        isOpen: noticesFlag.isOpen, setOpen: noticesFlag.setOpen,
        scroller: /** @type {HTMLElement|null} */ (noticesList),
        // THE ✕, THE LIST AND EACH "READ IN FULL": the list SCROLLS, and one the keyboard cannot reach cannot be
        // scrolled (axe scrollable-region-focusable). A hidden (empty) list is no stop.
        onTab: e => {
            const more = noticesList && !noticesList.hidden ? Array.from(/** @type {NodeListOf<HTMLElement>} */ (noticesList.querySelectorAll('.notices-item-more'))) : [];
            const stops = [noticesClose, noticesList, ...more].filter(el => el && !el.hidden);
            const at = stops.indexOf(/** @type {HTMLElement} */ (document.activeElement));
            stops[(at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length]?.focus();
        },
    });

    return { openInfo: _openInfo, openNotices: _openNotices, infoLb, noticesLb };
}
