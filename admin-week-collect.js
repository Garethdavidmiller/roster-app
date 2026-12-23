// @ts-check
// admin-week-collect.js — what ONE press of the week grid's Save asks to write.
//
// ── WHY A MODULE ───────────────────────────────────────────────────────────────────────────────
//
// A function that takes the rows and returns the batch, outside the Save click handler's session guard, login
// overlay and Firestore client, so the Sunday promotion, the rest-day warning's refusal and the Other grammar
// are tested by importing them.
//
// ── WHAT IT DOES AND DOES NOT DO ───────────────────────────────────────────────────────────────
//
// It reads each staged row and says what the save would write (`toSave`), which saved records the grid has
// unset (`toDelete`), the accepted rest-day warnings (`swapAnswers`) and why a row cannot be saved (`errors`,
// each starting with the row's date). It marks a refused row with `row-error`, because the refusal and the
// red row are one fact — and that is ALL it touches: no read of the cache, no write. What a batch then MEANS
// for annual leave is `admin-al-week-save.js`'s, and the days that take no change at all
// `admin-shift-rules.js`'s, both after this.
//
// ── THE SUNDAY ANSWERS (CLAUDE.md, layer 6) ───────────────────────────────────────────────────
//
// `SUNDAY_FORBIDDEN_TYPES` (override-utils.js) is the list, and this cannot be a loop over it, because its
// four types get three different answers: `shift` is PROMOTED to `rdw`, `other` is refused unless it is
// Spare, leave and absence are refused. `override-utils.test.mjs` pins each type to an answer.

import { isSunday } from './date-format.js';
import { TYPES } from './admin-shift-types.js';
import { composeOtherValue, OTHER_DAY_KINDS } from './override-utils.js';
import { composeTimedValue } from './clock-input.js';

// ── THE REST-DAY WARNING'S WORDS (owner decision) ─────────────────────────────────────────────────
// Leave picked on a day the Calendar shows as rest is saved only once the warning is accepted, and then
// it uses a leave day. ONE home for its words: the row draws them (admin-week-editor.js), the preview
// beside Save says what a day waits for (admin-day-change.js), and this module and the save's own check
// (admin-week-save-flow.js) refuse a day with them.

/** The warning's one answer — a toggle on the row. */
export const USE_A_LEAVE_DAY = 'Use a leave day';

/**
 * The warning on the row. `recorded`: the base roster has the member at work and a rest day is
 * recorded on the day, so "on the base roster" would be untrue.
 * @param {boolean} recorded @param {string} their 'their' when a manager books for somebody, else 'your'
 * @returns {string}
 */
export function restDayWarning(recorded, their) {
    return `${recorded ? 'This day is recorded as a rest day' : `This is a rest day on ${their} base roster`}. Leave here uses a leave day.`;
}

/** What a day whose warning has not been accepted is waiting for — the line beside Save says it before Save does. */
export const REST_DAY_WAITING = `a rest day — select “${USE_A_LEAVE_DAY}” to record leave on it`;

/** The refusal, for a day whose warning has not been accepted. @param {string} dateText @returns {string} */
export function restDayRefusal(dateText) {
    return `${dateText}: this is ${REST_DAY_WAITING}`;
}

/**
 * Why a type cannot be recorded on a SUNDAY, or '' when it can — the list is `SUNDAY_FORBIDDEN_TYPES`
 * (override-utils.js). A bespoke copy on purpose: each of the four types gets a DIFFERENT answer here, so this
 * cannot be a loop over the declaration. `override-utils.test.mjs` runs every type on that list through this save
 * on a Sunday, so a fifth forbidden type fails there rather than being silently written by this path.
 * Spare sits under the Other pill but is its own type, and IS legal on a Sunday.
 * @param {string} type @param {string|undefined} flavour the Other pill's chosen flavour @returns {string}
 */
function sundayRefusal(type, flavour) {
    // Sundays are uncontracted — leave and absence cannot be saved on one, regardless of how it was set.
    if (type === 'annual_leave') return 'annual leave cannot be recorded on a Sunday';
    if (type === 'sick') return 'absence cannot be recorded on a Sunday';
    if (type === 'other' && flavour !== 'SPARE') return 'an Other day cannot be recorded on a Sunday';
    return '';
}

/**
 * What one staged row records: its type and value, or why it cannot be saved.
 * @param {HTMLElement} row @param {string} type @param {string|undefined} flavour the Other pill's chosen flavour
 * @returns {{ type: string, value: string|undefined, error?: undefined }|{ error: string }}
 */
