// @ts-check
/**
 * paycalc-backpay.js — Back-pay lump sum calculator for paycalc.html.
 *
 * Owns: the card's boxes and what is saved of them (prefillBackPay, calcBackPay, restoreBpState), and its state as the
 * take-home reads it (bpState and the wrappers at the foot, which re-price through onBackPayChange if it changed).
 * Does NOT own: how the card is drawn (paycalc-backpay-draw.js), which figure goes in which box
 * (paycalc-backpay-state.js) or the award arithmetic (paycalc-backpay-accrual.js, imported from there by everyone).
 */

import { parseSmartFloat, moneyTextComplete } from './number-utils.js';
import {
  getTaxYearForOffset, taxYearForPeriod, awardRatesFor, awardFromForYear, offsetOf, firstPNumOf, lastPNumOf,
} from './paycalc-calc.js';
import {
  getPeriods, currentPeriodNum, periodByNum, todaysPeriodNum, _setSelectPeriod, buildBackPayPeriodSelect,
  payslipMayBeInHand,
} from './paycalc-periods.js';
import { paidInPeriodNum, _awardBackdateDate, accrueAwardWindow, awardWindow } from './paycalc-backpay-accrual.js';
import { awardGrade, awardGradeSpan, getEffectiveContr, getProRateFactor, isPeriodPriced, settledRate } from './paycalc-settings.js';
import { asSignedInMember } from './paycalc-grade-setting.js';
import { lsGet, lsGetChecked } from './ls.js';
import { paySetVerified, payDel } from './paycalc-store.js';
import { bpKey, readSavedPeriod } from './paycalc-migrations.js';
import { _decodeHours } from './paycalc-hpp-reads.js';
import { fmt, fmtRate } from './paycalc-format.js';
import { numVal, pctVal, markMoneyKept } from './paycalc-inputs.js';
import { readBpFields, bpFieldWrites, resolveAuthoritativeRates, allRatesOnRecord, resolvePaidInPeriod, blobFitsGrade, newerSaveAction } from './paycalc-backpay-state.js';

import { _box, _display, noLump, typedLump, workedOutLump } from './paycalc-backpay-draw.js';
/** @typedef {import('./paycalc-periods.js').Period} Period */
/** @typedef {import('./paycalc-backpay-draw.js').BpCardState} BpCardState */
/** @typedef {import('./paycalc-backpay-draw.js').BpResult} BpResult */
/** @typedef {import('./paycalc-backpay-draw.js').BpPass} BpPass */
/** @typedef {import('./paycalc-backpay-draw.js').BpRates} BpRates */
/** @typedef {import('./paycalc-backpay-draw.js').BpEstimate} BpEstimate */

/**
 * The rise OFFERED for a tax year whose award is accepted but not yet on a payslip (`ty.rateUnconfirmed`), as a
 * percentage, KEYED BY THAT YEAR'S LABEL so it cannot re-arm for the next flagged year. It pre-fills "Pay rise %"; a
 * flagged year with no entry leaves the box blank and estimates nothing (invariant 1).
 *
 * EMPTY while no award is pending. When the NEXT one is announced, flag its tax year and add `'<year>':
 * <announced %>` here (docs/PAYCALC_REFERENCE.md → "When the NEXT award is announced").
 * @type {Readonly<Record<string, number>>}
 */
const PENDING_AWARD_PCT = Object.freeze({});

// ── WHAT THIS PAGE VIEW KNOWS OF THE CARD ── Two records, so that nothing noted of one award year's card can be read
// for another's: every fault this card has had of that kind was a loose flag outliving its year.

/**
 * What stays true of ONE award year's card for the page view, whichever year is on screen.
 *  - `touched`: the member has changed it (PERSISTENCE, below, says why that decides a save); `dirty`: …since this tab
 *    last saved it.
 *  - `seen`: the saved text as this tab last read or wrote it; undefined until read here (newerSaveAction).
 *  - `corrupt`: its saved card was UNREADABLE and reset. Its notice says so on EVERY render until the member changes the
 *    card; not one-shot, as the coordinator renders twice in one tick.
 *  - `unread`: storage REFUSED to read it (paycalc-unread.js rule 1). Nothing of the card is saved for it until a read
 *    works: the card then holds DEFAULT figures, which would be written over the member's own.
 *  - `paidInChosen`: its "paid in" payslip is the MEMBER'S. While an award is undecided the card only SUGGESTS today's,
 *    and a suggestion saved would name a payslip nobody confirmed for months after.
 * @typedef {{ touched: boolean, dirty: boolean, seen: string|null|undefined, corrupt: boolean, unread: boolean, paidInChosen: boolean }} BpYear
 */
