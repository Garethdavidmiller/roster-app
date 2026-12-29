// @lane hygiene
/**
 * admin-al-week-save.test.mjs — what one week-grid save does about the leave in it.
 * Run: node scripts/run-tests.mjs test/admin-al-week-save.test.mjs   (part of `npm run test:hygiene`)
 *
 * The decisions pinned here are about somebody's leave, and two of them are ORDERINGS, which is the
 * class of thing a test can hold and a reader cannot see: the answered-free drop happens before the
 * after picture is built, and the over-entitlement check reads the projection's `consuming` rather
 * than re-deriving from the stored record.
 *
 * Organised by what a wrong answer COSTS: a day of leave written that should not have been, a day
 * hidden from the entitlement check, or a bar that does not appear when somebody is being over-booked.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { getBaseShift, getPatternShift, isWorkedShift, CONFIG } from '../roster-data.js';
import { getBankHolidays } from '../special-days.js';
import { formatISO } from '../date-format.js';
import { inventedAtWorkOn, inventedRow } from '../test-fixtures/invented-members.mjs';
import { planAlLeave, planAlWeekSave, planAlDelete } from '../admin-al-week-save.js';
import { isChristmasLeaveDay } from '../christmas-leave.js';
// The cross-layer block at the foot needs the surfaces the review named, not just the planner:
// what the Calendar draws, what the entitlement costs, and what the receipt says.
import { buildSaveReceipt } from '../admin-save-receipt.js';
import { resolveEffectiveShift } from '../override-utils.js';
import { consumesEntitlement, countedAlDates, entitlementFor } from '../al-entitlement.js';
import { swapDecisionDates } from '../al-swapped-days.js';

// An INVENTED member on fixed pattern 1, the Mon–Fri line: every weekend is a rest day and every weekday is worked, so
// "working day" and "rest day" are unambiguous with no override at all.
const fixedCea = { name: 'F. Fixture', role: 'CEA', rosterType: 'fixed', currentWeek: 1 };
const MON = '2026-06-15';   // worked
const SAT = '2026-06-13';   // base rest day — the day the swap question is asked about
const NO_OV = new Map();

const al = (/** @type {string} */ date, /** @type {any} */ extra = {}) =>
    ({ memberName: 'F. Fixture', date, type: 'annual_leave', value: 'AL', note: '', ...extra });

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

/** 31 recorded days against a 32-day entitlement: one left. */
const oneDayLeft = (() => {
    /** @type {string[]} */ const dates = [];
    for (let d = new Date('2026-03-02T00:00:00'); dates.length < 31; d.setDate(d.getDate() + 1)) {
        const dow = d.getDay();
        if (dow !== 0 && dow !== 6) dates.push(formatISO(d));
    }
    return dates.map((date, i) => ({ id: 'x' + i, memberName: 'F. Fixture', type: 'annual_leave', date, value: 'AL' }));
})();

test('premise: `oneDayLeft` leaves exactly ONE day of the year\'s allowance', () => {
    // Every case that uses it assumes this, and nothing checked it (test audit, 7 Nov 2026).
    assert.equal(entitlementFor(fixedCea, '2026', oneDayLeft), oneDayLeft.length + 1);
    assert.equal(countedAlDates({ overrides: oneDayLeft, member: fixedCea, year: '2026' }).size, oneDayLeft.length);
});

// THE PREVIEW ASKS THE SAME PLAN (`planAlLeave`, admin-day-change.js `previewChanges`): what Change a Shift says
// beside Save is what Save does, so the leave half must be the save's own, and only the overage left out.
test('the preview\'s plan is the save\'s, less the over-allowance check', () => {
    const toSave = [al(MON), al(SAT), al('2026-12-25'), { memberName: 'F. Fixture', date: '2026-06-16', type: 'shift', value: '09:00-17:00' }];
    const saved = planAlWeekSave({ member: fixedCea, memberName: 'F. Fixture', toSave, ovByDate: NO_OV, overrides: oneDayLeft });
    const { consuming, ...previewed } = planAlLeave({ member: fixedCea, toSave, ovByDate: NO_OV });
    assert.ok(saved.skipped.length && saved.unanswered.length, 'premise: the batch has a day left alone and a day unanswered');
    const { overage, ...rest } = saved;
    assert.deepEqual(previewed, rest);
    assert.deepEqual(consuming, [MON], 'and the days it charges are the ones the save\'s check counts');
});

describe('a batch with no leave in it is not this module\'s business', () => {
    test('the SAME array comes back — not a copy, so nothing downstream can diverge', () => {
        const toSave = [{ memberName: 'F. Fixture', date: MON, type: 'shift', value: '09:00-17:00' }];
        const plan = planAlWeekSave({ member: fixedCea, memberName: 'F. Fixture', toSave, ovByDate: NO_OV });
        assert.equal(plan.toSave, toSave);
        assert.deepEqual(plan.skipped, []);
        assert.equal(plan.overage, null);
        assert.deepEqual(plan.unanswered, [], 'the early return carries the key too');
        assert.deepEqual(plan.changedUnder, [], 'and the other refusal\'s');
    });
});

