// @ts-check
/**
 * paycalc-backpay-state.js — which figure ends up in which back-pay box, and which of them the
 * member is allowed to change.
 *
 * ── WHAT IT PROTECTS ───────────────────────────────────────────────────────────────────────────
 *
 * The card's ASSEMBLY around the per-period accrual. Every defect it has had is the same shape:
 * **a money figure ends up wrong, and nothing says so.**
 *
 *   1. The card's state must survive a reload, or the paid-in payslip's take-home loses the lump
 *      until the card is reopened.
 *   2. A year switch CLEARS every box before the new year's blob applies, or a box the blob does
 *      not mention keeps the previous year's figure (the CES 2025/26 old-rate box inheriting the
 *      2026/27 rate). A restored blob is only as safe as the clear that precedes it.
 *   3. A saved paid-in that is missing or no longer valid for the year's window must not leave the
 *      lump at £0 — on a decided award the selector is hidden, so there is no control to fix it.
 *   4. The lock decision reads the RECORD, never the box's contents, or it fires on the first
 *      keystroke of a recompute and freezes a half-typed fragment.
 *   5. Locking a box WRITES the recorded figure into it, or a stale value sits behind a padlock
 *      looking as if it were on record.
 *
 * 2 and 4 are round-trip and ordering properties — about what happens ACROSS two operations — so
 * only a write→read→write test sees them; hence pure functions here, as in `paycalc-form-data.js`.
 *
 * ── WHAT IS AND IS NOT HERE ────────────────────────────────────────────────────────────────────
 *
 * Here: the three decisions, all pure. Which fields make up the saved blob and how a restore must
 * clear before it applies; which of the four rate boxes are ON RECORD and therefore locked; and
 * which period the lump is paid in. Not here: the accrual maths (`_accrueBackPayPeriod`), the
 * rendering, and every DOM read/write — `paycalc-backpay.js` keeps all of that and passes plain
 * values in, so this module needs no `document` and no module mocks.
 */

/**
 * The back-pay card's TEXT fields: DOM id ↔ saved-blob key. ONE declaration, because save, clear and
 * restore each used to walk their own hand-written list.
 *
 * That is defect 2 above in one line. The three lists agreed by hand, and a field present in save
 * and restore but absent from clear does not error, does not warn, and does not look wrong — it just
 * leaves the previous tax year's number sitting in a box the new year had nothing to say about, and
 * the member reconciles a lump against a rate they never entered.
 *
 * `paidIn`, `inc` and `mode` are deliberately NOT here: they are a `<select>`, a checkbox and a radio
 * group, none of which is cleared by writing `''` and each of which has its own restore rule.
 * @type {ReadonlyArray<{id: string, key: string}>}
 */
export const BP_FIELDS = Object.freeze([
    { id: 'bpRisePct',    key: 'pct'    },
    { id: 'oldRate',      key: 'oldR'   },
    { id: 'newRateInput', key: 'newR'   },
    { id: 'oldLondon',    key: 'oldL'   },
    { id: 'newLondon',    key: 'newL'   },
    { id: 'bpManualAmt',  key: 'manual' },
]);

/**
 * Read the card's text fields into the saved-blob shape.
 *
 * Values are carried as the RAW STRINGS the boxes hold — never parsed and re-formatted on the way
 * through. A blob is written by one version of the app and read by another, and a round trip that
 * reformats is a round trip that can change a figure the member typed.
 *
 * @param {(id: string) => string} get - reads a field's current value by DOM id
 * @returns {Record<string, string>}
 */
export function readBpFields(get) {
    /** @type {Record<string, string>} */
    const out = {};
    for (const f of BP_FIELDS) out[f.key] = get(f.id) ?? '';
    return out;
}

/**
 * The values to write into the card's text fields for a given saved blob — INCLUDING the empties.
 *
 * This returns an entry for EVERY field, not only the ones the blob carries, and that is the whole
 * point: the caller assigns the lot, so a field the blob is silent about is actively blanked rather
 * than left holding whatever the previously-viewed year put there (defect 2). Clearing separately
 * and then applying works too — it is what the coordinator did — but it is two steps that have to
 * stay in step, and they did not.
 *
 * A null/undefined blob yields every field empty, which is the correct reading of "no saved state".
 *
 * @param {Record<string, any>|null|undefined} blob
 * @returns {Array<{id: string, value: string}>}
 */
export function bpFieldWrites(blob) {
    return BP_FIELDS.map(f => {
        const v = blob?.[f.key];
        return { id: f.id, value: v == null ? '' : String(v) };
    });
}

