// @ts-check
/**
 * paycalc-pension.js — WHEN a member was in the pension scheme, not merely WHETHER.
 *
 * A single "not in the scheme" boolean was a money bug: `readFormData` stores `null` for a pension equal to
 * the period default (so periods heal as PENSION_STEPS learns), and the boolean made that default £0 for
 * every period ever — a 2025/26 payslip's take-home rose £115.92 because a box was ticked today.
 *
 * A TIMELINE, NOT A SECOND DATE FIELD: auto-enrolment RE-ENROLS opted-out staff about every three years, so
 * "out from P56, back in from P95" is the expected shape. A list of CHANGES, ascending: `[{from: 56, out:
 * true}]` = contributing to P55, out from P56. `p.num` spans tax years, so one integer is a total order.
 *
 * THE RULES AN EDIT MUST NOT BREAK:
 *  1. **An empty timeline means CONTRIBUTING** — a parse failure, a cleared key and an untouched setting all
 *     land on the answer that leaves history as it was.
 *  2. **A period before the first change is never affected by it** — the lookup takes the LAST change at or
 *     before the payslip, else contributing; never the newest state.
 *  3. **`parsePensionTimeline` is a trust boundary** (like `validateBackup`): anything not read whole becomes
 *     empty (rule 1) — a half-read timeline would silently move the boundary.
 * Pure. Tested by paycalc-pension.test.mjs.
 */

/**
 * @typedef {{ from: number, out: boolean }} PensionChange
 *   `from` — the payslip number (`p.num`) this state begins at, inclusive.
 *   `out`  — true = not in the scheme from that payslip onwards.
 */

/**
 * Read a stored timeline. THE TRUST BOUNDARY — see rule 3.
 *
 * Refuses whole rather than in part: one malformed entry discards the lot, because a timeline
 * missing its middle change reads as a perfectly valid timeline that says something else.
 *
 * Redundant changes are COLLAPSED here as `withPensionChange` collapses them:
 * two outs in a row, from restored or hand-edited data, read the same payslip by payslip, but Settings
 * would show the spell starting at the SECOND, and moving that start would leave the first one standing —
 * still out from the earlier payslip with the control saying otherwise. Collapsing keeps every
 * payslip's answer (`isOptedOutAt`) exactly as it was.
 *
 * @param {string|null|undefined} raw JSON as stored, or null when the key is absent.
 * @returns {PensionChange[]} ascending by `from`, at most one change per payslip, each a real change of
 *   state. Empty on anything unreadable.
 */
export function parsePensionTimeline(raw) { return readTimeline(raw) ?? []; }

/** Whether stored text is a timeline this module reads WHOLE: nothing stored and `[]` are (contributing); what the
 *  trust boundary refuses is not — the backup's damage preflight asks. @param {string|null|undefined} raw */
export function pensionTimelineReadable(raw) { return readTimeline(raw) !== null; }

/** `parsePensionTimeline`'s reading, with a REFUSAL kept apart from an empty timeline: null.
 *  @param {string|null|undefined} raw @returns {PensionChange[]|null} */
function readTimeline(raw) {
    if (!raw) return [];
    let parsed;
    try { parsed = JSON.parse(raw); } catch { return null; }
    if (!Array.isArray(parsed)) return null;
    /** @type {PensionChange[]} */
    const out = [];
    for (const entry of parsed) {
        if (!entry || typeof entry !== 'object') return null;
        const from = entry.from;
        if (typeof from !== 'number' || !Number.isFinite(from) || !Number.isInteger(from)) return null;
        if (typeof entry.out !== 'boolean') return null;
        // A duplicated payslip is ambiguous about which state wins — refuse rather than pick.
        if (out.some(c => c.from === from)) return null;
        out.push({ from, out: entry.out });
    }
    out.sort((a, b) => a.from - b.from);
    return collapseRedundant(out);
}

/**
 * Drop every change equal to the state immediately before it (the start is contributing, rule 1): such a
 * change carries no information, and the spell controls read the LAST change as the spell's start.
 * @param {PensionChange[]} sorted ascending by `from` @returns {PensionChange[]}
 */
function collapseRedundant(sorted) {
    /** @type {PensionChange[]} */
    const collapsed = [];
    let state = false;
    for (const change of sorted) {
        if (change.out === state) continue;
        collapsed.push(change);
        state = change.out;
    }
    return collapsed;
}

/** @param {PensionChange[]} timeline @returns {string} */
export function serialisePensionTimeline(timeline) {
    return JSON.stringify(timeline);
}

/**
 * Was the member OUT of the scheme on this payslip?
 *
 * The last change at or before `pNum` wins; with no such change the member was contributing
 * (rule 2). Note what this deliberately does NOT do: it never consults a later change, so
 * recording an opt-out today can not reach backwards into a payslip already paid.
 *
 * @param {PensionChange[]} timeline
 * @param {number|null|undefined} pNum The payslip number, or null when there is no period in
 *   hand — answered as "contributing", the state that changes no figure.
 * @returns {boolean}
 */
