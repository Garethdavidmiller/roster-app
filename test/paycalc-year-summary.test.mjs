// @lane unit
/**
 * Unit tests for computeYearSoFar (paycalc-year-summary.js) — the "This tax year so far"
 * aggregation in the Year to Date card (v18.41, review item 11).
 *
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/paycalc-year-summary.test.mjs
 *
 * Mock strategy (mirrors paycalc-hpp.test.mjs):
 *   paycalc-periods.js  — mocked with a controllable getPeriods()
 *   paycalc-settings.js — mocked: cea / 140 contracted / no pro-rate / £147.36 pension / £21.49
 *   roster-data.js — mocked (no Firebase transitive deps); ls.js is real, over memory storage
 *   paycalc-calc.js / paycalc-migrations.js / paycalc-hpp-reads.js — REAL (pure), so the per-payslip
 *     figures assert the same engine calculate() uses.
 *
 * Periods are placed AFTER the 2026/27 award date (28 Aug 2026) so the mid-year rate step is not
 * in play and every payslip prices at the settled £21.49.
 */
import { test, describe, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';

// The REAL ls.js over memory storage; `_fail` holds keys whose read storage refuses (`lsGetChecked` → `ok: false`).
const { store: _ls, refuse: { read: _fail } } = installMemoryStorage();
/** @type {any[]} */
let _periods = [];
/** Controllable pro-rate factor per period (default 1 = long-server). A joiner test sets 0 for
 *  its pre-start periods to exercise the annual-projection clamp. @type {(p:any)=>number} */
let _proRate = () => 1;
/** Which payslip numbers sit inside an opt-out spell (the real rule is paycalc-pension.js). @type {(p:any)=>boolean} */
let _optedOut = () => false;
/** The grade periodRate prices at (default CEA, the one-grade member every other case is). */
let _grade = 'cea';
/** A grade's settled rate for a tax year, as recorded (£21.49 for a CEA in 2026/27).
 *  @param {string} grade @param {string} label */
const settledFor = (grade, label) => /** @type {number} */ (_calc.awardRatesFor(grade, label)?.rate);
/** Whether a payslip's pay period holds a bank holiday, or Boxing Day (default: neither — the saved bank-holiday
 *  and Boxing Day hours of a payslip are read only where it does: `_decodeHours`). @type {(p:any)=>boolean} */
let _hasBh = () => false;
/** @type {(p:any)=>boolean} */
let _hasBoxing = () => false;

mock.module('../paycalc-periods.js', {
    namedExports: {
        hasBankHoliday:   (/** @type {any} */ p) => _hasBh(p),
        hasBoxingDay:     (/** @type {any} */ p) => _hasBoxing(p),
        getPeriods:       () => _periods,
        periodByNum:      (/** @type {number} */ n) => _periods.find((/** @type {any} */ x) => x.num === n),
        currentPeriodNum: () => 60,
        todaysPeriodNum:  () => 60,
        isTaxYearVisible: () => true,
        // the premium card (paycalc-hpp-confirm.js) reads it; its real rule, for completeness.
        payslipMayBeInHand: (/** @type {any} */ p, now = new Date()) => p.cutoff <= now,
        CONFIG:           { TAX_YEARS: [], PERIOD_DAYS: 28 },
    },
});

mock.module('../paycalc-settings.js', {
    namedExports: {
        // A CEA all year (one grade, no change): calculate()'s rate source answers the settled £21.49
        // through the real mid-year step, exactly as it does for such a member.
        // The ONE-PIPELINE grid below sets `_grade` to price a CES year too, at its own settled rate.
        periodRate:           (/** @type {any} */ ty, /** @type {any} */ p) => ({
            rate: _calc.getRateForPeriod(p, _grade, ty.label, settledFor(_grade, ty.label)), preAward: false }),
        // Read by the real paycalc-hpp-reads.js this suite loads: the same one-grade answers.
        awardGrade:           () => 'cea',
        settledRateFor:       () => 21.49,
        getLoggedMember:      () => null,
        getEffectiveContr:    () => 140,
        getProRateFactor:     /** @param {any} p */ p => _proRate(p),
        getPensionDefault:    /** @param {any} p */ p => (_optedOut(p) ? 0 : 147.36),
        // The real rule over the two answers above: the default × the factor the caller passes, to the penny.
        joinerDefaultPension: /** @param {any} p @param {number} [f] */ (p, f = _proRate(p)) => parseFloat(((_optedOut(p) ? 0 : 147.36) * f).toFixed(2)),
        isPensionOptedOut:    /** @param {any} p */ p => _optedOut(p),
        isPeriodPriced:       () => true,   // a refused payslip: paycalc-grade-wiring.test.mjs
    },
});

const _realRosterData = await import('../roster-data.js?real');
mock.module('../roster-data.js', {
    namedExports: {
        ..._realRosterData,   // the shipped module; only what is listed below is replaced
        teamMembers:     [],
    },
});

const _calc = await import('../paycalc-calc.js');
const { computeYearSoFar } = await import('../paycalc-year-summary.js');
const { computeGross, getThresholds, pricePayslip } = await import('../paycalc-calc.js');

// ── Fixture ───────────────────────────────────────────────────────────────────

// A 4-payslip slice of 2026/27, all paydays after the 28 Aug 2026 award date (no rate step).
// Offsets (p.num − 48) 12–15 → ty.first 12 / ty.last 15.
//
// The year matters now (v18.91): computeYearSoFar asks paycalc-hpp-schedule.js which payslip in the
// window carries a premium, and that module checks the REAL TAX_YEARS — so the fixture's January
// payday must be one a modelled tax year actually claims. This slice's January is Jan 2027, which
// 2025/26 claims (hppPaidJan 2027): the genuine production case, a year's window carrying the PRIOR
// year's premium. The previous slice ran a year earlier, so its January (2026) belonged to 2024/25
// — a year the table doesn't model — and the test asserted a placement that cannot occur.
const TY = { label: '2026/27', first: 12, last: 15,
             londonAllow: 286.10, londonAllowPre: 276.16, londonAllowFrom: new Date(2026, 7, 28) };
const P60 = { num: 60, payday: new Date(2026, 10, 20) };
const P61 = { num: 61, payday: new Date(2026, 11, 18) };
const P62 = { num: 62, payday: new Date(2027, 0, 15) };
const P63 = { num: 63, payday: new Date(2027, 1, 12) };
const NOW = new Date(2027, 1, 1);   // between P62 and P63 → 3 paid, P63 future
const T25 = getThresholds('2026/27');
const RATE = 21.49, CONTR = 140, LONDON = 286.10, PENSION = 147.36;
const OPTS = { taxCode: '1257L', plan: 'none', pgLoan: false, now: NOW };

/** One payslip priced by calculate()'s own pipeline (pricePayslip — the real function, no third copy
 *  of the deduction sequence), so the totals assert the WIRING: which gross, pension, plan and skip
 *  computeYearSoFar hands it. `lump` is a gross bp/HPP lump folded into gross BEFORE pension/tax/NI/SL
 *  — exactly as calculate() does. `sacGross` and `net` are the result card's rows, to the penny; `exactPay` is the pay
 *  after the pension with its fractions of a penny left in, which nothing on the page shows. */
function mirror({ oHrs = 0, sHrs = 0, pension = PENSION, plan = 'none', slSkip = false, lump = 0, london = LONDON }) {
    const g = computeGross({ rate: RATE, effContr: CONTR, satHrs: 0, bhHrs: 0, bhOtHrs: 0,
        oHrs, rHrs: 0, sHrs, bHrs: 0, peerDays: 0, london, otherAdj: 0 });
    const r = pricePayslip({ gross: g.gross + lump, pension, taxCode: '1257L', thresholds: T25, plan, pgLoan: false, slSkip });
    return { sacGross: r.sacGross, exactPay: g.gross + lump - pension, tax: r.tax, ni: r.ni, sl: r.sl, net: r.net, pension };
}

function reset() {
    _ls.clear();
    _fail.clear();
    _periods = [P60, P61, P62, P63];
    _proRate = () => 1;
    _optedOut = () => false;
    _grade = 'cea';
    _hasBh = () => false;
    _hasBoxing = () => false;
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('computeYearSoFar', () => {
    beforeEach(reset);

    test('sums only PAID payslips with saved hours; empty and future periods excluded', () => {
        _ls.set('myb_pc_p60', JSON.stringify({ otH: 4, otM: 0 }));            // 4h overtime
        _ls.set('myb_pc_p61', JSON.stringify({ sunH: 6, sunM: 0, pension: 100 })); // own pension
        _ls.set('myb_pc_p63', JSON.stringify({ otH: 9, otM: 0 }));            // FUTURE — must not count
        const y = computeYearSoFar(TY, OPTS);
        assert.equal(y.entered, 2, 'P60 + P61 (P62 never saved, P63 future)');
        assert.equal(y.paid, 3, 'paydays on/before now: P60–P62');
        assert.equal(y.total, 4);
        assert.equal(y.skipped, 0);
        assert.deepEqual(y.missing, [P62.payday], 'the paid-but-empty payslip is NAMED (item 2); the future one is not "missing"');
        const m60 = mirror({ oHrs: 4 });
        const m61 = mirror({ sHrs: 6, pension: 100 });
        assert.ok(Math.abs(y.taxable - (m60.sacGross + m61.sacGross)) < 0.01, 'taxable = Σ sacGross');
        assert.ok(Math.abs(y.tax - (m60.tax + m61.tax)) < 0.01);
        assert.ok(Math.abs(y.ni  - (m60.ni  + m61.ni )) < 0.01);
        assert.ok(Math.abs(y.net - (m60.net + m61.net)) < 0.01);
        assert.ok(Math.abs(y.projectedNet - (y.net / 2) * 4) < 0.01, 'projection = avg × year total');
    });

    // ── THE CHRISTMAS PAYSLIP, WORKED BY HAND (test audit, 22 Dec 2026) ────────────────────────────
    // This suite's periods module answered "no bank holiday, no Boxing Day" for every payslip, so the three
    // hours boxes that exist only on such a payslip never reached the year: each of `bhHrs`, `bhOtHrs` and `bHrs`
    // could be handed to the gross as 0 with every pay suite green — on the payslip a member most wants checked.
    // Every other expectation in this file is `mirror()`, the real engine run a second time, which proves the
    // wiring and nothing about the sum; so this one is written out from docs/PAYCALC_REFERENCE.md.
    //   140 h × £21.49                       3,008.60
    //   8 h bank holiday, the quarter on top    42.98   (8 × 21.49 × 0.25 — the hours are inside the 140)
    //   4 h bank-holiday overtime × 1.25       107.45
    //   8 h Boxing Day × 3                     515.76
    //   London Allowance                       286.10   → gross 3,960.89
    //   less the pension                       147.36   → Taxable Pay 3,813.53
    //   tax: 3,813.53 − 966.92 = 2,846.61, whole pounds 2,846 × 20%  = 569.20
    //   NI:  (3,813.53 − 967) × 8% = 227.7224                        = 227.72
    //   take-home 3,813.53 − 569.20 − 227.72                         = 3,016.61
    // @guards year-bank-holiday-hours, year-bank-holiday-overtime, year-boxing-day-hours
    test('bank-holiday and Boxing Day hours reach the year: the January payslip to the penny', () => {
        _ls.set('myb_pc_p62', JSON.stringify({ bhH: 8, bhM: 0, bhOtH: 4, bhOtM: 0, boxH: 8, boxM: 0 }));
        _hasBh = (p) => p.num === 62;
        _hasBoxing = (p) => p.num === 62;
        const y = computeYearSoFar(TY, OPTS);
        assert.equal(y.entered, 1);
        assert.deepEqual([y.taxable, y.tax, y.ni, y.net].map((v) => v.toFixed(2)), ['3813.53', '569.20', '227.72', '3016.61']);
        // The boxes are HIDDEN on a payslip with no such day, and a figure left in one is not pay (the hidden-rows
        // guard): the same saved payslip, in a pay period with neither, is its basic pay alone —
        // 3,008.60 + 286.10 − 147.36 = 3,147.34.
        _hasBh = () => false;
        _hasBoxing = () => false;
        assert.equal(computeYearSoFar(TY, OPTS).taxable.toFixed(2), '3147.34');
    });

    // ── A PAYSLIP WITH NO SPECIAL-RATE HOURS IS ENTERED WHEN SAID SO (18 Nov 2026) ─────────────
    // Basic pay needs nothing typed, so on a Monday-to-Friday line every payslip saved only zeros —
    // "Not entered yet" for good, and its pay left out of these totals. Checked (the tick, or a fill on
    // the calendar's complete answer), it is entered, at its basic pay and London Allowance.
    test('a payslip checked as having no special-rate hours is counted, at its basic pay', () => {
        _ls.set('myb_pc_p60', JSON.stringify({ otH: 0, otM: 0, satH: 0, noSpecialHours: true }));
        _ls.set('myb_pc_p61', JSON.stringify({ otH: 0, otM: 0, satH: 0 }));   // zeros, NOT checked
        const y = computeYearSoFar(TY, OPTS);
        assert.equal(y.entered, 1, 'the checked payslip is entered; the bare zeros are not');
        assert.deepEqual(y.missing, [P61.payday, P62.payday]);
        const basic = mirror({});
        assert.ok(Math.abs(y.taxable - basic.sacGross) < 0.01, `taxable ${y.taxable} is not the basic payslip's ${basic.sacGross}`);
        assert.ok(Math.abs(y.net - basic.net) < 0.01);
    });

    // ── "ENTERED" IS ONE ANSWER (owner, 18 Dec 2026) ───────────────────────────────────────────────
    // A payslip holding only the member's own pension said "✓ Entries saved for this payslip" on its status
    // line while this block listed it under "Not entered yet" and left its pay out — two meanings of one word.
    // A pension alone is NOT entered, on both surfaces, because both ask `isDataEmpty`. Through what each
    // surface is handed: the stored record, parsed as paycalc-app.js parses it for the status line.
    test('a payslip holding only its own pension is not entered — here, or on its status line', async () => {
        const { saveStatusWords } = await import('../paycalc-save-line.js');
        const { parseSavedPeriod } = await import('../paycalc-migrations.js');
        _ls.set('myb_pc_p60', JSON.stringify({ pension: 100 }));                 // its own pension, nothing else
        _ls.set('myb_pc_p61', JSON.stringify({ otH: 4, otM: 0, pension: 100 })); // hours too
        const y = computeYearSoFar(TY, OPTS);
        assert.deepEqual(y.missing, [P60.payday, P62.payday], 'a pension alone is "Not entered yet"');
        for (const [n, entered] of /** @type {const} */ ([[60, false], [61, true]])) {
            const { text } = saveStatusWords({ failure: null, saved: parseSavedPeriod(_ls.get(`myb_pc_p${n}`) ?? null), defaultPension: PENSION });
            assert.equal(text === '✓ Entries saved for this payslip', entered,
                `P${n}: the status line says "${text}" while the year so far counts it ${entered ? '' : 'not '}entered`);
        }
    });

    // ── AN OPT-OUT SPELL OUTRANKS A FIGURE SAVED BEFORE IT (whole-app review, Oct 2026) ────────
    // The result card prices a payslip inside an opt-out spell with no pension — the field is locked
    // at £0.00 — even when the payslip still holds a figure saved while she was contributing. This
    // block read the saved figure first and deducted it: about £106 of take-home apart, one payslip.
    test('a payslip inside an opt-out spell is priced with no pension, whatever it saved', () => {
        _optedOut = (/** @type {any} */ p) => p.num >= 61;
        _ls.set('myb_pc_p61', JSON.stringify({ otH: 4, otM: 0, pension: 147.36 }));   // saved before she left
        const y = computeYearSoFar(TY, OPTS);
        const m = mirror({ oHrs: 4, pension: 0 });
        assert.ok(Math.abs(y.net - m.net) < 0.01,
            `the year deducted the old saved pension: got ${y.net.toFixed(2)}, the card's figure is ${m.net.toFixed(2)}`);
    });

    test('mid-year joiner: annual projection extrapolates over EMPLOYED periods, not the full year', () => {
        // Joiner employed only from P62 onward — P60/P61 are fully pre-start (factor 0).
        _proRate = (/** @type {any} */ p) => (p.num >= 62 ? 1 : 0);
        _ls.set('myb_pc_p62', JSON.stringify({ otH: 4, otM: 0 }));   // one paid payslip with hours
        const y = computeYearSoFar(TY, OPTS);
        assert.equal(y.entered, 1, 'only P62 entered');
        const m62 = mirror({ oHrs: 4 });
        assert.ok(Math.abs(y.net - m62.net) < 0.01);
        // Projection base = 2 EMPLOYED periods (P62, P63), NOT the full 4. Multiplying by 4 here
        // would over-project a joiner's full-year take-home by 2×.
        assert.ok(Math.abs(y.projectedNet - (y.net / 1) * 2) < 0.01, 'projection = avg × employed periods (2), not year total (4)');
        assert.notEqual(Math.round(y.projectedNet), Math.round((y.net / 1) * 4), 'must NOT project over all 4 periods');
    });

    // ── THE JOINING PERIOD (seam 2 of the v23.63 mutation sweep) ──────────────────────────────
    //
    // The engine pro-rates TWO things on a joining payslip — the London Allowance and the pension —
    // and only one of them was ever exercised here. Every existing case sets the factor to 0 or 1,
    // where `× proRate` on the pension is either the identity or zeroes a payslip nothing else
    // reads, so deleting that multiplication left this whole file green.
    //
    // The expensive direction is charging a part-period joiner a WHOLE period's pension. It comes
    // off gross before tax and NI, so it moves the taxable figure, the tax, the NI and the take-home
    // together, every one of them still plausible — and this card is a member's year summary, the
    // surface they would use to notice exactly that kind of thing.
    //
    // The mirror is given the same two pro-rated inputs, so the case fails if EITHER is dropped, and
    // the second assertion states what the pension half alone is worth.
    // @guards year-london-pro-rated, year-pension-pro-rated
    test('a joining payslip pro-rates the pension, not only the London Allowance', () => {
        const F = 10 / 28;                       // employed for the last ten days of the period
        _proRate = () => F;
        _ls.set('myb_pc_p60', JSON.stringify({ otH: 4, otM: 0 }));

        const y = computeYearSoFar(TY, OPTS);
        assert.equal(y.entered, 1);

        const m = mirror({ oHrs: 4, pension: parseFloat((PENSION * F).toFixed(2)), london: LONDON * F });
        assert.ok(Math.abs(y.taxable - m.sacGross) < 0.01,
            `taxable was £${y.taxable.toFixed(2)}, a pro-rated payslip is £${m.sacGross.toFixed(2)}`);
        assert.ok(Math.abs(y.net - m.net) < 0.01, 'take-home follows the pro-rated pension through tax and NI');

        // What the pension half alone is worth, stated as money: a payslip priced with the FULL
        // contribution differs from this one by most of a month's pension.
        const full = mirror({ oHrs: 4, pension: PENSION, london: LONDON * F });
        assert.ok(Math.abs(y.taxable - full.sacGross) > 90,
            'the full-pension and pro-rated-pension payslips are too close for this case to mean anything');
    });

    test('nothing entered → all-zero result with a zero projection', () => {
        const y = computeYearSoFar(TY, OPTS);
        assert.equal(y.entered, 0);
        assert.equal(y.net, 0);
        assert.equal(y.projectedNet, 0);
    });

    test('a payslip whose saved pension is bigger than its pay adds £0 to the year, never a negative sum', () => {
        // The floor under the taxable base, `Math.max(0, gross − pension)`, could be deleted with every
        // lane green (test audit, 7 Nov 2026): the one test that named it computed the max itself. Below
        // £0 every deduction is £0, so without the floor this card would add the negative base to the
        // year and cancel out a real payslip's pay. The real case is a decimal point typed in the wrong
        // place: £151.86 entered as 15186.
        _ls.set('myb_pc_p60', JSON.stringify({ otH: 4, otM: 0 }));
        _ls.set('myb_pc_p61', JSON.stringify({ otH: 4, otM: 0, pension: 15186 }));
        const y = computeYearSoFar(TY, OPTS);
        const m60 = mirror({ oHrs: 4 });
        assert.equal(y.entered, 2, 'premise: both payslips count as entered');
        assert.ok(Math.abs(y.taxable - m60.sacGross) < 0.01,
            `taxable £${y.taxable.toFixed(2)}: the over-pensioned payslip must add £0, not subtract`);
        assert.ok(Math.abs(y.net - m60.net) < 0.01,
            `take-home £${y.net.toFixed(2)}: the over-pensioned payslip must add £0, not subtract`);
    });

    // The loans — a plan, a Postgraduate Loan on top, the stop from its payslip on, a payslip's own skip — and a saved
    // negative pension, priced at the default, are held to the penny by the grid at the foot of this file ("every grade, pension
    // state, loan, stop and tax code"), which fails on each of them deleted (test audit, 21 Dec 2026, by mutate.mjs);
    // the four single cases that stood here restated it.
    test('corrupt saved period → counted in skipped, never aborts the rest', () => {
        _ls.set('myb_pc_p60', 'not json{');
        _ls.set('myb_pc_p61', JSON.stringify({ otH: 4, otM: 0 }));
        const y = computeYearSoFar(TY, OPTS);
        assert.equal(y.skipped, 1);
        assert.equal(y.unread, 0, 'damaged, not refused: its hours need entering again');
        assert.equal(y.entered, 1, 'the readable payslip still counts');
    });

    test('a saved period storage would not read is skipped too, and counted as UNREAD — its entries are intact', () => {
        _ls.set('myb_pc_p60', JSON.stringify({ otH: 4, otM: 0 }));
        _ls.set('myb_pc_p61', JSON.stringify({ otH: 4, otM: 0 }));
        _fail.add('myb_pc_p60');
        const y = computeYearSoFar(TY, OPTS);
        assert.equal(y.skipped, 1);
        assert.equal(y.unread, 1);
        assert.equal(y.entered, 1);
        // One READ and then not priced is intact too: counted as damaged, the card said to enter its hours again.
        _fail.clear();
        _hasBh = p => { if (p.num === 60) throw new Error('will not price'); return false; };
        try {
            const z = computeYearSoFar(TY, OPTS);
            assert.deepEqual([z.skipped, z.unread, z.entered], [1, 1, 1]);
        } finally { _hasBh = () => false; }
    });

    // @guards year-back-pay-own-payslip
    test('an INCLUDED back-pay lump is folded into its payslip (taxed) and added to the projection ONCE', () => {
        _ls.set('myb_pc_p60', JSON.stringify({ otH: 4, otM: 0 }));
        _ls.set('myb_pc_p61', JSON.stringify({ otH: 4, otM: 0 }));
        const base   = computeYearSoFar(TY, OPTS);
        const withBp = computeYearSoFar(TY, { ...OPTS, bpLump: { pNum: 60, amount: 500 } });
        const lumpNet = mirror({ oHrs: 4, lump: 500 }).net - mirror({ oHrs: 4 }).net;
        assert.ok(lumpNet > 0, 'a £500 gross lump nets something after tax/NI');
        // Take-home so far agrees with the result card (the lump joins P60's take-home).
        assert.ok(Math.abs(withBp.net - (base.net + lumpNet)) < 0.01, 'so-far net includes the taxed lump');
        assert.ok(Math.abs(withBp.taxable - (base.taxable + 500)) < 0.01, 'taxable rises by the gross lump');
        // Projection = recurring hours-only average × employed periods + the one-off lump ONCE
        // (base.entered = 2, employedPeriods = 4). The lump must NOT be extrapolated across the year.
        assert.ok(Math.abs(withBp.projectedNet - ((base.net / 2) * 4 + lumpNet)) < 0.01,
            'lump added once to the projection, not multiplied across periods');
        assert.notEqual(Math.round(withBp.projectedNet), Math.round((withBp.net / 2) * 4),
            'must not extrapolate the lump-inflated per-payslip average');
    });

    // REGRESSION (v18.84): this used to pass a synthetic `{ ...TY, hppPaidJan: 2026 }` — the one
    // value that would fall inside the fixture's own period range — so it was green against a
    // configuration that CANNOT occur. A year's HPP is paid the January AFTER the year ends, so
    // that lookup never matched for ANY real tax year and the lump was silently dropped from these
    // totals while the result card added it.
    //
    // Since v18.91 the placement comes from paycalc-hpp-schedule.js against the REAL TAX_YEARS, so
    // no synthetic hppPaidJan is needed — or wanted. The fixture's own January (Jan 2027, claimed by
    // 2025/26) IS the production case, and asking the module means this test now fails if the
    // module and the coordinator ever disagree about which payslip carries the lump.
    test('an INCLUDED HPP lump lands on the tax year’s first January payslip', () => {
        _ls.set('myb_pc_p62', JSON.stringify({ otH: 4, otM: 0 }));   // P62 = Jan 2027 (paid: now = 1 Feb)
        const base    = computeYearSoFar(TY, OPTS);
        const withHpp = computeYearSoFar(TY, { ...OPTS, hppLump: { amount: 800 } });
        const lumpNet = mirror({ oHrs: 4, lump: 800 }).net - mirror({ oHrs: 4 }).net;
        assert.ok(lumpNet > 0, 'an £800 gross lump nets something after tax/NI');
        assert.equal(base.entered, 1, 'only P62 is paid + entered');
        assert.ok(Math.abs(withHpp.net - (base.net + lumpNet)) < 0.01, 'HPP joins the January payslip take-home');
        assert.ok(Math.abs(withHpp.taxable - (base.taxable + 800)) < 0.01, 'taxable rises by the gross lump');
    });

    test('an HPP lump is NOT added when the January payslip has no saved hours', () => {
        _ls.set('myb_pc_p60', JSON.stringify({ otH: 4, otM: 0 }));   // P62 (January) deliberately empty
        const base    = computeYearSoFar(TY, OPTS);
        const withHpp = computeYearSoFar(TY, { ...OPTS, hppLump: { amount: 800 } });
        assert.ok(Math.abs(withHpp.net - base.net) < 0.01,
            'an un-entered payslip is excluded wholesale — its lump must not appear on its own');
    });

    // REGRESSION (v18.84): `paid`/`missing` filtered only on "payday has passed", so a mid-year
    // joiner was counted against — and told to fill in — payslips from before they worked here.
    // employedPeriods already applied the pre-start test; the two now agree.
    test('mid-year joiner: pre-start payslips are neither counted nor named as missing', () => {
        _proRate = (/** @type {any} */ p) => (p.num >= 62 ? 1 : 0);   // employed from P62
        const y = computeYearSoFar(TY, OPTS);
        assert.equal(y.paid, 1, 'only P62 is both paid and employed (P60/P61 pre-start, P63 future)');
        assert.deepEqual(y.missing, [P62.payday], 'pre-employment paydays are never named as "not entered yet"');
        assert.ok(!y.missing.some(d => d.getTime() === P60.payday.getTime()), 'P60 predates employment');
        assert.ok(!y.missing.some(d => d.getTime() === P61.payday.getTime()), 'P61 predates employment');
    });

    // ── THE YEAR IS THE SUM OF THE FIGURES A MEMBER READS (review, 16 Nov 2026) ───────────────────
    // The result card rounds each payslip as it shows it (`pricePayslip`): pay after pension to the
    // penny, the take-home that less the deductions. This block summed the UNROUNDED figures, so a
    // year could come a penny or two away from the payslips a member adds up by hand.
    test('each payslip is rounded as the result card shows it, so the year is the sum of the shown figures', () => {
        // Odd minutes: every payslip's pay lands between two pennies, and their fractions add up.
        const SAVED = [{ otH: 3, otM: 1 }, { sunH: 2, sunM: 1 }, { otH: 1, otM: 1 }];
        [P60, P61, P62].forEach((p, i) => _ls.set(`myb_pc_p${p.num}`, JSON.stringify(SAVED[i])));
        const y = computeYearSoFar(TY, OPTS);
        assert.equal(y.entered, 3);
        const mirrored = [mirror({ oHrs: 3 + 1 / 60 }), mirror({ sHrs: 2 + 1 / 60 }), mirror({ oHrs: 1 + 1 / 60 })];
        const net = mirrored.reduce((s, m) => s + m.net, 0), taxable = mirrored.reduce((s, m) => s + m.sacGross, 0);
        assert.equal(Math.round(y.net * 100), Math.round(net * 100), `the year £${y.net} — the payslips shown add to £${net.toFixed(2)}`);
        assert.equal(Math.round(y.taxable * 100), Math.round(taxable * 100));
        const unrounded = mirrored.reduce((s, m) => s + (m.exactPay - m.tax - m.ni - m.sl), 0);
        assert.notEqual(Math.round(unrounded * 100), Math.round(net * 100), 'premise: summing unrounded figures lands on another penny');
    });

    // ── A TICKED LUMP THAT LANDS LATER IN THIS TAX YEAR (owner, 16 Dec 2026; periods audit B3/O1) ───────
    // The lumps were added only inside the loop over PAID payslips, so a December visit's projection left
    // out January's ticked Holiday Pay Premium, and a ticked back-pay lump on a later payslip. Each now joins
    // the projection ONCE, at its own net, and never the per-payslip average or the "so far" rows.
    test('a ticked back-pay lump on a payslip NOT YET PAID joins the projection once, at its own net', () => {
        _ls.set('myb_pc_p60', JSON.stringify({ otH: 4, otM: 0 }));
        _ls.set('myb_pc_p61', JSON.stringify({ otH: 4, otM: 0 }));
        const base   = computeYearSoFar(TY, OPTS);
        const withBp = computeYearSoFar(TY, { ...OPTS, bpLump: { pNum: 63, amount: 500 } });   // P63: payday after NOW
        const lumpNet = mirror({ lump: 500 }).net - mirror({}).net;   // P63 has no saved hours: its contracted pay
        assert.ok(lumpNet > 0, 'premise: a £500 gross lump nets something');
        assert.ok(Math.abs(withBp.projectedNet - (base.projectedNet + lumpNet)) < 0.005,
            `projection £${withBp.projectedNet.toFixed(2)} — the year without the lump £${base.projectedNet.toFixed(2)} + its net £${lumpNet.toFixed(2)}`);
        assert.ok(Math.abs(withBp.projectedNet - ((base.net / 2) * 4 + lumpNet)) < 0.005, 'kept out of the per-payslip average');
        assert.equal(withBp.net, base.net, 'a lump not yet paid is not in the "so far" take-home');
        assert.equal(withBp.taxable, base.taxable);
        assert.equal(withBp.entered, base.entered, 'nor does it enter a payslip');
    });

    test('the January Holiday Pay Premium, ticked on a December visit, joins the projection', () => {
        const DEC = { ...OPTS, now: new Date(2026, 11, 20) };    // P60, P61 paid; P62 (January) still to come
        _ls.set('myb_pc_p60', JSON.stringify({ otH: 4, otM: 0 }));
        const base    = computeYearSoFar(TY, DEC);
        const withHpp = computeYearSoFar(TY, { ...DEC, hppLump: { amount: 800 } });
        const lumpNet = mirror({ lump: 800 }).net - mirror({}).net;
        assert.ok(Math.abs(withHpp.projectedNet - (base.projectedNet + lumpNet)) < 0.005,
            `January's ticked premium is missing from the year: £${withHpp.projectedNet.toFixed(2)} against £${(base.projectedNet + lumpNet).toFixed(2)}`);
        assert.equal(withHpp.net, base.net);
        // ON ITS OWN PAYDAY TOO (review, 22 Dec 2026): 16 Jan, P62 paid and its hours not saved yet. The lump
        // loop skipped every PAID payslip, so the projection fell by the premium's net the day it was paid.
        const JAN = { ...OPTS, now: new Date(2027, 0, 16) };
        const paid = computeYearSoFar(TY, { ...JAN, hppLump: { amount: 800 } });
        assert.ok(Math.abs(paid.projectedNet - (computeYearSoFar(TY, JAN).projectedNet + lumpNet)) < 0.005,
            `the premium left the projection at payday: £${paid.projectedNet.toFixed(2)}`);
        assert.ok(Math.abs(paid.projectedNet - withHpp.projectedNet) < 0.005, 'the same year, the day before payday and the day after');
        assert.deepEqual(paid.missing, [P61.payday, P62.payday], 'the payslip is still named as not entered');
        assert.equal(paid.net, base.net, 'and is in none of the "so far" rows');
    });

    test('a later payslip with hours already saved prices its lump on those hours', () => {
        // 40h of overtime takes P63 into the higher band, so the lump nets less there than on contracted pay alone.
        _ls.set('myb_pc_p60', JSON.stringify({ otH: 4, otM: 0 }));
        _ls.set('myb_pc_p63', JSON.stringify({ otH: 40, otM: 0 }));
        const base   = computeYearSoFar(TY, OPTS);
        const withBp = computeYearSoFar(TY, { ...OPTS, bpLump: { pNum: 63, amount: 500 } });
        const own = mirror({ oHrs: 40, lump: 500 }).net - mirror({ oHrs: 40 }).net;
        const bare = mirror({ lump: 500 }).net - mirror({}).net;
        assert.ok(Math.abs(own - bare) > 1, 'premise: the two bases net the lump differently');
        assert.ok(Math.abs(withBp.projectedNet - (base.projectedNet + own)) < 0.005, 'the lump was not priced on the payslip\'s own hours');
    });

    test('a lump on a later payslip the member is not employed for, or in another year, adds nothing', () => {
        _ls.set('myb_pc_p60', JSON.stringify({ otH: 4, otM: 0 }));
        const base = computeYearSoFar(TY, OPTS);
        assert.equal(computeYearSoFar(TY, { ...OPTS, bpLump: { pNum: 64, amount: 500 } }).projectedNet, base.projectedNet,
            'a payslip outside this tax year');
        _proRate = (/** @type {any} */ p) => (p.num === 63 ? 0 : 1);
        const unemployed = computeYearSoFar(TY, OPTS);
        assert.equal(computeYearSoFar(TY, { ...OPTS, bpLump: { pNum: 63, amount: 500 } }).projectedNet, unemployed.projectedNet,
            'a payslip the member is not employed for');
    });

    test('peer training days saved as TEXT are priced as the figure they are', () => {
        _ls.set('myb_pc_p60', JSON.stringify({ otH: 1, otM: 0, peer: '2' }));
        const asText = computeYearSoFar(TY, OPTS);
        _ls.set('myb_pc_p60', JSON.stringify({ otH: 1, otM: 0, peer: 2 }));
        const asNumber = computeYearSoFar(TY, OPTS);
        _ls.set('myb_pc_p60', JSON.stringify({ otH: 1, otM: 0 }));
        assert.ok(asNumber.taxable > computeYearSoFar(TY, OPTS).taxable, 'premise: peer days add pay');
        assert.equal(asText.taxable, asNumber.taxable);
    });

    test('hours saved as TEXT are priced as the figures they are (paycalc-2-15)', () => {
        // A backup made elsewhere can hold "5"; `"5" + 0.5` is "50.5", which priced fifty hours.
        _ls.set('myb_pc_p60', JSON.stringify({ otH: '5', otM: '30' }));
        const asText = computeYearSoFar(TY, OPTS);
        _ls.set('myb_pc_p60', JSON.stringify({ otH: 5, otM: 30 }));
        const asNumbers = computeYearSoFar(TY, OPTS);
        assert.ok(Math.abs(asText.taxable - asNumbers.taxable) < 0.005,
            `£${asText.taxable.toFixed(2)} for text against £${asNumbers.taxable.toFixed(2)} for the same figures`);
    });
});

// ── ONE PRICING PIPELINE (Nov 2026 debt pass) ──────────────────────────────────────────────────────
// calculate() and computeYearSoFar each priced a payslip with their own copy of the deduction
// sequence, and this file held a third. Both now call pricePayslip (paycalc-calc.js). What can still
// part them is the INPUTS each resolves — the rate, the pension, the stop, the skip, the lump — so
// the grid below resolves each payslip's inputs as calculate() does, prices it through the real
// pipeline, and asks that the year so far is exactly the sum of those take-homes, to the penny.
describe('the year so far is the sum of the take-homes the result card shows, payslip by payslip', () => {
    beforeEach(reset);

    const TY25 = _calc.TAX_YEARS[0];   // 2025/26: its award step (24 Oct 2025) falls inside this slice
    const P43 = { num: 43, payday: new Date(2025, 8, 26) };   // before the award: CEA at £20.06, London £267.08
    const P44 = { num: 44, payday: new Date(2025, 9, 24) };   // the award payslip
    const P45 = { num: 45, payday: new Date(2025, 10, 21) };
    const SLICES = [
        { ty: TY, periods: [P60, P61, P62, P63], now: NOW },                      // P63 is still to pay
        { ty: TY25, periods: [P43, P44, P45], now: new Date(2025, 11, 1) },
    ];
    // Three paid payslips: hours of every kind, the period default pension, the payslip's own pension,
    // a pasted negative one (no amount, so the default), an adjustment, peer days and the loan skip. The skip is NOT on the
    // second payslip, where the grid's stop falls: a skipped payslip deducts nothing either way, so a stop
    // that began one payslip late would pass.
    const SAVED = [
        { otH: 6, otM: 15, sunH: 7, satH: 8, peer: 1 },
        { rdwH: 10, rdwM: 7, pension: 100, otherAdj: 42.5 },
        { otH: 30, sunH: 22, satH: 16, pension: -50, slSkip: true },
    ];
    const CODES = ['1257L', 'S1257L', 'K500', 'BR', 'SD0', 'D0', '0T', 'NT', 'C1257L', '1257LW1', 'OT'];
    const LOANS = [
        { plan: 'none', pgLoan: false }, { plan: 'plan1', pgLoan: false }, { plan: 'plan2', pgLoan: true },
        { plan: 'plan4', pgLoan: false }, { plan: 'plan5', pgLoan: false }, { plan: 'none', pgLoan: true },
    ];

    /** One payslip as calculate() would price it: the rate the payslip was paid at, the pension box
     *  (its own figure, else the period default, £0.00 inside an opt-out spell), the stop
     *  from its payslip on, and an opt-in lump in its gross. @param {any} ty @param {any} p @param {any} d
     *  @param {any} o */
    const asTheCardShows = (ty, p, d, o) => {
        const rate = _calc.getRateForPeriod(p, _grade, ty.label, settledFor(_grade, ty.label));
        const g = computeGross({ rate, effContr: CONTR, satHrs: d.satH || 0, bhHrs: 0, bhOtHrs: 0,
            oHrs: (d.otH || 0) + (d.otM || 0) / 60, rHrs: (d.rdwH || 0) + (d.rdwM || 0) / 60, sHrs: d.sunH || 0,
            bHrs: 0, peerDays: d.peer || 0, london: _calc.getLondonAllowanceForPeriod(p, ty), otherAdj: d.otherAdj || 0 });
        const pension = _optedOut(p) ? 0 : (d.pension >= 0 ? d.pension : PENSION);
        const lump = o.bpLump && o.bpLump.pNum === p.num ? o.bpLump.amount : 0;
        return pricePayslip({ gross: g.gross + lump, pension, taxCode: o.taxCode, thresholds: getThresholds(ty.label),
            plan: o.plan, pgLoan: o.pgLoan, slSkip: !!d.slSkip,
            slPaidOff: !!(o.slPaidOffFromP && p.num >= o.slPaidOffFromP) });
    };

    // @guards year-loan-skip, year-loan-stopped
    test('every grade, pension state, loan, stop and tax code: to the penny', () => {
        let runs = 0, nonZeroLoans = 0;
        const pennies = (/** @type {number} */ x) => Math.round(x * 100);
        for (const { ty, periods, now } of SLICES) for (const grade of ['cea', 'ces'])
        for (const optOut of [false, true]) for (const code of CODES) for (const loan of LOANS)
        for (const stop of [false, true]) for (const lump of [false, true]) {
            reset();
            _periods = periods;
            _grade = grade;
            const [a, b, c] = periods;
            _optedOut = (/** @type {any} */ p) => optOut && p.num >= c.num;   // a spell from the third payslip
            periods.slice(0, 3).forEach((p, i) => _ls.set(`myb_pc_p${p.num}`, JSON.stringify(SAVED[i])));
            const o = { ...loan, taxCode: code, now, slPaidOffFromP: stop ? b.num : 0,
                bpLump: lump ? { pNum: a.num, amount: 612.34 } : null };
            const y = computeYearSoFar(ty, o);
            const slips = [a, b, c].map((p, i) => asTheCardShows(ty, p, SAVED[i], o));
            const at = `${ty.label} ${grade} ${code} ${loan.plan}${loan.pgLoan ? '+PGL' : ''}${stop ? ' stopped' : ''}${optOut ? ' opted out' : ''}${lump ? ' lump' : ''}`;
            assert.equal(y.entered, 3, at);
            assert.equal(pennies(y.net), pennies(slips.reduce((s, r) => s + r.net, 0)), `take-home, ${at}`);
            assert.equal(pennies(y.taxable), pennies(slips.reduce((s, r) => s + r.sacGross, 0)), `pay after pension, ${at}`);
            assert.equal(pennies(y.tax), pennies(slips.reduce((s, r) => s + r.tax, 0)), `tax, ${at}`);
            assert.equal(pennies(y.ni), pennies(slips.reduce((s, r) => s + r.ni, 0)), `NI, ${at}`);
            assert.equal(pennies(y.sl), pennies(slips.reduce((s, r) => s + r.sl, 0)), `loans, ${at}`);
            if (y.sl > 0) nonZeroLoans++;
            runs++;
        }
        assert.ok(SAVED.slice(0, 2).every(d => !('slSkip' in d)), 'premise: both sides of the stop would deduct without it');
        assert.equal(runs, 2 * 2 * 2 * CODES.length * LOANS.length * 2 * 2, 'premise: the whole grid ran');
        assert.ok(nonZeroLoans > runs / 3, `premise: loans actually deduct in much of the grid (${nonZeroLoans} of ${runs})`);
    });

    // The pipeline has ONE home. A copy re-inlined in either caller would pass the grid above on the
    // day it is written and drift from it on the next deduction rule — the state this replaced. That is
    // held at commit by eslint.config.js ("ONE PRICING PIPELINE": no module but paycalc-calc.js imports a
    // pricing step, and paycalc-app.js not even `pricePayslip`), which replaced a source scan here.
});
