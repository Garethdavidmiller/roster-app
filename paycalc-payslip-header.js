// @ts-check
/**
 * paycalc-payslip-header.js — how the page names the payslip on screen, and the controls that move
 *   between payslips.
 *
 * Owns: everything that names the payslip on screen (`paintPayslipHeader`), the tax-year tabs (`buildTyTabs`), the
 *   print header's line (`stampPaycalcPrintLine`), and the period picker's face and its ● (`periodFace`, `drawNowDot`).
 * Does NOT own: WHICH payslip is on screen, or moving to another (paycalc-periods.js), or anything a payslip is
 *   priced on. Every write here is a label, a disabled state or a visibility toggle; none touches storage.
 */

import { printedStamp, formatClock } from './date-format.js';
import { CONFIG, periodByNum, todaysPeriodNum, payslipPeriodNum, hasBoxingDay, jumpToTaxYear, isTaxYearVisible, visiblePeriods } from './paycalc-periods.js';
import { wireIosTap } from './paycalc-inputs.js';
import { fdShort, fdLong, fdRange } from './paycalc-format.js';
/** @typedef {import('./paycalc-periods.js').Period} Period */

/**
 * Paint the header for payslip `p` (number `pNum`, tax year `ty`), before anything reads or prices it.
 * @param {{ p: any, pNum: number, ty: any, defaultPeriodNum: number|null }} a  `defaultPeriodNum` — today's
 *   payslip (`todaysVisiblePeriodNum`, read live), which the ● button returns to
 */
export function paintPayslipHeader({ p, pNum, ty, defaultPeriodNum: _defaultPeriodNum }) {
  // Over the VISIBLE periods (a new starter is clamped to their join year), to match prevPeriod/nextPeriod.
  const _navPeriods = visiblePeriods();
  const idx = _navPeriods.findIndex(/** @param {Period} x */ x => x.num === pNum);
  const prevBtn = /** @type {HTMLButtonElement} */ (document.getElementById('prevBtn'));
  const nextBtn = /** @type {HTMLButtonElement} */ (document.getElementById('nextBtn'));
  prevBtn.disabled = (idx <= 0);
  nextBtn.disabled = (idx >= _navPeriods.length - 1);
  prevBtn.setAttribute('aria-label', idx <= 0
    ? 'No earlier payslip available — this is the first one'
    : 'View earlier payslip');
  nextBtn.setAttribute('aria-label', idx >= _navPeriods.length - 1
    ? 'No later payslip available — this is the last one'
    : 'View later payslip');

  const todayPeriodBtn = document.getElementById('todayPeriodBtn');
  if (todayPeriodBtn) {
    todayPeriodBtn.classList.toggle('hidden', pNum === _defaultPeriodNum);
  }

  // The payday is NOT repeated here: the picker already reads it. Months short, or "2026" wraps on to a line alone.
  /** @type {HTMLElement} */ (document.getElementById('pmRange')).textContent   = shortMonths(`Hours worked ${fdRange(p.start, p.cutoff)}`).replace(/(\d) (?=[A-Z])|([a-z]) (?=\d{4})/g, '$1$2\u00a0');
  /** @type {HTMLElement} */ (document.getElementById('pmSub')).textContent     = `Tax year ${ty.label}`;
  /** @type {HTMLElement} */ (document.getElementById('periodBadge')).textContent = `P${payslipPeriodNum(p)}`;
  // fdLong: the result must spell the payday as the picker above it does. SPOKEN when it changes, with the figure under it,
  // so Earlier and Later say which payslip they reached; written only then, or it is spoken again.
  const _paid = `Paid ${fdLong(p.payday)}`, _netPeriod = /** @type {HTMLElement} */ (document.getElementById('netPeriod'));
  if (_netPeriod.textContent !== _paid) _netPeriod.textContent = _paid;

  const boxing = hasBoxingDay(p);
  /** @type {HTMLElement} */ (document.getElementById('boxingBanner')).classList.toggle('visible', boxing);
  /** @type {HTMLElement} */ (document.getElementById('boxingRow')).classList.toggle('hidden', !boxing);
  // The hidden Boxing Day boxes are not blanked: loadPeriodData writes every box from the payslip's saved
  // entries, and calculate() reads Boxing Day hours only where the payslip has one.

  // Which year the back-pay and Year to Date cards are editing, even shut. COMPACT ("26/27"): the full form wraps the
  // longest title on a phone. The premium card's chip names the year it LEADS with (renderHppLead).
  const _chipYear = /^\d{4}\/\d{2}$/.test(ty.label) ? ty.label.slice(2) : ty.label;   // drop the century
  for (const _cid of ['bpYearChip', 'ytdYearChip']) {
    const _chip = document.getElementById(_cid);
    if (_chip) _chip.textContent = _chipYear;
  }
  // Named by its payday: the rate and pension are per payslip, and staff remember paydates, not P-numbers.
  const _spc = document.getElementById('settingsPeriodChip');
  if (_spc) _spc.textContent = fdShort(p.payday);

  const pensionPeriodLbl = document.getElementById('pensionPeriodLabel');
  if (pensionPeriodLbl) pensionPeriodLbl.textContent = `for the ${fdShort(p.payday)} payslip`;

  // The rate-unconfirmed notices show ONLY on TODAY'S payslip (owner). todaysPeriodNum(), NOT currentPeriodNum():
  // that is the SELECTED period, so comparing it with p.num is always true.
  const _rateUnconfirmed = !!ty.rateUnconfirmed && p.num === todaysPeriodNum();
  const _rateNoticeEl = document.getElementById('rateUnconfirmedNotice');
  if (_rateNoticeEl) _rateNoticeEl.classList.toggle('hidden', !_rateUnconfirmed);
  const _resultRateNotice = document.getElementById('resultRateNotice');
  if (_resultRateNotice) _resultRateNotice.classList.toggle('hidden', !_rateUnconfirmed);
}