/** @type {Map<string, BpYear>} */
const _years = new Map();
/** The record of the award year named `label`. @param {string} label @returns {BpYear} */
function _year(label) {
  let y = _years.get(label);
  if (!y) _years.set(label, y = { touched: false, dirty: false, seen: undefined, corrupt: false, unread: false, paidInChosen: false });
  return y;
}

/**
 * What the card's BOXES hold just now; replaced whole when they are filled for another award year (`_showYear`).
 *  - `label`: the award year they were filled for.
 *  - `grade`: the grade the rate boxes were filled under. A box with no figure on record keeps its contents, so a grade
 *    change must blank it, or one grade's figure is priced against another's (blobFitsGrade).
 *  - `manualKept`: the payslip's figure the box was last left with, or filled with from the saved card (`_manualText`).
 *  - `manualHeld`: that way was chosen, and is stepped back from only while the paid-in payslip isn't in hand (`_offerManual`).
 *  - `autoNewRate`, `autoNewLondon`: what "Pay rise %" last put in the New boxes, so it may refresh its own figure and
 *    never one the member has corrected.
 * @typedef {{ label: string|null, grade: string|null, manualKept: string, manualHeld: boolean, autoNewRate: string, autoNewLondon: string }} BpBoxes
 */
/** @param {string|null} label @returns {BpBoxes} */
const _emptyBoxes = label => ({ label, grade: null, manualKept: '', manualHeld: false, autoNewRate: '', autoNewLondon: '' });
let _boxes = _emptyBoxes(null);
/** The boxes are about to be filled for award year `label`: nothing noted of another year's is kept. @param {string} label */
function _showYear(label) { if (_boxes.label !== label) _boxes = _emptyBoxes(label); }

/** Can this payslip carry the pay rise's lump? The one it was paid on; any, until that is decided. @param {Period} p */
export function awardMayLandOn(p) {
  const from = awardFromForYear(viewedAwardTaxYear().label);
  return !from || paidInPeriodNum(getPeriods(), from) === p.num;
}

/**
 * The award tax year of the payslip ON SCREEN: the year whose card, saved blob (`bpKey(ty)`) and tick are in play.
 * The ONE answer; the award is always backdated to 1 April of it.
 * @returns {import('./paycalc-calc.js').TaxYear}
 */
export function viewedAwardTaxYear() {
  return getTaxYearForOffset(offsetOf(currentPeriodNum()));
}

/** The amount-source mode currently selected in the card ('compute' | 'manual'). */
function _bpMode() {
  const m = /** @type {HTMLInputElement|null} */ (document.querySelector('input[name="bpMode"]:checked'));
  return m ? m.value : 'compute';
}

/** Default mode for an award year: the CURRENT award computes an estimate; a PRIOR, already-paid one defaults to
 *  entering the figure from the payslip (owner decision). */
function _defaultBpMode(/** @type {{label:string}} */ ty) {
  const currentAward = getTaxYearForOffset(offsetOf(todaysPeriodNum()));
  return ty.label === currentAward.label ? 'compute' : 'manual';
}

/** Reflect a mode into the DOM: tick the radio and show the matching field group. */
export function applyBpMode(mode = '') {
  const m = mode || _bpMode();
  const manual = m === 'manual';
  const radio = /** @type {HTMLInputElement|null} */ (document.getElementById(manual ? 'bpModeManual' : 'bpModeCompute'));
  if (radio) radio.checked = true;
  const cf = document.getElementById('bpComputeFields');
  const mw = document.getElementById('bpManualWrap');
  if (cf) cf.style.display = manual ? 'none' : '';
  if (mw) mw.hidden = !manual;
  return m;
}

