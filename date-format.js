// @ts-check
/**
 * date-format.js — ONE spelling of a date, everywhere the app writes one in words. Pure, no imports, so any module can
 * spell a date without taking the roster (roster-data.js re-exports the name tables). Cloud Functions keep their own
 * MONTH_ABB_EN (CommonJS).
 *
 * THE RULE: `Intl` / `toLocaleDateString` with `month: 'short'` is NOT this vocabulary: en-GB gives "Sept" beside the
 * app's "Sep". Spell dates through these composers, never a local fix (`month-vocabulary-parity.test.mjs`).
 *
 * THE ZONE: every composer reads the LOCAL getters of the Date it is handed; for London wall-clock convert with
 * `londonDate` / `londonClock` first.
 */

export const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** The weekday in FULL, Sunday first as `DAY_NAMES` is, for a heading or a sentence. */
export const DAY_NAMES_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MONTH_ABB = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** The FULL register: a date WITH its year is spelt from this table (`formatDayMonthYear`). */
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * An unusable date renders as the app's em-dash, never "NaN undefined NaN", guarded HERE, not at the call sites. Not
 * '': a blank reads as "no date recorded", a different legitimate state.
 * @param {Date} d
 */
const usable = d => d instanceof Date && !Number.isNaN(d.getTime());
export const NO_DATE = '—';

/** "18 Sep" @param {Date} d */
export const formatDayMonth = d => (usable(d) ? `${d.getDate()} ${MONTH_ABB[d.getMonth()]}` : NO_DATE);

/**
 * "18 September 2026" — a date with its year is written IN FULL, everywhere (owner decision): the year marks a date a
 * reader may keep or act on. The short form stays where there is no year.
 * A surface that cannot fit it at 320px takes a SEPARATELY NAMED short helper with its reason, never a flag here (which
 * would let the short form back by default). The three (owner decision): `shortWeekLabel` (admin-week-editor.js),
 * `formatTeamWeekLabel` (calendar-team-week.js) and `shortLabel` (date-picker.js).
 * @param {Date} d
 */
export const formatDayMonthYear = d => (usable(d) ? `${d.getDate()} ${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}` : NO_DATE);

/** "Fri 18 Sep", or "Fri 18 September 2026" with the year. @param {Date} d @param {boolean} [withYear] */
export const formatWeekdayDate = (d, withYear = false) => (usable(d)
    ? `${DAY_NAMES[d.getDay()]} ${withYear ? formatDayMonthYear(d) : formatDayMonth(d)}`
    : NO_DATE);

/**
 * "Printed Fri 18 September 2026 · 14:23" — the provenance line every printable surface closes on. Two printouts of the
 * same week are ordered only by the time, and the YEAR matters because a printout goes in a folder.
 * @param {Date} date   the calendar date to name
 * @param {string} clock  the time to name, already in that same calendar: no default zone to inherit
 */
export const printedStamp = (date, clock) => `Printed ${formatWeekdayDate(date, true)} · ${clock}`;

/**
 * "14:23" in LONDON wall-clock, whatever the device is set to.
 *
 * Not folded into `londonDate`, whose Date is at NOON so no shim can move its day: carrying the London TIME on a local
 * Date fails where the device has a DST gap (01:30 London renders as 02:30). `Intl` never builds a local Date.
 * @param {number|Date|null|undefined} at
 */
export const londonClock = at => {
    const d = instant(at);
    return usable(d) ? (_london ??= new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    })).format(d) : NO_DATE;
};
/** Built once, when first asked: Admin's rest rule asks a dozen times for each day changed, at every key pressed. @type {Intl.DateTimeFormat|undefined} */
let _london;

/**
 * The instant a London shim was handed, as a Date. `null` and `undefined` are UNUSABLE, not what `new Date` makes of
 * them (1 Jan 1970, and a RangeError out of `Intl`).
 * @param {number|Date|null|undefined} at @returns {Date}
 */
function instant(at) {
    return at instanceof Date ? at : at == null ? new Date(NaN) : new Date(at);
}

/**
 * "14:23" in the device's own zone, midnight as "00:00". Put together by hand, not by `toLocaleTimeString`: every page
 * stamps its print header as it starts, and the first locale formatter a page builds is slow on a phone.
 * @param {Date} d
 */
