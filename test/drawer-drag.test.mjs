// @ts-check
// @lane unit
/**
 * drawer-drag.test.mjs — the menu drawer's swipe to close (drawer-drag.js): which moves are the drawer's, and what a
 * release does. The wiring — a real finger on the real drawer, its Back entry, a pill swiped from — is driven in
 * e2e/nav-drawer-swipe.spec.js.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DRAWER_SLOP_PX, drawerGesture, drawerDragOutcome } from '../drawer-drag.js';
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
