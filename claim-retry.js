// @ts-check
/**
 * claim-retry.js — pure "self-heal a stale-claim rejection once" runner, apart from firebase-client.js (which loads
 * the SDK from a CDN) so the SECURITY-CRITICAL retry decision is unit-testable in Node.
 *
 * A newly provisioned or claim-changed manager/admin can hold an ID token minted BEFORE the claim (refreshed only
 * ~hourly), so the isolation rule refuses their on-behalf write (`permission-denied`, or `storage/unauthorized`). One
 * forced refresh + one retry picks the claim up, without a sign-out and in.
 */

/**
 * The fields the app reads off a thrown value. A `catch` receives anything, so each field is `unknown` for the caller
 * to narrow (functions/caught.js is the server's).
 * @typedef {{ code?: unknown, message?: unknown }} Caught
 */

/**
 * True iff `err` is the retryable stale-claim rejection AND a user is present.
 * @param {unknown} err
 * @param {string} retryCode  the SDK error code that indicates a (possibly) stale claim
 * @param {boolean} hasUser
 * @returns {boolean}
 */
export function isClaimRetryable(err, retryCode, hasUser) {
    return !!(err && /** @type {Caught} */ (err).code === retryCode && hasUser);
}

/**
 * Is this "you are not allowed to read that" rather than "the network is poor"? THE TWO NEED DIFFERENT WORDS
 * (`handleAccessLost`, calendar-access.js): "check your signal" over an expired session sends a member to fix the one
 * thing that is not wrong. Matched on Firestore's `permission-denied` PLUS the Calendar gate's local sentinel, from
 * `err.code` or `err.message` (a wrapper may have re-thrown). Anything else is a network failure.
 * @param {unknown} err
 * @returns {boolean}
 */
export function isAccessFailure(err) {
    const code = err && (/** @type {Caught} */ (err).code || /** @type {Caught} */ (err).message);
    return code === 'permission-denied' || code === 'calendar-access-required' || code === 'storage/unauthorized' || code === 'storage/unauthenticated'
        || (typeof code === 'string' && code.includes('permission-denied'));
}

/**
 * Run `fn`; on `err.code === retryCode` with a user present, force a token refresh and retry ONCE. If the refresh
 * throws, re-throw the ORIGINAL error: a connectivity error must never REPLACE an authorisation denial, because
 * callers word on `err.code` and a refusal means "nothing was written".
 * `fn` MUST be re-runnable: build a FRESH `WriteBatch` each call (a committed batch cannot be re-committed).
 * ── THE RETRY GOES OUT AS THE ACCOUNT THAT MADE THE FIRST ATTEMPT, OR NOT AT ALL ── Auth is one per browser, so
 * another tab can sign a different member in during the refresh, and the SDK sends as whoever is signed in. Given
 * `uid` and `currentUid`, the retry goes only while the account is unchanged; otherwise the first refusal is passed
 * on (nothing written). Without `currentUid` (no caller in the app) there is no check.
 * @template T
 * @param {() => Promise<T>} fn
 * @param {{ retryCode: string, hasUser: () => boolean, refresh: () => Promise<any>,
 *           uid?: string|null, currentUid?: () => string|null|undefined }} deps
 * @returns {Promise<T>}
 */
export async function runWithClaimRetry(fn, { retryCode, hasUser, refresh, uid, currentUid }) {
    try {
        return await fn();
    } catch (err) {
        // No await between hasUser() and refresh(), so the user cannot change there. The refresh IS awaited, which is
        // why the account is asked again before the retry.
        if (isClaimRetryable(err, retryCode, hasUser())) {
            try {
                await refresh();
            } catch {
                throw err;                     // the original refusal, never the refresh's error
            }
            if (currentUid && (currentUid() ?? null) !== (uid ?? null)) throw err;   // another account now: never retried as it
            return await fn();
        }
        throw err;
    }
}

// Re-exported so every caller keeps importing from claim-retry.js.
export * from './write-gate.js';
export * from './own-writes.js';
import { SIGNED_OUT_CODE, signedOutLine, UNCONFIRMED_CODE, UNCONFIRMED_LINE, unconfirmedWriteLine } from './write-gate.js';

/**
 * The Firestore codes that mean the write never reached a server that answered, as distinct from a refusal. ONE list
 * for every batched writer (admin-override-store.js, roster-import-save.js, al-leave-save.js). Asked with an error's
 * code, which may be missing.
 * @type {ReadonlySet<string|undefined>}
 */
export const NO_SERVER_CODES = new Set(['unavailable', 'deadline-exceeded']);

/**
 * What a failed Admin save tells the person who pressed Save: an account that went mid-save (the change may still
 * send once they sign back in, so unconfirmed, never lost), a refusal, or anything else.
 * @param {any} err
 * @returns {string}
 */
export function saveFailureMessage(err) {
    // A refusal already worded for the reader (admin-override-store.js) is shown as it is.
    if (typeof err?.line === 'string' && err.line) return err.line;
    if (err?.code === SIGNED_OUT_CODE) return signedOutLine('this change', 'Saved Changes');
    if (err?.code === UNCONFIRMED_CODE) return UNCONFIRMED_LINE;
    return `Couldn’t save — ${failureAdvice(err)}`;
}

/**
 * ONE DECISION for every page: what to do about a failed write. A refusal is the account's problem, never the
 * signal's, so it is never told to "check your connection".
 * @param {unknown} err
 * @returns {string}
 */
export function failureAdvice(err) {
    return isAccessFailure(err) ? 'you may have been signed out. Please sign in again.' : 'check your connection and try again.';
}

