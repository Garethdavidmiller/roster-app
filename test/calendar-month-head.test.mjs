// @ts-check
// @lane unit
/**
 * calendar-month-head.test.mjs — the month's heading as calendar-renderer.js draws it and calendar-month-head.js fills
 * it, on index.html's own controls in a real DOM.
 *
 * Since the Calendar's move to Satin only the render code draws the heading's shape — a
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
import { localName } from './lib/source-scan.mjs';

// The renderer's two neighbours that reach Firebase: the heading is built from the renderer's own pure builder, which
// reads neither, so each is a stand-in that is never called.
mock.module('../calendar-overrides.js', { namedExports: { rosterOverridesCache: new Map(), monthKey: () => '' } });
mock.module('../calendar-member.js', { namedExports: { getCurrentMember: () => null } });
const { createCalendarHeader, buildRenderErrorPanel } = await import('../calendar-renderer.js');
const { placeMonthControls, initMonthHeads } = await import('../calendar-month-head.js');

const HTML = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
/** index.html's own controls, whole: the arrows and the name picker's group. */
const CONTROLS = /<nav class="controls" id="calendarControls"[\s\S]*?<\/nav>/.exec(HTML)?.[0] ?? '';

/** One month panel as calendar-renderer.js heads it. @param {string} [cls] @param {boolean} [away] on a month that is not this one */
const panel = (cls = '', away = false) => `<div class="calendar-container${cls}"><div class="calendar-header">`
    + createCalendarHeader(10, 14, 'CEA Week', 11, 2026, 20, true, away) + '</div><div class="calendar-grid"></div></div>';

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
    const back = document.getElementById('backToNow');
    const o = { prev, next, name, back, lastFocus: { el: null }, afterMove: () => { moves++; }, doc: document };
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

// A MONTH THAT COULD NOT BE DRAWN KEEPS ITS CONTROLS (the Calendar audit's B3, 16 Dec 2026). The page's catch drew the error
// alone, with no heading, so the ‹ › and the name picker — which live in the month on screen since Satin — were left out of
// the page for the rest of the visit, and the reader could neither move the month nor pick another name.
test('a month whose render threw keeps the real ‹ › and name picker, in the error panel\'s heading', () => {
    const { document, o, restore } = page();
    try {
        placeMonthControls(o);
        const display = /** @type {HTMLElement} */ (document.getElementById('calendarDisplay'));
        display.replaceChildren(buildRenderErrorPanel(11, 2026));   // what calendar-app.js's catch now draws
        placeMonthControls(o);
        const live = display.querySelector(':scope > .calendar-container');
        assert.ok(live?.contains(o.prev) && live.contains(o.next) && live.contains(o.name), 'all three are back in the page');
        assert.equal(live?.querySelector('.calendar-error')?.getAttribute('role'), 'alert', 'the error is still said');
        assert.match(live?.querySelector('.month-year')?.textContent ?? '', /December 2026/, 'under the month it is for');
    } finally { restore(); }
});

// FOCUS IS GIVEN BACK ONLY WHEN NOTHING ELSE HAS IT (the audit's T10): a month redrawn under a focused ‹ hands it back, but
// one redrawn while the reader has moved on — to the leave panel, a field — must not pull their focus to the arrow.
test('the arrow gets its focus back after a redraw, unless the reader has moved it somewhere else', () => {
    const { document, o, restore } = page();
    // linkedom keeps no focus, so the page's focus is played here: `activeElement`, and what `.focus()` changes.
    /** @type {Element|null} */
    let active = null;
    Object.defineProperty(document, 'activeElement', { get: () => active, configurable: true });
    const prev = /** @type {HTMLElement} */ (o.prev);
    prev.focus = () => { active = prev; };
    try {
        placeMonthControls(o);
        const display = /** @type {HTMLElement} */ (document.getElementById('calendarDisplay'));
        const redraw = () => {
            display.querySelector(':scope > .calendar-container:not(.carousel-panel)')?.remove();
            display.insertAdjacentHTML('beforeend', panel());
        };
        o.lastFocus.el = prev;
        redraw();
        active = document.body;   // the redraw took the arrow out of the page, and its focus with it
        placeMonthControls(o);
        assert.ok(active === prev, 'nothing had focus: the ‹ has it back');
        const elsewhere = document.createElement('button');
        document.body.appendChild(elsewhere);
        active = elsewhere;
        redraw();
        placeMonthControls(o);
        assert.ok(active === elsewhere, 'the reader\'s focus stays where they put it');
    } finally { restore(); }
});

