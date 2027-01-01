// @lane functions
/**
 * roster-geometry.test.mjs — the PDF's own grid as a witness, organised by what a wrong answer COSTS.
 *
 * Run: node scripts/run-tests.mjs test/roster-geometry.test.mjs   (part of `npm run test:functions` — the adapter cases
 * need `pdfjs-dist` from functions/node_modules; everything else here is pure).
 *
 * @nodeps-safe — the pdfjs cases SKIP THEMSELVES by name when the parser is absent (see
 * `REAL_PDFJS_SKIP` below), so the other assertions run on a bare checkout with nothing
 * installed. `scripts/test-nodeps.mjs` reads this marker; without it, being listed in
 * `test:functions` excluded the whole file and those assertions went unrun by the one runner whose
 * job is to run everything that can run (v22.45, external review — measured by invoking this suite
 * directly). If the pure blocks below ever grow a hard dependency, delete this line.
 *
 * Two directions, and they are not symmetrical:
 *   · A FALSE REFUSAL teaches an admin the witness cries wolf, and a witness nobody trusts is muted
 *     — the corpus measured zero, and the honest-read cases here pin that.
 *   · A MISSED refusal is the shipped bug: a week written onto the wrong days with nothing on
 *     screen to say so. The shifted-row cases pin the catch.
 * A third block covers what the witness must NOT claim to see (a fully worked week, an unmatched
 * name, a duplicate name), because a guard that is confidently wrong about its own reach is how
 * "the AI complied" became a safety mechanism for six versions.
 *
 * The adapter is tested through the REAL pdfjs against a PDF built by hand — the repository holds no
 * roster PDFs (private data), and a fixture that draws its own rules and places its own text is the only
 * way to prove the ops-list reading and the coordinate arithmetic on the actual library, not on a
 * restatement of it. Any xref mistake and pdfjs refuses the file, which the garbage-bytes case relies on.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'module';
import { pathToFileURL } from 'node:url';

// Tests live in test/ but address files from the repository root.
const REPO_ROOT_URL = new URL('../', import.meta.url);
const require = createRequire(REPO_ROOT_URL);

// ── IS THE REAL pdfjs HERE, AND SHOULD IT BE? ──────────────────────────────────────────────────
// The block at the bottom drives the REAL parser, so it needs `pdfjs-dist` — a dependency of
// `functions/`, which a bare checkout does not have. There it produced FIVE failing assertions, and a
// reviewer cannot tell "this did not run" from "this is broken" by reading a red assertion. So it
// skips, and says why. What it must NEVER do is go quiet where the dependency IS installed: there a
// failed import is a real breakage (a bad install, a version that moved off the pin the adapter
// reads), and skipping it would leave the roster import's only non-AI witness untested with the suite
// green. Hence two questions, not one — is it loadable, and is it supposed to be.
const PDFJS_SPECIFIER = 'pdfjs-dist/legacy/build/pdf.mjs';
// ASKED FROM WHERE THE ADAPTER ASKS (test audit, 7 Nov 2026). `functions/roster-geometry.js` imports
// pdfjs by bare name, so Node looks in `functions/node_modules` first. This file sits at the root, and
// asking from here gave the wrong answer wherever only `cd functions && npm ci` had been run: the
// real-pdfjs cases skipped and told the reader to run the command they had just run, while the
// adapter beside them read the grid fine.
const adapterRequire = createRequire(new URL('./functions/roster-geometry.js', REPO_ROOT_URL));
const pdfjsLoads = await (async () => {
    try { await import(pathToFileURL(adapterRequire.resolve(PDFJS_SPECIFIER)).href); return true; } catch { return false; }
})();
const pdfjsInstalled = (() => {
    try { adapterRequire.resolve('pdfjs-dist/package.json'); return true; } catch { return false; }
})();
// Skip ONLY the genuinely-absent case. Installed-but-unloadable falls through and fails loudly.
const REAL_PDFJS_SKIP = (!pdfjsLoads && !pdfjsInstalled)
    && 'needs pdfjs-dist — run `cd functions && npm ci`, or `npm run test:functions`';
const {
    GRID_COLUMNS, rulesFromOperatorList, readGridPage, extractRosterGeometry,
    matchGeometryRow, applyGeometryWitness, geometryCoverage, awaitGeometryWithin,
    GEOMETRY_WAIT_BUDGET_MS, GEOMETRY_WORK_BUDGET_MS, _isClaim, _nameTokens, _PATH_OP,
    isOnSheet,
} = require('./functions/roster-geometry.js');
const { buildSafeEntries, buildWeekDates, applyColumnScanCrossCheck } = require('./functions/roster-parse-helpers.js');
const { applySundayScanCorrections, settleDisputedSundays } = require('./functions/roster-sunday-repair.js');

import { VX, COL_X, NAME_X, DATES, ROSTER_FIXTURE, rosterPage, buildPdf } from '../test-fixtures/roster-pdf.mjs';

// The measured grid, the hand-built PDF and the roster it draws live in `test-fixtures/roster-pdf.mjs`,
// so that `index-endpoints.test.mjs` can drive the REAL handler at the SAME document this file proves the
// adapter against. Two fixtures would drift (v24.12 shipped exactly that gap; see that file's header).

/** The member rows of one page, or null where it holds no roster grid. @param {any} page */
const rowsOf = page => /** @type {any} */ (readGridPage(page))?.rows ?? null;

/** Build one page's runs from rows of [name, cell0..cell6]; '' leaves the cell physically empty. */
function pageFrom(rowSpecs, { top = 700, rowH = 50 } = {}) {
    const hy = [];
    const items = [];
    for (let r = 0; r <= rowSpecs.length; r++) hy.push(top - r * rowH);
    rowSpecs.forEach(([name, ...cells], r) => {
        const y = top - r * rowH - rowH / 2;
        if (name) items.push({ str: name, x: NAME_X, y });
        cells.forEach((c, i) => { if (c) items.push({ str: c, x: COL_X[i], y }); });
    });
    return { items, vx: [...VX], hy };
}

// ── The grid, from the ops list ─────────────────────────────────────────────────────────────────

