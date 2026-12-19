// @ts-check
/**
 * paycalc-ytd-card.js — the Year to Date card's anchor on the page: its "From which payslip?" select, its
 * note and its header chip.
 *
 * Owns: whether the card holds figures (`ytdHasFigures`), refreshing the source anchor for the tax year on
 * screen (`refreshYtdSrc` — rebuilds the select and records a source for figures that never had one),
 * painting the two jobs' words and the chip — "For your tax" from what computeTax DID, "For the premium" from the
 * year's saved premium source (`updateYtdNote`), and the card's wiring — the two
 * figure boxes and the "From which payslip?" select (`wireYtdCard`).
 * Does NOT own: the RULES — which payslip is stamped, offered, or in use (paycalc-periods.js →
 * `ytdSourceToStamp`, `buildYtdSourceSelect`, `ytdAnchorStatus`) — or the cumulative tax itself
 * (paycalc-calc.js). This module only carries their answers to the DOM.
 *
 * None of it reads the coordinator's state, and one guard — "does either box hold text?" — is what the stamp,
 * the note and the chip all branch on, so it has one home. Tested by paycalc-ytd-card.test.mjs.
 */

import { lsGet, lsGetChecked } from './ls.js';
import { parseSmartFloatOrNull } from './number-utils.js';
import { paySet } from './paycalc-store.js';
import { ytdSrcKey } from './paycalc-migrations.js';
import { taxYearForPeriod } from './paycalc-calc.js';
import {
  buildYtdSourceSelect, ytdSourceToStamp, ytdAnchorStatus, ytdSourceAfterRetype, _setSelectPeriod, viewedPeriod, YTD_SRC_EARLY,
} from './paycalc-periods.js';
/** @typedef {import('./paycalc-calc.js').TaxYear} TaxYear */
/** @typedef {import('./paycalc-periods.js').Period} Period */

/** True when either Year to Date box holds text — the one guard the anchor stamp, the note and the
 *  header chip all branch on. @returns {boolean} */
export function ytdHasFigures() {
  return ((/** @type {HTMLInputElement|null} */ (document.getElementById('ytdPay')))?.value.trim() || '') !== ''
      || ((/** @type {HTMLInputElement|null} */ (document.getElementById('ytdTax')))?.value.trim() || '') !== '';
}

/**
 * Refresh the card's source anchor for the viewed tax year: rebuild the "From which payslip?" select, record
 * a source for figures that never had one (`ytdSourceToStamp`) and select the stored source. Its note and
 * chip follow in the calculate() that every caller runs next.
 *
 * `typed` is the member typing figures in now: over `YTD_SRC_EARLY` that is a first entry again, so the stamp
 * decides afresh. A LOAD never does — filing figures typed before any payslip of the year could be in hand
 * against the first one that can is the defect the marker exists to stop.
 *
 * A CHECKED read (paycalc-unread.js): an unread source is not "no source", which the stamp below would write
 * over the member's recorded one — or over their '0'. Not read, nothing stamped, and the payslip's estimate
 * is withheld until a read works.
 *
 * `figuresRead` false is the FIGURES unread (paycalc-settings.js → `updateYtdForTaxYear`): the list is still
 * rebuilt for THIS tax year (another year's payslips left in it let a pick store one as this year's source),
 * but nothing is stamped: the boxes are blank because they could not be read, not because the member has no
 * figures.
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
 * The card's two jobs and its header chip for the payslip on screen (`ytdAnchorStatus`), from what computeTax
 * DID — written by calculate() on every run, so a tax code, a pair that does not fit it (`misfit`) or
 * a half-typed pair that stops the figures being used is said at once. "For the premium" is the year's SAVED
 * premium source (`premiumSource`), which calculate() reads; without one (no estimate on screen) that part is hidden.
 * The chip's tone is a class: `--live` green, `--plain` the sunken "→ your … payslip", neither the orange.
 * @param {TaxYear} ty @param {Period} p @param {number} src @param {boolean} inUse @param {string} taxCode
 * @param {boolean} [misfit] @param {'hours'|'ytd'|'exact'|'unknown'|null} [premiumSource]
 */
export function updateYtdNote(ty, p, src, inUse, taxCode, misfit = false, premiumSource = null) {
  const note = document.getElementById('ytdUptoNote');
  if (!note) return;
  // What the rough estimate reads is the Taxable Pay box alone, above £0 (`_ytdRoughHpp`'s `taxable > 0`): never "either box".
  const pay = parseSmartFloatOrNull((/** @type {HTMLInputElement|null} */ (document.getElementById('ytdPay')))?.value ?? '');
  const s = ytdAnchorStatus({ p, ty, src, hasFigures: ytdHasFigures(), inUse, taxCode, misfit, premiumSource, hasTaxablePay: (pay ?? 0) > 0 });
  note.classList.toggle('ytd-upto-note--live', s.noteLive);
  note.innerHTML = s.note;   // '' is hidden by `.ytd-upto-note:empty`
  const chip = document.getElementById('ytdStatusChip');
  if (chip) {
    chip.classList.toggle('ytd-status-chip--live', s.chipTone === 'good');
    chip.classList.toggle('ytd-status-chip--plain', s.chipTone === 'plain');
    chip.textContent = s.chip;
  }
  const part = document.getElementById('ytdPremiumPart'), line = document.getElementById('ytdPremiumNote');
  // The link beside the sentence opens the premium card at THIS year's block (paycalc-money-banner.js → wireBannerTicks).
  document.getElementById('ytdPremiumLink')?.setAttribute('data-year', ty.label);
  if (part && line) {
    part.hidden = !s.premiumNote;
    line.classList.toggle('ytd-premium-note--used', s.premiumLive);
    line.innerHTML = s.premiumNote;
  }
}

/**
 * Wire the card's two figure boxes and its "From which payslip?" select. The coordinator injects what only it
 * can do — persist the boxes and re-price.
 *
 * Typing figures stamps the source payslip on a first entry (the latest paid one, where the totals almost
 * always come from), and moves an older source to the payslip the take-home line names when they are typed in
 * AGAIN (`ytdSourceAfterRetype`); the select corrects either. "Again" is figures already in the boxes when
 * the edit began (`over` — the two boxes are ONE edit, so moving between them does not re-read it), and never
 * a source picked in the select this visit (`kept`): typed into empty boxes, or after a pick, the figures
 * come from the payslip the member chose. Figures held under YTD_SRC_EARLY are a first entry again when typed
 * (`refreshYtdSrc`'s `typed`); a load never files them.
 *
 * Picking the blank placeholder UN-ANCHORS the figures: an explicit '0' is recorded, so calculate() prices
 * without them — as the note then says — and the un-anchor PERSISTS. A deleted key would let the load-time
 * stamp re-anchor them on the next change of payslip; '0' is a recorded value it leaves alone
 * (ytdSourceToStamp).
 *
 * NEITHER WRITES while anything the page is priced on is unread (`locked`, paycalc-unread.js rule 4): the
 * card is disabled then, and this is for an event that reaches it past the lock. Nor is a source stamped or
 * moved for figures `saveSettings` did not store: a source recorded for figures nobody kept anchors the next
 * ones.
 *
 * COULD NOT READ IS NOT "NO SOURCE" (paycalc-unread.js rule 1): where storage refuses the source's read, nothing
 * is moved or stamped and the page goes unread (`unread`, the coordinator's), as a load that could not read it
 * does — never priced on as if the figures had no source.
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
