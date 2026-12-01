// @ts-check
/**
 * paycalc-format.js — shared date/currency formatters and field helpers for the paycalc modules.
 * Pure: no DOM, no Firebase, no side effects; its only import is date-format.js, so it loads in Node.
 */

import { formatDayMonth, formatDayMonthYear, MONTH_NAMES } from './date-format.js';

// THE DEVICE'S OWN CALENDAR, and the APP'S OWN WORDS — two separate rules, both load-bearing.
//
// The calendar: period Dates are LOCAL-calendar values (constructed at device-local noon by
// getPeriods), not instants, so they must render in the device's own timezone. An earlier fix
// forcing 'Europe/London' shifted the printed day one back on devices at UTC+13/+14 (device-local
// noon 13 Feb = 22:59Z the 12th = London 12 Feb). The composers below read the local getters, so
// that stays true by construction — there is no longer a timezone option to add back by accident.
//
// The words: these three were `toLocaleDateString('en-GB', { month: 'short' })`, which spells
// September "Sept" on every engine the app runs on — so the Pay Calculator said "18 Sept 26" on a
// screen the member reaches from a calendar saying "18 Sep". `date-format.js` → THE RULE has the
// measurement and why it is the app's table rather than ICU's.
/** "18 Sep" @param {Date} d */
export const fdShort = formatDayMonth;

// Full-year variant ("3 July 2026" — a date with its year is written in full, owner 22 Nov 2026) —
// the payday/joined-on/printed-on long form. Was duplicated
// inline as `.toLocaleDateString('en-GB', { day:'numeric', month:'short', year:'numeric' })` in
// paycalc-app / paycalc-backpay / paycalc-periods / paycalc-roster-hint before being written once
// here (review item 21).
/** "18 September 2026" @param {Date} d */
export const fdLong = formatDayMonthYear;

/**
 * A span of days with its year, written as the rule above writes a date with its year — the month in
 * full at BOTH ends, so the two dates are never spelled two ways on one line: "15 November –
 * 12 December 2026". The start carries its own year only when it differs ("14 December 2025 –
 * 10 January 2026").
 * @param {Date} a @param {Date} b @returns {string}
 */
export function fdRange(a, b) {
    const start = a.getFullYear() === b.getFullYear() ? `${a.getDate()} ${MONTH_NAMES[a.getMonth()]}` : fdLong(a);
    return `${start} – ${fdLong(b)}`;
}

/**
 * The ONE way a figure that is only an estimate is said: the word "estimated" before it ("estimated
 * back pay", "estimated HPP"). Three spellings ("est.", "HPP estimate", "— estimate") made one
 * qualifier read as three different things. Row labels say it as "(estimated)".
 * @param {string} noun @param {boolean} isEstimate @returns {string}
 */
export function estimated(noun, isEstimate) {
    return isEstimate ? `estimated ${noun}` : noun;
}

/**
 * Money: "£1,234.56". A negative is "−£1,234.56" — the minus (U+2212) BEFORE the pound sign, as the
 * rows that subtract print theirs; it was "£-500.00" beside "+£" and "−£" rows (whole-app review).
 * A figure that rounds to nothing carries no sign.
 * @param {number} n
 */
export const fmt = n => {
    const s = Math.abs(n).toFixed(2);
    return (n < 0 && s !== '0.00' ? '−' : '') + '£' + s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
};

/**
 * An hourly rate: "£21.49" — or, for a rate that is not a whole number of pence, as many places as it
 * has, up to `places` (four unless asked): "£22.3225". Every grade's rate is whole pence, so this reads
 * exactly as `fmt` for every payslip but one kind — a payslip across a change of grade, priced at the
 * two rates weighted by their days (paycalc-grade.js). Rounded to pence there, "140h × £22.32" would
 * sit beside £3,125.15, a sum the line's own arithmetic does not make.
 *
 * A PREMIUM rate is the same story on EVERY payslip (18 Nov 2026): £21.49 × 1.25 is £26.8625, and
 * "16h × £26.86" sat beside £429.80, which 16 × £26.86 is not. Its places follow from the multiplier
 * (×1.25 adds two, ×1.5 one), so a whole-pence grade's premium needs four at most, and the four-place
 * blend above needs six at 1.25× — the breakdown asks for six there (paycalc-breakdown.js).
 * @param {number} r @param {number} [places]
 */
export const fmtRate = (r, places = 4) => {
    if (Math.abs(r * 100 - Math.round(r * 100)) < 1e-6) return fmt(r);
    return '£' + r.toFixed(places).replace(/0+$/, '');
};

/**
 * A capped, comma-joined list of payday dates for "these payslips are missing" copy
 * (v18.42 — review item 2): "5 Jun, 3 Jul, 31 Jul, 28 Aug and 3 more". Capping keeps the line
 * readable on mobile when many payslips are empty; the overflow count still says HOW MANY, so
 * nothing is silently hidden (no-silent-caps). Pure.
 * @param {Date[]} dates @param {number} [cap]
 * @returns {string}
 */
export function fdList(dates, cap = 4) {
    const names = dates.map(fdShort);
    if (names.length <= cap) return names.join(', ');
    return `${names.slice(0, cap).join(', ')} and ${names.length - cap} more`;
}

