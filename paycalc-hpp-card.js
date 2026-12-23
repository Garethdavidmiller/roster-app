// @ts-check
/**
 * paycalc-hpp-card.js — PAINTS the Holiday Pay Premium card for a tax year: part 1 (which premium comes next, and when),
 *   part 2 (how much, and from what), part 3 (where the figure comes from, and the one act that makes it closer), and the
 *   "one after" disclosure. What each part says and asks is decided by paycalc-hpp-view.js → premiumView, never here.
 *
 * Owns: the two blocks' element ids (HPP_BLOCKS), their painting (renderHppLead, renderHppNext), the card's
 *   year chip, and the fill's receipt on this card (setHppFillReceipt).
 * Does NOT own: any figure — each block paints the `HppFigure` that paycalc-hpp.js → hppFigureFor worked out and
 *   that calcHPP hands in — nor any write (the one writer is keepYearFigure; the rough source's box writes the year's
 *   Year to Date pair through paycalc-ytd-in-place.js), nor part 4, the payslip's own
 *   figure beside the estimate (paycalc-hpp-confirm.js), nor the fill itself (paycalc-year-card.js →
 *   runFillForYear, wired by paycalc-card-inputs.js).
 *
 * ONE YEAR PER BLOCK. The lead block keeps the card's original ids (every spec and the notice name them); the
 * block for the year after has its own (`hppNext…`), so its radios and typed box can only ever act on its year.
 * Reads nothing and writes nothing of its own but the DOM. A stand-in element with no attributes (a unit test's)
 * is left alone by the `data-row` marks.
 */

import { moneyTextComplete } from './number-utils.js';
import { premiumView, premiumNoteHtml } from './paycalc-hpp-view.js';
/** @typedef {import('./paycalc-calc.js').TaxYear} TaxYear */
/** @typedef {import('./paycalc-periods.js').Period} Period */
/** @typedef {import('./paycalc-hpp.js').HppFigure} HppFigure */
/** @typedef {import('./paycalc-hpp-view.js').PremiumView} PremiumView */
/** @typedef {'lead'|'next'} HppBlock */
/** @typedef {{ viewedTy: TaxYear|null, viewedP: Period|undefined, hold: boolean }} HppCtx */

/**
 * Put a premium read off a payslip back in its box: this card's two boxes for one.
 * Never over the member's own text while it is not a figure: it stays, with its reason under it, until they mend it —
 * but only on the payslip it was typed for. Carried to another one, a "." hid that payslip's confirmed premium,
 * and clearing it then deleted that premium (`data-for` names whose text the box holds).
 * @param {HTMLInputElement} input @param {string|null} raw the figure as stored @param {string} on the payslip, in words
 */
export function showTypedFigure(input, raw, on) {
  if (document.activeElement !== input && (input.dataset.for !== on || moneyTextComplete(input.value))) input.value = raw || '';
  input.dataset.for = on;
}

/** Each block's element ids. The lead block's are the card's original ones. */
export const HPP_BLOCKS = /** @type {const} */ ({
  lead: { radioName: 'hppMode', hours: 'hppModeHours', ytd: 'hppModeYtd', exact: 'hppModeExact',
    hoursAmt: 'hppModeHoursAmt', ytdAmt: 'hppModeYtdAmt', exactAmt: 'hppModeExactAmt', modeName: 'hppModeName',
    tile: 'hppTile', label: 'hppLabel', amount: 'hppAmount', basis: 'hppBasis',
    hoursWrap: 'hppHoursWrap', fillBtn: 'hppFillBtn', fillLabel: 'hppFillLabel', receipt: 'hppFillReceipt',
    ytdWrap: 'hppYtdWrap', ytdNeeds: 'hppYtdNeeds', exactWrap: 'hppExactWrap', exactInput: 'hppExactAmt',
    exactLabel: 'hppExactLabel', exactHint: 'hppExactHint',
    ytdField: 'hppYtdField', ytdInput: 'hppYtdPayIn', ytdLabel: 'hppYtdPayLabel', ytdWarn: 'hppYtdPayWarn' },
  next: { radioName: 'hppNextMode', hours: 'hppNextModeHours', ytd: 'hppNextModeYtd', exact: 'hppNextModeExact',
    hoursAmt: 'hppNextModeHoursAmt', ytdAmt: 'hppNextModeYtdAmt', exactAmt: 'hppNextModeExactAmt', modeName: 'hppNextModeName',
    tile: 'hppNextTile', label: 'hppNextLabel', amount: 'hppNextAmount', basis: 'hppNextBasis',
    hoursWrap: 'hppNextHoursWrap', fillBtn: 'hppNextFillBtn', fillLabel: 'hppNextFillLabel', receipt: 'hppNextFillReceipt',
    ytdWrap: 'hppNextYtdWrap', ytdNeeds: 'hppNextYtdNeeds', exactWrap: 'hppNextExactWrap', exactInput: 'hppNextExactAmt',
    exactLabel: 'hppNextExactLabel', exactHint: 'hppNextExactHint',
    ytdField: 'hppNextYtdField', ytdInput: 'hppNextYtdPayIn', ytdLabel: 'hppNextYtdPayLabel', ytdWarn: 'hppNextYtdPayWarn' },
});

