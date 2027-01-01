// @ts-check
// @lane hygiene
/**
 * date-format.test.mjs — the app's date vocabulary, composer by composer.
 *
 * The REPO-WIDE rule (nothing may reach for ICU's month abbreviation) is a separate file:
 * `month-vocabulary-parity.test.mjs`. This one drives the functions.
 *
 * Every expectation here is a LITERAL string rather than a comparison against `toLocaleDateString`,
 * deliberately: the whole point of these composers is that they do NOT agree with ICU, so a test
 * written against ICU would assert the defect.
 */
import { test, describe } from 'node:test';
import { readdirSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import {
    formatDayMonth, formatDayMonthYear, formatWeekdayDate,
    formatClock, printedStamp, printedNow, londonDate, londonNow, londonClock, msToNewDay,
    formatISO, parseISODate, isSunday, isSameDay, sundayOf,
} from '../date-format.js';

describe('the month is spelled from the app\'s table, not the engine\'s', () => {
    test('September is three letters here and four in en-GB', () => {
        const d = new Date(2026, 8, 18);
        assert.equal(formatDayMonth(d), '18 Sep');
        // The divergence this module exists for, asserted rather than assumed. If a future engine
        // agrees with MONTH_ABB this line fails and the module can be reconsidered — which is a
        // better outcome than it quietly becoming pointless.
        assert.equal(d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), '18 Sept');
    });

    test('the other eleven months agree with en-GB, so only September changed on screen', () => {
        for (let m = 0; m < 12; m++) {
            if (m === 8) continue;
            const d = new Date(2026, m, 15);
            assert.equal(formatDayMonth(d),
                d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }),
                `month ${m} diverged`);
        }
    });

    test('every month, spelled', () => {
        assert.deepEqual(
            Array.from({ length: 12 }, (_, m) => formatDayMonth(new Date(2026, m, 1))),
            ['1 Jan', '1 Feb', '1 Mar', '1 Apr', '1 May', '1 Jun',
             '1 Jul', '1 Aug', '1 Sep', '1 Oct', '1 Nov', '1 Dec']);
    });
});

describe('the three composers', () => {
    const d = new Date(2026, 8, 18, 14, 23);   // Friday

    test('day-month, and with the full year', () => {
        assert.equal(formatDayMonth(d), '18 Sep');
        assert.equal(formatDayMonthYear(d), '18 September 2026');
    });

    test('a date WITH its year is written in full, every month (owner, 22 Nov 2026)', () => {
        // House style is "18 September 2026". The short register keeps the dates with no year
        // (formatDayMonth).
        assert.deepEqual(
            Array.from({ length: 12 }, (_, m) => formatDayMonthYear(new Date(2026, m, 1))),
            ['1 January 2026', '1 February 2026', '1 March 2026', '1 April 2026', '1 May 2026', '1 June 2026',
             '1 July 2026', '1 August 2026', '1 September 2026', '1 October 2026', '1 November 2026',
             '1 December 2026']);
    });

    test('the weekday form, with and without the year', () => {
        assert.equal(formatWeekdayDate(d), 'Fri 18 Sep');
        assert.equal(formatWeekdayDate(d, true), 'Fri 18 September 2026');
        // The default is the SHORT one: a deadline is days away and its year is noise. The year is
        // opt-in so a surface that needs it has to say so.
        assert.equal(formatWeekdayDate(d), formatWeekdayDate(d, false));
    });

    test('the clock is 24-hour and zero-padded', () => {
        assert.equal(formatClock(new Date(2026, 8, 18, 9, 5)), '09:05');
        assert.equal(formatClock(new Date(2026, 8, 18, 14, 23)), '14:23');
        // h23, not h24: midnight is 00:00, never "24:00".
        assert.equal(formatClock(new Date(2026, 8, 18, 0, 0)), '00:00');
        assert.equal(formatClock(new Date(2026, 8, 18, 23, 59)), '23:59');
        // Every page asks it as it starts, and the first locale formatter a page builds is slow on a phone: by hand, then.
        const d = new Date(2026, 8, 18, 9, 5);
        d.toLocaleTimeString = d.toLocaleString = () => assert.fail('a locale formatter was built to say the time');
        assert.equal(formatClock(d), '09:05');
    });
});

