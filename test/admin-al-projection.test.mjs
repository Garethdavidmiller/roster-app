// @lane hygiene
/**
 * admin-al-projection.test.mjs — the three layers of an AL booking must agree.
 * Run: node scripts/run-tests.mjs test/admin-al-projection.test.mjs   (part of `npm run test:hygiene`)
 *
 * WHAT THIS PINS
 *
 * v23.78 shipped the swapped-day question wired only to the WRITE, so the preview, the
 * over-entitlement warning and the save could each describe the same booking differently. The tests
 * below are the three statements that were false, written as the external review described them:
 *
 *   1. a newly declared swapped rest day MUST reach the over-entitlement projection;
 *   2. nothing may be reported as "skipped" when the save is going to count it;
 *   3. the two surfaces must ask about the same days.
 *
 * Every one of them fails against the v23.78 rule (`consumesEntitlement` alone), which is the only
 * reason to believe they are protecting anything.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { getBaseShift, getPatternShift, isWorkedShift, CONFIG } from '../roster-data.js';
import { getBankHolidays, isBankHoliday } from '../special-days.js';
import { inventedAtWorkOn, inventedRow } from '../test-fixtures/invented-members.mjs';
import { formatISO } from '../date-format.js';
import { projectAlBooking, projectAlOverage, bookingOverage, overridesAfterSave, lieuGoesWords, rangeSundayCorrections, rangeWorkedSundays, workedSundayWords, projectAbsenceRange, yearShiftWords, deleteYearWords, deleteYearsSaid, alsoNote, sundayShiftWords,
    rangeSkippedDays } from '../admin-al-projection.js';
import { consumesEntitlement, countedAlDates, entitlementFor, allowanceYearsReached } from '../al-entitlement.js';
import { isRestShift } from '../override-utils.js';
import { planAlWeekSave, planAlDelete, weekYearWords } from '../admin-al-week-save.js';

// An INVENTED member on fixed pattern 1, the Mon–Fri 12:00–19:00 line: every weekend is a rest day and every weekday is
// worked, which makes "working day" and "rest day" unambiguous without any override at all.
const fixedCea = { name: 'F. Fixture', role: 'CEA', rosterType: 'fixed', currentWeek: 1 };
const MON = '2026-06-15';   // working
const SAT = '2026-06-13';   // base rest day
const SUN = '2026-06-14';   // Sunday — never holds AL
const NO_OV = new Map();

/** An invented Dispatcher, and a 2026 bank holiday (no Sunday, not Christmas) their own pattern works, or rests. */
const dispatcherOnBankHoliday = (works = true) => {
    const noon = (/** @type {string} */ iso) => new Date(`${iso}T12:00:00`);
    for (let currentWeek = 1; currentWeek <= CONFIG.DISPATCHER_ROSTER_WEEKS; currentWeek++) {
        const disp = inventedRow({ name: 'D. Example', role: 'Dispatcher', rosterType: 'dispatcher', currentWeek });
        const bh = getBankHolidays(2026).map(formatISO).find(iso => noon(iso).getMonth() < 11 && noon(iso).getDay() !== 0
            && isWorkedShift(getBaseShift(disp, noon(iso))) === works);
        if (bh) return { disp, bh };
    }
    throw new Error('no week of the Dispatcher line fits the case');
};

/**
 * The over-allowance answer for a booking, through the range card's own composition (`bookingOverage`, which
 * admin-al.js `overageFor` calls): the projection, the overrides as the save leaves them, then the check.
 * @param {{ member: any, overrides: any[], dates: string[], swapAnswers?: Map<string, boolean>|null, memberName?: string,
 *           figuresUnchecked?: boolean, figuresLastChecked?: boolean }} args
 * @returns {any}
 */
function overageOfBooking({ member, overrides, dates, swapAnswers = null, memberName = member.name, ...flags }) {
    const ovByDate = new Map(overrides.filter(o => o.memberName === member.name).map(o => [o.date, o]));
    return bookingOverage({ member, memberName, overrides, projection: projectAlBooking({ member, dates, ovByDate, swapAnswers }), ...flags });
}

// THE TWO SURFACES' RULES (owner, 30 Nov 2026)
// The range card SKIPS every rest day it would have asked about (`skipRestDays`), and the week grid warns about
// a rest day RECORDED on the day too (`askRecordedRest`). Off, both answers are as before: the leave sheet reads it.
describe('projectAlBooking — the range skips rest days, the grid warns about recorded ones', () => {
    test('skipRestDays: the rest day is skipped as answered "free", nothing waits, and a swap answer is not read', () => {
        const p = projectAlBooking({ member: fixedCea, dates: [MON, SAT], ovByDate: NO_OV, skipRestDays: true,
            swapAnswers: new Map([[SAT, true]]) });
        assert.deepEqual(p.unanswered, []);
        assert.deepEqual(p.writing, [MON]);
        assert.deepEqual(p.consuming, [MON]);
        assert.deepEqual(p.answeredFree, [SAT], 'named by the receipt as a rest day, nothing recorded');
        assert.deepEqual(p.skipped, [SAT]);
    });

    test('askRecordedRest: a working day with a rest day recorded on it is asked; accepted, it is written and counts', () => {
        const setRest = new Map([[MON, { id: 'c', date: MON, type: 'correction', value: 'RD' }]]);
        const open = projectAlBooking({ member: fixedCea, dates: [MON], ovByDate: setRest, askRecordedRest: true });
        assert.deepEqual(open.unanswered, [MON]);
        const yes = projectAlBooking({ member: fixedCea, dates: [MON], ovByDate: setRest, askRecordedRest: true, swapAnswers: new Map([[MON, true]]) });
        assert.deepEqual([yes.writing, yes.consuming], [[MON], [MON]]);
        assert.equal(yes.writes[0].swapped, true);
        // CONTROL: without the option the day is not asked (the leave sheet's answer), and is skipped as not worked.
        const off = projectAlBooking({ member: fixedCea, dates: [MON], ovByDate: setRest });
        assert.deepEqual([off.asked, off.unanswered, off.skipped], [[], [], [MON]]);
    });
});

describe('projectAlBooking — a declared swap reaches every layer', () => {
    test('an unanswered rest day is neither counted nor skipped, nor answered free — it blocks the save instead', () => {
        for (const swapAnswers of [null, new Map()]) {
            const p = projectAlBooking({ member: fixedCea, dates: [MON, SAT], ovByDate: NO_OV, swapAnswers });
            assert.deepEqual(p.unanswered, [SAT]);
            assert.deepEqual(p.consuming, [MON]);
            // THE POINT: it must not be reported as skipped either. It has no answer yet, and a
            // date the reader is about to decide is not a date the app has decided.
            assert.equal(p.skipped.length, 0, 'an unanswered day is a question, not a skip');
            assert.deepEqual(p.answeredFree, []);
        }
    });

    test('answered SWAPPED: the rest day consumes, and is never called skipped', () => {
        const p = projectAlBooking({
            member: fixedCea, dates: [MON, SAT], ovByDate: NO_OV,
            swapAnswers: new Map([[SAT, true]]),
        });
        assert.deepEqual(p.consuming.sort(), [SAT, MON].sort());
        assert.equal(p.consuming.length, 2);
        assert.equal(p.skipped.length, 0, 'nothing may say "skipped" about a day Save will count');
        assert.deepEqual(p.answeredFree, [], 'nor "answered free"');
        assert.deepEqual(p.writing.sort(), [SAT, MON].sort(), 'it is written');
        // And the v23.78 rule — the one this replaces — still says the opposite about that day,
        // which is what made the defect invisible.
        assert.equal(consumesEntitlement(fixedCea, SAT, NO_OV), false);
    });

    test('WRITING is every day the save will touch, and a FREE answer is not one of them', () => {
        // Added by the v23.82 regression sweep, which found this half of the contract unasserted:
        // making `writing.push` conditional on the day having been ASKED left all eleven tests
        // green. `counts.writing` decides whether the range card's Save writes anything
        // (admin-range-booking.js `_plan`), so a wrong count there is a save that does or does not happen.
        //
        // WRITTEN AND CHARGED ARE TWO QUESTIONS, and the three answers here are all different.
        // MON is contracted: written, and it costs a day. SAT is a base rest day answered "no swap",
        // and the save writes NOTHING on it — the rule al-swapped-days.js exists for, since a stray
        // booking on a genuine rest day is what the whole question is there to stop. SUN is skipped
        // for a different reason again: Sundays cannot hold annual leave at all.
        const p = projectAlBooking({
            member: fixedCea, dates: [MON, SAT, SUN], ovByDate: NO_OV,
            swapAnswers: new Map([[SAT, false]]),
        });
        assert.deepEqual(p.writing, [MON], 'only the contracted day is written');
        assert.equal(p.writing.length, 1);
        assert.deepEqual(p.skipped.sort(), [SAT, SUN].sort(), 'both free days are written nowhere');
        assert.deepEqual(p.freeWritten, [], 'nothing here is written free of charge');
        // …and the answer is told apart from the Sunday nobody was asked about (`answeredFree`, below).
        assert.deepEqual(p.consuming, [MON], 'the free answer costs nothing');
        assert.deepEqual(p.answeredFree, [SAT]);
        assert.equal(p.answeredFree.length, 1);
        assert.equal(p.skipped.length, 2);
        for (const d of p.answeredFree) assert.equal(p.consuming.includes(d), false);
    });

    test('no member, no projection — and no throw', () => {
        const p = projectAlBooking({ member: null, dates: [MON] });
        assert.equal(p.writing.length, 0);
        assert.equal(p.asked.length, 0);
    });
});

describe('alreadyBooked — leave written again is not a new day (review, Nov 2026)', () => {
    const TUE = '2026-06-16', WED = '2026-06-17';
    const leave = (/** @type {string} */ date, /** @type {Record<string, any>} */ extra = {}) =>
        ({ id: `l${date}`, memberName: fixedCea.name, date, type: 'annual_leave', value: 'AL', source: 'manual', createdAt: { seconds: 1 }, ...extra });

    test('two of three working days already leave: they are counted, and named as already booked', () => {
        const ovByDate = new Map([[MON, leave(MON)], [TUE, leave(TUE)]]);
        const p = projectAlBooking({ member: fixedCea, dates: [MON, TUE, WED], ovByDate });
        assert.deepEqual(p.consuming, [MON, TUE, WED], 'the over-allowance check is unchanged: every day still costs');
        assert.deepEqual(p.alreadyBooked, [MON, TUE]);
        assert.equal(p.alreadyBooked.length, 2);
    });

    test('a rest day whose free leave is answered SWAPPED is a new day spent, not one already booked', () => {
        const ovByDate = new Map([[SAT, leave(SAT)]]);
        assert.equal(consumesEntitlement(fixedCea, SAT, ovByDate), false, 'premise: the leave there costs nothing now');
        const p = projectAlBooking({ member: fixedCea, dates: [SAT], ovByDate, swapAnswers: new Map([[SAT, true]]) });
        assert.deepEqual(p.consuming, [SAT]);
        assert.deepEqual(p.alreadyBooked, [], 'its cost changes, so the balance falls by it');
    });

    test('a shift on the day, or nothing, is a new day', () => {
        const ovByDate = new Map([[MON, { ...leave(MON), type: 'shift', value: '12:00-19:00' }]]);
        const p = projectAlBooking({ member: fixedCea, dates: [MON, TUE], ovByDate });
        assert.deepEqual(p.alreadyBooked, []);
    });
});

