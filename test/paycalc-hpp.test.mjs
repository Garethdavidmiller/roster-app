// @lane unit payslip-local
/**
 * Unit tests for the Holiday Pay Premium modules — paycalc-hpp.js, paycalc-hpp-reads.js, paycalc-hpp-card.js and paycalc-hpp-confirm.js:
 * the pure exports (_decodeHours, _varPayForPeriod, …; isDataEmpty, from paycalc-format.js)
 * and, against a fake `document`, the card itself — the prior-year block a member reads on the
 * January payslip, and the amount-source state.
 *
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/paycalc-hpp.test.mjs
 *
 * Mock strategy:
 *   paycalc-periods.js   — mocked: controllable hasBankHoliday/hasBoxingDay flags and the viewed
 *                          period; the GRID, the tax years and `payslipMayBeInHand` are the REAL ones
 *                          (loaded through `?real`), so a date a test pins is the app's own date
 *   paycalc-settings.js  — mocked: getEffectiveContr→140, a controllable pro-rate, grade and rate
 *   roster-data.js       — mocked (no Firebase transitive deps); ls.js is the real one, over memory storage
 *   paycalc-calc.js / paycalc-migrations.js / paycalc-hpp-schedule.js — imported real (pure)
 */
import './lib/london-clock.mjs';
import { test, describe, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { RATE_125, RATE_150, RATE_300, awardRatesFor, getRateForPeriod as _rateForPeriod, isPreAwardPeriod as _preAward, taxYearForPeriod as _tyOf } from '../paycalc-calc.js';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';

// Tests live in test/ but address files from the repository root.
const REPO_ROOT_URL = new URL('../', import.meta.url);
/** What the page starts hidden, so "it is shown" is the card's doing and not the harness's. */
const STARTS_HIDDEN = new Set([...(await import('node:fs')).readFileSync(new URL('paycalc.html', REPO_ROOT_URL), 'utf8').matchAll(/<\w+\b[^>]*\sid="([\w-]+)"[^>]*\shidden\b/g)].map(m => m[1]));

// Mock-controllable state

// The REAL ls.js over memory storage; `_fail` holds keys whose read storage refuses (`lsGetChecked` → `ok: false`).
const { store: _ls, refuse: { read: _fail } } = installMemoryStorage();
let _hasBankHolidayVal = false;
let _hasBoxingDayVal   = false;
/** The joining factor: one figure for every payslip, or a function of the payslip where a test needs the year's
 *  first and last told apart (premiumStillToEstimate). @type {number | ((p: any) => number)} */
let _proRate           = 1;
let _grade             = 'cea';
/** The payslip on screen (`currentPeriodNum`). */
let _viewPNum          = 48;
/** The settled rate the settings module would derive (its real rule: AWARD_RATES by grade). */
let _settledRate = (/** @type {any} */ ty) => awardRatesFor(_grade, ty?.label)?.rate ?? 20.74;
/** The new-starter clamp (`isTaxYearVisible`): every year visible unless a case says otherwise. @type {(ty: any) => boolean} */
let _visible = () => true;
/** The signed-in member (`getLoggedMember`) — only the developer-actuals case names one. @type {any} */
let _logged = null;

// The real period module, so the grid, the tax years and the in-hand rule are the app's own. It no
// longer reaches Firebase (bhsForYear moved into it), so nothing stands in for anything.
const _realPeriods = await import('../paycalc-periods.js?real');
mock.module('../paycalc-ytd-source.js', { namedExports: { YTD_SRC_EARLY: (await import('../paycalc-ytd-source.js?real')).YTD_SRC_EARLY } });

mock.module('../paycalc-periods.js', {
    namedExports: {
        hasBankHoliday:   () => _hasBankHolidayVal,
        hasBoxingDay:     () => _hasBoxingDayVal,
        getPeriods:       () => _realPeriods.getPeriods(),
        periodByNum:      _realPeriods.periodByNum,
        currentPeriodNum: () => _viewPNum,
        viewedPeriod:     () => _realPeriods.getPeriods().find((/** @type {any} */ p) => p.num === _viewPNum),
        todaysPeriodNum:  () => _realPeriods.todaysPeriodNum(),
        isTaxYearVisible: (/** @type {any} */ ty) => _visible(ty),   // new-starter clamp — default visible; the lead year and the block after it gate on it
        payslipMayBeInHand: _realPeriods.payslipMayBeInHand,
        CONFIG:           _realPeriods.CONFIG,
    },
});

mock.module('../paycalc-settings.js', {
    namedExports: {
        // One grade for every payslip here (a member who never changed grade); the dated-grade
        // pricing itself is pinned by paycalc-grade.test.mjs and paycalc-settings.test.mjs. These
        // three answer exactly what the real ones answer for such a member.
        awardGrade:        () => _grade,
        periodRate:        (/** @type {any} */ ty, /** @type {any} */ p) => ({
            rate: _rateForPeriod(p, _grade, ty.label, _settledRate(ty)), preAward: _preAward(p, _grade, ty.label) }),
        settledRateFor:    (/** @type {any} */ p, /** @type {any} */ ty) => _settledRate(ty ?? _tyOf(p)),
        getLoggedMember:   () => _logged,
        getEffectiveContr: () => 140,
        // CONTROLLABLE. It was a constant 1, so multiplying any premium in
        // _varPayForPeriod by the joiner's factor was invisible — and invariant 7 (HPP is never
        // pro-rated for a joiner) had nothing behind it. The module still imports it for other work.
        getProRateFactor:  (/** @type {any} */ p) => (typeof _proRate === 'function' ? _proRate(p) : _proRate),
        getPensionDefault: () => 147.36,
        // The real rule over the answer above: the default × the factor the caller passes.
        joinerDefaultPension: (/** @type {any} */ p, /** @type {number} */ f) => 147.36 * f,
        isPensionOptedOut: () => false,
        // Every payslip here is worked under a grade with rates; a refused one is
        // paycalc-grade-wiring.test.mjs's, through the real settings module.
        isPeriodPriced:    () => true,
    },
});

// The REAL money parser for `priorHppToStore`: "£1,200" read back as 1 was that rule's whole defect,
// so a stand-in here would test the stand-in.
const _realRosterData = await import('../roster-data.js?real');
mock.module('../roster-data.js', {
    namedExports: {
        ..._realRosterData,   // the shipped module; only what is listed below is replaced
        teamMembers:     [],   // paycalc-migrations.js imports this for member-slug classification
    },
});

// A fake document for the card
// Every id the card writes, as stubs that RECORD what they were given — a harness that discarded
// writes could not tell "Estimated" from "Your figure", or a locked box from an open one.
/** @type {Record<string, any>} */
const _els = {};
function _node(/** @type {string} */ id) {
    return {
        id, value: '', checked: false, disabled: false, hidden: STARTS_HIDDEN.has(id), style: /** @type {Record<string,string>} */ ({}), dataset: /** @type {Record<string,string>} */ ({}),
        _t: '', _h: '',
        classList: {
            _s: new Set(),
            add(/** @type {string} */ c) { this._s.add(c); },
            remove(/** @type {string} */ c) { this._s.delete(c); },
            toggle(/** @type {string} */ c, /** @type {boolean|undefined} */ on) {
                const want = on === undefined ? !this._s.has(c) : !!on;
                if (want) this._s.add(c); else this._s.delete(c);
                return want;
            },
            contains(/** @type {string} */ c) { return this._s.has(c); },
        },
        set textContent(v) { this._t = String(v); this._h = ''; },
        get textContent() { return this._t || this._h.replace(/<[^>]+>/g, ''); },
        set innerHTML(v) { this._h = String(v); this._t = ''; },
        get innerHTML() { return this._h || this._t; },
    };
}
// Every id the card's two blocks, part 1 and part 4 write — the real HPP_BLOCKS map, read from the card module's
// source so a renamed id fails here rather than writing into nothing.
const _CARD_SRC = (await import('node:fs')).readFileSync(new URL('../paycalc-hpp-card.js', import.meta.url), 'utf8');
const _BLOCK_IDS = [...new Set([..._CARD_SRC.matchAll(/\b\w+:\s*['"](hpp[A-Z]\w*)['"]/g)].map(m => m[1]))];
const _CARD_IDS = [..._BLOCK_IDS, 'priorHppSection', 'priorHppActualInput', 'priorHppActualHint', 'priorHppActualLabel', 'hppBeforeField', 'hppBeforeIn', 'hppBeforeLabel', 'hppBeforeHint',
    'hppWhen', 'hppNote', 'hppYearChip', 'hppArrivesWhen', 'hppConfirmField', 'hppLedger', 'hppLedgerEstLbl', 'hppLedgerEst',
    'hppLedgerPayslip', 'hppLedgerDiff', 'hppLedgerEstRow', 'hppLedgerPayslipRow', 'hppLedgerDiffRow', 'hppLedgerHint',
    'hppNextToggle', 'hppNextToggleLabel', 'hppNextBody', 'ytdPay'];
/** Each block's three amount-source radios, as one group per block: checking one unchecks the others. */
const _GROUPS = {
    hppMode: { hppModeHours: 'hours', hppModeYtd: 'ytd', hppModeExact: 'exact' },
    hppNextMode: { hppNextModeHours: 'hours', hppNextModeYtd: 'ytd', hppNextModeExact: 'exact' },
};
function _resetDom() {
    for (const id of _CARD_IDS) _els[id] = _node(id);
    for (const group of Object.values(_GROUPS)) {
        for (const [id, value] of Object.entries(group)) {
            const n = _node(id);
            let on = value === 'hours';
            Object.defineProperty(n, 'checked', {
                get: () => on,
                set: (v) => { on = !!v; if (on) for (const o of Object.keys(group)) if (o !== id) _els[o]._off(); },
            });
            n._off = () => { on = false; };
            n.value = value;
            _els[id] = n;
        }
    }
    _els.hppNextToggle._attrs = { 'aria-expanded': 'false' };
    _els.hppNextToggle.getAttribute = (/** @type {string} */ k) => _els.hppNextToggle._attrs[k] ?? null;
    _els.hppNextToggle.setAttribute = (/** @type {string} */ k, /** @type {string} */ v) => { _els.hppNextToggle._attrs[k] = v; };
}
_resetDom();
globalThis.document = /** @type {any} */ ({
    activeElement: null,
    getElementById: (/** @type {string} */ id) => _els[id] ?? null,
    querySelector: (/** @type {string} */ sel) => {
        const m = /^input\[name="(\w+)"\]:checked$/.exec(sel);
        const group = m ? _GROUPS[/** @type {keyof typeof _GROUPS} */ (m[1])] : null;
        return group ? Object.keys(group).map(id => _els[id]).find(n => n.checked) ?? null : null;
    },
});

const { isDataEmpty, fmt: fmtPounds } = await import('../paycalc-format.js');
const { _decodeHours, _varPayForPeriod, resolveHppForPeriod, priorHppToStore, readHppState,
        savedPeriodPension, readPayslipHpp } = await import('../paycalc-hpp-reads.js');
const { hppFromYtdTaxable, knownYtdLumps, premiumSource, premiumStillToEstimate } = await import('../paycalc-hpp-rough.js');
const { calcHPP, restoreHppState, saveHppState, hppFigureFor, hppLeadYear, hppBlockYear }
    = await import('../paycalc-hpp.js');
const { commitHppActual } = await import('../paycalc-hpp-confirm.js');
const { hppDifference } = await import('../paycalc-hpp-view.js');
const { HPP_BLOCKS } = await import('../paycalc-hpp-card.js');
const { setUnread } = await import('../paycalc-store.js');
const { periodKey, hppEstKey, hppActualKey, hppIncKey, hppModeKey, ytdPayKey, ytdTaxKey, ytdSrcKey } = await import('../paycalc-migrations.js');
const { getPeriods, CONFIG: PERIOD_CONFIG } = _realPeriods;

// Helpers

function reset() {
    _ls.clear();
    _fail.clear();
    _hasBankHolidayVal = false;
    _hasBoxingDayVal   = false;
    _proRate           = 1;
    _grade             = 'cea';
    _viewPNum          = 48;
    _visible           = () => true;
    _logged            = null;
    _resetDom();
}

/** The two tax years these cases are about, from the REAL table. */
const TY25 = /** @type {any} */ (PERIOD_CONFIG.TAX_YEARS.find((/** @type {any} */ t) => t.label === '2025/26'));
const TY26 = /** @type {any} */ (PERIOD_CONFIG.TAX_YEARS.find((/** @type {any} */ t) => t.label === '2026/27'));
/** A period of the real grid by number. @param {number} n */
const P = (n) => /** @type {any} */ (getPeriods().find((/** @type {any} */ p) => p.num === n));
/** Save hours on a payslip of the real grid. @param {number} n @param {Record<string, number>} d */
const saveHours = (n, d) => _ls.set(periodKey(n), JSON.stringify(d));

/** The element a block shows for `ty` on the payslip on screen: the lead block's when `ty` leads, else the block
 *  for the year after. @param {keyof typeof HPP_BLOCKS.lead} key @param {any} [ty] the viewed payslip's year */
function blockEl(key, ty = _tyOf(P(_viewPNum))) {
    const lead = hppLeadYear(P(_viewPNum));
    return _els[HPP_BLOCKS[lead?.label === ty.label ? 'lead' : 'next'][key]];
}

/** Asserts actual is within £0.005 of expected (half a penny). */
function assertPounds(actual, expected, msg) {
    assert.ok(Math.abs(actual - expected) < 0.005,
        `${msg ?? ''}: expected £${expected.toFixed(2)}, got £${actual.toFixed(2)}`);
}

// resolveHppForPeriod — "confirmed actual beats estimate" (incl. a confirmed £0)

describe('resolveHppForPeriod', () => {
    beforeEach(reset);

    const no = { isEstimate: false, hasActual: false }, est = { isEstimate: true, hasActual: false }, act = { isEstimate: false, hasActual: true };
    for (const [title, actual, estimate, want] of [
        ['no actual, no estimate → £0, not an estimate', null, null, { amount: 0, ...no }],
        ['empty-string actual is treated as NOT confirmed → falls back to estimate', '', '1791.72', { amount: 1791.72, ...est }],
        ['a confirmed actual beats the estimate', '1650.00', '1791.72', { amount: 1650, ...act }],
        // Payslip HPP genuinely £0 (e.g. a year of absence). An `actual > 0` test once
        // ignored this and kept adding the stale estimate to the January take-home.
        ['a confirmed £0 WINS over the estimate (a money fix)', '0.00', '1791.72', { amount: 0, ...act }],
        ['a confirmed negative clamps to £0 (a payslip HPP cannot be negative)', '-50.00', '1791.72', { amount: 0, ...act }],
        ['an estimate of £0 is not treated as a live estimate', null, '0.00', { amount: 0, ...no }],
        // A stored estimate below £0 (a backup made elsewhere): nothing, never an amount taken OFF the January
        // payslip. The floor could be deleted with every pay suite green (test audit, 22 Dec 2026).
        ['a stored negative estimate is no premium — never a deduction', null, '-50.00', { amount: 0, ...no }],
    ]) {
        test(title, () => { assert.deepEqual(resolveHppForPeriod(actual, estimate), want); });
    }

    test('stored text that is not a figure confirms nothing — it read as a confirmed £0 (paycalc-2-15)', () => {
        assert.deepEqual(resolveHppForPeriod('abc', '9'), { amount: 9, isEstimate: true, hasActual: false });
        assert.deepEqual(resolveHppForPeriod('£1,843.01', '9'), { amount: 1843.01, isEstimate: false, hasActual: true });
    });
});

// priorHppToStore — what a typed prior-year premium is stored as
describe('priorHppToStore', () => {
    test('a payslip-style figure is stored clean, never as typed', () => {
        assert.equal(priorHppToStore('1,200'), '1200.00', 'stored verbatim, "1,200" read back as £1');
        assert.equal(priorHppToStore('£350'), '350.00', 'stored verbatim, "£350" read back as NaN');
        assert.equal(priorHppToStore(' 1843.017 '), '1843.02');
    });

    test('a typed 0 is a confirmed figure; a minus is no amount, so it never confirms £0 over one already there', () => {
        assert.equal(priorHppToStore('0'), '0.00', 'a year of absence: confirmed, and it must beat the estimate');
        assert.equal(priorHppToStore('-0'), '0.00');
        assert.equal(priorHppToStore('-50'), null);
    });

    test('blank, or not a figure, clears the confirmation rather than confirming £0', () => {
        for (const raw of ['', '   ', '.', 'abc']) assert.equal(priorHppToStore(raw), null, JSON.stringify(raw));
    });

    test('what it stores reads back as the confirmed amount', () => {
        assert.deepEqual(resolveHppForPeriod(priorHppToStore('£1,843.01'), '1791.72'), { amount: 1843.01, isEstimate: false, hasActual: true });
    });
});

describe('isDataEmpty', () => {
    test('returns true when all fields are 0 / false (falsy)', () => {
        assert.ok(isDataEmpty({ satH: 0, satM: 0, bhH: 0, bhM: 0, bhOtH: 0, bhOtM: 0,
            otH: 0, otM: 0, rdwH: 0, rdwM: 0, sunH: 0, sunM: 0,
            boxH: 0, boxM: 0, peer: 0, slSkip: false, otherAdj: 0 }));
    });

    test('returns false when any one field is set: satH, slSkip, otherAdj', () => {
        for (const d of [{ satH: 8 }, { slSkip: true }, { otherAdj: 50 }]) assert.equal(isDataEmpty(d), false, JSON.stringify(d));
    });
});

describe('_decodeHours', () => {
    beforeEach(reset);

    test('every row is its hours AND its minutes; the Bank Holiday and Boxing Day rows only on a payslip with the day', () => {
        const saved = { satH: 1, satM: 6, bhH: 2, bhM: 12, bhOtH: 3, bhOtM: 18, otH: 4, otM: 24, rdwH: 5, rdwM: 30, sunH: 6, sunM: 36, boxH: 7, boxM: 42 };
        // Every pairing of the two flags, so each field is shown to follow its OWN flag and not the other's.
        for (const [bh, box] of [[false, false], [true, false], [false, true], [true, true]]) {
            _hasBankHolidayVal = bh;
            _hasBoxingDayVal = box;
            const got = Object.fromEntries(Object.entries(_decodeHours(P(50), saved)).map(([k, v]) => [k, +v.toFixed(9)]));
            assert.deepEqual(got, { satHrs: 1.1, bhHrs: bh ? 2.2 : 0, bhOtHrs: bh ? 3.3 : 0, otHrs: 4.4, rdwHrs: 5.5, sunHrs: 6.6, boxHrs: box ? 7.7 : 0 }, `bh ${bh}, box ${box}`);
            assert.ok(Object.values(_decodeHours(P(50), {})).every(v => v === 0), 'nothing saved is nothing, never NaN');
        }
    });

    test('hours saved as TEXT are read as the figures they are, garbage as 0 (paycalc-2-15)', () => {
        // A backup made elsewhere can hold "5": `"5" + 0.5` is "50.5", so HPP, back pay and the year
        // block priced fifty hours where the form — which parses — showed five, and "abc" gave £NaN.
        assert.equal(_decodeHours(P(50), { otH: '5', otM: '30' }).otHrs, 5.5);
        assert.equal(_decodeHours(P(50), { satH: 'abc' }).satHrs, 0);
        assert.ok(Number.isFinite(_varPayForPeriod(P(50), { satH: 'abc', sunH: '2' }, 20.74)));
    });
});

describe('savedPeriodPension — the pension a saved payslip is priced with (paycalc-2-16)', () => {
    beforeEach(reset);
    test('its own figure; a minus is the period default, as the result card reads the box', () => {
        assert.equal(savedPeriodPension(P(50), { pension: -50 }, 1), 147.36, 'priced as no pension, or as untaxed headroom');
        assert.equal(savedPeriodPension(P(50), { pension: 0 }, 1), 0, 'a typed 0 is an opt-out');
        assert.equal(savedPeriodPension(P(50), { pension: 100 }, 1), 100);
        assert.equal(savedPeriodPension(P(50), { pension: '£120.50' }, 1), 120.5);
    });
    test('none saved, or text that is not a figure: the period default, scaled for a joining period', () => {
        assert.equal(savedPeriodPension(P(50), { pension: 'abc' }, 1), 147.36, 'as the box treats unreadable text');
        assert.equal(savedPeriodPension(P(50), null, 0.5), 147.36 * 0.5);
    });
});

// _varPayForPeriod — P50 (2026/27, paid 10 Apr 2026), rate = 20.74, effContr = 140, proRate = 1

describe('_varPayForPeriod', () => {
    beforeEach(reset);

    const RATE   = 20.74;
    const SAT_UP = RATE * (RATE_125 - 1);      // 5.185/hr — premium above base only
    const R125   = RATE * RATE_125;            // 25.925/hr
    const R150   = RATE * RATE_150;            // 31.110/hr
    const R300   = RATE * RATE_300;            // 62.220/hr

    // London Allowance does NOT accrue HPP (paycalc.md invariant 6, from a real January payslip) — a period with no variable premiums contributes ZERO to the HPP base.
    test('returns 0 when all hours are zero (London Allowance does not accrue HPP)', () => {
        assertPounds(_varPayForPeriod(P(50), {}, RATE), 0, 'zero hours → zero HPP base');
    });

    // [label, hours, hasBankHoliday, hasBoxingDay, expected £]
    for (const [label, d, bh, box, want] of /** @type {[string, Record<string, number>, boolean, boolean, number][]} */ ([
        // satCapped=8, normHrs=132, bhCapped=0
        ['adds Saturday uplift (premium only, not full 1.25× rate)', { satH: 8 }, false, false, 8 * SAT_UP],
        ['adds OT at r125', { otH: 4 }, false, false, 4 * R125],
        ['adds RDW at r125', { rdwH: 4 }, false, false, 4 * R125],
        ['adds Sunday at r150', { sunH: 3 }, false, false, 3 * R150],
        ['adds Boxing Day at r300 when hasBoxingDay is true', { boxH: 2 }, false, true, 2 * R300],
        ['excludes Boxing Day hours when hasBoxingDay is false', { boxH: 2 }, false, false, 0],
        // satHrs=0, satCapped=0, normHrs=140, bhCapped=min(4,140)=4
        ['adds BH uplift when hasBankHoliday is true and satHrs < effContr', { bhH: 4 }, true, false, 4 * SAT_UP],
        // satHrs=140, satCapped=140, normHrs=0, bhCapped=min(4,0)=0. This mirrors the calculate() cap: when
        // Saturday fills the contract, the BH premium is already accounted for in the Saturday rate.
        ['BH capped to zero when all contracted hours are Saturday (normHrs = 0)', { satH: 140, bhH: 4 }, true, false, 140 * SAT_UP],
        ['adds BH overtime at r125 when hasBankHoliday is true', { bhOtH: 2 }, true, false, 2 * R125],
    ])) {
        test(label, () => {
            _hasBankHolidayVal = bh;
            _hasBoxingDayVal = box;
            assertPounds(_varPayForPeriod(P(50), d, RATE), want, label);
        });
    }
});

describe('hppFromYtdTaxable — estimate from Year to Date Taxable Pay', () => {
    test('(taxable − expected non-premium) × 4/52 = the premium portion HPP', () => {
        // Isolate the premium pay by removing expected basic + London − pension, then take 7.69%.
        assert.ok(Math.abs(hppFromYtdTaxable(62554, 38948) - (62554 - 38948) * (4 / 52)) < 0.001);
        assert.equal(hppFromYtdTaxable(40000, 30000), 10000 * (4 / 52));
    });
    test('clamps to 0 when expected non-premium ≥ taxable (nothing to premium)', () => {
        assert.equal(hppFromYtdTaxable(30000, 35000), 0);
        assert.equal(hppFromYtdTaxable(0, 0), 0);
        assert.equal(hppFromYtdTaxable(NaN, 100), 0);
    });
});

// THE LUMPS INSIDE TAXABLE PAY. The 'ytd' estimate takes 7.69% of Taxable Pay minus
// expected basic + London − pension — so anything ELSE in Taxable Pay that is not a premium was
// priced as one. Two such lumps the app holds exactly: peer-training pay (extra BASIC, no payslip
// line of its own) and last year's Holiday Pay Premium, paid on this year's January payslip.
describe('knownYtdLumps — non-premium lumps inside a Year to Date Taxable Pay figure', () => {
    const P = (/** @type {number} */ num) => ({ num });
    const saved = /** @type {Record<number, any>} */ ({ 50: { data: { peer: 2 } }, 51: { data: { peer: 0 } } });
    const base = {
        covered: [P(50), P(51), P(52)],
        readSaved: (/** @type {number} */ n) => saved[n] ?? { data: null },
        rateFor: () => 20,
        hppCarrier: null, priorHppAmount: 0,
    };

    test('peer-training days are removed at 2h basic each', () => {
        assertPounds(knownYtdLumps(base), 2 * 2 * 20, 'two peer days at £20/h');
    });

    test("last year's premium is removed only once its January payslip is inside the figure", () => {
        assertPounds(knownYtdLumps({ ...base, hppCarrier: P(52), priorHppAmount: 1843.01 }), 80 + 1843.01, 'carrier covered');
        assertPounds(knownYtdLumps({ ...base, hppCarrier: P(60), priorHppAmount: 1843.01 }), 80, 'carrier not yet reached');
    });

    test('nothing known → nothing removed (an unreadable or empty period adds no guess)', () => {
        assert.equal(knownYtdLumps({ ...base, readSaved: () => ({ data: null, error: true }) }), 0);
    });

    // OWNER DECISION, in the function's own comment: a positive adjustment is taxed pay that is not premium, so it
    // comes out; a NEGATIVE one stays in, because taking it out would ADD premium pay nobody earned. The second
    // half had no test: `sum += adj` for either sign left every pay suite green (test audit, 22 Dec 2026).
    // @guards premium-negative-adjustment-stays
    test('a positive payslip adjustment comes out; a negative one stays in', () => {
        const withAdj = (/** @type {unknown} */ otherAdj) => knownYtdLumps({ ...base,
            readSaved: (/** @type {number} */ n) => (n === 51 ? { data: { otherAdj } } : { data: null }) });
        assertPounds(withAdj(120.5), 120.5, 'a bonus or a refund is not premium pay');
        assert.equal(withAdj(-120.5), 0, 'a deduction taken out would add £120.50 of premium pay nobody earned');
        assertPounds(withAdj('120.5'), 120.5, 'saved as text, it is the figure it says');
    });
});

// Invariant 7 — HPP is NEVER pro-rated for a joiner (.claude/rules/paycalc.md)
// It accrues on the extras actually done, so a part-year premium is lower by itself; a pro-rate term
// on top would scale it down a second time. The joining period's factor reaches this function's
// neighbours (London and the pension are pro-rated in calculate()), which is what makes a stray
// `× getProRateFactor(p)` here look plausible.
describe('_varPayForPeriod — no joiner pro-rate (invariant 7)', () => {
    beforeEach(reset);

    test('a joining period counts its premiums in full, whatever its pro-rate factor', () => {
        const RATE = 21.49;
        const d = { satH: 8, otH: 4, rdwH: 6, sunH: 5, bhOtH: 2 };
        const full = _varPayForPeriod(P(50), d, RATE);
        assert.ok(full > 0, 'premiums were worked');
        for (const f of [0.25, 0.5, 10 / 28]) {
            _proRate = f;
            assertPounds(_varPayForPeriod(P(50), d, RATE), full, `factor ${f.toFixed(3)}`);
        }
    });
});

// PART 4 — WHEN YOUR PAYSLIP ARRIVES (paycalc-2-3), on the lead year
// Driven through the REAL `calcHPP` against the fake document and the real grid. The lead year's premium is
// the figure that lands on the January payslip and can be ticked into its take-home, so what the card says
// about it — where it came from, and whether the box beneath it is open — is what a member acts on in January.

const { hppPayslipForTaxYear, hppLeadTaxYear } = await import('../paycalc-hpp-schedule.js');
/** The January payslip that carries 2025/26's premium — asked of the schedule, never written down. */
const JAN = /** @type {any} */ (hppPayslipForTaxYear(TY25, getPeriods()));
const HOUR = 3600e3;
/** Run the card for the payslip on screen at an instant. @param {any} t @param {Date} now */
function paintAt(t, now, pNum = JAN.num) {
    t.mock.timers.enable({ apis: ['Date'], now });
    _viewPNum = pNum;
    calcHPP();
}

describe('the confirm box opens once the January payslip can be in hand (paycalc-2-3)', () => {
    beforeEach(reset);

    test('precondition: the carrier is a January payslip whose cut-off comes days before its payday', () => {
        assert.ok(JAN, 'the grid reaches the January that carries 2025/26');
        assert.equal(JAN.payday.getMonth(), 0);
        assert.ok(JAN.payday - JAN.cutoff >= 5 * 24 * HOUR, 'cut-off and payday must be days apart, or this proves nothing');
    });

    test('shut before the cut-off, saying when it opens — never asking for a figure it cannot take', (t) => {
        saveHours(45, { otH: 20, otM: 0 });                  // a 2025/26 payslip → an estimate to show
        paintAt(t, new Date(JAN.cutoff.getTime() - HOUR));
        assert.equal(_els.priorHppActualInput.disabled, true);
        assert.equal(_els.hppConfirmField.hidden, true, 'the box waits until the payslip can be in hand');
        assert.equal(_els.hppArrivesWhen.hidden, false);
        assert.equal(_els.hppArrivesWhen.textContent, 'From 9 January 2027, when your 15 January 2027 payslip can be in your hand, '
            + 'type its premium here to see it beside the estimate.');
    });

    test('OPEN from the cut-off, through the days before payday and the morning of payday itself', (t) => {
        saveHours(45, { otH: 20, otM: 0 });
        for (const [label, now] of [
            ['an hour after the cut-off', new Date(JAN.cutoff.getTime() + HOUR)],
            ['the day before payday', new Date(JAN.payday.getTime() - 24 * HOUR)],
            ['07:30 on payday', new Date(JAN.payday.getFullYear(), 0, JAN.payday.getDate(), 7, 30)],
        ]) {
            t.mock.timers.reset();
            _resetDom();
            paintAt(t, /** @type {Date} */ (now));
            assert.equal(_els.priorHppActualInput.disabled, false, `${label}: the payslip may be in hand, so the box must be open`);
            assert.equal(_els.hppConfirmField.hidden, false, String(label));
            // The label names the payslip; the hint under it says "that payslip" rather than name it twice (polish pass 2).
            assert.match(_els.priorHppActualHint.textContent, /Find the Holiday Pay Premium line on that payslip/, String(label));
            assert.equal(_els.priorHppActualLabel.textContent, 'Holiday Pay Premium on your 15 January 2027 payslip');
        }
    });

    test('a stored figure keeps the box open whatever the date — a wrong figure is never locked in', (t) => {
        _ls.set(hppActualKey(TY25), '100.00');
        paintAt(t, new Date(JAN.cutoff.getTime() - 30 * 24 * HOUR), 58);
        assert.equal(_els.priorHppActualInput.disabled, false);
        assert.equal(_els.hppConfirmField.hidden, false);
    });

    test('with a figure in it, the estimate STAYS beside it: three rows and the difference in words (C6)', (t) => {
        for (let n = 37; n <= 49; n++) saveHours(n, { otH: 10, otM: 0 });   // 13 of 13 → an hours estimate
        _ls.set(hppActualKey(TY25), '200.00');
        paintAt(t, new Date(JAN.payday.getTime() + HOUR));
        const est = hppFigureFor(TY25).estimate;
        assert.ok(est > 200, 'precondition: the estimate is above the payslip');
        // The TILE headlines the payslip's figure, not the estimate it replaced: the "Coming up" row repeats this
        // one reading (hppTileReading), and with the estimate left in `amount` it read "£…  · confirmed" over the
        // wrong £ with every pay suite green (test audit, 22 Dec 2026).
        assert.equal(_els.hppLabel.textContent, '2025/26 premium · confirmed');
        assert.equal(_els.hppAmount.textContent, '£200.00', 'the confirmed tile showed the estimate');
        assert.equal(hppFigureFor(TY25).amount, 200);
        assert.equal(_els.hppLedger.hidden, false);
        assert.equal(_els.hppLedgerEstLbl.textContent, 'Estimate from your payslips');
        assert.equal(_els.hppLedgerEst.textContent, fmtPounds(est));
        assert.equal(_els.hppLedgerPayslip.textContent, '£200.00');
        assert.equal(_els.hppLedgerDiff.textContent, `${fmtPounds(est - 200)} less`);
        assert.match(_els.hppLedgerHint.textContent, /^Your payslip’s premium is £[\d,.]+ less than the estimate\. Payroll works it out/);
        // The premium is OPT-IN: a confirmed figure changes the take-home only once ticked in.
        assert.match(_els.hppLedgerHint.textContent, /joins your take-home only when you tick it in the green note on that payslip/);
        assert.equal(_els.priorHppActualHint.textContent, 'Clear the box to go back to the estimate.');
        assert.equal(_ls.get(hppEstKey(TY25)), est.toFixed(2), 'the estimate is kept on record, not lost on confirming');
    });

    test('the difference is said in words both ways, and "the same" under a penny — never a bare minus sign', () => {
        assert.deepEqual(hppDifference(542.46, 388.20)?.short, '£154.26 less');
        assert.deepEqual(hppDifference(400, 412)?.short, '£12.00 more');
        assert.deepEqual(hppDifference(400, 400.004)?.short, 'the same');
        assert.equal(hppDifference(0, 388.20), null, 'no estimate, nothing to compare');
    });

    // Missing payslips make the estimate from hours too LOW: said of any other gap, it was wrong (22 Dec 2026).
    test('missing payslips are named only for a payslip that pays MORE than the estimate from hours', () => {
        const why = (/** @type {number} */ e, /** @type {number} */ p, /** @type {any} */ c) => /aren’t entered here/.test(hppDifference(e, p, c)?.sentence ?? '');
        assert.deepEqual([why(400, 412, 'hours'), why(412, 400, 'hours'), why(400, 412, 'ytd'), why(400, 412, 'exact')], [true, false, false, false]);
        assert.match(hppDifference(400, 412, 'ytd')?.sentence ?? '', /only approximate/);
    });
});

// WHICH YEAR LEADS (§3.3) — the rule, pure, and as the card asks it
describe('which year the card leads with', () => {
    beforeEach(reset);
    const lead = (/** @type {number} */ n, /** @type {any} */ o) => hppLeadTaxYear(P(n), getPeriods(), PERIOD_CONFIG.TAX_YEARS, o)?.label ?? null;

    test('the premium the first January payslip on or after the one on screen carries — a 2026/27 payslip leads with 2025/26 (C1)', () => {
        assert.equal(lead(58), '2025/26', '20 Nov 2026: the 15 Jan 2027 payslip carries 2025/26');
        assert.equal(lead(59), '2025/26', '18 Dec 2026');
        assert.equal(lead(JAN.num), '2025/26', 'the January payslip itself');
    });

    test('2025/26 payslips before 16 Jan 2026 lead with 2025/26, not the 2024/25 no record holds', () => {
        assert.equal(lead(37), '2025/26');
        assert.equal(lead(46), '2025/26');
    });

    test('it HOLDS through the payslips after January, confirmed or not, within that January\'s own tax year', () => {
        for (let n = JAN.num + 1; n <= 48 + TY26.last; n++) assert.equal(lead(n), '2025/26', `p${n}`);
        // …and never past it: from April 2027 the premium to ask about is the next one, not one paid a year ago.
        assert.equal(lead(48 + TY26.last + 1), '2026/27');
    });

    test('the card asks it with the new-starter clamp and the joiner\'s "none"', () => {
        _viewPNum = 58;
        assert.equal(hppLeadYear(P(58))?.label, '2025/26');
        _proRate = (/** @type {any} */ p) => (p.num - 48 >= TY26.first ? 1 : 0);   // a 2026/27 joiner: no 2025/26 payslip
        assert.equal(hppLeadYear(P(58))?.label, '2026/27');
        _proRate = 1;
        _visible = (/** @type {any} */ ty) => ty.label !== '2025/26';
        assert.equal(hppLeadYear(P(58))?.label, '2026/27');
    });

    test('the card names the lead year in its chip and in part 1, in words (C1, C10)', (t) => {
        paintAt(t, new Date(2026, 11, 19, 10), 59);
        assert.equal(_els.hppYearChip.textContent, '25/26');
        assert.equal(_els.hppWhen.textContent, 'Your next premium: 2025/26’s, for your work from April 2025 to March 2026, '
            + 'on your 15 January 2027 payslip.');
        assert.equal(_els.hppModeName.textContent, 'Where should the 2025/26 estimate come from?');
        assert.equal(_els.hppNextToggleLabel.textContent, '2026/27’s premium (January 2028)');
        assert.equal(_els.hppNextModeName.textContent, 'Where should the 2026/27 estimate come from?');
        t.mock.timers.reset();
        paintAt(t, new Date(2027, 1, 15, 10), JAN.num + 1);
        assert.equal(_els.hppWhen.textContent, '2025/26’s premium, for your work from April 2025 to March 2026, was paid on your '
            + '15 January 2027 payslip. Got that payslip? Type its premium below, under “When your payslip arrives”.', 'past tense once that payday has gone');
        // Typed, there is nothing left to point at.
        _ls.set(hppActualKey(TY25), '402.10');
        calcHPP();
        assert.doesNotMatch(_els.hppWhen.textContent, /Got that payslip/);
    });
});

describe('the lead block says what its figure was built from (paycalc-2-4)', () => {
    beforeEach(reset);
    const NOT_JAN = 58;                                       // a 2026/27 payslip that is not the carrier

    test('from hours: the count of the year\'s payslips entered', (t) => {
        saveHours(45, { sunH: 10, sunM: 0 });                 // ONE payslip of thirteen
        paintAt(t, new Date(2026, 10, 10, 10), NOT_JAN);
        assert.equal(_els.hppLabel.textContent, '2025/26 premium');
        assert.match(_els.hppBasis.textContent, /^From your payslips · 1 of 13 entered · £[\d.]+ extra pay × 7\.69%/);
        assert.equal(_els.hppTile.classList.contains('hpp-result--none'), false, 'a figure is green');
    });

    // £0.00 IS AN ANSWER; "Not estimated yet" IS NOT ONE (break-it report, 25 Dec 2026). The Year to Date side of that
    // rule had a test and the payslips side had none: with a payslip that earned no premium never counting as an
    // answer, every premium test passed.
    test('from hours, a payslip entered that earned no premium: £0.00, never "Not estimated yet"', (t) => {
        saveHours(45, { noSpecialHours: true });              // "no premium hours on this one" is an entry
        _ls.set(hppModeKey(TY25), JSON.stringify({ mode: 'hours', exact: '' }));
        paintAt(t, new Date(2026, 10, 10, 10), NOT_JAN);
        assert.equal(hppFigureFor(TY25).source, 'hours');
        assert.equal(_els.hppAmount.textContent, '£0.00');
        assert.equal(_els.hppTile.classList.contains('hpp-result--none'), false, 'an answer, not the sunken "none" tile');
        assert.equal(_ls.has(hppEstKey(TY25)), false, 'a £0 premium is not stored as an estimate');
    });

    test('nothing entered, payslips chosen: sunken, "Not estimated yet", and why', (t) => {
        _ls.set(hppModeKey(TY25), JSON.stringify({ mode: 'hours', exact: '' }));
        paintAt(t, new Date(2026, 10, 10, 10), NOT_JAN);
        assert.equal(_els.hppAmount.textContent, 'Not estimated yet');
        assert.equal(_els.hppBasis.textContent, 'None of your 13 payslips for 2025/26 has hours entered yet.');
        assert.equal(_els.hppTile.classList.contains('hpp-result--none'), true);
        assert.equal(_els.hppHoursWrap.hidden, false, 'the fill is offered in place (C2)');
        assert.equal(_els.hppFillLabel.textContent, 'Fill 13 payslips from your calendar');
    });

    // A YEAR THAT HAS ENDED WITH NOTHING ENTERED reads its Year to Date pay until the member says otherwise (premium audit,
    // 23 Dec 2026): one figure on its last payslip covers it, where a calendar fill misses overtime nobody recorded.
    test('nothing entered and nothing chosen, on an ended year: the card asks for that year’s one figure', (t) => {
        paintAt(t, new Date(2026, 10, 10, 10), NOT_JAN);
        assert.equal(_els.hppModeYtd.checked, true);
        assert.equal(_els.hppBasis.textContent, 'No Taxable Pay for 2025/26 yet — type it below.');
        assert.equal(_els.hppYtdField.hidden, false);
        assert.equal(_els.hppNextModeHours.checked, true, '2026/27 is still being worked: its payslips');
        assert.equal(_ls.has(hppModeKey(TY25)), false, 'a default is never stored as a choice');
        // With the figure there, it is the estimate — nobody has to find the option as well.
        _ls.set(ytdPayKey(TY25), '60000.00'); _ls.set(ytdSrcKey(TY25), '49');
        calcHPP();
        assert.match(_els.hppBasis.textContent, /^Rough estimate from your Year to Date pay up to your 13 March 2026 payslip/);
        const pounds = (/** @type {string|undefined} */ s) => Number(s?.replace(/[£,]/g, ''));
        const over = pounds(/payslip: (£[\d,.]+) above basic pay and London Allowance × 7\.69%/.exec(_els.hppBasis.textContent)?.[1]);
        assert.ok(over > 0 && Math.abs(over * 4 / 52 - pounds(_els.hppAmount.textContent)) < 0.01, `£${over} above basic does not make ${_els.hppAmount.textContent}`);
        assert.ok(Number(_ls.get(hppEstKey(TY25))) > 0, 'and it is what the January payslip offers');
    });

    // One payslip filled in later took a whole year's £1,598.95 down to that payslip's £51.85, unsaid (24-hour check, 23 Dec
    // 2026): the source is the one that covers the year, until the member chooses.
    test('nothing chosen: part of the year entered never takes over from the whole year’s Taxable Pay; all of it does, and so does a choice', (t) => {
        _ls.set(ytdPayKey(TY25), '60000.00'); _ls.set(ytdSrcKey(TY25), '49');
        paintAt(t, new Date(2026, 10, 10, 10), NOT_JAN);
        const whole = _ls.get(hppEstKey(TY25));
        for (const one of [{ otH: 2, otM: 0 }, { otherAdj: 1500 }]) { saveHours(48, one); calcHPP(); assert.equal(_els.hppModeYtd.checked, true, JSON.stringify(one)); }
        saveHours(48, { otH: 2, otM: 0 });
        calcHPP();
        assert.equal(_ls.get(hppEstKey(TY25)), whole, 'the figure the January payslip offers stands');
        _ls.set(ytdSrcKey(TY25), '46'); calcHPP();
        assert.equal(_els.hppModeYtd.checked, true, 'figures that cover ten payslips still beat hours on one');
        for (let n = 37; n <= 45; n++) saveHours(n, { otH: 2, otM: 0 });
        calcHPP();
        assert.equal(_els.hppModeHours.checked, true, 'hours on ten are as good as figures that cover ten, and closer');
        _ls.set(ytdSrcKey(TY25), '49');
        for (let n = 37; n <= 49; n++) saveHours(n, { otH: 2, otM: 0 });
        calcHPP();
        assert.equal(_els.hppModeHours.checked, true, 'every payslip entered: the accurate one');
        _ls.set(hppModeKey(TY25), JSON.stringify({ mode: 'ytd', exact: '' })); calcHPP();
        assert.equal(_els.hppModeYtd.checked, true, 'a choice always wins');
    });

    test('a payslip that cannot be read is not "nothing entered": the card stays on payslips, where it says so', (t) => {
        _ls.set(periodKey(45), '{"otH":');
        paintAt(t, new Date(2026, 10, 10, 10), NOT_JAN);
        assert.equal(_els.hppModeHours.checked, true);
    });

    test('payslips with no overtime or Rest Day Working say the figure will be low if there was any — and stop once there is some', (t) => {
        _hasBankHolidayVal = true;                           // so a Bank Holiday Overtime figure counts
        const LOW = /^.*Apart from Sundays, these payslips have no overtime or Rest Day Working in them\. If you did any, add it to them: your real premium will be higher\./;
        saveHours(45, { sunH: 10, sunM: 0 });
        paintAt(t, new Date(2026, 10, 10, 10), NOT_JAN);
        assert.match(_els.hppBasis.textContent, LOW);
        for (const extra of [{ otH: 2, otM: 0 }, { rdwH: 8, rdwM: 0 }, { bhOtH: 8, bhOtM: 0 }]) {
            saveHours(44, extra);
            calcHPP();
            assert.doesNotMatch(_els.hppBasis.textContent, LOW, JSON.stringify(extra));
        }
    });

    test('some entered: the fill names the missing count', (t) => {
        for (let n = 37; n <= 42; n++) saveHours(n, { otH: 2, otM: 0 });
        paintAt(t, new Date(2026, 10, 10, 10), NOT_JAN);
        assert.equal(_els.hppFillLabel.textContent, 'Fill the 7 missing from your calendar');
    });

    test('a figure the member typed is labelled as theirs, never "Estimated"', (t) => {
        _ls.set(hppModeKey(TY25), JSON.stringify({ mode: 'exact', exact: '1500' }));
        saveHours(45, { sunH: 10, sunM: 0 });                 // hours exist too — the TYPED figure is the one stored
        paintAt(t, new Date(2026, 10, 10, 10), NOT_JAN);
        assert.equal(_els.hppLabel.textContent, '2025/26 premium · your figure');
        assert.equal(_els.hppAmount.textContent, '£1,500.00');
        assert.equal(_els.hppBasis.textContent, 'Entered by you');
        assert.equal(_ls.get(hppEstKey(TY25)), '1500.00');
        assert.equal(_els.hppModeExact.checked, true, 'the lead block shows ITS year\'s choice');
    });

    test('a stored estimate that is not a figure is worked out again from the hours', (t) => {
        _ls.set(hppEstKey(TY25), 'not a figure');
        saveHours(45, { sunH: 10, sunM: 0 });
        paintAt(t, new Date(2026, 10, 10, 10), NOT_JAN);
        // The hours' own figure, not merely a figure: 10h of Sunday × £20.74 × 1.5 × 4/52 = £23.93.
        assert.equal(_els.hppAmount.textContent, '£23.93');
        assert.equal(_ls.get(hppEstKey(TY25)), '23.93');
    });

    test('an unreadable saved choice: the hours shown, the stored figure kept, and said', (t) => {
        _ls.set(hppModeKey(TY25), '{"mode":"exa');
        _ls.set(hppEstKey(TY25), '1500.00');
        paintAt(t, new Date(2026, 10, 10, 10), NOT_JAN);
        assert.equal(_ls.get(hppEstKey(TY25)), '1500.00');
        assert.match(_els.hppBasis.textContent, /£1,500\.00 stays in use until you choose an option below/);
    });

    // A payslip it could not read: one storage REFUSED is intact and needs only opening again; only a
    // DAMAGED one needs its hours entered again (paycalc-unread.js → skippedAdvice).
    test('a payslip it could not read: opened again if storage refused it, re-entered only if damaged; never stored', async (t) => {
        saveHours(45, { sunH: 10, sunM: 0 });
        saveHours(46, { sunH: 10, sunM: 0 });
        _ls.set(hppEstKey(TY25), '999.00');
        _fail.add(periodKey(45));
        paintAt(t, new Date(2026, 10, 10, 10), NOT_JAN);
        assert.match(_els.hppBasis.textContent, /Couldn’t read 1 saved payslip \(\d+ [A-Z][a-z]{2}\), so this may be too low — open that payslip above to load it again\./);
        // The partial is SAID, not headlined in green: the tile is sunken, and the complete figure is the one
        // January adds. Before that payday, "adds … when you tick it".
        assert.equal(_els.hppTile.classList.contains('hpp-result--none'), true, 'an incomplete figure is never the green headline');
        assert.equal(_els.hppLabel.textContent, '2025/26 premium · from the payslips that could be read');
        assert.match(_els.hppBasis.textContent, /Your 15 January 2027 payslip adds £999\.00, the last complete estimate, when you tick it in its green note\./);
        assert.equal(_ls.get(hppEstKey(TY25)), '999.00', 'a partial figure is never stored over the one on record');
        _fail.clear();
        _ls.set(periodKey(45), 'not json{');
        _resetDom();
        calcHPP();
        assert.match(_els.hppBasis.textContent, /open that payslip above and enter the hours again/);
        // One that was READ and would not price is intact: its hours are never asked for again.
        const reads = await import('../paycalc-hpp-reads.js'), settled = _settledRate;
        _ls.delete(periodKey(45));
        _settledRate = () => { throw new Error('will not price'); };
        try {
            const h = reads._hoursEstimate(TY25, getPeriods());
            assert.deepEqual([h.skipped, h.unread], [[46], 1]);
        } finally { _settledRate = settled; }
    });

    test('a joiner\'s payslip from before their start counts in neither the £, the stored figure nor the count', (t) => {
        saveHours(45, { sunH: 10, sunM: 0 });
        paintAt(t, new Date(2026, 10, 10, 10), NOT_JAN);
        const alone = _ls.get(hppEstKey(TY25));
        assert.ok(Number(alone) > 0, 'precondition: one payslip of Sunday hours stores a premium');
        t.mock.timers.reset();

        reset();
        _proRate = (/** @type {any} */ p) => (p.num === 44 ? 0 : 1);   // payslip 44 lies wholly before the start
        saveHours(44, { sunH: 30, sunM: 0 });                          // hours typed there anyway
        saveHours(45, { sunH: 10, sunM: 0 });
        paintAt(t, new Date(2026, 10, 10, 10), NOT_JAN);
        assert.equal(_ls.get(hppEstKey(TY25)), alone, 'hours from before the start were priced into the premium');
        assert.equal(_els.hppAmount.textContent, fmtPounds(Number(alone)));
        assert.match(_els.hppBasis.textContent, /^From your payslips · 1 of 12 entered/);
    });
});

// ONE FIGURE PER YEAR (call 11) AND ONE YEAR PER BLOCK
describe('one figure per tax year, from storage, and one year per block (Release 1)', () => {
    beforeEach(reset);
    const NOV17 = new Date(2026, 10, 17, 10);

    test('CALL 11: a stale stored figure moves once to what the year\'s own payslips give; typed and confirmed never move', (t) => {
        for (let n = 37; n <= 49; n++) saveHours(n, { otH: 10, otM: 0 });
        _ls.set(hppEstKey(TY25), '300.00');                                    // stored by an older visit
        paintAt(t, NOV17, 58);
        const fresh = hppFigureFor(TY25).estimate.toFixed(2);
        assert.notEqual(fresh, '300.00');
        assert.equal(_ls.get(hppEstKey(TY25)), fresh, 'opening a 2026/27 payslip stores what a 2025/26 payslip would');
        reset(); t.mock.timers.reset();
        _ls.set(hppModeKey(TY25), JSON.stringify({ mode: 'exact', exact: '400' }));
        _ls.set(hppEstKey(TY25), '400.00');
        saveHours(45, { otH: 10, otM: 0 });
        paintAt(t, NOV17, 58);
        assert.equal(_ls.get(hppEstKey(TY25)), '400.00', 'a typed figure never moves');
    });

    test('"Enter the figure yourself" left empty: none, the box asks for it, and nothing is stored', (t) => {
        saveHours(45, { sunH: 10, sunM: 0 });                                       // 2025/26 hours exist …
        _ls.set(hppModeKey(TY25), JSON.stringify({ mode: 'exact', exact: '' }));   // … but the member chose to type it
        _ls.set(hppEstKey(TY25), '23.93');                                         // what the old block left behind
        paintAt(t, NOV17, 58);
        assert.equal(_els.hppAmount.textContent, 'Not estimated yet');
        assert.equal(_els.hppBasis.textContent, 'Type your 2025/26 figure below.');
        for (const [exact, line] of [['0', 'A figure of £0 adds nothing. If you expect a premium, type it below.'], ['12abc', 'Type your 2025/26 figure below.']]) {
            _ls.set(hppModeKey(TY25), JSON.stringify({ mode: 'exact', exact })); calcHPP();
            assert.equal(_els.hppBasis.textContent, line, `typed ${exact}`);
        }
        _ls.set(hppModeKey(TY25), JSON.stringify({ mode: 'exact', exact: '' })); calcHPP();
        assert.equal(_els.hppExactWrap.hidden, false);
        assert.equal(_els.hppExactLabel.textContent, 'Holiday Pay Premium figure for 2025/26');
        assert.equal(_ls.get(hppEstKey(TY25)), undefined, 'nothing stored for the January payslip');
    });

    test('a rough estimate with an EMPTY Year to Date pair: none, and the year\'s Taxable Pay is asked for in place (call 8)', (t) => {
        saveHours(45, { sunH: 10, sunM: 0 });
        _ls.set(hppModeKey(TY25), JSON.stringify({ mode: 'ytd', exact: '' }));
        paintAt(t, NOV17, 58);
        assert.equal(_els.hppAmount.textContent, 'Not estimated yet');
        assert.equal(_els.hppYtdWrap.hidden, false);
        assert.equal(_els.hppYtdField.hidden, false, 'the box shows for an empty pair');
        assert.equal(_els.hppYtdPayLabel.textContent, 'Taxable Pay — Year to Date, on your 13 March 2026 payslip');
        assert.match(_els.hppYtdNeeds.textContent, /^It’s in the Year to Date box at the bottom left of that payslip, or lower down on the right if it has no Hours column\. It’s the last payslip of 2025\/26, so it covers the whole year\./);
        assert.equal(_ls.get(hppEstKey(TY25)), undefined);
    });

    test('a pair with anything in it is never asked for again: Tax Paid alone names the payslip; Taxable Pay is shown with "From which payslip?"', (t) => {
        saveHours(45, { sunH: 10, sunM: 0 });
        _ls.set(hppModeKey(TY25), JSON.stringify({ mode: 'ytd', exact: '' }));
        _ls.set(ytdTaxKey(TY25), '3100.00');
        paintAt(t, NOV17, 58);
        assert.equal(_els.hppYtdField.hidden, true, 'no box over a pair holding Tax Paid');
        assert.match(_els.hppYtdNeeds.textContent, /^Needs the Taxable Pay from your 13 March 2026 payslip — its Year to Date box covers the whole of 2025\/26\./);
        assert.match(_els.hppYtdNeeds.innerHTML, /href="\.\/paycalc\.html\?payday=2026-03-13#payslipCard"/);
        t.mock.timers.reset();
        _ls.set(ytdPayKey(TY25), '43512.40'); _ls.set(ytdSrcKey(TY25), String(P(48).num));   // copied from 13 Feb
        paintAt(t, NOV17, 58);
        assert.equal(_els.hppYtdField.hidden, true, 'no box over a pair holding Taxable Pay');
        assert.match(_els.hppYtdNeeds.textContent, /^Reads your 2025\/26 Year to Date Taxable Pay, £43,512\.40, from your 13 February 2026 payslip\. From which payslip\? ›$/);
        assert.match(_els.hppYtdNeeds.innerHTML, /<a class="bp-ytd-link" href="\.\/paycalc\.html\?payday=2026-02-13#payslipCard">From which payslip\? ›<\/a>/);
    });

    test('the rough route reads the YEAR\'S OWN Taxable Pay — never the box on screen, which is the viewed year\'s', (t) => {
        _ls.set(hppModeKey(TY25), JSON.stringify({ mode: 'ytd', exact: '' }));
        _ls.set(ytdSrcKey(TY25), '49');
        _ls.set(ytdPayKey(TY25), '43000');
        _els.ytdPay.value = '9000';                                            // 2026/27's figure, on a 2026/27 payslip
        paintAt(t, NOV17, 58);
        const fromStorage = hppFigureFor(TY25);
        assert.ok(fromStorage.estimate > 0, 'precondition: 2025/26\'s own Taxable Pay prices a premium');
        assert.equal(_els.hppAmount.textContent, fmtPounds(fromStorage.estimate));
        assert.equal(_ls.get(hppEstKey(TY25)), fromStorage.estimate.toFixed(2));
    });

    // It takes each payslip's Peer Training, added adjustment and pension OUT of the year's Taxable Pay, so one it could not
    // read is counted as premium pay: £416.21 became £506.64, said nothing, and was stored over the right figure.
    test('the rough route with a payslip it could not read: named, said to be too high, and never stored', (t) => {
        _ls.set(hppModeKey(TY25), JSON.stringify({ mode: 'ytd', exact: '' }));
        _ls.set(ytdSrcKey(TY25), '49'); _ls.set(ytdPayKey(TY25), '43000');
        saveHours(45, { peer: 10, otherAdj: '600', pension: 0 });
        const whole = hppFigureFor(TY25);
        assert.equal(whole.partial, false, 'premise: every payslip read');
        _ls.set(hppEstKey(TY25), whole.estimate.toFixed(2));
        for (const spoil of [() => _ls.set(periodKey(45), '{"satH":'), () => _fail.add(periodKey(45))]) {
            spoil();
            _resetDom(); paintAt(t, NOV17, 58); t.mock.timers.reset();
            const r = hppFigureFor(TY25);
            assert.ok(r.estimate > whole.estimate, 'premise: what it could not take out is counted as premium');
            assert.equal(r.partial, true);
            assert.equal(_ls.get(hppEstKey(TY25)), whole.estimate.toFixed(2), 'the complete figure was overwritten');
            assert.match(_els.hppBasis.textContent, /Couldn’t read 1 saved payslip \(.*\), so this may be too high/);
        }
        _fail.clear();
    });

    test('two years, two sources: opening a 2026/27 payslip again moves neither; each block writes ITS year only', (t) => {
        for (let n = 37; n <= 49; n++) saveHours(n, { otH: 3, otM: 0 });
        for (let n = 50; n <= 57; n++) saveHours(n, { otH: 3, otM: 0 });
        const typed = JSON.stringify({ mode: 'exact', exact: '400' }), rough = JSON.stringify({ mode: 'ytd', exact: '' });
        _ls.set(hppModeKey(TY25), typed); _ls.set(hppEstKey(TY25), '400.00');
        _ls.set(hppModeKey(TY26), rough); _ls.set(ytdSrcKey(TY26), '57'); _ls.set(ytdPayKey(TY26), '31000');
        paintAt(t, NOV17, 58);
        const keys = () => [TY25, TY26].flatMap(ty => [_ls.get(hppModeKey(ty)), _ls.get(hppEstKey(ty))]);
        const first = keys();
        _resetDom(); calcHPP();
        assert.deepEqual(keys(), first, 'byte-identical after opening again and changing nothing');
        assert.equal(_els.hppModeExact.checked, true, 'the lead block shows 2025/26\'s choice');
        assert.equal(_els.hppNextModeYtd.checked, true, 'the block after shows 2026/27\'s choice');
        _els.hppModeHours.checked = true;
        saveHppState(hppBlockYear('lead'), 'lead');
        calcHPP();
        assert.equal(JSON.parse(_ls.get(hppModeKey(TY25))).mode, 'hours');
        assert.equal(_ls.get(hppModeKey(TY26)), rough, '2026/27\'s choice is untouched');
        const fromHere = _ls.get(hppEstKey(TY25));
        _viewPNum = 45; _resetDom(); calcHPP();
        assert.equal(_ls.get(hppEstKey(TY25)), fromHere, 'the same act on a 2025/26 payslip stores the same figure');
    });

    test('the confirm box writes the LEAD year, not "the viewed year − 1"', (t) => {
        _viewPNum = 58;
        t.mock.timers.enable({ apis: ['Date'], now: NOV17 });
        commitHppActual(hppBlockYear('lead'), '388.20');
        assert.equal(_ls.get(hppActualKey(TY25)), '388.20');
        assert.equal(_ls.get(hppActualKey(TY26)), undefined);
        commitHppActual(hppBlockYear('lead'), '');
        assert.equal(_ls.get(hppActualKey(TY25)), undefined, 'cleared, back to the estimate');
    });

    // Unfinished text stays in the box for the payslip it was typed for — not carried to another: a "." left under
    // 2025/26's lead hid 2026/27's confirmed premium, and clearing the box then deleted it (24h review, 20 Dec 2026).
    test('a "." left in the box is not carried to another year\'s premium; that year\'s own figure is shown', (t) => {
        _ls.set(hppActualKey(TY25), '401.10');
        _ls.set(hppActualKey(TY26), '55.00');
        paintAt(t, new Date(2026, 11, 19, 10), 58);
        assert.equal(_els.priorHppActualInput.value, '401.10', 'premise: 2025/26 leads');
        _els.priorHppActualInput.value = '.';
        calcHPP();
        assert.equal(_els.priorHppActualInput.value, '.', 'on its own payslip the unfinished text stays, its reason under it');
        _proRate = (/** @type {any} */ p) => (p.num - 48 >= TY26.first ? 1 : 0);   // a 2026/27 joiner: 2026/27 leads
        calcHPP();
        assert.equal(_els.priorHppActualInput.value, '55.00', '2026/27\'s premium, not 2025/26\'s "."');
        _proRate = 1;
    });

    // 401.10 confirmed, replaced with "." and Tab — the confirmation was
    // DELETED, because "." passes as a figure being typed and then reads as nothing. Only a blank box clears it.
    test('a confirmed premium survives anything left in its box that is not a figure; a blank clears it, a 0 confirms', (t) => {
        _viewPNum = 58;
        t.mock.timers.enable({ apis: ['Date'], now: NOV17 });
        const lead = hppBlockYear('lead');
        commitHppActual(lead, '401.10');
        for (const left of ['.', '-', '+', '£', '1,234,5', '12,34,56', '700abc', '-700']) {
            commitHppActual(lead, left);
            assert.equal(_ls.get(hppActualKey(TY25)), '401.10', `"${left}" keeps the confirmed figure`);
        }
        commitHppActual(lead, '+151,86');
        assert.equal(_ls.get(hppActualKey(TY25)), '151.86', 'a signed decimal comma is the figure it says');
        commitHppActual(lead, '0');
        assert.equal(_ls.get(hppActualKey(TY25)), '0.00', 'a typed 0 is a confirmed figure (a year of absence)');
        commitHppActual(lead, '   ');
        assert.equal(_ls.get(hppActualKey(TY25)), undefined, 'a box cleared on purpose goes back to the estimate');
    });

    test('the year after opens and shuts, and shows its own figure', (t) => {
        for (let n = 50; n <= 57; n++) saveHours(n, { otH: 3, otM: 0 });
        paintAt(t, NOV17, 58);
        assert.equal(_els.hppNextToggle.hidden, false);
        assert.equal(_els.hppNextBody.hidden, true, 'shut until asked');
        _els.hppNextToggle.setAttribute('aria-expanded', 'true');
        calcHPP();
        assert.equal(_els.hppNextBody.hidden, false);
        assert.equal(_els.hppNextAmount.textContent, fmtPounds(hppFigureFor(TY26).amount));
    });
});

// THE ROUGH YEAR TO DATE PREMIUM AND THE BACK-PAY LUMP (paycalc-2-13, owner decision)
// The 'ytd' estimate takes 7.69% of whatever premium pay is inside a Taxable Pay figure. Once the
// payslip carrying the pay award's lump is covered, the lump is inside it — and its basic and London
// arrears are not premium pay. They come out, computed from the RECORD; its premium arrears stay in.
// Every expected figure below is DERIVED from the same tables and accrual the card uses, so the next
// award moves these cases instead of breaking them.

const { getRateForPeriod, getLondonAllowanceForPeriod, awardFromForYear, HPP_FRACTION } = await import('../paycalc-calc.js');
const { _accrueBackPayPeriod, awardWindowFactor, _awardBackdateDate, paidInPeriodNum } = await import('../paycalc-backpay-accrual.js');
const { resolveAuthoritativeRates } = await import('../paycalc-backpay-state.js');

/** What one payslip of `ty` paid that is not premium: contracted basic + London − the pension. */
function plainPay(/** @type {any} */ ty, /** @type {any} */ p) {
    return 140 * getRateForPeriod(p, _grade, ty.label, _settledRate(ty)) + getLondonAllowanceForPeriod(p, ty) - 147.36;
}
/** The year's award: the payslip carrying the lump, the window it covers and the record's rates. */
function award(/** @type {any} */ ty) {
    const from = /** @type {Date} */ (awardFromForYear(ty.label));
    const carrier = P(/** @type {number} */ (paidInPeriodNum(getPeriods(), from)));
    const yearPeriods = getPeriods().filter((/** @type {any} */ p) => p.num - 48 >= ty.first && p.num - 48 <= ty.last);
    const window = yearPeriods.filter((/** @type {any} */ p) => p.payday < from);
    const auth = resolveAuthoritativeRates(ty, awardRatesFor(_grade, ty.label));
    return { carrier, window, auth };
}
/** The card's lump for the saved hours, and its non-premium share — the card's own accrual. */
function lump(/** @type {any} */ ty, /** @type {Record<number, any>} */ hours = {}) {
    const { window, auth } = award(ty);
    const rateDiff = /** @type {number} */ (auth.newRateInput) - /** @type {number} */ (auth.oldRate);
    const londonDiff = /** @type {number} */ (auth.newLondon) - /** @type {number} */ (auth.oldLondon);
    let total = 0, premium = 0;
    for (const p of window) {
        const r = _accrueBackPayPeriod({ effContr: 140, proRateFactor: 1, rateDiff, londonDiff,
            windowFactor: awardWindowFactor(p, _awardBackdateDate(ty)), hours: _decodeHours(p, hours[p.num] ?? {}) });
        if (r.backPay > 0) total += Math.round(r.backPay * 100) / 100;
        premium += r.varPay;
    }
    return { total, premium };
}
/** Show `pNum` with its year's source 'ytd' and the Year to Date figures copied from `srcNum`, and run the card.
 *  The figures go into STORAGE, as the Year to Date card saves them: the card reads the year's own pair. */
function runYtd(/** @type {any} */ t, /** @type {number} */ pNum, /** @type {string} */ src, /** @type {number} */ taxable) {
    t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 10, 10) });   // 10 Nov 2026
    _viewPNum = pNum;
    const ty = /** @type {any} */ (PERIOD_CONFIG.TAX_YEARS.find((/** @type {any} */ y) => pNum - 48 >= y.first && pNum - 48 <= y.last));
    _ls.set(ytdSrcKey(ty), src);
    _ls.set(ytdPayKey(ty), taxable.toFixed(2));
    _ls.set(hppModeKey(ty), JSON.stringify({ mode: 'ytd', exact: '' }));
    calcHPP();
}

describe('the rough Year to Date premium takes the back-pay lump\'s arrears out (paycalc-2-13)', () => {
    beforeEach(reset);

    test('a member with NO premium pay gets £0.00 once the award payslip is covered (it read £36.63)', (t) => {
        const { carrier } = award(TY26);
        const L = lump(TY26).total;
        assert.ok(L > 400, `the 2026/27 lump is real money (£${L.toFixed(2)}) — nothing below means anything without it`);
        // Taxable Pay exactly as those payslips paid it: plain pay on each, and the lump on its own.
        let taxable = L;
        for (const p of getPeriods()) if (p.num >= 48 + TY26.first && p.num <= carrier.num) taxable += plainPay(TY26, p);
        runYtd(t, 58, String(carrier.num), taxable);
        assert.equal(blockEl('amount').textContent, '£0.00',
            `before the fix the lump was priced as premium pay: £${(L * HPP_FRACTION).toFixed(2)}`);
        assert.equal(_ls.has(hppEstKey(TY26)), false, 'a £0 premium is not stored as an estimate');
        assert.doesNotMatch(blockEl('basis').textContent, /looks lower/, 'a figure that MATCHES the expected pay is not lower');
    });

    test('a member WITH premium pay keeps it — and the lump\'s premium arrears with it', (t) => {
        const { carrier, window } = award(TY26);
        const hours = { [window[2].num]: { otH: 10, otM: 0, sunH: 8, sunM: 0 }, [carrier.num + 1]: { otH: 5, otM: 0 } };
        for (const [n, d] of Object.entries(hours)) saveHours(Number(n), d);
        const L = lump(TY26, hours);
        assert.ok(L.premium > 5, 'the window hours earn premium arrears, or this case cannot tell them apart');
        let taxable = L.total, premiumPaid = 0;
        for (const p of getPeriods()) {
            if (p.num < 48 + TY26.first || p.num > carrier.num + 1) continue;
            const prem = _varPayForPeriod(p, hours[p.num] ?? {}, getRateForPeriod(p, _grade, TY26.label, _settledRate(TY26)));
            premiumPaid += prem;
            taxable += plainPay(TY26, p) + prem;
        }
        runYtd(t, 58, String(carrier.num + 1), taxable);
        const expected = (premiumPaid + L.premium) * HPP_FRACTION;
        assert.ok(expected > 1, 'precondition: a real premium');
        assert.equal(blockEl('amount').textContent, `£${expected.toFixed(2)}`,
            'the premium pay AND the premium arrears stay in; only the basic and London arrears come out');
    });

    test('a year whose old rate is not on record (CES 2025/26) is LABELLED, never guessed', (t) => {
        _grade = 'ces';
        const { carrier, auth } = award(TY25);
        assert.equal(auth.oldRate, null, 'precondition: CES 2025/26 has no old rate on record');
        const covered = getPeriods().filter((/** @type {any} */ p) => p.num >= 48 + TY25.first && p.num <= carrier.num + 2);
        const plain = covered.reduce((/** @type {number} */ s, /** @type {any} */ p) => s + plainPay(TY25, p), 0);
        const taxable = plain + 1000;                        // £1,000 of premium pay and arrears together
        runYtd(t, carrier.num + 3, String(carrier.num + 2), taxable);
        assert.match(blockEl('basis').textContent, /This may include back pay/);
        assert.match(blockEl('basis').textContent, /pay-rise lump on your \d{1,2} [A-Z][a-z]+ 2025 payslip/);
        assert.match(blockEl('basis').textContent, /so this figure may be a few pounds out\./);
        // Nothing was taken out: the figure is 7.69% of all £1,000.
        assert.equal(blockEl('amount').textContent, `£${(1000 * HPP_FRACTION).toFixed(2)}`);
    });

    // The owner, 24 Dec 2026: "A few pounds out, even if they had a £1500 hpp in January 2026 and not deducted it from the
    // total?" No: £1,500 left in is £115 too high, so the small claim waits until that premium is typed.
    test('the back pay is called "a few pounds" only once last January\'s premium is accounted for', (t) => {
        _grade = 'ces';
        const says = () => blockEl('basis').textContent;
        runYtd(t, 49, '49', 60000);
        assert.match(says(), /aren’t on record, so this figure may be too high\./);
        assert.match(says(), /This is too high if your 16 January 2026 payslip had a Holiday Pay Premium: by about £8 for every £100 of it\./);
        assert.doesNotMatch(says(), /few pounds/);
        const pounds = () => Number(blockEl('amount').textContent.replace(/[£,]/g, '')), before = pounds();
        _ls.set(hppActualKey(/** @type {any} */ ({ label: '2024/25' })), '1500.00'); calcHPP();
        assert.ok(Math.abs(before - pounds() - 1500 * HPP_FRACTION) < 0.011, 'premise: that premium was £115 of it');
        assert.match(says(), /may be a few pounds out\./);
        assert.doesNotMatch(says(), /too high/);
    });

    test('a saved negative pension is priced at the default here too, as the result card prices it (paycalc-2-16)', (t) => {
        const { carrier } = award(TY26);
        const odd = 48 + TY26.first + 1;
        saveHours(odd, { pension: -50 });
        let taxable = lump(TY26).total;
        for (const p of getPeriods()) {
            if (p.num >= 48 + TY26.first && p.num <= carrier.num) taxable += plainPay(TY26, p);
        }
        runYtd(t, 58, String(carrier.num), taxable);
        assert.equal(blockEl('amount').textContent, '£0.00', 'the −£50 was subtracted as pension and read as £50 short');
    });

    test('before the award payslip is covered, nothing is taken out and nothing is said', (t) => {
        const { carrier } = award(TY26);
        const covered = getPeriods().filter((/** @type {any} */ p) => p.num >= 48 + TY26.first && p.num < carrier.num);
        const taxable = covered.reduce((/** @type {number} */ s, /** @type {any} */ p) => s + plainPay(TY26, p), 0) + 500;
        runYtd(t, carrier.num, String(carrier.num - 1), taxable);
        assert.equal(blockEl('amount').textContent, `£${(500 * HPP_FRACTION).toFixed(2)}`);
        assert.doesNotMatch(blockEl('basis').textContent, /back pay/);
    });

    // PEER TRAINING DAYS IN THE WINDOW ARE IN THE LUMP TOO (test audit, 22 Dec 2026). Their arrears are basic pay —
    // 2 days × 2 hours × the £0.746 rise = £2.98 — so they come out with the rest of the lump's plain share. The
    // reader that hands the lump its peer days could answer 0 with every pay suite green, and the £2.98 was then
    // priced as premium pay: 23p of premium nobody earned.
    test('peer training days in the window: their arrears come out with the lump, never priced as premium pay', (t) => {
        const { carrier, window, auth } = award(TY26);
        const peerOn = window[2];
        saveHours(peerOn.num, { peer: 2 });
        const rise = /** @type {number} */ (auth.newRateInput) - /** @type {number} */ (auth.oldRate);
        assert.ok(Math.abs(rise - 0.746) < 1e-9 && awardWindowFactor(peerOn, _awardBackdateDate(TY26)) === 1,
            'premise: the 2026/27 rise of £0.746 an hour, on a whole payslip of the window');
        const peerPay = 2 * 2 * getRateForPeriod(peerOn, _grade, TY26.label, _settledRate(TY26));   // paid then, at the old rate
        let taxable = lump(TY26).total + 2.984 + peerPay;
        for (const p of getPeriods()) if (p.num >= 48 + TY26.first && p.num <= carrier.num) taxable += plainPay(TY26, p);
        runYtd(t, 58, String(carrier.num), taxable);
        assert.equal(blockEl('amount').textContent, '£0.00', 'the peer days’ £2.98 of arrears was priced as premium pay');
        assert.doesNotMatch(blockEl('basis').textContent, /looks lower/);
    });

    // THE REFUSAL ITSELF (test audit, 22 Dec 2026). Two cases here say a figure that MATCHES the expected pay is not
    // "lower"; none said a figure well under it IS. With `below` always false the card read "£0.00" in green under
    // "No premium pay in your Year to Date pay" for a Taxable Pay figure £500 short of basic pay — a mistyped figure
    // answered as though it were a year with no overtime.
    // @guards premium-short-figure-refused
    test('a Taxable Pay figure well under the expected pay is refused, and the card says why', (t) => {
        const { carrier } = award(TY26);
        const covered = getPeriods().filter((/** @type {any} */ p) => p.num >= 48 + TY26.first && p.num < carrier.num);
        const taxable = covered.reduce((/** @type {number} */ s, /** @type {any} */ p) => s + plainPay(TY26, p), 0) - 500;
        _ls.set(hppEstKey(TY26), '42.00');
        runYtd(t, carrier.num, String(carrier.num - 1), taxable);
        assert.equal(blockEl('amount').textContent, 'Not estimated yet');
        assert.match(blockEl('basis').textContent, /^Your Year to Date Taxable Pay looks lower than the expected basic pay/);
        assert.equal(hppFigureFor(TY26).source, 'none', 'a refusal is not an estimate of £0.00');
    });
});

// A JOINER's Year to Date figure holds no London Allowance and no pension for the payslips before they
// started, and a share of each on the payslip they joined in — so the expected plain pay the rough
// premium is taken from scales both by the joining factor (`_expectedNonPremiumYtd`). Counted whole,
// the London Allowance and pension of payslips nobody was paid read as plain pay, and moved the
// premium by pounds. Nothing else in the lane failed when that factor was dropped.
describe('the rough Year to Date premium pro-rates a joiner\'s plain pay', () => {
    beforeEach(reset);

    test('a payslip before the start counts none of it, the joining payslip its share', (t) => {
        const { carrier } = award(TY26);
        const covered = getPeriods().filter((/** @type {any} */ p) => p.num >= 48 + TY26.first && p.num < carrier.num);
        assert.ok(covered.length >= 3, 'precondition: payslips before the start, the joining one and a whole one');
        const [before, joining] = covered;
        const factorOf = (/** @type {any} */ p) => (p.num === before.num ? 0 : p.num === joining.num ? 0.5 : 1);
        _proRate = factorOf;
        // Taxable Pay as a joiner's payslips paid it: London Allowance and pension by the factor, and
        // £500 of premium pay on top. (Basic is the mocked contract's; getEffectiveContr carries the
        // factor in the app.)
        const plain = covered.reduce((/** @type {number} */ s, /** @type {any} */ p) => s
            + 140 * getRateForPeriod(p, _grade, TY26.label, _settledRate(TY26))
            + (getLondonAllowanceForPeriod(p, TY26) - 147.36) * factorOf(p), 0);
        runYtd(t, carrier.num, String(carrier.num - 1), plain + 500);
        assert.equal(blockEl('amount').textContent, `£${(500 * HPP_FRACTION).toFixed(2)}`,
            'the joiner’s London Allowance or pension was counted for payslips they were not paid');
    });
});

describe('with the Year to Date figures detached, only PAID payslips count (paycalc-2-12)', () => {
    beforeEach(reset);

    test('the payslip still being earned is not treated as covered', (t) => {
        // 10 Nov 2026: the 20 Nov payslip is still being earned. The stored '0' is the member choosing
        // "Choose a payslip"; the cap then falls to the last PAID payslip, not today's period.
        const last = [...getPeriods()].reverse().find((/** @type {any} */ p) => p.payday <= new Date(2026, 10, 10, 10));
        let taxable = lump(TY26).total;
        for (const p of getPeriods()) if (p.num >= 48 + TY26.first && p.num <= last.num) taxable += plainPay(TY26, p);
        runYtd(t, 58, '0', taxable);
        assert.doesNotMatch(blockEl('basis').textContent, /looks lower/,
            'counting the unpaid payslip’s basic made a correct figure read as too low');
        assert.equal(blockEl('amount').textContent, '£0.00');
    });
});

// A SAVED AMOUNT-SOURCE CHOICE OF THE WRONG SHAPE (paycalc-2-7, paycalc-2-10)
// Only this app writes the blob, always an object — so anything else came in through a backup made
// elsewhere, which the import ladder lets through as a string. restoreHppState runs during start-up.

describe('restoring an unreadable choice never throws — start-up runs through it (paycalc-2-7)', () => {
    beforeEach(reset);

    test('JSON that is not an object, and text that is not JSON, both read as "no choice" → hours', () => {
        for (const raw of ['null', '5', '"x"', '[]', 'true', '{broken']) {
            _resetDom();
            _els.hppModeExact.checked = true;                 // whatever the page last showed
            _els.hppExactAmt.value = '999';
            _ls.set(hppModeKey(TY26), raw);
            assert.doesNotThrow(() => restoreHppState(TY26), `stored ${raw}`);
            assert.equal(_els.hppModeHours.checked, true, `stored ${raw}: falls back to hours`);
            assert.equal(_els.hppExactAmt.value, '', `stored ${raw}: no figure is carried over`);
            assert.equal(readHppState(TY26).damaged, true, `stored ${raw}: reported as damaged, not as absent`);
        }
        _ls.delete(hppModeKey(TY26));
        assert.deepEqual(readHppState(TY26), { mode: null, exact: '', damaged: false }, 'nothing stored is not damage');
    });

    test('an object whose figure is not text never writes "[object Object]" into the box', () => {
        _ls.set(hppModeKey(TY26), JSON.stringify({ mode: 'exact', exact: { a: 1 } }));
        restoreHppState(TY26);
        assert.equal(_els.hppModeExact.checked, true);
        assert.equal(_els.hppExactAmt.value, '');
    });
});

describe('an unreadable choice never silently replaces the member\'s own figure (paycalc-2-10)', () => {
    beforeEach(reset);

    test('the stored figure is kept and the card says why it shows the hours estimate — until they choose', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 10, 10) });
        _viewPNum = 58;
        _ls.set(hppEstKey(TY26), '1500.00');                  // the member's own "Enter the figure yourself"
        saveHours(56, { otH: 10, otM: 0 });                   // and some hours, so the hours estimate differs
        _ls.set(hppModeKey(TY26), '{"mode":"exact","exact":"15');   // the choice is damaged
        restoreHppState(TY26);
        calcHPP();
        assert.equal(_ls.get(hppEstKey(TY26)), '1500.00', 'the member’s figure was replaced by an estimate nobody chose');
        assert.match(blockEl('basis').textContent, /saved choice of where this figure comes from couldn’t be read/);
        assert.match(blockEl('basis').textContent, /£1,500\.00 stays in use until you choose an option below/);

        saveHppState(TY26, 'next');                           // the member picks an option (hours is ticked)
        calcHPP();
        // Once chosen, the card works normally again: the hours' own figure, not merely "not £1,500".
        assert.equal(_ls.get(hppEstKey(TY26)), (_varPayForPeriod(P(56), { otH: 10, otM: 0 }, _settledRate(TY26)) * HPP_FRACTION).toFixed(2));
        assert.doesNotMatch(blockEl('basis').textContent, /couldn’t be read/);
    });

    // A READ STORAGE REFUSED (paycalc-unread.js) answered "no saved choice", so the card ran in hours mode
    // and stored that estimate over the figure the member typed.
    test('a choice storage would not read is unreadable too: the member\'s figure is kept, and said', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 10, 10) });
        _viewPNum = 58;
        _ls.set(hppEstKey(TY26), '1500.00');
        saveHours(56, { otH: 10, otM: 0 });
        _ls.set(hppModeKey(TY26), JSON.stringify({ mode: 'exact', exact: '1500' }));
        _fail.add(hppModeKey(TY26));
        assert.deepEqual(readHppState(TY26), { mode: null, exact: '', damaged: true });
        restoreHppState(TY26);
        calcHPP();
        assert.equal(_ls.get(hppEstKey(TY26)), '1500.00', 'the member’s figure was replaced by an estimate nobody chose');
        assert.match(blockEl('basis').textContent, /saved choice of where this figure comes from couldn’t be read/);
    });
});

