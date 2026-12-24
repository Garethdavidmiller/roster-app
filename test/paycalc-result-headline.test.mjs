// @lane hygiene
/**
 * paycalc-result-headline.test.mjs — the headline figure and the words beside it must agree.
 * Run: node scripts/run-tests.mjs test/paycalc-result-headline.test.mjs   (part of `npm run test:hygiene`)
 *
 * @nodeps-safe — runs on a bare checkout with nothing installed.
 *
 * ── ORGANISED BY WHAT A WRONG ANSWER COSTS ──────────────────────────────────────────────────────
 *
 * This module has one job and one failure mode, and a per-function suite would miss it. Both of its
 * branches are trivially right in isolation: the actual path says "actual", the estimate path says
 * "estimated". The defect is not INSIDE a branch — it is BETWEEN them, and it is silent.
 *
 * CALLING AN ESTIMATE AN ACTUAL is the expensive direction. A member reading "✅ Your Actual
 * Take-Home Pay" over a figure the calculator guessed has no reason to check it against anything;
 * that is the whole point of the label. Nothing throws, the number is plausible, and the two differ
 * by real money — which is the only reason the actuals overlay exists at all.
 *
 * A STALE TARGET is how that happens in practice. Seven DOM targets, two paths: leave one unwritten
 * on one path and it keeps the previous render's value. Switching periods is enough to produce it.
 * So the renderer is asserted to write every target on BOTH paths, against a recording fake DOM —
 * a harness that only checked the values it expected could not see a target nobody wrote.
 *
 * SAYING TWO DIFFERENT THINGS is the third: the visible label and the accessible name are built
 * from one branch deliberately, because a screen-reader user and a sighted user must not disagree
 * about whether the number in front of them is confirmed.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { headlineLabels, renderResultHeadline, renderYtdLine, renderUnpricedPayslip, renderActualCheck } from '../paycalc-result-headline.js';

const PAYDAY = new Date(2026, 8, 25);          // Fri 25 Sep 2026
const ACTUAL = { gross: 4200, tax: 700, ni: 300, sl: 0, net: 3200 };

// ── a recording fake DOM ────────────────────────────────────────────────────────────────────────
// It records WHICH targets were touched, not only what they were set to. That distinction is the
// point: the defect this file exists for is a target nobody wrote.
const TARGETS = ['netLabel', 'netDisplay', 'summary', 'bdBtn', 'stickyAmount', 'stickyLabel', 'stickyTotal'];
function fakeDom() {
    /** @type {Record<string, any>} */ const els = {};
    // `ownerDocument` is not decoration: setStatus (status-text.js) builds the hidden-glyph span as
    // real NODES rather than an innerHTML template, so an element without one throws. A stub that
    // papered over that would be testing a different function from the one that ships.
    const doc = {
        getElementById: (/** @type {string} */ id) => els[id] ?? null,
        createElement: () => node(),
        createTextNode: (/** @type {string} */ t) => ({ nodeText: String(t) }),
    };
    function node(id = '') {
        return {
            id, ownerDocument: doc, written: new Set(),
            attrs: /** @type {Record<string,string>} */ ({}), kids: /** @type {any[]} */ ([]),
            _t: '', _h: '',
            set textContent(v) { this._t = String(v); this.kids = []; this.written.add('textContent'); },
            // Reads back the whole rendered string, children included — the same thing the real
            // platform does, and what lets an assertion see what a member would read.
            get textContent() {
                return this._t + this.kids.map(k => k.nodeText ?? k.textContent ?? '').join('');
            },
            set innerHTML(v) { this._h = String(v); this.written.add('innerHTML'); },
            get innerHTML() { return this._h; },
            setAttribute(k, v) { this.attrs[k] = String(v); this.written.add(`@${k}`); },
            getAttribute(k) { return this.attrs[k] ?? null; },
            appendChild(k) { this.kids.push(k); return k; },
            append(...k) { this.kids.push(...k); },
        };
    }
    for (const id of TARGETS) els[id] = node(id);
    globalThis.document = /** @type {any} */ (doc);
    return els;
}
/** What the member actually reads on the card and in the strip. */
const visible = (els) => `${els.netLabel.textContent} | ${els.stickyLabel.innerHTML} | ${els.stickyAmount.textContent}`;