export function isOptedOutAt(timeline, pNum) {
    if (!timeline.length || typeof pNum !== 'number') return false;
    let state = false;
    for (const change of timeline) {
        if (change.from > pNum) break;
        state = change.out;
    }
    return state;
}

/**
 * Record "from payslip `pNum` the member is (not) in the scheme".
 *
 * Redundant changes are collapsed — a change that states what was already true at that point
 * carries no information and would otherwise accumulate every time the box is toggled. Later
 * changes are KEPT: they are recorded facts about payslips this one does not cover, and silently
 * dropping them is how a timeline starts disagreeing with what the member entered.
 *
 * @param {PensionChange[]} timeline
 * @param {number} pNum
 * @param {boolean} out
 * @returns {PensionChange[]} a new timeline; the input is not mutated.
 */
export function withPensionChange(timeline, pNum, out) {
    const kept = timeline.filter(c => c.from !== pNum);
    kept.push({ from: pNum, out });
    kept.sort((a, b) => a.from - b.from);
    // Collapse after the insert, so a re-tick of an existing state disappears rather than being stored twice.
    return collapseRedundant(kept);
}

/**
 * MOVE the current out-of-scheme spell's start, or begin one. A change recorded AT a payslip could not move a
 * start FORWARDS (the earlier "out" still stood). A spell that has ENDED is left alone (this is a new spell).
 * A start at or before the REJOIN that ended the previous spell is refused, returning the timeline unchanged:
 * it erased the current spell with the tick still on. A wrong rejoin is undone where it was made (untick,
 * re-tick on that payslip, joining the spells). Idempotent.
 * @param {PensionChange[]} timeline @param {number} pNum @returns {PensionChange[]}
 */
export function withOptOutStartAt(timeline, pNum) {
    const start = optOutStartsAt(timeline);
    if (start == null) return withPensionChange(timeline, pNum, true);
    if (optOutStartRefusedBy(timeline, pNum)) return timeline;
    return withPensionChange(timeline.filter(c => c.from !== start), pNum, true);
}

/**
 * The rejoin that REFUSES `pNum` as the current spell's start (`withOptOutStartAt`): the change that ended the spell
 * before it, when `pNum` is at or before it — else null. Asked by the page too, so a refused pick says why.
 * @param {PensionChange[]} timeline @param {number} pNum @returns {PensionChange|null}
 */
export function optOutStartRefusedBy(timeline, pNum) {
    const start = optOutStartsAt(timeline);
    const rejoin = start == null ? null : timeline.filter(c => !c.out && c.from < start).pop();
    return rejoin && pNum <= rejoin.from ? rejoin : null;
}

/**
 * END the current spell at `pNum` — back in the scheme from that payslip (the Settings hint's "untick while
 * viewing the first payslip with a deduction again"). Naming the start payslip or earlier still ERASES,
 * deliberately: undoing a mistaken tick is the commoner action. Already contributing → nothing. Idempotent.
 * @param {PensionChange[]} timeline @param {number} pNum @returns {PensionChange[]}
 */
export function withRejoinAt(timeline, pNum) {
    const start = optOutStartsAt(timeline);
    if (start == null) return timeline;
    if (typeof pNum !== 'number' || pNum <= start) return timeline.filter(c => c.from !== start);
    return withPensionChange(timeline, pNum, false);
}

/**
 * The payslip the member's CURRENT out-of-scheme spell began at, or null when the timeline's
 * final state is "contributing".
 *
 * Used to fill the "from which payslip?" control, so re-opening Settings shows the date already
 * recorded rather than defaulting back to today and inviting an accidental correction.
 *
 * @param {PensionChange[]} timeline
 * @returns {number|null}
 */
export function optOutStartsAt(timeline) {
    const last = timeline[timeline.length - 1];
    return last && last.out ? last.from : null;
}

/**
 * Convert the retired boolean into a timeline. Its date is unrecoverable, so it starts at the FIRST PAYSLIP
 * OF the 2026/27 TAX YEAR (the only year it can have been set in) — safe directionally: it only ever moves
 * payslips from a wrongly imposed £0 back to the default, restoring earlier years in full. A few current-year
 * payslips may start early, which is visible and correctable in the control the migration makes appear.
 * @param {boolean} legacyOptedOut
 * @param {number|null} firstPNumOfCurrentTaxYear
 * @returns {PensionChange[]}
 */
export function migrateLegacyOptOut(legacyOptedOut, firstPNumOfCurrentTaxYear) {
    if (!legacyOptedOut || typeof firstPNumOfCurrentTaxYear !== 'number') return [];
    return [{ from: firstPNumOfCurrentTaxYear, out: true }];
}
