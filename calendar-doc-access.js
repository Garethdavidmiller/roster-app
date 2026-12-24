// @ts-check
/**
 * calendar-doc-access.js — MAY THIS CALENDAR READ THE DOCUMENTS? (owner decision)
 *
 * The Daily Huddle, the Weekly Retail Circular and the Marylebone Newsletter are never visible without a password.
 * `firestore.rules` enforces that on the server, but **a read the local Firestore cache can answer never consults
 * the rules**: a browser that opened the Huddle yesterday still holds it, and `onSnapshot` fires from IndexedDB
 * first. So the reads are refused AT SOURCE while the gate is shut: no query, cached or otherwise, is issued.
 *
 * ── WHEN IT OPENS ──
 * On a `named` grant; it closes when access is LOST mid-session. Those are the roster reads' moments too, by
 * construction: THIS MODULE KEEPS NO ANSWER OF ITS OWN, AND CANNOT CHANGE THE ONE THERE IS. Both gates ask
 * calendar-access-state.js, so no route that loses access can shut one and leave the other. Only the READ and the
 * LISTEN are imported: a "shut the documents" here would lock the whole Calendar (`setCalendarAccess`, ONE NAME).
 *
 * ── WHY SUBSCRIBERS, NOT JUST A FLAG ──
 * This gate has to START things: the Huddle's live subscription attaches when access arrives, and a notification or
 * document tap made while locked must complete once the member signs in (AUTH_AND_SESSIONS.md → "The document files
 * (E6)"). Neither can poll a flag; both are told.
 *
 * Its one import has none of its own, so it loads in Node.
 */

import { hasCalendarAccess, onCalendarAccess } from './calendar-access-state.js';

/** @type {Set<(open: boolean) => void>} */
const _subs = new Set();

/** Is a document read permitted right now? */
export function hasDocumentAccess() { return hasCalendarAccess(); }

// TOLD ONCE PER CHANGE, NEVER ON A NO-OP: a second grant over an open Calendar must not attach a subscription twice.
// A subscriber that throws is logged and the rest still hear it: the viewer behind a broken one must still lock.
onCalendarAccess(({ open, changed }) => {
    if (!changed) return;
    for (const fn of [..._subs]) {
        try { fn(open); } catch (e) { console.error('[DocAccess] subscriber failed', e); }
    }
});

/**
 * Be told when the gate changes. Returns the unsubscribe.
 * @param {(open: boolean) => void} fn
 * @returns {() => void}
 */
export function onDocumentAccess(fn) {
    _subs.add(fn);
    return () => { _subs.delete(fn); };
}

/** The shape the viewers take, built once here so every consumer is handed the same thing. */
export const documentAccess = Object.freeze({ has: hasDocumentAccess, onChange: onDocumentAccess });

/** Test seam: drop every subscriber. It cannot shut the gate; a test that wants it shut writes the state itself,
 *  AFTER this. */
export function _clearDocumentSubscribersForTests() { _subs.clear(); }
