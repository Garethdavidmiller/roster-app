// @lane hygiene
/**
 * overlay-tap.test.mjs — a tap nobody aimed at what it landed on (overlay-tap.js), and which click leaves the page. In a
 * real browser: e2e/double-tap.spec.js. Run with: node scripts/run-tests.mjs test/overlay-tap.test.mjs
 */
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { domFrom } from './fake-dom.mjs';

/** @type {Array<[string, Function, any]>} */ const heard = [];
const body = new Set();
globalThis.document = /** @type {any} */ ({
    addEventListener: (/** @type {string} */ t, /** @type {Function} */ f, /** @type {any} */ o) => heard.push([t, f, o]),
    body: { classList: { add: (/** @type {string} */ c) => body.add(c), remove: (/** @type {string} */ c) => body.delete(c), contains: (/** @type {string} */ c) => body.has(c) } },
});
const { noteOpened, notePress, isSameGesture, arriving, isPlainClick, closeOnBackdropTap, ONE_GESTURE_MS, dropHeldEnter } = await import('../overlay-tap.js');

/** A tap `ms` into the test's own clock, at (x, y). */
const tap = (/** @type {number} */ ms, x = 20, y = 30, detail = 1) => ({ detail, timeStamp: ms, clientX: x, clientY: y });

/** The page's clock, always going forward: each test starts well after the last. */
let clock = 0;
describe('a finger\'s two taps on one spot are one gesture, once the first has opened something', () => {
    beforeEach(() => notePress({ pointerType: 'touch' }));

    test('the second tap does nothing; one that waits, or lands elsewhere, counts', () => {
        for (const [name, second, same] of /** @type {Array<[string, ReturnType<typeof tap>, boolean]>} */ ([
            ['at once', tap(150), true], ['a finger\'s width away', tap(150, 45, 50), true], ['just inside the time', tap(ONE_GESTURE_MS - 1), true],
            ['after a pause', tap(ONE_GESTURE_MS), false], ['somewhere else', tap(150, 200, 30), false], ['a key or a screen reader', tap(150, 0, 0, 0), false],
            ['a key, on the same spot', tap(150, 20, 30, 0), false],
        ])) {
            clock += 5000;   // whatever came before is over
            assert.equal(isSameGesture(tap(clock)), false, `${name}: the tap that opens it counts`);
            noteOpened();
            assert.equal(isSameGesture({ ...second, timeStamp: clock + second.timeStamp }), same, name);
        }
    });

    test('two quick taps on a control that opens nothing both count, so ▶ ▶ is two months', () => {
        clock += 5000; const at = clock;
        assert.equal(isSameGesture(tap(at)), false);
        assert.equal(isSameGesture(tap(at + 120)), false);
        assert.equal(isSameGesture(tap(at + 240)), false);
    });

    test('a third tap is still the same gesture, but the time runs from the FIRST: nobody is locked out by tapping on', () => {
        clock += 5000; const at = clock;
        assert.equal(isSameGesture(tap(at)), false);
        noteOpened();
        assert.equal(isSameGesture(tap(at + 200)), true);
        assert.equal(isSameGesture(tap(at + 400)), true);
        assert.equal(isSameGesture(tap(at + ONE_GESTURE_MS)), false, 'half a second after the first, a tap counts again');
    });

    test('the page hears it before any control does, and stops it there', () => {
        const [type, listener, capture] = /** @type {any} */ (heard.find(h => h[0] === 'click'));
        assert.deepEqual([type, capture], ['click', true]);
        const calls = /** @type {string[]} */ ([]);
        const click = (/** @type {number} */ ms) => listener({ ...tap(ms), preventDefault: () => calls.push('prevent'), stopImmediatePropagation: () => calls.push('stop') });
        clock += 5000;
        click(clock); assert.deepEqual(calls, []);
        noteOpened();
        click(clock + 100); assert.deepEqual(calls, ['prevent', 'stop'], 'a link under the second tap would still have been followed');
    });

    // A folded section opened and shut again under one double tap, and a day's type was chosen and dropped (27 Dec 2026).
    test('a heading, a fold or a toggle turns into its opposite, so its second tap is the same gesture; a stepper\'s and a range\'s are not', () => {
        const [, listener] = /** @type {any} */ (heard.find(h => h[0] === 'click'));
        const { document: page } = domFrom('<div class="card-header-toggle"><h2 id="heading">Password</h2></div><button aria-expanded="false"><span id="fold">More</span></button>'
            + '<details><summary id="summary">Pasted</summary></details><button aria-pressed="false" id="type">AL</button><button id="step">▶</button><span role="button" aria-pressed="false" id="day">5</span>');
        for (const [id, held] of /** @type {Array<[string, boolean]>} */ ([['heading', true], ['fold', true], ['summary', true], ['type', true], ['step', false], ['day', false]])) {
            let stopped = false; clock += 5000;
            for (const at of [clock, clock + 150]) listener({ ...tap(at), target: page.getElementById(id), preventDefault() {}, stopImmediatePropagation: () => { stopped = true; } });
            assert.equal(stopped, held, id);
        }
    });
});