describe('projectAlOverage — the warning the manager did not get', () => {
    // ONE day of entitlement left: a CEA's 2026 allowance is 32 and 31 days are already recorded.
    // Weekdays only, walked forward from 2 March until there are exactly 31 — the fixed Mon–Fri line
    // works every one of them, so each is unambiguously a consuming day with no override needed.
    const usedDates = [];
    for (let d = new Date('2026-03-02T00:00:00'); usedDates.length < 31; d.setDate(d.getDate() + 1)) {
        const dow = d.getDay();
        if (dow !== 0 && dow !== 6) usedDates.push(formatISO(d));
    }
    const existing = usedDates.map((date, i) => ({
        id: 'x' + i, memberName: 'F. Fixture', type: 'annual_leave', date, value: 'AL',
    }));

    test('THE REGRESSION: one day left, a working day AND a declared swapped rest day → the bar appears', () => {
        const overage = overageOfBooking({
            member: fixedCea, overrides: existing, dates: [MON, SAT], swapAnswers: new Map([[SAT, true]]),
        });
        assert.ok(overage, 'two consuming days against one remaining must raise the confirmation');
        assert.equal(overage.headline, 'F. Fixture will be 1 day over their 2026 annual leave allowance', '31 + 2 against 32');
    });

    // THE MEMBER'S OWN DAY, NOT A COLLEAGUE'S ON THE SAME DATE (24 Dec 2026): what the leave replaces is read from every
    // override the page holds. Read without the name, a colleague's Rest Day Working made this member's leave free.
    test('a colleague\'s record on the same date changes nothing: the second day over is still over', () => {
        const colleague = { id: 'other', memberName: 'C. Colleague', date: MON, type: 'rdw', value: '08:00-16:00' };
        const TUE = '2026-06-16';
        assert.equal(overageOfBooking({ member: fixedCea, overrides: [...existing, colleague], dates: [MON, TUE] })?.over, 1);
    });

    test('and WITHOUT the answer the projection is one day, so the same booking does not warn', () => {
        // Not a defect: an unanswered day cannot be saved at all. This is here to show the two
        // figures genuinely differ, which is what made the v23.78 bug silent.
        const p = projectAlBooking({ member: fixedCea, dates: [MON, SAT], ovByDate: NO_OV });
        assert.deepEqual(p.consuming, [MON]);
        // …and the check the name promises, which this never ran (test audit, 7 Nov 2026).
        assert.equal(overageOfBooking({ member: fixedCea, overrides: existing, dates: [MON, SAT] }), null,
            'one consuming day against one remaining must fit');
    });

    test('premise: the fixture leaves exactly ONE day of the year\'s allowance', () => {
        // Every case in this block assumes it, and nothing checked it (test audit, 7 Nov 2026).
        assert.equal(entitlementFor(fixedCea, '2026', existing), usedDates.length + 1);
        assert.equal(countedAlDates({ overrides: existing, member: fixedCea, year: '2026' }).size, usedDates.length);
    });

    // @guards projection-skips-null-year
    test('no entitlement on record → no bar, and no throw', () => {
        // On the Mon–Fri line, so the booking really spends a day and the year is judged — a rest day would
        // spend nothing, and the check would never reach the missing figure.
        const stranger = { name: 'X. Unknown', role: 'Management', rosterType: 'fixed', currentWeek: 1 };
        assert.deepEqual(projectAlBooking({ member: stranger, dates: [MON], ovByDate: NO_OV }).consuming, [MON], 'premise: the day costs');
        assert.equal(entitlementFor(stranger, 2026, []), null, 'premise: no figure on record');
        assert.equal(overageOfBooking({ member: stranger, overrides: [], dates: [MON] }), null);
    });

    // `after` is the only picture the check reads. Omitted, it would have to answer null — "no bar" — and a
    // caller that forgot it would pass every over-allowance save in silence, so it refuses loudly instead.
    test('a call without the after picture is refused, never answered "no bar"', () => {
        assert.throws(() => projectAlOverage(/** @type {any} */ ({ member: fixedCea, memberName: 'F. Fixture',
            overrides: existing, consuming: [MON, SAT] })), /`after`/);
        // …while a call with no member is still nothing to judge.
        assert.equal(projectAlOverage(/** @type {any} */ ({ member: null, memberName: '', overrides: [], consuming: [] })), null);
    });

    // Review, 30 Nov 2026: Admin checked a booking against the code's allowance when the clerks' figures could not be
    // read, or had not arrived, so a stored LOWER figure let a booking go over with no bar. Unknown, it warns.
    test('the clerks’ figures unchecked: a booking that spends a day WARNS, even inside the code’s allowance', () => {
        const p = projectAlBooking({ member: fixedCea, dates: [MON], ovByDate: NO_OV });
        const args = { member: fixedCea, memberName: 'F. Fixture', overrides: existing, consuming: p.consuming,
            after: overridesAfterSave(existing, { memberName: 'F. Fixture', writes: p.writes }) };
        assert.equal(projectAlOverage(args), null, 'premise: it fits the code’s figure');
        const warned = /** @type {any} */ (projectAlOverage({ ...args, figuresUnchecked: true }));
        assert.ok(warned, 'a booking checked against a figure the page has not got must not pass in silence');
        assert.equal(warned.unchecked, true);
        assert.equal(warned.over, 0);
        assert.equal(warned.headline, 'F. Fixture’s 2026 allowance couldn’t be checked against the clerks’ leave sheet');
        assert.equal(warned.detail, `By the app’s own figure: ${usedDates.length + 1} days used of ${usedDates.length + 1} allowed in 2026. The sheet’s figure may be different.`);
        // …a real overage is said as one, unchecked or not.
        const two = projectAlBooking({ member: fixedCea, dates: [MON, SAT], ovByDate: NO_OV, swapAnswers: new Map([[SAT, true]]) });
        const over = /** @type {any} */ (projectAlOverage({ member: fixedCea, memberName: 'F. Fixture', overrides: existing, consuming: two.consuming,
            after: overridesAfterSave(existing, { memberName: 'F. Fixture', writes: two.writes }), figuresUnchecked: true }));
        assert.match(over.headline, /will be 1 day over/);
    });

    test('the week grid’s save is checked the same way: unchecked figures, a day spent, a warning', () => {
        const toSave = [{ date: MON, type: 'annual_leave', value: 'AL' }];
        const plan = (/** @type {boolean} */ figuresUnchecked) => planAlWeekSave({ member: fixedCea, memberName: 'F. Fixture', toSave,
            ovByDate: NO_OV, overrides: existing, figuresUnchecked });
        assert.equal(plan(false).overage, null, 'premise: it fits the code’s figure');
        assert.equal(plan(true).overage?.unchecked, true);
        // External review of v27.70: a figure held from an earlier read that the latest could not refresh ('stale') is
        // warned about as that — the last known figure — never as the app's own.
        const stale = planAlWeekSave({ member: fixedCea, memberName: 'F. Fixture', toSave, ovByDate: NO_OV, overrides: existing,
            figuresUnchecked: true, figuresLastChecked: true }).overage;
        assert.equal(stale?.unchecked, true);
        assert.equal(stale?.headline, 'F. Fixture’s 2026 allowance couldn’t be checked against the clerks’ leave sheet');
        assert.equal(stale?.detail, `By the allowance when last checked: ${usedDates.length + 1} days used of ${usedDates.length + 1} allowed in 2026. The sheet may have changed since.`);
    });

    // A booking over New Year can leave the FIRST year unchecked and the second over outright: the warning that says what
    // is known goes first. Returned at the first year, "couldn’t be checked" hid a real overage (24 Dec 2026).
    test('the clerks’ figures unchecked: a later year over outright is said before an earlier one that only could not be checked', () => {
        const LATE = '2026-12-31', EARLY = '2027-01-04';   // a Thursday and a Monday, both worked on the Mon–Fri line
        /** @type {any[]} */ const full2027 = [];
        for (let d = new Date('2027-03-01T00:00:00'); full2027.length < 32; d.setDate(d.getDate() + 1)) {
            if (d.getDay() !== 0 && d.getDay() !== 6) full2027.push({ id: 'f' + full2027.length, memberName: 'F. Fixture', type: 'annual_leave', date: formatISO(d), value: 'AL' });
        }
        const over = overageOfBooking({ member: fixedCea, overrides: full2027, dates: [LATE, EARLY], figuresUnchecked: true });
        assert.equal(over?.headline, 'F. Fixture will be 1 day over their 2027 annual leave allowance');
        assert.equal(over?.over, 1);
        // CONTROL: with room in 2027 too, the first year taken from is the one warned about.
        const unsure = overageOfBooking({ member: fixedCea, overrides: full2027.slice(5), dates: [LATE, EARLY], figuresUnchecked: true });
        assert.equal(unsure?.headline, 'F. Fixture’s 2026 allowance couldn’t be checked against the clerks’ leave sheet');
    });

    test('the clerks’ figures unchecked, but no allowance in question: never a bar', () => {
        // Nothing charged (a shift change), and re-saving a day already booked: neither raises the year's count.
        assert.equal(projectAlOverage({ member: fixedCea, memberName: 'F. Fixture', overrides: existing, consuming: [],
            after: existing, figuresUnchecked: true }), null);
        const again = projectAlBooking({ member: fixedCea, dates: [usedDates[0]], ovByDate: new Map([[usedDates[0], existing[0]]]) });
        assert.equal(projectAlOverage({ member: fixedCea, memberName: 'F. Fixture', overrides: existing, consuming: again.consuming,
            after: overridesAfterSave(existing, { memberName: 'F. Fixture', writes: again.writes, deleteIds: [existing[0].id] }),
            figuresUnchecked: true }), null, 'the same day re-booked spends nothing new');
        // …and no entitlement on record is still no figure to warn about (on the Mon–Fri line, so a day is spent).
        const stranger = { name: 'X. Unknown', role: 'Management', rosterType: 'fixed', currentWeek: 1 };
        assert.equal(overageOfBooking({ member: stranger, overrides: [], dates: [MON], figuresUnchecked: true }), null);
    });

    test('nothing to charge → nothing to check', () => {
        // A save that writes nothing of the member's: the after picture is the one held now.
        assert.equal(projectAlOverage({
            member: fixedCea, memberName: 'F. Fixture', overrides: existing, consuming: [],
            after: overridesAfterSave(existing, { memberName: 'F. Fixture', writes: [] }),
        }), null);
    });

    // v25.18: a January day moved back to last year's allowance keeps that year when it is booked
    // over again (`nextLeaveYear`), so the warning must charge it THERE — not to the year its date is in.
    test('a re-booked January day already moved to 2026 is charged to 2026, not 2027', () => {
        const JAN = '2027-01-05';   // a Tuesday on the Mon–Fri line
        const moved = { id: 'jan', memberName: 'F. Fixture', type: 'annual_leave', date: JAN, value: 'AL', leaveYear: 2026 };
        // 2026 has ONE day left before the move is counted; the move spends it, so 2026 is exactly full
        // and re-booking the same day must not warn — it is the same day, already counted there.
        const overrides = [...existing, moved];
        assert.equal(overageOfBooking({ member: fixedCea, overrides, dates: [JAN] }), null);
        // THE BUCKET ITSELF: 2027 is full with its own leave, so re-booking the moved day passes only if the
        // re-written record stays charged to 2026 (`nextLeaveYear`, carried into the after picture by
        // `overridesAfterSave`). Charged to 2027, the year of its date, the save would read one over there.
        /** @type {any[]} */ const full2027 = [];
        const ent2027 = /** @type {number} */ (entitlementFor(fixedCea, 2027, []));
        for (let d = new Date('2027-03-01T00:00:00'); countedAlDates({ overrides: full2027, member: fixedCea, year: 2027 }).size < ent2027; d.setDate(d.getDate() + 1)) {
            if (d.getDay() !== 0 && d.getDay() !== 6) full2027.push({ id: 'y' + full2027.length, memberName: 'F. Fixture', type: 'annual_leave', date: formatISO(d), value: 'AL' });
        }
        const both = [...existing, moved, ...full2027];
        assert.equal(countedAlDates({ overrides: both, member: fixedCea, year: 2027 }).size, ent2027, 'premise: 2027 is exactly full');
        const ovByDate = new Map(both.map(o => [o.date, o]));
        const p = projectAlBooking({ member: fixedCea, dates: [JAN], ovByDate });
        const after = overridesAfterSave(both, { memberName: 'F. Fixture', writes: p.writes });
        assert.ok(countedAlDates({ overrides: after, member: fixedCea, year: 2026 }).has(JAN), 'the re-saved day still counts in 2026');
        assert.ok(!countedAlDates({ overrides: after, member: fixedCea, year: 2027 }).has(JAN), '…and not in 2027, the year of its date');
        assert.equal(overageOfBooking({ member: fixedCea, overrides: both, dates: [JAN] }), null,
            'charged to 2027, the re-saved day would put 2027 one over');
        // With 2026 at its limit BEFORE the move, the moved day already has it one over — and re-booking that
        // day spends nothing, so nothing is said (a member already over is not warned by a day already booked).
        assert.ok(!existing.some(e => e.date === '2026-04-15'), 'fixture: the extra 2026 day is a new one');
        const full = [...existing, { id: 'x31', memberName: 'F. Fixture', type: 'annual_leave', date: '2026-04-15', value: 'AL' }];
        assert.equal(overageOfBooking({ member: fixedCea, overrides: [...full, moved], dates: [JAN] }), null);
    });

    // A member already over their allowance, whose leave is booked again (the range card over days already
    // on record): the save charges nothing, so nothing is said. It once read "will be 1 day over".
    test('a member already over is not warned by re-booking days already booked, and is by a new one', () => {
        // Weekdays from 14 April, the first the fixture has not used, added until the year is one over.
        const allowance = /** @type {number} */ (entitlementFor(fixedCea, 2026, existing));
        /** @type {any[]} */ const extra = [];
        const counted = () => countedAlDates({ overrides: [...existing, ...extra], member: fixedCea, year: 2026 }).size;
        for (let d = new Date('2026-04-14T00:00:00'); counted() <= allowance; d.setDate(d.getDate() + 1)) {
            if (d.getDay() !== 0 && d.getDay() !== 6) extra.push({ id: 'e' + extra.length, memberName: 'F. Fixture', type: 'annual_leave', date: formatISO(d), value: 'AL' });
        }
        const over = [...existing, ...extra];
        const ovByDate = new Map(over.map(o => [o.date, o]));
        const again = projectAlBooking({ member: fixedCea, dates: extra.slice(-2).map(o => o.date), ovByDate });
        assert.equal(again.spent, 0, 'premise: re-booking spends nothing');
        const after = overridesAfterSave(over, { memberName: fixedCea.name, writes: again.writes });
        assert.equal(projectAlOverage({ member: fixedCea, memberName: 'F. Fixture', overrides: over, consuming: again.consuming, after }), null);
        const fresh = projectAlBooking({ member: fixedCea, dates: ['2026-05-12'], ovByDate });
        const freshAfter = overridesAfterSave(over, { memberName: fixedCea.name, writes: fresh.writes });
        const bar = projectAlOverage({ member: fixedCea, memberName: 'F. Fixture', overrides: over, consuming: fresh.consuming, after: freshAfter });
        const overBy = countedAlDates({ overrides: freshAfter, member: fixedCea, year: 2026 }).size - allowance;
        assert.equal(bar?.over, overBy, 'a day that IS spent still says how far over');
    });
});

