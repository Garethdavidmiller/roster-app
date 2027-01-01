// @ts-check
// @lane unit
/**
 * calendar-month-jump.test.mjs — the month chooser (calendar-month-jump.js), on the Calendar's own markup.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/calendar-month-jump.test.mjs   (part of test:unit)
 *
 * The lightbox lifecycle is overlay.js's and is mocked here (its own suites own it); what is asserted is the chooser's
 * contract: the months and years it offers, the month a tap goes to, its keys, and the two ways a lost grant stops it moving the
 * month behind the lock card. The journey in a browser is e2e/calendar-access.spec.js's and e2e/picker-sheets.spec.js's.
 */
import { test, describe, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { domFrom, installDom } from './fake-dom.mjs';

/** What the mocked lightbox was asked to do. @type {string[]} */
const lifecycle = [];
/** @type {any} */ let lightboxOpts = null;
mock.module('../overlay.js', { namedExports: {
    createLightbox: (/** @type {any} */ opts) => {
        lightboxOpts = opts;
        return { open: () => { lifecycle.push('open'); opts.onOpen?.(); opts.initialFocus?.()?.focus(); }, close: () => lifecycle.push('close') };
    },
} });
mock.module('../sheet-drag.js', { namedExports: { wireSheetDrag: () => {} } });

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const sheet = html.slice(html.indexOf('<div id="monthJumpOverlay"'), html.indexOf('<!-- The app\'s one Tips panel'));
// The heading of a month parked beside the screen (a finger resting on the grid) comes FIRST in the page; the month on
// screen is the last of the panels (the Calendar audit's D3).
const { document: page, window: view } = domFrom(`<div id="calendarDisplay">
    <div class="calendar-container carousel-panel"><div class="month-year" tabindex="0" id="parked"></div></div>
    <div class="calendar-container"><div class="month-year" tabindex="0" id="heading">November 2026</div><p id="elsewhere"></p></div></div>${sheet}`);
installDom(page, view);

const { CONFIG, MONTH_NAMES } = await import('../roster-data.js');
const { setCalendarAccess } = await import('../calendar-access-state.js');
const { getDisplayMonth, getDisplayYear, setDisplayMonth, setDisplayYear } = await import('../calendar-state.js');
const { initMonthJump } = await import('../calendar-month-jump.js');

const $ = (/** @type {string} */ id) => /** @type {any} */ (page.getElementById(id));
const tiles = () => /** @type {any[]} */ ([...page.querySelectorAll('#monthJumpGrid button')]);
const press = (/** @type {any} */ el, /** @type {string} */ key) => {
    const e = Object.assign(new Event('keydown', { bubbles: true, cancelable: true }), { key });
    el.dispatchEvent(e); return e.defaultPrevented;
};
/** What the page was asked to do. @type {string[]} */ const asked = [];
let access = 'named';
const deps = { renderCalendar: () => asked.push(`render ${getDisplayMonth()}/${getDisplayYear()}`), announceMonthChange: () => asked.push('announce'), getAccessType: () => access };
const picker = /** @type {any} */ (initMonthJump(deps));

beforeEach(() => {
    mock.timers.reset(); mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 27, 12) });
    access = 'named';
    setDisplayYear(2026); setDisplayMonth(10);
    page.activeElement?.blur?.();
    picker.open();
    lifecycle.length = 0; asked.length = 0;
});

