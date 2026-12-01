// @ts-check
/**
 * admin-period-dates.js — what a run of booked dates IS, and what it reads as.
 *
 * Owns: the four pure answers the Recorded-dates lists are built from — step a date (`addDays`),
 *   decide whether a day between two bookings breaks the run (`isRestGap`), and put a date
 *   (`fmtPeriodDate`) or a range (`fmtPeriodRange`) into the words a manager reads — and, since
 *   v25.90, name the days a refused save found changed (`namedDays`), in the same words — and keep a
 *   date, a pair of times or a name on one line where the page writes them (`keepWholeParts`,
 *   `keepWholeHtml`, `receiptListNode`), and a failed read's ↻ Try again (`retryButtonHtml`).
 * Does NOT own: the list, its year selector, the merge, or any DOM. Those are
 *   `admin-booked-periods.js`, which already takes all four as injected handles.
 * Edit here for: what counts as a gap, or how a period is worded.
 *
 * ── WHY IT IS ITS OWN MODULE ──────────────────────────────────────────────────────────
 *
 * They were nested inside `admin-app.js`'s `init()` — a 1,600-line function on a coordinator with
 * nine lines of ratchet headroom — and were already being passed OUT of it as `isRestGap`,
 * `addDays`, `fmtDate` and `fmtRange`. Code that is handed to another module as a set of named
 * collaborators is that module's neighbour, not the coordinator's private business; the only thing
 * keeping it in a closure was that nobody had moved it. Nothing here touches a DOM, a session or
 * Firestore, so it loads in Node and can finally be tested directly.
 *
 * ── THE RULE WORTH KNOWING: A GAP IS NOT THE SAME AS A DAY OFF ─────────────────────────────────
 *
 * `isRestGap` decides whether two bookings either side of a date are ONE period or two. A Sunday is
 * always a gap — Sundays are uncontracted for every grade, so leave is never recorded on one and a
 * Sunday sitting between two booked weeks did not interrupt anything. A day the member's BASE
 * roster gives them off is a gap for the same reason: they were not due to work it, so it is not a
 * day they came back for — UNLESS A RECORD SHOWS THEY DID (review, Nov 2026): Rest Day Working, a shift
 * swapped onto it, a Spare turn or an Other day is a day they came back for — somebody at work, which is
 * the question `WORKED_OVERRIDE_TYPES` answers — and two runs of leave either side of it are two
 * bookings. Asked of the member's records in play (`ovByDate`); without them, the base roster alone —
 * which is how the ✕ asks, on purpose: its reach and its edge Sunday walk the days the booking itself
 * spanned, whatever has been recorded on them since (admin-booked-periods.js, `computePeriodDeleteIds`).
 * Anything else — including a day whose base shift cannot be resolved, which is what a null member
 * gives — is NOT a gap, so the run is split. Splitting wrongly shows a manager two short periods
 * instead of one; MERGING wrongly claims leave across a day that was worked, which is the direction
 * that misreads the record.
 */

import { DAY_NAMES, MONTH_ABB, getBaseShift, formatISO, isSunday, parseISODate, isWorkedShift, escapeHtml } from './roster-data.js';
import { isRestShift } from './override-utils.js';
import { WORKED_OVERRIDE_TYPES } from './admin-shift-types.js';
import { formatDayMonthYear, formatWeekdayDate } from './date-format.js';
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

/**
 * @param {string} dateStr
 * @param {number} n
 */
export function addDays(dateStr, n) {
    const d = parseISODate(dateStr);
    d.setDate(d.getDate() + n);
    return formatISO(d);
}

/**
 * @param {string} dateStr
 * @param {TeamMember|null|undefined} memberObj
 * @param {Map<string, any>|null} [ovByDate] the member's records in play, keyed by date: a base rest day
 *        one of them shows was WORKED is not a gap (header)
 */
export function isRestGap(dateStr, memberObj, ovByDate = null) {
    if (isSunday(dateStr)) return true; // Sunday — uncontracted
    if (!memberObj) return false;
    const held = ovByDate && typeof ovByDate.get === 'function' ? ovByDate.get(dateStr) : null;
    // Came back for it: RDW, a swapped-in shift, a Spare turn (its value is not a worked shift, its type is
    // at work), an Other day.
    if (held && (WORKED_OVERRIDE_TYPES.has(held.type) || (held.value && isWorkedShift(held.value)))) return false;
    const shift = getBaseShift(memberObj, parseISODate(dateStr));
    return isRestShift(shift);
}

/** "Fri 18 Sep" — `formatWeekdayDate`'s spelling, read off a YYYY-MM-DD (date-format.js owns the words).
 *  @param {string} d */
export function fmtPeriodDate(d) {
    return formatWeekdayDate(parseISODate(d));
}

/**
 * @param {string} start
 * @param {string} end
 */
