// @ts-check
/**
 * paycalc-price-and-paint.js — the Pay Calculator's ONE price-and-paint pass: the payslip on screen read from the
 * form, priced, and every figure that follows from it written to the page.
 *
 * Owns: `calculate()` — the order the pass runs in (the rate and the unread checks first, the HPP card before
 * the premium is read, the pricing before anything is painted), the hours badges, the share-of-pay bar, the
 * result card, its chips and banners and the year card's re-render — and the cache of the last breakdown it
 * drew.
 * Does NOT own: any rule it applies. What the payslip is priced ON is `takeHomeInputs` and the pricing is
 * `pricePayslip` (paycalc-calc.js); the gross is `payslipGross`; the banners' words
 * paycalc-money-banner.js's; the headline paycalc-result-headline.js's; the markup paycalc-breakdown.js's;
 * the Year to Date line's rule `ytdUpdateFrom` (paycalc-periods.js), and what the figures changed `ytdPayoff`
 * (paycalc-ytd-payoff.js); which "Coming up" rows show and what they and the line say of a lump
 * (paycalc-lumps-coming.js — this pass only gathers their facts, `_comingFacts`). Nor the coordinator's state: the sign of
 * the adjustment, whether the Year to Date figures were read, and what the page does when a read is refused
 * mid-pass are handed in.
 * Edit here for: WHAT the pass paints and in which order. A new pay RULE goes in one of the modules above,
 * where a test can call it; the static guards that this pass hands those rules the right values read THIS
 * file (paycalc-calc.test.mjs, paycalc-money-banner.test.mjs, paycalc-year-summary.test.mjs), and the rendered £
 * is the Pay Calculator's browser specs'.
 *
 * VIEWING NEVER SAVES (paycalc.md invariant 11): nothing here writes a payslip's entries. The only stores it
 * can reach are calcHPP's and readPayslipHpp's, through the write gate (paycalc-store.js), which refuses
 * while anything is unread — and a refused read here makes the page unread (`becomeUnread`) before anything
 * is priced.
 */

import { formatISO } from './date-format.js';
import { parseSmartFloatOrNull } from './number-utils.js';
import { RATE_125, RATE_150, RATE_300, taxYearForPeriod, getThresholds, payslipGross, pricePayslip, takeHomeInputs } from './paycalc-calc.js';
import { lsGetChecked } from './ls.js';
import { unreadNow } from './paycalc-store.js';
import {
  currentPeriodNum, periodByNum, hasBoxingDay, hasBankHoliday, getPeriods,
  isTaxYearVisible, payslipMayBeInHand, ytdUpdateFrom, ytdHelpsNextPayslip,
} from './paycalc-periods.js';
import {
  getEffectiveContr, getLoggedMember, getProRateFactor, periodDefaultPension, unpricedLineFor, settingsRead, periodRate,
} from './paycalc-settings.js';
import { calcHPP } from './paycalc-hpp.js';
import { readPayslipHpp, premiumSource, premiumStillToEstimate } from './paycalc-hpp-reads.js';
import { hppPayslipForTaxYear } from './paycalc-hpp-schedule.js';
import { viewedAwardTaxYear, bpState } from './paycalc-backpay.js';
import { SK, ytdSrcKey, readPayslipActuals, isActualsDev } from './paycalc-migrations.js';
import { fdShort, fmt } from './paycalc-format.js';
import { renderYearCard } from './paycalc-year-card.js';
import { hhmmDec, paintTaxCodeWarning } from './paycalc-inputs.js';
import { readOtherAdj, syncNoSpecialTick } from './paycalc-form-data.js';
import { buildSummaryRows, buildLoanLines, scottishStandIn, buildBreakdownRows, buildProvChips, buildBreakBar, notEnteredNames, notEnteredRow } from './paycalc-breakdown.js';
import { renderResultHeadline, renderYtdLine, renderUnpricedPayslip, renderActualCheck } from './paycalc-result-headline.js';
import { backPayBannerCopy, hppBannerCopy, paintBanner, paintComing } from './paycalc-money-banner.js';
import { lumpsComing, comingRowsHtml, ytdNudgeLump } from './paycalc-lumps-coming.js';
import { unreadNote } from './paycalc-unread.js';
import { updateYtdNote } from './paycalc-ytd-card.js';
import { ytdPayoff } from './paycalc-ytd-payoff.js';

