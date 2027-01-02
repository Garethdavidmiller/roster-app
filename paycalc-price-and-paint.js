// @ts-check
/**
 * paycalc-price-and-paint.js — the Pay Calculator's ONE price-and-paint pass: the payslip on screen read from the
 * form, priced, and every figure that follows from it written to the page.
 *
 * Owns: `calculate()` — the ORDER the pass runs in (the rate and the unread checks first, the HPP card before the
 * premium is read, the pricing before anything is painted) and what it paints.
 * Does NOT own: any rule it applies. What the payslip is priced ON is `takeHomeInputs`, the pricing `pricePayslip`
 * and the gross `payslipGross` (paycalc-calc.js); the words and markup are the imported modules'. The coordinator's
 * state is handed in.
 * A new pay RULE goes in one of those modules, where a test can call it; the static guards that this pass hands them
 * the right values read THIS file (paycalc-calc, paycalc-money-banner and paycalc-year-summary tests).
 *
 * VIEWING NEVER SAVES (paycalc.md invariant 11): nothing here writes a payslip's entries. The only stores it can reach
 * are calcHPP's and readPayslipHpp's, through the write gate (paycalc-store.js), which refuses while anything is
 * unread — and a refused read here makes the page unread (`becomeUnread`) before anything is priced.
 */

import { formatISO, londonNow } from './date-format.js';
import { parseAmountOrNull } from './number-utils.js';
import { RATE_125, RATE_150, RATE_300, taxYearForPeriod, getThresholds, payslipGross, pricePayslip, takeHomeInputs } from './paycalc-calc.js';
import { lsGetChecked } from './ls.js';
import { unreadNow } from './paycalc-store.js';
import {
  currentPeriodNum, periodByNum, hasBoxingDay, hasBankHoliday, getPeriods,
  isTaxYearVisible, payslipMayBeInHand, payslipCanBeChecked, payslipToCheck,
} from './paycalc-periods.js';
import { ytdUpdateFrom, ytdHelpsNextPayslip, taxIsRough } from './paycalc-ytd-source.js';
import {
  getEffectiveContr, getLoggedMember, getProRateFactor, periodDefaultPension, unpricedLineFor, settingsRead, periodRate, gradeRates,
} from './paycalc-settings.js';
import { asSignedInMember } from './paycalc-grade-setting.js';
import { calcHPP } from './paycalc-hpp.js';
import { readPayslipHpp } from './paycalc-hpp-reads.js';
import { premiumSource, premiumStillToEstimate } from './paycalc-hpp-rough.js';
import { hppPayslipForTaxYear } from './paycalc-hpp-schedule.js';
import { viewedAwardTaxYear, awardMayLandOn, bpState } from './paycalc-backpay.js';
import { SK, ytdSrcKey, readPayslipActuals, isActualsDev } from './paycalc-migrations.js';
import { fdShort, fmt, HM_PAIRS, HOURS_LABELS } from './paycalc-format.js';
import { renderYearCard } from './paycalc-year-card.js';
import { paintTaxCodeWarning, setHtml } from './paycalc-inputs.js';
import { readOtherAdj, syncNoSpecialTick } from './paycalc-form-data.js';
import { buildSummaryRows, buildLoanLines, scottishStandIn, buildBreakdownRows, buildProvChips, buildBreakBar, notEnteredNames, notEnteredRow } from './paycalc-breakdown.js';
import { renderResultHeadline, renderYtdLine, renderUnpricedPayslip } from './paycalc-result-headline.js';
import { backPayBannerCopy, hppBannerCopy, paintBanner, paintComing } from './paycalc-money-banner.js';
import { lumpsComing, comingRowsHtml, ytdNudgeLump } from './paycalc-lumps-coming.js';
import { unreadNote } from './paycalc-unread.js';
import { checkFigures, hoursAsSlip } from './paycalc-check.js';
import { checkKey, lastToCheck, nextToAsk, otherPayslips, payslipName } from './paycalc-check-saved.js';
import { updateYtdNote } from './paycalc-ytd-card.js';
import { ytdPayoff } from './paycalc-ytd-payoff.js';
import { isCalendars, rowHours, rowSaysNone } from './paycalc-hours-rows.js';

