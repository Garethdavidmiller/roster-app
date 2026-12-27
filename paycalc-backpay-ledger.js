// @ts-check
/**
 * paycalc-backpay-ledger.js — the back-pay card's part 4, "When your payslip arrives": the words under the box for
 * the payslip's figure, the rows that keep the ESTIMATE beside it, and the sentence on how the lump is taxed.
 *
 * Does NOT own any figure, and writes nothing. The estimate is the card's one accrual (accrueAwardWindow), handed in
 * by calcBackPay; the typed figure is `bpManualAmt`, and it alone joins the take-home, through the opt-in tick.
 *
 * WHY THE ESTIMATE STAYS: if a typed figure REPLACED it, a member paid well under the estimate would read "the app
 * agrees", and the payslip may split the lump over several lines. The hint asks for every line added together in plain
 * words: the payslip's exact line names wait for a real award payslip (owner decision), so none is invented here.
 *
 * NO ESTIMATE IS NEVER £0. With no usable rate pair, or a window that accrued nothing, the row reads "—" and no
 * difference is worked out (invariant 1). The rows carry no `data-row`: the same-£ guard records the lump in play
 * (`bp-total`), and these are only a display beside it.
 */

import { fmt, fdLong, gapInWords, unpricedLeftOut } from './paycalc-format.js';
import { $, setText } from './paycalc-inputs.js';
import { formatISO } from './date-format.js';
import { openCard } from './card-collapse.js';

/**
 * The payslip's back pay against the estimate (`gapInWords`), and the sentence on it. Null with no estimate to compare.
 * @param {number|null} estimate @param {number} payslip @returns {{ short: string, sentence: string }|null}
 */
export function bpDifference(estimate, payslip) {
  const short = gapInWords(estimate, payslip);
  if (!short) return null;
  if (short === 'the same') return { short, sentence: 'Your payslip’s back pay matches the estimate.' };
  const check = short.endsWith('less') ? ' Check you added every back-pay line. If you did, and the gap is more than a few pounds, ask Resources or your manager.' : '';
  return { short, sentence: `Your payslip’s back pay is ${short} than the estimate.${check}` };
}

/**
 * What part 4 needs of the accrual: its total as the estimate (null with no usable rate pair, or where nothing
 * accrued), and how complete it is. `unpriced`: payslips it leaves out, worked in a grade with no rates.
 * @param {import('./paycalc-backpay-accrual.js').BackPayAccrual|null} est
 * @returns {{ estimate: number|null, skipped: number, missing: number, unpriced: number }}
 */
export function ledgerEstimate(est) {
  if (!est) return { estimate: null, skipped: 0, missing: 0, unpriced: 0 };
  return { estimate: est.total > 0 ? est.total : null, skipped: est.skipped.length, missing: est.missing.length, unpriced: est.unpriced };
}

/**
 * Part 4's words and rows. `payslip` is the typed figure (null or 0: no rows); `estimate` null draws "—"; `skipped`
 * payslips could not be read, `missing` ones had no hours saved and `unpriced` ones are left out. Each makes the estimate low, and the hint says
 * so, or a payslip figure above it would read as payroll's mistake.
 * Called on EVERY exit of calcBackPay, so no row outlives the render that drew it and the hint always names the
 * payslip that carries the lump.
 * @param {{ estimate: number|null, payslip: number|null, payday: Date|null, skipped?: number, missing?: number, unpriced?: number }|null} s
 */
export function renderBpLedger(s) {
  const ledger = $('bpLedger');
  const on = s?.payday ? `your ${fdLong(s.payday)} payslip` : 'the payslip that carried it';
  setText('bpManualHint', `Add together every back-pay line on ${on}. It may be split across basic pay, overtime, RDW and London Allowance.`);
  if (!ledger) return;
  ledger.hidden = !(s && s.payslip != null && s.payslip > 0);
  if (!s || ledger.hidden) return;
  const payslip = /** @type {number} */ (s.payslip);
  const est = s.estimate != null && s.estimate > 0 ? s.estimate : null;
  const diff = bpDifference(est, payslip);
  setText('bpLedgerEst', est != null ? fmt(est) : '—');
  setText('bpLedgerPayslip', fmt(payslip));
  setText('bpLedgerDiff', diff ? diff.short : '—');
  setText('bpLedgerHint', diff ? `${diff.sentence}${_lowNotes(s.missing ?? 0, s.skipped ?? 0)}${s.unpriced ? ` ${unpricedLeftOut(s.unpriced, 'The estimate leaves')}` : ''}`
    : 'There’s no estimate to compare it with.');
}

/** Why the estimate may be low. @param {number} missing @param {number} skipped @returns {string} */
function _lowNotes(missing, skipped) {
  const one = (/** @type {number} */ n) => (n === 1 ? 'payslip' : 'payslips');
  let out = '';
  if (missing > 0) out += ` ${missing} ${one(missing)} ${missing === 1 ? 'has' : 'have'} no hours saved, so the estimate counts only the rise on ${missing === 1 ? 'its' : 'their'} basic pay and London Allowance, and may be low.`;
  if (skipped > 0) out += ` The estimate may be too low: ${skipped} saved ${one(skipped)} couldn’t be read.`;
  return out;
}

/**
 * The tax sentence: the lump is taxed as PAY on that one payslip, never "in full"; past tense once that payslip may be
 * in the member's hand (`inHand`: its cut-off). On the payslip that carries the lump, the link opens Year to Date
 * there; elsewhere it goes to that payslip's. Every input is app-internal, so nothing needs escaping.
 * @param {{ inHand: boolean, payday: Date, here: boolean }} o @returns {string} HTML
 */
export function bpTaxLineHtml({ inHand, payday, here }) {
  const link = here
    ? '<button type="button" class="bp-ytd-link" data-bp-ytd="here">Year to Date ›</button>'
    : `<a class="bp-ytd-link" href="./paycalc.html?payday=${formatISO(payday)}#payslipCard">Year to Date ›</a>`;
  return `ℹ️ The lump ${inHand ? 'was' : 'is'} taxed as pay on that one payslip, so its tax depends on your pay for the year so far. ${link}`;
}

let _ytdWired = false;
/** The tax sentence's button: opens the Year to Date box with the cursor in its first field. Delegated, because
 *  calcBackPay rewrites the notice on every render. */
export function wireBpYtdLink() {
  const card = $('backPayCard');
  if (_ytdWired || !card) return;
  _ytdWired = true;
  card.addEventListener('click', (e) => {
    const btn = e.target instanceof Element ? e.target.closest('[data-bp-ytd="here"]') : null;
    if (btn) openCard('payslipCard', 'payslipCardBody', 'payslipCardToggle', { focusId: 'ytdPay' });
  });
}