describe('knownYtdLumps — the award lump only once its payslip is covered', () => {
    const base = { covered: [{ num: 54 }, { num: 55 }], readSaved: () => ({ data: null }), rateFor: () => 20,
        hppCarrier: null, priorHppAmount: 0 };
    test('covered → its non-premium share comes out; not covered → nothing', () => {
        assertPounds(knownYtdLumps({ ...base, awardCarrier: { num: 55 }, awardNonPremium: 476.18 }), 476.18, 'covered');
        assertPounds(knownYtdLumps({ ...base, awardCarrier: { num: 56 }, awardNonPremium: 476.18 }), 0, 'not yet covered');
        assertPounds(knownYtdLumps({ ...base, awardCarrier: { num: 55 }, awardNonPremium: -3 }), 0, 'never negative');
    });
});

// THE JANUARY NOTICE (hpp_2526, run 5; owner, 24 Dec 2026)
// The Pay page's notice sends a member back to the 2025/26 premium, to make an estimate or to adjust one.
// Three things here, each against the REAL payslip grid this file loads: whose the premium is
// (`premiumStillToEstimate`), what the card says about the one lump the 2025/26 figure cannot take
// out, and that the notice's own dates and link are the grid's. Its wiring is paycalc-notice-order.test.mjs;
// the browser half is e2e/paycalc-notices.spec.js ("premium notice").

