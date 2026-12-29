// @ts-check
// @lane hygiene
/**
 * al-leave-compare.test.mjs — the clerks' leave sheet beside the app, person by person and day by day
 * (al-leave-compare.js, the annual leave uploader's Phase 1; docs/DECISIONS.md → The annual leave uploader).
 * Run: node scripts/run-tests.mjs test/al-leave-compare.test.mjs   (part of `npm run test:hygiene`)
 *
 * Every person here is INVENTED ("A. Example" and friends). They borrow the real roster PATTERNS —
 * a member needs a line to have rest days at all — but no real name, date of leave or figure appears:
 * a leave file is personal data, and nothing in this repository may look like a real one.
 *
 * THE DATES ARE FOUND, NOT WRITTEN DOWN. Each test asks the member's pattern for the first working day
 * or rest day it needs (`find`), so a future edit to a pattern moves the date rather than quietly
 * turning a "rest day" test into a working-day one. A test always tests the case it names, and says
 * so: where a case depends on the pattern, the pattern is asserted first. Nothing reads a clock.
 *
 * What it proves, in the module's own terms:
 *   · every DAY_STATE is reached, and for the reason the header gives it;
 *   · the no-record branch IS the Admin leave card's answer — `projectAlBooking`, the real function,
 *     compared date for date across months of two patterns and a joiner, never a copy of its rules;
 *   · the winning record is resolved first (manual beats a roster import; the newer copy wins);
 *   · app-only leave is found by its own pass, inside the sheet's dates only, with the year it costs;
 *   · the figures are the app's own (`alPosition`, `entitlementFor`), and an allowance difference
 *     reads the sheet as the clerks write it: carried forward on, a joiner's reduction off;
 *   · "agree" means the FIGURES agree: the gap between the two is the sum of the reasons the card
 *     names, and a gap no reason names still puts the person under "Needs a look";
 *   · the swap question is asked exactly where the Admin leave card asks it;
 *   · who can be checked at all is `leaveRecordability`, and a manager is never a leaver;
 *   · the whole file is ordered and totalled the way the card shows it.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { winnersByDate } from '../override-utils.js';
import { DAY_STATES, NEEDS_A_LOOK, COUNT_KEYS, REMOVAL_VERDICTS, leaveRecordability, comparePerson, compareLeaveFile,
    removalVerdict, TIMED_SHIFT } from '../al-leave-compare.js';
import { projectAlBooking } from '../admin-al-projection.js';
import { alPosition, entitlementFor, entitlementNote } from '../al-entitlement.js';
import { getBaseShift } from '../roster-data.js';
import { isBankHoliday } from '../special-days.js';
import { parseISODate, isSunday } from '../date-format.js';
import { isBeforeMemberStart } from '../override-utils.js';
import { LEAVE_FILE_FORMAT, LEAVE_FILE_VERSION } from '../al-leave-file.js';

const YEAR = 2026;
const FIRST = '2026-01-01';
const LAST = '2027-01-02';
const TODAY = '2026-11-14';

// Invented members, on real patterns
/** @type {any} */ const CEA = { name: 'A. Example', role: 'CEA', rosterType: 'main', currentWeek: 1 };
/** @type {any} */ const CES = { name: 'B. Example', role: 'CES', rosterType: 'ces', currentWeek: 1 };
/** @type {any} */ const DISP = { name: 'C. Example', role: 'Dispatcher', rosterType: 'dispatcher', currentWeek: 1 };
/** The same, with days in lieu the roster clerks credit (`lieuDays`, al-contract.js; owner, 29 Nov 2026). */
/** @type {any} */ const DISP_CREDITED = { ...DISP, name: 'K. Example', lieuDays: { 2026: 2 } };
/** A joiner: midnight local start (roster-data.md), and the joining year's allowance as the clerks give it. */
/** @type {any} */ const JOINER = { name: 'D. Example', role: 'CEA', rosterType: 'main', currentWeek: 2,
    startDate: new Date(2026, 8, 20), proRatedAL: { 2026: 9 } };
/** @type {any} */ const LEAVER = { name: 'E. Example', role: 'CEA', rosterType: 'main', currentWeek: 3, hidden: true };
/** @type {any} */ const MANAGER = { name: 'F. Example', role: 'Management', rosterType: 'main', currentWeek: 1,
    hidden: true, managerOnly: true };

// Dates found from the pattern
const DAY = 86_400_000;
/** @param {string} d @param {number} n */
const plus = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
/** @param {any} m @param {string} d @returns {string} */
const pat = (m, d) => getBaseShift(m, parseISODate(d));
const timed = (/** @type {string} */ s) => /^\d\d:\d\d-\d\d:\d\d$/.test(s);
const resting = (/** @type {string} */ s) => s === 'RD' || s === 'OFF';
const any = () => true;
/** Not a Sunday, not Christmas, not a bank holiday — so neither a Dispatcher's lieu days nor the
 *  Christmas rules wander into a test about something else. */
const ordinary = (/** @type {string} */ d) => !isSunday(d) && !/-12-2[56]$/.test(d) && !isBankHoliday(parseISODate(d));
/**
 * The first ordinary date from `from` whose pattern passes `want`, skipping the dates in `not`.
 * @param {any} m @param {string} from @param {(shift: string) => boolean} want @param {string[]} [not]
 * @returns {string}
 */
function find(m, from, want, not = []) {
    for (let d = from, i = 0; i < 400; d = plus(d, 1), i++) {
        if (ordinary(d) && !not.includes(d) && want(pat(m, d))) return d;
    }
    throw new Error(`no such day for ${m.name} from ${from}`);
}
/** The first Sunday from `from` whose pattern passes `want`. @param {any} m @param {string} from @param {(s: string) => boolean} want */
function findSunday(m, from, want) {
    for (let d = from, i = 0; i < 400; d = plus(d, 1), i++) if (isSunday(d) && want(pat(m, d))) return d;
    throw new Error(`no such Sunday for ${m.name} from ${from}`);
}

// Records and sheet days, shaped as the app and the file shape them
let clock = 1_770_000_000;
/**
 * A Firestore-shaped override. Each is NEWER than the one made before it, unless `extra` says otherwise.
 * @param {any} m @param {string} date @param {string} type @param {string} value @param {Record<string, any>} [extra]
 */
function rec(m, date, type, value, extra = {}) {
    return { memberName: m.name, date, type, value, note: '', source: 'manual', createdAt: { seconds: clock++ }, ...extra };
}
/** @param {any} m @param {string} d @param {Record<string, any>} [extra] */
const AL = (m, d, extra = {}) => rec(m, d, 'annual_leave', 'AL', extra);
/** @param {any} m @param {string} date @param {Record<string, any>} [extra] */
const leave = (m, date, extra = {}) => ({ name: m.name, date, kind: 'leave', foundIn: 'grid', countedBySheet: true, ...extra });
/** @param {any} m @param {string} date */
const tag = (m, date) => ({ name: m.name, date, kind: 'sunday-tag', foundIn: 'grid-tag', countedBySheet: false });
/** @param {any} m @param {string} date */
const sundayCounted = (m, date) => ({ name: m.name, date, kind: 'sunday-counted', foundIn: 'grid', countedBySheet: true });

/**
 * A person's file entry. Its sums are not checked here — al-leave-file.test.mjs owns those.
 * @param {any} m @param {Record<string, number>} [o]
 */
function sheetPerson(m, o = {}) {
    const { allowance = 32, carriedForward = 0, used = 0, columnE = 0, joinerReduction = 0, lump = 0, unexplained = 0, rows = 1 } = o;
    const printed = { carriedForward, allowance, used, columnE, remaining: carriedForward + allowance - used - columnE };
    const grade = m.role === 'CES' ? 'CES' : m.role === 'Dispatcher' ? 'DISP' : 'CEA';
    return {
        name: m.name, grade,
        sheetRows: Array.from({ length: rows }, (_, i) => ({ row: 10 + i, spelt: 'Example . X', grade, used: i === 0,
            ...(i ? { why: 'duplicate-identical' } : {}), printed })),
        columnE: { datedDays: 0, joinerReduction, lump, unexplained },
        corrected: { remaining: o.corrected ?? printed.remaining, because: [] },
    };
}
/** A person the sheet has no totals row for. @param {any} m */
const noRowPerson = m => ({ name: m.name, grade: 'DISP', sheetRows: [], columnE: null, corrected: null });

/**
 * Compare one invented member.
 * @param {any} m @param {any[]} days @param {any[]} [records]
 * @param {{ person?: any, sheet?: Record<string, number>, lastDate?: string, clerksLastSaved?: string|null, todayStr?: string }} [o]
 */
function compare(m, days, records = [], o = {}) {
    return comparePerson({ person: o.person ?? sheetPerson(m, o.sheet), days, member: m, records,
        year: YEAR, todayStr: o.todayStr ?? TODAY, firstDate: FIRST, lastDate: o.lastDate ?? LAST, clerksLastSaved: o.clerksLastSaved ?? null });
}
/** @param {any} res @param {string} date */
const stateOf = (res, date) => res.days.find((/** @type {any} */ d) => d.date === date)?.state;


test('the state lists agree with each other: NEEDS_A_LOOK is part of DAY_STATES, and agreement is not in it', () => {
    for (const s of NEEDS_A_LOOK) assert.ok(DAY_STATES.includes(s), s);
    for (const s of ['match', 'carried', 'sunday']) assert.ok(!NEEDS_A_LOOK.includes(s), s);
    // A day before the start date the sheet counts and the app never can: the figures differ by it.
    assert.ok(NEEDS_A_LOOK.includes('before-start'));
    assert.equal(new Set(DAY_STATES).size, DAY_STATES.length);
    for (const s of DAY_STATES) assert.ok(COUNT_KEYS.includes(s), s);
    assert.deepEqual(COUNT_KEYS.filter(k => !DAY_STATES.includes(k)), ['app-only', 'beyond', 'undated', 'figures']);
});

