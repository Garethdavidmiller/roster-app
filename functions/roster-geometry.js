/**
 * roster-geometry.js — what the roster PDF's OWN GRID says about where each cell is, and the one refusal that follows
 * from it. Tests: roster-geometry.test.mjs; the pipeline's contract is `.claude/rules/roster-import.md`.
 *
 * THE PROBLEM: the row read, `sundayScan` and `columnScan` are ONE model's readings of ONE PDF and repeat one
 * positional mistake together; `roster-alignment.js` is independent but WEAK by design (rosters legitimately carry
 * leave, overtime, swaps). The STRONG witness is in the file: the table's rules are DRAWN (stroked `moveTo`/`lineTo` at
 * nine fixed x positions on every page of 12 documents measured), and on a drifted
 * row NOT ONE text object falls inside the Sunday column.
 *
 * WHAT IT DOES: does the physical cell hold ANY text? **An AI day the physical cell cannot support is REFUSED, not
 * weighed** — no probability, no repair. A claim (anything not a rest day) in an empty cell becomes UNREADABLE and the
 * WHOLE row starts unticked. Measured: **zero false refusals**, every blank-Sunday collapse refused.
 * A day the AI read as something other than its cell PRINTS is asked about too (`holdToCells`): a FULLY occupied week read
 * a day out has no empty cell to contradict it, and nor has an `RD` read where a shift is printed.
 *
 * FAIL OPEN, EVERYWHERE, AND SAY SO: pdfjs missing, no grid, an unmatched name, no text layer — "no signal", never an
 * error or a refusal. The returned stats let the client SHOW when the witness did not run.
 *
 * HAZARDS geometry introduces (each found on real files, each tested):
 *   · **The print footer sits INSIDE the grid** ("Page 1 of 3" in the Tuesday column) — filtered by name AND content.
 *   · **`Vacant` is a real row name, three times** — a member matching MORE than one row gets no signal.
 *   · **Three of six pages can be empty** — skipped by CONTENT, never page number.
 *   · Rules are read in RAW path coordinates and text in TRANSFORMED ones, so a page under a scaling `cm` places no row
 *     and fails open (`no-rows`).
 *
 * pdfjs is PINNED EXACTLY, to 6.5.438, here and in the root's copy (dependency-pin-parity.test.mjs). This reads
 * `OPS.constructPath`'s argument shape directly; a change there does not throw, it makes every document `no-grid`
 * SILENTLY — run the real-pdfjs tests in roster-geometry.test.mjs on any new version before the pin moves.
 *   · NEVER below 6.5.438: earlier 5.x/6.x can HANG synchronously on a malformed Type 4 function (pdf.js PR 22365), and
 *     no time budget can stop a synchronous loop;
 *   · on three synthetic drawings (named in `isRectangleOp`) 6.x reads NO grid where v4 read one, and the review says
 *     so — never a different grid;
 *   · the legacy build stays: it polyfills `Map.prototype.getOrInsertComputed`, which Node 22 and 24.22 lack;
 *   · the optional native canvas is pinned too (`overrides`, 1.2.1);
 *   · the in-app PDF viewer's pin moves on its own (pdf-viewer.js; DECISIONS.md).
 */

'use strict';

const { reviewLabel, headerToDayIndex, readPrintedCell, ACROSS_DAYS } = require('./roster-parse-helpers');
const { weekEndingsOnPage } = require('./roster-week-heading');
const { BLANK_CELL_TOKEN, printsNothing, blankCellMeaning, DAY_LABELS } = require('./cell-day-rules');
const { fieldsOf } = require('./caught');

/** Nine vertical rules bounding NAME + seven days. Anything else is not the roster grid. */
const GRID_COLUMNS = 9;

/** Row names that are the table's own furniture, never a member. */
const FURNITURE_NAME = /^(Sunday|Weekly|MARYLEBONE|Marylebone|Week|Print Date)/i;
/** A shift's times in a NAME cell. pdfjs joins two text runs printed almost touching, so a long name can carry its own
 * Sunday shift with it, leaving a Sunday cell that looks empty — and an empty Sunday is a rest day. */
