// @ts-check
/**
 * paycalc-hpp-reads.js — what a tax year's Holiday Pay Premium IS on record, and the arithmetic that
 *   accrues it. No DOM: storage reads and sums only, and nothing here writes.
 *
 * Owns: the variable-pay formula (_decodeHours, _varPayForPeriod — paycalc.md invariants 6 and 7), the
 *   pension a saved payslip is priced with (savedPeriodPension), the "from my payslips" estimate
 *   (_hoursEstimate), which premium a January payslip carries (resolveHppForPeriod, readPayslipHpp — read
 *   CHECKED, paycalc-unread.js rule 1), a year's saved amount source (readHppState, premiumSource,
 *   _typedByMember), what an estimate and a confirmed prior-year figure are stored AS (estimateToStore,
 *   priorHppToStore), and whether a
 *   year's premium is still the member's to estimate (premiumStillToEstimate — the January notice's reader).
 * Does NOT own: the card — what it shows, and when a figure is stored or deleted (paycalc-hpp.js →
 *   calcHPP and keepYearFigure; paycalc-hpp-confirm.js), or which payslip carries a year's premium
 *   (paycalc-hpp-schedule.js, invariant 4).
 *
 * WHY IT IS A MODULE OF ITS OWN. The card prices saved payslips through these, and the back-pay card, the year so far
 * and the January notice read them without it. Holding them apart keeps the import graph a tree, and keeps every
 * WRITE in the card's own modules, where the unread holds are.
 */

import { HPP_FRACTION, RATE_125, RATE_150, RATE_300, capHours } from './paycalc-calc.js';
import { CONFIG, getPeriods, hasBankHoliday, hasBoxingDay, payslipMayBeInHand } from './paycalc-periods.js';
import { getLoggedMember, settledRateFor, getEffectiveContr, getProRateFactor, joinerDefaultPension, isPensionOptedOut, isPeriodPriced } from './paycalc-settings.js';
import { lsGet, lsGetChecked } from './ls.js';
import { readSavedPeriod, hppEstKey, hppActualKey, hppIncKey, hppModeKey, ytdPayKey, ytdSrcKey, readPayslipActuals, isActualsDev } from './paycalc-migrations.js';
import { formatISO } from './date-format.js';
import { parseSmartFloatOrNull } from './number-utils.js';
import { hppTaxYearForPayslip, periodsInTaxYear } from './paycalc-hpp-schedule.js';

// isDataEmpty (no hours or special flags entered) lives in paycalc-format.js — the fill-year module
// needs it without this import chain — and every caller imports it from there.
import { isDataEmpty } from './paycalc-format.js';
/** @typedef {import('./paycalc-calc.js').TaxYear} TaxYear */
/** @typedef {import('./paycalc-periods.js').Period} Period */

/**
 * Resolve which HPP figure applies for a tax year's January payslip: a CONFIRMED actual —
 * present in storage, EVEN £0 (a genuine £0 after a year of absence) — always wins over the running
 * estimate. Absence of the actual (never entered / cleared) falls back to the estimate. Negatives
 * clamp to 0 (a payslip HPP can't be negative). Stored text that is not a figure confirms nothing —
 * read as a confirmed £0 it would take the estimate out of the January payslip. PURE — the single source of the
 * "actual beats estimate" rule, shared by the January take-home add (`readPayslipHpp`, read by paycalc-price-and-paint.js) and
 * the card (paycalc-hpp.js).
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

/** The premium payslip `p` carries (invariant 4) — confirmed figure, estimate, opt-in tick — read CHECKED
 *  (paycalc-unread.js rule 1): unchecked, a refused confirmed figure priced the take-home on the estimate,
 *  and a refused estimate or tick on no premium, unsaid. `ok: false` is unread. @param {Period|null|undefined} p
 *  @returns {{ ok: boolean, ty: any, amount: number, isEstimate: boolean, hasActual: boolean, included: boolean }} */
export function readPayslipHpp(p) {
  const ty = hppTaxYearForPayslip(p, getPeriods(), CONFIG.TAX_YEARS);
  if (!ty) return { ok: true, ty: null, amount: 0, isEstimate: false, hasActual: false, included: false };
  const [actual, est, inc] = [hppActualKey, hppEstKey, hppIncKey].map(key => lsGetChecked(key(ty)));
  return { ok: actual.ok && est.ok && inc.ok, ty, ...resolveHppForPeriod(actual.value, est.value), included: inc.value === '1' };
}

