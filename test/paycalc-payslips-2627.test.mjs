// @lane unit payslip-local
// @ts-check
/**
 * paycalc-payslips-2627.test.mjs — the calculator against REAL 2026/27 payslips, one row per slip.
 * Run: node scripts/run-tests.mjs test/paycalc-payslips-2627.test.mjs   (part of `npm test` and `npm run test:payslip-local`)
 *
 * The 2025/26 regression (paycalc-calc.test.mjs) is a whole year, summed from period 1. This year's file is
 * filled as payslips arrive, so a row cannot lean on the rows before it: each carries the slip's own
 * Year to Date pair, and the figures before this payday are that pair less this payday's. So one slip
 * on its own is a complete check, and a gap between slips is fine.
 *
 * The file is gitignored (test-fixtures/payslip-actuals-2627.local.js says why and what each figure
 * is). ABSENT IS A LOUD SKIP, in both lanes: it is a year still being filled, and the owner's machine
 * may hold the 2025/26 file without this one. PRESENT BUT BROKEN IS A FAILURE, as paycalc-calc.test.mjs
 * argues for the 2025/26 file: existence is read off the filesystem, and the import has no catch.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { computeTax, computeNI, computeSL, getThresholds } from '../paycalc-calc.js';
import { getPaydaysAndCutoffs } from '../roster-data.js';

const REPO_ROOT_URL = new URL('../', import.meta.url);
const FIXTURE_SPEC = './test-fixtures/payslip-actuals-2627.local.js';
const T26 = getThresholds('2026/27');

/** @typedef {{period:number,gross:number,ytdPay:number,tax:number,ytdTax:number,ni:number,sl:number,net:number,varPay:number,code:string,slPlan:string}} Slip */
/** @type {Record<string, Slip>|null} */
let SLIPS = null;
if (existsSync(new URL(FIXTURE_SPEC, REPO_ROOT_URL))) {
    SLIPS = (await import(new URL(FIXTURE_SPEC, REPO_ROOT_URL).href)).PAYSLIPS_2627;
    assert.ok(SLIPS && Object.keys(SLIPS).length > 0,
        `${FIXTURE_SPEC} exists but exports no usable PAYSLIPS_2627 — a BROKEN file, not a missing one.`);
}

/** Within `tol` pounds. @param {number} actual @param {number} expected @param {string} msg @param {number} tol */
const near = (actual, expected, msg, tol) => assert.ok(Math.abs(actual - expected) <= tol + 1e-9,
    `${msg}: payslip £${expected.toFixed(2)}, calculator £${actual.toFixed(2)} (allowed ${tol.toFixed(2)})`);

/** The 2026/27 paydays, as ISO dates, in order: period n is index n − 1. */
const PAYDAYS = [2026, 2027].flatMap(y => getPaydaysAndCutoffs(y).paydays)
    .map(d => new Date(d).toISOString().slice(0, 10))
    .filter(iso => iso >= '2026-04-06' && iso <= '2027-04-05');

if (!SLIPS) {
    test('2026/27 PAYSLIPS SKIPPED — the file is not on this checkout', (t) =>
        t.skip(`${FIXTURE_SPEC} is absent (gitignored — it holds real payslips). NOT VERIFIED on this run: `
            + 'tax, NI, student loan and take-home against the 2026/27 slips. Copy the file back beside '
            + 'payslip-actuals.local.js to restore it.'));
} else {
    test('the premise: 2026/27 has thirteen paydays, the first in April', () => {
        assert.equal(PAYDAYS.length, 13);
        assert.match(PAYDAYS[0], /^2026-04-/);
    });
    for (const [date, s] of Object.entries(SLIPS)) {
        describe(`2026/27 payslip ${date}`, () => {
            test('the row is the payday it says it is', () => {
                assert.equal(PAYDAYS[s.period - 1], date, `period ${s.period} of 2026/27 is ${PAYDAYS[s.period - 1]}`);
            });
            test('tax, by the Year to Date method, within 30p', () => {
                const before = { ytdPay: Math.round((s.ytdPay - s.gross) * 100) / 100,
                    ytdTax: Math.round((s.ytdTax - s.tax) * 100) / 100, periodN: s.period };
                const { tax, usingCumulative } = computeTax(s.gross, s.code, T26, before);
                assert.equal(usingCumulative, true, 'the slip\'s own Year to Date figures fit its code');
                near(tax, s.tax, 'tax', 0.30);
            });
            test('NI within 20p', () => near(computeNI(s.gross, T26.ni), s.ni, 'NI', 0.20));
            test('student loan exactly', (t) => {
                // A pence adjustment is payroll's, not the rule's: said as a SKIP, so a run shows it compared nothing.
                if (!Number.isInteger(s.sl)) { t.skip('the payslip carries a pence adjustment'); return; }
                assert.equal(computeSL(s.gross, s.slPlan, T26.sl), s.sl);
            });
            test('take-home reconciles as Taxable Pay − tax − NI − student loan', () =>
                near(s.gross - s.tax - s.ni - s.sl, s.net, 'net', 0.50));
        });
    }
}
