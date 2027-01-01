// @ts-check
// @lane hygiene
/**
 * Tests for al-entitlement.js — which AL days consume entitlement, and where a member stands.
 *
 * ORGANISED BY WHAT A WRONG FIGURE COSTS, not by function, and the two directions are not symmetric:
 *
 *   · **counting too MANY** is the shipped defect. The banner told a manager a member had fewer days
 *     left than the save path believed, and the week-grid save could refuse a booking comfortably
 *     inside the entitlement. Nothing errors; the number is simply wrong, and it is the number
 *     somebody plans leave against.
 *   · **counting too FEW** is what a careless fix produces — exclude a shade too much and the app
 *     lets a member book past their entitlement with no confirm bar at all.
 *
 * The third block pins the two answers AGREEING, because the divergence, not either rule, is the
 * thing that was actually wrong.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { allowanceSource, countedAlDates, alPosition, consumesEntitlement, dispatcherBreakdown, winningEntriesOfType, leaveYearChoices, entitlementFor, entitlementNote, isWorkingDate, balanceFace, lowersAllowance, spareUnderneath } from '../al-entitlement.js';
import { teamMembers, getBaseShift, CONFIG } from '../roster-data.js';
import { getBankHolidays } from '../special-days.js';
import { parseISODate, formatISO, isSunday } from '../date-format.js';
import { inventedRow } from '../test-fixtures/invented-members.mjs';
import { getALEntitlement, dispatcherBaseAL, dispatcherLieuDays, allowanceRole, gradeAllowance } from '../al-contract.js';
import { allowanceForBoxingDay, boxingDayLieuDays, isChristmasLeaveDay } from '../christmas-leave.js';
import { setAllowanceFigures } from '../al-allowance-figures.js';
import { isRestShift, nextReplacedType, nextLeaveYear, buildOverrideCacheRecord } from '../override-utils.js';
import { rangeWriteDates, swapDecisionDates } from '../al-swapped-days.js';

// Tests live in test/ but address files from the repository root.
const REPO_ROOT_URL = new URL('../', import.meta.url);

/** A CEA on the main rotation — a real member, so the base roster under each date is real too. */
const MEMBER = teamMembers.find(m => m.role === 'CEA' && !m.hidden && !m.startDate);
assert.ok(MEMBER, 'fixture needs a plain CEA with no start-date suppression');

const al = (date) => ({ memberName: MEMBER.name, type: 'annual_leave', date });

/**
 * Walk forward from `from` collecting dates whose BASE shift is (or is not) a rest day.
 * Uses the app's own `formatISO`/`isSunday` rather than UTC methods, so the fixture does not depend
 * on the machine's timezone — `parseISODate` returns LOCAL noon, and a UTC read of it drifts a day
 * either side of the meridian.
 */
function datesWhere(from, wantRest, n) {
    const out = [];
    const d = parseISODate(from);
    while (out.length < n) {
        const iso = formatISO(d);
        const base = getBaseShift(MEMBER, parseISODate(iso));
        // A Spare day is left out of "working" here: since 21 Nov 2026 a Spare week costs at most four
        // days, so a run through one would test that cap rather than what each test here is about.
        // The cap has its own describe block below.
        if (!isSunday(iso) && isRestShift(base) === wantRest && base !== 'SPARE') out.push(iso);
        d.setDate(d.getDate() + 1);
    }
    return out;
}

const WORKED = datesWhere('2026-03-02', false, 6);
const RESTED = datesWhere('2026-03-02', true, 3);

describe('counting too many — the shipped defect', () => {
    test('a Sunday AL document does not consume a day', () => {
        // 2026-03-01 is a Sunday. Sundays are uncontracted, so a legacy document saying otherwise
        // must not spend entitlement — the write paths refuse one, this stops an old one counting.
        assert.equal(isSunday('2026-03-01'), true, 'fixture date must be a Sunday');
        const got = countedAlDates({
            overrides: [al('2026-03-01'), al(WORKED[0])], member: MEMBER, year: 2026,
        });
        assert.deepEqual([...got], [WORKED[0]]);
    });

    test('AL sitting on a base REST day does not consume a day', () => {
        // The rule admin-al.js had and the other two call sites did not. New dates are filtered
        // through isWorkingDate, which drops rest days — so keeping them here compares unlike with
        // unlike and inflates the projected total into a spurious "over entitlement" confirm.
        const got = countedAlDates({
            overrides: [al(RESTED[0]), al(RESTED[1]), al(WORKED[0])], member: MEMBER, year: 2026,
        });
        assert.deepEqual([...got], [WORKED[0]]);
    });

    test('another member\'s leave, another year, and a non-AL override are all ignored', () => {
        const other = teamMembers.find(m => m.name !== MEMBER.name && m.role === 'CEA');
        const got = countedAlDates({
            overrides: [
                al(WORKED[0]),
                { memberName: other.name, type: 'annual_leave', date: WORKED[1] },
                { memberName: MEMBER.name, type: 'annual_leave', date: '2025-03-03' },
                { memberName: MEMBER.name, type: 'sick', date: WORKED[2] },
            ],
            member: MEMBER, year: 2026,
        });
        assert.deepEqual([...got], [WORKED[0]]);
    });

    test('the same date twice counts once — the return is a SET', () => {
        // Two documents on one date is not two days of leave. A duplicate is possible in the cache
        // mid-save, and counting it would refuse a legitimate booking.
        const got = countedAlDates({ overrides: [al(WORKED[0]), al(WORKED[0])], member: MEMBER, year: 2026 });
        assert.equal(got.size, 1);
    });
});

describe('counting too few — what a careless fix produces', () => {
    test('a year given as a number matches the same dates as the string form', () => {
        // Call sites pass `yearStr` from an input value; the banner used parseInt. A silent mismatch
        // here would report zero days used.
        const asNum = countedAlDates({ overrides: [al(WORKED[0])], member: MEMBER, year: 2026 });
        const asStr = countedAlDates({ overrides: [al(WORKED[0])], member: MEMBER, year: '2026' });
        assert.deepEqual([...asNum], [...asStr]);
        assert.equal(asNum.size, 1);
    });

    test('no member and no overrides give an empty set rather than throwing', () => {
        assert.equal(countedAlDates({ overrides: [], member: MEMBER, year: 2026 }).size, 0);
        assert.equal(countedAlDates({ overrides: [al(WORKED[0])], member: null, year: 2026 }).size, 0);
        assert.equal(countedAlDates({ overrides: null, member: MEMBER, year: 2026 }).size, 0);
    });
});

describe('the position a manager reads', () => {
    test('taken is on or before today, booked is after — and TODAY counts as taken', () => {
        // The boundary is the whole reason the date is a parameter. Reading a clock instead would
        // make this case untestable, which is how a boundary goes wrong unnoticed.
        const [d1, d2, d3] = WORKED;
        const p = alPosition({ overrides: [al(d1), al(d2), al(d3)], member: MEMBER, year: 2026, todayStr: d2 });
        assert.equal(p.taken, 2, 'd1 and d2 — today is taken, not booked');
        assert.equal(p.booked, 1);
    });

    test('remaining subtracts BOTH, and goes negative rather than clamping', () => {
        // An over-booked member is a real state the banner renders as "N over allowance". Clamping at
        // zero would hide it behind a calm "Allowance used up".
        const p = alPosition({ overrides: WORKED.map(al), member: MEMBER, year: 2026, todayStr: WORKED[0] });
        assert.equal(p.remaining, p.entitlement - p.taken - p.booked);

        const many = datesWhere('2026-01-05', false, p.entitlement + 2).map(al);
        const p2 = alPosition({ overrides: many, member: MEMBER, year: 2026, todayStr: '2026-01-01' });
        assert.equal(p2.remaining, -2, 'two days over must report as -2, not 0');
    });

    test('BOTH halves of the projection ask the same question', () => {
        // `projectAnnualLeaveOverage` adds new days to existing ones. Filtering only the existing
        // set — which is what fixing one call site alone produces — makes a rest day already on
        // record free while the identical day being booked now is not, and the member meets a
        // confirm bar for leave they are not spending.
        const existing = countedAlDates({ overrides: [al(RESTED[0])], member: MEMBER, year: 2026 });
        assert.equal(existing.size, 0, 'existing rest-day AL is free');
        assert.equal(consumesEntitlement(MEMBER, RESTED[0]), false, 'and so is the same day being booked');
        assert.equal(consumesEntitlement(MEMBER, WORKED[0]), true);
        assert.equal(consumesEntitlement(MEMBER, '2026-03-01'), false, 'a Sunday, on both sides');
        assert.equal(consumesEntitlement(null, WORKED[0]), false);
        assert.equal(consumesEntitlement(MEMBER, ''), false);
    });

    test('leave dated before the member joined never counts — a swapped working day included (review, 15 Nov 2026)', () => {
        // For a bare record the base roster answers it: `getBaseShift` returns 'RD' before a member's
        // startDate. But a record carrying its own evidence — leave over a swapped working day, with
        // `replacedType` — was answered from that evidence first, and charged; the Calendar and the
        // leave sheet's card both said it cost nothing. So the start-date test is asked first.
        const joiner = teamMembers.find(m => m.startDate && !m.hidden);
        assert.ok(joiner, 'fixture needs a member with a startDate');
        let t = joiner.startDate.getTime() - 14 * 86_400_000;
        while (isSunday(formatISO(new Date(t)))) t -= 86_400_000;   // a Sunday would be free for its own reason
        const before = formatISO(new Date(t));

        assert.equal(getBaseShift(joiner, parseISODate(before)), 'RD',
            'the mechanism for a bare record: pre-start days are suppressed to RD');
        assert.equal(consumesEntitlement(joiner, before), false);
        const swapped = { memberName: joiner.name, type: 'annual_leave', value: 'AL', date: before, replacedType: 'shift' };
        assert.equal(consumesEntitlement(joiner, before, new Map([[before, swapped]])), false,
            'a record marked as a swapped working day does not cost a day before the start date either');
        for (const overrides of [[{ memberName: joiner.name, type: 'annual_leave', date: before }], [swapped]]) {
            const got = countedAlDates({ overrides, member: joiner, year: before.slice(0, 4) });
            assert.equal(got.size, 0, 'and the set builder agrees, because it asks the same predicate');
        }
        // The same record ON the start date is the member's to spend: the guard is the start date, not "a joiner".
        // (The first day that is not a Sunday, so the check is always made: it was skipped whole for a Sunday starter.)
        let f = joiner.startDate.getTime();
        while (isSunday(formatISO(new Date(f)))) f += 86_400_000;
        const from = formatISO(new Date(f));
        assert.equal(consumesEntitlement(joiner, from, new Map([[from, { ...swapped, date: from }]])), true,
            'from the start date a swapped working day costs a day as usual');
    });

    test('the banner and the cap check now count the SAME days', () => {
        // The divergence itself, pinned. Before this module the banner had neither the rest-day test
        // nor a shared implementation, so these two totals could differ with nothing to notice.
        const overrides = [...RESTED.map(al), ...WORKED.map(al), al('2026-03-01')];
        const capChecksAgainst = countedAlDates({ overrides, member: MEMBER, year: 2026 });
        const banner = alPosition({ overrides, member: MEMBER, year: 2026, todayStr: '2026-06-01' });
        assert.equal(banner.taken + banner.booked, capChecksAgainst.size);
        assert.equal(capChecksAgainst.size, WORKED.length, 'and both drop the rest days and the Sunday');
    });
});

/**
 * ── THE SWAPPED DAY (v21.55) ────────────────────────────────────────────────────────────────────
 *
 * A swap moves a member's CONTRACTED day onto a date the rotating roster calls a rest day. The two
 * halves of the app answered that differently — `isWorkingDate` (what gets WRITTEN) reads the
 * override, `consumesEntitlement` (what it COSTS) read only the base roster — so booking leave on a
 * swapped-in day wrote the AL and charged nothing. Free leave, silently, with the banner and the
 * save path agreeing on the wrong figure.
 *
 * Two of these cases pull in OPPOSITE directions and that is the whole design: `shift` and `rdw`
 * are indistinguishable to "is somebody at work?" and are opposites to "did this cost a day?".
 * A fix that reused `WORKED_OVERRIDE_TYPES` would pass every test above and charge a member a day
 * of annual leave for declining overtime.
 *
 * CONFIRMED BY THE OWNER, 26 Aug 2026 (VAL-AL-001). The operational answer is NARROWER than the
 * rule these tests pin: leave reaches a rest day only where a member SWAPPED working days and then
 * books the swapped-in day off. The `rdw` case below therefore guards a path the roster office does
 * not use — and is kept anyway, because without it the day falls through to the base roster, which
 * calls it rest and would charge for declining overtime.
 */