const { readFileSync } = await import('node:fs');
const { hppTaxYearForPayslip, periodsInTaxYear, januaryPayslipInTaxYear } = await import('../paycalc-hpp-schedule.js');   // hppPayslipForTaxYear: above
const { fdLong: _fdLong, fdShort: _fdShort } = await import('../paycalc-format.js');
// Read for its words and dates, never opened: overlay.js listens on `window` as it loads, which this file has none of.
mock.module('../overlay.js', { namedExports: { openNoticeIfClear: () => false, createLightbox: () => ({}), followLinkOutOf: () => false } });
const { PREMIUM_NOTICE } = await import('../paycalc-notice.js');

describe('premiumStillToEstimate — the reader the January notice is for', () => {
    beforeEach(reset);

    test('nothing stored: open — the member the notice exists for', () => {
        assert.equal(premiumStillToEstimate(TY25), 'open');
    });

    test('no payslip in the year — every pay period closed before they started — is none', () => {
        _proRate = 0;
        assert.equal(premiumStillToEstimate(TY25), 'none');
    });

    test('a joiner part-way through the year IS a reader: their last payslip of it is what counts', () => {
        // Started for the 13 Feb 2026 payslip: the year's first eleven payslips predate them, its last
        // two do not. Asking the FIRST payslip would turn away somebody a premium is due to.
        const last = /** @type {any} */ (periodsInTaxYear(TY25, getPeriods()).at(-1));
        _proRate = (/** @type {any} */ p) => (p.num >= 48 ? 1 : 0);
        assert.equal(premiumStillToEstimate(TY25), 'open');
        // …and one who started after the year's last pay period closed is not.
        _proRate = (/** @type {any} */ p) => (p.num > last.num ? 1 : 0);
        assert.equal(premiumStillToEstimate(TY25), 'none');
    });

    test('a premium already estimated or confirmed is still theirs: the notice and the card go on showing it', () => {
        _ls.set(hppModeKey(TY25), JSON.stringify({ mode: 'exact', exact: '320' }));
        _ls.set(hppEstKey(TY25), '320.00');
        _ls.set(hppActualKey(TY25), '0.00');
        assert.equal(premiumStillToEstimate(TY25), 'open');
    });
});