// ── Time-input helpers (pure cores of the paycalc hrs/mins fields) ──────────────
// Extracted from paycalc-app.js (Section G / G1) so the arithmetic is unit-testable and
// written once. The coordinator keeps the thin DOM wrappers (clampMins/decPreview/
// autoDecimalHours) that read/write the inputs and call these.

/**
 * Clamp a minutes value to the valid 0–59 range.
 * @param {number} n a parsed minutes integer (caller has already handled NaN)
 * @returns {number} n clamped into [0, 59]
 */
export const clampMinute = n => Math.min(59, Math.max(0, n));

/**
 * What a minutes box SHOWS for a value the app writes into it: always two digits ("00", "05",
 * "30"), matching the box's own "00" placeholder (polish round 2). A calendar fill of 16h used to
 * read "16 : 0" beside empty boxes reading "0 : 00", which looks like a different kind of value.
 *
 * DISPLAY ONLY — nothing stored changes. Every reader of the box parses it (`intVal`/`hmPair` →
 * `parseInt`), so "00" and "0" are both 0 and "05" is 5: the saved period, and therefore the
 * form ↔ saved-data round trip (paycalc.md invariant 2), is byte-identical either way.
 * `null`/`undefined` → '' (nothing to show).
 * @param {number|string|null|undefined} m
 * @returns {string}
 */
export const minutesFieldText = m => (m == null || m === '') ? '' : String(m).padStart(2, '0');

/**
 * Split a decimal-hours value into whole hours + minutes, rounding minutes to the nearest
 * whole and carrying 60 → next hour (floating-point guard, e.g. 7.999 → 8h 00m). This is the
 * single source for the "= 7h 30m" live preview and the on-blur "7.5 → 7 hrs 30 mins" split.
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
 * The seven premium hour/minute field pairs — the ONE table tying a fill category to its two DOM
 * ids, which double as the saved-period data keys. It lives here, the pure shared home, so
 * paycalc-fill-year.js can load in Node — the hint module's import chain reaches the gstatic SDK.
 */
export const HM_PAIRS = [
    { cat: 'sat',  hId: 'satH',  mId: 'satM'  },
    { cat: 'sun',  hId: 'sunH',  mId: 'sunM'  },
    { cat: 'bh',   hId: 'bhH',   mId: 'bhM'   },
    { cat: 'bhOt', hId: 'bhOtH', mId: 'bhOtM' },
    { cat: 'ot',   hId: 'otH',   mId: 'otM'   },
    { cat: 'rdw',  hId: 'rdwH',  mId: 'rdwM'  },
    { cat: 'box',  hId: 'boxH',  mId: 'boxM'  },
];

/**
 * The hours rows' own titles (paycalc.html's `.h-title`), keyed by HM_PAIRS's `cat` — the ONE name a
 * category goes by wherever the page names it: the merge question, the roster-assist's rows, its day
 * chips and its "✓ Filled …" line. A second spelling ("Rostered Sat", "RDW") sent a member looking
 * for a row the Hours card does not have. `paycalc-copy-parity.test.mjs` holds it to the page.
 * @type {Readonly<Record<string, string>>}
 */
export const HOURS_LABELS = Object.freeze({
    sat: 'Rostered Saturday', sun: 'Sunday Working', bh: 'Bank Holiday Rostered',
    bhOt: 'Bank Holiday Overtime', ot: 'Overtime', rdw: 'Rest Day Working', box: 'Boxing Day Working',
});

/**
 * Does a saved payslip hold a figure typed from the real payslip, for "Check against your payslip"?
 * Separate from `isDataEmpty`, which says whether a payslip COUNTS towards the estimates: a take-home
 * typed on a payslip with no hours is saved, and the receipt must say so, while the year's figures
 * still leave it out (review of v27.14, 27 Nov 2026). A figure is a number, 0 included; blank is null.
 * @param {any} d @returns {boolean}
 */
export function hasSavedComparison(d) {
    return ['actualNet', 'actualGross', 'actualTax', 'actualNi', 'actualPension'].some(k => d?.[k] != null);
}

/**
 * Is a saved period the empty shape — nothing the member (or a fill) has put there? The gate the
 * "Not entered yet" list and the fill-year eligibility share. It sits beside HM_PAIRS because the two
 * together are the schema's field surface, and reads the hours from it, so a new hours pair cannot
 * be left out of "empty".
 *
 * `noSpecialHours` IS AN ENTRY (18 Nov 2026). Every hours box is a special rate and basic pay needs
 * nothing typed, so a payslip with no special-rate hours held only zeros, which read as empty: on a
 * Monday-to-Friday line it was "Not entered yet" for ever — left out of the year so far, the Holiday
 * Pay Premium and back pay, with nothing the member could type to change it. The flag says the zeros
 * were CHECKED (the member's tick, or a fill on the calendar's complete answer — paycalc-fill-year.js),
 * which makes them this payslip's calculation inputs.
 * @param {any} d @returns {boolean}
 */
export function isDataEmpty(d) {
    return HM_PAIRS.every(({ hId, mId }) => !d[hId] && !d[mId]) &&
        !d.peer && !d.slSkip && !d.otherAdj && !d.noSpecialHours;
}