describe('the swapped day — a day the base roster gets wrong', () => {
    // Deliberately NO replacedValue field: no write path has ever produced one and the rules
    // would refuse it — a fixture carrying it certifies behaviour production data can never have.
    const withUnder = (date, replacedType) => new Map([[date, {
        memberName: MEMBER.name, type: 'annual_leave', value: 'AL', date, replacedType,
    }]]);

    test('what the AL replaced decides the cost, whatever the base roster says', () => {
        for (const [date, replacedType, want, why] of /** @type {[string, string, boolean, string][]} */ ([
            // The shipped bug: AL written, nothing charged.
            [RESTED[0], 'shift', true, 'a swapped-IN day costs a day, though the base roster calls it rest'],
            // The opposite direction, and the reason `rdw` is not in CONTRACTED_WORK_TYPES: declining
            // overtime you volunteered for is not taking leave. Owner-confirmed as a path that does not
            // arise in practice — which makes this a guard, not a workflow.
            [RESTED[0], 'rdw', false, 'but OVERTIME on the same rest day still costs nothing'],
            // From the TYPE alone — a correction's value is pinned to 'RD' by the rules, and no write
            // path preserves the replaced VALUE, so the type must be enough or this rule is dead code.
            [WORKED[0], 'correction', false, 'a swapped-OUT day costs nothing, though the base roster calls it worked'],
            // `sick` says nothing about the contract, so it must answer "unknown" and let the base
            // roster decide. Returning false for it would be this same bug in a new place.
            [WORKED[0], 'sick', true, 'leave recorded over an ABSENCE still costs a day on a working date'],
            // A re-save: nextReplacedType inherits when the type is unchanged ('shift', above), so a day
            // cannot stop costing on the second Save. An AL that lost its context falls back to the
            // base roster, not to true.
            [RESTED[0], 'annual_leave', false, 'an AL that lost its context falls back to the base roster'],
        ])) assert.equal(consumesEntitlement(MEMBER, date, withUnder(date, replacedType)), want, why);
    });

    test('EVERY AL written with no replacedType counts by the base roster, as it always did', () => {
        // The fallback is what makes this shippable without a migration: no replacedType anywhere
        // ⇒ the base roster decides ⇒ every existing balance is unchanged on the day it deploys.
        const noInfo = (d) => new Map([[d, { memberName: MEMBER.name, type: 'annual_leave', value: 'AL', date: d }]]);
        for (const d of WORKED) assert.equal(consumesEntitlement(MEMBER, d, noInfo(d)), true, d);
        for (const d of RESTED) assert.equal(consumesEntitlement(MEMBER, d, noInfo(d)), false, d);
        // …and with no map at all, which is how three of the four call sites used to ask.
        assert.equal(consumesEntitlement(MEMBER, WORKED[0]), true);
        assert.equal(consumesEntitlement(MEMBER, RESTED[0]), false);
    });

    test('countedAlDates reads replacedType off the AL documents themselves', () => {
        const got = countedAlDates({
            overrides: [
                { ...al(RESTED[0]), replacedType: 'shift' },   // swapped in  → counts
                { ...al(RESTED[1]), replacedType: 'rdw' },     // overtime    → does not
                al(RESTED[2]),                                  // no context  → base says rest
                al(WORKED[0]),                                  // plain working day
            ],
            member: MEMBER, year: 2026,
        });
        assert.deepEqual([...got].sort(), [RESTED[0], WORKED[0]].sort());
    });
});

describe('the chain survives passing through an absence', () => {
    test('swap → sick → AL still costs a day', () => {
        // Two routine operations: the member swapped in, went off sick, and the day was later
        // reclassified as leave. Recording `sick` as what the AL replaced would discard the
        // `shift` underneath it — and `sick` carries no contract information, so the day fell
        // back to the base roster and the leave went free.
        // The CHAIN, run: the AL's `replacedType` is what the writer carries over the absence (`nextReplacedType`).
        const absence = { memberName: MEMBER.name, type: 'sick', value: 'SICK', date: RESTED[0], replacedType: 'shift' };
        const m = new Map([[RESTED[0], {
            memberName: MEMBER.name, type: 'annual_leave', value: 'AL',
            date: RESTED[0], replacedType: nextReplacedType(absence, 'annual_leave'),
        }]]);
        assert.equal(consumesEntitlement(MEMBER, RESTED[0], m), true);
    });
});

describe('leave about to replace an ABSENCE reads through it', () => {
    // The booking is being PROJECTED, so the day still holds the absence, not the AL. An absence that
    // itself replaced something carries that fact in `replacedType`, and the AL written over it will
    // inherit it (nextReplacedType chains through an absence) — so the projection must read it too,
    // or the preview and the write disagree about whether the day costs anything.
    const sickOver = (date, replacedType) => new Map([[date, {
        memberName: MEMBER.name, type: 'sick', value: 'SICK', date, ...(replacedType ? { replacedType } : {}),
    }]]);

    test('swapped in, swapped out, or no chain at all', () => {
        for (const [date, replacedType, want, why] of /** @type {[string, string | undefined, boolean, string][]} */ ([
            [RESTED[0], 'shift', true, 'an absence on a SWAPPED-IN rest day: leave over it costs a day'],
            [WORKED[0], 'correction', false, 'an absence on a SWAPPED-OUT working day: leave over it costs nothing'],
            [WORKED[0], undefined, true, 'an absence with no chain still lets the base roster decide (worked)'],
            [RESTED[0], undefined, false, 'an absence with no chain still lets the base roster decide (rest)'],
        ])) assert.equal(consumesEntitlement(MEMBER, date, sickOver(date, replacedType)), want, why);
    });
});

describe('one winner per date', () => {
    test('an orphan AL beside a NEWER non-AL winner does not count', () => {
        // Two-device / offline-retry duplicates are a real population (the v16.23 lightbox fix names
        // them). The date's WINNER is the correction, so the day is not leave at all — counting the orphan
        // made the banner disagree with the calendar lightbox, which resolves winners first.
        const got = countedAlDates({
            overrides: [
                { memberName: MEMBER.name, type: 'annual_leave', value: 'AL', date: WORKED[0],
                  source: 'manual', createdAt: new Date(2026, 0, 1) },
                { memberName: MEMBER.name, type: 'correction', value: 'RD', date: WORKED[0],
                  source: 'manual', createdAt: new Date(2026, 5, 1) },
            ],
            member: MEMBER, year: 2026,
        });
        assert.equal(got.size, 0);
    });

    test('of two duplicate AL docs, the NEWER answers — not fetch order', () => {
        const older = { memberName: MEMBER.name, type: 'annual_leave', value: 'AL', date: RESTED[0],
            source: 'manual', createdAt: new Date(2026, 0, 1) };                       // no context
        const newer = { memberName: MEMBER.name, type: 'annual_leave', value: 'AL', date: RESTED[0],
            source: 'manual', createdAt: new Date(2026, 5, 1), replacedType: 'shift' }; // swapped in
        const a = countedAlDates({ overrides: [older, newer], member: MEMBER, year: 2026 });
        const b = countedAlDates({ overrides: [newer, older], member: MEMBER, year: 2026 });
        assert.equal(a.size, 1, 'the newer doc carries the swap, so the day costs');
        assert.equal(b.size, 1, 'and the answer must not depend on iteration order');
    });
});

// ── THE CALL SITES (v21.83) ─────────────────────────────────────────────────────────────────────
// Everything above tests the RULE. The wiring audit of 26 Aug 2026 found the rule can be perfect
// and the answer still wrong: changing `admin-al.js` to hand `countedAlDates` an EMPTY override map
// left 57 unit tests and 8 admin e2es green, and silently restores the v21.55 defect — a member who
// swapped in a working day and then books it off gets the leave free, because with no overrides in
// hand the day reads as a rest day.
// THE OVERRIDES IN HAND, ASKED OF THE REAL CODE (test audit, 24 Nov 2026). Each reader is held by a
// test that runs the code and reads what a member sees, mutation-checked (the argument emptied, the
// bound moved) through `scripts/mutate.mjs`:
//   - admin-al.js `bookingOverage` — admin-range-booking.test.mjs → "a booking inside one year never raises the bar
//     about another year that is already over";
//   - admin-al-banner.js `alPosition` (the banner) and `entitlementNote` (its breakdown), and admin-week-save-flow.js
//     `planAlWeekSave` (the week grid's bar) — e2e/admin-leave-booking.spec.js → "the AL banner counts leave that is already on record", "leave over a worked Boxing
//     Day names the day in lieu it takes back, and the bar counts it" and the over-allowance tests beside them;
//   - calendar-al-lightbox.js's read, from last Boxing Day to the end of next January, and its carried-out count —
//     calendar-al-lightbox.test.mjs → "the panel reads every day this year's allowance holds", whose Firestore
//     stand-in now honours a query's range.
// A NEW reader of the entitlement on a coordinator gets a test of that kind with it, not a line here.


// ── A ROLE WITH NO ENTITLEMENT ON RECORD (v22.45) ───────────────────────────────────────────────
// This is a guard, not a fix: `getALEntitlement` used to fall through to `return 32` for any role
// that was not Dispatcher or CES, but **no surface could reach that branch** — all seven Management
// rows carry `hidden: true`, so they appear in neither the admin picker nor the calendar's. The
// reason to close it anyway is the SHAPE: a fall-through default hands out a complete, plausible
// figure belonging to somebody else, which is the paycalc defect that was live until v21.78, and
// here it is one un-set flag away.
// What each wrong answer would cost, and they are not symmetrical:
//   INVENTING A FIGURE is silent — a manager reads "32 remaining" and books against it.
//   REFUSING TOO WIDELY would take the entitlement away from real staff, which is loud and would be
//   noticed in a day — but it is worth pinning, because the tempting fix (an allowlist) is one typo
//   away from doing it.
describe('a role with no entitlement on record', () => {
    const mk = (role, extra = {}) => ({ name: 'X. Person', role, rosterType: 'main', currentWeek: 1, ...extra });

    test('returns null rather than a CEA\u2019s 32', () => {
        assert.equal(getALEntitlement(mk('Management'), 2026, []), null);
    });

    test('an unknown or missing role is refused too, not defaulted', () => {
        // The old code answered 32 for every one of these.
        for (const role of ['Supervisor', 'Contractor', '', undefined, null]) {
            assert.equal(getALEntitlement(mk(/** @type {any} */ (role)), 2026, []), null,
                `role ${JSON.stringify(role)} must not be given somebody else's entitlement`);
        }
    });

    test('an unresolved member is refused, not given a CEA\u2019s 32', () => {
        // The likeliest live route into this branch: a stale saved name pointing at somebody who
        // has left. `!member` used to answer 32 — a caller that failed to find a person was handed
        // a number as though it had. Same convention, same reason.
        assert.equal(getALEntitlement(null, 2026, []), null);
        assert.equal(getALEntitlement(undefined, 2026, []), null);
    });

    // The allowance caption and the leave sheet's comparison read the grade's figure DIRECTLY (al-entitlement.js,
    // al-leave-compare.js), past getALEntitlement's refusal, so it has to refuse for itself (break-it report, 25 Dec 2026).
    test('the grade\u2019s own figure refuses the same way, read on its own', () => {
        for (const role of ['Management', 'Other', '', undefined]) {
            assert.equal(gradeAllowance(mk(/** @type {any} */ (role)), 2026), null, `role ${JSON.stringify(role)} has no figure of its own`);
        }
        assert.equal(gradeAllowance(null, 2026), null);
        assert.equal(allowanceRole(null, 2026), undefined, 'nobody holds no grade');
        assert.equal(gradeAllowance(mk('CEA'), 2026), 32, 'CONTROL: a real grade');
    });

    // The three real grades' own figures (32, 34, 22) are pinned in roster-data.test.mjs; the controls here are the
    // CONTROL lines beside each refusal.
    test('proRatedAL still wins for a real grade, and does NOT rescue an unknown one', () => {
        assert.equal(getALEntitlement(mk('CEA', { proRatedAL: { 2026: 19 } }), 2026, []), 19);
        // A pro-rated figure is an override of a known entitlement, not a substitute for having one
        // (admin audit, 16 Dec 2026, owner's call O1 as recommended: the role is asked FIRST).
        assert.equal(getALEntitlement(mk('Management', { proRatedAL: { 2026: 19 } }), 2026, []), null);
        assert.equal(getALEntitlement(mk('Other', { proRatedAL: { 2026: 19 } }), 2026, []), null);
        assert.equal(getALEntitlement(mk('CES', { proRatedAL: { 2026: 20 } }), 2026, []), 20, 'CONTROL: a real grade');
        // A pro-rated 0 is a figure, and `0 || 32` is 32 (break-it report, 25 Dec 2026).
        assert.equal(getALEntitlement(mk('CEA', { proRatedAL: { 2026: 0 } }), 2026, []), 0, 'a joiner pro-rated to nothing is not handed the full year');
        assert.equal(getALEntitlement(mk('Dispatcher', { proRatedAL: { 2026: 0 }, lieuDays: { 2026: 1 } }), 2026, []), 1,
            'and a Dispatcher\u2019s day in lieu sits on that 0, not on 22');
    });

    describe('alPosition propagates the refusal instead of doing arithmetic on it', () => {
        // @guards entitlement-null-stays-null, al-position-null-balance
        test('entitlement and remaining are both null', () => {
            const p = alPosition({ overrides: [], member: mk('Management'), year: 2026, todayStr: '2026-09-02' });
            assert.equal(p.entitlement, null);
            assert.equal(p.remaining, null,
                'null - taken - booked is a NUMBER (null coerces to 0), so this is the trap');
        });

        test('taken and booked are still counted — they are facts either way', () => {
            const member = mk('Management');
            // Both dates are real WORKING days for this pattern, checked against `getBaseShift`
            // rather than assumed — a base rest day does not consume entitlement (the rule tested
            // higher up), so a careless fixture would count one and read as a propagation bug.
            const overrides = [
                { memberName: 'X. Person', type: 'annual_leave', date: '2026-03-03' },
                { memberName: 'X. Person', type: 'annual_leave', date: '2026-12-01' },
            ];
            const p = alPosition({ overrides, member, year: 2026, todayStr: '2026-09-02' });
            assert.equal(p.entitlement, null);
            assert.equal(p.taken + p.booked, 2, 'days actually recorded are true whatever the entitlement');
        });

        test('a real grade is completely unaffected', () => {
            const p = alPosition({ overrides: [], member: mk('CEA'), year: 2026, todayStr: '2026-09-02' });
            assert.equal(p.entitlement, 32);
            assert.equal(p.remaining, 32);
        });
    });
});

