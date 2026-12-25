// @ts-check
/**
 * paycalc-backpay-accrual.js — what a pay award owes, period by period. PURE: no DOM, no storage.
 *
 * Not the card (paycalc-backpay.js) or which figure sits in which box (paycalc-backpay-state.js). Its own module
 * because the HPP rough estimate needs `awardLumpNonPremium` (owner decision) and paycalc-backpay.js already
 * imports the premium's reads: a cycle otherwise.
 */

import { RATE_125, RATE_150, RATE_300, capHours, awardFromForYear } from './paycalc-calc.js';
import { periodsInTaxYear } from './paycalc-hpp-schedule.js';
import { CONFIG as PERIOD_CONFIG } from './paycalc-periods.js';
import { allRatesOnRecord } from './paycalc-backpay-state.js';
import { isDataEmpty } from './paycalc-format.js';
/** @typedef {import('./paycalc-periods.js').Period} Period */

/**
 * The payslip a DECIDED award's lump lands on: the FIRST period whose payday is on or after the date the award was
 * applied. Null for an undecided award, or when no period qualifies. Callers pass `awardFromForYear(label)`.
 * @param {Array<{num:number, payday:Date}>} periods  - ascending by payday, as getPeriods() returns
 * @param {Date|null|undefined} awardFrom
 * @returns {number|null}
 */
export function paidInPeriodNum(periods, awardFrom) {
  if (!awardFrom) return null;
  const p = periods.find(/** @param {{num:number, payday:Date}} x */ x => x.payday >= awardFrom);
  return p ? p.num : null;
}

/**
 * The payslips an award's back pay covers — the ONE definition: the award year's payslips paid BEFORE the award was
 * applied (undecided → the whole year), none after `capNum`. The cap is the CALLER's: the card stops before the
 * lump's payslip and at today's; `awardGrade` at today's; the premium's lump split has none.
 * @param {Array<{num:number, payday:Date}>} periods  - getPeriods()
 * @param {{label:string, first:number, last:number}|null|undefined} awardTy - a TAX_YEARS entry
 * @param {{ capNum?: number, awardFrom?: Date|null }} [opts]
 *   capNum — the last payslip number that may count; awardFrom — the date the award was applied
 * @returns {any[]}
 */
export function awardWindow(periods, awardTy, { capNum = Infinity, awardFrom = awardFromForYear(awardTy?.label ?? '') } = {}) {
  if (!awardTy) return [];
  return periodsInTaxYear(awardTy, periods)
    .filter(p => p.num <= capNum && !(awardFrom && p.payday >= awardFrom));
}

/**
 * 1 April of an award tax year, the date Chiltern backdates a pay award TO. Noon, like every period date here, so a
 * subtraction is a whole number of days; midnight would be out by a fraction across the March clock change.
 *
 * @param {{label: string}} awardTy a TAX_YEARS entry — '2026/27' → 1 Apr 2026
 * @returns {Date|null}
 */
export function _awardBackdateDate(awardTy) {
  const year = parseInt(String(awardTy?.label || '').slice(0, 4), 10);
  return Number.isFinite(year) ? new Date(year, 3, 1, 12, 0, 0) : null;
}

/**
 * How many days of a period's SHIFT WINDOW fall on or after the award's backdate: the count behind
 * `awardWindowFactor` and the "4 days from 1 April" the card's first row says, so the words and the £ agree. Null for
 * a period wholly inside the award or with no backdate; 0 for one wholly before it.
 * @param {{start?: Date, cutoff?: Date}} p a period from getPeriods()
 * @param {Date|null} backdatedFrom
 * @param {number} [periodDays]
 * @returns {number|null}
 */
export function awardWindowDays(p, backdatedFrom, periodDays = PERIOD_CONFIG.PERIOD_DAYS) {
  if (!p?.start || !p?.cutoff || !backdatedFrom) return null;
  if (p.start  >= backdatedFrom) return null;   // every period but the first
  if (p.cutoff <  backdatedFrom) return 0;      // wholly before the award
  const DAY  = 86400000;
  const days = Math.round((p.cutoff.getTime() - backdatedFrom.getTime()) / DAY) + 1;  // inclusive
  return Math.max(0, Math.min(periodDays, days));
}

/**
 * How much of a period's SHIFT WINDOW falls on or after the award's backdate, 0…1.
 * WHY: the first period of a tax year is mostly MARCH shifts, and counting it whole ran 19% high against a real
 * payslip (VAL-PAY-001). THE EVIDENCE is the London arrears, a flat sum with no hours in it: 4/28 + 4 whole periods of
 * the uplift matches that payslip to the penny; basic agrees within 0.5%, payroll's daily rounding.
 * NOT DONE: premiums are scaled too, though payroll paid that part-week's in full, because hours are stored per
 * PERIOD and a weekly split would be invented precision. And it MULTIPLIES with a joiner's pro-rate where the exact
 * answer is the shorter of the two: unreachable while no member starts in March; fix it if one does, not before.
 * @param {{start?: Date, cutoff?: Date}} p a period from getPeriods()
 * @param {Date|null} backdatedFrom
 * @param {number} [periodDays]
 * @returns {number} 0 (wholly before the award) … 1 (wholly inside it)
 */
export function awardWindowFactor(p, backdatedFrom, periodDays = PERIOD_CONFIG.PERIOD_DAYS) {
  // No backdate → a whole period: a malformed tax-year label must not silently zero somebody's lump.
  const days = awardWindowDays(p, backdatedFrom, periodDays);
  return days == null ? 1 : Math.max(0, Math.min(1, days / periodDays));
}

