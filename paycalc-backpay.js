// @ts-check
/**
 * paycalc-backpay.js — Back-pay lump sum calculator for paycalc.html.
 *
 * Owns: prefillBackPay, calcBackPay, restoreBpState, viewedAwardTaxYear, the pure story strip
 *   (bpStoryHtml), and the card's state as the take-home reads it (bpState, and the wrappers that
 *   adopt calcBackPay's answer — runCalcBackPay, applyBpRisePct, refreshBackPayCard,
 *   syncBackPayForViewedYear).
 * Does NOT own: the calculation engine (paycalc-price-and-paint.js), settings (paycalc-settings.js), which
 *   figure goes in which box (paycalc-backpay-state.js), or the award arithmetic itself
 *   (paycalc-backpay-accrual.js — imported from there by everyone, the tests included).
 * Edit here for: back-pay calculation logic, lump sum breakdown rendering.
 * Do not edit here for: pay maths, period navigation, HPP formula.
 *
 * calcBackPay() returns { bpAmount, bpPNum, bpIsEstimate, bpIncluded, state, missing }; the wrappers
 * at the foot compare it with bpState and re-price (onBackPayChange → calculate()) if it changed.
 */

import { parseSmartFloat } from './number-utils.js';
import {
  getTaxYearForOffset, taxYearForPeriod, awardRatesFor, awardFromForYear, offsetOf, firstPNumOf, lastPNumOf,
} from './paycalc-calc.js';
import { getPeriods, currentPeriodNum, periodByNum, todaysPeriodNum, payslipPeriodNum, _setSelectPeriod, buildBackPayPeriodSelect, payslipMayBeInHand } from './paycalc-periods.js';
import { paidInPeriodNum, _awardBackdateDate, accrueAwardWindow, awardWindow } from './paycalc-backpay-accrual.js';
import { renderBpLedger, ledgerEstimate, bpTaxLineHtml } from './paycalc-backpay-ledger.js';
import { awardGrade, getEffectiveContr, getProRateFactor, settledRate } from './paycalc-settings.js';
import { lsGet, lsGetChecked } from './ls.js';
import { paySetVerified, payDel } from './paycalc-store.js';
import { bpKey, readSavedPeriod } from './paycalc-migrations.js';
import { _decodeHours } from './paycalc-hpp-reads.js';
import { fdShort, fdLong, fdList, fmt } from './paycalc-format.js';
import { skippedAdvice } from './paycalc-unread.js';
import { numVal, pctVal } from './paycalc-inputs.js';
import { readBpFields, bpFieldWrites, resolveAuthoritativeRates, allRatesOnRecord, resolvePaidInPeriod, blobFitsGrade, newerSaveAction } from './paycalc-backpay-state.js';

import { setStatus } from './status-text.js';
import { formatISO } from './date-format.js';
/** @typedef {import('./paycalc-periods.js').Period} Period */
/** What the card shows: a figure worked out ('computed') or typed ('manual'), or why there is none. Returned by
 *  calcBackPay on every path and kept in `_bp` (`bpState().state`).
 *  @typedef {'computed'|'manual'|'manual-empty'|'no-figures'|'needs-rate'|'rate-order'|'empty-window'|'joined-after'} BpCardState */
/** @typedef {{ bpAmount: number, bpPNum: number, bpIsEstimate: boolean, bpIncluded: boolean, state: BpCardState,
 *    missing: number }} BpResult */

/**
 * The notice's tax line for the payslip carrying the lump (C8: taxed as PAY on that one payslip, never "in full"),
 * in the past tense once that payslip may be IN THE MEMBER'S HAND — from its cut-off (`payslipMayBeInHand`), the
 * clock the result card's banner reads ("is on this payslip"). Its payday was a second clock, and between the
 * cut-off and payday the card said tax "come[s] off" a lump the banner called already on the payslip. Its Year to
 * Date link opens the box on the payslip on screen when that is the one (paycalc-backpay-ledger.js).
 * @param {Period} p
 */
function _lumpTaxLine(p) {
  return bpTaxLineHtml({ inHand: payslipMayBeInHand(p), payday: p.payday, here: currentPeriodNum() === p.num });
}

/**
 * One breakdown row: the payslip, its arrears, and — on the first period of the window only — how many of its days
 * the estimate counts (C9), from the same day count that scales its £ (`awardWindowDays`). It is the ESTIMATE's
 * method: payroll paid that part-week's premiums in full (PAYCALC_BACKPAY.md). `data-row` is the row's ROLE, keyed
 * by its payday, never its words (paycalc-breakdown.js's header). @param {import('./paycalc-backpay-accrual.js').BackPayRow} r
 */
function _rowHtml(r) {
  const note = r.days != null
    ? `<span class="bp-row-note">This estimate counts the ${r.days} day${r.days === 1 ? '' : 's'} from 1 April</span>` : '';
  return `<div class="bp-row" data-row="bp-row-${formatISO(r.p.payday)}">
          <span class="bp-lbl">${fdShort(r.p.payday)} · P${payslipPeriodNum(r.p)}${note ? `<span class="visually-hidden"> · </span>${note}` : ''}</span>
          <span class="bp-val">${fmt(r.amount)}</span>
        </div>`;
}

/**
 * The tile's basis for a lump worked out from hours: how many of the window's payslips have hours entered, what the
 * missing ones were counted at, and the rates — "🔒 rates on record" when every figure is (the 🔒 line above states
 * them once), else the figures typed.
 * @param {import('./paycalc-backpay-accrual.js').BackPayAccrual} est @param {boolean} allLocked
 * @param {{ oldRate: number, newRate: number, oldLondon: number, newLondon: number, hasLondon: boolean }} r
 */
function _computedBasis(est, allLocked, r) {
  const parts = [`From your payslips · ${est.entered} of ${est.employed} entered`];
  if (est.missing.length) parts.push('missing payslips counted at basic-rate arrears');
  if (allLocked) parts.push('🔒 rates on record');
  else {
    parts.push(`rate ${fmt(r.oldRate)} → ${fmt(r.newRate)}`);
    if (r.hasLondon) parts.push(`London Allowance ${fmt(r.oldLondon)} → ${fmt(r.newLondon)}`);
  }
  return parts.join(' · ');
}
/**
 * The pay award OFFERED for a tax year whose award is accepted but not yet on a payslip
 * (`ty.rateUnconfirmed`), as a percentage, KEYED BY THAT YEAR'S LABEL, so a paid award's percentage cannot
 * re-arm for whichever year is next flagged. It pre-fills the back-pay card's "Pay rise %", so such a year
 * opens with a live estimate; a flagged year with no entry opens with the box blank and estimates nothing
 * (invariant 1).
 *
 * EMPTY while no award is pending. When the NEXT award is announced, flag its tax year and add `'<year>':
 * <announced %>` here (docs/PAYCALC_REFERENCE.md → "When the NEXT award is announced").
 * @type {Readonly<Record<string, number>>}
 */
const PENDING_AWARD_PCT = Object.freeze({});

