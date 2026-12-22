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

// ── The audit's T13: the module's three other rules, each of which once had no test ──────────────────
/** A fresh page for one test: the hint hidden, the name picker, the pointer and the stored flag as given. */
function pageWith({ coarse = true, seen = false } = {}) {
    store.clear();
    if (seen) store.set('myb_swipe_hint_seen', '1');
    classes.clear();
    hint.style.display = 'none';
    /** @type {Record<string, Function>} */ const picker = {};
    globalThis.window = /** @type {any} */ ({ matchMedia: () => ({ matches: coarse }) });
    globalThis.document = /** @type {any} */ ({
        getElementById: (/** @type {string} */ id) => (id === 'swipeHint' ? hint
            : id === 'teamMemberSelect' ? { addEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => { picker[t] = fn; } } : null),
        body: { classList: { contains: (/** @type {string} */ c) => classes.has(c) } },
    });
    return picker;
}
const settle = async () => { await Promise.resolve(); await Promise.resolve(); };

test('a mouse or trackpad never gets the hint: it is a gesture tutorial, for touch only', async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
        const { initSwipeHint } = await import('../calendar-swipe-hint.js');
        pageWith({ coarse: false });
        initSwipeHint({ accessReady: Promise.resolve(), isFirstRun: () => false });
        await settle();
        mock.timers.tick(7000);
        assert.equal(hint.style.display, 'none');
        assert.equal(store.get('myb_swipe_hint_seen'), undefined, 'and a desktop never retires it for the phone');
    } finally { mock.timers.reset(); }
});

test('a first run waits for the name to be picked — the choose-a-name prompt has no month to swipe', async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
        const { initSwipeHint } = await import('../calendar-swipe-hint.js');
        const picker = pageWith();
        initSwipeHint({ accessReady: Promise.resolve(), isFirstRun: () => true });
        await settle();
        mock.timers.tick(7000);
        assert.equal(hint.style.display, 'none', 'not over the prompt');
        assert.equal(store.get('myb_swipe_hint_seen'), undefined, 'nor retired unseen');
        picker.change?.();
        assert.equal(hint.style.display, '', 'shown once a name is picked');
    } finally { mock.timers.reset(); }
});

// ONE TIME MEANS ONE TIME (test audit, 22 Dec 2026). `pageWith` took a `seen` flag that no test passed, and the line
// that reads it could be deleted with every test here green: the hint would then come back on every open, for good.
test('a hint already seen is not shown again, on a phone, with a name picked', async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
        const { initSwipeHint } = await import('../calendar-swipe-hint.js');
        pageWith({ seen: true });
        initSwipeHint({ accessReady: Promise.resolve(), isFirstRun: () => false });
        await settle();
        assert.equal(hint.style.display, 'none', 'shown a second time');
        // …and the same page with the flag unset DOES show it, so the row above is the flag's doing.
        pageWith();
        initSwipeHint({ accessReady: Promise.resolve(), isFirstRun: () => false });
        await settle();
        assert.equal(hint.style.display, '', 'premise: this page shows the hint to somebody who has not seen it');
    } finally { mock.timers.reset(); }
});

test('a hint never shown is never retired: the first month moved before it appeared writes nothing', async () => {
    const { dismissSwipeHint } = await import('../calendar-swipe-hint.js');
    pageWith();
    dismissSwipeHint();
    assert.equal(store.get('myb_swipe_hint_seen'), undefined, 'a member who never saw it would never be shown it');
});