/** Pre-fill the card's inputs for the VIEWED payslip's award year, then recompute. @returns {BpResult} */
export function prefillBackPay() {
  _trackMemberEdits();
  const curP = periodByNum(currentPeriodNum());
  const ty   = taxYearForPeriod(curP);
  const oldRateEl   = /** @type {HTMLInputElement} */ (document.getElementById('oldRate'));
  const newRateEl   = /** @type {HTMLInputElement} */ (document.getElementById('newRateInput'));
  const oldLondonEl = /** @type {HTMLInputElement} */ (document.getElementById('oldLondon'));
  const newLondonEl = /** @type {HTMLInputElement} */ (document.getElementById('newLondon'));
  const pctEl0      = /** @type {HTMLInputElement | null} */ (document.getElementById('bpRisePct'));

  // The award YEAR changed: clear the boxes, as the fills below are blank-guarded and a stale figure would persist.
  // Within a year this is skipped, preserving manual corrections.
  if (_boxes.label !== ty.label) {
    for (const el of [oldRateEl, newRateEl, oldLondonEl, newLondonEl, pctEl0]) if (el) el.value = '';
    const manualEl = document.getElementById('bpManualAmt');
    if (manualEl) /** @type {HTMLInputElement} */ (manualEl).value = '';
    // The OPT-IN tick too: it is one shared checkbox, so a year with NO saved blob would inherit a lump never
    // opted into.
    const _tick = /** @type {HTMLInputElement|null} */ (document.getElementById('bpIncludeTick'));
    if (_tick) _tick.checked = false;
    applyBpMode(_defaultBpMode(ty));
    _showYear(ty.label);
  }
  // Rebuild the paid-in options for THIS award's tax year, keeping a still-valid selection. One from another award
  // year falls through to the default below, or a historic lump would land in a live period's take-home.
  const paidSel = /** @type {HTMLSelectElement} */ (document.getElementById('backPayPeriod'));
  if (paidSel) {
    const keep = paidSel.value;
    buildBackPayPeriodSelect(firstPNumOf(ty), lastPNumOf(ty));
    if (keep) _setSelectPeriod(paidSel, +keep); // no-op if the kept period isn't in this list
  }

  // The "Pay rise %" visibility and the rate locks are applied in calcBackPay, after BOTH prefill and restoreBpState,
  // or a restored year would keep the previous year's locks.
  const _grade = awardGrade(ty);
  if (!_grade) return calcBackPay();   // no grade with rates in the award's months: it refuses, nothing to fill

  // A SETTLED award needs no prefill: calcBackPay's lock pass writes every figure on record, and one NOT on record
  // (CES 2025/26's old rate) stays blank for the member.
  if (ty.rateUnconfirmed) {
    // OLD is the prior year's rate from AWARD_RATES (payslip-confirmed), never the mutable GRADES default, else the
    // settled rate; NEW is not yet known, so it is left for "Pay rise %" or manual entry.
    const award = awardRatesFor(_grade, ty.label);
    // UNROUNDED, as the lock pass writes it: £21.49 for £21.486 is 56p a payslip off the rise.
    if (!oldRateEl.value) oldRateEl.value = fmtRate(award?.pre ?? settledRate(_grade, ty)).slice(1);
    if (!oldLondonEl.value) oldLondonEl.value = ty.londonAllow.toFixed(2);
    // Default "Pay rise %" to THIS year's offered award, when on record.
    const pctEl = /** @type {HTMLInputElement | null} */ (document.getElementById('bpRisePct'));
    const offered = PENDING_AWARD_PCT[ty.label];
    if (pctEl && !pctEl.value && offered != null) pctEl.value = String(offered);
  }
  if (paidSel) _landIfBlank(paidSel, ty);
  _boxes.grade = _grade;
  return calcBackPay();
}

// ── PERSISTENCE ──
// The card autosaves per member and year, but ONLY ONCE THE MEMBER HAS CHANGED IT: until then it holds only what the
// app derives on every visit, and saving that would make merely OPENING the page write state that then counts as the
// member's own data. A year that already has a saved blob keeps being saved (healing, and a deliberate clear).

let _bpTouchWired = false;

/** The paid-in payslip to save: a decided award's own, one the member chose, or the one a typed figure came from; '' for a
 *  suggestion. @param {string} label @param {string} num */
const _paidInToSave = (label, num) => awardFromForYear(label) || _year(label).paidInChosen
  || (_bpMode() === 'manual' && _manualText().trim() !== '') ? num : '';

/** TWO TABS ON ONE CARD: adopt another tab's newer save of the viewed year's card, or stop saving one it removed. The
 *  rule is `newerSaveAction`'s (paycalc-backpay-state.js). Runs before the card is read or saved. */
function _adoptNewerSave() {
  const awardTy = viewedAwardTaxYear(), y = _year(awardTy.label);
  const action = newerSaveAction({ hasSeen: y.seen !== undefined, seen: y.seen ?? null,
    dirty: y.dirty, unread: y.unread, read: () => lsGetChecked(bpKey(awardTy)) });
  if (action === 'adopt') restoreBpState();   // it records what it saw
  else if (action === 'removed') { y.seen = null; y.touched = false; }
}

