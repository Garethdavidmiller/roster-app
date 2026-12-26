// @ts-check
// @lane hygiene
/**
 * christmas-leave.test.mjs — CHRISTMAS DAY AND BOXING DAY (v25.37, the owner's rules of 5 Nov 2026).
 * Run: node scripts/run-tests.mjs test/christmas-leave.test.mjs   (part of `npm run test:hygiene`)
 *
 * Organised by what a wrong answer COSTS, because none of these failures is loud:
 *
 *   · A DAY COUNTED THAT SHOULD NOT BE — leave taken off somebody's allowance for a day the station
 *     was closed. The balance still renders, and somebody plans the rest of their year against it.
 *   · A DAY IN LIEU MISSED OR DOUBLED — the earned day left out of the allowance by a surface that
 *     reads the contract figure directly, or given in two years at once, or in neither.
 *   · A DAY SHOWN WRONGLY — leave drawn over work somebody recorded, or the leave records and the
 *     calendar disagreeing about which days were leave.
 *
 * Against the REAL roster, so "due at work" is the pattern the station actually runs and not a
 * fixture somebody wrote to agree with the code.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

import { teamMembers, getBaseShift, getPatternShift, isWorkedShift, CONFIG, shiftBadgeParts } from '../roster-data.js';
import { formatISO } from '../date-format.js';
import { getALEntitlement } from '../al-contract.js';
import { resolveEffectiveShift, isChristmasOrBoxingDay, christmasDayName } from '../override-utils.js';
import {
    CHRISTMAS_LEAVE_FROM_YEAR, isChristmasLeaveDay, isChristmasDueByPattern, isChristmasClosureDate, boxingDayLieuDays,
    allowanceForBoxingDay, boxingDayForAllowance, allowanceYearsOf,
    resolveDayShift, dayKindOn, christmasLeaveDates, christmasLeaveByYear, christmasLeaveLine, isUncountedChristmasLeave,
    boxingDayWorkedLine,
} from '../christmas-leave.js';
import {
    entitlementFor, alPosition, dispatcherBreakdown, entitlementNote, consumesEntitlement, countedAlDates,
    boxingDayLieuYear, lowersAllowance, boxingDayLieuIn,
} from '../al-entitlement.js';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const ACTIVE = teamMembers.filter(m => !m.hidden && !m.managerOnly);
const XMAS_2026   = new Date(2026, 11, 25);   // a Friday, and a bank holiday
const BOXING_2026 = new Date(2026, 11, 26);   // a Saturday — NOT a bank holiday (Monday 28th is)
const BOXING_2028 = new Date(2028, 11, 26);   // a Tuesday, and a bank holiday

/** The roster PATTERN had the member at work: a shift — never a spare day (owner decision). */
const patternDue = (/** @type {any} */ m, /** @type {Date} */ d) => {
    const p = getPatternShift(m, d);
    return p !== 'RD' && p !== 'OFF' && p !== 'SPARE';
};

const CEA = ACTIVE.find(m => m.role === 'CEA' && !m.startDate && !m.proRatedAL
    && patternDue(m, XMAS_2026) && patternDue(m, BOXING_2026));
const RESTER = ACTIVE.find(m => m.role === 'CEA' && !m.startDate && !patternDue(m, BOXING_2026));
const DISP_2026 = ACTIVE.find(m => m.role === 'Dispatcher' && !m.proRatedAL && !m.lieuDays && patternDue(m, BOXING_2026));
const DISP_2028 = ACTIVE.find(m => m.role === 'Dispatcher' && !m.proRatedAL && !m.lieuDays && patternDue(m, BOXING_2028));

/** Ascending timestamps, so "the newer document wins" is something a test can arrange. */
let clock = 1_800_000_000;
const ov = (/** @type {any} */ m, /** @type {string} */ date, /** @type {string} */ type,
            /** @type {string} */ value, extra = {}) =>
    ({ memberName: m.name, date, type, value, createdAt: { seconds: ++clock }, ...extra });

test('the fixtures exist on the real roster — otherwise every test below is checking nothing', () => {
    assert.ok(CEA, 'needs a CEA due at work on both days in 2026');
    assert.ok(RESTER, 'needs a CEA whose pattern rests on Boxing Day 2026');
    assert.ok(DISP_2026, 'needs a Dispatcher due on Boxing Day 2026');
    assert.ok(DISP_2028, 'needs a Dispatcher due on Boxing Day 2028');
    assert.equal(XMAS_2026.getDay(), 5);
    assert.equal(BOXING_2026.getDay(), 6);
});

