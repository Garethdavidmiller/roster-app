'use strict';

/**
 * functions/pay-cycle.js — is today the four-weekly pay cut-off? Asked by the scheduled pay reminder (documents.js); whom
 * it reaches is pay-reminder.js. Requires no Firebase. Held to the browser's cycle by payday-cutoff-parity.test.mjs.
 */

/**
 * The pay cycle's anchor payday and length — GENERATED into roster-members.json from CONFIG.FIRST_PAYDAY and
 * CONFIG.PAYDAY_INTERVAL_DAYS (roster-data.js). Never write them here: change CONFIG and run `npm run
 * generate:roster-members`.
 */
const PAY_CYCLE = require('./roster-members.json').payCycle;

/**
 * True on a pay cutoff day (the Saturday before payday). Mirrors isCutoffDate() in roster-data.js.
 * @param {Date} date - midnight local date to check
 * @returns {boolean}
 */
function isPayCutoffDay(date) {
    // Anchored in UTC, so the arithmetic is correct on any server timezone.
    const [anchorY, anchorM, anchorD] = String(PAY_CYCLE.firstPayday).split('-').map(Number);
    const FIRST_PAYDAY_MS = Date.UTC(anchorY, anchorM - 1, anchorD, 12, 0, 0); // the anchor payday, noon UTC
    const INTERVAL_DAYS   = PAY_CYCLE.intervalDays;
    const MS_PER_DAY      = 86_400_000;
    // The CALENDAR day at noon UTC, from the input's local parts (the caller builds `date` locally).
    const dayNoonUtc = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0);
    // The Saturday before a Friday payday.
    const candidate = dayNoonUtc + 6 * MS_PER_DAY;
    const diff = candidate - FIRST_PAYDAY_MS;
    // abs, so the cycle is found before the anchor too.
    return Math.round(Math.abs(diff) / MS_PER_DAY) % INTERVAL_DAYS === 0;
}

module.exports = { isPayCutoffDay };
