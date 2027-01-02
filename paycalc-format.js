// @ts-check
/**
 * paycalc-format.js — shared date/currency formatters and field helpers for the paycalc modules. Pure: no DOM, no
 * Firebase; its only import is date-format.js, so it loads in Node.
 */

import { formatDayMonth, formatDayMonthYear, MONTH_NAMES } from './date-format.js';

// THE DEVICE'S OWN CALENDAR: period Dates are LOCAL-calendar values (device-local noon), not instants, so they render
// in the device's own timezone; forcing 'Europe/London' prints the day before at UTC+13/+14.
// THE APP'S OWN WORDS: `toLocaleDateString('en-GB', …)` spells September "Sept"; date-format.js → THE RULE.
/** "18 Sep" @param {Date} d */
export const fdShort = formatDayMonth;

// A date with its year is written in full (owner decision).
/** "18 September 2026" @param {Date} d */
export const fdLong = formatDayMonthYear;

/**
 * A span of days with its year, the month in full at BOTH ends: "15 November – 12 December 2026". The start carries its
 * own year only when it differs.
 * @param {Date} a @param {Date} b @returns {string}
 */
export function fdRange(a, b) {
    const start = a.getFullYear() === b.getFullYear() ? `${a.getDate()} ${MONTH_NAMES[a.getMonth()]}` : fdLong(a);
    return `${start} – ${fdLong(b)}`;
}

/**
 * The ONE way a figure that is only an estimate is said: "estimated" before it, so one qualifier never reads as three.
 * Row labels say it as "(estimated)".
 * @param {string} noun @param {boolean} isEstimate @returns {string}
 */
export function estimated(noun, isEstimate) {
    return isEstimate ? `estimated ${noun}` : noun;
}

/**
 * What the take-home carries beyond the payslip's own pay, or '' for nothing. Each lump is hedged by its OWN flag.
 * @param {{ backPay: number, backPayIsEstimate: boolean, hpp: number, hppIsEstimate: boolean }} l
 * @returns {string}
 */
export function lumpsIncluded({ backPay, backPayIsEstimate, hpp, hppIsEstimate }) {
    const parts = [];
    if (backPay > 0) parts.push(estimated('back pay', backPayIsEstimate));
    if (hpp > 0) parts.push(estimated('Holiday Pay Premium', hppIsEstimate));
    return parts.length ? `includes ${listWords(parts)}` : '';
}

