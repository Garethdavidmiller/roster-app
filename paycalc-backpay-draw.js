// @ts-check
/**
 * paycalc-backpay-draw.js — the back-pay card, drawn: one pass's figures in, what the card shows and its answer out.
 *
 * Owns: every way the card can end (a lump worked out, one typed from the payslip, or none and why), each drawn whole,
 * so no exit leaves an earlier render's £ on screen; the story that leads it (bpStoryHtml), the total, its notice and
 * the breakdown's rows.
 * Does NOT own: the card's boxes, what is saved of them and when a pass runs (paycalc-backpay.js, which calls in here),
 * the award arithmetic (paycalc-backpay-accrual.js) or the side-by-side ledger (paycalc-backpay-ledger.js).
 * Tests: test/paycalc-backpay.test.mjs drives it through the card; e2e/paycalc-backpay*.spec.js.
 */

import { awardFromForYear } from './paycalc-calc.js';
import { currentPeriodNum, payslipPeriodNum, payslipMayBeInHand } from './paycalc-periods.js';
import { renderBpLedger, ledgerEstimate, bpTaxLineHtml } from './paycalc-backpay-ledger.js';
import { fdShort, fdLong, fdList, fmt, fmtRate, unpricedLeftOut } from './paycalc-format.js';
import { skippedAdvice } from './paycalc-unread.js';
import { setHtml } from './paycalc-inputs.js';
import { setStatus } from './status-text.js';
import { formatISO, londonNow } from './date-format.js';
/** @typedef {import('./paycalc-periods.js').Period} Period */

/** What the card shows: a figure worked out ('computed') or typed ('manual'), or why there is none.
 *  @typedef {'computed'|'manual'|'manual-empty'|'no-figures'|'rates-unknown'|'needs-rate'|'rate-order'|'empty-window'|'joined-after'} BpCardState */
/** @typedef {{ bpAmount: number, bpPNum: number, bpIsEstimate: boolean, bpIncluded: boolean, state: BpCardState,
 *    missing: number }} BpResult */

/** What one pass of the card works from. `from`: the award date on record (null: not decided). `paidIn`/`pNum`: the
 *  payslip the lump lands on, also the cap. `included`: the opt-in tick (OFF by default): the lump joins that payslip's
 *  take-home only when ticked; the card shows it either way. `reset`: its saved entries were unreadable and reset.
 *  @typedef {{ ty: import('./paycalc-calc.js').TaxYear, from: Date|null, paidIn: Period|null, pNum: number, included: boolean, reset: boolean }} BpPass */
/** @typedef {{ oldRate: number, newRate: number, oldLondon: number, newLondon: number, hasRate: boolean, hasLondon: boolean }} BpRates */
/** @typedef {ReturnType<typeof import('./paycalc-backpay-accrual.js').accrueAwardWindow>} BpEstimate */

const _card = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
export const _box  = (/** @type {string} */ id) => /** @type {HTMLInputElement|null} */ (document.getElementById(id));
/** @param {string} id @param {string} display */
export const _display = (id, display) => { const el = document.getElementById(id); if (el) el.style.display = display; };

/**
 * The notice's tax line, in the past tense once the payslip carrying the lump may be IN THE MEMBER'S HAND: from its
 * CUT-OFF (`payslipMayBeInHand`), the result banner's clock. Its payday would be a second clock, and between the two
 * the card would contradict the banner.
 * @param {Period} p
 */
function _lumpTaxLine(p) {
  return bpTaxLineHtml({ inHand: payslipMayBeInHand(p), payday: p.payday, here: currentPeriodNum() === p.num });
}

/**
 * One breakdown row. On the window's first period only, a note says how many of its days the estimate counts, from the
 * day count that scales its £. "This estimate": payroll paid that part-week's premiums in full (PAYCALC_BACKPAY.md).
 * `data-row` is the row's ROLE (paycalc-breakdown.js). @param {import('./paycalc-backpay-accrual.js').BackPayRow} r
 */
function _rowHtml(r) {
  const note = r.days != null
    ? `<span class="bp-row-note">This estimate counts the ${r.days} day${r.days === 1 ? '' : 's'} from 1 April</span>` : '';
  return `<div class="bp-row" data-row="bp-row-${formatISO(r.p.payday)}">
          <span class="bp-lbl">${fdShort(r.p.payday)} · P${payslipPeriodNum(r.p)}${note ? `<span class="visually-hidden"> · </span>${note}` : ''}</span>
          <span class="bp-val">${fmt(r.amount)}</span>
        </div>`;
}

