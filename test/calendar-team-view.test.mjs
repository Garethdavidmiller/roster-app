// @ts-check
// @lane unit
/**
 * calendar-team-view.test.mjs — Team Week View's own rules, through the real `initTeamView`: what a row SAYS, which weeks
 * the arrows reach, what asks for the shown months again and what does not, and what a redraw leaves alone.
 * hidden-member-visibility.test.mjs executes the grid for WHO is drawn.
 *
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/calendar-team-view.test.mjs   (part of test:unit)
 *
 * The DOM is a stand-in with exactly what the module touches: `#calendarDisplay`, whose `innerHTML` the render writes whole,
 * and a node per selector the render then wires (a fresh set per render, as the real rebuild gives). Everybody given a
 * record here is invented, and served to the roster for the whole run. The clock is held at one Saturday.
 */
import './lib/london-clock.mjs';
import { test, describe, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';
import { inventedRow, serveInventedRows } from '../test-fixtures/invented-members.mjs';

/** A node the render wires: its listeners are kept, so a test can press it. @param {string} sel */
function fakeNode(sel) {
    /** @type {Record<string, Function[]>} */
    const on = {};
    return {
        sel, value: '', min: '', max: '', scrollLeft: 0, scrollTop: 0, scrollWidth: 0, scrollHeight: 0, clientWidth: 0, clientHeight: 0,
        style: {}, dataset: {}, hidden: false, classList: { toggle() {} },
        addEventListener(/** @type {string} */ t, /** @type {Function} */ fn) { (on[t] ||= []).push(fn); },
        removeEventListener() {},
        fire(/** @type {string} */ t, /** @type {any} */ e = {}) { for (const fn of on[t] || []) fn(e); },
        focus() { focused = sel; },
        querySelector: () => null,
        querySelectorAll: () => [],
        getBoundingClientRect: () => ({ left: 0, right: 0, width: 0 }),
    };
}
/** The selector whose node took focus last. @type {string|null} */
let focused = null;
/** @type {Map<string, any>} */
let nodes = new Map();
/** @type {Record<string, string>} */
const displayAttrs = {};
const display = {
    _html: '',
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = v; nodes = new Map(); },
    setAttribute(/** @type {string} */ k, /** @type {string} */ v) { displayAttrs[k] = v; },
    getAttribute(/** @type {string} */ k) { return displayAttrs[k] ?? null; },
    contains: () => false,
    addEventListener() {}, querySelectorAll: () => [],
    querySelector(/** @type {string} */ sel) { if (!nodes.has(sel)) nodes.set(sel, fakeNode(sel)); return nodes.get(sel); },
};
const { store } = installMemoryStorage();
const bodyClasses = new Set();
globalThis.document = /** @type {any} */ ({
    getElementById: (/** @type {string} */ id) => (id === 'calendarDisplay' ? display : null),
    querySelector: () => null,
    createElement: () => ({ id: '', textContent: '', remove() {} }),
    head: { appendChild() {} },
    body: { classList: { toggle: (/** @type {string} */ c, /** @type {boolean} */ on) => { if (on) bodyClasses.add(c); else bodyClasses.delete(c); } } },
    get activeElement() { return focused ? { id: focused } : null; },
});
// The scroll to today runs in a frame and measures a laid-out table; there is none here.
globalThis.requestAnimationFrame = /** @type {any} */ (() => 0);
// Focus is handed back by id after a repaint (`focusedControlId`), which asks whether focus is on an element.
globalThis.HTMLElement = /** @type {any} */ (class {});
// The week box's "more below" fade listens for the window's resize (overlay-panel-scroll.js).
globalThis.window = /** @type {any} */ ({ addEventListener() {}, removeEventListener() {} });

const { teamMembers, CONFIG, TEAM_GRADES } = await import('../roster-data.js');
const { formatISO } = await import('../date-format.js');
const { initTeamView } = await import('../calendar-team-view.js');
const { applyTeamViewChrome } = await import('../calendar-team-chrome.js');
const { noteKnowledge, forget } = await import('../calendar-data-state.js');
const { isChristmasLeaveDay } = await import('../christmas-leave.js');
const { CHRISTMAS_LEAVE_WORDS } = await import('../shift-words.js');

