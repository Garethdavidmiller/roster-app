// @ts-check
/**
 * auth-identity.js — pure helpers deriving a member's Firebase Auth identity (the synthetic account email and the
 * normalised surname password) from their display name. No imports, so unit-testable; firebase-client.js re-exports
 * `normaliseSurname` and `nameToEmail`.
 *
 * The derivation has a DELIBERATE duplicate in `functions/auth-identity.js` (`surnameCore`): CommonJS cannot
 * import a browser module. ONE copy per side — here, `lettersOnly`. `surname-parity.test.mjs` keeps them in sync (its
 * source checks read THIS file).
 *
 * ⚠️ WARNING: changing this derivation locks out every staff member — it moves the email every account is looked up
 * by, and the surname default. Never change it without the other two copies (AUTH_AND_SESSIONS.md 12) and a reset of
 * every affected account.
 */

/**
 * Lower-case, then keep only a–z: the ONE normaliser behind every surname comparison on this side, so the
 * typed-surname gate (`credentialCandidatesFor`) and the refusal to choose it back (`validateNewPassword`) cannot
 * disagree.
 * @param {string} s
 * @returns {string}
 */
function lettersOnly(s) {
    return s.toLowerCase().replace(/[^a-z]/g, '');
}

/**
 * A display name's surname for Firebase Auth: everything after the first space, letters only. The ≥6-char password
 * padding is NOT applied here but by the password builders (`surnamePassword`; `nameToPassword` in functions/).
 *   "A. Example"        → "example"
 *   "Q. Double-Example" → "doubleexample"
 * @param {string} fullName
 * @returns {string}
 */
export function normaliseSurname(fullName) {
    return lettersOnly(fullName.split(' ').slice(1).join(''));
}

/**
 * A stable synthetic Firebase Auth email from a display name (never used for delivery):
 *   "A. Example"        → "a.example@myb-roster.local"
 *   "Q. Double-Example" → "q.doubleexample@myb-roster.local"
 * Distinct user-not-found / invalid-credential codes could reveal that an account exists unless email-enumeration
 * protection folds them; the sign-in copy is written for that (AUTH_AND_SESSIONS.md → "Sign-in error copy").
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
 * The padded surname password — the account's INITIAL / admin-reset credential, and the SINGLE client source for the
 * padding. Firebase Auth requires ≥6 chars, so a short surname is repeated; an empty one becomes a run of 'x', which
 * matches no real account (the client never throws here, unlike `nameToPassword` in functions/).
 *   "A. Example" → "example"   ·   "A. Exam" → "examex"   ·   "Example" (no surname) → "xxxxxx"
 * @param {string} fullName
 * @returns {string}
 */
export function surnamePassword(fullName) {
    const s = normaliseSurname(fullName);
    return s.length >= 6 ? s : s.padEnd(6, s || 'x');
}

/**
 * The ordered password candidates for what a member typed at sign-in or the Settings reauth (AUTH_AND_SESSIONS.md →
 * "The gated dual-attempt"). At most two, deduped; empty → none:
 *   · the RAW typed value, trimmed; and
 *   · the derived surname — ONLY when the typed value NORMALISES to it. This GATE is load-bearing: ungated, ANYTHING
 *     typed would sign into an un-migrated account. It covers only caps ("Example") and the <6-char padding ("exam" →
 *     "examex").
 * WHEN THE GATE OPENS, THE SURNAME GOES FIRST: the raw value cannot then be the password (`validateNewPassword`
 * refuses a chosen one that spells the surname), so raw-first would log a wrong password on every such sign-in. Raw
 * stays second, for an account whose password was set another way.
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
 * Whether a member has MIGRATED to their own chosen password (AUTH_AND_SESSIONS.md → "Password migration status"):
 * they have set one, and it is at least as new as the last admin reset, which returns the account to the surname
 * default. Timestamps are read by duck-typing `.toMillis()` (Firebase-free); a missing field is 0. Single source for
 * Operations' Account status and the Settings chip/nudge.
 * @param {{ passwordSetAt?: any, resetAt?: any }|null|undefined} status  the passwordStatus doc
 * @returns {boolean}
 */
export function isPasswordMigrated(status) {
    const setAt   = status?.passwordSetAt?.toMillis?.() ?? 0;
    const resetAt = status?.resetAt?.toMillis?.() ?? 0;
    return setAt > 0 && setAt >= resetAt;
}

/**
 * What the "a sign-in just happened" marker says of one the SURNAME opened (login-core.js writes it, password-force.js
 * reads it): ask for a password of their own, whatever `passwordStatus` says.
 */
export const PW_FORCE_ASK = 'ask';

/** The minimum length of a chosen password (AUTH_AND_SESSIONS.md → "Chosen passwords" — Firebase's own floor is 6). */
export const MIN_PASSWORD_LENGTH = 8;

/**
 * Validate a CHOSEN password: a staff-facing error sentence, or `null`. The SINGLE source for AUTH_AND_SESSIONS.md →
 * "Chosen passwords", shared by the Settings card and the forced overlay (`password-force.js`), so neither accepts
 * what the other refuses. Order: length, an empty Confirm, mismatch, the surname block.
 * @param {string} fullName  for the surname check
 * @param {string} next      the new password
 * @param {string} confirm   the confirmation field
 * @returns {string|null} the error to show, or null when the password is acceptable
 */