/**
 * The tile's basis for a worked-out lump: how many payslips have hours entered, what the missing ones were counted at,
 * and the rates — "🔒 rates on record" when every figure is, as the 🔒 line above states them once.
 * @param {import('./paycalc-backpay-accrual.js').BackPayAccrual} est @param {boolean} allLocked
 * @param {{ oldRate: number, newRate: number, oldLondon: number, newLondon: number, hasLondon: boolean }} r
 */
function _computedBasis(est, allLocked, r) {
  const parts = [`From your payslips · ${est.entered} of ${est.employed} entered`];
  if (est.missing.length) parts.push('payslips with no hours count basic pay and London Allowance only');
  if (allLocked) parts.push('🔒 rates on record');
  else {
    parts.push(`rate ${fmtRate(r.oldRate)} → ${fmtRate(r.newRate)}`);
    if (r.hasLondon) parts.push(`London Allowance ${fmt(r.oldLondon)} → ${fmt(r.newLondon)}`);
  }
  return parts.join(' · ');
}
/**
 * Part 1 of the card, the plain-English STORY that leads it: which award, the payslip that pays it, the 1 April it is
 * backdated to, and that the payslip carrying it already pays the new rate, so it is NOT one of the backdated months
 * (owner decision). The member's figure is the tile's, so the story never repeats it; with no figure it says what the
 * card needs instead. PURE; every input is app-internal, so nothing is escaped.
 *
 * @param {{ label: string, fromDate: Date|null, payday: Date|null, pNum: number,
 *           state: BpCardState, now?: Date, inHand?: boolean }} o
 *   state — which second sentence, if any. For 'joined-after' the payslip is "the", not "your", and nothing is "yet".
 *   `inHand` — whether the paid-in payslip may be in the member's hand; the card passes `payslipMayBeInHand`, the clock
 *   the notice and the banner read, so the story cannot contradict them. Omitted, it is `payday < now`.
 * @returns {string}
 */
export function bpStoryHtml(o) {
  const apr  = `1 April ${String(o.label).slice(0, 4)}`;
  const past = o.inHand ?? !!(o.payday && o.payday < (o.now || londonNow()));
  const joined = o.state === 'joined-after';
  const slip = o.payday ? `${joined ? 'the' : 'your'} <strong>${fdLong(o.payday)} payslip</strong> (P${o.pNum})` : 'one payslip';
  let s1;
  if (o.fromDate) {
    s1 = past
      ? `The <strong>${o.label} pay award</strong> was paid on ${slip}, backdated to <strong>${apr}</strong>: what you were owed since then came as one lump on that payslip.`
      : `The <strong>${o.label} pay award</strong> is paid on ${slip}, backdated to <strong>${apr}</strong>: what you were owed since then comes as one lump on that payslip.`;
    if (!joined) s1 += past
      ? ' That payslip already paid the new rate, so it was not one of the backdated months.'
      : ' That payslip already pays the new rate, so it is not one of the backdated months.';
  } else {
    s1 = `The <strong>${o.label} pay award</strong> hasn’t been paid yet — when it lands, it’s backdated to <strong>${apr}</strong> and everything owed arrives as one lump sum. The payslip it lands on will already pay the new rate, so it is not one of the backdated months.`;
  }
  let s2 = '';
  if (o.state === 'manual-empty')      s2 = ' Enter your figure from that payslip below.';
  // An award not agreed yet: the boxes below are blank because nobody knows the new rate, and nothing else says so.
  else if (o.state === 'rates-unknown') s2 = ' Once you know the new hourly rate, fill in both hourly rates below for a rough figure.';
  else if (o.state === 'needs-rate')   s2 = ' Fill in both hourly rates below to work yours out.';
  else if (o.state === 'rate-order')   s2 = ' Check the two hourly rates below to work yours out.';
  else if (o.state === 'empty-window') s2 = ' Nothing to backdate for you yet.';
  else if (o.state === 'joined-after') s2 = ' You started after the period it covers, so there is nothing to backdate for you.';
  return s1 + s2;
}

/**
 * Fold the breakdown whenever its rows are replaced: the panel's INLINE max-height outranks the CSS collapse, so an
 * emptied panel would stay open with aria-expanded wrong.
 * @param {HTMLElement} rowsEl @param {HTMLElement} breakdownBtn
 */
function _resetBreakdown(rowsEl, breakdownBtn) {
  rowsEl.classList.remove('open');
  rowsEl.style.maxHeight = '';
  breakdownBtn.classList.remove('open');
  breakdownBtn.setAttribute('aria-expanded', 'false');
  breakdownBtn.style.display = 'none';
}

/**
 * Is a lump worked out for this award an ESTIMATE? Yes for an accepted-but-unconfirmed award, and for one with no date
 * on record (a year the rollover added).
 * @param {import('./paycalc-calc.js').TaxYear|undefined} ty
 */
