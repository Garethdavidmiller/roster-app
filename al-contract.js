// @ts-check
/**
 * al-contract.js — a member's CONTRACT leave allowance for a year: the grade that decides it, that grade's
 * figure, and a Dispatcher's days in lieu as the roster clerks credit them.
 *
 * Owns: `getALEntitlement`, `allowanceRole`, `gradeAllowance`, `dispatcherBaseAL`, `dispatcherLieuDays`.
 * Does NOT own: the WHOLE allowance. `entitlementFor` (al-entitlement.js) adds the day in lieu for a worked
 *   Boxing Day and is the one door every surface reads; christmas-leave.test.mjs fails if any module but
 *   these two names `getALEntitlement`.
 *
 * roster-data.js does NOT re-export these names: this module imports it, so that would be an import cycle.
 *
 * ── THE GRADE THAT DECIDES A YEAR (owner decision: "role at the time") ──
 * `role` is the grade NOW, and read for every year it would misstate the years before a promotion. A year is
 * judged by the grade in force on 31 DECEMBER of it; when that grade has no leave figure here (Management), by
 * the most recent grade held DURING the year that does. A member with no `roleHistory` reads `role`.
 *
 * ── A DISPATCHER'S DAYS IN LIEU ARE THE CLERKS' COUNT, NOT THE APP'S (owner decision) ──
 * Counting bank holidays from the pattern disagreed with the clerks' annual-leave sheet, and the owner chose
 * the sheet: "The additional days are the lieu days on the dispatcher allowance." So the figure is the base (22,
 * or a joining year's `proRatedAL`) PLUS `lieuDays[year]`, transcribed onto the member's row
 * (roster-member-data.js), 0 where it has none. Nothing here reads a roster or an override: leave on a bank
 * holiday neither earns nor takes back a Dispatcher's day.
 *
 * A worked BOXING DAY is a separate owner rule for every grade alike, a Dispatcher included (christmas-leave.js).
 * When Boxing Day is itself a bank holiday (next in 2028), a `lieuDays` figure must leave that day out, or the
 * Dispatcher is credited it twice.
 *
 * ── ENTITLEMENTS (calendar year, resets 1 Jan) ──
 *   CES        → 34 days
 *   Dispatcher → 22 days + the year's `lieuDays`
 *   CEA        → 34 days on a BILINGUAL CONTRACT (`bilingualContract: true`), else 32. The CONTRACT, never the
 *                rosterType: a plain CEA is routinely put on a bilingual LINE until a CEA one frees up, so the
 *                line proves nothing (a CEA on a fixed line is 32 too). Pinned by roster-data.test.mjs.
 *   anything else → null: no entitlement on record, never a guessed figure.
 * A joining year's `proRatedAL` replaces the grade's figure; for a Dispatcher, the 22 only.
 *
 * ── A FIGURE FROM THE CLERKS' SHEET REPLACES ALL OF THAT (owner decision) ──
 * The leave sheet's Save (Operations → Annual Leave sheet) stores a year's allowance in `alAllowances` where the
 * sheet's differs from the app's (al-allowance-figures.js). Where one is held it is the whole contract figure:
 * grade, `proRatedAL` and `lieuDays` alike. It never changes two things: a year with no figure in the code stays
 * `null` (a stray document must not invent an allowance), and the Boxing Day's day in lieu is still added on
 * top. `lieuDays` and `proRatedAL` stay in the member table as the fallback for a page that could not read the
 * stored figures (DECISIONS.md → "Allowances from the clerks' sheet").
 */

import { londonNow } from './date-format.js';
import { roleOn, rolesInRange } from './roster-roles.js';
import { storedAllowance } from './al-allowance-figures.js';
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

/** The grades this app holds a leave figure for. */
const GRADES_WITH_LEAVE = Object.freeze(['CEA', 'CES', 'Dispatcher']);

/**
 * The grade that decides `member`'s leave allowance for `year` (owner decision — header).
 * @param {TeamMember|null|undefined} member
 * @param {number|string} year
 * @returns {string|undefined}
 */
export function allowanceRole(member, year) {
    if (!member) return undefined;
    const y = Number(year);
    const yearEnd = new Date(y, 11, 31);
    const atYearEnd = roleOn(member, yearEnd);
    if (!member.roleHistory?.length || GRADES_WITH_LEAVE.includes(String(atYearEnd))) return atYearEnd;
    const held = rolesInRange(member, new Date(y, 0, 1), yearEnd);
    for (let i = held.length - 1; i >= 0; i--) {
        if (GRADES_WITH_LEAVE.includes(String(held[i].role))) return held[i].role;
    }
    return atYearEnd;
}

