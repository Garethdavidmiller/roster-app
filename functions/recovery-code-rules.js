'use strict';

/**
 * functions/recovery-code-rules.js — the RULES of a one-time code (AUTH_AND_SESSIONS.md → "One-time codes"): what a
 * code is, how a typed one is read, how it is kept, when it is still good, and what password it may set. Pure but for
 * the random bytes and the hash. The endpoints are recovery-codes.js. Tests: recovery-code-rules.test.mjs;
 * auth-endpoints.test.mjs drives the handlers.
 *
 * ── WHY SCRYPT AND A RANDOM SALT, NOT A KEYED DIGEST ──
 * The stored hash must be useless to somebody holding a copy of the database. A bare digest of a short code can be
 * searched; scrypt makes each guess slow, and ten characters are fifty bits. A key in Secret Manager would do as well,
 * but it is one more secret to set, rotate and lose, and a function that declares a missing one cannot be deployed.
 */

const { randomBytes, scrypt, timingSafeEqual } = require('crypto');
const { surnameCore } = require('./auth-identity');

/** Crockford's base32: digits and capitals without I, L, O and U, which are misheard or misread. Thirty-two of them,
 *  so a byte's low five bits pick one with no bias. */
const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE_LENGTH = 10;
/** It is a key a colleague has heard read out, so it does not outlive the next shift. */
const CODE_LIFE_MS = 24 * 60 * 60 * 1000;
/** Tries before a code stops. Fifty bits make the odds of a guess nothing; this is what a person mistyping needs. */
const CODE_TRIES = 5;
/** Tries at EVERY live code together, in one window. Past it nobody's code is tried — or used up — so a sweep of the
 *  staff list cannot stop everybody's. One fixed count, for all callers: the station is behind one address, and a
 *  caller can write what it likes in `x-forwarded-for`. */
const SHARED_TRIES = 20;
const SHARED_WINDOW_MS = 60 * 60 * 1000;
/** A chosen password's floor — `MIN_PASSWORD_LENGTH` in the browser's auth-identity.js, held equal by a test. */
const MIN_PASSWORD_LENGTH = 8;
/** Firebase's own ceiling: longer is refused, and the code would be spent finding out. */
const MAX_PASSWORD_LENGTH = 4096;

/** A new code, ungrouped. @returns {string} */
const newCode = () => [...randomBytes(CODE_LENGTH)].map((b) => CODE_ALPHABET[b & 31]).join('');

/** As it is read aloud: `J7KM-42PX-QT`. @param {string} code @returns {string} */
const groupCode = (code) => `${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8)}`;

/** A password nobody knows, for an account that must stop opening now. @returns {string} */
const unknownPassword = () => randomBytes(32).toString('base64url');

/**
 * What somebody typed, as the code it means — or null when it cannot be one, so a slip costs no try. Case, spaces and
 * dashes are ignored, and the letters the alphabet leaves out are read as the digits they look like.
 * @param {unknown} typed
 * @returns {string|null}
 */
function readCode(typed) {
    if (typeof typed !== 'string' || typed.length > 64) return null;
    const code = typed.toUpperCase().replace(/[\s\-\u2010-\u2015\u2212]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
    return code.length === CODE_LENGTH && [...code].every((c) => CODE_ALPHABET.includes(c)) ? code : null;
}

/** @param {string} code @param {Buffer} salt @returns {Promise<Buffer>} */
const digest = (code, salt) => new Promise((resolve, reject) => {
    scrypt(code, salt, 32, (err, key) => (err ? reject(err) : resolve(key)));
});

/** A code as it is kept: never the code. @param {string} code @returns {Promise<{ salt: string, hash: string }>} */
async function sealCode(code) {
    const salt = randomBytes(16);
    return { salt: salt.toString('hex'), hash: (await digest(code, salt)).toString('hex') };
}

/**
 * Is this the code that was sealed? Compared in constant time.
 * @param {string} code @param {{ salt: string, hash: string }} sealed
 * @returns {Promise<boolean>}
 */
async function codeMatches(code, { salt, hash }) {
    const kept = Buffer.from(hash, 'hex');
    const given = await digest(code, Buffer.from(salt, 'hex'));
    return kept.length === given.length && timingSafeEqual(kept, given);
}

/** A Firestore timestamp in ms, or NaN. @param {unknown} t @returns {number} */
const msOf = (t) => {
    const read = /** @type {{ toMillis?: () => number }|null|undefined} */ (t)?.toMillis;
    return typeof read === 'function' ? read.call(t) : NaN;
};

/**
 * The code on record, if it may still be tried — else null: none given, used, stopped by wrong tries, or past its
 * time. Anything it cannot read is null too: a code whose end is unknown has ended.
 * @param {Record<string, unknown>|undefined} record  `recoveryCodes/{member}`
 * @param {number} nowMs
 * @returns {{ salt: string, hash: string, tries: number }|null}
 */
function liveCode(record, nowMs) {
    const { salt, hash, attempts, usedAt, expiresAt } = record ?? {};
    if (typeof salt !== 'string' || typeof hash !== 'string' || !salt || !hash || usedAt) return null;
    if (typeof attempts !== 'number' || !(attempts < CODE_TRIES)) return null;
    return msOf(expiresAt) > nowMs ? { salt, hash, tries: attempts } : null;
}

/**
 * The tries everybody has made in the current window. A window that has ended, or cannot be read, starts again: each
 * code's own count still holds.
 * @param {Record<string, unknown>|undefined} record
 * @param {number} nowMs
 * @returns {{ tries: number, startedAt: number }}
 */
function sharedTries(record, nowMs) {
    const { tries, windowStartedAt } = record ?? {};
    const startedAt = msOf(windowStartedAt);
    const open = typeof tries === 'number' && Math.abs(nowMs - startedAt) < SHARED_WINDOW_MS;
    return open ? { tries, startedAt } : { tries: 0, startedAt: nowMs };
}

/**
 * Why this password may not be chosen, or null: the browser's `validateNewPassword`, asked again here because this
 * endpoint can be called without the browser. Without it a code could put an account on its surname and mark it as the
 * member's own.
 * @param {string} member @param {string} password  trimmed, as sign-in trims it
 * @returns {string|null}
 */
function newPasswordProblem(member, password) {
    if (password.length < MIN_PASSWORD_LENGTH) return `The new password must be at least ${MIN_PASSWORD_LENGTH} characters`;
    if (password.length > MAX_PASSWORD_LENGTH) return 'The new password is too long';
    const surname = surnameCore(member);
    return surname && password.toLowerCase().replace(/[^a-z]/g, '') === surname ? 'The new password cannot be the surname' : null;
}

module.exports = { CODE_ALPHABET, CODE_LENGTH, CODE_LIFE_MS, CODE_TRIES, SHARED_TRIES, SHARED_WINDOW_MS, MIN_PASSWORD_LENGTH,
    newCode, groupCode, unknownPassword, readCode, sealCode, codeMatches, liveCode, sharedTries, newPasswordProblem };