describe('figures typed before the year\'s first payslip give no rough premium (YTD_SRC_EARLY)', () => {
    beforeEach(reset);
    const SAYS = 'Your 2026/27 Year to Date figures were entered before your first 2026/27 payslip, so they can’t be used for this. '
        + 'In the Year to Date Figures card on a 2026/27 payslip, choose which payslip they came from, or copy in the figures from your latest payslip.';

    test('last year\'s totals typed in March are not priced as this year\'s premium pay', (t) => {
        // Typed in March 2026 from the 13 Mar 2026 payslip while viewing 10 Apr 2026: all of 2025/26,
        // stored under 2026/27 as 'early'. Read as "no source" they were capped at the last paid payslip
        // and about £1.1k of premium was stored and offered on the January payslip.
        _ls.set(hppEstKey(TY26), '1100.00');                 // a figure the old reading left behind
        runYtd(t, 58, 'early', 40000);
        assert.equal(blockEl('amount').textContent, 'Not estimated yet');
        assert.equal(blockEl('basis').textContent, SAYS);
        assert.equal(blockEl('ytdAmt').textContent, '', 'the option beside the radio offers no figure either');
        assert.equal(_ls.has(hppEstKey(TY26)), false, 'nothing is stored for the January payslip, and the old figure goes');
    });

    test('the same figures from no recorded payslip, or a detached \'0\', are still estimated', (t) => {
        // The documented behaviour, unchanged: no source caps at the last paid payslip.
        runYtd(t, 58, '0', 40000);
        assert.match(blockEl('basis').textContent, /^Rough estimate from your Year to Date pay up to your /);
        assert.match(blockEl('ytdAmt').textContent, /^≈ £/);
    });
});

