// @ts-check
/**
 * paycalc-year-summary.js — "This tax year so far".
 *
 * Owns: computeYearSoFar — a headless re-run of the calculator over every PAID payslip of a tax year that has
 * saved hours, summing taxable pay / tax / NI / Student Loan / take-home, plus a deliberately-rough full-year
 * projection. `renderYearCard` (paycalc-year-card.js) renders the result into its own sidebar card
 * (#ytdYearSoFar).
 * Does NOT own: any DOM (the caller passes the current loan/tax-code settings in `opts`), the per-period
 * maths (all from paycalc-calc.js — computeGross and pricePayslip, the same pipeline calculate() prices with,
 * so the per-payslip figures here match the calculator's), or persistence.
 * Edit here for: what the year-so-far summary counts and how it projects.
 * Do not edit here for: pay maths (paycalc-calc.js), the Year to Date source anchor (paycalc-periods.js —
 * `ytdAutoSource`, `ytdSourceOffered`).
 *
 * Estimates are NON-CUMULATIVE per period (like the calculator's standard method), so the summed tax can
 * drift ~£1/period from payroll's cumulative figure — fine for a "so far" overview that is labelled rough.
 * Skipped (corrupt) periods are counted and surfaced by the caller, never silently dropped (no-silent-caps).
 */

import {
  computeGross, pricePayslip, getThresholds, getLondonAllowanceForPeriod, TAX_YEARS,
} from './paycalc-calc.js';
import { getPeriods } from './paycalc-periods.js';
import { periodsInTaxYear, hppPaidInTaxYear } from './paycalc-hpp-schedule.js';
import {
  periodRate, getEffectiveContr, getProRateFactor, isPeriodPriced,
} from './paycalc-settings.js';
import { readSavedPeriod } from './paycalc-migrations.js';
import { _decodeHours, savedPeriodPension } from './paycalc-hpp-reads.js';
import { isDataEmpty } from './paycalc-format.js';
/** @typedef {import('./paycalc-calc.js').TaxYear} TaxYear */
/** @typedef {import('./paycalc-periods.js').Period} Period */

/**
 * Sum the year's entered payslips into a so-far + projected view.
 *
 * @param {TaxYear} ty  Tax year object from CONFIG.TAX_YEARS.
 * @param {{ taxCode: string, plan: string, pgLoan: boolean, slPaidOffFromP?: number, now?: Date,
 *   bpLump?: {pNum: number, amount: number}|null, hppLump?: {amount: number}|null }} opts
 *   The member's CURRENT loan/tax-code settings (read from the DOM by the caller — this module
 *   touches no DOM). `bpLump`/`hppLump` are the OPT-IN lumps the caller is adding to the result
 *   card's take-home (only passed when the include-tick is on): a back-pay lump on payslip
 *   `bpLump.pNum`, and the Holiday Pay Premium on the tax year's first January payslip. Each is
 *   GROSS and folded into that payslip's gross before pension/tax/NI/SL — exactly as calculate()
 *   does — so the two surfaces agree; the projection adds the one-off lumps ONCE (never
 *   extrapolated across the year), a lump on a payslip not yet paid, or paid with no hours saved, included (owner decision). `slPaidOffFromP` is the loan-repaid cutover (p.num of the first payslip
 *   without a deduction, 0/absent = still repaying). `now` is injectable for tests.
 * @returns {{ entered: number, paid: number, total: number, employed: number, taxable: number, tax: number,
 *             ni: number, sl: number, net: number, projectedNet: number, skipped: number, unread: number,
 *             missing: Date[], unpriced: number }}
 *   entered — paid payslips with saved hours; paid — payslips whose payday has passed AND that the
 *   member was employed for (a mid-year joiner's pre-start periods are excluded);
 *   total — the year's payslip count; employed — those of them the member works, which is what the
 *   projection extrapolates over (nothing is left to project once `entered` reaches it);
 *   money fields — sums over `entered`;
 *   projectedNet — (recurring net ÷ entered) × employed periods + each ticked lump of the year, paid or still to
 *   come, at its own net; 0 when nothing is entered;
 *   skipped — unreadable periods, `unread` of them a read storage refused (the rest damaged); missing — paydays of PAID payslips with no saved hours;
 *   unpriced — the year's payslips worked under a role with no rates (pay-audience.js), which are in
 *   none of the counts above: the page has no figure for them, so neither has the year.
 *
 * Each payslip's money is ROUNDED AS THE RESULT CARD SHOWS IT (`takeHomePay`): pay after pension to
 * the penny, the take-home that less the deductions — so the year's figures are the sum of the
 * figures a member reads payslip by payslip, not of unrounded ones a penny or two apart.
 */
