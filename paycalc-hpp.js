// @ts-check
/**
 * paycalc-hpp.js — the Holiday Pay Premium: ONE FIGURE PER TAX YEAR, ONE WRITER, ONE YEAR PER BLOCK (owner decision).
 *
 * Owns: hppFigureFor (the only place a year's premium is worked out, from storage, never the DOM), keepYearFigure (the
 * only writer of a year's stored estimate), hppLeadYear, calcHPP (work out, store, paint) and each block's saved choice.
 * Does NOT own: the variable-pay formula, the hours estimate and what is on record (paycalc-hpp-reads.js), the rough
 * Year to Date route and the default source (paycalc-hpp-rough.js), the card (paycalc-hpp-card.js, -confirm.js), or
 * which payslip carries a premium (paycalc-hpp-schedule.js, invariant 4).
 *
 * WHY ONE FIGURE PER YEAR. Worked out only for the VIEWED payslip's year, a January premium would depend on which
 * payslip was opened first, and a 2026/27 payslip could not set 2025/26's source. So every reader asks hppFigureFor,
 * and the January tick adds the STORED figure (readPayslipHpp), written only from a clean, read one.
 */

import { taxYearForPeriod } from './paycalc-calc.js';
import { CONFIG, getPeriods, currentPeriodNum, viewedPeriod, isTaxYearVisible } from './paycalc-periods.js';
import { lsGetChecked } from './ls.js';
import { paySet, paySetVerified, payDel } from './paycalc-store.js';
import { hppEstKey, hppActualKey, hppModeKey } from './paycalc-migrations.js';
import { parseSmartFloat, moneyTextComplete } from './number-utils.js';
import { hppLeadTaxYear } from './paycalc-hpp-schedule.js';
import { resolveHppForPeriod, readHppState, _hoursEstimate, estimateToStore } from './paycalc-hpp-reads.js';
import { ytdRoughHpp, premiumSource, premiumStillToEstimate } from './paycalc-hpp-rough.js';
import { HPP_BLOCKS, renderHppLead, renderHppNext, showTypedFigure } from './paycalc-hpp-card.js';
import { renderHppConfirm } from './paycalc-hpp-confirm.js';
/** @typedef {import('./paycalc-hpp-card.js').HppBlock} HppBlock */
/** @typedef {import('./paycalc-calc.js').TaxYear} TaxYear */
/** @typedef {import('./paycalc-periods.js').Period} Period */

// ── The estimate and its sources ──
// Chiltern payroll's formula: variable pay above basic × 4/52, the genuinely VARIABLE premiums only (_varPayForPeriod).
// Three sources: 'hours' (the payslips entered), 'ytd' (the Year to Date Taxable Pay) or 'exact' (the member's figure).

/**
 * @typedef {{ ok: boolean, ty: TaxYear, choice: 'hours'|'ytd'|'exact', damaged: boolean,
 *   source: 'confirmed'|'hours'|'ytd'|'exact'|'none', amount: number, estimate: number, partial: boolean,
 *   storeValue: string|null, hasActual: boolean, actual: number, actualRaw: string|null, stored: number,
 *   hours: ReturnType<typeof _hoursEstimate>, ytd: ReturnType<typeof ytdRoughHpp>, ytdUnread: boolean,
 *   exact: number, exactRaw: string }} HppFigure
 */

/**
 * THE ONE PLACE A TAX YEAR'S HOLIDAY PAY PREMIUM IS WORKED OUT (owner decision), so a year's figure never depends on
 * which payslip the member opened. Which figure wins: a CONFIRMED one; otherwise the chosen source's; otherwise none.
 *
 * INPUTS ARE STORAGE ONLY, every read CHECKED. `partial` — the figure must not be STORED: a payslip of the year could
 * not be read (hours chosen), the choice is unreadable (the hours shown are a fallback nobody chose, and the stored
 * figure may be the member's own), or the Year to Date pair could not be read (rough chosen). `ok` false — the
 * confirmed figure could not be read, so which figure wins is unknown.
 * Writes nothing. @param {TaxYear} ty @param {{ ytdUnread?: boolean }} [o]  the page's own read of this year's Year to
 * Date pair failed @returns {HppFigure}
 */
