// @ts-check
/**
 * paycalc-hpp-confirm.js — the Holiday Pay Premium card's part 4, "When your payslip arrives": the box for the premium
 * printed on the January payslip, and the three rows that keep the estimate beside it.
 *
 * Does NOT own any estimate (hppFigureFor), which year leads (hppLeadYear), which payslip carries a premium (invariant
 * 4), the words (confirmView) or the take-home: the premium joins a January payslip only through its opt-in tick.
 *
 * WHY THE ESTIMATE STAYS: a typed figure shown IN PLACE of it would let a member paid well under it read "the app
 * agrees". The take-home is the other way: once ticked it adds the payslip's figure, never the estimate.
 *
 * THE YEAR. The box is keyed on the LEAD year, never "the viewed year − 1", which is right only by luck. The lead holds
 * to the end of the tax year that January is in, so the box and the rows stay where the member typed.
 *
 * THE HOLD (paycalc-unread.js rule 4). While anything is unread the write gate refuses every write, and `hold` disables
 * the box: its read may be the failed one.
 */

import { paySetVerified, payDelVerified } from './paycalc-store.js';
import { hppActualKey } from './paycalc-migrations.js';
import { priorHppToStore } from './paycalc-hpp-reads.js';
import { showTypedFigure } from './paycalc-hpp-card.js';
import { confirmView } from './paycalc-hpp-view.js';
/** @typedef {import('./paycalc-calc.js').TaxYear} TaxYear */
/** @typedef {import('./paycalc-hpp.js').HppFigure} HppFigure */

/**
 * Commit the premium typed from the January payslip into year `ty`. The caller commits on `change`, never per
 * keystroke, which would flash "£8.00" on the way to 843 and let a stray key delete a confirmed figure. ONLY A BLANK
 * BOX CLEARS IT; a typed 0 is a confirmed figure (a year of absence). ANYTHING ELSE THAT IS NOT A FIGURE KEEPS IT,
 * "12abc" and "." alike: the box keeps the member's text and says why under it (moneyBoxUnread).
 * @param {{ label: string }|null} ty  the lead year, or the year before it from the rough estimate's box
 * @param {string} raw - the field's text
 * @returns {boolean} false when the device did not keep it: the caller says so, and the card goes on showing what is
 *   stored (text that is not a figure asks for no write, so it is no failure)
 */
export function commitHppActual(ty, raw) {
  if (!ty) return true;
  if (String(raw ?? '').trim() === '') return payDelVerified(hppActualKey(ty));
  const v = priorHppToStore(raw);
  return v == null || paySetVerified(hppActualKey(ty), v);   // not a figure: deletes nothing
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
 * Part 4 for the lead year. Hidden with no year to lead.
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