describe('who is on Christmas leave — the pattern decides, and nothing else changes', () => {
    test('due at work by the pattern, on either day from 2026: a shift, and only a shift', () => {
        for (const m of ACTIVE) {
            for (const d of [XMAS_2026, BOXING_2026]) {
                assert.equal(isChristmasLeaveDay(m, d), patternDue(m, d), `${m.name} ${formatISO(d)}`);
            }
        }
    });

    test('a spare day is NOT due at work — 25 and 26 December cannot be spare days (owner decision)', () => {
        // It was (owner decision) until the owner said "Christmas days and Boxing days cannot be
        // spare days even if they fall in a usually spare week": a spare week's Christmas is a rest day.
        // Found on the real roster rather than invented: some December within reach has somebody
        // spare on one of the two days.
        let found = null;
        for (let y = 2026; y <= 2030 && !found; y++) {
            for (const day of [25, 26]) {
                const d = new Date(y, 11, day);
                if (d.getDay() === 0) continue;
                const m = ACTIVE.find(x => getPatternShift(x, d) === 'SPARE');
                if (m) { found = { m, d }; break; }
            }
        }
        assert.ok(found, 'no spare day on 25/26 December in 2026–2030 — the fixture needs another year');
        assert.equal(isChristmasLeaveDay(found.m, found.d), false);
        // …so they show Rest, not leave, and working Boxing Day earns no day in lieu.
        assert.equal(resolveDayShift(null, getBaseShift(found.m, found.d), false, isChristmasLeaveDay(found.m, found.d)).shift, 'RD');
    });

    test('never on a Sunday — 26 December 2027 is one, so nobody has it', () => {
        const d = new Date(2027, 11, 26);
        assert.equal(d.getDay(), 0);
        assert.equal(ACTIVE.filter(m => isChristmasLeaveDay(m, d)).length, 0);
        // …while the Saturday before it is a real Christmas leave day for somebody.
        assert.ok(ACTIVE.some(m => isChristmasLeaveDay(m, new Date(2027, 11, 25))));
    });

    test('never before Christmas 2026 — earlier years keep showing Rest, as they always did', () => {
        assert.equal(CHRISTMAS_LEAVE_FROM_YEAR, 2026);
        for (const m of ACTIVE) {
            assert.equal(isChristmasLeaveDay(m, new Date(2025, 11, 25)), false, m.name);
            assert.equal(isChristmasLeaveDay(m, new Date(2025, 11, 26)), false, m.name);
        }
    });

    test('only 25 and 26 December — the days either side are ordinary', () => {
        for (const day of [24, 27, 31]) assert.equal(isChristmasLeaveDay(CEA, new Date(2026, 11, day)), false);
    });

    test('never before a start date — the pattern is a rest day there', () => {
        const joiner = { ...CEA, startDate: new Date(2027, 0, 4) };
        assert.equal(isChristmasLeaveDay(joiner, XMAS_2026), false);
        assert.equal(isChristmasLeaveDay(joiner, BOXING_2026), false);
    });

    // @guards base-shift-christmas
    test('getBaseShift is UNCHANGED: both days are still a rest day for everybody', () => {
        // The CLAUDE.md rule "isChristmasRD() applied before Firestore overrides" — the leave is
        // built on top of it, never by weakening it.
        for (const m of ACTIVE) {
            assert.equal(getBaseShift(m, XMAS_2026), 'RD', m.name);
            assert.equal(getBaseShift(m, BOXING_2026), 'RD', m.name);
        }
    });

    test('getPatternShift IS getBaseShift on every other day of the year, for everybody', () => {
        // The split must be a split, not a second copy of the lookup.
        for (const m of ACTIVE) {
            for (let d = new Date(2026, 0, 1); d.getFullYear() === 2026; d.setDate(d.getDate() + 1)) {
                if (d.getMonth() === 11 && (d.getDate() === 25 || d.getDate() === 26)) continue;
                assert.equal(getPatternShift(m, d), getBaseShift(m, d), `${m.name} ${formatISO(d)}`);
            }
        }
    });

    test('a missing member or date is simply not a leave day', () => {
        assert.equal(isChristmasLeaveDay(null, XMAS_2026), false);
        assert.equal(isChristmasLeaveDay(CEA, /** @type {any} */ (null)), false);
    });
});

describe('a day counted that should not be — Christmas leave never costs anything', () => {
    test('the shown leave is never written, so no allowance figure can see it', () => {
        // Nothing is stored for it, so the counted set — which reads overrides — has nothing to
        // count. The allowance is the contract figure, unreduced.
        const pos = alPosition({ overrides: [], member: CEA, year: 2026, todayStr: '2026-12-31' });
        assert.equal(pos.taken + pos.booked, 0);
        assert.equal(pos.remaining, getALEntitlement(CEA, 2026, []));
    });

    test('leave somebody DID record on either day is not counted either — a swapped day included', () => {
        const overrides = [
            ov(CEA, '2026-12-25', 'annual_leave', 'AL'),
            ov(CEA, '2026-12-26', 'annual_leave', 'AL', { replacedType: 'shift' }),
        ];
        assert.equal(countedAlDates({ overrides, member: CEA, year: 2026 }).size, 0);
        assert.equal(consumesEntitlement(CEA, '2026-12-26', new Map([['2026-12-26', overrides[1]]])), false);
    });

    test('before 2026 nothing changes: a swapped Boxing Day still costs what it always did', () => {
        const swapped = ov(CEA, '2025-12-26', 'annual_leave', 'AL', { replacedType: 'shift' });
        assert.equal(consumesEntitlement(CEA, '2025-12-26', new Map([['2025-12-26', swapped]])), true);
    });

    test('isChristmasClosureDate: either day from 2026, for anybody, and nothing else', () => {
        assert.equal(isChristmasClosureDate('2026-12-25'), true);
        assert.equal(isChristmasClosureDate('2026-12-26'), true);
        assert.equal(isChristmasClosureDate('2031-12-26'), true);
        assert.equal(isChristmasClosureDate('2025-12-25'), false);
        assert.equal(isChristmasClosureDate('2026-12-24'), false);
        assert.equal(isChristmasClosureDate('2026-12-27'), false);
        assert.equal(isChristmasClosureDate(''), false);
    });
});

