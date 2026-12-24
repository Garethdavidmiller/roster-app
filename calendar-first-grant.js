// @ts-check
/**
 * calendar-first-grant.js — the member-only steps the Calendar runs on its FIRST grant: the claim sweep and
 * the forced "set your own password" step, and the promise the page's one-time notices queue behind.
 *
 * Owns: asking whether the password step could be due, running it behind the member's named session, and settling
 * `passwordForceSettled` either way.
 * Does NOT own: WHEN the first grant happens (calendar-access.js's one-shot `onGranted`), the step itself
 * (password-force.js), the claim sweep (session.js → `refreshClaimsIfStale`), or the notices (calendar-notices.js).
 */

import { CONFIG } from './roster-data.js';
import { getSession, ensureNamedSession, refreshClaimsIfStale } from './session.js';
import { initPasswordForce, passwordStepMayBeDue } from './password-force.js';

/**
 * @param {{ accessType: () => string }} deps  calendar-access.js → `getAccessType`; `grant()` sets it before calling
 *   `onGranted`, so `named` is readable on the first grant
 * @returns {{ onFirstGrant: () => void, passwordForceSettled: Promise<any> }}
 */
export function createFirstGrant({ accessType }) {
    /** Settles when the forced set-password step has run, or was not due. */
    /** @type {(v: any) => void} */ let _resolvePasswordForce = () => {};
    const passwordForceSettled = new Promise(resolve => { _resolvePasswordForce = resolve; });

    /**
     * The "set your own password" step. Most members sign in on the Calendar, and that sign-in's one-shot marker must
     * be consumed here.
     *   · `passwordStepMayBeDue` is asked FIRST: `ensureNamedSession` must run before the step, and must not become a
     *     cost on every load of the app's most-opened page.
     *   · `ensureNamedSession` is passed as `ready`, not skipped. The Calendar's boot confirms an identity WITHOUT
     *     feeding the auth store, so the step's gate would refuse, and the marker, consumed before the gate on
     *     purpose, would be gone for good. For a member already current it is a local check.
     * Never rejects: the overlay fails open by design, and the notices queue behind this promise.
     * @returns {Promise<boolean>}
     */
    async function _runPasswordForce() {
        const name = getSession()?.name;
        if (!name || accessType() !== 'named' || !passwordStepMayBeDue(name)) return false;
        try {
            return await initPasswordForce(name, { ready: ensureNamedSession(name).catch(() => false) });
        } catch (e) {
            console.warn('[Calendar] forced password step failed to run:', e);
            return false;
        }
    }

    /** The claim sweep (else only in `ensureNamedSession`, which a named Calendar boot never calls) and the forced
     *  set-password step. ONE-SHOT: a later grant is a RE-grant, and a member signing in on a page granted before
     *  reloads it (calendar-access.js → `finishSignIn`). */
    function onFirstGrant() {
        if (accessType() !== 'named') { _resolvePasswordForce(false); return; }   // the notices need not wait
        refreshClaimsIfStale(CONFIG.CLAIM_EPOCH);   // fire-and-forget, one-shot per device per epoch
        _resolvePasswordForce(_runPasswordForce());
    }

    return { onFirstGrant, passwordForceSettled };
}
