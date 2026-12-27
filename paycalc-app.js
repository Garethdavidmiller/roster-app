// @ts-check
/**
 * paycalc-app.js — Pay Calculator coordinator for paycalc.html.
 *
 * Owns: onPeriodChange, WHEN the page is priced (`calculate`), autosave, WHEN a period is saved and loaded, INIT
 * and event wiring. The rest lives in: paycalc-periods.js (period arithmetic, Year to Date source rules) ·
 * -settings.js (grade, settings, the rate) · -roster-hint.js · -hpp.js, -hpp-reads.js, -hpp-card.js, -hpp-confirm.js ·
 * -backpay.js · -card-inputs.js, -hours-inputs.js, -settings-inputs.js (what each card's controls re-run) ·
 * -price-and-paint.js · -calc.js (pay maths, and what a payslip is priced on: takeHomeInputs) · -form-data.js (how a
 * field persists) · -period-merge.js (two tabs) · -breakdown.js (result card) · -sticky-total.js · -ytd-card.js ·
 * -money-banner.js · -clear-confirm.js · -save-line.js · -payslip-header.js.
 * A new RULE belongs in one of those, not here: coordinator-ratchet.test.mjs holds this file's size.
 *
 * The body is an exported init(), called by paycalc-boot.js (CSP blocks inline module scripts), so importing this
 * runs nothing and the sign-in gate can early-`return`.
 */

import { initSelectSheets } from './select-sheet.js';
import { formatISO } from './date-format.js';
import { taxYearForPeriod } from './paycalc-calc.js';
import { resetOverrides, getOverridesFetchState, getRosterSuggestion } from './paycalc-roster-suggestions.js';
import { lsGet, lsKeys, lsAvailable, lsGetChecked, requestPersistentStorage } from './ls.js';
import { setUnread, unreadNow, paySetVerified, payDel, payDelVerified } from './paycalc-store.js';
import { getSession, ensureNamedSession, reconcileExpiredIdentity, getFirebaseAuthError } from './session.js';
import { requirePage, navGatesFor } from './auth-policy.js';
import { getAuthSnapshot } from './auth-state.js';
import { paintRoleCard, PAYCALC_SIGN_IN_ABOUT } from './paycalc-role-card.js';
import { signOutAndLeave, reloadForIdentity } from './page-session.js';
import { startPage } from './page-start.js';
import {
  getPeriods, currentPeriodNum, periodByNum, viewedPeriod,
  updateBhRows, buildPeriodSelect,
  updateTyTabs, prevPeriod, nextPeriod,
  setEarliestVisiblePeriod, visiblePeriods,
  _setSelectPeriod, appendPayslipOptions, payslipsShownTo, todaysVisiblePeriodNum,
} from './paycalc-periods.js';
import { payCalculatorPrices } from './pay-audience.js';
import {
  getLoggedMember, holdPageMember, getPensionDefault,
  applyPensionOptOutUI, periodDefaultPension,
  updateRateForPeriod, updateYtdForTaxYear, paintSettingsForYear,
  saveSettings, confirmSettings, loadSettings, settingsRead, wireSettingsCard, paintWelcomeFor,
} from './paycalc-settings.js';
import { confirmFromWelcome } from './paycalc-welcome.js';
import {
  updateRosterHint, updateJoinerNotice, toggleRosterDays,
  fillCategoryFromRoster, fillFromRoster, refreshFromCalendarInBackground,
  clearRosterSuggestedAll, _restoreRosterSuggested, snapKey, recordCalendarFigures,
} from './paycalc-roster-hint.js';
import { onBackPayChange, runCalcBackPay, refreshBackPayCard, syncBackPayForViewedYear } from './paycalc-backpay.js';
import { initNavPanel } from './nav-panel.js';
import { initCardCollapse, createLightbox, openCardNamedByHash, confirmDialog } from './overlay.js';
import { registerServiceWorker, reloadWhenNotBusy } from './sw-register.js';
import { writesInFlight } from './slow-save.js';
import { initErrorReporter } from './error-reporter.js';
import { initPasswordForce } from './password-force.js';
import { recordUsage } from './usage-reporter.js';
import { recordPageLatency, markPageReady, clearLoginStart } from './perf-reporter.js';
import { SK, pcPrefix, periodKey, runMigrations, parseSavedPeriod, ytdPayKey, ytdTaxKey, ytdSrcKey } from './paycalc-migrations.js';
import { initPaycalcLightboxes, initPaycalcAbout } from './paycalc-lightboxes.js';
import { HM_PAIRS, moneyFieldText } from './paycalc-format.js';
import { paintPayslipHeader, buildTyTabs, stampPaycalcPrintLine, periodFace, drawNowDot } from './paycalc-payslip-header.js';
import { initYearCard } from './paycalc-year-card.js';
import { wireIosTap, commitFocusedField, paintHoursWarning, minutesTextReads, MINUTES_UNREADABLE, paintMoneyWarning, wireMoneyBoxesLeft, MONEY_BOXES } from './paycalc-inputs.js';
import { emptyPeriodData, readFormData, writeFormData, planSettingWrite } from './paycalc-form-data.js';
import { planPeriodSave, periodSaveQuestion, fieldsOfUnits, formChangedSince } from './paycalc-period-merge.js';
import { initTransferCard } from './paycalc-transfer-card.js';
import { createCalculate } from './paycalc-price-and-paint.js';
import { wireBackPayInputs, wireHppInputs } from './paycalc-card-inputs.js';
import { createAdjSign, wireHoursInputs, wirePayslipExtras, takeDownSatWarn } from './paycalc-hours-inputs.js';
import { wireSettingsInputs } from './paycalc-settings-inputs.js';
import { classifyPayKey } from './paycalc-inventory.js';