const NAME_WITH_TIMES = /\d{1,2}[:.]?\d{2}\s*[-–]\s*\d{1,2}[:.]?\d{2}/;
/** The one cell content that marks the print footer wherever its name landed. */
const FOOTER_CELL = /\bPage\s+\d+\s+of\s+\d+\b/i;

// ── 1. The drawn rules ──

/**
 * The codes pdfjs writes into a path's data (its `DrawOPS`, which the library does not export). A renumbering would
 * read no rule at all — every roster `no-grid`, silently — so the real-pdfjs test pins these to the installed library.
 */
const PATH_OP = Object.freeze({ moveTo: 0, lineTo: 1, curveTo: 2, quadraticCurveTo: 3, closePath: 4 });
/** How many numbers follow each code. A code missing here cannot be stepped over safely. */
/** @type {Readonly<Record<number, number>>} */
const PATH_OPERANDS = Object.freeze({ 0: 2, 1: 2, 2: 6, 3: 4, 4: 0 });

/**
 * Split one path's data into subpaths — `[{ points: [[x, y], …], ops: [code, …] }]`. Null when the data holds an
 * unknown code or runs short: without knowing how many operands to step over, every later number becomes a phantom
 * point, so the caller reads nothing from such a path.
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
        // The operands' LAST pair is where the pen ends (a closePath has none).
        current.points.push(n ? [data[k + n - 1], data[k + n]] : []);
        k += 1 + n;
    }
    return subpaths;
}

/**
 * Whether a subpath is EXACTLY what pdfjs writes for a PDF `re` (`buildPath`): move to the corner, line along x, along
 * y, back along x, close — or for zero width/height, a move, one line and a close. The corner order is the only trace
 * of a `re` that 6.x leaves.
 * A hand-drawn box in any other order is read. One drawn in a `re`'s own order and closed with `h`, or `m l h S`,
 * cannot be told apart and is skipped: reading LESS fails open with the review saying so; reading MORE could hand over
 * a WRONG grid, putting a duty on the wrong day. A run of closes counts as one (`re h S` is still a `re`).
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
 * Every vertical and horizontal rule STROKED on the page, clustered to 2px. They are line segments, not rectangles.
 * Each `constructPath` is `[paintOp, [pathData…], bbox]`, each path ONE flat array of codes (`PATH_OP`) and absolute
 * coordinates; any other shape reads no rule (`no-grid`).
 * A RECTANGLE IS NOT A RULE: a `re` is skipped (`isRectangleOp`), else a clip or shaded cell adds columns.
 * `s`, `b` and `b*` make pdfjs append a close nobody drew; it is dropped first. Kept, a rule stroked with `s` looks
 * like a zero-width `re` (no grid), and a `re` painted with `s`/`b` reads as four rules (a worked Sunday dropped as
 * rest).
 * A curve's end point is NOT taken as the current point, which is how the corpus was measured.
 * @param {{ fnArray: number[], argsArray: any[] }} ops   a pdfjs operator list
 * @param {Record<string, number>} OPS                     pdfjs's OPS enum
 * @returns {{ vx: number[], hy: number[] }}               ascending x positions, ascending y positions
 */
function rulesFromOperatorList(ops, OPS) {
    const vx = new Set(), hy = new Set();
    /** @type {Array<{ y: number, from: number, to: number }>} */
    const drawn = [];
    // The paint operators that close as they paint (above). Only real numbers: without these names in OPS, every
    // `undefined` paint operator would look like one.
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
            // pdfjs adds its close at the END of the buffer: the last code of the last path.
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
                        if (Math.abs(y - cy) < 0.6 && Math.abs(x - cx) > 3) {
                            const at = +((y + cy) / 2).toFixed(1);
                            hy.add(at);
                            drawn.push({ y: at, from: Math.min(x, cx), to: Math.max(x, cx) });
                        }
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
    const columns = cluster(vx, 2), rows = cluster(hy, 2);
    return { vx: columns, hy: columns.length === GRID_COLUMNS ? rows.filter(y => dividesRows(y, drawn, columns)) : rows };
}

