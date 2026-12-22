// @ts-check
/**
 * calendar-lock-slot.js — the ONE place on the Calendar page where a card can stand in for the grid.
 *
 * Owns: the element occupying the space the Calendar will fill (a sign-in card, the member's own come-back
 * card, the front door's can't-load fallback, the boot skeleton, or the member's stored roster painted by
 * calendar-app.js), its mount/unmount, the skeleton's delay timer, and the other half of that exchange:
 * hiding and showing the workspace the card stands in for (`setWorkspaceHidden`).
 * Does NOT own: any DECISION about which card to show, or when the workspace is shown (calendar-access.js),
 * or the cards' contents or wiring (calendar-lock-cards.js / login-overlay.js).
 * Edit here for: how a card is put on the page and taken off it — never for what a card says.
 *
 * ── WHY A SLOT, AND NOT FOUR CARDS THAT EACH FIND THE CONTAINER ─────────────────────────────────
 * Every card here is an ALTERNATIVE for the same place, and the invariant that matters is that at most one
 * exists at a time: the sign-in → member direction is what a re-lock followed by a fresh decision produces,
 * and a second card stacked under the first is a page with two sign-in forms. One `mountLockCard` is that
 * rule written once (find the host, tear the previous panel down, build a section, remember it), and
 * `unmountLockCard` is the only teardown, so the skeleton's timer can never orphan a panel it did not build.
 *
 * ── ONE EXCEPTION, AND IT IS NOT A CARD: THE MEMBER'S STORED ROSTER UNDER "NO CONNECTION" ─────────
 * The no-connection card asks to KEEP the member's own stored roster (`keepSnapshot`): no answer is not a refusal, and the labelled copy is what a member on a train can still use. The copy is
 * not taken down; it becomes the card's COMPANION, placed after it, and it goes when the card goes — every teardown
 * is still `unmountLockCard`, and still one card. Any other card replaces both.
 *
 * ── THE HOST FALLS BACK TO <body> ON PURPOSE ────────────────────────────────────────────────────
 * `.container` should always be there, but the cost of it being absent is not "the card is misplaced" — it is
 * a navy page with no card, no calendar and no way forward, on the app's front door. A misplaced card is
 * recoverable; nothing is not.
 */

// A card's words wait for the card to be drawn (`speakAfterMount`). The helper lived here until the
// sign-in card needed it on every page; status-text.js says why it exists.
import { speakAfterMount } from './status-text.js';

/** @type {HTMLElement|null} */
let _panel = null;
/** The member's stored roster kept under the card in `_panel` (`keepSnapshot`), or null. @type {HTMLElement|null} */
let _companion = null;
/** What the card in `_panel` set going (its timers and listeners), stopped as it is taken down. @type {(() => void)|null} */
let _onUnmount = null;
/** @type {ReturnType<typeof setTimeout>|null} */
let _skeletonTimer = null;

/** The stored roster's id in the slot (calendar-own-copy.js mounts it). */
const SNAPSHOT_ID = 'calendarSnapshot';

/**
 * Put a card in the slot, replacing whatever is there.
 * @param {{ id?: string, className?: string, html?: string, labelledBy?: string, keepSnapshot?: boolean, onUnmount?: () => void }} [spec]
 *   keepSnapshot — keep the member's stored roster, if it is up, UNDER this card (header) instead of replacing it.
 *   onUnmount — run when this card is taken down, by whichever card or grant replaces it: a card's own timers go
 *   WITH it, not at their next tick (a 60 s retry outlived the card by up to a minute).
 * @returns {HTMLElement|null} the mounted section, or null when the page has no host at all
 */
export function mountLockCard({ id = 'calendarLock', className = 'cal-lock', html = '', labelledBy = '', keepSnapshot = false, onUnmount } = {}) {
    // The stored roster, kept only where the card asks for it — from the slot itself, or from under the card before.
    const kept = keepSnapshot ? (_panel?.id === SNAPSHOT_ID ? _panel : _companion) : null;
    if (kept && _panel === kept) _panel = null;
    if (kept) _companion = null;
    unmountLockCard();   // replace, never stack
    const host = document.querySelector('.container') || document.body;
    if (!host) { kept?.remove(); return null; }
    const panel = document.createElement('section');
    panel.id = id;
    panel.className = className;
    // A named card IS the page's main content: the month's own <main> is hidden while one is up. On the slot, not on the
    // sign-in form inside it, which made a main landmark within a region (accessibility audit, 22 Dec 2026).
    if (labelledBy) { panel.setAttribute('role', 'main'); panel.setAttribute('aria-labelledby', labelledBy); }
    if (html) panel.innerHTML = html;
    host.appendChild(panel);
    _panel = panel;
    _onUnmount = onUnmount ?? null;
    // After the card, so the card is read first and the roster is "under" it. appendChild MOVES a node already there.
    if (kept) { host.appendChild(kept); _companion = kept; }
    return panel;
}

