// @lane unit
/**
 * Unit tests for calendar-renderer.js — pure helpers and grid builder.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/calendar-renderer.test.mjs
 *
 * Pure-function tests (createCalendarHeader, createDayCell, getSwipeDirection) need
 * no DOM. buildCalendarContainer tests use a minimal hand-rolled DOM factory so the
 * cell objects' classes, attributes and datasets can be inspected directly.
 */
import { test, describe, mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

// ── Mock-controllable state ───────────────────────────────────────────────────

const _overrideCache = new Map();
let _mockGetBaseShift    = () => 'RD';
let _mockIsBeforeMember  = () => false;
let _mockIsPayday        = () => false;
let _mockIsCutoffDate    = () => false;
let _mockIsSameDay       = () => false;
let _mockIsBH            = () => false;
let _mockIsXmas          = () => false;
let _mockIsEaster        = () => false;
// The roster the header names: a week number per date, and the descriptor. Pinned (not real) so the
// header assertions describe a fixed label; swappable so one test can make a month wrap the cycle.
const _defaultWeek   = () => 3;
const _defaultRoster = () => ({ weekPrefix: 'CEA Week' });
let _mockWeekNumber  = _defaultWeek;
let _mockRoster      = _defaultRoster;
// Real Sunday check — avoid timezone drift by pinning noon.
const _realIsSunday = dateStr => new Date(dateStr + 'T12:00:00').getDay() === 0;
let _mockIsSunday = _realIsSunday;

const FAKE_MEMBER = { name: 'G. Miller', currentWeek: 1, rosterType: 'main' };
// Swappable so a test can exercise a rosterChanges transition member; getCurrentMember reads it live.
let _member = FAKE_MEMBER;

// ── The REAL worked-day predicate, reached past the mock below ────────────────
//
// `mock.module` keys on the resolved module URL, so `?real` is a different module and is NOT
// intercepted — and this import runs BEFORE any mock is registered, so `roster-data.js` links
// against the real `override-utils.js` rather than the stub further down.
//
// It matters because this entry used to be a hand-written COPY of the predicate, which made the
// renderer's consumer blind to the real one BY CONSTRUCTION: deleting `'SPARE'` from
// `roster-data.js` left all 71 tests here green (measured), while a SPARE day for a permanent-shift
// member silently drew as an early or late shift. That is "a harness that discards is a harness
// that cannot see" in its other shape — a harness that RESTATES. The remaining faithful copies in
// this mock are copies because their originals are not reachable this way (`override-utils.js` is
// itself mocked below, and a whole-module mock has no partial form); this one had no such excuse.
const { isWorkedShift: realIsWorkedShift } = await import('../roster-data.js?real');

// ── The REAL override-utils, reached the same way ────────────────────────────
//
// `override-utils.js` imports nothing that needs a page, so it loads in Node exactly as it ships. It used to be
// mocked as a page of hand-written COPIES — `resolveEffectiveShift`, `isOverrideDisplaySuppressed`,
// `isOtherValue`, `parseOtherValue`, `OTHER_FLAVOURS` and `isRestShift` — which is the failure mode
// CLAUDE.md names: a harness that RESTATES the rule cannot see the rule change. Two things it was
// already hiding, both measured:
//   · `OTHER_FLAVOURS` listed three flavours. The shipped table has six — Team Day, Union course
//     and Meeting were added between v15.51 and v18.61 and never reached the copy, so every
//     renderer test involving one was asserting against a table the app stopped having.
//   · `resolveEffectiveShift` reaches the Calendar, Team Week View AND Admin
//     (CLAUDE.md's change-impact table). A copy here made this suite blind to all three.
const realOverrideUtils = await import('../override-utils.js?real');
const realRosterData = await import('../roster-data.js?real');

// ── Mocks ─────────────────────────────────────────────────────────────────────

mock.module('../roster-data.js', {
    namedExports: {
        // The SHIPPED module, then the seams. Everything a test needs to put a DAY into a given
        // state is injected below; everything that turns a shift VALUE into words, a class, a badge
        // or a roster is the real thing. The difference matters: injecting state is a harness doing
        // its job, restating a rule is a harness that cannot see the rule change.
        ...realRosterData,
        // ── Injected state, one per thing a test needs to decide about a DATE ────────────────
        isBankHoliday:  d  => _mockIsBH(d),
        isChristmasDay: d  => _mockIsXmas(d),
        isEasterSunday: d  => _mockIsEaster(d),
        isPayday:       d  => _mockIsPayday(d),
        isCutoffDate:   d  => _mockIsCutoffDate(d),
        getBaseShift:   (m, d) => _mockGetBaseShift(m, d),
        // The roster the header names. Pinned rather than real so the header assertions describe a
        // fixed week label instead of whatever week the real cycle maths puts today in.
        getWeekNumberForDate: (d, m) => _mockWeekNumber(d, m),
        getRosterForMember:   (m, d) => _mockRoster(m, d),
        paydayForCutoff:      () => null,
    },
});
// The two DATE seams live where the dates do since v29.69 (date-format.js): a seam left on roster-data.js would replace
// nothing, and "today" would never match.
const realDateFormat = await import('../date-format.js?real');
mock.module('../date-format.js', {
    namedExports: { ...realDateFormat, isSameDay: (a, b) => _mockIsSameDay(a, b), isSunday: dateStr => _mockIsSunday(dateStr) },
});

mock.module('../calendar-member.js', {
    namedExports: { getCurrentMember: () => _member },
});

mock.module('../calendar-overrides.js', {
    namedExports: {
        rosterOverridesCache: _overrideCache,
        // The real one — the renderer looks a month's KNOWLEDGE up under this key, so a stubbed
        // format here would make every lookup miss and the grid would be withheld in every test
        // for a reason no assertion would name.
        monthKey: (year, month) => `${year}-${String(month + 1).padStart(2, '0')}`,
    },
});

mock.module('../override-utils.js', {
    namedExports: {
        ...realOverrideUtils,
        // The ONE injected seam: a test decides whether a date falls before the member joined.
        // Everything else above is the shipped module — see the note on `realOverrideUtils`.
        isBeforeMemberStart: (m, d) => _mockIsBeforeMember(m, d),
    },
});

// NOT mocked — pure, no imports of its own, and the renderer's grid/no-grid decision comes from it.
// Stubbing it would mean these tests assert against a model that is not the shipped one.
const { noteKnowledge, forget: _resetKnowledge } = await import('../calendar-data-state.js');

const { createCalendarHeader, createDayCell, cellFace, getSwipeDirection, buildCalendarContainer, monthOnScreen, setSnapshotSource, rovingCellFor } =
    await import('../calendar-renderer.js');
const { shiftExplanation } = await import('../shift-words.js');

/** The month every grid test builds. Since v20.40 a container is only POPULATED when the month's
 *  overrides are known, so the shift-class/marker/structure suites below have to say so — otherwise
 *  they would all pass against a withheld grid, asserting nothing. */
const TEST_MONTH = { month: 0, year: 2026 };
function knowTestMonth() { noteKnowledge('2026-01', 'authoritative'); }

// ── Minimal DOM factory ───────────────────────────────────────────────────────

function makeEl(tag) {
    const _classes = new Set();
    const _attrs   = {};
    const _children = [];
    const el = {
        _tag: tag, _classes, _children,
        dataset: {},
        innerHTML: '', textContent: '', style: {},
        disabled: false, type: '',
        setAttribute(k, v) { _attrs[k] = String(v); },
        getAttribute(k)    { return _attrs[k] !== undefined ? _attrs[k] : null; },
        appendChild(c)     { _children.push(c); return c; },
        remove()           { this._removed = true; },
        focus()            {},
        // Records handlers so a test can FIRE one. A no-op listener meant a button's behaviour was
        // untestable — the suite could assert a control existed and never that pressing it worked.
        _listeners: {},
        addEventListener(type, fn) { this._listeners[type] = fn; },
        querySelectorAll(sel) {
            // Supports '.class' and '.class:not(.other)' patterns.
            const notMatch = sel.match(/^\.([^:]+):not\(\.([^)]+)\)$/);
            const results = [];
            if (notMatch) {
                const [, cls, notCls] = notMatch;
                const walk = n => {
                    if (n._classes?.has(cls) && !n._classes?.has(notCls)) results.push(n);
                    n._children?.forEach(walk);
                };
                this._children.forEach(walk);
            } else {
                const cls = sel.startsWith('.') ? sel.slice(1) : null;
                const walk = n => {
                    if (cls && n._classes?.has(cls)) results.push(n);
                    n._children?.forEach(walk);
                };
                this._children.forEach(walk);
            }
            return results;
        },
        classList: {
            add(...cls)    { cls.forEach(c => _classes.add(c)); },
            remove(...cls) { cls.forEach(c => _classes.delete(c)); },
            contains:  c  => _classes.has(c),
        },
    };
    Object.defineProperty(el, 'className', {
        get() { return [..._classes].join(' '); },
        set(v) { _classes.clear(); String(v).split(/\s+/).filter(Boolean).forEach(c => _classes.add(c)); },
        enumerable: true, configurable: true,
    });
    return el;
}

beforeEach(() => {
    _resetKnowledge();
    knowTestMonth();
    _overrideCache.clear();
    // Reset here, with every other knob: four tests put the member back on
    // their LAST line, so one failed assertion left a permanent-shift member in place for every test
    // after it and turned one real failure into a run of unrelated ones.
    _member = FAKE_MEMBER;
    _mockGetBaseShift   = () => 'RD';
    _mockIsBeforeMember = () => false;
    _mockIsPayday       = () => false;
    _mockIsCutoffDate   = () => false;
    _mockIsSameDay      = () => false;
    _mockIsBH           = () => false;
    _mockIsXmas         = () => false;
    _mockIsEaster       = () => false;
    _mockIsSunday       = _realIsSunday;
    _mockWeekNumber     = _defaultWeek;
    _mockRoster         = _defaultRoster;

    global.document = { createElement: tag => makeEl(tag), getElementById: () => null };
    global.window   = { matchMedia: () => ({ matches: false }) };
});

// ── Helper: find an in-month day cell by day number (January 2026) ────────────
// January 2026 starts on Thursday → 4 leading other-month cells.

// By the cell's DATE, not its name. The name led with the date until v25.27, when it began to lead
// with what the cell shows (Label in Name) and "1 January 2026" stopped being a phrase in it.
function getDayCell(container, dayNum) {
    const grid = container._children[1];
    return grid._children.find(c => new RegExp(`\\b${dayNum} January 2026\\b`).test(c.dataset?.detailDay || ''));
}

// ── createCalendarHeader ──────────────────────────────────────────────────────

describe('createCalendarHeader', () => {
    // [first week, last week, prefix, what the header must hold, what it must not, label] — ranges take an en-dash.
    for (const [first, last, prefix, has, hasNot, label] of /** @type {Array<[number, number, string, string[], string[], string]>} */ ([
        [3, 3, 'CEA Week', ['CEA Week 3'], ['CEA Weeks'], 'single week → singular label'],
        [3, 5, 'CEA Week', ['CEA Weeks 3–5'], [], 'multiple weeks → plural label with range'],
        [3, 3, '', [], ['week-info-text'], 'empty weekPrefix → no week-info-text span'],
        [3, 3, 'CEA Week', ['Jump to month', 'January 2026'], [], 'aria-label on month-year div includes Jump to month and month/year'],
        [1, 3, 'BL Week', ['BL Weeks 1–3'], [], 'BL Week prefix pluralises correctly → BL Weeks'],
    ])) {
        test(label, () => {
            const html = createCalendarHeader(first, last, prefix, 0, 2026);
            for (const s of has) assert.ok(html.includes(s), `holds ${s}`);
            for (const s of hasNot) assert.ok(!html.includes(s), `does not hold ${s}`);
        });
    }

    // THE DOT IS NEVER LEFT HANGING (the Calendar audit's B2, 16 Dec 2026): it parts the name from the weeks, so with no
    // weeks — a fixed line, a month a roster change runs through — there is nothing for it to part, and "A. Name ·" was
    // every fixed-line member's heading. Through the Calendar's own builder, the entry point, as well as the pure one.
    test('the name line draws its dot only when it has weeks to part from the name', () => {
        assert.ok(createCalendarHeader(3, 3, 'CEA Week', 0, 2026, 0, true).includes('sp-dot'), 'a week note keeps its dot');
        assert.ok(!createCalendarHeader(3, 3, '', 0, 2026, 0, true).includes('sp-dot'), 'no week note, no dot');
        _mockRoster = () => ({ weekPrefix: '' });
        try {
            const header = buildCalendarContainer(0, 2026)._children[0];
            assert.ok(header.innerHTML.includes('data-slot="name"'), 'the name still has its place');
            assert.ok(!header.innerHTML.includes('sp-dot'), 'a fixed line\'s heading ends at the name');
        } finally { _mockRoster = _defaultRoster; }
    });

    // THE WAY BACK TO NOW (owner, 21 Dec 2026): asked of the month as it is drawn, through the builder every route to a
    // month ends in. The weeks stay in the markup, for paper; the Links Selector's heading (not `named`) has no way back.
    test('another month\'s heading has a place for the way back, in the weeks\' stead; this month\'s has none', () => {
        const now = new Date();
        const at = (/** @type {number} */ by) => { const d = new Date(now.getFullYear(), now.getMonth() + by, 1); return buildCalendarContainer(d.getMonth(), d.getFullYear())._children[0].innerHTML; };
        assert.ok(!at(0).includes('data-slot="back"') && !at(0).includes('sp-away'), 'this month');
        for (const by of [-12, -1, 1, 12]) {
            const html = at(by);
            assert.ok(html.includes('data-slot="back"') && html.includes('sp-away'), `${by} months away (12: the same month's name, another year)`);
            assert.ok(html.includes('week-info-text'), 'the weeks are kept for the printout');
            assert.ok(!html.includes('sp-dot'), 'no dot: the pin parts the two');
        }
        assert.ok(!createCalendarHeader(3, 5, 'Week', 0, 2026, 20).includes('data-slot="back"'), 'a heading with no name has no way back');
    });

    // The audit's T8: the month is the page's second heading for a screen reader (screen-reader pass, 16 Dec 2026).
    test('the month is a heading a screen reader can move to, drawn nowhere', () => {
        assert.match(createCalendarHeader(3, 3, 'CEA Week', 0, 2026, 0, true), /<h2 class="visually-hidden">January 2026<\/h2>/);
    });

    // A MONTH THAT WRAPS THE CYCLE. Starting in week 19 of a 20-week cycle it ends in
    // week 3, and "CEA Weeks 19–3" read as a range run backwards — in about a third of member-months
    // over the winter. It is the end of one cycle and the start of the next, so it says both.
    test('a range that wraps the cycle says both ends of it — never a range run backwards', () => {
        for (const [first, last, cycle, want] of /** @type {const} */ ([
            [19, 3, 20, 'CEA Weeks 19–20,\u20091–3'],
            [20, 4, 20, 'CEA Weeks 20,\u20091–4'],
            [17, 1, 20, 'CEA Weeks 17–20,\u20091'],
            [8, 3, 8, 'CEA Weeks 8,\u20091–3'],
        ])) {
            const html = createCalendarHeader(first, last, 'CEA Week', 0, 2026, cycle);
            assert.ok(html.includes(want), `weeks ${first} to ${last} of ${cycle}: expected "${want}" in ${html}`);
            assert.ok(!html.includes(`${first}–${last}`), `a backwards range is back: ${first}–${last}`);
        }
        assert.ok(createCalendarHeader(3, 5, 'CEA Week', 0, 2026, 20).includes('CEA Weeks 3–5'), 'an ordinary range changed');
    });
});

