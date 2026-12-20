// @lane hygiene
/**
 * london-clock.test.mjs — functions/london-clock.js: an ISO date, and the instant it names in London.
 * Run with: node scripts/run-tests.mjs test/london-clock.test.mjs   (no mocks; part of test:hygiene)
 *
 * ── WHY THE DAYLIGHT-SAVING CASES ARE HERE ─────────────────────────────────────────────────────
 *
 * Until 4 December 2026 they were exercised through Overtime's rules module, which re-exported this clock;
 * when Overtime was archived they moved here, unchanged in substance, asked of the clock directly. The roster
 * import (`isValidIsoDate`, `addDays`, `isoDayOfWeek`) and the pay reminder (`londonIsoDate`, index.js) still
 * use it, and an hour wrong twice a year is the failure nothing else would see.
 *
 * And two structural claims the module header makes, each of which fails silently:
 *
 *   1. THIS MODULE REQUIRES NOTHING. That is what lets this suite run in `test:hygiene`, on every branch,
 *      rather than only in `test:functions`, which needs `functions/node_modules`. The property decays the
 *      first moment somebody wants a helper in here, and nothing visibly breaks when it does.
 *
 *   2. THIS MODULE NAMES NO HOUR OF ITS OWN. If changing it would change what the app PROMISES somebody — a
 *      deadline, a retention boundary, a scheduler's hour — it is not clock code, and it stays with the
 *      feature that made the choice.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const require = createRequire(REPO_ROOT_URL);
const clock = require('./functions/london-clock.js');

const SRC = readFileSync(new URL('./functions/london-clock.js', REPO_ROOT_URL), 'utf8');

/**
 * The same source with every comment blanked, keeping byte count and newlines. The scans below ask what the
 * module DOES, and a comment does nothing: a guard that fires on the sentence documenting its own rule gets
 * deleted.
 */
const CODE = SRC
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .split('\n').map(l => l.replace(/\/\/.*$/, '')).join('\n');

/** The names the module exports, each checked below. */
const EXPORTED = ['londonOffsetMinutes', 'londonTimestamp', 'londonIsoDate', 'isValidIsoDate', 'isoDayOfWeek', 'addDays'];

/** An instant as a person in London reads it: "18/08/2026, 12:00". @param {number} ms */
function londonWallClock(ms) {
    return new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Europe/London', dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23',
    }).format(new Date(ms));
}