// ── THE DISPATCHER CAPTION IS A CALCULATION, AND NOTHING WAS CHECKING IT ────────────────────────
// The Admin AL banner recovered the lieu count as `entitlement - 22`, which is right only while the
// base IS 22. For a mid-year joiner the base is their pro-rated figure, so the subtraction went
// negative: `22 base + -8 BH lieu`, on the card a manager reads to decide whether somebody can take
// a day off. Wrong for a Dispatcher who joined in June, and nothing failed — a caption is not a calculation
// and no test looked at it.
describe('a Dispatcher entitlement splits into the two things it is made of', () => {
    const disp = (extra = {}) => ({ name: 'D', role: 'Dispatcher', rosterType: 'dispatcher', currentWeek: 1, ...extra });

    test('a pro-rated year reports the pro-rated BASE, never 22', () => {
        const m = disp({ startDate: new Date(2026, 5, 29), proRatedAL: { 2026: 12 } });
        const split = dispatcherBreakdown({ member: m, year: 2026, overrides: [] });
        assert.equal(split.base, 12, 'the base is what the pro-rata replaced it with');
        assert.equal(split.proRated, true, 'the caption has to be able to SAY it is pro-rated');
        assert.equal(split.lieu, 0, `no days in lieu were credited, so the caption shows none — got ${split.lieu} (negative was the v22.51 defect)`);
    });

    test('base + lieu + Boxing Day is ALWAYS the entitlement — the parts cannot drift', () => {
        // This is the contract that keeps one formula. The split derives the base and infers the lieu; if
        // the allowance ever changes how its parts combine, this fails rather than the caption quietly
        // disagreeing with the number printed beside it. Asked with and without a worked Boxing Day
        // (v25.37), whose day in lieu is a third part and never "BH lieu". Both Boxing Days a year can see
        // are worked: the one before it, whose day is in this year's allowance (15 Nov 2026), and its own.
        // Week 2 of the Dispatcher link is due at work on Boxing Day 2026; week 1 is not, and a test that
        // asks only week 1 never sees the third part as anything but 0.
        let sawBoxingDay = 0;
        for (const m of [
            disp(),
            disp({ currentWeek: 2 }),
            disp({ startDate: new Date(2026, 5, 29), proRatedAL: { 2026: 12 } }),
            disp({ startDate: new Date(2026, 0, 2), proRatedAL: { 2026: 21 } }),
            disp({ currentWeek: 2, lieuDays: { 2026: 2, 2027: 1 } }),
            disp({ startDate: new Date(2026, 5, 29), proRatedAL: { 2026: 12 }, lieuDays: { 2026: 1 } }),
        ]) {
            for (const year of [2026, 2027, 2028]) {
                const workedBoth = [`${year - 1}-12-26`, `${year}-12-26`]
                    .map(date => ({ memberName: m.name, date, type: 'rdw', value: '06:00-14:00' }));
                for (const overrides of [[], workedBoth]) {
                    const split = dispatcherBreakdown({ member: m, year, overrides });
                    assert.equal(split.base + split.lieu + split.boxingDay, entitlementFor(m, year, overrides),
                        `${m.name} ${year}: the caption must add up to the figure beside it`);
                    assert.ok(split.lieu >= 0 && split.boxingDay >= 0);
                    sawBoxingDay += split.boxingDay;
                }
            }
        }
        assert.ok(sawBoxingDay > 0, 'premise: at least one case has a Boxing Day in lieu, or the third part is untested');
    });

    test('a year with no pro-rata is the plain 22 base', () => {
        const split = dispatcherBreakdown({ member: disp(), year: 2026, overrides: [] });
        assert.equal(split.base, 22);
        assert.equal(split.proRated, false);
    });

    // @guards dispatcher-lieu-days-added
    test('the lieu part is the clerks’ `lieuDays`, never a count — the allowance and the split start from ONE base', () => {
        // Both read `dispatcherBaseAL` (al-contract.js). Each held its own literal 22 until 10 Nov 2026,
        // and the identity above could not see them drift: the lieu part is derived by subtraction, so
        // a different base on one side would have moved into "BH lieu" and still added up. Since 29 Nov
        // 2026 the lieu part is the row's `lieuDays` (owner): bank holidays WORKED add nothing.
        for (const extra of [{}, { startDate: new Date(2026, 5, 29), proRatedAL: { 2026: 12 } }]) {
            for (const lieuDays of [undefined, { 2026: 2 }]) {
                const m = disp({ ...extra, ...(lieuDays ? { lieuDays } : {}) });
                const worked = getBankHolidays(2026).filter(day => !m.startDate || day >= m.startDate).map(day =>
                    ({ memberName: m.name, date: formatISO(day), type: 'rdw', value: '06:00-14:00', source: 'manual' }));
                const split = dispatcherBreakdown({ member: m, year: 2026, overrides: worked });
                assert.equal(split.lieu, lieuDays ? 2 : 0, 'every bank holiday worked, and only the clerks’ days count');
                assert.equal(split.lieu, dispatcherLieuDays(m, 2026));
                assert.equal(split.base, dispatcherBaseAL(m, 2026));
            }
        }
    });

    test('and it answers null for anybody it has nothing to say about', () => {
        assert.equal(dispatcherBreakdown({ member: { name: 'C', role: 'CEA' }, year: 2026, overrides: [] }), null);
        assert.equal(dispatcherBreakdown({ member: null, year: 2026, overrides: [] }), null);
        // Management exits at the ROLE check, not the entitlement one — said plainly because the
        // line below looks like it covers both and does not. The `entitlement === null` guard inside
        // `dispatcherBreakdown` is reached by a Dispatcher in a year before they joined, and is
        // tested in 'a year before the member joined has no allowance on record' below.
        assert.equal(dispatcherBreakdown({ member: { name: 'M', role: 'Management' }, year: 2026, overrides: [] }), null);
    });
});

// isWorkingDate's override map was documented as required while two callers treat it as optional
// (projectAlBooking defaults it to null), and without one it threw on any ordinary day (whole-app
// review, 10 Nov 2026). An absent map now means "no override", as it does for consumesEntitlement.
describe('isWorkingDate without an override map', () => {
    test('the base roster decides, rather than a crash', () => {
        for (const map of [null, undefined]) {
            assert.equal(isWorkingDate(MEMBER, WORKED[0], map), true);
            assert.equal(isWorkingDate(MEMBER, RESTED[0], map), false);
        }
        assert.equal(isWorkingDate(MEMBER, WORKED[0], new Map([[WORKED[0], { value: 'RD' }]])), false,
            'a map that is given is still read');
    });

    test('an old Spare turn or Other day saved on 25 or 26 December is not a working day, so no range is written over it', () => {
        const days = /** @type {[string, boolean][]} */ ([['2025-12-25', false], ['2026-12-26', false], ['2026-12-24', true]]);
        for (const value of ['SPARE', 'TRG', 'MEET RDW 10:00-14:00']) for (const [d, works] of days)
            assert.equal(isWorkingDate(MEMBER, d, new Map([[d, { date: d, value }]])), works, `${value} ${d}`);
    });
});

// ── NO ALLOWANCE FOR A YEAR BEFORE THE MEMBER JOINED (whole-app review, 10 Nov 2026) ────────────
// Every year before the joining year read the full contract figure with all of it remaining — on the
// Calendar's leave panel, whose year arrows reach back to MIN_YEAR, and in the January carry-back,
// which offered a January starter the year before they arrived as somewhere to take leave from. A
// year before somebody joined is no entitlement on record, and every surface already has a state
// for that. Asked through the doors the surfaces read, not only `getALEntitlement`.
describe('a year before the member joined has no allowance on record', () => {
    // Invented: a CEA who joined during 2026, with a pro-rated first year.
    const joiner = inventedRow({ startDate: new Date(2026, 8, 21), proRatedAL: { 2026: 9 } });
    const TODAY = '2026-11-10';

    test('the leave panel and the banner have no figures for the years before', () => {
        for (const year of [2024, 2025]) {
            const pos = alPosition({ overrides: [], member: joiner, year, todayStr: TODAY });
            assert.equal(pos.entitlement, null, `${year} must not read a full year's allowance`);
            assert.equal(pos.remaining, null, `${year} must not read all of it remaining`);
            assert.equal(entitlementNote({ member: joiner, year, overrides: [] }), null);
        }
    });

    test('the joining year and the years after are unchanged', () => {
        assert.equal(entitlementFor(joiner, 2026, []), 9);
        assert.equal(entitlementFor(joiner, 2027, []), 32);
    });

    test('a CEA or CES joining year says why its figure is lower, as a Dispatcher’s "(pro-rated)" does', () => {
        // Invented members. A "9" beside a colleague's 32 or 34 read like a mistake on the Admin banner and
        // the Calendar's leave panel, which both print this line, while a Dispatcher's said "(pro-rated)".
        for (const [role, rosterType] of [['CEA', 'main'], ['CES', 'ces']]) {
            const m = { name: 'Q. Example', role, rosterType, currentWeek: 1, startDate: new Date(2026, 8, 20), proRatedAL: { 2026: 9 } };
            assert.equal(entitlementFor(m, 2026, []), 9, `${role}: premise — the joining year is the transcribed figure`);
            assert.equal(entitlementNote({ member: m, year: 2026, overrides: [] }), 'Pro-rated for starting part way through 2026', role);
            assert.equal(entitlementNote({ member: m, year: 2027, overrides: [] }), null, `${role}: the year after is the contract figure`);
        }
    });

    test('a Dispatcher too — the base and the earned days both start with them', () => {
        const disp = { name: 'D', role: 'Dispatcher', rosterType: 'dispatcher', currentWeek: 1,
                       startDate: new Date(2026, 5, 29), proRatedAL: { 2026: 12 } };
        assert.equal(entitlementFor(disp, 2025, []), null);
        assert.equal(dispatcherBreakdown({ member: disp, year: 2025, overrides: [] }), null,
            'nothing to split — not a "22 base" caption for a year they were not here');
        assert.equal(entitlementNote({ member: disp, year: 2025, overrides: [] }), null);
        assert.equal(dispatcherBreakdown({ member: disp, year: 2026, overrides: [] })?.base, 12);
    });

    // @guards leave-year-choices-null
    test('the January carry-back offers a January starter nothing from the year before they joined', () => {
        const jan = { name: 'X. Test', currentWeek: 3, rosterType: 'main', role: 'CEA',
                      startDate: new Date(2027, 0, 4), proRatedAL: { 2027: 31 } };
        // Three January days the starter WORKS by the base roster, so each one costs a day.
        const days = [];
        for (let d = new Date(2027, 0, 4, 12); days.length < 3; d.setDate(d.getDate() + 1)) {
            if (d.getDay() !== 0 && !isRestShift(getBaseShift(jan, d))) days.push(formatISO(d));
        }
        const overrides = days.map(date => ({ memberName: jan.name, date, type: 'annual_leave', value: 'AL' }));
        const byDate = new Map(overrides.map(o => [o.date, o]));
        assert.ok(days.every(date => consumesEntitlement(jan, date, byDate)), 'premise: the days cost a day');
        assert.deepEqual(leaveYearChoices({ overrides, member: jan, todayStr: '2027-01-10' }), [],
            '2026 is not a year they had leave in, so it is no place to take January\'s leave from');
        // The same days for somebody who was here the year before ARE offered — the joining year is why.
        const earlier = { ...jan, startDate: new Date(2026, 0, 5), proRatedAL: { 2026: 31 } };
        assert.equal(leaveYearChoices({ overrides, member: earlier, todayStr: '2027-01-10' }).length, 1);
    });
});

