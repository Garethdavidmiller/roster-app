// @ts-check
/**
 * admin-save-receipt.js — what a save actually did, said day by day.
 *
 * A manager's question after Save is **"did I change the days I meant to?"**, which a count cannot answer: the
 * commonest mistake is a right-shaped batch against the wrong days.
 *
 * IT NAMES THE DAYS, NOT THE RECORDS: one line per DATE, in date order, saying what that day now is. A REMOVED day
 * says so: left out, it would read as the receipt being short.
 *
 * Pure. Tests: admin-save-receipt.test.mjs.
 */

import { isChristmasClosureDate } from './christmas-leave.js';
import { parseOtherValue, OTHER_FLAVOURS, christmasDayName } from './override-utils.js';

/**
 * A day's shift in the words the receipt and the preview use: "Rest day", "Annual Leave", "06:20–14:20", "RDW
 * 09:00–17:00". The value is what the Calendar draws (`resolveDayShift`).
 * @param {string} shift @returns {string}
 */
export function dayWords(shift) {
    const dash = (/** @type {string} */ t) => t.replace(/^(\d{2}:\d{2})-(\d{2}:\d{2})$/, '$1–$2');
    if (shift === 'RD' || shift === 'OFF') return 'Rest day';
    if (shift === 'AL') return 'Annual Leave';
    if (shift === 'SICK') return 'Absent';
    if (shift === 'SPARE') return 'Spare';
    if (shift === 'RDW') return 'RDW';
    const other = parseOtherValue(shift);
    if (other) return [OTHER_FLAVOURS[other.flavour]?.full ?? other.flavour, other.rdw ? 'RDW' : '', other.time ? dash(other.time) : ''].filter(Boolean).join(' ');
    const rdw = /^RDW (\d{2}:\d{2}-\d{2}:\d{2})$/.exec(shift);
    if (rdw) return `RDW ${dash(rdw[1])}`;
    return dash(shift);
}

/**
 * What a change does to one day, before → after (owner decision: the consequence beside Save, said the same way in
 * the receipt).
 * @param {string} before @param {string} after @returns {string}
 */
export function changeWords(before, after) {
    return `${dayWords(before)} → ${dayWords(after)}`;
}

/**
 * An absence saved where the Calendar will not draw it: on a rest day, unless it replaced contracted work
 * (`isOverrideDisplaySuppressed`). It IS written, so it is not left out; the words say what the Calendar will show,
 * never "Absent". CHRISTMAS DAY AND BOXING DAY, for a member due at work, show Christmas leave, so the day is named
 * as itself.
 * @param {string} before what the day shows now @param {string} after what it shows once saved
 * @param {string} [date] ISO, for Christmas Day and Boxing Day
 * @returns {string}
 */
export function hiddenAbsenceWords(before, after, date = '') {
    if (after === 'AL' && isChristmasClosureDate(date)) {
        return `${christmasDayName(date)} — the absence is saved, but the Calendar shows Christmas leave here, not an absence`;
    }
    const shown = before === after ? dayWords(after) : changeWords(before, after);
    return `${shown}; the absence is saved, but the Calendar doesn’t show an absence on a rest day`;
}

/**
 * A staged day the save deliberately leaves alone, in words the receipt and the preview share, so they are true
 * BEFORE Save as well as after: never "was left". `kept`: the day already holds leave, which stands, and the bracket
 * says how to remove it — tap the day's AL pill again in the week grid, or Change a Shift from the leave card's
 * RANGE. CHRISTMAS DAY AND BOXING DAY are named as themselves: leave there is never counted, and "rest day" may be
 * untrue.
 * @param {string} date ISO @param {boolean} kept @param {boolean} [fromRange] said by the leave card's range
 * @returns {string}
 */
export function leftAloneWords(date, kept, fromRange = false) {
    const remove = fromRange ? 'to remove it, select AL on that day in Change a Shift' : 'to remove it, select AL on this day again';
    const xmas = isChristmasClosureDate(date) ? christmasDayName(date) : '';
    if (xmas) return kept
        ? `${xmas} — the leave already recorded here stays, and is never counted (${remove})`
        : `${xmas}, never counted: nothing to record`;
    return kept
        ? `rest day — the leave already recorded here stays (${remove})`
        : 'rest day — no leave needed, nothing to record';
}

/** What a save does to each year's leave, as the preview and the receipt say it beside other changes. @param {string} years `leaveYearWords` */
export const leaveYearsSaid = years => `Annual Leave: ${years}`;

/**
 * Build the receipt for one save.
 *
 * @param {object} args
 * @param {Array<{date: string, type: string, value: string, existingId?: string}>} args.toSave
 * @param {Array<{date?: string, value?: string}|null|undefined>} args.removed the cache rows being deleted, captured
 *   BEFORE the write; one the cache could not resolve is passed as null, not filtered out (below)
 * @param {string} args.memberName
 * @param {(dateISO: string) => string} args.formatDate
 * @param {(entry: {type: string, value: string}) => string} args.describe what a day now is, in the app's words,
 *   which live with the type table
 * @param {string[]} [args.skipped] dates STAGED and deliberately not written: named in the lines, never counted
 * @param {boolean} [args.fromRange] the leave card's range wrote it (`leftAloneWords`)
 * @param {Map<string, string>} [args.changes] date → before → after (`changeWords`); a day with none is described by
 *   `describe`
 * @param {string[]} [args.keptLeave] the SUBSET of `skipped` that still holds leave after the save
 * @param {string} [args.years] what it does to each year's leave, or '' (`leaveYearWords`): on the summary, which the bar at the foot repeats
 * @returns {{ summary: string, lines: string[] }} `lines`: one per day, in date order
 */
export function buildSaveReceipt({ toSave, removed, memberName, formatDate, describe, skipped = [],
                                   keptLeave = [], changes = new Map(), fromRange = false, years = '' }) {
    /** @type {Array<{ date: string, text: string }>} */
    const rows = [];

    toSave.forEach(e => {
        rows.push({ date: e.date, text: `${formatDate(e.date)} — ${changes.get(e.date) ?? describe(e)}` });
    });
    removed.forEach(r => {
        // "Removed", not the value it held, which would read as the new one. AN UNRESOLVED REMOVAL IS STILL A
        // REMOVAL: a staged delete can outlive a capped read that trimmed the row, and dropping it would report "0
        // changes saved" over documents deleted. The receipt may say it does not know which day, never that nothing
        // happened.
        rows.push(r?.date
            ? { date: r.date, text: `${formatDate(r.date)} — removed` }
            : { date: '\uffff', text: 'A change was removed (its date couldn’t be read)' });
    });

    // A DAY DELIBERATELY LEFT ALONE IS PART OF WHAT HAPPENED: named, and NOT counted as a change. It may already hold
    // leave, which skipping never deletes (nor does an untick, owner decision), so the line names what remains and
    // how to clear it.
    const kept = new Set(keptLeave);
    skipped.forEach(date => rows.push({ date, text: `${formatDate(date)} — ${leftAloneWords(date, kept.has(date), fromRange)}` }));

    rows.sort((a, b) => a.date.localeCompare(b.date));

    const changed = toSave.length + removed.length;
    // Nothing written because every staged day was left alone: "0 changes saved" would read as a failure.
    const summary = (!changed && skipped.length)
        ? `Nothing to record for ${memberName}`
        : `${changed} ${changed === 1 ? 'change' : 'changes'} saved for ${memberName}${years && ` — ${leaveYearsSaid(years)}`}`;
    return { summary, lines: rows.map(r => r.text.replace(/→ /g, '→\u00a0')) };   // the arrow stays with what it points to
}
