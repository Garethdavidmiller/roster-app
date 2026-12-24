// @ts-check
/**
 * paycalc-hpp-schedule.js — WHICH payslip carries WHICH tax year's Holiday Pay Premium.
 *
 * Pure: no DOM, no storage, no imports; the caller passes the period grid and the tax-year table in. Not the HPP AMOUNT
 * (paycalc-hpp.js), the opt-in tick, or any rendering.
 *
 *   A tax year's Holiday Pay Premium is paid on the FIRST JANUARY PAYSLIP OF THE FOLLOWING TAX
 *   YEAR — `ty.hppPaidJan` is a January that falls OUTSIDE `ty`'s own period window.
 *
 * That last clause is the trap: searching the tax year's OWN paydays for `hppPaidJan` never matches, and the premium is
 * silently dropped. So the rule lives here once. Its two directions are inverses, which the test asserts against the
 * REAL tax-year table.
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
        const o = p.num - 48;   // ANCHOR_PNUM (paycalc-calc.js), written out: this module imports nothing
        return o >= ty.first && o <= ty.last;
    });
}

/**
 * The FIRST January payslip inside `ty`'s own window: the one that carries the PRIOR year's premium. The ONE answer to
 * "which payslip is this year's January one", never a `find` of the caller's own (invariant 4).
 * @template {{ num: number, payday: Date }} P
 * @param {{ first: number, last: number }} ty
 * @param {P[]} periods
 * @returns {P|null}
 */
export function januaryPayslipInTaxYear(ty, periods) {
    return periodsInTaxYear(ty, periods).find(p => p.payday.getMonth() === 0) ?? null;
}

/**
 * The payslip that CARRIES a tax year's premium, searched across the WHOLE grid: that January belongs to the NEXT tax
 * year. Null when the grid doesn't reach that far, which callers treat as "not yet".
 *
 * @template {{ num: number, payday: Date }} P
 * @param {{ hppPaidJan?: number }} ty
 * @param {P[]} periods
 * @returns {P|null}
 */
export function hppPayslipForTaxYear(ty, periods) {
    if (!ty || !ty.hppPaidJan || !Array.isArray(periods)) return null;
    // The FIRST match, so a January holding two paydays still resolves to one: the premium is never added twice.
    return periods.find(p => p.payday.getFullYear() === ty.hppPaidJan && p.payday.getMonth() === 0) || null;
}

/**
 * The tax year whose premium lands on `p`, the inverse of hppPayslipForTaxYear. Null for almost every payslip.
 *
 * @template {{ hppPaidJan?: number }} T
 * @param {{ num: number, payday: Date }|null|undefined} p  The payslip being viewed.
 * @param {Array<{ num: number, payday: Date }>} periods
 * @param {T[]} taxYears  CONFIG.TAX_YEARS.
 * @returns {T|null} the tax year object, or null.
 */
export function hppTaxYearForPayslip(p, periods, taxYears) {
    if (!p || !p.payday || !Array.isArray(taxYears)) return null;
    if (p.payday.getMonth() !== 0) return null;
    const year = p.payday.getFullYear();
    const ty = taxYears.find(t => t.hppPaidJan === year);
    if (!ty) return null;
    // Only the EARLIEST January payslip carries it.
    const carrier = hppPayslipForTaxYear(ty, periods);
    return (!carrier || carrier.num === p.num) ? ty : null;
}

/**
 * The tax year whose premium is paid INSIDE `ty`'s own window: the PRIOR tax year, never `ty` itself, whose premium is
 * paid a year later.
 *
 * @template {{ num: number, payday: Date }} P
 * @template {{ hppPaidJan?: number }} T
 * @param {{ first: number, last: number }} ty  The tax year being summarised.
 * @param {P[]} periods
 * @param {T[]} taxYears
 * @returns {{ taxYear: T, payslip: P }|null}
 *   The premium's OWN tax year plus the payslip that carries it; null with no January payslip, or no year claiming it.
 */
export function hppPaidInTaxYear(ty, periods, taxYears) {
    const jan = januaryPayslipInTaxYear(ty, periods);
    if (!jan) return null;
    const taxYear = hppTaxYearForPayslip(jan, periods, taxYears);
    return taxYear ? { taxYear, payslip: jan } : null;
}

/**
 * The tax year whose premium `ty`'s own January payslip carries, on record or not: the year before, named only by its
 * label, which is all a storage key needs.
 * @param {{ label: string }} ty @returns {{ label: string }}
 */
export function yearBefore(ty) {
    const y = parseInt(ty.label, 10) - 1;
    return { label: `${y}/${String((y + 1) % 100).padStart(2, '0')}` };
}

/**
 * WHICH YEAR THE HOLIDAY PAY PREMIUM CARD LEADS WITH on payslip `p`: the premium a member asks about first, never
 * simply the payslip's own year.
 *
 *  1. The year whose premium the FIRST JANUARY PAYSLIP ON OR AFTER `p` carries.
 *  2. That year KEEPS the lead to the end of the tax year its January payslip belongs to, confirmed or not: the box
 *     must not move away the moment the member types in it. Never past that, or a payslip of the year after would have
 *     no block for its own year.
 *  3. A year the caller rules out (`eligible`) passes the lead to the next. So does a January that carries a year not
 *     on record.
 *
 * Null when no year on record is eligible.
 * @template {{ num: number, payday: Date }} P
 * @template {{ first: number, last: number, hppPaidJan?: number }} T
 * @param {{ num: number }|null|undefined} p  the payslip on screen
 * @param {P[]} periods
 * @param {T[]} taxYears  CONFIG.TAX_YEARS, in order
 * @param {{ eligible?: (ty: T) => boolean }} [o]
 * @returns {T|null}
 */
export function hppLeadTaxYear(p, periods, taxYears, { eligible = () => true } = {}) {
    if (!p || !Array.isArray(taxYears)) return null;
    for (const ty of taxYears) {
        const carrier = hppPayslipForTaxYear(ty, periods);
        if (carrier && p.num > _leadHoldEnd(carrier, taxYears)) continue;
        if (eligible(ty)) return ty;
    }
    return null;
}

/** The last payslip a premium's year keeps the lead to (rule 2); no end while the table does not hold that year yet.
 *  @param {{ num: number }} carrier @param {Array<{ first: number, last: number }>} taxYears */
function _leadHoldEnd(carrier, taxYears) {
    const own = taxYears.find(t => carrier.num - 48 >= t.first && carrier.num - 48 <= t.last);
    return own ? own.last + 48 : Infinity;
}
