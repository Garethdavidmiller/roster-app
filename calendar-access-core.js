// @ts-check
/**
 * calendar-access-core.js — the PURE rules of Calendar access, split from `calendar-access.js`, which imports the
 * CDN SDK and cannot load in Node. The staff PIN is retired (owner decision): no client file recognises a PIN.
 *
 * THE TWO RULES THAT MUST SURVIVE AN EDIT:
 * 1. **`decideAccess` grants a NAMED member and nobody else.**
 * 2. **`none` is the answer whenever anything is missing.** No partial state: the base roster without its
 *    overrides shows somebody their ORIGINAL shift. A locked Calendar is a visible failure, a wrong one invisible.
 */

import { nameToEmail } from './auth-identity.js';

/**
 * May a one-time notice OPEN, given this browser's access? The one audience is `'members'` (owner decision);
 * anything else, a typo included, is refused, because failing closed is noticed in testing. The caller must leave a
 * suppressed notice UNFLAGGED, so it arrives when the device is next signed in.
 * @param {'members'|string} audience  as declared by the notice
 * @param {'named'|'none'|string} accessType  getAccessType()
 * @returns {boolean}
 */
export function noticeAudienceAllows(audience, accessType) {
    return audience === 'members' && accessType === 'named';
}

/**
 * May the day panel offer a PERSONAL action ("Leave dates", "Pay estimate")? Both mean *yours*, so never on a
 * colleague's day (owner decision). TWO REFUSALS, NEITHER SUBSUMING THE OTHER:
 *   1. **Only on a NAMED grant**: a stored name can sit behind a locked page whose identity failed to restore.
 *   2. **The calendar on screen must be the signed-in member's own**: an action that silently switches subject is
 *      worse than none.
 * An absent, blank or unmatched name refuses; the drawer is the fallback.
 * @param {object} input
 * @param {'named'|'none'|string} input.accessType  getAccessType()
 * @param {string|null|undefined} input.sessionName   the signed-in member (getSession()?.name)
 * @param {string|null|undefined} input.shownMember   whose calendar is on screen
 * @returns {boolean}
 */
export function personalActionsAllowed({ accessType, sessionName, shownMember }) {
    if (accessType !== 'named') return false;
    const who = typeof sessionName === 'string' ? sessionName.trim() : '';
    const shown = typeof shownMember === 'string' ? shownMember.trim() : '';
    return !!who && who === shown;
}

/**
 * Decide what kind of Calendar access this browser has RIGHT NOW.
 * @param {object} input
 * @param {{ name?: string|null }|null|undefined} input.session  the local MYB session (getSession())
 * @param {{ uid?: string, isAnonymous?: boolean, email?: string|null }|null|undefined} input.firebaseUser  auth.currentUser
 * @returns {'named'|'none'}
 */
export function decideAccess({ session, firebaseUser }) {
    const named = !!(session && typeof session.name === 'string' && session.name.trim());
    const u = firebaseUser || null;

    // Rule 1: a live named session backed by a restored named Firebase identity. Each half rejects a case the
    // other cannot see:
    //   · session, no Firebase user (a failed restore) — reads would be denied and the base roster shown silently;
    //   · Firebase user, no session — what `reconcileExpiredIdentity` tears down;
    //   · a Firebase user who is somebody ELSE (another tab signed them in) — an account's email must be THIS
    //     member's. One with NO email passes: no client mints one, and the browser suite's stand-in has none.
    if (named && u && !u.isAnonymous
        && (!u.email || u.email === nameToEmail(String(session?.name).trim()))) return 'named';

    // Rule 2: everything else, an anonymous identity included.
    return 'none';
}

/**
 * The transient failures that mean the CONNECTION never answered; `auth/reset-check-unavailable` is the check that
 * runs before the sign-in (AUTH_AND_SESSIONS.md 23). The other transient codes are left out on purpose: a rate limit
 * (the station's shared address) is not helped by trying again, and an internal or storage failure is not a
 * connection. Those keep the member's own sign-in.
 */
const NO_ANSWER_CODES = new Set(['auth/network-request-failed', 'auth/timeout', 'auth/reset-check-unavailable']);

/**
 * WHY A HELD SESSION'S SILENT SIGN-IN DID NOT OPEN THE CALENDAR, so the card says what happened (owner decision:
 * being asked to sign in again with no signal reads as being signed out). REFUSED gets the member's come-back card;
 * NO ANSWER keeps the session (AUTH_AND_SESSIONS.md 23) and the card names the connection. From the auth store:
 *   · `initialising`, `resolving` — no answer yet;
 *   · the browser says it is OFFLINE — no answer, whatever the store says: an offline "refusal" never came from a
 *     server. A member flagged as migrated plans NO attempt (silent-sign-in.js → `planSilentAttempt`), so the store
 *     ends on `signedOut` with nothing sent, and the card would ask for a password it could not send. If the browser
 *     is wrong about being offline, the card's "Sign in instead" is a tap away;
 *   · `degraded` — no answer for a connection code (`NO_ANSWER_CODES`), otherwise the sign-in's;
 *   · a definitive answer (`signedOut`, `error`, …) while online — refused.
 * @param {{ online: boolean|undefined, authStatus: string, authError?: string|null }} r
 * @returns {'no-answer'|'refused'}
 */
export function heldLockReason({ online, authStatus, authError = null }) {
    if (online === false) return 'no-answer';
    if (authStatus === 'initialising' || authStatus === 'resolving') return 'no-answer';
    if (authStatus === 'degraded') return NO_ANSWER_CODES.has(authError ?? '') ? 'no-answer' : 'refused';
    return 'refused';
}

/** The codes that say the NETWORK failed, as against an attempt that is only slow (`auth/timeout`). */
const NETWORK_CODES = new Set(['auth/network-request-failed', 'auth/reset-check-unavailable']);

/**
 * WHICH NO ANSWER, for the no-connection card's words. "No connection" is said only when known: the browser says it
 * is offline, or the attempt failed on the network. Otherwise the card says "Still connecting", because a slow but
 * WORKING connection also times out. Asked only for a held session `heldLockReason` called no answer.
 * @param {{ online: boolean|undefined, authStatus: string, authError?: string|null }} r
 * @returns {'offline'|'waiting'}
 */
export function noAnswerKind({ online, authStatus, authError = null }) {
    if (online === false) return 'offline';
    return authStatus === 'degraded' && NETWORK_CODES.has(authError ?? '') ? 'offline' : 'waiting';
}

// There is no narrower, provisional answer: that paint was RETIRED (owner decision). DECISIONS.md → "The provisional
// paint".

