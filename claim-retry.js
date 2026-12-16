// @ts-check
/**
 * claim-retry.js — pure "self-heal a stale-claim rejection once" runner, kept apart from firebase-client.js
 * (which loads the SDK from a CDN) so the SECURITY-CRITICAL retry decision is unit-testable in Node. The
 * caller injects `hasUser()` and `refresh()`.
 *
 * A newly provisioned or claim-changed manager/admin can hold an ID token minted BEFORE the claim (refreshed
 * only ~hourly), so the isolation rule refuses their on-behalf write (`permission-denied`, or
 * `storage/unauthorized`). One forced refresh + one retry picks the claim up, rather than telling them to
 * sign out and in.
 */

/**
 * The fields the app reads off a thrown value. A `catch` receives whatever was thrown, so a predicate that
 * sorts failures takes `unknown` and reads through this view, each field `unknown` too, for the caller to
 * compare or narrow (functions/caught.js argues the same for the server).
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
 * (`handleAccessLost`, calendar-access.js): "check your signal" against an expired session sends a member to
 * fix the one thing that is not wrong. One home for a rule that had two copies and a third site that needed
 * it.
 * Matched on Firestore's `permission-denied` PLUS the Calendar gate's local sentinel, from `err.code` or
 * `err.message` (a wrapper may have re-thrown). Anything else is a network failure and keeps the caller's
 * retry.
 * @param {unknown} err
 * @returns {boolean}
 */
export function isAccessFailure(err) {
    const code = err && (/** @type {Caught} */ (err).code || /** @type {Caught} */ (err).message);
    return code === 'permission-denied' || code === 'calendar-access-required'
        || (typeof code === 'string' && code.includes('permission-denied'));
}

/**
 * Run `fn`; on `err.code === retryCode` with a user present, force a token refresh and retry ONCE. If the
 * refresh throws (offline, or refused for a disabled/revoked account), re-throw the ORIGINAL error as itself
 * — never let a connectivity error REPLACE an authorisation denial; callers word on `err.code`, and a refusal
 * means "nothing was written". At most one retry.
 * `fn` MUST be re-runnable: build a FRESH `WriteBatch` each call (a committed batch cannot be re-committed).
 * Its return passes through.
 * ── THE RETRY GOES OUT AS THE ACCOUNT THAT MADE THE FIRST ATTEMPT, OR NOT AT ALL ── Auth is one per browser,
 * so another tab can sign a different member in during the refresh, and the SDK sends as whoever is signed
 * in. Given `uid` and `currentUid`, the retry is sent only while the account is unchanged; otherwise the
 * first refusal is passed on (nothing written — "sign in again"). Without `currentUid` (no caller in the app)
 * there is no check.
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
        // hasUser() is read synchronously immediately before refresh() with no await between, so the
        // signed-in user cannot change underneath us here (single-threaded event loop). The refresh
        // IS awaited, which is why the account is asked again before the retry (see above).
        if (isClaimRetryable(err, retryCode, hasUser())) {
            try {
                await refresh();               // force refresh → pick up the newly-set claim
            } catch {
                throw err;                     // preserve the original permission-denied / unauthorized
            }
            if (currentUid && (currentUid() ?? null) !== (uid ?? null)) throw err;   // another account now: never retried as it
            return await fn();                 // retry once with the fresh token
        }
        throw err;
    }
}

// The write gate (write-gate.js) and the wait for this device's own writes (own-writes.js) live in modules of
// their own and are re-exported here, so every caller keeps importing from claim-retry.js.
export * from './write-gate.js';
export * from './own-writes.js';
import { SIGNED_OUT_CODE, signedOutLine, UNCONFIRMED_CODE, UNCONFIRMED_LINE, unconfirmedWriteLine } from './write-gate.js';

/**
 * The Firestore codes that mean the write never reached a server that answered — no network, or no answer in time —
 * as distinct from a refusal. One list for every batched writer that tells "nothing may have landed" from "refused"
 * (admin-override-store.js, roster-import-save.js, al-leave-save.js): three copies could drift apart.
 * Asked with an error's code, which may be missing.
 * @type {ReadonlySet<string|undefined>}
 */
export const NO_SERVER_CODES = new Set(['unavailable', 'deadline-exceeded']);

/**
 * What a failed Admin save tells the person who pressed Save. Three causes, three instructions: an
 * account that went mid-save (the change may still send once they sign back in, so it is called
 * unconfirmed, never lost), a refusal, and everything else.
 * @param {any} err
 * @returns {string}
 */