/** What the fill under a block's source list did last, by tax year, each with a serial — shown until the block's
 *  year or source changes (`_paintFill`), and written into its status region only when it is NEW, so a
 *  recalculation never re-announces it. */
const _receipts = /** @type {Map<string, { lines: string[], id: number }>} */ (new Map());
let _receiptSerial = 0;
/** What each block last showed: its year and source. */
const _shownAs = /** @type {Record<string, string>} */ ({});

/** Keep a fill's receipt lines for a tax year's block (the next render shows them). @param {string} tyLabel @param {string[]} lines */
export function setHppFillReceipt(tyLabel, lines) { _receipts.set(tyLabel, { lines, id: ++_receiptSerial }); }

/** @param {string} id */
const $ = id => document.getElementById(id);
/** Name a figure by its ROLE and year (`data-row`; paycalc-breakdown.js's header says what reads it). @param {Element|null} el @param {string} key */
const _markRow = (el, key) => { if (typeof el?.setAttribute === 'function') el.setAttribute('data-row', key); };
/** @param {string} id @param {string} text */
const _text = (id, text) => { const el = $(id); if (el) el.textContent = text; };
/** @param {string} id @param {string} html */
const _html = (id, html) => { const el = $(id); if (el) el.innerHTML = html; };
/** @param {string} id @param {boolean} hidden */
const _hide = (id, hidden) => { const el = $(id); if (el) el.hidden = hidden; };
/** A box's own warning line: written only when it changes, so a recalculation never re-announces it. @param {string} id @param {string} text */
const _say = (id, text) => { const el = $(id); if (el && el.textContent !== text) { el.textContent = text; el.classList.toggle('show', !!text); } };

/** The compact year a header chip shows ("25/26"). @param {TaxYear} ty */
const _chipYear = ty => (/^\d{4}\/\d{2}$/.test(ty.label) ? ty.label.slice(2) : ty.label);

/** The tile: green with the figure, or sunken with why there is none. @param {HppBlock} block @param {HppFigure} r @param {PremiumView} v */
function _paintTile(block, r, v) {
  const ids = HPP_BLOCKS[block];
  $(ids.tile)?.classList.toggle('hpp-result--none', !v.tile.green);
  _text(ids.label, v.tile.title);
  _markRow($(ids.amount), `hpp-est-${r.ty.label}`);
  _text(ids.amount, v.tile.figure);
  _html(ids.basis, v.tile.basis);
}

/** The radios' figures. @param {HppBlock} block @param {HppFigure} r @param {PremiumView} v */
function _paintAmounts(block, r, v) {
  const ids = HPP_BLOCKS[block], y = r.ty.label;
  for (const [id, role] of /** @type {const} */ ([[ids.hoursAmt, 'hours'], [ids.ytdAmt, 'ytd'], [ids.exactAmt, 'exact']])) {
    _markRow($(id), `hpp-mode-${role}-${y}`);
    _text(id, v.amounts[role]);
  }
  _text(ids.modeName, `Where should the ${y} estimate come from?`);
}

/** The fill's button, and its receipt. @param {HppBlock} block @param {HppFigure} r @param {PremiumView} v */
function _paintFill(block, r, v) {
  const ids = HPP_BLOCKS[block];
  // The receipt belongs to the year and source it was made under: either changing on this block retires it.
  const now = `${r.ty.label}|${r.choice}`, was = _shownAs[block];
  if (was && was !== now) _receipts.delete(was.split('|')[0]);
  _shownAs[block] = now;
  const receipt = _receipts.get(r.ty.label);
  const btn = /** @type {HTMLButtonElement|null} */ ($(ids.fillBtn));
  _hide(ids.hoursWrap, v.ask.kind !== 'fill');
  if (btn && !btn.dataset.filling) {
    btn.dataset.ty = r.ty.label;
    if (v.ask.kind === 'fill') _text(ids.fillLabel, v.ask.label);
  }
  const rEl = $(ids.receipt);
  if (!rEl) return;
  rEl.hidden = !receipt;
  const rid = receipt ? String(receipt.id) : '';
  if (rEl.dataset.rid === rid) return;   // the same receipt: its status region is left alone
  rEl.dataset.rid = rid;
  rEl.innerHTML = receipt ? receipt.lines.map(l => `<div>${l}</div>`).join('') : '';
}

