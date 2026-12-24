// @ts-check
/**
 * paycalc-hpp-reads.js — what a tax year's Holiday Pay Premium IS on record, and the arithmetic that accrues it
 * (paycalc.md invariants 6 and 7). No DOM, and nothing here writes.
 *
 * Does NOT own the card, or when a figure is stored or deleted (paycalc-hpp.js, paycalc-hpp-confirm.js), or which
 * payslip carries a year's premium (paycalc-hpp-schedule.js, invariant 4). Apart from the card so the back-pay card,
 * the year so far and the January notice can read it, and every WRITE stays where the unread holds are.
 */

import { HPP_FRACTION, RATE_125, RATE_150, RATE_300, capHours } from './paycalc-calc.js';
import { CONFIG, getPeriods, hasBankHoliday, hasBoxingDay, payslipMayBeInHand } from './paycalc-periods.js';
import { getLoggedMember, settledRateFor, getEffectiveContr, getProRateFactor, joinerDefaultPension, isPensionOptedOut, isPeriodPriced } from './paycalc-settings.js';
import { lsGet, lsGetChecked } from './ls.js';
import { readSavedPeriod, hppEstKey, hppActualKey, hppIncKey, hppModeKey, ytdPayKey, ytdSrcKey, readPayslipActuals, isActualsDev } from './paycalc-migrations.js';
import { formatISO } from './date-format.js';
import { parseSmartFloatOrNull } from './number-utils.js';
import { hppTaxYearForPayslip, periodsInTaxYear } from './paycalc-hpp-schedule.js';

// From paycalc-format.js, never re-exported here: the fill-year module needs it without this import chain.
import { isDataEmpty } from './paycalc-format.js';
/** @typedef {import('./paycalc-calc.js').TaxYear} TaxYear */
/** @typedef {import('./paycalc-periods.js').Period} Period */

/**
 * Which HPP figure applies for a tax year's January payslip: a CONFIRMED actual, EVEN £0 (a year of absence), always
 * wins over the running estimate; none falls back to the estimate. Negatives clamp to 0. Stored text that is not a
 * figure confirms nothing: read as £0 it would take the estimate out of the payslip. PURE; the single source of this
 * rule for the take-home and the card.
 * @param {string|null|undefined} actualRaw - raw stored actual ('' / null = not confirmed)
 * @param {string|null|undefined} estRaw    - raw stored estimate
 * @returns {{ amount: number, isEstimate: boolean, hasActual: boolean }}
 */
export function resolveHppForPeriod(actualRaw, estRaw) {
  const actual = parseSmartFloatOrNull(actualRaw);
  if (actual != null) return { amount: Math.max(0, actual), isEstimate: false, hasActual: true };
  const est = Math.max(0, parseFloat(String(estRaw ?? '')) || 0);
  return { amount: est, isEstimate: est > 0, hasActual: false };
}

/** The premium payslip `p` carries (invariant 4): confirmed figure, estimate and opt-in tick, read CHECKED, or a
 *  refused read would silently price the take-home on the estimate or on no premium. `ok: false` is unread.
 *  @param {Period|null|undefined} p
 *  @returns {{ ok: boolean, ty: any, amount: number, isEstimate: boolean, hasActual: boolean, included: boolean }} */
export function readPayslipHpp(p) {
  const ty = hppTaxYearForPayslip(p, getPeriods(), CONFIG.TAX_YEARS);
  if (!ty) return { ok: true, ty: null, amount: 0, isEstimate: false, hasActual: false, included: false };
  const [actual, est, inc] = [hppActualKey, hppEstKey, hppIncKey].map(key => lsGetChecked(key(ty)));
  return { ok: actual.ok && est.ok && inc.ok, ty, ...resolveHppForPeriod(actual.value, est.value), included: inc.value === '1' };
}

/**
 * Decode a saved period's hour fields into decimal totals. BH and Boxing fields count only in periods with those days:
 * storage can restore a hidden row's value.
 * @param {Period} p - Period object.
 * @param {Record<string, any>} d - Saved period data from localStorage.
 */
