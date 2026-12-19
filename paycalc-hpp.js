// @ts-check
/**
 * paycalc-hpp.js — the Holiday Pay Premium card: this tax year's estimate, from the amount source chosen.
 *
 * Owns: calcHPP (the card, and the one place this year's estimate is stored or deleted), the amount
 *   source's mode and its saved state (applyHppMode, saveHppState, restoreHppState), and the rough Year
 *   to Date route (hppFromYtdTaxable, knownYtdLumps).
 * Does NOT own: the variable-pay formula, the hours estimate and the reads of what is on record
 *   (paycalc-hpp-reads.js), last year's block (paycalc-hpp-prior.js), period arithmetic
 *   (paycalc-periods.js), settings (paycalc-settings.js), calculation engine (paycalc-app.js),
 *   back-pay (paycalc-backpay.js).
 * Edit here for: this year's figure, the amount source, the Year to Date route.
 * Do not edit here for: basic gross maths, tax/NI, period navigation, last year's block.
 */

import { HPP_FRACTION, HPP_PERCENT, taxYearForPeriod, getLondonAllowanceForPeriod, awardFromForYear, awardRatesFor } from './paycalc-calc.js';
import { CONFIG, getPeriods, currentPeriodNum, isTaxYearVisible, payslipMayBeInHand, YTD_SRC_EARLY } from './paycalc-periods.js';
import { awardGrade, periodRate, getEffectiveContr, getProRateFactor, isPeriodPriced } from './paycalc-settings.js';
import { lsGet } from './ls.js';
import { paySet, payDel } from './paycalc-store.js';
import { readSavedPeriod, hppEstKey, hppActualKey, hppModeKey, ytdSrcKey } from './paycalc-migrations.js';
import { parseSmartFloat } from './number-utils.js';
import { fmt, fdList, fdLong } from './paycalc-format.js';
import { skippedAdvice, unreadNote } from './paycalc-unread.js';
import { hppPaidInTaxYear, periodsInTaxYear, januaryPayslipInTaxYear } from './paycalc-hpp-schedule.js';
import { paidInPeriodNum, _awardBackdateDate, awardLumpNonPremium, awardWindow } from './paycalc-backpay-accrual.js';
import { resolveAuthoritativeRates } from './paycalc-backpay-state.js';
import { resolveHppForPeriod, savedPeriodPension, readHppState, _hoursEstimate, premiumStillToEstimate, estimateToStore } from './paycalc-hpp-reads.js';
import { updatePriorHpp } from './paycalc-hpp-prior.js';
/** @typedef {import('./paycalc-calc.js').TaxYear} TaxYear */
/** @typedef {import('./paycalc-periods.js').Period} Period */

// ── HPP ESTIMATOR ─────────────────────────────────────────────────────────────
// Formula from Chiltern payroll: (variable pay above basic) × 4/52 = HPP — the genuinely VARIABLE
// premiums (OT/RDW/Sun/Sat/BH/Boxing) only (see _varPayForPeriod, paycalc-hpp-reads.js).

// ── AMOUNT SOURCE ─────────────────────────────────────────────────────────────
// Three sources: 'hours' (default — the per-payslip estimator below), 'ytd' (derived FROM the Year to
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
 * THE BACK-PAY LUMP COMES OUT ONLY IN PART (owner, 10 Nov 2026). Its PREMIUM arrears are premium pay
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
    // in, because taking it out would ADD premium pay nobody earned (owner, 16 Dec 2026; extras audit O1).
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
 * @returns {{ nonPremium: number, count: number, upTo: any, unpricedAward: any, unrecordedPremium: any, unpriced: any, early: boolean }}
 *   `upTo` — the last payslip the figure covers. `unpricedAward` — the payslip carrying a back-pay
 *   lump inside the figure that the record cannot split, else null. `unrecordedPremium` — the January
 *   payslip carrying a Holiday Pay Premium inside the figure that no record holds, else null.
 *   `unpriced` — a covered payslip worked under a role with no rates, whose basic pay cannot come out.
 *   `early` — the figures were typed before any payslip of the year could be in hand (`YTD_SRC_EARLY`).
 */
