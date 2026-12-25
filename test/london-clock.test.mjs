// @lane hygiene
/**
 * london-clock.test.mjs — functions/london-clock.js: the London day of an instant, and ISO dates.
 * Run with: node scripts/run-tests.mjs test/london-clock.test.mjs   (no mocks; part of test:hygiene)
 *
 * ── WHY THE DAYLIGHT-SAVING CASES ARE HERE ─────────────────────────────────────────────────────
 *
 * The roster import (`isValidIsoDate`, `addDays`, `isoDayOfWeek`) and the pay reminder (`londonIsoDate`, index.js) use
 * this clock, and an hour wrong on some nights of the year is the failure nothing else would see. The instant of a
 * London hour (`londonTimestamp`), which only the archived Overtime page needed, went on 25 December 2026 with its tests.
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
const EXPORTED = ['londonIsoDate', 'isValidIsoDate', 'isoDayOfWeek', 'addDays'];

describe('the London clock — an hour wrong twice a year', () => {
    // THE MINUTE EITHER SIDE OF LONDON'S MIDNIGHT, ROUND EACH CHANGE, IN TWO YEARS. The clocks change at 01:00 UTC on the
    // last Sunday of March and of October: 29 March and 25 October 2026, 28 March and 31 October 2027. A date read by a
    // fixed offset, or by a table of one year's two dates, is wrong for an hour a night on one side of a change.
    test('the day turns at LONDON’S midnight, on both sides of every change', () => {
        for (const [lastMinute, firstMinute, day] of [
            ['2026-03-28T23:59:59Z', '2026-03-29T00:00:00Z', '2026-03-29'],   // still GMT the night the clocks go forward
            ['2026-03-29T22:59:59Z', '2026-03-29T23:00:00Z', '2026-03-30'],   // and BST the next
            ['2026-10-24T22:59:59Z', '2026-10-24T23:00:00Z', '2026-10-25'],   // still BST the night they go back
            ['2026-10-25T23:59:59Z', '2026-10-26T00:00:00Z', '2026-10-26'],   // and GMT the next
            ['2027-03-27T23:59:59Z', '2027-03-28T00:00:00Z', '2027-03-28'],
            ['2027-03-28T22:59:59Z', '2027-03-28T23:00:00Z', '2027-03-29'],
            ['2027-10-30T22:59:59Z', '2027-10-30T23:00:00Z', '2027-10-31'],
            ['2027-10-31T23:59:59Z', '2027-11-01T00:00:00Z', '2027-11-01'],
        ]) {
            assert.equal(clock.londonIsoDate(Date.parse(firstMinute)), day, `${firstMinute}: ${day} has begun in London`);
            assert.equal(clock.londonIsoDate(Date.parse(lastMinute)), clock.addDays(day, -1), `${lastMinute}: ${day} has not`);
        }
    });

    test('the hour that happens twice is one day both times', () => {
        // 25 October 2026: 01:30 is read off the clock twice, first in BST and then in GMT.
        for (const iso of ['2026-10-25T00:30:00Z', '2026-10-25T01:30:00Z']) assert.equal(clock.londonIsoDate(Date.parse(iso)), '2026-10-25', iso);
    });

    test('londonIsoDate names the LONDON day, not the UTC one', () => {
        // 23:30Z on 4 July is already 5 July in London.
        assert.equal(clock.londonIsoDate(Date.parse('2026-07-04T23:30:00Z')), '2026-07-05');
        assert.equal(clock.londonIsoDate(Date.parse('2026-01-04T23:30:00Z')), '2026-01-04');
    });

    test('the calendar helpers: a real date, its weekday, and days added across a month and a clock change', () => {
        assert.equal(clock.isValidIsoDate('2026-02-29'), false, '2026 is not a leap year');
        assert.equal(clock.isValidIsoDate('2028-02-29'), true);
        // THE SHAPE, and a day its month does not have (test audit, 22 Dec 2026): only the two leap days were asked, so
        // the pattern could lose its anchors, or go altogether, with this file passing — and "2026-2-9", which the
        // roster import would then take for a date, sorts and compares as text nowhere near 9 February.
        for (const bad of ['2026-2-9', '26-02-09', '2026-02-09T00:00', ' 2026-02-09', '2026-02-09 ', '2026/02/09', '09-02-2026',
            '2026-13-01', '2026-00-10', '2026-02-30', '2026-04-31', '2026-02-00', '', null, undefined, 20260209, new Date(2026, 1, 9)]) {
            assert.equal(clock.isValidIsoDate(bad), false, `${JSON.stringify(bad)} was taken for a date`);
        }
        assert.equal(clock.isValidIsoDate('2026-02-09'), true);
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
        // Any name that says one, not the five Overtime used: those left the repository with it, so a list of them could not fail.
        assert.deepEqual(CODE.match(/\w*(?:_HOUR|HOUR_|noon|midnight|deadline|retention|schedul|cutoff)\w*/gi) ?? [], [],
            'a policy hour has moved into london-clock.js. It is a choice this depot made — a deadline, a '
            + 'retention boundary, a cron hour — not a fact about the timezone.');
    });

    // ── Guard the guard ────────────────────────────────────────────────────────────────────────
    // Every scan above passes if the extractor reads an empty file, and two are doesNotMatch, the direction
    // that fails open. This pins the machinery to text that IS there.
    test('the source under test is really the module, and every export is checked here', () => {
        assert.ok(SRC.length > 1500, `london-clock.js read as ${SRC.length} chars — wrong path?`);
        assert.match(CODE, /function londonIsoDate/, 'the clock is not in the file being scanned');
        assert.match(CODE, /\bmodule\.exports\b/, 'no export block — the require-scan would pass on anything');
        assert.deepEqual(Object.keys(clock).sort(), [...EXPORTED].sort(),
            'london-clock.js exports a name this suite does not know about — test it here, or nothing guards it.');
    });
});
