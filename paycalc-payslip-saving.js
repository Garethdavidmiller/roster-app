// @ts-check
/**
 * paycalc-payslip-saving.js — the payslip on screen, kept: loaded, saved, cleared, and what is said about it.
 *
 * Owns: `autosave`, a payslip's load and Clear; what this form was last in step with, so a save MERGES with another
 * tab's (rules: paycalc-period-merge.js); the figures a device refused, held until they can be saved; the page going
 * unread, and Try again; what another tab wrote; and the status line under the payslip (rules: paycalc-save-line.js).
 * Does NOT own: how a field persists (paycalc-form-data.js), the write gate itself (paycalc-store.js), pricing, or which
 * payslip is on screen (paycalc-app.js, which hands in the pass and the page it repaints).
 *
 * ORDER MATTERS, AND IS THE CALLER'S. A payslip opens `leave` → `readFor` → `load` → `bringBack`: what is typed is kept
 * before the form is repainted, and the write gate is set for the payslip arriving before anything may write.
 * Tests: test/paycalc-payslip-saving.test.mjs; e2e/paycalc-saving.spec.js, -unread, -calendar-fill; the rules' own files hold theirs.
 */

import { taxYearForPeriod } from './paycalc-calc.js';
import { lsAvailable, lsGetChecked } from './ls.js';
import { setUnread, unreadNow, paySetVerified, payDel, payDelVerified } from './paycalc-store.js';
import { currentPeriodNum, periodByNum } from './paycalc-periods.js';
import {
  applyPensionOptOutUI, periodDefaultPension, updateRateForPeriod, updateYtdForTaxYear, paintSettingsForYear, loadSettings, settingsRead,
} from './paycalc-settings.js';
import { updateRosterHint } from './paycalc-roster-hint.js';
import { giveRow, isCalendars, isTouched, ownersNow, putOwners, forgetOwners, readOwners, noteSavedOwners, snapKey } from './paycalc-row-owner.js';
import { runCalcBackPay, syncBackPayForViewedYear } from './paycalc-backpay.js';
import { confirmDialog } from './overlay.js';
import { SK, pcPrefix, periodKey, parseSavedPeriod, ytdPayKey, ytdTaxKey, ytdSrcKey } from './paycalc-migrations.js';
import { HM_PAIRS, moneyFieldText } from './paycalc-format.js';
import { commitFocusedField, hmPair } from './paycalc-inputs.js';
import { emptyPeriodData, readFormData, writeFormData, planSettingWrite } from './paycalc-form-data.js';
import { planPeriodSave, periodSaveQuestion, fieldsOfUnits, formChangedSince } from './paycalc-period-merge.js';
import { takeDownSatWarn } from './paycalc-hours-inputs.js';
import { setStatus } from './status-text.js';
import { createClearConfirm } from './paycalc-clear-confirm.js';
import { createSaveLine, saveStatusWords, settingsReread } from './paycalc-save-line.js';
import { unreadLine, unreadPart, paintUnread } from './paycalc-unread.js';
import { refreshYtdSrc } from './paycalc-ytd-card.js';
import { setDisclosure } from './paycalc-disclosures.js';
import { unsavedCalendarCats } from './paycalc-calendar-figures.js';

/**
 * @param {{ adj: ReturnType<typeof import('./paycalc-hours-inputs.js').createAdjSign>, calculate: () => void, showPayslip: () => void,
 *   repaintSheets: () => void, forgetCheck: (num: number) => void }} deps
 *   adj — the adjustment's sign; calculate — the page's one pass; showPayslip — read the payslip on screen again; repaintSheets — the
 *   picker sheets' faces, which a set `value` does not repaint; forgetCheck — the payslip check's answers go with a Clear
 */
