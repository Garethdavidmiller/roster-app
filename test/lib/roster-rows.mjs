// @ts-check
/**
 * test/lib/roster-rows.mjs — THE ROSTER ROWS THE PAY CALCULATOR'S TESTS SIGN IN AS, CHOSEN BY SHAPE.
 *
 * These tests price the member's payslips, so the row is found by what makes it the case under test — a
 * grade, a dated change of grade — and its name is never written beside the figures
 * (payroll-anonymity.test.mjs). One home for the unit suites and e2e/paycalc-helpers.js, so a roster change
 * that ends a shape fails here, by name of the shape, rather than as a puzzling figure in a test.
 *
 * Read from roster-member-data.js, the table itself: several suites mock roster-data.js.
 * A helper here, not a test: the lane runner reads `*.test.mjs`, and this file has none.
 */
import { teamMembers } from '../../roster-member-data.js';

/** @typedef {import('../../roster-data.js').TeamMember} TeamMember */

/** The first row of the shape, by name — or a failure that names the shape. @param {string} shape @param {(m: any) => boolean} test */
function rowOfShape(shape, test) {
    const row = /** @type {any[]} */ (teamMembers).find(test);
    if (!row) throw new Error(`test/lib/roster-rows.mjs: no roster row is ${shape} any more — choose another shape`);
    return /** @type {string} */ (row.name);
}

/** A single dated change of grade, `from` → the row's role, whose last day under `from` is `until`. */
const changedOnce = (/** @type {any} */ m, /** @type {string} */ from, /** @type {Date} */ until) => m.roleHistory?.length === 1
    && m.roleHistory[0].role === from && m.roleHistory[0].until.getTime() === until.getTime();

/** Sat 21 Nov 2026: the last day of the old grade in both of the roster's dated changes. */
const LAST_OLD_DAY = new Date(2026, 10, 21);

/** The row promoted from CEA to CES on Sun 22 Nov 2026. */
export const PROMOTED = rowOfShape('a CEA promoted to CES on Sun 22 Nov 2026',
    m => m.role === 'CES' && changedOnce(m, 'CEA', LAST_OLD_DAY));

/** The row moved from CES into management (a role with no rates) on Sun 22 Nov 2026. */
export const INTO_MANAGEMENT = rowOfShape('a CES moved into management on Sun 22 Nov 2026',
    m => m.role === 'Management' && changedOnce(m, 'CES', LAST_OLD_DAY));

/** A manager who has always been one: no grade this calculator has rates for, on any day. */
export const MANAGER = rowOfShape('a manager with no earlier grade',
    m => m.role === 'Management' && m.managerOnly && !m.roleHistory?.length);

/** A Dispatcher: a grade whose rates are not on record. */
export const DISPATCHER = rowOfShape('a Dispatcher', m => m.role === 'Dispatcher' && !m.hidden);

/** A CES on the CES roster all along: one grade, no start date, no earlier grade. */
export const STEADY_CES = rowOfShape('a CES on the CES roster with no start date or earlier grade',
    m => m.role === 'CES' && m.rosterType === 'ces' && !m.roleHistory?.length && !m.startDate && !m.hidden);

/** A CEA on the main contract all along: one grade, no start date, no earlier grade. A move of LINE changes no grade, and
 *  every CEA makes one onto the new link, so it is not asked for. */
export const STEADY_CEA = rowOfShape('a CEA on the main contract with no start date or earlier grade',
    m => m.role === 'CEA' && !m.bilingualContract && !m.roleHistory?.length && !m.startDate && !m.hidden);
