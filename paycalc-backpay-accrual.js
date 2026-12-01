// @ts-check
/**
 * paycalc-backpay-accrual.js — what a pay award owes, period by period. PURE: no DOM, no storage.
 *
 * Owns: `awardWindow` (which payslips an award covers), `_accrueBackPayPeriod` (one period's arrears),
 * `awardWindowFactor` (the April fraction of the first period), `_awardBackdateDate` (1 April),
 * `paidInPeriodNum` (the payslip a decided award lands on) and `awardLumpNonPremium` (the lump's basic +
 * London share). Not the card (paycalc-backpay.js — it, paycalc-hpp.js, paycalc-settings.js and the tests
 * import from here) or which figure sits in which box (paycalc-backpay-state.js).
 *
 * Its own module because the HPP rough estimate needs `awardLumpNonPremium` (owner, 10 Nov 2026) and
 * paycalc-backpay.js already imports paycalc-hpp.js — a cycle otherwise.
 */

import { RATE_125, RATE_150, RATE_300, capHours, awardFromForYear } from './paycalc-calc.js';
import { periodsInTaxYear } from './paycalc-hpp-schedule.js';
import { CONFIG as PERIOD_CONFIG } from './paycalc-periods.js';
import { allRatesOnRecord } from './paycalc-backpay-state.js';
/** @typedef {import('./paycalc-periods.js').Period} Period */

// ── PAID-IN PERIOD (pure) ─────────────────────────────────────────────────────

/**
 * The paid-in payslip period for a DECIDED award: the number of the FIRST period whose payday is
 * on/after the award-application date — the payslip that actually carries the backdated lump. PURE
 * (DOM callers pass `getPeriods()` + `awardFromForYear(label)`), so it is unit-testable. Extracted
 * v18.13 after an award-date MOVE (the 3.6% award, 31 Jul → 28 Aug) left a stale saved paid-in
 * pinning the lump to the old payslip — this locks the derivation so a future date move is caught by
 * a test, not by a member noticing the "green box" on the wrong payslip. Returns null for an
 * undecided award (no date) or when no period qualifies.
 * @param {Array<{num:number, payday:Date}>} periods  - ascending by payday, as getPeriods() returns
 * @param {Date|null|undefined} awardFrom
 * @returns {number|null}
 */
export function paidInPeriodNum(periods, awardFrom) {
  if (!awardFrom) return null;
  const p = periods.find(/** @param {{num:number, payday:Date}} x */ x => x.payday >= awardFrom);
  return p ? p.num : null;
}

// ── THE AWARD WINDOW ──────────────────────────────────────────────────────────

/**
 * The payslips an award's back pay covers — the ONE definition: the award year's payslips, from its first,
 * paid BEFORE the award was applied (a decided award's `londonAllowFrom`; undecided → the whole year), none
 * after `capNum`. The cap is the CALLER's: the card stops before the lump's payslip and at today's
 * (`calcBackPay`); `awardGrade` at today's; the premium's lump split at none.
 * @param {Array<{num:number, payday:Date}>} periods  - getPeriods()
 * @param {{label:string, first:number, last:number}|null|undefined} awardTy - a TAX_YEARS entry
 * @param {{ capNum?: number, awardFrom?: Date|null }} [opts]
 *   capNum — the last payslip number that may count (Infinity: no cap); awardFrom — the date the
 *   award was applied, `awardFromForYear(awardTy.label)` when omitted
 * @returns {any[]}
 */
export function awardWindow(periods, awardTy, { capNum = Infinity, awardFrom = awardFromForYear(awardTy?.label ?? '') } = {}) {
  if (!awardTy) return [];
  return periodsInTaxYear(awardTy, periods)
    .filter(p => p.num <= capNum && !(awardFrom && p.payday >= awardFrom));
}

/**
 * 1 April of an award tax year — the date Chiltern backdates a pay award TO.
 *
 * Noon, deliberately: every period date in this app is noon (inherited from `ANCHOR_DATE`),
 * so a noon-to-noon subtraction is a whole number of days regardless of British Summer Time. A
 * midnight date here would make the day count off by a fraction across the March DST change, which
 * is exactly the period this is used on.
 *
 * @param {{label: string}} awardTy a TAX_YEARS entry — '2026/27' → 1 Apr 2026
 * @returns {Date|null}
 */
export function _awardBackdateDate(awardTy) {
  const year = parseInt(String(awardTy?.label || '').slice(0, 4), 10);
  return Number.isFinite(year) ? new Date(year, 3, 1, 12, 0, 0) : null;
}

/**
 * How much of a period's SHIFT WINDOW falls on or after the award's backdate — 0…1.
 * WHY: the first period of a tax year is mostly MARCH shifts, and counting it whole made the app 19% high
 * against the real 28 Aug 2026 payslip (VAL-PAY-001: £977.69 vs £821.68; that period has only 4 days in
 * scope).
 * THE EVIDENCE: the London uplift (flat £9.94 a period, no hours) isolates the window — 4/28 + 4 × £9.94 =
 * £41.18, the payslip's arrears to the penny; basic agrees within 0.5%, the residual being payroll's daily
 * rounding.
 * NOT DONE: premiums are scaled too, though payroll paid that part-week's in full — hours are stored per
 * PERIOD, so a weekly split would be invented precision (a few pounds, stated as an estimate). And it
 * MULTIPLIES with a joiner's pro-rate where the exact answer is the shorter suffix: unreachable today
 * (earliest start 20 Apr 2026); fix it if a March joiner appears, not before.
 * @param {{start?: Date, cutoff?: Date}} p a period from getPeriods()
 * @param {Date|null} backdatedFrom
 * @param {number} [periodDays]
 * @returns {number} 0 (wholly before the award) … 1 (wholly inside it)
 */
