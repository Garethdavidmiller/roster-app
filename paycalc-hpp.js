// @ts-check
/**
 * paycalc-hpp.js — the Holiday Pay Premium: ONE FIGURE PER TAX YEAR, ONE WRITER, ONE YEAR PER BLOCK (owner decision).
 *
 * Owns: hppFigureFor (the only place a year's premium is worked out, from storage, never the DOM), keepYearFigure (the
 * only writer of a year's stored estimate), hppLeadYear, calcHPP (work out, store, paint), each block's saved choice,
 * and the rough Year to Date route.
 * Does NOT own: the variable-pay formula, the hours estimate and what is on record (paycalc-hpp-reads.js), the card
 * (paycalc-hpp-card.js, -confirm.js), or which payslip carries a premium (paycalc-hpp-schedule.js, invariant 4).
 *
 * WHY ONE FIGURE PER YEAR. Worked out only for the VIEWED payslip's year, a January premium would depend on which
 * payslip was opened first, and a 2026/27 payslip could not set 2025/26's source. So every reader asks hppFigureFor,
 * and the January tick adds the STORED figure (readPayslipHpp), written only from a clean, read one.
 */

import { HPP_FRACTION, taxYearForPeriod, getLondonAllowanceForPeriod, awardFromForYear, awardRatesFor } from './paycalc-calc.js';
import { CONFIG, getPeriods, currentPeriodNum, viewedPeriod, isTaxYearVisible, YTD_SRC_EARLY } from './paycalc-periods.js';
import { awardGrade, periodRate, getEffectiveContr, getProRateFactor, isPeriodPriced } from './paycalc-settings.js';
import { lsGetChecked } from './ls.js';
import { paySet, payDel } from './paycalc-store.js';
import { readSavedPeriod, hppEstKey, hppActualKey, hppModeKey, ytdSrcKey, ytdPayKey } from './paycalc-migrations.js';
import { parseSmartFloat } from './number-utils.js';
import { hppPaidInTaxYear, periodsInTaxYear, januaryPayslipInTaxYear, hppLeadTaxYear, yearBefore } from './paycalc-hpp-schedule.js';
import { paidInPeriodNum, _awardBackdateDate, awardLumpNonPremium, awardWindow } from './paycalc-backpay-accrual.js';
import { resolveAuthoritativeRates } from './paycalc-backpay-state.js';
import { resolveHppForPeriod, savedPeriodPension, readHppState, _hoursEstimate, premiumSource, premiumStillToEstimate, estimateToStore } from './paycalc-hpp-reads.js';
import { HPP_BLOCKS, renderHppLead, renderHppNext } from './paycalc-hpp-card.js';
import { renderHppConfirm } from './paycalc-hpp-confirm.js';
import { ytdPairFor } from './paycalc-ytd-in-place.js';
/** @typedef {import('./paycalc-hpp-card.js').HppBlock} HppBlock */
/** @typedef {import('./paycalc-calc.js').TaxYear} TaxYear */
/** @typedef {import('./paycalc-periods.js').Period} Period */

