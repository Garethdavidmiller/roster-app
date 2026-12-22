// @lane hygiene
// Tests for link-designer-compare.js — compare mode extracted from link-designer-app.js. Fake DOM, no module mocks
// → runs in `npm run test:hygiene`. Proves the OWNED compare state (toggle/select/reset) + the
// render (both grids, headers, diff cells) + the injected-getter seam.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROTATING_LINES, weeklyHours, hmFromHours } from '../link-designer-design.js';
import { readFileSync } from 'node:fs';
import { LIMIT_CLAIM } from '../link-designer-limits.js';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const els = /** @type {Record<string, any>} */ ({});
function mkEl() {
    const set = new Set();
    return {
        innerHTML: '', textContent: '', style: {}, hidden: false,
        classList: {
            add:      (/** @type {string} */ c) => set.add(c),
            remove:   (/** @type {string} */ c) => set.delete(c),
            contains: (/** @type {string} */ c) => set.has(c),
            // `toggle(c, force)` is the two-argument form the module uses for the diff-only class —
            // the one that SETS rather than flips, so a re-render cannot leave the class on after
            // the filter is turned off. A fake missing it does not fail loudly here; it throws
            // inside `renderCompare` and every case in the file reports the same TypeError.
            toggle:   (/** @type {string} */ c, /** @type {boolean|undefined} */ force) =>
                (force === undefined ? (set.has(c) ? set.delete(c) : set.add(c))
                                     : (force ? set.add(c) : set.delete(c)), set.has(c)),
        },
    };
}
function resetDom() {
    for (const id of ['compareGridsWrap', 'compareHeadA', 'compareHeadB', 'compareGridBodyRowsA', 'compareGridBodyRowsB', 'compareGridFootA', 'compareGridFootB', 'compareSummary', 'compareFilter', 'compareAnalysis']) els[id] = mkEl();
    // The button lives inside `compareFilter`'s innerHTML, which a fake DOM does not parse. Standing
    // it up here is what lets a test PRESS it — the alternative is exposing the flag for tests,
    // which would leave the one line that actually flips it uncovered.
    els.compareDiffOnlyBtn = { ...mkEl(), _handler: null,
        addEventListener: (/** @type {string} */ ev, /** @type {any} */ fn) => { if (ev === 'click') els.compareDiffOnlyBtn._handler = fn; } };
}
resetDom();
// `querySelectorAll` returns an EMPTY LIST, not undefined (v22.77). The scroll sync asks for the
// two `.compare-grid-scroll` wrappers at init and refuses unless it finds exactly two, which is the
// right behaviour under a fake DOM with no wrappers — but a fake that lacks the method entirely
// makes the module throw on import, and every test in this file then fails for a reason that has
// nothing to do with what it asserts. Model the platform; let the module's own guard decide.
// The two scroll wrappers the sync looks for. Empty by default (the cases above have no grids on
// screen); the scroll-sync block below fills it before calling `initLinksCompare`.
let scrollCols = /** @type {any[]} */ ([]);
global.document = /** @type {any} */ ({
    getElementById: (/** @type {string} */ id) => els[id] || null,
    querySelectorAll: (/** @type {string} */ sel) => (sel === '.compare-grid-scroll' ? scrollCols : []),
});
// A HELD frame, not a synchronous one. The defect below lives entirely in what happens between a
// scroll and the frame that clears the guard, so a rAF that runs immediately cannot see it — it
// would close the window the bug needs. `flushRaf()` is the test's clock.
let rafQueue = /** @type {any[]} */ ([]);
global.requestAnimationFrame = /** @type {any} */ ((/** @type {any} */ fn) => { rafQueue.push(fn); return rafQueue.length; });
function flushRaf() { const q = rafQueue; rafQueue = []; q.forEach(fn => fn()); }

const { initLinksCompare } = await import('../link-designer-compare.js');

const DAYKEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const rest = () => Object.fromEntries(DAYKEYS.map(d => [d, 'RD']));
// Sized from ROTATING_LINES: compare renders that many rows, and this module held its OWN literal
// 28 until v19.98 — so a fixture with its own copy would have agreed with the bug rather than
// catching it.
function fullPatterns(shift = '06:00-14:00') {
    const p = /** @type {Record<string, any>} */ ({});
    for (let i = 1; i <= ROTATING_LINES; i++) p[String(i)] = { sun: 'RD', mon: shift, tue: shift, wed: shift, thu: shift, fri: shift, sat: 'RD' };
    return p;
}

/** Two designs: A (early) active, B (late). */
function makeDeps(overrides = {}) {
    const calls = { renderDesignPicker: 0, renderGrid: 0, renderBrushBar: 0, dearmBrush: 0 };
    const deps = {
        getDesigns: () => [{ id: 'a', name: 'A', patterns: fullPatterns() }, { id: 'b', name: 'B', patterns: fullPatterns('12:00-19:00') }],
        getActiveDesignId: () => 'a',
        getDesign: () => ({ id: 'a', name: 'A', patterns: fullPatterns() }),
        renderDesignPicker: () => { calls.renderDesignPicker++; },
        renderGrid: () => { calls.renderGrid++; },
        renderBrushBar: () => { calls.renderBrushBar++; },
        dearmBrush: () => { calls.dearmBrush++; },
        ...overrides,
    };
    return { deps, calls };
}

test('initial state: not comparing, no compare id', () => {
    const c = initLinksCompare(makeDeps().deps);
    assert.equal(c.isCompareMode(), false);
    assert.equal(c.getCompareId(), null);
});