/** A Dispatcher's leave for `year` BEFORE any day in lieu. The allowance and its caption's split
 *  (`dispatcherBreakdown`, al-entitlement.js) both start here, so they cannot diverge.
 *  @param {TeamMember|null|undefined} member @param {number} year */
export function dispatcherBaseAL(member, year) { return member?.proRatedAL?.[year] ?? 22; }

/** A Dispatcher's credited days in lieu for `year` (owner decision — header). Never counted from the roster.
 *  @param {TeamMember|null|undefined} member @param {number} year @returns {number} */
export function dispatcherLieuDays(member, year) { return member?.lieuDays?.[year] ?? 0; }

/**
 * The GRADE's own figure for `year`, with no pro-rating, days in lieu or stored figure: what a stored figure is
 * said to differ from (al-entitlement.js → `entitlementNote`). Null where the grade has none here.
 * @param {TeamMember|null|undefined} member @param {number} year @returns {number|null}
 */
export function gradeAllowance(member, year) {
    const role = allowanceRole(member, year);
    if (role === 'Dispatcher') return 22;
    if (role === 'CES') return 34;
    // The CONTRACT THEY HOLD, NOT THE LINE THEY ARE ON (owner decision — header). `rosterType === 'bilingual'` IS THE
    // WRONG TEST AND IT LOOKS RIGHT: it would hand a plain CEA on a bilingual line two days they are not owed, and a
    // wrong balance still renders and still books. IT IS THE CONTRACT NOW, read for every year: the member table dates a
    // grade (`roleHistory`), not a contract. When one changes, Save the earlier years' sheets again (Operations → Annual
    // Leave sheet): the clerks' figure is stored where it differs from this one, and comes first.
    if (role === 'CEA') return member?.bilingualContract === true ? 34 : 32;
    return null;
}

/**
 * The CONTRACT annual leave entitlement for a member and year (header).
 *
 * NOT THE WHOLE ALLOWANCE: read it through `entitlementFor` (al-entitlement.js), which adds the day in lieu for
 * a worked Boxing Day. `christmas-leave.test.mjs` fails if any other module calls this directly.
 * @param {TeamMember|null|undefined}    member
 * @param {number} [year]    - calendar year; defaults to current year
 * @returns {number|null} null when there is no entitlement on record: the member could not be resolved, no
 *   grade they held that year has a figure here, or the year ended before they joined. Callers must TEST for
 *   it and refuse to render: `null - taken - booked` is a plausible NUMBER, not NaN, and invents a balance.
 */
export function getALEntitlement(member, year = londonNow().getFullYear()) {
    const code = codeALEntitlement(member, year);
    // The clerks' figure replaces the code's, but never where the code has none (header).
    if (code === null) return null;
    return storedAllowance(/** @type {TeamMember} */ (member).name, year) ?? code;   // no member has no code figure
}

/**
 * The contract figure from the member table alone: grade, `proRatedAL` and `lieuDays`.
 * @param {TeamMember|null|undefined} member @param {number} year @returns {number|null}
 */
function codeALEntitlement(member, year) {
    if (!member) return null;

    // NO ALLOWANCE FOR A YEAR BEFORE THE MEMBER JOINED: it would read the full figure with all of it remaining,
    // on the Calendar's leave panel (whose year arrows go back to MIN_YEAR) and in the January carry-back.
    if (member.startDate instanceof Date && year < member.startDate.getFullYear()) return null;

    const role = allowanceRole(member, year);

    // A DISPATCHER'S LIEU DAYS ARE EARNED, SO PRO-RATING MUST NOT REMOVE THEM (owner decision): a lieu day is
    // owed because a specific day was worked. So this branch comes FIRST and `proRatedAL` scales only the base.
    if (role === 'Dispatcher') return dispatcherBaseAL(member, year) + dispatcherLieuDays(member, year);
    // The role is asked before `proRatedAL`: that scales a grade's allowance, and cannot give one to a grade
    // that has none. REFUSE RATHER THAN GUESS: `null`, never 0, which is a claim about their leave.
    if (role !== 'CES' && role !== 'CEA') return null;
    // For a CEA or CES joiner the whole figure is an allowance, with no earned part to protect.
    return member.proRatedAL?.[year] ?? gradeAllowance(member, year);
}