const XMAS = new Date(2026, 11, 25), BOXING = new Date(2026, 11, 26);   // a Friday and a Saturday
/** An invented main-line CEA, in the first week of the line that `fits`. @param {string} name @param {(row: any) => boolean} fits */
const onWeek = (name, fits) => {
    const row = Array.from({ length: CONFIG.MAIN_ROSTER_WEEKS }, (_, i) => inventedRow({ name, currentWeek: i + 1 })).find(fits);
    assert.ok(row, `no week of the main line fits ${name}`);
    return row;
};
const DUE = onWeek('Q. Example', r => isChristmasLeaveDay(r, XMAS)), RESTING = onWeek('R. Sample', r => !isChristmasLeaveDay(r, XMAS));
const DUE_BOXING = onWeek('S. Examiner', r => isChristmasLeaveDay(r, BOXING));
/** Started on a Wednesday, so the day before is no Sunday. */
const JOINER = inventedRow({ name: 'T. Sampleton', startDate: new Date(2026, 8, 9) });
serveInventedRows(teamMembers, [DUE, RESTING, DUE_BOXING, JOINER]);

const monthKey = (/** @type {number} */ y, /** @type {number} */ m) => `${y}-${m}`;
/** @type {Map<string, any>} */
let cache = new Map();
/** The months the grid asked the shared fetch for (`openOn`). @type {string[]} */
const asked = [];

/** Team View, every month it may need known. Every month the grid asks the SHARED fetch for is in `asked`, as "year-month".
 *  @param {number} year @param {number} month the month the Calendar shows @param {Record<string, any>} [more] other deps */
function view(year, month, grade = 'CEA', more = {}) {
    asked.length = 0;
    forget();
    for (let y = CONFIG.MIN_YEAR - 1; y <= CONFIG.MAX_YEAR + 1; y++) for (let m = 0; m < 12; m++) noteKnowledge([monthKey(y, m)], 'authoritative');
    const idx = teamMembers.findIndex(m => !m.hidden && m.role === grade);
    return initTeamView({
        rosterOverridesCache: cache, ensureOverridesCached: (/** @type {number} */ y, /** @type {number} */ m) => { asked.push(`${y}-${m}`); }, monthKey, clearFetchedMonth() {},
        getSelectedMemberIndex: () => idx, isFirstRun: () => false, renderCalendar() {},
        getDisplayedMonth: () => ({ year, month }), _pushOverlayState() {}, _clearOverlayHistory() {}, ...more,
    });
}
/** …opened on that month. @param {number} year @param {number} month */
function openOn(year, month, grade = 'CEA') {
    const tv = view(year, month, grade);
    tv.toggleTeamView();
    return tv;
}
/** The Sunday the grid is on, as the week jump's hidden date holds it. */
const weekShown = () => display.querySelector('#tvWeekDate').value;
const press = (/** @type {string} */ sel) => display.querySelector(sel).fire('click');
/** The cell a member's row draws for a date, as markup. @param {string} name @param {number} dayIndex 0 = Sunday */
const cellOf = (name, dayIndex) => {
    const row = display.innerHTML.split('<tr').find(r => r.includes(`class="tv-name-col">${name}<`)) ?? '';
    return row.split('<td').slice(1)[dayIndex] ?? '';
};
/** Walk the grid to the week that starts on `sunday`. @param {string} sunday ISO */
const goTo = (sunday) => {
    for (let i = 0; i < 60 && weekShown() < sunday; i++) press('#tvNextWeek');
    for (let i = 0; i < 60 && weekShown() > sunday; i++) press('#tvPrevWeek');
    assert.equal(weekShown(), sunday, 'premise: the grid is on the week asked for');
};
/** A saved change, as the cache holds it. @param {any} who @param {string} date @param {string} type @param {string} value */
const record = (who, date, type, value) => cache.set(`${who.name}|${date}`, { type, value, date, memberName: who.name });

