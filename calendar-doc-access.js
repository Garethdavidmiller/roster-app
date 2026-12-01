// @ts-check
/**
 * calendar-doc-access.js — MAY THIS CALENDAR READ THE DOCUMENTS? (owner decision, 7 Sep 2026)
 *
 * The Daily Huddle, the Weekly Retail Circular and the Marylebone Newsletter are not to be visible to anyone
 * without a password. `firestore.rules` enforces that on the server; this module makes the CLIENT honour it,
 * for the reason `calendar-overrides.js` has a gate of its own: **rules are evaluated on the server, so a
 * read the local Firestore cache can answer never consults them.** A browser that opened the Huddle yesterday
 * still holds it, and `onSnapshot` fires from IndexedDB before the server has said a word — rules alone would
 * leave every previously-unlocked device able to show it to whoever picks it up (the lesson
 * `calendar-access-gate.test.mjs` pins for the roster). So the reads are refused AT SOURCE while the gate is
 * shut: no query, cached or otherwise, is issued.
 *
 * ── WHEN IT OPENS, AND WHEN IT DOES NOT ─────────────────────────────────────────────────────────
 *   · It opens on a FULL access grant — `named`, the only one there is.
 *   · It closes when access is LOST mid-session (a permission-denied override read, an expired session).
 * Those are the moments the roster reads open and close too, by construction: THIS MODULE KEEPS NO ANSWER OF
 * ITS OWN, AND CANNOT CHANGE THE ONE THERE IS. `hasDocumentAccess` asks calendar-access-state.js, the one
 * copy, which the roster gate asks as well, so no route that loses access can shut one and leave the other.
 * Only the READ and the LISTEN are imported: a "shut the documents" here would be locking the whole Calendar
 * under a smaller name (calendar-access-state.js → `setCalendarAccess`, ONE NAME).
 *
 * ── WHY SUBSCRIBERS, NOT JUST A FLAG ────────────────────────────────────────────────────────────
 * The overrides gate is a boolean the fetch paths consult. This one has to START things: the Huddle viewer's
 * live subscription must attach when access arrives (a notification tap that landed on the sign-in card must
 * open the Huddle once the member signs in — the deep link has to SURVIVE the grant, AUTH_AND_SESSIONS.md →
 * "The document files (E6)"), and a Circular tap made while locked must complete when the reader signs in.
 * Neither can poll a flag; both are told.
 *
 * One import, of a module that has none: it still loads in Node, and the viewers can be handed a fake of the same shape.
 */

import { hasCalendarAccess, onCalendarAccess } from './calendar-access-state.js';

/** @type {Set<(open: boolean) => void>} */
const _subs = new Set();

/** Is a document read permitted right now? */
export function hasDocumentAccess() { return hasCalendarAccess(); }

// TOLD ONCE PER CHANGE, NEVER ON A NO-OP. A second grant over an open Calendar is news to the roster reads (a
// fresh start), not here: a subscription already listening must not be attached again. A subscriber that
// throws is logged and the rest still hear it: the viewer behind a broken one must still lock.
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

/** Test seam: drop every subscriber, so none hears the writes the next test makes. It shuts nothing,
 *  because this module cannot: a test that wants the gate shut writes the state itself, AFTER this. */
export function _clearDocumentSubscribersForTests() { _subs.clear(); }
