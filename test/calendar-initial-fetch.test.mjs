// @lane unit
/**
 * Unit tests for calendar-initial-fetch.js — initial 3-month fetch and sync-chip state machine.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/calendar-initial-fetch.test.mjs
 *
 * Covers: month pre-claiming, _initialFetchInProgress flag lifecycle, renderCalendar
 * callback paths, sync-chip appearance (800ms timer), timeout error state (10s),
 * retry success/failure, and calendar-fetching CSS class management.
 *
 * Note: mock.module provides a static snapshot for named exports; _initialFetchInProgress
 * cannot be tested as a live binding through module mocks. The visibilitychange tests
 * verify handler registration only.
 */
import { test, describe, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

// ── Mock-controllable state ───────────────────────────────────────────────────

let _fetchImpl        = () => Promise.resolve();
let _grantGen         = 0;   // the current Calendar grant, as calendar-overrides.js would report it
let _hasAccess        = true;   // whether override reads are permitted right now (false: the Calendar is locked)
// The code a read rejects with when its answer outlived the access it was issued under. Only the
// stand-in `answerStillWanted` below reads it; the real value, and that the real read throws it, are
// calendar-overrides.test.mjs's.
const READ_SUPERSEDED = 'read-superseded';
let _progressHistory  = [];   // calls to setInitialFetchInProgress
let _addMonthsHistory = [];   // calls to addFetchedMonths
let _clearMonthsHistory = []; // the months releaseFirstLoadMonths released
let _fakeFetchInProgress = false;
let _cacheFetchImpl   = () => Promise.resolve(false);   // phase 1: local-cache paint
let _releaseImpl      = () => [];   // releaseStaleMonths — which months the return-to-page released
let _owedHistory      = [];   // calls to oweRecheck — the months a failed first load leaves owed a re-check

mock.module('../calendar-overrides.js', {
    namedExports: {
        _initialFetchInProgress:    false,
        setInitialFetchInProgress(v) { _progressHistory.push(v); _fakeFetchInProgress = v; },
        addFetchedMonths(keys)       { _addMonthsHistory.push([...keys]); },
        releaseFirstLoadMonths(keys) { _clearMonthsHistory.push(...keys); },
        releaseStaleMonths:          (...args) => _releaseImpl(...args),
        oweRecheck(keys)             { _owedHistory.push([...keys]); },
        monthKey:                    (y, m) => `${y}-${String(m + 1).padStart(2, '0')}`,
        fetchOverridesForRange:      (...args) => _fetchImpl(...args),
        fetchOverridesForRangeFromCache: (...args) => _cacheFetchImpl(...args),
        // THE READ TICKET, over this harness's grant and lock. The rule is the real module's, restated:
        // the same grant, access still held, and never a READ_SUPERSEDED failure. That the REAL
        // `answerStillWanted` says exactly this is calendar-overrides.test.mjs's ("the read ticket").
        issueReadTicket:             () => ({ grant: _grantGen, seq: 0 }),
        answerStillWanted:           (t, err) => _hasAccess && t.grant === _grantGen && err?.code !== READ_SUPERSEDED,
        hasOverrideAccess:           () => _hasAccess,
    },
});

const _realRosterData = await import('../roster-data.js?real');
mock.module('../roster-data.js', {
    namedExports: {
        ..._realRosterData,   // the shipped module; only what is listed below is replaced
        // calendar-state.js (the month on screen, which the chip sits above — cal-data-5) reads its bounds.
        CONFIG: { MIN_YEAR: 2024, MAX_YEAR: 2040 },
    },
});

const { initInitialFetch } = await import('../calendar-initial-fetch.js');
const { knowledgeOf, noteKnowledge, _reset: resetKnowledge } = await import('../calendar-data-state.js');
const { setDisplayMonth, setDisplayYear } = await import('../calendar-state.js');

// ── Minimal DOM helpers ───────────────────────────────────────────────────────

function makeEl(tag) {
    const _classes   = new Set();
    const _attrs     = {};
    const _children  = [];
    const _listeners = {};
    const el = {
        _tag: tag, _classes, _children,
        dataset: {}, innerHTML: '', textContent: '',
        style: {}, disabled: false, type: '',
        setAttribute(k, v) { _attrs[k] = String(v); },
        getAttribute(k)    { return _attrs[k] !== undefined ? _attrs[k] : null; },
        appendChild(c)     { _children.push(c); return c; },
        remove()           { this._removed = true; },
        focus()            {},
        addEventListener(evt, fn) {
            if (!_listeners[evt]) _listeners[evt] = [];
            _listeners[evt].push(fn);
        },
        /** Invoke addEventListener listeners AND the on<evt> handler property (e.g. onclick),
         *  so the test exercises whichever the production code uses. */
        _fire(evt)         {
            (_listeners[evt] || []).forEach(fn => fn());
            const on = /** @type {any} */ (el)['on' + evt];
            if (typeof on === 'function') on();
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
    Object.defineProperty(el, 'isConnected', {
        get() { return !this._removed; },
        enumerable: true, configurable: true,
    });
    return el;
}

let _header, _calGrid, _docListeners, _headerPresent, _observers;

/**
 * @param {{ header?: boolean }} [opts] header:false models FIRST RUN and TEAM VIEW — the two states
 *   where `.calendar-header` genuinely does not exist in the DOM, so no sync chip can ever be shown.
 */
function setupDOM(opts = {}) {
    const withHeader = opts.header !== false;
    _header = makeEl('div');
    _header.className = 'calendar-header';
    _calGrid = makeEl('div');
    _docListeners = {};
    _headerPresent = withHeader;
    _observers = [];
    global.document = {
        createElement: tag => makeEl(tag),
        getElementById: id  => id === 'calendarDisplay' ? _calGrid : null,
        querySelector:  sel => (_headerPresent && sel === '.calendar-header') ? _header : null,
        addEventListener(evt, fn) {
            if (!_docListeners[evt]) _docListeners[evt] = [];
            _docListeners[evt].push(fn);
        },
        removeEventListener() {},
        hidden: false,
        body: makeEl('body'),
    };
    // Minimal MutationObserver: records live observers so a test can model "the calendar re-rendered
    // and a header now exists" by flipping _headerPresent and firing them.
    global.MutationObserver = class {
        constructor(cb) { this._cb = cb; this._live = false; }
        observe() { this._live = true; _observers.push(this); }
        disconnect() { this._live = false; }
    };
}

/** Model a calendar render that creates `.calendar-header`, and notify any observer. */
function renderHeaderIntoDOM() {
    _headerPresent = true;
    _observers.filter(o => o._live).forEach(o => o._cb([], o));
}

/**
 * Model a calendar RE-render: `buildCalendarContainer` rebuilds `.calendar-header` from scratch on
 * every swipe and month navigation, so anything inside it — including the sync chip — is destroyed.
 */
function rebuildHeader() {
    _header._children.forEach(c => { c._removed = true; });
    _header._children.length = 0;
    renderHeaderIntoDOM();
}

beforeEach(async () => {
    // A test that ends with its sync in flight can leave the read itself still to be ISSUED — and issued
    // after the reset below, it meets this test's resolving fake, lands, and confirms its months inside
    // the NEXT test (measured, 10 Nov 2026). Let it be issued against its own test's fakes first.
    await new Promise(r => setImmediate(r));
    _progressHistory     = [];
    _addMonthsHistory    = [];
    _clearMonthsHistory  = [];
    _owedHistory         = [];
    _fakeFetchInProgress = false;
    _fetchImpl           = () => Promise.resolve();
    _grantGen            = 0;
    _hasAccess           = true;
    _cacheFetchImpl      = () => Promise.resolve(false);
    setupDOM();
    // The knowledge module is REAL and process-wide, and since cal-data-5 a month on screen known
    // current withdraws the failure chip — so one test's settled months must not reach the next.
    resetKnowledge();
    setDisplayMonth(new Date().getMonth()); setDisplayYear(new Date().getFullYear());
});

// ── Helpers ───────────────────────────────────────────────────────────────────

// A READ LEFT HANGING RUNS ON MOCK TIMERS (test audit, 7 Nov 2026). The module's 10s failure deadline
// and 800ms loading timer are cleared only when the read SETTLES, which is right in the app — so a
// test that left the read unsettled on the real clock held this file open for ten seconds after its
// last assertion (10.2s for about 0.1s of tests). Such a test enables `t.mock.timers`, which are
// discarded with the test. Not `--test-force-exit`: through scripts/run-tests.mjs that reported 35
// or 36 of this file's 52 tests and exited 0.

async function flushAsync(ticks = 8) {
    for (let i = 0; i < ticks; i++) await Promise.resolve();
}

function getSyncChip() {
    return _header._children.find(c => c._classes.has('sync-chip')) || null;
}

// ── Pre-fetch synchronous setup ───────────────────────────────────────────────

describe('pre-fetch synchronous setup', () => {
    test('setInitialFetchInProgress(true) called synchronously before any await', (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });   // the read never settles — see Helpers
        _fetchImpl = () => new Promise(() => {});
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        assert.equal(_progressHistory[0], true);
    });

    test('addFetchedMonths called once with three month keys', (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => new Promise(() => {});
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        assert.equal(_addMonthsHistory.length, 1);
        assert.equal(_addMonthsHistory[0].length, 3);
    });
    // WHICH three months: the pinned-clock block below (test audit, 7 Nov 2026).
});

// ── THE WINDOW THE BOOT READ ASKS FOR, ON A PINNED CLOCK (test audit, 7 Nov 2026) ────────────────
//
// The three months are claimed, and then marked `authoritative`, as ONE window — so the range the
// read asks for must be exactly those three months. A read one month short still marks the third
// month current although nothing was ever read for it: a base shift drawn as settled. Nothing
// checked the range: narrowing either end left every Node suite green. And the months themselves
// were re-derived here from the REAL clock with the module's own arithmetic, which cannot disagree
// with it and crossed a year only when the suite happened to run in December or January. These
// dates are written out by hand instead.
const BOOT_WINDOWS = [
    { what: 'an ordinary month',                       today: new Date(2026, 6, 15, 12),
      months: ['2026-06', '2026-07', '2026-08'], range: ['2026-06-01', '2026-08-31'] },
    { what: 'New Year\'s Eve — next month is next year', today: new Date(2026, 11, 31, 23, 30),
      months: ['2026-11', '2026-12', '2027-01'], range: ['2026-11-01', '2027-01-31'] },
    { what: 'New Year\'s Day — last month is last year', today: new Date(2027, 0, 1, 0, 5),
      months: ['2026-12', '2027-01', '2027-02'], range: ['2026-12-01', '2027-02-28'] },
    { what: 'the 31st, with a leap February closing the window', today: new Date(2028, 0, 31, 12),
      months: ['2027-12', '2028-01', '2028-02'], range: ['2027-12-01', '2028-02-29'] },
];

/** The boot's server reads for a window: today's month (the middle), then last month, then next.
 *  @param {string[]} months the three `YYYY-MM` keys @returns {string[][]} */
function monthReads(months) {
    const range = (/** @type {string} */ k) => {
        const [y, m] = k.split('-').map(Number);
        return [`${k}-01`, `${k}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`];
    };
    return [range(months[1]), range(months[0]), range(months[2])];
}

describe('the boot read asks for exactly the three months it claims', () => {
    for (const { what, today, months, range } of BOOT_WINDOWS) {
        test(`${what}: claims ${months.join(' · ')} and reads ${range.join(' to ')}`, async (t) => {
            t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: today });
            resetKnowledge();   // knowledge is monotonic and module-wide — start this window from nothing
            /** @type {string[][]} */ const cacheReads = [];
            /** @type {string[][]} */ const serverReads = [];
            _cacheFetchImpl = (/** @type {string} */ from, /** @type {string} */ to) => { cacheReads.push([from, to]); return Promise.resolve(false); };
            _fetchImpl      = (/** @type {string} */ from, /** @type {string} */ to) => { serverReads.push([from, to]); return Promise.resolve(); };
            try {
                initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
                assert.deepEqual(_addMonthsHistory[0], months, 'the months claimed before the read');
                await flushAsync();
                assert.deepEqual(cacheReads, [range], 'phase 1 — the local cache — must read the claimed window');
                // TODAY'S MONTH FIRST, then the months either side: the same three months, no gap, no overlap.
                assert.deepEqual(serverReads, monthReads(months), 'phase 2 — the server — reads today\'s month, then its neighbours');
                for (const key of months) assert.equal(knowledgeOf(key), 'authoritative', `${key} after the read`);
            } finally { resetKnowledge(); }
        });
    }

    // THE POINT OF READING TODAY'S MONTH FIRST (the sign-in audit, 11 Dec 2026): a device with nothing cached
    // draws today's month the moment its own read lands, while the months either side are still on their way.
    test('today\'s month is drawn while its neighbours are still loading, and they follow', async (t) => {
        const { today, months } = BOOT_WINDOWS[0];
        t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: today });
        resetKnowledge();
        /** @type {(() => void)[]} */ const held = [];
        const todays = monthReads(months)[0];
        _cacheFetchImpl = () => Promise.resolve(false);
        _fetchImpl = (/** @type {string} */ from) => from === todays[0] ? Promise.resolve() : new Promise(r => held.push(() => r(undefined)));
        let renders = 0;
        try {
            initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => { renders++; } });
            await flushAsync();
            assert.equal(knowledgeOf(months[1]), 'authoritative', 'today\'s month is known as soon as its read lands');
            assert.notEqual(knowledgeOf(months[0]), 'authoritative', 'last month is still on its way');
            assert.notEqual(knowledgeOf(months[2]), 'authoritative', 'next month is still on its way');
            assert.equal(renders, 1, 'today\'s month is drawn without waiting for its neighbours');
            assert.equal(held.length, 2, 'the neighbours were asked for together, not one after the other');
            held.forEach(release => release());
            await flushAsync();
            for (const key of months) assert.equal(knowledgeOf(key), 'authoritative', `${key} once every read has landed`);
            // Today's month; the first neighbour to land (each is drawn as it lands — data audit D2); and the
            // success render, which follows the last.
            assert.equal(renders, 3, 'and the page is drawn again with all three');
        } finally { resetKnowledge(); }
    });

    test('a RETRY reads the same window', async (t) => {
        const { today, range } = BOOT_WINDOWS[1];
        t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: today });
        /** @type {string[][]} */ const reads = [];
        _fetchImpl = (/** @type {string} */ from, /** @type {string} */ to) => { reads.push([from, to]); return Promise.reject(new Error('offline')); };
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        await flushAsync();
        const chip = getSyncChip();
        assert.ok(chip?._classes.has('sync-chip-error'), 'guard: the failed boot read must offer the retry');
        _fetchImpl = (/** @type {string} */ from, /** @type {string} */ to) => { reads.push([from, to]); return Promise.resolve(); };
        chip._fire('click');
        await flushAsync();
        // The boot read stops at the first refusal (today's month); the retry reads the window whole.
        assert.deepEqual(reads, [monthReads(BOOT_WINDOWS[1].months)[0], range], 'the boot read, then the retry, over the same three months');
    });
});

