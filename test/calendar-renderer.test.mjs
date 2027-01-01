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
import { inventedRow, inventedAtWorkOn } from '../test-fixtures/invented-members.mjs';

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

const FAKE_MEMBER = inventedRow();
// Swappable so a test can exercise a rosterChanges transition member; getCurrentMember reads it live.
/** @type {any} */ let _member = FAKE_MEMBER;
/** A saved change on one of the member's days, as the cache holds it. */
const record = (/** @type {string} */ iso, /** @type {string} */ type, /** @type {string} */ value, more = {}) =>
    _overrideCache.set(`${_member.name}|${iso}`, { type, value, note: '', source: 'manual', ...more });

// ── The REAL modules, reached past the mocks below ────────────────────────────
// `mock.module` keys on the resolved module URL, so `?real` is another module and is not intercepted. Only a DATE's state
// is injected; every rule that turns a shift VALUE into words, a class, a badge or a roster is the shipped one, because a
// harness that restates a rule cannot see it change (deleting 'SPARE' from roster-data.js once left every test here green).
const realOverrideUtils = await import('../override-utils.js?real');
const realRosterData = await import('../roster-data.js?real');
const realSpecialDays = await import('../special-days.js?real');

// ── Mocks ─────────────────────────────────────────────────────────────────────

mock.module('../roster-data.js', {
    namedExports: {
        ...realRosterData,
        getBaseShift:   (m, d) => _mockGetBaseShift(m, d),
        // The roster the header names. Pinned rather than real so the header assertions describe a
        // fixed week label instead of whatever week the real cycle maths puts today in.
        getWeekNumberForDate: (d, m) => _mockWeekNumber(d, m),
        getRosterForMember:   (m, d) => _mockRoster(m, d),
    },
});
mock.module('../special-days.js', {
    namedExports: {
        ...realSpecialDays,
        isBankHoliday:   d => _mockIsBH(d),
        isChristmasDay:  d => _mockIsXmas(d),
        isEasterSunday:  d => _mockIsEaster(d),
        isPayday:        d => _mockIsPayday(d),
        isCutoffDate:    d => _mockIsCutoffDate(d),
        paydayForCutoff: () => null,
    },
});
const realDateFormat = await import('../date-format.js?real');
mock.module('../date-format.js', {
    namedExports: { ...realDateFormat, isSameDay: (a, b) => _mockIsSameDay(a, b), isSunday: dateStr => _mockIsSunday(dateStr) },
});

mock.module('../calendar-member.js', {
    namedExports: { getCurrentMember: () => _member },
});

mock.module('../calendar-overrides.js', {
    namedExports: { rosterOverridesCache: _overrideCache },
});

mock.module('../override-utils.js', {
    namedExports: {
        ...realOverrideUtils,
        isBeforeMemberStart: (m, d) => _mockIsBeforeMember(m, d),
    },
});

const { noteKnowledge, forget: _resetKnowledge } = await import('../calendar-data-state.js');

const { createCalendarHeader, createDayCell, cellFace, getSwipeDirection, buildCalendarContainer, monthOnScreen, setSnapshotSource, rovingCellFor, isAwayFromNow } =
    await import('../calendar-renderer.js');
const { shiftExplanation } = await import('../shift-words.js');

/** January 2026, the month every grid test builds. A container is only POPULATED when the month's overrides are known, so
 *  `beforeEach` says so; `knowOnly` puts it in another state. */
const january = (/** @type {any} */ opts = {}) => buildCalendarContainer(0, 2026, opts);
/** The month in this knowledge state, or nobody having read it. @param {any} [state] */
const knowOnly = (state) => { _resetKnowledge(); if (state) noteKnowledge('2026-01', state); };
/** The month's own days: the grid is padded with adjacent months' cells, which carry no dataset. */
const ownDays = (/** @type {any} */ container) => container.querySelectorAll('.calendar-day').filter((/** @type {any} */ c) => c.dataset.detailDay);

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
        // Records handlers so a test can FIRE one.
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
    knowOnly('authoritative');
    _overrideCache.clear();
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

/** A day's cell, by its date (its name leads with what it shows). January 2026 unless told. */
const getDayCell = (/** @type {any} */ container, /** @type {number} */ day, month = 'January 2026') =>
    container._children[1]._children.find((/** @type {any} */ c) => new RegExp(`\\b${day} ${month}\\b`).test(c.dataset?.detailDay || ''));
/** That day of January, drawn now. */
const dayOf = (/** @type {number} */ day) => getDayCell(january(), day);

// ── createCalendarHeader ──────────────────────────────────────────────────────