describe('the provenance stamp', () => {
    test('one shape for every printable surface', () => {
        const d = new Date(2026, 8, 18, 14, 23);
        assert.equal(printedStamp(d, formatClock(d)), 'Printed Fri 18 September 2026 · 14:23');
    });
});

describe('the London shim', () => {
    test('an instant becomes its LONDON calendar date, under BST and under GMT', () => {
        // 23:30 UTC on 1 Jul is 00:30 BST on the 2nd — the day the sheet was really printed.
        assert.equal(formatDayMonthYear(londonDate(Date.UTC(2026, 6, 1, 23, 30))), '2 July 2026');
        // 23:30 UTC on 31 Dec is still 31 Dec in GMT.
        assert.equal(formatDayMonthYear(londonDate(Date.UTC(2026, 11, 31, 23, 30))), '31 December 2026');
    });

    test('it takes a Date or a millisecond count, the same way', () => {
        const ms = Date.UTC(2026, 8, 8, 13, 7);
        assert.equal(formatDayMonthYear(londonDate(ms)), formatDayMonthYear(londonDate(new Date(ms))));
    });

    test('the clock reads London wall-clock, so BST is an hour ahead of the instant', () => {
        assert.equal(londonClock(Date.parse('2026-09-08T13:07:00Z')), '14:07');   // BST
        assert.equal(londonClock(Date.parse('2026-12-22T12:00:00Z')), '12:00');   // GMT
    });

    test('the date shim never carries a time, so no DST gap can move it', () => {
        // `londonDate` returns local NOON. The trap it avoids: a device whose own spring-forward is
        // at 01:00 cannot represent 01:30 locally, so a shim carrying the London clock onto a local
        // Date would silently shift it. Noon exists in every zone on every day.
        const d = londonDate(Date.parse('2026-03-29T01:30:00Z'));
        assert.equal(d.getHours(), 12);
        assert.equal(formatDayMonthYear(d), '29 March 2026');
    });

    test('the parts are read NUMERICALLY, so the shim cannot re-introduce a spelling', () => {
        // If `londonDate` parsed a formatted month name it would depend on the very ICU table this
        // module exists to avoid. September is the case that would break.
        assert.equal(formatDayMonth(londonDate(Date.parse('2026-09-08T13:07:00Z'))), '8 Sep');
    });
});

