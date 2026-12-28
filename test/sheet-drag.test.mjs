// @ts-check
// @lane unit
/**
 * sheet-drag.test.mjs — the app's phone sheets (the Calendar's day, leave and month panels, the dropdown lists and
 * the date picker): when a drag closes one, the handle's wiring through a recording stand-in for the DOM, and that
 * every sheet the app declares — in markup or built by a module — is shaped, has its handle and is wired.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/sheet-drag.test.mjs
 *
 * The geometry a browser draws (the sheet on the bottom edge, focus and Back after a drag) is the e2e specs'
 * (calendar-day-detail, calendar-leave-panel, picker-sheets); this file pins the decisions, which a browser test
 * reaches only at the few drags it can make. The day panel's lift is calendar-day-sheet.test.mjs's.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { sheetFiles } from '../scripts/app-pages.mjs';
import { dragOutcome, wireSheetDrag, isSheet, SHEET_CLOSE_FRACTION } from '../sheet-drag.js';
import { publicNames } from './lib/source-scan.mjs';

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

describe('isSheet — the stylesheet’s answer, never a width', () => {
    test('a panel is a sheet only while the phone query gives it `--lb-sheet: 1`', () => {
        globalThis.getComputedStyle = /** @type {any} */ (() => ({ getPropertyValue: (/** @type {string} */ k) => (k === '--lb-sheet' ? ' 1' : '') }));
        assert.equal(isSheet(/** @type {any} */ ({})), true);
        globalThis.getComputedStyle = /** @type {any} */ (() => ({ getPropertyValue: () => '' }));
        assert.equal(isSheet(/** @type {any} */ ({})), false);
        assert.equal(isSheet(null), false);
    });
});

