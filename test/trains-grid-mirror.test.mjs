// @lane unit
/**
 * trains-grid-mirror.test.mjs — the Trains grid's heads kept in view (trains-grid-mirror.js), on a real parsed page
 * (fake-dom.mjs): the sideways clamp for iOS's rubber band, what the copy is built from, that a render leaving the grid
 * as it was keeps the copy, and that tearing it down removes every listener and the copy itself.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/trains-grid-mirror.test.mjs
 *
 * Where the copy shows on a real screen, and that it never scrolls the page sideways, is e2e/trains.spec.js's (layout).
 */
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { domFrom, installDom } from './fake-dom.mjs';

/** The very same node — asserted without printing either: a failure that formats a DOM node prints the whole page.
 *  @param {unknown} actual @param {unknown} expected @param {string} [message] */
const isNode = (actual, expected, message) => assert.ok(actual === expected, message ?? 'not the node expected');

const { document, window } = domFrom('<div id="trPattern"></div>');
installDom(document, window);

// What a browser measures, stood in for: nothing is on screen, so the copy stays hidden — this file is about its life,
// not its place. Every listener the module adds or removes is recorded.
/** @type {any} */ (window).HTMLElement.prototype.getBoundingClientRect = () => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 });
/** @type {any} */ (globalThis).getComputedStyle = () => ({ top: '0px' });
/** @type {number[]} */ const frames = [];
/** @type {any} */ (globalThis).requestAnimationFrame = (/** @type {() => void} */ fn) => { frames.push(1); fn(); return frames.length; };
let observers = 0, disconnected = 0;
/** @type {any} */ (globalThis).ResizeObserver = class { constructor() { observers++; } observe() {} disconnect() { disconnected++; } };
/** @type {Map<string, Set<unknown>>} */ const onWindow = new Map();
/** @type {any} */ (globalThis).window = globalThis;
globalThis.addEventListener = (/** @type {string} */ type, /** @type {unknown} */ fn) => { (onWindow.get(type) ?? onWindow.set(type, new Set()).get(type))?.add(fn); };
globalThis.removeEventListener = (/** @type {string} */ type, /** @type {unknown} */ fn) => { onWindow.get(type)?.delete(fn); };

const { sideways, syncGridMirror } = await import('../trains-grid-mirror.js');
const { renderGrid } = await import('../trains-render.js');
const { stoppingGrid } = await import('../trains-stations.js');
const { TIMETABLES, STATIONS } = await import('../trains-data.js');

const host = /** @type {HTMLElement} */ (document.getElementById('trPattern'));
/** The grid as the page draws it (trains-cards.js → `renderPattern`): December's weekday grid from the real books, so a
 *  change to the heads' markup reaches this file the day it is made. */
const GRID = renderGrid(stoppingGrid(TIMETABLES.now.SX.dep), stoppingGrid(TIMETABLES.dec.SX.dep), 'dec', STATIONS);
/** Each column head the grid draws: its visible words, its screen reader's words and its route. */
const HEADS = [...domFrom(GRID).document.querySelectorAll('thead th')].slice(1).map(th => ({
    shown: [...th.querySelectorAll('span:not(.sr-only)')].map(n => n.textContent).join(''),
    spoken: th.querySelector('.sr-only')?.textContent ?? '', route: th.getAttribute('data-route') }));
const sticks = () => document.querySelectorAll('.tr-grid-stick');
const wrapListeners = new Map();
/** Record the scroll listeners on the grid's own box. @param {Element} wrap */
const watchWrap = (wrap) => {
    const set = new Set();
    wrapListeners.set(wrap, set);
    /** @type {any} */ (wrap).addEventListener = (/** @type {string} */ t, /** @type {unknown} */ fn) => set.add(`${t}`) && set.add(fn);
    /** @type {any} */ (wrap).removeEventListener = (/** @type {string} */ _t, /** @type {unknown} */ fn) => set.delete(fn);
};
/** Draw the grid afresh, as `setHTML` does when it changed. */
const drawGrid = () => { host.innerHTML = GRID; watchWrap(/** @type {Element} */ (host.querySelector('.tr-grid-wrap'))); };