describe('answeredFree — the half of `skipped` that is an ANSWER (v23.88, external review)', () => {
    // The week grid wrote annual leave on a rest day answered "rest day — free" and let it cost
    // nothing, while the AL card wrote nothing at all: one answer, two meanings, and a Calendar
    // showing AL on a day the manager had just called a genuine rest day. The grid now drops those
    // dates from its batch — and it must read THIS set rather than `skipped`, which also holds days
    // nobody was asked about.
    // A rest day answered "free" is answeredFree, skipped and not written; answered "swapped" is in neither; an
    // unanswered one blocks: each above, beside the swap's other layers ("WRITING is every day…").
    test('a SUNDAY is skipped and is NOT answeredFree — nobody was asked about it, and nothing is written', () => {
        const p = projectAlBooking({ member: fixedCea, dates: [SUN], ovByDate: NO_OV, swapAnswers: new Map() });
        assert.deepEqual(p.asked, []);
        assert.deepEqual(p.skipped, [SUN]);
        assert.equal(p.writing.length, 0);
        assert.deepEqual(p.answeredFree, [], 'a day nobody was asked about is not an answer');
    });

    // NOT EVERY UNASKED REST DAY IS SKIPPED, which is the other half of the distinction. A rest day
    // carrying an `rdw` override is voluntary work, so the question is never asked (al-swapped-days.js)
    // — but it IS a worked day, so both surfaces write the leave, and `consumesEntitlement` is what stops it
    // costing anything. A grid that dropped its write would make a deliberate tap do nothing.
    test('a rest day carrying rdw is WRITTEN and costs nothing — asked about by nobody, skipped by nobody', () => {
        const ov = new Map([[SAT, { type: 'rdw', value: '08:00-16:00', date: SAT }]]);
        const p = projectAlBooking({ member: fixedCea, dates: [SAT], ovByDate: ov, swapAnswers: new Map() });
        assert.deepEqual(p.asked, [], 'voluntary work is never asked about');
        assert.deepEqual(p.writing, [SAT]);
        assert.deepEqual(p.freeWritten, [SAT]);
        assert.deepEqual(p.consuming, []);
        assert.deepEqual(p.answeredFree, [], 'nothing was asked, so nothing was answered');
        assert.deepEqual(p.skipped, []);
    });
});

describe('Christmas Day and Boxing Day — never asked, never written, named as themselves (v25.37)', () => {
    // The Mon–Fri line has the member DUE at work on Christmas Day 2026 (a Friday) and resting on Boxing
    // Day (a Saturday). The answer on both is the same and fixed — leave there never costs a day, and
    // somebody due at work already HAS it, shown from the roster — so neither may be asked about.
    const EVE = '2026-12-24', XMAS = '2026-12-25', BOXING = '2026-12-26';

    test('neither day is asked about, written or counted, whatever the pattern says', () => {
        const p = projectAlBooking({ member: fixedCea, dates: [EVE, XMAS, BOXING], ovByDate: NO_OV });
        assert.deepEqual(p.asked, [], 'a question whose answer is fixed is not a question');
        assert.deepEqual(p.writing, [EVE]);
        assert.deepEqual(p.consuming, [EVE]);
        assert.deepEqual(p.christmas, [XMAS, BOXING]);
        // `answeredFree` is what BOTH surfaces drop from the write — the week grid's plan filters on
        // it — so a Christmas day must be in it, or the grid would write leave the range card skips.
        assert.deepEqual(p.answeredFree, [XMAS, BOXING]);
        assert.ok(p.christmas.every(d => p.skipped.includes(d)), 'a SUBSET of skipped — the preview subtracts it');
        assert.equal(p.christmas.length, 2);
    });

    test('work already recorded there is replaced at no cost — the leave is still written', () => {
        const ov = new Map([[BOXING, { type: 'rdw', value: '06:00-14:00' }]]);
        const p = projectAlBooking({ member: fixedCea, dates: [BOXING], ovByDate: ov });
        assert.deepEqual(p.writing, [BOXING]);
        assert.deepEqual(p.freeWritten, [BOXING]);
        assert.deepEqual(p.consuming, []);
        assert.deepEqual(p.christmas, []);
    });

    test('before 2026 nothing changes: Christmas Day 2025 is asked about like any other rest day', () => {
        const p = projectAlBooking({ member: fixedCea, dates: ['2025-12-25'], ovByDate: NO_OV });
        assert.deepEqual(p.asked, ['2025-12-25']);
        assert.deepEqual(p.christmas, []);
    });
});