/** A recording stand-in for the handle and the panel: listeners kept, so a test can play a gesture. */
function fakes({ sheet = true, height = 400 } = {}) {
    /** @type {Record<string, Function[]>} */ const on = {};
    const classes = new Set();
    /** @type {Record<string, string>} */ const props = {};
    /** Every pointer the handle was asked to capture — recorded, where this once discarded it. @type {number[]} */
    const captured = [];
    const handle = /** @type {any} */ ({
        addEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => { (on[t] ||= []).push(fn); },
        setPointerCapture(/** @type {number} */ id) { captured.push(id); },
    });
    const panel = /** @type {any} */ ({
        offsetHeight: height,
        classList: { add: (/** @type {string} */ c) => classes.add(c), remove: (/** @type {string} */ c) => classes.delete(c) },
        style: { setProperty: (/** @type {string} */ k, /** @type {string} */ v) => { props[k] = v; }, removeProperty: (/** @type {string} */ k) => { delete props[k]; } },
    });
    globalThis.getComputedStyle = /** @type {any} */ (() => ({ getPropertyValue: (/** @type {string} */ k) => (k === '--lb-sheet' && sheet ? ' 1' : '') }));
    /** Every event a handler refused the default of. @type {string[]} */
    const prevented = [];
    const fire = (/** @type {string} */ t, /** @type {any} */ e) => { for (const fn of on[t] || []) fn({ isPrimary: true, pointerId: 1, pointerType: 'touch', button: 0, detail: 1, preventDefault: () => prevented.push(t), ...e }); };
    return { handle, panel, classes, props, fire, prevented, captured };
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
        assert.deepEqual(f.captured, [1], 'the handle keeps the pointer, so a finger that slides off it still drags');
        f.fire('pointermove', { clientY: 260, timeStamp: 400 });
        assert.equal(f.props['--sheet-drag'], '160px', 'the sheet follows the finger down');
        f.fire('pointerup', { clientY: 260, timeStamp: 900 });
        f.fire('click', {});
        assert.equal(closes, 1, 'closed by the drag — and the click that ends a drag is not a second close');
        assert.ok(!f.classes.has('is-dragging') && !('--sheet-drag' in f.props), 'the slide away is the stylesheet’s, from where the finger left it');
    });
    test('a short slow drag snaps back, and its ending click does not close', () => {
        const f = fakes(); let closes = 0;
        wireSheetDrag({ handle: f.handle, panel: f.panel, close: () => { closes++; } });
        drag(f, { to: 40, steps: 5, ms: 60, hold: 200 });
        assert.equal(closes, 0);
        assert.ok(!('--sheet-drag' in f.props), 'snapped back');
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
        // The speed is the last tenth of a second's, the release included: 60px in 30ms and then still for 85ms
        // is 0.52px/ms over the whole gesture — a flick — and 0.21 over the tenth of a second before the finger left.
        drag(f, { to: 60, steps: 3, ms: 10, hold: 85 });
        assert.equal(closes, 0, 'still for most of the last tenth of a second');
    });
    test('upward does nothing', () => {
        const f = fakes(); let closes = 0;
        wireSheetDrag({ handle: f.handle, panel: f.panel, close: () => { closes++; } });
        f.fire('pointerdown', { clientY: 300, timeStamp: 0 });
        f.fire('pointermove', { clientY: 100, timeStamp: 50 });
        assert.equal(f.props['--sheet-drag'], '0px');
        f.fire('pointerup', { clientY: 100, timeStamp: 60 });
        assert.equal(closes, 0);
        // …and the click a mouse sends to the captured handle on release is the drag's, not a tap: an
        // upward-only drag closed the sheet on a desktop window under 600px (bug check, 30 Nov 2026).
        f.fire('click', { detail: 1 });
        assert.equal(closes, 0, 'the release\'s click after an upward drag');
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
    test('a second finger, or a mouse button other than the left, starts no drag', () => {
        for (const press of [{ isPrimary: false }, { pointerType: 'mouse', button: 2 }]) {
            const f = fakes(); let closes = 0;
            wireSheetDrag({ handle: f.handle, panel: f.panel, close: () => { closes++; } });
            f.fire('pointerdown', { clientY: 100, timeStamp: 0, ...press });
            f.fire('pointermove', { clientY: 380, timeStamp: 400 });
            f.fire('pointerup', { clientY: 380, timeStamp: 900 });
            assert.ok(!f.classes.has('is-dragging') && !('--sheet-drag' in f.props) && f.captured.length === 0, `${JSON.stringify(press)} dragged the sheet`);
            assert.equal(closes, 0, `${JSON.stringify(press)} closed the sheet`);
        }
    });
    test('losing the pointer ends the drag as a cancel: however far down, the sheet snaps back', () => {
        const f = fakes(); let closes = 0;
        wireSheetDrag({ handle: f.handle, panel: f.panel, close: () => { closes++; } });
        f.fire('pointerdown', { clientY: 100, timeStamp: 0 });
        f.fire('pointermove', { clientY: 380, timeStamp: 500 });
        f.fire('lostpointercapture', { clientY: 380, timeStamp: 510 });
        assert.ok(!f.classes.has('is-dragging') && !('--sheet-drag' in f.props), 'the sheet is left hanging where the finger was');
        assert.equal(closes, 0);
    });
    test('another pointer’s release does not end the drag', () => {
        const f = fakes(); let closes = 0;
        wireSheetDrag({ handle: f.handle, panel: f.panel, close: () => { closes++; } });
        f.fire('pointerdown', { clientY: 100, timeStamp: 0 });
        f.fire('pointermove', { clientY: 260, timeStamp: 400 });
        f.fire('pointerup', { pointerId: 2, clientY: 260, timeStamp: 450 });
        assert.ok(f.classes.has('is-dragging'), 'a second finger lifting ended the first finger’s drag');
        assert.equal(closes, 0);
        f.fire('pointerup', { clientY: 260, timeStamp: 900 });
        assert.equal(closes, 1, 'the dragging finger’s own release decides');
    });
    test('each press starts afresh: a tap after a drag is one close, whatever the drag before it did', () => {
        // After a drag cancelled far down: its travel is not the tap's.
        let f = fakes(), closes = 0;
        wireSheetDrag({ handle: f.handle, panel: f.panel, close: () => { closes++; } });
        f.fire('pointerdown', { clientY: 100, timeStamp: 0 });
        f.fire('pointermove', { clientY: 380, timeStamp: 500 });
        f.fire('pointercancel', { clientY: 380, timeStamp: 510 });
        f.fire('pointerdown', { clientY: 100, timeStamp: 2000 });
        f.fire('pointerup', { clientY: 100, timeStamp: 2050 });
        f.fire('click', { detail: 1 });
        assert.equal(closes, 1, 'a tap after a cancelled drag');
        // After a drag that snapped back and swallowed its click: the tap is a tap.
        f = fakes(); closes = 0;
        wireSheetDrag({ handle: f.handle, panel: f.panel, close: () => { closes++; } });
        drag(f, { to: 40, steps: 5, ms: 60, hold: 200 });
        f.fire('pointerdown', { clientY: 100, timeStamp: 2000 });
        f.fire('pointerup', { clientY: 100, timeStamp: 2050 });
        f.fire('click', { detail: 1 });
        assert.equal(closes, 1, 'a tap after a drag that snapped back');
        // After a drag whose click never came (a finger sends none), with the panel since turned centred: the
        // press that starts no drag still clears what the last one left.
        f = fakes(); closes = 0;
        wireSheetDrag({ handle: f.handle, panel: f.panel, close: () => { closes++; } });
        f.fire('pointerdown', { clientY: 100, timeStamp: 0 });
        f.fire('pointermove', { clientY: 140, timeStamp: 300 });
        f.fire('pointerup', { clientY: 140, timeStamp: 800 });
        globalThis.getComputedStyle = /** @type {any} */ (() => ({ getPropertyValue: () => '' }));
        f.fire('pointerdown', { clientY: 100, timeStamp: 2000 });
        f.fire('click', { detail: 1 });
        assert.equal(closes, 1, 'a click on the handle of a panel no longer a sheet');
    });
    test('a tap that wobbles a pixel or two is still a tap', () => {
        const f = fakes(); let closes = 0;
        wireSheetDrag({ handle: f.handle, panel: f.panel, close: () => { closes++; } });
        f.fire('pointerdown', { clientY: 100, timeStamp: 0 });
        f.fire('pointermove', { clientY: 102, timeStamp: 30 });
        f.fire('pointerup', { clientY: 102, timeStamp: 60 });
        f.fire('click', { detail: 1 });
        assert.equal(closes, 1);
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
        // A drag that snapped back and whose own click has NOT come, so the next click is the one that would be
        // swallowed. (This played the drag's click first, which spent the swallow: the key press that followed
        // closed whether or not `detail` was asked about.)
        f.fire('pointerdown', { clientY: 100, timeStamp: 0 });
        f.fire('pointermove', { clientY: 140, timeStamp: 300 });
        f.fire('pointerup', { clientY: 140, timeStamp: 800 });
        assert.equal(closes, 1, 'premise: the drag itself snapped back');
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
        assert.ok(!('--sheet-drag' in f.props));
    });
    test('a panel with no handle in its markup is left alone', () => {
        assert.doesNotThrow(() => wireSheetDrag({ handle: null, panel: /** @type {any} */ ({}), close: () => {} }));
    });
});

