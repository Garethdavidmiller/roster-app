// @ts-check
// admin-week-collect.js — what ONE press of the week grid's Save asks to write.
//
// It reads each staged row and says what the save would write (`toSave`), which saved records the grid has unset
// (`toDelete`), the accepted rest-day warnings (`swapAnswers`) and why a row cannot be saved (`errors`, each starting
// with the row's date). It marks a refused row with `row-error`, the refusal and the red row being one fact, and
// touches nothing else: no cache, no write. What a batch MEANS for leave is admin-al-week-save.js's, and the days
// that take no change admin-shift-rules.js's, both after this.
//
// ── THE SUNDAY ANSWERS (CLAUDE.md, layer 6) ──
// The list is `SUNDAY_FORBIDDEN_TYPES` (override-utils.js), and this cannot be a loop over it, because its four types
// get three different answers: `shift` is PROMOTED to `rdw`, `other` is refused unless it is Spare, leave and absence
// are refused. `override-utils.test.mjs` pins each type to an answer, so a fifth fails there.

import { isSunday } from './date-format.js';
import { TYPES } from './admin-shift-types.js';
import { composeOtherValue, OTHER_DAY_KINDS } from './override-utils.js';
import { composeTimedValue } from './clock-input.js';

// ── THE REST-DAY WARNING'S WORDS (owner decision) ──
// Leave picked on a day the Calendar shows as rest is saved only once the warning is accepted, and then it uses a
// leave day. ONE home for its words: the row, the preview beside Save, this module and the save's own check
// (admin-week-save-flow.js) all use them.

/** The warning's one answer, a toggle on the row. */
export const USE_A_LEAVE_DAY = 'Use a leave day';

/**
 * The warning on the row. `recorded`: the base roster has the member at work and a rest day is recorded on the day,
 * so "on the base roster" would be untrue.
 * @param {boolean} recorded @param {string} their 'their' when a manager books for somebody, else 'your'
 * @returns {string}
 */
export function restDayWarning(recorded, their) {
    return `${recorded ? 'This day is recorded as a rest day' : `This is a rest day on ${their} base roster`}. Leave here uses a leave day.`;
}

/** What an unaccepted day is waiting for; the line beside Save says it before Save does. */
export const REST_DAY_WAITING = `a rest day — select “${USE_A_LEAVE_DAY}” to record leave on it`;

/** The refusal of a day whose warning has not been accepted. @param {string} dateText @returns {string} */
export function restDayRefusal(dateText) {
    return `${dateText}: this is ${REST_DAY_WAITING}`;
}

/**
 * Why a type cannot be recorded on a SUNDAY, or '' when it can (header). Spare sits under the Other pill but is its
 * own type, and IS legal on a Sunday.
 * @param {string} type @param {string|undefined} flavour the Other pill's chosen flavour @returns {string}
 */
function sundayRefusal(type, flavour) {
    if (type === 'annual_leave') return 'annual leave cannot be recorded on a Sunday';
    if (type === 'sick') return 'absence cannot be recorded on a Sunday';
    if (type === 'other' && flavour !== 'SPARE') return 'an Other day can’t be recorded on a Sunday';
    return '';
}

/**
 * What one staged row records, or why it cannot be saved.
 * @param {HTMLElement} row @param {string} type @param {string|undefined} flavour the Other pill's chosen flavour
 * @returns {{ type: string, value: string|undefined, error?: undefined }|{ error: string }}
 */
function dayRecord(row, type, flavour) {
    const typeMeta = TYPES[type];
    if (type !== 'other' && typeMeta?.fixed) return { type, value: typeMeta.fixedValue };

    const timeIn = (/** @type {string} */ box) => /** @type {HTMLInputElement} */ (row.querySelector(box)).value;
    const start = timeIn('.day-start'), end = timeIn('.day-end');
    if (type !== 'other') {
        // ONE time rule for a timed day and an Other day's times (clock-input.js), so the two never accept different
        // clocks.
        const timed = composeTimedValue({ start, end });
        return timed.error ? { error: timed.error } : { type, value: timed.value };
    }

    // FLAVOUR[" RDW"][" HH:MM-HH:MM"]. Times are OPTIONAL: blank means the pay defaults apply (base shift on a
    // rostered day, 8h RDW on a rest day). A half-filled or malformed pair is still an error.
    // An explicit flavour choice, no silent Training default (owner decision).
    if (!flavour) return { error: `choose the type of Other day (${OTHER_DAY_KINDS})` };
    // Spare is its OWN type, with no RDW or times.
    if (flavour === 'SPARE') return { type: 'spare_shift', value: 'SPARE' };
    // A rest-day base FORCES the RDW marker, or the saved value would lie about how the day is paid.
    const composed = composeOtherValue({
        flavour, start, end,
        rdwTicked: (/** @type {HTMLInputElement|null} */ (row.querySelector('.other-rdw-cb')))?.checked,
        baseIsRd:  row.dataset.baseIsRd === '1',
    });
    return composed.error ? { error: composed.error } : { type, value: composed.value };
}