// ── THE MONTHS EITHER SIDE, EACH ON ITS OWN (data audit D1–D3, 16 Dec 2026) ──────────────────────
//
// The today-first split (11 Dec 2026) read today's month, then its neighbours with `Promise.all`, and
// treated the three as one attempt. Three orders it met that the one-window read never had, each
// reproduced by the audit (cal-audit/data-work hang.test.mjs, tests 1–3) and adopted here as the
// behaviour the Calendar must keep.
describe('the months either side of today, each on its own', () => {
    const { today, months } = BOOT_WINDOWS[0];   // June · July (today) · August 2026
    const [LAST, TODAYS, NEXT] = months;

    test('D1: today lands, the neighbours hang past the deadline — the chip stays, the one retry left', async (t) => {
        t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: today });
        resetKnowledge();
        setDisplayMonth(6); setDisplayYear(2026);
        _fetchImpl = (/** @type {string} */ from) => from === `${TODAYS}-01` ? Promise.resolve() : new Promise(() => {});
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => { rebuildHeader(); } });
        await flushAsync();
        assert.equal(knowledgeOf(TODAYS), 'authoritative', 'premise: today\'s month landed');
        t.mock.timers.tick(10_000);   // SYNC_TIMEOUT_MS
        await flushAsync();
        assert.equal(_fakeFetchInProgress, true, 'premise: the first load is still out — no panel Try again, no month read');
        assert.ok(getSyncChip()?._classes.has('sync-chip-error'),
            'the chip was withdrawn because today\'s month is current, though the first load is still out');
        // The member swipes to August: its failure panel has no Try again while the first load is out.
        setDisplayMonth(7);
        rebuildHeader();
        await flushAsync();
        assert.equal(knowledgeOf(NEXT), 'error', 'premise: August is drawn as the failure panel');
        assert.ok(getSyncChip()?._classes.has('sync-chip-error'), 'nothing on screen could retry August');
    });

    test('D2: last month fails, next month answers — next month is recorded as answered, not failed', async (t) => {
        t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: today });
        resetKnowledge();
        setDisplayMonth(6); setDisplayYear(2026);
        _fetchImpl = (/** @type {string} */ from) => from === `${LAST}-01` ? Promise.reject(new Error('unavailable')) : Promise.resolve();
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => { rebuildHeader(); } });
        await flushAsync(20);
        assert.equal(knowledgeOf(NEXT), 'authoritative', 'August answered, yet was drawn as the failure panel');
        assert.equal(knowledgeOf(LAST), 'error', 'June failed, and says so');
        assert.deepEqual(_clearMonthsHistory, [LAST], 'only the month that failed is handed back for a read');
        assert.deepEqual(_owedHistory, [[LAST]], 'and only it is owed a re-check');
    });

    test('…and the other order: next month fails while last month answers', async (t) => {
        t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: today });
        resetKnowledge();
        _fetchImpl = (/** @type {string} */ from) => from === `${NEXT}-01` ? Promise.reject(new Error('unavailable')) : Promise.resolve();
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        await flushAsync(20);
        assert.deepEqual([knowledgeOf(LAST), knowledgeOf(TODAYS), knowledgeOf(NEXT)], ['authoritative', 'authoritative', 'error']);
        assert.deepEqual(_clearMonthsHistory, [NEXT]);
    });

    test('D3: a neighbour\'s failure does not hand today\'s month — read seconds ago — back for another read', async (t) => {
        t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: today });
        resetKnowledge();
        setDisplayMonth(6); setDisplayYear(2026);
        _fetchImpl = (/** @type {string} */ from) => from === `${TODAYS}-01` ? Promise.resolve() : Promise.reject(new Error('unavailable'));
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => { rebuildHeader(); } });
        await flushAsync(20);
        assert.ok(!_clearMonthsHistory.includes(TODAYS), 'today\'s month was released for a second read');
        assert.ok(!_owedHistory.flat().includes(TODAYS), 'today\'s month was owed a re-check');
        assert.deepEqual([..._clearMonthsHistory].sort(), [LAST, NEXT], 'the two that failed are released');
        assert.equal(knowledgeOf(TODAYS), 'authoritative');
        // The first load has ended, and the month on screen is current: cal-data-5 withdraws the chip there.
        assert.equal(_fakeFetchInProgress, false, 'premise: the first load has ended');
        assert.equal(getSyncChip(), null, 'the chip above a month the server has answered');
    });

    test('a failed RETRY releases only what the server has not answered, too', async (t) => {
        t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: today });
        resetKnowledge();
        _fetchImpl = (/** @type {string} */ from) => from === `${TODAYS}-01` ? Promise.resolve() : Promise.reject(new Error('unavailable'));
        setDisplayMonth(7); setDisplayYear(2026);   // on August, so the chip stays to be pressed
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        await flushAsync(20);
        const chip = getSyncChip();
        assert.ok(chip?._classes.has('sync-chip-error'), 'premise: the retry is offered');
        _clearMonthsHistory = []; _owedHistory = [];
        _fetchImpl = () => Promise.reject(new Error('unavailable'));
        chip._fire('click');
        await flushAsync(20);
        assert.deepEqual([..._clearMonthsHistory].sort(), [LAST, NEXT], 'the retry\'s failure handed today\'s month back');
        assert.ok(!_owedHistory.flat().includes(TODAYS));
    });

    test('a neighbour that lands first is drawn as it lands — the month on screen can be a neighbour', async (t) => {
        t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: today });
        resetKnowledge();
        /** @type {Record<string, () => void>} */ const held = {};
        _fetchImpl = (/** @type {string} */ from) => from === `${TODAYS}-01` ? Promise.resolve()
            : new Promise(r => { held[from.slice(0, 7)] = () => r(undefined); });
        let renders = 0;
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => { renders++; } });
        await flushAsync();
        assert.equal(renders, 1, 'premise: today\'s month drawn');
        held[NEXT](); await flushAsync();
        assert.equal(knowledgeOf(NEXT), 'authoritative', 'next month is recorded the moment it lands');
        assert.equal(renders, 2, 'and drawn — it waited for last month\'s read');
        held[LAST](); await flushAsync();
        assert.equal(renders, 3, 'the success render follows the last, which draws nothing of its own');
    });
});

// ── Success path ──────────────────────────────────────────────────────────────

describe('success path', () => {
    test('renderCalendar() called when fetch resolves and not in team view', async () => {
        let rendered = false;
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => { rendered = true; } });
        await flushAsync();
        assert.equal(rendered, true);
    });

    test('renderCalendar() NOT called when isTeamViewMode() returns true', async () => {
        let rendered = false;
        initInitialFetch({ isTeamViewMode: () => true, renderCalendar: () => { rendered = true; } });
        await flushAsync();
        assert.equal(rendered, false);
    });

    test('renderTeamView() IS called on success while in team view (v18.21 regression)', async () => {
        // The two-sided stand-down: without this notification, a user in team view when the
        // 3-month fetch resolved was stranded on a base-roster grid — this path rendered
        // nothing, and the team week fetch then reconciled against the already-populated
        // cache → "no change" → skipped ITS re-render too. Deterministic on boot-into-team-view
        // (IndexedDB persistence makes this fetch reliably win), so refreshing never recovered.
        let calRendered = false, teamRendered = false;
        initInitialFetch({
            isTeamViewMode: () => true,
            renderCalendar: () => { calRendered = true; },
            renderTeamView: () => { teamRendered = true; },
        });
        await flushAsync();
        assert.equal(teamRendered, true,  'team view must be repainted from the fresh cache');
        assert.equal(calRendered,  false, 'the personal calendar render stays suppressed in team view');
    });

    test('renderTeamView() NOT called when in calendar view', async () => {
        let teamRendered = false;
        initInitialFetch({
            isTeamViewMode: () => false,
            renderCalendar: () => {},
            renderTeamView: () => { teamRendered = true; },
        });
        await flushAsync();
        assert.equal(teamRendered, false);
    });

    test('setInitialFetchInProgress(false) called in finally on success', async () => {
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        await flushAsync();
        assert.ok(_progressHistory.includes(false));
    });

    test('no sync chip when fetch resolves before 800ms timer fires', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        await flushAsync();
        // Timer cleared in finally — ticking past 800ms should not create a chip
        t.mock.timers.tick(900);
        assert.equal(getSyncChip(), null);
    });

    test('calendar-fetching class absent after successful fetch', async () => {
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        await flushAsync();
        assert.ok(!_calGrid._classes.has('calendar-fetching'));
    });
});

