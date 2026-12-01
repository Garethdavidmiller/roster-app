// @ts-check
/**
 * admin-save-receipt.js — what a save actually did, said day by day.
 *
 * ── WHY (v21.38, external review) ───────────────────────────────────────────────────────────────
 *
 * A save reported `2 added, 1 removed for G. Miller`. That is a count, and the question a manager
 * has the instant after pressing Save is not "how many?" — it is **"did I change the days I meant
 * to?"** A count cannot answer it. The commonest real mistake on this page is a right-shaped batch
 * against the wrong days: a bulk apply that caught a Sunday, a week grid left on last week, a row
 * ticked and forgotten. All of those produce a perfectly plausible count.
 *
 * The data is already known before the batch commits, so the receipt costs nothing to produce and
 * needs no read-back.
 *
 * ── IT NAMES THE DAYS, NOT THE RECORDS ──────────────────────────────────────────────────────────
 *
 * One line per DATE, in date order, saying what that day now is. Not one line per document, and not
 * grouped by kind: a manager checks a receipt against their intention, and their intention was
 * "Monday to Thursday off" — a list ordered by anything other than the calendar makes them do the
 * sorting.
 *
 * A REMOVED day says so explicitly rather than being omitted. An absence in a receipt is not
 * readable as a change; it is readable as the receipt being short.
 *
 * Pure — no DOM, no Firebase. Tested by admin-save-receipt.test.mjs.
 */

import { isChristmasClosureDate } from './christmas-leave.js';
import { parseOtherValue, OTHER_FLAVOURS } from './override-utils.js';

/**
 * A day's shift in the words the receipt and the preview say it in: "Rest day", "Annual Leave",
 * "06:20–14:20", "RDW 09:00–17:00", "Training 09:00–17:00". The value is what the Calendar draws
 * (`resolveDayShift`), so "before" and "after" are both the day as a member would see it.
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
 * What a change does to one day, before → after: "06:20–14:20 → 14:30–22:30" (owner, 27 Nov 2026:
 * show the consequence beside Save, and say it the same way in the receipt).
 * @param {string} before @param {string} after @returns {string}
 */
export function changeWords(before, after) {
    return `${dayWords(before)} → ${dayWords(after)}`;
}

/**
 * An absence saved where the Calendar will not draw it — on a rest day, unless it replaced contracted work
 * (`isOverrideDisplaySuppressed`). The record IS written, so the day is not left out of the receipt; and the words
 * say what the Calendar will show, never "Absent" over a day that goes on reading as a rest day.
 * CHRISTMAS DAY AND BOXING DAY, for a member due at work, show Christmas leave (christmas-leave.js), so the day is
 * named as itself: "Annual Leave; … on a rest day" described a day the Calendar draws as leave, not rest.
 * @param {string} before what the day shows now @param {string} after what it shows once saved
 * @param {string} [date] ISO, for Christmas Day and Boxing Day
 * @returns {string}
 */
export function hiddenAbsenceWords(before, after, date = '') {
    if (after === 'AL' && isChristmasClosureDate(date)) {
        return `${date.endsWith('-12-25') ? 'Christmas Day' : 'Boxing Day'} — the absence is saved, but the Calendar shows Christmas leave here, not an absence`;
    }
    const shown = before === after ? dayWords(after) : changeWords(before, after);
    return `${shown}; the absence is saved, but the Calendar doesn’t show an absence on a rest day`;
}

/**
 * A staged day the save deliberately leaves alone — leave on a rest day the leave card's range skips — in the words the
 * receipt and the preview beside Save both say it in, so they are true BEFORE Save as well as after it: never "was
 * left". `kept`: the day already holds leave, which stands, and the bracket says how to remove it. In the week grid
 * that is tapping the day's lit AL pill again (admin-week-editor.js); the leave card's RANGE has no control for one
 * day, so from there it points to Change a Shift, as the Absence card's lines do (`admin-sick.js`).
 * CHRISTMAS DAY AND BOXING DAY are left alone for a different reason: leave there is never counted, and a member due
 * at work already has it, shown from the roster — so the day is named as itself, not as a rest day it may not have
 * been.
 * @param {string} date ISO @param {boolean} kept @param {boolean} [fromRange] said by the leave card's range
 * @returns {string}
 */
export function leftAloneWords(date, kept, fromRange = false) {
    const remove = fromRange ? 'to remove it, select AL on that day in Change a Shift' : 'to remove it, select AL on this day again';
    const xmas = isChristmasClosureDate(date) ? (date.endsWith('-12-25') ? 'Christmas Day' : 'Boxing Day') : '';
    if (xmas) return kept
        ? `${xmas} — the leave already recorded here stays, and is never counted (${remove})`
        : `${xmas}, never counted: nothing to record`;
    return kept
        ? `rest day — the leave already recorded here stays (${remove})`
        : 'rest day — no leave needed, nothing to record';
}

