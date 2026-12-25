// @ts-check
/**
 * write-gate.js — what a write whose outcome is UNKNOWN stops, and the words for it: the signed-out code and line,
 * the one-unconfirmed-write gate (`runGatedWrite`), and the count of background writes no page started, which every
 * update reload waits for. Re-exported by claim-retry.js, the one place callers import it from.
 */

import { asksReload } from './status-text.js';   // imports nothing

/** The code a request rejects with when its account signs out before it settles. */
export const SIGNED_OUT_CODE = 'auth/signed-out-during-request';

/** …and what a surface says when it finds nobody signed in BEFORE it writes: nothing was sent. */
export const SIGNED_OUT_LINE = 'You’ve been signed out — please sign in again.';

/**
 * The one sentence every write surface uses for SIGNED_OUT_CODE. "Confirmed", never "failed": the write is held for
 * that account and usually lands when the member signs back in, so "try again" would invite a second copy.
 * @param {string} what         the thing written, e.g. 'this delete'
 * @param {string} whereToCheck where the reader can see whether it landed
 * @returns {string}
 */
export function signedOutLine(what, whereToCheck) {
    return `You were signed out before ${what} was confirmed. Sign in again, then check ${whereToCheck}.`;
}

// ── ONE WRITE OF UNKNOWN OUTCOME STOPS THE NEXT ──
//
// abandonOnSignOut ends the WAIT; it does not cancel the WRITE, which Firestore keeps for that account and may still
// send. Where a save mints fresh document ids (roster import, a long leave range), a second attempt would write a
// SECOND copy, with nothing on screen to say so and no rule to stop it (overrides have no uniqueness on member +
// date).
//
// So once a write on this page has ended unconfirmed, no new write starts until a reload, which re-reads the store,
// where a write still held for this account shows as pending. Reads are unaffected.

/** The code a write is refused with while an earlier one on this page is unconfirmed. */
export const UNCONFIRMED_CODE = 'writes/unconfirmed';

/** What the reader is told when that happens. */
export const UNCONFIRMED_LINE = asksReload('An earlier change on this page was not confirmed. Reload the page before making another, so what actually saved is on screen.');

let _unconfirmedWrites = 0;

/** @returns {boolean} Has a write on this page ended with its outcome unknown? */
export function hasUnconfirmedWrite() { return _unconfirmedWrites > 0; }

/** Test seam only — a page's state lasts until reload, so nothing in the app resets it. */
export function _resetUnconfirmedWrites() { _unconfirmedWrites = 0; }

// ── WRITES NO PAGE STARTED, COUNTED WHERE THEY START ──
// The forced change's password write, and the "you have set your own password" record `changeOwnPassword` writes
// after any change. A reload landing on one would make the member choose a password again at the next sign-in, so
// every update reload (sw-register.js) and every busy check that reads `writesInFlight` (slow-save.js) waits. No
// notice is shown: the member did not ask for these writes.
let _background = 0;

/**
 * Count a background write until it settles. Pass-through: the caller keeps the same promise.
 * @template T @param {Promise<T>} p @returns {Promise<T>}
 */
export function trackBackgroundWrite(p) {
    _background++;
    const settle = () => { _background = Math.max(0, _background - 1); };
    p.then(settle, settle);
    return p;
}

/** @returns {number} background writes still on their way to the server */
export function backgroundWritesInFlight() { return _background; }

/**
 * Run a WRITE through the gate: refused while an earlier one is unconfirmed, and recorded as unconfirmed if it ends
 * with SIGNED_OUT_CODE.
 * @template T
 * @param {() => Promise<T>} run
 * @returns {Promise<T>}
 */
export async function runGatedWrite(run) {
    if (_unconfirmedWrites) throw Object.assign(new Error(UNCONFIRMED_LINE), { code: UNCONFIRMED_CODE });
    try {
        return await run();
    } catch (err) {
        if (/** @type {{ code?: string }|null|undefined} */ (err)?.code === SIGNED_OUT_CODE) _unconfirmedWrites++;
        throw err;
    }
}

/**
 * ONE DECISION: is this write's outcome UNKNOWN? Its control then stays off until reload: pressed again, it could
 * only be refused (AUTH_AND_SESSIONS 22).
 * @param {unknown} err
 * @returns {boolean}
 */
export function isUnknownOutcome(err) {
    const code = /** @type {import('./claim-retry.js').Caught|null|undefined} */ (err)?.code;
    return code === SIGNED_OUT_CODE || code === UNCONFIRMED_CODE;
}

/**
 * The line for a write whose outcome is unknown, or null for any other error, which keeps the caller's own wording.
 * @param {unknown} err
 * @param {string} what          the thing written, e.g. 'this delete'
 * @param {string} whereToCheck  where the reader can see whether it landed
 * @returns {string|null}
 */
export function unconfirmedWriteLine(err, what, whereToCheck) {
    if (/** @type {import('./claim-retry.js').Caught|null|undefined} */ (err)?.code === SIGNED_OUT_CODE) return signedOutLine(what, whereToCheck);
    if (/** @type {import('./claim-retry.js').Caught|null|undefined} */ (err)?.code === UNCONFIRMED_CODE) return UNCONFIRMED_LINE;
    return null;
}
