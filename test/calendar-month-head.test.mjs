// @ts-check
// @lane unit
/**
 * calendar-month-head.test.mjs — the month's heading as calendar-renderer.js draws it and calendar-month-head.js fills
 * it, on index.html's own controls in a real DOM.
 *
 * Since the Calendar's move to Satin only (docs/SATIN_ONLY_PLAN.md 2.11) the render code draws the heading's shape — a
 * place for each arrow either side of the title, the name and the weeks on the line beneath — and calendar-month-head.js
 * decides only what depends on the page as it stands. What this holds:
 *   1. every place in every heading is filled: an inert copy of its control (never focused, no id, hidden from a screen
 *      reader) in a month waiting beside the screen, and in the stored copy;
 *   2. the month ON SCREEN gets the REAL controls — the same elements, so every id, handler and label goes with them —
 *      and the page is told once (`afterMove`), so it can set the arrows' first/last-month state again;
 *   3. a month redrawn under them takes them on, and placing again with nothing to move tells the page nothing;
 *   4. the stored copy's name copy says whose month it is, not "Choose your name".
 * How it LOOKS, and the name's line stacking when it cannot fit (which needs a layout), are e2e/satin-calendar.spec.js's.
 */
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { domFrom, installDom } from './fake-dom.mjs';

// The renderer's two neighbours that reach Firebase: the heading is built from the renderer's own pure builder, which
// reads neither, so each is a stand-in that is never called.
mock.module('../calendar-overrides.js', { namedExports: { rosterOverridesCache: new Map(), monthKey: () => '' } });
mock.module('../calendar-member.js', { namedExports: { getCurrentMember: () => null } });
const { createCalendarHeader } = await import('../calendar-renderer.js');
const { placeMonthControls } = await import('../calendar-month-head.js');

const HTML = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
/** index.html's own controls, whole: the arrows and the name picker's group. */
const CONTROLS = /<nav class="controls" id="calendarControls"[\s\S]*?<\/nav>/.exec(HTML)?.[0] ?? '';

/** One month panel as calendar-renderer.js heads it. @param {string} [cls] */
const panel = (cls = '') => `<div class="calendar-container${cls}"><div class="calendar-header">`
    + createCalendarHeader(10, 14, 'CEA Week', 11, 2026, 20, true) + '</div><div class="calendar-grid"></div></div>';

/** The Calendar as it stands mid-swipe: its controls, the month on screen between two waiting, and the stored copy. */
function page() {
    const { document, window } = domFrom(CONTROLS
        + `<main id="calendarDisplay">${panel(' carousel-panel')}${panel()}${panel(' carousel-panel')}</main>`
        + `<div id="calendarSnapshot">${panel().replace('<div class="calendar-grid"></div>', '<div class="calendar-grid"><div class="calendar-day" data-detail-who="A. Example"></div></div>')}</div>`);
    const undo = installDom(document, window);
    // linkedom's window answers `HTMLElement` without listing it, so installDom (which installs what is listed) leaves
    // it out; the module asks `instanceof HTMLElement`.
    const had = Object.getOwnPropertyDescriptor(globalThis, 'HTMLElement');
    Object.defineProperty(globalThis, 'HTMLElement', { value: /** @type {any} */ (window).HTMLElement, configurable: true, writable: true });
    const restore = () => { undo(); if (had) Object.defineProperty(globalThis, 'HTMLElement', had); else delete /** @type {any} */ (globalThis).HTMLElement; };
    // What select-sheet.js draws over the name's select once the page runs: its face shows the current choice.
    const name = /** @type {HTMLElement} */ (document.querySelector('#navRow .control-group--stacked'));
    name.insertAdjacentHTML('beforeend', '<button type="button" class="fieldpick"><span class="fieldpick-face">Choose your name</span></button>');
    const prev = document.getElementById('prevMonth'), next = document.getElementById('nextMonth');
    let moves = 0;
    const o = { prev, next, name, lastFocus: { el: null }, afterMove: () => { moves++; }, doc: document };
    return { document, o, moves: () => moves, restore };
}