describe('every state is reached, for the reason the header gives', () => {
    test('not-in-app: nothing recorded, and the pattern has them working — a Spare day is working too', () => {
        const shift = find(CEA, '2026-02-01', timed);
        const spare = find(CEA, '2026-02-01', s => s === 'SPARE');
        const res = compare(CEA, [leave(CEA, shift), leave(CEA, spare)]);
        assert.equal(stateOf(res, shift), 'not-in-app');
        assert.equal(stateOf(res, spare), 'not-in-app');
        assert.equal(res.days[0].app, null);
    });

    test('the swap question is asked of a free day EXACTLY where the Admin leave card asks it (projectAlBooking)', () => {
        // Plain leave on a rest day: Admin asks. Leave its record has already settled — over RDW, a
        // correction, an Other day or a Spare turn on a rest day — Admin never asks, and the first cut
        // did (review, 14 Nov 2026). A correction can sit on a WORKING pattern day, too.
        const [r1, r2, r3, r4, r5] = [0, 1, 2, 3, 4].reduce((/** @type {string[]} */ acc) => [...acc, find(CEA, '2026-02-01', resting, acc)], []);
        const w = find(CEA, '2026-02-01', timed);
        const records = [AL(CEA, r1), AL(CEA, r2, { replacedType: 'rdw' }), AL(CEA, r3, { replacedType: 'correction' }),
            AL(CEA, r4, { replacedType: 'other' }), AL(CEA, r5, { replacedType: 'spare_shift' }), AL(CEA, w, { replacedType: 'correction' })];
        const dates = [r1, r2, r3, r4, r5, w];
        const res = compare(CEA, dates.map(d => leave(CEA, d)), records);
        const winners = winnersByDate(records, CEA.name);
        for (const d of dates) {
            const day = res.days.find((/** @type {any} */ x) => x.date === d);
            assert.equal(day.state, 'free-in-app', d);
            assert.equal(day.swapQuestion, projectAlBooking({ member: CEA, dates: [d], ovByDate: winners }).asked.includes(d), d);
        }
        assert.deepEqual(dates.map(d => res.days.find((/** @type {any} */ x) => x.date === d).swapQuestion), [true, false, false, false, false, false]);
        // Nothing recorded on a rest day is Admin's question too; a working day and a match are not.
        const empty = compare(CEA, [leave(CEA, r1), leave(CEA, w)]);
        assert.deepEqual(empty.days.map((/** @type {any} */ x) => [x.state, x.swapQuestion]), [r1, w].sort().map(d => d === r1 ? ['rest-day', true] : ['not-in-app', false]));
    });

    test('"was it leave?" is asked of a differs day only where the Calendar DRAWS an absence (owner, 29 Nov 2026)', () => {
        // Asked: an absence on a working day, and one on a rest day that took a swapped-in shift (it is drawn).
        const w = find(CEA, '2026-02-01', timed);
        const swappedRest = find(CEA, '2026-02-01', resting);
        // Not asked: a shift, an absence drawn as the rest day, a correction, and an absence on a Sunday.
        const shift = find(CEA, '2026-02-01', timed, [w]);
        const rest = find(CEA, '2026-02-01', resting, [swappedRest]);
        const corrected = find(CEA, '2026-02-01', timed, [w, shift]);
        const sun = findSunday(CEA, '2026-02-01', timed);
        const records = [rec(CEA, w, 'sick', 'SICK'), rec(CEA, swappedRest, 'sick', 'SICK', { replacedType: 'shift' }),
            rec(CEA, shift, 'shift', '10:00-18:00'), rec(CEA, rest, 'sick', 'SICK'), rec(CEA, corrected, 'correction', 'RD'),
            rec(CEA, sun, 'sick', 'SICK')];
        const dates = [w, swappedRest, shift, rest, corrected, sun];
        // A copy the clerks saved after every record here, so each is one the sheet could know of (below).
        const res = compare(CEA, dates.map(d => leave(CEA, d)), records, { clerksLastSaved: '2026-11-06T10:00:00Z' });
        const day = (/** @type {string} */ d) => res.days.find((/** @type {any} */ x) => x.date === d);
        assert.deepEqual(dates.map(d => day(d).state), ['differs', 'differs', 'differs', 'differs', 'differs', 'differs'],
            'every one stays a difference: no new state, chip or count');
        assert.deepEqual(dates.map(d => day(d).absenceQuestion), [true, true, false, false, false, false]);
        for (const d of dates) assert.equal(day(d).absenceQuestion, day(d).drawn.type === 'sick', `${d}: asked exactly where it is drawn`);
        assert.equal(res.counts.differs, dates.length);
        // Never on a day the sheet does not call leave, nor on leave the app already holds.
        const tagged = compare(CEA, [tag(CEA, sun), leave(CEA, w)], [rec(CEA, sun, 'sick', 'SICK'), AL(CEA, w)]);
        assert.deepEqual(tagged.days.map((/** @type {any} */ x) => x.absenceQuestion), [false, false]);
    });

    test('NEWER THAN THE SHEET: a shift or an absence recorded after the clerks saved — or when either time is unknown — is not asked (30 Nov 2026)', () => {
        const SAVED = '2026-11-06T10:00:00Z';
        const AFTER = { seconds: Date.parse(SAVED) / 1000 + 60 };
        const w = find(CEA, '2026-02-01', timed);
        const w2 = find(CEA, '2026-02-01', timed, [w]);
        const days = [leave(CEA, w), leave(CEA, w2)];
        /** @param {any[]} records @param {string|null} clerks */
        const flags = (records, clerks) => compare(CEA, days, records, { clerksLastSaved: clerks }).days
            .map((/** @type {any} */ d) => [d.state, d.absenceQuestion, d.shiftQuestion, d.newerRecord]);
        const older = [rec(CEA, w, 'sick', 'SICK'), rec(CEA, w2, 'shift', '10:00-18:00')];
        assert.deepEqual(flags(older, SAVED), [['differs', true, false, false], ['differs', false, true, false]], 'recorded before the copy: asked');
        const newer = [rec(CEA, w, 'sick', 'SICK', { createdAt: AFTER }), rec(CEA, w2, 'shift', '10:00-18:00', { createdAt: AFTER })];
        assert.deepEqual(flags(newer, SAVED), [['differs', false, false, true], ['differs', false, false, true]],
            'recorded after it: the sheet could not know of it, so it is not asked — and stays a difference');
        const AT = { seconds: Date.parse(SAVED) / 1000 };
        assert.deepEqual(flags([rec(CEA, w, 'sick', 'SICK', { createdAt: AT }), rec(CEA, w2, 'shift', '10:00-18:00', { createdAt: AT })], SAVED),
            [['differs', false, false, true], ['differs', false, false, true]], 'recorded in the very second it was saved: not known to be older');
        assert.deepEqual(flags(older, null), [['differs', false, false, true], ['differs', false, false, true]], 'a copy of unknown age');
        const unstamped = [rec(CEA, w, 'sick', 'SICK', { createdAt: null }), rec(CEA, w2, 'shift', '10:00-18:00', { createdAt: null })];
        assert.deepEqual(flags(unstamped, SAVED), [['differs', false, false, true], ['differs', false, false, true]], 'a record still being written');
        // Never on a day that would not be asked anyway: a correction is neither asked nor "newer".
        assert.deepEqual(flags([rec(CEA, w, 'correction', 'RD', { createdAt: AFTER })], SAVED)[0], ['differs', false, false, false]);
    });

    test('a shift is asked about only with a value firestore.rules would take back on the Undo’s put-back (30 Nov 2026)', () => {
        const SAVED = '2026-11-06T10:00:00Z';
        const w = find(CEA, '2026-02-01', timed);
        const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
        assert.ok(rules.includes(`'${TIMED_SHIFT.source.slice(1, -1)}'`), 'premise: the bound is the overrides create rule’s own');
        for (const [value, asked] of [['06:20-14:20', true], ['23:59-00:00', true], ['24:00-08:00', false], ['06:60-14:00', false], ['6:20-14:20', false]]) {
            const res = compare(CEA, [leave(CEA, w)], [rec(CEA, w, 'shift', String(value))], { clerksLastSaved: SAVED });
            assert.equal(res.days[0].shiftQuestion, asked, `${value}`);
        }
    });

    test('a SWAPPED working day — leave on a rest day carrying replacedType "shift" — is a match, not free', () => {
        const d = find(CEA, '2026-02-01', resting);
        const res = compare(CEA, [leave(CEA, d)], [AL(CEA, d, { replacedType: 'shift' })]);
        assert.equal(stateOf(res, d), 'match');
    });

    test('other-year: a next-January day the sheet charges to THIS year, which the app charges to next', () => {
        const d = find(CEA, `${YEAR + 1}-01-01`, timed);
        assert.ok(d.startsWith(`${YEAR + 1}-01-`), `the case needs a January day, found ${d}`);
        const day = leave(CEA, d, { leaveYear: YEAR });
        assert.equal(stateOf(compare(CEA, [day], [AL(CEA, d)], { lastDate: `${YEAR + 1}-01-31` }), d), 'other-year');
        // …and agreement when the app has moved it back as well.
        assert.equal(stateOf(compare(CEA, [day], [AL(CEA, d, { leaveYear: YEAR })], { lastDate: `${YEAR + 1}-01-31` }), d), 'match');
    });

    test('other-year: a January day the app has moved back to last year, which the sheet charges to its own', () => {
        const d = find(CEA, `${YEAR}-01-02`, timed);
        assert.ok(d.startsWith(`${YEAR}-01-`), `the case needs a January day, found ${d}`);
        const res = compare(CEA, [leave(CEA, d)], [AL(CEA, d, { leaveYear: YEAR - 1 })]);
        assert.equal(stateOf(res, d), 'other-year');
        assert.equal(res.days[0].appYear, YEAR - 1, 'the year the app takes it from travels with the day');
    });

    test('carried: the sheet carries a day forward for each January day the app moves back — explained, and agreeing', () => {
        // AL_WORKBOOK.md §9: the sheet adds the carried days to this year and counts the January days
        // here; the app takes them from last year. Same figure left, so it is NOT a difference to look at.
        const d = find(CEA, `${YEAR}-01-02`, timed);
        const e = find(CEA, `${YEAR}-01-02`, timed, [d]);
        const f = find(CEA, `${YEAR}-01-02`, timed, [d, e]);
        assert.ok([d, e, f].every(x => x.startsWith(`${YEAR}-01-`)), 'the case needs three January days');
        const days = [leave(CEA, d), leave(CEA, e), leave(CEA, f)];
        const moved = [AL(CEA, d, { leaveYear: YEAR - 1 }), AL(CEA, e, { leaveYear: YEAR - 1 }), AL(CEA, f, { leaveYear: YEAR - 1 })];
        const all = compare(CEA, days, moved, { sheet: { carriedForward: 3, used: 3 } });
        assert.deepEqual(all.days.map((/** @type {any} */ x) => x.state), ['carried', 'carried', 'carried']);
        assert.equal(all.carried, 3);
        assert.equal(all.allowanceDiffers, false, 'the carried days come off the sheet’s allowance before it is compared');
        assert.equal(all.figuresGap, 0);
        assert.equal(all.needsALook, false);
        // Only as many as the sheet carries: one forward, three moved — the earliest is carried, two differ.
        const one = compare(CEA, days, moved, { sheet: { carriedForward: 1, used: 3 } });
        assert.deepEqual(one.days.map((/** @type {any} */ x) => x.state), ['carried', 'other-year', 'other-year']);
        assert.equal(one.needsALook, true);
        // And the carry with nothing moved: the sheet allows more, and says so.
        const none = compare(CEA, days, [AL(CEA, d), AL(CEA, e), AL(CEA, f)], { sheet: { carriedForward: 3, used: 3 } });
        assert.deepEqual([none.carried, none.allowanceDiffers], [0, true]);
        // No totals row carries nothing forward, so nothing is explained away for them.
        const noRow = compare(CEA, days, moved, { person: noRowPerson(CEA) });
        assert.deepEqual([noRow.carried, noRow.days.map((/** @type {any} */ x) => x.state)], [0, ['other-year', 'other-year', 'other-year']]);
    });

    test('only a day moved BACK is carried — a next-January day the app leaves on its own year is not', () => {
        // The sheet's carry pays for days the app takes from LAST year. A day the app charges to NEXT
        // year is no part of it, whatever the sheet carries.
        const d = find(CEA, `${YEAR + 1}-01-01`, timed);
        assert.ok(d.startsWith(`${YEAR + 1}-01-`), `the case needs a next-January day, found ${d}`);
        const res = compare(CEA, [leave(CEA, d, { leaveYear: YEAR })], [AL(CEA, d)],
            { sheet: { carriedForward: 1, used: 1 }, lastDate: `${YEAR + 1}-01-31` });
        assert.deepEqual([res.days[0].state, res.days[0].appYear, res.carried], ['other-year', YEAR + 1, 0]);
        assert.equal(res.allowanceDiffers, true, 'the carried day is an allowance difference of its own');
    });

    test('worked: RDW, an Other day or a Spare turn — work, pay evidence, never read as a mere difference', () => {
        const a = find(CEA, '2026-03-01', resting);
        const b = find(CEA, '2026-03-01', timed);
        const c = find(CEA, '2026-03-01', timed, [b]);
        const res = compare(CEA, [leave(CEA, a), leave(CEA, b), leave(CEA, c)],
            [rec(CEA, a, 'rdw', '08:00-16:00'), rec(CEA, b, 'other', 'TRG'), rec(CEA, c, 'spare_shift', 'SPARE')]);
        assert.deepEqual([a, b, c].map(d => stateOf(res, d)), ['worked', 'worked', 'worked']);
    });

    test('before-start: before the start date the app shows and counts NOTHING, whatever is stored there', () => {
        // Every surface suppresses a record dated before the start (calendar-renderer.js, Team Week,
        // the pay suggestions; Admin refuses to save one) — so a stray shift there is not a difference
        // the app shows, and must not be reported as one.
        const a = find(JOINER, '2026-08-01', any);
        const b = find(JOINER, '2026-08-01', any, [a]);
        const c = find(JOINER, '2026-08-01', any, [a, b]);
        for (const d of [a, b, c]) assert.ok(isBeforeMemberStart(JOINER, parseISODate(d)), `${d} is before the start`);
        const after = find(JOINER, '2026-09-21', timed);
        const res = compare(JOINER, [leave(JOINER, a), leave(JOINER, b), leave(JOINER, c), leave(JOINER, after)],
            [AL(JOINER, b), rec(JOINER, c, 'shift', '10:00-18:00')]);
        assert.equal(stateOf(res, a), 'before-start', 'nothing recorded');
        assert.equal(stateOf(res, b), 'before-start', 'leave recorded');
        assert.equal(stateOf(res, c), 'before-start', 'a shift recorded');
        assert.equal(stateOf(res, after), 'not-in-app', 'the control: after the start the day is an ordinary one');
    });

    test('sunday: a tag, or a plain name the sheet counts, with what the app holds and the pattern', () => {
        const s1 = findSunday(CEA, '2026-02-01', any);
        const s2 = findSunday(CEA, plus(s1, 1), any);
        const res = compare(CEA, [tag(CEA, s1), sundayCounted(CEA, s2)], [rec(CEA, s2, 'correction', 'RD')]);
        assert.equal(stateOf(res, s1), 'sunday');
        assert.equal(stateOf(res, s2), 'sunday');
        assert.equal(res.days[0].app, null);
        assert.equal(res.days[0].pattern, pat(CEA, s1));
        assert.deepEqual(res.days[1].app, { type: 'correction', value: 'RD', source: 'manual' });
        assert.deepEqual([res.days[0].kind, res.days[1].kind], ['sunday-tag', 'sunday-counted']);
    });

    test('and between them they reach EVERY state', () => {
        const seen = new Set();
        const w = find(CEA, '2026-04-01', timed);
        const r = find(CEA, '2026-04-01', resting);
        const [x, y, z, v, u] = [timed, timed, timed, resting, timed].reduce((/** @type {string[]} */ acc, want) =>
            [...acc, find(CEA, '2026-05-01', want, acc)], []);
        const j = find(CEA, `${YEAR}-01-02`, timed);
        const s = findSunday(CEA, '2026-04-01', any);
        const res = compare(CEA, [w, r, x, y, z, v, u, j].map(d => leave(CEA, d)).concat([tag(CEA, s)]),
            [AL(CEA, x), rec(CEA, y, 'shift', '10:00-18:00'), rec(CEA, z, 'rdw', '08:00-16:00'), AL(CEA, v), AL(CEA, j, { leaveYear: YEAR - 1 })]);
        for (const d of res.days) seen.add(d.state);
        seen.add(stateOf(compare(JOINER, [leave(JOINER, find(JOINER, '2026-08-01', any))]), find(JOINER, '2026-08-01', any)));
        seen.add(stateOf(compare(CEA, [leave(CEA, j)], [AL(CEA, j, { leaveYear: YEAR - 1 })], { sheet: { carriedForward: 1 } }), j));
        // A whole Spare week of leave: its fifth and sixth days are past the week's four (21 Nov 2026).
        const SPARE_CEA = { name: 'Spare Tester', rosterType: 'main', currentWeek: 1, role: 'CEA' };
        const week = ['2026-02-09', '2026-02-10', '2026-02-11', '2026-02-12', '2026-02-13', '2026-02-14'];
        // The sheet charging all six (its Used), the app four: a gap of exactly the two the rule explains.
        const spared = compare(SPARE_CEA, week.map(d => leave(SPARE_CEA, d)), week.map(d => AL(SPARE_CEA, d)), { sheet: { used: 6 } });
        assert.deepEqual(week.map(d => stateOf(spared, d)), ['match', 'match', 'match', 'match', 'spare-week', 'spare-week'],
            'premise: 9–14 Feb 2026 is the invented member\'s Spare week, and its last two days cost nothing');
        assert.equal(spared.needsALook, false, 'an explained difference, so not one that needs a look');
        assert.equal(spared.figuresGap, -2, 'premise: the sheet\'s balance is two lower');
        const unexplained = compare(SPARE_CEA, week.map(d => leave(SPARE_CEA, d)), week.map(d => AL(SPARE_CEA, d)), { sheet: { used: 7 } });
        assert.equal(unexplained.needsALook, true, 'a gap the rule does not explain still needs a look');
        seen.add('spare-week');
        assert.deepEqual([...seen].sort(), [...DAY_STATES].sort());
    });
});