export function saveFailureMessage(err) {
    // A refusal that already says what happened, in the reader's words (a delete refused over a
    // colleague's newer edit, admin-override-store.js) is shown as it is.
    if (typeof err?.line === 'string' && err.line) return err.line;
    if (err?.code === SIGNED_OUT_CODE) return signedOutLine('this change', 'Saved Changes');
    if (err?.code === UNCONFIRMED_CODE) return UNCONFIRMED_LINE;
    return `Couldn’t save — ${failureAdvice(err)}`;
}

/**
 * ONE DECISION for every page: what to do about a write that failed, said for where the fix is. A refusal is the
 * account's problem, never the signal's, so it is never told to "check your connection" (the Link Designer and
 * Operations once said exactly that over a refusal).
 * @param {unknown} err
 * @returns {string}
 */
export function failureAdvice(err) {
    return isAccessFailure(err) ? 'you may have been signed out. Please sign in again.' : 'check your connection and try again.';
}

/**
 * What a failed write tells the person who started it, on any page: an UNKNOWN outcome says so (it may still send,
 * `unconfirmedWriteLine`), and anything else is `failed`, then what to do about it (`failureAdvice`).
 * @param {unknown} err
 * @param {{ failed: string, what: string, whereToCheck: string, more?: string }} words
 *   `failed` leads a failure ('Couldn’t remove'); `what` and `whereToCheck` word an unknown outcome
 *   ('this removal', 'this list'); `more` follows a failure only ('Your changes are still here.').
 * @returns {string}
 */
export function writeFailureLine(err, { failed, what, whereToCheck, more = '' }) {
    return unconfirmedWriteLine(err, what, whereToCheck) ?? `${failed} — ${failureAdvice(err)}${more ? ' ' + more : ''}`;
}

/**
 * Stop waiting for a request once the account it was made as is gone.
 * WHY (read in the SDKs, not assumed): (1) Firebase Auth signs the user out when a token refresh is REFUSED
 * (`_logoutIfInvalidated`) — after an admin reset, a password change elsewhere, or Set up accounts taking an
 * account back, the first write after the token's hour finds out; (2) Firestore then switches user and does
 * NOT settle the old user's commit promises (`syncEngineHandleCredentialChange`) — the write stays queued and
 * sends if that member signs in again. So `batch.commit()` never answered ("Saving…" for good). This rejects
 * with SIGNED_OUT_CODE the moment the account stops being `uid`.
 * It does NOT claim the write failed (it may still send): callers word it as unconfirmed. With no account at
 * the start, the request is returned unwatched.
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
        // Detach at once if the request already settled while `watch` was subscribing.
        if (done) unsub(); else stop = unsub;
    });
    const settle = () => { done = true; stop(); };
    request.then(settle, settle);
    lost.catch(settle);
    return Promise.race([request, lost]);
}

/**
 * The whole of `withClaimRetry` (firebase-client.js), here so Node can run it: runWithClaimRetry with EACH
 * ATTEMPT bounded by abandonOnSignOut — never the refresh between them.
 * WHY PER ATTEMPT: the refresh sends nothing, and a REFUSED refresh is exactly how Auth signs an account out
 * (`_logoutIfInvalidated` awaits the sign-out). Watched around the whole run, a write the rules had REFUSED
 * was reported "not confirmed" and runGatedWrite then blocked the page's writes until reload. Per attempt,
 * the refusal stands and the caller says "sign in again".
 * `uid` is the account at START; an account changed during the refresh is never retried (`currentUid`). A
 * retry still on its way when the account goes is unknown, and reported so.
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
 * Call `onLost` ONCE when this page's account has GONE — nobody signed in, still nobody after `settleMs` —
 * while the page's session still names its member. The other half of abandonOnSignOut: a page already shown
 * has no sign-in box until reload, so the caller shows its overlay from `onLost`.
 * WHY IT WAITS, AND WHY A DIFFERENT ACCOUNT IS NOT A LOSS: Firebase shares one account across a browser's
 * tabs (`_onStorageEvent`), so a colleague signing in from another tab (sign-out then sign-in) looked like a
 * revocation, and this tab's re-login signed the COLLEAGUE out. Now:
 *   · a different account arriving is somebody else's sign-in, never ours to undo;
 *   · a sign-out counts only once it has LASTED `settleMs` and `stillLost()` still agrees (no account, and
 *   the local session still names this page's member). A deliberate Sign out clears that session first, so
 *   nothing shows.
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