describe('the rough 2025/26 premium names last January\'s premium, which no record holds', () => {
    beforeEach(reset);
    const SAYS = 'This is too high if your 16 January 2026 payslip had a Holiday Pay Premium: by about £8 for every £100 of it. '
        + 'Type it in the box below and it’s taken out.';
    const JAN16 = getPeriods().find((/** @type {any} */ p) => p.payday.getFullYear() === 2026 && p.payday.getMonth() === 0 && p.payday.getDate() === 16);
    const KEY24 = hppActualKey(/** @type {any} */ ({ label: '2024/25' }));
    const field = () => _els.hppBeforeField;
    const box = () => _els.hppBeforeIn;
    /** The member's 2025/26 Taxable Pay with no premium pay in it but `p` of last year's premium. @param {number} p */
    const holding = (p) => {
        let taxable = lump(TY25).total + p;
        for (const q of getPeriods()) if (q.num >= 48 + TY25.first && q.num <= 49) taxable += plainPay(TY25, q);
        return taxable;
    };

    test('typed in the box, it comes out first — kept under 2024/25, a year the table does not hold', (t) => {
        _ls.set(KEY24, '600.00');
        runYtd(t, 49, '49', holding(600) + 1300);
        assert.equal(blockEl('amount').textContent, `£${(1300 * HPP_FRACTION).toFixed(2)}`, 'only this year’s own premium pay earns');
        assert.ok(blockEl('basis').textContent.includes('The £600.00 premium on your 16 January 2026 payslip is taken out first.'), blockEl('basis').textContent);
        assert.doesNotMatch(blockEl('basis').textContent, /too high/);
        assert.equal(field().hidden, false, 'the box stays, holding what was typed');
        assert.equal(box().value, '600.00');
    });

    test('a typed 0 — no such line on that payslip — is an answer: nothing comes out and nothing is said', (t) => {
        _ls.set(KEY24, '0.00');
        runYtd(t, 49, '49', holding(0) + 1300);
        assert.equal(blockEl('amount').textContent, `£${(1300 * HPP_FRACTION).toFixed(2)}`);
        assert.doesNotMatch(blockEl('basis').textContent, /too high|taken out first/);
        assert.equal(box().value, '0.00');
    });

    test('locked while anything on the page is unread, as every box here is: its blank may be its own failed read', (t) => {
        runYtd(t, 49, '49', holding(600) + 1300);
        assert.equal(box().disabled, false);
        calcHPP({ hold: true });
        assert.equal(box().disabled, true);
    });

    test('a member who had put it in "Any other payslip adjustment" is told to leave the box blank — it comes out once', (t) => {
        const hint = () => _els.hppBeforeHint.innerHTML;
        runYtd(t, 49, '49', holding(600));
        assert.doesNotMatch(hint(), /leave this blank/, 'nobody else is told of it');
        _resetDom(); t.mock.timers.reset();
        saveHours(JAN16.num, { otherAdj: 600 });
        runYtd(t, 49, '49', holding(600));
        assert.match(hint(), /leave this blank: it’s taken out already/);
        // An adjustment may be something else (a £20 expense took the caution away), so the tile still says it, for both readings.
        assert.match(blockEl('basis').textContent, /too high if.*Unless it’s the adjustment you added there, type it in the box below/);
        _ls.set(KEY24, '600.00'); calcHPP();
        assert.match(hint(), /Remove it there, or it’s taken out twice/, 'typed as well: £115 came out twice (24-hour check, 23 Dec 2026)');
        _ls.delete(KEY24); _ls.set(hppEstKey({ label: '2024/25' }), '600.00'); calcHPP();
        assert.match(hint(), /Remove it there, or it’s taken out twice/, 'an estimate comes out too, so blank is not enough');
    });

    test('no figure, no question: with no Taxable Pay there is nothing to take it out of', (t) => {
        runYtd(t, 49, '49', 0);
        assert.equal(field().hidden, true);
    });

    test('the box is offered only where the figure holds that payslip', (t) => {
        runYtd(t, 49, '46', 40000);
        assert.equal(field().hidden, true, 'figures from 19 Dec 2025 hold no January premium');
        _resetDom(); t.mock.timers.reset();
        _ls.set(KEY24, '600.00');
        runYtd(t, 49, '46', 40000);
        assert.doesNotMatch(blockEl('basis').textContent, /taken out first/, 'and one typed is not taken out of a figure it is not in');
    });

    test('covered by the figure, it is counted in, never guessed out — and said', (t) => {
        // A member with no premium pay at all but £600 of last year's premium on the 16 Jan 2026 payslip,
        // as a Taxable Pay figure holds it. Nothing on record says £600, so 7.69% of it stays in.
        const P = 600;
        let taxable = lump(TY25).total + P;
        for (const p of getPeriods()) if (p.num >= 48 + TY25.first && p.num <= 49) taxable += plainPay(TY25, p);
        runYtd(t, 49, '49', taxable);
        assert.equal(blockEl('amount').textContent, `£${(P * HPP_FRACTION).toFixed(2)}`, 'nothing taken out for it');
        assert.ok(blockEl('basis').textContent.includes(SAYS), blockEl('basis').textContent);
    });

    test('a figure copied before that payslip says nothing of it', (t) => {
        runYtd(t, 49, '46', 40000);                           // 19 Dec 2025: January is not in it yet
        assert.doesNotMatch(blockEl('basis').textContent, /too high/);
    });

    test('a member who started after that payslip says nothing of it', (t) => {
        _proRate = (/** @type {any} */ p) => (p.num >= 48 ? 1 : 0);   // from the 13 Feb 2026 payslip
        // A figure well above the expected pay, so the card reaches the estimate it would name the
        // premium in. At £12,000 it refused ("below") first, and this passed whatever the rule said:
        // mutation testing found it — the 16 Jan 2026 payslip was never theirs to name.
        runYtd(t, 49, '49', 200000);
        assert.match(blockEl('basis').textContent, /^Rough estimate from your Year to Date pay up to your /, 'premise: the estimate is drawn, not refused');
        assert.doesNotMatch(blockEl('basis').textContent, /too high/);
        assert.equal(field().hidden, true, 'and is never asked for it');
        // Nor one who joined during the year's first payslip: 2024/25's premium was for work they had not started.
        _resetDom(); t.mock.timers.reset();
        _proRate = (/** @type {any} */ p) => (p.num === 37 ? 0.5 : p.num > 37 ? 1 : 0);
        runYtd(t, 49, '49', 200000);
        assert.equal(field().hidden, true);
    });

    test('2026/27\'s January premium IS on record: it comes out, and nothing is said', (t) => {
        // The 2025/26 premium the member worked out — typed, so it stays (call 11 moves only a stored estimate
        // that its own year's payslips no longer give: with no 2025/26 hours here, an untyped one would go).
        _ls.set(hppModeKey(TY25), JSON.stringify({ mode: 'exact', exact: '300' }));
        _ls.set(hppEstKey(TY25), '300.00');
        runYtd(t, 61, '60', 45000);                           // covering the 15 Jan 2027 payslip
        assert.match(blockEl('basis').textContent, /^Rough estimate/, 'premise: the estimate is drawn');
        assert.doesNotMatch(blockEl('basis').textContent, /too high/);
        // …and it did come out: with £0 recorded for that payslip the same pay earns £300's worth more.
        const amount = () => Number(blockEl('amount').textContent.replace(/[£,]/g, ''));
        const taken = amount();
        _ls.set(hppModeKey(TY25), JSON.stringify({ mode: 'exact', exact: '0' })); _ls.set(hppActualKey(TY25), '0.00');
        _resetDom(); t.mock.timers.reset();
        runYtd(t, 61, '60', 45000);
        assert.ok(Math.abs(amount() - taken - 300 * HPP_FRACTION) < 0.011, 'last year’s premium was priced as this year’s premium pay');
    });

    test('2026/27\'s January premium with NO 2025/26 figure stored is said — never read as £0', (t) => {
        // The year is on record, so before this the premium on the 15 Jan 2027 payslip was taken out
        // as £0 — nothing came out, and nothing was said: the figure ran high with no word of it.
        runYtd(t, 61, '60', 45000);
        assert.ok(blockEl('basis').textContent.includes('This is too high if your 15 January 2027 payslip had a Holiday Pay '
            + 'Premium: by about £8 for every £100 of it. Type it under “When your payslip arrives” and it’s taken out.'), blockEl('basis').textContent);
        assert.equal(field().hidden, true, 'the block for the year after has no box of its own');
        // A member not employed in 2025/26 had none to record, so there is nothing to say.
        _proRate = (/** @type {any} */ p) => (p.num - 48 >= TY26.first ? 1 : 0);
        _resetDom(); t.mock.timers.reset();
        runYtd(t, 61, '60', 45000);
        assert.doesNotMatch(blockEl('basis').textContent, /too high/);
    });

    // Never "may be low" alone: figures from a LATER payslip read against this one make it high.
    test('the rough line says what it covers — and, for a year that has ended, which payslip it read the figures as and how to change it', (t) => {
        runYtd(t, 49, '46', 40000);                           // 19 Dec 2025's figures, viewed on 10 Nov 2026
        assert.match(blockEl('basis').textContent, /^Rough estimate from your Year to Date pay up to your 19 December 2025 payslip:/);
        assert.ok(blockEl('basis').textContent.includes('It reads your figures as coming from that payslip, so it covers 2025/26 only up to there. '
            + 'If they are from a later payslip, choose it under “From which payslip?” in the Year to Date card — the Year to '
            + 'Date pay on your 13 March 2026 payslip covers the whole year.'), blockEl('basis').textContent);
        assert.doesNotMatch(blockEl('basis').textContent, /may be low/);
        _resetDom(); t.mock.timers.reset();
        runYtd(t, 49, '49', 40000);                           // the year's LAST payslip: the whole year
        assert.doesNotMatch(blockEl('basis').textContent, /only up to there/);
        _resetDom(); t.mock.timers.reset();
        runYtd(t, 58, '57', 40000);                           // 2026/27, still under way: part of it is all there is
        assert.doesNotMatch(blockEl('basis').textContent, /may be low/);
    });
});

