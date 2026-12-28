// @ts-check
// @lane unit
/**
 * admin-undo.test.mjs — what an Undo puts back, when there is none to offer, and what it says (admin-undo.js).
 * The presses, the checked commit and the days on screen are e2e/admin-undo.spec.js.
 */
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { quietFirebase } from './lib/fake-session.mjs';

quietFirebase(mock);
mock.module('../admin-override-store.js', { namedExports: { commitChecked: async () => ({}), landWrite: async () => {}, DELETE_REFUSED: 'changed-elsewhere' } });
const { undoPlan, undoneWords, undoFailure } = await import('../admin-undo.js');

const rec = (/** @type {string} */ date, type = 'annual_leave', value = 'AL', /** @type {any} */ more = {}) =>
    ({ id: `m_${date}`, memberName: 'G. Miller', date, type, value, source: 'manual', createdAt: new Date(2027, 0, 1), ...more });
const plan = (/** @type {any} */ landed, mayImport = false) => /** @type {any} */ (undoPlan(landed, mayImport));

test('a day that held nothing is cleared; a day that held a change gets that change back, whole', () => {
    const was = rec('2027-01-12', 'annual_leave', 'AL', { replacedType: 'shift', leaveYear: 2026 });
    const p = plan({ written: [rec('2027-01-13', 'sick', 'SICK'), rec('2027-01-12', 'shift', '07:00-15:00')], before: (/** @type {any} */ _m, /** @type {string} */ d) => (d === was.date ? was : undefined) });
    assert.deepEqual(p.days.map((/** @type {any} */ d) => [d.date, d.was, d.now.type]), [['2027-01-12', was, 'shift'], ['2027-01-13', null, 'sick']]);
});

test('a roster PDF\'s entry under a hand change is not written back: it was never deleted, and shows again by itself', () => {
    const pdf = rec('2027-01-12', 'shift', '10:00-18:00', { id: 'pdf', source: 'roster_import' });
    assert.equal(plan({ written: [rec('2027-01-12')], before: () => pdf }).days[0].was, null);
});

test('a deleted roster PDF entry can be put back by the admin alone, so nobody else is offered an Undo', () => {
    const removed = [rec('2027-01-12'), rec('2027-01-13', 'shift', '10:00-18:00', { source: 'roster_import' })];
    assert.equal(plan({ removed }), null, 'and never one that restores only the other day');
    assert.equal(plan({ removed }, true).days.length, 2);
});

test('of several copies of one deleted day, the one on screen goes back', () => {
    const old = rec('2027-01-12', 'sick', 'SICK', { id: 'old', createdAt: new Date(2026, 0, 1) }), top = rec('2027-01-12');
    for (const removed of [[old, top], [top, old]]) assert.deepEqual(plan({ removed }).days.map((/** @type {any} */ d) => d.was.id), [top.id]);
});

test('no Undo where the server would refuse the old record, where a deleted day is unknown, or for more than one commit holds', () => {
    for (const was of [rec('2027-01-12', 'swap', '07:00-15:00'), rec('2027-01-12', 'shift', '25:00-26:00'), rec('2027-01-12', 'other', 'NONSENSE')]) {
        assert.equal(plan({ written: [rec('2027-01-12')], before: () => was }), null, `${was.type} ${was.value}`);
    }
    assert.equal(plan({ removed: ['an-id-alone'] }), null);
    assert.equal(plan({}), null);
    const many = (/** @type {number} */ n) => plan({ removed: Array.from({ length: n }, (_, i) => rec(`d${String(i).padStart(4, '0')}`)) });
    assert.equal(many(400).days.length, 400);
    assert.equal(many(401), null);
});

test('one day is said by what it shows again; several by how many, each in the list, with its person where there are two', () => {
    const one = plan({ removed: [rec('2027-01-12')] });
    assert.match(undoneWords(one, () => 'RD', () => 'AL').said, /^✓ Undone: 12 January 2027 shows Annual Leave again for G\. Miller$/);
    const two = plan({ removed: [rec('2027-01-12'), { ...rec('2027-01-13'), memberName: 'A. Example' }] });
    const { said, lines } = undoneWords(two, () => 'RD', () => 'AL');
    assert.equal(said, '✓ Undone: 2 days put back');
    assert.match(lines[1], /^A\. Example, 13 January 2027 — .*Annual Leave$/);
});

test('a refusal is final; no signal, or an answer that never came, keeps the button', () => {
    assert.deepEqual(undoFailure({ code: 'changed-elsewhere', line: 'Changed.' }), { line: '⚠ Changed.', again: false });
    for (const err of [{ code: 'unavailable' }, { code: 'deadline-exceeded' }]) {
        const { line, again } = undoFailure(err);
        assert.ok(again);
        assert.doesNotMatch(line, /nothing was undone/, 'the lost answer may have been yes');
    }
});
