// @lane hygiene
/**
 * Tests for admin-shift-rules.js — the maximum shift length and the minimum rest gap.
 *
 * These are the only two checks between a saved override and somebody being rostered a duty they
 * may not legally work, and until v21.38 they could only be exercised through a fake DOM, so in
 * practice they were exercised through the two cases somebody happened to think of.
 *
 * ORGANISED BY WHAT A WRONG ANSWER COSTS:
 *
 *   · MISSED — the save goes through and the roster is illegal. Nothing on screen says so, which is
 *     what makes it the serious direction.
 *   · FALSELY RAISED — a legal shift is refused. Visible, and it teaches an admin to distrust the
 *     check, which eventually costs the same thing.
 *
 * No mocks: the module reads no DOM and no cache — the adjacent day is resolved by an injected
 * function, which is what makes these cases writable at all.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { checkShiftRules, constrainingTime, effectiveEndMins, parseMinutes, checkDayRules, isBoxingDay, christmasDayName, weekStepAllowed, weekStepTarget, linkableDate, sameWeek } from '../admin-shift-rules.js';
import { CONFIG } from '../roster-data.js';
import { parseISODate, formatISO } from '../date-format.js';
import { TYPES } from '../admin-shift-types.js';

/** A harness with no neighbours unless the test supplies them. */
function check(toSave, { shifts = {}, base = {} } = {}) {
    return checkShiftRules({
        toSave,
        // Production's own predicate (admin-overrides.js), not a list of this file's (test audit,
        // 7 Nov 2026): the list here named `rdw` as fixed, so no case could see an RDW time checked.
        isFixedType: t => Boolean(TYPES[t]?.fixed),
        resolveShift: iso => shifts[iso] ?? '',
        baseShiftFor: iso => base[iso] ?? '',
        formatDate: iso => iso,
        shiftDate: (iso, delta) => {
            const d = new Date(iso + 'T00:00:00Z');
            d.setUTCDate(d.getUTCDate() + delta);
            return d.toISOString().slice(0, 10);
        },
    });
}

