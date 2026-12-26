// @ts-check
// @lane unit
/**
 * paycalc-check-card.test.mjs — the payslip check on the page (paycalc-check-card.js), against the page's own markup.
 * Run: node scripts/run-tests.mjs test/paycalc-check-card.test.mjs
 *
 * What a browser cannot be made to do on cue: a pass landing in the middle of a tap or a half-typed figure, and the
 * calendar's days arriving late. The taps and what they write are e2e/paycalc-check.spec.js's. Figures invented.
 */
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { domFrom, installDom } from './fake-dom.mjs';
import { createPayslipCheck } from '../paycalc-check-card.js';

const BODY = /<body[^>]*>([\s\S]*)<\/body>/.exec(readFileSync(new URL('../paycalc.html', import.meta.url), 'utf8'))?.[1] ?? '';
const HOURS = { basic: 132, sat: 8, bh: 0, bhOt: 0, box: 0, ot: 6.5, rdw: 8, sun: 0 };
const MONEY = { basic: 2836.68, sat: 214.9, bh: 0, bhOt: 0, box: 0, london: 286.1, ot: 174.61, rdw: 214.9, sun: 0, bp: 0, hpp: 0, other: 0, pension: -151.86, total: 3575.33, tax: 521.4, ni: 209.8, sl: 0, net: 2844.13 };
const RDW = { date: new Date(2026, 11, 3, 12), type: 'rdw', mins: 480, guessed: false };

/** @type {Document} */ let doc;
/** @type {any} */ let win;
/** @type {() => void} */ let restore;
/** @type {ReturnType<typeof createPayslipCheck>} */ let card;
/** @type {number[]} */ let went;
/** @param {Record<string, any>} [o] */
const pass = (o = {}) => card.paint(/** @type {any} */ ({ key: '2026-12-18', inHand: true, day: '18 Dec', due: true, last: null, payslip: '18 December', hasBh: false, hasBox: false, code: '1257L', recognised: true,
    ytd: { copy: '', from: '', next: false }, lumps: [], days: null, figuresOn: () => ({ money: MONEY, hours: HOURS }), ...o }));
const el = (/** @type {string} */ sel) => /** @type {any} */ (doc.querySelector(`#payCheck ${sel}`));
const press = (/** @type {string} */ sel) => { const b = el(sel); assert.ok(b, `${sel} is on the page`); b.dispatchEvent(new win.Event('click', { bubbles: true })); };
const type = (/** @type {string} */ text) => { const box = el('#payCheckIn'); box.value = text; box.dispatchEvent(new win.Event('input', { bubbles: true })); return box; };

beforeEach(() => {
    const d = domFrom(BODY); doc = d.document; win = d.window; restore = installDom(d.document, d.window);
    /** @type {any} */ (globalThis).matchMedia = () => ({ matches: false });
    Object.assign(win.HTMLElement.prototype, { scrollIntoView() {}, getClientRects: () => [{}], getBoundingClientRect: () => ({ top: 0, bottom: 0 }) });   // linkedom lays nothing out
    /** @type {any} */ (globalThis).window = win;
    went = [];
    card = createPayslipCheck({ setOther: () => {}, goTo: num => { went.push(num); pass(); } });
});
afterEach(() => { delete (/** @type {any} */ (globalThis)).window; restore(); });

/** To the rest day worked, said to differ. */
const toRdw = () => { press('[data-say="diff"]'); press('[data-say="diff"]'); for (let i = 0; i < 4; i++) press('.pck-line--now [data-say="same"]'); press('.pck-line--now [data-say="diff"]'); };

describe('a pass lands while somebody is using the check', () => {
    test('the same figures again: nothing is redrawn — the box, its text and the two answers are the very elements a finger is on', () => {
        pass(); toRdw();
        const box = type('8.5'), answer = el('[data-do="theirs"]');
        assert.ok(answer, 'premise: the answers are offered');
        pass();
        assert.equal(el('#payCheckIn') === box, true, 'the box was replaced');
        box.dispatchEvent(new win.Event('change', { bubbles: true }));   // leaving the box, on the way to the answer
        assert.equal(el('[data-do="theirs"]') === answer, true, 'the answer was replaced between a press and its release, and the tap lost');
    });
    test('the calendar’s days arrive: the line gains its weeks, and what is half typed is still there', () => {
        pass(); toRdw(); type('8.');
        assert.equal(el('.pck-weeks'), null, 'premise: nothing from the calendar yet');
        pass({ days: [RDW] });
        assert.match(el('.pck-weeks').textContent, /05\/12Thu\s3\sDec8\.00/);
        assert.equal(el('#payCheckIn').value, '8.');
    });
    test('another payslip starts at its own first question; back again, this one is where it was left', () => {
        pass(); toRdw();
        pass({ key: '2026-11-20' });
        assert.equal(el('.pck-line--now').dataset.line, 'bank');
        pass();
        assert.equal(el('.pck-line--now').dataset.line, 'rdw');
        card.forget(); pass();
        assert.equal(el('.pck-line--now').dataset.line, 'bank', 'cleared, it starts again');
    });
    test('not in hand, not shown — unless the last payslip is still to be checked: then it is named, nothing is priced for it, and opening goes there', () => {
        const root = /** @type {any} */ (doc.getElementById('payCheck')), next = { key: '2027-01-15', inHand: false, day: '15 Jan', due: false, figuresOn: () => { throw new Error('priced'); } };
        pass(next);
        assert.equal(root.hidden, true);
        pass({ ...next, last: { num: 59, day: '18 Dec' } });
        assert.deepEqual([root.hidden, root.dataset.state, el('#payCheckChip').textContent, el('#payCheckBody').innerHTML], [false, 'todo', '18 Dec', '']);
        press('#payCheckChevron');
        assert.deepEqual(went, [59]);
        assert.equal(el('.pck-line--now').dataset.line, 'bank', 'and it is there, open');
        assert.equal(el('#payCheckFold').classList.contains('open'), true);
        pass({ ...next, last: { num: 59, day: '18 Dec' } });
        assert.equal(el('#payCheckFold').classList.contains('open'), false, 'back on the next one, folded: open, it would show an empty card');
        assert.deepEqual(went, [59], 'and folding goes nowhere');
    });
});
