// @ts-check
// @lane unit
/**
 * calendar-month-head.test.mjs — the month's heading as calendar-renderer.js draws it and calendar-month-head.js fills
 * it, on index.html's own controls in a real DOM.
 *
 * The render code draws the heading's shape — a place for each arrow either side of the title, the name and the weeks on
 * the line beneath — and calendar-month-head.js decides only what depends on the page as it stands. What this holds:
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
mock.module('../calendar-overrides.js', { namedExports: { rosterOverridesCache: new Map() } });
mock.module('../calendar-member.js', { namedExports: { getCurrentMember: () => null } });
const { createCalendarHeader, buildRenderErrorPanel } = await import('../calendar-renderer.js');
const { placeMonthControls, initMonthHeads } = await import('../calendar-month-head.js');

const HTML = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
/** index.html's own controls, whole: the arrows and the name picker's group. */
const CONTROLS = /<nav class="controls" id="calendarControls"[\s\S]*?<\/nav>/.exec(HTML)?.[0] ?? '';

/** One month panel as calendar-renderer.js heads it. @param {string} [cls] @param {boolean} [away] on a month that is not this one */
const panel = (cls = '', away = false) => `<div class="calendar-container${cls}"><div class="calendar-header">`
    + createCalendarHeader(10, 14, 'CEA Week', 11, 2026, 20, true, away) + '</div><div class="calendar-grid"></div></div>';