describe('a breach that must not be missed', () => {
    test('a shift longer than 12 hours is refused', () => {
        const { errors, failedDates } = check([{ date: '2026-06-15', value: '06:00-19:00', type: 'shift' }]);
        assert.equal(errors.length, 1);
        assert.match(errors[0], /shift is 13 hours long — the longest allowed is 12 hours/);
        assert.deepEqual(failedDates, ['2026-06-15']);
    });

    test('too little rest AFTER the previous day is refused', () => {
        // Finishes 22:00, starts 07:00 → 9 hours.
        const { errors } = check([{ date: '2026-06-16', value: '07:00-15:00', type: 'shift' }],
            { shifts: { '2026-06-15': '14:00-22:00' } });
        assert.equal(errors.length, 1);
        assert.match(errors[0], /only 9 hours’ rest after the 2026-06-15 shift — there must be at least 12 hours’ rest$/);
    });

    test('too little rest BEFORE the next day is refused', () => {
        const { errors } = check([{ date: '2026-06-15', value: '14:00-22:00', type: 'shift' }],
            { shifts: { '2026-06-16': '07:00-15:00' } });
        assert.equal(errors.length, 1);
        assert.match(errors[0], /only 9 hours’ rest before the 2026-06-16 shift — there must be at least 12 hours’ rest$/);
    });

    // Shifts that OVERLAP are not "only -1h rest" (review, Nov 2026), and shifts back to back do not overlap:
    // each is said as what happens, on the side it happens.
    test('a shift that overlaps the day before or after says so, not a negative rest', () => {
        // 22:00–06:00 night before; the next day starts 05:00 → an hour of overlap.
        const after = check([{ date: '2026-06-16', value: '05:00-13:00', type: 'shift' }],
            { shifts: { '2026-06-15': '22:00-06:00' } }).errors;
        assert.equal(after.length, 1);
        assert.equal(after[0], '2026-06-16: starts before the 2026-06-15 shift ends — there must be at least 12 hours’ rest between shifts');
        assert.doesNotMatch(after[0], /only|-\d+(\.\d+)?h/);
        // A night that runs past the next day's start, on the other side.
        const before = check([{ date: '2026-06-15', value: '22:00-08:00', type: 'shift' }],
            { shifts: { '2026-06-16': '07:00-15:00' } }).errors;
        assert.equal(before[0], '2026-06-15: ends after the 2026-06-16 shift starts — there must be at least 12 hours’ rest between shifts');
        // Starting exactly as the last one ends is no rest at all, and no overlap either: back to back, never "only 0h rest".
        const none = check([{ date: '2026-06-16', value: '06:00-14:00', type: 'shift' }],
            { shifts: { '2026-06-15': '22:00-06:00' } }).errors;
        assert.equal(none[0], '2026-06-16: starts as the 2026-06-15 shift ends — there must be at least 12 hours’ rest between shifts');
        const noneBefore = check([{ date: '2026-06-15', value: '20:00-07:00', type: 'shift' }],
            { shifts: { '2026-06-16': '07:00-15:00' } }).errors;
        assert.ok(noneBefore.includes('2026-06-15: ends as the 2026-06-16 shift starts — there must be at least 12 hours’ rest between shifts'), noneBefore.join(' | '));
        // An hour's rest is singular.
        const hour = check([{ date: '2026-06-16', value: '07:00-15:00', type: 'shift' }],
            { shifts: { '2026-06-15': '22:00-06:00' } }).errors;
        // …and the rule names its unit, as the overlap form does (owner, 16 Dec 2026), never a bare "12".
        assert.equal(hour[0], '2026-06-16: only 1 hour’s rest after the 2026-06-15 shift — there must be at least 12 hours’ rest');
    });

    test('a NIGHT shift is measured across midnight, not backwards', () => {
        // 21:00–05:00 is 8 hours. Read naively it is minus 16, which passes every check silently —
        // the one shape where an arithmetic slip hides a breach rather than inventing one.
        const { errors } = check([{ date: '2026-06-15', value: '21:00-05:00', type: 'shift' }]);
        assert.deepEqual(errors, [], 'an 8-hour night is legal');
        assert.equal(effectiveEndMins('21:00', '05:00'), 29 * 60);
    });

    test('a TIMED Other day still constrains the neighbour', () => {
        // `TRG 09:00-17:00` split naively on '-' yields NaN and skips every check on that day. That
        // reads as "no problem found", which is the failure this case exists for.
        const { errors } = check([{ date: '2026-06-16', value: '02:00-10:00', type: 'shift' }],
            { shifts: { '2026-06-15': 'TRG 09:00-17:00' } });
        assert.equal(errors.length, 1, 'the training day\'s real hours constrain the next morning');
        assert.match(errors[0], /rest after/);
    });

    test('an untimed Other day on a working day constrains by its BASE shift', () => {
        const { errors } = check([{ date: '2026-06-16', value: '02:00-10:00', type: 'shift' }],
            { shifts: { '2026-06-15': 'TRG' }, base: { '2026-06-15': '14:00-22:00' } });
        assert.equal(errors.length, 1, 'the member attends during their rostered hours');
    });

    test('a gap JUST under 12 hours is refused — the check is not approximately 12', () => {
        // Added after a mutation survived: widening the rule by a single hour (`< 12h` → `< 11h`)
        // passed the whole suite, because every rest case here was either a comfortable breach at
        // 9h or exactly legal at 12h, and nothing lived in between. A rule that is an hour out
        // reads as working and lets through the shifts nearest the limit — which are the ones the
        // limit exists for.
        const { errors } = check([{ date: '2026-06-16', value: '09:50-17:00', type: 'shift' }],
            { shifts: { '2026-06-15': '14:00-22:00' } });   // 22:00 → 09:50 = 11h50m
        assert.equal(errors.length, 1, '11h50m of rest is a breach');
        assert.match(errors[0], /only 11 hours 50 minutes’ rest after/);
    });

    test('one row breaking BOTH neighbours says both things but is marked once', () => {
        // Finishes 04:00 on the 16th, works 14:00–22:00, and the 17th starts 07:00 — 10h before and
        // 9h after. (An earlier draft of this fixture could not breach the FORWARD gap at all: a day
        // ending at 10:00 leaves at least 14h before any next-day start, so the case was asserting
        // one error and passing for the wrong reason.)
        const { errors, failedDates } = check([{ date: '2026-06-16', value: '14:00-22:00', type: 'shift' }],
            { shifts: { '2026-06-15': '20:00-04:00', '2026-06-17': '07:00-15:00' } });
        assert.equal(errors.length, 2, 'both gaps are worth naming');
        assert.deepEqual(failedDates, ['2026-06-16'], 'the row is marked once, not twice');
    });
});

