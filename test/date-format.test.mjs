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
import assert from 'node:assert/strict';
import {
    formatDayMonth, formatDayMonthYear, formatWeekdayDate,
    formatClock, printedStamp, londonDate, londonClock,
    formatISO, parseISODate, isSunday, isSameDay,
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
    });
});

describe('the provenance stamp', () => {
    test('one shape for all five printable surfaces', () => {
        const d = new Date(2026, 8, 18, 14, 23);
        assert.equal(printedStamp(d, formatClock(d)), 'Printed Fri 18 September 2026 · 14:23');
    });

    test('the YEAR is always there — a printout is read next August', () => {
        const d = new Date(2026, 8, 18, 14, 23);
        assert.match(printedStamp(d, formatClock(d)), /\b2026\b/);
    });

    test('the TIME is what orders two sheets of the same thing', () => {
        // The reason the four other surfaces adopted Overtime's shape rather than the reverse.
        const day = new Date(2026, 8, 18, 9, 5);
        const eve = new Date(2026, 8, 18, 21, 40);
        assert.notEqual(printedStamp(day, formatClock(day)), printedStamp(eve, formatClock(eve)));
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

    test('it is an em-dash and not a blank, because "no date recorded" is a different state', () => {
        // Several of these surfaces legitimately have nothing to show ("Not saved yet"), and a
        // reader cannot tell that apart from a date the app failed to render if both are empty.
        assert.notEqual(formatDayMonth(new Date(NaN)), '');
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

// ---------------------------------------------------------------------------
// parseISODate
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// isSunday
// ---------------------------------------------------------------------------

test('isSunday: returns true for a known Sunday', () => {
    assert.equal(isSunday('2026-06-14'), true);  // June 14 2026 is Sunday
});

test('isSunday: returns true for another Sunday', () => {
    assert.equal(isSunday('2026-06-21'), true);  // June 21 2026 is Sunday
});

test('isSunday: returns false for Monday', () => {
    assert.equal(isSunday('2026-06-15'), false);  // June 15 2026 is Monday
});

test('isSunday: returns false for Saturday', () => {
    assert.equal(isSunday('2026-06-20'), false);  // June 20 2026 is Saturday
});

test('isSunday: returns false for a mid-week day', () => {
    assert.equal(isSunday('2026-06-17'), false);  // June 17 2026 is Wednesday
});

// ---------------------------------------------------------------------------
// isSameDay
// ---------------------------------------------------------------------------

test('isSameDay: same date returns true', () => {
    assert.ok(isSameDay(new Date(2026, 5, 15, 12), new Date(2026, 5, 15, 12)));
});

test('isSameDay: different dates return false', () => {
    assert.equal(isSameDay(new Date(2026, 5, 15, 12), new Date(2026, 5, 16, 12)), false);
});

test('isSameDay: same day different times return true', () => {
    assert.ok(isSameDay(new Date(2026, 5, 15, 0, 0), new Date(2026, 5, 15, 23, 59)));
});
