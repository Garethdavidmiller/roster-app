// @ts-check
/**
 * email-utils.js — what a work email address may be: its shape, the Chiltern domain, the Other Staff exception (any
 * domain, owner decision), and the short form the account card types. roster-data.js never imports this.
 */
import { CONFIG, teamMembers, isOtherStaff } from './roster-data.js';

/**
 * The single email validator — the SHAPE of an address, letter for letter the pattern the staffContact rule in
 * firestore.rules builds from `emailLocal()` and `emailDomain()` (firestore-contract-parity.test.mjs holds them equal).
 * A dot never starts, ends or doubles in the local part, and labels are one dot apart, so `domain..com`, spaces,
 * commas and brackets are refused (a looser `[^\s@]+@[^\s@]+\.…` takes them all).
 * @param {string} v
 * @returns {boolean}
 */
export function isValidEmail(v) {
    return /^[A-Za-z0-9_%+'-]+(?:\.[A-Za-z0-9_%+'-]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,}$/.test(v);
}

/** The longest address a record may hold — the staffContact rule's `workEmail.size() <= 200` (the parity test). */
export const CONTACT_EMAIL_MAX = 200;

/**
 * A valid Chiltern WORK email: domain exactly `CONFIG.WORK_EMAIL_DOMAIN`, any case. The "@" anchor rejects look-alikes
 * and subdomains. Mirrors the staffContact write rule in firestore.rules — keep the two in sync.
 * @param {string} v
 * @returns {boolean}
 */
export function isChilternWorkEmail(v) {
    if (typeof v !== 'string') return false;
    const e = v.trim();
    return isValidEmail(e) && e.toLowerCase().endsWith('@' + CONFIG.WORK_EMAIL_DOMAIN);
}

/**
 * MAY THIS MEMBER'S EMAIL BE ON ANY DOMAIN? Only an Other Staff login's (owner decision): somebody with no roster need
 * not have a Chiltern mailbox. The client copy of `otherStaffNames()` in firestore.rules, which generate:copies writes
 * from the same rows — that copy is the protection, this one drives the screens.
 * @param {string|null|undefined} memberName  whose email it is, not who is typing it
 * @returns {boolean}
 */
export function emailMayBeAnyDomain(memberName) {
    return !!memberName && teamMembers.some(t => t.name === memberName && isOtherStaff(t));
}

/**
 * WHAT IS WRONG WITH THIS ADDRESS FOR THIS RECORD, if anything — the ONE decision Settings and Operations both ask, and
 * exactly what the staffContact rule in firestore.rules accepts. Neither screen decides it.
 * @param {string} v  the full address, as it would be saved
 * @param {string|null|undefined} memberName  whose record it is
 * @returns {'empty'|'too-long'|'invalid'|'not-chiltern'|null}  null when the record may hold it
 */
export function contactEmailProblem(v, memberName) {
    const e = typeof v === 'string' ? v.trim() : '';
    if (!e) return 'empty';
    if (e.length > CONTACT_EMAIL_MAX) return 'too-long';
    if (!isValidEmail(e)) return 'invalid';
    if (!emailMayBeAnyDomain(memberName) && !isChilternWorkEmail(e)) return 'not-chiltern';
    return null;
}

/** That answer in words, alike on Settings and Operations but for whose address it is and what an empty box is told.
 * @param {NonNullable<ReturnType<typeof contactEmailProblem>>} problem @param {{ empty: string, whose: 'your'|'a' }} screen */
export function contactEmailProblemWords(problem, { empty, whose }) {
    return { 'empty': empty,
        'too-long': `That address is too long. An email address can be up to ${CONTACT_EMAIL_MAX} characters.`,
        'invalid': 'That doesn’t look like an email address. Check it and save again.',
        'not-chiltern': `Use ${whose} Chiltern work email, ending @${CONFIG.WORK_EMAIL_DOMAIN}.` }[problem];
}

/**
 * The LOCAL PART of a work email — what a member types beside the `@chilternrailways.co.uk` suffix. Strips ONLY our
 * domain: stripping any `@…` would let the save complete a foreign address into a plausible wrong Chiltern one.
 * @param {string} v  a full address, or a local part already
 * @returns {string}
 */
export function workEmailLocalPart(v) {
    if (typeof v !== 'string') return '';
    const e = v.trim();
    const suffix = '@' + CONFIG.WORK_EMAIL_DOMAIN;
    return e.toLowerCase().endsWith(suffix) ? e.slice(0, -suffix.length) : e;
}

/**
 * The inverse: the full address to SAVE. Never rewrites a foreign domain onto ours, and text already ending in our
 * domain (whole, or with its `@` deleted) is returned as it is, for `isValidEmail` to judge.
 * @param {string} v  a local part, or a full address already
 * @returns {string}  '' when there is nothing to save
 */
export function workEmailFrom(v) {
    if (typeof v !== 'string') return '';
    const e = v.trim();
    if (!e) return '';
    if (e.includes('@') || e.toLowerCase().endsWith(CONFIG.WORK_EMAIL_DOMAIN.toLowerCase())) return e;
    return e + '@' + CONFIG.WORK_EMAIL_DOMAIN;
}