/**
 * What a failed write tells the person who started it, on any page: an UNKNOWN outcome says it may still send
 * (`unconfirmedWriteLine`); anything else is `failed`, then `failureAdvice`.
 * @param {unknown} err
 * @param {{ failed: string, what: string, whereToCheck: string, more?: string }} words
 *   `failed` leads a failure ('Couldn’t remove'); `what` and `whereToCheck` word an unknown outcome ('this removal',
 *   'this list'); `more` follows a failure only ('Your changes are still here.').
 * @returns {string}
 */
export function writeFailureLine(err, { failed, what, whereToCheck, more = '' }) {
    return unconfirmedWriteLine(err, what, whereToCheck) ?? `${failed} — ${failureAdvice(err)}${more ? ' ' + more : ''}`;
}

/**
 * Stop waiting for a request once the account it was made as is gone.
 * WHY: Firebase Auth signs the user out when a token refresh is REFUSED (after an admin reset, a password change
 * elsewhere, or Set up accounts taking an account back). Firestore then switches user and does NOT settle the old
 * user's commit promises (`syncEngineHandleCredentialChange`) — the write stays queued and sends if that member signs
 * in again. So `batch.commit()` would never answer ("Saving…" for good). This rejects with SIGNED_OUT_CODE the moment
 * the account stops being `uid`.
 * It does NOT claim the write failed: callers word it as unconfirmed. With no account at the start, the request is
 * returned unwatched.
 * @template T
 * @param {Promise<T>} request
 * @param {{ uid: string|null|undefined, watch: (cb: (user: { uid: string }|null) => void) => () => void }} deps
 *   `watch` subscribes to auth state and returns an unsubscribe (onAuthStateChanged's shape).
 * @returns {Promise<T>}
 */
export function abandonOnSignOut(request, { uid, watch }) {
    if (!uid) return request;
    /** @type {() => void} */ let stop = () => {};
    let done = false;
    const lost = new Promise((_, reject) => {
        const unsub = watch(user => {
            if (done || (user && user.uid === uid)) return;
            reject(Object.assign(new Error('Signed out before the request settled'), { code: SIGNED_OUT_CODE }));
        });
        // The request may have settled while `watch` was subscribing.
        if (done) unsub(); else stop = unsub;
    });
    const settle = () => { done = true; stop(); };
    request.then(settle, settle);
    lost.catch(settle);
    return Promise.race([request, lost]);
}

/**
 * The whole of `withClaimRetry` (firebase-client.js), here so Node can run it: runWithClaimRetry with EACH ATTEMPT
 * bounded by abandonOnSignOut — never the refresh between them.
 * WHY PER ATTEMPT: the refresh sends nothing, and a REFUSED refresh is exactly how Auth signs an account out. Watched
 * around the whole run, a write the rules had REFUSED would be reported "not confirmed", and runGatedWrite would
 * block the page's writes until reload. Per attempt, the refusal stands and the caller says "sign in again".
 * `uid` is the account at START; an account changed during the refresh is never retried (`currentUid`). A retry still
 * on its way when the account goes is unknown, and reported so.
 * @template T
 * @param {() => Promise<T>} fn  re-runnable, as runWithClaimRetry requires
 * @param {{ retryCode: string, hasUser: () => boolean, refresh: () => Promise<any>, uid: string|null|undefined,
 *           currentUid: () => string|null|undefined,
 *           watch: (cb: (user: { uid: string }|null) => void) => () => void }} deps
 * @returns {Promise<T>}
 */
export function runWatchedClaimRetry(fn, { retryCode, hasUser, refresh, uid, currentUid, watch }) {
    return runWithClaimRetry(() => abandonOnSignOut(fn(), { uid, watch }), { retryCode, hasUser, refresh, uid, currentUid });
}

/**
 * Call `onLost` ONCE when this page's account has GONE — nobody signed in, still nobody after `settleMs` — while the
 * page's session still names its member. The other half of abandonOnSignOut: a page already shown has no sign-in box
 * until reload, so the caller shows its overlay from `onLost`.
 * WHY IT WAITS, AND WHY A DIFFERENT ACCOUNT IS NOT A LOSS: Firebase shares one account across a browser's tabs, so a
 * colleague signing in from another tab (sign-out then sign-in) can look like a revocation, and this tab's re-login
 * would sign the COLLEAGUE out. So:
 *   · a different account arriving is somebody else's sign-in, never ours to undo;
 *   · a sign-out counts only once it has LASTED `settleMs` and `stillLost()` still agrees. A deliberate Sign out
 *     clears the local session first, so nothing shows.
 * @param {{ uid: string|null|undefined, watch: (cb: (user: { uid: string }|null) => void) => () => void,
 *           stillLost: () => boolean, onLost: () => void, settleMs?: number,
 *           setTimer?: (fn: () => void, ms: number) => any, clearTimer?: (id: any) => void }} deps
 * @returns {() => void} unsubscribe
 */
export function watchIdentityLoss({ uid, watch, stillLost, onLost, settleMs = 3000,
                                    setTimer = setTimeout, clearTimer = clearTimeout }) {
    if (!uid) return () => {};
    let fired = false;
    /** @type {any} */ let pending = null;
    /** @type {() => void} */ let stop = () => {};
    const unsub = watch(user => {
        if (fired) return;
        if (user) { if (pending !== null) { clearTimer(pending); pending = null; } return; }   // back, or someone else's sign-in
        if (pending !== null) return;
        pending = setTimer(() => {
            pending = null;
            if (fired || !stillLost()) return;
            fired = true;
            stop();
            onLost();
        }, settleMs);
    });
    stop = () => { if (pending !== null) { clearTimer(pending); pending = null; } unsub(); };
    return stop;
}
