'use strict';

/**
 * functions/account-lifecycle.js — the pure rules Set up accounts and the admin reset apply at the edges
 * of an account's life. No Firebase, no HTTP; auth-endpoints.js is the orchestration.
 * Tests: account-lifecycle.test.mjs, and through the real handlers in auth-endpoints.test.mjs.
 *
 * ── A PASSWORD WRITE THAT THROWS IS EITHER REFUSED OR UNKNOWN (audit E1) ──
 * resetMemberPassword stamps `resetAt` FIRST (AUTH_AND_SESSIONS 23), then writes the password. If that throws:
 *   · Auth REFUSED it, so nothing changed. The stamp is put back: left behind, it shows the member as on their
 *     surname default while their own password still works.
 *   · Nobody knows (network failure, timeout, an unrecognised error). The stamp is KEPT, the safe direction:
 *     a stale one only asks for a new password; a missing one lets an old device sign back in with the surname.
 * So the refusals are a short ALLOWLIST. `updateUser` WRITES and then READS the account back, so
 * `auth/internal-error`, `auth/quota-exceeded` and the like can arrive AFTER the password changed. Only a code
 * that cannot arise once the write has landed proves nothing changed.
 *
 * ── A TIER TAKEN AWAY STOPS AT ONCE (audit D3) ──
 * A token already issued carries the old claims until it renews, up to an hour. So taking a tier away revokes
 * the refresh tokens: `requireAdmin` verifies with `checkRevoked`, so the Functions refuse the old tier at once
 * (the Firestore rules read the token itself and catch up when it renews). Never for the same tier or a higher
 * one: a revocation signs the member out of every device.
 *
 * ── A LEAVER ALREADY DISABLED CAN STILL BE SENT EVERY BROADCAST (audit D2) ──
 * The sweep disables an account and deletes its push records, but a phone holding a valid ID token can save its
 * record again for up to an hour: the push-record rule cannot see `disabled`, `fanOutPush` consults no owner, and
 * the sweep skips a disabled account. So every run with the leavers box ticked also releases the records of the
 * leavers already disabled — the PREVIEW too, because Operations offers a Confirm only while an enabled leaver is
 * found. Judged by the sweep's own filter (`computeOrphanLabels`), which leaves out every current member and any
 * account this app never stamped.
 *
 * ── A CONFIRM DISABLES WHAT THE ADMIN READ, NOT WHAT THE SERVER FINDS LATER (D1) ──
 * An account can become a leaver between the preview and the confirm. So the client sends back the previewed
 * uids and the sweep disables only the OVERLAP with what it finds afresh (`sweepAgainstPreview`); a previewed
 * account no longer a leaver, and a leaver nobody previewed, are left alone and reported. A confirm WITHOUT the
 * list comes from an older cached Operations page: it disables every leaver found, all that page can ask for.
 */
const { computeOrphanLabels } = require('./account-rules');

/** Auth codes that PROVE a password write changed nothing — the header says why so few. */
const PASSWORD_WRITE_REFUSALS = new Set([
    'auth/invalid-password',   // the new password refused — the SDK's length check, or the service's
    'auth/user-not-found',     // no such account: none to sign in to, whatever the stamp says
    // The SDK's checks of what it was handed, before any request leaves:
    'auth/argument-error', 'auth/invalid-uid', 'auth/invalid-display-name', 'auth/invalid-disabled-field',
    'auth/invalid-provider-id',
]);

/**
 * Does this error from a password write PROVE nothing changed? Anything off the allowlist is UNKNOWN.
 * @param {any} err
 * @returns {boolean}
 */
function passwordWriteRefused(err) {
    return !!err && typeof err.code === 'string' && PASSWORD_WRITE_REFUSALS.has(err.code);
}

/**
 * What the admin is told when a reset's password write threw. "Nothing was changed" only when the write was
 * refused AND its stamp went back. A refusal is a 4xx, so Operations shows its reason; an unknown outcome is a
 * 500 saying resetting again is safe — the stamp is still there, and a second reset only repeats the first.
 * @param {string} member
 * @param {any} err  what the password write threw
 * @param {{ restored: boolean }} outcome  whether the stamp was put back (only ever tried on a refusal)
 * @returns {{ status: number, error: string }}
 */
