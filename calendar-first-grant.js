// @ts-check
/**
 * calendar-first-grant.js — the member-only steps the Calendar runs on its FIRST grant: the claim sweep and the
 * forced "set your own password" step, and the promise the page's one-time notices queue behind (left
 * calendar-app.js on 1 Dec 2026).
 *
 * Owns: whether the password step could be due on this load (`passwordStepMayBeDue`, asked before anything
 *   else), running it behind the member's named session, and settling `passwordForceSettled` either way.
 * Does NOT own: WHEN the first grant happens — calendar-access.js's one-shot `onGranted`, which calendar-app.js
 *   hands `onFirstGrant` — the step itself (password-force.js), the claim sweep (session.js →
 *   `refreshClaimsIfStale`), or the notices (calendar-notices.js, which wait on the promise).
 * Edit here for: what the first grant runs for a member. The journeys are e2e/auth.spec.js's.
 */

import { CONFIG } from './roster-data.js';
import { getSession, ensureNamedSession, refreshClaimsIfStale } from './session.js';
import { initPasswordForce, passwordStepMayBeDue } from './password-force.js';

/**
 * @param {{ accessType: () => string }} deps  how the Calendar was opened (calendar-access.js → `getAccessType`);
 *   `grant()` sets it before calling `onGranted`, so `named` is readable on the first grant
 * @returns {{ onFirstGrant: () => void, passwordForceSettled: Promise<any> }}
 */
export function createFirstGrant({ accessType }) {
    /** Settles when the forced set-password step has run, or was not due — the notices wait on it. */
    /** @type {(v: any) => void} */ let _resolvePasswordForce = () => {};
    const passwordForceSettled = new Promise(resolve => { _resolvePasswordForce = resolve; });

    /**
     * The "set your own password" step, on the Calendar — the front door is a sign-in, so this is where
     * most members sign in, and the one-shot marker that sign-in sets must be consumed here. Two things
     * about the shape:
     *   · Whether it could be due is asked HERE first (`passwordStepMayBeDue`: a sign-in marker, or no
     *     record that this device has seen the member's own password). `ensureNamedSession` has to run
     *     before it (below), and that must not become an unconditional step on every load of the app's
     *     most-opened page — the Calendar's boot is measured to the millisecond.
     *   · `ensureNamedSession` is passed as `ready`, not skipped. The Calendar's boot confirms an
     *     identity WITHOUT feeding the auth store, so `authStatus` would read unresolved, the gate would
     *     refuse, and the marker — consumed before the gate on purpose — would be gone for good. For a
     *     member already current it is a local check, no network.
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

    /** The first grant's member-only steps: the claim sweep (else only in `ensureNamedSession`, which a
     *  named Calendar boot never calls) and the forced set-password step. Run from the ONE-SHOT
     *  `onGranted` — `grant()` sets the access type before calling it, so `named` is readable here, and
     *  a later grant is a RE-grant (a member signing in on a page granted before reloads it,
     *  calendar-access.js → `finishSignIn`). */
    function onFirstGrant() {
        if (accessType() !== 'named') { _resolvePasswordForce(false); return; }   // the notices need not wait
        refreshClaimsIfStale(CONFIG.CLAIM_EPOCH);   // fire-and-forget, one-shot per device per epoch
        _resolvePasswordForce(_runPasswordForce());
    }

    return { onFirstGrant, passwordForceSettled };
}