describe('now, at Marylebone', () => {
    /** Each zone as the device's own. @param {(zone: string) => void} fn */
    const inEachZone = (fn) => {
        const was = process.env.TZ;
        try { for (const zone of ['Europe/London', 'UTC', 'Australia/Sydney', 'America/Los_Angeles', 'Pacific/Kiritimati', 'Asia/Beirut']) { process.env.TZ = zone; fn(zone); } }
        finally { if (was === undefined) delete process.env.TZ; else process.env.TZ = was; }
    };

    // @guards london-now
    test('the day and the time are London’s on any device, summer and winter', () => {
        inEachZone(zone => {
            for (const [utc, day, clock] of [['2026-12-31T23:59:00Z', '2026-12-31', '23:59'], ['2027-01-01T00:01:00Z', '2027-01-01', '00:01'],
                ['2027-06-30T23:30:00Z', '2027-07-01', '00:30'], ['2027-07-02T11:30:00Z', '2027-07-02', '12:30']]) {
                const d = londonNow(new Date(utc));
                assert.deepEqual([formatISO(d), formatClock(d)], [day, clock], `${zone} ${utc}`);
            }
        });
    });

    test('a device on UK time is handed the instant itself, the hour the clocks go back over included', () => {
        const was = process.env.TZ;
        process.env.TZ = 'Europe/London';
        try { for (const utc of ['2026-10-25T00:30:00Z', '2026-10-25T01:30:00Z', '2027-07-02T11:30:00Z']) { const at = new Date(utc); assert.equal(londonNow(at), at); } }
        finally { if (was === undefined) delete process.env.TZ; else process.env.TZ = was; }
    });

    test('a printout is stamped with the day and time the page above it is drawn for', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-06-30T23:20:00Z') });
        inEachZone(zone => assert.match(printedNow(), /Thu 1 July 2027 · 00:20$/, zone));
    });

    test('the wait for the next day ends at London’s midnight', () => {
        inEachZone(zone => {
            assert.equal(msToNewDay(new Date('2027-07-02T22:30:00Z')), 30 * 60_000 + 1000, zone);
            assert.equal(msToNewDay(new Date('2027-03-28T00:30:00Z')), 22.5 * 3_600_000 + 1000, `${zone}: the clocks go on`);
            assert.equal(msToNewDay(new Date('2027-10-31T00:30:00Z')), 23.5 * 3_600_000 + 1000, `${zone}: the clocks go back`);
        });
    });

    test('summer time starts and ends when London’s clocks do, as the browser’s own time zones have it', () => {
        const hour = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: 'numeric', hourCycle: 'h23' });
        inEachZone(zone => {
            for (let year = 2026; year <= 2036; year++) for (const month of [2, 9]) for (let day = 24; day <= 31; day++) for (const h of [0, 1, 2]) {
                const at = new Date(Date.UTC(year, month, day, h, 30));
                if (zone === 'America/Los_Angeles' || zone === 'Asia/Beirut') continue;   // their own clocks move on these nights: no local time reads the missing hour
                assert.equal(londonNow(at).getHours(), Number(hour.format(at)), `${zone} ${at.toISOString()}`);
            }
        });
    });

    test('an unusable time stays unusable', () => assert.ok(Number.isNaN(londonNow(new Date(NaN)).getTime())));

    // A bare `new Date()` is when something HAPPENED. Asked what day it is, it answers for the device's zone: a phone on
    // another one marks the wrong day as today, or offers the wrong payslip. Each of these records or sends a moment.
    const MOMENTS = Object.freeze({
        'admin-leave-year-save.js': 1, 'admin-override-store.js': 1, 'admin-overrides.js': 2, 'admin-undo.js': 1, 'al-leave-plan.js': 1, 'override-compare.js': 1,   // the stamp on a saved record
        'analytics-client.js': 4, 'usage-reporter.js': 1, 'last-error.js': 1, 'paycalc-transfer-card.js': 1,   // what is counted, or reported, and a backup's file
        'links-selector-core.js': 1, 'operations-status-chips.js': 1,   // turned into London's day by what they hand it to
        'date-format.js': 2, 'calendar-state.js': 1,   // londonNow's own, and how long until tomorrow or since a page was hidden
    });
    test('every other file asks londonNow() what day it is', () => {
        /** @type {Record<string, number>} */ const found = {};
        for (const f of readdirSync(new URL('..', import.meta.url)).filter(f => f.endsWith('.js') && !f.startsWith('purify'))) {
            const n = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').split('\n').filter(l => !/^\s*(\*|\/\/|\/\*\*)/.test(l)).join('\n').match(/new Date\(\)/g)?.length;
            if (n) found[f] = n;
        }
        assert.deepEqual(found, MOMENTS, 'a day to show or decide by is londonNow() (date-format.js); only when something happened is new Date()');
    });
});

