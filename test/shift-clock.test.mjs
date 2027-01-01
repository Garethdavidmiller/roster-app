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
import { readFileSync } from 'node:fs';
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
    drift: Date.now() - (performance.timeOrigin + performance.now()),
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
    assert.ok(Math.abs(got.drift) < 1000, `the process's start moves with it (sw-register.js asks it when a load began): ${got.drift} ms apart`);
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

test('without TEST_NOW it changes nothing: the real Date, the real clock', () => {
    const r = runShifted(undefined, 'console.log(JSON.stringify({ name: Date.name, '
        + 'drift: Math.abs(Date.now() - (performance.timeOrigin + performance.now())), called: typeof Date() }))');
    assert.equal(r.status, 0, r.err);
    const got = JSON.parse(r.out);
    assert.equal(got.name, 'Date', 'the global is the engine\'s own Date');
    assert.ok(got.drift < 1000, `Date.now() is the real clock (${got.drift} ms off)`);
    assert.equal(got.called, 'string');
});

test('a TEST_NOW that is not a date stops the run, rather than testing at the real date', () => {
    // Empty is what a workflow hands on when the step that worked the date out left no answer.
    for (const now of ['next Tuesday-ish', '']) {
        const r = runShifted(now, 'console.log("ran")');
        assert.notEqual(r.status, 0, `"${now}"`);
        assert.doesNotMatch(r.out, /ran/);
        assert.ok(r.err.includes(`shift-clock: TEST_NOW is not a date: ${now}`), r.err);
    }
});

test('every test step of the weekly run loads the moved clock AND is given its date: without the date it would run at today\'s, and pass', () => {
    const steps = readFileSync(new URL('.github/workflows/date-ahead.yml', REPO_ROOT_URL), 'utf8').split(/^ +- (?=name:|uses:|run:)/m)
        .filter(step => /^ *run: npm (test|run test)/m.test(step));
    assert.equal(steps.length, 3, 'the unit and hygiene step, the Functions one, and the phone pages');
    for (const step of steps) {
        assert.match(step, /^ +TEST_NOW: \$\{\{ steps\.date\.outputs\.now \}\}$/m, step.split('\n')[0]);
        assert.match(step, /^ +NODE_OPTIONS: --import \$\{\{ github\.workspace \}\}\/scripts\/shift-clock\.mjs$/m, step.split('\n')[0]);
    }
});

// A PAGE'S CLOCK IS ITS OWN: the fixture sends it `moveClock`, as source, so a name it borrowed from this module would throw there, and a
// page left on today's date would pass (1 Jan 2027).
test('the same move reaches a browser page: sent as source it works alone, and the browser fixture sends it', () => {
    const r = runShifted(undefined, `const { moveClock, clockDelta } = await import(${JSON.stringify(SHIFT)});
        const moved = (await import('node:vm')).runInNewContext('(' + moveClock + ')(86400000 * 400); [Date.now(), new Date().getTime(), typeof Date(), new Date(0).getTime()]', { performance: { timeOrigin: 0 } });
        console.log(JSON.stringify({ clockDelta, now: Date.now(), moved }));`);
    assert.equal(r.status, 0, r.err);
    const { clockDelta, now, moved } = JSON.parse(r.out);
    assert.equal(clockDelta, 0, 'without TEST_NOW nothing moves');
    for (const at of moved.slice(0, 2)) assert.ok(Math.abs(at - now - 86400000 * 400) < 5000, String(at - now));
    assert.deepEqual(moved.slice(2), ['string', 0]);
    assert.match(readFileSync(new URL('e2e/fixtures.js', REPO_ROOT_URL), 'utf8'), /if \(clockDelta\) await page\.context\(\)\.addInitScript\(moveClock, clockDelta\);/);
});
