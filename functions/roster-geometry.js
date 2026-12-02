/**
 * roster-geometry.js — what the roster PDF's OWN GRID says about where each cell is, and the one refusal that
 * follows from it. Tested by roster-geometry.test.mjs (test:functions); the pipeline's contract is
 * `.claude/rules/roster-import.md`.
 *
 * THE PROBLEM: the row read, `sundayScan` and `columnScan` are ONE model's readings of ONE PDF and repeat one
 * positional mistake together; `roster-alignment.js` is independent but WEAK by design (rosters legitimately
 * carry leave, overtime, swaps). The STRONG witness is in the file: the table's rules are DRAWN (stroked
 * `moveTo`/`lineTo` at nine fixed x positions on every page measured — 12 documents,
 * `experiments/roster-pdf-geometry/`), and on a drifted row NOT ONE text object falls inside the Sunday
 * column.
 *
 * WHAT IT DOES (ROADMAP phase 1): does the physical cell hold ANY text? **An AI day the physical cell cannot
 * support is REFUSED, not weighed** — no probability, no repair. A claim (anything not a rest day) in an
 * empty cell becomes UNREADABLE and the WHOLE row starts unticked (the row is misaligned). Measured: **zero
 * false refusals**, every blank-Sunday collapse refused.
 * Not seen: a FULLY occupied week has no empty cell to contradict (it may still trip `roster-alignment.js`);
 * `RD` in an occupied cell needs READING the text (phase 3). (An EMPTY read of a filled cell is
 * `reviewBlankReadsOfFilledCells`; a rest read of an empty weekday cell `reviewRestReadsOfEmptyCells`,
 * roster-prompt.js.)
 *
 * FAIL OPEN, EVERYWHERE, AND SAY SO: pdfjs missing, no grid, an unmatched name, no text layer — "no signal",
 * never an error or a refusal. The returned stats let the client SHOW when the witness did not run.
 *
 * HAZARDS geometry introduces (each found on real files, each tested):
 *   · **The print footer sits INSIDE the grid** ("Page 1 of 3" in the Tuesday column) — filtered by name AND
 *   content.
 *   · **`Vacant` is a real row name, three times** — a member matching MORE than one row gets no signal.
 *   · **Three of six pages can be empty** — skipped by CONTENT, never page number.
 * Not met yet: rules are read in RAW path coordinates and text in TRANSFORMED ones, so a page under a scaling
 * `cm` places no row and fails open (`no-rows`).
 *
 * pdfjs is PINNED EXACTLY, to 6.5.438, here and in the root's copy (dependency-pin-parity.test.mjs). This
 * reads `OPS.constructPath`'s argument shape directly; a change does not throw, it makes every document
 * `no-grid` SILENTLY — run the real-pdfjs tests in roster-geometry.test.mjs on any new version before the pin
 * moves.
 *   · the encoding is `rulesFromOperatorList`'s header; against 4.10.38 the rows read the same on all but
 *   three synthetic drawings (named in `isRectangleOp`), where 6.x reads NO grid and the review says so —
 *   never a different grid;
 *   · the legacy build stays — from 5.x it polyfills `Map.prototype.getOrInsertComputed`, which Node 22 and
 *   24.22 lack;
 *   · `isEvalSupported` is gone (pdf.js PR 21005); WebAssembly is turned off (`useWasm: false`);
 *   · NEVER below 6.5.438: earlier 5.x/6.x can HANG synchronously on a malformed Type 4 function (pdf.js PR
 *   22365), and no time budget can stop a synchronous loop;
 *   · the optional native canvas is pinned too (`overrides`, 1.1.0);
 *   · the in-app PDF viewer runs this version too since 2 Dec 2026, by decision rather than by tie: its
 *   own pin moves on its own (pdf-viewer.js; DECISIONS.md).
 */

'use strict';

const { BLANK_CELL_TOKEN, reviewLabel, headerToDayIndex } = require('./roster-parse-helpers');
const { weekEndingsOnPage } = require('./roster-week-heading');
const { printsNothing, DAY_LABELS } = require('./cell-day-rules');
const { fieldsOf } = require('./caught');

/** Nine vertical rules: NAME + seven days. Anything else is not the roster grid. */
const GRID_COLUMNS = 9;

/** Row names that are the table's own furniture, never a member. */
const FURNITURE_NAME = /^(Sunday|Weekly|MARYLEBONE|Marylebone|Week|Print Date)/i;
/** The one cell content that marks the print footer wherever its name landed. */
const FOOTER_CELL = /\bPage\s+\d+\s+of\s+\d+\b/i;