describe('the January notice\'s dates and link are the payslip grid\'s own', () => {
    const CARD = PREMIUM_NOTICE.words.join('\n');
    const RECORD = `${PREMIUM_NOTICE.record.title}\n${PREMIUM_NOTICE.record.body}`;
    const last = /** @type {any} */ (periodsInTaxYear(TY25, getPeriods()).at(-1));
    const carrier = /** @type {any} */ (hppPayslipForTaxYear(TY25, getPeriods()));

    test('the year it names is the one the January 2027 payslip pays', () => {
        assert.deepEqual([...new Set(CARD.match(/\b\d{4}\/\d{2}\b/g))], [TY25.label], 'the card names one tax year');
        assert.ok(RECORD.includes(`the ${TY25.label} Holiday Pay Premium`), 'and App Notices');
        // …and the year it opens for, which only its source states: the one tax year held there by a name.
        const named = [...readFileSync(new URL('./paycalc-notice.js', REPO_ROOT_URL), 'utf8').matchAll(/\bconst\s+[\w$]+\s*=\s*['"](\d{4}\/\d{2})['"]/g)].map(m => m[1]);
        assert.deepEqual(named, [TY25.label], 'the year it opens for');
        assert.equal(hppTaxYearForPayslip(carrier, getPeriods(), PERIOD_CONFIG.TAX_YEARS), TY25);
        assert.equal(carrier.payday.getFullYear(), 2027);
    });

    test('the two payslips it names are the grid\'s: the last of 2025/26, and the one inside it that paid the premium before', () => {
        // Words, not spacing: the dates are held together with &nbsp; (and \u00a0 in App Notices).
        const words = (/** @type {string} */ s) => s.replace(/&nbsp;|\u00a0/g, ' ');
        const inside = /** @type {any} */ (januaryPayslipInTaxYear(TY25, getPeriods()));
        assert.equal(_fdLong(last.payday), '13 March 2026', 'premise: the grid’s last 2025/26 payday');
        assert.equal(_fdLong(inside.payday), '16 January 2026', 'premise: the January payday inside 2025/26');
        for (const [day, why] of [[_fdLong(inside.payday), 'whose premium comes out'], [_fdLong(carrier.payday), 'which carries the 2025/26 premium']]) {
            assert.ok(words(CARD).includes(day), `the card names ${day}, ${why}`);
            assert.ok(words(RECORD).includes(day), `and so does App Notices: ${day}`);
        }
        // The one a first estimate starts from is App Notices' to name: the card's button lands on the box that asks for it.
        assert.ok(words(RECORD).includes(`Taxable Pay from your ${_fdLong(last.payday)} payslip`));
    });

    test('on every payslip in its window the card leads with the year it is about, so its button opens the right one', () => {
        for (const p of getPeriods().filter((/** @type {any} */ x) => x.payday >= last.payday && x.payday <= carrier.payday)) {
            assert.equal(hppLeadTaxYear(p, getPeriods(), PERIOD_CONFIG.TAX_YEARS)?.label, TY25.label, _fdLong(p.payday));
        }
    });

    // It once ended the day before; the owner extended it a week past the cut-off, so its last week runs
    // beside the box that takes the real figure — chosen, and pinned here so a later date is chosen too.
    test('it ends a week after that January payslip can be in hand (owner decision)', (t) => {
        const lastDay = new Date(carrier.cutoff);
        lastDay.setDate(lastDay.getDate() + 6);
        // The last day is never shown: it is read by `dayHasPassed`, whose parser takes the notice system's
        // "8 Jan 2027" form — so it is checked in that form, not in the full one the copy uses.
        assert.equal(PREMIUM_NOTICE.lastDay, `${_fdShort(lastDay)} ${lastDay.getFullYear()}`,
            'the last day is six days after the January payslip’s cut-off');
        // Asked of the app's own rule (`payslipMayBeInHand`, from the cut-off — noon, the grid's anchor hour): not in
        // hand the day before the cut-off, in hand from the cut-off on the 9th — so the overlap is 9 to 15 January.
        t.mock.timers.enable({ apis: ['Date'], now: new Date(2027, 0, 8, 23, 59, 59) });
        assert.equal(_realPeriods.payslipMayBeInHand(carrier), false, 'the eve of the cut-off');
        t.mock.timers.setTime(carrier.cutoff.getTime());
        assert.equal(_realPeriods.payslipMayBeInHand(carrier), true, 'the cut-off, on the 9th');
        assert.equal(carrier.cutoff.getDate(), 9);
    });
});

// WHILE ANYTHING IS UNREAD, THE CARD STORES NOTHING (paycalc-unread.js rule 4)
// calculate() still runs calcHPP while the payslip on screen is withheld, so the card keeps showing what
// it can — but it is told to HOLD, and the write gate (paycalc-store.js) refuses its stores and deletes.
// In "From Year to Date pay" the Taxable Pay box is blank and locked because its read failed, and the
// card read that blank as £0 and deleted the stored premium. Each test runs the REAL gate, as the page
// sets it (`setUnread`), so a writer here that went around it would store.

/** Run `fn` with the page unread, as paycalc-app.js says it is, and the gate open again after. @param {() => void} fn */
const whileUnread = (fn) => { setUnread('entries'); try { fn(); } finally { setUnread(null); } };
/** 10 Nov 2026 on payslip 58, with £150.00 stored for 2026/27 under the source `mode`. @param {any} t @param {string} mode */
function held26(t, mode) {
    t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 10, 10) });
    _viewPNum = 58;
    _ls.set(hppEstKey(TY26), '150.00');
    _ls.set(hppModeKey(TY26), JSON.stringify({ mode, exact: '' }));
}

