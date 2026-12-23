// @ts-check
/**
 * paycalc-hpp.js — the Holiday Pay Premium: ONE FIGURE PER TAX YEAR, ONE WRITER, ONE YEAR PER BLOCK (owner
 *   decision).
 *
 * Owns: hppFigureFor (the only place a year's premium is worked out — from storage, never the DOM), keepYearFigure
 *   (the only writer of a year's stored estimate), hppLeadYear (which year the card leads with), calcHPP (the
 *   card's pass: work out, store, paint), each block's saved choice (applyHppMode, saveHppState,
 *   restoreHppState, hppBlockYear), and the rough Year to Date route (hppFromYtdTaxable, knownYtdLumps).
 * Does NOT own: the variable-pay formula, the hours estimate and the reads of what is on record
 *   (paycalc-hpp-reads.js), what the card shows (paycalc-hpp-card.js; part 4, paycalc-hpp-confirm.js), which
 *   payslip carries a year's premium and the lead rule's arithmetic (paycalc-hpp-schedule.js, invariant 4),
 *   period arithmetic (paycalc-periods.js), settings (paycalc-settings.js), back pay (paycalc-backpay.js).
 *
 * WHY ONE FIGURE PER YEAR. Worked out only for the VIEWED payslip's year (from the radio on screen and the `#ytdPay`
 * box, which holds the viewed year's figures), the same member's January premium would depend on which payslip they
 * opened first, and a 2026/27 payslip could not set 2025/26's source at all. So every reader — the lead block, the
 * block after it and the one writer — asks hppFigureFor, and the January tick adds the STORED clean figure
 * (readPayslipHpp), which keepYearFigure writes only from a clean, read figure.
 * Edit here for: how a year's figure is chosen and stored, the amount source, the Year to Date route.
 * Do not edit here for: the card's words (paycalc-hpp-card.js), tax/NI, period navigation.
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

// ── HPP ESTIMATOR ─────────────────────────────────────────────────────────────
// Formula from Chiltern payroll: (variable pay above basic) × 4/52 = HPP — the genuinely VARIABLE
// premiums (OT/RDW/Sun/Sat/BH/Boxing) only (see _varPayForPeriod, paycalc-hpp-reads.js).

// ── AMOUNT SOURCE ─────────────────────────────────────────────────────────────
// Three sources (premiumSource says which, where none was chosen): 'hours' (the per-payslip estimator below), 'ytd' (derived FROM the Year to
// Date card's Taxable Pay) or 'exact' (a figure the member enters). Whichever is active, calcHPP
// writes the figure to hppEstKey(ty), which the January take-home add + prior-year rollover read.

/**
 * Rough HPP from a Year to Date TAXABLE PAY figure. Taxable Pay is ALL pay (basic + premiums +
 * London, after pension); HPP is 7.69% of the PREMIUM part only. So we subtract the expected
 * non-premium pay (basic + London − pension) to isolate the premiums, then take 4/52. Pure — the
 * caller computes `nonPremiumYtd` from the covered periods (`_expectedNonPremiumYtd`). Clamps at 0
 * (a negative "premium" means the Taxable Pay figure is below expected basic — nothing to premium).
 * @param {number} taxablePayYtd  Year to Date Taxable Pay from the YTD card
 * @param {number} nonPremiumYtd  expected basic + London − pension over the covered periods
 * @returns {number}
 */
export function hppFromYtdTaxable(taxablePayYtd, nonPremiumYtd) {
  return Math.max(0, (taxablePayYtd || 0) - (nonPremiumYtd || 0)) * HPP_FRACTION;
}