// ── 1. The drawn rules ──────────────────────────────────────────────────────────────────────────

/**
 * The codes pdfjs writes into a path's data, since 5.4.394 (its `DrawOPS`, which the library does
 * not export, so they are restated here). A renumbering would read no rule at all — every roster
 * `no-grid`, silently — and the real-pdfjs test that pins these codes to the installed library is
 * what says so (roster-geometry.test.mjs).
 */
const PATH_OP = Object.freeze({ moveTo: 0, lineTo: 1, curveTo: 2, quadraticCurveTo: 3, closePath: 4 });
/** How many numbers follow each code. A code missing here cannot be stepped over safely. */
/** @type {Readonly<Record<number, number>>} */
const PATH_OPERANDS = Object.freeze({ 0: 2, 1: 2, 2: 6, 3: 4, 4: 0 });

/**
 * Split one path's data into subpaths — `[{ points: [[x, y], …], ops: [code, …] }]`. Null when the
 * data holds a code this reader does not know, or runs short: an operand cannot be stepped over
 * without knowing how many there are, and reading past one turns every later number into a phantom
 * point. The caller reads nothing from such a path.
 * @param {ArrayLike<number>} data
 */
function subpathsOf(data) {
    /** @type {Array<{ ops: number[], points: number[][] }>} */
    const subpaths = [];
    /** @type {{ ops: number[], points: number[][] }|null} */
    let current = null;
    for (let k = 0; k < data.length;) {
        const op = data[k];
        const n = PATH_OPERANDS[op];
        if (n === undefined || k + 1 + n > data.length) return null;
        if (op === PATH_OP.moveTo || !current) { current = { ops: [], points: [] }; subpaths.push(current); }
        current.ops.push(op);
        // The operands' LAST pair is where the pen ends: a line's or a move's only point, and a
        // curve's end point (a closePath has none).
        current.points.push(n ? [data[k + n - 1], data[k + n]] : []);
        k += 1 + n;
    }
    return subpaths;
}

/**
 * Whether a subpath is EXACTLY what pdfjs writes for a PDF `re` (`buildPath`, 6.5.438): move to the corner,
 * line along x, along y, back along x, close — or for zero width/height, a move, one line and a close. The
 * corner order is the only trace of a `re` 6.x leaves (v4 kept every `re` out of the rules).
 * A hand-drawn box in any other order is read (as v4 did). One drawn in a `re`'s own order and closed with
 * `h`, or `m l h S`, cannot be told apart and is skipped — reading LESS fails open with the review saying so;
 * reading MORE could hand the cell read a WRONG grid, putting a duty on the wrong day. A run of closes counts
 * as one (`re h S` is still a `re`).
 * @param {{ ops: number[], points: number[][] }} subpath
 */
function isRectangleOp({ ops: codes, points: pts }) {
    const { moveTo: M, lineTo: L, closePath: Z } = PATH_OP;
    let n = codes.length;
    while (n > 1 && codes[n - 1] === Z && codes[n - 2] === Z) n--;
    if (n === 5 && codes[0] === M && codes[1] === L && codes[2] === L && codes[3] === L && codes[4] === Z) {
        const [p0, p1, p2, p3] = pts;
        return p1[1] === p0[1] && p2[0] === p1[0] && p3[1] === p2[1] && p3[0] === p0[0];
    }
    if (n === 3 && codes[0] === M && codes[1] === L && codes[2] === Z) {
        const [p0, p1] = pts;
        return p1[0] === p0[0] || p1[1] === p0[1];
    }
    return false;
}

/**
 * Every vertical and horizontal rule STROKED on the page, clustered to 2px. They are line segments, not
 * rectangles (looking for rectangles reported zero rules — a confident wrong answer).
 * The 5.4.394+ encoding: each `constructPath` is `[paintOp, [pathData…], bbox]`, each path ONE flat array of
 * codes (`PATH_OP`) and absolute coordinates; any other shape reads no rule (`no-grid`).
 * A RECTANGLE IS NOT A RULE: what a `re` becomes is skipped (`isRectangleOp`), else a clip or shaded cell
 * adds columns.
 * `s`, `b` and `b*` make pdfjs append a close nobody drew; it is dropped first. Kept, a rule stroked with `s`
 * looked like a zero-width `re` (no grid), and a `re` painted with `s`/`b` read as four rules (a worked
 * Sunday dropped as rest). The real-pdfjs test pins the appended close to the installed library.
 * A curve's end point is NOT the current point, as under v4 (how the corpus was measured); its operands are
 * stepped over (`subpathsOf`).
 * @param {{ fnArray: number[], argsArray: any[] }} ops   a pdfjs operator list
 * @param {Record<string, number>} OPS                     pdfjs's OPS enum
 * @returns {{ vx: number[], hy: number[] }}               ascending x positions, ascending y positions
 */
