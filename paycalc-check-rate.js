// @ts-check
/**
 * paycalc-check-rate.js — "Check Your Payslip", a payslip PAID AT ANOTHER GRADE'S RATE: the rule that knows it, and its words. PURE.
 *
 * WHY: the rate is on every hours line at once, so each looks a little different and none of its hours are: read as hours, they are ones nobody worked.
 * 1. ASKED ONLY WHERE A LINE COMES TO ANOTHER GRADE'S FIGURE TO THE PENNY (`paidAt`). Either could be right (paycalc-check.js rule 5).
 * 2. THE PAYSLIP'S RATE IS KEPT as one word beside its hours ("rate:21486", thousandths of a pound: askText), and the rest is worked out at it.
 */

import { fmt } from './paycalc-format.js';
import { act, acts, pair } from './paycalc-check-parts.js';

/** @typedef {{ rate: number, grade: string, from: string, others: { grade: string, rate: number }[] }} Rates
 *   rate — what this page pays this payslip's hours at; grade — the member's, "CES"; from — '' for one grade all through, else the day it began, "1 December"; others — what the payslip could have used instead */

/** Payroll's rounding of one line. Basic Pay is so many hours that a rate printed to the penny is out by more. */
const PENNIES = 0.02, OF_BASIC = 0.0003;

/** The other grade whose rate makes an hours line, or Basic Pay, come to `v`; else null. @param {string} k the line @param {number|null} v the amount on the payslip, null where hours were typed
 *  @param {{ line: { hours?: true }, money: number }} row the line on this page @param {Rates|null} rates */
export function paidAt(k, v, { line, money }, rates) {
  const room = k === 'basic' ? Math.max(PENNIES, money * OF_BASIC) : PENNIES;
  return v !== null && (line.hours || k === 'basic') && money > 0 && rates ? rates.others.find(o => Math.abs(v - money * o.rate / rates.rate) <= room + 1e-9) ?? null : null;
}
/** The one that was kept, or undefined: the page has it now, or no grade is paid it. @param {number} rate @param {Rates|null} rates */
export const gradeAt = (rate, rates) => rates?.others.find(o => o.rate === rate);

/** Which of the two is right. @param {{ grade: string, rate: number }} other @param {Rates} rates */
const whichGrade = (other, { grade, from }) => pair(act('settings', `${from ? 'All ' : ''}${other.grade} is right`, 'So change your grade'),
  act('rate', `${grade}${from ? ` from ${from}` : ''} is right`, 'We’ll help you ask', other.rate));
const youAre = (/** @type {Rates} */ { grade, from }) => `this page has you as a ${grade}${from ? ` from ${from}` : ''}`;

/** A line that comes to another grade's figure. @param {{ grade: string, rate: number }} other @param {Rates} rates */
export const rateHtml = (other, rates) => `<p><strong>That’s the ${other.grade} rate${rates.from ? ' all the way through' : ''}</strong>, and ${youAre(rates)}. Which is right?</p>${whichGrade(other, rates)}`;

/** Hours that are the same, on the payslip with an Hours column: pence are rounding, and any more is the rate. @param {number} money @param {Rates|null} rates @param {string} settings the way to the grade, where there is no one figure to look for
 *  @param {boolean} [near] a minute out: a line a week, each printed to a hundredth of an hour, and three of 7.67 come to 23.01 for 23h */
export function sameHoursHtml(money, rates, settings, near = false) {
  const count = act('count', 'Count it as the same'), other = rates?.others.length === 1 ? rates.others[0] : null;
  const same = near ? 'That’s only a minute out, which is rounding: each week’s line is rounded on its own. If the money is only pence out, that’s rounding too.' : 'That’s the same as this page. If the money is only pence out, that’s rounding.';
  return rates && other ? `<p>${same}</p>${acts(count)}`
    + `<p><strong>Is the money ${fmt(money * other.rate / rates.rate)}?</strong> That’s the ${other.grade} rate, and ${youAre(rates)}. Which is right?</p>${whichGrade(other, rates)}`
    : `<p>${same} If it’s more, it’s the rate: check your grade in Your Settings.</p>${acts(count, settings)}`;
}

/** What to ask about, to the member, and in their note. @param {number} rate the payslip's @param {Rates|null} rates */
export const rateAsk = (rate, rates) => `Your payslip pays you at the <strong>${gradeAt(rate, rates)?.grade}</strong> rate, and you ${rates?.from ? `became a <strong>${rates.grade}</strong> on ${rates.from}` : `are a <strong>${rates?.grade}</strong>`}.`;
export const rateNote = (/** @type {number} */ rate, /** @type {Rates|null} */ rates) => `it paid me at the ${gradeAt(rate, rates)?.grade} rate, and I ${rates?.from ? `became a ${rates.grade} on ${rates.from}` : `am a ${rates?.grade}`}`;