/**
 * Non-premium LUMPS inside a Year to Date Taxable Pay figure that the app itself holds exactly —
 * otherwise the 'ytd' estimate takes 7.69% of each. Four are known: peer-training pay (extra BASIC — 2h per day at the period rate, the same
 * `peerDays × 2 × rate` computeGross uses); a positive "Any other payslip adjustment" (its saved
 * `otherAdj`, which is taxed pay and not premium — a negative one stays in); last year's Holiday Pay Premium, which lands on this
 * year's January payslip (`hppCarrier`); and the pay award's back-pay lump (`awardCarrier`). Each
 * of the two lumps is inside the figure only once the payslip carrying it is covered.
 *
 * THE BACK-PAY LUMP COMES OUT ONLY IN PART (owner decision). Its PREMIUM arrears are premium pay
 * and stay in; its basic and London arrears come out. That split depends only on the record — the
 * award's rates, the London step and the award window — so it is computed, never guessed:
 * `awardLumpNonPremium` (paycalc-backpay-accrual.js) reuses the card's own accrual. Where a rate it
 * needs is not on record (the CES 2025/26 old rate) the caller passes nothing and says so instead.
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
    // "Any other payslip adjustment": added to pay and taxed, so it is inside Taxable Pay — and it is not
    // premium pay (the card's own explainer: "expenses and bonuses are not included"; the hours route never
    // counts it). A POSITIVE one comes out, or 7.69% was paid on a bonus or a refund; a NEGATIVE one stays
    // in, because taking it out would ADD premium pay nobody earned (owner decision).
    const adj = Number(data?.otherAdj) || 0;
    if (adj > 0) sum += adj;
  }
  if (hppCarrier && covered.some(p => p.num === hppCarrier.num)) sum += Math.max(0, priorHppAmount || 0);
  if (awardCarrier && covered.some(p => p.num === awardCarrier.num)) sum += Math.max(0, awardNonPremium || 0);
  return sum;
}

/**
 * Expected NON-premium taxable pay (basic + London − pension) summed over the tax-year periods the
 * Year to Date figure covers (up to its source payslip, or today if unknown). Subtracted from the
 * YTD Taxable Pay to leave the premium pay that accrues HPP. Reads live grade/rate/pension via the
 * settings + calc helpers, so it tracks the mid-year rate/London steps. @param {TaxYear} ty
 * @param {string|null} raw  the year's Year to Date source as stored (`ytdSrcKey`), read CHECKED by the caller
 * @returns {{ nonPremium: number, count: number, upTo: any, unpricedAward: any, unrecordedPremium: any, before: PremiumBefore|null, unpriced: any, early: boolean, priorRead: boolean }}
 *   `upTo` — the last payslip the figure covers. `unpricedAward` — the payslip carrying a back-pay
 *   lump inside the figure that the record cannot split, else null. `unrecordedPremium` — the January
 *   payslip carrying a Holiday Pay Premium inside the figure that no record holds, else null. `before` — that January
 *   payslip whether its premium is recorded or not: what the card asks for (owner, 23 Dec 2026).
 *   `unpriced` — a covered payslip worked under a role with no rates, whose basic pay cannot come out.
 *   `early` — the figures were typed before any payslip of the year could be in hand (`YTD_SRC_EARLY`).
 */