const TODAY = new Date(2026, 10, 28, 9, 0);   // Saturday 28 November 2026
beforeEach(() => { cache = new Map(); store.clear(); focused = null; mock.timers.enable({ apis: ['Date'], now: TODAY }); });
afterEach(() => mock.timers.reset());

// CALENDAR_DATA.md 18: `renderTeamView` alone is a repaint, so a month released as old is read again only if the redraw asks.
describe('what asks for the shown week\'s months, and what draws from what is held', () => {
    /** The months asked for by `act`, Team View on the week of 27 December, which two months share. @param {(tv: any) => void} act */
    const askedBy = (act) => {
        const tv = openOn(2026, 11);
        goTo('2026-12-27');
        asked.length = 0;
        act(tv);
        return asked;
    };
    test('the page coming back into view asks for both months of the week shown', () => {
        assert.deepEqual(askedBy(tv => tv.refetchShownWeek()), ['2026-11', '2027-0']);
    });
    test('every way to a week asks for that week\'s: opened, restored, stepped, jumped to, and "Who’s on with me"', () => {
        openOn(2026, 11);
        assert.deepEqual(asked, ['2026-10', '2026-11'], 'opened, on the week that holds 1 December');
        view(2026, 11).restoreTeamView();
        assert.deepEqual(asked, ['2026-10'], 'restored, on this week');
        assert.deepEqual(askedBy(() => press('#tvNextWeek')), ['2027-0'], '›');
        assert.deepEqual(askedBy(() => press('#tvPrevWeek')), ['2026-11'], '‹');
        assert.deepEqual(askedBy(tv => tv.jumpToCurrentWeek()), ['2026-10'], '📍');
        assert.deepEqual(askedBy(() => { const box = display.querySelector('#tvWeekDate'); box.value = '2027-02-10'; box.fire('change'); }), ['2027-1'], 'the week picker');
        assert.deepEqual(askedBy(tv => tv.showWhoIsOn({ name: DUE.name, iso: '2026-12-02' })), ['2026-10', '2026-11'], 'the card');
    });
    test('a read landing draws from what is held, and asks for nothing', () => {
        assert.deepEqual(askedBy(tv => tv.refreshFromCache()), []);
    });
    test('on the month, a read landing and a return draw nothing', () => {
        const tv = view(2026, 11);
        display.innerHTML = 'the month';
        tv.refreshFromCache(); tv.refetchShownWeek();
        assert.deepEqual([display.innerHTML, asked], ['the month', []]);
    });
});

