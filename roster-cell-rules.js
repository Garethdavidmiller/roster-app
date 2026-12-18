// @ts-check
/**
 * roster-cell-rules.js — what a parsed roster cell MEANS as an override.
 *
 * Owns: the two rules that stand between "the PDF said X" and "we wrote Y" — the per-cell guards
 *   (`normaliseCellValue`) and the value-to-override-type mapping (`shiftValueToOverrideType`) — and
 *   the `RDW|` / `UNKNOWN|` review encodings every import module reads.
 * Does NOT own: the parse, the review states, the renderer, or any write.
 * Edit here for: a guard, or a new override type the import can produce.
 * Read first: `.claude/rules/roster-import.md` — the import's whole contract.
 *
 * ── WHY IT IS ITS OWN MODULE ───────────────────────────────────────────────────────────────────
 *
 * Two consumers and a cycle. `operations-roster-upload.js`'s state machine needs these, and so does the
 * in-place entry control, so an entered value passes exactly the guards a parsed one does. They cannot live
 * in `override-utils.js`, because they need `isSunday` and `roster-data.js` already imports override-utils (a
 * cycle `import-graph.test.mjs` refuses), nor in the entry control, because the state machine would then
 * import the widget. A module that imports both and is imported by neither resolves it — and these are RULES
 * about meaning, not coordination.
 *
 * ── THE GUARDS ARE NOT OPTIONAL, AND THE REASON IS IN THEM ─────────────────────────────────────
 *
 * Every path that produces a value for the review — the parsed cell, a picked reading, an entered shift —
 * goes through `normaliseCellValue`. Two copies of these rules would eventually let one of those paths write
 * a Sunday AL, which is the one thing the seven-layer Sunday rule exists to prevent.
 */

import { isChristmasRD } from './roster-data.js';
import { isSunday, parseISODate } from './date-format.js';
import { sundaySafeValue, isOtherValue } from './override-utils.js';

// ── THE TWO REVIEW-ONLY ENCODINGS, DEFINED ONCE ──────────────────────────────────────────────────
// This module is the one roster-alignment.js and roster-review-states.js can both import without a cycle;
// roster-review-states.js re-exports them for the renderer and its tests.

/** The review's internal marker for "this worked time is rest-day working". The value SAVED to
 *  Firestore is the bare time — the RDW-ness lives in the override's `type` — so this prefix
 *  exists only between the parse and the save. */
export const RDW_PREFIX     = 'RDW|';
export const isRdwEncoded   = /** @param {unknown} v */ v => typeof v === 'string' && v.startsWith(RDW_PREFIX);
export const stripRdw       = /** @param {any} v */ v => v.slice(RDW_PREFIX.length);

/** UNKNOWN|<raw> — a value the AI returned that `normaliseShift` (server) could not recognise as a
 *  shift. Surfaced in review as an UNREADABLE cell so a garbled real shift isn't silently dropped;
 *  never written to Firestore (roster-review-states.js, rule 3). Mirrors the RDW encoding. */
export const UNKNOWN_PREFIX   = 'UNKNOWN|';
export const isUnknownEncoded = /** @param {unknown} v */ v => typeof v === 'string' && v.startsWith(UNKNOWN_PREFIX);
export const stripUnknown     = /** @param {any} v */ v => v.slice(UNKNOWN_PREFIX.length);

// ── TWO SMALL READINGS EVERY IMPORT MODULE MAKES, WRITTEN ONCE ──────────────────────────────────
// Each was written three to five times across the import, in two spellings of the time test, which is
// how one of them comes to disagree with the rest (ops audit, 16 Dec 2026).

/** A bilingual roster's `OFF` is a rest day like `RD`; everything else is itself. The form every
 *  comparison of a rest day uses. @param {string} v @returns {string} */
export const normRest = v => (v === 'OFF' ? 'RD' : v);

/** A worked time range, `HH:MM-HH:MM` — a one-digit hour accepted, as a hand-made record may hold one. */
const TIME_RANGE_RE = /^\d{1,2}:\d{2}-\d{1,2}:\d{2}$/;
/** Is this value exactly a worked time range? @param {unknown} v @returns {boolean} */
export const isTimeRange = v => typeof v === 'string' && TIME_RANGE_RE.test(v);
/** The first worked time range written anywhere in a reading ("RDW 14:30-22:00 or Absent"), or null.
 *  @param {unknown} v @returns {string|null} */
export const findTimeRange = v => String(v).match(/\d{1,2}:\d{2}-\d{1,2}:\d{2}/)?.[0] ?? null;