function rulesFromOperatorList(ops, OPS) {
    const vx = new Set(), hy = new Set();
    // The paint operators that close as they paint (the header). Only real numbers: an OPS table
    // without these names must not make every `undefined` paint operator look like one.
    const closesAsItPaints = new Set([OPS.closeStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]
        .filter(op => typeof op === 'number'));
    for (let i = 0; i < ops.fnArray.length; i++) {
        if (ops.fnArray[i] !== OPS.constructPath) continue;
        const paths = ops.argsArray[i]?.[1];
        if (!Array.isArray(paths)) continue;
        const addedClose = closesAsItPaints.has(ops.argsArray[i]?.[0]);
        for (let p = 0; p < paths.length; p++) {
            const data = paths[p];
            if (!data || typeof data.length !== 'number') continue;
            const subpaths = subpathsOf(data);
            if (!subpaths) continue;
            // pdfjs added its close at the END of the buffer, so it is the last code of the last path.
            const last = subpaths[subpaths.length - 1];
            if (addedClose && p === paths.length - 1 && last?.ops[last.ops.length - 1] === PATH_OP.closePath) {
                last.ops.pop();
                last.points.pop();
            }
            for (const subpath of subpaths) {
                if (isRectangleOp(subpath)) continue;
                const { ops: codes, points } = subpath;
                let cx = 0, cy = 0, sx = 0, sy = 0;
                codes.forEach((code, j) => {
                    const [x, y] = points[j];
                    if (code === PATH_OP.moveTo) { cx = x; cy = y; sx = x; sy = y; }
                    else if (code === PATH_OP.lineTo) {
                        if (Math.abs(x - cx) < 0.6 && Math.abs(y - cy) > 3) vx.add(+((x + cx) / 2).toFixed(1));
                        if (Math.abs(y - cy) < 0.6 && Math.abs(x - cx) > 3) hy.add(+((y + cy) / 2).toFixed(1));
                        cx = x; cy = y;
                    }
                    else if (code === PATH_OP.closePath) { cx = sx; cy = sy; }
                    // A curve (2) or quadratic (3): operands already stepped over; the pen stays put.
                });
            }
        }
    }
    const cluster = (/** @type {Set<number>} */ set, /** @type {number} */ tol) => {
        /** @type {number[]} */
        const out = [];
        for (const v of [...set].sort((p, q) => p - q)) {
            if (out.length && Math.abs(v - out[out.length - 1]) <= tol) continue;
            out.push(v);
        }
        return out;
    };
    return { vx: cluster(vx, 2), hy: cluster(hy, 2) };
}

// ── 2. Text runs → cells ────────────────────────────────────────────────────────────────────────

// ── A CELL'S DAY IS ITS COLUMN'S, SO THE COLUMNS' ORDER IS READ ─────────────────────────────────
//
// Every cell takes its day from its column's POSITION — Sunday first, as every roster measured
// prints. A template printed Monday first would hand every row over a day early, every check
// agreeing. So the header is read before it is dropped: a page whose header names the days in any
// other order gives no rows (`extractRosterGeometry`), and the cell path runs only once a header has
// been read in order (`buildCellTable`, roster-prompt.js). A page printing no header of its own is
// read Sunday first — until another page of the same file prints another order; then it gives no
// rows either, to the witness as much as to the cell path.

/** A header cell's day — `headerToDayIndex` of a line or a word of it — or undefined when it names
 *  none, or more than one. "Sunday", "Sun 30/08" and "30/08 | Sun" all name Sunday.
 *  @param {string} cell @returns {number|undefined} */
function dayNamedBy(cell) {
    const found = new Set();
    for (const line of String(cell ?? '').split('|')) {
        for (const part of [line, ...line.trim().split(/\s+/)]) {
            const day = headerToDayIndex(part);
            if (day !== undefined) found.add(day);
        }
    }
    return found.size === 1 ? [...found][0] : undefined;
}