// THE PAYSLIP'S FIGURE IS KEPT WHILE ITS BOX CANNOT BE READ (owner, 24 Dec 2026), as the confirmed premium is: "4o2.75"
// left in the box neither takes the lump out of the take-home nor saves over it. Only a blank clears it. What is kept
// moves when the box is LEFT, never per keystroke, or typing "402.75abc" would keep 402.75.
/** The payslip's figure as the card prices and saves it: the box's text, or the kept one while that is no figure. */
function _manualText() {
  const text = _box('bpManualAmt')?.value ?? '';
  return moneyTextComplete(text) ? text : _boxes.manualKept;
}

/** Note the member changing the card, the banner's tick included. Capture phase, so it runs before the coordinator's
 *  listener recomputes and saves. Only BUBBLING events count: the app's own `_setSelectPeriod` announces with a
 *  non-bubbling `input`, which would otherwise be mistaken for the member. */
function _trackMemberEdits() {
  if (_bpTouchWired) return;
  const card = document.getElementById('backPayCard');
  if (!card || typeof card.addEventListener !== 'function') return;
  _bpTouchWired = true;
  const mark = (/** @type {Event} */ e) => {
    if (!e.bubbles) return;
    const y = _year(viewedAwardTaxYear().label);
    y.touched = y.dirty = true;
    y.corrupt = false;   // they are re-checking
    if (e.type !== 'change') return;
    _boxes.manualKept = _manualText();
    const on = /** @type {HTMLInputElement|null} */ (e.target);
    if (on?.id === 'backPayPeriod' || (on?.id === 'bpIncludeTick' && on.checked)) y.paidInChosen = true;   // ticked there, it is that payslip's
    if (on?.name === 'bpMode') _boxes.manualHeld = false;
  };
  card.addEventListener('input', mark, true);
  card.addEventListener('change', mark, true);
}

/** Persist the card's raw inputs for the VIEWED award year. */
function _saveBpState() {
  try {
    const awardTy = viewedAwardTaxYear(), y = _year(awardTy.label);
    // What the boxes hold is not the member's, so nothing is written over the card that could not be read.
    if (y.unread) return;
    // Nothing of the member's yet, and nothing saved before.
    if (!y.touched && lsGet(bpKey(awardTy)) == null) return;
    const v = /** @param {string} id */ (id) => /** @type {HTMLInputElement|null} */ (document.getElementById(id))?.value ?? '';
    const text = JSON.stringify({
      year: awardTy.label, grade: awardGrade(awardTy), mode: _bpMode(),
      ...readBpFields(id => (id === 'bpManualAmt' ? _manualText() : v(id))),
      paidIn: _paidInToSave(awardTy.label, v('backPayPeriod')),
      inc:  /** @type {HTMLInputElement|null} */ (document.getElementById('bpIncludeTick'))?.checked ? '1' : '',
    });
    // Only a write READ BACK moves what this tab last saw; otherwise the older card still there would be adopted as
    // "another tab's newer save", undoing what the member had just done.
    const kept = paySetVerified(bpKey(awardTy), text), typed = _box('bpManualAmt');
    if (kept) { y.seen = text; y.dirty = false; }
    // The payslip's own figure says under its box that the device did not keep it, as the premium's does.
    if (typed && (kept || _bpMode() === 'manual')) markMoneyKept(typed, kept);
  } catch { /* storage unavailable — card still works, just not persisted */ }
}

/**
 * Restore the VIEWED award year's saved figures into the DOM (the card may stay closed).
 *
 * True when that year's blob was APPLIED, **even an all-blank one**: the member cleared the card, and that must stick.
 * False (nothing saved) is the caller's cue to compute the DEFAULT estimate.
 *
 * COULD NOT READ IS NOT NOTHING SAVED: 'unread' applies and prefills nothing, and nothing is saved for that year until
 * a read of it works, or the default figures would be saved over the member's.
 * @returns {boolean|'unread'} true if this award year's saved state was applied; 'unread' if it could not be read.
 */
