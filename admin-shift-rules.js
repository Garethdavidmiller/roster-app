// @ts-check
/**
 * admin-shift-rules.js — the two rules a shift change must not break, and the days that take no change at
 * all, decided without a DOM.
 *
 * ── IT DECIDES; THE CALLER PAINTS ───────────────────────────────────────────────────────────────
 *
 * A maximum shift length and a minimum rest gap are the only checks standing between a saved override and
 * somebody being rostered a duty they may not legally work, so the rule must be exercisable without a fake
 * DOM. What comes back is both the sentences to show and the dates that failed, so the caller can mark
 * exactly those rows without re-deriving anything — re-deriving is how the message and the highlight come to
 * disagree.
 *
 * ── THE ADJACENT DAY IS RESOLVED BY THE CALLER, ON PURPOSE ──────────────────────────────────────
 *
 * `checkShiftRules` never reads a cache. It asks `resolveShift(dateISO)` for the neighbouring day: the caller
 * knows whether the cache holds that member authoritatively, and a rule that fetched for itself would happily
 * answer from an empty cache — a missed rest gap and a cache that had not loaded look identical from in here.
 * See `admin-override-coverage.js`.
 *
 * ── WHAT AN "OTHER" DAY CONSTRAINS ──────────────────────────────────────────────────────────────
 *
 * The Other family (Training, Induction, Assessment, Team Day, Union, Meeting) carries the grammar
 * `FLAVOUR[" RDW"][" HH:MM-HH:MM"]`, and the three cases are genuinely different:
 *
 *   · TIMED        → constrains by its own times; the member is at work then
 *   · untimed RDW  → exempt; it is a rest day with an event on it and no hours we can know
 *   · untimed base → constrains by the BASE shift, because the member attends during their shift
 *
 * A naive `split('-')` on `TRG 09:00-17:00` shreds into NaN and silently skips every check on that day, which
 * reads as "no problem found".
 *
 * ── AND THE DAYS THAT REFUSE A CHANGE (`checkDayRules`) ──────────────────────────────────────────
 *
 * A day before the member's start date: the Calendar, its legend and Team Week never show a change there
 * (`isBeforeMemberStart`), so one saved would be receipted and then invisible for ever. An Other day on
 * Christmas Day or Boxing Day — "Sundays and Boxing Day can never be training/Other days" (owner, Jul 2026);
 * "There cannot be training or meeting on December 25th or 26th" (owner, 21 Nov 2026). And a Spare turn on
 * Christmas Day or Boxing Day — "Christmas days and Boxing days cannot be spare days even if they fall in a
 * usually spare week" (owner, 19 Nov 2026). All are refused at the grid's pills as a Sunday's are; this is
 * the backstop at Save, for a row that reaches it another way. And an absence on Christmas Day or Boxing Day,
 * refused at Save, as the Absence card skips both days (owner, 16 Dec 2026). That one is not taken off at the
 * pill: the owner's call was the Save refusal, and the pill is how an absence saved there before is removed.
 *
 * And the weeks the grid may be moved to at all — the configured years (`weekStepAllowed`, `linkableDate`),
 * below — and whether a date picked is a move at all (`sameWeek`), over the one week start (`weekSunday`).
 *
 * Pure — no DOM, no Firebase. Tested by admin-shift-rules.test.mjs.
 */

import { parseOtherValue, isRestShift, isBeforeMemberStart } from './override-utils.js';
import { CONFIG } from './roster-data.js';
import { formatISO, parseISODate } from './date-format.js';

/** Maximum length of a single shift. */
const MAX_SHIFT_MINS = 12 * 60;
/** Minimum rest between the end of one shift and the start of the next. */
const MIN_REST_MINS = 12 * 60;

/** @param {string} timeStr @returns {number} */
export function parseMinutes(timeStr) {
    const [h, m] = timeStr.split(':').map(Number);
    return h * 60 + m;
}

/**
 * End time in minutes, unwrapped past midnight so a night shift is later than its start rather
 * than earlier — the difference between a 8-hour night and a "minus 16 hour" one.
 * @param {string} startStr @param {string} endStr @returns {number}
 */