/** How many of a band's seven day cells must name a day for it to be the day header: SIX. One may be
 *  unreadable (a label printed left of its rule lands in the name column), and with six read, no order
 *  but Sunday to Saturday can pass: a reorder moves at least two days, and only one cell is left to
 *  hide one in. */
const DAY_HEADER_MIN = 6;

/**
 * The days a band names, when it is the day header — its name cell, furniture or empty, plays no part
 * — or null when it is not.
 * @param {string[]} cells @returns {Array<number|undefined>|null}
 */
function headerDays(cells) {
    const days = cells.map(dayNamedBy);
    return days.filter(d => d !== undefined).length >= DAY_HEADER_MIN ? days : null;
}

/** The order every read assumes: each header cell that names a day names its own column's. */
const inWeekOrder = (/** @type {Array<number|undefined>} */ days) => days.every((d, i) => d === undefined || d === i);

/**
 * Assign every text run on one page to its (row, column) cell. PURE (fixtures need no PDF). **Exported for
 * the tests; production never calls it** — `extractRosterGeometry` reads pages through `readGridPage`, which
 * also counts the day header.
 * @param {{ items: Array<{ str: string, x: number, y: number }>, vx: number[], hy: number[] }} page
 * @returns {Array<{ name: string, cells: string[], occupancy: boolean[] }>|null}
 *   null when the page does not carry the nine-column grid (the caller counts it as rejected)
 */
function assignRunsToGrid(page) {
    const read = readGridPage(page);
    return read && read.rows;
}

/**
 * One page: its member rows, and its day header — `headers` read Sunday to Saturday, `misordered`
 * read in any other order. PURE, as `assignRunsToGrid`.
 *
 * @param {{ items: Array<{ str: string, x: number, y: number }>, vx: number[], hy: number[] }} page
 * @returns {{ rows: Array<{ name: string, cells: string[], occupancy: boolean[] }>, headers: number, misordered: number }|null}
 */
function readGridPage({ items, vx, hy }) {
    if (!Array.isArray(vx) || vx.length !== GRID_COLUMNS) return null;
    if (!Array.isArray(hy) || hy.length < 2) return null;

    // Rows: the horizontal rules, top to bottom (PDF y grows upwards). A member's row is the band
    // between two of them.
    const rows = [...hy].sort((p, q) => q - p);
    /** @type {Map<number, { name: string[], cells: Array<Array<{ s: string, x: number, y: number }>> }>} */
    const byRow = new Map();
    for (const it of items || []) {
        const s = String(it.str ?? '').trim();
        if (!s) continue;
        const { x, y } = it;
        const ri = rows.findIndex((r, i) => y < r && (i + 1 >= rows.length || y >= rows[i + 1]));
        if (ri < 0) continue;
        const ci = vx.findIndex((v, i) => i + 1 < vx.length && x >= v - 1 && x < vx[i + 1]);
        if (ci < 0) continue;
        if (!byRow.has(ri)) byRow.set(ri, { name: [], cells: DAY_LABELS.map(() => []) });
        const r = /** @type {any} */ (byRow.get(ri));
        if (ci === 0) r.name.push(s); else r.cells[ci - 1].push({ s, x, y });
    }

    /** @type {Array<{ name: string, cells: string[], occupancy: boolean[] }>} */
    const out = [];
    let headers = 0, misordered = 0;
    for (const [, r] of [...byRow.entries()].sort((p, q) => p[0] - q[0])) {
        const name = r.name.join(' ').replace(/\s+/g, ' ').trim();
        const cells = r.cells.map((/** @type {Array<{ s: string, x: number, y: number }>} */ cellRuns) => {
            // Group by line (y), top line first; within a line, left to right.
            /** @type {Map<number, Array<{ s: string, x: number, y: number }>>} */
            const lines = new Map();
            for (const run of cellRuns) {
                const key = Math.round(run.y);
                const k = [...lines.keys()].find(v => Math.abs(v - key) < 4) ?? key;
                if (!lines.has(k)) lines.set(k, []);
                /** @type {any} */ (lines.get(k)).push(run);
            }
            return [...lines.entries()].sort((p, q) => q[0] - p[0])
                .map(([, runs]) => runs.sort((p, q) => p.x - q.x).map(i => i.s).join('').replace(/\s+/g, ' ').trim())
                .filter(Boolean).join(' | ');
        });
        // The day header, by what its cells NAME (above) — read, then dropped like other furniture.
        const days = headerDays(cells);
        if (days) { if (inWeekOrder(days)) headers++; else misordered++; continue; }
        if (!name || FURNITURE_NAME.test(name)) continue;
        // The footer, by CONTENT — its name is not always the first thing in the row.
        if (cells.some(c => FOOTER_CELL.test(c))) continue;
        // A cell printing only a dash is EMPTY, as it is to every read of a cell (`printsNothing`).
        out.push({ name, cells, occupancy: cells.map(c => !printsNothing(c)) });
    }
    return { rows: out, headers, misordered };
}