describe('the day in lieu reaches the over-entitlement warning (v25.37)', () => {
    // A CEA due at work on Boxing Day 2026 with 32 days of 2027 leave recorded — the whole contract
    // figure. Working that Boxing Day earns a 33rd, in the NEXT year's allowance (owner, 15 Nov
    // 2026), so one more 2027 day is inside the allowance; without the work it is one over. The
    // warning reads the allowance through `entitlementFor`, and this is the test that would notice it
    // reading the contract figure instead.
    const BOXING = new Date(2026, 11, 26);
    const cea = inventedAtWorkOn({ getPatternShift, isWorkedShift, CONFIG }, BOXING);
    /** Working days the member's pattern has in `year`, from March. @param {number} year @param {number} n */
    const workdays = (year, n) => {
        /** @type {string[]} */ const out = [];
        for (let d = new Date(year, 2, 2); out.length < n; d.setDate(d.getDate() + 1)) {
            if (d.getDay() !== 0 && isWorkedShift(getBaseShift(cea, d)) && getBaseShift(cea, d) !== 'SPARE') out.push(formatISO(d));
        }
        return out;
    };
    const used = workdays(2027, 33);
    const asLeave = (/** @type {string[]} */ dates) => dates.map((date, i) => ({ id: 'c' + i, memberName: cea.name, type: 'annual_leave', date, value: 'AL' }));
    const recorded = asLeave(used.slice(0, 32));
    const worked = { id: 'bx', memberName: cea.name, type: 'rdw', date: '2026-12-26', value: '06:00-14:00' };

    test('the fixture is what it says: a 32-day CEA, due at work on Boxing Day', () => {
        assert.ok(cea, 'needs a plain CEA due at work on Boxing Day 2026');
        assert.equal(recorded.length, 32);
        // …and 32 IS the member's whole 2027 allowance before the Boxing Day work is recorded, which is what
        // "the 33rd day is over" below rests on (third pass, 22 Dec 2026: the name said so and nothing checked it).
        assert.equal(entitlementFor(cea, 2027, recorded), 32);
        assert.equal(countedAlDates({ overrides: recorded, member: cea, year: 2027 }).size, 32, 'and every recorded day counts');
    });

    test('without the worked Boxing Day, one more day is over', () => {
        assert.equal(overageOfBooking({ member: cea, overrides: recorded, dates: [used[32]] })?.over, 1);
    });

    test('with it, the same day is inside the allowance', () => {
        assert.equal(overageOfBooking({ member: cea, overrides: [...recorded, worked], dates: [used[32]] }), null);
    });

    test('…and the year of the Boxing Day itself gains nothing: one more 2026 day at the limit is over', () => {
        const in2026 = workdays(2026, 33);
        assert.equal(overageOfBooking({ member: cea, overrides: [...asLeave(in2026.slice(0, 32)), worked], dates: [in2026[32]] })?.over, 1,
            'the day in lieu is 2027\'s, so 2026 is still at 32');
    });

    // LEAVE WRITTEN OVER THE WORKED BOXING DAY TAKES THE DAY IN LIEU BACK (6 Nov 2026 review) — from
    // the year that holds it, 2027 (15 Nov 2026). One day left there (33 − 32), and a booking over
    // that one day AND the worked Boxing Day: the leave on 26 Dec is free, but it replaces the work
    // that earned the 33rd day, so the save ends one over. Costed against the allowance before the
    // save, the preview called 26 Dec "recorded at no cost", no bar appeared, and the member was −1
    // afterwards. These run the range card's own composition, `bookingOverage`.
    const rangeCard = (/** @type {any[]} */ overrides, /** @type {string[]} */ dates) => {
        const proj = projectAlBooking({ member: cea, dates, ovByDate: new Map(overrides.map(o => [o.date, o])) });
        return { proj, overage: bookingOverage({ member: cea, memberName: cea.name, overrides, projection: proj }) };
    };

    test('the preview names a worked Boxing Day the leave replaces, and does not call it free', () => {
        const { proj } = rangeCard([...recorded, worked], ['2026-12-26', used[32]]);
        assert.deepEqual(proj.lieuLost, ['2026-12-26']);
        assert.ok(proj.freeWritten.includes('2026-12-26'), 'premise: the leave itself costs nothing');
        assert.equal(proj.lieuLost.length, 1);
    });

    test('a Boxing Day with no work on record loses nothing, so it is not named', () => {
        assert.deepEqual(rangeCard(recorded, ['2026-12-26', used[32]]).proj.lieuLost, []);
    });

    test('booking over the worked Boxing Day with one day left raises the bar: the save ends one over', () => {
        const { overage } = rangeCard([...recorded, worked], ['2026-12-26', used[32]]);
        assert.ok(overage, 'the save takes back the day in lieu, so the one day left is gone');
        assert.equal(overage.over, 1);
        assert.match(overage.detail, /33 days used of 32 allowed in 2027/);
    });

    test('booking over the worked Boxing Day ALONE can leave the next year over: it spends nothing there', () => {
        // 33 days of 2027 leave against 33 (32 and the day in lieu). The booking is one free day in
        // 2026, and still takes 2027 to 33 of 32 — the year the save touches only through the lieu.
        const { overage } = rangeCard([...asLeave(used.slice(0, 33)), worked], ['2026-12-26']);
        assert.ok(overage, 'the day in lieu is 2027\'s, and the save takes it back');
        assert.match(overage.detail, /33 days used of 32 allowed in 2027/);
    });

    test('booking the one day left WITHOUT touching Boxing Day still fits', () => {
        assert.equal(rangeCard([...recorded, worked], [used[32]]).overage, null);
    });
});

// THE PREVIEW NAMES EVERY DAY IN LIEU A BOOKING TAKES BACK (7 Nov 2026 review)
// `lieuLost` is read off the allowance, so it covers every rule that earns a day in lieu. Until 29 Nov
// 2026 that included a Dispatcher's worked bank holiday: leave over one took its day back. The owner
// then chose the roster clerks' count for those days (`lieuDays`, al-contract.js), which no booking
// moves, so a Dispatcher's bank holiday is now an ordinary charged day, and only a worked Boxing Day
// is named.
describe('the preview names every day in lieu a booking takes back', () => {
    const { disp, bh } = dispatcherOnBankHoliday();

    test('leave on a bank holiday the Dispatcher works is CHARGED, and takes no day in lieu back (owner, 29 Nov 2026)', () => {
        const proj = projectAlBooking({ member: disp, dates: [bh], ovByDate: new Map() });
        assert.deepEqual(proj.consuming, [bh], 'the leave itself costs a day');
        assert.deepEqual(proj.lieuLost, [], 'and nothing else: the clerks\u2019 days in lieu do not move with it');
    });

    test('a worked Christmas Day earns a Dispatcher nothing in lieu, so leave over it is free and names nothing', () => {
        const worked = { id: 'x', memberName: disp.name, type: 'rdw', date: '2026-12-25', value: '06:00-14:00' };
        const proj = projectAlBooking({ member: disp, dates: ['2026-12-25'], ovByDate: new Map([['2026-12-25', worked]]) });
        assert.deepEqual(proj.lieuLost, []);
        assert.deepEqual(proj.consuming, []);
    });

    test('a CEA\'s ordinary bank holiday earns nothing in lieu, so nothing is named', () => {
        const cea = inventedAtWorkOn({ getPatternShift, isWorkedShift, CONFIG }, new Date(`${bh}T12:00:00`));
        assert.deepEqual(projectAlBooking({ member: cea, dates: [bh], ovByDate: new Map() }).lieuLost, []);
    });

    test('the words name each day: Christmas and Boxing Day by name, any other by its date', () => {
        assert.equal(lieuGoesWords(['2026-12-26']), 'Boxing Day recorded as leave, so the day of leave in lieu earned by working it is taken back');
        assert.equal(lieuGoesWords(['2026-12-25', '2026-12-26']),
            'Christmas Day and Boxing Day recorded as leave, so the days of leave in lieu earned by working them are taken back');
        assert.equal(lieuGoesWords(['2026-08-31']), '31 August recorded as leave, so the day of leave in lieu earned by working it is taken back');
    });
});

