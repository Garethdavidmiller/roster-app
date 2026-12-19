// @lane hygiene
/**
 * Tests for admin-save-receipt.js — what a save says it did.
 *
 * The receipt exists because a COUNT cannot answer the question a manager has after pressing Save
 * ("did I change the days I meant to?"), so the tests are about whether the list can be trusted to
 * answer it. Two ways it fails:
 *
 *   · IT LEAVES SOMETHING OUT — a removed day silently absent reads as a shorter change, not as a
 *     missing line. This is the direction that matters: the reader has no way to notice.
 *   · IT IS IN AN ORDER NOBODY CHECKS IN — a manager checks against their intention, and their
 *     intention was a run of dates. Any other order makes them do the sorting.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buildSaveReceipt } from '../admin-save-receipt.js';

const fmt = iso => iso.slice(8) + '/' + iso.slice(5, 7);
const describeEntry = e => (e.value ? `${e.type} ${e.value}` : e.type);
const build = (toSave, removed = []) => buildSaveReceipt({
    toSave, removed, memberName: 'G. Miller', formatDate: fmt, describe: describeEntry,
});

describe('nothing is left out', () => {
    test('every saved day gets a line', () => {
        const { lines } = build([
            { date: '2026-07-13', type: 'annual_leave', value: 'AL' },
            { date: '2026-07-14', type: 'annual_leave', value: 'AL' },
        ]);
        assert.equal(lines.length, 2);
    });

    test('a REMOVED day is named, not omitted', () => {
        // The whole point. An absence in a receipt is not readable as a change — it is readable as
        // the receipt being short, and the reader cannot tell which.
        const { lines } = build([], [{ date: '2026-07-15', value: '07:00-15:00' }]);
        assert.equal(lines.length, 1);
        assert.match(lines[0], /removed/);
    });

    test('saves and removals appear in ONE list', () => {
        const { lines } = build(
            [{ date: '2026-07-13', type: 'shift', value: '07:00-15:00' }],
            [{ date: '2026-07-14' }],
        );
        assert.equal(lines.length, 2, 'a save that both adds and removes must show both');
    });

    test('the headline counts both, and agrees with the list', () => {
        const { summary, lines } = build(
            [{ date: '2026-07-13', type: 'shift', value: '07:00-15:00' }],
            [{ date: '2026-07-14' }],
        );
        assert.match(summary, /2 changes saved for G\. Miller/);
        assert.equal(lines.length, 2, 'a headline that disagrees with its own list is worse than neither');
    });

    test('one change reads as one change', () => {
        const { summary } = build([{ date: '2026-07-13', type: 'sick', value: 'SICK' }]);
        assert.match(summary, /^1 change saved/, 'not "1 changes"');
    });
});

describe('the order a manager checks in', () => {
    test('lines are in DATE order regardless of the order they were staged', () => {
        const { lines } = build([
            { date: '2026-07-16', type: 'shift', value: 'c' },
            { date: '2026-07-13', type: 'shift', value: 'a' },
            { date: '2026-07-15', type: 'shift', value: 'b' },
        ]);
        assert.deepEqual(lines.map(l => l.slice(0, 2)), ['13', '15', '16']);
    });

    test('a removal sorts among the saves, not after them', () => {
        // Grouping by kind would make a manager reassemble the week in their head — the one thing
        // the receipt exists to save them.
        const { lines } = build(
            [{ date: '2026-07-13', type: 'shift', value: 'a' }, { date: '2026-07-15', type: 'shift', value: 'b' }],
            [{ date: '2026-07-14' }],
        );
        assert.match(lines[1], /^14.*removed/, 'the removed 14th belongs between the 13th and the 15th');
    });
});

describe('what a line says', () => {
    test('a day says what it now IS', () => {
        const { lines } = build([{ date: '2026-07-13', type: 'shift', value: '07:00-15:00' }]);
        assert.match(lines[0], /13\/07 — shift 07:00-15:00/);
    });

    test('a removed line does not repeat the old value', () => {
        // Naming what it used to be invites reading it as what it now is.
        const { lines } = build([], [{ date: '2026-07-15', value: '07:00-15:00' }]);
        assert.doesNotMatch(lines[0], /07:00/);
    });

    test('a removal the cache could not resolve is still counted and still named', () => {
        // The caller looks each deleted id up in the cache and can miss — a staged delete can
        // outlive a capped collection read that trimmed the row. Dropping it took the day off the
        // list AND out of the count, so a pure-deletion save could report "0 changes saved" over
        // documents that were genuinely deleted. The receipt may say it does not know WHICH day; it
        // may not say nothing happened.
        const { summary, lines } = build([], [null]);
        assert.match(summary, /^1 change saved/);
        assert.equal(lines.length, 1);
        assert.match(lines[0], /removed/);
    });

    test('an unresolved removal sorts LAST rather than throwing on a missing date', () => {
        const { lines } = build([{ date: '2026-07-13', type: 'shift', value: 'a' }], [null]);
        assert.equal(lines.length, 2);
        assert.match(lines[0], /^13/, 'the dated line comes first');
    });

    test('an empty save produces an empty list rather than a fabricated line', () => {
        const { lines, summary } = build([], []);
        assert.deepEqual(lines, []);
        assert.match(summary, /^0 changes/);
    });
});

describe('a day deliberately LEFT ALONE is part of the receipt (v23.88, external review)', () => {
    // Annual Leave on a rest day the leave card's range skips, or on Christmas Day or Boxing Day, is not
    // written at all. A save that silently dropped the staged row would be a silent decision — so the
    // day is named, and it is not counted as a change.
    const fmt = (/** @type {string} */ d) => `[${d}]`;
    const desc = () => 'Annual Leave';

    test('the skipped day is named, in date order with the rest', () => {
        const r = buildSaveReceipt({
            toSave: [{ date: '2026-06-17', type: 'annual_leave' }], removed: [],
            memberName: 'C. Reexample', formatDate: fmt, describe: desc, skipped: ['2026-06-13'],
        });
        assert.deepEqual(r.lines, ['[2026-06-13] — rest day — no leave needed, nothing to record', '[2026-06-17] — Annual Leave']);
    });

    test('it is NOT counted as a change — nothing was written', () => {
        const r = buildSaveReceipt({
            toSave: [{ date: '2026-06-17', type: 'annual_leave' }], removed: [],
            memberName: 'C. Reexample', formatDate: fmt, describe: desc, skipped: ['2026-06-13', '2026-06-14'],
        });
        assert.equal(r.summary, '1 change saved for C. Reexample');
    });

    test('when EVERY staged day was left alone the headline says so, never "0 changes saved"', () => {
        const r = buildSaveReceipt({
            toSave: [], removed: [], memberName: 'C. Reexample', formatDate: fmt, describe: desc,
            skipped: ['2026-06-13'],
        });
        assert.equal(r.summary, 'Nothing to record for C. Reexample');
        assert.deepEqual(r.lines, ['[2026-06-13] — rest day — no leave needed, nothing to record']);
    });

    test('omitting `skipped` leaves every existing receipt exactly as it was', () => {
        const args = { toSave: [{ date: '2026-06-17', type: 'annual_leave' }], removed: [],
            memberName: 'C. Reexample', formatDate: fmt, describe: desc };
        assert.deepEqual(buildSaveReceipt(args), buildSaveReceipt({ ...args, skipped: [] }));
    });
});

