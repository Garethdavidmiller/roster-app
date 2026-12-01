// @ts-check
/**
 * paycalc-hpp-prior.js — the Holiday Pay Premium card's "Last year" block: last tax year's premium (its
 *   estimate, or the confirmed figure off the January payslip) and the box that takes that figure.
 *
 * Owns: updatePriorHpp (the block, and last year's stored estimate while that year's source is its
 *   hours), commitPriorHppActual (the confirmed figure, committed on `change`), and the block's words for
 *   a year's amount source (_priorSourcePhrase, _priorSourcePrompt).
 * Does NOT own: this year's estimate (paycalc-hpp.js → calcHPP, which ends by calling updatePriorHpp with
 *   its own `hold`), the arithmetic and the reads (paycalc-hpp-reads.js), or which payslip carries a
 *   year's premium (paycalc-hpp-schedule.js, invariant 4).
 *
 * THE HOLD (paycalc-unread.js rule 4). While anything on screen is unread nothing here is stored or
 * deleted — every write goes through the write gate, which refuses then (paycalc-store.js), so
 * commitPriorHppActual needs no guard of its own — and `hold` disables the confirm box: its read may be
 * the failed one.
 *
 * Moved verbatim from paycalc-hpp.js (Nov 2026), when that file stood at the coordinator ratchet's 900.
 */

import { HPP_FRACTION } from './paycalc-calc.js';
import { CONFIG, getPeriods, currentPeriodNum, periodByNum, isTaxYearVisible, payslipMayBeInHand } from './paycalc-periods.js';
import { getLoggedMember, settledRateFor, isPeriodPriced } from './paycalc-settings.js';
import { lsGet } from './ls.js';
import { paySet, payDel } from './paycalc-store.js';
import { readSavedPeriod, hppEstKey, hppActualKey, readPayslipActuals, isActualsDev } from './paycalc-migrations.js';
import { formatISO } from './roster-data.js';
import { fmt, fdLong, isDataEmpty } from './paycalc-format.js';
import { skippedAdvice } from './paycalc-unread.js';
import { hppPayslipForTaxYear, periodsInTaxYear } from './paycalc-hpp-schedule.js';
import { resolveHppForPeriod, readHppState, _varPayForPeriod, _hoursEstimate, priorHppToStore, _typedByMember, _sourceOf } from './paycalc-hpp-reads.js';

// ── PRIOR YEAR HPP SECTION ───────────────────────────────────────────────────
// Shows the previous tax year's HPP estimate (or confirmed actual) in the HPP card.
// Called at the end of calcHPP() so it refreshes whenever the main calculation runs.

/**
 * Commit the prior-year premium typed on the card of payslip year `ty` into THAT year's prior year,
 * and repaint the section. The caller commits on `change` (leaving the field), never per keystroke,
 * which flashed "✓ Confirmed £8.00" on the way to 843 and let a stray key delete a confirmed figure.
 * The first tax year on record has no prior year to commit to.
 * @param {any} ty - the viewed payslip's tax year @param {string} raw - the field's text
 */
export function commitPriorHppActual(ty, raw) {
  const idx = CONFIG.TAX_YEARS.findIndex(t => t.label === ty.label);
  if (idx <= 0) return;
  const key = hppActualKey(CONFIG.TAX_YEARS[idx - 1]);
  const v = priorHppToStore(raw);
  if (v != null) paySet(key, v); else payDel(key);   // the write gate refuses while anything is unread (paycalc-store.js)
  updatePriorHpp(ty);
}

/**
 * Last year's premium in the words its own card uses for it — never "Estimated from your periods"
 * over one payslip of thirteen, or over a figure the member typed themselves. The count is a fact
 * about what is saved, so it is stated as one ("N of M … entered").
 * @param {any} priorTy @param {'hours'|'ytd'|'exact'|'unknown'} source @returns {string}
 */
function _priorSourcePhrase(priorTy, source) {
  if (source === 'exact') return 'Entered by you';
  if (source === 'ytd')   return `Rough estimate from your ${priorTy.label} Year to Date pay`;
  if (source === 'hours') {
    const h = _hoursEstimate(priorTy, getPeriods());
    if (h.pCount > 0) return `${h.pCount} of ${h.total} ${priorTy.label} payslip${h.total !== 1 ? 's' : ''} entered`;
  }
  return `Estimated from your ${priorTy.label} payslips`;
}

