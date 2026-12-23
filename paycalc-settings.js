// @ts-check
/**
 * paycalc-settings.js — each payslip's rate, contracted hours, the pension controls and Settings save/load.
 *
 * Owns: getEffectiveContr/getProRateFactor/getPensionDefault, the rates (settledRate, settledRateFor,
 *   awardGrade, periodRate), updateRateForPeriod, updateYtdForTaxYear, settingsKey, saveSettings,
 *   confirmSettings, setSettingsCardOpen, the header hint (paintSettingsHint), loadSettings, and wireSettingsCard — the card's place in the
 *   desktop Tab order and the setup banner's link to it.
 * Does NOT own: the grade setting and its controls (paycalc-grade-setting.js — re-exported below for
 *   the callers that read it here), the grade rules (paycalc-grade.js), period arithmetic
 *   (paycalc-periods.js), pay maths (paycalc-calc.js), roster hints (paycalc-roster-hint.js).
 * Edit here for: rates, settings persistence, rate/YTD field updates.
 * Do not edit here for: pay maths, period date maths, roster pre-fill.
 */

import { GRADES, taxYearForPeriod, calcProRateFactor, getPensionForPeriod, getRateForPeriod, isPreAwardPeriod, awardRatesFor, awardFromForYear, lastPNumOf } from './paycalc-calc.js';
import { CONFIG, getPeriods, currentPeriodNum, periodByNum, viewedPeriod, todaysPeriodNum, taxYearBegun, visiblePeriods, appendPayslipOptions, offerRecordedPayslip } from './paycalc-periods.js';
import { SK, periodKey, ytdPayKey, ytdTaxKey, pcPrefix, readSavedPeriod, parseSavedPeriod, taxYearSlug } from './paycalc-migrations.js';
import { byDays, gradeSplitLine, windowGrade } from './paycalc-grade.js';
import { awardWindow } from './paycalc-backpay-accrual.js';
import {
  getGradeSetting, gradeDaysFor, getContr, getLoggedMember,
  saveGradeSetting, loadGradeSetting, isPeriodPriced, unpricedLineFor, gradeSettingRead,
} from './paycalc-grade-setting.js';
import { lsGet, lsSet, lsSetVerified, lsGetChecked } from './ls.js';
import { paySet, paySetVerified, unreadNow } from './paycalc-store.js';
import { fdShort } from './paycalc-format.js';
import { setStatus } from './status-text.js';
import { pensionToStore } from './paycalc-form-data.js';
import { notSavedWhileUnread } from './paycalc-unread.js';
import { readWelcomeSettings, paintWelcomeDefaults, clearWelcomeLine, clearWelcomeWarning } from './paycalc-welcome.js';
import {
  parsePensionTimeline, serialisePensionTimeline, isOptedOutAt,
  withOptOutStartAt, withRejoinAt, optOutStartsAt, migrateLegacyOptOut, optOutStartRefusedBy,
} from './paycalc-pension.js';
/** @typedef {import('./paycalc-calc.js').TaxYear} TaxYear */
/** @typedef {import('./paycalc-periods.js').Period} Period */

// The grade setting lives in paycalc-grade-setting.js; these three are re-exported for the page modules
// that read them from here.
export { getLoggedMember, isPeriodPriced, unpricedLineFor };

/**
 * Effective contracted hours for the period, pro-rated if the logged-in member started mid-period.
 * @param {Period|null|undefined} p - Period object with .start and .cutoff Date properties.
 * @returns {number} Contracted hours (full or pro-rated).
 */
export function getEffectiveContr(p) {
  const base   = getContr(p);
  if (!p) return base;
  if (getLoggedMember()?.noProRate) return base;
  const factor = calcProRateFactor(getLoggedMember()?.startDate, p.start, p.cutoff);
  return factor === 1 ? base : Math.round(base * factor);
}

/** Returns the fraction of the period that the logged-in member was employed — calcProRateFactor
 *  (paycalc-calc.js) holds the formula invariant. */
/** @param {Period|null|undefined} p */
export function getProRateFactor(p) {
  if (!p) return 1;
  if (getLoggedMember()?.noProRate) return 1;
  return calcProRateFactor(getLoggedMember()?.startDate, p.start, p.cutoff);
}

/** The one tax year the retired v21.64–v21.77 opt-out flag can have been set in (see loadSettings). */
const LEGACY_OPT_OUT_YEAR = '2026/27';

/** The member's pension-status timeline, read fresh (it is small, and a stale copy is how a
 *  Settings save and the next recompute disagree). @returns {import('./paycalc-pension.js').PensionChange[]} */
function getPensionTimeline() {
  return parsePensionTimeline(lsGet(SK.pensionTimeline));
}

/** @param {import('./paycalc-pension.js').PensionChange[]} timeline @returns {boolean} whether it read back */
function savePensionTimeline(timeline) {
  return paySetVerified(SK.pensionTimeline, serialisePensionTimeline(timeline));
}

/**
 * Was this member OUT of the pension scheme ON THIS PAYSLIP (opted out / withdrawn from the RPS)?
 * PERIOD-AWARE, which is the whole point (paycalc-pension.js): a bare boolean made the default £0 for every
 * payslip ever, rewriting history (£115.92 onto one 2025/26 take-home). No period in hand answers
 * CONTRIBUTING — the answer that changes no stored figure.
 *
 * @param {Period|null|undefined} [pObj] @returns {boolean}
 */
export function isPensionOptedOut(pObj) {
  return isOptedOutAt(getPensionTimeline(), pObj?.num ?? null);
}

/** Reflect the out-of-scheme choice in the amount field: an amount nobody pays is not editable.
 *  Disabled rather than hidden — the figure still answers "what came off my pay?", as nil.
 *  Takes the VIEWED period: the lock follows the timeline, so a payslip from before the member left
 *  the scheme stays editable and keeps its real figure.
 *  @param {Period|null|undefined} [pObj] */
export function applyPensionOptOutUI(pObj) {
  const out = isPensionOptedOut(pObj);
  const amt = /** @type {HTMLInputElement|null} */ (document.getElementById('pensionAmt'));
  if (amt) {
    amt.disabled = out;
    if (out) amt.value = '0.00';
  }
  document.getElementById('pensionAmt')?.closest('.pfx')?.classList.toggle('is-disabled', out);
  // A payslip worked as a CES starts at the CEA figure (no CES pension line is on record,
  // VAL-PAY-007), and SAYS so beside the box — except inside an opt-out spell, locked at £0.00.
  const cesNote = document.getElementById('pensionCesNote');
  if (cesNote) cesNote.hidden = out || !pObj || !gradeDaysFor(pObj).some(x => x.grade === 'ces');
}

/**
 * Build (and set) the "not in the scheme from which payslip?" control — the same shape as the student-loan
 * cutover select below it (one option per visible payslip, grouped by tax year, date first).
 *
 * WHAT IT IS SET TO MATTERS. Re-opening Settings shows the payslip already ON RECORD, not today's: defaulting
 * back to the current payslip invites an accidental correction that silently moves months of pension. Only a
 * member who has never recorded a change gets today's payslip.
 *
 * @param {import('./paycalc-pension.js').PensionChange[]} timeline
 */
