// @ts-check
// @lane unit
/**
 * calendar-swipe.test.mjs — the month swipe's own rules, through its real pointer handlers on a real DOM.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/calendar-swipe.test.mjs   (part of test:unit)
 *
 * Until the Calendar audit (16 Dec 2026, T15) no unit suite drove calendar-swipe.js for behaviour: the carousel, the commit,
 * the snap-back and the abandon were e2e only, where a mouse-simulated gesture is swallowed perhaps one time in two. Here
 * the handlers are driven by events dispatched on `#calendarDisplay` (linkedom, test/fake-dom.mjs), with the month panels a
 * stand-in whose arguments are recorded. What this holds:
 *   1. a finger at rest parks the months either side, and the gesture is live until it resolves;
 *   2. a press of the page's own controls before the finger has swiped lets the gesture go (`abandonPendingGesture`,
 *      the audit's O2) — and refuses to touch one that has become a swipe;
 *   3. a committed swipe moves the month once, and reads it — but not while the first three-month read is out (B5);
 *   4. the commit's clean-up runs once, so a late `transitionend` never drops a new gesture's panels;
 *   5. a swipe with no month to come in snaps back, animated (D9);
 *   6. a finger lifted outside the grid before it swiped lets the gesture go (the abandon fallback);
 *   7. the panel under the finger is the grid's own month, never a month drawn elsewhere on the page (D1).
 * WHEN the page draws around a gesture is calendar-redraw.test.mjs's; how it looks in a browser, e2e/calendar-swipe-redraw.spec.js.
 */
