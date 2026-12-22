// @ts-check
// @lane hygiene
/**
 * link-designer-print.test.mjs — preparing the Link Designer for paper, and putting it back (link-designer-print.js).
 * Run: node scripts/run-tests.mjs test/link-designer-print.test.mjs   (part of `npm run test:hygiene`)
 *
 * A fake window and document that record their listeners, so a test can send exactly the events an
 * engine sends — or, on iOS AirPrint, does not.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createPrintPrep } from '../link-designer-print.js';

function makePage({ closed = 3, open = 1 } = {}) {
    /** @type {Record<string, Function[]>} */ const docOn = {};
    // The window's listeners are kept AS A BROWSER KEEPS THEM: one per function and phase, and taken down only by a
    // removal that names the same phase. Kept by function alone, a removal in the wrong phase — which takes nothing
    // down in a browser — read as "nothing left listening" (gap check, 22 Dec 2026).
    /** @type {Record<string, Array<{ f: Function, capture: boolean }>>} */ const winOn = {};
    const phase = (/** @type {any} */ o) => (typeof o === 'boolean' ? o : !!o?.capture);
    const details = [...Array(closed).fill(false), ...Array(open).fill(true)].map(o => ({ open: o }));
    let printMedia = false;
    const win = /** @type {any} */ ({
        scrollY: 0,
        matchMedia: () => ({ matches: printMedia }),
        addEventListener: (/** @type {string} */ t, /** @type {Function} */ f, /** @type {any} */ o) => {
            const capture = phase(o);
            if (!(winOn[t] ??= []).some(x => x.f === f && x.capture === capture)) winOn[t].push({ f, capture });
        },
        removeEventListener: (/** @type {string} */ t, /** @type {Function} */ f, /** @type {any} */ o) => {
            winOn[t] = (winOn[t] ?? []).filter(x => !(x.f === f && x.capture === phase(o)));
        },
    });
    const doc = /** @type {any} */ ({
        visibilityState: 'visible',
        querySelectorAll: (/** @type {string} */ sel) => { assert.equal(sel, 'details:not([open])'); return details.filter(d => !d.open); },
        addEventListener: (/** @type {string} */ t, /** @type {Function} */ f) => { (docOn[t] ??= []).push(f); },
    });
    let stamps = 0;
    const prep = createPrintPrep({ stamp: () => { stamps++; }, win, doc });
    return {
        prep, details, win,
        stamps: () => stamps,
        /** @param {string} type @param {any} [ev] */
        fire: (type, ev = {}) => { for (const { f } of [...(winOn[type] ?? [])]) f({ type, ...ev }); },
        /** @param {string} type */
        fireDoc: (type) => { for (const f of [...(docOn[type] ?? [])]) f({ type }); },
        listening: (/** @type {string} */ type) => (winOn[type] ?? []).length,
        /** The phase each listener of `type` was added in: true is the capture phase. */
        phases: (/** @type {string} */ type) => (winOn[type] ?? []).map(x => x.capture),
        setPrintMedia: (/** @type {boolean} */ v) => { printMedia = v; },
    };
}
const allOpen = (/** @type {any[]} */ ds) => ds.every(d => d.open);

describe('a print opens every disclosure, and puts back only what it opened', () => {
    test('beforeprint opens them; afterprint closes the ones it opened, and leaves the open one open', () => {
        const p = makePage();
        p.fire('beforeprint');
        assert.ok(allOpen(p.details));
        p.fire('afterprint');
        assert.deepEqual(p.details.map(d => d.open), [false, false, false, true]);
    });
    test('preparing twice takes one snapshot (rule 3) — and stamps both times (rule 2)', () => {
        const p = makePage();
        p.prep.prepare(); p.fire('beforeprint');
        assert.equal(p.stamps(), 2);
        p.fire('afterprint');
        assert.deepEqual(p.details.map(d => d.open), [false, false, false, true], 'a second snapshot would have recorded every one as open');
    });
    test('becoming visible again restores, for the engine that sends no afterprint', () => {
        const p = makePage();
        p.prep.prepare();
        p.fireDoc('visibilitychange');
        assert.equal(p.prep.isPrepared(), false);
    });
});

describe('a print is over when the reader is back (rule 4)', () => {
    for (const type of ['pointerdown', 'keydown']) {
        test(`a ${type} after a prepare ends it, and the net comes down`, () => {
            const p = makePage();
            p.prep.prepare();
            assert.equal(p.listening(type), 1);
            p.fire(type);
            assert.equal(p.prep.isPrepared(), false);
            assert.deepEqual(p.details.map(d => d.open), [false, false, false, true]);
            assert.equal(p.listening(type), 0, 'nothing left listening');
        });
    }
    test('a scroll ends it only once the page has moved from where the prepare left it, and only on screen', () => {
        const p = makePage();
        p.win.scrollY = 400;
        p.prep.prepare();             // the disclosures opening moved the page to here
        p.win.scrollY = 402;
        p.fire('scroll');
        assert.equal(p.prep.isPrepared(), true, 'the prepare\'s own move, within 2px, is not the reader');
        p.setPrintMedia(true);
        p.win.scrollY = 0;
        p.fire('scroll');
        assert.equal(p.prep.isPrepared(), true, 'laying the page out for paper scrolls without the reader');
        p.setPrintMedia(false);
        p.fire('scroll');
        assert.equal(p.prep.isPrepared(), false);
    });
    test('the net is cast on the way DOWN the page, so a control that keeps its own touches still ends the print', () => {
        // A scroll inside a panel never bubbles to the window, and a control may stop a touch from bubbling: only the
        // capture phase hears every one of them.
        const p = makePage();
        p.prep.prepare();
        for (const t of ['pointerdown', 'keydown', 'scroll']) assert.deepEqual(p.phases(t), [true], t);
    });
    test('a second print is ended by the reader as the first was', () => {
        // iOS sends no afterprint, so the reader's touch is the ONLY end a print there has. Left "armed" after the first
        // print ended, the second cast no net: the page stayed opened out for paper for good (gap check, 22 Dec 2026).
        const p = makePage();
        p.prep.prepare();
        p.fire('pointerdown');
        assert.equal(p.prep.isPrepared(), false, 'premise: the first print ended');
        p.prep.prepare();
        assert.deepEqual(['pointerdown', 'keydown', 'scroll'].map(t => p.listening(t)), [1, 1, 1], 'the net is cast again');
        p.fire('keydown');
        assert.equal(p.prep.isPrepared(), false);
        assert.deepEqual(p.details.map(d => d.open), [false, false, false, true]);
    });
    test('nothing listens before a prepare', () => {
        const p = makePage();
        for (const t of ['pointerdown', 'keydown', 'scroll']) assert.equal(p.listening(t), 0);
    });
});

describe('the Print button starts from the page on screen (rule 1)', () => {
    test('a print still in force from a sheet that never ended is put back, and the new one is stamped afresh', () => {
        const p = makePage();
        p.prep.prepare();                         // AirPrint: no afterprint, no visibility change, no touch yet
        p.details[3].open = false;                // …and the reader closed one meanwhile
        let printed = 0;
        p.prep.printNow(() => { printed++; assert.ok(allOpen(p.details), 'prepared before the print'); });
        assert.equal(printed, 1);
        assert.equal(p.stamps(), 2, 'the "Printed" time is this press\'s');
        p.fire('afterprint');
        assert.deepEqual(p.details.map(d => d.open), [false, false, false, false], 'the second print restores to the page as it was');
    });
});