/**
 * The "Coming up" rows for the payslip on screen (paycalc-lumps-coming.js → lumpsComing). The premium's figure is the
 * one calcHPP painted, so the row's £ is the card's. Reads only.
 * @param {import('./paycalc-periods.js').Period} p
 * @param {ReturnType<typeof calcHPP>|null} card  calcHPP's answer (null when it did not run)
 * @param {{ hpp: boolean, bp: boolean }} greenNote  each lump's green note is showing
 * @returns {string} the rows' markup
 */
function _comingFacts(p, card, greenNote) {
  const ty = card?.leadTy ?? null;
  const bp = bpState();
  return comingRowsHtml(lumpsComing({
    p, now: londonNow(), greenNote,
    hpp: ty ? { ty, carrier: hppPayslipForTaxYear(ty, getPeriods()), visible: isTaxYearVisible(ty),
      still: premiumStillToEstimate(ty), figure: card?.lead ?? null } : null,
    bp: { ...bp, awardTy: viewedAwardTaxYear(), paidIn: periodByNum(bp.pNum) ?? null },
  }));
}

/**
 * What the payslip check is told of this payslip besides its figures (paycalc-check-card.js → CheckPass). `lumps`: money it
 * carries that waits to be ticked into the estimate: a premium already on record, or back pay. `premium`: the one it carries, asked for until it is.
 * @param {{ p: import('./paycalc-periods.js').Period, ty: import('./paycalc-calc.js').TaxYear, ytdCopy: import('./paycalc-periods.js').Period|null, ytdFrom: string,
 *   usingCumulative: boolean, code: string,
 *   recognised: boolean, hpp: ReturnType<typeof readPayslipHpp>, premiumIn: number, backPayHere: boolean, backPay: number,
 *   backPayIn: number }} o
 */
function _checkFacts({ p, ty, ytdCopy, ytdFrom, usingCumulative, code, recognised, hpp, premiumIn, backPayHere, backPay, backPayIn }) {
  /** @type {{ k: 'hpp'|'bp', amount: number }[]} */ const lumps = [];
  const premium = hpp.ty && isTaxYearVisible(hpp.ty) ? { estimate: hpp.hasActual ? 0 : hpp.amount, actual: hpp.hasActual ? hpp.amount : null } : null;
  if (premium?.actual && !premiumIn) lumps.push({ k: 'hpp', amount: premium.actual });
  if (backPayHere && !backPayIn) lumps.push({ k: 'bp', amount: backPay });
  const inHand = payslipCanBeChecked(p);
  return { key: checkKey(p), inHand, day: fdShort(p.payday), due: p.num === payslipToCheck()?.num, last: lastToCheck(p), payslip: payslipName(p), next: nextToAsk(p),
    ...(inHand ? otherPayslips(p) : { owed: [], since: {} }),
    hasBh: hasBankHoliday(p), hasBox: hasBoxingDay(p), premium, hasBp: awardMayLandOn(p), rough: taxIsRough({ p, ty, taxCode: code, inUse: usingCumulative }), code, recognised, lumps,
    ytd: { copy: ytdCopy ? fdShort(ytdCopy.payday) : '', from: usingCumulative ? ytdFrom : '', next: ytdHelpsNextPayslip(p, ty, code) } };
}

/**
 * The two STORED answers the pass prices on beside the boxes: the payslip the Year to Date figures came from and the
 * loans' stop. Read CHECKED (paycalc-unread.js rule 1), or a refused read prices the payslip on "none on record".
 * @param {import('./paycalc-calc.js').TaxYear} ty
 * @returns {{ unread: import('./paycalc-unread.js').UnreadPart|null, ytdSrc: number, slStop: string|null }}
 *   `unread` — the part whose read storage refused
 */
function _storedAnswers(ty) {
  const src = lsGetChecked(ytdSrcKey(ty)), stop = lsGetChecked(SK.slPaidOff);
  return { unread: !src.ok ? 'ytd' : !stop.ok ? 'settings' : null, ytdSrc: parseInt(src.value ?? '', 10) || 0, slStop: stop.value };
}

