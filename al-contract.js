// @ts-check
/**
 * al-contract.js — a member's CONTRACT leave allowance for a year: the grade that decides it, the
 * figure that grade carries, and a Dispatcher's days in lieu as the roster clerks credit them.
 *
 * Owns: `getALEntitlement`, `allowanceRole`, `gradeAllowance`, `dispatcherBaseAL`, `dispatcherLieuDays`.
 * Does NOT own: the WHOLE allowance — `entitlementFor` (al-entitlement.js) adds the day in lieu for a
 *   worked Boxing Day (christmas-leave.js) on top of this, and is the one door every surface reads.
 *   christmas-leave.test.mjs fails if any module but this one and al-entitlement.js names
 *   `getALEntitlement`.
 *
 * ── WHY IT LEFT roster-data.js (Nov 2026) ───────────────────────────────────────────────────────
 *
 * It was a RULE living in a data module, held at its size cap (coordinator-ratchet.test.mjs), and the
 * owner's "role at the time" decision was about to grow it. roster-data.js does NOT re-export these
 * names: this module imports it, so a re-export would be an import cycle (import-graph.test.mjs).
 *
 * ── THE GRADE THAT DECIDES A YEAR (owner, 16 Nov 2026: "role at the time") ──────────────────────
 *
 * `role` is the grade NOW, and the allowance read it for every year — so a member promoted on
 * 22 November into a grade with no leave on record (Management) read `null` for the whole of a year
 * they spent eleven months in a graded post, and one promoted the other way read the new grade's
 * figure back over years before it. The rule (`allowanceRole`): a year is judged by the grade in
 * force on 31 DECEMBER of it; when that grade has no leave figure here, by the most recent grade held
 * DURING the year that does. A member with no `roleHistory` reads `role`, exactly as before.
 *
 * ── A DISPATCHER'S DAYS IN LIEU ARE THE CLERKS' COUNT, NOT THE APP'S (owner, 29 Nov 2026) ───────
 *
 * Until 29 Nov 2026 the app COUNTED them: one for every bank holiday the pattern, after overrides, had
 * a Dispatcher at work. Compared with the roster clerks' annual-leave sheet (the copy of 27 Nov 2026)
 * that disagreed on most Dispatcher rows, and the owner chose the sheet: "The additional days are the
 * lieu days on the dispatcher allowance." So the figure is the base (22, or a joining year's
 * `proRatedAL`) PLUS `lieuDays[year]`, the days in lieu the clerks have credited, transcribed onto the
 * member's row (roster-member-data.js) — 0 where the row has none. Nothing here reads a roster or an
 * override any more: leave on a bank holiday neither earns nor takes back a Dispatcher's day.
 *
 * A worked BOXING DAY is a separate owner rule (5 and 15 Nov 2026) and applies to every grade alike,
 * a Dispatcher included (christmas-leave.js). When Boxing Day is itself a bank holiday (next in 2028),
 * a `lieuDays` figure must leave that day out, or the Dispatcher is credited it twice.
 *
 * ── ENTITLEMENTS (calendar year, resets 1 Jan) ──────────────────────────────────────────────────
 *
 *   CES        → 34 days
 *   Dispatcher → 22 days + the year's `lieuDays` (the clerks' days in lieu for bank holidays worked)
 *   CEA        → 34 days on a BILINGUAL CONTRACT (`bilingualContract: true`), else 32. The CONTRACT,
 *                never the rosterType: a plain CEA is routinely put on a bilingual LINE until a CEA one
 *                frees up, so the line proves nothing (a CEA on a fixed line is 32 too). Pinned by
 *                roster-data.test.mjs, incl. the line-vs-contract case.
 *   anything else → null: no entitlement on record, never a guessed figure.
 * A joining year's `proRatedAL` replaces the grade's figure — for a Dispatcher, the 22 only.
 *
 * ── A FIGURE FROM THE CLERKS' SHEET REPLACES ALL OF THAT (owner, 30 Nov 2026) ───────────────────
 *
 * The leave sheet's Save (Operations → Annual Leave sheet) stores a year's allowance where the sheet's
 * differs from the app's — a Dispatcher's days in lieu, a joiner's first year, any other — in Firestore
 * `alAllowances`, and every surface loads it (al-allowance-figures.js). Where one is held it REPLACES the
 * figure above, grade, `proRatedAL` and `lieuDays` alike: it is the sheet's whole contract figure for the
 * year. Two things it never changes: a year with no figure in the code stays `null` (before the start
 * date, or a grade with no leave on record), because the Save never sets one there and a stray document
 * must not invent an allowance; and the Boxing Day's day in lieu, which `entitlementFor` still adds on
 * top. `lieuDays` and `proRatedAL` stay in the member table as the fallback for a page that could not read
 * the stored figures (DECISIONS.md → "Allowances from the clerks' sheet").
 */