// AN ABSENCE TAKES THE DAY IN LIEU BACK TOO (review of v26.22)
// Recorded over a day whose WORK earned a day in lieu, an absence removes that work exactly as leave
// does, so the allowance falls. The Absence card checked nothing; `projectAbsenceRange` is the range
// card's own composition — the writer's dates, the allowance after them, nothing spent — so only a
// FALLING allowance can raise the bar. People here are INVENTED names on real patterns.
describe('projectAbsenceRange — an absence over work that earned a day in lieu', () => {
    const BOXING = new Date(2026, 11, 26);
    const person = inventedAtWorkOn({ getPatternShift, isWorkedShift, CONFIG }, BOXING, { name: 'Z. Invented' });
    /** Working days the pattern has in `year`, from March, skipping bank holidays. @param {number} year @param {number} n */
    const workdays = (year, n) => {
        /** @type {string[]} */ const out = [];
        for (let d = new Date(year, 2, 2); out.length < n; d.setDate(d.getDate() + 1)) {
            if (d.getDay() !== 0 && !isBankHoliday(d) && isWorkedShift(getBaseShift(person, d)) && getBaseShift(person, d) !== 'SPARE') out.push(formatISO(d));
        }
        return out;
    };
    const in2027 = workdays(2027, 34);
    const asLeave = (/** @type {string[]} */ dates) => dates.map((date, i) => ({ id: 'z' + i, memberName: person.name, type: 'annual_leave', date, value: 'AL' }));
    const worked = { id: 'zbx', memberName: person.name, type: 'rdw', date: '2026-12-26', value: '06:00-14:00' };
    const run = (/** @type {any[]} */ overrides, /** @type {string[]} */ dates) => projectAbsenceRange({ member: person,
        memberName: person.name, overrides, ovByDate: new Map(overrides.map(o => [o.date, o])), dates });

    test('the fixture: a 32-day CEA pattern due at work on Boxing Day 2026, and 33 working days in 2027', () => {
        assert.equal(entitlementFor(person, 2027, [worked]), 33, '32, and the worked Boxing Day\'s day in lieu');
    });

    test('at the next year\'s limit, an absence over the worked Boxing Day raises the bar and names the day', () => {
        const r = run([...asLeave(in2027.slice(0, 33)), worked], ['2026-12-26']);
        assert.deepEqual(r.writing, ['2026-12-26']);
        assert.deepEqual(r.lieuLost, ['2026-12-26']);
        assert.ok(r.overage, 'the absence takes back the day in lieu, so 33 of 33 becomes 33 of 32');
        assert.equal(r.overage.detail, 'Boxing Day recorded as absent, so the day of leave in lieu earned by working it is taken back · 33 days used of 32 allowed in 2027');
    });

    test('with a day to spare, the day in lieu is named and the save is not stopped', () => {
        const r = run([...asLeave(in2027.slice(0, 32)), worked], ['2026-12-26']);
        assert.deepEqual(r.lieuLost, ['2026-12-26']);
        assert.equal(r.overage, null);
    });

    // Review, 1 Dec 2026: the leave card warned on figures it had not got; this card judged the code's figure in silence.
    test('WITH THE CLERKS\' FIGURES UNCHECKED, a day in lieu taken back is warned about even with a day to spare', () => {
        const ovs = [...asLeave(in2027.slice(0, 32)), worked];
        const r = projectAbsenceRange({ member: person, memberName: person.name, overrides: ovs,
            ovByDate: new Map(ovs.map(o => [o.date, o])), dates: ['2026-12-26'], figuresUnchecked: true });
        assert.ok(r.overage?.unchecked, 'the sheet could have it lower: the safe side is to ask');
        assert.match(r.overage.detail, /^Boxing Day recorded as absent/);
        // An absence that lowers nothing asks nothing, checked or not.
        const plain = projectAbsenceRange({ member: person, memberName: person.name, overrides: asLeave(in2027.slice(0, 5)),
            ovByDate: new Map(), dates: [in2027[10]], figuresUnchecked: true });
        assert.equal(plain.overage, null);
    });

    test('a Boxing Day with no work on record is not written, and loses nothing', () => {
        const r = run(asLeave(in2027.slice(0, 33)), ['2026-12-26']);
        assert.deepEqual(r.writing, []);
        assert.equal(r.overage, null);
    });

    test('ONLY A FALLING ALLOWANCE WARNS: a member already over is not stopped by an absence that lowers nothing', () => {
        const r = run(asLeave(in2027.slice(0, 33)), [in2027[33]]);   // 33 of 32 already, absent on an ordinary day
        assert.deepEqual(r.writing, [in2027[33]], 'premise: the day is written');
        assert.deepEqual(r.lieuLost, []);
        assert.equal(r.overage, null);
    });

    test('leave the absence replaces is no longer counted: losing the day in lieu and a day of leave together still fits', () => {
        // At the limit (33 of 33). The absence takes the Boxing Day lieu (→ 32) and replaces one day of
        // 2027 leave (→ 32 used): exactly at the limit, so no bar. Counted twice, it read "1 day over".
        const r = run([...asLeave(in2027.slice(0, 33)), worked], ['2026-12-26', in2027[0]]);
        assert.deepEqual(r.lieuLost, ['2026-12-26']);
        assert.equal(r.overage, null);
    });

    test('a Dispatcher\'s worked bank holiday: an absence on it at the limit takes nothing back (owner, 29 Nov 2026)', () => {
        const { disp: d, bh } = dispatcherOnBankHoliday();
        const allowance = /** @type {number} */ (entitlementFor(d, 2026, []));
        /** @type {string[]} */ const leave = [];
        for (let x = new Date(2026, 0, 2); leave.length < allowance; x.setDate(x.getDate() + 1)) {
            if (x.getDay() !== 0 && !isBankHoliday(x) && isWorkedShift(getBaseShift(d, x)) && getBaseShift(d, x) !== 'SPARE') leave.push(formatISO(x));
        }
        const ovs = leave.map((date, i) => ({ id: 'y' + i, memberName: d.name, type: 'annual_leave', date, value: 'AL' }));
        const r = projectAbsenceRange({ member: d, memberName: d.name, overrides: ovs, ovByDate: new Map(ovs.map(o => [o.date, o])), dates: [bh] });
        assert.deepEqual(r.writing, [bh], 'premise: the absence is written');
        assert.deepEqual(r.lieuLost, [], 'the clerks\u2019 days in lieu do not move with a day\u2019s record');
        assert.equal(r.overage, null, 'so at the limit nothing is over');
    });

    test('the leave card\'s words are unchanged, and the Absence card says "absent"', () => {
        assert.equal(lieuGoesWords(['2026-12-26']), 'Boxing Day recorded as leave, so the day of leave in lieu earned by working it is taken back');
        assert.equal(lieuGoesWords(['2026-12-25', '2026-12-26'], 'absent'),
            'Christmas Day and Boxing Day recorded as absent, so the days of leave in lieu earned by working them are taken back');
    });
});

// WHAT AN ABSENCE RANGE LEAVES AS IT IS, FOR THE CARD TO NAME (review, Nov 2026)
// A rest day holding Rest Day Working or leave that cost nothing is not written (al-swapped-days.js →
// absenceHiddenDates): an absence there never shows, and would hide what does. The projection hands
// those days to the card, so the preview and the receipt can name them, and counts only what is written.
describe('projectAbsenceRange — the days it leaves as they are', () => {
    const FRI = '2026-06-12';   // worked on fixed pattern 1; SAT above is its rest day
    const rdw = { id: 'f-rdw', memberName: fixedCea.name, date: SAT, type: 'rdw', value: '07:00-15:00', source: 'manual' };
    const run = (/** @type {any[]} */ rows) => projectAbsenceRange({ member: fixedCea, memberName: fixedCea.name, overrides: rows,
        ovByDate: new Map(rows.map(o => [o.date, o])), dates: [FRI, SAT] });

    test('a rest day\'s Rest Day Working is left alone, named, and not counted as an absence day', () => {
        const r = run([rdw]);
        assert.deepEqual(r.writing, [FRI]);
        assert.deepEqual(r.leftAlone, [SAT]);
    });

    test('free leave on it the same; a bare rest day is a rest day, not a day left alone', () => {
        assert.deepEqual(run([{ ...rdw, type: 'annual_leave', value: 'AL' }]).leftAlone, [SAT]);
        const bare = run([]);
        assert.deepEqual(bare.writing, [FRI]);
        assert.deepEqual(bare.leftAlone, [], 'nothing on the day to hide');
    });

    test('named even when nothing is written, so a range of only such days says why it records nothing', () => {
        const r = projectAbsenceRange({ member: fixedCea, memberName: fixedCea.name, overrides: [rdw], ovByDate: new Map([[SAT, rdw]]), dates: [SAT] });
        assert.deepEqual(r.writing, []);
        assert.deepEqual(r.leftAlone, [SAT]);
    });
});

// The JSDoc called `ovByDate` optional and defaulted it to null; `isWorkingDate` then dereferenced
// it and threw on the first ordinary working day (whole-app check, 10 Nov 2026).
describe('projectAlBooking — an omitted override map means "nothing in play"', () => {
    test('it does not throw, and answers exactly as an empty map does', () => {
        const omitted = projectAlBooking({ member: fixedCea, dates: [MON, SAT, SUN] });
        assert.deepEqual(omitted, projectAlBooking({ member: fixedCea, dates: [MON, SAT, SUN], ovByDate: new Map() }));
        assert.deepEqual(omitted.consuming, [MON]);
    });
});

// THE SUNDAY RULE BOTH RANGE CARDS WRITE BY (admin.md → "Sunday RD corrections"), stated once so the
// preview and the receipt can name the days the save changes (whole-app check, 10 Nov 2026).
// The Sundays a range leaves worked, which both cards name (Admin audit, 27 Dec 2026). Three kinds are somebody else's to
// name: Christmas Day and Boxing Day, a day before the start date, and a Sunday whose record is a rest day.
describe('rangeWorkedSundays — the Sundays a range leaves worked, and no other day', () => {
    const m = /** @type {any} */ ({ name: 'Q. Example', role: 'CEA', rosterType: 'fixed', currentWeek: 1, startDate: new Date(2026, 9, 5) });
    const RDW = { type: 'rdw', value: '09:00-17:00' };
    for (const [name, date, held, named] of /** @type {Array<[string, string, any, boolean]>} */ ([
        ['a Sunday with Rest Day Working', '2026-10-11', RDW, true], ['with a Spare turn', '2026-10-11', { type: 'spare_shift', value: 'SPARE' }, true],
        ['a Sunday with nothing on it', '2026-10-11', undefined, false], ['one set as rest', '2026-10-11', { type: 'correction', value: 'RD' }, false],
        ['a Saturday', '2026-10-10', RDW, false], ['Boxing Day, a Sunday in 2027', '2027-12-26', RDW, false],
        ['a Sunday before the start date', '2026-10-04', RDW, false],
    ])) {
        test(name, () => assert.deepEqual(rangeWorkedSundays({ dates: [date], memberObj: m, ovByDate: new Map(held ? [[date, held]] : []) }), named ? [date] : []));
    }
    test('two of a kind are one sentence, and each kind its own', () => {
        const by = new Map([['2026-10-11', RDW], ['2026-10-18', RDW], ['2026-10-25', { type: 'spare_shift', value: 'SPARE' }]]);
        assert.deepEqual(workedSundayWords([...by.keys()], by), [
            'Sun 11 Oct and Sun 18 Oct still show Rest Day Working: change them in Change a Shift if they won’t be worked',
            'Sun 25 Oct still shows a Spare turn: change it in Change a Shift if it won’t be worked']);
        assert.deepEqual(workedSundayWords([], by), []);
        // A Sunday with NO record, whose base roster is what stays (27 Dec 2026): said as that turn.
        for (const [turn, base] of /** @type {Array<[string, (shift: string) => boolean]>} */ ([['a Spare turn', shift => shift === 'SPARE'], ['a shift', shift => shift.includes(':')]])) {
            const row = Array.from({ length: CONFIG.MAIN_ROSTER_WEEKS }, (_, i) => inventedRow({ currentWeek: i + 1 })).find(r => base(getBaseShift(/** @type {any} */ (r), new Date(2026, 9, 11))));
            assert.ok(row, `premise: some week of the main line has ${turn} that Sunday`);
            assert.deepEqual(workedSundayWords(['2026-10-11'], new Map(), /** @type {any} */ (row)), [`Sun 11 Oct still shows ${turn}: change it in Change a Shift if it won’t be worked`]);
        }
    });
});