// ── buildCalendarContainer — the grid is WITHHELD until the month is known ───────────────
//
// These are the tests the shipped bug would have failed. Everything else in this file asserts what a
// day cell looks like; none of it could tell you whether the cells should have been drawn at all.

describe('buildCalendarContainer — "As rostered" is a CLAIM, so it has to be earned', () => {
    // The rule lives in calendar-data-state.js and is tested exhaustively there. What nothing could
    // see is whether the renderer ASKS it — and a flag that is written unconditionally passes every
    // test of the rule while telling a member on a stale month that their roster is confirmed.
    // These drive the real module: `knowledgeOf` and `decideDisplay` are deliberately not mocked.
    test('an unchanged day on an AUTHORITATIVE month carries the flag', () => {
        _resetKnowledge();
        knowTestMonth();
        _mockGetBaseShift = () => '06:00-14:00';   // and no override, so base === effective
        // Scoped to THIS month's own days: the grid is padded with adjacent-month cells, which
        // carry no dataset at all and would make `every` pass or fail for the wrong reason.
        const cells = [...buildCalendarContainer(TEST_MONTH.month, TEST_MONTH.year)
            .querySelectorAll('.calendar-day')].filter(c => c.dataset.detailDay);
        assert.ok(cells.length, 'precondition: the grid rendered');
        assert.ok(cells.every(c => c.dataset.detailAsRostered === '1'),
            'a settled month with nothing changed is the one state that may say so');
    });

    test('the SAME day on a CACHED month does NOT — silence is not the opposite claim', () => {
        _resetKnowledge();
        noteKnowledge('2026-01', 'cached');
        _mockGetBaseShift = () => '06:00-14:00';
        const container = buildCalendarContainer(TEST_MONTH.month, TEST_MONTH.year);
        const cells = [...container.querySelectorAll('.calendar-day')].filter(c => c.dataset.detailDay);
        assert.equal(container.dataset.overrideState, 'stale');
        assert.ok(cells.length,
            'precondition: a cached month still DRAWS its grid — that is what makes this the ' +
            'dangerous state. The member is reading a roster; the app just cannot promise it is ' +
            'current, and an override recorded since could be missing from exactly this cache.');
        assert.ok(cells.every(c => !c.dataset.detailAsRostered),
            'a last-known-good month must not confirm that nothing was changed');
    });

    test('a CHANGED day never carries it, settled month or not', () => {
        _resetKnowledge();
        knowTestMonth();
        _mockGetBaseShift = () => '06:00-14:00';
        _overrideCache.set('G. Miller|2026-01-02', { type: 'annual_leave', value: 'AL', note: '', source: 'manual' });
        const cell = [...buildCalendarContainer(TEST_MONTH.month, TEST_MONTH.year)
            .querySelectorAll('.calendar-day')].find(c => (c.dataset.detailDay || '').includes(' 2 January'));
        _overrideCache.clear();
        assert.ok(cell, 'precondition: found the changed day');
        assert.ok(cell.dataset.detailBaseShift, 'precondition: it rendered as a change');
        assert.ok(!cell.dataset.detailAsRostered,
            'the two are one slot in the panel and must never both be true');
    });

    test('a day BEFORE the member joined carries neither the flag nor a change', () => {
        // The fourth way the claim is unearned, and the only one that is not about knowledge.
        // `getBaseShift` suppresses every shift before `startDate`, so base and effective are both
        // 'RD' and the day falls into the unchanged branch — on a settled month, which is the one
        // state allowed to speak. The panel then said "\u2713 As rostered" over a rest day nobody was
        // ever rostered for, on a month a new starter can reach by pressing Prev.
        //
        // "We do not know" and "there is nothing to know" are different silences, and only the first
        // was covered: every knowledge state above is about a read that may yet arrive, where this is
        // a date the roster has no opinion on at all.
        _resetKnowledge();
        knowTestMonth();
        _mockGetBaseShift   = () => 'RD';     // what start-date suppression actually returns
        _mockIsBeforeMember = () => true;
        const cells = [...buildCalendarContainer(TEST_MONTH.month, TEST_MONTH.year)
            .querySelectorAll('.calendar-day')].filter(c => c.dataset.detailDay);
        _mockIsBeforeMember = () => false;
        assert.ok(cells.length, 'precondition: the grid still renders — the cells are drawn, just empty');
        assert.ok(cells.every(c => !c.dataset.detailAsRostered),
            'a date before the member started is not a roster the app can confirm; the rest day ' +
            'shown there is suppression, not a rostered rest day');
    });

    test('the roster week is written onto every cell', () => {
        _resetKnowledge();
        knowTestMonth();
        _mockGetBaseShift = () => '06:00-14:00';
        const cells = [...buildCalendarContainer(TEST_MONTH.month, TEST_MONTH.year)
            .querySelectorAll('.calendar-day')].filter(c => c.dataset.detailDay);
        assert.ok(cells.length, 'precondition: the grid rendered');
        assert.ok(cells.every(c => c.dataset.detailWeek === 'CEA Week 3'),
            'the panel reads this straight off the cell; which members HAVE a week is weekContext\'s ' +
            'call, and is tested against the real roster table in day-detail-explains.test.mjs');
    });

    test('…and it is the week of the cell\'s OWN day, not the month\'s first', () => {
        // One week for every date (above) cannot tell which date the cell asked about: with every day of the month
        // stating the week of the 1st, both Node suites passed and only the browser saw it (test audit, 22 Dec 2026).
        // Here the week moves on every seven days, as a rotation's does, and each cell must state its own.
        _resetKnowledge();
        knowTestMonth();
        _mockGetBaseShift = () => '06:00-14:00';
        const weekOn = (/** @type {number} */ day) => 10 + Math.floor((day - 1) / 7);
        _mockWeekNumber = (/** @type {Date} */ d) => weekOn(d.getDate());
        const stated = [...buildCalendarContainer(TEST_MONTH.month, TEST_MONTH.year).querySelectorAll('.calendar-day')]
            .filter(c => c.dataset.detailDay)
            .map(c => [Number(/ (\d{1,2}) /.exec(c.dataset.detailDay)?.[1]), c.dataset.detailWeek]);
        assert.ok(stated.length >= 28, `premise: a whole month of days was read (${stated.length})`);
        assert.ok(new Set(stated.map(([day]) => weekOn(Number(day)))).size > 1, 'premise: the month\'s days fall in different weeks');
        assert.deepEqual(stated, stated.map(([day]) => [day, `CEA Week ${weekOn(Number(day))}`]),
            'a cell handed the day panel a week that is not its own day\'s');
    });
});

describe('buildCalendarContainer — withheld grid', () => {
    test('an UNKNOWN month draws no day cells — the base roster is not a fact yet', () => {
        _resetKnowledge();                          // nobody has read this month
        _mockGetBaseShift = () => '06:00-14:00';    // and the base roster would happily show a shift
        const container = buildCalendarContainer(TEST_MONTH.month, TEST_MONTH.year);
        assert.equal(container.querySelectorAll('.calendar-day').length, 0,
            'a month nobody has read must not paint a single day');
        assert.equal(container.querySelectorAll('.calendar-grid').length, 0);
        assert.equal(container.dataset.overrideState, 'loading');
    });

    test('the month HEADER survives — it holds the label and the sync chip mounts on it', () => {
        _resetKnowledge();
        const container = buildCalendarContainer(TEST_MONTH.month, TEST_MONTH.year);
        const header = container.querySelectorAll('.calendar-header')[0];
        assert.ok(header, 'header must exist in the withheld state');
        assert.ok(header.innerHTML.includes('January 2026'));
    });

    test('a FAILED month says so, and offers the retry — where unknown only offers a wait', () => {
        _resetKnowledge();
        noteKnowledge('2026-01', 'error');
        let retried = null;
        const container = buildCalendarContainer(TEST_MONTH.month, TEST_MONTH.year, {
            onRetryMonth: (y, m) => { retried = [y, m]; },
        });
        assert.equal(container.dataset.overrideState, 'unavailable');
        const panel = container.querySelectorAll('.calendar-pending')[0];
        assert.ok(panel, 'a failed month still gets a panel');
        assert.ok(panel.classList.contains('calendar-pending--failed'));
        assert.equal(panel.getAttribute('role'), 'alert');
        const btn = container.querySelectorAll('.calendar-pending-retry')[0];
        assert.ok(btn, 'a failure the user can act on must carry the action');
        // The panel reports the month it was BUILT for, not whatever is on display — the swipe
        // carousel builds panels for adjacent months, so passing the wrong one would retry the
        // wrong month and look like the button did nothing.
        btn._listeners.click();
        assert.deepEqual(retried, [2026, 0]);
    });

    test('the withheld month speaks to whoever is reading — never "your"', () => {
        // The panel stands over a colleague's calendar as often as the reader's own (and stood over the
        // retired staff PIN's), so "your annual leave" told a colleague's reader it was theirs. And
        // the failure ended "the rota underneath it may be out of date", which does not parse.
        // The words are on the card over the month's ghost.
        /** @param {any} panel */
        const words = panel => panel.querySelectorAll('.cp-card')[0]?.innerHTML ?? '';
        for (const state of ['unknown', 'error']) {
            _resetKnowledge();
            if (state === 'error') noteKnowledge('2026-01', 'error');
            const panel = buildCalendarContainer(TEST_MONTH.month, TEST_MONTH.year)
                .querySelectorAll('.calendar-pending')[0];
            assert.ok(panel, `premise: an ${state} month draws the panel`);
            assert.doesNotMatch(words(panel), /\byour\b/i, `the ${state} panel addresses the reader as the member`);
            assert.match(words(panel), /annual leave, absences and shift changes/i);
        }
        assert.match(words(buildCalendarContainer(TEST_MONTH.month, TEST_MONTH.year).querySelectorAll('.calendar-pending')[0]),
            /without them it could show the wrong shifts/, 'the failure no longer says why the month is held back');
        // …and what to do when Try again keeps failing, with nobody to ask: a broken read is the admin's.
        assert.match(words(buildCalendarContainer(TEST_MONTH.month, TEST_MONTH.year).querySelectorAll('.calendar-pending')[0]),
            /If it keeps happening, check the signal, or tell the admin\./, 'the failure no longer says what to do if it keeps failing');
    });

    test('no retry callback ⇒ no button — an inert control is worse than none', () => {
        _resetKnowledge();
        noteKnowledge('2026-01', 'error');
        const container = buildCalendarContainer(TEST_MONTH.month, TEST_MONTH.year);
        assert.equal(container.querySelectorAll('.calendar-pending-retry').length, 0);
    });

    test('a wait state is role=status, not alert — it must not interrupt on every load', () => {
        _resetKnowledge();
        const panel = buildCalendarContainer(TEST_MONTH.month, TEST_MONTH.year)
            .querySelectorAll('.calendar-pending')[0];
        assert.equal(panel.getAttribute('role'), 'status');
        assert.ok(!panel.classList.contains('calendar-pending--failed'));
    });

    test('a CACHED month DOES draw its grid — hiding good data is its own failure', () => {
        _resetKnowledge();
        noteKnowledge('2026-01', 'cached');
        const container = buildCalendarContainer(TEST_MONTH.month, TEST_MONTH.year);
        assert.ok(container.querySelectorAll('.calendar-day').length > 0,
            'a device holding cached data must not be reduced to a spinner');
        assert.equal(container.dataset.overrideState, 'stale');
        assert.equal(container.querySelectorAll('.calendar-pending').length, 0);
    });

    // A CACHED month is "Saved copy — couldn't check for changes" only once a check has actually not
    // happened. While the first read is still running it has not failed: the note was drawn
    // over every returning member's cache paint, red, until the 800ms sync chip arrived to hide it.
    test('a cached month says "couldn\'t check" — but not while the first check is still running', () => {
        _resetKnowledge();
        noteKnowledge('2026-01', 'cached');
        const after = buildCalendarContainer(TEST_MONTH.month, TEST_MONTH.year);
        const [note] = after.querySelectorAll('.calendar-stale-note');
        assert.equal(note?._children[0].textContent, 'Saved copy — couldn’t check for changes',
            'precondition: once nothing is checking, the saved copy is labelled');
        /** @type {number[][]} */ const retried = [];
        const [retry] = buildCalendarContainer(TEST_MONTH.month, TEST_MONTH.year, { onRetryMonth: (/** @type {number[]} */ ...a) => retried.push(a) })
            .querySelectorAll('.calendar-stale-retry');
        retry._listeners.click();
        assert.deepEqual(retried, [[2026, 0]], 'Try again re-checks the month it stands over');
        const during = buildCalendarContainer(TEST_MONTH.month, TEST_MONTH.year, { checking: true });
        assert.equal(during.querySelectorAll('.calendar-stale-note').length, 0,
            'a check in flight has not failed, so the grid must not say it has');
        assert.ok(during.querySelectorAll('.calendar-day').length > 0, 'and the cached grid still shows');
    });

    test('knowledge is per MONTH — knowing January says nothing about February', () => {
        _resetKnowledge();
        noteKnowledge('2026-01', 'authoritative');
        const jan = buildCalendarContainer(0, 2026);
        assert.ok(jan.querySelectorAll('.calendar-day').length > 0);
        assert.equal(jan.dataset.overrideState, 'render', 'an authoritative month renders as current');
        assert.equal(buildCalendarContainer(1, 2026).querySelectorAll('.calendar-day').length, 0,
            'February was never read — swiping to it must not inherit January\'s confidence');
    });
});

