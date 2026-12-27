// @ts-check
// @lane unit
/**
 * operations-reports.js — what the three reporting cards share, each piece the ONE spelling of its job.
 *
 * - `reportHeading`: the rank is the caller's to state (a hand-built heading once announced itself at the wrong
 *   rank), and the label is TEXT, so an id any signed-in session can write is drawn as written, never as markup
 *   and never double-escaped.
 * - `metaFor`: a table's OWN entry only — "constructor" is not a page.
 * - `OPEN_META`: every guide row is the drawer's own (`NAV_GUIDES`), never a hand copy beside it.
 * - `monthLabel`: one parser for "2026-09", with or without the year.
 * - `cardLoadError`: a keyboard press on "Try again" leaves the focus on the card, not on <body>; the message
 *   takes its colour from the `.card-load-error` class, not an inline style.
 *
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/operations-reports.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { domFrom, installDom } from './fake-dom.mjs';

/** A stand-in element with the little the helpers use. @param {string} tag */
function fakeEl(tag) {
    /** @type {any} */
    const el = {
        tagName: tag.toUpperCase(), children: /** @type {any[]} */ ([]), attrs: /** @type {Record<string,string>} */ ({}),
        className: '', textContent: '', tabIndex: 0, style: {}, listeners: /** @type {Function[]} */ ([]),
        _disabled: false,
        get disabled() { return el._disabled; },
        set disabled(/** @type {boolean} */ v) { el._disabled = v; if (v && doc.activeElement === el) doc.activeElement = doc.body; },
        set innerHTML(/** @type {string} */ _v) { el.children = []; },
        append(/** @type {any[]} */ ...cs) { el.children.push(...cs); },
        appendChild(/** @type {any} */ c) { el.children.push(c); return c; },
        setAttribute(/** @type {string} */ k, /** @type {string} */ v) { el.attrs[k] = String(v); },
        addEventListener(/** @type {string} */ _t, /** @type {Function} */ fn) { el.listeners.push(fn); },
        click() { el.listeners.forEach((/** @type {Function} */ fn) => fn()); },
        focus() { doc.activeElement = el; },
        contains(/** @type {any} */ n) { return n === el || el.children.includes(n); },
    };
    return el;
}
/** @type {any} */
const doc = { body: { tagName: 'BODY' }, activeElement: null, createElement: fakeEl };
doc.activeElement = doc.body;
/** @type {any} */ (globalThis).document = doc;

const { reportHeading, metaFor, OPEN_META, PAGE_META, monthLabel, cardLoadError, retryIfFailed, keepPlace } = await import('../operations-reports.js');
const { NAV_INFORMATION, NAV_GUIDES, NAV_TRAVEL_SITES } = await import('../nav-destinations.js');

test('a heading is the rank the caller states, with the class that rank wears', () => {
    const section = reportHeading(4, '🔑', 'Signing in');
    assert.equal(section.tagName, 'H4');
    assert.equal(section.className, 'speed-subhead');
    const sub = reportHeading(5, '📑', 'By page', { rule: true });
    assert.equal(sub.tagName, 'H5');
    assert.equal(sub.className, 'speed-subhead speed-subhead--sub speed-subhead--rule');
    assert.equal(reportHeading(4, '📄', 'Opening pages', { rule: true }).className, 'speed-subhead speed-subhead--rule');
});

test('a heading\'s emoji is hidden from screen readers and its words are text, as written — an id is never markup', () => {
    const hostile = '<img src=x onerror=alert(1)>';
    const h = reportHeading(4, '🔍', `A closer look — ${hostile}`);
    const [icon, words] = /** @type {any} */ (h).children;
    assert.equal(icon.attrs['aria-hidden'], 'true');
    assert.equal(icon.textContent, '🔍');
    assert.equal(words.textContent, `A closer look — ${hostile}`, 'set as text, and not escaped a second time');
    assert.equal(/** @type {any} */ (h).children.at(-1), words, 'the words are the last child, so a month can be rewritten');
});

test('metaFor reads a table\'s own entries only', () => {
    assert.deepEqual(metaFor(PAGE_META, 'paycalc'), { emoji: PAGE_META.paycalc.emoji, label: 'Pay Calculator' });
    // The retired Trains page keeps a row while its December views are still read (v30.28): never a bare "trains".
    assert.deepEqual(metaFor(PAGE_META, 'trains'), { emoji: '🚆', label: 'Trains (archived)' });
    // The retired Overtime page has NO row: the owner's decision (it was archived on 4 Dec 2026), so ask before giving it a name.
    assert.equal(metaFor(PAGE_META, 'overtime'), null);
    for (const id of ['constructor', 'toString', '__proto__', 'nope']) assert.equal(metaFor(PAGE_META, id), null, id);
    assert.equal(metaFor(PAGE_META, null), null);
    assert.equal(metaFor(PAGE_META, undefined), null);
});

