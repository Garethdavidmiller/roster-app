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

// There is no second, narrower answer. `decideProvisionalAccess` — a member-scoped paint of this
// device's own cached roster before `decideAccess` could say `named` — was RETIRED on
// 26 Sep 2026 by owner decision: the cache read it relied on queues behind the same Firebase Auth
// start-up it was meant to overtake, so it could not win. DECISIONS.md → "The provisional paint".

