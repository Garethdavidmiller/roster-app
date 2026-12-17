// @ts-check
/**
 * calendar-access-state.js — DOES THIS BROWSER HOLD THE CALENDAR? Kept ONCE.
 *
 * Owns: the one answer to "is Calendar access held right now?", the number of the grant it is held under, and
 * the list of who is told when either moves.
 * Does NOT own: the DECISION (calendar-access.js — sign-in and re-locking), what a gate does with the answer
 * (calendar-overrides.js for the roster reads, calendar-doc-access.js for the documents), or the screen.
 * Written by: calendar-access.js (`grant`, `handleAccessLost`), and calendar-overrides.js as it notices a
 * read refused because access has gone. Nothing else: the document gate only reads and listens, and
 * `calendar-access-state.test.mjs` scans the app for a third writer.
 * Edit here for: nothing, ordinarily. A new thing that must follow access READS (`hasCalendarAccess`) or
 * LISTENS (`onCalendarAccess`). It does not get a copy of its own.
 *
 * ── WHY ONE COPY ────────────────────────────────────────────────────────────────────────────────
 * The risk is COPYING: a flag per gate, set by hand on a grant and on each way access is lost, lets a new way
 * of losing access shut one gate and not the other — leaving this device's saved copy of fifty colleagues'
 * leave and absence readable behind the lock card, where no server rule looks (a cache read never consults
 * one: calendar-overrides.js → THE ACCESS GATE). Neither gate holds the answer; each asks for it here.
 *
 * ── THREE PROPERTIES, EACH ONE A LINE BELOW ─────────────────────────────────────────────────────
 *   1. SHUT AS LOADED. The default is the security property: a page that never grants reads nothing.
 *      Nothing here restores an earlier answer. There is no stored "unlocked" flag and there must
 *      not be: a stored flag would open a later load before anything had been checked. (The section this
 *      once pointed to, calendar-access.js → "PERSISTENCE IS THE SECURITY BOUNDARY", went with the staff
 *      PIN; DECISIONS.md → "The staff PIN retired".)
 *   2. ONLY A LITERAL `true` OPENS. A name, a 1 and an object are all truthy, and none is access.
 *   3. WRITTEN BEFORE ANYONE IS TOLD. A listener that repaints, or reads through a gate, finds the
 *      new answer already in force, so listeners need no order among themselves, and must not
 *      assume one.
 *
 * ── EVERY `true` IS A GRANT, EVEN OVER A CALENDAR ALREADY OPEN ──────────────────────────────────
 * The grant number moves on every grant, and listeners hear EVERY write, with `changed` saying whether the
 * answer itself moved. The two gates want different halves of that:
 *   · the roster reads start afresh on EVERY grant — a month claimed under one grant is not read
 *     under the next, and a read's ticket is the number of the grant it was issued under
 *     (calendar-overrides.js → THE READ TICKET);
 *   · the documents are told only when the answer CHANGES, or a Huddle subscription already
 *     listening would be attached a second time.
 *
 * No imports. Both gates load in Node for their tests, and none of the three may come to depend on the
 * sign-in code they exist to back up.
 */

/** THE one copy. Shut as loaded (property 1). */
let _open = false;

/** Which grant access is held under: advanced on every grant, never reset. A read issued under an
 *  earlier number has outlived its grant, whatever the answer is now. */
let _grant = 0;

/** @typedef {{ open: boolean, changed: boolean }} AccessWrite
 *    open — the answer now in force; changed — whether this write moved it. */

/** @type {Set<(write: AccessWrite) => void>} */
const _listeners = new Set();

/** @returns {boolean} whether Calendar access is held right now. */
export function hasCalendarAccess() { return _open; }

/** @returns {number} the number of the grant access is, or was last, held under. */
export function grantNumber() { return _grant; }

/**
 * THE ONE WRITE. `true` is a grant; anything else shuts (property 2). The answer is written FIRST and
 * listeners told after (property 3); one that throws is logged and the rest are still told, so a broken
 * listener cannot leave another believing access is held.
 * ONE NAME: no gate re-exports this under its own. A second name reads as a narrower act than it is — "shut
 * the documents" would lock the whole Calendar.
 * ONE ARGUMENT: access is a named session or nothing. A member SCOPE argument (for the retired provisional
 * paint) was where both of that paint's bugs lived (DECISIONS.md → "The provisional paint").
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
