'use strict';

/**
 * functions/cell-day-rules.js — what a roster cell MEANS, given which day of the week it sits in.
 * Requires nothing: no Firebase, no HTTP, no clock.
 * Read first: `.claude/rules/roster-import.md` — the import's whole contract.
 *
 * ── ONE DAY RULE ──
 * An EMPTY cell on a Sunday, the uncontracted column, is how the sheet says "not working"; on any other day it
 * is a cell nobody read. A per-cell normaliser cannot know its column, so the rule is one function here
 * (`blankCellMeaning`) and its two call sites in `buildSafeEntries` (a day whose header the model never listed,
 * and a header listed with nothing in it) cannot disagree.
 *
 * ── NOT AVAILABLE ──
 * `NA` / `N/A` and `NS` are A REST DAY, ON EVERY DAY, Sundays included (owner decision: "NA and NS should be
 * treated as rest days on the roster uploader"), so `normaliseShift` records both as it does `SN`. Their
 * RECOGNISERS stay here because the Sunday scan repair (`roster-sunday-repair.js`) also asks them, of the
 * printed code before anything has normalised it: one list, so the two cannot disagree about a spelling.
 */

/** The token the prompt returns for a cell with no text in it. */
const BLANK_CELL_TOKEN = 'BLANK';

/**
 * The dashes printed or echoed for an empty cell — hyphen, en dash or em dash, ALONE in the cell. A word
 * processor turns a typed hyphen into an en dash, so the three are one answer. `--`, or a dash beside anything
 * else, is text.
 */
const LONE_DASHES = Object.freeze(['-', '–', '—']);

/**
 * Every word a model writes for an EMPTY cell, in upper case. ONE list for every read of a cell: a row read that
 * did not know "-" would make an empty Sunday an unreadable claim, and the Sunday repair would move a correctly
 * read week a day right. The PDF grid asks the same of what is PRINTED (`printsNothing`).
 */
const BLANK_READINGS = Object.freeze(['', BLANK_CELL_TOKEN, 'EMPTY', ...LONE_DASHES]);

/** The ways a roster writes "not available" — a rest day. `N/A` is a spelling of `NA`. */
const NOT_AVAILABLE_TOKENS = new Set(['NA', 'N/A']);

/** The Sunday code, "not available on a Sunday": not a spelling of `NA`, and a rest day on any day it is written. */
const NOT_AVAILABLE_SUNDAY_TOKENS = new Set(['NS']);

/** Sunday's index in a Sunday-first week. */
const SUNDAY = 0;

/**
 * Does this reading say the cell was EMPTY — no answer at all, or one of `BLANK_READINGS`?
 * @param {unknown} raw
 * @returns {boolean}
 */
function isBlankReading(raw) {
    if (raw === undefined || raw === null) return true;
    return BLANK_READINGS.includes(String(raw).trim().toUpperCase());
}

/** Is this a lone dash (`LONE_DASHES`), and nothing else? @param {unknown} raw @returns {boolean} */
function isLoneDash(raw) {
    return LONE_DASHES.includes(String(raw ?? '').trim());
}

/**
 * Did the reader say it saw NOTHING in the cell, not even a dash? Where a Sunday scan is weighed against the PDF
 * grid (`settleDisputedSundays`), only this is contradicted by an occupied cell. A scan that wrote a dash was
 * answering about a mark, and the grid reads a lone dash as empty, so an occupied cell beside it is two readings
 * disagreeing about what is printed: a question for the review, not a vote either way.
 * @param {unknown} raw
 * @returns {boolean}
 */
function isPhysicallyBlank(raw) {
    return isBlankReading(raw) && !isLoneDash(raw);
}

/**
 * Does the PDF PRINT nothing in this cell — no text, or only a lone dash? Asked of a cell's printed text, never
 * of a model's reading. Were a dash counted as occupied, a dash-printed Sunday the model read as a shift could
 * never be refused, and the import would write it as a worked Sunday, pre-ticked.
 * @param {unknown} text
 * @returns {boolean}
 */
function printsNothing(text) {
    const s = String(text ?? '').trim();
    return s === '' || isLoneDash(s);
}

/** Is the whole cell one of these tokens, `.` and `/` ignored (`N.A.` is `NA`)? A cell that still does not match
 *  goes to review as unreadable, the safe failure.
 *  @param {unknown} raw @param {Set<string>} tokens */
function isWholeCell(raw, tokens) {
    if (raw === undefined || raw === null) return false;
    const s = String(raw).trim().toUpperCase();
    return tokens.has(s) || tokens.has(s.replace(/[./]/g, ''));
}