// ONE DRAG, MANY SHEETS. Each call keeps its own gesture, so with two panels wired a drag on one never moves,
// measures or closes the other — the module's "one call a panel".
describe('wireSheetDrag — two sheets wired at once', () => {
    test('a drag on one sheet moves and closes that sheet only, measured by its own height', () => {
        const day = fakes({ height: 400 }), leave = fakes({ height: 800 });
        /** @type {string[]} */ const closed = [];
        wireSheetDrag({ handle: day.handle, panel: day.panel, close: () => { closed.push('day'); } });
        wireSheetDrag({ handle: leave.handle, panel: leave.panel, close: () => { closed.push('leave'); } });
        // 150px slowly: past a quarter of the day sheet (100), short of a quarter of the leave sheet (200).
        drag(leave, { to: 150, steps: 5, ms: 60, hold: 200 });
        assert.deepEqual(closed, [], 'the leave sheet closed short of a quarter of ITS height');
        assert.ok(!('--sheet-drag' in day.props) && !day.classes.has('is-dragging'), 'the day sheet moved with the other');
        drag(day, { to: 150, steps: 5, ms: 60, hold: 200 });
        assert.deepEqual(closed, ['day']);
        leave.fire('pointerdown', { clientY: 100, timeStamp: 0 });
        day.fire('pointermove', { clientY: 400, timeStamp: 50 });   // the same pointer id, on the other handle
        assert.ok(!('--sheet-drag' in day.props), 'a finger down on one sheet dragged the other');
        leave.fire('pointerup', { clientY: 100, timeStamp: 60 });
        assert.deepEqual(closed, ['day']);
    });
});