describe('a Spare week a roster upload partly assigned (owner, 22 Nov 2026)', () => {
    test('its days past the four are the comparison’s own state, assigned or not — the cap follows the week as rostered', () => {
        const SPARE_CEA = { name: 'Spare Tester', rosterType: 'main', currentWeek: 1, role: 'CEA' };
        const week = ['2026-02-09', '2026-02-10', '2026-02-11', '2026-02-12', '2026-02-13', '2026-02-14'];
        // The Friday and Saturday were given named shifts by the upload, then booked off: their leave
        // records `replacedType: 'shift'`. The old rule charged them as shifts, a week of six.
        const recs = week.map((d, i) => AL(SPARE_CEA, d, i >= 4 ? { replacedType: 'shift' } : {}));
        const res = compare(SPARE_CEA, week.map(d => leave(SPARE_CEA, d)), recs, { sheet: { used: 6 } });
        assert.deepEqual(week.map(d => stateOf(res, d)), ['match', 'match', 'match', 'match', 'spare-week', 'spare-week']);
        assert.equal(res.figuresGap, -2, 'the app charges four, as for a week still Spare');
        assert.deepEqual([res.counts.figures, res.needsALook], [0, false], 'a gap the Spare week’s rule explains is no reason to look');
        // Only a day the sheet COUNTED explains it: the same gap with those two days outside its Used is unexplained.
        const uncounted = compare(SPARE_CEA, week.map((d, i) => leave(SPARE_CEA, d, i >= 4 ? { countedBySheet: false } : {})), recs, { sheet: { used: 6 } });
        assert.deepEqual([uncounted.figuresGap, uncounted.counts.figures, uncounted.needsALook], [-2, 1, true]);
    });
});

describe('the no-record branch IS the Admin leave card’s own answer (projectAlBooking)', () => {
    test('date for date across eight months of two patterns and a joiner, with nothing recorded', () => {
        for (const m of [CEA, CES, JOINER]) {
            const dates = [];
            for (let d = '2026-02-01'; d <= '2026-10-31'; d = plus(d, 1)) if (!isSunday(d)) dates.push(d);
            const res = compare(m, dates.map(d => leave(m, d)));
            const tally = /** @type {Record<string, number>} */ ({});
            for (const d of dates) {
                const p = projectAlBooking({ member: m, dates: [d], ovByDate: new Map() });
                const want = p.asked.includes(d) ? 'rest-day'
                    : p.consuming.includes(d) ? 'not-in-app'
                    : isBeforeMemberStart(m, parseISODate(d)) ? 'before-start' : `unexpected (${JSON.stringify(p)})`;
                assert.equal(stateOf(res, d), want, `${m.name} ${d} (${pat(m, d)})`);
                tally[want] = (tally[want] ?? 0) + 1;
            }
            // Not a vacuous agreement: each pattern really has both kinds of day in the window.
            assert.ok(tally['rest-day'] > 10 && tally['not-in-app'] > 10, `${m.name} ${JSON.stringify(tally)}`);
            if (m === JOINER) assert.ok(tally['before-start'] > 50, JSON.stringify(tally));
        }
    });
});

