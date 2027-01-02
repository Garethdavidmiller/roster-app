// @lane hygiene
// paycalc-breakdown.test.mjs — tests for paycalc-breakdown.js, the result card's pure HTML builders.
// These lock the result-card markup so a future edit to the summary/breakdown
// can't silently change what staff see. No mocks, no DOM; part of test:hygiene.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sheetFiles } from '../scripts/app-pages.mjs';
import { fmtHrsMins, buildSummaryRows, buildLoanLines, buildBreakdownRows, buildProvChips,
    buildBreakBar, taxCodeNotRecognised, ytdMisfitNote, breakdownRoundingNote, notEnteredNames, notEnteredRow } from '../paycalc-breakdown.js';
import { getThresholds, computeGross, RATE_125, RATE_150, RATE_300 } from '../paycalc-calc.js';

// Tests live in test/ but address files from the repository root.
const REPO_ROOT_URL = new URL('../', import.meta.url);

test('fmtHrsMins formats decimal hours as "Nh"/"Nh Mm"', () => {
    assert.equal(fmtHrsMins(8), '8h');
    assert.equal(fmtHrsMins(7.5), '7h 30m');
    assert.equal(fmtHrsMins(0), '0h');
    assert.equal(fmtHrsMins(1.25), '1h 15m');
});

test('fmtHrsMins carries 60 minutes into the hour — never "124h 60m"', () => {
    // 140 contracted hours less Saturday 7h 20m and Bank Holiday 7h 40m: 124.99999999999999 in floating
    // point, and the basic-pay row read "124h 60m" (whole-app review, Nov 2026).
    assert.equal(fmtHrsMins(140 - (7 + 20 / 60) - (7 + 40 / 60)), '125h');
    assert.equal(fmtHrsMins(7.999), '8h');
    // Every Saturday/bank-holiday split of the contracted hours that should come out whole, does.
    for (let sat = 0; sat <= 140 * 60; sat += 7) {
        for (const bh of [20, 40, 50, 110]) {
            if ((sat + bh) % 60) continue;
            const label = fmtHrsMins(140 - sat / 60 - bh / 60);
            assert.ok(!/60m/.test(label), `Saturday ${sat}m, bank holiday ${bh}m → ${label}`);
        }
    }
});

// buildSummaryRows
const SUM_BASE = {
    _bpThisPeriod: 0, _hppForPeriod: 0, gross: 2000, grossWithBp: 2000,
    _bpIsEstimate: false, _hppIsEstimate: false, pension: 0, sacGross: 2000,
    usingCumulative: false, tax: 300, ni: 150, slLines: '', net: 1550,
};

/**
 * The take-home row as a reader sees it: its label's words (the qualifier sub-line apart, tags gone) and its figure.
 * Read as words, not markup (29 Nov 2026): a span added to keep "take-home" on one line changed nothing on screen and
 * broke a check that matched the row's markup. The label stays exact — it is the summary's own wording.
 * @param {string} html  @returns {{ label: string, val: string|undefined }}
 */
function netRow(html) {
    const line = html.split('\n').find(l => /<div class="[^"]*\bsum-net\b/.test(l)) ?? '';
    const val = line.match(/<span class="val">([^<]*)<\/span>/)?.[1];
    const label = line.replace(/<span class="val">[\s\S]*$/, '').replace(/<span class="sum-net-sub">[^<]*<\/span>/g, '')
        .replace(/<[^>]+>/g, '').replace(/&nbsp;|\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
    return { label, val };
}

test('buildSummaryRows: plain period → Total pay, tax, NI, take-home; no Regular/pension rows', () => {
    const html = buildSummaryRows(SUM_BASE);
    assert.ok(html.includes('<span class="lbl">Total pay</span><span class="val">£2,000.00</span>'));
    // Each deduction's own figure under its own name — "Income Tax" and "National Insurance" present passed with the
    // two figures swapped.
    assert.match(html, /data-row="sum-tax"><span class="lbl">Income Tax<\/span><span class="val">−£300\.00<\/span>/);
    assert.match(html, /data-row="sum-ni"><span class="lbl">National Insurance<\/span><span class="val">−£150\.00<\/span>/);
    assert.deepEqual(netRow(html), { label: 'Estimated take-home pay', val: '£1,550.00' });
    assert.ok(!html.includes('Regular pay'), 'no Regular pay row without bp/hpp');
    assert.ok(!html.includes('Pension contribution'), 'no pension row when pension = 0');
    // …and no "Taxable Pay" row either: with nothing taken it would repeat Total pay (pay audit G5).
    assert.ok(!html.includes('data-row="sum-after-pension"'), 'no pay-after-pension row when pension = 0');
    assert.ok(!html.includes('Taxable Pay'), 'no Taxable Pay row when pension = 0');
});

test('buildSummaryRows: an over-collected year says a refund may be due — never a bare £0 tax', () => {
    // computeTax keeps the deduction at £0 and reports the over-collection; this is where it is SAID.
    const html = buildSummaryRows({ ...SUM_BASE, usingCumulative: true, tax: 0, taxRefund: 180.25 });
    assert.ok(html.includes('Income Tax'));
    assert.ok(html.includes('−£0.00'), 'the deduction line is still the £0 in the estimate');
    assert.match(html, /tax refund of about £180\.25 may be due on this payslip/);
    assert.match(html, /not included in this estimate/, 'and it says the figure above does not contain it');
    for (const quiet of [{}, { taxRefund: 0 }, { taxRefund: 0.004 }]) {
        assert.ok(!/refund/.test(buildSummaryRows({ ...SUM_BASE, ...quiet })), 'no refund → no line');
    }
    // A refund of pennies is still said (pay audit G4, 16 Dec 2026): the line's threshold is half a
    // penny, not a pound — 50p over-collected is money the member is owed.
    assert.match(buildSummaryRows({ ...SUM_BASE, usingCumulative: true, tax: 0, taxRefund: 0.5 }),
        /tax refund of about £0\.50 may be due/);
    assert.match(buildSummaryRows({ ...SUM_BASE, usingCumulative: true, tax: 0, taxRefund: 0.005 }),
        /tax refund of about £0\.01 may be due/, 'half a penny is the threshold, and it rounds to a penny shown');
});