/** What a box holds: null when it is blank or cannot be read, never 0. @param {string} id */
const _typed = id => parseAmountOrNull(/** @type {HTMLInputElement|null} */ (document.getElementById(id))?.value);

/** A payslip's payday in words, by its number; '' for none. @param {number} pNum */
const _paidOn = pNum => { const p = pNum ? periodByNum(pNum) : null; return p ? fdShort(p.payday) : ''; };

/** Show an element, or hide it. @param {string} id @param {boolean} shown */
const _show = (id, shown) => { const el = document.getElementById(id); if (el) el.hidden = !shown; };

/**
 * The loan settings as they stand on screen, and the two rows that only a loan has.
 *
 * Plan 5 is not repayable before 2026/27: the option is disabled where the year's thresholds have no plan5 key, but an
 * existing selection is NOT reset (it computes £0 and the summary's loan row explains it). One undergraduate plan AND
 * a Postgraduate Loan can be repaid together. The skip and the stop apply to both; a member whose loans end apart uses
 * the skip for the gap.
 * @param {ReturnType<typeof getThresholds>} thresholds
 * @returns {{ plan: string, planLabel: string, pgLoan: boolean, slSkip: boolean, stopShown: string|null }}
 *   `stopShown`: null when the select shows nothing: that is "not shown", never "No" (takeHomeInputs, rule 4)
 */
function _loansOnScreen(thresholds) {
  const sel  = /** @type {HTMLSelectElement} */ (document.getElementById('studentLoan'));
  const plan5 = /** @type {HTMLOptionElement|null} */ (sel.querySelector('option[value="plan5"]'));
  if (plan5) plan5.disabled = !(/** @type {Record<string, any>} */ (thresholds.sl)).plan5;
  const pgLoan = /** @type {HTMLInputElement} */ (document.getElementById('pgLoanCheck')).checked;
  const none = sel.value === 'none' && !pgLoan;
  document.getElementById('slSkipRow')?.classList.toggle('hidden', none);
  document.getElementById('slPaidOffField')?.classList.toggle('hidden', none);
  const stop = /** @type {HTMLSelectElement|null} */ (document.getElementById('slPaidOffFrom'));
  return { plan: sel.value, planLabel: sel.selectedOptions[0]?.textContent?.trim() ?? sel.value, pgLoan,
    slSkip: /** @type {HTMLInputElement} */ (document.getElementById('slSkipCheck')).checked,
    stopShown: stop && stop.selectedIndex !== -1 ? stop.value : null };
}

/**
 * The two OPT-IN MONEY BANNERS (paycalc-money-banner.js): right only while "available" never means "added".
 * @param {{ p: import('./paycalc-periods.js').Period, bp: ReturnType<typeof bpState>, bpAvailable: boolean, bpThisPeriod: number,
 *   hpp: ReturnType<typeof readPayslipHpp>, hppAvailable: boolean, hppForPeriod: number }} o
 */
function _paintGreenNotes({ p, bp, bpAvailable, bpThisPeriod, hpp, hppAvailable, hppForPeriod }) {
  const inHand = payslipMayBeInHand(p);
  paintBanner({
    rootId: 'bpActiveBanner', textId: 'bpBannerText', tickId: 'bpBannerTick', noteId: 'bpBannerNote',
    available: bpAvailable, included: bp.included,
    copy: backPayBannerCopy({
      thisPeriod: bpThisPeriod, amount: bp.amount, isEstimate: bp.isEstimate, fromPayslip: bp.fromPayslip, missing: bp.missing,
      aprilYear: bpAvailable ? viewedAwardTaxYear().label.slice(0, 4) : '', inHand,
    }),
  });
  paintBanner({
    rootId: 'hppActiveBanner', textId: 'hppBannerText', tickId: 'hppBannerTick', noteId: 'hppBannerNote',
    available: hppAvailable, included: hpp.included,
    copy: hppBannerCopy({ forPeriod: hppForPeriod, amount: hpp.amount, isEstimate: hpp.isEstimate, inHand }),
    tickYear: hpp.ty?.label,
  });
}