describe('an estimate is never called an actual, and an actual is never called an estimate', () => {
    test('the actual path says ACTUAL in every place it speaks', () => {
        const L = headlineLabels({ hasActual: true, payday: PAYDAY });
        assert.match(L.netLabel, /actual take-home pay/);
        assert.match(L.stickyLabelHtml, /Actual · /);
        assert.match(L.stickyWords, /^Actual, /);
        assert.ok(!/[Ee]stimated/.test(L.stickyLabelHtml), 'the strip must not hedge a confirmed figure');
    });

    test('the estimate path says ESTIMATED in every place it speaks', () => {
        const L = headlineLabels({ hasActual: false, payday: PAYDAY });
        assert.match(L.netLabel, /Estimated/);
        assert.match(L.stickyLabelHtml, /Estimated · /);
        assert.match(L.stickyWords, /^Estimated, /);
        assert.ok(!/Actual/.test(L.stickyLabelHtml));
    });

    // "Estimated · 18 Dec payslip · £3,003.16 ›" (evolution plan, Release 7; review 2's finding 6): the confidence, then
    // the payslip by its payday — never "Paid", which read as money already in the bank — then the £. The › is the
    // stylesheet's (paycalc-panels.css), with empty alternative text. The name holds the same words, then the act.
    test('the bar reads "Estimated · 18 Dec payslip", the £, and is named by the same words then "go to the result"', () => {
        const els = fakeDom();
        renderResultHeadline({ actual: null, net: 3003.16, payday: new Date(2026, 11, 18, 12) });
        assert.equal(els.stickyLabel.innerHTML.replace(/<[^>]+>/g, ''), 'Estimated · 18\u00a0Dec payslip', 'the date held together by a no-break space');
        assert.equal(els.stickyAmount.textContent, '£3,003.16');
        assert.equal(els.stickyTotal.getAttribute('aria-label'), 'Estimated, 18 Dec payslip, £3,003.16 — go to the result');
        assert.doesNotMatch(els.stickyLabel.innerHTML, /Paid|💷/u, 'no "Paid", and no glyph the words do not need');
    });

    test('the breakdown button changes JOB, not just wording', () => {
        // With a confirmed figure on screen the panel below is a COMPARISON, not a breakdown of the
        // number above it. A member told "full pay breakdown" would read the estimate as the detail
        // of their actual pay.
        assert.match(headlineLabels({ hasActual: true,  payday: PAYDAY }).bdBtnHtml, /Compare with estimate/);
        assert.match(headlineLabels({ hasActual: false, payday: PAYDAY }).bdBtnHtml, /Full pay breakdown/);
    });

    test('the headline FIGURE follows the label — the actual, not the estimate', () => {
        const els = fakeDom();
        renderResultHeadline({ actual: ACTUAL, net: 2900, payday: PAYDAY });
        assert.equal(els.netDisplay.textContent, '£3,200.00');
        assert.equal(els.stickyAmount.textContent, '£3,200.00', 'the strip must not carry the estimate under an actual label');
        assert.match(els.summary.innerHTML, /Calculator estimate.*£2,900\.00/s, 'and the estimate is shown as the comparison');
        assert.match(els.summary.innerHTML, /<div class="sum-row sum-compare"[ >]/, 'a class, not an inline style (whole-app review, 24 Nov 2026)');
    });
});