/**
 * A day whose row cannot be saved as it is, and why. `waits`: for “Use a leave day”; `unfinished`: its times, or its kind of Other day, are not
 * all there yet.
 * @typedef {{ date: string, why: string, waits?: boolean, unfinished?: boolean }} Refused
 */

/**
 * What the week grid's Save would write, from its rows.
 * @param {{ rows: Iterable<HTMLElement>|ArrayLike<HTMLElement>, memberName: string, formatDate: (iso: string) => string }} args
 *   `rows` are the grid's `.day-row`s (anything with their `dataset`, `classList` and `querySelector`)
 * @returns {{ toSave: any[], toDelete: string[], errors: string[], refused: Refused[], swapAnswers: Map<string, boolean> }}
 *   `errors` — why it cannot be saved, a sentence a day; `refused` — the same, as data
 */
export function collectWeekRows({ rows, memberName, formatDate }) {
    /** @type {any[]} */
    const toSave = [];
    /** @type {Map<string, boolean>} */
    const swapAnswers = new Map();   // date → true: accepted rest-day warnings (leave that counts)
    /** @type {any[]} */
    const toDelete = [];
    /** @type {any[]} */
    const errors = [];
    /** @type {Refused[]} */
    const refused = [];

    Array.from(rows).forEach(row => {
        if (!row.dataset.type) {
            // Pre-filled from a saved record, then deactivated: delete it.
            if (row.dataset.existingId) toDelete.push(row.dataset.existingId);
            return;
        }
        // Pre-filled and unchanged: nothing to save.
        if (row.classList.contains('prefilled-existing')) return;

        const date   = row.dataset.date || '';
        const refuse = (/** @type {Omit<Refused, 'date'>} */ r, said = `${formatDate(date)}: ${r.why}`) => { row.classList.add('row-error'); refused.push({ date, ...r }); errors.push(said); };
        const sunday = isSunday(date);
        // A worked Sunday is always RDW. The Shift pill is off on Sunday rows; promoted here too, so a legacy or
        // time-edited Sunday shift is never written as a plain shift, which the pay estimate's Sunday-overtime
        // pre-fill would miss.
        const picked = row.dataset.type === 'shift' && sunday ? 'rdw' : row.dataset.type;

        // LEAVE ON A REST DAY IS SAVED ONLY ONCE ITS WARNING IS ACCEPTED (owner decision). Accepted, it is written as
        // counting (`swapped`); unaccepted, the save is refused and names it.
        const isLeave = picked === 'annual_leave', accepted = isLeave && row.dataset.alSwap === 'yes';
        if (isLeave && row.dataset.alSwapAsk === '1' && !accepted) return refuse({ why: REST_DAY_WAITING, waits: true }, restDayRefusal(formatDate(date)));
        if (accepted) swapAnswers.set(date, true);

        const flavour = (/** @type {HTMLElement|null} */ (row.querySelector('.other-flavour-btn.active')))?.dataset.flavour;
        const notOnSunday = sunday ? sundayRefusal(picked, flavour) : '';
        if (notOnSunday) return refuse({ why: notOnSunday });
        const day = dayRecord(row, picked, flavour);
        if (day.error !== undefined) {
            // Still being typed, or its kind not chosen: not the same as two times that cannot be right.
            const halfTyped = ['.day-start', '.day-end'].some(box => (/** @type {HTMLInputElement|null} */ (row.querySelector(box))?.value ?? '').length < 5);
            return refuse({ why: day.error, unfinished: halfTyped || (picked === 'other' && !flavour) });
        }

        // `swapped` is a WRITE INSTRUCTION, not a field: admin-overrides.js strips it, as the rules' `hasOnly()`
        // would refuse it. No `existingId`: the save re-reads the day's record as it writes (`executeSave`).
        toSave.push({ memberName, date, type: day.type, value: day.value, ...(accepted ? { swapped: true } : {}) });
    });

    return { toSave, toDelete, errors, refused, swapAnswers };
}