/** Each hours row's badge and its multiplier. @type {[string, number, string][]} */
const BADGES = [['sat', RATE_125, '1.25'], ['bh', RATE_125, '1.25'], ['bhot', RATE_125, '1.25'], ['ot', RATE_125, '1.25'],
  ['rdw', RATE_125, '1.25'], ['sun', RATE_150, '1.5'], ['box', RATE_300, '3']];
/** The badges: the multiplier and its £ an hour on THIS payslip — the multiplier alone with no rate, never CEA's £
 *  or the last payslip's (invariant 13). @param {number|null} rate */
function updateBadges(rate) {
  for (const [row, r, mult] of BADGES) {
    /** @type {HTMLElement} */ (document.getElementById(`badge-${row}`)).textContent = rate == null ? `${mult}×` : `${mult}×  ·  £${(rate * r).toFixed(2)}/hr`;
  }
}

/** The share-of-pay bar and its legend above the summary (buildBreakBar); no pay, neither shows.
 *  @param {{ gross:number, pension:number, tax:number, ni:number, sl:number, net:number }} figures */
function updateBreakBar(figures) {
  const bar = document.getElementById('payBreakBar'), legend = document.getElementById('payBreakLegend');
  const b = bar && legend ? buildBreakBar(figures) : null;
  bar?.classList.toggle('pbb-visible', !!b);
  legend?.classList.toggle('pbb-visible', !!b);
  if (b && bar && legend) { setHtml(bar, b.bar); setHtml(legend, b.legend); }
}

/**
 * Draw a priced payslip: the warnings, the £, the summary, the bar and the ledger. Paints; prices and reads nothing.
 * @param {{ p: import('./paycalc-periods.js').Period, ty: import('./paycalc-calc.js').TaxYear, thresholds: ReturnType<typeof getThresholds>, rate: number,
 *   parts: ReturnType<typeof payslipGross>, peer: number, otherAdj: number, bp: ReturnType<typeof bpState>, hpp: ReturnType<typeof readPayslipHpp>,
 *   bpThisPeriod: number, hppForPeriod: number, grossWithBp: number, pension: number, priced: ReturnType<typeof pricePayslip>, ytdSrc: number, ytdFrom: string,
 *   loans: { plan: string, planLabel: string, pgLoan: boolean, slSkip: boolean, slPaidOff: boolean, paidOffDay: string } }} pass
 * @param {{ ledger: string|null }} drawn  the ledger as last written, so an unchanged one is not parsed again
 */