test('toggle with >=2 designs enters compare + auto-picks a non-active id; toggles back off', () => {
    resetDom();
    const { deps, calls } = makeDeps();
    const c = initLinksCompare(deps);
    c.toggleCompareMode();
    assert.equal(c.isCompareMode(), true);
    assert.equal(c.getCompareId(), 'b');            // the non-active design
    assert.ok(calls.dearmBrush >= 1 && calls.renderDesignPicker >= 1);
    c.toggleCompareMode();
    assert.equal(c.isCompareMode(), false);
    assert.equal(c.getCompareId(), null);
});

test('the compared design leaving the list ends compare mode, so the main grid comes back', () => {
    // Whole-app review, Nov 2026: binned from another device, then this page re-read its lists and
    // called renderCompare alone. The columns were hidden and compare mode left ON, so the
    // coordinator's `body.link-designer-compare-on` went on hiding the main grid: no grid on screen.
    resetDom();
    let list = [{ id: 'a', name: 'A', patterns: fullPatterns() }, { id: 'b', name: 'B', patterns: fullPatterns('12:00-19:00') }];
    const { deps, calls } = makeDeps({ getDesigns: () => list });
    const c = initLinksCompare(deps);
    c.toggleCompareMode();
    assert.equal(c.getCompareId(), 'b', 'premise: comparing with B');
    const grids = calls.renderGrid;
    list = list.filter(d => d.id !== 'b');
    c.renderCompare();
    assert.equal(c.isCompareMode(), false, 'compare mode is left');
    assert.equal(c.getCompareId(), null);
    assert.equal(els.compareGridsWrap.classList.contains('compare-mode-active'), false);
    assert.ok(calls.renderGrid > grids, 'the grid is re-rendered, which is what clears the body class');
});

test('toggle is a no-op with <2 designs', () => {
    const { deps } = makeDeps({ getDesigns: () => [{ id: 'a', name: 'A', patterns: fullPatterns() }] });
    const c = initLinksCompare(deps);
    c.toggleCompareMode();
    assert.equal(c.isCompareMode(), false);
});

test('renderCompare renders both grids + headers with diff cells when comparing', () => {
    resetDom();
    const c = initLinksCompare(makeDeps().deps);
    c.toggleCompareMode();   // enters compare (id='b'), which calls renderCompare
    assert.ok(els.compareGridsWrap.classList.contains('compare-mode-active'));
    // Headers are innerHTML since v19.54 — each carries its design's STAFFED WINDOW beneath the
    // name. That is not decoration: compare diffs CELLS, so two designs built to different spans
    // would otherwise sit side by side reading as like for like.
    assert.match(els.compareHeadA.innerHTML, /^A/);
    assert.match(els.compareHeadB.innerHTML, /^B/);
    for (const el of [els.compareHeadA, els.compareHeadB]) {
        assert.match(el.innerHTML, /compare-window/, 'each column must state its window');
        assert.match(el.innerHTML, /Mon–Sat 06:20–23:55 · Sun 07:15–23:25/, 'an unset window shows its effective value');
    }
    assert.match(els.compareGridBodyRowsA.innerHTML, /shift-cell/);
    assert.match(els.compareGridBodyRowsA.innerHTML, /cell-diff/);   // A (early) vs B (late) differ
    assert.match(els.compareGridFootA.innerHTML, /cov-cell/);
});

test('renderCompare clears the active class when not comparing', () => {
    resetDom();
    const c = initLinksCompare(makeDeps().deps);
    els.compareGridsWrap.classList.add('compare-mode-active');
    c.renderCompare();   // not comparing → removes the class
    assert.equal(els.compareGridsWrap.classList.contains('compare-mode-active'), false);
});

test('resetCompare clears state', () => {
    const c = initLinksCompare(makeDeps().deps);
    c.toggleCompareMode();
    assert.equal(c.isCompareMode(), true);
    c.resetCompare();
    assert.equal(c.isCompareMode(), false);
    assert.equal(c.getCompareId(), null);
});

test('selectCompareDesign sets the compare id and re-renders the picker', () => {
    resetDom();
    const { deps, calls } = makeDeps();
    const c = initLinksCompare(deps);
    const before = calls.renderDesignPicker;
    c.selectCompareDesign('b');
    assert.equal(c.getCompareId(), 'b');
    assert.ok(calls.renderDesignPicker > before);
});

// ── THE DIFFERENCE, NOT A PICTURE OF IT (v22.60, external review) ───────────────────────────────
//
// Compare mode put two grids side by side and outlined the differing cells gold, which is a picture:
// reading it meant holding 336 cells in your head and doing the comparison privately. The strip does
// the arithmetic. Organised by what a wrong summary costs — a figure that is WRONG sends a designer
// into a room with the wrong option, and a figure that is MISSING quietly reads as "no difference".
test('compare states how much differs, and states it in lines as well as cells', () => {
    resetDom();
    const a = fullPatterns('06:00-14:00');
    const b = fullPatterns('06:00-14:00');
    b['2'].mon = '14:00-22:00';           // one cell, one line
    const api = initLinksCompare(makeDeps({
        getDesigns: () => [{ id: 'a', name: 'A', patterns: a }, { id: 'b', name: 'B', patterns: b }],
        getDesign:  () => ({ id: 'a', name: 'A', patterns: a }),
    }).deps);
    api.toggleCompareMode(); api.selectCompareDesign('b'); api.renderCompare();
    const html = els.compareSummary.innerHTML;
    assert.match(html, /<strong>1<\/strong> cell differ/, 'the cell count is wrong or absent');
    assert.match(html, /<strong>1<\/strong> line/,
        'the strip counts cells but not LINES. 18 cells on one line and 18 across six are different '
        + 'proposals, and the grids cannot be scanned for that.');
});