describe('Christmas Day and Boxing Day are named as themselves (v25.37)', () => {
    // From 2026 neither day is ever written by a booking: leave there is never counted, and a member
    // due at work already has it, shown from the roster. Calling either "rest day" would be wrong
    // for somebody who was rostered an early turn on it.
    const fmt = (/** @type {string} */ d) => `[${d}]`;
    const desc = () => 'Annual Leave';
    const receipt = (/** @type {string[]} */ skipped, /** @type {string[]} */ keptLeave = []) => buildSaveReceipt({
        toSave: [], removed: [], memberName: 'C. Reexample', formatDate: fmt, describe: desc, skipped, keptLeave,
    });

    test('a day left alone there says why: never counted, nothing to record', () => {
        assert.deepEqual(receipt(['2026-12-25', '2026-12-26']).lines, [
            '[2026-12-25] — Christmas Day, never counted: nothing to record',
            '[2026-12-26] — Boxing Day, never counted: nothing to record',
        ]);
    });

    test('leave already recorded there stays, and the line says it is never counted', () => {
        assert.deepEqual(receipt(['2026-12-26'], ['2026-12-26']).lines, [
            '[2026-12-26] — Boxing Day — the leave already recorded here stays, and is never counted (to remove it, select AL on this day again)',
        ]);
    });

    test('before 2026 the ordinary rest-day words are kept', () => {
        assert.deepEqual(receipt(['2025-12-25']).lines, ['[2025-12-25] — rest day — no leave needed, nothing to record']);
    });
});

// ── BEFORE → AFTER, IN THE WORDS THE PREVIEW AND THE RECEIPT SHARE (owner, 27 Nov 2026) ───────────────
test('dayWords and changeWords say a day the way a member reads it', async () => {
    const { dayWords, changeWords } = await import('../admin-save-receipt.js');
    assert.equal(dayWords('06:20-14:20'), '06:20–14:20');
    assert.equal(dayWords('RD'), 'Rest day');
    assert.equal(dayWords('OFF'), 'Rest day');
    assert.equal(dayWords('AL'), 'Annual Leave');
    assert.equal(dayWords('SICK'), 'Absent', 'never "sick" in staff copy');
    assert.equal(dayWords('RDW 09:00-17:00'), 'RDW 09:00–17:00');
    assert.equal(dayWords('TRG 09:00-17:00'), 'Training 09:00–17:00');
    assert.equal(changeWords('06:20-14:20', '14:30-22:30'), '06:20–14:20 → 14:30–22:30');
});

test('the receipt says a day\'s before → after where the preview had one, and its own words elsewhere', () => {
    const r = buildSaveReceipt({
        toSave: [{ date: '2026-12-01', type: 'shift', value: '14:30-22:30' }, { date: '2026-12-02', type: 'annual_leave', value: 'AL' }],
        removed: [], memberName: 'G. Miller', formatDate: fmt, describe: describeEntry,
        changes: new Map([['2026-12-01', '06:20–14:20 → 14:30–22:30']]),
    });
    assert.equal(r.lines[0], `${fmt('2026-12-01')} — 06:20–14:20 → 14:30–22:30`);
    assert.equal(r.lines[1], `${fmt('2026-12-02')} — ${describeEntry({ type: 'annual_leave', value: 'AL' })}`);
});