/**
 * The tax-year tabs. Must run before onPeriodChange() (updateTyTabs finds them by id). A year before a joiner's gets
 * no tab; ids keep the ORIGINAL index, so they align with TAX_YEARS.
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
  // With a time, in the app's own words (`printedStamp`, date-format.js).
  const printedNow = new Date();
  const now = printedStamp(printedNow, formatClock(printedNow));
  // The payday with its whole year, as the result card says it.
  const label = p ? `Paid ${fdLong(p.payday)} (P${payslipPeriodNum(p)}) · ${now}` : `Pay Calculator · ${now}`;
  hdr.setAttribute('data-print-line', label);
}

const MONTH_SHORT = /\b(January|February|March|April|June|July|August|September|October|November|December)\b/g;
/** Every full month name in three letters, as every Satin heading between arrows has it. @param {string} s */
const shortMonths = s => s.replace(MONTH_SHORT, m => m.slice(0, 3));

/**
 * THE PAYSLIP'S TITLE between the arrows (the period picker's face; select-sheet.js → `face`): "● Paid 20 November 2026
 * · P36" shows "Paid 20 Nov 2026". In full it takes two lines on a 352px phone; the chip under it says "P36" and
 * "● This pay period" (owner decision). Only the face: the list and the search keep the option's whole words.
 * ITS SPOKEN NAME STARTS WITH ITS FACE (WCAG 2.5.3), so a voice-control user can say what they see; then the P-number.
 * @param {string} label the chosen option's whole words
 * @returns {{ shown: string, spoken: string }}
 */
export function periodFace(label) {
  let shown = label.replace(/ · P\d+$/, '');
  if (shown.startsWith('● ')) shown = shown.slice(2);
  shown = shortMonths(shown);
  const num = label.match(/· (P\d+)$/)?.[1];
  return { shown, spoken: `${shown}${num ? `, ${num}` : ''}` };
}

/**
 * The gold ● on the payslip being paid now, in the picker's list: a span of its own (select-sheet.js → `drawName`),
 * never `::first-letter`, which would colour the P of "Paid" on every other payslip. The words still read "● Paid …"
 * to the search; the dot is hidden from a screen reader.
 * @param {HTMLElement} name a row's name, its text the option's whole words
 */
export function drawNowDot(name) {
  const first = name.firstChild;
  if (!first || first.nodeType !== 3 || !(first.textContent ?? '').startsWith('● ')) return;
  first.textContent = (first.textContent ?? '').slice(1);   // keeps the space
  const dot = document.createElement('span');
  dot.className = 'sp-now-dot';
  dot.setAttribute('aria-hidden', 'true');
  dot.textContent = '●';
  name.prepend(dot);
}
