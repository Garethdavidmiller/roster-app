// @ts-check
/**
 * admin-week-plan.js — WHAT ONE PRESS OF SAVE WOULD DO WITH THE WEEK AS IT STANDS, decided once.
 *
 * Owns: putting the checks on a staged week together into one answer (`weekPlan`): what would be written, what leave does, and each day
 *   that STOPS the save, with why.
 * Does NOT own: any of the rules it asks (admin-week-collect.js, what a row asks for; admin-shift-rules.js, the days that take no change, the
 *   rest and the days in a row; admin-al-week-save.js, leave), the preview's words (admin-day-change.js), or the save (admin-week-save-flow.js).
 *
 * WHY. The preview beside Save and Save itself each put these together, and answered differently (1 Jan 2027, over 110 saves chosen at random).
 * The preview never asked the rest rule, so it promised a change Save then refused; and it worked out for itself which days wait for “Use a leave
 * day”, so leave already saved on a rest day made every other change that week read “Nothing will be recorded”. Save read neither wrong.
 *
 * ONE DAY STOPS THE WHOLE SAVE. Save writes the week or refuses it, so a day here is never "left out": while one stops it, nothing is recorded.
 * A day LEFT ALONE is the other thing (leave picked on Christmas Day): the rest is written, and the receipt names it.
 *
 * Pure: the records come in. Tests: admin-week-plan.test.mjs; e2e/admin-random-steps.spec.js holds the preview to what Save then does.
 */

import { teamMembers, getBaseShift } from './roster-data.js';
import { TYPES } from './admin-shift-types.js';
import { checkDayRules, checkShiftRules, checkDaysInARow, canOverride } from './admin-shift-rules.js';
import { planAlLeave, planAlWeekSave, weekYearWords } from './admin-al-week-save.js';
import { winnersByDate, isOverrideDisplaySuppressed, isChristmasOrBoxingDay } from './override-utils.js';
import { isSunday, parseISODate } from './date-format.js';
import { addDays } from './admin-period-dates.js';
import { dayChangedSince } from './override-compare.js';
import { manualOverrideId } from './override-id.js';

/** @typedef {import('./admin-shift-rules.js').ShiftRule} ShiftRule */
/** @typedef {ReturnType<typeof import('./admin-week-collect.js').collectWeekRows>} Asked  what the rows ask for */
/** @typedef {{ errors: string[], failedDates: string[], broken: ShiftRule[] }} RulesAnswer */

/** A refusal without the day it starts with. @param {string} line */
const _bare = line => line.replace(/^[^:]*: /, '');

/**
 * What a member works on any date, from the records: as they stand (`before`), and once `toSave` is in and `removed` is gone (`after`).
 * @param {{ memberName: string, toSave: any[], removed?: Iterable<string>, overrides: any[] }} a
 * @returns {{ before: (iso: string) => string, after: (iso: string) => string }}
 */
export function shiftsAround({ memberName, toSave, removed = [], overrides }) {
    const member = teamMembers.find(m => m.name === memberName), gone = new Set(removed), batch = new Map(toSave.map(e => [e.date, e.value]));
    const held = winnersByDate(overrides, memberName), left = gone.size ? winnersByDate(overrides.filter(o => !gone.has(o.id)), memberName) : held;
    const worked = (/** @type {Map<string, any>} */ records, /** @type {string} */ iso) => {
        const saved = records.get(iso), base = member ? getBaseShift(member, parseISODate(iso)) : 'RD';
        // A record the Calendar never draws (an old Other day on Boxing Day, old leave on a Sunday) is not what is worked.
        return saved && !isOverrideDisplaySuppressed(saved, base, isSunday(iso), isChristmasOrBoxingDay(iso)) ? saved.value : base;
    };
    return { before: iso => worked(held, iso), after: iso => batch.get(iso) ?? worked(left, iso) };
}

/**
 * The longest shift, the shortest rest and the most days in a row, asked of `toSave`.
 * @param {{ toSave: any[], memberName: string, around: ReturnType<typeof shiftsAround>, formatDate: (iso: string) => string }} a
 * @returns {RulesAnswer}
 */
function shiftRules({ toSave, memberName, around, formatDate }) {
    const member = teamMembers.find(m => m.name === memberName);
    const shift = checkShiftRules({ toSave, resolveShift: around.after, isFixedType: t => Boolean(TYPES[t]?.fixed),
        baseShiftFor: iso => (member ? getBaseShift(member, parseISODate(iso)) : ''), formatDate, shiftDate: addDays });
    const run = checkDaysInARow({ toSave, resolveShift: around.after, shiftBefore: around.before, formatDate, shiftDate: addDays });
    return { errors: [...shift.errors, ...run.errors], failedDates: [...new Set([...shift.failedDates, ...run.failedDates])], broken: [...shift.broken, ...run.broken] };
}

