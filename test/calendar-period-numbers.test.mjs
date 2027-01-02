// @ts-check
// @lane hygiene
/**
 * calendar-period-numbers.test.mjs — the sums behind "Your period in numbers" (calendar-period-numbers.js), and the
 * sentences that go with them. Every figure is worked out by hand here from an invented member's days, never read back
 * from the module.
 *
 * WHAT IT HOLDS: a day is counted as the Calendar draws it, so each case is a day `dayShown` changes (a change, a
 * Christmas day, a Sunday record the ladder suppresses, a day before a joiner started); hours are start to finish and
 * only where there are times; and a day left out of the hours is named.
 */
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { inventedRow, serveInventedRows } from '../test-fixtures/invented-members.mjs';
import { CONFIG, teamMembers, getBaseShift, getPatternShift, isWorkedShift } from '../roster-data.js';
import { countedAlDates } from '../al-entitlement.js';
import { isCutoffDate } from '../special-days.js';
import { getPeriods } from '../paycalc-periods.js';
import { shiftSpan } from '../team-overlap.js';
import { formatISO } from '../date-format.js';
import { payslipsAt, weeksOf, periodNumbers, yearNumbers, sumDays, whenIs, KINDS, hoursText, hoursSaid, heroLabel, soFarLine, untimedLine, christmasLine, freeLeaveLine } from '../calendar-period-numbers.js';

const M = /** @type {any} */ (inventedRow());
const JOINER = /** @type {any} */ (inventedRow({ name: 'J. Sampler', startDate: new Date(2026, 9, 21) }));
after(serveInventedRows(teamMembers, [M, JOINER]));

const at = (/** @type {string} */ iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
/** Records by day. @param {Record<string, any>} byDay */
const from = byDay => (/** @type {string} */ iso) => byDay[iso] ?? null;
const rec = (/** @type {string} */ date, /** @type {string} */ type, /** @type {string} */ value) => ({ memberName: M.name, date, type, value, source: 'manual' });
/** The payslip paid on 20 November 2026: 18 October to 14 November, over the clocks going back, with no Christmas. */
const PERIODS = getPeriods();
const PERIOD = /** @type {import('../paycalc-periods.js').Period} */ (PERIODS.find(p => formatISO(p.payday) === '2026-11-20'));
const PAST = at('2026-12-20');

/** What the base roster alone comes to, worked out from `getBaseShift` day by day. */
function byHand(/** @type {any} */ member, /** @type {string} */ a, /** @type {string} */ b) {
    let mins = 0, days = 0, total = 0;
    for (let d = at(a); d <= at(b); d.setDate(d.getDate() + 1)) {
        total++;
        const shift = getBaseShift(member, d);
        if (!isWorkedShift(shift)) continue;
        const [s, e] = shift.split('-').map((/** @type {string} */ t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3)));
        mins += e > s ? e - s : e + 1440 - s;
        days++;
    }
    return { mins, days, total };
}

