// @ts-check
// @lane hygiene
/**
 * place-landing.test.mjs — arriving at a place the menu's search named (card-collapse.js): a card is opened, never
 * toggled shut; a button is pressed once; a card its page has not drawn is brought, or nothing happens at all.
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { domFrom, installDom } from './fake-dom.mjs';

const { document, window } = domFrom(`
  <div class="card" id="folded"><div class="card-header card-header-toggle" id="foldedHead"><button aria-expanded="false" aria-controls="foldedBody">▾</button></div><div id="foldedBody"></div></div>
  <div class="card" id="plain"></div>
  <div class="card" id="unseen" data-hidden><div class="card-header card-header-toggle" id="unseenHead"><button aria-expanded="false" aria-controls="unseenBody"></button></div><div id="unseenBody"></div></div>
  <button id="alBtn" data-place="leave">AL</button>`);
installDom(document, window);
// linkedom lays nothing out: what is drawn is said here, by an attribute.
const g = /** @type {any} */ (globalThis);
/** @type {string[]} */ let seen = [];
for (const el of /** @type {any[]} */ ([...document.querySelectorAll('body *, body > *, [id]')])) {
    el.getClientRects = () => (el.hasAttribute('data-hidden') ? [] : [{}]);
    el.scrollIntoView = () => { seen.push(`scroll ${el.id}`); };
}
const frames = /** @type {Array<() => void>} */ ([]);
g.requestAnimationFrame = (/** @type {() => void} */ fn) => { frames.push(fn); return 1; };
const settle = () => { while (frames.length) frames.shift()?.(); };
const location = { hash: '', pathname: '/x.html', search: '' };
/** @type {Map<string, () => void>} */ const heard = new Map();
g.window = { location, matchMedia: () => ({ matches: true }), addEventListener: (/** @type {string} */ e, /** @type {() => void} */ fn) => heard.set(e, fn), removeEventListener: (/** @type {string} */ e) => heard.delete(e) };
/** The page growing, said here: every observer still watching is told. @type {Set<() => void>} */ const watching = new Set();
g.ResizeObserver = class { constructor(/** @type {() => void} */ fn) { this.fn = fn; } observe() { watching.add(this.fn); } disconnect() { watching.delete(this.fn); } };
const grow = () => watching.forEach(fn => fn());
g.history = { state: null, replaceState: (/** @type {any} */ _s, /** @type {string} */ _t, /** @type {string} */ url) => { seen.push(`address ${url}`); location.hash = ''; } };
const folded = /** @type {any} */ (document.querySelector('#folded button'));
folded.addEventListener('click', () => { folded.setAttribute('aria-expanded', folded.getAttribute('aria-expanded') === 'true' ? 'false' : 'true'); });
document.getElementById('alBtn')?.addEventListener('click', () => seen.push('press AL'));

const { openPlaceHere, placeOnPage, hasPlace, bringsPlace, landOnPlace } = await import('../card-collapse.js');

beforeEach(() => { heard.get('wheel')?.(); seen = []; location.hash = ''; folded.setAttribute('aria-expanded', 'false'); document.getElementById('unseen')?.setAttribute('data-hidden', ''); });

test('a folded card is opened and gone to; one already open is only gone to', () => {
    openPlaceHere('folded'); settle();
    assert.deepEqual([folded.getAttribute('aria-expanded'), seen], ['true', ['scroll folded']]);
    openPlaceHere('folded'); settle();
    assert.equal(folded.getAttribute('aria-expanded'), 'true', 'asking for an open card shut it');
});

test('a card near the foot is followed while it opens, for the page has not grown yet; the reader\'s first touch ends it', () => {
    openPlaceHere('folded'); settle();
    grow(); grow();
    assert.deepEqual(seen, ['scroll folded', 'scroll folded', 'scroll folded']);
    heard.get('touchstart')?.();
    grow();
    assert.equal(seen.length, 3, 'the page was moved under a reader');
    assert.deepEqual([watching.size, heard.size], [0, 0], 'something is still listening');
});

test('a button is pressed, once, and its fragment leaves the address, or a reload would press it again', () => {
    openPlaceHere('leave');
    assert.deepEqual(seen, ['press AL']);
    seen = []; location.hash = '#leave';
    landOnPlace();
    assert.deepEqual(seen, ['address /x.html', 'press AL']);
    // …and where the place is the one already on screen (Team View left open), there is nothing to press and the mark still goes.
    const b = /** @type {HTMLElement} */ (document.getElementById('alBtn'));
    delete b.dataset.place; b.dataset.placeShown = 'leave';
    try { seen = []; location.hash = '#leave'; landOnPlace(); assert.deepEqual(seen, ['address /x.html']); } finally { delete b.dataset.placeShown; b.dataset.place = 'leave'; }
});

test('a card the page is not showing is not a place there — until the page says how to bring it', () => {
    assert.deepEqual([placeOnPage('unseen'), hasPlace('unseen'), hasPlace('nowhere')], [null, false, false]);
    openPlaceHere('unseen'); settle();
    assert.deepEqual(seen, [], 'something was scrolled to that is not on the screen');
    bringsPlace('unseen', () => { seen.push('brought'); document.getElementById('unseen')?.removeAttribute('data-hidden'); });
    assert.equal(hasPlace('unseen'), true);
    openPlaceHere('unseen'); settle();
    assert.deepEqual(seen, ['brought', 'scroll unseen']);
    // Shown already, it is not brought again: that would change the payslip under somebody who had chosen one.
    seen = []; openPlaceHere('unseen'); settle();
    assert.deepEqual(seen, ['scroll unseen']);
});

test('an address naming nothing on the page, or nothing at all, does nothing', () => {
    landOnPlace();
    location.hash = '#nowhere'; landOnPlace();
    assert.deepEqual(seen, []);
    location.hash = '#plain'; landOnPlace();
    assert.deepEqual(seen, ['scroll plain']);
    landOnPlace();   // asked again when a late card arrives (Settings' install offer)
    assert.deepEqual(seen, ['scroll plain'], 'somebody already there was moved a second time');
});