// ── Failure path ──────────────────────────────────────────────────────────────

describe('failure path', () => {
    test('error chip appears immediately on fast failure (before 800ms)', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => Promise.reject(new Error('network error'));
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        await flushAsync();
        const chip = getSyncChip();
        assert.ok(chip, 'error chip should be created');
        assert.ok(chip._classes.has('sync-chip-error'));
        assert.equal(chip.disabled, false);
    });

    test('a failure from an EARLIER grant stands down — no chip, no released months, no lock (v24.57)', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        /** @type {(e: any) => void} */ let fail = () => {};
        _fetchImpl = () => new Promise((_, rej) => { fail = rej; });
        let lost = 0;
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {}, onAccessLost: () => { lost++; } });
        await flushAsync();
        _grantGen = 1;                       // the PIN was re-entered meanwhile
        fail(Object.assign(new Error('denied'), { code: 'permission-denied' }));
        await flushAsync();
        assert.equal(lost, 0, 'an old grant\'s refusal must not re-lock the new one');
        assert.deepEqual(_clearMonthsHistory, [], 'the new grant\'s month claims are left alone');
        assert.equal(getSyncChip(), null, 'and no retry chip sits on a calendar that is working');
    });

    // ── AN ANSWER THAT OUTLIVED ITS GRANT (10 Nov 2026, external review F2) ─────────────────────
    // `fetchOverridesForRange` rejects with READ_SUPERSEDED when the read's answer lands after the
    // access it was issued under has gone. It is not a failure: nothing was refused and nothing is
    // wrong with the network, so nothing may be REPORTED — no chip, no failed months, no re-lock.
    test('an answer that outlived its grant, on a Calendar still LOCKED: nothing reported, nothing read', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        /** @type {(e: any) => void} */ let fail = () => {};
        _fetchImpl = () => new Promise((_, rej) => { fail = rej; });
        let lost = 0, renders = 0;
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => { renders++; }, onAccessLost: () => { lost++; } });
        await flushAsync();
        const monthNow = (d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)(new Date());
        _hasAccess = false;                  // access went while the read was out — same grant, nobody has re-entered a PIN
        fail(Object.assign(new Error('outlived its grant'), { code: READ_SUPERSEDED }));
        await flushAsync();
        assert.equal(getSyncChip(), null, 'a retry chip on a locked Calendar offers a recovery that cannot work');
        assert.notEqual(knowledgeOf(monthNow), 'error', 'a discarded answer is not a failed month');
        assert.deepEqual(_clearMonthsHistory, [], 'and releases no claims');
        assert.equal(lost, 0, 'it is not a refusal, so it must not re-lock anything');
        assert.equal(renders, 0, 'a locked Calendar has nothing to draw and must not be made to read');
        assert.equal(_progressHistory.at(-1), false, 'the first load is over all the same');
    });

    test('a stand-down under a NEW grant re-renders, so the grant now holding the Calendar reads its months', async (t) => {
        // The re-unlock's own repaint ran while this load was still out, and the month grid does not
        // read while the first load is in progress — so with no render here the re-unlocked Calendar
        // sat on "Checking this month" until somebody navigated. True of the v24.57 failure too.
        t.mock.timers.enable({ apis: ['setTimeout'] });
        for (const outcome of [{ code: READ_SUPERSEDED }, { code: 'permission-denied' }]) {
            setupDOM(); _progressHistory = []; _grantGen = 0; _hasAccess = true;
            /** @type {(e: any) => void} */ let fail = () => {};
            _fetchImpl = () => new Promise((_, rej) => { fail = rej; });
            /** @type {boolean[]} */ const flagAtRender = [];
            initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => { flagAtRender.push(_fakeFetchInProgress); } });
            await flushAsync();
            _grantGen = 1;                   // the PIN was re-entered while the read was out
            fail(Object.assign(new Error('from the earlier grant'), outcome));
            await flushAsync();
            assert.deepEqual(flagAtRender, [false],
                `${outcome.code}: one render, and with the first-load flag already down — or its own read is skipped again`);
            assert.equal(getSyncChip(), null, `${outcome.code}: and still no chip`);
        }
    });

    test('…and in Team View it re-READS the week rather than repainting it', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        /** @type {(e: any) => void} */ let fail = () => {};
        _fetchImpl = () => new Promise((_, rej) => { fail = rej; });
        let repaints = 0, rereads = 0;
        initInitialFetch({ isTeamViewMode: () => true, renderCalendar: () => {},
            renderTeamView: () => { repaints++; }, refetchTeamView: () => { rereads++; } });
        await flushAsync();
        _grantGen = 1;
        fail(Object.assign(new Error('outlived its grant'), { code: READ_SUPERSEDED }));
        await flushAsync();
        assert.equal(rereads, 1, 'a cache repaint asks for nothing, and nothing would ever read the week');
        assert.equal(repaints, 0);
    });

    test('error chip text is the retry prompt', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => Promise.reject(new Error('fail'));
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        await flushAsync();
        assert.equal(getSyncChip()?.textContent, "⚠ Couldn’t update — try again");
    });

    test('retry is wired via onclick — one click issues exactly one request', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });   // a successful retry clears its announcement 3s later
        let calls = 0;
        // First call (initial fetch) rejects; subsequent calls (the retry) resolve.
        _fetchImpl = () => { calls++; return calls === 1 ? Promise.reject(new Error('x')) : Promise.resolve(); };
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        await flushAsync();
        const chip = getSyncChip();
        assert.ok(chip, 'error chip appears on failure');
        // Wired via the idempotent onclick PROPERTY (not addEventListener): assigning replaces,
        // so handlers can never accumulate the way {once} listeners did across the timeout +
        // rejection paths and fire a single click as two retries.
        assert.equal(typeof chip.onclick, 'function');
        const before = calls;
        chip._fire('click');     // exactly one user click
        await flushAsync();
        assert.equal(calls - before, 1, 'one click must issue exactly one retry request');
    });

    // The month panel's own Try again (48-hour review): a failure recorded here outlived a panel
    // retry that worked, and the next header rebuild re-attached "Couldn't update" above the grid.
    test('dismissSyncError withdraws the failure, and a rebuilt header does not bring it back', async () => {
        _fetchImpl = () => Promise.reject(new Error('x'));
        const f = initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        await flushAsync();
        const chip = getSyncChip();
        assert.ok(chip?._classes.has('sync-chip-error'), 'the failure chip is there to withdraw');
        f.dismissSyncError();
        assert.equal(chip._removed, true, 'the chip leaves the header');
        rebuildHeader();   // the rebuild clears the header's children, so any chip found now is a NEW one
        assert.equal(getSyncChip(), null, 'and the header watcher does not re-attach it');
    });

    // cal-data-5 (10 Nov 2026). The failure render re-reads the month on screen, and when that read
    // WORKS — a blip, or the signal back on the next visit — the grid is drawn as current while the
    // header watcher put "Couldn't update — try again" back above it after every render.
    test('the month on screen confirmed since: the next render withdraws the failure, not re-attaches it', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => Promise.reject(new Error('x'));
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        await flushAsync();
        assert.ok(getSyncChip()?._classes.has('sync-chip-error'), 'premise: the failure chip is up');
        const now = new Date();
        noteKnowledge(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`, 'authoritative');   // its own read landed
        rebuildHeader();   // …and repainted the grid
        assert.equal(getSyncChip(), null, '"Couldn\'t update" went back above a month the server has just answered for');
        rebuildHeader();
        assert.equal(getSyncChip(), null, 'and stays withdrawn');
    });

    test('…but a month confirmed ELSEWHERE does not: the chip is about the grid it sits above', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => Promise.reject(new Error('x'));
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        await flushAsync();
        const now = new Date();
        const away = new Date(now.getFullYear(), now.getMonth() + 5, 1);
        noteKnowledge(`${away.getFullYear()}-${String(away.getMonth() + 1).padStart(2, '0')}`, 'authoritative');
        rebuildHeader();
        assert.ok(getSyncChip()?._classes.has('sync-chip-error'), 'a month nobody is looking at took the retry away');
        setDisplayMonth(away.getMonth()); setDisplayYear(away.getFullYear());   // the member goes there
        rebuildHeader();
        assert.equal(getSyncChip(), null, 'over THAT grid, which is current, the failure is withdrawn');
    });

    test('…and only the failure: "Updating shifts…" is still true over a confirmed month, so it comes back', (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => new Promise(() => {});                  // the window's read is still out
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        t.mock.timers.tick(800);
        assert.equal(getSyncChip()?.textContent, '↻ Updating shifts…', 'premise: the updating chip is up');
        const now = new Date();
        noteKnowledge(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`, 'authoritative');
        rebuildHeader();
        assert.equal(getSyncChip()?.textContent, '↻ Updating shifts…',
            'a header rebuild over a confirmed month took away a sync that is still running');
    });

    test('dismissSyncError leaves a sync that is still RUNNING alone', (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => new Promise(() => {});
        const f = initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        t.mock.timers.tick(800);
        const chip = getSyncChip();
        assert.ok(chip, 'the updating chip is showing');
        f.dismissSyncError();
        assert.notEqual(chip._removed, true, 'only a FAILURE is withdrawn — "Updating…" is still true');
    });

    test('renderCalendar() IS called when the fetch fails (v20.40 — inverted deliberately)', async () => {
        // This asserted the OPPOSITE until v20.40, and was right to: while a failed month kept
        // showing the base roster, repainting it changed nothing. Now the grid is WITHHELD until the
        // month is known, so the repaint is the only thing that moves it from "Checking this
        // month" onto the failure panel with its retry. Without it the failure is invisible and
        // permanent — the exact shape of the bug the withholding was introduced to fix.
        _fetchImpl = () => Promise.reject(new Error('fail'));
        let rendered = false;
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => { rendered = true; } });
        await flushAsync();
        assert.equal(rendered, true);
    });

    test('setInitialFetchInProgress(false) called in finally on failure', async () => {
        _fetchImpl = () => Promise.reject(new Error('fail'));
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        await flushAsync();
        assert.ok(_progressHistory.includes(false));
    });

    test('calendar-fetching class removed in finally on failure', async () => {
        _fetchImpl = () => Promise.reject(new Error('fail'));
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        await flushAsync();
        assert.ok(!_calGrid._classes.has('calendar-fetching'));
    });

    test('releases the 3 pre-claimed months on failure so they can be re-fetched later', async () => {
        _fetchImpl = () => Promise.reject(new Error('fail'));
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        await flushAsync();
        // The same three month keys added up-front must be cleared, or ensureOverridesCached would
        // short-circuit them forever (no retry chip exists in team-view/first-run).
        assert.deepEqual(new Set(_clearMonthsHistory), new Set(_addMonthsHistory[0]));
        assert.equal(_clearMonthsHistory.length, 3);
    });
});