export function effectiveEndMins(startStr, endStr) {
    const s = parseMinutes(startStr), e = parseMinutes(endStr);
    return e >= s ? e : e + 24 * 60;
}

/**
 * What times, if any, does a value constrain by? `null` means "does not constrain" — which is a
 * different answer from "constrains by nothing" and is why this returns null rather than ''.
 * @param {string} value the effective shift value on the adjacent day
 * @param {() => string} baseShiftFor resolves that day's BASE shift, called only when needed
 * @returns {string|null} an `HH:MM-HH:MM` string, or null
 */
export function constrainingTime(value, baseShiftFor) {
    let shift = value;
    const other = parseOtherValue(shift);
    if (other) {
        if (other.time) shift = other.time;
        else if (other.rdw) return null;             // untimed Other on a rest day — hours unknowable
        else {
            shift = baseShiftFor() || '';
            if (parseOtherValue(shift) || isRestShift(shift)) return null;
        }
    }
    if (!shift || !shift.includes('-')) return null;
    return shift;
}

/** Minutes as a reader says them: "12 hours", "1 hour", "11 hours 50 minutes". @param {number} mins @returns {string} */
function hoursWords(mins) {
    const unit = (/** @type {number} */ n, /** @type {string} */ w) => `${n} ${w}${n === 1 ? '' : 's'}`;
    const h = Math.floor(mins / 60), m = Math.round(mins - h * 60);
    return [h || !m ? unit(h, 'hour') : '', m ? unit(m, 'minute') : ''].filter(Boolean).join(' ');
}

/**
 * The refusal for too little rest between two shifts. A gap below nothing is not "rest" at all — the shifts
 * OVERLAP — and a gap of exactly nothing is back to back (22:00–06:00, then 06:00–14:00), which is not an overlap
 * either; each is said as what happens, rather than "only -1h rest" or "overlaps".
 * @param {string} day the day being saved, as displayed @param {number} gap minutes between the two shifts
 * @param {'after'|'before'} side the neighbour's side @param {string} other the neighbouring day, as displayed
 * @returns {string}
 */
function restGapLine(day, gap, side, other) {
    const rest = (/** @type {number} */ mins) => { const w = hoursWords(mins); return `${w}${w.endsWith('s') ? '’' : '’s'} rest`; };   // "1 hour’s", "12 hours’"
    const rule = `there must be at least ${rest(MIN_REST_MINS)} between shifts`;
    // After the day before, this shift STARTS against its end; before the day after, it ENDS against its start.
    const [mine, theirs, past] = side === 'after' ? ['starts', 'ends', 'before'] : ['ends', 'starts', 'after'];
    if (gap < 0)   return `${day}: ${mine} ${past} the ${other} shift ${theirs} — ${rule}`;
    if (gap === 0) return `${day}: ${mine} as the ${other} shift ${theirs} — ${rule}`;
    // The unit is said in full here too (owner, 16 Dec 2026): "…there must be at least 12 hours’ rest", so a
    // reader new to the rule is not left with a bare "12".
    return `${day}: only ${rest(gap)} ${side} the ${other} shift — there must be at least ${rest(MIN_REST_MINS)}`;
}

/**
 * Check the maximum-duration and minimum-rest rules across a pending save batch.
 *
 * @param {object} args
 * @param {any[]} args.toSave                       pending entries `{date, value, type}`
 * @param {(type: string) => boolean} args.isFixedType  true for types whose value is not a time
 * @param {(dateISO: string) => string} args.resolveShift  effective shift on any date, batch-aware
 * @param {(dateISO: string) => string} args.baseShiftFor  base roster shift on any date
 * @param {(dateISO: string) => string} args.formatDate    display form for a message
 * @param {(dateISO: string, delta: number) => string} args.shiftDate  date arithmetic, ±1 day
 * @returns {{ errors: string[], failedDates: string[] }} sentences to show, and the rows to mark.
 *   `failedDates` is deduplicated: one row can break both neighbours' rest gaps and must not be
 *   marked twice, while both sentences are still worth saying.
 */
