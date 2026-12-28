// @ts-check
// @lane unit
/**
 * admin-discard-question.test.mjs — which move Admin's discard question makes, when, and what it says while a save is out.
 * Run with: node scripts/run-tests.mjs test/admin-discard-question.test.mjs   (part of `npm run test:unit`)
 *
 * overlay.js is a stand-in, so the close can be landed by hand: the card itself, its focus, Escape and Back are driven in a
 * browser (e2e/admin-unsaved-work.spec.js, admin-layout.spec.js, admin-week-grid.spec.js, admin-saves.spec.js).
 */
import { test, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { domFrom, installDom } from './fake-dom.mjs';

/** The lightbox options of the card that is up. @type {any} */ let card = null;
/** What waits for a Back still on its way; null: there is none. @type {(() => void)[]|null} */ let waiting = null;
mock.module('../overlay.js', { namedExports: {
    createLightbox: (/** @type {any} */ o) => ({ open: () => { card = o; }, close: () => { o.onClose(); } }),
    whenHistorySettled: (/** @type {() => void} */ fn) => { if (waiting) waiting.push(fn); else fn(); },
} });
const { createDiscardQuestion } = await import('../admin-discard-question.js');

const words = { title: 'Lose it?', message: 'It will go.', confirmLabel: 'Lose it', cancelLabel: 'Keep it' };
/** @type {string[]} */ let did = [];
const move = (/** @type {string} */ to) => () => { did.push(to); };
const make = () => createDiscardQuestion({ words, onDiscard: () => { did.push('let go'); } });
const el = (/** @type {string} */ id) => /** @type {any} */ (document.getElementById(id));

beforeEach(() => {
    const { document } = domFrom('');
    installDom(document);
    card = null; waiting = null; did = [];
});

test('Discard lets the work go and makes the newest move asked for, once the card has gone and not before', () => {
    const q = make();
    q.ask(move('first'));
    q.ask(move('second'));
    assert.equal(document.querySelectorAll('.dialog-overlay').length, 1, 'one question, however often it is asked');
    el('unsavedDiscardBtn').click();
    assert.deepEqual(did, [], 'a move that scrolls, made under the closing card, is undone by it');
    card.afterClose();
    assert.deepEqual(did, ['let go', 'second']);
    assert.equal(q.isUp(), false);
});

test('any other way of closing it keeps the work and forgets the move', () => {
    const q = make();
    q.ask(move('away'));
    el('unsavedKeepBtn').click();
    card.afterClose();
    q.moveOn();   // the next save lands: nobody is waiting to move
    assert.deepEqual([did, q.isUp()], [[], false]);
});

test('while a save is out it says so and Discard is off; the week\'s own save then makes the move', () => {
    const q = make();
    const says = () => [el('unsavedQuestionTitle').textContent, el('unsavedQuestionMsg').textContent, el('unsavedDiscardBtn').disabled];
    q.sync({ saving: true, week: false });   // before it is asked
    q.ask(move('on'));
    assert.deepEqual(says(), ['Still saving', 'Another change is being saved. You can discard these once it’s done.', true]);
    q.sync({ saving: false, week: false });
    assert.deepEqual(says(), ['Lose it?', 'It will go.', false]);
    q.sync({ saving: true, week: true });
    assert.deepEqual(says(), ['Still saving', 'You’ll move on as soon as it’s done.', true]);
    q.moveOn();
    card.afterClose();
    assert.deepEqual(did, ['let go', 'on']);
});

test('asked from a picker still closing it waits, and a save landing in the wait leaves nothing to ask', () => {
    const q = make();
    waiting = [];
    q.ask(move('on'));
    assert.deepEqual([q.isUp(), card], [true, null], 'the picker\'s own Back would shut a card already up');
    q.moveOn();
    waiting.splice(0).forEach(fn => fn());
    assert.deepEqual([did, card, q.isUp()], [['let go', 'on'], null, false]);
});