// ── ON PAPER: THE SAVED COPY'S LABEL, NEVER THE SYNC CHIP'S WORDS (CALENDAR_DATA.md 18) ─────────
//
// On screen the sync chip stands in for the stale note, one message at a time (index-loading.css hides
// the note wherever a chip is). No print rule undid that, so a saved-copy month printed while the chip
// showed carried "⚠ Couldn't update — try again" — a tap a sheet cannot take — instead of "Saved copy —
// couldn't check for changes". Paper keeps the label's words and leaves off only Try again. The sheets
// are read, not rendered: e2e/print.spec.js is the browser half.
describe('a printed saved copy keeps its label, and the sync chip stays off the sheet', () => {
    const css = (/** @type {string} */ f) => readFileSync(new URL(f, REPO_ROOT_URL), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    /** The bodies of every `@media print { … }` in a sheet, braces matched. @param {string} sheet */
    const printBlocks = (sheet) => {
        const out = [];
        for (let at = sheet.indexOf('@media print'); at !== -1; at = sheet.indexOf('@media print', at + 1)) {
            const open = sheet.indexOf('{', at);
            let depth = 0, i = open;
            for (; i < sheet.length; i++) { if (sheet[i] === '{') depth++; else if (sheet[i] === '}' && --depth === 0) break; }
            out.push(sheet.slice(open + 1, i));
        }
        return out.join('\n');
    };
    const loading = css('index-loading.css');
    const paper = printBlocks(css('index-print.css')) + '\n' + printBlocks(loading);

    test('premise: on screen a chip hides the note', () => {
        assert.match(loading, /\.calendar-container:has\(\.sync-chip\) \.calendar-stale-note \{ display: none; \}/);
    });

    test('paper drops the chip — the rule outranks the chip\'s own, which a later part declares', () => {
        assert.match(paper, /(^|[\s,}])\.sync-chip\s*\{\s*display:\s*none\s*!important;\s*\}/m,
            'the sync chip prints its words, a control a sheet cannot take');
    });

    // 5 Dec 2026: the error banner ("Choose a name from the list below") and the swipe hint printed in the
    // seconds each is up — instructions for a list and a gesture a sheet does not have.
    for (const cls of ['.controls', '.top-prompt', '.error-banner', '.swipe-hint']) {
        test(`paper drops ${cls}, which is screen-only`, () => {
            const hidden = [...paper.matchAll(/([^{}]+)\{\s*display:\s*none\s*!important;\s*\}/g)]
                .flatMap(m => m[1].split(',').map(s => s.trim()));
            assert.ok(hidden.includes(cls), `${cls} prints: no print rule hides it`);
        });
    }

    test('paper brings the note back where a chip stood in for it', () => {
        assert.match(paper, /\.calendar-container:has\(\.sync-chip\) \.calendar-stale-note\s*\{\s*display:\s*(?!none)[a-z-]+\s*!important;\s*\}/,
            'a saved copy printed beside the chip carries no label to say it may be out of date');
    });
});

// ── monthOnScreen — what a month shows, asked by the grid AND the legend ───────────
//
// The legend asked this in calendar-app.js in two hand-written copies of the grid's rule. One rule
// now, so it is tested here once and through the grid that draws by it.
describe('monthOnScreen — the member\'s own copy stands in for a month still loading', () => {
    const COPY = new Map([['2026-01-06', { type: 'annual_leave', value: 'AL' }]]);
    /** @type {any[]} */ let asked;
    beforeEach(() => {
        asked = [];
        setSnapshotSource((name, year, month) => { asked.push([name, year, month]); return COPY; });
    });
    // The registered source is process-wide; leave it as the other suites found it.
    afterEach(() => setSnapshotSource(null));

    test('a LOADING month with the member\'s stored copy is drawn stale, from that copy', () => {
        _resetKnowledge();
        assert.deepEqual(monthOnScreen(FAKE_MEMBER, 2026, 0), { display: 'stale', snapshot: COPY });
        assert.deepEqual(asked, [[FAKE_MEMBER.name, 2026, 0]], 'the registered source is asked for that member and month');
    });

    test('a loading month with NO stored copy stays loading', () => {
        _resetKnowledge();
        setSnapshotSource(() => null);
        assert.deepEqual(monthOnScreen(FAKE_MEMBER, 2026, 0), { display: 'loading', snapshot: null });
    });

    test('only LOADING is stood in for — a failed, cached or known month keeps its own state, and the source is not asked', () => {
        for (const [k, display] of /** @type {const} */ ([['error', 'unavailable'], ['cached', 'stale'], ['authoritative', 'render']])) {
            _resetKnowledge();
            noteKnowledge('2026-01', k);
            assert.deepEqual(monthOnScreen(FAKE_MEMBER, 2026, 0), { display, snapshot: null }, `a ${k} month`);
        }
        assert.deepEqual(asked, [], 'a month with an answer of its own never reads the stored copy');
    });

    test('no member, no copy', () => {
        _resetKnowledge();
        assert.deepEqual(monthOnScreen(null, 2026, 0), { display: 'loading', snapshot: null });
        assert.deepEqual(asked, []);
    });

    test('a copy the caller already holds is used instead of the source — and an explicit null refuses it', () => {
        _resetKnowledge();
        const given = new Map();
        assert.equal(monthOnScreen(FAKE_MEMBER, 2026, 0, given).snapshot, given);
        assert.deepEqual(monthOnScreen(FAKE_MEMBER, 2026, 0, null), { display: 'loading', snapshot: null });
        assert.deepEqual(asked, [], 'the source is not asked when the caller supplied the answer');
    });

    test('the grid draws by the same answer: the copy, labelled', () => {
        _resetKnowledge();
        const container = buildCalendarContainer(TEST_MONTH.month, TEST_MONTH.year);
        assert.equal(container.dataset.overrideState, 'snapshot');
        assert.deepEqual(container.querySelectorAll('.calendar-snapshot-note').map(n => n.textContent), ['Checking for changes…']);
        assert.ok(container.querySelectorAll('.calendar-day').length > 0, 'and drawn, not withheld');
        // The audit's T3: the copy is drawn `stale`, and a stale month is otherwise labelled "couldn't check" with a Try
        // again; under "Checking for changes…" that would say two opposite things about one check.
        assert.equal(container.querySelectorAll('.calendar-stale-note').length, 0, 'never "couldn\'t check" beside "Checking"');
    });
});

// The stored copy is painted before the name picker exists, for the member signed in: the grid is told whose it is.
describe('the paint before the grant draws the member it is given, from the copy it is given', () => {
    test('their name and their stored leave — not the member the picker holds, nor what the live cache holds', () => {
        _resetKnowledge();
        _mockGetBaseShift = (/** @type {any} */ m) => (m?.name === 'A. Person' ? '06:00-14:00' : 'RD');
        _overrideCache.set('A. Person|2026-01-06', { type: 'sick', value: 'SICK', note: '', source: 'manual' });
        const container = buildCalendarContainer(0, 2026, { member: { name: 'A. Person', currentWeek: 1, rosterType: 'main' },
            snapshot: new Map([['2026-01-06', { type: 'annual_leave', value: 'AL' }]]) });
        const cells = container.querySelectorAll('.calendar-day').filter(c => c.dataset.detailDay);
        assert.deepEqual([...new Set(cells.map(c => c.dataset.detailWho))], ['A. Person'], 'drawn for the member in the picker');
        const day = (/** @type {number} */ n) => cells.find(c => c.dataset.detailIso === `2026-01-0${n}`);
        assert.equal(day(6)?.dataset.detailShiftValue, 'AL', 'the stored leave was not drawn');
        assert.equal(day(7)?.dataset.detailShiftValue, '06:00-14:00', 'premise: the rest is their own pattern');
    });
});

// ── buildCalendarContainer — rosterChanges transition month (week label suppressed) ───────────────

describe('buildCalendarContainer — transition-month week label', () => {
    // The audit's T7: a move WITHIN one roster type (another week of the same link) numbers the weeks afresh too.
    test('a move to another week of the SAME link mid-month shows no week range either', () => {
        _member = { name: 'S. Test', currentWeek: 3, rosterType: 'main',
            rosterChanges: [{ from: new Date(2026, 0, 15), rosterType: 'main', currentWeek: 9 }] };
        try {
            const header = /** @type {any} */ (buildCalendarContainer(0, 2026)).querySelectorAll('.calendar-header')[0];
            assert.ok(!/Week/.test(header.innerHTML), 'two numberings in one month: no range');
        } finally { _member = FAKE_MEMBER; }
    });

    test('a member crossing a rosterChanges boundary mid-month shows NO week range (not "Weeks 3–3")', () => {
        // main → fixed from the 15th: firstDay (main) and lastDay (fixed) resolve to different rosters,
        // so a numeric "Weeks X–Y" range would be nonsensical — the label must be suppressed instead.
        _member = { name: 'S. Test', currentWeek: 3, rosterType: 'main',
            rosterChanges: [{ from: new Date(2026, 0, 15), rosterType: 'fixed', currentWeek: 2 }] };
        try {
            const container = buildCalendarContainer(0, 2026);   // January 2026
            const header = /** @type {any} */ (container).querySelectorAll('.calendar-header')[0];
            const html = header.innerHTML;
            assert.ok(html.includes('January 2026'), 'month/year still shown');
            assert.ok(!/Week/.test(html), 'no "Week"/"Weeks" label in a transition month');
        } finally {
            _member = FAKE_MEMBER;   // restore for the other buildCalendarContainer tests
        }
    });

    test('the month header is told the cycle\'s length, so a wrapping month says both ends', () => {
        // The wiring half of the header test above: the length comes from the roster the month is on.
        _mockRoster = () => ({ weekPrefix: 'CEA Week', cycleLength: 20 });
        _mockWeekNumber = (/** @type {Date} */ d) => (d.getDate() === 1 ? 19 : 3);
        const header = /** @type {any} */ (buildCalendarContainer(0, 2026)).querySelectorAll('.calendar-header')[0];
        assert.ok(header.innerHTML.includes('CEA Weeks 19–20,\u20091–3'), `the header read: ${header.innerHTML}`);
    });

    test('a normal (non-transition) member still shows the week label', () => {
        _member = FAKE_MEMBER;
        const container = buildCalendarContainer(0, 2026);
        const header = /** @type {any} */ (container).querySelectorAll('.calendar-header')[0];
        assert.ok(/CEA Week/.test(header.innerHTML), 'week label present for a non-transition month');
    });
});

// ── createDayCell ─────────────────────────────────────────────────────────────