export function _decodeHours(p, d) {
  // AS A NUMBER: a backup made elsewhere can hold "5", and `"5" + 0.5` is "50.5". Text that is not a figure is 0.
  const n = (/** @type {unknown} */ v) => Number(v) || 0;
  return {
    satHrs:  n(d.satH)  + n(d.satM)  / 60,
    bhHrs:   hasBankHoliday(p) ? (n(d.bhH)   + n(d.bhM)   / 60) : 0,
    bhOtHrs: hasBankHoliday(p) ? (n(d.bhOtH) + n(d.bhOtM) / 60) : 0,
    otHrs:   n(d.otH)   + n(d.otM)   / 60,
    rdwHrs:  n(d.rdwH)  + n(d.rdwM)  / 60,
    sunHrs:  n(d.sunH)  + n(d.sunM)  / 60,
    boxHrs:  hasBoxingDay(p)  ? (n(d.boxH)  + n(d.boxM)  / 60) : 0,
  };
}

/**
 * The pension a SAVED payslip is priced with, the one rule for every reader, matching calculate(): nothing inside an
 * opt-out spell; the payslip's own figure when it reads as one, floored at £0 because a negative would add untaxed
 * headroom; otherwise the period default, scaled for a joining period.
 * @param {Period|null|undefined} p @param {Record<string, any>|null} d - the saved payslip, or null @param {number} factor - getProRateFactor(p)
 * @returns {number}
 */
export function savedPeriodPension(p, d, factor) {
  if (isPensionOptedOut(p)) return 0;
  const own = d && d.pension != null ? parseSmartFloatOrNull(String(d.pension)) : null;
  return own != null ? Math.max(0, own) : joinerDefaultPension(p, factor);
}

/**
 * Variable (extra) pay for one period from saved data: the pay that ACCRUES HPP. Includes overtime, RDW, Sunday, Boxing
 * Day, the Saturday uplift and the bank-holiday premium. NOT London Allowance, peer training, basic pay, expenses or
 * bonuses. Hours are capped as calculate() caps them, so nothing outside that period's gross contributes.
 *
 * London Allowance is a FIXED allowance paid EVERY period, on leave too, so it needs no holiday premium (invariant 6,
 * owner-confirmed).
 * @param {Period} p - Period object.
 * @param {Record<string, any>} d - Saved period data.
 * @param {number} rate - Hourly rate.
 */
export function _varPayForPeriod(p, d, rate) {
  // NOT shared with back pay's `_accrueBackPayPeriod`: the two multiply in a different order, and one order for both
  // can move an exact half-penny.
  const r125      = rate * RATE_125, r150 = rate * RATE_150, r300 = rate * RATE_300;
  const { satHrs, bhHrs, bhOtHrs, otHrs, rdwHrs, sunHrs, boxHrs } = _decodeHours(p, d);
  const { satCapped, bhCapped } = capHours({ effContr: getEffectiveContr(p), satHrs, bhHrs });
  return satCapped * (rate * (RATE_125 - 1)) +
         bhCapped  * (rate * (RATE_125 - 1)) +
         bhOtHrs   * r125                    +
         otHrs     * r125          +
         rdwHrs    * r125          +
         sunHrs    * r150          +
         boxHrs    * r300;
}

/**
 * A tax year's saved amount source, read TOTALLY. Nothing stored, or nothing usable, is "no saved choice" (`mode:
 * null`); `damaged` says something WAS stored that could not be read. A value of another shape (a backup made
 * elsewhere) must not throw during start-up. A read storage REFUSED is `damaged` too: taken for "no saved choice", the
 * hours estimate would be stored over the figure the member typed.
 * @param {TaxYear} ty
 * @returns {{ mode: 'hours'|'ytd'|'exact'|null, exact: string, damaged: boolean }}
 */
export function readHppState(ty) {
  const read = ty ? lsGetChecked(hppModeKey(ty)) : { ok: true, value: null };
  if (!read.ok) return { mode: null, exact: '', damaged: true };
  const raw = read.value;
  if (raw == null || raw === '') return { mode: null, exact: '', damaged: false };
  /** @type {any} */ let s;
  try { s = JSON.parse(raw); } catch { s = undefined; }
  if (!s || typeof s !== 'object' || Array.isArray(s)) return { mode: null, exact: '', damaged: true };
  const mode = s.mode === 'hours' || s.mode === 'ytd' || s.mode === 'exact' ? s.mode : null;
  const exact = typeof s.exact === 'string' ? s.exact
    : (typeof s.exact === 'number' && Number.isFinite(s.exact)) ? String(s.exact) : '';
  return { mode, exact, damaged: false };
}