export function buildPensionFromSelect(timeline) {
  const sel = /** @type {HTMLSelectElement|null} */ (document.getElementById('pensionOptOutFrom'));
  const field = document.getElementById('pensionOptOutField');
  if (!sel) return;
  sel.innerHTML = '';
  appendPayslipOptions(sel, visiblePeriods());
  // WHAT THE SELECT IS SET TO IS WHAT `saveSettings` ACTS ON: while TICKED it names where the spell begins;
  // while UNTICKED, the payslip on screen — how the hint records a rejoin (set to the spell's start, every
  // untick erased the spell). `currentPeriodNum()` READS THE PERIOD SELECT, which does not exist yet at boot
  // (it returns 0), so fall through to today's payslip: a select set to a value no option carries selects
  // nothing.
  const checked = /** @type {HTMLInputElement|null} */ (document.getElementById('pensionOptOutCheck'))?.checked;
  const start   = checked ? optOutStartsAt(timeline) : null;
  offerRecordedPayslip(sel, start);
  sel.value = String(start ?? (currentPeriodNum() || todaysPeriodNum()));
  // Shown only while out of the scheme: its question has no answer once back in (a rejoin is dated
  // by the payslip on screen, not this control).
  field?.classList.toggle('hidden', !checked);
}

/**
 * Payslip `p`'s DEFAULT pension, TO THE PENNY: the period-aware scheme default (PENSION_STEPS via
 * getPensionDefault) × the joining-period pro-rate, rounded as the pension box shows it. The ONE statement
 * of that rule — the field's figure below is it, and a saved payslip with no figure of its own is priced on it
 * (paycalc-hpp-reads.js → `savedPeriodPension`, which passes the factor it already holds). ROUNDED HERE, not by
 * each reader: the year so far priced a joining payslip on the unrounded product, a fraction of a penny from
 * the result card's — which the whole-pound floor on taxable pay turns into 20p of tax.
 * @param {Period|null|undefined} p @param {number} [factor] getProRateFactor(p), unless the caller holds it
 * @returns {number}
 */
export function joinerDefaultPension(p, factor = getProRateFactor(p)) {
  return parseFloat(((parseFloat(String(getPensionDefault(p))) || 0) * factor).toFixed(2));
}

/**
 * This period's DEFAULT pension as the £ number the field would show: `joinerDefaultPension`.
 * The ONE source for every comparison/write of it. No period → the bare current default.
 * @param {Period|null|undefined} [p] @returns {number}
 */
export function periodDefaultPension(p) {
  return p ? joinerDefaultPension(p) : (parseFloat(String(getPensionDefault())) || 0);
}

/**
 * Wire the pension card's two controls — the "not in the scheme" tick and the payslip it starts from. The
 * coordinator injects only what it alone knows.
 *
 * ORDER MATTERS in the tick handler. The date control is BUILT before the save, so a first tick has a payslip
 * to date itself from (`saveSettings` reads that control), and an UN-tick is dated to the payslip on screen
 * rather than the spell's own start, which would turn every rejoin into an erasure.
 *
 * COULD NOT READ IS NOT "NO FIGURE OF ITS OWN" (paycalc-unread.js rule 1). Where storage refuses the read of
 * the payslip's own figure, neither control paints or saves — else the scheme default painted in the box was
 * stored as `null` over the payslip's dormant figure by the next save. The page goes unread instead
 * (`unread`), and its Try again reloads the payslip.
 *
 * @param {{ autosave: () => void, unread?: () => void }} deps  `autosave` — the coordinator's
 *   persist-and-reprice; it owns what is saved (only the pension field, and only into a payslip that
 *   already has readable entries). `unread` — the coordinator's "this payslip could not be read".
 */
export function wirePensionControls({ autosave, unread = () => {} }) {
  const _viewed = () => viewedPeriod();
  const _amt = () => /** @type {HTMLInputElement|null} */ (document.getElementById('pensionAmt'));

  // THE PAYSLIP'S OWN FIGURE SURVIVES BOTH CONTROLS. An UNLOCKED field shows a payslip's stored pension, as
  // loadPeriodData would — never the scheme default — and a LOCKED one leaves it dormant behind the lock's
  // £0.00, which every surface prices at £0. A CHECKED read: `unread` when storage refused it, which is never
  // "no figure of its own".
  const _own = (/** @type {Period|undefined} */ p) => {
    const read = p ? readSavedPeriod(p.num) : null;
    return { unread: !!read?.unread, own: read?.data?.pension ?? null };
  };
  const _repaint = (/** @type {number|null} */ own, /** @type {Period|undefined} */ p) => {
    const amt = _amt();
    if (!amt || amt.disabled) return;
    amt.value = own != null ? String(own) : periodDefaultPension(p).toFixed(2);
  };
  // `autosave` persists the field and re-prices. Behind a locked £0.00 the payslip's own figure is
  // kept by the round trip (`readFormData`'s `savedPension`) and put back here too, so it lies
  // dormant rather than lost whatever save this module is handed.
  const _persist = (/** @type {number|null} */ own, /** @type {Period|undefined} */ p) => {
    const dormant = _amt()?.disabled ? own : null;
    autosave();
    if (dormant != null) keepSavedPension(/** @type {Period} */ (p).num, dormant);   // a figure was read from `p`, so there is one
  };
  /** Repaint and save the payslip on screen, or — its own figure unread on an UNLOCKED box — neither. A LOCKED
   *  box paints nothing, so a tick goes on to the save, whose own checked read says "Not saved" and keeps Retry
   *  (e2e/paycalc-saving.spec.js); only an unlocked box was painted with the default and saved over. @param {Period|undefined} p */
  const _settle = (p) => {
    const saved = _own(p);
    if (saved.unread && !_amt()?.disabled) { unread(); return; }
    _repaint(saved.own, p);
    _persist(saved.own, p);
  };

  document.getElementById('pensionOptOutCheck')?.addEventListener('change', () => {
    buildPensionFromSelect(getPensionTimeline());
    saveSettings();
    buildPensionFromSelect(getPensionTimeline());
    const p = _viewed();
    applyPensionOptOutUI(p);
    // Un-ticking must take the lock's £0.00 away, or the next save persists it as a real opt-out.
    _settle(p);
  });

  // Moving the boundary re-prices both sides of it, so the field, the lock and the estimate are all
  // repainted. `saveSettings` MOVES the spell's start rather than recording a second change (a later pick
  // would be swallowed by the earlier change in front of it). The control is then rebuilt from the record: a
  // start moved at or before an earlier rejoin is refused (`withOptOutStartAt`), and the select must not go
  // on naming it — and the card SAYS so: the list going back with no word read as a pick that took.
  const _fromSel = /** @type {HTMLSelectElement|null} */ (document.getElementById('pensionOptOutFrom'));
  let _refusedLine = '';
  _fromSel?.addEventListener('change', () => {
    const rejoin = periodByNum(optOutStartRefusedBy(getPensionTimeline(), Number(_fromSel?.value))?.from ?? 0);
    const kept = saveSettings();
    buildPensionFromSelect(getPensionTimeline());
    const fb = document.getElementById('settingsSaveFeedback');
    if (fb && kept && rejoin) {
      _refusedLine = `⚠ Not changed — you rejoined the pension scheme from your ${fdShort(rejoin.payday)} payslip, so being out of it again has to start on a later payslip.`;
      sayOnSettingsCard(fb, _refusedLine);
    } else if (fb && _refusedLine && fb.textContent === _refusedLine) fb.textContent = '';
    const p = _viewed();
    applyPensionOptOutUI(p);
    _settle(p);
  });
}

