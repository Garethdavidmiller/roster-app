// @lane unit
/**
 * calendar-swipe-hint.test.mjs — the one-time "swipe to change month" hint is retired only once it has been SEEN.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/calendar-swipe-hint.test.mjs   (part of test:unit)
 */
import { test, mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';

const { store } = installMemoryStorage();
const hint = { style: { display: 'none' }, classList: { add() {}, remove() {} } };
/** What covers the month, as the body's classes say it. */
const classes = new Set(['team-view-active']);
/** The body's watcher, and the page's own `visibilitychange`: what a cover coming or going fires. @type {(() => void)[]} */
let watchers = [];
let hidden = false;
globalThis.getComputedStyle = /** @type {any} */ (() => ({ transitionDuration: '0s' }));
globalThis.MutationObserver = /** @type {any} */ (class { constructor(/** @type {() => void} */ fn) { this.fn = fn; }
    observe() { watchers.push(this.fn); } disconnect() { watchers = watchers.filter(w => w !== this.fn); } });

const { initSwipeHint, dismissSwipeHint } = await import('../calendar-swipe-hint.js');
const SEEN = 'myb_swipe_hint_seen';
/** A page opened for one test: the hint hidden, the name picker, the pointer, the stored flag, a first run or not, and what
 *  covers the month, as given. Answers the picker's listeners. */
async function pageWith({ coarse = true, seen = false, firstRun = false, covers = /** @type {string[]} */ ([]), start = true } = {}) {
    store.clear();
    if (seen) store.set(SEEN, '1');
    classes.clear(); watchers = []; hidden = covers.includes('hidden');
    for (const c of covers) if (c !== 'hidden') classes.add(c);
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
    if (start) initSwipeHint({ accessReady: Promise.resolve(), isFirstRun: () => firstRun });
    await Promise.resolve(); await Promise.resolve();
    return picker;
}
const shown = () => hint.style.display === '';
beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
afterEach(() => mock.timers.reset());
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
        await pageWith({ covers: [what] });
        mock.timers.tick(7000);
        assert.deepEqual([shown(), store.get(SEEN)], [false, undefined], 'neither shown under it nor retired unseen');
        cover(what, false);
        assert.ok(shown(), 'shown once the month is on screen');
        // …and covered again two seconds in, for a minute: that minute is nobody's look at it.
        mock.timers.tick(2000);
        cover(what, true);
        mock.timers.tick(60_000);
        assert.equal(store.get(SEEN), undefined, 'the clock ran on under the cover');
        cover(what, false);
        mock.timers.tick(5900);
        assert.equal(store.get(SEEN), undefined);
        mock.timers.tick(200);
        assert.equal(store.get(SEEN), '1', 'retired once seen');
        mock.timers.tick(100);
        cover(what, true); cover(what, false);
        assert.ok(!shown(), 'and it stays retired');
    });
}

test('a mouse or trackpad never gets the hint: it is a gesture tutorial, for touch only', async () => {
    await pageWith({ coarse: false });
    mock.timers.tick(7000);
    assert.deepEqual([shown(), store.get(SEEN)], [false, undefined], 'and a desktop never retires it for the phone');
});

test('a first run waits for the name to be picked — the choose-a-name prompt has no month to swipe', async () => {
    const picker = await pageWith({ firstRun: true });
    mock.timers.tick(7000);
    assert.deepEqual([shown(), store.get(SEEN)], [false, undefined], 'neither over the prompt nor retired unseen');
    picker.change?.();
    assert.ok(shown(), 'shown once a name is picked');
});

test('a hint already seen is not shown again, on a phone, with a name picked', async () => {
    await pageWith({ seen: true });
    assert.ok(!shown(), 'shown a second time');
    await pageWith();
    assert.ok(shown(), 'premise: this page shows the hint to somebody who has not seen it');
});

test('a hint never shown is never retired: the first month moved before it appeared writes nothing', async () => {
    await pageWith({ start: false });
    dismissSwipeHint();
    assert.equal(store.get(SEEN), undefined, 'a member who never saw it would never be shown it');
});