export function validateNewPassword(fullName, next, confirm) {
    const n = (typeof next === 'string' ? next : '').trim();
    const c = (typeof confirm === 'string' ? confirm : '').trim();
    if (n.length < MIN_PASSWORD_LENGTH) return `Your new password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
    // An EMPTY Confirm box is not a mismatch: say what is missing, not "don’t match".
    if (!c) return 'Type your new password again in “Confirm new password”.';
    if (n !== c) return 'The two new passwords don’t match.';
    // Refuse the surname, or "migrated ✓" is a lie. The `surname &&` guard matters: a single-word display name gives
    // '', and without it ANY all-digits/symbols password (letters also '') would be refused as "your surname".
    const surname = normaliseSurname(fullName || '');
    // LETTERS only, so "Example2026!" is refused too — and the sentence says so.
    if (surname && lettersOnly(n) === surname) return 'Your new password can’t be your surname, even with numbers or symbols added.';
    return null;
}

/**
 * Which field a `validateNewPassword` refusal is ABOUT, for the caret. Never derived from "the two boxes differ": a
 * short new password with an empty Confirm differs too, and there the message is about the new one.
 * @param {string} next  trimmed
 * @param {string} confirm  trimmed
 * @returns {'new'|'confirm'}
 */
export function newPasswordProblemField(next, confirm) {
    return next.length >= MIN_PASSWORD_LENGTH && next !== confirm ? 'confirm' : 'new';
}

/**
 * Nobody knows whether the new password took: the change passed its deadline, or the connection dropped after it was
 * sent. Safe under both outcomes: trying it costs one attempt.
 */
export const PASSWORD_UNCONFIRMED = 'We couldn’t confirm whether your password was updated. Remember the new password you just entered: try it first the next time you sign in, and your old one if it doesn’t work.';

/**
 * What to say when CHANGING a password fails, and which field to return to — ONE ladder for Settings → Password and
 * the forced change. Each surface keeps only `auth/requires-recent-login`, whose remedy differs. Ordered by CAUSE,
 * then STAGE: a failure after re-authentication succeeded is never "current password incorrect" (that sends members
 * to an admin reset over a network blip), and a connection lost after it is never "not updated" — the change was sent
 * and may have landed.
 * @param {string} code  the Firebase error code, '' for none
 * @param {boolean} reauthed  whether re-authentication had already succeeded (or was not needed)
 * @returns {{ message: string, focus: 'current'|'new'|null, escape?: true }}  `escape`: no retyping gets past it (a
 *   rate limit, or no connection), so the forced change offers its way out
 */
export function passwordChangeFailure(code, reauthed) {
    // Another account is signed in on this browser (own-password.js refuses before sending).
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
 * Firebase Auth codes meaning the credentials are DEFINITIVELY wrong, not a transient failure. Only on one of these
 * may a candidate ladder try the NEXT password: any other failure must stop at once (duplicate traffic, worse
 * rate-limiting, a misleading final error). `invalid-credential` is the modern enumeration-safe code; the others
 * cover older SDK phrasings. Shared, through `isCredentialRejection`, by the sign-in ladder (session.js) and the
 * Settings reauth (AUTH_AND_SESSIONS.md → "The gated dual-attempt").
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
 * WAS THIS DEVICE'S SESSION CREATED BEFORE THE MEMBER'S LAST ADMIN RESET? A reset restores the surname default, and a
 * device holding the 60-day session could sign straight back in with that surname — a lost phone would come back. So
 * a silent re-sign-in is refused when `resetAt` is newer than the session; a password typed after the reset is newer
 * and passes.
 * AN UNKNOWN RESET TIME (`null`) returns true ("refuse and wipe") — safe only because session.js returns on `null`
 * (and `'throttled'`) before asking this. A new caller must do the same.
 * @param {number|null} sessionCreatedMs  when this device's session began (`sessionStartMs`, silent-sign-in.js)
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
 * The member's `resetAt` from a Firestore REST document (`{ fields: { resetAt: { timestampValue: "…" } } }`): the
 * silent re-sign-in asks BEFORE it signs in (`probeResetAtMs`, firebase-client.js says why).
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
 * An Identity Toolkit REST error answer, as the two predicates below read it.
 * @typedef {{ error?: { message?: unknown } }|null|undefined} RestErrorBody
 */

/**
 * Did the REST sign-in refuse because Google is THROTTLING this account? Neither a rejection nor a failure to answer:
 * retrying would extend the lock-out, so the caller holds the silent sign-in under the throttle's own code.
 * @param {number} status
 * @param {unknown} body
 * @returns {boolean}
 */
export function isRestThrottled(status, body) {
    return status === 400 && /^TOO_MANY_ATTEMPTS/.test(String(/** @type {RestErrorBody} */ (body)?.error?.message || ''));
}

/**
 * Did the REST sign-in REJECT the credential (not fail to answer)? Never retried: the silent sign-in STOPS without
 * the SDK attempt, sets the no-default flag and records `auth/invalid-credential` (session.js). A disabled or missing
 * account counts as a refused password on purpose: neither can take the surname until an admin acts, every such
 * action stamps a `resetAt` the old session predates (AUTH_AND_SESSIONS 23), and without the flag every load would
 * send a doomed request from the station's one address.
 * @param {number} status
 * @param {unknown} body
 * @returns {boolean}
 */
export function isRestCredentialRejection(status, body) {
    if (status !== 400) return false;
    const m = String(/** @type {RestErrorBody} */ (body)?.error?.message || '');
    return /^(INVALID_LOGIN_CREDENTIALS|INVALID_PASSWORD|EMAIL_NOT_FOUND|USER_DISABLED)/.test(m);
}