describe('createDayCell', () => {
    const JAN_1 = new Date(2026, 0, 1);

    // [shift, permanentShift, isWorked, rdwTime, what the cell must draw, what it must not, label]. Each permanent-shift
    // row is over a time of the OTHER kind: over an early time 'early' (or a late time 'late') is what the time's own
    // badge says anyway, so dropping either word from the permanent-shift branch left both rows green.
    for (const [shift, permanentShift, worked, rdwTime, has, hasNot, label] of /** @type {Array<[string, string|undefined, boolean, string|undefined, string[], string[], string]>} */ ([
        ['RD', undefined, false, undefined, ['badge-rest'], ['shift-time'], 'RD shift → rest badge, no shift-time div'],
        ['AL', undefined, false, undefined, ['badge-al'], [], 'AL shift → AL badge'],
        ['SICK', undefined, false, undefined, ['badge-sick'], [], 'SICK shift → absence badge'],
        ['RDW', undefined, true, '09:00-17:00', ['badge-rdw', '09:00-'], [], 'RDW → RDW badge and rdwTime in output'],
        ['14:00-22:00', 'early', true, undefined, ['badge-early'], ['badge-late'], 'worked shift with permanentShift=early → early badge overrides getShiftBadge (a late time)'],
        ['06:00-14:00', 'late', true, undefined, ['badge-late'], ['badge-early'], 'worked shift with permanentShift=late → late badge overrides getShiftBadge (an early time)'],
        ['06:00-14:00', undefined, true, undefined, ['shift-time', '06:00-'], [], 'worked shift with no permanentShift → shift-time div present'],
        // A rostered-day training: shift is the training value, the hours slot shows the BASE shift time passed via the
        // rdwTime side-channel (same mechanism as RDW).
        ['TRG', undefined, true, '06:00-14:00', ['badge-other', '>Train<', '06:00-'], [], 'training → 🏷️ badge with the flavour word, side-channel time in the hours slot'],
        ['TRG RDW', undefined, true, 'RDW', ['badge-other', '<div class="shift-time">RDW</div>'], [], 'training rest-day → hours slot reads RDW'],
        ['IND', 'early', true, '09:00-16:00', ['badge-other', '>Ind<'], ['badge-early'], 'training always gets its own badge even when permanentShift is set (no early/late misfire)'],
        // Fixed-roster members (permanentShift) normally show no time line — but for training the hours slot is the only
        // cell-level carrier of the times/RDW detail; RDW's time likewise, for consistency.
        ['TRG RDW', 'early', true, 'RDW', ['<div class="shift-time">RDW</div>'], [], 'training hours slot shows for permanentShift members too (RDW/training exempt from the gate)'],
        ['RDW', 'early', true, '09:00-17:00', ['09:00-'], [], 'RDW time also shows for permanentShift members'],
        // Spare-week training: no base time to show → side-channel empty → badge only.
        ['TRG', undefined, true, '', [], ['shift-time'], 'training never leaks its raw value into the hours slot'],
        ['RDW', 'early', true, '09:00-17:00', ['badge-rdw'], ['badge-early'], 'RDW always gets its own badge even when permanentShift is set'],
        // Audit, 24 Dec 2026: a value nobody can read was drawn as a confident Late, its only clue (the value) hidden.
        ['07:00-1500', 'late', true, undefined, ['badge-unknown', '07:00-'], ['badge-late'], 'a value the app cannot read stays Unknown, and on show, whatever the member\'s permanentShift'],
        ['RD', undefined, false, undefined, ['<div class="day-number">1</div>'], [], 'day number is rendered inside day-number div'],
    ])) {
        test(label, () => {
            const html = rdwTime === undefined ? createDayCell(JAN_1, shift, { permanentShift }, worked)
                : createDayCell(JAN_1, shift, { permanentShift }, worked, rdwTime);
            for (const s of has) assert.ok(html.includes(s), `draws ${s}`);
            for (const s of hasNot) assert.ok(!html.includes(s), `does not draw ${s}`);
        });
    }

    test('a stored value is written as words, never as markup', () => {
        const html = createDayCell(JAN_1, '<img src=x onerror=1>', undefined, true);
        assert.ok(!html.includes('<img'), `an unreadable old value became an element: ${html}`);
        assert.ok(html.includes('&lt;img'), 'premise: it is still shown');
    });

    test('a permanent-shift member\'s cell tells the day panel the kind it forces', () => {
        // The cell's badge wears the member's kind whatever the time (above); the day panel built its
        // glyph and its change pair from the time alone, so a 🌙 Late cell opened a ☀️ panel. The panel
        // can only agree if the cell says so.
        _member = { name: 'A. Person', currentWeek: 1, rosterType: 'main', permanentShift: 'late' };
        _mockGetBaseShift = () => '06:00-14:00';
        const cell = getDayCell(buildCalendarContainer(0, 2026), 6);
        assert.equal(cell?.dataset.detailShiftValue, '06:00-14:00', 'premise: an early time on the day');
        assert.equal(cell?.dataset.detailPermanentShift, 'late');
        _member = { name: 'A. Person', currentWeek: 1, rosterType: 'main' };
        assert.equal(getDayCell(buildCalendarContainer(0, 2026), 6)?.dataset.detailPermanentShift, undefined,
            'a member without one must not hand the panel a kind');
    });
});

// ── getSwipeDirection ─────────────────────────────────────────────────────────

describe('getSwipeDirection', () => {
    test('distance, velocity and angle decide the swipe — every boundary row', () => {
        // [startX, startY, endX, endY, elapsedMs, expected, the case it was]. Threshold 75px, flick 0.4 px/ms, 30° limit.
        const rows = [
            [100, 0, 25, 0, 1000, 'left', 'exactly the threshold commits (75px, slowly)'],
            [100, 0, 26, 0, 1000, null, 'one pixel short does not (74px)'],
            [100, 0, 60, 0, 100, 'left', 'exactly the flick speed commits (40px in 100ms)'],
            [100, 0, 61, 0, 100, null, 'just under it does not (39px in 100ms)'],
            [0, 0, 100, 57, 300, 'right', 'just inside 30° commits (29.7°)'],
            [0, 0, 100, 58, 300, null, 'just past it does not (30.1°): the page scrolls'],
            [100, 0, 0, 58, 300, null, 'nor to the left'],
            [200, 100, 80, 100, 300, 'left', 'horizontal left swipe over threshold → "left" (120px in 300ms)'],
            [80, 100, 200, 100, 300, 'right', 'horizontal right swipe over threshold → "right"'],
            [100, 100, 50, 100, 300, null, 'below distance threshold AND below velocity threshold → null (50px, 0.167 px/ms)'],
            [0, 0, 100, 100, 300, null, 'diagonal swipe (45°) → null — past the 30° limit'],
            [100, 100, 50, 100, 50, 'left', 'fast flick: below distance threshold but velocity ≥ 0.4 → commits (1.0 px/ms)'],
            [200, 100, 100, 100, 0, 'left', 'zero elapsed → velocity treated as 0; distance alone decides (100px > 75)'],
            [100, 100, 70, 100, 0, null, 'small distance with zero elapsed → null (30px < 75)'],
        ];
        for (const [x0, y0, x1, y1, ms, want, label] of rows) {
            assert.equal(getSwipeDirection(x0, y0, x1, y1, ms), want, label);
        }
    });
});

// ── buildCalendarContainer — shift class rendering ────────────────────────────

// ── A DAY CELL'S NAME CONTAINS WHAT IT SHOWS (WCAG 2.5.3 Label in Name, v25.27) ────────────────────
//
// axe checks this word by word from 4.14: the words a cell prints must appear in its name, in order
// and side by side, because somebody driving the phone by voice says what they see. The gate scans a
// few states and so meets four kinds of day. This walks every kind the renderer can draw — each
// badge, with a time and without, all six Other flavours and their three time slots ("RDW", a time,
// nothing), a value nobody recognises, the two permanent-shift members, and the markers — through
// the real renderer, reading what each cell PRINTS.
//
// The word rule is axe's, restated small: case-folded, a bracketed aside dropped, anything not a
// letter or a digit a gap — emoji and the dash between two times included.
const nameWords = (/** @type {string} */ s) => s.normalize('NFKD').toLowerCase().replace(/\([^()]*\)/g, ' ')
    .split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const containsInOrder = (/** @type {string} */ name, /** @type {string} */ shown) => {
    const n = nameWords(name), v = nameWords(shown);
    return v.length === 0 || n.some((_, i) => v.every((w, j) => n[i + j] === w));
};
/** What a cell prints: its HTML with the tags out. */
const shownText = (/** @type {any} */ cell) => cell.innerHTML.replace(/<[^>]+>/g, ' ');

describe('buildCalendarContainer — a day cell\'s name contains what it shows (Label in Name)', () => {
    // January 2026: Thursday the 1st; Sundays the 4th, 11th, 18th and 25th, which these days avoid.
    const BASE = { 2: '06:20-14:00', 3: '14:00-22:30', 5: '22:00-06:00', 6: 'RD', 7: 'SPARE', 8: 'OFF', 9: 'SEE MANAGER' };
    const OVERRIDES = {
        12: { type: 'annual_leave', value: 'AL' },          13: { type: 'sick', value: 'SICK' },
        14: { type: 'rdw', value: '09:00-17:00' },          15: { type: 'other', value: 'TRG 09:00-17:00' },
        16: { type: 'other', value: 'IND' },                19: { type: 'other', value: 'ASSESS RDW' },
        20: { type: 'other', value: 'TEAM' },               21: { type: 'other', value: 'UNION' },
        22: { type: 'other', value: 'MEET 10:00-12:00' },   23: { type: 'shift', value: '07:15-15:45' },
        26: { type: 'spare_shift', value: 'SPARE' },        27: { type: 'correction', value: 'RD' },
    };
    const build = () => {
        _mockGetBaseShift = (_m, /** @type {Date} */ d) => BASE[d.getDate()] ?? '07:00-15:00';
        for (const [day, ov] of Object.entries(OVERRIDES)) {
            _overrideCache.set(`G. Miller|2026-01-${String(day).padStart(2, '0')}`, { note: '', source: 'manual', ...ov });
        }
        _mockIsBH = (/** @type {Date} */ d) => d.getDate() === 1;
        _mockIsCutoffDate = (/** @type {Date} */ d) => d.getDate() === 17;
        _mockIsPayday = (/** @type {Date} */ d) => d.getDate() === 23;
        _mockIsSameDay = (/** @type {Date} */ a) => a.getDate() === 21;
        return buildCalendarContainer(0, 2026);
    };
    const days = (/** @type {any} */ container) => container._children[1]._children.filter((/** @type {any} */ c) => c.dataset?.detailDay);

    for (const permanentShift of [undefined, 'early', 'late']) {
        test(`every cell, ${permanentShift ? `a permanent-${permanentShift} member` : 'a rotating member'}`, () => {
            _member = { ...FAKE_MEMBER, ...(permanentShift ? { permanentShift } : {}) };
            try {
                const cells = days(build());
                assert.equal(cells.length, 31);
                for (const cell of cells) {
                    const name = cell.getAttribute('aria-label');
                    assert.ok(containsInOrder(name, shownText(cell)),
                        `${cell.dataset.detailDay} prints "${shownText(cell).replace(/\s+/g, ' ').trim()}" but is named "${name}"`);
                    assert.match(name, / — January 2026$/, 'the month still closes the name');
                }
            } finally { _member = FAKE_MEMBER; }
        });
    }

    test('the words a badge abbreviates still follow it, and nothing is said twice', () => {
        const byDay = Object.fromEntries(days(build()).map((/** @type {any} */ c) => [c.dataset.detailDay.split(' ')[1], c.getAttribute('aria-label')]));
        assert.equal(byDay[2],  'Friday 2 — Early 06:20-14:00 — January 2026');
        assert.equal(byDay[6],  'Tuesday 6 — Rest day — January 2026');
        assert.equal(byDay[12], 'Monday 12 — AL, Annual Leave — January 2026');
        assert.equal(byDay[14], 'Wednesday 14 — RDW 09:00-17:00, Rest Day Working — January 2026');
        assert.equal(byDay[15], 'Thursday 15 — Train 09:00-17:00, Training — January 2026');
        assert.equal(byDay[23], 'Friday 23 — Early 07:15-15:45 — Payday — January 2026');
    });
});

