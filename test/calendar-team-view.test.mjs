// @ts-check
// @lane unit
/**
 * calendar-team-view.test.mjs — Team Week View's own rules, through the real `initTeamView`, that nothing else ran
 * (the panels audit, 16 Dec 2026 — G9 to G12, G14 and D9). hidden-member-visibility.test.mjs executes the grid for
 * WHO is drawn; this executes what a row SAYS and where the arrows may go:
 *
 *   · an override dated before a member's start date is not drawn (the calendar's twin is pinned elsewhere);
 *   · ‹ reaches the week holding 1–6 January of the first year (its clamp is on the week's END), and › never
 *     reaches a week that starts after the last year;
 *   · a cell's accessible name is escaped — it can carry a value Firestore holds that the app does not recognise;
 *   · the display's accessible name follows the view (calendar-team-chrome.js);
 *   · the grade tabs answer Home and End, as the ARIA tabs pattern does;
 *   · a "Who’s on with" card for a date it is not offered for is dropped, so a later day does not bring it back (D5).
 *
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/calendar-team-view.test.mjs   (part of test:unit)
 *
 * The DOM is a stand-in with exactly what the module touches: `#calendarDisplay`, whose `innerHTML` the render
 * writes whole, and a node per selector the render then wires (a fresh set per render, as the real rebuild gives).
 * Every member is the real roster's; the override values are invented.
 */
import { test, describe, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';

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
    querySelector(/** @type {string} */ sel) { if (!nodes.has(sel)) nodes.set(sel, fakeNode(sel)); return nodes.get(sel); },
};
const store = new Map();
globalThis.localStorage = /** @type {any} */ ({
    getItem: (/** @type {string} */ k) => (store.has(k) ? store.get(k) : null),
    setItem: (/** @type {string} */ k, /** @type {string} */ v) => { store.set(k, String(v)); },
    removeItem: (/** @type {string} */ k) => { store.delete(k); },
    key: (/** @type {number} */ i) => [...store.keys()][i] ?? null,
    get length() { return store.size; },
});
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
const { formatISO, parseISODate, sundayOf } = await import('../date-format.js');
const { initTeamView } = await import('../calendar-team-view.js');
const { applyTeamViewChrome } = await import('../calendar-team-chrome.js');
const { noteKnowledge, forget } = await import('../calendar-data-state.js');
const { isChristmasLeaveDay } = await import('../christmas-leave.js');
const { CHRISTMAS_LEAVE_WORDS } = await import('../shift-words.js');

const monthKey = (/** @type {number} */ y, /** @type {number} */ m) => `${y}-${m}`;
/** @type {Map<string, any>} */
let cache = new Map();
/** The months the grid asked the shared fetch for (`openOn`). @type {string[]} */
const asked = [];

/** Team View opened on `month` of `year`, every month it may need known. Every month the grid asks the SHARED fetch
 *  for is recorded in `asked`, as "year-month".
 *  @param {number} year @param {number} month */
