// @lane unit
/**
 * Unit tests for roster-data.js utility functions.
 * Run with: node --experimental-test-module-mocks scripts/run-tests.mjs test/roster-data.test.mjs
 *
 * Uses Node's built-in test runner (no dependencies required).
 * Covers: bank holidays, Easter, paydays, cutoffs, AL entitlement, validation, the START-DATE
 * BOUNDARY (a new starter's first day) and the worked-shift predicate the lieu-day count and the
 * calendar renderer both read, and 🪑 as the absence emoji on every surface that draws one (GDPR).
 */

import { test, describe, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { getBankHolidays, isBankHoliday, isChristmasDay, isEasterSunday, getPaydaysAndCutoffs, paydayForCutoff, isPayday, isCutoffDate, isWorkedShift, projectAnnualLeaveOverage, validateRosterPatterns, ROSTER_TYPES, isChristmasRD, isEarlyShift, isNightShift, SHIFT_TIME_REGEX, cea2027Roster, getShiftKind, getShiftClass, getShiftBadge, shiftBadgeParts, getWeekNumberForDate, getRosterForMember, resolveMemberRoster, getBaseShift, teamMembers, hasTeamGradeLine, computeEaster, avatarInitials, avatarHue, getSpecialDayBadges, CONFIG, fixedRoster, FIXED_PATTERNS_RESTING_ON_BANK_HOLIDAYS, weeklyRoster, bilingualRoster, cesRoster, dispatcherRoster, getMembersForGrade, signInMembers, isOtherStaff } from '../roster-data.js';
import { formatISO } from '../date-format.js';
import { inventedRow } from '../test-fixtures/invented-members.mjs';
// The grade on a day lives beside the data it reads, in a module of its own (roster-data.js is at its size cap).
import { roleOn, rolesInRange } from '../roster-roles.js';
import { getALEntitlement, allowanceRole } from '../al-contract.js';
import { isChristmasLeaveDay } from '../christmas-leave.js';
import { entitlementFor } from '../al-entitlement.js';
import { blockCommentsOut } from './lib/source-scan.mjs';

// Tests live in test/ but address files from the repository root.
const REPO_ROOT_URL = new URL('../', import.meta.url);


// Helpers

/** Build a local-noon Date to match the app's DST-safe convention. */
const d = (year, month, day) => new Date(year, month - 1, day, 12, 0, 0);

// Bank holidays

// Every 2026 date (New Year 1 Jan, Good Friday 3 Apr, Easter Monday 6 Apr …) is pinned by the full
// England & Wales table below.
test('getBankHolidays: returns empty array for year below MIN_YEAR', () => {
    assert.deepEqual(getBankHolidays(2023), []);
});

// The one-day predicates: each row is [predicate, date, expected, label].
test('the day predicates — bank holiday, Christmas, Easter, payday, cut-off, Christmas rest day', () => {
    for (const [fn, date, want, label] of /** @type {[(d: Date) => boolean, Date, boolean, string][]} */ ([
        [isBankHoliday, d(2026, 4, 3), true, 'isBankHoliday: 3 Apr 2026 (Good Friday)'],
        [isBankHoliday, d(2026, 4, 4), false, 'isBankHoliday: 4 Apr 2026 (Saturday before Easter)'],
        [isChristmasDay, d(2026, 12, 25), true, 'isChristmasDay: 25 Dec'],
        [isChristmasDay, d(2026, 12, 26), false, 'isChristmasDay: 26 Dec'],
        [isEasterSunday, d(2026, 4, 5), true, 'isEasterSunday: 5 Apr 2026'],
        [isEasterSunday, d(2026, 4, 6), false, 'isEasterSunday: 6 Apr 2026 (Easter Monday)'],
        // CONFIG.FIRST_PAYDAY = 13 Feb 2026, a Friday; its cut-off is 6 days back, Saturday 7 Feb.
        [isPayday, d(2026, 2, 13), true, 'isPayday: 13 Feb 2026 (known reference date)'],
        [isPayday, d(2026, 2, 14), false, 'isPayday: 14 Feb 2026'],
        [isCutoffDate, d(2026, 2, 7), true, 'isCutoffDate: 7 Feb 2026 (the Saturday before the 13 Feb payday)'],
        [isCutoffDate, d(2026, 2, 8), false, 'isCutoffDate: 8 Feb 2026'],
        [isChristmasRD, d(2026, 12, 25), true, 'isChristmasRD: 25 Dec is always a rest day'],
        [isChristmasRD, d(2026, 12, 26), true, 'isChristmasRD: 26 Dec (can be overridden to RDW via Firestore)'],
        [isChristmasRD, d(2026, 12, 24), false, 'isChristmasRD: 24 Dec'],
    ])) {
        if (want) assert.ok(fn(date), label);
        else assert.equal(fn(date), false, label);
    }
});

// ── EVERY YEAR THE APP SHOWS, NOT ONLY 2026 (whole-app review, 10 Nov 2026) ───────────────────────
// Only 2026 was asserted, so the weekend-substitute branches — one of which has been wrong before
// (calculateBankHolidays's own note) — could move a day with every suite green. The next two are near:
// Christmas on a Saturday in 2027 (27 and 28 Dec) and New Year on a Saturday in 2028 (3 Jan); a moved
// day would be marked on the Calendar, counted in a Dispatcher's lieu days and routed by the pay fill.
// The England & Wales dates by the standing rules: 2024–2026 are the lists gov.uk published, 2027–2030
// follow the same rules. A one-off announced for any of these years goes in SPECIAL_BANK_HOLIDAYS and
// here together.
const ENGLAND_AND_WALES = {
    2024: ['01-01', '03-29', '04-01', '05-06', '05-27', '08-26', '12-25', '12-26'],
    2025: ['01-01', '04-18', '04-21', '05-05', '05-26', '08-25', '12-25', '12-26'],
    2026: ['01-01', '04-03', '04-06', '05-04', '05-25', '08-31', '12-25', '12-28'],
    2027: ['01-01', '03-26', '03-29', '05-03', '05-31', '08-30', '12-27', '12-28'],
    2028: ['01-03', '04-14', '04-17', '05-01', '05-29', '08-28', '12-25', '12-26'],
    2029: ['01-01', '03-30', '04-02', '05-07', '05-28', '08-27', '12-25', '12-26'],
    2030: ['01-01', '04-19', '04-22', '05-06', '05-27', '08-26', '12-25', '12-26'],
};

test('getBankHolidays: every year from MIN_YEAR to MAX_YEAR is the England & Wales list', () => {
    const years = Object.keys(ENGLAND_AND_WALES).map(Number);
    assert.deepEqual(years, Array.from({ length: CONFIG.MAX_YEAR - CONFIG.MIN_YEAR + 1 }, (_, i) => CONFIG.MIN_YEAR + i),
        'the navigable range moved: add each new year\'s bank holidays here, and any one-off to SPECIAL_BANK_HOLIDAYS');
    for (const year of years) {
        assert.deepEqual(getBankHolidays(year).map(formatISO).sort(),
            ENGLAND_AND_WALES[/** @type {keyof typeof ENGLAND_AND_WALES} */ (year)].map(md => `${year}-${md}`), `${year}`);
    }
});

test('getBankHolidays: nothing past MAX_YEAR, where no year has been checked', () => {
    const was = console.warn; console.warn = () => {};
    try { assert.deepEqual(getBankHolidays(CONFIG.MAX_YEAR + 1), []); } finally { console.warn = was; }
});

// Paydays and cutoffs

// THE YEAR SPLIT (review, 16 Nov 2026). Every navigable year's paydays and cut-offs fall in that year,
// which is what isCutoffDate and paydayForCutoff assume. The first that does not is beyond MAX_YEAR:
// payday Fri 6 Jan 2034, whose cut-off is Sat 31 Dec 2033 and is seen by neither. Pinned rather than
// fixed; the guard below fails the day MAX_YEAR is raised far enough to reach it.
test('getPaydaysAndCutoffs: every navigable year keeps its cut-offs and paydays in that year', () => {
    for (let y = CONFIG.MIN_YEAR; y <= CONFIG.MAX_YEAR; y++) {
        const { paydays, cutoffs } = getPaydaysAndCutoffs(y);
        // Guard the guard (test audit, 22 Dec 2026): `every` over an empty list is true, and the first navigable
        // year given no paydays at all passed this. A four-weekly payday is thirteen or fourteen a year, each with
        // its own cut-off.
        assert.ok(paydays.length === 13 || paydays.length === 14, `${y} has ${paydays.length} paydays`);
        assert.equal(cutoffs.length, paydays.length, `${y}: a cut-off for each payday`);
        assert.ok(paydays.every(p => p.getFullYear() === y) && cutoffs.every(c => c.getFullYear() === y), String(y));
    }
});

// THE PAIRING HAD NO TEST OF ITS OWN (break-it report, 25 Dec 2026). The two suites that draw it replace it with a
// stand-in, and the browser test works its expected payday out with this same function, so a fault here gave both
// sides the same wrong answer: answering null for every cut-off, or the payday of a different one, passed everything.
test('paydayForCutoff: each cut-off answers its own payday, and a day that is no cut-off answers null', () => {
    assert.equal(paydayForCutoff('2026-02-07'), '2026-02-13', 'Saturday 7 February 2026 is paid on Friday 13 February');
    assert.equal(paydayForCutoff('2026-03-07'), '2026-03-13', 'and the next one on the next');
    for (let y = CONFIG.MIN_YEAR; y <= CONFIG.MAX_YEAR; y++) {
        const { paydays, cutoffs } = getPaydaysAndCutoffs(y);
        cutoffs.forEach((/** @type {Date} */ cutoff, /** @type {number} */ i) => {
            assert.equal(paydayForCutoff(formatISO(cutoff)), formatISO(paydays[i]), `the cut-off of ${formatISO(cutoff)}`);
            assert.ok(paydays[i] > cutoff && +paydays[i] - +cutoff <= 7 * 86400000, `${formatISO(cutoff)}: paid within the week after`);
        });
    }
    for (const notOne of ['2026-02-06', '2026-02-08', '2026-02-13', '2026-02-14'])
        assert.equal(paydayForCutoff(notOne), null, `${notOne} is not a cut-off`);
});

test('getPaydaysAndCutoffs: the first split is payday 6 Jan 2034 — beyond MAX_YEAR, and pinned', () => {
    const first = getPaydaysAndCutoffs(2034);
    assert.equal(formatISO(first.paydays[0]), '2034-01-06');
    assert.equal(formatISO(first.cutoffs[0]), '2033-12-31');
    assert.equal(isCutoffDate(d(2033, 12, 31)), false, 'the known gap: the cut-off is in the year before its list');
    assert.ok(CONFIG.MAX_YEAR < 2033,
        'MAX_YEAR now reaches the first year whose cut-off sits in the year before its payday: teach '
        + 'isCutoffDate and paydayForCutoff to look in the next year\'s list (roster-data.js) before raising it');
});

test('getPaydaysAndCutoffs: returns empty paydays for year below MIN_YEAR', () => {
    const result = getPaydaysAndCutoffs(2023);
    assert.deepEqual(result.paydays, []);
    assert.deepEqual(result.cutoffs, []);
});

// Annual Leave entitlement

test('getALEntitlement: the base allowance for each contract', () => {
    assert.equal(getALEntitlement({ role: 'CEA', rosterType: 'main' }), 32, 'CEA on main roster gets 32 days');
    // Guards the header comment in al-contract.js from re-diverging: a CEA on a fixed line holds a CEA
    // contract (not CEA-BL), so 32 — the same as every other CEA, regardless of the fixed rosterType.
    assert.equal(getALEntitlement({ role: 'CEA', rosterType: 'fixed' }), 32, 'a CEA on a FIXED roster gets 32, not 34 (pins the Jun-2026 correction)');
    assert.equal(getALEntitlement({ role: 'CES', rosterType: 'ces' }), 34, 'CES gets 34 days');
    // A Dispatcher's allowance is 22 plus the days in lieu the roster clerks credit (`lieuDays`; owner, 29 Nov 2026).
    assert.equal(getALEntitlement({ role: 'Dispatcher', rosterType: 'dispatcher' }), 22, 'Dispatcher base entitlement is 22 days (no days in lieu credited)');
    // Bank holidays WORKED add nothing to it, and the clerks' `lieuDays` are added for their own year only: both
    // through the allowance every surface reads, in al-entitlement.test.mjs ("a Dispatcher's allowance does not count
    // bank holidays worked"). An unresolved member, or a grade with no figure, is null there too.
});



test('getALEntitlement: every CEA on a fixed line in the REAL roster gets the plain contract figure', () => {
    // Drives the shipped data, selected by shape rather than by name. A fixed-line CEA's joining year
    // reads the clerks' own figure, so only the years after it are the contract's.
    const fixedCeas = teamMembers.filter(m => m.role === 'CEA' && m.rosterType === 'fixed' && m.bilingualContract !== true);
    assert.ok(fixedCeas.length > 0, 'premise: the roster has a CEA on a fixed line');
    for (const m of fixedCeas) {
        const year = Math.max(2026, ...Object.keys(m.proRatedAL ?? {}).map(Number)) + 1;
        assert.ok(getALEntitlement(m, year, []) === 32, `${m.name}: a fixed line is not a premium`);
    }
});

// ── A CEA's entitlement follows the CONTRACT, not the LINE (owner, 6 Sep 2026) ──────────────────
// Paying 32 to a bilingual contract is the SHIPPED defect and the silent one: two days vanish from
// the Admin banner, the week-grid cap, `admin-al.js`'s booking cap and `alPosition`, the app
// challenges a booking the roster clerk allows, and nothing fails.
//
// Paying 34 to a plain CEA contract is what the OBVIOUS FIX produces, and the reason these tests
// exist. Keying on `rosterType === 'bilingual'` passes every case anybody would write today, because
// the only two bilingual rows are the only two bilingual contracts. It breaks the moment a CEA is
// parked on a bilingual line while waiting for a CEA one — routine, per the owner — and in the staff
// member's favour, so nobody reports it.
test('getALEntitlement: a bilingual CONTRACT gets 34', () => {
    assert.equal(getALEntitlement({ name: 'B. Lingual', role: 'CEA', rosterType: 'bilingual', bilingualContract: true }), 34);
    // The CONTRACT, on whatever line: a bilingual contract parked on a main line keeps its 34.
    assert.equal(getALEntitlement({ name: 'B. Parked', role: 'CEA', rosterType: 'main', bilingualContract: true }), 34);
});

test('getALEntitlement: a CEA parked on a BILINGUAL LINE without the contract still gets 32', () => {
    // The case the line-based fix gets wrong. There is nobody in this state in the roster today,
    // which is exactly why it needs a test rather than an example.
    assert.equal(getALEntitlement({ name: 'A. Waiting', role: 'CEA', rosterType: 'bilingual' }), 32);
});

test('getALEntitlement: the flag is read STRICTLY, so a stray value cannot buy two days', () => {
    // `bilingualContract` is hand-maintained in a file 53 people are listed in. A truthy-test would
    // let a note, a date or a stray '' decide somebody's leave.
    for (const v of ['yes', 1, 'true', {}, [], 'false']) {
        assert.equal(getALEntitlement({ role: 'CEA', rosterType: 'main', bilingualContract: /** @type {any} */ (v) }), 32,
            `bilingualContract: ${JSON.stringify(v)} must not grant the premium`);
    }
    assert.equal(getALEntitlement({ role: 'CEA', rosterType: 'main', bilingualContract: false }), 32);
});

test('getALEntitlement: a bilingual contract still yields to a joining year\'s pro-rata', () => {
    // Pro-rata is checked before the CEA branch, and must stay that way: a part-year bilingual
    // starter is owed part of 34, and the figure the clerk agrees is the one in proRatedAL.
    assert.equal(getALEntitlement({ role: 'CEA', rosterType: 'bilingual', bilingualContract: true, proRatedAL: { 2026: 17 } }, 2026), 17);
});

test('getALEntitlement: the two bilingual contracts in the REAL roster are flagged, and each is given 34', () => {
    // Drives the shipped data, not a fixture — the fix is worth nothing if the flag is on nobody.
    // Pinned as a COUNT so adding a third contract fails here and gets read by a person. Not as a list
    // of names: this is a leave test, and the Pages mirror serves it (payroll-anonymity.test.mjs).
    const flagged = teamMembers.filter(m => m.bilingualContract === true);
    assert.equal(flagged.length, 2, 'a bilingual contract was added or removed — check it against the clerks\' records');
    for (const m of flagged) {
        assert.equal(m.role, 'CEA', `${m.name}: the flag is a CEA contract term`);
        assert.ok(getALEntitlement(m, 2027, []) === 34, `${m.name} holds a bilingual contract and is not given its premium`);
    }
});

// projectAnnualLeaveOverage — the shared over-entitlement projection (v16.40)
const _proj = (existing, newDates, entitlement, name = 'A. Example', year = '2026') =>
    projectAnnualLeaveOverage({ name, year, existingALDates: new Set(existing), newALDates: newDates, entitlement });

test('projectAnnualLeaveOverage: not over the cap → null', () => {
    for (const [existing, added, cap, label] of /** @type {[string[], string[], number, string][]} */ ([
        [['2026-01-05', '2026-01-06'], ['2026-02-10'], 32, 'within entitlement'],
        [[], ['2026-02-10', '2026-02-11'], 2, 'exactly at the cap (not over)'],
        // Re-booking a day already marked AL must not consume a second entitlement day:
        // existing 2 + new (only 04-03 is genuinely new) 1 = 3, within a 3-day cap.
        [['2026-04-01', '2026-04-02'], ['2026-04-02', '2026-04-03'], 3, 'a new date already in existing is NOT double-counted'],
        [['2026-05-01', '2026-05-02'], ['2026-05-01', '2026-05-02'], 2, 'full overlap adds nothing'],
    ])) assert.equal(_proj(existing, added, cap), null, label);
});

test('projectAnnualLeaveOverage: one over the cap → over:1 with the confirm strings', () => {
    const r = _proj(['2026-02-10'], ['2026-02-11', '2026-02-12'], 2);
    assert.equal(r.over, 1);
    assert.equal(r.projectedTotal, 3);
    assert.equal(r.headline, 'A. Example will be 1 day over their 2026 annual leave allowance');
    assert.equal(r.detail, '3 days used of 2 allowed in 2026');
});

test('projectAnnualLeaveOverage: pluralises "days" when 2+ over', () => {
    const r = _proj([], ['2026-03-01', '2026-03-02', '2026-03-03'], 1);
    assert.equal(r.over, 2);
    assert.match(r.headline, /will be 2 days over/);
});

// Roster pattern validation

test('validateRosterPatterns: all roster patterns are valid (returns 0 errors)', () => {
    assert.equal(validateRosterPatterns(), 0);
});

// A pattern may hold a BARE Other flavour Monday to Saturday (v25.40, fixedRoster[3] — training with
// no times), and nothing else of the Other grammar. The reasons are in the validator's own header: a
// time would be hidden in the cell and printed in the day panel, an RDW marker would be shown and not
// paid, and an Other day can never be a Sunday. Each refusal is checked on its own, against a pattern
// the test builds, so the shipped data is never edited to prove it.
describe('validateRosterPatterns: the Other family in a pattern', () => {
    const week = (/** @type {Record<string, string>} */ over) =>
        ({ t: { 1: { sun: 'RD', mon: 'TRG', tue: 'TRG', wed: 'TRG', thu: 'TRG', fri: 'TRG', sat: 'RD', ...over } } });
    // The validator reports through console.error, which is the point of it at load time and noise here.
    const quietly = (/** @type {() => number} */ fn) => {
        const was = console.error; console.error = () => {};
        try { return fn(); } finally { console.error = was; }
    };
    test('by itself it reads every roster type, one nobody is on yet included', () => {
        for (const { type, data } of Object.values(ROSTER_TYPES)) {
            const was = data[2].mon;
            data[2].mon = 'nonsense';
            try { assert.equal(quietly(() => validateRosterPatterns()), 1, type); } finally { data[2].mon = was; }
        }
    });
    test('a bare flavour on a weekday is accepted', () => {
        assert.equal(quietly(() => validateRosterPatterns(week({}))), 0);
        assert.equal(quietly(() => validateRosterPatterns(week({ mon: 'IND', sat: 'TEAM' }))), 0);
    });
    test('never on a Sunday', () => {
        assert.equal(quietly(() => validateRosterPatterns(week({ sun: 'TRG' }))), 1);
    });
    test('never with an RDW marker or times, and an unknown word is still refused', () => {
        assert.equal(quietly(() => validateRosterPatterns(week({ mon: 'TRG RDW' }))), 1, 'never with an RDW marker');
        assert.equal(quietly(() => validateRosterPatterns(week({ mon: 'TRG 09:00-16:00' }))), 1, 'never with times');
        assert.equal(quietly(() => validateRosterPatterns(week({ mon: 'TRAINING' }))), 1, 'an unknown word is still refused');
    });
});

// …and only what the app can DRAW and PAY (whole-app review, 10 Nov 2026). The time test was a shape
// — two digits, a colon, two digits — so '24:00-08:00' and '29:99-99:99' passed to be drawn ❓ Unknown,
// and '06:20-06:20' to be paid as a 24-hour turn. 'AL' and 'RDW' passed as keywords, though leave and
// RDW are things that happen TO a day, as overrides, and RDW in a pattern is shown and never paid.
describe('validateRosterPatterns: a pattern holds only what the app can draw and pay', () => {
    const week = (/** @type {Record<string, string>} */ over) => ({ t: { 1: {
        sun: 'RD', mon: '06:20-14:20', tue: 'RD', wed: 'OFF', thu: 'SPARE', fri: '15:30-00:30', sat: '22:00-07:00', ...over } } });
    const quietly = (/** @type {() => number} */ fn) => {
        const was = console.error; console.error = () => {};
        try { return fn(); } finally { console.error = was; }
    };
    test('real ranges — overnight ones and a midnight finish included — and RD, OFF and SPARE pass', () => {
        assert.equal(quietly(() => validateRosterPatterns(week({}))), 0);
        assert.equal(quietly(() => validateRosterPatterns(week({ mon: '15:30-00:00' }))), 0);
    });
    for (const bad of ['24:00-08:00', '29:99-99:99', '06:20-06:20', 'AL', 'RDW', 'SICK', '6:20-14:20', '06:20-14:20-15:00']) {
        test(`'${bad}' is refused`, () => {
            assert.equal(quietly(() => validateRosterPatterns(week({ mon: bad }))), 1);
        });
    }
});

// ── A PATTERN IN FORCE IS NEVER EDITED IN PLACE (whole-app review, 10 Nov 2026) ─────────────────
// A pattern has no start date: getBaseShift reads one table for every date, past and future. So the
// edit roster-cycle-data.js used to ask for — replace the table when a new base roster arrives —
// redraws every day already worked and re-judges the leave recorded on them, and nothing errors.
// Simulated for the January 2027 CEA link: 5,433 of the 6,573 base shifts the 21 main-link members
// had between 1 Jan and 9 Nov 2026 came out different. A new base roster is a new table and roster
// type, with each member moved onto it by a dated `rosterChanges` entry (roster-cycle-data.js).
//
// So every week that exists today is pinned, with the constants that place each cycle in time: a NEW
// week or table passes untouched, and an EDITED one fails, naming the week. If an edit corrects a cell
// that was ALWAYS wrong — so every past date was wrong too — update its digest and say so in the commit.
describe('a pattern in force is never edited in place', () => {
    const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
    /** A week's seven cells, Sunday first. Eight hex characters are plenty to notice an edit. */
    const digest = (/** @type {Record<string, string>} */ week) =>
        createHash('sha256').update(DAYS.map(k => week[k]).join('|')).digest('hex').slice(0, 8);
    /** @type {Record<string, Record<number, Record<string, string>>>} */
    const TABLES = { weeklyRoster, cea2027Roster, bilingualRoster, fixedRoster, cesRoster, dispatcherRoster };
    /** Week 1 first. A week of Spare on all seven days digests to '1089a547' wherever it appears. */
    const PINNED = {
        weeklyRoster: ['1089a547', '1eabcfbc', 'baa733f8', '45a0efd8', 'b402c7d5', '4de0e2e6', '1089a547', 'b9e0c3bb', '3cc3f934', '2f2d51b0',
                       '790b1ee8', '1089a547', 'da69c2a2', 'dbebf081', '078d038f', 'edc96eb1', '1089a547', 'e04d76a0', '4fb50022', '45adc273'],
        cea2027Roster: ['1089a547', 'a5add900', 'b748f132', 'ea8e5c83', '166eb683', '1089a547', '6177d61e', 'f8467b42', '3447fa82', 'e08909a3', '1089a547', '430618e0', 'a77d8f8d',
                        '8024b043', '01063e31', '1089a547', '19b65454', 'ca6874dc', 'fdf11292', '5c67d22d', '1089a547', '00753afc', 'c70d8b63', '5830aa74', '206dabd4', '76eb66c7'],
        bilingualRoster: ['1089a547', '45a0fabe', 'd8aabddb', '32db854e', '57d55631', '5a8850a7', '51b43c2c', '1089a547'],
        fixedRoster: ['cc3c67d4', '036722bc', '005e3a19', '036722bc'],   // 4 is 2's week; its bank holidays differ (below)
        cesRoster: ['5f974d01', 'abdac8bd', 'a72314b0', '1089a547', '7f51ec7e', '9b06e81f', '719872fb', 'efc75714', '1089a547', 'e6afee3f'],
        dispatcherRoster: ['b5d10c52', 'ceeca403', '787c08de', '52f118ff', 'efd0ff79', 'f8b3ec7b', 'ec1a9db3', '1efb4600', '4e9ea548', '697433ff'],
    };

    test('every week in force reads as it did', () => {
        const edited = [];
        for (const [name, digests] of Object.entries(PINNED)) {
            digests.forEach((want, i) => {
                const week = TABLES[name][i + 1];
                if (!week || digest(week) !== want) edited.push(`${name} week ${i + 1}`);
            });
        }
        assert.deepEqual(edited, [],
            `these weeks were edited in place, which redraws every past date they cover:\n  ${edited.join('\n  ')}\n`
            + 'Bring a new base roster in as a NEW table and roster type, and move members onto it with a dated\n'
            + 'rosterChanges entry (roster-cycle-data.js header). Update a digest only for a cell that was always wrong.');
    });

    test('and the fixed patterns that rest on bank holidays are the ones they were', () => {
        // A week of seven cells cannot say it, so the digests above cannot see it: a pattern added to this
        // list redraws every past bank holiday of everyone on it, exactly as an edited week would.
        assert.deepEqual([...FIXED_PATTERNS_RESTING_ON_BANK_HOLIDAYS], [4],
            'a fixed line that changes how it treats bank holidays is a NEW pattern and a dated rosterChanges entry');
    });

    test('and the constants that place each cycle in time are unchanged', () => {
        const placed = Object.fromEntries(['MAIN', 'CEA2027', 'BILINGUAL', 'CES', 'DISPATCHER'].map(k => [k,
            `${CONFIG[`${k}_ROSTER_WEEKS`]} weeks from ${formatISO(CONFIG[`${k}_ROSTER_REFERENCE_DATE`])}`]));
        assert.deepEqual(placed, {
            MAIN: '20 weeks from 2026-02-08', CEA2027: '26 weeks from 2027-01-17',   // moves with the start day until somebody is on it
            BILINGUAL: '8 weeks from 2026-02-15',
            CES: '10 weeks from 2026-02-15', DISPATCHER: '10 weeks from 2026-02-01',
        }, 'a cycle length or a reference Sunday moves every past date of every member on that cycle');
    });

    test('and each roster type still reads the table it always has', () => {
        for (const [type, table] of /** @type {[string, any][]} */ ([['main', weeklyRoster], ['cea2027', cea2027Roster], ['bilingual', bilingualRoster],
            ['fixed', fixedRoster], ['ces', cesRoster], ['dispatcher', dispatcherRoster]])) {
            assert.equal(getRosterForMember({ rosterType: type, currentWeek: 1 }).data, table,
                `pointing '${type}' at another table redraws every past date of every member on it`);
        }
    });
});


// Shift classification — isEarlyShift, isNightShift, getShiftClass

test('isEarlyShift / isNightShift: each side of the threshold', () => {
    assert.ok(isEarlyShift('04:00-12:00'), '04:00-12:00 is an early shift');
    assert.equal(isEarlyShift('11:00-19:00'), false, '11:00-19:00 is not an early shift (starts at threshold)');
    assert.ok(isNightShift('21:00-05:00'), '21:00-05:00 is a night shift');
    assert.equal(isNightShift('14:00-22:00'), false, '14:00-22:00 is not a night shift');
    // A value that is not a time is neither (break-it report, 25 Dec 2026): answering true for every one of them passed.
    for (const notATime of ['RD', 'SPARE', 'AL', '', 'TRG 06:00-14:00']) {
        assert.equal(isEarlyShift(notATime), false, `"${notATime}" is not an early shift`);
        assert.equal(isNightShift(notATime), false, `"${notATime}" is not a night shift`);
    }
});

test('getShiftClass: an early, night and late shift each return their class', () => {
    assert.equal(getShiftClass('06:00-14:00'), 'early-shift', 'early shift returns "early-shift"');
    assert.equal(getShiftClass('22:00-06:00'), 'night-shift', 'night shift returns "night-shift"');
    assert.equal(getShiftClass('14:00-22:00'), 'late-shift', 'late shift returns "late-shift"');
});

// The "fixed early or late" member setting was REMOVED (owner, 24 Dec 2026; reopened only by a starter whose badge it gets
// wrong). Ask Gareth before a member's row may choose the colour again.
test('a shift is early or late by its START alone: nothing on a member\'s row can force it (owner, 24 Dec 2026)', () => {
    const ask = /** @type {any} */ ({ getShiftKind, getShiftClass, shiftBadgeParts });
    for (const [time, kind, forced] of [['14:00-22:00', 'late', 'early'], ['06:00-14:00', 'early', 'late']]) {
        const row = { ...teamMembers[0], permanentShift: forced };
        assert.equal(ask.getShiftKind(time, row), kind);
        assert.equal(ask.getShiftClass(time, row), `${kind}-shift`);
        assert.deepEqual(ask.shiftBadgeParts(time, row), shiftBadgeParts(time));
    }
});

// The day's colour for every value that is not a time (test audit, 22 Dec 2026). Only the three timed classes and the
// Other family were asked here. With a bilingual line's OFF no longer a rest day — it fell through to "unknown-day",
// so every OFF on every bilingual member's month lost the rest-day grey — this file and the renderer's, the day panel's
// and the keyboard's suites all passed.
test('getShiftClass: each day that is not a time has its own class — and a bilingual OFF is a rest day', (t) => {
    const warned = t.mock.method(console, 'warn', () => {});
    assert.deepEqual(['RD', 'OFF', 'SPARE', 'RDW', 'AL', 'SICK'].map(getShiftClass),
        ['rest-day', 'rest-day', 'spare-day', 'rdw-day', 'al-day', 'sick-day']);
    assert.equal(warned.mock.callCount(), 0, 'none of them is an unknown value');
    assert.equal(getShiftClass('LATE'), 'unknown-day', 'a value the app does not know is drawn as unknown, never as a shift');
    assert.equal(warned.mock.callCount(), 1, 'and says so on the console, once');
});

test('getShiftClass: every training grammar form returns "other-day" (never unknown-day)', () => {
    for (const v of ['TRG', 'IND', 'ASSESS', 'TRG RDW', 'ASSESS RDW', 'IND 08:00-16:00', 'TRG RDW 08:00-16:00']) {
        assert.equal(getShiftClass(v), 'other-day', v);
    }
});

// ── `showTime`: the badge says WHAT, not what KIND (v22.21) ─────────────────────────────────────
// Admin's Change-a-Shift week grid showed `☀️ EARLY` and nothing else, so what an admin needs to
// decide whether to change a day — what the person is rostered to work — was missing. Owner report:
// "you can't see the default shift time as reference, only early or late."
//
// An option, rather than a second badge builder, because two builders drift. The direction that
// matters is the DEFAULT: every existing caller — the calendar cell, the month legend, Team View —
// must render exactly as before, since a calendar cell prints the time beside the badge already.

// ── THE BADGE HAS ONE DECLARATION, AND TWO CONSUMERS (v22.69) ───────────────────────────────────
// `getShiftBadge` returns MARKUP, which the calendar's day-detail panel cannot use: writing markup
// out of a `data-` attribute is how an attribute becomes an injection surface. So the panel builds
// real elements from `shiftBadgeParts`, and `getShiftBadge` builds its HTML from the same function.
//
// The risk this pins is drift: a shift one colour in the grid and another in the panel that
// describes it, which no behavioural test asserts. Driven over every KIND rather than a sample, so
// a tenth badge cannot be added to one and not the other.
test('each shift kind keeps its established colour, icon and word', () => {
    // A LITERAL TABLE, deliberately. The parity test below proves the two builders AGREE — and since
    // they share a source, agreement is cheap: a mutation changing SPARE from purple to the rest-day
    // grey passed it, because both consumers changed together. Agreement is not correctness.
    //
    // These pairings are the app's visual vocabulary — staff read them daily and the guides print
    // them — so they are contract, not implementation detail. The icon and the word are the same
    // contract (the shift-types table in CLAUDE.md), so they are pinned here too.
    const EXPECTED = {
        RD: ['badge-rest', '🏠', 'Rest'], OFF: ['badge-rest', '🏠', 'Rest'], SPARE: ['badge-spare', '📋', 'Spare'],
        RDW: ['badge-rdw', '💼', 'RDW'], AL: ['badge-al', '🏖️', 'AL'], SICK: ['badge-sick', '🪑', 'Absent'],
        TRG: ['badge-other', '🏷️', 'Train'],
        '06:30-15:00': ['badge-early', '☀️', 'Early'], '14:00-22:00': ['badge-late', '🌙', 'Late'],
        '22:00-06:00': ['badge-night', '🦉', 'Night'], 'not-a-shift': ['badge-unknown', '❓', 'Unknown'],
    };
    for (const [shift, want] of Object.entries(EXPECTED)) {
        const { cls, emoji, word } = shiftBadgeParts(shift);
        assert.deepEqual([cls, emoji, word], want, `'${shift}' changed its badge`);
    }
});

test('only a TIMED kind may trade its word for the time', () => {
    // `timed` is what lets the day panel show `☀️ 06:20-14:50 → ☀️ 06:30-15:00` instead of
    // `☀️ EARLY → ☀️ EARLY`: a time tweak, probably the commonest change there is, otherwise reads
    // as "nothing changed" directly under a headline saying it did.
    for (const t of ['06:30-15:00', '14:00-22:00', '22:00-06:00']) {
        assert.equal(shiftBadgeParts(t).timed, true, `'${t}' is a timed shift`);
    }
    for (const k of ['RD', 'SPARE', 'AL', 'SICK', 'RDW', 'TRG', 'not-a-shift']) {
        assert.ok(!shiftBadgeParts(k).timed,
            `'${k}' has no time to show, so the panel would print the raw value as its label`);
    }
});

test('shiftBadgeParts and getShiftBadge agree on every shift kind', () => {
    const KINDS = ['RD', 'OFF', '', 'SPARE', 'RDW', 'AL', 'SICK', 'TRG', 'IND', 'MEET',
                   '06:30-15:00', '14:00-22:00', '22:00-06:00', 'not-a-shift'];
    for (const k of KINDS) {
        const { cls, emoji, word } = shiftBadgeParts(k);
        const html = getShiftBadge(k);
        assert.ok(html.includes(`shift-badge ${cls}`),
            `getShiftBadge('${k}') does not carry the class shiftBadgeParts reports (${cls}) — the `
            + 'grid and the day panel would colour the same shift differently');
        assert.ok(html.includes(`>${emoji}</span>`),
            `emoji mismatch for '${k}': parts say ${emoji}`);
        assert.ok(html.includes(`<span>${word}</span>`),
            `word mismatch for '${k}': parts say ${word}`);
    }
});

// ── 🪑 IS THE ABSENCE EMOJI — DO NOT CHANGE (CLAUDE.md, the architecture table) ──────────────────────
// Absence covers sickness, childcare, bereavement and every other reason, and the reason is never
// stored. A face with a thermometer (🤒) on a colleague's day says "ill" — a health fact about a named
// person, shown to everyone who can open the calendar, which is a GDPR problem the app was built to
// avoid. Changing it is the owner's decision alone ("always ask Gareth"). Until 20 Dec 2026 nothing
// held it: a hygiene audit swapped 🪑 for 🤒 in shiftBadgeParts and every suite stayed green.
describe('🪑 is the absence emoji everywhere a day is drawn — never an illness face (GDPR)', () => {
    test('the calendar badge: shiftBadgeParts and getShiftBadge give SICK the chair', () => {
        assert.equal(shiftBadgeParts('SICK').emoji, '🪑',
            'the absence badge must stay 🪑 — an illness emoji states a health fact the app never records; ask the owner first');
        assert.match(getShiftBadge('SICK'), />🪑<\/span>/);
        assert.equal(shiftBadgeParts('SICK').word, 'Absent');
    });

    test('every other place that draws an absence uses the chair too', () => {
        // Each is a source of the absence glyph that is not built from shiftBadgeParts, so the test
        // above cannot see it: the glossary's entry, Admin's preview line and the pages' headings and badge key. (The
        // Team Week View's cell is, and calendar-team-view.test.mjs reads what it draws.)
        const SOURCES = [
            ['glossary.js', /term: 'Absent', icon: '([^']+)'/],
            ['admin-sick.js', /return `(\S+) <strong>\$\{\w+\}<\/strong>/],
            ['admin.html', /<h2[^>]*><span aria-hidden="true">([^<]+)<\/span> Record Absence<\/h2>/],
            ['staff-guide.html', /<span class="sb sb-absent">(\S+) Absent<\/span>/],
        ];
        for (const [file, re] of SOURCES) {
            const m = re.exec(readFileSync(new URL(file, REPO_ROOT_URL), 'utf8'));
            assert.ok(m, `${file}: the absence glyph's line was not found — re-point this test at where it moved`);
            // glossary.js writes it as escapes; compare the character, not the spelling.
            const glyph = m[1].replace(/\\u([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
            assert.equal(glyph, '🪑', `${file} draws an absence as ${glyph} — it must stay 🪑 (GDPR: never imply illness)`);
        }
    });

    test('no served file draws an illness face — outside a comment that names the rule', () => {
        const ILLNESS = /🤒|🤕|🤧|😷|🤢|🤮/u;
        // A page by its own reader (lib/source-scan.mjs): the bare pattern took the CSP line's `https://*.googleapis.com`
        // for a comment opening, and a face on a page went unseen once any comment followed it (test audit, 22 Dec 2026).
        const strip = (/** @type {string} */ t) => blockCommentsOut(t.replace(/<!--[\s\S]*?-->/g, ''))
            .split('\n').map(l => l.replace(/(^|\s)\/\/.*$/, '')).join('\n');
        const files = readdirSync(REPO_ROOT_URL).filter(f => /\.(?:js|html|css|json)$/.test(f));
        assert.ok(files.length > 300, `only ${files.length} served files read`);
        assert.match(strip('<!DOCTYPE html><meta content="connect-src https://*.googleapis.com">\n<p>🤒</p>\n<style>/* a note */</style>'), ILLNESS, 'a page is not read past its CSP line');
        const bad = files.filter(f => ILLNESS.test(strip(readFileSync(new URL(f, REPO_ROOT_URL), 'utf8'))));
        assert.deepEqual(bad, [], 'an illness emoji implies a health reason for a named colleague\'s day, which the '
            + 'app never records — absence is 🪑 (CLAUDE.md; ask the owner before changing it)');
    });
});

test('every badge kind has a colour class, an emoji and a word — colour is never alone', () => {
    // The app's WCAG 1.4.1 rule: a badge never carries meaning in colour alone. The panel's pill
    // reuses these parts, so a kind that lost its word would become colour-only there too.
    for (const k of ['RD', 'SPARE', 'RDW', 'AL', 'SICK', 'TRG', '06:30-15:00', '22:00-06:00', 'xx']) {
        const p = shiftBadgeParts(k);
        assert.match(p.cls, /^badge-[a-z]+$/, `no colour class for '${k}'`);
        assert.ok(p.emoji && p.emoji.length > 0, `no emoji for '${k}'`);
        assert.ok(p.word && p.word.length > 0, `no word for '${k}' — the badge would be colour alone`);
    }
});

test('getShiftBadge showTime: a worked shift shows its TIME instead of Early/Late/Night', () => {
    assert.match(getShiftBadge('06:20-14:20', { showTime: true }), />06:20-14:20</);
    assert.match(getShiftBadge('06:20-14:20', { showTime: true }), /badge-early/, 'still classified');
    assert.match(getShiftBadge('06:20-14:20', { showTime: true }), /☀️/, 'and still carries the icon');
    assert.match(getShiftBadge('14:30-22:00', { showTime: true }), />14:30-22:00</);
    assert.match(getShiftBadge('14:30-22:00', { showTime: true }), /badge-late/);
    assert.match(getShiftBadge('22:00-06:00', { showTime: true }), />22:00-06:00</);
    assert.match(getShiftBadge('22:00-06:00', { showTime: true }), /badge-night/);
    // The word is not lost — it moves into the accessible name, which a screen reader gets and
    // which the icon (aria-hidden) never gave it in the first place.
    assert.match(getShiftBadge('06:20-14:20', { showTime: true }), /<span class="visually-hidden">Early shift, 06:20 to 14:20<\/span>/);
    assert.match(getShiftBadge('22:00-06:00', { showTime: true }), /<span class="visually-hidden">Night shift, 22:00 to 06:00<\/span>/);
});

// THE WHOLE BADGE, CHARACTER FOR CHARACTER (break-it report, 25 Dec 2026). Every check above looks for a piece of it,
// so a stray character after the badge, drawn on every day of every page, passed them all.
test('getShiftBadge: the markup is exactly an icon and a label inside one badge, and nothing after it', () => {
    assert.equal(getShiftBadge('RD'), '<span class="shift-badge badge-rest"><span aria-hidden="true">🏠</span><span>Rest</span></span>');
    assert.equal(getShiftBadge('06:20-14:20'), '<span class="shift-badge badge-early"><span aria-hidden="true">☀️</span><span>Early</span></span>');
    assert.equal(getShiftBadge('06:20-14:20', { showTime: true }),
        '<span class="shift-badge badge-early"><span aria-hidden="true">☀️</span><span aria-hidden="true">06:20-14:20</span><span class="visually-hidden">Early shift, 06:20 to 14:20</span></span>');
});

// WHAT COUNTS AS A SHIFT TIME had no test of its own (break-it report, 25 Dec 2026): the pattern with its start or its
// end left open, or refusing an hour written with one digit, passed this file and the twenty-five others asked.
test('SHIFT_TIME_REGEX: a start and an end on the clock, the whole value and nothing round it', () => {
    for (const [value, want, why] of /** @type {[string, boolean, string][]} */ ([
        ['06:00-14:00', true, 'the usual form'],
        ['6:00-14:00', true, 'an hour may be one digit at the start'],
        ['06:00-4:00', true, 'and at the end'],
        ['23:59-00:00', true, 'the last minute of the day, to midnight'],
        ['24:00-08:00', false, 'there is no hour 24'],
        ['06:60-14:00', false, 'nor minute 60'],
        ['x06:00-14:00', false, 'nothing before it'],
        ['06:00-14:00x', false, 'nothing after it'],
        ['TRG 06:00-14:00', false, 'an Other day with times is not a time'],
        ['06:00-14:00 RDW', false, 'nor one with the RDW marker'],
        ['06:00', false, 'one time is not a shift'],
        ['', false, 'nor is nothing'],
    ])) assert.equal(SHIFT_TIME_REGEX.test(value), want, `"${value}": ${why}`);
});

test('getShiftBadge showTime: a value with no time is untouched — its word IS the information', () => {
    for (const v of ['RD', 'OFF', 'SPARE', 'AL', 'SICK', 'RDW', 'TRG', 'IND 08:00-16:00', 'nonsense']) {
        assert.equal(getShiftBadge(v, { showTime: true }), getShiftBadge(v),
            `${v} has no time to show, so the option must change nothing`);
    }
});

test('getShiftBadge: the DEFAULT is byte-identical — the calendar must not move', () => {
    // The load-bearing half. `showTime` was added for ONE caller; every other surface renders the
    // classification and a regression there would be silent, because a badge is a badge.
    for (const v of ['06:20-14:20', '14:30-22:00', '22:00-06:00', 'RD', 'AL', 'SPARE']) {
        assert.equal(getShiftBadge(v), getShiftBadge(v, {}), 'an empty options object is the default');
        assert.equal(getShiftBadge(v), getShiftBadge(v, { showTime: false }));
        assert.doesNotMatch(getShiftBadge(v), /aria-label/, 'and the default adds no label');
    }
    assert.match(getShiftBadge('06:20-14:20'), />Early</);
    assert.match(getShiftBadge('14:30-22:00'), />Late</);
    assert.match(getShiftBadge('22:00-06:00'), />Night</);
});

test('getShiftBadge: Other-family flavours get 🏷️ + the SHORT word (Train/Ind/Assess)', () => {
    assert.match(getShiftBadge('TRG'),    /badge-other/);
    assert.match(getShiftBadge('TRG'),    /🏷️/);
    assert.match(getShiftBadge('TRG'),    />Train</);
    assert.match(getShiftBadge('IND'),    />Ind</);
    assert.match(getShiftBadge('ASSESS'), />Assess</);
    assert.match(getShiftBadge('MEET'),   />Meet</);   // Meeting flavour (roster "MTG")
    // RDW/timed variants keep the same flavour badge — the detail lives in the hours slot / tap label
    assert.match(getShiftBadge('TRG RDW'),            />Train</);
    assert.match(getShiftBadge('IND 08:00-16:00'),    />Ind</);
    // and never the ❓ Unknown fallthrough
    assert.doesNotMatch(getShiftBadge('TRG RDW'), /badge-unknown/);
});

// getShiftKind

test('getShiftKind: each boundary of the early, late and night bands', () => {
    for (const [shift, kind, title] of [
        ['04:00-12:00', 'early', '04:00 start is early (lower boundary)'],
        ['10:59-18:59', 'early', '10:59 start is early (upper boundary)'],
        ['11:00-19:00', 'late', '11:00 start is late (boundary)'],
        ['20:59-04:59', 'late', '20:59 start is late (upper boundary)'],
        ['21:00-05:00', 'night', '21:00 start is night (boundary)'],
        ['03:59-11:59', 'night', '03:59 start is night (wraps past midnight)'],
    ]) assert.equal(getShiftKind(shift), kind, title);
});

// getRosterForMember

test('getRosterForMember: each roster type reads its OWN table and cycle — and a dated move reads the new one', () => {
    // Identity, not shape: a type routed to another grade's table draws every one of its members off the wrong
    // rota with nothing to say so, because every table is a valid rota.
    // The week label the Calendar prints beside the month (calendar-renderer.js) comes with it.
    for (const [rosterType, data, cycleLength, weekPrefix] of /** @type {[string, any, number, string][]} */ ([
        ['main', weeklyRoster, CONFIG.MAIN_ROSTER_WEEKS, 'CEA Week'], ['cea2027', cea2027Roster, CONFIG.CEA2027_ROSTER_WEEKS, 'CEA Week'], ['bilingual', bilingualRoster, CONFIG.BILINGUAL_ROSTER_WEEKS, 'BL Week'],
        ['ces', cesRoster, CONFIG.CES_ROSTER_WEEKS, 'CES Week'], ['dispatcher', dispatcherRoster, CONFIG.DISPATCHER_ROSTER_WEEKS, 'Dispatch Week'],
        ['fixed', fixedRoster, 1, ''],
    ])) {
        const r = getRosterForMember(inventedRow({ rosterType }));
        assert.deepEqual([r.type, r.data === data, r.cycleLength, r.weekPrefix], [rosterType, true, cycleLength, weekPrefix], rosterType);
    }
    const moving = inventedRow({ rosterChanges: [{ from: new Date(2026, 6, 1), rosterType: 'ces', currentWeek: 4 }] });
    assert.equal(getRosterForMember(moving, d(2026, 6, 30)).data, weeklyRoster, 'before the move: the base table');
    assert.equal(getRosterForMember(moving, d(2026, 7, 1)).data, cesRoster, 'from the move: the new table');
});

// getWeekNumberForDate

// Pinned exact values. The main roster's reference date is Sun 8 Feb 2026, where a member's `currentWeek` IS the
// week; the noon helper avoids DST issues. INVENTED members on the line each case needs
// (test-fixtures/invented-members.mjs): the arithmetic is the rule under test, not any colleague's row.
test('getWeekNumberForDate: the main roster, from its reference date — either side, eight weeks on, and both wraps', () => {
    for (const [week, date, want, why] of /** @type {[number, Date, number, string][]} */ ([
        [3, d(2026, 2, 8), 3, 'on the reference date the week is currentWeek'],
        [3, d(2026, 2, 15), 4, 'one week after'],
        [3, d(2026, 2, 1), 2, 'one week before'],
        [3, d(2026, 4, 5), 11, 'eight weeks after'],
        [20, d(2026, 2, 8), 20, 'the last week, on the reference date'],
        [20, d(2026, 2, 15), 1, 'past the cycle end wraps to week 1'],
        [1, d(2026, 2, 8), 1, 'the first week, on the reference date'],
        [1, d(2026, 2, 1), 20, 'back before the reference wraps to week 20'],
    ])) assert.equal(getWeekNumberForDate(date, inventedRow({ currentWeek: week })), want, `week ${week}: ${why}`);
});

// CES roster — separate reference date (Sun 15 Feb 2026, CES Week 1)
const CES_WEEK_1 = inventedRow({ rosterType: 'ces', role: 'CES', currentWeek: 1 });

test('getWeekNumberForDate: CES week 1 on its own reference date, a week after, and a week before', () => {
    assert.equal(getWeekNumberForDate(d(2026, 2, 15), CES_WEEK_1), 1, 'on the CES reference date (15 Feb 2026) → week 1');
    assert.equal(getWeekNumberForDate(d(2026, 2, 22), CES_WEEK_1), 2, 'one week after the CES reference (22 Feb 2026) → week 2');
    // CES cycle is 10 weeks.  Week 1 minus 1 = week 10.
    assert.equal(getWeekNumberForDate(d(2026, 2, 8), CES_WEEK_1), 10, 'one week before the CES reference (8 Feb 2026) → wraps to week 10');
});

// EVERY ROTATING CYCLE IS COUNTED FROM ITS OWN SUNDAY, OVER ITS OWN LENGTH (test audit, 22 Dec 2026). The two tests
// above place the main and the CES cycles; nothing placed the bilingual or the Dispatcher one. "The constants that place
// each cycle in time are unchanged" (below) holds the four dates and lengths, not the lookup that reads them: with the
// Dispatcher cycle counted from the MAIN roster's Sunday every Dispatcher's days were a week out on every page, and
// with the bilingual one counted from it every bilingual member's were, and each time this file and the fourteen other
// suites that read a Dispatcher's day (868 tests) passed. Each row here is a different Sunday or a different length,
// so no type can borrow another's and agree.
test('getWeekNumberForDate: each rotating cycle is counted from its OWN reference Sunday, and wraps at its OWN length', () => {
    const placed = /** @type {[string, Date, number][]} */ ([
        ['main', d(2026, 2, 8), 20], ['cea2027', d(2027, 1, 17), 26], ['bilingual', d(2026, 2, 15), 8], ['ces', d(2026, 2, 15), 10], ['dispatcher', d(2026, 2, 1), 10],
    ]);
    for (const [rosterType, ref, length] of placed) {
        assert.equal(formatISO(CONFIG[`${rosterType.toUpperCase()}_ROSTER_REFERENCE_DATE`]), formatISO(ref), `premise: ${rosterType}'s reference Sunday`);
        assert.equal(CONFIG[`${rosterType.toUpperCase()}_ROSTER_WEEKS`], length, `premise: ${rosterType}'s cycle length`);
        const on = (/** @type {number} */ currentWeek, /** @type {number} */ weeksOn) =>
            getWeekNumberForDate(new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() + 7 * weeksOn, 12), inventedRow({ rosterType, currentWeek }));
        assert.equal(on(3, 0), 3, `${rosterType}: on its reference Sunday the week is currentWeek`);
        assert.equal(on(3, 1), 4, `${rosterType}: the Sunday after`);
        assert.equal(on(3, -1), 2, `${rosterType}: the Sunday before`);
        assert.equal(on(length, 1), 1, `${rosterType}: past week ${length} the cycle starts again`);
        assert.equal(on(1, -1), length, `${rosterType}: before week 1 is week ${length}`);
        assert.equal(on(1, length), 1, `${rosterType}: a whole cycle on is the same week`);
        // Saturday is the last day of the week that began on the reference Sunday; the next day starts week 2.
        assert.equal(getWeekNumberForDate(new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() + 6, 12), inventedRow({ rosterType, currentWeek: 1 })), 1, `${rosterType}: Saturday is still that week`);
    }
    // One date, an answer each: on Sunday 15 February 2026 week 1 of each cycle has moved on by a different amount.
    const sameDay = Object.fromEntries(placed.map(([rosterType]) =>
        [rosterType, getWeekNumberForDate(d(2026, 2, 15), inventedRow({ rosterType, currentWeek: 1 }))]));
    assert.deepEqual(sameDay, { main: 2, cea2027: 5, bilingual: 1, ces: 1, dispatcher: 3 });
});

// YEARS OUT, AND THROUGH THE CLOCK CHANGES (break-it report, 25 Dec 2026). Every case above is within weeks of a
// reference Sunday, where a day counted a fraction short still rounds to the right week: a day taken as 1,001
// seconds to the thousand passed this whole file, and put every week from the summer of 2027 one out. And this lane
// runs in UTC, which has no clock change, so the hour a London summer takes off the count was met only by the one CI
// lane that happens to run west of UTC. Both zones here, whatever zone the run is in.
test('getWeekNumberForDate: the rotation holds its place to the end of the navigable years, in a London summer and winter', () => {
    const was = process.env.TZ;
    // Each reference Sunday's calendar date, read in the zone the module built it in: the zone changes below.
    const placed = ['main', 'cea2027', 'bilingual', 'ces', 'dispatcher'].map(rosterType => {
        const ref = CONFIG[`${rosterType.toUpperCase()}_ROSTER_REFERENCE_DATE`];
        return { rosterType, y: ref.getFullYear(), m: ref.getMonth(), day: ref.getDate(), length: CONFIG[`${rosterType.toUpperCase()}_ROSTER_WEEKS`] };
    });
    try {
        for (const zone of [was, 'Europe/London']) {
            if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone;
            for (const { rosterType, y, m, day, length } of placed) {
                const row = inventedRow({ rosterType, currentWeek: 1 });
                const winter = new Date(y, m, day, 12).getTimezoneOffset();
                // Every Sunday and every Saturday from the reference to the last day anybody can open.
                let weeks = 0, summer = 0;
                for (let n = 0; ; n++) {
                    const sunday = new Date(y, m, day + 7 * n, 12);
                    if (sunday.getFullYear() > CONFIG.MAX_YEAR) break;
                    const saturday = new Date(y, m, day + 7 * n + 6, 12);
                    const want = (n % length) + 1;
                    assert.equal(getWeekNumberForDate(sunday, row), want, `${rosterType}, ${zone}: Sunday ${formatISO(sunday)}, ${n} weeks on`);
                    assert.equal(getWeekNumberForDate(saturday, row), want, `${rosterType}, ${zone}: Saturday ${formatISO(saturday)}, the same week`);
                    weeks++;
                    if (sunday.getTimezoneOffset() !== winter) summer++;
                }
                assert.ok(weeks > 3 * 52, `premise: ${rosterType} is followed for years (${weeks} weeks)`);
                if (zone === 'Europe/London') assert.ok(summer > 100, `premise: ${summer} of those Sundays are on the other side of a clock change`);
            }
        }
    } finally { if (was === undefined) delete process.env.TZ; else process.env.TZ = was; }
});

// …and a member's DAY follows it: the lookup every page reads (`getBaseShift`), on the Monday after each reference
// Sunday, is that table's own week for the member — and a week later the next week's.
test('getBaseShift: a member on week 1 of each rotating cycle reads that cycle\'s week 1 in its reference week, then week 2', () => {
    for (const [rosterType, table, ref] of /** @type {[string, any, Date][]} */ ([
        ['main', weeklyRoster, d(2026, 2, 8)], ['cea2027', cea2027Roster, d(2027, 1, 17)], ['bilingual', bilingualRoster, d(2026, 2, 15)],
        ['ces', cesRoster, d(2026, 2, 15)], ['dispatcher', dispatcherRoster, d(2026, 2, 1)],
    ])) {
        const member = inventedRow({ rosterType, currentWeek: 1 });
        const week = (/** @type {number} */ weeksOn) => ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map((_, i) =>
            getBaseShift(member, new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() + 7 * weeksOn + i, 12)));
        const row = (/** @type {number} */ n) => ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map(k => table[n][k] || 'RD');
        assert.deepEqual(week(0), row(1), `${rosterType}: the reference week is week 1 of its own table`);
        assert.deepEqual(week(1), row(2), `${rosterType}: the week after is week 2`);
        assert.notDeepEqual(row(1), row(2), `premise: ${rosterType}'s weeks 1 and 2 differ, so a week out is seen`);
    }
});

// resolveMemberRoster — scheduled roster transitions

test('resolveMemberRoster: returns member unchanged when no rosterChanges', () => {
    const member = { name: 'X', rosterType: 'main', currentWeek: 3 };
    assert.strictEqual(resolveMemberRoster(member, d(2026, 7, 1)), member);
});

test('resolveMemberRoster: one change — base fields before it, the change from its from date (inclusive)', () => {
    const member = {
        name: 'X', rosterType: 'fixed', currentWeek: 1,
        rosterChanges: [{ from: new Date(2026, 6, 1), rosterType: 'ces', currentWeek: 4 }],
    };
    const before = resolveMemberRoster(member, d(2026, 6, 30)); // 30 Jun — before 1 Jul
    assert.deepEqual([before.rosterType, before.currentWeek], ['fixed', 1]);
    const on = resolveMemberRoster(member, d(2026, 7, 1)); // 1 Jul — on the boundary
    assert.deepEqual([on.rosterType, on.currentWeek], ['ces', 4]);
});

// ── TWO OR MORE CHANGES: WHICH ONE WINS ───────────────────────────────────────────────────────
// The expensive direction is resolving to the EARLIER move: the member is then drawn, paid and
// rostered off a link they left, on every page, for every date after the second move — and
// nothing errors, because the earlier entry is a real roster the app renders perfectly.
// Inverting the comparison in `resolveMemberRoster` left the whole suite green before these cases
// existed, because when they were written no member carried two entries; the live roster cannot be
// relied on to (two members do today), so the rule is pinned on fixtures.

/** Two changes: fixed week 2 from 1 Jun, then CES week 4 from 1 Jul. */
const twoChanges = () => ({
    name: 'X', rosterType: 'main', currentWeek: 3,
    rosterChanges: [
        { from: new Date(2026, 5, 1), rosterType: 'fixed', currentWeek: 2 },  // 1 Jun
        { from: new Date(2026, 6, 1), rosterType: 'ces',   currentWeek: 4 },  // 1 Jul
    ],
});

test('resolveMemberRoster: with TWO changes past, the LATER one wins; between them, only the FIRST applies', () => {
    const after = resolveMemberRoster(twoChanges(), d(2026, 9, 15)); // well after both
    assert.deepEqual([after.rosterType, after.currentWeek], ['ces', 4]);
    const between = resolveMemberRoster(twoChanges(), d(2026, 6, 30)); // 30 Jun — after the first, before the second
    assert.deepEqual([between.rosterType, between.currentWeek], ['fixed', 2]);
});

test('resolveMemberRoster: the SECOND change is inclusive on its own from date', () => {
    // The boundary the first-change test already pins, asserted where it can be got wrong a
    // second way: on 1 Jul the later entry must take over, not merely become eligible.
    const member = twoChanges();
    assert.equal(resolveMemberRoster(member, d(2026, 7, 1)).rosterType, 'ces');
    // A midnight date object, not the noon one `d` builds — `from` is compared at midnight.
    assert.equal(resolveMemberRoster(member, new Date(2026, 6, 1)).rosterType, 'ces');
    assert.equal(resolveMemberRoster(member, new Date(2026, 5, 30, 23, 59, 59)).rosterType, 'fixed');
});

test('resolveMemberRoster: an OUT-OF-ORDER array still resolves to the latest applicable change', () => {
    // The contract says sorted ascending and a separate test holds the real roster to it, but
    // nothing stops an author writing two entries the wrong way round — and the consequence
    // would be a silently wrong link rather than an error. The lookup is order-independent by
    // construction (v16.19); this is the behaviour, pinned, not an invitation to unsort.
    const later  = { from: new Date(2026, 6, 1), rosterType: 'ces',   currentWeek: 4 };
    const earlier = { from: new Date(2026, 5, 1), rosterType: 'fixed', currentWeek: 2 };
    const member = { name: 'X', rosterType: 'main', currentWeek: 3, rosterChanges: [later, earlier] };
    assert.equal(resolveMemberRoster(member, d(2026, 9, 15)).rosterType, 'ces');
    assert.equal(resolveMemberRoster(member, d(2026, 9, 15)).currentWeek, 4);
    // …and the mid-window answer is the earlier one, whichever order they were written in.
    assert.equal(resolveMemberRoster(member, d(2026, 6, 30)).rosterType, 'fixed');
});

test('resolveMemberRoster: three changes, the last of them wins', () => {
    const member = {
        name: 'X', rosterType: 'main', currentWeek: 3,
        rosterChanges: [
            { from: new Date(2026, 2, 1), rosterType: 'fixed',      currentWeek: 1 },
            { from: new Date(2026, 5, 1), rosterType: 'ces',        currentWeek: 4 },
            { from: new Date(2026, 8, 1), rosterType: 'dispatcher', currentWeek: 7 },
        ],
    };
    const eff = resolveMemberRoster(member, d(2026, 12, 25));
    assert.equal(eff.rosterType, 'dispatcher');
    assert.equal(eff.currentWeek, 7);
});

test('getBaseShift follows the LATER of two changes, not the first', () => {
    const member = {
        name: 'X', rosterType: 'main', currentWeek: 3,
        rosterChanges: [
            { from: new Date(2026, 5, 1), rosterType: 'fixed', currentWeek: 1 },   // the 12:00–19:00 line
            { from: new Date(2026, 6, 1), rosterType: 'fixed', currentWeek: 2 },   // the Mon–Fri 09:00–16:00 line
        ],
    };
    const monday = d(2026, 9, 14); // a Monday, after both changes
    assert.equal(monday.getDay(), 1, 'precondition: the sample date is a Monday');
    assert.equal(getBaseShift(member, monday), '09:00-16:00');
    // Between the two, the first line is still in force.
    const midMonday = d(2026, 6, 15);
    assert.equal(midMonday.getDay(), 1, 'precondition: the mid-window date is a Monday');
    assert.equal(getBaseShift(member, midMonday), '12:00-19:00');
});

// B. Khalil — new CES starter on the CES rotation from his 9 Jun 2026 start (no fixed induction line).
// His line is the one that was vacant when he arrived (anchor 4), not G. Rotaru's, whose anchor his row
// wrongly shared until 10 Nov 2026 ("NO TWO PEOPLE ON ONE LINE", below). That week his own line is CES
// week 10; the early turns come a week later.
test('B. Khalil: pre-start RD, then the CES rotation (not a fixed line) from 9 Jun and across 1 Jul', () => {
    const k = teamMembers.find(m => m.name === 'B. Khalil');
    assert.ok(k, 'B. Khalil not found in teamMembers');
    assert.equal(getBaseShift(k, d(2026, 6, 8)), 'RD'); // 8 Jun — day before start
    assert.equal(resolveMemberRoster(k, new Date(2026, 5, 9)).rosterType, 'ces');   // on start
    assert.equal(getRosterForMember(k, d(2026, 6, 10)).type, 'ces'); // June already the CES roster
    assert.equal(getBaseShift(k, d(2026, 6, 10)), 'SPARE');          // Wed 10 Jun — CES week 10
    assert.equal(getBaseShift(k, d(2026, 6, 17)), '05:40-14:30');    // Wed 17 Jun — CES week-1 early shift
    // Works CES early shifts incl. some Saturdays (not a fixed 12:00-19:00 line).
    assert.equal(getBaseShift(k, d(2026, 6, 20)), '05:40-15:00'); // Sat 20 Jun — CES week-1 works the Saturday
    // Stays on the CES roster across the 1 July boundary.
    assert.equal(getRosterForMember(k, d(2026, 6, 30)).type, 'ces');
    assert.equal(getRosterForMember(k, d(2026, 7, 1)).type, 'ces');
    const jul = resolveMemberRoster(k, new Date(2026, 6, 1));
    assert.equal(jul.rosterType,  'ces');
    assert.equal(jul.currentWeek, 4, 'the anchor of the line that was vacant — 5 is G. Rotaru\'s');
});

// getBaseShift

// A whole week, written out by hand, for an INVENTED member. It asked one real member for one Saturday, which reads RD
// whatever the pattern says once that member has a start date after it.
test('getBaseShift: a fixed pattern puts each day on its own weekday, week after week — Monday to Friday worked, the weekend off', () => {
    for (const [pattern, turn] of /** @type {[number, string][]} */ ([[1, '12:00-19:00'], [2, '09:00-16:00']])) {
        const member = inventedRow({ rosterType: 'fixed', currentWeek: pattern });
        for (const sunday of [8, 15]) {   // Sun 8 and Sun 15 March 2026
            assert.deepEqual(Array.from({ length: 7 }, (_, i) => getBaseShift(member, d(2026, 3, sunday + i))),
                ['RD', turn, turn, turn, turn, turn, 'RD'], `pattern ${pattern}, the week from Sunday ${sunday} March`);
        }
    }
});

test('getBaseShift: startDate suppression — returns RD before member joins', () => {
    // An INVENTED joiner with startDate = new Date(2026, 3, 20) = 20 Apr 2026
    const member = inventedRow({ currentWeek: 5, startDate: new Date(2026, 3, 20) });
    const shiftBefore = getBaseShift(member, d(2026, 4, 19)); // 19 Apr 2026
    assert.equal(shiftBefore, 'RD', 'Expected RD for date before startDate');
    // On startDate itself — should return normal shift (not suppressed). Asserted against the SAME
    // member with the startDate removed, which skips the suppression branch altogether: `!== undefined`
    // stood here for years and could not fail, since getBaseShift always returns a string. The boundary
    // is swept across the whole roster in "a member's first day is theirs" at the end of this file.
    const roster = getBaseShift({ ...member, startDate: undefined }, d(2026, 4, 20));
    assert.equal(getBaseShift(member, d(2026, 4, 20)), roster, 'the join day is not suppressed');
});

// getBaseShift must guard a missing member before it reads member.startDate, or it throws a TypeError. Sibling helpers
// (getWeekNumberForDate, getRosterForMember, getALEntitlement) all guard !member.
test('getBaseShift: a null or undefined member returns RD without throwing', () => {
    for (const member of [null, undefined]) assert.equal(getBaseShift(member, d(2026, 3, 16)), 'RD', String(member));
});

// ── NOTHING READS A MEMBER'S DAY OFF THE PATTERN TABLES BUT getBaseShift (CLAUDE.md, the architecture table) ──
// `roster.data[week][day]` skips everything getBaseShift applies on the way: the start-date suppression, the
// Christmas rest days, the fixed patterns that rest on a bank holiday and every rosterChanges move. Until
// 20 Dec 2026 the rule was prose only — a hygiene audit added `roster.data[0][1]` to override-utils.js and every
// suite stayed green. Three shapes are refused, in code (comments are stripped first):
//   1. indexing a roster descriptor's `data` — `roster.data[…]`, `…Roster….data?.[…]`, `x.data[week…]`;
//   2. taking `data` out of getRosterForMember — the descriptor's other fields (`weekPrefix`, `cycleLength`)
//      are labels, and the Calendar's header reads them; `data` is the table itself;
//   3. importing a pattern table at all — each module that does is allowed below with what it reads.
describe('getBaseShift is the only way a member\'s day is read off the roster patterns', () => {
    const TABLES = /\b(?:weeklyRoster|cea2027Roster|fixedRoster|bilingualRoster|cesRoster|dispatcherRoster)\b/;
    /** Modules that may NAME a pattern table, each with why it is not a member's-day lookup. */
    const MAY_NAME_A_TABLE = {
        'roster-cycle-data.js': 'it DEFINES the tables',
        'roster-data.js': 'getPatternShift (behind getBaseShift) reads them, getRosterForMember hands out the descriptor, '
            + 'validateRosterPatterns checks their shape, and it re-exports them',
        'calendar-member.js': 'reads only the fixed patterns\' NAMES (Object.keys), to check a fixed member\'s pattern exists',
    };
    /** The one module that may take `data` out of getRosterForMember. */
    const MAY_DESTRUCTURE_DATA = new Set(['roster-data.js']);
    const DESCRIPTOR_INDEX = [/\b\w*roster\w*\s*\??\.\s*data\s*(?:\?\.)?\[/i, /\.data\s*(?:\?\.)?\[\s*(?:week|wk)\w*/i,
        /\bgetRosterForMember\s*\([^()]*\)\s*\??\.\s*data\b/];
    const DATA_OUT = /\{[^{}]*\bdata\b[^{}]*\}\s*=\s*getRosterForMember\s*\(/;
    const code = (/** @type {string} */ t) => t.replace(/\/\*[\s\S]*?\*\//g, ' ')
        .split('\n').map(l => l.replace(/(^|[\s;,{}()])\/\/.*$/, '$1')).join('\n');
    const read = (/** @type {string} */ f) => code(readFileSync(new URL(f, REPO_ROOT_URL), 'utf8'));
    const MODULES = [
        ...readdirSync(REPO_ROOT_URL).filter(f => f.endsWith('.js')),
        ...readdirSync(new URL('./functions/', REPO_ROOT_URL)).filter(f => f.endsWith('.js')).map(f => `functions/${f}`),
    ].sort();

    test('the patterns see what they are for — guard the guard', () => {
        assert.ok(MODULES.length > 300 && MODULES.includes('override-utils.js') && MODULES.includes('functions/index.js'),
            `the module listing is wrong (${MODULES.length})`);
        for (const line of ['const s = roster.data[0][1];', 'x = getRosterForMember(m, d).data?.[w]', 'const r = desc.data[weekNum][k];']) {
            assert.ok(DESCRIPTOR_INDEX.some(re => re.test(code(line))), `not seen: ${line}`);
        }
        assert.ok(DATA_OUT.test('const { type, data } = getRosterForMember(member, date);'));
        assert.ok(!DATA_OUT.test('const { weekPrefix } = getRosterForMember(member, date);'), 'a label is not the table');
        assert.ok(!DESCRIPTOR_INDEX.some(re => re.test(code('// roster.data[week][day] — never read this directly'))),
            'a comment naming the rule is not a read');
        assert.ok(DATA_OUT.test(read('roster-data.js')), 'getPatternShift\'s own read is no longer seen');
    });

    test('no module indexes a roster descriptor\'s data, or takes data out of getRosterForMember', () => {
        const bad = [];
        for (const f of MODULES) {
            const src = read(f);
            if (DESCRIPTOR_INDEX.some(re => re.test(src))) bad.push(`${f}: indexes a roster's data directly`);
            if (!MAY_DESTRUCTURE_DATA.has(f) && DATA_OUT.test(src)) bad.push(`${f}: takes data out of getRosterForMember`);
        }
        assert.deepEqual(bad, [], 'Read a member\'s day with getBaseShift(member, date) — a direct read skips the start '
            + 'date, Christmas, the bank-holiday patterns and rosterChanges (CLAUDE.md, the architecture table):\n  '
            + bad.join('\n  '));
    });

    test('only the argued modules name a pattern table — and each still does', () => {
        const naming = MODULES.filter(f => TABLES.test(read(f)));
        assert.deepEqual(naming.filter(f => !(f in MAY_NAME_A_TABLE)), [],
            'these modules use a roster pattern table directly. A member\'s day is getBaseShift(member, date); if this '
            + 'reads the pattern\'s SHAPE for no member and no date, argue it in MAY_NAME_A_TABLE');
        assert.deepEqual(Object.keys(MAY_NAME_A_TABLE).filter(f => !naming.includes(f)), [],
            'these allowed modules no longer name a table — remove them from MAY_NAME_A_TABLE');
    });
});

// getALEntitlement

// EVERY JOINING-YEAR FIGURE ON THE REAL ROSTER IS READ AS WRITTEN. They are the roster clerks' figures,
// and at least one is AGREED rather than derived — above the day-count from its start date, because
// earlier service counted (owner, 6 Sep 2026) — so the app returns each verbatim and never recomputes
// it. The year after reads the contract of the grade then held. Asserted over the whole roster and
// selected by shape: a real name beside its allowance would be published by the Pages mirror, which
// serves this file (payroll-anonymity.test.mjs). A failure names the person and prints no figure.
test('getALEntitlement: every joining-year figure on the real roster stands as written, and the contract follows it', () => {
    const contract = (/** @type {any} */ m, /** @type {number} */ y) => {
        const role = allowanceRole(m, y);
        if (role === 'CES') return 34;
        if (role === 'CEA') return m.bilingualContract === true ? 34 : 32;
        return undefined;   // a Dispatcher's figure is earned per year, and is tested on its own below
    };
    const joiners = teamMembers.filter(m => m.proRatedAL && Object.keys(m.proRatedAL).length > 0);
    assert.ok(joiners.length >= 3, 'premise: the roster has joiners with a figure on record');
    let checked = 0;
    for (const m of joiners) {
        const years = Object.keys(m.proRatedAL).map(Number);
        for (const y of years) {
            if (allowanceRole(m, y) === 'Dispatcher') continue;
            assert.ok(getALEntitlement(m, y, []) === m.proRatedAL[y], `${m.name}: the ${y} figure on record is not the one returned`);
            checked++;
        }
        const after = Math.max(...years) + 1;
        const expected = contract(m, after);
        if (expected !== undefined) {
            assert.ok(getALEntitlement(m, after, []) === expected, `${m.name}: ${after} is not the contract figure for the grade then held`);
        }
    }
    assert.ok(checked >= 3, 'premise: enough non-Dispatcher joining years were checked');
});

// A year that ended before the member joined has no allowance on record (whole-app review, 10 Nov
// 2026). It read the full contract figure — 32 for a 2026 joiner's 2025, all of it remaining. The joining
// year reads its `proRatedAL`, and the year after the contract. (Christmas Day and Boxing Day as a rest day
// in getBaseShift, for every member: christmas-leave.test.mjs, "getBaseShift is UNCHANGED".)
test('getALEntitlement: nothing on record for a year before the member joined', () => {
    const joiner = { role: 'CEA', rosterType: 'main', currentWeek: 1, startDate: new Date(2026, 4, 5), proRatedAL: { 2026: 20 } };
    assert.equal(getALEntitlement(joiner, 2024), null);
    assert.equal(getALEntitlement(joiner, 2025), null);
    assert.equal(getALEntitlement(joiner, 2026), 20, 'the joining year is unchanged');
    assert.equal(getALEntitlement(joiner, 2027), 32, 'and so is every year after it');
    // A return on full-year terms (`noProRate`) has its whole first year, and still nothing before it.
    const back = { role: 'CES', rosterType: 'ces', currentWeek: 1, startDate: new Date(2026, 5, 9), noProRate: true };
    assert.equal(getALEntitlement(back, 2025), null);
    assert.equal(getALEntitlement(back, 2026), 34);
    // A member with no start date is unaffected in any year.
    assert.equal(getALEntitlement({ role: 'CEA', rosterType: 'main', currentWeek: 1 }, 2024), 32);
});

// computeEaster

test('computeEaster: Easter Sunday in 2026, 2025 and 2024', () => {
    for (const [year, month, day, title] of [
        [2026, 3, 5, '2026 Easter Sunday is 5 April'],     // April = month index 3
        [2025, 3, 20, '2025 Easter Sunday is 20 April'],
        [2024, 2, 31, '2024 Easter Sunday is 31 March'],   // March = month index 2
    ]) {
        const e = computeEaster(/** @type {number} */ (year));
        assert.equal(e.getMonth(), month, title);
        assert.equal(e.getDate(), day, title);
    }
});

// getMembersForGrade — pinned against LIVE data

test('getMembersForGrade(Management) returns every CONFIG.MANAGER_NAMES manager (live-data regression)', () => {
    // Every ACTIVE manager row carries hidden:true as the standing convention, so the Management
    // filter must NOT exclude hidden — a `!m.hidden` filter here once emptied the login group,
    // locking all managers out and exposing their accounts to "Disable accounts for leavers".
    const names = getMembersForGrade('Management').map(m => m.name);
    for (const mgr of CONFIG.MANAGER_NAMES) {
        assert.ok(names.includes(mgr), `Management login group must include active manager ${mgr}`);
    }
    assert.ok(names.length >= CONFIG.MANAGER_NAMES.length, 'Management group must not be empty');
});

// THE "OTHER STAFF" GRADE (owner, 23 Nov 2026): a login with no roster, picked by its own flag as managers are by
// theirs — so it is not lost to the `hidden` it carries. The person is INVENTED and lives only for the test.
test('Other Staff: their own sign-in group, in everybody who can sign in, and in the server\'s list', async () => {
    const row = { name: 'Q. Example', currentWeek: 1, rosterType: 'main', role: 'Other Staff', hidden: true, otherStaff: true };
    const before = getMembersForGrade('Other Staff').map(m => m.name);
    assert.ok(!before.includes('Q. Example'), 'premise: the invented name is not a real login');
    assert.deepEqual(before, teamMembers.filter(m => m.role === 'Other Staff').map(m => m.name),
        'every real Other Staff row is in the group, and nothing else is');
    teamMembers.push(/** @type {any} */ (row));
    try {
        assert.ok(isOtherStaff(row) && !isOtherStaff({ ...row, otherStaff: 'yes' }), 'the flag must be exactly true');
        assert.deepEqual(getMembersForGrade('Other Staff').map(m => m.name), [...before, 'Q. Example']);
        for (const g of ['CEA', 'CES', 'Dispatcher', 'Management']) {
            assert.ok(!getMembersForGrade(g).includes(/** @type {any} */ (row)), `not also listed under ${g}`);
        }
        assert.deepEqual(signInMembers(), CONFIG.GRADE_ORDER.flatMap(getMembersForGrade), 'every grade, in the sign-in\'s order');
        assert.ok(signInMembers().includes(/** @type {any} */ (row)));
        const { buildRosterMembers } = await import('../scripts/generate-roster-members.mjs');
        const built = /** @type {any} */ (buildRosterMembers());
        assert.ok(built.activeMembers.includes('Q. Example'), 'the server gives them an account (activeMembers)');
        assert.ok(!Object.values(built.roles).flat().includes('Q. Example'), 'and no claim tier beyond a member\'s');
        assert.ok(!built.cea.includes('Q. Example') && !built.ces.includes('Q. Example'), 'nor a pay reminder');
    } finally {
        teamMembers.splice(teamMembers.indexOf(/** @type {any} */ (row)), 1);
    }
});

// A LEAVER LEFT ON A ROLE LIST KEEPS A WORKING LOGIN (review D5, Nov 2026). setupRosterAuth unions every
// role name into the set it provisions and never sweeps (resolveRosterAuthConfig, so that a sweep can
// never disable an admin), so a name hidden or removed from teamMembers but still in
// CONFIG.ADMIN_NAMES is re-enabled and re-claimed on every run — an admin's
// tier included. The managers' half is the test above; this is the other list.
for (const list of /** @type {const} */ (['ADMIN_NAMES'])) {
    test(`every CONFIG.${list} name is a current member — a leaver on it keeps a working login`, () => {
        const current = new Set(['CEA', 'CES', 'Dispatcher', 'Management'].flatMap(g => getMembersForGrade(g).map(m => m.name)));
        assert.ok(CONFIG[list].length > 0, `premise: CONFIG.${list} names somebody`);
        for (const name of CONFIG[list]) {
            assert.ok(current.has(name), `${name} is in CONFIG.${list} but is not a current member (hidden, or no longer in teamMembers) — `
                + `take them off CONFIG.${list} and run npm run generate:roster-members, or Set up accounts keeps their login working`);
        }
    });
}


// avatarInitials

test('avatarInitials: null, empty, two-word, one-word and hyphenated names', () => {
    for (const [name, initials, title] of [
        [null, '?', 'null returns "?"'],
        ['', '?', 'empty string returns "?"'],
        ['G. Miller', 'GM', '"G. Miller" → "GM"'],
        ['C. Example', 'CE', '"C. Example" → "CE"'],
        ['Alice', 'A', 'single word uses first letter only'],
        // 'C. Sample-Example' → parts = ['C.','Sample-Example'], first='C', last='S'
        ['C. Sample-Example', 'CS', 'hyphenated surname uses first letter of last token'],
        ['g. miller', 'GM', 'the result is always upper case'],
        ['123 456', '?', 'a name with no letters is "?" too'],
    ]) assert.equal(avatarInitials(name), initials, title);
});

// avatarHue

test('avatarHue: a CSS oklch() string that varies between names', () => {
    assert.match(avatarHue('G. Miller'), /^oklch\(52% 0\.12 \d+(\.\d+)?deg\)$/);
    assert.notEqual(avatarHue('G. Miller'), avatarHue('C. Example'), 'different names produce different hues');
});

test('avatarHue: empty/null name returns a valid oklch string (h=0)', () => {
    assert.match(avatarHue(''), /^oklch\(52% 0\.12 0deg\)$/);
    // null: length is 0, h stays 0
    assert.match(avatarHue(null), /^oklch\(52% 0\.12 0deg\)$/);
});

// getSpecialDayBadges

// 2026-02-13 is the first payday (Friday). Cutoff = Sat 7 Feb 2026.
const PAYDAY_2026   = new Date(2026, 1, 13, 12, 0, 0);  // Feb 13
const CUTOFF_2026   = new Date(2026, 1,  7, 12, 0, 0);  // Feb 7 (Saturday before Feb 13)
const EASTER_2026   = new Date(2026, 3,  5, 12, 0, 0);  // Apr 5 — Easter Sunday
const XMAS_2026     = new Date(2026, 11, 25, 12, 0, 0); // Dec 25
const PLAIN_WEEKDAY = new Date(2026, 5, 17, 12, 0, 0);  // Jun 17 (Wednesday, no special day)

test('getSpecialDayBadges: plain weekday returns empty array', () => {
    const badges = getSpecialDayBadges(PLAIN_WEEKDAY);
    assert.deepEqual(badges, []);
});

test('getSpecialDayBadges: each special day carries its badge', () => {
    for (const [date, icon, label] of /** @type {[Date, string, string][]} */ ([
        [PAYDAY_2026, '💷', 'payday'],
        [CUTOFF_2026, '✂️', 'cut-off date'],
        [new Date(2026, 3, 3, 12, 0, 0), '⭐', 'Good Friday is a bank holiday'],
        [EASTER_2026, '🐣', 'Easter Sunday'],
        [XMAS_2026, '🎄', 'Christmas Day'],
        [XMAS_2026, '⭐', 'Christmas Day is also a bank holiday'],
    ])) assert.ok(getSpecialDayBadges(date).some(b => b.icon === icon), `${label}: ${icon} badge missing`);
});

// ── THE APP HAS ONE MARKER VOCABULARY, DECLARED IN THREE PLACES (v22.70) ────────────────────────
// `index.css` draws ⭐ 💷 ✂️ 🐣 🎄 as calendar-cell `::before`/`::after` content, `getSpecialDayBadges`
// above hands the same five to admin.html's day rows, and `dayMarkers` in calendar-renderer.js hands
// them to the day panel's chips. Three copies of one fact: a member tapping a day must see the SAME
// star that is on the cell, and a drift does not throw or fail a render — it quietly makes the panel
// explain a marker the calendar is not showing.
//
// `dayMarkers` is the renderer's own export, imported for real. calendar-renderer.js reaches the gstatic
// Firebase SDK only through calendar-member.js and calendar-overrides.js, which `dayMarkers` never
// reads, so those two are inert stand-ins (each throws if called) and the renderer is the shipped
// module. It is compared against the REAL `getSpecialDayBadges` on the other side.
//
// It compares the icon AND the label (one marker, one name — both sentence case), but not the
// ORDER, which each surface chooses.
const _notRead = () => { throw new Error('dayMarkers read the calendar\'s member or override state'); };
mock.module('../calendar-member.js', { namedExports: { getCurrentMember: _notRead } });
mock.module('../calendar-overrides.js', { namedExports: { rosterOverridesCache: new Map(), monthKey: _notRead } });
const { dayMarkers } = await import('../calendar-renderer.js');

describe('dayMarkers ↔ getSpecialDayBadges — one icon per day, three surfaces', () => {
    const SHARED = [
        { flag: 'isBH',     date: new Date(2026, 11, 25, 12), iso: '2026-12-25', title: 'Bank holiday' },
        { flag: 'isCutoff', date: CUTOFF_2026,                iso: '2026-02-07', title: 'Pay cut-off' },
        { flag: 'isPay',    date: PAYDAY_2026,                iso: '2026-02-13', title: 'Payday' },
        { flag: 'isXmas',   date: XMAS_2026,                  iso: '2026-12-25', title: 'Christmas Day' },
        { flag: 'isEaster', date: EASTER_2026,                iso: '2026-04-05', title: 'Easter Sunday' },
    ];

    for (const { flag, date, title } of SHARED) {
        test(`${title} wears the same icon on the day panel as on an admin day row`, () => {
            const panel = dayMarkers({ [flag]: true });
            assert.equal(panel.length, 1, `dayMarkers({${flag}}) should produce exactly one chip`);
            const admin = getSpecialDayBadges(date).find(b => b.title === title);
            assert.ok(admin, `getSpecialDayBadges no longer produces a ${title} badge`);
            assert.equal(panel[0].icon, admin.icon,
                `${title}: the day panel says ${panel[0].icon} and the admin row says ${admin.icon} `
                + '— the panel exists to explain the marker the calendar is showing');
            // AND THE SAME WORDS: with only the icon checked, TWO of the five had quietly drifted in
            // case ("Bank Holiday" vs "Bank holiday", "Cut-off Date" vs "Cut-off date"). The admin
            // title is also an `aria-label` on the day row and the week grid's visible legend, so a
            // reader could meet both spellings of one marker in a single session.
            assert.equal(admin.title, panel[0].label,
                `${title}: the admin row says "${admin.title}" and the day panel says `
                + `"${panel[0].label}" — one marker, one name`);
        });
    }

    // Today is the one marker with no admin badge and no cell icon (the cell tints its day number
    // instead), so it carries a glyph of its own — a chip with none would read as one that failed
    // to load. Pinned so the reason survives, not the glyph: change it deliberately.
    test('Today carries a glyph of its own, having no cell icon to borrow', () => {
        const [today] = dayMarkers({ isToday: true });
        assert.equal(today.label, 'Today');
        assert.ok(today.icon && today.icon.length > 0, 'the Today chip lost its glyph');
        assert.equal(getSpecialDayBadges(PLAIN_WEEKDAY).length, 0,
            'the admin row has no Today badge — if it gains one, these two must agree');
    });

    // Boxing Day is deliberately ABSENT from both, and index.css says why beside the 🎄: 26 December
    // is left plain so it still reads as an overtime opportunity. A marker added to one surface and
    // not the other is exactly the drift this block exists to catch, so the absence is pinned too.
    test('Boxing Day is marked on neither surface, deliberately', () => {
        const boxing = new Date(2026, 11, 26, 12);
        assert.deepEqual(getSpecialDayBadges(boxing), [],
            'Boxing Day gained an admin badge — index.css leaves the cell plain on purpose');
        // Asked of the real function with EVERY flag it reads set — a stand-in that answers true for any
        // name, so a chip behind a flag nobody thought to name is produced too (review, 25 Nov 2026:
        // a list of guessed names let `isStStephen` through): no chip it can produce names Boxing Day.
        const every = dayMarkers(new Proxy({}, { get: () => true, has: () => true }));
        assert.equal(every.some(m => /boxing/i.test(m.label)), false,
            'dayMarkers gained a Boxing Day chip — the cell has no marker for it to explain');
    });
});


// teamMembers roster integrity
// The SHAPE of every row — rosterType, role, currentWeek in range, startDate, rosterChanges sorted and
// valid — is `validateTeamMembers` (calendar-member.js), which the Calendar runs at start-up and
// calendar-member.test.mjs asserts is `[]` on the live roster, with a fixture for each rule. Its
// copies here retired (whole-app review, Dec 2026): two lists of one rule are how they come to differ.
// What follows is what no shape check can see.

// ── NO TWO PEOPLE ON ONE LINE (whole-app review, 10 Nov 2026) ────────────────────────────────────
// A rotating line is one person's. Two rows that resolve to the same week of the same roster on the
// same day means one carries the wrong anchor and is drawn somebody else's turns. B. Khalil's row sat
// like that for five months: given anchor 5 because 5 DISPLAYED week 4 on 1 Jul (the reference-anchored
// mistake .claude/rules/roster-data.md warns about), it shared G. Rotaru's line while the real vacancy,
// anchor 4, stayed empty. `validateTeamMembers`'s range check cannot see it — 5 is in range.
//
// One kind of sharing is legitimate, a SUCCESSION: a leaver's row is kept (hidden) so their past still
// resolves, and somebody later takes the line. So, on every day: at most one current row per line, and
// a hidden row may share only a line it was on BEFORE the current holder arrived. Fixed patterns are
// shared by design and are not lines.
test('no two rows hold one rotating line, except a leaver\'s line taken after them', () => {
    const ROTATING = new Set(['main', 'cea2027', 'bilingual', 'ces', 'dispatcher']);
    const midnight = (/** @type {Date} */ x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    /** When a row came onto the line it holds on `day`: the later of its start and the move in force. */
    const arrived = (/** @type {any} */ m, /** @type {Date} */ day) => Math.max(
        m.startDate ? midnight(m.startDate) : -Infinity,
        ...(m.rosterChanges ?? []).map((/** @type {any} */ c) => midnight(c.from)).filter((/** @type {number} */ f) => f <= midnight(day)));
    /** @type {Map<string, string>} */
    const shared = new Map();
    for (let day = new Date(2024, 0, 1, 12); day <= new Date(CONFIG.MAX_YEAR, 11, 31, 12); day.setDate(day.getDate() + 1)) {
        /** @type {Map<string, any[]>} */
        const lines = new Map();
        for (const m of teamMembers) {
            if (m.managerOnly || isOtherStaff(m) || (m.startDate && midnight(day) < midnight(m.startDate))) continue;
            const type = resolveMemberRoster(m, day).rosterType;
            if (!ROTATING.has(type)) continue;
            const key = `${type} week ${getWeekNumberForDate(day, m)}`;
            lines.set(key, [...(lines.get(key) ?? []), m]);
        }
        for (const [key, rows] of lines) {
            if (rows.length < 2) continue;
            const current = rows.filter(m => !m.hidden);
            const firstCurrent = Math.min(...current.map(m => arrived(m, day)));
            const ok = current.length <= 1 && rows.every(m => !m.hidden || arrived(m, day) < firstCurrent);
            const who = rows.map(m => m.name).join(' + ');
            if (!ok && !shared.has(who)) shared.set(who, `${who}: the same ${key.split(' ')[0]} line, from ${formatISO(day)}`);
        }
    }
    assert.deepEqual([...shared.values()], [],
        'two rows draw the same turns — one of them carries the wrong anchor. A `currentWeek` is the line at\n'
        + 'the REFERENCE Sunday, not the week the line shows on the start date (.claude/rules/roster-data.md).');
});

// ── Pinned roster transitions (live roster facts — June/July 2026) ─────────────
// Pin the exact K. Jedlinski / S. Boyle / B. Khalil transitions so a future roster-data
// edit can't silently shift them. getBaseShift / resolveMemberRoster take Date objects
// (month 0-based). fixedRoster[2] = 09:00–16:00 Mon–Fri, RD weekends.

test('K. Jedlinski: pre-start RD, fixed pattern 2 (3–27 Jun), main wk10 (28 Jun–21 Nov), then the CES link (22 Nov+)', () => {
    const m = teamMembers.find(x => x.name === 'K. Jedlinski');
    assert.ok(m, 'K. Jedlinski not found');
    assert.equal(getBaseShift(m, new Date(2026, 5, 2)),  'RD');           // 2 Jun — before startDate (3 Jun)
    assert.equal(getBaseShift(m, new Date(2026, 5, 10)), '09:00-16:00');  // Wed 10 Jun — fixed pattern 2
    assert.equal(getBaseShift(m, new Date(2026, 5, 13)), 'RD');           // Sat 13 Jun — fixed pattern 2 weekend
    const r = resolveMemberRoster(m, new Date(2026, 5, 28));              // 28 Jun onward
    assert.equal(r.rosterType, 'main');
    assert.equal(r.currentWeek, 10);
    const last = resolveMemberRoster(m, new Date(2026, 10, 21));          // Sat 21 Nov — the last day on the main link
    assert.equal(last.rosterType, 'main');
    assert.equal(last.currentWeek, 10);
    const ces = resolveMemberRoster(m, new Date(2026, 10, 22));           // Sun 22 Nov — a CES (owner, 13 Nov 2026)
    assert.equal(ces.rosterType, 'ces');
    assert.equal(ces.currentWeek, 9);
});

test('S. Boyle: main wk10 until 27 Jun, then the placeholder pattern 4 (28 Jun+) — whose bank holidays are rest days', () => {
    const m = teamMembers.find(x => x.name === 'S. Boyle');
    assert.ok(m, 'S. Boyle not found');
    const before = resolveMemberRoster(m, new Date(2026, 5, 27));
    assert.equal(before.rosterType, 'main');
    assert.equal(before.currentWeek, 10);
    const after = resolveMemberRoster(m, new Date(2026, 5, 28));
    assert.equal(after.rosterType, 'fixed');
    assert.equal(after.currentWeek, 4);
    assert.equal(getBaseShift(m, new Date(2026, 5, 29)), '09:00-16:00');  // Mon 29 Jun — the placeholder line
    assert.equal(getBaseShift(m, new Date(2026, 6, 4)),  'RD');           // Sat 4 Jul — its weekend
    // Until v26.01 she was on pattern 2, the same hours on a line that WORKS bank holidays (owner, 13 Nov 2026).
    assert.equal(getBaseShift(m, new Date(2026, 7, 31)), 'RD', 'Mon 31 Aug 2026, the summer bank holiday: not worked on her line');
    assert.equal(getBaseShift(m, new Date(2026, 8, 1)), '09:00-16:00', 'Tue 1 Sep 2026, the next day');
    assert.equal(isChristmasLeaveDay(m, new Date(2026, 11, 25)), false,
        'Fri 25 Dec 2026: Christmas Day is a bank holiday, so she was never due at work — a rest day, not Christmas leave');
    assert.equal(getBaseShift(m, new Date(2026, 11, 28)), 'RD', 'Mon 28 Dec 2026 is a bank holiday: a rest day on her line');
    assert.equal(getBaseShift(m, new Date(2026, 11, 29)), '09:00-16:00', 'Tue 29 Dec 2026 is an ordinary weekday');
});

// A CEA's leave is set by the CONTRACT, never the line: the same allowance on the line that works bank holidays
// and the one that rests on them. (A Dispatcher's differs, by the days in lieu above.) A made-up member, so no
// roster name sits beside a leave figure.
test('a CEA on the placeholder line that rests on bank holidays keeps the allowance of the line that works them', () => {
    const on = (/** @type {number} */ pattern) => ({ name: 'Test CEA', role: 'CEA', rosterType: 'fixed', currentWeek: pattern });
    for (const year of [2026, 2027]) {
        assert.equal(getALEntitlement(on(4), year, []), getALEntitlement(on(2), year, []), `${year}: the same on 2 and 4`);
    }
});

// M. Campbell's training weeks are TRAINING WITH NO TIMES (owner, 6 Nov 2026: "show Other (Training
// flavour) with no shift times from her start date Monday to Friday until Friday 6th of November").
// The whole span is walked, not its two ends: a pattern that slipped by a day would pass both.
// Her start is Sun 20 Sep, the clerks' workbook date (owner, 8 Nov 2026), so training begins Mon 21 Sep.
test('M. Campbell: pre-start RD, Training with no times Mon–Fri 21 Sep–6 Nov, bilingual 8–21 Nov, then the main link from 22 Nov', () => {
    const m = teamMembers.find(x => x.name === 'M. Campbell');
    assert.ok(m, 'M. Campbell not found');
    // Asserted by value: a weekend start shows nothing on the grid, so the walk cannot tell the
    // workbook's Sunday from the Saturday before it or the Monday after.
    assert.equal(m.startDate.getTime(), new Date(2026, 8, 20).getTime(), 'Sun 20 Sep, the workbook date');
    assert.equal(getBaseShift(m, new Date(2026, 8, 18)), 'RD');            // Fri 18 Sep — a weekday before her start
    for (const d = new Date(2026, 8, 20); d <= new Date(2026, 10, 7); d.setDate(d.getDate() + 1)) {
        const weekend = d.getDay() === 0 || d.getDay() === 6;
        assert.equal(getBaseShift(m, d), weekend ? 'RD' : 'TRG', d.toDateString());
    }
    const after = resolveMemberRoster(m, new Date(2026, 10, 8));           // Sun 8 Nov — the link
    assert.equal(after.rosterType, 'bilingual');
    assert.equal(after.currentWeek, 7);
    for (let day = 8; day <= 14; day++) {                                   // and no training on it
        assert.notEqual(getBaseShift(m, new Date(2026, 10, day)), 'TRG', `${day} Nov`);
    }
    const lastBilingual = resolveMemberRoster(m, new Date(2026, 10, 21));  // Sat 21 Nov — the last day on it
    assert.equal(lastBilingual.rosterType, 'bilingual');
    const main = resolveMemberRoster(m, new Date(2026, 10, 22));           // Sun 22 Nov — the main link (owner, 13 Nov 2026)
    assert.equal(main.rosterType, 'main');
    assert.equal(main.currentWeek, 10);
});

// J. Bangi: the M. Campbell pattern for a Dispatcher (owner, 8 Nov 2026) — training with no times
// Monday to Friday from her start, then the vacant Dispatcher line between A. Targanov and B. Toth.
// The neighbours are asserted, not just the number: "between" is what the owner said, and a
// reference-anchored value written as the line she is on that week would still look plausible.
test('J. Bangi: pre-start RD, Training with no times Mon–Fri 5 Oct–6 Nov, then the Dispatcher line between A. Targanov and B. Toth from 8 Nov', () => {
    const m = teamMembers.find(x => x.name === 'J. Bangi');
    assert.ok(m, 'J. Bangi not found');
    assert.equal(m.role, 'Dispatcher');
    assert.equal(getBaseShift(m, new Date(2026, 9, 4)), 'RD');             // Sun 4 Oct — before her start
    for (const d = new Date(2026, 9, 5); d <= new Date(2026, 10, 7); d.setDate(d.getDate() + 1)) {
        const weekend = d.getDay() === 0 || d.getDay() === 6;
        assert.equal(getBaseShift(m, d), weekend ? 'RD' : 'TRG', d.toDateString());
    }
    const after = resolveMemberRoster(m, new Date(2026, 10, 8));           // Sun 8 Nov — the link
    assert.equal(after.rosterType, 'dispatcher');
    const byName = (/** @type {string} */ n) => teamMembers.find(x => x.name === n);
    const len = CONFIG.DISPATCHER_ROSTER_WEEKS;
    // On her first day and a whole cycle later: A. Targanov's row, then hers, then B. Toth's.
    for (const when of [new Date(2026, 10, 8), new Date(2026, 10, 8 + 7 * len)]) {
        const wk = (/** @type {any} */ x) => getWeekNumberForDate(when, x);
        assert.equal(wk(m), wk(byName('A. Targanov')) % len + 1, `one row after A. Targanov, ${when.toDateString()}`);
        assert.equal(wk(byName('B. Toth')), wk(m) % len + 1, `one row before B. Toth, ${when.toDateString()}`);
    }
    for (let day = 8; day <= 14; day++) {                                   // and no training on it
        assert.notEqual(getBaseShift(m, new Date(2026, 10, day)), 'TRG', `${day} Nov`);
    }
});

// A. Guinea takes A. Atkins's Dispatcher line on Sun 15 Nov 2026, the day A. Atkins moves onto a Mon–Fri
// row of his own (owner, 12 Nov 2026). Before that, the J. Bangi pattern: training with no times Monday
// to Friday from his 5 Oct start. "Takes his slot" is asserted as the same TURNS, day by day across two
// whole cycles — what A. Atkins's row would have drawn — and as the same neighbours, S. Clarke above and
// K. Yeboah below. The handover leaves the line neither doubled nor empty, which the test above checks daily.
test('A. Guinea: pre-start RD, Training with no times Mon–Fri 5 Oct–14 Nov, then A. Atkins\'s Dispatcher line from 15 Nov', () => {
    const m = teamMembers.find(x => x.name === 'A. Guinea');
    const atkins = teamMembers.find(x => x.name === 'A. Atkins');
    assert.ok(m, 'A. Guinea not found');
    assert.ok(atkins, 'A. Atkins not found');
    assert.equal(m.role, 'Dispatcher');
    assert.equal(m.startDate.getTime(), new Date(2026, 9, 5).getTime(), 'Mon 5 Oct');
    assert.equal(getBaseShift(m, new Date(2026, 9, 4)), 'RD');             // Sun 4 Oct — before his start
    for (const d = new Date(2026, 9, 5); d <= new Date(2026, 10, 14); d.setDate(d.getDate() + 1)) {
        const weekend = d.getDay() === 0 || d.getDay() === 6;
        assert.equal(getBaseShift(m, d), weekend ? 'RD' : 'TRG', d.toDateString());
    }
    const after = resolveMemberRoster(m, new Date(2026, 10, 15));          // Sun 15 Nov — the link
    assert.equal(after.rosterType, 'dispatcher');
    // The row A. Atkins held, as it would have run on without the move.
    const atkinsLine = { ...atkins, rosterChanges: undefined };
    const len = CONFIG.DISPATCHER_ROSTER_WEEKS;
    for (let i = 0; i < 7 * len * 2; i++) {
        const d = new Date(2026, 10, 15 + i);
        assert.equal(getBaseShift(m, d), getBaseShift(atkinsLine, d), `A. Atkins's turn, ${d.toDateString()}`);
    }
    const byName = (/** @type {string} */ n) => teamMembers.find(x => x.name === n);
    for (const when of [new Date(2026, 10, 15), new Date(2026, 10, 15 + 7 * len)]) {
        const wk = (/** @type {any} */ x) => getWeekNumberForDate(when, x);
        assert.equal(wk(m), wk(byName('S. Clarke')) % len + 1, `one row after S. Clarke, ${when.toDateString()}`);
        assert.equal(wk(byName('K. Yeboah')), wk(m) % len + 1, `one row before K. Yeboah, ${when.toDateString()}`);
    }
});

test('A. Atkins: his Dispatcher line until Sat 14 Nov 2026, then the placeholder pattern 4 (Mon–Fri 09:00–16:00, weekends and bank holidays RD) from 15 Nov', () => {
    const m = teamMembers.find(x => x.name === 'A. Atkins');
    assert.ok(m, 'A. Atkins not found');
    const before = resolveMemberRoster(m, new Date(2026, 10, 14));         // Sat 14 Nov
    assert.equal(before.rosterType, 'dispatcher');
    assert.equal(before.currentWeek, 9);
    const after = resolveMemberRoster(m, new Date(2026, 10, 15));          // Sun 15 Nov
    assert.equal(after.rosterType, 'fixed');
    assert.equal(after.currentWeek, 4);
    for (let day = 15; day <= 21; day++) {                                  // his first week on it
        const d = new Date(2026, 10, day);
        const weekend = d.getDay() === 0 || d.getDay() === 6;
        assert.equal(getBaseShift(m, d), weekend ? 'RD' : '09:00-16:00', d.toDateString());
    }
    assert.equal(getBaseShift(m, new Date(2026, 11, 28)), 'RD', 'Mon 28 Dec 2026 is a bank holiday: a rest day on his line');
    assert.equal(getBaseShift(m, new Date(2026, 11, 29)), '09:00-16:00', 'Tue 29 Dec 2026 is an ordinary weekday');
});

// ── SUN 22 NOV 2026: A PROMOTION, A MOVE INTO MANAGEMENT AND A LINE CHANGE (owner, 13 Nov 2026) ──────────────
// K. Jedlinski goes from CEA to CES on W. Cummings's CES line; W. Cummings becomes a manager; M. Campbell leaves the
// bilingual link for the main CEA line K. Jedlinski leaves. "Takes the line" is asserted as above: the same TURNS,
// day by day across two whole cycles, and the same neighbours. The test that no two rows hold one line runs daily
// above; these check each line taken is the RIGHT one.
const byName = (/** @type {string} */ n) => /** @type {any} */ (teamMembers.find(x => x.name === n));

test('22 Nov 2026: K. Jedlinski takes W. Cummings\'s CES line, between M. Bowler and S. Horsman', () => {
    const k = byName('K. Jedlinski');
    // The line itself, week 9 of the CES roster, not W. Cummings's row: a manager's row is removed when they leave.
    const cummingsLine = { name: 'W. Cummings', role: 'CES', rosterType: 'ces', currentWeek: 9 };
    const len = CONFIG.CES_ROSTER_WEEKS;
    for (let i = 0; i < 7 * len * 2; i++) {
        const d = new Date(2026, 10, 22 + i);
        assert.equal(getBaseShift(k, d), getBaseShift(cummingsLine, d), `W. Cummings's turn, ${d.toDateString()}`);
    }
    for (const when of [new Date(2026, 10, 22), new Date(2026, 10, 22 + 7 * len)]) {
        const wk = (/** @type {any} */ x) => getWeekNumberForDate(when, x);
        assert.equal(wk(k), wk(byName('M. Bowler')) % len + 1, `one row after M. Bowler, ${when.toDateString()}`);
        assert.equal(wk(byName('S. Horsman')), wk(k) % len + 1, `one row before S. Horsman, ${when.toDateString()}`);
    }
});

test('22 Nov 2026: M. Campbell takes the main CEA line K. Jedlinski leaves, between O. Mylla and L. Atrakimaviciene', () => {
    const DAY = new Date(2026, 10, 22);   // their later moves, onto the new CEA link, are another line's
    const thatDay = (/** @type {string} */ n) => ({ ...byName(n), rosterChanges: byName(n).rosterChanges?.filter((/** @type {any} */ c) => c.from <= DAY) });
    const m = thatDay('M. Campbell');
    const k = byName('K. Jedlinski');
    // The line K. Jedlinski held from 28 Jun, as it would have run on without the promotion.
    const jedlinskiLine = { ...k, role: 'CEA', rosterChanges: k.rosterChanges.filter((/** @type {any} */ c) => c.rosterType === 'main') };
    assert.equal(jedlinskiLine.rosterChanges.length, 1, 'one move onto the main link, on 28 Jun');
    const len = CONFIG.MAIN_ROSTER_WEEKS;
    for (let i = 0; i < 7 * len * 2; i++) {
        const d = new Date(2026, 10, 22 + i);
        assert.equal(getBaseShift(m, d), getBaseShift(jedlinskiLine, d), `K. Jedlinski's turn, ${d.toDateString()}`);
    }
    for (const when of [new Date(2026, 10, 22), new Date(2026, 10, 22 + 7 * len)]) {
        const wk = (/** @type {any} */ x) => getWeekNumberForDate(when, x);
        assert.equal(wk(m), wk(thatDay('O. Mylla')) % len + 1, `one row after O. Mylla, ${when.toDateString()}`);
        assert.equal(wk(thatDay('L. Atrakimaviciene')), wk(m) % len + 1, `one row before L. Atrakimaviciene, ${when.toDateString()}`);
    }
});

test('10 Jan 2027: S. Fayombo takes the bilingual line below T. Gherbi, and every day before it is as it was', () => {
    const m = byName('S. Fayombo'), len = CONFIG.BILINGUAL_ROSTER_WEEKS;
    const asItWas = { ...m, rosterChanges: undefined };
    for (let d = new Date(2026, 11, 14); d <= new Date(2027, 0, 9); d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
        assert.equal(getBaseShift(m, d), getBaseShift(asItWas, d), `unmoved, ${d.toDateString()}`);
    }
    const { rosterChanges: _later, ...gherbi } = byName('T. Gherbi');   // a later move is another line's
    const moved = { ...m, rosterChanges: m.rosterChanges.slice(0, 1) };
    for (let w = 0; w < len * 2; w++) {
        const d = new Date(2027, 0, 10 + 7 * w);
        assert.equal(getWeekNumberForDate(d, moved), getWeekNumberForDate(d, gherbi) % len + 1, `one row after T. Gherbi, ${d.toDateString()}`);
    }
    // The first week, off the row itself: a wrong anchor moves every day of it.
    assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(i => getBaseShift(m, new Date(2027, 0, 10 + i))),
        ['07:55-15:55', '15:00-23:30', '15:00-23:30', 'RD', '08:00-17:00', '07:00-16:00', '08:30-17:00']);
});

// The leave each one keeps across that change. Selected by SHAPE, not by name — a leave test the Pages
// mirror serves must not set a real name beside an allowance (payroll-anonymity.test.mjs) — and each
// shape is asserted to exist, so a roster edit that removes it fails here rather than passing on nothing.
test('22 Nov 2026: the leave each one keeps — the joining-year figures stand, and the grade sets the years after', () => {
    // A joiner PROMOTED in their joining year: the clerks' joining-year figure stands through the
    // promotion, and the new grade — not the old — sets the year after.
    const promoted = teamMembers.find(m => m.proRatedAL && m.startDate instanceof Date && m.roleHistory?.length
        && m.roleHistory.some((/** @type {any} */ h) => h.until.getFullYear() === m.startDate.getFullYear()));
    assert.ok(promoted, 'premise: a joiner promoted in their joining year');
    const y = promoted.startDate.getFullYear();
    assert.equal(getALEntitlement(promoted, y), promoted.proRatedAL[y], 'the clerks\' joining-year figure, through the promotion');
    const asBefore = { ...promoted, role: promoted.roleHistory[0].role, roleHistory: undefined };
    assert.equal(allowanceRole(promoted, y + 1), promoted.role, 'the year after is judged by the new grade');
    assert.notEqual(getALEntitlement(promoted, y + 1), getALEntitlement(asBefore, y + 1),
        'the year after reads the new grade\'s figure, not the old one\'s');
    // A CEA joiner moved through a BILINGUAL LINE without the bilingual contract: the CEA figure the
    // year after, whatever line they were on.
    const parked = teamMembers.find(m => m.role === 'CEA' && m.proRatedAL && m.bilingualContract !== true
        && m.rosterChanges?.some((/** @type {any} */ c) => c.rosterType === 'bilingual'));
    assert.ok(parked, 'premise: a CEA joiner who spent time on a bilingual line');
    const py = Math.max(...Object.keys(parked.proRatedAL).map(Number));
    assert.equal(getALEntitlement(parked, py), parked.proRatedAL[py]);
    assert.equal(getALEntitlement(parked, py + 1), getALEntitlement({ role: 'CEA', rosterType: 'main' }),
        'a CEA contract, not a bilingual one, on whichever line');
});

// ── A GRADE ON A DAY: roleHistory ────────────────────────────────────────────────────────────────
// `role` is the grade NOW; `roleHistory` dates the grades before it, each with its LAST day. The Pay
// Calculator prices each payslip by `roleOn`, so a wrong `until` reprices real payslips at the wrong
// grade — the reason these pin the day either side of every change, not just one date inside each.
test('roleHistory: every entry is a known grade with a midnight last day, oldest first, and each one is a real change', () => {
    const GRADES = ['CEA', 'CES', 'Dispatcher', 'Management'];
    for (const m of teamMembers) {
        if (m.roleHistory === undefined) continue;
        assert.ok(Array.isArray(m.roleHistory) && m.roleHistory.length > 0, `${m.name}: roleHistory is a non-empty list`);
        m.roleHistory.forEach((/** @type {any} */ h, /** @type {number} */ i) => {
            assert.deepEqual(Object.keys(h).sort(), ['role', 'until'], `${m.name}[${i}]: only role and until`);
            assert.ok(GRADES.includes(h.role), `${m.name}[${i}]: ${h.role} is not a grade`);
            assert.ok(h.until instanceof Date && h.until.getHours() === 0 && h.until.getMinutes() === 0,
                `${m.name}[${i}]: until is a midnight-local Date — new Date(y, m-1, d)`);
            const next = m.roleHistory[i + 1];
            if (next) assert.ok(next.until > h.until, `${m.name}[${i}]: entries run oldest first`);
            assert.notEqual(h.role, next ? next.role : m.role, `${m.name}[${i}]: a grade followed by the same grade is no change`);
            if (m.startDate) assert.ok(h.until >= m.startDate, `${m.name}[${i}]: a grade that ended before the member started`);
        });
    }
});

test('roleOn: K. Jedlinski is a CEA up to and including Sat 21 Nov 2026, a CES from Sun 22 Nov; a CES made a manager that day likewise', () => {
    const k = byName('K. Jedlinski');
    const w = { role: 'Management', roleHistory: [{ role: 'CES', until: new Date(2026, 10, 21) }] };
    assert.equal(roleOn(k, new Date(2026, 5, 3)), 'CEA', 'the day K. Jedlinski started');
    assert.equal(roleOn(k, new Date(2026, 10, 21)), 'CEA', 'the last CEA day');
    assert.equal(roleOn(k, new Date(2026, 10, 21, 23, 30)), 'CEA', 'late on the last CEA day is still that day');
    assert.equal(roleOn(k, new Date(2026, 10, 22)), 'CES', 'the first CES day');
    assert.equal(roleOn(k, new Date(2027, 0, 1)), 'CES');
    assert.equal(roleOn(w, new Date(2026, 10, 21)), 'CES');
    assert.equal(roleOn(w, new Date(2026, 10, 22)), 'Management');
    assert.equal(roleOn(byName('M. Campbell'), new Date(2026, 10, 22)), 'CEA', 'no history: the grade now, on every day');
    assert.equal(roleOn(null, new Date(2026, 10, 22)), undefined);
});

test('roleOn reads the history in any order: the earliest last-day on or after the date wins', () => {
    const shuffled = { name: 'X', role: 'Management', roleHistory: [
        { role: 'CES', until: new Date(2027, 2, 31) },
        { role: 'CEA', until: new Date(2026, 10, 21) },
    ] };
    assert.equal(roleOn(shuffled, new Date(2026, 10, 21)), 'CEA');
    assert.equal(roleOn(shuffled, new Date(2026, 10, 22)), 'CES');
    assert.equal(roleOn(shuffled, new Date(2027, 2, 31)), 'CES');
    assert.equal(roleOn(shuffled, new Date(2027, 3, 1)), 'Management');
});

test('rolesInRange: the 22 Nov 2026 promotion across the three 28-day periods around it — all CEA, then 7 days CEA and 21 CES, then all CES', () => {
    const k = byName('K. Jedlinski');
    // A period's shifts run from the day after the previous cut-off to its own cut-off, 28 days (paycalc-periods.js):
    // paid 20 Nov 2026, 18 Dec 2026 and 15 Jan 2027.
    assert.deepEqual(rolesInRange(k, new Date(2026, 9, 18), new Date(2026, 10, 14)), [{ role: 'CEA', days: 28 }]);
    assert.deepEqual(rolesInRange(k, new Date(2026, 10, 15), new Date(2026, 11, 12)), [{ role: 'CEA', days: 7 }, { role: 'CES', days: 21 }]);
    assert.deepEqual(rolesInRange(k, new Date(2026, 11, 13), new Date(2027, 0, 9)), [{ role: 'CES', days: 28 }]);
    assert.deepEqual(rolesInRange(byName('M. Campbell'), new Date(2026, 10, 15), new Date(2026, 11, 12)), [{ role: 'CEA', days: 28 }]);
    assert.deepEqual(rolesInRange(k, new Date(2026, 10, 22), new Date(2026, 10, 21)), [], 'an end before the start');
    assert.deepEqual(rolesInRange(k, new Date(2026, 10, 21), new Date(2026, 10, 22)), [{ role: 'CEA', days: 1 }, { role: 'CES', days: 1 }]);
});

// It goes stretch by stretch, not day by day (a keystroke in the Pay Calculator asks it of some seventy payslips): each step
// must land on the NEAREST change whatever order the history is written in, count a clock change's days whole, and join
// neighbours in one grade.
test('rolesInRange: several changes in one range, an unordered history, a clock change and a repeated grade', () => {
    const m = { role: 'CES', roleHistory: [{ role: 'CEA', until: new Date(2026, 9, 28) }, { role: 'CEA', until: new Date(2026, 9, 20) },
        { role: 'Dispatcher', until: new Date(2026, 9, 22) }] };
    assert.deepEqual(rolesInRange(/** @type {any} */ (m), new Date(2026, 9, 18, 9), new Date(2026, 9, 31)), [
        { role: 'CEA', days: 3 }, { role: 'Dispatcher', days: 2 }, { role: 'CEA', days: 6 }, { role: 'CES', days: 3 }]);
    const same = { role: 'CEA', roleHistory: [{ role: 'CEA', until: new Date(2026, 9, 20) }] };
    assert.deepEqual(rolesInRange(/** @type {any} */ (same), new Date(2026, 9, 18), new Date(2026, 9, 31)), [{ role: 'CEA', days: 14 }]);
});

// THE CALENDAR'S 💷 AND ✂️ AND THE PAY CALCULATOR'S PAYSLIPS ARE TWO SUMS (`getPaydaysAndCutoffs`; `getPeriods` in
// paycalc-periods.js, which takes no account of a bank holiday). Where they part, the two pages name different paydays: this
// says so years ahead. Red for a payday on a holiday means `getPeriods` needs the same move, not a wider test.
test('the Calendar and the Pay Calculator agree on every payday and cut-off', async () => {
    const { getPeriods } = await import('../paycalc-periods.js');
    const iso = (/** @type {Date} */ d) => formatISO(d);
    const pay = getPeriods().map(p => ({ payday: iso(p.payday), cutoff: iso(p.cutoff) }));
    const [first, last] = [pay[0].payday, pay[pay.length - 1].payday];
    const cal = [];
    for (let y = Number(first.slice(0, 4)); y <= Number(last.slice(0, 4)); y++) {
        const { paydays, cutoffs } = getPaydaysAndCutoffs(y);
        paydays.forEach((d, i) => cal.push({ payday: iso(d), cutoff: iso(cutoffs[i]) }));
    }
    const seen = cal.filter(c => c.payday >= first && c.payday <= last);
    assert.ok(seen.length > 25, `premise: ${seen.length} paydays compared`);
    assert.deepEqual(pay.filter(p => p.payday >= seen[0].payday), seen);
});

test('S. Faure: her Dispatcher line until Sun 28 Jun 2026, then the placeholder pattern 4 from Mon 29 Jun — whose bank holidays are rest days', () => {
    const m = teamMembers.find(x => x.name === 'S. Faure');
    assert.ok(m, 'S. Faure not found');
    const before = resolveMemberRoster(m, new Date(2026, 5, 28));          // Sun 28 Jun
    assert.equal(before.rosterType, 'dispatcher');
    assert.equal(before.currentWeek, 4);
    const after = resolveMemberRoster(m, new Date(2026, 5, 29));           // Mon 29 Jun
    assert.equal(after.rosterType, 'fixed');
    assert.equal(after.currentWeek, 4);
    assert.equal(getBaseShift(m, new Date(2026, 5, 29)), '09:00-16:00');   // Mon 29 Jun, her first day on it
    assert.equal(getBaseShift(m, new Date(2026, 7, 31)), 'RD', 'Mon 31 Aug 2026, the summer bank holiday: not worked on her line');
    assert.equal(getBaseShift(m, new Date(2026, 8, 1)), '09:00-16:00', 'Tue 1 Sep 2026, the next day');
    assert.equal(isChristmasLeaveDay(m, new Date(2026, 11, 25)), false,
        'Fri 25 Dec 2026: Christmas Day is a bank holiday, so she was never due at work — a rest day, not Christmas leave');
});

// A FIXED LINE THAT RESTS ON BANK HOLIDAYS (fixedRoster[4], v25.97). Until 29 Nov 2026 a Dispatcher earned a
// day in lieu for each bank holiday the resolved shift said they worked, so pattern 2 earned eight in 2027 and
// pattern 4 none. A Dispatcher's days in lieu are now the clerks' `lieuDays` (al-contract.js), so both read 22
// and the pattern difference is the rest day alone. A made-up member, so no roster name sits beside a leave figure.
test('a Dispatcher on a fixed line that rests on bank holidays: the days are rest days, and no line earns a day in lieu', () => {
    const on = (/** @type {number} */ pattern) => ({ name: 'Test Dispatcher', role: 'Dispatcher', rosterType: 'fixed', currentWeek: pattern });
    const year = getBankHolidays(2027);
    assert.equal(year.length, 8);
    assert.ok(year.every(d => d.getDay() >= 1 && d.getDay() <= 5), 'every 2027 bank holiday falls on a weekday');
    assert.equal(entitlementFor(on(2), 2027, []), 22, 'pattern 2 works all eight, and earns nothing the app counts');
    assert.equal(entitlementFor(on(4), 2027, []), 22, 'pattern 4 works none');
    const worked = [{ memberName: 'Test Dispatcher', date: '2027-05-03', type: 'rdw', value: 'RDW', source: 'manual' }];
    assert.equal(entitlementFor(on(4), 2027, worked), 22, 'nor does a bank holiday recorded as worked');
    // The rule is the bank holiday, not the weekday: the Monday after one is an ordinary working day.
    assert.equal(getBaseShift(on(4), new Date(2027, 4, 3)), 'RD');
    assert.equal(getBaseShift(on(4), new Date(2027, 4, 10)), '09:00-16:00');
    assert.equal(getBaseShift(on(2), new Date(2027, 4, 3)), '09:00-16:00');
});

test('a ROTATING line\'s week 4 still works its bank holidays: the rest rule belongs to the fixed pattern, not the number', () => {
    // Fixed pattern 4 and a rotating link's week 4 share only a number. Every rotating table, on every 2027
    // bank holiday, put on its own week 4: each must read exactly as its table says, rest day or shift.
    const DAY = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
    let shifts = 0;
    for (const [rosterType, table, len] of /** @type {[string, any, number][]} */ ([['main', weeklyRoster, CONFIG.MAIN_ROSTER_WEEKS], ['cea2027', cea2027Roster, CONFIG.CEA2027_ROSTER_WEEKS],
        ['bilingual', bilingualRoster, CONFIG.BILINGUAL_ROSTER_WEEKS], ['ces', cesRoster, CONFIG.CES_ROSTER_WEEKS],
        ['dispatcher', dispatcherRoster, CONFIG.DISPATCHER_ROSTER_WEEKS]])) {
        for (const bh of getBankHolidays(2027)) {
            const currentWeek = Array.from({ length: len }, (_, i) => i + 1)
                .find(c => getWeekNumberForDate(bh, { rosterType, currentWeek: c }) === 4);
            const want = table[4][DAY[bh.getDay()]];
            assert.equal(getBaseShift({ name: 'Test', role: 'CEA', rosterType, currentWeek }, bh), want, `${rosterType} week 4, ${bh.toDateString()}`);
            if (want !== 'RD' && want !== 'OFF') shifts++;
        }
    }
    assert.ok(shifts > 0, 'no rotating week 4 has a shift on a 2027 bank holiday, so this test checks nothing');
});


// ── A JOINER'S RECORD IS COMPLETE, OR IT INVENTS A LEAVE BALANCE (3 Sep 2026) ───────────────────
// Adding a member is a hand-edit to `teamMembers` followed by a checklist, and the field most easily
// left off is `proRatedAL`. Leaving it off is not an error anybody sees: `getALEntitlement` falls
// through to the role's FULL-YEAR entitlement, so a member who joined in October is credited a whole
// year's leave. The figure is plausible, it renders everywhere a real one would, and the only person
// positioned to notice is the member — who has no reason to think it is wrong.
//
// `noProRate: true` is the deliberate opposite (a secondment return: mid-year start, full-year pay
// and leave), so it satisfies the rule too. What the rule refuses is SILENCE: a start date with
// neither answer beside it.
describe('every mid-year joiner says what their leave should be', () => {
    test('a startDate carries proRatedAL for that year, or noProRate', () => {
        const missing = teamMembers
            .filter(m => m.startDate)
            .filter(m => !m.noProRate && m.proRatedAL?.[m.startDate.getFullYear()] === undefined)
            .map(m => `${m.name} (${m.role}, started ${m.startDate.toISOString().slice(0, 10)})`);

        assert.deepEqual(missing, [],
            'these members joined mid-year with no leave entitlement recorded for that year, so '
            + `getALEntitlement gives them a FULL year's:\n  ${missing.join('\n  ')}\n`
            + 'Add proRatedAL: { <year>: N }, or noProRate: true if their leave really is full-year.');
    });

    test('and startDate is midnight, because the pay pro-rata depends on it', () => {
        // `calcProRateFactor` subtracts a midnight start from a NOON cutoff and rounds the result,
        // relying on the difference always landing on X.5. A time component breaks that by less than
        // a day — which is exactly the size of error that changes one period's hours and nothing else,
        // so it never looks like a bug in the date.
        const notMidnight = teamMembers
            .filter(m => m.startDate)
            .filter(m => m.startDate.getHours() || m.startDate.getMinutes()
                || m.startDate.getSeconds() || m.startDate.getMilliseconds())
            .map(m => `${m.name} (${m.startDate.toISOString()})`);

        assert.deepEqual(notMidnight, [],
            `startDate must be midnight local — new Date(year, month-1, day):\n  ${notMidnight.join('\n  ')}`);
    });
});

// ── THE MEMBER TABLE SAYS NOTHING ABOUT ANYBODY'S ABSENCE OR HEALTH (whole-app review, 10 Nov 2026) ─
// roster-member-data.js is served to anyone, from both origins, with no sign-in (its own header). A
// roster MOVE is public — it is on the station's printed rosters — but whether somebody is away, and
// why, is not: absences sit behind a claim in Firestore, and their reason is never recorded anywhere.
// A row's comment once said more than the move, and payroll-anonymity.test.mjs could not see it — it
// matches a name and a term on the SAME line, and that comment put them lines apart.
// The member table's comments — nothing about anybody's absence, health, history or leave — are held by ONE
// detector, in public-data-classification.test.mjs ("roster-member-data.js is world-readable, and so are its comments").

// ── A DISPATCHER'S LIEU DAYS SURVIVE PRO-RATING (v22.50, owner decision 3 Sep 2026) ─────────────
// A Dispatcher's entitlement is 22 plus the days in lieu for bank holidays worked — since 29 Nov 2026 the
// count the roster clerks credit (`lieuDays`), not one the app makes. Those two halves mean different
// things: the 22 is an allowance for a year's service, so a part-year deserves part of it; a lieu day is
// owed because a specific day was worked, and joining in June does not make that day less worked.
//
// `proRatedAL` used to be checked before the Dispatcher branch and returned outright, so a mid-year
// Dispatcher's joining year skipped the lieu days entirely. Nothing errors when a leave balance is two
// days short: it renders, it books against, and the only person who could notice is the member.
describe('a Dispatcher who joined mid-year keeps the days they earned', () => {
    const dispatcher = (extra = {}) => ({
        name: 'T. Test', role: 'Dispatcher', rosterType: 'dispatcher', currentWeek: 1, ...extra,
    });
    // A worked bank holiday, which no longer moves the figure (owner, 29 Nov 2026).
    const workedBH = [{ memberName: 'T. Test', date: '2026-08-31', type: 'rdw' }];

    test('proRatedAL scales the BASE — the clerks\u2019 days in lieu are still added', () => {
        const m = dispatcher({ startDate: new Date(2026, 5, 29), proRatedAL: { 2026: 12 }, lieuDays: { 2026: 2 } });
        assert.equal(getALEntitlement(m, 2026), 14, 'a pro-rated Dispatcher must still be credited the clerks\u2019 days');
        assert.equal(entitlementFor(dispatcher({ startDate: new Date(2026, 5, 29), proRatedAL: { 2026: 12 } }), 2026, workedBH), 12,
            'and with none credited, exactly the transcribed figure, whatever was worked');
    });

    test('a year with no proRatedAL is unchanged — base 22 plus that year\u2019s days in lieu', () => {
        const m = dispatcher({ startDate: new Date(2026, 5, 29), proRatedAL: { 2026: 12 }, lieuDays: { 2027: 1 } });
        assert.equal(getALEntitlement(m, 2027), 23);
        assert.equal(getALEntitlement(m, 2028), 22);
    });

    test('and no OTHER role gained a lieu component', () => {
        // The fix reorders two checks. The risk in reordering is the branch you did not mean to move:
        // for every other role proRatedAL is the whole answer, because there is nothing earned in it.
        for (const [role, full] of [['CEA', 32], ['CES', 34]]) {
            const joiner = { name: 'X', role, rosterType: 'main', currentWeek: 1, proRatedAL: { 2026: 19 } };
            assert.equal(getALEntitlement(joiner, 2026, workedBH), 19, `${role} joiner keeps its pro-rated figure`);
            assert.equal(getALEntitlement({ ...joiner, proRatedAL: undefined }, 2026, workedBH), full);
        }
    });

    test('an unresolved member is still null, not a number', () => {
        assert.equal(getALEntitlement(null, 2026, []), null);
        assert.equal(getALEntitlement({ name: 'Y', role: 'Management' }, 2026, []), null);
    });
});

// ── A MEMBER'S FIRST DAY IS THEIRS (the start-date boundary) ────────────────────────────────────
// `getBaseShift` hides everything BEFORE a member joins, and the whole of that rule is one
// comparison. Move it by a day — `<` to `<=` — and the join day itself becomes a rest day.
//
//   SWALLOWING THE FIRST DAY is silent. 'RD' is a legitimate value, it renders as an ordinary rest
//   day, and the one person positioned to notice is a new starter who does not yet know what their
//   roster should look like. It also travels: `al-entitlement.js` never charges leave against a rest
//   day, and the roster-import alignment detector correlates each parsed week against this same base
//   pattern — so a wrong first day quietly weakens the only import witness the model cannot influence.
//
//   SHOWING A SHIFT BEFORE THEY JOINED is the older defect, and the loud one. The tests below pin
//   both edges of the same comparison.
//
// Every case is DERIVED from the live roster, and the expectation is always the SAME member with
// `startDate` removed: that path skips the suppression branch entirely, so it states what the roster
// holds for that day without asking the code under test to confirm itself. The constructed cases
// keep the sweep having teeth on a roster where nobody happens to work their first day.
describe("a member's first day is theirs", () => {
    const joiners = () => teamMembers.filter(m => m.startDate);
    /** The roster's own answer for a date, with the join-date rule taken out of the picture. */
    const unsuppressed = (m, date) => getBaseShift({ ...m, startDate: undefined }, date);
    const dayOf = (m, offset = 0) => new Date(
        m.startDate.getFullYear(), m.startDate.getMonth(), m.startDate.getDate() + offset);

    describe('never swallows the join day', () => {
        test('every joiner sees what the roster holds on the day they start', () => {
            const wrong = joiners()
                .map(m => ({ m, want: unsuppressed(m, dayOf(m)), got: getBaseShift(m, dayOf(m)) }))
                .filter(({ want, got }) => want !== got)
                .map(({ m, want, got }) =>
                    `${m.name} starts ${m.startDate.toDateString()}: roster says ${want}, getBaseShift says ${got}`);

            assert.deepEqual(wrong, [],
                'the start date is INCLUSIVE — a member works the day they join:\n  ' + wrong.join('\n  '));
        });

        test('and the sweep above is not vacuous — somebody really does work their first day', () => {
            // If this ever fails the roster has changed rather than the code: every current joiner
            // would be starting on a rest day, so the sweep could no longer see the boundary move.
            // The two constructed cases below cover it regardless.
            const working = joiners().filter(m => unsuppressed(m, dayOf(m)) !== 'RD').map(m => m.name);
            assert.ok(working.length,
                'no live joiner works their first day, so the sweep can no longer detect an off-by-one '
                + 'at the boundary — rely on the constructed cases below');
        });
    });

    describe('and never shows a day before it', () => {
        test('the day before a start date is suppressed for every joiner', () => {
            const leaked = joiners()
                .filter(m => getBaseShift(m, dayOf(m, -1)) !== 'RD')
                .map(m => `${m.name}: ${getBaseShift(m, dayOf(m, -1))} on ${dayOf(m, -1).toDateString()}`);
            assert.deepEqual(leaked, [], 'pre-start days must be RD:\n  ' + leaked.join('\n  '));
        });

        test('and suppression is doing work — at least one of those days is a shift on the roster', () => {
            // Otherwise the test above would pass on a getBaseShift with no start-date rule at all.
            const suppressed = joiners().filter(m => unsuppressed(m, dayOf(m, -1)) !== 'RD').map(m => m.name);
            assert.ok(suppressed.length,
                'every joiner is rostered off the day before they start, so the pre-start assertion '
                + 'would hold with the suppression removed entirely');
        });
    });

    // Constructed from the live roster rather than from a literal: pick a real member and a real
    // date their pattern says they work, then make that date their start date. It asserts the same
    // boundary as the sweep and cannot go vacuous while anybody on the roster works anything.
    describe('a date made into a first day keeps its shift', () => {
        /** First 2026 date for which `member`'s roster satisfies `want`, or null. */
        const findDay = (member, want) => {
            for (let i = 0; i < 400; i++) {
                const date = new Date(2026, 0, 1 + i);
                if (want(unsuppressed(member, date))) return date;
            }
            return null;
        };

        test('a worked turn is still a worked turn on the day it becomes a start date', () => {
            const member = teamMembers.find(m => !m.hidden && !m.startDate && m.rosterType === 'main');
            assert.ok(member, 'precondition: a main-roster member with no start date of their own');
            const day = findDay(member, s => /^\d{2}:\d{2}-\d{2}:\d{2}$/.test(s));
            assert.ok(day, 'precondition: that member works at least one day in 2026');

            const joiner = { ...member, startDate: new Date(day.getFullYear(), day.getMonth(), day.getDate()) };
            assert.equal(getBaseShift(joiner, day), unsuppressed(member, day),
                'the join day keeps its rostered turn');
            assert.equal(getBaseShift(joiner, new Date(day.getFullYear(), day.getMonth(), day.getDate() - 1)), 'RD',
                'the day before it is still suppressed');
        });

        test('and so is a SPARE day, which is the quietest version of the same loss', () => {
            // SPARE → RD reads as one more rest day rather than as anything missing, so nothing on
            // the calendar distinguishes it from a correct week.
            const member = teamMembers.find(m => !m.hidden && !m.startDate && findDay(m, s => s === 'SPARE'));
            assert.ok(member, 'precondition: some live pattern carries a SPARE day');
            const day = findDay(member, s => s === 'SPARE');
            const joiner = { ...member, startDate: new Date(day.getFullYear(), day.getMonth(), day.getDate()) };
            assert.equal(getBaseShift(joiner, day), 'SPARE', 'a first day spent on standby is still a SPARE day');
        });
    });
});

// ── SPARE IS STANDBY, NOT WORK ─────────────────────────────────────────────────────────────────
// `isWorkedShift` is one expression naming five values, and it is the single source CLAUDE.md's
// "isWorkedShift: false for RD, OFF, SPARE, AL, SICK" line describes. Two consumers read it and both
// fail quietly when a value falls out of the set:
//
//   THE BOXING DAY DAY IN LIEU is the expensive one (christmas-leave.js → boxingDayLieuDays). Working
//   Boxing Day when due at work earns a day; counting a standby day as worked credits a day never
//   earned, and an entitlement one day high is a plausible number, found only when the year runs out
//   a day early.
//
//   THE CALENDAR RENDERER draws a SPARE day for a permanent-shift member as an early or late shift
//   instead of standby — pinned in calendar-renderer.test.mjs, which consumes the REAL predicate.
//
// The entitlement cases drive `entitlementFor`, not the predicate: the rule being right is not the
// same fact as the count asking it.
describe('SPARE is standby, not work', () => {
    const NOT_WORKED = ['RD', 'OFF', 'SPARE', 'AL', 'SICK'];
    const WORKED     = ['RDW', '06:00-14:00', '21:00-05:00', 'TRG', 'TRG RDW 09:00-17:00'];
    // An invented CEA on a main line due at work on Boxing Day 2026, found from the pattern.
    const week = Array.from({ length: CONFIG.MAIN_ROSTER_WEEKS }, (_, i) => i + 1)
        .find(w => isChristmasLeaveDay({ name: 'T. Test', role: 'CEA', rosterType: 'main', currentWeek: w }, new Date(2026, 11, 26)));
    const member = () => ({ name: 'T. Test', role: 'CEA', rosterType: 'main', currentWeek: week });
    const BOXING = '2026-12-26';
    const onBoxing = (/** @type {string} */ value, /** @type {string} */ type) => [{ memberName: 'T. Test', date: BOXING, value, type, source: 'manual' }];

    describe('never counts a day nobody worked', () => {
        test('a standby Boxing Day earns no day in lieu, where the same day worked earns one', () => {
            assert.ok(week, 'premise: a main line due at work on Boxing Day 2026');
            const spare = entitlementFor(member(), 2027, onBoxing('SPARE', 'spare_shift'));
            const rdw   = entitlementFor(member(), 2027, onBoxing('RDW', 'rdw'));
            assert.equal(Number(rdw) - Number(spare), 1,
                'the same Boxing Day worked and spent on standby must differ by exactly one lieu day');
        });

        test('and no other non-worked value counts either — one figure for the whole set', () => {
            const spare = entitlementFor(member(), 2027, onBoxing('SPARE', 'spare_shift'));
            for (const value of NOT_WORKED) {
                assert.equal(entitlementFor(member(), 2027, onBoxing(value, 'shift')), spare,
                    `${value} on Boxing Day must not earn a day in lieu`);
            }
        });

        test('the predicate itself says so for every value in the set', () => {
            for (const value of NOT_WORKED) {
                assert.equal(isWorkedShift(value), false, `${value} is not a worked day`);
            }
        });

        test('nor is an EMPTY value — no shift at all is not a worked day (28 Nov 2026)', () => {
            for (const value of [null, undefined, '']) {
                assert.equal(isWorkedShift(value), false, `${JSON.stringify(value)} is not a worked day`);
            }
        });
    });

    describe('and never loses a day that was', () => {
        test('a rest day worked, a rostered turn and an Other day all count', () => {
            for (const value of WORKED) {
                assert.equal(isWorkedShift(value), true, `${value} is a worked day`);
            }
        });

        test('the lieu count agrees — a worked Boxing Day is one day up on standby', () => {
            const spare = Number(entitlementFor(member(), 2027, onBoxing('SPARE', 'spare_shift')));
            for (const value of ['RDW', '06:00-14:00']) {
                assert.equal(entitlementFor(member(), 2027, onBoxing(value, 'shift')), spare + 1,
                    `${value} on Boxing Day earns a day in lieu`);
            }
        });
    });
});

// hasTeamGradeLine — who Team View draws and "Who's on with me" lists. Invented rows, because on the live roster
// every row off a team grade is also hidden, so a predicate that dropped either half would still pass there.
describe('hasTeamGradeLine — not hidden, and a team grade', () => {
    const row = (/** @type {object} */ extra) => /** @type {any} */ ({ name: 'Q. Invented', currentWeek: 1, rosterType: 'main', role: 'CEA', ...extra });
    test('a visible member of each team grade has a line', () => {
        for (const role of ['CEA', 'CES', 'Dispatcher']) assert.equal(hasTeamGradeLine(row({ role })), true, role);
    });
    test('a hidden row has none, whatever its grade', () => {
        assert.equal(hasTeamGradeLine(row({ hidden: true })), false);
    });
    test('a visible row off the team grades has none', () => {
        assert.equal(hasTeamGradeLine(row({ role: 'Management' })), false);
        assert.equal(hasTeamGradeLine(row({ role: 'Other Staff' })), false);
    });
    test('no member, no line', () => {
        assert.equal(hasTeamGradeLine(null), false);
        assert.equal(hasTeamGradeLine(undefined), false);
    });
});