test('an UNCHANGED figure still renders — "the same" must not look like "not measured"', () => {
    resetDom();
    const a = fullPatterns('06:00-14:00');
    const b = fullPatterns('06:00-14:00');
    b['2'].mon = '14:00-22:00';
    const api = initLinksCompare(makeDeps({
        getDesigns: () => [{ id: 'a', name: 'A', patterns: a }, { id: 'b', name: 'B', patterns: b }],
        getDesign:  () => ({ id: 'a', name: 'A', patterns: a }),
    }).deps);
    api.toggleCompareMode(); api.selectCompareDesign('b'); api.renderCompare();
    const html = els.compareSummary.innerHTML;
    for (const label of ['Hours a week', 'Full weekends off', 'Rest under 12 hours', 'ORR factors present']) {
        assert.ok(html.includes(label),
            `"${label}" is missing from the compare summary. Rendering only the figures that MOVED `
            + 'leaves the reader unable to tell an identical figure from one nobody measured.');
    }
    assert.match(html, /compare-sum-val--same/,
        'no figure is marked unchanged, so either they all moved (they cannot have) or the muted '
        + 'state is not being applied and every figure reads as a difference');
});

test('the hours figure is HOURS — it agreed with nothing, and read as minutes', () => {
    // SHIPPED, v22.60, and live until this test existed. The strip hand-rolled
    // `Math.floor(h.exSunday / 60)` over a figure `weeklyHours` returns in DECIMAL HOURS, so a
    // 40-hour week rendered "0h 40m" and the real Dec 2026 design would have read "0h 35m" — on
    // the one surface whose job is choosing between two proposals, with nothing out of range and
    // nothing thrown. `hmFromHours` is documented as the ONE formatter for this figure precisely
    // because three earlier hand-rolled copies got it wrong; this was the fourth.
    //
    // The two tests above could not see it: they assert the LABEL is present and that the muted
    // class is applied. A row can carry every label, wear the right class, and state a number that
    // is out by a factor of sixty.
    resetDom();
    const a = fullPatterns('06:00-14:00');          // Mon-Fri 8h => 40h a week, Sundays excluded
    const b = fullPatterns('06:00-14:00');
    b['2'].mon = '14:00-22:00';                      // same length, so B's hours must match A's
    const api = initLinksCompare(makeDeps({
        getDesigns: () => [{ id: 'a', name: 'A', patterns: a }, { id: 'b', name: 'B', patterns: b }],
        getDesign:  () => ({ id: 'a', name: 'A', patterns: a }),
    }).deps);
    api.toggleCompareMode(); api.selectCompareDesign('b'); api.renderCompare();
    const html = els.compareSummary.innerHTML;

    assert.ok(html.includes('40h 00m'),
        'a Mon-Fri 8-hour design is 40 hours a week and the strip does not say so. Got: ' + html);
    assert.ok(!/\b0h 40m\b/.test(html),
        'the strip is reading decimal HOURS as minutes — 40 hours rendered as "0h 40m"');

    // And it must agree with what the single-design panels show, which is the claim this feature
    // makes about itself: same source function, same formatter, so the two views cannot describe
    // one design differently four seconds apart. Computed from the REAL modules, not restated.
    const expected = hmFromHours(weeklyHours(a, ROTATING_LINES).exSunday ?? 0);
    assert.ok(html.includes(expected),
        `the strip disagrees with the single-design panel: that shows ${expected}. ` + html);

    // WHAT THIS DELIBERATELY DOES NOT COVER. The other historically-shipped copy of this formatter
    // was `floor(h)` + `round((h % 1) * 60)`, which renders 34.9917 hours as "34h 60m". Substituting
    // it here does NOT fail this test, and no fixture can make it: `weeklyHours` pre-rounds to 2 dp,
    // so the fraction is capped at .99 and 0.99 * 60 rounds to 59 — the carry is unreachable through
    // this call path. `hmFromHours`'s own header records that the link-designer-analysis copies were safe
    // "only by ACCIDENT" for exactly this reason. Writing a case that pretends to cover it would be
    // worse than saying so; the equality above catches every divergence that CAN occur.
});

test('an hours figure that leaves a line out says "(partial)", as the Design checks row and the chip do', () => {
    // Whole-app check, Nov 2026. A whole line with no readable time drops out of the average, which is then
    // over fewer lines than the design has: the checks row marks it "(partial)" and withholds its tick, the
    // summary chip says "a week (partial)" — and this strip stated the bare figure, on the surface a choice
    // between two proposals is made on.
    resetDom();
    const a = fullPatterns('06:00-14:00');
    const b = fullPatterns('06:00-14:00');
    b['2'] = { sun: 'RD', mon: 'TBC', tue: 'TBC', wed: 'TBC', thu: 'TBC', fri: 'TBC', sat: 'RD' };   // worked, unreadable
    assert.equal(weeklyHours(b, ROTATING_LINES).complete, false, 'premise: B\'s average leaves line 2 out');
    assert.equal(weeklyHours(a, ROTATING_LINES).complete, true, 'premise: A\'s covers every line');
    const api = initLinksCompare(makeDeps({
        getDesigns: () => [{ id: 'a', name: 'A', patterns: a }, { id: 'b', name: 'B', patterns: b }],
        getDesign:  () => ({ id: 'a', name: 'A', patterns: a }),
    }).deps);
    api.toggleCompareMode(); api.selectCompareDesign('b'); api.renderCompare();
    const hours = /Hours a week[^<]*<\/span><span[^>]*>([^<]*)<\/span>/.exec(els.compareSummary.innerHTML)?.[1] ?? '';
    const [ha, hb] = hours.split(' → ');
    assert.equal(ha, hmFromHours(weeklyHours(a, ROTATING_LINES).exSunday ?? 0), 'A\'s figure is complete and plain');
    assert.equal(hb, `${hmFromHours(weeklyHours(b, ROTATING_LINES).exSunday ?? 0)} (partial)`,
        `a partial average is stated as though it covered the whole design: ${hours}`);
});

