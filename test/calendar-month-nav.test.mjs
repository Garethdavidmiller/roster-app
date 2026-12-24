// @lane unit
/**
 * calendar-month-nav.test.mjs — the rules behind the Calendar's month controls (calendar-month-nav.js, out of
 * calendar-app.js on 1 Dec 2026): where Prev and Next stop, and what the 📝 Admin and 💷 Pay buttons open on.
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
const { parseISODate, sundayOf } = await import('../date-format.js');
const { linkableDate } = await import('../admin-shift-rules.js');
const { monthAtBoundary, adminDateFor, payMonthFor, paintEndButton, pulseToday } = await import('../calendar-month-nav.js');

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

    test('in Team View it follows the WEEK on screen, whatever month the Calendar is on', () => {
        assert.equal(adminDateFor(2026, 5, today, new Date(2026, 11, 13)), '2026-12-17', 'this week: today');
        assert.equal(adminDateFor(2026, 11, today, new Date(2027, 0, 3)), '2027-01-03', 'another week: its Sunday');
        assert.equal(adminDateFor(2026, 11, today, new Date(2026, 11, 20)), '2026-12-20', 'next week, though the month is today\'s');
    });

    test('the first and last weeks Team View reaches still open Admin there: a Sunday before the first year is refused', () => {
        const first = adminDateFor(CONFIG.MIN_YEAR, 0, today, parseISODate(sundayOf(`${CONFIG.MIN_YEAR}-01-01`)));
        const last = adminDateFor(CONFIG.MAX_YEAR, 11, today, parseISODate(sundayOf(`${CONFIG.MAX_YEAR}-12-31`)));
        assert.equal(first, `${CONFIG.MIN_YEAR}-01-01`);
        assert.deepEqual([linkableDate(first), linkableDate(last)], [true, true]);
    });

    test('padded to the date the link carries (`?date=YYYY-MM-DD`)', () => {
        assert.equal(adminDateFor(2026, 0, new Date(2026, 0, 5)), '2026-01-05');
        assert.match(adminDateFor(2026, 8, today), /^\d{4}-\d{2}-\d{2}$/);
    });
});

describe('payMonthFor — the month the Pay button opens a payslip for', () => {
    const today = new Date(2026, 11, 30, 9, 30);   // Wednesday 30 December 2026, in the week of 27 December to 2 January

    test('on the Calendar it is the month on screen', () => {
        assert.equal(payMonthFor(2026, 11, today), '2026-12');
        assert.equal(payMonthFor(2027, 0, today), '2027-01');
    });

    test('in Team View it follows the WEEK on screen: today\'s month on this week, else the month its Saturday is in', () => {
        assert.equal(payMonthFor(2026, 5, today, new Date(2026, 11, 27)), '2026-12', 'this week: today, not the Saturday in January');
        assert.equal(payMonthFor(2026, 11, today, new Date(2027, 0, 10)), '2027-01', 'a week in January, with December behind it');
        // Team View opens on the week holding the 1st, whose Sunday is most often in the month before.
        assert.equal(payMonthFor(2027, 1, today, new Date(2027, 0, 31)), '2027-02', 'the week of 1 February');
    });
});

// THE END OF THE RANGE IS SAID, AND THE STYLESHEET DRAWS IT (the Calendar audit's D5/T14, 16 Dec 2026): the inline 0.4
// opacity lost to index-loading.css's `!important` on both pages, so it was removed; the state is the attribute alone.
describe('paintEndButton — the end of the range is said, never disabled, and drawn by the stylesheet', () => {
    test('aria-disabled follows the end, with no inline style for the stylesheet to fight', () => {
        /** @type {Record<string, string>} */ const attrs = {};
        const btn = /** @type {any} */ ({ style: {}, setAttribute: (/** @type {string} */ k, /** @type {string} */ v) => { attrs[k] = v; } });
        paintEndButton(btn, true);
        assert.equal(attrs['aria-disabled'], 'true');
        assert.deepEqual(btn.style, {}, 'no inline opacity');
        paintEndButton(btn, false);
        assert.equal(attrs['aria-disabled'], 'false');
        paintEndButton(null, true);   // a page without the button: nothing to paint, nothing thrown
    });
});

// TODAY'S PULSE IS ON THE MONTH ON SCREEN (the audit's D3): a finger resting on the grid parks the months either side,
// and the stored copy can be drawn too; a document-wide query could pulse a today nobody can see.
describe('pulseToday — the month on screen\'s today, never a parked neighbour\'s', () => {
    test('it asks for the today of the month on screen alone', () => {
        /** @type {string[]} */ const asked = [];
        const g = /** @type {any} */ (globalThis);
        const had = { document: g.document, raf: g.requestAnimationFrame };
        g.requestAnimationFrame = (/** @type {() => void} */ cb) => cb();
        g.document = { querySelector: (/** @type {string} */ sel) => { asked.push(sel); return null; } };
        try { pulseToday(); } finally { g.document = had.document; g.requestAnimationFrame = had.raf; }
        assert.deepEqual(asked, ['#calendarDisplay > .calendar-container:not(.carousel-panel) .calendar-day.today']);
    });
});
