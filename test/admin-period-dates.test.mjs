// @lane hygiene
/**
 * admin-period-dates.test.mjs — the pure answers behind the Recorded-dates lists.
 * Run: node scripts/run-tests.mjs test/admin-period-dates.test.mjs   (part of `npm run test:hygiene`)
 *
 * ── ORGANISED BY WHAT A WRONG ANSWER COSTS ─────────────────────────────────────────────────────
 *
 * `isRestGap` decides whether two bookings either side of a date are ONE period or TWO, and the two
 * ways of being wrong are not symmetrical:
 *
 *   MERGING WRONGLY is the expensive one. Call a day a gap when the member was rostered to work it
 *   and the list states a single unbroken run of leave across a day they actually worked. Nothing
 *   errors, the box looks tidier than the truth, and a manager reads it as one holiday.
 *
 *   SPLITTING WRONGLY only costs tidiness — two short rows where one belonged.
 *
 * So the merge direction is pinned against a day the REAL roster says is worked, and the split
 * direction against a Sunday and a real rest day. Nothing here is hardcoded to a member or a date:
 * both are found by scanning the actual roster, so a roster edit cannot quietly turn an assertion
 * into a tautology.
 *
 * These functions existed for a long time nested inside `admin-app.js`'s `init()`, where no test
 * could reach them; the v23.54 extraction is what made this file possible.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { addDays, isRestGap, fmtPeriodRange, namedDays, keepWholeParts, keepWholeHtml, tuckStops } from '../admin-period-dates.js';
import { getBaseShift } from '../roster-data.js';
import { inventedRow } from '../test-fixtures/invented-members.mjs';
import { isSunday, parseISODate } from '../date-format.js';
import { isRestShift } from '../override-utils.js';

const member = inventedRow();

/** Find a real date in 2026 whose BASE shift satisfies `pred`, skipping Sundays (they have their
 *  own rule). Scanning beats a literal: a roster edit moves the pattern, and a hardcoded date would
 *  either start failing for the wrong reason or start passing for one. */
