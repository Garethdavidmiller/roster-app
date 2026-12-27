// @lane hygiene
/**
 * overlay-tap.test.mjs — a tap nobody aimed at what it landed on (overlay-tap.js): the second half of a double tap, and
 * one already on its way when a notice arrives. In a real browser: e2e/double-tap.spec.js.
 * Run with: node scripts/run-tests.mjs test/overlay-tap.test.mjs
 */
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

/** @type {Array<[string, Function, any]>} */ const heard = [];
const body = new Set();
globalThis.document = /** @type {any} */ ({
    addEventListener: (/** @type {string} */ t, /** @type {Function} */ f, /** @type {any} */ o) => heard.push([t, f, o]),
    body: { classList: { add: (/** @type {string} */ c) => body.add(c), remove: (/** @type {string} */ c) => body.delete(c), contains: (/** @type {string} */ c) => body.has(c) } },
});
const { noteOpened, notePress, isSameGesture, noticeArriving, closeOnBackdropTap, ONE_GESTURE_MS } = await import('../overlay-tap.js');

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
});

// A computer's browser counts the clicks of a double click itself, by the reader's own setting, so nothing is measured: a
// second click made quickly on the same spot is a click of its own unless the browser says it is not.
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

describe('a tap on the backdrop closes, unless a notice has only just arrived', () => {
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
    test('for half a second after a notice opens by itself the backdrop answers nothing; then it does', t => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        const { on, closed, overlay } = wired();
        noticeArriving();
        assert.ok(body.has('notice-arriving'), 'the card itself is held by the style sheet, off this class');
        t.mock.timers.tick(ONE_GESTURE_MS - 1);
        on.click({ target: overlay }); assert.equal(closed(), 0, 'closed, and marked as seen, by a tap aimed at the page');
        t.mock.timers.tick(1);
        assert.equal(body.has('notice-arriving'), false);
        on.pointerdown({ target: overlay }); on.click({ target: overlay }); assert.equal(closed(), 1);
    });
});