test('buildSummaryRows: pension present adds the deduction + pay-after-pension rows', () => {
    const html = buildSummaryRows({ ...SUM_BASE, pension: 147.36, sacGross: 1852.64 });
    assert.ok(html.includes('Pension contribution</span><span class="val">−£147.36</span>'));
    assert.ok(html.includes('data-row="sum-after-pension"><span class="lbl">Taxable Pay</span><span class="val">£1,852.64</span>'));
});

// Owner's call 5 (19 Dec 2026): the pay after the pension is the payslip's own TAXABLE PAY — the same figure the
// payslip and the Year to Date card call by that name — so the result card says so. The row KEY stays
// `sum-after-pension` (the same-£ guard records rows by key, not words). The old name must not come back on the
// result card, the guide or any of the page's served files a member reads.
test('the pay after the pension is called "Taxable Pay" — the old "Pay after pension deduction" never returns', () => {
    for (const sum of [{ pension: 147.36, sacGross: 1852.64 },
        { pension: 151.86, sacGross: 3657.01, _bpThisPeriod: 500, _hppForPeriod: 120, grossWithBp: 4428.87 },
        { pension: 151.86, sacGross: 3657.01, usingCumulative: true, tax: 0, taxRefund: 42.5 }]) {
        const html = buildSummaryRows({ ...SUM_BASE, ...sum });
        assert.match(html, /data-row="sum-after-pension"><span class="lbl">Taxable Pay<\/span>/);
        assert.doesNotMatch(html, /after pension deduction/i);
    }
    for (const file of ['paycalc.html', 'paycalc-guide.html', 'paycalc-breakdown.js', 'paycalc-help.js',
        'paycalc-result-headline.js', 'guide-index.js']) {
        const text = readFileSync(new URL(file, REPO_ROOT_URL), 'utf8');
        assert.doesNotMatch(text, /after pension deduction/i, `${file} still says "after pension deduction"`);
    }
    assert.match(readFileSync(new URL('paycalc-guide.html', REPO_ROOT_URL), 'utf8'),
        /<tr><td><strong>Taxable Pay<\/strong><\/td><td>Your pay after the pension contribution/,
        'the guide\'s "Understanding the result" table names the row as the card does');
});

test('buildSummaryRows: back pay + HPP → Regular pay + both extra rows + grossWithBp Total + take-home suffix', () => {
    const html = buildSummaryRows({
        ...SUM_BASE, _bpThisPeriod: 500, _hppForPeriod: 120, grossWithBp: 2620,
    });
    assert.ok(html.includes('Regular pay</span><span class="val">£2,000.00</span>'));
    assert.ok(html.includes('Back pay lump sum (pay award)</span><span class="val">+£500.00</span>'));
    assert.ok(html.includes('Holiday Pay Premium</span><span class="val">+£120.00</span>'), 'the premium row carries its own figure');
    assert.ok(html.includes('Total pay</span><span class="val">£2,620.00</span>'), 'Total uses grossWithBp');
    assert.ok(html.includes('<span class="sum-net-sub">includes back pay and Holiday Pay Premium</span>'));
});

// The take-home qualifier is a SUB-LINE, not a suffix (v20.53)
// It used to be appended to the label: "Estimated take-home pay (inc. estimated back pay & HPP)".
// On a phone that wrapped to two lines and then ran straight into the £ figure, because `.sum-row`
// is space-between with (at the time) no gap. Reported from a real screen. The CSS gap fixes any
// long label touching its figure; keeping the qualifier off the headline is the other half, and it
// is the half a stylesheet cannot enforce — so it is pinned here.
test('buildSummaryRows: the take-home qualifier is a sub-line, never appended to the headline', () => {
    const html = buildSummaryRows({ ...SUM_BASE, _bpThisPeriod: 500, grossWithBp: 2500 });
    assert.ok(html.includes('<span class="sum-net-sub">includes back pay</span>'),
        'the qualifier must be its own element the stylesheet can size and colour');
    assert.equal(netRow(html).label, 'Estimated take-home pay',
        'nothing may follow "Estimated take-home pay" on the headline itself');
});

test('buildSummaryRows: a plain period gets NO qualifier element at all', () => {
    // An empty sub-line would still occupy a row and push the figure off the headline.
    const html = buildSummaryRows({ ...SUM_BASE });
    assert.ok(!html.includes('sum-net-sub'), 'no qualifier element when there is nothing to qualify');
});

test('buildSummaryRows: each extra carries its OWN estimate flag', () => {
    // The old nested ternary read `_bpIsEstimate` for the combined case, so a CONFIRMED back pay
    // beside an ESTIMATED HPP was described as though both were confirmed — a money figure claiming
    // more certainty than it has, which is the one thing this card must not do.
    const html = buildSummaryRows({
        ...SUM_BASE, _bpThisPeriod: 500, _hppForPeriod: 120, grossWithBp: 2620,
        _bpIsEstimate: false, _hppIsEstimate: true,
    });
    assert.ok(html.includes('<span class="sum-net-sub">includes back pay and estimated Holiday Pay Premium</span>'),
        'the estimated half must be named as estimated, and the confirmed half must not be');
    // …and the two rows above it each wear their own flag.
    assert.ok(html.includes('Back pay lump sum (pay award)</span>'), 'the confirmed back pay is not tagged "(estimated)"');
    assert.ok(html.includes('Holiday Pay Premium <span class="sum-est">(estimated)</span></span>'));
});

test('buildSummaryRows: estimate flags add "(estimated)" labels', () => {
    const html = buildSummaryRows({
        ...SUM_BASE, _bpThisPeriod: 500, _bpIsEstimate: true, _hppForPeriod: 120, _hppIsEstimate: true, grossWithBp: 2620,
    });
    assert.ok(html.includes('Back pay lump sum (pay award) <span class="sum-est">(estimated)</span>'));
    // The premium's own tag — a bare '(estimated)' anywhere was satisfied by the back-pay row's alone.
    assert.ok(html.includes('Holiday Pay Premium <span class="sum-est">(estimated)</span>'));
});

test('buildSummaryRows: cumulative tax adds the "adjusted from payslip" note; slLines injected verbatim', () => {
    const sl = '<div class="sum-row sum-ded"><span class="lbl">Student Loan</span><span class="val">−£30.00</span></div>';
    const html = buildSummaryRows({ ...SUM_BASE, usingCumulative: true, slLines: sl });
    assert.ok(html.includes('<span class="sum-est">adjusted from payslip</span>'), 'the note wears the stylesheet’s class');
    assert.ok(html.includes(sl), 'pre-rendered slLines passed through unchanged');
});

