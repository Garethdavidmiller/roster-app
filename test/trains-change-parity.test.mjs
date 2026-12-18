// @lane unit
/**
 * trains-change-parity.test.mjs — THE RAILWAY DAY HAS ONE START (an outside audit of v29.65, 17 Dec 2026).
 * Run: node scripts/run-tests.mjs test/trains-change-parity.test.mjs   (part of `test:unit`)
 *
 * The railway day starts at 03:00 (`RAILWAY_DAY_START_HOUR`, trains-change.js), and the after-midnight trains are filed
 * under the day before. The audit found seven places that asked that question with their own `< 3`, `>= 3`, `'03:00'`
 * or `'02:59'`: each was right, and each would have stayed behind, silently, the day the hour moved — a train at 02:30
 * filed under one day by one card and the next by another. Every Trains module now asks trains-change.js
 * (`inSmallHours`, `smallHoursNow`, `RAILWAY_DAY_START`, `RAILWAY_DAY_LAST`), and this refuses a hand-written copy.
 *
 * What is refused: an hour compared with a literal 3 (`getHours() < 3`, `slice(0, 2)) < 3`, `>= 3`), and the two
 * clock strings. A `3` that is not an hour — the three trains an answer lists (`JOURNEY_TRAINS`) — is not an hour
 * compared, so it is not caught; the teeth check below holds both directions.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { ROOT, read, refusedUses, teethProblems } from './lib/source-scan.mjs';
import { RAILWAY_DAY_START_HOUR, RAILWAY_DAY_START, RAILWAY_DAY_LAST, inSmallHours, smallHoursNow } from '../trains-change.js';

/** Code without its comments: prose may say "03:00", and does. @param {string} file */
const code = (file) => read(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');

const HOUR_AGAINST_3 = /(?:getHours\(\)|slice\(0,\s*2\)\))\s*(?:<|>=|<=|>)\s*3\b/;
const CLOCK = /['"`]0(?:3:00|2:59)['"`]/;

const REFUSALS = [
    { re: HOUR_AGAINST_3, label: 'an hour compared with its own 3' },
    { re: CLOCK, label: 'the railway day\'s first or last minute written out' },
];

/** Every Trains module, from the directory: a new one is covered the day it lands. */
const trainsModules = () => readdirSync(ROOT).filter(f => /^trains-.*\.js$/.test(f) && f !== 'trains-data.js');

test('no Trains module decides the railway day with its own hour', () => {
    const files = trainsModules();
    assert.ok(files.length > 10, `premise: the Trains modules are found (${files.length})`);
    const { found, stale } = refusedUses({ files, code, refusals: REFUSALS });
    assert.deepEqual(found.map(f => `${f.file}: ${f.label} — ${f.matches.join(', ')}`), [],
        'ask trains-change.js (inSmallHours, smallHoursNow, RAILWAY_DAY_START, RAILWAY_DAY_LAST) instead');
    assert.deepEqual(stale, []);
});

test('the patterns still catch every shipped form, and leave the other 3s alone', () => {
    assert.deepEqual(teethProblems(HOUR_AGAINST_3, {
        caught: ['now.getHours() < 3', 'Number(time.slice(0, 2)) >= 3', 'Number(j.at.slice(0,2)) < 3'],
        passed: ['const JOURNEY_TRAINS = 3;', 'list.length < 3', 'now.getHours() < RAILWAY_DAY_START_HOUR'],
    }), []);
    assert.deepEqual(teethProblems(CLOCK, { caught: ["'03:00'", "'02:59'"], passed: ["'13:00'", "'03:01'"] }), []);
});

test('the helpers answer from the one hour', () => {
    assert.equal(RAILWAY_DAY_START, `0${RAILWAY_DAY_START_HOUR}:00`);
    assert.equal(RAILWAY_DAY_LAST, `0${RAILWAY_DAY_START_HOUR - 1}:59`);
    assert.equal(inSmallHours('00:00'), true);
    assert.equal(inSmallHours(RAILWAY_DAY_LAST), true, 'the last minute of the railway day is still the small hours');
    assert.equal(inSmallHours(RAILWAY_DAY_START), false, 'its first minute is not');
    assert.equal(inSmallHours('23:59'), false);
    assert.equal(smallHoursNow(new Date(2026, 11, 18, 2, 59)), true);
    assert.equal(smallHoursNow(new Date(2026, 11, 18, 3, 0)), false);
});