// ── winningEntriesOfType — the list must agree with the balance ──────────────────────────────────
// The Recorded-dates list used to filter the raw override collection for `type === 'annual_leave'`,
// which finds documents that are no longer the day's override at all. Duplicate/orphan docs are a
// real population here, so this is not hypothetical. (External review of v23.78.)
describe('winningEntriesOfType', () => {
    // MEMBER, not a member looked up by name: a lookup that found nobody made the balance check below vacuous
    // (`countedAlDates` with no member counts nothing, so `has(...) === false` held whatever the rule did).
    const ME = MEMBER.name;
    const OTHER = teamMembers.find(m => m.name !== ME)?.name;
    const WORKED_JUNE = datesWhere('2026-06-15', false, 1)[0];

    test('THE REGRESSION: an old AL doc under a NEWER non-AL winner is not listed', () => {
        const D = WORKED_JUNE;
        const overrides = [
            { id: 'old', memberName: ME, type: 'annual_leave', date: D,
              value: 'AL', updatedAt: { seconds: 100 } },
            { id: 'new', memberName: ME, type: 'shift', date: D,
              value: '06:00-14:00', updatedAt: { seconds: 200 } },
        ];
        const al = winningEntriesOfType(overrides, ME, 'annual_leave');
        assert.deepEqual(al.map(o => o.id), [],
            'the winning override is a shift, so the date is not recorded annual leave');
        // And the entitlement calculation has always agreed — which is the disagreement this closes. The day is one
        // the leave alone WOULD cost, so it is the winner that keeps it out, not the pattern.
        assert.equal(countedAlDates({ overrides: [overrides[0]], member: MEMBER, year: '2026' }).has(D), true,
            'premise: on its own the leave costs a day');
        assert.equal(countedAlDates({ overrides, member: MEMBER, year: '2026' }).has(D), false);
    });

    test('the NEWER of two AL docs is the one listed, exactly once', () => {
        const overrides = [
            { id: 'a', memberName: ME, type: 'annual_leave', date: '2026-06-15',
              value: 'AL', updatedAt: { seconds: 100 } },
            { id: 'b', memberName: ME, type: 'annual_leave', date: '2026-06-15',
              value: 'AL', updatedAt: { seconds: 200 } },
        ];
        assert.deepEqual(winningEntriesOfType(overrides, ME, 'annual_leave').map(o => o.id), ['b']);
    });

    test('another member\'s overrides are never returned', () => {
        const overrides = [
            { id: 'x', memberName: OTHER, type: 'annual_leave', date: '2026-06-15', value: 'AL' },
        ];
        assert.deepEqual(winningEntriesOfType(overrides, ME, 'annual_leave'), []);
    });

    test('results are ascending by date, and a junk collection returns nothing', () => {
        const overrides = [
            { id: '2', memberName: ME, type: 'annual_leave', date: '2026-06-17', value: 'AL' },
            { id: '1', memberName: ME, type: 'annual_leave', date: '2026-06-15', value: 'AL' },
        ];
        assert.deepEqual(winningEntriesOfType(overrides, ME, 'annual_leave').map(o => o.date),
            ['2026-06-15', '2026-06-17']);
        assert.deepEqual(winningEntriesOfType(/** @type {any} */ (null), ME, 'annual_leave'), []);
    });
});


// ── WHICH YEAR'S ALLOWANCE (v25.18) ─────────────────────────────────────────────────────────────
// A January leave day may come out of the PREVIOUS year's allowance (owner, 3 Nov 2026 — leave-year.js
// has the decisions). Two costs again, and again not symmetric: a moved day counted in BOTH years
// tells the member they have a day fewer than they do, and a moved day counted in NEITHER lets them
// spend it twice. Moving a day must shift it between the years and never create or destroy one.
describe('a January day moved back to last year\'s allowance', () => {
    const JAN = datesWhere('2027-01-01', false, 4);
    const JAN_REST = datesWhere('2027-01-01', true, 1)[0];
    const moved = (/** @type {string} */ date) => ({ ...al(date), value: 'AL', leaveYear: 2026 });

    test('the premise: the fixture days are January 2027, worked, and one rest day', () => {
        assert.ok(JAN.every(d => d.startsWith('2027-01-')));
        assert.ok(JAN_REST.startsWith('2027-01-'));
    });

    test('it counts towards the year before — and NOT towards its own', () => {
        const overrides = [moved(JAN[0])];
        assert.deepEqual([...countedAlDates({ overrides, member: MEMBER, year: 2026 })], [JAN[0]]);
        assert.equal(countedAlDates({ overrides, member: MEMBER, year: 2027 }).size, 0);
    });

    test('an unmoved January day counts towards its own year only — the default needs no record', () => {
        const overrides = [al(JAN[1])];
        assert.equal(countedAlDates({ overrides, member: MEMBER, year: 2026 }).size, 0);
        assert.deepEqual([...countedAlDates({ overrides, member: MEMBER, year: 2027 })], [JAN[1]]);
    });

    test('moving shifts a day between the years, and never creates or destroys one', () => {
        const before = [al(JAN[0]), al(JAN[1]), al(JAN[2])];
        const after  = [moved(JAN[0]), al(JAN[1]), moved(JAN[2])];
        const total = (/** @type {any[]} */ ov) =>
            countedAlDates({ overrides: ov, member: MEMBER, year: 2026 }).size
            + countedAlDates({ overrides: ov, member: MEMBER, year: 2027 }).size;
        assert.equal(total(before), 3);
        assert.equal(total(after), 3);
        assert.equal(countedAlDates({ overrides: after, member: MEMBER, year: 2026 }).size, 2);
    });

    test('in the earlier year\'s position it is BOOKED until the day passes, then TAKEN', () => {
        const overrides = [moved(JAN[0])];
        const nov = alPosition({ overrides, member: MEMBER, year: 2026, todayStr: '2026-11-03' });
        assert.equal(nov.booked, 1);
        assert.equal(nov.remaining, /** @type {number} */ (nov.entitlement) - 1);
        const feb = alPosition({ overrides, member: MEMBER, year: 2026, todayStr: '2027-02-01' });
        assert.equal(feb.taken, 1);
        assert.equal(feb.booked, 0);
    });

    test('the WINNER decides — an orphaned copy carrying a year cannot move the day', () => {
        const orphan = { ...moved(JAN[0]), source: 'manual', createdAt: new Date(2026, 10, 1) };
        const winner = { ...al(JAN[0]), value: 'AL', source: 'manual', createdAt: new Date(2026, 10, 2) };
        assert.equal(countedAlDates({ overrides: [orphan, winner], member: MEMBER, year: 2026 }).size, 0);
        assert.equal(countedAlDates({ overrides: [orphan, winner], member: MEMBER, year: 2027 }).size, 1);
    });

    test('it reads next JANUARY only — later next-year leave never counts towards this year', () => {
        const later = datesWhere('2027-03-01', false, 1)[0];
        assert.equal(countedAlDates({ overrides: [{ ...al(later), leaveYear: 2026 }], member: MEMBER, year: 2026 }).size, 0);
    });

    test('a moved day on a base REST day still costs nothing, in either year', () => {
        const overrides = [moved(JAN_REST)];
        assert.equal(countedAlDates({ overrides, member: MEMBER, year: 2026 }).size, 0);
        assert.equal(countedAlDates({ overrides, member: MEMBER, year: 2027 }).size, 0);
    });
});

