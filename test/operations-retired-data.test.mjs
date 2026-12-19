// @ts-check
// @lane hygiene
/**
 * operations-retired-data.test.mjs — the TEMPORARY Retired data card's walk, order, batching and words
 * (operations-retired-data.js). Goes with the card once it has run. The browser wiring is e2e/operations.spec.js.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    planOvertimeDeletion, inBatches, deleteInBatches, describeFound, confirmMessage, checkFailure, describeRun,
    BATCH_SIZE, OVERTIME_ROOT,
} from '../operations-retired-data.js';

/** A stored tree, as collection path → ids. Two weeks; the first has two answers, one with two revisions. */
const TREE = {
    [OVERTIME_ROOT]: ['2026-09-05', '2026-09-12'],
    [`${OVERTIME_ROOT}/2026-09-05/submissions`]: ['A. Member', 'B. Member'],
    [`${OVERTIME_ROOT}/2026-09-05/submissions/A. Member/revisions`]: ['000001', '000002'],
    [`${OVERTIME_ROOT}/2026-09-05/submissions/B. Member/revisions`]: ['000001'],
    [`${OVERTIME_ROOT}/2026-09-05/participants`]: ['A. Member', 'B. Member', 'C. Member'],
    [`${OVERTIME_ROOT}/2026-09-12/participants`]: ['A. Member'],
};
/** @param {Record<string, string[]>} tree */
const lister = (tree) => async (/** @type {string} */ path) => tree[path] ?? [];

test('the walk finds every level and orders the deletes bottom-up: revisions, the answer, participants, the week LAST', async () => {
    const { weeks, paths } = await planOvertimeDeletion(lister(TREE));
    assert.equal(weeks, 2);
    const W = `${OVERTIME_ROOT}/2026-09-05`;
    assert.deepEqual(paths, [
        `${W}/submissions/A. Member/revisions/000001`, `${W}/submissions/A. Member/revisions/000002`, `${W}/submissions/A. Member`,
        `${W}/submissions/B. Member/revisions/000001`, `${W}/submissions/B. Member`,
        `${W}/participants/A. Member`, `${W}/participants/B. Member`, `${W}/participants/C. Member`,
        W,
        `${OVERTIME_ROOT}/2026-09-12/participants/A. Member`, `${OVERTIME_ROOT}/2026-09-12`,
    ]);
    // Every document comes before the document it sits under — Firestore does not cascade.
    for (const [i, p] of paths.entries()) {
        const parentDoc = p.split('/').slice(0, -2).join('/');
        if (parentDoc) assert.ok(paths.indexOf(parentDoc) > i, `${p} must be deleted before ${parentDoc}`);
    }
});

test('nothing stored: no weeks, nothing to delete', async () => {
    assert.deepEqual(await planOvertimeDeletion(lister({})), { weeks: 0, paths: [] });
});

test('deletes go in batches of 400, in order', () => {
    assert.equal(BATCH_SIZE, 400);
    const paths = Array.from({ length: 1001 }, (_, i) => `p${i}`);
    const batches = inBatches(paths);
    assert.deepEqual(batches.map(b => b.length), [400, 400, 201]);
    assert.deepEqual(batches.flat(), paths);
    assert.ok(batches.every(b => b.length <= 500), 'Firestore refuses a batch of more than 500 writes');
});

test('a run commits every batch and reports what it deleted', async () => {
    const paths = Array.from({ length: 900 }, (_, i) => `p${i}`);
    /** @type {string[][]} */ const committed = [];
    const r = await deleteInBatches(paths, async (b) => { committed.push(b); });
    assert.deepEqual(r, { deleted: 900, left: 0, error: null });
    assert.deepEqual(committed.flat(), paths);
});

test('a run STOPS at the first batch that fails, so nothing under a week is left after the week goes', async () => {
    const paths = Array.from({ length: 900 }, (_, i) => `p${i}`);
    let calls = 0;
    const boom = new Error('unavailable');
    const r = await deleteInBatches(paths, async () => { calls++; if (calls === 2) throw boom; });
    assert.equal(calls, 2, 'a batch after the failed one was still sent');
    assert.deepEqual(r, { deleted: 400, left: 500, error: boom });
});

test('what a check says', () => {
    assert.deepEqual(describeFound({ weeks: 0, records: 0, origins: false }), { lines: ['Nothing is left to delete.'], canDelete: false });
    const both = describeFound({ weeks: 2, records: 11, origins: true });
    assert.equal(both.canDelete, true);
    assert.deepEqual(both.lines, [
        '2 weeks of Overtime answers are stored: 11 records in all — who was asked, each answer and its history.',
        'The old count of which address staff used is still stored.',
        'Nothing has been deleted yet.',
    ]);
    assert.match(describeFound({ weeks: 1, records: 1, origins: false }).lines[0], /^1 week of Overtime answers is stored: 1 record in all/);
    assert.deepEqual(describeFound({ weeks: 0, records: 0, origins: true }).lines,
        ['The old count of which address staff used is still stored.', 'Nothing has been deleted yet.']);
});

test('the confirm names what goes and that it cannot be undone', () => {
    assert.equal(confirmMessage({ weeks: 2, records: 11, origins: true }),
        'This deletes 2 weeks of Overtime answers (11 records) and the old count of which address staff used. It can’t be undone.');
    assert.equal(confirmMessage({ weeks: 1, records: 3, origins: false }), 'This deletes 1 week of Overtime answers (3 records). It can’t be undone.');
    assert.equal(confirmMessage({ weeks: 0, records: 0, origins: true }), 'This deletes the old count of which address staff used. It can’t be undone.');
});

test('a check that could not count says why, and that nothing was deleted', () => {
    assert.match(checkFailure({ code: 'permission-denied' }), /refused.*may not be live yet/);
    assert.match(checkFailure(new Error('x')), /Nothing was deleted\.$/);
});

test('a run is called done only for what was deleted', () => {
    assert.deepEqual(describeRun({ deleted: 11, left: 0, error: null }, { origins: true, originsDeleted: true }), {
        ok: true, lines: ['Deleted 11 Overtime records.', 'Deleted the old count of which address staff used.'] });
    const stopped = describeRun({ deleted: 400, left: 500, error: new Error('x') }, { origins: true, originsDeleted: false });
    assert.equal(stopped.ok, false);
    assert.deepEqual(stopped.lines, ['Deleted 400 Overtime records.',
        'Couldn’t delete 500 Overtime records or the old address count — check your connection. Check again, then delete what is left: running it again is safe.']);
    const originsOnly = describeRun({ deleted: 0, left: 0, error: null }, { origins: true, originsDeleted: false });
    assert.equal(originsOnly.ok, false, 'an origins delete that failed was reported as done');
    assert.doesNotMatch(originsOnly.lines.join(' '), /Deleted/);
});

test('the wording is calm UK English: no exclamation marks', () => {
    const all = [describeFound({ weeks: 2, records: 11, origins: true }).lines, confirmMessage({ weeks: 2, records: 11, origins: true }),
        checkFailure({}), describeRun({ deleted: 1, left: 1, error: 1 }, { origins: true, originsDeleted: false }).lines].flat().join(' ');
    assert.doesNotMatch(all, /!/);
});