describe('a payslip’s dates', () => {
    it('are four weeks, Sunday to Saturday, ending on the cut-off', () => {
        const { parts } = periodNumbers({ member: M, period: PERIOD, recordFor: from({}), today: PAST });
        assert.deepEqual(parts.map(p => [formatISO(p.start), formatISO(p.end)]), [
            ['2026-10-18', '2026-10-24'], ['2026-10-25', '2026-10-31'], ['2026-11-01', '2026-11-07'], ['2026-11-08', '2026-11-14']]);
        assert.ok(isCutoffDate(parts[3].end), 'the Calendar’s ✂️ is on the last of them');
        assert.ok(parts.every(p => p.start.getDay() === 0 && p.end.getDay() === 6 && p.sum.days === 7));
    });

    it('come to the base roster’s own hours when nothing was changed', () => {
        const want = byHand(M, '2026-10-18', '2026-11-14');
        const { sum, parts, when, soFar } = periodNumbers({ member: M, period: PERIOD, recordFor: from({}), today: PAST });
        assert.ok(want.mins > 0, 'the invented member works');
        assert.deepEqual([sum.mins, sum.timedDays, sum.days], [want.mins, want.days, 28]);
        assert.equal(parts.reduce((t, p) => t + p.sum.mins, 0), sum.mins, 'the weeks add up to the whole');
        assert.equal(KINDS.reduce((t, k) => t + sum.kinds[k], 0), 28, 'every day is one kind, once');
        assert.deepEqual([when, soFar], ['past', null]);
    });

    it('count a day as the Calendar draws it once a change is on it', () => {
        const [a, b, c] = ['2026-11-03', '2026-11-04', '2026-11-05'];   // three days due at work
        assert.equal(sumDays(M, at(a), at(c), from({})).kinds.early, 3);
        const sum = sumDays(M, at(a), at(c), from({
            [a]: rec(a, 'shift', '22:00-06:30'), [b]: rec(b, 'annual_leave', 'AL'), [c]: rec(c, 'sick', 'SICK') }));
        assert.deepEqual([sum.kinds.night, sum.kinds.al, sum.kinds.sick, sum.kinds.early], [1, 1, 1, 0]);
        assert.equal(sum.mins, 510, 'a shift past midnight is 8h 30m, all of it the day it starts');
        assert.equal(sum.timedDays, 1);
        // An absence on a rest day is not drawn (the Calendar keeps the rest day), so it is not counted here.
        assert.deepEqual(sumDays(M, at('2026-11-02'), at('2026-11-02'), from({ '2026-11-02': rec('2026-11-02', 'sick', 'SICK') })).kinds.rest, 1);
    });

    it('leave out, and name, a day with no times', () => {
        const [a, b, c, d] = ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05'];
        const sum = sumDays(M, at(a), at(d), from({
            [a]: rec(a, 'spare_shift', 'SPARE'), [b]: rec(b, 'spare_shift', 'SPARE'), [c]: rec(c, 'other', 'MEET'), [d]: rec(d, 'rdw', '09:00-17:00') }));
        assert.equal(sum.kinds.spare, 2);
        assert.equal(sum.untimed.Spare, 2);
        assert.equal(sum.untimed.Meeting, 1, 'a Meeting shows no roster time, so it adds none');
        assert.match(untimedLine(sum), /^Not in the hours: 2 Spare days and 1 Meeting day, which have/);
        assert.deepEqual([sum.kinds.rdw, sum.mins, sum.timedDays], [1, 480, 1], 'Rest Day Working with its times is in the hours');
        const plain = sumDays(M, at(a), at(a), from({ [a]: rec(a, 'rdw', 'RDW') }));
        assert.equal(untimedLine(plain), 'Not in the hours: 1 Rest Day Working day, which has no times on the calendar.');
        // A record nobody can read is shown as Unknown, so it is named like any other day the hours leave out.
        const odd = sumDays(M, at(a), at(a), from({ [a]: rec(a, 'shift', '07:00-1500') }));
        assert.deepEqual([odd.kinds.unknown, odd.mins], [1, 0]);
        assert.equal(untimedLine(odd), 'Not in the hours: 1 Unknown day, which has no times on the calendar.');
    });

    it('never count a day before a joiner started, as Rest or anything else', () => {
        const joined = periodNumbers({ member: JOINER, period: PERIOD, recordFor: from({}), today: PAST });
        assert.deepEqual(joined.parts.map(p => p.sum.days), [4, 7, 7, 7], 'the first week from 21 October');
        const before = sumDays(JOINER, at('2026-08-30'), at('2026-09-26'), from({ '2026-09-01': rec('2026-09-01', 'shift', '09:00-17:00') }));
        assert.deepEqual([before.days, before.mins], [0, 0], 'not even a record there is drawn');
    });
});

