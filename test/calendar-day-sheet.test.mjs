// @ts-check
// @lane unit
/**
 * calendar-day-sheet.test.mjs — the Calendar's phone sheets (the day and leave panels): when a drag closes one, how
 * far the page rises to keep the tapped day above it, the handle's wiring through a recording stand-in for the DOM,
 * and that every sheet the markup declares is shaped, has its handle and is wired.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/calendar-day-sheet.test.mjs
 *
 * The geometry a browser draws (the sheet on the bottom edge, the day above it, Back after a drag) is
 * e2e/calendar-day-detail.spec.js's; this file pins the decisions, which a browser test reaches only at the
 * few drags it can make.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dragOutcome, liftFor, wireSheetDrag, liftDayAboveSheet, SHEET_CLOSE_FRACTION, SHEET_GAP_PX } from '../calendar-day-sheet.js';

describe('dragOutcome — a released drag closes the sheet or snaps it back', () => {
    test('past a quarter of the sheet closes it, at any speed', () => {
        assert.equal(dragOutcome({ dy: 100, height: 400, velocity: 0 }), 'close');
        assert.equal(dragOutcome({ dy: 160, height: 400, velocity: 0 }), 'close');
    });
    test('short of a quarter, slowly, snaps back', () => {
        assert.equal(dragOutcome({ dy: 99, height: 400, velocity: 0.1 }), 'snap');
        assert.equal(dragOutcome({ dy: 40, height: 400, velocity: 0 }), 'snap');
    });
    test('a fast downward flick closes it however short — but a tap’s jitter is no flick', () => {
        assert.equal(dragOutcome({ dy: 30, height: 400, velocity: 0.8 }), 'close');
        assert.equal(dragOutcome({ dy: 5, height: 400, velocity: 3 }), 'snap');
    });
    test('no travel, or an upward one, never closes', () => {
        assert.equal(dragOutcome({ dy: 0, height: 400, velocity: 2 }), 'snap');
        assert.equal(dragOutcome({ dy: -200, height: 400, velocity: -2 }), 'snap');
        assert.equal(dragOutcome({ dy: 50, height: 0, velocity: 0 }), 'snap', 'an unmeasured sheet is no reason to close');
    });
    test('the threshold is the quarter the owner was shown', () => assert.equal(SHEET_CLOSE_FRACTION, 0.25));
});

describe('liftFor — how far the page rises so the tapped day clears the sheet', () => {
    // Measured on a 375×812 phone: a last-row day at 703–792, under a 246px sheet.
    test('a day under the sheet rises until it clears the sheet’s top edge by the gap', () => {
        const by = liftFor({ cellTop: 703, cellBottom: 792, viewportH: 812, sheetH: 246 });
        assert.equal(792 - by, 812 - 246 - SHEET_GAP_PX);
    });
    test('a day already clear of the sheet does not move the page', () => {
        assert.equal(liftFor({ cellTop: 340, cellBottom: 430, viewportH: 812, sheetH: 246 }), 0);
        assert.equal(liftFor({ cellTop: 464, cellBottom: 554, viewportH: 812, sheetH: 246 }), 0, 'exactly clear');
    });
    test('a sheet too tall to clear stops the day’s top at the screen’s edge, never above it', () => {
        const by = liftFor({ cellTop: 300, cellBottom: 390, viewportH: 600, sheetH: 500 });
        assert.equal(300 - by, SHEET_GAP_PX);
    });
    test('a day already at the top lifts nothing', () => {
        assert.equal(liftFor({ cellTop: 5, cellBottom: 95, viewportH: 400, sheetH: 380 }), 0);
    });
});

/** A recording stand-in for the handle and the panel: listeners kept, so a test can play a gesture. */
function fakes({ sheet = true, height = 400 } = {}) {
    /** @type {Record<string, Function[]>} */ const on = {};
    const classes = new Set();
    /** @type {Record<string, string>} */ const props = {};
    const handle = /** @type {any} */ ({
        addEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => { (on[t] ||= []).push(fn); },
        setPointerCapture() {},
    });
    const panel = /** @type {any} */ ({
        offsetHeight: height,
        classList: { add: (/** @type {string} */ c) => classes.add(c), remove: (/** @type {string} */ c) => classes.delete(c) },
        style: { setProperty: (/** @type {string} */ k, /** @type {string} */ v) => { props[k] = v; }, removeProperty: (/** @type {string} */ k) => { delete props[k]; } },
    });
    globalThis.getComputedStyle = /** @type {any} */ (() => ({ getPropertyValue: (/** @type {string} */ k) => (k === '--dd-sheet' && sheet ? ' 1' : '') }));
    /** Every event a handler refused the default of. @type {string[]} */
    const prevented = [];
    const fire = (/** @type {string} */ t, /** @type {any} */ e) => { for (const fn of on[t] || []) fn({ isPrimary: true, pointerId: 1, pointerType: 'touch', button: 0, detail: 1, preventDefault: () => prevented.push(t), ...e }); };
    return { handle, panel, classes, props, fire, prevented };
}
/** Play a drag: down at y=100, moves of `step` px every `ms`, then a release `hold` ms after the last. */
function drag(/** @type {ReturnType<typeof fakes>} */ f, { to, steps = 5, ms = 40, hold = 0 }) {
    let t = 0;
    f.fire('pointerdown', { clientY: 100, timeStamp: t });
    for (let i = 1; i <= steps; i++) { t += ms; f.fire('pointermove', { clientY: 100 + (to * i) / steps, timeStamp: t }); }
    t += hold;
    f.fire('pointerup', { clientY: 100 + to, timeStamp: t });
    f.fire('click', {});
}