/**
 * Put a payslip's own saved pension back after a write that replaced it (see `wirePensionControls`).
 * Only into a payslip that can be read, and only when it now holds something else.
 * @param {number} pNum @param {number} pension
 */
function keepSavedPension(pNum, pension) {
  const { data } = readSavedPeriod(pNum);
  if (!data || typeof data !== 'object' || data.pension === pension) return;
  if (!paySetVerified(periodKey(pNum), JSON.stringify({ ...data, pension }))) console.warn('[paycalc] a payslip\'s own pension could not be put back — period ' + pNum);
}

/**
 * Full-period pension default for the current grade, period-aware: pass a period object to get the correct
 * figure for that payday (handles cut-overs).
 *
 * THE OPT-OUT IS APPLIED HERE, and here only: the field default and calculate()'s fallback (via
 * `periodDefaultPension`), the HPP non-premium estimate (paycalc-hpp.js) and the year summary
 * (paycalc-year-summary.js) all ask this, so the four agree. It changes the DEFAULT, never a stored figure,
 * and only from the payslip the member named onwards.
 */
/** @param {Period|null|undefined} [pObj] */
export function getPensionDefault(pObj) {
  if (isPensionOptedOut(pObj)) return 0;
  // Both grades share PENSION_STEPS, so any grade the payslip was worked under gives the same figure.
  const g = pObj ? gradeDaysFor(pObj).find(x => x.grade)?.grade : getGradeSetting().grade;
  const grade = g && GRADES[g] ? g : 'cea';
  if (pObj?.payday) return getPensionForPeriod(grade, pObj.payday);
  return GRADES[grade]?.pension ?? '';
}

// ── PER-TAX-YEAR RATE ─────────────────────────────────────────────────────────
// Derived, never stored (invariant 8): the year's settled award rate, else the grade default. A
// legacy `rate`/`rates` key left on a device is never read.
/**
 * The settled (post-award) hourly rate a GRADE is paid in a tax year (pure — no DOM): AWARD_RATES'
 * figure for the year, else the grade default. The rate is FIXED BY GRADE and never stored
 * (invariant 8). The mid-year pre/post-rise step is applied per period by getRateForPeriod.
 * @param {string} grade - 'cea' | 'ces'
 * @param {TaxYear} ty
 * @returns {number}
 */
export function settledRate(grade, ty) {
  const award = awardRatesFor(grade, ty.label);
  return (award && award.rate != null ? award.rate : 0)
      || (GRADES[grade] ? GRADES[grade].rate : GRADES.cea.rate);
}

/**
 * A PAYSLIP's settled rate: each grade it was worked under at its settled rate for the year,
 * weighted by its days (paycalc-grade.js → byDays). Use it wherever every period of a year is priced
 * at the settled rate — the Holiday Pay Premium estimate, which does that on purpose (paycalc.md).
 * null for a payslip with a day under a role that has no rates — never CEA's rate in its place
 * (invariant 13): the caller leaves that payslip out.
 * @param {Period|null|undefined} p
 * @param {TaxYear} [ty] - p's tax year (derived when omitted)
 * @returns {number|null}
 */
export function settledRateFor(p, ty = taxYearForPeriod(p)) {
  return byDays(gradeDaysFor(p), g => settledRate(g, ty));
}

/**
 * The grade an award's backdated months were worked under (paycalc-grade.js → windowGrade). The card
 * prices ONE grade's old and new rates, and it must be the grade of the months the award covers, not
 * the grade of the payslip on screen: a member promoted after an award was paid is owed that award at
 * the grade they held while they earned it. The window is the payslips calcBackPay accrues — the
 * award year's, from its April one, before the payslip that carried the award, up to today. With no
 * such payslip yet, the payslip on screen decides; with nobody to ask, CEA (gradeDaysFor).
 *
 * A window that SPANS a change of grade is priced at the grade held at its end, and logged: no
 * member's dates produce one today, and paycalc-grade-wiring.test.mjs fails the commit that would.
 * null when neither the window nor the payslip on screen was worked under a grade with rates — a
 * manager's award is not this calculator's to price, so the card refuses (invariant 13).
 * @param {TaxYear} awardTy
 * @returns {string|null} 'cea' | 'ces' | null
 */
export function awardGrade(awardTy) {
  if (awardTy) {
    // The window calcBackPay accrues (awardWindow), capped at today's payslip.
    const parts = awardWindow(getPeriods(), awardTy, { capNum: todaysPeriodNum() })
      .flatMap(/** @param {Period|null|undefined} p */ p => gradeDaysFor(p));
    const { grade, mixed } = windowGrade(parts);
    if (mixed) console.warn('[PayCalc] back pay: the ' + awardTy.label + ' award window spans a change of grade — priced at the later one');
    if (grade) return grade;
  }
  const onScreen = periodByNum(currentPeriodNum() || todaysPeriodNum());
  return gradeDaysFor(onScreen).find(x => x.grade)?.grade ?? null;
}

/**
 * The hourly rate a payslip was PAID at, and whether that is the rate before its tax year's pay
 * award: a payslip paid before the award's mid-year date was paid the earlier rate (2025/26 payslips
 * before 24 Oct 2025 at £20.06, not the settled £20.74), every other one the year's settled rate.
 * ONE answer for the rate field, the Settings card's collapsed summary and calculate(), so a summary
 * can never quote the new rate over a payslip priced at the old one.
 *
 * A payslip worked under two grades is each grade's rate weighted by its days, UNROUNDED: 7 days
 * as a CEA and 21 as a CES in 2026/27 is £22.3225, so 140 contracted hours come to the £3,125.15
 * that 35 hours at £21.49 and 105 at £22.60 do (paycalc-grade.js). The field shows it to the penny;
 * calculate() uses this figure, never the field's rounding. A payslip with a day under a role that
 * has no rates has NO rate (null) — never CEA's in its place (invariant 13).
 * @param {TaxYear} ty - the period's tax year
 * @param {Period|null|undefined} [p] - the period (omitted → the settled rate of a chosen grade, else CEA's)
 * @returns {{ rate: number|null, preAward: boolean }}
 */
export function periodRate(ty, p) {
  if (!p) {
    const g = getGradeSetting().grade;
    return { rate: settledRate(GRADES[g] ? g : 'cea', ty), preAward: false };
  }
  const parts = gradeDaysFor(p);
  const rate  = byDays(parts, g => getRateForPeriod(p, g, ty.label, settledRate(g, ty)));
  const preAward = rate != null && parts.some(x => !!x.grade && isPreAwardPeriod(p, x.grade, ty.label));
  return { rate, preAward };
}

/**
 * The Settings card's collapsed summary for a payslip: "✓ 2026/27 — £21.49/hr", with "· pre-rise" on
 * a payslip paid before its year's award — or, for a payslip that cannot be priced, no rate at all.
 * ONE writer for the coordinator's summary and confirmSettings', so the two cannot disagree.
 * @param {TaxYear} ty @param {Period|null|undefined} [p] @returns {string}
 */