describe('the January days the Admin card offers to move', () => {
    const JAN = datesWhere('2027-01-01', false, 3);
    const JAN_REST = datesWhere('2027-01-01', true, 1)[0];
    const NOV = '2026-11-03';

    test('a January leave day that costs a day is listed, on its own year by default', () => {
        const got = leaveYearChoices({ overrides: [al(JAN[0])], member: MEMBER, todayStr: NOV });
        assert.equal(got.length, 1);
        assert.equal(got[0].january, 2027);
        assert.equal(got[0].prev, 2026);
        assert.deepEqual(got[0].days, [{ date: JAN[0], from: 2027 }]);
        assert.equal(got[0].prevOpen, true, 'nothing of 2026 is used, so it has room');
    });

    test('a moved day is listed on the earlier year, and both years\' positions say so', () => {
        const got = leaveYearChoices({ overrides: [{ ...al(JAN[0]), leaveYear: 2026 }], member: MEMBER, todayStr: NOV });
        assert.deepEqual(got[0].days, [{ date: JAN[0], from: 2026 }]);
        assert.equal(got[0].positions[2026].booked, 1);
        assert.equal(got[0].positions[2027].booked, 0);
    });

    test('a day that costs nothing — a rest day — is not listed: there is no choice to make', () => {
        assert.deepEqual(leaveYearChoices({ overrides: [al(JAN_REST)], member: MEMBER, todayStr: NOV }), []);
    });

    test('THE CAP: with the earlier year used up, a day cannot move back', () => {
        const ent = /** @type {number} */ (getALEntitlement(MEMBER, 2026, []));
        const spent = datesWhere('2026-03-02', false, ent).map(al);
        const got = leaveYearChoices({ overrides: [...spent, al(JAN[0])], member: MEMBER, todayStr: NOV });
        assert.equal(got[0].positions[2026].remaining, 0);
        assert.equal(got[0].prevOpen, false);
        // one day short of used up: room for exactly one
        const one = leaveYearChoices({ overrides: [...spent.slice(1), al(JAN[0])], member: MEMBER, todayStr: NOV });
        assert.equal(one[0].prevOpen, true);
        // With every listed day moved already there is none left to try, so the panel's sentence rests on the count alone:
        // "2026 has no days left" only at 0, never beside the one day still there.
        const back = { ...al(JAN[0]), leaveYear: 2026 };
        for (const [used, left, open] of /** @type {[number, number, boolean][]} */ ([[2, 1, true], [1, 0, false]])) {
            const [g] = leaveYearChoices({ overrides: [...spent.slice(used), back], member: MEMBER, todayStr: NOV });
            assert.deepEqual([g.positions[2026].remaining, g.prevOpen], [left, open]);
        }
    });

    // B2 (admin audit, 16 Dec 2026): the earlier year at exactly 0, with its Boxing Day worked. A January day
    // charged back is leave after 27 December in that year's allowance, so it spends the day in lieu there
    // (owner, 25 Nov 2026: "a January day charged back included"): after the move 2026 is 33 of 33 and 2027
    // keeps its figure. `remaining >= 1` alone refused it, saying "2026 has no days left".
    test('THE CAP COUNTS THE DAY IN LIEU: at 0 with Boxing Day worked, a day may still move back', () => {
        const due = teamMembers.find(m => ['CEA', 'CES'].includes(m.role) && !m.hidden && !m.startDate
            && !m.roleHistory && isChristmasLeaveDay(m, new Date(2026, 11, 26)));
        assert.ok(due, 'premise: a member due at work on Boxing Day 2026');
        const P = { ...due, name: 'L. Lieu' };
        let seq = 0;
        const rec = (/** @type {string} */ date, /** @type {string} */ type, /** @type {string} */ value) =>
            ({ id: `ly-${++seq}`, memberName: P.name, date, type, value, createdAt: { seconds: 1800000000 + seq } });
        const costing = (/** @type {string} */ from, /** @type {number} */ n) => {
            const out = [];
            for (const d = parseISODate(from); out.length < n; d.setDate(d.getDate() + 1)) {
                if (consumesEntitlement(P, formatISO(d), new Map()) && getBaseShift(P, d) !== 'SPARE') out.push(formatISO(d));
            }
            return out;
        };
        const ent = /** @type {number} */ (getALEntitlement(P, 2026));
        const worked = rec('2026-12-26', 'shift', '06:00-14:00');
        const spent = costing('2026-02-02', ent).map(d => rec(d, 'annual_leave', 'AL'));   // none in January 2026, so one group
        assert.ok(spent.every(o => o.date < '2026-12-20'), 'premise: the year is spent before Christmas');
        const jan = rec(costing('2027-01-04', 1)[0], 'annual_leave', 'AL');
        const ovs = [worked, ...spent, jan];
        const [g] = leaveYearChoices({ overrides: ovs, member: P, todayStr: NOV });
        assert.equal(g.positions[2026].remaining, 0, 'premise: 2026 is exactly full');
        assert.equal(g.prevOpen, true, 'the move spends Boxing Day 2026’s day in lieu, so 2026 stays at 0');
        // ONE day is tried, however many the January holds (break-it report, 25 Dec 2026): tried together, two would
        // take 2026 under and close a move that is open.
        const alsoBooked = rec(costing('2027-01-04', 2)[1], 'annual_leave', 'AL');
        assert.equal(leaveYearChoices({ overrides: [...ovs, alsoBooked], member: P, todayStr: NOV })[0].prevOpen, true);
        // …which is what the move gives, read as every surface reads it.
        const moved = ovs.map(o => (o === jan ? { ...o, leaveYear: 2026 } : o));
        assert.deepEqual(alPosition({ overrides: moved, member: P, year: 2026, todayStr: NOV }).remaining, 0);
        assert.equal(alPosition({ overrides: moved, member: P, year: 2027, todayStr: NOV }).remaining, g.positions[2027].remaining,
            'the later year loses the carried day and the day’s cost together');
        // NOT where the move would take the year under: no Boxing Day worked, the cap is as it was.
        const [plain] = leaveYearChoices({ overrides: [...spent, jan], member: P, todayStr: NOV });
        assert.equal(plain.prevOpen, false);
        // …nor once the day in lieu is spent: one moved already, a second cannot follow.
        const second = rec(costing('2027-01-04', 2)[1], 'annual_leave', 'AL');
        const [full] = leaveYearChoices({ overrides: [...moved, second], member: P, todayStr: NOV });
        assert.equal(full.positions[2026].remaining, 0);
        assert.equal(full.prevOpen, false, 'a second day would take 2026 to 34 of 33');
    });

    test('no January leave, or no member, gives nothing to offer', () => {
        assert.deepEqual(leaveYearChoices({ overrides: [al('2026-07-14')], member: MEMBER, todayStr: NOV }), []);
        assert.deepEqual(leaveYearChoices({ overrides: [al(JAN[0])], member: null, todayStr: NOV }), []);
    });

    test('a January before the choice begins is never offered', () => {
        const jan25 = datesWhere('2025-01-06', false, 1)[0];
        assert.deepEqual(leaveYearChoices({ overrides: [al(jan25)], member: MEMBER, todayStr: '2025-01-10' }), []);
    });

    // January 2026 joined at v26.18 (owner, 15 Nov 2026). Until then the choice began with January
    // 2027, so nobody could charge a January 2026 day to 2025.
    test('January 2026 is offered out of 2025\'s allowance, and the cap reads 2025', () => {
        const jan26 = datesWhere('2026-01-05', false, 1)[0];
        const got = leaveYearChoices({ overrides: [al(jan26)], member: MEMBER, todayStr: NOV });
        assert.equal(got.length, 1);
        assert.equal(got[0].january, 2026);
        assert.equal(got[0].prev, 2025);
        assert.deepEqual(got[0].days, [{ date: jan26, from: 2026 }]);
        assert.equal(got[0].prevOpen, true);
        // Moved, it spends a day of 2025's and gives the day back to 2026.
        const moved = leaveYearChoices({ overrides: [{ ...al(jan26), leaveYear: 2025 }], member: MEMBER, todayStr: NOV });
        assert.deepEqual(moved[0].days, [{ date: jan26, from: 2025 }]);
        assert.equal(moved[0].positions[2025].remaining, /** @type {number} */ (got[0].positions[2025].remaining) - 1);
        assert.equal(moved[0].positions[2026].remaining, /** @type {number} */ (got[0].positions[2026].remaining) + 1);
        // THE CAP, on 2025: with 2025's allowance used up, the day cannot move back.
        const ent25 = /** @type {number} */ (getALEntitlement(MEMBER, 2025, []));
        const spent25 = datesWhere('2025-03-03', false, ent25).map(al);
        const capped = leaveYearChoices({ overrides: [...spent25, al(jan26)], member: MEMBER, todayStr: NOV });
        assert.equal(capped[0].positions[2025].remaining, 0);
        assert.equal(capped[0].prevOpen, false);
    });

    test('a role with no entitlement on record is offered nothing — there is no figure to cap by', () => {
        const mgmt = { ...MEMBER, role: 'Management' };
        assert.deepEqual(leaveYearChoices({ overrides: [{ ...al(JAN[0]), memberName: mgmt.name }], member: mgmt, todayStr: NOV }), []);
    });

    test('nor when only the JANUARY\'s year has none: a CEA through 2026, Management from New Year\'s Day', () => {
        // The other half of the guard. 2026 has room and a figure; 2027 has none, so the panel would print the year the
        // day comes from as "null remaining".
        const promoted = { ...MEMBER, role: 'Management', roleHistory: [{ role: 'CEA', until: new Date(2026, 11, 31) }] };
        const ask = (/** @type {any} */ member) => leaveYearChoices({ overrides: [al(JAN[0])], member, todayStr: NOV });
        assert.equal(entitlementFor(promoted, 2026, []), entitlementFor(MEMBER, 2026, []), 'premise: 2026 is a CEA year');
        assert.equal(entitlementFor(promoted, 2027, []), null, 'premise: 2027 has no figure');
        assert.equal(ask(MEMBER).length, 1, 'CONTROL: the same day, still a CEA, is offered');
        assert.deepEqual(ask(promoted), []);
    });
});

// ── LEAVE OVER REST-DAY WORKING IS FREE, WHATEVER KIND (owner, 10 Nov 2026) ──────────────────────
// The whole-app review asked: leave booked across a base rest day holding an Other day ("TRG RDW") or
// a Spare turn was written and CHARGED, while the same booking across a plain RDW was free. The owner:
// "Free, like plain RDW." Driven through the helpers the range writer (recordRangeOverrides in
// admin-overrides.js) calls, in its order — rangeWriteDates, nextReplacedType, the cache record it
// keeps — and then counted by the allowance, so this is the booking path and not one predicate.
// VAL-AL-001 stands: a recorded swap (`shift`) on the rest day is the one thing that still costs.
describe('a Mon–Sat booking across a rest day that holds rest-day working', () => {
    /** MEMBER's first Mon–Sat week from Mon 1 Mar 2027 with exactly ONE base rest day. */
    const { week, rest } = (() => {
        for (let i = 0; i < 30; i++) {
            const days = [...Array(6)].map((_, k) => formatISO(new Date(2027, 2, 1 + 7 * i + k, 12)));
            const rests = days.filter(day => isRestShift(getBaseShift(MEMBER, parseISODate(day))));
            if (rests.length === 1) return { week: days, rest: rests[0] };
        }
        return { week: [], rest: '' };
    })();
    /** What the member's day holds before the booking. */
    const on = (/** @type {string} */ date, /** @type {string} */ type, /** @type {string} */ value) =>
        [{ memberName: MEMBER.name, date, type, value, source: 'manual', createdAt: new Date(2027, 0, 1) }];
    /** Book Mon–Sat over `held` as recordRangeOverrides does, then count 2027's allowance. */
    const book = (/** @type {any[]} */ held) => {
        const ovByDate = new Map(held.map(o => [o.date, o]));
        const written = rangeWriteDates({ type: 'annual_leave', dates: week, memberObj: MEMBER, ovByDate });
        const after = held.filter(o => !written.includes(o.date));
        for (const date of written) {
            const existing = ovByDate.get(date);
            after.push(buildOverrideCacheRecord(`m_${date}`, {
                memberName: MEMBER.name, date, type: 'annual_leave', value: 'AL', source: 'manual',
                replacedType: nextReplacedType(existing, 'annual_leave'), leaveYear: nextLeaveYear(existing, 'annual_leave', date),
            }, new Date(2027, 1, 1)));
        }
        return { written, asked: swapDecisionDates({ dates: week, memberObj: MEMBER, ovByDate }),
                 counted: countedAlDates({ overrides: after, member: MEMBER, year: 2027 }) };
    };

    test('the premise: a Monday-to-Saturday week with one base rest day and five rostered days', () => {
        assert.equal(week.length, 6, 'no such week found in thirty — the fixture search has stopped working');
        assert.equal(parseISODate(week[0]).getDay(), 1);
        assert.equal(week.filter(d => !isRestShift(getBaseShift(MEMBER, parseISODate(d)))).length, 5);
    });

    for (const [type, value] of [['rdw', '09:00-17:00'], ['other', 'TRG RDW'], ['other', 'MEET RDW 10:00-14:00'], ['spare_shift', 'SPARE']]) {
        test(`${value} on the rest day: never asked, written, and not charged — the five rostered days only`, () => {
            const { written, asked, counted } = book(on(rest, type, value));
            assert.deepEqual(asked, [], 'the record settles the day, as RDW does');
            assert.ok(written.includes(rest), 'the leave is written over it, as over RDW');
            assert.equal(counted.has(rest), false, `leave over ${value} on a rest day must not cost a day`);
            assert.equal(counted.size, 5);
        });
    }

    test('a recorded swap (`shift`) on the rest day still costs a day — VAL-AL-001 is unchanged', () => {
        const { counted } = book(on(rest, 'shift', '09:00-17:00'));
        assert.equal(counted.has(rest), true);
        assert.equal(counted.size, 6);
    });

    test('on a ROSTERED day an Other day or a Spare turn still costs a day', () => {
        const worked = /** @type {string} */ (week.find(d => d !== rest));
        for (const [type, value] of [['other', 'TRG'], ['spare_shift', 'SPARE']]) {
            assert.equal(book(on(worked, type, value)).counted.has(worked), true, `${type} on a rostered day`);
        }
    });
});