/**
 * Does the line at this height divide two rows? A rule between rows crosses the row; an UNDERLINE stops with its words,
 * though a long note's can cross its whole cell. Taken for a rule, one underline would split its row in two, and that
 * week's text on the side with no name would be lost: a worked Sunday read as rest, a sick day as the shift above it. So:
 * at least half the row's cells, each crossed whole.
 * @param {number} y @param {Array<{ y: number, from: number, to: number }>} drawn @param {number[]} columns
 */
function dividesRows(y, drawn, columns) {
    /** The runs drawn at this height, joined where they touch. @type {Array<{ from: number, to: number }>} */
    const runs = [];
    for (const { from, to } of drawn.filter(l => Math.abs(l.y - y) <= 2).sort((p, q) => p.from - q.from)) {
        const last = runs[runs.length - 1];
        if (last && from <= last.to + 2) last.to = Math.max(last.to, to); else runs.push({ from, to });
    }
    const crossed = columns.slice(1).filter((right, i) => runs.some(r =>
        Math.min(r.to, right) - Math.max(r.from, columns[i]) >= 0.9 * (right - columns[i])));
    return crossed.length * 2 >= columns.length - 1;
}

// ── 2. Text runs → cells ──
//
// A CELL'S DAY IS ITS COLUMN'S, SO THE COLUMNS' ORDER IS READ. Sunday first, as every roster measured prints: a
// template printed Monday first would hand every row over a day early, every check agreeing. So a page whose header
// names the days in any other order gives no rows, and the cell path runs only once a header has been read in order
// (`buildCellTable`, roster-grid-read.js). A page printing no header of its own is read Sunday first — until another page
// of the same file prints another order; then it gives no rows either, to the witness as much as to the cell path.

/** A header cell's day, from any line or word of it ("Sunday", "Sun 30/08", "30/08 | Sun"), or undefined when it names
 * none, or more than one.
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

/** How many of a band's seven day cells must name a day for it to be the day header: SIX. One may be unreadable (a
 * label printed left of its rule lands in the name column), and with six read no order but Sunday to Saturday can pass,
 * because a reorder moves at least two days. */
const DAY_HEADER_MIN = 6;

/**
 * The days a band names, when it is the day header — its name cell plays no part — or null when it is not.
 * @param {string[]} cells @returns {Array<number|undefined>|null}
 */
function headerDays(cells) {
    const days = cells.map(dayNamedBy);
    return days.filter(d => d !== undefined).length >= DAY_HEADER_MIN ? days : null;
}

/** The order every read assumes: each header cell that names a day names its own column's. */
const inWeekOrder = (/** @type {Array<number|undefined>} */ days) => days.every((d, i) => d === undefined || d === i);

/** @typedef {{ s: string, x: number, y: number, end: number, to: number }} PlacedRun  `end`: where it stops, in x; NaN with no width */

/** The gap between two runs of one line, in points, that is a printed space: under a space at any size a roster prints. */
const SPACE_GAP = 1.5;
/** One line's runs as its text: "06:20" and "-14:20" touch and are one time; "06:00-14:00" and "RDW" stand apart, and run
 * together no rule reads them. @param {PlacedRun[]} runs */
const lineText = (runs) => runs.sort((p, q) => p.x - q.x)
    .map((run, i) => (i && run.x - runs[i - 1].end > SPACE_GAP ? ' ' : '') + run.s).join('').replace(/\s+/g, ' ').trim();

/** A cell's text: its lines top first, each read left to right. @param {PlacedRun[]} cellRuns @returns {string} */
function cellText(cellRuns) {
    /** @type {Map<number, PlacedRun[]>} */
    const lines = new Map();
    for (const run of cellRuns) {
        const key = Math.round(run.y);
        const k = [...lines.keys()].find(v => Math.abs(v - key) < 4) ?? key;
        lines.set(k, [...(lines.get(k) ?? []), run]);
    }
    return [...lines.entries()].sort((p, q) => q[0] - p[0])
        .map(([, runs]) => lineText(runs))
        .filter(Boolean).join(' | ');
}

/** Every run printed in a day's cell, one that crosses into or out of it marked (`readGridPage`).
 *  @param {PlacedRun[][]} cells @param {number} day @returns {PlacedRun[]} */
