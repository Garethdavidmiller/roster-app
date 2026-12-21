'use strict';

/**
 * functions/member-identity.js — WHICH member a verified ID token speaks for, or none.
 * Requires only `nameToEmail`. No Firebase, no HTTP.
 *
 * ── WHY THIS EXISTS ─────────────────────────────────────────────────────────────────────────────
 *
 * `decoded.name` alone is not ours: Firebase fills an ID token's `name` from the account's DISPLAY
 * NAME whenever no custom claim overrides it, and any session may set its own display name — so a
 * stranger's session could call itself "G. Miller" and mint document links through the member door.
 *
 * THE BINDING — the same one `firestore.rules` applies (`isMember`): a `name` is believed only
 * when the session signed in with a PASSWORD and its email is the one that name derives to. Member
 * accounts are provisioned on exactly that email and Firebase allows one account per email, so only
 * the real member's account can pass. The rules and this file are two copies of one rule, which is
 * why both are tested against every roster name.
 *
 * It returns the NAME rather than a boolean so a caller cannot check the binding and then read the
 * unchecked field anyway: the only way to a member name from a token is through here.
 *
 * ── AND THE SERVER-ONLY CLAIM ───────────────────────────────────────────────────────────────────
 *
 * The binding left one door: a name with no account yet could be registered by anybody at its
 * derived email, and that account passed it. `member` is a custom claim setupRosterAuth stamps, equal
 * to the name, which nothing a client can do produces — so it is required here too, exactly as
 * `isMember()` requires it. KNOWN_LIMITATIONS.md → "The member claim".
 */

const { nameToEmail } = require('./roster-parse-helpers');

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
 * Whether an existing account at a roster email must be TAKEN BACK before its claims are stamped
 * only when it carries NO custom claim. Only the Admin SDK can set one — the Firebase console has no
 * field for it — so any claim means this server or an admin's own script touched it. Not `name`: that
 * would also reset an admin given `{ admin: true }` by hand — the recovery RECOVERY_RUNBOOK.md →
 * "Restoring a lost admin claim" describes — mid-click. setupRosterAuth (auth-endpoints.js) calls it.
 * @param {{ customClaims?: Record<string, any>|null }} user
 * @returns {boolean}
 */
function mustReclaim(user) {
    const c = user && user.customClaims;
    return !c || Object.keys(c).length === 0;
}

/**
 * The `updateUser` field that removes every sign-in method but the password from an account being
 * TAKEN BACK or re-enabled: resetting the password of an account somebody else held would leave any
 * other method they had linked working. Empty when there is nothing to remove.
 * @param {{ providerData?: Array<{ providerId: string }> }} user
 * @returns {{ providersToUnlink?: string[] }}
 */
function unlinkOtherProviders(user) {
    const others = ((user && user.providerData) || []).map((p) => p && p.providerId)
        .filter((id) => id && id !== 'password');
    return others.length ? { providersToUnlink: others } : {};
}

/**
 * The OTHER member an existing account's claims belong to, or `null` when they are this address's own.
 * setupRosterAuth stamps a roster name's claims onto whatever account holds that name's email, and
 * adopts an account already carrying a claim — so an account that came to hold a not-yet-provisioned
 * colleague's address (an email change, wherever the project allows one) would be handed that
 * colleague's identity and tier. The test is the ADDRESS: the member
 * named in the claims must derive to this account's own email. A member renamed with a spelling that
 * still derives it is the same person, and an account an admin gave `{ admin: true }` names nobody.
 * A claimed name that derives no address at all is treated as somebody else's — never assumed ours.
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
 * Whether a decoded ID token holds a TIER — `admin`, `manager` or `linksDesigner` — on an account at its roster
 * sign-in address. The server's copy of `isAdmin()`/`isManager()` in firestore.rules, which says why the
 * claim alone is not enough. Strictly `true`; a token whose `member` names nobody (the runbook's hand-set
 * admin) needs only a roster address. `name` is not consulted: without the claim it is the display name.
 * @param {Record<string, unknown>|null|undefined} claims  a verified, decoded ID token
 * @param {'admin'|'manager'|'linksDesigner'} role
 * @returns {boolean}
 */
function holdsRole(claims, role) {
    if (!claims || typeof claims !== 'object' || claims[role] !== true) return false;
    const email = typeof claims.email === 'string' ? claims.email.toLowerCase() : '';
    return /^[^@]+@myb-roster\.local$/.test(email)
        && claimedByAnotherMember({ email, customClaims: { member: claims.member } }) === null;
}

module.exports = { holdsRole, memberNameFromClaims, mustReclaim, claimedByAnotherMember, unlinkOtherProviders };