// ── The estimate and its sources ──
// Chiltern payroll's formula: variable pay above basic × 4/52, the genuinely VARIABLE premiums only (_varPayForPeriod).
// Three sources: 'hours' (the payslips entered), 'ytd' (the Year to Date Taxable Pay) or 'exact' (the member's figure).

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
  if (onRecord) return premiumStillToEstimate(onRecord) === 'none';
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
function _ytdRoughHpp(ty) {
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
 * @typedef {{ ok: boolean, ty: TaxYear, choice: 'hours'|'ytd'|'exact', damaged: boolean,
 *   source: 'confirmed'|'hours'|'ytd'|'exact'|'none', amount: number, estimate: number, partial: boolean,
 *   storeValue: string|null, hasActual: boolean, actual: number, actualRaw: string|null, stored: number,
 *   hours: ReturnType<typeof _hoursEstimate>, ytd: ReturnType<typeof _ytdRoughHpp>, ytdUnread: boolean,
 *   exact: number, exactRaw: string }} HppFigure
 */

/**
 * THE ONE PLACE A TAX YEAR'S HOLIDAY PAY PREMIUM IS WORKED OUT (owner decision), so a year's figure never depends on
 * which payslip the member opened. Which figure wins: a CONFIRMED one; otherwise the chosen source's; otherwise none.
 *
 * INPUTS ARE STORAGE ONLY, every read CHECKED. `partial` — the figure must not be STORED: a payslip of the year could
 * not be read (hours chosen), the choice is unreadable (the hours shown are a fallback nobody chose, and the stored
 * figure may be the member's own), or the Year to Date pair could not be read (rough chosen). `ok` false — the
 * confirmed figure could not be read, so which figure wins is unknown.
 * Writes nothing. @param {TaxYear} ty @param {{ ytdUnread?: boolean }} [o]  the page's own read of this year's Year to
 * Date pair failed @returns {HppFigure}
 */
export function hppFigureFor(ty, { ytdUnread = false } = {}) {
  const actualRead = lsGetChecked(hppActualKey(ty)), storedRead = lsGetChecked(hppEstKey(ty));
  const { hasActual, amount: actual } = resolveHppForPeriod(actualRead.value, null);
  const state = readHppState(ty);
  const hours = _hoursEstimate(ty, getPeriods());
  const src = premiumSource(ty, state, hours);
  const choice = src === 'unknown' ? 'hours' : src;
  const ytd = _ytdRoughHpp(ty);
  const exact = Math.max(0, parseSmartFloat(state.exact) || 0);
  const yUnread = ytdUnread || !ytd.read;
  const estimate = choice === 'hours' ? hours.hpp : choice === 'ytd' ? (yUnread ? 0 : ytd.hpp) : exact;
  const partial = state.damaged || !storedRead.ok
    || (choice === 'hours' && hours.skipped.length > 0) || (choice === 'ytd' && yUnread);
  const storeValue = estimateToStore(estimate);
  // £0.00 is still an answer when the source had something to go on, and "Not estimated yet" when it had nothing.
  const answered = storeValue != null || (choice === 'hours' && hours.pCount > 0)
    || (choice === 'ytd' && !yUnread && ytd.taxable > 0 && ytd.count > 0 && !ytd.unpriced && !ytd.early && !ytd.below);
  const source = hasActual ? 'confirmed' : answered ? choice : 'none';
  return {
    ok: actualRead.ok, ty, choice, damaged: state.damaged, source, amount: hasActual ? actual : estimate, estimate,
    partial, storeValue, hasActual, actual, actualRaw: actualRead.value,
    stored: resolveHppForPeriod(null, storedRead.value).amount,
    hours, ytd, ytdUnread: yUnread, exact, exactRaw: state.exact,
  };
}

/**
 * THE ONE WRITER of a year's stored premium estimate (`hppEstKey`, what the January payslip adds when ticked): the
 * clean figure, deleted at £0; never a partial or unread one, which would under-state that money. The write gate
 * refuses while anything is unread (paycalc-store.js).
 * @param {TaxYear} ty @param {HppFigure} r
 */
export function keepYearFigure(ty, r) {
  if (!r.ok || r.partial) return;
  if (r.storeValue != null) paySet(hppEstKey(ty), r.storeValue); else payDel(hppEstKey(ty));
}

/**
 * The year the card LEADS with on the payslip on screen (hppLeadTaxYear): one the member can see and had a payslip in.
 * @param {Period|null|undefined} p @returns {TaxYear|null}
 */
export function hppLeadYear(p) {
  return hppLeadTaxYear(p, getPeriods(), CONFIG.TAX_YEARS,
    { eligible: ty => isTaxYearVisible(ty) && premiumStillToEstimate(ty) !== 'none' });
}

/** The year after `ty` on record, when the member can see it — the card's "one after" block. @param {TaxYear|null} ty @returns {TaxYear|null} */
function _yearAfter(ty) {
  const idx = ty ? CONFIG.TAX_YEARS.findIndex(t => t.label === ty.label) : -1;
  const next = idx >= 0 ? CONFIG.TAX_YEARS[idx + 1] : undefined;
  return next && isTaxYearVisible(next) && premiumStillToEstimate(next) !== 'none' ? next : null;
}

/** The tax year a block of the card acts on, for the payslip on screen: what its controls write to.
 *  @param {HppBlock} block @returns {TaxYear|null} */
export function hppBlockYear(block) {
  const lead = hppLeadYear(viewedPeriod());
  return block === 'lead' ? lead : _yearAfter(lead);
}

// ── One year per block ──
// Each block has its own radios and typed box (HPP_BLOCKS) and acts on ITS year only: a radio in one block can never
// write the other year's choice.

/** The amount-source mode ticked in a block ('hours' | 'ytd' | 'exact'; default 'hours'). @param {HppBlock} block */
function _blockMode(block) {
  const r = /** @type {HTMLInputElement|null} */ (document.querySelector(`input[name="${HPP_BLOCKS[block].radioName}"]:checked`));
  return r ? r.value : 'hours';
}

/** Reflect a mode into a block: tick its radio and show only the matching wrap (the render sets the rest). @param {string} [mode] @param {HppBlock} [block] */
export function applyHppMode(mode = '', block = 'lead') {
  const ids = HPP_BLOCKS[block];
  const m = mode || _blockMode(block);
  const radio = /** @type {HTMLInputElement|null} */ (document.getElementById(m === 'ytd' ? ids.ytd : m === 'exact' ? ids.exact : ids.hours));
  if (radio) radio.checked = true;
  const ytdWrap = document.getElementById(ids.ytdWrap), exactWrap = document.getElementById(ids.exactWrap);
  if (ytdWrap)   ytdWrap.hidden   = m !== 'ytd';
  if (exactWrap) exactWrap.hidden = m !== 'exact';
}

/** Persist a block's mode + typed figure for ITS tax year (one JSON blob, `hppModeKey`). @param {TaxYear|null} ty @param {HppBlock} [block] */
export function saveHppState(ty, block = 'lead') {
  if (!ty) return;
  const exactEl = /** @type {HTMLInputElement|null} */ (document.getElementById(HPP_BLOCKS[block].exactInput));
  paySet(hppModeKey(ty), JSON.stringify({ mode: _blockMode(block), exact: exactEl ? exactEl.value : '' }));
}

/** Fill a block from its tax year's saved choice (unreadable → 'hours'). `readHppState` is total, because this runs
 *  inside every calculate(). The typed box is left alone while it has focus, so typing never moves the caret.
 *  @param {TaxYear|null} ty @param {HppBlock} [block] */
export function restoreHppState(ty, block = 'lead') {
  if (!ty) return;
  const s = readHppState(ty);
  const exactEl = /** @type {HTMLInputElement|null} */ (document.getElementById(HPP_BLOCKS[block].exactInput));
  if (exactEl && document.activeElement !== exactEl) exactEl.value = s.exact;
  const src = premiumSource(ty, s);
  applyHppMode(src === 'unknown' ? 'hours' : src, block);
}

/**
 * The card's pass, after every calculation. It stores the LEAD year's and the viewed year's figures BEFORE the payslip
 * is priced, because the January add reads what is stored; then it paints both blocks. Back pay is never added into the
 * premium (invariant 5): every payslip is priced at its SETTLED rate, which already includes the award. `hold` locks
 * the confirm box while anything is unread; `ytdRead` false is the viewed year's Year to Date pair unread.
 * @param {{ hold?: boolean, ytdRead?: boolean }} [o]
 * @returns {{ leadTy: TaxYear|null, lead: HppFigure|null }} the lead year and its figure as the card shows them, which
 * the
 *   "Coming up" row reads (paycalc-lumps-coming.js), so the two cannot disagree
 */
export function calcHPP({ hold = false, ytdRead = true } = {}) {
  const viewedP = getPeriods().find(/** @param {Period} x */ x => x.num === currentPeriodNum());
  const viewedTy = taxYearForPeriod(viewedP);
  const leadTy = hppLeadYear(viewedP);
  const nextTy = _yearAfter(leadTy);
  /** @type {Map<string, HppFigure>} */
  const figures = new Map();
  const figure = (/** @type {TaxYear} */ ty) => {
    if (!figures.has(ty.label)) figures.set(ty.label, hppFigureFor(ty, { ytdUnread: ty.label === viewedTy?.label && !ytdRead }));
    return /** @type {HppFigure} */ (figures.get(ty.label));
  };
  // The lead first: the viewed year's rough route reads the premium its January payslip carries.
  for (const ty of [leadTy, viewedTy]) {
    if (!ty) continue;
    keepYearFigure(ty, figure(ty));
    figures.delete(ty.label);   // read again after the write, so a later reader sees what is stored now
  }
  const ctx = { viewedTy, viewedP, hold };
  restoreHppState(leadTy, 'lead');
  restoreHppState(nextTy, 'next');
  const lead = leadTy ? figure(leadTy) : null;
  renderHppLead(leadTy, lead, ctx);
  renderHppConfirm(leadTy, lead, { hold });
  renderHppNext(nextTy, nextTy ? figure(nextTy) : null, ctx);
  return { leadTy, lead };
}
