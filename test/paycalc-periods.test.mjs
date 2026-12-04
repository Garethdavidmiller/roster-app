// @lane unit
/**
 * Unit tests for:
 *   paycalc-periods.js — period arithmetic, BH/Boxing Day detection, navigation
 *   paycalc-settings.js — pure helpers: getEffectiveContr, getProRateFactor, settingsKey
 *   paycalc-backpay.js  — _bpAwardTaxYear
 *
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/paycalc-periods.test.mjs
 *
 * DOM-dependent functions (buildPeriodSelect, saveSettings, loadSettings,
 * updateTyTabs, updateBhRows, confirmSettings) are not tested here; they belong
 * in a Playwright smoke suite (item 7 of the test plan).
 */
import { test, describe, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { calcProRateFactor, computeTax, getThresholds } from '../paycalc-calc.js';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';

// ── Mock-controllable state ───────────────────────────────────────────────────

const { store: _ls } = installMemoryStorage();
let   _session        = null;
const _teamMembersData = [];        // mutated per-test; same reference used by mock
let   _bhDatesForYear = {};         // year → Date[] — controls the getBankHolidays mock bhsForYear reads

mock.module('../firebase-client.js', {
    namedExports: {
        auth:                           {},
        authReady:                      Promise.resolve(),
        onAuthStateChanged:             () => () => {},
        signInWithEmailAndPassword:     async () => {},
        createUserWithEmailAndPassword: async () => {},
        signInAnonymously:              async () => {},
        signOut:                        async () => {},
        db:                             null,
        collection:                     () => {},
        query:                          () => {},
        where:                          () => {},
        getDocs:                        async () => ({ forEach: () => {}, docs: [] }),
        COLLECTIONS:                    { overrides: 'overrides', clientErrors: 'clientErrors' },
        nameToEmail:                    n => n + '@test',
        normaliseSurname:               n => n,
    },
});

mock.module('../session.js', {
    namedExports: {
        AUTH_KEY:             'myb_admin_session',
        SESSION_MS:           30 * 24 * 60 * 60 * 1000,
        getSession:           () => _session,
        saveSession:          () => {},
        clearSession:         async () => {},
        ensureFirebaseSession: async () => {},
        sessionReady:         Promise.resolve(),
        resolveSession:       () => {},
    },
});

// The REAL module — its role → grade rule and money parsers among it — so the mock cannot restate them.
const _realRosterData = await import('../roster-data.js?real');
mock.module('../roster-data.js', {
    namedExports: {
        ..._realRosterData,   // the shipped module; only what is listed below is replaced
        // The REAL bhsForYear (paycalc-periods.js, Nov 2026) over these dates: Boxing Day dropped.
        getBankHolidays: /** @param {number} y */ y => _bhDatesForYear[y] || [],
        teamMembers:     _teamMembersData,
        APP_VERSION:     '13.00',
        CONFIG:          { ADMIN_NAMES: [], LINKS_DESIGNERS: [], MAX_YEAR: 2027, MIN_YEAR: 2025 },
        avatarInitials:  () => '??',
        avatarHue:       () => 0,
    },
});

mock.module('../paycalc-roster-suggestions.js', {
    namedExports: {
        getRosterSuggestion:   async () => ({}),
        fetchOverridesForPeriod: async () => {},
    },
});

const {
    CONFIG: PC_CONFIG, getPeriods, payslipPeriodNum,
    hasBoxingDay, hasBankHoliday,
    _setSelectPeriod, prevPeriod, nextPeriod,
    computeEarliestVisiblePNum, setEarliestVisiblePeriod, getEarliestVisiblePNum,
    visiblePeriods, isTaxYearVisible, ytdAutoSource, ytdSourceOffered, payslipMayBeInHand,
    periodLinkMissNote, ytdUpdateFrom, ytdAnchorStatus, ytdSourceToStamp, appendPayslipOptions, ytdSourceAfterRetype,
    periodPaidInMonth, YTD_SRC_EARLY,
} = await import('../paycalc-periods.js');

const {
    settingsKey, getEffectiveContr, getProRateFactor,
} = await import('../paycalc-settings.js');
const { getContr } = await import('../paycalc-grade-setting.js');

const { _bpAwardTaxYear, raiseByPercent, bpStoryHtml } = await import('../paycalc-backpay.js');
const { _accrueBackPayPeriod, paidInPeriodNum, awardWindowFactor, _awardBackdateDate } = await import('../paycalc-backpay-accrual.js');

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Reset all controllable state between tests. */
function reset() {
    _ls.clear();
    _session = null;
    _bhDatesForYear = {};
    _teamMembersData.length = 0;
    delete global.document;
}

/**
 * Build a minimal period object for pure-function tests.
 * start/cutoff are midnight local; payday is 6 days after cutoff.
 * @param {number} sy @param {number} sm @param {number} sd  start year/month(1-12)/day
 * @param {number} cy @param {number} cm @param {number} cd  cutoff year/month/day
 * @param {number} [num]  period number (default 48)
 */
function makePeriod(sy, sm, sd, cy, cm, cd, num = 48) {
    const start  = new Date(sy, sm - 1, sd);
    const cutoff = new Date(cy, cm - 1, cd);
    const payday = new Date(cy, cm - 1, cd + 6);
    return { start, cutoff, payday, num };
}

/**
 * Build a fake <select> element backed by the full period list.
 * @param {number} currentPNum  initially "selected" period number
 */
function makeFakeSel(currentPNum) {
    const options = getPeriods().map(p => ({ value: String(p.num), selected: false }));
    // RECORDS the events dispatched on it. A real `<select>` always has `dispatchEvent`, and
    // `_setSelectPeriod` uses it to announce a selection nothing else can observe — `option.selected`
    // mutates no attribute and fires no event, so the enhanced trigger has no other way to know
    // (v23.42; the picker named the wrong tax year for six releases). A fake without it would have
    // forced the production code to guard the call, which is a harness dictating the shipped code.
    return { value: String(currentPNum), options, events: [],
             dispatchEvent(/** @type {any} */ e) { this.events.push(e.type); return true; } };
}

// ─────────────────────────────────────────────────────────────────────────────
// paycalc-periods.js — getPeriods
// ─────────────────────────────────────────────────────────────────────────────

describe('getPeriods', () => {
    test('returns LAST_OFFSET − FIRST_OFFSET + 1 periods', () => {
        const expected = PC_CONFIG.LAST_OFFSET - PC_CONFIG.FIRST_OFFSET + 1;
        assert.equal(getPeriods().length, expected);
    });

    test('P48 payday is Friday 13 Feb 2026 (the CONFIG anchor)', () => {
        const p = getPeriods().find(p => p.num === 48);
        assert.ok(p, 'P48 missing');
        assert.equal(p.payday.getFullYear(), 2026);
        assert.equal(p.payday.getMonth(),    1);   // February (0-indexed)
        assert.equal(p.payday.getDate(),     13);
        assert.equal(p.payday.getDay(),      5);   // Friday
    });

    test('P48 cutoff is Saturday 7 Feb 2026 (payday − 6)', () => {
        const p = getPeriods().find(p => p.num === 48);
        assert.ok(p);
        assert.equal(p.cutoff.getDate(),  7);
        assert.equal(p.cutoff.getMonth(), 1);   // February
        assert.equal(p.cutoff.getDay(),   6);   // Saturday
    });

    test('P48 start is Sunday 11 Jan 2026 (cutoff − 27 days)', () => {
        const p = getPeriods().find(p => p.num === 48);
        assert.ok(p);
        assert.equal(p.start.getDate(),  11);
        assert.equal(p.start.getMonth(), 0);   // January
        assert.equal(p.start.getDay(),   0);   // Sunday
    });

    test('every consecutive payday is exactly 28 CALENDAR days apart (DST-safe)', () => {
        // Compare in calendar days, not exact milliseconds: getPeriods() anchors every date at
        // LOCAL noon via setDate arithmetic, so under a DST timezone (TZ=Europe/London — the
        // timezone staff actually live in) a gap that spans a clock change is 28 days ± 1 hour.
        // The old strict ms/86400000 === 28 assertion failed there (P44→P45 spans the autumn
        // change → 28.0417), making `npm test` spuriously red on any UK-configured machine.
        const periods = getPeriods();
        for (let i = 1; i < periods.length; i++) {
            const diffDays = Math.round((periods[i].payday - periods[i - 1].payday) / 86400000);
            assert.equal(diffDays, 28,
                `gap P${periods[i-1].num}→P${periods[i].num} should be 28 calendar days`);
            // And the noon anchor survives every transition — the app's DST-safety invariant.
            assert.equal(periods[i].payday.getHours(), 12,
                `P${periods[i].num} payday must stay anchored at local noon`);
        }
    });

    test('first period number is 48 + FIRST_OFFSET and last is 48 + LAST_OFFSET', () => {
        const periods = getPeriods();
        assert.equal(periods[0].num,                  48 + PC_CONFIG.FIRST_OFFSET);
        assert.equal(periods[periods.length - 1].num, 48 + PC_CONFIG.LAST_OFFSET);
    });

    test('each period start is exactly one CALENDAR day after the previous cutoff (DST-safe)', () => {
        const periods = getPeriods();
        for (let i = 1; i < periods.length; i++) {
            const prevCutoff = periods[i - 1].cutoff;
            const curStart   = periods[i].start;
            // Rounded for the same DST reason as the payday-gap test above (a start landing on a
            // clock-change Sunday makes the exact diff 1 ± 1/24).
            const diffDays   = Math.round((curStart - prevCutoff) / 86400000);
            assert.equal(diffDays, 1,
                `P${periods[i].num} start should be the day after P${periods[i-1].num} cutoff`);
        }
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// paycalc-periods.js — payslipPeriodNum (printed payslip number: weeks-into-year, ×4, resets April)
// ─────────────────────────────────────────────────────────────────────────────
// Whole-app review, Oct 2026: a deep link to a payday the calculator does not carry opened the
// current payslip and said nothing, so its figures read as the ones the member had asked for.
describe('periodLinkMissNote', () => {
    const periods = [{ payday: new Date(2025, 3, 11, 12) }, { payday: new Date(2027, 2, 12, 12) }];
    test('names what was asked for and the range on offer', () => {
        assert.equal(periodLinkMissNote('9 April 2027', periods),
            "There's no payslip for 9 April 2027 in the calculator — it covers payslips paid 11 April 2025 to 12 March 2027.");
    });
    test('says nothing when the link matched, or when there is no list', () => {
        assert.equal(periodLinkMissNote('', periods), '');
        assert.equal(periodLinkMissNote('9 April 2027', []), '');
    });
});

// Owner, 10 Nov 2026: "When you open the pay calculator at the moment, it defaults to December's
// payslip when we haven't had November's yet." The Calendar's Pay button sends the month on screen
// (?month=), and a month means the payslip PAID in it — the 💷 in that month's grid.
describe('periodPaidInMonth — the payslip a month on the Calendar means', () => {
    const periods = getPeriods();
    const paidOn = (/** @type {any} */ p) => p && `${p.payday.getFullYear()}-${p.payday.getMonth() + 1}-${p.payday.getDate()}`;
    test('November 2026 is the 20 Nov payslip, not the 18 Dec one whose shifts start on the 15th', () => {
        // The old rule, for the record: the payslip whose shifts cover 15 Nov is paid in December.
        const mid = new Date(2026, 10, 15, 12);
        assert.equal(paidOn(periods.find((/** @type {any} */ p) => p.start <= mid && mid <= p.cutoff)), '2026-12-18',
            'premise: the shifts covering 15 Nov are paid on 18 Dec');
        assert.equal(paidOn(periodPaidInMonth(periods, 2026, 11, new Date(2026, 10, 10, 9))), '2026-11-20');
    });
    test('the month we are in, once its payday has gone, is the next payslip (owner, 27 Nov 2026)', () => {
        // "It is November 27th so it really should have changed to the next payslip on November 21st."
        assert.equal(paidOn(periodPaidInMonth(periods, 2026, 11, new Date(2026, 10, 19, 23))), '2026-11-20', 'the day before: still to come');
        assert.equal(paidOn(periodPaidInMonth(periods, 2026, 11, new Date(2026, 10, 20, 9))), '2026-11-20', 'payday morning: still to come');
        assert.equal(paidOn(periodPaidInMonth(periods, 2026, 11, new Date(2026, 10, 20, 13))), '2026-12-18',
            'paid from payday\'s midday, as the calculator\'s own default reads it');
        assert.equal(paidOn(periodPaidInMonth(periods, 2026, 11, new Date(2026, 10, 21, 9))), '2026-12-18');
        assert.equal(paidOn(periodPaidInMonth(periods, 2026, 11, new Date(2026, 10, 27, 9))), '2026-12-18', 'the reported day');
        assert.equal(paidOn(periodPaidInMonth(periods, 2026, 11, new Date(2026, 10, 30, 23))), '2026-12-18', 'the last evening of the month');
        // …and it is the calculator's own default, so the button and a plain open agree.
        const now = new Date(2026, 10, 27, 9);
        assert.equal(periodPaidInMonth(periods, 2026, 11, now), periods.find((/** @type {any} */ p) => p.payday > now));
    });
    test('a month that is over still means the payslip paid in it; a month to come, the one due in it', () => {
        const now = new Date(2026, 10, 27, 9);
        assert.equal(paidOn(periodPaidInMonth(periods, 2026, 10, now)), '2026-10-23', 'October, looking back');
        assert.equal(paidOn(periodPaidInMonth(periods, 2026, 12, now)), '2026-12-18', 'December, to come');
        assert.equal(paidOn(periodPaidInMonth(periods, 2027, 1, now)), '2027-1-15', 'January, to come');
    });
    test('every month in the range opens a payslip paid in that month', () => {
        const now = new Date(2026, 10, 10, 9);
        for (const p of periods) {
            const y = p.payday.getFullYear(), m = p.payday.getMonth() + 1;
            const got = periodPaidInMonth(periods, y, m, now);
            assert.ok(got, `${y}-${m}: a month with a payday opens a payslip`);
            assert.equal(got.payday.getFullYear() * 12 + got.payday.getMonth(), y * 12 + m - 1, `${y}-${m} opened ${paidOn(got)}`);
        }
    });
    test('a month with two paydays opens the first still to be paid, or the later once both are', () => {
        const july = periods.filter((/** @type {any} */ p) => p.payday.getFullYear() === 2026 && p.payday.getMonth() === 6).map(paidOn);
        assert.deepEqual(july, ['2026-7-3', '2026-7-31'], 'premise: July 2026 has two paydays');
        assert.equal(paidOn(periodPaidInMonth(periods, 2026, 7, new Date(2026, 6, 1, 9))), '2026-7-3', 'both to come: the first');
        assert.equal(paidOn(periodPaidInMonth(periods, 2026, 7, new Date(2026, 6, 3, 13))), '2026-7-31', 'the 3rd paid at noon: the next');
        assert.equal(paidOn(periodPaidInMonth(periods, 2026, 7, new Date(2026, 6, 10, 9))), '2026-7-31');
        assert.equal(paidOn(periodPaidInMonth(periods, 2026, 7, new Date(2026, 10, 10, 9))), '2026-7-31', 'both paid: the later');
    });
    test('null for a month with no payslip on offer, so the page can say so', () => {
        const now = new Date(2026, 10, 10, 9);
        assert.equal(periodPaidInMonth(periods, 2025, 3, now), null, 'before the first tax year');
        assert.equal(periodPaidInMonth(periods, 2027, 4, now), null, 'after the last payslip, 12 Mar 2027');
        assert.equal(periodPaidInMonth(periods, 2027, 3, now)?.num, periods[periods.length - 1].num, 'March 2027 is the last one');
        const fromJoinYear = periods.filter((/** @type {any} */ p) => p.num >= 48 + PC_CONFIG.TAX_YEARS[1].first);
        assert.equal(periodPaidInMonth(fromJoinYear, 2025, 11, now), null, 'before a new starter\'s join year');
        assert.equal(periodPaidInMonth([], 2026, 11, now), null);
    });
});

describe('payslipPeriodNum', () => {
    const printedFor = num => payslipPeriodNum({ num });

    test('April (first period of a tax year) prints "Period 4"', () => {
        assert.equal(printedFor(37), 4);  // 2025/26 first period (~11 Apr 2025)
        assert.equal(printedFor(50), 4);  // 2026/27 first period (~10 Apr 2026)
    });

    test('the anchor 13 Feb 2026 prints "Period 48"', () => {
        assert.equal(printedFor(48), 48); // 12th period of 2025/26
    });

    test('last period of a tax year prints "Period 52"', () => {
        assert.equal(printedFor(49), 52); // 2025/26 last (13th, ~13 Mar 2026)
        assert.equal(printedFor(62), 52); // 2026/27 last (13th, ~11 Mar 2027)
    });

    test('advances by exactly 4 per period within a tax year', () => {
        assert.equal(printedFor(38), 8);
        assert.equal(printedFor(39), 12);
        assert.equal(printedFor(54), 20); // 31 Jul 2026 — 5th period of 2026/27
    });

    test('resets each April (52 → 4 across the tax-year boundary)', () => {
        assert.equal(printedFor(49), 52); // last of 2025/26
        assert.equal(printedFor(50), 4);  // first of 2026/27
    });

    test('every period prints a multiple of 4 in 4..52', () => {
        for (const p of getPeriods()) {
            const n = payslipPeriodNum(p);
            assert.equal(n % 4, 0, `P(internal ${p.num}) printed ${n} — not a multiple of 4`);
            assert.ok(n >= 4 && n <= 52, `P(internal ${p.num}) printed ${n} — out of 4..52`);
        }
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// paycalc-periods.js — member visibility clamp (new starters see "from this year onwards")
// ─────────────────────────────────────────────────────────────────────────────
describe('computeEarliestVisiblePNum', () => {
    const FLOOR = 48 + PC_CONFIG.FIRST_OFFSET; // 37 — first supported period (2025/26)
    const FIRST_2627 = 50;                      // 48 + 2 — first period of 2026/27

    test('no member / no startDate → no clamp (range floor)', () => {
        assert.equal(computeEarliestVisiblePNum(null), FLOOR);
        assert.equal(computeEarliestVisiblePNum({ name: 'X' }), FLOOR);
    });

    test('startDate this tax year (2026/27) → clamped to first period of 2026/27', () => {
        assert.equal(computeEarliestVisiblePNum({ startDate: new Date(2026, 3, 20) }), FIRST_2627); // 20 Apr 2026
        assert.equal(computeEarliestVisiblePNum({ startDate: new Date(2026, 4, 5) }),  FIRST_2627); // 5 May 2026
        assert.equal(computeEarliestVisiblePNum({ startDate: new Date(2026, 5, 3) }),  FIRST_2627); // 3 Jun 2026
    });

    test('startDate in a prior tax year (2025/26) → no effective clamp', () => {
        assert.equal(computeEarliestVisiblePNum({ startDate: new Date(2025, 8, 1) }), FLOOR); // 1 Sep 2025
    });

    test('noProRate secondment return is NOT clamped even with a this-year startDate', () => {
        assert.equal(computeEarliestVisiblePNum({ startDate: new Date(2026, 5, 9), noProRate: true }), FLOOR);
    });
});

describe('setEarliestVisiblePeriod / visiblePeriods / isTaxYearVisible', () => {
    test('a 2026/27 starter sees only 2026/27 periods and tab', () => {
        setEarliestVisiblePeriod({ startDate: new Date(2026, 3, 20) });
        assert.equal(getEarliestVisiblePNum(), 50);
        const nums = visiblePeriods().map(p => p.num);
        assert.ok(nums.every(n => n >= 50), 'no period before P50 (Apr 2026) is visible');
        assert.ok(!nums.includes(49), '2025/26 last period (49) hidden');
        assert.equal(isTaxYearVisible({ first: -11, last: 1 }),  false); // 2025/26 hidden
        assert.equal(isTaxYearVisible({ first: 2,   last: 14 }), true);  // 2026/27 visible
    });

    test('an unclamped member sees the whole range again', () => {
        setEarliestVisiblePeriod(null);
        assert.equal(getEarliestVisiblePNum(), 48 + PC_CONFIG.FIRST_OFFSET);
        assert.equal(visiblePeriods().length, getPeriods().length);
        assert.equal(isTaxYearVisible({ first: -11, last: 1 }), true);
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// paycalc-periods.js — hasBoxingDay
// ─────────────────────────────────────────────────────────────────────────────

describe('hasBoxingDay', () => {
    test('returns true when period spans 26 Dec', () => {
        assert.ok(hasBoxingDay(makePeriod(2025, 12, 14, 2026, 1, 10)));
    });

    test('returns false when period ends on 25 Dec (cutoff = Dec 25)', () => {
        assert.equal(hasBoxingDay(makePeriod(2025, 11, 28, 2025, 12, 25)), false);
    });

    test('returns false when period starts on 27 Dec (start = Dec 27)', () => {
        assert.equal(hasBoxingDay(makePeriod(2025, 12, 27, 2026, 1, 23)), false);
    });

    test('returns true when 26 Dec is exactly the start date', () => {
        assert.ok(hasBoxingDay(makePeriod(2025, 12, 26, 2026, 1, 22)));
    });

    test('returns true when 26 Dec is exactly the cutoff date', () => {
        assert.ok(hasBoxingDay(makePeriod(2025, 11, 29, 2025, 12, 26)));
    });

    test('returns false for a summer period with no Dec', () => {
        assert.equal(hasBoxingDay(makePeriod(2026, 6, 1, 2026, 6, 28)), false);
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// paycalc-periods.js — hasBankHoliday
// ─────────────────────────────────────────────────────────────────────────────

describe('hasBankHoliday', () => {
    test('returns false when bhsForYear returns empty (no BH dates)', () => {
        _bhDatesForYear = { 2026: [] };
        assert.equal(hasBankHoliday(makePeriod(2026, 3, 15, 2026, 4, 11)), false);
    });

    test('returns true when a BH falls within the period', () => {
        _bhDatesForYear = { 2026: [new Date(2026, 3, 3)] }; // Good Friday 3 Apr 2026
        assert.ok(hasBankHoliday(makePeriod(2026, 3, 15, 2026, 4, 11)));
    });

    test('returns false when BH is one day before period start', () => {
        _bhDatesForYear = { 2026: [new Date(2026, 3, 2)] }; // 2 Apr — day before start
        assert.equal(hasBankHoliday(makePeriod(2026, 4, 3, 2026, 4, 30)), false);
    });

    test('returns true when BH is exactly the period start date', () => {
        _bhDatesForYear = { 2026: [new Date(2026, 3, 3)] }; // 3 Apr
        assert.ok(hasBankHoliday(makePeriod(2026, 4, 3, 2026, 4, 30)));
    });

    test('returns false when BH is one day after period cutoff', () => {
        _bhDatesForYear = { 2026: [new Date(2026, 3, 4)] }; // 4 Apr — day after cutoff
        assert.equal(hasBankHoliday(makePeriod(2026, 3, 7, 2026, 4, 3)), false);
    });

    test('returns true when BH is exactly the period cutoff date', () => {
        _bhDatesForYear = { 2026: [new Date(2026, 3, 3)] }; // 3 Apr
        assert.ok(hasBankHoliday(makePeriod(2026, 3, 7, 2026, 4, 3)));
    });

    test('handles a period that spans a year boundary (checks both years)', () => {
        // Period: Dec 14 2025 → Jan 10 2026. BH on Jan 1 2026.
        _bhDatesForYear = { 2025: [], 2026: [new Date(2026, 0, 1)] };
        assert.ok(hasBankHoliday(makePeriod(2025, 12, 14, 2026, 1, 10)));
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// paycalc-periods.js — _setSelectPeriod
// ─────────────────────────────────────────────────────────────────────────────

describe('_setSelectPeriod', () => {
    test('sets .selected = true on the matching option only', () => {
        const sel = { options: [
            { value: '48', selected: false },
            { value: '49', selected: false },
            { value: '50', selected: false },
        ], events: [], dispatchEvent(/** @type {any} */ e) { this.events.push(e.type); return true; } };
        _setSelectPeriod(sel, 49);
        assert.equal(sel.options[0].selected, false);
        assert.equal(sel.options[1].selected, true);
        assert.equal(sel.options[2].selected, false);
    });

    // The half a unit test can see that the e2e cannot say cheaply: the announcement HAPPENS, and
    // happens only when something actually changed. A silent selection is the whole defect.
    test('announces the change, so the enhanced trigger can repaint', () => {
        const sel = { options: [
            { value: '48', selected: false },
            { value: '49', selected: false },
        ], events: [], dispatchEvent(/** @type {any} */ e) { this.events.push(e.type); return true; } };
        _setSelectPeriod(sel, 49);
        assert.deepEqual(sel.events, ['input']);
    });

    test('says nothing when it selected nothing', () => {
        const sel = { options: [{ value: '48', selected: false }],
                      events: [], dispatchEvent(/** @type {any} */ e) { this.events.push(e.type); return true; } };
        _setSelectPeriod(sel, 99);
        assert.deepEqual(sel.events, [], 'a no-op must not claim the value moved');
    });

    test('does not select anything when pNum is not in the options list', () => {
        const sel = { options: [{ value: '48', selected: false }],
                      dispatchEvent: () => true };
        assert.doesNotThrow(() => _setSelectPeriod(sel, 99));
        assert.equal(sel.options[0].selected, false);
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// paycalc-periods.js — appendPayslipOptions: every payslip list names a payslip one way
// ─────────────────────────────────────────────────────────────────────────────

describe('appendPayslipOptions', () => {
    /** @param {string} tag */
    const el = tag => ({ tag, label: '', value: '', textContent: '', /** @type {any[]} */ children: [],
        appendChild(/** @type {any} */ c) { this.children.push(c); return c; } });
    beforeEach(() => { reset(); /** @type {any} */ (global).document = { createElement: el }; });
    const P = (/** @type {number} */ n) => /** @type {any} */ (getPeriods().find((/** @type {any} */ p) => p.num === n));
    const shape = (/** @type {any} */ sel) => sel.children.map((/** @type {any} */ g) =>
        [g.tag, g.label, g.children.map((/** @type {any} */ o) => [o.value, o.textContent])]);

    test('grouped by tax year, date first, the printed period number as the cross-check', () => {
        const sel = el('select');
        appendPayslipOptions(sel, [P(48), P(49), P(50)]);
        assert.deepEqual(shape(sel), [
            ['optgroup', 'Tax year 2025/26', [['48', 'Paid 13 February 2026 · P48'], ['49', 'Paid 13 March 2026 · P52']]],
            ['optgroup', 'Tax year 2026/27', [['50', 'Paid 10 April 2026 · P4']]],
        ]);
    });

    test('the payslip being earned is marked, and every list heads its years "Tax year …"', () => {
        // One wording for all five lists (owner, 8 Nov 2026): the student-loan stop's bare "2026/27"
        // was the last list worded its own way, and there is no longer an option to do so.
        const sel = el('select');
        appendPayslipOptions(sel, [P(57), P(58)], { currentPNum: 58 });
        assert.deepEqual(shape(sel), [['optgroup', 'Tax year 2026/27', [['57', 'Paid 23 October 2026 · P32'], ['58', '● Paid 20 November 2026 · P36']]]]);
    });

    test('it APPENDS: an option the select already holds stays first', () => {
        const sel = el('select');
        sel.appendChild(el('option'));
        appendPayslipOptions(sel, [P(58)]);
        assert.deepEqual(sel.children.map((/** @type {any} */ c) => c.tag), ['option', 'optgroup']);
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// paycalc-periods.js — prevPeriod / nextPeriod
// ─────────────────────────────────────────────────────────────────────────────

describe('prevPeriod / nextPeriod', () => {
    beforeEach(reset);

    test('prevPeriod moves to the preceding period and calls onPeriodChange once', () => {
        const periods = getPeriods();
        const sel = makeFakeSel(periods[1].num);
        global.document = { getElementById: () => sel };
        let calls = 0;
        prevPeriod(() => calls++);
        assert.equal(calls, 1);
        assert.ok(sel.options[0].selected, 'first period option should be selected');
    });

    test('prevPeriod is a no-op at the first period (boundary)', () => {
        const periods = getPeriods();
        const sel = makeFakeSel(periods[0].num);
        global.document = { getElementById: () => sel };
        let calls = 0;
        prevPeriod(() => calls++);
        assert.equal(calls, 0);
    });

    test('nextPeriod moves to the following period and calls onPeriodChange once', () => {
        const periods = getPeriods();
        const sel = makeFakeSel(periods[periods.length - 2].num);
        global.document = { getElementById: () => sel };
        let calls = 0;
        nextPeriod(() => calls++);
        assert.equal(calls, 1);
        assert.ok(sel.options[periods.length - 1].selected, 'last period option should be selected');
    });

    test('nextPeriod is a no-op at the last period (boundary)', () => {
        const periods = getPeriods();
        const sel = makeFakeSel(periods[periods.length - 1].num);
        global.document = { getElementById: () => sel };
        let calls = 0;
        nextPeriod(() => calls++);
        assert.equal(calls, 0);
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// paycalc-settings.js — settingsKey
// ─────────────────────────────────────────────────────────────────────────────

describe('settingsKey', () => {
    test('replaces "/" with "_" in the tax year label', () => {
        assert.equal(settingsKey({ label: '2025/26' }), 'myb_pc_setup_2025_26');
        assert.equal(settingsKey({ label: '2026/27' }), 'myb_pc_setup_2026_27');
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// paycalc-settings.js — getEffectiveContr
// ─────────────────────────────────────────────────────────────────────────────

describe('getEffectiveContr', () => {
    beforeEach(reset);

    test('returns full contracted hours when member has no startDate', () => {
        _session = { name: 'J. Full', exp: Date.now() + 9e9, idle: Date.now() + 9e9 };
        _teamMembersData.push({ name: 'J. Full', role: 'CEA', currentWeek: 1, rosterType: 'main' });
        const p = makePeriod(2026, 5, 10, 2026, 6, 6, 51);
        const base = getContr();
        assert.equal(getEffectiveContr(p), base);
    });

    test('returns pro-rated hours when member started mid-period', () => {
        _session = { name: 'J. Joiner', exp: Date.now() + 9e9, idle: Date.now() + 9e9 };
        // P48: Jan 11 – Feb 7 (noon) 2026 (28 days). Member starts Jan 25.
        const start    = new Date(2026, 0, 11, 12, 0, 0); // noon — calcProRateFactor invariant
        const cutoff   = new Date(2026, 1, 7, 12, 0, 0); // noon — calcProRateFactor invariant
        const startDate = new Date(2026, 0, 25);          // day 15 of the period
        _teamMembersData.push({ name: 'J. Joiner', role: 'CEA', currentWeek: 1, rosterType: 'main', startDate });
        const p    = { start, cutoff, payday: new Date(2026, 1, 13), num: 48 };
        const base = getContr();
        const factor = calcProRateFactor(startDate, start, cutoff);
        assert.ok(factor > 0 && factor < 1, `factor should be (0,1), got ${factor}`);
        assert.equal(getEffectiveContr(p), 75, 'Math.round(140 * 15/28) = 75');
        assert.equal(getEffectiveContr(p), Math.round(base * factor));
    });

    test('returns full hours for noProRate member even with a mid-period startDate', () => {
        _session = { name: 'J. Return', exp: Date.now() + 9e9, idle: Date.now() + 9e9 };
        const startDate = new Date(2026, 0, 25);
        _teamMembersData.push({ name: 'J. Return', role: 'CEA', currentWeek: 1, rosterType: 'main', startDate, noProRate: true });
        const p = makePeriod(2026, 1, 11, 2026, 2, 7, 48);
        assert.equal(getEffectiveContr(p), getContr(), 'noProRate suppresses pro-rating');
    });

    test('returns full hours when startDate is before period start (already employed full period)', () => {
        _session = { name: 'J. Senior', exp: Date.now() + 9e9, idle: Date.now() + 9e9 };
        _teamMembersData.push({ name: 'J. Senior', role: 'CEA', currentWeek: 1, rosterType: 'main',
            startDate: new Date(2025, 0, 1) });
        const p = makePeriod(2026, 1, 11, 2026, 2, 7, 48);
        assert.equal(getEffectiveContr(p), getContr());
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// paycalc-settings.js — getProRateFactor
// ─────────────────────────────────────────────────────────────────────────────

describe('getProRateFactor', () => {
    beforeEach(reset);

    test('returns 1 when member has no startDate (full period)', () => {
        _session = { name: 'J. Full', exp: Date.now() + 9e9, idle: Date.now() + 9e9 };
        _teamMembersData.push({ name: 'J. Full', role: 'CEA', currentWeek: 1, rosterType: 'main' });
        const p = makePeriod(2026, 1, 11, 2026, 2, 7, 48);
        assert.equal(getProRateFactor(p), 1);
    });

    test('returns fraction < 1 when member joined mid-period', () => {
        _session = { name: 'J. Mid', exp: Date.now() + 9e9, idle: Date.now() + 9e9 };
        const startDate = new Date(2026, 0, 25);
        _teamMembersData.push({ name: 'J. Mid', role: 'CEA', currentWeek: 1, rosterType: 'main', startDate });
        const p = { start: new Date(2026, 0, 11), cutoff: new Date(2026, 1, 7, 12), payday: new Date(2026, 1, 13), num: 48 };
        const f = getProRateFactor(p);
        assert.ok(f > 0 && f < 1, `factor should be in (0,1), got ${f}`);
    });

    test('returns 1 for noProRate member regardless of startDate', () => {
        _session = { name: 'J. NoP', exp: Date.now() + 9e9, idle: Date.now() + 9e9 };
        _teamMembersData.push({ name: 'J. NoP', role: 'CEA', currentWeek: 1, rosterType: 'main',
            startDate: new Date(2026, 0, 20), noProRate: true });
        const p = makePeriod(2026, 1, 11, 2026, 2, 7, 48);
        assert.equal(getProRateFactor(p), 1);
    });

    test('returns 1 when no session is active (getLoggedMember() → null)', () => {
        _session = null;
        const p = makePeriod(2026, 1, 11, 2026, 2, 7, 48);
        assert.equal(getProRateFactor(p), 1);
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// paycalc-backpay.js — _bpAwardTaxYear
// ─────────────────────────────────────────────────────────────────────────────

describe('_bpAwardTaxYear', () => {
    beforeEach(reset);

    test('returns 2025/26 for P48 (offset 0, within first=-11..last=1)', () => {
        assert.equal(_bpAwardTaxYear(48).label, '2025/26');
    });

    test('returns 2026/27 for P50 (offset 2, within first=2..last=14)', () => {
        assert.equal(_bpAwardTaxYear(50).label, '2026/27');
    });

    test('returns 2025/26 for P37 (first period, offset -11)', () => {
        assert.equal(_bpAwardTaxYear(37).label, '2025/26');
    });

    test('returns 2026/27 for P62 (last period, offset 14)', () => {
        assert.equal(_bpAwardTaxYear(62).label, '2026/27');
    });

    test('falls back to currentPeriodNum when fromPNum is 0', () => {
        // Stub DOM so currentPeriodNum() returns P48 (2025/26)
        global.document = { getElementById: () => ({ value: '48' }) };
        assert.equal(_bpAwardTaxYear(0).label, '2025/26');
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// paycalc-backpay.js — raiseByPercent (the "Pay rise %" shortcut maths)
// ─────────────────────────────────────────────────────────────────────────────

describe('raiseByPercent', () => {
    test('applies a 3.6% rise to the CEA hourly rate', () => {
        assert.ok(Math.abs(raiseByPercent(20.74, 3.6) - 21.48664) < 1e-5);
    });

    test('applies a 3.6% rise to the London Allowance', () => {
        assert.ok(Math.abs(raiseByPercent(276.16, 3.6) - 286.101760) < 1e-4);
    });

    test('rounds (via caller .toFixed) to the expected CES new rate', () => {
        assert.equal(raiseByPercent(21.81, 3.6).toFixed(2), '22.60');
    });

    test('returns 0 when the old value is missing or non-positive', () => {
        assert.equal(raiseByPercent(0, 3.6), 0);
        assert.equal(raiseByPercent(-5, 3.6), 0);
        assert.equal(raiseByPercent(NaN, 3.6), 0);
    });

    test('returns 0 when the percentage is missing or non-positive', () => {
        assert.equal(raiseByPercent(20.74, 0), 0);
        assert.equal(raiseByPercent(20.74, -1), 0);
        assert.equal(raiseByPercent(20.74, NaN), 0);
    });

    test('a small percentage still returns a positive scaled value', () => {
        assert.ok(raiseByPercent(100, 0.5) > 100);
        assert.ok(Math.abs(raiseByPercent(100, 0.5) - 100.5) < 1e-9); // 1.005 is not exact in FP
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// paycalc-backpay.js — _accrueBackPayPeriod (pure per-period back-pay arithmetic)
// ─────────────────────────────────────────────────────────────────────────────
// ─────────────────────────────────────────────────────────────────────────────
// THE AWARD WINDOW — the first period is a FRACTION (v21.79, VAL-PAY-001 settled)
// ─────────────────────────────────────────────────────────────────────────────
//
// The defect these pin was found by comparing the card against a real payslip rather than by any
// test: the app estimated £977.69 where payroll paid £821.68, 19% high. A period is 28 days of
// SHIFTS paid six days after its cut-off, so the first period of a tax year covers work done
// largely in MARCH — and the award is backdated to 1 April. The accrual counted that period whole.
//
// The London Allowance is what makes this checkable to the penny, and it is the reason these cases
// lead with it: its uplift is a flat per-period amount with no hours in it, so it isolates the
// WINDOW from the hours, the caps and the multipliers. Everything else in the lump is entangled
// with what the member happened to work.
describe('awardWindowFactor — how much of a period the award actually covers', () => {
    // The REAL 2026/27 grid, from getPeriods(): p50 paid 10 Apr covers shifts 8 Mar – 4 Apr, and
    // p51 paid 8 May covers 5 Apr – 2 May. Written out rather than derived so the case still
    // describes a concrete payslip if the anchor ever moves.
    const APRIL_1  = _awardBackdateDate({ label: '2026/27' });
    const P50 = { start: new Date(2026, 2, 8, 12), cutoff: new Date(2026, 3, 4, 12) };
    const P51 = { start: new Date(2026, 3, 5, 12), cutoff: new Date(2026, 4, 2, 12) };
    const P49 = { start: new Date(2026, 1, 8, 12), cutoff: new Date(2026, 2, 7, 12) };

    test('the backdate is 1 April of the award year, at noon', () => {
        // Noon because every period date is noon: a midnight date would make the day count off by
        // a fraction across the March DST change, which is the exact period this is used on.
        assert.equal(APRIL_1.getFullYear(), 2026);
        assert.equal(APRIL_1.getMonth(), 3);
        assert.equal(APRIL_1.getDate(), 1);
        assert.equal(APRIL_1.getHours(), 12);
    });

    test('the FIRST period counts only its days on or after 1 April', () => {
        // 1–4 April inclusive = 4 days of 28. This is the whole defect in one number.
        assert.equal(awardWindowFactor(P50, APRIL_1, 28), 4 / 28);
    });

    test('...and that number reproduces the real payslip exactly', () => {
        // The London arrears inside the 28 Aug 2026 payslip's £327.28 line are £41.18 — that line
        // carries the new £286.10 rate plus the arrears, with no separate itemisation. Four whole
        // periods plus this fraction, at the £9.94 uplift:
        const uplift = 286.10 - 276.16;
        const total  = (4 + awardWindowFactor(P50, APRIL_1, 28)) * uplift;
        assert.equal(Math.round(total * 100) / 100, 41.18);
    });

    test('every LATER period counts whole — the fraction is a one-off, not a taper', () => {
        assert.equal(awardWindowFactor(P51, APRIL_1, 28), 1);
    });

    test('a period wholly before the award counts nothing', () => {
        assert.equal(awardWindowFactor(P49, APRIL_1, 28), 0);
    });

    test('no backdate in hand changes nothing', () => {
        // Fails towards the OLD behaviour on purpose: a malformed tax-year label must not silently
        // zero somebody's entire lump, which is what a 0 default would do.
        assert.equal(awardWindowFactor(P50, null, 28), 1);
        assert.equal(awardWindowFactor(null, APRIL_1, 28), 1);
        assert.equal(_awardBackdateDate({ label: 'nonsense' }), null);
        assert.equal(awardWindowFactor(P50, _awardBackdateDate({}), 28), 1);
    });
});

describe('_accrueBackPayPeriod', () => {
    // Real 2025/26 CEA award figures: rate £20.06 → £20.74, London £267.08 → £276.16.
    const RATE_DIFF   = 20.74 - 20.06;   // 0.68/hr
    const LONDON_DIFF = 276.16 - 267.08; // 9.08/period
    const approx = (actual, expected, msg, tol = 1e-9) =>
        assert.ok(Math.abs(actual - expected) <= tol, `${msg}: got ${actual}, want ${expected}`);
    const base = { effContr: 140, proRateFactor: 1, rateDiff: RATE_DIFF, londonDiff: LONDON_DIFF };

    test('contracted-only period (no hours entered): contracted + London in the lump, none accrues HPP', () => {
        const { backPay, varPay } = _accrueBackPayPeriod({ ...base, hours: {} });
        approx(backPay, 140 * RATE_DIFF + LONDON_DIFF, 'backPay'); // £104.28 — matches the rendered rows
        approx(varPay, 0, 'varPay excludes contracted basic AND London (London does not accrue HPP, v17.23)');
    });

    test('premium buckets scale by their multipliers (RDW 1.25 · Sun 1.5 · Boxing 3.0)', () => {
        const { backPay, varPay } = _accrueBackPayPeriod({
            ...base, hours: { rdwHrs: 8, sunHrs: 8, boxHrs: 8 },
        });
        const premium = 8 * RATE_DIFF * 1.25 + 8 * RATE_DIFF * 1.5 + 8 * RATE_DIFF * 3;
        approx(backPay, 140 * RATE_DIFF + premium + LONDON_DIFF, 'backPay');
        approx(varPay, premium, 'varPay = premiums only (excludes London — London does not accrue HPP)');
    });

    test('windowFactor scales the WHOLE period — premiums included — and defaults to 1', () => {
        // Premiums are scaled too, deliberately. Payroll paid the part-week's premiums in full, but
        // hours here are stored per PERIOD with nothing finer to apportion, so this approximates by
        // a few pounds on one period a year rather than inventing a weekly split from period
        // totals. The default of 1 is what makes every existing case above still describe the
        // ordinary period.
        const hours = { rdwHrs: 8, sunHrs: 8 };
        const full = _accrueBackPayPeriod({ ...base, hours });
        const part = _accrueBackPayPeriod({ ...base, hours, windowFactor: 4 / 28 });
        approx(part.backPay, full.backPay * (4 / 28), 'backPay scales');
        approx(part.varPay,  full.varPay  * (4 / 28), 'varPay scales with it, so HPP cannot inherit the old figure');
        approx(_accrueBackPayPeriod({ ...base, hours }).backPay, full.backPay, 'omitted → unchanged');
    });

    test('Saturday hours cap at contracted; BH caps at the remaining normal hours', () => {
        // 150 Sat hours on a 140h contract → capped 140, leaving 0 normal hours, so BH caps to 0.
        const { backPay } = _accrueBackPayPeriod({ ...base, hours: { satHrs: 150, bhHrs: 10 } });
        approx(backPay, 140 * RATE_DIFF + 140 * RATE_DIFF * 0.25 + LONDON_DIFF, 'sat capped, bh squeezed out');
    });

    test('peer-training days add to backPay (2h/day at basic) but NOT to varPay', () => {
        const withPeer = _accrueBackPayPeriod({ ...base, peer: 2, hours: {} });
        const without  = _accrueBackPayPeriod({ ...base, hours: {} });
        approx(withPeer.backPay - without.backPay, 2 * 2 * RATE_DIFF, 'peer adds 2h/day of rate diff');
        approx(withPeer.varPay, without.varPay, 'varPay unchanged by peer');
    });

    test('pre-start period (effContr 0, factor 0) accrues nothing', () => {
        const { backPay, varPay } = _accrueBackPayPeriod({
            effContr: 0, proRateFactor: 0, rateDiff: RATE_DIFF, londonDiff: LONDON_DIFF, hours: {},
        });
        assert.equal(backPay, 0);
        assert.equal(varPay, 0);
    });

    test('London-only award (no rate change): the lump is pro-rated London arrears, but NONE of it accrues HPP', () => {
        const { backPay, varPay } = _accrueBackPayPeriod({
            effContr: 70, proRateFactor: 0.5, rateDiff: 0, londonDiff: LONDON_DIFF, hours: { rdwHrs: 8 },
        });
        approx(backPay, LONDON_DIFF * 0.5, 'rateDiff 0 zeroes every hours bucket; only London arrears remain');
        approx(varPay, 0, 'varPay = 0 — London does not accrue HPP');
    });
});

// paycalc-backpay.js — paidInPeriodNum (which payslip carries a decided award's lump)
// ─────────────────────────────────────────────────────────────────────────────
describe('paidInPeriodNum', () => {
    // Real 2026/27 paydays: P53 = 3 Jul, P54 = 31 Jul, P55 = 28 Aug, P56 = 25 Sep.
    const periods = [
        { num: 53, payday: new Date(2026, 6,  3) },
        { num: 54, payday: new Date(2026, 6, 31) },
        { num: 55, payday: new Date(2026, 7, 28) },
        { num: 56, payday: new Date(2026, 8, 25) },
    ];

    test('the lump lands on the FIRST payslip on/after the award date', () => {
        assert.equal(paidInPeriodNum(periods, new Date(2026, 7, 28)), 55); // award 28 Aug → the 28 Aug payslip
    });

    test('a payday exactly ON the award date qualifies (>= boundary)', () => {
        assert.equal(paidInPeriodNum(periods, new Date(2026, 6, 31)), 54);
    });

    test('an award-date MOVE moves the paid-in payslip (31 Jul → 28 Aug regression, v18.11/v18.12)', () => {
        // The bug: the 3.6% award was deferred from the 31 Jul (P54) to the 28 Aug (P55) payslip, but a
        // paid-in saved as P54 lingered and the "green box" stayed on 31 Jul. The derivation MUST track
        // the award date — P54 when the award is 31 Jul, P55 when it moves to 28 Aug.
        assert.equal(paidInPeriodNum(periods, new Date(2026, 6, 31)), 54);
        assert.equal(paidInPeriodNum(periods, new Date(2026, 7, 28)), 55);
    });

    test('undecided award (no date) → null (the selector stays visible for a manual pick)', () => {
        assert.equal(paidInPeriodNum(periods, null), null);
        assert.equal(paidInPeriodNum(periods, undefined), null);
    });

    test('no payslip on/after the date → null (never guesses)', () => {
        assert.equal(paidInPeriodNum(periods, new Date(2030, 0, 1)), null);
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// paycalc-backpay.js — bpStoryHtml (the plain-English story strip, v18.39)
// ─────────────────────────────────────────────────────────────────────────────
describe('bpStoryHtml', () => {
    // The real current case: the 2026/27 award, decided (paid from the 28 Aug 2026 payslip),
    // viewed before that payday.
    const decided = {
        label: '2026/27', fromDate: new Date(2026, 7, 28),
        payday: new Date(2026, 7, 28), pNum: 20,
        now: new Date(2026, 6, 22),
    };

    test('decided future award, computed: payslip date-first, April year, "roughly £"', () => {
        const h = bpStoryHtml({ ...decided, amount: 460.12, state: 'computed' });
        assert.match(h, /2026\/27 pay award/);
        assert.match(h, /28 August 2026 payslip<\/strong> \(P20\)/); // date-first payslip identity
        assert.match(h, /1 April 2026/);                          // April derives from the label
        assert.match(h, /is paid from/);                          // future tense (payday ahead)
        assert.match(h, /roughly .*£460\.12/);                    // computed = estimate framing
    });

    test('decided PAST award reads in the past tense', () => {
        const h = bpStoryHtml({
            label: '2025/26', fromDate: new Date(2025, 9, 24),
            payday: new Date(2025, 9, 24), pNum: 28,
            amount: 535.37, state: 'computed', now: new Date(2026, 6, 22),
        });
        assert.match(h, /was paid from/);
        assert.match(h, /arrived as one lump sum/);
        assert.match(h, /1 April 2025/);
    });

    test('undecided award: no payslip named, future-facts sentence', () => {
        const h = bpStoryHtml({ label: '2027/28', fromDate: null, payday: null, pNum: 0, amount: 0, state: 'no-figures' });
        assert.match(h, /hasn't been paid yet/);
        assert.match(h, /1 April 2027/);
        assert.ok(!/\(P\d/.test(h), 'no P-number without a payslip');
    });

    test('manual mode: exact figure (no "roughly"), tense-aware; empty manual prompts for it', () => {
        const future = bpStoryHtml({ ...decided, amount: 535.37, state: 'manual' });
        assert.match(future, /£535\.37/);
        assert.ok(!/roughly/.test(future), 'a payslip figure is exact, not an estimate');
        assert.match(future, /You've entered/, 'future payslip → present-tense entry, not "was"');
        const pastSlip = bpStoryHtml({ ...decided, payday: new Date(2026, 5, 5), amount: 535.37, state: 'manual' });
        assert.match(pastSlip, /Yours was/, 'past payslip → past tense');
        assert.match(bpStoryHtml({ ...decided, amount: 0, state: 'manual-empty' }), /Enter your figure/);
    });

    test('empty accrual window says so; no-figures state is the award facts alone', () => {
        assert.match(bpStoryHtml({ ...decided, amount: 0, state: 'empty-window' }), /Nothing to backdate/);
        const bare = bpStoryHtml({ ...decided, amount: 0, state: 'no-figures' });
        assert.ok(!/£/.test(bare), 'no amount sentence without figures');
    });
});

// ── WHICH PAYSLIP A YEAR TO DATE PAIR CAME FROM (72-hour review) ─────────────────────────────────
// Payslips arrive BEFORE payday. Anchoring figures copied from the 25 Sep 2026 payslip to the one
// before it made the cumulative method add 25 Sep's own pay on top of totals that already held it —
// £193.40 of tax too much on a £3,300 payslip. Dates are the REAL grid's: the 25 Sep 2026 payslip
// cuts off Sat 19 Sep.
describe('Year to Date source — offered and auto-anchored only where the app can know', () => {
    const TY = /** @type {any} */ (PC_CONFIG.TAX_YEARS.find((/** @type {any} */ t) => t.label === '2026/27'));
    const PRIOR = /** @type {any} */ (PC_CONFIG.TAX_YEARS.find((/** @type {any} */ t) => t.label === '2025/26'));
    const byPayday = (/** @type {number} */ m, /** @type {number} */ d) => /** @type {any} */ (getPeriods().find(
        (/** @type {any} */ p) => p.payday.getFullYear() === 2026 && p.payday.getMonth() === m && p.payday.getDate() === d));
    const sep25 = byPayday(8, 25), aug28 = byPayday(7, 28), oct23 = byPayday(9, 23);

    test('fixture: the 25 Sep payslip cuts off on 19 Sep', () => {
        assert.ok(sep25 && aug28 && oct23);
        assert.equal(sep25.cutoff.getDate(), 19);
    });

    test('between its cut-off and payday the new payslip is OFFERED; the stamp keeps the standing rule', () => {
        const now = new Date(2026, 8, 22, 10);
        assert.equal(ytdSourceOffered(sep25, TY, now), true, 'the payslip in hand must be pickable');
        assert.equal(ytdSourceOffered(aug28, TY, now), true);
        assert.equal(ytdSourceOffered(oct23, TY, now), false, 'a payslip not yet cut off cannot be in hand');
        // Recording nothing here was tried and removed: a member who never picked was stamped a
        // payslip LATE on the first open after payday. The standing rule is corrected by picking.
        assert.equal(ytdAutoSource(TY, now), aug28.num);
    });

    test('before the cut-off the previous payslip is the only one that can be in hand — auto-anchored', () => {
        const now = new Date(2026, 8, 15, 10);
        assert.equal(ytdSourceOffered(sep25, TY, now), false);
        assert.equal(ytdAutoSource(TY, now), aug28.num);
    });

    test('once paid, the payslip is the latest paid one — auto-anchored', () => {
        const now = new Date(2026, 8, 25, 13);
        assert.equal(ytdAutoSource(TY, now), sep25.num);
    });

    test('a finished tax year is never ambiguous — its last payslip', () => {
        const now = new Date(2026, 8, 22, 10);
        assert.equal(ytdAutoSource(PRIOR, now), 48 + PRIOR.last);
    });

    // ── THE PAYSLIP IN HAND, AS ONE RULE (v24.87) ────────────────────────────────────────────────
    // "Check against your payslip" appeared only from payday, so a member comparing the payslip in
    // their hand — days before it paid, which is when they hold it — found no box. It now shares
    // the picker's rule, and these pin that the two cannot drift apart.
    test('a payslip may be in hand from its cut-off, and stays so once paid', () => {
        // The grid's dates sit at NOON (paycalc-periods.js → ANCHOR_DATE, a pro-rata invariant), so
        // the turn comes midway through the cut-off day. Pinned either side of that day, not at
        // the hour: the hour belongs to the grid, and this rule only promises "from the cut-off".
        assert.equal(payslipMayBeInHand(sep25, new Date(2026, 8, 18, 23, 59)), false, 'the evening before its cut-off');
        assert.equal(payslipMayBeInHand(sep25, new Date(2026, 8, 20, 9, 0)), true, 'the morning after its cut-off');
        assert.equal(payslipMayBeInHand(sep25, new Date(2026, 8, 22, 10)), true, 'between cut-off and payday');
        assert.equal(payslipMayBeInHand(aug28, new Date(2026, 8, 22, 10)), true, 'a paid payslip');
        assert.equal(payslipMayBeInHand(oct23, new Date(2026, 8, 22, 10)), false, 'the next one, not yet cut off');
    });

    test('the Year to Date picker offers exactly the in-year payslips that may be in hand — on any day', () => {
        // ytdSourceOffered read `p.num < today || p.cutoff <= now` before it called the shared rule.
        // The first half is implied by the second, and this walks the real grid to show it: every
        // day of the tax year, every payslip of it, the two answers agree.
        const inYear = getPeriods().filter((/** @type {any} */ p) => p.num >= 48 + TY.first && p.num <= 48 + TY.last);
        assert.ok(inYear.length >= 13, `the 2026/27 grid has its payslips (${inYear.length})`);
        for (let day = new Date(2026, 3, 1, 12); day < new Date(2027, 3, 30); day.setDate(day.getDate() + 1)) {
            for (const p of inYear) {
                assert.equal(ytdSourceOffered(p, TY, day), payslipMayBeInHand(p, day),
                    `${p.payday.toDateString()} on ${day.toDateString()}`);
            }
        }
    });
});

// ── THE YEAR TO DATE LINE UNDER THE TAKE-HOME £ (owner, 7 Nov 2026) ──────────────────────────────
// The figures change on every payslip, so a one-off notice cannot keep them current: the line asks
// for the latest ones wherever copying them would change the estimate on screen, and nowhere else.
// Dates are the real grid's. On Sat 7 Nov 2026 the 23 Oct payslip has been paid and the 20 Nov one
// is next; 20 Nov cuts off on Sat 14 Nov, and 18 Dec on Sat 12 Dec.
describe('ytdUpdateFrom — when the take-home asks for the latest Year to Date figures', () => {
    const TY = /** @type {any} */ (PC_CONFIG.TAX_YEARS.find((/** @type {any} */ t) => t.label === '2026/27'));
    const byPayday = (/** @type {number} */ y, /** @type {number} */ m, /** @type {number} */ d) => /** @type {any} */ (getPeriods().find(
        (/** @type {any} */ p) => p.payday.getFullYear() === y && p.payday.getMonth() === m && p.payday.getDate() === d));
    const sep25 = byPayday(2026, 8, 25), oct23 = byPayday(2026, 9, 23), nov20 = byPayday(2026, 10, 20);
    const dec18 = byPayday(2026, 11, 18), jan15 = byPayday(2027, 0, 15);
    const first = /** @type {any} */ (getPeriods().find((/** @type {any} */ p) => p.num === 48 + TY.first));
    const NOV7 = new Date(2026, 10, 7, 10);
    /** The 20 Nov payslip on 7 Nov, nothing in use, then whatever a case changes. @param {object} [o] */
    const ask = (o = {}) => ytdUpdateFrom({ p: nov20, ty: TY, src: 0, inUse: false, taxCode: '1257L', now: NOV7, ...o });

    test('fixture: the real grid has the payslips these cases name', () => {
        assert.ok(sep25 && oct23 && nov20 && dec18 && jan15 && first);
        assert.equal(nov20.cutoff.getDate(), 14);
        assert.equal(dec18.cutoff.getDate(), 12);
    });

    test('asks for the payslip just paid when no figures are in use', () => {
        assert.equal(ask(), oct23);
    });

    test('asks again when the figures are from an older payslip: they change every payslip', () => {
        assert.equal(ask({ src: sep25.num }), oct23);
    });

    test('quiet once the figures are in use', () => {
        assert.equal(ask({ src: oct23.num, inUse: true }), null);
    });

    test('a source on record whose boxes are empty or unreadable is not in use, so it asks', () => {
        // inUse is computeTax's usingCumulative, which is false for a blank or unreadable box.
        assert.equal(ask({ src: oct23.num, inUse: false }), oct23);
    });

    test('quiet when the figures come from this payslip or a later one', () => {
        assert.equal(ask({ src: nov20.num }), null);
        assert.equal(ask({ src: dec18.num }), null);
    });

    test('never on a payslip already paid: the year keeps one pair of figures', () => {
        assert.equal(ask({ p: oct23 }), null);
        // The paid line is the payday itself: the morning after, 23 Oct is paid and 20 Nov is next.
        assert.equal(ask({ p: oct23, now: new Date(2026, 9, 22, 10) }), sep25, 'the day before it paid');
    });

    test('never on the first payslip of the tax year, where Year to Date starts again', () => {
        // On 1 Apr the year's first payslip is next, and the one before it (March's) is in hand.
        assert.equal(ask({ p: first, now: new Date(2026, 3, 1, 10) }), null);
    });

    test('only once the payslip to copy from can be in hand, from its cut-off', () => {
        // The 18 Dec estimate needs the 20 Nov figures: not before that payslip cuts off on 14 Nov.
        assert.equal(ask({ p: dec18 }), null, 'on 7 Nov the 20 Nov payslip is not out');
        assert.equal(ask({ p: dec18, now: new Date(2026, 10, 15, 10) }), nov20, 'after its cut-off');
        // A payslip further ahead asks for one that does not exist yet.
        assert.equal(ask({ p: jan15 }), null);
    });

    test('no payslip on screen, or none before it in the grid, says nothing', () => {
        assert.equal(ask({ p: null }), null);
        assert.equal(ask({ p: getPeriods()[0] }), null);
    });

    test('tax codes: quiet exactly where the figures cannot move the tax — the engine decides', () => {
        // Cross-checked against computeTax rather than restated, so the rule cannot drift from the
        // engine. A code's tax "moves" with the figures if some Tax Paid figure changes it; the
        // spread is wide because the K-code 50% limit and the pay itself cap the tax at the low end.
        const t = getThresholds(TY.label);
        const periodN = nov20.num - 48 - TY.first + 1;
        // Figures are used only when they FIT the code (15 Nov and 21 Nov 2026), so the spread includes
        // the Tax Paid the code itself takes, read off the misfit an impossible figure reports.
        // Over a low and a high year, because a banded code moves at its band edges.
        /** @param {string} code @param {number} ytdPay */
        const own = (code, ytdPay) => computeTax(0, code, t, { ytdPay, ytdTax: 1e9, periodN }).ytdMisfit?.expected ?? 0;
        /** @param {string} code */
        const moves = code => [[15000, 2400], [40000, 2400], [15000, 6000]].some(([ytdPay, pay]) =>
            new Set([0, 1000, 2000, 4000, 8000, 16000, own(code, ytdPay)].map(ytdTax =>
                computeTax(pay, code, t, { ytdPay, ytdTax, periodN }).tax)).size > 1);
        const codes = ['1257L', ' 1257l ', '', '1257L W1', '1257LM1', '1257LX', 'K100', 'S1257L', 'C1257L',
            '0T', 'BR', 'D0', 'SD2', 'NT', 'CNT', 'nt', ' NT ', 'N T', 'SNT', 'NTX', '1257L W1 ',
            // The ways a payslip prints week 1 / month 1, which both readers learnt together (15 Nov 2026).
            '1257L Wk1', '1257L Mth1', '1257L/M1', '1257L W1/M1', '1257L Week 1/Month 1', '1257L (Wk1/Mth1)'];
        for (const code of codes) {
            assert.equal(ask({ taxCode: code }) !== null, moves(code), `tax code ${JSON.stringify(code)}`);
        }
        // And the cases that matter most, named, in case the engine ever treats them all alike.
        assert.equal(ask({ taxCode: '1257L W1' }), null, 'week 1 never uses the figures');
        assert.equal(ask({ taxCode: 'NT' }), null, 'no tax to sharpen');
        assert.equal(ask({ taxCode: 'BR' }), null, 'a flat rate takes the same share of every pound');
        assert.equal(ask({ taxCode: '0T' }), oct23, 'but 0T is banded, and moves at its band edge');
        assert.equal(ask({ taxCode: '1257L' }), oct23);
    });

    test('quiet while the figures do not fit the tax code — they are already the right payslip\'s', () => {
        // Owner, 15 Nov 2026: asking again would send the member to copy the same two figures. The flag is
        // computeTax's `ytdMisfit`, as calculate() hands it over; the control is the same state without it.
        assert.equal(ask({ src: oct23.num, misfit: true }), null);
        assert.equal(ask({ src: oct23.num }), oct23, 'the control: not in use, and fitting, it asks');
    });

    test('quiet for a code the calculator does not recognise — the figures would make it worse', () => {
        // Whole-app review, Nov 2026: "OT" typed for 0T is priced on the standard allowance, and the
        // line went on asking for Year to Date figures, which with a wrong code sharpen nothing. The
        // flag is computeTax's own, as calculate() hands it over.
        const t = getThresholds(TY.label);
        for (const code of ['OT', 'DO', '500K', '1182', 'SNT']) {
            const { recognised } = computeTax(2400, code, t);
            assert.equal(recognised, false, `premise: the engine does not know ${code}`);
            assert.equal(ask({ taxCode: code, recognised }), null, code);
        }
        assert.equal(ask({ taxCode: '1257L', recognised: computeTax(2400, '1257L', t).recognised }), oct23,
            'a known code still asks');
    });
});

// ── THE YEAR TO DATE CARD'S OWN NOTE AND CHIP, AND THE SOURCE IT RECORDS ON LOAD ────────────────
// Moved out of the coordinator. The figures sharpen only the payslip straight after their source,
// which is calculate()'s rule too; these pin what the card SAYS about it, on the real grid.
describe('ytdAnchorStatus / ytdSourceToStamp — what the Year to Date card says and records', () => {
    const TY = /** @type {any} */ (PC_CONFIG.TAX_YEARS.find((/** @type {any} */ t) => t.label === '2026/27'));
    const byNum = (/** @type {number} */ n) => /** @type {any} */ (getPeriods().find((/** @type {any} */ p) => p.num === n));
    const oct23 = byNum(57), nov20 = byNum(58), dec18 = byNum(59), first = byNum(48 + TY.first);
    const NOV7 = new Date(2026, 10, 7, 10), NOV21 = new Date(2026, 10, 21, 10);
    const from = `your <strong>23 Oct payslip</strong> (P${payslipPeriodNum(oct23)})`;
    /** The 20 Nov payslip on 7 Nov, figures from 23 Oct in the boxes, then whatever a case changes.
     *  `inUse` is computeTax's `usingCumulative`, as calculate() hands it over. @param {object} [o] */
    const status = (o = {}) => ytdAnchorStatus({ p: nov20, ty: TY, src: oct23.num, hasFigures: true, inUse: false, now: NOV7, ...o });

    test('fixture: the grid has the payslips these cases name', () => {
        assert.equal(oct23.payday.getDate(), 23);
        assert.equal(nov20.payday.getDate(), 20);
        assert.equal(dec18.payday.getDate(), 18);
    });

    test('where computeTax used the figures — note and chip agree they are in use', () => {
        assert.deepEqual(status({ inUse: true }), { noteLive: true, chip: '✓ in use', chipLive: true,
            note: `<span aria-hidden="true">✓</span> Your Year to Date figures are from ${from} — they sharpen <strong>this payslip's</strong> tax estimate.` });
    });

    test('on any other payslip they are not, and the note offers the payslip before it once that is paid', () => {
        const later = status({ p: dec18 });
        assert.deepEqual([later.chip, later.chipLive, later.noteLive], ['not in use', false, false]);
        assert.equal(later.note, `Your Year to Date figures are from ${from}, so they only sharpen your <strong>20 Nov payslip</strong>. This payslip's tax is worked out from this payslip alone.`,
            'on 7 Nov the 20 Nov payslip has not been paid, so there is nothing newer to copy');
        assert.equal(status({ p: dec18, now: NOV21 }).note, `Your Year to Date figures are from ${from}, so they only sharpen your <strong>20 Nov payslip</strong>. This payslip's tax `
            + `is worked out from this payslip alone. To sharpen this one, copy the figures from your <strong>20 Nov payslip</strong> (P${payslipPeriodNum(nov20)}).`);
    });

    // ── FROM THE YEAR'S LAST PAYSLIP THEY SHARPEN NONE (bug check, 4 Dec 2026) ──────────────────
    // The January premium notice sends members to copy the 13 March 2026 payslip's Year to Date figures. The note
    // then said they "only sharpen your 10 Apr payslip" — 2026/27's first, where Year to Date starts again.
    test('figures from the year\'s last payslip are said to change no payslip\'s tax, and what they are still for', () => {
        const LAST_YEAR = /** @type {any} */ (PC_CONFIG.TAX_YEARS.find((/** @type {any} */ t) => t.label === '2025/26'));
        const mar13 = byNum(48 + LAST_YEAR.last), feb13 = byNum(48 + LAST_YEAR.last - 1);   // `last` is an offset from internal 48
        assert.equal(mar13.payday.getMonth(), 2, 'premise: the year\'s last payslip is paid in March');
        const fromMar = `your <strong>${mar13.payday.getDate()} Mar payslip</strong> (P${payslipPeriodNum(mar13)})`;
        const said = ytdAnchorStatus({ p: feb13, ty: LAST_YEAR, src: mar13.num, hasFigures: true, inUse: false, now: NOV7 });
        assert.equal(said.note, `Your Year to Date figures are from ${fromMar}, the last payslip of 2025/26. Year to Date starts again in April, `
            + 'so they change no payslip\'s tax — the Holiday Pay Premium card can still use your <strong>Taxable Pay</strong> for its rough estimate.');
        assert.doesNotMatch(said.note, /Apr payslip/, 'never April\'s payslip, which is the next tax year\'s');
        assert.equal(said.chip, 'not in use');
        // One before the last still names the payslip it sharpens, which is in the same year.
        assert.match(ytdAnchorStatus({ p: byNum(48 + LAST_YEAR.last - 3), ty: LAST_YEAR, src: feb13.num, hasFigures: true, now: NOV7 }).note,
            /so they only sharpen your <strong>\d+ Mar payslip<\/strong>/);
    });

    // ── NEVER AN OLDER PAYSLIP THAN THE SOURCE (17 Nov 2026) ──────────────────────────────────────
    // On the source payslip, or one before it, "the payslip before this one" is OLDER than the figures
    // held. The note told a member with 23 Oct figures, looking back at 23 Oct, to update them from
    // 25 Sep — and following it put stale totals in, which the next payslip then found misfitting.
    test('on the source payslip or an earlier one, nothing older is offered to update from', () => {
        const plain = `Your Year to Date figures are from ${from}, so they only sharpen your <strong>20 Nov payslip</strong>. This payslip's tax is worked out from this payslip alone.`;
        for (const p of [oct23, byNum(56), byNum(55)]) {
            assert.equal(status({ p, now: NOV21 }).note, plain, `viewing ${p.payday.toDateString()} with figures from 23 Oct`);
        }
    });

    // ── THE CARD AND THE TAKE-HOME LINE OFFER THE SAME PAYSLIP ────────────────────────────────────
    // Two rules said which payslip to copy from: the card offered 28 Aug on a payslip already paid,
    // where the line asked for nothing, and on 14 Dec it offered nothing where the line asked for the
    // 18 Dec payslip (in hand from its cut-off). Both now ask ytdCopyFrom.
    test('the note offers to copy from exactly the payslip the take-home line asks for', () => {
        const cases = [
            { p: byNum(56), src: byNum(52).num, now: new Date(2026, 11, 1, 12) },   // a paid payslip: neither offers
            { p: byNum(60), src: oct23.num, now: new Date(2026, 11, 14, 12) },      // 18 Dec in hand from its cut-off
            { p: dec18, src: oct23.num, now: NOV21 },
            { p: byNum(61), src: oct23.num, now: new Date(2026, 11, 14, 12) },
        ];
        for (const { p, src, now } of cases) {
            const line = ytdUpdateFrom({ p, ty: TY, src, inUse: false, taxCode: '1257L', now });
            const note = ytdAnchorStatus({ p, ty: TY, src, hasFigures: true, now }).note;
            const offered = note.match(/copy the figures from your <strong>([^<]+) payslip<\/strong>/)?.[1] ?? null;
            const asked = line ? `${line.payday.getDate()} ${line.payday.toLocaleString('en-GB', { month: 'short' })}` : null;
            assert.equal(offered, asked, `viewing P${p.num} on ${now.toDateString()}: the note offered ${offered}, the line asked for ${asked}`);
        }
        assert.ok(ytdUpdateFrom({ p: byNum(60), ty: TY, src: oct23.num, inUse: false, taxCode: '1257L', now: new Date(2026, 11, 14, 12) }),
            'precondition: one case where both DO offer a payslip');
    });

    test('…and the January notice\'s route stays quiet: figures from 13 Mar 2026 viewed on 13 Mar', () => {
        // The Holiday Pay Premium notice sends a member to the LAST 2025/26 payslip for its Year to
        // Date pay. The note there offered 13 Feb — the opposite of what the notice had just asked.
        const TY25 = /** @type {any} */ (PC_CONFIG.TAX_YEARS.find((/** @type {any} */ t) => t.label === '2025/26'));
        const mar13 = byNum(48 + TY25.last);
        assert.equal(mar13.payday.getMonth(), 2, 'fixture: the last 2025/26 payslip is in March');
        const s = ytdAnchorStatus({ p: mar13, ty: TY25, src: mar13.num, hasFigures: true, now: new Date(2026, 10, 20, 10) });
        assert.doesNotMatch(s.note, /Update them from/, s.note);
    });

    // ── "IN USE" IS WHAT computeTax DID (whole-app review, Nov 2026) ────────────────────────────────
    // The card worked it out for itself — "the payslip after the source, and either box has text" —
    // and called figures "in use" in three states where the standard method ran.
    test('empty boxes: nothing to report — no chip, and no note claiming the figures sharpen anything', () => {
        // It read "✓ … they sharpen this payslip's tax estimate" over two empty boxes.
        assert.deepEqual(status({ hasFigures: false }), { noteLive: false, chip: '', chipLive: false, note: '' });
    });

    test('one figure of the pair on the payslip after the source: not in use, and the note says what is missing', () => {
        const half = status();
        assert.deepEqual([half.chip, half.chipLive, half.noteLive], ['not in use', false, false]);
        assert.equal(half.note, `Your Year to Date figures are from ${from} — fill in both <strong>Taxable Pay</strong> and `
            + '<strong>Tax Paid</strong> to sharpen this payslip\'s tax estimate.');
    });

    test('a week 1 / month 1 code: not in use, and the note says the code is why', () => {
        for (const taxCode of ['1257L M1', '1257LW1', '0T X']) {
            const s = status({ taxCode });
            assert.deepEqual([s.chip, s.chipLive], ['not in use', false], taxCode);
            assert.match(s.note, /a tax code ending in W1, M1 or X works out each payslip on its own/, taxCode);
        }
    });

    test('the chip and the note follow computeTax over every pair and code — never the boxes', () => {
        const t = getThresholds(TY.label);
        const periodN = nov20.num - 48 - TY.first + 1;
        // £1,091.80 is what 1257L takes on £13,200 by the 23 Oct payslip; £1,650 is more than most of
        // these codes could have taken, so the same pair fits some codes and not others (15 Nov 2026).
        const pairs = [[13200, 1091.80], [13200, 1650], [13200, null], [null, 1650], [null, null]];
        for (const taxCode of ['1257L', '1257L M1', '0TW1', '1257LX', 'K100', 'BR', 'D0']) {
            for (const [ytdPay, ytdTax] of pairs) {
                const { usingCumulative, ytdMisfit } = computeTax(3100, taxCode, t, { ytdPay, ytdTax, periodN });
                const hasFigures = ytdPay != null || ytdTax != null;
                const s = status({ taxCode, hasFigures, inUse: usingCumulative, misfit: !!ytdMisfit });
                const at = `${taxCode} pay=${ytdPay} tax=${ytdTax}`;
                assert.equal(s.chipLive, usingCumulative, at);
                assert.equal(s.noteLive, usingCumulative, at);
                assert.equal(/they sharpen/.test(s.note), usingCumulative, at);
                assert.equal(/don't fit your tax code/.test(s.note), !!ytdMisfit, at);
                assert.equal(s.chip, hasFigures ? (usingCumulative ? '✓ in use' : 'not in use') : '', at);
            }
        }
        // The pair over its code is the state this note exists for, so the loop must have met it.
        assert.ok(computeTax(3100, '1257L', t, { ytdPay: 13200, ytdTax: 1650, periodN }).ytdMisfit, 'premise: a misfit was met');
        // …and the pair UNDER its code too (21 Nov 2026): £1,091.80 is far less than BR or D0 takes.
        assert.ok(computeTax(3100, 'BR', t, { ytdPay: 13200, ytdTax: 1091.80, periodN }).ytdMisfit, 'premise: a misfit under the code was met');
    });

    test('figures that do not fit the tax code: not in use, and the note says to check the code', () => {
        const s = status({ misfit: true });
        assert.deepEqual([s.chip, s.chipLive, s.noteLive], ['not in use', false, false]);
        assert.equal(s.note, `Your Year to Date figures are from ${from}, but they don't fit your tax code, so this payslip's tax `
            + 'is worked out from this payslip alone. Check they came from that payslip, and that the code in Your Settings is the one printed on it.');
        assert.match(status({ misfit: true, taxCode: '1257L M1' }).note, /W1, M1 or X/, 'a week 1 / month 1 code is the stronger reason');
    });

    // "THE STANDARD METHOD" WAS NEVER EXPLAINED (18 Nov 2026): three of these notes ended on a term a
    // member had no way to know. Each now says what happens instead.
    test('no note names "the standard method" — each says what happens to this payslip\'s tax', () => {
        for (const o of [{ p: dec18 }, { p: dec18, now: NOV21 }, { misfit: true }, { taxCode: '1257L M1' }, { p: oct23, now: NOV21 }]) {
            const note = status(o).note;
            assert.doesNotMatch(note, /standard method/, JSON.stringify(o));
            assert.match(note, /worked out from this payslip alone|works out each payslip on its own/, JSON.stringify(o));
        }
    });

    test('no source on record: no note and no chip — the card already asks for one three times', () => {
        assert.deepEqual(status({ src: 0 }), { noteLive: false, chip: '', chipLive: false, note: '' });
        assert.deepEqual(status({ src: 999 }), { noteLive: false, chip: '', chipLive: false, note: '' }, 'a source the grid does not hold');
    });

    test('the first payslip of the year says Year to Date starts again, and the chip stays quiet', () => {
        const s = status({ p: first, src: first.num - 1 });
        assert.equal(s.chip, '');
        assert.equal(s.note, 'This is the first payslip of 2026/27 — Year to Date starts fresh in April, so you can leave these blank.');
    });

    test('a source is recorded on load only for figures that never had one — a recorded 0 stays detached', () => {
        assert.equal(ytdSourceToStamp(null, true, TY, NOV7), ytdAutoSource(TY, NOV7), 'old figures get the standing assumption');
        assert.equal(ytdSourceToStamp(null, true, TY, NOV7), oct23.num, '…which on 7 Nov is the 23 Oct payslip');
        assert.equal(ytdSourceToStamp('0', true, TY, NOV7), null, 'a member who picked the blank placeholder meant it');
        assert.equal(ytdSourceToStamp('', true, TY, NOV7), null, 'anything recorded counts — only a key never written is stamped');
        assert.equal(ytdSourceToStamp('56', true, TY, NOV7), null, 'a recorded source is kept');
        assert.equal(ytdSourceToStamp(null, false, TY, NOV7), null, 'no figures, nothing to anchor');
    });

    // NEVER A PAYSLIP THAT CANNOT BE IN HAND (21 Nov 2026). Between the March and April paydays the
    // standing assumption clamps into the new year and names its first payslip — not yet issued, and
    // not offered by the picker. Last year's totals typed then were read as April's, and May's payslip
    // was charged the whole year's tax again.
    test('figures typed before the year\'s first payday are not filed against a payslip not yet issued', () => {
        const MAR20 = new Date(2026, 2, 20, 10);
        assert.equal(ytdAutoSource(TY, MAR20), first.num, 'premise: the assumption clamps to the year\'s first payslip');
        assert.equal(ytdSourceOffered(first, TY, MAR20, 37), false, 'premise: which the picker does not offer yet');
        assert.equal(ytdSourceToStamp(null, true, TY, MAR20, 37), YTD_SRC_EARLY, 'so they are recorded as from no payslip of the year');
        assert.equal(ytdSourceToStamp(null, true, TY, NOV7, 37), oct23.num, 'and the ordinary stamp is untouched');
    });

    // …AND NEVER FILED LATER EITHER (24 Nov 2026). Recording nothing only put the stamp off: the first
    // load after the 10 Apr payslip's cut-off filed March's figures against it, and the 8 May payslip
    // was priced cumulatively on last year's totals — on a K code, unchecked, about £1,650 of tax where
    // £770.40 was right. Invented figures; the take-home e2e in paycalc-ytd.spec.js pins the £.
    test('figures typed before the year\'s first payslip could be in hand are never filed against it on a later load', () => {
        const MAR20 = new Date(2026, 2, 20, 10), APR20 = new Date(2026, 3, 20, 10), MAY1 = new Date(2026, 4, 1, 10);
        assert.equal(ytdSourceOffered(first, TY, APR20, 37), true, 'premise: by 20 Apr the 10 Apr payslip is in hand');
        const recorded = String(ytdSourceToStamp(null, true, TY, MAR20, 37));
        for (const day of [APR20, MAY1]) {
            assert.equal(ytdSourceToStamp(recorded, true, TY, day, 37), null, `not re-stamped on ${day.toDateString()}`);
        }
        assert.equal(parseInt(recorded, 10) || 0, 0, 'every reader that parses a source reads it as none');
        assert.equal(status({ p: byNum(first.num + 1), src: parseInt(recorded, 10) || 0, now: APR20 }).note, '',
            'so the card names no payslip they are "from"');
    });
});

// ── FIGURES TYPED IN AGAIN FOLLOW THE PAYSLIP THE LINE NAMED (whole-app review, Nov 2026) ─────────
// The take-home line asks for the latest figures every month, but the source was stamped on FIRST
// entry only: typing the 23 Oct totals over figures recorded from 25 Sep left them anchored there, so
// the line kept asking and the 23 Oct payslip — straight after the old source — counted its own pay
// twice (£628.80 of tax for £435.00). On 16 Nov 2026 the 20 Nov payslip is next and 23 Oct is paid.
describe('ytdSourceAfterRetype — where re-typed Year to Date figures are anchored', () => {
    // A YEAR THAT HAS ENDED (bug check, 4 Dec 2026). The premium notice sends members to copy 2025/26's last payslip.
    // Typed over figures recorded from November 2025, the source stayed there, and the premium estimate counted
    // every later payslip's basic pay as premium pay.
    test('in a year that has ended, figures typed again over an older source become the last payslip\'s', () => {
        const LAST_YEAR = /** @type {any} */ (PC_CONFIG.TAX_YEARS.find((/** @type {any} */ t) => t.label === '2025/26'));
        const at = (/** @type {number} */ n) => /** @type {any} */ (getPeriods().find((/** @type {any} */ p) => p.num === n));
        const last = at(48 + LAST_YEAR.last), older = at(48 + LAST_YEAR.last - 4);
        const DEC4 = new Date(2026, 11, 4, 10), floor = 48 + PC_CONFIG.FIRST_OFFSET;
        const move = (/** @type {string} */ raw, /** @type {any} */ p) => ytdSourceAfterRetype(raw, { p, ty: LAST_YEAR, now: DEC4, firstPNum: floor });
        assert.equal(move(String(older.num), last), last.num, 'viewing the last payslip');
        assert.equal(move(String(older.num), older), last.num, 'or any payslip of that year');
        assert.equal(move(String(last.num), older), null, 'already the last payslip');
        assert.equal(move('0', last), null, 'a member who detached the figures meant it');
        assert.equal(ytdSourceAfterRetype(String(older.num), { p: last, ty: LAST_YEAR, now: DEC4, firstPNum: last.num + 1 }), null,
            'never a payslip from before the member started');
    });

    const TY = /** @type {any} */ (PC_CONFIG.TAX_YEARS.find((/** @type {any} */ t) => t.label === '2026/27'));
    const byNum = (/** @type {number} */ n) => /** @type {any} */ (getPeriods().find((/** @type {any} */ p) => p.num === n));
    const sep25 = byNum(56), oct23 = byNum(57), nov20 = byNum(58), dec18 = byNum(59);
    const NOV16 = new Date(2026, 10, 16, 10), FLOOR = 48 + PC_CONFIG.FIRST_OFFSET;
    const retype = (/** @type {string|null} */ raw, o = {}) =>
        ytdSourceAfterRetype(raw, { p: nov20, ty: TY, now: NOV16, firstPNum: FLOOR, ...o });

    test('figures recorded from an older payslip move to the one the line asks for', () => {
        assert.equal(retype(String(sep25.num)), oct23.num);
        assert.equal(ytdUpdateFrom({ p: nov20, ty: TY, src: sep25.num, inUse: false, taxCode: '1257L', now: NOV16, firstPNum: FLOOR }),
            oct23, 'premise: that is the payslip the line names');
    });

    test('left alone where there is nothing to move: already there, later, or never recorded', () => {
        assert.equal(retype(String(oct23.num)), null, 'already the payslip named');
        assert.equal(retype(String(nov20.num)), null, 'from this payslip — newer than the one named');
        assert.equal(retype(null), null, 'never recorded: the first-entry stamp decides');
        assert.equal(retype('0'), null, 'a member who detached the figures meant it');
        assert.equal(retype(''), null);
    });

    test('never on a payslip already paid, nor before the payslip to copy from can be in hand', () => {
        assert.equal(retype(String(sep25.num), { p: oct23 }), null, 'the 23 Oct payslip is paid on 16 Nov');
        assert.equal(retype(String(sep25.num), { p: dec18 }), nov20.num,
            'for the 18 Dec estimate, the 20 Nov payslip — in hand since its cut-off on 14 Nov…');
        assert.equal(retype(String(oct23.num), { p: dec18, now: new Date(2026, 10, 7, 10) }), null,
            '…but on 7 Nov it is not, so nothing is named to move to');
    });

    test('on every day of the year, a recorded older source moves exactly to what the line names', () => {
        for (let day = new Date(2026, 3, 1, 12); day < new Date(2027, 3, 30); day.setDate(day.getDate() + 3)) {
            for (const p of getPeriods().filter((/** @type {any} */ x) => x.num > 48 + TY.first && x.num <= 48 + TY.last)) {
                const src = 48 + TY.first;
                const named = ytdUpdateFrom({ p, ty: TY, src, inUse: false, taxCode: '1257L', now: day, firstPNum: FLOOR });
                const moved = ytdSourceAfterRetype(String(src), { p, ty: TY, now: day, firstPNum: FLOOR });
                // Nothing named, and the year's last payslip in hand: the year has ended, and figures typed again are its.
                const last = byNum(48 + TY.last);
                const ended = !named && payslipMayBeInHand(last, day) && src < last.num ? last.num : null;
                assert.equal(moved, named ? (src < named.num ? named.num : null) : ended, `${p.payday.toDateString()} on ${day.toDateString()}`);
            }
        }
    });
});

// ── A MID-YEAR JOINER IS NEVER SENT TO A PAYSLIP FROM BEFORE THEY STARTED (whole-app review) ──────
// A starter on Mon 23 Nov 2026 opens the page on 30 Nov: their first payslip is 18 Dec, and the 20 Nov
// one has a pro-rate factor of 0. The line, the picker and the first-entry stamp all named 20 Nov.
describe('the Year to Date rules keep to the payslips a joiner was employed for', () => {
    const TY = /** @type {any} */ (PC_CONFIG.TAX_YEARS.find((/** @type {any} */ t) => t.label === '2026/27'));
    const byNum = (/** @type {number} */ n) => /** @type {any} */ (getPeriods().find((/** @type {any} */ p) => p.num === n));
    const nov20 = byNum(58), dec18 = byNum(59), jan15 = byNum(60);
    const NOV30 = new Date(2026, 10, 30, 10), DEC20 = new Date(2026, 11, 20, 10);
    const JOINER = { startDate: new Date(2026, 10, 23) };

    test('fixture: the 20 Nov payslip is before the start, the 18 Dec one is the first', () => {
        assert.equal(calcProRateFactor(JOINER.startDate, nov20.start, nov20.cutoff), 0);
        assert.ok(calcProRateFactor(JOINER.startDate, dec18.start, dec18.cutoff) > 0);
    });

    test('the line, the picker, the stamp and the note say nothing of a payslip before the start', () => {
        setEarliestVisiblePeriod(JOINER);
        try {
            assert.equal(ytdUpdateFrom({ p: dec18, ty: TY, src: 0, inUse: false, taxCode: '1257L', now: NOV30 }), null,
                'the line does not ask for the 20 Nov figures');
            assert.equal(ytdSourceOffered(nov20, TY, NOV30), false, 'the picker does not offer 20 Nov');
            assert.equal(ytdSourceToStamp(null, true, TY, NOV30), YTD_SRC_EARLY, 'a first entry is not stamped 20 Nov — it is from no payslip of theirs');
            // A source OLDER than 20 Nov, so the start date — not the newer-than-the-source rule — is
            // what keeps 20 Nov off the note.
            // (The note names the payslip the figures sharpen since 21 Nov 2026, so the check is on the OFFER.)
            assert.ok(!/copy the figures from your <strong>20 Nov/.test(ytdAnchorStatus({ p: dec18, ty: TY, src: 57, hasFigures: true, now: DEC20 }).note),
                'the note does not offer 20 Nov to update from');
            // From their own first payslip on, everything works as for anyone else.
            assert.equal(ytdUpdateFrom({ p: jan15, ty: TY, src: 0, inUse: false, taxCode: '1257L', now: DEC20 }), dec18);
            assert.equal(ytdSourceOffered(dec18, TY, DEC20), true);
        } finally {
            setEarliestVisiblePeriod(null);
        }
        assert.equal(ytdSourceOffered(nov20, TY, NOV30), true, 'a member with no start date is not clamped');
    });
});
