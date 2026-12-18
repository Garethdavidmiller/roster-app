// @ts-check
/**
 * date-format.js — ONE spelling of a date, everywhere the app writes one in words. Pure, no imports, so any
 * module can spell a date without taking the roster (roster-data.js re-exports the name tables). Cloud
 * Functions keep their own MONTH_ABB_EN (CommonJS).
 *
 * THE RULE: `Intl` / `toLocaleDateString` with `month: 'short'` is NOT this vocabulary — en-GB gives "Sept"
 * (measured on Node, Chromium and WebKit) beside the app's "Sep". It had been fixed twice LOCALLY: Team View
 * built the string from MONTH_ABB by hand (v22.86), and Overtime trimmed ICU's result with
 * `.replace(/\bSept\b/, 'Sep')`. These composers replace every such strategy, and
 * `month-vocabulary-parity.test.mjs` fails on a new one.
 *
 * THE ZONE: every composer reads the LOCAL getters of the Date it is handed; for London wall-clock (a
 * roster-office document) convert with `londonDate` / `londonClock` first.
 */


/**
 * The two NAME TABLES, owned here rather than in roster-data.js (v24.06).
 *
 * They started there — they are shared constants, and that is where the app's shared constants
 * live — and moved when five paycalc suites went red: each mocks `./roster-data.js` with an
 * explicit `namedExports` list, so a formatter reaching through that module for a table broke
 * every test that had not been told to expect it. That is a signal, not an obstacle. The tables ARE
 * the vocabulary; a module that spells dates and then asks another module how to spell them is
 * split across a seam that does not exist. So this file imports NOTHING, and `roster-data.js`
 * re-exports both for the ~8 modules that already read them from there — the same shape
 * `normaliseSurname` has, living in the pure `auth-identity.js` and re-exported by
 * `firebase-client.js`.
 */
export const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** The weekday in FULL — "Saturday", Sunday first as `DAY_NAMES` is — for a heading or a sentence. */
export const DAY_NAMES_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MONTH_ABB = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/**
 * The FULL register — "September". It lived in roster-data.js, read only by the heading builders,
 * until a composer needed it (22 Nov 2026): a date WITH its year is written in full, so
 * `formatDayMonthYear` spells from this table. It moved here for the reason MONTH_ABB did — the
 * vocabulary owns the words it spells with — and roster-data.js re-exports it, so nothing that
 * reads it there had to change.
 */
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// The year is the device's own calendar year, deliberately: these take a Date that a caller has
// already put in the calendar it means. For an instant that must read as LONDON wall-clock,
// convert with `londonDate` first and then compose — one zone shim, then the same words.

/**
 * An unusable date renders as the app's em-dash, never "NaN undefined NaN" — guarded HERE, not at the call
 * sites. `—` rather than '': a blank reads as "no date recorded", a different legitimate state; the em-dash
 * already means "missing" elsewhere.
 * @param {Date} d
 */
const usable = d => d instanceof Date && !Number.isNaN(d.getTime());
export const NO_DATE = '—';

/** "18 Sep" @param {Date} d */
export const formatDayMonth = d => (usable(d) ? `${d.getDate()} ${MONTH_ABB[d.getMonth()]}` : NO_DATE);

/**
 * "18 September 2026" — a date with its year is written IN FULL, everywhere (owner, 22 Nov 2026): the year
 * marks a date a reader may keep or act on. The short form stays where there is no year ("18 Sep" in a cell,
 * an Admin row, a deadline).
 * Every caller was re-measured at 320px. A surface that cannot fit it takes a SEPARATELY NAMED short helper
 * with its reason, never a flag here (which would let the short form back by default). The three ("All of
 * them", owner, 22 Nov 2026):
 *   · `shortWeekLabel` (admin-week-editor.js) — Admin's week navigator, "30 Aug–5 Sep 2026": short months, its
 *   year always (owner, 10 Dec 2026).
 *   · `formatTeamWeekLabel` (calendar-team-week.js) — Team View's week, between its arrows.
 *   · `shortLabel` (date-picker.js) — Operations' date fields beside a file button (owner, 24 Nov 2026).
 * @param {Date} d
 */
export const formatDayMonthYear = d => (usable(d) ? `${d.getDate()} ${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}` : NO_DATE);

/** "Fri 18 Sep", or "Fri 18 September 2026" with the year — the year brings the full month (`formatDayMonthYear`). @param {Date} d @param {boolean} [withYear] */
export const formatWeekdayDate = (d, withYear = false) => (usable(d)
    ? `${DAY_NAMES[d.getDay()]} ${withYear ? formatDayMonthYear(d) : formatDayMonth(d)}`
    : NO_DATE);