// ── A REFUSAL IS HANDED TO THE ACCESS LAYER; A NETWORK FAULT IS NOT (test audit, 7 Nov 2026) ─────
//
// Both `onAccessLost && isAccessFailure` branches — the boot read's and the retry's — could be
// switched off with every Node suite green: the only test passing `onAccessLost` was the
// earlier-grant case, which is meant NOT to call it. A session that expires at boot then got
// "Couldn't update — try again", and every tap was refused again: the loop the member cannot win.
// Each direction is pinned on each path, because dropping the classifier (re-locking on ANY
// failure) is the same mistake the other way round — a PIN demanded from somebody whose signal
// dropped.
describe('a refused read re-locks; a failed one offers the retry', () => {
    const DENIED  = () => Object.assign(new Error('denied'), { code: 'permission-denied' });
    const OFFLINE = () => Object.assign(new Error('offline'), { code: 'unavailable' });

    test('a boot read REFUSED for access hands over to the access layer, with no retry chip', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => Promise.reject(DENIED());
        let lost = 0;
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {}, onAccessLost: () => { lost++; } });
        await flushAsync();
        assert.equal(lost, 1, 'a refused boot read must re-open the unlock card');
        assert.equal(getSyncChip(), null, 'no "try again" beside the unlock card — it could never win');
        assert.equal(_clearMonthsHistory.length, 3, 'the three months are still released for the next grant');
    });

    test('a refused boot read records NOTHING against the months — a lock is not a failed month (cal-data-6)', async (t) => {
        // It used to record `error` before asking whether the refusal was about access, and the
        // record outlived the lock: the next grant's first render was "Couldn't check this month"
        // while its own read was still in flight.
        t.mock.timers.enable({ apis: ['setTimeout'] });
        resetKnowledge();
        _fetchImpl = () => Promise.reject(DENIED());
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {}, onAccessLost: () => {} });
        await flushAsync();
        const monthNow = (d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)(new Date());
        assert.equal(knowledgeOf(monthNow), 'unknown', 'the refusal was recorded as a failed month');
    });

    test('a boot read that FAILED for the network keeps the retry, and does not re-lock', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => Promise.reject(OFFLINE());
        let lost = 0;
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {}, onAccessLost: () => { lost++; } });
        await flushAsync();
        assert.equal(lost, 0, 'a network failure was treated as lost access');
        assert.ok(getSyncChip()?._classes.has('sync-chip-error'), 'the retry chip is the recovery for a network failure');
    });

    test('a RETRY refused for access hands over too, and takes the chip away', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => Promise.reject(OFFLINE());
        let lost = 0;
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {}, onAccessLost: () => { lost++; } });
        await flushAsync();
        const chip = getSyncChip();
        assert.ok(chip?._classes.has('sync-chip-error'), 'guard: the boot failure must offer the retry');

        _fetchImpl = () => Promise.reject(DENIED());   // the session expired while the chip was up
        chip._fire('click');
        await flushAsync();
        assert.equal(lost, 1, 'a refused retry must re-open the unlock card');
        assert.equal(chip._removed, true, 'the retry chip must go — another tap would be refused again');
    });

    test('a RETRY that failed for the network keeps the chip, and does not re-lock', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => Promise.reject(OFFLINE());
        let lost = 0;
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {}, onAccessLost: () => { lost++; } });
        await flushAsync();
        const chip = getSyncChip();
        chip._fire('click');
        await flushAsync();
        assert.equal(lost, 0, 'a network failure on the retry was treated as lost access');
        assert.notEqual(chip._removed, true, 'the chip is still the way to try again');
        assert.equal(chip.textContent, "⚠ Couldn’t update — try again");
    });

    // cal-data-4 (10 Nov 2026). A phone opened in a signal gap kept the saved copy and "Couldn't
    // update" after the signal came back: the failure released the three months unread, so coming
    // back to the page found nothing to hand back. calendar-overrides.js decides which of them hold a
    // copy (only those are owed); this pins that the first load asks.
    test('a boot read that FAILED for the network owes its three months a re-check on return', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => Promise.reject(OFFLINE());
        initInitialFetch({ isTeamViewMode: () => true, renderCalendar: () => {}, renderTeamView: () => {}, onAccessLost: () => {} });
        await flushAsync();
        assert.deepEqual(_owedHistory, [_addMonthsHistory[0]], 'the months a failed first load leaves on screen were never asked for again');
    });

    test('…and so does its retry; a REFUSED read owes nothing — the unlock card is the recovery', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => Promise.reject(OFFLINE());
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {}, onAccessLost: () => {} });
        await flushAsync();
        _fetchImpl = () => Promise.reject(OFFLINE());
        getSyncChip()._fire('click');
        await flushAsync();
        assert.equal(_owedHistory.length, 2, 'the failed retry left the same months owed');
        _fetchImpl = () => Promise.reject(DENIED());
        getSyncChip()._fire('click');
        await flushAsync();
        assert.equal(_owedHistory.length, 2, 'a refusal owed a re-check to a Calendar that has just locked');
    });
});

// ── Sync-chip state machine (timer-driven) ────────────────────────────────────

describe('sync-chip state machine', () => {
    test('loading chip appears after 800ms when fetch is still pending', (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => new Promise(() => {});
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });

        assert.equal(getSyncChip(), null, 'no chip before 800ms');
        t.mock.timers.tick(800);
        const chip = getSyncChip();
        assert.ok(chip, 'chip should appear after 800ms');
        assert.equal(chip.textContent, '↻ Updating shifts…');
        assert.equal(chip.disabled, true);
    });

    test('calendar-fetching class added to calGrid at 800ms', (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => new Promise(() => {});
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        t.mock.timers.tick(800);
        assert.ok(_calGrid._classes.has('calendar-fetching'));
    });

    test('timeout at 10s changes chip to error state with retry button enabled', (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => new Promise(() => {});
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        t.mock.timers.tick(800);   // loading chip created
        t.mock.timers.tick(9200);  // 10s total → timeout fires

        const chip = getSyncChip();
        assert.ok(chip, 'chip should still exist after timeout');
        assert.ok(chip._classes.has('sync-chip-error'));
        assert.equal(chip.textContent, "⚠ Couldn’t update — try again");
        assert.equal(chip.disabled, false);
    });

    test('timeout removes calendar-fetching class', (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => new Promise(() => {});
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        t.mock.timers.tick(800);
        assert.ok(_calGrid._classes.has('calendar-fetching'), 'class added at 800ms');
        t.mock.timers.tick(9200);
        assert.ok(!_calGrid._classes.has('calendar-fetching'), 'class removed at 10s');
    });

    test('loading chip removed when fetch resolves after it was shown', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });

        // Every read held: the boot asks for today's month, then the two either side once it lands.
        /** @type {((v?: any) => void)[]} */ const pending = [];
        _fetchImpl = () => new Promise(res => { pending.push(res); });

        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        // Let phase 1 (cache paint) + authReady settle so the SERVER fetch is actually in flight and
        // `resolveIt` is assigned — since v19.01 the authoritative read starts a few microtasks after
        // init, not synchronously (AUTH_AND_SESSIONS.md → "The two-phase load (E1)").
        await flushAsync();
        t.mock.timers.tick(800);

        const chip = getSyncChip();
        assert.ok(chip, 'chip should be present before resolve');

        while (pending.length) { pending.splice(0).forEach(release => release()); await flushAsync(); }

        assert.equal(chip._removed, true, 'chip should be removed after successful fetch');
    });
});

// ── Retry ─────────────────────────────────────────────────────────────────────