describe('createCalendarHeader', () => {
    // [first week, last week, prefix, what the header must hold, what it must not, label] — ranges take an en-dash.
    for (const [first, last, prefix, has, hasNot, label] of /** @type {Array<[number, number, string, string[], string[], string]>} */ ([
        [3, 3, 'CEA Week', ['CEA Week 3'], ['CEA Weeks'], 'single week → singular label'],
        [3, 5, 'CEA Week', ['CEA Weeks 3–5'], [], 'multiple weeks → plural label with range'],
        [3, 3, '', [], ['week-info-text'], 'empty weekPrefix → no week-info-text span'],
        [3, 3, 'CEA Week', ['Jump to a month', 'January 2026'], [], 'aria-label on month-year div includes Jump to a month and month/year'],
        [1, 3, 'BL Week', ['BL Weeks 1–3'], [], 'BL Week prefix pluralises correctly → BL Weeks'],
    ])) {
        test(label, () => {
            const html = createCalendarHeader(first, last, prefix, 0, 2026);
            for (const s of has) assert.ok(html.includes(s), `holds ${s}`);
            for (const s of hasNot) assert.ok(!html.includes(s), `does not hold ${s}`);
        });
    }

    // The dot parts the name from the weeks, so with no weeks — a fixed line, a month a roster change runs through — it
    // would hang after the name. Through the Calendar's own builder, the entry point, as well as the pure one.
    test('the name line draws its dot only when it has weeks to part from the name', () => {
        assert.ok(createCalendarHeader(3, 3, 'CEA Week', 0, 2026, 0, true).includes('sp-dot'), 'a week note keeps its dot');
        assert.ok(!createCalendarHeader(3, 3, '', 0, 2026, 0, true).includes('sp-dot'), 'no week note, no dot');
        // THIS month, or the heading wears "away" and draws no dot whatever the weeks are (1 Jan 2027: it was January 2026, and could not fail).
        _mockRoster = () => ({ weekPrefix: '' });
        const now = new Date(), header = buildCalendarContainer(now.getMonth(), now.getFullYear(), {})._children[0];
        assert.ok(header.innerHTML.includes('data-slot="name"'), 'the name still has its place');
        assert.ok(!header.innerHTML.includes('sp-dot'), 'a fixed line\'s heading ends at the name');
    });

    // THE WAY BACK TO NOW: asked of the month as it is drawn, through the builder every route to a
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

    test('the month is a heading a screen reader can move to, drawn nowhere', () => {
        assert.match(createCalendarHeader(3, 3, 'CEA Week', 0, 2026, 0, true), /<h2 class="visually-hidden">January 2026<\/h2>/);
    });

    // Starting in week 19 of a 20-week cycle a month ends in week 3: the end of one cycle and the start of the next.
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
describe('buildCalendarContainer — "As rostered" is a CLAIM, so it has to be earned', () => {
    // The rule is calendar-data-state.js's, real here; this asks whether the renderer ASKS it.
    beforeEach(() => { _mockGetBaseShift = () => '06:00-14:00'; });

    test('an unchanged day on an AUTHORITATIVE month carries the flag', () => {
        const cells = ownDays(january());
        assert.ok(cells.length, 'precondition: the grid rendered');
        assert.ok(cells.every(c => c.dataset.detailAsRostered === '1'),
            'a settled month with nothing changed is the one state that may say so');
    });

    test('the SAME day on a CACHED month does NOT — silence is not the opposite claim', () => {
        knowOnly('cached');
        const container = january(), cells = ownDays(container);
        assert.equal(container.dataset.overrideState, 'stale');
        assert.ok(cells.length, 'precondition: a cached month still DRAWS its grid');
        assert.ok(cells.every(c => !c.dataset.detailAsRostered),
            'a last-known-good month must not confirm that nothing was changed');
    });

    test('a CHANGED day never carries it, settled month or not', () => {
        record('2026-01-02', 'annual_leave', 'AL');
        const cell = dayOf(2);
        assert.ok(cell.dataset.detailBaseShift, 'precondition: it rendered as a change');
        assert.ok(!cell.dataset.detailAsRostered,
            'the two are one slot in the panel and must never both be true');
    });

    test('a day BEFORE the member joined carries neither the flag nor a change', () => {
        // The one unearned claim that is not about knowledge: `getBaseShift` answers 'RD' before `startDate`, so on a
        // settled month the panel said "As rostered" over a rest day nobody was ever rostered for.
        _mockGetBaseShift   = () => 'RD';
        _mockIsBeforeMember = () => true;
        const cells = ownDays(january());
        assert.ok(cells.length, 'precondition: the grid still renders');
        assert.ok(cells.every(c => !c.dataset.detailAsRostered && !c.dataset.detailBaseShift),
            'a date before the member started is not a roster the app can confirm');
    });

    test('every cell carries its OWN day\'s roster week, not the month\'s first', () => {
        // The week moves on every seven days, as a rotation's does, and each cell must state its own. (Which members HAVE a
        // week is weekContext's call: day-detail-explains.test.mjs, against the real roster table.)
        const weekOn = (/** @type {number} */ day) => 10 + Math.floor((day - 1) / 7);
        _mockWeekNumber = (/** @type {Date} */ d) => weekOn(d.getDate());
        assert.deepEqual(ownDays(january()).map(c => c.dataset.detailWeek), Array.from({ length: 31 }, (_, i) => `CEA Week ${weekOn(i + 1)}`),
            'a cell handed the day panel a week that is not its own day\'s');
    });
});

describe('buildCalendarContainer — withheld grid', () => {
    test('an UNKNOWN month draws no day cells — the base roster is not a fact yet', () => {
        knowOnly();                                 // nobody has read this month
        _mockGetBaseShift = () => '06:00-14:00';    // and the base roster would happily show a shift
        const container = january();
        assert.equal(container.querySelectorAll('.calendar-day').length, 0,
            'a month nobody has read must not paint a single day');
        assert.equal(container.querySelectorAll('.calendar-grid').length, 0);
        assert.equal(container.dataset.overrideState, 'loading');
    });

    test('the month HEADER survives — it holds the label and the sync chip mounts on it', () => {
        knowOnly();
        const container = january();
        const header = container.querySelectorAll('.calendar-header')[0];
        assert.ok(header, 'header must exist in the withheld state');
        assert.ok(header.innerHTML.includes('January 2026'));
    });

    test('a FAILED month says so, and offers the retry — where unknown only offers a wait', () => {
        knowOnly('error');
        let retried = null;
        const container = january({
            onRetryMonth: (y, m) => { retried = [y, m]; },
        });
        assert.equal(container.dataset.overrideState, 'unavailable');
        const panel = container.querySelectorAll('.calendar-pending')[0];
        assert.ok(panel, 'a failed month still gets a panel');
        assert.ok(panel.classList.contains('calendar-pending--failed'));
        assert.equal(panel.getAttribute('role'), 'alert');
        const btn = container.querySelectorAll('.calendar-pending-retry')[0];
        assert.ok(btn, 'a failure the user can act on must carry the action');
        // The month it was BUILT for, not the one on display: the swipe carousel builds panels for adjacent months.
        btn._listeners.click();
        assert.deepEqual(retried, [2026, 0]);
    });

    test('the withheld month speaks to whoever is reading — never "your"', () => {
        // The panel stands over a colleague's calendar as often as the reader's own.
        /** @param {any} panel */
        const words = panel => panel.querySelectorAll('.cp-card')[0]?.innerHTML ?? '';
        for (const state of ['unknown', 'error']) {
            knowOnly(state === 'error' ? 'error' : undefined);
            const panel = january().querySelectorAll('.calendar-pending')[0];
            assert.ok(panel, `premise: an ${state} month draws the panel`);
            assert.doesNotMatch(words(panel), /\byour\b/i, `the ${state} panel addresses the reader as the member`);
            assert.match(words(panel), /annual leave, absences and shift changes/i);
        }
        const failed = words(january().querySelectorAll('.calendar-pending')[0]);
        assert.match(failed, /without them it could show the wrong shifts/, 'the failure no longer says why the month is held back');
        assert.match(failed, /If it keeps happening, check the signal, or tell the admin\./, 'the failure no longer says what to do if it keeps failing');
    });

    test('no retry callback ⇒ no button — an inert control is worse than none', () => {
        knowOnly('error');
        const container = january();
        assert.equal(container.querySelectorAll('.calendar-pending-retry').length, 0);
    });

    test('a wait state is role=status, not alert — it must not interrupt on every load', () => {
        knowOnly();
        const panel = january().querySelectorAll('.calendar-pending')[0];
        assert.equal(panel.getAttribute('role'), 'status');
        assert.ok(!panel.classList.contains('calendar-pending--failed'));
    });

    test('a CACHED month DOES draw its grid — hiding good data is its own failure', () => {
        knowOnly('cached');
        const container = january();
        assert.ok(container.querySelectorAll('.calendar-day').length > 0,
            'a device holding cached data must not be reduced to a spinner');
        assert.equal(container.dataset.overrideState, 'stale');
        assert.equal(container.querySelectorAll('.calendar-pending').length, 0);
    });

    test('a cached month says "couldn\'t check" — but not while the first check is still running', () => {
        knowOnly('cached');
        const after = january();
        const [note] = after.querySelectorAll('.calendar-stale-note');
        assert.equal(note?._children[0].textContent, 'Saved copy — couldn’t check for changes',
            'precondition: once nothing is checking, the saved copy is labelled');
        /** @type {number[][]} */ const retried = [];
        const [retry] = january({ onRetryMonth: (/** @type {number[]} */ ...a) => retried.push(a) })
            .querySelectorAll('.calendar-stale-retry');
        retry._listeners.click();
        assert.deepEqual(retried, [[2026, 0]], 'Try again re-checks the month it stands over');
        const during = january({ checking: true });
        assert.equal(during.querySelectorAll('.calendar-stale-note').length, 0,
            'a check in flight has not failed, so the grid must not say it has');
        assert.ok(during.querySelectorAll('.calendar-day').length > 0, 'and the cached grid still shows');
        assert.deepEqual(during.querySelectorAll('.calendar-snapshot-note').map(n => [n.classList.contains('calendar-snapshot-note--paper'), n.getAttribute('role')]),
            [[true, null]], 'its words are for paper alone: on screen the sync chip speaks for that check');
    });

    test('knowledge is per MONTH — knowing January says nothing about February', () => {
        const jan = january();
        assert.ok(jan.querySelectorAll('.calendar-day').length > 0);
        assert.equal(jan.dataset.overrideState, 'render', 'an authoritative month renders as current');
        assert.equal(buildCalendarContainer(1, 2026).querySelectorAll('.calendar-day').length, 0,
            'February was never read — swiping to it must not inherit January\'s confidence');
    });
});

// ── ON PAPER: THE SAVED COPY'S LABEL, NEVER THE SYNC CHIP'S WORDS (CALENDAR_DATA.md 18) ─────────
// On screen the chip stands in for the stale note; paper keeps the label, and leaves off the chip, a tap a sheet cannot
// take. The sheets are read, not rendered: e2e/print.spec.js is the browser half.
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

    test('paper drops what is screen-only: the controls, the prompts, the error banner and the swipe hint', () => {
        const hidden = [...paper.matchAll(/([^{}]+)\{\s*display:\s*none\s*!important;\s*\}/g)]
            .flatMap(m => m[1].split(',').map(s => s.trim()));
        for (const cls of ['.controls', '.top-prompt', '.error-banner', '.swipe-hint']) assert.ok(hidden.includes(cls), `${cls} prints: no print rule hides it`);
    });

    test('paper brings the note back where a chip stood in for it', () => {
        assert.match(paper, /\.calendar-container:has\(\.sync-chip\) \.calendar-stale-note\s*\{\s*display:\s*(?!none)[a-z-]+\s*!important;\s*\}/,
            'a saved copy printed beside the chip carries no label to say it may be out of date');
    });
});