describe('buildCalendarContainer — shift classes', () => {
    test('base RD shift → rest-day class on cell', () => {
        const container = buildCalendarContainer(0, 2026);
        const cell = getDayCell(container, 1);
        assert.ok(cell, 'day 1 cell should exist');
        assert.ok(cell._classes.has('rest-day'));
    });

    test('a recorded kind draws its class on a worked weekday (Fri 2 Jan 2026)', () => {
        _mockGetBaseShift = () => '06:00-14:00';
        for (const [type, value, cls] of [['annual_leave', 'AL', 'al-day'], ['sick', 'SICK', 'sick-day']]) {
            _overrideCache.set('G. Miller|2026-01-02', { type, value, note: '', source: 'manual' });
            assert.ok(getDayCell(buildCalendarContainer(0, 2026), 2)?._classes.has(cls), `${value} → ${cls}`);
        }
    });

    // @guards calendar-sunday-suppression
    test('a record the grid must not draw keeps the base class: an absence on a Sunday or a rest day, anything before the start date', () => {
        // Sun 4 Jan 2026 over an Early turn (`_realIsSunday` says so); Fri 2 Jan over a rest day.
        _mockGetBaseShift = (/** @type {any} */ _m, /** @type {Date} */ d) => (d.getDate() === 4 ? '06:00-14:00' : 'RD');
        _overrideCache.set('G. Miller|2026-01-04', { type: 'sick', value: 'SICK', note: '', source: 'manual' });
        _overrideCache.set('G. Miller|2026-01-02', { type: 'sick', value: 'SICK', note: '', source: 'manual' });
        let container = buildCalendarContainer(0, 2026);
        assert.ok(!getDayCell(container, 4)?._classes.has('sick-day'), 'SICK on Sunday must be suppressed');
        assert.ok(getDayCell(container, 4)?._classes.has('early-shift'), 'and the base worked-shift class kept');
        assert.ok(!getDayCell(container, 2)?._classes.has('sick-day'), 'SICK on base RD must be suppressed');
        assert.ok(getDayCell(container, 2)?._classes.has('rest-day'), 'and the rest-day class kept');
        _mockIsBeforeMember = () => true;
        _overrideCache.set('G. Miller|2026-01-02', { type: 'annual_leave', value: 'AL', note: '', source: 'manual' });
        container = buildCalendarContainer(0, 2026);
        assert.ok(!getDayCell(container, 2)?._classes.has('al-day'), 'an override before startDate should be suppressed');
        assert.ok(getDayCell(container, 2)?._classes.has('rest-day'), 'and the base class kept');
    });

    test('RDW override → rdw-day class and tooltip includes shift time', () => {
        _overrideCache.set('G. Miller|2026-01-02', { type: 'rdw', value: '09:00-17:00', note: '', source: 'manual' });
        const container = buildCalendarContainer(0, 2026);
        const cell = getDayCell(container, 2);
        assert.ok(cell?._classes.has('rdw-day'), 'RDW override → rdw-day');
        assert.ok(cell?.dataset.tooltip?.includes('09:00-17:00'), 'tooltip should include RDW time');
    });

    // THE CONSUMER OF `isWorkedShift`, WHICH IS WHY THAT MOCK ENTRY IS THE REAL FUNCTION.
    // A permanent-shift member's worked days are forced to their one badge class; the guard that
    // keeps standby, rest, leave and absence out of that branch is `isWorkedShift` alone. Drop a
    // value from it and the cell silently gains `early-shift`/`late-shift` — a colour and a name
    // that say the member is on duty. SPARE is the quiet one: it is the only value in the set with
    // no override of its own on a normal roster week, so nothing else on the day contradicts it.
    test('a SPARE day on a permanent-shift member draws as standby, not as their shift', () => {
        _member = { name: 'G. Miller', currentWeek: 1, rosterType: 'main', permanentShift: 'early' };
        _mockGetBaseShift = () => 'SPARE';
        const cell = getDayCell(buildCalendarContainer(0, 2026), 2);
        assert.ok(cell?._classes.has('spare-day'), 'SPARE keeps its own class');
        assert.ok(!cell?._classes.has('early-shift'),
            'the permanent-shift branch is for WORKED days — standby is not one');
    });

    test('and a rest day likewise — the same branch, the other end of the set', () => {
        _member = { name: 'G. Miller', currentWeek: 1, rosterType: 'main', permanentShift: 'late' };
        _mockGetBaseShift = () => 'RD';
        const cell = getDayCell(buildCalendarContainer(0, 2026), 2);
        assert.ok(cell?._classes.has('rest-day'));
        assert.ok(!cell?._classes.has('late-shift'));
    });

    test('while a real turn DOES take the permanent-shift class', () => {
        // Otherwise the two above would pass on a renderer that had lost the branch entirely.
        // Deliberately `late` over an EARLY-classified time: `getShiftClass` answers 'early-shift'
        // for any time value, so asserting 'early-shift' here passes with the branch gone — a
        // tautology this test had on its first cut, found by mutating `isWorkedDay` to `false`.
        // Only the permanent-shift branch can put 'late-shift' on a 06:00 turn.
        _member = { name: 'G. Miller', currentWeek: 1, rosterType: 'main', permanentShift: 'late' };
        _mockGetBaseShift = () => '06:00-14:00';
        const cell = getDayCell(buildCalendarContainer(0, 2026), 2);
        assert.ok(cell?._classes.has('late-shift'), 'a worked day still follows the permanent shift');
        // And its twin, the same way round: only the branch can put 'early-shift' on a 14:00 turn. The Late half
        // alone left "a permanent Early member is drawn as Late" green.
        _member = { name: 'G. Miller', currentWeek: 1, rosterType: 'main', permanentShift: 'early' };
        _mockGetBaseShift = () => '14:00-22:00';
        const early = getDayCell(buildCalendarContainer(0, 2026), 2);
        assert.ok(early?._classes.has('early-shift') && !early._classes.has('late-shift'),
            `a permanent Early member's 14:00 turn is drawn as: ${[...early?._classes ?? []].join(' ')}`);
    });
});

// ── WHAT THE RESTATED MOCK COULD NOT SEE ───────────────────────────────────────────────
//
// `override-utils.js` and `roster-data.js` were mocked as hand-written copies until the modules
// themselves were imported above. A copy answers correctly for as long as somebody keeps copying,
// and these two had stopped — so the cases below could not be written at all, because the harness
// would have answered them from a rule the app no longer has.
//
// Organised by what each wrong answer costs a member reading the grid. The Sunday one is the
// expensive direction and it is silent: a worked Sunday drawn as an ordinary turn tells somebody
// their overtime is rostered time, and the rate it is worth is nowhere on the day.
describe('buildCalendarContainer — the real resolver, against values the copy had no branch for', () => {
    test('a legacy WORKED override on a Sunday draws as RDW, not as a turn', () => {
        // `resolveEffectiveShift`, override-utils.js. Sundays are non-contracted for every
        // grade, so work on one is always overtime; new writes are blocked at six places, but a
        // hand-written or legacy `shift` document on a Sunday still has to DISPLAY honestly. The
        // mocked resolver had no branch for this at all — it returned the raw value, so the cell
        // took a worked-shift class and the badge read as an ordinary early turn.
        _mockGetBaseShift = () => 'RD';
        // Jan 4 2026 is a Sunday — `_realIsSunday` says so, and the renderer asks `isSunday`.
        _overrideCache.set('G. Miller|2026-01-04', { type: 'shift', value: '09:00-17:00', note: '', source: 'manual' });
        const cell = getDayCell(buildCalendarContainer(0, 2026), 4);
        assert.ok(cell, 'precondition: the Sunday cell exists');
        assert.ok(cell._classes.has('rdw-day'), 'a worked Sunday is Rest Day Working');
        assert.ok(!cell._classes.has('early-shift'), 'it was drawn as an ordinary rostered turn');
        assert.ok(cell.dataset.tooltip?.includes('09:00-17:00'), 'the hours are still stated');
    });

    test('the SAME override on a weekday is an ordinary turn — the rule is the Sunday, not the type', () => {
        // Otherwise the case above would pass on a resolver that had simply started calling
        // everything RDW.
        _mockGetBaseShift = () => 'RD';
        _overrideCache.set('G. Miller|2026-01-02', { type: 'shift', value: '09:00-17:00', note: '', source: 'manual' });
        const cell = getDayCell(buildCalendarContainer(0, 2026), 2);
        assert.ok(!cell?._classes.has('rdw-day'), 'a Friday turn was promoted to overtime');
    });

    test('a MEETING shows its badge and NO time — it is not tied to a rostered shift', () => {
        // `OTHER_FLAVOURS[...].hideBaseTime`. The mocked table listed three flavours; the shipped
        // one has six, and Meeting and Union course were two of the three it never gained. Under
        // the copy a MEET value did not even parse as an Other day, so it fell through to the
        // unrecognised branch — a leaf-green Other day rendered as a shift the app cannot read.
        _mockGetBaseShift = () => '06:00-14:00';
        _overrideCache.set('G. Miller|2026-01-02', { type: 'other', value: 'MEET', note: '', source: 'manual' });
        const cell = getDayCell(buildCalendarContainer(0, 2026), 2);
        assert.ok(cell?._classes.has('other-day'), 'a Meeting is an Other day');
        assert.ok(cell?.innerHTML.includes('>Meet<'), 'the flavour word');
        assert.ok(!cell?.innerHTML.includes('06:00-'),
            'a Meeting borrowed the rostered shift time it is not tied to');
    });

    test('a TEAM DAY keeps the base time — it happens DURING the shift', () => {
        // The other side of `hideBaseTime`, and the reason the flag exists rather than a blanket
        // rule. Team Day was also absent from the copied table.
        _mockGetBaseShift = () => '06:00-14:00';
        _overrideCache.set('G. Miller|2026-01-02', { type: 'other', value: 'TEAM', note: '', source: 'manual' });
        const cell = getDayCell(buildCalendarContainer(0, 2026), 2);
        assert.ok(cell?._classes.has('other-day'));
        assert.ok(cell?.innerHTML.includes('>Team<'), 'the flavour word');
        assert.ok(cell?.innerHTML.includes('06:00-'), 'a Team Day runs during the rostered turn');
    });
});

// ── buildCalendarContainer — special day markers ──────────────────────────────

// ── WHAT THE ROSTER SAID BEFORE THE CHANGE ─────────────────────────────────────────────
//
// Reported from a phone: the day panel said "Early shift 07:00-16:00" and nothing said the week
// underneath was a SPARE week. Those are different weeks of somebody's life — a spare week is one
// with no assigned duties, so being given a turn on it is not the same fact as a rostered turn
// being moved — and the panel had no way to tell them apart.
//
// Organised by what a wrong answer COSTS. Saying nothing when the roster DID change is the reported
// defect and is silent. Claiming a change that did not happen is worse in a different way: it
// invites a member to query a shift with their manager that nobody ever altered.
// A CHAINED CHANGE — WHAT THE PAIR CAN SAY, AND WHAT IT CANNOT (v22.79, external review).
//
// The left badge is `getBaseShift`: the member's own pattern, with start-date suppression, the
// Christmas rules and any scheduled roster change applied. It is NOT the value that was on the day
// immediately before the current one, and overrides chain — a rest day can be given an allocated
// turn, and that turn can later be replaced by annual leave. The AL document keeps `replacedType`
// so the entitlement maths stays right, but it does not keep the turn's VALUE, so the previous
// shift is genuinely unrecoverable from what the calendar holds.
//
// Labelled only "Changed", the panel therefore stated a change that never happened — rest day
// straight to annual leave — for somebody who was due to work 07:00-16:00 the moment before. The
// data was never wrong; the sentence around it was, and it is the sentence a member reads.
//
// THE TWO HALVES ARE ONE TEST ON PURPOSE. Asserting the data is base-derived, and asserting the
// label says so, are each true of the shipped defect when checked alone — which is exactly how the
// `proposeCopyName` bug survived in the naming suite. They only mean something together.
describe('a chained change says which value it is showing', () => {
    test('the left badge is the BASE ROSTER, and the panel names it as that', () => {
        // Base roster: a rest day. Somebody allocated 07:00-16:00 on it; annual leave then replaced
        // that turn, which is why the winning document carries `replacedType: 'shift'`.
        _mockGetBaseShift = () => 'RD';
        _overrideCache.set('G. Miller|2026-01-02', {
            type: 'annual_leave', value: 'AL', note: '', source: 'manual',
            changedBy: 'S. Siexample', replacedType: 'shift',
        });
        const cell = getDayCell(buildCalendarContainer(0, 2026), 2);

        assert.equal(cell?.dataset.detailBaseShift, 'RD',
            'the left badge is the base roster — it is NOT 07:00-16:00, the value that was actually '
            + 'on the day before the leave, which nothing in the calendar still holds');
        assert.equal(cell?.dataset.detailNowShift, 'AL');

        const html = readFileSync(new URL('./index.html', REPO_ROOT_URL), 'utf8');
        const eyebrow = html.match(/<span class="ddc-eyebrow"[^>]*>([^<]*)<\/span>/)?.[1] ?? '';
        assert.match(eyebrow, /base roster/i,
            `the panel labels that pair "${eyebrow}". The left badge is the base roster and the `
            + 'right one is now; a label that does not say so reads as "what it was immediately '
            + 'before", which on a chained change is a change that never happened');
    });

    test('the ordinary single change is unharmed — the base IS the previous value there', () => {
        _mockGetBaseShift = () => '06:00-14:00';
        _overrideCache.set('G. Miller|2026-01-02',
            { type: 'annual_leave', value: 'AL', note: '', source: 'manual', changedBy: 'S. Siexample' });
        const cell = getDayCell(buildCalendarContainer(0, 2026), 2);
        assert.equal(cell?.dataset.detailBaseShift, '06:00-14:00');
        assert.equal(cell?.dataset.detailNowShift, 'AL');
    });
});

