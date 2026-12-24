// @ts-check
/**
 * calendar-access-state.js — DOES THIS BROWSER HOLD THE CALENDAR? Kept ONCE.
 *
 * Owns: whether Calendar access is held right now, the number of the grant it is held under, and who is told when
 * either moves.
 * Does NOT own: the DECISION (calendar-access.js), what a gate does with the answer (calendar-overrides.js for the
 * roster reads, calendar-doc-access.js for the documents), or the screen.
 * Written by: calendar-access.js (`grant`, `handleAccessLost`), and calendar-overrides.js when a read is refused
 * because access has gone. Nothing else; `calendar-access-state.test.mjs` scans the app for a third writer.
 * Anything new that must follow access READS (`hasCalendarAccess`) or LISTENS (`onCalendarAccess`); it never keeps a
 * copy of its own.
 *
 * ── WHY ONE COPY ──
 * With a flag per gate, a new way of losing access can shut one gate and not the other, leaving this device's saved
 * copy of fifty colleagues' leave and absence readable behind the lock card. No server rule helps: a cache read never
 * consults one (calendar-overrides.js → THE ACCESS GATE).
 *
 * ── THREE PROPERTIES ──
 *   1. SHUT AS LOADED. A page that never grants reads nothing. There must be no stored "unlocked" flag: it would
 *      open a later load before anything had been checked.
 *   2. ONLY A LITERAL `true` OPENS. A name, a 1 and an object are truthy, and none is access.
 *   3. WRITTEN BEFORE ANYONE IS TOLD. A listener that repaints or reads through a gate finds the new answer in
 *      force, so listeners need no order among themselves and must not assume one.
 *
 * ── EVERY `true` IS A GRANT, EVEN OVER A CALENDAR ALREADY OPEN ──
 * The grant number moves on every grant, and listeners hear EVERY write, with `changed` saying whether the answer
 * itself moved. The two gates need different halves:
 *   · the roster reads start afresh on EVERY grant: a month claimed, or a read ticketed, under one grant does not
 *     carry to the next (calendar-overrides.js → THE READ TICKET);
 *   · the documents act only when the answer CHANGES, or a Huddle subscription would be attached twice.
 *
 * No imports, so both gates load in Node, and none of the three can come to depend on the sign-in code they back up.
 */

/** THE one copy. Shut as loaded (property 1). */
let _open = false;

/** Which grant access is held under: advanced on every grant, never reset. A read issued under an earlier
 *  number has outlived its grant. */
let _grant = 0;

/** @typedef {{ open: boolean, changed: boolean }} AccessWrite
 *    changed — whether this write moved the answer. */

/** @type {Set<(write: AccessWrite) => void>} */
const _listeners = new Set();

/** @returns {boolean} whether Calendar access is held right now. */
export function hasCalendarAccess() { return _open; }

/** @returns {number} the number of the grant access is, or was last, held under. */
export function grantNumber() { return _grant; }

/**
 * THE ONE WRITE. `true` is a grant; anything else shuts (property 2). Written FIRST, listeners told after (property
 * 3); one that throws is logged and the rest are still told, or another could go on believing access is held.
 * ONE NAME: no gate re-exports this. "Shut the documents" would sound small and lock the whole Calendar.
 * ONE ARGUMENT: access is a named session or nothing, never scoped to a member (DECISIONS.md → "The provisional
 * paint").
 * @param {boolean} open
 */
export function setCalendarAccess(open) {
    const next = open === true;
    const changed = next !== _open;
    _open = next;
    if (next) _grant++;
    for (const fn of [..._listeners]) {
        try { fn({ open: next, changed }); } catch (e) { console.error('[CalendarAccess] an access listener failed', e); }
    }
}

/**
 * Be told of every write. Returns the unsubscribe.
 * @param {(write: AccessWrite) => void} fn
 * @returns {() => void}
 */
export function onCalendarAccess(fn) {
    _listeners.add(fn);
    return () => { _listeners.delete(fn); };
}