// ── 3. The adapter — the only code that touches pdfjs ───────────────────────────────────────────

/** @typedef {{ available: boolean, reason?: string, rows: Array<{ name: string, cells: string[], occupancy: boolean[] }>, pagesRead: number, pagesRejected: number, weekEndings?: Array<{ printed: string, iso: string|null }>, dayHeaders?: number, pagesMisordered?: number }} RosterGeometry */

/**
 * Read the roster PDF's grid. NEVER THROWS — a failure is `available: false` or fewer pages, so the import
 * proceeds as before. Also gathers the `Week Ending:` headings (`weekEndings`) from every page with text
 * (roster-week-heading.js), and the day headers (`dayHeaders`): a page whose header is not Sunday to Saturday
 * is REJECTED, rows and all (`pagesMisordered`), and after one is, a page with no header gives no rows
 * either.
 * @param {Buffer|Uint8Array} pdfBytes
 * @param {{ loadPdfjs?: () => Promise<any>, workBudgetMs?: number, now?: () => number }} [deps]
 *   injectable for tests; default imports the pinned pdfjs-dist (6.5.438), and the budget and clock are
 *   GEOMETRY_WORK_BUDGET_MS and `Date.now`
 * @returns {Promise<RosterGeometry>}
 */
async function extractRosterGeometry(pdfBytes, { loadPdfjs, workBudgetMs = GEOMETRY_WORK_BUDGET_MS, now = Date.now } = {}) {
    /** @type {RosterGeometry & { weekEndings: NonNullable<RosterGeometry['weekEndings']> }} */
    const result = { available: false, rows: [], pagesRead: 0, pagesRejected: 0, weekEndings: [], dayHeaders: 0, pagesMisordered: 0 };
    /** Each page's rows, kept apart until every page is read: whether a page with no day header of its
     *  own can be believed depends on the OTHER pages (below the loop). */
    /** @type {Array<{ page: number, rows: RosterGeometry['rows'], headed: boolean }>} */
    const pageRows = [];
    const deadline = now() + workBudgetMs;
    let pdfjs;
    try {
        pdfjs = await (loadPdfjs || (() => import('pdfjs-dist/legacy/build/pdf.mjs')))();
    } catch (err) {
        result.reason = 'pdfjs-unavailable';
        console.warn(`[roster-geometry] pdfjs-dist could not be loaded — the geometry witness did not run: ${fieldsOf(err).message}`);
        return result;
    }
    let task = null;
    try {
        const data = pdfBytes instanceof Uint8Array ? new Uint8Array(pdfBytes) : new Uint8Array(Buffer.from(pdfBytes));
        // useWasm:false — nothing in a PDF is compiled into code that runs here (by default PDF.js
        // compiles Type 4 functions to WebAssembly). The hang a malformed Type 4 function caused is
        // bounded on BOTH routes only from 6.5.438 (pdf.js PR 22365): never pin below it.
        task = pdfjs.getDocument({ data, useSystemFonts: true, verbosity: 0, useWasm: false });
        const doc = await task.promise;
        for (let p = 1; p <= doc.numPages; p++) {
            // Checked BETWEEN pages, where the loop is genuinely between awaits. Pages already read
            // are kept: they are real evidence about the rows they cover, and stopping early is
            // reported honestly as `partial` rather than thrown away as nothing.
            if (now() >= deadline) {
                result.reason = 'work-budget';
                console.warn(`[roster-geometry] stopped after ${result.pagesRead} page(s) — the ${workBudgetMs}ms work budget was spent`);
                break;
            }
            try {
                const page = await doc.getPage(p);
                const tc = await page.getTextContent();
                if (!tc.items.length) continue;                       // an empty page is not a rejection
                const items = tc.items.map((/** @type {{ str: string, transform: number[] }} */ it) => ({ str: it.str, x: it.transform[4], y: it.transform[5] }));
                result.weekEndings.push(...weekEndingsOnPage(items)); // before the grid: it may reject the page
                const { vx, hy } = rulesFromOperatorList(await page.getOperatorList(), pdfjs.OPS);
                const read = readGridPage({ items, vx, hy });
                if (read === null) { result.pagesRejected++; continue; }
                if (read.misordered) {
                    // Every cell here would be handed over under another day's name (section 2).
                    result.pagesRejected++;
                    result.pagesMisordered = (result.pagesMisordered || 0) + 1;
                    console.warn(`[roster-geometry] page ${p}: its header does not run Sunday to Saturday — no row on it is read`);
                    continue;
                }
                result.pagesRead++;
                result.dayHeaders = (result.dayHeaders || 0) + read.headers;
                pageRows.push({ page: p, rows: read.rows, headed: read.headers > 0 });
            } catch (err) {
                result.pagesRejected++;
                console.warn(`[roster-geometry] page ${p} could not be read: ${fieldsOf(err).message}`);
            }
        }
    } catch (err) {
        result.reason = 'unreadable-pdf';
        console.warn(`[roster-geometry] the PDF could not be opened — the geometry witness did not run: ${fieldsOf(err).message}`);
        return result;
    } finally {
        try { if (task) await task.destroy(); } catch { /* nothing left to free */ }
    }
    // A continuation page (no day header of its own) is read Sunday first — unless a page of the SAME
    // file printed another order; then its rows are left out of the witness and the disputed-Sunday
    // settlement too, which read rows by position just the same (section 2).
    for (const { page, rows, headed } of pageRows) {
        if (!headed && result.pagesMisordered && rows.length) {
            console.warn(`[roster-geometry] page ${page}: no day header, and another page's runs in another order — no row on it is read`);
            continue;
        }
        result.rows.push(...rows);
    }
    result.available = result.rows.length > 0;
    // The honest reason: a page READ that placed no member row is `no-rows`, not `no-text` (a scanned
    // sheet); a grid refused for its day order is `day-order`, not `no-grid` (the operator list).
    if (!result.available && !result.reason) {
        result.reason = result.pagesMisordered ? 'day-order'
            : result.pagesRead ? 'no-rows' : result.pagesRejected ? 'no-grid' : 'no-text';
    }
    return result;
}