const _lumpIsEstimate = (ty) => !!ty?.rateUnconfirmed || !awardFromForYear(ty?.label ?? '');

/** Append the reset warning while the card's saved entries are the ones that were reset (`BpPass.reset`). On EVERY exit.
 *  @param {HTMLElement} noticeEl @param {BpPass} pass */
function _surfaceCorruptReset(noticeEl, pass) {
  if (!pass.reset) return;
  noticeEl.hidden = false;
  noticeEl.innerHTML += `<span class="pay-skip-warn"><span aria-hidden="true">⚠</span> Your saved back-pay entries couldn’t be read and were reset. Check the figures above again — and if you had added the lump sum to your take-home, tick it again on the payslip it’s paid on.</span>`;
}

/** The "which payslip?" selector, shown only for an undecided award. @param {BpPass} pass */
const _offerPaidIn = pass => _display('backPayPeriodWrap', pass.from ? 'none' : 'block');

/** The story strip, written on EVERY exit so it is never stale. @param {BpPass} pass @param {BpCardState} state */
function _tellStory({ ty, from, paidIn }, state) {
  const el = document.getElementById('bpAwardScope');
  if (el) setHtml(el, bpStoryHtml({
    label: ty.label, fromDate: from, payday: paidIn?.payday || null,
    pNum: paidIn ? payslipPeriodNum(paidIn) : 0, state, inHand: !!paidIn && payslipMayBeInHand(paidIn),
  }));
}
/** Part 4 with no typed figure: no rows, and a hint naming the payslip. @param {BpPass} pass */
const _noLedger = ({ paidIn }) => renderBpLedger({ estimate: null, payslip: null, payday: paidIn?.payday ?? null });

/** Take the breakdown's rows out of the page and fold it. */
function _clearRows() {
  _card('backPayRows').innerHTML = '';
  _resetBreakdown(_card('backPayRows'), _card('bpBreakdownBtn'));
}

/**
 * Every exit with NO lump draws the card the same way. One helper, because an exit that forgot a line would leave an
 * earlier render's £ on screen. The paid-in selector is offered as it is beside a lump: with an award not decided yet it
 * is the only way to unlock "Enter the amount from your payslip" (`_offerManual`).
 * @param {BpPass} pass @param {BpCardState} state @param {string} [notice]
 * @returns {BpResult}
 */
export function noLump(pass, state, notice) {
  _tellStory(pass, state);
  _noLedger(pass);
  _clearRows();
  _display('backPayTotal', 'none');
  _offerPaidIn(pass);
  const noticeEl = _card('backPayNotice');
  noticeEl.hidden = !notice;
  if (notice) setStatus(noticeEl, notice);
  else noticeEl.innerHTML = '';   // or the reset warning lands after an earlier render's words
  _surfaceCorruptReset(noticeEl, pass);
  return { bpAmount: 0, bpPNum: 0, bpIsEstimate: false, bpIncluded: pass.included, state, missing: 0 };
}

/** The total and what is said under it. @param {BpPass} pass @param {{ amount: number, basis: string, estimated: boolean }} o */
function _drawTotal(pass, { amount, basis, estimated }) {
  _display('backPayTotal', 'block');
  _card('backPayTotalAmt').textContent = fmt(amount);
  const query = document.getElementById('backPayTotalQ'), label = document.getElementById('backPayTotalLabel');
  if (query) query.hidden = !estimated;
  if (label) label.textContent = pass.paidIn ? `Lump sum · Paid ${fdShort(pass.paidIn.payday)}` : 'Lump sum on one payslip';
  _card('backPayTotalBasis').textContent = basis;
  _offerPaidIn(pass);
  // The tile already names the payslip, so the notice carries only the tax fact.
  const noticeEl = _card('backPayNotice');
  noticeEl.hidden = false;
  if (pass.paidIn) noticeEl.innerHTML = _lumpTaxLine(pass.paidIn);
  else setStatus(noticeEl, '⚠ Choose the payslip the lump sum lands on, above, to see how it is taxed.');
}

/**
 * MANUAL MODE: the member types the lump printed on their payslip, and it is the lump; the estimate stays beside it.
 * @param {BpPass} pass @param {BpEstimate|null} est @param {number} amount  the figure typed, NaN for none @returns {BpResult}
 */