describe('the record that wins the day is resolved first', () => {
    test('a manual record beats a roster import, even when the import is newer and listed last', () => {
        const a = find(CEA, '2026-06-01', timed);
        const b = find(CEA, '2026-06-01', timed, [a]);
        const res = compare(CEA, [leave(CEA, a), leave(CEA, b)], [
            AL(CEA, a), rec(CEA, a, 'shift', '10:00-18:00', { source: 'roster_import' }),
            rec(CEA, b, 'shift', '10:00-18:00'), AL(CEA, b, { source: 'roster_import' }),
        ]);
        assert.equal(stateOf(res, a), 'match', 'manual leave over a newer imported shift');
        assert.equal(stateOf(res, b), 'differs', 'a manual shift over newer imported leave');
    });

    test('an orphaned leave copy beside a NEWER shift loses, whichever order the records arrive in', () => {
        const d = find(CEA, '2026-06-01', timed);
        const older = AL(CEA, d);
        const newer = rec(CEA, d, 'shift', '10:00-18:00');
        for (const records of [[older, newer], [newer, older]]) {
            assert.equal(stateOf(compare(CEA, [leave(CEA, d)], records), d), 'differs');
        }
    });

    test('another member’s records are no part of this member’s day, nor of their figures', () => {
        const d = find(CEA, '2026-06-01', timed);
        const res = compare(CEA, [leave(CEA, d)], [AL(CES, d), AL(CES, plus(d, 1))]);
        assert.equal(stateOf(res, d), 'not-in-app');
        assert.deepEqual(res.app, { ...alPosition({ overrides: [], member: CEA, year: YEAR, todayStr: TODAY }), note: null });
        assert.deepEqual(res.appOnly, []);
    });

    test('winnersByDate keeps one record per date, for the named member, and skips what is not a record', () => {
        const d = find(CEA, '2026-06-01', timed);
        const mine = AL(CEA, d);
        const w = winnersByDate(/** @type {any} */ ([null, { memberName: CEA.name }, AL(CES, d), mine]), CEA.name);
        assert.deepEqual([...w.keys()], [d]);
        assert.equal(w.get(d), mine);
        assert.equal(winnersByDate(/** @type {any} */ (undefined), CEA.name).size, 0);
    });
});

describe('app-only leave: its own pass, inside the sheet’s dates only', () => {
    test('leave the sheet lacks is listed, with the year whose allowance it costs — or none', () => {
        const onSheet = find(CEA, '2026-07-01', timed);
        const working = find(CEA, '2026-07-01', timed, [onSheet]);
        const rest = find(CEA, '2026-07-01', resting);
        const movedBack = find(CEA, `${YEAR}-01-02`, timed);
        const beaten = find(CEA, '2026-07-01', timed, [onSheet, working]);
        const res = compare(CEA, [leave(CEA, onSheet)], [
            AL(CEA, onSheet), AL(CEA, working), AL(CEA, rest), AL(CEA, movedBack, { leaveYear: YEAR - 1 }),
            AL(CEA, beaten), rec(CEA, beaten, 'shift', '10:00-18:00'),
            AL(CEA, `${YEAR - 1}-12-31`), AL(CEA, `${YEAR + 1}-01-04`),
        ]);
        assert.deepEqual(res.appOnly.map((/** @type {any} */ a) => ({ date: a.date, chargedTo: a.chargedTo, source: a.source })), [
            { date: movedBack, chargedTo: YEAR - 1, source: 'manual' },   // it comes out of LAST year's allowance
            ...[{ date: working, chargedTo: YEAR, source: 'manual' }, { date: rest, chargedTo: null, source: 'manual' }]
                .sort((p, q) => p.date.localeCompare(q.date)),
        ]);
        // Each carries every leave record of the day — what a Save would delete — and no clerks' stamp
        // was given, so none may be removed (the removal tests, below).
        for (const a of res.appOnly) {
            assert.ok(a.rows.length >= 1 && a.rows.every((/** @type {any} */ r) => r.date === a.date && r.type === 'annual_leave'));
            assert.equal(a.removal, 'newer');
        }
        assert.equal(stateOf(res, onSheet), 'match');
        assert.equal(res.counts['app-only'], 3);
    });

    test('the sheet’s first and last dates are themselves inside it', () => {
        const d1 = find(CEA, '2026-03-02', timed), d2 = find(CEA, '2026-03-09', timed, [d1]);
        const res = comparePerson({ person: sheetPerson(CEA), days: [], member: CEA, records: [AL(CEA, d1), AL(CEA, d2)],
            year: YEAR, todayStr: TODAY, firstDate: d1, lastDate: d2 });
        assert.deepEqual(res.appOnly.map((/** @type {any} */ a) => a.date), [d1, d2]);
    });

    test('next January inside the sheet: a day charged to this year is listed; one left on its own year is next year’s', () => {
        const d1 = find(CEA, `${YEAR + 1}-01-02`, timed);
        const d2 = find(CEA, `${YEAR + 1}-01-02`, timed, [d1]);
        assert.ok(d2.startsWith(`${YEAR + 1}-01-`), `the case needs January days, found ${d1}, ${d2}`);
        const res = compare(CEA, [], [AL(CEA, d1, { leaveYear: YEAR }), AL(CEA, d2)], { lastDate: `${YEAR + 1}-01-31` });
        assert.deepEqual(res.appOnly.map((/** @type {any} */ a) => [a.date, a.chargedTo]), [[d1, YEAR]]);
        // Left on its own year it is next year's leave, for next year's sheet: no difference here, and
        // no reason to look — it put everybody who booked January in December under "Needs a look"
        // (review, 15 Nov 2026).
        const own = compare(CEA, [], [AL(CEA, d2)], { lastDate: `${YEAR + 1}-01-31` });
        assert.deepEqual(own.appOnly, []);
        assert.equal(own.needsALook, false);
        // And with the sheet's own last date, neither is inside it.
        assert.deepEqual(compare(CEA, [], [AL(CEA, d1, { leaveYear: YEAR })]).appOnly, []);
    });

    test('a record no surface shows is not app-only leave: on a Sunday, or before the start date', () => {
        const sun = findSunday(CEA, '2026-07-01', any);
        const sunday = compare(CEA, [], [AL(CEA, sun)]);
        assert.deepEqual(sunday.appOnly, []);
        assert.equal(sunday.needsALook, false);
        const early = find(JOINER, '2026-08-01', any);
        assert.ok(isBeforeMemberStart(JOINER, parseISODate(early)), `premise: ${early} is before the start`);
        assert.deepEqual(compare(JOINER, [], [AL(JOINER, early)]).appOnly, []);
        // A weekday rest day IS drawn (leave that costs nothing), so it stays a difference to look at.
        const rest = find(CEA, '2026-07-01', resting);
        assert.deepEqual(compare(CEA, [], [AL(CEA, rest)]).appOnly.map((/** @type {any} */ a) => [a.date, a.chargedTo]), [[rest, null]]);
    });

    test('nor is leave on Christmas Day or Boxing Day: the sheet marks both Closed, and neither side counts it', () => {
        // A stored record there was listed, while the same leave shown from the pattern was not.
        const xmas = [`${YEAR}-12-25`, `${YEAR}-12-26`];
        const res = compare(CEA, [], xmas.map(d => AL(CEA, d)));
        assert.deepEqual(res.appOnly, []);
        assert.equal(res.needsALook, false);
        assert.equal(res.app.taken + res.app.booked, 0, 'premise: the app counts neither day');
    });

    test('…in ANY year: a 2025 sheet never offers 25 or 26 December 2025 for removal — no leave file can hold either day (30 Nov 2026)', () => {
        const xmas = ['2025-12-25', '2025-12-26'];
        const res = comparePerson({ person: sheetPerson(CEA), days: [], member: CEA, records: xmas.map(d => AL(CEA, d)),
            year: 2025, todayStr: '2026-01-10', firstDate: '2025-01-01', lastDate: '2026-01-02', clerksLastSaved: '2026-01-05T10:00:00Z' });
        assert.deepEqual(res.appOnly, [], 'neither listed, so neither is offered for removal');
    });

    test('app-only leave alone is enough for somebody to look', () => {
        const d = find(CEA, '2026-07-01', timed);
        const e = find(CEA, '2026-07-01', timed, [d]);
        const res = compare(CEA, [leave(CEA, d)], [AL(CEA, d), AL(CEA, e)]);
        assert.equal(stateOf(res, d), 'match');
        assert.equal(res.needsALook, true);
        // (The sheet's Used counts its one grid day, as a real sheet's must, so its figure agrees.)
        assert.equal(compare(CEA, [leave(CEA, d)], [AL(CEA, d)], { sheet: { used: 1 } }).needsALook, false);
    });
});