// ── monthOnScreen — what a month shows, asked by the grid AND the legend ───────────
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
        knowOnly();
        assert.deepEqual(monthOnScreen(FAKE_MEMBER, 2026, 0), { display: 'stale', snapshot: COPY });
        assert.deepEqual(asked, [[FAKE_MEMBER.name, 2026, 0]], 'the registered source is asked for that member and month');
    });

    test('a loading month with NO stored copy stays loading', () => {
        knowOnly();
        setSnapshotSource(() => null);
        assert.deepEqual(monthOnScreen(FAKE_MEMBER, 2026, 0), { display: 'loading', snapshot: null });
    });

    test('only LOADING is stood in for — a failed, cached or known month keeps its own state, and the source is not asked', () => {
        for (const [k, display] of /** @type {const} */ ([['error', 'unavailable'], ['cached', 'stale'], ['authoritative', 'render']])) {
            knowOnly(k);
            assert.deepEqual(monthOnScreen(FAKE_MEMBER, 2026, 0), { display, snapshot: null }, `a ${k} month`);
        }
        assert.deepEqual(asked, [], 'a month with an answer of its own never reads the stored copy');
    });

    test('no member, no copy', () => {
        knowOnly();
        assert.deepEqual(monthOnScreen(null, 2026, 0), { display: 'loading', snapshot: null });
        assert.deepEqual(asked, []);
    });

    test('a copy the caller already holds is used instead of the source — and an explicit null refuses it', () => {
        knowOnly();
        const given = new Map();
        assert.equal(monthOnScreen(FAKE_MEMBER, 2026, 0, given).snapshot, given);
        assert.deepEqual(monthOnScreen(FAKE_MEMBER, 2026, 0, null), { display: 'loading', snapshot: null });
        assert.deepEqual(asked, [], 'the source is not asked when the caller supplied the answer');
    });

    test('the grid draws by the same answer: the copy, labelled', () => {
        knowOnly();
        const container = january();
        assert.equal(container.dataset.overrideState, 'snapshot');
        assert.deepEqual(container.querySelectorAll('.calendar-snapshot-note').map(n => n.textContent), ['Checking for changes…']);
        assert.ok(container.querySelectorAll('.calendar-day').length > 0, 'and drawn, not withheld');
        // The copy is drawn `stale`, and a stale month is otherwise labelled "couldn't check" with a Try again.
        assert.equal(container.querySelectorAll('.calendar-stale-note').length, 0, 'never "couldn\'t check" beside "Checking"');
    });
});

// The stored copy is painted before the name picker exists, for the member signed in: the grid is told whose it is.
describe('the paint before the grant draws the member it is given, from the copy it is given', () => {
    test('their name and their stored leave — not the member the picker holds, nor what the live cache holds', () => {
        knowOnly();
        _mockGetBaseShift = (/** @type {any} */ m) => (m?.name === 'A. Sample' ? '06:00-14:00' : 'RD');
        _overrideCache.set('A. Sample|2026-01-06', { type: 'sick', value: 'SICK', note: '', source: 'manual' });
        const container = january({ member: inventedRow({ name: 'A. Sample' }),
            snapshot: new Map([['2026-01-06', { type: 'annual_leave', value: 'AL' }]]) });
        const cells = container.querySelectorAll('.calendar-day').filter(c => c.dataset.detailDay);
        assert.deepEqual([...new Set(cells.map(c => c.dataset.detailWho))], ['A. Sample'], 'drawn for the member in the picker');
        const day = (/** @type {number} */ n) => cells.find(c => c.dataset.detailIso === `2026-01-0${n}`);
        assert.equal(day(6)?.dataset.detailShiftValue, 'AL', 'the stored leave was not drawn');
        assert.equal(day(7)?.dataset.detailShiftValue, '06:00-14:00', 'premise: the rest is their own pattern');
    });
});

// ── buildCalendarContainer — rosterChanges transition month (week label suppressed) ───────────────

describe('buildCalendarContainer — transition-month week label', () => {
    // Two numberings in one month: "Weeks 3–9" or "3–3" would be a range of nothing.
    test('a month a roster move runs through shows NO week range: to another line, or to another week of the same link', () => {
        for (const to of [{ rosterType: 'fixed', currentWeek: 2 }, { rosterType: 'main', currentWeek: 9 }]) {
            _member = inventedRow({ currentWeek: 3, rosterChanges: [{ from: new Date(2026, 0, 15), ...to }] });
            const html = january()._children[0].innerHTML;
            assert.ok(html.includes('January 2026'), 'month/year still shown');
            assert.ok(!/Week/.test(html), `${to.rosterType}: no "Week"/"Weeks" label in a transition month`);
        }
        _member = FAKE_MEMBER;
        assert.match(january()._children[0].innerHTML, /CEA Week/, 'premise: a member with no move has one');
    });

    test('the month header is told the cycle\'s length, so a wrapping month says both ends', () => {
        // The wiring half of the header test above: the length comes from the roster the month is on.
        _mockRoster = () => ({ weekPrefix: 'CEA Week', cycleLength: 20 });
        _mockWeekNumber = (/** @type {Date} */ d) => (d.getDate() === 1 ? 19 : 3);
        const header = january()._children[0];
        assert.ok(header.innerHTML.includes('CEA Weeks 19–20,\u20091–3'), `the header read: ${header.innerHTML}`);
    });

});

// ── createDayCell ─────────────────────────────────────────────────────────────