test('the compare grid renders no operable control — those cells cannot be pressed', () => {
    // `.link-designer-grid--compare` sets `pointer-events: none` and every cell carried `tabindex="-1"`,
    // so 336 <button> elements were announced to a screen reader and did nothing when reached.
    resetDom();
    const api = initLinksCompare(makeDeps().deps);
    api.toggleCompareMode(); api.selectCompareDesign('b'); api.renderCompare();
    for (const id of ['compareGridBodyRowsA', 'compareGridBodyRowsB']) {
        assert.doesNotMatch(els[id].innerHTML, /<button/,
            `${id} still renders <button> cells. They are inert by CSS, which a screen reader does `
            + 'not read: it announces a control the user cannot operate.');
        assert.match(els[id].innerHTML, /shift-cell-btn/, 'the shift colouring class was dropped with the button');
        // …and each is NAMED as the editable grid's cells are, on a role that carries a name (link-designer-grid-cells.js):
        // they said a bare "RD", and an aria-label on a role-less span is not read at all.
        assert.match(els[id].innerHTML, /role="img" aria-label="Line 1 Sun: RD, rest day"/);
    }
});

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// ONLY THE LINES THAT DIFFER (v22.77), organised by what a wrong answer COSTS.
//
// The expensive direction is CLAIMING TOO LITTLE, and it is silent: a reader looking at four rows
// has every reason to take them as the basis of the figures beside them and the cover row below
// them, when both are computed over every line. That is a wrong reading of a real proposal with
// nothing on screen to correct it.
//
// The cheap direction is a control that misfires — offered when it would empty the grid, or when it
// would hide nothing. Visible, and it costs the designer's trust in the rest of the card.
// ─────────────────────────────────────────────────────────────────────────────────────────────────

/** A patterns object where exactly `n` lines differ from `fullPatterns()`. */
function partlyDifferent(n) {
    const p = fullPatterns();
    for (let i = 1; i <= n; i++) p[String(i)] = { ...p[String(i)], mon: '12:00-19:00' };
    return p;
}
/** Enter compare mode against a B that differs on `n` lines, and return the API. */
function comparing(n) {
    resetDom();
    const A = fullPatterns(), B = partlyDifferent(n);
    const { deps } = makeDeps({
        getDesigns: () => [{ id: 'a', name: 'A', patterns: A }, { id: 'b', name: 'B', patterns: B }],
        getDesign:  () => ({ id: 'a', name: 'A', patterns: A }),
    });
    const c = initLinksCompare(deps);
    c.toggleCompareMode();
    return c;
}
const press = () => els.compareDiffOnlyBtn._handler?.();

test('filtered: the strip still says the figures and the cover row describe every line', () => {
    const c = comparing(3);
    // The cover row BEFORE the filter, read before the press re-renders it. This assertion compared the
    // footer with itself, so a footer counting only the lines left on screen passed (17 Nov 2026).
    const footBefore = els.compareGridFootA.innerHTML;
    assert.match(footBefore, new RegExp(`<span class="cov-num">${ROTATING_LINES}</span>`),
        'premise: unfiltered, a weekday is on duty on every line');
    press();
    assert.ok(els.compareGridsWrap.classList.contains('compare-diff-only'),
        'the filter must actually be applied');
    // The claim, in full. Without it the four visible rows read as the basis of the numbers above.
    assert.match(els.compareSummary.innerHTML, /still cover all/);
    assert.match(els.compareSummary.innerHTML, new RegExp(`all ${ROTATING_LINES} lines`));
    // And the cover row is untouched by the filter — it is a property of the design, not the view.
    assert.equal(els.compareGridFootA.innerHTML, footBefore, 'the filter changed the cover row');
    assert.match(els.compareGridFootA.innerHTML, /cov-cell/);
    assert.ok(c.isCompareMode());
});

test('unfiltered: the strip makes no claim about coverage it does not need to make', () => {
    comparing(3);
    assert.doesNotMatch(els.compareSummary.innerHTML, /still cover all/);
});

test('every row is RENDERED either way — the filter is a view, not a truncation', () => {
    comparing(3);
    const before = (els.compareGridBodyRowsA.innerHTML.match(/data-pos=/g) || []).length;
    press();
    const after = (els.compareGridBodyRowsA.innerHTML.match(/data-pos=/g) || []).length;
    assert.equal(before, ROTATING_LINES);
    assert.equal(after, ROTATING_LINES, 'rows are marked and hidden by CSS, never omitted');
});