/**
 * Is this cell `NA` / `N/A` — not available? The WHOLE cell, never a substring: `NAT` and `ANA` are not this.
 * @param {unknown} raw
 * @returns {boolean}
 */
function isNotAvailable(raw) { return isWholeCell(raw, NOT_AVAILABLE_TOKENS); }

/**
 * Is this cell `NS` — not available on a Sunday?
 * @param {unknown} raw
 * @returns {boolean}
 */
function isNotAvailableSunday(raw) { return isWholeCell(raw, NOT_AVAILABLE_SUNDAY_TOKENS); }

/**
 * What an EMPTY cell means on this day.
 * @param {number} dayIndex  0 = Sunday
 * @param {string} dayLabel  for the reviewer's message
 * @returns {string} a shift value, or an `UNKNOWN|…` sentinel for the review UI
 */
function blankCellMeaning(dayIndex, dayLabel) {
    return dayIndex === SUNDAY
        ? 'RD'
        : `UNKNOWN|no ${dayLabel || 'day'} cell was read — check the PDF`;
}

/** A rest, leave, spare or absence code standing as a word of its own after a time — every code `normaliseShift` reads
 * alone, dotted or slashed the same ways — or a plain word saying the shift was not worked ("CANCELLED", "HOLIDAY"), a
 * code spelled out included ("REST DAY", "MATERNITY").
 * Only a letter or a digit joins a code to its neighbour: "/SC" and "*SC*" are the code, "GER", "CEA BL 4" and "D123"
 * are not. */
const NAMES_A_STATUS = /(?<![A-Z0-9])(?:A[./]?L|R[./]?D|S[./]?P|S[./]?N|S[./]?C|O[./]?D|H[./]?A|M[./]?L|C[./]?L|N[./]?[AS]|OFF|SPARE|SICK(?:NESS)?|ABSEN(?:T|CE)|LEAVE|HOL(?:S|IDAYS?)?|CANC(?:ELLED)?|NOT|UNAVAILABLE|UNPAID|REST|LIEU|TOIL|HOSPITAL|MATERNITY|PATERNITY|COMPASSIONATE|BEREAVEMENT)(?![A-Z0-9])/;

/** What may stand beside a printed rest day and change nothing: a duty code ("CEA 3", "CEA BL 4", "SUP 1", "D123",
 *  "Dispatch"), the depot code, or a bank holiday. Never a clock time: a duty number is three digits at most. */
const BESIDE_A_REST_DAY = /(?<![A-Z0-9])(?:(?:CEA|CES|SUP)(?: BL)?(?: \d{1,3})?|D\d{1,3}|DISPATCH|GER|BANK HOLIDAY|BH)(?![A-Z0-9])/g;

/**
 * Is this cell a printed rest day with nothing beside it but what `BESIDE_A_REST_DAY` allows? The grid reads a cell WHOLE,
 * its duty line included, so a rest day with a code under it reached the review as "couldn't read". One RD or OFF, once:
 * anything else in the cell, a second RD included (two rows read as one print that), is still a question.
 * @param {string} s the cell, upper-cased @returns {boolean}
 */
function isRestDayWithDuty(s) {
    const rest = s.replace(/\bR[./]D\b\.?/g, 'RD').replace(/\s+/g, ' ').replace(BESIDE_A_REST_DAY, ' ').trim();
    return rest === 'RD' || rest === 'OFF';
}

/** The week's day names, Sunday first — indexed like `dates` and every cell row in the import. */
const DAY_LABELS = Object.freeze(['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']);

/**
 * A model reply's values keyed by the first three letters of each key, lower-cased, the first key for a day
 * winning, so a "Sunday" key beside a "Sun" header still reads the cell.
 * @param {Record<string, unknown>} reply
 * @returns {Record<string, unknown>}
 */
function valuesByDayKey(reply) {
    /** @type {Record<string, unknown>} */
    const byDay = {};
    for (const k of Object.keys(reply)) {
        const kk = String(k).trim().toLowerCase().slice(0, 3);
        if (!(kk in byDay)) byDay[kk] = reply[k];
    }
    return byDay;
}

module.exports = {
    NAMES_A_STATUS,
    isRestDayWithDuty,
    DAY_LABELS,
    valuesByDayKey,
    BLANK_CELL_TOKEN,
    BLANK_READINGS,
    NOT_AVAILABLE_TOKENS,
    NOT_AVAILABLE_SUNDAY_TOKENS,
    SUNDAY,
    isBlankReading,
    isLoneDash,
    isPhysicallyBlank,
    printsNothing,
    isNotAvailable,
    isNotAvailableSunday,
    blankCellMeaning,
};