function _expectedNonPremiumYtd(ty) {
  const raw = lsGet(ytdSrcKey(ty));
  // FIGURES TYPED BEFORE THE YEAR'S FIRST PAYSLIP name no payslip of it (`YTD_SRC_EARLY`): most often last
  // year's totals typed in March. Read as "no source" they were capped at the last paid payslip and taken
  // as this year's pay so far — a whole year of last year's pay priced as premium. They cover nothing here.
  if (raw === YTD_SRC_EARLY) {
    return { nonPremium: 0, count: 0, upTo: null, unpricedAward: null, unrecordedPremium: null, unpriced: null, early: true };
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
  if (unpriced) return { nonPremium: 0, count: covered.length, upTo, unpricedAward: null, unrecordedPremium: null, unpriced, early: false };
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
  const _paid  = hppPaidInTaxYear(ty, getPeriods(), CONFIG.TAX_YEARS);
  // The award's lump is priced at the grade its backdated months were worked under (awardGrade).
  const _grade = awardGrade(ty);
  const _award = _grade ? _awardLumpInYear(ty, _grade) : null;
  const _prior = _paid ? resolveHppForPeriod(lsGet(hppActualKey(_paid.taxYear)), lsGet(hppEstKey(_paid.taxYear))) : null;
  nonPremium += knownYtdLumps({
    covered, readSaved: readSavedPeriod,
    rateFor: (/** @type {Period} */ p) => /** @type {number} */ (periodRate(ty, p).rate),
    hppCarrier: _paid?.payslip ?? null,
    priorHppAmount: _prior?.amount ?? 0,
    awardCarrier: _award?.carrier ?? null,
    awardNonPremium: _award?.nonPremium ?? 0,
  });
  // A lump inside the figure that the record cannot split is NAMED on the card, never guessed.
  const unpricedAward = (_award && _award.nonPremium == null
    && covered.some(/** @param {Period} p */ p => p.num === _award.carrier.num)) ? _award.carrier : null;
  // So is a PREMIUM inside the figure that no tax year on record claims: the first year's
  // January payslip carries the year before's, which TAX_YEARS does not hold (16 Jan 2026, 2024/25's),
  // so it cannot come out. Nor can a year ON record whose premium the member has not recorded (no
  // confirmed figure and no estimate) — read as £0, it went uncaveated. A member with no payslip in
  // that year (premiumStillToEstimate's 'none') had none to record.
  // This year's January payslip, from the one schedule (invariant 4) — inside the figure only once covered.
  const _janOfYear = januaryPayslipInTaxYear(ty, getPeriods());
  const _jan = _janOfYear && covered.some(/** @param {Period} p */ p => p.num === _janOfYear.num) ? _janOfYear : null;
  const _priorKnown = !!_paid && (!!_prior?.hasActual || (_prior?.amount ?? 0) > 0 || premiumStillToEstimate(_paid.taxYear) === 'none');
  const unrecordedPremium = (_jan && !_priorKnown && getProRateFactor(_jan) > 0) ? _jan : null;
  return { nonPremium, count: covered.length, upTo, unpricedAward, unrecordedPremium, unpriced: null, early: false };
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

/** The 'ytd'-mode rough figure and its ingredients, read live from the Year to Date card.
 *  hpp is 0 when the source can't estimate (no Taxable Pay entered, figures typed before the year's
 *  first payslip, or no covered periods yet — the caller branches on taxable/early/count for the
 *  specific message). Shared by _renderHppManual and the per-radio figures (_updateModeAmounts) so
 *  the two can never disagree. @param {TaxYear} ty
 *  @returns {{ taxable: number, nonPremium: number, count: number, extra: number, hpp: number,
 *              below: boolean, upTo: any, unpricedAward: any, unrecordedPremium: any, unpriced: any, early: boolean }} */
function _ytdRoughHpp(ty) {
  const ytdPayEl = /** @type {HTMLInputElement|null} */ (document.getElementById('ytdPay'));
  const taxable  = Math.max(0, parseSmartFloat(ytdPayEl?.value ?? '') || 0);
  const { nonPremium, count, upTo, unpricedAward, unrecordedPremium, unpriced, early } = _expectedNonPremiumYtd(ty);
  return {
    taxable, nonPremium, count, upTo, unpricedAward, unrecordedPremium, unpriced, early,
    extra: Math.max(0, taxable - nonPremium),
    // "Lower than the expected basic" is a refusal, so it needs to BE lower: a figure that matches
    // the expected non-premium pay to the penny is a member with no premium pay — £0.00, not a
    // refusal decided by floating-point noise in either direction.
    below: taxable - nonPremium < -0.005,
    hpp:   (taxable > 0 && count > 0 && !unpriced && !early) ? hppFromYtdTaxable(taxable, nonPremium) : 0,
  };
}

/** The amount-source mode currently selected on the card ('hours' | 'ytd' | 'exact'; default 'hours'). */
function _hppMode() {
  const r = /** @type {HTMLInputElement|null} */ (document.querySelector('input[name="hppMode"]:checked'));
  return r ? r.value : 'hours';
}

/** Reflect a mode into the DOM: tick its radio and show only the matching input group. Exported so
 *  the coordinator can restore a saved mode. @param {string} [mode] */
export function applyHppMode(mode = '') {
  const m = mode || _hppMode();
  const radio = /** @type {HTMLInputElement|null} */ (document.getElementById(
    m === 'ytd' ? 'hppModeYtd' : m === 'exact' ? 'hppModeExact' : 'hppModeHours'));
  if (radio) radio.checked = true;
  const ytdWrap   = document.getElementById('hppYtdWrap');
  const exactWrap = document.getElementById('hppExactWrap');
  if (ytdWrap)   ytdWrap.hidden   = m !== 'ytd';
  if (exactWrap) exactWrap.hidden = m !== 'exact';
}

/**
 * Tax years whose saved amount-source choice was UNREADABLE when restored and has not been chosen
 * again since. The card falls back to the hours estimate, and until the member picks
 * an option calcHPP neither overwrites the stored figure — which may be their own typed premium,
 * feeding the January payslip — nor stays silent about why the card shows something else.
 * @type {Set<string>}
 */
const _hppChoiceUnreadable = new Set();

/** Persist the card's mode + the exact-figure input for a tax year (one JSON blob). The 'ytd' mode
 *  has no input of its own (it reads the Year to Date card), so only the mode + exact are stored. @param {TaxYear} ty */
export function saveHppState(ty) {
  if (!ty) return;
  const exactEl = /** @type {HTMLInputElement|null} */ (document.getElementById('hppExactAmt'));
  paySet(hppModeKey(ty), JSON.stringify({ mode: _hppMode(), exact: exactEl ? exactEl.value : '' }));
  _hppChoiceUnreadable.delete(ty.label);   // the member has chosen again
}

/** Restore a tax year's saved mode + exact-figure input into the DOM (called before calcHPP reads it
 *  on a period/year change). Missing or unreadable → default 'hours'. Read through `readHppState`,
 *  which is total: this runs inside start-up (onPeriodChange), where a throw breaks every load. @param {TaxYear} ty */
export function restoreHppState(ty) {
  const s = readHppState(ty);
  if (ty) { if (s.damaged) _hppChoiceUnreadable.add(ty.label); else _hppChoiceUnreadable.delete(ty.label); }
  const exactEl = /** @type {HTMLInputElement|null} */ (document.getElementById('hppExactAmt'));
  if (exactEl) exactEl.value = s.exact;
  applyHppMode(s.mode === 'ytd' || s.mode === 'exact' ? s.mode : 'hours');
}

/** The status-word label: bare "Estimated" when a prior-year subhead carries the year, else the
 *  self-contained form. The member's OWN figure ('exact' mode) is not an estimate, so it is labelled
 *  as theirs; the two estimate modes ('hours', 'ytd') keep "Estimated". @param {TaxYear} ty @param {string} [mode] */
function _hppLabelText(ty, mode = 'hours') {
  const idx = CONFIG.TAX_YEARS.findIndex(t => t.label === ty.label);
  const hasPrior = idx > 0 && isTaxYearVisible(CONFIG.TAX_YEARS[idx - 1]);
  if (mode === 'exact') return hasPrior ? 'Your figure' : `Your ${ty.label} Holiday Pay Premium`;
  return hasPrior ? 'Estimated' : `Estimated ${ty.label} Holiday Pay Premium`;
}

/** The "how it's calculated" explainer, shared by both modes (it describes what HPP IS). @param {TaxYear} ty */
function _hppNoteHtml(ty) {
  return `<strong>How it’s calculated (confirmed by Chiltern payroll):</strong> Your pay above basic — all your overtime, Rest Day Working, Sunday, Bank Holiday Overtime and Boxing Day pay, and the extra quarter on rostered Saturdays and bank holidays — × ${HPP_PERCENT} (that’s 4 weeks' leave out of 52). Basic pay, London Allowance, peer training, expenses and bonuses are not included. This estimate covers the <strong>tax year ${ty.label}</strong> — Chiltern will pay it in <strong>January ${ty.hppPaidJan}</strong>, and it shows as <strong>Holiday Pay Premium</strong> on that payslip. The more of your payslips you enter above, the closer this gets to the full-year figure.`;
}

/** Store this year's estimate, or delete it when it rounds to nothing (`estimateToStore`, the one test) —
 *  through the write gate, which refuses while anything is unread. @param {TaxYear} ty @param {number} hpp */
function _keepEstimate(ty, hpp) {
  const v = estimateToStore(hpp);
  if (v != null) paySet(hppEstKey(ty), v); else payDel(hppEstKey(ty));
}

/** Render the current-year card from a NON-hours source and persist its figure to hppEstKey, used by the
 *  take-home and rollover like the hours figure; deleted at zero so an emptied source leaves no stale one.
 *  - 'ytd'   : derive a ROUGH premium figure from the Year to Date card's Taxable Pay (#ytdPay).
 *  - 'exact' : the member's own entered figure (#hppExactAmt). `ytdRead`: calcHPP's.
 *  Nothing is stored or deleted while anything is unread: the write gate refuses it (paycalc-store.js).
 *  @param {TaxYear} ty @param {string} mode @param {{ ytdRead?: boolean }} [o] */
function _renderHppManual(ty, mode, { ytdRead = true } = {}) {
  const amountEl = document.getElementById('hppAmount');
  const basisEl  = document.getElementById('hppBasis');
  /** Store the figure, or delete it at zero — through the write gate, which refuses while anything is unread. @param {number} hpp */
  const keep = (hpp) => _keepEstimate(ty, hpp);

  if (mode === 'ytd') {
    // The Taxable Pay box is blank because its read failed: no figure, and never "fill in" the card.
    if (!ytdRead) { if (amountEl) amountEl.textContent = '£–'; if (basisEl) basisEl.textContent = unreadNote('ytd'); return; }
    const y = _ytdRoughHpp(ty);
    if (y.taxable <= 0) {
      keep(0);
      if (amountEl) amountEl.textContent = '£–';
      if (basisEl)  basisEl.textContent  = 'Fill in the Year to Date Figures card above (Taxable Pay) to use this';
      return;
    }
    // Figures typed before any payslip of this year could be in hand cover none of it (`YTD_SRC_EARLY`):
    // no figure, and the card above is where the member says which payslip they really came from.
    if (y.early) {
      keep(0);
      if (amountEl) amountEl.textContent = '£–';
      if (basisEl)  basisEl.textContent  = `Your Year to Date figures were entered before your first ${ty.label} payslip, so they can’t be used for this. In the Year to Date Figures card above, choose which payslip they came from, or copy in the figures from your latest payslip.`;
      return;
    }
    // Zero covered periods (a tax year that hasn't started yet — reachable once next year is added
    // to TAX_YEARS ahead of April, as each new award year is): nonPremium would be 0 and the WHOLE
    // Taxable Pay would be presented as premium — wildly overstated. Refuse to estimate instead.
    if (y.count === 0) {
      keep(0);
      if (amountEl) amountEl.textContent = '£–';
      if (basisEl)  basisEl.textContent  = `No ${ty.label} payslips have been paid yet, so there’s nothing to estimate from — try again once the year is under way.`;
      return;
    }
    // A covered payslip under a role with no rates: its basic pay cannot come out, so no figure.
    if (y.unpriced) {
      keep(0);
      if (amountEl) amountEl.textContent = '£–';
      if (basisEl)  basisEl.textContent  = `Your Year to Date pay includes your ${fdLong(y.unpriced.payday)} payslip, which this calculator can’t estimate for your grade then, so it can’t work out the premium from it — enter the figure yourself instead.`;
      return;
    }
    const { extra, hpp } = y;
    keep(hpp);
    if (amountEl) amountEl.textContent = y.below ? '£–' : fmt(hpp);
    if (basisEl) {
      // A back-pay lump in the figure that the record cannot split is SAID, never guessed out (owner).
      const c = y.unpricedAward;
      const lumpNote = c
        ? ` <span class="hpp-partial-hint">This may include back pay: the pay-rise lump on your ${fdLong(c.payday)} payslip is part of your Year to Date pay, and the rates needed to take it out aren’t on record, so this figure may be too high.</span>`
        : '';
      // Last year's premium inside the figure, when no record says how much it was: said, never guessed out.
      const u = y.unrecordedPremium;
      const premiumNote = u
        ? ` <span class="hpp-partial-hint">This may be a little high: your Year to Date pay includes any Holiday Pay Premium on your ${fdLong(u.payday)} payslip, and the calculator has no record of that to take out.</span>`
        : '';
      // What the figure COVERS, said: a part-year figure for a year that has ended reads as low.
      const yearLast = /** @type {Period} */ (periodsInTaxYear(ty, getPeriods()).pop());
      const part = y.upTo && yearLast && y.upTo.num < yearLast.num && payslipMayBeInHand(yearLast)
        // Either way round (4 Dec 2026): figures from that payslip make it LOW, and figures from a later one
        // read against it make it HIGH — so the sentence names the payslip it assumed and how to change it.
        ? ` <span class="hpp-partial-hint">It reads your figures as coming from that payslip, so it covers ${ty.label} only up to there. If they are from a later payslip, choose it under “From which payslip?” in the Year to Date card — the Year to Date pay on your ${fdLong(yearLast.payday)} payslip covers the whole year.</span>` : '';
      basisEl.innerHTML = !y.below
        ? `Rough estimate from your Year to Date pay up to your ${fdLong(y.upTo.payday)} payslip: ${fmt(extra)} premium pay (the part of your Year to Date Taxable Pay above the basic pay and London Allowance you’d expect after pension) × ${HPP_PERCENT} · due January ${ty.hppPaidJan} <span class="hpp-partial-hint">This is an approximation from your Year to Date pay — for the accurate figure, fill in your hours on each payslip in the calculator and choose “From your payslips in the calculator”.</span>${part}${lumpNote}${premiumNote}`
        : `Your Year to Date Taxable Pay looks lower than the expected basic pay, so there’s no premium to estimate from it — fill in your hours on each payslip in the calculator instead, or enter the figure yourself.`;
    }
    return;
  }

  // 'exact' — the member's own figure.
  const exactEl = /** @type {HTMLInputElement|null} */ (document.getElementById('hppExactAmt'));
  const hpp     = Math.max(0, parseSmartFloat(exactEl?.value ?? '') || 0);
  keep(hpp);
  if (amountEl) amountEl.textContent = hpp > 0 ? fmt(hpp) : '£–';
  if (basisEl)  basisEl.textContent  = hpp > 0
    ? `Entered by you · due January ${ty.hppPaidJan}`
    : 'Enter your Holiday Pay Premium figure above';
}

/** Name a figure by its ROLE (`data-row`; paycalc-breakdown.js's header says what reads it). A stand-in element
 *  with no attributes (a unit test's) is left alone. @param {Element|null} el @param {string} key */
function _markRow(el, key) { if (typeof el?.setAttribute === 'function') el.setAttribute('data-row', key); }

/** Each amount source's figure's role key, before its year (`data-row`). */
const _MODE_ROW = /** @type {Record<string, string>} */ ({ hppModeHoursAmt: 'hpp-mode-hours', hppModeYtdAmt: 'hpp-mode-ytd', hppModeExactAmt: 'hpp-mode-exact' });

/**
 * Print each amount-source's CURRENT figure beside its radio, so choosing a mode is informed — and a
 * big gap between "from my payslips" and "from Year to Date" itself signals incomplete hours.
 * Estimates carry a leading "≈"; the member's own figure is plain; a source with nothing shows nothing.
 * @param {TaxYear} ty @param {{ hpp: number, pCount: number }} hoursRes
 */
function _updateModeAmounts(ty, hoursRes) {
  // Each figure's `data-row` names its ROLE and its year, never its words (paycalc-breakdown.js's header).
  const set = /** @param {string} id @param {string} txt */ (id, txt) => {
    const el = document.getElementById(id);
    if (el) { el.textContent = txt; _markRow(el, `${_MODE_ROW[id]}-${ty.label}`); }
  };
  set('hppModeHoursAmt', (hoursRes.pCount > 0 && hoursRes.hpp > 0) ? `≈ ${fmt(hoursRes.hpp)}` : '');
  const _ytd = _ytdRoughHpp(ty);
  set('hppModeYtdAmt', Math.round(_ytd.hpp * 100) > 0 ? `≈ ${fmt(_ytd.hpp)}` : '');
  const exactEl = /** @type {HTMLInputElement|null} */ (document.getElementById('hppExactAmt'));
  const exact   = Math.max(0, parseSmartFloat(exactEl?.value ?? '') || 0);
  set('hppModeExactAmt', exact > 0 ? fmt(exact) : '');
}

/**
 * Compute and display the HPP estimate for the current tax year, after every calculation (calculate()).
 * Back pay is deliberately NOT added into the premium here (invariant 5): every period is priced at
 * its SETTLED (post-award) rate (settledRateFor), which already includes the award uplift — the
 * lump's variable portion — so adding the lump would count it twice. The paid-in tick still adds the
 * lump to that period's TAKE-HOME. London accrues none (invariant 6).
 * While something on screen is UNREAD (paycalc-unread.js rule 4) it shows, but stores and deletes nothing,
 * here or in last year's block (an unread Taxable Pay box read as £0 deleted the stored premium): the
 * write gate refuses (paycalc-store.js). `hold` is that state, and locks last year's confirm box (its
 * read may be the failed one); `ytdRead` false is the Taxable Pay box unread. @param {{ hold?: boolean, ytdRead?: boolean }} [o]
 */
export function calcHPP({ hold = false, ytdRead = true } = {}) {
  const allPeriods = getPeriods();

  const pNum    = currentPeriodNum();
  const curP    = allPeriods.find(/** @param {Period} x */ x => x.num === pNum);
  const ty      = taxYearForPeriod(curP);

  // Label + explainer are set once, up front. The explainer is the same in every amount-source mode;
  // the label says "Estimated" for the two estimates and names the member's own figure as theirs.
  const _mode = _hppMode();
  const _labelEl = document.getElementById('hppLabel');
  if (_labelEl) _labelEl.textContent = _hppLabelText(ty, _mode);
  const _noteEl = document.getElementById('hppNote');
  if (_noteEl) _noteEl.innerHTML = _hppNoteHtml(ty);

  // The viewed year's premium figure, by its ROLE and year (`data-row`; paycalc-breakdown.js's header). Its
  // text is written below on every path.
  _markRow(document.getElementById('hppAmount'), `hpp-est-${ty.label}`);

  // The hours estimate is computed in EVERY mode (it feeds the per-radio figures); persistence stays
  // strictly per-mode below — only the ACTIVE mode's figure is written to hppEstKey.
  const hoursRes = _hoursEstimate(ty, allPeriods);
  _updateModeAmounts(ty, hoursRes);

  // Manual amount sources ('ytd' / 'exact') short-circuit the per-payslip estimator below.
  if (_mode !== 'hours') { _renderHppManual(ty, _mode, { ytdRead }); updatePriorHpp(ty, { hold }); return; }

  const { hpp, totalVar, pCount, usingActuals, skipped: _skipped } = hoursRes;
  const _skipAdvice = skippedAdvice({ unread: hoursRes.unread, damaged: _skipped.length - hoursRes.unread }, { noun: 'period' });
  const amountEl = document.getElementById('hppAmount');
  const basisEl  = document.getElementById('hppBasis');

  // Persist the running estimate so it survives into the next tax year; delete it at zero so a
  // stale figure is not added to the January payslip after entries are cleared. Only when the
  // computation was CLEAN: with periods skipped as corrupt, `hpp` is UNDER-stated, so neither
  // overwrite nor delete a stored figure (the card still SHOWS it, with the "may be too low"
  // warning). Nor while this year's saved CHOICE is unreadable: hours mode is then a fallback
  // nobody chose, and the stored figure may be the member's own.
  const _choiceLost = _hppChoiceUnreadable.has(ty.label);
  if (_skipped.length === 0 && !_choiceLost) {
    _keepEstimate(ty, hpp);
  }

  // The status-word label ("Estimated" / self-contained form) was set up front via _hppLabelText.
  if (pCount === 0) {
    if (amountEl) amountEl.textContent = '£–';
    if (basisEl)  basisEl.textContent  = 'Enter your hours on each payslip above to calculate';
    // EVERY readable period failed to parse — the worst case must not be the silent one (the
    // partial-corruption warning below only renders on the non-empty branch).
    if (_skipped.length && basisEl) {
      basisEl.innerHTML += ` <span class="pay-skip-warn"><span aria-hidden="true">⚠️</span> Couldn’t read ${_skipped.length} saved payslip${_skipped.length > 1 ? 's' : ''}, so no premium could be calculated — ${_skipAdvice}.</span>`;
    }
  } else {
    if (amountEl) amountEl.textContent = fmt(hpp);
    if (basisEl) {
      // Show pCount OUT OF the year's total payslips, so a member with only a few entered sees WHY
      // the figure is small (a partial estimate looks authoritative).
      const _total = hoursRes.total;
      // When entered periods include FUTURE payslips (calendar-filled ahead of time), say so, or the
      // count clashes with the Year to Date card's "4 of 4 paid" frame.
      const _upcoming = pCount - hoursRes.paidCount;
      const _countPhrase = _upcoming > 0
        ? `${hoursRes.paidCount} paid and ${_upcoming} upcoming ${hoursRes.paidCount + _upcoming === 1 ? 'payslip' : 'payslips'} entered`
        : `${pCount} of ${_total} payslip${_total !== 1 ? 's' : ''} entered`;
      basisEl.textContent = usingActuals
        ? `All ${pCount} payslips of ${ty.label} · ${fmt(totalVar)} extra pay × ${HPP_PERCENT} · from your payslips · due January ${ty.hppPaidJan}`
        : `${_countPhrase} · ${fmt(totalVar)} extra pay × ${HPP_PERCENT} · due January ${ty.hppPaidJan}`;
      // Clean partial (no unreadable periods): nudge the member that the estimate isn't the
      // full-year figure yet, NAMING the paid payslips still empty so "N of M" is actionable.
      // All paid payslips entered → say so; only future ones remain.
      if (!usingActuals && _skipped.length === 0 && pCount < _total) {
        const _miss = hoursRes.missingPaid;
        basisEl.innerHTML += ` <span class="hpp-partial-hint">${_miss.length
          ? `Not entered yet: ${fdList(_miss)}. For the full-year figure, fill in your hours on each payslip of the year.`
          : `You’re up to date — later payslips join the estimate as the year goes on.`}</span>`;
      }
    }
    // A corrupt saved period was excluded, so this premium may be too low — surface it rather than
    // quietly under-stating money (no-silent-caps). Rare: only malformed localStorage trips it.
    if (_skipped.length && basisEl) {
      basisEl.innerHTML += ` <span class="pay-skip-warn"><span aria-hidden="true">⚠️</span> Couldn’t read ${_skipped.length} saved payslip${_skipped.length > 1 ? 's' : ''}, so this may be too low — ${_skipAdvice}.</span>`;
    }
  }
  if (_choiceLost && basisEl) {
    const kept = resolveHppForPeriod(null, lsGet(hppEstKey(ty))).amount;
    basisEl.innerHTML += ` <span class="pay-skip-warn"><span aria-hidden="true">⚠️</span> Your saved choice of where this figure comes from couldn’t be read, so this shows the estimate from your hours. ${kept > 0
      ? `Your saved figure of ${fmt(kept)} stays in use until you choose an option above.`
      : 'Choose an option above to keep one.'}</span>`;
  }

  // The "how it's calculated" note was set up front via _hppNoteHtml (shared with the manual modes).
  updatePriorHpp(ty, { hold });
}