describe('rangeSundayCorrections — the worked Sundays a range booking sets as rest days', () => {
    /** A member and a Sunday their BASE roster works, and one it rests — found, never written down. */
    const sundays = (() => {
        for (let currentWeek = 1; currentWeek <= CONFIG.MAIN_ROSTER_WEEKS; currentWeek++) {
            const m = inventedRow({ currentWeek });
            let worked = null, rest = null;
            for (let i = 0; i < 400 && !(worked && rest); i++) {
                const d = new Date(2026, 5, 7 + i);
                if (d.getDay() !== 0) continue;
                const iso = formatISO(d);
                // The rule's own predicate: a Spare Sunday is not a rest day, so it is "worked" here.
                if (!isRestShift(getBaseShift(m, d))) worked ??= iso; else rest ??= iso;
            }
            if (worked && rest) return { m, worked, rest };
        }
        return null;
    })();

    test('premise: a member with a worked and a rested Sunday', () => {
        assert.ok(sundays, 'nobody on the roster works a Sunday — the cases below prove nothing');
    });

    test('a worked Sunday is set; a rested Sunday and every weekday are not', () => {
        const { m, worked, rest } = /** @type {any} */ (sundays);
        assert.deepEqual(rangeSundayCorrections({ dates: [worked, rest, MON], memberObj: m, ovByDate: NO_OV }), [worked]);
    });

    test('not over a day already at rest, nor over worked overtime it would erase', () => {
        const { m, worked } = /** @type {any} */ (sundays);
        const on = (/** @type {any} */ ov) => rangeSundayCorrections({ dates: [worked], memberObj: m, ovByDate: new Map([[worked, ov]]) });
        assert.deepEqual(on({ type: 'correction', value: 'RD' }), []);
        assert.deepEqual(on({ type: 'rdw', value: '08:00-16:00' }), []);
        assert.deepEqual(on({ type: 'shift', value: '08:00-16:00' }), []);
        // …but leave or an absence on a Sunday is masked, as it always was (v12.61).
        assert.deepEqual(on({ type: 'annual_leave', value: 'AL' }), [worked]);
    });

    test('no member, no dates — nothing to say', () => {
        assert.deepEqual(rangeSundayCorrections({ dates: [MON], memberObj: null }), []);
        assert.deepEqual(rangeSundayCorrections({ dates: /** @type {any} */ (null), memberObj: fixedCea }), []);
    });
});


// A SPARE WEEK COSTS AT MOST FOUR, ACROSS A WHOLE BOOKING (owner, 21 Nov 2026)
// Each new day is costed against the leave already SAVED, which cannot see the booking's other new
// days — so without the week pass a whole new Spare week previewed, warned and saved as six.
describe('booking a Spare week charges at most four days', () => {
    const M = { name: 'Spare Week Tester', rosterType: 'main', currentWeek: 1, role: 'CEA' };
    const WEEK = ['2027-03-08', '2027-03-09', '2027-03-10', '2027-03-11', '2027-03-12', '2027-03-13'];
    const al = (/** @type {string} */ date) => ({ id: `al-${date}`, memberName: M.name, date, type: 'annual_leave', value: 'AL' });

    test('a whole new Spare week: four charged, two written free', () => {
        const p = projectAlBooking({ member: M, dates: WEEK, ovByDate: new Map() });
        assert.deepEqual(p.consuming, WEEK.slice(0, 4));
        assert.deepEqual(p.freeWritten, WEEK.slice(4));
        assert.deepEqual(p.writing, WEEK, 'every day is still written — only the count changes');
    });

    test('days already saved in the week take their share of the four first', () => {
        const saved = new Map(WEEK.slice(0, 2).map(d => [d, al(d)]));
        const p = projectAlBooking({ member: M, dates: WEEK.slice(2), ovByDate: saved });
        assert.deepEqual(p.consuming, WEEK.slice(2, 4), 'two saved, so two more cost');
        assert.deepEqual(p.freeWritten, WEEK.slice(4));
    });

    test('the warning counts what the save will charge: a whole week is four days over an allowance of one', () => {
        // The member has used all but one day of 2027 elsewhere (invented working days in April).
        const ent = /** @type {number} */ (entitlementFor(M, 2027, []));
        const others = [];
        for (let d = new Date(2027, 3, 1); others.length < ent - 1; d.setDate(d.getDate() + 1)) {
            const iso = formatISO(d), base = getBaseShift(M, new Date(d));
            if (d.getDay() !== 0 && !isRestShift(base) && base !== 'SPARE' && !isBankHoliday(new Date(d))) others.push(al(iso));
        }
        const o = overageOfBooking({ member: M, overrides: others, dates: WEEK });
        assert.equal(o?.over, 3, `four charged against one left — not six (${o?.detail})`);
    });

    /** Invented weekday leave in 2027 until `n` days are counted, never on a Spare, rest day or bank holiday. */
    const fillTo = (/** @type {any[]} */ ovs, /** @type {number} */ n) => {
        for (let d = new Date(2027, 4, 1); countedAlDates({ overrides: ovs, member: M, year: 2027 }).size < n; d.setDate(d.getDate() + 1)) {
            const base = getBaseShift(M, new Date(d));
            if (d.getDay() !== 0 && !isRestShift(base) && base !== 'SPARE' && !isBankHoliday(new Date(d))) ovs.push(al(formatISO(d)));
        }
        return ovs;
    };

    test('a Spare week over New Year: the December days take the four, and January\'s cost nothing', () => {
        const NY = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'];
        let member = null;
        for (let w = 1; w <= CONFIG.MAIN_ROSTER_WEEKS && !member; w++) {
            const m = { ...M, currentWeek: w };
            if (NY.every(d => getBaseShift(m, new Date(`${d}T12:00:00`)) === 'SPARE')) member = m;
        }
        assert.ok(member, 'premise: some week of the cycle is Spare over New Year 2026/27');
        const saved = NY.map(d => ({ ...al(d), memberName: member.name }));
        assert.equal(countedAlDates({ overrides: saved, member, year: 2026 }).size, 4);
        assert.equal(countedAlDates({ overrides: saved, member, year: 2027 }).size, 0,
            'January\'s two are the week\'s fifth and sixth, even though the year counted alone has only them');
        const p = projectAlBooking({ member, dates: NY, ovByDate: new Map() });
        assert.deepEqual(p.freeWritten, NY.slice(4));
    });

    test('leave over an absence: the absent day is still a Spare day, so the week costs four, not five', () => {
        const absent = { id: 's1', memberName: M.name, date: WEEK[0], type: 'sick', value: 'SICK' };
        const p = projectAlBooking({ member: M, dates: WEEK, ovByDate: new Map([[WEEK[0], absent]]) });
        assert.equal(p.consuming.length, 4);
        assert.equal(p.charged, 4);
    });

    test('booking the rest of a week whose end is already saved: charged 2, and no false warning at the allowance', () => {
        const ovs = fillTo([al(WEEK[4]), al(WEEK[5])], 30);
        const p = projectAlBooking({ member: M, dates: WEEK, ovByDate: new Map(ovs.map(o => [o.date, o])) });
        assert.equal(p.charged, 2, 'four after, two before — the saved Friday and Saturday become the free ones');
        const after = overridesAfterSave(ovs, { memberName: M.name, writes: p.writes });
        assert.equal(countedAlDates({ overrides: after, member: M, year: 2027 }).size, 32);
        assert.equal(projectAlOverage({ member: M, memberName: M.name, overrides: ovs, consuming: p.consuming, after }), null,
            'exactly at the allowance, so nothing over it');
    });

    test('the week grid re-saving one day of a full Spare week at the allowance warns of nothing', () => {
        const ovs = fillTo(WEEK.map(al), 32);
        const plan = planAlWeekSave({ member: M, memberName: M.name, overrides: ovs, ovByDate: new Map(ovs.map(o => [o.date, o])),
            toSave: [{ memberName: M.name, date: WEEK[0], type: 'annual_leave', value: 'AL', existingId: `al-${WEEK[0]}` }] });
        assert.equal(plan.overage, null);
    });

    // THE BALANCE IS THE WHOLE WEEK, NOT THE DAYS BOOKED (review, 22 Nov 2026). Booking the Monday of a
    // week whose Wednesday to Saturday are saved charges the Monday and frees the Saturday: `consuming`
    // says Monday and `charged` says nothing moved. Without the pass over the rest of the week the
    // booking touches (`touched`), `charged` read the Monday alone and said 1.
    test('one day of a week whose other four are saved: charged nothing, and the day is said free on balance', () => {
        const saved = new Map(WEEK.slice(2).map(d => [d, al(d)]));
        const p = projectAlBooking({ member: M, dates: [WEEK[0]], ovByDate: saved });
        assert.deepEqual(p.consuming, [WEEK[0]], 'premise: the Monday is the week\'s first, so it is one of the four');
        assert.deepEqual(p.alreadyBooked, [], 'a new day, not one already booked');
        assert.equal(p.charged, 0, 'the Saturday stops costing, so the balance does not move');
        assert.equal(p.capFreed, 1, 'and the preview, the Spare line and the receipt say the Monday is at no cost');
        // The balance agrees: four counted before the save, four after.
        const ovs = [...saved.values()];
        const after = overridesAfterSave(ovs, { memberName: M.name, writes: p.writes });
        assert.equal(countedAlDates({ overrides: after, member: M, year: 2027 }).size,
            countedAlDates({ overrides: ovs, member: M, year: 2027 }).size + p.charged);
    });

    test('a booking that charges every new day frees nothing', () => {
        assert.equal(projectAlBooking({ member: M, dates: WEEK, ovByDate: new Map() }).capFreed, 0);
        const saved = new Map(WEEK.slice(0, 2).map(d => [d, al(d)]));
        assert.equal(projectAlBooking({ member: M, dates: WEEK.slice(2), ovByDate: saved }).capFreed, 0);
    });

    test('a Spare week a roster upload partly assigned still charges four for the whole week (owner, 22 Nov 2026)', () => {
        // The Friday and Saturday the upload gave named shifts — past the four, so they are the days the
        // old rule charged as shifts, a week of six. Leave over them records `replacedType: 'shift'`.
        const assigned = new Map(WEEK.slice(4).map(d => [d, { id: `s-${d}`, memberName: M.name, date: d, type: 'shift', value: '06:00-14:00', source: 'roster_import' }]));
        const p = projectAlBooking({ member: M, dates: WEEK, ovByDate: assigned });
        assert.deepEqual([p.consuming, p.freeWritten, p.charged], [WEEK.slice(0, 4), WEEK.slice(4), 4]);
    });

    // A SPARE WEEK OVER NEW YEAR SPENDS ITS FOUR ACROSS TWO ALLOWANCES (external review of v26.55). The four go in
    // date order, so a change to a December day moves a charge onto a January one, or back. Both directions were
    // silent: a removal made 2027's count rise with no warning, and a booking that moved a day from 2027 to 2026
    // was said to be "at no cost".
    const NY = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'];
    const nyMember = () => {
        for (let w = 1; w <= CONFIG.MAIN_ROSTER_WEEKS; w++) {
            const m = { ...M, currentWeek: w };
            if (NY.every(d => getBaseShift(m, new Date(`${d}T12:00:00`)) === 'SPARE')) return m;
        }
        assert.fail('premise: some week of the cycle is Spare over New Year 2026/27');
    };
    /** 2027 leave elsewhere until the year counts `n`, for `member` (fillTo, but for any member). */
    const fill2027 = (/** @type {any} */ member, /** @type {any[]} */ ovs, /** @type {number} */ n) => {
        for (let d = new Date(2027, 4, 1); countedAlDates({ overrides: ovs, member, year: 2027 }).size < n; d.setDate(d.getDate() + 1)) {
            const base = getBaseShift(member, new Date(d));
            if (d.getDay() !== 0 && !isRestShift(base) && base !== 'SPARE' && !isBankHoliday(new Date(d)))
                ovs.push({ ...al(formatISO(d)), memberName: member.name });
        }
        return ovs;
    };

    test('removing a December day of a New Year Spare week warns when January\'s allowance goes over', () => {
        const member = nyMember();
        const nyAl = (/** @type {string} */ d) => ({ ...al(d), memberName: member.name });
        const ovs = NY.map(nyAl);
        const ent = /** @type {number} */ (entitlementFor(member, 2027, ovs));
        fill2027(member, ovs, ent);
        assert.equal(countedAlDates({ overrides: ovs, member, year: 2027 }).size, ent, 'premise: 2027 is exactly at its allowance');
        const ovByDate = new Map(ovs.map(o => [o.date, o]));
        // The Monday deleted outright, and the Monday turned into a shift: either way 1 January becomes the week's fourth.
        for (const [how, args] of /** @type {Array<[string, any]>} */ ([
            ['deleted', { toSave: [], toDelete: [`al-${NY[0]}`] }],
            ['turned into a shift', { toSave: [{ memberName: member.name, date: NY[0], type: 'shift', value: '06:00-14:00', existingId: `al-${NY[0]}` }] }],
        ])) {
            const plan = planAlWeekSave({ member, memberName: member.name, overrides: ovs, ovByDate, ...args });
            assert.ok(plan.overage, `${how}: 2027 goes to ${ent + 1} of ${ent}, and the save must say so`);
            assert.equal(plan.overage.over, 1, how);
            assert.match(plan.overage.headline + plan.overage.detail, /2027/, how);
        }
    });

    test('a New Year Spare week change that leaves every year within its allowance warns of nothing', () => {
        const member = nyMember();
        const nyAl = (/** @type {string} */ d) => ({ ...al(d), memberName: member.name });
        const ovs = NY.map(nyAl);
        const ovByDate = new Map(ovs.map(o => [o.date, o]));
        const plan = planAlWeekSave({ member, memberName: member.name, overrides: ovs, ovByDate, toSave: [], toDelete: [`al-${NY[0]}`] });
        assert.equal(plan.overage, null, '2027 rises to 1, nowhere near its allowance');
    });

    test('booking a December day that moves a charge out of January is said per year, not "at no cost"', () => {
        const member = nyMember();
        const saved = new Map(NY.slice(2).map(d => [d, { ...al(d), memberName: member.name }]));
        assert.equal(countedAlDates({ overrides: [...saved.values()], member, year: 2026 }).size, 2, 'premise: 2 from 2026');
        assert.equal(countedAlDates({ overrides: [...saved.values()], member, year: 2027 }).size, 2, 'premise: 2 from 2027');
        const p = projectAlBooking({ member, dates: [NY[0]], ovByDate: saved });
        assert.equal(p.charged, 0, 'the combined total does not move');
        assert.equal(p.capFreed, 0, 'but 2026 has one day less, so the Monday is not free');
        assert.deepEqual(p.byYear, [{ year: 2026, charged: 1 }, { year: 2027, charged: -1 }]);
        assert.equal(p.spent, 1);
        assert.equal(yearShiftWords(p.byYear), '1 day from 2026, 1 day back to 2027');
        // The same sentence for more than one day agrees in number (third pass, 22 Dec 2026: "2 day" passed).
        assert.equal(yearShiftWords([{ year: 2026, charged: 2 }, { year: 2027, charged: -2 }]), '2 days from 2026, 2 days back to 2027');
        // The allowances agree with what is said.
        const ovs = [...saved.values()];
        const after = overridesAfterSave(ovs, { memberName: member.name, writes: p.writes });
        assert.equal(countedAlDates({ overrides: after, member, year: 2026 }).size, 3);
        assert.equal(countedAlDates({ overrides: after, member, year: 2027 }).size, 1);
    });

    // 1 Jan 2027: "✓ Deleted 4 days of Annual Leave", and 2027's figure fell by two with nothing said.
    test('deleting a Spare week\'s December days is said per year too, where January\'s days then cost; an ordinary delete adds nothing', () => {
        const member = nyMember(), rows = NY.map(d => ({ ...al(d), memberName: member.name })), december = rows.filter(r => r.date < '2027');
        const count = (/** @type {any[]} */ list) => [2026, 2027].map(year => countedAlDates({ overrides: list, member, year }).size);
        const before = count(rows), after = count(rows.filter(r => !december.includes(r)));
        assert.ok(after[1] > before[1] && after[0] === 0, `premise: 2027 is charged more once December has gone: ${before} → ${after}`);
        const n = (/** @type {number} */ c) => `${c} day${c === 1 ? '' : 's'}`;
        const said = `${n(before[0])} back to 2026, ${n(after[1] - before[1])} from 2027`, second = { ...member, name: 'R. Example' };
        const gone = (/** @type {any[]} */ deleted, overrides = rows, isRead = () => true) => ({ rows: deleted, overrides, members: [member, second, M], isRead });
        assert.deepEqual(deleteYearWords(gone(december)), [{ memberName: member.name, words: said }]);
        assert.deepEqual(deleteYearWords(gone(rows)), [], 'the whole booking gone costs no year more');
        assert.deepEqual(deleteYearWords(gone([al(WEEK[0])], WEEK.map(al))), []);
        assert.deepEqual(deleteYearWords(gone(december, rows, () => false)), [], 'somebody this page has not read: their days are not all here');
        assert.equal(deleteYearsSaid(gone(december)), ` — Annual Leave: ${said}`, 'Saved Changes names nobody where the rows are one person\'s');
        assert.equal(deleteYearsSaid(gone(december), ''), ` — ${said}`, 'after a line that says Annual Leave already');
        assert.equal(deleteYearsSaid(gone(rows)), '');
        const theirs = rows.map(r => ({ ...r, id: `r-${r.id}`, memberName: second.name })), both = [...rows, ...theirs];
        assert.equal(deleteYearsSaid(gone(both.filter(r => r.date < '2027'), both)), ` — Annual Leave for ${member.name}: ${said}; Annual Leave for R. Example: ${said}`);
        assert.equal(deleteYearsSaid(gone([...december, theirs[5]], both)), ` — Annual Leave for ${member.name}: ${said}`);
        const week = (/** @type {any[]} */ toSave, /** @type {string[]} */ toDelete) => weekYearWords({ member, memberName: member.name, overrides: rows, toSave, toDelete });
        assert.equal(week([], december.map(r => r.id)), said, 'Change a Shift says it too, the leave taken off or another shift put on');
        assert.equal(week(december.map(r => ({ memberName: member.name, date: r.date, type: 'shift', value: '06:00-14:00' })), []), said);
        assert.equal(week([{ memberName: member.name, date: NY[5], type: 'shift', value: '06:00-14:00' }], []), '', 'a January day that cost nothing');
    });

    test('a week inside one year still says the freed day is at no cost, with nothing per year to add', () => {
        const saved = new Map(WEEK.slice(2).map(d => [d, al(d)]));
        const p = projectAlBooking({ member: M, dates: [WEEK[0]], ovByDate: saved });
        assert.equal(p.capFreed, 1);
        assert.equal(p.spent, 0);
        assert.equal(yearShiftWords(p.byYear), '', 'one year, so the headline\'s figure is the whole story');
    });

    test('a Dispatcher\'s Spare days are not capped: each costs one (owner, 21 Nov 2026)', () => {
        let disp = null;
        for (let w = 1; w <= 10 && !disp; w++) {
            const m = { name: 'Dispatch Tester', rosterType: 'dispatcher', currentWeek: w, role: 'Dispatcher' };
            if (WEEK.filter(d => getBaseShift(m, new Date(`${d}T12:00:00`)) === 'SPARE').length > 4) disp = m;
        }
        assert.ok(disp, 'premise: a Dispatcher week with more than four Spare days');
        const spare = WEEK.filter(d => getBaseShift(disp, new Date(`${d}T12:00:00`)) === 'SPARE');
        const p = projectAlBooking({ member: disp, dates: spare, ovByDate: new Map() });
        assert.deepEqual(p.consuming, spare);
        assert.deepEqual(p.freeWritten, []);
    });
});

