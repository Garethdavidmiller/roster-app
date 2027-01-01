// @lane unit
/**
 * special-days.test.mjs — THE DAYS THE APP MARKS: bank holidays, Easter, Christmas Day, paydays and pay cut-offs, every
 * year the app shows, and the one icon and name each wears on the Calendar and on Admin (special-days.js).
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/special-days.test.mjs   (part of `test:unit`)
 */
import { test, describe, mock } from 'node:test';
import assert from 'node:assert/strict';
import { MIN_YEAR, MAX_YEAR, computeEaster, getBankHolidays, isBankHoliday, isChristmasDay, isEasterSunday, getPaydaysAndCutoffs, paydayForCutoff, isPayday, isCutoffDate, getSpecialDayBadges } from '../special-days.js';
import { formatISO } from '../date-format.js';

/** Build a local-noon Date to match the app's DST-safe convention. */
const d = (/** @type {number} */ year, /** @type {number} */ month, /** @type {number} */ day) => new Date(year, month - 1, day, 12, 0, 0);

// Bank holidays

// Every 2026 date (New Year 1 Jan, Good Friday 3 Apr, Easter Monday 6 Apr …) is pinned by the full
// England & Wales table below.
test('getBankHolidays: returns empty array for year below MIN_YEAR', () => {
    assert.deepEqual(getBankHolidays(2023), []);
});

// The one-day predicates: each row is [predicate, date, expected, label].
test('the day predicates — bank holiday, Christmas, Easter, payday, cut-off', () => {
    for (const [fn, date, want, label] of /** @type {[(d: Date) => boolean, Date, boolean, string][]} */ ([
        [isBankHoliday, d(2026, 4, 3), true, 'isBankHoliday: 3 Apr 2026 (Good Friday)'],
        [isBankHoliday, d(2026, 4, 4), false, 'isBankHoliday: 4 Apr 2026 (Saturday before Easter)'],
        [isChristmasDay, d(2026, 12, 25), true, 'isChristmasDay: 25 Dec'],
        [isChristmasDay, d(2026, 12, 26), false, 'isChristmasDay: 26 Dec'],
        [isChristmasDay, d(2026, 11, 25), false, 'isChristmasDay: 25 Nov'],
        [isEasterSunday, d(2026, 4, 5), true, 'isEasterSunday: 5 Apr 2026'],
        [isEasterSunday, d(2026, 4, 6), false, 'isEasterSunday: 6 Apr 2026 (Easter Monday)'],
        // FIRST_PAYDAY = 13 Feb 2026, a Friday; its cut-off is 6 days back, Saturday 7 Feb.
        [isPayday, d(2026, 2, 13), true, 'isPayday: 13 Feb 2026 (known reference date)'],
        [isPayday, d(2026, 2, 14), false, 'isPayday: 14 Feb 2026'],
        [isCutoffDate, d(2026, 2, 7), true, 'isCutoffDate: 7 Feb 2026 (the Saturday before the 13 Feb payday)'],
        [isCutoffDate, d(2026, 2, 8), false, 'isCutoffDate: 8 Feb 2026'],
    ])) {
        if (want) assert.ok(fn(date), label);
        else assert.equal(fn(date), false, label);
    }
});

// ── EVERY YEAR THE APP SHOWS, NOT ONLY 2026 (whole-app review, 10 Nov 2026) ───────────────────────
// Only 2026 was asserted, so the weekend-substitute branches — one of which has been wrong before
// (calculateBankHolidays's own note) — could move a day with every suite green. The next two are near:
// Christmas on a Saturday in 2027 (27 and 28 Dec) and New Year on a Saturday in 2028 (3 Jan); a moved
// day would be marked on the Calendar and routed by the pay fill.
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
    assert.deepEqual(years, Array.from({ length: MAX_YEAR - MIN_YEAR + 1 }, (_, i) => MIN_YEAR + i),
        'the navigable range moved: add each new year\'s bank holidays here, and any one-off to SPECIAL_BANK_HOLIDAYS');
    for (const year of years) {
        assert.deepEqual(getBankHolidays(year).map(formatISO).sort(),
            ENGLAND_AND_WALES[/** @type {keyof typeof ENGLAND_AND_WALES} */ (year)].map(md => `${year}-${md}`), `${year}`);
    }
});

test('getBankHolidays: nothing past MAX_YEAR, where no year has been checked', () => {
    const was = console.warn; console.warn = () => {};
    try { assert.deepEqual(getBankHolidays(MAX_YEAR + 1), []); } finally { console.warn = was; }
});

// Paydays and cutoffs

// THE YEAR SPLIT (review, 16 Nov 2026). Every navigable year's paydays and cut-offs fall in that year,
// which is what isCutoffDate and paydayForCutoff assume. The first that does not is beyond MAX_YEAR:
// payday Fri 6 Jan 2034, whose cut-off is Sat 31 Dec 2033 and is seen by neither. Pinned rather than
// fixed; the guard below fails the day MAX_YEAR is raised far enough to reach it.
test('getPaydaysAndCutoffs: every navigable year keeps its cut-offs and paydays in that year', () => {
    for (let y = MIN_YEAR; y <= MAX_YEAR; y++) {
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
    for (let y = MIN_YEAR; y <= MAX_YEAR; y++) {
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
    assert.ok(MAX_YEAR < 2033,
        'MAX_YEAR now reaches the first year whose cut-off sits in the year before its payday: teach '
        + 'isCutoffDate and paydayForCutoff to look in the next year\'s list (special-days.js) before raising it');
});

test('getPaydaysAndCutoffs: returns empty paydays for year below MIN_YEAR', () => {
    const result = getPaydaysAndCutoffs(2023);
    assert.deepEqual(result.paydays, []);
    assert.deepEqual(result.cutoffs, []);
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
