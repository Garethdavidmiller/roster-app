// @ts-check
/**
 * paycalc-hpp-schedule.js — WHICH payslip carries WHICH tax year's Holiday Pay Premium.
 *
 * Owns: the payslip ↔ tax-year relation for HPP, and nothing else. Pure — no DOM, no storage, no imports at
 * all: the caller passes the period grid and the tax-year table in, so this is unit-testable in plain Node
 * with no mocks.
 * Does NOT own: the HPP AMOUNT (paycalc-hpp.js estimates it, resolveHppForPeriod picks actual-vs-estimate),
 * the opt-in tick, or any rendering.
 *
 * WHY THIS EXISTS. The rule is easy to state and easy to get subtly wrong:
 *
 *   A tax year's Holiday Pay Premium is paid on the FIRST JANUARY PAYSLIP OF THE FOLLOWING TAX
 *   YEAR — `ty.hppPaidJan` is a January that falls OUTSIDE `ty`'s own period window.
 *
 * That last clause is the trap. Four hand-rolled copies in two directions disagreed: one searched for
 * `hppPaidJan` among the tax year's OWN paydays, which can never match, so an opted-in premium was silently
 * dropped from "This tax year so far" while the result card added it. So the rule lives here once and the
 * callers ask it questions. The two directions are inverses, and `paycalc-hpp-schedule.test.mjs` asserts they
 * agree against the REAL tax-year table.
 */

/**
 * The periods belonging to a tax year's own window (its 13 payslips).
 * @template {{ num: number, payday: Date }} P
 * @param {{ first: number, last: number }} ty  Tax year from CONFIG.TAX_YEARS.
 * @param {P[]} periods  The full grid (getPeriods()).
 * @returns {P[]} in payday order.
 */
export function periodsInTaxYear(ty, periods) {
    if (!ty || !Array.isArray(periods)) return [];
    return periods.filter(p => {
        const o = p.num - 48;   // ANCHOR_PNUM (paycalc-calc.js) — written out: this module imports nothing
        return o >= ty.first && o <= ty.last;
    });
}

/**
 * The FIRST January payslip inside `ty`'s own window — the one that carries the PRIOR year's premium, if any
 * tax year claims it. The ONE answer to "which payslip is this year's January one": `hppPaidInTaxYear` below
 * and the rough Year to Date route (`_expectedNonPremiumYtd`, paycalc-hpp.js) both ask it, where each had its
 * own `find` (extras audit D2; invariant 4).
 * @template {{ num: number, payday: Date }} P
 * @param {{ first: number, last: number }} ty
 * @param {P[]} periods
 * @returns {P|null}
 */
export function januaryPayslipInTaxYear(ty, periods) {
    return periodsInTaxYear(ty, periods).find(p => p.payday.getMonth() === 0) ?? null;
}

/**
 * The payslip that CARRIES a tax year's premium — the first January payday of `ty.hppPaidJan`.
 * Searched across the WHOLE grid, not `ty`'s own window: that January belongs to the NEXT tax year.
 *
 * Returns null when the grid doesn't reach that far (e.g. asking 2026/27 for its January 2028
 * payslip before the grid is extended at the April rollover) — callers treat that as "not yet".
 *
 * @template {{ num: number, payday: Date }} P
 * @param {{ hppPaidJan?: number }} ty
 * @param {P[]} periods
 * @returns {P|null}
 */
export function hppPayslipForTaxYear(ty, periods) {
    if (!ty || !ty.hppPaidJan || !Array.isArray(periods)) return null;
    // `.find` gives the FIRST match in grid order, so a (currently impossible) January holding two
    // paydays still resolves to one payslip — the premium can never be added twice.
    return periods.find(p => p.payday.getFullYear() === ty.hppPaidJan && p.payday.getMonth() === 0) || null;
}

/**
 * The tax year whose premium lands on `p` — the inverse of hppPayslipForTaxYear.
 * Null for any payslip that isn't an HPP-carrying January one (i.e. almost every payslip).
 *
 * @template {{ hppPaidJan?: number }} T
 * @param {{ num: number, payday: Date }|null|undefined} p  The payslip being viewed.
 * @param {Array<{ num: number, payday: Date }>} periods
 * @param {T[]} taxYears  CONFIG.TAX_YEARS.
 * @returns {T|null} the tax year object, or null.
 */
export function hppTaxYearForPayslip(p, periods, taxYears) {
    if (!p || !p.payday || !Array.isArray(taxYears)) return null;
    if (p.payday.getMonth() !== 0) return null;                 // only a January payslip carries HPP
    const year = p.payday.getFullYear();
    const ty = taxYears.find(t => t.hppPaidJan === year);
    if (!ty) return null;
    // Guard the two-Januaries-in-one-window case: only the EARLIEST January payslip carries it.
    const carrier = hppPayslipForTaxYear(ty, periods);
    return (!carrier || carrier.num === p.num) ? ty : null;
}

/**
 * The tax year whose premium is paid INSIDE `ty`'s own window — i.e. whose lump lands on one of `ty`'s 13
 * payslips. That is the PRIOR tax year, never `ty` itself (whose premium is paid a year later) — the
 * inversion "This tax year so far" once got wrong.
 *
 * @template {{ num: number, payday: Date }} P
 * @template {{ hppPaidJan?: number }} T
 * @param {{ first: number, last: number }} ty  The tax year being summarised.
 * @param {P[]} periods
 * @param {T[]} taxYears
 * @returns {{ taxYear: T, payslip: P }|null}
 *   The premium's OWN tax year plus the payslip inside `ty` that carries it; null if `ty`'s window
 *   holds no January payslip, or no tax year claims that January.
 */
export function hppPaidInTaxYear(ty, periods, taxYears) {
    const jan = januaryPayslipInTaxYear(ty, periods);
    if (!jan) return null;
    const taxYear = hppTaxYearForPayslip(jan, periods, taxYears);
    return taxYear ? { taxYear, payslip: jan } : null;
}