/** A stored copy's month: its days say whose they are. */
const STORED = panel().replace('<div class="calendar-grid"></div>', '<div class="calendar-grid"><div class="calendar-day" data-detail-who="A. Example"></div></div>');
const LIVE = '#calendarDisplay > .calendar-container:not(.carousel-panel)';
const byId = (/** @type {Document} */ document, /** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));

/** Install a page. linkedom's window answers HTMLElement and MutationObserver without listing them, so installDom (which
 *  installs what is listed) leaves them out. @param {string} html @returns the page, and how to take it away */
function install(html) {
    const { document, window } = domFrom(html);
    const undo = installDom(document, window), g = /** @type {any} */ (globalThis), names = ['HTMLElement', 'MutationObserver'];
    const had = names.map(n => Object.getOwnPropertyDescriptor(g, n));
    for (const n of names) Object.defineProperty(g, n, { value: /** @type {any} */ (window)[n], configurable: true, writable: true });
    return { document, window, restore: () => { undo(); names.forEach((n, i) => { if (had[i]) Object.defineProperty(g, n, /** @type {any} */ (had[i])); else delete g[n]; }); } };
}

/** The Calendar as it stands mid-swipe: its controls, the month on screen between two waiting, and the stored copy. */
function page() {
    const { document, restore } = install(CONTROLS
        + `<main id="calendarDisplay">${panel(' carousel-panel')}${panel()}${panel(' carousel-panel')}</main><div id="calendarSnapshot">${STORED}</div>`);
    // What select-sheet.js draws over the name's select once the page runs: its face shows the current choice.
    const name = /** @type {HTMLElement} */ (document.querySelector('#navRow .control-group--stacked'));
    name.insertAdjacentHTML('beforeend', '<button type="button" class="fieldpick"><span class="fieldpick-face">Choose your name</span></button>');
    const prev = document.getElementById('prevMonth'), next = document.getElementById('nextMonth');
    let moves = 0;
    const back = document.getElementById('backToNow');
    const o = { prev, next, name, back, lastFocus: { el: null }, afterMove: () => { moves++; }, doc: document };
    /** The page redraws the month on screen, and places the controls again. */
    const redraw = () => {
        document.querySelector(LIVE)?.remove();
        byId(document, 'calendarDisplay').insertAdjacentHTML('beforeend', panel());
        placeMonthControls(o);
    };
    return { document, o, moves: () => moves, redraw, restore };
}

/** linkedom keeps no focus on a control it has moved, so the page's focus is played: `activeElement`, and what `.focus()`
 *  on each of `controls` changes. @param {Document} document @param {...(HTMLElement|null)} controls */
function playFocus(document, ...controls) {
    const focus = { on: /** @type {Element|null} */ (document.body) };
    Object.defineProperty(document, 'activeElement', { get: () => focus.on, configurable: true });
    for (const c of controls) if (c) c.focus = () => { focus.on = c; };
    return focus;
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
        const live = document.querySelector(LIVE);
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
    const { document, o, moves, redraw, restore } = page();
    try {
        placeMonthControls(o);
        redraw();
        const live = document.querySelector(LIVE);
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

// A MONTH THAT COULD NOT BE DRAWN KEEPS ITS CONTROLS. An error drawn alone, with no heading, leaves the ‹ › and the name picker
// out of the page for the rest of the visit: the reader can neither move the month nor pick another name.
test('a month whose render threw keeps the real ‹ › and name picker, in the error panel\'s heading', () => {
    const { document, o, restore } = page();
    try {
        placeMonthControls(o);
        byId(document, 'calendarDisplay').replaceChildren(buildRenderErrorPanel(11, 2026));   // what calendar-app.js's catch draws
        placeMonthControls(o);
        const live = document.querySelector(LIVE);
        assert.ok(live?.contains(o.prev) && live.contains(o.next) && live.contains(o.name), 'all three are back in the page');
        assert.equal(live?.querySelector('.calendar-error')?.getAttribute('role'), 'alert', 'the error is still said');
        assert.match(live?.querySelector('.month-year')?.textContent ?? '', /December 2026/, 'under the month it is for');
    } finally { restore(); }
});

// A month redrawn under a focused ‹ hands the focus back, but one redrawn while the reader has moved on, to the leave panel
// or a field, must not pull it to the arrow.
test('the arrow gets its focus back after a redraw, unless the reader has moved it somewhere else', () => {
    const { document, o, redraw, restore } = page();
    const focus = playFocus(document, o.prev);
    try {
        placeMonthControls(o);
        /** @type {any} */ (o.lastFocus).el = o.prev;
        focus.on = document.body;   // the redraw takes the arrow out of the page, and its focus with it
        redraw();
        assert.ok(focus.on === o.prev, 'nothing had focus: the ‹ has it back');
        const elsewhere = document.createElement('button');
        document.body.appendChild(elsewhere);
        focus.on = elsewhere;
        redraw();
        assert.ok(focus.on === elsewhere, 'the reader\'s focus stays where they put it');
    } finally { restore(); }
});

// THE WAY BACK TO NOW is a fourth control with one difference: this month draws no place for it. So pressed, it leaves the
// page with the month it was on, and a keyboard that pressed it is given Next rather than dropped to the page.
test('📍 Back to this month stands in another month\'s heading, an inert copy beside the screen, and hands its focus to Next', () => {
    const { document, o, restore } = page();
    const focus = playFocus(document, o.next), back = /** @type {HTMLElement} */ (o.back);
    try {
        const display = byId(document, 'calendarDisplay');
        const draw = (/** @type {boolean} */ away) => { display.innerHTML = panel(' carousel-panel', true) + panel('', away); placeMonthControls(o); };
        draw(true);
        assert.ok(display.querySelector('.calendar-container:not(.carousel-panel) .sp-sub')?.contains(back), 'the real one, on the name\'s line');
        const copy = display.querySelector('.carousel-panel .sp-ghost[data-slot="back"]');
        assert.ok(copy?.hasAttribute('inert') && !copy.id, 'a copy that does nothing beside the screen');
        assert.equal(back.textContent?.replace('📍', '').trim(), 'Back to this month');
        /** @type {any} */ (o.lastFocus).el = back;
        draw(false);
        assert.equal(back.isConnected, false, 'this month has no place for it');
        assert.ok(focus.on === o.next, 'and its focus went to Next');
        assert.equal(document.querySelector('.calendar-container:not(.carousel-panel) .back-now'), null, 'no copy left behind either');
    } finally { restore(); }
});

// A REAL CONTROL IS NEVER PUT IN A SECOND PLACE: with the ‹ already in the month on screen, a copy that
// appears there too is left a copy — the real one does not jump out of its place.
test('a real control already in the month on screen stays where it is', () => {
    const { document, o, moves, restore } = page();
    try {
        placeMonthControls(o);
        const head = /** @type {HTMLElement} */ (document.querySelector(`${LIVE} .calendar-header`));
        const where = o.prev?.nextSibling;
        head.insertAdjacentHTML('beforeend', '<span class="sp-ghost" data-slot="prev"></span>');
        placeMonthControls(o);
        assert.equal(o.prev?.nextSibling, where, 'the ‹ did not move');
        assert.equal(moves(), 1, 'and the page was not told of a move');
    } finally { restore(); }
});

// WATCHED WHERE A MONTH IS DRAWN, NOT THE WHOLE PAGE: the months' box and the stored copy's host are
// heard; an announcement, a tooltip's words, the drawer are not.
test('the watcher answers a month drawn in the page or a stored copy mounted, and nothing else', async () => {
    const { document, window, restore } = install(CONTROLS + '<div class="container"><main id="calendarDisplay"></main>'
        + '<div id="ariaAnnouncer"></div></div><div id="calTooltip"></div>');
    /** @type {any} */ (window).requestAnimationFrame = (/** @type {() => void} */ cb) => setTimeout(cb, 0);
    try {
        const name = /** @type {HTMLElement} */ (document.querySelector('#navRow .control-group--stacked'));
        const prev = document.getElementById('prevMonth'), next = document.getElementById('nextMonth');
        const back = document.getElementById('backToNow');
        initMonthHeads({ prev, next, name, back, doc: document });
        assert.equal(document.getElementById('backToNow'), null, 'out of the controls row at once: a first run draws that row');
        const tick = () => new Promise(r => setTimeout(r, 0));
        const display = byId(document, 'calendarDisplay');
        display.insertAdjacentHTML('beforeend', panel());
        await tick();
        assert.ok(prev && display.contains(prev), 'a month drawn in the page takes the real controls');
        await tick();   // the name line's fitting, which waits for the frame
        const realGet = document.getElementById.bind(document);
        let asked = 0;
        document.getElementById = (/** @type {string} */ id) => { asked++; return realGet(id); };
        byId(document, 'ariaAnnouncer').textContent = 'December 2026';
        byId(document, 'calTooltip').textContent = 'Late 14:00-22:30';
        asked = 0;
        await tick();
        assert.equal(asked, 0, 'an announcement and a tooltip run nothing');
        const copy = document.createElement('section');
        copy.id = 'calendarSnapshot';
        copy.innerHTML = STORED;
        /** @type {HTMLElement} */ (document.querySelector('.container')).appendChild(copy);
        await tick();
        assert.equal(copy.querySelectorAll('.sp-slot').length, 0, 'the stored copy, mounted in the lock slot, is filled');
        // Or a stored copy left up under the no-connection card keeps the stacking of the phone's old width.
        await tick();
        /** @type {string[]} */
        const fitted = [];
        document.getElementById = (/** @type {string} */ id) => { fitted.push(id); return realGet(id); };
        window.dispatchEvent(new window.Event('resize'));
        await tick();
        assert.deepEqual(fitted.sort(), ['calendarDisplay', 'calendarSnapshot'], 'a resize refits the months on screen and the stored copy');
    } finally { restore(); }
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
