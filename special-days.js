// @ts-check
// special-days.js — the days the app marks: bank holidays, Easter, Christmas Day, paydays and pay cut-offs, and the
// badge each one wears. Worked out per year on first use and cached.
//
// IT NEVER IMPORTS roster-data.js: the roster asks it (a fixed line can rest on bank holidays), so the four settings the
// sums need are here. The 25 and 26 December REST DAY rule is the roster's own, `isChristmasRD` in roster-data.js.

import { formatISO } from './date-format.js';

/** The first and last year the app shows; every page reads them as CONFIG.MIN_YEAR and CONFIG.MAX_YEAR. */
export const MIN_YEAR = 2024;
// Extend to 2032+ by end of 2028, checking SPECIAL_BANK_HOLIDAYS for the new years first. A Boxing Day worked in
// this year earns a day in the NEXT year's allowance, which no screen opens until this is raised; past 2032, see
// the payday note above getPaydaysAndCutoffs.
export const MAX_YEAR = 2030;

/** A known payday, and the days between two. The server's copies are generated from these (functions/roster-members.json). */
export const FIRST_PAYDAY = new Date(2026, 1, 13, 12, 0, 0);   // Feb 13, 2026
export const PAYDAY_INTERVAL_DAYS = 28;

/**
 * Easter Sunday by the Computus algorithm — the one copy.
 * @param {number} year
 * @returns {Date}
 */
export function computeEaster(year) {
    const a = year % 19;
    const b = Math.floor(year / 100);
    const c = year % 100;
    const d = Math.floor(b / 4);
    const e = b % 4;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4);
    const k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31) - 1;
    const day   = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(year, month, day);
}

// ── SPECIAL (ONE-OFF) BANK HOLIDAYS ── Government-announced extras, e.g. { year: 2023, month: 5, day: 8 } (month
// 1-based). None scheduled for 2024–2030; the gov.uk check is a yearly row in MAINTENANCE_CALENDAR.md.
/** @type {Array<any>} */
const SPECIAL_BANK_HOLIDAYS = [
    // Add announced ones here.
];

/** The year's bank holidays (England & Wales); [] outside MIN_YEAR–MAX_YEAR. @param {number} year */
function calculateBankHolidays(year) {
    if (year < MIN_YEAR || year > MAX_YEAR) {
        console.warn(`[special-days] calculateBankHolidays: year ${year} is outside supported range (${MIN_YEAR}–${MAX_YEAR}). Returning empty list.`);
        return [];
    }
    const holidays = [];

    // New Year's Day (or substitute if weekend)
    let newYear = new Date(year, 0, 1);
    if      (newYear.getDay() === 0) holidays.push(new Date(year, 0, 2)); // Sun → Mon
    else if (newYear.getDay() === 6) holidays.push(new Date(year, 0, 3)); // Sat → Mon
    else                             holidays.push(newYear);

    const easter = computeEaster(year);

    // Good Friday
    const goodFriday = new Date(easter);
    goodFriday.setDate(easter.getDate() - 2);
    holidays.push(goodFriday);

    // Easter Monday
    const easterMonday = new Date(easter);
    easterMonday.setDate(easter.getDate() + 1);
    holidays.push(easterMonday);

    // Early May Bank Holiday (first Monday in May)
    const mayFirst    = new Date(year, 4, 1);
    const mayFirstDay = mayFirst.getDay();
    holidays.push(new Date(year, 4, 1 + (mayFirstDay === 0 ? 1 : mayFirstDay === 1 ? 0 : 8 - mayFirstDay)));

    // Spring Bank Holiday (last Monday in May)
    const mayLast    = new Date(year, 5, 0);
    const mayDaysBack = (mayLast.getDay() + 6) % 7;
    holidays.push(new Date(year, 4, mayLast.getDate() - mayDaysBack));

    // Summer Bank Holiday (last Monday in August)
    const augLast    = new Date(year, 8, 0);
    const augDaysBack = (augLast.getDay() + 6) % 7;
    holidays.push(new Date(year, 7, augLast.getDate() - augDaysBack));

    // Christmas Day and Boxing Day (with weekend substitutes)
    // Sat 25: Christmas sub → Mon 27, Boxing Day (Sun 26) sub → Tue 28  ⇒ {27, 28}
    // Sun 25: Boxing Day is Mon 26 (its own holiday, no sub), Christmas sub → Tue 27  ⇒ {26, 27}
    //   (NOT {27, 28}: do not lump Sunday into the Saturday branch; first matters in 2033.)
    // Fri 25: Christmas stays Fri 25, Boxing Day (Sat 26) sub → Mon 28
    const xmasDay = new Date(year, 11, 25).getDay();
    if (xmasDay === 6) {          // Saturday
        holidays.push(new Date(year, 11, 27));
        holidays.push(new Date(year, 11, 28));
    } else if (xmasDay === 0) {   // Sunday
        holidays.push(new Date(year, 11, 26));
        holidays.push(new Date(year, 11, 27));
    } else if (xmasDay === 5) {
        holidays.push(new Date(year, 11, 25));
        holidays.push(new Date(year, 11, 28));
    } else {
        holidays.push(new Date(year, 11, 25));
        holidays.push(new Date(year, 11, 26));
    }

    SPECIAL_BANK_HOLIDAYS
        .filter(bh => bh.year === year)
        .forEach(bh => holidays.push(new Date(year, bh.month - 1, bh.day)));

    return holidays;
}