describe('who changed the day', () => {
    // The owner asked for the person's name (Sep 2026). Two answers, and they are NOT the same
    // shape: a roster upload is the weekly roster arriving, and its `changedBy` is whoever ran the
    // upload — naming them would say they chose the shift.
    test('a manual change names the person who made it', () => {
        _mockGetBaseShift = () => '06:00-14:00';
        _overrideCache.set('G. Miller|2026-01-02',
            { type: 'annual_leave', value: 'AL', note: '', source: 'manual', changedBy: 'S. Siexample' });
        const cell = getDayCell(buildCalendarContainer(0, 2026), 2);
        assert.equal(cell?.dataset.detailBy, 'Last saved by S. Siexample');
    });

    test('a ROSTER UPLOAD does not name the uploader — it names the roster', () => {
        _mockGetBaseShift = () => 'SPARE';
        _overrideCache.set('G. Miller|2026-01-02',
            { type: 'shift', value: '07:00-16:00', note: '', source: 'roster_import', changedBy: 'G. Miller' });
        const cell = getDayCell(buildCalendarContainer(0, 2026), 2);
        assert.equal(cell?.dataset.detailBy, 'From the weekly roster',
            'the uploader is named as though they chose the shift. They ran an import; the roster '
            + 'is what decided the day, and the member would ask the wrong person about it');
    });

    test('a document that cannot say says NOTHING — it never guesses a colleague', () => {
        _mockGetBaseShift = () => '06:00-14:00';
        _overrideCache.set('G. Miller|2026-01-02',
            { type: 'annual_leave', value: 'AL', note: '', source: 'manual' });   // legacy: no changedBy
        const cell = getDayCell(buildCalendarContainer(0, 2026), 2);
        assert.equal(cell?.dataset.detailBy, undefined,
            'a row with no changedBy produced a provenance line anyway — this line names a real '
            + 'colleague, so an absent one is the only honest answer');
    });
});

// THE LINE THAT SAYS WHAT A DAY MEANS, on the cell for the panel to read (test/day-detail-explains.test.mjs has the words;
// this is the one place they are handed over, and deleting it left every suite green — 24 Dec 2026).
describe('what a day means travels on its cell', () => {
    const noteFor = (/** @type {string} */ base, /** @type {any} */ override) => {
        _mockGetBaseShift = () => base;
        if (override) _overrideCache.set('G. Miller|2026-01-02', { note: '', source: 'manual', ...override });
        return getDayCell(buildCalendarContainer(0, 2026), 2)?.dataset.detailKindNote;
    };
    test('a Spare day, and Training on a rest day, each say what they are', () => {
        assert.equal(noteFor('SPARE'), shiftExplanation('SPARE', false));
        assert.ok(noteFor('SPARE'), 'premise: a Spare day has words');
        assert.equal(noteFor('RD', { type: 'other', value: 'TRG RDW' }), shiftExplanation('TRG RDW', false));
        assert.ok(noteFor('RD', { type: 'other', value: 'TRG RDW' }), 'premise: so does Training on a rest day');
    });
    test('an ordinary worked day says nothing more', () => {
        assert.equal(noteFor('06:00-14:00'), undefined);
    });
});

describe('buildCalendarContainer — the base-roster line', () => {
    test('an override over a SPARE week says so — the reported case', () => {
        _mockGetBaseShift = () => 'SPARE';
        _overrideCache.set('G. Miller|2026-01-02', { type: 'shift', value: '07:00-16:00', note: '', source: 'manual' });
        const cell = getDayCell(buildCalendarContainer(0, 2026), 2);
        assert.equal(cell?.dataset.detailBaseShift, 'SPARE',
            'the raw base VALUE is not carried, so the panel cannot derive the badge colour from '
            + 'the same function the grid uses');
        assert.equal(cell?.dataset.detailNowShift, '07:00-16:00');
        assert.equal(cell?.dataset.detailBase, 'Spare day',
            'a shift given on a spare week does not say the week was spare — the panel reads exactly '
            + 'like an ordinary rostered turn, which is the defect this was written for');
        assert.match(String(cell?.dataset.detailShift), /Early shift 07:00-16:00/);
    });

    test('no override → NO base line, because nothing changed', () => {
        _mockGetBaseShift = () => '06:00-14:00';
        const cell = getDayCell(buildCalendarContainer(0, 2026), 2);
        assert.equal(cell?.dataset.detailBaseShift, undefined,
            'an unchanged day carries the badge pair, so the panel draws a transition that did not '
            + 'happen');
        assert.equal(cell?.dataset.detailBase, undefined,
            'an unchanged day claims a change. "Changed from Early shift" under "Early shift" is '
            + 'both noise and an invitation to query a shift nobody altered');
    });

    test('a rest day recorded over a day the roster writes "OFF" is still a rest day: no change', () => {
        // Bilingual and fixed lines spell some rest days OFF; a saved one is always RD (whole-app review, 23 Dec 2026).
        _mockGetBaseShift = () => 'OFF';
        _overrideCache.set('G. Miller|2026-01-02', { type: 'correction', value: 'RD', note: '', source: 'manual', changedBy: 'S. Siexample' });
        const cell = getDayCell(buildCalendarContainer(0, 2026), 2);
        assert.equal(cell?.dataset.detailNowShift, undefined, 'premise and rule: "Rest day, changed from Rest day" said nothing');
        assert.equal(cell?.dataset.detailBase, undefined);
        _overrideCache.set('G. Miller|2026-01-02', { type: 'shift', value: '07:00-16:00', note: '', source: 'manual' });
        assert.equal(getDayCell(buildCalendarContainer(0, 2026), 2)?.dataset.detailBaseShift, 'OFF', 'work on it is still a change');
    });

    test('an override that resolves BACK to the base claims no change', () => {
        // A SICK override on a Sunday is display-suppressed, so the effective shift IS the base.
        _mockGetBaseShift = () => '06:00-14:00';
        _overrideCache.set('G. Miller|2026-01-04', { type: 'sick', value: 'SICK', note: '', source: 'manual' });
        const cell = getDayCell(buildCalendarContainer(0, 2026), 4);   // Jan 4 2026 is a Sunday
        assert.equal(cell?.dataset.detailBase, undefined,
            'a suppressed override produced a base line, so the panel announces a change the rest of '
            + 'the app has deliberately decided not to show');
    });

    test('AL over a rostered turn names the turn it replaced', () => {
        _mockGetBaseShift = () => '06:00-14:00';
        _overrideCache.set('G. Miller|2026-01-02', { type: 'annual_leave', value: 'AL', note: '', source: 'manual' });
        const cell = getDayCell(buildCalendarContainer(0, 2026), 2);
        assert.equal(cell?.dataset.detailBase, 'Early shift 06:00-14:00');
    });

    test('a permanent-shift member still gets the TIME on the base line', () => {
        // Their badge never varies, so the effective label omits the time by design. The base line
        // is the one place the time is the whole answer: without it a 06:20 changed to 07:00 reads
        // "Changed from Early shift", which states that something changed and not what.
        _member = { name: 'G. Miller', currentWeek: 1, rosterType: 'main', permanentShift: 'early' };
        _mockGetBaseShift = () => '06:20-14:20';
        _overrideCache.set('G. Miller|2026-01-02', { type: 'shift', value: '07:00-16:00', note: '', source: 'manual' });
        const cell = getDayCell(buildCalendarContainer(0, 2026), 2);
        assert.equal(cell?.dataset.detailBase, 'Early shift 06:20-14:20');
    });

    test('…and the SPOKEN new side carries its time too — a change that is only a time is still said', () => {
        // The headline leaves the time out for such a member (`detailShift`); the panel's one spoken
        // sentence reads `detailNowSaid`, so it heard "changed to Early shift" and not what changed.
        _member = { name: 'A. Person', currentWeek: 1, rosterType: 'main', permanentShift: 'early' };
        _mockGetBaseShift = () => '06:20-14:20';
        _overrideCache.set('A. Person|2026-01-02', { type: 'shift', value: '07:00-16:00', note: '', source: 'manual' });
        const cell = getDayCell(buildCalendarContainer(0, 2026), 2);
        assert.equal(cell?.dataset.detailShift, 'Early shift', 'premise: the headline omits the time by design');
        assert.equal(cell?.dataset.detailNowSaid, 'Early shift 07:00-16:00');
    });

    test('every day carries WHOSE day it is — the member the grid was drawn for — for the panel to name', () => {
        // The day panel names the member under the date: the Calendar shows a
        // colleague's days as readily as the reader's own, and on a phone the glass hides the picker.
        _member = { name: 'A. Person', currentWeek: 1, rosterType: 'main' };
        const cells = buildCalendarContainer(0, 2026)._children[1]._children.filter(c => c.dataset?.detailDay);
        assert.equal(cells.length, 31, 'premise: every day of January was drawn');
        assert.deepEqual([...new Set(cells.map(c => c.dataset.detailWho))], ['A. Person']);
        // …and which day, as the panel's links read it: never parsed back out of the words.
        assert.deepEqual(cells.map(c => [c.dataset.detailIso, c.dataset.detailYear]),
            Array.from({ length: 31 }, (_, i) => [`2026-01-${String(i + 1).padStart(2, '0')}`, '2026']));
    });

    test('an ordinary change: the spoken new side is the headline\'s words, and the left badge is the base roster', () => {
        _member = { name: 'A. Person', currentWeek: 1, rosterType: 'main' };
        _mockGetBaseShift = () => '06:00-14:00';
        _overrideCache.set('A. Person|2026-01-02', { type: 'annual_leave', value: 'AL', note: '', source: 'manual' });
        const cell = getDayCell(buildCalendarContainer(0, 2026), 2);
        assert.equal(cell?.dataset.detailNowSaid, cell?.dataset.detailShift);
        assert.equal(cell?.dataset.detailFromChristmas, undefined, 'a day outside Christmas was captioned as Christmas leave');
    });
});

describe('buildCalendarContainer — special markers', () => {
    test('payday cell → payday class and data-payday-iso set', () => {
        _mockIsPayday = () => true;
        const container = buildCalendarContainer(0, 2026);
        const cell = getDayCell(container, 1);
        assert.ok(cell?._classes.has('payday'));
        assert.equal(cell?.dataset.paydayIso, '2026-01-01');
        assert.equal(cell?.dataset.tooltip, 'Rest day · Payday');
    });

    test('cutoff cell → cutoff class and data-cutoff-iso set', () => {
        _mockIsCutoffDate = () => true;
        const container = buildCalendarContainer(0, 2026);
        const cell = getDayCell(container, 1);
        assert.ok(cell?._classes.has('cutoff'));
        assert.equal(cell?.dataset.cutoffIso, '2026-01-01');
    });

    test('today cell → today class and tabindex=0', () => {
        // Only Jan 15 counts as today
        _mockIsSameDay = (a) => a.getDate() === 15;
        const container = buildCalendarContainer(0, 2026);
        const todayCell = getDayCell(container, 15);
        assert.ok(todayCell?._classes.has('today'));
        assert.equal(todayCell?.getAttribute('tabindex'), '0');
    });

    test('non-today cells have tabindex=-1 (except the roving anchor)', () => {
        // No today → first cell is the roving anchor at tabindex=0; all others at -1
        const container = buildCalendarContainer(0, 2026);
        const cell5 = getDayCell(container, 5);
        assert.equal(cell5?.getAttribute('tabindex'), '-1');
    });

    test('bank holiday cell → bank-holiday class', () => {
        _mockIsBH = () => true;
        const container = buildCalendarContainer(0, 2026);
        const cell = getDayCell(container, 1);
        assert.ok(cell?._classes.has('bank-holiday'));
        assert.equal(cell?.dataset.detailExtras, 'Bank holiday');
    });

    test('Christmas Day and Easter Sunday each wear their class and carry their name and icon to the panel', () => {
        _mockIsXmas = (/** @type {Date} */ d) => d.getDate() === 1;
        _mockIsEaster = (/** @type {Date} */ d) => d.getDate() === 4;
        const container = buildCalendarContainer(0, 2026);
        for (const [day, cls, icon, label] of /** @type {const} */ ([[1, 'christmas-day', '🎄', 'Christmas Day'], [4, 'easter-day', '🐣', 'Easter Sunday']])) {
            const cell = getDayCell(container, day);
            assert.ok(cell?._classes.has(cls), cls);
            assert.deepEqual(JSON.parse(cell?.dataset.detailMarkers), [{ icon, label }]);
        }
        assert.ok(!getDayCell(container, 2)?._classes.has('christmas-day'), 'premise: on that day alone');
    });

    test('payday aria-label includes Payday', () => {
        _mockIsPayday = d => d.getDate() === 1;
        const container = buildCalendarContainer(0, 2026);
        const cell = getDayCell(container, 1);
        assert.ok(cell?.getAttribute('aria-label')?.includes('Payday'));
    });

    // The INVERSE of what this asserted until v22.69, and it is a privacy guard rather than a
    // tidy-up. `note` is free text about a named colleague; no save path has ever offered a field
    // for it and no override in production carries one, so its only effect was that a value
    // arriving from anywhere — a hand-written doc, an old import, a future writer — would be
    // painted onto the calendar. The field is still WRITTEN (firestore.rules requires it present),
    // so a value can still reach this renderer; what must not happen is that it reaches the DOM.
    // Asserted across the tooltip AND every data-* attribute, because the day-detail panel reads
    // the cell's dataset and a note re-added to either surface would be invisible to the other.
    test('a stored note reaches NEITHER the tooltip nor any data-* attribute', () => {
        _overrideCache.set('G. Miller|2026-01-02', { type: 'annual_leave', value: 'AL', note: 'Annual holiday', source: 'manual' });
        const container = buildCalendarContainer(0, 2026);
        const cell = getDayCell(container, 2);
        assert.ok(cell, 'the day cell should exist');
        assert.ok(!cell.dataset.tooltip?.includes('Annual holiday'), 'the note must not be in the tooltip');
        for (const [k, v] of Object.entries(cell.dataset)) {
            assert.ok(!String(v).includes('Annual holiday'),
                `the note must not be carried in data-${k} (it read "${v}")`);
        }
        // ...and the override itself still renders, so this is a removed FIELD, not a removed day.
        assert.ok(cell.dataset.tooltip?.includes('Annual Leave'), 'the AL day itself should still render');
    });
});