describe('"rest day — free": not written, and NAMED', () => {
    test('the leave is dropped from the batch and returned as skipped', () => {
        const plan = planAlWeekSave({
            member: fixedCea, memberName: 'F. Fixture', toSave: [al(MON), al(SAT)],
            ovByDate: NO_OV, swapAnswers: new Map([[SAT, false]]),
        });
        assert.deepEqual(plan.toSave.map(e => e.date), [MON]);
        assert.deepEqual(plan.skipped, [SAT]);
        assert.deepEqual(plan.unanswered, [], '"rest day — free" is a SKIP, not a refusal');
    });

    test('only the LEAVE on that date goes — another row for the same day survives', () => {
        // A save can carry more than one row for a date, and none of the rest was answered "free".
        const correction = { memberName: 'F. Fixture', date: SAT, type: 'correction', value: 'RD' };
        const plan = planAlWeekSave({
            member: fixedCea, memberName: 'F. Fixture', toSave: [al(SAT), correction],
            ovByDate: NO_OV, swapAnswers: new Map([[SAT, false]]),
        });
        assert.deepEqual(plan.toSave, [correction]);
    });

    test('a day answered SWAPPED is kept — the answer decides, not the calendar', () => {
        const plan = planAlWeekSave({
            member: fixedCea, memberName: 'F. Fixture', toSave: [al(SAT)],
            ovByDate: NO_OV, swapAnswers: new Map([[SAT, true]]),
        });
        assert.deepEqual(plan.toSave.map(e => e.date), [SAT], 'a declared swap is written');
        assert.deepEqual(plan.skipped, []);
        assert.deepEqual(plan.unanswered, [], 'answered is not unanswered');
    });
});

// A REST DAY RECORDED ON THE DAY IS WARNED ABOUT TOO (owner, 30 Nov 2026)
// The Calendar shows a working day with a `correction` on it as rest, so leave there is warned about: unaccepted
// it is withheld and named, accepted it is written as counting, and the allowance check counts it.
describe('leave over a rest day RECORDED on a working day: the warning, and what accepting it does', () => {
    const setRest = { id: 'c-mon', memberName: 'F. Fixture', date: MON, type: 'correction', value: 'RD' };
    const ov = new Map([[MON, setRest]]);

    test('unaccepted: withheld from the batch and returned to be named', () => {
        const plan = planAlWeekSave({ member: fixedCea, memberName: 'F. Fixture', toSave: [al(MON, { existingId: 'c-mon' })],
            ovByDate: ov, swapAnswers: new Map(), overrides: [setRest] });
        assert.deepEqual(plan.unanswered, [MON]);
        assert.deepEqual(plan.toSave, [], 'never written free without a word');
    });

    test('accepted: written, and charged a day', () => {
        const plan = planAlWeekSave({ member: fixedCea, memberName: 'F. Fixture', toSave: [al(MON, { existingId: 'c-mon', swapped: true })],
            ovByDate: ov, swapAnswers: new Map([[MON, true]]), overrides: [setRest] });
        assert.deepEqual(plan.unanswered, []);
        assert.deepEqual(plan.changedUnder, []);
        assert.deepEqual(plan.toSave.map(e => e.date), [MON]);
    });

    test('accepted at one day left, it is the day that tips the year over: the bar asks', () => {
        const plan = planAlWeekSave({ member: fixedCea, memberName: 'F. Fixture',
            toSave: [al('2026-06-16'), al(MON, { existingId: 'c-mon', swapped: true })],
            ovByDate: ov, swapAnswers: new Map([[MON, true]]), overrides: [...oneDayLeft, setRest] });
        assert.equal(plan.overage?.over, 1, 'two days charged against one left — the recorded rest day counts once accepted');
    });
});

