// @ts-check
/**
 * paycalc-hpp-rough.js — the Holiday Pay Premium worked ROUGHLY from a year's Year to Date pay, and which source a year's
 * figure comes from when nobody has chosen one. No DOM, and nothing here writes.
 *
 * Does NOT own the hours estimate and what is on record (paycalc-hpp-reads.js), the year's one figure and its one writer
 * (paycalc-hpp.js), or the card. The two are together because the default may be the rough route only where that route
 * HAS an answer: made without asking it, the choice moved a member with twelve payslips filled in to a figure that was
 * then refused, and their stored premium was deleted with it.
 */

import { HPP_FRACTION, getLondonAllowanceForPeriod, awardFromForYear, awardRatesFor } from './paycalc-calc.js';
import { CONFIG, getPeriods, payslipMayBeInHand, YTD_SRC_EARLY } from './paycalc-periods.js';
import { awardGrade, periodRate, getEffectiveContr, getProRateFactor, isPeriodPriced } from './paycalc-settings.js';
import { lsGet, lsGetChecked } from './ls.js';
import { readSavedPeriod, hppEstKey, hppActualKey, ytdSrcKey, ytdPayKey } from './paycalc-migrations.js';
import { parseSmartFloat, parseSmartFloatOrNull } from './number-utils.js';
import { hppPaidInTaxYear, periodsInTaxYear, januaryPayslipInTaxYear, yearBefore } from './paycalc-hpp-schedule.js';
import { paidInPeriodNum, _awardBackdateDate, awardLumpNonPremium, awardWindow } from './paycalc-backpay-accrual.js';
import { resolveAuthoritativeRates } from './paycalc-backpay-state.js';
import { resolveHppForPeriod, savedPeriodPension, readHppState, _hoursEstimate } from './paycalc-hpp-reads.js';
import { ytdPairFor } from './paycalc-ytd-in-place.js';
/** @typedef {import('./paycalc-calc.js').TaxYear} TaxYear */
/** @typedef {import('./paycalc-periods.js').Period} Period */

/**
 * Rough HPP from a Year to Date TAXABLE PAY figure. Taxable Pay is ALL pay after pension; HPP is 4/52 of the PREMIUM
 * part only, so the expected non-premium pay comes out first. Pure. Clamps at 0: Taxable Pay below expected basic has
 * nothing to premium.
 * @param {number} taxablePayYtd  Year to Date Taxable Pay from the YTD card
 * @param {number} nonPremiumYtd  expected basic + London − pension over the covered periods
 * @returns {number}
 */
export function hppFromYtdTaxable(taxablePayYtd, nonPremiumYtd) {
  return Math.max(0, (taxablePayYtd || 0) - (nonPremiumYtd || 0)) * HPP_FRACTION;
}

/**
 * Non-premium LUMPS inside a Year to Date Taxable Pay figure that the app holds exactly; left in, the 'ytd' estimate
 * takes 7.69% of each. Four: peer-training pay (extra BASIC, the `peerDays × 2 × rate` computeGross uses); a positive
 * "Any other payslip adjustment"; last year's Holiday Pay Premium, on this year's January payslip (`hppCarrier`); and
 * the pay award's back-pay lump (`awardCarrier`). The last two only once the payslip carrying them is covered.
 *
 * THE BACK-PAY LUMP COMES OUT ONLY IN PART (owner decision): its PREMIUM arrears stay in, its basic and London arrears
 * come out. The split is computed from the record, never guessed (`awardLumpNonPremium`); where a rate it needs is not
 * on record the caller passes nothing and says so instead.
 *
 * Pure. @param {{ covered: any[], readSaved: (n: number) => ({ data: any, error?: any }),
 *   rateFor: (p: any) => number, hppCarrier: { num: number }|null, priorHppAmount: number,
 *   awardCarrier?: { num: number }|null, awardNonPremium?: number }} a
 * @returns {number}
 */
export function knownYtdLumps({ covered, readSaved, rateFor, hppCarrier, priorHppAmount, awardCarrier = null, awardNonPremium = 0 }) {
  let sum = 0;
  for (const p of covered) {
    const data = readSaved(p.num)?.data;
    const peer = Number(data?.peer) || 0;
    if (peer > 0) sum += peer * 2 * rateFor(p);
    // An adjustment is taxed, so it is inside Taxable Pay, but it is not premium pay. A POSITIVE one comes out; a
    // NEGATIVE one stays in, because taking it out would ADD premium pay nobody earned (owner decision).
    const adj = Number(data?.otherAdj) || 0;
    if (adj > 0) sum += adj;
  }
  if (hppCarrier && covered.some(p => p.num === hppCarrier.num)) sum += Math.max(0, priorHppAmount || 0);
  if (awardCarrier && covered.some(p => p.num === awardCarrier.num)) sum += Math.max(0, awardNonPremium || 0);
  return sum;
}