// What the Year to Date figures changed (Release 3): its own line straight under Income Tax, carrying no
// `data-row` (the same-£ guard records figures of the take-home, and a wording release never edits its record),
// and in place of the row's "adjusted from payslip" tag, which said the same in two words.
test('buildSummaryRows: the Year to Date payoff line sits straight under Income Tax, with no data-row, in place of the tag', () => {
    const line = 'With your Year to Date figures, this payslip’s Income Tax is <strong>£23.00\u00a0less</strong> (£603.00, not £626.00 worked out from this payslip alone).';
    const html = buildSummaryRows({ ...SUM_BASE, usingCumulative: true, ytdPayoffLine: line });
    const rows = html.split('\n').map(l => l.trim()).filter(Boolean);
    const at = rows.findIndex(l => l.includes('data-row="sum-tax"'));
    assert.equal(rows[at + 1], `<div class="sum-row sum-compare sum-ytd-payoff" id="ytdPayoffLine"><span class="lbl">${line}</span></div>`);
    assert.doesNotMatch(rows[at + 1], /data-row/);
    assert.doesNotMatch(rows[at], /adjusted from payslip/, 'the line says it in full');
    assert.doesNotMatch(buildSummaryRows({ ...SUM_BASE, usingCumulative: true }), /sum-ytd-payoff/, 'no line, no row');
});

