// @ts-check
// @lane unit
/**
 * drawer-drag.test.mjs — the menu drawer's swipe to close (drawer-drag.js): which moves are the drawer's, and what a
 * release does. The wiring — a real finger on the real drawer, its Back entry, a pill swiped from — is driven in
 * e2e/nav-drawer-swipe.spec.js; the last block drives `wireDrawerDrag` itself in a real DOM (test/fake-dom.mjs),
 * for what a browser cannot time exactly: the slop and the release in pixels, the 500 ms in which a drag's click is
 * swallowed, a drawer closed under the finger, and a zoomed page left to pan (mutation audit, Dec 2026: 110 of 150
 * mutants in the module were reached by no unit test).
 */
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { DRAWER_SLOP_PX, drawerGesture, drawerDragOutcome, wireDrawerDrag } from '../drawer-drag.js';
import { domFrom, installDom } from './fake-dom.mjs';
import { SHEET_CLOSE_FRACTION, FLICK_PX_PER_MS, FLICK_MIN_PX, dragOutcome } from '../sheet-drag.js';

test('nothing is decided until the finger has moved past the slop, so a tap stays a tap', () => {
    assert.equal(drawerGesture(0, 0), null);
    assert.equal(drawerGesture(-(DRAWER_SLOP_PX - 1), 0), null);
    assert.equal(drawerGesture(-6, -6), null, 'a small diagonal jitter is still nothing');
});

test('a move mostly leftward is the drawer\'s drag; up, down or rightward is the browser\'s', () => {
    assert.equal(drawerGesture(-DRAWER_SLOP_PX, 0), 'drag');
    assert.equal(drawerGesture(-40, 20), 'drag', 'left with a little slope');
    assert.equal(drawerGesture(-20, 40), 'other', 'a scroll with a little slope');
    assert.equal(drawerGesture(0, 30), 'other', 'straight down: the list scrolls');
    assert.equal(drawerGesture(0, -30), 'other', 'straight up');
    assert.equal(drawerGesture(30, 0), 'other', 'rightward: the drawer is already fully out');
    assert.equal(drawerGesture(-20, 20), 'other', 'a dead diagonal is not claimed');
});

test('a release closes past a quarter of the width or on a flick, and snaps back otherwise — the sheets\' numbers', () => {
    const width = 288;
    assert.equal(drawerDragOutcome({ dx: -width * SHEET_CLOSE_FRACTION, width, velocity: 0 }), 'close');
    assert.equal(drawerDragOutcome({ dx: -(width * SHEET_CLOSE_FRACTION - 1), width, velocity: 0 }), 'snap');
    assert.equal(drawerDragOutcome({ dx: -FLICK_MIN_PX, width, velocity: -FLICK_PX_PER_MS }), 'close', 'a short leftward flick');
    assert.equal(drawerDragOutcome({ dx: -FLICK_MIN_PX, width, velocity: FLICK_PX_PER_MS }), 'snap', 'a flick back to the right is no close');
    assert.equal(drawerDragOutcome({ dx: 0, width, velocity: -5 }), 'snap', 'no travel, no close');
    assert.equal(drawerDragOutcome({ dx: -100, width: 0, velocity: 0 }), 'snap', 'a drawer of no width is never closed by arithmetic');
    // The same rule as a sheet, on its side — so the two can never come to feel different.
    for (const [dx, velocity] of [[-10, 0], [-80, 0], [-20, -1], [-11, -1], [-30, 0.2]]) {
        assert.equal(drawerDragOutcome({ dx, width, velocity }), dragOutcome({ dy: -dx, height: width, velocity: -velocity }));
    }
});

