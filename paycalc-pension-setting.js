// @ts-check
/**
 * paycalc-pension-setting.js — the member's PENSION SETTING on this device, and the pension controls in Settings.
 *
 * Owns: the opt-out timeline as storage holds it, what a payslip's pension starts from (the scheme's figure, a joiner's
 * share of it, or nothing while out of the scheme), the £ box's lock, and the two controls that date being out.
 * Does NOT own: the timeline's rules (paycalc-pension.js, pure), the figures (paycalc-calc.js → PENSION_STEPS), or the
 * rest of Settings (paycalc-settings.js, which imports this: never import it here, import-graph.test.mjs holds that).
 */

import { GRADES, taxYearForPeriod, getPensionForPeriod } from './paycalc-calc.js';
import { getPeriods, currentPeriodNum, periodByNum, viewedPeriod, todaysPeriodNum, visiblePeriods, appendPayslipOptions, offerRecordedPayslip } from './paycalc-periods.js';
import { SK, periodKey, readSavedPeriod } from './paycalc-migrations.js';
import { getGradeSetting, gradeDaysFor, getProRateFactor } from './paycalc-grade-setting.js';
import { lsGetChecked } from './ls.js';
import { paySetVerified } from './paycalc-store.js';
import { fdShort, moneyFieldText } from './paycalc-format.js';
import { parsePensionTimeline, serialisePensionTimeline, isOptedOutAt, optOutStartsAt, migrateLegacyOptOut, optOutStartRefusedBy } from './paycalc-pension.js';
/** @typedef {import('./paycalc-periods.js').Period} Period */

/** The one tax year the retired opt-out flag can have been set in: NAMED, not today's, or a device first running this
 *  after a rollover would put a deduction back on every payslip of it out of the scheme. */
const LEGACY_OPT_OUT_YEAR = '2026/27';

/**
 * What the two stored keys say: the timeline or, where none was EVER stored (an emptied one stays empty), the retired
 * flag's spell from that year's first payslip (migrateLegacyOptOut says why).
 * @param {string|null} raw @param {string|null} legacy @returns {import('./paycalc-pension.js').PensionChange[]}
 */
export function timelineFrom(raw, legacy) {
  if (raw !== null || legacy !== '1') return parsePensionTimeline(raw);
  const first = getPeriods().find(/** @param {Period|null|undefined} x */ x => taxYearForPeriod(x)?.label === LEGACY_OPT_OUT_YEAR);
  return migrateLegacyOptOut(true, first?.num ?? null);
}

/** The last timeline READ. @type {import('./paycalc-pension.js').PensionChange[]} */
let _lastTimeline = [];

/** The pension timeline, read fresh: a stale copy makes a Settings save and the next recompute disagree. A read storage
 *  REFUSES part-way through a visit gives the last one read, never "contributing", which would take a pension off an
 *  opted-out member's pay unseen. @returns {import('./paycalc-pension.js').PensionChange[]} */
export function getPensionTimeline() {
  const tl = lsGetChecked(SK.pensionTimeline);
  const legacy = tl.ok && tl.value === null ? lsGetChecked(SK.pensionOptOut) : tl;
  if (tl.ok && legacy.ok) _lastTimeline = timelineFrom(tl.value, legacy.value);
  return _lastTimeline;
}

/** @param {import('./paycalc-pension.js').PensionChange[]} timeline @returns {boolean} whether it read back */
export function savePensionTimeline(timeline) {
  return paySetVerified(SK.pensionTimeline, serialisePensionTimeline(timeline));
}

/**
 * Was this member OUT of the pension scheme ON THIS PAYSLIP? Period-aware (paycalc-pension.js says why). No period in
 * hand answers CONTRIBUTING, which changes no stored figure.
 * @param {Period|null|undefined} [pObj] @returns {boolean}
 */
export function isPensionOptedOut(pObj) {
  return isOptedOutAt(getPensionTimeline(), pObj?.num ?? null);
}

/** Lock the amount field at £0.00 while out of the scheme. Disabled rather than hidden: it still answers "what came off
 *  my pay?". For the VIEWED period, so a payslip from before the member left stays editable with its real figure.
 *  @param {Period|null|undefined} [pObj] */
export function applyPensionOptOutUI(pObj) {
  const out = isPensionOptedOut(pObj);
  const amt = /** @type {HTMLInputElement|null} */ (document.getElementById('pensionAmt'));
  if (amt) {
    amt.disabled = out;
    if (out) amt.value = '0.00';
  }
  document.getElementById('pensionAmt')?.closest('.pfx')?.classList.toggle('is-disabled', out);
  // A CES payslip starts at the CEA figure (no CES pension line is on record, VAL-PAY-007), and SAYS so — except
  // inside an opt-out spell, locked at £0.00.
  const cesNote = document.getElementById('pensionCesNote');
  if (cesNote) cesNote.hidden = out || !pObj || !gradeDaysFor(pObj).some(x => x.grade === 'ces');
}