test('every guide, Travel link and document in OPEN_META is the drawer\'s own icon and label', () => {
    for (const g of NAV_GUIDES) assert.deepEqual(OPEN_META[g.openId], { emoji: g.icon, label: g.label }, g.openId);
    const guides = Object.keys(OPEN_META).filter(id => id.startsWith('guide-'));
    assert.deepEqual(guides.sort(), NAV_GUIDES.map(g => g.openId).sort());
    // The Travel links the same way: each row the drawer's own, and no row the drawer does not draw.
    for (const l of NAV_TRAVEL_SITES) assert.deepEqual(OPEN_META[l.openId], { emoji: l.icon, label: l.label }, l.openId);
    assert.deepEqual(Object.keys(OPEN_META).filter(id => id.startsWith('train-')).sort(), NAV_TRAVEL_SITES.map(l => l.openId).sort());
    for (const d of NAV_INFORMATION) assert.deepEqual(OPEN_META[d.id], { emoji: d.icon, label: d.label }, d.id);
});

test('monthLabel: the month and year, the month alone, and anything else as it came', () => {
    assert.equal(monthLabel('2026-09'), 'September 2026');
    assert.equal(monthLabel('2026-09', { year: false }), 'September');
    assert.equal(monthLabel('not a month'), 'not a month');
});

test('"Try again" pressed from the keyboard moves the focus to the card before the button disables itself', () => {
    const content = fakeEl('div');
    let retried = 0;
    cardLoadError(content, 'Couldn’t load the usage figures — check your connection.', () => { retried++; });
    const [msg, btn] = content.children;
    assert.equal(msg.textContent, 'Couldn’t load the usage figures — check your connection.');
    // Its colour is the stylesheet's `.card-load-error` (operations-accounts.css), never an inline style.
    assert.match(msg.className, /\bcard-load-error\b/);
    assert.deepEqual(msg.style, {}, 'no inline style: the class carries the colour');
    btn.focus();
    btn.click();
    assert.equal(retried, 1);
    assert.equal(btn.disabled, true);
    assert.equal(doc.activeElement, content, 'the focus fell to <body>');
    assert.equal(content.tabIndex, -1, 'the card takes the focus from code only');
    assert.equal(content.attrs['aria-busy'], 'true');
});

test('"Try again" tapped with the focus elsewhere moves nobody\'s focus', () => {
    const content = fakeEl('div');
    cardLoadError(content, 'Couldn’t load the app’s speed — check your connection.', () => {});
    const elsewhere = fakeEl('input');
    elsewhere.focus();
    content.children[1].click();
    assert.equal(doc.activeElement, elsewhere);
    assert.equal(content.tabIndex, 0);
});

// A card that failed stayed failed until its button was pressed, though the signal had come back with the reader.
test('retryIfFailed asks again for a card showing its failure, once, and leaves the keyboard on its button; a card that loaded is not read again', () => {
    const { document, window } = domFrom('<div id="usage"></div><div id="speed"><p>12 opens</p></div>');
    const off = installDom(document, window);
    try {
        const usage = /** @type {any} */ (document.getElementById('usage'));
        let asked = 0;
        const fail = () => cardLoadError(usage, 'Couldn’t load.', () => { asked++; });
        fail();
        usage.querySelector('button').focus();
        retryIfFailed('usage'); retryIfFailed('usage');
        assert.equal(asked, 1, 'a second return to the tab asked twice at once');
        assert.equal(usage.getAttribute('aria-busy'), 'true');
        fail();   // still no signal
        assert.equal(document.activeElement, usage.querySelector('button'), 'the redraw took the keyboard off Try again');
        retryIfFailed('usage');
        assert.equal(asked, 2);
        retryIfFailed('speed'); retryIfFailed('nowhere');
        assert.equal(asked, 2);
    } finally { off(); }
});

// Over a redraw nobody asked for (a return to the tab), the reader keeps their place.
test('keepPlace: opened Details and the focused control come back to the same row; focus moved elsewhere is left alone', () => {
    const { document } = domFrom('<div id="list"></div><button id="away">x</button>');
    const list = /** @type {any} */ (document.getElementById('list'));
    const draw = (/** @type {string[]} */ ids) => { list.innerHTML = ids.map(i => `<div data-row="${i}"><details><summary>Details</summary></details><button>Copy</button></div>`).join(''); };
    /** @type {any} */ let active = document.body;
    Object.defineProperty(document, 'activeElement', { get: () => active, configurable: true });
    const was = /** @type {any} */ (globalThis).document;
    /** @type {any} */ (globalThis).document = document;
    const focusable = () => { for (const b of list.querySelectorAll('button, summary')) /** @type {any} */ (b).focus = () => { active = b; }; };
    try {
        draw(['a', 'b']);
        list.querySelectorAll('details')[1].open = true;
        active = list.querySelectorAll('button')[1];
        let putBack = keepPlace(list);
        draw(['new', 'b', 'a']); focusable(); active = document.body;
        putBack();
        assert.deepEqual([...list.querySelectorAll('details')].map((/** @type {any} */ d) => !!d.open), [false, true, false], 'by row, not by position');
        assert.equal(active.closest('[data-row]').getAttribute('data-row'), 'b');
        assert.equal(active.textContent, 'Copy', 'the same control of it');

        putBack = keepPlace(list);
        draw(['b']); focusable(); active = document.getElementById('away');
        putBack();
        assert.equal(active.id, 'away', 'the reader has moved on');

        active = list.querySelector('button'); putBack = keepPlace(list);
        draw(['z']); focusable(); active = document.body;
        putBack();
        assert.equal(active, document.body, 'a row that has gone takes its place with it');
    } finally { /** @type {any} */ (globalThis).document = was; }
});