export function awardWindowFactor(p, backdatedFrom, periodDays = PERIOD_CONFIG.PERIOD_DAYS) {
  // No backdate in hand → change nothing. Failing towards the OLD behaviour keeps a missing or
  // malformed tax-year label from silently zeroing somebody's whole lump.
  if (!p?.start || !p?.cutoff || !backdatedFrom) return 1;
  if (p.start  >= backdatedFrom) return 1;   // the ordinary case: every period but the first
  if (p.cutoff <  backdatedFrom) return 0;   // wholly before the award — owes nothing
  const DAY  = 86400000;
  const days = Math.round((p.cutoff.getTime() - backdatedFrom.getTime()) / DAY) + 1;  // inclusive
  return Math.max(0, Math.min(1, days / periodDays));
}

// ── ONE PERIOD'S ARREARS ──────────────────────────────────────────────────────

/**
 * PURE per-period back-pay arithmetic (unit-tested in paycalc-periods.test.mjs; calcBackPay maps DOM/storage
 * to these numbers). Mirrors calculate()'s capping: Saturday hours cap at contracted, bank-holiday at the
 * remaining normal hours.
 * PRECONDITION: rateDiff/londonDiff are ≥ 0 (calcBackPay zeroes an invalid pair).
 * backPay = contracted basic diff + premium-bucket diffs + peer diff + pro-rated London diff.
 * varPay  = the HPP-accruing portion — premium buckets only (as _varPayForPeriod).
 * @param {{ effContr: number, proRateFactor: number, peer?: number, rateDiff: number, londonDiff: number,
 *           windowFactor?: number,
 *           hours: { satHrs?: number, bhHrs?: number, bhOtHrs?: number, otHrs?: number,
 *                    rdwHrs?: number, sunHrs?: number, boxHrs?: number } }} i
 * @returns {{ backPay: number, varPay: number }}
 */
export function _accrueBackPayPeriod(i) {
  const { satHrs = 0, bhHrs = 0, bhOtHrs = 0, otHrs = 0, rdwHrs = 0, sunHrs = 0, boxHrs = 0 } = i.hours || {};
  const { satCapped, bhCapped } = capHours({ effContr: i.effContr, satHrs, bhHrs });
  const premium =
    satCapped * i.rateDiff * (RATE_125 - 1) +
    bhCapped  * i.rateDiff * (RATE_125 - 1) +
    bhOtHrs   * i.rateDiff * RATE_125       +
    otHrs     * i.rateDiff * RATE_125       +
    rdwHrs    * i.rateDiff * RATE_125       +
    sunHrs    * i.rateDiff * RATE_150       +
    boxHrs    * i.rateDiff * RATE_300;
  const londonPart = i.londonDiff * i.proRateFactor;
  // The AWARD WINDOW scales the whole period (v21.79) — see awardWindowFactor. Defaults to 1, so a
  // caller that does not pass it behaves exactly as before.
  const w = i.windowFactor == null ? 1 : i.windowFactor;
  return {
    // backPay = the whole lump (basic + premium + peer + London arrears are all owed).
    // varPay = the HPP-ACCRUING portion only — premiums, NOT London (London doesn't accrue HPP;
    // see paycalc-hpp-reads.js _varPayForPeriod). Back pay is not fed into HPP (invariant 5); it is
    // kept correct so a future re-wire can't reintroduce the London-in-HPP bug.
    backPay: (i.effContr * i.rateDiff + premium + (i.peer || 0) * 2 * i.rateDiff + londonPart) * w,
    varPay:  premium * w,
  };
}

// ── THE LUMP'S NON-PREMIUM SHARE ──────────────────────────────────────────────

/**
 * The share of a decided award's lump that is NOT premium pay — basic arrears on contracted hours and peer
 * days, and London arrears, each scaled by the window, every rate from the RECORD (owner, 10 Nov 2026). The
 * HPP rough estimate takes 7.69% of the premium pay inside Taxable Pay, which then includes the lump; this is
 * what comes out. Summed from penny-rounded rows as the card sums them, so with no premium pay it equals the
 * card's lump to the penny.
 * Null when a needed rate is not on record (CES 2025/26's old rate): never guessed (invariant 1); the caller
 * says the estimate may include it.
 * @param {{ window: any[], auth: Record<string, number|null>, backdate: Date|null,
 *           effContr: (p: any) => number, proRateFactor: (p: any) => number, peerDays: (p: any) => number }} a
 *   `window` — the award's own payslips paid before it was applied; `auth` — resolveAuthoritativeRates.
 * @returns {number|null}
 */
export function awardLumpNonPremium({ window, auth, backdate, effContr, proRateFactor, peerDays }) {
  if (!allRatesOnRecord(auth)) return null;
  const rateDiff   = /** @type {number} */ (auth.newRateInput) - /** @type {number} */ (auth.oldRate);
  const londonDiff = /** @type {number} */ (auth.newLondon) - /** @type {number} */ (auth.oldLondon);
  if (!(rateDiff >= 0) || !(londonDiff >= 0)) return null;   // _accrueBackPayPeriod's precondition
  let sum = 0;
  for (const p of window) {
    const { backPay } = _accrueBackPayPeriod({
      effContr: effContr(p), proRateFactor: proRateFactor(p), peer: peerDays(p),
      rateDiff, londonDiff, windowFactor: awardWindowFactor(p, backdate), hours: {},
    });
    if (backPay > 0) sum += Math.round(backPay * 100) / 100;
  }
  return sum;
}
