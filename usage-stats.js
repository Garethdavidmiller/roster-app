// @ts-check
/**
 * usage-stats.js — pure date-bucketing and aggregation for anonymous usage analytics. No DOM, no Firebase. Used by
 * analytics-client.js and by usage-reporter.js's client-side dedup.
 *
 * Privacy: every metric here is an anonymous integer count. "Active accounts" are deduped on the client, so the
 * server never stores who was active, only how many.
 */

import { CONFIG } from './roster-data.js';

/**
 * Is this load left out of every count? The master admin's always: they test the app. Another admin's on Operations alone:
 * they use the rest of the app as staff do (owner decision). Asked by usage-reporter.js and perf-reporter.js; the server's own count of
 * people is `getSignInStats`.
 * @param {string|null|undefined} signedIn @param {string} [page] the page id
 */
export function leftOutOfCounts(signedIn, page = '') {
    return !!signedIn && (signedIn === CONFIG.MASTER_ADMIN || (page === 'operations' && CONFIG.ADMIN_NAMES.includes(signedIn)));
}

/** Rolling window (days) for the "active accounts" metric. */
export const ROLLING_WINDOW_DAYS = 30;
/** Daily counter buckets older than this are pruned (a few days of slack over the window). */
const DAILY_RETENTION_DAYS = 35;

/** No real month holds more than this under one counter key at one depot. */
const COUNT_MAX = 1_000_000;

/**
 * A stored counter value, or 0 for anything a real counter could not hold. The VALUES in `analytics/*` are written by
 * any signed-in session and the rules cannot check them (KNOWN_LIMITATIONS → "Analytics dynamic-map values can be
 * forged"): `Number()` would read `true` as 1 and 1e308 as a count. NEGATIVE is allowed: a moved count's `-1` can
 * outlive a lost `+1` (`sumDailyWindow`).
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
 * "YYYY-MM" for the calendar month BEFORE the given date. Crosses the year boundary: `new Date(y, -1, 1)` rolls the
 * year back.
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
 * Each account-device holds a single +1 in the daily buckets, so summing over the window counts it at most once —
 * once PER DEVICE (storage belongs to an address), never a headcount.
 *
 * ── WHY THE COUNT MOVES ──
 * A +1 frozen on the day an account-device was first seen ages out while its member keeps using the app. So every
 * open on a new day MOVES it to today: the window holds each account-device once, on its LATEST active day, which is
 * what "active in the last 30 days" says.
 *
 * At most one write per account-device per day. The device flag says when the count was last placed, so the day it
 * names is the day its +1 sits on.
 * @param {number} lastCountedMs - epoch ms the count was last placed on this device (NaN/0 if never)
 * @param {Date} now
 * @param {number} [windowDays]
 * @returns {{ add: string, remove: string|null }|null} null when today already holds the count.
 *   `remove` is the day to take it back from, only while that day is INSIDE the window: an older day may already have
 *   been pruned, where a decrement would recreate the key at -1.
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
 * Sum of the daily counters over the rolling window. Never below zero: if a moved count's original +1 was lost, its
 * -1 lands on a day that never had it and the total reads one short until that day leaves the window, which is the
 * right direction to fail in.
 * @param {Record<string, any>} daily
 * @param {Date} now
 * @param {number} [days]
 */
export function sumDailyWindow(daily, now, days = ROLLING_WINDOW_DAYS) {
    return Math.max(0, recentDayKeys(now, days).reduce((sum, k) => sum + storedCount(daily?.[k]), 0));
}

/**
 * Page-view counts → [{ page, count }], count descending, then page name, so equal counts don't reshuffle.
 * @param {Record<string, any>} counts
 * @returns {Array<{page: string, count: number}>}
 */
export function orderPageCounts(counts) {
    return Object.entries(counts || {})
        .map(([page, count]) => ({ page, count: Math.max(0, storedCount(count)) }))
        .sort((a, b) => b.count - a.count || a.page.localeCompare(b.page));
}

/** The first day the retention window keeps. @param {Date} now @param {number} keepDays */
function oldestKeptDay(now, keepDays) {
    return recentDayKeys(now, keepDays)[keepDays - 1];
}

/**
 * Daily counter keys outside the retention window — safe to prune. ONLY KEYS OLDER THAN THE WINDOW, and keys that are
 * not a day at all. `now` is the server's time as far as analytics-client.js can prove it, a LOWER bound, so a key at
 * or after the window's first day is never stale, or a fast admin clock deletes the live window.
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
 * The address a hostname belongs to, as a short STABLE LABEL, never the raw hostname. The Error Log's context records
 * it (error-reporter.js), so a report from the GitHub Pages copy (mirror-gate.js) is told apart.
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