export const formatClock = d => (usable(d)
    ? `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
    : NO_DATE);

/** `printedStamp` for this moment, by this device's own clock: every page's own "Printed …". */
export const printedNow = (now = londonNow()) => printedStamp(now, formatClock(now));

/**
 * An instant's LONDON calendar date, as a local-calendar Date at noon, for the composers above. Noon, not midnight: a
 * local Date built at midnight lands on the previous day under a negative DST shim on some engines. Read no time off
 * it.
 *
 * `formatToParts` with NUMERIC parts, not a formatted string: the numbers are the same in every locale and ICU version.
 * @param {number|Date|null|undefined} at @returns {Date} unusable for an unusable instant
 */
export function londonDate(at) {
    const d = instant(at);
    if (!usable(d)) return new Date(NaN);
    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Europe/London', year: 'numeric', month: 'numeric', day: 'numeric',
    }).formatToParts(d);
    const get = (/** @type {string} */ type) => Number(parts.find(p => p.type === type)?.value);
    return new Date(get('year'), get('month') - 1, get('day'), 12);
}

/** Is London an hour ahead of UTC at this instant? From 01:00 UTC on the last Sunday of March to 01:00 UTC on October's. @param {Date} at */
function summerTime(at) {
    const lastSunday = (/** @type {number} */ month) => { const d = new Date(Date.UTC(at.getUTCFullYear(), month, 31, 1)); return d.setUTCDate(31 - d.getUTCDay()); };
    return at.getTime() >= lastSunday(2) && at.getTime() < lastSunday(9);
}

/**
 * NOW, AT MARYLEBONE: a Date whose own getters read London's day and time, whatever zone the device is in. The one answer
 * to "what day is it?", because every shift, payday and last day here is London's. On a device set to UK time it IS
 * `new Date()`.
 * THE TIME COMES WITH THE DAY: Pay moves to the next payslip at midday on payday, which a bare day could not say.
 * WORKED OUT, not asked of `Intl`: every page asks as it starts, and a page's first time-zone formatter is slow on a phone.
 * NOT AN INSTANT, so never stored, sent, or taken from `Date.now()`: when something HAPPENED is `new Date()`.
 * @param {Date} [at] @returns {Date}
 */
export function londonNow(at = new Date()) {
    if (!usable(at)) return new Date(NaN);
    const ahead = summerTime(at) ? 60 : 0;
    if (at.getTimezoneOffset() === -ahead) return at;   // this device's day and time are London's
    const l = new Date(at.getTime() + ahead * 60_000);
    return new Date(l.getUTCFullYear(), l.getUTCMonth(), l.getUTCDate(), l.getUTCHours(), l.getUTCMinutes(), l.getUTCSeconds(), l.getUTCMilliseconds());
}

// ── ISO DATES: the machine spelling of a day, "YYYY-MM-DD" ──

const _isoCache = new Map();
const _isoCacheMax = 64;

/**
 * YYYY-MM-DD from local time components. Never toISOString().slice(0,10), which can give the previous day behind UTC
 * near midnight. Cached (FIFO), because it runs per cell and in the payday/bank-holiday loops.
 * @param {Date} d
 * @returns {string}  e.g. "2026-03-18"; '' for an unusable date, which is no day's key
 */
export function formatISO(d) {
    const k = d.getTime();
    if (Number.isNaN(k)) return '';
    const cached = _isoCache.get(k);
    if (cached) return cached;
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (_isoCache.size >= _isoCacheMax) _isoCache.delete(_isoCache.keys().next().value);
    _isoCache.set(k, iso);
    return iso;
}

/**
 * Parse "YYYY-MM-DD" at LOCAL NOON, the inverse of formatISO(). Noon avoids the DST/BST off-by-one of `new
 * Date("YYYY-MM-DD")` (UTC midnight). Always use this rather than inlining it.
 * @param {string} dateStr  "YYYY-MM-DD"
 * @returns {Date}
 */
export function parseISODate(dateStr) {
    return new Date(dateStr + 'T12:00:00');
}

/**
 * True on a Sunday: uncontracted for all staff, so never AL or an absence. A day that cannot be read counts as one, so
 * neither is ever recorded on it.
 * @param {string} dateStr  YYYY-MM-DD
 * @returns {boolean}
 */
export function isSunday(dateStr) {
    const day = parseISODate(dateStr).getDay();
    return day === 0 || Number.isNaN(day);
}

/** The Sunday that starts a day's Sunday-to-Saturday week: the roster's own week, wherever one is drawn.
 *  @param {string} dateStr  YYYY-MM-DD @returns {string} */
export function sundayOf(dateStr) {
    const d = parseISODate(dateStr);
    d.setDate(d.getDate() - d.getDay());
    return formatISO(d);
}

/** Milliseconds to London's next day, for a page left open past midnight: one second into it, so the date has turned.
 *  @param {Date} [at] the moment itself, not `londonNow()` */
export function msToNewDay(at = new Date()) {
    const l = londonNow(at), DAY = 86_400_000, HOUR = 3_600_000;
    const left = DAY + 1000 - ((l.getHours() * 60 + l.getMinutes()) * 60 + l.getSeconds()) * 1000 - l.getMilliseconds();
    const lands = londonNow(new Date(at.getTime() + left)).getHours();   // a day the clocks change is an hour short, or long
    return Math.max(1000, left + (lands === 1 ? -HOUR : lands === 23 ? HOUR : 0));
}

/** By calendar day only. @param {Date} date1 @param {Date} date2 */
export function isSameDay(date1, date2) {
    return date1.getDate()     === date2.getDate()  &&
           date1.getMonth()    === date2.getMonth() &&
           date1.getFullYear() === date2.getFullYear();
}
