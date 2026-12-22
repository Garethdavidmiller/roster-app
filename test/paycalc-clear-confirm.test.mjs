// @ts-check
// @lane hygiene
/**
 * paycalc-clear-confirm.test.mjs — the Pay Calculator's two-tap "Clear all entries".
 * Run: node scripts/run-tests.mjs test/paycalc-clear-confirm.test.mjs   (part of `npm run test:hygiene`)
 *
 * @nodeps-safe — runs on a bare checkout with nothing installed.
 *
 * Organised by what a wrong answer costs. The control deletes a payslip's entries, so the expensive
 * direction is a delete nobody confirmed: one tap, a double tap, or a confirm left armed on the
 * payslip before. The cheap direction — a confirm that never takes — is held too, because a guard
 * that ignores every second tap would pass the first half alone. The rendered button and the
 * whole page around it are e2e/paycalc-entries.spec.js's ("Clear all entries" needs a second tap…).
 */
import { test, describe, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createClearConfirm } from '../paycalc-clear-confirm.js';
import { TWO_TAP_MIN_MS } from '../two-tap.js';

/** What the page's document is asked to listen for while the button is armed. */
/** @type {Map<string, Set<Function>>} */ const heard = new Map();

/** A fake button: its label, its classes and the click listener the module wires. */
function fakeButton() {
    const cls = new Set();
    /** @type {Function[]} */ const clicks = [];
    return {
        textContent: 'Clear all entries',
        classList: { add: (/** @type {string} */ c) => cls.add(c), remove: (/** @type {string} */ c) => cls.delete(c), contains: (/** @type {string} */ c) => cls.has(c) },
        addEventListener(/** @type {string} */ type, /** @type {Function} */ fn) { if (type === 'click') clicks.push(fn); },
        click() { for (const fn of clicks) fn(); },
        contains(/** @type {any} */ x) { return x === this; },
        ownerDocument: { addEventListener: (/** @type {string} */ t, /** @type {Function} */ f) => heard.set(t, (heard.get(t) ?? new Set()).add(f)), removeEventListener: (/** @type {string} */ t, /** @type {Function} */ f) => heard.get(t)?.delete(f) },
    };
}

// performance.now() is the clock (rule 3), and mock.timers does not move it — so it is held here, and
// moved with the timers by `wait`. Date is pinned and never moves: the e2e suites pin it the same way.
let now = 1000;
const realPerformance = globalThis.performance;
/** Let `ms` pass, on the timers and the monotonic clock together. @param {number} ms */
const wait = (ms) => { now += ms; mock.timers.tick(ms); };

/** @type {ReturnType<typeof fakeButton>} */ let btn;
/** @type {number} */ let cleared;
/** @type {{ reset: () => void }} */ let control;
beforeEach(() => {
    now = 1000;
    Object.defineProperty(globalThis, 'performance', { value: { now: () => now }, configurable: true });
    mock.timers.enable({ apis: ['setTimeout', 'Date'], now: new Date(2026, 10, 25, 12) });
    heard.clear(); btn = fakeButton(); cleared = 0;
    control = createClearConfirm(/** @type {any} */ (btn), () => { cleared++; });
});
afterEach(() => {
    mock.timers.reset();
    Object.defineProperty(globalThis, 'performance', { value: realPerformance, configurable: true });
});

describe('a delete nobody confirmed', () => {
    test('one tap only arms it, and says so', () => {
        btn.click();
        assert.equal(cleared, 0);
        assert.equal(btn.textContent, 'Select again to confirm');
        assert.equal(btn.classList.contains('confirming'), true);
    });

    test('a double tap is ONE gesture: the second tap at once confirms nothing, and it stays armed', () => {
        btn.click();
        wait(TWO_TAP_MIN_MS - 1);
        btn.click();
        assert.equal(cleared, 0, 'a tap straight after arming does not confirm');
        assert.equal(btn.classList.contains('confirming'), true, 'still armed for a real answer');
    });

    test('it waits as long as the reader needs (WCAG 2.2.1), and a press elsewhere disarms it', () => {
        btn.click();
        wait(10 * 60_000);
        assert.equal(btn.textContent, 'Select again to confirm');
        for (const fn of [...heard.get('click') ?? []]) fn({ target: {} });
        assert.equal(btn.textContent, 'Clear all entries');
        assert.equal(btn.classList.contains('confirming'), false);
        btn.click();
        assert.equal(cleared, 0, 'the next tap arms afresh rather than confirming');
    });

    test('reset disarms it — a change of payslip, a hidden tab — and nothing is left listening', () => {
        btn.click();
        control.reset();
        assert.equal(btn.textContent, 'Clear all entries');
        assert.equal(btn.classList.contains('confirming'), false);
        assert.equal([...heard.values()].reduce((n, f) => n + f.size, 0), 0);
        btn.click();
        assert.equal(cleared, 0, 'one tap after a reset only arms');
    });

    test('the gap is read on the monotonic clock, not Date — which the suites pin', () => {
        // Date never moves here (pinned, as e2e pins it). Measured on Date, no tap could ever count as
        // a second one; on performance.now(), the second tap a second later confirms.
        btn.click();
        now += 1000;   // the monotonic clock moves; Date and the timers do not
        btn.click();
        assert.equal(cleared, 1);
    });
});

describe('a confirm that never takes', () => {
    test('a second tap after the gap clears once, and disarms first', () => {
        let labelAtConfirm = '';
        btn = fakeButton();
        createClearConfirm(/** @type {any} */ (btn), () => { cleared++; labelAtConfirm = btn.textContent; });
        btn.click();
        wait(TWO_TAP_MIN_MS);
        btn.click();
        assert.equal(cleared, 1);
        assert.equal(labelAtConfirm, 'Clear all entries', 'disarmed before the clear runs');
        wait(4000);
        assert.equal(cleared, 1, 'nothing fires again');
    });

    test('no button on the page: nothing is wired and reset is harmless', () => {
        const c = createClearConfirm(null, () => { cleared++; });
        c.reset();
        assert.equal(cleared, 0);
    });
});