describe('wireSheetDrag — the handle', () => {
    test('a drag down past a quarter closes through the lightbox’s own close, once, and leaves nothing behind', () => {
        const f = fakes(); let closes = 0;
        wireSheetDrag({ handle: f.handle, panel: f.panel, close: () => { closes++; } });
        f.fire('pointerdown', { clientY: 100, timeStamp: 0 });
        assert.ok(f.classes.has('is-dragging'), 'the sheet follows the finger with no transition');
        f.fire('pointermove', { clientY: 260, timeStamp: 400 });
        assert.equal(f.props['--dd-drag'], '160px', 'the sheet follows the finger down');
        f.fire('pointerup', { clientY: 260, timeStamp: 900 });
        f.fire('click', {});
        assert.equal(closes, 1, 'closed by the drag — and the click that ends a drag is not a second close');
        assert.ok(!f.classes.has('is-dragging') && !('--dd-drag' in f.props), 'the slide away is the stylesheet’s, from where the finger left it');
    });
    test('a short slow drag snaps back, and its ending click does not close', () => {
        const f = fakes(); let closes = 0;
        wireSheetDrag({ handle: f.handle, panel: f.panel, close: () => { closes++; } });
        drag(f, { to: 40, steps: 5, ms: 60, hold: 200 });
        assert.equal(closes, 0);
        assert.ok(!('--dd-drag' in f.props), 'snapped back');
    });
    test('a short fast flick closes', () => {
        const f = fakes(); let closes = 0;
        wireSheetDrag({ handle: f.handle, panel: f.panel, close: () => { closes++; } });
        drag(f, { to: 60, steps: 3, ms: 10 });
        assert.equal(closes, 1);
    });
    test('a finger held still before letting go is no flick', () => {
        const f = fakes(); let closes = 0;
        wireSheetDrag({ handle: f.handle, panel: f.panel, close: () => { closes++; } });
        drag(f, { to: 60, steps: 3, ms: 10, hold: 300 });
        assert.equal(closes, 0);
    });
    test('upward does nothing', () => {
        const f = fakes(); let closes = 0;
        wireSheetDrag({ handle: f.handle, panel: f.panel, close: () => { closes++; } });
        f.fire('pointerdown', { clientY: 300, timeStamp: 0 });
        f.fire('pointermove', { clientY: 100, timeStamp: 50 });
        assert.equal(f.props['--dd-drag'], '0px');
        f.fire('pointerup', { clientY: 100, timeStamp: 60 });
        assert.equal(closes, 0);
    });
    test('a cancelled gesture snaps back, however far it went', () => {
        const f = fakes(); let closes = 0;
        wireSheetDrag({ handle: f.handle, panel: f.panel, close: () => { closes++; } });
        f.fire('pointerdown', { clientY: 100, timeStamp: 0 });
        f.fire('pointermove', { clientY: 380, timeStamp: 500 });
        f.fire('pointercancel', { clientY: 380, timeStamp: 510 });
        assert.equal(closes, 0);
        assert.ok(!f.classes.has('is-dragging'));
    });
    test('a press takes no focus: the handle is not in the accessibility tree, so focus must not land on it', () => {
        const f = fakes();
        wireSheetDrag({ handle: f.handle, panel: f.panel, close: () => {} });
        f.fire('pointerdown', { clientY: 100, timeStamp: 0 });
        assert.deepEqual(f.prevented, ['pointerdown']);
    });
    test('a tap closes it, and a click with no pointer behind it is never taken for the end of a drag', () => {
        const f = fakes(); let closes = 0;
        wireSheetDrag({ handle: f.handle, panel: f.panel, close: () => { closes++; } });
        f.fire('click', { detail: 1 });
        assert.equal(closes, 1, 'a tap');
        drag(f, { to: 40, steps: 5, ms: 60, hold: 200 });   // snapped back; its click swallowed
        f.fire('click', { detail: 0 });
        assert.equal(closes, 2, 'a click no pointer made is always a press');
    });
    test('a centred panel is not dragged', () => {
        const f = fakes({ sheet: false }); let closes = 0;
        wireSheetDrag({ handle: f.handle, panel: f.panel, close: () => { closes++; } });
        f.fire('pointerdown', { clientY: 100, timeStamp: 0 });
        f.fire('pointermove', { clientY: 400, timeStamp: 500 });
        f.fire('pointerup', { clientY: 400, timeStamp: 600 });
        assert.equal(closes, 0);
        assert.ok(!('--dd-drag' in f.props));
    });
});