function _paintEstimate({ p, ty, thresholds, rate, parts, peer, otherAdj, bp, hpp, bpThisPeriod, hppForPeriod, grossWithBp, pension, priced, ytdSrc, ytdFrom, loans }, drawn) {
  const r125 = rate * RATE_125, r150 = rate * RATE_150, r300 = rate * RATE_300;
  const { plan, planLabel, pgLoan, slSkip, slPaidOff, paidOffDay } = loans;
  const { london: LONDON, satHrs, bhHrs, bhOtHrs, oHrs, rHrs, sHrs, bHrs,
          gross, satCapped, bhCapped, nonBhNorm,
          gBasicNorm, gBasicSat, gBankHol, gBhOt, gOvertime,
          gRdw, gSunday, gBoxing, gPeer } = parts;
  const {
    sacGross, ni, slUnder, slPost, sl, net,
    tax, usingCumulative, refund: taxRefund, code: taxCodeUsed, recognised: taxCodeKnown,
    payLimited: taxPayLimited, ytdMisfit: taxYtdMisfit, taxStandalone,
  } = priced;
  paintTaxCodeWarning({ code: taxCodeUsed, recognised: taxCodeKnown });   // a code priced on 1257L says so
  // "In use" is what computeTax did; "For the premium" the year's SAVED premium source, never the boxes.
  updateYtdNote(ty, p, ytdSrc, usingCumulative, taxCodeUsed, !!taxYtdMisfit, premiumSource(ty));

  const slLines = buildLoanLines({
    sacGross, plan, planLabel, pgLoan, slUnder, slPost, slSkip,
    slPaidOff, paidOffDay, sl: thresholds.sl, tyLabel: ty.label,
  });

  updateBreakBar({ gross: grossWithBp, pension, tax, ni, sl, net });

  /** @type {HTMLElement} */ (document.getElementById('netDisplay')).textContent = fmt(net);
  /** @type {HTMLElement} */ (document.getElementById('pensionRef')).textContent = pension.toFixed(2);
  // No pension, no note: Taxable Pay then equals Total pay.
  /** @type {HTMLElement} */ (document.getElementById('payslipNote')).hidden = !(pension > 0);

  const _chipsEl = document.getElementById('provChips');
  if (_chipsEl) {
    setHtml(_chipsEl, buildProvChips({
      usingCumulative,
      srcLabel: ytdFrom,
      bpAmount: bpThisPeriod, hppAmount: hppForPeriod,
      hoursFromCalendar: HM_PAIRS.some(({ cat }) => isCalendars(cat)),
    }));
  }

  setHtml(/** @type {HTMLElement} */ (document.getElementById('summary')), buildSummaryRows({
    _bpThisPeriod: bpThisPeriod, _hppForPeriod: hppForPeriod, gross, grossWithBp, _bpIsEstimate: bp.isEstimate, _hppIsEstimate: hpp.isEstimate,
    pension, sacGross, usingCumulative, tax, ni, slLines, net, taxRefund,
    taxCode: taxCodeUsed, taxCodeRecognised: taxCodeKnown, taxPayLimited, taxYtdMisfit, ytdFrom,
    // Gated on what computeTax DID, never on the boxes.
    ytdPayoffLine: ytdPayoff({ usingCumulative, refund: taxRefund, payLimited: taxPayLimited, tax, taxStandalone }),
    taxStandIn: scottishStandIn(taxCodeUsed, thresholds.scottishTax, ty.label),
  }));

  // The ledger, and under it — on paper only — the rows it omits because they hold nothing: a printed estimate must
  // still say what was left out.
  const bd = buildBreakdownRows({
    nonBhNorm, rate, gBasicNorm, satCapped, r125, gBasicSat, bhCapped, gBankHol,
    bhOtHrs, gBhOt, oHrs, gOvertime, rHrs, gRdw, sHrs, r150, gSunday, bHrs, r300, gBoxing,
    peer, gPeer, LONDON, otherAdj, slSkip, slPaidOff, plan, pgLoan, usingCumulative,
    _bpThisPeriod: bpThisPeriod, _bpIsEstimate: bp.isEstimate, _hppForPeriod: hppForPeriod, _hppIsEstimate: hpp.isEstimate,
    paidOffDay, ytdFrom,
    gross, grossWithBp,   // the Total pay the summary shows, for the ledger's penny note
  }) + notEnteredRow(notEnteredNames({ satHrs, sHrs, bhHrs, bhOtHrs, oHrs, rHrs, bHrs, peer, otherAdj,
    hasBh: hasBankHoliday(p), hasBox: hasBoxingDay(p), none: HM_PAIRS.filter(({ cat }) => rowSaysNone(cat)).map(({ cat }) => HOURS_LABELS[cat]),
    noSpecial: /** @type {HTMLInputElement} */ (document.getElementById('noSpecialCheck')).checked }));
  if (bd !== drawn.ledger) {
    // #bdRows, not #bdBody: the notes in the panel are static siblings and must survive the rebuild.
    /** @type {HTMLElement} */ (document.getElementById('bdRows')).innerHTML = bd;
    drawn.ledger = bd;
  }
}