/** Take whatever is in the slot off the page — the card and any roster kept under it — and disarm a pending skeleton. */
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

/** The id of the card currently in the slot, or null. Lets the decision ask "is the skeleton up?"
 *  without holding a reference of its own. */
export function lockCardId() {
    return _panel ? _panel.id : null;
}

/**
 * Show the skeleton after `ms` unless something else takes the slot first. Every path that answers
 * the decision mounts a card or grants — both go through `unmountLockCard`, which disarms this.
 * @param {number} ms
 */
export function armSkeleton(ms) {
    if (_skeletonTimer) clearTimeout(_skeletonTimer);
    _skeletonTimer = setTimeout(() => { _skeletonTimer = null; showBootSkeleton(); }, ms);
}

/**
 * Say "working", while the access decision is still outstanding.
 *
 * ── THE HOLE THIS FILLS ────────────────────────────────────────────────────────────────
 * The splash is dismissed by `calendar-app.js` at module-execution time — deliberately, or a locked visitor
 * would be trapped behind a loading screen. But the access decision resolves LATER, and between the two the
 * page holds only a navy field, a burger and a wordmark. MEASURED, with the auth restore held at 3s: splash
 * down at ~700ms, the card or the grid at ~3.6s — 2.9 seconds of blank that reads as a broken app.
 * `splash-watchdog.js` does not cover it: it judges the page only at 20 seconds.
 *
 * It shows the SHAPE of a calendar and no data — no dates, no shift text, nothing from the roster module — so
 * it is safe in front of a visitor who may turn out to have no access. That is why it lives on the access
 * side, not in the workspace: `calendar-app.js` may not run a line until access is granted, and this has to
 * appear before that is known.
 */
export function showBootSkeleton() {
    // The member's own stored roster is a better answer to "working" than an empty shape, and it is
    // already up when it exists — the skeleton never replaces it.
    if (snapshotInSlot()) return;
    // The calendar card: month bar, day-name row and 42 cells — six weeks, the calendar's
    // own worst case. The CSS measurements are the REAL page's, taken from a rendered calendar at four sizes
    // (index.css → "The boot skeleton"), so the swap is a fill-in, not a re-layout. `aria-hidden` because it is scenery: the
    // live region above is what a screen reader should hear, not 42 blanks.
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
    // The words go in once the region has been DRAWN, not merely put in the document (`speakAfterMount`,
    // status-text.js): arriving in the same task as the region, they cannot be told from text it was created
    // with, so "Loading the roster…" was never spoken.
    const status = card?.querySelector('[role="status"]');
    speakAfterMount(status, () => { if (status) status.textContent = 'Loading the roster…'; });
}

// ── The workspace the card stands in for ─────────────────────────────────────────────────────────

/** The Calendar workspace: everything that implies usable roster data. The header and the nav drawer are
 *  deliberately NOT in this list — the guides are reachable without Calendar access (locking the whole app to
 *  read the Railcard guide would be absurd). The documents' reads sit behind `calendar-doc-access.js`, which
 *  opens with the full grant (`grant`, calendar-access.js): the drawer still SHOWS them, and a tap while
 *  locked is answered with what to do rather than the document. */
const WORKSPACE_IDS = ['calendarControls', 'installPrompt', 'notifPrompt', 'swipeHint', 'calendarDisplay', 'calendarLegend'];

/** Hide the workspace (a card is up) or show it (access granted). Called only by the access gate
 *  and the cards it wires. @param {boolean} hidden */
export function setWorkspaceHidden(hidden) {
    for (const id of WORKSPACE_IDS) {
        const el = document.getElementById(id);
        if (!el) continue;
        // The `hidden` ATTRIBUTE, not a CSS class or opacity: it removes the element from the accessibility
        // tree as well as the page, so a screen reader cannot read out a Calendar the eye cannot see. But
        // only where the stylesheet lets it: an element's own `display` outranks the attribute, so each
        // element here needs a `[hidden]` rule beside that `display` (cal-docs-11: the two prompt strips had
        // none). Load-bearing: a re-lock (`handleAccessLost`) does not reload, so these nodes then hold what
        // the grant drew — the grid itself is emptied on the loss (calendar-app.js), the controls and the
        // colour key are not.
        if (hidden) el.setAttribute('hidden', '');
        else el.removeAttribute('hidden');
    }
}
