// @ts-check
/**
 * account-calls.js — the browser's side of the ACCOUNT endpoints: the admin's one-time code (`issueRecoveryCode`),
 * Reset (`resetMemberPassword`) and provisioning audit (`getAccountSetupGaps`), and a locked-out member's request
 * (`requestPasswordReset`) and code (`redeemRecoveryCode`).
 *
 * A factory taking `auth`, so it imports nothing from firebase-client.js (no cycle); firebase-client.js builds it
 * once and re-exports them.
 *
 * The rule they all keep: a deadline ABOVE the endpoint's own ceiling (fetch-timeout.js), and a WRITE that times out
 * says it may still have happened — the server can finish after we stop waiting. No code or password is ever logged.
 */

import { fetchWithTimeout, isFetchTimeout, serverError } from './fetch-timeout.js';
import { functionUrl } from './function-url.js';

/**
 * An admin's Reset or code failed BEFORE anything was sent: the one failure that knows for certain that nothing was
 * changed. Operations says so beside Retry (operations-reset.js `resetFailure`, operations-code.js `codeFailure`).
 */
export const RESET_NOT_SENT = 'reset/not-sent';

/**
 * `issueRecoveryCode`'s answer (functions/recovery-codes.js), nothing in it assumed: the last three are a lost phone's.
 * @typedef {{ code?: string, expiresAt?: string, lostDevice?: boolean, revoked?: boolean, pushReleaseFailed?: boolean }} CodeAnswer
 */

/**
 * @param {{ auth: { currentUser: any } }} deps
 */
