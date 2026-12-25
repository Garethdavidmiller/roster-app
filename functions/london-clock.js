'use strict';

/**
 * functions/london-clock.js — the London day of an instant, and whole-day arithmetic on ISO dates.
 *
 * **This module requires nothing** — no Firebase, no date library, no sibling — so the DST pathologies are tested at
 * the minute either side of a transition in `test:hygiene`, with no install. `london-clock.test.mjs` asserts it.
 *
 * NOT HERE: the HOURS that matter to a feature (a deadline, a retention boundary, a scheduler's run) and the
 * Sunday→Saturday ROSTER week, which are this depot's choices, not facts about the timezone. The line to hold: if
 * changing it would change what the app PROMISES somebody, it is not clock code.
 */


const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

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
    londonIsoDate,
    isValidIsoDate,
    isoDayOfWeek,
    addDays,
};