/**
 * Decode stored hour fields from a period data object into decimal totals.
 * Guards BH/Boxing fields against periods without those days — storage can restore a hidden row's value.
 * Exported for paycalc-backpay.js.
 * @param {Period} p - Period object.
 * @param {Record<string, any>} d - Saved period data from localStorage.
 */
export function _decodeHours(p, d) {
  // Read every field AS A NUMBER: a backup made elsewhere can hold "5", and `"5" + 0.5` is "50.5"
  // (fifty hours of overtime where the form showed five). Text that is not a figure is 0.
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
 * The pension a SAVED payslip is priced with — the one rule for every reader of a saved payslip (the
 * year block and the rough Year to Date premium), matching what calculate() does with the pension
 * box: nothing inside an opt-out spell; the payslip's own figure when it reads as one, floored at £0
 * because a negative would add untaxed headroom; otherwise the period default, scaled for a joining period.
 * @param {Period|null|undefined} p @param {Record<string, any>|null} d - the saved payslip, or null @param {number} factor - getProRateFactor(p)
 * @returns {number}
 */
export function savedPeriodPension(p, d, factor) {
  if (isPensionOptedOut(p)) return 0;
  const own = d && d.pension != null ? parseSmartFloatOrNull(String(d.pension)) : null;
  return own != null ? Math.max(0, own) : joinerDefaultPension(p, factor);
}

// bhCapped mirrors calculate(): when all contracted hours are Saturday, bhCapped = 0
// and the BH premium must not contribute to HPP (it wasn't in that period's gross).
/**
 * Compute variable (extra) pay for one period from saved data — the pay that ACCRUES HPP.
 * Used by calcHPP (through _hoursEstimate) and keepYearFigure. Back pay prices its own
 * `varPay` in `_accrueBackPayPeriod` (paycalc-backpay-accrual.js), which mirrors this one.
 * Includes: OT, RDW, Sunday, Boxing Day, Saturday uplift, bank-holiday premium.
 * Does NOT include: London Allowance, peer training, basic pay, expenses, bonuses.
 *
 * London Allowance is a FIXED allowance paid EVERY period — including the periods you are on
 * leave — so it needs no holiday premium and does NOT accrue HPP (.claude/rules/paycalc.md
 * invariant 6, owner-confirmed; a real payslip shows the HPP lump as its own line).
 * @param {Period} p - Period object.
 * @param {Record<string, any>} d - Saved period data.
 * @param {number} rate - Hourly rate.
 */
export function _varPayForPeriod(p, d, rate) {
  // NOT shared with back pay's `_accrueBackPayPeriod`: the two multiply in a different order, and one order for both
  // moved an exact half-penny in about 1 sum in 60 (4 million compared, 22 Dec 2026).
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
 * A tax year's saved amount source, read TOTALLY. Anything that is not a plain object — nothing
 * stored, unreadable text, or JSON that is `null`, a number, a string or an array — is "no saved
 * choice" (`mode: null`), and `damaged` says something WAS stored that could not be read. Only this
 * app writes the blob (`saveHppState`, paycalc-hpp.js — always an object), so a value of another shape came from a
 * backup made elsewhere, and reading `.mode` off it must not throw during start-up. A read storage
 * REFUSED is `damaged` too (paycalc-unread.js): it was "no saved choice", so calcHPP ran in hours mode
 * and stored that estimate over the figure the member had typed themselves.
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
 * The hours-mode ('from my payslips') estimate, run in EVERY mode — it feeds the per-radio figures
 * as well as the hours-mode render. NO side effects: no DOM writes, no persistence (calcHPP's hours
 * path owns those, guarded on `skipped`).
 *
 * Rate: THIS tax year's settled rate — deliberately NOT the live #hourlyRate field, which shows the
 * PRE-AWARD rate on a pre-award period, so the whole-year estimate would SHIFT with the period viewed.
 *
 * @param {TaxYear} ty @param {any[]} allPeriods
 * @returns {{ hpp: number, totalVar: number, pCount: number, usingActuals: boolean, extraShifts: boolean,
 *             paidCount: number, skipped: number[], unread: number, total: number, missingPaid: Date[] }}
 */
export function _hoursEstimate(ty, allPeriods) {
  // Exclude periods ENTIRELY before a mid-year joiner's start (getProRateFactor 0 — never for a
  // noProRate return or a member with no startDate), and payslips under a role with no rates.
  const periods = periodsInTaxYear(ty, allPeriods)
    .filter(/** @param {Period} p */ p => getProRateFactor(p) !== 0 && isPeriodPriced(p));

  let totalVar     = 0;
  let pCount       = 0;
  let paidCount    = 0;   // entered periods whose payday has passed (the "N paid + M upcoming" split)
  let usingActuals = false;
  let extraShifts  = false;   // any overtime or Rest Day Working but a Sunday's: a calendar fill may have had none to give
  const skipped = /** @type {number[]} */ ([]);   // periods whose saved data couldn't be read — surfaced, never dropped silently
  let unread = 0;   // of those, the reads storage refused: their entries are intact (skippedAdvice)
  // Paid payslips with NO saved hours: named on the card so "4 of 13"
  // becomes actionable. Only PAID paydays — a future payslip isn't "missing", it hasn't happened.
  const missingPaid = /** @type {Date[]} */ ([]);
  const _now = new Date();
  // Device-local payslip actuals (developer account only, never served): a period's real varPay
  // replaces the entered-hours estimate — read once here, not per period.
  const _actuals = isActualsDev(getLoggedMember()) ? readPayslipActuals() : null;

  periods.forEach(/** @param {Period} p */ p => {
    try {
      const _hppActual = _actuals?.[formatISO(p.payday)];
      // A NUMBER only: a pasted "100" summed as text ("0" + "100" → "0100") and made the estimate nonsense.
      // Anything else is no actual, and the period is priced from its hours.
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
      // Each payslip at ITS settled rate: the grades it was worked under, weighted by their days.
      totalVar += _varPayForPeriod(p, parsed.data, /** @type {number} */ (settledRateFor(p, ty)));
    } catch (e) {
      // A corrupt saved period must not abort the whole estimate, but dropping it silently would
      // under-state the premium — record it (surfaced by calcHPP) and trace it.
      skipped.push(p.num);
      console.warn('[PayCalc] HPP skipped period', p.num, e);
    }
  });

  return { hpp: totalVar * HPP_FRACTION, totalVar, pCount, paidCount, usingActuals, extraShifts, skipped, unread, total: periods.length, missingPaid };
}

/**
 * What an ESTIMATE of a year's premium (`hppEstKey`) is stored as: its 2dp figure, or null when it rounds to
 * nothing — and a null means "store nothing" (what then becomes of an older figure is `keepYearFigure`'s,
 * paycalc-hpp.js). ONE test for "is there a premium", for every writer — two tests (`> 0` and `Math.round(× 100) > 0`)
 * would store an estimate of £0.004 as "0.00" by one route and not the other. @param {number} hpp @returns {string|null}
 */
export function estimateToStore(hpp) {
  return Math.round(hpp * 100) > 0 ? hpp.toFixed(2) : null;
}

/**
 * What a confirmed prior-year premium, as typed, is STORED as: a clean 2dp figure, or null to clear
 * the confirmation — never the text verbatim ("1,200" reads back through parseFloat as 1). Blank or
 * not a figure clears it; a typed 0 IS a confirmed figure (a year of absence); a negative floors to 0.
 * @param {string} raw @returns {string|null}
 */
export function priorHppToStore(raw) {
  const v = parseSmartFloatOrNull(raw);
  return v == null ? null : Math.max(0, v).toFixed(2);
}

/**
 * Is a tax year's premium still this member's to estimate? The reader of the Pay page's January notice
 * (`hpp_2526`, paycalc-lightboxes.js), asked as it is wired; 'none' or 'done' retires it unseen.
 *  - 'none' — no payslip in the year: its last pay period closed before they started.
 *  - 'done' — a figure the member made: confirmed off the January payslip, typed in, or stored from
 *    the Year to Date pay on the year's LAST payslip — a rough figure from an earlier one covers part
 *    of the year, and is the low figure the notice is there to replace.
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
  // "Typed in" means a figure in the box: a stored figure beside an EMPTY "Enter the figure yourself"
  // box was never theirs (`_typedByMember`).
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
 * choice made it is their payslips ('hours') — except for a year that has ENDED, which wants the source that covers ALL of
 * it (premium audit, 23 Dec 2026): its Year to Date pay ('ytd') while any of its payslips has no hours and either none has
 * or the Taxable Pay held covers more payslips than have hours. So one payslip filled in later never swaps the figure for
 * that payslip's alone. A payslip that cannot be read keeps 'hours', where the card says so.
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

/** How many of the year's payslips the Taxable Pay on record covers: those up to the one it was read off, or none where that
 *  is not known. @param {TaxYear} ty @returns {number} */
function _payHeldFor(ty) {
  if (!((parseSmartFloatOrNull(lsGet(ytdPayKey(ty)) ?? '') ?? 0) > 0)) return 0;
  const from = parseInt(lsGet(ytdSrcKey(ty)) ?? '', 10) || 0;
  return periodsInTaxYear(ty, getPeriods()).filter(p => p.num <= from).length;
}