export function typedLump(pass, est, amount) {
  // No notice: the story and the box's own hint already say what to enter.
  if (!(amount > 0)) return noLump(pass, 'manual-empty');
  // Reachable only with the paid-in payslip in hand (`_offerManual`), so it is set.
  const { payday } = /** @type {Period} */ (pass.paidIn);
  _tellStory(pass, 'manual');
  _clearRows();
  _drawTotal(pass, { amount, basis: `From your ${fdLong(payday)} payslip`, estimated: false });
  renderBpLedger({ ...ledgerEstimate(est), payslip: amount, payday });
  _surfaceCorruptReset(_card('backPayNotice'), pass);
  return { bpAmount: amount, bpPNum: pass.pNum, bpIsEstimate: false, bpIncluded: pass.included, state: 'manual', missing: 0 };
}

/**
 * COMPUTE MODE, with a usable pair of rates: the lump the award window adds up to, or why it is nothing.
 * @param {BpPass} pass @param {BpEstimate} est @param {BpRates} rates @param {boolean} allLocked
 * @param {string} oneGrade  the grade every payslip was priced at though it changed among them, or '' @returns {BpResult}
 */
export function workedOutLump(pass, est, rates, allLocked, oneGrade) {
  const noticeEl = _card('backPayNotice'), rowsEl = _card('backPayRows');
  // A member who started after the whole window is told THAT, never "your … payslip" or "yet": nothing is coming.
  /** @type {'computed'|'joined-after'|'empty-window'} */
  const state = est.total > 0 ? 'computed' : est.inWindow > 0 && est.employed === 0 ? 'joined-after' : 'empty-window';
  _noLedger(pass);
  _tellStory(pass, state);
  if (state === 'computed') {
    _drawTotal(pass, { amount: est.total, basis: _computedBasis(est, allLocked, rates), estimated: true });
    if (est.missing.length) {
      // ITS OWN PARAGRAPH, action last: how the lump is TAXED and which payslips are MISSING HOURS are unrelated. The
      // plural agrees clause by clause, so one missing payslip does not read as a list.
      const many = est.missing.length > 1;
      noticeEl.innerHTML += `<span class="bp-notice-sep">No hours are saved for ${fdList(est.missing)} — ${many ? 'those payslips count' : 'that payslip counts'} the rise on your basic pay and London Allowance only. If you worked any overtime, rest days or weekends on ${many ? 'them' : 'it'}, fill ${many ? 'them' : 'it'} in on the calculator: you’re owed the rise on those hours too.</span>`;
    }
    if (oneGrade) noticeEl.innerHTML += `<span class="bp-notice-sep">Your grade changed during these months. This works them all out at ${oneGrade.toUpperCase()} rates, so your lump sum may be a little different.</span>`;
    setHtml(rowsEl, est.rows.map(_rowHtml).join(''));
    _display('bpBreakdownBtn', 'flex');
    // An open panel's inline max-height is re-fitted to the fresh rows.
    if (rowsEl.classList.contains('open')) rowsEl.style.maxHeight = `${rowsEl.scrollHeight}px`;
  } else {
    _display('backPayTotal', 'none');
    // An undecided award takes its paid-in payslip from TODAY, so in April the window is empty BECAUSE of it: keep the
    // one control that corrects it on screen.
    if (state === 'empty-window') _offerPaidIn(pass); else _display('backPayPeriodWrap', 'none');
    noticeEl.hidden = false;
    setStatus(noticeEl, state === 'joined-after'
      ? 'ℹ️ You started after the period this award covers, so there is nothing to backdate for you.'
      : 'ℹ️ Nothing to backdate yet — there are no paid payslips between April and the payslip the lump sum lands on.');
    _clearRows();
  }
  // An unreadable period was excluded, so say the lump may be too low.
  const unread = est.skipped.length;
  if (unread) noticeEl.innerHTML += `<span class="pay-skip-warn"><span aria-hidden="true">⚠</span> Couldn’t read ${unread} saved payslip${unread > 1 ? 's' : ''} (${est.skipped.map(fdShort).join(', ')}), so this total may be too low. ${skippedAdvice({ unread: est.unread, damaged: unread - est.unread }, { where: ' on the calculator' }).replace(/^o/, 'O')}, then check again.</span>`;
  if (est.unpriced) noticeEl.innerHTML += `<span class="bp-notice-sep">${unpricedLeftOut(est.unpriced)}</span>`;
  _surfaceCorruptReset(noticeEl, pass);

  const lands = state === 'computed' && pass.pNum > 0;
  // bpIsEstimate: the result card must say "estimated" wherever it shows this figure. `missing`: the banner's "fill in
  // your hours" shows only beside the payslips the card names.
  return { bpAmount: lands ? est.total : 0, bpPNum: lands ? pass.pNum : 0, bpIsEstimate: _lumpIsEstimate(pass.ty), bpIncluded: pass.included,
           state, missing: state === 'computed' ? est.missing.length : 0 };
}
