// @ts-check
/**
 * paycalc-app.js — Pay Calculator coordinator for paycalc.html.
 *
 * Owns: onPeriodChange, WHEN the page is priced (`calculate`, built here from paycalc-price-and-paint.js with the
 *   state only this file holds), autosave, WHEN a period is saved and loaded, INIT, event wiring.
 * Does NOT own: period arithmetic and the Year to Date source rules (paycalc-periods.js), grade, settings
 *   and the rate (paycalc-settings.js), the roster hint bar (paycalc-roster-hint.js), HPP (paycalc-hpp.js,
 *   with its reads in paycalc-hpp-reads.js, its card in paycalc-hpp-card.js and -confirm.js), back pay
 *   (paycalc-backpay.js) and what the two cards' controls re-run (paycalc-card-inputs.js), what the Hours card's and
 *   the Settings card's own boxes re-run (paycalc-hours-inputs.js, paycalc-settings-inputs.js), the price-and-paint
 *   pass (paycalc-price-and-paint.js), pay maths AND what a payslip is priced on (paycalc-calc.js → takeHomeInputs), HOW a
 *   field persists (paycalc-form-data.js), the two-tab merge (paycalc-period-merge.js), the result card
 *   (paycalc-breakdown.js), the sticky bar (paycalc-sticky-total.js), the Year to Date card
 *   (paycalc-ytd-card.js), the money banners (paycalc-money-banner.js), the two-tap Clear
 *   (paycalc-clear-confirm.js), the "not saved" line (paycalc-save-line.js) and the payslip's header, its
 *   tax-year tabs and print line (paycalc-payslip-header.js).
 * A new RULE belongs in one of those, not here — coordinator-ratchet.test.mjs holds this file's size.
 *
 * The body is an exported init(), called by paycalc-boot.js (CSP `script-src 'self'` blocks inline
 * module scripts), so importing this module runs nothing and the sign-in gate can early-`return`.
 */

import { initSelectSheets } from './select-sheet.js';
import { formatISO } from './date-format.js';
import { taxYearForPeriod } from './paycalc-calc.js';
import { resetOverrides, getOverridesFetchState } from './paycalc-roster-suggestions.js';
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
  getLoggedMember, getPensionDefault,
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
import { HM_PAIRS } from './paycalc-format.js';
import { paintPayslipHeader, buildTyTabs, stampPaycalcPrintLine, periodFace, drawNowDot } from './paycalc-payslip-header.js';
import { initYearCard } from './paycalc-year-card.js';
import { wireIosTap, commitFocusedField, paintHoursWarning, paintMoneyWarning, wireMoneyBoxesLeft, MONEY_BOXES } from './paycalc-inputs.js';
import { emptyPeriodData, readFormData, writeFormData, planSettingWrite } from './paycalc-form-data.js';
import { planPeriodSave, periodSaveQuestion, fieldsOfUnits, formChangedSince } from './paycalc-period-merge.js';
import { initTransferCard } from './paycalc-transfer-card.js';
import { createCalculate } from './paycalc-price-and-paint.js';
import { wireBackPayInputs, wireHppInputs } from './paycalc-card-inputs.js';
import { createAdjSign, wireHoursInputs, wirePayslipExtras, takeDownSatWarn } from './paycalc-hours-inputs.js';
import { wireSettingsInputs } from './paycalc-settings-inputs.js';
import { classifyPayKey } from './paycalc-inventory.js';

import { setStatus } from './status-text.js';
import { wireYtdLine, wireActualCheckSpeech } from './paycalc-result-headline.js';
import { wireBannerTicks } from './paycalc-money-banner.js';
import { initPaycalcStickyTotal } from './paycalc-sticky-total.js';
import { createClearConfirm } from './paycalc-clear-confirm.js';
import { createSaveLine, saveStatusWords, settingsReread } from './paycalc-save-line.js';
import { markUnsavedCalendarFigures } from './paycalc-calendar-figures.js';
import { unreadLine, unreadPart, paintUnread } from './paycalc-unread.js';
import { refreshYtdSrc, wireYtdCard } from './paycalc-ytd-card.js';
import { setDisclosure, toggleHoursExtra, toggleHppNote, toggleBD, toggleActualMore, toggleDisclaimer } from './paycalc-disclosures.js';

/**
 * May the drawer's document links read (`canReadDocuments`)? Only while `name` is still this device's
 * session: on this `soft` page an offline read answers from the cache without asking a rule.
 * @param {string|null|undefined} name the member the page was drawn for
 * @returns {() => boolean}
 */
const paycalcDocsGate = (name) => () => !!name && getSession()?.name === name;

/**
 * IS THERE WORK ON SCREEN ONLY? Asked by a release's reload and by a notification tap (sw-register.js), as the
 * other write pages ask theirs — else either could throw away figures the device had refused (owner decision).
 * Pay saves on every keystroke, so a normal visit is NEVER
 * busy; only these are: "⚠ Not saved" is up (the typed figures are on screen only — `_commit`), a merge
 * question is open, or a merge answer is held for Try again (`_held`). An unread line with nothing held is
 * not: nothing typed is waiting there, and a reload is the fresh read its Try again offers.
 * MODULE-LEVEL, late-bound: the service worker is registered before the sign-in gate, and an in-place sign-in
 * runs init() a second time, whose `registerServiceWorker` does nothing — so the first registration must ask
 * whichever init() is current. Set past the gate (`init`).
 * @type {() => boolean}
 */
let _payBusy = () => false;

/**
 * Withhold the calculator from a role it has no confirmed rates for, and say why (`gradeForRole`'s
 * JSDoc): withheld, not captioned — a confident £ gets used. The drawer is wired, as a way out.
 * @param {any} member the signed-in teamMembers entry
 */
function _showUnsupportedRole(member) {
    // A BODY CLASS, never the `hidden` attribute: `.pc-side` is `display: contents` on mobile and
    // both are `flex` on desktop, each of which out-specifies `hidden`'s UA rule, so the
    // calculator would render in full while this code believed it was gone. See paycalc.css.
    document.body.classList.add('role-unsupported');
    document.getElementById('unsupportedGradeBanner')?.classList.remove('hidden');
    paintRoleCard(member);   // the words differ by who is reading — paycalc-role-card.js
    // About and the header logo, as on every page.
    const openAboutLightbox = initPaycalcAbout();
    initNavPanel({
        // The drawer's Circular/Newsletter read needs the member's Firebase session, and with `establish: false`
        // nothing else starts one on this path — so start it, as the allow path does (`_initErrorReporting`).
        authReady: member?.name ? ensureNamedSession(member.name).catch(() => false) : Promise.resolve(),
        currentPage: 'paycalc',
        memberName:  member?.name || null,
        canReadDocuments: paycalcDocsGate(member?.name),
        ...navGatesFor(member?.name),   // the pill gates (auth-policy.js), as on every page
        onLogoClick: () => openAboutLightbox?.(),
        onSignOut: () => signOutAndLeave({ to: './' }),
    });
    markPageReady();
    recordUsage('paycalc', member?.name || null);
}