export function hppFigureFor(ty, { ytdUnread = false } = {}) {
  const actualRead = lsGetChecked(hppActualKey(ty)), storedRead = lsGetChecked(hppEstKey(ty));
  const { hasActual, amount: actual } = resolveHppForPeriod(actualRead.value, null);
  const state = readHppState(ty);
  const hours = _hoursEstimate(ty, getPeriods());
  const src = premiumSource(ty, state, hours);
  const choice = src === 'unknown' ? 'hours' : src;
  const ytd = ytdRoughHpp(ty);
  const exact = Math.max(0, parseSmartFloat(state.exact) || 0);
  const yUnread = ytdUnread || !ytd.read;
  const estimate = choice === 'hours' ? hours.hpp : choice === 'ytd' ? (yUnread ? 0 : ytd.hpp) : exact;
  const partial = state.damaged || !storedRead.ok
    || (choice !== 'exact' && hours.skipped.length > 0) || (choice === 'ytd' && yUnread);
  const storeValue = estimateToStore(estimate);
  // £0.00 is still an answer when the source had something to go on, and "Not estimated yet" when it had nothing.
  const answered = storeValue != null || (choice === 'hours' && hours.pCount > 0)
    || (choice === 'ytd' && !yUnread && ytd.taxable > 0 && ytd.count > 0 && !ytd.unpriced && !ytd.early && !ytd.below);
  const source = hasActual ? 'confirmed' : answered ? choice : 'none';
  return {
    ok: actualRead.ok, ty, choice, damaged: state.damaged, source, amount: hasActual ? actual : estimate, estimate,
    partial, storeValue, hasActual, actual, actualRaw: actualRead.value,
    stored: _storedEstimate(storedRead.value),
    hours, ytd, ytdUnread: yUnread, exact, exactRaw: state.exact,
  };
}

/** A year's stored estimate as a figure; 0 for none. @param {string|null} raw */
const _storedEstimate = raw => resolveHppForPeriod(null, raw).amount;

/**
 * THE ONE WRITER of a year's stored premium estimate (`hppEstKey`, what the January payslip adds when ticked): the
 * clean figure, deleted at £0; never a partial or unread one, which would under-state that money. The write gate
 * refuses while anything is unread (paycalc-store.js).
 * @param {TaxYear} ty @param {HppFigure} r
 */
export function keepYearFigure(ty, r) {
  if (!r.ok || r.partial) return;
  if (r.storeValue != null) paySet(hppEstKey(ty), r.storeValue); else payDel(hppEstKey(ty));
}

/**
 * The year the card LEADS with on the payslip on screen (hppLeadTaxYear): one the member can see and had a payslip in.
 * @param {Period|null|undefined} p @returns {TaxYear|null}
 */
export function hppLeadYear(p) {
  return hppLeadTaxYear(p, getPeriods(), CONFIG.TAX_YEARS,
    { eligible: ty => isTaxYearVisible(ty) && premiumStillToEstimate(ty) !== 'none' });
}

/** The year after `ty` on record, when the member can see it — the card's "one after" block. @param {TaxYear|null} ty @returns {TaxYear|null} */
function _yearAfter(ty) {
  const idx = ty ? CONFIG.TAX_YEARS.findIndex(t => t.label === ty.label) : -1;
  const next = idx >= 0 ? CONFIG.TAX_YEARS[idx + 1] : undefined;
  return next && isTaxYearVisible(next) && premiumStillToEstimate(next) !== 'none' ? next : null;
}

/** The tax year a block of the card acts on, for the payslip on screen: what its controls write to.
 *  @param {HppBlock} block @returns {TaxYear|null} */
export function hppBlockYear(block) {
  const lead = hppLeadYear(viewedPeriod());
  return block === 'lead' ? lead : _yearAfter(lead);
}

// ── One year per block ──
// Each block has its own radios and typed box (HPP_BLOCKS) and acts on ITS year only: a radio in one block can never
// write the other year's choice.

/** The amount-source mode ticked in a block ('hours' | 'ytd' | 'exact'; default 'hours'). @param {HppBlock} block */
function _blockMode(block) {
  const r = /** @type {HTMLInputElement|null} */ (document.querySelector(`input[name="${HPP_BLOCKS[block].radioName}"]:checked`));
  return r ? r.value : 'hours';
}

/** Reflect a mode into a block: tick its radio and show only the matching wrap (the render sets the rest). @param {string} [mode] @param {HppBlock} [block] */
export function applyHppMode(mode = '', block = 'lead') {
  const ids = HPP_BLOCKS[block];
  const m = mode || _blockMode(block);
  const radio = /** @type {HTMLInputElement|null} */ (document.getElementById(m === 'ytd' ? ids.ytd : m === 'exact' ? ids.exact : ids.hours));
  if (radio) radio.checked = true;
  const ytdWrap = document.getElementById(ids.ytdWrap), exactWrap = document.getElementById(ids.exactWrap);
  if (ytdWrap)   ytdWrap.hidden   = m !== 'ytd';
  if (exactWrap) exactWrap.hidden = m !== 'exact';
}