describe('a refusal that must not be raised', () => {
    test('exactly 12 hours of rest is legal — the boundary is not a breach', () => {
        const { errors } = check([{ date: '2026-06-16', value: '10:00-18:00', type: 'shift' }],
            { shifts: { '2026-06-15': '14:00-22:00' } });
        assert.deepEqual(errors, [], '22:00 → 10:00 is exactly 12h');
    });

    test('exactly 12 hours long is legal', () => {
        const { errors } = check([{ date: '2026-06-15', value: '07:00-19:00', type: 'shift' }]);
        assert.deepEqual(errors, []);
    });

    test('a fixed-value type is never time-checked', () => {
        // AL, absence, Spare and Rest Day carry 'AL', 'SICK', 'SPARE', 'RD' — not times. Checking
        // them would compare nonsense and could only ever produce a false refusal. RDW is NOT one of
        // them (this said it was until the test audit, 7 Nov 2026): it carries the worked times.
        const { errors } = check([{ date: '2026-06-15', value: 'AL', type: 'annual_leave' }]);
        assert.deepEqual(errors, []);
    });

    test('…and a Rest Day Working day IS, like any shift', () => {
        const { errors } = check([{ date: '2026-06-13', value: '06:00-19:00', type: 'rdw' }]);
        assert.equal(errors.length, 1, 'a 13-hour RDW went unchecked');
        assert.match(errors[0], /shift is 13 hours long — the longest allowed is 12 hours/);
    });

    test('an untimed Other day on a REST day is exempt', () => {
        // Its hours are genuinely unknowable here, so constraining by anything would be invention.
        const { errors } = check([{ date: '2026-06-16', value: '02:00-10:00', type: 'shift' }],
            { shifts: { '2026-06-15': 'TRG RDW' } });
        assert.deepEqual(errors, []);
    });

    test('an untimed Other day whose base is a rest day is exempt', () => {
        const { errors } = check([{ date: '2026-06-16', value: '02:00-10:00', type: 'shift' }],
            { shifts: { '2026-06-15': 'TRG' }, base: { '2026-06-15': 'RD' } });
        assert.deepEqual(errors, []);
    });

    test('a rest day next door constrains nothing', () => {
        const { errors } = check([{ date: '2026-06-16', value: '02:00-10:00', type: 'shift' }],
            { shifts: { '2026-06-15': 'RD' } });
        assert.deepEqual(errors, []);
    });

    test('an over-long shift reports ONCE, not once per neighbour too', () => {
        const { errors } = check([{ date: '2026-06-16', value: '02:00-19:00', type: 'shift' }],
            { shifts: { '2026-06-15': '14:00-22:00' } });
        assert.equal(errors.length, 1, 'the length is the finding; piling on rest gaps buries it');
        assert.match(errors[0], /the longest allowed is 12 hours/);
    });
});

describe('the pieces', () => {
    test('constrainingTime returns null rather than an empty string', () => {
        // "Does not constrain" and "constrains by nothing" are different answers, and only one of
        // them can be safely fed to a split('-').
        assert.equal(constrainingTime('RD', () => ''), null);
        assert.equal(constrainingTime('TRG RDW', () => ''), null);
        assert.equal(constrainingTime('07:00-15:00', () => ''), '07:00-15:00');
    });

    test('the base shift is resolved LAZILY, only when an untimed Other day needs it', () => {
        let asked = 0;
        constrainingTime('07:00-15:00', () => { asked++; return ''; });
        assert.equal(asked, 0, 'a plain shift must not trigger a base-roster lookup');
        constrainingTime('TRG', () => { asked++; return '09:00-17:00'; });
        assert.equal(asked, 1);
    });

    test('parseMinutes reads the clock form the messages use', () => {
        assert.equal(parseMinutes('07:30'), 450);
    });
});

