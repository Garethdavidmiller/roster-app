// @ts-check
/**
 * auth-identity.js — pure helpers deriving a member's Firebase Auth identity (the synthetic account email +
 * the normalised surname password core) from their display name. No imports, so unit-testable
 * (firebase-client.js loads the CDN SDK); firebase-client.js re-exports `normaliseSurname` and `nameToEmail`.
 *
 * A DELIBERATE duplicate of the core derivation is `functions/roster-parse-helpers.js` (`surnameCore`) —
 * CommonJS cannot import a browser module. ONE copy per side; here every surname comparison goes through
 * `lettersOnly`. `surname-parity.test.mjs` keeps them in sync (its source checks read THIS file).
 *
 * ⚠️ WARNING: changing this derivation locks out every staff member — it moves the email every account is
 * looked up by, and the surname default. Never change it without the other two copies (AUTH_AND_SESSIONS.md
 * 12) and a reset of every affected account.
 */

/**
 * Lower-case, then keep the letters a–z and nothing else: the ONE normaliser behind every surname
 * comparison on this side — the surname itself (`normaliseSurname`), the gate on the typed-surname
 * fallback (`credentialCandidatesFor`) and the refusal to choose it back (`validateNewPassword`).
 * Three copies of one expression is how a gate and the thing it gates come to disagree.
 * @param {string} s
 * @returns {string}
 */
function lettersOnly(s) {
    return s.toLowerCase().replace(/[^a-z]/g, '');
}

/**
 * Normalise a display name's surname for Firebase Auth: everything after the first space,
 * lowercased, non-alpha stripped. The ≥6-char password padding is applied SEPARATELY by the
 * password builders (`surnamePassword` below; `nameToPassword` in functions/), NOT here.
 *   "G. Miller"            → "miller"
 *   "C. Francisco-Charles" → "franciscocharles"
 * @param {string} fullName
 * @returns {string}
 */
export function normaliseSurname(fullName) {
    return lettersOnly(fullName.split(' ').slice(1).join(''));
}

/**
 * A stable synthetic Firebase Auth email from a display name (never used for delivery):
 *   "G. Miller"            → "g.miller@myb-roster.local"
 *   "C. Francisco-Charles" → "c.franciscocharles@myb-roster.local"
 *   "L. Atrakimaviciene"   → "l.atrakimaviciene@myb-roster.local"
 * Distinct user-not-found / invalid-credential codes could reveal an account's existence unless
 * email-enumeration protection folds them — the case the sign-in copy is written for (AUTH_AND_SESSIONS.md →
 * "Sign-in error copy").
 * @param {string} fullName - Display name exactly as stored in teamMembers
 * @returns {string} Firebase Auth email address
 */
export function nameToEmail(fullName) {
    const parts   = fullName.split(' ');
    const initial = parts[0].replace(/[^a-zA-Z]/g, '').toLowerCase();
    const surname = normaliseSurname(fullName);
    return `${initial}.${surname}@myb-roster.local`;
}

/**
 * The padded surname password — the account's INITIAL / admin-reset credential. Firebase Auth requires ≥6
 * chars, so a short surname is repeated to reach the minimum; an empty surname falls back to a run of 'x' (an
 * unusable password that matches no real account — the client never throws here, unlike the functions-side
 * `nameToPassword`). The SINGLE client source for the padding: the sign-in candidates and the Settings reauth
 * use it via `credentialCandidatesFor`.
 *   "G. Miller" → "miller"   ·   "A. Tuck" → "tucktu"   ·   "Madonna" (no surname) → "xxxxxx"
 * @param {string} fullName
 * @returns {string}
 */
export function surnamePassword(fullName) {
    const s = normaliseSurname(fullName);
    return s.length >= 6 ? s : s.padEnd(6, s || 'x');
}