import { setStatus } from './status-text.js';
import { wireYtdLine } from './paycalc-result-headline.js';
import { createPayslipCheck } from './paycalc-check-card.js';
import { KEPT_FIELD } from './paycalc-check.js';
import { wireBannerTicks, premiumBoxWaiting } from './paycalc-money-banner.js';
import { initPaycalcStickyTotal } from './paycalc-sticky-total.js';
import { createClearConfirm } from './paycalc-clear-confirm.js';
import { createSaveLine, saveStatusWords, settingsReread } from './paycalc-save-line.js';
import { markUnsavedCalendarFigures } from './paycalc-calendar-figures.js';
import { unreadLine, unreadPart, paintUnread } from './paycalc-unread.js';
import { refreshYtdSrc, wireYtdCard } from './paycalc-ytd-card.js';
import { setDisclosure, toggleHoursExtra, toggleHppNote, toggleBD, toggleDisclaimer } from './paycalc-disclosures.js';

/**
 * May the drawer's document links read (`canReadDocuments`)? Only while `name` is still this device's session:
 * on this `soft` page an offline read answers from the cache without asking a rule.
 * @param {string|null|undefined} name the member the page was drawn for
 * @returns {() => boolean}
 */
const paycalcDocsGate = (name) => () => !!name && getSession()?.name === name;

/**
 * IS THERE WORK ON SCREEN ONLY? Asked before a release's reload and a notification tap (sw-register.js), which
 * could otherwise throw away figures the device had refused (owner decision). Pay saves on every keystroke, so
 * only these are busy: "⚠ Not saved" is up (`_commit`), under a money box on show too (`markMoneyKept`), a merge question
 * is open, or a merge answer is held (`_held`). An unread line with nothing held is not: nothing typed is waiting, and a reload is the fresh read.
 * MODULE-LEVEL, late-bound: an in-place sign-in runs init() twice but the service worker registers once, so that
 * first registration must ask whichever init() is current.
 * @type {() => boolean}
 */
let _payBusy = () => false;

/**
 * Withhold the calculator from a role it has no confirmed rates for, and say why (`gradeForRole`): withheld,
 * not captioned, because a confident £ gets used. The drawer is wired, as a way out.
 * @param {any} member the signed-in teamMembers entry
 */
function _showUnsupportedRole(member) {
    // A BODY CLASS, never `hidden`: `.pc-side` is `display: contents` on mobile and both are `flex` on desktop,
    // which out-specify `hidden`, so the calculator would render in full. See paycalc.css.
    document.body.classList.add('role-unsupported');
    document.getElementById('unsupportedGradeBanner')?.classList.remove('hidden');
    paintRoleCard(member);   // the words differ by who is reading — paycalc-role-card.js
    // About and the header logo, as on every page.
    const openAboutLightbox = initPaycalcAbout();
    initNavPanel({
        // The drawer's document read needs the member's Firebase session, and `establish: false` means nothing
        // else starts one on this path.
        authReady: member?.name ? ensureNamedSession(member.name).catch(() => false) : Promise.resolve(),
        currentPage: 'paycalc',
        memberName:  member?.name || null,
        canReadDocuments: paycalcDocsGate(member?.name),
        ...navGatesFor(member?.name),
        onLogoClick: () => openAboutLightbox?.(),
        onSignOut: () => signOutAndLeave({ to: './' }),
    });
    markPageReady();
    recordUsage('paycalc', member?.name || null);
}

