'use strict';

/**
 * functions/auth-identity.js — the account a member's NAME has: its email and its default password. The server's twin of
 * the browser's auth-identity.js, which CommonJS cannot import, held equal by surname-parity.test.mjs. Requires nothing.
 */

/** The SURNAME half of an account identity: every word after the first, lower-cased, letters a–z only. The server's ONE
 *  copy (`normaliseSurname` in the browser). @param {string} fullName @returns {string} */
function surnameCore(fullName) { return fullName.split(' ').slice(1).join('').toLowerCase().replace(/[^a-z]/g, ''); }

/** The Firebase Auth email for a teamMembers name ("A. Example" → "a.example@myb-roster.local"). `memberEmailFor` in
 *  firestore.rules is a third copy: a mismatch with it locks that member out. @param {string} fullName */
function nameToEmail(fullName) {
    const initial = fullName.split(' ')[0].replace(/[^a-zA-Z]/g, '').toLowerCase();
    return `${initial}.${surnameCore(fullName)}@myb-roster.local`;
}

/** The default password for a teamMembers name. Firebase requires 6 characters, so a short surname is padded by repeating
 *  itself ("A. Exam" → "examex"). @param {string} fullName */
function nameToPassword(fullName) {
    const surname = surnameCore(fullName);
    // An empty surname cannot be padded: a clear error rather than '' sent to Firebase.
    if (!surname) throw new Error(`no usable surname in "${fullName}"`);
    return surname.length >= 6 ? surname : surname.padEnd(6, surname);
}

module.exports = { surnameCore, nameToEmail, nameToPassword };