describe('rulesFromOperatorList — the drawn rules', () => {
    // A fake operator list in pdfjs's 5.4.394+ shape: one constructPath per path, carrying
    // [paintOp, [data], bbox], where `data` is the path's codes (`_PATH_OP`) and absolute
    // coordinates in one flat array. The codes are held to the REAL library at the bottom of this
    // file, so a fake that drifted from it would fail there rather than pass here on its own say-so.
    // The paint operators carry pdfjs's own numbers (held to the library by the real-pdfjs test below).
    const OPS = { constructPath: 91, stroke: 20, closeStroke: 21, fillStroke: 24, closeFillStroke: 26, closeEOFillStroke: 27 };
    const { moveTo: M, lineTo: L, curveTo: C, quadraticCurveTo: Q, closePath: Z } = _PATH_OP;
    const path = (/** @type {number[]} */ ...data) => [OPS.stroke, [Float32Array.from(data)], new Float32Array(4)];
    /** A path painted by `paint`, its data as pdfjs writes it — for `s`/`b`/`b*`, ending in the close pdfjs added. */
    const painted = (/** @type {number} */ paint, /** @type {number[]} */ ...data) => [paint, [Float32Array.from(data)], new Float32Array(4)];
    /** @type {Array<[string, number]>} */
    const CLOSING = [['s', OPS.closeStroke], ['b', OPS.closeFillStroke], ['b*', OPS.closeEOFillStroke]];
    const seg = (/** @type {number} */ x1, /** @type {number} */ y1, /** @type {number} */ x2, /** @type {number} */ y2) => path(M, x1, y1, L, x2, y2);
    const ops = (/** @type {any[]} */ ...paths) => ({ fnArray: paths.map(() => OPS.constructPath), argsArray: paths });
    const box = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ w, /** @type {number} */ h) => [M, x, y, L, x + w, y, L, x + w, y + h, L, x, y + h, Z];

    test('vertical and horizontal segments are read as rules; a rectangle is not', () => {
        const { vx, hy } = rulesFromOperatorList(ops(
            seg(154.8, 100, 154.8, 700),          // vertical
            seg(25.3, 650, 822.5, 650),           // horizontal
            path(...box(10, 10, 50, 50)),         // a PDF `re` — a filled box or a clip, not a rule
        ), OPS);
        assert.deepEqual(vx, [154.8]);
        assert.deepEqual(hy, [650]);
    });

    test('only the rectangle is skipped: a rule in the same path is still read, and an open four-line box is not a rectangle', () => {
        // A page clip and a rule can share one path; skipping the whole path would lose the rule.
        assert.deepEqual(rulesFromOperatorList(ops(path(...box(0, 0, 842, 595), M, 154.8, 100, L, 154.8, 700)), OPS).vx, [154.8]);
        // Drawn back to its start with no close, a box is four lines, as it was under v4: read.
        const open = rulesFromOperatorList(ops(path(M, 100, 100, L, 200, 100, L, 200, 150, L, 100, 150, L, 100, 100)), OPS);
        assert.deepEqual([open.vx, open.hy], [[100, 200], [100, 150]]);
    });

    test('a closed box drawn down the page first is no `re`: its drawn sides are read, as v4 read them', () => {
        // A table may draw each cell as a closed path. pdfjs writes a `re` along x first, so a box that
        // starts down the page cannot be one — and v4 read its three drawn sides, never the close.
        const { vx, hy } = rulesFromOperatorList(ops(path(M, 100, 700, L, 100, 650, L, 200, 650, L, 200, 700, Z)), OPS);
        assert.deepEqual([vx, hy], [[100, 200], [650]]);
        // In a `re`'s own corner order it cannot be told from one, so it is skipped — the one drawing
        // on which this reads less than v4 did (the module header says what that costs).
        assert.deepEqual(rulesFromOperatorList(ops(path(M, 100, 650, L, 200, 650, L, 200, 700, L, 100, 700, Z)), OPS), { vx: [], hy: [] });
        // A closed four-sided shape one corner away from a `re` is no `re`: its straight sides are
        // rules. One near-miss per corner, so each part of the check is pinned on its own.
        for (const [label, data, want] of /** @type {Array<[string, number[], number[][]]>} */ ([
            ['first edge on a slant',      [M, 100, 640, L, 200, 650, L, 200, 700, L, 100, 700, Z], [[200], [700]]],
            ['second edge on a slant',     [M, 100, 650, L, 200, 650, L, 250, 700, L, 100, 700, Z], [[], [650, 700]]],
            ['third edge on a slant',      [M, 100, 650, L, 200, 650, L, 200, 700, L, 100, 690, Z], [[200], [650]]],
            ['last corner off the start',  [M, 100, 650, L, 200, 650, L, 200, 700, L, 120, 700, Z], [[200], [650, 700]]],
        ])) {
            const { vx, hy } = rulesFromOperatorList(ops(path(...data)), OPS);
            assert.deepEqual([vx, hy], want, label);
        }
    });

    test('a zero-width or zero-height `re` arrives as one line and a close, and is skipped as v4 skipped it', () => {
        // A line closed before its stroke (`m l h S`) is these same bytes, so it is skipped too — one
        // of the drawings on which 6.x reads less than v4, and fails open (`isRectangleOp`).
        assert.deepEqual(rulesFromOperatorList(ops(path(M, 154.8, 100, L, 154.8, 700, Z), path(M, 25.3, 650, L, 822.5, 650, Z)), OPS), { vx: [], hy: [] });
        // The same line with no close is a stroke, not a `re`, and is a rule.
        assert.deepEqual(rulesFromOperatorList(ops(seg(154.8, 100, 154.8, 700)), OPS).vx, [154.8]);
    });

    test('a rule painted with `s`, `b` or `b*` is read: the close pdfjs adds for those three was never drawn (v25.94)', () => {
        for (const [label, paint] of CLOSING) {
            // `x y m x y l s` arrives as a move, a line and pdfjs's close — kept, exactly a zero-width `re`.
            const { vx, hy } = rulesFromOperatorList(ops(painted(paint, M, 154.8, 100, L, 154.8, 700, Z), painted(paint, M, 25.3, 650, L, 822.5, 650, Z)), OPS);
            assert.deepEqual([vx, hy], [[154.8], [650]], label);
        }
        // Painted with a plain stroke, the same bytes ARE `m l h S`: still skipped, as above.
        assert.deepEqual(rulesFromOperatorList(ops(painted(OPS.stroke, M, 154.8, 100, L, 154.8, 700, Z)), OPS).vx, []);
        // A line closed BEFORE `s` (`m l h s`) keeps its own close once pdfjs's is dropped: skipped, never read.
        assert.deepEqual(rulesFromOperatorList(ops(painted(OPS.closeStroke, M, 154.8, 100, L, 154.8, 700, Z, Z)), OPS).vx, []);
    });

    test('a `re` painted with `s`, `b` or `b*` is still a rectangle, and so is a `re` closed again before its stroke (v25.94)', () => {
        // Kept, pdfjs's close made the `re` six codes long, and its four edges were read as rules — a
        // page border or a shaded cell added columns, a row highlight added row boundaries.
        for (const [label, paint] of CLOSING) {
            assert.deepEqual(rulesFromOperatorList(ops(painted(paint, ...box(10, 10, 822, 822), Z)), OPS), { vx: [], hy: [] }, label);
            assert.deepEqual(rulesFromOperatorList(ops(painted(paint, ...box(10, 10, 822, 822), Z, Z)), OPS), { vx: [], hy: [] }, `${label} after h`);
        }
        // `re h S` and `re B`: no close added, one of their own.
        assert.deepEqual(rulesFromOperatorList(ops(painted(OPS.stroke, ...box(10, 10, 822, 822), Z)), OPS), { vx: [], hy: [] }, 're h S');
        assert.deepEqual(rulesFromOperatorList(ops(painted(OPS.fillStroke, ...box(10, 10, 822, 822))), OPS), { vx: [], hy: [] }, 're B');
    });

    test('only the close pdfjs added is dropped — the LAST subpath\'s, in the last path (v25.94)', () => {
        // `s` closes the current subpath only. An earlier `m l h` in the same path keeps its close and
        // is skipped; the last line, whose close pdfjs added, is read.
        const twoLines = rulesFromOperatorList(ops(painted(OPS.closeStroke, M, 154.8, 100, L, 154.8, 700, Z, M, 250.3, 100, L, 250.3, 700, Z)), OPS);
        assert.deepEqual(twoLines.vx, [250.3]);
        // A `re` and a rule in one `s` path: the `re` is still skipped, the rule read.
        assert.deepEqual(rulesFromOperatorList(ops(painted(OPS.closeStroke, ...box(10, 10, 50, 50), M, 154.8, 100, L, 154.8, 700, Z)), OPS).vx, [154.8]);
        // pdfjs writes one array per paint; were there more, its close is at the end of the last.
        const twoArrays = { fnArray: [OPS.constructPath], argsArray: [[OPS.closeStroke,
            [Float32Array.from([M, 154.8, 100, L, 154.8, 700, Z]), Float32Array.from([M, 250.3, 100, L, 250.3, 700, Z])], null]] };
        assert.deepEqual(rulesFromOperatorList(twoArrays, OPS).vx, [250.3]);
    });

    test('an operator table without the closing paint operators drops no close (v25.94)', () => {
        // The set holds only real numbers, so a missing name can never match a missing paint operator.
        const noPaint = { fnArray: [OPS.constructPath], argsArray: [[undefined, [Float32Array.from([M, 154.8, 100, L, 154.8, 700, Z])], null]] };
        assert.deepEqual(rulesFromOperatorList(noPaint, { constructPath: OPS.constructPath }), { vx: [], hy: [] });
    });

    test('rules within 2px are one rule — the same line stroked twice does not become two columns', () => {
        const { vx } = rulesFromOperatorList(ops(seg(154.8, 100, 154.8, 700), seg(155.9, 100, 155.9, 700)), OPS);
        assert.equal(vx.length, 1);
    });

    test('a short tick and a diagonal are neither', () => {
        const { vx, hy } = rulesFromOperatorList(ops(seg(100, 100, 100, 102), seg(100, 100, 200, 300)), OPS);
        assert.deepEqual(vx, []); assert.deepEqual(hy, []);
    });

    test('a curve or a quadratic steps over its operands, so the rest of its path is read true (import-server-7)', () => {
        // m 400 20 · v 400.2 60 420 40 · l 430 45 — pdfjs now writes `v` and `y` as a full curve.
        // With the curve's operands left unread, the line would take 400.2 60 for its end point, and a
        // vertical "rule" at x 400 would give the page ten columns and cost it the grid.
        for (const [label, curve] of [['curve', [C, 400, 20, 400.2, 60, 420, 40]], ['quadratic', [Q, 400.2, 60, 420, 40]]]) {
            const { vx, hy } = rulesFromOperatorList(ops(path(M, 400, 20, ...curve, L, 430, 45)), OPS);
            assert.deepEqual([vx, hy], [[], []], label);
            // …and a rule drawn after the curve in the same path is still found where it is.
            const after = rulesFromOperatorList(ops(path(M, 10, 10, ...curve, M, 154.8, 100, L, 154.8, 700)), OPS);
            assert.deepEqual(after.vx, [154.8], label);
        }
    });

    test('the pen stays put at a curve, exactly as under v4 — the corpus was measured that way', () => {
        // From (100,100), a curve ending at (500,500), then a line to (100,700): read from where the
        // pen was BEFORE the curve, that line is the vertical at x 100. Moving the pen would be the
        // truer geometry, and a change to what the real rosters were measured on; it waits for one.
        const { vx } = rulesFromOperatorList(ops(path(M, 100, 100, C, 0, 0, 0, 0, 500, 500, L, 100, 700)), OPS);
        assert.deepEqual(vx, [100]);
    });

    test('a code it does not know, or data that runs short, reads nothing from that path — and never throws', () => {
        // Operands cannot be stepped over without knowing how many there are; guessing is the
        // import-server-7 failure. The path is dropped whole, and the next one is still read.
        const unknown = rulesFromOperatorList(ops(path(M, 10, 10, L, 10, 300, 9, 1, 2), seg(154.8, 100, 154.8, 700)), OPS);
        assert.deepEqual(unknown.vx, [154.8]);
        assert.deepEqual(rulesFromOperatorList(ops(path(M, 10, 10, L, 10)), OPS), { vx: [], hy: [] });
        // Dropped WHOLE (test audit, 22 Dec 2026): the case above reads nothing either way, because a missing
        // number compares false. A real rule in front of the short tail is what shows the path was not read.
        assert.deepEqual(rulesFromOperatorList(ops(path(M, 154.8, 100, L, 154.8, 700, L, 10)), OPS), { vx: [], hy: [] },
            'a path that runs short was read up to the point it ran out');
    });

    test('a close puts the pen back at the start of its subpath, so a line drawn on from it is measured from there', () => {
        // m 100 100 · l 200 300 · h · l 100 700. From the start, (100,100), the last line is the vertical at
        // x 100; from where the pen was before the close, (200,300), it is a diagonal and no rule at all.
        assert.deepEqual(rulesFromOperatorList(ops(path(M, 100, 100, L, 200, 300, Z, L, 100, 700)), OPS), { vx: [100], hy: [] });
    });

    test('the v4 encoding reads no rule and never throws — the page fails open as `no-grid`', () => {
        // [fns[], args[]] — what 4.10.38 sent — has no array of paths where 5.4.394+ puts them.
        const v4 = { fnArray: [OPS.constructPath], argsArray: [[[13, 14], [154.8, 100, 154.8, 700], null]] };
        assert.deepEqual(rulesFromOperatorList(v4, OPS), { vx: [], hy: [] });
        assert.deepEqual(rulesFromOperatorList({ fnArray: [OPS.constructPath], argsArray: [[42]] }, OPS), { vx: [], hy: [] });
    });
});

// ── The sheet's own week (roster-week-heading.js — import-server-2) ─────────────────────────────
// Measured on a real CEA roster (10 Nov 2026): page 1 prints the label "Week Ending:" and a
// DD/MM/YYYY date above the grid, as two text runs on one line; continuation pages do not repeat it,
// and the footer's "Print Date:" carries a date that is never the week. Every run below is
// SYNTHETIC: no text from a real sheet is in this repository.

const { weekEndingsOnPage, checkSheetWeek } = require('./functions/roster-week-heading.js');

describe('the sheet\'s own week — read from its printed heading, never guessed', () => {
    const run = (/** @type {string} */ str, /** @type {number} */ x, /** @type {number} */ y) => ({ str, x, y });

    test('the label and the date are two runs on one line, as the real sheet prints them', () => {
        assert.deepEqual(weekEndingsOnPage([run('A Roster Title', 25, 543.7), run('Week Ending:', 635, 544.7), run('05/09/2026', 712, 544.7)]),
            [{ printed: '05/09/2026', iso: '2026-09-05' }]);
        // The page's order, not the order the runs arrive in: pdfjs hands them over as the file drew them.
        assert.deepEqual(weekEndingsOnPage([run('05/09/2026', 712, 544.7), run('Week Ending:', 635, 544.7)]).map(h => h.iso), ['2026-09-05']);
    });

    test('one run carrying both, in any case or spacing, reads the same', () => {
        for (const s of ['Week Ending:  05/09/2026', 'WEEK ENDING 5/9/2026', 'week ending: 05 / 09 / 2026']) {
            assert.deepEqual(weekEndingsOnPage([run(s, 600, 540)]).map(h => h.iso), ['2026-09-05'], s);
        }
    });

    test('the footer\'s print date is never the week, and no other form is guessed at', () => {
        for (const s of ['Print Date: 27/08/2026', 'Week Ending: 05.09.2026', 'Week Ending: 05/09/26', '05/09/2026', 'Week Ending: 05/09/20267']) {
            assert.deepEqual(weekEndingsOnPage([run(s, 30, 40)]), [], s);
        }
        assert.deepEqual(weekEndingsOnPage([run('Week Ending:', 635, 544), run('05/09/2026', 712, 520)]), [],
            'a label and a date on different lines are not one heading');
    });

    // pdfjs hands over EMPTY runs (an end-of-line marker carries str '') and the page may carry items with no
    // position (mutation audit, Dec 2026: both filters below could be deleted with every suite green).
    test('an empty run never splits a heading: a line is placed by the runs that print something', () => {
        // The blank run sits 2.5 pt below the label, the date 0.7 pt above it. Let the blank run start the line and
        // the date lands 3.2 pt from it — on a line of its own, and the heading is never read.
        assert.deepEqual(weekEndingsOnPage([run('', 0, 541.5), run('Week Ending:', 635, 544), run('05/09/2026', 712, 544.7)]).map(h => h.iso),
            ['2026-09-05']);
        assert.deepEqual(weekEndingsOnPage([run('   ', 0, 541.5), run('Week Ending: 05/09/2026', 635, 544)]).map(h => h.iso),
            ['2026-09-05'], 'a run of spaces is empty too');
    });

    test('a run with no position, or no run at all, is skipped — never placed, never thrown on', () => {
        const odd = /** @type {any[]} */ ([null, 'Week Ending: 12/09/2026', { str: 'Week Ending: 12/09/2026' }, { str: 'Week Ending: 12/09/2026', x: 600 }]);
        // On the label's baseline, but with no x: nothing says it sits AFTER the label, so it is not read as its date.
        const noX = /** @type {any} */ ({ str: '05/09/2026', y: 544 });
        assert.deepEqual(weekEndingsOnPage([...odd, run('Week Ending:', 635, 544), noX]), [],
            'a date with no x was joined to a label it cannot be shown to sit beside');
        assert.deepEqual(weekEndingsOnPage([...odd, run('Week Ending: 05/09/2026', 635, 544), noX]).map(h => h.iso), ['2026-09-05']);
    });

    test('a date that is not a real Saturday is read, and marked unusable', () => {
        assert.deepEqual(weekEndingsOnPage([run('Week Ending: 04/09/2026', 600, 540), run('Week Ending: 31/02/2026', 600, 500)]),
            [{ printed: '04/09/2026', iso: null }, { printed: '31/02/2026', iso: null }]);
        // 31 April is no date — and rolled forward it is Saturday 1 May 2027, so only the calendar check refuses it.
        assert.deepEqual(weekEndingsOnPage([run('Week Ending: 31/04/2027', 600, 540)]), [{ printed: '31/04/2027', iso: null }]);
    });

    test('the week chosen passes; another week refuses, naming both in the app\'s date style', () => {
        const geo = (/** @type {string[]} */ ...iso) => ({ weekEndings: iso.map(i => ({ printed: '', iso: i })), pagesRead: 1, pagesRejected: 0 });
        assert.equal(checkSheetWeek(geo('2026-09-05'), '2026-09-05').status, 'match');
        const c = checkSheetWeek(geo('2026-09-05'), '2026-09-12');
        assert.equal(c.status, 'mismatch');
        assert.equal(c.message, 'This roster is for the week ending Saturday 5 September 2026, but you chose the week ending '
            + 'Saturday 12 September 2026. Choose the week this roster is for, then select Read roster again.');
        assert.equal(c.sheetWeek, '2026-09-05');
        // Over the New Year (1 Jan 2027): a sheet headed with last January's date is no Saturday, and the week after is another week, by name.
        assert.equal(checkSheetWeek(geo('2027-01-02'), '2027-01-02').status, 'match');
        assert.deepEqual(weekEndingsOnPage([run('Week Ending: 02/01/2026', 600, 540)]), [{ printed: '02/01/2026', iso: null }]);
        assert.match(checkSheetWeek(geo('2026-12-26'), '2027-01-02').message ?? '', /week ending Saturday 26 December 2026, but you chose the week ending Saturday 2 January 2027/);
        const two = checkSheetWeek(geo('2026-09-05', '2026-09-12'), '2026-09-12');
        assert.equal(two.status, 'mismatch', 'a PDF holding two weeks is refused, even when one is the week chosen');
        assert.match(two.message ?? '', /more than one week — the weeks ending Saturday 5 September 2026 and Saturday 12 September 2026/);
        // A sheet that prints its heading on every page holds ONE week, and is told so in the one-week words.
        assert.equal(checkSheetWeek(geo('2026-09-05', '2026-09-05'), '2026-09-12').message, c.message);
    });

    test('no heading read is NOT a refusal: the read goes on, and the log says why', () => {
        /** @type {Array<[any, RegExp]>} */
        const cases = [
            [{ weekEndings: [], pagesRead: 1, pagesRejected: 0 }, /prints no "Week Ending: DD\/MM\/YYYY" heading/],
            [{ weekEndings: [{ printed: '04/09/2026', iso: null }], pagesRead: 1, pagesRejected: 0 }, /04\/09\/2026\) is not a Saturday/],
            [{ available: false, reason: 'no-text', rows: [], pagesRead: 0, pagesRejected: 0, weekEndings: [] }, /text was not read \(no-text\)/],
            [{ available: false, reason: 'wait-timeout', rows: [], pagesRead: 0, pagesRejected: 0 }, /text was not read \(wait-timeout\)/],
            [null, /text was not read \(no text\)/],
            // FALLBACKS (mutation audit, Dec 2026): a read that counts only one kind of page still READ text, and a
            // geometry with no reason still names one, rather than "undefined", in the log line an admin's import
            // is diagnosed from.
            [{ weekEndings: [], pagesRead: 1 }, /prints no "Week Ending: DD\/MM\/YYYY" heading/],
            [{ weekEndings: [], pagesRejected: 2 }, /prints no "Week Ending: DD\/MM\/YYYY" heading/],
            [{ weekEndings: [] }, /text was not read \(no text\)/],
        ];
        for (const [geometry, why] of cases) {
            const c = checkSheetWeek(geometry, '2026-09-05');
            assert.equal(c.status, 'unread');
            assert.equal(c.message, undefined, 'nothing for the admin to act on');
            assert.match(c.note, why);
        }
    });
});

