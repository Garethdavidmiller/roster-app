// @ts-check
/**
 * paycalc-app.js — Pay Calculator coordinator for paycalc.html.
 *
 * Owns: onPeriodChange, calculate, autosave, WHEN a period is saved and loaded, INIT, event wiring.
 * Does NOT own: period arithmetic and the Year to Date source rules (paycalc-periods.js), grade, settings
 *   and the rate (paycalc-settings.js), the roster hint bar (paycalc-roster-hint.js), HPP (paycalc-hpp.js),
 *   back pay (paycalc-backpay.js), pay maths AND what a payslip is priced on (paycalc-calc.js →
 *   takeHomeInputs), HOW a field persists (paycalc-form-data.js), the two-tab merge (paycalc-period-merge.js),
 *   the result card (paycalc-breakdown.js), the sticky bar (paycalc-sticky-total.js), the Year to Date card
 *   (paycalc-ytd-card.js), the money banners (paycalc-money-banner.js), the two-tap Clear
 *   (paycalc-clear-confirm.js) and the "not saved" line (paycalc-save-line.js).
 * A new RULE belongs in one of those, not here — coordinator-ratchet.test.mjs holds this file's size.
 *
 * The body is an exported init(), called by paycalc-boot.js (CSP `script-src 'self'` blocks inline
 * module scripts), so importing this module runs nothing and the sign-in gate can early-`return`.
 */

import { initSelectSheets } from './select-sheet.js';
import { formatISO, parseSmartFloat, parseSmartFloatOrNull } from './roster-data.js';
import { printedStamp, formatClock } from './date-format.js';
import {
  RATE_125, RATE_150, RATE_300,
  taxYearForPeriod, getThresholds,
  payslipGross, pricePayslip, takeHomeInputs,
} from './paycalc-calc.js';
import { resetOverrides } from './paycalc-roster-suggestions.js';
import { lsGet, lsDel, lsKeys, lsAvailable, lsSetVerified, lsDelVerified, lsGetChecked, requestPersistentStorage } from './ls.js';
import { getSession, ensureNamedSession, reconcileExpiredIdentity } from './session.js';
import { requirePage, navGatesFor } from './auth-policy.js';
import { getAuthSnapshot } from './auth-state.js';
import { paintRoleCard, PAYCALC_SIGN_IN_ABOUT } from './paycalc-role-card.js';
import { signOutAndLeave } from './page-session.js';
import { startPage } from './page-start.js';
import {
  CONFIG, getPeriods, currentPeriodNum, periodByNum, viewedPeriod, todaysPeriodNum, payslipPeriodNum,
  hasBoxingDay, hasBankHoliday,
  updateBhRows, buildPeriodSelect,
  updateTyTabs, jumpToTaxYear, prevPeriod, nextPeriod,
  setEarliestVisiblePeriod, isTaxYearVisible, visiblePeriods,
  _setSelectPeriod, payslipMayBeInHand, ytdUpdateFrom,
  appendPayslipOptions, payslipsShownTo,
} from './paycalc-periods.js';
import { payCalculatorPrices } from './pay-audience.js';
import {
  getEffectiveContr, getLoggedMember, getProRateFactor, getPensionDefault,
  applyPensionOptOutUI, wirePensionControls, periodDefaultPension, unpricedLineFor,
  updateRateForPeriod, updateYtdForTaxYear, paintSettingsForYear,
  saveSettings, confirmSettings, loadSettings, settingsRead, periodRate, wireSettingsCard,
} from './paycalc-settings.js';
import {
  updateRosterHint, updateJoinerNotice, toggleRosterDays,
  fillCategoryFromRoster, fillFromRoster, refreshFromCalendarInBackground,
  clearRosterSuggestedAll, _restoreRosterSuggested, snapKey, HM_PAIRS, recordCalendarFigures,
} from './paycalc-roster-hint.js';
import { calcHPP, commitPriorHppActual, readPayslipHpp, applyHppMode, restoreHppState, saveHppState } from './paycalc-hpp.js';
import {
  _bpAwardTaxYear, _backdatedFromPNum, applyBpMode, bpState, onBackPayChange,
  runCalcBackPay, applyBpRisePct, refreshBackPayCard, syncBackPayForViewedYear,
} from './paycalc-backpay.js';
import { initNavPanel } from './nav-panel.js';
import { initCardCollapse, createLightbox, openCardNamedByHash, confirmDialog } from './overlay.js';
import { registerServiceWorker } from './sw-register.js';
import { initErrorReporter } from './error-reporter.js';
import { initPasswordForce } from './password-force.js';
import { recordUsage } from './usage-reporter.js';
import { recordPageLatency, markPageReady, clearLoginStart } from './perf-reporter.js';
import { SK, pcPrefix, periodKey, ytdSrcKey, runMigrations, readPayslipActuals, isActualsDev, parseSavedPeriod } from './paycalc-migrations.js';
import { initPaycalcLightboxes, initPaycalcAbout } from './paycalc-lightboxes.js';
import { fdShort, fdLong, fmt, minutesFieldText } from './paycalc-format.js';
import { initYearCard, renderYearCard } from './paycalc-year-card.js';
import { hhmmDec, clampMins, _decHintEl, decPreview, wireIosTap, commitFocusedField, paintTaxCodeWarning, hoursTextToHM } from './paycalc-inputs.js';
import { emptyPeriodData, readFormData, readOtherAdj, writeFormData, planSettingWrite, syncNoSpecialTick } from './paycalc-form-data.js';
import { planPeriodSave, periodSaveQuestion, fieldsOfUnits, formChangedSince } from './paycalc-period-merge.js';
import { initTransferCard } from './paycalc-transfer-card.js';
import { classifyPayKey } from './paycalc-inventory.js';
import { buildSummaryRows, buildLoanLines, buildBreakdownRows, buildProvChips, buildBreakBar } from './paycalc-breakdown.js';

import { setStatus } from './status-text.js';
import { renderResultHeadline, renderYtdLine, wireYtdLine, renderUnpricedPayslip, renderActualCheck } from './paycalc-result-headline.js';
import { backPayBannerCopy, hppBannerCopy, paintBanner, wireBannerTicks } from './paycalc-money-banner.js';
import { initPaycalcStickyTotal } from './paycalc-sticky-total.js';
import { createClearConfirm } from './paycalc-clear-confirm.js';
import { createSaveLine, saveStatusWords } from './paycalc-save-line.js';
import { unreadLine, unreadPart, unreadNote, paintUnread } from './paycalc-unread.js';
import { refreshYtdSrc, updateYtdNote, wireYtdCard } from './paycalc-ytd-card.js';
import { setDisclosure, toggleDisclosure, toggleHoursExtra, toggleHppNote, toggleBD, toggleDisclaimer } from './paycalc-disclosures.js';

/**
 * May the drawer's document links read (`canReadDocuments`)? Only while `name` is still this device's
 * session: on this `soft` page an offline read answers from the cache without asking a rule.
 * @param {string|null|undefined} name the member the page was drawn for
 * @returns {() => boolean}
 */
