// @lane hygiene
/**
 * number-utils.test.mjs — a typed number: smart minus, £, thousands or decimal commas, spaces
 * (number-utils.js). Moved out of roster-data.test.mjs (whole-app review, Dec 2026) so a module's
 * tests are found under its name.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { parseSmartFloat, parseSmartFloatOrNull, parseAmountOrNull, moneyTextReads, moneyTextComplete } from '../number-utils.js';

test('parseSmartFloat: empty/null/undefined returns 0', () => {
    assert.equal(parseSmartFloat(''), 0);
    assert.equal(parseSmartFloat(null), 0);
    assert.equal(parseSmartFloat(undefined), 0);
});

test('parseSmartFloat: unparseable string returns 0', () => {
    assert.equal(parseSmartFloat('abc'), 0);
});

test('parseSmartFloat: strips thousands separators and £ sign (payslip figures pasted verbatim)', () => {
    assert.equal(parseSmartFloat('23,456.78'), 23456.78);
    assert.equal(parseSmartFloat('£1,234.56'), 1234.56);
    assert.equal(parseSmartFloat('1,000'), 1000);
});

// A decimal-comma keypad (whole-app review, Oct 2026): stripping every comma read "21758,94" in the
// Year to Date box as £2,175,894. A comma before one or two FINAL digits cannot be a thousands
// separator — a thousands group is three digits — so it is the decimal point.
test('parseSmartFloat: a decimal COMMA is the point, and a thousands comma is unchanged', () => {
    assert.equal(parseSmartFloat('21758,94'), 21758.94);
    assert.equal(parseSmartFloat('2534,85'), 2534.85);
    assert.equal(parseSmartFloat('7,5'), 7.5);
    assert.equal(parseSmartFloat('-5,50'), -5.5);
    assert.equal(parseSmartFloat('1.234,56'), 1234.56, 'dots before a decimal comma are thousands');
    assert.equal(parseSmartFloat('21,758'), 21758, 'three digits after a comma is a thousands group');
    assert.equal(parseSmartFloat('£21,758.94'), 21758.94);
    assert.equal(parseSmartFloatOrNull('21758,94'), 21758.94);
});

// …and so is a comma with NO digit before it, or more than two after (whole-app review, 10 Nov 2026).
// The rule above demanded a digit in front, so ",5" — the comma twin of ".5", typed for half an hour
// — was stripped to 5 and priced as five hours; "7,5833" read as 75,833. A comma is a thousands
// separator only where it sits like one: a leading group of one to three digits that does not start
// with 0, then exactly three digits.
test('parseSmartFloat: a decimal comma with no digit before it, or more than two after, is still the point', () => {
    assert.equal(parseSmartFloat(',5'), 0.5, 'the comma twin of ".5"');
    assert.equal(parseSmartFloat(',25'), 0.25);
    assert.equal(parseSmartFloat('-,5'), -0.5);
    assert.equal(parseSmartFloat('7,5833'), 7.5833);
    assert.equal(parseSmartFloat('0,125'), 0.125, 'no thousands group starts with 0');
    assert.equal(parseSmartFloat('1.234,567'), 1234.567, 'a dot in front makes the comma the point');
    assert.equal(parseSmartFloatOrNull(',5'), 0.5);
    assert.equal(parseSmartFloatOrNull('7,5833'), 7.5833);
});

test('parseSmartFloat: a comma placed like a thousands separator still is one', () => {
    assert.equal(parseSmartFloat('1,234'), 1234);
    assert.equal(parseSmartFloat('12,345'), 12345);
    assert.equal(parseSmartFloat('123,456'), 123456);
    assert.equal(parseSmartFloat('-1,234'), -1234);
    assert.equal(parseSmartFloat('12,345,678'), 12345678);
    assert.equal(parseSmartFloatOrNull('£1,500'), 1500);
});

// A space INSIDE a number (15 Nov 2026): parseFloat stops at the first one. A phone keyboard that adds
// a space after a full stop turned a Year to Date "3105.40" into "3105. 40", read as £3,105, and a
// space between thousands, "3 105.40", read as £3 — in the Tax Paid box, that asked one payslip for
// nearly the whole year's tax. Figures invented.
test('parseSmartFloat: a space that groups, or stands beside a point or a sign, is ignored', () => {
    assert.equal(parseSmartFloat('3105. 40'), 3105.40, 'a space after the point');
    assert.equal(parseSmartFloat('3 105.40'), 3105.40, 'a space between thousands');
    assert.equal(parseSmartFloat('3 105.40'), 3105.40, 'a no-break space, as a paste brings it');
    assert.equal(parseSmartFloat('3 105.40'), 3105.40, 'a narrow no-break space');
    assert.equal(parseSmartFloat('3 105,40'), 3105.40, 'a thin space, with a decimal comma');
    assert.equal(parseSmartFloat('£ 1,234.56'), 1234.56);
    assert.equal(parseSmartFloat('- 50'), -50, 'a sign and its number, apart');
    assert.equal(parseSmartFloatOrNull('3105. 40'), 3105.40);
    assert.equal(parseSmartFloatOrNull('3 105.40'), 3105.40);
    assert.equal(parseSmartFloatOrNull('   '), null, 'spaces alone are still nothing');
    assert.equal(parseSmartFloat('   '), 0);
});

// ── parseSmartFloatOrNull — the null-preserving signed-field parser (v16.69) ──

describe('parseSmartFloatOrNull', () => {
    test('parses valid values incl. smart-punctuation and pasted payslip formats', () => {
        assert.equal(parseSmartFloatOrNull('147.36'), 147.36);
        assert.equal(parseSmartFloatOrNull('£23,456.78'), 23456.78);
        assert.equal(parseSmartFloatOrNull('−5'), -5);      // U+2212 minus
        assert.equal(parseSmartFloatOrNull('0'), 0);        // a REAL zero stays zero
    });
    test('empty / missing → null (not provided), never 0', () => {
        assert.equal(parseSmartFloatOrNull(''), null);
        assert.equal(parseSmartFloatOrNull('   '), null);
        assert.equal(parseSmartFloatOrNull(null), null);
        assert.equal(parseSmartFloatOrNull(undefined), null);
    });
    test('non-empty garbage → null — the £0-YTD tax-collapse guard (v16.69 review fix)', () => {
        // parseSmartFloat floors these to 0; for the Year-to-Date fields that asserted "£0 taxable
        // pay to date" and flipped computeTax into cumulative mode → Income Tax £0.00.
        assert.equal(parseSmartFloatOrNull('.'), null);
        assert.equal(parseSmartFloatOrNull('-'), null);
        assert.equal(parseSmartFloatOrNull('abc'), null);
        assert.equal(parseSmartFloatOrNull('£'), null);
    });
});

// ── A figure read WHOLE, or not at all (polish pass 1, 19 Dec 2026) ──
// parseFloat stops at the first character it cannot use: "12abc" priced £12 and "1e6" £1,000,000 in the money boxes
// (the Year to Date pair, the premium card's Taxable Pay) while the box went on showing the text. Figures invented.
describe('a money box reads its whole text, or nothing', () => {
    test('trailing junk and exponents are refused: 0, and null from the OrNull reader', () => {
        for (const junk of ['12abc', '1e6', '2.1e4', '1E3', '21000abc', '£1,234.56p', '12.3.4', 'Infinity', '0x10', '7h30', '3105,40,1x']) {
            assert.equal(parseSmartFloat(junk), 0, junk);
            assert.equal(parseSmartFloatOrNull(junk), null, junk);
        }
    });
    // Plain, padded, iOS's smart minus (U+2212, which a bare parseFloat reads as NaN) and a trailing curly quote among them.
    test('every figure that read before reads exactly as before', () => {
        const same = { '20.74': 20.74, '  21.81 ': 21.81, '£1,234.56': 1234.56, '21758,94': 21758.94, '-5,50': -5.5, '1.234,56': 1234.56, '12.': 12,
            '.5': 0.5, ',5': 0.5, '- 50': -50, '−5': -5, '20.74’': 20.74, '3 105.40': 3105.40, '+5': 5, '0': 0, '12,345,678': 12345678 };
        for (const [typed, n] of Object.entries(same)) {
            assert.equal(parseSmartFloat(typed), n, typed);
            assert.equal(parseSmartFloatOrNull(typed), n, typed);
        }
    });
    // EVERY MARK THE CLEANING NAMES (test audit, 22 Dec 2026). Only U+2212 and a trailing ’ were ever typed here, so the
    // cleaning could be cut down to those two with this file passing — and "–5" (an en dash, which a phone's smart
    // punctuation makes of a minus) or a figure with a straight quote after it then read as nothing: £0 in a pay
    // box, null in a Year to Date one. Each mark by its code point, so an editor cannot fold two into one.
    test('each dash the cleaning names is a minus, and each quote is dropped', () => {
        for (const dash of ['\u00AD', '\u2010', '\u2011', '\u2012', '\u2013', '\u2014', '\u2015', '\u2212', '\uFE63', '\uFF0D']) {
            assert.equal(parseSmartFloat(`${dash}5.50`), -5.5, `U+${/** @type {number} */ (dash.codePointAt(0)).toString(16)} before a figure`);
            assert.equal(parseSmartFloatOrNull(`${dash}5.50`), -5.5);
            assert.equal(moneyTextReads(dash), true, 'and alone, it is a figure on its way');
        }
        for (const quote of ['\u2018', '\u2019', '\u201c', '\u201d', "'", '"']) {
            assert.equal(parseSmartFloat(`20.74${quote}`), 20.74, `U+${/** @type {number} */ (quote.codePointAt(0)).toString(16)} after a figure`);
            assert.equal(parseSmartFloatOrNull(`${quote}20.74${quote}`), 20.74);
        }
    });
    // An outside review of v31.37 (27 Dec 2026): a stray one was dropped wherever it sat, so £151.86 typed "151’86" was £15,186.
    test('a quote between two digits is read only where it groups the thousands', () => {
        for (const quote of ['\u2018', '\u2019', '\u201c', '\u201d', "'", '"', '\u2019\u2019']) {
            for (const bad of [`151${quote}86`, `1${quote}5`, `-151${quote}86`, `12${quote}34${quote}56`]) {
                assert.equal(parseSmartFloatOrNull(bad), null, bad);
                assert.equal(moneyTextComplete(bad), false, `${bad}: said once the box is left`);
            }
            for (const [good, n] of Object.entries({ [`1${quote}234.56`]: 1234.56, [`1${quote}234${quote}567`]: 1234567, [`-21${quote}758,94`]: -21758.94 })) {
                assert.equal(parseSmartFloatOrNull(good), n, good);
            }
        }
    });
    // A THOUSANDS GROUP IS LED BY ONE TO THREE DIGITS. Four digits before a comma and three after is a decimal comma
    // ("1234,567"); read as a thousands separator it was 1,234,567 — a thousand times the figure typed.
    test('four digits before a comma make it the decimal point, however many follow', () => {
        assert.equal(parseSmartFloat('1234,567'), 1234.567);
        assert.equal(parseSmartFloatOrNull('-1234,567'), -1234.567);
        assert.equal(parseSmartFloat('999,567'), 999567, 'premise: three digits before it is still a thousands group');
    });
    test('moneyTextReads: blank, a figure, and the shapes one passes through while typed — nothing else', () => {
        for (const ok of ['', '   ', '£', '-', '.', '12.', '1,234.56', '£ 21,000', '−5', ',5', '20.74’']) assert.equal(moneyTextReads(ok), true, ok);
        for (const bad of ['12abc', '1e6', '1e', 'abc', '12.3.4', '7h30', '1-2']) assert.equal(moneyTextReads(bad), false, bad);
    });
    // An outside review of v30.19 (20 Dec 2026): "+151,86" read as 15186 (only a MINUS could lead a decimal comma), and
    // "12,34,56" as 123456 (every comma was dropped, wherever it sat).
    test('a decimal comma takes either sign, and commas that do not group in threes read as nothing', () => {
        for (const [typed, n] of Object.entries({ '+151,86': 151.86, '151,86': 151.86, '-151,86': -151.86, '1,234.56': 1234.56,
            '+1,234.56': 1234.56, '1,234,567.89': 1234567.89 })) {
            assert.equal(parseSmartFloat(typed), n, typed);
            assert.equal(parseSmartFloatOrNull(typed), n, typed);
        }
        for (const bad of ['12,34,56', '1,23,456', '12,34,5', '1,234,56',
            '151.86,00', '151.8,6', '2.175.8,94', '1..5,5', '.5,5']) {   // …nor points that do not, before a decimal comma
            assert.equal(parseSmartFloatOrNull(bad), null, bad);
            assert.equal(moneyTextComplete(bad), false, bad);
        }
        assert.equal(moneyTextReads('12,34,56'), false, 'said while typed: no figure is on its way there');
    });
    // An outside review of v30.70 (23 Dec 2026): every £ and every space was dropped, so a pay amount and a premium typed into
    // one box ("£151 £86.00") read as £15,186. Two figures are not one.
    test('two amounts in one box read as nothing; one amount keeps its £ and its thousands spaces', () => {
        for (const bad of ['£151 £86.00', '£151£86.00', '151 86.00', '££5', '1£51', '151 86', '1,234 567']) {
            assert.equal(parseSmartFloatOrNull(bad), null, bad);
            assert.equal(moneyTextComplete(bad), false, bad);
        }
        assert.equal(moneyTextReads('£151 £86.00'), false, 'said while typed');
        for (const [typed, n] of Object.entries({ '£151.86': 151.86, '-£151': -151, '£-151': -151, '- £ 5': -5, '151£': 151, '£1 234.56': 1234.56,
            '1 234 567.89': 1234567.89, '21 758,94': 21758.94, '151 .86': 151.86 })) assert.equal(parseSmartFloatOrNull(typed), n, typed);
        for (const going of ['1 2', '12 34']) assert.equal(moneyTextReads(going), true, `${going} may still become thousands`);
    });
    test('moneyTextComplete: what a box LEFT is held to — blank or a whole figure, never a shape on its way', () => {
        for (const ok of ['', '   ', '0', '401.10', '1,234.56', '+151,86']) assert.equal(moneyTextComplete(ok), true, ok);
        // A deduction copied with its minus is no amount: read as £0 it priced a payslip with no pension, unsaid.
        for (const bad of ['.', '-', '+', '£', '1,234,5', '1,234,', '12abc', '-151.86', '−£151.86']) {
            assert.equal(moneyTextComplete(bad), false, bad);
            assert.equal(parseAmountOrNull(bad), null, bad);
            if (bad !== '12abc') assert.equal(moneyTextReads(bad), true, `${bad} is still fine WHILE it is typed`);
        }
    });
});