// ── Runs → cells ────────────────────────────────────────────────────────────────────────────────

describe('readGridPage — every run lands in its physical cell', () => {
    test('the exact row that drifts: the Sunday cell is empty as a matter of fact', () => {
        const rows = rowsOf(pageFrom([
            ['Sunday', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],           // the header row
            ['G. Miller', '', 'RD', '06:20-14:20', '06:20-14:20', 'RD', '07:00-16:00', '07:00-15:00'],
        ]));
        assert.equal(rows.length, 1, 'the header row is furniture, not a member');
        assert.equal(rows[0].name, 'G. Miller');
        assert.deepEqual(rows[0].occupancy, [false, true, true, true, true, true, true]);
        assert.equal(rows[0].cells[0], '');
        assert.equal(rows[0].cells[2], '06:20-14:20');
    });

    test('two lines in one cell join top-down with the separator the corpus uses', () => {
        const page = pageFrom([['A. Person', '', '', '', '', '', '', '']]);
        const y = 700 - 25;
        // Handed over in the WRONG order on purpose (test audit, 22 Dec 2026): the lower line first, and the upper
        // line as two runs, right-hand one first, a point apart in height. Given top line first and one run a
        // line, the cell read the same with both sorts and the line grouping deleted.
        page.items.push({ str: 'CEA 1', x: COL_X[2], y: y - 6 },
            { str: '-14:20', x: COL_X[2] + 22, y: y + 7.4 }, { str: '06:20', x: COL_X[2], y: y + 6 });
        const [row] = rowsOf(page);
        assert.equal(row.cells[2], '06:20-14:20 | CEA 1');
        assert.equal(row.occupancy[2], true);
    });

    test('the print footer is NOT a member — by its name, and by "Page N of M" wherever it landed', () => {
        const rows = rowsOf(pageFrom([
            ['G. Miller', 'RD', 'RD', 'RD', 'RD', 'RD', 'RD', 'RD'],
            ['Print Date: 27/08/2026', '', '09:52', 'Page 1 of 3', '', '', '', ''],
            ['', '', '', 'Page 2 of 3', '', '', '', ''],                         // a footer with no name at all
            // …and the one the NAME filter cannot see: a footer whose first cell is just the
            // date/time. Only the "Page N of M" content catches it, and deleting that filter
            // passed every other case here — which is how this row came to exist.
            ['27/08/2026 09:52', '', '', 'Page 3 of 3', '', '', '', ''],
        ]));
        assert.deepEqual(rows.map(r => r.name), ['G. Miller']);
    });

    test('the table\'s own furniture is not a member whatever its cells hold, and nor is a row with no name', () => {
        // Each of these carries a shift in its Monday cell and no "Page N of M", so only its NAME can drop it
        // (test audit, 22 Dec 2026: the footer above is caught twice over, and the name list could be emptied).
        const rows = rowsOf(pageFrom([
            ['G. Miller', 'RD', 'RD', 'RD', 'RD', 'RD', 'RD', 'RD'],
            ['Sunday', '', '06:00-14:00', '', '', '', '', ''],
            ['Week Ending: 05/09/2026', '', '06:00-14:00', '', '', '', '', ''],
            ['MARYLEBONE', '', '06:00-14:00', '', '', '', '', ''],
            ['Print Date: 27/08/2026', '', '06:00-14:00', '', '', '', '', ''],
            ['', '', '06:00-14:00', '', '', '', '', ''],
        ]));
        assert.deepEqual(rows.map(r => r.name), ['G. Miller']);
    });

    test('a name printed a fraction left of the first rule is still the name', () => {
        // The one-point allowance is the FIRST column's alone: anywhere else the column to the left claims the run.
        const page = pageFrom([['', '', 'RD', 'RD', 'RD', 'RD', 'RD', 'RD']]);
        page.items.push({ str: 'G. Miller', x: VX[0] - 0.5, y: 675 });
        assert.deepEqual(rowsOf(page).map(r => r.name), ['G. Miller']);
    });

    test('"Vacant" rows are kept — they are real rows, and the MATCHER is what refuses to pick one', () => {
        const rows = rowsOf(pageFrom([
            ['Vacant', '', '06:00-14:00', '', '', '', '', ''],
            ['Vacant', '', '', '', '', '', '', '14:00-22:00'],
        ]));
        assert.equal(rows.length, 2);
    });

    test('a page without the nine-column grid is REJECTED, never guessed at', () => {
        const page = pageFrom([['G. Miller', 'RD', 'RD', 'RD', 'RD', 'RD', 'RD', 'RD']]);
        assert.equal(rowsOf({ ...page, vx: page.vx.slice(0, 3) }), null, 'three rules');
        assert.equal(rowsOf({ ...page, vx: [...page.vx, 900] }), null, 'ten rules');
        assert.equal(rowsOf({ ...page, hy: [700] }), null, 'no row bands');
    });

    // Below the lowest rule was one open band until 25 Dec 2026: two names printed under it came back as one row.
    test('a run above the top rule, below the lowest or left of the first column is dropped, not forced into a neighbour', () => {
        const page = pageFrom([['G. Miller', '', 'RD', 'RD', 'RD', 'RD', 'RD', 'RD']]);
        page.items.push({ str: 'stray', x: 5, y: 675 }, { str: 'stray', x: NAME_X, y: 900 });
        const under = [['A. Smexample', 640, '07:00-15:00'], ['B. Joexample', 600, 'AL']];
        for (const [name, y, cell] of under) page.items.push({ str: name, x: NAME_X, y }, { str: cell, x: COL_X[1], y });
        const rows = rowsOf(page);
        assert.deepEqual(rows.map((/** @type {any} */ r) => r.name), ['G. Miller']);
        assert.equal(rows[0].occupancy[0], false);
        // Neither is "not on the sheet": printed there and not placed, they send the whole file to the other read.
        const { buildCellTable } = require('./functions/roster-grid-read.js');
        const table = buildCellTable({ available: true, dayHeaders: 1, rows, letters: 'gmiller asmexample bjoexample' }, ['G. Miller', 'A. Smexample', 'B. Joexample']);
        assert.deepEqual([table.usable, table.unmatched], [false, ['A. Smexample', 'B. Joexample']]);
    });

    test(`GRID_COLUMNS is ${GRID_COLUMNS}: name plus seven days`, () => {
        assert.equal(GRID_COLUMNS, 9);
    });
});

// ── Names ───────────────────────────────────────────────────────────────────────────────────────

describe('matchGeometryRow — one row, or none', () => {
    const rows = (...names) => names.map(name => ({ name, occupancy: [] }));

    test('letters in any order: "G. Miller" is "Miller G" is "Miller, G."', () => {
        assert.equal(matchGeometryRow('G. Miller', rows('Miller G')).name, 'Miller G');
        assert.equal(matchGeometryRow('G. Miller', rows('Miller, G.')).name, 'Miller, G.');
        assert.deepEqual(_nameTokens('Miller, G.'), ['g', 'miller']);
    });

    test('a full first name matches on surname + initial, only when unique', () => {
        assert.equal(matchGeometryRow('G. Miller', rows('Gareth Miller', 'S. Siexample')).name, 'Gareth Miller');
        assert.equal(matchGeometryRow('G. Miller', rows('Gareth Miller', 'Grace Miller')), null, 'two G. Millers → no signal');
        assert.equal(matchGeometryRow('G. Miller', rows('Tom Miller')), null, 'wrong initial');
    });

    // ── THE TIE THAT IS BROKEN, AND THE THREE THAT ARE NOT ─────────────────────────────────────
    // Found on a real Dispatch sheet: an EMPTY `S Faexample` placeholder row sits above the real
    // `S. Faexample` row. The two tokenise identically, so the rule above refused both and that member
    // got NO geometry signal on any Dispatch import — the witness quietly skipping one person every
    // week. Measured before and after on the three real rosters: Dispatch goes 12 to 13 matched,
    // CEA (25) and Supervisors (9) unchanged, so this narrows exactly the tie it is meant to.
    const occ = (...days) => days.map(Boolean);
    const EMPTY = occ(0, 0, 0, 0, 0, 0, 0);
    const WORKED = occ(0, 1, 1, 1, 1, 1, 1);
    const row = (name, occupancy) => ({ name, occupancy });

    test('a tie is broken when exactly ONE of the tied rows says anything', () => {
        const got = matchGeometryRow('S. Faexample',
            [row('Vacancy', EMPTY), row('S Faexample', EMPTY), row('S. Faexample', WORKED)]);
        assert.equal(got && got.name, 'S. Faexample', 'the empty placeholder must not blind the real row');
    });

    // THE SAME TIE, ONE TIER DOWN (test audit, 22 Dec 2026). Where the sheet prints the first name in full, the member's
    // "S. Faexample" matches neither row letter for letter, and both by surname and initial: the placeholder and the
    // real row tie in tier 2. With the tie-break taken out of that tier, every test here stayed green.
    test('the placeholder tie is broken in the surname-and-initial tier too, and two rows that both say something still are not', () => {
        const got = matchGeometryRow('S. Faexample',
            [row('Vacancy', EMPTY), row('Faexample Sam', EMPTY), row('Faexample Sam', WORKED)]);
        assert.equal(got && got.occupancy, WORKED, 'the empty placeholder blinded the real row');
        assert.equal(matchGeometryRow('S. Faexample', [row('Faexample Sam', WORKED), row('Faexample Sara', WORKED)]), null,
            'two different people answered for one member');
        assert.equal(matchGeometryRow('S. Faexample', [row('Faexample Sam', EMPTY), row('Faexample Sara', EMPTY)]), null);
    });

    test('no match: two tied rows that both say something, or neither; a lone wrong name; an unmatched member', () => {
        for (const [name, candidates, why] of /** @type {[string, any[], string][]} */ ([
            ['S. Faexample', [row('S Faexample', WORKED), row('S. Faexample', WORKED)], 'NOT broken when both tied rows carry content — that sheet really is ambiguous'],
            ['S. Faexample', [row('S Faexample', EMPTY), row('S. Faexample', EMPTY)], 'nor when neither does — an empty row states nothing to prefer'],
            ['S. Faexample', [row('T. Nowak', WORKED)], 'it can never PROMOTE a non-match: a lone wrong name stays unmatched however full it is'],
            ['S. Siexample', rows('G. Miller', 'M. Roexample'), 'an unmatched member is null, never the nearest row'],
            ['', rows('G. Miller'), 'an empty name matches nothing'],
            ['', [row('27/08/2026 09:52', WORKED)], 'not even a row whose name has no letters in it, which reads as the same nothing'],
        ])) assert.equal(matchGeometryRow(name, candidates), null, why);
    });
});

