// @ts-check
/**
 * usage-stats.js — pure date-bucketing + aggregation for anonymous usage analytics.
 *
 * No DOM, no Firebase: the "humble object" core shared by the usage helpers in analytics-client.js
 * (re-exported by firebase-client.js) and the client-side dedup decisions in usage-reporter.js, so the policy
 * (which day buckets count, when an account is re-counted, how page counts order, which daily keys are stale)
 * is unit-testable. Tested by usage-stats.test.mjs.
 *
 * Privacy: every metric here is an anonymous integer count. "Active accounts" are deduped on the client
 * (usage-reporter.js), so the server never stores who was active — only how many. No member identity in any
 * value this module touches.
 */

/** Rolling window (days) for the "active accounts in the last N days" metric. */
export const ROLLING_WINDOW_DAYS = 30;
/** Daily counter buckets older than this are pruned (a few days of slack over the window). */
export const DAILY_RETENTION_DAYS = 35;

/** No real month holds more than this under one counter key at one depot — the busiest measured is a few
 *  thousand. */
const COUNT_MAX = 1_000_000;

/**
 * A stored counter value, or 0 for anything a real counter could not hold. The VALUES in `analytics/*` are written
 * by any signed-in session and the rules cannot check them (KNOWN_LIMITATIONS → "Analytics dynamic-map values can
 * be forged"): `Number()` reads `true` as 1, `"7"` as 7 and 1e308 as a count, and two of those summed to "∞". A
 * counter only ever holds a whole number. NEGATIVE is allowed: a moved count's `-1` can outlive a lost `+1`
 * (`sumDailyWindow`); perf-stats.js, whose counters only ever go up, takes 0 for one.
 * @param {unknown} raw @returns {number}
 */
export function storedCount(raw) {
    return typeof raw === 'number' && Number.isInteger(raw) && Math.abs(raw) <= COUNT_MAX ? raw : 0;
}

