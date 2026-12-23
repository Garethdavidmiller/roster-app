// @ts-check
/**
 * paycalc-hpp-confirm.js — the Holiday Pay Premium card's part 4, "When your payslip arrives": the box that takes
 *   the premium printed on the January payslip, and the three rows that keep the estimate beside it (C6).
 *
 * Owns: commitHppActual (the confirmed figure, committed on `change` into the LEAD year), renderHppConfirm (the
 *   box, its words, and the estimate / your payslip / difference rows), and the words for that difference
 *   (hppDifference).
 * Does NOT own: any estimate — the rows read the lead year's `HppFigure`, worked out once by paycalc-hpp.js →
 *   hppFigureFor — nor which year leads (hppLeadYear), nor which payslip carries a year's premium
 *   (paycalc-hpp-schedule.js, invariant 4), nor the take-home: the premium joins a January payslip only through
 *   the opt-in tick in its green note, which reads the STORED clean figure (readPayslipHpp), unchanged.
 *
 * WHY THE ESTIMATE STAYS ON THE CARD. A typed payslip figure shown IN PLACE of the estimate would let a member whose
 * premium was well under it read "the app agrees". So the rows show both, and the difference in words. The take-home
 * is the other way: once ticked it adds the payslip's figure, never the estimate (`resolveHppForPeriod`).
 *
 * THE YEAR. The box is keyed on the LEAD year (`commitHppActual(leadTy, raw)`), never "the viewed year − 1", which
 * writes the right year only by luck of arithmetic: the lead holds
 * to the end of the tax year that January is in, confirmed or not (paycalc-hpp-schedule.js → hppLeadTaxYear), so the box
 * and the rows stay where the member typed.
 *
 * THE HOLD (paycalc-unread.js rule 4). While anything on screen is unread every write goes through the write
 * gate, which refuses (paycalc-store.js), and `hold` disables the box: its read may be the failed one.
 */

import { getPeriods, payslipMayBeInHand } from './paycalc-periods.js';
import { paySet, payDel } from './paycalc-store.js';
import { hppActualKey } from './paycalc-migrations.js';
import { fmt, fdLong } from './paycalc-format.js';
import { hppPayslipForTaxYear } from './paycalc-hpp-schedule.js';
import { priorHppToStore } from './paycalc-hpp-reads.js';
import { moneyTextComplete } from './number-utils.js';
/** @typedef {import('./paycalc-calc.js').TaxYear} TaxYear */
/** @typedef {import('./paycalc-periods.js').Period} Period */
/** @typedef {import('./paycalc-hpp.js').HppFigure} HppFigure */

/**
 * Commit the premium typed from the January payslip into the LEAD year `ty`. The caller commits on `change`
 * (leaving the field), never per keystroke, which would flash "£8.00" on the way to 843 and let a stray key delete
 * a confirmed figure. ONLY A BLANK BOX CLEARS IT; a typed 0 is a confirmed figure (a year of absence).
 * ANYTHING ELSE THAT IS NOT A FIGURE KEEPS IT — "12abc", and the shapes on the way to one ("." "-" "1,234,5") —
 * else 401.10 replaced with "." and Tab DELETES the confirmation, because "." passes as a figure being typed and
 * then reads as nothing. The box keeps the member's text and says why
 * under it (paycalc-inputs.js → moneyBoxUnread), and the painter leaves that text alone (`renderHppConfirm`).
 * @param {{ label: string }|null} ty  the lead year (hppLeadYear), or the year before it from the rough estimate's box @param {string} raw - the field's text
 */
export function commitHppActual(ty, raw) {
  if (!ty) return;
  // the write gate refuses either while anything is unread
  if (String(raw ?? '').trim() === '') { payDel(hppActualKey(ty)); return; }
  const v = priorHppToStore(raw);
  if (v != null) paySet(hppActualKey(ty), v);   // no `else`: not a figure deletes nothing
}

/** The estimate's name in the rows, by where it came from. @param {'hours'|'ytd'|'exact'} choice */
const _estimateName = choice => (choice === 'ytd' ? 'Rough estimate' : choice === 'exact' ? 'Your figure' : 'Estimate from your payslips');

/**
 * The difference between the payslip's premium and the estimate, in words: "£154.26 less", "£12.00 more" or "the
 * same" under a penny — never a bare minus sign. Null with no estimate to compare.
 * WHY is said only where it can be true: missing payslips make the estimate from hours too LOW, never too high, and
 * neither the rough estimate nor the member's own figure is worked out from them.
 * @param {number} estimate @param {number} payslip @param {'hours'|'ytd'|'exact'} [choice] where the estimate came from
 * @returns {{ short: string, sentence: string }|null}
 */