export function restoreBpState() {
  _trackMemberEdits();
  const awardTy = viewedAwardTaxYear(), y = _year(awardTy.label);
  const read = lsGetChecked(bpKey(awardTy));
  y.unread = !read.ok;
  if (!read.ok) return 'unread';
  y.seen = read.value;
  y.paidInChosen = false;   // the saved card says, below
  /** @type {any} */ let s;
  try {
    s = JSON.parse(read.value || 'null');
    // Only an OBJECT is a state this app wrote. Anything else (a backup made elsewhere) is damage, never a deliberate
    // all-blank clear.
    if (s !== null && (typeof s !== 'object' || Array.isArray(s))) throw new TypeError('not a saved card state');
  } catch {
    // Corrupt: heal the bad key and flag the YEAR, so every render of its card says the entries were reset.
    y.corrupt = true;
    if (payDel(bpKey(awardTy))) y.seen = null;
    s = null;
  }
  if (!s) return false;
  _showYear(awardTy.label);
  // ONE pass that blanks and applies together: a field the blob doesn't carry must end up EMPTY, not keep the
  // previously viewed year's value.
  for (const { id, value } of bpFieldWrites(s)) {
    const _el = /** @type {HTMLInputElement|null} */ (document.getElementById(id));
    if (_el) _el.value = value;
    if (id === 'bpManualAmt') _boxes.manualKept = value;
  }
  // Saved under another grade: its figure in a box this grade has NO record for is that other grade's, so it is
  // blanked. calcBackPay writes the record into the rest.
  const _grade = awardGrade(awardTy);
  const _auth = resolveAuthoritativeRates(awardTy, _grade ? awardRatesFor(_grade, awardTy.label) : null);
  if (_grade && !blobFitsGrade(s, _grade, _auth)) {
    for (const [id, v] of Object.entries(_auth)) {
      const _el = /** @type {HTMLInputElement|null} */ (document.getElementById(id));
      if (v == null && _el) _el.value = '';
    }
  }
  _boxes.grade = _grade;
  const paidSel = document.getElementById('backPayPeriod');
  // Rebuild the paid-in list BEFORE applying the saved selection, which would otherwise find no match.
  if (paidSel) buildBackPayPeriodSelect(firstPNumOf(awardTy), lastPNumOf(awardTy));
  if (paidSel && s.paidIn) _setSelectPeriod(paidSel, +s.paidIn);
  if (s.paidIn) y.paidInChosen = true;
  // A decided award hides the selector, so a missing or invalid saved paid-in falls back to the award payslip; at 0
  // the lump would drop to £0 with no way to fix it.
  if (paidSel) _landIfBlank(/** @type {HTMLSelectElement} */ (paidSel), awardTy);
  const incTick = /** @type {HTMLInputElement|null} */ (document.getElementById('bpIncludeTick'));
  if (incTick) incTick.checked = s.inc === '1';
  applyBpMode(s.mode || _defaultBpMode(awardTy));
  return true;
}

/**
 * New value after a percentage pay rise. 0 when either input is non-positive: "nothing to fill".
 * @param {number} oldVal
 * @param {number} pct
 * @returns {number}
 */
export function raiseByPercent(oldVal, pct) {
  if (!(oldVal > 0) || !(pct > 0)) return 0;
  return oldVal * (1 + pct / 100);
}

/**
 * Compute-mode rate boxes, on every calcBackPay. Each locks ONLY when its figure is ON RECORD
 * (resolveAuthoritativeRates): never by the box's CONTENTS, which would freeze a fragment mid-typing, and a locked box
 * is WRITTEN with the recorded figure, or a stale value behind a padlock reads as confirmed. A box with no recorded
 * figure stays editable. Runs BEFORE the card reads its boxes.
 * @param {import('./paycalc-calc.js').TaxYear} awardTy @param {string} grade
 * @returns {boolean} every figure is on record (the two Old→New rows collapse into one 🔒 line)
 */
function _applyRateLocks(awardTy, grade) {
  const _auth = resolveAuthoritativeRates(awardTy, awardRatesFor(grade, awardTy?.label ?? ''));
  // The GRADE changed: a box the new grade has no record for still holds the old grade's figure. Blank it; the member
  // is its only source now.
  const _gradeChanged = _boxes.grade !== null && _boxes.grade !== grade;
  _boxes.grade = grade;
  for (const [_id, _v] of Object.entries(_auth)) {
    const _el = /** @type {HTMLInputElement|null} */ (document.getElementById(_id));
    if (!_el) continue;
    if (_gradeChanged && _v == null) _el.value = '';
    const _lk = _v != null;
    if (_lk) _el.value = fmtRate(_v).slice(1);   // unrounded: the lump is worked out from this box, and £21.486 is a rate
    _el.readOnly = _lk;
    _el.classList.toggle('bp-rate-locked', _lk);
  }
  const _pctField = document.getElementById('bpRisePctField');
  if (_pctField) _pctField.style.display = awardTy?.rateUnconfirmed ? '' : 'none';

  // Every box locked: the two Old→New rows collapse into ONE read-only line (owner decision), so the rates are stated
  // ONCE. Any figure NOT on record keeps the editable rows.
  const _allLocked = allRatesOnRecord(_auth);
  for (const _fid of ['bpRateField', 'bpLondonField']) {
    const _f = document.getElementById(_fid);
    if (_f) _f.style.display = _allLocked ? 'none' : '';
  }
  const _ratesLine = document.getElementById('bpRatesLine');
  if (_ratesLine) {
    _ratesLine.style.display = _allLocked ? '' : 'none';
    if (_allLocked) _ratesLine.innerHTML =
      `🔒 On record — hourly rate <strong>${fmtRate(/** @type {number} */ (_auth.oldRate))} → ${fmtRate(/** @type {number} */ (_auth.newRateInput))}</strong> · ` +
      `London Allowance <strong>${fmt(/** @type {number} */ (_auth.oldLondon))} → ${fmt(/** @type {number} */ (_auth.newLondon))}</strong> a payslip`;
  }
  return _allLocked;
}

