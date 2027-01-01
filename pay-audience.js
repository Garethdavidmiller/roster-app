// @ts-check
/**
 * pay-audience.js — WHO the Pay Calculator is for: the one answer to "would it price this member?"
 *
 * THE ROLE AT THE TIME (owner decision). The calculator prices each payslip at the grade held on its days
 * (`roleHistory`, roster-roles.js), so whether a member is its audience is a question about DATES, not about `role`,
 * the grade NOW. A member promoted into management keeps their priced payslips, the premiums and back pay those earned,
 * and the January Holiday Pay Premium built on them. Each PAYSLIP is still refused when a day of it falls under a role
 * with no confirmed rates (paycalc-grade.js → `gradeDays`, `payslipPriced`): admitting the member guesses nothing.
 *
 * ONE FUNCTION, TWO SPANS, AND WHY THEY DIFFER. `payCalculatorPrices(member, { periods, today })`:
 *   - the Pay page passes the payslips it can show: the member is admitted when any EMPLOYED day of them, or today,
 *     falls under a grade with rates;
 *   - the Calendar's install notice passes nothing, so only TODAY counts: it invites a member to work on the payslip
 *     being earned. Its premium notice passes the tax year it is about, whose payslips the page shows.
 * Today is in both, so a member the Calendar sends to the page is one the page admits (paycalc.md invariant 13). The
 * page may admit somebody the Calendar does not invite; it never refuses somebody it sent.
 *
 * Its own module because the Calendar must ask this without loading the Pay Calculator's module graph. Pure: no DOM, no
 * storage. It asks the page policy (auth-policy.js), which every roster page loads already.
 */

import { londonNow } from './date-format.js';
import { gradeForRole, isOtherStaff } from './roster-data.js';
import { roleOn, rolesInRange } from './roster-roles.js';
import { PAGE_POLICIES, requirePageAuth } from './auth-policy.js';
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

/**
 * Has the Pay Calculator confirmed rates for the member's grade on `date`?
 * @param {TeamMember|null|undefined} member
 * @param {Date} date
 * @returns {boolean}
 */
export function pricedGradeOn(member, date) {
    return !!member && !!gradeForRole(roleOn(member, date));
}

/**
 * Did the member hold a grade with confirmed rates on ANY day from `start` to `end`, both inclusive? Only days they
 * were employed count: none before a `startDate`, but all for a `noProRate` secondment return.
 * @param {TeamMember|null|undefined} member
 * @param {Date} start @param {Date} end
 * @returns {boolean}
 */
export function heldPricedGrade(member, start, end) {
    if (!member || !(start instanceof Date) || !(end instanceof Date)) return false;
    const joined = member.startDate instanceof Date && !member.noProRate ? member.startDate : null;
    const from = joined && joined > start ? joined : start;
    return rolesInRange(member, from, end).some(r => !!gradeForRole(r.role));
}

/**
 * Would the Pay Calculator price this member? Yes when they hold a priced grade TODAY, or held one on any day of the
 * payslips passed in. A name the roster does not hold (null) is never priced.
 *
 * THE PAGE POLICY DECIDES FIRST. An "Other Staff" login is refused the Pay page (`PAGE_POLICIES.paycalc`,
 * auth-policy.js rule 1b), but a row moved to Other Staff from a priced grade keeps that grade in `roleHistory`. So the
 * policy is asked here and wins: the page, the Calendar's notices and Settings' Pay card then give one answer.
 * @param {TeamMember|null|undefined} member
 * @param {{ periods?: Array<{ start: Date, cutoff: Date }>, today?: Date }} [o]
 * @returns {boolean}
 */
export function payCalculatorPrices(member, { periods = [], today = londonNow() } = {}) {
    if (!member) return false;
    if (requirePageAuth({ status: 'named', member: member.name }, PAGE_POLICIES.paycalc,
        { otherStaff: isOtherStaff(member) }).decision === 'forbidden') return false;
    if (pricedGradeOn(member, today)) return true;
    if (!periods.length) return false;
    return heldPricedGrade(member, periods[0].start, periods[periods.length - 1].cutoff);
}

/**
 * Is the four-weekly pay reminder SENT to this member? Asked AS THE SERVER ASKS IT, which is not `payCalculatorPrices`'
 * question: it goes to the server roster's `cea` and `ces` lists (functions/pay-reminder.js), each visible row whose
 * RECORDED `role` has a pay grade, never a login-only row (`managerOnly`). Not the grade held TODAY: a CES whose move
 * into management is released keeps reminders until the move's first day.
 *
 * ONE RULE, EVERY SURFACE THAT PROMISES IT (owner decision): the Calendar's notification strip and the Settings
 * Notifications card both ask this, so no member is promised a reminder the server never sends. `pay-audience.test.mjs`
 * holds it equal to the generator's lists for every row on the roster.
 * @param {TeamMember|null|undefined} member
 * @returns {boolean}
 */
export function sentPayReminder(member) {
    return !!member && !member.hidden && !member.managerOnly && !!gradeForRole(member.role);
}
