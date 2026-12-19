// @ts-check
// @lane hygiene
/**
 * Unit tests for usage-stats.js — the pure date-bucketing + aggregation core of the
 * anonymous usage analytics. No DOM, no Firebase, no mocks (runs in test:hygiene).
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
    monthKey, prevMonthKey, dayKey, shouldCountMonth, rollingMove,
    recentDayKeys, sumDailyWindow, orderPageCounts, staleDailyKeys,
    ROLLING_WINDOW_DAYS, originLabel, storedCount,
} from '../usage-stats.js';

const DAY = 86400000;

describe('prevMonthKey', () => {
    test('returns the previous calendar month', () => {
        assert.equal(prevMonthKey(new Date(2026, 5, 30)), '2026-05'); // Jun → May
        assert.equal(prevMonthKey(new Date(2026, 5, 1)),  '2026-05'); // any day of the month
    });
    test('crosses the year boundary (Jan → previous Dec)', () => {
        assert.equal(prevMonthKey(new Date(2026, 0, 15)), '2025-12');
    });
    test('is never equal to this month', () => {
        for (let m = 0; m < 12; m++) {
            const d = new Date(2026, m, 14);
            assert.notEqual(prevMonthKey(d), monthKey(d));
        }
    });
});

describe('monthKey / dayKey', () => {
    test('zero-pads month and day', () => {
        const d = new Date(2026, 0, 5); // 5 Jan 2026 (local)
        assert.equal(monthKey(d), '2026-01');
        assert.equal(dayKey(d), '2026-01-05');
    });
    test('handles a two-digit month/day', () => {
        const d = new Date(2026, 11, 25); // 25 Dec 2026
        assert.equal(monthKey(d), '2026-12');
        assert.equal(dayKey(d), '2026-12-25');
    });
});

describe('shouldCountMonth', () => {
    const now = new Date(2026, 5, 15); // June 2026
    test('true when last counted in a different month', () => {
        assert.equal(shouldCountMonth('2026-05', now), true);
    });
    test('false when already counted this month', () => {
        assert.equal(shouldCountMonth('2026-06', now), false);
    });
    test('true when never counted (null)', () => {
        assert.equal(shouldCountMonth(null, now), true);
    });
});

describe('rollingMove — the count sits on the latest active day (v25.00)', () => {
    const now = new Date(2026, 5, 15, 12, 0, 0);   // 15 Jun 2026, local
    test('never counted (0/NaN): place it on today, take nothing back', () => {
        assert.deepEqual(rollingMove(0, now), { add: '2026-06-15', remove: null });
        assert.deepEqual(rollingMove(NaN, now), { add: '2026-06-15', remove: null });
    });
    test('already on today: nothing to move — at most one write a day', () => {
        assert.equal(rollingMove(new Date(2026, 5, 15, 6, 0).getTime(), now), null);
        assert.equal(rollingMove(new Date(2026, 5, 15, 23, 59).getTime(), now), null);
    });
    test('on an earlier day INSIDE the window: move it, taking it back from that day', () => {
        // The case the old frozen rule got wrong — it said "already counted" and left the count on
        // the day it was first placed, so it aged out of the window while the member kept going.
        assert.deepEqual(rollingMove(now.getTime() - 10 * DAY, now), { add: '2026-06-15', remove: '2026-06-05' });
        assert.deepEqual(rollingMove(now.getTime() - DAY, now), { add: '2026-06-15', remove: '2026-06-14' });
    });
    test('the window\'s oldest day is still inside it — its count is taken back', () => {
        assert.deepEqual(rollingMove(now.getTime() - (ROLLING_WINDOW_DAYS - 1) * DAY, now),
            { add: '2026-06-15', remove: '2026-05-17' });
    });
    test('a day that has LEFT the window is not taken back — it no longer counts, and may be pruned', () => {
        assert.deepEqual(rollingMove(now.getTime() - ROLLING_WINDOW_DAYS * DAY, now), { add: '2026-06-15', remove: null });
        assert.deepEqual(rollingMove(now.getTime() - 90 * DAY, now), { add: '2026-06-15', remove: null });
    });
    test('a flag from the FUTURE (a clock put back) takes nothing back: that day is not in the window', () => {
        assert.deepEqual(rollingMove(now.getTime() + 3 * DAY, now), { add: '2026-06-15', remove: null });
    });
    test('summing the moves keeps one count per account-device, on its latest day', () => {
        // Play a weekly member through two months: whatever day it is, the window holds exactly one.
        /** @type {Record<string, number>} */
        const daily = {};
        let flag = 0;
        for (let d = 0; d < 63; d += 7) {
            const at = new Date(2026, 4, 1 + d, 9);
            const m = rollingMove(flag, at);
            if (m) { daily[m.add] = (daily[m.add] || 0) + 1; if (m.remove) daily[m.remove] -= 1; flag = at.getTime(); }
            assert.equal(sumDailyWindow(daily, at), 1, `day ${d}`);
            // …and still one on every day until 30 days after the last open.
            assert.equal(sumDailyWindow(daily, new Date(2026, 4, 1 + d + 6, 9)), 1, `day ${d + 6}`);
        }
    });
});

describe('recentDayKeys', () => {
    test('returns `days` keys, today first, descending and contiguous', () => {
        const now = new Date(2026, 5, 3); // 3 Jun 2026
        const keys = recentDayKeys(now, 5);
        assert.deepEqual(keys, ['2026-06-03', '2026-06-02', '2026-06-01', '2026-05-31', '2026-05-30']);
    });
    test('defaults to the 30-day window length', () => {
        assert.equal(recentDayKeys(new Date(2026, 5, 15)).length, ROLLING_WINDOW_DAYS);
    });
});

