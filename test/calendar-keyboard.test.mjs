// @ts-check
// @lane unit
/**
 * calendar-keyboard.test.mjs — the Calendar's keyboard grammar: the roving tabindex, the month jump
 * and the swipe-cooldown guard.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/calendar-keyboard.test.mjs   (part of test:unit)
 *
 * WHY THIS FILE EXISTS (v24.28 review). module-coverage-parity listed calendar-keyboard.js as
 * "driven by e2e/calendar.spec.js (arrow-key navigation and the hover tooltip)" (now calendar-swipe-redraw.spec.js and calendar-day-detail.spec.js). Half of that was
 * true: the tooltip and the Enter hand-over are driven there. No spec presses an arrow key or
 * PageUp/PageDown, so the roving tabindex — the only way a keyboard user moves around the month —
 * had no test at all, behind an exemption that said it did.
 *
 * The module needs a `document` and nothing else, so a hand-built one is enough: cells are objects
 * with the four members the handler touches, and the two sibling imports are mocked (calendar-swipe
 * pulls the whole renderer graph). What is asserted is the observable contract — which cell holds
 * tabindex 0 and focus afterwards, and which month button was clicked — not how it got there.
 */
import { test, describe, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

let cooldown = false;
mock.module('../calendar-swipe.js', { namedExports: { isSwipeCooldown: () => cooldown } });
const _realRosterData = await import('../roster-data.js?real');   // spread first: only what is named is replaced
/** Which payday each cut-off feeds, as a test sets it; none by default. @type {Record<string, string>} */
let paydayOf = {};
mock.module('../roster-data.js', { namedExports: { ..._realRosterData, paydayForCutoff: (/** @type {string} */ iso) => paydayOf[iso] ?? null } });

/** A calendar cell with exactly what the handler reads and writes. `stored`: a cell of the member's
 *  stored roster painted in the lock slot before access is decided — not inside #calendarDisplay. */
function cell(/** @type {number} */ i, { otherMonth = false, stored = false } = {}) {
    return {
        i,
        tabindex: '-1',
        dataset: /** @type {Record<string, string>} */ ({}),
        classList: { contains: (/** @type {string} */ c) => c === 'calendar-day' || (otherMonth && c === 'other-month') },
        closest: (/** @type {string} */ sel) => (sel === '#calendarDisplay' && !stored ? {} : null),
        setAttribute(/** @type {string} */ k, /** @type {string} */ v) { if (k === 'tabindex') this.tabindex = v; },
        focus() { doc.activeElement = this; },
    };
}

/** @type {any} */
let doc;
/** @type {(e: any) => void} */
let keydown;
/** @type {string[]} */
let clicked;
/** @type {any[]} */
let cells;

/** Every other document listener, by type — the tooltip's. @type {Record<string, Function[]>} */
const docListeners = {};
/** The tooltip element the module builds. @type {any} */
const tip = { id: '', hidden: true, textContent: '', style: {}, setAttribute() {},
              getBoundingClientRect: () => ({ width: 120, height: 24 }) };
globalThis.document = /** @type {any} */ ({
    addEventListener: (/** @type {string} */ type, /** @type {any} */ fn) => {
        if (type === 'keydown') keydown = fn; else (docListeners[type] ||= []).push(fn);
    },
    get activeElement() { return doc.activeElement; },
    querySelectorAll: () => cells,
    // What the page shortcuts look for: an open lightbox or the drawer (by selector), the Huddle viewer.
    querySelector: (/** @type {string} */ sel) => (doc.open.includes(sel) ? {} : null),
    getElementById: (/** @type {string} */ id) => (doc.gone.includes(id) ? null : { click: () => clicked.push(id),
        classList: { contains: (/** @type {string} */ c) => c === 'visible' && doc.open.includes(`#${id}`) } }),
    createElement: () => tip,
    body: { appendChild() {} },
});
doc = { activeElement: null, open: [], gone: [] };
// A device whose PRIMARY pointer is fine and hovers — a touchscreen laptop reports its trackpad.
globalThis.window = /** @type {any} */ ({ matchMedia: () => ({ matches: true }), innerWidth: 1280, innerHeight: 800 });

const { initCalendarKeyboard, initCalendarTooltip, initCalendarShortcuts } = await import('../calendar-keyboard.js');
/** @type {any[]} */
const opened = [];

// The page's shortcuts, wired as calendar-app.js wires them — and FIRST, as there. The harness keeps
// one keydown listener at a time, so each is put back where its own tests press it.
/** What the shortcuts did, in order. @type {string[]} */
const acted = [];
const page = { access: 'named', team: false, firstRun: false };
initCalendarShortcuts({
    getAccessType: () => page.access,
    isTeamViewMode: () => page.team,
    isFirstRun: () => page.firstRun,
    jumpToCurrentWeek: () => acted.push('this week'),
    goToToday: () => acted.push('today'),
    print: () => acted.push('print'),
});
const shortcutKeydown = keydown;
/** Every payslip the grid asked the Pay Calculator for, and whether the page takes the jump (it declines on a
 *  colleague's calendar). @type {string[]} */
const jumps = [];
let jumpTaken = false;
initCalendarKeyboard({ navigateToPaycalc: (/** @type {string} */ payday) => { jumps.push(payday); return jumpTaken; },
    openDayDetail: c => opened.push(c) });

/** Press `key`, with any modifiers held, and report whether the default was prevented.
 *  @param {string} key @param {{ ctrlKey?: boolean, altKey?: boolean, metaKey?: boolean }} [held] */
function press(key, held = {}) {
    let prevented = false;
    keydown({ key, ...held, preventDefault: () => { prevented = true; } });
    return prevented;
}

beforeEach(() => {
    cooldown = false;
    clicked = [];
    opened.length = 0;
    jumps.length = 0; jumpTaken = false; paydayOf = {};
    cells = Array.from({ length: 30 }, (_, i) => cell(i));
    cells[10].tabindex = '0';
    doc.activeElement = cells[10];
});

describe('arrow keys move the ONE tabbable cell (roving tabindex)', () => {
    for (const [key, to] of /** @type {const} */ ([['ArrowRight', 11], ['ArrowLeft', 9], ['ArrowDown', 17], ['ArrowUp', 3]])) {
        test(`${key} moves focus and tabindex 0 from day 10 to day ${to}`, () => {
            assert.equal(press(key), true, 'the page must not scroll under an arrow that moved focus');
            assert.equal(doc.activeElement, cells[to]);
            assert.equal(cells[to].tabindex, '0');
            assert.equal(cells[10].tabindex, '-1', 'the old cell must leave the tab order, or Tab lands on two days');
            assert.equal(cells.filter(c => c.tabindex === '0').length, 1);
        });
    }

    test('off the edge of the month nothing moves, and the key is left to the page', () => {
        doc.activeElement = cells[2];
        assert.equal(press('ArrowUp'), false);
        assert.equal(doc.activeElement, cells[2]);
    });

    test('mid-swipe the move is swallowed — the grid under the focus is about to be replaced', () => {
        cooldown = true;
        press('ArrowRight');
        assert.equal(doc.activeElement, cells[10]);
        assert.equal(cells[11].tabindex, '-1');
    });
});

// THE FOCUSED DAY'S OWN MONTH (the Calendar audit's D2, 16 Dec 2026): while a finger rests on the grid the months either
// side are parked in the page, and the stored copy may be drawn too, so a document-wide list ran on into their days.
describe('the arrows step through the focused day\'s own month, never a month parked beside it', () => {
    // Drawn in a real DOM (test/fake-dom.mjs): the month on screen and the next month parked beside it, both in the page.
    test('→ on the month\'s last day goes nowhere, though the parked next month\'s days are in the page', async () => {
        const { domFrom } = await import('./fake-dom.mjs');
        const days = (/** @type {number} */ n, /** @type {number} */ from) => Array.from({ length: n }, (_, i) => `<div class="calendar-day" tabindex="-1" data-n="${from + i}"></div>`).join('');
        // The days of the next month that fill the last week's row: in this month's own grid, and never a stop.
        const filler = '<div class="calendar-day other-month" tabindex="-1"></div>'.repeat(5);
        const { document: page } = domFrom('<main id="calendarDisplay">'
            + `<div class="calendar-container"><div class="calendar-grid">${days(30, 0)}${filler}</div></div>`
            + `<div class="calendar-container carousel-panel"><div class="calendar-grid">${days(31, 100)}</div></div></main>`);
        const all = /** @type {any[]} */ ([...page.querySelectorAll('.calendar-day')]);
        for (const c of all) c.focus = () => { doc.activeElement = c; };
        cells = all;   // what a document-wide query of the page finds
        const last = all[29];
        last.setAttribute('tabindex', '0');
        doc.activeElement = last;
        assert.equal(press('ArrowRight'), false, 'off the edge of the month, the row\'s filler days included: the key is left to the page');
        assert.ok(doc.activeElement === last, 'focus did not step into a month nobody can see');
        assert.ok(all.slice(30).every(c => c.getAttribute('tabindex') === '-1'));
        assert.equal(press('ArrowLeft'), true);
        assert.ok(doc.activeElement === all[28], 'within its own month it moves as ever');
    });
});

describe('PageUp / PageDown jump a month through the same buttons a pointer uses', () => {
    test('PageDown clicks #nextMonth, PageUp clicks #prevMonth', () => {
        assert.equal(press('PageDown'), true);
        assert.equal(press('PageUp'), true);
        assert.deepEqual(clicked, ['nextMonth', 'prevMonth']);
    });

    test('a redraw takes the buttons out of the page for a moment: a key pressed then still moves the month', () => {
        press('PageDown'); press('PageUp');   // each has been found once
        clicked = [];
        doc.gone = ['prevMonth', 'nextMonth'];
        try {
            press('PageDown'); press('PageUp');
            assert.deepEqual(clicked, ['nextMonth', 'prevMonth'], 'the key was swallowed while the month was redrawn');
        } finally { doc.gone = []; }
    });
});

describe('the handler only answers for a focused day of THIS month', () => {
    test('a focused other-month cell is ignored entirely', () => {
        cells[10] = cell(10, { otherMonth: true });
        doc.activeElement = cells[10];
        assert.equal(press('ArrowRight'), false);
        assert.equal(press('PageDown'), false);
        assert.deepEqual(clicked, []);
    });

    test('focus outside the grid is ignored — the Calendar does not steal page keys', () => {
        doc.activeElement = { classList: { contains: () => false } };
        assert.equal(press('PageDown'), false);
        assert.deepEqual(clicked, []);
    });

    test('Enter on an ordinary day opens that day\'s panel', () => {
        press('Enter');
        assert.deepEqual(opened, [cells[10]]);
    });

    // WHICH PAYSLIP (test audit, 22 Dec 2026). A cut-off is not a payday: its jump goes to the payday it FEEDS, and with
    // that hand-over broken — the cut-off's own date passed on — every test here and in the browser stayed green.
    test('Enter on your own payday opens the Pay Calculator on that payslip, and on a cut-off on the payday it feeds', () => {
        jumpTaken = true;
        cells[10].dataset.paydayIso = '2026-11-20';
        press('Enter');
        assert.deepEqual(jumps, ['2026-11-20']);
        assert.deepEqual(opened, [], 'the day panel opened under a jump that was taken');
        jumps.length = 0; delete cells[10].dataset.paydayIso;
        cells[10].dataset.cutoffIso = '2026-11-14'; paydayOf = { '2026-11-14': '2026-11-20' };
        press('Enter');
        assert.deepEqual(jumps, ['2026-11-20'], 'a cut-off opened the calculator on its own date, which is no payslip');
        assert.deepEqual(opened, []);
    });

    test('a jump the page declines (a colleague\'s calendar) falls through to the day panel, on a payday and on a cut-off', () => {
        cells[10].dataset.paydayIso = '2026-11-20';
        press('Enter');
        cells[11].dataset.cutoffIso = '2026-11-14'; paydayOf = { '2026-11-14': '2026-11-20' };
        doc.activeElement = cells[11];
        press('Enter');
        assert.deepEqual(jumps, ['2026-11-20', '2026-11-20'], 'premise: both were asked for');
        assert.deepEqual(opened, [cells[10], cells[11]], 'Enter was a dead key on a colleague\'s pay day');
    });

    // A BROWSER CHORD IS THE BROWSER'S (whole-app check, Dec 2026): Alt+← is Back, Ctrl+PageDown the next tab and
    // Ctrl+Enter a form's submit, and with a day focused the grid took each — focus moved, the month changed, a panel opened.
    for (const [key, held] of /** @type {const} */ ([['ArrowLeft', { altKey: true }], ['PageDown', { ctrlKey: true }],
        ['PageUp', { altKey: true }], ['Enter', { ctrlKey: true }], [' ', { metaKey: true }], ['ArrowDown', { metaKey: true }]])) {
        test(`${Object.keys(held)[0].replace('Key', '')}+${key === ' ' ? 'Space' : key} on a focused day is left to the browser`, () => {
            assert.equal(press(key, held), false, 'nothing prevented');
            assert.equal(doc.activeElement, cells[10], 'focus did not move');
            assert.deepEqual(clicked, [], 'the month did not change');
            assert.deepEqual(opened, [], 'no day panel opened');
        });
    }
});

describe('the stored copy before the grant is READ, never used (whole-app review, Oct 2026)', () => {
    // Since v24.59 the member's own stored roster can be painted in the lock slot with real day
    // cells. PageUp/Down clicked the hidden month buttons and Enter opened a day panel behind the
    // lock card; the arrows must still move, so a screen-reader user can read it.
    beforeEach(() => {
        cells = Array.from({ length: 30 }, (_, i) => cell(i, { stored: true }));
        cells[10].tabindex = '0';
        doc.activeElement = cells[10];
    });

    test('PageDown, PageUp and Enter do nothing, and leave the key to the page', () => {
        assert.equal(press('PageDown'), false);
        assert.equal(press('PageUp'), false);
        assert.equal(press('Enter'), false);
        assert.equal(press(' '), false);
        assert.deepEqual(clicked, []);
        assert.deepEqual(opened, []);
    });

    test('the arrows still move between its cells', () => {
        assert.equal(press('ArrowRight'), true);
        assert.equal(doc.activeElement, cells[11]);
    });
});

describe('the hover tooltip is a MOUSE\'s preview, never a finger\'s', () => {
    // The media query is about the device's PRIMARY pointer, and a touchscreen laptop answers for its
    // trackpad — so a finger on the screen fired the compatibility mouseover every tap is followed by,
    // and the tip stuck where the finger had been. Pointer events name the input that moved.
    initCalendarTooltip();
    const day = { dataset: { tooltip: 'Early shift 06:00-14:00 · Payday' } };
    const over = (/** @type {any} */ target) => { for (const fn of docListeners.mouseover || []) fn({ target }); };
    const pointer = (/** @type {string} */ pointerType) => { for (const fn of docListeners.pointerover || []) fn({ pointerType }); };
    const onDay = { closest: (/** @type {string} */ sel) => (sel === '.calendar-day[data-tooltip]' ? day : null) };

    test('a mouse over a day shows the day\'s line (premise: the tip works at all)', () => {
        tip.hidden = true;
        pointer('mouse');
        over(onDay);
        assert.equal(tip.hidden, false);
        assert.equal(tip.textContent, day.dataset.tooltip);
    });

    test('a finger on the same day leaves it down, and takes down one a mouse left up', () => {
        pointer('mouse');
        over(onDay);
        assert.equal(tip.hidden, false, 'premise: the mouse put it up');
        pointer('touch');   // the tap's own pointer events come first…
        assert.equal(tip.hidden, true, 'a touch left the mouse\'s tip standing');
        over(onDay);        // …then the compatibility mouseover every tap is followed by
        assert.equal(tip.hidden, true, 'a tap on a touchscreen laptop put the hover tip up');
    });

    test('a mouseover with no move after it places the tip at THIS pointer', () => {
        // A panel closing under a still pointer sends a mouseover and no mousemove: the tip came back where the
        // last move had left it, one day's line over another day's cell.
        const move = (/** @type {any} */ e) => { for (const fn of docListeners.mousemove || []) fn(e); };
        pointer('mouse');
        move({ target: onDay, clientX: 100, clientY: 100 });
        assert.equal(tip.style.left, '114px', 'premise: a move places the tip');
        tip.hidden = true;                                   // a panel opened over the grid
        for (const fn of docListeners.mouseover || []) fn({ target: onDay, clientX: 600, clientY: 300 });
        assert.equal(tip.hidden, false);
        assert.equal(tip.style.left, '614px', 'the tip stayed where the last move left it');
        assert.equal(tip.style.top, '316px');
    });

    test('a move onto another day changes the line to that day\'s, and the tip stays inside the window', () => {
        const other = { dataset: { tooltip: 'Annual Leave' } };
        const onOther = { closest: (/** @type {string} */ sel) => (sel === '.calendar-day[data-tooltip]' ? other : null) };
        const move = (/** @type {any} */ e) => { for (const fn of docListeners.mousemove || []) fn(e); };
        pointer('mouse');
        over(onDay);
        assert.equal(tip.textContent, day.dataset.tooltip, 'premise');
        // No mouseover: a month change draws a new grid under a pointer that then moves.
        move({ target: onOther, clientX: 1270, clientY: 790 });
        assert.equal(tip.textContent, 'Annual Leave', 'the last month\'s line stood over this month\'s day');
        assert.deepEqual([tip.style.left, tip.style.top], ['1152px', '768px'], 'drawn past the edge of the window');
    });

    test('the pointer leaving the window takes the tip down; moving between days inside it does not (the audit\'s D10)', () => {
        const out = (/** @type {any} */ relatedTarget) => { for (const fn of docListeners.mouseout || []) fn({ relatedTarget }); };
        pointer('mouse');
        over(onDay);
        out({});
        assert.equal(tip.hidden, false, 'a move to another element is answered by its own mouseover');
        out(null);
        assert.equal(tip.hidden, true, 'nowhere to go: the pointer has left the window');
    });
});

// ── THE PAGE'S SHORTCUTS (initCalendarShortcuts, moved from calendar-app.js on 25 Nov 2026) ──────
//
// Month navigation is written ONCE: ← → press the same #prevMonth / #nextMonth a pointer does, as
// PageUp/PageDown above, so the button's own guards (the year boundary, the first run, the swipe) are
// the key's. Before the move the key restated the button's body beside it.
describe('the page shortcuts press the page\'s own controls', () => {
    /** Press a page shortcut. @param {string} key @param {Record<string, any>} [extra] */
    const shortcut = (key, extra = {}) => shortcutKeydown({ key, target: { tagName: 'DIV', closest: () => null }, ...extra });
    beforeEach(() => {
        acted.length = 0;
        Object.assign(page, { access: 'named', team: false, firstRun: false });
        doc.open = [];
        doc.activeElement = { classList: { contains: () => false } };   // focus on the page, not a day
    });

    test('← and → click Prev and Next; T goes to today; P prints', () => {
        shortcut('ArrowLeft');
        shortcut('ArrowRight');
        assert.deepEqual(clicked, ['prevMonth', 'nextMonth'], 'the arrows press the buttons, never move the month themselves');
        shortcut('t'); shortcut('T'); shortcut('p');
        assert.deepEqual(acted, ['today', 'today', 'print']);
    });

    test('with a day focused the arrows are the grid\'s, not the month\'s', () => {
        doc.activeElement = cells[10];
        shortcut('ArrowLeft'); shortcut('ArrowRight');
        assert.deepEqual(clicked, []);
    });

    test('in Team View the arrows change the WEEK and T is this week', () => {
        page.team = true;
        shortcut('ArrowLeft'); shortcut('ArrowRight'); shortcut('t'); shortcut('p');
        assert.deepEqual(clicked, ['tvPrevWeek', 'tvNextWeek']);
        assert.deepEqual(acted, ['this week'], 'P is not Team View\'s');
    });

    test('…except inside the week table, where ← → scroll it — and T is still this week', () => {
        page.team = true;
        const target = { tagName: 'DIV', closest: (/** @type {string} */ s) => (s === '#gradeTabPanel' ? {} : null) };
        shortcut('ArrowLeft', { target }); shortcut('ArrowRight', { target });
        assert.deepEqual(clicked, []);
        shortcut('t', { target });
        assert.deepEqual(acted, ['this week']);
    });

    test('nothing moves the month behind a lock, an input, an overlay, a swipe, a chord or the first-run prompt', () => {
        /** @type {Array<[string, () => void, Record<string, any>?]>} */
        const refusals = [
            ['access lost', () => { page.access = 'none'; }],
            ['first run', () => { page.firstRun = true; }],
            ['a swipe settling', () => { cooldown = true; }],
            ['a lightbox open', () => { doc.open = ['.lb-overlay.visible']; }],
            ['the drawer open', () => { doc.open = ['.nav-panel.open']; }],
            ['the Huddle open', () => { doc.open = ['#huddleViewer']; }],
            ['the set-password step open', () => { doc.open = ['#pwForceOverlay.visible']; }],
            ['typing in a box', () => {}, { target: { tagName: 'INPUT', closest: () => null } }],
            ['in a select', () => {}, { target: { tagName: 'SELECT', closest: () => null } }],
            ['Ctrl held', () => {}, { ctrlKey: true }],
            ['Alt held', () => {}, { altKey: true }],
            ['taken already', () => {}, { defaultPrevented: true }],
        ];
        for (const [why, arrange, extra] of refusals) {
            Object.assign(page, { access: 'named', team: false, firstRun: false });
            doc.open = []; cooldown = false; clicked = []; acted.length = 0;
            arrange();
            for (const key of ['ArrowLeft', 'ArrowRight', 't', 'p']) shortcut(key, extra);
            assert.deepEqual([clicked, acted], [[], []], `a key acted with ${why}`);
        }
    });
});