test('the identical lines are the ones marked, and the differing ones are not', () => {
    comparing(3);
    const rows = els.compareGridBodyRowsA.innerHTML.split('<tr').slice(1);
    assert.equal(rows.length, ROTATING_LINES);
    rows.forEach((row, i) => {
        const pos = i + 1;
        const marked = /class="[^"]*\brow-same\b/.test(row);
        assert.equal(marked, pos > 3, `line ${pos}: differs=${pos <= 3} but marked=${marked}`);
    });
});

test('turning it off puts every line back — the class is SET, not flipped by a re-render', () => {
    const c = comparing(3);
    press();
    assert.ok(els.compareGridsWrap.classList.contains('compare-diff-only'));
    press();
    assert.equal(els.compareGridsWrap.classList.contains('compare-diff-only'), false);
    // A re-render on its own must not resurrect it. `classList.toggle(c, force)` is what guarantees
    // that; a bare `add`/`remove` pair keyed on the wrong branch is how this kind of flag sticks.
    c.renderCompare();
    assert.equal(els.compareGridsWrap.classList.contains('compare-diff-only'), false);
});

test('two IDENTICAL designs: the control is not offered, and nothing is filtered', () => {
    comparing(0);
    assert.equal(els.compareFilter.hidden, true, 'a filter that would empty the grid is not offered');
    assert.equal(els.compareFilter.innerHTML, '');
    press();   // no handler; nothing to press
    assert.equal(els.compareGridsWrap.classList.contains('compare-diff-only'), false);
});

test('EVERY line differs: the control is not offered either — it would hide nothing', () => {
    comparing(ROTATING_LINES);
    assert.equal(els.compareFilter.hidden, true);
});

test('the label counts the lines it will show, and says how many it hides', () => {
    comparing(3);
    assert.equal(els.compareFilter.hidden, false);
    assert.match(els.compareFilter.innerHTML, /Show only the 3 lines that differ/);
    assert.match(els.compareFilter.innerHTML, /aria-pressed="false"/);
    press();
    assert.match(els.compareFilter.innerHTML, /Showing the 3 lines that differ/);
    assert.match(els.compareFilter.innerHTML, /aria-pressed="true"/);
    assert.match(els.compareFilter.innerHTML, new RegExp(`${ROTATING_LINES - 3} identical lines hidden`));
});

test('leaving compare mode clears the filter — it must not be on when you next open it', () => {
    const c = comparing(3);
    press();
    c.toggleCompareMode();          // off
    c.toggleCompareMode();          // on again
    assert.equal(els.compareGridsWrap.classList.contains('compare-diff-only'), false);
    assert.match(els.compareFilter.innerHTML, /aria-pressed="false"/);
});

test('switching the compared design KEEPS the filter — the other half of the same rule', () => {
    resetDom();
    const A = fullPatterns(), B = partlyDifferent(3), C = partlyDifferent(5);
    const { deps } = makeDeps({
        getDesigns: () => [{ id: 'a', name: 'A', patterns: A }, { id: 'b', name: 'B', patterns: B },
                           { id: 'c', name: 'C', patterns: C }],
        getDesign:  () => ({ id: 'a', name: 'A', patterns: A }),
    });
    const c = initLinksCompare(deps);
    c.toggleCompareMode();
    press();
    c.selectCompareDesign('c');
    assert.ok(els.compareGridsWrap.classList.contains('compare-diff-only'),
        'a designer working through several proposals should not re-tick each time');
    // …and the label follows the NEW pair, not the old one.
    assert.match(els.compareFilter.innerHTML, /Showing the 5 lines that differ/);
});

// THE CASE THE FIRST PASS MISSED, found by mutating `_filterActive` and watching every test stay
// green. Reaching an empty filter needs TWO steps and the suite only ever took one: turn the filter
// on against a design that differs, then switch to one that does not. `diffOnly` is deliberately
// kept across that switch (see the test above), so without the `_diffLines.size` half of the guard
// the grid empties itself — twenty-four rows of a real design gone, reading as a failed load.
test('filter ON, then switched to an IDENTICAL design: every line comes back', () => {
    resetDom();
    const A = fullPatterns(), B = partlyDifferent(3), SAME = fullPatterns();
    const { deps } = makeDeps({
        getDesigns: () => [{ id: 'a', name: 'A', patterns: A }, { id: 'b', name: 'B', patterns: B },
                           { id: 'same', name: 'Same', patterns: SAME }],
        getDesign:  () => ({ id: 'a', name: 'A', patterns: A }),
    });
    const c = initLinksCompare(deps);
    c.toggleCompareMode();
    press();
    assert.ok(els.compareGridsWrap.classList.contains('compare-diff-only'));

    c.selectCompareDesign('same');
    assert.equal(els.compareGridsWrap.classList.contains('compare-diff-only'), false,
        'a filter with nothing to show must not be APPLIED, however it was armed');
    assert.equal(els.compareFilter.hidden, true, 'and it must not be offered either');
    assert.match(els.compareSummary.innerHTML, /<strong>0<\/strong> cells differ/);
    assert.doesNotMatch(els.compareSummary.innerHTML, /still cover all/);
});

