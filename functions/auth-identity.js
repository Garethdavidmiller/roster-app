'use strict';

/**
 * functions/auth-identity.js — the account a member's NAME has: its email and its default password. The server's twin of
 * the browser's auth-identity.js, which CommonJS cannot import; the third copy of the email is `memberEmailFor` in
 * firestore.rules. Requires nothing. surname-parity.test.mjs holds the copies equal: a drift locks members out.
 */

/** The SURNAME half of an account identity — every word after the first, lower-cased, letters a–z only. The server's
 * ONE copy; the browser's is `normaliseSurname` (auth-identity.js), held equal by surname-parity.test.mjs.
 *  @param {string} fullName @returns {string} */
function surnameCore(fullName) { return fullName.split(' ').slice(1).join('').toLowerCase().replace(/[^a-z]/g, ''); }

/**
 * The Firebase Auth email for a teamMembers name. Must stay in sync with nameToEmail() in auth-identity.js AND
 * `memberEmailFor` in firestore.rules — a mismatch with the rules copy locks that member out.
 * @param {string} fullName - e.g. "G. Miller" → "g.miller@myb-roster.local"
 */
function nameToEmail(fullName) {
    const initial = fullName.split(' ')[0].replace(/[^a-zA-Z]/g, '').toLowerCase();
    return `${initial}.${surnameCore(fullName)}@myb-roster.local`;
}

/**
 * The default Firebase Auth password for a teamMembers name. Firebase requires 6 characters, so a short surname is
 * padded by repeating itself.
 * @param {string} fullName - e.g. "G. Miller" → "miller", "N. Tuck" → "tucktu"
 */
function nameToPassword(fullName) {
    const surname = surnameCore(fullName);
    // An empty surname cannot be padded: a clear error rather than '' sent to Firebase.
    if (!surname) throw new Error(`no usable surname in "${fullName}"`);
    return surname.length >= 6 ? surname : surname.padEnd(6, surname);
}

module.exports = { surnameCore, nameToEmail, nameToPassword };