const runsIn = (cells, day) => cells.slice(0, day + 1).flatMap((runs, from) => runs.filter(run => run.to >= day)
    .map(run => (run.to > from ? { ...run, s: `${ACROSS_DAYS}${run.s} ` } : run)));

/**
 * One page: every text run in its (row, column) cell, as member rows; and its day header — `headers` read Sunday to
 * Saturday, `misordered` read in any other order. PURE (fixtures need no PDF). Null when the page does not carry the
 * nine-column grid (the caller counts it as rejected).
 * TEXT PRINTED PAST ITS OWN CELL (`w`, a run's printed width) — a long centred note, or two cells' text pdfjs joined —
 * could be any of the days it crosses, so each says so (`ACROSS_DAYS`) and the review asks. Read from where it starts, a
 * Monday shift was written on the Sunday. Where more than a quarter do, the font's widths are what is wrong, and none is believed.
 * @param {{ items: Array<{ str: string, x: number, y: number, w?: number }>, vx: number[], hy: number[] }} page
 * @returns {{ rows: Array<{ name: string, cells: string[], occupancy: boolean[] }>, headers: number, misordered: number }|null}
 */
function readGridPage({ items, vx, hy }) {
    if (!Array.isArray(vx) || vx.length !== GRID_COLUMNS) return null;
    if (!Array.isArray(hy) || hy.length < 2) return null;

    // Top to bottom (PDF y grows upwards). A member's row is the band BETWEEN two rules: text outside them is in no row.
    const rows = [...hy].sort((p, q) => q - p);
    /** Each run in the cell it starts in; `to` the last day it prints into. @type {Map<number, { name: string[], cells: PlacedRun[][] }>} */
    const byRow = new Map();
    let placed = 0, crossing = 0;
    for (const it of items || []) {
        const s = String(it.str ?? '');   // its own spaces kept: they part it from the next run on its line
        if (!s.trim()) continue;
        const { x, y } = it;
        const ri = rows.findIndex((r, i) => y < r && y >= rows[i + 1]);
        if (ri < 0) continue;
        const ci = vx.findIndex((v, i) => i + 1 < vx.length && x >= v - 1 && x < vx[i + 1]);
        if (ci < 0) continue;
        if (!byRow.has(ri)) byRow.set(ri, { name: [], cells: DAY_LABELS.map(() => []) });
        const r = /** @type {any} */ (byRow.get(ri));
        if (ci === 0) { r.name.push(s); continue; }
        const to = Math.max(ci, vx.findLastIndex((v, i) => i <= DAY_LABELS.length && v + 1 < x + (it.w || 0)));
        r.cells[ci - 1].push({ s, x, y, end: x + (it.w ?? NaN), to: to - 1 });
        placed++;
        if (to > ci) crossing++;
    }
    const widthsHold = crossing * 4 <= placed;

    /** @type {Array<{ name: string, cells: string[], occupancy: boolean[] }>} */
    const out = [];
    let headers = 0, misordered = 0;
    for (const [, r] of [...byRow.entries()].sort((p, q) => p[0] - q[0])) {
        const name = r.name.join(' ').replace(/\s+/g, ' ').trim();
        // The day header, by what its cells NAME (a long one named where it starts) — read, then dropped like other furniture.
        const days = headerDays(r.cells.map(cellText));
        if (days) { if (inWeekOrder(days)) headers++; else misordered++; continue; }
        const cells = (widthsHold ? DAY_LABELS.map((_, day) => runsIn(r.cells, day)) : r.cells).map(cellText);
        if (!name || FURNITURE_NAME.test(name)) continue;
        // No row rather than a guess: the member is then unplaced, and the caller falls back.
        if (NAME_WITH_TIMES.test(name) && printsNothing(cells[0])) continue;
        // The footer, by CONTENT: its name is not always the first thing in the row.
        if (cells.some(c => FOOTER_CELL.test(c))) continue;
        // A cell printing only a dash is EMPTY (`printsNothing`).
        out.push({ name, cells, occupancy: cells.map(c => !printsNothing(c)) });
    }
    return { rows: out, headers, misordered };
}

// ── 3. The adapter — the only code that touches pdfjs ──