// EVERY SHEET IS WHOLE. A sheet is three parts: the overlay's `.lb-sheet`, a pointer-only `.lb-sheet-grab` in its
// panel, and that handle wired to the drag. Missing the second, the handle is never drawn and there is nothing to
// drag; missing the third, the handle is a bar that does nothing. The shape itself (`--lb-sheet: 1` on every
// `.lb-sheet` panel) is one rule in shared.css, below, so no sheet can be left out of it. Read from the files, so a
// sixth sheet is held too.

describe('every sheet is shaped, has its handle, and is wired', () => {
    const root = new URL('../', import.meta.url);
    const read = (/** @type {string} */ f) => readFileSync(new URL(f, root), 'utf8');
    /** A module's CODE. The wiring was matched in the raw file, so the call commented out (`// wireSheetDrag({ handle: …`)
     *  still read as wired (test audit, 22 Dec 2026). @param {string} f */
    const code = f => publicNames(read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, ''));
    /** Every sheet written into a page: the page, the overlay, its panel, its panel's opening, and the module that wires it there. */
    const WIRER = /** @type {Record<string, string>} */ ({
        'index.html#alLightbox': 'calendar-al-lightbox.js', 'index.html#dayDetailLightbox': 'calendar-al-lightbox.js',
        'index.html#monthJumpOverlay': 'calendar-month-jump.js',
        'links-selector.html#dayDetailLightbox': 'links-selector-app.js', 'links-selector.html#monthJumpOverlay': 'calendar-month-jump.js',
    });
    const pages = readdirSync(root).filter(f => f.endsWith('.html'));
    const marked = pages.flatMap(page => [...read(page).matchAll(/<div id="(\w+)" class="lb-overlay (?:[\w-]+ )?lb-sheet"[^>]*>\s*<div id="(\w+)" class="lb-content(?: [\w-]+)?">([\s\S]*?)<\/div>/g)]
        .map(m => ({ at: `${page}#${m[1]}`, panel: m[2], head: m[3] })));
    test('premise: every `.lb-sheet` a page writes was read, and each has the module that wires it', () => {
        const written = pages.reduce((n, page) => n + (read(page).match(/class="[^"]*\blb-sheet\b(?!-)/g) ?? []).length, 0);
        assert.equal(marked.length, written, 'a sheet is written in a shape this does not read');
        assert.deepEqual(marked.map(s => s.at).sort(), Object.keys(WIRER).sort());
    });
    for (const s of marked) {
        test(`${s.at}: a pointer-only handle at its top, wired to the drag`, () => {
            const grab = /<button id="(\w+)" class="lb-sheet-grab" type="button" tabindex="-1" aria-hidden="true"><\/button>/.exec(s.head)?.[1];
            assert.ok(grab, `#${s.panel} has no pointer-only handle (aria-hidden, tabindex -1) at its top`);
            assert.match(code(WIRER[s.at]), new RegExp(`wireSheetDrag\\(\\{ handle: (?:document\\.getElementById|el)\\('${grab}'\\)`), `#${grab} is never handed to wireSheetDrag`);
        });
    }
    // The four built in JS: that the module builds a sheet and wires its handle. Their gestures, end to end, are
    // e2e/picker-sheets.spec.js's (a drag away is a dismissal, focus home, no Back entry left).
    const BUILT = ['calendar-period-sheet.js', 'date-picker.js', 'select-sheet.js', 'travel-sheet.js'];
    test('premise: these are every module that builds one', () => {
        assert.deepEqual(readdirSync(root).filter(f => f.endsWith('.js') && /\blb-overlay\b[^'"`\n]*\blb-sheet\b(?!-)/.test(code(f))).sort(), BUILT);
    });
    for (const f of BUILT) {
        test(`${f}: builds an \`.lb-sheet\` overlay and hands its handle to wireSheetDrag`, () => {
            const js = code(f);
            assert.match(js, /lb-overlay [\w-]+ lb-sheet|lb-overlay lb-sheet/, `${f} no longer builds its overlay as an .lb-sheet`);
            assert.match(js, /wireSheetDrag\(\{ handle:/, `${f} never wires its handle`);
        });
    }
    test('one rule in shared.css shapes every `.lb-sheet` panel, and every sheet query is the same width', () => {
        const strip = (/** @type {string} */ s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
        // Each sheet whole, its files joined (STYLESHEET_PARTS, scripts/app-pages.mjs), and named by its first file.
        const whole = (/** @type {string} */ sheet) => sheetFiles(sheet).map(read).join('\n');
        const shared = strip(whole('shared.css'));
        assert.match(shared, /\.lb-sheet > \.lb-content[^{]*\{[^}]*--lb-sheet:\s*1;/, 'shared.css no longer marks every sheet panel `--lb-sheet: 1`');
        // The breakpoint: shared.css's query is the definition; a page that adds sheet rules of its own (index.css,
        // the day and leave panels' differences) must ask the same question, or a sheet half-forms between the two.
        /** Every `@media` block, whole (braces matched), that styles a sheet: its file and its width, or none. */
        const queries = [];
        for (const f of ['shared.css', 'index.css']) {
            const css = strip(whole(f));
            for (const m of css.matchAll(/@media([^{]*)\{/g)) {
                let depth = 1, i = /** @type {number} */ (m.index) + m[0].length;
                for (; i < css.length && depth; i++) depth += css[i] === '{' ? 1 : css[i] === '}' ? -1 : 0;
                // `.lb-sheet` itself, not `.lb-sheet-grab` (a `\b` matches before the hyphen), as join-satin.py reads it.
                if (!/\.lb-sheet(?![\w-])/.test(css.slice(/** @type {number} */ (m.index), i))) continue;
                queries.push({ f, width: /max-width:\s*(\d+)px/.exec(m[1])?.[1] ?? 'none', head: m[1].trim() });
            }
        }
        assert.ok(queries.filter(q => q.f === 'shared.css').length >= 1 && queries.filter(q => q.f === 'index.css').length >= 2,
            `the sheet queries are not where this test looks: ${JSON.stringify(queries)}`);
        const own = queries.find(q => q.f === 'shared.css')?.width;
        for (const q of queries) assert.equal(q.width, own, `${q.f} @media ${q.head} styles a sheet at a width other than shared.css's ${own}px`);
        // …and overlay.js asks it too: its own query re-places the ✕ when a turn crosses the line, so a width of its
        // own would leave a turn between the two with the ✕ where the other shape put it.
        const asked = [...code('overlay.js').matchAll(/['"`][^'"`\n]*\(max-width:\s*(\d+)px\)[^'"`\n]*['"`]/g)].map(m => m[1]);
        assert.deepEqual([...new Set(asked)], [own], `overlay.js asks a width other than shared.css's ${own}px sheet query (or none)`);
    });
});