// Built markup carries classes, not inline styles: an inline style is a copy of the stylesheet's
// recipe that a token change never reaches (whole-app review, 24 Nov 2026).
test('the summary and breakdown rows carry no inline style', () => {
    const rows = [
        buildSummaryRows({ ...SUM_BASE, usingCumulative: true }),
        buildBreakdownRows({ ...BD_BASE, slSkip: true, plan: 'plan2' }),
        buildBreakdownRows({ ...BD_BASE, usingCumulative: true }),
    ].join('');
    assert.doesNotMatch(rows, /style="/);
    assert.match(rows, /<span class="b-lbl bd-note-lbl">Student Loan not deducted on this payslip<\/span>/);
});

test('buildSummaryRows: Year to Date figures asking for more tax than the payslip pays say to check them', () => {
    // computeTax's `payLimited`: only a mistyped figure asks for that (whole-app review, Nov 2026).
    const html = buildSummaryRows({ ...SUM_BASE, usingCumulative: true, taxPayLimited: true });
    const taxRow = html.split('\n').find(l => l.includes('Income Tax')) ?? '';
    assert.match(taxRow, /ask for more tax than this payslip pays/);
    assert.match(taxRow, /check Taxable Pay and Tax Paid against your payslip/);
    assert.ok(!/ask for more tax/.test(buildSummaryRows({ ...SUM_BASE, usingCumulative: true })), 'quiet otherwise');
});

// YEAR TO DATE FIGURES THAT DO NOT FIT THE CODE (owner, 15 Nov 2026)
// computeTax did not use them and reports the two figures that disagree; this is where it is SAID, in
// place of the "refund may be due" line the same figures used to produce. Figures invented.
test('buildSummaryRows: figures that do not fit the code say so under Income Tax, with both figures', () => {
    const html = buildSummaryRows({ ...SUM_BASE, tax: 541, taxCode: '1100L', ytdFrom: '23 Oct',
        taxYtdMisfit: { expected: 4100.4, paid: 4900 } });
    const taxRow = html.split('\n').find(l => l.includes('Income Tax')) ?? '';
    assert.match(taxRow, /don’t fit tax code <strong>1100L<\/strong>: it would have taken about £4,100\.40 by your 23 Oct payslip, not £4,900\.00/);
    assert.match(taxRow, /So this payslip’s tax is worked out on its own\./);
    assert.match(taxRow, /If your code has just changed, payroll may give some back\./);
    assert.ok(!/may be due on this payslip/.test(html), 'no refund is claimed');
    assert.ok(!/don’t fit/.test(buildSummaryRows({ ...SUM_BASE, taxCode: '1100L' })), 'quiet when they fit');
    assert.ok(!/don’t fit/.test(buildSummaryRows({ ...SUM_BASE, taxYtdMisfit: null })), 'and when there is nothing to fit');
});

test('ytdMisfitNote: less paid than the code takes names the two things to check, and that payroll may take more', () => {
    const under = ytdMisfitNote({ expected: 3721.80, paid: 3528.20 }, '1257L', '23 Oct');
    assert.match(under, /would have taken about £3,721\.80 by your 23 Oct payslip, not £3,528\.20/);
    assert.match(under, /Check the code on that payslip matches Your Settings, and that the figures came from it\./);
    assert.match(under, /If your code was lowered since, payroll may take more than this\./);
    assert.ok(!/give some back/.test(under), 'nothing comes back when less was paid');
    const over = ytdMisfitNote({ expected: 3528.20, paid: 3721.80 }, '1257L', '23 Oct');
    assert.match(over, /If your code has just changed, payroll may give some back\./);
    assert.ok(!/take more/.test(over), 'and nothing more is taken when more was paid');
});

test('ytdMisfitNote: a code that is not plain letters and digits is described, never written in', () => {
    const note = ytdMisfitNote({ expected: 10, paid: 20 }, '<img src=x onerror=1>');
    assert.ok(!/<img/.test(note));
    assert.match(note, /don’t fit your tax code: .* by the payslip they came from, not £20\.00/);
});

// A TAX CODE THE CALCULATOR DOES NOT RECOGNISE (whole-app review, Nov 2026)
// computeTax prices it on the standard 1257L allowance and reports `recognised: false`. Only the
// "Check against your payslip" line used to read that, and it is hidden until the payslip's cut-off:
// "OT" typed for a payslip's 0T put the next-payslip estimate £241.80 high with nothing on screen.
describe('an unrecognised tax code is said under Income Tax', () => {
    test('the Income Tax row names the code, the allowance it fell back to, and where to fix it', () => {
        const html = buildSummaryRows({ ...SUM_BASE, taxCode: 'OT', taxCodeRecognised: false });
        const taxRow = html.split('\n').find(l => l.includes('Income Tax')) ?? '';
        assert.match(taxRow, /Tax code <strong>OT<\/strong> isn’t one the calculator recognises/);
        assert.match(taxRow, /standard 1257L allowance — check it in Your Settings/);
        assert.match(taxRow, /0T and D0 are written with a zero, not the letter O/);
    });

    test('a recognised code — or a caller that says nothing — adds no line', () => {
        for (const extra of [{}, { taxCode: '1257L', taxCodeRecognised: true }]) {
            assert.ok(!/recognises/.test(buildSummaryRows({ ...SUM_BASE, ...extra })), JSON.stringify(extra));
        }
    });

    test('each hint fits its slip, and a code is quoted as the payslip prints it', () => {
        assert.match(taxCodeNotRecognised('1182').row, /ends in a letter, like the L in 1257L/, 'numbers with no letter');
        assert.match(taxCodeNotRecognised('DO').field, /zero, not the letter O/);
        // Only the look-alike: an O that is no zero typed wrong gets no such hint, on the row.
        for (const code of ['NONE', '1257LNONCUM']) assert.doesNotMatch(taxCodeNotRecognised(code).field, /letter O/, code);
        assert.ok(!/zero|ends in a letter/.test(taxCodeNotRecognised('500K').row), 'no hint that does not fit');
        assert.match(taxCodeNotRecognised('OTM1').row, /<strong>OT M1<\/strong>/, 'the emergency suffix is its own word');
        assert.match(taxCodeNotRecognised('OTWK1').row, /<strong>OT WK1<\/strong>/, 'and so is the way a payslip prints it');
    });

    test('nothing typed into the box reaches the page as markup', () => {
        const { row, field } = taxCodeNotRecognised('<img src=x onerror=1>');
        assert.ok(!/<img/.test(row), 'described, never quoted');
        assert.match(row, /The tax code in Your Settings isn’t one the calculator recognises/);
        assert.ok(!/<img/.test(field));
    });
});

// buildLoanLines — a loan never shows an unexplained £0
// Moved out of calculate() whole. These pin each state's words against the REAL loan tables, so a
// threshold that moves at the next uprating moves the expected figure with it rather than the rule.
describe('buildLoanLines', () => {
    const SL = getThresholds('2026/27').sl;
    const LOAN = { sacGross: 3000, plan: 'plan2', planLabel: 'Plan 2', pgLoan: false, slUnder: 0, slPost: 0,
                   slSkip: false, slPaidOff: false, paidOffDay: '', sl: SL, tyLabel: '2026/27' };
    const zeroRow = (/** @type {string} */ lbl, key = 'sum-sl') =>
        `<div class="sum-row sum-sl-zero" data-row="${key}"><span class="lbl">${lbl}</span><span class="val">£0.00</span></div>`;

    test('a deduction is a row of its own for each loan', () => {
        assert.equal(buildLoanLines({ ...LOAN, pgLoan: true, slUnder: 66, slPost: 83 }),
            '<div class="sum-row sum-ded" data-row="sum-sl"><span class="lbl">Student Loan</span><span class="val">−£66.00</span></div>'
            + '<div class="sum-row sum-ded" data-row="sum-pg"><span class="lbl">Postgraduate Loan</span><span class="val">−£83.00</span></div>');
    });

    test('no loan says nothing — and neither does a skip or a stop with no loan to apply to', () => {
        const none = { ...LOAN, plan: 'none' };
        assert.equal(buildLoanLines(none), '');
        assert.equal(buildLoanLines({ ...none, slSkip: true }), '');
        assert.equal(buildLoanLines({ ...none, slPaidOff: true, paidOffDay: '23 Oct' }), '');
    });

    test('pay under the threshold says so, the threshold floored to the penny as computeSL floors it', () => {
        // Plan 4's 2026/27 threshold is £2,599.615… a period: rounded it would read £2,599.62, 1p above
        // the figure the deduction is worked out against.
        assert.equal(Math.round(SL.plan4.t * 100) / 100, 2599.62, 'premise: this threshold rounds UP');
        assert.equal(buildLoanLines({ ...LOAN, plan: 'plan4', planLabel: 'Plan 4 (Scotland)', sacGross: 2000 }),
            zeroRow('Student Loan — no deduction: pay after pension is under the Plan 4 (Scotland) threshold (£2,599.61 per period)'));
    });

    test('pay only just over a threshold says the repayment rounds under £1 — on either loan', () => {
        assert.equal(buildLoanLines({ ...LOAN, sacGross: 2265 }),
            zeroRow('Student Loan — no deduction: your repayment is under £1 this period (pay only just exceeds the Plan 2 threshold, £2,260.38)'));
        // The Postgraduate row once lost this case and told pay ABOVE its threshold it was under it.
        assert.equal(buildLoanLines({ ...LOAN, plan: 'none', pgLoan: true, sacGross: 1620 }),
            zeroRow('Postgraduate Loan — no deduction: your repayment is under £1 this period (pay only just exceeds the Postgraduate Loan threshold, £1,615.38)', 'sum-pg'));
    });

    test('pay EXACTLY at the threshold is not over it (pay audit G5, 16 Dec 2026)', () => {
        // computeSL takes nothing on pay that only equals the threshold, so the row must not say the pay
        // "exceeds" it. £2,260.38 is the penny-floored Plan 2 figure the row prints.
        assert.equal(buildLoanLines({ ...LOAN, sacGross: 2260.38 }),
            zeroRow('Student Loan — no deduction: pay after pension is under the Plan 2 threshold (£2,260.38 per period)'));
    });

    test('Plan 5 before 2026/27 is named as not repayable yet — the table, not the label, decides', () => {
        const y25 = { ...LOAN, plan: 'plan5', planLabel: 'Plan 5', sl: getThresholds('2025/26').sl, tyLabel: '2025/26' };
        assert.equal(buildLoanLines(y25), zeroRow('Student Loan — Plan 5 is not repayable in 2025/26 (repayments began in April 2026)'));
        assert.match(buildLoanLines({ ...y25, sl: SL, tyLabel: '2026/27', sacGross: 1500 }), /under the Plan 5 threshold \(£1,923\.07 per period\)/,
            'from 2026/27 it is an ordinary plan');
    });

    test('the stop-deducting payslip is ONE row for both loans, and outranks the per-period skip', () => {
        const both = { ...LOAN, pgLoan: true, slPaidOff: true, slSkip: true };
        assert.equal(buildLoanLines({ ...both, paidOffDay: '23 Oct' }), zeroRow('Student Loan — not deducted from your 23 Oct payslip onwards'));
        assert.equal(buildLoanLines(both), zeroRow('Student Loan — not deducted from your chosen payslip onwards'),
            'a stop the list no longer holds still says what it is');
        assert.doesNotMatch(buildLoanLines(both), /repaid/, 'never "repaid in full" — a direct debit may still be paying it off');
    });

    test('a skipped payslip is ONE row for both loans', () => {
        assert.equal(buildLoanLines({ ...LOAN, pgLoan: true, slSkip: true, slUnder: 66, slPost: 83 }),
            zeroRow('Student Loan — marked as not deducted on this payslip'));
    });
});

// buildBreakdownRows
const BD_BASE = {
    nonBhNorm: 140, rate: 21.49, gBasicNorm: 3008.6,
    satCapped: 0, r125: 26.86, gBasicSat: 0, bhCapped: 0, gBankHol: 0,
    bhOtHrs: 0, gBhOt: 0, oHrs: 0, gOvertime: 0, rHrs: 0, gRdw: 0,
    sHrs: 0, r150: 32.24, gSunday: 0, bHrs: 0, r300: 64.47, gBoxing: 0,
    peer: 0, gPeer: 0, LONDON: 286.1, otherAdj: 0, slSkip: false, plan: 'none',
    pgLoan: false, usingCumulative: false,
    _bpThisPeriod: 0, _bpIsEstimate: false, _hppForPeriod: 0, _hppIsEstimate: false,
};

test('buildBreakdownRows: a payslip across a change of grade shows the blended rate its basic is priced at', () => {
    // 7 days as a CEA and 21 as a CES: the row's own multiplication must make the figure beside it.
    const rate = (7 * 21.49 + 21 * 22.6) / 28;
    const html = buildBreakdownRows({ ...BD_BASE, rate, gBasicNorm: 140 * rate });
    assert.ok(html.includes('Basic pay — Mon–Fri (140h × £22.3225)'), html);
    assert.ok(html.includes('£3,125.15'));
});

// EVERY ROW MULTIPLIES OUT TO ITS FIGURE (18 Nov 2026). A premium is not whole pence even on a
// whole-pence grade — £21.49 × 1.25 = £26.8625 — so "16h × £26.86" sat beside £429.80, which 16 × £26.86
// is not (it is £429.76). Run through the REAL engine (computeGross prices the hours, calculate()'s own
// r125/r150/r300), then each row checked by hand arithmetic: hours × the printed rate, exactly, half up
// to the penny, must be the printed amount. On a whole-pence grade and on the blended payslip of a
// change of grade, whose 1.25× needs six places. Hours chosen off half-penny products, where the shown
// amount is itself decided by how the engine rounds a floating-point product, not by the label.
describe('buildBreakdownRows: every rate printed multiplies out to the amount beside it', () => {
    /** Exact hours × rate in pence, half up, as "£x,xxx.xx" — a reader with a calculator. */
    const byHand = (/** @type {number} */ hours, /** @type {string} */ printed) => {
        const [i, f = ''] = printed.replace(/[£,]/g, '').split('.');
        const scale = 10n ** BigInt(f.length);
        const rate = BigInt(i) * scale + BigInt(f || '0');
        const num = BigInt(Math.round(hours * 4)) * rate * 100n, den = 4n * scale;   // hours in quarters
        const pence = Number((2n * num + den) / (2n * den));
        return `£${(pence / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
    };
    const rows = (/** @type {number} */ rate) => {
        // No product here lands on an exact half-penny at either rate (2h × £26.8625 = £53.725 would),
        // and 14.5h of overtime is where four places are not enough for the blend: 14.5 × £27.9031 is
        // £404.59, the hours at the real £27.903125 £404.60.
        const hrs = { satHrs: 16, bhHrs: 7, bhOtHrs: 3, oHrs: 14.5, rHrs: 9, sHrs: 7.5, bHrs: 7 };
        const g = computeGross({ effContr: 140, rate, ...hrs, peerDays: 2, otherAdj: 0, london: 286.10 });
        return buildBreakdownRows({ ...BD_BASE, ...g, rate, r125: rate * RATE_125, r150: rate * RATE_150, r300: rate * RATE_300,
            bhOtHrs: hrs.bhOtHrs, oHrs: hrs.oHrs, rHrs: hrs.rHrs, sHrs: hrs.sHrs, bHrs: hrs.bHrs, peer: 2, LONDON: 286.10 });
    };
    for (const [what, rate] of /** @type {const} */ ([['a whole-pence grade (£21.49)', 21.49], ['a CEA’s £21.486', 21.486], ['the blend of a change of grade', (7 * 21.49 + 21 * 22.6) / 28]])) {
        test(what, () => {
            const html = rows(rate);
            const found = [...html.matchAll(/\((\d+)h(?: (\d+)m)? × £([\d.]+)\)<\/span><span class="b-val">(£[\d,.]+)<\/span>/g)];
            assert.equal(found.length, 8, 'premise: basic, Saturday, two bank holiday rows, overtime, RDW, Sunday and Boxing Day');
            for (const [, h, m, printed, shown] of found) {
                const hours = Number(h) + (m ? Number(m) / 60 : 0);
                assert.equal(byHand(hours, printed), shown, `${hours}h × £${printed} is ${byHand(hours, printed)}, but the row shows ${shown}`);
            }
            const peer = /Peer Training \(2 days × 2h × £([\d.]+)\)<\/span><span class="b-val">(£[\d,.]+)/.exec(html);
            assert.ok(peer, 'premise: the peer-training row');
            assert.equal(byHand(4, peer[1]), peer[2], 'the peer-training row');
        });
    }
    test('a whole-pence grade\'s premium needs no more than four places', () => {
        assert.match(rows(21.49), /Basic pay — Saturday \(16h × £26\.8625\)<\/span><span class="b-val">£429\.80/);
        assert.match(rows(21.49), /Sunday Working \(7h 30m × £32\.235\)/);
    });
});

test('buildBreakdownRows: bare period → only Mon–Fri basic + London Allowance', () => {
    const html = buildBreakdownRows(BD_BASE);
    assert.ok(html.includes('Basic pay — Mon–Fri (140h × £21.49)'));
    assert.ok(html.includes('London Allowance'));
    assert.ok(!html.includes('Saturday'));
    assert.ok(!html.includes('Overtime'));
    assert.ok(!html.includes('Sunday Working'));
});

test('buildBreakdownRows: each premium row appears only when its hours > 0', () => {
    const html = buildBreakdownRows({
        ...BD_BASE, satCapped: 8, gBasicSat: 214.88, oHrs: 4, gOvertime: 107.44,
        sHrs: 8, gSunday: 257.92, bHrs: 8, gBoxing: 515.76,
    });
    assert.ok(html.includes('Basic pay — Saturday (8h × £26.86)'));
    assert.ok(html.includes('Overtime (4h × £26.86)'));
    assert.ok(html.includes('Sunday Working (8h × £32.24)'));
    assert.ok(html.includes('Boxing Day Working (8h × £64.47)'));
    assert.ok(!html.includes('Bank Holiday Rostered'), 'bhCapped = 0 → no BH row');
});

test('buildBreakdownRows: peer training pluralises days; otherAdj shows sign', () => {
    // "Peer Training", as the Hours row is named (paycalc-3-18) — never "Training Days", the Calendar's
    // word for a day a member attends training, which needs nothing in the calculator.
    const one = buildBreakdownRows({ ...BD_BASE, peer: 1, gPeer: 42.98 });
    assert.ok(one.includes('Peer Training (1 day × 2h × £21.49)'));
    const many = buildBreakdownRows({ ...BD_BASE, peer: 3, gPeer: 128.94 });
    assert.ok(many.includes('Peer Training (3 days × 2h × £21.49)'));
    assert.ok(!many.includes('Training Days'));
    // A negative adjustment reads "−£12.50", beside the "+£" of a positive one (whole-app review):
    // it printed "£-12.50", the extraction having copied the old template's sign after the £.
    const neg = buildBreakdownRows({ ...BD_BASE, otherAdj: -12.5 });
    assert.ok(neg.includes('Other payslip adjustment</span><span class="b-val">−£12.50</span>'));
    const pos = buildBreakdownRows({ ...BD_BASE, otherAdj: 12.5 });
    assert.ok(pos.includes('Other payslip adjustment</span><span class="b-val">+£12.50</span>'));
});

test('buildBreakdownRows: SL-skip note only with an active plan; cumulative + bp/hpp extra rows', () => {
    assert.ok(!buildBreakdownRows({ ...BD_BASE, slSkip: true, plan: 'none' }).includes('Student Loan not deducted'),
        'slSkip with no plan → no note');
    assert.ok(buildBreakdownRows({ ...BD_BASE, slSkip: true, plan: 'plan2' }).includes('Student Loan not deducted on this payslip'));
    // It names the payslip the figures came from: "last payslip" is only for a caller that does not say.
    assert.ok(buildBreakdownRows({ ...BD_BASE, usingCumulative: true, ytdFrom: '23 Oct' })
        .includes('Tax adjusted using Year to Date figures from your 23 Oct payslip<'));
    assert.ok(buildBreakdownRows({ ...BD_BASE, usingCumulative: true }).includes('Tax adjusted using Year to Date figures from your last payslip<'));
    const extras = buildBreakdownRows({ ...BD_BASE, _bpThisPeriod: 500, _bpIsEstimate: true, _hppForPeriod: 120, _hppIsEstimate: true });
    assert.ok(extras.includes('bd-extra'));
    assert.ok(extras.includes('Back pay lump sum (pay award) (estimated)</span><span class="b-val">+£500.00</span>'));
    assert.ok(extras.includes('Holiday Pay Premium (estimated)</span><span class="b-val">+£120.00</span>'));
    // Read off the payslip, neither is an estimate, and neither row may say so.
    const paid = buildBreakdownRows({ ...BD_BASE, _bpThisPeriod: 500, _hppForPeriod: 120 });
    assert.ok(paid.includes('Back pay lump sum (pay award)</span><span class="b-val">+£500.00</span>'));
    assert.ok(paid.includes('Holiday Pay Premium</span><span class="b-val">+£120.00</span>'));
});

test('buildBreakdownRows: SL stopped-deducting note (v18.41) — active plan only, outranks the skip', () => {
    // The OBSERVABLE fact, never "repaid in full" (v19.27): the Student Loans Company routinely
    // moves the last chunk to direct debit, so a loan can stop being deducted while still owed. The
    // summary row and the Settings label said so already; this row still claimed the opposite.
    // It names the payslip the deductions STOPPED on, as the summary row does (whole-app review, 24 Nov 2026):
    // "from this payslip onwards" was said on every later payslip too, each claiming to be the first.
    const LINE = 'Student Loan — not deducted from your 20 Nov 2026 payslip onwards';
    const paidOff = buildBreakdownRows({ ...BD_BASE, slPaidOff: true, paidOffDay: '20 Nov 2026', plan: 'plan1' });
    assert.ok(paidOff.includes(LINE), paidOff);
    assert.ok(!/from this payslip onwards/.test(paidOff), 'a later payslip claimed to be the first without a deduction');
    assert.ok(!/repaid/i.test(paidOff), 'the breakdown never claims the loan was repaid');
    assert.ok(!buildBreakdownRows({ ...BD_BASE, slPaidOff: true, paidOffDay: '20 Nov 2026', plan: 'none' }).includes(LINE),
        'paid-off with no active loan → no note');
    const both = buildBreakdownRows({ ...BD_BASE, slPaidOff: true, paidOffDay: '20 Nov 2026', slSkip: true, plan: 'plan1' });
    assert.ok(both.includes(LINE) && !both.includes('not deducted on this payslip'),
        'the cutover outranks the one-off skip — one note, not two');
    assert.ok(!buildBreakdownRows({ ...BD_BASE, plan: 'plan1' }).includes(LINE),
        'omitted param defaults to still-repaying');
});

// Provenance chips (v18.44 — review item 1): the take-home £ names its sources; a normal payslip
// renders NOTHING.
test('buildProvChips: empty on a normal payslip; one chip per active source', () => {
    assert.equal(buildProvChips({ usingCumulative: false }), '', 'normal payslip → no chips at all');
    const cum = buildProvChips({ usingCumulative: true, srcLabel: '6 Jun' });
    assert.match(cum, /✓ Year to Date figures · from your 6 Jun payslip/);
    assert.ok(!/prov-chip--add/.test(cum), 'method chips are neutral');
    assert.match(buildProvChips({ usingCumulative: true }), /✓ Year to Date figures</, 'no source label → no dangling "from your"');
    const all = buildProvChips({ usingCumulative: true, srcLabel: '18 Dec', bpAmount: 824, hppAmount: 312.5, hoursFromCalendar: true });
    assert.match(all, /\+ £824\.00 back pay/);
    assert.match(all, /\+ £312\.50 Holiday Pay Premium/);
    assert.match(all, /prov-chip--calendar"[^>]*>.*Hours from calendar/, 'and the hours\' source wears the calendar\'s gold');
    assert.equal((all.match(/prov-chip--add/g) || []).length, 2, 'the two money adds are the money-added chips');
    assert.equal((all.match(/class="prov-chip/g) || []).length, 4, 'four chips when everything is active');
    assert.equal(buildProvChips({ usingCumulative: false, bpAmount: 0, hppAmount: 0 }), '', 'zero amounts render nothing');
});

// buildBreakBar — the share-of-pay bar and its legend
test('buildBreakBar: each part of the pay as its share, in order, and a £0 share left out', () => {
    const r = buildBreakBar({ gross: 1000, pension: 50, tax: 100, ni: 60, sl: 0, net: 790 });
    assert.ok(r, 'pay to divide → a bar');
    assert.equal(r.bar, '<div class="pbb-seg pbb-pension" style="flex-grow:5.00"></div>'
        + '<div class="pbb-seg pbb-tax" style="flex-grow:10.00"></div><div class="pbb-seg pbb-ni" style="flex-grow:6.00"></div>'
        + '<div class="pbb-seg pbb-net" style="flex-grow:79.00"></div>');
    assert.equal(r.legend, '<span class="pbl-item"><span class="pbl-dot pbb-pension"></span>Pension <strong>5%</strong></span>'
        + '<span class="pbl-item"><span class="pbl-dot pbb-tax"></span>Tax <strong>10%</strong></span>'
        + '<span class="pbl-item"><span class="pbl-dot pbb-ni"></span>National Insurance <strong>6%</strong></span>'
        + '<span class="pbl-item"><span class="pbl-dot pbb-net"></span>Take-home <strong>79%</strong></span>');
    assert.match(buildBreakBar({ gross: 3000, pension: 0, tax: 400, ni: 160, sl: 149, net: 2291 })?.legend ?? '',
        /Student Loan <strong>5%<\/strong>/, 'a loan has a share of its own');
    assert.match(buildBreakBar({ gross: 100, pension: 151.86, tax: 0, ni: 0, sl: 0, net: 0 })?.legend ?? '',
        /Pension <strong>100%<\/strong>/, 'a pension larger than the pay is all of it, never 152%');
});

test('buildBreakBar: no pay to divide → no bar at all', () => {
    for (const gross of [0, -10, NaN]) assert.equal(buildBreakBar({ gross, pension: 0, tax: 0, ni: 0, sl: 0, net: 0 }), null);
});

// The CSS half of the same fix (v20.53)
// The markup half is pinned above. This is the other half, and it is the one with the wider blast
// radius: `.sum-row` is `justify-content: space-between`, so WITHOUT a gap any label that grows to
// fill the row ends up touching its £ figure — "(pay award — estimate)+£977.69", with no space at
// all, was the worst of them. The visual baselines DO render the result card — but only ever with
// short labels, and `space-between` puts a label and its figure at opposite ends until the label
// grows enough to reach across, so every baseline passed unchanged through both the bug and the fix.
// `paycalc result card — with back pay` in e2e/visual.spec.js now captures the long-label state
// specifically; this test is the cheap always-on half, since no behavioural test can tell "beside"
// from "touching".
test('paycalc.css keeps a gap between a summary label and its figure', () => {
    const css = sheetFiles('paycalc.css').map(f => readFileSync(new URL(`./${f}`, REPO_ROOT_URL), 'utf8')).join('\n');   // the whole sheet
    const rule = css.match(/\.sum-row\s*\{[^}]*\}/);
    assert.ok(rule, '.sum-row rule not found — this test is checking nothing');
    assert.match(rule[0], /gap:\s*\d/,
        '.sum-row must declare a gap: space-between alone lets a long label run into the money figure');
    assert.match(rule[0], /space-between/,
        'if the row stops being space-between, re-derive whether the gap is still the right guard');
});

test('paycalc.css never lets a summary figure wrap or shrink', () => {
    // The figure is the point of the row. Allowing it to give up width to a long label is how
    // "£4,076.81" would end up broken across two lines.
    const css = sheetFiles('paycalc.css').map(f => readFileSync(new URL(`./${f}`, REPO_ROOT_URL), 'utf8')).join('\n');   // the whole sheet
    const rule = css.match(/\.sum-row\s+\.val\s*\{[^}]*\}/);
    assert.ok(rule, '.sum-row .val rule not found');
    assert.match(rule[0], /white-space:\s*nowrap/);
    assert.match(rule[0], /flex-shrink:\s*0/);
});

// THE ROWS AND THE TOTAL A PENNY APART, SAID (D2, the Pay plan of 19 Dec 2026)
// Each ledger row is rounded to the penny on its own; Total pay rounds the sum of the unrounded lines. A CEA's
// 16h 50m of Saturdays and 17h 25m of Sundays: rows £2,646.85 + £452.19 + £561.43 + £286.10 = £3,946.57, under
// a Total pay of £3,946.56. Display only — the figures are the engine's, unchanged.
describe('the ledger says why its rows can differ from Total pay by a penny', () => {
    const NOTE = /Each line is rounded to the penny, and the total is worked out before rounding/;
    /** The ledger for these hours through the REAL engine, told the Total pay the summary shows. */
    const ledger = (/** @type {Record<string, number>} */ hrs) => {
        const g = computeGross({ effContr: 140, rate: 21.49, satHrs: 0, bhHrs: 0, bhOtHrs: 0, oHrs: 0, rHrs: 0, sHrs: 0, bHrs: 0,
            peerDays: 0, otherAdj: 0, london: 286.10, ...hrs });
        return { g, html: buildBreakdownRows({ ...BD_BASE, ...g, r125: 21.49 * RATE_125, r150: 21.49 * RATE_150, r300: 21.49 * RATE_300,
            sHrs: hrs.sHrs ?? 0, LONDON: 286.10, gross: g.gross, grossWithBp: g.gross }) };
    };

    test('16h 50m of Saturdays and 17h 25m of Sundays: rows of £3,946.57 under £3,946.56 carry the note', () => {
        const { g, html } = ledger({ satHrs: 16 + 50 / 60, sHrs: 17 + 25 / 60 });
        assert.equal(g.gross.toFixed(2), '3946.56', 'premise: the engine\'s Total pay');
        assert.match(html, NOTE, 'the ledger added to a penny more than its total and said nothing');
        assert.ok(html.includes('class="bd-row bd-round-note"'), 'the note is a ledger row, so it prints with the ledger');
    });

    test('a payslip whose rows add up exactly carries no note', () => {
        const { html } = ledger({ satHrs: 16 });          // £21.49 × 1.25 × 16 = £429.80, whole pence
        assert.doesNotMatch(html, NOTE);
    });

    test('without the Total pay shown, the ledger draws no note (a caller that has none to compare)', () => {
        assert.doesNotMatch(buildBreakdownRows({ ...BD_BASE, gBasicNorm: 3008.604 }), NOTE);
    });

    test('the pure comparison counts each amount as it is shown', () => {
        assert.equal(breakdownRoundingNote([2646.8516666, 452.1854166, 561.42625, 286.10], { gross: 3946.5633333, bp: 0, hpp: 0 }) !== '', true);
        assert.equal(breakdownRoundingNote([3008.6, 286.1], { gross: 3294.7, bp: 0, hpp: 0 }), '');
        assert.equal(breakdownRoundingNote([100.005, 0], { gross: 100.005, bp: 0, hpp: 0 }), '', 'one amount against itself always agrees');
        // With a lump ticked in, the Total pay shown is the one that includes it.
        assert.equal(breakdownRoundingNote([3008.6, 286.1, 500], { gross: 3294.7, grossWithBp: 3794.7, bp: 500, hpp: 0 }), '');
        assert.notEqual(breakdownRoundingNote([3008.6, 286.1, 500], { gross: 3294.7, grossWithBp: 3794.7, bp: 0, hpp: 0 }), '',
            'premise: against Regular pay alone, the same rows would not add up');
    });
});

// "LEFT EMPTY: …" — THE PAPER'S RECORD OF THE ROWS LEFT EMPTY (evolution plan, Release 10; review 1, 11d)
// The ledger omits a £0 line; on paper that hides whether a row was left out or never worked, so one print-only line
// names them. Which rows, in which order and when, is this pure function's; that calculate() builds it and paper shows
// it is e2e/paycalc-print.spec.js's.
describe('notEnteredNames / notEnteredRow', () => {
    const NONE = { satHrs: 0, sHrs: 0, bhHrs: 0, bhOtHrs: 0, oHrs: 0, rHrs: 0, bHrs: 0, peer: 0, otherAdj: 0, hasBh: false, hasBox: false };

    test('names every offered row that holds nothing, by the Hours card\'s titles, in its order', () => {
        assert.deepEqual(notEnteredNames(NONE), ['Rostered Saturday', 'Sunday Working', 'Overtime', 'Rest Day Working',
            'Peer Training', 'Any other payslip adjustment']);
        assert.deepEqual(notEnteredNames({ ...NONE, satHrs: 8, oHrs: 2.5, otherAdj: -12.5 }),
            ['Sunday Working', 'Rest Day Working', 'Peer Training'], 'a deduction is a figure entered');
    });

    test('a bank holiday\'s two rows and Boxing Day are named only on a payslip that offers them', () => {
        assert.ok(!notEnteredNames({ ...NONE, none: ['Sunday Working'] }).includes('Sunday Working'), 'a 0 typed in a row is not a row left empty');
        assert.deepEqual(notEnteredNames({ ...NONE, hasBh: true, hasBox: true }).slice(2, 4), ['Bank Holiday Rostered', 'Bank Holiday Overtime']);
        assert.ok(notEnteredNames({ ...NONE, hasBox: true }).includes('Boxing Day Working'));
        assert.ok(!notEnteredNames(NONE).some(n => /Bank Holiday|Boxing/.test(n)), 'a row the page does not show was never left out');
    });

    test('"No special-rate hours on this payslip" ticked: no line — the tick is the member\'s own statement, printed as itself', () => {
        assert.deepEqual(notEnteredNames({ ...NONE, noSpecial: true }), []);
        assert.deepEqual(notEnteredNames({ ...NONE, hasBh: true, hasBox: true, noSpecial: true }), []);
    });

    test('never "Not entered": the same sheet prints "Not entered yet: …" for payslips not saved', () => {
        assert.doesNotMatch(notEnteredRow(['Overtime']), /Not entered/);
    });

    test('every row filled: no line at all', () => {
        assert.deepEqual(notEnteredNames({ satHrs: 1, sHrs: 1, bhHrs: 1, bhOtHrs: 1, oHrs: 1, rHrs: 1, bHrs: 1, peer: 1, otherAdj: 1, hasBh: true, hasBox: true }), []);
        assert.equal(notEnteredRow([]), '');
    });

    test('the row: a note\'s key (no £, so the same-£ guard skips it), print-only class, "A, B and C." wording', () => {
        const row = notEnteredRow(['Overtime', 'Peer Training', 'Any other payslip adjustment']);
        assert.match(row, /class="bd-row bd-not-entered" data-row="bd-note-not-entered"/);
        assert.match(row, />Left empty: Overtime, Peer Training and Any other payslip adjustment\.</);
        assert.doesNotMatch(row, /£/);
        assert.match(notEnteredRow(['Peer Training']), />Left empty: Peer Training\.</);
    });

    test('the screen never draws it; paper does', () => {
        const result = readFileSync(new URL('paycalc-result.css', REPO_ROOT_URL), 'utf8');
        assert.match(result, /@media screen \{\s*\.bd-row\.bd-not-entered \{ display: none; \}/);
        const paper = readFileSync(new URL('paycalc-paper.css', REPO_ROOT_URL), 'utf8');
        assert.match(paper, /#bdRows \.bd-row\.bd-not-entered \{ display: block !important;/);
    });
});