describe('a stale target — the silent way the two get crossed', () => {
    test('every shared target is written on BOTH paths', () => {
        const SHARED = ['netLabel', 'bdBtn', 'stickyAmount', 'stickyLabel', 'stickyTotal'];
        for (const actual of [ACTUAL, null]) {
            const els = fakeDom();
            renderResultHeadline({ actual, net: 2900, payday: PAYDAY });
            for (const id of SHARED) {
                assert.ok(els[id].written.size > 0,
                    `#${id} was not written on the ${actual ? 'actual' : 'estimate'} path — it keeps `
                    + 'whatever the previous render left there, which is how a confirmed figure ends '
                    + 'up under an estimate label');
            }
        }
    });

    test('rendering an estimate after an actual leaves nothing of the actual behind', () => {
        // The real sequence: a member on a payslip with imported actuals switches to one without.
        const els = fakeDom();
        renderResultHeadline({ actual: ACTUAL, net: 2900, payday: PAYDAY });
        const before = visible(els);
        renderResultHeadline({ actual: null, net: 2900, payday: new Date(2026, 9, 23) });
        const after = visible(els);
        assert.notEqual(after, before);
        assert.ok(!/Actual/.test(after), `the actual label survived into the estimate render: ${after}`);
        assert.equal(els.stickyAmount.textContent, '£2,900.00');
    });

    test('#summary and #netDisplay are the targets the estimate path leaves alone, and that is deliberate', () => {
        // Named rather than left to be noticed: the coordinator (paycalc-price-and-paint.js) writes the estimate's
        // figure, and the ordinary summary rows are paycalc-breakdown.js's. If that ever stops being true
        // this test says so.
        const els = fakeDom();
        renderResultHeadline({ actual: null, net: 2900, payday: PAYDAY });
        assert.equal(els.summary.written.size, 0);
        assert.equal(els.netDisplay.written.size, 0);
    });

    // A PAYSLIP WITH NO FIGURE (18 Nov 2026). calculate() stops before the headline on a payslip it
    // cannot price, so "£–" kept the previous payslip's label — "(inc. back pay)" over no figure at all.
    test('a payslip with no figure keeps no other payslip\'s label — the slot is named plainly', () => {
        const els = fakeDom();
        els.unpricedPayslipNote = { textContent: '', hidden: true };
        /** @type {any} */ (globalThis.document).body = { classList: { toggle() {} } };
        renderResultHeadline({ actual: null, net: 2900, payday: PAYDAY, bpThisPeriod: 512.34 });
        assert.match(els.netLabel.textContent, /includes back pay/, 'premise: the payslip before said what it includes');
        renderUnpricedPayslip('No estimate for this payslip.');
        assert.equal(els.netLabel.textContent, headlineLabels({ hasActual: false, payday: null }).netLabel);
        assert.doesNotMatch(els.netLabel.textContent, /includes/);
        assert.equal(els.netDisplay.textContent, '£–');
        assert.equal(els.stickyAmount.textContent, '£–');
        assert.equal(els.unpricedPayslipNote.hidden, false, 'and the line says why');
    });
});

describe('the visible label and the accessible name say the same thing', () => {
    for (const hasActual of [true, false]) {
        test(`${hasActual ? 'actual' : 'estimate'}: both name the same payslip and the same confidence`, () => {
            const L = headlineLabels({ hasActual, payday: PAYDAY });
            const word = hasActual ? 'Actual' : 'Estimated';
            assert.match(L.stickyLabelHtml, new RegExp(word));
            assert.match(L.stickyWords, new RegExp(word));
            // v18.14: the payday is the load-bearing half — a scrolled-away £ must name WHICH
            // payslip, because the back-pay lump lands on exactly one.
            assert.match(L.stickyLabelHtml, /25\u00a0Sep/, 'the bar holds its date together');
            assert.match(L.stickyWords, /25 Sep/);
        });
    }
});

