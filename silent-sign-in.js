// @ts-check
/**
 * silent-sign-in.js — the RULES of the sign-in nobody typed: what a page load may try for a member whose 60-day local
 * session has no Firebase identity behind it, when a device that has seen the surname refused still asks whether an
 * admin reset ended its session (AUTH_AND_SESSIONS 23), and when a session BEGAN (`sessionStartMs`).
 *
 * Pure: no storage, no Firebase, no clock. session.js reads and writes the memory below and hands the time in. Tests:
 * session.test.mjs.
 *
 * ── THE MEMORY: A MEMBER'S ACCOUNT DOES NOT ACCEPT THE SURNAME ──
 * For a MIGRATED member the derived surname is a GUARANTEED wrong password. Trying it on every load delays the "enter
 * your password" card, and — the real reason for the flag — Firebase throttles by IP as well as by account, and the
 * whole station sits behind ONE address: enough doomed attempts and CORRECT typed passwords are refused with
 * `auth/too-many-requests`.
 *
 * The flag is set only on a wrong-password-class rejection of the SURNAME — never on `auth/user-not-found`, where a
 * later provisioning would make it valid (`remembersRefusal`). The reset probe in front of the sign-in is a sign-in
 * too, and ANY refusal of it sets the flag, a missing or DISABLED account included: neither can take the surname
 * until an admin acts, which stamps a reset anyway (`isRestCredentialRejection`, auth-identity.js). It is cleared the
 * moment any sign-in SUCCEEDS with the surname, so a stale flag costs one typed sign-in. Typed passwords are NEVER
 * gated by it.
 *
 * ── …AND IT STILL ASKS ABOUT A RESET, EVERY SIX HOURS ──
 * With no surname to try, the reset check would never run, and an admin reset would leave a flagged device's session
 * standing. So the flag holds WHEN it last asked, and the device asks again after `RESET_RECHECK_MS`
 * (`planSilentAttempt`). A refused surname or a THROTTLE is an answer and is noted (or every load would ask again and
 * keep the station's lock-out going), and a refused surname stops there. NO answer is not noted (the next load would
 * read it as refused), and it is asked once per sign-in attempt, not on each of its retries.
 *
 * ── A THROTTLE BEFORE ANY REFUSAL SAYS NOTHING OF THE SURNAME ──
 * So a device with no flag notes only WHEN, in the same key (`throttledNote`), and is held for `THROTTLE_HOLD_MS` under
 * the throttle's own code: nothing is asked, and the session is kept, as on the load that met it. Then it asks as if
 * nothing were remembered. A typed sign-in is never held.
 */

import { isCredentialRejection } from './auth-identity.js';

/**
 * How long anything waits for Firebase Auth to restore before it stops waiting. ONE number: the boot restore
 * (firebase-client.js), `restoreFirstAuthUser` (session.js) and a typed sign-in's "taking longer than usual" line
 * (login-overlay.js; the attempt itself is bounded by `SIGN_IN_GIVE_UP_MS`). It lives HERE because this module is
 * pure, so every user can import it without a cycle.
 */
export const AUTH_RESTORE_TIMEOUT_MS = 8000;

/**
 * The memory's localStorage key, holding WHEN the surname was last refused or asked about. @param {string} name
 * @returns {string}
 */
export const noDefaultKey = (name) => 'myb_auth_nodefault_' + name;

/** How often a FLAGGED device still asks whether an admin reset ended its session (invariant 23). */
export const RESET_RECHECK_MS = 6 * 3_600_000;

/** How long an UNFLAGGED device asks nothing after Google rate-limited it: long enough that a shared address is not kept
 *  locked out by its own page loads, short enough that a cleared limit is soon found cleared. */
export const THROTTLE_HOLD_MS = 15 * 60_000;

/** The memory of a throttle met with no refusal behind it. @param {number} now @returns {string} */
export const throttledNote = (now) => 'throttled:' + now;

/**
 * What the silent attempt may try for one member, given what this device remembers.
 * @param {{ surname: string, stored: string|null, now: number, unansweredThisAttempt: boolean, online?: boolean }} p
 *   `stored` — the memory as read, or null; `unansweredThisAttempt` — a recheck already asked in THIS sign-in attempt
 *   got no answer; `online` — `navigator.onLine`, believed only when it says NO
 * @returns {{ candidates: string[], recheck: boolean, held: string|null }}  `held`: ask nothing more in this attempt
 *   — the error session.js records, so it ends TRANSIENT and the session is kept
 */