/** @typedef {{ available: boolean, reason?: string, rows: Array<{ name: string, cells: string[], occupancy: boolean[] }>, pagesRead: number, pagesRejected: number, weekEndings?: Array<{ printed: string, iso: string|null }>, letters?: string, unread?: boolean, dayHeaders?: number, pagesMisordered?: number }} RosterGeometry */

/**
 * Read the roster PDF's grid. NEVER THROWS — a failure is `available: false` or fewer pages, so the import proceeds
 * without it. Also gathers the `Week Ending:` headings from every page with text (roster-week-heading.js), and counts
 * the day headers; `pagesMisordered` are the pages refused for their day order (section 2). `letters` is every letter
 * read, a page to a word; `unread`: some page's text was not, a scanned one included, so nobody can be called off the sheet.
 * @param {Buffer|Uint8Array} pdfBytes
 * @param {{ loadPdfjs?: () => Promise<any>, workBudgetMs?: number, now?: () => number }} [deps]  injectable for tests
 * @returns {Promise<RosterGeometry>}
 */
async function extractRosterGeometry(pdfBytes, { loadPdfjs, workBudgetMs = GEOMETRY_WORK_BUDGET_MS, now = Date.now } = {}) {
    /** @type {RosterGeometry & { weekEndings: NonNullable<RosterGeometry['weekEndings']> }} */
    const result = { available: false, rows: [], pagesRead: 0, pagesRejected: 0, weekEndings: [], letters: '', dayHeaders: 0, pagesMisordered: 0 };
    /** Kept apart until every page is read: whether a page with no day header can be believed depends on the OTHERS. */
    /** @type {Array<{ page: number, rows: RosterGeometry['rows'], headed: boolean }>} */
    const pageRows = [];
    /** The pages that print no text: blank, or scanned. @type {any[]} */
    const textless = [];
    const deadline = now() + workBudgetMs;
    let pdfjs;
    try {
        pdfjs = await (loadPdfjs || (() => import('pdfjs-dist/legacy/build/pdf.mjs')))();
    } catch (err) {
        result.reason = 'pdfjs-unavailable';
        console.warn(`[roster-geometry] pdfjs-dist could not be loaded — the geometry witness did not run: ${fieldsOf(err).message}`);
        return result;
    }
    let task = null, unread = false;
    try {
        const data = pdfBytes instanceof Uint8Array ? new Uint8Array(pdfBytes) : new Uint8Array(Buffer.from(pdfBytes));
        // useWasm:false — nothing in a PDF is compiled into code that runs here (by default PDF.js compiles Type 4
        // functions to WebAssembly).
        task = pdfjs.getDocument({ data, useSystemFonts: true, verbosity: 0, useWasm: false });
        const doc = await task.promise;
        for (let p = 1; p <= doc.numPages; p++) {
            // Checked BETWEEN pages. Pages already read are kept: real evidence about the rows they cover, reported
            // honestly as `partial`.
            if (now() >= deadline) {
                result.reason = 'work-budget';
                unread = true;
                console.warn(`[roster-geometry] stopped after ${result.pagesRead} page(s) — the ${workBudgetMs}ms work budget was spent`);
                break;
            }
            let textRead = false;
            try {
                const page = await doc.getPage(p);
                const tc = await page.getTextContent();
                if (!tc.items.length) { textless.push(page); textRead = true; continue; }  // an empty page is not a rejection
                const items = tc.items.map((/** @type {{ str: string, transform: number[], width: number }} */ it) => ({ str: it.str,
                    x: it.transform[4], y: it.transform[5], w: it.width * (it.str.trimEnd().length / (it.str.length || 1)) }));
                result.weekEndings.push(...weekEndingsOnPage(items)); // before the grid: it may reject the page
                result.letters += lettersOf(items.map((/** @type {{ str: string }} */ i) => i.str).join('')) + ' ';
                textRead = true;
                const { vx, hy } = rulesFromOperatorList(await page.getOperatorList(), pdfjs.OPS);
                const read = readGridPage({ items, vx, hy });
                if (read === null) { result.pagesRejected++; continue; }
                if (read.misordered) {
                    // Every cell here would be handed over under another day's name.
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
            } finally { if (!textRead) unread = true; }
        }
        if (!unread) unread = await scannedAmong(textless, result.letters, pdfjs.OPS, () => now() >= deadline);
    } catch (err) {
        result.reason = 'unreadable-pdf';
        console.warn(`[roster-geometry] the PDF could not be opened — the geometry witness did not run: ${fieldsOf(err).message}`);
        return result;
    } finally {
        try { if (task) await task.destroy(); } catch { /* nothing left to free */ }
    }
    // A continuation page (no day header) is read Sunday first, unless another page of the SAME file printed another
    // order (section 2).
    for (const { page, rows, headed } of pageRows) {
        if (!headed && result.pagesMisordered && rows.length) {
            console.warn(`[roster-geometry] page ${page}: no day header, and another page's runs in another order — no row on it is read`);
            continue;
        }
        result.rows.push(...rows);
    }
    result.unread = unread;
    result.available = result.rows.length > 0;
    // The honest reason: a page READ that placed no member row is `no-rows`, not `no-text` (a scanned sheet); a grid
    // refused for its day order is `day-order`, not `no-grid` (the operator list).
    if (!result.available && !result.reason) {
        result.reason = result.pagesMisordered ? 'day-order'
            : result.pagesRead ? 'no-rows' : result.pagesRejected ? 'no-grid' : 'no-text';
    }
    return result;
}

/** Is one of the pages printing no text a SCAN — a picture nobody read — not a blank one? One that cannot be asked counts.
 *  Asked only where the other pages printed `letters`: reading a scan's drawing means decoding it.
 *  @param {any[]} textless pdfjs pages @param {string|undefined} letters @param {Record<string, number>} OPS @param {() => boolean} outOfTime */
async function scannedAmong(textless, letters, OPS, outOfTime) {
    if (!letters?.trim()) return false;
    const pictures = new Set(Object.keys(OPS).filter(name => /^paint\w*Image/.test(name)).map(name => OPS[name]));
    for (const page of textless) {
        if (outOfTime()) return true;
        try { if ((await page.getOperatorList()).fnArray.some((/** @type {number} */ op) => pictures.has(op))) return true; } catch { return true; }
    }
    return false;
}

// ── 4. The witness ──

/** Letters only, lower-cased, sorted — "G. Miller", "Miller G" and "Miller, G." agree.
 *  @param {unknown} name @returns {string[]} */
function nameTokens(name) {
    return String(name || '').toLowerCase().split(/[^a-z]+/).filter(Boolean).sort();
}

/** Only the letters of a text, lower-cased. @param {string} s */
const lettersOf = (s) => s.toLowerCase().replace(/[^a-z]+/g, '');

/** A name's surname as every match here takes it: its longest word. @param {string[]} tokens */
const surnameOf = (tokens) => tokens.reduce((a, b) => (b.length > a.length ? b : a), '');

/**
 * Is this member's surname printed ANYWHERE on the file, in a row or out of one, whole or inside another word? "No" means
 * they are not on this week's sheet; "yes" may be a colleague of the same name or a row the grid missed, so the caller
 * treats it as a miss. Asked of the letters alone, run together, because a name can be split over several text runs.
 * Where any page went `unread`, everybody may be on it.
 * @param {string} memberName @param {{ letters?: string, unread?: boolean }} geometry @returns {boolean}
 */
function isOnSheet(memberName, geometry) {
    return !!geometry.unread || !geometry.letters || printsSurname(memberName, geometry);
}

/** Is this member's surname among the letters that WERE read? @param {string} memberName @param {{ letters?: string }} geometry */
function printsSurname(memberName, geometry) {
    return (geometry.letters || '').includes(surnameOf(nameTokens(memberName)));
}

/**
 * The geometry rows for one member — exactly one, or none. Tier 1: the same letters in any order. Tier 2, only if tier
 * 1 finds nothing: a unique row sharing the surname whose other token starts with the same letter. More than one
 * candidate is NO signal.
 * THE ONE TIE-BREAK: a real Dispatch sheet has an EMPTY placeholder row above the real one, so a tie breaks when
 * EXACTLY ONE tied row has content. It never promotes a non-match.
 * ONE ROW CAN STILL ANSWER TWO MEMBERS (tier 2, or two people in one band) — the callers refuse it: `buildCellTable`
 * calls such a grid unusable, and the witness gives neither a signal.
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
    const surname = surnameOf(want);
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

/** Does this value assert SOMETHING happened on the day — the only kind an empty cell can refute?
 *  @param {unknown} v @returns {boolean} */
function isClaim(v) {
    if (typeof v !== 'string') return false;
    const s = v.trim();
    if (!s || s.startsWith('UNKNOWN|')) return false;
    const u = s.toUpperCase();
    return u !== 'RD' && u !== 'OFF' && u !== BLANK_CELL_TOKEN;
}

/**
 * Hold a row the AI read to what the PDF PRINTS in each of its cells (modifies `entry` and `choices` in place).
 *  · A day the AI called EMPTY where the cell prints something is read from the cell — only on a row the PDF agrees with on
 *    every other day: a row read a day out leaves an empty slot too, and answering it would hide the one sign of that.
 *  · A day the AI read as something ELSE than the cell says is a question offering both, never written: that is how a row a
 *    day out with no empty cell to refuse, or a rest day read where a shift is printed, reached the roster ticked. Asked only
 *    where a header has said which day each column is (`dayHeaders`), and in the cell's own words where no rule reads it.
 * @param {{ memberName: string, shifts: Record<string, string> }} entry @param {{ cells?: string[] }} row @param {string[]} dates
 * @param {boolean} headed @param {Record<string, any>} choices  the review's picks, keyed "memberName|date"
 */
function holdToCells(entry, { cells }, dates, headed, choices) {
    if (!Array.isArray(cells) || cells.length !== 7) return;
    const printed = cells.map((c, i) => (printsNothing(c) ? blankCellMeaning(i, DAY_LABELS[i]) : readPrintedCell(c)));
    const said = dates.map(d => entry.shifts[d]);
    const rest = (/** @type {string} */ v) => (v === 'OFF' ? 'RD' : v);
    const askedAsEmpty = said.map((v, i) => i > 0 && v === blankCellMeaning(i, DAY_LABELS[i]));
    const agrees = said.map((v, i) => askedAsEmpty[i] || rest(v) === rest(printed[i]));
    dates.forEach((d, i) => {
        if (askedAsEmpty[i]) { if (agrees.every(Boolean)) entry.shifts[d] = printed[i]; return; }
        if (!headed || agrees[i] || said[i].startsWith('UNKNOWN|')) return;
        if (printed[i].startsWith('UNKNOWN|')) { entry.shifts[d] = printed[i]; return; }
        // Never the values: beside a name and a date, an absence is its own reason.
        console.warn(`[parseRosterPDF] ${entry.memberName} ${d}: the PDF's own cell says something else — sent to review`);
        entry.shifts[d] = `UNKNOWN|${reviewLabel(said[i])} was read here, but the PDF’s own cell says ${reviewLabel(printed[i])}`;
        choices[`${entry.memberName}|${d}`] = [said[i], printed[i]];
    });
}

/**
 * Refuse every AI day the PDF's own grid cannot support (modifies `safeEntries` in place).
 * @param {Array<{ memberName: string, shifts: Record<string, string> }>} safeEntries
 * @param {RosterGeometry|null|undefined} geometry
 * @param {string[]} dates   7 ISO dates, Sunday first
 * @param {Record<string, any>} [choices]  the review's picks, added to in place (`holdToCells`)
 * @returns {{ status: 'complete'|'partial'|'unavailable', refused: Array<{ memberName: string, dates: string[] }>,
 *             checked: number, total: number, unmatched: string[], ran: boolean }}
 *   `ran`: `checked === 0` cannot tell "there was no grid" from "there was a grid and it matched nobody", and
 *   `geometryCoverage` has to.
 */
function applyGeometryWitness(safeEntries, geometry, dates, choices = {}) {
    const stats = { status: /** @type {'complete'|'partial'|'unavailable'} */ ('unavailable'),
        refused: /** @type {Array<{ memberName: string, dates: string[] }>} */ ([]),
        checked: 0, total: safeEntries.length, unmatched: /** @type {string[]} */ ([]), ran: false };
    if (!geometry || !geometry.available || !Array.isArray(geometry.rows) || !geometry.rows.length) return stats;
    if (!Array.isArray(dates) || dates.length < 7) return stats;
    stats.ran = true;

    // A ROW TWO MEMBERS MATCH SPEAKS FOR NEITHER. Both count as not covered, which the review states, and a disputed
    // Sunday of theirs goes to the review (`settleDisputedSundays`).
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
            // THE RULE: refused, not weighed or repaired. A dash-only cell is empty to the grid, and the admin is told
            // what it holds.
            const printed = String(/** @type {any} */ (row).cells?.[i] ?? '').trim();
            const cell = printed && printsNothing(printed) ? `holds only "${printed}"` : 'is empty';
            // Never the value, here as in `holdToCells`: it can be an absence.
            console.warn(`[parseRosterPDF] ${entry.memberName} ${d}: something was read for ${DAY_LABELS[i]}, but the PDF's ${DAY_LABELS[i]} cell on that row is EMPTY — refused (the row is probably a day out)`);
            entry.shifts[d] = `UNKNOWN|${reviewLabel(v)} was read here, but this cell ${cell} on the PDF — the row may be a day out`;
            refusedDates.push(d);
        }
        if (refusedDates.length) stats.refused.push({ memberName: entry.memberName, dates: refusedDates });
        else holdToCells(entry, row, dates, Number(geometry.dayHeaders) > 0, choices);
    }
    stats.status = stats.checked === 0 ? 'unavailable' : stats.checked >= stats.total ? 'complete' : 'partial';
    return stats;
}

