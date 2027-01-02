// @ts-check
/**
 * paycalc-settings.js — each payslip's rate, and Settings save/load.
 *
 * Owns: the rates (settledRate, settledRateFor, awardGrade, periodRate), the Year to Date boxes' load, Settings save,
 *   confirm and load, and the card's header hint and place in the desktop Tab order.
 * Does NOT own: the grade setting, contracted hours and their controls (paycalc-grade-setting.js), the pension's
 *   (paycalc-pension-setting.js) — both re-exported below for the callers that read them here — the grade rules
 *   (paycalc-grade.js), period arithmetic (paycalc-periods.js), pay maths (paycalc-calc.js), roster hints (paycalc-roster-hint.js).
 */

import { GRADES, taxYearForPeriod, getRateForPeriod, isPreAwardPeriod, awardRatesFor, awardFromForYear, lastPNumOf } from './paycalc-calc.js';
import { CONFIG, getPeriods, currentPeriodNum, periodByNum, todaysPeriodNum, taxYearBegun, offerRecordedPayslip } from './paycalc-periods.js';
import { SK, ytdPayKey, ytdTaxKey, pcPrefix, markNotLegacy, setupYearsKey, taxYearSlug } from './paycalc-migrations.js';
import { byDays, chosenGrade, dayAfter, gradeSplitLine, otherGradeLine, printedGrade, windowGrade } from './paycalc-grade.js';
import { awardWindow } from './paycalc-backpay-accrual.js';
import {
  getGradeSetting, gradeDaysFor, getLoggedMember, holdPageMember, saveGradeSetting, loadGradeSetting, gradeChangedElsewhere, _forgetGradeForTest, isPeriodPriced,
  unpricedLineFor, gradeSettingRead, getEffectiveContr, getProRateFactor, payslipWords,
} from './paycalc-grade-setting.js';
import { lsGet, lsSet, lsSetVerified, lsSetBothVerified, lsGetChecked } from './ls.js';
import { paySetVerified, unreadNow } from './paycalc-store.js';
import { fdShort } from './paycalc-format.js';
import { MONTH_NAMES, londonNow } from './date-format.js';
import { setStatus } from './status-text.js';
import { notSavedWhileUnread } from './paycalc-unread.js';
import { readWelcomeSettings, paintWelcomeDefaults, clearWelcomeLine, clearWelcomeWarning } from './paycalc-welcome.js';
import { parsePensionTimeline, serialisePensionTimeline, withOptOutStartAt, withRejoinAt, optOutStartsAt } from './paycalc-pension.js';
import {
  timelineFrom, getPensionTimeline, savePensionTimeline, buildPensionFromSelect, wirePensionControls as wirePension,
  isPensionOptedOut, applyPensionOptOutUI, joinerDefaultPension, periodDefaultPension, getPensionDefault,
} from './paycalc-pension-setting.js';
/** @typedef {import('./paycalc-calc.js').TaxYear} TaxYear */
/** @typedef {import('./paycalc-periods.js').Period} Period */

// Re-exported from paycalc-grade-setting.js and paycalc-pension-setting.js for the page modules that read them from here.
export { getLoggedMember, holdPageMember, isPeriodPriced, unpricedLineFor, getEffectiveContr, getProRateFactor };
export { isPensionOptedOut, applyPensionOptOutUI, joinerDefaultPension, periodDefaultPension, getPensionDefault };

/** The pension card's two controls, on this card's save and its line. @param {{ autosave: () => void, unread?: () => void }} deps */
export const wirePensionControls = deps => wirePension({ ...deps, saveSettings, say: sayOnSettingsCard });

// ── PER-TAX-YEAR RATE ── Derived, never stored (invariant 8). A legacy `rate`/`rates` key is never read.
/**
 * The settled (post-award) hourly rate a GRADE is paid in a tax year: AWARD_RATES' figure, else the grade default.
 * The mid-year pre/post-rise step is getRateForPeriod's.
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
 * A PAYSLIP's settled rate: each grade it was worked under, weighted by its days (paycalc-grade.js → byDays). For the
 * Holiday Pay Premium estimate, which prices every period of a year at the settled rate on purpose (paycalc.md).
 * null for a payslip with a day under a role that has no rates — never CEA's rate in its place (invariant 13).
 * @param {Period|null|undefined} p
 * @param {TaxYear} [ty] - p's tax year (derived when omitted)
 * @returns {number|null}
 */
export function settledRateFor(p, ty = taxYearForPeriod(p)) {
  return byDays(gradeDaysFor(p), g => settledRate(g, ty));
}