describe('UNANSWERED: the question the planner used to compute and throw away', () => {
    // `projectAlBooking`'s contract says an unanswered rest day "blocks the save". This planner
    // computed that set and discarded it, so the day was written while `consuming` excluded it —
    // leave recorded that cost nothing, which is the failure v23.75 exists to prevent.
    //
    // The coordinator's per-row check is what NAMES the day, and it reads a flag `renderWeekGrid`
    // writes once. This planner reads the record at SAVE time, and the two diverge when the
    // override cache changes without a re-render — which the AL/absence range delete does on
    // purpose while edits are staged. So the refusal has to be decidable from the planner's own
    // inputs, and these tests are what say it is.

    test('an unanswered day never reaches the entitlement check either', () => {
        // The two have to agree: a day that is not written must not be counted, and a day that IS
        // written must be. Withholding without this would just move the disagreement.
        const plan = planAlWeekSave({
            member: fixedCea, memberName: 'F. Fixture',
            toSave: [al(SAT)], ovByDate: NO_OV, swapAnswers: new Map(),
            overrides: oneDayLeft,
        });
        assert.equal(plan.overage, null, 'nothing is being written, so nothing is over-booked');
    });

    test('a rest day with NO answer is withheld, not written — and the rest of the batch still saves', () => {
        const plan = planAlWeekSave({
            member: fixedCea, memberName: 'F. Fixture',
            toSave: [al(MON), al(SAT)], ovByDate: NO_OV, swapAnswers: new Map(), overrides: [],
        });
        assert.deepEqual(plan.unanswered, [SAT], 'the planner must report the day it could not judge');
        assert.deepEqual(plan.toSave.map(e => e.date), [MON],
            'it must not write leave it cannot charge, and one open question is not a dead save');
    });

    // Test audit, third pass (22 Dec 2026): "only the LEAVE goes" was pinned for a day answered "free" and for
    // neither of the other two withholdings — each could drop every row on the date with this file green.
    test('only the LEAVE on an unanswered day is withheld — another row for the same day is still written', () => {
        const correction = { memberName: 'F. Fixture', date: SAT, type: 'correction', value: 'RD' };
        const plan = planAlWeekSave({ member: fixedCea, memberName: 'F. Fixture', toSave: [al(SAT), correction],
            ovByDate: NO_OV, swapAnswers: new Map(), overrides: [] });
        assert.deepEqual(plan.unanswered, [SAT], 'premise: the Saturday is not answered');
        assert.deepEqual(plan.toSave, [correction]);
    });
    // ANSWERED is untouched by all of this — the control is "rest day — free", above, in both directions.
});

describe('CHANGED UNDER AN ANSWER: the mirror of the unanswered day (review, Nov 2026)', () => {
    // The row asked about its rest day when it was drawn, and was answered; a read landing while it sat
    // staged put a record on the day that SETTLES the question. The projection, reading the fresh map,
    // stopped asking and dropped the answer — so "No — rest day, nothing recorded" was written and cost a day, and a stale
    // "Yes, swapped — uses a leave day" still recorded a swap (the row's `swapped` flag) the allowance check counted free.
    const imported = { id: 'imp', memberName: 'F. Fixture', date: SAT, type: 'shift', value: '07:00-15:00', source: 'roster_import' };
    const rdw = { ...imported, id: 'rdw', type: 'rdw' };

    test('answered "free", and a shift has been recorded there since: withheld and named, never written', () => {
        const ov = new Map([[SAT, imported]]);
        const plan = planAlWeekSave({ member: fixedCea, memberName: 'F. Fixture', toSave: [al(SAT, { existingId: null })],
            ovByDate: ov, swapAnswers: new Map([[SAT, false]]), overrides: [imported] });
        assert.ok(consumesEntitlement(fixedCea, SAT, ov), 'premise: leave over that shift would cost a day');
        assert.deepEqual(plan.changedUnder, [SAT]);
        assert.deepEqual(plan.toSave, [], 'the answer said nothing is written');
    });

    test('answered "swapped", and Rest Day Working has been recorded there since: withheld, never written as a swap', () => {
        const plan = planAlWeekSave({ member: fixedCea, memberName: 'F. Fixture', toSave: [al(SAT, { existingId: null, swapped: true })],
            ovByDate: new Map([[SAT, rdw]]), swapAnswers: new Map([[SAT, true]]), overrides: [rdw] });
        assert.deepEqual(plan.changedUnder, [SAT]);
        assert.deepEqual(plan.toSave, []);
    });

    test('CONTROL: an answer the day is still asked about is applied, and the rest of the batch saves', () => {
        const plan = planAlWeekSave({ member: fixedCea, memberName: 'F. Fixture', toSave: [al(MON), al(SAT)],
            ovByDate: NO_OV, swapAnswers: new Map([[SAT, true]]), overrides: [] });
        assert.deepEqual(plan.changedUnder, []);
        assert.deepEqual(plan.toSave.map(e => e.date), [MON, SAT]);
        const mixed = planAlWeekSave({ member: fixedCea, memberName: 'F. Fixture', toSave: [al(MON), al(SAT, { existingId: null })],
            ovByDate: new Map([[SAT, imported]]), swapAnswers: new Map([[SAT, false]]), overrides: [imported] });
        assert.deepEqual(mixed.toSave.map(e => e.date), [MON], 'a changed day does not take the working day with it');
        // …nor another row of its own day: only the leave was answered about (third pass, 22 Dec 2026).
        const correction = { memberName: 'F. Fixture', date: SAT, type: 'correction', value: 'RD' };
        const twoRows = planAlWeekSave({ member: fixedCea, memberName: 'F. Fixture', toSave: [al(SAT, { existingId: null }), correction],
            ovByDate: new Map([[SAT, imported]]), swapAnswers: new Map([[SAT, false]]), overrides: [imported] });
        assert.deepEqual([twoRows.changedUnder, twoRows.toSave], [[SAT], [correction]]);
    });

    test('A WITHHELD DAY IS NOT COSTED: the over-allowance check counts only what the save writes (ordering 1)', () => {
        // Admin audit, 16 Dec 2026 (G5). The one caller refuses on `changedUnder` before it reads `overage`
        // (admin-week-save-flow.js), so the exclusion is held HERE, on the function's own output. One day left:
        // Monday spends it; the changed-under Saturday, counted, would put the year over.
        const plan = planAlWeekSave({ member: fixedCea, memberName: 'F. Fixture', toSave: [al(MON), al(SAT, { existingId: null })],
            ovByDate: new Map([[SAT, imported]]), swapAnswers: new Map([[SAT, false]]), overrides: [...oneDayLeft, imported] });
        assert.deepEqual([plan.toSave.map(e => e.date), plan.changedUnder], [[MON], [SAT]], 'premise: Saturday is withheld');
        assert.equal(plan.overage, null, 'the withheld Saturday was costed — as leave never written');
        // CONTROL: the same Saturday still asked about, and accepted, IS written and does tip the year.
        const accepted = planAlWeekSave({ member: fixedCea, memberName: 'F. Fixture', toSave: [al(MON), al(SAT)],
            ovByDate: NO_OV, swapAnswers: new Map([[SAT, true]]), overrides: oneDayLeft });
        assert.notEqual(accepted.overage, null);
    });
});

