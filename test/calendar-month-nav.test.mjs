// @lane unit
/**
 * calendar-month-nav.test.mjs — the two rules behind the Calendar's month controls (calendar-month-nav.js, out of
 * calendar-app.js on 1 Dec 2026): where Prev and Next stop, and which date the 📝 Admin button opens Admin on.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/calendar-month-nav.test.mjs   (part of test:unit)
 *
 * The DOM effects beside them (the buttons' `aria-disabled`, today's pulse, the announcement) are the Calendar's
 * browser specs'; what is pinned here is the decision each one reads.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';

installMemoryStorage();   // calendar-state.js reads the stored month at import

const { CONFIG } = await import('../roster-data.js');
const { monthAtBoundary, adminDateFor } = await import('../calendar-month-nav.js');

describe('monthAtBoundary — where Prev and Next stop', () => {
    test('January of the first year refuses Prev, December of the last refuses Next', () => {
        assert.deepEqual(monthAtBoundary(CONFIG.MIN_YEAR, 0), { atStart: true, atEnd: false });
        assert.deepEqual(monthAtBoundary(CONFIG.MAX_YEAR, 11), { atStart: false, atEnd: true });
    });

    test('every other month moves both ways — the month BESIDE a boundary included', () => {
        assert.deepEqual(monthAtBoundary(CONFIG.MIN_YEAR, 1), { atStart: false, atEnd: false });
        assert.deepEqual(monthAtBoundary(CONFIG.MAX_YEAR, 10), { atStart: false, atEnd: false });
    });

    test('the year alone decides nothing: December of the first year and January of the last are not ends', () => {
        const bounds = { MIN_YEAR: 2030, MAX_YEAR: 2031 };
        assert.deepEqual(monthAtBoundary(2030, 11, bounds), { atStart: false, atEnd: false });
        assert.deepEqual(monthAtBoundary(2031, 0, bounds), { atStart: false, atEnd: false });
        assert.deepEqual(monthAtBoundary(2030, 0, bounds), { atStart: true, atEnd: false });
        assert.deepEqual(monthAtBoundary(2031, 11, bounds), { atStart: false, atEnd: true });
    });
});

describe('adminDateFor — the date the Admin button opens on', () => {
    const today = new Date(2026, 11, 17, 9, 30);   // 17 December 2026

    test('in today\'s month it is TODAY, so Admin opens on this week', () => {
        assert.equal(adminDateFor(2026, 11, today), '2026-12-17');
    });

    test('in any other month it is the FIRST of the month shown, ahead or behind', () => {
        assert.equal(adminDateFor(2027, 0, today), '2027-01-01');
        assert.equal(adminDateFor(2026, 2, today), '2026-03-01');
        // The same month in another year is another month.
        assert.equal(adminDateFor(2025, 11, today), '2025-12-01');
    });

    test('padded to the date the link carries (`?date=YYYY-MM-DD`)', () => {
        assert.equal(adminDateFor(2026, 0, new Date(2026, 0, 5)), '2026-01-05');
        assert.match(adminDateFor(2026, 8, today), /^\d{4}-\d{2}-\d{2}$/);
    });
});
