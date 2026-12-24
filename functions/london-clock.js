'use strict';

/**
 * functions/london-clock.js — an ISO calendar date, and the instant it names in London.
 *
 * **This module requires nothing** — no Firebase, no date library, no sibling — so the DST pathologies are tested at
 * the minute either side of a transition in `test:hygiene`, with no install. `london-clock.test.mjs` asserts it.
 *
 * NOT HERE: the HOURS that matter to a feature (a deadline, a retention boundary, a scheduler's run) and the
 * Sunday→Saturday ROSTER week, which are this depot's choices, not facts about the timezone. The line to hold: if
 * changing it would change what the app PROMISES somebody, it is not clock code.
 */


const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The UTC offset Europe/London was on at a given instant, in minutes east of UTC (+0 GMT, +60 BST). From `Intl`, never
 * month arithmetic: a hand-coded "last Sunday in March/October" fails twice a year. Formatting the instant in London
 * and reading it back as though it were UTC gives the offset directly.
 * @param {number} utcMs
 * @returns {number} minutes
 */
function londonOffsetMinutes(utcMs) {
    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Europe/London',
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit',
        hourCycle: 'h23',
    }).formatToParts(new Date(utcMs));
    /** @type {Record<string,number>} */
    const f = {};
    for (const p of parts) if (p.type !== 'literal') f[p.type] = Number(p.value);
    // `h23` should never yield 24, but a runtime that does would silently shift the day.
    const hour = f.hour === 24 ? 0 : f.hour;
    const asIfUtc = Date.UTC(f.year, f.month - 1, f.day, hour, f.minute, f.second);
    return Math.round((asIfUtc - utcMs) / 60000);
}

/**
 * The epoch-ms instant of `hour:00:00` Europe/London on an ISO calendar date.
 *
 * NO PRODUCTION CALLER since the Overtime page was archived: it and `londonOffsetMinutes` are kept, tested, because
 * restoring Overtime is a revert of the archive commit (docs/archive/OVERTIME_AVAILABILITY.md), and its deadlines need
 * them back as they were.
 *
 * ── WHY TWO PASSES ──
 * At 00:00, 05:00 and 12:00, the hours Overtime used, ONE pass is already correct: the guess is at most 1h out, and the
 * UK moves its clocks at 01:00–02:00, so neither guess nor answer straddles a transition. The second pass is for the
 * NEXT hour somebody uses: at 01:00 on spring-forward, which does not exist, it resolves forward (to 02:00 BST) instead
 * of back into the previous day.
 *
 * ⚠️ **If you add an hour between 01:00 and 02:00, decide first** what a non-existent time (spring gap) and a doubled
 * time (autumn overlap) should mean for a DEADLINE.
 * @param {string} isoDate "YYYY-MM-DD"
 * @param {number} hour    0–23
 * @returns {number} epoch ms
 */
function londonTimestamp(isoDate, hour) {
    const [y, m, d] = isoDate.split('-').map(Number);
    const guess = Date.UTC(y, m - 1, d, hour, 0, 0);
    const firstPass = guess - londonOffsetMinutes(guess) * 60000;
    return guess - londonOffsetMinutes(firstPass) * 60000;
}

/** The ISO calendar date in Europe/London at a given instant. @param {number} utcMs @returns {string} */
function londonIsoDate(utcMs) {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date(utcMs));
    return parts;   // en-CA formats as YYYY-MM-DD
}

// ── Calendar helpers (pure date arithmetic, no timezone) ──

/**
 * Does this "YYYY-MM-DD" name a date that exists? The round-trip is the point: `2026-02-30` rolls into March.
 * @param {unknown} isoDate
 */
function isValidIsoDate(isoDate) {
    if (typeof isoDate !== 'string' || !ISO_DATE_RE.test(isoDate)) return false;
    const [y, m, d] = isoDate.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** Day of week for an ISO date, 0=Sunday…6=Saturday. @param {string} isoDate @returns {number} */
function isoDayOfWeek(isoDate) {
    const [y, m, d] = isoDate.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Shift an ISO date by whole days. @param {string} isoDate @param {number} days @returns {string} */
function addDays(isoDate, days) {
    const [y, m, d] = isoDate.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + days));
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

module.exports = {
    londonOffsetMinutes,
    londonTimestamp,
    londonIsoDate,
    isValidIsoDate,
    isoDayOfWeek,
    addDays,
};
