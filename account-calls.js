// @ts-check
/**
 * account-calls.js — the browser's side of three ACCOUNT endpoints: the admin's Reset (`resetMemberPassword`), the
 * admin's provisioning audit (`getAccountSetupGaps`) and a locked-out member's reset request
 * (`requestPasswordReset`).
 *
 * A factory taking `auth`, so it imports nothing from firebase-client.js (no cycle); firebase-client.js builds it
 * once and re-exports the three.
 *
 * The rule all three keep: a deadline ABOVE the endpoint's own ceiling (fetch-timeout.js), and a WRITE that times out
 * says it may still have happened — the server can finish after we stop waiting.
 */

import { fetchWithTimeout, isFetchTimeout } from './fetch-timeout.js';
import { functionUrl } from './function-url.js';

/**
 * `resetMemberPassword` failed BEFORE anything was sent: the one failure that knows for certain that nothing was
 * reset. Operations says so beside Retry (operations-reset.js `resetFailure`).
 */
export const RESET_NOT_SENT = 'reset/not-sent';

/**
 * @param {{ auth: { currentUser: any } }} deps
 */
export function buildAccountCalls({ auth }) {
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
        const user = auth.currentUser;
        // NOTHING HAS BEEN SENT YET, here or in the renewal below: marked, so the row says nothing changed rather
        // than a bare "Retry". `signedOut`: the cause is not the signal, and Retry cannot mend it.
        if (!user) throw Object.assign(new Error('No admin is signed in here, so the reset was not sent'), { code: RESET_NOT_SENT, signedOut: true });
        let token;
        try {
            ({ token } = await user.getIdTokenResult(/* forceRefresh */ true));
        } catch (err) {
            throw Object.assign(new Error('Couldn’t renew the admin sign-in, so the reset was not sent', { cause: err }), { code: RESET_NOT_SENT });
        }
        // 65s: above the endpoint's own 60s ceiling.
        let r;
        try {
            r = await fetchWithTimeout(RESET_PASSWORD_URL, {
                method:  'POST',
                headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
                body:    JSON.stringify(lostDevice === true ? { member: memberName, lostDevice: true } : { member: memberName }),
            }, 65_000);
            // Read INSIDE the try: the body shares the deadline, so one cut off by it is a timeout too.
            if (!r.ok) { const e = await r.text(); throw new Error(`Server responded ${r.status}: ${e}`); }
            return await r.json();
        } catch (err) {
            // A WRITE: the abort stopped us waiting, not the server working. Never claim the reset did not happen.
            if (isFetchTimeout(err)) throw new Error('Timed out waiting for the server — the reset may still have gone through. Check Account status before trying again.', { cause: err });
            throw err;
        }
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
        if (!r.ok) { const e = await r.text(); throw new Error(`Server responded ${r.status}: ${e}`); }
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
        // 35s: above the endpoint's own 30s ceiling.
        let r;
        try {
            r = await fetchWithTimeout(REQUEST_RESET_URL, {
                method:  'POST',
                headers: { 'Content-Type': 'application/json' },
                body:    JSON.stringify({ member: memberName }),
            }, 35_000);
            // Read INSIDE the try, as above.
            if (!r.ok) { const e = await r.text(); throw new Error(`Server responded ${r.status}: ${e}`); }
            return await r.json();
        } catch (err) {
            // The request MAY have been recorded, so say "couldn't confirm", never "not sent": told it failed, a
            // member asks again and the throttle silently drops the repeat.
            if (isFetchTimeout(err)) throw new Error('Timed out waiting for the server — your request may still have been sent.', { cause: err });
            throw err;
        }
    }

    return { resetMemberPassword, getAccountSetupGaps, requestPasswordReset };
}