describe('the day in lieu — earned by working a Boxing Day you were due to work', () => {
    const worked = () => [ov(CEA, '2026-12-26', 'rdw', '06:00-14:00')];

    // THE NEXT YEAR'S ALLOWANCE (owner decision): the roster clerk says the day is valid for a
    // year, every year. Until then it was the Boxing Day's own year (owner decision), which left a
    // day earned on 26 December five days to be taken in.
    test('due at work and worked: one day, added to the NEXT year\'s allowance', () => {
        assert.equal(boxingDayLieuDays(CEA, 2027, worked()), 1);
        assert.equal(entitlementFor(CEA, 2027, worked()), getALEntitlement(CEA, 2027, []) + 1);
    });

    test('and not to the Boxing Day\'s own year any more', () => {
        assert.equal(boxingDayLieuDays(CEA, 2026, worked()), 0);
        assert.equal(entitlementFor(CEA, 2026, worked()), getALEntitlement(CEA, 2026, []));
    });

    test('a plain shift is worked too — the type does not matter, the work does', () => {
        assert.equal(boxingDayLieuDays(CEA, 2027, [ov(CEA, '2026-12-26', 'shift', '06:20-14:20')]), 1);
    });

    // NOBODY, OR NO YEAR, IS NO DAY AND NO LIST — AN ANSWER, NOT A THROW (test audit, 22 Dec 2026). Nothing asked
    // either function about a name the roster does not resolve. Measured: with the member half of
    // `christmasLeaveDates`' opening guard gone, it threw (`member.name` of nothing) inside whichever page asked, and
    // every test passed. The other three rows are answered the same with or without their guard today (the rules
    // further in refuse nobody and a date that is not one), so they hold the ANSWER, whichever line gives it.
    test('nobody, or a year that is not one: no day in lieu and no Christmas leave dates, and nothing thrown', () => {
        const none = /** @type {any} */ (null);
        assert.equal(boxingDayLieuDays(none, 2027, worked()), 0);
        assert.equal(boxingDayLieuDays(CEA, 'next year', worked()), 0);
        assert.deepEqual(christmasLeaveDates({ member: none, year: 2026, overrides: worked() }), []);
        assert.deepEqual(christmasLeaveDates({ member: CEA, year: 'this year', overrides: worked() }), []);
        // Premise: the same calls with a member and a year answer something, so the rows above are the guard's doing.
        assert.equal(boxingDayLieuDays(CEA, '2027', worked()), 1, 'a year read from a field is a string, and counts');
        assert.deepEqual(christmasLeaveDates({ member: CEA, year: '2026', overrides: [] }), ['2026-12-25', '2026-12-26']);
    });

    // …BUT A RECORD THE CALENDAR DOES NOT DRAW EARNS NOTHING (owner decision). Boxing Day cannot be an Other day, so
    // one saved before Save refused it is drawn as Christmas leave (`isOverrideDisplaySuppressed`); it earned the day in
    // lieu all the same, so the member saw leave and was given a day for working.
    test('an Other day saved on Boxing Day before it was refused is not drawn, so it earns no day', () => {
        for (const value of ['TRG', 'TRG RDW', 'MEET 06:00-14:00']) {
            assert.equal(boxingDayLieuDays(CEA, 2027, [ov(CEA, '2026-12-26', 'other', value)]), 0, value);
        }
        assert.equal(entitlementFor(CEA, 2027, [ov(CEA, '2026-12-26', 'other', 'TRG RDW')]), getALEntitlement(CEA, 2027, []));
    });

    test('not worked, or leave, absence or rest recorded instead: no day', () => {
        assert.equal(boxingDayLieuDays(CEA, 2027, []), 0);
        for (const [type, value] of [['annual_leave', 'AL'], ['sick', 'SICK'], ['correction', 'RD'], ['spare_shift', 'SPARE']]) {
            assert.equal(boxingDayLieuDays(CEA, 2027, [ov(CEA, '2026-12-26', type, value)]), 0, type);
        }
    });

    test('working Boxing Day from a REST day is overtime, and earns none', () => {
        assert.equal(boxingDayLieuDays(RESTER, 2027, [ov(RESTER, '2026-12-26', 'rdw', '06:00-14:00')]), 0);
    });

    test('Christmas Day earns nothing, worked or not (owner decision)', () => {
        assert.equal(boxingDayLieuDays(CEA, 2027, [ov(CEA, '2026-12-25', 'rdw', '06:00-14:00')]), 0);
    });

    test('the WINNING document decides: a newer correction undoes the work, a stale one cannot', () => {
        const work = ov(CEA, '2026-12-26', 'rdw', '06:00-14:00');
        const rest = ov(CEA, '2026-12-26', 'correction', 'RD');          // newer
        assert.equal(boxingDayLieuDays(CEA, 2027, [work, rest]), 0);
        assert.equal(boxingDayLieuDays(CEA, 2027, [rest, work]), 0, 'array order must not matter');
        const later = ov(CEA, '2026-12-26', 'rdw', '07:00-15:00');       // newer still
        assert.equal(boxingDayLieuDays(CEA, 2027, [later, rest, work]), 1);
    });

    test('another member\'s document is ignored', () => {
        assert.equal(boxingDayLieuDays(CEA, 2027, [ov(RESTER, '2026-12-26', 'rdw', '06:00-14:00')]), 0);
    });

    test('never before 2026, and never on a Sunday Boxing Day', () => {
        // 2026's allowance would hold Boxing Day 2025, before the rules; 2028's holds 2027's, a Sunday.
        assert.equal(boxingDayLieuDays(CEA, 2026, [ov(CEA, '2025-12-26', 'rdw', '06:00-14:00')]), 0);
        assert.equal(boxingDayLieuDays(CEA, 2028, [ov(CEA, '2027-12-26', 'rdw', '06:00-14:00')]), 0);
    });

    test('a later Boxing Day reaches a later allowance: 2028 worked is in 2029', () => {
        const due28 = ACTIVE.find(m => m.role === 'CEA' && !m.startDate && !m.proRatedAL && patternDue(m, BOXING_2028));
        assert.ok(due28, 'needs a CEA due at work on Boxing Day 2028');
        const w = [ov(due28, '2028-12-26', 'rdw', '06:00-14:00')];
        assert.equal(entitlementFor(due28, 2029, w), getALEntitlement(due28, 2029, []) + 1);
        assert.equal(entitlementFor(due28, 2028, w), getALEntitlement(due28, 2028, []));
    });

    test('no entitlement on record stays null — a day is never added to nothing', () => {
        // On the CEA's own line, so Boxing Day 2026 is due at work and worked: the earned day has a figure to join
        // for the CEA, and none for a grade with no allowance (`null + 1` is 1, a number every surface would draw).
        const mgmt = { name: 'Z. Nobody', role: 'Management', rosterType: CEA.rosterType, currentWeek: CEA.currentWeek };
        const worked = [ov(mgmt, '2026-12-26', 'rdw', '06:00-14:00')];
        assert.equal(boxingDayLieuDays(mgmt, 2027, worked), 1, 'premise: the day is earned on this line');
        assert.equal(entitlementFor(mgmt, 2027, worked), null);
        assert.equal(entitlementFor(mgmt, 2026, []), null);
        assert.equal(entitlementFor(null, 2026, []), null);
    });
});

// Until 29 Nov 2026 the app also counted a day in lieu for every bank holiday a Dispatcher worked, so a
// Boxing Day that was a bank holiday (2028) was that rule's, in its own year, and this one added nothing.
// The owner then chose the roster clerks' figure for a Dispatcher's bank-holiday days (`lieuDays`,
// al-contract.js), so this rule is the only one that sees a worked Boxing Day, for every grade.
describe('a Dispatcher earns the Boxing Day day as a CEA or a CES does (owner decision)', () => {
    test('2026: Boxing Day is no bank holiday — the day is in 2027', () => {
        const worked = [ov(DISP_2026, '2026-12-26', 'rdw', '06:00-14:00')];
        assert.equal(entitlementFor(DISP_2026, 2026, worked), getALEntitlement(DISP_2026, 2026));
        assert.equal(entitlementFor(DISP_2026, 2027, worked), Number(getALEntitlement(DISP_2026, 2027)) + 1);
    });

    test('2028: Boxing Day IS a bank holiday, and the day is still in the next year, 2029, as anybody\u2019s is', () => {
        const worked = [ov(DISP_2028, '2028-12-26', 'rdw', '06:00-14:00')];
        assert.equal(boxingDayLieuDays(DISP_2028, 2029, worked), 1);
        assert.equal(entitlementFor(DISP_2028, 2028, worked), getALEntitlement(DISP_2028, 2028), 'nothing in 2028');
        assert.equal(entitlementFor(DISP_2028, 2029, worked), Number(getALEntitlement(DISP_2028, 2029)) + 1, 'and once in 2029');
    });

    test('the breakdown names a Boxing Day in lieu on its own, never as a bank-holiday day', () => {
        const worked = [ov(DISP_2026, '2026-12-26', 'rdw', '06:00-14:00')];
        const split = dispatcherBreakdown({ member: DISP_2026, year: 2027, overrides: worked });
        assert.ok(split);
        assert.equal(split.boxingDay, 1);
        assert.equal(split.lieu, 0, 'no days in lieu credited by the clerks on this row');
        assert.equal(split.base + split.lieu + split.boxingDay, entitlementFor(DISP_2026, 2027, worked));
        assert.equal(entitlementNote({ member: DISP_2026, year: 2027, overrides: worked }),
            'Includes 1 day in lieu for working Boxing Day 2026', 'the line anybody\u2019s reads');
        const credited = { ...DISP_2026, lieuDays: { 2027: 2 } };
        assert.equal(entitlementNote({ member: credited, year: 2027, overrides: worked }),
            '22 + 2 days in lieu for bank holidays worked + 1 for working Boxing Day 2026');
        assert.equal(dispatcherBreakdown({ member: DISP_2026, year: 2026, overrides: worked })?.boxingDay, 0);
    });
});