/**
 * Build the "not in the scheme from which payslip?" control. It shows the payslip already ON RECORD, not today's:
 * defaulting to the current one invites an accidental correction that silently moves months of pension.
 * @param {import('./paycalc-pension.js').PensionChange[]} timeline
 */
export function buildPensionFromSelect(timeline) {
  const sel = /** @type {HTMLSelectElement|null} */ (document.getElementById('pensionOptOutFrom'));
  const field = document.getElementById('pensionOptOutField');
  if (!sel) return;
  sel.innerHTML = '';
  appendPayslipOptions(sel, visiblePeriods());
  // WHAT THE SELECT IS SET TO IS WHAT `saveSettings` ACTS ON: ticked, where the spell begins; UNTICKED, the payslip on
  // screen, which dates the rejoin (the spell's own start would erase the spell). `currentPeriodNum()` is 0 at boot,
  // so fall through to today's: a value no option carries selects nothing.
  const checked = /** @type {HTMLInputElement|null} */ (document.getElementById('pensionOptOutCheck'))?.checked;
  const start   = checked ? optOutStartsAt(timeline) : null;
  offerRecordedPayslip(sel, start);
  sel.value = String(start ?? (currentPeriodNum() || todaysPeriodNum()));
  // Shown only while out of the scheme: a rejoin is dated by the payslip on screen, not this control.
  field?.classList.toggle('hidden', !checked);
}

/**
 * Payslip `p`'s DEFAULT pension, TO THE PENNY: the scheme default × the joining-period pro-rate. The ONE statement of
 * that rule, for the field and for a saved payslip with no figure of its own (paycalc-hpp-reads.js →
 * `savedPeriodPension`). ROUNDED HERE, not by each reader: a fraction of a penny crosses the whole-pound floor on
 * taxable pay and becomes 20p of tax.
 * @param {Period|null|undefined} p @param {number} [factor] getProRateFactor(p), unless the caller holds it
 * @returns {number}
 */
export function joinerDefaultPension(p, factor = getProRateFactor(p)) {
  return parseFloat(((parseFloat(String(getPensionDefault(p))) || 0) * factor).toFixed(2));
}

/**
 * This period's DEFAULT pension, as every comparison and write of it reads it. No period → the bare current default.
 * @param {Period|null|undefined} [p] @returns {number}
 */
export function periodDefaultPension(p) {
  return p ? joinerDefaultPension(p) : (parseFloat(String(getPensionDefault())) || 0);
}

/**
 * Wire the pension card's two controls — the "not in the scheme" tick and the payslip it starts from.
 *
 * ORDER MATTERS in the tick handler: the date control is BUILT before the save, which reads it, so a first tick has a
 * payslip to date itself from and an UN-tick is dated to the payslip on screen.
 *
 * COULD NOT READ IS NOT "NO FIGURE OF ITS OWN" (paycalc-unread.js rule 1). Where storage refuses the payslip's own
 * figure, neither control paints or saves, or the scheme default would be stored over it. The page goes unread instead.
 *
 * @param {{ autosave: () => void, unread?: () => void, saveSettings: () => boolean, say: (fb: HTMLElement, line: string) => void }} deps  `autosave` — the coordinator's
 *   persist-and-reprice (only the pension field, and only into a payslip that already has readable entries);
 *   `unread` — its "this payslip could not be read"; `saveSettings` and `say` — the Settings card's save and its line.
 */