export function computeYearSoFar(ty, opts) {
  const now         = opts.now || new Date();
  const T           = getThresholds(ty.label);

  const allPeriods  = getPeriods();
  const yearPeriods = periodsInTaxYear(ty, allPeriods);
  // PAID and EMPLOYED. A period entirely before a mid-year joiner's start date contributes £0 and was never
  // theirs to fill in, so it is neither counted in the denominator nor NAMED under "Not entered yet" — the
  // HPP and back-pay cards apply the same rule. getProRateFactor is 0 ONLY for a fully pre-start period (1
  // for long-servers and noProRate secondment returns), so this is a no-op for everyone else; employedPeriods
  // below already applied it, so the two agree.
  const priced = yearPeriods.filter(/** @param {Period|null|undefined} p */ p => isPeriodPriced(p));
  const paidPeriods = priced.filter(/** @param {Period} p */ p => p.payday <= now && getProRateFactor(p) > 0);
  // Periods the member is actually EMPLOYED for this tax year — the annual projection extrapolates
  // over these, not all 13. Same pre-start test as paidPeriods above: without it a joiner's
  // full-year take-home was over-projected by multiplying the per-payslip average by 13.
  const employedPeriods = priced.filter(/** @param {Period|null|undefined} p */ p => getProRateFactor(p) > 0).length;

  // Which payslip inside this tax year carries an HPP lump. ASK paycalc-hpp-schedule.js — never
  // re-derive it here (invariant 4): a hand-rolled year test here once dropped every opt-in lump, and
  // a bare `.find(month === 0)` would place one on a January payslip no tax year claims.
  // hppPaidInTaxYear returns null in exactly that case.
  const hppJanNum = opts.hppLump
    ? (hppPaidInTaxYear(ty, allPeriods, TAX_YEARS)?.payslip.num ?? 0)
    : 0;

  let entered = 0, taxable = 0, tax = 0, ni = 0, sl = 0, net = 0, skipped = 0, unread = 0;
  // Recurring (hours-only) take-home drives the projection; the one-off lumps are added to it
  // ONCE below, never extrapolated across the year.
  let netRecurring = 0, lumpNet = 0;
  const missing = /** @type {Date[]} */ ([]);
  /** The payslips the first loop ENTERED: their lumps are already in `lumpNet`. */
  const enteredNums = new Set();

  /** The opt-in lumps the caller is adding to the result card's take-home for this payslip, GROSS. At
   *  most one back-pay payslip + one HPP (January) payslip per year. @param {Period} p */
  const lumpGrossFor = p => ((opts.bpLump && opts.bpLump.pNum === p.num) ? opts.bpLump.amount : 0)
                          + ((hppJanNum && hppJanNum === p.num && opts.hppLump) ? opts.hppLump.amount : 0);

  /**
   * One payslip priced by calculate()'s own pipeline, without and with its lumps. Same per-period engine as
   * calculate(): period-aware rate (mid-year award step), pro-rated London, the payslip's own saved pension
   * (else the period default, pro-rated on a joining period). _decodeHours names → computeGross names
   * (ot→o, rdw→r, sun→s, box→b).
   * @param {Period} p @param {Record<string, any>} d - the saved payslip ({} prices its contracted pay alone)
   * @param {number} lumpGross
   */
  const priceSaved = (p, d, lumpGross) => {
    const h = _decodeHours(p, d);
    const proRate = getProRateFactor(p);
    const g = computeGross({
      // The rate the payslip was PAID at, by the grades of its days — calculate()'s one source.
      rate:     /** @type {number} */ (periodRate(ty, p).rate),   // priced: isPeriodPriced, above
      effContr: getEffectiveContr(p),
      satHrs: h.satHrs, bhHrs: h.bhHrs, bhOtHrs: h.bhOtHrs,
      oHrs: h.otHrs, rHrs: h.rdwHrs, sHrs: h.sunHrs, bHrs: h.boxHrs,
      // A figure, as `_decodeHours` reads every hours field: a backup made elsewhere can hold "5".
      peerDays: Number(d.peer) || 0,
      london:   getLondonAllowanceForPeriod(p, ty) * proRate,
      otherAdj: parseFloat(String(d.otherAdj ?? 0)) || 0,
    });
    // The pension the result card would price this payslip with — one rule for every reader of a
    // saved payslip (savedPeriodPension): no pension inside an opt-out spell, whatever figure the
    // payslip still holds; its own figure floored at £0, as the card floors the box (paycalc-hpp.test.mjs);
    // else the period default, pro-rated on a joining period.
    const pension  = savedPeriodPension(p, d, proRate);
    const paidOff = !!(opts.slPaidOffFromP && p.num >= opts.slPaidOffFromP);
    /** Take-home for a given gross-before-pension, priced by calculate()'s own pipeline
     *  (pricePayslip): non-cumulative — no Year to Date figures, see the header note — with the
     *  repaid cutover and this payslip's own skip, rounded as the result card rounds it. */
    const netFor = (/** @type {number} */ grossBeforePension) => {
      const r = pricePayslip({ gross: grossBeforePension, pension, taxCode: opts.taxCode, thresholds: T,
        plan: opts.plan, pgLoan: opts.pgLoan, slSkip: !!d.slSkip, slPaidOff: paidOff });
      return { sacGross: r.afterPension, pTax: r.tax, pNi: r.ni, pSl: r.sl, pNet: r.net };
    };
    // Lumps fold into gross BEFORE pension/tax/NI/SL exactly as calculate() does (grossWithBp).
    const base = netFor(g.gross);
    return { base, full: lumpGross > 0 ? netFor(g.gross + lumpGross) : base };
  };

  for (const p of paidPeriods) {
    try {
      const parsed = readSavedPeriod(p.num);
      if (parsed.error) { skipped++; if (parsed.unread) unread++; console.warn('[PayCalc] Year-so-far unreadable period', p.num); continue; }
      if (!parsed.data || isDataEmpty(parsed.data)) { missing.push(p.payday); continue; }   // not entered — not an error
      const { base, full } = priceSaved(p, parsed.data, lumpGrossFor(p));

      entered++;
      enteredNums.add(p.num);
      // The "so far" rows reflect the lump (faithful to the result card); the projection uses the
      // recurring hours-only net so a one-off lump can't inflate the extrapolated year.
      taxable += full.sacGross;
      tax     += full.pTax;
      ni      += full.pNi;
      sl      += full.pSl;
      net     += full.pNet;
      netRecurring += base.pNet;
      lumpNet      += full.pNet - base.pNet;
    } catch (e) {
      skipped++;
      console.warn('[PayCalc] Year-so-far skipped period', p.num, e);
    }
  }

  // A TICKED LUMP ON A PAYSLIP THE LOOP ABOVE DID NOT ENTER (owner decision). The member opted it into the
  // take-home, and it is paid in this year, so the year's projection includes it — else a December visit leaves
  // out January's Holiday Pay Premium. That holds once the payslip is PAID too: skipping every paid payslip
  // here dropped the premium from the projection on its own payday, until its hours were saved. Added ONCE,
  // at its own net (what the lump adds to that payslip's take-home), and kept out of the per-payslip
  // average the projection extrapolates and of the "so far" rows. That payslip's own saved hours price
  // it where it has them; otherwise its contracted pay alone, the figure the page already knows — the
  // hours it will hold are not guessed (invariant 1). A payslip the member is not employed for, or
  // that has no rates, carries no figure at all.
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
    // Recurring pay extrapolated over employed periods + the one-off lumps added ONCE.
    projectedNet: entered > 0 ? (netRecurring / entered) * employedPeriods + lumpNet : 0,
    skipped, unread, missing, unpriced: yearPeriods.length - priced.length,
  };
}