// ── buildCalendarContainer — grid structure ───────────────────────────────────

describe('buildCalendarContainer — grid structure', () => {
    test('January 2026: the container, 7 day headers, 4 hidden leading fillers (it starts on a Thursday), 31 day buttons', () => {
        const container = buildCalendarContainer(0, 2026);
        assert.ok(container._classes.has('calendar-container'));
        const grid = container._children[1];
        const headers = grid._children.slice(0, 7);
        assert.ok(headers.every(h => h._classes.has('day-header')), '7 day-header columns');
        grid._children.slice(7, 11).forEach((c, i) => {
            assert.ok(c._classes.has('other-month'), `leading cell ${i} should be other-month`);
            assert.equal(c.getAttribute('aria-hidden'), 'true', `leading cell ${i} should be aria-hidden`);
        });
        assert.ok(!grid._children[11]._classes.has('other-month'), 'the 1st follows the fourth filler');
        const inMonthCells = grid._children.filter(c =>
            !c._classes.has('other-month') && (c.getAttribute?.('aria-label') || '').includes('January 2026'));
        assert.equal(inMonthCells.length, 31);
        assert.equal(getDayCell(container, 1)?.getAttribute('role'), 'button');
    });

    test('the greyed days either side carry their own dates, and fill the last week, never one more', () => {
        // January 2026: Thursday to Saturday. March 2026: Sunday to Tuesday.
        noteKnowledge('2026-03', 'authoritative');
        const greyed = (/** @type {number} */ month) => {
            const days = buildCalendarContainer(month, 2026)._children[1]._children.slice(7);
            const first = days.findIndex(c => !c._classes.has('other-month'));
            const said = (/** @type {any[]} */ cells) => cells.map(c => Number(/>(\d+)</.exec(c.innerHTML)?.[1]));
            return { before: said(days.slice(0, first)), after: said(days.slice(first).filter(c => c._classes.has('other-month'))) };
        };
        assert.deepEqual(greyed(0), { before: [28, 29, 30, 31], after: [] });
        assert.deepEqual(greyed(2), { before: [], after: [1, 2, 3, 4] });
    });
});

// ── rovingCellFor — which cell a drawn grid gives keyboard focus to ───────────────
// The day is the one calendar-redraw.js kept for a background repaint (its `focusDay`), matched by
// the cell's `data-detail-day`. The ORDER that needs it is calendar-redraw.test.mjs's "which day a
// redraw gives focus back to"; this is the lookup on a REAL grid, and its fall-back.
describe('rovingCellFor', () => {
    const tabStops = (container) => container.querySelectorAll('.calendar-day:not(.other-month)')
        .filter(c => c.getAttribute('tabindex') === '0');

    test('the kept day takes focus AND the roving tab stop, from the anchor', () => {
        _mockIsSameDay = (a) => a.getDate() === 14;          // today, the anchor: Wednesday 14 January
        const container = buildCalendarContainer(0, 2026);
        const cell = rovingCellFor(container, 'Friday 16 January 2026');
        assert.equal(cell, getDayCell(container, 16));
        assert.deepEqual(tabStops(container), [cell], 'one tab stop, on the kept day — Tab out and back returns to it');
    });

    test('no kept day: the anchor, as before (today, else the 1st)', () => {
        _mockIsSameDay = (a) => a.getDate() === 14;
        const today = buildCalendarContainer(0, 2026);
        assert.equal(rovingCellFor(today, null), getDayCell(today, 14));
        _mockIsSameDay = () => false;
        const noToday = buildCalendarContainer(0, 2026);
        assert.equal(rovingCellFor(noToday, null), getDayCell(noToday, 1));
    });

    test('a kept day this grid does not have falls back to the anchor — another month\'s day, or a 31st February lacks', () => {
        _mockIsSameDay = (a) => a.getDate() === 14;
        const jan = buildCalendarContainer(0, 2026);
        assert.equal(rovingCellFor(jan, 'Friday 18 September 2026'), getDayCell(jan, 14));
        assert.deepEqual(tabStops(jan), [getDayCell(jan, 14)], 'the tab stop did not move');
        // The 31st on the grid that has it is kept; on February's, the same words find no cell.
        assert.equal(rovingCellFor(jan, 'Saturday 31 January 2026'), getDayCell(jan, 31));
        noteKnowledge('2026-02', 'authoritative');
        const feb = buildCalendarContainer(1, 2026);
        assert.equal(rovingCellFor(feb, 'Saturday 31 January 2026')?.dataset.detailDay, 'Saturday 14 February 2026');
    });

    test('a panel with no day cells gives nothing to focus', () => {
        assert.equal(rovingCellFor({ querySelectorAll: () => [] }, 'Friday 16 January 2026'), null);
    });
});

// ── Christmas leave — the renderer draws what christmas-leave.js decides ───────────────
//
// The rules are tested in christmas-leave.test.mjs. What only this file can see is the WIRING: that
// the grid asks them at all, that the day panel's "changed from" pair names what the member was
// ROSTERED (not the rest day `getBaseShift` makes both days), and that a worked Boxing Day carries
// the year its day in lieu is added to. A real member, so "due at work" is the real pattern.
describe('Christmas leave — due at work on 25/26 December shows as leave that is never counted', () => {
    const XMAS = new Date(2026, 11, 25), BOXING = new Date(2026, 11, 26);
    // Due at work = a shift on the pattern; never a spare day there (owner decision).
    const due = (/** @type {any} */ m, /** @type {Date} */ d) => !['RD', 'OFF', 'SPARE'].includes(realRosterData.getPatternShift(m, d));
    const MEMBER = realRosterData.teamMembers.find(m => m.role === 'CEA' && !m.hidden && !m.startDate
        && due(m, XMAS) && due(m, BOXING));
    const RESTER = realRosterData.teamMembers.find(m => m.role === 'CEA' && !m.hidden && !m.startDate && !due(m, BOXING));
    const cellFor = (/** @type {any} */ container, /** @type {number} */ day) =>
        container._children[1]._children.find(c => new RegExp(`\\b${day} December 2026\\b`).test(c.dataset?.detailDay || ''));
    const build = (/** @type {any} */ member) => {
        noteKnowledge('2026-12', 'authoritative');
        _member = member;
        try { return buildCalendarContainer(11, 2026); } finally { _member = FAKE_MEMBER; }
    };

    test('the fixtures exist on the real roster', () => {
        assert.ok(MEMBER, 'needs a CEA due at work on both days in 2026');
        assert.ok(RESTER, 'needs a CEA resting on Boxing Day 2026');
    });

    test('nothing recorded: annual leave, said to be Christmas leave, changed from what was ROSTERED', () => {
        const cell = cellFor(build(MEMBER), 25);
        assert.equal(cell.dataset.detailShiftValue, 'AL');
        assert.equal(cell.dataset.detailChristmas, 'Christmas Day');
        assert.match(cell.getAttribute('aria-label'), /Annual Leave \(Christmas, not counted\)/);
        // The pair must not read "Rest → Annual Leave" about somebody rostered a turn that day.
        assert.equal(cell.dataset.detailBaseShift, realRosterData.getPatternShift(MEMBER, XMAS));
        assert.notEqual(cell.dataset.detailBaseShift, 'RD');
        assert.equal(cell.dataset.detailBy, undefined, 'Christmas leave is nobody\'s change');
        assert.equal(cell.dataset.detailFromChristmas, undefined, 'the left badge is the pattern, the base roster');
    });

    test('a worked Boxing Day is work, and carries its year, which its day in lieu is worded from', () => {
        _overrideCache.set(`${MEMBER.name}|2026-12-26`, { type: 'rdw', value: '06:00-14:00', note: '', source: 'manual' });
        const cell = cellFor(build(MEMBER), 26);
        assert.equal(cell.dataset.detailShiftValue, 'RDW');
        assert.equal(cell.dataset.detailChristmas, undefined);
        assert.equal(cell.dataset.detailBoxingYear, '2026');
    });

    test('a Dispatcher whose Boxing Day is a bank holiday earns the day as anybody does (owner decision)', () => {
        const BOXING_2028 = new Date(2028, 11, 26);   // a Tuesday, and a bank holiday
        const disp = realRosterData.teamMembers.find(m => m.role === 'Dispatcher' && !m.hidden && !m.startDate && due(m, BOXING_2028));
        assert.ok(disp, 'needs a Dispatcher due at work on Boxing Day 2028');
        _overrideCache.set(`${disp.name}|2028-12-26`, { type: 'rdw', value: '06:00-14:00', note: '', source: 'manual' });
        _mockIsBH = (/** @type {Date} */ d) => realRosterData.isBankHoliday(d);   // the real calendar (beforeEach resets it)
        noteKnowledge('2028-12', 'authoritative');
        _member = disp;
        /** @type {any} */ let container;
        try { container = buildCalendarContainer(11, 2028); } finally { _member = FAKE_MEMBER; }
        const cell = container._children[1]._children.find(c => /\b26 December 2028\b/.test(c.dataset?.detailDay || ''));
        assert.equal(cell.dataset.detailBoxingYear, '2028');
    });

    test('an absence hidden under the leave lends it no "changed by" line', () => {
        // An absence on a rest day is suppressed on every date (isOverrideDisplaySuppressed), so the
        // day shows Christmas leave — which comes from the roster, and is nobody's change.
        _overrideCache.set(`${MEMBER.name}|2026-12-25`, { type: 'sick', value: 'SICK', note: '', source: 'manual', changedBy: 'X. Manager' });
        const cell = cellFor(build(MEMBER), 25);
        assert.equal(cell.dataset.detailChristmas, 'Christmas Day');
        assert.equal(cell.dataset.detailBy, undefined);
    });

    test('a Spare saved on Boxing Day before Save refused one is not drawn — the day is what it would be without it (owner decision)', () => {
        for (const [m, shows] of [[RESTER, (/** @type {any} */ c) => c.dataset.detailShiftValue !== 'SPARE'],
                                  [MEMBER, (/** @type {any} */ c) => c.dataset.detailShiftValue === 'AL' && c.dataset.detailChristmas === 'Boxing Day']]) {
            _overrideCache.set(`${m.name}|2026-12-26`, { type: 'spare_shift', value: 'SPARE', note: '', source: 'roster_import' });
            const cell = cellFor(build(m), 26);
            assert.ok(shows(cell), `${m === MEMBER ? 'due at work' : 'resting'}: drew ${cell.dataset.detailShiftValue}`);
            assert.doesNotMatch(cell.getAttribute('aria-label') ?? '', /Spare/, 'the day\'s name still said Spare');
        }
        // …and the day before is untouched: a Spare on 24 December is still a Spare day.
        _overrideCache.set(`${RESTER.name}|2026-12-24`, { type: 'spare_shift', value: 'SPARE', note: '', source: 'roster_import' });
        assert.equal(cellFor(build(RESTER), 24).dataset.detailShiftValue, 'SPARE');
    });

    // The audit's T1/T2: the day in lieu is BOXING Day's, and only for a Boxing Day that was WORKED.
    test('a worked Christmas Day earns no Boxing Day line; nor does a Boxing Day corrected to rest', () => {
        _overrideCache.set(`${MEMBER.name}|2026-12-25`, { type: 'rdw', value: '06:00-14:00', note: '', source: 'manual' });
        _overrideCache.set(`${MEMBER.name}|2026-12-26`, { type: 'correction', value: 'RD', note: '', source: 'manual' });
        const container = build(MEMBER);
        const xmasDay = cellFor(container, 25), boxing = cellFor(container, 26);
        assert.equal(xmasDay.dataset.detailShiftValue, 'RDW', 'premise: Christmas Day was worked');
        assert.equal(xmasDay.dataset.detailBoxingYear, undefined, 'Christmas Day earns no Boxing Day\'s day in lieu');
        assert.equal(boxing.dataset.detailShiftValue, 'RD', 'premise: Boxing Day was corrected to rest');
        assert.equal(boxing.dataset.detailBoxingYear, undefined, 'a rest day earns nothing');
    });

    test('not due at work: a rest day, and nothing about Christmas leave or a day in lieu', () => {
        _overrideCache.set(`${RESTER.name}|2026-12-26`, { type: 'rdw', value: '06:00-14:00', note: '', source: 'manual' });
        const cell = cellFor(build(RESTER), 26);
        assert.equal(cell.dataset.detailChristmas, undefined);
        assert.equal(cell.dataset.detailBoxingYear, undefined, 'overtime from a rest day earns no day in lieu');
    });

    test('worked on the pattern\'s own times: changed from the LEAVE, and says who by (6 Nov 2026 review)', () => {
        // Unrecorded, the day is annual leave; a record made it work. Compared with the pattern, the
        // same times read "As rostered" with no "changed by" line, on a day worked only because of it.
        const times = realRosterData.getPatternShift(MEMBER, XMAS);
        _overrideCache.set(`${MEMBER.name}|2026-12-25`, { type: 'shift', value: times, note: '', source: 'manual', changedBy: 'X. Manager' });
        const cell = cellFor(build(MEMBER), 25);
        assert.equal(cell.dataset.detailShiftValue, times);
        assert.equal(cell.dataset.detailBaseShift, 'AL', 'the pair reads Annual Leave → the shift');
        assert.equal(cell.dataset.detailAsRostered, undefined, 'not "As rostered": a record changed the day');
        assert.ok(cell.dataset.detailBy, 'and the record says who made it');
        // …and the panel names that left badge as the Christmas leave it is. Called the
        // "base roster", it said the turn on the right was not this member's roster — it was.
        assert.equal(cell.dataset.detailFromChristmas, '1', 'the panel would caption Christmas leave as the base roster');
    });

    test('a correction to rest on a Christmas day the member was due to work: changed from the leave, and says so', () => {
        _overrideCache.set(`${MEMBER.name}|2026-12-25`, { type: 'correction', value: 'RD', note: '', source: 'manual', changedBy: 'X. Manager' });
        const cell = cellFor(build(MEMBER), 25);
        assert.equal(cell.dataset.detailNowShift, 'RD', 'premise: the record applies');
        assert.equal(cell.dataset.detailBaseShift, 'AL', 'the pair starts at the leave the record changed');
        assert.equal(cell.dataset.detailFromChristmas, '1', 'and the panel says it is Christmas leave, not the base roster');
    });

    test('leave RECORDED on a Christmas day the member was due to work: from the pattern, with who (7 Nov 2026 review)', () => {
        // Leave booked there before v25.37, or by a roster import. Compared with the leave the day
        // would have had anyway, it read "As rostered" beside a line saying leave was recorded here.
        _overrideCache.set(`${MEMBER.name}|2026-12-25`, { type: 'annual_leave', value: 'AL', note: '', source: 'manual', changedBy: 'X. Manager' });
        const cell = cellFor(build(MEMBER), 25);
        assert.equal(cell.dataset.detailShiftValue, 'AL');
        assert.equal(cell.dataset.detailBaseShift, realRosterData.getPatternShift(MEMBER, XMAS), 'the pair reads the rostered turn → Annual Leave');
        assert.equal(cell.dataset.detailAsRostered, undefined, 'not "As rostered": a record is on the day');
        assert.ok(cell.dataset.detailBy, 'and the record says who made it');
        assert.equal(cell.dataset.detailChristmasRecorded, 'Christmas Day');
        assert.equal(cell.dataset.detailFromChristmas, undefined, 'the left badge is the pattern, the base roster');
    });

    test('leave RECORDED on a Christmas day is not counted either, and says so (6 Nov 2026 review)', () => {
        // Not due at work, so this is not the pattern's leave: a stored record, which
        // consumesEntitlement does not charge. It was labelled plain "Annual Leave".
        _overrideCache.set(`${RESTER.name}|2026-12-26`, { type: 'annual_leave', value: 'AL', note: '', source: 'manual', changedBy: 'X. Manager' });
        const cell = cellFor(build(RESTER), 26);
        assert.equal(cell.dataset.detailShiftValue, 'AL');
        assert.match(cell.getAttribute('aria-label'), /Annual Leave \(Christmas, not counted\)/);
        assert.equal(cell.dataset.detailChristmas, undefined, 'it is not the pattern\'s Christmas leave');
        assert.equal(cell.dataset.detailChristmasRecorded, 'Boxing Day');
        assert.ok(cell.dataset.detailBy, 'somebody recorded it, so the panel still says who');
    });
});