/**
 * Normalise one parsed cell value into the pair the review table compares and saves — for a parsed cell and
 * for a picked reading alike, so both pass exactly the same guards (header).
 *
 * Both guards are deliberate and documented elsewhere:
 *  · SUNDAY (CLAUDE.md): Sundays are non-contracted for every grade, so a PDF marking one as AL,
 *    Absent, or an Other-family day is invalid — it becomes RD, matches the rest-day base, and is
 *    never written. A worked Sunday TIME is untouched (it becomes RDW downstream).
 *  · BASE REST DAY (owner, Jul 2026): full-pay absence applies only to days the member was
 *    rostered to WORK. This is the overpay guard for blanket Mon–Fri "OD" markings.
 *    ANNUAL LEAVE IS NOT GUARDED HERE (owner, 30 Nov 2026): "If an original roster upload has an
 *    annual leave on a rest day then that should be treated as annual leave." AL printed on a base rest
 *    day passes as AL, and the save records it as leave that counts (roster-import-save.js). Only on
 *    25 and 26 December is it still turned into a rest day: the app's Christmas leave decides those.
 *
 * `display` keeps the "RDW|" marker while `value` is stripped: the stripped form compares correctly against
 * stored plain-time docs (so re-imports don't churn), while the marked form is what gets SAVED — without it a
 * weekday rest-day-worked import writes {type:'shift'} and the overtime is lost from both the calendar badge
 * and paycalc's RDW pre-fill.
 *
 * Two more guards, for 25 and 26 December:
 *  · CHRISTMAS DAY AND BOXING DAY ARE NEVER SPARE DAYS (owner, 19 Nov 2026), even in a spare week.
 *    A SPARE printed on either is rewritten to `RD` and reported as `christmas-spare`, and the review
 *    treats that like a Sunday training day: shown, and nothing written (`computeCellStates`).
 *  · NOR ARE THEY EVER OTHER DAYS (owner, 21 Nov 2026: "There cannot be training or meeting on
 *    December 25th or 26th"; Boxing Day already in Jul 2026). A Training, Meeting or other Other-family value printed on
 *    either is rewritten to `RD` and reported as `christmas-other`, handled exactly as `christmas-spare`
 *    (review, 21 Nov 2026 — it used to be recorded). Times or not: an Other day is not a value the two
 *    days may hold, and turning it into worked hours is a judgement the review leaves to the admin.
 *
 * @param {string} rawShift  parsed value, possibly "RDW|HH:MM-HH:MM"
 * @param {string} baseShift the member's base roster value for that date
 * @param {string} date      "YYYY-MM-DD"
 * @returns {{ value: string, display: string, guarded: 'sunday'|'sunday-other'|'rest-day'|'christmas-spare'|'christmas-other'|null }}
 *
 * `guarded` NAMES THE GUARD THAT CHANGED THE VALUE, and exists so the review can say so (v23.97).
 * Both guards silently rewrite a real thing the PDF said into `RD`, and until now the only record
 * of that was the rewrite itself — the classifier compared the RESULT against the base roster,
 * found `RD === RD`, and called the cell a MATCH. Deriving it a second time at the call site was
 * the alternative and is the pattern this module exists to prevent: two copies of a rule, one of
 * which eventually stops agreeing. Returning it is one authority, still pure.
 *
 * Sunday wins over the rest-day guard when both could apply, because it runs first and leaves nothing
 * for the rest-day guard to act on — so the reported guard is always the one that actually moved the
 * value. The two Christmas guards win over Sunday: on a Sunday 25 or 26 December they are the reason.
 */
export function normaliseCellValue(rawShift, baseShift, date) {
    const parsedValue = isRdwEncoded(rawShift) ? stripRdw(rawShift) : rawShift;
    const isSun       = isSunday(date);
    const sundaySafe0 = isSun ? sundaySafeValue(parsedValue) : parsedValue;
    // A spare day on 25 or 26 December is refused whatever the weekday — Sunday's guard lets a Spare
    // turn through, so this runs after it (owner, 19 Nov 2026; christmas-leave.js, rule 1).
    const christmasSpare = sundaySafe0 === 'SPARE' && isChristmasRD(parseISODate(date));
    // An Other day is judged from what the roster PRINTED, before the Sunday guard runs: on a Sunday 25 or 26
    // December (Boxing Day 2027, Christmas Day 2033) that guard has already turned a timed Training day into
    // plain hours, and asking afterwards would record worked hours on a day that cannot be an Other day. The
    // Christmas reason wins over the Sunday one.
    const christmasOther = isOtherValue(parsedValue) && isChristmasRD(parseISODate(date));
    const sundaySafe  = (christmasSpare || christmasOther) ? 'RD' : sundaySafe0;
    const restSafe = ((normRest(sundaySafe) === 'SICK' || (normRest(sundaySafe) === 'AL' && isChristmasRD(parseISODate(date))))
        && normRest(baseShift) === 'RD') ? 'RD' : sundaySafe;
    // The Sunday guard REFUSED the value only where it made it a rest day. A timed Other day it
    // turns into Sunday work at those times is recorded, not refused (`sundaySafeValue`), so it is
    // not reported as guarded — a review row saying nothing is recorded would then be untrue.
    const sundayGuarded = !christmasSpare && !christmasOther && sundaySafe !== parsedValue && sundaySafe === 'RD';
    // A TRAINING OR MEETING DAY ON A SUNDAY IS ITS OWN REASON (owner, 7 Nov 2026: "You can't have
    // training or a meeting on a Sunday"). Leave or an absence there means the member is not at work,
    // so `RD` is the answer; an Other day there is a roster that cannot be right, so nothing is
    // recorded at all — `computeCellStates` holds the row, whatever the base or a saved record says.
    return {
        value:   normRest(restSafe),
        display: (isRdwEncoded(rawShift) && restSafe !== 'RD') ? `${RDW_PREFIX}${restSafe}` : restSafe,
        guarded: christmasSpare ? 'christmas-spare'
               : christmasOther ? 'christmas-other'
               : sundayGuarded ? (isOtherValue(parsedValue) ? 'sunday-other' : 'sunday')
               : (restSafe !== sundaySafe ? 'rest-day' : null),
    };
}