export function init() {
    // BEFORE the sign-in gate: a signed-out view must still take an update. Held while `_payBusy` or while a write
    // is on its way (the forced password change can open here); a field that commits only on leaving is let go first.
    registerServiceWorker({
        beforeReload: () => reloadWhenNotBusy(() => _payBusy() || writesInFlight() > 0,
            () => { commitFocusedField(); window.location.reload(); }),
        isBusy: () => _payBusy() || writesInFlight() > 0,
    });
    // Tear down a privileged Firebase identity whose local session has expired, BEFORE the guard's early return:
    // the expired path is where one lingers. A no-op on a valid session; it stands down if a sign-in supersedes it.
    reconcileExpiredIdentity().catch(() => {});   // it logs its own failures

    // ── THE START-UP (page-start.js): the Back guard BEFORE any decision (a bfcache restore does not re-run
    // init()), then the decision, the in-place sign-in (init() runs again) and the refusal.
    //
    // The decision is the page's OWN, never requirePage('paycalc') (AUTH_AND_SESSIONS.md → Architecture, Layer 2):
    // `soft` NEVER returns 'login', but storage is keyed by name, so a *local name* is a hard precondition.
    // `soft` governs only the Firebase confirmation, hence `establish: false`.
    //
    // A ROLE WITH NO CONFIRMED RATES REFUSES RATHER THAN GUESSING, before any figure renders; by the role AT THE
    // TIME (owner decision; pay-audience.js). A NAME THE ROSTER DOES NOT HOLD refuses too: it would price at CEA
    // rates in the bare `myb_pc_` namespace, everyone's shared legacy keys.
    if (!startPage({ page: 'paycalc', label: 'Pay Calculator', about: PAYCALC_SIGN_IN_ABOUT, again: init, establish: false,
        decide: (session) => {
            if (!session?.name) return { decision: 'login', reason: 'no local member — the calculator keys every figure by name' };
            const member = getLoggedMember();
            holdPageMember(member);
            return payCalculatorPrices(member, { periods: payslipsShownTo(member) })
                ? { decision: 'allow', reason: 'a role this calculator has rates for' }
                : { decision: 'forbidden', reason: 'no confirmed rates for this role, or a name the roster does not hold' };
        },
        refuse: (_decision, { member }) => {
            // Nothing else will read the sign-in timer: drop it, or the next page would count this visit.
            clearLoginStart();
            _showUnsupportedRole(getLoggedMember() ?? { name: member });
        } })) return;

    // ── COORDINATOR STATE ──
    // The back-pay card keeps its own state; calculate() adds its lump to the gross before tax and NI.
    onBackPayChange(() => calculate());

    const _adj = createAdjSign();   // the adjustment's intended sign, kept apart from its value
    /** The hours rows typed in, or cleared, since the override fetch began: a late answer leaves those alone. @type {Set<string>} */
    const _touchedSinceFetch = new Set();
    /** The latest background read of the recorded changes (`_readRecordedChanges`). */
    let _calendarAsked = Promise.resolve();
    // The saved blob was CORRUPT: only typing (as the warning says) or "Fill from calendar" may replace it, so the
    // background fetch must not autosave a suggestion over it.
    let _periodLoadWasCorrupt = false;
    /** Read a payslip's recorded shift changes in the background. Display-only: it re-fills the gold fields and the
     *  £, and saves nothing. @param {import('./paycalc-periods.js').Period} p @param {string} name */
    const _readRecordedChanges = (p, name) => {
        _calendarAsked = refreshFromCalendarInBackground(p, name, {
          calculate, touchedSinceFetch: () => _touchedSinceFetch, loadWasCorrupt: () => _periodLoadWasCorrupt });
    };

    function onPeriodChange() {
      _clearConfirm.reset();   // switching payslip disarms a pending two-tap Clear
      const pNum    = +/** @type {HTMLSelectElement} */ (document.getElementById('periodSelect')).value;
      const p       = periodByNum(pNum);
      if (!p) return;
      _keepUnsaved();   // before anything below repaints the form

      const ty = taxYearForPeriod(p);
      // How the page names this payslip. Today is read live: a page open past a payday moves with it.
      paintPayslipHeader({ p, pNum, ty, defaultPeriodNum: todaysVisiblePeriodNum() });

      updateTyTabs();

      // The rate (pre-rise on a payslip before the year's award).
      updateRateForPeriod(ty, p);
      // Year to Date figures, stored per tax year WITH the payslip they came from. Both reads are CHECKED: unread
      // figures withhold the estimate, never price it. The select is still rebuilt for THIS year.
      const _figuresRead = updateYtdForTaxYear(ty);
      // THE WRITE GATE IS SET FOR THIS PAYSLIP before anything below may write: judged by the payslip left behind, it
      // could refuse a Year to Date stamp this one allows, and a late stamp can file the figures against another
      // payslip (ytdSourceToStamp). Its entries are read once, here, and handed to loadPeriodData.
      const _entries = lsGetChecked(periodKey(p.num));
      setUnread(unreadPart({ entriesRead: _entries.ok, ytdRead: _figuresRead, settingsRead: settingsRead() }));
      _ytdRead = refreshYtdSrc(ty, { figuresRead: _figuresRead }) && _figuresRead;

      // The hint, setup banner and "New tax year" notice for this payslip's tax year.
      paintSettingsForYear(ty, p);

      updateBhRows(p);

      const session2 = getSession();

      // Before the hint renders.
      resetOverrides(session2?.name ? 'checking' : 'base-only');

      // Collapse the day list before updateRosterHint, so the later refresh doesn't re-close it.
      const _dayListEl    = document.getElementById('rosterDayList');
      const _daysToggleEl = document.getElementById('rosterDaysToggle');
      if (_dayListEl)    _dayListEl.style.display = 'none';
      if (_daysToggleEl) {
        const _daysLabel = document.getElementById('rosterDaysToggleLabel');
        if (_daysLabel) _daysLabel.textContent = 'Show days';
        _daysToggleEl.setAttribute('aria-expanded', 'false');
      }

      updateRosterHint();
      updateJoinerNotice(p);

      const _rvl = /** @type {HTMLAnchorElement | null} */ (document.getElementById('rosterViewLink'));
      if (_rvl) _rvl.href = `./?date=${formatISO(p.start)}`;

      if (session2?.name) {
        _touchedSinceFetch.clear();
        _readRecordedChanges(p, session2.name);
      }

      // Also applies the pension opt-out lock before pricing.
      loadPeriodData(p.num, _entries);
      _bringBackUnsaved(p.num);

      // The back-pay card follows the viewed payslip's award year ALWAYS, open or not, so the banner and take-home
      // match the payslip on screen. A refused read makes the page unread, never "nothing saved".
      if (!syncBackPayForViewedYear() && !unreadNow()) _becomeUnread('backpay');

      stampPaycalcPrintLine();
    }

    // ── PERIOD DATA SAVE / LOAD ──
    /** The form on screen, as a save would store it. `diskRaw` is the caller's CHECKED read: while an opt-out locks
     *  the box, its pension is kept, not the lock's £0.00. Never a second, unchecked read: its failure would store
     *  null over it. @param {number} pNum @param {string|null} diskRaw */
    const _readForm = (pNum, diskRaw) => { const p = periodByNum(pNum);
      return readFormData({ adjNegative: _adj.negative, periodDefaultPension: p ? periodDefaultPension(p) : null,
        savedPension: parseSavedPeriod(diskRaw).data?.pension ?? null }); };

    // ── TWO TABS, ONE PAYSLIP (paycalc-period-merge.js): `_base` is the stored payslip this form was last in step
    // with. A save merges against it, so a stale tab never writes over another's; what both changed is asked about.
    /** @type {{ raw: string|null }} */
    let _base = { raw: null };
    let _asking = false;   // a merge question is open: no save until it is answered
    /** Figures a page gone unread has on screen only, for Try again: a merge answer refused (`_answer`), or the form
     *  under "Not saved" (`_becomeUnread`).
     *  @typedef {{ pNum: number, baseRaw: string|null, data: Record<string, any>, gold: Set<string> }} HeldForm */
    /** @type {HeldForm|null} */
    let _held = null;
    /** Figures the device refused on a payslip since left, by its number: put back, and saved again, when it is next opened.
     *  Until then nothing else holds them. @type {Map<number, HeldForm>} */
    const _leftUnsaved = new Map();
    /** The payslip whose figures the form holds. */
    let _formPNum = 0;
    /** The figures typed on `pNum` are on this page alone. @param {number} pNum */
    const _onScreenOnly = (pNum) => _leftUnsaved.has(pNum) || (pNum === _formPNum && (_asking || !!_held || (_line.aboutForm && !unreadNow())));
    /** `onPeriodChange`'s Year to Date read. What could not be READ is the write gate's (`setUnread`), set only in
     *  this file: while it is set nothing is priced and every pay-data write is refused. */
    let _ytdRead = true;
    /** How many calendar figures on screen are not saved, and whether the last `calculate` priced the payslip, so
     *  they were counted in an estimate. */
    let _unsavedShown = 0, _priced = false;
    /** The "not saved" line, its Retry and its live region (rules: paycalc-save-line.js). */
    const _line = createSaveLine();
    _payBusy = () => _asking || !!_held || !!_leftUnsaved.size || (!!_line.text && !unreadNow()) 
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
    /** The boxes showing the calendar's suggestion rather than a typed figure. */
    const _goldFields = () => new Set([...document.querySelectorAll('.roster-suggested')].map(el => el.id));

    /** Bring the form up to the units a merge took from storage; every other box is left alone.
     *  @param {Record<string, any>} data @param {string[]} unitIds */
    function _applyFromDisk(data, unitIds) {
      if (!unitIds.length) return;
      const only = fieldsOfUnits(unitIds);
      for (const f of only) document.getElementById(f)?.classList.remove('roster-suggested');   // a typed figure now
      const { adjNegative } = writeFormData(data, { only });
      if (only.has('otherAdj')) { _adj.negative = adjNegative; _adj.paint(); }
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
      _applyFromDisk(data, fromDisk);
      recordCalendarFigures(pNum, _touchedSinceFetch);   // gold pairs at the values just saved, and the rows emptied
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
      if (!_commit(pNum, data, fromDisk) && unreadNow()) _held = { pNum, baseRaw, data, gold: _goldFields() };
    }
    /** After a fresh load that READ: paint the held answer back and save it as an edit would.
     *  @param {HeldForm} held */
    function _reapplyHeld(held) {
      _base = { raw: held.baseRaw };   // the version the answer was merged against, so a later change still asks
      clearRosterSuggestedAll();       // writeFormData expects the gold highlights cleared first
      _adj.negative = writeFormData(held.data).adjNegative;
      for (const id of held.gold) document.getElementById(id)?.classList.add('roster-suggested');
      const p = periodByNum(held.pNum);
      _paintDefaultPension(held.data.pension == null ? p : null);
      if (p) applyPensionOptOutUI(p);
      _adj.paint();
      autosave();
    }

    /** The payslip on screen is being left: keep what the device would not. */
    function _keepUnsaved() {
      if (_held) { _leftUnsaved.set(_held.pNum, _held); return; }
      if (!_formPNum || unreadNow() || !_line.aboutForm) return;
      const data = _readForm(_formPNum, _base.raw);
      if (formChangedSince(_base, data, _goldFields())) _leftUnsaved.set(_formPNum, { pNum: _formPNum, baseRaw: _base.raw, data, gold: _goldFields() });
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
      const plan = planPeriodSave({ base: _base, diskRaw, form: _readForm(pNum, diskRaw), suggested: _goldFields() });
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
          const now = planPeriodSave({ base: _base, diskRaw, form: _readForm(pNum, diskRaw), suggested: _goldFields() });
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
    // A SETTING, or this year's Year to Date figures: read them again. Every settings save writes EVERY setting from
    // this tab's screen, so a stale tab would write its old tax code and figures over the new ones. `again`: no grade
    // question mid-visit. The payslip is reloaded too, except over figures on screen only (`settingsReread`,
    // paycalc-save-line.js).
    // THE PAYSLIP ON SCREEN: brought up to date now where nothing this tab changed is in the way. Only a prompt:
    // `_savePeriod` checks storage itself, as a tab can miss the event.
    // ANY OTHER PAY FIGURE of this member's (the premium, back pay, another payslip's hours): the cards and the take-home
    // are worked out again from what is stored, and the payslip on screen is left alone.
    /** @param {string|null} key */
    const _writtenElsewhere = (key) => {
      const pNum = currentPeriodNum(), p = periodByNum(pNum);
      const ty = p ? taxYearForPeriod(p) : null;
      const watched = [...Object.values(SK), ...(ty ? [ytdPayKey(ty), ytdTaxKey(ty), ytdSrcKey(ty)] : [])];
      const reread = settingsReread({ key, watched, unread: !!unreadNow(), lineText: _line.text, asking: _asking });
      if (reread === 'all') { _loadSettingsAgain(); onPeriodChange(); return; }
      if (reread) _rereadSettingsAround(p, ty);
      if (key !== null && key !== periodKey(pNum)) {
        if (!reread && key.startsWith(pcPrefix()) && !unreadNow() && syncBackPayForViewedYear()) calculate();
        return;
      }
      if (_asking) return;   // the answer reads the payslip again itself
      const disk = lsGetChecked(periodKey(pNum));
      if (!disk.ok) return;                 // unread is not "cleared"
      const diskRaw = disk.value;
      if (diskRaw === _base.raw) return;
      const form = _readForm(pNum, diskRaw), suggested = _goldFields();
      const plan = planPeriodSave({ base: _base, diskRaw, form, suggested });
      // Cleared elsewhere: the lump accrues from SAVED hours, so it re-prices.
      if (plan.kind === 'cleared' && !formChangedSince(_base, form, suggested)) { loadPeriodData(pNum); runCalcBackPay(); return; }
      if (plan.kind !== 'write') return;   // a conflict, a clear over edits, or damage: the next save asks
      _base = { raw: diskRaw };
      _applyFromDisk(plan.data, plan.fromDisk);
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

    /** Paint payslip `p`'s own default pension into the field; no payslip, no paint. @param {any} p */
    function _paintDefaultPension(p) {
      const pa = /** @type {HTMLInputElement | null} */ (document.getElementById('pensionAmt'));
      if (pa && p) pa.value = periodDefaultPension(p).toFixed(2);
    }

    /** The settings again, mid-visit. The picker sheets repaint their triggers: setting a `value` does not. */
    const _loadSettingsAgain = () => { if (loadSettings({ again: true })) for (const repaint of Object.values(_sheets)) repaint(); };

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
      if (!settingsRead() && loadSettings()) for (const repaint of Object.values(_sheets)) repaint();
      onPeriodChange();   // which puts back anything held
    }
    /** A read refused while PRICING (the January premium, `readPayslipHpp`): the page goes unread, as at a load, with
     *  the figures typed under "Not saved" held for Try again.
     *  @param {import('./paycalc-unread.js').UnreadPart} part */
    function _becomeUnread(part) {
      const pNum = currentPeriodNum(), data = _readForm(pNum, _base.raw);
      if (_line.aboutForm && !unreadNow() && formChangedSince(_base, data, _goldFields())) _held = { pNum, baseRaw: _base.raw, data, gold: _goldFields() };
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
      clearRosterSuggestedAll();   // writeFormData expects the gold highlights cleared first
      _adj.negative = writeFormData(d).adjNegative; takeDownSatWarn();
      _restoreRosterSuggested(pNum);
      // No pension saved: this payslip's own default, by its payday's step and any joining pro-rate.
      const _pObj = periodByNum(pNum);
      _paintDefaultPension(d.pension == null ? _pObj : null);
      // The pension LOCK follows the viewed payslip. AFTER the paint above and BEFORE calculate(), or a payslip
      // holding a saved figure is priced WITH that deduction beside a locked £0.00.
      if (_pObj) applyPensionOptOutUI(_pObj);
      paintUnread(_unread);   // after the opt-out's lock, which releasing leaves as it is
      _adj.paint();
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
      const { text, cls } = saveStatusWords({ failure: _line.text, saved: raw ? parseSavedPeriod(raw) : null,
        defaultPension: periodDefaultPension(periodByNum(pNum)),
        unsavedShown: _unsavedShown, counted: _priced, canSave: _unsavedShown === 0 || lsAvailable() });   // the probe WRITES
      setStatus(el, text);
      el.className = `save-status ${cls}`;
      // Nothing saved and no calendar figure on screen: nothing to clear, so no red act beside the words that say so.
      const clear = document.getElementById('clearBtn');
      if (!clear) return;
      const held = document.activeElement === clear;
      clear.hidden = !_line.text && !raw && _unsavedShown === 0;
      if (held && clear.hidden) el.focus({ preventScroll: true });
    }

    // The two-tap "Clear all entries" (rules: paycalc-clear-confirm.js).
    const _clearConfirm = createClearConfirm(document.getElementById('clearBtn'), clearPeriod);
    // Retry runs the write that failed again: the last edit, the setting, or the clear.
    document.getElementById('saveRetryBtn')?.addEventListener('click', () => _line.retry?.());
    // On hide: disarm "Select again to confirm" (iOS fires a suspended timer at once on resume: an accidental wipe),
    // and commit the field in hand, so a figure that commits only on `change` survives a page that never returns.
    document.addEventListener('visibilitychange', () => { if (document.hidden) { _clearConfirm.reset(); commitFocusedField(); } });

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
      for (const { cat } of HM_PAIRS) _touchedSinceFetch.add(cat);
      clearRosterSuggestedAll(); _check.forget();
      writeFormData(emptyPeriodData()); takeDownSatWarn();
      _paintDefaultPension(periodByNum(pNum));   // writeFormData leaves a null pension blank
      _adj.negative = false;
      _adj.paint();
      updateSaveStatus(pNum);
      runCalcBackPay();   // the lump accrues from SAVED hours, just deleted
      calculate();
      // So rows don't keep a ✓ against now-empty fields.
      updateRosterHint();
    }

    // ── CALCULATION ENGINE: the ONE price-and-paint pass (paycalc-price-and-paint.js), handed only what this
    // coordinator holds.
    const _check = createPayslipCheck({ setOther: (v) => {
      _adj.negative = v < 0;
      /** @type {HTMLInputElement} */ (document.getElementById('otherAdj')).value = v ? Math.abs(v).toFixed(2) : '';
      _adj.paint();
      if (v) setDisclosure('hoursShowMore', 'hoursExtra', true);   // never money added in a closed fold
      autosave();
    }, goTo: num => { _setSelectPeriod(document.getElementById('periodSelect'), num); onPeriodChange(); } });
    const _priceAndPaint = createCalculate({
      adjNegative: () => _adj.negative,
      ytdRead: () => _ytdRead,
      becomeUnread: _becomeUnread,
      // The calendar's days only once its recorded changes are in hand: the usual pattern alone would send somebody
      // looking for a line their payslip never had.
      paintCheck: (pass, p) => _check.paint({ ...pass, days: getOverridesFetchState(p) === 'loaded' ? getRosterSuggestion(p, getLoggedMember())?.days ?? [] : null }),
    });
    // Each hours box's "needs a number" line on EVERY price, so a payslip loaded over an unreadable box takes it down;
    // the money boxes' after the pass, which repaints the premium card's. LAST, the calendar figures not saved (owner
    // decision; paycalc-calendar-figures.js), and the welcome's list, which names what Settings shows.
    const calculate = () => { for (const { hId, mId } of HM_PAIRS) { paintHoursWarning(hId); paintHoursWarning(mId, minutesTextReads, MINUTES_UNREADABLE); }
      _priced = _priceAndPaint(); for (const id of MONEY_BOXES) paintMoneyWarning(id);
      const pNum = currentPeriodNum(); _unsavedShown = markUnsavedCalendarFigures(pNum);
      _paintSaveStatus(/** @type {HTMLElement} */ (document.getElementById('saveStatus')), pNum); paintWelcomeFor(viewedPeriod()); };

    // ── INIT ──
    runMigrations({ getPeriods, getLoggedMember, getPensionDefault });

    // A FIRST VISIT (owner) gets the privacy note and "Used the Pay Calculator before?": Safari and the Home Screen
    // app keep separate copies. First = no settings and no payslip for THIS member, read after runMigrations()
    // selects the namespace, once per load. A browser that will not SAVE swaps "Saved automatically" for a warning.
    {
      const pre = pcPrefix(), hasPayData = !!lsGet(SK.setup)
        || lsKeys().some(k => k.startsWith(pre) && classifyPayKey(k.slice(pre.length)).kind === 'payslip');
      document.getElementById('privacyNoteTop')?.classList.toggle('hidden', hasPayData);
      document.getElementById('setupRestore')?.toggleAttribute('hidden', hasPayData);
    }
    document.body.classList.toggle('storage-blocked', !lsAvailable());

    // Clamp the periods for a joiner this tax year (not noProRate), BEFORE the tabs and select read it.
    setEarliestVisiblePeriod(getLoggedMember());

    // Before buildPeriodSelect() and onPeriodChange().
    buildTyTabs(onPeriodChange);

    // The student-loan stop's payslips, BEFORE loadSettings so the saved choice restores; headed by tax year like
    // every payslip list (owner decision).
    const _slPaidOffSel = document.getElementById('slPaidOffFrom');
    if (_slPaidOffSel) appendPayslipOptions(_slPaidOffSel, visiblePeriods());

    loadSettings();
    buildPeriodSelect();
    onPeriodChange();
    // THE PAGE IS USABLE FROM HERE: the App Speed card's "usable" milestone.
    markPageReady();

    // ── EVENT LISTENERS (no inline handlers: CSP) ──

    // wireIosTap: ONE tap with the keypad up.
    /** @type {HTMLElement} */ (document.getElementById('periodSelect')).addEventListener('change', onPeriodChange);
    wireIosTap(/** @type {HTMLElement} */ (document.getElementById('prevBtn')), () => prevPeriod(onPeriodChange), { releaseFocus: true });
    wireIosTap(/** @type {HTMLElement} */ (document.getElementById('nextBtn')), () => nextPeriod(onPeriodChange), { releaseFocus: true });
    wireIosTap(/** @type {HTMLElement} */ (document.getElementById('todayPeriodBtn')), () => {
      _setSelectPeriod(document.getElementById('periodSelect'), todaysVisiblePeriodNum());
      onPeriodChange();
    }, { releaseFocus: true });

    /** @type {HTMLElement} */ (document.getElementById('bdBtn')).addEventListener('click', toggleBD);
    /** @type {HTMLElement} */ (document.getElementById('rosterDaysToggle')).addEventListener('click', toggleRosterDays);

    // The Hours card's own boxes (paycalc-hours-inputs.js).
    wireHoursInputs({ autosave, touched: (cats) => { for (const cat of cats) _touchedSinceFetch.add(cat); } });
    // What the payslip check keeps of the payslip persists with it (paycalc-check-card.js types into these).
    for (const field of Object.values(KEPT_FIELD)) document.getElementById(`${field}Input`)?.addEventListener('input', autosave);

    // What each card's inputs re-run; the prior year's confirmed premium commits on `change`, never on `input`.
    wireBackPayInputs();
    wireHppInputs({ calculate });
    // A money box LEFT holding only part of a figure (".", "-") says so under it.
    wireMoneyBoxesLeft(document, MONEY_BOXES);

    // The shared chevron is each card's focusable control.
    initCardCollapse('settingsToggle',    'settingsBody',    'settingsChevron');
    initCardCollapse('payslipCardToggle', 'payslipCardBody', 'payslipCardChevron');
    initCardCollapse('hppCardToggle',     'hppCardBody',     'hppCardChevron');
    initCardCollapse('payTransferToggle', 'payTransferBody', 'payTransferChevron');
    initCardCollapse('backPayCardToggle', 'backPayBody',     'backPayCardChevron',
      /** @param {any} open */ open => {
        if (!open) return;
        // Prefill the award year's rates, then derive New from any defaulted "Pay rise %".
        refreshBackPayCard();
      });

    // The button is held where it was pressed: a first save takes the welcome away above it, and Safari does not
    // anchor the scroll, so the button and its "✓ Settings saved" would slide off the top.
    const keepSaveInPlace = () => {
      const btn = /** @type {HTMLElement} */ (document.getElementById('saveSettingsBtn')), top = btn.getBoundingClientRect().top;
      confirmSettings(calculate, { unread: unreadNow() });
      window.scrollBy({ top: btn.getBoundingClientRect().top - top, behavior: 'instant' });
    };
    wireIosTap(/** @type {HTMLElement} */ (document.getElementById('saveSettingsBtn')), keepSaveInPlace, { releaseFocus: true });
    // The welcome's "Mine match — save them" IS Save settings, with its own receipt and focus.
    wireIosTap(/** @type {HTMLElement} */ (document.getElementById('setupConfirmBtn')), () => confirmFromWelcome(
      () => confirmSettings(calculate, { unread: unreadNow(), foldOnSaved: true }), taxYearForPeriod(viewedPeriod())?.label ?? ''), { releaseFocus: true });

    /** @type {HTMLElement} */ (document.getElementById('hoursShowMore')).addEventListener('click', toggleHoursExtra);

    initPaycalcStickyTotal();

    // Roster fill, through wireIosTap: iOS cancels a bare click as the keyboard drops.
    const _fillBtn = document.getElementById('fillFromRosterBtn');
    if (_fillBtn) wireIosTap(_fillBtn, () => fillFromRoster(autosave));

    // Delegated on #rosterRows, which survives re-renders.
    const _rosterRows = document.getElementById('rosterRows');
    if (_rosterRows) wireIosTap(_rosterRows, e => {
      const catBtn = /** @type {Element} */ (e.target).closest('[data-cat]');
      if (catBtn) fillCategoryFromRoster(/** @type {HTMLElement} */ (catBtn).dataset.cat || '', autosave);
    });

    wireSettingsInputs({ calculate, autosave, persistSetting, becomeUnread: _becomeUnread });

    wirePayslipExtras({ autosave, adj: _adj });

    // The source each typing stamps or moves, and the pick that keeps or un-anchors it (paycalc-ytd-card.js).
    wireYtdCard({ saveSettings, calculate, locked: () => !!unreadNow(), unread: () => _becomeUnread('ytd') });

    // The money banners' opt-in ticks and card links.
    wireBannerTicks({ calculate });

    /** @type {HTMLElement} */ (document.getElementById('hppToggleBtn')).addEventListener('click', toggleHppNote);
    /** @type {HTMLElement} */ (document.getElementById('disclaimerToggle')).addEventListener('click', toggleDisclaimer);

    const { openAboutLightbox, showPayNotice } = initPaycalcLightboxes();

    // Never register the service worker here too: two controllerchange listeners fire the reload twice.

    // The Firebase session BEFORE error reporting: a local session can outlive it, and clientErrors writes are then
    // silently rejected. The reporter starts whatever the outcome, and the promise always RESOLVES, for the drawer's
    // read (AUTH_AND_SESSIONS.md → "The two-phase load (E1)").
    let _paycalcAuthSettled = Promise.resolve();
    (function _initErrorReporting() {
      const name = getSession()?.name;
      const afterAuth = () => {
        initErrorReporter(); recordUsage('paycalc', name ?? null); recordPageLatency('paycalc', name ?? null);
        // The forced set-password overlay, no `ready` barrier: a FAILED Firebase session is possible on this `soft`
        // page, and its `named`-only gate stops a block they could never satisfy. The notices queue BEHIND it;
        // it fails open, never costing a notice.
        initPasswordForce(name, {}).catch(() => {}).finally(() => showPayNotice());
      };
      // SOFT enforcement (AUTH_AND_SESSIONS.md → Architecture, Layer 2): the data is on the device, so a degraded
      // session must NEVER block it; 'soft-allow' is only logged. Its one 'forbidden', an Other Staff login, never
      // reaches here (payCalculatorPrices asks the same policy).
      // A RESET IS NOT DEGRADED (AUTH_AND_SESSIONS 23): it has ended this device's session, so the page goes too, or a
      // lost phone keeps the figures and the name on screen.
      if (name) _paycalcAuthSettled = ensureNamedSession(name)
          .then(() => { if (getFirebaseAuthError() === 'auth/session-predates-reset' && !getSession()) reloadForIdentity(); })
          .then(() => { if (requirePage(getAuthSnapshot(), 'paycalc').decision === 'soft-allow') console.warn('[Auth] paycalc running without a named session — error reporting may not record.'); })
          .catch(() => {/* reporter still starts below */})
          .finally(afterAuth);
      else afterAuth();
      // The first payslip asked for its recorded changes before this session was back; if refused, ask again now, or
      // the page says "Usual pattern only" all visit. An hour typed meanwhile is kept. Beside the chain above, never
      // in it: a calendar that does not answer must not hold the drawer or the notices.
      if (name) _paycalcAuthSettled.then(() => _calendarAsked).then(() => {
        const p = viewedPeriod();
        if (p && getAuthSnapshot().status === 'named' && getOverridesFetchState(p) === 'base-only') _readRecordedChanges(p, name);
      }).catch(() => {/* the badge already says so */});
    }());

    // ── THE PICKER SHEETS, THE BACKUP CARD AND THE LATE WIRING ──
    // A title is the control's accessible name, so it carries its field's visible label word for word
    // (paycalc-copy-parity.test.mjs); the loan stop never says "paid off".
    /** @type {Record<string, () => void>} */
    const _sheets = initSelectSheets([
        { id: 'periodSelect',      title: 'Which payslip?', things: ['payslip', 'payslips'], searchLabel: 'Search payslips', face: periodFace },
        { id: 'gradeSelect',       title: 'Your grade', subtitle: 'Leave it on “From the roster” unless your grade there is wrong.' },
        { id: 'gradeFrom',         title: 'Use this grade from which payslip?', things: ['payslip', 'payslips'], searchLabel: 'Search payslips' },
        { id: 'studentLoan',       title: 'Student loan plan', subtitle: 'Only if your payslip shows a student loan deduction.' },
        { id: 'pensionOptOutFrom', title: 'Not in the scheme from which payslip?', things: ['payslip', 'payslips'], searchLabel: 'Search payslips' },
        { id: 'slPaidOffFrom',     title: 'Student loan stopped being deducted?', things: ['payslip', 'payslips'], searchLabel: 'Search payslips' },
        { id: 'ytdSrcSelect',      title: 'From which payslip?', things: ['payslip', 'payslips'] },
        { id: 'backPayPeriod',     title: 'Which payslip carries this lump sum?', things: ['payslip', 'payslips'], searchLabel: 'Search payslips' },
    ], { createLightbox, drawName: drawNowDot });   // the payslip being paid now has a gold dot in every list

    initTransferCard();   // late: the backup card reads the per-member namespace runMigrations() chose
    // The premium notices' links open these cards, held in view.
    openCardNamedByHash('payslipCard', 'payslipCardBody', 'payslipCardToggle');
    openCardNamedByHash('hppCard', 'hppCardBody', 'hppCardToggle', premiumBoxWaiting);   // the Calendar's premium notice's link
    wireYtdLine();
    wireSettingsCard({ openCardNamedByHash });
    // Pay data is localStorage-only and evictable until asked otherwise (ls.js).
    requestPersistentStorage(pcPrefix());
    initYearCard({
      // Reload the visible form ONLY if the fill wrote it.
      wrote: (r) => { if ([...r.filled, ...r.checked].some((/** @type {any} */ p) => p.num === currentPeriodNum())) loadPeriodData(currentPeriodNum()); },
      readCalendar: () => {
        const p = viewedPeriod(), name = getLoggedMember()?.name;
        if (p && name) _readRecordedChanges(p, name);
        return _calendarAsked;
      },
      unsaved: _onScreenOnly,
      afterFill: () => {
        runCalcBackPay();   // filled hours inside the award window move the lump
        calculate();
      },
    });

    // Also run by every onPeriodChange().
    stampPaycalcPrintLine();
    window.addEventListener('beforeprint', stampPaycalcPrintLine);

    // The pill gates are spread at every initNavPanel call (page-contract-parity checks each).
    const _paycalcMember = getLoggedMember();
    initNavPanel({
        // Waits for the session (AUTH_AND_SESSIONS.md → "The two-phase load (E1)").
        authReady: _paycalcAuthSettled,
        currentPage: 'paycalc',
        memberName:  _paycalcMember?.name || null,
        canReadDocuments: paycalcDocsGate(_paycalcMember?.name),
        ...navGatesFor(_paycalcMember?.name),
        onLogoClick: () => openAboutLightbox?.(),
        // Replaces, not navigates: Back cannot restore the page and its figures from the bfcache for whoever picks
        // the shared device up next.
        onSignOut:   _paycalcMember ? () => signOutAndLeave({ to: './' }) : null,
    });
    // Never wire About's print button here (about-lightbox.js does): a copy leaves the page scroll-locked.

}