// ── The witness ─────────────────────────────────────────────────────────────────────────────────

describe('applyGeometryWitness — refused, not weighed', () => {
    const geo = (...rowSpecs) => ({ available: true, pagesRead: 1, pagesRejected: 0, rows: rowsOf(pageFrom(rowSpecs)) });
    const MILLER = ['G. Miller', '', 'RD', '06:20-14:20', '06:20-14:20', 'RD', '07:00-16:00', '07:00-15:00'];
    const honest = () => ({ memberName: 'G. Miller', shifts: {
        [DATES[0]]: 'RD', [DATES[1]]: 'RD', [DATES[2]]: '06:20-14:20', [DATES[3]]: '06:20-14:20',
        [DATES[4]]: 'RD', [DATES[5]]: '07:00-16:00', [DATES[6]]: '07:00-15:00' } });

    // ── the honest read contradicts nothing (a false refusal is the muted-guard direction) ──
    test('the honest read passes: RD on the empty Sunday, every duty on an occupied day', () => {
        const entries = [honest()];
        const s = applyGeometryWitness(entries, geo(MILLER), DATES);
        assert.deepEqual(s.refused, []);
        assert.equal(s.status, 'complete');
        assert.equal(entries[0].shifts[DATES[2]], '06:20-14:20', 'nothing touched');
    });

    test('a BLANK token, an RD, an OFF and an already-UNKNOWN cell are not claims — an empty cell cannot refute them', () => {
        const e = honest();
        e.shifts[DATES[0]] = 'BLANK';
        const e2 = honest(); e2.shifts[DATES[0]] = 'OFF';
        const e3 = honest(); e3.shifts[DATES[0]] = 'UNKNOWN|no Sunday cell was read';
        for (const entry of [e, e2, e3]) {
            const s = applyGeometryWitness([entry], geo(MILLER), DATES);
            assert.deepEqual(s.refused, [], entry.shifts[DATES[0]]);
        }
        assert.equal(_isClaim('RD'), false); assert.equal(_isClaim('rd'), false);
        assert.equal(_isClaim('06:20-14:20'), true); assert.equal(_isClaim('AL'), true);
        assert.equal(_isClaim('SICK'), true); assert.equal(_isClaim('RDW|06:00-14:00'), true);
    });

    // ── the shipped bug: the blank Sunday collapses and the week slides a day left ──
    test('the one-day-LEFT collapse is refused at the Sunday cell, and the ROW is reported', () => {
        const e = honest();
        // Monday's value lands in Sunday; every later day takes the next one; Saturday empties.
        const v = DATES.map(d => e.shifts[d]);
        DATES.forEach((d, i) => { e.shifts[d] = v[i + 1] ?? 'RD'; });
        assert.equal(e.shifts[DATES[0]], 'RD', 'the collapse puts Monday (RD) in Sunday — not detectable here');
        // …and the witness, handed it, refuses nothing (test audit, 7 Nov 2026: this fixture was built
        // and never run). An RD on an empty cell is what the honest read says, and every other value
        // sits on an occupied cell, so this is the reach it states — not a miss to "fix".
        assert.deepEqual(applyGeometryWitness([e], geo(MILLER), DATES).refused, [], 'a collapse onto a rest Monday is invisible here');
        // …so use a row whose Monday is a DUTY, which is the case that actually bites.
        const e2 = honest(); e2.shifts[DATES[0]] = '06:20-14:20';   // a duty claimed on the empty Sunday
        const s = applyGeometryWitness([e2], geo(MILLER), DATES);
        assert.deepEqual(s.refused, [{ memberName: 'G. Miller', dates: [DATES[0]] }]);
        assert.match(e2.shifts[DATES[0]], /^UNKNOWN\|/, 'the refused cell is UNREADABLE — it can never be written');
        assert.match(e2.shifts[DATES[0]], /empty on the PDF/, 'and says why in the admin\'s words');
        assert.doesNotMatch(e2.shifts[DATES[0]], /SICK/, 'never the internal absence value');
        assert.equal(e2.shifts[DATES[2]], '06:20-14:20', 'the other cells are left for the client to untick — nothing else is rewritten');
    });

    test('an absence code claimed on an empty cell is refused too, in app language', () => {
        const e = honest(); e.shifts[DATES[0]] = 'SICK';
        applyGeometryWitness([e], geo(MILLER), DATES);
        assert.match(e.shifts[DATES[0]], /^UNKNOWN\|Absent was read here/);
    });

    test('several empty cells contradicted on one row are all named, once per row', () => {
        const e = { memberName: 'G. Miller', shifts: Object.fromEntries(DATES.map(d => [d, '06:00-14:00'])) };
        const s = applyGeometryWitness([e], geo(['G. Miller', '', '06:00-14:00', '', '06:00-14:00', '', '06:00-14:00', '']), DATES);
        assert.deepEqual(s.refused, [{ memberName: 'G. Miller', dates: [DATES[0], DATES[2], DATES[4], DATES[6]] }]);
    });

    // ── a day the AI called empty (owner's screenshot, 24 Dec 2026) ──
    test('a day the AI called empty is read from the cell, only when the PDF agrees with the rest of the row', () => {
        const thursday = 'UNKNOWN|no Thursday cell was read — check the PDF';
        const asked = (/** @type {Record<number, string>} */ other = {}, row = MILLER) => { const e = honest(); e.shifts[DATES[4]] = thursday;
            for (const [i, v] of Object.entries(other)) e.shifts[DATES[Number(i)]] = v; applyGeometryWitness([e], geo(row), DATES); return DATES.map(d => e.shifts[d]); };
        assert.equal(asked()[4], 'RD');
        assert.equal(asked({ 1: 'OFF' })[4], 'RD', 'OFF and RD are one rest day');
        assert.equal(asked({ 2: '06:20-14:25' })[4], thursday, 'one other day read differently: the row may be a day out');
        assert.equal(asked({ 5: 'UNKNOWN|TBC' })[4], thursday, 'a day nobody could read is no agreement');
        assert.equal(asked({}, MILLER.map((c, i) => (i === 5 ? '' : c)))[4], thursday, 'an empty box stays a question');
        assert.equal(asked({}, MILLER.map((c, i) => (i === 5 ? 'AL' : c)))[4], 'AL', 'whatever the box prints');
    });

    // A row a day out with no empty cell to refuse, a rest day read where a shift is printed, one read in an empty box.
    test('a day the AI read as something else than its cell prints is a question offering both — once a header has said whose column it is', () => {
        const FULL = ['G. Miller', '10:00-16:00', 'RD', '06:20-14:20', 'SC', '06:00-14:00 | MATERNITY', '07:00-16:00', ''];
        const read = ['10:00-16:00', '06:20-14:20', 'RD', 'OFF', '06:00-14:00', '07:00-16:00', 'RD'];
        const held = (/** @type {number} */ dayHeaders) => {
            const e = { memberName: 'G. Miller', shifts: Object.fromEntries(DATES.map((d, i) => [d, read[i]])) }, choices = {};
            applyGeometryWitness([e], { ...geo(FULL), dayHeaders }, DATES, choices);
            return { week: DATES.map(d => e.shifts[d]), choices };
        };
        const { week, choices } = held(1);
        assert.deepEqual(week, ['10:00-16:00', 'UNKNOWN|06:20-14:20 was read here, but the PDF’s own cell says Rest day',
            'UNKNOWN|Rest day was read here, but the PDF’s own cell says 06:20-14:20', 'UNKNOWN|Rest day was read here, but the PDF’s own cell says Absent',
            'UNKNOWN|06:00-14:00 MATERNITY', '07:00-16:00', 'UNKNOWN|no Saturday cell was read — check the PDF']);
        assert.deepEqual(choices, { [`G. Miller|${DATES[1]}`]: ['06:20-14:20', 'RD'], [`G. Miller|${DATES[2]}`]: ['RD', '06:20-14:20'], [`G. Miller|${DATES[3]}`]: ['OFF', 'SICK'] });
        assert.deepEqual(held(0), { week: read, choices: {} }, 'no header read: which day a column is, is a guess');
    });

    test('an unmatched name is NO signal, counted so the admin can see the witness did not cover them', () => {
        const e = honest(); e.memberName = 'S. Siexample'; e.shifts[DATES[0]] = '06:00-14:00';
        const s = applyGeometryWitness([e], geo(MILLER), DATES);
        assert.deepEqual(s.refused, []);
        assert.deepEqual(s.unmatched, ['S. Siexample']);
        assert.equal(s.status, 'unavailable', 'nobody matched → the witness did not run for this read');
        assert.equal(e.shifts[DATES[0]], '06:00-14:00', 'untouched');
    });

    test('partial coverage is reported as partial, never as complete', () => {
        const a = honest(); const b = honest(); b.memberName = 'S. Siexample';
        const s = applyGeometryWitness([a, b], geo(MILLER), DATES);
        assert.equal(s.status, 'partial'); assert.equal(s.checked, 1); assert.equal(s.total, 2);
    });

    test('no geometry at all → unavailable, nothing touched', () => {
        for (const g of [null, undefined, { available: false, rows: [] }, { available: true, rows: [] }]) {
            const e = honest(); e.shifts[DATES[0]] = '06:00-14:00';
            const s = applyGeometryWitness([e], g, DATES);
            assert.equal(s.status, 'unavailable'); assert.deepEqual(s.refused, []);
            assert.equal(e.shifts[DATES[0]], '06:00-14:00');
        }
        // A grid, and a week that is not seven dates: the witness does not run on the days it was given.
        const e = honest(); e.shifts[DATES[0]] = '06:00-14:00';
        const s = applyGeometryWitness([e], geo(MILLER), DATES.slice(0, 6));
        assert.deepEqual([s.status, s.ran, s.refused], ['unavailable', false, []]);
        assert.equal(e.shifts[DATES[0]], '06:00-14:00');
    });

    // Two same-named rows that BOTH say something is the case the real sheet actually produces:
    // measured on the CEA roster, both `Vacant` rows carry duties (XXXXXXX and .XXXXXX). That stays
    // refused. The v24.03 tie-break narrows only the OTHER shape — one row empty, one occupied —
    // which is the real `S Faexample` / `S. Faexample` placeholder pair on the Dispatch sheet. The two are
    // asserted together here because it is the contrast that makes either meaningful.
    test('a member matched to two rows that BOTH carry content gets no signal (real: Vacant ×2)', () => {
        const e = { memberName: 'Vacant', shifts: Object.fromEntries(DATES.map(d => [d, '06:00-14:00'])) };
        const s = applyGeometryWitness([e], geo(
            ['Vacant', '06:20-14:20', '', '', '', '', '', ''],
            ['Vacant', '06:00-14:00', '', '', '', '', '', ''],
        ), DATES);
        assert.deepEqual(s.refused, []); assert.deepEqual(s.unmatched, ['Vacant']);
    });

    test('but an EMPTY duplicate no longer blinds the row that says something', () => {
        const e = { memberName: 'Vacant', shifts: Object.fromEntries(DATES.map(d => [d, '06:00-14:00'])) };
        // One empty row, one that works Monday only: the witness should now speak, and refuse the
        // six days the occupied row leaves blank. Before v24.03 it was silent on all seven.
        const s = applyGeometryWitness([e], geo(
            ['Vacant', '', '', '', '', '', '', ''],
            ['Vacant', '', '06:00-14:00', '', '', '', '', ''],
        ), DATES);
        assert.deepEqual(s.unmatched, [], 'the tie is broken, so the member is checked');
        assert.equal(s.refused.length, 1);
        assert.equal(s.refused[0].dates.length, 6, 'every day the occupied row leaves blank');
    });

    test('rows from several pages are one table', () => {
        const g = geo(MILLER);
        g.rows.push(...rowsOf(pageFrom([['S. Siexample', '', 'RD', 'RD', 'RD', 'RD', 'RD', 'RD']])));
        const a = honest(); const b = honest(); b.memberName = 'S. Siexample'; b.shifts[DATES[0]] = 'AL';
        const s = applyGeometryWitness([a, b], g, DATES);
        assert.deepEqual(s.refused, [{ memberName: 'S. Siexample', dates: [DATES[0]] }]);
        assert.equal(s.status, 'complete');
    });
});