describe('the London clock — an hour wrong twice a year', () => {
    test('12:00 is 12:00 as a person in London reads it, in both halves of the year', () => {
        assert.equal(londonWallClock(clock.londonTimestamp('2026-08-18', 12)), '18/08/2026, 12:00');
        assert.equal(londonWallClock(clock.londonTimestamp('2026-12-22', 12)), '22/12/2026, 12:00');
    });

    test('it is a DIFFERENT instant in BST than in GMT — at noon, on the transition Sundays, and at midnight', () => {
        // The wall-clock assertion passes even for a build that ignores timezones, because a naive UTC
        // implementation also reads "12:00" in winter. The absolute instant is what catches it.
        for (const [date, hour, iso, label] of [
            ['2026-08-18', 12, '2026-08-18T11:00:00.000Z', 'and it is a DIFFERENT instant in BST than in GMT'],
            ['2026-12-22', 12, '2026-12-22T12:00:00.000Z', 'and it is a DIFFERENT instant in BST than in GMT'],
            ['2026-03-29', 12, '2026-03-29T11:00:00.000Z', 'noon on the transition SUNDAYS themselves resolves cleanly'],
            ['2026-10-25', 12, '2026-10-25T12:00:00.000Z', 'noon on the transition SUNDAYS themselves resolves cleanly'],
            ['2026-12-05', 0, '2026-12-05T00:00:00.000Z', 'midnight is correct in both halves'],
            ['2026-07-10', 0, '2026-07-09T23:00:00.000Z', 'midnight is correct in both halves'],
        ]) assert.equal(new Date(clock.londonTimestamp(String(date), Number(hour))).toISOString(), iso, `${label}: ${date} ${hour}:00`);
    });

    test('a week apart, either side of a change, each date takes its own offset', () => {
        // Spring 2026: the clocks went forward on 29 March, between these two Tuesdays. An offset worked out
        // once and reused for both — the obvious optimisation — puts one of them an hour out.
        assert.equal(new Date(clock.londonTimestamp('2026-03-24', 12)).toISOString(), '2026-03-24T12:00:00.000Z', 'GMT side');
        assert.equal(new Date(clock.londonTimestamp('2026-03-31', 12)).toISOString(), '2026-03-31T11:00:00.000Z', 'BST side');
        // Autumn 2026: back on 25 October.
        assert.equal(new Date(clock.londonTimestamp('2026-10-20', 12)).toISOString(), '2026-10-20T11:00:00.000Z', 'BST side');
        assert.equal(new Date(clock.londonTimestamp('2026-10-27', 12)).toISOString(), '2026-10-27T12:00:00.000Z', 'GMT side');
    });

    test('the offset helper reports the real GMT/BST values, not a guess', () => {
        assert.equal(clock.londonOffsetMinutes(Date.UTC(2026, 0, 15, 12)), 0,  'January is GMT');
        assert.equal(clock.londonOffsetMinutes(Date.UTC(2026, 6, 15, 12)), 60, 'July is BST');
    });

    test('the two-pass solve is load-bearing at the hours a caller may add', () => {
        // For 00:00 and 12:00 a single pass is already right everywhere. The guard is for the next hour somebody
        // adds: 01:00 on spring-forward does not exist (01:00 → 02:00), and one pass lands an hour EARLIER, in
        // the previous local hour, while two resolve forward to 02:00 BST, which is what a reader expects.
        assert.equal(new Date(clock.londonTimestamp('2026-03-29', 1)).toISOString(), '2026-03-29T01:00:00.000Z');
        assert.equal(londonWallClock(clock.londonTimestamp('2026-03-29', 1)), '29/03/2026, 02:00',
            'a gap time resolves FORWARD, not backwards into the previous day');
        // The autumn overlap (01:00 happens twice) resolves to the second, GMT occurrence.
        assert.equal(new Date(clock.londonTimestamp('2026-10-25', 1)).toISOString(), '2026-10-25T01:00:00.000Z');
    });

    test('londonIsoDate names the LONDON day, not the UTC one', () => {
        // 23:30Z on 4 July is already 5 July in London.
        assert.equal(clock.londonIsoDate(Date.parse('2026-07-04T23:30:00Z')), '2026-07-05');
        assert.equal(clock.londonIsoDate(Date.parse('2026-01-04T23:30:00Z')), '2026-01-04');
    });

    test('the calendar helpers: a real date, its weekday, and days added across a month and a clock change', () => {
        assert.equal(clock.isValidIsoDate('2026-02-29'), false, '2026 is not a leap year');
        assert.equal(clock.isValidIsoDate('2028-02-29'), true);
        assert.equal(clock.isoDayOfWeek('2026-12-06'), 0, '6 December 2026 is a Sunday');
        assert.equal(clock.addDays('2026-03-28', 2), '2026-03-30', 'across the spring change, still whole days');
        assert.equal(clock.addDays('2026-12-31', 1), '2027-01-01');
    });
});

describe('the module holds its shape', () => {
    test('london-clock.js requires nothing', () => {
        // Not a style rule: it is what keeps this suite in the lane that runs on every branch.
        const requires = [...CODE.matchAll(/\brequire\s*\(/g)];
        assert.deepEqual(requires.map(m => m[0]), [],
            'london-clock.js has gained a require, so the London clock would only be checked in the Functions '
            + 'deploy workflow — after a merge, not before one. Inline what you need, or put the new code in '
            + 'the module that needs it.');
        assert.doesNotMatch(CODE, /^\s*import\s/m, 'london-clock.js is CommonJS and imports nothing');
    });

    test('london-clock.js names no hour of its own — a policy hour stays with its feature', () => {
        for (const name of ['DEADLINE_HOUR_LONDON', 'SCHEDULER_HOUR_LONDON', 'londonNoonTimestamp',
            'londonMidnightTimestamp', 'lastSchedulerRun']) {
            assert.doesNotMatch(CODE, new RegExp(`\\b${name}\\b`),
                `${name} has moved into london-clock.js. It is a choice this depot made — a deadline, a `
                + 'retention boundary, a cron hour — not a fact about the timezone.');
        }
    });

    // ── Guard the guard ────────────────────────────────────────────────────────────────────────
    // Every scan above passes if the extractor reads an empty file, and two are doesNotMatch, the direction
    // that fails open. This pins the machinery to text that IS there.
    test('the source under test is really the module, and every export is checked here', () => {
        assert.ok(SRC.length > 2000, `london-clock.js read as ${SRC.length} chars — wrong path?`);
        assert.match(CODE, /function londonOffsetMinutes/, 'the clock is not in the file being scanned');
        assert.match(CODE, /\bmodule\.exports\b/, 'no export block — the require-scan would pass on anything');
        assert.deepEqual(Object.keys(clock).sort(), [...EXPORTED].sort(),
            'london-clock.js exports a name this suite does not know about — test it here, or nothing guards it.');
    });
});