/**
 * The ordered password candidates for what a member typed at sign-in (or the Settings reauth) —
 * AUTH_AND_SESSIONS.md → "The gated dual-attempt". At most two:
 *   · the RAW typed value (trimmed, otherwise untouched); and
 *   · the derived surname — ONLY when the typed value NORMALISES to the surname. This GATE is load-bearing:
 *   ungated, ANYTHING typed would sign into an un-migrated account. Gated, it covers only caps ("Miller") and
 *   the <6-char padding ("bibi" → "bibibi").
 * Deduped when identical; empty → none.
 * WHEN THE GATE OPENS, THE SURNAME GOES FIRST: the raw value then cannot be the password (not the default,
 * and `validateNewPassword` refuses a chosen one that spells the surname), so raw-first sent a doomed request
 * and logged a wrong password on every such sign-in. Raw stays second, for an account whose password was set
 * another way.
 * @param {string} fullName
 * @param {string} typed
 * @returns {string[]}
 */
export function credentialCandidatesFor(fullName, typed) {
    const raw = (typeof typed === 'string' ? typed : '').trim();
    if (!raw) return [];
    const normTyped = lettersOnly(raw);
    if (normTyped && normTyped === normaliseSurname(fullName)) {
        const sp = surnamePassword(fullName);
        if (sp !== raw) return [sp, raw];
    }
    return [raw];
}

/**
 * Whether a member has MIGRATED to their own chosen password (AUTH_AND_SESSIONS.md → "Password migration
 * status").
 *
 * Migrated ⇔ they have set a password (`passwordSetAt` present) AND it is at least as new as the most recent
 * admin reset (`resetAt`) — a later reset returns the account to the surname default and re-flags it. Reads
 * Timestamp-like fields by duck-typing `.toMillis()` (Firebase-free, unit-testable); a missing field is 0.
 * Single source for the Operations Account-status table and the Settings chip/nudge
 * (settings-password-card.js).
 * @param {{ passwordSetAt?: any, resetAt?: any }|null|undefined} status  the passwordStatus doc
 * @returns {boolean}
 */
export function isPasswordMigrated(status) {
    const setAt   = status?.passwordSetAt?.toMillis?.() ?? 0;
    const resetAt = status?.resetAt?.toMillis?.() ?? 0;
    return setAt > 0 && setAt >= resetAt;
}

/** The minimum length of a chosen password (AUTH_AND_SESSIONS.md → "Chosen passwords" — Firebase's own floor is 6). */
export const MIN_PASSWORD_LENGTH = 8;

/**
 * Validate a CHOSEN password: a staff-facing error sentence, or `null`. The SINGLE source for
 * AUTH_AND_SESSIONS.md → "Chosen passwords", shared by the Settings card and the forced overlay
 * (`password-force.js`) — two copies could let one surface accept what the other refuses, or set the surname
 * back while flagged "migrated ✓". Order: length, an empty Confirm, mismatch, the surname block.
 * @param {string} fullName  the member's display name, for the surname check
 * @param {string} next      the new password (trimmed by the caller or here)
 * @param {string} confirm   the confirmation field
 * @returns {string|null} the error to show, or null when the password is acceptable
 */