/** The rough source's box and words. @param {HppBlock} block @param {PremiumView} v */
function _paintTaxable(block, v) {
  const ids = HPP_BLOCKS[block];
  _hide(ids.ytdWrap, v.source !== 'ytd');
  if (v.source !== 'ytd') return;
  const typeHere = v.ask.kind === 'taxable-here';
  _hide(ids.ytdField, !typeHere);
  if (typeHere) _text(ids.ytdLabel, v.ask.label);
  else {
    // A figure typed and not saved never comes back with the box: the pair may be emptied again later.
    _say(ids.ytdWarn, '');
    const box = /** @type {HTMLInputElement|null} */ ($(ids.ytdInput));
    if (box) { box.value = ''; box.removeAttribute?.('aria-invalid'); }
  }
  _html(ids.ytdNeeds, v.ask.html);
}

/** The box for the premium already inside the year. @param {PremiumView} v @param {boolean} hold */
function _paintBefore(v, hold) {
  const b = v.before;
  _hide('hppBeforeField', !b);
  if (!b) return;
  _text('hppBeforeLabel', b.label);
  const input = /** @type {HTMLInputElement|null} */ ($('hppBeforeIn'));
  if (input) { showTypedFigure(input, b.raw, b.on); input.disabled = hold; }
  _html('hppBeforeHint', b.html);
}

/** Part 3 for a block: the radios' figures, then what the chosen source asks for, in the wrap under the list.
 *  @param {HppBlock} block @param {HppFigure} r @param {PremiumView} v @param {boolean} hold */
function _paintSources(block, r, v, hold) {
  const ids = HPP_BLOCKS[block];
  _paintAmounts(block, r, v);
  _paintFill(block, r, v);
  _paintTaxable(block, v);
  if (block === 'lead') _paintBefore(v, hold);
  _hide(ids.exactWrap, v.source !== 'exact');
  if (v.ask.kind === 'figure') { _text(ids.exactLabel, v.ask.label); _text(ids.exactHint, v.ask.html); }
}

// ── THE BLOCKS ───────────────────────────────────────────────────────────────────────────────────

/**
 * The lead block: part 1, the chip, parts 2 and 3, and the "How is this calculated?" note. With no year to lead
 * (a member with no year on record they can see) the card shows its header and explainer only.
 * @param {TaxYear|null} ty @param {HppFigure|null} r @param {HppCtx} ctx
 */
export function renderHppLead(ty, r, ctx) {
  const chip = $('hppYearChip');
  if (chip) chip.textContent = ty ? _chipYear(ty) : '';
  for (const id of ['hppWhen', 'hppTile', 'hppModeRow']) _hide(id, !ty || !r);
  if (!ty || !r) { for (const id of ['hppHoursWrap', 'hppYtdWrap', 'hppExactWrap', 'hppFillReceipt']) _hide(id, true); return; }
  const v = premiumView(r, { isLead: true, viewedTy: ctx.viewedTy, viewedP: ctx.viewedP });
  _html('hppWhen', v.when);
  _html('hppNote', premiumNoteHtml(ty));
  _paintTile('lead', r, v);
  _paintSources('lead', r, v, ctx.hold);
}

/**
 * The "one after" block: its toggle names the year and its January ("2026/27’s premium (January 2028)"), and
 * opens that year's own parts 2 and 3. Hidden when there is no such year on record for this member.
 * @param {TaxYear|null} ty @param {HppFigure|null} r @param {HppCtx} ctx
 */
export function renderHppNext(ty, r, ctx) {
  const toggle = $('hppNextToggle');
  if (!ty || !r) {
    if (toggle) toggle.hidden = true;
    _hide('hppNextBody', true);
    return;
  }
  if (toggle) { toggle.hidden = false; toggle.dataset.year = ty.label; }   // the year "For the premium"'s link looks for
  _text('hppNextToggleLabel', `${ty.label}’s premium (January ${ty.hppPaidJan})`);
  _hide('hppNextBody', toggle?.getAttribute('aria-expanded') !== 'true');
  const v = premiumView(r, { isLead: false, viewedTy: ctx.viewedTy, viewedP: ctx.viewedP });
  _paintTile('next', r, v);
  _paintSources('next', r, v, ctx.hold);
}

/** Open or shut the "one after" block (its toggle's click). */
export function toggleHppNext() {
  const toggle = $('hppNextToggle');
  if (!toggle) return;
  const open = toggle.getAttribute('aria-expanded') !== 'true';
  toggle.setAttribute('aria-expanded', String(open));
  _hide('hppNextBody', !open);
}