/**
 * Map a shift value to the Firestore override `type` field — the existing override type vocabulary. Exported
 * so the classification is unit-testable; pure (uses only isSunday and the module's value helpers).
 *
 * The base shift is NOT a parameter: a caller passing one would hand a shift where the date belongs and
 * silently lose the Sunday rule, so anything that is not an ISO date there is refused loudly instead.
 * @param {string} value     - e.g. "05:30-11:30", "SPARE", "AL", "SICK", "RD", "TRG RDW"
 * @param {string|null} date - ISO date string "YYYY-MM-DD" — used to detect Sunday
 * @returns {string}  override type
 */
export function shiftValueToOverrideType(value, date = null) {
    if (date !== null && !/^\d{4}-\d{2}-\d{2}$/.test(String(date))) {
        throw new TypeError(`shiftValueToOverrideType: "${date}" is not an ISO date — the base shift is no longer an argument`);
    }
    // Layer 4 of the Sunday rule — the transformation is `sundaySafeValue` (override-utils.js).
    // A value it rewrites to RD becomes a correction rather than the type it claimed to be.
    const isSun = date !== null && isSunday(date);
    if (isSun) {
        const safe = sundaySafeValue(value);
        if (safe === 'RD' && value !== 'RD') return 'correction';
        // A timed Other day is Sunday work at its times, which is rest-day working like any Sunday
        // time — never an `other` record on a Sunday (6 Nov 2026 review).
        value = safe;
    }
    if (value === 'AL')    return 'annual_leave';
    if (value === 'SICK')  return 'sick';
    if (value === 'SPARE') return 'spare_shift';
    // Training / Induction / Assessment (OTHER_DAYS.md) — flavour sentinel, optional " RDW" marker, optional
    // actual times. Checked before RD/RDW, so a 'TRG RDW' value classifies as an Other day rather than on its
    // RDW substring.
    if (isOtherValue(value)) return 'other';
    if (value === 'RD' || value === 'OFF') return 'correction';
    // Pipe-encoded RDW from AI: "RDW|14:30-22:00" — explicit flag regardless of base shift
    if (isRdwEncoded(value) || value === 'RDW') return 'rdw';
    // Sunday is always uncontracted — any shift worked on a Sunday is an RDW.
    // For all other days, only classify as RDW when the AI explicitly flagged it above.
    // Staff may swap rest/working days with permission without it being an RDW.
    if (isTimeRange(value) && isSun) return 'rdw';
    // Spare week receiving its actual allocation — semantically distinct from overtime
    return 'shift';
}

/**
 * Is this a worked-time value whose start and end are the SAME clock time?
 *
 * Equal times are the one range shape that is always wrong here: every duration helper in the app treats
 * `end <= start` as an overnight wrap, so a zero-length range is read as TWENTY-FOUR HOURS and reaches pay.
 * `end < start` is deliberately NOT caught — a genuine overnight shift is ordinary on this roster. Accepts
 * the internal `RDW|` encoding as well as a bare time.
 * @param {string} value
 * @returns {boolean}
 */
export function isZeroLengthRange(value) {
    const range = String(value).replace(/^RDW\|/, '');
    if (!isTimeRange(range)) return false;
    // Compared as minutes, so a one-digit hour on one side ("6:00-06:00") is the same clock time.
    const [from, to] = range.split('-').map(t => { const [h, m] = t.split(':'); return Number(h) * 60 + Number(m); });
    return from === to;
}
