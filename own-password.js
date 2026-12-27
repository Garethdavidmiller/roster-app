// @ts-check
/**
 * own-password.js — re-authenticating with, and changing, the signed-in member's OWN password: the two calls Settings
 * → Password and the forced change (password-force.js) both make, and the SAVE SEQUENCE around them
 * (`runPasswordSave`, its deadline helpers and `SAVE_TIMEOUT_MS`).
 *
 * A factory with every Firebase handle injected, so it loads in Node; firebase-client.js builds it once and
 * re-exports both. Tests: firebase-client.test.mjs, password-force.test.mjs.
 *
 * ── THREE PROPERTIES AN EDIT CAN SILENTLY BREAK ──
 *   1. RE-AUTHENTICATION TRIES THE NEXT CANDIDATE ONLY ON A DEFINITIVE REJECTION. The candidates and the classifier
 *      are the sign-in's own (`credentialCandidatesFor`, `isCredentialRejection`). A transient failure stops at once:
 *      retrying behind it duplicates traffic, worsens rate-limiting and ends on a misleading error
 *      (AUTH_AND_SESSIONS.md → "The gated dual-attempt").
 *   2. A CHANGED PASSWORD IS NEVER REPORTED AS UNCHANGED. `changeOwnPassword` resolves once the password HAS changed.
 *      The `passwordSetAt` stamp is a SEPARATE Firestore write that can fail on its own; if that failed the change,
 *      the member would retry with a password that NO LONGER EXISTS. So `stamp` settles false and never rejects: only
 *      the migration record (a monitoring signal, not a security control) is missing until the next successful set.
 *      It is counted until it lands (`trackBackgroundWrite`), so no update reload can drop it.
 *   3. IT IS THE PAGE MEMBER'S OWN ACCOUNT, OR NOTHING IS SENT. Both act on `auth.currentUser`, which another tab can
 *      change, while the page's member comes from its local session — and the forced change needs no
 *      re-authentication, so a colleague signed in from another tab could have their password set to what this member
 *      typed. So both refuse, coded `NOT_THIS_MEMBER`, unless the account's email is `nameToEmail(memberName)`. That
 *      is never a credential rejection, so it never reads "Current password incorrect" and sends somebody to an admin
 *      reset.
 */

import { credentialCandidatesFor, isCredentialRejection, nameToEmail } from './auth-identity.js';

/** Both calls refuse with this when the signed-in account is not the page's member (property 3). */
const NOT_THIS_MEMBER = 'myb/account-mismatch';

/**
 * @param {object} deps
 * @param {{ currentUser: any }} deps.auth  read at CALL time — never a user captured at build
 * @param {(user: any, credential: any) => Promise<any>} deps.reauthenticateWithCredential
 * @param {{ credential: (email: string, password: string) => any }} deps.EmailAuthProvider
 * @param {(user: any, password: string) => Promise<void>} deps.updatePassword
 * @param {(memberName: string) => Promise<void>} deps.savePasswordSetAt  the migration stamp
 * @param {<T>(p: Promise<T>) => Promise<T>} deps.trackBackgroundWrite  counts a write no page started (write-gate.js)
 */
export function buildPasswordClient({ auth, reauthenticateWithCredential, EmailAuthProvider, updatePassword, savePasswordSetAt, trackBackgroundWrite }) {
    /**
     * The signed-in account, read now — only if it is `memberName`'s own (property 3). @param {string} memberName
     * @returns {any}
     */
    function ownAccount(memberName) {
        const user = auth.currentUser;
        if (!user) throw new Error('Not signed in');
        if (typeof memberName !== 'string' || user.email !== nameToEmail(memberName)) {
            throw Object.assign(new Error('the signed-in account is not this member\'s'), { code: NOT_THIS_MEMBER });
        }
        return user;
    }

    /**
     * Re-authenticate the member with their typed CURRENT password, which Firebase requires before `updatePassword`
     * (property 1).
     * @param {string} memberName
     * @param {string} typed
     * @returns {Promise<void>} rejects `NOT_THIS_MEMBER` for another account, else with the last Firebase error
     */
    async function reauthenticateWithPassword(memberName, typed) {
        const user = ownAccount(memberName);
        const candidates = credentialCandidatesFor(memberName, typed);
        if (!candidates.length) throw Object.assign(new Error('empty password'), { code: 'auth/missing-password' });
        let lastErr;
        for (const pw of candidates) {
            try {
                await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, pw));
                return;
            } catch (e) {
                lastErr = e;
                if (!isCredentialRejection(/** @type {{ code?: string }|null|undefined} */ (e)?.code)) break;
            }
        }
        throw lastErr;
    }

    /**
     * Set the signed-in member's OWN password — the server never sees it — and START the `passwordSetAt` stamp
     * without waiting (property 2).
     * @param {string} memberName @param {string} newPassword
     * @returns {Promise<{ stamp: Promise<boolean> }>} rejects only if the password itself was not changed
     */
    async function changeOwnPassword(memberName, newPassword) {
        const user = ownAccount(memberName);
        // TRIMMED HERE, the one door every surface sets a password through, because sign-in sends the typed value
        // trimmed: a stored trailing space would be a password nobody can send.
        await updatePassword(user, newPassword.trim());   // (A) the password is now genuinely changed
        // (B) record migration — must not undo (A), and never awaited here.
        const stamp = trackBackgroundWrite(savePasswordSetAt(memberName)).then(() => true,
            (e) => { console.warn('[Auth] password changed, but passwordSetAt stamp failed:', e); return false; });
        return { stamp };
    }

    return { reauthenticateWithPassword, changeOwnPassword };
}