test('premise: index.html\'s controls are read whole, the arrows already Satin\'s ‹ ›', () => {
    assert.match(CONTROLS, /id="prevMonth"[^>]*>‹</);
    assert.match(CONTROLS, /id="nextMonth"[^>]*>›</);
    assert.match(CONTROLS, /control-group--stacked/);
});

test('every place is filled; a waiting month and the stored copy get inert copies, never a second id', () => {
    const { document, o, restore } = page();
    try {
        placeMonthControls(o);
        assert.equal(document.querySelectorAll('.sp-slot').length, 0, 'no empty place is left');
        for (const root of [...document.querySelectorAll('#calendarDisplay > .carousel-panel'), document.getElementById('calendarSnapshot')]) {
            const copies = [...(root?.querySelectorAll('.calendar-header .sp-ghost') ?? [])];
            assert.deepEqual(copies.map(g => g.getAttribute('data-slot')), ['prev', 'name', 'next'], 'its arrows either side, the name between');
            for (const g of copies) {
                assert.equal(g.getAttribute('aria-hidden'), 'true', 'a copy says nothing to a screen reader');
                assert.ok(g.hasAttribute('inert'), 'a copy is never focused or pressed');
                assert.equal(g.id, '');
                assert.equal(g.querySelectorAll('[id]').length, 0, 'nor anything inside it');
            }
        }
        for (const id of ['prevMonth', 'nextMonth', 'teamMemberSelect']) assert.equal(document.querySelectorAll(`#${id}`).length, 1, `one #${id}`);
    } finally { restore(); }
});

test('the month on screen gets the real controls, and the page is told once', () => {
    const { document, o, moves, restore } = page();
    try {
        placeMonthControls(o);
        const live = document.querySelector('#calendarDisplay > .calendar-container:not(.carousel-panel)');
        assert.equal(o.prev?.parentElement, live?.querySelector('.calendar-header'), 'the real ‹ stands in the heading');
        assert.equal(o.next?.parentElement, live?.querySelector('.calendar-header'), 'the real ›');
        assert.equal(o.name.parentElement, live?.querySelector('.sp-sub'), 'the real name picker, on the line under the month');
        assert.equal(live?.querySelectorAll('.sp-ghost').length, 0, 'no copy is left beside them');
        assert.equal(document.querySelector('#navRow #prevMonth'), null, 'they left the controls row');
        assert.equal(moves(), 1);
        placeMonthControls(o);
        assert.equal(moves(), 1, 'nothing moved: the page is not told again');
    } finally { restore(); }
});

test('a month redrawn under them takes them on', () => {
    const { document, o, moves, restore } = page();
    try {
        placeMonthControls(o);
        const display = /** @type {HTMLElement} */ (document.getElementById('calendarDisplay'));
        display.querySelector(':scope > .calendar-container:not(.carousel-panel)')?.remove();   // the page redraws the month…
        display.insertAdjacentHTML('beforeend', panel());
        placeMonthControls(o);
        const live = display.querySelector(':scope > .calendar-container:not(.carousel-panel)');
        assert.ok(live?.contains(o.prev) && live.contains(o.next) && live.contains(o.name), 'the new month holds all three');
        assert.equal(moves(), 2);
    } finally { restore(); }
});

test('the stored copy\'s name copy says whose month it is', () => {
    const { document, o, restore } = page();
    try {
        placeMonthControls(o);
        assert.equal(document.querySelector('#calendarSnapshot .sp-ghost[data-slot="name"] .fieldpick-face')?.textContent, 'A. Example');
        assert.equal(o.name.querySelector('.fieldpick-face')?.textContent, 'Choose your name', 'the real picker is not touched');
    } finally { restore(); }
});
