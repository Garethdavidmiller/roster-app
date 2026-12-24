// @ts-check
// @lane unit
/**
 * old-address.test.mjs — who came in through the closed Pages address: read once, kept until answered, and taken out of
 * the address. That moved.html's button says it is mirror-gate.test.mjs's; that the Calendar then says so is
 * e2e/calendar-notices.spec.js's.
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

/** @type {Map<string, string>} */ const store = new Map();
/** @type {any} */ const g = globalThis;
g.localStorage = { getItem: (/** @type {string} */ k) => store.get(k) ?? null, setItem: (/** @type {string} */ k, /** @type {string} */ v) => { store.set(k, String(v)); },
    removeItem: (/** @type {string} */ k) => { store.delete(k); }, key: (/** @type {number} */ i) => [...store.keys()][i] ?? null, get length() { return store.size; } };
const at = (/** @type {string} */ href) => {
    const url = new URL(href);
    g.window = { location: { href, hostname: url.hostname }, localStorage: g.localStorage,
        history: { state: { a: 1 }, replaceState: (/** @type {any} */ s, /** @type {string} */ _t, /** @type {URL} */ u) => { assert.deepEqual(s, { a: 1 }); g.window.location.href = String(u); } } };
};
at('https://myb-roster.web.app/');
const { cameFromOldAddress, answeredOldAddress, notePayCopySaved, payFiguresArrived } = await import('../old-address.js');

beforeEach(() => store.clear());

test('an arrival is read, taken out of the address, and kept across a reload until it is answered', () => {
    at('https://myb-roster.web.app/?month=2026-12&from=old-pay#huddle');
    assert.deepEqual(cameFromOldAddress(), { pay: true });
    assert.equal(g.window.location.href, 'https://myb-roster.web.app/?month=2026-12#huddle', 'only `from` goes');
    at('https://myb-roster.web.app/');                        // a reload for an update
    assert.deepEqual(cameFromOldAddress(), { pay: true });
    answeredOldAddress();
    assert.equal(cameFromOldAddress(), null);
});

test('once a copy has been saved there, a later arrival says nothing of pay', () => {
    at('https://myb-roster.web.app/?from=old-pay');
    cameFromOldAddress();
    at('https://myb-roster.web.app/?from=old');
    assert.deepEqual(cameFromOldAddress(), { pay: false });
});

test('anybody else is not an arrival: no `from`, or one that is not ours, which stays where it is', () => {
    at('https://myb-roster.web.app/?from=moved');
    assert.equal(cameFromOldAddress(), null);
    assert.equal(g.window.location.href, 'https://myb-roster.web.app/?from=moved');
});

test('a pay copy is noted at the old address only', () => {
    notePayCopySaved(false);
    assert.equal(store.size, 0);
    notePayCopySaved(true, 'started');
    assert.equal(store.get('myb_old_pay_saved'), 'started', 'a download is not a copy yet');
    notePayCopySaved(true);
    assert.equal(store.get('myb_old_pay_saved'), '1');
    notePayCopySaved(true, 'started');
    assert.equal(store.get('myb_old_pay_saved'), 'started', 'a later download, perhaps a colleague’s, asks again');
});

test('figures restored here are no longer said to be at the old address, and nobody else is told anything', () => {
    at('https://myb-roster.web.app/?from=old-pay');
    cameFromOldAddress();
    payFiguresArrived();
    assert.deepEqual(cameFromOldAddress(), { pay: false }, 'the arrival itself is kept: the notice has more to say');
    store.clear();
    payFiguresArrived();
    assert.equal(store.size, 0);
});