export function settingsSummary(ty, p) {
  const { rate, preAward } = periodRate(ty, p);
  return rate == null ? `✓ ${ty.label} — no rate for this payslip`
    : `✓ ${ty.label} — £${rate.toFixed(2)}/hr${preAward ? ' · pre-rise' : ''}`;
}

/**
 * Load the rate for the given period into the hourly rate field — `periodRate`'s answer, to the
 * penny, with its label and the plain-English line under it. The field is display: calculate() asks
 * `periodRate` itself, so a payslip spanning a change of grade is priced at the unrounded blend.
 * @param {TaxYear} ty  - the period's tax year
 * @param {Period|null|undefined} [p] - the period (enables the mid-year step; omitted → settled rate only)
 */
export function updateRateForPeriod(ty, p) {
  const { rate, preAward } = periodRate(ty, p);
  const parts    = p ? gradeDaysFor(p) : [];
  const field    = /** @type {HTMLInputElement} */ (document.getElementById('hourlyRate'));
  field.value = rate == null ? '–' : rate.toFixed(2);
  // The rate is FIXED BY GRADE — ALWAYS read-only; the member never types it.
  field.readOnly = true;
  // A payslip before the year's pay rise, for a grade whose earlier rate is not on record (CES
  // 2025/26): priced at the later rate, the only figure there is, and never labelled "current rate"
  // as though that were what it paid (invariant 1).
  const from      = awardFromForYear(ty.label);
  const preUnknown = !preAward && !!p && !!from && p.payday < from
    && parts.some(x => !!x.grade && awardRatesFor(x.grade, ty.label)?.pre == null);
  // "current rate" only where it IS the current rate: today's tax year, once its rise (if any) has been
  // paid, or a year with no rise on record (its rate carries on). A payslip of an EARLIER year paid after
  // that year's rise shows that year's post-rise rate, which is not the member's rate today.
  const _todayP = periodByNum(todaysPeriodNum());
  const _isNow  = !!_todayP && taxYearForPeriod(_todayP)?.label === ty.label && (!from || from <= new Date());
  const lbl = document.getElementById('rateYearLabel');
  if (lbl) lbl.textContent = `${ty.label} · ${rate == null ? 'no rate' : preAward ? 'pre-rise rate'
    : preUnknown || (from && !_isNow) ? 'post-rise rate' : 'current rate'}`;
  // Spell out the pre/post-rise position plainly under the field (owner: make pre vs post clear),
  // and, on a payslip that spans a change of grade, the two rates and the days behind the blend.
  const note = document.getElementById('rateStepNote');
  if (note) {
    const step = preAward && from
      ? `This payslip was paid before the ${fdShort(from)} pay rise — later payslips switch to the new rate automatically.`
      : preUnknown && from
        ? `This payslip was paid before the ${fdShort(from)} pay rise, and the rate before it isn’t on record for your grade — so this estimate uses the later rate, and your payslip will show less basic pay.`
        : !from && !ty.rateUnconfirmed && rate != null
          ? `There’s no pay rise on record for ${ty.label} yet, so this uses the rate you’re on now. It updates automatically once a rise reaches your payslip.`
          : '';
    const split = p
      ? gradeSplitLine({ parts, rateOf: g => getRateForPeriod(p, g, ty.label, settledRate(g, ty)), start: p.start, today: new Date() })
      : '';
    note.textContent = rate == null ? unpricedLineFor(p) : [step, split].filter(Boolean).join(' ');
    note.hidden = !note.textContent;
  }
}

/** The tax year whose Year to Date figures could not be read, or null: until a read works, no save
 *  writes the two boxes over what storage holds (paycalc-unread.js rule 4). @type {string|null} */
let _ytdUnreadYear = null;

/**
 * Load the stored Year to Date figures for this tax year into the Year to Date Figures card. CHECKED
 * reads (paycalc-unread.js): a read storage refused leaves both boxes blank and DISABLED, and every
 * Settings save leaves the stored figures alone, because a blank box there is not the member's — any
 * edit in Settings writes the two boxes, and it wrote that blank over the real figures.
 * @param {TaxYear} ty
 * @returns {boolean} false when either read failed — the payslip's estimate is then withheld
 */
export function updateYtdForTaxYear(ty) {
  const payEl = /** @type {HTMLInputElement} */ (document.getElementById('ytdPay'));
  const taxEl = /** @type {HTMLInputElement} */ (document.getElementById('ytdTax'));
  if (!payEl || !taxEl) return true;
  const pay = lsGetChecked(ytdPayKey(ty)), tax = lsGetChecked(ytdTaxKey(ty));
  const ok = pay.ok && tax.ok;
  _ytdUnreadYear = ok ? null : ty.label;
  payEl.disabled = taxEl.disabled = !ok;
  if (document.activeElement !== payEl) payEl.value = pay.value || '';
  if (document.activeElement !== taxEl) taxEl.value = tax.value || '';
  return ok;
}

// ── SETTINGS SAVE / LOAD ──────────────────────────────────────────────────────

/** Per-tax-year localStorage key for the "confirmed" flag. */
/** @param {TaxYear} ty */
export function settingsKey(ty) { return `${pcPrefix()}setup_${taxYearSlug(ty.label)}`; }

/** The card's line while a settings write has not read back. One sentence, shared by the autosave and Save. */
const SETTINGS_NOT_SAVED = '⚠ Not saved — this device didn\u2019t keep your settings. Try again.';
/**
 * Save's confirmation. NOTHING MOVES ON A TIMER AFTER A SAVE (23 Dec 2026): the card used to fold itself 2.5 s later, and on a
 * phone everything below it jumped ~900px as a finger came down. The welcome's save folds the card in the tap itself
 * (`foldOnSaved`); Save settings leaves it open, and the line stays until an edit or another payslip ends it.
 */
const SETTINGS_SAVED = '✓ Settings saved';

/**
 * Say a line on the Settings card as the app's one receipt (shared.css → THE RECEIPT): a ✓ line is a
 * success, every other line a warning. The line sat green whatever it said, "⚠ Not saved" included.
 * @param {HTMLElement} fb @param {string} line
 */
function sayOnSettingsCard(fb, line) {
  const ok = line.startsWith('✓');
  fb.classList.toggle('is-ok', ok);
  fb.classList.toggle('is-warn', !ok);
  setStatus(fb, line);
}

/** Empty the card's line where it says one of `lines`. @param {...string} lines */
function clearCardLine(...lines) {
  const fb = document.getElementById('settingsSaveFeedback');
  if (fb && lines.includes(fb.textContent ?? '')) fb.textContent = '';
}

/**
 * Show or withdraw the not-saved line. An edit that kept ends Save's confirmation too, so the next Save is seen to
 * answer; any other line (a payslip's pension not updated) is the member's to read.
 * @param {boolean} ok
 * @param {string} [line]  what a refusal says (a refusal because something is unread says why)
 */
function reportSettingsWrite(ok, line = SETTINGS_NOT_SAVED) {
  const fb = document.getElementById('settingsSaveFeedback');
  if (!fb) return;
  if (!ok) sayOnSettingsCard(fb, line);
  else { clearCardLine(SETTINGS_NOT_SAVED, SETTINGS_SAVED); clearWelcomeWarning(); }   // a write that kept ends both
}

