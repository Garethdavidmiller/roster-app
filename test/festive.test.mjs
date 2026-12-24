// @ts-check
// @lane unit
/**
 * festive.test.mjs — Christmas 2026's background pattern (festive.js, shared.css): on 1–31 December 2026 by
 * London's calendar, off either side, never next year, and switched on every app page. TEMPORARY: delete with
 * festive.js and its CSS rule after 31 December.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sheetFiles } from '../scripts/app-pages.mjs';

const { isFestive, markFestive, londonDayKey, FESTIVE_FROM, FESTIVE_UNTIL } = await import('../festive.js');

describe('the window — London’s calendar date, 1 to 31 December 2026', () => {
    test('on from the first minute of 1 December to the last of 31 December, London time', () => {
        assert.equal(isFestive(new Date('2026-12-01T00:00:00Z')), true, 'GMT in December: London midnight is UTC midnight');
        assert.equal(isFestive(new Date('2026-11-30T23:59:59Z')), false);
        assert.equal(isFestive(new Date('2026-12-31T23:59:59Z')), true);
        assert.equal(isFestive(new Date('2027-01-01T00:00:00Z')), false, 'gone on New Year’s Day, by itself');
        assert.equal(isFestive(new Date('2026-12-15T12:00:00Z')), true);
    });

    test('the day is London’s, whatever zone the device is set to', () => {
        // 00:30 on 1 Jan in London is still 31 Dec in New York: London's date decides.
        // The device IS put in New York: on a UTC machine a key read off the device's own date passes every line here.
        const was = process.env.TZ;
        process.env.TZ = 'America/New_York';
        try {
            assert.equal(new Date('2027-01-01T00:30:00Z').getDate(), 31, 'premise: the device is in New York');
            assert.equal(londonDayKey(new Date('2027-01-01T00:30:00Z')), '2027-01-01');
            assert.equal(isFestive(new Date('2027-01-01T00:30:00Z')), false);
        } finally { if (was === undefined) delete process.env.TZ; else process.env.TZ = was; }
    });

    test('this Christmas only — December 2027 is not in it, and nor is an unreadable date', () => {
        assert.equal(isFestive(new Date('2027-12-10T12:00:00Z')), false);
        assert.equal(isFestive(new Date('2025-12-10T12:00:00Z')), false);
        assert.equal(isFestive(new Date(NaN)), false);
        assert.deepEqual([FESTIVE_FROM, FESTIVE_UNTIL], ['2026-12-01', '2026-12-31']);
    });
});

describe('the switch', () => {
    test('puts `festive` on the root in the window and takes it off outside', () => {
        /** @type {Set<string>} */ const classes = new Set();
        const root = /** @type {any} */ ({ classList: { toggle: (/** @type {string} */ c, /** @type {boolean} */ on) => (on ? classes.add(c) : classes.delete(c)) } });
        markFestive(new Date('2026-12-02T09:00:00Z'), root);
        assert.equal(classes.has('festive'), true);
        markFestive(new Date('2027-01-02T09:00:00Z'), root);
        assert.equal(classes.has('festive'), false);
        assert.doesNotThrow(() => markFestive(new Date(), null), 'no page (Node): nothing to mark, nothing thrown');
    });

    test('every app page loads it at start-up: sw-register.js imports it, and every coordinator imports sw-register.js', async () => {
        assert.match(readFileSync(new URL('../sw-register.js', import.meta.url), 'utf8'), /^import '\.\/festive\.js';$/m);
        const { APP_PAGES } = await import('../scripts/app-pages.mjs');
        assert.ok(APP_PAGES.length >= 7, 'premise: the app pages are listed');
        for (const page of /** @type {any[]} */ (APP_PAGES)) {
            const src = readFileSync(new URL(`../${page.coordinator}`, import.meta.url), 'utf8');
            assert.match(src, /^import [^;]*from '\.\/sw-register\.js';/m, `${page.file}: ${page.coordinator} imports sw-register.js statically`);
        }
    });

    test('the picture is drawn only in the window, on the canvas AND the drawer, scrolls with the page, and is never printed', () => {
        // The whole shared sheet, its files joined (STYLESHEET_PARTS): the season's rules are shared-base.css's, and a
        // second copy of the tile in any other file must still be seen.
        const css = sheetFiles('shared.css').map(f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')).join('\n');
        // ONE copy of the tile, as a property set only in the season.
        assert.match(css, /html\.festive \{ --festive-tile: url\("data:image\/svg\+xml,/);
        assert.equal(css.split('data:image/svg+xml,%3Csvg').length - 1 - (css.match(/--caret-chevron[^;]*data:image\/svg\+xml,%3Csvg/g) ?? []).length,
            1, 'the tile is written once (the chevrons are their own)');
        // Both navy surfaces wear it: the page's canvas and the drawer (owner, 1 Dec 2026), and the drawer's head goes clear.
        const rule = /html\.festive body, html\.festive \.nav-panel \{([^}]*)\}/.exec(css)?.[1] ?? '';
        assert.match(rule, /background-image: var\(--festive-tile\);/);
        assert.doesNotMatch(rule, /background-attachment/, 'a fixed background repaints on every scroll frame (v16.76)');
        assert.match(css, /html\.festive \.nav-panel-head \{ background-color: transparent; \}/);
        assert.match(css, /@media print \{ html\.festive body, html\.festive \.nav-panel \{ background-image: none; \} \}/);
    });
});