describe('the month chooser', () => {
    test('opens on the month on screen: its year, its twelve months, the month itself chosen and focused, and today\'s marked', () => {
        assert.equal(lightboxOpts.overlay, $('monthJumpOverlay'), 'through the shared lifecycle (createLightbox)');
        assert.equal(lightboxOpts.closeBtn, $('monthJumpClose'));
        assert.equal($('monthJumpYear').textContent, '2026');
        assert.deepEqual(tiles().map(b => b.textContent), MONTH_NAMES);
        assert.deepEqual(tiles().filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.getAttribute('aria-label')), ['November 2026']);
        assert.deepEqual(tiles().filter(b => b.classList.contains('is-now')).map(b => b.getAttribute('aria-label')), ['December 2026, this month']);
        assert.equal(page.activeElement?.textContent, 'November');
        assert.deepEqual(tiles().filter(b => b.getAttribute('tabindex') !== '-1').map(b => b.textContent), ['November'], 'one Tab stop for the year');
    });

    test('opens from the month heading by click, Enter or Space, and from nothing else', () => {
        $('heading').click();
        assert.deepEqual(['Enter', ' ', 'a'].map(k => press($('heading'), k)), [true, true, false]);
        $('elsewhere').click();
        assert.deepEqual(lifecycle, ['open', 'open', 'open']);
    });

    test('one tap goes: the month is drawn and announced, and focus goes back to the heading', () => {
        $('monthJumpNext').click();
        tiles()[2].click();
        assert.deepEqual([getDisplayMonth(), getDisplayYear()], [2, 2027]);
        assert.deepEqual(lifecycle, ['close']);
        assert.deepEqual(asked, ['render 2/2027', 'announce']);
        assert.equal(page.activeElement?.id, 'heading', 'the month on screen\'s heading, never a parked neighbour\'s');
    });

    test('“This month” goes to today\'s, whatever year is on show', () => {
        $('monthJumpPrev').click();
        $('monthJumpNow').click();
        assert.deepEqual(asked, ['render 11/2026', 'announce']);
    });

    test('the arrows stop at the years the app covers, and keep the keyboard\'s place there', () => {
        const ends = [];
        for (const [id, last] of /** @type {[string, number][]} */ ([['monthJumpPrev', CONFIG.MIN_YEAR], ['monthJumpNext', CONFIG.MAX_YEAR]])) {
            assert.equal($(id).getAttribute('aria-disabled'), 'false');
            for (let i = 0; i < 12; i++) $(id).click();
            ends.push([Number($('monthJumpYear').textContent), $(id).getAttribute('aria-disabled'), $(id).disabled, last]);
        }
        assert.deepEqual(ends, [[CONFIG.MIN_YEAR, 'true', false, CONFIG.MIN_YEAR], [CONFIG.MAX_YEAR, 'true', false, CONFIG.MAX_YEAR]]);
        assert.deepEqual(lifecycle, [], 'turning the years moves no month');
    });

    test('its keys are the date picker\'s: a month, a row, the row\'s ends, a year; never past the years on offer', () => {
        const at = () => `${page.activeElement?.getAttribute('aria-label')?.replace(', this month', '')}`;
        const go = (/** @type {string} */ k) => {
            tiles().forEach((b, i) => Object.defineProperty(b, 'offsetTop', { configurable: true, value: Math.floor(i / 3) * 48 }));   // three to a row
            press(page.activeElement, k); return at();
        };
        assert.deepEqual(['ArrowRight', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'End', 'Home', 'PageUp', 'ArrowLeft', 'x'].map(go),
            ['December 2026', 'January 2027', 'October 2026', 'January 2027', 'March 2027', 'January 2027', 'January 2026', 'December 2025', 'December 2025']);
        for (let i = 0; i < 12; i++) go('PageUp');
        assert.equal(at(), `December ${CONFIG.MIN_YEAR}`);
        assert.equal($('monthJumpYear').textContent, String(CONFIG.MIN_YEAR));
    });

    test('a locked Calendar\'s tap only closes: it must not move the month behind the card', () => {
        access = 'none';
        tiles()[2].click(); $('monthJumpNow').click();
        assert.deepEqual([getDisplayMonth(), getDisplayYear()], [10, 2026]);
        assert.deepEqual(lifecycle, ['close', 'close']);
        assert.deepEqual(asked, []);
    });

    test('a lost grant closes it; a grant does not', () => {
        setCalendarAccess(true);
        assert.deepEqual(lifecycle, []);
        setCalendarAccess(false);
        assert.deepEqual(lifecycle, ['close']);
    });

    test('a page with its own months hands them in, and “This month” is refused while they do not cover it', () => {
        /** @type {number[][]} */ const moved = [];
        const theirs = /** @type {any} */ (initMonthJump({ ...deps, month: { get: () => ({ year: 2027, month: 0 }), set: (y, m) => moved.push([y, m]), firstYear: 2027, lastYear: 2028 } }));
        theirs.open();
        assert.deepEqual([$('monthJumpYear').textContent, $('monthJumpNow').disabled, $('monthJumpPrev').getAttribute('aria-disabled'), $('monthJumpNext').getAttribute('aria-disabled')], ['2027', true, 'true', 'false']);
        lightboxOpts.content.querySelector('[data-month="6"]').click();
        assert.deepEqual(moved, [[2027, 6]]);
    });

    // A start day moved out of January left January and "This month" on offer in the Links Selector; each closed the chooser and moved nothing (1 Jan 2027).
    test('…and a year that is not whole: a month outside it is not offered, and a press on it goes nowhere', () => {
        mock.timers.setTime(new Date(2027, 0, 8, 12).getTime());   // in the month that is not offered
        /** @type {number[][]} */ const moved = [];
        const theirs = /** @type {any} */ (initMonthJump({ ...deps, month: { get: () => ({ year: 2027, month: 1 }), set: (y, m) => moved.push([y, m]), firstYear: 2027, lastYear: 2028, covers: (y, m) => y > 2027 || m >= 1 } }));
        theirs.open();
        const tile = (/** @type {number} */ m) => lightboxOpts.content.querySelector(`[data-month="${m}"]`);
        assert.deepEqual([tile(0).getAttribute('aria-disabled'), tile(1).getAttribute('aria-disabled')], ['true', null]);
        assert.equal($('monthJumpNow').disabled, true, '“This month” goes where a press on its tile would not');
        tile(0).click();
        assert.deepEqual(moved, []);
        tile(1).click();
        assert.deepEqual(moved, [[2027, 1]]);
    });
});
