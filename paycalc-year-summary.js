// @ts-check
/**
 * paycalc-year-summary.js — "This tax year so far".
 *
 * Owns: computeYearSoFar — every PAID payslip of a tax year that has saved hours, priced and summed, plus a
 * deliberately rough full-year projection. paycalc-year-card.js renders it.
 * Does NOT own: any DOM, the per-period maths (paycalc-calc.js: the pipeline calculate() prices with, so the figures
 * match), or persistence.
 *
 * Estimates are NON-CUMULATIVE per period, so the summed tax can drift ~£1/period from payroll's cumulative figure —
 * fine for an overview labelled rough. Unreadable periods are handed to the caller to name, never silently dropped.
 */

import { londonNow } from './date-format.js';
import {
  payslipGross, pricePayslip, getThresholds, TAX_YEARS,
} from './paycalc-calc.js';
import { getPeriods, hasBankHoliday, hasBoxingDay } from './paycalc-periods.js';
import { periodsInTaxYear, hppPaidInTaxYear } from './paycalc-hpp-schedule.js';
import {
  periodRate, getEffectiveContr, getProRateFactor, isPeriodPriced,
} from './paycalc-settings.js';
import { readSavedPeriod } from './paycalc-migrations.js';
import { savedPeriodPension, savedRowHours } from './paycalc-hpp-reads.js';
import { isDataEmpty } from './paycalc-format.js';
/** @typedef {import('./paycalc-calc.js').TaxYear} TaxYear */
/** @typedef {import('./paycalc-periods.js').Period} Period */

/**
 * Sum the year's entered payslips into a so-far + projected view.
 *
 * @param {TaxYear} ty  Tax year object from CONFIG.TAX_YEARS.
 * @param {{ taxCode: string, plan: string, pgLoan: boolean, slPaidOffFromP?: number, now?: Date,
 *   bpLump?: {pNum: number, amount: number}|null, hppLump?: {amount: number}|null }} opts
 *   The member's CURRENT loan/tax-code settings. `bpLump`/`hppLump` are the OPT-IN lumps (passed only when ticked):
 *   back pay on payslip `bpLump.pNum`, the Holiday Pay Premium on the year's first January payslip. Each is GROSS and
 *   folded into that payslip's gross before pension/tax/NI/SL, exactly as calculate() does. The projection adds each
 *   ONCE, never extrapolated, one on a payslip not yet paid or with no hours saved included (owner decision).
 *   `slPaidOffFromP` is the first payslip without a loan deduction (0/absent = still repaying).
 * @returns {{ entered: number, paid: number, total: number, employed: number, taxable: number, tax: number,
 *             ni: number, sl: number, net: number, projectedNet: number, skipped: Date[], unread: number,
 *             missing: Date[], unpriced: number }}
 *   entered — paid payslips with saved hours; paid — payslips paid AND that the member was employed for;
 *   total — the year's payslip count; employed — those the member works, which the projection extrapolates over;
 *   money fields — sums over `entered`;
 *   projectedNet — (recurring net ÷ entered) × employed + each ticked lump at its own net; 0 when nothing is entered;
 *   skipped — paydays of the payslips left out, `unread` of them intact (a refused read, or one that would not price), the
 *   rest damaged: NAMED by the caller, or the member must open every payslip of the year to find it;
 *   missing — paydays of PAID payslips with no saved hours;
 *   unpriced — payslips worked under a role with no rates, which are in none of the counts above.
 *
 * Each payslip's money is ROUNDED AS THE RESULT CARD SHOWS IT (`pricePayslip`), so the year is the sum of the figures a
 * member reads payslip by payslip.
 */
