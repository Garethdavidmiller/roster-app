// @lane unit
/**
 * calendar-swipe-hint.test.mjs — the one-time "swipe to change month" hint is retired only once it has been SEEN.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/calendar-swipe-hint.test.mjs   (part of test:unit)
 *
 * A Calendar reopened straight into Team View hides the hint (index.css, `body.team-view-active #swipeHint`), and the
 * hint's 6-second timer once wrote "seen" anyway: that member never saw it on any load after (whole-app check,
 * 2 Dec 2026). It waits for the month view instead.
 */
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = /** @type {any} */ ({ getItem: (/** @type {string} */ k) => store.get(k) ?? null,
    setItem: (/** @type {string} */ k, /** @type {string} */ v) => store.set(k, String(v)), removeItem: (/** @type {string} */ k) => store.delete(k),
    key: (/** @type {number} */ i) => [...store.keys()][i] ?? null, get length() { return store.size; } });
const hint = { style: { display: 'none' }, classList: { add() {}, remove() {} } };
const classes = new Set(['team-view-active']);
/** @type {(() => void)[]} */
const watchers = [];
globalThis.window = /** @type {any} */ ({ matchMedia: () => ({ matches: true }) });   // a phone
globalThis.document = /** @type {any} */ ({ getElementById: (/** @type {string} */ id) => id === 'swipeHint' ? hint : null,
    body: { classList: { contains: (/** @type {string} */ c) => classes.has(c) } } });
globalThis.getComputedStyle = /** @type {any} */ (() => ({ transitionDuration: '0s' }));
globalThis.MutationObserver = /** @type {any} */ (class { constructor(/** @type {() => void} */ fn) { this.fn = fn; }
    observe() { watchers.push(this.fn); } disconnect() { watchers.length = 0; } });

test('opened into Team View: neither shown nor retired until the month view; then shown, and retired after it is seen', async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
        const { initSwipeHint } = await import('../calendar-swipe-hint.js');
        initSwipeHint({ accessReady: Promise.resolve(), isFirstRun: () => false });
        await Promise.resolve(); await Promise.resolve();
        mock.timers.tick(7000);
        assert.equal(hint.style.display, 'none', 'not shown under Team View');
        assert.equal(store.get('myb_swipe_hint_seen'), undefined, 'and not retired unseen');
        classes.delete('team-view-active');
        for (const fn of [...watchers]) fn();
        assert.equal(hint.style.display, '', 'shown once the month view is drawn');
        mock.timers.tick(6100);
        assert.equal(store.get('myb_swipe_hint_seen'), '1', 'retired once seen');
    } finally {
        mock.timers.reset();
    }
});
