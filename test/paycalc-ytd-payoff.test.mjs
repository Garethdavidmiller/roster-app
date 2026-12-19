// @lane hygiene
// paycalc-ytd-payoff.test.mjs — the line under Income Tax that says what the Year to Date figures changed
// (paycalc-ytd-payoff.js), and the figure it is worked out from, `pricePayslip`'s additive `taxStandalone`
// (paycalc-calc.js). No mocks, no DOM. The line on the page, through calculate(), is e2e/paycalc-ytd-payoff.spec.js's.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ytdPayoff } from '../paycalc-ytd-payoff.js';
import { pricePayslip, computeTax, getThresholds, takeHomeInputs, YTD_FIT_TOLERANCE } from '../paycalc-calc.js';

const T = getThresholds('2026/27');
/** A 2026/27 payslip priced by the one pipeline, with `taxOptions` as given. Invented figures. */
const price = (/** @type {number} */ gross, /** @type {object} */ taxOptions = {}, taxCode = '1257L') =>
    pricePayslip({ gross, pension: 150, taxCode, thresholds: T, plan: 'none', pgLoan: false, taxOptions });
/** Tax Paid that FITS 1257L on `pay` by the payslip before period `n` (invariant 18): what the code takes. */
const fitting = (/** @type {number} */ pay, /** @type {number} */ n) => computeTax(pay, '1257L', T, { ytdPay: 0, ytdTax: 0, periodN: n - 1 }).tax;

describe('pricePayslip — taxStandalone is additive', () => {
    test('with no Year to Date figures it IS the tax, and nothing else moves', () => {
        const r = price(3300);
        assert.equal(r.usingCumulative, false);
        assert.equal(r.taxStandalone, r.tax);
        assert.equal(r.tax, computeTax(3150, '1257L', T, { otherDeductions: r.ni }).tax, 'the tax is computeTax’s own, as before');
    });

    test('where the figures were used, it is this payslip alone — computeTax with no figures — and the tax is unchanged', () => {
        const opts = { ytdPay: 40000, ytdTax: fitting(40000, 11), periodN: 11 };
        const r = price(3838.61, opts);
        assert.equal(r.usingCumulative, true, 'premise: the pair fits, so it is used');
        assert.equal(r.taxStandalone, price(3838.61, { periodN: 11 }).tax, 'the payslip alone');
        assert.equal(r.tax, computeTax(3688.61, '1257L', T, { ...opts, otherDeductions: r.ni }).tax, 'the cumulative tax as before');
        assert.ok(r.taxStandalone - r.tax > YTD_FIT_TOLERANCE, `premise: a lump payslip far apart (${r.tax} / ${r.taxStandalone})`);
    });

    test('a misfit or a week 1 / month 1 code did not use them, so the two are the same figure', () => {
        const misfit = price(3300, { ytdPay: 21000, ytdTax: 2000, periodN: 9 });
        assert.ok(misfit.ytdMisfit, 'premise: a misfit');
        assert.equal(misfit.taxStandalone, misfit.tax);
        const m1 = price(3300, { ytdPay: 21000, ytdTax: fitting(21000, 9), periodN: 9 }, '1257L M1');
        assert.equal(m1.usingCumulative, false);
        assert.equal(m1.taxStandalone, m1.tax);
    });
});

