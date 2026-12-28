// @ts-check
// @lane hygiene
/**
 * admin-feedback.test.mjs — Change a Shift's feedback line and toast (admin-feedback.js), on a fake page and
 * Node's mock timers: when each line fades, and what clearing it clears.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFeedback } from '../admin-feedback.js';
import { asksReload } from '../status-text.js';

/** A fake element: enough of one for setStatus, receiptListNode and the toast. @returns {any} */
function el(/** @type {any} */ doc, tag = 'div') {
    /** @type {any[]} */ const kids = [];
    const classes = new Set();
    const node = {
        tagName: tag, className: '', ownerDocument: doc, children: kids, scrolled: 0,
        get textContent() { return node._text ?? kids.map(k => k.textContent).join(''); },
        set textContent(t) { node._text = t === '' ? undefined : t; kids.length = 0; },
        appendChild(/** @type {any} */ k) { kids.push(k); return k; },
        attrs: /** @type {Record<string, string>} */ ({}), setAttribute(/** @type {string} */ k, /** @type {string} */ v) { node.attrs[k] = v; },
        scrollIntoView() { node.scrolled++; }, addEventListener() {},
        classList: { add: (/** @type {string} */ c) => classes.add(c), remove: (/** @type {string} */ c) => classes.delete(c),
            toggle: (/** @type {string} */ c, /** @type {boolean} */ on) => (on ? classes.add(c) : classes.delete(c)), contains: (/** @type {string} */ c) => classes.has(c) },
    };
    return node;
}
function page() {
    /** @type {any} */ const doc = {};
    doc.createElement = (/** @type {string} */ tag) => el(doc, tag);
    doc.createTextNode = (/** @type {string} */ t) => ({ textContent: t });
    const toast = el(doc);
    doc.getElementById = (/** @type {string} */ id) => (id === 'saveToast' ? toast : null);
    const line = el(doc);
    let hidden = 0;
    const fb = createFeedback({ doc, line, onHide: () => { hidden++; } });
    return { fb, line, toast, hides: () => hidden };
}

test('a success fades after 7 seconds and clearing it takes the week card\'s question down too', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { fb, line, toast, hides } = page();
    fb.showSuccess('Saved');
    assert.equal(line.className, 'feedback success');
    assert.equal(line.textContent, '✓ Saved');
    assert.ok(toast.classList.contains('visible'), 'and the toast shows it at the foot of the page');
    t.mock.timers.tick(4000);
    assert.ok(!toast.classList.contains('visible'), 'the toast goes after 4 seconds');
    t.mock.timers.tick(2999);
    assert.equal(line.className, 'feedback success');
    t.mock.timers.tick(1);
    assert.equal(line.className, 'feedback');
    assert.equal(hides(), 1);
});

// Both places used to be read out, one after the other, with the same words (accessibility audit, 28 Dec 2026).
test('a screen reader hears a save once, from the foot; an error, which only the card shows, from the card', () => {
    const { fb, line } = page();
    fb.showSuccess('Saved');
    assert.equal(line.attrs['aria-live'], 'off');
    fb.showError('Couldn’t save.');
    assert.equal(line.attrs['aria-live'], 'polite', 'the failure was shown and never said');
});

test('an error is brought into view, and one that asks for a reload carries the button that does it', () => {
    const { fb, line } = page();
    fb.showError('Couldn’t save.');
    assert.deepEqual([line.className, line.textContent, line.scrolled], ['feedback error', '⚠ Couldn’t save.', 1]);
    fb.showError(asksReload('This day has changed. Reload the page.'));
    assert.deepEqual(line.children.filter((/** @type {any} */ k) => k.tagName === 'button').map((/** @type {any} */ k) => k.textContent), ['Reload the page']);
});

test('a save that had nothing to write is said without the tick or the green, which mean something was saved', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { fb, line, toast } = page();
    fb.showSuccess('Nothing to record for A. Member', ['25 December 2026: nothing to record'], { nothing: true });
    assert.equal(line.className, 'feedback note');
    assert.match(line.textContent, /^Nothing to record for A\. Member/);
    assert.equal(toast.textContent, 'Nothing to record for A.\u00a0Member', 'nor in the toast, where a name stays on one line');
});

// Shell audit, 16 Dec 2026: clearing the line changed only its class, and the words and any receipt stayed — while the
// over-allowance bar reads the line's text to decide whether it is somewhere to send the keyboard.
test('clearing the line clears its words and its receipt, not only the class that shows them', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { fb, line } = page();
    fb.showSuccess('Saved 2 days', ['Mon 1 Dec: AL', 'Tue 2 Dec: AL']);
    fb.hideFeedback();
    assert.equal(line.className, 'feedback');
    assert.equal(line.textContent, '');
    assert.equal(line.children.length, 0, 'the receipt fold stayed in the hidden line');
});

test('a receipt never times out: its fold is a control', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { fb, line } = page();
    fb.showSuccess('Saved 2 days', ['Mon 1 Dec: AL', 'Tue 2 Dec: AL']);
    assert.equal(line.children.at(-1).tagName, 'details');
    assert.equal(line.children.at(-1).children[0].textContent, 'What changed, day by day');
    t.mock.timers.tick(60_000);
    assert.equal(line.className, 'feedback success');
});

test('holdLine stops a pending fade, so an earlier success cannot take the question down', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { fb, line, hides } = page();
    fb.showSuccess('Saved', []);
    fb.holdLine();
    t.mock.timers.tick(10_000);
    assert.equal(line.className, 'feedback success');
    assert.equal(hides(), 0);
});

test('an error replaces a fading success, stays, and scrolls into view', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { fb, line } = page();
    fb.showSuccess('Saved');
    fb.showError('Could not save');
    assert.equal(line.className, 'feedback error');
    assert.equal(line.textContent, '⚠ Could not save');
    assert.equal(line.scrolled, 1);
    t.mock.timers.tick(10_000);
    assert.equal(line.className, 'feedback error', 'the earlier success\'s fade did not clear the error');
});

test('a second save\'s line and toast each last their own full time — the first one\'s timers do not take them down', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { fb, line, toast, hides } = page();
    fb.showSuccess('Saved the first');
    t.mock.timers.tick(3000);
    fb.showSuccess('Saved the second');
    t.mock.timers.tick(3999);   // 7 s after the first: both of its timers have come due
    assert.ok(toast.classList.contains('visible'), 'the first toast\'s timer hid the second');
    assert.equal(toast.textContent, '✓ Saved the second');
    t.mock.timers.tick(1);
    assert.ok(!toast.classList.contains('visible'));
    assert.deepEqual([line.className, line.textContent, hides()], ['feedback success', '✓ Saved the second', 0], 'the first line\'s fade cleared the second');
    t.mock.timers.tick(3000);
    assert.deepEqual([line.className, hides()], ['feedback', 1]);
});