/**
 * The plan.
 * @param {object} a
 * @param {Asked} a.asked  the rows' own answer (`collectWeekRows`)
 * @param {string} a.memberName
 * @param {(iso: string) => string} a.formatDate
 * @param {Map<string, any>} a.ovByDate  the member's saved records, the one that wins each day
 * @param {any[]} a.overrides  every record the page holds
 * @param {string[]} a.removed  the ids this save deletes, each day's older hand-made copies with them (`withManualDuplicates`)
 * @param {'their'|'your'} [a.whose]
 * @param {Map<string, any>} [a.drawn]  the record each day on screen was drawn from (`drawnDays`)
 * @param {boolean} [a.mayOverride]  is the reader the one who may save past a broken rule?
 * @param {ReturnType<typeof import('./admin-al-projection.js').figuresTrust>|null} [a.figures]  the clerks' allowance figures and how far to trust them (`figuresTrust`): with them, a year over its allowance is worked
 *   out too. The preview holds no year checked with the clerks, so it gives none
 * @returns {{ days: { errors: string[], failedDates: string[] }, rules: RulesAnswer, leave: Omit<ReturnType<typeof planAlLeave>, 'consuming'> & { overage?: any },
 *   stops: Map<string, string>, unfinished: string[], waiting: string[], changed: string[], asks: Map<string, string>, theAdminMay: boolean, years: string }}
 *   `days`, `rules` — the two sets of rules, each refusal naming its day; `leave` — what the leave in it does; `stops` — each day that stops the
 *   save, and why, without its date; `unfinished` — those of them only not finished yet; `waiting` — the days waiting for “Use a leave day”;
 *   `changed` — drawn from, or answered about, a record that is not the one held now: somebody else's, read since; `asks` — the days Save asks the reader to override a rule for, and the rule;
 *   `theAdminMay` — all that stops it is a rule the master admin may save past; `years` — what it does to each year's leave, where it gives one a day
 *   back and takes one from another (`leaveYearWords`), and '' while anything stops it
 */
export function weekPlan({ asked, memberName, formatDate, ovByDate, overrides, removed, drawn = new Map(), whose = 'their', mayOverride = false, figures = null }) {
    const { toSave, swapAnswers } = asked, member = teamMembers.find(m => m.name === memberName);
    const days = checkDayRules({ toSave, member, formatDate, ovByDate, whose });
    const around = shiftsAround({ memberName, toSave, removed, overrides });
    const rules = shiftRules({ toSave, memberName, around, formatDate });
    const leaveOf = { member, toSave, toDelete: removed, ovByDate, swapAnswers };
    const leave = figures ? planAlWeekSave({ ...leaveOf, memberName, overrides, ...figures }) : planAlLeave(leaveOf);

    /** @type {Map<string, string>} */ const stops = new Map();
    /** @type {Map<string, string>} */ const asks = new Map();
    const waiting = new Set(leave.unanswered);
    for (const { date, why, waits } of asked.refused) if (waits) waiting.add(date); else stops.set(date, why);
    days.failedDates.forEach((date, i) => stops.set(date, _bare(days.errors[i])));
    // EACH DAY'S OWN SENTENCE: one short rest between two days of a save is one refusal, said of the first; here the other says its side of it.
    const may = canOverride(rules.broken), past = mayOverride && may ? asks : stops;
    for (const date of rules.failedDates) {
        if (stops.has(date)) continue;
        const own = shiftRules({ toSave: toSave.filter(e => e.date === date), memberName, around, formatDate });
        past.set(date, own.errors.map(_bare).join('; '));
    }
    // SOMEBODY ELSE'S RECORD, read while the day was staged. Asked of what is WRITTEN or removed: a day left alone, or waiting for its answer, is neither.
    const held = new Map(overrides.map(o => [o.id, o])), writes = new Set(leave.toSave.map(e => e.date));
    const moved = [...drawn].filter(([date, was]) => (writes.has(date) ? dayChangedSince(was, held, manualOverrideId(memberName, date))
        : !!was && asked.toDelete.includes(was.id) && dayChangedSince(was, held, null))).map(([date]) => date);
    const changed = [...new Set([...leave.changedUnder, ...moved])].sort();
    const stopped = stops.size || waiting.size || changed.length;
    return { days, rules, leave, stops, asks, waiting: [...waiting].sort(), changed,
        years: stopped ? '' : weekYearWords({ member, memberName, overrides, toSave: leave.toSave, toDelete: removed, swapAnswers }),
        unfinished: asked.refused.filter(r => r.unfinished).map(r => r.date),
        theAdminMay: may && past === stops && !waiting.size && !changed.length && !days.failedDates.length && [...stops.keys()].every(d => rules.failedDates.includes(d)) };
}