// ── 4. The witness ──────────────────────────────────────────────────────────────────────────────

/** Letters only, lower-cased, as a sorted token list — "G. Miller", "Miller G" and "Miller, G." agree. @param {unknown} name @returns {string[]} */
function nameTokens(name) {
    return String(name || '').toLowerCase().split(/[^a-z]+/).filter(Boolean).sort();
}

/**
 * The geometry rows for one member — exactly one, or none. Tier 1: the same letters in any order ("G. Miller"
 * ≡ "Miller G"). Tier 2, only if tier 1 finds nothing: a unique row sharing the surname whose other token
 * starts with the same letter. More than one candidate is NO signal.
 * THE ONE TIE-BREAK: a real Dispatch sheet has an EMPTY placeholder row above the real one, so a tie breaks
 * when EXACTLY ONE tied row has content; two with content stay refused. It never promotes a non-match.
 * ONE ROW CAN STILL ANSWER TWO MEMBERS (tier 2, or two people in one band) — the callers refuse it:
 * `buildCellTable` calls such a grid unusable, and the witness gives neither a signal.
 * @template {{ name: string, occupancy: boolean[] }} Row
 * @param {string} memberName
 * @param {Row[]} rows
 * @returns {Row|null}  one of `rows` itself, so it keeps whatever else a row carries (`cells`)
 */
function matchGeometryRow(memberName, rows) {
    const want = nameTokens(memberName);
    if (!want.length) return null;
    const exact = rows.filter(r => nameTokens(r.name).join(' ') === want.join(' '));
    if (exact.length === 1) return exact[0];
    if (exact.length > 1) return soleOccupied(exact);
    const surname = want.reduce((a, b) => (b.length > a.length ? b : a), '');
    const initials = want.filter(t => t !== surname).map(t => t[0]);
    const loose = rows.filter(r => {
        const t = nameTokens(r.name);
        if (!t.includes(surname)) return false;
        const rest = t.filter(x => x !== surname).map(x => x[0]);
        return initials.every(i => rest.includes(i));
    });
    return loose.length === 1 ? loose[0] : soleOccupied(loose);
}

/**
 * The one tied row that says anything — or null when none does, or more than one does.
 * @template {{ name: string, occupancy: boolean[] }} Row
 * @param {Row[]} tied
 * @returns {Row|null}
 */
function soleOccupied(tied) {
    const occupied = tied.filter(r => Array.isArray(r.occupancy) && r.occupancy.some(Boolean));
    return occupied.length === 1 ? occupied[0] : null;
}