export function init() {
    // SATIN ONLY since 2.8 (docs/SATIN_ONLY_PLAN.md): the page's markup carries its head, classes and each section's datum
    // on its hint, its stylesheet the rules (paycalc-satin.css), and the period picker its own face
    // (periodFace, below). What every card page shares is still started by satin-dress-cards.js until the shared layer
    // moves (step 10); where satin-early.js has already started it, this call does nothing. Safe on the second init() an
    // in-place sign-in runs: it starts once.
    import('./satin-dress-cards.js').then(m => m.startSatinPage('pay')).catch(err => console.error('[satin] could not start:', err));

    // BEFORE the sign-in gate, as Operations: a signed-out view must still take an update. Held while
    // `_payBusy`, or while a write is on its way to the server (`writesInFlight` — the forced password change can
    // open here); a field that commits only on leaving (the prior-year premium) is let go of first.
    registerServiceWorker({
        beforeReload: () => reloadWhenNotBusy(() => _payBusy() || writesInFlight() > 0,
            () => { commitFocusedField(); window.location.reload(); }),
        isBusy: () => _payBusy() || writesInFlight() > 0,
    });
    // Tear down a lingering privileged Firebase identity whose local session has expired — BEFORE the
    // session guard's early return, as the expired path is exactly where one lingers. Fire-and-forget
    // and login-safe: a no-op on a valid session, and it stands down if a sign-in supersedes it.
    reconcileExpiredIdentity().catch(() => {});   // it handles and logs its own failures; this only keeps an unexpected one from going unhandled

    // ── THE START-UP (page-start.js): the Back guard BEFORE any decision, so no early return can skip it (a
    // bfcache restore does not re-run init()) — then the decision, the in-place sign-in (init() runs again,
    // once, and runMigrations() selects the namespace — AUTH_AND_SESSIONS.md → "In-place sign-in") and the refusal.
    //
    // The decision is the page's OWN, not requirePage('paycalc') (AUTH_AND_SESSIONS.md → Architecture, Layer 2):
    // `soft` NEVER returns 'login', but per-member storage (pcPrefix/SK) is keyed by name, so a *local name* is
    // a hard precondition; `soft` governs only the Firebase confirmation, hence `establish: false`.
    // "Simplifying" this into requirePage would render with no identity.
    //
    // A ROLE WITH NO CONFIRMED RATES REFUSES RATHER THAN GUESSING (`gradeForRole`'s JSDoc), before any
    // figure can render, and again for whoever signs in here; by the role AT THE TIME (owner decision;
    // pay-audience.js). A SESSION NAME THE ROSTER DOES NOT HOLD refuses too: run on, it would price at CEA
    // rates in the bare `myb_pc_` namespace, everyone's shared legacy keys.
    if (!startPage({ page: 'paycalc', label: 'Pay Calculator', about: PAYCALC_SIGN_IN_ABOUT, again: init, establish: false,
        decide: (session) => {
            if (!session?.name) return { decision: 'login', reason: 'no local member — the calculator keys every figure by name' };
            const member = getLoggedMember();
            return payCalculatorPrices(member, { periods: payslipsShownTo(member) })
                ? { decision: 'allow', reason: 'a role this calculator has rates for' }
                : { decision: 'forbidden', reason: 'no confirmed rates for this role, or a name the roster does not hold' };
        },
        refuse: (_decision, { member }) => {
            // No calculator follows, so nothing will read the sign-in timer: drop it, or the next page
            // opened within two minutes would count this visit as its sign-in time.
            clearLoginStart();
            _showUnsupportedRole(getLoggedMember() ?? { name: member });
        } })) return;

    // ── COORDINATOR STATE ─────────────────────────────────────────────────────────
    // The back-pay card keeps its own state (bpState, paycalc-backpay.js); calculate() reads it to add
    // the lump into that period's gross before tax/NI, and re-prices whenever it changes.
    onBackPayChange(() => calculate());

    const _adj = createAdjSign();   // the adjustment's intended sign, kept apart from its value (paycalc-hours-inputs.js)
    // True once an hours field is typed in after a background override-fetch began, so the late fetch
    // does not overwrite the edit (onPeriodChange).
    let _hoursTouchedSinceFetch = false;
    /** The latest background read of the recorded changes (`_readRecordedChanges`). */
    let _calendarAsked = Promise.resolve();
    // The loaded period's saved blob was CORRUPT: the warning promises "anything you type will replace
    // them", so the fetch must not autosave a suggestion over it — only typing or "Fill from calendar" may.
    let _periodLoadWasCorrupt = false;
    /** Read a payslip's recorded shift changes in the background. Display-only: it re-fills the gold fields and the £, and
     *  saves nothing (paycalc-roster-hint.js). @param {import('./paycalc-periods.js').Period} p @param {string} name */
    const _readRecordedChanges = (p, name) => {
        _calendarAsked = refreshFromCalendarInBackground(p, name, {
          calculate, touchedSinceFetch: () => _hoursTouchedSinceFetch, loadWasCorrupt: () => _periodLoadWasCorrupt });
    };

    function onPeriodChange() {
      _clearConfirm.reset();   // switching payslip disarms a pending two-tap Clear (paycalc-clear-confirm.js, rule 4)
      _held = null;            // a held merge answer is Try again's alone (`_loadAgain`)
      const pNum    = +/** @type {HTMLSelectElement} */ (document.getElementById('periodSelect')).value;
      const p       = periodByNum(pNum);
      if (!p) return;

      const ty = taxYearForPeriod(p);
      // How the page names this payslip: Prev / Next, ●, the meta row, the Boxing Day rows, the cards' chips,
      // the pension box's label and the rate-unconfirmed notices (paycalc-payslip-header.js — no storage).
      paintPayslipHeader({ p, pNum, ty, defaultPeriodNum: todaysVisiblePeriodNum() });   // read live: a page open past a payday moves with it

      updateTyTabs();

      // The rate (pre-rise on a payslip before the year's award) and the year's Year to Date figures.
      updateRateForPeriod(ty, p);
      // Year to Date figures are stored per tax year WITH the payslip they came from (see calculate()).
      // Both reads are CHECKED: unread figures withhold the estimate (paycalc-unread.js), never price it. The
      // select is rebuilt for THIS year even then — never another year's list under unread figures.
      const _figuresRead = updateYtdForTaxYear(ty);
      // THE WRITE GATE IS SET FOR THIS PAYSLIP before anything below may write: judged by the payslip left
      // behind, leaving an unread one (and every Try again) refused a Year to Date stamp this payslip's reads
      // allow — and a stamp left for later can file the figures against another payslip (ytdSourceToStamp).
      // Its entries are read HERE, once, and handed to loadPeriodData.
      const _entries = lsGetChecked(periodKey(p.num));
      setUnread(unreadPart({ entriesRead: _entries.ok, ytdRead: _figuresRead, settingsRead: settingsRead() }));
      _ytdRead = refreshYtdSrc(ty, { figuresRead: _figuresRead }) && _figuresRead;

      // The Settings card's hint, the setup banner and the "New tax year" notice for this payslip's
      // tax year (paycalc-settings.js → paintSettingsForYear says what each shows, and when).
      paintSettingsForYear(ty, p);

      updateBhRows(p);

      const session2 = getSession();

      // Reset the override cache before rendering the hint, setting the initial fetch state.
      resetOverrides(session2?.name ? 'checking' : 'base-only');

      // Collapse the day list — before updateRosterHint, so the later refresh doesn't re-close it.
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

      // Pay → Calendar link for this period
      const _rvl = /** @type {HTMLAnchorElement | null} */ (document.getElementById('rosterViewLink'));
      if (_rvl) _rvl.href = `./?date=${formatISO(p.start)}`;

      // Fetch admin-added overrides from Firestore in the background.
      if (session2?.name) {
        _hoursTouchedSinceFetch = false; // start watching for in-flight user edits
        _readRecordedChanges(p, session2.name);
      }

      // Load saved data for this period (which also applies the pension opt-out lock before pricing)
      loadPeriodData(p.num, _entries);

      // The back-pay card follows the viewed payslip's award year ALWAYS, open or not, so the banner and
      // take-home reflect the payslip on screen; per-year keys keep each year's tick, rates and amount apart.
      // Its saved card refused a read: the page goes unread, as at a load — never "nothing saved" (paycalc-unread.js).
      if (!syncBackPayForViewedYear() && !unreadNow()) _becomeUnread('backpay');

      stampPaycalcPrintLine();
    }

    // ── PERIOD DATA SAVE / LOAD ───────────────────────────────────────────────────
    /** The form on screen, as a save would store it. `diskRaw` is what the caller's CHECKED read found: the
     *  pension it holds is kept while an opt-out locks the box, rather than the lock's £0.00 — never a second,
     *  unchecked read, whose failure stored null over it. @param {number} pNum @param {string|null} diskRaw */
    const _readForm = (pNum, diskRaw) => { const p = periodByNum(pNum);
      return readFormData({ adjNegative: _adj.negative, periodDefaultPension: p ? periodDefaultPension(p) : null,
        savedPension: parseSavedPeriod(diskRaw).data?.pension ?? null }); };

    // ── TWO TABS, ONE PAYSLIP (paycalc-period-merge.js): `_base` is the stored payslip this form was last in
    // step with (set on load, and after every write this tab read back — `planSettingWrite`). A save merges
    // against it, so a stale tab never writes over another's; what both changed is asked about.
    /** @type {{ raw: string|null }} */
    let _base = { raw: null };
    let _asking = false;   // a merge question is open: no save until it is answered
    /** A merge answer the write gate refused while unread, for Try again to put back (`_answer`).
     *  @type {{ pNum: number, baseRaw: string|null, data: Record<string, any> }|null} */
    let _held = null;
    /** What of the payslip on screen could not be READ (paycalc-unread.js) is the write gate's, set only here
     *  (`setUnread`, paycalc-store.js): while it is set nothing is priced and the gate refuses every pay-data
     *  write. `_ytdRead` is onPeriodChange's Year to Date read. */
    let _ytdRead = true;
    /** How many calendar figures on screen are not saved — the save line's count — and whether the last `calculate`
     *  priced the payslip, so they were counted in an estimate. */
    let _unsavedShown = 0, _priced = false;
    /** The "not saved" line, its Retry (null where there is nothing to retry: a clear that could not be
     *  checked says to reload; a question is open) and the live region that speaks it — the rules are
     *  paycalc-save-line.js's. */
    const _line = createSaveLine();
    _payBusy = () => _asking || !!_held || (!!_line.text && !unreadNow());   // the module's note says why
    const NOT_SAVED = '⚠ Not saved — try again';
    const NOT_SAVED_ASK = '⚠ Not saved — this payslip was also changed in another tab';
    /**
     * A write that did not land, said. WHILE ANYTHING IS UNREAD the line stays the unread one, with its Try
     * again (a fresh load, `_loadAgain`): the write gate refused it (paycalc-store.js), and a "Not saved"
     * whose Retry is a save would return at once while unread and take Try again's place, so nothing could
     * end the state.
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

    /** Bring the form up to the units a merge took from storage, leaving every other box alone.
     *  @param {Record<string, any>} data @param {string[]} unitIds */
    function _applyFromDisk(data, unitIds) {
      if (!unitIds.length) return;
      const only = fieldsOfUnits(unitIds);
      for (const f of only) document.getElementById(f)?.classList.remove('roster-suggested');   // a typed figure now
      const { adjNegative } = writeFormData(data, { only });
      if (only.has('otherAdj')) { _adj.negative = adjNegative; _adj.paint(); }
      if (only.has('pension') && data.pension == null) _paintDefaultPension(periodByNum(currentPeriodNum()));
    }

    /** Store `data` and say "saved" only once it reads back. @param {number} pNum @param {Record<string, any>} data
     *  @param {string[]} fromDisk @returns {boolean} */
    function _commit(pNum, data, fromDisk) {
      const json = JSON.stringify(data);
      if (!paySetVerified(periodKey(pNum), json)) { _notSaved(pNum, NOT_SAVED, 'form', autosave); return false; }   // the typed work stays on screen; Retry, or the next edit, tries again
      _base = { raw: json };
      _line.stored();
      _applyFromDisk(data, fromDisk);
      recordCalendarFigures(pNum);   // the snapshot describes what was just saved: gold pairs at their saved values
      updateSaveStatus(pNum);
      return true;
    }

    // ── A MERGE ANSWER REFUSED WHILE UNREAD IS HELD, NOT DROPPED. The page can go unread while "Changed in
    // another tab" is open (a premium read refused in a re-price); the answer's write is refused by the gate,
    // and Try again (`_loadAgain`) repaints the form from STORAGE, dropping what the member typed and chose
    // to keep. So the refused answer is held with the stored version it was merged against, and once a fresh
    // load has READ the same payslip it is painted back and saved through the ordinary save (`_reapplyHeld`).
    // Nothing is written while unread (the gate still decides), and a payslip changed again elsewhere is
    // merged and asked afresh.
    /** Commit a merge answer; held if the gate refused it because the page went unread.
     *  @param {number} pNum @param {string|null} baseRaw @param {Record<string, any>} data @param {string[]} fromDisk */
    function _answer(pNum, baseRaw, data, fromDisk) {
      if (!_commit(pNum, data, fromDisk) && unreadNow()) _held = { pNum, baseRaw, data };
    }
    /** After a fresh load that READ: paint the held answer back and save it as an edit would.
     *  @param {{ pNum: number, baseRaw: string|null, data: Record<string, any> }} held */
    function _reapplyHeld(held) {
      _base = { raw: held.baseRaw };   // the version the answer was merged against, so a later change still asks
      clearRosterSuggestedAll();       // writeFormData expects the gold highlights cleared first
      _adj.negative = writeFormData(held.data).adjNegative;
      const p = periodByNum(held.pNum);
      _paintDefaultPension(held.data.pension == null ? p : null);
      if (p) applyPensionOptOutUI(p);
      _adj.paint();
      autosave();
    }

    /** Save the form on screen into payslip `pNum`, merged with any other tab's save. @param {number} pNum */
    function _savePeriod(pNum) {
      if (_asking || unreadNow()) return;   // the gate would refuse it; this keeps the unread line and its Try again (paycalc-unread.js rule 4)
      // A CHECKED read: storage that would not answer reads null too, which the merge takes for "nothing
      // saved". Not read, not saved: the figures stay on screen and the next edit tries again.
      const disk = lsGetChecked(periodKey(pNum));
      if (!disk.ok) { _notSaved(pNum, NOT_SAVED, 'form', autosave); return; }
      const diskRaw = disk.value;
      const plan = planPeriodSave({ base: _base, diskRaw, form: _readForm(pNum, diskRaw), suggested: _goldFields() });
      if (plan.kind === 'write') { _commit(pNum, plan.data, plan.fromDisk); return; }
      // Nothing readable where entries were: storage that will not answer reads null too — no question then.
      if (plan.kind === 'cleared' && !lsAvailable()) { _notSaved(pNum, NOT_SAVED, 'form', autosave); return; }
      _notSaved(pNum, NOT_SAVED_ASK);
      _asking = true;
      // A dismissal (Escape, the backdrop, Back) is "not now": nothing is written, and the next edit asks again.
      confirmDialog({ ...periodSaveQuestion(plan), dismissResult: null }).then((keepMine) => {
        _asking = false;
        if (keepMine === null || currentPeriodNum() !== pNum) return;
        const again = lsGetChecked(periodKey(pNum));
        if (!again.ok) { _notSaved(pNum, NOT_SAVED, 'form', autosave); return; }           // cannot tell whether it changed: write nothing
        if (again.value !== diskRaw) { autosave(); return; }            // changed again while asking: ask afresh
        if (plan.kind === 'conflict') {
          _answer(pNum, diskRaw, keepMine ? plan.mine : plan.theirs,
            keepMine ? plan.fromDisk : [...plan.fromDisk, ...plan.conflicts.map(c => c.unit.id)]);
        } else if (keepMine) _answer(pNum, diskRaw, _readForm(pNum, again.value), []);
        else if (plan.kind === 'cleared') loadPeriodData(pNum);   // leave it cleared: the form shows what is stored
        else return;                                              // unreadable, "Not now": the screen keeps its figures
        runCalcBackPay();
        calculate();
      });
    }

    function autosave() {
      const pNum = currentPeriodNum();   // SAVED before calculate() below: HPP and the year card read storage
      _savePeriod(pNum);
      // The hint bar's "Replace with calendar values" asks what is the MEMBER'S, typed or SAVED, so it is refreshed
      // after the save — refreshed before it, emptying the last box would leave "Replace" over nothing of theirs.
      updateRosterHint();
      runCalcBackPay();   // the lump accrues from SAVED hours, so it re-prices from what was just saved
      calculate();
    }

    // ── ANOTHER TAB WROTE (one listener, routed on the key — two would each run on another tab's clear(), `key: null`).
    //
    // A SETTING, or this year's Year to Date figures or their payslip: read them again, as Try again does. Every
    // settings save writes EVERY setting from this tab's screen (`saveSettings`), else a tab left open since the
    // morning writes its old tax code and old figures over the new ones at its next keystroke in any setting. `again`: no grade question raised mid-visit (`loadSettings`).
    // When it does NOT — while anything is unread, or while the "Not saved" line is up — is `settingsReread`
    // (paycalc-save-line.js). Then Try again (`_loadAgain`, which reads the settings too), the line's own Retry or
    // the next edit reads or saves and merges as `_savePeriod` does. A re-read also reloads the payslip, so
    // nothing more is done for it.
    //
    // THE PAYSLIP ON SCREEN: bring this form up to its figures now, where nothing this tab changed is in the way.
    // Only a prompt — `_savePeriod` checks storage itself, as a tab can miss the event.
    window.addEventListener('storage', (e) => {
      if (_asking) return;
      const pNum = currentPeriodNum(), p = periodByNum(pNum);
      const ty = p ? taxYearForPeriod(p) : null;
      const watched = [...Object.values(SK), ...(ty ? [ytdPayKey(ty), ytdTaxKey(ty), ytdSrcKey(ty)] : [])];
      if (settingsReread({ key: e.key, watched, unread: !!unreadNow(), lineText: _line.text })) {
        if (loadSettings({ again: true })) for (const repaint of Object.values(_sheets)) repaint();
        onPeriodChange();
        return;
      }
      if (e.key !== null && e.key !== periodKey(pNum)) return;
      const disk = lsGetChecked(periodKey(pNum));
      if (!disk.ok) return;                 // unread is not "cleared": the next save reads again
      const diskRaw = disk.value;
      if (diskRaw === _base.raw) return;
      const form = _readForm(pNum, diskRaw), suggested = _goldFields();
      const plan = planPeriodSave({ base: _base, diskRaw, form, suggested });
      // Cleared elsewhere: the lump accrues from SAVED hours, so it re-prices as the write path below does.
      if (plan.kind === 'cleared' && !formChangedSince(_base, form, suggested)) { loadPeriodData(pNum); runCalcBackPay(); return; }
      if (plan.kind !== 'write') return;   // a conflict, a clear over edits, or damage: the next save asks
      _base = { raw: diskRaw };
      _applyFromDisk(plan.data, plan.fromDisk);
      updateSaveStatus(pNum);
      runCalcBackPay();
      calculate();
      updateRosterHint();
    });
    /** A SETTING changed: carry only `fields` into this payslip's saved entries, then re-price (`autosave`
     *  would save the calendar's suggestion too). A CHECKED read, as `_savePeriod`'s. A write that reads back
     *  moves `_base` (`planSettingWrite`), or the next merge takes this tab's setting for another tab's.
     *  @param {string[]} fields */
    const persistSetting = (fields) => function persist() { const pNum = currentPeriodNum();
      if (unreadNow()) { calculate(); return; }   // the gate would refuse it; this keeps the unread line and its Try again
      const all = _line.settingFields(fields);   // with any setting refused before, so a "saved" covers it too
      const disk = lsGetChecked(periodKey(pNum));
      const plan = disk.ok ? planSettingWrite({ diskRaw: disk.value, baseRaw: _base.raw, formNow: _readForm(pNum, disk.value), fields: all }) : null;
      // Never "saved" over a write the device did not keep; a kept one ends only a setting's own line.
      // Nothing to carry (`write: null` — no entries stored) is kept too: a Retry after a failed read
      // must end the line, or "Not saved" stays up over a payslip with nothing left to save.
      if (!plan || (plan.write && !paySetVerified(periodKey(pNum), plan.write))) _notSaved(pNum, NOT_SAVED, 'setting', persist, all);
      else { if (plan.write) _base = { raw: plan.base }; _line.settingStored(all); updateSaveStatus(pNum); }
      calculate(); };

    /** Paint payslip `p`'s own default pension into the field; no payslip, no paint. @param {any} p */
    function _paintDefaultPension(p) {
      const pa = /** @type {HTMLInputElement | null} */ (document.getElementById('pensionAmt'));
      if (pa && p) pa.value = periodDefaultPension(p).toFixed(2);
    }

    /** Try again beside an unread line: the settings, where they were unread, then the payslip, afresh. A
     *  setting loaded after the picker sheets were drawn repaints their triggers (a set `value` does not). */
    function _loadAgain() {
      const held = _held;   // onPeriodChange forgets it: a held answer is for THIS payslip, after a read
      if (!settingsRead() && loadSettings()) for (const repaint of Object.values(_sheets)) repaint();
      onPeriodChange();
      if (!held || currentPeriodNum() !== held.pNum) return;
      if (unreadNow()) _held = held;   // still unread: held for the next Try again
      else _reapplyHeld(held);
    }
    /** A read refused while PRICING (the January premium, `readPayslipHpp`): the page goes unread then, as
     *  at a load — the line with Try again, the locks, no estimate (calculate()'s next run). @param {import('./paycalc-unread.js').UnreadPart} part */
    function _becomeUnread(part) {
      setUnread(part); _periodLoadWasCorrupt = true;
      _line.fail(unreadLine(part), { retry: _loadAgain });
      paintUnread(part); updateSaveStatus(currentPeriodNum()); calculate();
    }

    /** @param {number} pNum @param {{ ok: boolean, value: string|null }} [_read]  its entries, read by the caller */
    function loadPeriodData(pNum, _read = lsGetChecked(periodKey(pNum))) {
      /** @type {any} */
      let d = emptyPeriodData();
      // parseSavedPeriod tells CORRUPT from missing: unreadable entries must not pose as an empty form,
      // or the member could type over them unknowing. The form loads empty (nothing is deleted until
      // they type), and updateSaveStatus says so. A read storage REFUSED is neither: it is unread
      // (paycalc-unread.js) — the form loads empty, nothing is priced or written, and Try again reads again.
      const _raw = _read.value;
      const _parsed = parseSavedPeriod(_raw);
      if (_parsed.data) d = _parsed.data;
      _base = { raw: _raw };   // the version this form is now in step with — what a save merges against
      _line.reset();
      const _unread = unreadPart({ entriesRead: _read.ok, ytdRead: _ytdRead, settingsRead: settingsRead() });
      setUnread(_unread);   // the write gate (paycalc-store.js): nothing writes to pay data until this is null
      if (_unread) _line.fail(unreadLine(_unread), { retry: _loadAgain });   // Try again: a fresh load, as opening it
      _periodLoadWasCorrupt = !!_parsed.error || !!_unread;   // gates the background fetch's auto-apply
      clearRosterSuggestedAll();   // writeFormData expects the gold highlights cleared first
      _adj.negative = writeFormData(d).adjNegative; takeDownSatWarn();
      _restoreRosterSuggested(pNum);
      // No pension saved for this payslip → its own default: the step for its payday (old payslips
      // keep the old rate) and the joining-period pro-rate.
      const _pObj = periodByNum(pNum);
      _paintDefaultPension(d.pension == null ? _pObj : null);
      // The pension LOCK follows the viewed payslip (a member who left the scheme in August still
      // contributes on their July one). AFTER the paint above and BEFORE calculate(): applied after it,
      // a payslip holding a saved figure was priced WITH that deduction beside a locked £0.00.
      if (_pObj) applyPensionOptOutUI(_pObj);
      paintUnread(_unread);   // after the opt-out's lock, which releasing leaves as it is
      _adj.paint();
      // Open "more options" when this payslip has extras saved — through setDisclosure, so the
      // button's aria-expanded and arrow stay in step with it.
      const hasExtras = !!(d.slSkip || d.otherAdj);
      setDisclosure('hoursShowMore', 'hoursExtra', hasExtras);
      updateSaveStatus(pNum);
      calculate();
      // Refresh the hint AFTER the new period's values are written: onPeriodChange's earlier call
      // compared against the PREVIOUS period's hours. Display-only; always safe.
      updateRosterHint();
    }

    /** @param {number} pNum */
    function updateSaveStatus(pNum) {
      const el = /** @type {HTMLElement} */ (document.getElementById('saveStatus'));
      _paintSaveStatus(el, pNum);   // the words first: they are what the live region speaks
      _line.paint({ statusEl: el, retryBtn: document.getElementById('saveRetryBtn'), liveEl: document.getElementById('saveStatusLive') });
    }
    /** The status line's words for payslip `pNum` (paycalc-save-line.js → `saveStatusWords`). @param {HTMLElement} el @param {number} pNum */
    function _paintSaveStatus(el, pNum) {
      const read = _line.text ? null : lsGetChecked(periodKey(pNum));
      const raw = read && (read.ok ? read.value : _base.raw);   // a refused read: the copy last read or written
      const { text, cls } = saveStatusWords({ failure: _line.text, saved: raw ? parseSavedPeriod(raw) : null,
        defaultPension: periodDefaultPension(periodByNum(pNum)),
        unsavedShown: _unsavedShown, counted: _priced, canSave: _unsavedShown === 0 || lsAvailable() });   // the probe WRITES, so only when the words turn on it
      setStatus(el, text);
      el.className = `save-status ${cls}`;
    }

    // The two-tap "Clear all entries" (paycalc-clear-confirm.js holds its rules): the second tap runs
    // clearPeriod. Disarmed on a change of payslip (onPeriodChange) and when the tab is hidden, below.
    const _clearConfirm = createClearConfirm(document.getElementById('clearBtn'), clearPeriod);
    // Retry beside a "not saved" line runs the write that failed again — the last edit, the setting, or the
    // clear — so a member whose last figure was refused is not left to type something just to try again.
    document.getElementById('saveRetryBtn')?.addEventListener('click', () => _line.retry?.());
    // On hide: disarm "Select again to confirm" (iOS fires a suspended timer at once on resume — an accidental wipe), and let
    // go of the field in hand, so a figure that commits only on `change` (prior-year HPP) is kept if the page never returns.
    document.addEventListener('visibilitychange', () => { if (document.hidden) { _clearConfirm.reset(); commitFocusedField(); } });

    /** Clear the payslip on screen — the confirmed second tap of "Clear all entries". */
    function clearPeriod() {
      const pNum = currentPeriodNum();
      if (unreadNow()) return;   // the gate would refuse it; this keeps the unread line, never "Couldn't clear"
      // A CLEAR IS CHECKED, as a save is: a refused delete shows what is still stored, and says so. False
      // means "not confirmed", not "not deleted", so read again: gone is a clear, still there says so, and a
      // read that fails says the clear could not be checked.
      if (!payDelVerified(periodKey(pNum))) {
        const after = lsGetChecked(periodKey(pNum));
        if (!after.ok || after.value !== null) {
          loadPeriodData(pNum);
          if (after.ok) _notSaved(pNum, "⚠ Couldn’t clear this payslip — its saved entries are still there. Try again", 'form', clearPeriod);
          else _notSaved(pNum, "⚠ Couldn’t check this payslip was cleared — reload to see what is saved");
          return;
        }
      }
      _base = { raw: null };
      _line.stored();
      payDel(snapKey(pNum));
      // Mark the form as user-touched BEFORE blanking it: programmatic writes fire no 'input', so a
      // fetch in flight would otherwise refill + autosave the fields just cleared.
      _hoursTouchedSinceFetch = true;
      clearRosterSuggestedAll();   // writeFormData expects the gold highlights cleared first
      writeFormData(emptyPeriodData()); takeDownSatWarn();
      _paintDefaultPension(periodByNum(pNum));   // writeFormData leaves a null pension blank
      _adj.negative = false;
      _adj.paint();
      updateSaveStatus(pNum);
      runCalcBackPay();   // the lump accrues from SAVED hours, and these were just deleted — as autosave re-prices it
      calculate();
      // Refresh the roster card, so rows don't keep a ✓ against now-empty fields.
      updateRosterHint();
    }

    // ── CALCULATION ENGINE ── paycalc-price-and-paint.js: the ONE price-and-paint pass for the payslip on screen. It is
    // handed what only this coordinator holds — the adjustment's sign, whether the Year to Date figures were read,
    // and the page's answer to a read refused while pricing — and applies no rule of its own.
    const _priceAndPaint = createCalculate({
      adjNegative: () => _adj.negative,
      ytdRead: () => _ytdRead,
      becomeUnread: _becomeUnread,
    });
    // Each hours and money box's "needs a number" line first (paycalc-inputs.js → `paintHoursWarning`, `paintMoneyWarning`): before EVERY price, so a
    // payslip loaded, cleared or filled over an unreadable box takes its line down with it. LAST, the calendar figures
    // not saved (owner decision; paycalc-calendar-figures.js): every path that changes a box or storage ends here, so
    // their dashed edge and the save line's count are re-derived from both, once, after everything else has run —
    // and the welcome's list, which names what Settings shows (paycalc-welcome.js).
    const calculate = () => { for (const { hId } of HM_PAIRS) paintHoursWarning(hId); for (const id of MONEY_BOXES) paintMoneyWarning(id); _priced = _priceAndPaint();
      const pNum = currentPeriodNum(); _unsavedShown = markUnsavedCalendarFigures(pNum);
      _paintSaveStatus(/** @type {HTMLElement} */ (document.getElementById('saveStatus')), pNum); paintWelcomeFor(viewedPeriod()); };

    // ── INIT ──────────────────────────────────────────────────────────────────────
    runMigrations({ getPeriods, getLoggedMember, getPensionDefault });

    // A FIRST VISIT (owner) gets the privacy note and "Used the Pay Calculator before?" — Safari and the Home
    // Screen app keep separate copies. First = no settings and no payslip for THIS member, read after
    // runMigrations() selects the namespace; once per load, so nothing moves under a finger. A browser that
    // will not SAVE (`lsAvailable`, ls.js) swaps "Saved automatically" for a warning.
    {
      const pre = pcPrefix(), hasPayData = !!lsGet(SK.setup)
        || lsKeys().some(k => k.startsWith(pre) && classifyPayKey(k.slice(pre.length)).kind === 'payslip');
      document.getElementById('privacyNoteTop')?.classList.toggle('hidden', hasPayData);
      document.getElementById('setupRestore')?.toggleAttribute('hidden', hasPayData);
    }
    document.body.classList.toggle('storage-blocked', !lsAvailable());

    // Clamp the visible periods for a joiner this tax year (not noProRate), BEFORE the tabs and select read it.
    setEarliestVisiblePeriod(getLoggedMember());

    // The tax-year tabs, before buildPeriodSelect() + onPeriodChange() (paycalc-payslip-header.js).
    buildTyTabs(onPeriodChange);

    // The student-loan stop's payslips, after "No — still deducted", BEFORE loadSettings so the saved choice
    // restores; headed "Tax year 2026/27" like every payslip list (owner decision).
    const _slPaidOffSel = document.getElementById('slPaidOffFrom');
    if (_slPaidOffSel) appendPayslipOptions(_slPaidOffSel, visiblePeriods());

    loadSettings();
    buildPeriodSelect();
    onPeriodChange();
    // THE PAGE IS USABLE FROM HERE — the App Speed card's "usable" milestone.
    markPageReady();

    // ── EVENT LISTENERS (no inline handlers in HTML — roster-app convention) ──────

    // Period navigation. The arrows, 📍 and the tax-year tabs (and the peer stepper, Save settings)
    // take ONE tap with the keypad up (wireIosTap):
    /** @type {HTMLElement} */ (document.getElementById('periodSelect')).addEventListener('change', onPeriodChange);
    wireIosTap(/** @type {HTMLElement} */ (document.getElementById('prevBtn')), () => prevPeriod(onPeriodChange), { releaseFocus: true });
    wireIosTap(/** @type {HTMLElement} */ (document.getElementById('nextBtn')), () => nextPeriod(onPeriodChange), { releaseFocus: true });
    wireIosTap(/** @type {HTMLElement} */ (document.getElementById('todayPeriodBtn')), () => {
      _setSelectPeriod(document.getElementById('periodSelect'), todaysVisiblePeriodNum());   // the tabs' own today (paycalc-periods.js)
      onPeriodChange();
    }, { releaseFocus: true });

    /** @type {HTMLElement} */ (document.getElementById('bdBtn')).addEventListener('click', toggleBD);
    /** @type {HTMLElement} */ (document.getElementById('rosterDaysToggle')).addEventListener('click', toggleRosterDays);

    // The Hours card's own boxes: the flag a late calendar read respects, Saturday's cap, the minute clamp, the decimal
    // split, the peer stepper and "this pair is the member's now" (paycalc-hours-inputs.js).
    wireHoursInputs({ autosave, touched: () => { _hoursTouchedSinceFetch = true; } });
    // The payslip self-check figures persist with the period; autosave() re-renders the verdict.
    document.getElementById('actualNetInput')?.addEventListener('input', autosave);
    for (const _id of ['actualGrossInput', 'actualPensionInput', 'actualTaxInput', 'actualNiInput'])
      document.getElementById(_id)?.addEventListener('input', autosave);
    // The disclosure for the extra payslip lines (paycalc-disclosures.js).
    document.getElementById('actualMoreBtn')?.addEventListener('click', toggleActualMore);

    // The back-pay and Holiday Pay Premium cards' inputs — what each re-runs (paycalc-card-inputs.js); the prior
    // year's confirmed premium commits on `change`, never on `input`.
    wireBackPayInputs();
    wireHppInputs({ calculate });
    // A money box LEFT holding a shape on the way to a figure (".", "-") says so under it (paycalc-inputs.js).
    wireMoneyBoxesLeft(document, MONEY_BOXES);

    // Card collapse toggles (overlay.js): the shared chevron is each card's focusable control.
    initCardCollapse('settingsToggle',    'settingsBody',    'settingsChevron');
    initCardCollapse('payslipCardToggle', 'payslipCardBody', 'payslipCardChevron');
    initCardCollapse('hppCardToggle',     'hppCardBody',     'hppCardChevron');
    initCardCollapse('payTransferToggle', 'payTransferBody', 'payTransferChevron');
    initCardCollapse('backPayCardToggle', 'backPayBody',     'backPayCardChevron',
      /** @param {any} open */ open => {
        if (!open) return;
        // Prefill the rate boxes for the selected award year, then derive New from any defaulted "Pay rise %".
        refreshBackPayCard();
      });

    // Save settings, with its button held where it was pressed: a first save takes the welcome away above it, and Safari,
    // which does not anchor the scroll, slid the button and its "✓ Settings saved" ~640px off the top of the screen.
    const keepSaveInPlace = () => {
      const btn = /** @type {HTMLElement} */ (document.getElementById('saveSettingsBtn')), top = btn.getBoundingClientRect().top;
      confirmSettings(calculate, { unread: unreadNow() });
      window.scrollBy({ top: btn.getBoundingClientRect().top - top, behavior: 'instant' });
    };
    wireIosTap(/** @type {HTMLElement} */ (document.getElementById('saveSettingsBtn')), keepSaveInPlace, { releaseFocus: true });
    // The welcome's "Mine match — save them" IS Save settings (paycalc-welcome.js), with its own receipt and focus.
    wireIosTap(/** @type {HTMLElement} */ (document.getElementById('setupConfirmBtn')), () => confirmFromWelcome(
      () => confirmSettings(calculate, { unread: unreadNow(), foldOnSaved: true }), taxYearForPeriod(viewedPeriod())?.label ?? ''), { releaseFocus: true });

    /** @type {HTMLElement} */ (document.getElementById('hoursShowMore')).addEventListener('click', toggleHoursExtra);

    // The sticky take-home bar — every guard in it is argued in paycalc-sticky-total.js.
    initPaycalcStickyTotal();

    // Roster fill — "Fill blank fields" + the per-category "Fill →" buttons — through wireIosTap, not
    // a bare click: with the soft keyboard up iOS cancels the click as the keyboard drops (staff-reported).
    const _fillBtn = document.getElementById('fillFromRosterBtn');
    if (_fillBtn) wireIosTap(_fillBtn, () => fillFromRoster(autosave));

    // Per-category fill buttons: delegation on #rosterRows, which survives re-renders.
    const _rosterRows = document.getElementById('rosterRows');
    if (_rosterRows) wireIosTap(_rosterRows, e => {
      const catBtn = /** @type {Element} */ (e.target).closest('[data-cat]');
      if (catBtn) fillCategoryFromRoster(/** @type {HTMLElement} */ (catBtn).dataset.cat || '', autosave);
    });   // (closes the wireIosTap action)

    // The Settings card's boxes: the grade and when it starts, the tax code, the loans, and this payslip's pension
    // (paycalc-settings-inputs.js).
    wireSettingsInputs({ calculate, autosave, persistSetting, becomeUnread: _becomeUnread });

    // This payslip's ticks, and the adjustment with its ± sign (paycalc-hours-inputs.js).
    wirePayslipExtras({ autosave, adj: _adj });

    // The Year to Date card's figure boxes and its "From which payslip?" select: the source each
    // typing stamps or moves, and the pick that keeps or un-anchors it (paycalc-ytd-card.js).
    wireYtdCard({ saveSettings, calculate, locked: () => !!unreadNow(), unread: () => _becomeUnread('ytd') });

    // The two money banners' opt-in ticks and "view … card" links, and the HPP card's link to the
    // back-pay card (paycalc-money-banner.js → wireBannerTicks).
    wireBannerTicks({ calculate });

    // HPP formula toggle + disclaimer
    /** @type {HTMLElement} */ (document.getElementById('hppToggleBtn')).addEventListener('click', toggleHppNote);
    /** @type {HTMLElement} */ (document.getElementById('disclaimerToggle')).addEventListener('click', toggleDisclaimer);

    // ── LIGHTBOXES — paycalc-lightboxes.js, whose header lists them; returns About's open handle.
    const { openAboutLightbox, showPayNotice } = initPaycalcLightboxes();

    // (The service worker is registered at the top of init(). Never a second lifecycle here: two
    // controllerchange listeners fired the reload twice.)

    // The Firebase session BEFORE error reporting (a local session can outlive it, and clientErrors writes
    // are then silently rejected); the reporter starts whatever the outcome. The promise always RESOLVES, for
    // the drawer's read (AUTH_AND_SESSIONS.md → "The two-phase load (E1)"): this `soft` page has no `sessionReady`.
    let _paycalcAuthSettled = Promise.resolve();
    (function _initErrorReporting() {
      const name = getSession()?.name;
      const afterAuth = () => {
        initErrorReporter(); recordUsage('paycalc', name ?? null); recordPageLatency('paycalc', name ?? null);
        // Forced set-password overlay (AUTH_AND_SESSIONS.md → "The forced password overlay"), no `ready` barrier:
        // on this `soft` page a FAILED Firebase session is possible, and its `named`-only gate stops a block they
        // could never satisfy. The notices queue BEHIND it; `.catch`: it fails open, never costing a notice.
        initPasswordForce(name, {}).catch(() => {}).finally(() => showPayNotice());
      };
      // SOFT enforcement (AUTH_AND_SESSIONS.md → Architecture, Layer 2): the data is on the device and nothing isolated is
      // written, so a degraded session must NEVER block it — 'soft-allow' is only logged. Its one
      // 'forbidden', an Other Staff login, never reaches here (payCalculatorPrices asks the same policy).
      // A RESET IS NOT DEGRADED (AUTH_AND_SESSIONS 23): it has already ended this device's session, so the page goes too —
      // the figures and the name stayed up on a phone that had been reset because it was lost (sign-in audit, 21 Dec 2026).
      if (name) _paycalcAuthSettled = ensureNamedSession(name)
          .then(() => { if (getFirebaseAuthError() === 'auth/session-predates-reset' && !getSession()) reloadForIdentity(); })
          .then(() => { if (requirePage(getAuthSnapshot(), 'paycalc').decision === 'soft-allow') console.warn('[Auth] paycalc running without a named session — error reporting may not record.'); })
          .catch(() => {/* reporter still starts below */})
          .finally(afterAuth);
      else afterAuth();
      // The first payslip asked for its recorded changes before this session was back; refused then, they are asked for
      // again now, or the page said "Usual pattern only" for the whole visit. An hour typed meanwhile is still kept.
      // Beside the chain above, never in it: a calendar that does not answer must not hold the drawer or the notices.
      if (name) _paycalcAuthSettled.then(() => _calendarAsked).then(() => {
        const p = viewedPeriod();
        if (p && getAuthSnapshot().status === 'named' && getOverridesFetchState(p) === 'base-only') _readRecordedChanges(p, name);
      }).catch(() => {/* the badge already says so */});
    }());

    // ── THE PICKER SHEETS, THE BACKUP CARD AND THE LATE WIRING ─────────────────────
    // Every dropdown opens the app's own sheet. A title is the control's accessible name, so it carries its
    // field's visible label word for word (paycalc-copy-parity.test.mjs); the loan stop never says "paid off".
    /** @type {Record<string, () => void>} */
    const _sheets = initSelectSheets([
        { id: 'periodSelect',      title: 'Which payslip?', searchLabel: 'Search payslips', face: periodFace },
        { id: 'gradeSelect',       title: 'Your grade' },
        { id: 'gradeFrom',         title: 'Use this grade from which payslip?', searchLabel: 'Search payslips' },
        { id: 'studentLoan',       title: 'Student loan plan' },
        { id: 'pensionOptOutFrom', title: 'Not in the scheme from which payslip?', searchLabel: 'Search payslips' },
        { id: 'slPaidOffFrom',     title: 'Student loan stopped being deducted?', searchLabel: 'Search payslips' },
        { id: 'ytdSrcSelect',      title: 'From which payslip?' },
        { id: 'backPayPeriod',     title: 'Which payslip carries this lump sum?', searchLabel: 'Search payslips' },
    ], { createLightbox, drawName: drawNowDot });   // the payslip being paid now, its ● a gold dot in every payslip list

    initTransferCard();   // late: the backup card reads the per-member namespace runMigrations() chose
    // A link to #payslipCard (the premium notice's, from another page) opens that card, held in view.
    openCardNamedByHash('payslipCard', 'payslipCardBody', 'payslipCardToggle');
    wireYtdLine();   // the take-home's Year to Date line opens the same card (paycalc-result-headline.js)
    wireActualCheckSpeech();   // the payslip check's verdict is spoken on `change`, never per keystroke
    wireSettingsCard({ openCardNamedByHash });   // its desktop place in the Tab order, and the banner's link to it
    // Pay data is localStorage-only and evictable until asked otherwise — see ls.js.
    requestPersistentStorage(pcPrefix());
    // The year card's fill: reload the visible form ONLY if the fill wrote it, then recalculate.
    initYearCard({
      afterFill: (r) => {
        if ([...r.filled, ...r.checked].some((/** @type {any} */ p) => p.num === currentPeriodNum())) loadPeriodData(currentPeriodNum());
        runCalcBackPay();   // filled hours inside the award window move the lump
        calculate();
      },
    });

    // ── PRINT HEADER STAMP (paycalc-payslip-header.js) — on load, before printing and on every onPeriodChange().
    stampPaycalcPrintLine();
    window.addEventListener('beforeprint', stampPaycalcPrintLine);

    // The pill gates are `navGatesFor`'s, spread at every initNavPanel call (page-contract-parity checks
    // each call; nav-gates.test.mjs checks the answer). `_showUnsupportedRole` draws the other drawer.
    const _paycalcMember = getLoggedMember();
    initNavPanel({
        // Drawer Circular/Newsletter read waits for the session (AUTH_AND_SESSIONS.md → "The two-phase load (E1)").
        authReady: _paycalcAuthSettled,
        currentPage: 'paycalc',
        memberName:  _paycalcMember?.name || null,
        canReadDocuments: paycalcDocsGate(_paycalcMember?.name),
        ...navGatesFor(_paycalcMember?.name),   // the pill gates (auth-policy.js), as on every page
        onLogoClick: () => openAboutLightbox?.(),
        // signOutAndLeave replaces, not navigates: the pay page leaves the history, so Back cannot
        // restore it (and its figures) from the bfcache for whoever picks the shared device up next.
        onSignOut:   _paycalcMember ? () => signOutAndLeave({ to: './' }) : null,
    });
    // (About's print button is about-lightbox.js's; a copy here left the page scroll-locked.)

}