describe('sumDailyWindow', () => {
    const now = new Date(2026, 5, 30); // 30 Jun 2026
    test('sums only buckets inside the window', () => {
        const daily = {
            '2026-06-30': 3,
            '2026-06-15': 2,
            '2026-06-01': 1,
            '2026-05-15': 9, // 46 days ago — outside the 30-day window
        };
        assert.equal(sumDailyWindow(daily, now), 6);
    });
    // Any signed-in session writes these values and the rules cannot check them (KNOWN_LIMITATIONS → "Analytics
    // dynamic-map values can be forged"): `Number()` read `true` as 1, `"7"` as 7, and two 1e308s summed to "∞".
    test('a value no real counter could hold counts as zero — a string, a boolean, a fraction, an absurd size', () => {
        assert.equal(sumDailyWindow({ '2026-06-30': 'x', '2026-06-29': 4 }, now), 4);
        assert.equal(sumDailyWindow({ '2026-06-30': true, '2026-06-29': '7', '2026-06-28': 2.5, '2026-06-27': 4 }, now), 4);
        assert.equal(sumDailyWindow({ '2026-06-30': 1e308, '2026-06-29': 1e308, '2026-06-28': 4 }, now), 4, 'never "∞"');
    });
    test('empty map sums to 0', () => {
        assert.equal(sumDailyWindow({}, now), 0);
    });
    test('never below zero — a moved count whose +1 was lost leaves only its -1 behind', () => {
        assert.equal(sumDailyWindow({ '2026-06-20': -1 }, now), 0);
        assert.equal(sumDailyWindow({ '2026-06-20': -1, '2026-06-29': 3 }, now), 2);
    });
});

describe('orderPageCounts', () => {
    test('sorts by count desc, then page name asc for stability', () => {
        const out = orderPageCounts({ paycalc: 5, admin: 5, calendar: 12, links: 1 });
        assert.deepEqual(out, [
            { page: 'calendar', count: 12 },
            { page: 'admin',    count: 5 },
            { page: 'paycalc',  count: 5 },
            { page: 'links',    count: 1 },
        ]);
    });
    test('reads only a whole-number count, and tolerates empty input', () => {
        assert.deepEqual(orderPageCounts({ a: '3', b: true, c: 1e308, d: 2 }).map(r => [r.page, r.count]),
            [['d', 2], ['a', 0], ['b', 0], ['c', 0]], 'a forged value is a quiet zero, never a bar or "∞"');
        assert.deepEqual(orderPageCounts({}), []);
        assert.deepEqual(orderPageCounts(/** @type {any} */ (undefined)), []);
    });
});

describe('staleDailyKeys', () => {
    test('returns keys outside the retention window', () => {
        const now = new Date(2026, 5, 30);
        const daily = {
            '2026-06-30': 1, // today — keep
            '2026-06-01': 1, // 29 days ago — keep
            '2026-04-01': 1, // ~90 days ago — stale
            '2026-05-10': 1, // 51 days ago — stale
        };
        const stale = staleDailyKeys(daily, now).sort();
        assert.deepEqual(stale, ['2026-04-01', '2026-05-10']);
    });
    test('nothing stale when all within retention', () => {
        const now = new Date(2026, 5, 30);
        assert.deepEqual(staleDailyKeys({ '2026-06-30': 1, '2026-06-29': 2 }, now), []);
    });
    // The prune's `now` is a LOWER bound on the server's clock (analytics-client.js), so the true date may
    // already be the next one: a later day is never stale (whole-app check, 17 Nov 2026). Only an older
    // day goes — and a key that is not a day at all, which nothing counts.
    test('a day after `now` is kept, today\'s included — the true date may already be the next one', () => {
        const now = new Date(2026, 10, 17, 23, 30);
        assert.deepEqual(staleDailyKeys({ '2026-11-18': 1, '2026-12-25': 1, '2026-11-17': 1 }, now), []);
    });
    test('a key that is not a day is still swept', () => {
        assert.deepEqual(staleDailyKeys({ 'junk': 1, '2026-11-17': 1 }, new Date(2026, 10, 17)), ['junk']);
    });
});

describe('storedCount — the one reading of a forgeable counter (perf-stats.js reads through it too)', () => {
    test('a whole number within reach of a real count, either sign; anything else 0', () => {
        assert.equal(storedCount(7), 7);
        assert.equal(storedCount(-1), -1, 'a moved count\'s -1 is a real value');
        for (const v of ['7', true, 2.5, 1e308, -1e308, NaN, Infinity, null, undefined, {}]) assert.equal(storedCount(v), 0, String(v));
    });
});

// The Error Log's context records the address as a label (error-reporter.js).
describe('origin labels', () => {
    test('each served address maps to a short stable label', () => {
        assert.equal(originLabel('myb-roster.web.app'), 'web');
        assert.equal(originLabel('garethdavidmiller.github.io'), 'pages');
        assert.equal(originLabel('myb-roster.firebaseapp.com'), 'fb');
    });
    test('anything else is "other" — never a raw hostname', () => {
        assert.equal(originLabel('localhost'), 'other');
        assert.equal(originLabel('roster.chilternrailways.co.uk'), 'other');
        assert.equal(originLabel(''), 'other');
        assert.equal(originLabel(undefined), 'other');
    });
    test('matching is case-insensitive and exact — a look-alike host is not "web"', () => {
        assert.equal(originLabel('MYB-Roster.Web.App'), 'web');
        assert.equal(originLabel('evil-myb-roster.web.app.example.com'), 'other');
    });
});
