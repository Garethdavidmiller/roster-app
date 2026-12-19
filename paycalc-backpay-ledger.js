// @ts-check
/**
 * paycalc-backpay-ledger.js — the back-pay card's part 4, "When your payslip arrives" (Release 2 of the evolution
 *   plan, sketch S3): the words under the box that takes the figure printed on the payslip, the three rows that keep
 *   the ESTIMATE beside it (C6, C7), and the card's sentence on how the lump is taxed, with its way to Year to Date
 *   (C8).
 *
 * Owns: bpDifference (the gap in words), renderBpLedger (the box's hint and the estimate / your payslip /
 *   difference rows), bpTaxLineHtml (the tax sentence and its link) and wireBpYtdLink (that link, on the payslip
 *   on screen).
 * Does NOT own: any figure. The estimate is the card's one accrual (paycalc-backpay-accrual.js →
 *   accrueAwardWindow), worked out by calcBackPay and handed in; the typed figure is today's manual mode's
 *   (`bpManualAmt`, its blob, switch and default unchanged), and it alone joins the take-home, through the opt-in
 *   tick, exactly as before. Nothing here writes.
 *
 * WHY THE ESTIMATE STAYS. Before Release 2 a figure typed from the payslip REPLACED the estimate on the card, so a
 * member whose back pay was £148.46 less than the estimate read "the app agrees" (C6) — and the box asked for "the
 * total back-pay figure", though the payslip may split it over several lines (C7). The rows show both figures and
 * the difference in words, and the hint asks for every line added together, in the card's help's own words: the
 * payslip's exact line names wait for a real award payslip (owner's call 10), so none is invented here.
 *
 * NO ESTIMATE IS NEVER £0. With no usable hourly-rate pair (`needs-rate`: CES 2025/26's old rate is not on record;
 * `rate-order`), or a window that accrued nothing, the estimate row reads "—" and no difference is worked out
 * (invariant 1). The rows carry no `data-row`: the same-£ guard records the lump in play (`bp-total`), and these
 * are a display beside it.
 */

import { fmt, fdLong } from './paycalc-format.js';
import { formatISO } from './date-format.js';
import { openCard } from './card-collapse.js';

/**
 * The payslip's back pay against the estimate, in words: "£148.46 less", "£12.00 more" or "the same" under a
 * penny — never a bare minus sign. Null with no estimate to compare.
 * @param {number|null} estimate @param {number} payslip @returns {{ short: string, sentence: string }|null}
 */
export function bpDifference(estimate, payslip) {
  if (!(estimate != null && estimate > 0)) return null;
  const gap = Math.round((payslip - estimate) * 100) / 100;
  if (Math.abs(gap) < 0.01) return { short: 'the same', sentence: 'Your payslip’s back pay matches the estimate.' };
  const amount = fmt(Math.abs(gap));
  return gap < 0
    ? { short: `${amount} less`, sentence: `Your payslip’s back pay is ${amount} less than the estimate. If yours is lower, check you added every back-pay line.` }
    : { short: `${amount} more`, sentence: `Your payslip’s back pay is ${amount} more than the estimate.` };
}

/** @param {string} id */
const $ = id => document.getElementById(id);
/** @param {string} id @param {string} text */
const _text = (id, text) => { const el = $(id); if (el) el.textContent = text; };

/**
 * What part 4 needs of the window's accrual: its total as the estimate (none with no usable rate pair, or a window
 * that accrued nothing), and how complete it is — payslips that could not be read, and payslips with no hours saved,
 * which the accrual counts at the basic-rate arrears only.
 * @param {import('./paycalc-backpay-accrual.js').BackPayAccrual|null} est
 * @returns {{ estimate: number|null, skipped: number, missing: number }}
 */
export function ledgerEstimate(est) {
  if (!est) return { estimate: null, skipped: 0, missing: 0 };
  return { estimate: est.total > 0 ? est.total : null, skipped: est.skipped.length, missing: est.missing.length };
}