// The award tax year the card's boxes were last prefilled for. The card follows the VIEWED payslip's
// award year, so crossing a tax-year boundary clears the previous year's figures and tick; a year with
// a saved blob restores via restoreBpState instead.
/** @type {string|null} */
let _lastAwardYear = null;

// The grade the card's rate boxes were last filled or restored under. A box with no figure on record
// for the grade now in force keeps its contents, so a grade change must blank it, or one grade's
// figure is priced against another's (see blobFitsGrade).
/** @type {string|null} */
let _bpGrade = null;

// The award year whose saved card state restoreBpState found UNREADABLE (not merely absent) and
// reset (no-silent-caps; Finding #7). Its notice carries the warning on EVERY render until the member
// changes that year's card — not one-shot, as the coordinator renders twice in one tick.
/** @type {string|null} */
let _bpCorruptYear = null;

// The award year whose saved card state storage REFUSED to read (not damaged — unread, paycalc-unread.js
// rule 1). Nothing of the card is saved for that year until a read of it works: the card on screen then
// holds the DEFAULT figures, and saving them wrote them over the member's own (restoreBpState).
/** @type {string|null} */
let _bpUnreadYear = null;

/** Append the reset warning to the card notice while `label`'s state is the one that was reset.
 *  Called on EVERY calcBackPay exit path (manual mode, empty compute, full render). @param {HTMLElement} noticeEl @param {string|undefined} label */
function _surfaceCorruptReset(noticeEl, label) {
  if (!label || _bpCorruptYear !== label) return;
  noticeEl.hidden = false;
  noticeEl.innerHTML += `<span class="pay-skip-warn"><span aria-hidden="true">⚠️</span> Your saved back-pay entries couldn’t be read and were reset — re-check the figures and the tick above.</span>`;
}

// ── TAX YEAR HELPER ───────────────────────────────────────────────────────────

/**
 * The award tax year of the payslip ON SCREEN — the year whose card, saved blob (`bpKey(ty)`) and tick
 * are in play. The card follows the payslip on screen, and per-year saved state keeps each year's blob
 * and tick separate. ONE answer, never a round trip viewed payslip → its April period → back to the
 * same tax year, which can only drift. The award is always
 * backdated to 1 April of this year (`_awardBackdateDate`); the payslips it covers are `awardWindow`'s.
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

/** Default mode for an award year: the CURRENT award computes an estimate from your hours; a PRIOR
 *  (already-paid) award defaults to entering the actual figure from the payslip (owner decision). */
function _defaultBpMode(/** @type {{label:string}} */ ty) {
  const currentAward = getTaxYearForOffset(offsetOf(todaysPeriodNum()));
  return ty.label === currentAward.label ? 'compute' : 'manual';
}

/** Reflect a mode into the DOM: tick the radio and show the matching field group. Exported so the
 *  coordinator can call it when the member flips the toggle. */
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

// ── BACK PAY CARD PRE-FILL ────────────────────────────────────────────────────

/**
 * Pre-fill the Back Pay card inputs when it opens (initCardCollapse onToggle). Returns calcBackPay()'s result
 * so the coordinator can update its BP state.
 * @returns {BpResult}
 */
export function prefillBackPay() {
  _trackMemberEdits();
  // The VIEWED period's award, with per-year saved state (bpKey(ty)).
  const curP = periodByNum(currentPeriodNum());
  const ty   = taxYearForPeriod(curP);
  const oldRateEl   = /** @type {HTMLInputElement} */ (document.getElementById('oldRate'));
  const newRateEl   = /** @type {HTMLInputElement} */ (document.getElementById('newRateInput'));
  const oldLondonEl = /** @type {HTMLInputElement} */ (document.getElementById('oldLondon'));
  const newLondonEl = /** @type {HTMLInputElement} */ (document.getElementById('newLondon'));
  const pctEl0      = /** @type {HTMLInputElement | null} */ (document.getElementById('bpRisePct'));

  // If the award YEAR changed since the boxes were last filled, clear them so this year's rates
  // prefill below (the fills are blank-guarded, so a stale figure would persist under the new label).
  // Within a year it is a no-op, preserving manual corrections.
  if (_lastAwardYear !== ty.label) {
    for (const el of [oldRateEl, newRateEl, oldLondonEl, newLondonEl, pctEl0]) if (el) el.value = '';
    const manualEl = document.getElementById('bpManualAmt');
    if (manualEl) /** @type {HTMLInputElement} */ (manualEl).value = '';
    // Reset the OPT-IN tick too: it is one shared checkbox, so a year with NO saved blob would inherit
    // the previous year's tick — a lump never opted into. A saved tick restores via restoreBpState.
    const _tick = /** @type {HTMLInputElement|null} */ (document.getElementById('bpIncludeTick'));
    if (_tick) _tick.checked = false;
    applyBpMode(_defaultBpMode(ty));   // current award → compute; prior award → enter-from-payslip
    _lastAwardYear = ty.label;
  }
  // The amount-source toggle is always available (both years can compute OR enter the figure).
  const modeRow = document.getElementById('bpModeRow');
  if (modeRow) modeRow.hidden = false;

  // Rebuild the paid-in options for THIS award's tax year, preserving a still-valid selection. A
  // selection from another award year falls through to the default below, or a historic lump would
  // land in a live period's take-home.
  const paidSel = /** @type {HTMLSelectElement} */ (document.getElementById('backPayPeriod'));
  if (paidSel) {
    const keep = paidSel.value;
    buildBackPayPeriodSelect(firstPNumOf(ty), lastPNumOf(ty)); // bounded to THIS award's tax year
    if (keep) _setSelectPeriod(paidSel, +keep); // no-op if the kept period isn't in this award's window
  }

  // NB: the "Pay rise %" visibility and the rate-box lock are applied in calcBackPay (after BOTH
  // prefill and restoreBpState), or a restored year would keep the previous year's lock state.

  const _grade = awardGrade(ty);
  if (!_grade) return calcBackPay();   // no grade with rates in the award's months: it refuses, nothing to fill

  // A SETTLED award needs no prefill here: every figure it has on record is written into its box, and
  // locked, by calcBackPay's lock pass (resolveAuthoritativeRates), which runs at the foot of this
  // function — a figure it has NOT on record (CES 2025/26's old rate) stays blank for the member.
  if (ty.rateUnconfirmed) {
    // Accepted-but-unconfirmed award: OLD is the prior year's rate — AWARD_RATES (payslip-confirmed),
    // never the mutable GRADES default, else the settled rate as a fallback; NEW is not yet known, so
    // it is left for the "Pay rise %" helper or manual entry.
    const award = awardRatesFor(_grade, ty.label);
    if (!oldRateEl.value && award && award.pre != null) oldRateEl.value = award.pre.toFixed(2);
    if (!oldRateEl.value)   oldRateEl.value   = settledRate(_grade, ty).toFixed(2);
    if (!oldLondonEl.value) oldLondonEl.value = ty.londonAllow.toFixed(2);
    // Default the "Pay rise %" to THIS year's offered award, when on record, so the card opens with an
    // estimate (applyBpRisePct derives New from it). Adjustable.
    const pctEl = /** @type {HTMLInputElement | null} */ (document.getElementById('bpRisePct'));
    const offered = PENDING_AWARD_PCT[ty.label];
    if (pctEl && !pctEl.value && offered != null) pctEl.value = String(offered);
  }
  // (The story strip — #bpAwardScope — is written by calcBackPay, which alone knows the £.)
  const _fromDate = awardFromForYear(ty.label);
  // Default the "paid in" period: a SETTLED award defaults to the payslip that actually carried the
  // lump (its award-application date), so that period's estimate matches the real payslip. A pending
  // award defaults to TODAY'S payday (todaysPeriodNum), matching calcBackPay's accrual cap. The
  // paid-in period is itself excluded from the accrual (calcBackPay's _capPNum). The same ladder as
  // restoreBpState (resolvePaidInPeriod), so the two load paths cannot put the lump on different payslips.
  if (paidSel && !paidSel.value) {
    const _target = resolvePaidInPeriod({
      awardDecided: !!_fromDate,
      derivedPNum:  _fromDate ? paidInPeriodNum(getPeriods(), _fromDate) : null,
      savedPNum:    null,
      fallbackPNum: todaysPeriodNum(),
    });
    if (_target) _setSelectPeriod(paidSel, _target);
  }
  _bpGrade = _grade;
  return calcBackPay();
}