function openOn(year, month, grade = 'CEA') {
    asked.length = 0;
    forget();
    for (let y = CONFIG.MIN_YEAR - 1; y <= CONFIG.MAX_YEAR + 1; y++) for (let m = 0; m < 12; m++) noteKnowledge([monthKey(y, m)], 'authoritative');
    const idx = teamMembers.findIndex(m => !m.hidden && m.role === grade);
    const tv = initTeamView({
        rosterOverridesCache: cache, ensureOverridesCached: (/** @type {number} */ y, /** @type {number} */ m) => { asked.push(`${y}-${m}`); }, monthKey, clearFetchedMonth() {},
        getSelectedMemberIndex: () => idx, isFirstRun: () => false, renderCalendar() {},
        getDisplayedMonth: () => ({ year, month }), _pushOverlayState() {}, _clearOverlayHistory() {},
    });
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

beforeEach(() => { cache = new Map(); store.clear(); focused = null; });

describe('A redraw nobody pressed for keeps the reader\'s place (whole-app audit, 22 Dec 2026)', () => {
    // THE DATE IS PINNED (test audit, 22 Dec 2026). The week opened is January 2027's, and with the real clock these
    // failed from Sunday 27 December 2026 to 31 January 2027: on those days today is IN the week drawn, so the draw
    // asks for a frame to scroll to today, and until that frame has run the week has no place to keep (`placeHeld`).
    // The stand-in box was never `isConnected`, so that frame gave up and the week waited for good. Both days are
    // run now, each on a clock of its own: a day outside the week, and a day inside it with the frame run as a
    // browser runs it — after the draw, on a box that is in the page.
    const OUTSIDE_THE_WEEK = new Date(2026, 10, 28, 9, 0);   // Saturday 28 November 2026
    const IN_THE_WEEK = new Date(2027, 0, 13, 9, 0);         // Wednesday 13 January 2027: Team View opens on its week
    /** The place, the redraw, and the place and focus afterwards. @param {(tv: any) => void} redraw @param {string} [held] @param {Date} [today] */
    function after(redraw, held, today = OUTSIDE_THE_WEEK) {
        const realFrame = globalThis.requestAnimationFrame, realGet = document.getElementById;
        const realElement = globalThis.HTMLElement, realContains = display.contains;
        // The frame runs once the draw is done and its box is in the page, as the browser's would before anybody
        // could scroll.
        /** @type {Function[]} */ const frames = [];
        globalThis.requestAnimationFrame = /** @type {any} */ ((/** @type {Function} */ fn) => { frames.push(fn); return 0; });
        globalThis.HTMLElement = /** @type {any} */ (Object);
        display.contains = () => true;
        mock.timers.enable({ apis: ['Date'], now: today });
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
            mock.timers.reset();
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

describe('G9 — an override before a member’s start date is not drawn', () => {
    test('a record on the day before they joined draws their base roster, and on their first day it is drawn', () => {
        const joiner = teamMembers.find(m => !m.hidden && TEAM_GRADES.includes(m.role) && m.startDate instanceof Date && m.startDate.getDay() >= 2);
        assert.ok(joiner, 'premise: a current team-grade member who started Tuesday to Saturday, so the day before is no Sunday');
        const start = /** @type {Date} */ (joiner.startDate);
        const before = new Date(start.getFullYear(), start.getMonth(), start.getDate() - 1);
        for (const d of [before, start]) cache.set(`${joiner.name}|${formatISO(d)}`, { type: 'annual_leave', value: 'AL', date: formatISO(d), memberName: joiner.name });
        openOn(start.getFullYear(), start.getMonth(), joiner.role);
        // The week the month opens on may not hold the start date: walk to it.
        for (let i = 0; i < 6 && weekShown() > formatISO(start); i++) press('#tvPrevWeek');
        const weekEnd = () => { const d = parseISODate(weekShown()); d.setDate(d.getDate() + 6); return formatISO(d); };
        for (let i = 0; i < 6 && weekEnd() < formatISO(start); i++) press('#tvNextWeek');
        assert.match(cellOf(joiner.name, start.getDay()), /tv-al/, 'premise: the record on their first day is drawn');
        assert.doesNotMatch(cellOf(joiner.name, before.getDay()), /tv-al/, 'a record dated before they joined was drawn');
    });
});

// ── THE WEEK GRID DRAWS A DAY AS THE MEMBER'S OWN CALENDAR DOES (test audit, 22 Dec 2026) ──────────────────────────
// The rules are `resolveDayShift`'s and are held where it is tested. What nothing held was THIS surface's call of it
// (`effectiveDay`): whether the day is a Sunday, whether the pattern had the member due at work at Christmas, and
// whether the day is one of the two Christmas days are three arguments the grid works out for itself. Measured: with
// each one in turn handed over as "no", this file, the "On with" card's, the overlap's and Christmas leave's own
// suite all passed — a colleague's leave record on a Sunday was drawn, Christmas leave was drawn as a day off, and a
// Spare turn was drawn on Boxing Day — and so did the grid's own browser spec (e2e/calendar-team-view.spec.js, in
// Chromium) with all three "no" at once. G9 above is the same call's fourth argument (the start date), and the only
// one that was held.
describe('a day in the week grid is the day the member\'s own calendar draws', () => {
    /** Walk the grid to the week that starts on `sunday`. @param {string} sunday ISO */
    const goTo = (sunday) => {
        for (let i = 0; i < 60 && weekShown() < sunday; i++) press('#tvNextWeek');
        for (let i = 0; i < 60 && weekShown() > sunday; i++) press('#tvPrevWeek');
        assert.equal(weekShown(), sunday, 'premise: the grid is on the week asked for');
    };
    const CEAS = teamMembers.filter(m => !m.hidden && m.role === 'CEA' && !m.startDate);
    const record = (/** @type {string} */ name, /** @type {string} */ date, /** @type {string} */ type, /** @type {string} */ value) =>
        cache.set(`${name}|${date}`, { type, value, date, memberName: name });

    test('Christmas Day 2026: a member the pattern had due at work is on Christmas leave, and one it had resting is resting', () => {
        const xmas = new Date(2026, 11, 25);   // a Friday
        const due = CEAS.find(m => isChristmasLeaveDay(m, xmas)), resting = CEAS.find(m => !isChristmasLeaveDay(m, xmas));
        assert.ok(due && resting, 'premise: the CEA lines hold one of each on 25 December 2026');
        openOn(2026, 11);
        goTo('2026-12-20');
        const cell = cellOf(due.name, xmas.getDay());
        assert.match(cell, /tv-al/, 'Christmas leave was drawn as something else');
        assert.ok(cell.includes(`aria-label="${CHRISTMAS_LEAVE_WORDS}"`), `and it is named as Christmas leave, not as leave that was booked: ${cell}`);
        assert.match(cellOf(resting.name, xmas.getDay()), /tv-rest/, 'a member resting by the pattern was given Christmas leave');
    });

    test('a leave record and an Other day saved on a Sunday are not drawn — Sundays are not contracted', () => {
        const [onLeave, training] = CEAS;
        // Sunday 8 November 2026 and the Monday after: the same two records on each.
        for (const date of ['2026-11-08', '2026-11-09']) { record(onLeave.name, date, 'annual_leave', 'AL'); record(training.name, date, 'other', 'TRG'); }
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
        DAYS.forEach(([type, value], i) => record(CEAS[0].name, `2026-11-${16 + i}`, type, value));
        openOn(2026, 10);
        goTo('2026-11-15');
        DAYS.forEach(([type, , text, cls], i) => {
            const cell = cellOf(CEAS[0].name, 1 + i);
            assert.match(cell, new RegExp(`\\btv-${cls}\\b`), type);
            assert.ok(cell.includes(`>${text}<`), `${type}: ${cell}`);
        });
    });

    test('a rest day worked is SAID with its hours: the cell\'s words are all a screen reader has', () => {
        record(CEAS[0].name, '2026-11-11', 'rdw', '07:00-15:00');
        openOn(2026, 10);
        goTo('2026-11-08');
        assert.ok(cellOf(CEAS[0].name, 3).includes('aria-label="Rest Day Working 07:00-15:00"'), cellOf(CEAS[0].name, 3));
    });

    test('a Spare turn saved on Boxing Day is not drawn: the day is what it would be with nothing recorded', () => {
        const boxing = new Date(2026, 11, 26);   // a Saturday
        const who = /** @type {typeof CEAS[number]} */ (CEAS.find(m => isChristmasLeaveDay(m, boxing)));
        assert.ok(who, 'premise: a CEA the pattern had due at work on Boxing Day 2026');
        for (const date of ['2026-12-23', '2026-12-26']) record(who.name, date, 'spare_shift', 'SPARE');
        openOn(2026, 11);
        goTo('2026-12-20');
        assert.match(cellOf(who.name, 3), /tv-spare/, 'premise: the Wednesday\'s Spare turn is drawn');
        const cell = cellOf(who.name, boxing.getDay());
        assert.doesNotMatch(cell, /tv-spare/, 'a Spare turn was drawn on Boxing Day');
        assert.ok(cell.includes(`aria-label="${CHRISTMAS_LEAVE_WORDS}"`), `the day is the Christmas leave it would have been: ${cell}`);
    });
});

test('restored at load, it opens on the week a link named (`openOn`), and on this week without one', () => {
    const restored = (/** @type {Date|null} */ openOn) => {
        initTeamView({ rosterOverridesCache: cache, ensureOverridesCached() {}, monthKey, clearFetchedMonth() {}, getSelectedMemberIndex: () => 0,
            isFirstRun: () => false, renderCalendar() {}, openOn, _pushOverlayState() {}, _clearOverlayHistory() {} }).restoreTeamView();
        return weekShown();
    };
    assert.equal(restored(new Date(2027, 0, 5)), '2027-01-03', 'Tuesday 5 January');
    assert.equal(restored(null), sundayOf(formatISO(new Date())));
});

describe('G10/G11 — the arrows stay inside the calendar’s years', () => {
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

describe('G12 — a cell’s accessible name is escaped', () => {
    test('a value the app does not recognise cannot break out of its aria-label', () => {
        const who = teamMembers.find(m => !m.hidden && m.role === 'CEA');
        assert.ok(who);
        const today = new Date();
        cache.set(`${who.name}|${formatISO(today)}`, { type: 'shift', value: 'SEE "MANAGER" <b>', date: formatISO(today), memberName: who.name });
        openOn(today.getFullYear(), today.getMonth());
        const cell = cellOf(who.name, today.getDay());
        assert.match(cell, /Not recognised/, 'premise: the value reaches the cell’s label');
        assert.doesNotMatch(cell, /"MANAGER"|<b>/, 'the value was written into the markup unescaped');
    });
});

describe('G14 — the display’s accessible name follows the view', () => {
    test('a team table is not announced as the monthly calendar, nor the calendar as a team table', () => {
        applyTeamViewChrome(true);
        assert.equal(displayAttrs['aria-label'], 'Team week roster');
        applyTeamViewChrome(false);
        assert.equal(displayAttrs['aria-label'], 'Monthly roster calendar');
    });
});

describe('D9 — the grade tabs answer Home and End', () => {
    test('End goes to the last grade and Home to the first, and focus follows', () => {
        const today = new Date();
        openOn(today.getFullYear(), today.getMonth(), 'CES');
        const tabs = TEAM_GRADES.map(g => ({ dataset: { grade: g } }));
        const list = display.querySelector('.grade-tabs');
        list.querySelectorAll = () => tabs;
        const key = (/** @type {string} */ k) => { let stopped = false; list.fire('keydown', { key: k, preventDefault: () => { stopped = true; } }); return stopped; };
        Object.defineProperty(globalThis.document, 'activeElement', { configurable: true, get: () => tabs[1] });
        try {
            assert.equal(key('End'), true, 'End was not taken by the tabs');
            assert.match(display.innerHTML, new RegExp(`aria-selected="true"[^>]*data-grade="${TEAM_GRADES[TEAM_GRADES.length - 1]}"`));
            assert.equal(focused, `.grade-tab[data-grade="${TEAM_GRADES[TEAM_GRADES.length - 1]}"]`);
            assert.equal(key('Home'), true);
            assert.match(display.innerHTML, new RegExp(`aria-selected="true"[^>]*data-grade="${TEAM_GRADES[0]}"`));
            assert.equal(key('a'), false, 'a key the tabs do not use was taken');
        } finally {
            Object.defineProperty(globalThis.document, 'activeElement', { configurable: true, get() { return focused ? { id: focused } : null; } });
        }
    });
});

describe('D5 — a card its date is not offered for is dropped, not kept for later', () => {
    test('opened for a date past the three weeks, the card is not drawn — nor once the week turns and the date comes in range', () => {
        mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 28, 9, 0) });   // a Saturday: offered to 19 December
        try {
            const who = teamMembers.find(m => !m.hidden && m.role === 'CEA');
            assert.ok(who);
            const tv = openOn(2026, 10);
            tv.showWhoIsOn({ name: who.name, iso: '2026-12-24' });
            assert.doesNotMatch(display.innerHTML, /id="tvOnWith"/, 'premise: 24 December is not offered on 28 November');
            mock.timers.setTime(new Date(2026, 10, 29, 9, 0).getTime());               // the Sunday: offered to 26 December
            tv.refreshFromCache();
            assert.doesNotMatch(display.innerHTML, /id="tvOnWith"/, 'a card dropped for its date came back a day later');
            tv.showWhoIsOn({ name: who.name, iso: '2026-12-24' });
            assert.match(display.innerHTML, /id="tvOnWith"/, 'premise: asked for again once offered, it is drawn');
        } finally { mock.timers.reset(); }
    });
});

describe('calendar audit 3-8 — a week the DATE moved into an unread month is read, not drawn waiting', () => {
    test('the date turns, the week follows into December, and the repaint asks for December', () => {
        mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 28, 23, 59) });   // Saturday 28 November
        try {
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
        } finally { mock.timers.reset(); }
    });
});
