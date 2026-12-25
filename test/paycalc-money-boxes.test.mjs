// @lane hygiene
/**
 * paycalc-money-boxes.test.mjs — every box a member types MONEY into is read whole or not at all, and says so under it
 * (polish pass 1, 19 Dec 2026: "12abc" priced £12 and "1e6" £1,000,000 in the Year to Date pair and the premium card's
 * Taxable Pay box). The reader's rule is number-utils.test.mjs's; the wiring through the real page is
 * e2e/paycalc-money-boxes.spec.js. This holds the LIST to the markup, so a new money box cannot be left out of it,
 * and the painter to the hours boxes' recipe. Figures invented.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MONEY_BOXES, MONEY_UNREADABLE, MONEY_NO_MINUS, MONEY_LEFT_ATTR, paintMoneyWarning, markMoneyKept } from '../paycalc-inputs.js';
import { setUnread } from '../paycalc-store.js';

const HTML = readFileSync(new URL('../paycalc.html', import.meta.url), 'utf8');

// The decimal boxes that are NOT money, each with its reason.
const NOT_MONEY = {
    satH: 'hours', sunH: 'hours', bhH: 'hours', bhOtH: 'hours', otH: 'hours', rdwH: 'hours', boxH: 'hours',
    decimalHrsInput: 'the converter answers "–" for what it cannot read (decimalHoursText)',
    bpRisePct: 'a percentage, read by pctVal',
    hppYtdPayIn: 'says its own on commit (paycalc-card-inputs.js → invalid)',
    hppNextYtdPayIn: 'says its own on commit (paycalc-card-inputs.js → invalid)',
};

describe('the money boxes', () => {
    test('every decimal box in paycalc.html is a money box or named here with its reason', () => {
        const decimal = [...HTML.matchAll(/<input\b[^>]*>/g)].map(m => m[0])
            .filter(tag => /inputmode="decimal"/.test(tag)).map(tag => /id="([^"]+)"/.exec(tag)?.[1]);
        assert.ok(decimal.length > 20, 'premise: the markup was read');
        for (const id of decimal) assert.ok(MONEY_BOXES.includes(/** @type {string} */ (id)) || id in NOT_MONEY, `${id} is in neither list`);
        for (const id of MONEY_BOXES) assert.ok(decimal.includes(id), `${id} is listed but is no decimal box`);
    });
});