/** "YYYY-MM" for a Date (local time). @param {Date} d */
export function monthKey(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * "YYYY-MM" for the calendar month BEFORE the given date — the Operations cards' "last month". Crosses the
 * year boundary because `new Date(y, -1, 1)` rolls the year back.
 * @param {Date} d
 */
export function prevMonthKey(d) {
    return monthKey(new Date(d.getFullYear(), d.getMonth() - 1, 1));
}

/** "YYYY-MM-DD" for a Date (local time). @param {Date} d */
export function dayKey(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Should this account be counted toward the current calendar month yet?
 * @param {string|null} lastCountedMonth - the "YYYY-MM" last recorded for this account on this device
 * @param {Date} now
 */
export function shouldCountMonth(lastCountedMonth, now) {
    return lastCountedMonth !== monthKey(now);
}

/**
 * Where this account-device's ONE rolling-window count should sit after an open now.
 *
 * Each account-device holds a single +1 in the daily buckets, so summing over the window counts it at most
 * once — once PER DEVICE (storage belongs to an address), never a headcount: one person on two devices counts
 * twice.
 *
 * ── WHY THE COUNT MOVES ─────────────────────────────────────────────────────────────────
 * A +1 frozen on the day an account-device was first seen sums FIRST-seen days, and missed anyone whose +1
 * had aged out while they kept using the app (about 1 in 5 monthly users, simulated). So every open on a new day MOVES the +1 to today:
 * the window holds each account-device once, on its LATEST active day, which is what "active in the last 30
 * days" says.
 *
 * At most one write per account-device per day. The device flag means when the count was last placed, so the
 * day it names is the day its +1 sits on.
 * @param {number} lastCountedMs - epoch ms the count was last placed on this device (NaN/0 if never)
 * @param {Date} now
 * @param {number} [windowDays]
 * @returns {{ add: string, remove: string|null }|null} null when today already holds the count.
 *   `remove` is the day to take it back from — only while that day is INSIDE the window: a day that
 *   has left it no longer counts toward the figure, and may already have been pruned, where a
 *   decrement would recreate the key at -1.
 */
export function rollingMove(lastCountedMs, now, windowDays = ROLLING_WINDOW_DAYS) {
    const add = dayKey(now);
    if (!lastCountedMs || Number.isNaN(lastCountedMs)) return { add, remove: null };
    const last = dayKey(new Date(lastCountedMs));
    if (last === add) return null;
    return { add, remove: recentDayKeys(now, windowDays).includes(last) ? last : null };
}

/**
 * The day-keys covering the last `days` days, ending today (inclusive), newest first.
 * @param {Date} now
 * @param {number} [days]
 * @returns {string[]}
 */
export function recentDayKeys(now, days = ROLLING_WINDOW_DAYS) {
    const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const out = [];
    for (let i = 0; i < days; i++) {
        const d = new Date(base);
        d.setDate(base.getDate() - i);
        out.push(dayKey(d));
    }
    return out;
}

/**
 * Sum of the daily counters over the rolling window — the "active accounts in the last N days" figure.
 *
 * Never below zero. A count MOVES by a -1 on its old day and a +1 on today (`rollingMove`); if the original
 * +1 was ever lost, the -1 lands on a day that never had it and the total reads one short until that day
 * leaves the window — the right direction to fail in; a negative total is not a figure.
 * @param {Record<string, any>} daily
 * @param {Date} now
 * @param {number} [days]
 */
export function sumDailyWindow(daily, now, days = ROLLING_WINDOW_DAYS) {
    return Math.max(0, recentDayKeys(now, days).reduce((sum, k) => sum + storedCount(daily?.[k]), 0));
}

/**
 * Page-view counts → [{ page, count }] sorted by count desc, then page name asc (so equal counts don't
 * reshuffle).
 * @param {Record<string, any>} counts
 * @returns {Array<{page: string, count: number}>}
 */
export function orderPageCounts(counts) {
    return Object.entries(counts || {})
        .map(([page, count]) => ({ page, count: Math.max(0, storedCount(count)) }))
        .sort((a, b) => b.count - a.count || a.page.localeCompare(b.page));
}

/**
 * The first day the retention window keeps — every day key older than it is stale.
 * @param {Date} now @param {number} keepDays
 */
function oldestKeptDay(now, keepDays) {
    return recentDayKeys(now, keepDays)[keepDays - 1];
}

/**
 * Daily counter keys outside the retention window — safe to prune.
 *
 * ONLY KEYS OLDER THAN THE WINDOW, and keys that are not a day at all. `now` is the server's time as far as
 * analytics-client.js can prove it — a LOWER bound, the true date may already be the next day — so a key at
 * or after the window's first day is never stale, whatever `now` reads (a fast admin clock once deleted the
 * whole live window).
 * @param {Record<string, any>} daily
 * @param {Date} now
 * @param {number} [keepDays]
 * @returns {string[]}
 */
export function staleDailyKeys(daily, now, keepDays = DAILY_RETENTION_DAYS) {
    const oldest = oldestKeptDay(now, keepDays);
    return Object.keys(daily || {}).filter(k => !/^\d{4}-\d{2}-\d{2}$/.test(k) || k < oldest);
}

/**
 * The address a hostname belongs to, as a short STABLE LABEL — never the raw hostname. The Error Log's context
 * (error-reporter.js) records it, so a report from the GitHub Pages copy — still reachable, from 18 Dec 2026, only
 * by a browser holding Pay Calculator figures there (mirror-gate.js) — is told apart.
 * @param {string} hostname `location.hostname`
 * @returns {'web'|'pages'|'fb'|'other'}
 */
export function originLabel(hostname) {
    const h = String(hostname || '').toLowerCase();
    if (h === 'myb-roster.web.app')          return 'web';
    if (h === 'garethdavidmiller.github.io') return 'pages';
    if (h === 'myb-roster.firebaseapp.com')  return 'fb';
    return 'other';
}
