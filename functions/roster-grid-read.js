/**
 * roster-grid-read.js — the week as the PDF's own GRID gives it: which member and day each cell belongs to, and what it
 * says, with no AI. Tests: roster-grid-read.test.mjs, index-endpoints.test.mjs. Contract:
 * `.claude/rules/roster-import.md`.
 *
 * WHY NO MODEL: the grid places every cell by coordinate, and `normaliseShift` reads what is printed in it. Over fifteen
 * real sheets (three grades, five weeks) that read 1,440 of 1,453 filled cells, and all but two of the other thirteen
 * by the training and assessment rule (roster-other-days.js). A model added a ~15s wait and a way to be wrong: it could
 * report a filled cell as empty, or an empty one as a rest day. A cell the rules cannot read goes to the review, naming
 * what is printed.
 *
 * THE DAY IS THE COLUMN'S POSITION, so that order is checked against the sheet's own header (`dayHeaders`): out of
 * order, or unread, and the AI reads the PDF instead.
 *
 * A CELL IS READ WHOLE, its lines joined: every non-first line measured is a DUTY code (`CEA 10`, `SUP 1`, `Dispatch`),
 * which `normaliseShift` drops after a time, keeping an RDW marker or refusing a status code. Never "take the first
 * line": a non-worked day's code, annual leave included, is where a duty code would be.
 */

'use strict';

const { readPrintedCell } = require('./roster-parse-helpers');
const { matchGeometryRow, isOnSheet } = require('./roster-geometry');
const { blankCellMeaning, printsNothing, DAY_LABELS } = require('./cell-day-rules');

/**
 * Project the geometry rows onto the members this read is for. ALL OR NOTHING, PER DOCUMENT: the caller passes the
 * names THIS roster should cover (never every active member, who span all roster types and hidden Management), and one
 * miss falls the whole document back to the AI's read of the PDF, which keeps the witness, cross-checks and breaker.
 * Half by coordinate and half by the model's eye, unlabelled on the review, is the one shape that must not ship.
 * **SOMEBODY NOT ON THIS WEEK'S SHEET IS NOT A MISS** (`offSheet`): where every page's text was read and their surname
 * is printed nowhere on the file (`isOnSheet`), there is no row to have missed. Everybody else is still read here, and the
 * review names them as not found. Counted as a miss, one person off the sheet handed the whole week to the AI, which
 * asked about printed rest days (owner, 24 Dec 2026). At most a quarter of the names, or it is the wrong sheet.
 * The coordinator LOGS the path taken, the reason and the unmatched count on every parse — read that line first.
 * **Two more fallbacks**: no header read naming Sunday to Saturday (`no-day-header`); and ONE row matched by TWO
 * members (`matchGeometryRow`), at most one person's week (`shared-row`, names in `shared`).
 * @param {{ available?: boolean, rows?: Array<{ name: string, cells: string[], occupancy: boolean[] }>, dayHeaders?: number, reason?: string, letters?: string }|null|undefined} geometry
 * @param {string[]} memberNames
 * @returns {{ usable: boolean, reason: string, rows: Array<{ memberName: string, cells: string[] }>,
 *             unmatched: string[], shared: string[], offSheet: string[] }}
 */
function buildCellTable(geometry, memberNames) {
    /** @type {ReturnType<typeof buildCellTable>} */
    const out = { usable: false, reason: '', rows: [], unmatched: [], shared: [], offSheet: [] };
    if (!geometry || !geometry.available || !Array.isArray(geometry.rows) || !geometry.rows.length) {
        // The read's own reason where it gave one (`day-order`, `wait-timeout` …): the path line prints it.
        out.reason = (geometry && geometry.reason) || 'no-grid';
        return out;
    }
    if (!(Number(geometry.dayHeaders) > 0)) {
        out.reason = 'no-day-header';
        return out;
    }
    if (!Array.isArray(memberNames) || !memberNames.length) {
        out.reason = 'no-members';
        return out;
    }
    /** @type {Map<object, string[]>} */
    const holders = new Map();
    for (const name of memberNames) {
        const row = matchGeometryRow(name, geometry.rows);
        if (!row && !isOnSheet(name, /** @type {any} */ (geometry))) { out.offSheet.push(name); continue; }
        // All seven cells, or a short `cells` array becomes a blank DAY rather than a missing one.
        if (!row || !Array.isArray(row.cells) || row.cells.length !== 7) {
            out.unmatched.push(name);
            continue;
        }
        holders.set(row, [...(holders.get(row) || []), name]);
        out.rows.push({ memberName: name, cells: row.cells.map(c => String(c == null ? '' : c).trim()) });
    }
    out.shared = [...holders.values()].filter(names => names.length > 1).flat();
    if (out.unmatched.length || out.offSheet.length * 4 > memberNames.length) { out.reason = 'incomplete'; return out; }
    if (out.shared.length) { out.reason = 'shared-row'; return out; }
    if (!out.rows.length) { out.reason = 'no-rows'; return out; }
    out.usable = true;
    out.reason = 'ok';
    return out;
}

/**
 * What one printed cell says on its day: an empty one (or a lone dash) is decided by the DAY — rest on a Sunday, a
 * question Monday to Saturday.
 * @param {string} text  the cell's printed lines, joined by ` | `
 * @param {number} dayIndex  0 = Sunday
 * @returns {string} a shift value, or an `UNKNOWN|…` sentinel for the review
 */
function readGridCell(text, dayIndex) {
    if (printsNothing(text)) return blankCellMeaning(dayIndex, DAY_LABELS[dayIndex]);
    return readPrintedCell(text);
}

/**
 * Every member's week, read from their own cells.
 * @param {Array<{ memberName: string, cells: string[] }>} rows  `buildCellTable(...).rows`
 * @param {string[]} dates  7 ISO dates, Sunday first
 * @returns {import('./roster-parse-helpers').SafeEntry[]}
 */
function readGridWeek(rows, dates) {
    return rows.map(({ memberName, cells }) => ({
        memberName,
        shifts: Object.fromEntries(dates.map((date, i) => [date, readGridCell(cells[i], i)])),
    }));
}

module.exports = { buildCellTable, readGridWeek };