/**
 * The grade an award's backdated months were worked under (paycalc-grade.js → windowGrade) — not the payslip on
 * screen's: a member promoted after an award was paid is owed it at the grade they held while they earned it. Only with
 * no payslip in the window (the ones calcBackPay accrues) yet does the payslip on screen decide.
 *
 * A window that SPANS a change of grade is priced at the grade held at its end (`mixed`), and the card says so. No
 * member's roster dates produce one, and paycalc-grade-wiring.test.mjs fails the commit that would; a grade chosen by
 * hand can.
 * null when they were worked under a role with no rates: the card refuses (invariant 13).
 * @param {TaxYear} awardTy
 * @returns {{ grade: string|null, mixed: boolean }} 'cea' | 'ces' | null
 */
export function awardGradeSpan(awardTy) {
  if (awardTy) {
    // The window calcBackPay accrues (awardWindow), capped at today's payslip.
    const parts = awardWindow(getPeriods(), awardTy, { capNum: todaysPeriodNum() })
      .flatMap(/** @param {Period|null|undefined} p */ p => gradeDaysFor(p));
    const span = windowGrade(parts);
    if (span.grade || parts.length) return span;
  }
  const onScreen = periodByNum(currentPeriodNum() || todaysPeriodNum());
  return { grade: gradeDaysFor(onScreen).find(x => x.grade)?.grade ?? null, mixed: false };
}
/** `awardGradeSpan`'s grade alone. @param {TaxYear} awardTy @returns {string|null} */
export const awardGrade = awardTy => awardGradeSpan(awardTy).grade;

/**
 * The hourly rate a payslip was PAID at, and whether that is the rate before its tax year's pay award (2025/26
 * payslips before 24 Oct 2025 at £20.06, not the settled £20.74). ONE answer for the rate field, the Settings summary
 * and calculate().
 *
 * A payslip worked under two grades is each grade's rate weighted by its days, UNROUNDED (paycalc-grade.js): the field
 * shows it to the penny, but calculate() uses this figure. A payslip with a day under a role that has no rates has NO
 * rate (null) — never CEA's in its place (invariant 13).
 * @param {TaxYear} ty - the period's tax year
 * @param {Period} p
 * @returns {{ rate: number|null, preAward: boolean }}
 */
export function periodRate(ty, p) {
  const parts = gradeDaysFor(p);
  const rate  = byDays(parts, g => getRateForPeriod(p, g, ty.label, settledRate(g, ty)));
  const preAward = rate != null && parts.some(x => !!x.grade && isPreAwardPeriod(p, x.grade, ty.label));
  return { rate, preAward };
}

/** What this page pays a payslip at, and what another grade's rate would (paycalc-check-rate.js). null with no rate; no others where the grade
 *  changed more than once in it, which has no one day to say. @param {TaxYear} ty @param {Period} p @returns {import('./paycalc-check-rate.js').Rates|null} */
export function gradeRates(ty, p) {
  const { rate } = periodRate(ty, p), parts = gradeDaysFor(p).filter(x => x.days > 0), own = parts.at(-1)?.grade;
  if (rate == null || !own) return null;
  const others = (parts.length > 2 ? [] : Object.keys(GRADES)).map(g => ({ grade: g.toUpperCase(), rate: getRateForPeriod(p, g, ty.label, settledRate(g, ty)) })).filter(o => o.rate !== rate);
  const day = parts.length > 1 ? dayAfter(p.cutoff, 1 - parts[parts.length - 1].days) : null;   // back from the end: a joiner's days do not begin with the payslip
  return { rate, grade: own.toUpperCase(), from: day ? `${day.getDate()} ${MONTH_NAMES[day.getMonth()]}` : '', others };
}

/**
 * The Settings card's collapsed summary: "✓ 2026/27 — £21.49/hr", with "· pre-rise" on a payslip paid before its
 * year's award — or no rate, for a payslip that cannot be priced. The ONE writer of it.
 * @param {TaxYear} ty @param {Period} p @returns {string}
 */
export function settingsSummary(ty, p) {
  const { rate, preAward } = periodRate(ty, p);
  return rate == null ? `✓ ${ty.label} — no rate for this payslip`
    : `✓ ${ty.label} — £${rate.toFixed(2)}/hr${preAward ? ' · pre-rise' : ''}`;
}

/**
 * Show the period's rate (`periodRate`) in the hourly rate field, to the penny, with its label and the plain-English
 * line under it. Display only.
 * @param {TaxYear} ty  - the period's tax year
 * @param {Period} p
 */