describe('app-only leave: whether a Save may remove it (owner, 29 Nov 2026)', () => {
    // The clerks saved their copy AFTER every record `rec` makes (its clock runs from Feb 2026), so a
    // record is "newer" only where a test says so. TODAY is a Saturday: its week began on 8 November.
    const SAVED = '2026-11-06T10:00:00Z';
    const AFTER = { seconds: Date.parse(SAVED) / 1000 + 60 };
    const PAST = find(CEA, '2026-07-01', timed);
    const PAST2 = find(CEA, '2026-07-01', timed, [PAST]);
    const THIS_WEEK = find(CEA, '2026-11-08', timed);
    const LATER = find(CEA, '2026-11-20', timed);
    /** @param {any[]} records @param {Record<string, any>} [o] */
    const verdicts = (records, o = {}) => compare(CEA, [], records, { clerksLastSaved: SAVED, ...o }).appOnly
        .map((/** @type {any} */ a) => [a.date, a.removal]);

    test('the verdicts, in the order the header gives them', () => {
        assert.deepEqual([...REMOVAL_VERDICTS], ['newer', 'other-year', 'no-totals', 'undated', 'roster-week', 'replaced', 'remove']);
        assert.ok(THIS_WEEK >= '2026-11-08' && THIS_WEEK < '2026-11-15', `the case needs a day in TODAY’s week, found ${THIS_WEEK}`);
    });

    test('old leave the sheet lacks is removed — on a past day and a booked future one alike', () => {
        assert.deepEqual(verdicts([AL(CEA, PAST), AL(CEA, LATER)]), [[PAST, 'remove'], [LATER, 'remove']]);
    });

    test('newer: written after the clerks saved — or with either time unknown — is kept', () => {
        assert.deepEqual(verdicts([AL(CEA, PAST, { createdAt: AFTER })]), [[PAST, 'newer']]);
        assert.deepEqual(verdicts([AL(CEA, PAST, { createdAt: null })]), [[PAST, 'newer']], 'a record still being written');
        assert.deepEqual(verdicts([AL(CEA, PAST, { createdAt: { seconds: Date.parse(SAVED) / 1000 } })]), [[PAST, 'newer']],
            'written in the very second the copy was saved: not known to be older, so kept');
        assert.deepEqual(verdicts([AL(CEA, PAST)], { clerksLastSaved: null }), [[PAST, 'newer']], 'a copy of unknown age');
        // One newer record of the day keeps the whole day: the removal would delete it too.
        assert.deepEqual(verdicts([AL(CEA, PAST, { source: 'roster_import', id: 'w' }), AL(CEA, PAST, { createdAt: AFTER })]),
            [[PAST, 'newer']]);
    });

    test('replaced: leave over a swapped or changed day is asked about — even an old one', () => {
        assert.deepEqual(verdicts([AL(CEA, PAST, { replacedType: 'shift' })]), [[PAST, 'replaced']]);
    });

    // Review, 30 Nov 2026: `replaced` is the one verdict an answer can override, so a reason that keeps a day
    // whatever is answered must win over it — through the comparison, not only `removalVerdict` alone.
    test('replaced never overrides a reason that keeps the day: another year, a roster week not yet worked', () => {
        const jan = find(CEA, `${YEAR}-01-02`, timed);
        assert.deepEqual(verdicts([AL(CEA, jan, { leaveYear: YEAR - 1, replacedType: 'shift' })]), [[jan, 'other-year']]);
        assert.deepEqual(verdicts([AL(CEA, THIS_WEEK, { source: 'roster_import', replacedType: 'shift' })]), [[THIS_WEEK, 'roster-week']]);
    });

    test('other-year: leave another year’s sheet should judge is kept; one charged to THIS year on purpose is not', () => {
        const jan = find(CEA, `${YEAR}-01-02`, timed);
        assert.deepEqual(verdicts([AL(CEA, jan, { leaveYear: YEAR - 1 })]), [[jan, 'other-year']]);
        const nextJan = find(CEA, `${YEAR + 1}-01-02`, timed);
        assert.ok(nextJan.startsWith(`${YEAR + 1}-01-`), `the case needs a next-January day, found ${nextJan}`);
        assert.deepEqual(verdicts([AL(CEA, nextJan, { leaveYear: YEAR })], { lastDate: `${YEAR + 1}-01-31` }), [[nextJan, 'remove']],
            'inside the sheet’s dates and charged to its year, so the sheet is the one to judge it');
    });

    test('roster-week: the roster upload’s leave is removed in a week already worked, flagged in this week or later', () => {
        const roster = { source: 'roster_import' };
        assert.deepEqual(verdicts([AL(CEA, PAST, roster), AL(CEA, THIS_WEEK, roster), AL(CEA, LATER, roster)]),
            [[PAST, 'remove'], [THIS_WEEK, 'roster-week'], [LATER, 'roster-week']]);
        assert.deepEqual(verdicts([AL(CEA, LATER)]), [[LATER, 'remove']], 'a manual record in a week to come is the sheet’s to judge');
        // A week runs SUNDAY to Saturday: checked on the Sunday after, the week just gone has been worked.
        assert.ok(isSunday('2026-11-15'), 'premise: the day after TODAY’s week is a Sunday');
        assert.deepEqual(verdicts([AL(CEA, THIS_WEEK, roster)], { todayStr: '2026-11-15' }), [[THIS_WEEK, 'remove']]);
        assert.deepEqual(verdicts([AL(CEA, THIS_WEEK, roster)], { todayStr: '2026-11-13' }), [[THIS_WEEK, 'roster-week']], 'CONTROL: the Friday of that week');
    });

    test('undated: a person with over-quota days the sheet gives no dates keeps every app-only day', () => {
        assert.deepEqual(verdicts([AL(CEA, PAST), AL(CEA, PAST2)], { sheet: { lump: 1 } }), [[PAST, 'undated'], [PAST2, 'undated']].sort());
        assert.deepEqual(verdicts([AL(CEA, PAST)], { sheet: { unexplained: 2 } }), [[PAST, 'undated']]);
    });

    test('no-totals: a person with grid days and no totals row keeps every app-only day (AL_WORKBOOK.md §8 defect 10)', () => {
        // No row, so no column E: the sheet has nowhere to record their leave over the depot quota.
        assert.deepEqual(verdicts([AL(CEA, PAST), AL(CEA, PAST2)], { person: noRowPerson(CEA) }),
            [[PAST, 'no-totals'], [PAST2, 'no-totals']].sort());
        // And in a roster upload's week not yet worked: the day is kept whatever the week does, so it says so, and
        // never promises a removal its week's end would not bring (review, 30 Nov 2026).
        assert.deepEqual(verdicts([AL(CEA, LATER, { source: 'roster_import' })], { person: noRowPerson(CEA) }), [[LATER, 'no-totals']]);
    });

    // Review, 30 Nov 2026: `roster-week` said "It is removed once the week has been worked", but it was asked ahead of
    // `no-totals` and `undated`, so after the week such a day was KEPT — and one the import wrote over a rest day
    // (`replacedType: 'shift'`, roster-import-save.js) became `replaced`, a question. A week not yet worked now says
    // what its day WILL be once the week is over (`afterWeek`), and comes after every reason that keeps a day for good.
    test('roster-week: only a day its week’s end would leave removable, and it says which way — removed, or asked', () => {
        const roster = { source: 'roster_import' };
        const overRest = { source: 'roster_import', replacedType: 'shift' };
        const afterWeek = (/** @type {any[]} */ records, o = {}) => compare(CEA, [], records, { clerksLastSaved: SAVED, ...o }).appOnly
            .map((/** @type {any} */ a) => [a.date, a.removal, a.afterWeek]);
        assert.deepEqual(afterWeek([AL(CEA, LATER, roster)]), [[LATER, 'roster-week', 'remove']]);
        assert.deepEqual(afterWeek([AL(CEA, LATER, overRest)]), [[LATER, 'roster-week', 'replaced']]);
        assert.deepEqual(afterWeek([AL(CEA, LATER, roster)], { sheet: { lump: 1 } }), [[LATER, 'undated', null]]);
        assert.deepEqual(afterWeek([AL(CEA, LATER, overRest)], { person: noRowPerson(CEA) }), [[LATER, 'no-totals', null]]);
        assert.deepEqual(afterWeek([AL(CEA, PAST, roster)]), [[PAST, 'remove', null]], 'a week already worked carries no forecast');
        // The forecast is the verdict itself, once the week is over: the same records, checked the week after.
        const weekAfter = plus(LATER, 7);
        for (const extra of [roster, overRest]) {
            const [[, now, then]] = afterWeek([AL(CEA, LATER, { ...extra, id: 'same' })]);
            const [[, later]] = afterWeek([AL(CEA, LATER, { ...extra, id: 'same' })], { todayStr: weekAfter });
            assert.equal(now, 'roster-week');
            assert.equal(later, then, `the week over, ${JSON.stringify(extra)} is what the forecast said`);
        }
    });

    test('a removal carries EVERY leave record of the day, and nothing else of it', () => {
        // …nothing else: not the roster upload's shift the leave was recorded over (a copy that lost the day to the
        // manual leave), and not a colleague's leave on the same date — a Save deletes exactly these rows.
        const res = compare(CEA, [], [AL(CEA, PAST, { id: 'manual' }), AL(CEA, PAST, { source: 'roster_import', id: 'week' }),
            AL(CEA, PAST2, { id: 'other day' }), rec(CEA, PAST, 'shift', '06:00-14:00', { source: 'roster_import', id: 'shift copy' }),
            AL(CES, PAST, { id: 'a colleague’s' })], { clerksLastSaved: SAVED });
        const day = res.appOnly.find((/** @type {any} */ a) => a.date === PAST);
        assert.equal(day.removal, 'remove', 'premise: the day is one a Save removes');
        assert.deepEqual(day.rows.map((/** @type {any} */ r) => r.id).sort(), ['manual', 'week']);
    });

    test('removalVerdict: the first answer that applies wins', () => {
        const base = { date: PAST, year: YEAR, clerksMs: Date.parse(SAVED), undated: 1, weekStart: '2026-11-08' };
        const old = { createdAt: { seconds: 1 }, source: 'roster_import', replacedType: 'shift', leaveYear: YEAR - 1 };
        // `old` carries every reason at once, so each line takes one away and the next reason answers.
        assert.equal(removalVerdict({ ...base, rows: [{ ...old, createdAt: AFTER }] }), 'newer');
        assert.equal(removalVerdict({ ...base, rows: [old] }), 'other-year');
        assert.equal(removalVerdict({ ...base, date: '2026-11-20', noTotals: true, rows: [{ ...old, leaveYear: null }] }), 'no-totals');
        assert.equal(removalVerdict({ ...base, date: '2026-11-20', rows: [{ ...old, leaveYear: null }] }), 'undated');
        assert.equal(removalVerdict({ ...base, date: '2026-11-20', undated: 0, rows: [{ ...old, leaveYear: null }] }), 'roster-week');
        // The one verdict an answer can override comes after every one that keeps a day whatever is answered
        // (review, 30 Nov 2026): second, it offered to remove leave the sheet could never have held.
        assert.equal(removalVerdict({ ...base, undated: 0, rows: [{ ...old, leaveYear: null }] }), 'replaced');
        assert.equal(removalVerdict({ ...base, undated: 0, rows: [{ ...old, replacedType: null, leaveYear: null }] }), 'remove');
        // A removal takes EVERY leave record of the day (`removeFor`), so ONE record with a reason to keep it keeps the
        // day, whatever a plain copy beside it says (break-it report, 25 Dec 2026: asked of all the rows, nothing failed).
        const plain = { createdAt: { seconds: 1 }, source: 'manual', replacedType: null, leaveYear: null };
        for (const [reason, verdict, date] of /** @type {[Record<string, any>, string, string][]} */ ([
            [{ leaveYear: YEAR - 1 }, 'other-year', PAST], [{ source: 'roster_import' }, 'roster-week', '2026-11-20'], [{ replacedType: 'shift' }, 'replaced', PAST],
        ])) {
            assert.equal(removalVerdict({ ...base, date, undated: 0, rows: [plain, { ...plain, ...reason }] }), verdict);
            assert.equal(removalVerdict({ ...base, date, undated: 0, rows: [plain, plain] }), 'remove', 'CONTROL: two plain copies go');
        }
    });
});

