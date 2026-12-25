// @lane unit
// shift-clock.test.mjs — scripts/shift-clock.mjs, tested by RUNNING Node under it.
//
// date-ahead.yml runs the unit and Functions tests every week with the clock moved to a later date, and
// a green run there is only worth anything if the move really happened, everywhere the code asks the
// time. `Date()` called without `new` used to THROW under it ("Class constructor ShiftedDate cannot be
// invoked without 'new'"), so any code using it failed for a reason that had nothing to do with dates.
// Each case spawns a fresh `node --import ./scripts/shift-clock.mjs` with its own TEST_NOW, so the
// result does not depend on whether THIS process was started under a shifted clock too.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);
const SHIFT = fileURLToPath(new URL('./scripts/shift-clock.mjs', REPO_ROOT_URL));

/**
 * Run `code` in a child Node under the shifted clock; return its exit and output. The parent's
 * NODE_OPTIONS (which may already import the shift) is left out, so only this TEST_NOW applies.
 * The child runs in UTC: the probe reads the LOCAL year and day, and at 10:00Z a zone fourteen hours
 * ahead (the Line Islands) is already on the next day, where "Tue Mar 04" failed (test audit, 22 Dec 2026).
 * @param {string|undefined} testNow @param {string} code
 */
function runShifted(testNow, code) {
    const env = { ...process.env, TZ: 'UTC' };
    delete env.NODE_OPTIONS;
    delete env.TEST_NOW;
    if (testNow !== undefined) env.TEST_NOW = testNow;
    const r = spawnSync(process.execPath, ['--import', SHIFT, '--input-type=module', '-e', code], { encoding: 'utf8', env });
    return { status: r.status, out: r.stdout, err: r.stderr };
}

const PROBE = `
const now = new Date();
console.log(JSON.stringify({
    year: now.getFullYear(),
    nowMs: Date.now(),
    called: Date(),
    calledType: typeof Date(),
    epoch: new Date(0).toISOString(),
    explicit: new Date('2020-05-06T07:08:09Z').toISOString(),
    utc: Date.UTC(2020, 0, 1),
    parsed: Date.parse('2020-01-01T00:00:00Z'),
    isDate: now instanceof Date,
    epochIsDate: new Date(0) instanceof Date,
    tag: Object.prototype.toString.call(now),
    protoShared: Object.getPrototypeOf(now) === Date.prototype,
    iso: now.toISOString(),
}));`;

test('TEST_NOW moves new Date(), Date.now() and Date() — and nothing built from an explicit value', () => {
    const r = runShifted('2031-03-04T10:00:00Z', PROBE);
    assert.equal(r.status, 0, r.err);
    const got = JSON.parse(r.out);
    assert.equal(got.year, 2031);
    const target = Date.UTC(2031, 2, 4, 10);
    assert.ok(got.nowMs >= target && got.nowMs < target + 60_000, `Date.now() is TEST_NOW, still ticking: ${got.nowMs}`);
    assert.equal(got.calledType, 'string', 'Date() without `new` returns a string, as the real one does');
    assert.match(got.called, /^Tue Mar 04 2031 /, got.called);
    assert.match(got.iso, /^2031-03-04T10:0/);
    assert.equal(got.epoch, '1970-01-01T00:00:00.000Z', 'new Date(0) is untouched');
    assert.equal(got.explicit, '2020-05-06T07:08:09.000Z', 'a Date from a string is untouched');
    assert.equal(got.utc, Date.UTC(2020, 0, 1), 'statics pass through');
    assert.equal(got.parsed, Date.UTC(2020, 0, 1));
    assert.equal(got.isDate, true, 'instanceof Date still holds for a shifted now');
    assert.equal(got.epochIsDate, true, 'and for a Date built from a value');
    assert.equal(got.tag, '[object Date]');
    assert.equal(got.protoShared, true, 'Date.prototype is the prototype of what new Date() builds');
});

test('without TEST_NOW it changes nothing; with it, the time the process started moves too', () => {
    const drift = 'console.log(JSON.stringify({ name: Date.name, '
        + 'drift: Math.abs(Date.now() - (performance.timeOrigin + performance.now())), called: typeof Date() }))';
    // sw-register.js asks whether a saved time is near this load's start: one moved and not the other is months out.
    for (const testNow of [undefined, '2031-03-04T10:00:00Z']) {
        const r = runShifted(testNow, drift);
        assert.equal(r.status, 0, r.err);
        const got = JSON.parse(r.out);
        if (!testNow) assert.equal(got.name, 'Date', 'the global is the engine\'s own Date');
        assert.ok(got.drift < 1000, `Date.now() and the start of the process agree (${got.drift} ms off)`);
        assert.equal(got.called, 'string');
    }
});

test('a TEST_NOW that is not a date stops the run, rather than testing at the real date', () => {
    const r = runShifted('next Tuesday-ish', 'console.log("ran")');
    assert.notEqual(r.status, 0);
    assert.doesNotMatch(r.out, /ran/);
    assert.match(r.err, /shift-clock: TEST_NOW is not a date: next Tuesday-ish/);
});