// ── THE CELL'S FACE ──────────────
// The word, the times beneath, and one mark in the corner, worked out from the parts the badge and time are drawn
// from, so the face can never say other than the cell. Pure first; then through buildCalendarContainer, the entry point.
describe('cellFace — the day\'s face says what its badge and time say', () => {
    const NONE = /** @type {{icon:string,label:string}[]} */ ([]);
    test('a timed day: its kind\'s word, start and finish beneath, and its emoji in the corner', () => {
        assert.deepEqual(cellFace({ shift: '06:20-14:20', isWorkedDay: true, markers: NONE, rest: false }),
            { words: [['sf-kind', 'Early'], ['sf-start', '06:20'], ['sf-end', '14:20']], corner: '', glyph: '☀️' });
    });
    test('a member whose turns all wear one kind: the kind they wear, not the time\'s', () => {
        const face = cellFace({ shift: '06:20-14:20', member: { permanentShift: 'late' }, isWorkedDay: true, markers: NONE, rest: false });
        assert.equal(face.glyph, '🌙');
        assert.deepEqual(face.words, [['sf-word', 'Late']], 'no time is printed for them, so none is drawn');
    });
    test('a value the app cannot read stays on show, broken after its first hyphen', () => {
        assert.deepEqual(cellFace({ shift: '07:00-1500', isWorkedDay: true, markers: NONE, rest: false }).words,
            [['sf-raw', '07:00-'], ['sf-raw', '1500']]);
    });
    test('a rest day: its word, and no emoji in the corner', () => {
        assert.deepEqual(cellFace({ shift: 'RD', isWorkedDay: false, markers: NONE, rest: true }), { words: [['sf-word', 'Rest']], corner: '', glyph: '' });
    });
    test('the corner says what the day is or pays, in place of the emoji — never Today, nor Christmas Day\'s own marks', () => {
        const at = (/** @type {{icon:string,label:string}[]} */ markers) => cellFace({ shift: 'AL', isWorkedDay: false, markers, rest: false });
        assert.deepEqual(at([{ icon: '💷', label: 'Payday' }]), { words: [['sf-word', 'AL']], corner: '💷', glyph: '' });
        assert.deepEqual(at([{ icon: '📍', label: 'Today' }]).corner, '', 'today is ringed, not marked');
        assert.equal(at([{ icon: '🎄', label: 'Christmas Day' }, { icon: '⭐', label: 'Bank holiday' }]).corner, '', 'the tree says both');
        assert.equal(at([{ icon: '⭐', label: 'Bank holiday' }, { icon: '✂️', label: 'Pay cut-off' }]).corner, '⭐✂️');
    });
});

describe('buildCalendarContainer — every day is drawn with its face', () => {
    test('a payday is drawn with its words and its corner, each hidden from a screen reader (the cell\'s name says them)', () => {
        _mockGetBaseShift = () => '14:00-22:30';
        _mockIsPayday = (/** @type {Date} */ d) => d.getDate() === 2;
        const cell = getDayCell(buildCalendarContainer(0, 2026), 2);
        const corner = cell?._children.find(c => c._classes?.has('sf-corner'));
        const body = cell?._children.find(c => c._classes?.has('sf-body'));
        assert.equal(corner?.textContent, '💷');
        assert.equal(corner?.getAttribute('aria-hidden'), 'true');
        assert.equal(body?.getAttribute('aria-hidden'), 'true');
        assert.deepEqual(body?._children.map(w => [w.className, w.dataset.t]), [['sf-kind', 'Late'], ['sf-start', '14:00'], ['sf-end', '22:30']]);
        assert.equal(cell?._children.indexOf(corner) < cell?._children.indexOf(body), true, 'the corner first, the words after');
    });
    test('a rest day has no emoji in its corner, and a filler day of the next month no face at all', () => {
        const grid = buildCalendarContainer(0, 2026)._children[1];
        const rest = getDayCell(buildCalendarContainer(0, 2026), 1);
        assert.equal(rest?._children.some(c => c._classes?.has('sf-glyph') || c._classes?.has('sf-corner')), false);
        assert.ok(rest?._children.some(c => c._classes?.has('sf-body')), 'its word is still drawn');
        const filler = grid._children.find(c => c._classes?.has('other-month'));
        assert.equal(filler?._children.length, 0, 'nothing is added to a filler day');
    });
    // AN OTHER DAY PAID AS RDW SAYS SO ON ITS FACE (the Calendar audit's B1/O1, 16 Dec 2026): both kinds of Other day wear
    // one colour, so before this the face of Training paid as overtime read "Train" and nothing more, while the print and
    // the cell's name said RDW. Drawn through the real resolver, on a rest day and with the RDW tick on a working day.
    test('an Other day paid as RDW draws "RDW" under its word; one that is not draws its times, never "RDW"', () => {
        const words = (/** @type {number} */ day) => getDayCell(buildCalendarContainer(0, 2026), day)
            ?._children.find(c => c._classes?.has('sf-body'))?._children.map(w => [w.className, w.dataset.t]);
        _mockGetBaseShift = (/** @type {any} */ _m, /** @type {Date} */ d) => (d.getDate() === 2 ? 'RD' : '06:00-14:00');
        _overrideCache.set('G. Miller|2026-01-02', { type: 'other', value: 'TRG', note: '', source: 'manual' });
        _overrideCache.set('G. Miller|2026-01-05', { type: 'other', value: 'TRG RDW', note: '', source: 'manual' });
        _overrideCache.set('G. Miller|2026-01-06', { type: 'other', value: 'TRG', note: '', source: 'manual' });
        assert.deepEqual(words(2), [['sf-kind', 'Train'], ['sf-start', 'RDW']], 'Training on a rest day pays as RDW');
        assert.deepEqual(words(5), [['sf-kind', 'Train'], ['sf-start', 'RDW']], 'Training saved with the RDW tick');
        assert.deepEqual(words(6), [['sf-kind', 'Train'], ['sf-start', '06:00'], ['sf-end', '14:00']], 'Training in the turn\'s own hours');
    });
    // The audit's T4: the "from last year's allowance" line is a LEAVE day's — never under a record the grid does not
    // draw as leave (an AL record on a Sunday is suppressed, CLAUDE.md layer 5).
    test('January leave from last year\'s allowance says so; the same record on a Sunday, not drawn as leave, does not', () => {
        _mockGetBaseShift = () => '06:00-14:00';
        _overrideCache.set('G. Miller|2026-01-05', { type: 'annual_leave', value: 'AL', leaveYear: 2025, note: '', source: 'manual' });
        _overrideCache.set('G. Miller|2026-01-04', { type: 'annual_leave', value: 'AL', leaveYear: 2025, note: '', source: 'manual' });
        const container = buildCalendarContainer(0, 2026);
        assert.equal(getDayCell(container, 5)?.dataset.detailLeaveYear, '2025');
        assert.equal(getDayCell(container, 4)?.dataset.detailLeaveYear, undefined, 'a Sunday\'s leave is not drawn');
    });

    // The audit's T5: the times "Who's on with me" compares are the ones the cell prints — offered on a timed day only.
    test('a timed day carries its worked times for "Who\'s on with me"; Training on the turn\'s hours its base times; a rest day none', () => {
        _mockGetBaseShift = (/** @type {any} */ _m, /** @type {Date} */ d) => (d.getDate() === 3 ? 'RD' : '06:00-14:00');
        _overrideCache.set('G. Miller|2026-01-06', { type: 'other', value: 'TRG', note: '', source: 'manual' });
        const container = buildCalendarContainer(0, 2026);
        assert.equal(getDayCell(container, 5)?.dataset.detailWorkedTimes, '06:00-14:00');
        assert.equal(getDayCell(container, 6)?.dataset.detailWorkedTimes, '06:00-14:00');
        assert.equal(getDayCell(container, 3)?.dataset.detailWorkedTimes, undefined);
    });

    // The audit's T6: a filler day of the next or last month has no data, so a tap on it must open nothing.
    test('a tap on a filler day opens nothing; a tap on a real day opens its panel', () => {
        /** @type {any[]} */ const opened = [];
        const container = buildCalendarContainer(0, 2026, { onDayDetail: (/** @type {any} */ c) => opened.push(c) });
        const grid = container._children.find(c => c._classes?.has('calendar-grid'));
        const filler = grid._children.find(c => c._classes?.has('other-month'));
        const day = getDayCell(container, 5);
        const click = (/** @type {any} */ cell) => grid._listeners.click({ target: { closest: () => cell } });
        click(filler);
        assert.equal(opened.length, 0, 'a filler opened a blank panel');
        click(day);
        assert.deepEqual(opened, [day]);
    });

    test('an RDW day keeps its one word: "RDW" is never drawn twice', () => {
        assert.deepEqual(cellFace({ shift: 'RDW', isWorkedDay: true, rdwTime: 'RDW', markers: [], rest: false }).words, [['sf-word', 'RDW']]);
    });
});

// "Back to this month" is offered by this answer: the same month of ANOTHER year is away, and so is the next day in January.
test('isAwayFromNow: only this month of this year is where today is', async () => {
    const { isAwayFromNow } = await import('../calendar-renderer.js');
    const rows = /** @type {Array<[number, number, Date, boolean]>} */ ([
        [11, 2026, new Date(2026, 11, 31, 23, 59), false], [11, 2026, new Date(2027, 0, 1), true],
        [0, 2027, new Date(2027, 0, 1), false], [0, 2027, new Date(2026, 0, 1), true], [11, 2025, new Date(2026, 11, 1), true]]);
    for (const [m, y, now, away] of rows) assert.equal(isAwayFromNow(m, y, now), away, `${m + 1}/${y} on ${now.toDateString()}`);
});