/**
 * A DECIDED award's paid-in payslip is fixed and its selector HIDDEN (owner: "that should be automatic"), so DERIVE it:
 * a value saved before an award-date move would stay pinned with no control to fix it. _saveBpState heals the blob.
 * @param {HTMLSelectElement} sel @param {Date} from
 */
function _landOnItsPayslip(sel, from) {
  const target = paidInPeriodNum(getPeriods(), from);
  if (target && +sel.value !== target) _setSelectPeriod(sel, target);
}
/** A paid-in list naming no payslip: the dated award's own, else today's, matching the accrual cap. One rule for both ways
 *  the card loads, or they put the lump on different payslips. @param {HTMLSelectElement} sel @param {import('./paycalc-calc.js').TaxYear} ty */
function _landIfBlank(sel, ty) {
  if (sel.value) return;
  const from = awardFromForYear(ty.label);
  const target = resolvePaidInPeriod({ derivedPNum: from ? paidInPeriodNum(getPeriods(), from) : null, fallbackPNum: todaysPeriodNum() });
  if (target) _setSelectPeriod(sel, target);
}
/**
 * "Where should this figure come from?" and the chosen way's boxes — or none of them, for a year the card refuses: a
 * figure typed there would reach nothing. @param {boolean} on
 */
function _offerSources(on) {
  const row = document.getElementById('bpModeRow'), typed = document.getElementById('bpManualWrap');
  if (row) row.hidden = !on;
  if (on) { applyBpMode(); return; }
  _display('bpComputeFields', 'none');
  if (typed) typed.hidden = true;
}
/** The four rate boxes, and which pairs can price anything. @returns {BpRates} */
function _typedRates() {
  const [oldRate, newRate, oldLondon, newLondon] = ['oldRate', 'newRateInput', 'oldLondon', 'newLondon'].map(id => parseSmartFloat(/** @type {HTMLInputElement} */ (_box(id)).value));
  return { oldRate, newRate, oldLondon, newLondon,
    hasRate:   oldRate   > 0 && newRate   > 0 && newRate   > oldRate,
    hasLondon: oldLondon > 0 && newLondon > 0 && newLondon > oldLondon };
}

/**
 * "Enter the amount from your payslip" is disabled until the paid-in payslip may be in the member's HAND, from its
 * CUT-OFF. A manual selection for a payslip not yet in hand falls back to compute, and returns when one that is in hand is
 * picked: the wrong payslip picked and put right must not leave the member's own figure out of the take-home.
 * @param {Period|null} paidIn
 */
function _offerManual(paidIn) {
  const radio = _box('bpModeManual');
  if (!radio) return;
  const inHand = !!paidIn && payslipMayBeInHand(paidIn);
  radio.disabled = !inHand;
  const row = radio.closest('.bp-mode-opt');
  row?.classList.toggle('bp-mode-opt--disabled', !inHand);
  // The reason is SAID in the row, not a tooltip (hover-only is wrong on a phone).
  const why = row && document.getElementById('bpModeManualWhy');
  if (why) why.hidden = inHand;
  if (!inHand && _bpMode() === 'manual') { applyBpMode('compute'); _boxes.manualHeld = true; }
  else if (inHand && _boxes.manualHeld) { applyBpMode('manual'); _boxes.manualHeld = false; }
}

/**
 * THE ESTIMATE — the one accrual (invariant 14), whichever mode the card is in: compute mode shows it, manual mode
 * keeps it beside the typed figure. Only with a usable hourly-rate pair: the London arrears alone are a sliver and are
 * never an estimate (invariant 1). The window stops BEFORE the paid-in payslip, which already pays the new rate (owner
 * decision), and no later than TODAY'S, so weeks not yet worked add nothing. A cap of 0 means none (`|| Infinity`).
 * @param {BpPass} pass @param {BpRates} rates @returns {BpEstimate|null}
 */