export function wirePensionControls({ autosave, unread = () => {}, saveSettings, say }) {
  const _viewed = () => viewedPeriod();
  const _amt = () => /** @type {HTMLInputElement|null} */ (document.getElementById('pensionAmt'));

  // THE PAYSLIP'S OWN FIGURE SURVIVES BOTH CONTROLS. An UNLOCKED field shows its stored pension, never the scheme
  // default; a LOCKED one leaves it dormant behind £0.00. CHECKED: `unread` is never "no figure of its own".
  const _own = (/** @type {Period|undefined} */ p) => {
    const read = p ? readSavedPeriod(p.num) : null;
    return { unread: !!read?.unread, own: read?.data?.pension ?? null };
  };
  const _repaint = (/** @type {number|null} */ own, /** @type {Period|undefined} */ p) => {
    const amt = _amt();
    if (!amt || amt.disabled) return;
    amt.value = moneyFieldText(own ?? periodDefaultPension(p));
  };
  // Behind a locked £0.00 the payslip's own figure is put back after the save, so it lies dormant rather than lost.
  const _persist = (/** @type {number|null} */ own, /** @type {Period|undefined} */ p) => {
    const dormant = _amt()?.disabled ? own : null;
    autosave();
    if (dormant != null) keepSavedPension(/** @type {Period} */ (p).num, dormant);   // a figure was read from `p`, so there is one
  };
  /** Repaint and save the payslip on screen — or neither, where its own figure is unread and the box UNLOCKED. A LOCKED
   *  box paints nothing, so a tick goes on to the save, whose own checked read says "Not saved" and keeps Retry.
   *  @param {Period|undefined} p */
  const _settle = (p) => {
    const saved = _own(p);
    if (saved.unread && !_amt()?.disabled) { unread(); return; }
    _repaint(saved.own, p);
    _persist(saved.own, p);
  };

  document.getElementById('pensionOptOutCheck')?.addEventListener('change', () => {
    buildPensionFromSelect(getPensionTimeline());
    const was = serialisePensionTimeline(getPensionTimeline()), kept = saveSettings(), tl = getPensionTimeline(), fb = document.getElementById('settingsSaveFeedback');
    const box = /** @type {HTMLInputElement|null} */ (document.getElementById('pensionOptOutCheck'));
    // The tick is about NOW. Made on a payslip before a rejoin on record, it reaches only as far as that rejoin, and changes
    // nothing where that payslip was outside the scheme already. So it goes back, and the card says what was recorded.
    const back = kept && box?.checked && optOutStartsAt(tl) == null ? periodByNum(tl[tl.length - 1]?.from ?? 0) : null;
    if (box && back) {
      box.checked = false;
      const day = fdShort(back.payday), said = serialisePensionTimeline(tl) === was ? 'Not changed' : `Saved up to your ${day} payslip only`;
      if (fb) say(fb, `⚠ ${said} — you came back into the pension scheme from ${said === 'Not changed' ? `your ${day} payslip` : 'it'}. To undo that, go to that payslip and tick this there.`);
    }
    buildPensionFromSelect(tl);
    const p = _viewed();
    applyPensionOptOutUI(p);
    // Un-ticking must take the lock's £0.00 away, or the next save persists it as a real opt-out.
    _settle(p);
  });

  // Moving the boundary re-prices both sides of it. `saveSettings` MOVES the spell's start; the control is then rebuilt
  // from the record, because a start at or before an earlier rejoin is refused — and the card SAYS so, or the list
  // going back would read as a pick that took.
  const _fromSel = /** @type {HTMLSelectElement|null} */ (document.getElementById('pensionOptOutFrom'));
  let _refusedLine = '';
  _fromSel?.addEventListener('change', () => {
    const rejoin = periodByNum(optOutStartRefusedBy(getPensionTimeline(), Number(_fromSel?.value))?.from ?? 0);
    const kept = saveSettings();
    buildPensionFromSelect(getPensionTimeline());
    const fb = document.getElementById('settingsSaveFeedback');
    if (fb && kept && rejoin) {
      _refusedLine = `⚠ Not changed — you rejoined the pension scheme from your ${fdShort(rejoin.payday)} payslip, so being out of it again has to start on a later payslip.`;
      say(fb, _refusedLine);
    } else if (fb && _refusedLine && fb.textContent === _refusedLine) fb.textContent = '';
    const p = _viewed();
    applyPensionOptOutUI(p);
    _settle(p);
  });
}

/**
 * Put a payslip's own saved pension back after a write that replaced it. Only into a payslip that can be read.
 * @param {number} pNum @param {number} pension
 */
function keepSavedPension(pNum, pension) {
  const { data } = readSavedPeriod(pNum);
  if (!data || typeof data !== 'object' || data.pension === pension) return;
  if (!paySetVerified(periodKey(pNum), JSON.stringify({ ...data, pension }))) console.warn('[paycalc] a payslip\'s own pension could not be put back — period ' + pNum);
}

/**
 * Full-period pension default for the grade worked, on that payday.
 *
 * THE OPT-OUT IS APPLIED HERE for the field and calculate(); `savedPeriodPension` (paycalc-hpp-reads.js) asks it of a saved payslip.
 * It changes the DEFAULT, never a stored figure, and only from the payslip the member named onwards.
 * @param {Period|null|undefined} [pObj]
 */
export function getPensionDefault(pObj) {
  if (isPensionOptedOut(pObj)) return 0;
  // Both grades share PENSION_STEPS, so any grade the payslip was worked under gives the same figure.
  const g = pObj ? gradeDaysFor(pObj).find(x => x.grade)?.grade : getGradeSetting().grade;
  const grade = g && GRADES[g] ? g : 'cea';
  if (pObj?.payday) return getPensionForPeriod(grade, pObj.payday);
  return GRADES[grade]?.pension ?? '';
}