/**
 * The coverage figure the ADMIN is shown, counted over the rows that reach the review. `applyGeometryWitness` runs
 * before hallucinated names are filtered out, and an invented name can only ever be `unmatched`, so it would make a
 * fully checked review read `partial`. Recounting can only REMOVE an unchecked row, never add a checked one.
 * @param {{ checked: number, total: number, unmatched: string[], ran: boolean }} stats  from applyGeometryWitness
 * @param {string[]} reviewedNames  the member names that actually reach the review table
 * @returns {{ status: 'complete'|'partial'|'unavailable', checked: number, total: number }}
 */
function geometryCoverage(stats, reviewedNames) {
    // The witness never ran, so `unmatched` is empty and recounting would report a check that never happened.
    if (!stats || !stats.ran) return { status: 'unavailable', checked: 0, total: reviewedNames.length };
    const unmatched = new Set(stats.unmatched);
    const total = reviewedNames.length;
    const checked = reviewedNames.filter(n => !unmatched.has(n)).length;
    return { status: checked === 0 ? 'unavailable' : checked >= total ? 'complete' : 'partial', checked, total };
}

/**
 * How long the caller WAITS for the grid read each time. It is awaited BEFORE any model call (a usable grid needs
 * none); only a wait that gave up is repeated after the model answers (`settledGeometry`) — at worst two budgets.
 * **Stopping the wait is not stopping the work**: `workBudgetMs` bounds the CPU between pages.
 */
const GEOMETRY_WAIT_BUDGET_MS = 8000;

/** The cap on the extraction itself, checked between pages. For the pathological file: a real one reads in under a
 * second, and a read that outlasts the first wait goes on through the model call. */
const GEOMETRY_WORK_BUDGET_MS = 45000;

/**
 * Wait for the witness, but not for ever. A timeout is a fail-open `RosterGeometry`, which reads as
 * `unavailable` and reaches the admin through the review banner.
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
            // Documented never to throw; if it does, fail open.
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
 * Reuse a settled geometry result; ask again ONLY when the early wait timed out (`wait-timeout`): the extraction is
 * still running, and reusing the fail-open object would lose the witness on a slow PDF. Any other
 * reason is settled, and re-asking would spend the budget again.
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
    readGridPage,
    extractRosterGeometry,
    isOnSheet,
    printsSurname,
    matchGeometryRow,
    geometryCoverage,
    applyGeometryWitness,
    // exposed for the tests that pin the vocabulary
    _isClaim: isClaim,
    _nameTokens: nameTokens,
    // …and the path codes, which the real-pdfjs test holds to the installed library
    _PATH_OP: PATH_OP,
};