// _bhSetCache holds a Set of ISO strings: the membership check is on the calendar render's hot path.
const _bankHolidaysCache = new Map();
const _bhSetCache = new Map();
const _easterSundaySetCache = new Map();
/** @param {number} year */
export function getBankHolidays(year) {
    if (!_bankHolidaysCache.has(year)) _bankHolidaysCache.set(year, calculateBankHolidays(year));
    return _bankHolidaysCache.get(year);
}

/** @param {number} year */
function _getBhSet(year) {
    if (!_bhSetCache.has(year)) {
        _bhSetCache.set(year, new Set(getBankHolidays(year).map(formatISO)));
    }
    return _bhSetCache.get(year);
}

/** @param {number} year */
function _getEasterSundaySet(year) {
    if (!_easterSundaySetCache.has(year)) {
        // Never inferred from a Monday bank holiday: a one-off Monday in March or April would mark a false Easter
        // Sunday.
        _easterSundaySetCache.set(year, new Set([formatISO(computeEaster(year))]));
    }
    return _easterSundaySetCache.get(year);
}

/** @param {Date} date */
export function isBankHoliday(date) {
    return _getBhSet(date.getFullYear()).has(formatISO(date));
}

/** Dec 25 only: the 🎄 decoration. @param {Date} date */
export function isChristmasDay(date) {
    return date.getMonth() === 11 && date.getDate() === 25;
}

/** The 🐣 decoration. @param {Date} date */
export function isEasterSunday(date) {
    return _getEasterSundaySet(date.getFullYear()).has(formatISO(date));
}