// ── THE GRADE AT THE TIME (owner, 16 Nov 2026) ──────────────────────────────────────────────────
// A year's allowance is judged by the grade on 31 December; where that grade has no leave figure, by
// the most recent grade held DURING the year that has one (al-contract.js → `allowanceRole`). Every
// person here is INVENTED. `fixedRoster[2]` works every weekday bank holiday, so a Dispatcher on it
// in 2026 works 1 Jan, 3 and 6 Apr, 4 and 25 May (before July) and 31 Aug and 28 Dec (after); 25 Dec
// is a rest day in every base roster.
describe('the grade at the time decides a year\'s allowance', () => {
    /** @param {string} role @param {Array<{role: string, until: Date}>|null} history @param {object} [extra] */
    const mk = (role, history, extra = {}) => ({ name: 'Q. Invented', role, rosterType: 'fixed', currentWeek: 2,
        ...(history ? { roleHistory: history } : {}), ...extra });
    const until = (/** @type {number} */ y, /** @type {number} */ m, /** @type {number} */ d) => new Date(y, m - 1, d);

    test('promoted from a graded post into Management late in a year: that year is the graded post\'s', () => {
        const m = mk('Management', [{ role: 'CES', until: until(2026, 11, 21) }]);
        assert.equal(allowanceRole(m, 2026), 'CES', 'Management on 31 Dec has no figure — the year falls back to CES');
        assert.equal(getALEntitlement(m, 2026, []), 34, 'eleven months a CES — not null');
        assert.equal(getALEntitlement(m, 2025, []), 34, 'a whole year as a CES');
        assert.equal(getALEntitlement(m, 2027, []), null, 'a whole year in Management is still no figure on record');
        assert.equal(entitlementFor(m, 2027, []), null);
        assert.equal(allowanceRole(m, 2027), 'Management', 'with no graded post in the year, the grade is the one on 31 December');
        // Two graded posts in the year before Management: the MOST RECENT one decides, not the first.
        const twice = mk('Management', [{ role: 'CEA', until: until(2026, 3, 31) }, { role: 'CES', until: until(2026, 9, 30) }]);
        assert.equal(allowanceRole(twice, 2026), 'CES');
        assert.equal(getALEntitlement(twice, 2026, []), 34, 'a CES last, so 34 — not the 32 of the CEA post before it');
        assert.equal(getALEntitlement(twice, 2025, []), 32, 'CONTROL: a CEA throughout the year before');
    });

    test('promoted between two graded posts: the grade on 31 December decides, both ways', () => {
        const up = mk('CES', [{ role: 'CEA', until: until(2026, 11, 21) }]);
        assert.equal(getALEntitlement(up, 2026, []), 34, 'a CES on 31 Dec 2026');
        assert.equal(getALEntitlement(up, 2025, []), 32, 'a CEA throughout 2025 — not the CES figure read back');
        const bilingual = mk('CES', [{ role: 'CEA', until: until(2026, 11, 21) }], { bilingualContract: true });
        assert.equal(getALEntitlement(bilingual, 2025, []), 34, 'a CEA year still reads the contract');
        const down = mk('CEA', [{ role: 'CES', until: until(2026, 2, 28) }]);
        assert.equal(getALEntitlement(down, 2026, []), 32);
        assert.equal(getALEntitlement(down, 2025, []), 34);
    });

    test('a grade that changes at the turn of the year: 31 December is the old grade\'s last day or the new one\'s first', () => {
        // The boundary itself (test audit, 22 Dec 2026): judging the year by 1 JANUARY NEXT instead left every test green,
        // and a promotion from New Year's Day would have re-read the whole year before it at the new grade's figure.
        const fromNewYear = mk('CES', [{ role: 'CEA', until: until(2026, 12, 31) }]);
        assert.equal(allowanceRole(fromNewYear, 2026), 'CEA', 'a CEA through 31 December 2026');
        assert.equal(getALEntitlement(fromNewYear, 2026, []), 32);
        assert.equal(getALEntitlement(fromNewYear, 2027, []), 34, 'a CES from 1 January 2027');
        const fromNewYearsEve = mk('CES', [{ role: 'CEA', until: until(2026, 12, 30) }]);
        assert.equal(getALEntitlement(fromNewYearsEve, 2026, []), 34, 'a CES on 31 December 2026 itself');
        const oneDay = mk('Management', [{ role: 'CES', until: until(2026, 1, 1) }]);
        assert.deepEqual([getALEntitlement(oneDay, 2026, []), getALEntitlement(oneDay, 2027, [])], [34, null], 'and a post held on 1 January alone was held in the year');
    });

    test('without a roleHistory the grade is `role`, for every year — nothing changes for anyone else', () => {
        for (const role of ['CEA', 'CES', 'Dispatcher', 'Management']) {
            for (const y of [2024, 2026, 2030]) assert.equal(allowanceRole(mk(role, null), y), role);
        }
    });

    test('a Dispatcher year is 22 plus the clerks’ `lieuDays`, whatever was worked, and only a Dispatcher year reads them', () => {
        // The line works every weekday bank holiday, so until 29 Nov 2026 these years read 24 and 27.
        const joined = mk('Dispatcher', [{ role: 'CEA', until: until(2026, 6, 30) }]);
        assert.equal(getALEntitlement(joined, 2026), 22);
        assert.equal(getALEntitlement(joined, 2025), 32, 'a CEA year');
        // Dispatcher until June, then Management: the year is the Dispatcher's.
        const left = mk('Management', [{ role: 'Dispatcher', until: until(2026, 6, 30) }], { lieuDays: { 2026: 3 } });
        assert.equal(getALEntitlement(left, 2026), 25);
        // Dispatcher until June, then a CEA: a CEA on 31 Dec, so 32 and no caption split — and a
        // `lieuDays` figure for that year is not added: it is a Dispatcher's figure.
        const moved = mk('CEA', [{ role: 'Dispatcher', until: until(2026, 6, 30) }], { lieuDays: { 2025: 1, 2026: 2 } });
        assert.equal(getALEntitlement(moved, 2026), 32);
        assert.equal(getALEntitlement(moved, 2025), 23, 'the Dispatcher year');
        assert.equal(dispatcherBreakdown({ member: moved, year: 2026, overrides: [] }), null);
        assert.ok(dispatcherBreakdown({ member: moved, year: 2025, overrides: [] }), 'a Dispatcher year splits');
        assert.deepEqual(dispatcherBreakdown({ member: joined, year: 2026, overrides: [] }),
            { base: 22, lieu: 0, boxingDay: 0, boxingDayYears: [], proRated: false, fromSheet: false });
    });

    test('a bank-holiday Boxing Day earns a Dispatcher its day in the next year, as anybody’s does (owner, 29 Nov 2026)', () => {
        // 26 Dec 2028 is a bank holiday, a Tuesday, a working day on this line. Until 29 Nov 2026 a
        // Dispatcher's day for it was the app's bank-holiday count's, in 2028; that count is gone, so the
        // Boxing Day rule gives it, in 2029, whatever the grade on the day.
        for (const m of [mk('Dispatcher', [{ role: 'CEA', until: until(2027, 12, 31) }]),
                         mk('Dispatcher', [{ role: 'CEA', until: until(2028, 12, 26) }]), mk('CEA', null)]) {
            assert.ok(isChristmasLeaveDay(m, new Date(2028, 11, 26)), 'premise: due at work on Boxing Day 2028');
            const onDuty = [{ memberName: m.name, date: '2028-12-26', type: 'rdw', value: '09:00-16:00', source: 'manual' }];
            assert.equal(boxingDayLieuDays(m, 2029, onDuty), 1, `${m.role}: the day is earned`);
            assert.equal(entitlementFor(m, 2029, onDuty), Number(getALEntitlement(m, 2029)) + 1);
            assert.equal(entitlementFor(m, 2028, onDuty), getALEntitlement(m, 2028), 'and never in 2028 as well');
        }
    });

    test('a Boxing Day worked in a year with NO allowance is still a day in the next year’s; one carried INTO such a year adds no line', () => {
        const worked = (/** @type {any} */ m) => [{ memberName: m.name, date: '2028-12-26', type: 'rdw', value: '09:00-16:00', source: 'manual' }];
        // Management through 2028, a CEA from New Year's Day 2029: 2028 has no figure to run past, so the day is 2029's.
        const joins = mk('CEA', [{ role: 'Management', until: until(2028, 12, 31) }]);
        assert.equal(boxingDayLieuDays(joins, 2029, worked(joins)), 1, 'premise: the day is earned');
        assert.equal(entitlementFor(joins, 2028, worked(joins)), null, 'premise: no allowance on record for 2028');
        assert.equal(entitlementFor(joins, 2029, worked(joins)), 33, '32 and the day in lieu');
        assert.equal(entitlementFor(joins, 2029, []), 32, 'CONTROL: not worked, the plain figure');
        // …and leave after it does not spend it in a year that has no figure to run past.
        const late = [...worked(joins), { memberName: joins.name, date: '2028-12-28', type: 'annual_leave', value: 'AL', source: 'manual' }];
        assert.equal(entitlementFor(joins, 2029, late), 33, 'the day in lieu was lost to a year with no allowance');
        // The other way round — a CEA through 2028, Management from 2029: the day is carried into a year with no
        // figure, and the line that explains a figure says nothing beside none.
        const leaves = mk('Management', [{ role: 'CEA', until: until(2028, 12, 31) }]);
        assert.equal(boxingDayLieuDays(leaves, 2029, worked(leaves)), 1, 'premise: the day is earned');
        assert.equal(entitlementFor(leaves, 2028, worked(leaves)), 32, 'premise: not spent in 2028, so it is carried');
        assert.equal(entitlementFor(leaves, 2029, worked(leaves)), null);
        assert.equal(entitlementNote({ member: leaves, year: 2029, overrides: worked(leaves) }), null);
    });
});

// ── A DAY BEFORE THE MEMBER STARTED EARNS NO DAY IN LIEU (review, 16 Nov 2026) ──────────────────
describe('a day before the start date earns no lieu day', () => {
    test('a Boxing Day before the start date earns nothing, worked or not', () => {
        // A main-link line due at work on Sat 26 Dec 2026, so the only thing that changes is the start.
        const line = Array.from({ length: 20 }, (_, i) => i + 1)
            .find(w => isChristmasLeaveDay({ name: 'S. Invented', role: 'CEA', rosterType: 'main', currentWeek: w }, new Date(2026, 11, 26)));
        assert.ok(line, 'precondition: some main line works Boxing Day 2026');
        const base = { name: 'S. Invented', role: 'CEA', rosterType: 'main', currentWeek: line };
        const worked = [{ memberName: base.name, date: '2026-12-26', type: 'rdw', value: '06:00-14:00', source: 'manual' }];
        assert.equal(boxingDayLieuDays(base, 2027, worked), 1, 'the control: due at work and worked');
        assert.equal(boxingDayLieuDays({ ...base, startDate: new Date(2026, 11, 28) }, 2027, worked), 0);
    });
});

// ── WHICH YEAR THE DAY IN LIEU IS SPENT IN: ONLY LEAVE FROM 27 DECEMBER BRINGS IT BACK (test audit, 22 Dec 2026) ──
// Over the allowance with leave in December BEFORE Boxing Day is over the allowance: the day in lieu is not valid
// until 27 December, so it stays in the next year's. Reading "after it" as "any December leave" left every suite
// green, and would have told a member one over in mid-December that they had a day they have not yet earned.
describe('a worked Boxing Day’s day in lieu is spent that December only by leave from 27 December on', () => {
    const line = Array.from({ length: CONFIG.MAIN_ROSTER_WEEKS }, (_, i) => i + 1)
        .find(w => isChristmasLeaveDay({ name: 'W. Invented', role: 'CEA', rosterType: 'main', currentWeek: w }, new Date(2026, 11, 26)));
    const P = { name: 'W. Invented', role: 'CEA', rosterType: 'main', currentWeek: /** @type {number} */ (line) };
    const leave = (/** @type {string} */ date) => ({ memberName: P.name, date, type: 'annual_leave', value: 'AL', source: 'manual' });
    /** `n` days from `from` on which leave costs a day, outside any Spare week (whose cap is its own block's). */
    const costing = (/** @type {string} */ from, /** @type {number} */ n) => {
        const out = [];
        for (const d = parseISODate(from); out.length < n; d.setDate(d.getDate() + 1)) {
            if (consumesEntitlement(P, formatISO(d), new Map()) && getBaseShift(P, d) !== 'SPARE') out.push(formatISO(d));
        }
        return out;
    };
    const worked = { memberName: P.name, date: '2026-12-26', type: 'rdw', value: '06:00-14:00', source: 'manual' };

    test('one over the allowance, all of it before Boxing Day: the day stays in next year’s; with a day after it, it is spent', () => {
        assert.ok(line, 'premise: some main line is due at work on Boxing Day 2026');
        const early = costing('2026-02-02', 31), december = costing('2026-12-01', 2), [after] = costing('2026-12-27', 1);
        assert.ok(early.every(d => d < '2026-12-01') && december.every(d => d >= '2026-12-01' && d < '2026-12-25'),
            'premise: thirty-one days before December and two in December before Christmas');
        assert.ok(after >= '2026-12-27' && after <= '2026-12-31', 'premise: a working day between Boxing Day and New Year');
        const before = [worked, ...[...early, ...december].map(leave)];
        assert.equal(boxingDayLieuDays(P, 2027, before), 1, 'premise: the day is earned');
        assert.equal(countedAlDates({ overrides: before, member: P, year: 2026 }).size, 33, 'premise: one over the 32');
        assert.deepEqual([entitlementFor(P, 2026, before), entitlementFor(P, 2027, before)], [32, 33]);
        assert.equal(alPosition({ overrides: before, member: P, year: 2026, todayStr: '2026-11-01' }).remaining, -1, 'one over, and shown as over');
        // The same count with its last day AFTER Boxing Day: the day in lieu is spent on it, in 2026.
        const withAfter = [worked, ...[...early, december[0], after].map(leave)];
        assert.equal(countedAlDates({ overrides: withAfter, member: P, year: 2026 }).size, 33, 'premise: still one over the 32');
        assert.deepEqual([entitlementFor(P, 2026, withAfter), entitlementFor(P, 2027, withAfter)], [33, 32]);
        assert.equal(alPosition({ overrides: withAfter, member: P, year: 2026, todayStr: '2026-11-01' }).remaining, 0);
    });
});

