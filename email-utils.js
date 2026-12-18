// @ts-check
/**
 * email-utils.js — what a work email address may be: its shape, the Chiltern domain, the Other Staff exception (any
 * domain, owner, 12 Dec 2026), and the short form the account card types. Moved out of roster-data.js with its
 * importers (an outside audit of v29.65, 17 Dec 2026). It reads the domain and the member table FROM roster-data.js,
 * one way only: roster-data.js imports nothing from here.
 */
import { CONFIG, teamMembers, isOtherStaff } from './roster-data.js';

/**
 * The single email validator — the SHAPE of an address, letter for letter the pattern the staffContact rule in
 * firestore.rules builds from `emailLocal()` and `emailDomain()` (firestore-contract-parity.test.mjs holds them equal).
 * A local part of letters, digits and . _ % + ' - that never starts, ends or doubles a dot; an @; then labels of letters,
 * digits and inner hyphens, one dot apart, ending in a run of two or more letters. So no spaces, commas, brackets or
 * `domain..com` (an outside review, 12 Dec 2026: the looser `[^\s@]+@[^\s@]+\.…` took all three).
 * @param {string} v
 * @returns {boolean}
 */
export function isValidEmail(v) {
    return /^[A-Za-z0-9_%+'-]+(?:\.[A-Za-z0-9_%+'-]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,}$/.test(v);
}

/** The longest address a record may hold — the staffContact rule's `workEmail.size() <= 200` (the parity test). */
export const CONTACT_EMAIL_MAX = 200;

/**
 * A valid Chiltern WORK email: domain exactly `CONFIG.WORK_EMAIL_DOMAIN` (case-insensitive). The "@" anchor
 * rejects look-alikes and subdomains. Mirrors the staffContact write rule in firestore.rules — keep the two
 * in sync.
 * @param {string} v
 * @returns {boolean}
 */
export function isChilternWorkEmail(v) {
    if (typeof v !== 'string') return false;
    const e = v.trim();
    return isValidEmail(e) && e.toLowerCase().endsWith('@' + CONFIG.WORK_EMAIL_DOMAIN);
}

/**
 * MAY THIS MEMBER'S EMAIL BE ON ANY DOMAIN? Only an Other Staff login's (owner, 12 Dec 2026): somebody with no
 * roster need not have a Chiltern mailbox, so their work email may be their own employer's. Everyone else is held
 * to `CONFIG.WORK_EMAIL_DOMAIN`. The client copy of `otherStaffNames()` in firestore.rules, which
 * generate:copies writes from the same rows — that copy is the protection, this one drives the screens.
 * @param {string|null|undefined} memberName  the record's name (whose email it is, not who is typing it)
 * @returns {boolean}
 */
export function emailMayBeAnyDomain(memberName) {
    return !!memberName && teamMembers.some(t => t.name === memberName && isOtherStaff(t));
}

/**
 * WHAT IS WRONG WITH THIS ADDRESS FOR THIS RECORD, if anything — the ONE decision Settings and Operations both ask
 * (an outside review, 12 Dec 2026: each screen made it for itself, which is how two screens drift), and exactly what the
 * staffContact rule in firestore.rules accepts: no more than CONTACT_EMAIL_MAX characters, the shape `isValidEmail`
 * checks, and Chiltern's domain unless the record is an Other Staff login's (`emailMayBeAnyDomain`). Each screen words
 * the answer in its own voice; none decides it.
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

/**
 * The LOCAL PART of a work email — what a member types beside the `@chilternrailways.co.uk` suffix. Strips
 * ONLY our domain: stripping any `@…` would let the save complete a foreign address into a plausible wrong
 * Chiltern one, so a foreign domain stays visible for `isChilternWorkEmail` to refuse.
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
 * The inverse: the full address to SAVE. Idempotent on our domain (safe after autofill), never rewrites a
 * foreign domain onto ours, and NOR AN ADDRESS WHOSE `@` WAS DELETED: text already ending in our domain is
 * returned as it is, for `isValidEmail` to refuse.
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
