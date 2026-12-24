// @ts-check
/**
 * paycalc-ytd-payoff.js — what the Year to Date figures CHANGED on the payslip on screen, in words: the quiet line
 * under Income Tax.
 *
 * WHY: on an ordinary payslip those figures change the take-home by pennies, so a member reads "it did nothing"; on
 * one that carries a lump they are worth pounds, and nothing else says so. The line sets the Income Tax shown beside
 * what this payslip ALONE would take (`pricePayslip`'s `taxStandalone`).
 *
 * THE GATE IS WHAT computeTax DID, NEVER WHAT THE BOXES HOLD (paycalc.md invariant 18): only when `usingCumulative`.
 * Two cases that DID use them are held back, because the Income Tax row says something truer there:
 *  - a REFUND of at least 0.5p (`_refundNote`'s own threshold, paycalc-breakdown.js): the estimate never nets the
 *    refund, so "£X less" would be read as money the payslip will pay;
 *  - `payLimited`: more tax than the pay leaves, which is a mistyped figure, and the row says to check them.
 *
 * THE WORDS: always "less" or "more", never a minus sign beside a deduction (a lower tax must not read as a bigger
 * deduction). Under the fit tolerance (`YTD_FIT_TOLERANCE`) it says "about the same"; under a penny, "the same".
 * Pure. Tests: paycalc-ytd-payoff.test.mjs, e2e/paycalc-ytd-payoff.spec.js.
 */

import { fmt } from './paycalc-format.js';
import { YTD_FIT_TOLERANCE } from './paycalc-calc.js';

/** The opening every form of the line shares. */
const LEAD = 'With your Year to Date figures, this payslip’s Income Tax is';

/**
 * The line, or '' when it is not said.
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