/** Persist all field values. Called on every input change (auto-save).
 *  Does NOT set the confirmed flag or collapse the card — that's confirmSettings().
 *  Every write is read back, through the write gate (`paySetVerified`, paycalc-store.js): a setting the device did not keep says so on the card,
 *  never silently, and Save does not report "saved" over it.
 *  @returns {boolean} true only when every write read back */
export function saveSettings() {
  // Settings this page could not read are never written back as the page's defaults (`loadSettings`) — and
  // the card SAYS so (paycalc-unread.js rule 4). Nor while anything else is unread: the write gate would
  // refuse every write below (paycalc-store.js), and this says which part, in the line a read that works
  // takes down.
  const _held = settingsRead() ? unreadNow() : 'settings';   // the grade's reads too (`gradeSettingRead`)
  if (_held) { reportSettingsWrite(false, notSavedWhileUnread(_held)); return false; }
  let ok = true;
  /** @param {string} k @param {string} v */
  const put = (k, v) => { ok = paySetVerified(k, v) && ok; };
  const pNum    = currentPeriodNum();
  const curP    = periodByNum(pNum);
  const curTy   = taxYearForPeriod(curP);
  // Save the grade setting FIRST — every helper below that prices a payslip (periodRate,
  // getPensionDefault) must read the NEW setting. paycalc-grade-setting.js.
  ok = saveGradeSetting(pNum) && ok;
  // The hourly rate is never persisted: it is derived by grade (invariant 8).
  put(SK.code,      /** @type {HTMLInputElement} */ (document.getElementById('taxCode')).value);
  put(SK.sl,        /** @type {HTMLSelectElement} */ (document.getElementById('studentLoan')).value);
  put(SK.pgLoan,    /** @type {HTMLInputElement} */ (document.getElementById('pgLoanCheck')).checked ? '1' : '');
  // Loan-repaid cutover: the p.num of the first payslip with no deduction, '' = still repaying. The
  // select may not exist in old cached HTML. A select with NOTHING chosen never overwrites the
  // record ('' is "No — still deducted" only when that option is chosen).
  const _slPaidOffEl = /** @type {HTMLSelectElement|null} */ (document.getElementById('slPaidOffFrom'));
  if (_slPaidOffEl && _slPaidOffEl.selectedIndex !== -1) put(SK.slPaidOff, _slPaidOffEl.value);
  // Out of the scheme. getPensionDefault() reads this timeline, so every repaint after this save sees the
  // state the member just chose. A CHANGE DATED TO A PAYSLIP, not a global flag: the `from` select carries
  // the payslip to act on (with no select rendered — old cached HTML — the payslip being viewed).
  //
  // TICKED and UNTICKED are two different edits (invariant 12). Ticked MOVES the current spell's start, so a
  // LATER pick corrects it; unticked ENDS the spell at the payslip on screen — the rejoin. Both are
  // idempotent, as every settings save lands here.
  const _optOut = /** @type {HTMLInputElement|null} */ (document.getElementById('pensionOptOutCheck'));
  if (_optOut) {
    const _fromEl = /** @type {HTMLSelectElement|null} */ (document.getElementById('pensionOptOutFrom'));
    const _fromNum = parseInt(_fromEl?.value ?? '', 10);
    // A CHECKED read: an unread timeline parses as "contributing", and the rejoin below then wrote that
    // over a member's opt-out spell. Not read, not written — the card says it was not saved.
    const _tlRead = lsGetChecked(SK.pensionTimeline);
    const _tl = parsePensionTimeline(_tlRead.value);
    // A select that names no payslip leaves a spell already ON RECORD where it began — falling back to
    // the payslip on screen would MOVE it. A first tick or a rejoin uses the payslip on screen.
    const _recorded = _optOut.checked ? optOutStartsAt(_tl) : null;
    const _from = Number.isFinite(_fromNum) ? _fromNum : (_recorded ?? currentPeriodNum());
    ok = _tlRead.ok && savePensionTimeline(_optOut.checked ? withOptOutStartAt(_tl, _from) : withRejoinAt(_tl, _from)) && ok;
  }
  // No member-level pension is stored: each payslip keeps its own figure through the
  // form round trip, and a payslip with none takes its period default.
  // Figures this page could not read are never written back as blanks (`updateYtdForTaxYear`).
  if (_ytdUnreadYear !== curTy?.label) {
    put(ytdPayKey(curTy), /** @type {HTMLInputElement} */ (document.getElementById('ytdPay')).value);
    put(ytdTaxKey(curTy), /** @type {HTMLInputElement} */ (document.getElementById('ytdTax')).value);
  }
  reportSettingsWrite(ok);
  return ok;
}

/**
 * A FIRST Save is not a legacy set-up. `setup` with no tax year marked is how loadSettings knows a member from before the
 * per-year marks, and a first Save made while looking at a year that has not begun marks none: the next visit then took
 * every year already begun as checked, though nobody had. So the first Save says the conversion is done.
 */
function markNotLegacy() {
  const setup = lsGetChecked(SK.setup);
  if (setup.ok && !setup.value) paySet(`${pcPrefix()}setup_years_migrated`, '1');
}

/**
 * Called by the Save button and the welcome's. Saves, marks this tax year as confirmed, updates the card header hint.
 *
 * NOTHING while anything the payslip is priced on is unread (paycalc-unread.js rule 4) — above all not the
 * pension patch below: the pension box then holds the period DEFAULT painted over the empty form, and the
 * payslip's read here can work a moment after the load's did not, so the member's own figure would be
 * replaced by the default. The card is locked then; this is for a Save that reaches here past it, and it says
 * why.
 * @param {Function} calculate - Coordinator's calculate() callback.
 * @param {{ unread?: import('./paycalc-unread.js').UnreadPart|null, foldOnSaved?: boolean }} [o]  what of the page is unread;
 *   and whether a full save folds the card at once — the welcome's, which says its own receipt at the top of the page
 * @returns {{ outcome: 'saved'|'partial'|'refused', line: string }}  what happened, in the card's own words — the
 *   welcome's "Mine match" says the same (paycalc-welcome.js). 'partial': the year is checked, a payslip's pension not.
 */