export function createPayslipSaving({ adj, calculate, showPayslip, repaintSheets, forgetCheck }) {
  /** The form on screen, as a save would store it. `diskRaw` is the caller's CHECKED read: while an opt-out locks
   *  the box, its pension is kept, not the lock's £0.00. Never a second, unchecked read: its failure would store
   *  null over it. @param {number} pNum @param {string|null} diskRaw */
  const _readForm = (pNum, diskRaw) => { const p = periodByNum(pNum);
    return readFormData({ adjNegative: adj.negative, periodDefaultPension: p ? periodDefaultPension(p) : null,
      savedPension: parseSavedPeriod(diskRaw).data?.pension ?? null }); };

  /** WHAT IS SAVED IS WHAT IS ON SCREEN, a row the calendar has emptied included: kept from the saved copy instead (v31.84, for an hour), its hours came
   *  back as the member's own beside the day they had moved to, and were paid twice. Where that row was the last, "No special-rate hours" is ticked
   *  with it, the calendar's none checked (as `fillFromRoster` does): all noughts alone would take the whole payslip out of the year so far. */
  function _tickCalendarsNone() {
    const was = parseSavedPeriod(_base.raw).data;
    const empty = HM_PAIRS.every(({ hId, mId }) => { const r = hmPair(hId, mId); return !(r.h > 0) && !(r.m > 0); });   // no HOURS: a “0” typed in a box is none
    if (was && empty && HM_PAIRS.some(({ cat, hId, mId }) => !isTouched(cat) && (Number(was[hId]) > 0 || Number(was[mId]) > 0))) {
      const tick = /** @type {HTMLInputElement|null} */ (document.getElementById('noSpecialCheck')); if (tick) tick.checked = true;
    }
  }

  // ── TWO TABS, ONE PAYSLIP (paycalc-period-merge.js): `_base` is the stored payslip this form was last in step
  // with. A save merges against it, so a stale tab never writes over another's; what both changed is asked about.
  /** @type {{ raw: string|null }} */
  let _base = { raw: null };
  let _asking = false;   // a merge question is open: no save until it is answered
  /** Figures a page gone unread has on screen only, for Try again: a merge answer refused (`_answer`), or the form
   *  under "Not saved" (`_becomeUnread`).
   *  `taken`: the rows of `data` that came from storage, whose each is the note's to say.
   *  @typedef {{ pNum: number, baseRaw: string|null, data: Record<string, any>, owners: ReturnType<typeof ownersNow>, taken?: string[] }} HeldForm */
  /** @type {HeldForm|null} */
  let _held = null;
  /** Figures the device refused on a payslip since left, by its number: put back, and saved again, when it is next opened.
   *  Until then nothing else holds them. @type {Map<number, HeldForm>} */
  const _leftUnsaved = new Map();
  /** The payslip whose figures the form holds. */
  let _formPNum = 0;
  /** The figures typed on `pNum` are on this page alone. @param {number} pNum */
  const _onScreenOnly = (pNum) => _leftUnsaved.has(pNum) || (pNum === _formPNum && (_asking || !!_held || (_line.aboutForm && !unreadNow())));
  /** `readFor`'s Year to Date read. What could not be READ is the write gate's (`setUnread`), set only in
   *  this file: while it is set nothing is priced and every pay-data write is refused. */
  let _ytdRead = true;
  /** Did the last `calculate` price the payslip, so the calendar's figures on screen were counted in an estimate? */
  let _priced = false;
  /** Asked each time it is said, never kept: the line that followed a refused save spoke of hours that save had taken off (1 Jan 2027).
   *  @param {number} pNum @returns {{ unsavedShown: number, gone: string[] }} the calendar figures on screen that are not saved; the rows saved that it no longer has */
  const _calendarNow = (pNum) => { const { unsaved, gone } = unsavedCalendarCats(pNum); return { unsavedShown: unsaved.size, gone: gone.filter(cat => !isTouched(cat)) }; };
  // The saved blob was CORRUPT: only typing (as the warning says) or "Fill from calendar" may replace it, so the
  // background fetch must not autosave a suggestion over it.
  let _periodLoadWasCorrupt = false;
  /** The "not saved" line, its Retry and its live region (rules: paycalc-save-line.js). */
  const _line = createSaveLine();
  /** Is there work on screen only? (paycalc-app.js → `_payBusy`) */
  const busy = () => _asking || !!_held || !!_leftUnsaved.size || (!!_line.text && !unreadNow())
      || [.../** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('[data-not-kept]'))].some(box => box.offsetParent);
  const NOT_SAVED = '⚠ Not saved — try again';
  const NOT_SAVED_ASK = '⚠ Not saved — this payslip was also changed in another tab';
  /**
   * A write that did not land, said. WHILE ANYTHING IS UNREAD the line stays the unread one with its Try again: a
   * "Not saved" whose Retry is a save the gate refuses would take its place, and nothing could end the state.
   *  @param {number} pNum @param {string} text @param {'form'|'setting'} [from] @param {(() => void) | null} [retry] @param {string[]} [fields]
   */
  const _notSaved = (pNum, text, from = 'form', retry = null, fields = []) => {
    const unread = unreadNow();
    if (unread) _line.fail(unreadLine(unread), { retry: _loadAgain });
    else _line.fail(text, { from, retry, fields });
    updateSaveStatus(pNum);
  };
  /** The boxes showing the calendar's figure rather than a typed one. */
  const _calendarsFields = () => new Set(HM_PAIRS.filter(({ cat }) => isCalendars(cat)).flatMap(({ hId, mId }) => [hId, mId]));

  /** Bring the form up to the units a merge took from storage, whose each is included; every other box is left alone.
   *  @param {number} pNum @param {Record<string, any>} data @param {string[]} unitIds */
  function _applyFromDisk(pNum, data, unitIds) {
    if (!unitIds.length) return;
    const only = fieldsOfUnits(unitIds);
    const { adjNegative } = writeFormData(data, { only });
    readOwners(pNum, unitIds);
    if (only.has('otherAdj')) { adj.negative = adjNegative; adj.paint(); }
    if (only.has('pension')) {
      const p = periodByNum(currentPeriodNum());
      if (data.pension == null) _paintDefaultPension(p);
      applyPensionOptOutUI(p);   // an opt-out read since keeps its lock and its £0.00
    }
  }

  /** Store `data` and say "saved" only once it reads back. @param {number} pNum @param {Record<string, any>} data
   *  @param {string[]} fromDisk @returns {boolean} */
  function _commit(pNum, data, fromDisk) {
    const json = JSON.stringify(data);
    if (!paySetVerified(periodKey(pNum), json)) { _notSaved(pNum, NOT_SAVED, 'form', autosave); return false; }
    _base = { raw: json };
    _line.stored();
    _applyFromDisk(pNum, data, fromDisk);
    noteSavedOwners(pNum);
    updateSaveStatus(pNum);
    return true;
  }

  // ── A MERGE ANSWER REFUSED WHILE UNREAD IS HELD, NOT DROPPED. The page can go unread while the question is open,
  // and Try again repaints the form from STORAGE, dropping what the member typed and chose to keep. So the answer
  // is held with the stored version it was merged against, then painted back and saved as an edit once the same
  // payslip has been READ. A payslip changed again elsewhere is merged and asked afresh.
  /** Commit a merge answer; held if the gate refused it because the page went unread.
   *  @param {number} pNum @param {string|null} baseRaw @param {Record<string, any>} data @param {string[]} fromDisk */
  function _answer(pNum, baseRaw, data, fromDisk) {
    if (!_commit(pNum, data, fromDisk) && unreadNow()) _held = { pNum, baseRaw, data, owners: ownersNow(), taken: fromDisk };
  }
  /** After a fresh load that READ: paint the held answer back and save it as an edit would.
   *  @param {HeldForm} held */
  function _reapplyHeld(held) {
    _base = { raw: held.baseRaw };   // the version the answer was merged against, so a later change still asks
    adj.negative = writeFormData(held.data).adjNegative;
    putOwners(held.owners); readOwners(held.pNum, held.taken ?? []);
    const p = periodByNum(held.pNum);
    _paintDefaultPension(held.data.pension == null ? p : null);
    if (p) applyPensionOptOutUI(p);
    adj.paint();
    autosave();
  }

  /** Has `data` work in it that is nowhere but here? The calendar's figures are nobody's work while they are only shown; a save the device REFUSED was of
   *  them too, so a Fill it would not keep is not lost by looking at another payslip (1 Jan 2027). @param {Record<string, any>} data */
  const _unkept = (data) => formChangedSince(_base, data, _line.retry === autosave ? undefined : _calendarsFields());

  /** The payslip on screen is being left: keep what the device would not. */
  function _keepUnsaved() {
    if (_held) { _leftUnsaved.set(_held.pNum, _held); return; }
    if (!_formPNum || unreadNow() || !_line.aboutForm) return;
    const data = _readForm(_formPNum, _base.raw);
    if (_unkept(data)) _leftUnsaved.set(_formPNum, { pNum: _formPNum, baseRaw: _base.raw, data, owners: ownersNow() });
  }
  /** …and is opened again. @param {number} pNum */
  function _bringBackUnsaved(pNum) {
    const left = _leftUnsaved.get(pNum);
    if (!left) return;
    _leftUnsaved.delete(pNum);
    if (unreadNow()) _held = left; else _reapplyHeld(left);
  }

  /** Save the form on screen into payslip `pNum`, merged with any other tab's save. @param {number} pNum */
  function _savePeriod(pNum) {
    if (_asking || unreadNow()) return;   // keeps the unread line and its Try again (paycalc-unread.js rule 4)
    // A CHECKED read: refused storage reads null too, which the merge takes for "nothing saved".
    const disk = lsGetChecked(periodKey(pNum));
    if (!disk.ok) { _notSaved(pNum, NOT_SAVED, 'form', autosave); return; }
    const diskRaw = disk.value;
    _tickCalendarsNone();
    const plan = planPeriodSave({ base: _base, diskRaw, form: _readForm(pNum, diskRaw), suggested: _calendarsFields() });
    if (plan.kind === 'write') { _commit(pNum, plan.data, plan.fromDisk); return; }
    // Nothing there, in a browser that will not keep anything: not a clear, so no question.
    if (plan.kind === 'cleared' && !lsAvailable()) { _notSaved(pNum, NOT_SAVED, 'form', autosave); return; }
    _notSaved(pNum, NOT_SAVED_ASK);
    _asking = true;
    // A dismissal is "not now": nothing is written, and the next edit asks again.
    confirmDialog({ ...periodSaveQuestion(plan), dismissResult: null }).then((keepMine) => {
      _asking = false;
      if (keepMine === null || currentPeriodNum() !== pNum) return;
      const again = lsGetChecked(periodKey(pNum));
      if (!again.ok) { _notSaved(pNum, NOT_SAVED, 'form', autosave); return; }   // cannot tell whether it changed
      if (again.value !== diskRaw) { autosave(); return; }   // changed again while asking: ask afresh
      if (plan.kind === 'conflict') {
        // The form as it is NOW: leaving the box to answer can finish what was typed (Saturday's cap, "7.5").
        const now = planPeriodSave({ base: _base, diskRaw, form: _readForm(pNum, diskRaw), suggested: _calendarsFields() });
        if (keepMine && now.kind !== 'cleared' && now.kind !== 'unreadable') _answer(pNum, diskRaw, now.kind === 'conflict' ? now.mine : now.data, now.fromDisk);
        else _answer(pNum, diskRaw, plan.theirs, [...plan.fromDisk, ...plan.conflicts.map(c => c.unit.id)]);
      } else if (keepMine) _answer(pNum, diskRaw, _readForm(pNum, again.value), []);
      else if (plan.kind === 'cleared') loadPeriodData(pNum);   // leave it cleared
      else return;                                              // unreadable, "Not now": the screen keeps its figures
      runCalcBackPay();
      calculate();
    });
  }

  function autosave() {
    const pNum = currentPeriodNum();   // SAVED before calculate(): HPP and the year card read storage
    _savePeriod(pNum);
    // After the save: "Replace with calendar values" asks what is the MEMBER'S, typed or SAVED, so refreshed
    // before it, emptying the last box would leave "Replace" over nothing of theirs.
    updateRosterHint();
    runCalcBackPay();   // the lump accrues from SAVED hours
    calculate();
  }

  // ── ANOTHER PAGE WROTE (one listener: two would each run on another tab's clear(), `key: null`). Another tab, whose
  // writes arrive as `storage` events; or a LATER page of this tab, where Back brings this one back as it was left: a
  // kept page is frozen and hears none of them, so its return reads everything again, as a clear() does.
  // A SETTING, or this year's Year to Date figures: read them again, or this tab prices on, and shows, the
  // old ones. `again`: no grade question mid-visit. The payslip is reloaded too, except over figures on screen only (`settingsReread`,
  // paycalc-save-line.js).
  // THE PAYSLIP ON SCREEN: brought up to date now where nothing this tab changed is in the way. Only a prompt:
  // `_savePeriod` checks storage itself, as a tab can miss the event.
  // ANY OTHER PAY FIGURE of this member's (the premium, back pay, another payslip's hours): the cards and the take-home
  // are worked out again from what is stored, and the payslip on screen is left alone.
  /** THE NOTE OF WHOSE EACH FIGURE IS comes just after the payslip it is about: the rows showing what is saved take its word, or another
   *  window's calendar figure stayed this one's "typed", and a day then taken off the calendar was still paid (1 Jan 2027). @param {number} pNum */
  function _takeNotesWord(pNum) {
    const saved = parseSavedPeriod(_base.raw).data;
    if (!saved || unreadNow() || lsGetChecked(periodKey(pNum)).value !== _base.raw) return;   // not in step yet: taking the figures asks for itself
    const form = _readForm(pNum, _base.raw);
    readOwners(pNum, HM_PAIRS.filter(({ cat, hId, mId }) => !isTouched(cat) && form[hId] === (saved[hId] ?? 0) && form[mId] === (saved[mId] ?? 0)).map(hm => hm.cat));
    calculate(); updateRosterHint();
  }
  /** @param {string|null} key */
  const _writtenElsewhere = (key) => {
    const pNum = currentPeriodNum(), p = periodByNum(pNum);
    const ty = p ? taxYearForPeriod(p) : null;
    const watched = [...Object.values(SK), ...(ty ? [ytdPayKey(ty), ytdTaxKey(ty), ytdSrcKey(ty)] : [])];
    const reread = settingsReread({ key, watched, unread: !!unreadNow(), lineText: _line.text, asking: _asking });
    if (reread === 'all') { _loadSettingsAgain(); showPayslip(); return; }
    if (reread) _rereadSettingsAround(p, ty);
    if (key === snapKey(pNum)) { _takeNotesWord(pNum); return; }
    if (key !== null && key !== periodKey(pNum)) {
      if (!reread && key.startsWith(pcPrefix()) && !unreadNow()) { if (syncBackPayForViewedYear()) calculate(); else _becomeUnread('backpay'); }
      return;
    }
    if (_asking) return;   // the answer reads the payslip again itself
    const disk = lsGetChecked(periodKey(pNum));
    if (!disk.ok) return;                 // unread is not "cleared"
    const diskRaw = disk.value;
    if (diskRaw === _base.raw) return;
    const form = _readForm(pNum, diskRaw), suggested = _calendarsFields();
    const plan = planPeriodSave({ base: _base, diskRaw, form, suggested });
    // Cleared elsewhere: the lump accrues from SAVED hours, so it re-prices.
    if (plan.kind === 'cleared' && !formChangedSince(_base, form, suggested)) { loadPeriodData(pNum); runCalcBackPay(); return; }
    if (plan.kind !== 'write') return;   // a conflict, a clear over edits, or damage: the next save asks
    _base = { raw: diskRaw };
    _applyFromDisk(pNum, plan.data, plan.fromDisk);
    updateSaveStatus(pNum);
    runCalcBackPay();
    calculate();
    updateRosterHint();
  };
  window.addEventListener('storage', (e) => _writtenElsewhere(e.key));
  window.addEventListener('pageshow', (e) => { if (e.persisted) _writtenElsewhere(null); });
  /** A SETTING changed: carry only `fields` into this payslip's saved entries, then re-price (`autosave` would save
   *  the calendar's suggestion too). A write that reads back moves `_base`, or the next merge takes this tab's
   *  setting for another tab's.
   *  @param {string[]} fields */
  const persistSetting = (fields) => function persist() { const pNum = currentPeriodNum();
    if (unreadNow()) { calculate(); return; }   // keeps the unread line and its Try again
    const all = _line.settingFields(fields);   // with any refused before, so a "saved" covers it too
    const disk = lsGetChecked(periodKey(pNum));
    const plan = disk.ok ? planSettingWrite({ diskRaw: disk.value, baseRaw: _base.raw, formNow: _readForm(pNum, disk.value), fields: all }) : null;
    // Never "saved" over a write the device did not keep. Nothing to carry (`write: null`) counts as kept, or
    // "Not saved" would stay up over a payslip with nothing left to save.
    if (!plan || (plan.write && !paySetVerified(periodKey(pNum), plan.write))) _notSaved(pNum, NOT_SAVED, 'setting', persist, all);
    else { if (plan.write) _base = { raw: plan.base }; _line.settingStored(all); updateSaveStatus(pNum); }
    calculate(); };

  /**
   * Save settings' question of the payslip on screen: is what it shows kept? What is not is saved again first, and a clash with another tab asked
   * about again. Never a write where nothing was waiting: this tab may be behind another's. NEVER A CLEAR: the line one leaves has its own Try again,
   * and Save settings is not a yes to emptying the payslip.
   * @returns {'kept'|'asking'|'not-kept'|'damaged'}
   */
  function settle() {
    const waiting = () => !!_line.text && _line.retry !== clearPeriod;
    if (waiting() && !unreadNow()) (_line.retry ?? autosave)();
    if (_asking) return 'asking';
    const disk = lsGetChecked(periodKey(currentPeriodNum()));
    return waiting() ? 'not-kept' : parseSavedPeriod(disk.value).error ? 'damaged' : 'kept';
  }

  /** Paint payslip `p`'s own default pension into the field; no payslip, no paint. @param {any} p */
  function _paintDefaultPension(p) {
    const pa = /** @type {HTMLInputElement | null} */ (document.getElementById('pensionAmt'));
    if (pa && p) pa.value = periodDefaultPension(p).toFixed(2);
  }

  /** The settings again, mid-visit. The picker sheets repaint their triggers: setting a `value` does not. */
  const _loadSettingsAgain = () => { if (loadSettings({ again: true })) repaintSheets(); };

  /** The settings and Year to Date figures read again AROUND a payslip whose figures are on screen only: its boxes and
   *  the line about them stay. On a page gone unread, Try again reads the rest.
   *  @param {import('./paycalc-periods.js').Period|undefined} p @param {import('./paycalc-calc.js').TaxYear|null} ty */
  function _rereadSettingsAround(p, ty) {
    if (!settingsRead()) return;   // Try again's to load
    _loadSettingsAgain();
    if (unreadNow() || !p || !ty) return;
    updateRateForPeriod(ty, p);
    const figuresRead = updateYtdForTaxYear(ty);
    _ytdRead = refreshYtdSrc(ty, { figuresRead }) && figuresRead;
    paintSettingsForYear(ty, p);
    // The pension box is the payslip's: only a lock taken off elsewhere is painted over, with its own figure.
    const amt = /** @type {HTMLInputElement|null} */ (document.getElementById('pensionAmt'));
    if (amt?.disabled) amt.value = moneyFieldText(parseSavedPeriod(_base.raw).data?.pension ?? periodDefaultPension(p));
    applyPensionOptOutUI(p);
    runCalcBackPay();
    if (_ytdRead) calculate(); else _becomeUnread('ytd');   // settings refused: calculate() says so itself
  }

  /** Try again: the settings, where unread, then the payslip, afresh. */
  function _loadAgain() {
    if (!settingsRead() && loadSettings()) repaintSheets();
    showPayslip();   // which puts back anything held
  }
  /** A read refused while PRICING (the January premium, `readPayslipHpp`): the page goes unread, as at a load, with
   *  the figures typed under "Not saved" held for Try again.
   *  @param {import('./paycalc-unread.js').UnreadPart} part */
  function _becomeUnread(part) {
    const pNum = currentPeriodNum(), data = _readForm(pNum, _base.raw);
    if (_line.aboutForm && !unreadNow() && _unkept(data)) _held = { pNum, baseRaw: _base.raw, data, owners: ownersNow() };
    setUnread(part); _periodLoadWasCorrupt = true;
    _line.fail(unreadLine(part), { retry: _loadAgain });
    paintUnread(part); updateSaveStatus(currentPeriodNum()); calculate();
  }

  /** @param {number} pNum @param {{ ok: boolean, value: string|null }} [_read]  its entries, read by the caller */
  function loadPeriodData(pNum, _read = lsGetChecked(periodKey(pNum))) {
    /** @type {any} */
    let d = emptyPeriodData();
    // CORRUPT is not missing: unreadable entries must not pose as an empty form, or the member could type over them
    // unknowing. The form loads empty, nothing is deleted until they type, and updateSaveStatus says so. A read
    // storage REFUSED is neither: it is unread, so nothing is priced or written until Try again reads it.
    const _raw = _read.value;
    const _parsed = parseSavedPeriod(_raw);
    if (_parsed.data) d = _parsed.data;
    _base = { raw: _raw };
    _formPNum = pNum;
    _held = null;   // `_keepUnsaved` has it
    _line.reset();
    const _unread = unreadPart({ entriesRead: _read.ok, ytdRead: _ytdRead, settingsRead: settingsRead() });
    setUnread(_unread);   // nothing writes to pay data until this is null
    if (_unread) _line.fail(unreadLine(_unread), { retry: _loadAgain });
    _periodLoadWasCorrupt = !!_parsed.error || !!_unread;   // gates the background fetch's auto-apply
    adj.negative = writeFormData(d).adjNegative; takeDownSatWarn();
    readOwners(pNum);
    // No pension saved: this payslip's own default, by its payday's step and any joining pro-rate.
    const _pObj = periodByNum(pNum);
    _paintDefaultPension(d.pension == null ? _pObj : null);
    // The pension LOCK follows the viewed payslip. AFTER the paint above and BEFORE calculate(), or a payslip
    // holding a saved figure is priced WITH that deduction beside a locked £0.00.
    if (_pObj) applyPensionOptOutUI(_pObj);
    paintUnread(_unread);   // after the opt-out's lock, which releasing leaves as it is
    adj.paint();
    // Open "more options" when extras are saved; setDisclosure keeps aria-expanded and the arrow in step.
    const hasExtras = !!(d.slSkip || d.otherAdj);
    setDisclosure('hoursShowMore', 'hoursExtra', hasExtras);
    updateSaveStatus(pNum);
    calculate();
    // Again AFTER the values are written: onPeriodChange's call compared against the PREVIOUS period's hours.
    updateRosterHint();
  }

  /** @param {number} pNum */
  function updateSaveStatus(pNum) {
    const el = /** @type {HTMLElement} */ (document.getElementById('saveStatus'));
    _paintSaveStatus(el, pNum);   // the words first: they are what the live region speaks
    _line.paint({ statusEl: el, retryBtn: document.getElementById('saveRetryBtn'), liveEl: document.getElementById('saveStatusLive') });
  }
  /** The status line's words (`saveStatusWords`). @param {HTMLElement} el @param {number} pNum */
  function _paintSaveStatus(el, pNum) {
    const read = _line.text ? null : lsGetChecked(periodKey(pNum));
    const raw = read && (read.ok ? read.value : _base.raw);   // refused: the copy last read or written
    const { unsavedShown, gone } = _calendarNow(pNum);
    const ownToo = HM_PAIRS.some(({ cat, hId, mId }) => !isCalendars(cat) && [hId, mId].some(id => /** @type {HTMLInputElement} */ (document.getElementById(id)).value.trim()));
    const { text, cls } = saveStatusWords({ failure: _line.text, saved: raw ? parseSavedPeriod(raw) : null,
      defaultPension: periodDefaultPension(periodByNum(pNum)),
      unsavedShown, gone, ownToo, counted: _priced, canSave: unsavedShown === 0 || lsAvailable() });   // the probe WRITES
    setStatus(el, text);
    el.className = `save-status ${cls}`;
    // Nothing saved and no calendar figure on screen: nothing to clear, so no red act beside the words that say so.
    const clear = document.getElementById('clearBtn');
    if (!clear) return;
    const held = document.activeElement === clear;
    clear.hidden = !_line.text && !raw && unsavedShown === 0;
    if (held && clear.hidden) el.focus({ preventScroll: true });
  }

  // The two-tap "Clear all entries" (rules: paycalc-clear-confirm.js).
  const _clearConfirm = createClearConfirm(document.getElementById('clearBtn'), clearPeriod);
  // Retry runs the write that failed again: the last edit, the setting, or the clear.
  document.getElementById('saveRetryBtn')?.addEventListener('click', () => _line.retry?.());
  // On hide, commit the field in hand, so a figure that commits only on `change` survives a page that never returns.
  // (An armed Clear disarms itself then: two-tap.js → whenLeft.)
  document.addEventListener('visibilitychange', () => { if (document.hidden) commitFocusedField(); });

  /** An Undo has put the calendar's own hours back in a row, as typing them would: the row is the calendar's again, once they are SAVED. Refused, or asked
   *  about, they stay the member's, as work that is not to be lost or passed over. @param {string} cat */
  function handBack(cat) {
    if (_asking || unreadNow() || _line.aboutForm) return;
    giveRow(cat, 'calendar');
    noteSavedOwners(currentPeriodNum());
    calculate(); updateRosterHint();
  }

  /** Clear the payslip on screen: the confirmed second tap. */
  function clearPeriod() {
    const pNum = currentPeriodNum();
    if (unreadNow()) return;   // keeps the unread line, never "Couldn't clear"
    // A CLEAR IS CHECKED. False means "not confirmed", not "not deleted", so read again: gone is a clear, still
    // there says so, and a failed read says it could not be checked.
    if (!payDelVerified(periodKey(pNum))) {
      const after = lsGetChecked(periodKey(pNum));
      if (!after.ok || after.value !== null) {
        loadPeriodData(pNum);
        if (after.ok) _notSaved(pNum, "⚠ Couldn’t clear this payslip — its saved entries are still there. Try again", 'form', clearPeriod);
        else _notSaved(pNum, "⚠ Couldn’t check this payslip was cleared. Try again", 'form', clearPeriod);
        return;
      }
    }
    _base = { raw: null };
    _line.stored();
    payDel(snapKey(pNum));
    // BEFORE blanking: programmatic writes fire no 'input', so a fetch in flight would refill the cleared fields.
    for (const { cat } of HM_PAIRS) giveRow(cat, 'member');
    forgetCheck(pNum);
    writeFormData(emptyPeriodData()); takeDownSatWarn();
    _paintDefaultPension(periodByNum(pNum));   // writeFormData leaves a null pension blank
    adj.negative = false;
    adj.paint();
    updateSaveStatus(pNum);
    runCalcBackPay();   // the lump accrues from SAVED hours, just deleted
    calculate();
    // So rows don't keep a ✓ against now-empty fields.
    updateRosterHint();
  }

  /**
   * Payslip `p`'s Year to Date figures and saved entries, each CHECKED: unread figures withhold the estimate, never price it.
   * THE WRITE GATE IS SET FOR THIS PAYSLIP before anything below may write: judged by the payslip left behind, it
   * could refuse a Year to Date stamp this one allows, and a late stamp can file the figures against another
   * payslip (ytdSourceToStamp). The entries are read once, here, and handed to `load`.
   * @param {import('./paycalc-calc.js').TaxYear} ty @param {import('./paycalc-periods.js').Period} p
   */
  function readFor(ty, p) {
    const figuresRead = updateYtdForTaxYear(ty), entries = lsGetChecked(periodKey(p.num));
    setUnread(unreadPart({ entriesRead: entries.ok, ytdRead: figuresRead, settingsRead: settingsRead() }));
    _ytdRead = refreshYtdSrc(ty, { figuresRead }) && figuresRead;
    return entries;
  }

  return {
    autosave, persistSetting, settle, readAgain: () => _writtenElsewhere(null), readFor, busy, load: loadPeriodData, handBack, bringBack: _bringBackUnsaved, becomeUnread: _becomeUnread,
    /** The payslip on screen is about to be painted afresh. READ AGAIN by the page (another window's setting, Try again), it is not left, and a row emptied stays so.
     *  @param {{ again?: boolean }} [o] */
    leave({ again = false } = {}) { _keepUnsaved(); if (!again) forgetOwners(); },
    onScreenOnly: _onScreenOnly, loadWasCorrupt: () => _periodLoadWasCorrupt, ytdRead: () => _ytdRead, disarmClear: () => _clearConfirm.reset(),
    /** Are the calendar's hours in the estimate on screen, though not saved? */
    countsCalendar: () => _priced && _calendarNow(currentPeriodNum()).unsavedShown > 0,
    /** The status line after a pass. @param {{ priced: boolean }} pass  it priced the payslip */
    passed: ({ priced }) => { _priced = priced;
      _paintSaveStatus(/** @type {HTMLElement} */ (document.getElementById('saveStatus')), currentPeriodNum()); },
  };
}