/**
 * Part 4's words and rows. `payslip` is the typed figure (null or 0: nothing typed, so no rows); `estimate` the
 * accrual's total (null: none to compare, "—"); `skipped` how many saved payslips the accrual could not read, and
 * `missing` how many it counted at the basic-rate arrears only because no hours are saved — either makes the estimate
 * low, and the hint says so, or a payslip figure above it would read as payroll's mistake.
 * Called on EVERY exit of calcBackPay — with no `payslip` where the card shows no typed figure — so no row outlives
 * the render that drew it, and the hint names the payslip that carries the lump before anything is typed.
 * @param {{ estimate: number|null, payslip: number|null, payday: Date|null, skipped?: number, missing?: number }|null} s
 */
export function renderBpLedger(s) {
  const ledger = $('bpLedger');
  const on = s?.payday ? `your ${fdLong(s.payday)} payslip` : 'the payslip that carried it';
  _text('bpManualHint', `Add together every back-pay line on ${on}. It may be split across basic pay, overtime, RDW and London Allowance.`);
  if (!ledger) return;
  ledger.hidden = !(s && s.payslip != null && s.payslip > 0);
  if (!s || ledger.hidden) return;
  const payslip = /** @type {number} */ (s.payslip);
  const est = s.estimate != null && s.estimate > 0 ? s.estimate : null;
  const diff = bpDifference(est, payslip);
  _text('bpLedgerEst', est != null ? fmt(est) : '—');
  _text('bpLedgerPayslip', fmt(payslip));
  _text('bpLedgerDiff', diff ? diff.short : '—');
  _text('bpLedgerHint', diff ? `${diff.sentence}${_lowNotes(s.missing ?? 0, s.skipped ?? 0)}` : 'There’s no estimate to compare it with.');
}

/** Why the estimate may be low: payslips counted at the basic-rate arrears only, and payslips that could not be read.
 *  @param {number} missing @param {number} skipped @returns {string} */
function _lowNotes(missing, skipped) {
  const one = (/** @type {number} */ n) => (n === 1 ? 'payslip' : 'payslips');
  let out = '';
  if (missing > 0) out += ` The estimate counts ${missing} ${one(missing)} with no hours saved at the basic-rate arrears only, so it may be low.`;
  if (skipped > 0) out += ` The estimate may be too low: ${skipped} saved ${one(skipped)} couldn’t be read.`;
  return out;
}

/**
 * The tax sentence (C8) — the lump is taxed as PAY on that one payslip, never "in full" — in the past tense once
 * that payslip may be in the member's hand (`inHand`: its cut-off, the clock the banner reads), and its way to Year
 * to Date: on the payslip that carries the lump, a button that opens the Year to Date box there; anywhere else, a
 * link to that payslip's. Every input is app-internal, so nothing needs escaping.
 * @param {{ inHand: boolean, payday: Date, here: boolean }} o @returns {string} HTML
 */
export function bpTaxLineHtml({ inHand, payday, here }) {
  const link = here
    ? '<button type="button" class="bp-ytd-link" data-bp-ytd="here">Year to Date ›</button>'
    : `<a class="bp-ytd-link" href="./paycalc.html?payday=${formatISO(payday)}#payslipCard">Year to Date ›</a>`;
  return `ℹ️ The lump ${inHand ? 'was' : 'is'} taxed as pay on that one payslip, so its tax depends on your pay for the year so far. ${link}`;
}

let _ytdWired = false;
/** The tax sentence's button, on the payslip on screen: opens the Year to Date box with the cursor in its first
 *  field, as the take-home's "Add them" does. Delegated, because calcBackPay rewrites the notice on every render. */
export function wireBpYtdLink() {
  const card = $('backPayCard');
  if (_ytdWired || !card) return;
  _ytdWired = true;
  card.addEventListener('click', (e) => {
    const btn = e.target instanceof Element ? e.target.closest('[data-bp-ytd="here"]') : null;
    if (btn) openCard('payslipCard', 'payslipCardBody', 'payslipCardToggle', { focusId: 'ytdPay' });
  });
}