export function updateRateForPeriod(ty, p) {
  const { rate, preAward } = periodRate(ty, p);
  const parts    = gradeDaysFor(p);
  const field    = /** @type {HTMLInputElement} */ (document.getElementById('hourlyRate'));
  field.value = rate == null ? '–' : rate.toFixed(2);
  // FIXED BY GRADE, so always read-only.
  field.readOnly = true;
  // Before the year's pay rise, for a grade whose earlier rate is not on record (CES 2025/26): priced at the later
  // rate, the only figure there is, and never labelled as though that were what it paid (invariant 1).
  const from      = awardFromForYear(ty.label);
  const preUnknown = !preAward && !!from && p.payday < from
    && parts.some(x => !!x.grade && awardRatesFor(x.grade, ty.label)?.pre == null);
  // "current rate" only where it IS the member's rate today: today's tax year once its rise has been paid, or a year
  // with no rise on record.
  const _todayP = periodByNum(todaysPeriodNum());
  const _isNow  = !!_todayP && taxYearForPeriod(_todayP)?.label === ty.label && (!from || from <= londonNow());
  const lbl = document.getElementById('rateYearLabel');
  if (lbl) lbl.textContent = `${ty.label} · ${rate == null ? 'no rate' : preAward ? 'pre-rise rate'
    : preUnknown || (from && !_isNow) ? 'post-rise rate' : 'current rate'}`;
  // On paper, the grade it is priced at (paycalc-paper.css), whatever the Grade box shows.
  const gradeName = document.getElementById('gradeLabel');
  if (gradeName?.dataset) gradeName.dataset.printed = printedGrade(parts);
  // Pre- vs post-rise in plain words (owner), and the two rates and days behind a payslip spanning a change of grade.
  const note = document.getElementById('rateStepNote');
  if (note) {
    const step = preAward && from
      ? `This payslip was paid before the ${fdShort(from)} pay rise — later payslips switch to the new rate automatically.`
      : preUnknown && from
        ? `This payslip was paid before the ${fdShort(from)} pay rise, and the rate before it isn’t on record for your grade — so this estimate uses the later rate, and your payslip will show less basic pay.`
        : !from && !ty.rateUnconfirmed && rate != null
          ? `There’s no pay rise on record for ${ty.label} yet, so this uses the rate you’re on now. It updates automatically once a rise reaches your payslip.`
          : '';
    const split = gradeSplitLine({ parts, rateOf: g => getRateForPeriod(p, g, ty.label, settledRate(g, ty)), end: p.cutoff, today: londonNow() });
    const other = otherGradeLine({ setting: getGradeSetting(), parts, payday: payslipWords });
    note.textContent = rate == null ? unpricedLineFor(p) : [step, split, other].filter(Boolean).join(' ');
    note.hidden = !note.textContent;
  }
}

/** The tax year whose Year to Date figures could not be read, or null: until a read works, no save
 *  writes the two boxes over what storage holds (paycalc-unread.js rule 4). @type {string|null} */
let _ytdUnreadYear = null;

/**
 * Load this tax year's stored Year to Date figures into the card. CHECKED reads: a refused one leaves both boxes blank
 * and DISABLED, and every Settings save then leaves the stored figures alone, or that blank would overwrite them.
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
  // A box left focused when the member went to another tab is painted too, or its old figure is saved back over theirs.
  payEl.value = pay.value || '';
  taxEl.value = tax.value || '';
  if (ok) { _last.set(ytdPayKey(ty), { shown: payEl.value, stored: pay.value }); _last.set(ytdTaxKey(ty), { shown: taxEl.value, stored: tax.value }); }
  return ok;
}

// ── SETTINGS SAVE / LOAD ──

/** Per-tax-year key for the "confirmed" flag. @param {TaxYear} ty */
export function settingsKey(ty) { return `${pcPrefix()}setup_${taxYearSlug(ty.label)}`; }

/** The card's line while a settings write has not read back. */
const SETTINGS_NOT_SAVED = '⚠ Not saved — this device didn\u2019t keep your settings. Try again.';
/**
 * Save's confirmation. NOTHING MOVES ON A TIMER AFTER A SAVE: a card that folds itself later jumps everything below it
 * as a finger comes down. The welcome's save folds it in the tap itself (`foldOnSaved`); Save settings leaves it open,
 * and the line stays until an edit or another payslip ends it.
 */