describe('retry', () => {
    test('retry chip text changes to "Retrying…" immediately before await', (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => new Promise(() => {});
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        t.mock.timers.tick(800);
        t.mock.timers.tick(9200);

        const chip = getSyncChip();
        _fetchImpl = () => new Promise(() => {});  // retry also hangs
        chip._fire('click');
        // doRetry runs synchronously until first await — text changes before await
        assert.equal(chip.textContent, '↻ Retrying…');
    });

    test('retry calls addFetchedMonths again to re-register the month range', (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => new Promise(() => {});
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        t.mock.timers.tick(800);
        t.mock.timers.tick(9200);

        const countBefore = _addMonthsHistory.length;
        _fetchImpl = () => new Promise(() => {});
        getSyncChip()._fire('click');
        assert.equal(_addMonthsHistory.length, countBefore + 1);
    });

    test('retry success: chip removed and renderCalendar called', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => new Promise(() => {});
        let rendered = false;
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => { rendered = true; } });
        t.mock.timers.tick(800);
        t.mock.timers.tick(9200);

        const chip = getSyncChip();
        assert.ok(chip?._classes.has('sync-chip-error'));

        _fetchImpl = () => Promise.resolve();
        chip._fire('click');
        await flushAsync();

        assert.equal(chip._removed, true, 'chip should be removed on retry success');
        assert.equal(rendered, true, 'renderCalendar should be called on retry success');
    });

    test('retry failure: chip stays in error state with retry enabled', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => new Promise(() => {});
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        t.mock.timers.tick(800);
        t.mock.timers.tick(9200);

        const chip = getSyncChip();
        _fetchImpl = () => Promise.reject(new Error('retry also failed'));
        chip._fire('click');
        await flushAsync();

        assert.ok(chip._classes.has('sync-chip-error'));
        assert.equal(chip.textContent, "⚠ Couldn’t update — try again");
        assert.equal(chip.disabled, false);
    });

    // Regression: v13.97 — the original slow request could reject AFTER a retry
    // had already succeeded, overwriting the success state with an error chip.
    test('original request rejection after retry success does not recreate error chip', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });

        let resolveOrig, rejectOrig;
        _fetchImpl = () => new Promise((res, rej) => { resolveOrig = res; rejectOrig = rej; });

        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        // Let phase 1 (cache paint) + authReady settle so the SERVER fetch is actually in flight and
        // `rejectOrig` is assigned — since v19.01 the authoritative read starts a few microtasks after
        // init, not synchronously (AUTH_AND_SESSIONS.md → "The two-phase load (E1)").
        await flushAsync();
        t.mock.timers.tick(800);
        t.mock.timers.tick(9200);

        // Retry is now shown. Make the retry succeed.
        const chip = getSyncChip();
        _fetchImpl = () => Promise.resolve();
        chip._fire('click');
        await flushAsync(5); // retry awaits authReady then resolves → chip removed

        assert.equal(chip._removed, true, 'chip should be removed after retry succeeds');

        // Now the original slow request finally rejects — must NOT recreate the error chip.
        rejectOrig(new Error('belated original failure'));
        await flushAsync();

        // Any new chip created would have been appended to _header._children.
        // The original chip was removed (._removed=true); no new chip should have been added.
        const visibleChips = _header._children.filter(c => c._classes.has('sync-chip') && !c._removed);
        assert.equal(visibleChips.length, 0, 'no visible error chip should appear after belated original rejection');
    });

    // THE THREE CHECKS THE TEST ABOVE CAN NO LONGER SEE (10 Nov 2026, Calendar step 1). Since cal-data-5
    // a month known current withdraws the error chip by itself, so after a SUCCESSFUL retry "no chip"
    // holds with or without the check that a newer attempt has begun. Deleting it, or either check of
    // `_dataLoaded`, left every test green (scripts/mutate.mjs). These catch what the withdrawal hides:
    // the retry's own chip replaced, and three loaded months released and re-read for nothing.
    test('an ORIGINAL that fails while a retry is still RUNNING leaves the retry alone', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        /** @type {(e: any) => void} */ let rejectOrig = () => {};
        _fetchImpl = () => new Promise((_, rej) => { rejectOrig = rej; });
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        await flushAsync();
        t.mock.timers.tick(10000);
        const chip = getSyncChip();
        _fetchImpl = () => new Promise(() => {});   // the retry is still out
        chip._fire('click');
        await flushAsync(5);
        const releasedBefore = _clearMonthsHistory.length, owedBefore = _owedHistory.length;
        rejectOrig(new Error('belated original failure'));
        await flushAsync();
        assert.equal(chip.textContent, '↻ Retrying…', 'the original\'s failure took the chip from the retry that owns it');
        assert.equal(_clearMonthsHistory.length, releasedBefore, 'and released the months the retry has claimed');
        assert.equal(_owedHistory.length, owedBefore);
    });

    test('a retry that fails AFTER the original has landed releases nothing and owes nothing', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        /** @type {(v?: any) => void} */ let resolveOrig = () => {};
        _fetchImpl = () => new Promise(r => { resolveOrig = r; });
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        await flushAsync();
        t.mock.timers.tick(10000);
        /** @type {(e: any) => void} */ let failRetry = () => {};
        _fetchImpl = () => new Promise((_, rej) => { failRetry = rej; });
        getSyncChip()._fire('click');
        await flushAsync(5);
        resolveOrig();                       // the slow original lands after all
        await flushAsync(5);
        const releasedBefore = _clearMonthsHistory.length, owedBefore = _owedHistory.length;
        failRetry(new Error('offline'));
        await flushAsync(5);
        assert.equal(_clearMonthsHistory.length, releasedBefore, 'loaded months released, to be read again for nothing');
        assert.equal(_owedHistory.length, owedBefore);
        assert.equal(knowledgeOf((d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)(new Date())), 'authoritative');
    });

    test('the retry\'s time limit after the original has landed says nothing', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        /** @type {(v?: any) => void} */ let resolveOrig = () => {};
        _fetchImpl = () => new Promise(r => { resolveOrig = r; });
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        await flushAsync();
        t.mock.timers.tick(10000);
        // The retry never answers; the original's later reads (the months either side of today's) do.
        let retryAsked = false;
        _fetchImpl = () => { if (!retryAsked) { retryAsked = true; return new Promise(() => {}); } return Promise.resolve(); };
        getSyncChip()._fire('click');
        await flushAsync(5);
        resolveOrig();
        await flushAsync(5);
        const releasedBefore = _clearMonthsHistory.length, owedBefore = _owedHistory.length;
        t.mock.timers.tick(10000);
        assert.equal(_clearMonthsHistory.length, releasedBefore, 'the limit released months that had loaded');
        assert.equal(_owedHistory.length, owedBefore);
        assert.equal(_header._children.filter(c => c._classes.has('sync-chip') && !c._removed).length, 0);
    });

    // A TIME LIMIT ON "Retrying…" (owner, 10 Nov 2026). The read was never bounded, so one that never
    // answered left the chip disabled on "Retrying…" for the rest of the visit, with no way to ask again.
    test('a retry that never answers hands the control back after 10s, as a failed one does', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => new Promise(() => {});
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        await flushAsync();
        t.mock.timers.tick(800);
        t.mock.timers.tick(9200);
        const chip = getSyncChip();
        assert.ok(chip?._classes.has('sync-chip-error'), 'premise: the first load failed and offers the retry');

        let reads = 0;
        _fetchImpl = () => { reads++; return new Promise(() => {}); };   // the retry hangs too
        chip._fire('click');
        await flushAsync(5);
        assert.equal(chip.textContent, '↻ Retrying…');
        assert.equal(chip.disabled, true);
        const releasedBefore = _clearMonthsHistory.length;
        const owedBefore = _owedHistory.length;

        t.mock.timers.tick(9999);
        assert.equal(chip.textContent, '↻ Retrying…', 'the limit fired early');
        t.mock.timers.tick(1);
        assert.equal(chip.textContent, "⚠ Couldn’t update — try again", 'still "Retrying…" after the limit');
        assert.equal(chip.disabled, false, 'the control did not come back');
        assert.ok(chip._classes.has('sync-chip-error'));
        assert.equal(_clearMonthsHistory.length - releasedBefore, 3, 'the re-claimed months were not released');
        assert.equal(_owedHistory.length - owedBefore, 1, 'the months are not owed a re-check');

        // …and pressing it again asks again.
        chip._fire('click');
        await flushAsync(5);
        assert.equal(reads, 2, 'the returned control does not issue a read');
    });

    test('a retry answered after its limit still lands, and clears the chip', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => new Promise(() => {});
        let rendered = 0;
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => { rendered++; } });
        await flushAsync();
        t.mock.timers.tick(10000);
        const chip = getSyncChip();
        /** @type {(v?: any) => void} */ let answer = () => {};
        _fetchImpl = () => new Promise(r => { answer = r; });
        chip._fire('click');
        await flushAsync(5);
        t.mock.timers.tick(10000);
        assert.equal(chip.textContent, "⚠ Couldn’t update — try again", 'premise: the limit has passed');
        const before = rendered;
        answer();
        await flushAsync(5);
        assert.equal(chip._removed, true, 'a late answer is still an answer: the chip goes');
        assert.ok(rendered > before, 'and the month is drawn from it');
    });

    test('a retry answered in time leaves no limit behind to say it failed', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => new Promise(() => {});
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        await flushAsync();
        t.mock.timers.tick(10000);
        const chip = getSyncChip();
        _fetchImpl = () => Promise.resolve();
        chip._fire('click');
        await flushAsync(5);
        assert.equal(chip._removed, true, 'premise: the retry succeeded');
        t.mock.timers.tick(20000);
        assert.equal(_header._children.filter(c => c._classes.has('sync-chip') && !c._removed).length, 0,
            'the limit fired after a success and put "Couldn\'t update" back');
    });

    test('a retry that FAILS in time is reported once — the limit does not report it a second time', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => new Promise(() => {});
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        await flushAsync();
        t.mock.timers.tick(10000);
        const chip = getSyncChip();
        _fetchImpl = () => Promise.reject(new Error('the retry fails at once'));
        chip._fire('click');
        await flushAsync(5);
        assert.equal(chip.textContent, "⚠ Couldn’t update — try again", 'premise: the failure was reported');
        const released = _clearMonthsHistory.length;
        const owed = _owedHistory.length;
        t.mock.timers.tick(20000);
        assert.equal(_clearMonthsHistory.length, released, 'the limit released the months a second time');
        assert.equal(_owedHistory.length, owed, 'the limit owed the months a second re-check');
    });

    test('a RETRY whose answer outlived its grant stands down too — no chip left saying it failed', async (t) => {
        // The first load fails (chip), the chip is pressed, and access goes while the retry is out.
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => Promise.reject(new Error('the first load fails'));
        let lost = 0;
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {}, onAccessLost: () => { lost++; } });
        await flushAsync();
        const chip = getSyncChip();
        assert.ok(chip?._classes.has('sync-chip-error'), 'premise: the retry chip is up');
        const clearedBefore = _clearMonthsHistory.length;

        _fetchImpl = () => Promise.reject(Object.assign(new Error('outlived its grant'), { code: READ_SUPERSEDED }));
        chip._fire('click');
        _hasAccess = false;
        await flushAsync(5);
        assert.equal(chip._removed, true, 'the chip must not stay on "Retrying…", nor go back to "Couldn\'t update"');
        // (The fake DOM flags a removed node rather than unlinking it, so count what is still showing.)
        assert.equal(_header._children.filter(c => c._classes.has('sync-chip') && !c._removed).length, 0, 'and no new one takes its place');
        assert.equal(_clearMonthsHistory.length, clearedBefore, 'a discarded answer releases no claims');
        assert.equal(lost, 0);
    });
});

// ── THE READ TICKET: an outcome after access went stands down on every path (10 Nov 2026) ───────
// A read that SUCCEEDED after access had gone was already refused (`READ_SUPERSEDED`, v25.63), and a
// failure from an EARLIER grant stood down. But a FAILURE after a lock (nobody yet back in, so the
// same grant), and either time limit, was still reported: a failed month and "Couldn't update",
// recorded against the locked Calendar and drawn first by the next grant. And the retry's limit left
// "Retrying…" up for a grant nothing was retrying for. Every test here failed on the code before
// `standing`.
describe('the read ticket: an outcome after access went stands down on every path', () => {
    const OFFLINE = () => Object.assign(new Error('offline'), { code: 'unavailable' });
    const monthNow = () => (d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)(new Date());
    // The lock as `setCalendarAccess(false)` performs it: the gate shuts and what each month was known
    // to be is forgotten. This harness has no real gate, so both halves are done here.
    const lock = () => { _hasAccess = false; resetKnowledge(); };
    const visibleChips = () => _header._children.filter(c => c._classes.has('sync-chip') && !c._removed);

    test('the boot read FAILS after a lock: nothing recorded, no chip, nothing drawn, the flag down', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        /** @type {(e: any) => void} */ let fail = () => {};
        _fetchImpl = () => new Promise((_, rej) => { fail = rej; });
        let renders = 0, lost = 0;
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => { renders++; }, onAccessLost: () => { lost++; } });
        await flushAsync();
        lock();
        fail(OFFLINE());
        await flushAsync();
        assert.equal(visibleChips().length, 0, '"Couldn\'t update" on a locked Calendar is the first thing the next grant shows');
        assert.equal(knowledgeOf(monthNow()), 'unknown', 'a failed month was recorded against the locked Calendar');
        assert.deepEqual(_clearMonthsHistory, [], 'no claim is released: the next grant starts its own');
        assert.deepEqual(_owedHistory, [], 'nor any re-check owed');
        assert.equal(renders, 0, 'a locked Calendar has nothing to draw');
        assert.equal(lost, 0, 'the lock was somebody else\'s to report');
        assert.equal(_progressHistory.at(-1), false, 'the first load is over all the same');
    });

    test('a RETRY that fails after a lock takes its chip away and records nothing', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => Promise.reject(OFFLINE());
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {}, onAccessLost: () => {} });
        await flushAsync();
        const chip = getSyncChip();
        assert.ok(chip?._classes.has('sync-chip-error'), 'premise: the retry chip is up');
        /** @type {(e: any) => void} */ let fail = () => {};
        _fetchImpl = () => new Promise((_, rej) => { fail = rej; });
        chip._fire('click');
        await flushAsync(5);
        const releasedBefore = _clearMonthsHistory.length, owedBefore = _owedHistory.length;
        lock();
        fail(OFFLINE());
        await flushAsync(5);
        assert.equal(chip._removed, true, 'not left on "Retrying…", nor put back to "Couldn\'t update"');
        assert.equal(visibleChips().length, 0, 'and no new one takes its place');
        assert.equal(knowledgeOf(monthNow()), 'unknown', 'a failed month was recorded against the locked Calendar');
        assert.equal(_clearMonthsHistory.length, releasedBefore, 'no claim released');
        assert.equal(_owedHistory.length, owedBefore, 'no re-check owed');
    });

    test('the retry\'s time limit after a lock stands down: no "Still couldn\'t update", nothing recorded', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => Promise.reject(OFFLINE());
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {}, onAccessLost: () => {} });
        await flushAsync();
        const chip = getSyncChip();
        _fetchImpl = () => new Promise(() => {});   // the retry never answers
        chip._fire('click');
        await flushAsync(5);
        assert.equal(chip.textContent, '↻ Retrying…', 'premise');
        const releasedBefore = _clearMonthsHistory.length, owedBefore = _owedHistory.length;
        lock();
        t.mock.timers.tick(10000);
        assert.equal(chip._removed, true, 'the limit reported a failure to a locked Calendar');
        assert.equal(visibleChips().length, 0);
        assert.equal(knowledgeOf(monthNow()), 'unknown', 'a failed month was recorded against the locked Calendar');
        assert.equal(_clearMonthsHistory.length, releasedBefore, 'no claim released');
        assert.equal(_owedHistory.length, owedBefore, 'no re-check owed');
    });

    test('the retry\'s time limit after a NEW grant takes "Retrying…" away and hands the months over', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => Promise.reject(OFFLINE());
        /** @type {boolean[]} */ const flagAtRender = [];
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => { flagAtRender.push(_fakeFetchInProgress); }, onAccessLost: () => {} });
        await flushAsync();
        const chip = getSyncChip();
        _fetchImpl = () => new Promise(() => {});
        chip._fire('click');
        await flushAsync(5);
        _grantGen = 1;                       // locked and unlocked again while the retry was out
        flagAtRender.length = 0;
        t.mock.timers.tick(10000);
        assert.equal(chip._removed, true, '"Retrying…" stayed up for a grant nothing was retrying for');
        assert.equal(visibleChips().length, 0);
        assert.deepEqual(flagAtRender, [false], 'the grant now holding the Calendar is drawn, with the first-load flag already down');
    });

    test('the first load\'s 10s limit after a lock: no "Couldn\'t update", nothing recorded or drawn, the flag down', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => new Promise(() => {});   // the boot read never answers
        let renders = 0;
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => { renders++; }, onAccessLost: () => {} });
        await flushAsync();
        t.mock.timers.tick(800);
        assert.equal(visibleChips().length, 1, 'premise: "Updating shifts…"');
        lock();
        _progressHistory = [];
        t.mock.timers.tick(9200);
        assert.equal(visibleChips().length, 0, 'a chip on a locked Calendar offers a recovery that cannot work');
        assert.equal(knowledgeOf(monthNow()), 'unknown', 'a failed month was recorded against the locked Calendar');
        assert.equal(renders, 0, 'a locked Calendar has nothing to draw');
        assert.deepEqual(_progressHistory, [false], 'the months are no longer the first load\'s: the next grant reads them');
        assert.ok(!_calGrid._classes.has('calendar-fetching'));
    });

    test('…and after a NEW grant it hands the months over: the flag down, then the grid drawn', async (t) => {
        // The re-unlock's own repaint ran while the first load was still out, and the month grid does
        // not read while it is in progress: with no hand-over the Calendar waited on "Checking this
        // month" for a read that might never answer.
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => new Promise(() => {});
        /** @type {boolean[]} */ const flagAtRender = [];
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => { flagAtRender.push(_fakeFetchInProgress); }, onAccessLost: () => {} });
        await flushAsync();
        t.mock.timers.tick(800);
        _grantGen = 1;
        t.mock.timers.tick(9200);
        assert.equal(visibleChips().length, 0, 'no "Couldn\'t update" for the grant before');
        assert.equal(knowledgeOf(monthNow()), 'unknown', 'nor a failed month');
        assert.deepEqual(flagAtRender, [false], 'one render, with the first-load flag already down');
    });

    test('the cache\'s early paint is not drawn once the access the load began under has gone', async (t) => {
        // The cache read asks the ticket as it lands; this is the first load asking again before it
        // draws, as everything else it does now asks.
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => new Promise(() => {});
        _cacheFetchImpl = () => { lock(); return Promise.resolve(true); };
        let renders = 0;
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => { renders++; }, onAccessLost: () => {} });
        await flushAsync(6);
        assert.equal(renders, 0, 'a locked Calendar was drawn from the cache');
    });
});

