// @ts-check
// @lane hygiene
// THE HAND-BUILT SELECTOR FAKE IS CAPPED, AND THE CAP ONLY FALLS (12 Dec 2026).
//
// A fake like `querySelector: sel => sel === '#x' ? box : null` is a private second copy of a page, and it answers
// only what its author thought to ask. The outside review of 12 Dec 2026 found a reconnect that threw away a password
// typed with Show on; the unit suite passed it, because its fake answered `input[type="password"]` whatever the box's
// type. A real DOM answers by the attribute, as the phone does — so new tests draw their page with test/fake-dom.mjs
// (a real parser and selector engine), ideally from the page's own markup, as page-session.test.mjs draws the sign-in
// card from login-markup.js.
//
// This counts the hand-built ones left. A test that ADDS one fails here; one that removes some lowers CAP in the same
// commit, which the second test insists on, so the number on this page is always the true one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const TEST_DIR = new URL('./', import.meta.url);
/** A selector compared by hand: `sel === '#x'`, `s === '.y'`, `q === 'input[…]'`. */
const HAND_FAKE = /\b(?:sel|selector|s|q|query)\s*===\s*['"`][#.[a-zA-Z]/g;
/** The count on 12 Dec 2026, after page-session.test.mjs moved to the real card (10 → 3). Lower it as fakes go. */
const CAP = 79;   // 90 → 80 (25 Dec 2026): the Notifications card, the leave and day panels and the week grid's row states are drawn in a real DOM. 91 → 90 (24 Dec 2026): the unread row's tag is tested in the real DOM. 92 → 91 (24 Dec 2026): the slow document read’s second, repeated test went. 93 → 92 (24 Dec 2026): the month heading’s test reads the sheet. 99 → 93 (23 Dec 2026): the Link Designer's tests went with its page. 100 → 99 (22 Dec 2026): the pulse's test looks for a rule by name no longer. 103 → 100 (22 Dec 2026): the header badge's test went with the badge. 104 → 103 (21 Dec 2026): print-notice.test.mjs draws each page's note in a real DOM. 105 → 104 (19 Dec 2026): paycalc-hpp.test.mjs reads the card's real id map (HPP_BLOCKS). 107 → 105 (18 Dec 2026): 107 → 105 (18 Dec 2026): login-overlay.test.mjs mounts the real sign-in card; doc-upload.test.mjs's `[data-uploading]` fake went with the attribute (`docUploadInFlight`)

const counts = readdirSync(TEST_DIR).filter(f => f.endsWith('.test.mjs') && f !== 'fake-dom-ratchet.test.mjs')
    .map(f => [f, (readFileSync(new URL(f, TEST_DIR), 'utf8').match(HAND_FAKE) ?? []).length])
    .filter(([, n]) => Number(n) > 0);
const total = counts.reduce((sum, [, n]) => sum + Number(n), 0);

test('no new hand-built selector fake: draw the page with test/fake-dom.mjs instead', () => {
    assert.ok(total <= CAP, `${total} hand-built selector comparisons, over the cap of ${CAP}. Draw the page in a real DOM `
        + `(test/fake-dom.mjs) rather than answering selectors by hand. Where they are:\n  `
        + counts.sort((a, b) => Number(b[1]) - Number(a[1])).map(([f, n]) => `${f}: ${n}`).join('\n  '));
});

test('the cap is the true count — lower it when fakes are removed', () => {
    assert.equal(total, CAP, `the hand-built selector fakes are down to ${total}: set CAP to ${total} in this file`);
});

// THE STAND-IN ITSELF answers as a browser does where linkedom leaves a gap (fake-dom.mjs's four behaviours): a
// stand-in that answers wrongly is the hand-built fake again, only harder to see.
test('test/fake-dom.mjs: a select reads and sets as a browser\'s, focus moves, and Option builds in the page', async () => {
    const { domFrom, installDom } = await import('./fake-dom.mjs');
    const { document } = domFrom('<select id="s"><option value="a">A</option><option value="b">B</option></select><button id="d" disabled></button><input id="i">');
    const s = /** @type {HTMLSelectElement} */ (document.getElementById('s'));
    assert.equal(s.value, 'a', 'nothing marked: the first option, as a browser shows it');
    assert.equal(s.selectedIndex, 0, 'and its place in the list');
    s.value = 'b';
    assert.equal(s.value, 'b');
    assert.equal(s.selectedIndex, 1);
    s.value = 'absent';
    assert.equal(s.value, '', 'set to a value it lacks: none');
    assert.equal(s.selectedIndex, -1, 'none has no place');
    s.selectedIndex = 0;
    assert.deepEqual([s.value, s.selectedIndex], ['a', 0], 'set by place, read by value');
    s.selectedIndex = 7;
    assert.deepEqual([s.value, s.selectedIndex], ['', -1], 'a place the list lacks: none');
    s.innerHTML = '<option value="c">C</option>';
    assert.equal(s.value, 'c', 'new options: the first again');
    /** @type {HTMLElement} */ (document.getElementById('i')).focus();
    assert.equal(document.activeElement?.id, 'i');
    /** @type {HTMLElement} */ (document.getElementById('d')).focus();
    assert.equal(document.activeElement?.id, 'i', 'a disabled control takes no focus');
    s.innerHTML = '<option value="x" selected>X</option><option value="y" selected>Y</option>';
    assert.deepEqual([s.value, s.selectedIndex], ['y', 1], 'two marked: the last');
    const i = /** @type {HTMLInputElement} */ (document.getElementById('i'));
    i.value = 'typed';
    assert.deepEqual([i.value, i.getAttribute('value'), document.querySelector('[value="typed"]')], ['typed', null, null], 'typed text is no attribute');
    // WHAT A BROWSER WILL NOT FOCUS KEEPS THE FOCUS WHERE IT WAS, and a blur gives it back to the body.
    const page = domFrom('<button id="on"></button><div id="plain"></div><div id="roving" tabindex="-1"></div><button id="hid" hidden></button><section inert><button id="inert"></button></section>'
        + '<div style="display:none"><a id="undrawn" href="#"></a></div><a id="noHref"></a><fieldset disabled><input id="off"></fieldset><details><summary id="sum"></summary><button id="folded"></button></details>').document;
    const focused = (/** @type {string} */ id) => { const on = /** @type {HTMLElement} */ (page.getElementById('on')); on.focus(); /** @type {HTMLElement} */ (page.getElementById(id)).focus(); return page.activeElement?.id; };
    assert.deepEqual(['plain', 'hid', 'inert', 'undrawn', 'noHref', 'off', 'folded', 'roving', 'sum'].map(focused), [...Array(7).fill('on'), 'roving', 'sum']);
    page.createElement('button').focus();
    assert.equal(page.activeElement?.id, 'sum', 'nor one that is not in the page');
    /** @type {HTMLElement} */ (page.activeElement).blur();
    assert.equal(page.activeElement === page.body, true);
    const restore = installDom(document);
    try {
        const o = new /** @type {any} */ (globalThis).Option('Text', 'v', true);
        assert.deepEqual([o.ownerDocument === document, o.value, o.textContent, o.hasAttribute('selected')], [true, 'v', 'Text', true]);
    } finally { restore(); }
});

test('test/fake-dom.mjs: a tick box reads as the markup ticked it, then as it was set; a radio unticks the others of its name', async () => {
    const { domFrom } = await import('./fake-dom.mjs');
    const { document } = domFrom('<input id="on" type="checkbox" checked><input id="off" type="checkbox">'
        + '<form><input id="a" type="radio" name="how" checked><input id="b" type="radio" name="how"><input id="c" type="radio" name="other" checked></form>'
        + '<input id="outside" type="radio" name="how" checked>');
    const box = (/** @type {string} */ id) => /** @type {HTMLInputElement} */ (document.getElementById(id));
    const ticked = () => [...document.querySelectorAll('input:checked')].map(i => i.id);
    assert.deepEqual([box('on').checked, box('off').checked], [true, false], 'a box the page\'s markup ticks read as unticked (linkedom alone: undefined)');
    box('on').checked = false;
    box('off').checked = true;
    assert.deepEqual([box('on').checked, box('off').checked], [false, true]);
    assert.deepEqual(ticked(), ['off', 'a', 'c', 'outside'], 'and `:checked`, which the app finds its ticked boxes by, agrees with the property');
    box('b').checked = true;
    assert.deepEqual(ticked(), ['off', 'b', 'c', 'outside'], 'the other radio of that name in the form gave way; another name and another form did not');
    box('b').checked = false;
    assert.deepEqual(ticked(), ['off', 'c', 'outside'], 'unticking one chooses no other');
});

test('test/fake-dom.mjs: a failed comparison of two elements fails at once and names both; anything else is Node\'s own', async () => {
    const { domFrom } = await import('./fake-dom.mjs');
    // PREMISE, asked first and of a plain string: without the wrap the comparison below would not fail, it would hang.
    for (const name of ['equal', 'strictEqual', 'notEqual', 'notStrictEqual']) {
        assert.ok(/** @type {any} */ (assert)[name].name === 'sameElement', `assert.${name} is no longer wrapped by test/fake-dom.mjs: a failed comparison of two elements would hang`);
    }
    const { document } = domFrom('<button id="save" class="btn primary"></button><p></p>');
    const save = document.getElementById('save'), p = document.querySelector('p');
    assert.equal(save, document.querySelector('.primary'));
    assert.notEqual(save, p);
    assert.throws(() => assert.equal(document.body, save, 'the focus fell to the page'),
        { name: 'AssertionError', operator: 'sameElement', message: 'the focus fell to the page — got <body>, wanted <button#save.btn.primary>', actual: '<body>', expected: '<button#save.btn.primary>' });
    assert.throws(() => assert.strictEqual(p, null), { message: 'got <p>, wanted null' });
    assert.throws(() => assert.equal(undefined, save), { message: 'got undefined, wanted <button#save.btn.primary>' });
    assert.throws(() => assert.notEqual(save, save, 'the focus stayed'), { message: 'the focus stayed — both are <button#save.btn.primary>' });
    assert.throws(() => assert.notStrictEqual(document, document), { message: 'both are #document' });
    const mine = new RangeError('the caller\'s own');
    assert.throws(() => assert.equal(save, p, /** @type {any} */ (mine)), mine, 'an Error given as the message is the one thrown, as Node does');
    // Not an element on either side: Node's own comparison, and its own words.
    assert.throws(() => assert.equal(1, 2), { generatedMessage: true, operator: 'strictEqual' });
    assert.throws(() => assert.equal('a', 'b', 'mine'), { generatedMessage: false, message: /^mine/ });
    assert.equal(NaN, NaN);
    assert.throws(() => assert.notEqual('a', 'a'), { operator: 'notStrictEqual' });
});