// ── PERSISTENCE ───────────────────────────────────────────────────────────────
// The card's figures autosave per member (bpKey(ty) — myb_pc_<slug>_bp_state_<year>), so the lump a member
// set up survives a reload — but ONLY ONCE THE MEMBER HAS CHANGED IT: until then the card holds only what the
// app derives on every visit, and saving that would make merely OPENING the page write back-pay state, which
// then counts as the member's own data (the transfer card, the "Replace your pay data?" dialog, Settings). A
// year that already has a saved blob keeps being saved (healing and a deliberate clear).

/** Award years whose card the MEMBER has changed in this page view. @type {Set<string>} */
const _bpTouched = new Set();
let _bpTouchWired = false;

// TWO TABS ON ONE CARD: a recompute adopts another tab's newer save before it saves, unless this tab's member
// changed the card since this tab last saved it — the rule and why it is a re-read here rather than a
// `storage` listener: `newerSaveAction` (paycalc-backpay-state.js).
/** The saved card text as this tab last read or wrote it, by storage key (member + year); no entry: not yet
 *  read here, so nothing to compare. @type {Map<string, string|null>} */
const _bpSeen = new Map();
/** Award years the member has changed in THIS tab since this tab last saved them. @type {Set<string>} */
const _bpDirty = new Set();

/** Adopt another tab's newer save of the viewed year's card, or stop saving one it removed. Run at the top of
 *  calcBackPay, before the card is read or saved. */
function _adoptNewerSave() {
  const awardTy = viewedAwardTaxYear();
  const key = bpKey(awardTy);
  const action = newerSaveAction({ hasSeen: _bpSeen.has(key), seen: _bpSeen.get(key) ?? null,
    dirty: _bpDirty.has(awardTy.label), unread: _bpUnreadYear === awardTy.label, read: () => lsGetChecked(key) });
  if (action === 'adopt') restoreBpState();   // applied as a load applies it (it records _bpSeen)
  else if (action === 'removed') { _bpSeen.set(key, null); _bpTouched.delete(awardTy.label); }
}

/** Note the member changing the card: any input or change inside it, the banner's tick included
 *  (the coordinator proxies that to #bpIncludeTick as a bubbling change). Capture phase, so it runs
 *  before the coordinator's own listener recomputes and saves. Only BUBBLING events count: the app's
 *  own `_setSelectPeriod` announces a paid-in it sets with a non-bubbling `input`, which a capture
 *  listener would otherwise mistake for the member. Wired once, from the coordinator's first call. */
function _trackMemberEdits() {
  if (_bpTouchWired) return;
  const card = document.getElementById('backPayCard');
  if (!card || typeof card.addEventListener !== 'function') return;
  _bpTouchWired = true;
  const mark = (/** @type {Event} */ e) => {
    if (!e.bubbles) return;
    const label = viewedAwardTaxYear().label;
    _bpTouched.add(label);
    _bpDirty.add(label);
    if (_bpCorruptYear === label) _bpCorruptYear = null;   // they are re-checking: the warning has done its job
  };
  card.addEventListener('input', mark, true);
  card.addEventListener('change', mark, true);
}

/** Persist the card's raw inputs + the award year they belong to. Called from calcBackPay. */
function _saveBpState() {
  try {
    // Per-tax-year blob, keyed by the VIEWED award year (bpKey(ty)): switching years can't overwrite
    // another year's state.
    const awardTy = viewedAwardTaxYear();
    // Its saved card could not be read: what the boxes hold is not the member's, so nothing is written over it.
    if (_bpUnreadYear === awardTy.label) return;
    // Nothing of the member's yet, and nothing saved before: nothing to keep (see above).
    if (!_bpTouched.has(awardTy.label) && lsGet(bpKey(awardTy)) == null) return;
    const v = /** @param {string} id */ (id) => /** @type {HTMLInputElement|null} */ (document.getElementById(id))?.value ?? '';
    // The text fields come from BP_FIELDS (paycalc-backpay-state.js), one list for save, clear and
    // restore (see its header).
    const text = JSON.stringify({
      year: awardTy.label, grade: awardGrade(awardTy), mode: _bpMode(),
      ...readBpFields(v),
      paidIn: v('backPayPeriod'),
      inc:  /** @type {HTMLInputElement|null} */ (document.getElementById('bpIncludeTick'))?.checked ? '1' : '',
    });
    // Only a write READ BACK moves what this tab last saw: one storage did not keep left the older card there,
    // and the next recompute adopted it as "another tab's newer save", undoing what the member had just done.
    if (paySetVerified(bpKey(awardTy), text)) {
      _bpSeen.set(bpKey(awardTy), text);
      _bpDirty.delete(awardTy.label);
    }
  } catch { /* storage unavailable — card still works, just not persisted */ }
}

/**
 * Restore the persisted card figures into the DOM (card may stay closed). Reads the VIEWED award year's own
 * blob (`bpKey(ty)`), so there is no other year's state to discard. Sets _lastAwardYear so the first
 * card-open doesn't wipe the restored values.
 *
 * Returns true when that year's blob was APPLIED — **even an all-blank one**: blank saved fields mean the
 * member deliberately cleared the card, and that choice must stick. False ("no saved state for this award
 * year") is the coordinator's cue to compute the DEFAULT estimate automatically.
 *
 * COULD NOT READ IS NOT NOTHING SAVED (paycalc-unread.js rule 1). A refused read answers 'unread': nothing is
 * applied or prefilled, and nothing of the card is saved for that year until a read of it works
 * (`_saveBpState`) — else the default figures were saved over the member's by the next recompute.
 * @returns {boolean|'unread'} true if this award year's saved state was applied; 'unread' if it could not be read.
 */
