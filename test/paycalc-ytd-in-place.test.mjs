// @ts-check
// @lane unit
/**
 * paycalc-ytd-in-place.test.mjs — a tax year's Taxable Pay typed in the premium card (paycalc-ytd-in-place.js; the
 * owner's call 8). Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/paycalc-ytd-in-place.test.mjs
 *
 * The REAL ls.js over memory storage, and the REAL write gate: what is asserted is what lands in storage — the bytes
 * the Year to Date card would store, into an empty pair only, stamped to the year's last payslip — and that a pair
 * with anything in it, a pair nobody could read and a page that is unread are each left exactly as they were.
 * The same act against typing the figure into the Year to Date card is e2e/paycalc-ytd-in-place.spec.js's.
 */
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';

const { store: _ls, refuse: { read: _failRead, write: _failWrite } } = installMemoryStorage();

const { ytdPairFor, writeYtdPayFor, commitYtdPayInPlace } = await import('../paycalc-ytd-in-place.js');
const { ytdPayKey, ytdTaxKey, ytdSrcKey } = await import('../paycalc-migrations.js');
const { TAX_YEARS, lastPNumOf, firstPNumOf } = await import('../paycalc-calc.js');
const { setUnread } = await import('../paycalc-store.js');
const { formatISO } = await import('../date-format.js');
const { getPeriods } = await import('../paycalc-periods.js');

const TY25 = /** @type {any} */ (TAX_YEARS.find((/** @type {any} */ t) => t.label === '2025/26'));
const LAST25 = lastPNumOf(TY25);
/** Everything in storage, as a plain object. */
const snapshot = () => Object.fromEntries(_ls);

beforeEach(() => { _ls.clear(); _failRead.clear(); _failWrite.clear(); setUnread(null); });

describe('writeYtdPayFor — one year\'s Year to Date pair, from the premium card (call 8)', () => {
    test('an empty pair: the Taxable Pay as typed, Tax Paid \'\' and the source — the bytes the Year to Date card stores', () => {
        assert.equal(writeYtdPayFor(TY25, ' 28,512.40 ', LAST25), 'written');
        assert.deepEqual(snapshot(), {
            [ytdPayKey(TY25)]: '28,512.40',
            [ytdTaxKey(TY25)]: '',
            [ytdSrcKey(TY25)]: String(LAST25),
        });
    });

    test('blank boxes, as the Year to Date card leaves them, are an empty pair', () => {
        _ls.set(ytdPayKey(TY25), ''); _ls.set(ytdTaxKey(TY25), '  ');
        assert.equal(ytdPairFor(TY25).empty, true);
        assert.equal(writeYtdPayFor(TY25, '28512.40', LAST25), 'written');
    });

    for (const [what, seed] of /** @type {const} */ ([
        ['Taxable Pay alone', { pay: '27000.00' }],
        ['Tax Paid alone (Taxable Pay over it would make a pair from two payslips)', { tax: '3100.00' }],
        ['a whole pair copied from 13 Feb (re-stamping it would move the 13 Mar take-home)', { pay: '26100.00', tax: '2900.00', src: String(LAST25 - 1) }],
    ])) {
        test(`a pair with anything in it is never written — ${what}`, () => {
            if ('pay' in seed) _ls.set(ytdPayKey(TY25), seed.pay);
            if ('tax' in seed) _ls.set(ytdTaxKey(TY25), seed.tax);
            if ('src' in seed) _ls.set(ytdSrcKey(TY25), seed.src);
            const before = snapshot();
            assert.equal(ytdPairFor(TY25).empty, false);
            assert.equal(writeYtdPayFor(TY25, '28512.40', LAST25), 'not-empty');
            assert.deepEqual(snapshot(), before, 'storage untouched');
        });
    }

    test('a pair that could not be read is not an empty one: nothing is written', () => {
        _failRead.add(ytdTaxKey(TY25));
        assert.deepEqual(ytdPairFor(TY25), { read: false, empty: false });
        assert.equal(writeYtdPayFor(TY25, '28512.40', LAST25), 'unread');
        assert.equal(_ls.size, 0);
    });

    for (const [raw, why] of [['', 'invalid'], ['abc', 'invalid'], ['0', 'not-positive'], ['-120.00', 'not-positive']]) {
        test(`a figure that is not a Taxable Pay ("${raw}") writes nothing, and says why (${why})`, () => {
            assert.equal(writeYtdPayFor(TY25, raw, LAST25), why);
            assert.equal(_ls.size, 0);
        });
    }

    test('ALL OR NOTHING: a source that is not kept puts the pair back, and a retry then works', () => {
        _ls.set(ytdTaxKey(TY25), '');                           // what the Year to Date card leaves: an empty box
        const before = snapshot();
        _failWrite.add(ytdSrcKey(TY25));                         // the second write — the source — fails
        assert.equal(writeYtdPayFor(TY25, '28512.40', LAST25), 'not-kept');
        assert.deepEqual(snapshot(), before, 'no half-save: the pair is as it was read');
        assert.equal(ytdPairFor(TY25).empty, true, 'so a retry is not refused as "not empty"');
        _failWrite.clear();
        assert.equal(writeYtdPayFor(TY25, '28512.40', LAST25), 'written');
        assert.equal(_ls.get(ytdSrcKey(TY25)), String(LAST25));
    });

    test('a source that could not be read is not overwritten', () => {
        _failRead.add(ytdSrcKey(TY25));
        assert.equal(writeYtdPayFor(TY25, '28512.40', LAST25), 'unread');
        assert.equal(_ls.size, 0);
    });

    test('a source outside the year is refused — the pair is never stamped to another year\'s payslip', () => {
        assert.equal(writeYtdPayFor(TY25, '28512.40', LAST25 + 1), 'invalid');
        assert.equal(writeYtdPayFor(TY25, '28512.40', firstPNumOf(TY25) - 1), 'invalid');
        assert.equal(_ls.size, 0);
    });

    test('while the page is unread the write gate refuses it, and nothing lands (invariant 19)', () => {
        setUnread('settings');
        assert.equal(writeYtdPayFor(TY25, '28512.40', LAST25), 'not-kept');
        assert.equal(_ls.size, 0);
    });
});

describe('commitYtdPayInPlace — the premium card\'s box', () => {
    test('stamps the year\'s LAST payslip: 2025/26\'s is paid on 13 March 2026, whose Year to Date box covers the whole year', () => {
        assert.equal(commitYtdPayInPlace(TY25, '28512.40'), 'written');
        const src = Number(_ls.get(ytdSrcKey(TY25)));
        const p = getPeriods().find((/** @type {any} */ x) => x.num === src);
        assert.equal(p && formatISO(p.payday), '2026-03-13');
        assert.equal(_ls.get(ytdPayKey(TY25)), '28512.40');
    });
});