/**
 * Expected NON-premium taxable pay (basic + London − pension) over the periods the Year to Date figure covers: up to
 * its source payslip, or the last paid one when unknown. @param {TaxYear} ty
 * @param {string|null} raw  the year's Year to Date source as stored (`ytdSrcKey`), read CHECKED by the caller
 * @returns {{ nonPremium: number, count: number, upTo: any, unpricedAward: any, unrecordedPremium: any, before: PremiumBefore|null, unpriced: any, early: boolean, priorRead: boolean }}
 *   `upTo` — the last payslip covered. `unpricedAward` — the payslip carrying a back-pay lump the record cannot split.
 *   `unrecordedPremium` — the January payslip carrying a Holiday Pay Premium no record holds. `before` — that January
 *   payslip, recorded or not: what the card asks for (owner). `unpriced` — a covered payslip under a role with no
 *   rates, whose basic pay cannot come out. `early` — typed before any payslip of the year could be in hand
 *   (`YTD_SRC_EARLY`).
 */
function _expectedNonPremiumYtd(ty, raw) {
  // FIGURES TYPED BEFORE THE YEAR'S FIRST PAYSLIP are most often last year's totals. They cover nothing here: read as
  // "no source", a whole year of last year's pay would be priced as premium.
  if (raw === YTD_SRC_EARLY) {
    return { nonPremium: 0, count: 0, upTo: null, unpricedAward: null, unrecordedPremium: null, before: null, unpriced: null, early: true, priorRead: true };
  }
  const srcNum      = parseInt(raw ?? '', 10) || 0;
  // With no source recorded, or the figures detached (the stored '0'), cap at the last PAID payslip (`ytdAutoSource`'s
  // assumption): the payslip still being earned is in no Taxable Pay figure, so its basic must not come out.
  const now    = new Date();
  const capNum = srcNum || ([...getPeriods()].reverse().find(/** @param {Period} p */ p => p.payday <= now)?.num ?? 0);
  const covered = periodsInTaxYear(ty, getPeriods()).filter(/** @param {Period} p */ p => p.num <= capNum);
  const upTo = covered[covered.length - 1] ?? null;
  const unpriced = covered.find(/** @param {Period|null|undefined} p */ p => !isPeriodPriced(p)) ?? null;
  if (unpriced) return { nonPremium: 0, count: covered.length, upTo, unpricedAward: null, unrecordedPremium: null, before: null, unpriced, early: false, priorRead: true };
  let nonPremium = 0;
  for (const p of covered) {
    // Pro-rate EVERY non-premium component by the joining factor, as calculate() and the real payslip do: at full value
    // a mid-year joiner's pre-start periods add phantom pay and bias the estimate LOW.
    const factor  = getProRateFactor(p);
    // The rate it was PAID at, by the grades of its days.
    const basic   = getEffectiveContr(p) * /** @type {number} */ (periodRate(ty, p).rate);
    const london  = getLondonAllowanceForPeriod(p, ty) * factor;
    // The member's OWN saved pension when present: the typed Taxable Pay reflects the actual sacrifice, so subtracting
    // the default would over-subtract. The one rule every saved-payslip reader shares.
    const pension = savedPeriodPension(p, readSavedPeriod(p.num).data, factor);
    nonPremium += basic + london - pension;
  }
  // The award's lump is priced at the grade its backdated months were worked under (awardGrade).
  const _grade = awardGrade(ty);
  const _award = _grade ? _awardLumpInYear(ty, _grade) : null;
  const _inside = _premiumInside(ty, covered);
  nonPremium += knownYtdLumps({
    covered, readSaved: readSavedPeriod,
    rateFor: (/** @type {Period} */ p) => /** @type {number} */ (periodRate(ty, p).rate),
    hppCarrier: _inside.carrier,
    priorHppAmount: _inside.amount,
    awardCarrier: _award?.carrier ?? null,
    awardNonPremium: _award?.nonPremium ?? 0,
  });
  // A lump the record cannot split is NAMED on the card, never guessed.
  const unpricedAward = (_award && _award.nonPremium == null
    && covered.some(/** @param {Period} p */ p => p.num === _award.carrier.num)) ? _award.carrier : null;
  return { nonPremium, count: covered.length, upTo, unpricedAward, unrecordedPremium: _inside.unrecorded, before: _inside.before,
    unpriced: null, early: false, priorRead: _inside.read };
}