// ── THE BAR'S NAME CONTAINS WHAT THE STRIP SHOWS (WCAG 2.5.3 Label in Name, v25.27) ──────────────
//
// axe checks it word by word from 4.14: the strip's visible words — its label, then the amount — must
// stand in the bar's accessible name in that order and side by side, because somebody driving the
// phone by voice says what they see. Driven through the real render, on every branch the label has,
// and read off the elements the member reads. axe's word rule restated small: case-folded, a bracketed
// aside dropped, anything not a letter or a digit a gap (the emoji, the £ and the "·" included).
describe('the take-home bar is named by what it shows', () => {
    const words = (/** @type {string} */ t) => t.normalize('NFKD').toLowerCase().replace(/\([^()]*\)/g, ' ')
        .split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    const inOrder = (/** @type {string} */ name, /** @type {string} */ shown) => {
        const n = words(name), v = words(shown);
        return n.some((_, i) => v.every((w, j) => n[i + j] === w));
    };
    const CASES = [
        ['an actual, with its payday', { actual: ACTUAL, net: 2900, payday: PAYDAY }],
        ['an estimate, with its payday', { actual: null, net: 2900, payday: PAYDAY }],
        ['an estimate, no period', { actual: null, net: 2900, payday: null }],
        ['an estimate carrying back pay, no period', { actual: null, net: 2900, payday: null, bpThisPeriod: 400 }],
    ];
    for (const [what, cfg] of CASES) {
        test(what, () => {
            const els = fakeDom();
            renderResultHeadline(/** @type {any} */ (cfg));
            const shown = `${els.stickyLabel.innerHTML.replace(/<[^>]+>/g, ' ')} ${els.stickyAmount.textContent}`;
            const name = els.stickyTotal.getAttribute('aria-label');
            assert.ok(inOrder(name, shown), `the strip shows "${shown.replace(/\s+/g, ' ').trim()}" but is named "${name}"`);
            // Pressing it scrolls to the result and opens nothing — it promised the breakdown. Said
            // without "tap" (desktop audit, 7 Nov 2026): a keyboard reaches the bar as well as a thumb.
            assert.match(name, / — go to the result$/, 'and the name still says what pressing it does');
            assert.doesNotMatch(name, /\btap\b/i, 'in words a keyboard user can follow too');
        });
    }
});

describe('what the estimate says it INCLUDES', () => {
    const L = (o) => headlineLabels({ hasActual: false, payday: PAYDAY, ...o }).netLabel;

    test('back pay and the Holiday Pay Premium together, each hedged only when unconfirmed', () => {
        assert.match(L({ bpThisPeriod: 500, hppForPeriod: 200 }), /\(includes back pay and Holiday Pay Premium\)/);
        assert.match(L({ bpThisPeriod: 500, hppForPeriod: 200, bpIsEstimate: true }), /includes estimated back pay and Holiday Pay Premium\)/);
        assert.match(L({ bpThisPeriod: 500, hppForPeriod: 200, hppIsEstimate: true }), /includes back pay and estimated Holiday Pay Premium\)/,
            'an estimated premium beside confirmed back pay was described as confirmed');
    });

    test('either alone', () => {
        assert.match(L({ bpThisPeriod: 500 }), /\(includes back pay\)/);
        assert.match(L({ hppForPeriod: 200 }), /\(includes Holiday Pay Premium\)/);
        assert.equal(L({ hppForPeriod: 200, hppIsEstimate: true }), '💷 Estimated take-home pay (includes estimated Holiday Pay Premium)');
    });

    test('the most-read line spells out what it includes — no "HPP", no "inc." (5 Dec 2026)', () => {
        assert.doesNotMatch(L({ bpThisPeriod: 500, hppForPeriod: 200, hppIsEstimate: true }), /\bHPP\b|\binc\./);
    });

    test('neither — no empty parenthesis', () => {
        assert.equal(L({}), '💷 Estimated take-home pay');
    });

    test('the composition does not reach the strip when a payslip is named', () => {
        // Deliberate: the strip stays compact, and what has to survive scrolling is WHICH payslip,
        // not what the figure is made of.
        const s = headlineLabels({ hasActual: false, payday: PAYDAY, bpThisPeriod: 500, hppForPeriod: 200 });
        assert.ok(!/includes/.test(s.stickyLabelHtml));
    });

    test('…but the no-payday fallback DOES carry it, and that asymmetry is inherited', () => {
        // Found by mutation: the first version of the test above claimed the composition never
        // reaches the strip, which is false for the branch where no period is selected — and the
        // test passed only because it never exercised that branch. The behaviour predates this
        // module and the extraction was behaviour-preserving, so it is PINNED here rather than
        // tidied. With no payslip to name, the strip has nothing else to say, which is a defensible
        // reason for the difference; if it is ever made consistent, that is a product decision and
        // this test is where it gets made.
        const s = headlineLabels({ hasActual: false, payday: null, bpThisPeriod: 500, hppForPeriod: 200 });
        assert.match(s.stickyLabelHtml, /Estimated take-home \(includes back pay and Holiday Pay Premium\)/);
    });
});

