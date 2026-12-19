// @ts-check
/**
 * paycalc-ytd-payoff.js — what the Year to Date figures CHANGED on the payslip on screen, in words: the quiet line
 * under Income Tax (Pay Calculator evolution plan, Release 3, confusion C4).
 *
 * WHY IT EXISTS. Figures that fit the tax code changed an ordinary payslip's take-home by pennies, and a member who had
 * copied them read "it did nothing". On a payslip that carries a lump (the January premium, the back-pay award) they
 * are worth pounds — and nothing said so. So the line puts the two Income Tax figures side by side: the one the page
 * shows, and the one this payslip ALONE would take (`pricePayslip`'s `taxStandalone`, inside the payslip lane).
 *
 * THE GATE IS WHAT computeTax DID, NEVER WHAT THE BOXES HOLD (paycalc.md invariant 18, rule 5). The line shows only
 * when `usingCumulative` — so never on the payslip the figures came from, never on any other payslip than the one
 * straight after it, never for a pair that does not fit the code, never for a week 1 / month 1 code. Two cases that
 * DID use them are held back too, because the Income Tax row already says something truer there:
 *  - a REFUND of at least 0.5p (`_refundNote`'s own threshold, paycalc-breakdown.js): the estimate keeps the
 *    deduction at £0 and never nets the refund, so "£X less" would be read as money the payslip will pay;
 *  - `payLimited`: the figures asked for more tax than the pay leaves, which is a mistyped figure, and the row says
 *    to check them.
 *
 * THE WORDS. Always "less" or "more" in words, never a minus sign beside a deduction (a lower tax must not read as a
 * bigger deduction). Under the fit tolerance (`YTD_FIT_TOLERANCE`, £2) it says "about the same", calmly — that is
 * what an ordinary payslip will usually say; under a penny, "the same".
 * Pure: no DOM, no storage. Tested by paycalc-ytd-payoff.test.mjs, and through the page by e2e/paycalc-ytd-payoff.spec.js.
 */

import { fmt } from './paycalc-format.js';
import { YTD_FIT_TOLERANCE } from './paycalc-calc.js';

/** The opening every form of the line shares. */
const LEAD = 'With your Year to Date figures, this payslip’s Income Tax is';

/**
 * The line under Income Tax saying what the Year to Date figures changed, or '' when it is not said.
 * @param {{ usingCumulative: boolean, refund: number, payLimited: boolean, tax: number, taxStandalone: number }} t
 *   pricePayslip's answer for the payslip on screen
 * @returns {string} markup ('' when suppressed); the figures are `fmt`'s, so nothing typed reaches it
 */
export function ytdPayoff({ usingCumulative, refund, payLimited, tax, taxStandalone }) {
  if (!usingCumulative || refund >= 0.005 || payLimited) return '';
  const diff = Math.round((taxStandalone - tax) * 100) / 100;   // > 0: the figures lowered the tax
  const size = Math.abs(diff);
  const word = diff > 0 ? 'less' : 'more';
  if (size < 0.005) return `${LEAD} the same as worked out from this payslip alone.`;
  if (size < YTD_FIT_TOLERANCE) return `${LEAD} about the same as this payslip alone (${fmt(size)}\u00a0${word}).`;
  return `${LEAD} <strong>${fmt(size)}\u00a0${word}</strong> (${fmt(tax)}, not ${fmt(taxStandalone)} worked out from this payslip alone).`;
}