describe('the over-entitlement bar', () => {
    test('THE v23.79 REGRESSION, at the save: a declared swap counts toward the year', () => {
        // Two consuming days against one remaining. The swapped rest day is not a `shift` override
        // anywhere yet, so anything re-deriving from the stored record would filter it out as REST
        // and let the member be booked two days with no bar — then charge them both.
        const plan = planAlWeekSave({
            member: fixedCea, memberName: 'F. Fixture', toSave: [al(MON), al(SAT)],
            ovByDate: NO_OV, swapAnswers: new Map([[SAT, true]]), overrides: oneDayLeft,
        });
        assert.ok(plan.overage, 'two consuming days against one remaining must raise the bar');
        assert.equal(plan.overage.headline, 'F. Fixture will be 1 day over their 2026 annual leave allowance');
    });

    test('the same booking with that day answered FREE does not warn — it is not being charged', () => {
        const plan = planAlWeekSave({
            member: fixedCea, memberName: 'F. Fixture', toSave: [al(MON), al(SAT)],
            ovByDate: NO_OV, swapAnswers: new Map([[SAT, false]]), overrides: oneDayLeft,
        });
        assert.equal(plan.overage, null);
        assert.deepEqual(plan.skipped, [SAT]);
    });

    test('a written day that COSTS NOTHING must not push anybody over', () => {
        // The bar reads the projection's `consuming`, not the batch, and this is where the two
        // differ: leave over an `rdw` rest day IS written — the member gave back overtime, and the
        // calendar should say so — but declining overtime is not leave, so it charges nothing. A
        // check counting the batch would raise a bar against a day nobody is being charged for.
        const ov = new Map([[SAT, { type: 'rdw', value: '08:00-16:00', date: SAT }]]);
        const plan = planAlWeekSave({
            member: fixedCea, memberName: 'F. Fixture', toSave: [al(MON), al(SAT)],
            ovByDate: ov, overrides: oneDayLeft,
        });
        assert.deepEqual(plan.toSave.map(e => e.date), [MON, SAT], 'both are written');
        assert.deepEqual(plan.skipped, [], 'nobody was asked about it, so nothing was left alone');
        assert.equal(plan.overage, null, 'only one of the two costs a day — 31 + 1 is the entitlement');
    });

    test('nothing consuming, nothing to check', () => {
        const plan = planAlWeekSave({
            member: fixedCea, memberName: 'F. Fixture', toSave: [al(SAT)],
            ovByDate: NO_OV, swapAnswers: new Map([[SAT, false]]), overrides: oneDayLeft,
        });
        assert.equal(plan.overage, null);
    });
});