describe('a calculation held by an unread read stores and deletes no premium', () => {
    beforeEach(() => { reset(); setUnread(null); });

    test('From Year to Date pay with the figures unread: the stored premium is kept, and the card says why', (t) => {
        held26(t, 'ytd');                                     // the box is blank: its read failed
        whileUnread(() => calcHPP({ hold: true, ytdRead: false }));
        assert.equal(_ls.get(hppEstKey(TY26)), '150.00', 'deleted because an unread box read as £0');
        assert.equal(blockEl('amount').textContent, 'Not estimated yet');
        assert.equal(blockEl('basis').textContent, 'No estimate until your 2026/27 Year to Date figures have loaded.', 'a named year, never "this tax year’s" (C10)');
    });

    // The page says the figures are unread; a read of the same keys a moment later may work. The card still prices
    // nothing from them until the page has them — in the case above storage is blank, so £0 came out either way and
    // the line that says so could go (test audit, 22 Dec 2026).
    test('figures the page could not read are not priced from storage behind its back', (t) => {
        held26(t, 'ytd');
        _ls.set(ytdSrcKey(TY26), '57');
        _ls.set(ytdPayKey(TY26), '40000.00');
        whileUnread(() => calcHPP({ hold: true, ytdRead: false }));
        assert.equal(blockEl('amount').textContent, 'Not estimated yet', 'a premium was shown from figures the page has not loaded');
        assert.equal(blockEl('basis').textContent, 'No estimate until your 2026/27 Year to Date figures have loaded.');
        calcHPP();
        assert.match(blockEl('amount').textContent, /^£\d/, 'premise: read, the same figures give an estimate');
    });

    test('held with the figures read: a blank Taxable Pay box deletes nothing either', (t) => {
        held26(t, 'ytd');
        whileUnread(() => calcHPP({ hold: true }));
        assert.equal(_ls.get(hppEstKey(TY26)), '150.00');
        calcHPP();                                            // not held: as it always did
        assert.equal(_ls.has(hppEstKey(TY26)), false);
    });

    test('Enter the figure yourself, held: the figure typed is not stored until a read has worked', (t) => {
        held26(t, 'exact');
        _ls.set(hppModeKey(TY26), JSON.stringify({ mode: 'exact', exact: '400' }));   // typed; it was left empty here, so nothing typed was tested
        whileUnread(() => calcHPP({ hold: true }));
        assert.equal(_ls.get(hppEstKey(TY26)), '150.00');
        calcHPP();
        assert.equal(_ls.get(hppEstKey(TY26)), '400.00', 'premise: not held, the typed figure is stored');
    });

    test('From my payslips, held: the estimate is shown and not stored', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 10, 10) });
        _viewPNum = 58;
        saveHours(56, { otH: 10, otM: 0 });
        restoreHppState(TY26);                                // nothing stored: "from my payslips", a choice that reads
        whileUnread(() => calcHPP({ hold: true }));
        assert.match(blockEl('amount').textContent, /^£\d/, 'the card still shows what it can');
        assert.equal(_ls.has(hppEstKey(TY26)), false, 'stored while something on screen was unread');
        calcHPP();
        assert.equal(_ls.has(hppEstKey(TY26)), true);
    });

    test('the lead year, held: no estimate stored for it, and the confirm box is locked', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(JAN.payday.getTime() + 24 * HOUR) });
        _viewPNum = JAN.num;
        saveHours(45, { otH: 20, otM: 0 });                   // 2025/26 hours: an estimate it would store
        whileUnread(() => calcHPP({ hold: true }));
        assert.equal(_ls.has(hppEstKey(TY25)), false, 'stored over a figure that may be the unread one');
        assert.equal(_els.priorHppActualInput.disabled, true, 'its blank may be its own failed read');
        calcHPP();
        assert.equal(_ls.has(hppEstKey(TY25)), true);
        assert.equal(_els.priorHppActualInput.disabled, false);
    });

    test('the lead year, held: a figure stored beside an empty "Enter the figure yourself" is not deleted', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(JAN.payday.getTime() + 24 * HOUR) });
        _viewPNum = JAN.num;
        _ls.set(hppEstKey(TY25), '900.00');
        _ls.set(hppModeKey(TY25), JSON.stringify({ mode: 'exact', exact: '' }));
        whileUnread(() => calcHPP({ hold: true }));
        assert.equal(_ls.get(hppEstKey(TY25)), '900.00');
        calcHPP();
        assert.equal(_ls.has(hppEstKey(TY25)), false, 'not held: as it always did');
    });

    test('the premium a January payslip carries is read CHECKED: any of its three reads refused is unread', () => {
        _ls.set(hppActualKey(TY25), '1843.01'); _ls.set(hppEstKey(TY25), '1700.00'); _ls.set(hppIncKey(TY25), '1');
        assert.deepEqual(readPayslipHpp(JAN), { ok: true, ty: TY25, amount: 1843.01, isEstimate: false, hasActual: true, included: true });
        for (const key of [hppActualKey(TY25), hppEstKey(TY25), hppIncKey(TY25)]) {
            _fail.clear(); _fail.add(key);
            assert.equal(readPayslipHpp(JAN).ok, false, key);
        }
        _fail.clear();
        assert.deepEqual(readPayslipHpp(P(58)), { ok: true, ty: null, amount: 0, isEstimate: false, hasActual: false, included: false },
            'a payslip carrying no premium reads nothing');
    });
});

// THE LINE-BY-LINE CHECK
// Each case is a guard the audit mutated with every paycalc suite staying green; each names the
// mutation it kills.

const { estimateToStore, _hoursEstimate } = await import('../paycalc-hpp-reads.js');
const { writePayslipActuals } = await import('../paycalc-migrations.js');
const NOV10 = new Date(2026, 10, 10, 10);

