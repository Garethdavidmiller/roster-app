// @lane unit
/**
 * Unit tests for usage-reporter.js — specifically the WRITE-TIME ADMIN EXCLUSION and the recordOpen
 * gate, which keep the developer's own sessions out of the anonymous analytics. The pure maths
 * (shouldCountMonth/rollingMove/monthKey/dayKey) is covered by usage-stats.test.mjs; the
 * reporter's decision layer (WHEN it writes, and that an admin identity writes NOTHING) was not.
 * A regression here silently pollutes staff-usage figures with the developer's test loads.
 *
 * Since v25.00 it also pins the other direction, which is the one that went wrong: only the SESSION
 * excludes (a selection left on the admin's row once took real staff opens out with it), a release
 * reload must not count as a visit, and a rolling count must MOVE to the latest active day.
 *
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/usage-reporter.test.mjs
 */
import { test, describe, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const _ls = new Map();
/** @type {string[]} */ let _pageViews = [];
/** @type {any[]} */    let _activeAccounts = [];
/** What the counter writes answer — `false` is the rules REFUSING (analytics-client.js `notRefused`). */
let _answer = true;

mock.module('../firebase-client.js', {
    namedExports: {
        recordPageView:     (/** @type {string} */ id) => { _pageViews.push(id); },
        recordActiveAccount: (/** @type {any} */ payload) => { _activeAccounts.push(payload); return Promise.resolve(_answer); },
    },
});
mock.module('../ls.js', {
    namedExports: {
        lsGet: (/** @type {string} */ k) => _ls.has(k) ? _ls.get(k) : null,
        lsSet: (/** @type {string} */ k, /** @type {any} */ v) => { _ls.set(k, String(v)); },
        lsDel: (/** @type {string} */ k) => { _ls.delete(k); },
    },
});
const _realRosterData = await import('../roster-data.js?real');   // spread first: only what is named is replaced
mock.module('../roster-data.js', {
    namedExports: { ..._realRosterData, CONFIG: { ADMIN_NAMES: ['G. Miller'] } },
});
// Whether THIS load was a release reload — App Speed's shared answer (perf-reporter.js), set per test.
let _release = false;
mock.module('../perf-reporter.js', {
    namedExports: { loadFollowedRelease: () => _release },
});

const { recordUsage, recordOpen } = await import('../usage-reporter.js');

beforeEach(() => { _ls.clear(); _pageViews = []; _activeAccounts = []; _release = false; _answer = true; });

describe('recordUsage — admin exclusion + page-view/active-account gating', () => {
    test('a SIGNED-IN admin records NOTHING (page view AND active account suppressed)', () => {
        recordUsage('paycalc', 'G. Miller');
        assert.deepEqual(_pageViews, []);
        assert.deepEqual(_activeAccounts, []);
    });

    test('a real staff member records a page view AND (first time) an active account', () => {
        recordUsage('paycalc', 'S. Siexample');
        assert.deepEqual(_pageViews, ['paycalc']);
        assert.equal(_activeAccounts.length, 1, 'first load this month/window counts the account');
    });

    test('a load with nobody signed in records the view but NO account', () => {
        // Nothing to dedup on, and no Firebase identity: the rules would refuse the count anyway.
        recordUsage('calendar', null);
        assert.deepEqual(_pageViews, ['calendar']);
        assert.deepEqual(_activeAccounts, []);
    });

    test('a second same-day load by the same member does NOT double-count the account', () => {
        recordUsage('paycalc', 'S. Siexample');   // first — counts
        recordUsage('paycalc', 'S. Siexample');   // same day — deduped
        assert.deepEqual(_pageViews, ['paycalc', 'paycalc'], 'page views always count');
        assert.equal(_activeAccounts.length, 1, 'active account deduped for the window');
    });

    test('the calendar and another page are ONE account, not two', () => {
        // The dedup keys are shared across every page on purpose. Reading the roster and then
        // opening Settings is one person having one day, and a per-page key would inflate every figure.
        recordUsage('calendar', 'S. Siexample');
        recordUsage('settings', 'S. Siexample');
        assert.equal(_activeAccounts.length, 1);
    });
});

describe('a release reload is not a visit (v25.00)', () => {
    test('a load the app reloaded itself for an update records NOTHING', () => {
        // About one Calendar open in seven in September was this reload, which runs while the page
        // is hidden. It is the app reloading itself, not somebody opening a page.
        _release = true;
        recordUsage('calendar', 'S. Siexample');
        assert.deepEqual(_pageViews, []);
        assert.deepEqual(_activeAccounts, []);
    });

    test('an ordinary load records as before', () => {
        recordUsage('calendar', 'S. Siexample');
        assert.deepEqual(_pageViews, ['calendar']);
    });

    test('an OPEN is a tap, not a load — a release reload never suppresses one', () => {
        _release = true;
        recordOpen('huddle', 'S. Siexample');
        assert.deepEqual(_pageViews, ['huddle']);
    });
});

describe('the rolling count moves to the latest active day (v25.00)', () => {
    /** 09:00 local on the given October 2026 day — day keys are LOCAL, so the tests are too. */
    const oct = (/** @type {number} */ d) => new Date(2026, 9, d, 9, 0);

    test('the first open places the count on today, taking nothing back', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: oct(1) });
        recordUsage('calendar', 'S. Siexample');
        assert.deepEqual(_activeAccounts, [{ month: '2026-10', day: '2026-10-01', fromDay: null }]);
    });

    test('an open on a NEW day moves the count: +1 today, -1 on the day it sat on', (t) => {
        // The rule this release adds. It used to freeze on the first day for 30 days, so anyone
        // whose count aged out while they kept opening the app vanished from "last 30 days".
        t.mock.timers.enable({ apis: ['Date'], now: oct(1) });
        recordUsage('calendar', 'S. Siexample');
        t.mock.timers.setTime(oct(9).getTime());
        recordUsage('calendar', 'S. Siexample');
        assert.deepEqual(_activeAccounts[1], { month: null, day: '2026-10-09', fromDay: '2026-10-01' });
    });

    test('a second open on the same day moves nothing — at most one write a day', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: oct(9) });
        recordUsage('calendar', 'S. Siexample');
        t.mock.timers.setTime(oct(9).getTime() + 8 * 3600_000);
        recordUsage('paycalc', 'S. Siexample');
        assert.equal(_activeAccounts.length, 1);
    });

    test('a count that has already left the window is not taken back — its day no longer counts', (t) => {
        // And may already have been pruned, where a -1 would recreate the key below zero.
        _ls.set('myb_usage_d30_S. Siexample', String(new Date(2026, 8, 1, 9).getTime()));   // 1 Sep
        _ls.set('myb_usage_m_S. Siexample', '2026-10');
        t.mock.timers.enable({ apis: ['Date'], now: oct(26) });
        recordUsage('calendar', 'S. Siexample');
        assert.deepEqual(_activeAccounts, [{ month: null, day: '2026-10-26', fromDay: null }]);
    });

    test('a flag the OLD code wrote is read as it is: its day is the day its count sits on', (t) => {
        // No migration step: the flag still means "when the count was placed". A device updating
        // mid-window moves its existing count rather than adding a second one.
        _ls.set('myb_usage_d30_S. Siexample', String(oct(16).getTime()));
        _ls.set('myb_usage_m_S. Siexample', '2026-10');
        t.mock.timers.enable({ apis: ['Date'], now: oct(26) });
        recordUsage('calendar', 'S. Siexample');
        assert.deepEqual(_activeAccounts, [{ month: null, day: '2026-10-26', fromDay: '2026-10-16' }]);
    });
});