export function validateNewPassword(fullName, next, confirm) {
    const n = (typeof next === 'string' ? next : '').trim();
    const c = (typeof confirm === 'string' ? confirm : '').trim();
    if (n.length < MIN_PASSWORD_LENGTH) return `Your new password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
    // An EMPTY Confirm box is not a mismatch: "don’t match" sent a member who had
    // not yet typed it twice looking for a difference between two passwords. Say what is missing.
    // `newPasswordProblemField` already sends the caret to Confirm for both.
    if (!c) return 'Type your new password again in the second box to confirm it.';
    if (n !== c) return 'The two new passwords don’t match.';
    // Block choosing the surname back — otherwise "migrated ✓" is a lie for that member. The
    // `surname &&` guard matters: normaliseSurname('') === '' for a single-word display name, and
    // without it ANY all-digits/symbols password (whose alpha part is also '') would be rejected as
    // "your surname".
    const surname = normaliseSurname(fullName || '');
    // The comparison is on the LETTERS only, so "Miller2026!" is refused as well — and the sentence
    // says so, or a member who added digits is told something that looks untrue.
    if (surname && lettersOnly(n) === surname) return 'Your new password can’t be your surname, even with numbers or symbols added.';
    return null;
}

/**
 * Which field a `validateNewPassword` refusal is ABOUT, so both surfaces send the caret there. Derived
 * exactly, never from "the two boxes differ": a short new password with an empty Confirm differs too, and the
 * caret went to Confirm while the message spoke of the new one.
 * @param {string} next  the new password, trimmed  @param {string} confirm  the confirmation, trimmed
 * @returns {'new'|'confirm'}
 */
export function newPasswordProblemField(next, confirm) {
    return next.length >= MIN_PASSWORD_LENGTH && next !== confirm ? 'confirm' : 'new';
}

/** Nobody knows whether the new password took: true of a change past its deadline, and of one whose connection dropped
 *  after it was sent. Safe under both outcomes — landed, it is their password; not, trying it costs one attempt. */
export const PASSWORD_UNCONFIRMED = 'We couldn’t confirm whether your password was updated. Remember the new password you just entered: try it first the next time you sign in, and your old one if it doesn’t work.';

/**
 * What to say when CHANGING a password fails, and which field to return to — ONE ladder for Settings →
 * Password and the forced change (two copies had drifted apart). Each surface keeps only what is its own:
 * `auth/requires-recent-login`, whose remedy differs by surface. Ordered by CAUSE, then by STAGE: a failure
 * after re-authentication succeeded is never "current password incorrect", which sent members to an admin
 * reset over a network blip — and a connection lost after it is never "not updated": the change had been sent, and may
 * have landed (whole-app review, 23 Dec 2026).
 * @param {string} code  the Firebase error code, '' for none
 * @param {boolean} reauthed  whether re-authentication had already succeeded (or was not needed)
 * @returns {{ message: string, focus: 'current'|'new'|null, escape?: true }}  `escape`: no retyping gets
 *   past it — a rate limit, or no connection (a hang reads as one) — so the forced change offers its way out
 */
export function passwordChangeFailure(code, reauthed) {
    // Another account is signed in on this browser (own-password.js refuses before sending): no retyping fixes that.
    if (code === 'myb/account-mismatch') return { message: 'This browser is signed in to another account — sign out, sign in as yourself, then try again.', focus: null, escape: true };
    if (code === 'auth/too-many-requests') return { message: 'Too many attempts — wait a few minutes and try again.', focus: null, escape: true };
    if (code === 'auth/network-request-failed' || code === 'myb/timeout') return { message: reauthed ? PASSWORD_UNCONFIRMED : 'Couldn’t connect — check your connection and try again.', focus: null, escape: true };
    if (code === 'auth/weak-password') return { message: 'That password is too weak — choose a longer one.', focus: 'new' };
    if (code === 'auth/missing-password') return { message: 'Enter your current password.', focus: 'current' };
    if (!reauthed && isCredentialRejection(code)) return { message: 'Current password incorrect — try again, or ask the admin to reset it.', focus: 'current' };
    if (!reauthed) return { message: 'Couldn’t verify your current password — try again shortly.', focus: null };
    return { message: 'Your password wasn’t updated — try again shortly.', focus: null };
}

/**
 * Firebase Auth error codes that mean the supplied credentials are DEFINITIVELY wrong — as opposed to a
 * transient failure (network / rate-limit / provider outage / requires-recent-login). Only on one of these
 * should a candidate ladder try the NEXT password: a non-credential failure must stop immediately (duplicate
 * traffic, worse rate-limiting, a misleading final error). `invalid-credential` is the modern
 * email-enumeration-safe code; the others cover older SDK phrasings.
 *
 * Shared by the sign-in candidate ladder (session.js) AND the Settings reauth (`reauthenticateWithPassword`)
 * so the two can't drift (AUTH_AND_SESSIONS.md → "The gated dual-attempt"). Module-private: both ask through
 * `isCredentialRejection`.
 * @type {Set<string>}
 */
const CREDENTIAL_REJECTION_CODES = new Set([
    'auth/wrong-password', 'auth/invalid-credential', 'auth/invalid-login-credentials', 'auth/user-not-found',
]);

/** @param {string|undefined} code @returns {boolean} true iff `code` is a definitive credential rejection */
export function isCredentialRejection(code) {
    return !!code && CREDENTIAL_REJECTION_CODES.has(code);
}

/**
 * WAS THIS DEVICE'S SESSION CREATED BEFORE THE MEMBER'S LAST ADMIN RESET? A reset sets the surname default
 * and revokes tokens, and a device holding the 60-day session signed straight back in with that surname — a
 * lost phone came back. So a silent re-sign-in is refused when the server's `resetAt` is newer than the
 * session; a password typed after the reset is newer and passes.
 * AN UNKNOWN RESET TIME (`null`) returns true ("refuse and wipe") — safe only because session.js returns on
 * `null` (and `'throttled'`) before asking this. A new caller must do the same.
 * @param {number|null} sessionCreatedMs  when this device's local session began (the server's sign-in
 *   time where known — `sessionStartMs`, silent-sign-in.js)
 * @param {number|null} resetAtMs         server `resetAt` in ms; 0 = never reset; null = unknown
 * @returns {boolean} true = refuse the silent sign-in
 */
export function sessionPredatesReset(sessionCreatedMs, resetAtMs) {
    if (resetAtMs === 0) return false;
    if (resetAtMs == null || !Number.isFinite(resetAtMs)) return true;
    if (sessionCreatedMs == null || !Number.isFinite(sessionCreatedMs)) return true;
    return sessionCreatedMs < resetAtMs;
}

/**
 * Read the member's `resetAt` out of a Firestore REST document: the silent re-sign-in asks BEFORE it signs in
 * (`probeResetAtMs`, firebase-client.js says why), so it reads `passwordStatus/{name}` through the REST API,
 * whose answer is `{ fields: { resetAt: { timestampValue: "…" } } }`.
 * @param {number} status  the HTTP status of the read
 * @param {unknown} body   its parsed JSON, or null
 * @returns {number|null}  ms since epoch; 0 = never reset (no document, or no `resetAt`); null = unknown
 */
export function resetAtFromRestDoc(status, body) {
    if (status === 404) return 0;
    if (status !== 200 || !body || typeof body !== 'object') return null;
    const v = /** @type {{ fields?: { resetAt?: { timestampValue?: unknown } } }} */ (body).fields?.resetAt?.timestampValue;
    if (v === undefined) return 0;
    const ms = Date.parse(String(v));
    return Number.isFinite(ms) ? ms : null;
}

/**
 * An Identity Toolkit REST answer as the two predicates below read it: parsed JSON, so anything, and
 * an error answer carries `{ error: { message } }`.
 * @typedef {{ error?: { message?: unknown } }|null|undefined} RestErrorBody
 */

/**
 * Did the Identity Toolkit REST sign-in refuse because Google is THROTTLING this account?
 * Different from both a rejection and a failure to answer: retrying would only extend the lock-out it
 * is reporting, so the caller holds the silent sign-in under the throttle's own code.
 * @param {number} status
 * @param {unknown} body
 * @returns {boolean}
 */
export function isRestThrottled(status, body) {
    return status === 400 && /^TOO_MANY_ATTEMPTS/.test(String(/** @type {RestErrorBody} */ (body)?.error?.message || ''));
}

/**
 * Did the Identity Toolkit REST sign-in REJECT the credential (not fail to answer)? A rejection is not
 * retried: the silent sign-in STOPS without the SDK attempt, sets the no-default flag and records
 * `auth/invalid-credential` (session.js). FOUR messages count, indistinguishably: INVALID_LOGIN_CREDENTIALS,
 * INVALID_PASSWORD, EMAIL_NOT_FOUND and USER_DISABLED. Treating a disabled or missing account as a refused
 * password is on purpose: neither can take the surname until an admin acts, and every such admin action
 * stamps a `resetAt` the old session predates (AUTH_AND_SESSIONS 23) — while not setting the flag would send
 * a doomed request every load from the station's one address.
 * @param {number} status
 * @param {unknown} body
 * @returns {boolean}
 */
export function isRestCredentialRejection(status, body) {
    if (status !== 400) return false;
    const m = String(/** @type {RestErrorBody} */ (body)?.error?.message || '');
    return /^(INVALID_LOGIN_CREDENTIALS|INVALID_PASSWORD|EMAIL_NOT_FOUND|USER_DISABLED)/.test(m);
}
