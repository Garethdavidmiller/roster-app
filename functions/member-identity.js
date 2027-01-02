'use strict';

/**
 * functions/member-identity.js — WHICH member a verified ID token speaks for, or none. Requires only `nameToEmail`. No
 * Firebase, no HTTP.
 *
 * `decoded.name` alone is not ours: Firebase fills it from the account's DISPLAY NAME whenever no custom claim
 * overrides it, and any session may set its own — so a stranger could call itself "G. Miller" and mint document links.
 *
 * THE BINDING, as `firestore.rules` applies it (`isMember`): a `name` is believed only when the session signed in with
 * a PASSWORD and its email is the one that name derives to. Firebase allows one account per email, so only that account
 * can pass. The rules and this file are two copies of one rule, both tested against every roster name.
 *
 * AND THE SERVER-ONLY CLAIM: a name with no account yet could be registered by anybody at its derived email. `member`
 * is a custom claim setupRosterAuth stamps, equal to the name, which nothing a client can do produces, so it is
 * required too. KNOWN_LIMITATIONS.md → "The member claim".
 *
 * It returns the NAME, not a boolean, so a caller cannot check the binding and then read the unchecked field anyway.
 */

const { nameToEmail } = require('./auth-identity');

/**
 * Is this a roster sign-in address, `nameToEmail`'s domain, in any letter case? The server's copy of the address half of
 * `atRosterAddress()` in firestore.rules.
 * @param {unknown} email
 * @returns {boolean}
 */
function isRosterAddress(email) {
    return typeof email === 'string' && /^[^@]+@myb-roster\.local$/i.test(email);
}

/**
 * The member a decoded ID token genuinely belongs to, or `null`.
 * @param {any} claims  a verified, decoded ID token
 * @returns {string|null}
 */
function memberNameFromClaims(claims) {
    if (!claims || typeof claims !== 'object') return null;
    const name = claims.name;
    if (typeof name !== 'string' || !name) return null;
    if (claims.firebase?.sign_in_provider !== 'password') return null;
    if (typeof claims.email !== 'string' || !claims.email) return null;
    if (claims.member !== name) return null;
    return claims.email.toLowerCase() === nameToEmail(name).toLowerCase() ? name : null;
}

/**
 * Whether an existing account at a roster email must be TAKEN BACK before its claims are stamped: only when it carries
 * NO custom claim. Only the Admin SDK can set one, so any claim means this server or an admin's own script touched it.
 * Not `name`: that would also reset an admin given `{ admin: true }` by hand, the recovery RECOVERY_RUNBOOK.md →
 * "Restoring a lost admin claim" describes.
 * @param {{ customClaims?: Record<string, any>|null }} user
 * @returns {boolean}
 */
function mustReclaim(user) {
    const c = user && user.customClaims;
    return !c || Object.keys(c).length === 0;
}

/**
 * The `updateUser` field that removes every sign-in method but the password from an account being TAKEN BACK or
 * re-enabled: a new password alone leaves any other method its holder had linked working.
 * @param {{ providerData?: Array<{ providerId: string }> }} user
 * @returns {{ providersToUnlink?: string[] }}
 */
function unlinkOtherProviders(user) {
    const others = ((user && user.providerData) || []).map((p) => p && p.providerId)
        .filter((id) => id && id !== 'password');
    return others.length ? { providersToUnlink: others } : {};
}

/**
 * The OTHER member an existing account's claims belong to, or `null` when they are this address's own. Without it, an
 * account that came to hold a not-yet-provisioned colleague's address (an email change) would be handed that
 * colleague's identity and tier. The test is the ADDRESS: the member named in the claims must derive to this account's
 * own email. A respelling that still derives it is the same person; an account given `{ admin: true }` names nobody; a
 * claimed name that derives no address is treated as somebody else's.
 * @param {{ email?: string, customClaims?: Record<string, any>|null }} user
 * @returns {string|null}
 */
function claimedByAnotherMember(user) {
    const c = user && user.customClaims;
    if (!c || typeof c !== 'object') return null;
    const claimed = [c.member, c.name].find((n) => typeof n === 'string' && n) || null;
    if (!claimed) return null;
    let derived = '';
    try { derived = nameToEmail(claimed); } catch (_) { /* underivable: not this address's */ }
    const own = typeof user.email === 'string' ? user.email.toLowerCase() : '';
    return derived && own && derived.toLowerCase() === own ? null : claimed;
}

/**
 * What state the login at a member's address is in: THE ONE ANSWER, in the one order, for everything that asks. Set up accounts mends all but two of
 * them: `other-member`, which it refuses, and `usable`. A one-time code and a reset are of no use to any but `usable`, except that a reset takes an
 * `unstamped` account back. The Operations card says what each needs first (operations-accounts.js → `requestRemedy`).
 *   no-account   · nobody is at the address
 *   other-member · its claims name somebody else (`claimedByAnotherMember`)
 *   unstamped    · no claim at all, so it was registered from outside the app (`mustReclaim`)
 *   disabled     · switched off
 * @param {{ email?: string, disabled?: boolean, customClaims?: Record<string, any>|null }|null|undefined} user
 * @returns {'no-account'|'other-member'|'unstamped'|'disabled'|'usable'}
 */
function accountState(user) {
    if (!user) return 'no-account';
    if (claimedByAnotherMember(user)) return 'other-member';
    if (mustReclaim(user)) return 'unstamped';
    return user.disabled ? 'disabled' : 'usable';
}

/**
 * Whether a decoded ID token holds a TIER on an account at its roster sign-in address. The server's copy of
 * `isAdmin()`/`isManager()` in firestore.rules, which says why the claim alone is not enough. Strictly `true`; a token
 * with NO `member` claim (the runbook's hand-set admin) needs only a roster address, and any other must be the one that
 * claim derives to, so an empty or malformed one holds nothing. `name` is not consulted: without the claim it is the
 * display name.
 * @param {Record<string, unknown>|null|undefined} claims  a verified, decoded ID token
 * @param {'admin'|'manager'} role
 * @returns {boolean}
 */
function holdsRole(claims, role) {
    if (!claims || typeof claims !== 'object' || claims[role] !== true) return false;
    const { email, member } = claims;
    if (typeof email !== 'string' || !isRosterAddress(email)) return false;
    if (member === undefined || member === null) return true;
    return typeof member === 'string' && member !== '' && claimedByAnotherMember({ email, customClaims: { member } }) === null;
}

module.exports = { isRosterAddress, holdsRole, memberNameFromClaims, mustReclaim, claimedByAnotherMember, accountState, unlinkOtherProviders };