// ── THE DAYS THAT TAKE NO CHANGE AT ALL (whole-app check, Nov 2026) ────────────────────────────────
describe('checkDayRules — before the start date, and an Other day on Christmas Day or Boxing Day', () => {
    const starter = { name: 'Starter', startDate: new Date(2026, 5, 3) };   // Wed 3 June 2026
    const fmt = (/** @type {string} */ d) => d;

    test('a change before the start date is refused; on the start date and after it is not', () => {
        const { errors, failedDates } = checkDayRules({ member: starter, formatDate: fmt, toSave: [
            { date: '2026-06-02', type: 'correction' }, { date: '2026-06-03', type: 'shift' }, { date: '2026-06-04', type: 'annual_leave' }] });
        assert.deepEqual(failedDates, ['2026-06-02']);
        assert.deepEqual(errors, ['2026-06-02: before the start date, so a change here would never show on the Calendar']);
    });

    test('an Other day on Christmas Day or Boxing Day is refused, in any year; work there, and Christmas Eve, are not (owner, 21 Nov 2026)', () => {
        const { errors, failedDates } = checkDayRules({ member: { name: 'Any' }, formatDate: fmt, toSave: [
            { date: '2026-12-26', type: 'other' }, { date: '2031-12-26', type: 'other' }, { date: '2026-12-25', type: 'other' },
            { date: '2026-12-26', type: 'rdw' }, { date: '2026-12-24', type: 'other' }] });
        assert.deepEqual(failedDates, ['2026-12-26', '2031-12-26', '2026-12-25']);
        assert.deepEqual(errors, ['2026-12-26: an "Other" day cannot be recorded on Boxing Day',
                                  '2031-12-26: an "Other" day cannot be recorded on Boxing Day',
                                  '2026-12-25: an "Other" day cannot be recorded on Christmas Day']);
    });

    test('a Spare turn on Christmas Day or Boxing Day is refused, in any year (owner, 19 Nov 2026)', () => {
        // "Christmas days and Boxing days cannot be spare days even if they fall in a usually spare week."
        const { errors, failedDates } = checkDayRules({ member: { name: 'Any' }, formatDate: fmt, toSave: [
            { date: '2026-12-25', type: 'spare_shift' }, { date: '2027-12-26', type: 'spare_shift' },
            { date: '2026-12-24', type: 'spare_shift' }, { date: '2026-12-27', type: 'spare_shift' }] });
        assert.deepEqual(failedDates, ['2026-12-25', '2027-12-26']);
        assert.deepEqual(errors, ['2026-12-25: a Spare turn cannot be recorded on Christmas Day',
                                  '2027-12-26: a Spare turn cannot be recorded on Boxing Day']);
        assert.equal(christmasDayName('2026-12-25'), 'Christmas Day');
        assert.equal(christmasDayName('2026-12-26'), 'Boxing Day');
        assert.equal(christmasDayName('2026-12-24'), null);
    });

    // The Absence card skips both days ("Christmas Day and Boxing Day skipped", admin-sick.js); the grid's Save
    // refuses them the same way (owner, 16 Dec 2026). A removal is not in `toSave`, so a saved one can still go.
    test('an absence on Christmas Day or Boxing Day is refused, in any year; the days around them are not', () => {
        const { errors, failedDates } = checkDayRules({ member: { name: 'Any' }, formatDate: fmt, toSave: [
            { date: '2026-12-25', type: 'sick' }, { date: '2029-12-26', type: 'sick' },
            { date: '2026-12-24', type: 'sick' }, { date: '2026-12-27', type: 'sick' }, { date: '2026-12-26', type: 'annual_leave' }] });
        assert.deepEqual(failedDates, ['2026-12-25', '2029-12-26']);
        assert.deepEqual(errors, ['2026-12-25: an absence cannot be recorded on Christmas Day',
                                  '2029-12-26: an absence cannot be recorded on Boxing Day']);
    });

    test('a member with no start date, and an ordinary week, refuse nothing', () => {
        assert.deepEqual(checkDayRules({ member: { name: 'Any' }, formatDate: fmt, toSave: [{ date: '2026-06-01', type: 'shift' }] }),
            { errors: [], failedDates: [] });
        assert.equal(isBoxingDay('2026-12-26'), true);
        assert.equal(isBoxingDay('2026-12-25'), false);
        assert.equal(isBoxingDay('2026-06-26'), false);
    });
});