// ── visibilitychange ──────────────────────────────────────────────────────────
// _initialFetchInProgress is a static snapshot in the mock binding — only handler
// registration and the "does not fire when hidden" guard are testable here.

describe('visibilitychange', () => {
    test('visibilitychange handler registered on document', (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });   // the read never settles — see Helpers
        _fetchImpl = () => new Promise(() => {});
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        assert.ok((_docListeners['visibilitychange']?.length ?? 0) > 0);
    });

    test('handler does not call renderCalendar when document.hidden is true', (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => new Promise(() => {});
        let rendered = false;
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => { rendered = true; } });
        global.document.hidden = true;
        _docListeners['visibilitychange']?.[0]?.();
        assert.equal(rendered, false);
    });

    // INVARIANT 18 HOLDS FOR TEAM VIEW TOO (whole-app review, Oct 2026). Returning to the page
    // released the stale months and then repainted Team View FROM CACHE, so nothing asked for them
    // again and a station PC left on Team View showed hours-old leave as current. The return must
    // take the path that re-reads.
    test('in Team View, months released on return are RE-READ, not merely repainted', (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => new Promise(() => {});
        _releaseImpl = () => ['2026-10'];
        let repaints = 0, refetches = 0;
        initInitialFetch({
            isTeamViewMode: () => true, renderCalendar: () => {},
            renderTeamView: () => { repaints++; }, refetchTeamView: () => { refetches++; },
        });
        global.document.hidden = false;
        const listeners = _docListeners['visibilitychange'];
        listeners?.[listeners.length - 1]?.();
        _releaseImpl = () => [];
        assert.equal(refetches, 1, 'the released months were never asked for again');
        assert.equal(repaints, 0, 'a cache repaint is not a re-read');
    });

    // cal-data-8 (10 Nov 2026). A page that is never hidden never comes BACK into view, so it went on
    // showing what each month held when first read, as current, for as long as it stayed open.
    test('a page that STAYS in view runs the same check every ten minutes', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
        let renders = 0, refetches = 0;
        let teamView = false;
        initInitialFetch({ isTeamViewMode: () => teamView, renderCalendar: () => { renders++; },
            renderTeamView: () => {}, refetchTeamView: () => { refetches++; } });
        await flushAsync();
        const settled = renders;
        _releaseImpl = () => ['2026-10'];
        global.document.hidden = false;
        t.mock.timers.tick(10 * 60_000);
        assert.equal(renders, settled + 1, 'ten minutes in view and nothing was asked for again');
        teamView = true;
        t.mock.timers.tick(10 * 60_000);
        assert.equal(refetches, 1, 'and Team View re-READS, as it does on a return');
    });

    // THE ORDER THIS COULD BREAK: the Calendar is read at 09:00; the member taps 📝 Admin, changes
    // tomorrow's shift, and presses Back at 09:03. The page comes back from the back/forward cache with
    // every month three minutes old, and its in-memory copy cannot see a write made on Admin — so, held
    // to the ten-minute rule, it drew the old shift as "As rostered" until 09:10. A restore releases
    // every settled month, whatever its age; coming back into view keeps the ten-minute rule.
    test('a back/forward-cache restore releases EVERY settled month, however fresh — a Back from Admin', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
        /** @type {Record<string, Function[]>} */
        const winListeners = {};
        /** @type {any} */ (global).addEventListener = (/** @type {string} */ evt, /** @type {Function} */ fn) => { (winListeners[evt] ??= []).push(fn); };
        try {
            let renders = 0;
            initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => { renders++; } });
            await flushAsync();
            const settled = renders;
            /** @type {number[]} */
            const asked = [];
            // The real rule's answer for a month read three minutes ago: released only by an age limit under three minutes.
            _releaseImpl = (/** @type {number} */ maxAge) => { asked.push(maxAge); return maxAge < 3 * 60_000 ? ['2026-10'] : []; };
            winListeners.pageshow.forEach(fn => fn({ persisted: false }));
            assert.deepEqual(asked, [], 'an ordinary load\'s pageshow released something');
            winListeners.pageshow.forEach(fn => fn({ persisted: true }));
            assert.deepEqual(asked, [0], 'the restore released only months older than ten minutes');
            assert.equal(renders, settled + 1, 'the restore\'s released months were never asked for again');
            global.document.hidden = false;
            _docListeners['visibilitychange'].at(-1)?.();
            assert.deepEqual(asked, [0, 10 * 60_000], 'coming back into view no longer keeps the ten-minute rule');
            assert.equal(renders, settled + 1, 'a three-minute-old month was re-read on an ordinary return');
        } finally {
            delete (/** @type {any} */ (global)).addEventListener;
            _releaseImpl = () => [];
        }
    });

    // A RETURN IS NOT A FIRST LOAD (data audit T7, 16 Dec 2026). The page wires `renderCalendar` to its
    // first-load repaint, which also times the ready metric, so every ten-minute re-check and every return to
    // the page was logged as a first load. They go through `repaint`, the page's background repaint.
    test('a return, the ten-minute check and a Back restore repaint through `repaint`, never the first load\'s callback', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
        /** @type {Record<string, Function[]>} */
        const winListeners = {};
        /** @type {any} */ (global).addEventListener = (/** @type {string} */ evt, /** @type {Function} */ fn) => { (winListeners[evt] ??= []).push(fn); };
        try {
            let firstLoad = 0, background = 0;
            initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => { firstLoad++; }, repaint: () => { background++; } });
            await flushAsync();
            const settled = firstLoad;
            _releaseImpl = () => ['2026-10'];
            global.document.hidden = false;
            _docListeners['visibilitychange'].at(-1)?.();
            winListeners.pageshow.forEach(fn => fn({ persisted: true }));
            t.mock.timers.tick(10 * 60_000);
            assert.equal(background, 3, 'each of the three repainted the page');
            assert.equal(firstLoad, settled, 'a return was drawn as a first load');
        } finally {
            delete (/** @type {any} */ (global)).addEventListener;
            _releaseImpl = () => [];
        }
    });

    test('…but not while hidden, nor on a Calendar that has lost its access', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
        let renders = 0;
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => { renders++; } });
        await flushAsync();
        const settled = renders;
        _releaseImpl = () => ['2026-10'];
        global.document.hidden = true;
        t.mock.timers.tick(10 * 60_000);
        assert.equal(renders, settled, 'a hidden page is checked when it comes back, not on the clock');
        global.document.hidden = false; _hasAccess = false;
        t.mock.timers.tick(10 * 60_000);
        assert.equal(renders, settled, 'a locked Calendar has nothing to draw and must not read');
    });

    // …NOR ON A RETURN TO A LOCKED CALENDAR (4 Dec 2026). The ten-minute interval asked for access, the
    // return to view and a back/forward restore did not: past ten minutes locked, or Back from another page, the page
    // redrew "Checking this month" into the hidden grid behind the lock card, and wrote the title and month.
    test('…nor when a locked Calendar comes back into view, or back from another page', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
        /** @type {Record<string, Function[]>} */
        const winListeners = {};
        /** @type {any} */ (global).addEventListener = (/** @type {string} */ evt, /** @type {Function} */ fn) => { (winListeners[evt] ??= []).push(fn); };
        try {
            let renders = 0;
            initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => { renders++; } });
            await flushAsync();
            const settled = renders;
            _releaseImpl = () => ['2026-10'];
            _hasAccess = false;
            global.document.hidden = false;
            _docListeners['visibilitychange'].at(-1)?.();
            winListeners.pageshow.forEach(fn => fn({ persisted: true }));
            assert.equal(renders, settled, 'a locked Calendar drew behind its card');
        } finally {
            delete (/** @type {any} */ (global)).addEventListener;
            _releaseImpl = () => [];
        }
    });
});