// ── THE WIRING: `wireDrawerDrag` on a drawer and its dim, a pointer at a time ──────────────────────────────────────
describe('wireDrawerDrag — a finger on the open drawer', () => {
    /** The page's visual viewport: its zoom, and the resize listener the module adds ONCE per page. */
    const viewport = { scale: 1, /** @type {(() => void)[]} */ resize: [], addEventListener(/** @type {string} */ t, /** @type {() => void} */ f) { if (t === 'resize') viewport.resize.push(f); } };
    /** @type {any} */ let doc, panel, overlay, pill, search;
    let open = true, closes = 0;
    /** @type {(() => void)|null} */ let restore = null;
    beforeEach(() => {
        /** @type {any} */ (globalThis).visualViewport = viewport;
        viewport.scale = 1;
        const { document, window } = domFrom('<div id="dim"></div><nav id="drawer"><a id="pill" href="./admin.html">Admin</a><input id="search"></nav>');
        restore = installDom(document, window);
        doc = document;
        panel = document.getElementById('drawer'); overlay = document.getElementById('dim');
        pill = document.getElementById('pill'); search = document.getElementById('search');
        Object.defineProperty(panel, 'offsetWidth', { value: 288 });
        open = true; closes = 0;
        wireDrawerDrag({ panel, overlay, isOpen: () => open, close: () => { closes++; open = false; } });
    });
    afterEach(() => { restore?.(); restore = null; delete /** @type {any} */ (globalThis).visualViewport; });

    /** Fire one pointer event. @param {any} on @param {string} type @param {Record<string, any>} at */
    function fire(on, type, at) {
        const e = new Event(type, { bubbles: true, cancelable: true });
        Object.assign(e, { pointerId: 1, isPrimary: true, pointerType: 'touch', button: 0, buttons: 1, clientX: 300, clientY: 200, ...at });
        Object.defineProperty(e, 'timeStamp', { value: at.t ?? 0 });
        on.dispatchEvent(e);
        return e;
    }
    /** A finger down at x=300 on `on`, moved to each x in `xs` 20 ms apart, and let go. @returns {number} when it let go */
    function swipe(/** @type {any} */ on, /** @type {number[]} */ xs, { ys = /** @type {number[]} */ ([]), end = 'pointerup', step = 20 } = {}) {
        fire(on, 'pointerdown', { t: 0 });
        xs.forEach((x, i) => fire(on, 'pointermove', { clientX: x, clientY: 200 + (ys[i] ?? 0), t: (i + 1) * step }));
        const t = (xs.length + 1) * step;
        fire(on, end, { clientX: xs.at(-1) ?? 300, t });
        return t;
    }
    /** A click on the pill at `t` — a mouse's (detail 1) unless said. @returns {boolean} whether it was swallowed */
    function click(/** @type {number} */ t, detail = 1) {
        const e = new Event('click', { bubbles: true, cancelable: true });
        Object.assign(e, { detail });
        Object.defineProperty(e, 'timeStamp', { value: t });
        pill.dispatchEvent(e);
        return e.defaultPrevented;
    }

    test('a slow drag past a quarter of the width closes the drawer, once', () => {
        swipe(panel, [290, 260, 230, 200]);   // 100 px left of 288, slowly: past a quarter
        assert.equal(closes, 1);
    });

    test('a slow drag short of a quarter snaps back: nothing closes, and the drag gives back what it changed', () => {
        fire(panel, 'pointerdown', { t: 0 });
        fire(panel, 'pointermove', { clientX: 270, t: 200 });
        fire(panel, 'pointermove', { clientX: 240, t: 400 });   // 60 px: under a quarter of 288
        assert.equal(panel.classList.contains('is-dragging'), true, 'the drawer did not follow the finger');
        assert.equal(overlay.classList.contains('is-dragging'), true);
        assert.equal(panel.style.getPropertyValue('--drawer-drag'), '60px');
        assert.equal(overlay.style.opacity, String(1 - 60 / 288), 'the dim did not fade with the drawer');
        fire(panel, 'pointerup', { clientX: 240, t: 1400 });
        assert.equal(closes, 0, 'a short, slow drag closed the drawer');
        assert.equal(panel.classList.contains('is-dragging'), false, 'the drawer kept no transition, so it cannot snap back');
        assert.equal(overlay.classList.contains('is-dragging'), false);
        assert.equal(panel.style.getPropertyValue('--drawer-drag'), '');
        assert.equal(overlay.style.opacity, '');
    });

    test('a short quick flick closes it — the speed is measured over the last moves', () => {
        swipe(panel, [295, 285, 270], { step: 10 });   // 30 px in 30 ms: a flick
        assert.equal(closes, 1, 'a flick left did not close the drawer');
    });

    test('a slow drag that ends in a quick flick closes — the speed is read from the last 100 ms, not the whole drag', () => {
        fire(panel, 'pointerdown', { t: 0 });
        fire(panel, 'pointermove', { clientX: 290, t: 200 });
        fire(panel, 'pointermove', { clientX: 280, t: 500 });
        fire(panel, 'pointermove', { clientX: 270, t: 1000 });
        fire(panel, 'pointermove', { clientX: 260, t: 1010 });
        fire(panel, 'pointermove', { clientX: 245, t: 1020 });   // 25 px in 20 ms at the end; 55 px in all, under a quarter
        fire(panel, 'pointerup', { clientX: 245, t: 1020 });
        assert.equal(closes, 1, 'the flick at the end was averaged away over the whole slow drag');
    });

    test('a finger held still before it lets go is no flick', () => {
        fire(panel, 'pointerdown', { t: 0 });
        fire(panel, 'pointermove', { clientX: 285, t: 10 });
        fire(panel, 'pointermove', { clientX: 270, t: 20 });
        fire(panel, 'pointerup', { clientX: 270, t: 600 });   // held, then lifted
        assert.equal(closes, 0, 'a drag held still was read as a flick');
    });

    test('the drag starts only past the slop: 9 px is a tap\'s jitter, 10 px is a drag', () => {
        fire(panel, 'pointerdown', { t: 0 });
        fire(panel, 'pointermove', { clientX: 291, t: 10 });
        assert.equal(panel.classList.contains('is-dragging'), false, 'a 9 px jitter started a drag');
        fire(panel, 'pointermove', { clientX: 290, t: 20 });
        assert.equal(panel.classList.contains('is-dragging'), true, 'a 10 px move was not a drag');
        fire(panel, 'pointercancel', { t: 30 });
    });

    test('a scroll is the browser\'s for the rest of that touch, however far left it later goes — the drawer never moves under it', () => {
        fire(panel, 'pointerdown', { t: 0 });
        fire(panel, 'pointermove', { clientX: 298, clientY: 220, t: 20 });   // down: the list scrolls
        fire(panel, 'pointermove', { clientX: 150, clientY: 260, t: 40 });
        fire(panel, 'pointermove', { clientX: 100, clientY: 260, t: 60 });
        assert.equal(panel.style.getPropertyValue('--drawer-drag'), '', 'the drawer slid under a scroll');
        assert.equal(overlay.style.opacity, '', 'the dim faded under a scroll');
        fire(panel, 'pointerup', { clientX: 100, t: 80 });
        assert.equal(closes, 0, 'a scroll that drifted left closed the drawer');
        assert.equal(panel.classList.contains('is-dragging'), false);
    });

    test('dragged back to the right past where it started, the drawer stops fully out — it never slides further open', () => {
        fire(panel, 'pointerdown', { t: 0 });
        fire(panel, 'pointermove', { clientX: 280, t: 20 });
        fire(panel, 'pointermove', { clientX: 340, t: 40 });
        assert.equal(panel.style.getPropertyValue('--drawer-drag'), '0px');
        assert.equal(overlay.style.opacity, '1');
        fire(panel, 'pointerup', { clientX: 340, t: 60 });
        assert.equal(closes, 0);
    });

    test('a drag on the dim behind closes it as well', () => {
        swipe(overlay, [290, 250, 200, 150]);
        assert.equal(closes, 1);
    });

    test('a cancelled pointer never closes, and gives the drawer back', () => {
        swipe(panel, [290, 250, 200, 150], { end: 'pointercancel' });
        assert.equal(closes, 0, 'a cancelled touch closed the drawer');
        assert.equal(panel.classList.contains('is-dragging'), false);
    });

    test('the drag\'s OWN capture ending cancels it — a pill\'s capture lost as the drag takes over does not', () => {
        fire(panel, 'pointerdown', { t: 0 });
        fire(panel, 'pointermove', { clientX: 250, t: 20 });
        fire(pill, 'lostpointercapture', { t: 25 });         // the pill's capture, lost to the drag: bubbles up
        assert.equal(panel.classList.contains('is-dragging'), true, 'the pill\'s lost capture ended the drag');
        fire(panel, 'pointermove', { clientX: 150, t: 200 });
        fire(panel, 'lostpointercapture', { t: 210 });       // the drawer's own
        assert.equal(panel.classList.contains('is-dragging'), false, 'the drag outlived its own capture');
        fire(panel, 'pointerup', { clientX: 150, t: 220 });
        assert.equal(closes, 0);
    });

    test('nothing is dragged on a closed drawer, by a second finger, by a mouse\'s other button, or from inside a field', () => {
        open = false;
        swipe(panel, [290, 200, 100]);                       // a drawer not open (a rail, or already closing)
        open = true;
        fire(panel, 'pointerdown', { t: 0, isPrimary: false });   // a second finger
        fire(panel, 'pointermove', { clientX: 100, t: 20, isPrimary: false });
        fire(panel, 'pointerup', { clientX: 100, t: 400, isPrimary: false });
        assert.equal(closes, 0, 'a closed drawer, or a second finger, was dragged');
        swipe(panel, [290, 200, 100]);
        assert.equal(closes, 1, 'premise: a primary touch does close');
        open = true; closes = 0;
        fire(panel, 'pointerdown', { t: 0, pointerType: 'mouse', button: 2 });
        fire(panel, 'pointermove', { clientX: 100, t: 20, pointerType: 'mouse' });
        fire(panel, 'pointerup', { clientX: 100, t: 400, pointerType: 'mouse' });
        swipe(search, [290, 200, 100]);
        assert.equal(closes, 0, 'a right-button drag, or a drag across the search box\'s text, closed the drawer');
    });

    test('a drawer closed under the finger (Escape, Back) ends the drag without a second close', () => {
        fire(panel, 'pointerdown', { t: 0 });
        fire(panel, 'pointermove', { clientX: 200, t: 20 });
        open = false;   // Back closed it
        fire(panel, 'pointermove', { clientX: 100, t: 40 });
        assert.equal(panel.classList.contains('is-dragging'), false, 'the drawer stayed under the finger after it had closed');
        fire(panel, 'pointerup', { clientX: 100, t: 60 });
        assert.equal(closes, 0, 'a second close would undo the first one\'s lock');
    });

    test('…and closed between the last move and the release, it is not closed again', () => {
        fire(panel, 'pointerdown', { t: 0 });
        fire(panel, 'pointermove', { clientX: 200, t: 20 });
        fire(panel, 'pointermove', { clientX: 100, t: 40 });
        open = false;
        fire(panel, 'pointerup', { clientX: 100, t: 60 });
        assert.equal(closes, 0);
    });

    test('the click a drag\'s release sends is swallowed for 500 ms — a swipe from a pill never also opens its page', () => {
        const t = swipe(panel, [290, 280, 270, 260], { step: 200 });   // a slow, short drag: it snaps back
        assert.equal(closes, 0, 'premise');
        assert.equal(click(t + 500), true, 'the release opened the page under the finger');
        assert.equal(click(t + 501), false, 'a later click was swallowed too');
    });

    test('…but not a key\'s click, and not past 500 ms, and only once', () => {
        let t = swipe(panel, [290, 280, 270, 260], { step: 200 });
        assert.equal(click(t + 10, 0), false, 'Enter on a pill after a drag did nothing');
        t = swipe(panel, [290, 280, 270, 260], { step: 200 });
        assert.equal(click(t + 501), false, 'a click long after the drag was swallowed');
        t = swipe(panel, [290, 280, 270, 260], { step: 200 });
        assert.equal(click(t + 10), true, 'premise');
        assert.equal(click(t + 20), false, 'a second, deliberate click was swallowed as well');
    });

    test('a tap is a tap: no drag, no swallowed click', () => {
        fire(panel, 'pointerdown', { t: 0 });
        fire(panel, 'pointerup', { t: 80 });
        assert.equal(click(90), false);
    });

    test('nothing in the drawer is dragged by the browser — a mouse can swipe from a link', () => {
        const e = new Event('dragstart', { bubbles: true, cancelable: true });
        pill.dispatchEvent(e);
        assert.equal(e.defaultPrevented, true);
    });

    test('zoomed in, the swipe stands down and the page wears drawer-zoomed, so a sideways pan is the reader\'s', () => {
        assert.equal(viewport.resize.length, 1, 'premise: the zoom is watched once per page, however often the drawer is wired');
        viewport.scale = 2;
        viewport.resize.forEach(f => f());
        assert.equal(doc.documentElement.classList.contains('drawer-zoomed'), true, 'the page took a zoomed reader\'s sideways pan');
        swipe(panel, [290, 200, 100]);
        assert.equal(closes, 0, 'a zoomed reader\'s pan closed the drawer');
        viewport.scale = 1;
        viewport.resize.forEach(f => f());
        assert.equal(doc.documentElement.classList.contains('drawer-zoomed'), false);
    });

    // ── What the swipe does to the page round it (test audit, 22 Dec 2026): each of these lines could be deleted
    //    from drawer-drag.js with this file green. ──
    test('once a move is a drag, the element the finger went down on keeps the pointer — the drawer, or the dim', () => {
        /** @type {[string, number][]} */ const captured = [];
        panel.setPointerCapture = (/** @type {number} */ id) => captured.push(['drawer', id]);
        overlay.setPointerCapture = (/** @type {number} */ id) => captured.push(['dim', id]);
        fire(pill, 'pointerdown', { t: 0 });                       // down on a pill: the DRAWER holds it, not the pill
        fire(pill, 'pointermove', { clientX: 295, t: 10 });        // under the slop: nothing is held yet
        assert.deepEqual(captured, [], 'a tap\'s jitter took the pointer from the pill');
        fire(pill, 'pointermove', { clientX: 250, t: 20 });
        fire(pill, 'pointermove', { clientX: 200, t: 40 });
        assert.deepEqual(captured, [['drawer', 1]], 'held once, when the drag is decided');
        fire(panel, 'pointercancel', { t: 60 });
        fire(overlay, 'pointerdown', { t: 100, pointerId: 7 });
        fire(overlay, 'pointermove', { clientX: 250, t: 120, pointerId: 7 });
        assert.deepEqual(captured.at(-1), ['dim', 7]);
        fire(overlay, 'pointercancel', { t: 140, pointerId: 7 });
    });

    test('a swallowed click goes no further: the drawer\'s own click handling, and the page\'s, never hear it', () => {
        // The handlers a swipe must not set off are the drawer's delegated ones and the page's, registered after the
        // swipe. What this stand-in DOM cannot show is the CAPTURE phase (it runs a row's own listener before the
        // drawer's capturing one — measured), so that the swallow is heard before the row itself is
        // e2e/nav-drawer-swipe.spec.js's to prove, in a browser.
        let heard = 0;
        panel.addEventListener('click', () => { heard++; });
        doc.addEventListener('click', () => { heard++; });
        const t = swipe(panel, [290, 280, 270, 260], { step: 200 });
        assert.equal(click(t + 10), true, 'premise: the drag\'s click is swallowed');
        assert.equal(heard, 0, 'a swipe\'s click still ran the drawer\'s handlers — a swipe from a row would also press it');
        assert.equal(click(t + 20), false);
        assert.equal(heard, 2, 'premise: a click that is not a drag\'s reaches both');
    });

    test('a mouse that comes back with no button down is not dragging: the drawer is given back, and nothing closes', () => {
        fire(panel, 'pointerdown', { t: 0, pointerType: 'mouse' });
        fire(panel, 'pointermove', { clientX: 200, t: 20, pointerType: 'mouse', buttons: 1 });
        assert.equal(panel.classList.contains('is-dragging'), true, 'premise: a mouse drags');
        fire(panel, 'pointermove', { clientX: 150, t: 40, pointerType: 'mouse', buttons: 0 });   // released off the window
        assert.equal(panel.classList.contains('is-dragging'), false, 'the drawer followed a mouse with no button down');
        assert.equal(panel.style.getPropertyValue('--drawer-drag'), '');
        fire(panel, 'pointerup', { clientX: 150, t: 60, pointerType: 'mouse' });
        assert.equal(closes, 0);
    });

    test('a mouse drag drops the text it had begun to select; a finger selects nothing, so nothing is dropped', () => {
        let cleared = 0;
        const had = /** @type {any} */ (globalThis).getSelection;
        /** @type {any} */ (globalThis).getSelection = () => ({ removeAllRanges: () => { cleared++; } });
        try {
            swipe(panel, [290, 250, 200, 150], { end: 'pointercancel' });
            assert.equal(cleared, 0, 'a finger\'s drag');
            fire(panel, 'pointerdown', { t: 1000, pointerType: 'mouse' });
            fire(panel, 'pointermove', { clientX: 250, t: 1020, pointerType: 'mouse' });
            fire(panel, 'pointermove', { clientX: 200, t: 1040, pointerType: 'mouse' });
            assert.equal(cleared, 1, 'once, as the drag begins');
            fire(panel, 'pointercancel', { t: 1060, pointerType: 'mouse' });
        } finally { /** @type {any} */ (globalThis).getSelection = had; }
    });

    test('each press is read afresh: a tap after a drag is a tap, and its click is the page\'s', () => {
        const t = swipe(panel, [290, 280, 270, 260], { step: 200 });   // a drag that snapped back
        assert.equal(closes, 0, 'premise');
        fire(panel, 'pointerdown', { t: t + 1000 });
        fire(panel, 'pointerup', { t: t + 1050 });
        assert.equal(click(t + 1060), false, 'the tap after a drag was taken for another drag, and its click swallowed');
        // …and the next press waits for the slop again, as the first did.
        fire(panel, 'pointerdown', { t: t + 2000 });
        fire(panel, 'pointermove', { clientX: 295, t: t + 2010 });
        assert.equal(panel.classList.contains('is-dragging'), false, 'a 5 px jitter was a drag, because the last touch was one');
        fire(panel, 'pointerup', { clientX: 295, t: t + 2020 });
    });

    test('a drawer or a dim that is not there is not wired, and throws nothing', () => {
        assert.doesNotThrow(() => wireDrawerDrag({ panel: null, overlay, isOpen: () => true, close: () => {} }));
        assert.doesNotThrow(() => wireDrawerDrag({ panel, overlay: null, isOpen: () => true, close: () => {} }));
    });
});
