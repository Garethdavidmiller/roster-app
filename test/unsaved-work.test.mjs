// @lane unit
/**
 * unsaved-work.test.mjs — the page's registry of work that leaving would lose (unsaved-work.js).
 * Run: node scripts/run-tests.mjs test/unsaved-work.test.mjs   (part of `test:unit`)
 *
 * The cards that report into it are tested through their own pages (operations-app.test.mjs,
 * operations-accounts.test.mjs, and e2e/operations.spec.js for the drawer). This file holds the registry's own
 * three promises: a report is asked FRESH at every question, a part that reports again REPLACES itself, and a
 * report that throws counts as work held — "nothing to lose" is never the answer to a question that could not
 * be asked.
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { reportWork, workHeld, workAtRisk, _resetUnsavedWorkForTest } from '../unsaved-work.js';

beforeEach(() => _resetUnsavedWorkForTest());

test('nothing reported, nothing at risk', () => {
    assert.deepEqual(workHeld(), []);
    assert.equal(workAtRisk(), false);
});

test('a report is asked at every question, not once', () => {
    /** @type {import('../unsaved-work.js').WorkState|null} */
    let now = null;
    reportWork('the form', () => now);
    assert.equal(workAtRisk(), false, 'null is nothing held');
    now = 'failed';
    assert.deepEqual(workHeld(), [{ name: 'the form', state: 'failed' }]);
    now = null;
    assert.equal(workAtRisk(), false);
});

test('reporting again under the same name replaces, and the old unregister leaves the new report alone', () => {
    const offOld = reportWork('the sheet', () => 'editing');
    const offNew = reportWork('the sheet', () => 'saving');
    assert.deepEqual(workHeld(), [{ name: 'the sheet', state: 'saving' }], 'one part, its latest report');
    offOld();
    assert.deepEqual(workHeld(), [{ name: 'the sheet', state: 'saving' }], 'a stale unregister does not take the new one off');
    offNew();
    assert.deepEqual(workHeld(), []);
});

test('a report that throws is taken as holding work', (t) => {
    const logged = t.mock.method(console, 'error', () => {});
    reportWork('the broken card', () => { throw new Error('gone'); });
    reportWork('the quiet card', () => null);
    assert.deepEqual(workHeld(), [{ name: 'the broken card', state: 'editing' }]);
    assert.equal(workAtRisk(), true);
    assert.equal(logged.mock.callCount(), 2, 'and it says so in the console, once per question');
});
