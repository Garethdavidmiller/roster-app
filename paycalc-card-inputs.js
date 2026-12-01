// @ts-check
/**
 * paycalc-card-inputs.js — what each control on the Pay Calculator's two occasional money cards re-runs: back pay,
 * and the Holiday Pay Premium (out of paycalc-app.js on 1 Dec 2026), as `wireYtdCard` and `wireBannerTicks` wire
 * theirs beside their own cards.
 *
 * Owns: the listeners. A back-pay rate, amount source, manual amount, paid-in payslip or tick re-prices the lump
 *   (`runCalcBackPay`); an old rate or "Pay rise %" re-derives the new rate first (`applyBpRisePct`). An HPP amount
 *   source or exact amount is stored for the VIEWED payslip's tax year, then re-priced; last year's confirmed
 *   premium commits on `change` (leaving the field), NEVER on `input`.
 * Does NOT own: what any of them does — the back-pay card's state and pricing (paycalc-backpay.js), the premium's
 *   modes and storage (paycalc-hpp.js, paycalc-hpp-prior.js) — nor the cards' collapse, the page's pass
 *   (`calculate`, handed in) or the write gate, which refuses every store while anything is unread (paycalc-store.js).
 * Edit here for: which control re-runs what. The cards' journeys are e2e/paycalc-backpay.spec.js's and
 *   e2e/paycalc-cards.spec.js's.
 */

import { taxYearForPeriod } from './paycalc-calc.js';
import { viewedPeriod } from './paycalc-periods.js';
import { applyHppMode, saveHppState } from './paycalc-hpp.js';
import { commitPriorHppActual } from './paycalc-hpp-prior.js';
import { applyBpMode, runCalcBackPay, applyBpRisePct } from './paycalc-backpay.js';
import { toggleBpBreakdown } from './paycalc-disclosures.js';

/** The back-pay card's inputs, its breakdown, its paid-in payslip and its opt-in tick. */
export function wireBackPayInputs() {
    // Back-pay inputs. New fields recalc; Old fields + "Pay rise %" re-derive New = Old × (1 + %) first.
    ['newRateInput','newLondon'].forEach(/** @param {string} id */ id => {
        /** @type {HTMLElement} */ (document.getElementById(id)).addEventListener('input', runCalcBackPay);
    });
    ['oldRate','oldLondon','bpRisePct'].forEach(/** @param {string} id */ id => {
        /** @type {HTMLElement} */ (document.getElementById(id)).addEventListener('input', applyBpRisePct);
    });
    // Amount-source toggle + manual amount.
    document.getElementsByName('bpMode').forEach(/** @param {HTMLElement} r */ r =>
        r.addEventListener('change', () => { applyBpMode(); runCalcBackPay(); }));
    document.getElementById('bpManualAmt')?.addEventListener('input', runCalcBackPay);

    // The back-pay breakdown, its paid-in payslip and its opt-in tick
    /** @type {HTMLElement} */ (document.getElementById('bpBreakdownBtn')).addEventListener('click', toggleBpBreakdown);
    /** @type {HTMLElement} */ (document.getElementById('backPayPeriod')).addEventListener('change', runCalcBackPay);
    /** @type {HTMLElement} */ (document.getElementById('bpIncludeTick')).addEventListener('change', runCalcBackPay);
}

/** The Holiday Pay Premium card's amount source, its exact amount and last year's confirmed premium.
 *  @param {{ calculate: () => void }} deps  the page's price-and-paint pass */
export function wireHppInputs({ calculate }) {
    // HPP amount-source toggle + manual inputs: persist for the viewed tax year and recompute (calcHPP).
    const _saveHppForViewedYear = () => {
        const _hp = viewedPeriod();
        saveHppState(taxYearForPeriod(_hp));
    };
    document.getElementsByName('hppMode').forEach(/** @param {HTMLElement} r */ r =>
        r.addEventListener('change', () => { applyHppMode(); _saveHppForViewedYear(); calculate(); }));
    // 'ytd' mode reads the Year to Date card, whose edits already re-run calculate(). Only 'exact' has an input.
    document.getElementById('hppExactAmt')?.addEventListener('input', () => { _saveHppForViewedYear(); calculate(); });

    // The prior year's confirmed premium commits on `change` (leaving the field), NEVER on `input`:
    // commitPriorHppActual (paycalc-hpp.js) says what per-keystroke commits did to a confirmed figure.
    // NO GUARD OF ITS OWN: while anything is unread its box may be blank because its own read failed, and
    // the write gate refuses the store or delete (paycalc-store.js); calculate() then locks the box again.
    /** @type {HTMLElement} */ (document.getElementById('priorHppActualInput')).addEventListener('change', () => {
        const curP = viewedPeriod();
        commitPriorHppActual(taxYearForPeriod(curP), /** @type {HTMLInputElement} */ (document.getElementById('priorHppActualInput')).value);
        calculate();   // the January take-home, banner, chips and year block read the stored figure
    });
}