/**
 * The pass, closed over what only the coordinator holds.
 * @param {{ adjNegative: () => boolean, ytdRead: () => boolean,
 *   becomeUnread: (part: import('./paycalc-unread.js').UnreadPart) => void,
 *   paintCheck: (pass: Omit<import('./paycalc-check-card.js').CheckPass, 'days'|'daysOf'|'settling'>, p: import('./paycalc-periods.js').Period) => void }} deps
 *   `adjNegative` the ± button's sign for "Any other payslip adjustment"; `ytdRead` whether the Year to Date figures
 *   on screen were read; `becomeUnread` the page's answer to a read refused while pricing — it calls this pass again,
 *   which then shows no figure; `paintCheck` draws "Check Your Payslip" (paycalc-check-card.js) from the figures
 *   this pass priced.
 * @returns {() => boolean} calculate — true when the payslip was priced
 */
export function createCalculate({ adjNegative, ytdRead, becomeUnread, paintCheck }) {
  // The last breakdown render, so an identical string skips innerHTML's parse. The summary is not cached: a confirmed
  // payslip's figures write it too (paycalc-result-headline.js).
  /** @type {{ ledger: string|null }} */
  const _drawn = { ledger: null };
  // The "Coming up" rows. Emptied at the START of every run and painted at its END (`priceAndPaint`), so every early
  // return paints an empty slot and a row never outlives its payslip.
  let _coming = '';
  // Whether this run PRICED the payslip: true only at its end, so every early return reads as no estimate. The save
  // line asks it (paycalc-payslip-saving.js): figures nothing priced were not "counted".
  let _priced = false;

  function calculate() {
    _coming = ''; _priced = false;
    const _pNum   = currentPeriodNum();
    const _curP   = periodByNum(_pNum);
    if (!_curP) { renderYtdLine(null); return; }   // from here on there is always a payslip
    syncNoSpecialTick();   // hours on screen, typed or gold, supersede the no-special-rate-hours tick
    const _ty     = taxYearForPeriod(_curP);
    const thresholds = getThresholds(_ty.label);

    // `periodRate` is weighted by days and UNROUNDED (paycalc.md invariant 17). NO rate is a role with no confirmed
    // rates: no figure (invariant 13).
    const _rate = periodRate(_ty, _curP).rate;
    // A grade setting storage refused reads as the roster's: never priced, the page goes unread.
    if (!settingsRead() && !unreadNow()) { becomeUnread('settings'); return; }
    // NOR from figures nobody read (paycalc-unread.js rule 2): the same "no figure" state, saying why.
    const _unread = unreadNow(), _unreadNote = _rate == null ? '' : unreadNote(_unread);
    renderUnpricedPayslip(_rate == null ? unpricedLineFor(_curP) : _unreadNote);
    // No estimate, so no Year to Date source is passed: never the last payslip's "in use" beside £–. `hold` locks the
    // prior year's confirm box.
    if (_rate == null || _unreadNote) { updateBadges(_rate == null ? null : Math.max(0, _rate)); calcHPP({ hold: !!_unread, ytdRead: ytdRead() }); renderYtdLine(null); updateYtdNote(_ty, _curP, 0, false, ''); return; }
    const rate = Math.max(0, _rate);
    updateBadges(rate);
    const peer = +(/** @type {HTMLElement} */ (document.getElementById('peerVal'))).textContent;

    const otherAdj = readOtherAdj(adjNegative());   // to the penny, as a save stores it

    // The hours, the London Allowance and contracted hours (a joiner's share scales them) and the gross. `hours` is the
    // form's own, or the check's with the payslip's in place of a line the member disputes (paycalc-check.js rule 5).
    const grossOn = (/** @type {(hId: string, mId: string) => number} */ hours, days = { hasBankHoliday, hasBoxingDay }, at = rate) => payslipGross(_curP, _ty, {
      rate: at, peerDays: peer, otherAdj, hours, ...days, getProRateFactor, getEffectiveContr,
    });
    const parts = grossOn(hoursAsSlip(rowHours, {}));   // `payslipGross` asks by a box's id, and this answers by its row
    const { satHrs, bhHrs, bhOtHrs, oHrs, rHrs, sHrs, bHrs, gross } = parts;

    // Whether the back-pay lump JOINS is takeHomeInputs' rule.
    const _bp = bpState();

    // The HPP card FIRST: it stores the premiums read below, or the January banner paints from nothing. It takes no
    // back-pay input (invariant 5), nor anything calculate() works out. The premium on THIS payslip is read CHECKED,
    // before calcHPP too, which would store over a figure it could not read: refused either time, the page is unread.
    const _hppReadFirst = readPayslipHpp(_curP).ok;
    const _hppCard = _hppReadFirst ? calcHPP() : null;   // the lead year and its figure, for the "Coming up" row
    const _hppRes = readPayslipHpp(_curP), _hppTy = _hppRes.ty;   // a CONFIRMED actual (even £0) beats the estimate
    if (!_hppReadFirst || !_hppRes.ok) { becomeUnread('hpp'); return; }
    // The Year to Date card's January pointer shows ONLY on that payslip (owner), where the HPP confirm box can take
    // the figure: employed in the premium's year, and the payslip in hand or confirmed.
    _show('ytdJanHppHint', !!_hppTy && isTaxYearVisible(_hppTy) && (_hppRes.hasActual || payslipMayBeInHand(_curP)));

    // The "updates automatically" hint is for first use: once this payslip has hours it hides.
    _show('netHint', ![satHrs, bhHrs, bhOtHrs, oHrs, rHrs, sHrs, bHrs, peer].some(n => n > 0));

    const { plan, planLabel, pgLoan, slSkip, stopShown } = _loansOnScreen(thresholds);
    const _stored = _storedAnswers(_ty);
    if (_stored.unread) { becomeUnread(_stored.unread); return; }
    const _ytdSrc = _stored.ytdSrc;

    // WHAT THIS PAYSLIP IS PRICED ON: a blank or unreadable box is null, never 0.
    const inputsOn = (/** @type {number} */ total, /** @type {{ amount: number, included: boolean }} */ premium = _hppRes) => takeHomeInputs({
      p: _curP, ty: _ty, gross: total, plan, pgLoan, slSkip, thresholds,
      backPay: { pNum: _bp.pNum, amount: _bp.amount, included: _bp.included },
      premium: { amount: premium.amount, included: premium.included },   // OPT-IN, like back pay
      pensionBox: _typed('pensionAmt'),
      pensionDefault: periodDefaultPension(_curP),
      slStopShown: stopShown,
      slStopStored: _stored.slStop,
      ytdPay: _typed('ytdPay'),
      ytdTax: _typed('ytdTax'),
      ytdSrc: _ytdSrc,
      taxCode: /** @type {HTMLInputElement} */ (document.getElementById('taxCode')).value,
    });
    const {
      bpThisPeriod: _bpThisPeriod, hppForPeriod: _hppForPeriod, grossWithBp, pension,
      slStopFrom: _slPaidOffFromP, slPaidOff, pricing,
    } = inputsOn(gross);
    document.getElementById('pensionWarn')?.classList.toggle('show', pension > grossWithBp && pension > 0);
    // PRICED by the one pipeline the year so far also uses. Nothing below re-prices.
    const _pay = pricePayslip(pricing);
    const { net, usingCumulative, code: taxCodeUsed, recognised: taxCodeKnown, ytdMisfit: taxYtdMisfit } = _pay;
    const paidOffDay = _paidOn(slPaidOff ? _slPaidOffFromP : 0), ytdFrom = _paidOn(_ytdSrc);
    _paintEstimate({ p: _curP, ty: _ty, thresholds, rate, parts, peer, otherAdj, bp: _bp, hpp: _hppRes, bpThisPeriod: _bpThisPeriod, hppForPeriod: _hppForPeriod,
      loans: { plan, planLabel, pgLoan, slSkip, slPaidOff, paidOffDay }, grossWithBp, pension, priced: _pay, ytdSrc: _ytdSrc, ytdFrom }, _drawn);

    // Every target is written on BOTH paths (a confirmed figure or this estimate), or one branch's number sits under
    // the other's label. `actual` is resolved HERE: the gate is about identity, which belongs with the session.
    const _actualKey = formatISO(_curP.payday);
    const _actual    = isActualsDev(getLoggedMember())
      ? readPayslipActuals()[_actualKey] : null;
    renderResultHeadline({
      actual: _actual, net, payday: _curP.payday,
      bpThisPeriod: _bpThisPeriod, hppForPeriod: _hppForPeriod,
      bpIsEstimate: _bp.isEstimate, hppIsEstimate: _hppRes.isEstimate,
    });

    const _bpAvailableHere = _bp.pNum > 0 && _bp.pNum === _pNum && _bp.amount > 0;
    const _hppAvailableHere = !!_hppTy && _hppRes.amount > 0;
    const _greenNote = { hpp: _hppAvailableHere, bp: _bpAvailableHere };

    // The Year to Date line under the £ (owner decision). The lump changes what it says, never whether it shows.
    const _ytdCopy = ytdUpdateFrom({ p: _curP, ty: _ty, src: _ytdSrc, inUse: usingCumulative,
      taxCode: taxCodeUsed, recognised: taxCodeKnown, misfit: !!taxYtdMisfit });
    renderYtdLine(_actual ? null : _ytdCopy, ytdNudgeLump(_greenNote));

    // The payslip check, priced by this pass's own two steps whichever hours it asks for.
    const _checked = _checkFacts({ p: _curP, ty: _ty, ytdCopy: _ytdCopy, ytdFrom, usingCumulative, code: taxCodeUsed, recognised: taxCodeKnown,
      hpp: _hppRes, premiumIn: _hppForPeriod, backPayHere: _bpAvailableHere, backPay: _bp.amount, backPayIn: _bpThisPeriod });
    const pricedOn = (/** @type {Record<string, number>} */ slip, /** @type {Record<string, number>} */ late = {}, at = 0) => {
      // The hours this page COUNTS, so every row can be read: an earlier bank holiday's or Boxing Day's can be paid on a payslip with neither.
      const own = { sat: satHrs, bh: bhHrs, bhOt: bhOtHrs, ot: oHrs, rdw: rHrs, sun: sHrs, box: bHrs }, yes = () => true;
      const on = grossOn(hoursAsSlip(cat => /** @type {Record<string, number>} */ (own)[cat], slip, late), { hasBankHoliday: yes, hasBoxingDay: yes }, at || rate);
      const inputs = inputsOn(on.gross, late.hpp ? { amount: late.hpp / 100, included: true } : { amount: _hppRes.amount, included: !('hpp' in slip) && _hppRes.included });
      return { on, inputs };
    };
    paintCheck({ ..._checked, rates: gradeRates(_ty, _curP),
      loan: { on: { plan, pg: pgLoan }, stopped: paidOffDay, takes: (slip, late, at, l) => pricePayslip({ ...pricedOn(slip, late, at).inputs.pricing, plan: l.plan, pgLoan: l.pg, slSkip: false, slPaidOff: false }).sl },
      figuresOn: (slip, late, at) => { const { on, inputs } = pricedOn(slip, late, at); return checkFigures({ parts: on, inputs, priced: pricePayslip(inputs.pricing), peerDays: peer, other: otherAdj }); } }, _curP);

    _paintGreenNotes({ p: _curP, bp: _bp, bpAvailable: _bpAvailableHere, bpThisPeriod: _bpThisPeriod,
      hpp: _hppRes, hppAvailable: _hppAvailableHere, hppForPeriod: _hppForPeriod });
    // "Coming up" (owner decision): a row for each lump whose green note is hidden.
    _coming = _comingFacts(_curP, _hppCard, _greenNote);

    renderYearCard({
      ty: _ty, plan, pgLoan, slPaidOffFromP: _slPaidOffFromP,
      // The OPT-IN back-pay lump, so year-so-far agrees with the result card.
      bpLump: (_bp.included && _bp.pNum > 0 && _bp.amount > 0) ? { pNum: _bp.pNum, amount: _bp.amount } : null,
    });
    _priced = true;
  }

  /** The pass, then one paint of the "Coming up" slot, whichever way it ended. @returns {boolean} `_priced` */
  function priceAndPaint() {
    asSignedInMember(calculate);
    paintComing(_coming);
    return _priced;
  }

  return priceAndPaint;
}
