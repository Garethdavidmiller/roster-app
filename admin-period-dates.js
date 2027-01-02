// @ts-check
/**
 * admin-period-dates.js — what a run of booked dates IS, and what it reads as.
 *
 * Owns: stepping a date, deciding whether a day between two bookings breaks the run (`isRestGap`), the words for a
 * date, a range or a list of days, keeping a date, a pair of times or a name on one line, and a failed read's Try again
 * button.
 * Does NOT own: the list, its year or the merge (admin-booked-periods.js). No DOM, session or Firestore of its own.
 *
 * ── THE RULE WORTH KNOWING: A GAP IS NOT THE SAME AS A DAY OFF ──
 * `isRestGap` decides whether two bookings either side of a date are ONE period or two. A Sunday is always a gap: it
 * is uncontracted, so it interrupts nothing. So is a day the BASE roster gives off — UNLESS A RECORD SHOWS THEY CAME
 * BACK FOR IT (Rest Day Working, a swapped-in shift, a Spare turn, an Other day), which makes two bookings. Asked
 * with the member's records (`ovByDate`); without them, the base roster alone, which is how the ✕ asks, on purpose:
 * it walks the days the booking itself spanned (admin-booked-periods.js, `computePeriodDeleteIds`). Anything else, a
 * day whose base shift cannot be resolved included, is NOT a gap: splitting wrongly shows two short periods, but
 * MERGING wrongly claims leave across a day that was worked.
 */

import { DAY_NAMES, MONTH_ABB, getBaseShift, isWorkedShift } from './roster-data.js';
import { escapeHtml } from './html-utils.js';
import { isRestShift } from './override-utils.js';
import { WORKED_OVERRIDE_TYPES } from './admin-shift-types.js';
import { formatDayMonthYear, formatWeekdayDate, formatISO, isSunday, parseISODate } from './date-format.js';
import { andList } from './status-text.js';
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
 * @param {Map<string, any>|null} [ovByDate] the member's records in play, by date (header)
 */
export function isRestGap(dateStr, memberObj, ovByDate = null) {
    if (isSunday(dateStr)) return true;
    if (!memberObj) return false;
    const held = ovByDate && typeof ovByDate.get === 'function' ? ovByDate.get(dateStr) : null;
    // By type: RDW, a swapped-in shift, a Spare turn. By value: an Other day, whose type is not in that set.
    if (held && (WORKED_OVERRIDE_TYPES.has(held.type) || (held.value && isWorkedShift(held.value)))) return false;
    const shift = getBaseShift(memberObj, parseISODate(dateStr));
    return isRestShift(shift);
}

/** "Fri 18 Sep". @param {string} d */
export function fmtPeriodDate(d) {
    return formatWeekdayDate(parseISODate(d));
}

/**
 * "Mon 3 – Fri 7 Aug" within one month; otherwise each end in full. The YEAR is compared too.
 * @param {string} start
 * @param {string} end
 */
export function fmtPeriodRange(start, end) {
    const ds = parseISODate(start);
    const de = parseISODate(end  );
    if (ds.getMonth() === de.getMonth() && ds.getFullYear() === de.getFullYear()) {
        return `${DAY_NAMES[ds.getDay()]} ${ds.getDate()} – ${DAY_NAMES[de.getDay()]} ${de.getDate()} ${MONTH_ABB[de.getMonth()]}`;
    }
    return `${fmtPeriodDate(start)} – ${fmtPeriodDate(end)}`;
}

/** YYYY-MM-DD as "18 March 2026"; "—" for empty input. @param {string} str */
export function formatDisplay(str) {
    return str ? formatDayMonthYear(parseISODate(str)) : '—';
}

/**
 * The days a refused save names: up to three in full, past that the first two and a count, so a long range cannot
 * fill the line. "a day in this save" when there is none to name.
 * @param {string[]} dates YYYY-MM-DD, in the order to name them
 */
export function namedDays(dates) {
    const named = dates.map(fmtPeriodDate);
    if (!named.length) return 'a day in this save';
    if (named.length > 3) return `${named[0]}, ${named[1]} and ${named.length - 2} other days`;
    return andList(named);
}

// ── A DATE, A PAIR OF TIMES OR A NAME IS NEVER SPLIT ACROSS TWO LINES ──
// A browser may break after an en dash and at every space, so at 320px or with larger text a date or a time would
// split. Each such run goes in a `.keep-whole` span (`nowrap`, admin-grid.css). `textContent` is unchanged.
const WHOLE = /(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) )?\d{1,2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*(?: \d{4})?|\d\d:\d\d[–-]\d\d:\d\d/;

/**
 * `text` cut into [piece, keptWhole] runs, for a line built as nodes. An arrow goes inside the piece it points to, where it points to one: a line may
 * break between a no-break space and the box after it.
 * @param {string} text @param {string[]} [names] @returns {Array<[string, boolean]>}
 */
export function keepWholeParts(text, names = []) {
    const named = names.filter(Boolean).map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const re = new RegExp([...named, WHOLE.source].join('|'), 'g');
    /** @type {Array<[string, boolean]>} */ const out = [];
    let at = 0;
    for (const m of text.matchAll(re)) {
        const i = /** @type {number} */ (m.index);
        const arrow = /→[ \u00a0]$/.exec(text.slice(at, i))?.[0] ?? '', from = i - arrow.length;
        if (from > at) out.push([text.slice(at, from), false]);
        out.push([arrow + m[0], true]);
        at = i + m[0].length;
    }
    if (at < text.length) out.push([text.slice(at), false]);
    return out;
}

/**
 * `text` as escaped HTML: each date, pair of clock times and any of `names` on one line, and an arrow with what it points to.
 * @param {string} text @param {string[]} [names] @returns {string}
 */
export function keepWholeHtml(text, names = []) {
    return keepWholeParts(text, names)
        .map(([s, whole]) => whole ? `<span class="keep-whole">${escapeHtml(s)}</span>` : escapeHtml(s).replace(/→ /g, '→\u00a0')).join('');
}

/**
 * Move the comma, semicolon, colon or full stop after a `.keep-whole` piece inside it: the piece is a box of its own, so a
 * line may break straight after it and leave the mark to start the next line.
 * @param {string} html @returns {string}
 */
export const tuckStops = html => html.replace(/(<span class="keep-whole">[^<]*)<\/span>([,;:.]+)/g, '$1$2</span>');

/**
 * A failed read's way back: the same button as the Operations reporting cards' (`card-retry-btn`).
 * @param {string} attrs the id or data attribute its handler finds it by
 * @returns {string}
 */
export function retryButtonHtml(attrs) {
    return `<button type="button" class="btn-action btn-secondary card-retry-btn" ${attrs}>Try again</button>`;
}

/**
 * A receipt's day lines as a `<ul>`, for the week grid and the range cards alike. Built as nodes: the lines carry
 * data.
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
