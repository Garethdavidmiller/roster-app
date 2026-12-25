// @ts-check
/**
 * roster-cell-rules.js — what a parsed roster cell MEANS as an override.
 *
 * Owns: the per-cell guards (`normaliseCellValue`), the value-to-override-type mapping (`shiftValueToOverrideType`),
 *   the `RDW|` / `UNKNOWN|` review encodings every import module reads, and what a review row's key names (`cellOf`).
 * Does NOT own: the parse, the review states, the renderer, or any write.
 * Read first: `.claude/rules/roster-import.md` — the import's whole contract.
 *
 * ── WHY IT IS ITS OWN MODULE ── The review's state machine and the in-place entry control both need these. They cannot
 * live in `override-utils.js`, which roster-data.js imports while they need its `isChristmasRD` (a cycle
 * `import-graph.test.mjs` refuses), nor in the entry control, or the state machine would import the widget.
 *
 * ── THE GUARDS ARE NOT OPTIONAL ── Every path that produces a value for the review — the parsed cell, a picked
 * reading, an entered shift — goes through `normaliseCellValue`. A second copy would eventually let one of them write a
 * Sunday AL, the one thing the seven-layer Sunday rule exists to prevent.
 */

import { isChristmasRD } from './roster-data.js';
import { isSunday, parseISODate } from './date-format.js';
import { RDW_PREFIX, sundaySafeValue, isOtherValue, isTimeRange } from './override-utils.js';

// ── THE TWO REVIEW-ONLY ENCODINGS ── Here, because roster-alignment.js and roster-review-states.js can both import
// this module without a cycle.

export { RDW_PREFIX } from './override-utils.js';   // declared beside its writer, `manualCellValue`
export const isRdwEncoded   = /** @param {unknown} v */ v => typeof v === 'string' && v.startsWith(RDW_PREFIX);
/** The value without its RDW marker; one that carries none is itself. */
export const stripRdw       = /** @param {any} v */ v => (isRdwEncoded(v) ? v.slice(RDW_PREFIX.length) : v);

/** UNKNOWN|<raw> — a value the server's `normaliseShift` could not recognise as a shift. Shown as an UNREADABLE cell so
 *  a garbled real shift isn't silently dropped; never written to Firestore (roster-review-states.js, rule 3). */
export const UNKNOWN_PREFIX   = 'UNKNOWN|';
export const isUnknownEncoded = /** @param {unknown} v */ v => typeof v === 'string' && v.startsWith(UNKNOWN_PREFIX);
export const stripUnknown     = /** @param {any} v */ v => v.slice(UNKNOWN_PREFIX.length);

// ── SMALL READINGS EVERY IMPORT MODULE MAKES, WRITTEN ONCE ── The two time tests live in override-utils.js, beside the
// display ladder that asks them too.
export { isTimeRange, findTimeRange } from './override-utils.js';

/** A bilingual roster's `OFF` is a rest day like `RD`: the form every comparison of a rest day uses.
 *  @param {string} v @returns {string} */
export const normRest = v => (v === 'OFF' ? 'RD' : v);

/** What a review row's key, `member|YYYY-MM-DD`, names: the date is its tail.
 *  @param {string} key @returns {{ memberName: string, date: string }} */
export const cellOf = key => ({ memberName: key.slice(0, key.lastIndexOf('|')), date: key.slice(key.lastIndexOf('|') + 1) });

/**
 * Normalise one cell value into the pair the review table compares and saves.
 *
 * THE GUARDS:
 *  · SUNDAY (CLAUDE.md): non-contracted for every grade, so AL, Absent or an Other-family day with no times becomes RD,
 *    matches the rest-day base, and is never written. An Other day WITH times is somebody working those hours, and keeps
 *    them as a worked Sunday (`sundaySafeValue`); a worked Sunday TIME is untouched. Both become RDW downstream.
 *  · BASE REST DAY (owner decision): full-pay absence applies only to days the member was rostered to WORK — the
 *    overpay guard for blanket Mon–Fri "OD" markings.
 *    ANNUAL LEAVE IS NOT GUARDED HERE (owner decision): "If an original roster upload has an annual leave on a rest day
 *    then that should be treated as annual leave." It passes as AL, and the save records it as leave that counts
 *    (roster-import-save.js). Only on 25 and 26 December is it still turned into a rest day: the app's Christmas leave
 *    decides those.
 *  · CHRISTMAS DAY AND BOXING DAY ARE NEVER SPARE DAYS (owner decision), even in a spare week: `RD`, reported as
 *    `christmas-spare`, and the review shows it and writes nothing (`computeCellStates`).
 *  · NOR ARE THEY EVER OTHER DAYS (owner decision: "There cannot be training or meeting on December 25th or 26th"):
 *    `RD`, reported as `christmas-other`. Times or not: turning one into worked hours is a judgement left to the admin.
 *
 * `display` keeps the "RDW|" marker while `value` is stripped: the stripped form compares correctly against stored
 * plain-time docs (so re-imports don't churn), while the marked form is what gets SAVED; without it a weekday
 * rest-day-worked import writes {type:'shift'} and the overtime is lost from the calendar badge and paycalc's RDW
 * pre-fill.
 *
 * @param {string} rawShift  parsed value, possibly "RDW|HH:MM-HH:MM"
 * @param {string} baseShift the member's base roster value for that date
 * @param {string} date      "YYYY-MM-DD"
 * @returns {{ value: string, display: string, guarded: 'sunday'|'sunday-other'|'rest-day'|'christmas-spare'|'christmas-other'|null }}
 *
 * `guarded` NAMES THE GUARD THAT CHANGED THE VALUE, so the review can say so: without it the classifier compares the
 * RESULT against the base, finds `RD === RD`, and calls the cell a MATCH. Returned here rather than derived again at
 * the call site. Sunday runs before the rest-day guard and leaves it nothing to act on. The two Christmas guards win
 * over Sunday: on a Sunday 25 or 26 December they are the reason.
 */
