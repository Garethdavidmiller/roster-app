// @ts-check
// @lane hygiene
/**
 * link-designer-build-button.test.mjs — the figure the Build press reads from a line-order number box
 * (`boxFigure`, link-designer-build-button.js rule 4). Run: node scripts/run-tests.mjs
 * test/link-designer-build-button.test.mjs   (part of `npm run test:hygiene`)
 *
 * The press itself — the question, the held button, the scroll anchor, the box written back — is
 * driven end to end in e2e/link-designer.spec.js ("Long weekends — at least 0" is a real answer). What is
 * pinned here is the reading: `parseInt(…) || 4` once read a typed 0 as the default 4 — and the press's first
 * refusals (rule 1), through the listener `initBuildButton` wires, against a fake page.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

// overlay.js (imported for the press's question) listens on `window` as it loads.
/** @type {any} */ (globalThis).window ??= { addEventListener: () => {} };
const { boxFigure, STILL_LOADING } = await import('../link-designer-build-button.js');

describe('a box\'s own figure, never a falsy one swapped for the default (rule 4)', () => {
    test('0 is a real answer', () => {
        assert.equal(boxFigure('0', 4), 0);
    });

    test('only a box holding no number falls back to the default', () => {
        for (const empty of ['', '  ', 'abc', '—']) assert.equal(boxFigure(empty, 4), 4, JSON.stringify(empty));
    });

    test('a figure under the minimum is raised to it, and a figure over it is kept', () => {
        assert.equal(boxFigure('0', 6, 1), 1);
        assert.equal(boxFigure('-3', 6, 1), 1);
        assert.equal(boxFigure('9', 6, 1), 9);
    });

    test('a box is read as a whole number (parseInt), its leading figure only', () => {
        assert.equal(boxFigure('3.9', 4), 3);
        assert.equal(boxFigure('5 lines', 4), 5);
    });
});

test('the loading answer says to wait, and what for', () => {
    assert.match(STILL_LOADING, /still loading/);
    assert.match(STILL_LOADING, /build the link once they are in/);
});

// ── THE PRESS, AFTER A FAILED LOAD ──────────────────────────────────────────────────────────────
// Driven through the listener `initBuildButton` really wires. After the designs' read FAILED, a link built opened as
// a design: the grid card's Try again went with the empty card, and its first save was named against no list.
const { initBuildButton } = await import('../link-designer-build-button.js');
const { LOAD_FAILED_NO_MAKE } = await import('../link-designer-action-words.js');

describe('the press refuses while the designs\' last read FAILED (rule 1)', () => {
    /** A fake page holding only what the press touches first; returns the wired click and what it reached. */
    function wire(/** @type {{ loading?: boolean, failed?: boolean }} */ { loading = false, failed = false }) {
        /** @type {Record<string, any>} */ const els = {};
        const node = (/** @type {string} */ id) => (els[id] ??= {
            id, textContent: '', hidden: true, disabled: false, /** @type {Function|null} */ _click: null,
            addEventListener(/** @type {string} */ t, /** @type {Function} */ fn) { if (t === 'click') this._click = fn; },
        });
        /** @type {any} */ (globalThis).document = { getElementById: node };
        const reached = { table: 0, built: 0 };
        initBuildButton({
            targets: { getTable: () => { reached.table++; return { slots: [], spareLines: 0 }; }, totals: () => ({}) },
            isLoading: () => loading, loadFailed: () => failed,
            getDesign: () => null, getProposalId: () => null, isDirty: () => false, getActivation: () => 0,
            actionStatus: () => {}, applyBuilt: () => { reached.built++; },
        });
        return { press: () => els.genApplyBtn._click(), err: () => els.genError.textContent, reached };
    }

    test('after a failed read it says so, names Try again, and reads no table', async () => {
        const w = wire({ failed: true });
        await w.press();
        assert.equal(w.err(), LOAD_FAILED_NO_MAKE);
        assert.match(w.err(), /Try again/);
        assert.equal(w.reached.table, 0, 'nothing was read, so nothing can be built');
    });

    test('loading still answers first, and a read that worked goes on to the table', async () => {
        const loading = wire({ loading: true, failed: true });
        await loading.press();
        assert.equal(loading.err(), STILL_LOADING);
        const ok = wire({});
        await ok.press();
        assert.equal(ok.reached.table, 1, 'premise: with the list in, the press reads the table');
        assert.equal(ok.err(), 'Add at least one shift row first.');
    });
});
