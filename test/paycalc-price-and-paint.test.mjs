// @ts-check
// @lane unit
/**
 * paycalc-price-and-paint.test.mjs — the pricing pass (paycalc-price-and-paint.js → createCalculate) on the page's own markup.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/paycalc-price-and-paint.test.mjs
 *
 * The RULES the pass prices by are pure and tested beside their modules, and the rendered £ is the browser specs'.
 * This holds what only the pass itself can lose: a stored answer it reads while pricing is read CHECKED, so storage
 * that refuses is "could not read" — the page goes unread — and never "nothing stored", priced on in silence
 * (paycalc-unread.js rule 1; review, 22 Dec 2026). The REAL ls.js over memory storage that can refuse a read;
 * only the Firebase leaves are stubbed. Figures invented.
 */
import { test, describe, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';
import { domFrom, installDom } from './fake-dom.mjs';

const { store: _ls, refuse: { read: _failRead } } = installMemoryStorage();
// session.js and paycalc-roster-suggestions.js reach firebase-client.js, which Node cannot load (paycalc-year-card.test.mjs).
mock.module('../session.js', { namedExports: { getSession: () => null } });
mock.module('../paycalc-roster-suggestions.js', {
    namedExports: { getOverridesFetchState: () => 'loaded', resetOverrides: () => {}, getRosterSuggestion: () => null,
        fetchOverridesForPeriod: async () => 'loaded' },
});

const BODY = /<body[^>]*>([\s\S]*)<\/body>/.exec(readFileSync(new URL('../paycalc.html', import.meta.url), 'utf8'))?.[1] ?? '';
const { createCalculate } = await import('../paycalc-price-and-paint.js');
const { SK, ytdSrcKey } = await import('../paycalc-migrations.js');
const { TAX_YEARS, firstPNumOf } = await import('../paycalc-calc.js');
const { setUnread, unreadNow } = await import('../paycalc-store.js');

const TY26 = /** @type {any} */ (TAX_YEARS.find((/** @type {any} */ t) => t.label === '2026/27'));
/** @type {Document} */ let doc;
/** @type {() => void} */ let restore;
/** @type {string[]} */ let unread;
/** @type {() => boolean} */ let calculate;
const net = () => doc.getElementById('netDisplay')?.textContent ?? '';

beforeEach(() => {
    _ls.clear(); _failRead.clear(); setUnread(null); unread = [];
    const d = domFrom(BODY); doc = d.document; restore = installDom(d.document, d.window);
    // Two answers a browser gives that linkedom does not: a name's elements, and a select's chosen options.
    /** @type {any} */ (doc).getElementsByName = (/** @type {string} */ n) => doc.querySelectorAll(`[name="${n}"]`);
    Object.defineProperty(doc.getElementById('studentLoan'), 'selectedOptions',
        { get() { return [...this.options].filter(o => o.value === this.value); } });
    _ls.set(SK.grade, 'cea');
    /** @type {HTMLElement} */ (doc.getElementById('periodSelect')).innerHTML = `<option value="${firstPNumOf(TY26) + 8}" selected>x</option>`;
    // The coordinator's answer to a read refused while pricing (paycalc-app.js → _becomeUnread): unread, then the pass again.
    calculate = createCalculate({ adjNegative: () => false, ytdRead: () => true,
        becomeUnread: (part) => { unread.push(part); setUnread(part); calculate(); } });
});
afterEach(() => { setUnread(null); restore(); });

describe('the pass prices on nothing it could not read', () => {
    test('CONTROL: with every read answered, the payslip is priced', () => {
        assert.equal(calculate(), true);
        assert.match(net(), /^£[\d,]+\.\d\d$/);
        assert.deepEqual(unread, []);
    });

    for (const [what, key, part] of /** @type {const} */ ([
        ['the Year to Date source', () => ytdSrcKey(TY26), 'ytd'],
        ['the loans\' stop', () => SK.slPaidOff, 'settings'],
    ])) {
        test(`a refused read of ${what} makes the page unread — never priced as if nothing were stored`, () => {
            assert.equal(calculate(), true, 'premise: priced while storage answers');
            _failRead.add(key());
            assert.equal(calculate(), false, 'the payslip was priced on a read storage refused');
            assert.deepEqual(unread, [part]);
            assert.equal(unreadNow(), part);
            assert.doesNotMatch(net(), /\d/, 'no take-home is drawn from figures nobody read');
        });
    }
});