/** The own figure each block's box was last LEFT holding, and its year: KEPT WHILE THE BOX CANNOT BE READ, as the payslip's
 *  back pay is (owner, 24 Dec 2026), or "9oo" typed over 900 deletes it. Never per keystroke, or it would keep the "9". */
const _exactLeft = { lead: { on: '', text: '' }, next: { on: '', text: '' } };

/** Persist a block's mode + typed figure for ITS tax year (one JSON blob, `hppModeKey`). @param {TaxYear|null} ty @param {HppBlock} [block]
 *  @returns {boolean} false when the device did not keep it */
export function saveHppState(ty, block = 'lead') {
  if (!ty) return true;
  const exactEl = /** @type {HTMLInputElement|null} */ (document.getElementById(HPP_BLOCKS[block].exactInput));
  const text = exactEl?.value ?? '', left = _exactLeft[block];
  const exact = moneyTextComplete(text) ? text : left.on === ty.label ? left.text : '';
  return paySetVerified(hppModeKey(ty), JSON.stringify({ mode: _blockMode(block), exact }));
}

/** Fill a block from its tax year's saved choice (unreadable → 'hours'). `readHppState` is total, because this runs
 *  inside every calculate(). The typed box is left alone while it has focus, so typing never moves the caret.
 *  @param {TaxYear|null} ty @param {HppBlock} [block] */
export function restoreHppState(ty, block = 'lead') {
  if (!ty) return;
  const s = readHppState(ty);
  const exactEl = /** @type {HTMLInputElement|null} */ (document.getElementById(HPP_BLOCKS[block].exactInput));
  if (exactEl) {
    showTypedFigure(exactEl, s.exact, ty.label);
    if (document.activeElement !== exactEl) _exactLeft[block] = { on: ty.label, text: s.exact };
  }
  const src = premiumSource(ty, s);
  applyHppMode(src === 'unknown' ? 'hours' : src, block);
}

/**
 * The card's pass, after every calculation. It stores the LEAD year's and the viewed year's figures BEFORE the payslip
 * is priced, because the January add reads what is stored; then it paints both blocks. Back pay is never added into the
 * premium (invariant 5): every payslip is priced at its SETTLED rate, which already includes the award. `hold` locks
 * the confirm box while anything is unread; `ytdRead` false is the viewed year's Year to Date pair unread.
 * @param {{ hold?: boolean, ytdRead?: boolean }} [o]
 * @returns {{ leadTy: TaxYear|null, lead: HppFigure|null }} the lead year and its figure as the card shows them, which
 *   the "Coming up" row reads (paycalc-lumps-coming.js), so the two cannot disagree
 */
export function calcHPP({ hold = false, ytdRead = true } = {}) {
  const viewedP = getPeriods().find(/** @param {Period} x */ x => x.num === currentPeriodNum());
  const viewedTy = taxYearForPeriod(viewedP);
  const leadTy = hppLeadYear(viewedP);
  const nextTy = _yearAfter(leadTy);
  /** @type {Map<string, HppFigure>} */
  const figures = new Map();
  const figure = (/** @type {TaxYear} */ ty) => {
    if (!figures.has(ty.label)) figures.set(ty.label, hppFigureFor(ty, { ytdUnread: ty.label === viewedTy?.label && !ytdRead }));
    return /** @type {HppFigure} */ (figures.get(ty.label));
  };
  // The lead first: the viewed year's rough route reads the premium its January payslip carries.
  for (const ty of new Set([leadTy, viewedTy])) {
    if (!ty) continue;
    const r = figure(ty);
    keepYearFigure(ty, r);
    // Only what is STORED can have changed: the rest of a year's figure never reads its own (hppFigureFor).
    figures.set(ty.label, { ...r, stored: _storedEstimate(lsGetChecked(hppEstKey(ty)).value) });
  }
  const ctx = { viewedTy, viewedP, hold };
  restoreHppState(leadTy, 'lead');
  restoreHppState(nextTy, 'next');
  const lead = leadTy ? figure(leadTy) : null;
  renderHppLead(leadTy, lead, ctx);
  renderHppConfirm(leadTy, lead, { hold });
  renderHppNext(nextTy, nextTy ? figure(nextTy) : null, ctx);
  return { leadTy, lead };
}