/**
 * What last year's block asks for when that year's chosen source has no figure in it yet — said where
 * the member is, and pointing to where the figure is made: that year's own Holiday Pay Premium card.
 * The Year to Date route names the year's LAST payslip, whose Year to Date box holds the whole year
 * (the January notice's route).
 * @param {any} priorTy @param {'ytd'|'exact'|'unknown'} source @returns {string}
 */
function _priorSourcePrompt(priorTy, source) {
  const year = priorTy.label;
  if (source === 'exact') return `No figure yet — you chose to enter the ${year} figure yourself. Open any ${year} payslip and type it into this card.`;
  if (source === 'ytd') {
    const last = /** @type {any} */ (periodsInTaxYear(priorTy, getPeriods()).pop());
    const where = last ? `your ${fdLong(last.payday)} payslip` : `your last ${year} payslip`;
    return `No figure yet — you chose a rough estimate from your ${year} Year to Date pay. Open ${where} and copy its Year to Date Taxable Pay into Year to Date Figures.`;
  }
  return `Your saved choice of where the ${year} figure comes from couldn't be read — open any ${year} payslip and choose an option in this card.`;
}

/**
 * Update the prior-year HPP section of the HPP card.
 * @param {any} ty - Current tax year object from CONFIG.TAX_YEARS.
 * Stores and deletes only through the write gate, which refuses while anything is unread (paycalc-store.js).
 * @param {{ hold?: boolean }} [o]  calcHPP's: something is unread, so the confirm box is locked — its read may be the failed one
 */