beforeEach(() => { syncGridMirror(null); host.innerHTML = ''; observers = 0; disconnected = 0; });

describe('sideways: the copy slides only as far as the grid can really scroll', () => {
    test('a scroll reported past either end — iOS\'s rubber band — is held to the first or the last column', () => {
        assert.equal(sideways(-40, 900, 300), 0, 'pulled past the left edge');
        assert.equal(sideways(700, 900, 300), 600, 'pulled past the right edge');
        assert.equal(sideways(250, 900, 300), 250, 'in range: as reported');
        assert.equal(sideways(30, 200, 300), 0, 'a grid that fits does not slide');
    });
});

describe('the copy\'s life', () => {
    test('built from the real heads: hidden from a screen reader, one cell a column, the visible words only, the route kept', () => {
        drawGrid();
        syncGridMirror(host);
        assert.equal(sticks().length, 1);
        const stick = /** @type {HTMLElement} */ (sticks()[0]);
        assert.equal(stick.getAttribute('aria-hidden'), 'true');
        isNode(stick.nextElementSibling, host.querySelector('.tr-grid-wrap'), 'just above the grid');
        const cells = [...stick.querySelectorAll('.tr-grid-stick-row > div')];
        assert.ok(HEADS.length >= 2 && HEADS.every(h => h.shown && h.spoken && h.route), 'premise: every head has words, a screen reader\'s words and a route');
        assert.deepEqual(cells.map(c => c.textContent), HEADS.map(h => h.shown), 'the visible words, never the screen reader\'s');
        assert.deepEqual(cells.map(c => c.getAttribute('data-route')), HEADS.map(h => h.route));
        assert.equal(stick.querySelectorAll('button').length, 0, 'not a control');
        assert.equal(stick.querySelector('.tr-grid-stick-st')?.textContent, 'Station');
    });

    test('a render that left the grid as it was keeps the copy — the same element — and only asks for it to be placed again', () => {
        drawGrid();
        syncGridMirror(host);
        const stick = sticks()[0];
        const asked = frames.length;
        syncGridMirror(host);   // a press elsewhere on the grid view: setHTML skipped the unchanged grid
        assert.equal(sticks().length, 1);
        isNode(sticks()[0], stick, 'not rebuilt');
        assert.equal(frames.length, asked + 1, 'placed again on the next frame, not measured there and then');
        assert.equal(observers, 1, 'the swipe line\'s watch kept, not replaced');
    });

    test('a grid drawn afresh replaces the copy: one copy, the old one gone, its listeners with it', () => {
        drawGrid();
        syncGridMirror(host);
        const old = sticks()[0];
        const oldWrap = /** @type {Element} */ (host.querySelector('.tr-grid-wrap'));
        drawGrid();
        syncGridMirror(host);
        assert.equal(sticks().length, 1, 'one copy');
        assert.ok(sticks()[0] !== old, 'the new grid\'s');
        assert.equal(old.isConnected, false);
        assert.equal([...wrapListeners.get(oldWrap)].filter(x => typeof x === 'function').length, 0, 'the old box\'s scroll listener removed');
        assert.equal(disconnected, 1, 'the old swipe watch disconnected');
    });

    test('torn down with no grid: the copy and every listener go', () => {
        drawGrid();
        syncGridMirror(host);
        const wrap = /** @type {Element} */ (host.querySelector('.tr-grid-wrap'));
        assert.equal(onWindow.get('scroll')?.size, 1, 'premise: listening to the page\'s scroll');
        assert.equal(onWindow.get('resize')?.size, 1, 'and its size');
        syncGridMirror(null);   // another view
        assert.equal(sticks().length, 0);
        assert.equal(onWindow.get('scroll')?.size, 0);
        assert.equal(onWindow.get('resize')?.size, 0);
        assert.equal([...wrapListeners.get(wrap)].filter(x => typeof x === 'function').length, 0, 'the grid box\'s scroll');
        assert.equal(disconnected, 1, 'the swipe watch');
    });

    test('a view with fewer than two heads draws no copy', () => {
        host.innerHTML = '<div class="tr-grid-wrap"><table><thead><tr><th>Station</th></tr></thead></table></div>';
        syncGridMirror(host);
        assert.equal(sticks().length, 0);
    });
});
