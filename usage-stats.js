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
 * once — once PER DEVICE AND ADDRESS, never a headcount: one person on two devices counts twice, and somebody
 * using both addresses appears in both.
 *
 * ── WHY THE COUNT MOVES ─────────────────────────────────────────────────────────────────
 * A +1 frozen on the day an account-device was first seen sums FIRST-seen days, and missed anyone whose +1
 * had aged out while they kept using the app (about 1 in 5 monthly users, simulated) — under-reading the
 * figure that decides when the old address can be retired. So every open on a new day MOVES the +1 to today:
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
    return Math.max(0, recentDayKeys(now, days).reduce((sum, k) => sum + (Number(daily[k]) || 0), 0));
}

/**
 * Page-view counts → [{ page, count }] sorted by count desc, then page name asc (so equal counts don't
 * reshuffle).
 * @param {Record<string, any>} counts
 * @returns {Array<{page: string, count: number}>}
 */
export function orderPageCounts(counts) {
    return Object.entries(counts || {})
        .map(([page, count]) => ({ page, count: Number(count) || 0 }))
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

// ── ORIGIN / MIGRATION TRACKING ──────────────────────────────────────
// The app is served from TWO addresses during the move off the GitHub Pages mirror. These helpers key the
// anonymous per-origin counters in `analytics/origins`.

/**
 * The address a hostname belongs to, as a short STABLE LABEL — never the raw hostname: a `.` in a Firestore
 * map key is a field-path hazard (the trap `perfSampleKey` sanitises for); the key space stays bounded; and a
 * future custom domain is one line here rather than a broken chart.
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

/** Every label `originLabel` can return. A new address adds its label here as well as above —
 *  `summariseOrigins` reads anything else as 'other', and usage-stats.test.mjs checks the two agree. */
const ORIGIN_LABELS = Object.freeze(['web', 'pages', 'fb', 'other']);

/**
 * Key for the "an account used this address today" counter, and — with `pwa` — the "…from the INSTALLED app"
 * counter. Two counters, because they are deduped INDEPENDENTLY: someone whose first open in the window was a
 * browser tab must still be counted as installed when they later open the installed app.
 * @param {string} day `dayKey(now)`
 * @param {string} origin an `originLabel` value
 * @param {boolean} [installed] true for the installed-app counter
 */
export function originKey(day, origin, installed = false) {
    return `${day}|${origin}${installed ? '|pwa' : ''}`;
}

/**
 * Split an origin key back into its parts. Null for anything unparseable, so a stray key can never be counted
 * as a date.
 * @param {string} key
 * @returns {{ day: string, origin: string, installed: boolean }|null}
 */
export function parseOriginKey(key) {
    const parts = String(key).split('|');
    if (parts.length < 2 || parts.length > 3) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(parts[0])) return null;
    if (parts.length === 3 && parts[2] !== 'pwa') return null;
    return { day: parts[0], origin: parts[1], installed: parts.length === 3 };
}

/**
 * Roll the per-day origin counters up into the migration picture for the rolling window.
 *
 * `accounts` is an account-DEVICE signal, not a headcount (one +1 per address, on its latest active day —
 * `rollingMove`). `installed` is the same rule for opens of the INSTALLED app, so a subset of `accounts`.
 *
 * Each row is clamped: never below zero, and `installed` never above `accounts` (a lost write's -1,
 * `sumDailyWindow`). A row with nobody left on it is dropped.
 *
 * A LABEL NO WRITER USES COUNTS AS 'other'. Any signed-in session writes the keys, and an origin of
 * `__proto__` once gave every object on the admin's page `accounts: NaN`. The accumulator has no prototype,
 * and only `originLabel`'s labels reach a row, so nothing the Usage card looks up can be an inherited name.
 * @param {Record<string, any>} daily the `analytics/origins` daily map
 * @param {Date} now
 * @param {number} [days]
 * @returns {Array<{ origin: string, accounts: number, installed: number }>} busiest first
 */
export function summariseOrigins(daily, now, days = ROLLING_WINDOW_DAYS) {
    const win = new Set(recentDayKeys(now, days));
    /** @type {Record<string, { origin: string, accounts: number, installed: number }>} */
    const out = Object.create(null);
    for (const [key, value] of Object.entries(daily || {})) {
        const p = parseOriginKey(key);
        if (!p || !win.has(p.day)) continue;
        const origin = ORIGIN_LABELS.includes(p.origin) ? p.origin : 'other';
        const row = out[origin] || (out[origin] = { origin, accounts: 0, installed: 0 });
        row[p.installed ? 'installed' : 'accounts'] += Number(value) || 0;
    }
    return Object.values(out)
        .map(r => {
            const accounts = Math.max(0, r.accounts);
            return { origin: r.origin, accounts, installed: Math.min(accounts, Math.max(0, r.installed)) };
        })
        .filter(r => r.accounts > 0)
        .sort((a, b) => b.accounts - a.accounts || a.origin.localeCompare(b.origin));
}

/**
 * Origin keys outside the retention window, pruned by the Operations card exactly as the daily buckets are
 * (`staleDailyKeys` says why). Unparseable keys are ALSO returned: `summariseOrigins` would ignore them for
 * ever, so sweeping them keeps the doc bounded.
 * @param {Record<string, any>} daily
 * @param {Date} now
 * @param {number} [keepDays]
 */
export function staleOriginKeys(daily, now, keepDays = DAILY_RETENTION_DAYS) {
    const oldest = oldestKeptDay(now, keepDays);
    return Object.keys(daily || {}).filter(k => {
        const p = parseOriginKey(k);
        return !p || p.day < oldest;
    });
}
