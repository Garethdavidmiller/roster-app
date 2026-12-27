// @lane hygiene
/**
 * Tests for admin-shift-rules.js — the maximum shift length, the minimum rest gap and the most days in a row.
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

import { checkShiftRules, checkDaysInARow, canOverride, overrideHeadline, constrainingTime, effectiveEndMins, parseMinutes, checkDayRules, weekStepAllowed, weekStepTarget, sameWeek } from '../admin-shift-rules.js';
import { CONFIG, linkableDate } from '../roster-data.js';
import { parseISODate, formatISO } from '../date-format.js';
import { TYPES } from '../admin-shift-types.js';

/** A harness with no neighbours unless the test supplies them. */
function check(toSave, { shifts = {}, base = {} } = {}) {
    return checkShiftRules({
        toSave,
        // Production's own predicate (admin-overrides.js), not a list of this file's: a local list
        // that named `rdw` as fixed would hide every RDW time from these cases.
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

    test('an untimed Other day on a working day is its BASE shift, whichever of the two days is saved last', () => {
        const LATE = '14:00-22:00', EARLY = '06:00-14:00';   // 22:00 to 06:00: 8 hours
        for (const [why, save, shifts, base, says] of /** @type {[string, any, any, any, RegExp]} */ ([
            ['the day next door is Training', { date: '2026-06-16', value: EARLY, type: 'shift' }, { '2026-06-15': 'TRG' }, { '2026-06-15': LATE }, /^2026-06-16: only 8 hours’ rest after the 2026-06-15/],
            ['Training is the day saved', { date: '2026-06-16', value: 'TRG', type: 'other' }, { '2026-06-15': LATE }, { '2026-06-16': EARLY }, /^2026-06-16: only 8 hours’ rest after the 2026-06-15/],
            ['…or the evening before', { date: '2026-06-15', value: 'TRG', type: 'other' }, { '2026-06-16': EARLY }, { '2026-06-15': LATE }, /^2026-06-15: only 8 hours’ rest before the 2026-06-16/],
        ])) {
            const { errors, broken } = check([save], { shifts, base });
            assert.deepEqual([errors.length, broken], [1, ['rest']], why);
            assert.match(errors[0], says, why);
        }
        assert.deepEqual(check([{ date: '2026-06-16', value: 'TRG RDW', type: 'other' }], { shifts: { '2026-06-15': LATE }, base: { '2026-06-16': EARLY } }).errors, [],
            'an untimed RDW day has no known hours');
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
        assert.match(check([{ date: '2026-06-16', value: '06:50-14:00', type: 'shift' }], { shifts: { '2026-06-15': '22:00-06:00' } }).errors[0], /only 50 minutes’ rest after/);
    });

    // TWICE A YEAR THE CLOCK IS NOT THE TIME (25 Dec 2026). Sums of clock times let 11 hours' rest through in March and a
    // 13-hour night through in October, and refused 12 real hours in October. London's change, whatever zone the device
    // is in, so each is asked on devices either side of it too.
    test('the two clock-change weekends are measured in hours that really pass, and say why they differ', () => {
        const was = process.env.TZ;
        try {
            for (const zone of ['Europe/London', 'America/New_York', 'Asia/Tokyo']) {
                process.env.TZ = zone;
                // Sat 27 Mar 2027 to 21:00, Sun 28 Mar from 09:00: 12 on the clock, 11 in bed.
                assert.deepEqual(check([{ date: '2027-03-28', value: '09:00-17:00', type: 'rdw' }], { shifts: { '2027-03-27': '13:00-21:00' } }).errors,
                    ['2027-03-28: only 11 hours’ rest after the 2027-03-27 shift, as the clocks go forward — there must be at least 12 hours’ rest'], zone);
                // Sat 30 Oct to 21:00, Sun 31 Oct from 08:00: 11 on the clock, 12 really. An hour less is still short.
                assert.deepEqual(check([{ date: '2027-10-31', value: '08:00-16:00', type: 'rdw' }], { shifts: { '2027-10-30': '13:00-21:00' } }).errors, [], zone);
                assert.deepEqual(check([{ date: '2027-10-30', value: '13:00-21:00', type: 'shift' }], { shifts: { '2027-10-31': '07:00-15:00' } }).errors,
                    ['2027-10-30: only 11 hours’ rest before the 2027-10-31 shift, as the clocks go back — there must be at least 12 hours’ rest'], zone);
                // The night itself, both ways. The ends are what is measured, so a night either side of the change is as it reads.
                assert.deepEqual(check([{ date: '2027-10-30', value: '19:00-07:00', type: 'shift' }]).errors,
                    ['2027-10-30: shift is 13 hours long, as the clocks go back — the longest allowed is 12 hours'], zone);
                assert.deepEqual(check([{ date: '2027-03-27', value: '19:00-08:00', type: 'shift' }]).errors, [], `${zone}: 13 on the clock, 12 worked`);
                for (const date of ['2027-10-29', '2027-10-31', '2027-03-26', '2027-03-28', '2027-06-15']) {
                    assert.deepEqual(check([{ date, value: '19:00-07:00', type: 'shift' }]).errors, [], `${zone} ${date}`);
                }
            }
        } finally { if (was === undefined) delete process.env.TZ; else process.env.TZ = was; }
    });

    // THE OWNER MAY OVERRIDE THAT NIGHT (25 Dec 2026), and only it: 12 hours by the clock or less, 13 as the clocks go back.
    test('the October night is its own rule: overridden only where the clock itself says 12 hours or less, its rest still checked', () => {
        const night = (/** @type {string} */ value, shifts = {}, date = '2027-10-30') => check([{ date, value, type: 'shift' }], { shifts });
        assert.deepEqual(night('19:00-07:00').broken, ['clocks']);
        assert.deepEqual(night('19:30-07:00').broken, ['clocks'], '12½ hours that night');
        assert.deepEqual(night('20:00-07:00').broken, [], '12 hours that night');
        assert.deepEqual(night('19:00-07:05').broken, ['length'], 'over 12 by the clock: nobody may');
        assert.deepEqual(night('18:00-07:00', {}, '2027-03-27').broken, [], '12 really, as the clocks go forward');
        assert.deepEqual(night('18:00-07:00', {}, '2027-10-23').broken, ['length'], 'any other night');
        const both = night('19:00-07:00', { '2027-10-31': '14:00-22:00' });
        assert.deepEqual([both.broken, both.errors.length, both.failedDates], [['clocks', 'rest'], 2, ['2027-10-30']], 'the short rest after it is said too, or it would be overridden unread');
        assert.deepEqual([canOverride(both.broken), canOverride(['clocks', 'length'])], [true, false]);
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
    // Each row is [the row saved, its neighbours, why it is legal].
    test('the legal cases: the 12-hour boundaries, a fixed type, an exempt Other day, a rest day next door', () => {
        for (const [row, around, why] of /** @type {[any, any, string][]} */ ([
            [{ date: '2026-06-16', value: '10:00-18:00', type: 'shift' }, { shifts: { '2026-06-15': '14:00-22:00' } },
                'exactly 12 hours of rest (22:00 → 10:00) — the boundary is not a breach'],
            [{ date: '2026-06-15', value: '14:00-22:00', type: 'shift' }, { shifts: { '2026-06-16': '10:00-18:00' } }, '…and exactly 12 before the next day'],
            [{ date: '2026-06-15', value: '07:00-19:00', type: 'shift' }, {}, 'exactly 12 hours long'],
            // AL, absence, Spare and Rest Day carry 'AL', 'SICK', 'SPARE', 'RD' — not times. Checking
            // them would compare nonsense and could only ever produce a false refusal. RDW is NOT one
            // of them: it carries the worked times (the next test).
            [{ date: '2026-06-15', value: 'AL', type: 'annual_leave' }, {}, 'a fixed-value type is never time-checked'],
            [{ date: '2026-06-16', value: '02:00-10:00', type: 'shift' }, { shifts: { '2026-06-15': 'TRG' }, base: { '2026-06-15': 'RD' } },
                'an untimed Other day whose base is a rest day is exempt'],
            [{ date: '2026-06-16', value: '02:00-10:00', type: 'shift' }, { shifts: { '2026-06-15': 'RD' } },
                'a rest day next door constrains nothing'],
        ])) assert.deepEqual(check([row], around).errors, [], why);
    });

    test('…and a Rest Day Working day IS, like any shift', () => {
        const { errors } = check([{ date: '2026-06-13', value: '06:00-19:00', type: 'rdw' }]);
        assert.equal(errors.length, 1, 'a 13-hour RDW went unchecked');
        assert.match(errors[0], /shift is 13 hours long — the longest allowed is 12 hours/);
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
        const { errors, failedDates } = checkDayRules({ member: starter, formatDate: fmt, ovByDate: new Map(), toSave: [
            { date: '2026-06-02', type: 'correction' }, { date: '2026-06-03', type: 'shift' }, { date: '2026-06-04', type: 'annual_leave' }] });
        assert.deepEqual(failedDates, ['2026-06-02']);
        assert.deepEqual(errors, ['2026-06-02: before their start date, so a change here would never show on the Calendar']);
    });

    test('an Other day on Christmas Day or Boxing Day is refused, in any year; work there, and Christmas Eve, are not (owner, 21 Nov 2026)', () => {
        const { errors, failedDates } = checkDayRules({ member: { name: 'Any' }, formatDate: fmt, ovByDate: new Map(), toSave: [
            { date: '2026-12-26', type: 'other' }, { date: '2031-12-26', type: 'other' }, { date: '2026-12-25', type: 'other' },
            { date: '2026-12-26', type: 'rdw' }, { date: '2026-12-24', type: 'other' }] });
        assert.deepEqual(failedDates, ['2026-12-26', '2031-12-26', '2026-12-25']);
        assert.deepEqual(errors, ['2026-12-26: an Other day can’t be recorded on Boxing Day',
                                  '2031-12-26: an Other day can’t be recorded on Boxing Day',
                                  '2026-12-25: an Other day can’t be recorded on Christmas Day']);
    });

    test('a Spare turn on Christmas Day or Boxing Day is refused, in any year (owner, 19 Nov 2026)', () => {
        // "Christmas days and Boxing days cannot be spare days even if they fall in a usually spare week."
        const { errors, failedDates } = checkDayRules({ member: { name: 'Any' }, formatDate: fmt, ovByDate: new Map(), toSave: [
            { date: '2026-12-25', type: 'spare_shift' }, { date: '2027-12-26', type: 'spare_shift' },
            { date: '2026-12-24', type: 'spare_shift' }, { date: '2026-12-27', type: 'spare_shift' }] });
        assert.deepEqual(failedDates, ['2026-12-25', '2027-12-26']);
        assert.deepEqual(errors, ['2026-12-25: a Spare turn cannot be recorded on Christmas Day',
                                  '2027-12-26: a Spare turn cannot be recorded on Boxing Day']);
    });

    // The Absence card skips both days ("Christmas Day and Boxing Day skipped", admin-sick.js); the grid's Save
    // refuses them the same way (owner, 16 Dec 2026), unless the absence takes recorded WORK off (owner, 24 Dec 2026). A removal is not in `toSave`, so a saved one can still go.
    test('an absence on Christmas Day or Boxing Day is refused, in any year; the days around them are not', () => {
        const { errors, failedDates } = checkDayRules({ member: { name: 'Any' }, formatDate: fmt, ovByDate: new Map(), toSave: [
            { date: '2026-12-25', type: 'sick' }, { date: '2029-12-26', type: 'sick' },
            { date: '2026-12-24', type: 'sick' }, { date: '2026-12-27', type: 'sick' }, { date: '2026-12-26', type: 'annual_leave' }] });
        assert.deepEqual(failedDates, ['2026-12-25', '2029-12-26']);
        assert.deepEqual(errors, ['2026-12-25: an absence cannot be recorded on Christmas Day',
                                  '2029-12-26: an absence cannot be recorded on Boxing Day']);
    });

    test('an absence over WORK recorded on Boxing Day is taken: the day goes back to leave or rest; over leave or an Other day it is refused', () => {
        const over = (/** @type {any} */ rec) => checkDayRules({ member: { name: 'Any' }, formatDate: fmt, ovByDate: new Map([['2026-12-26', rec]]),
            toSave: [{ date: '2026-12-26', type: 'sick' }] }).errors.length;
        assert.deepEqual([{ type: 'rdw', value: '07:00-15:00' }, { type: 'shift', value: '07:00-15:00' }].map(over), [0, 0]);
        assert.deepEqual([{ type: 'annual_leave', value: 'AL' }, { type: 'correction', value: 'RD' }, { type: 'other', value: 'TRG 09:00-17:00' }].map(over), [1, 1, 1]);
    });

    test('a member with no start date, and an ordinary week, refuse nothing', () => {
        assert.deepEqual(checkDayRules({ member: { name: 'Any' }, formatDate: fmt, ovByDate: new Map(), toSave: [{ date: '2026-06-01', type: 'shift' }] }),
            { errors: [], failedDates: [] });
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

// THE MOST DAYS AT WORK IN A ROW (owner, 24 Dec 2026): 13, and Spare days not yet given a shift are not counted.
describe('checkDaysInARow', () => {
    const day = (/** @type {number} */ n) => `2026-06-${String(n).padStart(2, '0')}`;
    /** `work`: days 1..n of June already at work; `save`: what this save puts on its days, by day.
     *  @param {number[]} work @param {Record<number, string>} save @param {Record<number, string>} [other] */
    const run = (work, save, other = {}) => {
        const before = (/** @type {string} */ iso) => { const n = Number(iso.slice(8)); return !iso.startsWith('2026-06') ? 'RD' : other[n] ?? (work.includes(n) ? '08:00-16:00' : 'RD'); };
        const toSave = Object.entries(save).map(([n, value]) => ({ date: day(Number(n)), value }));
        return checkDaysInARow({ toSave, shiftBefore: before, resolveShift: iso => toSave.find(e => e.date === iso)?.value ?? before(iso),
            formatDate: iso => iso, shiftDate: (iso, delta) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + delta); return d.toISOString().slice(0, 10); } });
    };
    const span = (/** @type {number} */ a, /** @type {number} */ b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

    test('13 in a row is allowed; the 14th is refused, at either end or in the middle', () => {
        assert.deepEqual(run(span(1, 12), { 13: '08:00-16:00' }), { errors: [], failedDates: [], broken: [] });
        for (const [work, on] of /** @type {[number[], number][]} */ ([[span(1, 13), 14], [span(2, 14), 1], [[...span(1, 6), ...span(8, 14)], 7]])) {
            assert.deepEqual(run(work, { [on]: 'RDW' }), { failedDates: [day(on)], broken: ['run'],
                errors: ['2026-06-01 to 2026-06-14: 14 days at work in a row — the most allowed is 13'] }, `day ${on}`);
        }
    });
    test('RDW and an Other day count; a rest day, leave, an absence and an unassigned Spare day each end the run', () => {
        for (const v of ['RDW', '14:00-22:00', 'TRG', 'MEET RDW']) assert.equal(run(span(1, 13), { 14: v }).errors.length, 1, v);
        for (const v of ['RD', 'OFF', 'AL', 'SICK', 'SPARE']) {
            assert.equal(run(span(1, 13), { 14: v }).errors.length, 0, `${v} saved`);
            assert.equal(run(span(1, 13), { 14: 'RDW' }, { 7: v }).errors.length, 0, `${v} in the middle`);
        }
    });
    test('a new time on a day already at work adds nothing, so a long run already saved is not refused', () => {
        assert.equal(run(span(1, 16), { 9: '09:00-17:00' }).errors.length, 0);
        assert.equal(run(span(1, 16), { 9: '09:00-17:00', 17: 'RDW' }).failedDates.join(), day(17), 'and only the day it adds is marked');
    });
    test('one sentence for a run, however many of its days are saved; two runs are two', () => {
        const one = run(span(1, 11), { 14: 'RDW', 12: 'RDW', 13: 'RDW' });
        assert.equal(one.errors.length, 1);
        assert.deepEqual(one.failedDates, [day(12), day(13), day(14)]);
        assert.equal(run([...span(1, 13), ...span(16, 28)], { 14: 'RDW', 29: 'RDW' }).errors.length, 2);
    });
    test('the year is said once, unless the run crosses it', () => {
        const words = (/** @type {string} */ iso) => `${Number(iso.slice(8))} ${iso.slice(5, 7) === '12' ? 'December' : 'January'} ${iso.slice(0, 4)}`;
        const said = (/** @type {number} */ from) => { const days = Array.from({ length: 14 }, (_, i) => new Date(Date.UTC(2026, 11, from + i)).toISOString().slice(0, 10));
            return checkDaysInARow({ toSave: [{ date: days[0] }], resolveShift: iso => (days.includes(iso) ? 'RDW' : 'RD'), shiftBefore: () => 'RD', formatDate: words,
                shiftDate: (iso, delta) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + delta); return d.toISOString().slice(0, 10); } }).errors[0].split(':')[0]; };
        assert.equal(said(1), '1 December to 14 December 2026');
        assert.equal(said(25), '25 December 2026 to 7 January 2027');
    });
    test('a pattern with no rest day at all still answers', () => {
        const all = checkDaysInARow({ toSave: [{ date: day(9) }], resolveShift: () => 'RDW', shiftBefore: () => 'RD', formatDate: iso => iso,
            shiftDate: (iso, delta) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + delta); return d.toISOString().slice(0, 10); } });
        assert.equal(all.errors.length, 1);
    });
});

describe('which rules the admin may override', () => {
    test('the rest, the days in a row and the October night, alone or together; never a shift too long by the clock, and never nothing', () => {
        for (const [broken, ok] of /** @type {[any[], boolean][]} */ ([[['rest'], true], [['run'], true], [['rest', 'run'], true], [['clocks'], true],
            [['length'], false], [['rest', 'length'], false], [[], false]])) assert.equal(canOverride(broken), ok, broken.join('+') || 'none');
    });
    test('checkShiftRules names the rules it broke', () => {
        const next = { shifts: { '2026-06-16': '07:00-15:00' } };
        assert.deepEqual(check([{ date: '2026-06-15', value: '14:00-22:00', type: 'shift' }], next).broken, ['rest']);
        assert.deepEqual(check([{ date: '2026-06-15', value: '06:00-19:00', type: 'shift' }]).broken, ['length']);
        assert.deepEqual(check([{ date: '2026-06-15', value: '06:00-14:00', type: 'shift' }]).broken, []);
    });
    test('the question counts rules, not sentences', () => {
        assert.equal(overrideHeadline('Q. Tester', ['rest']), 'Override this rule for Q.\u00a0Tester?');
        assert.equal(overrideHeadline('Q. Tester', ['rest', 'run']), 'Override these rules for Q.\u00a0Tester?');
    });
});