describe('ORDERING: the drop happens before the after picture is built', () => {
    // The after picture (`overridesAfterSave`) REPLACES the dates this batch overwrites, so they are not
    // counted twice against the year. A day left alone overwrites nothing — replacing it would hide a day
    // of the member's EXISTING leave from the check, and the bar would not appear when it should.
    // `replacedType: 'shift'` is what makes this record COUNT: leave on a rest day costs nothing
    // unless the member was swapped onto it, and that field is how a previous save recorded exactly
    // that (v23.75). The first cut of this block left it out and FAILED — correctly, because a plain
    // leave record on a rest day is free, so excluding it or not moves no arithmetic and the ordering
    // these tests exist for would have been unobservable either way.
    const recordedSat = { id: 'sat-al', memberName: 'F. Fixture', type: 'annual_leave', date: SAT,
                          value: 'AL', replacedType: 'shift' };

    test('a day answered FREE does not excuse its own existing record from the count', () => {
        // 31 elsewhere + this one = 32 recorded. Re-staging SAT and answering "free" writes nothing,
        // so that record stands; booking MON on top is the 33rd day and must warn.
        const plan = planAlWeekSave({
            member: fixedCea, memberName: 'F. Fixture',
            toSave: [al(MON), al(SAT, { existingId: 'sat-al' })],
            ovByDate: NO_OV, swapAnswers: new Map([[SAT, false]]),
            overrides: [...oneDayLeft, recordedSat],
        });
        assert.deepEqual(plan.skipped, [SAT]);
        assert.equal(plan.overage?.over, 1, 'the untouched record must still count — 32 already used, 1 more booked');
    });

    test('a day that IS overwritten is replaced in the after picture, so it is not counted twice', () => {
        // The mirror image: re-saving a day that already holds leave replaces it. Counted beside its
        // old record, this same booking would read as 33 days.
        const plan = planAlWeekSave({
            member: fixedCea, memberName: 'F. Fixture',
            toSave: [al(SAT, { existingId: 'sat-al' })],
            ovByDate: NO_OV, swapAnswers: new Map([[SAT, true]]),
            overrides: [...oneDayLeft, recordedSat],
        });
        assert.equal(plan.overage, null, 'replacing a recorded day is not a new day');
    });

    test('a DELETED leave document is excluded too — it is being removed, not re-counted', () => {
        const plan = planAlWeekSave({
            member: fixedCea, memberName: 'F. Fixture', toSave: [al(MON)], toDelete: ['sat-al'],
            ovByDate: NO_OV, overrides: [...oneDayLeft, recordedSat],
        });
        assert.equal(plan.overage, null, 'deleting one day and booking another is a net nil');
    });

    test('leave OVERWRITTEN BY ANOTHER TYPE is excluded too (review A16)', () => {
        // One recorded day changed back to a Shift, one new day booked: a net nil, which used to
        // read as "1 day over" because only leave rows' existingIds were excluded.
        const recordedTue = { id: 'tue-al', memberName: 'F. Fixture', type: 'annual_leave', date: '2026-06-16', value: 'AL' };
        const plan = planAlWeekSave({
            member: fixedCea, memberName: 'F. Fixture',
            toSave: [al(MON), { memberName: 'F. Fixture', date: '2026-06-16', type: 'shift', value: '12:00-19:00', note: '', existingId: 'tue-al' }],
            ovByDate: NO_OV, overrides: [...oneDayLeft, recordedTue],
        });
        assert.equal(plan.overage, null, 'the day given back pays for the day booked');
    });
});