export function fmtPeriodRange(start, end) {
    const ds = parseISODate(start);
    const de = parseISODate(end  );
    if (ds.getMonth() === de.getMonth()) {
        return `${DAY_NAMES[ds.getDay()]} ${ds.getDate()} – ${DAY_NAMES[de.getDay()]} ${de.getDate()} ${MONTH_ABB[de.getMonth()]}`;
    }
    return `${fmtPeriodDate(start)} – ${fmtPeriodDate(end)}`;
}

/**
 * Formats YYYY-MM-DD as "18 March 2026" — `formatDayMonthYear`'s spelling (date-format.js owns the
 * words). Returns "—" for empty input. (Moved from admin-overrides.js, which re-exports it, when that
 * file reached its line cap.)
 * @param {string} str
 */
export function formatDisplay(str) {
    return str ? formatDayMonthYear(parseISODate(str)) : '—';
}

/**
 * The days a refused save names: "Tue 3 Nov", "Tue 3 Nov and Wed 4 Nov", "Tue 3 Nov, Wed 4 Nov
 * and Thu 5 Nov" — past three, the first two and a count, so a long range cannot fill the line. "a day
 * in this save" when there is none to name.
 * @param {string[]} dates YYYY-MM-DD, in the order to name them
 */
export function namedDays(dates) {
    const named = dates.map(fmtPeriodDate);
    if (!named.length) return 'a day in this save';
    if (named.length > 3) return `${named[0]}, ${named[1]} and ${named.length - 2} other days`;
    return named.length === 1 ? named[0] : `${named.slice(0, -1).join(', ')} and ${named[named.length - 1]}`;
}

// ── A DATE, A PAIR OF TIMES OR A NAME IS NEVER SPLIT ACROSS TWO LINES (polish, 29 Nov 2026) ─────────
// A browser may break a line after an en dash and at every space, so at 320px, or with a phone's larger
// text, the lines this page writes read "RDW 13:30–" / "21:00", "4 December 2026 – 6" / "December 2026"
// and "for D." / "Minto". Each such run goes in a `.keep-whole` span (`white-space: nowrap`, admin.css),
// so a line breaks only BETWEEN them. The words do not change: `textContent` reads the same sentence.
const WHOLE = /(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) )?\d{1,2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*(?: \d{4})?|\d\d:\d\d[–-]\d\d:\d\d/;

/**
 * `text` cut into [piece, keptWhole] runs — for a line built as nodes from data, where no markup is assembled.
 * @param {string} text @param {string[]} [names] @returns {Array<[string, boolean]>}
 */
export function keepWholeParts(text, names = []) {
    const named = names.filter(Boolean).map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const re = new RegExp([...named, WHOLE.source].join('|'), 'g');
    /** @type {Array<[string, boolean]>} */ const out = [];
    let at = 0;
    for (const m of text.matchAll(re)) {
        const i = /** @type {number} */ (m.index);
        if (i > at) out.push([text.slice(at, i), false]);
        out.push([m[0], true]);
        at = i + m[0].length;
    }
    if (at < text.length) out.push([text.slice(at), false]);
    return out;
}

/**
 * `text` as escaped HTML with each date and each pair of clock times kept on one line — and each of
 * `names` (a member's name) too, wherever it appears.
 * @param {string} text @param {string[]} [names] @returns {string}
 */
export function keepWholeHtml(text, names = []) {
    return keepWholeParts(text, names)
        .map(([s, whole]) => whole ? `<span class="keep-whole">${escapeHtml(s)}</span>` : escapeHtml(s)).join('');
}

/**
 * A failed read's way back on this page: the same button as the Operations reporting cards' (`card-retry-btn`,
 * operations-reports.js) — a real `<button>`, a thumb's size, the words "↻ Try again". It is drawn by Saved Changes,
 * by the week grid and asked for by the leave cards (`RETRY_LINE`, admin-range-booking.js).
 * @param {string} attrs the id or data attribute its handler finds it by
 * @returns {string}
 */
export function retryButtonHtml(attrs) {
    return `<button type="button" class="btn-action btn-secondary card-retry-btn" ${attrs}>↻ Try again</button>`;
}

/**
 * A receipt's day lines as a `<ul>`, each date and pair of times kept on one line (`keepWholeParts`) — built as
 * nodes, because the lines carry names and values that are data. The week grid's receipt and the range cards' use
 * it, so the two cannot wrap a line differently.
 * @param {Document} doc @param {string[]} lines
 * @returns {HTMLUListElement}
 */
export function receiptListNode(doc, lines) {
    const ul = doc.createElement('ul');
    for (const l of lines) {
        const li = doc.createElement('li');
        for (const [s, whole] of keepWholeParts(l)) {
            if (!whole) { li.appendChild(doc.createTextNode(s)); continue; }
            const span = doc.createElement('span');
            span.className = 'keep-whole';
            span.textContent = s;
            li.appendChild(span);
        }
        ul.appendChild(li);
    }
    return ul;
}
