// @ts-check
// @lane unit
/**
 * link-designer-grid-wiring.test.mjs — the design grid and the Build the link press driven through the listeners they
 * really wire (link-designer-grid.js, link-designer-build-button.js), on a fake page.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/link-designer-grid-wiring.test.mjs
 *
 * WHAT THIS PINS. Both modules READ the coordinator's working copy and write into it later — the grid when a cell
 * sheet's pick arrives, the press after its question — and the copy can be REPLACED in between (a delete landing
 * opens the next design). Each case here was proved against the real modules before it was fixed (16 Dec 2026):
 *   - a pick in a sheet opened over design A painted design B (grid rule 9);
 *   - a build agreed for "Option A" replaced every line of a colleague's design (build-button rule 1);
 *   - an RD paint over a blank design's missing line changed the content without marking it (grid rule 1);
 *   - a press whose search threw left "Building the link…" on both lines for ever (build-button rule 3).
 * The harnesses RECORD what reaches the coordinator — never `() => {}` — so a payload can be asserted.
 */
import { test, describe, mock } from 'node:test';
import assert from 'node:assert/strict';

// ── A FAKE PAGE: elements on demand, listeners recorded so a test can fire them ──────────────────
/** @type {Record<string, any>} */
let els = {};
const fakeEl = () => {
    /** @type {Record<string, Function[]>} */ const on = {};
    return {
        style: { setProperty() {} }, hidden: false, textContent: '', innerHTML: '', value: '', checked: false, disabled: false,
        className: '', dataset: {},
        classList: { toggle() {}, remove() {}, add() {}, contains: () => false },
        addEventListener: (/** @type {string} */ t, /** @type {Function} */ f) => { (on[t] ??= []).push(f); },
        fire: (/** @type {string} */ t, /** @type {any} */ e) => Promise.all((on[t] ?? []).map(f => f(e))),
        querySelector: () => null, querySelectorAll: () => [], insertAdjacentHTML() {}, setAttribute() {},
        contains: () => false, getBoundingClientRect: () => ({ top: 0, height: 0 }),
    };
};
/** @type {any} */ (globalThis).document = {
    getElementById: (/** @type {string} */ id) => (els[id] ??= fakeEl()),
    querySelector: () => null, querySelectorAll: () => [], addEventListener() {},
    createElement: () => ({ innerHTML: '' }), body: fakeEl(), activeElement: null,
};
/** @type {any} */ (globalThis).requestAnimationFrame = (/** @type {Function} */ f) => setTimeout(f, 0);
/** @type {any} */ (globalThis).window ??= { addEventListener: () => {}, scrollBy: () => {} };

// ── MOCKS: the app's own sheet (to hold its onPick) and the question (to swap the design under it) ──
/** @type {any} */ let sheet = null;
/** Runs while the question is up; answers it. @type {() => boolean} */ let duringQuestion = () => true;
mock.module('../select-sheet.js', { namedExports: { openOptionSheet: (/** @type {any} */ o) => { sheet = o; }, readGroups: () => [] } });
mock.module('../overlay.js', { namedExports: { createLightbox: () => ({}), confirmDialog: async () => duringQuestion() } });

const { createDesignGrid, CHANGED_UNDER_SHEET, GRID_HINTS } = await import('../link-designer-grid.js');
const { initBuildButton, CHANGED_UNDER_QUESTION, BUILD_THREW } = await import('../link-designer-build-button.js');
const { buildDefaultTargets } = await import('../link-designer-default-targets.js');
const { ROTATING_LINES } = await import('../link-designer-design.js');