// Paydays and cut-offs. A year's list holds the paydays that FALL in it; from payday 6 Jan 2034 its cut-off is in the
// year BEFORE, where isCutoffDate and paydayForCutoff cannot see it. Beyond MAX_YEAR, so left alone;
// special-days.test.mjs fails the day MAX_YEAR reaches 2033.
const _paydayCache = new Map();
const _paydaySetCache = new Map();
const _cutoffSetCache = new Map();
/** @param {number} year */
export function getPaydaysAndCutoffs(year) {
    if (year < MIN_YEAR) return { paydays: [], cutoffs: [] };
    if (!_paydayCache.has(year)) {
        const paydays = [];
        const cutoffs = [];
        const msPerDay = 24 * 60 * 60 * 1000;
        const jan1 = new Date(year, 0, 1, 12, 0, 0);
        const daysSinceFirst   = Math.floor((+jan1 - +FIRST_PAYDAY) / msPerDay);
        const cyclesSinceFirst = Math.floor(daysSinceFirst / PAYDAY_INTERVAL_DAYS);
        let currentMs = FIRST_PAYDAY.getTime()
            + cyclesSinceFirst * PAYDAY_INTERVAL_DAYS * msPerDay;

        // A misconfigured FIRST_PAYDAY must not loop for ever.
        let advanceGuard = 0;
        while (new Date(currentMs).getFullYear() < year) {
            currentMs += PAYDAY_INTERVAL_DAYS * msPerDay;
            if (++advanceGuard > 1000) {
                console.warn('[special-days] getPaydaysAndCutoffs: exceeded loop guard advancing to year', year, '— check FIRST_PAYDAY in special-days.js.');
                break;
            }
        }

        let cycleGuard = 0;
        while (new Date(currentMs).getFullYear() === year) {
            if (++cycleGuard > 100) {
                console.warn('[special-days] getPaydaysAndCutoffs: exceeded cycle guard for year', year, '— check PAYDAY_INTERVAL_DAYS in special-days.js.');
                break;
            }
            const raw = new Date(currentMs);
            let payday = new Date(raw.getFullYear(), raw.getMonth(), raw.getDate(), 12, 0, 0);
            while (isBankHoliday(payday)) payday.setDate(payday.getDate() - 1);
            paydays.push(payday);

            // The most recent Saturday before payday
            const cutoff = new Date(payday);
            const daysBackToSaturday = [1, 2, 3, 4, 5, 6, 0];
            cutoff.setDate(payday.getDate() - daysBackToSaturday[payday.getDay()]);
            cutoffs.push(cutoff);

            currentMs += PAYDAY_INTERVAL_DAYS * msPerDay;
        }
        _paydayCache.set(year, { paydays, cutoffs });
    }
    return _paydayCache.get(year);
}

/** @param {number} year */
function _getPaydaySet(year) {
    if (!_paydaySetCache.has(year)) {
        _paydaySetCache.set(year, new Set(getPaydaysAndCutoffs(year).paydays.map(formatISO)));
    }
    return _paydaySetCache.get(year);
}

/** @param {number} year */
function _getCutoffSet(year) {
    if (!_cutoffSetCache.has(year)) {
        _cutoffSetCache.set(year, new Set(getPaydaysAndCutoffs(year).cutoffs.map(formatISO)));
    }
    return _cutoffSetCache.get(year);
}

/**
 * The ISO payday paired with a cut-off, or null. Pair by index, never a fixed offset: paydays shift back over bank
 * holidays.
 * @param {string} cutoffIso "YYYY-MM-DD"
 * @returns {string|null}
 */
export function paydayForCutoff(cutoffIso) {
    const { paydays, cutoffs } = getPaydaysAndCutoffs(Number(cutoffIso.slice(0, 4)));
    const idx = cutoffs.findIndex((/** @type {Date} */ c) => formatISO(c) === cutoffIso);
    return idx !== -1 ? formatISO(paydays[idx]) : null;
}

/** @param {Date} date */
export function isPayday(date) {
    return _getPaydaySet(date.getFullYear()).has(formatISO(date));
}

/** @param {Date} date */
export function isCutoffDate(date) {
    return _getCutoffSet(date.getFullYear()).has(formatISO(date));
}

// ── SPECIAL DAY BADGES ──

/** @param {Date} date */
export function getSpecialDayBadges(date) {
    const badges = [];
    // WORDED EXACTLY AS `dayMarkers` (calendar-renderer.js) words them, in sentence case. NOT the payslip's "Bank
    // Holiday Rostered": that is a line name.
    if (isBankHoliday(date))   badges.push({ icon: '⭐', title: 'Bank holiday' });
    if (isCutoffDate(date))    badges.push({ icon: '✂️', title: 'Pay cut-off' });
    if (isPayday(date))        badges.push({ icon: '💷', title: 'Payday' });
    if (isChristmasDay(date))  badges.push({ icon: '🎄', title: 'Christmas Day' });
    if (isEasterSunday(date))  badges.push({ icon: '🐣', title: 'Easter Sunday' });
    return badges;
}