function _expectedNonPremiumYtd(ty, raw) {
  // FIGURES TYPED BEFORE THE YEAR'S FIRST PAYSLIP name no payslip of it (`YTD_SRC_EARLY`): most often last
  // year's totals typed in March. Read as "no source" they were capped at the last paid payslip and taken
  // as this year's pay so far — a whole year of last year's pay priced as premium. They cover nothing here.
  if (raw === YTD_SRC_EARLY) {
    return { nonPremium: 0, count: 0, upTo: null, unpricedAward: null, unrecordedPremium: null, before: null, unpriced: null, early: true, priorRead: true };
  }
  const srcNum      = parseInt(raw ?? '', 10) || 0;
  // Cap at the YTD source payslip. With none recorded — or the figures detached, the stored '0' —
  // cap at the last PAID payslip (`ytdAutoSource`'s assumption): the payslip still being earned is in
  // no Taxable Pay figure, and counting its basic would leave the estimate a payslip's basic short.
  const now    = new Date();
  const capNum = srcNum || ([...getPeriods()].reverse().find(/** @param {Period} p */ p => p.payday <= now)?.num ?? 0);
  const covered = periodsInTaxYear(ty, getPeriods()).filter(/** @param {Period} p */ p => p.num <= capNum);
  const upTo = covered[covered.length - 1] ?? null;
  const unpriced = covered.find(/** @param {Period|null|undefined} p */ p => !isPeriodPriced(p)) ?? null;
  if (unpriced) return { nonPremium: 0, count: covered.length, upTo, unpricedAward: null, unrecordedPremium: null, before: null, unpriced, early: false, priorRead: true };
  let nonPremium = 0;
  for (const p of covered) {
    // Pro-rate EVERY non-premium component by the joining factor, mirroring calculate() and the real
    // payslip (`basic` carries it via getEffectiveContr): at full value, a mid-year joiner's pre-start
    // periods add phantom "London − pension" pay and bias the estimate LOW. Factor is 0 for a
    // fully-pre-start period and 1 for long-servers / noProRate returns, so this never over-reaches.
    const factor  = getProRateFactor(p);
    // The rate the payslip was PAID at, by the grades of its days (paycalc-settings.js → periodRate).
    const basic   = getEffectiveContr(p) * /** @type {number} */ (periodRate(ty, p).rate);
    const london  = getLondonAllowanceForPeriod(p, ty) * factor;
    // The member's OWN saved pension for the period when present — the typed YTD "Taxable Pay"
    // reflects the actual pension sacrifice, so subtracting only the default over-subtracts on any
    // period where the member overrode it. The one rule every saved-payslip reader shares:
    // savedPeriodPension (an opt-out spell, the floor at £0, the pro-rated default).
    const pension = savedPeriodPension(p, readSavedPeriod(p.num).data, factor);
    nonPremium += basic + london - pension;
  }
  // …plus the lumps the figure holds that are neither basic nor premium (see knownYtdLumps).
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
  // A lump inside the figure that the record cannot split is NAMED on the card, never guessed.
  const unpricedAward = (_award && _award.nonPremium == null
    && covered.some(/** @param {Period} p */ p => p.num === _award.carrier.num)) ? _award.carrier : null;
  return { nonPremium, count: covered.length, upTo, unpricedAward, unrecordedPremium: _inside.unrecorded, before: _inside.before,
    unpriced: null, early: false, priorRead: _inside.read };
}

/**
 * The premium a year's own January payslip carries INTO its Year to Date pay: the year before's, which must come out
 * before this year's is worked out (invariant 4: the payslip is the one schedule's). TAX_YEARS may not hold that year
 * (16 Jan 2026 carries 2024/25's), so it comes out only once the member types it in the card's box (_paintBefore), kept
 * under that year's own key. A year ON record whose premium nobody has recorded (no confirmed figure and no estimate) is
 * the same: read as £0, it went uncaveated. A member with no payslip in that year (premiumStillToEstimate's 'none') had
 * none to record, and one who joined after that payslip has none to be asked for.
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

/** Did the member join after the year before `ty` had ended — so its January payslip carries no premium of theirs? On
 *  record, its own payslips say; otherwise the first of `ty`, part-worked or not theirs. @param {TaxYear} ty @param {TaxYear|null} onRecord */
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
 * The pay award's back-pay lump paid INSIDE `ty`: the payslip carrying it, and its non-premium share
 * from the record (`awardLumpNonPremium` — null when a rate it needs is not on record). Null for a
 * year whose award is undecided: no date, so no lump has been paid into any figure. @param {TaxYear} ty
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
    window: awardWindow(periods, ty, { awardFrom: from }),   // the award's own window, no cap (awardWindow)
    auth: resolveAuthoritativeRates(ty, awardRatesFor(grade, ty.label)),
    backdate: _awardBackdateDate(ty),
    effContr: getEffectiveContr, proRateFactor: getProRateFactor,
    peerDays: (/** @type {Period} */ p) => Number(readSavedPeriod(p.num)?.data?.peer) || 0,
  });
  return { carrier, nonPremium };
}

