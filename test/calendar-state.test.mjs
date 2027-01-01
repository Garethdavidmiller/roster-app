// @lane unit
/**
 * Unit tests for calendar-state.js — display month/year state machine.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/calendar-state.test.mjs
 *
 * calendar-state.js executes a restoreViewedMonth() IIFE at import time that
 * reads from localStorage. The store is seeded before the import so we can
 * verify the restore logic, then tests manipulate state via the exported setters.
 */
import './lib/london-clock.mjs';
import { test, describe, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';

const { store } = installMemoryStorage();

const _realRosterData = await import('../roster-data.js?real');   // spread first: only what is named is replaced
mock.module('../roster-data.js', {
    namedExports: { ..._realRosterData, CONFIG: { MIN_YEAR: 2024, MAX_YEAR: 2030 } },
});

// Seed a valid month/year so restoreViewedMonth picks it up on import, stored just now — a month is
// kept for half an hour (BROWSED_MONTH_KEPT_MS), whether it is ahead of today's or behind it.
store.set('myb_roster_month', '3');    // April (0-indexed)
store.set('myb_roster_year',  '2025');
store.set('myb_roster_month_at', String(Date.now()));

const {
    getDisplayMonth, getDisplayYear, setDisplayMonth, setDisplayYear,
    changeDisplay, persistViewedMonth, addMonths, watchLocalDate, BROWSED_MONTH_KEPT_MS,
} = await import('../calendar-state.js');

// Capture state IMMEDIATELY after import, before any beforeEach runs.
// restoreViewedMonth executed during import; these values reflect what it set.
const importedMonth = getDisplayMonth();
const importedYear  = getDisplayYear();

/** The month on screen, as [month, year]. */
const onScreen = () => [getDisplayMonth(), getDisplayYear()];
/** @param {number} month @param {number} year */
const display = (month, year) => { setDisplayMonth(month); setDisplayYear(year); };
/** What is stored: the month, the year and when. */
const stored = () => ['myb_roster_month', 'myb_roster_year', 'myb_roster_month_at'].map(k => store.get(k));
/** With the address and history a browser has, opened on `url`. @param {string} url @param {(replaced: string[]) => Promise<void>} fn */
async function openedAt(url, fn) {
    const g = /** @type {any} */ (globalThis), replaced = /** @type {string[]} */ ([]);
    g.location = { search: new URL(url).search, href: url };
    g.history = { state: null, replaceState: (/** @type {any} */ _s, /** @type {any} */ _t, /** @type {any} */ u) => { replaced.push(String(u)); } };
    try { await fn(replaced); } finally { delete g.location; delete g.history; }
}

// The restore is an IIFE, so one import exercises ONE seeded state: everything below the first case re-imports under a fresh
// query string, on a pinned clock. A month is kept for HALF AN HOUR, ahead of today's or behind it (owner decision). Two
// failures are silent: dropping a month stored a minute ago (somebody swipes to December, goes to another page and comes
// back to November), and keeping one longer (a month browsed to once, reopened for months).
describe('restoreViewedMonth', () => {
    test('restores a valid past month and year from localStorage on module load', () => {
        assert.equal(importedMonth, 3);
        assert.equal(importedYear, 2025);
    });

    /** "Today" for these cases: 15 July 2026, midday. Months are 0-indexed, so July is 6. */
    const TODAY = new Date(2026, 6, 15, 12);

    /** Re-evaluate the module against a freshly seeded store, on a pinned clock. The month was stored
     *  `storedAgo` ms before `now` — a minute, unless a case says otherwise; null stores no time at all. */
    async function restoreWith(month, year, tag, now = TODAY, /** @type {number|null} */ storedAgo = 60_000) {
        store.set('myb_roster_month', String(month));
        store.set('myb_roster_year',  String(year));
        if (storedAgo === null) store.delete('myb_roster_month_at');
        else store.set('myb_roster_month_at', String(now.getTime() - storedAgo));
        mock.timers.enable({ apis: ['Date'], now });
        try {
            const m = await import('../calendar-state.js?restore=' + tag);
            return { month: m.getDisplayMonth(), year: m.getDisplayYear() };
        } finally { mock.timers.reset(); }
    }

    const HOURS = 60 * 60_000, NEW_YEAR = new Date(2027, 0, 10, 12);
    for (const [title, month, year, now, ago, want] of /** @type {Array<[string, number, number, Date, number|null, [number, number]]>} */ ([
        ['a LATER month of this year, stored a minute ago, is restored', 7, 2026, TODAY, 60_000, [7, 2026]],
        ['a month in a LATER YEAR is restored, both fields', 0, 2027, TODAY, 60_000, [0, 2027]],
        ['an EARLIER month of this year is restored', 5, 2026, TODAY, 60_000, [5, 2026]],
        ['in January, last December is restored', 11, 2026, NEW_YEAR, 60_000, [11, 2026]],
        ['in January, next February is restored', 1, 2027, NEW_YEAR, 60_000, [1, 2027]],
        ['stored exactly half an hour ago it is kept', 5, 2026, TODAY, BROWSED_MONTH_KEPT_MS, [5, 2026]],
        ['a millisecond more and today opens', 5, 2026, TODAY, BROWSED_MONTH_KEPT_MS + 1, [6, 2026]],
        ['a month AHEAD stored longer ago than that is not restored either', 7, 2026, TODAY, BROWSED_MONTH_KEPT_MS + 1, [6, 2026]],
        ['nor one in a later year, hours ago', 0, 2027, TODAY, 3 * HOURS, [6, 2026]],
        ['nor an earlier one, hours ago', 5, 2026, TODAY, 3 * HOURS, [6, 2026]],
        ['a month stored with NO time opens on today', 5, 2026, TODAY, null, [6, 2026]],
        ['a time AHEAD of the clock is not trusted: the clock was put back since', 5, 2026, TODAY, -60_000, [6, 2026]],
        ['a month that is no month is dropped', 12, 2026, TODAY, 60_000, [6, 2026]],
        ['a year before MIN_YEAR is dropped', 5, 2023, TODAY, 60_000, [6, 2026]],
        ['a year after MAX_YEAR is dropped', 5, 2031, TODAY, 60_000, [6, 2026]],
        ['…and on a device whose app has outlived its last roster year, where it is in the past', 5, 2031, new Date(2032, 2, 15, 12), 60_000, [2, 2032]],
    ])) test(title, async () => {
        const got = await restoreWith(month, year, title.replace(/\W+/g, '-'), now, ago);
        assert.deepEqual([got.month, got.year], want);
    });

    test('the half hour is the owner\'s figure', () => assert.equal(BROWSED_MONTH_KEPT_MS, 30 * 60 * 1000));

    // Honoured once: the parameter comes off the address.
    test('?date= opens that month, a future one included, and is taken off the address', async () => {
        await openedAt('https://x.test/?date=2029-03-10#huddle', async (replaced) => {
            const m = await import('../calendar-state.js?restore=date-param');
            assert.deepEqual([m.getDisplayMonth(), m.getDisplayYear()], [2, 2029], 'the month the link named must open, even in the future');
            assert.deepEqual(m.getLinkedDate(), new Date(2029, 2, 10), 'and the day, for Team View\'s week');
            assert.deepEqual(replaced, ['https://x.test/#huddle'], 'the parameter is honoured once, and only it is removed');
        });
    });

    // A day that does not exist is refused WHOLE, or 31 February opens February with the linked date on 3 March.
    test('a ?date= outside MIN_YEAR..MAX_YEAR, or not a real day, is refused, and the stored month opens instead — the first and last day are inside', async () => {
        for (const [date, tag, month, year] of /** @type {[string, string, number, number][]} */ ([['2031-03-10', 'date-above-max', 5, 2026], ['2023-03-10', 'date-below-min', 5, 2026],
            ['2027-02-31', 'date-31-february', 5, 2026], ['2027-02-00', 'date-day-0', 5, 2026],
            ['2030-12-31', 'date-last', 11, 2030], ['2024-01-01', 'date-first', 0, 2024]])) {
            await openedAt(`https://x.test/?date=${date}`, async () => {
                assert.deepEqual(await restoreWith(5, 2026, tag), { month, year }, `?date=${date} opened the wrong month`);
            });
        }
    });
});

describe('persistViewedMonth', () => {
    /** @param {Date} now @param {() => void} fn */
    function at(now, fn) {
        mock.timers.enable({ apis: ['Date'], now });
        try { fn(); } finally { mock.timers.reset(); }
    }
    const MID_JULY_2026 = new Date(2026, 6, 15, 12);

    test('writes current display position to localStorage', () => at(MID_JULY_2026, () => {
        display(8, 2027);
        persistViewedMonth();
        assert.deepEqual(stored(), ['8', '2027', String(MID_JULY_2026.getTime())]);
    }));

    // Every render saves, so today's month stored would be a past month like any other once it ended. It is the default: cleared.
    test('the CURRENT month is not stored — it clears a month stored before it', () => at(MID_JULY_2026, () => {
        display(3, 2026);   // April, browsed back to: stored
        persistViewedMonth();
        assert.equal(store.get('myb_roster_month'), '3', 'premise: a browsed month is stored');
        display(6, 2026);   // back on July — today's month
        persistViewedMonth();
        assert.deepEqual(stored(), [undefined, undefined, undefined], 'today\'s month was stored, so it would be restored after it ended');
    }));

    // A second tab, or the app behind another one, still redraws when the date turns or a read lands.
    test('a page out of sight stores nothing — not a month, and not a clear either', () => at(MID_JULY_2026, () => {
        store.set('myb_roster_month', '3'); store.set('myb_roster_year', '2026'); store.set('myb_roster_month_at', '1');
        /** @type {any} */ (globalThis).document = { visibilityState: 'hidden' };
        try {
            display(4, 2026);   // May, browsed
            persistViewedMonth();
            display(6, 2026);   // July, today
            persistViewedMonth();
        } finally { delete /** @type {any} */ (globalThis).document; }
        assert.deepEqual(stored(), ['3', '2026', '1']);
    }));
});

// The two halves above joined: each launch is a fresh import on its own pinned clock, rendering (saving) once.
describe('a launch after the month on screen has ended', () => {
    /** Open the Calendar at `now`: a fresh module, one render's save. @returns {Promise<string>} "month/year" opened on */
    async function launchAt(/** @type {Date} */ now, /** @type {string} */ tag, /** @type {((m: any) => void)|null} */ navigate = null) {
        mock.timers.enable({ apis: ['Date'], now });
        try {
            const m = await import('../calendar-state.js?launch=' + tag);
            const opened = `${m.getDisplayMonth()}/${m.getDisplayYear()}`;
            navigate?.(m);
            m.persistViewedMonth();
            return opened;
        } finally { mock.timers.reset(); }
    }

    test('open on 30 November, then on 1 December: December — and every launch after it', async () => {
        store.clear();
        assert.equal(await launchAt(new Date(2026, 10, 30, 21), 'nov-30'), '10/2026');
        assert.equal(await launchAt(new Date(2026, 11, 1, 5, 30), 'dec-1'), '11/2026',
            'the Calendar opened on November on 1 December — the month that was current when it was last drawn');
        assert.equal(await launchAt(new Date(2026, 11, 2, 5, 30), 'dec-2'), '11/2026');
        assert.equal(await launchAt(new Date(2027, 0, 1, 5, 30), 'jan-1'), '0/2027', 'and across the year end');
    });

    test('a month the member BROWSED back to is restored for half an hour — and not the next day', async () => {
        store.clear();
        await launchAt(new Date(2026, 10, 15, 12), 'browse', m => { m.setDisplayMonth(9); m.setDisplayYear(2026); });
        assert.equal(await launchAt(new Date(2026, 10, 15, 12, 20), 'browse-soon'), '9/2026',
            'twenty minutes later the member\'s own month was dropped');
        assert.equal(await launchAt(new Date(2026, 11, 1, 5, 30), 'browse-next'), '11/2026',
            'a month browsed to a fortnight ago was restored over today');
    });
});

test('changeDisplay moves the month on screen as addMonths does, the year with it', () => {
    display(11, 2026); changeDisplay(1);
    assert.deepEqual(onScreen(), [0, 2027]);
    changeDisplay(-1);
    assert.deepEqual(onScreen(), [11, 2026]);
    display(11, 2030); changeDisplay(1);
    assert.deepEqual(onScreen(), [11, 2030], 'and stops where the roster does');
});

// The pure shared rollover, also used by calendar-swipe.
describe('addMonths', () => {
    test('rolls the year at December↔January, clamps at the year limits, and rolls a delta beyond ±1', () => {
        const cases = { 'rolls the year forward/back across the December↔January boundary': [[11, 2026, 1, 0, 2027], [0, 2026, -1, 11, 2025]],
            'clamps at MAX_YEAR December and MIN_YEAR January': [[11, 2030, 1, 11, 2030], [0, 2024, -1, 0, 2024]],
            'steps a month at a time INSIDE the first and last years': [[5, 2030, 1, 6, 2030], [5, 2024, -1, 4, 2024]],
            'rolls correctly for a delta larger than one (robustness beyond ±1) — Nov + 3, Feb − 3': [[10, 2026, 3, 1, 2027], [1, 2026, -3, 10, 2025]] };
        for (const [title, rows] of Object.entries(cases)) {
            for (const [m, y, d, wm, wy] of rows) assert.deepEqual(addMonths(m, y, d), { month: wm, year: wy }, `${title}: ${m}/${y} by ${d}`);
        }
    });
});

// ── watchLocalDate — a PWA resumed the next morning must not keep yesterday as Today ────────────
describe('watchLocalDate', () => {
    /** A fake document + clock + one-slot timer, so a test can move time and fire events.
     *  @param {string} start */
    function rig(start) {
        let t = new Date(start);
        /** @type {Record<string, Function>} */ const handlers = {};
        const doc = {
            visibilityState: 'visible',
            addEventListener: (/** @type {string} */ ev, /** @type {Function} */ fn) => { handlers[ev] = fn; },
            removeEventListener: (/** @type {string} */ ev) => { delete handlers[ev]; },
        };
        /** @type {{ fn: Function, ms: number }|null} */ let timer = null;
        const env = {
            doc: /** @type {any} */ (doc), now: () => new Date(t),
            setTimer: /** @type {any} */ ((/** @type {Function} */ fn, /** @type {number} */ ms) => { timer = { fn, ms }; return 1; }),
            clearTimer: () => { timer = null; },
        };
        return {
            env, doc,
            set: (/** @type {string} */ iso) => { t = new Date(iso); },
            resume: () => handlers.visibilitychange?.(),
            hide: () => { doc.visibilityState = 'hidden'; handlers.visibilitychange?.(); },
            show: () => { doc.visibilityState = 'visible'; handlers.visibilitychange?.(); },
            fireTimer: () => { const x = timer; timer = null; x?.fn(); },
            timer: () => timer,
        };
    }

    /** The page watching the date from `start`, `month` of `year` on screen. @param {string} start @param {[number, number]} shown */
    function watching(start, shown, more = {}) {
        const r = rig(start), changes = /** @type {any[]} */ ([]);
        display(...shown);
        watchLocalDate((change) => { changes.push({ ...change, drawn: onScreen() }); }, { ...r.env, ...more });
        return { ...r, changes };
    }

    test('a page back in view redraws once for a new day, and not at all for the same one, nor for one that went out of sight', () => {
        const r = watching('2026-09-26T09:00:00', [8, 2026]);
        r.set('2026-09-26T23:59:00'); r.resume();
        assert.equal(r.changes.length, 0, 'the same day');
        r.set('2026-09-27T07:30:00');
        r.hide();
        assert.equal(r.changes.length, 0, 'a hidden page\'s visibilitychange is not a resume');
        r.show();
        assert.equal(r.changes.length, 1, 'a Calendar resumed the next morning still highlighted yesterday');
        r.resume();
        assert.equal(r.changes.length, 1, 'once for that day');
    });

    test('an open page rolls over at local midnight — the timer is armed for it', () => {
        const r = watching('2026-09-26T23:59:00', [8, 2026]);
        assert.equal(r.timer()?.ms, 61_000, 'one second past the coming midnight, never a second from now and again');
        r.set('2026-09-27T00:00:01'); r.fireTimer();
        assert.equal(r.changes.length, 1);
        assert.ok(r.timer(), 'the timer re-arms for the following midnight');
    });

    test('across a month end, a display on the month that was current moves to the new one BEFORE the repaint', () => {
        const r = watching('2026-11-30T23:59:00', [10, 2026]);
        r.set('2026-12-01T00:00:01'); r.fireTimer();
        assert.deepEqual(r.changes[0].drawn, [11, 2026], 'the repaint drew November on 1 December');
    });

    test('…and a page left open across TWO month ends, the second the year\'s, follows both — each from the date it last saw', () => {
        const r = watching('2026-11-30T22:00:00', [10, 2026]);
        for (const day of ['2026-12-01', '2026-12-15', '2027-01-01']) { r.set(`${day}T07:30:00`); r.resume(); }
        assert.deepEqual(onScreen(), [0, 2027], 'the second month end compared the display with the date the page OPENED on, and kept December');
    });

    test('a month the member browsed to is left where it is when they are back within half an hour — across midnight too', () => {
        const r = watching('2026-11-30T23:50:00', [9, 2026]);   // October, browsed back to
        r.hide();
        r.set('2026-12-01T00:10:00'); r.show();
        assert.deepEqual(onScreen(), [9, 2026], 'the date turning took the member off a month they had chosen');
        assert.equal(r.changes.length, 1, 'the date turned, so Today has to be redrawn');
    });

    // An app left in memory is not reloaded when it is opened again, just shown, so the restore's half hour is held here too.
    test('back after more than half an hour, a browsed month returns to today\'s, redrawn; after exactly that it stays', () => {
        for (const [back, shown, draws] of /** @type {Array<[string, [number, number], number]>} */ ([['12:30', [5, 2026], 0], ['12:31', [10, 2026], 1]])) {
            const r = watching('2026-11-15T12:00:00', [5, 2026]);   // June, browsed back to
            r.hide();
            r.set(`2026-11-15T${back}:00`); r.show();
            assert.deepEqual([onScreen(), r.changes.length], [shown, draws], back);
        }
    });

    test('the time away counts from the FIRST time the page went out of sight', () => {
        const r = watching('2026-11-15T12:00:00', [5, 2026]);
        r.hide();
        r.set('2026-11-15T12:20:00'); r.hide();   // a second "hidden" with no "visible" between
        r.set('2026-11-15T12:40:00'); r.show();
        assert.deepEqual(onScreen(), [10, 2026], 'the second hidden event restarted the clock: forty minutes away counted as twenty');
    });

    test('two short trips away are not added together', () => {
        const r = watching('2026-11-15T12:00:00', [5, 2026]);
        r.hide(); r.set('2026-11-15T12:20:00'); r.show();   // twenty minutes away
        r.set('2026-11-15T12:25:00'); r.hide();
        r.set('2026-11-15T12:45:00'); r.show();             // and twenty more
        assert.deepEqual(onScreen(), [5, 2026], 'the first absence was still counted when the second ended');
    });

    // Team View's week is not this module's, so the listener is told what changed, and the watcher when Team View is off this week.
    test('the listener is told the date it last saw, the date now, and whether the page was away; long away on today\'s month tells it nothing', () => {
        const r = watching('2026-11-14T22:00:00', [10, 2026]);
        r.set('2026-11-15T07:30:00'); r.resume();
        assert.deepEqual(r.changes.map(c => [c.was.getDate(), c.now.getDate(), c.away]), [[14, 15, false]]);
        r.hide(); r.set('2026-11-15T09:00:00'); r.show();
        assert.equal(r.changes.length, 1, 'a page already on today repainted for nothing');
    });

    test('long away on today\'s month, with Team View OFF this week, repaints — and says it was away', () => {
        const r = watching('2026-11-15T12:00:00', [10, 2026], { offToday: () => true });
        r.hide(); r.set('2026-11-15T12:20:00'); r.show();
        assert.equal(r.changes.length, 0, 'twenty minutes away: the browsed week stays');
        r.hide(); r.set('2026-11-15T13:00:00'); r.show();
        assert.deepEqual(r.changes.map(c => c.away), [true], 'forty minutes away on a browsed week, and nothing redrew it');
    });
});