// WHAT THE HEADLINE DOES NOT COUNT, SAID AS A SENTENCE
// "(+ 1 rest day skipped, 1 Sunday set as a rest day)" left the reader to work out what "+" and "skipped" meant, and a
// part that carries a bracket of its own nested inside it. Each part is a clause, counted properly.
describe('alsoNote and sundayShiftWords — the days beside a range preview\'s headline', () => {
    test('one clause per part, after the range, and nothing when there is nothing to add', () => {
        assert.equal(alsoNote(['1 rest day not counted', sundayShiftWords(1)]),
            '. <span class="preview-also">Also: 1 rest day not counted; <br>1 rostered Sunday set as a rest day (Sundays aren’t contracted)</span>');
        assert.equal(alsoNote(['', '2 already booked']), '. <span class="preview-also">Also: 2 already booked</span>', 'an empty part is not a clause');
        assert.doesNotMatch(alsoNote(['2 already booked']), /<em>/, 'upright: the longest sentence on the card is not set in italics');
        assert.equal(alsoNote([]), '');
        assert.equal(alsoNote(['']), '');
    });
    test('Sundays are counted properly', () => {
        assert.equal(sundayShiftWords(0), '');
        assert.equal(sundayShiftWords(2), '2 rostered Sundays set as rest days (Sundays aren’t contracted)');
    });
});