import { roleOn, rolesInRange } from './roster-roles.js';
import { storedAllowance } from './al-allowance-figures.js';
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

/** The grades this app holds a leave figure for. Anything else (Management) has none on record. */
const GRADES_WITH_LEAVE = Object.freeze(['CEA', 'CES', 'Dispatcher']);

/**
 * The grade that decides `member`'s leave allowance for `year` (owner, 16 Nov 2026 — header): the
 * grade on 31 December, or, when that grade has no leave figure, the most recent grade held during
 * the year that does. Without a `roleHistory` it is `role`, for every year, as it always was.
 * @param {TeamMember|null|undefined} member  teamMembers entry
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

/** A Dispatcher's leave for `year` BEFORE any day in lieu: the joining year's transcribed `proRatedAL`,
 *  else 22. The one figure the allowance (getALEntitlement) and its caption's split (dispatcherBreakdown,
 *  al-entitlement.js) both start from, so the two cannot diverge. @param {TeamMember|null|undefined} member @param {number} year */
export function dispatcherBaseAL(member, year) { return member?.proRatedAL?.[year] ?? 22; }

/** A Dispatcher's days in lieu for bank holidays worked in `year`, as the roster clerks credit them: the
 *  member row's `lieuDays[year]`, else 0 (owner, 29 Nov 2026 — header). Never counted from the roster.
 *  @param {TeamMember|null|undefined} member @param {number} year @returns {number} */
export function dispatcherLieuDays(member, year) { return member?.lieuDays?.[year] ?? 0; }

/**
 * The GRADE's own figure for `year` — 22 for a Dispatcher, 34 for a CES, 32 or 34 for a CEA by contract —
 * with no joining year's pro-rating, no days in lieu and no stored figure: what a colleague on the same
 * grade reads, which a stored figure is said to differ from (al-entitlement.js → `entitlementNote`).
 * Null where the grade has no leave figure here. @param {TeamMember|null|undefined} member @param {number} year @returns {number|null}
 */
export function gradeAllowance(member, year) {
    const role = allowanceRole(member, year);
    if (role === 'Dispatcher') return 22;
    if (role === 'CES') return 34;
    if (role === 'CEA') return member?.bilingualContract === true ? 34 : 32;
    return null;
}

/**
 * The CONTRACT annual leave entitlement for a staff member in a given year, by the grade that decides
 * that year (`allowanceRole`). For a Dispatcher it is a 22-day base (a joining year's `proRatedAL`
 * replaces it) plus the days in lieu the roster clerks credit for the year (`dispatcherLieuDays`). A CEA
 * or a CES year is a fixed figure, or the joining year's `proRatedAL`.
 *
 * NOT THE WHOLE ALLOWANCE — read it through `entitlementFor` (al-entitlement.js), which from 2027 adds
 * the day in lieu earned by working the Boxing Day before, when due at work (christmas-leave.js).
 * `christmas-leave.test.mjs` fails if any other module calls this directly.
 *
 * @param {TeamMember|null|undefined}    member    - teamMembers entry
 * @param {number} [year]    - calendar year; defaults to current year
 * @returns {number|null} null when there is no entitlement on record for this member — the member
 *   could not be resolved at all, no grade they held that year has a leave figure here, or the year
 *   ended before they joined. Callers must TEST for it and refuse to render, never coerce: `null -
 *   taken - booked` is a plausible NUMBER, not NaN, so the one arithmetic that looks harmless is the
 *   one that invents a balance.
 */
