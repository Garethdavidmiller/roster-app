// @ts-check
/**
 * write-gate.js — what a write whose outcome is UNKNOWN stops, and the words for it: the signed-out code
 * and line, the one-unconfirmed-write gate (`runGatedWrite`), and the count of background writes no page
 * started (`trackBackgroundWrite`), which every update reload waits for. No imports, so it runs in a Node
 * test. Re-exported by claim-retry.js, the one place callers import it from.
 */

/** The code a request rejects with when its account signs out before it settles. */
export const SIGNED_OUT_CODE = 'auth/signed-out-during-request';

/**
 * The one sentence every write surface uses for SIGNED_OUT_CODE. "Confirmed", never
 * "failed": the write is held for that account and usually lands when the same member signs back
 * in, so a surface saying "failed — try again" invited a second copy of something already queued.
 * @param {string} what         the thing written, e.g. 'this delete'
 * @param {string} whereToCheck where the reader can see whether it landed
 * @returns {string}
 */
export function signedOutLine(what, whereToCheck) {
    return `You were signed out before ${what} was confirmed. Sign in again, then check ${whereToCheck}.`;
}

// ── ONE WRITE OF UNKNOWN OUTCOME STOPS THE NEXT ──────────────────────
//
// abandonOnSignOut ends the WAIT; it does not cancel the WRITE, which Firestore keeps for that account and
// may still send. Where a save mints fresh document ids — roster import, a long leave range, a new Link
// Designer design — a second attempt would write a SECOND copy beside the first, with nothing on screen to
// say so and no rule to stop it (overrides have no uniqueness on member + date); delete the winning copy and
// the other takes its place.
//
// So the rule is made once, here, not remembered at every caller: once a write on this page has ended
// unconfirmed, no new write starts until the page is reloaded — and a reload re-reads the store, where a
// write still held for this account shows as pending. Reads are unaffected.

/** The code a write is refused with while an earlier one on this page is unconfirmed. */
export const UNCONFIRMED_CODE = 'writes/unconfirmed';

/** What the reader is told when that happens. */
export const UNCONFIRMED_LINE = 'An earlier change on this page was not confirmed. Reload the page before making another, so what actually saved is on screen.';

let _unconfirmedWrites = 0;

/** @returns {boolean} Has a write on this page ended with its outcome unknown? */
export function hasUnconfirmedWrite() { return _unconfirmedWrites > 0; }

/** Test seam only — a page's state lasts until reload, so nothing in the app resets it. */
export function _resetUnconfirmedWrites() { _unconfirmedWrites = 0; }

// ── WRITES NO PAGE STARTED, COUNTED WHERE THEY START ──────────────────────────
// The "you have set your own password" record is written by `changeOwnPassword` in the background, after the
// password has changed — from Settings' card or the forced change, which can open on any page — and the
// forced change's password write is counted the same way. A reload landing in that moment could lose one, and
// the member was made to choose a password again at the next sign-in. Counted here, every update reload on
// every page waits for them: sw-register.js reads `backgroundWritesInFlight` itself, as does every busy check
// that reads `writesInFlight` (slow-save.js). No notice is shown: the member did not ask for these writes.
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
 * Run a WRITE through the gate: refused while an earlier write is unconfirmed, and recorded as
 * unconfirmed itself if it ends with SIGNED_OUT_CODE. Pass-through otherwise.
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
 * ONE DECISION: is this write's outcome UNKNOWN — signed out mid-write (it may still send), or refused because an
 * earlier one was? Its control then stays off until reload: pressed again, it could only be refused (AUTH_AND_SESSIONS 22).
 * @param {unknown} err
 * @returns {boolean}
 */
export function isUnknownOutcome(err) {
    const code = /** @type {import('./claim-retry.js').Caught|null|undefined} */ (err)?.code;
    return code === SIGNED_OUT_CODE || code === UNCONFIRMED_CODE;
}

/**
 * The line for a write whose outcome is unknown — signed out mid-write, or refused because an
 * earlier one was — or null for any other error, which keeps the caller's own wording.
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