// ── THE CONFIGURED YEARS ARE THE EDGE OF THE WEEK GRID (whole-app check, Nov 2026) ─────────────────
describe('weekStepAllowed / linkableDate — the week grid stays inside CONFIG.MIN_YEAR–MAX_YEAR', () => {
    const [MIN, MAX] = [CONFIG.MIN_YEAR, CONFIG.MAX_YEAR];

    test('a week inside the years moves either way; one step past an edge is refused', () => {
        assert.equal(weekStepAllowed(`${MAX}-12-24`, 7), true, 'the last whole week of the last year');
        assert.equal(weekStepAllowed(`${MAX}-12-31`, 7), false, 'into a week wholly in the next year');
        assert.equal(weekStepAllowed(`${MAX}-12-26`, -7), true);
        assert.equal(weekStepAllowed(`${MIN}-01-08`, -7), true);
        assert.equal(weekStepAllowed(`${MIN}-01-01`, -7), false, 'into a week wholly in the year before');
        assert.equal(weekStepAllowed(`${MIN}-01-03`, 7), true);
    });

    // THE TARGET WEEK DECIDES, NOT THE DAY SELECTED (audit, 16 Dec 2026): asked of "selected day ± 7", the week
    // across New Year at either edge opened from some days of the week beside it and not from others.
    /** @param {string} iso @param {number} n */
    const plus = (iso, n) => { const d = parseISODate(iso); d.setDate(d.getDate() + n); return formatISO(d); };
    test('the week across New Year at the last edge opens from EVERY day of the week before it, and lands inside the years', () => {
        let lastSun = `${MAX}-12-31`;
        while (parseISODate(lastSun).getDay() !== 0) lastSun = plus(lastSun, -1);
        for (let i = -7; i < 0; i++) {
            const from = plus(lastSun, i), to = weekStepTarget(from, 7);
            assert.ok(to, `${from} → the week of ${lastSun}`);
            assert.equal(sameWeek(to, lastSun), true, `${from} lands in the week of ${lastSun}, not ${to}`);
            assert.ok(Number(to.slice(0, 4)) <= MAX, `${from} lands on ${to}, inside the years`);
        }
        for (let i = 0; i < 7; i++) assert.equal(weekStepTarget(plus(lastSun, i), 7), null, `no week after ${lastSun}`);
    });

    test('the week across New Year at the first edge opens from EVERY day of the week after it, and lands inside the years', () => {
        let firstSat = `${MIN}-01-01`;
        while (parseISODate(firstSat).getDay() !== 6) firstSat = plus(firstSat, 1);
        for (let i = 1; i <= 7; i++) {
            const from = plus(firstSat, i), to = weekStepTarget(from, -7);
            assert.ok(to, `${from} → the week of ${firstSat}`);
            assert.equal(sameWeek(to, firstSat), true, `${from} lands in the week of ${firstSat}, not ${to}`);
            assert.ok(Number(to.slice(0, 4)) >= MIN, `${from} lands on ${to}, inside the years`);
        }
        for (let i = 0; i < 7; i++) assert.equal(weekStepTarget(plus(firstSat, -i), -7), null, `no week before ${firstSat}`);
    });

    test('inside the years a step is exactly a week', () => {
        assert.equal(weekStepTarget('2026-06-10', 7), '2026-06-17');
        assert.equal(weekStepTarget('2026-06-10', -7), '2026-06-03');
        assert.equal(weekStepTarget('2026-12-30', 7), '2027-01-06');
    });

    test('a week already outside (an old record’s ✎ Edit) may always step back towards the years', () => {
        assert.equal(weekStepAllowed(`${MAX + 1}-06-10`, -7), true);
        assert.equal(weekStepAllowed(`${MAX + 1}-06-10`, 7), false);
        assert.equal(weekStepAllowed(`${MIN - 1}-06-10`, 7), true);
        assert.equal(weekStepAllowed(`${MIN - 1}-06-10`, -7), false);
    });

    test('a ?date= is a real day inside the years, or it is not used', () => {
        assert.equal(linkableDate(`${MIN}-02-28`), true);
        assert.equal(linkableDate(`${MAX}-12-31`), true);
        assert.equal(linkableDate('2026-02-30'), false, '30 February: the date field empties it, and the arrows made NaN of it');
        assert.equal(linkableDate('2026-13-01'), false);
        assert.equal(linkableDate(`${MAX + 1}-01-01`), false);
        assert.equal(linkableDate(`${MIN - 1}-12-31`), false);
        assert.equal(linkableDate('2026-1-5'), false);
        assert.equal(linkableDate(null), false);
        assert.equal(linkableDate(''), false);
    });
});

// A date picked in the week already on screen is not a move: admin-app.js asks about staged changes, and redraws
// the grid, only when the WEEK changes. Before, Discard on the banner redrew the same week and lost the edits.
describe('sameWeek — a date inside the week on screen is not a new week', () => {
    test('Sunday to Saturday, as the grid draws it', () => {
        assert.equal(sameWeek('2026-12-06', '2026-12-12'), true, 'Sunday and the Saturday after it');
        assert.equal(sameWeek('2026-12-09', '2026-12-07'), true);
        assert.equal(sameWeek('2026-12-12', '2026-12-13'), false, 'Saturday, then the next Sunday');
        assert.equal(sameWeek('2026-12-06', '2026-12-05'), false, 'Sunday, then the Saturday before it');
        assert.equal(sameWeek('2026-12-09', '2027-12-08'), false, 'the same weekday a year on');
    });

    test('a week over New Year is one week', () => {
        assert.equal(sameWeek('2026-12-28', '2027-01-02'), true);
        assert.equal(sameWeek('2026-12-27', '2027-01-03'), false);
    });

    test('anything not a real day is never the same week — the question is asked as before', () => {
        assert.equal(sameWeek('', '2026-12-09'), false);
        assert.equal(sameWeek('2026-12-09', ''), false);
        assert.equal(sameWeek(null, null), false);
        assert.equal(sameWeek('2026-02-30', '2026-03-01'), false);
    });
});