describe('ytdPayoff — the words', () => {
    const used = { usingCumulative: true, refund: 0, payLimited: false };

    test('more than the tolerance apart: the size in words, then both figures', () => {
        assert.equal(ytdPayoff({ ...used, tax: 603, taxStandalone: 626 }),
            'With your Year to Date figures, this payslip’s Income Tax is <strong>£23.00\u00a0less</strong> (£603.00, not £626.00 worked out from this payslip alone).');
        assert.equal(ytdPayoff({ ...used, tax: 1626.5, taxStandalone: 1603 }),
            'With your Year to Date figures, this payslip’s Income Tax is <strong>£23.50\u00a0more</strong> (£1,626.50, not £1,603.00 worked out from this payslip alone).');
    });

    test('under the £2 fit tolerance it is "about the same", calmly; under a penny, "the same"', () => {
        assert.equal(ytdPayoff({ ...used, tax: 436.4, taxStandalone: 436.6 }),
            'With your Year to Date figures, this payslip’s Income Tax is about the same as this payslip alone (£0.20\u00a0less).');
        assert.match(ytdPayoff({ ...used, tax: 100, taxStandalone: 101.99 }), /about the same as this payslip alone \(£1\.99\u00a0less\)/);
        assert.match(ytdPayoff({ ...used, tax: 100, taxStandalone: 102 }), /<strong>£2\.00\u00a0less<\/strong>/, 'the tolerance itself is not "about the same"');
        assert.equal(ytdPayoff({ ...used, tax: 436.6, taxStandalone: 436.6 }),
            'With your Year to Date figures, this payslip’s Income Tax is the same as worked out from this payslip alone.');
    });

    test('never a minus sign beside a deduction', () => {
        for (const [tax, taxStandalone] of [[603, 626], [626, 603], [100, 101], [101, 100]]) {
            assert.doesNotMatch(ytdPayoff({ ...used, tax, taxStandalone }), /[−-]£/);
        }
    });

    test('nothing where the figures were not used, nor on a refund or a pay-limited payslip', () => {
        assert.equal(ytdPayoff({ ...used, usingCumulative: false, tax: 603, taxStandalone: 626 }), '');
        assert.equal(ytdPayoff({ ...used, refund: 0.005, tax: 0, taxStandalone: 26 }), '', 'a refund of half a penny is _refundNote’s too');
        assert.notEqual(ytdPayoff({ ...used, refund: 0.004, tax: 0, taxStandalone: 26 }), '', 'under it, the refund note is silent, so the line speaks');
        assert.equal(ytdPayoff({ ...used, payLimited: true, tax: 2975.44, taxStandalone: 436.6 }), '');
    });
});

// ── THROUGH THE PIPELINE calculate() RUNS: takeHomeInputs → pricePayslip → ytdPayoff ─────────────
// Rule 5: the figures are used only on the payslip straight after their source, so on the source payslip
// itself the line must stay silent however full the boxes are.
describe('ytdPayoff on takeHomeInputs’ own pricing', () => {
    const P = (/** @type {number} */ num) => ({ num });
    const TY = { first: 2 };   // internal payslip 50 is the year's 1st here (periodInTaxYear: num − 48 − first + 1)
    const run = (/** @type {number} */ onScreen, /** @type {number} */ ytdSrc, /** @type {number} */ gross) => {
        const { pricing } = takeHomeInputs({ p: P(onScreen), ty: TY, gross, thresholds: T, plan: 'none', pgLoan: false, slSkip: false,
            backPay: { pNum: 0, amount: 0, included: false }, premium: { amount: 0, included: false },
            pensionBox: 150, pensionDefault: 150, ytdPay: 40000, ytdTax: fitting(40000, 11), ytdSrc, taxCode: '1257L' });
        return ytdPayoff(pricePayslip(pricing));
    };
    test('the payslip after the source says what they changed; the source itself, and the one after that, say nothing', () => {
        assert.match(run(60, 59, 3838.61), /<strong>£[\d.,]+\u00a0less<\/strong>/);
        assert.equal(run(59, 59, 3838.61), '', 'the source payslip');
        assert.equal(run(61, 59, 3838.61), '', 'two after the source');
    });
});

// ── "SHARPEN" IS RETIRED FROM EVERY RENDERED WORD (Release 3) ─────────────────────────────────────────
// It told a member the figures did something without saying what, or where. The card, the help, the payslip check and
// the guide now say which payslip uses them and what they changed. Comments may still use the word: only what a member
// can read is scanned.
test('no Pay Calculator word a member reads says "sharpen"', () => {
    const ROOT = new URL('../', import.meta.url);
    const read = (/** @type {string} */ f) => readFileSync(new URL(f, ROOT), 'utf8');
    const noHtmlComments = (/** @type {string} */ t) => t.replace(/<!--[\s\S]*?-->/g, '');
    const noJsComments = (/** @type {string} */ t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
    const texts = {
        'paycalc.html': noHtmlComments(read('paycalc.html')),
        'paycalc-guide.html': noHtmlComments(read('paycalc-guide.html')),
        ...Object.fromEntries(['paycalc-periods.js', 'paycalc-help.js', 'paycalc-breakdown.js', 'paycalc-ytd-card.js', 'paycalc-ytd-payoff.js']
            .map(f => [f, noJsComments(read(f))])),
    };
    for (const [file, text] of Object.entries(texts)) assert.doesNotMatch(text, /sharpen/i, file);
});