export function confirmSettings(calculate, { unread = null, foldOnSaved = false } = {}) {
  const fb = document.getElementById('settingsSaveFeedback');
  /** @param {'saved'|'partial'|'refused'} outcome @param {string} line */
  const said = (outcome, line) => { calculate(); return { outcome, line }; };
  if (unread) { const line = notSavedWhileUnread(unread); if (fb) sayOnSettingsCard(fb, line); return said('refused', line); }
  // Nothing is marked confirmed, and the card stays open, over settings the device did not keep
  // (saveSettings has said so on the card).
  if (!saveSettings()) return said('refused', fb?.textContent || SETTINGS_NOT_SAVED);
  const pNum  = currentPeriodNum();
  const curP  = periodByNum(pNum);
  const curTy = taxYearForPeriod(curP);
  // If this period already has saved hours, patch its pension value in-place.
  // A CHECKED read: one that failed is not "nothing saved", and no patch is said to have landed over it.
  const _existing = lsGetChecked(periodKey(pNum));
  const existingRaw = _existing.value;
  /** Did the in-place pension patch below fail on damaged storage? Drives the partial-success
   *  message at the end — see the catch for why a bare console.warn was not enough. */
  let _pensionPatchFailed = false;
  /** Did the patch's write itself not read back (storage refused it — the payslip is not damaged)? */
  let _pensionPatchNotKept = !_existing.ok;
  if (existingRaw) {
    try {
      // `parseSavedPeriod`, the Pay screen's own reader — never a bare JSON.parse. A list is valid JSON:
      // `.pension` set on it vanished in JSON.stringify, the same bytes went back, and Save said
      // "Settings saved" over a payslip it had not touched. A wrong shape is DAMAGED, and handled below.
      const { data: d, error } = parseSavedPeriod(existingRaw);
      if (error) throw new Error('not a saved period');
      // Blank field → null (loadPeriodData re-applies the period default), NOT 0, which would persist a
      // permanent £0 pension. A typed "0" is a genuine opt-out and is kept. Out of the scheme → the payslip's
      // pension is LEFT AS IT IS, never an explicit 0: nothing saved already means 0 for an opted-out member
      // and keeps healing after a rejoin; a figure the member DID type stays dormant behind the lock
      // (readFormData says why). `pensionToStore` is the autosave's own rule, not a second copy (a private
      // `parseFloat(raw) || 0` read a pasted "£151.86" as £0).
      const _pRaw = /** @type {HTMLInputElement} */ (document.getElementById('pensionAmt')).value;
      if (!isPensionOptedOut(curP)) d.pension = pensionToStore(_pRaw, curP ? periodDefaultPension(curP) : null);
      if (!paySetVerified(periodKey(pNum), JSON.stringify(d))) _pensionPatchNotKept = true;
    } catch (err) {
      // A corrupt saved period must not break Save — nor be reported as a success. The warning below
      // does NOT reach the Operations Error Log (`error-reporter.js` hooks `error` and
      // `unhandledrejection`, not `console.warn`), so the member is told: a PARTIAL SUCCESS, as
      // `readSavedPeriod`'s `{data, error}` lets back-pay and HPP say a period is corrupt.
      _pensionPatchFailed = true;
      console.warn('[paycalc] pension patch skipped — period ' + pNum + ' is unreadable:', /** @type {{ message?: string }|null|undefined} */ (err)?.message);
    }
  }
  // The marks that say this year is confirmed: if they did not keep, the card asks again next time —
  // so say so now rather than "saved".
  markNotLegacy();
  if (!((!taxYearBegun(curTy) || paySetVerified(settingsKey(curTy), '1')) && paySetVerified(SK.setup, '1'))) {
    if (fb) sayOnSettingsCard(fb, SETTINGS_NOT_SAVED);
    return said('refused', SETTINGS_NOT_SAVED);
  }
  document.getElementById('setupBanner')?.classList.add('hidden');
  clearWelcomeWarning();   // the welcome's "⚠ Not saved" is over: this year is checked
  document.getElementById('settingsNewYearNotice')?.classList.add('hidden');
  // Header hint: periodRate's answer, period-aware, as the rate field and calculate() read it.
  paintSettingsHint(curTy, curP);
  // A pension patch that failed asks the member to act, so its line STAYS and the card stays open.
  const partial = _pensionPatchNotKept ? '⚠ Settings saved, but this payslip\u2019s pension figure couldn\u2019t be updated on this device. Try Save again.'
    : _pensionPatchFailed ? '⚠ Settings saved, but this payslip\u2019s saved data is damaged and kept its old pension figure — clear and re-enter this payslip\u2019s hours.'
      : '';
  if (partial) {
    if (fb) sayOnSettingsCard(fb, partial);
    return said('partial', partial);
  }
  if (foldOnSaved) { if (fb) fb.textContent = ''; setSettingsCardOpen(false); }
  else if (fb) sayOnSettingsCard(fb, SETTINGS_SAVED);
  return said('saved', SETTINGS_SAVED);
}

/**
 * The Settings header's collapsed hint for the payslip on screen (`settingsSummary`), on a year with nothing to check;
 * otherwise the markup's own words stand (`paintSettingsForYear`). Run wherever the rate under it can change: a change
 * of payslip, Save, and a change of GRADE (paycalc-app.js → `_onGradeChange`), which re-prices without a Save.
 * @param {TaxYear|null|undefined} ty  the payslip's tax year
 * @param {Period|null|undefined} p    the payslip on screen
 */
export function paintSettingsHint(ty, p) {
  const hintEl = document.getElementById('settingsHint');
  if (!hintEl || !ty || !yearNeedsNoCheck(ty)) return;
  const checked = !!lsGet(settingsKey(ty));   // the ✓ is the member's own check. No tax code: it wrapped at 390px
  setStatus(hintEl, settingsSummary(ty, p).slice(checked ? 0 : 2));
  markSettingsChecked(checked ? 'yes' : '');
}

/** Nothing to ask about a tax year's settings: the member checked it — or it has NOT BEGUN and they are set up. Its tax codes
 *  are not out, so a check now would stand for ever in place of April's; nor does a Save made looking ahead count. @param {TaxYear} ty */
const yearNeedsNoCheck = ty => !!lsGet(settingsKey(ty)) || (!taxYearBegun(ty) && !!lsGet(SK.setup));

/** The Settings tile's status (paycalc-satin.css): 'yes' green, 'no' orange, '' none (a year over and never checked has
 *  nothing left to do). @param {'yes'|'no'|''} state */
const markSettingsChecked = state => { const card = document.getElementById('settingsCard'); if (card) card.dataset.checked = state; };

/** Programmatic open/close for the Settings card — keeps aria-expanded in
 *  sync with the classes that initCardCollapse manages on user toggles. */
/** @param {boolean} open */
function setSettingsCardOpen(open) {
  const body = document.getElementById('settingsBody');
  // aria-expanded and the turn live on the collapse CONTROL (the chevron), not the header, which is not a button.
  const ctrl = document.getElementById('settingsChevron');
  // A shut body is out of the Tab order (paycalc.css → `.collapsible-body`), so closing would strand
  // a keyboard member's focus: hand it to the chevron that reopens the card, without scrolling.
  if (!open && body?.contains?.(document.activeElement)) ctrl?.focus?.({ preventScroll: true });
  if (ctrl) ctrl.classList.toggle('open', open);
  if (body) body.classList.toggle('open', open);
  if (ctrl) ctrl.setAttribute('aria-expanded', String(open));
}

/** The tax years whose Settings card has already been opened for the member this page load, so a
 *  year not yet checked opens it ONCE, not on every payslip of the year. A reload starts it afresh. */
const _settingsPrompted = new Set();
/** The Settings header's hint as the markup writes it, put back over a tax year not yet checked.
 *  @type {string|null} */
let _settingsHintDefault = null;