/**
 * Build the receipt for one save.
 *
 * @param {object} args
 * @param {Array<{date: string, type: string, value: string, existingId?: string}>} args.toSave
 * @param {Array<{date?: string, value?: string}|null|undefined>} args.removed the cache rows being
 *   deleted, captured BEFORE the write — after it they are gone, and a receipt that cannot name what
 *   it removed is the half of the answer most worth having. An entry the cache could not resolve is
 *   passed through as null/undefined rather than filtered out by the caller: see below.
 * @param {string} args.memberName
 * @param {(dateISO: string) => string} args.formatDate display form, e.g. `13 Jul`
 * @param {(entry: {type: string, value: string}) => string} args.describe what a day now is, in the
 *   app's own words — injected because that vocabulary lives with the type table, not here
 * @param {string[]} [args.skipped] dates that were STAGED and deliberately not written — leave on a
 *   rest day the leave card's range skips, or on Christmas Day or Boxing Day. Named in the lines, never
 *   counted as a change: nothing was written, and a save that quietly dropped a row would be a silent
 *   decision.
 * @param {boolean} [args.fromRange] the leave card's range wrote it, so a kept day's removal is pointed at Change a
 *   Shift (`leftAloneWords`)
 * @param {Map<string, string>} [args.changes] date → the day's before → after (`changeWords`), as the
 *   preview beside Save said it; a day with none is described by `describe`
 * @param {string[]} [args.keptLeave] the SUBSET of `skipped` that still holds a leave record after
 *   the save. Nothing was written for these either — but the Calendar will go on showing
 *   leave on them, so they may not be reported with the same words as a day that is genuinely
 *   clear. See the block above their line.
 * @returns {{ summary: string, lines: string[] }} `summary` is the headline; `lines` is one per day,
 *   in date order. `lines` is empty only when nothing changed, which callers already guard against.
 */
export function buildSaveReceipt({ toSave, removed, memberName, formatDate, describe, skipped = [],
                                   keptLeave = [], changes = new Map(), fromRange = false }) {
    /** @type {Array<{ date: string, text: string }>} */
    const rows = [];

    toSave.forEach(e => {
        rows.push({ date: e.date, text: `${formatDate(e.date)} — ${changes.get(e.date) ?? describe(e)}` });
    });
    removed.forEach(r => {
        // "Removed" rather than the value it used to hold: what matters is that the day is back to
        // the base roster, and naming the old value invites reading it as the new one.
        //
        // AN UNRESOLVED REMOVAL IS STILL A REMOVAL (v21.38, review). The caller looks each deleted
        // id up in the cache, and a miss is possible — a staged delete can outlive a capped
        // collection read that trimmed the row. Dropping it would take the day off the list AND out
        // of the count, so a pure-deletion save could report "0 changes saved" over documents that
        // were genuinely deleted. It is named as unresolved instead: the receipt is allowed to say
        // it does not know which day, and is not allowed to say nothing happened.
        rows.push(r?.date
            ? { date: r.date, text: `${formatDate(r.date)} — removed` }
            : { date: '\uffff', text: 'A change was removed (its date could not be read)' });
    });

    // A DAY DELIBERATELY LEFT ALONE IS PART OF WHAT HAPPENED. Leave on a rest day the range skips is
    // not written at all — it costs nothing and there is nothing to record — and a save that quietly
    // dropped a staged row would be a silent decision. It is named, and it is NOT counted as a change.
    // …AND "NOTHING WAS WRITTEN" IS NOT THE SAME FACT AS "THIS DAY HAS NO LEAVE". A skipped rest day may
    // already hold a leave document, and skipping never deletes it (an untick never deletes either,
    // owner, 10 Nov 2026). But the Calendar will still show 🏖️ AL on that day, so reporting it in the
    // same words as an empty day told the manager the opposite of what they were about to see. The line
    // names what remains and how to clear it (`leftAloneWords`), because the receipt is the last thing
    // read before the grid is trusted.
    const kept = new Set(keptLeave);
    skipped.forEach(date => rows.push({ date, text: `${formatDate(date)} — ${leftAloneWords(date, kept.has(date), fromRange)}` }));

    rows.sort((a, b) => a.date.localeCompare(b.date));

    const changed = toSave.length + removed.length;
    // Every staged day resolved to a rest day: nothing was written, and the headline has to say so
    // rather than report "0 changes saved", which reads as a failure. Only when something WAS left
    // alone — an empty save with nothing skipped keeps the count it always had.
    const summary = (!changed && skipped.length)
        ? `Nothing to record for ${memberName}`
        : `${changed} ${changed === 1 ? 'change' : 'changes'} saved for ${memberName}`;
    return { summary, lines: rows.map(r => r.text) };
}