describe('a REFUSED write is not counted as done', () => {
    const settle = () => new Promise(r => setTimeout(r, 0));
    /** 09:00 local on the given October 2026 day. */
    const oct = (/** @type {number} */ d) => new Date(2026, 9, d, 9, 0);

    test('a load whose writes the rules refuse leaves the member countable on the next load', async () => {
        // A lapsed Firebase session (or one without its claim) on a page that records anyway: the rules
        // refuse every counter write. The flags used to stand regardless, so the member's sign-in later
        // that month was never counted.
        _answer = false;
        recordUsage('paycalc', 'S. Siexample');
        await settle();
        assert.equal(_ls.size, 0, 'no flag may outlive a refused write');
        _answer = true;
        recordUsage('paycalc', 'S. Siexample');
        assert.equal(_activeAccounts.length, 2, 'the account is counted once the write can land');
        await settle();
        assert.equal(_ls.size, 2, 'and from then on it is deduped as before');
    });

    test('a refused MOVE puts the earlier flags back, not nothing', async (t) => {
        // Taking a flag back to empty would re-add +1 for the month already counted.
        t.mock.timers.enable({ apis: ['Date'], now: oct(1) });
        recordUsage('calendar', 'S. Siexample');
        await settle();
        const before = new Map(_ls);
        t.mock.timers.setTime(oct(9).getTime());
        _answer = false;
        recordUsage('calendar', 'S. Siexample');
        // The flags are set AS the write goes: offline it is queued and lands later, and a second load
        // before then must not queue a second +1.
        assert.notDeepEqual(new Map(_ls), before, 'set as the write goes');
        t.mock.timers.reset();
        await settle();
        assert.deepEqual(new Map(_ls), before);
    });

    test('a refusal that lands late never undoes a flag set since — that period would be counted again', async () => {
        // The refused write's flag, then a newer value written over it (another tab, a later load) before the
        // refusal arrives: the undo must leave the newer one where it is.
        _answer = false;
        recordUsage('paycalc', 'S. Siexample');
        const keys = [..._ls.keys()];
        for (const k of keys) _ls.set(k, `newer-${k}`);
        await settle();
        for (const k of keys) assert.equal(_ls.get(k), `newer-${k}`, `${k} was put back over a newer value`);
    });

    test('a write that is not refused keeps its flag — offline it is queued, not lost', async () => {
        recordUsage('paycalc', 'S. Siexample');
        await settle();
        recordUsage('paycalc', 'S. Siexample');
        assert.equal(_activeAccounts.length, 1);
    });
});