function _estimate({ ty, from, pNum }, { oldRate, newRate, oldLondon, newLondon, hasRate, hasLondon }) {
  if (!hasRate) return null;
  const cap = Math.min(pNum ? pNum - 1 : Infinity, todaysPeriodNum());
  return accrueAwardWindow({
    window: awardWindow(getPeriods(), ty, { capNum: cap || Infinity, awardFrom: from }),
    rateDiff: newRate - oldRate, londonDiff: hasLondon ? newLondon - oldLondon : 0,
    backdate: _awardBackdateDate(ty), read: p => readSavedPeriod(p.num),
    priced: isPeriodPriced, effContr: getEffectiveContr, proRateFactor: getProRateFactor, hours: _decodeHours,
  });
}

/**
 * Work out the lump from the card's inputs, draw the card, and return its state. Never adopts that state or calls
 * calculate(): the wrappers at the foot do.
 * @returns {BpResult}
 */
export function calcBackPay() { return asSignedInMember(_calcBackPay); }

/** @returns {BpResult} */
function _calcBackPay() {
  // Before the boxes are read, so this pass prices and saves the adopted card.
  _adoptNewerSave();

  const ty    = viewedAwardTaxYear();
  const from  = awardFromForYear(ty.label);
  const { grade, mixed } = awardGradeSpan(ty);
  const sel   = /** @type {HTMLSelectElement|null} */ (document.getElementById('backPayPeriod'));
  if (sel && from) _landOnItsPayslip(sel, from);
  const pNum  = sel ? +sel.value : 0;
  /** @type {BpPass} */
  const pass  = { ty, from, pNum, paidIn: (pNum && periodByNum(pNum)) || null, included: !!grade && !!_box('bpIncludeTick')?.checked, reset: _year(ty.label).corrupt };

  // The award's months worked under a role with no rates: no lump, and no rate either, as awardRatesFor would hand back
  // CEA's, a guess (invariant 13). Every surface that states a rate or an estimate is hidden, not only the total.
  _offerSources(!!grade);
  if (!grade) {
    for (const id of ['bpRatesLine', 'bpEstimateNote', 'bpRateField', 'bpLondonField', 'bpRisePctField', 'bpOrderWarn']) _display(id, 'none');
    const none = noLump(pass, 'no-figures', `ℹ️ No back pay estimate: in the months the ${ty.label} award covers, the roster lists you in a grade this calculator has no rates for.`);
    _display('backPayPeriodWrap', 'none');   // no payslip of theirs carries a lump the card can price
    return none;
  }
  const allLocked = _applyRateLocks(ty, grade);
  const rates = _typedRates();
  _offerManual(pass.paidIn);
  _saveBpState();

  const manual = _bpMode() === 'manual';
  // While the award's rates are unconfirmed, before any figures are entered too.
  _display('bpEstimateNote', ty.rateUnconfirmed && !manual ? 'block' : 'none');
  // An inverted LONDON pair with a good rate pair: the lump is priced without its London part, and nothing else says
  // so. An inverted RATE pair is said by the story and the notice, so this stays hidden then: each fact once.
  const bothRates = rates.oldRate > 0 && rates.newRate > 0;
  const rateSwapped = bothRates && rates.newRate <= rates.oldRate;
  const londonSwapped = rates.oldLondon > 0 && rates.newLondon > 0 && rates.newLondon < rates.oldLondon;   // an equal pair leaves nothing out
  _display('bpOrderWarn', londonSwapped && !rateSwapped && !manual ? 'block' : 'none');

  const est = _estimate(pass, rates);
  if (manual) return typedLump(pass, est, parseSmartFloat(_manualText()));
  if (est) return workedOutLump(pass, est, rates, allLocked, mixed ? grade : '');
  // No usable hourly-rate pair: the London arrears alone must not pose as the lump (invariant 1). The story says what to
  // do; the notice says only why no figure shows.
  const londonAlone = 'the London Allowance part alone would leave out most of your lump sum';
  if (bothRates) return noLump(pass, 'rate-order', `⚠ No figure yet: the new rate must be higher than the old one${rates.hasLondon ? `, and ${londonAlone}` : ''}.`);
  return rates.hasLondon ? noLump(pass, 'needs-rate', `ℹ️ No figure yet: ${londonAlone}.`) : noLump(pass, 'rates-unknown');
}

// ── THE CARD'S STATE, AS THE TAKE-HOME READS IT ──

