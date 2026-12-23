// @ts-check
/**
 * link-designer-window.js — the OPERATING WINDOW of a link design: when the station is staffed.
 *
 * Package 1 of the December 2026 plan (DECISIONS.md → The new CEA link). Pure — no DOM, no Firebase.
 *
 * WHY IT EXISTS: a heat map that derives its span from the design (first to last duty, a GAP only strictly between)
 * cannot see cover missing at the START or END of the day — the span shrinks to fit. A design where everybody finished
 * at 14:20, leaving Marylebone unstaffed until the 23:55 close, rendered solid colour with **no gaps flagged at all**
 * (measured). Storing the window makes the heat map "this design against the hours it must cover".
 *
 * PER-DESIGN, not global: a proposal may legitimately test a MOVED boundary (e.g. Sunday, where December 2026 movements
 * fall after the current 23:25 finish), and compare can then set the current window beside a moved one — the argument
 * you would put to the assessing manager.
 *
 * **The trap that comes with per-design.** Compare highlights differing CELLS, not WINDOWS, so two designs built to
 * different spans would compare as like for like — the override becomes a way to make an unfair comparison look fair.
 * Anywhere two designs are shown together — compare columns, the printed sheet — MUST state the window, through
 * `formatWindow` and `windowsDiffer`.
 */


import { clockTextStatus } from '../../../clock-input.js';
/**
 * The CEA operating window today (owner decision). Mon–Sat and Sunday are separate rows because the operation differs;
 * Saturday can split from Mon–Fri later (the generator already has three columns).
 */
export const DEFAULT_WINDOW = Object.freeze({
    monSat: Object.freeze({ start: '06:20', end: '23:55' }),
    sun:    Object.freeze({ start: '07:15', end: '23:25' }),
});

/** The two rows a window carries. */
export const WINDOW_ROWS = /** @type {const} */ (['monSat', 'sun']);

/**
 * Minutes since midnight for "HH:MM", or null if it is not a real time of day.
 * @param {unknown} value
 */
export function windowMinutes(value) {
    const m = typeof value === 'string' && value.trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return null;
    const h = +m[1], mins = +m[2];
    if (h > 23 || mins > 59) return null;
    return h * 60 + mins;
}

/**
 * A window row's staffed span, in minutes since midnight — the one conversion both Coverage readings make
 * (link-designer-analysis.js for one design, link-designer-compare-analysis.js for two). Call it on a NORMALISED row.
 * @param {{start: string, end: string}} row
 */
export function rowMinutes(row) {
    return { start: /** @type {number} */ (windowMinutes(row.start)), end: /** @type {number} */ (windowMinutes(row.end)) };
}

/**
 * Pad a typed time to the canonical "HH:MM". The editor uses TEXT inputs, not `<input type="time">`: Chromium renders
 * that widget in 12-hour form even at en-GB ("11:55 PM" beside a workspace reading 23:55, measured). A text field keeps
 * one clock across the workspace; padding is ours to do.
 * @param {unknown} value
 * @returns {string|null} "HH:MM", or null if it is not a time
 */
export function canonicaliseWindowTime(value) {
    const mins = windowMinutes(value);
    if (mins === null) return null;
    return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
}

/**
 * Is this row a usable window — two real times, in order? A row ENDING before it starts is rejected, not wrapped: the
 * workspace bans a wrapping duty at input (`normaliseCustomShift`), and a wrapping window makes "inside" true on two
 * different days, which a heat map row per day cannot express.
 * @param {any} row
 */
export function isValidWindowRow(row) {
    if (!row || typeof row !== 'object') return false;
    const a = windowMinutes(row.start), b = windowMinutes(row.end);
    return a !== null && b !== null && b > a;
}

/**
 * Why a typed row cannot be the window, in the editor's words — or null. Not a time, missing and out of order are three
 * answers, asked in that order (one "A finish must be after its start" blamed "2500" — shaped to 25:00 — and an emptied
 * box on order). Takes what is in the boxes once `settleClockBox` has settled them.
 *
 * **The editor takes only a WHOLE time, "HH:MM".** A new time is always settled whole, so a box still reading "6:30" or
 * "22:3" after it is left is an EDIT of a time it held, which clock-input.js leaves rather than guess (its rule 1).
 * Read as a time, Delete at the front of 16:30 became a 06:30 start and grew the window by ten hours without a word.
 * Refused here by name — `clockTextStatus` (clock-input.js). `windowMinutes` stays lenient: a stored "6:20" is the
 * data's, and this is the edit's boundary.
 * @param {string} start @param {string} end
 * @returns {string|null}
 */