export function checkShiftRules({ toSave, isFixedType, resolveShift, baseShiftFor, formatDate, shiftDate }) {
    /** @type {string[]} */ const errors = [];
    /** @type {string[]} */ const failedDates = [];
    const fail = (/** @type {string} */ date, /** @type {string} */ msg) => {
        if (!failedDates.includes(date)) failedDates.push(date);
        errors.push(msg);
    };

    toSave.forEach(entry => {
        const { date, value, type } = entry;
        if (isFixedType(type)) return;
        let checkValue = value;
        if (type === 'other') {
            const t = parseOtherValue(value);
            if (!t || !t.time) return;               // an untimed Other day has nothing to check
            checkValue = t.time;
        }
        if (!checkValue || !checkValue.includes('-')) return;

        const [startStr, endStr] = checkValue.split('-');
        const startMins = parseMinutes(startStr);
        const endMins   = effectiveEndMins(startStr, endStr);

        const duration = endMins - startMins;
        if (duration > MAX_SHIFT_MINS) {
            fail(date, `${formatDate(date)}: shift is ${hoursWords(duration)} long — the longest allowed is ${hoursWords(MAX_SHIFT_MINS)}`);
            return;                                   // an over-long shift is the finding; stop here
        }

        [-1, 1].forEach(delta => {
            const adjISO = shiftDate(date, delta);
            const adjShift = constrainingTime(resolveShift(adjISO), () => baseShiftFor(adjISO));
            if (!adjShift) return;
            const [adjStart, adjEnd] = adjShift.split('-');
            if (delta === -1) {
                const prevEnd = effectiveEndMins(adjStart, adjEnd);
                const gap = startMins + 24 * 60 - prevEnd;
                if (gap < MIN_REST_MINS) fail(date, restGapLine(formatDate(date), gap, 'after', formatDate(adjISO)));
            } else {
                const nextStart = parseMinutes(adjStart);
                const gap = nextStart + 24 * 60 - endMins;
                if (gap < MIN_REST_MINS) fail(date, restGapLine(formatDate(date), gap, 'before', formatDate(adjISO)));
            }
        });
    });

    return { errors, failedDates };
}

/** Is the ISO date Boxing Day, 26 December, in any year? @param {string} iso @returns {boolean} */
export function isBoxingDay(iso) { return /^\d{4}-12-26$/.test(iso); }

/** The name of the ISO date if it is Christmas Day or Boxing Day, in any year — days that can never be
 *  a Spare turn, even in a spare week (owner, 19 Nov 2026) — else null.
 *  @param {string} iso @returns {'Christmas Day'|'Boxing Day'|null} */
export function christmasDayName(iso) {
    return /^\d{4}-12-25$/.test(iso) ? 'Christmas Day' : isBoxingDay(iso) ? 'Boxing Day' : null;
}

// ── THE CONFIGURED YEARS ARE THE EDGE OF THE WEEK GRID ─────────────────────────────────────────────
// The Calendar, Team Week and the bank-holiday tables stop at CONFIG.MIN_YEAR–MAX_YEAR, so Admin's arrows,
// swipe, date picker and `?date=` do too: beyond them nothing saved could ever be opened on the Calendar, and
// no bank holiday is marked.

/** The date the week grid lands on when it moves `days` (whole weeks, ±7) from `iso`, or null when it may not.
 *  Never further outside the configured years; always back towards them, so a week reached some other way (an
 *  old record's ✎ Edit) is not a dead end.
 *
 *  THE TARGET WEEK DECIDES, NOT THE DAY SELECTED. A week is open when any of its days is inside the years: a
 *  step forward asks about the target week's SUNDAY, a step back its SATURDAY. Asked of "selected day + 7"
 *  instead, the week of 29 Dec 2030–4 Jan 2031 opened from a Monday and not from a Thursday (audit, 16 Dec
 *  2026), and 31 Dec 2023–6 Jan 2024 never opened going back. Landing on such a week, the date is the week's
 *  first or last day INSIDE the years, so the date field never holds a year the picker and the Calendar refuse.
 *  @param {string} iso @param {number} days @returns {string|null} */