// ── E1: the render path must never be gated on auth (AUTH_AND_SESSIONS.md → "The two-phase load (E1)") ───────
//
// THE INVARIANT THIS FILE EXISTS TO PIN. Track E will require a session to READ overrides. The
// tempting implementation — await the auth promise, then fetch — puts a live signInAnonymously
// round-trip in front of data the device already has in its Firestore cache, so a returning phone on
// flaky signal waits on the network to see a roster it could paint instantly. That breaks the app's
// central promise ("offline first — Firestore is an enhancement") on its primary surface, and it does
// so invisibly: no unit test would notice, and e2e/offline.spec.js is opt-in AND stubs Firebase at
// the network layer, so it can observe neither.
//
// So: phase 1 (local cache) must go out and paint with auth UNRESOLVED. Phase 2 (the authoritative
// server read) is the only part allowed to wait.

describe('E1 — auth must not gate the cache paint', () => {
    test('the cache read still paints when authReady never resolves', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });   // phase 2 waits out a hung sign-in — see Helpers
        let cacheCalled = false;
        let serverCalled = false;
        _cacheFetchImpl = () => { cacheCalled = true; return Promise.resolve(true); };
        _fetchImpl      = () => { serverCalled = true; return Promise.resolve(); };
        const renderCalendar = mock.fn();

        initInitialFetch({
            isTeamViewMode: () => false,
            renderCalendar,
            authReady: new Promise(() => {}),   // never resolves — a hung sign-in
        });
        await flushAsync(6);

        assert.equal(cacheCalled, true, 'phase 1 must not wait for auth');
        assert.equal(renderCalendar.mock.callCount() >= 1, true,
            'the cached roster must be painted even though auth never arrived');
        assert.equal(serverCalled, false, 'phase 2 correctly still waiting on auth');
    });

    // PER MONTH (whole-app review, Oct 2026): the cache read names the months it held rows for,
    // and only those may be drawn as known. One cached month used to mark the whole window.
    test('phase 1 marks as cached only the months the cache held rows for', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        resetKnowledge();
        const key = (/** @type {Date} */ d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        const now = new Date();
        const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        const next = new Date(now.getFullYear(), now.getMonth() + 1, 1);
        _cacheFetchImpl = (/** @type {any} */ _s, /** @type {any} */ _e, /** @type {string[]} */ months) => {
            months?.push(key(now));
            return Promise.resolve(true);
        };
        _fetchImpl = () => new Promise(() => {});
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {}, authReady: new Promise(() => {}) });
        await flushAsync(6);
        assert.equal(knowledgeOf(key(now)), 'cached');
        assert.equal(knowledgeOf(key(prev)), 'unknown', 'a month this device never loaded was marked known');
        assert.equal(knowledgeOf(key(next)), 'unknown');
        resetKnowledge();
    });

    test('an empty cache paints nothing (no spurious render) but still does not block', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _cacheFetchImpl = () => Promise.resolve(false);   // first visit / evicted IndexedDB
        const renderCalendar = mock.fn();

        initInitialFetch({
            isTeamViewMode: () => false,
            renderCalendar,
            authReady: new Promise(() => {}),
        });
        await flushAsync(6);

        assert.equal(renderCalendar.mock.callCount(), 0,
            'nothing cached → nothing to paint; the server phase owns the first render');
    });

    // v19.07 — the regression check on v19.01 found this. doRetry awaited authReady PLAINLY, so a
    // hung sign-in stranded the chip on "Retrying…", disabled, with no handler: a dead end worse
    // than the failure it was recovering from. The retry chip only appears after the 10s timeout,
    // so auth has already had 10s+ to settle by the time anyone can tap it.
    test('a retry still completes when authReady never resolves (no dead-end chip)', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        let serverCalls = 0;
        _fetchImpl = () => { serverCalls++; return new Promise(() => {}); };  // original hangs

        initInitialFetch({
            isTeamViewMode: () => false,
            renderCalendar: () => {},
            authReady: new Promise(() => {}),   // sign-in never settles
        });
        await flushAsync();
        t.mock.timers.tick(800);
        t.mock.timers.tick(9200);               // error chip appears

        const chip = getSyncChip();
        assert.ok(chip, 'the error chip should be present');
        // Phase 2's own auth wait is bounded by SYNC_TIMEOUT_MS, so by now it has already given up
        // waiting and attempted its read (v19.08 — that bound is what stops the fetch state leaking).
        // Measure the RETRY specifically rather than a total, so this test tracks the retry path only.
        const before = serverCalls;
        _fetchImpl = () => { serverCalls++; return Promise.resolve(); };   // retry would succeed
        chip._fire('click');
        await flushAsync();
        t.mock.timers.tick(2000);               // the bounded auth wait elapses
        await flushAsync(6);

        assert.equal(serverCalls > before, true,
            'the retry must reach the read even though auth never settled — otherwise the chip is a dead end');
    });

    test('phase 2 runs the authoritative read once auth resolves', async () => {
        let serverCalled = false;
        _cacheFetchImpl = () => Promise.resolve(true);
        _fetchImpl      = () => { serverCalled = true; return Promise.resolve(); };

        initInitialFetch({
            isTeamViewMode: () => false,
            renderCalendar: mock.fn(),
            authReady: Promise.resolve(),
        });
        await flushAsync(8);

        assert.equal(serverCalled, true, 'the server read must still happen — the cache is not the truth');
    });

    // v19.08 — the state leak underneath the v19.07 fix. Phase 2's OWN `await authReady` was still
    // unbounded, so when a sign-in never settled the async IIFE never settled either: neither `catch`
    // nor `finally` ran. `_initialFetchInProgress` stayed true and the three months stayed claimed in
    // `fetchedMonths` for the life of the page, silently disabling every later refresh. The 10s timer
    // painted a retry chip, but only where a `.calendar-header` exists — not first-run, not Team View.
    test('a never-settling authReady must not leak the fetch state past the deadline', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        initInitialFetch({
            isTeamViewMode: () => false,
            renderCalendar: () => {},
            authReady: new Promise(() => {}),   // sign-in never settles
        });
        await flushAsync();

        assert.equal(_progressHistory.includes(false), false,
            'still legitimately in progress before the deadline');

        t.mock.timers.tick(10000);   // SYNC_TIMEOUT_MS — phase 2 gives up waiting and reads anyway
        await flushAsync(8);

        assert.equal(_progressHistory.includes(false), true,
            'the IIFE must ALWAYS settle so `finally` releases the in-progress flag — otherwise the ' +
            'three months stay claimed forever and no later navigation can re-fetch them');
        assert.equal(_calGrid._classes.has('calendar-fetching'), false,
            'and the grid must not be left wearing the fetching state permanently');
    });
});

// ── Recovery where there is NO sync chip (first run · Team View) ──────────────
//
// WHY THIS BLOCK EXISTS. Every chip test above builds a `.calendar-header` and then asserts on the
// chip inside it. But the header does not exist during FIRST RUN or in TEAM VIEW — the module's own
// comments say so twice, and it is the stated reason the failure path releases the pre-claimed
// months at all. So the entire visible recovery mechanism is absent in exactly those two states, and
// the release (`releaseFirstLoadMonths`) is the ONLY thing standing between a failed sync and a session that can never
// re-fetch those months.
//
// That made the most load-bearing line in the module the least tested one: a refactor that moved the
// release inside `if (syncChip)` — a natural-looking tidy-up, since everything around it is chip work
// — would pass every test above while permanently stranding first-run and Team View users on the
// base roster, with no error shown and no way to recover short of a reinstall.

describe('recovery without a sync chip (first run · team view)', () => {
    beforeEach(() => setupDOM({ header: false }));

    test('a failed fetch still releases the three months when no chip can be shown', async () => {
        _fetchImpl = () => Promise.reject(new Error('offline'));
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        await flushAsync(6);

        assert.deepEqual(new Set(_clearMonthsHistory), new Set(_addMonthsHistory[0]),
            'with no chip to tap, releasing the months is the ONLY recovery path — a later render or ' +
            'navigation re-fetches them via ensureOverridesCached');
        assert.equal(_clearMonthsHistory.length, 3);
    });

    test('a failed fetch with no header does not throw, and still clears the fetch state', async () => {
        _fetchImpl = () => Promise.reject(new Error('offline'));
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        await flushAsync(6);

        // If ensureChipAttached()'s null return were dereferenced, the catch would throw before
        // reaching `finally`'s cleanup — an unhandled rejection that leaves the grid mid-fetch.
        assert.equal(_progressHistory.includes(false), true, 'finally must still run');
        assert.equal(_calGrid._classes.has('calendar-fetching'), false);
    });

    test('the 10s timeout with no header leaves no fetching state on the grid', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => new Promise(() => {});
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        await flushAsync();

        t.mock.timers.tick(800);
        assert.equal(_calGrid._classes.has('calendar-fetching'), true,
            'the grid still shows it is fetching even though no chip exists to say so');

        t.mock.timers.tick(9200);
        assert.equal(_calGrid._classes.has('calendar-fetching'), false,
            'at the deadline the grid must stop looking busy — with no chip, this is the only signal ' +
            'these users get that the sync is over');
    });

    test('a failed fetch in TEAM VIEW releases the months AND repaints the team grid', async () => {
        // The repaint half is v20.40 and inverts what this used to assert. Team View has no sync
        // chip, so before the withholding model its whole recovery story was the month release and
        // a silent last-good grid. Now a week whose months are unknown withholds its rows, and only
        // a repaint can replace the wait copy with the failure copy and its "Try again" — so on the
        // chip-less surface the repaint is not cosmetic, it IS the recovery.
        // It must still be the TEAM renderer: repainting the personal calendar over a team view
        // would be the v18.21 stand-down bug from the other direction.
        _fetchImpl = () => Promise.reject(new Error('offline'));
        let teamRendered = false, calRendered = false;
        initInitialFetch({
            isTeamViewMode: () => true,
            renderCalendar: () => { calRendered = true; },
            renderTeamView: () => { teamRendered = true; },
        });
        await flushAsync(6);

        assert.equal(_clearMonthsHistory.length, 3,
            'Team View has no chip either — the release is half of its recovery story');
        assert.equal(teamRendered, true, 'the failure has to reach the screen somehow');
        assert.equal(calRendered,  false, 'and never as the personal calendar');
    });
});

// ── The failed-sync state must outlive the absence of a chip (v19.10) ─────────
//
// The review's P3: "preserve pending sync state independently of the Calendar header DOM, and
// attach the chip the next time a Calendar header is rendered."
//
// v19.08 fixed the CORRUPTION half of that finding — the months and the in-progress flag now
// release at the deadline instead of leaking (tested above). This is the RECOVERY half. Before it,
// "a retry is owed" was represented ONLY by an error chip existing, so in first-run and Team View —
// the two states with no `.calendar-header` — the failure was recorded nowhere and re-checked never.
// The user was shown nothing and given nothing to press, for the life of the page.

