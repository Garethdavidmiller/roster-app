// @lane hygiene
// overlay-focus.js: the page behind an open dialog is out of reach (`inert`), and comes back. What a browser then refuses
// to focus or read is its own; every pop-up in the app is opened for real in e2e/accessibility.spec.js.

import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { domFrom, installDom } from './fake-dom.mjs';

const { document: page, window: view } = domFrom();
installDom(page, view);
const g = /** @type {any} */ (globalThis);
/** What the module listens for, to let go of a surface that left without saying so. @type {Record<string, Function>} */
const heard = {};
page.addEventListener = (/** @type {string} */ type, /** @type {any} */ fn) => { heard[type] = fn; };
g.window = { addEventListener: (/** @type {string} */ type, /** @type {any} */ fn) => { heard[type] = fn; } };
/** The layers a test gives its surfaces, by id. @type {Record<string, string>} */ let layer = {};
g.getComputedStyle = (/** @type {Element} */ el) => ({ zIndex: layer[el.id] ?? 'auto' });

g.window.matchMedia = () => ({ matches: true });   // less movement: a close is at once
g.window.scrollTo = () => {};
g.history = { pushState() {}, back() {}, state: null };
g.requestAnimationFrame = (/** @type {Function} */ fn) => fn();

const { holdPageBehind } = await import('../overlay-focus.js');
const { createLightbox } = await import('../overlay.js');

const $ = (/** @type {string} */ id) => /** @type {any} */ (page.getElementById(id));
/** The ids out of reach, in document order. */
const out = () => [...page.querySelectorAll('[id]')].filter(el => /** @type {any} */ (el).inert).map(el => el.id).join(' ');
/** Take it off the screen, as a class would. @param {string} id */
const hide = (id) => { $(id).getClientRects = () => []; };

beforeEach(() => {
    heard.pageshow?.();
    layer = {};
    page.body.innerHTML = `<header id="head"></header><div id="say" aria-live="polite"></div>
        <main id="main"><div id="card"></div><div id="inside" aria-modal="true"></div></main>
        <div id="bar" aria-live="polite"><button>Save</button></div><div id="veil"></div>
        <div id="one" aria-modal="true"></div><div id="two" aria-modal="true"></div>`;
    for (const el of /** @type {any[]} */ ([...page.querySelectorAll('[id]')])) { el.inert = false; el.getClientRects = () => [{}]; }
    for (const id of ['inside', 'one', 'two']) hide(id);
});
/** Put a surface on screen and hold the page behind it. @param {string} id @param {string[]} beside */
const open = (id, ...beside) => { $(id).getClientRects = () => [{}]; return holdPageBehind($(id), ...beside.map($)); };

describe('the page behind an open dialog', () => {
    test('all of it is out of reach but a line that only announces — and all of it comes back', () => {
        const letGo = open('one');
        assert.equal(out(), 'head main bar veil two', 'a bar with a button in it is not a line that only announces');
        letGo();
        assert.equal(out(), '');
        letGo();
        assert.equal(out(), '', 'letting go twice is nothing');
    });

    test('what belongs to a surface stays with it: the menu\'s backdrop is tapped to close it', () => {
        open('one', 'veil')();
        const letGo = open('one', 'veil');
        assert.equal(out(), 'head main bar two');
        letGo();
    });

    test('a dialog INSIDE the page: what is beside it at every level, never what holds it', () => {
        const letGo = open('inside');
        assert.equal(out(), 'head card bar veil one two');
        letGo();
    });

    test('one dialog over another: only the top one, then the one beneath, then the page — whichever goes first', () => {
        const first = open('one'), second = open('two');
        assert.match(out(), /\bone\b/, 'the dialog underneath could still be read');
        second(); hide('two');
        assert.equal($('one').inert, false);
        assert.equal($('main').inert, true, 'the page came back while a dialog was still over it');
        const again = open('two');
        first(); hide('one');
        assert.equal($('two').inert, false, 'the one still open went out of reach');
        assert.equal($('main').inert, true);
        again();
        assert.equal(out(), '');
    });

    test('the top one is the one PAINTED on top, not the last to open', () => {
        layer = { one: '9000', two: '8000' };
        const a = open('one'), b = open('two');
        assert.equal($('one').inert, false, 'the dialog the reader is looking at went dead');
        assert.equal($('two').inert, true);
        a(); b();
    });

    test('an open dialog nobody registered is never switched off (the splash\'s "Try again")', () => {
        $('two').getClientRects = () => [{}];
        const letGo = open('one');
        assert.equal($('two').inert, false);
        letGo();
    });

    test('what another module holds is left to it', () => {
        $('card').inert = true; $('head').inert = true;
        open('one')();
        assert.deepEqual([$('card').inert, $('head').inert], [true, true]);
    });

    // A page left out of reach is dead: no tap, no key, no way back but closing the app.
    for (const [how, go] of /** @type {Array<[string, () => void]>} */ ([['removed', () => $('one').remove()], ['hidden', () => hide('one')], ['hidden from a screen reader', () => $('one').setAttribute('aria-hidden', 'true')]])) {
        test(`a dialog ${how} without a word: the next press, key or return to the page frees it`, () => {
            for (const kind of ['pointerdown', 'keydown', 'pageshow']) {
                if (!$('one')) page.body.append(Object.assign(page.createElement('div'), { id: 'one' }));
                $('one').removeAttribute('aria-hidden');
                open('one');
                assert.equal($('main').inert, true, 'premise');
                heard[kind]();
                assert.equal($('main').inert, true, `a ${kind} with the dialog still up let the page back`);
                go();
                heard[kind]();
                assert.equal($('main').inert, false, `the page stayed dead after a ${kind}`);
            }
        });
    }

    // Focus is refused by a control that is out of reach, so a close that handed it back first would drop it on <body>.
    test('every `createLightbox` pop-up holds the page, and gives it back BEFORE the focus', () => {
        $('main').innerHTML = '<button id="opener">Open</button>';
        $('one').innerHTML = '<div id="panel" tabindex="-1"><button id="shut">Close</button></div>';
        $('one').getClientRects = () => ($('one').classList.contains('visible') ? [{}] : []);
        $('opener').focus();
        const lb = createLightbox({ overlay: $('one'), content: $('panel'), closeBtn: $('shut') });
        lb.open();
        assert.equal($('main').inert, true, 'a screen reader could still read the page behind it');
        /** @type {boolean[]} */ const refused = [];
        $('opener').focus = () => { refused.push($('main').inert); };
        lb.close();
        assert.deepEqual(refused, [false], 'the focus was handed to a control still out of reach, or to nothing');
        assert.equal(out(), '');
    });

    test('a surface not on the page holds nothing', () => {
        holdPageBehind(page.createElement('div'))();
        assert.equal(out(), '');
    });
});