// THE OTHER END OF THE SAME EDGE (v22.85, found in review). Switch, with the filter armed, to a
// design where EVERY line differs: nothing would be hidden, so the control is withheld — and the
// filter was still APPLIED, so the strip claimed "still cover all 24 lines" for a filter nobody could
// see or turn off. The rule is now the one `renderCompareFilter` already uses to OFFER the control:
// something to show AND something to hide. Cosmetic, but a state with no way out is a defect.
test('filter ON, then switched to a design where EVERY line differs: nothing is claimed, nothing is hidden', () => {
    resetDom();
    const A = fullPatterns(), B = partlyDifferent(3), ALL = fullPatterns('14:00-22:00');
    const { deps } = makeDeps({
        getDesigns: () => [{ id: 'a', name: 'A', patterns: A }, { id: 'b', name: 'B', patterns: B },
                           { id: 'all', name: 'All', patterns: ALL }],
        getDesign:  () => ({ id: 'a', name: 'A', patterns: A }),
    });
    const c = initLinksCompare(deps);
    c.toggleCompareMode();
    press();
    assert.ok(els.compareGridsWrap.classList.contains('compare-diff-only'));

    c.selectCompareDesign('all');
    assert.equal(els.compareFilter.hidden, true, 'a filter that would hide nothing is not offered');
    assert.equal(els.compareGridsWrap.classList.contains('compare-diff-only'), false,
        'and so it must not be APPLIED either — a filter you cannot see or switch off is a trap');
    assert.doesNotMatch(els.compareSummary.innerHTML, /still cover all/,
        'the strip must not claim a filter is on when none is');
});

// ── KEEPING THE TWO COLUMNS ON THE SAME DAY (v22.78) ─────────────────────────────────────────────
// The sync exists so a designer reading across a difference finds both gold outlines beside each
// other. It can be wrong in two directions and they are not symmetrical: a column that FAILS TO
// FOLLOW leaves the reader comparing Saturday against Sunday and believing it, while a pair that
// VOLLEY lock the card up visibly. The first is the one that ships.
//
// These run against a HELD frame, because the defect lives between a scroll and the frame that
// clears the guard. Under the synchronous rAF the rest of this file uses, that window does not
// exist and every case below passes with the bug still in — which is how it reached a browser.
/**
 * Two wrappers that behave like the platform in the one respect this feature turns on: **assigning
 * `scrollLeft` fires that element's own `scroll` event.** The first cut of this harness only fired
 * on an explicit `scrollTo`, so the echo — the whole reason the guard exists — never happened, and
 * deleting the guard left every case green. A fake that cannot produce the event is a fake that
 * cannot see the bug.
 *
 * `snap` is each column's rounding. The two grids are 560px and 457px wide, so a position exactly
 * representable in one need not be in the other.
 * @param {(x:number)=>number} snapA
 * @param {(x:number)=>number} snapB
 */
function makeCols(snapA = (x) => x, snapB = (x) => x) {
    const mk = (/** @type {(x:number)=>number} */ snap) => {
        let v = 0;
        const col = /** @type {any} */ ({ handler: null });
        Object.defineProperty(col, 'scrollLeft', {
            get: () => v,
            set: (/** @type {number} */ x) => { v = snap(x); col.handler?.(); },
        });
        col.addEventListener = (/** @type {string} */ ev, /** @type {any} */ fn) => { if (ev === 'scroll') col.handler = fn; };
        col.scrollTo = (/** @type {number} */ x) => { col.scrollLeft = x; };
        return col;
    };
    return [mk(snapA), mk(snapB)];
}
function withCols(/** @type {any} */ fn, /** @type {any} */ snapA, /** @type {any} */ snapB) {
    resetDom();
    const cols = makeCols(snapA, snapB);
    scrollCols = cols;
    rafQueue = [];
    initLinksCompare(makeDeps().deps);
    try { fn(cols); } finally { scrollCols = []; rafQueue = []; }
}

test('scroll sync: scrolling either column moves the other to the same position', () => {
    withCols(([a, b]) => {
        a.scrollTo(120);
        assert.equal(b.scrollLeft, 120, 'B must follow A');
        flushRaf();
        b.scrollTo(40);
        assert.equal(a.scrollLeft, 40, 'A must follow B — a one-directional sync reads as working');
    });
});

// THE SHIPPED DEFECT, and the reason it took a second browser engine to find. Writing `to.scrollLeft`
// makes the browser fire a scroll on `to` as well. Chromium delivers that echo synchronously, inside
// the guard the original write already set, so it is swallowed and nothing is wrong. WebKit delivers
// it AFTER the frame that clears the guard — so it re-armed the flag for a frame in which it had
// nothing to do, and the designer's next scroll of the other column went nowhere.
test('scroll sync: a late echo does not arm the guard against the next real scroll', () => {
    withCols(([a, b]) => {
        a.scrollTo(120);            // genuine: B follows, guard armed
        assert.equal(b.scrollLeft, 120);
        flushRaf();                 // the frame passes, guard clears
        b.handler();                // WebKit's LATE echo on B — positions already agree
        b.scrollTo(40);             // the designer scrolls B for real, in the very next moment
        assert.equal(a.scrollLeft, 40, 'the echo must not have held the sync shut');
    });
});

// THE GUARD'S OWN JOB, and it needed a sharper test than the first cut. Written as "a synchronous
// echo is swallowed", it passed with the flag DELETED — because the equality check added above
// already turns an echo into a no-op, so the assertion was resting on the new line rather than the
// one it named. What the flag alone still buys is visible only when the two columns round
// differently, which is the real case here: the tables are 560px and 457px, so a position exactly
// representable in one is not in the other. Without the flag the partner's rounded value is written
// BACK, and the column the designer is actually dragging jumps under their finger.
test('scroll sync: the column being scrolled is never yanked back by its partner\'s rounding', () => {
    // B snaps to whole pixels; A does not.
    withCols(([a, b]) => {
        a.scrollTo(52.4);
        assert.equal(b.scrollLeft, 52, 'B rounds, as its own geometry demands');
        assert.equal(a.scrollLeft, 52.4,
            'A keeps the position the designer actually scrolled to — the echo must not write back');
    }, undefined, Math.floor);
});