function unwrittenResetAnswer(member, err, { restored }) {
    if (!passwordWriteRefused(err)) {
        return { status: 500, error: `It isn’t known whether ${member}’s password changed: Firebase did not confirm it. Resetting again is safe.` };
    }
    const missing = err.code === 'auth/user-not-found';
    const why = missing ? `No Firebase account for "${member}" — run Set up accounts first.`
        : `Firebase refused the new password for ${member} (${err.code}).`;
    return {
        status: missing ? 404 : 409,
        error: restored ? `${why} Nothing was changed.`
            : `${why} Their password did not change, but the reset could not be taken off their record, so the app may ask them to sign in again and choose a new password.`,
    };
}

/** The claims a tier adds above `name`/`member` — what a re-stamp can take away (D3). */
const ELEVATED_CLAIMS = Object.freeze(['admin', 'manager', 'linksDesigner']);

/**
 * Which elevated claims an account HELD (strictly `true`, as the rules read it) and will not hold after a
 * re-stamp. manager → admin is no loss: admin outranks manager, and claimsForTier never stamps both.
 * @param {Record<string, any>|null|undefined} before  the account's customClaims, read before the stamp
 * @param {Record<string, any>} after                  the claims being stamped (claimsForTier)
 * @returns {string[]}  in ELEVATED_CLAIMS order; empty when nothing is taken away
 */
function elevatedClaimsLost(before, after) {
    if (!before || typeof before !== 'object') return [];
    const has = (/** @type {any} */ c, /** @type {string} */ k) => !!c && c[k] === true;
    return ELEVATED_CLAIMS.filter((k) => has(before, k) && !has(after, k) && !(k === 'manager' && has(after, 'admin')));
}

/**
 * The uids of leaver accounts ALREADY disabled (D2). Asks `computeOrphanLabels` as if they were still enabled,
 * never a restated filter, so this and the sweep cannot disagree about who is a leaver.
 * @param {Array<{ uid?: string, email?: string, disabled?: boolean, customClaims?: any }>|undefined} users
 * @param {Set<string>} activeEmails  the current roster's account emails, as the sweep holds them
 * @returns {string[]}
 */
function disabledLeaverUids(users, activeEmails) {
    const disabled = (Array.isArray(users) ? users : []).filter((u) => u && u.disabled === true);
    return computeOrphanLabels(disabled.map((u) => ({ ...u, disabled: false })), activeEmails)
        .map((o) => o.uid).filter(/** @returns {uid is string} */ (uid) => typeof uid === 'string' && uid !== '');
}

/**
 * Which of the leavers found NOW a confirmed sweep may disable, given the uids previewed (D1). `confirmUids`
 * null is an older client: every leaver found. Delete that branch once no such client can be left.
 * @template {string|undefined} Uid  `string` for real accounts (computeOrphanLabels keeps it)
 * @param {Array<{ uid: Uid, label: string }>} orphans  computeOrphanLabels, at the confirm
 * @param {string[]|null} confirmUids  the previewed uids (parseSetupActionFlags), or null
 * @returns {{ toDisable: Array<{ uid: Uid, label: string }>, skipped: string[], notPreviewed: string[] }}
 *          `skipped` — previewed uids no longer leavers; `notPreviewed` — labels of leavers left alone
 */
function sweepAgainstPreview(orphans, confirmUids) {
    const found = Array.isArray(orphans) ? orphans : [];
    if (confirmUids === null) return { toDisable: found, skipped: [], notPreviewed: [] };
    const asked = new Set(confirmUids);
    /** @type {Set<string|undefined>} */
    const fresh = new Set(found.map((o) => o.uid));
    return {
        toDisable: found.filter((o) => typeof o.uid === 'string' && asked.has(o.uid)),
        skipped: [...asked].filter((uid) => !fresh.has(uid)),
        notPreviewed: found.filter((o) => !(typeof o.uid === 'string' && asked.has(o.uid))).map((o) => o.label),
    };
}

module.exports = { passwordWriteRefused, unwrittenResetAnswer, elevatedClaimsLost, ELEVATED_CLAIMS, disabledLeaverUids,
    sweepAgainstPreview };