// ── THREE THINGS THE GRID READ GOT WRONG (review, Nov 2026) ─────────────────────────────────────
// Each was a week written onto somebody's days with every check agreeing. A cell printing only a dash
// counted as OCCUPIED, though every read calls it blank, so a shift read onto a dash-printed Sunday
// could never be refused. The header row was dropped unread, so a template printed Monday first
// handed every row over a day early. And one row could answer two members. The names are invented.
describe('a printed dash, the day header, and a row two members share', () => {
    const HEADER = ['Sunday', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const quiet = (/** @type {() => any} */ fn) => { const w = console.warn; console.warn = () => {}; try { return fn(); } finally { console.warn = w; } };

    test('a cell printing only a dash is EMPTY to the grid, as it is to every read — and keeps its text for the review', () => {
        for (const dash of ['-', '–', '—']) {
            const [row] = rowsOf(pageFrom([['A. Person', dash, 'RD', '06:00-14:00', '', '', '', '']]));
            assert.equal(row.occupancy[0], false, `a cell printing only "${dash}" was counted as occupied`);
            assert.equal(row.cells[0], dash, 'the printed text stays on the row, for the review to quote');
        }
        for (const text of ['--', 'RD', '06:00-14:00']) {
            const [row] = rowsOf(pageFrom([['A. Person', text, '', '', '', '', '', '']]));
            assert.equal(row.occupancy[0], true, `"${text}" is printed text, not a blank`);
        }
    });

    // The reviewer's case, in the handler's own order: the PDF prints "-" on the Sunday, the row read
    // and the column scan both read a shift there, and the Saturday is occupied, so the Sunday repair
    // cannot realign the row. The scan reports the dash as BLANK, as its prompt tells it to. Until the
    // grid read a dash as empty, the witness saw an occupied cell, the dispute was settled in the row
    // read's favour, and the Sunday was written as a worked Sunday, pre-ticked.
    for (const dash of ['-', '–']) {
        for (const scan of ['BLANK', '06:00-14:00']) {
            test(`a Sunday printed "${dash}" and read as a shift (scan: ${scan}) goes to the review, and its row is refused`, () => {
                const dates = buildWeekDates('2026-11-28');
                const headers = HEADER.slice(1);
                const geometry = { available: true, rows: rowsOf(pageFrom([HEADER,
                    ['A. Person', dash, '06:00-14:00', '06:00-14:00', 'RD', '06:00-14:00', '06:00-14:00', 'RD']])) };
                const read = { memberName: 'A. Person', Sun: '06:00-14:00', Mon: '06:00-14:00', Tue: '06:00-14:00', Wed: 'RD', Thu: '06:00-14:00', Fri: '06:00-14:00', Sat: 'RD' };
                const columnScan = Object.fromEntries(headers.map(h => [h, { 'A. Person': /** @type {any} */ (read)[h] }]));
                const sundayScan = { 'A. Person': scan };
                const { safe, stats } = quiet(() => {
                    const safe = buildSafeEntries([read], headers, dates);
                    const cc = applyColumnScanCrossCheck(safe, columnScan, headers, dates);
                    const disputed = applySundayScanCorrections(safe, sundayScan, true, dates, cc.choices);
                    const stats = applyGeometryWitness(safe, geometry, dates);
                    settleDisputedSundays(safe, disputed, stats, dates, sundayScan);
                    return { safe, stats };
                });
                assert.match(safe[0].shifts[dates[0]], new RegExp(`^UNKNOWN\\|06:00-14:00 was read here, but this cell holds only "${dash}" on the PDF`),
                    'a dash-printed Sunday was written as a worked one');
                assert.deepEqual(stats.refused.map((/** @type {any} */ r) => r.memberName), ['A. Person'], 'the row starts unticked and counts toward the breaker');
                assert.equal(safe[0].shifts[dates[1]], '06:00-14:00', 'nothing else is rewritten');
            });
        }
    }

    test('the header row is READ: Sunday to Saturday counts, any other order is said', () => {
        const member = ['A. Person', '', '06:00-14:00', '', '', '', '', ''];
        const inOrder = readGridPage(pageFrom([HEADER, member]));
        assert.deepEqual([inOrder?.headers, inOrder?.misordered, inOrder?.rows.map(r => r.name)], [1, 0, ['A. Person']]);
        const mondayFirst = readGridPage(pageFrom([['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], member]));
        assert.deepEqual([mondayFirst?.headers, mondayFirst?.misordered], [0, 1], 'a Monday-first header was not seen');
        const swapped = readGridPage(pageFrom([['', 'Sat', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sun'], member]));
        assert.equal(swapped?.misordered, 1, 'two days swapped is another order too');
        const dated = readGridPage(pageFrom([['', 'Sunday 22/11', 'Monday 23/11', 'Tuesday 24/11', 'Wednesday 25/11', 'Thursday 26/11', 'Friday 27/11', 'Saturday 28/11'], member]));
        assert.equal(dated?.headers, 1, 'a dated header names its days');
        assert.deepEqual(readGridPage(pageFrom([member]))?.headers, 0, 'a page with no header row says none was read');
    });

    test('one day cell may be unreadable — six named in their own columns is still the header, five is not', () => {
        const member = ['A. Person', '', '06:00-14:00', '', '', '', '', ''];
        // A Sunday label printed left of its rule lands in the NAME column: the header still reads.
        const spilled = readGridPage(pageFrom([['Sunday', '', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], member]));
        assert.deepEqual([spilled?.headers, spilled?.misordered], [1, 0]);
        // A cell naming TWO days names none, so it is the one unread cell — taken for its first day, this
        // header would say Saturday stands first and the page would be refused as out of order.
        const twoDays = readGridPage(pageFrom([['', 'Sat Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], member]));
        assert.deepEqual([twoDays?.headers, twoDays?.misordered], [1, 0]);
        // With two unread, a swap of those two could hide — so it is not taken for the header at all.
        const five = readGridPage(pageFrom([['', '', '', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], member]));
        assert.deepEqual([five?.headers, five?.misordered], [0, 0]);
    });

    test('ONE row two members match speaks for neither — no refusal, no pass, both said to be unchecked', () => {
        const g = { available: true, rows: rowsOf(pageFrom([['J Person-Example', '', '06:00-14:00', 'RD', '', '', '', '']])) };
        const week = (/** @type {string} */ name) => ({ memberName: name, shifts: Object.fromEntries(DATES.map(d => [d, '06:00-14:00'])) });
        const entries = [week('J. Person'), week('J. Person-Example')];
        const s = applyGeometryWitness(entries, g, DATES);
        assert.deepEqual(s.refused, [], 'one person\'s week was used to refuse another\'s');
        assert.deepEqual(s.unmatched, ['J. Person', 'J. Person-Example']);
        assert.equal(s.checked, 0);
        assert.equal(entries[0].shifts[DATES[0]], '06:00-14:00', 'nothing rewritten');
        // Control: alone, the row is checked, and its empty Sunday refused.
        assert.deepEqual(applyGeometryWitness([week('J. Person-Example')], g, DATES).refused.map(r => r.memberName), ['J. Person-Example']);
    });

    test('two people in ONE band — the rule between them unread — is one row for both, so neither is checked', () => {
        const top = 700;
        const items = [
            { str: 'A. Person', x: NAME_X, y: top - 25 }, { str: 'B. Example', x: NAME_X, y: top - 75 },
            { str: '06:00-14:00', x: COL_X[1], y: top - 25 }, { str: 'RD', x: COL_X[1], y: top - 75 },
        ];
        const rows = /** @type {any[]} */ (rowsOf({ items, vx: [...VX], hy: [top, top - 100] }));
        assert.deepEqual(rows.map(r => r.name), ['A. Person B. Example'], 'premise: one band');
        const week = (/** @type {string} */ name) => ({ memberName: name, shifts: Object.fromEntries(DATES.map(d => [d, '06:00-14:00'])) });
        const s = applyGeometryWitness([week('A. Person'), week('B. Example')], { available: true, rows }, DATES);
        assert.deepEqual([s.checked, s.refused], [0, []]);
    });
});

// ── geometryCoverage — the figure the ADMIN reads ──────────────────────────────────────────────
// The witness asks *is this cell supportable?*; this asks *how much of what you are looking at did I
// check?* — and until v22.45 it answered about rows the admin would never see. By what a wrong answer costs:
//   · UNDER-STATING coverage cries wolf. A fully-checked review wearing "1 of 2 rows checked — check the
//     rest carefully" teaches an admin the banner is noise.
//   · OVER-STATING it is silent and far worse: "complete" over rows nothing looked at. The
//     `ran: false` case is the whole trap, because `unmatched` is empty when the witness never ran,
//     so a naive recount would call every row checked.
describe('geometryCoverage — counted over the rows that reach the review', () => {
    const stats = (o) => ({ checked: 0, total: 0, unmatched: [], ran: true, ...o });

    test('a hallucinated name no longer drags a fully-checked review down to partial', () => {
        // The reported case: the model returned one real member and one invention. The invention
        // can never match a physical row, so the raw figure was 1 of 2.
        const raw = stats({ checked: 1, total: 2, unmatched: ['J. Imaginary'] });
        assert.equal(raw.checked / raw.total, 0.5, 'the raw figure really is the pessimistic one');
        const c = geometryCoverage(raw, ['G. Miller']);
        assert.deepEqual(c, { status: 'complete', checked: 1, total: 1 });
    });

    test('a REAL member the witness could not match still shows as partial', () => {
        // The other direction: recounting must not launder a genuine gap. Q. Fixedexample reaches the
        // review and was never checked, so the admin must still be told.
        const c = geometryCoverage(stats({ checked: 1, total: 2, unmatched: ['Q. Fixedexample'] }),
            ['G. Miller', 'Q. Fixedexample']);
        assert.deepEqual(c, { status: 'partial', checked: 1, total: 2 });
    });

    test('a witness that never ran is unavailable, NOT complete', () => {
        // THE TRAP. `unmatched` is empty on every early return — no grid, no pdfjs, a wait timeout —
        // so filtering by it would find nothing unmatched and report a check that never happened.
        // Each early return's REAL stats, from `applyGeometryWitness` itself.
        const entries = () => [{ memberName: 'G. Miller', shifts: {} }, { memberName: 'Q. Fixedexample', shifts: {} }];
        for (const [why, geometry] of /** @type {[string, any][]} */ ([
            ['no grid', null],
            ['pdfjs absent', { available: false, reason: 'pdfjs-unavailable', rows: [] }],
            ['wait-timeout', { available: false, reason: 'wait-timeout', rows: [], pagesRead: 0, pagesRejected: 0 }],
            ['no rows', { available: true, rows: [], pagesRead: 1, pagesRejected: 0 }],
        ])) {
            const witnessed = applyGeometryWitness(entries(), geometry, DATES);
            assert.equal(witnessed.ran, false, `${why}: premise — the witness did not run`);
            assert.deepEqual(witnessed.unmatched, [], `${why}: premise — and so nothing is unmatched`);
            const c = geometryCoverage(witnessed, ['G. Miller', 'Q. Fixedexample']);
            assert.equal(c.status, 'unavailable', why);
            assert.equal(c.checked, 0, why);
            assert.equal(c.total, 2, `${why}: the denominator still names what was NOT checked`);
        }
    });

    test('the witness ran and matched nobody is unavailable too', () => {
        // Distinct from the case above in cause and identical in consequence: there is no signal.
        const c = geometryCoverage(stats({ unmatched: ['G. Miller', 'Q. Fixedexample'] }), ['G. Miller', 'Q. Fixedexample']);
        assert.equal(c.status, 'unavailable');
    });

    test('missing stats are unavailable rather than a thrown import', () => {
        // This runs inside parseRosterPDF, whose whole contract is that the witness fails open.
        assert.equal(geometryCoverage(/** @type {any} */ (null), ['G. Miller']).status, 'unavailable');
    });

    test('it composes with the real applyGeometryWitness, not a restatement of it', () => {
        // The rule is only worth testing against the shape the production path actually produces —
        // a hand-written `stats` literal could agree with a `ran` flag the witness never sets.
        const geo = (...rowSpecs) => ({ available: true, pagesRead: 1, pagesRejected: 0, rows: rowsOf(pageFrom(rowSpecs)) });
        const real = ['G. Miller', '', 'RD', 'RD', 'RD', 'RD', 'RD', 'RD'];
        const entries = [
            { memberName: 'G. Miller', shifts: Object.fromEntries(DATES.map(d => [d, 'RD'])) },
            { memberName: 'J. Imaginary', shifts: Object.fromEntries(DATES.map(d => [d, 'RD'])) },
        ];
        const raw = applyGeometryWitness(entries, geo(real), DATES);
        assert.equal(raw.ran, true, 'the witness must report that it ran');
        assert.equal(raw.status, 'partial', 'raw: one of the two entries had no physical row');
        // Now count over what the review will actually list.
        assert.deepEqual(geometryCoverage(raw, ['G. Miller']), { status: 'complete', checked: 1, total: 1 });
    });
});

// ── The adapter, through the REAL pdfjs on a PDF built by hand ─────────────────────────────────

// An OPTIONAL check that can extend the critical path without bound is not optional (v22.39 external
// review). The two wrong answers are opposite in kind:
//   WAITING FOR EVER holds a finished parse (the model has answered, the review is ready to render) until
//   the Cloud Function's own 120s timeout kills the request: an error for an import that actually worked.
//   GIVING UP TOO EASILY loses the only witness the model cannot influence, on a file that would
//   have been read a moment later. That is why the budget is on the WAIT and not on the work: the
//   extraction has already had the entire model call for free before the clock starts.
describe('the budgets — an optional witness may not hold the request open', () => {
    test('a witness that never settles is given up on, and says so', async () => {
        const never = new Promise(() => {});
        const g = await awaitGeometryWithin(/** @type {any} */ (never), 20);
        assert.equal(g.available, false);
        assert.equal(g.reason, 'wait-timeout');
        // The shape must be the one applyGeometryWitness already handles, or the timeout lands as
        // a crash instead of as the fail-open it is meant to be.
        const stats = applyGeometryWitness([{ memberName: 'G. Miller', shifts: {} }], g, DATES);
        assert.equal(stats.status, 'unavailable');
        assert.deepEqual(stats.refused, []);
    });

    test('a witness that answers in time is returned untouched', async () => {
        const real = { available: true, rows: [{ name: 'G. Miller', cells: [], occupancy: [true] }], pagesRead: 1, pagesRejected: 0 };
        assert.deepEqual(await awaitGeometryWithin(Promise.resolve(/** @type {any} */ (real)), 1000), real);
    });

    test('a witness that REJECTS fails open rather than failing the import', async () => {
        // It is documented never to throw. If that is ever untrue, the import must still proceed —
        // the whole design says this check can be absent.
        const g = await awaitGeometryWithin(Promise.reject(new Error('boom')), 1000);
        assert.equal(g.available, false);
        assert.equal(g.reason, 'threw');
    });

    test('the wait budget sits below the function\u2019s own 120s timeout, with room to spare', () => {
        // If it did not, it would never fire and the guard would be decorative.
        assert.ok(GEOMETRY_WAIT_BUDGET_MS > 0 && GEOMETRY_WAIT_BUDGET_MS <= 30_000,
            `${GEOMETRY_WAIT_BUDGET_MS}ms is not a bound on a 120s request`);
        assert.ok(GEOMETRY_WORK_BUDGET_MS > GEOMETRY_WAIT_BUDGET_MS,
            'the work budget bounds CPU and must outlive the wait, which bounds the request');
    });

    // The only test in this block that needs pdfjs: the other three are pure. Skipped on the same
    // terms as the real-pdfjs block below.
    test('the work budget stops between pages and KEEPS what it read', { skip: REAL_PDFJS_SKIP }, async () => {
        // Partial evidence is real evidence about the rows it covers — and `partial` is now stated
        // in the review, so stopping early is reported rather than silently narrowed.
        const pdf = buildPdf([rosterPage(ROSTER_FIXTURE), rosterPage(ROSTER_FIXTURE)]);
        let calls = 0;
        // A clock that jumps past the deadline once the first page has been read.
        const now = () => (calls++ < 2 ? 0 : 10_000);
        const g = await extractRosterGeometry(pdf, { workBudgetMs: 5_000, now });
        assert.equal(g.pagesRead, 1, 'the first page is kept');
        assert.equal(g.reason, 'work-budget');
        assert.ok(g.rows.length > 0, 'and so are its rows');
    });
});

describe('extractRosterGeometry — the real pdfjs, a hand-built roster', { skip: REAL_PDFJS_SKIP }, () => {
    const ROSTER = ROSTER_FIXTURE;

    test('reads the grid, the rows, and the empty Sunday — and skips the empty page and the footer', async () => {
        const pdf = buildPdf([rosterPage(ROSTER), []]);     // page 2 is completely empty
        const g = await extractRosterGeometry(pdf);
        assert.equal(g.available, true);
        assert.equal(g.pagesRead, 1);
        assert.equal(g.pagesRejected, 0, 'an empty page is skipped, not rejected');
        assert.deepEqual(g.rows.map(r => r.name), ['G. Miller', 'S. Siexample', 'Vacant']);
        const miller = g.rows[0];
        assert.deepEqual(miller.occupancy, [false, true, true, true, true, true, true]);
        assert.equal(miller.cells[2], '06:20-14:20');
        assert.deepEqual(g.rows[1].occupancy, [true, true, true, true, true, true, true]);
    });

    test('END TO END: a claim on the empty Sunday is refused after the real read', async () => {
        const g = await extractRosterGeometry(buildPdf([rosterPage(ROSTER)]));
        const entry = { memberName: 'G. Miller', shifts: Object.fromEntries(DATES.map((d, i) =>
            [d, ['RD', '06:20-14:20', '06:20-14:20', 'RD', '07:00-16:00', '07:00-15:00', 'RD'][i]])) };
        // …that is the whole week slid one day LEFT, and Sunday now holds Monday's RD — so shift
        // once more to the real failure: put a DUTY in Sunday.
        entry.shifts[DATES[0]] = '06:20-14:20';
        const s = applyGeometryWitness([entry], g, DATES);
        assert.deepEqual(s.refused.map(r => r.memberName), ['G. Miller']);
        assert.match(entry.shifts[DATES[0]], /^UNKNOWN\|/);
    });

    test('a page whose rules are not the nine-column grid is rejected, and the read is unavailable', async () => {
        const g = await extractRosterGeometry(buildPdf([rosterPage(ROSTER, { vx: VX.slice(0, 4) })]));
        assert.equal(g.available, false);
        assert.equal(g.pagesRejected, 1);
        assert.equal(g.reason, 'no-grid');
    });

    test('the day header is counted from the real read, and a page printed Monday first gives NO rows (review, Nov 2026)', async () => {
        assert.equal((await extractRosterGeometry(buildPdf([rosterPage(ROSTER)]))).dayHeaders, 1, 'the fixture\'s header, Sunday to Saturday');
        const mondayFirst = rosterPage([['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
            ['A. Person', '06:20-14:20', '06:20-14:20', 'RD', '07:00-16:00', '07:00-15:00', 'RD', '']]);
        const w = console.warn; console.warn = () => {};
        try {
            const alone = await extractRosterGeometry(buildPdf([mondayFirst]));
            assert.deepEqual([alone.available, alone.reason, alone.pagesRejected, alone.rows.length], [false, 'day-order', 1, 0],
                'a Monday-first grid was read as Sunday-first — every cell a day early');
            // One page in order, one not: only the first page's rows are evidence.
            const mixed = await extractRosterGeometry(buildPdf([rosterPage(ROSTER), mondayFirst]));
            assert.deepEqual([mixed.pagesRead, mixed.pagesRejected, mixed.dayHeaders], [1, 1, 1]);
            assert.equal(mixed.rows.some(r => r.name === 'A. Person'), false);
        } finally { console.warn = w; }
    });

    // A Monday-first file whose second page repeats no header. The member's real week, Monday first:
    // Monday to Saturday worked but Wednesday, and the Sunday — the LAST column — blank.
    const MONDAY_FIRST_HEADER = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const CONTINUATION = [['A. Person', '06:00-14:00', '06:00-14:00', 'RD', '06:00-14:00', '06:00-14:00', '06:00-14:00', '']];
    const weekOf = (/** @type {string[]} */ values) => Object.fromEntries(DATES.map((d, i) => [d, values[i]]));

    test('once one page runs in another order, a page printing NO day header gives no rows either — to the witness too', async () => {
        const w = console.warn; console.warn = () => {};
        try {
            const g = await extractRosterGeometry(buildPdf([
                rosterPage([MONDAY_FIRST_HEADER, ['Q. Example', '06:00-14:00', '', '', '', '', '', '']]),
                rosterPage(CONTINUATION),
            ]));
            assert.deepEqual([g.available, g.reason, g.pagesMisordered, g.rows.length], [false, 'day-order', 1, 0],
                'the header-less page was read Sunday first beside a page that says this file is not');
            // What that read would have cost. A CORRECT read keeps its Saturday — read by position, the
            // page's blank Sunday column sat where Saturday should be, and the shift was refused as a day out…
            const right = { memberName: 'A. Person', shifts: weekOf(['RD', '06:00-14:00', '06:00-14:00', 'RD', '06:00-14:00', '06:00-14:00', '06:00-14:00']) };
            assert.deepEqual(applyGeometryWitness([right], g, DATES).refused, []);
            assert.equal(right.shifts[DATES[6]], '06:00-14:00');
            // …and a read that slid a day left, its Sunday disputed, goes to the review rather than being
            // kept because a Monday column read as a Sunday was occupied.
            const slid = { memberName: 'A. Person', shifts: weekOf(['06:00-14:00', '06:00-14:00', 'RD', '06:00-14:00', '06:00-14:00', '06:00-14:00', '06:00-14:00']) };
            settleDisputedSundays([slid], ['A. Person'], applyGeometryWitness([slid], g, DATES), DATES, { 'A. Person': 'BLANK' });
            assert.match(slid.shifts[DATES[0]], /^UNKNOWN\|/);
            // A page whose header DID run Sunday to Saturday is still evidence, whatever another page did.
            const mixed = await extractRosterGeometry(buildPdf([
                rosterPage(ROSTER), rosterPage([MONDAY_FIRST_HEADER, ['Q. Example', '06:00-14:00', '', '', '', '', '', '']]), rosterPage(CONTINUATION),
            ]));
            assert.deepEqual(mixed.rows.map(r => r.name), ['G. Miller', 'S. Siexample', 'Vacant']);
        } finally { console.warn = w; }
    });

    test('a page printing no day header is still read Sunday first when no page of the file runs in another order', async () => {
        // The measured order: a continuation page is not refused for want of a header.
        const after = await extractRosterGeometry(buildPdf([rosterPage(ROSTER), rosterPage(CONTINUATION)]));
        assert.deepEqual(after.rows.map(r => r.name), ['G. Miller', 'S. Siexample', 'Vacant', 'A. Person'], 'the page order is kept');
        const alone = await extractRosterGeometry(buildPdf([rosterPage(CONTINUATION)]));
        assert.deepEqual([alone.available, alone.dayHeaders, alone.rows.length], [true, 0, 1]);
    });

    test('a scanned sheet — a PDF with no text layer — is unavailable, not a refusal of everything', async () => {
        const g = await extractRosterGeometry(buildPdf([['q 0.5 w 100 100 m 100 700 l S Q']]));
        assert.equal(g.available, false);
        assert.equal(g.reason, 'no-text');
    });

    test('the sheet\'s own week is read from above the grid, and a spill page changes no row (import-server-2)', async () => {
        // Synthetic, in the measured shape: the heading's label and date as two runs on one line above
        // the top rule, and a spill page — a few runs at the left margin, no drawn rules.
        const page = rosterPage(ROSTER);
        page.push('BT /F1 9 Tf 635 760 Td (Week Ending:) Tj ET', 'BT /F1 9 Tf 712 760 Td (05/09/2026) Tj ET');
        const spill = ['BT /F1 9 Tf 23 400 Td (06:00) Tj ET', 'BT /F1 9 Tf 23 380 Td (14:00) Tj ET'];
        const g = await extractRosterGeometry(buildPdf([page, spill]));
        assert.deepEqual(g.weekEndings, [{ printed: '05/09/2026', iso: '2026-09-05' }]);
        assert.deepEqual(g.rows.map(r => r.name), ['G. Miller', 'S. Siexample', 'Vacant'], 'the heading is no row, and the spill adds none');
        assert.deepEqual([g.pagesRead, g.pagesRejected], [1, 1], 'the spill page has no grid, and is rejected by content');
        // …and a heading on a page the grid read REJECTS is still read: the heading is not grid furniture.
        const cover = ['BT /F1 9 Tf 300 600 Td (Week Ending: 12/09/2026) Tj ET'];
        const g2 = await extractRosterGeometry(buildPdf([cover, rosterPage(ROSTER)]));
        assert.deepEqual(g2.weekEndings.map(h => h.iso), ['2026-09-12']);
    });

    test('a stroked `v` or `y` curve beside the table does not cost the page its grid (import-server-7)', async () => {
        // Through the REAL pdfjs, which routes both operators into the same path data as the rules.
        for (const curve of ['400 20 m 400.2 60 420 40 v 430 45 l S', '400 20 m 400.2 60 420 40 y 430 45 l S']) {
            const page = rosterPage(ROSTER);
            page.push(`q 0.5 w ${curve} Q`);
            const g = await extractRosterGeometry(buildPdf([page]));
            assert.equal(g.available, true, `${curve}: ${g.reason}`);
            assert.deepEqual(g.rows.map(r => r.name), ['G. Miller', 'S. Siexample', 'Vacant']);
        }
    });

    test('a page read that places no member row says so — not "no-text", which means a scanned sheet', async () => {
        // The grid and its heading only.
        const headingOnly = await extractRosterGeometry(buildPdf([rosterPage([ROSTER[0]])]));
        assert.deepEqual([headingOnly.available, headingOnly.pagesRead, headingOnly.reason], [false, 1, 'no-rows']);
        // The whole fixture drawn twice the size under a halving `cm`. It LOOKS the same, but its rules
        // are read raw and its text transformed (the module header), so no run lands in the grid.
        const k = 2, top = 700, rowH = 50;
        const lines = [`${1 / k} 0 0 ${1 / k} 0 0 cm`, 'q 0.5 w'];
        for (const x of VX) lines.push(`${x * k} ${100 * k} m ${x * k} ${top * k} l S`);
        for (let r = 0; r <= ROSTER.length; r++) lines.push(`${25.3 * k} ${(top - r * rowH) * k} m ${822.5 * k} ${(top - r * rowH) * k} l S`);
        lines.push('Q');
        ROSTER.forEach(([name, ...cells], r) => {
            const y = (top - r * rowH - rowH / 2) * k;
            const text = (/** @type {string} */ s, /** @type {number} */ x) => lines.push(`BT /F1 ${9 * k} Tf ${x * k} ${y} Td (${s}) Tj ET`);
            if (name) text(name, NAME_X);
            cells.forEach((c, i) => { if (c) text(c, COL_X[i]); });
        });
        const scaled = await extractRosterGeometry(buildPdf([lines]));
        assert.deepEqual([scaled.available, scaled.pagesRead, scaled.reason], [false, 1, 'no-rows']);
    });

    test('a name printed touching its own Sunday shift gives no row — never a week whose worked Sunday reads as rest', async () => {
        const page = rosterPage(ROSTER.map(r => (r[0] === 'S. Siexample' ? [r[0], '', ...r.slice(2)] : r)));
        const at = page.findIndex(l => l.includes('Siexample'));
        const y = 700 - 2 * 50 - 25;
        const draw = (/** @type {number} */ nameX) => {
            const lines = [...page];
            lines.splice(at, 1, `BT /F1 9 Tf ${nameX} ${y} Td (S. Siexample) Tj ET`, `BT /F1 9 Tf ${VX[1] + 1} ${y} Td (08:00-16:00) Tj ET`);
            return extractRosterGeometry(buildPdf([lines]));
        };
        const touching = await draw(VX[1] - 55);
        assert.deepEqual(touching.rows.map(r => r.name), ['G. Miller', 'Vacant'], 'pdfjs joined the two runs into the name');
        const apart = await draw(NAME_X);
        assert.equal(apart.rows[1].cells[0], '08:00-16:00', 'control: with a gap, the Sunday is read');
    });

    test('an underline inside a cell splits no row: the code printed under it is still read, and a cell-by-cell border still divides', async () => {
        const wed = COL_X[3];
        const under = [`BT /F1 9 Tf ${wed} 558 Td (SC) Tj ET`, `${wed} 568 m ${wed + 45} 568 l S`];
        const read = async (/** @type {string[]} */ lines) => (await extractRosterGeometry(buildPdf([lines]))).rows;
        const rows = await read([...rosterPage(ROSTER), ...under]);
        assert.equal(rows.find(r => r.name === 'S. Siexample')?.cells[3], '08:00-16:00 | SC', 'the code under the line was lost, and the day read as a worked shift');
        // …however long its words: one line the width of its cell lost whatever the whole row prints above it.
        const long = await read([...rosterPage(ROSTER), `BT /F1 9 Tf ${COL_X[6]} 590 Td (RDW) Tj ET`, `${VX[4]} 582 m ${VX[5]} 582 l S`]);
        assert.equal(long.find(r => r.name === 'S. Siexample')?.cells[6], 'RDW | 08:00-16:00');
        // …nor a note printed across three days: a rule between rows crosses half of them at least.
        const across = await read([...rosterPage(ROSTER), `BT /F1 9 Tf ${COL_X[6]} 590 Td (RDW) Tj ET`, `${VX[4]} 582 m ${VX[7]} 582 l S`]);
        assert.equal(across.find(r => r.name === 'S. Siexample')?.cells[6], 'RDW | 08:00-16:00');
        // The same page with every row rule drawn as eight separate cell borders.
        const pieces = rosterPage(ROSTER).flatMap(l => {
            const m = /^25\.3 (\S+) m 822\.5 \1 l S$/.exec(l);
            return m ? VX.slice(1).map((right, i) => `${VX[i]} ${m[1]} m ${right} ${m[1]} l S`) : [l];
        });
        assert.ok(pieces.length > rosterPage(ROSTER).length, 'the row rules were redrawn cell by cell');
        assert.deepEqual(await read(pieces), await read(rosterPage(ROSTER)));
    });

    // A long centred note starts in the day before its own; pdfjs also joins two cells' text that all but touch.
    test('text printed across two days is a question on both, never the day it happens to start in', async () => {
        const { readGridWeek } = require('./functions/roster-grid-read.js');
        const row = 700 - 50 - 25;
        const read = async (/** @type {string[]} */ extra) => {
            const page = rosterPage(ROSTER.map(r => (r[0] === 'G. Miller' ? [r[0], '', '', ...r.slice(3)] : r)));
            const { rows } = await extractRosterGeometry(buildPdf([[...page, ...extra]]));
            return Object.values(readGridWeek([{ memberName: 'G. Miller', cells: rows[0].cells }], DATES)[0].shifts);
        };
        const note = (/** @type {number} */ x) => `BT /F1 9 Tf ${x} ${row} Td (10:30-14:30 CEA 3) Tj ET`;
        const week = await read([note(VX[2] - 15)]);
        for (const day of [0, 1]) assert.match(week[day], /^UNKNOWN\|“10:30-14:30 CEA 3” is printed across more than one day/, `day ${day}`);
        assert.deepEqual(week.slice(2), ['06:20-14:20', '06:20-14:20', 'RD', '07:00-16:00', '07:00-15:00'], 'and nobody else\'s day');
        assert.deepEqual((await read([note(VX[2] + 3)])).slice(0, 2), ['RD', '10:30-14:30'], 'control: inside its own cell, it is read');
    });

    // pdfjs hands over a time and the word a tab further along its line as two runs; joined with nothing between, no rule read them.
    test('two runs apart on one line are read as two words; two that touch are one', async () => {
        const { readGridWeek } = require('./functions/roster-grid-read.js');
        const at = (/** @type {number} */ x, /** @type {string} */ s) => `BT /F1 9 Tf ${x} ${700 - 50 - 25} Td (${s}) Tj ET`;
        const page = rosterPage(ROSTER.map(r => (r[0] === 'G. Miller' ? [r[0], '', '', '', '', ...r.slice(5)] : r)));
        const { rows } = await extractRosterGeometry(buildPdf([[...page,
            at(VX[2] + 4, '06:00-14:00'), at(VX[2] + 64, 'RDW'), at(VX[3] + 4, 'RD'), at(VX[3] + 34, 'CEA 3'),
            at(VX[4] + 26.5, '-14:20'), at(VX[4] + 4, '06:20')]]));   // the last two touch, drawn right-hand one first
        assert.deepEqual(rows[0].cells.slice(1, 4), ['06:00-14:00 RDW', 'RD CEA 3', '06:20-14:20']);
        assert.deepEqual(Object.values(readGridWeek([{ memberName: 'G. Miller', cells: rows[0].cells }], DATES)[0].shifts).slice(1, 4),
            ['RDW|06:00-14:00', 'RD', '06:20-14:20']);
        // A space printed inside the run parts it from the next, with no width to go by.
        const bare = pageFrom([['A. Person', '', '06:00-14:00 ', '', '', '', '', '']]);
        bare.items.push({ str: 'RDW', x: COL_X[1] + 50, y: 675 });
        assert.equal(rowsOf(bare)[0].cells[1], '06:00-14:00 RDW');
    });

    test('a page whose every time seems to cross has a font with wrong widths: each is read where it starts', () => {
        const items = ROSTER.flatMap(([name, ...cells], r) => [{ str: name, x: NAME_X, y: 675 - 50 * r, w: 300 },
            ...cells.map((str, i) => ({ str, x: COL_X[i], y: 675 - 50 * r, w: 300 }))]);
        const { rows } = /** @type {any} */ (readGridPage({ items, vx: VX, hy: [700, 650, 600, 550, 500, 450] }));
        assert.deepEqual(rows[1].cells, ROSTER[2].slice(1));
        // One wide day label is still the header, named where it starts.
        const wide = items.map((it, i) => ({ ...it, w: i === 1 ? 300 : 10 }));
        assert.equal(readGridPage({ items: wide, vx: VX, hy: [700, 650, 600, 550, 500, 450] })?.headers, 1);
    });

    test('garbage bytes never throw', async () => {
        const g = await extractRosterGeometry(Buffer.from('%PDF-1.4 this is not a pdf'));
        assert.equal(g.available, false);
        assert.equal(g.reason, 'unreadable-pdf');
    });

    test('pdfjs missing never throws — the import behaves as it did before the witness existed', async () => {
        const g = await extractRosterGeometry(buildPdf([rosterPage(ROSTER)]), { loadPdfjs: async () => { throw new Error('Cannot find package'); } });
        assert.equal(g.available, false);
        assert.equal(g.reason, 'pdfjs-unavailable');
        assert.equal(applyGeometryWitness([{ memberName: 'G. Miller', shifts: { [DATES[0]]: 'AL' } }], g, DATES).status, 'unavailable');
    });

    test('the path codes the reader assumes are the ones the installed pdfjs writes (v25.91)', async () => {
        // pdfjs does not export these codes, so the reader restates them (`PATH_OP`), and a
        // renumbering — it happened once, at 5.4.394 — would read no rule on any roster and fail
        // open as `no-grid` with nothing red. This asks the library itself, on one stroked line, one
        // `re` and one curve, so the next version that moves them fails HERE, by name.
        const pdfjs = await import(pathToFileURL(adapterRequire.resolve(PDFJS_SPECIFIER)).href);
        const page = ['q 0.5 w 100 100 m 100 700 l S Q', '10 10 50 50 re f', '400 20 m 401 30 402 40 420 40 c S'];
        const task = pdfjs.getDocument({ data: new Uint8Array(buildPdf([page])), useSystemFonts: true, verbosity: 0, useWasm: false });
        try {
            const ops = await (await (await task.promise).getPage(1)).getOperatorList();
            const paths = ops.fnArray.flatMap((/** @type {number} */ fn, /** @type {number} */ i) =>
                fn === pdfjs.OPS.constructPath ? ops.argsArray[i][1].map((/** @type {any} */ d) => Array.from(d, (/** @type {number} */ v) => Math.round(v * 10) / 10)) : []);
            const { moveTo: M, lineTo: L, curveTo: C, closePath: Z } = _PATH_OP;
            assert.deepEqual(paths, [
                [M, 100, 100, L, 100, 700],
                [M, 10, 10, L, 60, 10, L, 60, 60, L, 10, 60, Z],
                [M, 400, 20, C, 401, 30, 402, 40, 420, 40],
            ]);
        } finally {
            await task.destroy();
        }
    });

    test('a table drawn as closed boxes keeps its grid, and a border stroked round the page is no column', async () => {
        // Each cell its own closed path, starting down the page: no `re` is written that way, so its
        // drawn sides are read — the same rows to the byte as 4.10.38 read (compared 13 Nov 2026).
        const top = 700, rowH = 50, plain = rosterPage(ROSTER, { top, rowH });
        const ys = Array.from({ length: ROSTER.length + 1 }, (_, r) => top - r * rowH);
        const boxes = ys.slice(1).flatMap((y0, r) => VX.slice(1).map((x1, c) =>
            `${VX[c]} ${ys[r]} m ${VX[c]} ${y0} l ${x1} ${y0} l ${x1} ${ys[r]} l h S`));
        const text = plain.slice(plain.indexOf('Q') + 1);
        const boxed = await extractRosterGeometry(buildPdf([['q 0.5 w', ...boxes, 'Q', ...text]]));
        assert.equal(boxed.available, true, boxed.reason);
        assert.deepEqual(boxed.rows, (await extractRosterGeometry(buildPdf([plain]))).rows);
        // A `re` stroked round the whole page is a rectangle, not two more columns.
        const bordered = await extractRosterGeometry(buildPdf([['q 1 w 10 10 822 822 re S Q', ...plain]]));
        assert.equal(bordered.available, true, bordered.reason);
    });

    test('a page clip and a shaded cell — both rectangles — add no column (the 6.4.299 measurement)', async () => {
        // Under 5.4.394+ a PDF `re` reaches the reader as a move, three lines and a close. Read as
        // lines, the clip's edges at x 0 and 842 and the shaded cell's at 160 and 245 would give the
        // page thirteen columns, and the grid would be refused.
        const page = ['q 0 0 842 595 re W n', ...rosterPage(ROSTER), '160 610 85 30 re f', 'Q'];
        const g = await extractRosterGeometry(buildPdf([page]));
        assert.equal(g.available, true, g.reason);
        assert.deepEqual(g.rows.map(r => r.name), ['G. Miller', 'S. Siexample', 'Vacant']);
    });

    test('pdfjs writes the close that `s`, `b` and `b*` paint into the path itself, and for no other paint (v25.94)', async () => {
        // `rulesFromOperatorList` drops exactly this close. If a later pdfjs stopped adding it, every
        // `re s` would arrive as five codes, lose its last close to the drop, and read as four rules —
        // so the behaviour the reader depends on is asked of the library here, by name.
        const pdfjs = await import(pathToFileURL(adapterRequire.resolve(PDFJS_SPECIFIER)).href);
        const page = ['100 100 m 100 700 l s', '120 100 m 120 700 l S', '10 10 50 50 re b', '10 10 50 50 re b*', '10 10 50 50 re B', '10 10 50 50 re f'];
        const task = pdfjs.getDocument({ data: new Uint8Array(buildPdf([page])), useSystemFonts: true, verbosity: 0, useWasm: false });
        try {
            const ops = await (await (await task.promise).getPage(1)).getOperatorList();
            const painted = ops.fnArray.flatMap((/** @type {number} */ fn, /** @type {number} */ i) => fn === pdfjs.OPS.constructPath
                ? [[ops.argsArray[i][0], ...ops.argsArray[i][1].map((/** @type {any} */ d) => Array.from(d, (/** @type {number} */ v) => Math.round(v * 10) / 10))]] : []);
            const { moveTo: M, lineTo: L, closePath: Z } = _PATH_OP;
            const re = [M, 10, 10, L, 60, 10, L, 60, 60, L, 10, 60, Z];
            const { OPS } = pdfjs;
            assert.deepEqual(painted, [
                [OPS.closeStroke, [M, 100, 100, L, 100, 700, Z]],
                [OPS.stroke, [M, 120, 100, L, 120, 700]],
                [OPS.closeFillStroke, [...re, Z]],
                [OPS.closeEOFillStroke, [...re, Z]],
                [OPS.fillStroke, re],
                [OPS.fill, re],
            ]);
        } finally {
            await task.destroy();
        }
    });

    test('a table whose rules are painted with `s`, `b` or `b*` keeps its grid (v25.94)', async () => {
        // The shipped 6.x reader read none of these — every rule looked like a zero-width `re`.
        const plain = rosterPage(ROSTER);
        const want = (await extractRosterGeometry(buildPdf([plain]))).rows;
        for (const paint of ['s', 'b', 'b*']) {
            const g = await extractRosterGeometry(buildPdf([plain.map(line => line.replace(/ l S$/, ` l ${paint}`))]));
            assert.equal(g.available, true, `${paint}: ${g.reason}`);
            assert.deepEqual(g.rows, want, paint);
        }
    });

    test('a border or a shaded cell painted with `s`, `b` or `b*` adds no column (v25.94)', async () => {
        const plain = rosterPage(ROSTER);
        const want = (await extractRosterGeometry(buildPdf([plain]))).rows;
        for (const extra of ['q 1 w 10 10 822 822 re s Q', 'q 1 w 10 10 822 822 re h S Q', 'q 160 610 85 30 re b Q', 'q 160 610 85 30 re b* Q',
            'q 160 610 85 30 re 250 610 85 30 re b Q']) {
            const g = await extractRosterGeometry(buildPdf([[extra, ...plain]]));
            assert.equal(g.available, true, `${extra}: ${g.reason}`);
            assert.deepEqual(g.rows, want, extra);
        }
    });

    test('a row highlight painted with `b` cannot move a Sunday out of its row — the 13 Nov review\'s worst case (v25.94)', async () => {
        // The time sits on the row's top line (y 642), the name mid-row (y 625), and the highlight is
        // inset 5pt inside the row (y 605–640). Read as four rules, its top edge split the row, the
        // time left it, and the Sunday read EMPTY: a rest day on the grid path, which the witness
        // cannot refuse and, over a rest-day base Sunday, the review never shows.
        const plain = rosterPage(ROSTER);
        const rules = plain.slice(1, plain.indexOf('Q'));
        const tw = (/** @type {string} */ s, /** @type {number} */ x, /** @type {number} */ y) => `BT /F1 9 Tf ${x} ${y} Td (${s}) Tj ET`;
        const row = [tw('Sunday', NAME_X, 675), tw('A. Person', NAME_X, 625), tw('08:00-16:00', COL_X[0], 642), tw('RD', COL_X[1], 625)];
        for (const paint of ['B', 'b', 'b*', 's']) {
            const band = `q 0.9 g ${VX[0]} 605 ${VX[8] - VX[0]} 35 re ${paint} Q`;
            const g = await extractRosterGeometry(buildPdf([['q 0.5 w', ...rules, 'Q', band, ...row]]));
            assert.equal(g.available, true, `${paint}: ${g.reason}`);
            const person = g.rows.find(r => r.name === 'A. Person');
            assert.equal(person?.cells[0], '08:00-16:00', paint);
            assert.equal(person?.occupancy[0], true, paint);
        }
    });

    test('a line closed before its stroke still reads NO grid, and says so — never a wrong one (v25.94)', async () => {
        // `m l h S` is the bytes of a zero-width `re` (`isRectangleOp`): this reader skips it where v4
        // read it. That costs the page its grid, openly, rather than risking a wrong one.
        const g = await extractRosterGeometry(buildPdf([rosterPage(ROSTER).map(line => line.replace(/ l S$/, ' l h S'))]));
        assert.equal(g.available, false);
        assert.equal(g.reason, 'no-grid');
    });

    test('the letters printed are kept page by page — and nobody is called off a sheet with a page unread', async () => {
        const real = createRequire(new URL('../functions/package.json', import.meta.url))('pdfjs-dist/legacy/build/pdf.mjs');
        const pdf = buildPdf([rosterPage(ROSTER), rosterPage(ROSTER)]);
        const failing = { ...real, getDocument: (/** @type {any} */ o) => { const task = real.getDocument(o); return { destroy: () => task.destroy(), promise: task.promise.then((/** @type {any} */ doc) => ({ numPages: 2,
            getPage: async (/** @type {number} */ n) => { const page = await doc.getPage(n); return n === 1 ? page : { getTextContent: async () => { throw new Error('torn page'); } }; } })) }; } };
        const whole = await extractRosterGeometry(pdf), torn = await extractRosterGeometry(pdf, { loadPdfjs: async () => failing });
        assert.match(String(whole.letters), /miller.* .*miller/);
        assert.ok(torn.rows.length > 0, 'premise: page one was still read');
        const stranger = (/** @type {any} */ g) => isOnSheet('Q. Strangerexample', g);
        assert.deepEqual([stranger(whole), stranger(torn)], [false, true], 'nobody can be called off a sheet that was not read whole');
        // A scanned page among text ones prints nothing to read; a blank spill page is one there is nothing on.
        const scan = ['q 500 0 0 700 50 50 cm BI /W 1 /H 1 /CS /G /BPC 8 ID \x80 EI Q'];
        const scanned = await extractRosterGeometry(buildPdf([rosterPage(ROSTER), scan]));
        assert.deepEqual([scanned.rows.length > 0, stranger(scanned)], [true, true], 'somebody printed only on the scan would be called off the sheet');
        const blank = buildPdf([rosterPage(ROSTER), ['q Q']]);
        assert.equal(stranger(await extractRosterGeometry(blank)), false);
        // …unless it cannot be asked, or there is no time left to ask: then it counts as a scan.
        const mute = { ...real, getDocument: (/** @type {any} */ o) => { const task = real.getDocument(o); return { destroy: () => task.destroy(), promise: task.promise.then((/** @type {any} */ doc) => ({ numPages: 2,
            getPage: async (/** @type {number} */ n) => { const page = await doc.getPage(n); return n === 1 ? page : Object.assign(Object.create(page), { getTextContent: (/** @type {any[]} */ ...a) => page.getTextContent(...a), getOperatorList: async () => { throw new Error('torn drawing'); } }); } })) }; } };
        assert.equal(stranger(await extractRosterGeometry(blank, { loadPdfjs: async () => mute })), true, 'a page that could not be asked was taken for blank');
        let read = 0;
        const late = { ...real, getDocument: (/** @type {any} */ o) => { const task = real.getDocument(o); return { destroy: () => task.destroy(), promise: task.promise.then((/** @type {any} */ doc) => ({ numPages: 2,
            getPage: async (/** @type {number} */ n) => { const page = await doc.getPage(n); return Object.assign(Object.create(page), { getTextContent: async (/** @type {any[]} */ ...a) => { const t = await page.getTextContent(...a); read = n; return t; } }); } })) }; } };
        assert.equal(stranger(await extractRosterGeometry(blank, { loadPdfjs: async () => late, workBudgetMs: 5_000, now: () => (read < 2 ? 0 : 10_000) })), true, 'out of time to ask, and taken for blank');
    });

    test('the adapter asks pdfjs for no WebAssembly, and no longer passes the removed eval switch (v25.91)', async () => {
        // The production call, recorded through the same seam the tests use for a missing pdfjs.
        /** @type {any} */
        let asked = null;
        const fake = { OPS: {}, getDocument: (/** @type {any} */ opts) => { asked = opts; return { promise: Promise.reject(new Error('stop here')), destroy: async () => {} }; } };
        const g = await extractRosterGeometry(buildPdf([rosterPage(ROSTER)]), { loadPdfjs: async () => fake });
        assert.equal(g.reason, 'unreadable-pdf');
        assert.equal(asked?.useWasm, false, 'a PDF\'s Type 4 functions must not be compiled to WebAssembly here');
        assert.equal('isEvalSupported' in asked, false, 'isEvalSupported is ignored by pdfjs 6; passing it implies a protection that is not there');
    });
});

// roster-import.md: "The log counts cells and never quotes one: beside a name and a date, an absence's code is its reason."
test('no line the witness logs says what was read, or what is printed, beside the name and the date', (t) => {
    /** @type {string[]} */ const said = [];
    t.mock.method(console, 'warn', (/** @type {any[]} */ ...a) => { said.push(a.join(' ')); });
    const cells = ['', 'RD', 'SC', 'RD', 'RD', 'RD', 'RD'], rows = [{ name: 'Q. Example', cells, occupancy: cells.map(Boolean) }];
    for (const [day, value] of /** @type {const} */ ([[0, 'SICK'], [2, '06:20-14:20']])) {   // an absence in an empty cell; a shift where one is printed
        const shifts = Object.fromEntries(DATES.map((d, i) => [d, i === day ? value : i === 2 ? 'SICK' : 'RD']));
        applyGeometryWitness([{ memberName: 'Q. Example', shifts }], /** @type {any} */ ({ available: true, rows, dayHeaders: 1 }), DATES);
        assert.match(shifts[DATES[day]], /^UNKNOWN\|/, 'premise: the day was sent to the review');
    }
    assert.equal(said.length, 2);
    for (const line of said) assert.doesNotMatch(line, /SICK|absen|\bSC\b|\d\d:\d\d/i, line);
});