export function weekStepTarget(iso, days) {
    const d = parseISODate(iso);
    d.setDate(d.getDate() + days);
    const edge = new Date(d);
    edge.setDate(d.getDate() - d.getDay() + (days < 0 ? 6 : 0));   // the target week's Saturday going back, else its Sunday
    if (days < 0 ? edge.getFullYear() < CONFIG.MIN_YEAR : edge.getFullYear() > CONFIG.MAX_YEAR) return null;
    if (days < 0 && d.getFullYear() < CONFIG.MIN_YEAR) return `${CONFIG.MIN_YEAR}-01-01`;
    if (days > 0 && d.getFullYear() > CONFIG.MAX_YEAR) return `${CONFIG.MAX_YEAR}-12-31`;
    return formatISO(d);
}

/** May the week grid move `days` from `iso`? — `weekStepTarget` has somewhere to land.
 *  @param {string} iso @param {number} days @returns {boolean} */
export function weekStepAllowed(iso, days) {
    return weekStepTarget(iso, days) !== null;
}

/** A `?date=` Admin may open on: a REAL day (not 30 February, which the date field empties and the
 *  arrows then turn into NaN), inside the configured years. @param {string|null} s @returns {boolean} */
export function linkableDate(s) {
    if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s) || formatISO(parseISODate(s)) !== s) return false;
    const y = Number(s.slice(0, 4));
    return y >= CONFIG.MIN_YEAR && y <= CONFIG.MAX_YEAR;
}

/** The Sunday that starts a real day's week, or null for anything that is not a real day — the ONE week start
 *  of the grid (the week heading and the grid read it too, admin-week-editor.js). @param {string|null|undefined} s
 *  @returns {string|null} */
export function weekSunday(s) {
    if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s) || formatISO(parseISODate(s)) !== s) return null;
    const d = parseISODate(s);
    d.setDate(d.getDate() - d.getDay());
    return formatISO(d);
}

/** Are two days in the same week of the grid, Sunday to Saturday as it draws it? A date picked inside the week
 *  already on screen moves the date, not the week, so nothing staged is lost and nothing is asked (admin-app.js).
 *  Anything not a real day is never the same week. @param {string|null|undefined} a @param {string|null|undefined} b
 *  @returns {boolean} */
export function sameWeek(a, b) {
    const w = weekSunday(a);
    return w !== null && w === weekSunday(b);
}

/**
 * The staged changes that may not be saved on their day at all — see the header. Same shape as
 * `checkShiftRules`, so the caller paints exactly the rows it is told failed.
 * @param {{ toSave: Array<{ date: string, type: string }>, member: any, formatDate: (iso: string) => string }} args
 * @returns {{ errors: string[], failedDates: string[] }}
 */
export function checkDayRules({ toSave, member, formatDate }) {
    /** @type {string[]} */ const errors = [];
    /** @type {string[]} */ const failedDates = [];
    for (const { date, type } of toSave) {
        const why = member && isBeforeMemberStart(member, parseISODate(date)) ? 'before the start date, so a change here would never show on the Calendar'
            : type === 'other' && christmasDayName(date) ? `an "Other" day cannot be recorded on ${christmasDayName(date)}`
            : type === 'spare_shift' && christmasDayName(date) ? `a Spare turn cannot be recorded on ${christmasDayName(date)}`
            // As the Absence card skips both days ("Christmas Day and Boxing Day skipped", admin-sick.js): the
            // station is closed, and for a member due at work the Calendar shows the day as leave never counted
            // (owner, 16 Dec 2026: refused at the grid's Save as the card skips it).
            : type === 'sick' && christmasDayName(date) ? `an absence cannot be recorded on ${christmasDayName(date)}` : '';
        if (!why) continue;
        if (!failedDates.includes(date)) failedDates.push(date);
        errors.push(`${formatDate(date)}: ${why}`);
    }
    return { errors, failedDates };
}