/** A parsed value that asserts SOMETHING happened on the day — the only kind an empty cell can refute. @param {unknown} v @returns {boolean} */
function isClaim(v) {
    if (typeof v !== 'string') return false;
    const s = v.trim();
    if (!s || s.startsWith('UNKNOWN|')) return false;
    const u = s.toUpperCase();
    return u !== 'RD' && u !== 'OFF' && u !== BLANK_CELL_TOKEN;
}

/**
 * Refuse every AI day the PDF's own grid cannot support (modifies `safeEntries` in place).
 * @param {Array<{ memberName: string, shifts: Record<string, string> }>} safeEntries
 * @param {RosterGeometry|null|undefined} geometry
 * @param {string[]} dates   7 ISO dates, Sunday first
 * @returns {{ status: 'complete'|'partial'|'unavailable', refused: Array<{ memberName: string, dates: string[] }>,
 *             checked: number, total: number, unmatched: string[], ran: boolean }}
 *   `ran` says whether the witness got past its own preconditions at all. It exists because
 *   `checked === 0` cannot distinguish "there was no grid to compare against" from "there was a
 *   grid and it matched nobody", and `geometryCoverage` below has to tell those apart.
 */
function applyGeometryWitness(safeEntries, geometry, dates) {
    const stats = { status: /** @type {'complete'|'partial'|'unavailable'} */ ('unavailable'),
        refused: /** @type {Array<{ memberName: string, dates: string[] }>} */ ([]),
        checked: 0, total: safeEntries.length, unmatched: /** @type {string[]} */ ([]), ran: false };
    if (!geometry || !geometry.available || !Array.isArray(geometry.rows) || !geometry.rows.length) return stats;
    if (!Array.isArray(dates) || dates.length < 7) return stats;
    stats.ran = true;

    // A ROW TWO MEMBERS MATCH SPEAKS FOR NEITHER (`matchGeometryRow` says how one can): its cells are
    // at most one person's. Both count as not covered, which the review states, and a disputed Sunday
    // of theirs goes to the review (`settleDisputedSundays`).
    const rowOf = new Map(safeEntries.map(e => [e, matchGeometryRow(e.memberName, geometry.rows)]));
    /** @type {Map<object, number>} */
    const holders = new Map();
    for (const row of rowOf.values()) if (row) holders.set(row, (holders.get(row) || 0) + 1);

    for (const entry of safeEntries) {
        const row = rowOf.get(entry);
        if (!row || /** @type {number} */ (holders.get(row)) > 1) { stats.unmatched.push(entry.memberName); continue; }
        stats.checked++;
        /** @type {string[]} */
        const refusedDates = [];
        for (let i = 0; i < 7; i++) {
            const d = dates[i];
            const v = entry.shifts[d];
            if (!isClaim(v) || row.occupancy[i]) continue;
            // THE RULE. Not weighed, not repaired — refused, with both facts stated. A cell printing
            // only a dash is empty to the grid (`printsNothing`), and the admin is told what it holds.
            const printed = String(/** @type {any} */ (row).cells?.[i] ?? '').trim();
            const cell = printed && printsNothing(printed) ? `holds only "${printed}"` : 'is empty';
            console.warn(`[parseRosterPDF] ${entry.memberName} ${d}: "${v}" was read for ${DAY_LABELS[i]}, but the PDF's ${DAY_LABELS[i]} cell on that row is EMPTY — refused (the row is probably a day out)`);
            entry.shifts[d] = `UNKNOWN|${reviewLabel(v)} was read here, but this cell ${cell} on the PDF — the row may be a day out`;
            refusedDates.push(d);
        }
        if (refusedDates.length) stats.refused.push({ memberName: entry.memberName, dates: refusedDates });
    }
    stats.status = stats.checked === 0 ? 'unavailable' : stats.checked >= stats.total ? 'complete' : 'partial';
    return stats;
}

/**
 * The coverage figure the ADMIN is shown — counted over the rows that reach the review, not over
 * everything the model returned. `applyGeometryWitness` runs before hallucinated names are filtered
 * out, and an invented name can only ever be `unmatched`, so it would make a fully checked review
 * read `partial` — a warning that cries wolf. Both figures here come from ONE population, and
 * recounting can only ever REMOVE an unchecked row, never add a checked one.
 *
 * @param {{ checked: number, total: number, unmatched: string[], ran: boolean }} stats  from applyGeometryWitness
 * @param {string[]} reviewedNames  the member names that actually reach the review table
 * @returns {{ status: 'complete'|'partial'|'unavailable', checked: number, total: number }}
 */