/**
 * The 'from my payslips' estimate, run in EVERY mode: it feeds the per-radio figures too. NO side effects.
 *
 * Rate: THIS tax year's settled rate, deliberately NOT the live #hourlyRate field, which shows the PRE-AWARD rate on a
 * pre-award period, so the whole-year estimate would shift with the period viewed.
 *
 * @param {TaxYear} ty @param {any[]} allPeriods
 * @returns {{ hpp: number, totalVar: number, pCount: number, usingActuals: boolean, extraShifts: boolean,
 *             paidCount: number, skipped: number[], unread: number, total: number, missingPaid: Date[] }}
 */
export function _hoursEstimate(ty, allPeriods) {
  // Not periods ENTIRELY before a joiner's start (getProRateFactor 0), nor payslips under a role with no rates.
  const periods = periodsInTaxYear(ty, allPeriods)
    .filter(/** @param {Period} p */ p => getProRateFactor(p) !== 0 && isPeriodPriced(p));

  let totalVar     = 0;
  let pCount       = 0;
  let paidCount    = 0;   // entered periods whose payday has passed
  let usingActuals = false;
  let extraShifts  = false;   // any overtime or RDW but a Sunday's: a calendar fill may have had none to give
  const skipped = /** @type {number[]} */ ([]);   // periods that couldn't be read: surfaced, never dropped silently
  let unread = 0;   // of those, the reads storage refused: their entries are intact
  // Paid payslips with NO saved hours, named on the card. A future payslip isn't "missing".
  const missingPaid = /** @type {Date[]} */ ([]);
  const _now = new Date();
  // Device-local payslip actuals (developer account only, never served) replace the entered-hours estimate.
  const _actuals = isActualsDev(getLoggedMember()) ? readPayslipActuals() : null;

  periods.forEach(/** @param {Period} p */ p => {
    try {
      const _hppActual = _actuals?.[formatISO(p.payday)];
      // A NUMBER only: a pasted "100" would sum as text. Anything else is no actual.
      if (typeof _hppActual?.varPay === 'number' && Number.isFinite(_hppActual.varPay)) {
        totalVar += _hppActual.varPay;
        pCount++;
        if (p.payday <= _now) paidCount++;
        usingActuals = true;
        return;
      }

      const parsed = readSavedPeriod(p.num);
      if (parsed.error) { skipped.push(p.num); if (parsed.unread) unread++; console.warn('[PayCalc] HPP unreadable period', p.num); return; }
      if (!parsed.data || isDataEmpty(parsed.data)) {
        if (p.payday <= _now) missingPaid.push(p.payday);
        return;
      }
      pCount++;
      if (p.payday <= _now) paidCount++;
      const { otHrs, rdwHrs, bhOtHrs } = _decodeHours(p, parsed.data);
      if (otHrs > 0 || rdwHrs > 0 || bhOtHrs > 0) extraShifts = true;
      // At ITS settled rate: the grades it was worked under, weighted by their days.
      totalVar += _varPayForPeriod(p, parsed.data, /** @type {number} */ (settledRateFor(p, ty)));
    } catch (e) {
      // Must not abort the whole estimate, but dropped silently it would under-state the premium.
      skipped.push(p.num);
      console.warn('[PayCalc] HPP skipped period', p.num, e);
    }
  });

  return { hpp: totalVar * HPP_FRACTION, totalVar, pCount, paidCount, usingActuals, extraShifts, skipped, unread, total: periods.length, missingPaid };
}

/**
 * What an ESTIMATE of a year's premium is stored as: its 2dp figure, or null when it rounds to nothing, meaning "store
 * nothing" (an older figure's fate is `keepYearFigure`'s). ONE test for "is there a premium", for every writer.
 * @param {number} hpp @returns {string|null}
 */