describe('recordOpen — admin exclusion, no dedup', () => {
    test('an ADMIN identity records no open', () => {
        recordOpen('huddle', 'G. Miller');
        assert.deepEqual(_pageViews, []);
    });
    test('a real staff member records the open', () => {
        recordOpen('huddle', 'S. Siexample');
        assert.deepEqual(_pageViews, ['huddle']);
    });
    test('a null identity records anonymously', () => {
        recordOpen('circular', null);
        assert.deepEqual(_pageViews, ['circular']);
    });
    test('every open counts — NO dedup (unlike active accounts)', () => {
        recordOpen('guide-fip', 'S. Siexample');
        recordOpen('guide-fip', 'S. Siexample');
        assert.deepEqual(_pageViews, ['guide-fip', 'guide-fip']);
    });
});

describe('the callers hand over the SESSION as the identity that excludes (v25.00)', async () => {
    // The reporter can only be as right as its arguments. Each of these call sites used to pass the
    // Calendar's SELECTED member where the session belonged, which is how a station PC left on the
    // admin's row dropped every staff open on it. Read from the source, because the pages render the
    // same whether these counters fire or not — no browser test can see the difference.
    const { readFileSync } = await import('node:fs');
    const src = (/** @type {string} */ f) => readFileSync(new URL(`./${f}`, REPO_ROOT_URL), 'utf8');

    // The Calendar's own call is pinned by behaviour, through real page init: e2e/calendar-drawer-guides.spec.js,
    // "calendar: the usage counter gets the member signed in, never the calendar shown".
    // The drawer's own opens are pinned by BEHAVIOUR: nav-panel.test.mjs records `recordOpen` and asserts a
    // Circular opened from the drawer is counted once, against the signed-in name, and a failed open not at all.
    test('the document viewer and the Huddle viewer count opens against the session', () => {
        for (const f of ['calendar-doc-viewer.js', 'calendar-huddle-viewer.js']) {
            const calls = [...src(f).matchAll(/recordOpen\([^,]+,\s*([^)]*\)[^)]*)\)/g)].map(m => m[1]);
            assert.ok(calls.length, `${f}: no recordOpen call found`);
            for (const c of calls) {
                assert.match(c, /getSession\(\)/, `${f}: ${c}`);
                assert.doesNotMatch(c, /getCurrentMember/, `${f}: ${c}`);
            }
        }
    });
});