// ── WHAT THE DIFFERENCE MEANS (v24.25) ─────────────────────────────────────────────────────────────
//
// The analysis under the strip: cover against the service, the hard limits and the fatigue factors,
// for both designs. The arithmetic is pinned in link-designer-compare-analysis.test.mjs; these pin that the
// COMPARE VIEW actually renders it — the wiring the plan's "deferred, not rejected" entry asked for.
// Real designs, so the rows asserted are ones a designer would read.
// Pinned Turns and Round Times were withdrawn from the proposal folder (owner, 30 Sep 2026), and Fifteen Turns left with
// docs/links-24 (removed 7 Nov 2026); their grids are kept as fixtures under test-fixtures/link-designer-designs/, unchanged,
// because the figures asserted below are theirs. A name not in this map is refused rather than looked for elsewhere.
const FIXTURE = { 'Pinned-Turns-PT-24-P34.json': 'pinned-turns-PT-24-P34.json', 'Round-Times-P2-24-N13.json': 'round-times-P2-24-N13.json',
    'Fifteen-Turns-FT-24-EXT.json': 'fifteen-turns-FT-24-EXT.json' };
const proposal = (/** @type {string} */ f) => {
    const file = /** @type {Record<string, string>} */ (FIXTURE)[f];
    if (!file) throw new Error(`link-designer-compare.test: no fixture for ${f} — add it to test-fixtures/link-designer-designs/ and to FIXTURE`);
    return JSON.parse(readFileSync(new URL(`./test-fixtures/link-designer-designs/${file}`, REPO_ROOT_URL), 'utf8')).patterns;
};

/** Compare two real proposals, and return the analysis HTML. */
function analysisOf(/** @type {any} */ pa, /** @type {any} */ pb, /** @type {any} */ extraB = {}) {
    resetDom();
    const designs = [{ id: 'a', name: 'A', patterns: pa }, { id: 'b', name: 'B', patterns: pb, ...extraB }];
    const c = initLinksCompare(makeDeps({ getDesigns: () => designs, getDesign: () => designs[0] }).deps);
    c.toggleCompareMode();
    return els.compareAnalysis.innerHTML;
}

test('analysis: the three questions a comparison is for are all answered', () => {
    const html = analysisOf(proposal('Pinned-Turns-PT-24-P34.json'), proposal('Fifteen-Turns-FT-24-EXT.json'));
    for (const h of ['Against the service', 'Company limits', 'Fatigue factors']) assert.match(html, new RegExp(h));
    assert.match(html, /Hours with trains and nobody on/);
    assert.match(html, /Fewest on duty at the busiest hour — Mon–Fri 17:00/);
    assert.match(html, /Fewest on: this design /, 'and it names the day that is fewest');
});

test('analysis: the limit heading is DERIVED from the policy switch, never typed (v20.08)', () => {
    const html = analysisOf(proposal('Pinned-Turns-PT-24-P34.json'), proposal('Fifteen-Turns-FT-24-EXT.json'));
    assert.ok(html.includes(LIMIT_CLAIM), 'the same claim the Design checks card states');
    assert.doesNotMatch(html, /Hard limits/, 'v24.25 typed a stronger heading than the evidence carries');
});

test('analysis: a to-confirm factor says so, and each moved factor states its threshold', () => {
    const html = analysisOf(proposal('Pinned-Turns-PT-24-P34.json'), proposal('Fifteen-Turns-FT-24-EXT.json'));
    assert.match(html, /definition to confirm/);
    assert.match(html, /FF11[\s\S]*?threshold 13/);
});

test('analysis: a factor whose finding changes is shown with BOTH readings', () => {
    const html = analysisOf(proposal('Pinned-Turns-PT-24-P34.json'), proposal('Fifteen-Turns-FT-24-EXT.json'));
    // These fixtures are 24-line proposals read at the page's own line count (26 since v24.47): the
    // two empty lines at the end break runs, so the figures moved (11 → 8) and the behaviour did not.
    // v25.03 added one to each (8 → 9, 14 → 15): a cover week's Sunday is now overtime on top of its
    // four, so a run entering one takes five days of it (`spareDrawsOnFour`).
    assert.match(html, /FF11[\s\S]*?clear \(9\) → present \(15\)/, 'FF11 moves from clear to present');
    // 1, not 0, since 17 Nov 2026: the 55-hour row takes a cover week at its worst, and Pinned Turns's
    // comes to 59.9 hours that way — present on both sides, so it is named, not moved.
    assert.match(html, /Factors present[\s\S]*?1 → 7/);
    assert.match(html, /Present in both: MRSF More than 55 hours worked in any 7-day period/);
});

test('analysis: a factor present in both designs is NAMED, not folded into a count', () => {
    const ft = proposal('Fifteen-Turns-FT-24-EXT.json');
    const html = analysisOf(ft, ft);
    assert.match(html, /Present in both: /);
    assert.match(html, /FF11 More than 13 consecutive shifts/);
    assert.match(html, /No factor changes its finding between the two designs/);
    // …and a factor still to confirm keeps that caveat in the list (48-hour review).
    const both = html.slice(html.indexOf('Present in both: '));
    assert.match(both.slice(0, both.indexOf('</p>')), /\(definition to confirm\)/);
});