describe('LEGACY DATA: a rest day that already holds leave, answered "rest day — free"', () => {
    // THE REVIEWER'S ASK (external review of v23.92), and it turned out to be a defect rather than
    // just an untested path. Answering "free" writes nothing and leaves the existing document
    // alone — which is right, because answering a question is not an instruction to delete and the
    // untick path owns removal. But the Calendar goes on showing 🏖️ AL, and the receipt used to
    // report that day in the same words as a genuinely empty one: "rest day — no leave needed, nothing to record".
    //
    // It is reachable with real data, not hypothetical: every annual-leave document the WEEK GRID
    // wrote onto a rest day before v23.88 carries no `replacedType`, which is exactly the shape
    // `al-swapped-days.js` re-asks about.
    //
    // So this pins the three layers the review named — what stays in Firestore, what the Calendar
    // shows, what the receipt says — together, in one test, because the defect was that they
    // disagreed while each was individually fine.
    const legacyAl = { id: 'legacy-al', memberName: 'F. Fixture', type: 'annual_leave', date: SAT, value: 'AL' };
    const heldLegacy = new Map([[SAT, legacyAl]]);
    const answeredFree = new Map([[SAT, false]]);

    /** The staged row: the admin taps AL on a day that already shows it. */
    const restage = () => [al(SAT, { existingId: 'legacy-al' })];

    test('the question IS asked — legacy data has no provenance to settle it', () => {
        assert.deepEqual(swapDecisionDates({ dates: [SAT], memberObj: fixedCea, ovByDate: heldLegacy }), [SAT],
            'a record with no replacedType cannot answer the swap question on its own');
    });

    test('FIRESTORE: nothing is written and nothing is deleted — the record stands', () => {
        const plan = planAlWeekSave({ member: fixedCea, memberName: 'F. Fixture', toSave: restage(),
            ovByDate: heldLegacy, swapAnswers: answeredFree, overrides: [legacyAl] });
        assert.deepEqual(plan.toSave, [], 'answering free must not write leave');
        assert.deepEqual(plan.skipped, [SAT]);
        assert.deepEqual(plan.keptLeave, [SAT], 'the day still holds leave, and the save must say so');
    });

    test('CALENDAR: the surviving record still displays as leave', () => {
        // The half that made the old receipt wrong. Nothing in the save path changes this.
        const base = getBaseShift(fixedCea, new Date(SAT + 'T00:00:00'));
        assert.equal(base, 'RD', 'fixture check: this is a base rest day');
        assert.equal(resolveEffectiveShift(legacyAl, base, false).shift, 'AL',
            'the reader will still see leave on this day');
    });

    test('ENTITLEMENT: and it goes on costing nothing — the three layers agree on the money', () => {
        // The real signature is (member, date, ovByDate). This was called with ONE object, so `date`
        // was undefined and the function returned false before it looked at anything — the assertion
        // could not fail (test audit, 7 Nov 2026: charging every rest day left it green).
        assert.equal(consumesEntitlement(fixedCea, SAT, heldLegacy), false);
        // The control, so a function that never charges anything cannot pass either: the Monday
        // after is a working day on this line, and leave there costs a day.
        assert.equal(consumesEntitlement(fixedCea, '2026-06-15', new Map()), true, 'a working weekday must cost a day');
    });

    test('RECEIPT: the line says the leave was left, and how to clear it', () => {
        const plan = planAlWeekSave({ member: fixedCea, memberName: 'F. Fixture', toSave: restage(),
            ovByDate: heldLegacy, swapAnswers: answeredFree, overrides: [legacyAl] });
        const receipt = buildSaveReceipt({ toSave: [], removed: [], memberName: 'F. Fixture',
            formatDate: d => d, describe: () => '', skipped: plan.skipped, keptLeave: plan.keptLeave });
        const line = receipt.lines.find(l => l.includes(SAT));
        assert.ok(line, 'the day must still be named');
        assert.match(line, /the leave already recorded here stays/, 'the receipt must not imply the day is now clear');
        // …by the control that removes it: since 10 Nov 2026 an untick never deletes (owner), so "untick"
        // would send the admin to a control that leaves the leave exactly where it is.
        assert.match(line, /to remove it, select AL on this day again/, 'and must say how to remove what remains');
        assert.doesNotMatch(line, /untick/, 'an untick no longer removes anything');
        assert.doesNotMatch(line, /no leave needed/,
            'that is the wording for an EMPTY day — using it here contradicts the Calendar');
    });

    test('THE CONTROL: with no existing record the wording is unchanged', () => {
        // Without this the fix could be "every skipped day now says leave was left", which would be
        // the same defect pointing the other way.
        const plan = planAlWeekSave({ member: fixedCea, memberName: 'F. Fixture', toSave: [al(SAT)],
            ovByDate: NO_OV, swapAnswers: answeredFree });
        assert.deepEqual(plan.keptLeave, []);
        const receipt = buildSaveReceipt({ toSave: [], removed: [], memberName: 'F. Fixture',
            formatDate: d => d, describe: () => '', skipped: plan.skipped, keptLeave: plan.keptLeave });
        assert.match(receipt.lines[0], /rest day — no leave needed, nothing to record/);
    });

    test('a record being DELETED in the same save is not "kept"', () => {
        const plan = planAlWeekSave({ member: fixedCea, memberName: 'F. Fixture', toSave: restage(),
            toDelete: ['legacy-al'], ovByDate: heldLegacy, swapAnswers: answeredFree,
            overrides: [legacyAl] });
        assert.deepEqual(plan.keptLeave, [],
            'the document is going — reporting it as left in place would be the inverse lie');
    });

    test('an ABSENCE on that day is not leave, so the wording stays "no leave needed"', () => {
        // Deliberate. The claim the line makes is about LEAVE, and it is true here: none was
        // recorded. The absence is still visible in the grid, which re-renders for exactly this
        // reason (v23.89), and the swap question is never wired to the Absence card.
        const absence = { id: 'sick-1', memberName: 'F. Fixture', type: 'sick', date: SAT, value: 'SICK' };
        const plan = planAlWeekSave({ member: fixedCea, memberName: 'F. Fixture', toSave: restage(),
            ovByDate: new Map([[SAT, absence]]), swapAnswers: answeredFree, overrides: [absence] });
        assert.deepEqual(plan.keptLeave, []);
    });
});