function dayRecord(row, type, flavour) {
    const typeMeta = TYPES[type];
    if (type !== 'other' && typeMeta?.fixed) return { type, value: typeMeta.fixedValue };

    const timeIn = (/** @type {string} */ box) => /** @type {HTMLInputElement} */ (row.querySelector(box)).value;
    const start = timeIn('.day-start'), end = timeIn('.day-end');
    if (type !== 'other') {
        // ONE time rule for a timed day and an Other day's times (`composeTimedValue`, clock-input.js,
        // whose `timePairError` `composeOtherValue` shares), so the two never accept different clocks.
        const timed = composeTimedValue({ start, end });
        return timed.error ? { error: timed.error } : { type, value: timed.value };
    }

    // Compose the Other-family grammar from the row's sub-controls:
    // FLAVOUR[" RDW"][" HH:MM-HH:MM"]. Times are OPTIONAL — blank means the pay
    // defaults apply (base shift on a rostered day, 8h RDW on an Other rest-day) —
    // but a half-filled or malformed pair is still an error.
    // An explicit flavour choice — no silent Training default (owner decision).
    if (!flavour) return { error: `choose the type of Other day (${OTHER_DAY_KINDS})` };
    // Spare is its OWN type — a standby placeholder, no RDW or times: written as spare_shift.
    if (flavour === 'SPARE') return { type: 'spare_shift', value: 'SPARE' };
    // composeOtherValue is the grammar's WRITER, beside its reader parseOtherValue. A rest-day
    // base FORCES the RDW marker, or the saved value would lie about how the day is paid.
    const composed = composeOtherValue({
        flavour, start, end,
        rdwTicked: (/** @type {HTMLInputElement|null} */ (row.querySelector('.other-rdw-cb')))?.checked,
        baseIsRd:  row.dataset.baseIsRd === '1',
    });
    return composed.error ? { error: composed.error } : { type, value: composed.value };
}

/**
 * What the week grid's Save would write, from its rows.
 * @param {{ rows: Iterable<HTMLElement>|ArrayLike<HTMLElement>, memberName: string, formatDate: (iso: string) => string }} args
 *   `rows` are the grid's `.day-row`s (anything with their `dataset`, `classList` and `querySelector`)
 * @returns {{ toSave: any[], toDelete: string[], errors: string[], swapAnswers: Map<string, boolean> }}
 */
export function collectWeekRows({ rows, memberName, formatDate }) {
    /** @type {any[]} */
    const toSave = [];
    /** @type {Map<string, boolean>} */
    const swapAnswers = new Map();   // date → true: this save's accepted rest-day warnings (leave that counts)
    /** @type {any[]} */
    const toDelete = [];
    /** @type {any[]} */
    const errors = [];

    Array.from(rows).forEach(row => {
        if (!row.dataset.type) {
            // Row was pre-filled with an existing override but user deactivated it → delete.
            if (row.dataset.existingId) toDelete.push(row.dataset.existingId);
            return;
        }
        // Pre-filled rows the user hasn't changed don't need re-saving.
        if (row.classList.contains('prefilled-existing')) return;

        const refuse = (/** @type {string} */ why) => { row.classList.add('row-error'); errors.push(why); };
        const date   = row.dataset.date || '';
        const sunday = isSunday(date);
        // A worked Sunday is always RDW, never a plain shift (Sundays are uncontracted). The Shift pill is
        // disabled on Sunday rows, but promote defensively here too — matching the roster-upload path — so a
        // legacy or time-edited Sunday shift is never written as a plain shift (an ordinary badge, missed by
        // the pay estimate's Sunday-OT pre-fill).
        const picked = row.dataset.type === 'shift' && sunday ? 'rdw' : row.dataset.type;

        // ── LEAVE ON A REST DAY IS SAVED ONLY ONCE ITS WARNING IS ACCEPTED (owner decision) ──────────
        // The row warns that leave on a day the Calendar shows as rest uses a leave day; accepted, it is
        // written as counting (`swapped`, below). Unaccepted, this refuses the day and names it.
        const isLeave = picked === 'annual_leave', accepted = isLeave && row.dataset.alSwap === 'yes';
        if (isLeave && row.dataset.alSwapAsk === '1' && !accepted) return refuse(restDayRefusal(formatDate(date)));
        if (accepted) swapAnswers.set(date, true);

        const flavour = (/** @type {HTMLElement|null} */ (row.querySelector('.other-flavour-btn.active')))?.dataset.flavour;
        const notOnSunday = sunday ? sundayRefusal(picked, flavour) : '';
        const day = notOnSunday ? { error: notOnSunday } : dayRecord(row, picked, flavour);
        if (day.error !== undefined) return refuse(`${formatDate(date)}: ${day.error}`);

        // `swapped` is a WRITE INSTRUCTION, not a field — admin-overrides.js strips it before the
        // Firestore set, because `hasOnly()` in the rules would refuse a document carrying it. No `note` (the
        // writer fills the empty one the rules require, `buildOverrideWrite`) and no `existingId`: the save
        // re-reads the day's record at the moment it writes (`executeSave`), so a copy taken here was never read.
        toSave.push({ memberName, date, type: day.type, value: day.value, ...(accepted ? { swapped: true } : {}) });
    });

    return { toSave, toDelete, errors, swapAnswers };
}