// ── A DISPATCHER'S DAYS IN LIEU ARE THE CLERKS' FIGURE, NOT A COUNT (owner, 29 Nov 2026) ─────────
// The owner chose the roster clerks' sheet: a Dispatcher's allowance is 22 (or the joining year's
// `proRatedAL`) plus the days in lieu the clerks credit, `lieuDays`. The app counted one for every bank
// holiday worked until then; every case below once read more than 22, and each now reads the figure on
// the row. Every person is INVENTED: `fixedRoster[2]` works every weekday bank holiday, `[3]` trains on
// them (a 'TRG' day is worked), and the Dispatcher link's week 1 is a pattern the old count read.
describe('a Dispatcher’s allowance does not count bank holidays worked', () => {
    const disp = (/** @type {object} */ extra = {}) => ({ name: 'P. Invented', role: 'Dispatcher', rosterType: 'fixed', currentWeek: 2, ...extra });
    const on = (/** @type {any} */ m, /** @type {Date} */ day, /** @type {string} */ type, /** @type {string} */ value) =>
        ({ memberName: m.name, date: formatISO(day), type, value, source: 'manual', createdAt: { seconds: 1 } });

    test('a Dispatcher who worked bank holidays gets exactly 22 — by the pattern, by a record, or in training', () => {
        const m = disp();
        const worked = getBankHolidays(2026).filter(bh => !isRestShift(getBaseShift(m, bh)));
        assert.ok(worked.length >= 5, 'premise: the line works the weekday bank holidays');
        assert.equal(entitlementFor(m, 2026, []), 22);
        // Rest Day Working recorded on every 2026 bank holiday, Christmas Day included.
        const rdw = getBankHolidays(2026).map(bh => on(m, bh, 'rdw', '06:00-14:00'));
        assert.equal(entitlementFor(m, 2026, rdw), 22);
        assert.equal(entitlementFor({ ...m, rosterType: 'dispatcher', currentWeek: 1 }, 2026, []), 22, 'the Dispatcher link');
        const trainee = disp({ currentWeek: 3 });
        assert.equal(getBaseShift(trainee, new Date(2026, 3, 6)), 'TRG', 'premise: Easter Monday 2026 is a training day');
        assert.equal(entitlementFor(trainee, 2026, []), 22);
    });

    test('and leave or an absence over a worked bank holiday takes nothing back', () => {
        const m = disp();
        const day = /** @type {Date} */ (getBankHolidays(2026).find(bh => !isRestShift(getBaseShift(m, bh))));
        const iso = formatISO(day);
        assert.equal(lowersAllowance(m, iso, new Map()), false, 'leave');
        assert.equal(lowersAllowance(m, iso, new Map(), { type: 'sick', value: 'SICK' }), false, 'an absence');
        const leave = [on(m, day, 'annual_leave', 'AL')];
        assert.equal(alPosition({ overrides: leave, member: m, year: 2026, todayStr: '2026-01-01' }).entitlement, 22);
    });

    test('a joining-year Dispatcher gets exactly the transcribed `proRatedAL`', () => {
        const m = disp({ startDate: new Date(2026, 5, 29), proRatedAL: { 2026: 12 } });
        const after = getBankHolidays(2026).filter(bh => bh >= m.startDate && !isRestShift(getBaseShift(m, bh)));
        assert.ok(after.length >= 2, 'premise: bank holidays worked after the start');
        assert.equal(entitlementFor(m, 2026, []), 12);
        assert.equal(entitlementFor(m, 2027, []), 22, 'the year after is the grade’s');
        assert.equal(entitlementNote({ member: m, year: 2026, overrides: [] }), 'Pro-rated for starting part way through 2026',
            'a Dispatcher with no days credited reads as anybody else does — never "+ 0 for bank holidays worked"');
        assert.equal(entitlementNote({ member: disp(), year: 2026, overrides: [] }), null, 'the plain 22 needs no line');
    });

    test('`lieuDays[year]` is added for that year only, on top of the 22 or the joining year’s figure', () => {
        const m = disp({ lieuDays: { 2026: 2 } });
        assert.equal(getALEntitlement(m, 2026), 24);
        assert.equal(entitlementFor(m, 2026, []), 24);
        assert.equal(entitlementFor(m, 2027, []), 22, 'another year is the grade’s');
        assert.equal(entitlementNote({ member: m, year: 2026, overrides: [] }), '22 + 2 days in lieu for bank holidays worked');
        assert.equal(entitlementNote({ member: disp({ lieuDays: { 2026: 1 } }), year: 2026, overrides: [] }), '22 + 1 day in lieu for bank holidays worked');
        const joiner = disp({ startDate: new Date(2026, 5, 29), proRatedAL: { 2026: 12 }, lieuDays: { 2026: 1 } });
        assert.equal(entitlementFor(joiner, 2026, []), 13);
        assert.equal(entitlementNote({ member: joiner, year: 2026, overrides: [] }), '12 (pro-rated) + 1 day in lieu for bank holidays worked');
        // Only a Dispatcher's allowance reads it (validateTeamMembers refuses it on anybody else).
        assert.equal(getALEntitlement({ name: 'C', role: 'CEA', rosterType: 'main', currentWeek: 1, lieuDays: { 2026: 2 } }, 2026), 32);
        assert.equal(getALEntitlement({ name: 'S', role: 'CES', rosterType: 'ces', currentWeek: 1, lieuDays: { 2026: 2 } }, 2026), 34);
    });

    test('each of the roster’s own `lieuDays` rows reads its base plus the clerks’ days', () => {
        // Picked by the field, never by name (payroll-anonymity.test.mjs).
        const credited = teamMembers.filter(m => /** @type {any} */ (m).lieuDays);
        for (const m of credited) {
            assert.equal(m.role, 'Dispatcher');
            for (const [y, n] of Object.entries(/** @type {any} */ (m).lieuDays)) {
                assert.equal(getALEntitlement(m, Number(y)), dispatcherBaseAL(m, Number(y)) + /** @type {number} */ (n));
            }
        }
    });
});

// ── THE LAST NAVIGABLE YEAR'S BOXING DAY (review, 16 Nov 2026) ──────────────────────────────────
// A Boxing Day worked in MAX_YEAR earns a day in MAX_YEAR + 1's allowance — a year no screen can open
// until MAX_YEAR is raised (special-days.js → MAX_YEAR says so). The wording that names the year
// stays true (it IS that year's allowance), and the figure is already right for the day the range
// grows. Pinned so raising MAX_YEAR needs nothing else here.
describe('a Boxing Day worked in the last navigable year', () => {
    test('goes into the year after MAX_YEAR, and that allowance counts it', () => {
        const last = CONFIG.MAX_YEAR;
        const line = Array.from({ length: 20 }, (_, i) => i + 1)
            .find(w => isChristmasLeaveDay({ name: 'U. Invented', role: 'CEA', rosterType: 'main', currentWeek: w }, new Date(last, 11, 26)));
        assert.ok(line, `precondition: some main line works Boxing Day ${last}`);
        const m = { name: 'U. Invented', role: 'CEA', rosterType: 'main', currentWeek: line };
        const worked = [{ memberName: m.name, date: `${last}-12-26`, type: 'rdw', value: '06:00-14:00', source: 'manual' }];
        assert.equal(allowanceForBoxingDay(last), last + 1);
        assert.equal(entitlementFor(m, last + 1, worked), 33);
        assert.equal(entitlementFor(m, last, worked), 32, 'never folded back into the last navigable year');
    });
});