/** @typedef {{ payslip: Period, ty: { label: string }, raw: string|null, amount: number, typed: boolean, asAdjustment: boolean }} PremiumBefore
 *  the premium already paid inside a year's Year to Date pay: the January payslip carrying it, whose year it was, the figure
 *  the member typed for it, and whether that payslip also has a positive adjustment (where some had put it) */

/** The rough Year to Date figure for a tax year and its ingredients, read from STORAGE — the year's own Year to
 *  Date pair (`ytdPayKey`, `ytdSrcKey`), never the `#ytdPay` box, which holds the VIEWED payslip's year and so
 *  would price 2025/26's premium from 2026/27's pay on a 2026/27 payslip. Both reads are CHECKED: `read`
 *  false is a figure nobody could read, which is never stored over the one on record. hpp is 0 when the source
 *  can't estimate (no Taxable Pay, figures typed before the year's first payslip, no covered payslip, or one
 *  under a role with no rates — the card says which). @param {TaxYear} ty
 *  @returns {{ read: boolean, empty: boolean, taxable: number, nonPremium: number, count: number, extra: number, hpp: number,
 *              below: boolean, upTo: any, unpricedAward: any, unrecordedPremium: any, before: PremiumBefore|null, unpriced: any, early: boolean }} */
function _ytdRoughHpp(ty) {
  const pay = lsGetChecked(ytdPayKey(ty)), src = lsGetChecked(ytdSrcKey(ty));
  const taxable  = Math.max(0, parseSmartFloat(pay.value ?? '') || 0);
  const { nonPremium, count, upTo, unpricedAward, unrecordedPremium, before, unpriced, early, priorRead } = _expectedNonPremiumYtd(ty, src.value);
  return {
    read: pay.ok && src.ok && priorRead,
    // Nothing in either box, both read: the only pair the premium card may type into (paycalc-ytd-in-place.js).
    empty: ytdPairFor(ty).empty,
    taxable, nonPremium, count, upTo, unpricedAward, unrecordedPremium, before, unpriced, early,
    extra: Math.max(0, taxable - nonPremium),
    // "Lower than the expected basic" is a refusal, so it needs to BE lower: a figure that matches
    // the expected non-premium pay to the penny is a member with no premium pay — £0.00, not a
    // refusal decided by floating-point noise in either direction.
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
 * hppFigureFor(ty) — THE ONE PLACE A TAX YEAR'S HOLIDAY PAY PREMIUM IS WORKED OUT (owner decision). The card's
 * lead block, its "one after" block and the one writer all ask it, so a year's figure never depends on which payslip
 * the member happened to open.
 *
 * ITS INPUTS ARE STORAGE ONLY, every read CHECKED: the year's saved payslips (`_hoursEstimate`), its choice
 * (`premiumSource` — its rule for one never chosen), the figure typed for it, its confirmed figure (`hppActualKey`), and
 * its Year to Date pair (`_ytdRoughHpp`). Which figure wins: a CONFIRMED one; otherwise the chosen source's;
 * otherwise none.
 *
 * `partial` — the figure must not be STORED: a payslip of the year could not be read (hours chosen), the choice is
 * unreadable (the hours shown are a fallback nobody chose, and the stored figure may be the member's own), or the
 * Year to Date pair could not be read (rough chosen). `ok` false — the confirmed figure could not be read, so which
 * figure wins is unknown. `storeValue` is what the year's own payslip stored under the older per-payslip rule, so a
 * stored figure that differs moves ONCE (owner decision) and a typed or confirmed one never moves.
 * Reads only; writes nothing. @param {TaxYear} ty @param {{ ytdUnread?: boolean }} [o]  the page's own read of
 * this year's Year to Date pair failed (`ytdRead`, the coordinator's) @returns {HppFigure}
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
  // A figure of £0.00 is still an answer when the source had something to go on — payslips entered with no extra
  // pay, or a Taxable Pay with no premium in it — and "Not estimated yet" when it had nothing.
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
 * THE ONE WRITER of a year's stored premium estimate (`hppEstKey`, what the January payslip adds when ticked):
 * `hppFigureFor`'s clean figure, deleted at £0 — never a partial or unread one, which would under-state the money
 * the January payslip adds. Through the write gate, which refuses while anything is unread (paycalc-store.js).
 * @param {TaxYear} ty @param {HppFigure} r
 */
export function keepYearFigure(ty, r) {
  if (!r.ok || r.partial) return;
  if (r.storeValue != null) paySet(hppEstKey(ty), r.storeValue); else payDel(hppEstKey(ty));
}

/**
 * The year the card LEADS with on the payslip on screen (paycalc-hpp-schedule.js → hppLeadTaxYear): a year the
 * member can see (the new-starter clamp) and had a payslip in (`premiumStillToEstimate` 'none' is a joiner's year
 * before they started). @param {Period|null|undefined} p @returns {TaxYear|null}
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

/** The tax year a block of the card acts on, for the payslip on screen — what its radios, typed box, fill and
 *  confirm box write to. @param {HppBlock} block @returns {TaxYear|null} */
export function hppBlockYear(block) {
  const lead = hppLeadYear(viewedPeriod());
  return block === 'lead' ? lead : _yearAfter(lead);
}

// ── ONE YEAR PER BLOCK ───────────────────────────────────────────────────────────────────────────
// The lead block and "the one after" each have their own radios and typed box (HPP_BLOCKS), and each acts on
// ITS year only: restore fills a block from its year's saved choice, save writes that block's controls to its
// year. A radio in one block can never write the other year's choice — the bug the two-years case pins.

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

/** Fill a block from its tax year's saved choice (`premiumSource`; unreadable → 'hours'). Read through `readHppState`,
 *  which is total (this runs inside every calculate()). The typed box is left alone while it has focus, so a
 *  re-render while typing never moves the caret. @param {TaxYear|null} ty @param {HppBlock} [block] */
export function restoreHppState(ty, block = 'lead') {
  if (!ty) return;
  const s = readHppState(ty);
  const exactEl = /** @type {HTMLInputElement|null} */ (document.getElementById(HPP_BLOCKS[block].exactInput));
  if (exactEl && document.activeElement !== exactEl) exactEl.value = s.exact;
  const src = premiumSource(ty, s);
  applyHppMode(src === 'unknown' ? 'hours' : src, block);
}

/**
 * The Holiday Pay Premium card, after every calculation (calculate()). It works out the LEAD year and the viewed
 * year (`hppFigureFor`) and stores each through the one writer, BEFORE the payslip is priced — the January add
 * reads what is stored. Then it paints the lead block in full (parts 1–4) and "the one after" (parts 2–3).
 * Back pay is never added into the premium (invariant 5): every payslip is priced at its SETTLED rate, which
 * already includes the award. While something on screen is unread nothing is stored (the write gate refuses) and
 * `hold` locks the confirm box, whose read may be the failed one; `ytdRead` false is the viewed year's Year to Date
 * pair unread. @param {{ hold?: boolean, ytdRead?: boolean }} [o]
 * @returns {{ leadTy: TaxYear|null, lead: HppFigure|null }} the lead year and its figure, as the card shows them — what
 *   the result card's "Coming up" row reads (paycalc-lumps-coming.js), so the row and the card cannot disagree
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
  // The lead first: the viewed year's rough route reads the premium its January payslip carries (knownYtdLumps).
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