/** What calculate() prices from this card, set only by `_applyBpState`. The lump's premium share is not returned at
 *  all, because back pay is not fed into HPP (invariant 5).
 *  @type {{ amount: number, pNum: number, isEstimate: boolean, included: boolean, fromPayslip: boolean,
 *           state: BpCardState, missing: number }} */
const _bp = { amount: 0, pNum: 0, isEstimate: false, included: false, fromPayslip: false, state: 'no-figures', missing: 0 };
/** @type {() => void} */ let _onBpChange = () => {};

/** The card's state as the result card reads it (a copy). @returns {typeof _bp} */
export function bpState() { return { ..._bp }; }

/** The coordinator's re-price, run whenever the card's state changes. @param {() => void} fn */
export function onBackPayChange(fn) { _onBpChange = fn; }

/** Adopt what calcBackPay()/prefillBackPay() return, and re-price only if it changed. The amount source is read off the
 *  radio once the card has settled it (calcBackPay can put a manual pick back to compute). It is part of the state:
 *  a typed lump can equal the worked-out one to the penny, and the banner's note must still follow the switch.
 *  @param {BpResult} r */
function _applyBpState({ bpAmount, bpPNum, bpIsEstimate = false, bpIncluded = false, state, missing }) {
  const fromPayslip = !!(/** @type {HTMLInputElement|null} */ (document.getElementById('bpModeManual'))?.checked);
  if (bpPNum !== _bp.pNum || bpIsEstimate !== _bp.isEstimate || bpIncluded !== _bp.included
      || fromPayslip !== _bp.fromPayslip || state !== _bp.state || missing !== _bp.missing
      || Math.abs(bpAmount - _bp.amount) > 0.001) {
    Object.assign(_bp, { amount: bpAmount, pNum: bpPNum, isEstimate: bpIsEstimate, included: bpIncluded, fromPayslip, state, missing });
    _onBpChange();
  }
}

/** Recompute the card from its boxes and adopt the result. */
export function runCalcBackPay() { _applyBpState(calcBackPay()); }

/** "Pay rise %" shortcut: fill New rate/London from Old × (1 + %). The New boxes stay editable, and a blank % keeps
 *  them fully manual. */
export function applyBpRisePct() {
  const pct = pctVal('bpRisePct');
  if (pct > 0) {
    const newREl = /** @type {HTMLInputElement} */ (document.getElementById('newRateInput'));
    const newLEl = /** @type {HTMLInputElement} */ (document.getElementById('newLondon'));
    const newR = raiseByPercent(numVal('oldRate'),   pct);
    const newL = raiseByPercent(numVal('oldLondon'), pct);
    // Never over a hand-corrected figure.
    if (newR && (newREl.value === '' || newREl.value === _boxes.autoNewRate)) { newREl.value = newR.toFixed(2); _boxes.autoNewRate = newREl.value; }
    if (newL && (newLEl.value === '' || newLEl.value === _boxes.autoNewLondon)) { newLEl.value = newL.toFixed(2); _boxes.autoNewLondon = newLEl.value; }
  }
  runCalcBackPay();
}

/** Prefill and recompute the card for the viewed award year. */
export function refreshBackPayCard() {
  _applyBpState(prefillBackPay());
  applyBpRisePct();
}

/** Sync the card to the VIEWED award year: restore its saved blob, or with none prefill its default. Runs at init AND
 *  on every period change, so the banner and take-home follow the payslip on screen.
 *  A saved card storage would not READ is neither: nothing is prefilled or saved, and false tells the coordinator to
 *  put the page into its unread state (paycalc-unread.js).
 *  @returns {boolean} false when this year's saved card could not be read */
export function syncBackPayForViewedYear() {
  const restored = restoreBpState();
  if (restored === 'unread') return false;
  if (!restored) { refreshBackPayCard(); return true; }
  // Re-seed the "these New values came from the %" marks, so a box corrected by hand is never re-filled. Read with
  // `numVal`: `parseFloat` reads "1,234.56" as 1, and an auto-filled box would be taken for a corrected one.
  const _rv = /** @param {string} id */ id => /** @type {HTMLInputElement|null} */ (document.getElementById(id))?.value ?? '';
  const _pct = pctVal('bpRisePct');
  if (_pct > 0) {
    const dR = raiseByPercent(numVal('oldRate')   || 0, _pct);
    const dL = raiseByPercent(numVal('oldLondon') || 0, _pct);
    if (dR && _rv('newRateInput') === dR.toFixed(2)) _boxes.autoNewRate = _rv('newRateInput');
    if (dL && _rv('newLondon')    === dL.toFixed(2)) _boxes.autoNewLondon = _rv('newLondon');
  }
  runCalcBackPay();
  return true;
}