describe('which allowance a Boxing Day goes into — one rule, asked from either end', () => {
    test('a Boxing Day adds to the next year; an allowance draws on the year before', () => {
        // The same for every grade (owner decision), a bank-holiday Boxing Day (2028) too: no member is asked.
        assert.equal(allowanceForBoxingDay(2026), 2027);
        assert.equal(allowanceForBoxingDay('2028'), 2029);
        assert.equal(boxingDayForAllowance(2027), 2026);
        assert.equal(boxingDayForAllowance('2030'), 2029);
    });

    // Any day's leave can move a year's Boxing Day in lieu between that year and the next (25 Nov 2026,
    // `boxingDayLieuYear`), and a January day can be charged to the year before (leave-year.js).
    test('the years a record can move: its own and the next, and the year before for a January day', () => {
        assert.deepEqual(allowanceYearsOf('2026-12-26'), [2026, 2027]);
        assert.deepEqual(allowanceYearsOf('2026-12-25'), [2026, 2027]);
        assert.deepEqual(allowanceYearsOf('2026-06-10'), [2026, 2027]);
        assert.deepEqual(allowanceYearsOf('2027-01-04'), [2026, 2027, 2028]);
    });

    test('the year the day panel and Admin\'s row name is the year whose allowance holds the day — everybody, 2026 to 2029', () => {
        // The words and the figures come from two functions; this is the test that they agree. For
        // each member due at work on a Boxing Day, working it must raise exactly one allowance, and it
        // must be the one `allowanceForBoxingDay` names.
        let checked = 0;
        for (const m of ACTIVE) for (const y of [2026, 2027, 2028, 2029]) {
            const date = new Date(y, 11, 26);
            if (!isChristmasLeaveDay(m, date)) continue;
            const worked = [ov(m, formatISO(date), 'rdw', '06:00-14:00')];
            const raised = [y, y + 1].filter(yr => (entitlementFor(m, yr, worked) ?? 0) > (entitlementFor(m, yr, []) ?? 0));
            assert.deepEqual(raised, [allowanceForBoxingDay(y)], `${m.name}, Boxing Day ${y}`);
            checked++;
        }
        assert.ok(checked > 50, `premise: enough people due at work on the Boxing Days checked (${checked})`);
    });
});

