'use strict';

/**
 * functions/pay-cycle.js — is today the four-weekly pay cut-off? Asked by the scheduled pay reminder (documents.js); whom
 * it reaches is pay-reminder.js. Requires no Firebase. Held to the browser's cycle by payday-cutoff-parity.test.mjs.
 */

/** The cycle's anchor payday and length, GENERATED from CONFIG (roster-data.js) by `npm run generate:roster-members`:
 *  never written here. */
const PAY_CYCLE = require('./roster-members.json').payCycle;

/** True on a pay cut-off day, the Saturday before payday: isCutoffDate() in roster-data.js.
 *  @param {Date} date midnight local @returns {boolean} */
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