describe('A redraw nobody pressed for keeps the reader\'s place', () => {
    // On a day INSIDE the week drawn, the draw asks for a frame to scroll to today, and until that frame has run the week has
    // no place to keep (`placeHeld`): so both days are run, the second with its frame run as a browser runs it — after the
    // draw, on a box that is in the page.
    const IN_THE_WEEK = new Date(2027, 0, 13, 9, 0);         // Wednesday 13 January 2027: Team View opens on its week
    /** The place, the redraw, and the place and focus afterwards. @param {(tv: any) => void} redraw @param {string} [held] @param {Date} [today] */
    function after(redraw, held, today = TODAY) {
        const realFrame = globalThis.requestAnimationFrame, realGet = document.getElementById;
        const realElement = globalThis.HTMLElement, realContains = display.contains;
        /** @type {Function[]} */ const frames = [];
        globalThis.requestAnimationFrame = /** @type {any} */ ((/** @type {Function} */ fn) => { frames.push(fn); return 0; });
        globalThis.HTMLElement = /** @type {any} */ (Object);
        display.contains = () => true;
        mock.timers.setTime(today.getTime());
        /** @type {string[]} */ const given = [];
        try {
            const tv = openOn(2027, 0);
            document.getElementById = /** @type {any} */ ((/** @type {string} */ id) => (id === 'calendarDisplay' ? display
                : id === 'tvGone' ? null : { focus: () => given.push(id) }));
            const box = () => display.querySelector('.team-table-wrap');
            box().isConnected = true;
            const holdsToday = /tv-today-col/.test(display.innerHTML);
            for (const fn of frames.splice(0)) fn();
            Object.assign(box(), { scrollLeft: 180, scrollTop: 420 });
            focused = held ?? null;
            redraw(tv);
            return { left: box().scrollLeft, top: box().scrollTop, given, holdsToday };
        } finally {
            globalThis.requestAnimationFrame = realFrame; globalThis.HTMLElement = realElement;
            display.contains = realContains; document.getElementById = realGet;
        }
    }
    for (const [what, redraw] of /** @type {Array<[string, (tv: any) => void]>} */ ([
        ['a read landing', tv => tv.refreshFromCache()], ['the re-check, or the return to the app', tv => tv.refetchShownWeek()]])) {
        test(`${what}: across the days, down the names, and the keyboard`, () => {
            assert.deepEqual(after(redraw, 'tvPrevWeek'), { left: 180, top: 420, given: ['tvPrevWeek'], holdsToday: false });
            assert.deepEqual(after(redraw, 'tvGone').given, ['tvNextWeek'], 'the 📍 line gone with the date: › has the keyboard');
        });
        test(`${what}, in the week that holds today: the place the reader moved to after the scroll to today is kept`, () => {
            const got = after(redraw, 'tvPrevWeek', IN_THE_WEEK);
            assert.equal(got.holdsToday, true, 'premise: the week drawn holds today, so the draw asked for a frame to scroll to it');
            assert.deepEqual({ left: got.left, top: got.top, given: got.given }, { left: 180, top: 420, given: ['tvPrevWeek'] });
        });
    }
    test('a week the reader chose starts at the top of the names', () => {
        assert.equal(after(() => press('#tvNextWeek')).top, 0);
    });
    test('Try again hands the keyboard to the week\'s label, its own button having gone', () => {
        openOn(2027, 0); focused = null;
        press('#tvRetry');
        assert.equal(focused, '#tvWeekJump');
    });
});