// ── A SPARE WEEK COSTS AT MOST FOUR DAYS (owner, 21 Nov 2026) ─────────────────────────────────────
// A Spare week is four days' work, but the roster marks all of it Spare, so a whole week off was
// charged as six. "1 a day, at most 4": each Spare day costs a day until the week has cost four.
describe('a Spare week costs at most four days of leave', () => {
    // An invented member on the main roster, whose 8–13 Mar 2027 is a Spare week with no bank holiday.
    const M = { name: 'Spare Week Tester', rosterType: 'main', currentWeek: 1, role: 'CEA' };
    const WEEK = ['2027-03-08', '2027-03-09', '2027-03-10', '2027-03-11', '2027-03-12', '2027-03-13'];
    const al = (/** @type {string} */ date, extra = {}) => ({ memberName: M.name, date, type: 'annual_leave', value: 'AL', ...extra });
    const count = (/** @type {any[]} */ ovs) => countedAlDates({ overrides: ovs, member: M, year: 2027 }).size;

    test('premise: the week is Spare from Monday to Saturday', () => {
        for (const d of WEEK) assert.equal(getBaseShift(M, parseISODate(d)), 'SPARE', d);
    });

    test('a whole Spare week off costs four, not six', () => {
        assert.equal(count(WEEK.map(d => al(d))), 4);
    });

    test('a part week costs a day a day, up to four', () => {
        assert.equal(count(WEEK.slice(0, 2).map(d => al(d))), 2);
        assert.equal(count(WEEK.slice(0, 4).map(d => al(d))), 4);
        assert.equal(count(WEEK.slice(0, 5).map(d => al(d))), 4);
    });

    test('the first four in date order cost, and the rest are free', () => {
        const map = new Map(WEEK.map(d => [d, al(d)]));
        assert.deepEqual(WEEK.map(d => consumesEntitlement(M, d, map)), [true, true, true, true, false, false]);
    });

    // THE CAP FOLLOWS THE WEEK AS ROSTERED (owner, 22 Nov 2026). It used to count only the days still
    // Spare, so the same whole week off cost 4, then 5 with one day a roster upload had assigned, then 6.
    test('a Spare week costs four however many of its days a roster upload assigned (owner, 22 Nov 2026)', () => {
        // Leave over a named shift carries `replacedType: 'shift'`; the week is still a Spare week.
        for (let k = 0; k <= WEEK.length; k++) {
            const ovs = WEEK.map((d, i) => al(d, i < k ? { replacedType: 'shift' } : {}));
            assert.equal(count(ovs), 4, `${k} of the six assigned`);
        }
        // …and assigned or not, the first four in date order are the ones that cost.
        const mixed = new Map(WEEK.map((d, i) => [d, al(d, i % 2 ? { replacedType: 'shift' } : {})]));
        assert.deepEqual(WEEK.map(d => consumesEntitlement(M, d, mixed)), [true, true, true, true, false, false]);
    });

    test('an assigned day the roster upload made a REST day still costs nothing, and takes none of the four', () => {
        // Leave over a correction to a rest day costs nothing on its own, so it is not one of the four.
        const ovs = WEEK.map((d, i) => al(d, i === 0 ? { replacedType: 'correction' } : {}));
        assert.equal(count(ovs), 4);
        assert.deepEqual(WEEK.map(d => consumesEntitlement(M, d, new Map(ovs.map(o => [o.date, o])))),
            [false, true, true, true, true, false]);
    });

    test('a Spare turn saved over a day the base roster has at work is not a Spare week, so costs a day each', () => {
        // The base line decides the week (owner, 22 Nov 2026), not the record's type.
        const days = ['2027-03-23', '2027-03-24', '2027-03-25', '2027-03-26', '2027-03-27'];   // Tuesday to Saturday
        for (const d of days) assert.ok(!isRestShift(getBaseShift(M, parseISODate(d))) && getBaseShift(M, parseISODate(d)) !== 'SPARE',
            `premise: ${d} is a rostered shift`);
        assert.equal(count(days.map(d => al(d, { replacedType: 'spare_shift' }))), 5);
        assert.equal(count(days.map(d => al(d))), 5, 'the same days over their shifts cost one each');
    });

    test('a CES Spare week is capped the same way, assigned days included', () => {
        let ces = null;
        for (let w = 1; w <= 10 && !ces; w++) {
            const m = { name: 'Spare CES Tester', rosterType: 'ces', currentWeek: w, role: 'CES' };
            if (WEEK.every(d => getBaseShift(m, parseISODate(d)) === 'SPARE')) ces = m;
        }
        assert.ok(ces, 'premise: a CES week that is Spare Monday to Saturday');
        const ovs = WEEK.map((d, i) => ({ ...al(d, i < 2 ? { replacedType: 'shift' } : {}), memberName: ces.name }));
        assert.equal(countedAlDates({ overrides: ovs, member: ces, year: 2027 }).size, 4);
    });

    test('a Dispatcher is not capped, assigned or not (owner, 21 Nov 2026)', () => {
        let disp = null;
        for (let w = 1; w <= 10 && !disp; w++) {
            const m = { name: 'Dispatch Tester', rosterType: 'dispatcher', currentWeek: w, role: 'Dispatcher' };
            if (WEEK.filter(d => getBaseShift(m, parseISODate(d)) === 'SPARE').length > 4) disp = m;
        }
        assert.ok(disp, 'premise: a Dispatcher week with more than four Spare days');
        const spare = WEEK.filter(d => getBaseShift(disp, parseISODate(d)) === 'SPARE');
        for (const extra of [{}, { replacedType: 'shift' }]) {
            const ovs = spare.map(d => ({ ...al(d, extra), memberName: disp.name }));
            assert.equal(countedAlDates({ overrides: ovs, member: disp, year: 2027 }).size, spare.length, JSON.stringify(extra));
        }
        // …so the booking preview never calls a Dispatcher's Spare day part of a capped week (`spareUnderneath`).
        assert.equal(spareUnderneath(disp, spare[0], new Map()), false);
        assert.equal(spareUnderneath(M, WEEK[0], new Map()), true, 'CONTROL: a CEA’s Spare day is');
    });

    test('the grade held ON THE DAY decides the cap, not today’s grade (owner, 21 Nov 2026: ask before changing it)', () => {
        const cost = (/** @type {any} */ m) => countedAlDates({ overrides: WEEK.map(d => al(d)), member: m, year: 2027 }).size;
        const until = new Date(2027, 2, 31);   // both changed grade after the week
        assert.equal(cost({ ...M, role: 'Dispatcher', roleHistory: [{ role: 'CEA', until }] }), 4, 'a CEA that week, a Dispatcher since: capped');
        assert.equal(cost({ ...M, role: 'CEA', roleHistory: [{ role: 'Dispatcher', until }] }), 6, 'a Dispatcher that week, a CEA since: not capped');
    });

    test('only the days ROSTERED Spare take the four: worked days earlier in a week that turns Spare each cost a day', () => {
        // A member who moves onto the Spare line on the Friday (`rosterChanges`): Monday to Thursday are rostered
        // shifts, Friday and Saturday Spare. Four days of leave before the Friday are not four days of a Spare week.
        const [mon, tue, wed, thu, fri, sat] = WEEK;
        let mover = null;
        for (let w = 2; w <= CONFIG.MAIN_ROSTER_WEEKS && !mover; w++) {
            const m = { name: 'Mid Week Mover', rosterType: 'main', currentWeek: w, role: 'CEA',
                rosterChanges: [{ from: parseISODate(fri), rosterType: 'main', currentWeek: M.currentWeek }] };
            const shifts = WEEK.map(d => getBaseShift(m, parseISODate(d)));
            if (shifts.slice(0, 4).every(v => !isRestShift(v) && v !== 'SPARE') && shifts[4] === 'SPARE' && shifts[5] === 'SPARE') mover = m;
        }
        assert.ok(mover, 'premise: a line at work Monday to Thursday, moved onto the Spare week from the Friday');
        const ovs = WEEK.map(d => ({ ...al(d), memberName: mover.name }));
        const map = new Map(ovs.map(o => [o.date, o]));
        assert.deepEqual([mon, tue, wed, thu, fri, sat].map(d => consumesEntitlement(mover, d, map)), [true, true, true, true, true, true]);
        assert.equal(countedAlDates({ overrides: ovs, member: mover, year: 2027 }).size, 6);
    });

    // THE MIRROR CASE, which nothing held (break-it report, 25 Dec 2026): the cap asked of a day that is not Spare
    // itself counted the four Spare days before it, so the worked days after them came free.
    test('…and worked days LATER in a week that began Spare each cost a day too: the four are spent, the cap is not theirs', () => {
        const [mon, tue, wed, thu, fri, sat] = WEEK;
        let leaver = null;
        for (let w = 2; w <= CONFIG.MAIN_ROSTER_WEEKS && !leaver; w++) {
            const m = { ...M, name: 'Mid Week Leaver', rosterChanges: [{ from: parseISODate(fri), rosterType: 'main', currentWeek: w }] };
            const shifts = WEEK.map(d => getBaseShift(m, parseISODate(d)));
            if (shifts.slice(0, 4).every(v => v === 'SPARE') && shifts.slice(4).every(v => !isRestShift(v) && v !== 'SPARE')) leaver = m;
        }
        assert.ok(leaver, 'premise: a Spare week left on the Friday for a line at work that Friday and Saturday');
        const ovs = WEEK.map(d => ({ ...al(d), memberName: leaver.name }));
        const map = new Map(ovs.map(o => [o.date, o]));
        assert.deepEqual([mon, tue, wed, thu, fri, sat].map(d => consumesEntitlement(leaver, d, map)), [true, true, true, true, true, true]);
        assert.equal(countedAlDates({ overrides: ovs, member: leaver, year: 2027 }).size, 6);
    });

    test('with no records at all the base roster answers, never a throw: the map is optional', () => {
        assert.equal(consumesEntitlement(M, WEEK[2]), true, 'a Spare day midweek, asked with nothing recorded');
        assert.equal(spareUnderneath(M, WEEK[0], null), true);
        assert.equal(lowersAllowance(M, WEEK[0], null), false);
    });

    describe('a Spare week over New Year (review, 22 Nov 2026)', () => {
        const NY = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'];
        /** @type {any} */ let ny = null;
        for (let w = 1; w <= 20 && !ny; w++) {
            const m = { ...M, name: 'NY Tester', currentWeek: w };
            if (NY.every(d => getBaseShift(m, parseISODate(d)) === 'SPARE')) ny = m;
        }
        const leave = (/** @type {number} */ k = 0) => NY.map((d, i) => ({ ...al(d, i < k ? { replacedType: 'shift' } : {}), memberName: ny.name }));

        test('the December days take the four, assigned or not, and January holds none', () => {
            assert.ok(ny, 'premise: some week of the cycle is Spare over New Year 2026/27');
            for (const k of [0, 1, 3]) {
                assert.equal(countedAlDates({ overrides: leave(k), member: ny, year: 2026 }).size, 4, `${k} assigned`);
                assert.equal(countedAlDates({ overrides: leave(k), member: ny, year: 2027 }).size, 0, `${k} assigned`);
            }
        });

        test('so the leave-year panel offers no January day to move: they cost nothing in either year', () => {
            // `leaveYearChoices` read January's records alone, so the cap could not see the December half.
            assert.deepEqual(leaveYearChoices({ overrides: leave(), member: ny, todayStr: '2026-11-22' }), []);
            // CONTROL: with December not booked, 1 and 2 January cost and are offered.
            const january = leave().filter(o => o.date.startsWith('2027-'));
            const ch = leaveYearChoices({ overrides: january, member: ny, todayStr: '2026-11-22' });
            assert.deepEqual(ch.map(c => c.days.map(x => x.date)), [['2027-01-01', '2027-01-02']]);
        });
    });
});

// ── HOW A BALANCE IS SHOWN: OVER, NOT MINUS (owner, 25 Nov 2026) ─────────────────────────────────
// The Calendar's leave panel has said "Over 3" since v24.46; Admin's banner printed "-3" and its chip
// "2026: -3 left". One rule now, `balanceFace`, for both. Driven through the Admin surface in
// e2e/admin-leave-booking.spec.js ("the over-limit message is not clipped") and the Calendar's in
// calendar-al-lightbox.test.mjs.
describe('balanceFace — the figure, its words and its tone', () => {
    test('past the allowance: the figure has no minus, and the words say "over"', () => {
        assert.deepEqual(balanceFace(-3), { tone: 'none', over: true, figure: '3', label: 'Over', short: 'over' });
        assert.doesNotMatch(balanceFace(-16).figure, /-/);
    });

    test('exactly used up is "0 left" in the none tone — not over', () => {
        assert.deepEqual(balanceFace(0), { tone: 'none', over: false, figure: '0', label: 'Remaining', short: 'left' });
    });

    test('one to five days is low, six and up is ok', () => {
        for (const [days, tone] of /** @type {[number, string][]} */ ([[1, 'low'], [5, 'low'], [6, 'ok']])) assert.equal(balanceFace(days).tone, tone, String(days));
        assert.deepEqual(balanceFace(12), { tone: 'ok', over: false, figure: '12', label: 'Remaining', short: 'left' });
        // No allowance is no figure: never "0 left" or "NaN left" for a caller that forgot to test for null (24h audit).
        for (const none of [null, undefined, NaN]) assert.equal(balanceFace(/** @type {any} */ (none)).figure, '—', String(none));
    });
});

describe('allowanceSource — where a year\u2019s allowance comes from, answered once', () => {
    // One answer the module's captions read (al-entitlement.js → allowanceSource): the clerks' sheet, a joining year typed into
    // the member table, the grade's figure, or none. Invented members; the stored figures are cleared after each case.
    const mk = (/** @type {object} */ extra = {}) => ({ name: 'S. Invented', role: 'CEA', rosterType: 'main', currentWeek: 1, ...extra });
    const withSheet = (/** @type {number} */ allowance, /** @type {() => void} */ fn) => {
        setAllowanceFigures([{ memberName: 'S. Invented', year: 2026, allowance, source: 'leave_sheet' }], { years: [2026] });
        try { fn(); } finally { setAllowanceFigures([], { years: [2026] }); }
    };

    test('the grade\u2019s own figure is the contract', () => {
        assert.equal(allowanceSource(mk(), 2026), 'contract');
        assert.equal(allowanceSource(mk({ role: 'Dispatcher', rosterType: 'dispatcher', lieuDays: { 2026: 2 } }), 2026), 'contract',
            'a Dispatcher\u2019s credited days in lieu are part of the contract figure');
    });

    test('a joining year typed into the member table says so', () => {
        assert.equal(allowanceSource(mk({ startDate: new Date(2026, 5, 1), proRatedAL: { 2026: 19 } }), 2026), 'joining');
        assert.equal(allowanceSource(mk({ startDate: new Date(2026, 5, 1), proRatedAL: { 2026: 19 } }), 2027), 'contract', 'only that year');
    });

    test('the clerks\u2019 sheet outranks both, as getALEntitlement does', () => {
        withSheet(30, () => {
            assert.equal(allowanceSource(mk(), 2026), 'sheet');
            assert.equal(allowanceSource(mk({ proRatedAL: { 2026: 19 } }), 2026), 'sheet', 'a sheet figure replaces a joining year\u2019s too');
            assert.equal(allowanceSource(mk(), 2027), 'contract', 'a figure for one year is not every year\u2019s');
        });
        // The rules and the sheet's reader both accept 0, and `0 || 32` is 32 (break-it report, 25 Dec 2026).
        withSheet(0, () => {
            assert.equal(getALEntitlement(mk(), 2026), 0, 'a stored 0 is the clerks\u2019 figure: the grade\u2019s 32 never stands in for it');
            assert.equal(allowanceSource(mk(), 2026), 'sheet');
        });
    });

    test('no allowance on record is null, sheet or not', () => {
        assert.equal(allowanceSource(null, 2026), null);
        assert.equal(allowanceSource(mk({ role: 'Other' }), 2026), null, 'a grade with no leave figure');
        withSheet(30, () => assert.equal(allowanceSource(mk({ startDate: new Date(2027, 0, 4) }), 2026), null,
            'a year before the member joined stays null even with a stored figure, as getALEntitlement does'));
    });
});
