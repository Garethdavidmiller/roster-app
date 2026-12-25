// @ts-check
/**
 * paycalc-hpp-card.js — PAINTS the Holiday Pay Premium card: which premium comes next, how much and from what, where
 * the figure comes from, and the "one after" disclosure. What each part says is paycalc-hpp-view.js → premiumView's.
 *
 * Does NOT own any figure (each block paints the `HppFigure` that hppFigureFor worked out), any write (keepYearFigure;
 * paycalc-ytd-in-place.js), part 4 (paycalc-hpp-confirm.js) or the fill (paycalc-year-card.js → runFillForYear).
 *
 * ONE YEAR PER BLOCK. The lead block keeps the card's original ids (every spec and the notice name them); the block for
 * the year after has its own (`hppNext…`), so its controls can only ever act on its year. Touches nothing but the DOM.
 */

import { moneyTextComplete } from './number-utils.js';
import { markMoneyNotKept } from './paycalc-inputs.js';
import { premiumView, premiumNoteHtml } from './paycalc-hpp-view.js';
/** @typedef {import('./paycalc-calc.js').TaxYear} TaxYear */
/** @typedef {import('./paycalc-periods.js').Period} Period */
/** @typedef {import('./paycalc-hpp.js').HppFigure} HppFigure */
/** @typedef {import('./paycalc-hpp-view.js').PremiumView} PremiumView */
/** @typedef {'lead'|'next'} HppBlock */
/** @typedef {{ viewedTy: TaxYear|null, viewedP: Period|undefined, hold: boolean }} HppCtx */

/**
 * Put a stored premium figure back in its box. Never over the member's own text while it is not a figure, or one the
 * device did not keep: it stays, with its reason under it, but only on the payslip or year it was typed for. Carried to
 * another, a "." would hide that payslip's confirmed premium, and clearing it would then delete that premium
 * (`data-for` names whose text the box holds).
 * @param {HTMLInputElement} input @param {string|null} raw the figure as stored @param {string} on whose it is, in words
 */
export function showTypedFigure(input, raw, on) {
  const theirs = input.dataset.for === on && (!!input.dataset.notKept || !moneyTextComplete(input.value));
  if (document.activeElement !== input && !theirs) { input.value = raw || ''; markMoneyNotKept(input, null); }
  input.dataset.for = on;
}

/** Each block's element ids. */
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

/** What the last fill did, by tax year, each with a serial: shown until the block's year or source changes, and written
 *  into its status region only when NEW, so a recalculation never re-announces it. */
const _receipts = /** @type {Map<string, { lines: string[], id: number }>} */ (new Map());
let _receiptSerial = 0;
/** What each block last showed: its year and source. */
const _shownAs = /** @type {Record<string, string>} */ ({});

/** Keep a fill's receipt for the next render. @param {string} tyLabel @param {string[]} lines */
export function setHppFillReceipt(tyLabel, lines) { _receipts.set(tyLabel, { lines, id: ++_receiptSerial }); }

/** @param {string} id */
const $ = id => document.getElementById(id);
/** Name a figure by its ROLE and year (paycalc-breakdown.js's header). @param {Element|null} el @param {string} key */
const _markRow = (el, key) => { if (typeof el?.setAttribute === 'function') el.setAttribute('data-row', key); };
/** @param {string} id @param {string} text */
const _text = (id, text) => { const el = $(id); if (el) el.textContent = text; };
/** @param {string} id @param {string} html */
const _html = (id, html) => { const el = $(id); if (el) el.innerHTML = html; };
/** @param {string} id @param {boolean} hidden */
const _hide = (id, hidden) => { const el = $(id); if (el) el.hidden = hidden; };
/** A box's warning line, written only when it changes: never re-announced. @param {string} id @param {string} text */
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
  // The receipt belongs to the year and source it was made under.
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
  if (rEl.dataset.rid === rid) return;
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
    // A figure typed and not saved never comes back with the box.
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

/** Part 3 for a block: the radios' figures, then what the chosen source asks for.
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

/**
 * The lead block. With no year to lead, the card shows its header and explainer only.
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
 * The "one after" block: its toggle names the year and its January. Hidden when there is no such year for this member.
 * @param {TaxYear|null} ty @param {HppFigure|null} r @param {HppCtx} ctx
 */
export function renderHppNext(ty, r, ctx) {
  const toggle = $('hppNextToggle');
  if (!ty || !r) {
    if (toggle) toggle.hidden = true;
    _hide('hppNextBody', true);
    return;
  }
  if (toggle) { toggle.hidden = false; toggle.dataset.year = ty.label; }   // "For the premium"'s link looks for it
  _text('hppNextToggleLabel', `${ty.label}’s premium (January ${ty.hppPaidJan})`);
  _hide('hppNextBody', toggle?.getAttribute('aria-expanded') !== 'true');
  const v = premiumView(r, { isLead: false, viewedTy: ctx.viewedTy, viewedP: ctx.viewedP });
  _paintTile('next', r, v);
  _paintSources('next', r, v, ctx.hold);
}

/** Open or shut the "one after" block. */
export function toggleHppNext() {
  const toggle = $('hppNextToggle');
  if (!toggle) return;
  const open = toggle.getAttribute('aria-expanded') !== 'true';
  toggle.setAttribute('aria-expanded', String(open));
  _hide('hppNextBody', !open);
}