test('analysis: unchanged rows still render, muted — "the same" is not "not measured"', () => {
    const pt = proposal('Pinned-Turns-PT-24-P34.json');
    const html = analysisOf(pt, pt);
    assert.match(html, /compare-sum-val--same[^>]*>0 → 0</, 'a zero-to-zero row is still drawn');
    assert.match(html, /read the same in both/);
});

test('analysis: two designs staffed over different hours are called out as not like for like', () => {
    const pt = proposal('Pinned-Turns-PT-24-P34.json');
    const narrow = { monSat: { start: '06:20', end: '23:55' }, sun: { start: '07:15', end: '21:00' } };
    assert.match(analysisOf(pt, pt, { window: narrow }), /staffed over different hours/);
    assert.doesNotMatch(analysisOf(pt, pt), /staffed over different hours/);
});

test('analysis: the hours with trains and nobody on are said for the design that has them, named as this one or the compared one', () => {
    // Earlies to 14:20 and lates from 15:25 on every line: hours 14 and 15 have trains and nobody on, all seven days
    // (the arithmetic is link-designer-compare-analysis.test.mjs's). The row gave "0 → 14" and no test read WHICH hours, or
    // whose: dropping "This design: …" from under it passed every lane (gap check, 22 Dec 2026).
    /** @type {Record<string, any>} */ const gap = {};
    for (let i = 1; i <= ROTATING_LINES; i++) {
        const t = i <= ROTATING_LINES / 2 ? '06:20-14:20' : '15:25-23:55';
        gap[String(i)] = { sun: t, mon: t, tue: t, wed: t, thu: t, fri: t, sat: t };
    }
    const pt = proposal('Pinned-Turns-PT-24-P34.json');
    const HOURS = 'Sun 14:00, Sun 15:00, Mon 14:00, Mon 15:00, +10 more';
    const where = (/** @type {string} */ html) => [...html.matchAll(/<span class="compare-an-where">((?:This|Compared) design: [^<]*)<\/span>/g)].map(m => m[1]);
    const theirs = analysisOf(pt, gap);
    assert.match(theirs, /Hours with trains and nobody on<\/span><span class="compare-sum-val">0 → 14</, 'premise: the open design has none, the compared one 14');
    assert.deepEqual(where(theirs), [`Compared design: ${HOURS}`]);
    assert.deepEqual(where(analysisOf(gap, pt)), [`This design: ${HOURS}`]);
    assert.deepEqual(where(analysisOf(gap, gap)), [`This design: ${HOURS}`, `Compared design: ${HOURS}`]);
    assert.deepEqual(where(analysisOf(pt, pt)), [], 'and neither is named where neither has such an hour');
});

test('analysis: a design with a cover week says how its days were counted, and two with none say nothing of it', () => {
    // The caveat the Design checks card carries, in brief. No lane read it here: put out as the word "false" in its place,
    // the comparison passed every test (gap check, 22 Dec 2026).
    const NOTE = '<p class="compare-an-note">A cover week carries no times: the runs count its days at their worst, the 55-hour figure '
        + 'counts each as a quarter of the contracted week (8h 45m), and a count of long duties is a floor.</p>';
    const pt = proposal('Pinned-Turns-PT-24-P34.json');
    assert.ok(Object.values(pt).some((/** @type {any} */ row) => Object.values(row).includes('SPARE')), 'premise: Pinned Turns has a cover week');
    const withCover = analysisOf(pt, pt);
    assert.ok(withCover.includes(NOTE), 'the note, in full');
    assert.ok(withCover.endsWith(`${NOTE}</div>`), 'and it closes the fatigue factors, with nothing after it');
    /** @type {Record<string, any>} */ const timed = {};
    for (let i = 1; i <= ROTATING_LINES; i++) timed[String(i)] = { sun: 'RD', mon: '06:20-14:20', tue: '06:20-14:20', wed: '06:20-14:20', thu: '06:20-14:20', fri: '06:20-14:20', sat: 'RD' };
    const none = analysisOf(timed, timed);
    assert.doesNotMatch(none, /A cover week carries no times/);
    assert.match(none, /read the same in both\.<\/p><\/div>$/, 'the fatigue factors end at their count');
});

test('analysis: the section is NOT a live region — it is long, and the strip above already is one', () => {
    const html = readFileSync(new URL('./link-designer.html', REPO_ROOT_URL), 'utf8');
    const tag = html.match(/<section id="compareAnalysis"[^>]*>/)?.[0] ?? '';
    assert.ok(tag, 'the section exists in the page');
    assert.doesNotMatch(tag, /role="status"|aria-live/);
});

test('analysis: a figure that moved without changing the finding is behind its own disclosure', () => {
    const html = analysisOf(proposal('Pinned-Turns-PT-24-P34.json'), proposal('Round-Times-P2-24-N13.json'));
    assert.match(html, /<details class="compare-an-more"><summary>\d+ more moved a figure without changing the finding/);
    assert.match(html, /FF11[\s\S]*?clear \(9\) → clear \(10\)/);   // 24-line fixtures at 26 lines, and v25.03 — see above
});

test('the strip says which side is which: the open design → the compared one', () => {
    resetDom();
    const c = initLinksCompare(makeDeps().deps);
    c.toggleCompareMode(); c.selectCompareDesign('b'); c.renderCompare();
    assert.match(els.compareSummary.innerHTML, /<p class="compare-an-note compare-sum-key">A → B<\/p><ul class="compare-sum-list">/);
});