describe('a local-calendar Date is not an instant, and the strip proved it matters', () => {
    // THE DEFECT THIS LOCKS, found reviewing v24.06's own diff. The Calendar's pay-period strip read
    // its payday and cut-off Dates through `Europe/London`. They are not instants — `getPaydays-
    // AndCutoffs` builds them at local NOON and advances in whole days — so at UTC+12 and beyond,
    // local noon is the previous day in UTC and the strip printed the day before. Measured on 2026:
    // 26 of 52 dates shifted at UTC+14, 10 at UTC+12, 16 at UTC−11.
    //
    // The tell was that the LABEL and the LINK disagreed: `?payday=` is `formatISO`, which reads the
    // local getters, so a member tapping "paid 28 Aug" could land the calculator on the 29th.
    // `paycalc-format.js` carries the same rule for the same Dates, having had the same fix reverted
    // into it once already — which is why this is a test and not another comment.
    test('a noon-built local Date reads as its own day, and londonDate can move it', () => {
        // Noon on the 16th. As an instant at UTC+14 that is 22:00 UTC on the 15th.
        const local = new Date(2026, 0, 16, 12, 0, 0);
        assert.equal(formatDayMonth(local), '16 Jan');
        // The composer reads the LOCAL getters, so it cannot move the day whatever the zone.
        assert.equal(formatDayMonth(local), `${local.getDate()} Jan`);
    });

    test('londonDate is for INSTANTS, and saying so is the whole distinction', () => {
        // Where it belongs: a deadline is a moment the roster office chose, and every member must
        // read the same wall-clock for it.
        assert.equal(formatWeekdayDate(londonDate(Date.parse('2026-09-08T13:07:00Z'))), 'Tue 8 Sep');
        // Where it does not: a calendar date carries no time to convert, so passing one through a
        // zone is asking a question with no answer — and getting a different day back for free.
        const noon = new Date(2026, 0, 16, 12, 0, 0);
        assert.equal(formatDayMonth(noon), '16 Jan',
            'a local-calendar Date must render as its own day — convert an INSTANT, never this');
    });
});

describe('an unusable date does not render as arithmetic', () => {
    // The one thing the v24.06 sweep made WORSE before this guard. `toLocaleDateString` says
    // "Invalid Date" — ugly, and it says what happened; reading `getDate()`/`getMonth()` directly
    // said "NaN undefined NaN". Three of the six call sites already tested for it and three did
    // not, which is why the guard is in the composers rather than at the call sites.
    test('every composer answers with the em-dash, not NaN', () => {
        const bad = new Date(NaN);
        for (const [name, out] of Object.entries({
            formatDayMonth: formatDayMonth(bad),
            formatDayMonthYear: formatDayMonthYear(bad),
            formatWeekdayDate: formatWeekdayDate(bad),
            formatClock: formatClock(bad),
        })) {
            assert.equal(out, '—', `${name} rendered ${JSON.stringify(out)}`);
            assert.ok(!/NaN|undefined|Invalid/.test(out), `${name} leaked ${JSON.stringify(out)}`);
        }
    });

    test('a non-Date is refused the same way, since a caller passing null is the same bug', () => {
        assert.equal(formatDayMonth(/** @type {any} */ (null)), '—');
        assert.equal(formatDayMonthYear(/** @type {any} */ (undefined)), '—');
        assert.equal(formatDayMonth(/** @type {any} */ ('2026-09-18')), '—');
    });

    test('the two London shims answer the same way — no RangeError, and null is not 1 Jan 1970', () => {
        // They were the two left out (whole-app review, 10 Nov 2026): undefined threw out of `Intl`, and
        // null read as the epoch. Their callers test for a missing time first; the promise is none has to.
        for (const v of [undefined, null, NaN, 'not a time', new Date(NaN)]) {
            const at = /** @type {any} */ (v);
            assert.equal(londonClock(at), '—', `londonClock(${String(v)})`);
            assert.equal(formatWeekdayDate(londonDate(at), true), '—', `londonDate(${String(v)})`);
            assert.equal(printedStamp(londonDate(at), londonClock(at)), 'Printed — · —');
        }
        // An instant is untouched, the epoch included: `0` is falsy and must not read as missing.
        assert.equal(londonClock(0), '01:00', 'London kept summer time all year in 1970');
        assert.equal(formatDayMonthYear(londonDate(0)), '1 January 1970');
    });

    // The machine spelling was left out (31.04 check): '2026-13-40' was no Sunday, so nothing refused leave on it, and an
    // unusable date was the key 'NaN-NaN-NaN', kept in the cache for the next caller.
    test('the ISO helpers name no day for one that cannot be read, and leave is never put on it', () => {
        assert.equal(formatISO(new Date(NaN)), '');
        for (const odd of ['2026-13-40', '', 'not a date']) {
            assert.equal(sundayOf(odd), '', odd);
            assert.equal(isSunday(odd), true, odd);
        }
    });

    test('a valid date is untouched by the guard', () => {
        const d = new Date(2026, 8, 18, 14, 23);
        assert.equal(formatDayMonth(d), '18 Sep');
        assert.equal(formatClock(d), '14:23');
        // The epoch is a VALID date and must not be swallowed — `0` is falsy, and a guard written
        // as a truthiness check rather than a NaN check would lose it. Pinned to what it SAYS (test
        // audit, 7 Nov 2026): this line compared the value with itself, and the one beside it only
        // ruled out the em-dash, so a blank or a garbled epoch passed both. It is 1 January 1970 in
        // UTC and east of it, and still 31 December 1969 west of it, where the no-install lane runs.
        assert.match(formatDayMonthYear(new Date(0)), /^(?:1 January 1970|31 December 1969)$/);
        assert.notEqual(formatDayMonthYear(new Date(0)), '—');
    });
});

