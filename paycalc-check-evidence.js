// @ts-check
/**
 * paycalc-check-evidence.js — what the member's typed payslip lines PROVE about this estimate's settings, for the
 * verdict under "Check against your payslip" (Pay Calculator evolution plan, Release 7; owner's call 3, 19 Dec 2026).
 *
 * WHY IT EXISTS. A big gap's verdict says "Check two settings first" and names the tax code and the pension. A member
 * who has already typed the payslip's pension line, and it is the estimate's to the penny, was still sent to check
 * the pension — a setting their own figures had just shown to be right. Call 3: a setting the typed lines prove
 * right is dropped from the verdict. **The tax code is ALWAYS named**: no typed line proves a code (a matching Income
 * Tax can come from a wrong code and a wrong pay figure together), so nothing here answers for it, and nothing else in
 * the verdict changes. The gaps themselves stay in the comparison table, never in the verdict.
 *
 * THE EVIDENCE IS THE TYPED PENSION AND THE ESTIMATED PENSION, AND NOTHING ELSE. Equal to the penny, as each is
 * shown (`toFixed(2)`, the way `fmt` prints it), and both must be figures: a blank box is not a claim (absent is
 * never £0 — buildActualComparison's rule), and text that is not a number proves nothing. A typed 0 IS a figure: a
 * payslip with no "Smart RPS CR Scheme" line against an estimate that takes no pension is proof.
 * Pure: no DOM, no storage. Tested by paycalc-check-evidence.test.mjs; through the page by e2e/paycalc-check.spec.js.
 */

/** A figure as the member reads it, in whole pence; null for anything that is not a finite number.
 *  @param {unknown} n @returns {number|null} */
function shownPence(n) {
    if (typeof n !== 'number' || !Number.isFinite(n)) return null;
    return Math.round(Number(n.toFixed(2)) * 100);
}

/**
 * What the typed payslip lines prove right.
 * @param {{ typedPension?: number|null, estimatedPension?: number|null }} lines
 *   typedPension — the payslip's pension line as typed and parsed (null for a blank box or text that is not a number);
 *   estimatedPension — the pension THIS estimate took, the figure the verdict would otherwise name
 * @returns {{ pensionProven: boolean }}
 */
export function checkEvidence({ typedPension, estimatedPension }) {
    const typed = shownPence(typedPension), est = shownPence(estimatedPension);
    return { pensionProven: typed !== null && est !== null && typed === est };
}