function scan(pred) {
    for (let m = 0; m < 12; m++) {
        for (let d = 1; d <= 28; d++) {
            const iso = `2026-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
            if (isSunday(iso)) continue;
            if (pred(getBaseShift(member, parseISODate(iso)))) return iso;
        }
    }
    throw new Error('no suitable date in the real roster');
}

const WORKED  = scan(s => !isRestShift(s) && /^\d{2}:\d{2}-/.test(s));
const RESTDAY = scan(s => isRestShift(s));
const SUNDAY  = '2026-06-21';

describe('isRestGap — merging two periods that were never one', () => {
    test('a day the member was ROSTERED TO WORK is not a gap', () => {
        // The expensive direction. Saying yes here joins two separate bookings into one run of
        // leave straddling a day that was worked.
        assert.equal(isRestGap(WORKED, member), false);
    });

    test('a member the roster cannot resolve is not a gap either', () => {
        // An unresolved member gives no base shift, so there is no evidence the day was free.
        // Absence of evidence must not read as a rest day — fail towards splitting.
        assert.equal(isRestGap(WORKED, null), false);
        assert.equal(isRestGap(RESTDAY, null), false);
    });
});

describe('isRestGap — a rest day the member came in for is not a gap (review, Nov 2026)', () => {
    // The base roster gave the day off, and a record says they worked it: Rest Day Working, or a shift
    // swapped onto it. Two runs of leave either side of it are two bookings, and merging them is the
    // misreading the header names.
    const on = (/** @type {any} */ rec) => new Map([[RESTDAY, { date: RESTDAY, ...rec }]]);
    test('Rest Day Working or a swapped-in shift on a base rest day splits the run', () => {
        assert.equal(isRestGap(RESTDAY, member, on({ type: 'rdw', value: '07:00-15:00' })), false);
        assert.equal(isRestGap(RESTDAY, member, on({ type: 'shift', value: '06:00-14:00' })), false);
    });

    test('so does a Spare turn, whose value is no worked shift, and an Other day', () => {
        // `isWorkedShift('SPARE')` is false — standby has no hours yet — but the member was at work, as
        // WORKED_OVERRIDE_TYPES says. A value-only check merged two bookings across a Spare turn.
        assert.equal(isRestGap(RESTDAY, member, on({ type: 'spare_shift', value: 'SPARE' })), false);
        assert.equal(isRestGap(RESTDAY, member, on({ type: 'other', value: 'TRG' })), false);
    });

    test('a record that is not work leaves it a gap — leave, an absence, a rest-day change', () => {
        for (const rec of [{ type: 'annual_leave', value: 'AL' }, { type: 'sick', value: 'SICK' }, { type: 'correction', value: 'RD' }]) {
            assert.equal(isRestGap(RESTDAY, member, on(rec)), true, rec.type);
        }
        assert.equal(isRestGap(RESTDAY, member, null), true, 'with no records to hand, the base roster alone');
    });
});

describe('isRestGap — splitting a period that really was continuous', () => {
    test('a Sunday is always a gap, whoever it is', () => {
        // Sundays are uncontracted for every grade, so leave is never recorded on one and a Sunday
        // between two booked weeks interrupted nothing. True even with no member at all.
        assert.equal(isRestGap(SUNDAY, member), true);
        assert.equal(isRestGap(SUNDAY, null), true);
        assert.equal(isRestGap(SUNDAY, member, new Map([[SUNDAY, { date: SUNDAY, type: 'rdw', value: '08:00-16:00' }]])), true,
            'even worked: a Sunday stays a gap, as the header states');
    });

    test("a day the member's own base roster gives them off is a gap", () => {
        assert.equal(isRestGap(RESTDAY, member), true);
    });
});

describe('addDays — stepping a date without falling off a month or a year', () => {
    test('across a month end, a year end, and a leap day', () => {
        assert.equal(addDays('2026-01-31', 1), '2026-02-01');
        assert.equal(addDays('2026-12-31', 1), '2027-01-01');
        assert.equal(addDays('2027-01-01', -1), '2026-12-31');
        assert.equal(addDays('2028-02-28', 1), '2028-02-29', '2028 is a leap year');
    });
});

describe('the wording a manager reads', () => {
    test('a range that crosses a month names both; a single-day range still reads as a range', () => {
        assert.equal(fmtPeriodRange('2026-06-29', '2026-07-03'), 'Mon 29 Jun – Fri 3 Jul',
            'a range that CROSSES a month names both, or the reader cannot date the start');
        assert.equal(fmtPeriodRange('2026-06-15', '2026-06-15'), 'Mon 15 – Mon 15 Jun',
            'a single-day range still reads as a range, not as a bare date');
    });

    test('a range crossing a YEAR end names both months (same month NUMBER, different year)', () => {
        // The same-month branch compares the YEAR as well as the month (records audit, 16 Dec 2026: it
        // compared getMonth() alone, so 5 Dec to 3 Dec a year later read "Sat 5 – Fri 3 Dec"). Near-impossible
        // for leave, but the branch is one comparison away from being wrong, and this pins which side it is on.
        assert.equal(fmtPeriodRange('2026-12-30', '2027-01-02'), 'Wed 30 Dec – Sat 2 Jan');
        assert.equal(fmtPeriodRange('2026-12-05', '2027-12-03'), 'Sat 5 Dec – Fri 3 Dec');
    });
});

// What a refused save says it found changed (v25.90): the days by name, in the words the lists use.
describe('the days a refused save names', () => {
    test('one, two and three days are each named', () => {
        assert.equal(namedDays(['2026-06-16']), 'Tue 16 Jun');
        assert.equal(namedDays(['2026-06-16', '2026-06-17']), 'Tue 16 Jun and Wed 17 Jun');
        assert.equal(namedDays(['2026-06-16', '2026-06-17', '2026-06-18']), 'Tue 16 Jun, Wed 17 Jun and Thu 18 Jun');
    });

    test('past three, the first two and a count — a long absence cannot fill the line', () => {
        assert.equal(namedDays(['2026-06-16', '2026-06-17', '2026-06-18', '2026-06-19', '2026-06-22']),
            'Tue 16 Jun, Wed 17 Jun and 3 other days');
        // The edge itself: FOUR is past three (third pass, 22 Dec 2026 — "> 4" kept the five-day case green).
        assert.equal(namedDays(['2026-06-16', '2026-06-17', '2026-06-18', '2026-06-19']), 'Tue 16 Jun, Wed 17 Jun and 2 other days');
    });

    test('with none to name it still makes a sentence', () => {
        assert.equal(namedDays([]), 'a day in this save');
    });
});

// ── A DATE, A PAIR OF TIMES OR A NAME STAYS ON ONE LINE (polish, 29 Nov 2026) ─────────────────────────
// At 320px the page's lines broke "RDW 13:30–" / "21:00", "4 December 2026 – 6" / "December 2026" and
// "for D." / "Miexample". Each such run is wrapped whole; the words between are left free to wrap.
describe('keepWholeParts / keepWholeHtml', () => {
    test('a pair of times, with an en dash or a hyphen, is one piece', () => {
        assert.deepEqual(keepWholeParts('28 November 2026: RDW 13:30–21:00 → Rest day'),
            [['28 November 2026', true], [': RDW ', false], ['13:30–21:00', true], [' → Rest day', false]]);
        assert.deepEqual(keepWholeParts('Training 09:00-17:00'), [['Training ', false], ['09:00-17:00', true]]);
    });

    test('a date is one piece, with or without its weekday and year', () => {
        assert.deepEqual(keepWholeParts('4 December 2026 – 6 December 2026'),
            [['4 December 2026', true], [' – ', false], ['6 December 2026', true]]);
        assert.deepEqual(keepWholeParts('Sun 13 Dec'), [['Sun 13 Dec', true]]);
    });

    test('a name is one piece wherever it appears, and nothing else is touched', () => {
        assert.deepEqual(keepWholeParts('Recorded for D. Miexample today', ['D. Miexample']),
            [['Recorded for ', false], ['D. Miexample', true], [' today', false]]);
        assert.deepEqual(keepWholeParts('Rest day → Annual Leave'), [['Rest day → Annual Leave', false]]);
        assert.deepEqual(keepWholeParts('07:00–15:00 →\u00a008:00–16:00'), [['07:00–15:00', true], [' ', false], ['→\u00a008:00–16:00', true]], 'as a receipt’s line comes');
    });

    test('the HTML says the same words, escaped, each run in its span', () => {
        assert.equal(keepWholeHtml('<b> 10:00–18:00'), '&lt;b&gt; <span class="keep-whole">10:00–18:00</span>');
        assert.equal(keepWholeHtml('x'), 'x');
        assert.equal(keepWholeHtml('Rest day → 10:00–18:00'), 'Rest day <span class="keep-whole">→ 10:00–18:00</span>', 'the arrow was left at the end of the line before');
        assert.equal(keepWholeHtml('10:00–18:00 → Rest day'), '<span class="keep-whole">10:00–18:00</span> →\u00a0Rest day');
        // A run kept whole is escaped INSIDE its span too — a name is data (third pass, 22 Dec 2026: the span's
        // own escape could go with this file green, because only the words between the runs carried markup).
        assert.equal(keepWholeHtml('for A<b>&Co today', ['A<b>&Co']), 'for <span class="keep-whole">A&lt;b&gt;&amp;Co</span> today');
    });

    test('a mark after a whole piece goes inside it, so it never starts a line', () => {
        const kept = (/** @type {string} */ t) => `<span class="keep-whole">${t}</span>`;
        assert.equal(tuckStops(`${kept('Tue 1 Sep')}, ${kept('Wed 2 Sep')}; more. <b>x</b>.`), `${kept('Tue 1 Sep,')} ${kept('Wed 2 Sep;')} more. <b>x</b>.`);
    });
});