/** "a", "a and b", "a, b and c" ('' for none). @param {string[]} xs @returns {string} */
export function listWords(xs) { return xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`; }

/** "1 payslip", "2 payslips". @param {number} n @param {string} word @returns {string} */
export function plural(n, word) { return `${n} ${word}${n === 1 ? '' : 's'}`; }

/**
 * Money: "£1,234.56". A negative is "−£1,234.56", the minus (U+2212) BEFORE the pound sign. A figure that rounds to
 * nothing carries no sign.
 * @param {number} n
 */
export const fmt = n => {
    const s = Math.abs(n).toFixed(2);
    return (n < 0 && s !== '0.00' ? '−' : '') + '£' + s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
};

/** A payslip's figure against an estimate, in words, never a bare minus sign: "£148.46 less", "£12.00 more", or "the same"
 *  under a penny. Null with no estimate. @param {number|null} estimate @param {number} payslip @returns {string|null} */
export function gapInWords(estimate, payslip) {
    if (estimate == null || !(estimate > 0)) return null;
    const gap = Math.round((payslip - estimate) * 100) / 100;
    return Math.abs(gap) < 0.01 ? 'the same' : `${fmt(Math.abs(gap))} ${gap < 0 ? 'less' : 'more'}`;
}

/** What a money box SHOWS for a stored figure: two decimals, unless they would change it (invariant 2).
 *  @param {unknown} v @returns {string} */
export function moneyFieldText(v) {
    const two = Number(v).toFixed(2);
    return Number(two) === Number(v) ? two : String(v);
}

/** What a total says of payslips worked under a role with no rates (invariant 13). @param {number} n @param {string} [subject] */
export const unpricedLeftOut = (n, subject = 'These figures leave') => `${subject} out ${plural(n, 'payslip')} worked in a grade this calculator has no rates for.`;

/**
 * An hourly rate: "£20.74", or for one that is not whole pence as many places as it has, up to `places`: "£21.486". A
 * payslip across a change of grade is priced at a blend of two rates, and a rate rounded to pence would not make the
 * figure beside it.
 *
 * EXACT WHEN THE RATE ENDS, TO WITHIN A PENNY WHEN IT DOES NOT: a blend is k/28ths, and a seventh never ends. The
 * figure is priced on the unrounded rate (invariant 17), so it is the right one; four places keep 140 hours inside a
 * penny.
 *
 * A PREMIUM is not whole pence even on a whole-pence grade (£20.74 × 1.25 is £25.925). ×1.25 adds two places, so the
 * four-place blend needs six: the breakdown asks for six there.
 * @param {number} r @param {number} [places]
 */
export const fmtRate = (r, places = 4) => {
    if (Math.abs(r * 100 - Math.round(r * 100)) < 1e-6) return fmt(r);
    return '£' + r.toFixed(places).replace(/0+$/, '');
};

/**
 * A capped, comma-joined list of paydays for "these payslips are missing" copy: "5 Jun, 3 Jul, 31 Jul, 28 Aug and 3
 * more". The overflow says HOW MANY, so nothing is silently hidden.
 * @param {Date[]} dates @param {number} [cap]
 * @returns {string}
 */
export function fdList(dates, cap = 4) {
    const names = dates.map(fdShort);
    if (names.length <= cap) return names.join(', ');
    return `${names.slice(0, cap).join(', ')} and ${names.length - cap} more`;
}

// ── Time-input helpers (the pure cores; the DOM wrappers are paycalc-inputs.js's and paycalc-hours-inputs.js's) ──

/**
 * Clamp a minutes value to the valid 0–59 range.
 * @param {number} n a parsed minutes integer (caller has already handled NaN)
 * @returns {number} n clamped into [0, 59]
 */
export const clampMinute = n => Math.min(59, Math.max(0, n));

/**
 * What a minutes box SHOWS for a value the app writes into it: two digits, matching its "00" placeholder. DISPLAY ONLY:
 * every reader parses the box, so the round trip is unchanged (invariant 2). null/undefined → ''.
 * @param {number|string|null|undefined} m
 * @returns {string}
 */
export const minutesFieldText = m => (m == null || m === '') ? '' : String(m).padStart(2, '0');

/**
 * Split decimal hours into whole hours + minutes, rounded to the nearest minute and carrying 60 to the next hour (a
 * floating-point guard: 7.999 → 8h 00m). The single source for the live preview and the on-blur split.
 * @param {number} val decimal hours (e.g. 7.5)
 * @returns {{h:number, m:number}|null} null for a negative or non-finite input
 */
export function decimalToHM(val) {
    if (!isFinite(val) || val < 0) return null;
    let h = Math.floor(val);
    let m = Math.round((val - h) * 60);
    if (m >= 60) { h += 1; m = 0; }
    return { h, m };
}

/**
 * The seven premium hour/minute field pairs: the ONE table tying a fill category to its two DOM ids, which double as
 * the saved-period data keys. Here so paycalc-fill-year.js can load in Node.
 *
 * `noneId` is saved beside them and has no box: the member typed 0, "I worked none of this". 0 hours alone is also what a
 * blank row saves, and the calendar may suggest a figure for that one (owner, 2 Jan 2027; `saysNone`, paycalc-inputs.js).
 */
export const HM_PAIRS = [
    { cat: 'sat',  hId: 'satH',  mId: 'satM',  noneId: 'satNone'  },
    { cat: 'sun',  hId: 'sunH',  mId: 'sunM',  noneId: 'sunNone'  },
    { cat: 'bh',   hId: 'bhH',   mId: 'bhM',   noneId: 'bhNone'   },
    { cat: 'bhOt', hId: 'bhOtH', mId: 'bhOtM', noneId: 'bhOtNone' },
    { cat: 'ot',   hId: 'otH',   mId: 'otM',   noneId: 'otNone'   },
    { cat: 'rdw',  hId: 'rdwH',  mId: 'rdwM',  noneId: 'rdwNone'  },
    { cat: 'box',  hId: 'boxH',  mId: 'boxM',  noneId: 'boxNone'  },
];

/**
 * The hours rows' own titles, keyed by HM_PAIRS's `cat`: the ONE name a category goes by wherever the page names it, so
 * a member is never sent looking for a row that is not there. `paycalc-copy-parity.test.mjs` holds it to the page.
 * @type {Readonly<Record<string, string>>}
 */
export const HOURS_LABELS = Object.freeze({
    sat: 'Rostered Saturday', sun: 'Sunday Working', bh: 'Bank Holiday Rostered',
    bhOt: 'Bank Holiday Overtime', ot: 'Overtime', rdw: 'Rest Day Working', box: 'Boxing Day Working',
});

/**
 * Does a saved payslip hold what the payslip says ("Check Your Payslip")? Separate from `isDataEmpty` (does it COUNT
 * towards the estimates): a take-home kept on a payslip with no hours is saved, and the receipt must say so. A figure
 * is a number, 0 included; blank is null; `askAbout` and `matched` are words.
 * @param {any} d @returns {boolean}
 */
export function hasSavedComparison(d) {
    return ['actualNet', 'actualGross', 'actualTax', 'actualNi', 'actualPension', 'askAbout', 'matched'].some(k => d?.[k] != null);
}

/**
 * Is a saved period the empty shape, nothing the member or a fill has put there? The gate the "Not entered yet" list
 * and the fill-year eligibility share. The hours come from HM_PAIRS, so a new pair cannot be left out.
 *
 * `noSpecialHours` IS AN ENTRY: the zeros were CHECKED (the member's tick, or a fill on the calendar's complete
 * answer). Without it a payslip with no special-rate hours stays "Not entered yet" for ever, out of the year so far,
 * the Holiday Pay Premium and back pay. SO IS A TYPED 0 (`noneId`): taken for nothing, the year's fill would put the
 * calendar's hours over it.
 * @param {any} d @returns {boolean}
 */
export function isDataEmpty(d) {
    return HM_PAIRS.every(({ hId, mId, noneId }) => !d[hId] && !d[mId] && !d[noneId]) &&
        !d.peer && !d.slSkip && !d.otherAdj && !d.noSpecialHours;
}