export function restoreBpState() {
  _trackMemberEdits();
  // The VIEWED award year's own blob (bpKey(ty)): per-year keys leave no cross-year state to discard.
  const awardTy = viewedAwardTaxYear();
  const read = lsGetChecked(bpKey(awardTy));
  if (!read.ok) { _bpUnreadYear = awardTy.label; return 'unread'; }
  if (_bpUnreadYear === awardTy.label) _bpUnreadYear = null;
  _bpSeen.set(bpKey(awardTy), read.value);   // what this tab last read: the TWO TABS comparison's base
  /** @type {any} */ let s;
  try {
    s = JSON.parse(read.value || 'null');
    // Only an OBJECT is a state this app wrote. A string, number or array came in some other way
    // (a backup made elsewhere) and is read as damage, never as a deliberate all-blank clear.
    if (s !== null && (typeof s !== 'object' || Array.isArray(s))) throw new TypeError('not a saved card state');
  } catch {
    // Corrupt saved card state — self-heal the bad key and flag the YEAR, so every render of its card
    // tells the member their entries were reset (no-silent-caps).
    _bpCorruptYear = awardTy.label;
    if (payDel(bpKey(awardTy))) _bpSeen.set(bpKey(awardTy), null);
    s = null;
  }
  if (!s) return false;
  // ONE pass over BP_FIELDS that blanks and applies together: a field the blob doesn't carry must end
  // up EMPTY, not keep the previously-viewed year's value (e.g. CES 2025/26's unrecorded old rate
  // inheriting 2026/27's). `bpFieldWrites` returns an entry for EVERY field.
  for (const { id, value } of bpFieldWrites(s)) {
    const _el = /** @type {HTMLInputElement|null} */ (document.getElementById(id));
    if (_el) _el.value = value;
  }
  // A blob saved under another grade: its figure in a box this grade has NO record for is that other
  // grade's, so it comes back blank rather than priced. Recorded boxes need nothing —
  // calcBackPay writes the record into them.
  const _grade = awardGrade(awardTy);
  const _auth = resolveAuthoritativeRates(awardTy, _grade ? awardRatesFor(_grade, awardTy.label) : null);
  if (_grade && !blobFitsGrade(s, _grade, _auth)) {
    for (const [id, v] of Object.entries(_auth)) {
      const _el = /** @type {HTMLInputElement|null} */ (document.getElementById(id));
      if (v == null && _el) _el.value = '';
    }
  }
  _bpGrade = _grade;
  const paidSel = document.getElementById('backPayPeriod');
  // Rebuild the paid-in list for THIS award's year before applying the saved selection, or
  // _setSelectPeriod would no-op against the previous year's periods.
  if (paidSel) buildBackPayPeriodSelect(firstPNumOf(awardTy), lastPNumOf(awardTy));
  if (paidSel && s.paidIn) _setSelectPeriod(paidSel, +s.paidIn);
  // Safety net: a decided award hides the selector, so a missing or invalid saved paid-in falls back
  // to the award payslip — otherwise bpPNum is 0 and the lump silently drops to £0 with no way to fix it.
  if (paidSel && !(/** @type {HTMLSelectElement} */ (paidSel)).value) {
    const _from = awardFromForYear(awardTy.label);
    // The ladder is resolvePaidInPeriod: a decided award whose payday falls beyond the period list
    // falls through to today's period, never 0 (the state this safety net exists to prevent).
    const _tgt = resolvePaidInPeriod({
      awardDecided:  !!_from,
      derivedPNum:   _from ? paidInPeriodNum(getPeriods(), _from) : null,
      savedPNum:     null,
      fallbackPNum:  todaysPeriodNum(),
    });
    if (_tgt) _setSelectPeriod(paidSel, _tgt);
  }
  const incTick = /** @type {HTMLInputElement|null} */ (document.getElementById('bpIncludeTick'));
  if (incTick) incTick.checked = s.inc === '1';
  applyBpMode(s.mode || _defaultBpMode(awardTy));
  _lastAwardYear = awardTy.label;
  return true;
}

/**
 * New value after applying a percentage pay rise — e.g. raiseByPercent(20.74, 3.6) → 21.4866.
 * Pure. Returns 0 when either input is non-positive so a caller can treat 0 as "nothing to fill"
 * (used by the "Pay rise %" shortcut to derive the New rate/London from the Old figure).
 * @param {number} oldVal
 * @param {number} pct
 * @returns {number}
 */
export function raiseByPercent(oldVal, pct) {
  if (!(oldVal > 0) || !(pct > 0)) return 0;
  return oldVal * (1 + pct / 100);
}

/**
 * Part 1 of the card, "when, and for what" — the plain-English STORY that leads it ("lead with the story, not the
 * controls"): which award, the payslip that pays it, the 1 April it is backdated to, and that the payslip carrying
 * it already pays the new rate, so it is NOT one of the backdated months (owner decision; the exclusion said in
 * words). The member's figure is part 2's, the tile under it, so the story never repeats it;
 * for a state with no figure it says what the card needs instead. Rendered into #bpAwardScope by calcBackPay on
 * every recompute. PURE — returns an HTML string; every input is app-internal (tax-year labels, paydays), so no
 * escaping is needed.
 *
 * @param {{ label: string, fromDate: Date|null, payday: Date|null, pNum: number,
 *           state: BpCardState, now?: Date, inHand?: boolean }} o
 *   state — which second sentence, if any: 'manual-empty' (prompt for the figure), 'needs-rate' (an hourly rate
 *   is missing, so no figure), 'rate-order' (both rates typed, the new one not higher — no figure),
 *   'empty-window' (no periods accrued), 'joined-after' (the member started after the whole window — the payslip
 *   is "the", not "your", and nothing is "yet"); 'computed', 'manual' and 'no-figures' add nothing.
 *   `inHand` — whether the paid-in payslip may already be in the member's hand: the card passes
 *   `payslipMayBeInHand` (its CUT-OFF), the clock the notice and the result banner read, so the story
 *   cannot say "is paid" above a notice that says it "was taxed" (D7). Omitted, it is `payday < now`.
 *   `now` is injectable for tests; defaults to the real clock.
 * @returns {string}
 */
export function bpStoryHtml(o) {
  const apr  = `1 April ${String(o.label).slice(0, 4)}`;
  const past = o.inHand ?? !!(o.payday && o.payday < (o.now || new Date()));
  const joined = o.state === 'joined-after';
  const slip = o.payday ? `${joined ? 'the' : 'your'} <strong>${fdLong(o.payday)} payslip</strong> (P${o.pNum})` : 'one payslip';
  let s1;
  if (o.fromDate) {
    s1 = past
      ? `The <strong>${o.label} pay award</strong> was paid on ${slip}, backdated to <strong>${apr}</strong>: what you were owed since then came as one lump on that payslip.`
      : `The <strong>${o.label} pay award</strong> is paid on ${slip}, backdated to <strong>${apr}</strong>: what you were owed since then comes as one lump on that payslip.`;
    if (!joined) s1 += past
      ? ' That payslip already paid the new rate, so it was not one of the backdated months.'
      : ' That payslip already pays the new rate, so it is not one of the backdated months.';
  } else {
    s1 = `The <strong>${o.label} pay award</strong> hasn’t been paid yet — when it lands, it’s backdated to <strong>${apr}</strong> and everything owed arrives as one lump sum. The payslip it lands on will already pay the new rate, so it is not one of the backdated months.`;
  }
  let s2 = '';
  if (o.state === 'manual-empty')      s2 = ' Enter your figure from that payslip below.';
  else if (o.state === 'needs-rate')   s2 = ' Fill in both hourly rates below to work yours out.';
  else if (o.state === 'rate-order')   s2 = ' Check the two hourly rates below to work yours out.';
  else if (o.state === 'empty-window') s2 = ' Nothing to backdate for you yet.';
  else if (o.state === 'joined-after') s2 = ' You started after the period it covers, so there is nothing to backdate for you.';
  return s1 + s2;
}