const SETTINGS_SAVED = '✓ Settings saved';
const CHANGED_ELSEWHERE = '⚠ Not saved — your settings were changed in another tab, and are shown here now. Check them, then save.';

/**
 * Say a line on the Settings card as the app's one receipt (shared-cards.css → THE RECEIPT): ✓ is a success, any other a
 * warning.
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
 * answer; any other line is the member's to read.
 * @param {boolean} ok
 * @param {string} [line]  what a refusal says
 */
function reportSettingsWrite(ok, line = SETTINGS_NOT_SAVED) {
  const fb = document.getElementById('settingsSaveFeedback');
  if (!fb) return;
  if (!ok) sayOnSettingsCard(fb, line);
  else { clearCardLine(SETTINGS_NOT_SAVED, SETTINGS_SAVED, CHANGED_ELSEWHERE); clearWelcomeWarning(); }
}

/**
 * EACH SETTING AS THIS TAB LAST PAINTED OR WROTE IT: what its box showed, and what was stored. An edit writes every setting, EXCEPT one another tab has
 * saved since and nobody has touched here: a tab that had missed another's save put its own old tax code back when a loan was ticked (2 Jan 2027).
 * @type {Map<string, { shown: string, stored: string|null }>}
 */
const _last = new Map();
export function _forgetSettingsForTest() { _last.clear(); _forgetGradeForTest(); }
/** The opt-out's two controls as one answer: the payslip it is from counts only while it is ticked. */
const _optOutShown = () => (/** @type {HTMLInputElement|null} */ (document.getElementById('pensionOptOutCheck'))?.checked
  ? `from ${/** @type {HTMLSelectElement|null} */ (document.getElementById('pensionOptOutFrom'))?.value ?? ''}` : '');
/** Note setting `k` as it is now: `shown` by its box, and stored. Unread is not "nothing stored", so it is not noted. @param {string} k @param {string} shown */
const noteSetting = (k, shown) => { const now = lsGetChecked(k); if (now.ok) _last.set(k, { shown, stored: now.value }); else _last.delete(k); };
/** The device refused to save setting `k`. One changed here may have been kept all the same, so what is stored is no longer known; one untouched is as it
 *  was noted. @param {string} k @param {string} shown */
const noteRefused = (k, shown) => { if (_last.get(k)?.shown !== shown) _last.delete(k); };
/** Has another tab saved setting `k`, or removed it, since this one last read or wrote it? The browser tells a tab, and the card is read again; a tab
 *  can miss it. @param {string} k */
const changedElsewhere = (k) => { const was = _last.get(k), now = lsGetChecked(k); return !!was && now.ok && now.value !== was.stored; };
/** Is any of these another tab's to keep: saved there since, and every box as it was here? @param {...[string, string]} boxes each key, and what its box shows */
const theirs = (...boxes) => boxes.some(([k]) => changedElsewhere(k)) && boxes.every(([k, shown]) => _last.get(k)?.shown === shown);
/** Has another tab saved one of the card's settings? The Year to Date figures are not asked about: they are another card's. */
const settingsChangedElsewhere = () => gradeChangedElsewhere() || [SK.code, SK.sl, SK.pgLoan, SK.slPaidOff, SK.pensionTimeline].some(changedElsewhere);

/** Persist the settings, on every input change, but never over another tab's (`theirs`). Confirming and folding the card are confirmSettings'.
 *  Every write goes through the gate and is read back: a setting the device did not keep says so on the card.
 *  @returns {boolean} true only when every write read back */