const RD_ROW = { sun: 'RD', mon: 'RD', tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' };

/**
 * Wire a grid over a design the test can swap. @param {any} first
 * @param {{ armed?: string|null, custom?: () => Promise<string|null>, comparing?: boolean }} [o]
 */
function wireGrid(first, { armed = null, custom = async () => null, comparing = false } = {}) {
    els = {}; sheet = null;
    const page = { open: first, dirtied: /** @type {string[]} */ ([]), said: /** @type {string[]} */ ([]) };
    const grid = createDesignGrid({
        getDesign: () => page.open, markEdited: () => page.dirtied.push(page.open?.name), describeEmpty: () => ({ title: '', msg: '', offers: false, retry: false }),
        isComparing: () => comparing, brushBar: { armed: () => armed, render() {}, renderIfChanged() {} },
        askCustomShift: custom, customPrompt: '', shiftOptions: () => '',
        renderCoverageCard() {}, renderDesignChecks() {}, renderSummary() {}, openGenerator() {},
        say: msg => page.said.push(msg),
    });
    /** Press line `pos`, `day`, as a mouse click does. @param {string} pos @param {string} day */
    const press = (pos, day) => {
        const cell = { dataset: { pos, day }, setAttribute() {}, closest() { return cell; } };
        return els.linksGridBodyRows.fire('click', { target: cell, detail: 1 });
    };
    return { page, grid, press };
}

describe('a cell sheet picks only into the design it was opened over (grid rule 9)', () => {
    test('a design swapped under the sheet is left alone, and the refusal is said', async () => {
        const A = { name: 'A', patterns: { 3: { ...RD_ROW } } };
        const B = { name: 'B', patterns: { 3: { ...RD_ROW, mon: '14:00-22:30' } } };
        const { page, press } = wireGrid(A);
        await press('3', 'mon');
        assert.equal(sheet?.title, 'Line 3 · Mon', 'premise: the sheet opened over A');
        page.open = B;
        await sheet.onPick('06:20-14:20');
        assert.equal(B.patterns[3].mon, '14:00-22:30', 'B was painted at A\'s line and day');
        assert.equal(A.patterns[3].mon, 'RD');
        assert.deepEqual(page.dirtied, []);
        assert.deepEqual(page.said, [CHANGED_UNDER_SHEET]);
    });

    test('…and so is one swapped while its Custom… question is up', async () => {
        const A = { name: 'A', patterns: { 3: { ...RD_ROW } } };
        const B = { name: 'B', patterns: { 3: { ...RD_ROW } } };
        /** @type {any} */ let ctx = null;
        ctx = wireGrid(A, { custom: async () => { ctx.page.open = B; return '07:15-15:15'; } });
        await ctx.press('3', 'mon');
        await sheet.onPick('__custom__');
        assert.equal(B.patterns[3].mon, 'RD');
        assert.deepEqual(ctx.page.dirtied, []);
        assert.deepEqual(ctx.page.said, [CHANGED_UNDER_SHEET]);
    });

    test('the same design, edited meanwhile, still takes the pick', async () => {
        const A = { name: 'A', patterns: { 3: { ...RD_ROW } } };
        const { page, press } = wireGrid(A);
        await press('3', 'mon');
        A.patterns[3].tue = '06:20-14:20';   // a paint mutates in place: the same design
        await sheet.onPick('06:20-14:20');
        assert.equal(A.patterns[3].mon, '06:20-14:20');
        assert.deepEqual(page.dirtied, ['A']);
        assert.deepEqual(page.said, []);
    });
});

describe('the value a cell already SHOWS is not a change (grid rule 1)', () => {
    test('an RD paint on a blank design\'s missing line changes nothing and marks nothing', async () => {
        const blank = { name: 'New', patterns: {} };   // what New blank design opens
        const { page, press } = wireGrid(blank, { armed: 'RD' });
        await press('3', 'mon');
        assert.deepEqual(blank.patterns, {}, 'the content changed with nothing marked — a save landing then left it dirty');
        assert.deepEqual(page.dirtied, []);
    });

    test('a real paint on a missing line makes the row and marks it', async () => {
        const blank = { name: 'New', patterns: {} };
        const { page, press } = wireGrid(blank, { armed: '06:20-14:20' });
        await press('3', 'mon');
        assert.deepEqual(blank.patterns, { 3: { ...RD_ROW, mon: '06:20-14:20' } });
        assert.deepEqual(page.dirtied, ['New']);
    });
});

describe('the hint never describes a grid that is not on screen (grid rule 5)', () => {
    test('editing, comparing, and no design each have their own words', () => {
        const d = { name: 'A', patterns: {} };
        wireGrid(d).grid.render();
        assert.equal(els.linksGridHint.textContent, GRID_HINTS.design);
        wireGrid(d, { comparing: true }).grid.render();
        assert.equal(els.linksGridHint.textContent, GRID_HINTS.compare);
        assert.doesNotMatch(GRID_HINTS.compare, /Paint bar|Choose any shift cell/, 'the compare hint names no editing control');
        wireGrid(null).grid.render();
        assert.equal(els.linksGridHint.textContent, GRID_HINTS.none);
    });
});

describe('the over-length notice counts the SURPLUS lines (grid rule 6)', () => {
    test('a design missing early lines but holding a later one still says so', () => {
        const patterns = /** @type {Record<string, any>} */ ({});
        for (let i = 1; i <= ROTATING_LINES - 6; i++) patterns[i] = { ...RD_ROW };
        patterns[ROTATING_LINES + 2] = { ...RD_ROW };
        wireGrid({ name: 'Old', patterns }).grid.render();
        assert.equal(els.linksOverLengthNotice.hidden, false, 'fewer keys than the rotation hid a stored surplus');
        assert.match(els.linksOverLengthNotice.textContent, new RegExp(`up to ${ROTATING_LINES + 2}`));
    });

    test('a design within the rotation shows none', () => {
        wireGrid({ name: 'A', patterns: { 1: { ...RD_ROW } } }).grid.render();
        assert.equal(els.linksOverLengthNotice.hidden, true);
    });
});

// ── BUILD THE LINK ────────────────────────────────────────────────────────────────────────────────

/** Wire the press over a design the test can swap. @param {any} first @param {{ applyThrows?: boolean, proposalId?: string|null }} [o] */
function wirePress(first, { applyThrows = false, proposalId = null } = {}) {
    els = {};
    const page = { open: first, act: 1, applied: /** @type {any[]} */ ([]), status: /** @type {string[]} */ ([]) };
    const table = buildDefaultTargets();
    initBuildButton({
        targets: { getTable: () => table, totals: () => ({ weekday: 0, sat: 0, sun: 0 }) },
        isLoading: () => false, loadFailed: () => false,
        getDesign: () => page.open, getProposalId: () => proposalId, isDirty: () => false,
        getActivation: () => page.act,
        actionStatus: (/** @type {string} */ m) => page.status.push(m),
        applyBuilt: (/** @type {any} */ p, /** @type {boolean} */ asNew) => {
            if (applyThrows) throw new Error('boom');
            page.applied.push({ onto: page.open?.name, asNew, lines: Object.keys(p).length });
        },
    });
    return { page, press: () => els.genApplyBtn.fire('click') };
}

describe('the Build press builds onto the design its question named (build-button rule 1)', () => {
    test('a design opened under the question gets nothing, and the refusal is said', async () => {
        const { page, press } = wirePress({ name: 'Option A', patterns: {} });
        duringQuestion = () => { page.open = { name: 'Colleague’s design', patterns: {} }; page.act++; return true; };
        await press();
        assert.deepEqual(page.applied, [], 'every line of the colleague\'s design was replaced');
        assert.equal(els.genError.textContent, CHANGED_UNDER_QUESTION);
        assert.deepEqual(page.status, [], 'nothing says "Building the link…"');
    });

    test('the same design builds', async () => {
        const { page, press } = wirePress({ name: 'Option A', patterns: {} });
        duringQuestion = () => true;
        await press();
        assert.deepEqual(page.applied, [{ onto: 'Option A', asNew: false, lines: ROTATING_LINES }]);
        assert.equal(els.genError.textContent, '');
    });

    test('a build over a shortlisted proposal opens a NEW design, and so does one with nothing open', async () => {
        // "A proposal is not yours to overwrite: `_asNew` makes a NEW unsaved design" (the press). Only the saved design's
        // `asNew: false` was read: built over the proposal's own copy, or onto no design at all, the press passed every
        // Node test, and the browser's run nightly (gap check, 22 Dec 2026).
        duringQuestion = () => true;
        const proposal = wirePress({ name: 'Balanced V6', patterns: {} }, { proposalId: 'proposal-v6' });
        await proposal.press();
        assert.deepEqual(proposal.page.applied, [{ onto: 'Balanced V6', asNew: true, lines: ROTATING_LINES }]);
        const empty = wirePress(null);
        await empty.press();
        assert.deepEqual(empty.page.applied, [{ onto: undefined, asNew: true, lines: ROTATING_LINES }]);
    });
});

describe('a press whose build throws says so (build-button rule 3)', () => {
    test('the "Building the link…" lines are cleared and the failure is said', async () => {
        const { page, press } = wirePress({ name: 'Option A', patterns: {} }, { applyThrows: true });
        duringQuestion = () => true;
        const quiet = mock.method(console, 'error', () => {});
        try { await press(); } finally { quiet.mock.restore(); }
        assert.equal(els.genError.textContent, BUILD_THREW);
        assert.equal(els.genStatus.hidden, true);
        assert.equal(els.genStatus.textContent, '');
        assert.deepEqual(page.status, ['Building the link…', ''], 'said, then cleared');
    });
});