export function estimateToStore(hpp) {
  return Math.round(hpp * 100) > 0 ? hpp.toFixed(2) : null;
}

/**
 * What a confirmed premium, as typed, is STORED as: a clean 2dp figure, never the text verbatim ("1,200" reads back
 * through parseFloat as 1). Null for blank or not a figure; a typed 0 IS a confirmed figure; a negative floors to 0.
 * @param {string} raw @returns {string|null}
 */
export function priorHppToStore(raw) {
  const v = parseSmartFloatOrNull(raw);
  return v == null ? null : Math.max(0, v).toFixed(2);
}

/**
 * Is a tax year's premium still this member's to estimate? Read by the Pay page's January notice; 'none' or 'done'
 * retires it unseen.
 *  - 'none' — no payslip in the year: its last pay period closed before they started.
 *  - 'done' — a figure the member made: confirmed, typed in, or from the Year to Date pay on the year's LAST payslip
 *    (one from an earlier payslip covers part of the year, the low figure the notice is there to replace).
 *  - 'open' — anything else; an hours estimate from part of the year is no reason to stay quiet.
 * @param {TaxYear} ty  a CONFIG.TAX_YEARS entry @returns {'none'|'done'|'open'}
 */
export function premiumStillToEstimate(ty) {
  const own  = periodsInTaxYear(ty, getPeriods());
  const last = own[own.length - 1];
  if (!last || getProRateFactor(last) === 0) return 'none';
  if (resolveHppForPeriod(lsGet(hppActualKey(ty)), null).hasActual) return 'done';
  const s = readHppState(ty);
  const wholeYear = (parseInt(lsGet(ytdSrcKey(ty)) ?? '', 10) || 0) >= last.num;
  // A stored figure beside an EMPTY "Enter the figure yourself" box was never theirs.
  const src = premiumSource(ty, s);
  const theirs = (src === 'ytd' && wholeYear) || (src === 'exact' && _typedByMember(s));
  return theirs && resolveHppForPeriod(null, lsGet(hppEstKey(ty))).amount > 0 ? 'done' : 'open';
}

/** Is there a figure in a year's "Enter the figure yourself" box, as its saved state holds it?
 *  @param {{ exact: string }} s  `readHppState`'s answer @returns {boolean} */
function _typedByMember(s) {
  return (parseSmartFloatOrNull(s.exact) ?? 0) > 0;
}

/**
 * Where a tax year's premium figure comes from: the member's saved choice, or 'unknown' when it is unreadable. With NO
 * choice it is their payslips ('hours'), except for a year that has ENDED, which wants the source that covers ALL of
 * it: its Year to Date pay ('ytd') while any payslip has no hours and either none has or the Taxable Pay held covers
 * more payslips than have hours. So one payslip filled in later never swaps the figure for that payslip's alone. A
 * payslip that cannot be read keeps 'hours', where the card says so.
 * @param {TaxYear} ty @param {ReturnType<typeof readHppState>} [s] @param {ReturnType<typeof _hoursEstimate>} [hours]
 * @returns {'hours'|'ytd'|'exact'|'unknown'}
 */
export function premiumSource(ty, s = readHppState(ty), hours = undefined) {
  if (s.damaged) return 'unknown';
  if (s.mode) return s.mode;
  const last = periodsInTaxYear(ty, getPeriods()).pop();
  if (!last || !payslipMayBeInHand(last)) return 'hours';
  const h = hours ?? _hoursEstimate(ty, getPeriods());
  if (h.skipped.length > 0 || h.pCount >= h.total) return 'hours';
  return h.pCount === 0 || _payHeldFor(ty) > h.pCount ? 'ytd' : 'hours';
}

/** How many of the year's payslips the Taxable Pay on record covers: those up to the one it was read off, or none where
 *  that is not known. @param {TaxYear} ty @returns {number} */
function _payHeldFor(ty) {
  if (!((parseSmartFloatOrNull(lsGet(ytdPayKey(ty)) ?? '') ?? 0) > 0)) return 0;
  const from = parseInt(lsGet(ytdSrcKey(ty)) ?? '', 10) || 0;
  return periodsInTaxYear(ty, getPeriods()).filter(p => p.num <= from).length;
}