export function saveSettings() {
  // Settings this page could not read are never written back as its defaults, and the card SAYS so (paycalc-unread.js
  // rule 4). Nor while anything else is unread: the gate would refuse every write below.
  const _held = settingsRead() ? unreadNow() : 'settings';   // the grade's reads too (`gradeSettingRead`)
  if (_held) { reportSettingsWrite(false, notSavedWhileUnread(_held)); return false; }
  let ok = true;
  /** Save these boxes, together where there is more than one. @param {...[string, string]} boxes */
  const put = (...boxes) => {
    if (theirs(...boxes)) return;
    for (const [k, v] of boxes) if (paySetVerified(k, v)) _last.set(k, { shown: v, stored: v }); else { ok = false; noteRefused(k, v); }
  };
  const pNum    = currentPeriodNum();
  const curP    = periodByNum(pNum);
  const curTy   = taxYearForPeriod(curP);
  // The grade setting FIRST: everything below that prices a payslip must read the NEW one.
  ok = saveGradeSetting(pNum) && ok;
  // The hourly rate is never persisted (invariant 8).
  put([SK.code,     /** @type {HTMLInputElement} */ (document.getElementById('taxCode')).value]);
  put([SK.sl,       /** @type {HTMLSelectElement} */ (document.getElementById('studentLoan')).value]);
  put([SK.pgLoan,   /** @type {HTMLInputElement} */ (document.getElementById('pgLoanCheck')).checked ? '1' : '']);
  // The loans' stop: the p.num of the first payslip with no deduction, '' = still repaying. A select with NOTHING
  // chosen never overwrites the record.
  const _slPaidOffEl = /** @type {HTMLSelectElement|null} */ (document.getElementById('slPaidOffFrom'));
  if (_slPaidOffEl && _slPaidOffEl.selectedIndex !== -1) put([SK.slPaidOff, _slPaidOffEl.value]);
  // Out of the scheme: A CHANGE DATED TO A PAYSLIP, not a global flag. TICKED and UNTICKED are two different edits
  // (invariant 12): ticked MOVES the current spell's start, so a LATER pick corrects it; unticked ENDS the spell at
  // the payslip on screen. Both are idempotent, as every settings save lands here.
  const _optOut = /** @type {HTMLInputElement|null} */ (document.getElementById('pensionOptOutCheck'));
  // CHECKED: an unread timeline parses as "contributing", which would then be written over an opt-out spell.
  const _tlRead = lsGetChecked(SK.pensionTimeline);
  if (_optOut && !(_tlRead.ok && theirs([SK.pensionTimeline, _optOutShown()]))) {
    const _fromEl = /** @type {HTMLSelectElement|null} */ (document.getElementById('pensionOptOutFrom'));
    const _fromNum = parseInt(_fromEl?.value ?? '', 10);
    // Nothing stored may be the retired flag, where its conversion was not kept.
    const _tl = _tlRead.value === null ? getPensionTimeline() : parsePensionTimeline(_tlRead.value);
    // A select that names no payslip leaves a spell ON RECORD where it began: the payslip on screen would MOVE it.
    const _recorded = _optOut.checked ? optOutStartsAt(_tl) : null;
    const _from = Number.isFinite(_fromNum) ? _fromNum : (_recorded ?? currentPeriodNum());
    if (_tlRead.ok && savePensionTimeline(_optOut.checked ? withOptOutStartAt(_tl, _from) : withRejoinAt(_tl, _from))) {
      const start = optOutStartsAt(getPensionTimeline());   // what the two controls are painted from next, not the pick: the record may refuse it
      noteSetting(SK.pensionTimeline, start === null ? '' : `from ${start}`);
    } else { ok = false; noteRefused(SK.pensionTimeline, _optOutShown()); }
  }
  // No member-level pension is stored: each payslip keeps its own.
  // Figures this page could not read are never written back as blanks (`updateYtdForTaxYear`).
  if (_ytdUnreadYear !== curTy?.label) {
    // Together: one payslip's two figures, never this tab's tax beside another's pay.
    put([ytdPayKey(curTy), /** @type {HTMLInputElement} */ (document.getElementById('ytdPay')).value],
        [ytdTaxKey(curTy), /** @type {HTMLInputElement} */ (document.getElementById('ytdTax')).value]);
  }
  reportSettingsWrite(ok);
  return ok;
}

/**
 * Save settings (the card's button and the welcome's): save, mark this tax year confirmed, update the header hint.
 *
 * NOTHING while anything the payslip is priced on is unread (paycalc-unread.js rule 4). The card is locked then; this is for a Save that gets past it.
 * NOTHING EITHER over settings another tab has saved and this one has not shown: they are read onto the card, to be checked.
 * THE PAYSLIP'S PENSION IS NOT SAVED HERE: its box saves itself as it is typed (paycalc-payslip-saving.js). A second writer here went past that
 * one's merge, and over another tab's figure (2 Jan 2027). Save asks for what is not kept yet to be tried again, and says how that went.
 * @param {Function} calculate - Coordinator's calculate() callback.
 * @param {{ unread?: import('./paycalc-unread.js').UnreadPart|null, foldOnSaved?: boolean, settle?: () => 'kept'|'asking'|'not-kept'|'damaged', readAgain?: () => void }} [o]
 *   what of the page is unread; whether a full save folds the card at once (the welcome's, which says its own receipt); `settle`, the payslip on
 *   screen, kept if it was not; `readAgain`, the settings read onto the card again
 * @returns {{ outcome: 'saved'|'partial'|'refused', line: string }}  what happened, in the card's own words. 'partial':
 *   the year is checked, the payslip's own figures not.
 */
