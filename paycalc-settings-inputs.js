// @ts-check
/**
 * paycalc-settings-inputs.js — what changing one of the Settings card's boxes re-runs.
 *
 * Owns: the listeners on the grade and the payslip it starts from (ONE setting, paycalc-grade.js), the tax code,
 *   the student-loan plan, its stop and the Postgraduate Loan, and this payslip's pension box.
 * Does NOT own: what a setting IS or how it is stored (paycalc-settings.js: `saveSettings`, the pension card's own
 *   controls), the write gate (paycalc-store.js), or the page's pass and saves (handed in by paycalc-app.js).
 */

import { taxYearForPeriod } from './paycalc-calc.js';
import { viewedPeriod } from './paycalc-periods.js';
import {
  applyPensionOptOutUI, wirePensionControls, periodDefaultPension,
  updateRateForPeriod, paintSettingsHint, saveSettings,
} from './paycalc-settings.js';
import { runCalcBackPay } from './paycalc-backpay.js';

/**
 * @param {{ calculate: () => void, autosave: () => void, persistSetting: (fields: string[]) => () => void,
 *   becomeUnread: (part: import('./paycalc-unread.js').UnreadPart) => void }} deps the page's pass, its payslip save,
 *   its one-field save, and how it says a read was refused
 */
export function wireSettingsInputs({ calculate, autosave, persistSetting, becomeUnread }) {
    const _onGradeChange = () => {
      // Replace the pension only while it holds the pre-change default — read before saveSettings() moves it.
      const _gP = viewedPeriod();

      const _pa = /** @type {HTMLInputElement | null} */ (document.getElementById('pensionAmt'));
      const _oldPenDefault = _gP ? periodDefaultPension(_gP).toFixed(2) : '';
      const penUntouched = !_pa || _pa.value.trim() === '' || _pa.value === _oldPenDefault;

      saveSettings(); // calls invalidateGrade(), so everything below prices with the new setting
      // The rate is fixed by grade: reload the new grade's for this payslip.
      if (_gP) updateRateForPeriod(taxYearForPeriod(_gP), _gP);
      if (_pa && penUntouched) _pa.value = periodDefaultPension(_gP).toFixed(2);
      // What else follows the grade without a Save: the Settings header's £/hr, and the note that a CES payslip pays
      // the CEA pension figure.
      if (_gP) { paintSettingsHint(taxYearForPeriod(_gP), _gP); applyPensionOptOutUI(_gP); }
      // Back pay's blob holds the old grade's award rates.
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
    // The stop is a SETTING, so the payslip on screen follows it.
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
    /** @type {HTMLElement} */ (document.getElementById('pensionAmt')).addEventListener('input',  autosave);
    // The pension card's controls are wired beside its rules; this supplies persistence.
    wirePensionControls({ autosave: persistSetting(['pension']), unread: () => becomeUnread('entries') });
}