// ── BACK PAY CALCULATOR ───────────────────────────────────────────────────────

/**
 * Reset the per-period breakdown to fully closed whenever the rows are cleared/replaced: the panel's
 * INLINE max-height (toggleBpBreakdown) outranks the CSS collapse, so an emptied panel stayed open
 * with aria-expanded wrong.
 * @param {HTMLElement} rowsEl @param {HTMLElement} breakdownBtn
 */
function _resetBreakdown(rowsEl, breakdownBtn) {
  rowsEl.classList.remove('open');
  rowsEl.style.maxHeight = '';
  breakdownBtn.classList.remove('open');
  breakdownBtn.setAttribute('aria-expanded', 'false');
  breakdownBtn.style.display = 'none';
}

/**
 * Compute-mode rate boxes, applied on every calcBackPay (after both prefill AND restoreBpState). Each box locks ONLY
 * when its figure is ON RECORD (AWARD_RATES / TAX_YEARS) — resolveAuthoritativeRates (paycalc-backpay-state.js)
 * decides — and two properties this depends on: the decision never reads the box's CONTENTS (locking on non-empty
 * froze a fragment mid-typing), and a locked box is WRITTEN with the recorded figure (a stale value behind a padlock
 * reads as confirmed). A box with no recorded figure (CES 2025/26 old rate) stays PERMANENTLY editable. Runs BEFORE
 * the card reads its boxes, so the pass computes with the enforced figures.
 * @param {import('./paycalc-calc.js').TaxYear} awardTy @param {string} grade
 * @returns {boolean} every figure is on record (the two Old→New rows collapse into one 🔒 line)
 */
function _applyRateLocks(awardTy, grade) {
  const _auth = resolveAuthoritativeRates(awardTy, awardRatesFor(grade, awardTy?.label ?? ''));
  // The GRADE changed since these boxes were filled: a box the new grade has no record for still
  // holds the old grade's figure (often the record it was locked to a moment ago). Blank it — the
  // member is its only source now. The coordinator's grade listener lands here.
  const _gradeChanged = _bpGrade !== null && _bpGrade !== grade;
  _bpGrade = grade;
  for (const [_id, _v] of Object.entries(_auth)) {
    const _el = /** @type {HTMLInputElement|null} */ (document.getElementById(_id));
    if (!_el) continue;
    if (_gradeChanged && _v == null) _el.value = '';
    const _lk = _v != null;
    if (_lk) _el.value = _v.toFixed(2);
    _el.readOnly = _lk;
    _el.classList.toggle('bp-rate-locked', _lk);
  }
  const _pctField = document.getElementById('bpRisePctField');
  if (_pctField) _pctField.style.display = awardTy?.rateUnconfirmed ? '' : 'none';

  // Fully-confirmed award → every box locked: the two Old→New rows collapse into ONE read-only line
  // (owner decision), and the hero basis shows the period count only, so the rates are
  // stated ONCE. Any figure NOT on record keeps the editable rows.
  const _allLocked = allRatesOnRecord(_auth);
  for (const _fid of ['bpRateField', 'bpLondonField']) {
    const _f = document.getElementById(_fid);
    if (_f) _f.style.display = _allLocked ? 'none' : '';
  }
  const _ratesLine = document.getElementById('bpRatesLine');
  if (_ratesLine) {
    _ratesLine.style.display = _allLocked ? '' : 'none';
    if (_allLocked) _ratesLine.innerHTML =
      `🔒 On record — hourly rate <strong>${fmt(/** @type {number} */ (_auth.oldRate))} → ${fmt(/** @type {number} */ (_auth.newRateInput))}</strong> · ` +
      `London Allowance <strong>${fmt(/** @type {number} */ (_auth.oldLondon))} → ${fmt(/** @type {number} */ (_auth.newLondon))}</strong> a payslip`;
  }
  return _allLocked;
}

/**
 * Is a lump worked out for this award an ESTIMATE? Yes from an accepted-but-unconfirmed award (its percentage from
 * PENDING_AWARD_PCT, or typed), and from rates typed for an award with no date on record — a year the rollover added.
 * @param {import('./paycalc-calc.js').TaxYear|undefined} ty
 */
const _lumpIsEstimate = (ty) => !!ty?.rateUnconfirmed || !awardFromForYear(ty?.label ?? '');

/**
 * Calculate the back-pay lump sum from the card inputs, render the results,
 * and return the new coordinator BP state.
 * Does NOT mutate coordinator state or call calculate() — caller handles that.
 * @returns {BpResult}
 */