const paycalcDocsGate = (name) => () => !!name && getSession()?.name === name;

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
    registerServiceWorker();   // BEFORE the sign-in gate, as Operations/Link Designer: a signed-out view must still take an update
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
    // figure can render, and again for whoever signs in here; by the role AT THE TIME (owner, 16 Nov 2026;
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

    // The default period num selected on page load (first upcoming payday), for the ● today button.
    /** @type {number | null} */
    let _defaultPeriodNum = null;

    let _adjNegative = false; // tracks intended sign of otherAdj independently of value
    // True once an hours field is typed in after a background override-fetch began, so the late fetch
    // does not overwrite the edit (onPeriodChange).
    let _hoursTouchedSinceFetch = false;
    // The loaded period's saved blob was CORRUPT: the warning promises "anything you type will replace
    // them", so the fetch must not autosave a suggestion over it — only typing or "Fill from calendar" may.
    let _periodLoadWasCorrupt = false;

    // ── INPUT WIRING ── (readers: paycalc-inputs.js; persistence: paycalc-form-data.js). It stays here
    // because it closes over calculate(), autosave() and the period state.

    /** "7.5" (or "7,5", "7:30") splits into 7 hrs 30 mins on blur rather than truncating to 7.
     *  @param {string} hId @param {string} mId */
    function autoDecimalHours(hId, mId) {
      const hm = hoursTextToHM(/** @type {HTMLInputElement} */ (document.getElementById(hId)).value);   // paycalc-inputs.js
      if (!hm) return;
      /** @type {HTMLInputElement} */ (document.getElementById(hId)).value = String(hm.h);
      /** @type {HTMLInputElement} */ (document.getElementById(mId)).value = hm.m ? minutesFieldText(hm.m) : '';
      const hint = /** @type {HTMLElement | null} */ (_decHintEl(hId, false));
      if (hint) hint.hidden = true; // the split now shows in the hrs/mins fields
      // Re-run the Saturday contracted-hours cap on the SPLIT value: the cap fires on 'input', and
      // without this "140.5" blurred to 140h30m and was stored over the cap, with no ⚠ warning.
      if (hId === 'satH') onHhMm('satH', 'satM', 'satWarn');
      autosave();
    }

    /**
     * The Saturday contracted-hours cap. It does not re-price: every caller follows it with `autosave()`.
     * CAPPED WHEN THE BOX IS LEFT, WARNED WHILE TYPING: per keystroke it rewrote an edit passing through a
     * larger number ("32" to "36" reads 362) to the cap. The pay maths caps the hours itself (`capHours`).
     * @param {string} hId
     * @param {string} mId
     * @param {string | null} warnId
     * @param {{ cap?: boolean }} [opts]  `cap: false` while the member is still typing in the pair
     * @returns {boolean} whether it REWROTE the boxes (capped them) — the one case leaving the box must save
     */
    function onHhMm(hId, mId, warnId, { cap = true } = {}) {
      // Validate Saturday hours don't exceed contracted hours (pro-rated for joining periods)
      if (warnId) {
        const hrs   = hhmmDec(hId, mId);
        const warn  = document.getElementById(warnId);
        const curP  = viewedPeriod();
        const contr = getEffectiveContr(curP);
        if (hrs > contr && !cap) {
          if (warn) { setStatus(warn, `⚠ More than ${contr} hrs, your contracted maximum for this period — it is capped there when you leave the box`); warn.classList.add('show'); }
        } else if (hrs > contr) {
          /** @type {HTMLInputElement} */ (document.getElementById(hId)).value = String(contr);
          /** @type {HTMLInputElement} */ (document.getElementById(mId)).value = minutesFieldText(0);
          if (warn) { setStatus(warn, `⚠ Capped at ${contr} hrs — your contracted maximum for this period`); warn.classList.add('show'); }
          return true;
        } else {
          if (warn) warn.classList.remove('show');
        }
      }
      return false;
    }

    function onPeriodChange() {
      _clearConfirm.reset();   // switching payslip disarms a pending two-tap Clear (paycalc-clear-confirm.js, rule 4)
      const pNum    = +/** @type {HTMLSelectElement} */ (document.getElementById('periodSelect')).value;
      const p       = periodByNum(pNum);
      if (!p) return;

      // Prev / Next button states — over the VISIBLE periods (a new starter is clamped to their join
      // year), so the button state matches what prevPeriod/nextPeriod can actually navigate to.
      const _navPeriods = visiblePeriods();
      const idx = _navPeriods.findIndex(/** @param {any} x */ x => x.num === pNum);
      const prevBtn = /** @type {HTMLButtonElement} */ (document.getElementById('prevBtn'));
      const nextBtn = /** @type {HTMLButtonElement} */ (document.getElementById('nextBtn'));
      prevBtn.disabled = (idx <= 0);
      nextBtn.disabled = (idx >= _navPeriods.length - 1);
      prevBtn.setAttribute('aria-label', idx <= 0
        ? 'No earlier period available — this is the first one'
        : 'View earlier period');
      nextBtn.setAttribute('aria-label', idx >= _navPeriods.length - 1
        ? 'No later period available — this is the last one'
        : 'View later period');

      // Show the ● today-period button only when not on the default (current) period
      const todayPeriodBtn = document.getElementById('todayPeriodBtn');
      if (todayPeriodBtn) {
        todayPeriodBtn.classList.toggle('hidden', pNum === _defaultPeriodNum);
      }

      const ty = taxYearForPeriod(p);
      const startStr = fdShort(p.start);
      const cutLongStr = fdLong(p.cutoff);
      // The payday is NOT repeated here (the select already reads "Paid 31 July 2026 · P20"): the meta
      // row carries the shift window, LABELLED "Hours worked", and the tax year; the P-badge cross-checks.
      /** @type {HTMLElement} */ (document.getElementById('pmRange')).textContent   = `Hours worked ${startStr} – ${cutLongStr}`;
      /** @type {HTMLElement} */ (document.getElementById('pmSub')).textContent     = `Tax year ${ty.label}`;
      /** @type {HTMLElement} */ (document.getElementById('periodBadge')).textContent = `P${payslipPeriodNum(p)}`;
      // fdLong, not fd: the picker above says "Paid 28 August 2026", and the most-read line of the page
      // must not spell the same date "28 Aug 26" a foot below it.
      /** @type {HTMLElement} */ (document.getElementById('netPeriod')).textContent   = `Paid ${fdLong(p.payday)}`;

      const boxing = hasBoxingDay(p);
      /** @type {HTMLElement} */ (document.getElementById('boxingBanner')).classList.toggle('visible', boxing);
      /** @type {HTMLElement} */ (document.getElementById('boxingRow')).classList.toggle('hidden', !boxing);
      // No blanking of the hidden Boxing Day boxes: loadPeriodData writes every box from the payslip's
      // saved entries, and calculate() reads Boxing Day hours only where the payslip has one.

      updateTyTabs();

      // The tax-year chip on the back-pay, HPP and Year to Date headers says WHICH year each card is
      // editing, even shut — COMPACT ("26/27"), as the full form wrapped the longest title on a phone.
      const _chipYear = /^\d{4}\/\d{2}$/.test(ty.label) ? ty.label.slice(2) : ty.label;   // drop the century
      for (const _cid of ['bpYearChip', 'hppYearChip', 'ytdYearChip']) {
        const _chip = document.getElementById(_cid);
        if (_chip) _chip.textContent = _chipYear;
      }
      // The Settings chip names the PAYSLIP on screen by its payday (the rate and pension are per
      // payslip, and staff remember paydates, not P-numbers); its summary carries the tax year.
      const _spc = document.getElementById('settingsPeriodChip');
      if (_spc) _spc.textContent = fdShort(p.payday);

      // The rate (pre-rise on a payslip before the year's award) and the year's Year to Date figures.
      updateRateForPeriod(ty, p);
      // Year to Date figures are stored per tax year WITH the payslip they came from (see calculate()).
      // Both reads are CHECKED: unread figures withhold the estimate (paycalc-unread.js), never price it. The
      // select is rebuilt for THIS year even then — never another year's list under unread figures.
      const _figuresRead = updateYtdForTaxYear(ty);
      _ytdRead = refreshYtdSrc(ty, { figuresRead: _figuresRead }) && _figuresRead;

      // This tax year's HPP amount source, restored BEFORE loadPeriodData() runs calculate() (calcHPP
      // reads the mode), so each year shows its own choice.
      restoreHppState(ty);
      // The pension field's "for the … payslip" label.
      const pensionPeriodLbl = document.getElementById('pensionPeriodLabel');
      if (pensionPeriodLbl) pensionPeriodLbl.textContent = `for the ${fdShort(p.payday)} payslip`;

      // The Settings card's hint, the setup banner and the "New tax year" notice for this payslip's
      // tax year (paycalc-settings.js → paintSettingsForYear says what each shows, and when).
      paintSettingsForYear(ty, p);

      updateBhRows(p);

      // The rate-unconfirmed notices show ONLY on TODAY'S payslip (owner): warning on all 13 buried it.
      // todaysPeriodNum(), NOT currentPeriodNum() — which is the SELECTED period, so comparing it with
      // p.num is always true. Shown in Settings and on the result card, so it is seen with Settings shut.
      const _rateUnconfirmed = !!ty.rateUnconfirmed && p.num === todaysPeriodNum();
      const _rateNoticeEl = document.getElementById('rateUnconfirmedNotice');
      if (_rateNoticeEl) _rateNoticeEl.classList.toggle('hidden', !_rateUnconfirmed);
      const _resultRateNotice = document.getElementById('resultRateNotice');
      if (_resultRateNotice) _resultRateNotice.classList.toggle('hidden', !_rateUnconfirmed);

      const session2 = getSession();

      // Reset the override cache before rendering the hint, setting the initial fetch state.
      resetOverrides(session2?.name ? 'checking' : 'base-only');

      // Collapse the day list — before updateRosterHint, so the later refresh doesn't re-close it.
      const _dayListEl    = document.getElementById('rosterDayList');
      const _daysToggleEl = document.getElementById('rosterDaysToggle');
      if (_dayListEl)    _dayListEl.style.display = 'none';
      if (_daysToggleEl) { _daysToggleEl.textContent = 'Show days ▼'; _daysToggleEl.setAttribute('aria-expanded', 'false'); }

      updateRosterHint();
      updateJoinerNotice(p);

      // Pay → Calendar link for this period
      const _rvl = /** @type {HTMLAnchorElement | null} */ (document.getElementById('rosterViewLink'));
      if (_rvl) _rvl.href = `./?date=${formatISO(p.start)}`;

      // Fetch admin-added overrides from Firestore in the background.
      if (session2?.name) {
        _hoursTouchedSinceFetch = false; // start watching for in-flight user edits
        // Display-only: it re-fills the gold fields and the £, and saves nothing (paycalc-roster-hint.js).
        refreshFromCalendarInBackground(p, session2.name, {
          calculate, touchedSinceFetch: () => _hoursTouchedSinceFetch, loadWasCorrupt: () => _periodLoadWasCorrupt,
        });
      }

      // Load saved data for this period (which also applies the pension opt-out lock before pricing)
      loadPeriodData(p.num);

      // The back-pay card follows the viewed payslip's award year ALWAYS, open or not, so the banner and
      // take-home reflect the payslip on screen; per-year keys keep each year's tick, rates and amount apart.
      syncBackPayForViewedYear();

      stampPaycalcPrintLine();
    }

    // ── PERIOD DATA SAVE / LOAD ───────────────────────────────────────────────────
    function updateAdjSign() {
      const btn = /** @type {HTMLElement} */ (document.getElementById('adjSignBtn'));
      btn.textContent = _adjNegative ? '−' : '+';
      btn.setAttribute('aria-label', _adjNegative ? 'Takes off pay — select to add instead' : 'Adds to pay — select to deduct instead');
      btn.classList.toggle('negative', _adjNegative);
    }

    /** The form on screen, as a save would store it. `diskRaw` is what the caller's CHECKED read found: the
     *  pension it holds is kept while an opt-out locks the box, rather than the lock's £0.00 — never a second,
     *  unchecked read, whose failure stored null over it. @param {number} pNum @param {string|null} diskRaw */
    const _readForm = (pNum, diskRaw) => { const p = periodByNum(pNum);
      return readFormData({ adjNegative: _adjNegative, periodDefaultPension: p ? periodDefaultPension(p) : null,
        savedPension: parseSavedPeriod(diskRaw).data?.pension ?? null }); };

    // ── TWO TABS, ONE PAYSLIP (paycalc-period-merge.js): `_base` is the stored payslip this form was last in
    // step with (set on load, and after every write this tab read back — `planSettingWrite`). A save merges
    // against it, so a stale tab never writes over another's; what both changed is asked about.
    /** @type {{ raw: string|null }} */
    let _base = { raw: null };
    let _asking = false;   // a merge question is open: no save until it is answered
    /** What of the payslip on screen could not be READ (paycalc-unread.js), or null: while it is set nothing
     *  is priced and nothing writes to the payslip. `_ytdRead` is onPeriodChange's Year to Date read. */
    let _unread = /** @type {import('./paycalc-unread.js').UnreadPart|null} */ (null), _ytdRead = true;
    /** The "not saved" line, its Retry (null where there is nothing to retry: a clear that could not be
     *  checked says to reload; a question is open) and the live region that speaks it — the rules are
     *  paycalc-save-line.js's. */
    const _line = createSaveLine();
    const NOT_SAVED = '⚠ Not saved — try again';
    const NOT_SAVED_ASK = '⚠ Not saved — this payslip was also changed in another tab';
    /** @param {number} pNum @param {string} text @param {'form'|'setting'} [from] @param {(() => void) | null} [retry] @param {string[]} [fields] */
    const _notSaved = (pNum, text, from = 'form', retry = null, fields = []) => { _line.fail(text, { from, retry, fields }); updateSaveStatus(pNum); };
    /** The boxes showing the calendar's suggestion rather than a typed figure. */
    const _goldFields = () => new Set([...document.querySelectorAll('.roster-suggested')].map(el => el.id));

    /** Bring the form up to the units a merge took from storage, leaving every other box alone.
     *  @param {Record<string, any>} data @param {string[]} unitIds */
    function _applyFromDisk(data, unitIds) {
      if (!unitIds.length) return;
      const only = fieldsOfUnits(unitIds);
      for (const f of only) document.getElementById(f)?.classList.remove('roster-suggested');   // a typed figure now
      const { adjNegative } = writeFormData(data, { only });
      if (only.has('otherAdj')) { _adjNegative = adjNegative; updateAdjSign(); }
      if (only.has('pension') && data.pension == null) _paintDefaultPension(periodByNum(currentPeriodNum()));
    }

    /** Store `data` and say "saved" only once it reads back. @param {number} pNum @param {Record<string, any>} data
     *  @param {string[]} fromDisk @returns {boolean} */
    function _commit(pNum, data, fromDisk) {
      const json = JSON.stringify(data);
      if (!lsSetVerified(periodKey(pNum), json)) { _notSaved(pNum, NOT_SAVED, 'form', autosave); return false; }   // the typed work stays on screen; Retry, or the next edit, tries again
      _base = { raw: json };
      _line.stored();
      _applyFromDisk(data, fromDisk);
      recordCalendarFigures(pNum);   // the snapshot describes what was just saved: gold pairs at their saved values (paycalc-3-1)
      updateSaveStatus(pNum);
      return true;
    }

    /** Save the form on screen into payslip `pNum`, merged with any other tab's save. @param {number} pNum */
    function _savePeriod(pNum) {
      if (_asking || _unread) return;   // never a save over figures this page has not read (paycalc-unread.js rule 4)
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
          _commit(pNum, keepMine ? plan.mine : plan.theirs,
            keepMine ? plan.fromDisk : [...plan.fromDisk, ...plan.conflicts.map(c => c.unit.id)]);
        } else if (keepMine) _commit(pNum, _readForm(pNum, again.value), []);
        else if (plan.kind === 'cleared') loadPeriodData(pNum);   // leave it cleared: the form shows what is stored
        else return;                                              // unreadable, "Not now": the screen keeps its figures
        runCalcBackPay();
        calculate();
      });
    }

    function autosave() {
      const pNum = currentPeriodNum();   // SAVED before calculate() below: HPP and the year card read storage
      _savePeriod(pNum);
      runCalcBackPay();   // the lump accrues from SAVED hours, so it re-prices from what was just saved (paycalc-2-2)
      calculate();
    }

    // Another tab saved: bring this form up to its figures now, where nothing this tab changed is in
    // the way. Only a prompt — `_savePeriod` checks storage itself, as a tab can miss the event.
    window.addEventListener('storage', (e) => {
      const pNum = currentPeriodNum();
      if (_asking || (e.key !== null && e.key !== periodKey(pNum))) return;
      const disk = lsGetChecked(periodKey(pNum));
      if (!disk.ok) return;                 // unread is not "cleared": the next save reads again
      const diskRaw = disk.value;
      if (diskRaw === _base.raw) return;
      const form = _readForm(pNum, diskRaw), suggested = _goldFields();
      const plan = planPeriodSave({ base: _base, diskRaw, form, suggested });
      if (plan.kind === 'cleared' && !formChangedSince(_base, form, suggested)) { loadPeriodData(pNum); return; }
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
      if (_unread) { calculate(); return; }   // nothing is carried into a payslip this page has not read
      const all = _line.settingFields(fields);   // with any setting refused before, so a "saved" covers it too
      const disk = lsGetChecked(periodKey(pNum));
      const plan = disk.ok ? planSettingWrite({ diskRaw: disk.value, baseRaw: _base.raw, formNow: _readForm(pNum, disk.value), fields: all }) : null;
      // Never "saved" over a write the device did not keep; a kept one ends only a setting's own line.
      // Nothing to carry (`write: null` — no entries stored) is kept too: a Retry after a failed read
      // must end the line, or "Not saved" stays up over a payslip with nothing left to save.
      if (!plan || (plan.write && !lsSetVerified(periodKey(pNum), plan.write))) _notSaved(pNum, NOT_SAVED, 'setting', persist, all);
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
      if (!settingsRead() && loadSettings()) for (const repaint of Object.values(_sheets)) repaint();
      onPeriodChange();
    }
    /** A read refused while PRICING (the January premium, `readPayslipHpp`): the page goes unread then, as
     *  at a load — the line with Try again, the locks, no estimate (calculate()'s next run). @param {import('./paycalc-unread.js').UnreadPart} part */
    function _becomeUnread(part) {
      _unread = part; _periodLoadWasCorrupt = true;
      _line.fail(unreadLine(part), { retry: _loadAgain });
      paintUnread(part); updateSaveStatus(currentPeriodNum()); calculate();
    }

    /** @param {number} pNum */
    function loadPeriodData(pNum) {
      /** @type {any} */
      let d = emptyPeriodData();
      // parseSavedPeriod tells CORRUPT from missing: unreadable entries must not pose as an empty form,
      // or the member could type over them unknowing. The form loads empty (nothing is deleted until
      // they type), and updateSaveStatus says so. A read storage REFUSED is neither: it is unread
      // (paycalc-unread.js) — the form loads empty, nothing is priced or written, and Try again reads again.
      const _read = lsGetChecked(periodKey(pNum));
      const _raw = _read.value;
      const _parsed = parseSavedPeriod(_raw);
      if (_parsed.data) d = _parsed.data;
      _base = { raw: _raw };   // the version this form is now in step with — what a save merges against
      _line.reset();
      _unread = unreadPart({ entriesRead: _read.ok, ytdRead: _ytdRead, settingsRead: settingsRead() });
      if (_unread) _line.fail(unreadLine(_unread), { retry: _loadAgain });   // Try again: a fresh load, as opening it
      _periodLoadWasCorrupt = !!_parsed.error || !!_unread;   // gates the background fetch's auto-apply
      clearRosterSuggestedAll();   // writeFormData expects the gold highlights cleared first
      _adjNegative = writeFormData(d).adjNegative;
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
      updateAdjSign();
      // Open "more options" when this payslip has extras saved — through setDisclosure, so the
      // button's aria-expanded and arrow stay in step with it.
      const hasExtras = !!(d.slSkip || d.otherAdj);
      setDisclosure('hoursShowMore', 'hoursExtra', hasExtras, { arrowSel: '.show-more-arrow' });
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
        defaultPension: periodDefaultPension(periodByNum(pNum)) });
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
      if (_unread) return;   // never a delete of entries this page has not read
      // A CLEAR IS CHECKED, as a save is: a refused delete shows what is still stored, and says so. False
      // means "not confirmed", not "not deleted", so read again: gone is a clear, still there says so, and a
      // read that fails says the clear could not be checked.
      if (!lsDelVerified(periodKey(pNum))) {
        const after = lsGetChecked(periodKey(pNum));
        if (!after.ok || after.value !== null) {
          loadPeriodData(pNum);
          if (after.ok) _notSaved(pNum, "⚠ Couldn't clear this payslip — its saved entries are still there. Try again", 'form', clearPeriod);
          else _notSaved(pNum, "⚠ Couldn't check this payslip was cleared — reload to see what is saved");
          return;
        }
      }
      _base = { raw: null };
      _line.stored();
      lsDel(snapKey(pNum));
      // Mark the form as user-touched BEFORE blanking it: programmatic writes fire no 'input', so a
      // fetch in flight would otherwise refill + autosave the fields just cleared.
      _hoursTouchedSinceFetch = true;
      clearRosterSuggestedAll();   // writeFormData expects the gold highlights cleared first
      writeFormData(emptyPeriodData());
      _paintDefaultPension(periodByNum(pNum));   // writeFormData leaves a null pension blank
      _adjNegative = false;
      updateAdjSign();
      updateSaveStatus(pNum);
      runCalcBackPay();   // the lump accrues from SAVED hours, and these were just deleted — as autosave re-prices it
      calculate();
      // Refresh the roster card, so rows don't keep a ✓ against now-empty fields.
      updateRosterHint();
    }

    // The last breakdown render, so an identical string skips innerHTML's parse and layout. The
    // summary is not cached: a confirmed payslip's figures write it too (paycalc-result-headline.js).
    /** @type {string | null} */
    let _lastBdBodyHtml = null;

    // ── CALCULATION ENGINE ────────────────────────────────────────────────────────
    /** The hours rows' badges: the multiplier and its £ an hour on THIS payslip — the multiplier alone with no
     *  rate, never CEA's £ or the last payslip's (invariant 13). @param {number|null} rate */
    function updateBadges(rate) {
      /** @type {(r: number, mult: any) => string} */
      const f = (r, mult) => (rate == null ? `${mult}×` : `${mult}×  ·  £${(rate * r).toFixed(2)}/hr`);
      /** @type {HTMLElement} */ (document.getElementById('badge-sat')).textContent = f(RATE_125, '1.25');
      /** @type {HTMLElement} */ (document.getElementById('badge-bh')).textContent   = f(RATE_125, '1.25');
      /** @type {HTMLElement} */ (document.getElementById('badge-bhot')).textContent = f(RATE_125, '1.25');
      /** @type {HTMLElement} */ (document.getElementById('badge-ot')).textContent   = f(RATE_125, '1.25');
      /** @type {HTMLElement} */ (document.getElementById('badge-rdw')).textContent = f(RATE_125, '1.25');
      /** @type {HTMLElement} */ (document.getElementById('badge-sun')).textContent = f(RATE_150, '1.5');
      /** @type {HTMLElement} */ (document.getElementById('badge-box')).textContent = f(RATE_300, '3');
    }

    /** The share-of-pay bar and its legend above the summary (buildBreakBar); no pay, neither shows.
     *  @param {{ gross:number, pension:number, tax:number, ni:number, sl:number, net:number }} figures */
    function updateBreakBar(figures) {
      const bar = document.getElementById('payBreakBar'), legend = document.getElementById('payBreakLegend');
      const b = bar && legend ? buildBreakBar(figures) : null;
      bar?.classList.toggle('pbb-visible', !!b);
      legend?.classList.toggle('pbb-visible', !!b);
      if (b && bar && legend) { bar.innerHTML = b.bar; legend.innerHTML = b.legend; }
    }

    function calculate() {
      // Resolve thresholds for the selected period's tax year
      const _pNum   = currentPeriodNum();
      const _curP   = periodByNum(_pNum);
      if (!_curP) { renderYtdLine(null); return; }   // from here on there is always a payslip
      syncNoSpecialTick();   // hours on screen, typed or gold, supersede the no-special-rate-hours tick
      const _ty     = taxYearForPeriod(_curP);
      const thresholds = getThresholds(_ty.label);

      // The rate from `periodRate`, as the rate field and Settings hint read it: weighted by days, UNROUNDED
      // (paycalc.md invariant 17). NO rate is a role with no confirmed rates: no figure (invariant 13).
      const _rate = periodRate(_ty, _curP).rate;
      // NOR from figures nobody read (paycalc-unread.js rule 2): the same "no figure" state, saying why.
      const _unreadNote = _rate == null ? '' : unreadNote(_unread);
      renderUnpricedPayslip(_rate == null ? unpricedLineFor(_curP) : _unreadNote);
      // No estimate, so no Year to Date source is passed: never the last payslip's "in use" beside £–.
      // calcHPP stores nothing while anything is unread (paycalc-hpp.js), and says when the Year to Date pay it reads is the part.
      if (_rate == null || _unreadNote) { updateBadges(_rate == null ? null : Math.max(0, _rate)); calcHPP({ hold: !!_unread, ytdRead: _ytdRead }); renderYtdLine(null); updateYtdNote(_ty, _curP, 0, false, ''); return; }
      const rate = Math.max(0, _rate);
      updateBadges(rate);
      const r125 = rate * RATE_125;
      const r150 = rate * RATE_150;
      const r300 = rate * RATE_300;
      const peer = +(/** @type {HTMLElement} */ (document.getElementById('peerVal'))).textContent;

      const otherAdj = readOtherAdj(_adjNegative);   // to the penny, as a save stores it

      // The hours, the London Allowance and contracted hours (a joiner's share scales them) and the gross:
      // payslipGross (paycalc-calc.js), through hhmmDec. All DOM reads done until the UI writes below.
      const { london: LONDON, satHrs, bhHrs, bhOtHrs, oHrs, rHrs, sHrs, bHrs,
              gross, satCapped, bhCapped, nonBhNorm,
              gBasicNorm, gBasicSat, gBankHol, gBhOt, gOvertime,
              gRdw, gSunday, gBoxing, gPeer } = payslipGross(_curP, _ty, {
        rate, peerDays: peer, otherAdj,
        hours: hhmmDec, hasBankHoliday, hasBoxingDay, getProRateFactor, getEffectiveContr,
      });

      // The back-pay lump, its paid-in payslip and the opt-in tick; whether it JOINS is takeHomeInputs' rule.
      const { amount: _bpAmount, pNum: _bpPNum, isEstimate: _bpIsEstimate, included: _bpIncluded,
              fromPayslip: _bpFromPayslip } = bpState();

      // The HPP card FIRST: it stores the premiums read below (via updatePriorHpp), or the January banner
      // paints from nothing. calcHPP takes no back-pay input (invariant 5), nor anything calculate() works out.
      // The premium on THIS payslip (a January payslip's is the prior year's) is read CHECKED, before calcHPP
      // too, which would store over a figure it could not read: refused either time, the page is unread.
      const _hppReadFirst = readPayslipHpp(_curP).ok;
      if (_hppReadFirst) calcHPP();
      const _hppRes = readPayslipHpp(_curP), _hppTy = _hppRes.ty;   // a CONFIRMED actual (even £0) beats the estimate
      if (!_hppReadFirst || !_hppRes.ok) { _becomeUnread('hpp'); return; }
      // The Year to Date card's January pointer shows ONLY on that payslip (owner), where the HPP confirm
      // box can take the figure: employed in the premium's year, and the payslip in hand or confirmed.
      const _janHint = document.getElementById('ytdJanHppHint');
      if (_janHint) _janHint.hidden = !(_hppTy && isTaxYearVisible(_hppTy)
          && (_hppRes.hasActual || payslipMayBeInHand(_curP)));
      const _hppAmount     = _hppRes.amount;      // the HPP figure landing on this January payslip
      const _hppIsEstimate = _hppRes.isEstimate;
      const _hppIncluded   = _hppRes.included;   // OPT-IN, like back pay: the tick for this premium's tax year

      // The "updates automatically" hint is for first use: once this payslip has hours it hides, and
      // the provenance chips use the space for facts.
      const _netHintEl = document.getElementById('netHint');
      if (_netHintEl) _netHintEl.hidden =
        satHrs > 0 || bhHrs > 0 || bhOtHrs > 0 || oHrs > 0 || rHrs > 0 || sHrs > 0 || bHrs > 0 || peer > 0;

      // Plan 5 is not repayable before 2026/27: the option is disabled where thresholds.sl has no plan5
      // key. A pre-existing plan5 selection is NOT reset (it stays valid for 2026/27): it computes £0
      // here and the row below explains it.
      const _slSel    = /** @type {HTMLSelectElement} */ (document.getElementById('studentLoan'));
      const _plan5Allowed = !!(/** @type {Record<string, any>} */ (thresholds.sl)).plan5;
      const _plan5Opt = /** @type {HTMLOptionElement|null} */ (_slSel.querySelector('option[value="plan5"]'));
      if (_plan5Opt) _plan5Opt.disabled = !_plan5Allowed;

      const plan   = _slSel.value;
      const pgLoan = /** @type {HTMLInputElement} */ (document.getElementById('pgLoanCheck')).checked;
      const slSkip = /** @type {HTMLInputElement} */ (document.getElementById('slSkipCheck')).checked;
      // One undergraduate plan AND a Postgraduate Loan can be repaid together — HMRC deducts each
      // independently; the summary shows a line per active loan (pricePayslip, buildLoanLines).
      const _anyLoan = plan !== 'none' || pgLoan;
      // The "not deducted this period" skip + its row apply to whichever loan(s) are active.
      /** @type {HTMLElement} */ (document.getElementById('slSkipRow')).classList.toggle('hidden', !_anyLoan);
      // The loans' stop: both stop together from one payslip; a member whose loans end apart uses the
      // per-period skip for the gap. Where it applies is takeHomeInputs' rule 4, below.
      const _slPaidOffSel   = /** @type {HTMLSelectElement|null} */ (document.getElementById('slPaidOffFrom'));
      const _slPaidOffField = document.getElementById('slPaidOffField');
      if (_slPaidOffField) _slPaidOffField.classList.toggle('hidden', !_anyLoan);
      // The Year to Date figures and the payslip they came from (cumulative PAYE; W1/M1/X excluded).
      const _ytdSrc = parseInt(lsGet(ytdSrcKey(_ty)) ?? '', 10) || 0;

      // WHAT THIS PAYSLIP IS PRICED ON: the boxes, read (a blank or unreadable box is null, never 0);
      // the rules that decide from them are takeHomeInputs' (paycalc-calc.js), tested there.
      const {
        bpThisPeriod: _bpThisPeriod, hppForPeriod: _hppForPeriod, grossWithBp, pension,
        slStopFrom: _slPaidOffFromP, slPaidOff, pricing,
      } = takeHomeInputs({
        p: _curP, ty: _ty, gross, plan, pgLoan, slSkip, thresholds,
        backPay: { pNum: _bpPNum, amount: _bpAmount, included: _bpIncluded },
        premium: { amount: _hppAmount, included: _hppIncluded },
        pensionBox: parseSmartFloatOrNull(/** @type {HTMLInputElement|null} */ (document.getElementById('pensionAmt'))?.value),
        pensionDefault: periodDefaultPension(_curP),
        slStopShown: _slPaidOffSel?.value, slStopStored: lsGet(SK.slPaidOff),
        ytdPay: parseSmartFloatOrNull(/** @type {HTMLInputElement|null} */ (document.getElementById('ytdPay'))?.value),
        ytdTax: parseSmartFloatOrNull(/** @type {HTMLInputElement|null} */ (document.getElementById('ytdTax'))?.value),
        ytdSrc: _ytdSrc,
        taxCode: /** @type {HTMLInputElement} */ (document.getElementById('taxCode')).value,
      });
      const pensionWarn = document.getElementById('pensionWarn');
      if (pensionWarn) pensionWarn.classList.toggle('show', pension > grossWithBp && pension > 0);
      // PRICED by the one pipeline the year so far also uses (pricePayslip). Nothing below re-prices.
      const {
        sacGross, ni, slUnder, slPost, sl, afterPension: _shownAfterPension, net,
        tax, usingCumulative, refund: taxRefund, code: taxCodeUsed, recognised: taxCodeKnown,
        payLimited: taxPayLimited, ytdMisfit: taxYtdMisfit,
      } = pricePayslip(pricing);
      paintTaxCodeWarning({ code: taxCodeUsed, recognised: taxCodeKnown });   // a code priced on 1257L says so
      updateYtdNote(_ty, _curP, _ytdSrc, usingCumulative, taxCodeUsed, !!taxYtdMisfit);   // "in use" is what computeTax did

      // The loan rows of the summary, which never leave a £0 unexplained — buildLoanLines says how.
      const _slPaidOffP = slPaidOff ? periodByNum(_slPaidOffFromP) : null;
      const slLines = buildLoanLines({
        sacGross, plan, planLabel: _slSel.selectedOptions[0]?.textContent?.trim() ?? plan, pgLoan, slUnder, slPost, slSkip,
        slPaidOff, paidOffDay: _slPaidOffP ? fdShort(_slPaidOffP.payday) : '', sl: thresholds.sl, tyLabel: _ty.label,
      });

      updateBreakBar({ gross: grossWithBp, pension, tax, ni, sl, net });

      // UI
      /** @type {HTMLElement} */ (document.getElementById('netDisplay')).textContent = fmt(net);
      /** @type {HTMLElement} */ (document.getElementById('pensionRef')).textContent = pension.toFixed(2);

      // Check against the real payslip (paycalc-result-headline.js → renderActualCheck): the pension
      // the estimate DEDUCTED (sacGross floors at zero), and the payslip its Year to Date figures came from.
      const _srcP = _ytdSrc ? periodByNum(_ytdSrc) : null;
      renderActualCheck({ inHand: payslipMayBeInHand(_curP), net, taxCode: taxCodeUsed, recognised: taxCodeKnown,
        deducted: Math.min(pension, Math.max(0, grossWithBp)), ytdFrom: usingCumulative && _srcP ? fdShort(_srcP.payday) : '',
        estimate: { gross: _shownAfterPension, pension, tax, ni, net } });

      // Provenance chips under the take-home £ — what fed THIS number; none on a normal payslip.
      const _chipsEl = document.getElementById('provChips');
      if (_chipsEl) {
        _chipsEl.innerHTML = buildProvChips({
          usingCumulative,
          srcLabel: _srcP ? fdShort(_srcP.payday) : '',
          bpAmount: _bpThisPeriod, hppAmount: _hppForPeriod,
          hoursFromCalendar: !!document.querySelector('#hoursCard .roster-suggested'),
        });
      }

      // The result markup is paycalc-breakdown.js's, whose fields are named as these locals.
      /** @type {HTMLElement} */ (document.getElementById('summary')).innerHTML = buildSummaryRows({
        _bpThisPeriod, _hppForPeriod, gross, grossWithBp, _bpIsEstimate, _hppIsEstimate,
        pension, sacGross: _shownAfterPension, usingCumulative, tax, ni, slLines, net, taxRefund,
        taxCode: taxCodeUsed, taxCodeRecognised: taxCodeKnown, taxPayLimited, taxYtdMisfit, ytdFrom: _srcP ? fdShort(_srcP.payday) : '',
      });

      const bd = buildBreakdownRows({
        nonBhNorm, rate, gBasicNorm, satCapped, r125, gBasicSat, bhCapped, gBankHol,
        bhOtHrs, gBhOt, oHrs, gOvertime, rHrs, gRdw, sHrs, r150, gSunday, bHrs, r300, gBoxing,
        peer, gPeer, LONDON, otherAdj, slSkip, slPaidOff, plan, pgLoan, usingCumulative,
        _bpThisPeriod, _bpIsEstimate, _hppForPeriod, _hppIsEstimate,
        paidOffDay: _slPaidOffP ? fdShort(_slPaidOffP.payday) : '',
        ytdFrom: _srcP ? fdShort(_srcP.payday) : '',
      });
      if (bd !== _lastBdBodyHtml) {
        // #bdRows, not #bdBody: the pension and absence notes are static siblings in the panel and
        // must survive the rebuild.
        /** @type {HTMLElement} */ (document.getElementById('bdRows')).innerHTML = bd;
        _lastBdBodyHtml = bd;
      }

      // ── THE HEADLINE FIGURE AND WHAT IT IS CALLED ──────────────────────────────
      // paycalc-result-headline.js writes every target on BOTH paths (a confirmed figure or this
      // estimate), or one branch's number sits under the other's label. `actual` is resolved HERE: the
      // gate is about identity, which belongs with the session.
      const _actualKey = formatISO(_curP.payday);
      const _actual    = isActualsDev(getLoggedMember())
        ? readPayslipActuals()[_actualKey] : null;
      renderResultHeadline({
        actual: _actual, net, payday: _curP.payday,
        bpThisPeriod: _bpThisPeriod, hppForPeriod: _hppForPeriod,
        bpIsEstimate: _bpIsEstimate, hppIsEstimate: _hppIsEstimate,
      });

      // The Year to Date line under the £ (owner, 7 Nov 2026): the rule is ytdUpdateFrom, the words renderYtdLine.
      renderYtdLine(_actual ? null : ytdUpdateFrom({ p: _curP, ty: _ty, src: _ytdSrc, inUse: usingCumulative,
        taxCode: taxCodeUsed, recognised: taxCodeKnown, misfit: !!taxYtdMisfit }));

      // The two OPT-IN MONEY BANNERS (paycalc-money-banner.js): one set of three states — included,
      // available but not added, nothing to say — right only while "available" never means "added".
      const _bpAvailableHere = _bpPNum > 0 && _bpPNum === _pNum && _bpAmount > 0;
      paintBanner({
        rootId: 'bpActiveBanner', textId: 'bpBannerText', tickId: 'bpBannerTick', noteId: 'bpBannerNote',
        available: _bpAvailableHere, included: _bpIncluded,
        copy: backPayBannerCopy({
          thisPeriod: _bpThisPeriod, amount: _bpAmount, isEstimate: _bpIsEstimate, fromPayslip: _bpFromPayslip,
          aprilYear: _bpAvailableHere ? _bpAwardTaxYear(_backdatedFromPNum()).label.slice(0, 4) : '',
          inHand: payslipMayBeInHand(_curP),
        }),
      });

      const _hppAvailableHere = !!_hppTy && _hppAmount > 0;
      paintBanner({
        rootId: 'hppActiveBanner', textId: 'hppBannerText', tickId: 'hppBannerTick', noteId: 'hppBannerNote',
        available: _hppAvailableHere, included: _hppIncluded,
        copy: hppBannerCopy({ forPeriod: _hppForPeriod, amount: _hppAmount, isEstimate: _hppIsEstimate }),
        tickYear: _hppTy ? _hppTy.label : undefined,
      });

      renderYearCard({
        ty: _ty, plan, pgLoan, slPaidOffFromP: _slPaidOffFromP,
        // The OPT-IN back-pay lump, so year-so-far agrees with the result card (see the module).
        bpLump: (_bpIncluded && _bpPNum > 0 && _bpAmount > 0) ? { pNum: _bpPNum, amount: _bpAmount } : null,
      });
    }

    function toggleBpBreakdown() {
      // Max-height from the rendered height, past the CSS `.bd-body.open` cap; cleared on close to animate shut.
      toggleDisclosure('bpBreakdownBtn', 'backPayRows', {
        onToggle: (open, body) => { body.style.maxHeight = open ? `${body.scrollHeight}px` : ''; },
      });
    }

    // ── PEER STEPPER ──────────────────────────────────────────────────────────────
    /** @param {number} delta */
    function stepPeer(delta) {
      const el = /** @type {HTMLElement} */ (document.getElementById('peerVal'));
      el.textContent = String(Math.max(0, Math.min(10, +el.textContent + delta)));
      autosave();
    }

    // ── INIT ──────────────────────────────────────────────────────────────────────
    runMigrations({ getPeriods, getLoggedMember, getPensionDefault });

    // A FIRST VISIT (owner) gets the privacy note and "Used the Pay Calculator before?" — Safari and the Home
    // Screen app keep separate copies. First = no settings and no payslip for THIS member, read after
    // runMigrations() selects the namespace; once per load, so nothing moves under a finger.
    // A browser that will not SAVE (`lsAvailable`, ls.js) swaps "Saved automatically" for a warning.
    {
      const pre = pcPrefix(), hasPayData = !!lsGet(SK.setup)
        || lsKeys().some(k => k.startsWith(pre) && classifyPayKey(k.slice(pre.length)).kind === 'payslip');
      document.getElementById('privacyNoteTop')?.classList.toggle('hidden', hasPayData);
      document.getElementById('setupRestore')?.toggleAttribute('hidden', hasPayData);
    }
    document.body.classList.toggle('storage-blocked', !lsAvailable());

    // Clamp the visible periods for a joiner this tax year (not noProRate), BEFORE the tabs and select read it.
    setEarliestVisiblePeriod(getLoggedMember());

    // Tax-year tabs from TAX_YEARS, before buildPeriodSelect() + onPeriodChange() (updateTyTabs finds them by
    // id). A year before a joiner's gets no tab; ids stay `tyTab${i}` at the ORIGINAL index, so they align.
    (function buildTyTabs() {
      const wrap = document.getElementById('tyTabs');
      if (!wrap) return;
      CONFIG.TAX_YEARS.forEach((ty, i) => {
        if (!isTaxYearVisible(ty)) return;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ty-tab';
        b.id = `tyTab${i}`;
        b.textContent = ty.label;
        // Navigation, like the arrows below: one tap with the keypad up (wireIosTap).
        wireIosTap(b, () => jumpToTaxYear(i, onPeriodChange), { releaseFocus: true });
        wrap.appendChild(b);
      });
    })();

    // The student-loan stop's payslips, after "No — still deducted", BEFORE loadSettings so the saved choice
    // restores; headed "Tax year 2026/27" like every payslip list (owner, 8 Nov 2026).
    const _slPaidOffSel = document.getElementById('slPaidOffFrom');
    if (_slPaidOffSel) appendPayslipOptions(_slPaidOffSel, visiblePeriods());

    loadSettings();
    // _defaultPeriodNum BEFORE onPeriodChange(), whose ● button check is `pNum === _defaultPeriodNum`.
    _defaultPeriodNum = buildPeriodSelect();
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
      _setSelectPeriod(document.getElementById('periodSelect'), _defaultPeriodNum);
      onPeriodChange();
    }, { releaseFocus: true });

    /** @type {HTMLElement} */ (document.getElementById('bdBtn')).addEventListener('click', toggleBD);
    /** @type {HTMLElement} */ (document.getElementById('rosterDaysToggle')).addEventListener('click', toggleRosterDays);

    // In-flight-edit tracking: genuine input in the Hours card stops a late override-fetch overwriting
    // it. On 'input', so programmatic .value fills never trip it.
    /** @type {HTMLElement|null} */ (document.getElementById('hoursCard'))?.addEventListener('input', () => { _hoursTouchedSinceFetch = true; });

    // Saturday: warned as typed, capped when either box is left (onHhMm says why).
    /** @type {HTMLElement} */ (document.getElementById('satH')).addEventListener('input', () => { onHhMm('satH','satM','satWarn', { cap: false }); autosave(); });
    /** @type {HTMLElement} */ (document.getElementById('satM')).addEventListener('input', () => { clampMins('satM'); onHhMm('satH','satM','satWarn', { cap: false }); autosave(); });
    for (const id of ['satH', 'satM']) {
      // SAVED ON LEAVING ONLY WHEN THE CAP REWROTE THE BOXES: typing saves as it goes, and a save on every
      // blur also saved the display-only gold figures of a box merely tapped and left (invariant 11).
      /** @type {HTMLElement} */ (document.getElementById(id)).addEventListener('blur', () => { if (onHhMm('satH','satM','satWarn')) autosave(); });
    }

    // Every other hours pair — minutes clamp + autosave; Saturday's, above, carries the cap as well.
    for (const { cat, hId, mId } of HM_PAIRS) {
      if (cat === 'sat') continue;
      /** @type {HTMLElement} */ (document.getElementById(hId)).addEventListener('input', autosave);
      /** @type {HTMLElement} */ (document.getElementById(mId)).addEventListener('input', () => { clampMins(mId); autosave(); });
    }
    // The payslip self-check figures persist with the period; autosave() re-renders the verdict.
    document.getElementById('actualNetInput')?.addEventListener('input', autosave);
    for (const _id of ['actualGrossInput', 'actualPensionInput', 'actualTaxInput', 'actualNiInput'])
      document.getElementById(_id)?.addEventListener('input', autosave);
    // The disclosure for the extra payslip lines — plain aria-expanded/hidden, no state class.
    document.getElementById('actualMoreBtn')?.addEventListener('click', () => {
      const _b = /** @type {HTMLButtonElement} */ (document.getElementById('actualMoreBtn'));
      const _w = document.getElementById('actualMoreWrap');
      const _open = _b.getAttribute('aria-expanded') === 'true';
      _b.setAttribute('aria-expanded', _open ? 'false' : 'true');
      if (_w) _w.hidden = _open;
    });

    // Decimal auto-correction with its live "= 7h 30m" preview (autoDecimalHours).
    HM_PAIRS.forEach(({ hId: h, mId: m }) => {
      /** @type {HTMLElement} */ (document.getElementById(h)).addEventListener('input', () => decPreview(h));
      /** @type {HTMLElement} */ (document.getElementById(h)).addEventListener('blur', () => autoDecimalHours(h, m));
    });

    // Peer training stepper — through wireIosTap, like the period arrows (the field in hand commits first)
    wireIosTap(/** @type {HTMLElement} */ (document.getElementById('peerMinus')), () => stepPeer(-1), { releaseFocus: true });
    wireIosTap(/** @type {HTMLElement} */ (document.getElementById('peerPlus')),  () => stepPeer(1), { releaseFocus: true });

    // Back-pay inputs. New fields recalc; Old fields + "Pay rise %" re-derive New = Old × (1 + %) first.
    ['newRateInput','newLondon'].forEach(/** @param {string} id */ id => {
      /** @type {HTMLElement} */ (document.getElementById(id)).addEventListener('input', runCalcBackPay);
    });
    ['oldRate','oldLondon','bpRisePct'].forEach(/** @param {string} id */ id => {
      /** @type {HTMLElement} */ (document.getElementById(id)).addEventListener('input', applyBpRisePct);
    });
    // Amount-source toggle + manual amount.
    document.getElementsByName('bpMode').forEach(/** @param {any} r */ r =>
      r.addEventListener('change', () => { applyBpMode(); runCalcBackPay(); }));
    document.getElementById('bpManualAmt')?.addEventListener('input', runCalcBackPay);

    // HPP amount-source toggle + manual inputs: persist for the viewed tax year and recompute (calcHPP).
    const _saveHppForViewedYear = () => {
      const _hp = viewedPeriod();
      saveHppState(taxYearForPeriod(_hp));
    };
    document.getElementsByName('hppMode').forEach(/** @param {any} r */ r =>
      r.addEventListener('change', () => { applyHppMode(); _saveHppForViewedYear(); calculate(); }));
    // 'ytd' mode reads the Year to Date card, whose edits already re-run calculate(). Only 'exact' has an input.
    document.getElementById('hppExactAmt')?.addEventListener('input', () => { _saveHppForViewedYear(); calculate(); });

    // Card collapse toggles (overlay.js): the header id as the chevron id drives the arrow's rotation.
    initCardCollapse('settingsToggle',    'settingsBody',    'settingsToggle');
    initCardCollapse('payslipCardToggle', 'payslipCardBody', 'payslipCardToggle');
    initCardCollapse('hppCardToggle',     'hppCardBody',     'hppCardToggle');
    initCardCollapse('payTransferToggle', 'payTransferBody', 'payTransferToggle');
    initCardCollapse('backPayCardToggle', 'backPayBody',     'backPayCardToggle',
      /** @param {any} open */ open => {
        if (!open) return;
        // Prefill the rate boxes for the selected award year, then derive New from any defaulted "Pay rise %".
        refreshBackPayCard();
      });

    // The back-pay breakdown, its paid-in payslip and its opt-in tick; Save settings
    /** @type {HTMLElement} */ (document.getElementById('bpBreakdownBtn')).addEventListener('click', toggleBpBreakdown);
    /** @type {HTMLElement} */ (document.getElementById('backPayPeriod')).addEventListener('change', runCalcBackPay);
    /** @type {HTMLElement} */ (document.getElementById('bpIncludeTick')).addEventListener('change', runCalcBackPay);
    wireIosTap(/** @type {HTMLElement} */ (document.getElementById('saveSettingsBtn')), () => confirmSettings(calculate, { unread: _unread }), { releaseFocus: true });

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

    // An edit makes the whole PAIR the member's (_suggestIfBlank): both lose the highlight in the CAPTURE
    // phase, before calculate() reads the class for the "Hours from calendar" chip.
    document.getElementById('hoursCard')?.addEventListener('input', e => {
      const pair = HM_PAIRS.find(p => p.hId === /** @type {HTMLElement} */ (e.target).id || p.mId === /** @type {HTMLElement} */ (e.target).id);
      if (!pair) return;
      for (const id of [pair.hId, pair.mId]) document.getElementById(id)?.classList.remove('roster-suggested');
      updateRosterHint();
    }, true);

    // Settings. The Grade box and the payslip a chosen grade starts from are ONE setting (paycalc-grade.js).
    const _onGradeChange = () => {
      // Replace the pension only while it holds the pre-change default — read before saveSettings() moves it.
      const _gP = viewedPeriod();

      const _pa = /** @type {HTMLInputElement | null} */ (document.getElementById('pensionAmt'));
      const _oldPenDefault = _gP ? periodDefaultPension(_gP).toFixed(2) : '';
      const penUntouched = !_pa || _pa.value.trim() === '' || _pa.value === _oldPenDefault;

      saveSettings(); // calls invalidateGrade(), so everything below prices with the new setting
      // The hourly rate is fixed by grade and read-only: reload the new grade's rate for this payslip.
      if (_gP) updateRateForPeriod(taxYearForPeriod(_gP), _gP);
      if (_pa && penUntouched) _pa.value = periodDefaultPension(_gP).toFixed(2);
      // Recompute back pay for the NEW grade: its blob holds the old grade's award rates (calcBackPay re-enforces).
      runCalcBackPay();
      calculate();
    };
    /** @type {HTMLElement} */ (document.getElementById('gradeSelect')).addEventListener('change', _onGradeChange);
    document.getElementById('gradeFrom')?.addEventListener('change', _onGradeChange);
    // No #hourlyRate listener — the rate is read-only and grade-derived.
    /** @type {HTMLElement} */ (document.getElementById('taxCode')).addEventListener('input',     () => { saveSettings(); calculate(); });
    document.getElementById('taxCode')?.addEventListener('blur', calculate);   // its warning waits for the box to be left
    /** @type {HTMLElement} */ (document.getElementById('studentLoan')).addEventListener('change', () => {
      // Clear the "not deducted this period" skip only when NO loan is active (plan none AND no PGL).
      const _pg = /** @type {HTMLInputElement} */ (document.getElementById('pgLoanCheck')).checked;
      if (/** @type {HTMLSelectElement} */ (document.getElementById('studentLoan')).value === 'none' && !_pg) {
        /** @type {HTMLInputElement} */ (document.getElementById('slSkipCheck')).checked = false;
      }
      saveSettings();
      persistSetting(['slSkip'])();   // the cleared skip flag, and nothing else
    });
    // The student-loan stop is a SETTING: persist + recompute, so the payslip on screen follows it.
    document.getElementById('slPaidOffFrom')?.addEventListener('change', () => { saveSettings(); calculate(); });
    // Postgraduate Loan flag — a SETTING, repayable ALONGSIDE a plan.
    /** @type {HTMLElement} */ (document.getElementById('pgLoanCheck')).addEventListener('change', () => {
      const _slNone = /** @type {HTMLSelectElement} */ (document.getElementById('studentLoan')).value === 'none';
      if (_slNone && !(/** @type {HTMLInputElement} */ (document.getElementById('pgLoanCheck')).checked)) {
        /** @type {HTMLInputElement} */ (document.getElementById('slSkipCheck')).checked = false;
      }
      saveSettings();
      persistSetting(['slSkip'])();
    });
    // pensionAmt belongs to THIS payslip (one equal to the default stores null, following PENSION_STEPS).
    /** @type {HTMLElement} */ (document.getElementById('pensionAmt')).addEventListener('input',  () => { saveSettings(); autosave(); });
    // The pension card's controls are wired beside its rules (paycalc-settings.js); this supplies persistence.
    wirePensionControls({ autosave: persistSetting(['pension']) });

    // Per-period overrides — and the tick that says a payslip has no special-rate hours at all
    /** @type {HTMLElement} */ (document.getElementById('slSkipCheck')).addEventListener('change', autosave);
    document.getElementById('noSpecialCheck')?.addEventListener('change', autosave);
    /** @type {HTMLElement} */ (document.getElementById('otherAdj')).addEventListener('input', () => {
      // A typed negative sets the sign flag; the field keeps the absolute value (the ± button is authoritative).
      const _adjEl = /** @type {HTMLInputElement} */ (document.getElementById('otherAdj'));
      const raw = _adjEl.value;
      const v   = parseSmartFloat(raw);
      if (v < 0) {
        _adjNegative = true;
        // String, NOT toFixed: '1.00' left the caret after '.00', so typing "-150" built '1.0050'.
        _adjEl.value = String(Math.abs(v));
      }
      // Positive typed value: leave _adjNegative alone — the ± button is authoritative.
      updateAdjSign();
      autosave();
    });
    // The ± sign, through wireIosTap (paycalc-inputs.js): with the field focused, iOS cancels the click.
    wireIosTap(/** @type {HTMLElement} */ (document.getElementById('adjSignBtn')), () => {
      _adjNegative = !_adjNegative;
      const input = /** @type {HTMLInputElement} */ (document.getElementById('otherAdj'));
      const val   = parseSmartFloat(input.value);
      // At zero the button marks intent only, so the next number typed shows as negative.
      if (val !== 0) input.value = Math.abs(val).toFixed(2);
      updateAdjSign();
      autosave();
    });

    // The Year to Date card's figure boxes and its "From which payslip?" select: the source each
    // typing stamps or moves, and the pick that keeps or un-anchors it (paycalc-ytd-card.js).
    wireYtdCard({ saveSettings, calculate, locked: () => !!_unread });

    // The prior year's confirmed premium commits on `change` (leaving the field), NEVER on `input`:
    // commitPriorHppActual (paycalc-hpp.js) says what per-keystroke commits did to a confirmed figure.
    /** @type {HTMLElement} */ (document.getElementById('priorHppActualInput')).addEventListener('change', () => {
      if (_unread) { calculate(); return; }   // its box may be blank because its own read failed (paycalc-unread.js rule 4)
      const curP = viewedPeriod();
      commitPriorHppActual(taxYearForPeriod(curP), /** @type {HTMLInputElement} */ (document.getElementById('priorHppActualInput')).value);
      calculate();   // the January take-home, banner, chips and year block read the stored figure
    });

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
      if (name) _paycalcAuthSettled = ensureNamedSession(name)
          .then(() => { if (requirePage(getAuthSnapshot(), 'paycalc').decision === 'soft-allow') console.warn('[Auth] paycalc running without a named session — error reporting may not record.'); })
          .catch(() => {/* reporter still starts below */})
          .finally(afterAuth);
      else afterAuth();
    }());

    // ── THE PICKER SHEETS, THE BACKUP CARD AND THE LATE WIRING ─────────────────────
    // Every dropdown opens the app's own sheet. A title is the control's accessible name, so it carries its
    // field's visible label word for word (paycalc-copy-parity.test.mjs); the loan stop never says "paid off".
    /** @type {Record<string, () => void>} */
    const _sheets = initSelectSheets([
        { id: 'periodSelect',      title: 'Which pay period?', searchLabel: 'Search pay periods' },
        { id: 'gradeSelect',       title: 'Your grade' },
        { id: 'gradeFrom',         title: 'Use this grade from which payslip?', searchLabel: 'Search pay periods' },
        { id: 'studentLoan',       title: 'Student loan plan' },
        { id: 'pensionOptOutFrom', title: 'Not in the scheme from which payslip?', searchLabel: 'Search pay periods' },
        { id: 'slPaidOffFrom',     title: 'Student loan stopped being deducted?', searchLabel: 'Search pay periods' },
        { id: 'ytdSrcSelect',      title: 'From which payslip?' },
        { id: 'backPayPeriod',     title: 'Which payslip carries this lump sum?', searchLabel: 'Search pay periods' },
    ], { createLightbox });

    initTransferCard();   // late: the backup card reads the per-member namespace runMigrations() chose
    // A link to #payslipCard (the premium notice's, from another page) opens that card, held in view.
    openCardNamedByHash('payslipCard', 'payslipCardBody', 'payslipCardToggle');
    wireYtdLine();   // the take-home's Year to Date line opens the same card (paycalc-result-headline.js)
    wireSettingsCard({ openCardNamedByHash });   // its desktop place in the Tab order, and the banner's link to it
    // Pay data is localStorage-only and evictable until asked otherwise — see ls.js.
    requestPersistentStorage(pcPrefix());
    // The year card's fill: reload the visible form ONLY if the fill wrote it, then recalculate.
    initYearCard({
      afterFill: (r) => {
        if ([...r.filled, ...r.checked].some((/** @type {any} */ p) => p.num === currentPeriodNum())) loadPeriodData(currentPeriodNum());
        runCalcBackPay();   // filled hours inside the award window move the lump (paycalc-2-2)
        calculate();
      },
    });

    // ── PRINT HEADER STAMP ────────────────────────────────────────────────────────
    // iOS fires no beforeprint for AirPrint, so the stamp is also written on load and by every onPeriodChange().
    function stampPaycalcPrintLine() {
      const hdr = document.querySelector('.app-header');
      if (!hdr) return;
      const periodSel = /** @type {HTMLSelectElement | null} */ (document.getElementById('periodSelect'));
      const p = periodSel ? periodByNum(+periodSel.value) : null;
      // With a time, and the date in the app's own words — roster-data.js → "the provenance line
      // every printable surface closes on".
      const printedNow = new Date();
      const now = printedStamp(printedNow, formatClock(printedNow));
      // "Pay Calculator", never the old MYB name. The payday with its whole year, as the result card
      // and the picker say it ("Paid 20 Nov 2026").
      const label = p ? `Paid ${fdLong(p.payday)} (P${payslipPeriodNum(p)}) · ${now}` : `Pay Calculator · ${now}`;
      hdr.setAttribute('data-print-line', label);
    }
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