// ── THE YEAR TO DATE LINE (owner, 7 Nov 2026) ───────────────────────────────────────────────────
// The same discipline as the headline: written on every run, so a payslip that should be quiet
// never shows the previous payslip's line or date. When it shows is ytdUpdateFrom's rule
// (paycalc-periods.test.mjs); this pins that the renderer obeys it in both directions.
describe('the Year to Date line under the figure', () => {
    /** A line and its date span, recording what was written. */
    const lineDom = () => {
        const line = { hidden: true }, when = { textContent: '' };
        globalThis.document = /** @type {any} */ ({
            getElementById: (/** @type {string} */ id) => ({ netYtdNudge: line, netYtdNudgeDate: when })[id] ?? null,
        });
        return { line, when };
    };

    test('shows the date of the payslip to copy from, then clears both when told to be quiet', () => {
        const { line, when } = lineDom();
        renderYtdLine({ payday: new Date(2026, 9, 23, 12) });
        assert.equal(line.hidden, false);
        assert.equal(when.textContent, '23 Oct');
        renderYtdLine(null);
        assert.equal(line.hidden, true);
        assert.equal(when.textContent, '', 'a hidden line keeps no date for the next payslip to inherit');
    });

    // Call 7: on a lump's payslip the line first names the lump — written with the line, and cleared with it, so the
    // next payslip never inherits "This payslip carries your Holiday Pay Premium".
    test('names the lump it is handed, and clears it whenever the line is quiet', () => {
        const lump = { textContent: '' };
        const line = { hidden: true }, when = { textContent: '' };
        globalThis.document = /** @type {any} */ ({
            getElementById: (/** @type {string} */ id) => ({ netYtdNudge: line, netYtdNudgeDate: when, netYtdNudgeLump: lump })[id] ?? null,
        });
        renderYtdLine({ payday: new Date(2026, 11, 18, 12) }, 'This payslip carries your Holiday Pay Premium. ');
        assert.equal(lump.textContent, 'This payslip carries your Holiday Pay Premium. ');
        renderYtdLine({ payday: new Date(2026, 11, 18, 12) });
        assert.equal(lump.textContent, '', 'a payslip that carries no lump reads as it always has');
        renderYtdLine({ payday: new Date(2026, 11, 18, 12) }, 'This payslip carries your Holiday Pay Premium. ');
        renderYtdLine(null, 'This payslip carries your Holiday Pay Premium. ');
        assert.equal(line.hidden, true, 'the lump never makes the line show');
        assert.equal(lump.textContent, '');
    });

    test('a page without the line does not throw', () => {
        globalThis.document = /** @type {any} */ ({ getElementById: () => null });
        assert.doesNotThrow(() => renderYtdLine({ payday: new Date(2026, 9, 23, 12) }));
        assert.doesNotThrow(() => renderYtdLine(null));
    });
});

