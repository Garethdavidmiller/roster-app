// @ts-check
// @lane hygiene
/**
 * paycalc-store.test.mjs — the Pay Calculator's write gate (paycalc-store.js): while anything is unread,
 * no pay-data write or delete reaches storage, and the answer says it did not.
 * Run: node scripts/run-tests.mjs test/paycalc-store.test.mjs   (part of `npm run test:hygiene`)
 *
 * @nodeps-safe — runs on a bare checkout with nothing installed.
 *
 * The storage is a real Map behind the real `ls.js`, so "refused" is what storage holds afterwards, never
 * a flag the gate kept. That no writer goes AROUND the gate is paycalc-store-parity.test.mjs's; the page —
 * each writer reached past the locks while a read has failed — is e2e/paycalc-unread.spec.js's.
 */
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = /** @type {any} */ ({
    getItem: (/** @type {string} */ k) => (store.has(k) ? store.get(k) : null),
    setItem: (/** @type {string} */ k, /** @type {string} */ v) => { store.set(k, String(v)); },
    removeItem: (/** @type {string} */ k) => { store.delete(k); },
});
/** @type {string[]} */
const warned = [];
console.warn = (/** @type {any[]} */ ...a) => { warned.push(a.join(' ')); };

const { setUnread, unreadNow, paySet, payDel, paySetVerified, payDelVerified, paySetBothVerified } = await import('../paycalc-store.js');

const P = 'myb_pc_gmiller_p57', SNAP = 'myb_pc_gmiller_snap_57';

beforeEach(() => { store.clear(); warned.length = 0; setUnread(null); });

describe('with every read worked, the gate is ls.js', () => {
    test('each write and delete lands, and answers as ls.js does', () => {
        assert.equal(unreadNow(), null);
        assert.equal(paySet(P, '{"satH":3}'), true);
        assert.equal(store.get(P), '{"satH":3}');
        assert.equal(payDel(P), true);
        assert.equal(store.has(P), false);
        assert.equal(paySetVerified(P, 'a'), true);
        assert.equal(payDelVerified(P), true);
        assert.equal(paySetBothVerified(P, 'x', SNAP, 'y'), true);
        assert.deepEqual([store.get(P), store.get(SNAP)], ['x', 'y']);
        assert.deepEqual(warned, [], 'nothing to report');
    });
});

describe('while anything is unread, nothing is written — and the answer says so', () => {
    for (const part of /** @type {const} */ (['entries', 'ytd', 'settings', 'hpp', 'backpay'])) {
        test(`"${part}" unread: every write and delete is refused, and storage is untouched`, () => {
            store.set(P, 'mine');
            setUnread(part);
            assert.equal(unreadNow(), part);
            assert.equal(paySet(P, 'default'), false);
            assert.equal(payDel(P), false);
            assert.equal(paySetVerified(P, 'default'), false);
            assert.equal(payDelVerified(P), false);
            assert.equal(paySetBothVerified(P, 'default', SNAP, '{}'), false);
            assert.deepEqual([...store], [[P, 'mine']], 'the stored figures are exactly as they were');
        });
    }
    test('a refusal is reported once per key while the page stays unread, and again after a new unread state', () => {
        setUnread('entries');
        paySet(P, 'a'); payDel(P); paySetVerified(P, 'b');
        paySetBothVerified(P, 'c', SNAP, 'd');
        assert.equal(warned.length, 2, `one line for each key: ${warned.join(' | ')}`);
        assert.match(warned[0], /not written while "entries" is unread: myb_pc_gmiller_p57/);
        assert.match(warned[1], /myb_pc_gmiller_snap_57/);
        setUnread('settings');
        paySet(P, 'e');
        assert.equal(warned.length, 3);
        assert.match(warned[2], /while the settings are unread/);
    });
    test('once a read has worked the gate opens again', () => {
        setUnread('hpp');
        assert.equal(paySet(P, 'a'), false);
        setUnread(null);
        assert.equal(unreadNow(), null);
        assert.equal(paySet(P, 'a'), true);
        assert.equal(store.get(P), 'a');
    });
});
