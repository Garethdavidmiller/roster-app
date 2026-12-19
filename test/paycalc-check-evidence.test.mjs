// @lane hygiene
// paycalc-check-evidence.test.mjs — what the typed payslip lines PROVE about this estimate's settings
// (paycalc-check-evidence.js; owner's call 3, 19 Dec 2026). The pension is proven only by a typed figure equal to the
// estimate's to the penny, as each is shown. No mocks, no DOM. Through the page: e2e/paycalc-check.spec.js; the
// verdict's words: paycalc-breakdown.test.mjs ("call 3").

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { checkEvidence } from '../paycalc-check-evidence.js';

const proven = (/** @type {any} */ typedPension, /** @type {any} */ estimatedPension) =>
    checkEvidence({ typedPension, estimatedPension }).pensionProven;

describe('checkEvidence: the pension, equal to the penny', () => {
    test('the same figure proves it', () => {
        assert.equal(proven(151.86, 151.86), true);
        assert.deepEqual(checkEvidence({ typedPension: 151.86, estimatedPension: 151.86 }), { pensionProven: true },
            'the answer holds this one fact and nothing else');
    });
    test('a penny out does not, either way', () => {
        assert.equal(proven(151.85, 151.86), false);
        assert.equal(proven(151.87, 151.86), false);
    });
    test('equal as SHOWN: an estimate carried past the penny is compared as the member reads it', () => {
        assert.equal(proven(151.86, 151.8600000001), true);
        assert.equal(proven(151.86, 151.859), true, '£151.859 is shown as £151.86');
        assert.equal(proven(151.86, 151.854), false, '£151.854 is shown as £151.85');
    });
    test('a typed 0 is a figure: a payslip with no pension line against an estimate that takes none', () => {
        assert.equal(proven(0, 0), true);
        assert.equal(proven(0, 151.86), false);
    });
});

describe('checkEvidence: nothing typed, or nothing a number, proves nothing', () => {
    test('empty — a blank box is not a claim', () => {
        for (const blank of [null, undefined]) assert.equal(proven(blank, 151.86), false);
        assert.deepEqual(checkEvidence(/** @type {any} */ ({})), { pensionProven: false });
        assert.equal(proven(null, null), false, 'two absences are not a match');
    });
    test('non-numeric — text, NaN or an infinity, on either side', () => {
        for (const bad of ['151.86', '', 'abc', NaN, Infinity, -Infinity, {}, [], true])
            assert.equal(proven(bad, 151.86), false, `typed ${String(bad)}`);
        for (const bad of ['151.86', NaN, Infinity, null, undefined])
            assert.equal(proven(151.86, bad), false, `estimated ${String(bad)}`);
    });
});