describe('a save that moves the Boxing Day day in lieu is costed against the allowance AFTER it (6 Nov 2026 review)', () => {
    // A plain CEA due at work on Boxing Day 2026: working it earns a day in lieu (christmas-leave.js),
    // so 32 days of contract leave become 33 — in 2027, the NEXT year's allowance (owner, 15 Nov
    // 2026), which is why the leave below is 2027's. The week grid costed every save against the
    // allowance BEFORE it, so unticking the worked Boxing Day and booking a day in the same save
    // showed no bar and left the member one over, and recording the work with a day of leave raised a
    // false one.
    const BOXING = '2026-12-26';
    const cea = inventedAtWorkOn({ getPatternShift, isWorkedShift, CONFIG }, new Date(2026, 11, 26));
    /** Working days the member's pattern has in `year`, from March. @param {number} year */
    const workdaysIn = year => {
        /** @type {string[]} */ const out = [];
        for (let d = new Date(year, 2, 2); out.length < 34; d.setDate(d.getDate() + 1)) {
            const shift = getBaseShift(cea, d);
            if (d.getDay() !== 0 && isWorkedShift(shift) && shift !== 'SPARE') out.push(formatISO(d));
        }
        return out;
    };
    const workdays = workdaysIn(2027);
    const leave = (/** @type {number} */ n, days = workdays) => days.slice(0, n)
        .map((date, i) => ({ id: 'w' + i, memberName: cea.name, type: 'annual_leave', date, value: 'AL' }));
    const worked = { id: 'bx', memberName: cea.name, type: 'rdw', date: BOXING, value: '06:00-14:00' };
    const plan = (/** @type {any[]} */ overrides, /** @type {any[]} */ toSave, /** @type {string[]} */ toDelete = []) =>
        planAlWeekSave({ member: cea, memberName: cea.name, toSave, toDelete, overrides,
            ovByDate: new Map(overrides.map(o => [o.date, o])) });
    const book = (/** @type {string} */ date) => ({ memberName: cea.name, date, type: 'annual_leave', value: 'AL', note: '' });

    test('unticking the worked Boxing Day and booking a day with one left raises the bar', () => {
        const p = plan([...leave(32), worked], [book(workdays[32])], ['bx']);
        assert.ok(p.overage, 'the day in lieu goes with the work, so the one day left is gone');
        assert.equal(p.overage.over, 1);
    });

    test('recording the Boxing Day work with a day of leave at the limit is NOT over', () => {
        const p = plan(leave(32), [book(workdays[32]), { memberName: cea.name, date: BOXING, type: 'rdw', value: '06:00-14:00', note: '' }]);
        assert.equal(p.overage, null, 'the work earns the day the leave spends: 33 used of 33');
    });

    test('deleting only the worked Boxing Day at the limit is caught, though no leave is in the save', () => {
        const p = plan([...leave(33), worked], [], ['bx']);
        assert.ok(p.overage, '33 days recorded against an allowance that drops back to 32');
        assert.equal(p.overage.over, 1);
        assert.match(p.overage.detail, /allowed in 2027/, 'the year it falls in is 2027, though the record is dated 2026');
    });

    test('2026 is not the year it moves: a member at 32 of 32 in 2026 is over by booking a 2026 day, worked Boxing Day or not', () => {
        const in2026 = workdaysIn(2026);
        const p = plan([...leave(32, in2026), worked], [book(in2026[32])]);
        assert.ok(p.overage, 'the day in lieu is 2027\'s');
        assert.match(p.overage.detail, /33 days used of 32 allowed in 2026/);
    });

    test('a save that spends nothing and moves no allowance never raises the bar, over or not', () => {
        const p = plan(leave(34), [{ memberName: cea.name, date: workdays[33], type: 'shift', value: '09:00-17:00', note: '' }]);
        assert.equal(p.overage, null);
    });

    // 7 Nov 2026 review: the no-leave path raised the bar where the save over-books nobody
    test('leave turned into a shift, in the save that removes the worked Boxing Day, ends AT the limit — no bar', () => {
        // 33 on record against 33 (32 and the day in lieu). Retyping one day of leave and removing the
        // work leaves 32 used of 32. The retyped day used to stay in the count: "1 day over".
        const p = plan([...leave(33), worked],
            [{ memberName: cea.name, date: workdays[32], type: 'shift', value: '09:00-17:00', note: '', existingId: 'w32' }], ['bx']);
        assert.equal(p.overage, null);
    });

    test('recording the Boxing Day work for a member already over RAISES the allowance — no bar', () => {
        // 34 of 32 before, 34 of 33 after: the save spends nothing and leaves them a day better off.
        const p = plan(leave(34), [{ memberName: cea.name, date: BOXING, type: 'rdw', value: '06:00-14:00', note: '' }]);
        assert.equal(p.overage, null);
    });

    test('…while removing the work from a member already over still raises it — the allowance falls', () => {
        const p = plan([...leave(34), worked], [], ['bx']);
        assert.ok(p.overage, '34 recorded against an allowance that drops from 33 to 32');
        assert.equal(p.overage.over, 2);
    });

    test("a Dispatcher's RDW on a rest-day bank holiday moves no allowance — no bar for one already over (owner, 29 Nov 2026)", () => {
        const { disp, bh } = dispatcherOnBankHoliday(false);
        const allowance = /** @type {number} */ (entitlementFor(disp, '2026', []));
        /** @type {any[]} */ const recs = [];
        // TWO over. Until 29 Nov 2026 the RDW earned a day in lieu and the allowance rose; a Dispatcher's
        // days in lieu are now the clerks' `lieuDays` (al-contract.js), so it moves nothing, and a save that
        // spends nothing and moves no allowance never raises the bar.
        for (let d = new Date(2026, 0, 2); recs.length < allowance + 2; d.setDate(d.getDate() + 1)) {
            const iso = formatISO(d);
            if (d.getDay() !== 0 && iso !== bh && isWorkedShift(getBaseShift(disp, d)) && getBaseShift(disp, d) !== 'SPARE')
                recs.push({ id: 'd' + recs.length, memberName: disp.name, type: 'annual_leave', date: iso, value: 'AL' });
        }
        const rdw = { memberName: disp.name, date: bh, type: 'rdw', value: '08:00-16:00', note: '' };
        assert.equal(entitlementFor(disp, '2026', [...recs, rdw]), allowance, 'the RDW earns nothing the app counts');
        const p = planAlWeekSave({ member: disp, memberName: disp.name, toSave: [rdw], toDelete: [], overrides: recs,
            ovByDate: new Map(recs.map(o => [o.date, o])) });
        assert.equal(p.overage, null);
    });
});