/**
 * One period's arrears. Mirrors calculate()'s capping: Saturday hours cap at contracted, bank-holiday at the
 * remaining normal hours. PRECONDITION: rateDiff and londonDiff are ≥ 0.
 * backPay = contracted basic + premium buckets + peer + pro-rated London, all at the difference.
 * varPay  = premium buckets ONLY: London does not accrue HPP. Back pay is not fed into HPP (invariant 5); this is kept
 * correct so a re-wire can't put London into it.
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
  const w = i.windowFactor == null ? 1 : i.windowFactor;
  return {
    backPay: (i.effContr * i.rateDiff + premium + (i.peer || 0) * 2 * i.rateDiff + londonPart) * w,
    varPay:  premium * w,
  };
}

/**
 * @typedef {{ p: Period, amount: number, days: number|null }} BackPayRow
 *   One payslip's arrears, penny-rounded; `days` is the first period's count from 1 April, null for a whole period.
 * @typedef {{ rows: BackPayRow[], total: number, inWindow: number, employed: number, entered: number,
 *   missing: Date[], skipped: Date[], unread: number, unpriced: number }} BackPayAccrual
 *   `employed` — the window's payslips the member was employed for; `entered` — those with hours saved; `missing` —
 *   the paydays of those with none, counted at the basic-rate arrears only; `skipped` — the paydays left out because
 *   their saved hours could not be read or priced, `unread` of them intact in storage; `unpriced` — payslips worked
 *   under a role with no rates, which are in none of the counts above.
 */

/**
 * THE ONE ACCRUAL of an award's back pay over its window (invariant 14): the card's lump and the estimate kept beside
 * a typed payslip figure are both this. The caller hands in the readers; nothing here touches the page or storage.
 *
 * Every payslip in the window counts, even one never opened: a contracted week is owed the rise whether worked or on
 * leave (owner decision). One with no hours saved accrues the contracted part and London only, and is NAMED in
 * `missing`, unless it is from before a joiner started or not yet PAID at `now` (its hours cannot all be in). One
 * whose hours cannot be read is NAMED in `skipped`, never dropped silently. One with a day under a role with no rates is
 * owed nothing this can work out (invariant 13), so it is left out and counted.
 * @param {{ window: Period[], rateDiff: number, londonDiff: number, backdate: Date|null,
 *   read: (p: Period) => { data?: any, error?: boolean, unread?: boolean },
 *   priced: (p: Period) => boolean, effContr: (p: Period) => number, proRateFactor: (p: Period) => number,
 *   hours: (p: Period, d: any) => any, now?: Date }} a
 * @returns {BackPayAccrual}
 */
export function accrueAwardWindow({ window, rateDiff, londonDiff, backdate, read, priced, effContr, proRateFactor, hours, now = new Date() }) {
  /** @type {BackPayAccrual} */
  const out = { rows: [], total: 0, inWindow: 0, employed: 0, entered: 0, missing: [], skipped: [], unread: 0, unpriced: 0 };
  for (const p of window) {
    if (!priced(p)) { out.unpriced++; continue; }
    try {
      out.inWindow++;
      if (proRateFactor(p) > 0) out.employed++;
      const parsed = read(p);
      if (parsed.error) {
        out.skipped.push(p.payday);
        if (parsed.unread) out.unread++;
        console.warn('[PayCalc] Back-pay unreadable period', p.num);
        continue;
      }
      const d = parsed.data || {};
      if (proRateFactor(p) !== 0) {
        if (parsed.data && !isDataEmpty(d)) out.entered++; else if (p.payday <= now) out.missing.push(p.payday);
      }
      const { backPay } = _accrueBackPayPeriod({
        effContr: effContr(p), proRateFactor: proRateFactor(p),
        // Only the first period of the window is a fraction (invariant 14).
        windowFactor: awardWindowFactor(p, backdate),
        // A NUMBER: a backup made elsewhere can hold text, and a NaN row would be dropped below with no warning.
        peer: Number(d.peer) || 0,
        rateDiff, londonDiff, hours: hours(p, d),
      });
      if (backPay > 0) {
        // The PENNY-ROUNDED row is summed, so the printed rows always add up to the total.
        const amount = Math.round(backPay * 100) / 100;
        out.total += amount;
        out.rows.push({ p, amount, days: awardWindowDays(p, backdate) });
      }
    } catch (e) {
      // One period must not abort the lump, nor be dropped silently. It was READ, so its hours are intact.
      out.skipped.push(p.payday);
      out.unread++;
      console.warn('[PayCalc] Back-pay skipped period', p.num, e);
    }
  }
  return out;
}

/**
 * The share of a decided award's lump that is NOT premium pay: arrears on contracted hours, peer days and London,
 * scaled by the window, every rate from the RECORD (owner decision). The HPP rough estimate takes 7.69% of the
 * premium pay inside Taxable Pay, which then includes the lump; this is what comes out. Summed from penny-rounded
 * rows as the card's are, so with no premium pay it equals the card's lump.
 * Null when a needed rate is not on record: never guessed (invariant 1); the caller says the estimate may include it.
 * @param {{ window: any[], auth: Record<string, number|null>, backdate: Date|null,
 *           effContr: (p: any) => number, proRateFactor: (p: any) => number, peerDays: (p: any) => number }} a
 *   `window` — the award's payslips paid before it was applied; `auth` — resolveAuthoritativeRates.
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