// ── "CHECK AGAINST YOUR PAYSLIP" NEVER TURNS UNREADABLE TEXT INTO £0 (pay audit B5, 16 Dec 2026) ──
// The boxes are type="text", so "-", "." or "abc" can be in one. parseSmartFloat reads those as 0,
// which drew a "Payslip £0.00" row whose difference was the whole estimate. Through the real
// renderer, against fake boxes, reading the table it writes.
describe('Check against your payslip — an unreadable box is not a £0 figure', () => {
    /** @param {Record<string, string>} values the boxes' text, by id */
    const checkDom = values => {
        const wrap = { hidden: true }, verdict = { innerHTML: '' }, cmp = { innerHTML: '' };
        globalThis.document = /** @type {any} */ ({
            getElementById: (/** @type {string} */ id) => ({ checkActualWrap: wrap, actualVerdict: verdict, actualCompare: cmp })[id]
                ?? (id in values ? { value: values[id] } : null),
        });
        return { cmp, verdict };
    };
    const ESTIMATE = { gross: 3000, pension: 150, tax: 400, ni: 200, net: 2250 };
    const run = (o = {}) => renderActualCheck({ inHand: true, net: 2250, taxCode: '1257L', recognised: true, deducted: 150,
        ytdFrom: '', estimate: ESTIMATE, ...o });

    for (const junk of ['-', '.', 'abc']) {
        test(`"${junk}" in the Income Tax box draws no Income Tax row`, () => {
            const { cmp } = checkDom({ actualNetInput: '2250', actualGrossInput: '2850', actualPensionInput: '',
                actualTaxInput: junk, actualNiInput: '' });
            run();
            assert.match(cmp.innerHTML, /Taxable Pay/, 'the readable figure still has its row');
            assert.doesNotMatch(cmp.innerHTML, /Income Tax/, `"${junk}" became a figure`);
            assert.doesNotMatch(cmp.innerHTML, /£0\.00/, 'a phantom £0 row');
        });
    }

    test('a box holding only unreadable text is as good as blank — no table at all', () => {
        const { cmp } = checkDom({ actualNetInput: '2250', actualGrossInput: 'abc', actualPensionInput: '-',
            actualTaxInput: '.', actualNiInput: '' });
        run();
        assert.equal(cmp.innerHTML, '');
    });

    test('a close gap advises copying Year to Date figures only where calculate() says they can help the next estimate', () => {
        const { verdict } = checkDom({ actualNetInput: '2240' });
        run();
        assert.match(verdict.innerHTML, /copying your Year to Date figures brings the next estimate closer/, 'the control');
        run({ ytdHelpsNext: false });   // a week 1 code, NT, a flat rate, or the tax year's last payslip
        assert.match(verdict.innerHTML, /^<div class="check-actual-line check-near">Close — (?!.*Year to Date)/);
        // …and calculate() asks the one rule, of the payslip on screen, its tax year and the code it was priced on.
        const pass = readFileSync(new URL('../paycalc-price-and-paint.js', import.meta.url), 'utf8');
        const called = (/** @type {string} */ name) => new RegExp(`\\b${name}\\s+as\\s+([\\w$]+)`).exec(pass)?.[1] ?? name;   // under the name it is imported by
        const asked = new RegExp(`\\b${called('renderActualCheck')}\\(\\s*\\{[^;]*\\bytdHelpsNext:\\s*${called('ytdHelpsNextPayslip')}\\(\\s*([\\w$]+)\\s*,\\s*([\\w$]+)\\s*,\\s*([\\w$]+)\\s*\\)`).exec(pass);
        assert.ok(asked, 'calculate() asks the one rule');
        const [, payslip, taxYear, code] = asked;
        assert.match(pass, new RegExp(`\\bconst\\s+${payslip}\\s*=\\s*${called('periodByNum')}\\(`), 'of the payslip on screen');
        assert.match(pass, new RegExp(`\\bconst\\s+${taxYear}\\s*=\\s*${called('taxYearForPeriod')}\\(\\s*${payslip}\\s*\\)`), 'in its own tax year');
        assert.match(pass, new RegExp(`\\bcode:\\s*${code}\\b[^;]*=\\s*${called('pricePayslip')}\\(`), 'with the code it was priced on');
    });

    test('a typed £0 IS a figure (the positive control)', () => {
        const { cmp } = checkDom({ actualNetInput: '2250', actualGrossInput: '', actualPensionInput: '0',
            actualTaxInput: '', actualNiInput: '' });
        run();
        assert.match(cmp.innerHTML, /Pension contribution/);
    });
});