// "ANY OTHER PAYSLIP ADJUSTMENT" IS NOT PREMIUM PAY (O1, owner decision). It is added to pay and taxed,
// so it is inside Taxable Pay; the hours route never counts it, and the card says "expenses and bonuses are
// not included". A positive one comes out of the rough route; a negative one stays in.
describe('the rough Year to Date premium takes a positive "Any other payslip adjustment" out (O1)', () => {
    beforeEach(reset);

    test('the card: £500 of adjustment with no premium pay is £0.00, never 7.69% of it (it read £38.46)', (t) => {
        const { carrier } = award(TY26);
        const covered = getPeriods().filter((/** @type {any} */ p) => p.num >= 48 + TY26.first && p.num < carrier.num);
        saveHours(covered[1].num, { otherAdj: 500 });
        const taxable = covered.reduce((/** @type {number} */ s, /** @type {any} */ p) => s + plainPay(TY26, p), 0) + 500;
        runYtd(t, carrier.num, String(carrier.num - 1), taxable);
        assert.equal(blockEl('amount').textContent, '£0.00', 'the adjustment was priced as premium pay');
        assert.equal(_ls.has(hppEstKey(TY26)), false);
    });
});

// THE FLOATING-POINT TOLERANCE ON "LOOKS LOWER" (M36). A Taxable Pay figure is typed to the penny; the
// expected plain pay it is set against need not be (a joining payslip's London and pension are a share).
// A figure a fraction of a penny under it is the same pay, not a refusal.
describe('a Taxable Pay figure a fraction of a penny under the expected pay is not "lower" (M36)', () => {
    beforeEach(reset);

    test('it reads £0.00, never "looks lower"', (t) => {
        const { carrier } = award(TY26);
        const covered = getPeriods().filter((/** @type {any} */ p) => p.num >= 48 + TY26.first && p.num < carrier.num);
        const third = covered[1].num;
        _proRate = (/** @type {any} */ p) => (p.num === third ? 1 / 3 : 1);
        const plain = covered.reduce((/** @type {number} */ s, /** @type {any} */ p) => s
            + 140 * getRateForPeriod(p, _grade, TY26.label, _settledRate(TY26))
            + (getLondonAllowanceForPeriod(p, TY26) - 147.36) * (p.num === third ? 1 / 3 : 1), 0);
        const typed = Math.floor(plain * 100) / 100;
        assert.ok(plain - typed > 0.0005 && plain - typed < 0.005, `premise: the typed figure is a fraction of a penny under (£${plain})`);
        runYtd(t, carrier.num, String(carrier.num - 1), typed);
        assert.doesNotMatch(blockEl('basis').textContent, /looks lower/);
        assert.equal(blockEl('amount').textContent, '£0.00');
        t.mock.timers.reset();
        runYtd(t, carrier.num, String(carrier.num - 1), typed - 0.01);
        assert.match(blockEl('basis').textContent, /looks lower/, 'a whole penny under is lower: the tolerance is for the fraction alone');
    });
});

// A YEAR WITH NO PAID PAYSLIP YET (M37): reachable once next year is in TAX_YEARS ahead of April.
describe('the rough route refuses a year with no paid payslip, rather than price all of Taxable Pay', () => {
    beforeEach(reset);

    test('no figure, nothing stored, and the card says why', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 2, 1, 10) });   // 1 Mar 2026: 2026/27 not yet paid
        _viewPNum = 48 + TY26.first;
        _ls.set(hppEstKey(TY26), '42.00');
        _ls.set(ytdPayKey(TY26), '5000.00');
        _ls.set(hppModeKey(TY26), JSON.stringify({ mode: 'ytd', exact: '' }));
        calcHPP();
        assert.equal(blockEl('amount').textContent, 'Not estimated yet');
        assert.match(blockEl('basis').textContent, /No 2026\/27 payslips have been paid yet/);
        assert.equal(_ls.has(hppEstKey(TY26)), false);
    });
});

// AN UNREADABLE PAYSLIP UNDER-STATES THE HOURS ESTIMATE (M33, M41): the figure is shown with a warning,
// and the stored one — what the January take-home adds — is neither overwritten nor deleted.
describe('this year\'s hours estimate with a payslip it could not read keeps the stored figure, and says so', () => {
    beforeEach(reset);

    test('stored figure kept; "may be too low" on the card', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: NOV10 });
        _viewPNum = 58;
        _ls.set(hppEstKey(TY26), '999.00');
        saveHours(56, { otH: 10, otM: 0 });
        _ls.set(periodKey(55), 'not json{');
        calcHPP();
        assert.match(blockEl('amount').textContent, /^£\d/, 'premise: the readable payslips still estimate');
        assert.equal(_ls.get(hppEstKey(TY26)), '999.00', 'an under-stated estimate replaced the stored figure');
        assert.match(blockEl('basis').innerHTML, /Couldn’t read 1 saved payslip \(\d+ [A-Z][a-z]{2}\), so this may be too low/);
    });
});

// THE SAME FOR THE LEAD YEAR (M43).
describe('the lead year with a payslip it could not read stores nothing', () => {
    beforeEach(reset);

    test('the partial figure is shown with its warning, and never stored', (t) => {
        saveHours(45, { sunH: 10, sunM: 0 });
        _ls.set(periodKey(44), 'not json{');
        paintAt(t, NOV10, 58);
        assert.match(_els.hppAmount.textContent, /^£\d/, 'premise: the readable payslip estimates');
        assert.equal(_ls.has(hppEstKey(TY25)), false, 'an under-stated figure was stored for the January payslip');
        assert.match(_els.hppBasis.innerHTML, /may be too low/);
    });
});

// EMPTYING "ENTER THE FIGURE YOURSELF" (M40): the old figure must not stay stored and reach January.
describe('"Enter the figure yourself" emptied deletes the stored figure', () => {
    beforeEach(reset);

    test('no figure on the card, none stored', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: NOV10 });
        _viewPNum = 58;
        _ls.set(hppEstKey(TY26), '500.00');
        _ls.set(hppModeKey(TY26), JSON.stringify({ mode: 'exact', exact: '' }));
        calcHPP();
        assert.equal(blockEl('amount').textContent, 'Not estimated yet');
        assert.equal(_ls.has(hppEstKey(TY26)), false, 'the emptied figure still reached the January payslip');
    });
});

// A FIGURE STORAGE WOULD NOT READ IS NEVER WRITTEN OVER (test audit, 22 Dec 2026). `hppFigureFor` marks a figure
// `partial` when the year's stored estimate, or the Year to Date figures the rough route reads, could not be read —
// and `keepYearFigure` then leaves storage alone, as it does when the confirmed figure's own read is refused. The
// cases above reach these only with the page HELD, where the write gate refuses the store anyway; a refused read
// of ANOTHER year's key (the lead year, on a payslip of the next) holds nothing, so these three lines are the only
// guard — and each could be deleted with every pay suite green. Not held, on purpose.
describe('a premium figure storage would not read is never written over or deleted', () => {
    beforeEach(reset);

    test('the stored estimate unread: the fresh hours estimate does not replace it', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: NOV10 });
        _viewPNum = 58;
        _ls.set(hppEstKey(TY26), '999.00');
        saveHours(56, { otH: 10, otM: 0 });
        _fail.add(hppEstKey(TY26));
        calcHPP();
        assert.equal(hppFigureFor(TY26).partial, true);
        _fail.clear();
        assert.equal(_ls.get(hppEstKey(TY26)), '999.00', 'a figure nobody could read was written over');
        calcHPP();
        assert.notEqual(_ls.get(hppEstKey(TY26)), '999.00', 'premise: once it reads, the hours estimate is stored');
    });

    test('the rough route with its Taxable Pay unread: the stored premium is not deleted as "£0"', (t) => {
        held26(t, 'ytd');
        _ls.set(ytdPayKey(TY26), '30000.00');
        _fail.add(ytdPayKey(TY26));
        calcHPP();                                            // NOT held: nothing on screen is unread
        _fail.clear();
        assert.equal(_ls.get(hppEstKey(TY26)), '150.00', 'deleted because an unread figure read as £0');
    });

    // Last January's premium comes OUT of the Taxable Pay. Unread, it comes out as £0, and the figure is too high.
    for (const [kind, keyOf] of /** @type {const} */ ([['confirmed', hppActualKey], ['estimated', hppEstKey]])) test(`the ${kind} premium inside the Taxable Pay unread: the higher figure without it is never stored`, (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: NOV10 });
        _viewPNum = 58;
        const inside = keyOf({ label: '2024/25' });
        _ls.set(ytdPayKey(TY25), '60000.00'); _ls.set(ytdSrcKey(TY25), '49'); _ls.set(inside, '900.00');
        calcHPP();
        const right = _ls.get(hppEstKey(TY25));
        _fail.add(inside);
        calcHPP();
        _fail.clear();
        assert.equal(_ls.get(hppEstKey(TY25)), right, 'stored without last January’s premium taken out');
        _ls.delete(inside);
        calcHPP();
        assert.ok(Number(_ls.get(hppEstKey(TY25))) > Number(right), 'premise: with none on record the figure is higher');
    });

    // A low figure swaps the source to the payslips; one it could not READ is no evidence that it is low.
    test('a Taxable Pay that cannot be read in full is not taken for one that is too low', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: NOV10 });
        const inside = hppActualKey({ label: '2024/25' });
        _ls.set(ytdPayKey(TY25), '3045.22'); _ls.set(ytdSrcKey(TY25), '49'); saveHours(40, { otH: 10 });
        assert.equal(premiumSource(TY25), 'hours', 'premise: read, it is refused for the payslips');
        _fail.add(inside);
        try { assert.equal(premiumSource(TY25), 'ytd'); } finally { _fail.clear(); }
    });

    // With no source chosen, what is on record picks it: refused, it read as "no pay held", and one filled payslip's hours
    // were stored over the whole year's figure (audit, 26 Dec 2026).
    for (const keyOf of [ytdPayKey, ytdSrcKey]) test(`a year on its rough figure keeps it while ${keyOf(TY25).replace(/^.*_ytd/, 'ytd')} will not read`, (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: NOV10 });
        _viewPNum = 58;
        _ls.set(ytdPayKey(TY25), '60000.00'); _ls.set(ytdSrcKey(TY25), '49'); saveHours(40, { otH: 10 });
        assert.equal(premiumSource(TY25), 'ytd', 'premise: nobody chose, and the pay covers more than the hours');
        calcHPP();
        const right = _ls.get(hppEstKey(TY25));
        _fail.add(keyOf(TY25));
        calcHPP();
        _fail.clear();
        assert.equal(_ls.get(hppEstKey(TY25)), right);
    });

    // @guards premium-unread-figure-kept
    test('the confirmed figure unread: no estimate is stored beside it', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: NOV10 });
        _viewPNum = 58;
        saveHours(45, { sunH: 10, sunM: 0 });
        _fail.add(hppActualKey(TY25));
        calcHPP();
        _fail.clear();
        assert.equal(_ls.has(hppEstKey(TY25)), false, 'stored while the year’s confirmed figure could not be read');
        calcHPP();
        assert.equal(_ls.get(hppEstKey(TY25)), '23.93', 'premise: read, the hours estimate is stored');
    });
});

// "NOT ENTERED YET" NAMES PAID PAYSLIPS ONLY (test audit, 22 Dec 2026): a payslip still to come has no hours to
// enter, and the list could take in the whole year with every pay suite green.
describe('the hours estimate names as missing only the payslips already paid', () => {
    beforeEach(reset);

    test('10 Nov 2026: the eight 2026/27 payslips paid by then, and none of the five to come', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: NOV10 });
        const h = _hoursEstimate(TY26, getPeriods());
        assert.equal(h.total, 13, 'premise: a whole year of payslips');
        assert.equal(h.missingPaid.length, 8, '10 Apr, 8 May, 5 Jun, 3 Jul, 31 Jul, 28 Aug, 25 Sep and 23 Oct');
        assert.ok(h.missingPaid.every((/** @type {Date} */ d) => d <= NOV10));
    });
});

// ONE TEST FOR "IS THERE A PREMIUM" (D5): every writer asks `estimateToStore`.
describe('estimateToStore — one rule for what an estimate is stored as (D5)', () => {
    test('a figure that rounds to nothing stores nothing; anything else is stored to the penny', () => {
        assert.equal(estimateToStore(0), null);
        assert.equal(estimateToStore(0.004), null);
        assert.equal(estimateToStore(0.005), '0.01');
        assert.equal(estimateToStore(123.456), '123.46');
    });
});

// THE NEW-STARTER CLAMP (M45): a member who joined in 2026/27 earns no 2025/26 premium, so 2026/27 leads.
describe('a year the member cannot see never leads, and is never estimated', () => {
    beforeEach(reset);

    test('2026/27 leads, with no block after it; nothing is stored for 2025/26', (t) => {
        _visible = (/** @type {any} */ ty) => ty.label === TY26.label;
        saveHours(45, { sunH: 10, sunM: 0 });
        paintAt(t, NOV10, 58);
        assert.equal(_els.hppYearChip.textContent, '26/27');
        assert.match(_els.hppWhen.textContent, /^Your next premium: 2026\/27’s, for your work from April 2026 to March 2027, on your 14 January 2028 payslip\.$/);
        assert.equal(_els.hppNextToggle.hidden, true, 'no year after 2026/27 to show');
        assert.equal(_ls.has(hppEstKey(TY25)), false, 'a year before they joined was estimated and stored');
        assert.equal(_els.hppArrivesWhen.textContent, 'From 8 January 2028, when your 14 January 2028 payslip can be in your hand, type its premium here to see it beside the estimate.');
    });
});

// NO YEAR TO LEAD: the card shows its header and explainer, and nothing is stored or written.
describe('with no year to lead, the card shows no block and stores nothing', () => {
    beforeEach(reset);

    test('every year ruled out', (t) => {
        _visible = () => false;
        paintAt(t, NOV10, 58);
        assert.equal(_els.hppTile.hidden, true);
        assert.equal(_els.priorHppSection.classList.contains('hidden'), true);
        assert.equal(_els.hppNextToggle.hidden, true);
        assert.doesNotThrow(() => commitHppActual(hppBlockYear('lead'), '100'));
        assert.deepEqual([..._ls.keys()].filter(k => /hpp_/.test(k)), []);
    });
});

// THE DEVELOPER'S DEVICE-LOCAL ACTUALS (M32): a payslip priced from its actuals still counts as paid or
// upcoming by its payday, like one priced from hours.
describe('the developer\'s payslip actuals count paid and upcoming payslips by payday', () => {
    beforeEach(reset);
    const iso = (/** @type {Date} */ d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

    test('one paid, one upcoming', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: NOV10 });
        _logged = { name: 'G. Miller' };
        const paid = P(56), upcoming = P(60);
        assert.ok(paid.payday <= NOV10 && upcoming.payday > NOV10, 'premise: one each side of today');
        assert.equal(writePayslipActuals({ [iso(paid.payday)]: { varPay: 100 }, [iso(upcoming.payday)]: { varPay: 50 } }), true);
        const h = _hoursEstimate(TY26, getPeriods());
        assert.equal(h.usingActuals, true, 'premise: the actuals were read');
        assert.equal(h.pCount, 2);
        assert.equal(h.totalVar, 150, 'the actuals are counted and their £ is not');
        assert.equal(h.paidCount, 1, 'an upcoming payslip was counted as paid');
    });

    test('a varPay that is not a number is no actual: never summed as text', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: NOV10 });
        _logged = { name: 'G. Miller' };
        const paid = P(56);
        assert.equal(writePayslipActuals({ [iso(paid.payday)]: { varPay: '100' } }), true);
        const h = _hoursEstimate(TY26, getPeriods());
        assert.equal(typeof h.totalVar, 'number', `the premium's base became text: ${JSON.stringify(h.totalVar)}`);
        assert.equal(h.usingActuals, false, 'a text figure was taken as the payslip\'s actual');
    });
});