// ── THE SAVE SEQUENCE BOTH SURFACES RUN ──

/** Ceiling on each password network call — 8 s, the same as `AUTH_RESTORE_TIMEOUT_MS` (silent-sign-in.js). */
export const SAVE_TIMEOUT_MS = 8000;

/**
 * Reject `promise` if it hasn't settled in `ms`. Load-bearing: a promise that never settles would leave the MANDATORY
 * overlay on "Saving…" with its escape hidden.
 *
 * **Only for operations that change NOTHING** — a read, or an idempotent re-auth. Its rejection means "it did not
 * happen", which for a STATE-CHANGING call we cannot claim: use `settleOrTimeout`. The sign-in itself is the one
 * exception (login-core.js): its caller keeps the attempt and answers for one that lands late (`late`).
 * @template T @param {Promise<T>} promise @param {number} ms @returns {Promise<T>}
 */
export function withTimeout(promise, ms) {
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let timer;
    return /** @type {Promise<T>} */ (Promise.race([
        promise,
        new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error('timed out'), { code: 'myb/timeout' })), ms); }),
    ]).finally(() => clearTimeout(timer)));
}

/**
 * Race a promise against a deadline WITHOUT claiming that a slow operation failed: `Promise.race` stops *waiting*, it
 * does not *cancel*. Told it failed when it then succeeds, a member believes their old password still works — a route
 * into a genuine lockout.
 *
 *   { status: 'ok', value }        — settled in time
 *   { status: 'failed', error }    — genuinely rejected in time
 *   { status: 'pending', settled } — deadline passed, STILL RUNNING; `settled` resolves to an 'ok' or a 'failed'
 *   record, and never rejects
 * @template T @param {Promise<T>} promise @param {number} ms
 * @returns {Promise<{status:'ok',value:T}|{status:'failed',error:any}|{status:'pending',settled:Promise<{status:'ok',value:T}|{status:'failed',error:any}>}>}
 */
export function settleOrTimeout(promise, ms) {
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let timer;
    const settled = promise.then(
        value => /** @type {any} */ ({ status: 'ok', value }),
        error => /** @type {any} */ ({ status: 'failed', error }),
    );
    const deadline = new Promise(resolve => {
        timer = setTimeout(() => resolve(/** @type {any} */ ({ status: 'pending', settled })), ms);
    });
    return /** @type {any} */ (Promise.race([settled, deadline]).finally(() => clearTimeout(timer)));
}

/**
 * Re-authenticate (when asked to) and change the member's own password, returning what happened rather than throwing
 * it.
 *   · Re-authentication is time-boxed as a plain failure: it changes nothing, so retrying is free.
 *   · The change is timed ALONE, never with the stamp, and may come back `pending`.
 *   · The change is COUNTED for as long as it runs (`track`), past the deadline too, so every page's update reload
 *     and sign-out question can see it.
 *   · A failure carries `reauthed`, the STAGE it came from: a write refused after the current password was accepted
 *     must never read "Current password incorrect" (`passwordChangeFailure`).
 *     Nor may a change that LANDED WITHOUT AN ANSWER, sent again: the old one is refused by then. So the same new
 *     password is tried first as the current one (`unanswered`).
 * @param {object} a
 * @param {string} a.member
 * @param {string|null} a.current the typed current password, or null to skip re-authentication (the forced change
 *   straight after a sign-in, until Firebase asks for a recent one)
 * @param {string} a.next the new password, already validated
 * @param {(member: string, typed: string) => Promise<void>} a.reauthenticate
 * @param {(member: string, next: string) => Promise<any>} a.change
 * @param {<T>(p: Promise<T>) => Promise<T>} a.track
 * @param {{ next: string|null }} [a.unanswered]  the caller's own note, one for each form: the new password nobody answered for
 * @param {number} [a.ms]
 * @returns {Promise<{status:'ok', value:any}|{status:'failed', error:any, reauthed:boolean}|{status:'pending', settled:Promise<{status:'ok', value?:any, error?:any}|{status:'failed', value?:any, error:any}>}>}
 */
export async function runPasswordSave({ member, current, next, reauthenticate, change, track, unanswered = { next: null }, ms = SAVE_TIMEOUT_MS }) {
    let reauthed = false;
    try {
        let landed = false;
        if (unanswered.next === next) {
            landed = await withTimeout(reauthenticate(member, next), ms).then(() => true, e => { if (isCredentialRejection(e?.code)) return false; throw e; });
            if (!landed) unanswered.next = null;
        }
        if (current !== null && !landed) await withTimeout(reauthenticate(member, current), ms);
        reauthed = true;
        const res = await settleOrTimeout(track(change(member, next)), ms);
        const heard = (/** @type {{ status: string, error?: any }} */ r) => {   // a dropped connection is no answer
            unanswered.next = r.status === 'pending' || r.error?.code === 'auth/network-request-failed' ? next : null;
        };
        heard(res);
        if (res.status === 'pending') res.settled.then(heard);
        return res.status === 'failed' ? { ...res, reauthed } : res;
    } catch (error) {
        return { status: 'failed', error, reauthed };
    }
}