/**
 * Which of the four rate boxes carry a figure that is ON RECORD, and what that figure is.
 *
 * `null` means "not recorded" — the box stays permanently editable, because the member is the only
 * source for it. The live example is the CES 2025/26 old rate, which the app has never held.
 *
 * TWO RULES, one per historical defect, and both are easy to undo:
 *
 * **The decision never looks at what the box contains** (defect 4). An earlier version locked a box
 * when its value was non-empty, so a recompute triggered mid-typing froze the fragment the member
 * had got as far as. Whether a figure is on record is a property of the award, not of the form.
 *
 * **A locked box is WRITTEN, not merely disabled** (defect 5). Returning the value alongside the
 * lock is what makes that possible in one step: a caller that locks without writing leaves a stale
 * restored figure behind a padlock, which reads to the member as the app confirming it.
 *
 * An UNSETTLED award (`rateUnconfirmed`) records nothing at all — the figures are estimates until
 * the payslip lands, so every box stays open.
 *
 * @param {{rateUnconfirmed?: boolean, londonAllow?: number|null, londonAllowPre?: number|null}|null|undefined} taxYear
 * @param {{rate?: number|null, pre?: number|null}|null|undefined} award - awardRatesFor(grade, label)
 * @returns {{oldRate: number|null, newRateInput: number|null, oldLondon: number|null, newLondon: number|null}}
 */
export function resolveAuthoritativeRates(taxYear, award) {
    const settled = !taxYear?.rateUnconfirmed;
    const on = (/** @type {unknown} */ v) => (settled && typeof v === 'number' ? v : null);
    return {
        oldRate:      on(award?.pre),
        newRateInput: on(award?.rate),
        oldLondon:    on(taxYear?.londonAllowPre),
        newLondon:    on(taxYear?.londonAllow),
    };
}

/**
 * Was a saved blob written under the grade now in force? (paycalc-2-9)
 *
 * A box with no figure on record keeps whatever the blob holds, because the member is its only
 * source — so a blob saved under ANOTHER grade carries that grade's figure into a box the record says
 * nothing about, unlocked, and the lump is priced from it: CEA's old rate against CES's new one, a
 * rise nobody was given. That is defect 2 above arriving by grade instead of by year.
 *
 * A blob saved since this rule carries its `grade`. One saved before it is recognised by its LOCKED
 * boxes, which were written with the record of the grade it was saved under: a recorded figure that
 * disagrees with this grade's record means another grade wrote the blob. Agreement, or nothing to
 * compare, reads as a fit — a member's own typed figure is never thrown away on a guess.
 *
 * @param {Record<string, any>|null|undefined} blob
 * @param {string} grade - the grade now in force
 * @param {Record<string, number|null>} auth - resolveAuthoritativeRates for this grade and year
 * @returns {boolean}
 */
export function blobFitsGrade(blob, grade, auth) {
    if (typeof blob?.grade === 'string' && blob.grade) return blob.grade === grade;
    for (const f of BP_FIELDS) {
        const rec = auth[f.id];
        if (rec == null) continue;                          // nothing on record to compare with
        const v = parseFloat(String(blob?.[f.key] ?? ''));
        if (Number.isFinite(v) && Math.abs(v - rec) > 0.005) return false;
    }
    return true;
}

/**
 * Are ALL four figures on record? Drives the collapse of the two input-shaped Old→New rows into one
 * read-only line — ~300px of boxes nobody can edit, restating figures the hero already carries.
 *
 * Named rather than inlined because "every box is locked" and "the rates are stated once" have to be
 * the same condition: collapsing on a weaker test would hide a box the member still needs to fill.
 * @param {Record<string, number|null>} auth
 */
export function allRatesOnRecord(auth) {
    const vals = Object.values(auth);
    return vals.length > 0 && vals.every(v => v != null);
}

/**
 * Which payslip period the back-pay lump is paid in.
 *
 * THE LADDER, and why it is in this order:
 *
 * 1. **A DECIDED award derives, and never trusts what was saved** (defect 1 / v18.12). The award's
 *    payment date is on record, so the payslip is deterministic — and its selector is HIDDEN, so a
 *    saved value from before an award-date move (the 3.6% award, deferred 31 Jul → 28 Aug) would pin
 *    the lump to a payslip the member can no longer see or change.
 * 2. Otherwise the member's own saved choice, which for an undecided award is the only answer there
 *    is.
 * 3. Otherwise the derived period, if there is one.
 * 4. Otherwise the fallback (today's period).
 *
 * **It must not return 0 while any candidate exists** (defect 3). Zero means "no paid-in period",
 * which drops the lump to £0 — and on a decided award there is no visible control to put it back.
 * That is the assertion worth keeping if the ladder is ever reordered.
 *
 * @param {object} o
 * @param {boolean} o.awardDecided - the award's payment date is on record
 * @param {number|null|undefined} o.derivedPNum - paidInPeriodNum(periods, awardFrom)
 * @param {number|null|undefined} o.savedPNum - the persisted selection, if still valid for this year
 * @param {number|null|undefined} o.fallbackPNum - todaysPeriodNum()
 * @returns {number} the period number, or 0 when genuinely nothing is known
 */
export function resolvePaidInPeriod({ awardDecided, derivedPNum, savedPNum, fallbackPNum }) {
    const ok = (/** @type {unknown} */ n) => (typeof n === 'number' && n > 0 ? n : 0);
    if (awardDecided && ok(derivedPNum)) return ok(derivedPNum);
    return ok(savedPNum) || ok(derivedPNum) || ok(fallbackPNum) || 0;
}
