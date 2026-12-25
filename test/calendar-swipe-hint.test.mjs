// @lane unit
/**
 * calendar-swipe-hint.test.mjs — the one-time "swipe to change month" hint is retired only once it has been SEEN.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/calendar-swipe-hint.test.mjs   (part of test:unit)
 *
 * Its 6-second timer once wrote "seen" with Team View open (2 Dec 2026), and then with a notice over the month (25 Dec
 * 2026): that member never saw it on any load after.
 */
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = /** @type {any} */ ({ getItem: (/** @type {string} */ k) => store.get(k) ?? null,
    setItem: (/** @type {string} */ k, /** @type {string} */ v) => store.set(k, String(v)), removeItem: (/** @type {string} */ k) => store.delete(k),
    key: (/** @type {number} */ i) => [...store.keys()][i] ?? null, get length() { return store.size; } });
const hint = { style: { display: 'none' }, classList: { add() {}, remove() {} } };
/** What covers the month, as the body's classes say it. */
const classes = new Set(['team-view-active']);
/** The body's watcher, and the page's own `visibilitychange`: what a cover coming or going fires. @type {(() => void)[]} */
let watchers = [];
let hidden = false;
globalThis.getComputedStyle = /** @type {any} */ (() => ({ transitionDuration: '0s' }));
globalThis.MutationObserver = /** @type {any} */ (class { constructor(/** @type {() => void} */ fn) { this.fn = fn; }
    observe() { watchers.push(this.fn); } disconnect() { watchers = watchers.filter(w => w !== this.fn); } });

/** A fresh page for one test: the hint hidden, the name picker, the pointer, the stored flag and what covers the month
 *  as given. */
function pageWith({ coarse = true, seen = false, covers = /** @type {string[]} */ ([]) } = {}) {
    store.clear();
    if (seen) store.set('myb_swipe_hint_seen', '1');
    classes.clear(); watchers = []; hidden = false;
    for (const c of covers) classes.add(c);
    hint.style.display = 'none';
    /** @type {Record<string, Function>} */ const picker = {};
    globalThis.window = /** @type {any} */ ({ matchMedia: () => ({ matches: coarse }) });
    globalThis.document = /** @type {any} */ ({
        getElementById: (/** @type {string} */ id) => (id === 'swipeHint' ? hint
            : id === 'teamMemberSelect' ? { addEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => { picker[t] = fn; } } : null),
        body: { classList: { contains: (/** @type {string} */ c) => classes.has(c) } },
        get hidden() { return hidden; },
        addEventListener: (/** @type {string} */ _t, /** @type {() => void} */ fn) => { watchers.push(fn); },
        removeEventListener: (/** @type {string} */ _t, /** @type {() => void} */ fn) => { watchers = watchers.filter(w => w !== fn); },
    });
    return picker;
}
const settle = async () => { await Promise.resolve(); await Promise.resolve(); };
/** @param {string} what a cover's class, or 'hidden' for a page put away @param {boolean} on */
function cover(what, on) {
    if (what === 'hidden') hidden = on; else if (on) classes.add(what); else classes.delete(what);
    for (const fn of [...watchers]) fn();
}

// ONLY TIME ON SCREEN COUNTS. Every way the month goes out of sight, the hint waits, and its 6 seconds start again when
// the month is back: a notice opens a moment after the hint, and the whole of a new member's chance went by under it.
for (const [what, why] of /** @type {const} */ ([['team-view-active', 'Team View'], ['lb-open', 'a notice, the menu or any pop-up'],
    ['calendar-locked', 'a lock card'], ['hidden', 'the phone put away']])) {
    test(`${why}: neither shown nor retired under it; then shown, and retired once seen`, async () => {
        mock.timers.enable({ apis: ['setTimeout'] });
        try {
            const { initSwipeHint } = await import('../calendar-swipe-hint.js');
            pageWith({ covers: what === 'hidden' ? [] : [what] });
            hidden = what === 'hidden';
            initSwipeHint({ accessReady: Promise.resolve(), isFirstRun: () => false });
            await settle();
            mock.timers.tick(7000);
            assert.equal(hint.style.display, 'none', 'not shown under it');
            assert.equal(store.get('myb_swipe_hint_seen'), undefined, 'and not retired unseen');
            cover(what, false);
            assert.equal(hint.style.display, '', 'shown once the month is on screen');
            // …and covered again two seconds in, for a minute: that minute is nobody's look at it.
            mock.timers.tick(2000);
            cover(what, true);
            mock.timers.tick(60_000);
            assert.equal(store.get('myb_swipe_hint_seen'), undefined, 'the clock ran on under the cover');
            cover(what, false);
            mock.timers.tick(5900);
            assert.equal(store.get('myb_swipe_hint_seen'), undefined);
            mock.timers.tick(200);
            assert.equal(store.get('myb_swipe_hint_seen'), '1', 'retired once seen');
            mock.timers.tick(100);
            cover(what, true); cover(what, false);
            assert.equal(hint.style.display, 'none', 'and it stays retired');
        } finally {
            mock.timers.reset();
        }
    });
}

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
