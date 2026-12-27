// @ts-check
/**
 * paycalc-ytd-card.js — the Year to Date card's anchor on the page: its "From which payslip?" select, its
 * note and its header chip.
 *
 * Owns: whether the card holds figures (`ytdHasFigures`), refreshing the source anchor (`refreshYtdSrc`), painting the
 * two jobs' words and the chip (`updateYtdNote`), and the card's wiring (`wireYtdCard`).
 * Does NOT own: the RULES — which payslip is stamped, offered, or in use (paycalc-ytd-source.js) — or the cumulative tax
 * itself (paycalc-calc.js). Tests: paycalc-ytd-card.test.mjs.
 */

import { lsGet, lsGetChecked } from './ls.js';
import { parseSmartFloatOrNull } from './number-utils.js';
import { setStatus } from './status-text.js';
import { paySet } from './paycalc-store.js';
import { ytdSrcKey } from './paycalc-migrations.js';
import { taxYearForPeriod } from './paycalc-calc.js';
import { setHtml } from './paycalc-inputs.js';
import { _setSelectPeriod, viewedPeriod } from './paycalc-periods.js';
import { buildYtdSourceSelect, ytdSourceToStamp, ytdAnchorStatus, ytdSourceAfterRetype, YTD_SRC_EARLY } from './paycalc-ytd-source.js';
/** @typedef {import('./paycalc-calc.js').TaxYear} TaxYear */
/** @typedef {import('./paycalc-periods.js').Period} Period */

/** Does either Year to Date box hold text? The one guard the stamp, the note and the chip branch on.
 *  @returns {boolean} */
export function ytdHasFigures() {
  return ((/** @type {HTMLInputElement|null} */ (document.getElementById('ytdPay')))?.value.trim() || '') !== ''
      || ((/** @type {HTMLInputElement|null} */ (document.getElementById('ytdTax')))?.value.trim() || '') !== '';
}

/**
 * Refresh the card's source anchor for the viewed tax year: rebuild the "From which payslip?" select, record a source
 * for figures that never had one (`ytdSourceToStamp`) and select the stored source. The note and chip follow in the
 * calculate() every caller runs next.
 *
 * `typed`: the member is typing figures in now, so over `YTD_SRC_EARLY` it is a first entry again. A LOAD never files
 * those figures: that is what the marker exists to stop.
 *
 * A CHECKED read: an unread source is not "no source", which the stamp would write over the recorded one, or over a
 * '0'.
 *
 * `figuresRead` false: the FIGURES are unread. The list is still rebuilt for THIS tax year (another year's would let a
 * pick store one of its payslips), but nothing is stamped: the boxes are blank because they could not be read.
 * @param {TaxYear} ty @param {{ typed?: boolean, figuresRead?: boolean }} [o]
 * @returns {boolean} false when the source could not be read
 */
export function refreshYtdSrc(ty, { typed = false, figuresRead = true } = {}) {
  const sel = /** @type {HTMLSelectElement|null} */ (document.getElementById('ytdSrcSelect'));
  if (!sel) return true;
  buildYtdSourceSelect(ty);
  const read = lsGetChecked(ytdSrcKey(ty));
  if (!read.ok) return false;
  const stored = read.value;
  const raw = typed && stored === YTD_SRC_EARLY ? null : stored;
  const stamp = figuresRead ? ytdSourceToStamp(raw, ytdHasFigures(), ty) : null;
  if (stamp != null) paySet(ytdSrcKey(ty), String(stamp));
  const src = parseInt(String(stamp ?? raw ?? ''), 10) || 0;
  if (src) _setSelectPeriod(sel, src);
  return true;
}

/**
 * The card's two jobs and its header chip for the payslip on screen (`ytdAnchorStatus`), from what computeTax DID —
 * written by calculate() on every run. "For the premium" is the year's SAVED source; without one that part is hidden.
 * The chip's tone is a class: `--live` green, `--plain` sunken, neither the orange.
 * @param {TaxYear} ty @param {Period} p @param {number} src @param {boolean} inUse @param {string} taxCode
 * @param {boolean} [misfit] @param {'hours'|'ytd'|'exact'|'unknown'|null} [premiumSource]
 */