// The rules are `dayShown`'s and are held where it is tested; held HERE is that this surface asks it, for the right day.
describe('a day in the week grid is the day the member\'s own calendar draws', () => {
    test('a record before a member\'s start date is not drawn, and one on their first day is', () => {
        for (const date of ['2026-09-08', '2026-09-09']) record(JOINER, date, 'annual_leave', 'AL');
        openOn(2026, 8);
        goTo('2026-09-06');
        assert.match(cellOf(JOINER.name, 3), /tv-al/, 'premise: the record on their first day is drawn');
        assert.doesNotMatch(cellOf(JOINER.name, 2), /tv-al/, 'a record dated before they joined was drawn');
    });

    test('Christmas Day 2026: a member the pattern had due at work is on Christmas leave, and one it had resting is resting', () => {
        openOn(2026, 11);
        goTo('2026-12-20');
        const cell = cellOf(DUE.name, XMAS.getDay());
        assert.match(cell, /tv-al/, 'Christmas leave was drawn as something else');
        assert.ok(cell.includes(`aria-label="${CHRISTMAS_LEAVE_WORDS}"`), `and it is named as Christmas leave, not as leave that was booked: ${cell}`);
        assert.match(cellOf(RESTING.name, XMAS.getDay()), /tv-rest/, 'a member resting by the pattern was given Christmas leave');
    });

    test('a leave record and an Other day saved on a Sunday are not drawn — Sundays are not contracted', () => {
        const onLeave = DUE, training = RESTING;
        // Sunday 8 November 2026 and the Monday after: the same two records on each.
        for (const date of ['2026-11-08', '2026-11-09']) { record(onLeave, date, 'annual_leave', 'AL'); record(training, date, 'other', 'TRG'); }
        openOn(2026, 10);
        goTo('2026-11-08');
        assert.match(cellOf(onLeave.name, 1), /tv-al/, 'premise: the Monday\'s leave is drawn');
        assert.match(cellOf(training.name, 1), /tv-other/, 'premise: the Monday\'s Other day is drawn');
        assert.doesNotMatch(cellOf(onLeave.name, 0), /tv-al/, 'annual leave was drawn on a Sunday');
        assert.doesNotMatch(cellOf(training.name, 0), /tv-other/, 'an Other day was drawn on a Sunday');
    });

    // From `shiftBadgeParts`, as the Calendar's badge is; 🪑 for an absence, never an illness face (GDPR).
    test('each kind of day wears the Calendar\'s own badge: its emoji, then its short word or its hours', () => {
        const DAYS = /** @type {const} */ ([['sick', 'SICK', '🪑 Absent', 'sick'], ['other', 'TRG', '🏷️ Train', 'other'], ['spare_shift', 'SPARE', '📋 Spare', 'spare'],
            ['shift', '06:20-14:20', '☀️ 06:20-14:20', 'early'], ['shift', '14:00-22:00', '🌙 14:00-22:00', 'late'], ['annual_leave', 'AL', '🏖️ AL', 'al']]);
        DAYS.forEach(([type, value], i) => record(DUE, `2026-11-${16 + i}`, type, value));
        openOn(2026, 10);
        goTo('2026-11-15');
        DAYS.forEach(([type, , text, cls], i) => {
            const cell = cellOf(DUE.name, 1 + i);
            assert.match(cell, new RegExp(`\\btv-${cls}\\b`), type);
            assert.ok(cell.includes(`>${text}<`), `${type}: ${cell}`);
        });
    });

    test('a rest day worked is SAID with its hours: the cell\'s words are all a screen reader has', () => {
        record(DUE, '2026-11-11', 'rdw', '07:00-15:00');
        openOn(2026, 10);
        goTo('2026-11-08');
        assert.ok(cellOf(DUE.name, 3).includes('aria-label="Rest Day Working 07:00-15:00"'), cellOf(DUE.name, 3));
    });

    test('a Spare turn saved on Boxing Day is not drawn: the day is what it would be with nothing recorded', () => {
        for (const date of ['2026-12-23', '2026-12-26']) record(DUE_BOXING, date, 'spare_shift', 'SPARE');
        openOn(2026, 11);
        goTo('2026-12-20');
        assert.match(cellOf(DUE_BOXING.name, 3), /tv-spare/, 'premise: the Wednesday\'s Spare turn is drawn');
        const cell = cellOf(DUE_BOXING.name, BOXING.getDay());
        assert.doesNotMatch(cell, /tv-spare/, 'a Spare turn was drawn on Boxing Day');
        assert.ok(cell.includes(`aria-label="${CHRISTMAS_LEAVE_WORDS}"`), `the day is the Christmas leave it would have been: ${cell}`);
    });
});

test('restored at load, it opens on the week a link named (`openOn`), and on this week without one', () => {
    const restored = (/** @type {Date|null} */ openOn) => { view(2026, 10, 'CEA', { openOn }).restoreTeamView(); return weekShown(); };
    assert.equal(restored(new Date(2027, 0, 5)), '2027-01-03', 'Tuesday 5 January');
    assert.equal(restored(null), '2026-11-22');
});

describe('the arrows stay inside the calendar’s years', () => {
    test('‹ reaches the week holding 1 January of the first year, and stops there', () => {
        openOn(CONFIG.MIN_YEAR, 0);
        const first = weekShown();
        assert.ok(first <= `${CONFIG.MIN_YEAR}-01-01`, `premise: it opens on the week holding 1 January (${first})`);
        press('#tvNextWeek');
        press('#tvPrevWeek');
        assert.equal(weekShown(), first, '‹ could not reach the week holding 1–6 January of the first year');
        press('#tvPrevWeek');
        assert.equal(weekShown(), first, '‹ went to a week wholly before the first year');
    });

    test('› never reaches a week that starts after the last year', () => {
        openOn(CONFIG.MAX_YEAR, 11);
        for (let i = 0; i < 8; i++) press('#tvNextWeek');
        assert.ok(weekShown().startsWith(`${CONFIG.MAX_YEAR}-12-`), `› went past the last year (${weekShown()})`);
    });
});

describe('a cell’s accessible name is escaped', () => {
    test('a value the app does not recognise cannot break out of its aria-label', () => {
        record(DUE, '2026-11-28', 'shift', 'SEE "MANAGER" <b>');
        openOn(2026, 10);
        const cell = cellOf(DUE.name, 6);
        assert.match(cell, /Not recognised/, 'premise: the value reaches the cell’s label');
        assert.doesNotMatch(cell, /"MANAGER"|<b>/, 'the value was written into the markup unescaped');
    });
});

