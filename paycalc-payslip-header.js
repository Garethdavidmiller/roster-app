// @ts-check
/**
 * paycalc-payslip-header.js — how the page names the payslip on screen, and the controls that move
 *   between payslips.
 *
 * Owns: the header for the payslip on screen (`paintPayslipHeader` — Prev / Next and their names, the
 *   ● today button, the "Hours worked" meta row, the P-badge, the payday under the take-home, the Boxing
 *   Day banner and row, the cards' tax-year chips, the Settings chip, the pension box's "for the …
 *   payslip" label and the rate-unconfirmed notices), the tax-year tabs (`buildTyTabs`) and the print
 *   header's line (`stampPaycalcPrintLine`).
 * Does NOT own: WHICH payslip is on screen, or moving to another (paycalc-periods.js → currentPeriodNum,
 *   prevPeriod, nextPeriod, jumpToTaxYear, updateTyTabs), or anything a payslip is priced on. Every write
 *   here is a label, a disabled state or a visibility toggle, and none touches storage.
 *
 * Moved verbatim from paycalc-app.js's onPeriodChange() and init (Nov 2026), when the coordinator stood
 * at 1,227 of its 1,250 cap: none of it closed over the coordinator's state, so it could leave whole.
 */

import { printedStamp, formatClock } from './date-format.js';
import { CONFIG, periodByNum, todaysPeriodNum, payslipPeriodNum, hasBoxingDay, jumpToTaxYear, isTaxYearVisible, visiblePeriods } from './paycalc-periods.js';
import { wireIosTap } from './paycalc-inputs.js';
import { fdShort, fdLong } from './paycalc-format.js';

/**
 * Paint the header for payslip `p` (number `pNum`, tax year `ty`). onPeriodChange() calls it on every
 * change of payslip, before anything reads or prices that payslip.
 * @param {{ p: any, pNum: number, ty: any, defaultPeriodNum: number|null }} a  `defaultPeriodNum` — the
 *   payslip the page opened on, which the ● button returns to
 */
export function paintPayslipHeader({ p, pNum, ty, defaultPeriodNum: _defaultPeriodNum }) {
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

  // The pension field's "for the … payslip" label.
  const pensionPeriodLbl = document.getElementById('pensionPeriodLabel');
  if (pensionPeriodLbl) pensionPeriodLbl.textContent = `for the ${fdShort(p.payday)} payslip`;

  // The rate-unconfirmed notices show ONLY on TODAY'S payslip (owner): warning on all 13 buried it.
  // todaysPeriodNum(), NOT currentPeriodNum() — which is the SELECTED period, so comparing it with
  // p.num is always true. Shown in Settings and on the result card, so it is seen with Settings shut.
  const _rateUnconfirmed = !!ty.rateUnconfirmed && p.num === todaysPeriodNum();
  const _rateNoticeEl = document.getElementById('rateUnconfirmedNotice');
  if (_rateNoticeEl) _rateNoticeEl.classList.toggle('hidden', !_rateUnconfirmed);
  const _resultRateNotice = document.getElementById('resultRateNotice');
  if (_resultRateNotice) _resultRateNotice.classList.toggle('hidden', !_rateUnconfirmed);
}

/**
 * The tax-year tabs from TAX_YEARS, before buildPeriodSelect() + onPeriodChange() (updateTyTabs finds them by
 * id). A year before a joiner's gets no tab; ids stay `tyTab${i}` at the ORIGINAL index, so they align.
 * @param {() => void} onPeriodChange  the coordinator's, run once a tab has moved the payslip
 */
export function buildTyTabs(onPeriodChange) {
  const wrap = document.getElementById('tyTabs');
  if (!wrap) return;
  CONFIG.TAX_YEARS.forEach((ty, i) => {
    if (!isTaxYearVisible(ty)) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ty-tab';
    b.id = `tyTab${i}`;
    b.textContent = ty.label;
    // Navigation, like the Prev / Next arrows: one tap with the keypad up (wireIosTap).
    wireIosTap(b, () => jumpToTaxYear(i, onPeriodChange), { releaseFocus: true });
    wrap.appendChild(b);
  });
}

// iOS fires no beforeprint for AirPrint, so the stamp is also written on load and by every onPeriodChange().
/** The print header's line: the payslip on screen by its payday, and when it was printed. */
export function stampPaycalcPrintLine() {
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
