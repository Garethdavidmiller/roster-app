// @ts-check
/**
 * paycalc-check-evidence.js — what the member's typed payslip lines PROVE about this estimate's settings, for the
 * verdict under "Check against your payslip" (owner decision).
 *
 * A setting the typed lines prove right is dropped from the verdict's "check first" list: a member whose own pension
 * line matches must not be sent to check it. **The tax code is ALWAYS named**: no typed line proves a code (a matching
 * Income Tax can come from a wrong code and a wrong pay figure together).
 *
 * THE EVIDENCE IS THE TYPED PENSION AND THE ESTIMATED PENSION, AND NOTHING ELSE: equal to the penny as shown, and both
 * figures. A blank box is not a claim (absent is never £0). A typed 0 IS a figure: no "Smart RPS CR Scheme" line
 * against an estimate that takes no pension is proof.
 * Pure: no DOM, no storage. Tests: paycalc-check-evidence.test.mjs, e2e/paycalc-check.spec.js.
 */

/** A figure as shown (`toFixed(2)`, as `fmt`), in whole pence; null for anything that is not a finite number.
 *  @param {unknown} n @returns {number|null} */
function shownPence(n) {
    if (typeof n !== 'number' || !Number.isFinite(n)) return null;
    return Math.round(Number(n.toFixed(2)) * 100);
}

/**
 * What the typed payslip lines prove right.
 * @param {{ typedPension?: number|null, estimatedPension?: number|null }} lines
 *   typedPension — the payslip's line, parsed (null for blank or not a number); estimatedPension — what this estimate
 *   took
 * @returns {{ pensionProven: boolean }}
 */
export function checkEvidence({ typedPension, estimatedPension }) {
    const typed = shownPence(typedPension), est = shownPence(estimatedPension);
    return { pensionProven: typed !== null && est !== null && typed === est };
}