function geometryCoverage(stats, reviewedNames) {
    // The witness never ran — no grid, no pdfjs, a timeout. `unmatched` is empty in that case, so
    // recounting would call every reviewed row "checked" and report a check that never happened.
    // This branch is the whole reason `ran` exists.
    if (!stats || !stats.ran) return { status: 'unavailable', checked: 0, total: reviewedNames.length };
    const unmatched = new Set(stats.unmatched);
    const total = reviewedNames.length;
    const checked = reviewedNames.filter(n => !unmatched.has(n)).length;
    return { status: checked === 0 ? 'unavailable' : checked >= total ? 'complete' : 'partial', checked, total };
}

/**
 * How long the caller WAITS for the grid read each time. The read is awaited BEFORE the model call (a usable
 * grid picks the prompt), so it is on the critical path; only a wait that gave up is repeated after the model
 * answers (`settledGeometry`) — at worst two budgets. **Stopping the wait is not stopping the work** (as
 * `fetch-timeout.js`): `workBudgetMs` bounds the CPU between pages; this bounds the wait.
 */
const GEOMETRY_WAIT_BUDGET_MS = 8000;

/** The absolute cap on the extraction itself, checked between pages. Generous: a read that outlasts
 *  the first wait goes on running through the model call, and the corpus reads 12 documents in well
 *  under a second each — this is for the pathological case, not the ordinary one. */
const GEOMETRY_WORK_BUDGET_MS = 45000;

/**
 * Wait for the witness, but not for ever. Returns whatever it produced, or a fail-open
 * `RosterGeometry` saying it timed out — the same shape `applyGeometryWitness` already handles, so
 * the timeout lands on `status: 'unavailable'` and reaches the admin through the review banner
 * rather than being assumed away.
 * @param {Promise<RosterGeometry>} promise
 * @param {number} [ms]
 * @returns {Promise<RosterGeometry>}
 */
async function awaitGeometryWithin(promise, ms = GEOMETRY_WAIT_BUDGET_MS) {
    /** @type {ReturnType<typeof setTimeout>|undefined} */
    let timer;
    /** @type {RosterGeometry} */
    const timedOut = { available: false, reason: 'wait-timeout', rows: [], pagesRead: 0, pagesRejected: 0 };
    try {
        return await Promise.race([
            // A function documented never to throw rejected — the import survives it: fail open.
            promise.catch(err => {
                console.warn(`[roster-geometry] the witness rejected, which it is not meant to do: ${err && err.message}`);
                return { available: false, reason: 'threw', rows: [], pagesRead: 0, pagesRejected: 0 };
            }),
            new Promise(resolve => { timer = setTimeout(() => {
                console.warn(`[roster-geometry] gave up waiting after ${ms}ms — the import proceeds without the second witness`);
                resolve(timedOut);
            }, ms); }),
        ]);
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Reuse a settled geometry result; ask again ONLY when the early wait timed out (`wait-timeout`) — the
 * extraction is still running, and reusing the fail-open object would lose the geometry path and the witness
 * on a slow PDF. Any other reason is settled; re-asking would spend the budget again. A function, so the
 * coordinator has no branch to get wrong.
 * @param {RosterGeometry|null|undefined} early   what the pre-model wait returned
 * @param {Promise<RosterGeometry>} promise       the SAME extraction, still running on a timeout
 * @param {(p: Promise<RosterGeometry>) => Promise<RosterGeometry>} [again]  injectable for tests
 * @returns {Promise<RosterGeometry>}
 */
async function settledGeometry(early, promise, again = awaitGeometryWithin) {
    if (early && early.reason === 'wait-timeout') return again(promise);
    return /** @type {any} */ (early);
}

module.exports = {
    settledGeometry,
    GEOMETRY_WAIT_BUDGET_MS,
    GEOMETRY_WORK_BUDGET_MS,
    awaitGeometryWithin,
    GRID_COLUMNS,
    rulesFromOperatorList,
    assignRunsToGrid,
    readGridPage,
    extractRosterGeometry,
    matchGeometryRow,
    geometryCoverage,
    applyGeometryWitness,
    // exposed for the tests that pin the vocabulary
    _isClaim: isClaim,
    _nameTokens: nameTokens,
    // …and the path codes, which the real-pdfjs test holds to the installed library
    _PATH_OP: PATH_OP,
};