export function normaliseCellValue(rawShift, baseShift, date) {
    const parsedValue = stripRdw(rawShift);
    const isSun       = isSunday(date);
    const sundaySafe0 = isSun ? sundaySafeValue(parsedValue) : parsedValue;
    // Whatever the weekday: Sunday's guard lets a Spare turn through (owner decision; christmas-leave.js, rule 1).
    const christmasSpare = sundaySafe0 === 'SPARE' && isChristmasRD(parseISODate(date));
    // Judged from what the roster PRINTED: on a Sunday 25 or 26 December (Boxing Day 2027, Christmas Day 2033) the
    // Sunday guard has already turned a timed Training day into plain hours, which would then be recorded as worked.
    const christmasOther = isOtherValue(parsedValue) && isChristmasRD(parseISODate(date));
    const sundaySafe  = (christmasSpare || christmasOther) ? 'RD' : sundaySafe0;
    const restSafe = ((normRest(sundaySafe) === 'SICK' || (normRest(sundaySafe) === 'AL' && isChristmasRD(parseISODate(date))))
        && normRest(baseShift) === 'RD') ? 'RD' : sundaySafe;
    // The Sunday guard REFUSED the value only where it made it a rest day. A timed Other day it turns into Sunday work
    // is recorded (`sundaySafeValue`), so a row saying nothing is recorded would be untrue.
    const sundayGuarded = !christmasSpare && !christmasOther && sundaySafe !== parsedValue && sundaySafe === 'RD';
    // A TRAINING OR MEETING DAY ON A SUNDAY IS ITS OWN REASON (owner decision: "You can't have training or a meeting on
    // a Sunday"). Leave or an absence there means the member is not at work, so `RD` is the answer; an Other day there
    // is a roster that cannot be right, so nothing is recorded at all: `computeCellStates` holds the row.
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
 * Map a shift value to the override `type` field.
 *
 * The base shift is NOT a parameter: a caller passing one where the date belongs would silently lose the Sunday rule,
 * so anything that is not an ISO date there is refused loudly.
 * @param {string} value     - e.g. "05:30-11:30", "SPARE", "AL", "SICK", "RD", "TRG RDW"
 * @param {string|null} date - ISO "YYYY-MM-DD", which decides Sunday
 * @returns {string}  override type
 */
export function shiftValueToOverrideType(value, date = null) {
    if (date !== null && !/^\d{4}-\d{2}-\d{2}$/.test(String(date))) {
        throw new TypeError(`shiftValueToOverrideType: "${date}" is not an ISO date — the base shift is no longer an argument`);
    }
    // Layer 4 of the Sunday rule: the transformation is `sundaySafeValue` (override-utils.js). A value it rewrites to
    // RD becomes a correction rather than the type it claimed to be.
    const isSun = date !== null && isSunday(date);
    if (isSun) {
        const safe = sundaySafeValue(value);
        if (safe === 'RD' && value !== 'RD') return 'correction';
        // A timed Other day is Sunday work at its times: rest-day working, never an `other` record on a Sunday.
        value = safe;
    }
    if (value === 'AL')    return 'annual_leave';
    if (value === 'SICK')  return 'sick';
    if (value === 'SPARE') return 'spare_shift';
    // Before RD/RDW, so 'TRG RDW' classifies as an Other day rather than on its RDW substring (OTHER_DAYS.md).
    if (isOtherValue(value)) return 'other';
    if (value === 'RD' || value === 'OFF') return 'correction';
    // RDW is an explicit flag, regardless of base shift
    if (isRdwEncoded(value) || value === 'RDW') return 'rdw';
    // Any shift worked on a Sunday is RDW (uncontracted). Every other day is RDW only when flagged above: staff may
    // swap rest and working days with permission without it being RDW.
    if (isTimeRange(value) && isSun) return 'rdw';
    // Includes a spare week receiving its actual allocation, which is not overtime
    return 'shift';
}

/**
 * Is this a worked-time value whose start and end are the SAME clock time? Always wrong here: every duration helper
 * treats `end <= start` as an overnight wrap, so it reads as TWENTY-FOUR HOURS and reaches pay. `end < start` is
 * deliberately NOT caught: a genuine overnight shift is ordinary. Accepts the `RDW|` encoding as well as a bare time.
 * @param {string} value
 * @returns {boolean}
 */
export function isZeroLengthRange(value) {
    /** @type {string} */ const range = stripRdw(String(value));
    if (!isTimeRange(range)) return false;
    // As minutes, so a one-digit hour on one side ("6:00-06:00") is the same clock time.
    const [from, to] = range.split('-').map(t => { const [h, m] = t.split(':'); return Number(h) * 60 + Number(m); });
    return from === to;
}