describe('the figures are the app’s own', () => {
    test('`app` is alPosition over the member’s own records', () => {
        const a = find(CEA, '2026-03-01', timed);
        const b = find(CEA, '2026-11-20', timed);
        const own = [AL(CEA, a), AL(CEA, b), rec(CEA, plus(a, 1), 'sick', 'SICK')];
        const res = compare(CEA, [leave(CEA, a)], [...own, AL(CES, a)]);
        assert.deepEqual(res.app, { ...alPosition({ overrides: own, member: CEA, year: YEAR, todayStr: TODAY }),
                                    note: entitlementNote({ member: CEA, year: YEAR, overrides: own }) });
        assert.deepEqual([res.app.taken, res.app.booked], [1, 1]);
        // A Dispatcher's figure carries the app's own breakdown — the words Admin's banner uses: none for
        // the plain 22, and the clerks' days in lieu where the row carries them.
        assert.equal(compare(DISP, []).app.note, null);
        assert.equal(compare(DISP_CREDITED, []).app.note, entitlementNote({ member: DISP_CREDITED, year: YEAR, overrides: [] }));
        assert.match(String(compare(DISP_CREDITED, []).app.note), /days in lieu for bank holidays worked/);
    });

    test('an allowance difference reads the sheet as the clerks write it: carried forward on, a joiner’s reduction off', () => {
        assert.equal(entitlementFor(CEA, YEAR), 32);
        assert.equal(compare(CEA, []).allowanceDiffers, false);
        const carriedOnly = compare(CEA, [], [], { sheet: { carriedForward: 2 } });
        assert.equal(carriedOnly.allowanceDiffers, true);
        assert.equal(carriedOnly.allowanceSet, null, 'a carry is no contract figure: the two agree on 32, so there is none to set');
        // A joiner the clerks pro-rate in column E: 32 printed, 23 off, 9 — the app's own joining figure.
        assert.equal(entitlementFor(JOINER, YEAR), 9);
        assert.equal(compare(JOINER, [], [], { sheet: { allowance: 32, columnE: 23, joinerReduction: 23 } }).allowanceDiffers, false);
        assert.equal(compare(JOINER, [], [], { sheet: { allowance: 32 } }).allowanceDiffers, true);
        // A Dispatcher's allowance is the sheet's (owner, 29 Nov 2026): 22, or 22 and the clerks' days in
        // lieu — so a line that works bank holidays agrees with a 22, and a credited row with its 24.
        assert.equal(entitlementFor(DISP, YEAR), 22, 'bank holidays worked add nothing the app counts');
        assert.equal(compare(DISP, [], [], { sheet: { allowance: 22 } }).allowanceDiffers, false);
        assert.equal(compare(DISP_CREDITED, [], [], { sheet: { allowance: 24 } }).allowanceDiffers, false);
        assert.equal(compare(DISP, [], [], { sheet: { allowance: 24 } }).allowanceDiffers, true, 'days the row does not carry yet');
        // No totals row: no sheet figures, so nothing to differ.
        const noRow = compare(DISP, [], [], { person: noRowPerson(DISP) });
        assert.equal(noRow.sheet, null);
        assert.equal(noRow.allowanceDiffers, false);
        // …and nothing invented in their place: no gap, no undated day, no reason to look.
        assert.deepEqual([noRow.figuresGap, noRow.counts.undated, noRow.counts.figures, noRow.needsALook], [0, 0, 0, false]);
    });

    test('a figure that differs is offered with WHY, in the sheet’s own parts — and never one the rules would refuse', () => {
        const set = (/** @type {any} */ m, /** @type {Record<string, number>} */ sheet, year = YEAR) => comparePerson({ person: sheetPerson(m, sheet), days: [],
            member: m, records: [], year, todayStr: TODAY, firstDate: `${year}-01-01`, lastDate: `${year + 1}-01-02` }).allowanceSet;
        // Days in lieu are a Dispatcher's, and only above the grade's 22: a CEA's higher figure, and a Dispatcher's
        // lower one, are simply another figure — with no days in lieu counted from the gap.
        assert.deepEqual(set(DISP, { allowance: 24 }), { year: YEAR, sheet: 24, app: 22, stored: null, reason: 'lieu', lieu: 2, blocked: null });
        assert.deepEqual(set(CEA, { allowance: 33 }), { year: YEAR, sheet: 33, app: 32, stored: null, reason: 'other', lieu: 0, blocked: null });
        assert.deepEqual(set(DISP, { allowance: 20 }), { year: YEAR, sheet: 20, app: 22, stored: null, reason: 'other', lieu: 0, blocked: null });
        // A joiner's reduction is the reason wherever the sheet has one, a Dispatcher's included.
        const joiner = { ...DISP, name: 'L. Example', startDate: new Date(2026, 5, 1), proRatedAL: { 2026: 12 } };
        assert.deepEqual(set(joiner, { allowance: 30, columnE: 5, joinerReduction: 5 }),
            { year: YEAR, sheet: 25, app: 12, stored: null, reason: 'joiner', lieu: 0, blocked: null });
        assert.equal(set(CEA, { allowance: 32, columnE: 1, joinerReduction: 1 })?.reason, 'joiner', 'a reduction of ONE day is one too');
        // A credited Dispatcher's row back at the grade's 22 has lost its days in lieu: another figure, not days in lieu.
        assert.deepEqual(set(DISP_CREDITED, { allowance: 22 }), { year: YEAR, sheet: 22, app: 24, stored: null, reason: 'other', lieu: 0, blocked: null });
        // The figures firestore.rules would refuse are shown and never offered: under 0, over the most, a year outside.
        assert.equal(set(CEA, { allowance: 60 })?.blocked, null, 'CONTROL: the most the rules take');
        assert.equal(set(CEA, { allowance: 61 })?.blocked, 'range');
        assert.deepEqual([set(CEA, { allowance: 5, columnE: 6, joinerReduction: 6 })?.sheet, set(CEA, { allowance: 5, columnE: 6, joinerReduction: 6 })?.blocked], [-1, 'range']);
        assert.equal(set(CEA, { allowance: 30 }, 2025)?.blocked, null, 'CONTROL: the first year a figure may be stored for');
        assert.equal(set(CEA, { allowance: 30 }, 2024)?.blocked, 'range');
        assert.equal(set(CEA, { allowance: 30 }, 2035)?.blocked, null, 'CONTROL: the last');
        assert.equal(set(CEA, { allowance: 30 }, 2036)?.blocked, 'range');
    });

    test('the sheet’s own figures travel, with the corrected remaining and the undated days', () => {
        const res = compare(CEA, [], [], { sheet: { used: 20, columnE: 3, lump: 1, unexplained: 2, corrected: 8, rows: 2 } });
        assert.deepEqual(res.sheet, { allowance: 32, carriedForward: 0, used: 20, columnE: 3, remaining: 9, corrected: 8,
                                      undated: 3, joinerReduction: 0, countedTwice: 0, typedUsed: null, doubleSlots: [] });
        assert.equal(res.otherRows, 1);
        assert.deepEqual(res.otherCarry, [], 'a second row with the same figures says nothing more');
        assert.equal(compare(CEA, [], []).otherRows, 0, 'and a person on one row has no other');
    });

    test('the owner’s rulings on the USED row travel to the card’s words — a ruling on another row does not', () => {
        const person = sheetPerson(CEA, { used: 6, rows: 2 });
        person.rulings = [
            { kind: 'typed-used', key: 'CEA|example . x', spelt: 'Example . X', row: 10, typed: 6, counted: 4 },
            { kind: 'double-slot', key: 'CEA|example . x|2026-03-04', spelt: 'Example . X', row: 10, date: '2026-03-04' },
            { kind: 'double-slot', key: 'CEA|example . x|2026-03-03', spelt: 'Example . X', row: 10, date: '2026-03-03' },
            { kind: 'double-slot', key: 'CEA|example . x|2026-03-05', spelt: 'Example . X', row: 11, date: '2026-03-05' },
        ];
        const res = compare(CEA, [], [], { person });
        assert.deepEqual([res.sheet?.typedUsed, res.sheet?.doubleSlots], [{ typed: 6, counted: 4 }, ['2026-03-03', '2026-03-04']]);
    });

    test('another row carrying a different number of days forward is passed on, never resolved (review, 15 Nov 2026)', () => {
        const person = sheetPerson(CEA, { rows: 2 });
        person.sheetRows[1] = { ...person.sheetRows[1], why: 'duplicate-stale', printed: { ...person.sheetRows[1].printed, carriedForward: 2 } };
        const res = compare(CEA, [], [], { person });
        assert.deepEqual(res.otherCarry, [2]);
        assert.equal(res.sheet?.carriedForward, 0, 'the row with their days is still the one used');
    });

    test('needsALook: every state that wants a look sets it on its own; agreement and a Sunday do not', () => {
        const w = find(CEA, '2026-09-01', timed);
        const r = find(CEA, '2026-09-01', resting);
        const j = find(CEA, `${YEAR}-01-02`, timed);
        const s = findSunday(CEA, '2026-09-01', any);
        const cases = /** @type {Array<[string, any]>} */ ([
            ['not-in-app', compare(CEA, [leave(CEA, w)])],
            ['rest-day', compare(CEA, [leave(CEA, r)])],
            ['free-in-app', compare(CEA, [leave(CEA, r)], [AL(CEA, r)])],
            ['other-year', compare(CEA, [leave(CEA, j)], [AL(CEA, j, { leaveYear: YEAR - 1 })])],
            ['differs', compare(CEA, [leave(CEA, w)], [rec(CEA, w, 'sick', 'SICK')])],
            ['worked', compare(CEA, [leave(CEA, w)], [rec(CEA, w, 'other', 'TRG')])],
            // The joiner's sheet allowance is their joining figure, so the allowances agree and only the day speaks.
            ['before-start', compare(JOINER, [leave(JOINER, find(JOINER, '2026-08-01', any))], [], { sheet: { allowance: 9 } })],
        ]);
        for (const [state, res] of cases) {
            assert.equal(res.days[0].state, state);
            assert.equal(res.counts[state], 1, state);
            assert.equal(res.needsALook, true, state);
        }
        assert.deepEqual(cases.map(([s]) => s).sort(), [...NEEDS_A_LOOK].sort());
        assert.equal(compare(CEA, [leave(CEA, w)], [AL(CEA, w)], { sheet: { used: 1 } }).needsALook, false, 'match');
        assert.equal(compare(CEA, [tag(CEA, s)]).needsALook, false, 'sunday');
    });
});