describe('the payslip paid on a day', () => {
    const iso = (/** @type {import('../calendar-period-numbers.js').Payslip|null|undefined} */ p) => p && [p.start, p.cutoff, p.payday].map(formatISO);
    it('has the dates the Pay Calculator gives it, for every payday it holds', () => {
        for (const p of PERIODS) assert.deepEqual(iso(payslipsAt(formatISO(p.payday))?.slip), iso(p), formatISO(p.payday));
        assert.ok(PERIODS.length > 30, 'premise: the calculator holds years of them');
    });
    it('has the ones either side, over a new year too', () => {
        const at15 = payslipsAt('2027-01-15');
        assert.deepEqual([iso(at15?.before)?.[2], iso(at15?.after)?.[2]], ['2026-12-18', '2027-02-12']);
        for (const [i, p] of PERIODS.entries()) {
            const { before, after } = /** @type {any} */ (payslipsAt(formatISO(p.payday)));
            if (i > 0) assert.deepEqual(iso(before), iso(PERIODS[i - 1]));
            if (i < PERIODS.length - 1) assert.deepEqual(iso(after), iso(PERIODS[i + 1]));
        }
    });
    it('is nothing on a day that is not a payday, its own cut-off among them', () => {
        assert.equal(payslipsAt('2026-11-14'), null);
        assert.equal(payslipsAt('2026-11-19'), null);
    });
    it('is four weeks that touch, across both clock changes', () => {
        for (const payday of ['2026-04-10', '2026-11-20']) {
            const slip = /** @type {any} */ (payslipsAt(payday)).slip;
            const days = weeksOf(slip).flatMap(w => [formatISO(w.start), formatISO(w.end)]);
            assert.equal(days.length, 8);
            assert.deepEqual([days[0], days[7]], [formatISO(slip.start), formatISO(slip.cutoff)]);
            assert.equal(new Set(days).size, 8);
        }
    });
});

describe('while the dates are running', () => {
    const today = at('2026-11-11');
    it('“so far” stops at yesterday, and one week is this week', () => {
        const { when, soFar, sum, parts } = periodNumbers({ member: M, period: PERIOD, recordFor: from({}), today });
        const want = byHand(M, '2026-10-18', '2026-11-10');
        assert.equal(when, 'now');
        assert.deepEqual([soFar?.mins, soFar?.timedDays, soFar?.days], [want.mins, want.days, 24]);
        assert.ok(sum.mins > (soFar?.mins ?? 0));
        assert.deepEqual(parts.map(p => p.now), [false, false, false, true]);
    });

    it('the first day has nothing behind it, and the last day is still running', () => {
        const first = periodNumbers({ member: M, period: PERIOD, recordFor: from({}), today: PERIOD.start });
        assert.equal(first.soFar?.days, 0);
        assert.equal(soFarLine(first.soFar), 'Up to yesterday: none yet');
        assert.equal(periodNumbers({ member: M, period: PERIOD, recordFor: from({}), today: PERIOD.cutoff }).when, 'now');
        assert.equal(whenIs(PERIOD.start, PERIOD.cutoff, at('2026-11-15')), 'past');
        assert.equal(whenIs(PERIOD.start, PERIOD.cutoff, at('2026-10-17')), 'future');
        // A clock is not a date: 23:59 on the last day is the last day.
        assert.equal(whenIs(PERIOD.start, PERIOD.cutoff, new Date(2026, 10, 14, 23, 59)), 'now');
    });
});