describe('paintMoneyWarning', () => {
    class Node {
        constructor(tag = 'div') { this.tagName = tag; this.id = ''; this.className = ''; this.value = ''; this._attrs = {}; this.dataset = {}; this.children = []; this._text = ''; this.parentElement = null; this.writes = 0;
            this.classList = { _s: new Set(), contains: c => this.classList._s.has(c), toggle: (c, on) => (on ? this.classList._s.add(c) : this.classList._s.delete(c)) }; }
        get textContent() { return this._text + this.children.map(c => c.textContent).join(''); }
        set textContent(v) { this._text = String(v); this.children = []; this.writes++; }
        setAttribute(k, v) { this._attrs[k] = String(v); }
        getAttribute(k) { return this._attrs[k] ?? null; }
        removeAttribute(k) { delete this._attrs[k]; }
        appendChild(c) { c.parentElement = this; this.children.push(c); if (c.id) nodes[c.id] = c; return c; }
        after(c) { const p = /** @type {Node} */ (this.parentElement); c.parentElement = p; p.children.splice(p.children.indexOf(this) + 1, 0, c); nodes[c.id] = c; }
        closest(sel) { let n = this; while (n) { if (n.className.split(' ').includes(sel.slice(1))) return n; n = n.parentElement; } return null; }
    }
    /** @type {Record<string, any>} */ let nodes = {};
    /** A field: its name, the £ box, its hint — or a pair of boxes in one row. @param {string} value @param {boolean} [pair] */
    function field(value, pair = false) {
        nodes = {};
        global.document = /** @type {any} */ ({
            getElementById: (/** @type {string} */ id) => nodes[id] ?? null,
            createElement: (/** @type {string} */ t) => { const n = new Node(t); n.ownerDocument = global.document; return n; },
            createTextNode: (/** @type {string} */ x) => ({ textContent: x }),
        });
        const wrap = new Node(); wrap.className = pair ? 'field' : 'field-pair';   // Year to Date: a pair of COLUMNS, each its own field
        const row = pair ? wrap.appendChild(Object.assign(new Node(), { className: 'field-pair' }))
            : wrap.appendChild(Object.assign(new Node(), { className: 'field-col' }));
        const pfx = row.appendChild(Object.assign(new Node(), { className: pair ? 'pfx field-col' : 'pfx' }));
        const input = Object.assign(new Node('input'), { id: 'ytdPay', value });
        pfx.appendChild(input); nodes.ytdPay = input;
        input.ownerDocument = global.document; global.document.activeElement = input;   // being typed in, unless a test says not
        input.setAttribute('aria-describedby', 'ytdHint');
        return { wrap, row, pfx, input, warn: () => nodes.ytdPayUnreadable ?? null };
    }
    test('an unreadable figure is said under its £ box, spoken without its ⚠, named by the box and marked invalid', () => {
        const f = field('12abc');
        paintMoneyWarning('ytdPay');
        const w = f.warn();
        assert.ok(w, 'built on first need');
        assert.equal(f.row.children[f.row.children.indexOf(f.pfx) + 1], w, 'straight under the £ box');
        assert.equal(w.className, 'val-warn', 'the hours boxes\' calm style');
        assert.equal(w.getAttribute('role'), 'status');
        assert.equal(w.classList.contains('show'), true);
        assert.equal(w.textContent, MONEY_UNREADABLE);
        assert.equal(MONEY_UNREADABLE, '⚠ Type an amount in pounds and pence, for example 1,234.56');
        assert.equal(w.children[0].getAttribute('aria-hidden'), 'true');
        assert.equal(f.input.getAttribute('aria-describedby'), 'ytdHint ytdPayUnreadable', 'the hint the box already names is kept');
        assert.equal(f.input.getAttribute('aria-invalid'), 'true');
    });
    test('a row of two boxes (back pay\'s Old → New) takes it under the row, never between them', () => {
        const f = field('1e6', true);
        paintMoneyWarning('ytdPay');
        assert.equal(f.wrap.children[1], f.warn(), 'after the pair\'s row');
    });
    test('it goes once the box reads, and is written only on a change', () => {
        const f = field('1e6');
        paintMoneyWarning('ytdPay');
        const writes = f.warn().writes;
        paintMoneyWarning('ytdPay');
        assert.equal(f.warn().writes, writes, 'written again with nothing changed');
        f.input.value = '21,000.00';
        paintMoneyWarning('ytdPay');
        assert.equal(f.warn().classList.contains('show'), false);
        assert.equal(f.warn().textContent, '');
        assert.equal(f.input.getAttribute('aria-invalid'), null);
    });
    test('a box LEFT holding a shape on its way to a figure says so; typed in again, it does not (review of v30.19)', () => {
        for (const [v, words] of [['.', MONEY_UNREADABLE], ['-', MONEY_UNREADABLE], ['1,234,5', MONEY_UNREADABLE], ['−151.86', MONEY_NO_MINUS]]) {
            const f = field(v);
            f.input.setAttribute(MONEY_LEFT_ATTR, '1');
            paintMoneyWarning('ytdPay');
            assert.equal(f.warn()?.classList.contains('show'), true, v);
            assert.equal(f.warn().textContent, words, v);
            f.input.removeAttribute(MONEY_LEFT_ATTR);
            paintMoneyWarning('ytdPay');
            assert.equal(f.warn().classList.contains('show'), false, `${v} while typed`);
        }
    });
    test('a box nobody is typing in counts as left, though no change said so — a "." restored on load is warned', () => {
        const f = field('.');
        global.document.activeElement = null;
        paintMoneyWarning('ytdPay');
        assert.equal(f.warn()?.classList.contains('show'), true, 'restored unfinished, not focused');
        f.input.value = '12.50';
        paintMoneyWarning('ytdPay');
        assert.equal(f.warn().classList.contains('show'), false, 'a finished figure there reads');
    });
    // TYPING NEVER ENDS "Not saved" (second check, 25 Dec 2026): with the mark gone at the first key, the same figure typed again fired no
    // `change`, so nothing saved it and nothing said so. What the box says is what is wrong with it NOW, once per line.
    test('a figure the device did not keep says so while it is typed again, gives way to a figure that cannot be read, and comes back', () => {
        const f = field('612.40');
        const LINE = '⚠ Not saved — this device didn’t keep it. Try again.';
        markMoneyKept(f.input, false);
        paintMoneyWarning('ytdPay');
        assert.equal(f.warn().textContent, LINE);
        assert.equal(f.input.getAttribute('aria-invalid'), null, 'the figure is not at fault');
        const said = f.warn().writes;
        for (const v of ['6', '612.4', '612.40']) { f.input.value = v; paintMoneyWarning('ytdPay'); }
        assert.equal(f.warn().writes, said, 'the same line was written again, so a screen reader hears it at every key');
        f.input.value = '612abc'; paintMoneyWarning('ytdPay');
        assert.equal(f.warn().textContent, MONEY_UNREADABLE);
        assert.equal(f.input.getAttribute('aria-invalid'), 'true');
        f.input.value = '612.40'; paintMoneyWarning('ytdPay');
        assert.equal(f.warn().textContent, LINE);
        assert.equal(f.input.getAttribute('aria-invalid'), null);
        // While something has to load first the box says that, and once it has, that no longer (`notKeptLine`).
        setUnread('settings'); paintMoneyWarning('ytdPay');
        assert.match(f.warn().textContent, /^⚠ Not saved — your settings couldn’t be loaded\. Select Try again first\.$/);
        setUnread(null); paintMoneyWarning('ytdPay');
        assert.equal(f.warn().textContent, LINE);
        markMoneyKept(f.input, true); paintMoneyWarning('ytdPay');
        assert.equal(f.warn().classList.contains('show'), false);
    });
    test('a figure that reads, or one on its way, builds nothing', () => {
        for (const v of ['', '21,000.40', '£1,234', '12.', '-', '−5', ',5']) {
            const f = field(v);
            paintMoneyWarning('ytdPay');
            assert.equal(f.warn(), null, v);
        }
    });
});
