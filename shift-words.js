// @ts-check
/**
 * shift-words.js — the WORDS for a day: what the tooltip, the accessible name, the day panel and Team Week View say for
 * a shift value. PURE, so it loads in a Node test, and one ladder: two copies would disagree about the same value,
 * which reads as two different days.
 */

import { getShiftKind, SHIFT_KIND_LABELS, shiftBadgeParts } from './roster-data.js';
import { parseOtherValue, OTHER_FLAVOURS } from './override-utils.js';
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

/**
 * The full words for a shift value: the shift a member is working, or the base-roster shift an override replaced.
 *
 * `alwaysTime` is what the base-roster line passes. A member with a `permanentShift` gets "Early shift" with no time,
 * because their badge never varies, but the base line answers "what was I rostered for?", where the time IS the answer.
 * @param {string} shift    the shift value (base or effective)
 * @param {Partial<TeamMember>}    member   `permanentShift` decides whether the time is implied
 * @param {boolean} derivedRdw  an Other day the override ladder derived as rest-day-worked
 * @param {boolean} [alwaysTime] state the time even when `permanentShift` would imply it
 * @returns {string}
 */
export function shiftWords(shift, member, derivedRdw, alwaysTime = false) {
    // An empty value is a rest day, as `shiftBadgeParts` reads it.
    if (!shift || shift === 'RD' || shift === 'OFF') return 'Rest day';
    if (shift === 'SPARE') return 'Spare day';
    if (shift === 'AL')    return 'Annual Leave';
    if (shift === 'SICK')  return 'Absent';
    if (shift === 'RDW')   return 'Rest Day Working';
    const other = parseOtherValue(shift);
    if (other) {
        return OTHER_FLAVOURS[other.flavour].full
            + ((other.rdw || derivedRdw) ? ' — Rest Day Working' : '')
            + (other.time ? ` ${other.time}` : '');
    }
    // A VALUE THE APP ITSELF CANNOT READ IS NOT A LATE SHIFT, which is what `getShiftKind` calls everything not early
    // or night. Asked of `shiftBadgeParts`, the one authority on what a value IS. The raw value is kept: a real roster
    // says "SEE MANAGER", which a member can act on.
    if (shiftBadgeParts(shift).cls === 'badge-unknown') return `Not recognised: ${shift}`;
    return SHIFT_KIND_LABELS[getShiftKind(shift, member)]
        + ((member.permanentShift && !alwaysTime) ? '' : ` ${shift}`);
}

/**
 * WHAT THE DAY'S KIND MEANS, in one sentence under the shift, for the three kinds whose name alone does not say it: a
 * Spare day, Rest Day Working and an Other day. Neutral, because the panel shows a colleague's day too.
 * @param {string} shift  the effective value
 * @param {boolean} derivedRdw  an Other day the override ladder derived as rest-day-worked
 * @returns {string}  the sentence, or '' for a kind that needs none
 */
export function shiftExplanation(shift, derivedRdw) {
    if (shift === 'SPARE') return 'On standby: the shift to work is given nearer the day.';
    if (shift === 'RDW')   return 'A rest day worked as extra, paid as overtime.';
    const other = parseOtherValue(shift);
    if (!other) return '';
    // An Other day pays as the day underneath (OTHER_DAYS.md).
    return (other.rdw || derivedRdw)
        ? 'Training, a meeting or another duty on a rest day, paid as Rest Day Working.'
        : 'Training, a meeting or another duty in place of the usual turn, paid as that turn would be.';
}

/**
 * THE SHIFT LINE, SPLIT SO A TIME CANNOT BREAK IN HALF: a narrow day panel breaks at the hyphen INSIDE the value,
 * "Early shift 07:00-" above "16:00". Only the final `HH:MM-HH:MM` is atomic; the words keep any Other clause.
 * @param {string} text a rendered shift line from `shiftWords` (+ any RDW time the caller appended)
 * @returns {{ words: string, time: string }} `time` is '' when the line carries none
 */
export function splitShiftLine(text) {
    const m = /\s(\d{1,2}:\d{2}-\d{1,2}:\d{2})$/.exec(text || '');
    return m ? { words: (text || '').slice(0, m.index), time: m[1] } : { words: text || '', time: '' };
}

/**
 * WHAT A COVER WEEK IS, after its own lead-in ("A cover week: …"): one sentence for every surface that explains a cover
 * week's spare day (the Links Selector, New CEA Link and the Glossary), so they cannot drift into two explanations. New CEA
 * Link's "How it works" says it at more length, once (newlink-render.js).
 */
export const COVER_WEEK_WORDS = 'four shifts between Monday and Saturday, set nearer the time, to cover leave and absence.';

/** What a Sunday shift is, said wherever the Links Selector or New CEA Link draws one. */
export const SUNDAY_OVERTIME_WORDS = 'Sunday shifts are overtime.';

/** Leave on a Christmas day that is never counted: the day cell, its panel, Team Week View and the Links Selector. */
export const CHRISTMAS_LEAVE_WORDS = 'Annual Leave (Christmas, not counted)';