export function updateYtdNote(ty, p, src, inUse, taxCode, misfit = false, premiumSource = null) {
  const note = document.getElementById('ytdUptoNote');
  if (!note) return;
  // The rough estimate reads the Taxable Pay box alone, above £0: never "either box".
  const pay = parseSmartFloatOrNull((/** @type {HTMLInputElement|null} */ (document.getElementById('ytdPay')))?.value ?? '');
  const s = ytdAnchorStatus({ p, ty, src, hasFigures: ytdHasFigures(), inUse, taxCode, misfit, premiumSource, hasTaxablePay: (pay ?? 0) > 0 });
  note.classList.toggle('ytd-upto-note--live', s.noteLive);
  setHtml(note, s.note);   // '' is hidden by `.ytd-upto-note:empty`
  const chip = document.getElementById('ytdStatusChip');
  if (chip) {
    chip.classList.toggle('ytd-status-chip--live', s.chipTone === 'good');
    chip.classList.toggle('ytd-status-chip--plain', s.chipTone === 'plain');
    setStatus(chip, s.chip);   // its leading mark is shown, not read out
  }
  const part = document.getElementById('ytdPremiumPart'), line = document.getElementById('ytdPremiumNote');
  // The link beside the sentence opens the premium card at THIS year's block (paycalc-money-banner.js).
  document.getElementById('ytdPremiumLink')?.setAttribute('data-year', ty.label);
  if (part && line) {
    part.hidden = !s.premiumNote;
    line.classList.toggle('ytd-premium-note--used', s.premiumLive);
    setHtml(line, s.premiumNote);
  }
}

/**
 * Wire the card's two figure boxes and its "From which payslip?" select.
 *
 * Typing figures stamps the source payslip on a first entry, and moves an older source when they are typed in AGAIN
 * (`ytdSourceAfterRetype`); the select corrects either. "Again" is figures already in the boxes when the edit began
 * (`over` — the two boxes are ONE edit), and never after a source was picked in the select this visit (`kept`): the
 * figures then come from the payslip the member chose.
 *
 * Picking the blank placeholder UN-ANCHORS the figures: an explicit '0' is recorded, so calculate() prices without them
 * and it PERSISTS. A deleted key would let the load-time stamp re-anchor them.
 *
 * NEITHER WRITES while anything the page is priced on is unread (`locked`), nor is a source stamped or moved for
 * figures `saveSettings` did not store: it would anchor the next ones. Where storage refuses the source's read, nothing
 * is moved and the page goes unread (`unread`), never priced on as if the figures had no source.
 * @param {{ saveSettings: () => boolean, calculate: () => void, locked?: () => boolean, unread?: () => void }} deps
 */
export function wireYtdCard({ saveSettings, calculate, locked = () => false, unread = () => {} }) {
  let over = false;
  /** The tax years whose source was picked in the select this visit. @type {Set<string>} */
  const kept = new Set();
  const onFigures = () => {
    if (locked() || !saveSettings()) { calculate(); return; }
    const p  = viewedPeriod();
    const ty = taxYearForPeriod(p);
    const raw = lsGet(ytdSrcKey(ty));   // unread reads null: nothing to move, and refreshYtdSrc reads again, CHECKED
    const moved = over && !kept.has(ty.label) ? ytdSourceAfterRetype(raw, { p, ty }) : null;
    if (moved != null) paySet(ytdSrcKey(ty), String(moved));
    if ((moved != null || !raw || raw === YTD_SRC_EARLY) && !refreshYtdSrc(ty, { typed: true })) { unread(); return; }
    calculate();
  };
  for (const id of ['ytdPay', 'ytdTax']) {
    const box = document.getElementById(id);
    if (!box) continue;
    box.addEventListener('focus', e => { if (!['ytdPay', 'ytdTax'].includes(/** @type {any} */ (e).relatedTarget?.id)) over = ytdHasFigures(); });
    box.addEventListener('input', onFigures);
  }
  const sel = /** @type {HTMLSelectElement|null} */ (document.getElementById('ytdSrcSelect'));
  sel?.addEventListener('change', () => {
    if (locked()) { calculate(); return; }
    const ty = taxYearForPeriod(viewedPeriod());
    kept.add(ty.label);
    paySet(ytdSrcKey(ty), sel.value || '0');
    calculate();   // which rewrites the note and chip
  });
}