export function planSilentAttempt({ surname, stored, now, unansweredThisAttempt, online }) {
    const throttled = /^throttled:(\d+)$/.exec(stored ?? '');
    if (throttled) {
        const since = now - Number(throttled[1]);
        if (since >= 0 && since < THROTTLE_HOLD_MS) return { candidates: [], recheck: false, held: 'auth/too-many-requests' };
        stored = null;
    }
    // A FLAG IS A FLAG, WHATEVER TIME IT CARRIES. A marker that cannot be a past time (not a time, or in the FUTURE
    // after a clock ran ahead) is DUE, read as long ago; otherwise the device would never ask about a reset.
    const at = Number(stored);
    const flaggedAt = !stored ? 0 : (Number.isFinite(at) && at > 0 && at <= now ? at : 1);
    const recheck = flaggedAt > 0 && now - flaggedAt > RESET_RECHECK_MS;
    if (recheck && unansweredThisAttempt) return { candidates: [], recheck, held: 'auth/reset-check-unavailable' };
    const candidates = surname && (!stored || recheck) ? [surname] : [];
    // NOTHING TO TRY AND NO CONNECTION TO ASK OVER IS NO ANSWER, never a refusal, which would clear the session of a
    // member opening Admin or Settings with no signal.
    if (!candidates.length && online === false) return { candidates, recheck, held: 'auth/network-request-failed' };
    // No candidates: session.js treats it as a definitive rejection.
    return { candidates, recheck, held: null };
}

/**
 * What a recheck's reset-probe answer does to the memory — only ever asked on a recheck. A refused surname is not here:
 * it is noted and stops the attempt on EVERY silent sign-in, a recheck or not (`weighResetProbe`, session.js), which
 * notes an unflagged device's throttle too.
 * @param {number|null|'credential'|'throttled'} resetAt  `probeResetAtMs`'s answer
 * @returns {{ note: boolean, unanswered: boolean }}  `note`: write the memory again, now; `unanswered`: hold the rest
 *   of this attempt's retries
 */
export function afterRecheck(resetAt) {
    return { note: resetAt === 'throttled', unanswered: resetAt === null };
}

/**
 * Does this rejection of the SURNAME teach the device that the account has moved on? @param {string|undefined} code
 * @returns {boolean}
 */
export function remembersRefusal(code) {
    return isCredentialRejection(code) && code !== 'auth/user-not-found';
}

// ── WHEN A SESSION BEGAN IS THE SERVER'S ANSWER, WHERE IT CAN BE HAD ──
//
// The session's start is compared with the server's `resetAt` (`sessionPredatesReset`, AUTH_AND_SESSIONS 23). From a
// DEVICE clock running a day ahead, a reset later that day would look OLDER than the session, and the lost phone
// would sign straight back in. So the start is Firebase's own `metadata.lastSignInTime`, if the account is THIS
// member's and the record is within `SIGN_IN_CLOCK_SKEW_MS` of the device clock (further is not this sign-in's
// record). Otherwise the device clock. The expiry is counted from the same start.

/** How far the server's record of a sign-in may stand from the device clock and still date the session. */
export const SIGN_IN_CLOCK_SKEW_MS = 3 * 86_400_000;

/**
 * When a session saved NOW began.
 * @param {{ email?: string|null, metadata?: { lastSignInTime?: string|null } }|null|undefined} user  `auth.currentUser`
 * @param {string} email  the member's own account (`nameToEmail`)
 * @param {number} now    the device clock
 * @returns {number}
 */
export function sessionStartMs(user, email, now) {
    const at = user && user.email === email ? Date.parse(user.metadata?.lastSignInTime ?? '') : NaN;
    return Number.isFinite(at) && Math.abs(now - at) <= SIGN_IN_CLOCK_SKEW_MS ? at : now;
}

// ── THE INSTALLED APP STAYS SIGNED IN (owner decision) ──
//
// A session lasts `SESSION_MS` from sign-in in a browser tab or on a desktop (the owner's choice). In the app
// installed on a phone's home screen it is RENEWED on each open: "If it is on someone's personal mobile, why am I
// asking them to sign in every 60 days." Nobody installs the app on a shared station PC, and the work phones are one
// person each (owner).
//
// What keeps that safe is that the renewal asks Firebase, never the device: only with the member's own account
// restored AND a token the server issued within the hour (`renewWhenServerVouches`, session.js). So a disabled
// account stops renewing within the hour, revoked credentials or a sign-out end it as always, and an admin reset
// still signs the phone out (it compares the session's START, which renewal never moves). An ended session is never
// revived.

/** The least a renewal moves the expiry, so it writes at most once a day. */
export const RENEW_STEP_MS = 86_400_000;

/**
 * The new expiry for a session opened now, or null when nothing should be written.
 * @param {{ expiry: unknown, installed: boolean, now: number, sessionMs: number }} input
 * @returns {number|null}
 */
export function renewedExpiry({ expiry, installed, now, sessionMs }) {
    if (!installed) return null;                                  // a tab or a desktop keeps the fixed lifetime
    if (typeof expiry !== 'number' || !Number.isFinite(expiry) || now >= expiry) return null;   // never revive an ended session
    const next = now + sessionMs;
    return next - expiry >= RENEW_STEP_MS ? next : null;
}
