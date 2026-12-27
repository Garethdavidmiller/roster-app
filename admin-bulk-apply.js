// @ts-check
/**
 * admin-bulk-apply.js — WHAT THE WEEK CARD'S "APPLY TO TICKED DAYS" IS WAITING FOR, as the sentence under it: '' when
 * it can act.
 *
 * Owns: when the bulk bar's Apply is greyed out, and the words that say why. Pure.
 * Does NOT own: the bar, the ticking or the applying (admin-bulk-bar.js), nor which types a Sunday refuses
 * (`SUNDAY_FORBIDDEN_TYPES`, override-utils.js), consulted here and never restated.
 *
 * Apply is greyed out until it can do something, with the reason under it — Save changes' own pattern (owner
 * decision) — including when every ticked day is a Sunday and the type is one a Sunday refuses (owner decision). THIS
 * IS NOT A LAYER OF THE SUNDAY RULE: the apply still skips a Sunday row itself (layer 2), and a week with a Sunday
 * among working days applies the rest and says so.
 *
 * OTHER DAYS APPLY LEAVES ALONE, each named in the line it leaves. Which days they are is the caller's (`leftAlone`),
 * which knows the member and their records:
 *   `rest` — Absent on a rest day (owner decision: "Skip rest days"), in the Absence card's words. `setRest` is a
 *     working day a SAVED change has set as rest, so not a rest day "on the base roster".
 *   `christmas` — Absent on Christmas Day or Boxing Day with no record making it a working day: the station is
 *     closed. Named as itself: for a member due at work, the grid's Base roster column shows those days as Christmas
 *     leave (owner decision), and "a rest day on the base roster" would contradict it.
 *   `start` — any type before the member's start date, which the Calendar never shows.
 */
import { isForbiddenOnSunday } from './override-utils.js';
import { isSunday } from './date-format.js';
/** @typedef {'' | 'rest' | 'setRest' | 'christmas' | 'start'} LeftAlone */

/**
 * @param {string[]} tickedDates the ticked rows' dates, YYYY-MM-DD
 * @param {string} type the bulk type chosen, '' when none is
 * @param {(date: string) => LeftAlone} [leftAlone] why Apply leaves a day alone, beyond the Sunday rule
 * @param {{ whose?: 'their'|'your', timesWanted?: string }} [told] whose start date it is to the reader; what the bar's two
 *   time boxes still need
 * @returns {string} '' when Apply can act; otherwise what is still missing
 */
export function bulkApplyWaitingFor(tickedDates, type, leftAlone = () => '', { whose = 'their', timesWanted = '' } = {}) {
    const n = tickedDates.length;
    if (!n) return type ? 'Tick the days to apply it to' : 'Tick at least one day and choose a type';
    if (!type) return `Choose a type for the ticked day${n > 1 ? 's' : ''}`;
    const sunday = (/** @type {string} */ d) => isForbiddenOnSunday(type) && isSunday(d);
    if (tickedDates.every(sunday)) return 'Sunday isn’t a contracted day — tick a working day';
    const why = tickedDates.filter(d => !sunday(d)).map(leftAlone);
    if (!why.every(Boolean)) return timesWanted;
    if (why.every(w => w === 'rest' || w === 'setRest')) return 'An absence isn’t recorded on a rest day — tick a working day';
    if (why.every(w => w === 'christmas')) return 'An absence isn’t recorded on Christmas Day or Boxing Day — tick a working day';
    if (why.every(w => w === 'start')) return `Nothing is recorded before ${whose} start date — tick a later day`;
    return 'None of the ticked days can take it — tick a working day';
}

/**
 * What Apply did: how many days it changed, that they are NOT SAVED, and each ticked day it left alone, with why.
 * @param {number} applied  how many days took the type
 * @param {Array<{ date: string, why: 'sunday' | 'rest' | 'setRest' | 'christmas' | 'start' }>} skipped
 * @param {(iso: string) => string} fmt
 * @param {'their'|'your'} [whose] whose start date it is to the reader
 * @returns {string}
 */
export function bulkAppliedLine(applied, skipped, fmt, whose = 'their') {
    const did = `${applied} day${applied !== 1 ? 's' : ''} set below, not saved yet.`;
    if (!skipped.length) return did;
    const of = (/** @type {string} */ w) => skipped.filter(s => s.why === w).map(s => fmt(s.date));
    const list = (/** @type {string[]} */ a) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}` : a[0]);
    const rest = of('rest'), setRest = of('setRest'), xmas = of('christmas'), start = of('start'), parts = [];
    if (of('sunday').length) parts.push('Sunday skipped (not a contracted day)');
    if (rest.length) parts.push(`${list(rest)} skipped: ${rest.length > 1 ? 'rest days' : 'a rest day'} on the base roster, so nothing is recorded`);
    if (setRest.length) parts.push(`${list(setRest)} skipped: set as ${setRest.length > 1 ? 'rest days' : 'a rest day'} by a saved change, so nothing is recorded`);
    if (xmas.length) parts.push(`${list(xmas)} skipped: the station is closed, so nothing is recorded`);
    if (start.length) parts.push(`${list(start)} skipped: before ${whose} start date, so nothing is recorded`);
    return `${did}\n${parts.join('.\n')}.`;   // a line each: together they ran to five
}