export function buildAccountCalls({ auth }) {
    /**
     * The bearer header of an admin's write, its token renewed first. NOTHING HAS BEEN SENT YET, so a failure here is
     * marked: the row says nothing changed rather than a bare "Retry". `signedOut`: the cause is not the signal, and
     * Retry cannot mend it.
     * @returns {Promise<Record<string, string>>}
     */
    async function adminHeaders() {
        const user = auth.currentUser;
        if (!user) throw Object.assign(new Error('No admin is signed in here, so the request was not sent'), { code: RESET_NOT_SENT, signedOut: true });
        try {
            const { token } = await user.getIdTokenResult(/* forceRefresh */ true);
            return { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' };
        } catch (err) {
            throw Object.assign(new Error('Couldn’t renew the admin sign-in, so the request was not sent', { cause: err }), { code: RESET_NOT_SENT });
        }
    }

    /**
     * The answer of a WRITE. The body is read inside the same `try` as the request: it shares the deadline, so one cut
     * off by it is a timeout too — and the abort stopped us waiting, not the server working, so a timeout never claims
     * that nothing happened.
     * @param {Promise<Response>} request @param {string} maybe  what may still have happened, for the log
     * @returns {Promise<any>}
     */
    async function answerOf(request, maybe) {
        try {
            const r = await request;
            if (!r.ok) throw serverError(r.status, await r.text());
            return await r.json();
        } catch (err) {
            if (isFetchTimeout(err)) throw new Error(`Timed out waiting for the server — ${maybe}`, { cause: err });
            throw err;
        }
    }

    const RESET_PASSWORD_URL = functionUrl('resetMemberPassword');

    /**
     * Reset a member's password to the surname default (admin claim enforced server-side, which also stamps
     * `passwordStatus.resetAt`). It always signs the member out on every device.
     * @param {string} memberName
     * @param {{ lostDevice?: boolean }} [opts] a lost phone: no notice, every push record released — only for `true`
     *   itself
     * @returns {Promise<any>} the function's JSON response
     */
    async function resetMemberPassword(memberName, { lostDevice = false } = {}) {
        const headers = await adminHeaders();
        // 65s: above the endpoint's own 60s ceiling.
        return answerOf(fetchWithTimeout(RESET_PASSWORD_URL, {
            method: 'POST', headers,
            body: JSON.stringify(lostDevice === true ? { member: memberName, lostDevice: true } : { member: memberName }),
        }, 65_000), 'the reset may still have gone through. Check Account status before trying again.');
    }

    const ISSUE_CODE_URL = functionUrl('issueRecoveryCode');

    /**
     * Make a member a one-time code (admin claim enforced server-side). The answer is the ONLY copy of it: the server
     * keeps a hash. An ordinary code changes nothing until it is used; a lost phone's shuts the account out first.
     * @param {string} memberName
     * @param {{ lostDevice?: boolean }} [opts] only for `true` itself
     * @returns {Promise<CodeAnswer>}
     */
    async function issueRecoveryCode(memberName, { lostDevice = false } = {}) {
        const headers = await adminHeaders();
        return answerOf(fetchWithTimeout(ISSUE_CODE_URL, {
            method: 'POST', headers,
            body: JSON.stringify(lostDevice === true ? { member: memberName, lostDevice: true } : { member: memberName }),
        }, 65_000), 'a code may have been made, which nobody has seen.');
    }

    const REDEEM_CODE_URL = functionUrl('redeemRecoveryCode');

    /**
     * Set a member's own password with a one-time code. Called from the sign-in card by somebody NOT signed in, so it
     * sends **no auth token**: the code is the proof. It signs nobody in.
     * @param {string} memberName @param {string} code @param {string} password
     * @returns {Promise<unknown>} that it resolved is the answer; a refusal's body carries `reason` (login-code.js)
     */
    async function redeemRecoveryCode(memberName, code, password) {
        return answerOf(fetchWithTimeout(REDEEM_CODE_URL, {
            method:  'POST',
            headers: { 'Content-Type': 'application/json' },
            body:    JSON.stringify({ member: memberName, code, password }),
        }, 65_000), 'the new password may still have been set.');
    }

    const ACCOUNT_GAPS_URL = functionUrl('getAccountSetupGaps');

    /**
     * Which roster members are not properly set up, and which leavers can still sign in (admin only, enforced
     * server-side). A pure read.
     *
     * It returns NAMES deliberately: a count of gaps the admin cannot act on is worse than none. `setUp` is fixed by
     * Set up accounts; `leavers` needs the separate confirmed disable sweep.
     *
     * `refused` present means the server could not see the accounts and declined to answer — **not the same as "no
     * gaps"**, and never rendered as one.
     * @returns {Promise<{ refused?: string, setUp: {name: string, why: 'no-account'|'other-member'|'disabled'|'claims'|'unstamped'}[], leavers: string[] }>}
     */
    async function getAccountSetupGaps() {
        const user = auth.currentUser;
        if (!user) throw new Error('Not signed in');
        const { token } = await user.getIdTokenResult(/* forceRefresh */ true);
        // A READ, so a timeout may say plainly that it failed: no try. 65s clears the server's 60s ceiling.
        const r = await fetchWithTimeout(ACCOUNT_GAPS_URL, {
            method:  'GET',
            headers: { 'Authorization': `Bearer ${token}` },
        }, 65_000);
        if (!r.ok) throw serverError(r.status, await r.text());
        return r.json();
    }

    /** The public `requestPasswordReset` endpoint (AUTH_AND_SESSIONS.md → "The reset-request queue"). */
    const REQUEST_RESET_URL = functionUrl('requestPasswordReset');

    /**
     * Ask the admin to reset a member's password. Called from the LOGIN OVERLAY by someone NOT signed in, so it sends
     * **no auth token**: a locked-out member cannot write to Firestore. The endpoint checks the name against the
     * server's roster and records a request; it never resets anything.
     * @param {string} memberName  as picked in the login dropdown (never free-typed)
     * @returns {Promise<any>}
     */
    async function requestPasswordReset(memberName) {
        // 35s: above the endpoint's own 30s ceiling. The request MAY have been recorded, so say "couldn't confirm",
        // never "not sent": told it failed, a member asks again and the throttle silently drops the repeat.
        return answerOf(fetchWithTimeout(REQUEST_RESET_URL, {
            method:  'POST',
            headers: { 'Content-Type': 'application/json' },
            body:    JSON.stringify({ member: memberName }),
        }, 35_000), 'your request may still have been sent.');
    }

    return { resetMemberPassword, issueRecoveryCode, redeemRecoveryCode, getAccountSetupGaps, requestPasswordReset };
}