describe('"agree" means the figures agree', () => {
    /**
     * The gap between the sheet's corrected figure and the app's, from the reasons the card names —
     * the module header's claim, in arithmetic. Every leave day on the sheet the app does not count
     * against this year is one of NEEDS_A_LOOK (or carried, which comes off the allowance instead).
     * @param {any} res
     */
    const fromReasons = res => {
        const s = res.sheet;
        const look = NEEDS_A_LOOK.reduce((n, k) => n + res.counts[k], 0);
        return (s.carriedForward - res.carried + s.allowance - s.joinerReduction - res.app.entitlement)
            - s.undated - look + res.appOnly.filter((/** @type {any} */ a) => a.chargedTo === YEAR).length + res.beyond.length;
    };
    /** A sheet whose figures follow from its days, as a real one's must (al-leave-file.js `personSums`). */
    const consistent = (/** @type {any} */ m, /** @type {any[]} */ days, /** @type {Record<string, number>} */ o = {}) => {
        const grid = days.filter(d => d.foundIn === 'grid').length;
        const sundays = days.filter(d => d.kind === 'sunday-counted').length;
        const { allowance = 32, carriedForward = 0, lump = 0, unexplained = 0, joinerReduction = 0 } = o;
        const columnE = lump + unexplained + joinerReduction;
        // The corrected figure gives back a Sunday the sheet counts (`personSums`).
        const corrected = carriedForward + allowance - grid - columnE + sundays;
        return sheetPerson(m, { allowance, carriedForward, used: grid, columnE, lump, unexplained, joinerReduction, corrected });
    };

    test('undated over-quota days alone put somebody under "Needs a look" — the sheet leaves fewer days than the app', () => {
        // The first cut filed this person under "Agree with the app" with "Sheet: 27 left · App: 29 left"
        // on the same closed row (review, 14 Nov 2026). AL_WORKBOOK.md §0: over-quota days are real leave.
        const res = compare(CEA, [], [], { sheet: { columnE: 2, unexplained: 2 } });
        assert.equal(res.counts.undated, 2);
        assert.equal(res.figuresGap, -2);
        assert.equal(res.needsALook, true);
        assert.equal(res.counts.figures, 0, 'a named reason, so no fallback');
    });

    test('a January day after the sheet ends, taken from this year in the app, is listed and needs a look', () => {
        // The leave-year panel offers next January now; the sheet stops on its last date (here 2 Jan),
        // and alPosition counts the day against this year — so the two figures part by it.
        const d = find(CEA, `${YEAR + 1}-01-04`, timed);
        assert.ok(d.startsWith(`${YEAR + 1}-01-`) && d > LAST, `the case needs a January day after the sheet ends, found ${d}`);
        const res = compare(CEA, [], [AL(CEA, d, { leaveYear: YEAR })]);
        assert.deepEqual(res.beyond, [d]);
        assert.deepEqual(res.appOnly, [], 'it is outside the sheet’s dates, so not app-only');
        assert.equal(res.counts.beyond, 1);
        assert.equal(res.figuresGap, 1);
        assert.equal(res.needsALook, true);
        assert.equal(res.counts.figures, 0, 'a named reason — not "figures differ, nothing shows why"');
        // Left on its own year, it costs this year nothing, and is not listed.
        assert.deepEqual(compare(CEA, [], [AL(CEA, d)]).beyond, []);
        // The sheet's LAST date is still on the sheet: a day there that agrees is not also listed as past its end.
        const onLast = compare(CEA, [leave(CEA, d)], [AL(CEA, d, { leaveYear: YEAR })], { lastDate: d, sheet: { used: 1 } });
        assert.deepEqual(onLast.beyond, [], 'the last date itself is not after it');
        assert.deepEqual([onLast.figuresGap, onLast.needsALook], [0, false]);
    });

    test('ONE of any reason is a reason: a single app-only day, a single undated day, an allowance alone — never the fallback', () => {
        // Each of these used to be caught only by the safety net below when there was exactly one of it, so a
        // threshold of "more than one" read as "figures differ, nothing shows why" over a reason the card names.
        const d = find(CEA, '2026-07-01', timed);
        const e = find(CEA, '2026-07-01', timed, [d]);
        const appOnly = compare(CEA, [leave(CEA, d)], [AL(CEA, d), AL(CEA, e)], { sheet: { used: 1 } });
        const undated = compare(CEA, [], [], { sheet: { columnE: 1, unexplained: 1 } });
        const allowance = compare(CEA, [], [], { sheet: { allowance: 33 } });
        for (const [what, res, key] of /** @type {Array<[string, any, string|null]>} */ ([
            ['one app-only day', appOnly, 'app-only'], ['one undated day', undated, 'undated'], ['the allowance alone', allowance, null]])) {
            if (key) assert.equal(res.counts[key], 1, `${what}: premise`);
            else assert.equal(res.allowanceDiffers, true, `${what}: premise`);
            assert.notEqual(res.figuresGap, 0, `${what}: premise — the figures part by it`);
            assert.equal(res.needsALook, true, what);
            assert.equal(res.counts.figures, 0, `${what} is a named reason, not "nothing shows why"`);
        }
    });

    test('the safety net: figures that differ for no reason the card names still need a look, and say so', () => {
        // Unreachable through a sealed file whose sums hold — so it is built by hand.
        const res = compare(CEA, [], [], { sheet: { corrected: 31 } });
        assert.equal(res.figuresGap, -1);
        assert.equal(res.counts.figures, 1);
        assert.equal(res.needsALook, true);
        // One day the OTHER way too: the smallest gap there is, and the commonest.
        const over = compare(CEA, [], [], { sheet: { corrected: 33 } });
        assert.deepEqual([over.figuresGap, over.counts.figures, over.needsALook], [1, 1, true]);
        // And never with a named reason beside it: the fallback is for the gap nothing else explains.
        const named = compare(CEA, [leave(CEA, find(CEA, '2026-03-01', timed))], [], { sheet: { used: 1 } });
        assert.equal(named.counts.figures, 0);
    });

    test('the gap IS the sum of the named reasons, across a sheet with every kind at once', () => {
        const w = [0, 1, 2, 3].reduce((/** @type {string[]} */ acc) => [...acc, find(CEA, '2026-03-01', timed, acc)], []);
        const r = find(CEA, '2026-03-01', resting);
        const j = find(CEA, `${YEAR}-01-02`, timed);
        const after = find(CEA, `${YEAR + 1}-01-04`, timed);
        const extra = find(CEA, '2026-06-01', timed, w);
        const sun = findSunday(CEA, '2026-04-01', any);
        const days = [leave(CEA, w[0]), leave(CEA, w[1]), leave(CEA, w[2]), leave(CEA, w[3]), leave(CEA, r), leave(CEA, j), sundayCounted(CEA, sun)];
        const records = [AL(CEA, w[0]), rec(CEA, w[1], 'sick', 'SICK'), rec(CEA, w[2], 'rdw', '08:00-16:00'), AL(CEA, r),
            AL(CEA, j, { leaveYear: YEAR - 1 }), AL(CEA, after, { leaveYear: YEAR }), AL(CEA, extra)];
        for (const o of [{}, { carriedForward: 1 }, { carriedForward: 3, unexplained: 2 }, { lump: 1 }]) {
            const person = consistent(CEA, days, o);
            const res = compare(CEA, days, records, { person });
            assert.equal(res.figuresGap, fromReasons(res), JSON.stringify(o));
            assert.equal(res.figuresGap, res.sheet.corrected - res.app.remaining);
            assert.equal(res.counts.figures, 0, `every part of the gap is named (${JSON.stringify(o)})`);
            assert.equal(res.needsALook, true);
        }
        // And a person who truly agrees: nothing named, no gap.
        const agree = compare(CEA, [leave(CEA, w[0])], [AL(CEA, w[0])], { person: consistent(CEA, [leave(CEA, w[0])]) });
        assert.deepEqual([agree.figuresGap, agree.needsALook], [0, false]);
    });
});

describe('what the app SHOWS on a day is what the Calendar draws (resolveDayShift)', () => {
    test('a record no surface draws leaves the pattern: leave on a Sunday, an absence on a rest day', () => {
        const sun = findSunday(CEA, '2026-02-01', timed);
        const rest = find(CEA, '2026-02-01', resting);
        const res = compare(CEA, [tag(CEA, sun), leave(CEA, rest)], [AL(CEA, sun), rec(CEA, rest, 'sick', 'SICK')]);
        const s = res.days.find((/** @type {any} */ d) => d.date === sun);
        const r = res.days.find((/** @type {any} */ d) => d.date === rest);
        assert.deepEqual(s.drawn, { shift: pat(CEA, sun), rdwTime: '', fromPattern: true, type: null });
        assert.equal(r.state, 'differs');
        assert.equal(r.drawn.fromPattern, true, 'an absence on a rest day is never drawn');
    });

    test('an old timed shift on a Sunday is drawn as rest day working, and an absence on a working day as itself', () => {
        const sun = findSunday(CEA, '2026-02-01', any);
        const w = find(CEA, '2026-02-01', timed);
        const res = compare(CEA, [tag(CEA, sun), leave(CEA, w)], [rec(CEA, sun, 'shift', '08:00-16:00'), rec(CEA, w, 'sick', 'SICK')]);
        const s = res.days.find((/** @type {any} */ d) => d.date === sun);
        assert.deepEqual([s.drawn.shift, s.drawn.rdwTime, s.drawn.fromPattern], ['RDW', '08:00-16:00', false]);
        const a = res.days.find((/** @type {any} */ d) => d.date === w);
        assert.deepEqual([a.drawn.shift, a.drawn.fromPattern, a.drawn.type], ['SICK', false, 'sick']);
    });

    test('before the start date nothing recorded is drawn', () => {
        const early = find(JOINER, '2026-08-01', any);
        const res = compare(JOINER, [leave(JOINER, early)], [rec(JOINER, early, 'shift', '10:00-18:00')], { sheet: { allowance: 9 } });
        assert.deepEqual([res.days[0].state, res.days[0].drawn.fromPattern], ['before-start', true]);
        assert.deepEqual(res.days[0].drawn, { shift: 'RD', rdwTime: '', fromPattern: true, type: null }, 'the rest day, not the shift stored there');
    });
});

