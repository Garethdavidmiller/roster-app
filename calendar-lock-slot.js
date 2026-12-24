// @ts-check
/**
 * calendar-lock-slot.js — the ONE place on the Calendar page where a card can stand in for the grid.
 *
 * Owns: the element occupying the space the Calendar will fill (a sign-in card, the come-back or no-connection card,
 * the can't-load fallback, the boot skeleton, or the member's stored roster), its mount/unmount, the skeleton's delay
 * timer, and hiding and showing the workspace the card stands in for (`setWorkspaceHidden`).
 * Does NOT own: any DECISION about which card to show, or when the workspace is shown (calendar-access.js), or the
 * cards' contents (calendar-lock-cards.js / login-overlay.js).
 *
 * ── WHY A SLOT ──
 * Every card is an ALTERNATIVE for the same place, and at most one may exist: a second card stacked under the first is
 * a page with two sign-in forms. `mountLockCard` is that rule written once, and `unmountLockCard` is the only teardown.
 *
 * ── ONE EXCEPTION, AND IT IS NOT A CARD: THE MEMBER'S STORED ROSTER UNDER "NO CONNECTION" ──
 * The no-connection card KEEPS the member's stored roster (`keepSnapshot`): no answer is not a refusal, and the
 * labelled copy is what a member on a train can still use. It becomes the card's COMPANION, placed after it, and goes
 * when the card goes. Any other card replaces both.
 *
 * ── THE HOST FALLS BACK TO <body> ON PURPOSE ──
 * With no `.container`, a misplaced card is recoverable; a navy page with no card and no way forward is not.
 */

import { speakAfterMount } from './status-text.js';

/** @type {HTMLElement|null} */
let _panel = null;
/** The member's stored roster kept under the card in `_panel` (`keepSnapshot`), or null. @type {HTMLElement|null} */
let _companion = null;
/** Stops what the card in `_panel` set going, as it is taken down. @type {(() => void)|null} */
let _onUnmount = null;
/** @type {ReturnType<typeof setTimeout>|null} */
let _skeletonTimer = null;

/** The stored roster's id in the slot (calendar-own-copy.js mounts it). */
const SNAPSHOT_ID = 'calendarSnapshot';

/**
 * Put a card in the slot, replacing whatever is there.
 * @param {{ id?: string, className?: string, html?: string, labelledBy?: string, keepSnapshot?: boolean, onUnmount?: () => void }} [spec]
 *   keepSnapshot — keep the member's stored roster, if it is up, UNDER this card instead of replacing it.
 *   onUnmount — run when this card is taken down: its timers go WITH it, not at their next tick.
 * @returns {HTMLElement|null} the mounted section, or null when the page has no host at all
 */
export function mountLockCard({ id = 'calendarLock', className = 'cal-lock', html = '', labelledBy = '', keepSnapshot = false, onUnmount } = {}) {
    // From the slot itself, or from under the card before.
    const kept = keepSnapshot ? (_panel?.id === SNAPSHOT_ID ? _panel : _companion) : null;
    if (kept && _panel === kept) _panel = null;
    if (kept) _companion = null;
    unmountLockCard();   // replace, never stack
    const host = document.querySelector('.container') || document.body;
    if (!host) { kept?.remove(); return null; }
    const panel = document.createElement('section');
    panel.id = id;
    panel.className = className;
    // A named card IS the page's main content: the month's own <main> is hidden while one is up. On the slot, not on
    // the form inside it, which would make a main landmark within a region.
    if (labelledBy) { panel.setAttribute('role', 'main'); panel.setAttribute('aria-labelledby', labelledBy); }
    if (html) panel.innerHTML = html;
    host.appendChild(panel);
    _panel = panel;
    _onUnmount = onUnmount ?? null;
    // After the card, so the card is read first. appendChild MOVES a node already there.
    if (kept) { host.appendChild(kept); _companion = kept; }
    return panel;
}

/** Take the card and any roster kept under it off the page, and disarm a pending skeleton. */
export function unmountLockCard() {
    if (_onUnmount) { const fn = _onUnmount; _onUnmount = null; try { fn(); } catch (e) { console.error('[calendar-lock-slot] a card failed to stop', e); } }
    if (_panel) { _panel.remove(); _panel = null; }
    if (_companion) { _companion.remove(); _companion = null; }
    if (_skeletonTimer) { clearTimeout(_skeletonTimer); _skeletonTimer = null; }
}

/** Is the member's stored roster on screen in the slot — in it, or kept under a card? */
export function snapshotInSlot() {
    return _panel?.id === SNAPSHOT_ID || _companion !== null;
}

/** The id of the card currently in the slot, or null. */
export function lockCardId() {
    return _panel ? _panel.id : null;
}

/**
 * Show the skeleton after `ms` unless something else takes the slot first (`unmountLockCard` disarms this).
 * @param {number} ms
 */
export function armSkeleton(ms) {
    if (_skeletonTimer) clearTimeout(_skeletonTimer);
    _skeletonTimer = setTimeout(() => { _skeletonTimer = null; showBootSkeleton(); }, ms);
}

/**
 * Say "working", while the access decision is still outstanding: the splash has gone (or a locked visitor would be
 * trapped behind it) and the decision can take seconds more, a blank that reads as a broken app.
 * It shows the SHAPE of a calendar and no data, so it is safe in front of a visitor who may have no access. That is why
 * it lives on the access side: the workspace may not run until access is granted.
 */
export function showBootSkeleton() {
    // The member's own stored roster is a better answer to "working" than an empty shape.
    if (snapshotInSlot()) return;
    // Six weeks, the calendar's own worst case. The CSS measurements are the REAL page's (index-loading.css → "The
    // boot skeleton"), so the swap is a fill-in, not a re-layout. `aria-hidden`: the live region above is what is
    // heard.
    const card = mountLockCard({
        id: 'calendarBooting',
        className: 'cal-boot',
        html:
            '<p class="sr-only" role="status"></p>' +
            '<div class="cal-boot-card" aria-hidden="true">' +
            '<div class="cal-boot-head"></div>' +
            '<div class="cal-boot-days">' + '<span></span>'.repeat(7) + '</div>' +
            '<div class="cal-boot-grid">' + '<span class="cal-boot-cell"></span>'.repeat(42) + '</div></div>',
    });
    // Once the region has been DRAWN (`speakAfterMount`), or it cannot be told from text it was created with, and is
    // never spoken.
    const status = card?.querySelector('[role="status"]');
    speakAfterMount(status, () => { if (status) status.textContent = 'Loading the roster…'; });
}

// ── The workspace the card stands in for ──

/** The Calendar workspace: everything that implies usable roster data. The header and the drawer are deliberately NOT
 *  here: the guides are reachable without access, and a document tap while locked is answered with what to do
 *  (calendar-doc-access.js). */
const WORKSPACE_IDS = ['calendarControls', 'installPrompt', 'notifPrompt', 'swipeHint', 'calendarDisplay', 'calendarLegend'];

/** Hide the workspace (a card is up) or show it (access granted). Called only by the access gate
 *  and the cards it wires. @param {boolean} hidden */
export function setWorkspaceHidden(hidden) {
    for (const id of WORKSPACE_IDS) {
        const el = document.getElementById(id);
        if (!el) continue;
        // The `hidden` ATTRIBUTE, not a class or opacity: it leaves the accessibility tree too. An element's own
        // `display` outranks it, so each element here needs a `[hidden]` rule beside that `display`. Load-bearing: a
        // re-lock does not reload, so the controls and the colour key still hold what the grant drew.
        if (hidden) el.setAttribute('hidden', '');
        else el.removeAttribute('hidden');
    }
}
