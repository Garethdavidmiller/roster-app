// @ts-check
/**
 * calendar-access-core.js — the PURE rules of Calendar access, split from `calendar-access.js` (which imports
 * the CDN SDK and cannot load in Node) — as `auth-state-core.js` / `auth-state.js`. The staff PIN is retired
 * (owner, 23 Nov 2026): no client file recognises a PIN.
 *
 * THE TWO RULES THAT MUST SURVIVE AN EDIT:
 * 1. **`decideAccess` grants a NAMED member and nobody else.**
 * 2. **`none` is the answer whenever anything is missing.** No partial state: a Calendar with the base roster
 *    but no overrides shows somebody their ORIGINAL shift — a locked Calendar is a visible failure, a wrong
 *    one invisible.
 */

import { nameToEmail } from './auth-identity.js';

/**
 * May a one-time notice OPEN, given this browser's access? The one audience is `'members'` (`named`);
 * `'signed-out'` and `'everyone'` went with the staff PIN (owner, 23 Nov 2026). Anything else, a typo
 * included, is refused — failing closed is noticed in testing. A suppressed notice must be left UNFLAGGED by
 * its caller, so it arrives when the device is next signed in.
 * @param {'members'|string} audience  as declared by the notice
 * @param {'named'|'none'|string} accessType  getAccessType()
 * @returns {boolean}
 */
export function noticeAudienceAllows(audience, accessType) {
    return audience === 'members' && accessType === 'named';
}

/**
 * May the day panel offer a PERSONAL action ("Leave dates", "Pay estimate")? Both mean *yours*: following one
 * from a colleague's day to your own leave list is a contradiction the member must work out (owner, 6 Sep
 * 2026). TWO REFUSALS, NEITHER SUBSUMING THE OTHER:
 *   1. **Only on a NAMED grant**, whatever the device remembers: a stored name can sit behind a locked page
 *      whose identity failed to restore (KNOWN_LIMITATIONS → "One interaction to expect on iOS").
 *   2. **The calendar on screen must be the signed-in member's own** (anyone may view a colleague's roster;
 *      an action that silently switches subject is worse than none).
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
 *
 * @param {object} input
 * @param {{ name?: string|null }|null|undefined} input.session  the local MYB session (getSession())
 * @param {{ uid?: string, isAnonymous?: boolean, email?: string|null }|null|undefined} input.firebaseUser  auth.currentUser
 * @returns {'named'|'none'}
 */
export function decideAccess({ session, firebaseUser }) {
    const named = !!(session && typeof session.name === 'string' && session.name.trim());
    const u = firebaseUser || null;

    // Rule 1: a live named session backed by a restored named Firebase identity — each half rejects a case
    // the other cannot see:
    //   · session without a Firebase user (a failed IndexedDB restore) — reads would be denied and the base
    //   roster shown silently;
    //   · Firebase user without a session — what `reconcileExpiredIdentity` tears down;
    //   · a Firebase user who is somebody ELSE (another tab signed them in): an account with an email must
    //   carry THIS member's. One with NO email passes — no client mints one, and requiring it locked out the
    //   browser suite's stand-in identity.
    if (named && u && !u.isAnonymous
        && (!u.email || u.email === nameToEmail(String(session?.name).trim()))) return 'named';

    // Rule 2: everything else — an anonymous identity included, which used to be the Calendar's whole
    // auth model and now grants nothing.
    return 'none';
}

/**
 * The transient failures that mean the CONNECTION never answered — the network failed, timed out, or the reset check
 * (which runs before the sign-in, AUTH_AND_SESSIONS.md 23) could not be reached. The other transient codes are not the
 * signal: a rate limit (`auth/too-many-requests`, the station's shared address) is not helped by trying again, and an
 * internal or storage failure is not a connection; those keep the member's own sign-in (review, 12 Dec 2026).
 */
const NO_ANSWER_CODES = new Set(['auth/network-request-failed', 'auth/timeout', 'auth/reset-check-unavailable']);

/**
 * WHY A HELD SESSION'S SILENT SIGN-IN DID NOT OPEN THE CALENDAR, so the card says what happened (owner, 12 Dec 2026:
 * on a train with no signal the Calendar asked them to sign in again, which reads as being signed out). The attempt
 * either reached an ANSWER and was refused — the member's own come-back card — or never reached one: no connection,
 * or still waiting. That is not a sign-out. The session is kept (AUTH_AND_SESSIONS.md 23), so the card names the
 * connection. The auth store is the classification (`terminalAuthEvent`, session.js; auth-policy.js's `pending` reads
 * the same statuses):
 *   · still starting or still trying (`initialising`, `resolving`) — no answer;
 *   · the browser knows it is OFFLINE — no answer, whatever the store says (calendar audit B3/O2, 16 Dec 2026). An
 *     offline "refusal" never came from a server: a member this device has flagged as migrated, whose reset was
 *     checked in the last six hours, plans NO attempt (silent-sign-in.js → `planSilentAttempt`), so the store ends on
 *     `signedOut` with nothing sent, and the card asked for a password the sign-in then could not send. A browser that
 *     wrongly says it is offline is not a dead end either: the card's "Sign in instead" is a tap away, and its own
 *     tries ask again once `online` fires;
 *   · a transient failure (`degraded`) — no answer when its code is the connection's (`NO_ANSWER_CODES`); any other
 *     transient code is the sign-in's;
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

/** The codes that say the NETWORK failed, as against an attempt that is only slow (`auth/timeout`: the auth layer has
 *  not started yet). `auth/reset-check-unavailable` is the reset check that could not be reached. */
const NETWORK_CODES = new Set(['auth/network-request-failed', 'auth/reset-check-unavailable']);

/**
 * WHICH NO ANSWER (calendar audit O3, 16 Dec 2026), for the no-connection card's words. "No connection" is a fact the
 * card states, so it is said only when it is known: the browser says it is offline, or the attempt failed on the
 * network. Otherwise the attempt is still out, or timed out waiting — which a slow but WORKING connection also
 * produces — and the card says "Still connecting". Asked only for a held session `heldLockReason` called no answer.
 * @param {{ online: boolean|undefined, authStatus: string, authError?: string|null }} r
 * @returns {'offline'|'waiting'}
 */
export function noAnswerKind({ online, authStatus, authError = null }) {
    if (online === false) return 'offline';
    return authStatus === 'degraded' && NETWORK_CODES.has(authError ?? '') ? 'offline' : 'waiting';
}

// There is no second, narrower answer. `decideProvisionalAccess` — a member-scoped paint of this
// device's own cached roster before `decideAccess` could say `named` — was RETIRED on
// 26 Sep 2026 by owner decision: the cache read it relied on queues behind the same Firebase Auth
// start-up it was meant to overtake, so it could not win. DECISIONS.md → "The provisional paint".

