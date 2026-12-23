// @ts-check
/**
 * paycalc-hpp-confirm.js — the Holiday Pay Premium card's part 4, "When your payslip arrives": the box that takes
 *   the premium printed on the January payslip, and the three rows that keep the estimate beside it (C6).
 *
 * Owns: commitHppActual (the confirmed figure, committed on `change` into the LEAD year) and renderHppConfirm, which
 *   paints the box and the estimate / your payslip / difference rows as paycalc-hpp-view.js → confirmView decides them.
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

import { paySet, payDel } from './paycalc-store.js';
import { hppActualKey } from './paycalc-migrations.js';
import { priorHppToStore } from './paycalc-hpp-reads.js';
import { showTypedFigure } from './paycalc-hpp-card.js';
import { confirmView } from './paycalc-hpp-view.js';
/** @typedef {import('./paycalc-calc.js').TaxYear} TaxYear */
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

/** @param {string} id */
const $ = id => document.getElementById(id);
/** @param {string} id @param {string} text */
const _text = (id, text) => { const el = $(id); if (el) el.textContent = text; };
/** Name a figure by its ROLE and year (`data-row`). @param {Element|null} el @param {string} key */
const _markRow = (el, key) => { if (typeof el?.setAttribute === 'function') el.setAttribute('data-row', key); };

/** The rows, or none. @param {string} y the year's label @param {ReturnType<typeof confirmView>['rows']} rows */
function _paintLedger(y, rows) {
  const ledger = $('hppLedger');
  if (!ledger) return;
  ledger.hidden = !rows;
  if (!rows) return;
  _text('hppLedgerEstLbl', rows.estimateName);
  for (const [rowId, valId, role, text] of /** @type {const} */ ([['hppLedgerEstRow', 'hppLedgerEst', 'est', rows.estimate],
    ['hppLedgerPayslipRow', 'hppLedgerPayslip', 'payslip', rows.payslip], ['hppLedgerDiffRow', 'hppLedgerDiff', 'diff', rows.diff]])) {
    _markRow($(rowId), `hpp-ledger-${role}-${y}`);
    _text(valId, text);
  }
  _text('hppLedgerHint', rows.hint);
}

/**
 * Part 4 for the lead year, as paycalc-hpp-view.js → confirmView decides it. Hidden with no year to lead.
 * @param {TaxYear|null} ty @param {HppFigure|null} r @param {{ hold?: boolean }} [o]
 */
export function renderHppConfirm(ty, r, { hold = false } = {}) {
  const section = $('priorHppSection');
  if (!section) return;
  section.classList.toggle('hidden', !ty || !r);
  if (!ty || !r) return;
  const v = confirmView(r);
  const when = $('hppArrivesWhen');
  if (when) { when.hidden = v.open; when.textContent = v.opens; }
  const field = $('hppConfirmField');
  if (field) field.hidden = !v.open;
  _text('priorHppActualLabel', v.label);
  const input = /** @type {HTMLInputElement|null} */ ($('priorHppActualInput'));
  if (input) { showTypedFigure(input, v.raw, v.on); input.disabled = hold || !v.open; }
  const hint = $('priorHppActualHint');
  if (hint) hint.innerHTML = v.hint;
  _paintLedger(ty.label, v.rows);
}
