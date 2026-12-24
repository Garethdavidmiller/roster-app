// @ts-check
/**
 * doc-viewer-common.js — what the Calendar's two document viewers share: the saved-copy pill and its words, the locked
 * message's button, carrying a tap across the sign-in's reload, and taking a notification tap's own history entry off.
 *
 * Does NOT own either viewer — calendar-huddle-viewer.js (`#huddle`) and calendar-doc-viewer.js (`#circular`,
 * `#newsletter`) — nor WHEN a tap is carried, which is each viewer's own rule. Imports only overlay.js, so it loads
 * in Node.
 */
import { suppressNextPop, whenHistorySettled } from './overlay.js';

/**
 * The pill for an answer this device's cache gave alone (CALENDAR_DATA.md 18), in the month grid's and the leave
 * panel's own words. WHEN to show it is the caller's.
 * @returns {HTMLElement}
 */
export function savedCopyNote() {
    const note = document.createElement('div');
    note.className = 'calendar-stale-note';
    const words = document.createElement('span');
    words.setAttribute('role', 'status');
    words.textContent = 'Saved copy — couldn’t check for changes';
    note.appendChild(words);
    return note;
}

/**
 * "Sign in", under a viewer's "Sign in to read …": it closes the viewer and puts the reader on the sign-in card behind
 * it, which the viewer covers and only its ✕ used to reach.
 * @param {string} className @param {() => unknown} close
 * @returns {HTMLButtonElement}
 */
export function signInButton(className, close) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = className;
    btn.textContent = 'Sign in';
    btn.addEventListener('click', () => {
        close();
        /** @type {HTMLElement|null} */ (document.querySelector('#calendarLock button'))?.focus();
    });
    return btn;
}

/** How old a carried tap may be: it crosses a RELOAD (calendar-access.js → `finishSignIn`), not into a later visit. */
const HELD_TAP_CARRY_MS = 60_000;

/**
 * Take the tap this tab's last unload carried under `key`, or null. Removed as it is read, so a record is good for
 * one load only. sessionStorage can throw (iOS private mode): the tap is then simply not carried.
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
 * Carry a held tap across the page's unload. Back from the back/forward cache the page's own memory is current again,
 * so the record is dropped, or the NEXT load would read a tap already dealt with.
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
 * A TAP ON AN OPEN PAGE LEAVES NO DEAD ENTRY. The service worker's hash navigation pushed an entry of its own; take
 * it OFF the history rather than rewrite it, which would leave a second copy of the page and a Back press that does
 * nothing. `then` runs once that Back has landed, so the viewer's own entry is not taken by it (overlay.js, "WHEN HAS
 * A BUTTON-CLOSE ACTUALLY LANDED?"). A COLD tap's entry is the page's own: each viewer rewrites that in place.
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