import { test, mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { domFrom, installDom } from './fake-dom.mjs';
import { localName } from './lib/source-scan.mjs';

/** @type {{ year: number, month: number, opts: any }[]} */
const built = [];
/** @type {[number, number][]} */
const reads = [];
mock.module('../calendar-overrides.js', { namedExports: {
    ensureOverridesCached: (/** @type {number} */ y, /** @type {number} */ m) => { reads.push([y, m]); },
    _initialFetchInProgress: false, rosterOverridesCache: new Map(), monthKey: () => '',
} });
mock.module('../calendar-member.js', { namedExports: { getCurrentMember: () => null } });
// The REAL swipe arithmetic (`?real` is a module of its own, so the mock below does not intercept it).
const { getSwipeDirection } = await import('../calendar-renderer.js?real');
mock.module('../calendar-renderer.js', { namedExports: {
    getSwipeDirection,
    buildCalendarContainer: (/** @type {number} */ month, /** @type {number} */ year, /** @type {any} */ opts) => {
        built.push({ year, month, opts });
        const panel = document.createElement('div');
        panel.className = 'calendar-container';
        panel.dataset.month = `${year}-${month}`;
        return panel;
    },
} });
const { CONFIG } = await import('../roster-data.js');
const state = await import('../calendar-state.js');
const { initSwipeHandler, isSwipeGestureActive, isSwipeCooldown, abandonPendingGesture } = await import('../calendar-swipe.js');

/** @type {() => void} */
let restore = () => {};
/** @type {HTMLElement} */
let display;
let firstLoad = false;
let moves = 0;

/**
 * A fresh page: the month on screen in #calendarDisplay (and, when asked, the stored copy's month drawn before it), the
 * handler started on it. `reduced`: prefers-reduced-motion, so the commit's clean-up timer is 50ms rather than 400ms.
 * @param {{ reduced?: boolean, copyFirst?: boolean }} [o]
 */
function start({ reduced = true, copyFirst = false } = {}) {
    const { document, window } = domFrom((copyFirst ? '<section id="calendarSnapshot"><div class="calendar-container" id="copy"></div></section>' : '')
        + '<main id="calendarDisplay"><div class="calendar-container" id="live"></div></main>');
    const undo = installDom(document, window);
    const g = /** @type {any} */ (globalThis);
    const had = { window: g.window, raf: g.requestAnimationFrame, caf: g.cancelAnimationFrame };
    /** @type {any} */ (window).matchMedia = () => ({ matches: reduced });
    g.window = window;
    g.requestAnimationFrame = (/** @type {() => void} */ cb) => { cb(); return 1; };   // a frame at once: the transforms are written as the finger moves
    g.cancelAnimationFrame = () => {};
    restore = () => { undo(); g.window = had.window; g.requestAnimationFrame = had.raf; g.cancelAnimationFrame = had.caf; };
    display = /** @type {HTMLElement} */ (document.getElementById('calendarDisplay'));
    /** @type {any} */ (display).getBoundingClientRect = () => ({ width: 300 });
    /** @type {any} */ (display).setPointerCapture = () => {};
    /** @type {any} */ (display).releasePointerCapture = () => {};
    initSwipeHandler({
        isTeamViewMode: () => false,
        changeMonth: (d) => { moves++; const n = state.addMonths(state.getDisplayMonth(), state.getDisplayYear(), d); state.setDisplayMonth(n.month); state.setDisplayYear(n.year); },
        renderCalendar: () => {}, updateLegend: () => {}, updateNavButtonState: () => {}, openDayDetail: null,
        onRetryMonth: () => {}, firstLoadRunning: () => firstLoad,
    });
}

/** A pointer event on `target` (bubbling, as the browser's do). @param {EventTarget} target @param {string} type @param {number} [x] @param {number} [y] */
function pointer(target, type, x = 150, y = 100) {
    const e = new Event(type, { bubbles: true, cancelable: true });
    Object.assign(e, { pointerType: 'touch', isPrimary: true, button: 0, pointerId: 1, clientX: x, clientY: y });
    target.dispatchEvent(e);
}
const parked = () => display.querySelectorAll(':scope > .carousel-panel').length;
const live = () => /** @type {HTMLElement|null} */ (display.querySelector(':scope > .calendar-container:not(.carousel-panel)'));
const wait = (/** @type {number} */ ms) => new Promise(r => setTimeout(r, ms));
/** A whole swipe to the left (next month): down, a sideways move past the threshold, up. */
function swipeLeft() {
    pointer(display, 'pointerdown', 250);
    pointer(display, 'pointermove', 200);
    pointer(display, 'pointermove', 40);
    pointer(display, 'pointerup', 40);
}

beforeEach(() => {
    built.length = 0; reads.length = 0; moves = 0; firstLoad = false;
    state.setDisplayYear(2026); state.setDisplayMonth(5);
});
afterEach(() => { abandonPendingGesture(); restore(); });

test('1. a finger at rest parks the months either side, and the gesture is live until it lifts', () => {
    start();
    pointer(display, 'pointerdown');
    assert.equal(parked(), 2, 'June\'s neighbours, May and July, are parked');
    assert.deepEqual(built.map(b => [b.year, b.month]), [[2026, 4], [2026, 6]]);
    assert.equal(isSwipeGestureActive(), true);
    assert.equal(isSwipeCooldown(), false, 'not yet a swipe: no cooldown');
    pointer(display, 'pointerup');
    assert.equal(parked(), 0, 'a tap leaves nothing parked');
    assert.equal(isSwipeGestureActive(), false);
    assert.equal(moves, 0);
});

test('1b. while the first load is out the neighbours draw no Try again and no "couldn\'t check"; after it, both are back', () => {
    start();
    firstLoad = true;
    pointer(display, 'pointerdown');
    assert.equal(built.length, 2, 'premise: both neighbours were drawn');
    assert.ok(built.every(b => b.opts.checking === true && b.opts.onRetryMonth === undefined));
    pointer(display, 'pointerup');
    built.length = 0; firstLoad = false;
    pointer(display, 'pointerdown');
    assert.equal(built.length, 2);
    assert.ok(built.every(b => b.opts.checking === false && typeof b.opts.onRetryMonth === 'function'));
    pointer(display, 'pointerup');
});

test('2. a press before the finger has swiped lets the gesture go: its panels discarded, the drag after it moves nothing (O2)', () => {
    start();
    pointer(display, 'pointerdown', 250);
    assert.equal(parked(), 2, 'premise: the neighbours are parked');
    assert.equal(abandonPendingGesture(), true, 'a press let the gesture go');
    assert.equal(parked(), 0, 'its panels went with it');
    assert.equal(isSwipeGestureActive(), false, 'and nothing waits on it now');
    pointer(display, 'pointermove', 200);
    pointer(display, 'pointermove', 40);
    pointer(display, 'pointerup', 40);
    assert.equal(moves, 0, 'the finger that then slid moved the month no second time');
    assert.equal(abandonPendingGesture(), false, 'nothing to let go of now');
});

test('2b. a gesture that HAS become a swipe is not let go by a press — the cooldown refuses the press instead', async () => {
    start();
    pointer(display, 'pointerdown', 250);
    pointer(display, 'pointermove', 200);
    assert.equal(isSwipeCooldown(), true, 'premise: the swipe is under way');
    assert.equal(abandonPendingGesture(), false);
    assert.equal(parked(), 2, 'the carousel is left to finish');
    pointer(display, 'pointermove', 40);
    pointer(display, 'pointerup', 40);
    assert.equal(moves, 1);
    await wait(80);
});

test('3. a committed swipe moves the month once and reads it — but starts no read while the first load is out (B5)', async () => {
    start();
    firstLoad = true;
    swipeLeft();
    assert.equal(moves, 1, 'one month on');
    assert.deepEqual([state.getDisplayYear(), state.getDisplayMonth()], [2026, 6]);
    await wait(80);
    assert.equal(live()?.dataset.month, '2026-6', 'July is the month on screen');
    assert.equal(parked(), 0);
    assert.equal(isSwipeGestureActive(), false);
    assert.deepEqual(reads, [], 'no read races the first one: its own repaint reads the month on screen once it settles');
    firstLoad = false;
    swipeLeft();
    await wait(80);
    assert.deepEqual(reads, [[2026, 7]], 'with the first load done, the month swiped to is read');
});

test('4. the clean-up runs once: a late transitionend from the last swipe never drops a new gesture\'s panels', async () => {
    start();
    swipeLeft();
    const incoming = /** @type {HTMLElement} */ (display.querySelector(':scope > .carousel-panel[data-month="2026-6"]'));
    await wait(80);   // the safety timer has run the clean-up
    pointer(display, 'pointerdown', 250);
    assert.equal(parked(), 2, 'premise: a new gesture has its panels');
    const late = new Event('transitionend', { bubbles: true });
    Object.assign(late, { propertyName: 'transform' });
    incoming.dispatchEvent(late);
    assert.equal(parked(), 2, 'the late event ran nothing a second time');
    assert.equal(isSwipeGestureActive(), true, 'and the new gesture is still live');
    pointer(display, 'pointerup', 250);
});

test('5. a swipe with no month to come in snaps back, animated, and moves nothing (D9)', async () => {
    state.setDisplayYear(CONFIG.MAX_YEAR); state.setDisplayMonth(11);
    start({ reduced: false });
    const current = /** @type {HTMLElement} */ (live());
    swipeLeft();
    assert.equal(moves, 0, 'December of the last year has no month after it');
    assert.match(current.style.transition, /transform/, 'it slides home rather than jumping');
    assert.equal(isSwipeCooldown(), true, 'and the cooldown holds while it does');
    await wait(450);
    assert.equal(isSwipeGestureActive(), false);
    assert.equal(parked(), 0);
});

test('6. a finger lifted outside the grid before it swiped lets the gesture go (the abandon fallback)', () => {
    start();
    pointer(display, 'pointerdown');
    pointer(document.body, 'pointerup');
    assert.equal(isSwipeGestureActive(), false, 'nothing is left waiting on a gesture that ended elsewhere');
    assert.equal(parked(), 0);
});

test('7. the panel under the finger is the grid\'s own month, never the stored copy drawn before it in the page (D1)', () => {
    start({ copyFirst: true });
    const copy = /** @type {HTMLElement} */ (document.getElementById('copy'));
    pointer(display, 'pointerdown', 250);
    pointer(display, 'pointermove', 200);
    assert.match(/** @type {HTMLElement} */ (live()).style.transform, /translate3d\(-50px/, 'the grid\'s month follows the finger');
    assert.equal(copy.style.transform, '', 'the stored copy is not moved');
    pointer(display, 'pointercancel', 200);
});

// THE PAGE'S WIRING, PINNED FROM THE SOURCE (calendar-app.js is the page, and cannot be loaded here). Every press —
// Prev, Next, the keys that press them, Today, the month picker — draws through `renderCalendar`, so the abandon is its
// first act, before the first-run prompt or the grid can replace #calendarDisplay. That it works in a browser is
// e2e/calendar-swipe-redraw.spec.js → "redraw: Next pressed while a finger rests on the grid…".
test('8. the page lets a resting finger go at the top of every draw it makes for a press (O2)', async () => {
    const { readFileSync } = await import('node:fs');
    const app = readFileSync(new URL('../calendar-app.js', import.meta.url), 'utf8');
    /** What the page calls an import of its own. @param {string} name */
    const own = (name) => localName(app, name);
    // The draw is the function the page hands the redraw scheduler as `drawCalendar`.
    const draw = /\bdrawCalendar: (\w+),/.exec(app)?.[1];
    const at = app.indexOf(`function ${draw}() {`);
    assert.ok(draw && at > 0, 'the page\'s draw was not found — re-point this test');
    const body = app.slice(at, app.indexOf('\n}\n', at));
    const abandon = body.indexOf(`${own('abandonPendingGesture')}();`);
    assert.ok(abandon > 0, 'the draw lets the gesture go');
    for (const [what, later] of [['the first-run prompt', body.indexOf(`${own('showFirstRunPrompt')}()`)], ['the grid', body.search(/\.innerHTML = ''/)]]) {
        assert.ok(Number(later) > abandon, `…before ${what} replaces what is on screen`);
    }
});