export function computeYearSoFar(ty, opts) {
  const now         = opts.now || londonNow();
  const T           = getThresholds(ty.label);

  const allPeriods  = getPeriods();
  const yearPeriods = periodsInTaxYear(ty, allPeriods);
  // PAID and EMPLOYED: a period entirely before a joiner's start (getProRateFactor 0) was never theirs to fill in, so
  // it is neither counted nor NAMED under "Not entered yet".
  const priced = yearPeriods.filter(/** @param {Period|null|undefined} p */ p => isPeriodPriced(p));
  const paidPeriods = priced.filter(/** @param {Period} p */ p => p.payday <= now && getProRateFactor(p) > 0);
  // The projection extrapolates over the periods the member is EMPLOYED for, not all 13.
  const employedPeriods = priced.filter(/** @param {Period|null|undefined} p */ p => getProRateFactor(p) > 0).length;

  // ASK paycalc-hpp-schedule.js which payslip carries the HPP lump; never re-derive it here (invariant 4). It answers
  // null for a January payslip no tax year claims.
  const hppJanNum = opts.hppLump
    ? (hppPaidInTaxYear(ty, allPeriods, TAX_YEARS)?.payslip.num ?? 0)
    : 0;

  let entered = 0, taxable = 0, tax = 0, ni = 0, sl = 0, net = 0, unread = 0;
  // The hours-only take-home drives the projection; the one-off lumps are added ONCE below.
  let netRecurring = 0, lumpNet = 0;
  const missing = /** @type {Date[]} */ ([]), skipped = /** @type {Date[]} */ ([]);
  /** The payslips the first loop ENTERED: their lumps are already in `lumpNet`. */
  const enteredNums = new Set();

  /** The opt-in lumps on this payslip, GROSS. @param {Period} p */
  const lumpGrossFor = p => ((opts.bpLump && opts.bpLump.pNum === p.num) ? opts.bpLump.amount : 0)
                          + ((hppJanNum && hppJanNum === p.num && opts.hppLump) ? opts.hppLump.amount : 0);

  /**
   * One payslip priced by calculate()'s own pipeline, without and with its lumps.
   * @param {Period} p @param {Record<string, any>} d - the saved payslip ({} prices its contracted pay alone)
   * @param {number} lumpGross
   */
  const priceSaved = (p, d, lumpGross) => {
    /** A figure: a backup made elsewhere can hold "5". @param {unknown} v */
    const n = v => Number(v) || 0;
    const proRate = getProRateFactor(p);
    // The result card's own gross. The rate is the one the payslip was PAID at, by the grades of its days.
    const g = payslipGross(p, ty, { rate: /** @type {number} */ (periodRate(ty, p).rate),   // priced: isPeriodPriced, above
      peerDays: n(d.peer), otherAdj: n(d.otherAdj), hours: savedRowHours(d),
      hasBankHoliday, hasBoxingDay, getProRateFactor, getEffectiveContr });
    // One rule for every reader of a saved payslip: none inside an opt-out spell, whatever it still holds; its own
    // figure; else the period default, pro-rated on a joining period.
    const pension  = savedPeriodPension(p, d, proRate);
    const paidOff = !!(opts.slPaidOffFromP && p.num >= opts.slPaidOffFromP);
    /** Take-home for a given gross-before-pension: non-cumulative (header), rounded as the result card rounds it. */
    const netFor = (/** @type {number} */ grossBeforePension) => {
      const r = pricePayslip({ gross: grossBeforePension, pension, taxCode: opts.taxCode, thresholds: T,
        plan: opts.plan, pgLoan: opts.pgLoan, slSkip: !!d.slSkip, slPaidOff: paidOff });
      return { sacGross: r.sacGross, pTax: r.tax, pNi: r.ni, pSl: r.sl, pNet: r.net };
    };
    // Lumps fold into gross BEFORE pension/tax/NI/SL, as calculate() does.
    const base = netFor(g.gross);
    return { base, full: lumpGross > 0 ? netFor(g.gross + lumpGross) : base };
  };

  for (const p of paidPeriods) {
    try {
      const parsed = readSavedPeriod(p.num);
      if (parsed.error) { skipped.push(p.payday); if (parsed.unread) unread++; console.warn('[PayCalc] Year-so-far unreadable period', p.num); continue; }
      if (!parsed.data || isDataEmpty(parsed.data)) { missing.push(p.payday); continue; }   // not entered — not an error
      const { base, full } = priceSaved(p, parsed.data, lumpGrossFor(p));

      entered++;
      enteredNums.add(p.num);
      // The "so far" rows include the lump, as the result card does; the projection uses the hours-only net.
      taxable += full.sacGross;
      tax     += full.pTax;
      ni      += full.pNi;
      sl      += full.pSl;
      net     += full.pNet;
      netRecurring += base.pNet;
      lumpNet      += full.pNet - base.pNet;
    } catch (e) {
      skipped.push(p.payday); unread++;   // it was READ: never "enter the hours again" over hours that are intact
      console.warn('[PayCalc] Year-so-far skipped period', p.num, e);
    }
  }

  // A TICKED LUMP ON A PAYSLIP THE LOOP ABOVE DID NOT ENTER (owner decision): the member opted it in and it is paid in
  // this year, so the projection includes it, whether that payslip is still to come or PAID with no hours saved. Added
  // ONCE at its own net, and kept out of the average and the "so far" rows. It is priced on that payslip's saved hours,
  // else its contracted pay alone — the hours it will hold are not guessed (invariant 1).
  for (const p of priced) {
    if (enteredNums.has(p.num) || !(getProRateFactor(p) > 0)) continue;
    const lumpGross = lumpGrossFor(p);
    if (!(lumpGross > 0)) continue;
    try {
      const parsed = readSavedPeriod(p.num);
      const d = (!parsed.error && parsed.data && !isDataEmpty(parsed.data)) ? parsed.data : {};
      const { base, full } = priceSaved(p, d, lumpGross);
      lumpNet += full.pNet - base.pNet;
    } catch (e) {
      console.warn('[PayCalc] Year-so-far could not price a later lump', p.num, e);
    }
  }

  return {
    entered, paid: paidPeriods.length, total: yearPeriods.length, employed: employedPeriods,
    taxable, tax, ni, sl, net,
    projectedNet: entered > 0 ? (netRecurring / entered) * employedPeriods + lumpNet : 0,
    skipped, unread, missing, unpriced: yearPeriods.length - priced.length,
  };
}