/**
 * "Printed Fri 18 September 2026 · 14:23" — the provenance line every printable surface closes on; ONE SHAPE
 * across the four. Two printouts of the same week are ordered only by the time, and the YEAR matters because
 * a printout goes in a folder. The TIME is passed in, not read off `date` — no default zone to inherit. Every
 * caller passes the device's today; the Overtime sheet, archived 4 Dec 2026, stated LONDON wall-clock.
 * @param {Date} date   the calendar date to name
 * @param {string} clock  the time to name, already in that same calendar
 */
export const printedStamp = (date, clock) => `Printed ${formatWeekdayDate(date, true)} · ${clock}`;

/**
 * "14:23" in LONDON wall-clock, whatever the device is set to.
 *
 * Separate from `londonDate` rather than folded into it, and the reason is a DST trap: `londonDate`
 * returns a local-calendar Date at NOON precisely so no shim can move its day. Carrying the London
 * TIME on that Date instead would put it back at risk — a device whose own DST gap is at 01:00
 * renders a 01:30 London instant as 02:30, because that local time does not exist. Formatting the
 * clock through `Intl` in London never constructs a local Date at all.
 * @param {number|Date|null|undefined} at
 */
export const londonClock = at => {
    const d = instant(at);
    return usable(d) ? new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).format(d) : NO_DATE;
};

/**
 * The instant a London shim was handed, as a Date. `null` and `undefined` are UNUSABLE rather than
 * what `new Date` makes of them (1 Jan 1970, and a RangeError out of `Intl`), so the two shims answer
 * like the composers (whole-app review, 10 Nov 2026): their callers test for a missing time first,
 * and the module's promise above is that none has to.
 * @param {number|Date|null|undefined} at @returns {Date}
 */
function instant(at) {
    return at instanceof Date ? at : at == null ? new Date(NaN) : new Date(at);
}

/**
 * "14:23" — 24-hour, zero-padded, in the device's own zone.
 *
 * `hourCycle: 'h23'` explicitly: en-GB's default is already 24-hour, but `'h24'` renders midnight
 * as "24:00" and a locale fallback can reach 12-hour, and every clock face in this app is 24-hour
 * because every roster and payslip staff read is.
 * @param {Date} d
 */
export const formatClock = d => (usable(d)
    ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    : NO_DATE);

/**
 * An instant's LONDON wall-clock calendar date, as a local-calendar Date at noon — so the four
 * composers above can then spell it without ever seeing a timezone.
 *
 * Noon, not midnight, for the reason `getPeriods` uses noon: a local-calendar Date built at
 * midnight lands on the previous day under a negative DST shim on some engines. Nothing reads the
 * time off the result; only its day/month/year/weekday.
 *
 * `formatToParts` with NUMERIC parts, not a formatted string: the numbers are the same in every
 * locale and every ICU version, so the spelling divergence this whole section exists for cannot
 * re-enter through the zone shim. An unusable instant gives an unusable Date, which every composer
 * above spells as `NO_DATE`.
 * @param {number|Date|null|undefined} at @returns {Date}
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


// ── ISO DATES (moved from roster-data.js with their importers, an outside audit of v29.65, 17 Dec 2026) ──
// The machine spelling of a day, "YYYY-MM-DD", beside the words above: both are how this app writes a date.

const _isoCache = new Map();
const _isoCacheMax = 64;

/**
 * YYYY-MM-DD from local time components. Never toISOString().slice(0,10), which can give the previous day
 * behind UTC near midnight.
 * @param {Date} d
 * @returns {string}  e.g. "2026-03-18"
 */
// Small FIFO cache on date.getTime() (formatISO runs per cell and in the payday/bank-holiday loops); full, it
// drops the OLDEST entry.
export function formatISO(d) {
    const k = d.getTime();
    const cached = _isoCache.get(k);
    if (cached) return cached;
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (_isoCache.size >= _isoCacheMax) _isoCache.delete(_isoCache.keys().next().value);
    _isoCache.set(k, iso);
    return iso;
}

/**
 * Parse "YYYY-MM-DD" at LOCAL NOON — the inverse of formatISO(). Noon avoids the DST/BST off-by-one of `new
 * Date("YYYY-MM-DD")` (UTC midnight). Always use this rather than inlining `new Date(str + 'T12:00:00')`.
 * @param {string} dateStr  "YYYY-MM-DD"
 * @returns {Date}
 */
export function parseISODate(dateStr) {
    return new Date(dateStr + 'T12:00:00');
}

/**
 * True on a Sunday — uncontracted for all staff, so never AL or an absence.
 * @param {string} dateStr  YYYY-MM-DD
 * @returns {boolean}
 */
export function isSunday(dateStr) {
    return parseISODate(dateStr).getDay() === 0;
}

// Compare two dates by calendar day only (ignores time component)
/** @param {Date} date1 @param {Date} date2 */
export function isSameDay(date1, date2) {
    return date1.getDate()     === date2.getDate()  &&
           date1.getMonth()    === date2.getMonth() &&
           date1.getFullYear() === date2.getFullYear();
}