/**
 * The premium a year's own January payslip carries INTO its Year to Date pay: the year before's, which must come out
 * before this year's is worked out (invariant 4). TAX_YEARS may not hold that year (16 Jan 2026 carries 2024/25's), so
 * it comes out only once the member types it, kept under that year's own key. A year ON record with no confirmed figure
 * and no estimate is unrecorded too, never read as £0. A member with no payslip in that year, or who joined after that
 * payslip, has none to be asked for.
 * @param {TaxYear} ty @param {Period[]} covered the payslips the figure covers
 * @returns {{ carrier: Period|null, amount: number, read: boolean, unrecorded: Period|null, before: PremiumBefore|null }}
 *   `unrecorded` — that payslip while nobody has said what it paid; `before` — recorded or not, what the card asks for
 */
function _premiumInside(ty, covered) {
  const carrier = januaryPayslipInTaxYear(ty, getPeriods());
  if (!carrier) return { carrier: null, amount: 0, read: true, unrecorded: null, before: null };
  const onRecord = hppPaidInTaxYear(ty, getPeriods(), CONFIG.TAX_YEARS)?.taxYear ?? null;
  const from = onRecord ?? yearBefore(ty);
  const { prior, read, raw } = _priorPremiumRead(from);
  const { amount, hasActual } = prior;
  const theirs = covered.some(p => p.num === carrier.num) && getProRateFactor(carrier) > 0;
  if (!theirs) return { carrier, amount, read, unrecorded: null, before: null };
  if (_joinedAfter(ty, onRecord)) return { carrier, amount, read, unrecorded: null, before: null };
  const known = hasActual || amount > 0;
  const asAdjustment = (Number(readSavedPeriod(carrier.num)?.data?.otherAdj) || 0) > 0;
  return { carrier, amount, read, unrecorded: known ? null : carrier,
    before: { payslip: carrier, ty: from, raw, amount, typed: hasActual, asAdjustment } };
}

/** Did the member join after the year before `ty` had ended, so its January payslip carries no premium of theirs? On
 *  record, that year's payslips say; otherwise the first of `ty`, part-worked or not theirs. @param {TaxYear} ty
 *  @param {TaxYear|null} onRecord */
function _joinedAfter(ty, onRecord) {
  if (onRecord) return _neverTheirs(onRecord);
  const first = periodsInTaxYear(ty, getPeriods())[0];
  return !!first && getProRateFactor(first) < 1;
}

/** The premium of the year whose January payslip lies inside the figure, read CHECKED: a refused read is not "no
 *  premium", so the figure built on it is partial. @param {{ label: string }} ty
 *  @returns {{ prior: ReturnType<typeof resolveHppForPeriod>, read: boolean, raw: string|null }} `raw`: the typed figure as stored */
function _priorPremiumRead(ty) {
  const a = lsGetChecked(hppActualKey(ty)), e = lsGetChecked(hppEstKey(ty));
  return { prior: resolveHppForPeriod(a.value, e.value), read: a.ok && e.ok, raw: a.value };
}

/**
 * The pay award's back-pay lump paid INSIDE `ty`: the payslip carrying it, and its non-premium share from the record
 * (null when a rate it needs is not on record). Null for a year whose award is undecided. @param {TaxYear} ty
 * @param {string} grade @returns {{ carrier: any, nonPremium: number|null }|null}
 */
function _awardLumpInYear(ty, grade) {
  const from = awardFromForYear(ty.label);
  if (!from) return null;
  const periods = getPeriods();
  const carrierNum = paidInPeriodNum(periods, from);
  const carrier = periods.find(/** @param {Period} p */ p => p.num === carrierNum);
  if (!carrier) return null;
  const nonPremium = awardLumpNonPremium({
    window: awardWindow(periods, ty, { awardFrom: from }),   // the award's own window, no cap
    auth: resolveAuthoritativeRates(ty, awardRatesFor(grade, ty.label)),
    backdate: _awardBackdateDate(ty),
    effContr: getEffectiveContr, proRateFactor: getProRateFactor,
    peerDays: (/** @type {Period} */ p) => Number(readSavedPeriod(p.num)?.data?.peer) || 0,
  });
  return { carrier, nonPremium };
}