describe('the one door — every allowance is read through entitlementFor', () => {
    // @guards al-position-entitlement-for
    test('alPosition, the banner\'s figures, include the earned day — in the next year', () => {
        const worked = [ov(CEA, '2026-12-26', 'rdw', '06:00-14:00')];
        const pos = alPosition({ overrides: worked, member: CEA, year: 2027, todayStr: '2027-01-04' });
        assert.equal(pos.entitlement, getALEntitlement(CEA, 2027, []) + 1);
        assert.equal(pos.remaining, pos.entitlement);
        assert.equal(alPosition({ overrides: worked, member: CEA, year: 2026, todayStr: '2026-12-31' }).entitlement,
            getALEntitlement(CEA, 2026, []));
    });

    test('the note says why the figure is one higher than a colleague\'s, and which Boxing Day earned it', () => {
        const worked = [ov(CEA, '2026-12-26', 'rdw', '06:00-14:00')];
        assert.equal(entitlementNote({ member: CEA, year: 2027, overrides: worked }),
            'Includes 1 day in lieu for working Boxing Day 2026');
        assert.equal(entitlementNote({ member: CEA, year: 2026, overrides: worked }), null, '2026 is the contract figure');
        assert.equal(entitlementNote({ member: CEA, year: 2027, overrides: [] }), null);
    });

    test('NO module but al-entitlement.js calls getALEntitlement — a second door leaves the day out', () => {
        // Static, because the failure is a surface that compiles, renders a plausible figure, and is
        // one day short for exactly the people who worked Boxing Day. al-contract.js is where it is
        // defined (and where the Dispatcher rule lives); every other caller goes through
        // `entitlementFor`. Comments are stripped first: several modules NAME it in prose.
        const strip = (/** @type {string} */ src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
        const offenders = readdirSync(new URL('.', REPO_ROOT_URL))
            .filter(f => f.endsWith('.js') && !['al-contract.js', 'al-entitlement.js', 'eslint.config.js'].includes(f))
            .filter(f => /\bgetALEntitlement\b/.test(strip(readFileSync(new URL('./' + f, REPO_ROOT_URL), 'utf8'))));
        assert.deepEqual(offenders, [], 'read the allowance through entitlementFor (al-entitlement.js)');
    });
});

describe('a day shown wrongly — what each surface draws', () => {
    test('due at work and nothing recorded: annual leave, marked as Christmas leave', () => {
        assert.deepEqual(resolveDayShift(null, 'RD', false, true),
            { shift: 'AL', rdwTime: '', derivedRdw: false, christmasLeave: true });
    });

    test('anything recorded on the day WINS — work, a correction to rest, or leave itself', () => {
        const rdw = resolveDayShift(ov(CEA, '2026-12-26', 'rdw', '06:00-14:00'), 'RD', false, true);
        assert.equal(rdw.shift, 'RDW');
        assert.equal(rdw.christmasLeave, false);
        assert.equal(resolveDayShift(ov(CEA, '2026-12-26', 'correction', 'RD'), 'RD', false, true).shift, 'RD');
        const al = resolveDayShift(ov(CEA, '2026-12-26', 'annual_leave', 'AL'), 'RD', false, true);
        assert.equal(al.shift, 'AL');
        assert.equal(al.christmasLeave, false, 'recorded leave is somebody\'s record, not the roster\'s');
    });

    test('a document the ladder would hide anyway does not hide the leave', () => {
        // An absence on a rest day is suppressed on every other date (isOverrideDisplaySuppressed);
        // it must not turn a closed day back into Rest for somebody due at work.
        const sick = ov(CEA, '2026-12-25', 'sick', 'SICK');
        assert.equal(resolveEffectiveShift(sick, 'RD', false).shift, 'RD', 'premise: suppressed on a rest day');
        assert.equal(resolveDayShift(sick, 'RD', false, true).christmasLeave, true);
    });

    test('a Spare saved on 25 or 26 December is not drawn, in ANY year — on any other date it is (owner decision)', () => {
        for (const date of ['2025-12-25', '2025-12-26', '2026-12-26', '2030-12-25']) {
            const spare = ov(CEA, date, 'spare_shift', 'SPARE');
            assert.equal(isChristmasOrBoxingDay(date), true, date);
            assert.equal(christmasDayName(date), date.endsWith('-25') ? 'Christmas Day' : 'Boxing Day', date);
            assert.equal(resolveDayShift(spare, 'RD', false, false, true).shift, 'RD', `${date}: a spare week's Christmas is a rest day`);
            assert.deepEqual(resolveDayShift(spare, 'RD', false, true, true),
                { shift: 'AL', rdwTime: '', derivedRdw: false, christmasLeave: true }, `${date}: due at work, so Christmas leave`);
        }
        for (const date of ['2026-12-24', '2026-12-27', '2026-11-25', '2026-01-26', '']) {
            assert.equal(isChristmasOrBoxingDay(date), false, date || '(none)');
            assert.equal(christmasDayName(date), null, date || '(none)');
            assert.equal(resolveDayShift(ov(CEA, date, 'spare_shift', 'SPARE'), 'RD', false, false, false).shift, 'SPARE', date);
        }
    });

    test('NOT due: exactly the shared ladder, field for field', () => {
        const cases = [null, ov(CEA, '2026-12-26', 'rdw', '06:00-14:00'), ov(CEA, '2026-12-26', 'annual_leave', 'AL'),
            ov(CEA, '2026-12-26', 'sick', 'SICK'), ov(CEA, '2026-12-26', 'other', 'TRG')];
        for (const o of cases) {
            for (const base of ['RD', '06:20-14:20']) {
                assert.deepEqual(resolveDayShift(o, base, false, false),
                    { ...resolveEffectiveShift(o, base, false), christmasLeave: false });
            }
        }
    });

    test('the records list exactly the days the calendar shows as leave', () => {
        // The calendar asks `resolveDayShift` with each day's winning document; so does the list.
        const overrides = [ov(CEA, '2026-12-26', 'rdw', '06:00-14:00')];
        assert.deepEqual(christmasLeaveDates({ member: CEA, year: 2026, overrides: [] }), ['2026-12-25', '2026-12-26']);
        assert.deepEqual(christmasLeaveDates({ member: null, year: 2026, overrides: [] }), [], 'nobody resolved: nothing, and no throw');
        assert.deepEqual(christmasLeaveDates({ member: CEA, year: 2026, overrides }), ['2026-12-25'],
            'a worked Boxing Day is work, not leave');
        assert.deepEqual(christmasLeaveDates({ member: CEA, year: 2026, overrides: [ov(CEA, '2026-12-25', 'correction', 'RD')] }),
            ['2026-12-26'], 'a correction is rest');
        // A record the day cannot SHOW leaves it Christmas leave, and listed (break-it report, 25 Dec 2026: every
        // record tried here was one the day does show, so asking as if it were no Christmas at all passed). An absence
        // over recorded work is the owner's rule of 24 Dec 2026: the day goes back to leave.
        for (const [why, hidden] of /** @type {[string, any][]} */ ([
            ['an absence that took recorded work off', { ...ov(CEA, '2026-12-26', 'sick', 'SICK'), replacedType: 'shift' }],
            ['a Spare turn', ov(CEA, '2026-12-26', 'spare_shift', 'SPARE')],
            ['an Other day', ov(CEA, '2026-12-26', 'other', 'TRG')],
        ])) {
            assert.equal(resolveDayShift(hidden, 'RD', false, true, true).shift, 'AL', `premise: ${why} is not drawn there`);
            assert.deepEqual(christmasLeaveDates({ member: CEA, year: 2026, overrides: [hidden] }), ['2026-12-25', '2026-12-26'], why);
        }
        assert.deepEqual(christmasLeaveDates({ member: RESTER, year: 2026, overrides: [] }),
            isChristmasLeaveDay(RESTER, XMAS_2026) ? ['2026-12-25'] : []);
        for (const m of ACTIVE) {
            const shown = [XMAS_2026, BOXING_2026]
                .filter(d => resolveDayShift(null, getBaseShift(m, d), false, isChristmasLeaveDay(m, d)).shift === 'AL')
                .map(formatISO);
            assert.deepEqual(christmasLeaveDates({ member: m, year: 2026, overrides: [] }), shown, m.name);
        }
    });

    test('another member\'s record is ignored — Admin hands every member\'s records to the list', () => {
        // INVENTED members on one real line due at work on both 2026 Christmas days, found rather than written
        // down. A worked Boxing Day is Q's work: read as P's too, it took Boxing Day out of P's leave list.
        const week = Array.from({ length: CONFIG.MAIN_ROSTER_WEEKS }, (_, i) => i + 1).find(w =>
            isChristmasLeaveDay({ rosterType: 'main', currentWeek: w }, XMAS_2026)
            && isChristmasLeaveDay({ rosterType: 'main', currentWeek: w }, BOXING_2026));
        assert.ok(week, 'premise: a main line due at work on both days');
        const P = { name: 'P. Example', role: 'CEA', rosterType: 'main', currentWeek: week };
        const Q = { name: 'Q. Example', role: 'CEA', rosterType: 'main', currentWeek: week };
        const theirs = [ov(Q, '2026-12-26', 'rdw', '06:00-14:00')];
        assert.deepEqual(christmasLeaveDates({ member: Q, year: 2026, overrides: theirs }), ['2026-12-25'], 'premise: it is Q\'s work');
        assert.deepEqual(christmasLeaveDates({ member: P, year: 2026, overrides: theirs }), ['2026-12-25', '2026-12-26']);
    });

    // @guards day-shift-suppression
    test('leave RECORDED on a Christmas day the member rests by pattern is listed too (7 Nov 2026 review)', () => {
        // The Calendar draws it as Christmas leave, not counted, and the ordinary rows drop it
        // (consumesEntitlement), so unless it is listed here it can be deleted from nowhere.
        assert.ok(RESTER && !isChristmasLeaveDay(RESTER, BOXING_2026), 'needs a CEA resting on Boxing Day 2026');
        const recorded = [ov(RESTER, '2026-12-26', 'annual_leave', 'AL')];
        assert.ok(christmasLeaveDates({ member: RESTER, year: 2026, overrides: recorded }).includes('2026-12-26'));
        assert.ok(!christmasLeaveDates({ member: RESTER, year: 2026, overrides: [] }).includes('2026-12-26'), 'and only with the record');
        // Before these rules, Christmas leave was ordinary leave and is listed with the rest.
        assert.ok(!christmasLeaveDates({ member: RESTER, year: 2025, overrides: [ov(RESTER, '2025-12-26', 'annual_leave', 'AL')] }).includes('2025-12-26'));
        // A Sunday shows no leave (Boxing Day 2027), so it lists none.
        assert.ok(!christmasLeaveDates({ member: RESTER, year: 2027, overrides: [ov(RESTER, '2027-12-26', 'annual_leave', 'AL')] }).includes('2027-12-26'));
    });

    test('by year: from 2026 up to this year only — no chip for a Christmas nobody has reached', () => {
        assert.deepEqual(Object.keys(christmasLeaveByYear({ member: CEA, overrides: [], thisYear: 2026 })), ['2026']);
        assert.deepEqual(christmasLeaveByYear({ member: CEA, overrides: [], thisYear: 2025 }), {});
        const three = Object.entries(christmasLeaveByYear({ member: CEA, overrides: [], thisYear: 2028 }));
        assert.ok(three.length > 1 && three.every(([y, dates]) => dates.length && dates.every(d => d.startsWith(`${y}-12-`))));
        // …nor one for a Christmas they rest through: an empty year on the list opens on nothing.
        const rests = ACTIVE.flatMap(m => [2026, 2027, 2028].map(y => ({ m, y }))).find(({ m, y }) => !m.startDate
            && !patternDue(m, new Date(y, 11, 25)) && !patternDue(m, new Date(y, 11, 26)));
        assert.ok(rests, 'premise: somebody rests on both days of one of them');
        assert.equal(String(rests.y) in christmasLeaveByYear({ member: rests.m, overrides: [], thisYear: 2028 }), false);
        const worked = [{ id: 'b', memberName: CEA.name, date: '2026-12-26', type: 'shift', value: '06:00-14:00', source: 'manual' }];
        assert.deepEqual(christmasLeaveByYear({ member: CEA, overrides: worked, thisYear: 2026 }), { 2026: ['2026-12-25'] }, 'a Boxing Day worked is not one of them');
        assert.deepEqual(christmasLeaveByYear({ member: null, overrides: [], thisYear: 2026 }), {});
    });

    test('one phrasing for every surface that lists them', () => {
        // A day's name never breaks across lines: `\u00a0` is the no-break space inside it.
        assert.equal(christmasLeaveLine([]), null);
        assert.equal(christmasLeaveLine(['2026-12-25']), 'Christmas\u00a0Day: annual leave that doesn’t come off the allowance');
        assert.equal(christmasLeaveLine(['2026-12-26']), 'Boxing\u00a0Day: annual leave that doesn’t come off the allowance');
        assert.equal(christmasLeaveLine(['2026-12-25', '2026-12-26']),
            'Christmas\u00a0Day and Boxing\u00a0Day: annual leave that doesn’t come off the allowance');
    });
});

describe('isUncountedChristmasLeave — one rule for every surface that words the day (6 Nov 2026 review)', () => {
    test('the pattern\'s Christmas leave, and leave RECORDED on 25 or 26 December from 2026', () => {
        assert.equal(isUncountedChristmasLeave('AL', '2026-12-25', true), true);
        assert.equal(isUncountedChristmasLeave('AL', '2026-12-25', false), true, 'a stored record is not counted either');
        assert.equal(isUncountedChristmasLeave('AL', '2027-12-26', false), true);
    });
    test('not before the rules, not on another day, and not for anything that is not leave', () => {
        assert.equal(isUncountedChristmasLeave('AL', '2025-12-25', false), false, 'before 2026 Christmas leave was counted');
        assert.equal(isUncountedChristmasLeave('AL', '2026-12-24', false), false);
        assert.equal(isUncountedChristmasLeave('06:20-13:45', '2026-12-25', false), false);
        assert.equal(isUncountedChristmasLeave('SICK', '2026-12-26', false), false);
    });
});

// ── THE DAY IN LIEU IS SPENT WHERE IT IS NEEDED (owner decision) ─────────────────────────────
// The roster clerk says the day is valid for a year. In the NEXT year's allowance it could not be taken between
// Boxing Day and New Year: leave on 31 December came off a year that might have none left. So it can be taken from
// 27 December: leave after it that December which the year's own allowance cannot cover uses it, and otherwise it is
// in the next year's allowance, to 31 December. The year's own leave goes first — leave a year does not use is lost,
// and the day in lieu keeps.
describe('the Boxing Day in lieu — taken from 27 December where the year has run out', () => {
    /** The CEA's leave: `n` counted days of `year`, all before `before`, as AL records. */
    function leaveDays(/** @type {any} */ m, /** @type {number} */ year, /** @type {number} */ n, before = '12-26') {
        /** @type {any[]} */ const out = [];
        for (let d = new Date(year, 0, 2); formatISO(d) < `${year}-${before}` && out.length < n; d.setDate(d.getDate() + 1)) {
            const iso = formatISO(d);
            const trial = [...out, ov(m, iso, 'annual_leave', 'AL')];
            if (countedAlDates({ overrides: trial, member: m, year }).size > out.length) out.push(trial[trial.length - 1]);
        }
        assert.equal(countedAlDates({ overrides: out, member: m, year }).size, n, `could not find ${n} leave days in ${year}`);
        return out;
    }
    /** The first day from 27 December that leave costs. */
    function lateDay(/** @type {any} */ m, /** @type {number} */ year) {
        for (let day = 27; day <= 31; day++) {
            const iso = `${year}-12-${day}`;
            if (consumesEntitlement(m, iso, new Map([[iso, ov(m, iso, 'annual_leave', 'AL')]]))) return iso;
        }
        throw new Error(`no costed day from 27 December ${year}`);
    }
    const contract26 = () => getALEntitlement(CEA, 2026, []);
    const contract27 = () => getALEntitlement(CEA, 2027, []);
    const worked = () => ov(CEA, '2026-12-26', 'rdw', '06:00-14:00');

    // @guards boxing-lieu-taken-late
    test('the year\'s allowance used up, leave from 27 December takes the day in lieu — and the next year does not get it as well', () => {
        const recs = [worked(), ...leaveDays(CEA, 2026, contract26()), ov(CEA, lateDay(CEA, 2026), 'annual_leave', 'AL')];
        assert.equal(boxingDayLieuYear(CEA, 2026, recs), 2026);
        assert.equal(entitlementFor(CEA, 2026, recs), contract26() + 1);
        assert.equal(boxingDayLieuIn(CEA, 2026, recs), 1, 'what the leave sheet’s comparison takes off: the one day, taken late');
        assert.equal(alPosition({ overrides: recs, member: CEA, year: 2026, todayStr: '2026-11-25' }).remaining, 0, 'not over');
        assert.equal(entitlementFor(CEA, 2027, recs), contract27(), 'spent, so not in 2027');
        assert.equal(entitlementNote({ member: CEA, year: 2026, overrides: recs }),
            'Includes 1 day in lieu for working Boxing Day 2026, taken on leave after it that December');
        assert.equal(entitlementNote({ member: CEA, year: 2027, overrides: recs }), null);
    });

    // @guards boxing-lieu-own-leave-first
    test('the year\'s own leave goes first: with a day still left, the day in lieu waits for the next year', () => {
        const recs = [worked(), ...leaveDays(CEA, 2026, contract26() - 1), ov(CEA, lateDay(CEA, 2026), 'annual_leave', 'AL')];
        assert.equal(boxingDayLieuYear(CEA, 2026, recs), 2027);
        assert.equal(entitlementFor(CEA, 2026, recs), contract26());
        assert.equal(entitlementFor(CEA, 2027, recs), contract27() + 1);
    });

    test('Boxing Day not worked: nothing to take, and the late day is simply over', () => {
        const recs = [...leaveDays(CEA, 2026, contract26()), ov(CEA, lateDay(CEA, 2026), 'annual_leave', 'AL')];
        assert.equal(boxingDayLieuYear(CEA, 2026, recs), null);
        assert.equal(alPosition({ overrides: recs, member: CEA, year: 2026, todayStr: '2026-11-25' }).remaining, -1);
    });

    test('only leave AFTER Boxing Day can use it: a year over before then keeps the day for the next year', () => {
        const recs = [worked(), ...leaveDays(CEA, 2026, contract26() + 1)];
        assert.equal(boxingDayLieuYear(CEA, 2026, recs), 2027);
        assert.equal(entitlementFor(CEA, 2026, recs), contract26());
    });

    // The breakdown adds the day carried in and the day taken late; only the first was ever exercised (break-it
    // report, 25 Dec 2026), so taking the second OFF instead passed every test.
    test('a Dispatcher’s breakdown counts the day taken late in its own year, and its parts still add up', () => {
        const full = Number(getALEntitlement(DISP_2026, 2026));
        const recs = [ov(DISP_2026, '2026-12-26', 'rdw', '06:00-14:00'), ...leaveDays(DISP_2026, 2026, full),
            ov(DISP_2026, lateDay(DISP_2026, 2026), 'annual_leave', 'AL')];
        assert.equal(boxingDayLieuYear(DISP_2026, 2026, recs), 2026, 'premise: taken late, in its own year');
        const split = /** @type {any} */ (dispatcherBreakdown({ member: DISP_2026, year: 2026, overrides: recs }));
        assert.deepEqual([split.boxingDay, split.boxingDayYears], [1, [2026]]);
        assert.equal(split.base + split.lieu + split.boxingDay, entitlementFor(DISP_2026, 2026, recs));
    });

    test('removing the late day puts the day in lieu back in the next year', () => {
        const late = ov(CEA, lateDay(CEA, 2026), 'annual_leave', 'AL');
        const base = [worked(), ...leaveDays(CEA, 2026, contract26())];
        assert.equal(entitlementFor(CEA, 2027, [...base, late]), contract27());
        assert.equal(entitlementFor(CEA, 2027, base), contract27() + 1);
    });

    // Leave late in December MOVES the day between the years; it loses nobody a day. Leave over the work itself does.
    test('leave from 27 December lowers nothing; leave over the Boxing Day work takes the day back', () => {
        const recs = [worked(), ...leaveDays(CEA, 2026, contract26())];
        const byDate = new Map(recs.map(r => [r.date, r]));
        assert.equal(lowersAllowance(CEA, lateDay(CEA, 2026), byDate), false);
        assert.equal(lowersAllowance(CEA, '2026-12-26', byDate), true);
    });

    // @guards boxing-lieu-added
    test('a day carried in from the Boxing Day before counts first: the chain, 2028 into 2029', () => {
        const due = ACTIVE.find(m => m.role === 'CEA' && !m.startDate && !m.proRatedAL
            && patternDue(m, BOXING_2028) && patternDue(m, new Date(2029, 11, 26)));
        assert.ok(due, 'needs a CEA due at work on Boxing Day 2028 and 2029');
        const c29 = getALEntitlement(due, 2029, []);
        const work = [ov(due, '2028-12-26', 'rdw', '06:00-14:00'), ov(due, '2029-12-26', 'rdw', '06:00-14:00')];
        const late = ov(due, lateDay(due, 2029), 'annual_leave', 'AL');
        // 2029 holds 2028's day; its leave using exactly that much leaves 2029's own day for 2030.
        const fits = [...work, ...leaveDays(due, 2029, c29), late];
        assert.equal(boxingDayLieuYear(due, 2028, fits), 2029);
        assert.equal(boxingDayLieuYear(due, 2029, fits), 2030);
        assert.equal(entitlementFor(due, 2029, fits), c29 + 1);
        // One more day, and 2029's own is needed too.
        const over = [...work, ...leaveDays(due, 2029, c29 + 1), late];
        assert.equal(boxingDayLieuYear(due, 2029, over), 2029);
        assert.equal(entitlementFor(due, 2029, over), c29 + 2);
        assert.equal(boxingDayLieuIn(due, 2029, over), 2, 'the carried day and the late one are added');
        assert.equal(entitlementNote({ member: due, year: 2029, overrides: over }),
            'Includes 1 day in lieu for working Boxing Day 2028; includes 1 day in lieu for working Boxing Day 2029, taken on leave after it that December');
    });
});

// dayKindOn (8 Dec 2026, the colour register): the kind a surface COLOURS a day by is the kind every surface DRAWS —
// resolveDayShift's shift named as its badge names it — for every member, across a Christmas fortnight, with and
// without a record on the day. A picker coloured by a second rule would disagree with the Calendar beside it.
describe('dayKindOn', () => {
    const ISO = d => formatISO(d);
    test('agrees with the drawn day for every member, 18 Dec – 2 Jan', () => {
        let checked = 0;
        for (const m of teamMembers) for (let d = new Date(2026, 11, 18); d <= new Date(2027, 0, 2); d.setDate(d.getDate() + 1)) {
            const iso = ISO(d), date = new Date(d);
            const drawn = resolveDayShift(null, getBaseShift(m, date), date.getDay() === 0, isChristmasLeaveDay(m, date), isChristmasOrBoxingDay(iso)).shift;
            const want = shiftBadgeParts(drawn).cls.replace(/^badge-/, '');
            assert.equal(dayKindOn(m, iso, null), want, `${iso}`);
            checked++;
        }
        assert.ok(checked > 100, 'premise: the walk covered the roster');
    });
    test('a record on the day wins, as on the Calendar', () => {
        const m = teamMembers.find(x => !x.hidden);
        const iso = '2027-01-13';   // a Wednesday, nowhere near Christmas
        const on = (type, value) => ({ memberName: m.name, date: iso, type, value });
        assert.equal(dayKindOn(m, iso, on('annual_leave', 'AL')), 'al');
        assert.equal(dayKindOn(m, iso, on('sick', 'SICK')), 'sick');
        assert.equal(dayKindOn(m, iso, on('rdw', '07:00-15:00')), 'rdw');
        assert.equal(dayKindOn(m, iso, on('shift', '05:30-13:30')), 'early');
        assert.equal(dayKindOn(m, iso, on('shift', '14:00-22:00')), 'late');
    });
});

// ── THE CALENDAR AUDIT'S CHRISTMAS QUESTIONS, written down ─────────────────────────────────────────────
describe('what counts as due at work on 25 and 26 December — the pattern\'s value, answered once', () => {
    const xmas = new Date(2026, 11, 25);   // a Friday
    // O3 (owner, as recommended): a training day on the pattern is contracted attendance, so a member whose line trains on
    // Christmas Day is due at work, and the day is Christmas leave — drawn "Training → Annual Leave". No line reaches it
    // 2026–2030; this is the answer written down, so it cannot change by accident.
    test('a TRG day on the pattern is due at work: Christmas leave, drawn as leave over the training', () => {
        assert.equal(isChristmasDueByPattern(xmas, 'TRG'), true);
        const trainee = /** @type {any} */ ({ name: 'Fixture', rosterType: 'fixed', currentWeek: 3, role: 'CEA' });
        assert.equal(getPatternShift(trainee, xmas), 'TRG', 'premise: fixed line 3 trains on a weekday');
        assert.equal(isChristmasLeaveDay(trainee, xmas), true);
        const drawn = resolveDayShift(null, getBaseShift(trainee, xmas), false, true, true);
        assert.deepEqual([drawn.shift, drawn.christmasLeave], ['AL', true]);
    });
    // T9: the bilingual line's OFF is its rest day — never due at work, so never Christmas leave.
    test('a rest day, a bilingual OFF and a spare day are not due at work; a timed turn is', () => {
        for (const p of ['RD', 'OFF', 'SPARE']) assert.equal(isChristmasDueByPattern(xmas, p), false, p);
        assert.equal(isChristmasDueByPattern(xmas, '06:00-14:00'), true);
    });
    // The rule's own first line (test audit, 22 Dec 2026). Both callers ask it only of 25 and 26 December, so its own
    // check of the date could be turned round — every working day answering "Christmas leave" — with every test green.
    // It is exported for a page that draws a pattern nobody is on yet, and must answer for whatever date it is handed.
    test('asked of any other day, a timed turn is not Christmas leave — nor is no date at all', () => {
        for (const day of [24, 27]) assert.equal(isChristmasDueByPattern(new Date(2026, 11, day), '06:00-14:00'), false, `${day} December`);
        assert.equal(isChristmasDueByPattern(new Date(2026, 5, 25), '06:00-14:00'), false, '25 June');
        assert.equal(isChristmasDueByPattern(/** @type {any} */ (null), '06:00-14:00'), false);
    });
});

// D8: the day in lieu asks whether Boxing Day's record is SUPPRESSED against the pattern's value, where the Calendar asks
// it against the day's base (`getBaseShift`, a rest day on 25/26 December). Only an absence depends on the base, and an
// absence is never worked, so the two cannot differ — and this holds them to it: the day in lieu is earned exactly when
// the Calendar draws the member's Boxing Day as work. The renderer marks a day in lieu from the EFFECTIVE shift, the
// allowance from the winning record's value, and every surface passes `isChristmasOrBoxingDay` (`true` here): left out,
// the drawn day kept a legacy Other day the Calendar hides, and nothing could see the two disagree.
describe('the day in lieu is earned exactly when the Calendar draws Boxing Day as work', () => {
    const member = teamMembers.find(m => !m.hidden && isChristmasLeaveDay(m, new Date(2026, 11, 26)));
    test('every kind of record a Boxing Day can hold', () => {
        assert.ok(member, 'premise: somebody is due at work on Boxing Day 2026');
        const day = new Date(2026, 11, 26);
        const records = [
            { type: 'rdw', value: '06:00-14:00' }, { type: 'shift', value: '07:00-15:00' }, { type: 'other', value: 'TRG' },
            { type: 'other', value: 'TRG RDW' },
            { type: 'spare_shift', value: 'SPARE' }, { type: 'annual_leave', value: 'AL' }, { type: 'sick', value: 'SICK' },
            { type: 'sick', value: 'SICK', replacedType: 'shift' }, { type: 'correction', value: 'RD' },
        ];
        for (const r of records) {
            const ov = { ...r, date: '2026-12-26', memberName: member?.name, source: 'manual', note: '' };
            const drawn = resolveDayShift(ov, getBaseShift(member, day), false, true, true);
            const drawnAsWork = !drawn.christmasLeave && isWorkedShift(drawn.shift);
            assert.equal(boxingDayLieuDays(member, 2027, [ov]), drawnAsWork ? 1 : 0, JSON.stringify(r));
        }
    });
});

test('the line on a worked Boxing Day says what it earns, from when, and both places the day can go', () => {
    assert.equal(boxingDayWorkedLine('2028'), 'Working Boxing Day when due at work earns one day of leave in lieu: an extra day of annual leave. It can be taken from 27 December. '
        + 'If leave later in December 2028 goes over that year’s allowance, the extra day covers it; otherwise it is added to the 2029 allowance.');
});