describe('createDayCell', () => {
    const JAN_1 = new Date(2026, 0, 1);

    // [shift, rdwTime, what the cell must draw, what it must not, label].
    for (const [shift, rdwTime, has, hasNot, label] of /** @type {Array<[string, string|undefined, string[], string[], string]>} */ ([
        ['RD', undefined, ['badge-rest'], ['shift-time'], 'RD shift → rest badge, no shift-time div'],
        ['AL', undefined, ['badge-al'], [], 'AL shift → AL badge'],
        ['SICK', undefined, ['badge-sick'], [], 'SICK shift → absence badge'],
        ['RDW', '09:00-17:00', ['badge-rdw', '09:00-'], [], 'RDW → RDW badge and rdwTime in output'],
        ['06:00-14:00', undefined, ['shift-time', '06:00-'], [], 'worked shift → shift-time div present'],
        // A rostered-day training: shift is the training value, the hours slot shows the BASE shift time passed via the
        // rdwTime side-channel (same mechanism as RDW).
        ['TRG', '06:00-14:00', ['badge-other', '>Train<', '06:00-'], [], 'training → 🏷️ badge with the flavour word, side-channel time in the hours slot'],
        ['TRG RDW', 'RDW', ['badge-other', '<div class="shift-time">RDW</div>'], [], 'training rest-day → hours slot reads RDW'],
        ['IND', '09:00-16:00', ['badge-other', '>Ind<'], ['badge-early'], 'training always gets its own badge (no early/late misfire)'],
        // Spare-week training: no base time to show → side-channel empty → badge only.
        ['TRG', '', [], ['shift-time'], 'training never leaks its raw value into the hours slot'],
        ['RDW', '09:00-17:00', ['badge-rdw'], ['badge-early'], 'RDW always gets its own badge'],
        ['07:00-1500', undefined, ['badge-unknown', '07:00-'], ['badge-late'], 'a value the app cannot read stays Unknown, and on show'],
        ['RD', undefined, ['<div class="day-number">1</div>'], [], 'day number is rendered inside day-number div'],
    ])) {
        test(label, () => {
            const html = createDayCell(JAN_1, shift, rdwTime);
            for (const s of has) assert.ok(html.includes(s), `draws ${s}`);
            for (const s of hasNot) assert.ok(!html.includes(s), `does not draw ${s}`);
        });
    }

    test('a stored value is written as words, never as markup', () => {
        const html = createDayCell(JAN_1, '<img src=x onerror=1>');
        assert.ok(!html.includes('<img'), `an unreadable old value became an element: ${html}`);
        assert.ok(html.includes('&lt;img'), 'premise: it is still shown');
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

// ── A DAY CELL'S NAME CONTAINS WHAT IT SHOWS (WCAG 2.5.3 Label in Name) ───────────────────────────
// The words a cell prints must appear in its name, in order and side by side, because somebody driving the phone by voice
// says what they see. axe checks the few states its gate scans; this walks every kind the renderer can draw. The word
// rule is axe's, restated small: case-folded, a bracketed aside dropped, anything not a letter or a digit a gap.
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
        for (const [day, { type, value }] of Object.entries(OVERRIDES)) record(`2026-01-${day.padStart(2, '0')}`, type, value);
        _mockIsBH = (/** @type {Date} */ d) => d.getDate() === 1;
        _mockIsCutoffDate = (/** @type {Date} */ d) => d.getDate() === 17;
        _mockIsPayday = (/** @type {Date} */ d) => d.getDate() === 23;
        _mockIsSameDay = (/** @type {Date} */ a) => a.getDate() === 21;
        return january();
    };
    const days = (/** @type {any} */ container) => container._children[1]._children.filter((/** @type {any} */ c) => c.dataset?.detailDay);

    test('every cell', () => {
        const cells = days(build());
        assert.equal(cells.length, 31);
        for (const cell of cells) {
            const name = cell.getAttribute('aria-label');
            assert.ok(containsInOrder(name, shownText(cell)),
                `${cell.dataset.detailDay} prints "${shownText(cell).replace(/\s+/g, ' ').trim()}" but is named "${name}"`);
            assert.match(name, / — January 2026$/, 'the month still closes the name');
        }
    });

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
    test('base RD shift → rest-day class on cell', () => assert.ok(dayOf(1)._classes.has('rest-day')));

    test('a recorded kind draws its class on a worked weekday (Fri 2 Jan 2026)', () => {
        _mockGetBaseShift = () => '06:00-14:00';
        for (const [type, value, cls] of [['annual_leave', 'AL', 'al-day'], ['sick', 'SICK', 'sick-day']]) {
            record('2026-01-02', type, value);
            assert.ok(dayOf(2)?._classes.has(cls), `${value} → ${cls}`);
        }
    });

    // @guards day-shown-sunday
    test('a record the grid must not draw keeps the base class: an absence on a Sunday or a rest day, anything before the start date', () => {
        // Sun 4 Jan 2026 over an Early turn (`_realIsSunday` says so); Fri 2 Jan over a rest day.
        _mockGetBaseShift = (/** @type {any} */ _m, /** @type {Date} */ d) => (d.getDate() === 4 ? '06:00-14:00' : 'RD');
        record('2026-01-04', 'sick', 'SICK');
        record('2026-01-02', 'sick', 'SICK');
        let container = january();
        assert.ok(!getDayCell(container, 4)?._classes.has('sick-day'), 'SICK on Sunday must be suppressed');
        assert.ok(getDayCell(container, 4)?._classes.has('early-shift'), 'and the base worked-shift class kept');
        assert.ok(!getDayCell(container, 2)?._classes.has('sick-day'), 'SICK on base RD must be suppressed');
        assert.ok(getDayCell(container, 2)?._classes.has('rest-day'), 'and the rest-day class kept');
        _mockIsBeforeMember = () => true;
        record('2026-01-02', 'annual_leave', 'AL');
        container = january();
        assert.ok(!getDayCell(container, 2)?._classes.has('al-day'), 'an override before startDate should be suppressed');
        assert.ok(getDayCell(container, 2)?._classes.has('rest-day'), 'and the base class kept');
    });

    test('RDW override → rdw-day class and tooltip includes shift time', () => {
        record('2026-01-02', 'rdw', '09:00-17:00');
        const cell = dayOf(2);
        assert.ok(cell?._classes.has('rdw-day'), 'RDW override → rdw-day');
        assert.ok(cell?.dataset.tooltip?.includes('09:00-17:00'), 'tooltip should include RDW time');
    });

    test('a SPARE day draws as standby, and a turn by its start time', () => {
        for (const [shift, cls] of [['SPARE', 'spare-day'], ['06:00-14:00', 'early-shift'], ['14:00-22:00', 'late-shift']]) {
            _mockGetBaseShift = () => shift;
            const cell = dayOf(2);
            for (const c of ['spare-day', 'early-shift', 'late-shift']) assert.equal(cell?._classes.has(c), c === cls, `${shift}: ${c}`);
        }
    });
});

// The expensive direction is silent: a worked Sunday drawn as an ordinary turn tells somebody their overtime is rostered time.
describe('buildCalendarContainer — the real resolver', () => {
    test('a legacy WORKED override on a Sunday draws as RDW, not as a turn', () => {
        // Sundays are non-contracted for every grade. New writes are blocked, but a hand-written or old `shift` document
        // on one still has to DISPLAY honestly. Sun 4 Jan 2026.
        record('2026-01-04', 'shift', '09:00-17:00');
        const cell = dayOf(4);
        assert.ok(cell._classes.has('rdw-day'), 'a worked Sunday is Rest Day Working');
        assert.ok(!cell._classes.has('early-shift'), 'it was drawn as an ordinary rostered turn');
        assert.ok(cell.dataset.tooltip?.includes('09:00-17:00'), 'the hours are still stated');
    });

    test('the SAME override on a weekday is an ordinary turn — the rule is the Sunday, not the type', () => {
        record('2026-01-02', 'shift', '09:00-17:00');
        assert.ok(dayOf(2)._classes.has('early-shift'), 'a Friday turn was promoted to overtime');
    });

    test('a MEETING shows its badge and NO time — it is not tied to a rostered shift', () => {
        // `OTHER_FLAVOURS[...].hideBaseTime`.
        _mockGetBaseShift = () => '06:00-14:00';
        record('2026-01-02', 'other', 'MEET');
        const cell = dayOf(2);
        assert.ok(cell?._classes.has('other-day'), 'a Meeting is an Other day');
        assert.ok(cell?.innerHTML.includes('>Meet<'), 'the flavour word');
        assert.ok(!cell?.innerHTML.includes('06:00-'),
            'a Meeting borrowed the rostered shift time it is not tied to');
    });

    test('a TEAM DAY keeps the base time — it happens DURING the shift', () => {
        _mockGetBaseShift = () => '06:00-14:00';
        record('2026-01-02', 'other', 'TEAM');
        const cell = dayOf(2);
        assert.ok(cell?._classes.has('other-day'));
        assert.ok(cell?.innerHTML.includes('>Team<'), 'the flavour word');
        assert.ok(cell?.innerHTML.includes('06:00-'), 'a Team Day runs during the rostered turn');
    });
});

// ── WHAT THE ROSTER SAID BEFORE THE CHANGE ─────────────────────────────────────────────
// Saying nothing when the roster DID change is silent (a turn given on a SPARE week read as a rostered one); claiming a
// change that did not happen invites a member to query a shift nobody altered.
// THE LEFT BADGE IS THE BASE ROSTER, not the value that was on the day just before: overrides chain (a rest day given a
// turn, then leave), and the leave document keeps `replacedType` but not the turn, so nothing on the calendar still holds
// it. The data being base-derived and the label saying so are ONE test: each alone was true of the defect.
describe('a chained change says which value it is showing', () => {
    test('the left badge is the BASE ROSTER, and the panel names it as that', () => {
        record('2026-01-02', 'annual_leave', 'AL', { changedBy: 'S. Siexample', replacedType: 'shift' });
        const cell = dayOf(2);
        assert.equal(cell?.dataset.detailBaseShift, 'RD');
        assert.equal(cell?.dataset.detailNowShift, 'AL');

        const html = readFileSync(new URL('./index.html', REPO_ROOT_URL), 'utf8');
        const eyebrow = html.match(/<span class="ddc-eyebrow"[^>]*>([^<]*)<\/span>/)?.[1] ?? '';
        assert.match(eyebrow, /base roster/i, `the panel labels that pair "${eyebrow}", which on a chained change is a change that never happened`);
    });
});

describe('who changed the day', () => {
    beforeEach(() => { _mockGetBaseShift = () => '06:00-14:00'; });
    test('a manual change names the person who made it, and the pair is the base roster and now', () => {
        record('2026-01-02', 'annual_leave', 'AL', { changedBy: 'S. Siexample' });
        const { detailBy, detailBaseShift, detailNowShift } = dayOf(2).dataset;
        assert.deepEqual([detailBy, detailBaseShift, detailNowShift], ['Last saved by S. Siexample', '06:00-14:00', 'AL']);
    });

    test('a ROSTER UPLOAD does not name the uploader — it names the roster', () => {
        record('2026-01-02', 'shift', '07:00-16:00', { source: 'roster_import', changedBy: 'S. Siexample' });
        assert.equal(dayOf(2)?.dataset.detailBy, 'From the weekly roster', 'the uploader ran an import; the roster decided the day');
    });

    test('a document that cannot say says NOTHING — it never guesses a colleague', () => {
        record('2026-01-02', 'annual_leave', 'AL');   // an old record: no changedBy
        assert.equal(dayOf(2)?.dataset.detailBy, undefined, 'the line names a real colleague, so an absent one is the only honest answer');
    });
});

// The line that says what a day means, on the cell for the panel to read (day-detail-explains.test.mjs has the words).
describe('what a day means travels on its cell', () => {
    const noteFor = (/** @type {string} */ base, /** @type {string} */ other = '') => {
        _mockGetBaseShift = () => base;
        if (other) record('2026-01-02', 'other', other);
        return dayOf(2)?.dataset.detailKindNote;
    };
    test('a Spare day, and Training on a rest day, each say what they are', () => {
        assert.equal(noteFor('SPARE'), shiftExplanation('SPARE', false));
        assert.ok(noteFor('SPARE'), 'premise: a Spare day has words');
        assert.equal(noteFor('RD', 'TRG RDW'), shiftExplanation('TRG RDW', false));
        assert.ok(noteFor('RD', 'TRG RDW'), 'premise: so does Training on a rest day');
    });
    test('an ordinary worked day says nothing more', () => {
        assert.equal(noteFor('06:00-14:00'), undefined);
    });
    test('a rostered Sunday worked is told by its date, not called a rest day', () => {
        _mockGetBaseShift = () => '07:15-15:45';
        record('2026-01-04', 'rdw', '07:15-15:45');
        assert.match(dayOf(4)?.dataset.detailKindNote ?? '', /^A Sunday shift is Rest Day Working/);
    });
});

describe('buildCalendarContainer — the base-roster line', () => {
    test('an override over a SPARE week says so — the reported case', () => {
        _mockGetBaseShift = () => 'SPARE';
        record('2026-01-02', 'shift', '07:00-16:00');
        const cell = dayOf(2);
        assert.equal(cell?.dataset.detailBaseShift, 'SPARE', 'the raw base VALUE, which the panel takes the badge\'s colour from');
        assert.equal(cell?.dataset.detailNowShift, '07:00-16:00');
        assert.equal(cell?.dataset.detailBase, 'Spare day', 'a shift given on a spare week does not say the week was spare');
        assert.match(String(cell?.dataset.detailShift), /Early shift 07:00-16:00/);
    });

    test('no override → NO base line, because nothing changed', () => {
        _mockGetBaseShift = () => '06:00-14:00';
        const cell = dayOf(2);
        assert.equal(cell?.dataset.detailBaseShift, undefined, 'the panel draws a transition that did not happen');
        assert.equal(cell?.dataset.detailBase, undefined, 'an unchanged day claims a change');
    });

    test('a rest day recorded over a day the roster writes "OFF" is still a rest day: no change', () => {
        // Bilingual and fixed lines spell some rest days OFF; a saved one is always RD.
        _mockGetBaseShift = () => 'OFF';
        record('2026-01-02', 'correction', 'RD', { changedBy: 'S. Siexample' });
        const cell = dayOf(2);
        assert.equal(cell?.dataset.detailNowShift, undefined, 'premise and rule: "Rest day, changed from Rest day" said nothing');
        assert.equal(cell?.dataset.detailBase, undefined);
        record('2026-01-02', 'shift', '07:00-16:00');
        assert.equal(dayOf(2)?.dataset.detailBaseShift, 'OFF', 'work on it is still a change');
    });

    test('an override that resolves BACK to the base claims no change', () => {
        // A SICK override on a Sunday is display-suppressed, so the effective shift IS the base.
        _mockGetBaseShift = () => '06:00-14:00';
        record('2026-01-04', 'sick', 'SICK');
        assert.equal(dayOf(4)?.dataset.detailBase, undefined, 'the panel announces a change the rest of the app does not show');
    });

    test('AL over a rostered turn names the turn it replaced, and its spoken new side is the headline\'s words', () => {
        _mockGetBaseShift = () => '06:00-14:00';
        record('2026-01-02', 'annual_leave', 'AL');
        const cell = dayOf(2);
        assert.equal(cell?.dataset.detailBase, 'Early shift 06:00-14:00');
        assert.ok(cell?.dataset.detailNowSaid, 'premise: it has a spoken side');
        assert.equal(cell?.dataset.detailNowSaid, cell?.dataset.detailShift);
        assert.equal(cell?.dataset.detailFromChristmas, undefined, 'a day outside Christmas was captioned as Christmas leave');
    });

    test('a change that is only a time is said on both sides, spoken as well as shown', () => {
        // "Changed from Early shift" would state that something changed and not what.
        _mockGetBaseShift = () => '06:20-14:20';
        record('2026-01-02', 'shift', '07:00-16:00');
        const cell = dayOf(2);
        assert.equal(cell?.dataset.detailBase, 'Early shift 06:20-14:20');
        assert.equal(cell?.dataset.detailNowSaid, 'Early shift 07:00-16:00');
    });

    test('every day carries WHOSE day it is — the member the grid was drawn for — for the panel to name', () => {
        // The Calendar shows a colleague's days as readily as the reader's own, and on a phone the glass hides the picker.
        _member = inventedRow({ name: 'A. Sample' });
        const cells = ownDays(january());
        assert.equal(cells.length, 31, 'premise: every day of January was drawn');
        assert.deepEqual([...new Set(cells.map(c => c.dataset.detailWho))], ['A. Sample']);
        // …and which day, as the panel's links read it: never parsed back out of the words.
        assert.deepEqual(cells.map(c => [c.dataset.detailIso, c.dataset.detailYear]),
            Array.from({ length: 31 }, (_, i) => [`2026-01-${String(i + 1).padStart(2, '0')}`, '2026']));
    });
});

describe('buildCalendarContainer — special markers', () => {
    test('a payday and a cut-off each wear their class and carry their own date, and the payday says so in the cell\'s name', () => {
        _mockIsPayday = (/** @type {Date} */ d) => d.getDate() === 1;
        _mockIsCutoffDate = (/** @type {Date} */ d) => d.getDate() === 2;
        const container = january(), payday = getDayCell(container, 1), cutoff = getDayCell(container, 2);
        assert.ok(payday?._classes.has('payday') && !cutoff?._classes.has('payday'));
        assert.equal(payday?.dataset.paydayIso, '2026-01-01');
        assert.equal(payday?.dataset.tooltip, 'Rest day · Payday');
        assert.match(payday?.getAttribute('aria-label') ?? '', /Payday/);
        assert.ok(cutoff?._classes.has('cutoff') && !payday?._classes.has('cutoff'));
        assert.equal(cutoff?.dataset.cutoffIso, '2026-01-02');
    });

    test('the tab stop is on today, else on the 1st, and on no other day', () => {
        const stops = () => ownDays(january()).filter(c => c.getAttribute('tabindex') === '0').map(c => [c.dataset.detailIso, c._classes.has('today')]);
        assert.deepEqual(stops(), [['2026-01-01', false]]);
        _mockIsSameDay = (/** @type {Date} */ a) => a.getDate() === 15;
        assert.deepEqual(stops(), [['2026-01-15', true]]);
    });

    test('bank holiday cell → bank-holiday class', () => {
        _mockIsBH = () => true;
        const cell = dayOf(1);
        assert.ok(cell?._classes.has('bank-holiday'));
        assert.equal(cell?.dataset.detailExtras, 'Bank holiday');
    });

    test('Christmas Day and Easter Sunday each wear their class and carry their name and icon to the panel', () => {
        _mockIsXmas = (/** @type {Date} */ d) => d.getDate() === 1;
        _mockIsEaster = (/** @type {Date} */ d) => d.getDate() === 4;
        const container = january();
        for (const [day, cls, icon, label] of /** @type {const} */ ([[1, 'christmas-day', '🎄', 'Christmas Day'], [4, 'easter-day', '🐣', 'Easter Sunday']])) {
            const cell = getDayCell(container, day);
            assert.ok(cell?._classes.has(cls), cls);
            assert.deepEqual(JSON.parse(cell?.dataset.detailMarkers), [{ icon, label }]);
        }
        assert.ok(!getDayCell(container, 2)?._classes.has('christmas-day'), 'premise: on that day alone');
    });

    // A privacy guard: `note` is free text about a named colleague. No page offers a field for it, but firestore.rules
    // requires it present, so a value could still arrive. The tooltip is one of the data-* attributes read here.
    test('a stored note reaches NEITHER the tooltip nor any data-* attribute', () => {
        record('2026-01-02', 'annual_leave', 'AL', { note: 'Annual holiday' });
        const cell = dayOf(2);
        for (const [k, v] of Object.entries(cell.dataset)) {
            assert.ok(!String(v).includes('Annual holiday'),
                `the note must not be carried in data-${k} (it read "${v}")`);
        }
        assert.ok(cell.dataset.tooltip?.includes('Annual Leave'), 'premise: the AL day itself still renders');
    });
});

// ── buildCalendarContainer — grid structure ───────────────────────────────────

describe('buildCalendarContainer — grid structure', () => {
    test('January 2026: the container, 7 day headers, 4 hidden leading fillers (it starts on a Thursday), 31 day buttons', () => {
        const container = january();
        assert.ok(container._classes.has('calendar-container'));
        const grid = container._children[1];
        const headers = grid._children.slice(0, 7);
        assert.ok(headers.every(h => h._classes.has('day-header')), '7 day-header columns');
        grid._children.slice(7, 11).forEach((c, i) => {
            assert.ok(c._classes.has('other-month'), `leading cell ${i} should be other-month`);
            assert.equal(c.getAttribute('aria-hidden'), 'true', `leading cell ${i} should be aria-hidden`);
        });
        assert.ok(!grid._children[11]._classes.has('other-month'), 'the 1st follows the fourth filler');
        const days = ownDays(container);
        assert.equal(days.length, 31);
        assert.ok(days.every(c => c.getAttribute('role') === 'button' && !c._classes.has('other-month') && c.getAttribute('aria-label').includes('January 2026')));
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
// The day calendar-redraw.js kept for a background repaint (its `focusDay`; calendar-redraw.test.mjs has the order), looked
// up on a REAL grid, and the fall-back.
describe('rovingCellFor', () => {
    const tabStops = (container) => container.querySelectorAll('.calendar-day:not(.other-month)')
        .filter(c => c.getAttribute('tabindex') === '0');

    test('the kept day takes focus AND the roving tab stop, from the anchor', () => {
        _mockIsSameDay = (a) => a.getDate() === 14;          // today, the anchor: Wednesday 14 January
        const container = january();
        const cell = rovingCellFor(container, 'Friday 16 January 2026');
        assert.equal(cell, getDayCell(container, 16));
        assert.deepEqual(tabStops(container), [cell], 'one tab stop, on the kept day — Tab out and back returns to it');
    });

    test('no kept day: the anchor, as before (today, else the 1st)', () => {
        _mockIsSameDay = (a) => a.getDate() === 14;
        const today = january();
        assert.equal(rovingCellFor(today, null), getDayCell(today, 14));
        _mockIsSameDay = () => false;
        const noToday = january();
        assert.equal(rovingCellFor(noToday, null), getDayCell(noToday, 1));
    });

    test('a kept day this grid does not have falls back to the anchor — another month\'s day, or a 31st February lacks', () => {
        _mockIsSameDay = (a) => a.getDate() === 14;
        const jan = january();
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
// The rules are christmas-leave.test.mjs's. This is the WIRING: that the grid asks them at all, that the "changed from" pair
// names what the member was ROSTERED (not the rest day `getBaseShift` makes both days), and that a worked Boxing Day carries
// the year its day in lieu is added to. Invented members on the real main line, so "due at work" is the real pattern.
describe('Christmas leave — due at work on 25/26 December shows as leave that is never counted', () => {
    const XMAS = new Date(2026, 11, 25), BOXING = new Date(2026, 11, 26);
    const { getPatternShift, CONFIG } = realRosterData;
    // Due at work = a shift on the pattern; never a spare day there (owner decision).
    const due = (/** @type {any} */ m, /** @type {Date} */ d) => !['RD', 'OFF', 'SPARE'].includes(getPatternShift(m, d));
    const weeks = Array.from({ length: CONFIG.MAIN_ROSTER_WEEKS }, (_, i) => inventedRow({ currentWeek: i + 1 }));
    const MEMBER = weeks.find(m => due(m, XMAS) && due(m, BOXING));
    const RESTER = weeks.find(m => ['RD', 'OFF'].includes(getPatternShift(m, BOXING)));
    beforeEach(() => { _member = MEMBER; });
    /** That December day, drawn for the member with whatever is recorded. */
    const drawn = (/** @type {number} */ day, year = 2026) => {
        noteKnowledge(`${year}-12`, 'authoritative');
        return getDayCell(buildCalendarContainer(11, year), day, `December ${year}`);
    };

    test('nothing recorded: annual leave, said to be Christmas leave, and what it WOULD HAVE BEEN — never a change nobody made', () => {
        const cell = drawn(25);
        assert.equal(cell.dataset.detailShiftValue, 'AL');
        assert.equal(cell.dataset.detailChristmas, 'Christmas Day');
        assert.match(cell.getAttribute('aria-label'), /Annual Leave \(Christmas, not counted\)/);
        // The turn the member was rostered, never "Rest", which `getBaseShift` makes the day.
        assert.equal(cell.dataset.detailWouldBe, getPatternShift(MEMBER, XMAS));
        assert.notEqual(cell.dataset.detailWouldBe, 'RD');
        assert.match(cell.dataset.detailWouldBeSaid ?? '', / shift \d\d:\d\d-\d\d:\d\d$/);
        // It is the roster's own rule, so nothing says "Changed" (owner, 25 Dec 2026), and nobody is said to have saved it.
        for (const k of ['detailBaseShift', 'detailNowShift', 'detailBy', 'detailFromChristmas']) assert.equal(cell.dataset[k], undefined, k);
    });

    test('a worked Boxing Day is work, and carries its year, which its day in lieu is worded from', () => {
        record('2026-12-26', 'rdw', '06:00-14:00');
        const cell = drawn(26);
        assert.equal(cell.dataset.detailShiftValue, 'RDW');
        assert.equal(cell.dataset.detailChristmas, undefined);
        assert.equal(cell.dataset.detailBoxingYear, '2026');
    });

    test('a Dispatcher whose Boxing Day is a bank holiday earns the day as anybody does (owner decision)', () => {
        const BOXING_2028 = new Date(2028, 11, 26);   // a Tuesday, and a bank holiday
        _member = Array.from({ length: CONFIG.DISPATCHER_ROSTER_WEEKS }, (_, i) => inventedRow({ role: 'Dispatcher', rosterType: 'dispatcher', currentWeek: i + 1 }))
            .find(m => due(m, BOXING_2028));
        _mockIsBH = realSpecialDays.isBankHoliday;
        record('2028-12-26', 'rdw', '06:00-14:00');
        assert.equal(drawn(26, 2028).dataset.detailBoxingYear, '2028');
    });

    test('an absence hidden under the leave lends it no "changed by" line', () => {
        // Suppressed (isOverrideDisplaySuppressed), so the day shows Christmas leave: the roster's, and nobody's change.
        record('2026-12-25', 'sick', 'SICK', { changedBy: 'X. Example' });
        const cell = drawn(25);
        assert.equal(cell.dataset.detailChristmas, 'Christmas Day');
        assert.equal(cell.dataset.detailBy, undefined);
    });

    test('a Spare saved on Boxing Day before Save refused one is not drawn — the day is what it would be without it (owner decision)', () => {
        for (const m of [RESTER, MEMBER]) {
            _member = m;
            record('2026-12-26', 'spare_shift', 'SPARE', { source: 'roster_import' });
            const cell = drawn(26);
            assert.deepEqual([cell.dataset.detailShiftValue, cell.dataset.detailChristmas], m === MEMBER ? ['AL', 'Boxing Day'] : ['RD', undefined]);
            assert.doesNotMatch(cell.getAttribute('aria-label') ?? '', /Spare/, 'the day\'s name still said Spare');
        }
        // …and the day before is untouched: a Spare on 24 December is still a Spare day.
        record('2026-12-24', 'spare_shift', 'SPARE', { source: 'roster_import' });
        assert.equal(drawn(24).dataset.detailShiftValue, 'SPARE');
    });

    // The day in lieu is BOXING Day's, and only for a Boxing Day that was WORKED.
    test('a worked Christmas Day earns no Boxing Day line; nor does a Boxing Day corrected to rest', () => {
        record('2026-12-25', 'rdw', '06:00-14:00');
        record('2026-12-26', 'correction', 'RD');
        const xmasDay = drawn(25), boxing = drawn(26);
        assert.equal(xmasDay.dataset.detailShiftValue, 'RDW', 'premise: Christmas Day was worked');
        assert.equal(xmasDay.dataset.detailBoxingYear, undefined, 'Christmas Day earns no Boxing Day\'s day in lieu');
        assert.equal(boxing.dataset.detailShiftValue, 'RD', 'premise: Boxing Day was corrected to rest');
        assert.equal(boxing.dataset.detailBoxingYear, undefined, 'a rest day earns nothing');
    });

    test('not due at work: a rest day, and nothing about Christmas leave or a day in lieu', () => {
        _member = RESTER;
        record('2026-12-26', 'rdw', '06:00-14:00');
        const cell = drawn(26);
        assert.equal(cell.dataset.detailChristmas, undefined);
        assert.equal(cell.dataset.detailBoxingYear, undefined, 'overtime from a rest day earns no day in lieu');
    });

    test('worked on the pattern\'s own times: changed from the LEAVE, and says who by', () => {
        // Compared with the pattern, the same times read "As rostered", on a day worked only because of the record.
        const times = getPatternShift(MEMBER, XMAS);
        record('2026-12-25', 'shift', times, { changedBy: 'X. Example' });
        const cell = drawn(25);
        assert.equal(cell.dataset.detailShiftValue, times);
        assert.equal(cell.dataset.detailBaseShift, 'AL', 'the pair reads Annual Leave → the shift');
        assert.equal(cell.dataset.detailAsRostered, undefined, 'not "As rostered": a record changed the day');
        assert.ok(cell.dataset.detailBy, 'and the record says who made it');
        assert.equal(cell.dataset.detailFromChristmas, '1', 'the panel would caption Christmas leave as the base roster');
    });

    test('a correction to rest on a Christmas day the member was due to work: changed from the leave, and says so', () => {
        record('2026-12-25', 'correction', 'RD', { changedBy: 'X. Example' });
        const cell = drawn(25);
        assert.equal(cell.dataset.detailNowShift, 'RD', 'premise: the record applies');
        assert.equal(cell.dataset.detailBaseShift, 'AL', 'the pair starts at the leave the record changed');
        assert.equal(cell.dataset.detailFromChristmas, '1', 'and the panel says it is Christmas leave, not the base roster');
    });

    test('leave RECORDED on a Christmas day the member was due to work: from the pattern, with who', () => {
        record('2026-12-25', 'annual_leave', 'AL', { changedBy: 'X. Example' });
        const cell = drawn(25);
        assert.equal(cell.dataset.detailShiftValue, 'AL');
        assert.equal(cell.dataset.detailBaseShift, getPatternShift(MEMBER, XMAS), 'the pair reads the rostered turn → Annual Leave');
        assert.equal(cell.dataset.detailAsRostered, undefined, 'not "As rostered": a record is on the day');
        assert.ok(cell.dataset.detailBy, 'and the record says who made it');
        assert.equal(cell.dataset.detailChristmasRecorded, 'Christmas Day');
        assert.equal(cell.dataset.detailFromChristmas, undefined, 'the left badge is the pattern, the base roster');
    });

    test('leave RECORDED on a Christmas day is not counted either, and says so', () => {
        _member = RESTER;
        // Not due at work, so not the pattern's leave: a stored record, which consumesEntitlement does not charge.
        record('2026-12-26', 'annual_leave', 'AL', { changedBy: 'X. Example' });
        const cell = drawn(26);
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
        assert.deepEqual(cellFace({ shift: '06:20-14:20', markers: NONE }),
            { words: [['sf-kind', 'Early'], ['sf-start', '06:20'], ['sf-end', '14:20']], corner: '', glyph: '☀️' });
    });
    test('a value the app cannot read stays on show, broken after its first hyphen', () => {
        assert.deepEqual(cellFace({ shift: '07:00-1500', markers: NONE }).words,
            [['sf-raw', '07:00-'], ['sf-raw', '1500']]);
        assert.deepEqual(cellFace({ shift: 'SEE MANAGER', markers: NONE }).words, [['sf-raw', 'SEE MANAGER']], 'its words ran together');
    });
    test('a rest day: its word, and no emoji in the corner; an RDW day keeps its one word, never drawn twice', () => {
        assert.deepEqual(cellFace({ shift: 'RD', markers: NONE }), { words: [['sf-word', 'Rest']], corner: '', glyph: '' });
        assert.deepEqual(cellFace({ shift: 'RDW', rdwTime: 'RDW', markers: NONE }).words, [['sf-word', 'RDW']]);
    });
    test('the corner says what the day is or pays, in place of the emoji — never Today, nor Christmas Day\'s own marks', () => {
        const at = (/** @type {{icon:string,label:string}[]} */ markers) => cellFace({ shift: 'AL', markers });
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
        const cell = dayOf(2);
        const corner = cell?._children.find(c => c._classes?.has('sf-corner'));
        const body = cell?._children.find(c => c._classes?.has('sf-body'));
        assert.equal(corner?.textContent, '💷');
        assert.equal(corner?.getAttribute('aria-hidden'), 'true');
        assert.equal(body?.getAttribute('aria-hidden'), 'true');
        assert.deepEqual(body?._children.map(w => [w.className, w.dataset.t]), [['sf-kind', 'Late'], ['sf-start', '14:00'], ['sf-end', '22:30']]);
        assert.equal(cell?._children.indexOf(corner) < cell?._children.indexOf(body), true, 'the corner first, the words after');
    });
    test('a rest day has no emoji in its corner, and a filler day of the next month no face at all', () => {
        const container = january(), rest = getDayCell(container, 1);
        assert.equal(rest?._children.some(c => c._classes?.has('sf-glyph') || c._classes?.has('sf-corner')), false);
        assert.ok(rest?._children.some(c => c._classes?.has('sf-body')), 'its word is still drawn');
        const filler = container._children[1]._children.find(c => c._classes?.has('other-month'));
        assert.equal(filler?._children.length, 0, 'nothing is added to a filler day');
    });
    // Both kinds of Other day wear one colour, so the face says which is paid as RDW: on a rest day, and with the RDW tick.
    test('an Other day paid as RDW draws "RDW" under its word; one that is not draws its times, never "RDW"', () => {
        const words = (/** @type {number} */ day) => dayOf(day)
            ?._children.find(c => c._classes?.has('sf-body'))?._children.map(w => [w.className, w.dataset.t]);
        _mockGetBaseShift = (/** @type {any} */ _m, /** @type {Date} */ d) => (d.getDate() === 2 ? 'RD' : '06:00-14:00');
        record('2026-01-02', 'other', 'TRG');
        record('2026-01-05', 'other', 'TRG RDW');
        record('2026-01-06', 'other', 'TRG');
        assert.deepEqual(words(2), [['sf-kind', 'Train'], ['sf-start', 'RDW']], 'Training on a rest day pays as RDW');
        assert.deepEqual(words(5), [['sf-kind', 'Train'], ['sf-start', 'RDW']], 'Training saved with the RDW tick');
        assert.deepEqual(words(6), [['sf-kind', 'Train'], ['sf-start', '06:00'], ['sf-end', '14:00']], 'Training in the turn\'s own hours');
    });
    test('January leave from last year\'s allowance says so; the same record on a Sunday, not drawn as leave, does not', () => {
        _mockGetBaseShift = () => '06:00-14:00';
        for (const day of ['04', '05']) record(`2026-01-${day}`, 'annual_leave', 'AL', { leaveYear: 2025 });
        const container = january();
        assert.equal(getDayCell(container, 5)?.dataset.detailLeaveYear, '2025');
        assert.equal(getDayCell(container, 4)?.dataset.detailLeaveYear, undefined, 'a Sunday\'s leave is not drawn');
    });

    // The times "Who's on with me" compares are the ones the cell prints — offered on a timed day only.
    test('a timed day carries its worked times for "Who\'s on with me"; Training on the turn\'s hours its base times; a rest day none', () => {
        _mockGetBaseShift = (/** @type {any} */ _m, /** @type {Date} */ d) => (d.getDate() === 3 ? 'RD' : '06:00-14:00');
        record('2026-01-06', 'other', 'TRG');
        const container = january();
        assert.equal(getDayCell(container, 5)?.dataset.detailWorkedTimes, '06:00-14:00');
        assert.equal(getDayCell(container, 6)?.dataset.detailWorkedTimes, '06:00-14:00');
        assert.equal(getDayCell(container, 3)?.dataset.detailWorkedTimes, undefined);
    });

    test('a tap on a filler day opens nothing; a tap on a real day opens its panel', () => {
        /** @type {any[]} */ const opened = [];
        const container = january({ onDayDetail: (/** @type {any} */ c) => opened.push(c) });
        const grid = container._children.find(c => c._classes?.has('calendar-grid'));
        const filler = grid._children.find(c => c._classes?.has('other-month'));
        const day = getDayCell(container, 5);
        const click = (/** @type {any} */ cell) => grid._listeners.click({ target: { closest: () => cell } });
        click(filler);
        assert.equal(opened.length, 0, 'a filler opened a blank panel');
        click(day);
        assert.deepEqual(opened, [day]);
    });
});

// "Back to this month" is offered by this answer: the same month of ANOTHER year is away, and so is the next day in January.
test('isAwayFromNow: only this month of this year is where today is', () => {
    const rows = /** @type {Array<[number, number, Date, boolean]>} */ ([
        [11, 2026, new Date(2026, 11, 31, 23, 59), false], [11, 2026, new Date(2027, 0, 1), true],
        [0, 2027, new Date(2027, 0, 1), false], [0, 2027, new Date(2026, 0, 1), true], [11, 2025, new Date(2026, 11, 1), true]]);
    for (const [m, y, now, away] of rows) assert.equal(isAwayFromNow(m, y, now), away, `${m + 1}/${y} on ${now.toDateString()}`);
});