// THE WAY BACK TO NOW is a fourth control with one difference: this month draws no place for it. So pressed, it leaves the
// page with the month it was on, and a keyboard that pressed it is given Next rather than dropped to the page.
test('📍 Back to this month stands in another month\'s heading, an inert copy beside the screen, and hands its focus to Next', () => {
    const { document, o, restore } = page();
    /** @type {Element|null} */
    let active = document.body;
    Object.defineProperty(document, 'activeElement', { get: () => active, configurable: true });
    const next = /** @type {HTMLElement} */ (o.next), back = /** @type {HTMLElement} */ (o.back);
    next.focus = () => { active = next; };
    try {
        const display = /** @type {HTMLElement} */ (document.getElementById('calendarDisplay'));
        const draw = (/** @type {boolean} */ away) => { display.innerHTML = panel(' carousel-panel', true) + panel('', away); placeMonthControls(o); };
        draw(true);
        assert.ok(display.querySelector('.calendar-container:not(.carousel-panel) .sp-sub')?.contains(back), 'the real one, on the name\'s line');
        const copy = display.querySelector('.carousel-panel .sp-ghost[data-slot="back"]');
        assert.ok(copy?.hasAttribute('inert') && !copy.id, 'a copy that does nothing beside the screen');
        assert.equal(back.textContent?.replace('📍', '').trim(), 'Back to this month');
        o.lastFocus.el = back;
        draw(false);
        assert.equal(back.isConnected, false, 'this month has no place for it');
        assert.ok(active === next, 'and its focus went to Next');
        assert.equal(document.querySelector('.calendar-container:not(.carousel-panel) .back-now'), null, 'no copy left behind either');
    } finally { restore(); }
});

// A REAL CONTROL IS NEVER PUT IN A SECOND PLACE (the audit's T11): with the ‹ already in the month on screen, a copy that
// appears there too is left a copy — the real one does not jump out of its place.
test('a real control already in the month on screen stays where it is', () => {
    const { document, o, moves, restore } = page();
    try {
        placeMonthControls(o);
        const head = /** @type {HTMLElement} */ (document.querySelector('#calendarDisplay > .calendar-container:not(.carousel-panel) .calendar-header'));
        const where = o.prev?.nextSibling;
        head.insertAdjacentHTML('beforeend', '<span class="sp-ghost" data-slot="prev"></span>');
        placeMonthControls(o);
        assert.equal(o.prev?.nextSibling, where, 'the ‹ did not move');
        assert.equal(moves(), 1, 'and the page was not told of a move');
    } finally { restore(); }
});