/**
 * Paint what the Settings card and the setup banner say for the payslip on screen — run by
 * onPeriodChange on every change of payslip. The "checked" mark is `settingsKey`'s, one per tax
 * year, set by confirmSettings.
 *
 * - A year the member has CHECKED: the setup banner goes, and the header hint is the rate THIS
 *   payslip was paid at (`settingsSummary` — "pre-rise" where it was), never the year's settled rate
 *   over a payslip priced at the old one.
 * - A year NOT yet checked: the hint goes back to the markup's own (read before the first write), so
 *   another year's "✓ … £/hr" never stays over it, and the setup banner says what is true. A
 *   RETURNING member (`SK.setup`) also gets the card opened, once per load per year, with the "New
 *   tax year" notice; a new member already sees it open (loadSettings). Never for a year that is over.
 * - The "New tax year" notice names ONE year, so it goes when another is on screen, or Save would
 *   check the wrong year.
 * @param {TaxYear} ty  the payslip's tax year
 * @param {Period|null|undefined} p   the payslip on screen
 */
export function paintSettingsForYear(ty, p) {
  clearWelcomeLine();   // "✓ Settings saved", the welcome's and the card's, was about the payslip left behind
  clearCardLine(SETTINGS_SAVED);
  // The year alone is written: "take-home" is a span of its own, kept whole (never "take- / home" at 320px).
  /** @type {HTMLElement} */ (document.getElementById('setupBannerYear')).textContent = ` for ${ty.label}`;
  const hintEl = /** @type {HTMLElement} */ (document.getElementById('settingsHint'));
  _settingsHintDefault ??= hintEl.textContent ?? '';
  const yearNotice = document.getElementById('settingsNewYearNotice');
  if (yearNotice && yearNotice.dataset.ty !== ty.label) yearNotice.classList.add('hidden');
  if (yearNeedsNoCheck(ty)) {
    /** @type {HTMLElement} */ (document.getElementById('setupBanner')).classList.add('hidden');
    paintSettingsHint(ty, p);
    return;
  }
  hintEl.textContent = _settingsHintDefault;
  markSettingsChecked(lastPNumOf(ty) < todaysPeriodNum() ? '' : 'no');
  // The welcome names the settings this payslip is priced on (paycalc-welcome.js); its words are the markup's.
  /** @type {HTMLElement} */ (document.getElementById('setupBanner')).classList.remove('hidden');
  paintWelcomeFor(p);
  if (_settingsPrompted.has(ty.label) || lastPNumOf(ty) < todaysPeriodNum()) return;
  _settingsPrompted.add(ty.label);
  if (!lsGet(SK.setup)) return;
  setSettingsCardOpen(true);
  if (yearNotice) {
    yearNotice.dataset.ty = ty.label;
    yearNotice.textContent = ty.rateUnconfirmed
      ? `New tax year ${ty.label} — a pay award has been accepted but isn’t on payslips yet. Your rate stays on last year’s until the award lands on a payslip, then it updates automatically. Check your tax code, then select Save settings.`
      : `New tax year ${ty.label} — ${awardFromForYear(ty.label) ? 'your hourly rate updates automatically' : 'your hourly rate stays the same until a new pay rise reaches your payslip, then updates automatically'}. Check your tax code and pension, then select Save settings.`;
    yearNotice.classList.remove('hidden');
  }
}

/**
 * The welcome's list for payslip `p`, from what the Settings card shows (paycalc-welcome.js says why) — run
 * where the welcome is shown, and after every price (paycalc-app.js → `calculate`), so it follows each edit.
 * Nothing while the welcome is hidden; no list over settings that could not be read.
 * @param {Period|null|undefined} p  the payslip on screen
 */
export function paintWelcomeFor(p) {
  if (!p || document.getElementById('setupBanner')?.classList.contains('hidden')) return;
  const setting = getGradeSetting();
  const grades = gradeDaysFor(p).filter(x => x.days > 0).map(x => x.grade);
  const chosen = setting.grade !== 'roster' && grades.every(g => g === setting.grade) && p.num >= (setting.from || 0);
  paintWelcomeDefaults(settingsRead() ? readWelcomeSettings({ grades, chosen, pNum: p.num,
    optedOut: isPensionOptedOut(p), pensionDefault: periodDefaultPension(p) }) : null);
}

/**
 * WHERE THE SETTINGS CARD SITS, AND THE WAY TO IT.
 *
 * ITS PLACE. On a phone the card leads the work column, in the DOM. On a desktop the decided order
 * is the period band, Hours, then Settings (paycalc.md → Layout decisions), and CSS `order` moves
 * the PAINT, not the FOCUS (WCAG 2.4.3) — so from 1024px the card itself moves after Hours, and back
 * in front of the period band below it. paycalc.css keeps the `order` rules, which agree with the DOM.
 *
 * THE WAY TO IT. The setup banner's "⚙️ Your Settings" is a link (`#settingsCard`), ~1,450px above
 * the card on a desktop. It goes the road the banner's Restore link does (paycalc-transfer-card.js):
 * the deep link's open-and-keep-in-view, then focus on the grade. `openCardNamedByHash` is INJECTED:
 * overlay.js touches `window` at import, and this module is unit-tested in Node.
 * @param {{ openCardNamedByHash: (cardId: string, bodyId: string, toggleId: string) => boolean }} deps
 */
export function wireSettingsCard({ openCardNamedByHash }) {
  const card  = document.getElementById('settingsCard');
  const hours = document.getElementById('hoursCard');
  const band  = document.querySelector('.period-controls');
  const wide  = window.matchMedia?.('(min-width: 1024px)');
  if (card && hours && band && wide) {
    const place = () => {
      const focused = document.activeElement;
      if (wide.matches) { if (hours.nextElementSibling !== card) hours.after(card); }
      else if (band.previousElementSibling !== card) band.before(card);
      // Moving a node takes its focus with it; a member part-way through the card keeps their place.
      if (focused instanceof HTMLElement && card.contains(focused) && document.activeElement !== focused) focused.focus({ preventScroll: true });
    };
    place();
    wide.addEventListener('change', place);
  }
  openCardNamedByHash('settingsCard', 'settingsBody', 'settingsToggle');   // a no-op without the fragment
  document.addEventListener('click', (e) => {
    if (!(e.target instanceof Element) || !e.target.closest('a[href="#settingsCard"]')) return;
    e.preventDefault();
    history.replaceState(history.state, '', '#settingsCard');   // no Back step, no hashchange
    openCardNamedByHash('settingsCard', 'settingsBody', 'settingsToggle');
    (document.getElementById('gradeSelectTrigger') ?? document.getElementById('gradeSelect'))?.focus({ preventScroll: true });
  });
}

/** The Tax Code box's and the Student loan box's markup defaults, read by the first `loadSettings`: what a
 *  setting with nothing stored shows. @type {string|null} */
let _codeDefault = null, _slDefault = null;

/** Did the last `loadSettings` READ the member's settings? False while storage refused a read: the
 *  page then prices nothing and no Settings save writes (paycalc-unread.js). */
let _settingsRead = true;
/** False too once a later read of the grade setting was refused (paycalc-grade-setting.js →
 *  `gradeSettingRead`): that ask was answered with the roster's grade, which prices nothing. @returns {boolean} */
export const settingsRead = () => _settingsRead && gradeSettingRead();

