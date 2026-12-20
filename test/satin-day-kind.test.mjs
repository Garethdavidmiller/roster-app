// @ts-check
// @lane unit
/**
 * satin-day-kind.test.mjs — the day sheet takes the tint of the day that was tapped (calendar-day-sheet.js → daySheetKind; satin-common.js's until the Calendar's move to Satin only, 2.11).
 *
 * The sheet's colour must match the cell it opened from (calendar-al-lightbox.js: "the panel can never colour a shift
 * differently from the cell that was tapped"). Guessed from the sheet's words, a Training day on a rest day ("Training —
 * Rest Day Working") turned RDW pink over a green cell, and a value the app cannot read turned green over a grey one —
 * the two cases the cell's class exists for. Early and late read the same either way, which is why the browser tests,
 * which open an early and a late day, could not see the rule go.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { daySheetKind } from '../calendar-day-sheet.js';

const cell = (/** @type {string} */ cls) => /** @type {Element} */ (/** @type {unknown} */ ({ className: `calendar-day ${cls}` }));

test('the tapped cell decides, never the words, and only a real kind class counts', () => {
    assert.equal(daySheetKind(cell('other-day dd-open-day'), 'Training — Rest Day Working'), 'other',
        'the tapped cell decides: a Training day on a rest day is the Other green, not RDW pink');
    assert.equal(daySheetKind(cell('unknown-day dd-open-day'), 'Not recognised: 07:00-1500'), 'unknown',
        'a value the app cannot read stays the unknown grey');
    assert.equal(daySheetKind(cell('christmas-day easter-day dd-open-day other-month'), 'Late shift 14:00-22:30'), 'late',
        'a class that only looks like a kind is not one: Christmas, Easter, the open marker, another month');
});

test('every kind the renderer gives a cell is read from its class', () => {
    for (const [cls, kind] of [['early-shift', 'early'], ['late-shift', 'late'], ['night-shift', 'night'], ['spare-day', 'spare'],
        ['rdw-day', 'rdw'], ['al-day', 'al'], ['sick-day', 'sick'], ['other-day', 'other'], ['rest-day', 'rest'], ['unknown-day', 'unknown']]) {
        assert.equal(daySheetKind(cell(cls), 'Early shift'), kind, cls);
    }
});

test('with no cell marked open, the words decide', () => {
    for (const [words, kind] of [['Rest Day Working', 'rdw'], ['Early shift', 'early'], ['Late shift', 'late'], ['Night shift', 'night'],
        ['Spare', 'spare'], ['Annual leave', 'al'], ['Absent', 'sick'], ['Rest day', 'rest'], ['Not recognised: x', 'unknown'], ['Training', 'other']]) {
        assert.equal(daySheetKind(null, words), kind, words);
    }
});