// WATCHED WHERE A MONTH IS DRAWN, NOT THE WHOLE PAGE (the audit's D4): the months' box and the stored copy's host are
// heard; an announcement, a tooltip's words, the drawer are not.
test('the watcher answers a month drawn in the page or a stored copy mounted, and nothing else', async () => {
    const { document, window } = domFrom(CONTROLS + '<div class="container"><main id="calendarDisplay"></main>'
        + '<div id="ariaAnnouncer"></div></div><div id="calTooltip"></div>');
    const undo = installDom(document, window);
    const had = Object.getOwnPropertyDescriptor(globalThis, 'HTMLElement');
    Object.defineProperty(globalThis, 'HTMLElement', { value: /** @type {any} */ (window).HTMLElement, configurable: true, writable: true });
    const hadMO = Object.getOwnPropertyDescriptor(globalThis, 'MutationObserver');
    Object.defineProperty(globalThis, 'MutationObserver', { value: /** @type {any} */ (window).MutationObserver, configurable: true, writable: true });
    /** @type {any} */ (window).requestAnimationFrame = (/** @type {() => void} */ cb) => setTimeout(cb, 0);
    try {
        const name = /** @type {HTMLElement} */ (document.querySelector('#navRow .control-group--stacked'));
        const prev = document.getElementById('prevMonth'), next = document.getElementById('nextMonth');
        const back = document.getElementById('backToNow');
        initMonthHeads({ prev, next, name, back, doc: document });
        assert.equal(document.getElementById('backToNow'), null, 'out of the controls row at once: a first run draws that row');
        const tick = () => new Promise(r => setTimeout(r, 0));
        const display = /** @type {HTMLElement} */ (document.getElementById('calendarDisplay'));
        display.insertAdjacentHTML('beforeend', panel());
        await tick();
        assert.ok(prev && display.contains(prev), 'a month drawn in the page takes the real controls');
        await tick();   // the name line's fitting, which waits for the frame
        const realGet = document.getElementById.bind(document);
        let asked = 0;
        document.getElementById = (/** @type {string} */ id) => { asked++; return realGet(id); };
        /** @type {HTMLElement} */ (document.getElementById('ariaAnnouncer')).textContent = 'December 2026';
        /** @type {HTMLElement} */ (document.getElementById('calTooltip')).textContent = 'Late 14:00-22:30';
        asked = 0;
        await tick();
        assert.equal(asked, 0, 'an announcement and a tooltip run nothing');
        const copy = document.createElement('section');
        copy.id = 'calendarSnapshot';
        copy.innerHTML = panel().replace('<div class="calendar-grid"></div>', '<div class="calendar-grid"><div class="calendar-day" data-detail-who="A. Example"></div></div>');
        /** @type {HTMLElement} */ (document.querySelector('.container')).appendChild(copy);
        await tick();
        assert.equal(copy.querySelectorAll('.sp-slot').length, 0, 'the stored copy, mounted in the lock slot, is filled');
        // A CHANGE OF SIZE REFITS BOTH (whole-app check, Dec 2026): only the months on screen were refitted, so a stored
        // copy left up under the no-connection card kept the stacking of the phone's old width.
        await tick();
        /** @type {string[]} */
        const fitted = [];
        document.getElementById = (/** @type {string} */ id) => { fitted.push(id); return realGet(id); };
        window.dispatchEvent(new window.Event('resize'));
        await tick();
        assert.deepEqual(fitted.sort(), ['calendarDisplay', 'calendarSnapshot'], 'a resize refits the months on screen and the stored copy');
    } finally {
        undo();
        if (had) Object.defineProperty(globalThis, 'HTMLElement', had); else delete /** @type {any} */ (globalThis).HTMLElement;
        if (hadMO) Object.defineProperty(globalThis, 'MutationObserver', hadMO); else delete /** @type {any} */ (globalThis).MutationObserver;
    }
});

// …and the page draws that panel when a render throws (calendar-app.js is the page and cannot be loaded here).
test('the page\'s render catch draws the panel with a heading, not a bare error', () => {
    const app = readFileSync(new URL('../calendar-app.js', import.meta.url), 'utf8');
    /** What the page calls an import of its own. @param {string} name */
    const own = (name) => localName(app, name);
    const panel = `${own('buildRenderErrorPanel')}(${own('getDisplayMonth')}(), ${own('getDisplayYear')}())`;
    assert.ok(app.split(/\bcatch \(\w+\) \{\s*console\.error\(/).slice(1).some(caught => caught.slice(0, 900).includes(panel)),
        'no catch in calendar-app.js draws buildRenderErrorPanel for the month on screen');
});