describe('the owed retry survives having nowhere to show it', () => {
    beforeEach(() => setupDOM({ header: false }));

    test('a failure with no header shows the retry chip once a header is rendered', async () => {
        _fetchImpl = () => Promise.reject(new Error('offline'));
        initInitialFetch({ isTeamViewMode: () => true, renderCalendar: () => {}, renderTeamView: () => {} });
        await flushAsync(6);

        assert.equal(getSyncChip(), null, 'no header yet, so nothing can be shown — as before');

        // The user picks their name, or toggles out of Team View: a calendar header now exists.
        renderHeaderIntoDOM();
        await flushAsync();

        const chip = getSyncChip();
        assert.ok(chip, 'the owed retry must appear now that there is somewhere to put it');
        assert.equal(chip.textContent, "⚠ Couldn’t update — try again");
        assert.equal(chip.disabled, false, 'and it must be usable, not a decoration');
        assert.equal(typeof chip.onclick, 'function', 'with the retry actually wired');
    });

    test('the late chip really retries — it is a control, not a label', async () => {
        let calls = 0;
        _fetchImpl = () => { calls++; return Promise.reject(new Error('offline')); };
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        await flushAsync(6);
        const before = calls;

        renderHeaderIntoDOM();
        await flushAsync();

        getSyncChip()._fire('click');
        await flushAsync(6);

        assert.equal(calls > before, true,
            'clicking the recovered chip must issue a real retry — otherwise it is worse than nothing');
    });

    // The state must be CLEARED on success, not merely never set. Reaching that needs a sync that
    // owes a retry and then succeeds anyway: the 10s deadline declares failure and (headerless) arms
    // the watcher, then the slow fetch lands. Without the clear, the watcher is still live holding an
    // error state, so the next render paints "Couldn't update — try again" over a sync that WORKED.
    // A plain success cannot test this: nothing was ever owed, so removing the clear is undetectable.
    test('a success AFTER the failure deadline clears the owed state — no stale error on the next render', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        // Every read held: the boot asks for today's month, then the two either side once it lands.
        /** @type {((v?: any) => void)[]} */ const pending = [];
        _fetchImpl = () => new Promise(res => { pending.push(res); });

        initInitialFetch({ isTeamViewMode: () => true, renderCalendar: () => {}, renderTeamView: () => {} });
        await flushAsync(6);

        t.mock.timers.tick(800);
        t.mock.timers.tick(9200);        // deadline: a retry is now owed, with nowhere to show it
        await flushAsync();

        // …and then the slow read actually succeeds (today's month, then the two either side)
        while (pending.length) { pending.splice(0).forEach(release => release()); await flushAsync(8); }

        renderHeaderIntoDOM();
        await flushAsync();

        assert.equal(getSyncChip(), null,
            'the sync succeeded in the end — a header appearing later must not paint a retry chip ' +
            'over working data');
    });

    test('a retry that succeeds clears the owed state too', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        let calls = 0;
        _fetchImpl = () => { calls++; return Promise.reject(new Error('offline')); };
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        await flushAsync(6);

        renderHeaderIntoDOM();
        await flushAsync();
        const chip = getSyncChip();
        assert.ok(chip, 'error chip recovered');

        _fetchImpl = () => { calls++; return Promise.resolve(); };
        chip._fire('click');
        await flushAsync();
        t.mock.timers.tick(2000);
        await flushAsync(6);

        assert.equal(chip._removed, true, 'the chip goes away on a successful retry');

        // And the state behind it is cleared: a subsequent re-render must not bring it back.
        renderHeaderIntoDOM();
        await flushAsync();
        const visible = _header._children.filter(c => c._classes.has('sync-chip') && !c._removed);
        assert.deepEqual(visible, [], 'no stale error chip may reappear after a successful retry');
    });
});

// ── The chip must survive the calendar re-rendering (v19.11) ─────────────────
//
// Found by the post-v19.10 regression sweep. v19.10 moved the owed-retry state out of the DOM so a
// failure with NO header could still be shown later — but it then STOPPED watching the moment the
// chip attached. `buildCalendarContainer` rebuilds `.calendar-header` on every swipe and month
// navigation, so the first swipe after a failed sync destroyed the chip and nothing put it back:
// the state was held precisely so it could be re-rendered, and wasn't. Swiping is the calendar's
// primary interaction, so this was the COMMON case, not the exotic one — v19.10 fixed the rare half
// of its own finding.

describe('the loading chip survives a calendar re-render (v25.06)', () => {
    // The renderer withholds its own "couldn't check" note while the first read runs, so this chip is
    // the cached grid's only label during it. It was built by hand, outside the recorded state, so
    // the first header rebuild — a swipe, or a cache paint landing after 800ms — took it away for good.
    test('a header rebuild after 800ms puts "Updating shifts…" back', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _fetchImpl = () => new Promise(() => {});   // the server read is still out
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        t.mock.timers.tick(800);
        assert.equal(getSyncChip()?.textContent, '↻ Updating shifts…', 'precondition: the loading chip shows');

        rebuildHeader();
        await flushAsync();

        const chip = getSyncChip();
        assert.ok(chip, 'the read is still running, so its label must still be on screen after a rebuild');
        assert.equal(chip.textContent, '↻ Updating shifts…');
        assert.equal(chip.disabled, true, 'a loading chip is not a control');
    });
});

describe('the retry survives a calendar re-render', () => {
    test('a header rebuild does not take the owed retry away', async () => {
        _fetchImpl = () => Promise.reject(new Error('offline'));
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        await flushAsync(6);
        assert.ok(getSyncChip(), 'precondition: the error chip is showing');

        rebuildHeader();          // the user swipes to the next month
        await flushAsync();

        const chip = getSyncChip();
        assert.ok(chip, 'the retry is still owed, so it must still be reachable after a swipe');
        assert.equal(chip.textContent, "⚠ Couldn’t update — try again");
        assert.equal(typeof chip.onclick, 'function', 'and still wired, not a decoration');
    });

    test('a re-render DURING a retry repaints "Retrying…", not the stale error underneath', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        let calls = 0;
        _fetchImpl = () => { calls++; return Promise.reject(new Error('offline')); };
        initInitialFetch({ isTeamViewMode: () => false, renderCalendar: () => {} });
        await flushAsync(6);

        _fetchImpl = () => { calls++; return new Promise(() => {}); };   // the retry hangs
        getSyncChip()._fire('click');
        await flushAsync();

        rebuildHeader();          // a swipe lands while the retry is still in flight
        await flushAsync();

        const chip = getSyncChip();
        assert.ok(chip, 'a chip must still be present mid-retry');
        assert.equal(chip.textContent, '↻ Retrying…',
            'the recorded state is what gets repainted — telling the user it had failed while it ' +
            'was still running would be worse than showing nothing');
        assert.equal(chip.disabled, true, 'and it stays disabled while the retry runs');
    });
});

// ── Team View recovery through the retry path ─────────────────────────────────
// The retry lives on a chip, so it can only be reached with a header present — but a user can be in
// Team View WITH the calendar header still mounted (toggling views does not unmount it in every
// state). The retry's success branch picks the renderer by mode, and that branch was untested: a
// retry that repainted the personal calendar instead of the team grid would leave the Team View user
// looking at a stale base-roster grid with a chip that had just told them everything was fine.

describe('team view retry recovery', () => {
    test('a successful retry in team view repaints the TEAM grid, not the calendar', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        // Same call-time-lookup hazard as the failed-retry test below: pin that the original is
        // already in flight, so the repaint we assert on can only have come from doRetry.
        let calls = 0;
        _fetchImpl = () => { calls++; return new Promise(() => {}); };
        let teamRenders = 0, calRenders = 0;
        initInitialFetch({
            isTeamViewMode: () => true,
            renderCalendar: () => { calRenders++; },
            renderTeamView: () => { teamRenders++; },
        });
        await flushAsync(6);
        assert.equal(calls, 1, 'the original request must already be in flight before we arm the retry');

        t.mock.timers.tick(800);
        t.mock.timers.tick(9200);          // error chip appears

        const chip = getSyncChip();
        assert.ok(chip, 'the error chip should be present');
        // Counted, not booleaned (v20.40): the 10s deadline now DECLARES failure — it records the
        // months as errored and repaints, so a withheld week stops saying "Checking this week" while
        // the chip beside it offers a retry. So the retry's repaint is the SECOND, and a boolean
        // could no longer tell the two apart.
        const teamAtDeadline = teamRenders;
        assert.equal(teamAtDeadline, 1, 'the deadline itself repaints once, into the failed state');
        assert.equal(calRenders, 0, 'and never as the personal calendar');

        _fetchImpl = () => { calls++; return Promise.resolve(); };
        chip._fire('click');
        await flushAsync();
        t.mock.timers.tick(2000);          // RETRY_AUTH_WAIT_MS
        await flushAsync(6);

        assert.equal(calls, 2, 'exactly one further request — the retry');

        assert.ok(teamRenders > teamAtDeadline,
            'the retry must repaint whichever view the user is actually looking at');
        assert.equal(calRenders, 0,
            'repainting the personal calendar would leave the team grid stale behind a success message');
    });

    test('a failed retry releases the months so a later navigation can re-fetch', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        // `_fetchImpl` is read at CALL time, so a naive reassign-then-click can be picked up by the
        // ORIGINAL request instead of the retry — and then this test would pass on the original's
        // release while proving nothing about doRetry. Count the calls and assert which one we are
        // looking at, so the attribution is checked rather than assumed.
        let calls = 0;
        _fetchImpl = () => { calls++; return new Promise(() => {}); };   // original: hangs forever
        initInitialFetch({ isTeamViewMode: () => true, renderCalendar: () => {}, renderTeamView: () => {} });
        await flushAsync(6);
        assert.equal(calls, 1, 'the original request must already be in flight before we arm the retry');

        t.mock.timers.tick(800);
        t.mock.timers.tick(9200);

        const chip = getSyncChip();
        _clearMonthsHistory = [];          // isolate the RETRY's releases from the original failure's
        _fetchImpl = () => { calls++; return Promise.reject(new Error('still offline')); };
        chip._fire('click');
        await flushAsync();
        t.mock.timers.tick(2000);
        await flushAsync(6);

        assert.equal(calls, 2, 'exactly one further request — the retry — and the original still hung');
        assert.equal(_clearMonthsHistory.length, 3,
            'a failed retry re-claimed the months up-front, so it must release them again — otherwise ' +
            'one failed tap strands all three for the rest of the session');
    });
});

// ── WHAT TEAM VIEW'S HELP NOTE PROMISES IS WHAT THIS MODULE DOES (17 Nov 2026) ──────────────────────
// The note said a change saved on Admin appears "the next time this page loads" — true until the
// stale-month re-read (v24.67), and wrong for every page left open since. It now states the re-read's
// worst case: a month read just after one check is released at the second, so twice STALE_MONTH_MS.
// Read from both files, so the figure on screen cannot drift from the timer behind it.
test('Team View\'s help note states the re-read\'s real worst case — twice STALE_MONTH_MS', async () => {
    const src  = readFileSync(new URL('./calendar-initial-fetch.js', REPO_ROOT_URL), 'utf8');
    const minutes = Number(/const STALE_MONTH_MS = (\d+) \* 60_000;/.exec(src)?.[1]);
    assert.ok(minutes > 0, 'STALE_MONTH_MS is no longer written as minutes × 60_000 — read it another way');
    // The note is the Tips panel's "When changes show" item since 25 Nov 2026 (calendar-tips.js).
    const { CARD_TIPS } = await import('../calendar-tips.js');
    const note = CARD_TIPS['team-week'].sections.find((/** @type {any} */ s) => s.heading === 'When changes show')?.items[0]?.html ?? '';
    assert.match(note, new RegExp(`within ${minutes * 2} minutes while it stays open`),
        `the note says "${note}" — the re-read reaches an open page within ${minutes * 2} minutes`);
    assert.doesNotMatch(note, /next time this page loads/, 'the note still says only a reload shows a change');
    assert.doesNotMatch(note, /your base roster/, 'Team View shows everybody\'s base roster, not the reader\'s');
});