export function calcBackPay() {
  const rowsEl       = /** @type {HTMLElement} */ (document.getElementById('backPayRows'));
  const totalEl      = /** @type {HTMLElement} */ (document.getElementById('backPayTotal'));
  const totalAmtEl   = /** @type {HTMLElement} */ (document.getElementById('backPayTotalAmt'));
  const totalBasEl   = /** @type {HTMLElement} */ (document.getElementById('backPayTotalBasis'));
  const totalQEl     = document.getElementById('backPayTotalQ');
  const noticeEl     = /** @type {HTMLElement} */ (document.getElementById('backPayNotice'));
  const breakdownBtn = /** @type {HTMLElement} */ (document.getElementById('bpBreakdownBtn'));

  // Another tab's newer save of this year's card comes first, unless this tab's member changed it since
  // (TWO TABS, above) — before the boxes are read, so this pass prices and saves the adopted card.
  _adoptNewerSave();

  // Derived ONCE and reused (estimate banner, tax-year fence, award-from cap).
  const awardTy   = viewedAwardTaxYear();
  // A DECIDED award (payment date on record — awardFromForYear) lands on a KNOWN payslip, so the
  // "which payslip?" selector is hidden and set automatically (owner: "that should be automatic").
  // Only an undecided future award shows the selector.
  const _awardFromDate = awardFromForYear(awardTy?.label);
  const _awardDecided  = !!_awardFromDate;
  const _periodDisplay = _awardDecided ? 'none' : 'block';
  const bpSel = /** @type {HTMLSelectElement} */ (document.getElementById('backPayPeriod'));
  // A DECIDED award's paid-in payslip is deterministic and its selector HIDDEN, so DERIVE it here rather than
  // trust a persisted value — one saved before an award-date move would stay pinned to the old payslip with no
  // control to fix it. The single choke point; _saveBpState heals the blob.
  if (bpSel && _awardDecided) {
    // Rule 1 of the ladder (resolvePaidInPeriod) — `savedPNum` is deliberately not passed.
    const _tgt = resolvePaidInPeriod({
      awardDecided: true,
      derivedPNum:  paidInPeriodNum(getPeriods(), awardFromForYear(awardTy.label)),
      savedPNum:    null,
      fallbackPNum: null,
    });
    if (_tgt && +bpSel.value !== _tgt) _setSelectPeriod(bpSel, _tgt);
  }
  const bpPNum = bpSel ? +bpSel.value : 0; // "paid in" period — also the cap
  const bpP    = bpPNum ? periodByNum(bpPNum) : null;

  const labelEl      = document.getElementById('backPayTotalLabel');
  const periodWrap   = document.getElementById('backPayPeriodWrap');
  const _showPaidIn  = /** @param {string} d */ (d) => { if (periodWrap) periodWrap.style.display = d; };
  const estimateNote = document.getElementById('bpEstimateNote');
  const orderWarn    = document.getElementById('bpOrderWarn');

  // The story strip — written on EVERY exit path below so it can never show a stale £.
  const _storyEl = /** @type {HTMLElement|null} */ (document.getElementById('bpAwardScope'));
  const _story = /** @param {BpCardState} state */ (state) => {
    if (_storyEl) _storyEl.innerHTML = bpStoryHtml({
      label: awardTy?.label || '', fromDate: _awardFromDate, payday: bpP?.payday || null,
      pNum: bpP ? payslipPeriodNum(bpP) : 0, state, inHand: !!bpP && payslipMayBeInHand(bpP),
    });
  };
  /** Part 4 with no typed figure: no rows, and a hint that names the payslip carrying the lump. */
  const _noLedger = () => renderBpLedger({ estimate: null, payslip: null, payday: bpP?.payday ?? null });
  /**
   * Every exit with NO lump draws the card the same way: the story rewritten, no total, no rows, the
   * paid-in selector hidden, the notice saying why (or nothing), and a corrupt-state reset still told.
   * One helper, because an exit that forgot a line left an earlier render's £ on screen.
   * @param {Parameters<typeof _story>[0]} state @param {string} [notice]
   */
  const _renderNoLump = (state, notice) => {
    _story(state);
    _noLedger();
    rowsEl.innerHTML = '';
    _resetBreakdown(rowsEl, breakdownBtn);
    totalEl.style.display = 'none';
    _showPaidIn('none');
    if (notice) {
      noticeEl.hidden = false;
      setStatus(noticeEl, notice);
    } else {
      noticeEl.hidden = true;
      noticeEl.innerHTML     = '';   // or the reset warning below lands after an earlier render's words
    }
    _surfaceCorruptReset(noticeEl, awardTy?.label);
  };

  const _grade = awardGrade(awardTy);
  // The award's months worked under a role with no rates (pay-audience.js admits by the role AT THE
  // TIME): no lump, and no rate either — awardRatesFor would hand back CEA's, a guess (invariant 13).
  // Every surface that states a rate or an estimate is hidden, not only the total.
  if (!_grade) {
    for (const _id of ['bpRatesLine', 'bpEstimateNote', 'bpRateField', 'bpLondonField', 'bpRisePctField', 'bpOrderWarn']) {
      const _el = document.getElementById(_id);
      if (_el) _el.style.display = 'none';
    }
    _renderNoLump('no-figures', `ℹ️ No back pay estimate: in the months the ${awardTy?.label ?? ''} award covers, the roster lists you in a grade this calculator has no rates for.`);
    return { bpAmount: 0, bpPNum: 0, bpIsEstimate: false, bpIncluded: false, state: 'no-figures', missing: 0 };
  }
  const _allLocked = _applyRateLocks(awardTy, _grade);

  const oldRate   = parseSmartFloat(/** @type {HTMLInputElement} */ (document.getElementById('oldRate')).value);
  const newRate   = parseSmartFloat(/** @type {HTMLInputElement} */ (document.getElementById('newRateInput')).value);
  const oldLondon = parseSmartFloat(/** @type {HTMLInputElement} */ (document.getElementById('oldLondon')).value);
  const newLondon = parseSmartFloat(/** @type {HTMLInputElement} */ (document.getElementById('newLondon')).value);
  const hasRate   = oldRate   > 0 && newRate   > 0 && newRate   > oldRate;
  const hasLondon = oldLondon > 0 && newLondon > 0 && newLondon > oldLondon;
  // Opt-in tick (OFF by default): the lump is only ADDED to the paid-in payslip's take-home when
  // ticked. The card still computes and shows the lump either way; the coordinator gates the gross.
  const bpIncluded = !!(/** @type {HTMLInputElement|null} */ (document.getElementById('bpIncludeTick'))?.checked);

  // "Enter the amount from your payslip" needs the paid-in payslip in the member's HAND — from its
  // CUT-OFF (`payslipMayBeInHand`) — or the option is disabled. A restored manual
  // selection for a payslip not yet in hand falls back to compute.
  const _payslipExists = !!(bpP && payslipMayBeInHand(bpP));
  const _manualRadio   = /** @type {HTMLInputElement|null} */ (document.getElementById('bpModeManual'));
  if (_manualRadio) {
    _manualRadio.disabled = !_payslipExists;
    const _opt = _manualRadio.closest('.bp-mode-opt');
    if (_opt) {
      _opt.classList.toggle('bp-mode-opt--disabled', !_payslipExists);
      // The reason is SAID in the row, not a title tooltip (hover-only is wrong on a phone).
      const why = document.getElementById('bpModeManualWhy');
      if (why) why.hidden = _payslipExists;
    }
    if (!_payslipExists && _bpMode() === 'manual') applyBpMode('compute');
  }

  // Persist the raw inputs per member (autosave, like every other paycalc field) so the lump
  // survives a reload — restored by restoreBpState() at init.
  _saveBpState();

  // Estimate banner — while the award's rates are unconfirmed; before the early returns, so it shows
  // before any figures are entered.
  if (estimateNote) estimateNote.style.display = awardTy?.rateUnconfirmed ? 'block' : 'none';

  // An inverted LONDON pair with a good hourly-rate pair: the lump is priced without its London part, and
  // nothing else on the card says so. An inverted RATE pair is said by the story and the notice already
  // ('rate-order', below), so this line stays hidden then — the card says each fact once (paycalc.md).
  if (orderWarn) {
    const rateSwapped   = oldRate   > 0 && newRate   > 0 && newRate   <= oldRate;
    const londonSwapped = oldLondon > 0 && newLondon > 0 && newLondon < oldLondon;   // an equal pair leaves nothing out
    orderWarn.style.display = (londonSwapped && !rateSwapped) ? 'block' : 'none';
  }

  // ── THE ESTIMATE — the one accrual (accrueAwardWindow, invariant 14), whichever mode the card is in: compute
  // mode shows it, manual mode keeps it beside the typed figure (part 4, paycalc-backpay-ledger.js). Only with a
  // usable hourly-rate pair: the London arrears alone are a sliver and are never an estimate (invariant 1).
  // The window: the award tax year's payslips from its first, none paid on or after the award date (they owe no
  // arrears), up to — NOT INCLUDING — the paid-in payslip, which already pays the new rate (owner decision),
  // and no later than TODAY'S, so weeks not yet worked add nothing. A cap of 0 means none here, hence `|| Infinity`.
  const _capPNum = Math.min(bpPNum ? bpPNum - 1 : Infinity, todaysPeriodNum());
  const est = hasRate ? accrueAwardWindow({
    window: awardWindow(getPeriods(), awardTy, { capNum: _capPNum || Infinity, awardFrom: _awardFromDate }),
    rateDiff: newRate - oldRate, londonDiff: hasLondon ? newLondon - oldLondon : 0,
    backdate: _awardBackdateDate(awardTy), read: p => readSavedPeriod(p.num),
    effContr: getEffectiveContr, proRateFactor: getProRateFactor, hours: _decodeHours,
  }) : null;

  // ── MANUAL MODE (enter-the-amount-from-your-payslip) ─────────────────────────
  // The default for a PRIOR, already-paid award: the member types the lump printed on their payslip, and it is
  // the lump; the estimate stays beside it in part 4. Still uses the paid-in period + opt-in tick.
  if (_bpMode() === 'manual') {
    if (estimateNote) estimateNote.style.display = 'none';
    if (orderWarn)    orderWarn.style.display    = 'none';
    const manualAmt = parseSmartFloat(/** @type {HTMLInputElement|null} */ (document.getElementById('bpManualAmt'))?.value || '');
    if (!(manualAmt > 0)) {
      // No notice: the story ends "Enter your figure from that payslip below." and the box's own hint says how to add
      // it up — a third "enter the lump sum" under the box would say it again.
      _renderNoLump('manual-empty');
      return { bpAmount: 0, bpPNum: 0, bpIsEstimate: false, bpIncluded, state: 'manual-empty', missing: 0 };
    }
    // Manual mode is reachable only with the paid-in payslip in hand (`_payslipExists`, above), so it is set.
    const paidIn = /** @type {Period} */ (bpP);
    _story('manual');
    rowsEl.innerHTML = '';   // compute-mode breakdown rows must not linger in the DOM
    _resetBreakdown(rowsEl, breakdownBtn);
    totalEl.style.display  = 'block';
    totalAmtEl.textContent = fmt(manualAmt);
    if (totalQEl) totalQEl.hidden = true;
    if (labelEl) labelEl.textContent = `Lump sum · Paid ${fdShort(paidIn.payday)}`;
    totalBasEl.textContent = `From your ${fdLong(paidIn.payday)} payslip`;
    _showPaidIn(_periodDisplay);
    renderBpLedger({ ...ledgerEstimate(est), payslip: manualAmt, payday: paidIn.payday });
    noticeEl.hidden = false;
    // The tile already names the payslip — the notice carries only the tax fact.
    noticeEl.innerHTML = _lumpTaxLine(paidIn);
    _surfaceCorruptReset(noticeEl, awardTy?.label);
    return { bpAmount: manualAmt, bpPNum, bpIsEstimate: false, bpIncluded, state: 'manual', missing: 0 };
  }

  if (!hasRate && !hasLondon) {
    _renderNoLump('no-figures');
    return { bpAmount: 0, bpPNum: 0, bpIsEstimate: false, bpIncluded, state: 'no-figures', missing: 0 };
  }

  // No usable hourly-rate pair: the London arrears alone are a sliver and must
  // not pose as the lump. No total; the card says what it needs (invariant 1).
  // Two ways in, so two sentences: a rate MISSING (CES 2025/26's unrecorded old rate, untyped), or both
  // typed with the new one not higher (a typo or swapped boxes) — hence the guard on `hasRate`, not on
  // presence, else the London part alone is priced as the lump.
  if (!est) {
    const _state = oldRate > 0 && newRate > 0 ? 'rate-order' : 'needs-rate';
    // The story says what to do ("Fill in both hourly rates below…", "Check the two hourly rates below…"); the notice
    // says only what it does not — why no figure shows, so the instruction is not said twice.
    _renderNoLump(_state, _state === 'rate-order'
      ? 'ℹ️ No figure yet: the new rate must be higher than the old one, and the London Allowance part alone would leave out most of your lump sum.'
      : 'ℹ️ No figure yet: the London Allowance part alone would leave out most of your lump sum.');
    return { bpAmount: 0, bpPNum: 0, bpIsEstimate: false, bpIncluded, state: _state, missing: 0 };
  }

  const grandTotal = est.total;
  // A member who started after the whole window owes nothing and is owed nothing: say THAT, and never "your …
  // payslip" or "yet" — they had no such payslip, and nothing is coming.
  /** @type {'computed'|'joined-after'|'empty-window'} */
  const state = grandTotal > 0 ? 'computed' : est.inWindow > 0 && est.employed === 0 ? 'joined-after' : 'empty-window';
  _noLedger();
  if (grandTotal > 0) {
    _story('computed');
    totalEl.style.display  = 'block';
    totalAmtEl.textContent = fmt(grandTotal);
    if (totalQEl) totalQEl.hidden = false;
    if (labelEl) labelEl.textContent = bpP ? `Lump sum · Paid ${fdShort(bpP.payday)}` : 'Lump sum on one payslip';
    totalBasEl.textContent = _computedBasis(est, _allLocked, { oldRate, newRate, oldLondon, newLondon, hasLondon });
    _showPaidIn(_periodDisplay);
    noticeEl.hidden = false;
    // The tile already names the payslip — the notice carries the tax fact, in the past tense once that payslip
    // may be in hand (its cut-off — `_lumpTaxLine`).
    if (bpP) noticeEl.innerHTML = _lumpTaxLine(bpP);
    else setStatus(noticeEl, '⚠️ Choose the payslip the lump sum lands on, above, to see how it is taxed.');
    if (est.missing.length) {
      // ITS OWN PARAGRAPH: how the lump is TAXED and which payslips are MISSING HOURS (the only actionable
      // sentence on the card) are unrelated facts, so two blocks, action last. The plural agreement is per
      // clause, so a single missing payslip does not read as a list of one.
      const _many = est.missing.length > 1;
      noticeEl.innerHTML += `<span class="bp-notice-sep">No hours are saved for ${fdList(est.missing)} — ${_many ? 'those payslips were' : 'that payslip was'} counted at the basic-rate arrears only, so any overtime or weekend arrears ${_many ? 'they' : 'it'} carried are missing. Fill ${_many ? 'them' : 'it'} in on the calculator for the full figure.</span>`;
    }
    rowsEl.innerHTML = est.rows.map(_rowHtml).join('');
    breakdownBtn.style.display = 'flex';
    // If the panel is open, re-fit its inline max-height to the fresh rows.
    if (rowsEl.classList.contains('open')) rowsEl.style.maxHeight = `${rowsEl.scrollHeight}px`;
  } else {
    _story(state);
    totalEl.style.display = 'none';
    // An award not decided yet takes its paid-in payslip from TODAY, so in April the window is empty BECAUSE of it:
    // hidden here, the one control that corrects it was gone, and the card stayed at nothing all year.
    _showPaidIn(state === 'empty-window' ? _periodDisplay : 'none');
    // Explain the empty state in the visible notice element: the award window itself is empty (e.g. the paid-in
    // payslip is at/before April).
    noticeEl.hidden = false;
    setStatus(noticeEl, state === 'joined-after'
      ? 'ℹ️ You started after the period this award covers, so there is nothing to backdate for you.'
      : 'ℹ️ Nothing to backdate yet — there are no paid payslips between April and the payslip the lump sum lands on.');
    rowsEl.innerHTML = '';
    _resetBreakdown(rowsEl, breakdownBtn);
  }

  // A corrupt saved period was excluded, so the lump above may be too low — say so (no-silent-caps).
  // noticeEl is already visible in both branches above, so append to it.
  const _sk = est.skipped.length;
  if (_sk) {
    noticeEl.hidden = false;
    noticeEl.innerHTML += `<span class="pay-skip-warn"><span aria-hidden="true">⚠️</span> Couldn’t read ${_sk} saved payslip${_sk > 1 ? 's' : ''} (${est.skipped.map(fdShort).join(', ')}), so this total may be too low. ${skippedAdvice({ unread: est.unread, damaged: _sk - est.unread }, { where: ' on the calculator' }).replace(/^o/, 'O')}, then check again.</span>`;
  }

  // Surface a CORRUPT saved-CARD-state reset (Finding #7) until the member changes the card — shared
  // helper, also called on the early-return paths above.
  _surfaceCorruptReset(noticeEl, awardTy?.label);

  const newBpPNum   = (grandTotal > 0 && bpPNum > 0) ? bpPNum : 0;
  const newBpAmt    = newBpPNum > 0 ? grandTotal    : 0;
  // bpIsEstimate (`_lumpIsEstimate`) — the result card must say "estimated" wherever it surfaces this figure.
  // `missing` — the payslips the card names as counted at basic-rate arrears; the banner's "fill in your hours"
  // shows only beside them (C11).
  return { bpAmount: newBpAmt, bpPNum: newBpPNum, bpIsEstimate: _lumpIsEstimate(awardTy), bpIncluded, state,
           missing: grandTotal > 0 ? est.missing.length : 0 };
}