// ONE DRAG, TWO SHEETS (owner, 29 Nov 2026: the leave panel joined the day panel). Each call keeps its own gesture, so
// with both panels wired a drag on one never moves, measures or closes the other — the module's "one call a panel".
describe('wireSheetDrag — two sheets wired at once', () => {
    test('a drag on one sheet moves and closes that sheet only, measured by its own height', () => {
        const day = fakes({ height: 400 }), leave = fakes({ height: 800 });
        /** @type {string[]} */ const closed = [];
        wireSheetDrag({ handle: day.handle, panel: day.panel, close: () => { closed.push('day'); } });
        wireSheetDrag({ handle: leave.handle, panel: leave.panel, close: () => { closed.push('leave'); } });
        // 150px slowly: past a quarter of the day sheet (100), short of a quarter of the leave sheet (200).
        drag(leave, { to: 150, steps: 5, ms: 60, hold: 200 });
        assert.deepEqual(closed, [], 'the leave sheet closed short of a quarter of ITS height');
        assert.ok(!('--dd-drag' in day.props) && !day.classes.has('is-dragging'), 'the day sheet moved with the other');
        drag(day, { to: 150, steps: 5, ms: 60, hold: 200 });
        assert.deepEqual(closed, ['day']);
        leave.fire('pointerdown', { clientY: 100, timeStamp: 0 });
        day.fire('pointermove', { clientY: 400, timeStamp: 50 });   // the same pointer id, on the other handle
        assert.ok(!('--dd-drag' in day.props), 'a finger down on one sheet dragged the other');
        leave.fire('pointerup', { clientY: 100, timeStamp: 60 });
        assert.deepEqual(closed, ['day']);
    });
});

