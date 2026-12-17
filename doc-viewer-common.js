// @ts-check
/**
 * doc-viewer-common.js — what the Calendar's two document viewers share, written once.
 *
 * Owns: the saved-copy pill and its words, the carry of a tap the lock held across the sign-in's reload, and taking
 *   a notification tap's own history entry back off. Each was a copy in both viewers until the calendar audit
 *   (16 Dec 2026, D6), and two copies of words a member reads is the drift CLAUDE.md names.
 * Does NOT own: either viewer — calendar-huddle-viewer.js (`#huddle`, its own full-bleed panel and the inline Word
 *   path) and calendar-doc-viewer.js (`#circular`, `#newsletter`) — nor WHEN a tap is carried (each viewer's own
 *   rule: the Huddle carries its open count, the Circular viewer the document's key).
 *
 * Imports only overlay.js, so it loads in Node beside both viewers' tests.
 */
import { suppressNextPop, whenHistorySettled } from './overlay.js';

/** The saved-copy label's words — the month grid's (calendar-renderer.js) and the leave panel's, said the same way. */
export const SAVED_COPY_WORDS = 'Saved copy — couldn’t check for changes';

/**
 * The saved-copy pill: an answer this device's cache gave alone, labelled in the month grid's words and class
 * (CALENDAR_DATA.md 18). WHEN to show it is the caller's.
 * @returns {HTMLElement}
 */
export function savedCopyNote() {
    const note = document.createElement('div');
    note.className = 'calendar-stale-note';
    const words = document.createElement('span');
    words.setAttribute('role', 'status');
    words.textContent = SAVED_COPY_WORDS;
    note.appendChild(words);
    return note;
}

/** How old a carried tap may be when the next load reads it. It carries a tap across a RELOAD (a sign-in on a
 *  Calendar granted before reloads — calendar-access.js → `finishSignIn`), not into a later visit. */
const HELD_TAP_CARRY_MS = 60_000;

/**
 * Take the tap this tab's last unload carried under `key`, if it is recent enough: what the viewer wrote after
 * the time, or null. Read ONCE and removed whatever it says, so a record is good for one load only.
 * sessionStorage lives with this tab and no other, and can throw (iOS private mode): a tap that cannot be carried
 * is simply not carried.
 * @param {string} key  the viewer's own sessionStorage key
 * @returns {string|null}
 */
export function takeCarriedTap(key) {
    try {
        const raw = sessionStorage.getItem(key);
        sessionStorage.removeItem(key);
        if (!raw) return null;
        const at = raw.indexOf('|');
        const age = Date.now() - Number(raw.slice(0, at));
        return at > 0 && age >= 0 && age < HELD_TAP_CARRY_MS ? raw.slice(at + 1) : null;
    } catch { return null; }
}

/**
 * Carry a held tap across the page's unload: on `pagehide`, write what `held()` says (a string), or remove the
 * record when it says null. Back from the back/forward cache the page's own memory is current again, and a record
 * its unload wrote would be read only by the NEXT load, as a tap this page has already dealt with — so it is dropped.
 * @param {string} key  the viewer's own sessionStorage key
 * @param {() => string|null} held  what to carry now, or null for nothing
 */
export function carryTapAcrossUnload(key, held) {
    window.addEventListener('pagehide', () => {
        try {
            const payload = held();
            if (payload !== null) sessionStorage.setItem(key, `${Date.now()}|${payload}`);
            else sessionStorage.removeItem(key);
        } catch { /* no sessionStorage: the tap is not carried */ }
    });
    window.addEventListener('pageshow', (e) => {
        if (/** @type {PageTransitionEvent} */ (e).persisted) { try { sessionStorage.removeItem(key); } catch { /* noop */ } }
    });
}

/**
 * A TAP ON AN OPEN PAGE LEAVES NO DEAD ENTRY. The service worker's hash navigation pushed an entry of its own; it is
 * taken back OFF the history rather than rewritten (rewritten, it stayed as a second copy of the page — a Back
 * press that did nothing). `then` runs once that Back has landed, so the viewer's own entry is pushed after it, not
 * taken by it (overlay.js, "WHEN HAS A BUTTON-CLOSE ACTUALLY LANDED?"). A COLD tap's entry is the page's own, and
 * each viewer rewrites that in place instead.
 * @param {() => void} then
 */
export function consumeHashEntry(then) {
    try {
        history.back();
        suppressNextPop();   // the echo is ours, not a Back press
    } catch {
        history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    whenHistorySettled(then);
}