/**
 * Load persisted settings into the form fields. CHECKED reads (paycalc-unread.js): `lsGet` answers null for a
 * refused read exactly as for nothing saved, so a refused read would paint the page's defaults (1257L, no
 * student loan, the roster's grade, in the scheme), price on them, and let the next Settings edit write them
 * over the member's own (each edit saves every setting). A refused read changes nothing and paints nothing
 * but a blank tax code: `settingsRead()` is false, the estimate is withheld and the Settings card locked
 * until Try again loads them. Nothing saved still reads as before.
 *
 * EVERY CONTROL IS PAINTED FROM WHAT WAS READ, AN EMPTY ANSWER INCLUDED. It is also the re-read when another
 * tab changes a setting (paycalc-app.js's `storage` listener, `again`), which exists so this tab does not write
 * its old settings back. "No — still deducted" is stored as '', so skipping a falsy value would leave another
 * tab's cleared loan stop on screen here, pricing every payslip with no loan deduction until this tab's next
 * keystroke wrote the stop back. A stored '' is painted as
 * '', and nothing stored (null) as the markup's own default.
 *
 * `again`: a re-read part-way through a visit, never a first look — it raises no grade question or note
 * (`loadGradeSetting`'s `mayAsk`) and does not open the card for a member with nothing set up.
 * @param {{ again?: boolean }} [o]
 * @returns {boolean} false when a read failed
 */
export function loadSettings({ again = false } = {}) {
  // The markup's defaults, read before anything is painted over them: what "nothing stored" shows.
  const _codeEl = /** @type {HTMLInputElement} */ (document.getElementById('taxCode'));
  const _slEl   = /** @type {HTMLSelectElement} */ (document.getElementById('studentLoan'));
  _codeDefault ??= _codeEl.value;
  _slDefault   ??= _slEl.value;
  // The rate is set per period by updateRateForPeriod() (onPeriodChange).
  const reads = [SK.code, SK.sl, SK.pgLoan, SK.setup, SK.slPaidOff, SK.pensionTimeline, SK.pensionOptOut].map(k => lsGetChecked(k));
  // The grade's own reads, and its one-time conversion, are loadGradeSetting's — run only on a full read.
  _settingsRead = reads.every(r => r.ok) && (again ? loadGradeSetting({ mayAsk: false }) : loadGradeSetting());
  if (!_settingsRead) {
    /** @type {HTMLInputElement} */ (document.getElementById('taxCode')).value = '';   // never 1257L posing as theirs
    return false;
  }
  const [code, slRaw, pgRaw, done, _slPaidOff, tlRaw, legacyOut] = reads.map(r => r.value);
  let sl = slRaw, pgLoan = pgRaw;
  _codeEl.value = code != null ? code.toUpperCase() : _codeDefault;
  // Migration: a saved 'postgrad' plan becomes plan 'none' + the separate Postgraduate Loan flag,
  // re-persisted ONCE so it never re-migrates — past the write gate, as the opt-out's conversion below.
  if (sl === 'postgrad') { sl = 'none'; pgLoan = '1'; lsSet(SK.sl, 'none'); lsSet(SK.pgLoan, '1'); }
  _slEl.value = sl ?? _slDefault;
  /** @type {HTMLInputElement} */ (document.getElementById('pgLoanCheck')).checked = pgLoan === '1';
  // Loan-repaid cutover. A saved payslip the options no longer reach is offered first: assigning a
  // value no option carries selects NOTHING (selectedIndex −1, value '' — Chromium and WebKit), which
  // calculate() reads as "still deducted".
  const _slPaidOffEl = /** @type {HTMLSelectElement|null} */ (document.getElementById('slPaidOffFrom'));
  if (_slPaidOffEl) {
    if (_slPaidOff) offerRecordedPayslip(_slPaidOffEl, parseInt(_slPaidOff, 10));
    _slPaidOffEl.value = _slPaidOff ?? '';   // '' is "No — still deducted", the markup's first option
  }
  // THE GRADE SETTING was converted (once, if saved before grades had dates) and painted above, with its
  // "from which payslip?", the roster's line, the grade prompt and the one-time note (loadGradeSetting).
  // ── PENSION STATUS: migrate the retired boolean, then paint the controls ──────────────────────
  //
  // The retired flag carried no date. It becomes a change dated to the FIRST PAYSLIP OF 2026/27 (the only
  // year it can have been set in), which is safe in one direction: every payslip it moves goes from a
  // wrongly-imposed £0 back to the scheme default, never the reverse. Persisted at once so it is correctable
  // in the control below; the timeline key's EXISTENCE ends the migration, so an emptied one stays empty. The
  // YEAR IS NAMED, NOT TODAY'S, or a device first running this after a rollover would put a deduction back on
  // every 2026/27 payslip out of the scheme.
  const _curP = periodByNum(todaysPeriodNum());
  let _tl = parsePensionTimeline(tlRaw);
  if (tlRaw === null && legacyOut === '1') {
    const _firstOfYear = getPeriods().find(/** @param {Period|null|undefined} x */ x => taxYearForPeriod(x)?.label === LEGACY_OPT_OUT_YEAR)?.num ?? null;
    const _migrated = migrateLegacyOptOut(true, _firstOfYear);
    // Past the write gate, as every conversion a load runs (paycalc-store-parity.test.mjs says why): it is
    // decided by this load's own reads, and refused it would leave "contributing" on screen for the next
    // Settings save to write over the member's opt-out.
    if (lsSetVerified(SK.pensionTimeline, serialisePensionTimeline(_migrated))) _tl = _migrated;   // shown only once it is what storage holds
  }
  // The TICK states today's position (in the scheme now?); the SELECT states when the current spell
  // began — two questions, which the timeline exists to keep apart.
  const _optOutEl = /** @type {HTMLInputElement|null} */ (document.getElementById('pensionOptOutCheck'));
  if (_optOutEl) _optOutEl.checked = optOutStartsAt(_tl) !== null;
  buildPensionFromSelect(_tl);
  // Today's payslip's default, so the box is never left on the page's static text; the payslip on
  // screen paints its own figure a moment later (loadPeriodData).
  /** @type {HTMLInputElement} */ (document.getElementById('pensionAmt')).value =
    isPensionOptedOut(_curP) ? '0.00' : periodDefaultPension(_curP).toFixed(2);
  applyPensionOptOutUI(_curP);
  // Settings card starts closed in HTML. Open it only for first-time users, on a first look.
  if (!done) {
    if (!again) setSettingsCardOpen(true);
  } else {
    // One-time legacy migration: a member set up before per-tax-year confirmation has SK.setup but no
    // per-year flags — mark the tax years that exist NOW as confirmed. ONCE per member, and only for a member
    // who IS legacy (`setup` with no per-year flag at all): a tax year ADDED LATER must get its "👋 New tax
    // year" banner the first time it is opened (rates change every April).

    // CHECKED: a refused read is not "no flag" — on a failure nothing is marked, and the next load asks again.
    const migratedKey = `${pcPrefix()}setup_years_migrated`;
    const migrated = lsGetChecked(migratedKey);   // a conversion: past the write gate, as the opt-out's above
    const years = CONFIG.TAX_YEARS.map(ty => lsGetChecked(settingsKey(ty)));
    if (migrated.ok && !migrated.value && years.every(r => r.ok)) {
      if (!years.some(r => r.value)) {
        CONFIG.TAX_YEARS.filter(taxYearBegun).forEach(ty => lsSet(settingsKey(ty), '1'));
      }
      lsSet(migratedKey, '1');
    }
  }
  return true;
}