export function hppDifference(estimate, payslip, choice = 'hours') {
  if (!(estimate > 0)) return null;
  const gap = Math.round((payslip - estimate) * 100) / 100;
  if (Math.abs(gap) < 0.01) return { short: 'the same', sentence: 'Your payslip’s premium matches the estimate.' };
  const word = gap < 0 ? 'less' : 'more';
  const why = choice === 'ytd' ? ' The rough estimate is only approximate.'
    : choice === 'hours' && gap > 0 ? ' Payroll works it out from all your pay; a gap usually means payslips, or overtime, that aren’t entered here.'
    : ' Payroll works it out from all your pay.';
  return { short: `${fmt(Math.abs(gap))} ${word}`,
    sentence: `Your payslip’s premium is ${fmt(Math.abs(gap))} ${word} than the estimate.${why}` };
}

/** @param {string} id */
const $ = id => document.getElementById(id);
/** Name a figure by its ROLE and year (`data-row`). @param {Element|null} el @param {string} key */
const _markRow = (el, key) => { if (typeof el?.setAttribute === 'function') el.setAttribute('data-row', key); };

/** The rows: the estimate (named by its source, "—" with none), the payslip, and the difference in words.
 *  @param {HppFigure} r */
function _paintLedger(r) {
  const ledger = $('hppLedger');
  if (!ledger) return;
  ledger.hidden = !r.hasActual;
  if (!r.hasActual) return;
  const y = r.ty.label;
  const est = r.estimate > 0 ? r.estimate : 0;
  const diff = hppDifference(est, r.actual, r.choice);
  const lbl = $('hppLedgerEstLbl');
  if (lbl) lbl.textContent = _estimateName(r.choice);
  const rows = /** @type {const} */ ([['hppLedgerEstRow', 'hppLedgerEst', 'est', est > 0 ? fmt(est) : '—'],
    ['hppLedgerPayslipRow', 'hppLedgerPayslip', 'payslip', fmt(r.actual)],
    ['hppLedgerDiffRow', 'hppLedgerDiff', 'diff', diff ? diff.short : '—']]);
  for (const [rowId, valId, role, text] of rows) {
    _markRow($(rowId), `hpp-ledger-${role}-${y}`);
    const v = $(valId);
    if (v) v.textContent = text;
  }
  const hint = $('hppLedgerHint');
  if (hint) hint.textContent = `${diff ? `${diff.sentence} ` : ''}It joins your take-home only when you tick it in the green note on that payslip.`;
}

/**
 * Part 4 for the lead year: before its January payslip can be in hand, one sentence saying when the box opens;
 * from its cut-off (`payslipMayBeInHand`, the app's one rule), or whenever a figure is stored — a wrong figure is
 * never locked in — the box, and once a figure is in it, the rows. Hidden with no year to lead.
 * @param {TaxYear|null} ty @param {HppFigure|null} r @param {{ hold?: boolean }} [o]
 */
export function renderHppConfirm(ty, r, { hold = false } = {}) {
  const section = $('priorHppSection');
  if (!section) return;
  section.classList.toggle('hidden', !ty || !r);
  if (!ty || !r) return;
  const carrier = hppPayslipForTaxYear(ty, getPeriods());
  const inHand = !!(carrier && payslipMayBeInHand(/** @type {Period} */ (carrier)));
  const anyStored = r.actualRaw != null && r.actualRaw.trim() !== '';
  const open = inHand || anyStored;
  const on = carrier ? `your ${fdLong(carrier.payday)} payslip` : `your January ${ty.hppPaidJan} payslip`;
  const when = $('hppArrivesWhen');
  if (when) {
    when.hidden = open;
    when.textContent = carrier
      ? `From ${fdLong(carrier.cutoff)}, when ${on} can be in your hand, type its premium here to see it beside the estimate.`
      : `Once ${on} arrives, type its premium here to see it beside the estimate.`;
  }
  const field = $('hppConfirmField');
  if (field) field.hidden = !open;
  const label = $('priorHppActualLabel');
  if (label) label.textContent = `Holiday Pay Premium on ${on}`;
  const input = /** @type {HTMLInputElement|null} */ ($('priorHppActualInput'));
  if (input) {
    // Never over the member's own text while it is not a figure: it stays, with its reason under it, until they mend it —
    // but only on the payslip it was typed for. Carried to another one, a "." hid that payslip's confirmed premium,
    // and clearing it then deleted that premium (`data-for` names whose text the box holds).
    const another = input.dataset.for !== on;
    if (document.activeElement !== input && (another || moneyTextComplete(input.value))) input.value = r.actualRaw || '';
    input.dataset.for = on;
    input.disabled = hold || !open;
  }
  const hint = $('priorHppActualHint');
  if (hint) hint.innerHTML = r.hasActual
    ? 'Clear the box to go back to the estimate.'
    : 'Find the <strong>Holiday Pay Premium</strong> line on that payslip and type it here.';   // the label above names it
  _paintLedger(r);
}
