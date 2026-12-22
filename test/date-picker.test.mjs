// @lane hygiene
// Tests for the pure `monthCells` helper in date-picker.js (the DOM-driven picker
// itself is exercised by the Playwright e2e drive, not here). Part of test:hygiene —
// importing date-picker.js is side-effect-free (all DOM access is inside functions).

import { test } from 'node:test';
import assert from 'node:assert/strict';

// date-picker.js imports overlay.js, which registers a top-level popstate listener —
// stub the browser globals so the module graph loads in Node, then dynamic-import
// (static import would hoist above the stubs). Same pattern as overlay.test.mjs.
global.window  = { addEventListener: () => {}, removeEventListener: () => {}, matchMedia: () => ({ matches: false }) };
global.history = { pushState: () => {}, back: () => {} };
global.document = { addEventListener: () => {} };

const { monthCells } = await import('../date-picker.js');

test('monthCells — January 2026 (starts Thursday → 4 blanks, 31 days)', () => {
    const cells = monthCells(2026, 0);
    const leading = cells.findIndex(c => c !== null);
    assert.equal(leading, 4, 'Thursday start → 4 leading nulls (Sunday-first)');
    assert.equal(cells.slice(0, 4).every(c => c === null), true);
    assert.equal(cells[4], '2026-01-01');
    assert.equal(cells[cells.length - 1], '2026-01-31');
    assert.equal(cells.length, 4 + 31);
});

test('monthCells — February 2026 (starts Sunday → no blanks, 28 days, non-leap)', () => {
    const cells = monthCells(2026, 1);
    assert.equal(cells.filter(c => c === null).length, 0);
    assert.equal(cells.filter(c => c !== null).length, 28);
    assert.equal(cells[0], '2026-02-01');
    assert.equal(cells[cells.length - 1], '2026-02-28');
});

test('monthCells — a Monday-start month has one leading blank', () => {
    // June 2026: 1 June 2026 is a Monday.
    const cells = monthCells(2026, 5);
    assert.equal(cells[0], null);
    assert.equal(cells[1], '2026-06-01');
    assert.equal(cells.filter(c => c !== null).length, 30);
});

test('monthCells — leap February 2028 has 29 days', () => {
    const cells = monthCells(2028, 1).filter(c => c !== null);
    assert.equal(cells.length, 29);
    assert.equal(cells[28], '2028-02-29');
});

// SUNDAY-FIRST, EVERY PICKER (22 Dec 2026): a grid ROW is a roster week. The date fields alone were Monday-first, so the same
// month was laid out two ways within one app.
test('monthCells — every day sits in its own weekday’s column, Sunday first, for a whole year', () => {
    for (let m = 0; m < 12; m++) monthCells(2026, m).forEach((iso, i) => {
        if (iso) assert.equal(new Date(`${iso}T12:00:00`).getDay(), i % 7, `${iso} is in the wrong column`);
    });
});