/**
 * What the "Coming up" rows are worked out from, for the payslip on screen (paycalc-lumps-coming.js → lumpsComing):
 * the premium card's lead year and the figure calcHPP painted for it (which the row reads through the tile's own
 * hppTileReading, so the row's £ is the card's) — and
 * the back-pay card's state for the award year on screen. Reads only.
 * @param {import('./paycalc-periods.js').Period} p
 * @param {ReturnType<typeof calcHPP>|null} card  calcHPP's answer (null when it did not run)
 * @param {{ hpp: boolean, bp: boolean }} greenNote  each lump's green note is showing
 * @returns {string} the rows' markup
 */
function _comingFacts(p, card, greenNote) {
  const ty = card?.leadTy ?? null;
  const bp = bpState();
  return comingRowsHtml(lumpsComing({
    p, now: new Date(), greenNote,
    hpp: ty ? { ty, carrier: hppPayslipForTaxYear(ty, getPeriods()), visible: isTaxYearVisible(ty),
      still: premiumStillToEstimate(ty), figure: card?.lead ?? null } : null,
    bp: { ...bp, awardTy: viewedAwardTaxYear(), paidIn: periodByNum(bp.pNum) ?? null },
  }));
}

/** This payslip carries a premium the estimate has none of — unless the member has recorded that it paid nothing.
 *  @param {import('./paycalc-calc.js').TaxYear|null|undefined} ty the year whose premium it carries @param {number} counted @param {{ hasActual: boolean, amount: number }} held */
const _premiumMissing = (ty, counted, held) => !!ty && isTaxYearVisible(ty) && counted === 0 && !(held.hasActual && held.amount === 0);

/**
 * The two STORED answers the pass prices on beside the boxes — the payslip the Year to Date figures came from and
 * the loans' stop — read CHECKED (paycalc-unread.js rule 1). Read unchecked, a refused read was "no source" and
 * "no stop on record", and the payslip was priced on that with nothing said.
 * @param {import('./paycalc-calc.js').TaxYear} ty
 * @returns {{ unread: import('./paycalc-unread.js').UnreadPart|null, ytdSrc: number, slStop: string|null }}
 *   `unread` — the part whose read storage refused (the source is the Year to Date card's, the stop the settings')
 */
function _storedAnswers(ty) {
  const src = lsGetChecked(ytdSrcKey(ty)), stop = lsGetChecked(SK.slPaidOff);
  return { unread: !src.ok ? 'ytd' : !stop.ok ? 'settings' : null, ytdSrc: parseInt(src.value ?? '', 10) || 0, slStop: stop.value };
}

/**
 * The pass, closed over what only the coordinator holds.
 * @param {{ adjNegative: () => boolean, ytdRead: () => boolean,
 *   becomeUnread: (part: import('./paycalc-unread.js').UnreadPart) => void }} deps
 *   `adjNegative` the ± button's sign for "Any other payslip adjustment"; `ytdRead` whether the Year to Date figures
 *   for the payslip on screen were read; `becomeUnread` the page's answer to a read refused while pricing — it calls
 *   this pass again, which then shows no figure.
 * @returns {() => boolean} calculate — true when the payslip was priced
 */