describe('Christmas', () => {
    it('counts pattern leave on 25 and 26 December as leave, and says how many of it', () => {
        // Due at work on the 25th and at rest on the 26th, by the invented member's own pattern.
        assert.deepEqual([25, 26].map(n => isWorkedShift(getPatternShift(M, new Date(2026, 11, n)))), [true, false]);
        const sum = sumDays(M, at('2026-12-25'), at('2026-12-26'), from({}));
        assert.deepEqual([sum.kinds.al, sum.christmas, sum.kinds.rest, sum.mins], [1, 1, 1, 0]);
        // Boxing Day worked is work, and no longer leave.
        const worked = sumDays(M, at('2026-12-26'), at('2026-12-26'), from({ '2026-12-26': rec('2026-12-26', 'rdw', '08:00-16:00') }));
        assert.deepEqual([worked.kinds.rdw, worked.christmas, worked.mins], [1, 0, 480]);
        // Leave somebody RECORDED on the 25th is Christmas leave too, as the day panel says; the same leave a day earlier is not.
        const booked = sumDays(M, at('2026-12-24'), at('2026-12-25'), from(Object.fromEntries(['2026-12-24', '2026-12-25'].map(d => [d, rec(d, 'annual_leave', 'AL')]))));
        assert.deepEqual([booked.kinds.al, booked.christmas], [2, 1]);
    });

    it('says it in the singular, the plural and among other leave', () => {
        const s = (/** @type {number} */ christmas, /** @type {number} */ al) => /** @type {any} */ ({ christmas, kinds: { al } });
        assert.equal(christmasLine(s(0, 3)), '');
        assert.equal(christmasLine(s(1, 1)), 'The Annual Leave day is Christmas leave, which doesn’t come off your allowance.');
        assert.equal(christmasLine(s(2, 2)), 'The 2 Annual Leave days are Christmas leave, which doesn’t come off your allowance.');
        assert.equal(christmasLine(s(1, 4)), 'One of the Annual Leave days is Christmas leave, which doesn’t come off your allowance.');
        assert.equal(christmasLine(s(2, 7)), '2 of the Annual Leave days are Christmas leave, which doesn’t come off your allowance.');
    });
});

// A SPARE WEEK USES AT MOST FOUR (owner): the sheet said "6 Annual Leave" of a week the leave panel takes four for, and nothing why (2 Jan 2027).
describe('a Spare week of leave', () => {
    const DAYS = ['2026-02-09', '2026-02-10', '2026-02-11', '2026-02-12', '2026-02-13', '2026-02-14'];
    const S = Array.from({ length: CONFIG.MAIN_ROSTER_WEEKS }, (_, w) => inventedRow({ name: M.name, rosterType: 'main', role: 'CEA', currentWeek: w + 1 }))
        .find(m => DAYS.every(d => getBaseShift(m, at(d)) === 'SPARE'));
    const off = (/** @type {string[]} */ days) => from(Object.fromEntries(days.map(d => [d, rec(d, 'annual_leave', 'AL')])));
    const sum = (/** @type {string[]} */ days, member = S) => sumDays(/** @type {any} */ (member), at('2026-02-08'), at('2026-02-14'), off(days));

    it('the tile counts the six the grid draws, and the note says which cost nothing, by the allowance’s own rule', () => {
        assert.ok(S, 'premise: some week of the main line is Spare from 9 to 14 February 2026');
        const counted = countedAlDates({ overrides: DAYS.map(d => rec(d, 'annual_leave', 'AL')), member: /** @type {any} */ (S), year: 2026 }).size;
        assert.deepEqual([sum(DAYS).kinds.al, sum(DAYS).pastFour, counted], [6, 2, 4]);
        assert.equal(freeLeaveLine(sum(DAYS)), '2 of the Annual Leave days don’t come off your allowance: a Spare week uses at most 4 days.');
        assert.equal(freeLeaveLine(sum(DAYS.slice(1))), 'One of the Annual Leave days doesn’t come off your allowance: a Spare week uses at most 4 days.');
        assert.equal(freeLeaveLine(sum(DAYS.slice(2))), '', 'four, and all four cost');
        assert.equal(sum(DAYS, { ...S, role: 'Dispatcher' }).pastFour, 0, 'a Dispatcher’s Spare days cost one each');
    });

    it('beside Christmas leave, both are said, and no day twice', () => {
        const both = { ...sum(DAYS), christmas: 1, kinds: { ...sum(DAYS).kinds, al: 7 } };
        assert.equal(freeLeaveLine(both), 'One of the Annual Leave days is Christmas leave, which doesn’t come off your allowance. '
            + '2 of the Annual Leave days don’t come off your allowance: a Spare week uses at most 4 days.');
        const closed = sumDays(M, at('2026-12-25'), at('2026-12-26'), from({}));
        assert.deepEqual([closed.pastFour, closed.onRest], [0, 0]);
    });

    it('leave over a rest day is free for that reason, never put down to a Spare week', () => {
        const rest = Array.from({ length: 60 }, (_, i) => new Date(2026, 1, 15 + i, 12)).filter(d => d.getDay() !== 0 && getBaseShift(/** @type {any} */ (S), d) === 'RD').slice(0, 2);
        const over = (/** @type {Date[]} */ days) => sumDays(/** @type {any} */ (S), rest[0], rest[1],
            from(Object.fromEntries(days.map(d => [formatISO(d), { ...rec(formatISO(d), 'annual_leave', 'AL'), replacedType: 'rdw' }]))));
        assert.equal(freeLeaveLine(over(rest)), '2 of the Annual Leave days don’t come off your allowance: they fall on rest days.');
        assert.equal(freeLeaveLine(over(rest.slice(0, 1))), 'One of the Annual Leave days doesn’t come off your allowance: it falls on a rest day.');
        assert.equal(freeLeaveLine({ ...sum(DAYS), onRest: 1 }), '2 of the Annual Leave days don’t come off your allowance: a Spare week uses at most 4 days. '
            + 'One of the Annual Leave days doesn’t come off your allowance: it falls on a rest day.');
    });
});