describe('planAlDelete — a delete from Saved Changes asks as the week grid does (review, Nov 2026)', () => {
    // INVENTED members on a real line due at work on Boxing Day 2026, found from the patterns. Working it
    // earns a day in lieu in 2027's allowance, so 33 days of 2027 leave sit exactly at the limit — until
    // the worked day is deleted from the list, which takes the day in lieu back with it.
    const week = Array.from({ length: CONFIG.MAIN_ROSTER_WEEKS }, (_, i) => i + 1)
        .find(w => isChristmasLeaveDay({ rosterType: 'main', currentWeek: w }, new Date(2026, 11, 26)));
    const Q = { name: 'Q. Example', role: 'CEA', rosterType: 'main', currentWeek: week };
    const P = { name: 'P. Example', role: 'CEA', rosterType: 'main', currentWeek: week };
    /** @type {any[]} */ const leave2027 = [];
    for (let d = new Date(2027, 2, 1); leave2027.length < 33; d.setDate(d.getDate() + 1)) {
        const shift = getBaseShift(Q, d);
        if (d.getDay() !== 0 && isWorkedShift(shift) && shift !== 'SPARE') {
            leave2027.push({ id: 'q' + leave2027.length, memberName: Q.name, type: 'annual_leave', date: formatISO(d), value: 'AL' });
        }
    }
    const worked = { id: 'bx', memberName: Q.name, type: 'rdw', date: '2026-12-26', value: '06:00-14:00', source: 'manual' };
    const overrides = [...leave2027, worked];
    const ask = (/** @type {any[]} */ rows, /** @type {(n: string) => boolean} */ isRead = () => true) =>
        planAlDelete({ rows, members: [P, Q], overrides, isRead });

    test('premise: the line is due at work on Boxing Day, and 33 days of 2027 leave are exactly the allowance', () => {
        assert.ok(week, 'no main line is due at work on Boxing Day 2026');
        assert.equal(entitlementFor(Q, 2027, overrides), 33);
        assert.equal(entitlementFor(Q, 2027, leave2027), 32, 'without the worked day, the day in lieu goes');
    });

    test('deleting the worked Boxing Day at the limit asks, in the week grid\'s words', () => {
        const overage = ask([worked]);
        assert.ok(overage);
        assert.equal(overage.headline, 'Q. Example will be 1 day over their 2027 annual leave allowance');
        assert.equal(overage.detail, '33 days used of 32 allowed in 2027');
        assert.deepEqual(overage, planAlWeekSave({ member: Q, memberName: Q.name, toSave: [], toDelete: ['bx'], overrides }).overage,
            'the planner\'s own answer, not a second copy of it');
    });

    test('a row of another member beside it, or an id the page holds no record for, changes nothing', () => {
        assert.deepEqual(ask(['ghost-id', { id: 'p1', memberName: P.name, type: 'shift', date: '2027-03-02', value: '09:00-17:00' }, worked]),
            ask([worked]));
    });

    test('nothing is asked of records not yet read, of a name not on the roster, or of a delete that lowers nothing', () => {
        assert.equal(ask([worked], () => false), null);
        assert.equal(planAlDelete({ rows: [worked], members: [P], overrides, isRead: () => true }), null);
        assert.equal(ask([leave2027[0]]), null, 'deleting a day of leave only gives one back');
    });

    // The clerks' figures unread: a delete that takes back a day in lieu, with room to spare on the app's own
    // figure, warns that the sheet could not be checked — as the week grid's save and the range cards do.
    test('THE CLERKS\' FIGURES UNCHECKED: taking back a day in lieu with room to spare still asks, naming whose figure', () => {
        const roomy = [...leave2027.slice(0, 30), worked];
        const askRoomy = (/** @type {any} */ figures) => planAlDelete({ rows: [worked], members: [Q], overrides: roomy, isRead: () => true, ...figures });
        assert.equal(askRoomy({}), null, 'premise: on known figures, three days spare, nothing is asked');
        const unread = askRoomy({ figuresUnchecked: true });
        assert.equal(unread?.headline, 'Q. Example’s 2027 allowance couldn’t be checked against the clerks’ leave sheet');
        assert.match(String(unread?.detail), /^By the app’s own figure: 30 days used of 32 allowed in 2027/);
        assert.match(String(askRoomy({ figuresUnchecked: true, figuresLastChecked: true })?.detail), /^By the allowance when last checked/);
        assert.equal(planAlDelete({ rows: [leave2027[0]], members: [Q], overrides: roomy, isRead: () => true, figuresUnchecked: true }), null,
            'a delete that lowers nothing still asks nothing');
        // The year in question comes from the record the delete REMOVES: here nothing else is on record to lead to it.
        const alone = (/** @type {any[]} */ ovs) => planAlDelete({ rows: [worked], members: [Q], overrides: ovs, isRead: () => true, figuresUnchecked: true })?.detail;
        assert.equal(alone([worked]), 'By the app’s own figure: 0 days used of 32 allowed in 2027. The sheet’s figure may be different.');
        assert.match(String(alone([leave2027[0], worked])), /: 1 day used of 32 allowed/, 'and one day is "1 day"');
    });
});