export function createCalculate({ adjNegative, ytdRead, becomeUnread }) {
  // The last breakdown render, so an identical string skips innerHTML's parse and layout. The
  // summary is not cached: a confirmed payslip's figures write it too (paycalc-result-headline.js).
  /** @type {string | null} */
  let _lastBdBodyHtml = null;
  // The "Coming up" rows this run worked out. Emptied at the START of every run and painted once at its END
  // (`priceAndPaint`), so every early return — no payslip, no rate, anything unread, the premium's read refused —
  // paints an empty slot, and a row never outlives the payslip or the figures it was worked out from.
  let _coming = '';
  // Whether this run PRICED the payslip (an estimate is on screen): set at the start of every run and only at its end,
  // so every early return — no payslip, no rate, anything unread, the premium's read refused — reads as no estimate.
  // The save line asks it (paycalc-app.js): figures nothing priced were not "counted".
  let _priced = false;

  // ── CALCULATION ENGINE ────────────────────────────────────────────────────────
  /** The hours rows' badges: the multiplier and its £ an hour on THIS payslip — the multiplier alone with no
   *  rate, never CEA's £ or the last payslip's (invariant 13). @param {number|null} rate */
  function updateBadges(rate) {
    /** @type {(r: number, mult: any) => string} */
    const f = (r, mult) => (rate == null ? `${mult}×` : `${mult}×  ·  £${(rate * r).toFixed(2)}/hr`);
    /** @type {HTMLElement} */ (document.getElementById('badge-sat')).textContent = f(RATE_125, '1.25');
    /** @type {HTMLElement} */ (document.getElementById('badge-bh')).textContent   = f(RATE_125, '1.25');
    /** @type {HTMLElement} */ (document.getElementById('badge-bhot')).textContent = f(RATE_125, '1.25');
    /** @type {HTMLElement} */ (document.getElementById('badge-ot')).textContent   = f(RATE_125, '1.25');
    /** @type {HTMLElement} */ (document.getElementById('badge-rdw')).textContent = f(RATE_125, '1.25');
    /** @type {HTMLElement} */ (document.getElementById('badge-sun')).textContent = f(RATE_150, '1.5');
    /** @type {HTMLElement} */ (document.getElementById('badge-box')).textContent = f(RATE_300, '3');
  }

  /** The share-of-pay bar and its legend above the summary (buildBreakBar); no pay, neither shows.
   *  @param {{ gross:number, pension:number, tax:number, ni:number, sl:number, net:number }} figures */
  function updateBreakBar(figures) {
    const bar = document.getElementById('payBreakBar'), legend = document.getElementById('payBreakLegend');
    const b = bar && legend ? buildBreakBar(figures) : null;
    bar?.classList.toggle('pbb-visible', !!b);
    legend?.classList.toggle('pbb-visible', !!b);
    if (b && bar && legend) { bar.innerHTML = b.bar; legend.innerHTML = b.legend; }
  }

  function calculate() {
    _coming = ''; _priced = false;
    // Resolve thresholds for the selected period's tax year
    const _pNum   = currentPeriodNum();
    const _curP   = periodByNum(_pNum);
    if (!_curP) { renderYtdLine(null); return; }   // from here on there is always a payslip
    syncNoSpecialTick();   // hours on screen, typed or gold, supersede the no-special-rate-hours tick
    const _ty     = taxYearForPeriod(_curP);
    const thresholds = getThresholds(_ty.label);

    // The rate from `periodRate`, as the rate field and Settings hint read it: weighted by days, UNROUNDED
    // (paycalc.md invariant 17). NO rate is a role with no confirmed rates: no figure (invariant 13).
    const _rate = periodRate(_ty, _curP).rate;
    // A grade setting storage refused while pricing reads as the roster's: never priced, the page goes unread.
    if (!settingsRead() && !unreadNow()) { becomeUnread('settings'); return; }
    // NOR from figures nobody read (paycalc-unread.js rule 2): the same "no figure" state, saying why.
    const _unread = unreadNow(), _unreadNote = _rate == null ? '' : unreadNote(_unread);
    renderUnpricedPayslip(_rate == null ? unpricedLineFor(_curP) : _unreadNote);
    // No estimate, so no Year to Date source is passed: never the last payslip's "in use" beside £–.
    // The write gate stores nothing of calcHPP's while anything is unread (paycalc-store.js); `hold` locks the prior
    // year's confirm box, and `ytdRead` says when the Year to Date pay it reads is the part.
    if (_rate == null || _unreadNote) { updateBadges(_rate == null ? null : Math.max(0, _rate)); calcHPP({ hold: !!_unread, ytdRead: ytdRead() }); renderYtdLine(null); updateYtdNote(_ty, _curP, 0, false, ''); return; }
    const rate = Math.max(0, _rate);
    updateBadges(rate);
    const r125 = rate * RATE_125;
    const r150 = rate * RATE_150;
    const r300 = rate * RATE_300;
    const peer = +(/** @type {HTMLElement} */ (document.getElementById('peerVal'))).textContent;

    const otherAdj = readOtherAdj(adjNegative());   // to the penny, as a save stores it

    // The hours, the London Allowance and contracted hours (a joiner's share scales them) and the gross:
    // payslipGross (paycalc-calc.js), through hhmmDec. All DOM reads done until the UI writes below.
    const { london: LONDON, satHrs, bhHrs, bhOtHrs, oHrs, rHrs, sHrs, bHrs,
            gross, satCapped, bhCapped, nonBhNorm,
            gBasicNorm, gBasicSat, gBankHol, gBhOt, gOvertime,
            gRdw, gSunday, gBoxing, gPeer } = payslipGross(_curP, _ty, {
      rate, peerDays: peer, otherAdj,
      hours: hhmmDec, hasBankHoliday, hasBoxingDay, getProRateFactor, getEffectiveContr,
    });

    // The back-pay lump, its paid-in payslip and the opt-in tick; whether it JOINS is takeHomeInputs' rule.
    const { amount: _bpAmount, pNum: _bpPNum, isEstimate: _bpIsEstimate, included: _bpIncluded,
            fromPayslip: _bpFromPayslip, missing: _bpMissing } = bpState();

    // The HPP card FIRST: it stores the premiums read below (`keepYearFigure`, paycalc-hpp.js), or the January banner
    // paints from nothing. calcHPP takes no back-pay input (invariant 5), nor anything calculate() works out.
    // The premium on THIS payslip (a January payslip's is the prior year's) is read CHECKED, before calcHPP
    // too, which would store over a figure it could not read: refused either time, the page is unread.
    const _hppReadFirst = readPayslipHpp(_curP).ok;
    const _hppCard = _hppReadFirst ? calcHPP() : null;   // the lead year and its figure, for the "Coming up" row
    const _hppRes = readPayslipHpp(_curP), _hppTy = _hppRes.ty;   // a CONFIRMED actual (even £0) beats the estimate
    if (!_hppReadFirst || !_hppRes.ok) { becomeUnread('hpp'); return; }
    // The Year to Date card's January pointer shows ONLY on that payslip (owner), where the HPP confirm
    // box can take the figure: employed in the premium's year, and the payslip in hand or confirmed.
    const _janHint = document.getElementById('ytdJanHppHint');
    if (_janHint) _janHint.hidden = !(_hppTy && isTaxYearVisible(_hppTy)
        && (_hppRes.hasActual || payslipMayBeInHand(_curP)));
    const _hppAmount     = _hppRes.amount;      // the HPP figure landing on this January payslip
    const _hppIsEstimate = _hppRes.isEstimate;
    const _hppIncluded   = _hppRes.included;   // OPT-IN, like back pay: the tick for this premium's tax year

    // The "updates automatically" hint is for first use: once this payslip has hours it hides, and
    // the provenance chips use the space for facts.
    const _netHintEl = document.getElementById('netHint');
    if (_netHintEl) _netHintEl.hidden =
      satHrs > 0 || bhHrs > 0 || bhOtHrs > 0 || oHrs > 0 || rHrs > 0 || sHrs > 0 || bHrs > 0 || peer > 0;

    // Plan 5 is not repayable before 2026/27: the option is disabled where thresholds.sl has no plan5
    // key. A pre-existing plan5 selection is NOT reset (it stays valid for 2026/27): it computes £0
    // here and the row below explains it.
    const _slSel    = /** @type {HTMLSelectElement} */ (document.getElementById('studentLoan'));
    const _plan5Allowed = !!(/** @type {Record<string, any>} */ (thresholds.sl)).plan5;
    const _plan5Opt = /** @type {HTMLOptionElement|null} */ (_slSel.querySelector('option[value="plan5"]'));
    if (_plan5Opt) _plan5Opt.disabled = !_plan5Allowed;

    const plan   = _slSel.value;
    const pgLoan = /** @type {HTMLInputElement} */ (document.getElementById('pgLoanCheck')).checked;
    const slSkip = /** @type {HTMLInputElement} */ (document.getElementById('slSkipCheck')).checked;
    // One undergraduate plan AND a Postgraduate Loan can be repaid together — HMRC deducts each
    // independently; the summary shows a line per active loan (pricePayslip, buildLoanLines).
    const _anyLoan = plan !== 'none' || pgLoan;
    // The "not deducted this period" skip + its row apply to whichever loan(s) are active.
    /** @type {HTMLElement} */ (document.getElementById('slSkipRow')).classList.toggle('hidden', !_anyLoan);
    // The loans' stop: both stop together from one payslip; a member whose loans end apart uses the
    // per-period skip for the gap. Where it applies is takeHomeInputs' rule 4, below.
    const _slPaidOffSel   = /** @type {HTMLSelectElement|null} */ (document.getElementById('slPaidOffFrom'));
    const _slPaidOffField = document.getElementById('slPaidOffField');
    if (_slPaidOffField) _slPaidOffField.classList.toggle('hidden', !_anyLoan);
    // The Year to Date figures and the payslip they came from (cumulative PAYE; W1/M1/X excluded), and the
    // loans' stop on record: read CHECKED, and refused, the page goes unread (`_storedAnswers`).
    const _stored = _storedAnswers(_ty);
    if (_stored.unread) { becomeUnread(_stored.unread); return; }
    const _ytdSrc = _stored.ytdSrc;

    // WHAT THIS PAYSLIP IS PRICED ON: the boxes, read (a blank or unreadable box is null, never 0);
    // the rules that decide from them are takeHomeInputs' (paycalc-calc.js), tested there.
    const {
      bpThisPeriod: _bpThisPeriod, hppForPeriod: _hppForPeriod, grossWithBp, pension,
      slStopFrom: _slPaidOffFromP, slPaidOff, pricing,
    } = takeHomeInputs({
      p: _curP, ty: _ty, gross, plan, pgLoan, slSkip, thresholds,
      backPay: { pNum: _bpPNum, amount: _bpAmount, included: _bpIncluded },
      premium: { amount: _hppAmount, included: _hppIncluded },
      pensionBox: parseSmartFloatOrNull(/** @type {HTMLInputElement|null} */ (document.getElementById('pensionAmt'))?.value),
      pensionDefault: periodDefaultPension(_curP),
      // The select's choice only when it holds one: nothing selected is "not shown", never "No" (rule 4).
      slStopShown: _slPaidOffSel && _slPaidOffSel.selectedIndex !== -1 ? _slPaidOffSel.value : null,
      slStopStored: _stored.slStop,
      ytdPay: parseSmartFloatOrNull(/** @type {HTMLInputElement|null} */ (document.getElementById('ytdPay'))?.value),
      ytdTax: parseSmartFloatOrNull(/** @type {HTMLInputElement|null} */ (document.getElementById('ytdTax'))?.value),
      ytdSrc: _ytdSrc,
      taxCode: /** @type {HTMLInputElement} */ (document.getElementById('taxCode')).value,
    });
    const pensionWarn = document.getElementById('pensionWarn');
    if (pensionWarn) pensionWarn.classList.toggle('show', pension > grossWithBp && pension > 0);
    // PRICED by the one pipeline the year so far also uses (pricePayslip). Nothing below re-prices.
    const {
      sacGross, ni, slUnder, slPost, sl, afterPension: _shownAfterPension, net,
      tax, usingCumulative, refund: taxRefund, code: taxCodeUsed, recognised: taxCodeKnown,
      payLimited: taxPayLimited, ytdMisfit: taxYtdMisfit, taxStandalone,
    } = pricePayslip(pricing);
    paintTaxCodeWarning({ code: taxCodeUsed, recognised: taxCodeKnown });   // a code priced on 1257L says so
    // "In use" is what computeTax did; "For the premium" the year's SAVED premium source, never the boxes.
    updateYtdNote(_ty, _curP, _ytdSrc, usingCumulative, taxCodeUsed, !!taxYtdMisfit, premiumSource(_ty));

    // The loan rows of the summary, which never leave a £0 unexplained — buildLoanLines says how.
    const _slPaidOffP = slPaidOff ? periodByNum(_slPaidOffFromP) : null;
    const slLines = buildLoanLines({
      sacGross, plan, planLabel: _slSel.selectedOptions[0]?.textContent?.trim() ?? plan, pgLoan, slUnder, slPost, slSkip,
      slPaidOff, paidOffDay: _slPaidOffP ? fdShort(_slPaidOffP.payday) : '', sl: thresholds.sl, tyLabel: _ty.label,
    });

    updateBreakBar({ gross: grossWithBp, pension, tax, ni, sl, net });

    // UI
    /** @type {HTMLElement} */ (document.getElementById('netDisplay')).textContent = fmt(net);
    /** @type {HTMLElement} */ (document.getElementById('pensionRef')).textContent = pension.toFixed(2);
    // No pension, no note: Taxable Pay then equals Total pay, which is why the breakdown drops its row too.
    /** @type {HTMLElement} */ (document.getElementById('payslipNote')).hidden = !(pension > 0);

    // Check against the real payslip (paycalc-result-headline.js → renderActualCheck): the pension
    // the estimate DEDUCTED (sacGross floors at zero), and the payslip its Year to Date figures came from.
    const _srcP = _ytdSrc ? periodByNum(_ytdSrc) : null;
    renderActualCheck({ inHand: payslipMayBeInHand(_curP), net, taxCode: taxCodeUsed, recognised: taxCodeKnown,
      deducted: Math.min(pension, Math.max(0, grossWithBp)), ytdFrom: usingCumulative && _srcP ? fdShort(_srcP.payday) : '',
      premiumMissing: _premiumMissing(_hppTy, _hppForPeriod, _hppRes), ytdHelpsNext: ytdHelpsNextPayslip(_curP, _ty, taxCodeUsed),
      estimate: { gross: _shownAfterPension, pension, tax, ni, net } });

    // Provenance chips under the take-home £ — what fed THIS number; none on a normal payslip.
    const _chipsEl = document.getElementById('provChips');
    if (_chipsEl) {
      _chipsEl.innerHTML = buildProvChips({
        usingCumulative,
        srcLabel: _srcP ? fdShort(_srcP.payday) : '',
        bpAmount: _bpThisPeriod, hppAmount: _hppForPeriod,
        hoursFromCalendar: !!document.querySelector('#hoursCard .roster-suggested'),
      });
    }

    // The result markup is paycalc-breakdown.js's, whose fields are named as these locals.
    /** @type {HTMLElement} */ (document.getElementById('summary')).innerHTML = buildSummaryRows({
      _bpThisPeriod, _hppForPeriod, gross, grossWithBp, _bpIsEstimate, _hppIsEstimate,
      pension, sacGross: _shownAfterPension, usingCumulative, tax, ni, slLines, net, taxRefund,
      taxCode: taxCodeUsed, taxCodeRecognised: taxCodeKnown, taxPayLimited, taxYtdMisfit, ytdFrom: _srcP ? fdShort(_srcP.payday) : '',
      // What the Year to Date figures changed: gated on what computeTax DID, never on the boxes (paycalc-ytd-payoff.js).
      ytdPayoffLine: ytdPayoff({ usingCumulative, refund: taxRefund, payLimited: taxPayLimited, tax, taxStandalone }),
      taxStandIn: scottishStandIn(taxCodeUsed, thresholds.scottishTax, _ty.label),
    });

    // The ledger, and under it — on paper only — the rows this payslip offers that hold nothing: the ledger
    // omits them, and a printed estimate must still say what was left out. It moves no £ (paycalc-breakdown.js).
    const bd = buildBreakdownRows({
      nonBhNorm, rate, gBasicNorm, satCapped, r125, gBasicSat, bhCapped, gBankHol,
      bhOtHrs, gBhOt, oHrs, gOvertime, rHrs, gRdw, sHrs, r150, gSunday, bHrs, r300, gBoxing,
      peer, gPeer, LONDON, otherAdj, slSkip, slPaidOff, plan, pgLoan, usingCumulative,
      _bpThisPeriod, _bpIsEstimate, _hppForPeriod, _hppIsEstimate,
      paidOffDay: _slPaidOffP ? fdShort(_slPaidOffP.payday) : '',
      ytdFrom: _srcP ? fdShort(_srcP.payday) : '',
      gross, grossWithBp,   // the Total pay the summary shows, for the ledger's penny note
    }) + notEnteredRow(notEnteredNames({ satHrs, sHrs, bhHrs, bhOtHrs, oHrs, rHrs, bHrs, peer, otherAdj,
      hasBh: hasBankHoliday(_curP), hasBox: hasBoxingDay(_curP),
      noSpecial: /** @type {HTMLInputElement} */ (document.getElementById('noSpecialCheck')).checked }));
    if (bd !== _lastBdBodyHtml) {
      // #bdRows, not #bdBody: the pension and absence notes are static siblings in the panel and
      // must survive the rebuild.
      /** @type {HTMLElement} */ (document.getElementById('bdRows')).innerHTML = bd;
      _lastBdBodyHtml = bd;
    }

    // ── THE HEADLINE FIGURE AND WHAT IT IS CALLED ──────────────────────────────
    // paycalc-result-headline.js writes every target on BOTH paths (a confirmed figure or this
    // estimate), or one branch's number sits under the other's label. `actual` is resolved HERE: the
    // gate is about identity, which belongs with the session.
    const _actualKey = formatISO(_curP.payday);
    const _actual    = isActualsDev(getLoggedMember())
      ? readPayslipActuals()[_actualKey] : null;
    renderResultHeadline({
      actual: _actual, net, payday: _curP.payday,
      bpThisPeriod: _bpThisPeriod, hppForPeriod: _hppForPeriod,
      bpIsEstimate: _bpIsEstimate, hppIsEstimate: _hppIsEstimate,
    });

    // The two OPT-IN MONEY BANNERS — the green notes (paycalc-money-banner.js): one set of three states — included,
    // available but not added, nothing to say — right only while "available" never means "added".
    const _bpAvailableHere = _bpPNum > 0 && _bpPNum === _pNum && _bpAmount > 0;
    const _hppAvailableHere = !!_hppTy && _hppAmount > 0;
    const _greenNote = { hpp: _hppAvailableHere, bp: _bpAvailableHere };

    // The Year to Date line under the £ (owner decision): the rule is ytdUpdateFrom, the words renderYtdLine —
    // naming the lump on a payslip that carries one, which changes what it says, never whether it shows.
    renderYtdLine(_actual ? null : ytdUpdateFrom({ p: _curP, ty: _ty, src: _ytdSrc, inUse: usingCumulative,
      taxCode: taxCodeUsed, recognised: taxCodeKnown, misfit: !!taxYtdMisfit }), ytdNudgeLump(_greenNote));

    paintBanner({
      rootId: 'bpActiveBanner', textId: 'bpBannerText', tickId: 'bpBannerTick', noteId: 'bpBannerNote',
      available: _bpAvailableHere, included: _bpIncluded,
      copy: backPayBannerCopy({
        thisPeriod: _bpThisPeriod, amount: _bpAmount, isEstimate: _bpIsEstimate, fromPayslip: _bpFromPayslip, missing: _bpMissing,
        aprilYear: _bpAvailableHere ? viewedAwardTaxYear().label.slice(0, 4) : '',
        inHand: payslipMayBeInHand(_curP),
      }),
    });

    paintBanner({
      rootId: 'hppActiveBanner', textId: 'hppBannerText', tickId: 'hppBannerTick', noteId: 'hppBannerNote',
      available: _hppAvailableHere, included: _hppIncluded,
      copy: hppBannerCopy({ forPeriod: _hppForPeriod, amount: _hppAmount, isEstimate: _hppIsEstimate, inHand: payslipMayBeInHand(_curP) }),
      tickYear: _hppTy ? _hppTy.label : undefined,
    });
    // "Coming up" (owner decision): in the green-note slot, a row for each lump whose green note is hidden (paycalc-lumps-coming.js).
    _coming = _comingFacts(_curP, _hppCard, _greenNote);

    renderYearCard({
      ty: _ty, plan, pgLoan, slPaidOffFromP: _slPaidOffFromP,
      // The OPT-IN back-pay lump, so year-so-far agrees with the result card (see the module).
      bpLump: (_bpIncluded && _bpPNum > 0 && _bpAmount > 0) ? { pNum: _bpPNum, amount: _bpAmount } : null,
    });
    _priced = true;
  }

  /** The pass, then the "Coming up" slot it left (`_coming`): one paint, on every run, whichever way it ended.
   *  @returns {boolean} whether the payslip was priced (`_priced`) */
  function priceAndPaint() {
    calculate();
    paintComing(_coming);
    return _priced;
  }

  return priceAndPaint;
}