// ── THE CARD'S STATE, AS THE TAKE-HOME READS IT ──────────────────────────────────────────────


/** What calculate() prices from this card — set only by `_applyBpState`. The lump's premium share is not
 *  returned at all: nothing may consume it, because back pay is not fed into HPP (invariant 5). `state` is what
 *  the card shows (BpCardState) and `missing` how many payslips it names as counted at basic-rate arrears.
 *  @type {{ amount: number, pNum: number, isEstimate: boolean, included: boolean, fromPayslip: boolean,
 *           state: BpCardState, missing: number }} */
const _bp = { amount: 0, pNum: 0, isEstimate: false, included: false, fromPayslip: false, state: 'no-figures', missing: 0 };
/** @type {() => void} */ let _onBpChange = () => {};

/** The card's state as the result card reads it (a copy). @returns {typeof _bp} */
export function bpState() { return { ..._bp }; }

/** The coordinator's re-price, run whenever the card's state changes. @param {() => void} fn */
export function onBackPayChange(fn) { _onBpChange = fn; }

/** Adopt what calcBackPay()/prefillBackPay() return, and re-price only if it changed. The amount
 *  source is read off the card's own radio once the card has settled it — calcBackPay can put a manual
 *  pick back to compute — and is part of the state, because a typed lump can equal the worked-out one
 *  to the penny and the banner's note must still follow the switch.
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

// Last values auto-filled into the New rate/London boxes, so applyBpRisePct can tell a still-auto
// value (safe to refresh) from one the member has hand-corrected (must not clobber).
let _bpAutoNewR = '', _bpAutoNewL = '';
/** "Pay rise %" shortcut: with a percentage entered, fill New rate/London from Old × (1 + %). A
 *  convenience only — the New boxes stay editable, and a blank % keeps them fully manual. Re-runs
 *  whenever the % or either Old figure changes. */
