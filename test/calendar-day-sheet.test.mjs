// @ts-check
// @lane unit
/**
 * calendar-day-sheet.test.mjs — the day panel's phone sheet: how far the page rises to keep the tapped day above it,
 * and that the lift is written on every open. The drag every sheet shares, and that every sheet is whole, are
 * sheet-drag.test.mjs's.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/calendar-day-sheet.test.mjs
 *
 * The geometry a browser draws (the sheet on the bottom edge, the day above it, Back after a drag) is
 * e2e/calendar-day-detail.spec.js's; this file pins the decisions, which a browser test reaches only at the
 * few drags it can make.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { liftFor, liftDayAboveSheet, SHEET_GAP_PX } from '../calendar-day-sheet.js';

describe('liftFor — how far the page rises so the tapped day clears the sheet', () => {
    // Measured on a 375×812 phone: a last-row day at 703–792, under a 246px sheet.
    test('a day under the sheet rises until it clears the sheet’s top edge by the gap', () => {
        const by = liftFor({ cellTop: 703, cellBottom: 792, viewportH: 812, sheetH: 246 });
        assert.equal(792 - by, 812 - 246 - SHEET_GAP_PX);
    });
    test('a day already clear of the sheet does not move the page', () => {
        assert.equal(liftFor({ cellTop: 340, cellBottom: 430, viewportH: 812, sheetH: 246 }), 0);
        assert.equal(liftFor({ cellTop: 464, cellBottom: 554, viewportH: 812, sheetH: 246 }), 0, 'exactly clear');
    });
    test('a sheet too tall to clear stops the day’s top at the screen’s edge, never above it', () => {
        const by = liftFor({ cellTop: 300, cellBottom: 390, viewportH: 600, sheetH: 500 });
        assert.equal(300 - by, SHEET_GAP_PX);
    });
    test('a day already at the top lifts nothing', () => {
        assert.equal(liftFor({ cellTop: 5, cellBottom: 95, viewportH: 400, sheetH: 380 }), 0);
    });
});

describe('liftDayAboveSheet — written on every open', () => {
    /** @param {boolean} sheet */
    function page(sheet) {
        /** @type {Record<string, string>} */ const props = { '--dd-lift': '99px' };
        const container = { style: { setProperty: (/** @type {string} */ k, /** @type {string} */ v) => { props[k] = v; }, removeProperty: (/** @type {string} */ k) => { delete props[k]; } } };
        const cell = /** @type {any} */ ({ closest: () => container, getBoundingClientRect: () => ({ top: 703, bottom: 792 }) });
        /** @type {string[]} */ const seen = [];
        const overlay = /** @type {any} */ ({ style: { display: '', visibility: '' } });
        const panel = /** @type {any} */ ({ get offsetHeight() { seen.push(`${overlay.style.display}/${overlay.style.visibility}`); return 246; } });
        globalThis.getComputedStyle = /** @type {any} */ (() => ({ getPropertyValue: () => (sheet ? '1' : '') }));
        globalThis.window = /** @type {any} */ ({ innerHeight: 812 });
        return { props, cell, overlay, panel, seen };
    }
    test('on a sheet: the lift that clears the day, measured with the sheet laid out but unseen, then put back', () => {
        const p = page(true);
        liftDayAboveSheet(p.cell, p.overlay, p.panel);
        assert.equal(p.props['--dd-lift'], `${792 - (812 - 246 - SHEET_GAP_PX)}px`);
        assert.deepEqual(p.seen, ['flex/hidden'], 'measured while laid out and invisible');
        assert.deepEqual([p.overlay.style.display, p.overlay.style.visibility], ['', ''], 'the overlay left as createLightbox expects it');
    });
    test('centred: an earlier lift is taken away', () => {
        const p = page(false);
        liftDayAboveSheet(p.cell, p.overlay, p.panel);
        assert.ok(!('--dd-lift' in p.props));
    });
});