export function getALEntitlement(member, year = new Date().getFullYear()) {
    const code = codeALEntitlement(member, year);
    // THE CLERKS' FIGURE, WHERE ONE IS HELD, REPLACES THE CODE'S (header) — but never where the code has
    // none: a year before the start date, or a grade with no leave on record, stays null.
    if (code === null) return null;
    return storedAllowance(/** @type {TeamMember} */ (member).name, year) ?? code;   // no member has no code figure
}

/**
 * The contract figure from the code alone — the member table's grade, `proRatedAL` and `lieuDays` — as
 * `getALEntitlement` returned it before the stored figures (header).
 * @param {TeamMember|null|undefined} member @param {number} year @returns {number|null}
 */
function codeALEntitlement(member, year) {
    if (!member) return null;   // unresolved member — see the null convention below

    // NO ALLOWANCE FOR A YEAR BEFORE THE MEMBER JOINED (whole-app review, 10 Nov 2026). Such a year
    // read the full contract figure with all of it remaining — on the Calendar's leave panel, whose
    // year arrows reach back to MIN_YEAR, and in the January carry-back, which offered a January
    // starter the year before they arrived as somewhere to take their leave from. It is no
    // entitlement on record, so both fall into the em-dash state they already draw for null.
    if (member.startDate instanceof Date && year < member.startDate.getFullYear()) return null;

    const role = allowanceRole(member, year);

    // A DISPATCHER'S LIEU DAYS ARE EARNED, SO PRO-RATING MUST NOT REMOVE THEM (v22.50, owner
    // decision). The 22 is an allowance a part-year deserves part of; a lieu day is owed because a
    // specific day was worked. So this branch comes FIRST and `proRatedAL` scales only the base. Since
    // 29 Nov 2026 the lieu days are the clerks' figure, `lieuDays`, not a count (header).
    if (role === 'Dispatcher') return dispatcherBaseAL(member, year) + dispatcherLieuDays(member, year);
    // Pro-rated entitlement takes priority for joiners in every other role, where the whole figure
    // IS an allowance and there is no earned component to protect.
    if (member.proRatedAL && member.proRatedAL[year] !== undefined) return member.proRatedAL[year];
    if (role === 'CES') return 34;
    // A CEA's entitlement follows the CONTRACT THEY HOLD, NOT THE LINE THEY ARE ON (owner, 6 Sep
    // 2026): a bilingual contract is 34 days, every other CEA 32, whatever pattern they work.
    //
    // **`rosterType === 'bilingual'` IS THE WRONG TEST AND IT LOOKS RIGHT** — a plain CEA is
    // routinely put on a bilingual line until a CEA one frees up, so the line is a rota fact and
    // keying on it would quietly hand that person two days they are not owed. The line-vs-contract
    // case is pinned in roster-data.test.mjs.
    //
    // The June 2026 correction was RIGHT about a CEA on a fixed line (32) and wrong to generalise: it
    // collapsed every CEA to 32 and took two days from the genuine bilingual contracts, unnoticed,
    // because a wrong balance still renders and still books.
    if (role === 'CEA') return member.bilingualContract === true ? 34 : 32;
    // NO ENTITLEMENT ON RECORD REFUSES RATHER THAN GUESSING. This used to fall through to
    // `return 32`, so a Management row — or any role added later — would have been handed a CEA's
    // leave: a complete, plausible figure belonging to somebody else. A Management row is on no staff
    // picker (`hidden: true`; calendar-member.test.mjs pins it), and since the role-at-the-time rule a
    // manager who held a graded post during a year reads that grade's figure for it instead.
    // `null`, never 0: a zero is a claim about their leave and this function has none to make.
    return null;
}