// A computer's browser counts a double click itself, by the reader's own setting, so nothing is measured.
describe('with a mouse, the browser says which click is a double click\'s second', () => {
    for (const [name, press] of /** @type {Array<[string, any]>} */ ([['a mouse', { pointerType: 'mouse' }], ['a press the browser does not name', {}]])) {
        test(name, () => {
            notePress(press);
            const clicks = (/** @type {number} */ second, opens = true) => {
                clock += 5000;
                assert.equal(isSameGesture(tap(clock)), false);
                if (opens) noteOpened();
                return isSameGesture(tap(clock + 120, 20, 30, second));
            };
            assert.equal(clicks(2), true);
            assert.equal(clicks(1), false, 'the browser calls it a click of its own');
            assert.equal(clicks(2, false), false, 'a double click on what opens nothing is two clicks');
        });
    }
    test('a finger after a mouse is measured again: a touch-screen laptop has both', () => {
        notePress({ pointerType: 'mouse' }); clock += 5000; isSameGesture(tap(clock)); noteOpened();
        notePress({ pointerType: 'touch' });
        assert.equal(isSameGesture(tap(clock + 120)), true);
    });
});

describe('a tap on the backdrop closes, unless what it lies behind has only just opened by itself', () => {
    /** @returns {{ on: Record<string, Function>, closed: () => number, overlay: any }} */
    function wired() {
        /** @type {Record<string, Function>} */ const on = {}; let n = 0;
        const overlay = { addEventListener: (/** @type {string} */ t, /** @type {Function} */ f) => { on[t] = f; } };
        closeOnBackdropTap(/** @type {any} */ (overlay), () => { n++; });
        return { on, closed: () => n, overlay };
    }
    test('a press and a release on the overlay itself close it; a drag out of the card does not', () => {
        const { on, closed, overlay } = wired();
        on.pointerdown({ target: 'the card' }); on.click({ target: overlay });
        assert.equal(closed(), 0, 'a text selection dragged onto the backdrop closed it');
        on.click({ target: 'the card' }); assert.equal(closed(), 0);
        on.pointerdown({ target: overlay }); on.click({ target: overlay }); assert.equal(closed(), 1);
        on.click({ target: overlay }); assert.equal(closed(), 2, 'a click made in code has no press');
    });
    test('for half a second after something opens by itself the backdrop answers nothing; then it does', t => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        const { on, closed, overlay } = wired();
        arriving();
        assert.ok(body.has('overlay-arriving'), 'the card itself is held by the style sheet, off this class');
        t.mock.timers.tick(ONE_GESTURE_MS - 1);
        on.click({ target: overlay }); assert.equal(closed(), 0, 'closed, and marked as seen, by a tap aimed at the page');
        t.mock.timers.tick(1);
        assert.equal(body.has('overlay-arriving'), false);
        on.pointerdown({ target: overlay }); on.click({ target: overlay }); assert.equal(closed(), 1);
    });
    test('the half second runs from the frame that shows it: a page too busy to draw has shown nobody anything', t => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        /** @type {Function[]} */ const frames = [];
        /** @type {any} */ (globalThis).requestAnimationFrame = (/** @type {Function} */ fn) => frames.push(fn);
        try {
            arriving();
            t.mock.timers.tick(5_000);
            assert.ok(body.has('overlay-arriving'), 'let through before it was drawn');
            frames.splice(0).forEach(fn => fn());
            t.mock.timers.tick(ONE_GESTURE_MS - 1);
            assert.ok(body.has('overlay-arriving'));
            t.mock.timers.tick(1);
            assert.equal(body.has('overlay-arriving'), false);
        } finally { delete /** @type {any} */ (globalThis).requestAnimationFrame; }
    });
    test('a second arrival has half a second of its own, not what is left of the first one\'s', t => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        arriving();
        t.mock.timers.tick(ONE_GESTURE_MS - 100);
        arriving();
        t.mock.timers.tick(ONE_GESTURE_MS - 1);
        assert.ok(body.has('overlay-arriving'), 'the first one\'s time ran out under the second');
        t.mock.timers.tick(1);
        assert.equal(body.has('overlay-arriving'), false);
    });
});

test('a plain click follows its link here; a key for a new tab, or another button, does not; one made in code does', () => {
    const plain = (/** @type {any} */ e) => isPlainClick(e);
    assert.equal(plain({ button: 0 }), true);
    assert.equal(plain({}), true, 'a click made in code carries no button');
    assert.equal(plain({ button: 1 }), false, 'the middle button opens a tab');
    for (const key of ['ctrlKey', 'metaKey', 'shiftKey', 'altKey']) assert.equal(plain({ button: 0, [key]: true }), false, key);
});

test('Enter held down presses a button once: its repeats are dropped, on a button and nowhere else', () => {
    const dropped = (/** @type {any} */ e, on = true) => { let n = 0; dropHeldEnter(/** @type {any} */ ({ target: { closest: () => (on ? {} : null) }, preventDefault: () => { n++; }, stopPropagation: () => { n += 10; }, ...e })); return n; };
    assert.equal(dropped({ key: 'Enter', repeat: true }), 11, 'neither a click nor the control\'s own listener');
    assert.equal(dropped({ key: 'Enter', repeat: false }), 0, 'the press itself');
    assert.equal(dropped({ key: 'Tab', repeat: true }), 0, 'a held Tab moves on');
    assert.equal(dropped({ key: 'Enter', repeat: true }, false), 0, 'new lines in a text box');
});