export function confirmSettings(calculate, { unread = null, foldOnSaved = false, settle = () => 'kept', readAgain = () => {} } = {}) {
  const fb = document.getElementById('settingsSaveFeedback');
  /** @param {'saved'|'partial'|'refused'} outcome @param {string} line */
  const said = (outcome, line) => { calculate(); return { outcome, line }; };
  if (unread) { const line = notSavedWhileUnread(unread); if (fb) sayOnSettingsCard(fb, line); return said('refused', line); }
  if (settingsChangedElsewhere()) {
    readAgain();
    if (fb) sayOnSettingsCard(fb, CHANGED_ELSEWHERE);
    return said('refused', CHANGED_ELSEWHERE);
  }
  // Nothing is marked confirmed over settings the device did not keep (saveSettings has said so).
  if (!saveSettings()) return said('refused', fb?.textContent || SETTINGS_NOT_SAVED);
  const curP  = periodByNum(currentPeriodNum());
  const curTy = taxYearForPeriod(curP);
  const payslip = settle();
  // If the marks that say this year is confirmed did not keep, the card asks again next time, so say so now.
  markNotLegacy();
  if (!((!taxYearBegun(curTy) || paySetVerified(settingsKey(curTy), '1')) && paySetVerified(SK.setup, '1'))) {
    if (fb) sayOnSettingsCard(fb, SETTINGS_NOT_SAVED);
    return said('refused', SETTINGS_NOT_SAVED);
  }
  document.getElementById('setupBanner')?.classList.add('hidden');
  clearWelcomeWarning();   // the welcome's "⚠ Not saved" is over: this year is checked
  document.getElementById('settingsNewYearNotice')?.classList.add('hidden');
  paintSettingsHint(curTy, curP);
  // A payslip not kept asks the member to act, so its line STAYS and the card stays open. One being ASKED about has its own question up.
  const partial = payslip === 'not-kept' ? '⚠ Settings saved, but this payslip\u2019s figures couldn\u2019t be saved on this device. Try Save again.'
    : payslip === 'damaged' ? '⚠ Settings saved, but this payslip\u2019s saved data is damaged and kept its old pension figure — clear and re-enter this payslip\u2019s hours.'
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
 * The Settings header's collapsed hint for the payslip on screen, on a year with nothing to check; otherwise the
 * markup's own words stand (`paintSettingsForYear`). Run wherever the rate can change: a change of payslip, Save, and a
 * change of GRADE, which re-prices without a Save.
 * @param {TaxYear|null|undefined} ty  the payslip's tax year
 * @param {Period|null|undefined} p    the payslip on screen
 */
export function paintSettingsHint(ty, p) {
  const hintEl = document.getElementById('settingsHint');
  if (!hintEl || !ty || !p || !yearNeedsNoCheck(ty)) return;
  const checked = !!lsGet(settingsKey(ty));   // the ✓ is the member's own check. No tax code: it wrapped at 390px
  setStatus(hintEl, settingsSummary(ty, p).slice(checked ? 0 : 2));
  markSettingsChecked(checked ? 'yes' : '');
}

/** Nothing to ask about a tax year's settings: the member checked it, or it has NOT BEGUN and they are set up. Its tax
 *  codes are not out, so a check now would stand for ever in place of April's. @param {TaxYear} ty */
const yearNeedsNoCheck = ty => !!lsGet(settingsKey(ty)) || (!taxYearBegun(ty) && !!lsGet(SK.setup));

/** The Settings tile's status (paycalc-cards.css): 'yes' green, 'no' orange, '' none (a year over and never checked).
 *  @param {'yes'|'no'|''} state */
const markSettingsChecked = state => { const card = document.getElementById('settingsCard'); if (card) card.dataset.checked = state; };

/** Open or close the Settings card, keeping aria-expanded in sync. @param {boolean} open */
function setSettingsCardOpen(open) {
  const body = document.getElementById('settingsBody');
  // aria-expanded lives on the collapse CONTROL (the chevron): the header is not a button.
  const ctrl = document.getElementById('settingsChevron');
  // A shut body is out of the Tab order, so closing would strand focus: hand it to the chevron, without scrolling.
  if (!open && body?.contains?.(document.activeElement)) ctrl?.focus?.({ preventScroll: true });
  if (ctrl) ctrl.classList.toggle('open', open);
  if (body) body.classList.toggle('open', open);
  if (ctrl) ctrl.setAttribute('aria-expanded', String(open));
}

/** The tax years whose Settings card has been opened for the member this page load: a year not yet checked opens it
 *  ONCE, not on every payslip. */
const _settingsPrompted = new Set();
/** The Settings header's hint as the markup writes it. @type {string|null} */
let _settingsHintDefault = null;

/**
 * Paint what the Settings card and the setup banner say for the payslip on screen — on every change of payslip.
 *
 * - A year the member has CHECKED (`settingsKey`): the setup banner goes, and the header hint is the rate THIS payslip
 *   was paid at, never the year's settled rate over a payslip priced at the old one.
 * - A year NOT yet checked: the hint goes back to the markup's own, so another year's "✓ … £/hr" never stays over it. A
 *   RETURNING member (`SK.setup`) also gets the card opened, once per load per year, with the "New tax year" notice.
 *   Never for a year that is over.
 * - The "New tax year" notice names ONE year, so it goes when another is on screen, or Save would check the wrong one.
 * @param {TaxYear} ty  the payslip's tax year
 * @param {Period|null|undefined} p   the payslip on screen
 */
export function paintSettingsForYear(ty, p) {
  clearWelcomeLine();   // "✓ Settings saved" was about the payslip left behind
  clearCardLine(SETTINGS_SAVED, CHANGED_ELSEWHERE);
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
 * The welcome's list for payslip `p`, from what the Settings card shows (paycalc-welcome.js). Run where the welcome is
 * shown, and after every price, so it follows each edit. No list over settings that could not be read.
 * @param {Period|null|undefined} p  the payslip on screen
 */
export function paintWelcomeFor(p) {
  if (!p || document.getElementById('setupBanner')?.classList.contains('hidden')) return;
  const grades = gradeDaysFor(p).filter(x => x.days > 0).map(x => x.grade);
  const byHand = chosenGrade(getGradeSetting(), p.num), chosen = !!byHand && grades.every(g => g === byHand);
  paintWelcomeDefaults(settingsRead() ? readWelcomeSettings({ grades, chosen, pNum: p.num,
    optedOut: isPensionOptedOut(p), pensionDefault: periodDefaultPension(p) }) : null);
}

/**
 * WHERE THE SETTINGS CARD SITS, AND THE WAY TO IT.
 *
 * On a phone the card leads the work column. From 1024px the decided order is the period band, the payslip check, Hours, then Settings
 * (paycalc.md → Layout decisions), and CSS `order` moves the PAINT, not the FOCUS (WCAG 2.4.3), so the card itself
 * moves in the DOM; paycalc-layouts.css's `order` rules agree with it.
 *
 * The setup banner's `#settingsCard` link opens the card and keeps it in view, then focuses the grade.
 * `openCardNamedByHash` is INJECTED: overlay.js touches `window` at import, and this module is unit-tested in Node.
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
      // A member part-way through the card keeps their place.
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

/** The two boxes' markup defaults, read by the first `loadSettings`: what a setting with nothing stored shows.
 *  @type {string|null} */
let _codeDefault = null, _slDefault = null;

/** Did the last `loadSettings` READ the settings? If not, the page prices nothing and no Settings save writes. */
let _settingsRead = true;
/** False too once a later read of the grade setting was refused: it was answered with the roster's grade, which prices
 *  nothing. @returns {boolean} */
export const settingsRead = () => _settingsRead && gradeSettingRead();

/**
 * Load persisted settings into the form fields. CHECKED reads (paycalc-unread.js): a refused read taken for "nothing
 * saved" would paint the page's defaults (1257L, no student loan, in the scheme), price on them, and let the next
 * Settings edit write them over the member's own. It paints nothing but a blank tax code; the estimate is withheld and
 * the card locked until Try again loads them.
 *
 * EVERY CONTROL IS PAINTED FROM WHAT WAS READ, AN EMPTY ANSWER INCLUDED: this is also the re-read when another tab
 * changes a setting (`again`). "No — still deducted" is stored as '', so skipping a falsy value would leave a cleared
 * loan stop on screen and write it back. A stored '' is painted as '', nothing stored (null) as the markup's default.
 *
 * `again`: a re-read part-way through a visit — it raises no grade question or note and does not open the card.
 * @param {{ again?: boolean }} [o]
 * @returns {boolean} false when a read failed
 */
export function loadSettings({ again = false } = {}) {
  // Read before anything is painted over them.
  const _codeEl = /** @type {HTMLInputElement} */ (document.getElementById('taxCode'));
  const _slEl   = /** @type {HTMLSelectElement} */ (document.getElementById('studentLoan'));
  _codeDefault ??= _codeEl.value;
  _slDefault   ??= _slEl.value;
  const reads = [SK.code, SK.sl, SK.pgLoan, SK.setup, SK.slPaidOff, SK.pensionTimeline, SK.pensionOptOut].map(k => lsGetChecked(k));
  // The grade's own reads and its one-time conversion run only on a full read.
  _settingsRead = reads.every(r => r.ok) && (again ? loadGradeSetting({ mayAsk: false }) : loadGradeSetting());
  if (!_settingsRead) {
    /** @type {HTMLInputElement} */ (document.getElementById('taxCode')).value = '';   // never 1257L posing as theirs
    return false;
  }
  const [code, slRaw, pgRaw, done, _slPaidOff, tlRaw, legacyOut] = reads.map(r => r.value);
  let sl = slRaw, pgLoan = pgRaw;
  _codeEl.value = code != null ? code.toUpperCase() : _codeDefault;
  // Migration: a saved 'postgrad' plan becomes plan 'none' + the separate Postgraduate Loan flag, once — past the write
  // gate, as the opt-out's conversion below. BOTH OR NEITHER: 'none' alone is a member with no loan at all.
  if (sl === 'postgrad') { sl = 'none'; pgLoan = '1'; lsSetBothVerified(SK.sl, sl, SK.pgLoan, pgLoan); }
  _slEl.value = sl ?? _slDefault;
  /** @type {HTMLInputElement} */ (document.getElementById('pgLoanCheck')).checked = pgLoan === '1';
  // A saved payslip the options no longer reach is offered first: a value no option carries selects NOTHING, which
  // calculate() reads as "still deducted".
  const _slPaidOffEl = /** @type {HTMLSelectElement|null} */ (document.getElementById('slPaidOffFrom'));
  if (_slPaidOffEl) {
    if (_slPaidOff) offerRecordedPayslip(_slPaidOffEl, parseInt(_slPaidOff, 10));
    _slPaidOffEl.value = _slPaidOff ?? '';   // '' is "No — still deducted", the markup's first option
  }
  // ── PENSION STATUS: convert the retired boolean, then paint the controls ──
  // The flag reads as its spell whether or not this is kept (`timelineFrom`): the next save stores it, or the next load
  // tries again. Past the write gate, as every conversion a load runs (paycalc-store-parity.test.mjs says why).
  const _curP = periodByNum(todaysPeriodNum());
  const _tl = timelineFrom(tlRaw, legacyOut);
  if (tlRaw === null && legacyOut === '1') lsSetVerified(SK.pensionTimeline, serialisePensionTimeline(_tl));
  // The TICK states today's position; the SELECT states when the current spell began.
  const _optOutEl = /** @type {HTMLInputElement|null} */ (document.getElementById('pensionOptOutCheck'));
  if (_optOutEl) _optOutEl.checked = optOutStartsAt(_tl) !== null;
  buildPensionFromSelect(_tl);
  // As painted, and as stored once the conversions above have run.
  for (const [k, shown] of /** @type {[string, string][]} */ ([[SK.code, _codeEl.value], [SK.sl, _slEl.value], [SK.pgLoan, pgLoan === '1' ? '1' : ''],
    [SK.slPaidOff, _slPaidOffEl?.value ?? ''], [SK.pensionTimeline, _optOutShown()]])) noteSetting(k, shown);
  // Today's default, so the box is never left on static text; loadPeriodData paints the payslip's own a moment later.
  // Not on a re-read: the box is then the payslip's on screen, and may hold a figure not yet saved.
  if (!again) {
    /** @type {HTMLInputElement} */ (document.getElementById('pensionAmt')).value =
      isPensionOptedOut(_curP) ? '0.00' : periodDefaultPension(_curP).toFixed(2);
    applyPensionOptOutUI(_curP);
  }
  // Closed in the HTML; opened only for a first-time user, on a first look.
  if (!done) {
    if (!again) setSettingsCardOpen(true);
  } else {
    // One-time: a member set up before per-tax-year confirmation has SK.setup but no per-year flag, so mark the tax
    // years already begun as confirmed. ONCE, and only for them: a year ADDED LATER must get its "New tax year" banner
    // (rates change every April). CHECKED: a refused read is not "no flag"; nothing is marked, and the next load asks
    // again.
    const migratedKey = setupYearsKey();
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