describe('liftDayAboveSheet — written on every open', () => {
    /** @param {boolean} sheet */
    function page(sheet) {
        /** @type {Record<string, string>} */ const props = { '--dd-lift': '99px' };
        const container = { style: { setProperty: (/** @type {string} */ k, /** @type {string} */ v) => { props[k] = v; }, removeProperty: (/** @type {string} */ k) => { delete props[k]; } } };
        const cell = /** @type {any} */ ({ closest: () => container, getBoundingClientRect: () => ({ top: 703, bottom: 792 }) });
        /** @type {string[]} */ const seen = [];
        const overlay = /** @type {any} */ ({ style: { display: '', visibility: '' } });
        const panel = /** @type {any} */ ({ get offsetHeight() { seen.push(`${overlay.style.display}/${overlay.style.visibility}`); return 246; } });
        globalThis.getComputedStyle = /** @type {any} */ (() => ({ getPropertyValue: () => (sheet ? '1' : '') }));
        globalThis.window = /** @type {any} */ ({ innerHeight: 812 });
        return { props, cell, overlay, panel, seen };
    }
    test('on a sheet: the lift that clears the day, measured with the sheet laid out but unseen, then put back', () => {
        const p = page(true);
        liftDayAboveSheet(p.cell, p.overlay, p.panel);
        assert.equal(p.props['--dd-lift'], `${792 - (812 - 246 - SHEET_GAP_PX)}px`);
        assert.deepEqual(p.seen, ['flex/hidden'], 'measured while laid out and invisible');
        assert.deepEqual([p.overlay.style.display, p.overlay.style.visibility], ['', ''], 'the overlay left as createLightbox expects it');
    });
    test('centred: an earlier lift is taken away', () => {
        const p = page(false);
        liftDayAboveSheet(p.cell, p.overlay, p.panel);
        assert.ok(!('--dd-lift' in p.props));
    });
});

// EVERY SHEET IS WHOLE (29 Nov 2026, the leave panel the second). A sheet is three parts in three files: the overlay's
// `.dd-sheet` (index.html), its panel named in the rule that gives it `--dd-sheet: 1` (index.css), and its handle wired
// to the drag (calendar-al-lightbox.js). Missing the second, it slides up unshaped and `isSheet` says no, so its drag is
// dead; missing the third, the handle is a bar that does nothing. Read from the files, so a third sheet is held too.
describe('every `.dd-sheet` on the Calendar is shaped, has its handle, and is wired', () => {
    const root = new URL('../', import.meta.url);
    const html = readFileSync(new URL('index.html', root), 'utf8');
    const css = readFileSync(new URL('index.css', root), 'utf8');
    const js = readFileSync(new URL('calendar-al-lightbox.js', root), 'utf8');
    const sheets = [...html.matchAll(/<div id="(\w+)" class="lb-overlay dd-sheet"[^>]*>\s*<div id="(\w+)" class="lb-content">([\s\S]*?)<\/div>/g)]
        .map(m => ({ overlay: m[1], panel: m[2], head: m[3] }));
    test('premise: the day and leave panels are the sheets', () => {
        assert.deepEqual(sheets.map(s => s.overlay), ['alLightbox', 'dayDetailLightbox']);
    });
    const shape = /([^{}]+)\{[^{}]*--dd-sheet:\s*1;/.exec(css)?.[1] ?? '';
    for (const s of sheets) {
        test(`${s.overlay}: shaped as a sheet, a pointer-only handle beside its ✕, and the handle wired to the drag`, () => {
            assert.ok(shape.split(',').some(sel => sel.trim() === `.dd-sheet #${s.panel}`), `#${s.panel} is not in the rule that makes a panel a sheet`);
            const grab = /<button id="(\w+)" class="dd-grab" type="button" tabindex="-1" aria-hidden="true"><\/button>/.exec(s.head)?.[1];
            assert.ok(grab, `#${s.panel} has no pointer-only handle (aria-hidden, tabindex -1) at its top`);
            assert.match(js, new RegExp(`wireSheetDrag\\(\\{ handle: document\\.getElementById\\('${grab}'\\)`), `#${grab} is never handed to wireSheetDrag`);
        });
    }
});