describe('who can be checked at all (leaveRecordability)', () => {
    test('a member the app can record leave for: null', () => {
        assert.equal(leaveRecordability(CEA, YEAR), null);
        assert.equal(leaveRecordability(DISP, YEAR), null);
        assert.equal(leaveRecordability(JOINER, YEAR), null);
    });
    test('a manager is a manager, never a leaver — though Management is hidden too', () => {
        assert.equal(leaveRecordability(MANAGER, YEAR), 'manager');
        assert.equal(leaveRecordability({ ...MANAGER, managerOnly: false }, YEAR), 'manager');
        // A login-only account with no figure on record that year: hidden like a leaver, and still a manager.
        assert.equal(leaveRecordability({ ...CEA, hidden: true, managerOnly: true, startDate: new Date(YEAR + 1, 0, 4) }, YEAR), 'manager');
    });
    test('the YEAR decides, not today’s grade: a member who moved into Management is checked for the year they moved in', () => {
        // Invented: a CES up to and including Saturday 21 November 2026, a manager from the Sunday — and
        // so hidden and managerOnly now, as every manager is. 2026 is judged by the graded post held in it.
        /** @type {any} */ const PROMOTED = { name: 'G. Example', role: 'Management', rosterType: 'ces', currentWeek: 2,
            hidden: true, managerOnly: true, roleHistory: [{ role: 'CES', until: new Date(2026, 10, 21) }] };
        assert.equal(entitlementFor(PROMOTED, 2026), 34, 'the case: the app holds a 2026 allowance for them');
        assert.equal(leaveRecordability(PROMOTED, 2026), null, 'their 2026 leave is checked — not "a manager", not "a leaver"');
        assert.equal(entitlementFor(PROMOTED, 2027), null, 'the case: no graded post in 2027');
        assert.equal(leaveRecordability(PROMOTED, 2027), 'manager');
        // The flag is today's too: a login-only account the app holds an allowance for is checked, never a leaver.
        assert.equal(leaveRecordability({ ...CEA, hidden: true, managerOnly: true }, YEAR), null);
    });
    test('a leaver, somebody not on the roster, and somebody with no allowance that year', () => {
        assert.equal(leaveRecordability(LEAVER, YEAR), 'leaver');
        assert.equal(leaveRecordability(undefined, YEAR), 'not-in-app');
        assert.equal(leaveRecordability({ ...CEA, role: 'Trainee' }, YEAR), 'no-allowance');
        // An Other Staff login is hidden like a leaver, but is not one (owner, 23 Nov 2026).
        assert.equal(leaveRecordability({ ...CEA, role: 'Other Staff', hidden: true, otherStaff: true }, YEAR), 'no-allowance');
        assert.equal(leaveRecordability({ ...CEA, startDate: new Date(YEAR + 1, 0, 4) }, YEAR), 'no-allowance');
    });
});

describe('the whole file, ordered and totalled as the card shows it', () => {
    /** @param {any[]} people @param {any[]} days */
    const fileOf = (people, days) => ({
        format: LEAVE_FILE_FORMAT, version: LEAVE_FILE_VERSION, year: YEAR,
        source: { sha256: 'a'.repeat(64), firstDate: FIRST, lastDate: LAST, clerksLastSaved: null, lastSavedByClerk: null },
        made: { on: TODAY, script: 'test', appVersion: 'test' }, nameMap: { rows: {}, cells: {}, tags: {} },
        people, days, absentFromWorkbook: ['Z. Example', 'H. Example'],
        notImported: [{ name: 'E. Example', reason: 'leaver' }, { name: 'J. Example', reason: 'no-allowance' }, { name: 'Y. Example', reason: 'leaver' }],
        unplacedSundayTags: 0,
    });

    test('people needing a look first, then by name; the rest as the roster has them now', () => {
        const matchDay = find(CEA, '2026-05-01', timed);
        const cesDay = find(CES, '2026-05-01', timed);
        /** @type {any} */ const NEWCOMER = { name: 'G. Example', role: 'CEA', rosterType: 'main', currentWeek: 4 };
        /** @type {any} */ const GONE = { name: 'H. Example', role: 'CEA', rosterType: 'main', currentWeek: 5, hidden: true };
        /** @type {any} */ const STILL_HERE = { name: 'Z. Example', role: 'CEA', rosterType: 'main', currentWeek: 6 };
        /** Left out of the file for having no allowance then — and given one since. */
        /** @type {any} */ const NOW_ALLOWED = { name: 'J. Example', role: 'CEA', rosterType: 'main', currentWeek: 7 };
        // A's sheet counts its one grid day (a real sheet's Used must), so A's figures agree.
        const people = [sheetPerson(CEA, { used: 1 }), sheetPerson(DISP, { allowance: 24 }), sheetPerson(CES), sheetPerson(LEAVER),
            { ...sheetPerson(CEA), name: 'X. Example' }];
        const file = fileOf(people, [leave(CEA, matchDay), leave(CES, cesDay)]);
        const result = compareLeaveFile({
            file, members: [CEA, CES, DISP, LEAVER, MANAGER, NEWCOMER, GONE, STILL_HERE, NOW_ALLOWED],
            recordsByName: new Map([[CEA.name, [AL(CEA, matchDay)]]]), todayStr: TODAY,
        });
        // B (a day not in the app) and C (an allowance that differs) need a look; A agrees.
        assert.deepEqual(result.people.map(p => [p.name, p.needsALook]),
            [['B. Example', true], ['C. Example', true], ['A. Example', false]]);
        assert.deepEqual(result.notChecked, [{ name: 'E. Example', reason: 'leaver' }, { name: 'X. Example', reason: 'not-in-app' }]);
        // The file's own lists are asked again of TODAY's roster (review, 14 Nov 2026): a leaver stays a
        // leaver, one given an allowance since is `since`, and one gone from the roster is not in the app.
        assert.deepEqual(result.notInFile, [{ name: 'E. Example', reason: 'leaver' }, { name: 'J. Example', reason: 'since' },
            { name: 'Y. Example', reason: 'not-in-app' }]);
        // What the file said, kept only for somebody the app can still record leave for (H. Example has
        // left since), plus a recordable member added since — never a manager, a leaver, or somebody
        // the file already lists.
        assert.deepEqual(result.absent, ['G. Example', 'Z. Example']);
        assert.equal(result.totals.people, 3);
        assert.equal(result.totals.needsALook, 2);
        for (const s of COUNT_KEYS) {
            assert.equal(result.totals[s], result.people.reduce((n, p) => n + p.counts[s], 0), s);
        }
        assert.deepEqual([result.totals.match, result.totals['not-in-app']], [1, 1]);
        // Taken or booked is judged on the day of the check: A's May day is behind TODAY, and ahead of New Year's Day.
        const position = (/** @type {string} */ todayStr) => {
            const a = /** @type {any} */ (compareLeaveFile({ file, members: [CEA, CES, DISP], recordsByName: new Map([[CEA.name, [AL(CEA, matchDay)]]]), todayStr })
                .people.find(p => p.name === CEA.name));
            return [a.app.taken, a.app.booked];
        };
        assert.deepEqual([position(TODAY), position('2026-01-01')], [[1, 0], [0, 1]]);
    });

    test('the clerks’ save time is the file’s own: it decides what a Save may remove', () => {
        const d = find(CEA, '2026-05-01', timed);
        const file = fileOf([sheetPerson(CEA)], []);
        const run = (/** @type {string|null} */ saved) => /** @type {any} */ (compareLeaveFile({ file: { ...file, source: { ...file.source,
            clerksLastSaved: saved } }, members: [CEA], recordsByName: new Map([[CEA.name, [AL(CEA, d)]]]), todayStr: TODAY })).people[0].appOnly[0].removal;
        assert.equal(run('2026-11-06T10:00:00Z'), 'remove');
        assert.equal(run(null), 'newer');
    });

    test('the sheet’s last date is the file’s own: leave after it is past the end, not missing from the sheet', () => {
        const d = find(CEA, `${YEAR + 1}-01-04`, timed);
        const file = fileOf([sheetPerson(CEA)], []);
        const run = (/** @type {string} */ lastDate) => /** @type {any} */ (compareLeaveFile({ file: { ...file, source: { ...file.source, lastDate } },
            members: [CEA], recordsByName: new Map([[CEA.name, [AL(CEA, d, { leaveYear: YEAR })]]]), todayStr: TODAY })).people[0];
        assert.deepEqual([run(LAST).beyond, run(LAST).appOnly.length], [[d], 0]);
        assert.deepEqual([run(d).beyond, run(d).appOnly.map((/** @type {any} */ a) => a.date)], [[], [d]], 'a sheet that reaches the day should hold it');
    });

    test('each person is compared with their OWN records only', () => {
        const d = find(CEA, '2026-05-01', timed);
        const file = fileOf([sheetPerson(CEA), sheetPerson(CES)], [leave(CEA, d), leave(CES, d)]);
        const result = compareLeaveFile({ file, members: [CEA, CES], recordsByName: new Map([[CES.name, [AL(CEA, d)]]]), todayStr: TODAY });
        const a = /** @type {any} */ (result.people.find(p => p.name === CEA.name));
        assert.equal(a.days[0].state, 'not-in-app', 'CEA’s records were not handed to CEA');
    });

    test('a person’s days come out in date order, whatever order the file lists them in', () => {
        // The file's checks (validateLeaveFile) do not require its days in order, so the card's must.
        const early = find(CEA, '2026-03-01', timed);
        const sunday = findSunday(CEA, '2026-06-01', any);
        const late = find(CEA, '2026-10-01', timed);
        const file = fileOf([sheetPerson(CEA)], [leave(CEA, late), tag(CEA, sunday), leave(CEA, early)]);
        const result = compareLeaveFile({ file, members: [CEA], recordsByName: new Map(), todayStr: TODAY });
        assert.deepEqual(/** @type {any} */ (result.people[0]).days.map((/** @type {any} */ d) => d.date), [early, sunday, late]);
    });
});
