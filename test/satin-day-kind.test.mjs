// @ts-check
// @lane unit
/**
 * satin-day-kind.test.mjs — the day sheet takes the tint of the day that was tapped (calendar-day-sheet.js → daySheetKind).
 *
 * The sheet's colour must match the cell it opened from (calendar-al-lightbox.js: "the panel can never colour a shift
 * differently from the cell that was tapped"). It once guessed from the sheet's words where no cell was marked, and a
 * Training day on a rest day turned RDW pink; the words are no longer asked.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { daySheetKind } from '../calendar-day-sheet.js';

const cell = (/** @type {string} */ cls) => /** @type {Element} */ (/** @type {unknown} */ ({ className: `calendar-day ${cls}` }));

test('only a real kind class counts, and a cell with none is the unknown grey', () => {
    assert.equal(daySheetKind(cell('christmas-day easter-day dd-open-day other-month late-shift')), 'late',
        'a class that only looks like a kind is not one: Christmas, Easter, the open marker, another month');
    assert.equal(daySheetKind(cell('christmas-day other-month dd-open-day')), 'unknown');
    assert.equal(daySheetKind(null), 'unknown');
});

test('every kind the renderer gives a cell is read from its class', () => {
    for (const [cls, kind] of [['early-shift', 'early'], ['late-shift', 'late'], ['night-shift', 'night'], ['spare-day', 'spare'],
        ['rdw-day', 'rdw'], ['al-day', 'al'], ['sick-day', 'sick'], ['other-day', 'other'], ['rest-day', 'rest'], ['unknown-day', 'unknown']]) {
        assert.equal(daySheetKind(cell(`${cls} dd-open-day`)), kind, cls);
    }
});