// THE BOXING DAY CHAIN RUNS PAST THE NEXT YEAR (admin audit, 16 Dec 2026, B1)
// `allowanceYearsOf` names a date's year and the next. But leave from 27 December that spends year Y's day in
// lieu in Y takes Y+1's carried day; Y+1, now short, spends its OWN Boxing Day's day in lieu itself, and Y+2
// loses that one. The probe: Boxing Day 2028 and 2029 worked, 2028 full, 2029 = 32 + 1 with a day after 27
// December, 2030 = 33. One day booked on 29 December 2028 left 2030 at 33 of 32 and no bar was raised. Each
// test below goes through a path a save consults: the range card's composition, the week grid's planner, the
// Saved Changes delete planner and the Absence card's projection.
describe('the over-allowance check follows the Boxing Day chain to every year it reaches', () => {
    const P = { ...fixedCea, name: 'C. Chain' };
    let seq = 0;
    const rec = (/** @type {string} */ date, /** @type {string} */ type, /** @type {string} */ value) =>
        ({ id: `chain-${++seq}`, memberName: P.name, date, type, value, createdAt: { seconds: 1800000000 + seq } });
    /** `n` days from `from` to `to` that cost a day of leave on their own. */
    const costing = (/** @type {string} */ from, /** @type {string} */ to, /** @type {number} */ n) => {
        const out = [];
        for (const d = new Date(`${from}T12:00:00`); out.length < n && formatISO(d) <= to; d.setDate(d.getDate() + 1)) {
            if (consumesEntitlement(P, formatISO(d), NO_OV)) out.push(formatISO(d));
        }
        assert.equal(out.length, n, `premise: ${n} costing days from ${from}`);
        return out;
    };
    const al = (/** @type {string} */ d) => rec(d, 'annual_leave', 'AL');
    const box28 = rec('2028-12-26', 'shift', '12:00-19:00');
    const box29 = rec('2029-12-26', 'shift', '12:00-19:00');
    const y28 = costing('2028-01-04', '2028-12-20', 32).map(al);
    const y29 = [...costing('2029-01-03', '2029-12-20', 32), ...costing('2029-12-27', '2029-12-31', 1)].map(al);
    const y30full = costing('2030-01-03', '2030-12-20', 33).map(al);
    const DEC28 = costing('2028-12-27', '2028-12-31', 1)[0];
    const chain = [box28, box29, ...y28, ...y29, ...y30full];
    const byDate = (/** @type {any[]} */ ovs) => new Map(ovs.map(o => [o.date, o]));

    test('premise: every year fits before the save — 2029 and 2030 each hold a day in lieu', () => {
        assert.equal(entitlementFor(P, 2028, chain), 32);
        assert.equal(entitlementFor(P, 2029, chain), 33);
        assert.equal(entitlementFor(P, 2030, chain), 33);
        assert.equal(countedAlDates({ overrides: chain, member: P, year: 2030 }).size, 33);
    });

    test('the range card: a day booked on 29 December 2028 leaves 2030 one over, and says so', () => {
        const overage = overageOfBooking({ member: P, overrides: chain, dates: [DEC28] });
        assert.ok(overage, 'the booking takes 2030’s day in lieu, two years on');
        assert.equal(overage.over, 1);
        assert.match(overage.headline, /2030/);
        assert.match(overage.detail, /33 days used of 32 allowed in 2030/);
    });

    test('the week grid: the same day saved in Change a Shift raises the same bar', () => {
        const { overage } = planAlWeekSave({ member: P, memberName: P.name, toSave: [{ date: DEC28, type: 'annual_leave', value: 'AL' }],
            ovByDate: byDate(chain), overrides: chain });
        assert.ok(overage);
        assert.match(overage.detail, /33 days used of 32 allowed in 2030/);
    });

    test('a delete: removing the work on Boxing Day 2028 leaves 2030 one over (2029 is unchanged)', () => {
        const overage = planAlDelete({ rows: [box28], members: [P], overrides: chain, isRead: () => true });
        assert.ok(overage, 'Boxing Day 2028’s day in lieu goes, 2029 spends its own, 2030 loses it');
        assert.match(overage.detail, /33 days used of 32 allowed in 2030/);
    });

    test('the Absence card: an absence over that Boxing Day names the day in lieu it takes back, and warns', () => {
        const r = projectAbsenceRange({ member: P, memberName: P.name, overrides: chain, ovByDate: byDate(chain), dates: ['2028-12-26'] });
        assert.deepEqual(r.lieuLost, ['2028-12-26'], 'the allowance falls, two years on — so the preview names it');
        assert.ok(r.overage);
        assert.match(r.overage.detail, /32 allowed in 2030/);
    });

    test('NO NEW BAR WHERE THE CASE WAS ALREADY RIGHT: with room in 2030 the same booking passes', () => {
        const room = [box28, box29, ...y28, ...y29, ...y30full.slice(1)];
        assert.equal(overageOfBooking({ member: P, overrides: room, dates: [DEC28] }), null);
        assert.equal(planAlWeekSave({ member: P, memberName: P.name, toSave: [{ date: DEC28, type: 'annual_leave', value: 'AL' }],
            ovByDate: byDate(room), overrides: room }).overage, null);
    });

    test('the chain stops at a Boxing Day not worked: the years are `allowanceYearsOf`’s, no more', () => {
        assert.deepEqual(allowanceYearsReached(P, [DEC28], [chain]), [2028, 2029, 2030]);
        assert.deepEqual(allowanceYearsReached(P, [DEC28], [chain.filter(o => o !== box29)]), [2028, 2029]);
        assert.deepEqual(allowanceYearsReached(P, ['2029-01-08'], [[]]), [2028, 2029, 2030]);
        assert.deepEqual(allowanceYearsReached(P, ['2028-06-12'], [[]]), [2028, 2029]);
        assert.deepEqual(allowanceYearsReached(P, ['2029-06-12', '2028-06-12'], [[]]), [2028, 2029, 2030], 'in year order, whatever order the days came in');
        // A day in lieu earned in EITHER picture counts: a save that records the work reaches on too.
        assert.deepEqual(allowanceYearsReached(P, ['2028-06-12'], [[], [box29]]), [2028, 2029, 2030]);
        assert.deepEqual(allowanceYearsReached(P, ['2028-06-12'], [[box29], []]), [2028, 2029, 2030]);
    });
});

// Audit test gap (16 Dec 2026): `yearFor` (a January day already moved to the year before is charged THERE) survived
// `d.substring(0, 4)`. The week grid re-saves a January rest day that holds leave moved to 2026, the warning accepted
// ("Use a leave day"): the day now costs, in 2026 (`nextLeaveYear` carries the move), and 2026 is full.
describe('a re-saved January day already charged to the year before is judged there', () => {
    test('2026 full: accepting the rest-day warning on a moved Saturday raises the 2026 bar', () => {
        const P = { ...fixedCea, name: 'Y. Year' };
        let seq = 0;
        const rec = (/** @type {string} */ date, /** @type {any} */ extra = {}) =>
            ({ id: `y${++seq}`, memberName: P.name, date, type: 'annual_leave', value: 'AL', createdAt: { seconds: 1800000000 + seq }, ...extra });
        /** @type {any[]} */ const full = [];
        for (const d = new Date(2026, 1, 2, 12); full.length < 32; d.setDate(d.getDate() + 1)) {
            if (consumesEntitlement(P, formatISO(d), NO_OV)) full.push(rec(formatISO(d)));
        }
        const SAT_JAN = '2027-01-16';   // its Monday-to-Saturday week is all January: no Spare week reaches 2026
        const ovs = [...full, rec(SAT_JAN, { leaveYear: 2026 })];
        const { overage } = planAlWeekSave({ member: P, memberName: P.name, toSave: [{ date: SAT_JAN, type: 'annual_leave', value: 'AL' }],
            ovByDate: new Map(ovs.map(o => [o.date, o])), swapAnswers: new Map([[SAT_JAN, true]]), overrides: ovs });
        assert.ok(overage, 'the day is 2026’s, and 2026 is full');
        assert.match(overage.detail, /33 days used of 32 allowed in 2026/);
    });
});

// Audit test gap (16 Dec 2026): the Christmas half of `keptLeave` survived its removal. Leave a document already holds
// on Boxing Day is not a day "left with nothing": the preview and the receipt say it stays.
describe('rangeSkippedDays — leave already on Christmas Day or Boxing Day is named as kept', () => {
    test('a Boxing Day holding leave is kept; one holding nothing is not', () => {
        const held = { memberName: fixedCea.name, date: '2026-12-26', type: 'annual_leave', value: 'AL' };
        const projection = { skipped: ['2026-12-25', '2026-12-26'], christmas: ['2026-12-25', '2026-12-26'] };
        const left = rangeSkippedDays({ projection, member: fixedCea, ovByDate: new Map([['2026-12-26', held]]) });
        assert.deepEqual(left.christmas, ['2026-12-25', '2026-12-26']);
        assert.deepEqual(left.keptLeave, ['2026-12-26']);
        assert.deepEqual(left.rest, []);
    });
});

describe('a range across a member\'s start date — projectAlBooking and rangeSkippedDays', () => {
    // Test audit, third pass (22 Dec 2026). Three lines about a member's START DATE could change with this file and
    // the range cards' own (admin-range-booking.test.mjs) green: the booking's own "before the start date" test
    // (`projectAlBooking`), and both halves of the split that keeps such a day out of "rest days" and names it as
    // what it is (`rangeSkippedDays`). The Absence card's preview was tested; the leave card's read neither list.
    test('a range across a start date: the days before it are never written — a record sitting on one included — and are named apart from rest days', () => {
        // An INVENTED member on the Mon–Fri line who starts on Monday 11 January 2027.
        //   Thu 7, Fri 8, Sat 9 Jan — before the start date (the Friday holds a shift a roster upload wrote early)
        //   Mon 11, Tue 12 Jan      — worked: the two days the booking writes and charges
        //   Sat 16 Jan              — a rest day after the start: skipped as a rest day
        const starter = { ...fixedCea, name: 'S. Starter', startDate: new Date(2027, 0, 11) };
        const dates = ['2027-01-07', '2027-01-08', '2027-01-09', '2027-01-11', '2027-01-12', '2027-01-16'];
        const early = { id: 'imp', memberName: starter.name, date: '2027-01-08', type: 'shift', value: '12:00-19:00', source: 'roster_import' };
        for (const ovByDate of [NO_OV, new Map([[early.date, early]])]) {
            const p = projectAlBooking({ member: starter, dates, ovByDate, skipRestDays: true });
            assert.deepEqual(p.writing, ['2027-01-11', '2027-01-12'], 'leave written on a day before the member started');
            assert.deepEqual(p.writes.map(w => w.date), ['2027-01-11', '2027-01-12']);
            assert.deepEqual([p.consuming, p.charged], [['2027-01-11', '2027-01-12'], 2], 'two working days, two days charged');
            const left = rangeSkippedDays({ projection: p, member: starter, ovByDate });
            assert.deepEqual(left.beforeStart, ['2027-01-07', '2027-01-08', '2027-01-09']);
            assert.deepEqual(left.rest, ['2027-01-16'], 'a day before the start date is not a "rest day not counted"');
        }
    });
});