describe('a tax year’s payslips', () => {
    it('are one part each, and add up to the whole run', () => {
        const i = PERIODS.indexOf(PERIOD);
        const periods = PERIODS.slice(i - 2, i + 1);
        const { parts, sum } = yearNumbers({ member: M, periods, recordFor: from({}), today: PAST });
        assert.equal(parts.length, 3);
        assert.deepEqual(parts.map(p => p.sum.mins), [byHand(M, '2026-08-23', '2026-09-19').mins, byHand(M, '2026-09-20', '2026-10-17').mins, byHand(M, '2026-10-18', '2026-11-14').mins]);
        assert.equal(sum.mins, parts.reduce((t, p) => t + p.sum.mins, 0));
        assert.equal(sum.days, 84, 'across the clocks going back, every day once');
    });
});

describe('the words', () => {
    it('write hours as the Pay Calculator does, and say them in full', () => {
        assert.deepEqual([0, 480, 510, 7970, 72245].map(hoursText), ['0h', '8h', '8h 30m', '132h 50m', '1,204h 5m']);
        assert.deepEqual([60, 61, 510, 480].map(hoursSaid), ['1 hour', '1 hour 1 minute', '8 hours 30 minutes', '8 hours']);
        assert.deepEqual(['past', 'now', 'future'].map(w => heroLabel(/** @type {any} */ (w))), ['Hours worked', 'Hours worked, and to come', 'Hours to come']);
        assert.equal(soFarLine(null), '');
        assert.equal(soFarLine(/** @type {any} */ ({ mins: 510, timedDays: 1 })), 'Up to yesterday: 8h 30m over 1 day');
        assert.equal(soFarLine(/** @type {any} */ ({ mins: 960, timedDays: 2 })), 'Up to yesterday: 16h over 2 days');
    });

    it('name every kind of day the hours leave out', () => {
        const u = (/** @type {Record<string, number>} */ untimed) => untimedLine(/** @type {any} */ ({ untimed }));
        assert.equal(u({}), '');
        assert.equal(u({ Spare: 1 }), 'Not in the hours: 1 Spare day, which has no times on the calendar.');
        assert.equal(u({ Spare: 2, Training: 1, Team: 1 }), 'Not in the hours: 2 Spare days, 1 Training day and 1 Team day, which have no times on the calendar.');
    });

    it('agrees with the one reading of a shift’s length', () => {
        assert.deepEqual(shiftSpan('22:00-06:30'), { start: 1320, end: 1830 });
    });
});