export function updatePriorHpp(ty, { hold = false } = {}) {
  const section = document.getElementById('priorHppSection');
  if (!section) return;

  const tyIdx = CONFIG.TAX_YEARS.findIndex(t => t.label === ty.label);
  if (tyIdx <= 0) {
    section.classList.add('hidden');
    return;
  }

  const priorTy   = /** @type {any} */ (CONFIG.TAX_YEARS[tyIdx - 1]);
  // New-starter visibility clamp: a member who only joined THIS tax year earns no prior-year HPP —
  // hide the section entirely, the clamp the period select / tax-year tabs / prev-next honour.
  if (!isTaxYearVisible(priorTy)) { section.classList.add('hidden'); return; }
  const estRaw    = lsGet(hppEstKey(priorTy));
  const actualRaw = lsGet(hppActualKey(priorTy));
  // Read as the take-home reads it: text that is not a figure is 0, so the hours are priced below.
  let   est       = resolveHppForPeriod(null, estRaw).amount;
  let _priorSkipped = 0;   // corrupt prior-year periods — surfaced on the card, never console-only (v16.70)
  let _priorUnread = 0;    // of those, the reads storage refused (skippedAdvice)
  // A confirmed actual is any stored FIGURE, not `> 0` (a genuine £0 is confirmed). One rule with the
  // take-home's, so the card and the January payslip can never disagree about what is confirmed.
  const { hasActual, amount: actual } = resolveHppForPeriod(actualRaw, null);
  const _anyStored = actualRaw != null && actualRaw.trim() !== '';   // even text that is not a figure
  // A STORED figure is whatever that year's own amount source last wrote; one computed below is from
  // the saved hours, which only happens while that source IS the hours. The block says which — see
  // _priorSourcePhrase.
  // ONE read of the saved choice, for the source and for what was typed: a second read that failed took
  // a typed figure for none and deleted the premium it had stored (paycalc-unread.js).
  const _priorState = readHppState(priorTy);
  const source = _sourceOf(_priorState);
  // "Enter the figure yourself" with nothing in its box has no figure of the member's. A stored one
  // beside it was worked out from hours by this function before 17 Nov 2026 and only labelled as
  // theirs — so it goes, as calcHPP deletes it on that year's own payslip.
  if (source === 'exact' && est > 0 && !hasActual && !_typedByMember(_priorState)) {
    payDel(hppEstKey(priorTy));
    est = 0;
  }

  // If no stored estimate yet, compute on the fly so the prior-year HPP section
  // is populated on first login even before the user has visited a prior-year period.
  // ONLY WHILE THAT YEAR'S SOURCE IS ITS HOURS (17 Nov 2026). A year whose member chose to type the
  // figure, or to work it from Year to Date pay, has nothing from them yet: an hours figure stored here
  // was then read back under THEIR choice's name ("Your figure — Entered by you", or "Rough estimate
  // from your Year to Date pay"), counted as done, and taken to the January payslip — a figure not on
  // record, dressed as one (paycalc.md invariant 1). Nothing is computed; the block asks for theirs.
  if (est === 0 && !hasActual && source === 'hours') {
    const _priorPeriods = periodsInTaxYear(priorTy, getPeriods());

    if (isActualsDev(getLoggedMember())) {
      const _act = readPayslipActuals();
      const _priorVar = _priorPeriods.reduce((/** @type {number} */ sum, /** @type {any} */ p) => {
        const a = _act[formatISO(p.payday)];
        return a?.varPay != null ? sum + a.varPay : sum;
      }, 0);
      if (_priorVar > 0) est = _priorVar * HPP_FRACTION;
    } else {
      // The PRIOR year's settled rate — derived from AWARD_RATES per tax year, so last
      // year prices at last year's rate, never the current one — and per payslip, by the grades its
      // days were worked under (settledRateFor).
      let _priorVar = 0;
      _priorPeriods.forEach(/** @param {any} p */ p => {
        try {
          const parsed = readSavedPeriod(p.num);
          if (parsed.error) { _priorSkipped++; if (parsed.unread) _priorUnread++; console.warn('[PayCalc] HPP prior-year unreadable period', p.num); return; }
          if (!parsed.data) return;
          const d = parsed.data;
          if (isDataEmpty(d) || !isPeriodPriced(p)) return;   // never priced as CEA's (pay-audience.js)
          _priorVar += _varPayForPeriod(p, d, /** @type {number} */ (settledRateFor(p, priorTy)));
        } catch (e) {
          _priorSkipped++;
          console.warn('[PayCalc] HPP prior-year skipped period', p.num, e);
        }
      });
      if (_priorVar > 0) est = _priorVar * HPP_FRACTION;
    }

    // Persist only a CLEAN prior-year estimate — a partial (skipped-period) figure is understated
    // and must not overwrite a good stored value or the January take-home add (mirrors calcHPP).
    if (est > 0 && _priorSkipped === 0) paySet(hppEstKey(priorTy), est.toFixed(2));
  }

  const pNum = currentPeriodNum();
  const curP = periodByNum(pNum);
  // Is the payslip on screen the one that carries LAST year's premium? Asked of the shared
  // schedule (paycalc-hpp-schedule.js) rather than re-derived here (invariant 4).
  const _carrier = hppPayslipForTaxYear(priorTy, getPeriods());
  const isJanPayday = !!(curP && _carrier && _carrier.num === curP.num);

  const priorHppTitleEl    = document.getElementById('priorHppTitle');
  const currentHppTitleEl  = document.getElementById('currentHppTitle');
  if (priorHppTitleEl)   priorHppTitleEl.textContent   = `Last year (${priorTy.label})`;
  if (currentHppTitleEl) currentHppTitleEl.textContent = `This year (${ty.label})`;

  const dueBadge = document.getElementById('priorHppDueBadge');
  if (dueBadge) dueBadge.classList.toggle('hidden', !isJanPayday || hasActual);

  // The confirm box opens once the January payslip carrying the premium can be IN THE MEMBER'S HAND —
  // from its cut-off, not its payday (`payslipMayBeInHand`, the app's one rule for that). A stored
  // actual keeps it open whatever the date: a wrong figure must never be locked in.
  const inHand = !!(_carrier && payslipMayBeInHand(/** @type {any} */ (_carrier)));   // a full grid period

  const amtLabel = document.getElementById('priorHppAmtLabel');
  const amtEl    = document.getElementById('priorHppAmt');
  const basisEl  = document.getElementById('priorHppBasis');

  if (hasActual) {
    if (amtLabel) amtLabel.innerHTML  = `<span class="actual-badge"><span aria-hidden="true">✓</span> Confirmed</span>`;
    if (amtEl)    amtEl.textContent   = fmt(actual);
    if (basisEl)  basisEl.textContent = `Confirmed from your January ${priorTy.hppPaidJan} payslip`;
  } else if (est > 0) {
    const basis  = _priorSourcePhrase(priorTy, source);
    if (amtLabel) amtLabel.textContent = isJanPayday ? 'Expected on this payslip' : source === 'exact' ? 'Your figure' : 'Estimated';
    if (amtEl)    amtEl.textContent    = fmt(est);
    // Never "enter the confirmed amount below" over a box that is still locked.
    if (basisEl)  basisEl.textContent  = !isJanPayday ? `${basis} · due January ${priorTy.hppPaidJan}`
      : inHand ? `${basis} — check your January ${priorTy.hppPaidJan} payslip and enter the confirmed amount below`
      : `${basis} — enter the confirmed amount below once your January ${priorTy.hppPaidJan} payslip arrives`;
  } else {
    if (amtLabel) amtLabel.textContent = source === 'exact' ? 'Your figure' : 'Estimated';
    if (amtEl)    amtEl.textContent    = '£–';
    // "No variable pay recorded" would be a LIE when the truth is unreadable saved data — or when the
    // member chose a source that has nothing in it yet, which is what that source's own card asks for.
    if (basisEl)  basisEl.textContent  = source !== 'hours'
      ? _priorSourcePrompt(priorTy, source)
      : _priorSkipped > 0
        ? `Couldn't read ${_priorSkipped} saved ${priorTy.label} payslip${_priorSkipped > 1 ? 's' : ''} — ${skippedAdvice({ unread: _priorUnread, damaged: _priorSkipped - _priorUnread }, { where: '' })}, then check your January ${priorTy.hppPaidJan} payslip`
        : `No overtime, Rest Day Working or other extra pay entered for ${priorTy.label} — check your January ${priorTy.hppPaidJan} payslip`;
  }
  // Corrupt periods behind a PARTIAL estimate: the figure shown may be too low — say so.
  if (_priorSkipped > 0 && !hasActual && est > 0 && basisEl) {
    basisEl.innerHTML += ` <span class="pay-skip-warn"><span aria-hidden="true">⚠️</span> Couldn't read ${_priorSkipped} saved payslip${_priorSkipped > 1 ? 's' : ''}, so this may be too low.</span>`;
  }

  const input = document.getElementById('priorHppActualInput');
  // DISABLED until that payslip can be in hand (`inHand`, above): there is no printed figure to copy
  // before then. Anything stored keeps it enabled — a figure that needs correcting, or text that
  // needs clearing, must never be locked in.
  if (input) {
    const stored = actualRaw || '';
    if (document.activeElement !== input) /** @type {HTMLInputElement} */ (input).value = stored;
    /** @type {HTMLInputElement} */ (input).disabled = hold || (!inHand && !_anyStored);
  }
  // The entry apparatus must not go stale once a figure is confirmed: the "enter when the
  // payslip arrives" note only shows while EMPTY, and the hint flips to how to undo.
  const actNote = document.getElementById('priorHppActualNote');
  if (actNote) actNote.classList.toggle('hidden', hasActual);
  const actHint = document.getElementById('priorHppActualHint');
  // The premium joins a take-home only through the opt-in tick in that payslip's green note, so the
  // hint says where that is rather than promising the take-home changes on its own.
  if (actHint) actHint.innerHTML = hasActual
    ? 'Entered from your January payslip — clear the box to go back to the estimate.'
    : inHand
      ? `Find the <strong>Holiday Pay Premium</strong> line on your January ${priorTy.hppPaidJan} payslip and enter it here — it replaces the estimate above. To count it in that payslip's take-home, tick the box in its green note.`
      : `Unlocks when your January ${priorTy.hppPaidJan} payslip arrives — the confirmed <strong>Holiday Pay Premium</strong> figure on it replaces the estimate above.`;

  section.classList.remove('hidden');
}