describe('the display’s accessible name follows the view', () => {
    test('a team table is not announced as the monthly calendar, nor the calendar as a team table', () => {
        applyTeamViewChrome(true);
        assert.equal(displayAttrs['aria-label'], 'Team week roster');
        applyTeamViewChrome(false);
        assert.equal(displayAttrs['aria-label'], 'Monthly roster calendar');
    });
});

describe('the grade tabs answer Home and End', () => {
    test('End goes to the last grade and Home to the first, and focus follows', () => {
        openOn(2026, 10, 'CES');
        asked.length = 0;
        const tabs = TEAM_GRADES.map(g => ({ dataset: { grade: g } }));
        let at = 0;
        const list = display.querySelector('.grade-tabs');
        list.querySelectorAll = () => tabs;
        const key = (/** @type {string} */ k) => { let stopped = false; list.fire('keydown', { key: k, preventDefault: () => { stopped = true; } }); return stopped; };
        Object.defineProperty(globalThis.document, 'activeElement', { configurable: true, get: () => tabs[at] });
        try {
            assert.equal(key('End'), true, 'End was not taken by the tabs');
            assert.match(display.innerHTML, new RegExp(`aria-selected="true"[^>]*data-grade="${TEAM_GRADES[TEAM_GRADES.length - 1]}"`));
            assert.equal(focused, `.grade-tab[data-grade="${TEAM_GRADES[TEAM_GRADES.length - 1]}"]`);
            at = tabs.length - 1;
            assert.equal(key('Home'), true);
            assert.match(display.innerHTML, new RegExp(`aria-selected="true"[^>]*data-grade="${TEAM_GRADES[0]}"`));
            assert.equal(key('a'), false, 'a key the tabs do not use was taken');
            assert.deepEqual(asked, [], 'another grade of the same week was read again');
        } finally {
            Object.defineProperty(globalThis.document, 'activeElement', { configurable: true, get() { return focused ? { id: focused } : null; } });
        }
    });
});

test('a "Who’s on with" card for a date past the three weeks is not drawn — nor once the date comes in range', () => {
    const tv = openOn(2026, 10), christmasEve = { name: DUE.name, iso: '2026-12-24' };   // a Saturday: offered to 19 December
    tv.showWhoIsOn(christmasEve);
    assert.doesNotMatch(display.innerHTML, /id="tvOnWith"/, 'premise: 24 December is not offered on 28 November');
    mock.timers.setTime(new Date(2026, 10, 29, 9, 0).getTime());                          // the Sunday: offered to 26 December
    tv.refreshFromCache();
    assert.doesNotMatch(display.innerHTML, /id="tvOnWith"/, 'a card dropped for its date came back a day later');
    tv.showWhoIsOn(christmasEve);
    assert.match(display.innerHTML, /id="tvOnWith"/, 'premise: asked for again once offered, it is drawn');
});

test('the date turns, the week follows into a month nobody has read, and ONE repaint asks for it', () => {
    mock.timers.setTime(new Date(2026, 10, 28, 23, 59).getTime());
    const tv = openOn(2026, 10);
    assert.equal(weekShown(), '2026-11-22', 'premise: it opens on this week');
    asked.length = 0;
    mock.timers.setTime(new Date(2026, 10, 29, 0, 1).getTime());               // midnight: Sunday 29 November
    tv.followDate({ was: new Date(2026, 10, 28), now: new Date(2026, 10, 29), away: false });
    tv.refreshFromCache();                                                    // the coordinator's repaint
    assert.equal(weekShown(), '2026-11-29', 'premise: the week followed the date');
    assert.ok(asked.includes('2026-11'), `the week holding 1–5 December was drawn without asking for December (asked ${JSON.stringify(asked)})`);
    asked.length = 0;
    tv.refreshFromCache();                                                    // a later repaint: from the cache
    assert.deepEqual(asked, [], 'every repaint after it fetched again');
});