/** @typedef {{ payslip: Period, ty: { label: string }, raw: string|null, amount: number, typed: boolean, asAdjustment: boolean }} PremiumBefore
 *  the premium already paid inside a year's Year to Date pay: its January payslip, whose year it was, the figure typed
 *  for it, and whether that payslip also has a positive adjustment (which may be the same money) */

/** The rough Year to Date figure for a tax year and its ingredients, read from STORAGE (the year's own pair), never the
 *  `#ytdPay` box, which holds the VIEWED payslip's year and would price one year's premium from another's pay. Reads
 *  are CHECKED: `read` false is never stored over the figure on record. hpp is 0 when the source can't estimate; the
 *  card says why. @param {TaxYear} ty
 *  @returns {{ read: boolean, empty: boolean, taxable: number, nonPremium: number, count: number, extra: number, hpp: number,
 *              below: boolean, upTo: any, unpricedAward: any, unrecordedPremium: any, before: PremiumBefore|null, unpriced: any, early: boolean }} */
export function ytdRoughHpp(ty) {
  const pay = lsGetChecked(ytdPayKey(ty)), src = lsGetChecked(ytdSrcKey(ty));
  const taxable  = Math.max(0, parseSmartFloat(pay.value ?? '') || 0);
  const { nonPremium, count, upTo, unpricedAward, unrecordedPremium, before, unpriced, early, priorRead } = _expectedNonPremiumYtd(ty, src.value);
  return {
    read: pay.ok && src.ok && priorRead,
    // Nothing in either box, both read: the only pair the premium card may type into.
    empty: ytdPairFor(ty).empty,
    taxable, nonPremium, count, upTo, unpricedAward, unrecordedPremium, before, unpriced, early,
    extra: Math.max(0, taxable - nonPremium),
    // A refusal, so it must really BE lower: a match to the penny is a member with no premium pay (£0.00), never a
    // refusal decided by floating-point noise.
    below: taxable - nonPremium < -0.005,
    hpp:   (taxable > 0 && count > 0 && !unpriced && !early) ? hppFromYtdTaxable(taxable, nonPremium) : 0,
  };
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
  const last = periodsInTaxYear(ty, getPeriods()).pop();
  if (!last || _neverTheirs(ty)) return 'none';
  if (resolveHppForPeriod(lsGet(hppActualKey(ty)), null).hasActual) return 'done';
  const s = readHppState(ty);
  const wholeYear = (parseInt(lsGet(ytdSrcKey(ty)) ?? '', 10) || 0) >= last.num;
  // A stored figure beside an EMPTY "Enter the figure yourself" box was never theirs.
  const src = premiumSource(ty, s);
  const theirs = (src === 'ytd' && wholeYear) || (src === 'exact' && _typedByMember(s));
  return theirs && resolveHppForPeriod(null, lsGet(hppEstKey(ty))).amount > 0 ? 'done' : 'open';
}

/** Had the member no payslip in this year: its last pay period closed before they started? @param {TaxYear} ty @returns {boolean} */
function _neverTheirs(ty) {
  const last = periodsInTaxYear(ty, getPeriods()).pop();
  return !last || getProRateFactor(last) === 0;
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
 * payslip that cannot be read keeps 'hours', where the card says so; so does a Taxable Pay the rough route REFUSES,
 * once any payslip has hours: an answer is never given up for none.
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
  if (h.pCount === 0) return 'ytd';
  return _payHeldFor(ty) > h.pCount && !_roughRefused(ytdRoughHpp(ty)) ? 'ytd' : 'hours';
}

/** Has the rough route a Taxable Pay it can read and will not price: under the expected basic pay, or covering a payslip
 *  in a grade with no rates? One it could not READ is not refused; it is kept, and never stored over.
 *  @param {ReturnType<typeof ytdRoughHpp>} y @returns {boolean} */
function _roughRefused(y) {
  return y.read && (y.below || !!y.unpriced);
}

/** How many of the year's payslips the Taxable Pay on record covers: those up to the one it was read off, or none where
 *  that is not known. @param {TaxYear} ty @returns {number} */
function _payHeldFor(ty) {
  if (!((parseSmartFloatOrNull(lsGet(ytdPayKey(ty)) ?? '') ?? 0) > 0)) return 0;
  const from = parseInt(lsGet(ytdSrcKey(ty)) ?? '', 10) || 0;
  return periodsInTaxYear(ty, getPeriods()).filter(p => p.num <= from).length;
}