// The ISO day and its predicates — moved from roster-data.test.mjs (whole-app review, Dec 2026).

// parseISODate

test('parseISODate: parses YYYY-MM-DD to the correct local calendar day at noon', () => {
    const d = parseISODate('2026-03-18');
    assert.equal(d.getFullYear(), 2026);
    assert.equal(d.getMonth(), 2);      // March (0-indexed)
    assert.equal(d.getDate(), 18);
    assert.equal(d.getHours(), 12);     // noon anchor — the DST/BST off-by-one guard
});

test('parseISODate: round-trips with formatISO', () => {
    for (const iso of ['2026-01-01', '2026-03-29', '2026-10-25', '2026-12-31']) {
        assert.equal(formatISO(parseISODate(iso)), iso, `round-trip failed for ${iso}`);
    }
});

// isSunday

test('sundayOf: the Sunday a week starts on — itself on a Sunday, last year\'s across New Year, and over a clock change', () => {
    assert.equal(sundayOf('2026-06-14'), '2026-06-14');
    assert.equal(sundayOf('2026-06-20'), '2026-06-14', 'Saturday ends the week, it does not start one');
    assert.equal(sundayOf('2027-01-02'), '2026-12-27');
    assert.equal(sundayOf('2028-03-01'), '2028-02-27', 'over 29 February');
    assert.equal(sundayOf('2026-03-31'), '2026-03-29', 'the week the clocks go forward');
});

test('isSunday: true on a Sunday, false on every other day', () => {
    assert.equal(isSunday('2026-06-14'), true, 'returns true for a known Sunday');     // June 14 2026 is Sunday
    assert.equal(isSunday('2026-06-15'), false, 'returns false for Monday');           // June 15 2026 is Monday
    assert.equal(isSunday('2026-06-20'), false, 'returns false for Saturday');         // June 20 2026 is Saturday
    assert.equal(isSunday('2026-06-17'), false, 'returns false for a mid-week day');   // June 17 2026 is Wednesday
});

// isSameDay

test('isSameDay: compares the calendar day only', () => {
    assert.equal(isSameDay(new Date(2026, 5, 15, 12), new Date(2026, 5, 15, 12)), true, 'same date returns true');
    assert.equal(isSameDay(new Date(2026, 5, 15, 12), new Date(2026, 5, 16, 12)), false, 'different dates return false');
    assert.equal(isSameDay(new Date(2026, 5, 15, 0, 0), new Date(2026, 5, 15, 23, 59)), true, 'same day different times return true');
    assert.equal(isSameDay(new Date(2026, 5, 15), new Date(2026, 6, 15)), false, 'the same day of another month is another day');
    assert.equal(isSameDay(new Date(2026, 5, 15), new Date(2027, 5, 15)), false, 'and of another year');
});
