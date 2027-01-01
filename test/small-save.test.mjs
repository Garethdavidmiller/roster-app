// @ts-check
// @lane unit
/**
 * small-save.test.mjs — how a small button's save is held, ends and gives the keyboard back (small-save.js).
 * Each screen's own words and what it does next are its browser tests' (settings, operations-accounts, operations-error-log).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { domFrom, installDom } from './fake-dom.mjs';

const { document: doc, window } = domFrom('<button id="b">Save</button><button id="next">Next</button><input id="box">');
installDom(doc, window);
const { sendSave, pressSave, sendEach } = await import('../small-save.js');
const { UNCONFIRMED_CODE, SIGNED_OUT_CODE } = await import('../write-gate.js');

const el = (/** @type {string} */ id) => /** @type {HTMLButtonElement} */ (doc.getElementById(id));
const WORDS = { failed: 'Couldn’t save', what: 'this save', whereToCheck: 'this list' };
const no = (code = 'permission-denied') => Promise.reject(Object.assign(new Error(code), { code }));
/** Press it with focus on it, as a keyboard does. @param {Partial<Parameters<typeof pressSave>[1]>} save */
const press = (save) => { el('b').focus(); return pressSave(el('b'), { send: async () => 'kept', words: WORDS, ...save }); };
test.beforeEach(t => { t.mock.method(console, 'warn', () => {}); el('b').disabled = false; el('b').textContent = 'Save'; });

test('the button is off and says so while the save is out, and is itself again once it lands', async () => {
    let meanwhile;
    const end = await press({ busy: 'Saving…', send: async () => { meanwhile = [el('b').disabled, el('b').textContent]; return 'kept'; } });
    assert.deepEqual([meanwhile, el('b').disabled, el('b').textContent], [[true, 'Saving…'], false, 'Save']);
    assert.deepEqual([end.ok, end.unknown, end.line, end.value], [true, false, '', 'kept']);
});

test('a failure gives the button back and says why', async () => {
    const end = await press({ send: () => no('unavailable') });
    assert.deepEqual([end.ok, end.unknown, el('b').disabled], [false, false, false]);
    assert.match(end.line, /^Couldn’t save — check your connection/);
});

// @guards small-save-unknown-stays-off
test('an outcome nobody knows keeps everything held, and is never called a failure', async () => {
    for (const code of [UNCONFIRMED_CODE, SIGNED_OUT_CODE]) {
        /** @type {boolean[]} */ const held = [];
        const end = await press({ hold: (on) => held.push(on), send: () => no(code) });
        assert.deepEqual([end.unknown, held], [true, [true, true]], code);
        assert.doesNotMatch(end.line, /Couldn’t save/);
    }
});

test('a sign-in still on its way is waited for first, and a refused one is a failure, not a throw', async () => {
    let sent = 0, ready = () => {};
    const going = press({ ready: new Promise(r => { ready = () => r(undefined); }), send: async () => { sent++; } });
    await new Promise(r => setImmediate(r));
    assert.deepEqual([sent, el('b').disabled], [0, true]);
    ready();
    await going;
    assert.equal(sent, 1);
    void press({ send: async () => { sent++; } });
    assert.equal(sent, 2, 'with nothing to wait for it is sent as the press lands');
    assert.equal((await press({ ready: no() })).ok, false);
});

test('the keyboard goes back only if it was there and the reader has not moved on', async () => {
    (await press({})).giveBack(el('next'));
    assert.equal(doc.activeElement, el('next'));
    const moved = await press({ send: async () => { el('box').focus(); } });
    moved.giveBack();
    assert.equal(doc.activeElement, el('box'), 'pulled out of a box being typed in');
    doc.activeElement?.blur?.();
    const tapped = await pressSave(el('b'), { send: async () => {}, words: WORDS });
    tapped.giveBack(el('next'));
    assert.notEqual(doc.activeElement, el('next'), 'it was never on the button');
});

// @guards small-save-every-failure
test('of several records, one unknown makes the press unknown, whichever place it is in', async () => {
    for (const codes of [['unavailable', UNCONFIRMED_CODE], [UNCONFIRMED_CODE, 'unavailable']]) {
        const end = await sendEach(['a', 'b', 'c'], id => (id === 'c' ? Promise.resolve() : no(codes[id === 'a' ? 0 : 1])), WORDS);
        assert.deepEqual([end.landed, end.failed, end.unknown], [['c'], ['a', 'b'], true]);
        assert.doesNotMatch(end.line, /Couldn’t save/);
    }
    assert.deepEqual(await sendEach(['a'], async () => {}, WORDS), { landed: ['a'], failed: [], unknown: false, line: '', err: undefined });
});

test('a send that throws before it starts is an ending too', async () => {
    assert.equal((await sendSave(() => { throw new Error('not signed in'); }, WORDS)).ok, false);
});

// A screen asking this for itself is a seventh copy. Admin's own saves (admin-overrides.js) are checked another way.
test('no screen works out for itself whether a save’s outcome is known', () => {
    const MAY = new Set(['write-gate.js', 'claim-retry.js', 'small-save.js', 'admin-overrides.js']);
    const own = readdirSync(new URL('..', import.meta.url)).filter(f => f.endsWith('.js') && !MAY.has(f)
        && /\bisUnknownOutcome\(/.test(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')));
    assert.deepEqual(own, []);
});
