// @ts-check
/**
 * paycalc-backpay-state.js — which figure ends up in which back-pay box, and which the member may change.
 * Every defect here had one shape: **a money figure ends up wrong, and nothing says so.**
 *   1. The card's state must survive a reload, or the paid-in payslip's take-home loses the lump.
 *   2. A year switch CLEARS every box before the new year's blob applies, or an unmentioned box keeps the
 *      previous year's figure.
 *   3. A missing or invalid saved paid-in must not leave the lump at £0 — on a decided award the selector is
 *      hidden.
 *   4. The lock decision reads the RECORD, never the box, or it freezes a half-typed fragment.
 *   5. Locking a box WRITES the recorded figure into it, or a stale value sits behind a padlock.
 * 2 and 4 are cross-operation properties only a write→read→write test sees — hence pure functions (as
 * `paycalc-form-data.js`). Here: the saved blob and its clear-then-apply, which rate boxes are ON RECORD
 * (locked), the paid-in period, and what a recompute does with another tab's newer save (`newerSaveAction`).
 * The accrual (`_accrueBackPayPeriod`) and all DOM work are `paycalc-backpay.js`'s.
 */

/**
 * The back-pay card's TEXT fields: DOM id ↔ saved-blob key. ONE declaration for save, clear and restore:
 * hand-kept lists that disagree raise nothing — a field missing from clear just leaves the previous tax
 * year's number in a box (defect 2 above), and the member reconciles a lump against a rate they never
 * entered.
 *
 * `paidIn`, `inc` and `mode` are deliberately NOT here: a `<select>`, a checkbox and a radio group, none
 * cleared by writing `''`, each with its own restore rule.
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
 * Read the card's text fields into the saved-blob shape. Values are carried as the RAW STRINGS the boxes hold
 * — never parsed and re-formatted: a blob is written by one version of the app and read by another, and a
 * round trip that reformats can change a figure the member typed.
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
 * The values to write into the card's text fields for a given saved blob — INCLUDING the empties. An entry
 * for EVERY field, not only the ones the blob carries: the caller assigns the lot, so a field the blob is
 * silent about is actively blanked rather than left holding the previously-viewed year's figure (defect 2) —
 * one step, not a clear and an apply that must stay in step.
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
 * Which of the four rate boxes are ON RECORD, and their figures; `null` = not recorded, so permanently
 * editable (CES 2025/26's old rate). **The decision never looks at what the box contains** (defect 4). **A
 * locked box is WRITTEN, not merely disabled** (defect 5) — hence the value is returned with the lock. An
 * UNSETTLED award records nothing: one flagged `rateUnconfirmed`, or with no date applied (`londonAllowFrom`) —
 * a year the rollover added, whose `londonAllow` is still LAST year's figure, the award's old one.
 * @param {{rateUnconfirmed?: boolean, londonAllow?: number|null, londonAllowPre?: number|null, londonAllowFrom?: Date|null}|null|undefined} taxYear
 * @param {{rate?: number|null, pre?: number|null}|null|undefined} award - awardRatesFor(grade, label)
 * @returns {{oldRate: number|null, newRateInput: number|null, oldLondon: number|null, newLondon: number|null}}
 */
export function resolveAuthoritativeRates(taxYear, award) {
    const settled = !taxYear?.rateUnconfirmed && !!taxYear?.londonAllowFrom;
    const on = (/** @type {unknown} */ v) => (settled && typeof v === 'number' ? v : null);
    return {
        oldRate:      on(award?.pre),
        newRateInput: on(award?.rate),
        oldLondon:    on(taxYear?.londonAllowPre),
        newLondon:    on(taxYear?.londonAllow),
    };
}

/**
 * Was a saved blob written under the grade now in force? Unrecorded boxes keep the blob's figures, so another
 * grade's blob would price the lump at a rise nobody was given — defect 2 by grade. A newer blob carries
 * `grade`; an older one is judged by its LOCKED boxes (a recorded figure disagreeing with this grade's record
 * means another grade). Agreement, or nothing to compare, is a fit: a typed figure is never thrown away on a
 * guess.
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
 * Which payslip period the back-pay lump is paid in — THE LADDER:
 * 1. **A DECIDED award derives, never trusting what was saved** (defect 1): the date is on record and the
 *    selector HIDDEN, so a value saved before an award-date move would pin the lump out of reach.
 * 2. Otherwise the member's saved choice (the only answer for an undecided award).
 * 3. Otherwise the derived period, if any.
 * 4. Otherwise the fallback (today's period).
 * **It must not return 0 while any candidate exists** (defect 3) — keep that assertion if the ladder is ever
 * reordered.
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

/**
 * TWO TABS ON ONE CARD (owner decision) — what a recompute does about the saved card
 * before it saves the card from its own screen.
 *
 * Every recompute saves the WHOLE year's card, and a tab recomputes without anybody touching it: its storage
 * listener re-prices when another tab saves an hour. So a tab left open could write its stale card over the newer
 * one another tab had just saved — the member ticks "Add this lump sum" in tab B, saves an hour there, and
 * tab A's recompute writes the tick back off, though nobody touched tab A.
 *
 * THE RULE: storage holding anything but the text this tab last read or wrote (`seen`) means another tab
 * saved since, and that save is the newer one — ADOPT it. Unless THIS tab's member has changed the card since
 * this tab last saved it (`dirty`): that change is the member's latest act and is saved over it, as typing in
 * either tab would be. A save REMOVED elsewhere (a clear of the pay data) is never written back by a mere
 * recompute ('removed': stop saving that year until the member changes it again). Nothing is compared before
 * this tab has read the key (`hasSeen`), while its read is held unread, or when the re-read is refused.
 *
 * WHY RE-READ AND COMPARE, NOT A `storage` LISTENER: the comparison sits at the one place that writes, so it
 * holds for every path into a recompute (the period listener, an autosave, the card's own events) with no
 * wiring in the coordinator to forget — and a listener would still need this same comparison to know whether
 * this tab's own unsaved change was the newer. A merge field by field (`planPeriodSave`'s) would be overbuilt
 * for six boxes, a choice and a tick.
 *
 * Pure: `read` is called only when a comparison is due.
 * @param {{ hasSeen: boolean, seen: string|null, dirty: boolean, unread: boolean,
 *           read: () => { ok: boolean, value: string|null } }} o
 * @returns {'keep'|'adopt'|'removed'}
 */
export function newerSaveAction({ hasSeen, seen, dirty, unread, read }) {
    if (!hasSeen || dirty || unread) return 'keep';
    const r = read();
    if (!r.ok || r.value === seen) return 'keep';
    return r.value == null ? 'removed' : 'adopt';
}