export function windowEditRefusal(start, end) {
    const typed = [String(start ?? '').trim(), String(end ?? '').trim()];
    for (const t of typed) {
        const status = clockTextStatus(t);   // the app's one reading of a time box (clock-input.js)
        if (status === 'unfinished') return `“${t}” is not a whole time — type all four digits, for example 06:20. That change wasn’t applied.`;
        if (status === 'not-a-time') return `“${t}” is not a time of day — a time runs from 00:00 to 23:59. That change wasn’t applied.`;
    }
    if (!typed[0] || !typed[1]) return 'A start and a finish are both needed — that change wasn’t applied.';
    return isValidWindowRow({ start: canonicaliseWindowTime(typed[0]), end: canonicaliseWindowTime(typed[1]) }) ? null
        : 'A finish must be after its start — that change wasn’t applied.';
}

/**
 * Read a stored window into the canonical shape, falling back to the default. Validated PER ROW: the two rows are
 * independent settings, so a good Sunday survives a corrupt Mon–Sat. NOT per FIELD: pairing a stored start with a
 * default end invents a window nobody chose that looks deliberate on the printed sheet.
 *
 * A kept row comes back canonical "HH:MM" (`canonicaliseWindowTime`): the workspace compares these as STRINGS, so a
 * stored "6:20" read as a moved window on the masthead, compare's mismatch flag and the printed sheet.
 * @param {any} raw  a stored window, unvalidated: what this function exists to check
 * @returns {{monSat: {start: string, end: string}, sun: {start: string, end: string}}}
 */
export function normaliseWindow(raw) {
    const out = /** @type {any} */ ({});
    for (const row of WINDOW_ROWS) {
        const stored = raw && typeof raw === 'object' ? raw[row] : null;
        out[row] = isValidWindowRow(stored)
            ? { start: canonicaliseWindowTime(stored.start), end: canonicaliseWindowTime(stored.end) }
            : { ...DEFAULT_WINDOW[row] };
    }
    return out;
}

/**
 * The window row that governs a given day key.
 * @param {unknown} win  a window as stored — `normaliseWindow` reads it
 * @param {string} day - a DAYS key ('sun'…'sat')
 */
export function windowForDay(win, day) {
    const w = normaliseWindow(win);
    return day === 'sun' ? w.sun : w.monSat;
}

/**
 * Does the staffed window cover any part of clock hour `hour` on `day`? ANY part, deliberately: the day opens at 06:20,
 * so the 06:00 hour needs cover, and excluding it would hide a hole in the first duty.
 * @param {unknown} win  a window as stored — `normaliseWindow` reads it
 * @param {string} day
 * @param {number} hour - 0–23
 */
export function isHourStaffed(win, day, hour) {
    const row = windowForDay(win, day);
    const start = /** @type {number} */ (windowMinutes(row.start));
    const end   = /** @type {number} */ (windowMinutes(row.end));
    return start < (hour + 1) * 60 && end > hour * 60;
}

/**
 * The hour columns a heat map must show: every hour staffed on ANY day, plus any hour someone is on duty. The second
 * half is the point: a duty running OUTSIDE the window (someone on when the station is not open) is exactly what a
 * reviewer must see. `isHourStaffed` tells the renderer which columns are inside.
 * @param {unknown} win  a window as stored — `normaliseWindow` reads it
 * @param {Record<string, {hours: number[]}>} hourly - calcHourlyCoverage output
 * @param {string[]} days
 * @returns {{minH: number, maxH: number}} maxH is EXCLUSIVE
 */
export function heatSpan(win, hourly, days) {
    let minH = 24, maxH = 0;
    for (const d of days) {
        for (let h = 0; h < 24; h++) {
            const worked = (hourly?.[d]?.hours?.[h] ?? 0) > 0;
            if (worked || isHourStaffed(win, d, h)) {
                if (h < minH) minH = h;
                if (h + 1 > maxH) maxH = h + 1;
            }
        }
    }
    return minH >= maxH ? { minH: 6, maxH: 24 } : { minH, maxH };
}

/**
 * Human-readable, for the Coverage card, the compare column headers and the printed sheet.
 * @param {unknown} win  a window as stored — `normaliseWindow` reads it
 */
export function formatWindow(win) {
    const w = normaliseWindow(win);
    return `Mon–Sat ${w.monSat.start}–${w.monSat.end} · Sun ${w.sun.start}–${w.sun.end}`;
}

/**
 * Do two designs claim different staffed hours? The guard against the header's trap: compare diffs cells, so without
 * this two designs on different spans read as like-for-like.
 * @param {unknown} a  a window as stored — `normaliseWindow` reads it
 * @param {unknown} b  a window as stored — `normaliseWindow` reads it
 */
export function windowsDiffer(a, b) {
    const x = normaliseWindow(a), y = normaliseWindow(b);
    return WINDOW_ROWS.some(r => x[r].start !== y[r].start || x[r].end !== y[r].end);
}

/**
 * Is this window the app default? The default needs no announcement; a moved one always does.
 * @param {unknown} win  a window as stored — `normaliseWindow` reads it
 */
export function isDefaultWindow(win) {
    return !windowsDiffer(win, DEFAULT_WINDOW);
}