export function applyBpRisePct() {
  const pct = pctVal('bpRisePct');
  if (pct > 0) {
    const newREl = /** @type {HTMLInputElement} */ (document.getElementById('newRateInput'));
    const newLEl = /** @type {HTMLInputElement} */ (document.getElementById('newLondon'));
    const newR = raiseByPercent(numVal('oldRate'),   pct);
    const newL = raiseByPercent(numVal('oldLondon'), pct);
    // Only a New box that is blank or still holds our last auto value — never a hand-corrected one.
    if (newR && (newREl.value === '' || newREl.value === _bpAutoNewR)) { newREl.value = newR.toFixed(2); _bpAutoNewR = newREl.value; }
    if (newL && (newLEl.value === '' || newLEl.value === _bpAutoNewL)) { newLEl.value = newL.toFixed(2); _bpAutoNewL = newLEl.value; }
  }
  runCalcBackPay();
}

/** Prefill + recompute the card for the selected award year: on card open, and on a period change
 *  through syncBackPayForViewedYear (so switching tax years re-prefills the rates). */
export function refreshBackPayCard() {
  _applyBpState(prefillBackPay());
  applyBpRisePct();
}

/** Sync the card to the VIEWED award year: restore that year's own saved blob, or — with none —
 *  prefill its default (compute for the current award, enter-from-payslip for a prior one). Runs at
 *  init AND on every period change, so the banner and the take-home follow the payslip on screen;
 *  per-year keys (bpKey(ty)) load each year's state rather than resetting its tick.
 *  A saved card storage would not READ is neither: nothing is prefilled or saved, and false tells the
 *  coordinator to put the page into its unread state (paycalc-unread.js), whose Try again syncs afresh.
 *  @returns {boolean} false when this year's saved card could not be read */
export function syncBackPayForViewedYear() {
  const restored = restoreBpState();
  if (restored === 'unread') return false;
  if (!restored) { refreshBackPayCard(); return true; }
  // Re-seed the "these New values came from the %" markers, so a restored box the member corrected
  // by hand is never re-filled by applyBpRisePct.
  // Read with `numVal`, as applyBpRisePct reads the same boxes: `parseFloat` reads "1,234.56" as 1, so a
  // New box still holding the auto-filled figure would be taken for one corrected by hand.
  const _rv = /** @param {string} id */ id => /** @type {HTMLInputElement|null} */ (document.getElementById(id))?.value ?? '';
  const _pct = pctVal('bpRisePct');
  if (_pct > 0) {
    const dR = raiseByPercent(numVal('oldRate')   || 0, _pct);
    const dL = raiseByPercent(numVal('oldLondon') || 0, _pct);
    if (dR && _rv('newRateInput') === dR.toFixed(2)) _bpAutoNewR = _rv('newRateInput');
    if (dL && _rv('newLondon')    === dL.toFixed(2)) _bpAutoNewL = _rv('newLondon');
  }
  runCalcBackPay();
  return true;
}
