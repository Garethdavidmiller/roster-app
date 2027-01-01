// @lane unit
/**
 * paycalc-backpay.test.mjs — the back-pay lump sum, ASSEMBLED.
 *
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/paycalc-backpay.test.mjs   (`npm run test:unit`)
 *
 * WHY THIS FILE EXISTS. The RULES under `calcBackPay` are pure and pinned (`_accrueBackPayPeriod`,
 * `awardWindowFactor`, `resolveAuthoritativeRates`, `paidInPeriodNum`). The ASSEMBLY had nothing: one 300-line
 * DOM-bound function reading eleven inputs off the page and filtering the period grid four ways. That is the "rule
 * tested, the wiring not" risk CLAUDE.md names, on the app's largest single money figure, and a mutation sweep found
 * two probes inside it that survived. `calcBackPay` needs only `document.getElementById`, `document.querySelector`
 * and localStorage, so a fake `document` of about twenty stub elements drives the real function to its real return.
 *
 * ORGANISED BY WHAT A WRONG ANSWER COSTS. This is money the member is owed, arriving once a year on one payslip, and
 * the app is their only way to check it before it lands:
 *
 *   · TOO HIGH is the one with history. Counting the first period of the award window WHOLE made the lump 19% high —
 *     £977.69 against the £821.68 actually paid (VAL-PAY-001). A member shown £977 has a grievance the payroll office
 *     cannot settle, and nothing about the number looks wrong. Every filter in the loop can produce it: a period past
 *     the award date, the paid-in payslip itself, a period from another tax year.
 *   · TOO LOW is quieter but not harmless: the member is told they are owed less than they are and has no reason to
 *     query the payslip.
 *   · CLAIMED WITHOUT A PAYSLIP TO PUT IT ON reaches the take-home figure: `calcBackPay`'s return feeds the opt-in
 *     tick, so a non-zero lump with no paid-in period would land the money on whatever payslip was on screen.
 *
 * THE EXPECTED FIGURES ARE DERIVED, never written down: the award window is rebuilt from the tax-year table and the
 * award date, and priced with the same pure accrual the loop calls. A hardcoded £ would have to be re-typed on every
 * pay award, which is when this file most needs to be true. ONE figure is written down on purpose: the settled
 * 2026/27 lump of £473.86, worked by hand in the first case, so the derivation and the accrual cannot be wrong
 * together (test audit, 22 Dec 2026).
 *
 * WHY THE CLOCK IS NOT MOCKED. `calcBackPay` reads the real clock in `Math.min(bpPNum - 1, todaysPeriodNum())`. Every
 * case uses the 2026/27 award, whose paid-in payslip is 28 Aug 2026 — so `bpPNum - 1` is the smaller for any date
 * after that, and time only moves forward. `the window is closed by the award date` asserts that assumption.
 *
 * A CASE ABOUT A DATE pins the clock itself, and puts it back. THREE MORE pin it to `IN_2026_27`: a first visit to a
 * year with nothing saved opens on the amount source `_defaultBpMode` picks, and that DOES read the clock — today's
 * award is worked out, a past one asks for the payslip's figure. With a 2027/28 row in the tax-year table and the
 * clock at 20 May 2027 both cases found 2026/27 a past award and failed; one only when run alone, because the module
 * remembers the year it last filled (gap-closing, 22 Dec 2026).
 */
import './lib/london-clock.mjs';
import { test, describe, before, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeSession, quietFirebase } from './lib/fake-session.mjs';

/** What the page starts hidden, so "it is shown" is the card's doing and not the harness's. */
const STARTS_HIDDEN = new Set([...readFileSync(new URL('../paycalc.html', import.meta.url), 'utf8').matchAll(/<\w+\b[^>]*\sid="([\w-]+)"[^>]*\shidden\b/g)].map(m => m[1]));

const _ls = new Map();
/** @type {any[]} */
const _members = [];
/** The bank holidays the calendar holds, for every year asked. @type {Date[]} */
let _bankHolidays = [];

quietFirebase(mock);
const who = fakeSession(mock, { name: 'Z. Member' });
/** Keys whose NEXT read storage refuses, once (`lsGetChecked` answers `ok: false`, `lsGet` null, as
 *  ls.js's do under a transient SecurityError) — the read after it works. */
const _refuseOnce = new Set();
/** @param {string} k @returns {boolean} true (and used up) when this read of `k` is refused */
const _refused = (k) => _refuseOnce.delete(k);
/** Every pay-data write the module makes through ls.js, in order — so a case can see what was written. */
const _writes = /** @type {Array<[string, string]>} */ ([]);
/** Keys whose writes storage does not keep (a full quota): `lsSet` swallows it, `lsSetVerified` answers false. */
const _dropWrites = new Set();
mock.module('../ls.js', { namedExports: {
    lsGet: (/** @type {string} */ k) => (!_refused(k) && _ls.has(k) ? _ls.get(k) : null),
    lsSet: (/** @type {string} */ k, /** @type {any} */ v) => { _writes.push([k, String(v)]); if (!_dropWrites.has(k)) _ls.set(k, String(v)); },
    lsDel: (/** @type {string} */ k) => { _ls.delete(k); }, lsDelVerified: (/** @type {string} */ k) => { _ls.delete(k); return true; },
    lsKeys: () => [..._ls.keys()], lsGetChecked: (/** @type {string} */ k) => (_refused(k) ? { ok: false, value: null } : { ok: true, value: _ls.has(k) ? _ls.get(k) : null }), lsKeysChecked: () => ({ ok: true, keys: [..._ls.keys()] }),
    lsSetVerified: (/** @type {string} */ k, /** @type {any} */ v) => { _writes.push([k, String(v)]); if (_dropWrites.has(k)) return false; _ls.set(k, String(v)); return true; },
    lsSetBothVerified: () => { throw new Error('no back-pay path writes a pair'); },
    lsMove: (/** @type {string} */ a, /** @type {string} */ b, /** @type {any} */ v) => {
        const val = v === undefined ? (_ls.has(a) ? _ls.get(a) : null) : v;
        if (val === null) return false;
        _ls.set(b, String(val)); _ls.delete(a); return true;
    },
} });
// The shipped module — the role → grade rule and the money parsers among it, so the mock restates none of
// them (a £ string with separators parses, garbage is 0: the card's own empty-box handling is tested).
const _realRosterData = await import('../roster-data.js?real');
mock.module('../roster-data.js', { namedExports: {
    ..._realRosterData,
    teamMembers: _members,
    CONFIG: { ADMIN_NAMES: [], LINKS_DESIGNERS: [], MAX_YEAR: 2027, MIN_YEAR: 2025 },
} });
// No bank holidays unless a case names one (paycalc-periods.js reads them here, and keeps its own filtered copy
// per LIST — so a case assigns a new array, and `openCard` puts an empty one back).
mock.module('../special-days.js', { namedExports: { ...await import('../special-days.js?real'), getBankHolidays: () => _bankHolidays } });
mock.module('../paycalc-roster-suggestions.js', { namedExports: {
    getRosterSuggestion: async () => ({}), fetchOverridesForPeriod: async () => {},
} });

// A fake document: everything `calcBackPay` touches and nothing else. The stubs RECORD what was written —
// `textContent`, `innerHTML`, `value`, `readOnly` — because half of what this function does is say what it did, and a
// harness that discarded those could not tell a £474 lump from a £0 one.
/** @type {Record<string, any>} */
const els = {};
const doc = {
    getElementById: (/** @type {string} */ id) => els[id] ?? null,
    querySelector: (/** @type {string} */ sel) =>
        (sel === 'input[name="bpMode"]:checked'
            ? (els.bpModeManual?.checked ? els.bpModeManual : (els.bpModeCompute?.checked ? els.bpModeCompute : null))
            : null),
    createElement: () => node(),
    createTextNode: (/** @type {string} */ t) => ({ nodeText: String(t) }),
};
function node(id = '') {
    return {
        id, ownerDocument: doc, value: '', checked: false, readOnly: false, disabled: false, hidden: STARTS_HIDDEN.has(id),
        style: /** @type {Record<string, string>} */ ({}), options: /** @type {any[]} */ ([]),
        classList: {
            _s: new Set(),
            add(/** @type {string} */ c) { this._s.add(c); },
            remove(/** @type {string} */ c) { this._s.delete(c); },
            toggle(/** @type {string} */ c, /** @type {boolean} */ on) { if (on) this._s.add(c); else this._s.delete(c); },
            contains(/** @type {string} */ c) { return this._s.has(c); },
        },
        attrs: /** @type {Record<string, string>} */ ({}), kids: /** @type {any[]} */ ([]), _t: '', _h: '',
        set textContent(v) { this._t = String(v); this.kids = []; },
        get textContent() { return this._t + this.kids.map((/** @type {any} */ k) => k.nodeText ?? k.textContent ?? '').join(''); },
        set innerHTML(v) { this._h = String(v); },
        get innerHTML() { return this._h; },
        setAttribute(/** @type {string} */ k, /** @type {any} */ v) { this.attrs[k] = String(v); },
        getAttribute(/** @type {string} */ k) { return this.attrs[k] ?? null; },
        appendChild(/** @type {any} */ k) { this.kids.push(k); return k; },
        append(/** @type {any[]} */ ...k) { this.kids.push(...k); },
        closest() { return null; },
        dispatchEvent() { return true; },
        scrollHeight: 100,
    };
}
/**
 * A `<select>` stub whose `value` follows its options, because that is how `_setSelectPeriod`
 * moves it: it sets `selected` on an option and fires no event, so a plain `{ value }` stub reads
 * back whatever the test wrote and the derive-the-paid-in-payslip rule cannot be seen at all.
 */
function selectNode(/** @type {string} */ id) {
    const n = node(id);
    let _v = '';
    Object.defineProperty(n, 'value', {
        get() { const sel = n.options.filter((/** @type {any} */ o) => o.selected).pop(); return sel ? sel.value : _v; },
        set(v) { _v = String(v); n.options.forEach((/** @type {any} */ o) => { o.selected = o.value === _v; }); },
        configurable: true,
    });
    return n;
}

const IDS = [
    'backPayRows', 'backPayTotal', 'backPayTotalAmt', 'backPayTotalBasis', 'backPayNotice',
    'bpBreakdownBtn', 'oldRate', 'newRateInput', 'oldLondon', 'newLondon', 'backPayPeriod',
    'bpIncludeTick', 'bpManualAmt', 'bpModeManual', 'bpModeCompute', 'bpAwardScope',
    'backPayTotalLabel', 'backPayPeriodWrap', 'bpEstimateNote', 'bpOrderWarn', 'bpRatesLine',
    'bpRateField', 'bpLondonField', 'bpRisePctField', 'bpModeManualWhy', 'bpComputeFields',
    'bpManualWrap', 'bpModeRow', 'periodSelect', 'bpRisePct',
    // Part 4 (Release 2): the box's hint, and the estimate kept beside the typed figure.
    'backPayTotalQ', 'bpManualHint', 'bpLedger', 'bpLedgerEst', 'bpLedgerPayslip', 'bpLedgerDiff', 'bpLedgerHint',
];
globalThis.document = /** @type {any} */ (doc);

/** The card itself, made ONCE and never replaced by `openCard`: the module wires its member-edit
 *  tracking to it on first use, so a card rebuilt per test would leave the listeners on a stale node.
 *  @type {Record<string, Function[]>} */
const _cardListeners = {};
els.backPayCard = { addEventListener: (/** @type {string} */ type, /** @type {Function} */ fn) => { (_cardListeners[type] ??= []).push(fn); } };
/** An event reaching the card as the member's own does (`bubbles`), or as the app's own
 *  `_setSelectPeriod` announces a paid-in it set (non-bubbling `input`). */
function cardEvent(/** @type {string} */ type, /** @type {boolean} */ bubbles, id = '') {
    for (const fn of _cardListeners[type] ?? []) fn({ type, bubbles, target: els[id] ?? { id } });
}

const { SK, periodKey, bpKey } = await import('../paycalc-migrations.js');
const { getPeriods, CONFIG: PERIOD_CONFIG, payslipPeriodNum } = await import('../paycalc-periods.js');
const { awardRatesFor, awardFromForYear } = await import('../paycalc-calc.js');
const { resolveAuthoritativeRates } = await import('../paycalc-backpay-state.js');
const { calcBackPay, prefillBackPay, restoreBpState, syncBackPayForViewedYear, bpState, runCalcBackPay, applyBpRisePct, raiseByPercent, onBackPayChange } =
    await import('../paycalc-backpay.js');
const { bpStoryHtml } = await import('../paycalc-backpay-draw.js');
const { _accrueBackPayPeriod, awardWindowFactor, awardWindowDays, _awardBackdateDate, paidInPeriodNum, awardWindow } =
    await import('../paycalc-backpay-accrual.js');
const { bpDifference, ledgerEstimate, renderBpLedger } = await import('../paycalc-backpay-ledger.js');
const { getEffectiveContr, getProRateFactor } = await import('../paycalc-settings.js');
const { _decodeHours } = await import('../paycalc-hpp-reads.js');
const { fdShort: fd } = await import('../paycalc-format.js');

// The 2026/27 award
const TY = PERIOD_CONFIG.TAX_YEARS.find(/** @param {any} t */ t => t.label === '2026/27');
const AWARD_FROM = awardFromForYear(TY.label);
const PERIODS = getPeriods();
const YEAR_PERIODS = PERIODS.filter(/** @param {any} p */ p => p.num - 48 >= TY.first && p.num - 48 <= TY.last);
/** The payslip the lump lands on — derived the way the card derives it. */
const PAID_IN = paidInPeriodNum(PERIODS, AWARD_FROM);
/**
 * The window, stated INDEPENDENTLY of the loop's own filters: every payslip of the award's tax year paid before the
 * award was applied. The loop reaches the same set by three separate tests; if it stops, the totals below move.
 */
const WINDOW = YEAR_PERIODS.filter(/** @param {any} p */ p => p.payday < AWARD_FROM);
/** A day on which 2026/27 is the award being earned (10 Nov 2026), for the cases whose answer depends on that. */
const IN_2026_27 = new Date(2026, 10, 10, 10);

/** Price the window with the same pure accrual `calcBackPay` calls, at the rates on record. */
function expectedLump({ windowFactor = true, round = true, rates = null, saved = /** @type {Record<number, any>} */ ({}) } = {}) {
    const auth = resolveAuthoritativeRates(TY, awardRatesFor('cea', TY.label));
    const rateDiff = rates ? rates.rateDiff : /** @type {number} */ (auth.newRateInput) - /** @type {number} */ (auth.oldRate);
    const londonDiff = rates ? rates.londonDiff : /** @type {number} */ (auth.newLondon) - /** @type {number} */ (auth.oldLondon);
    const backdate = _awardBackdateDate(TY);
    let total = 0;
    const rows = [];
    for (const p of WINDOW) {
        const { backPay } = _accrueBackPayPeriod({
            effContr: getEffectiveContr(p),
            proRateFactor: getProRateFactor(p),
            windowFactor: windowFactor ? awardWindowFactor(p, backdate) : 1,
            peer: 0,
            rateDiff, londonDiff,
            hours: _decodeHours(p, saved[p.num] ?? {}),
        });
        if (backPay > 0) {
            const row = round ? Math.round(backPay * 100) / 100 : backPay;
            total += row;
            rows.push({ p, row });
        }
    }
    return { total: Math.round(total * 1e6) / 1e6, rows, rateDiff, londonDiff };
}

/** Make two radio stubs one group: setting either `checked` true clears the other. @param {any} a @param {any} b */
function linkRadios(a, b) {
    for (const [me, other] of [[a, b], [b, a]]) {
        let on = false;
        Object.defineProperty(me, 'checked', {
            get: () => on,
            set: (v) => { on = !!v; if (on) other._off(); },
            configurable: true,
        });
        me._off = () => { on = false; };
    }
}

/** Reset the fake page and storage to a compute-mode card viewing a 2026/27 payslip. */
function openCard({ mode = 'compute', viewed = YEAR_PERIODS[6], paidIn = PAID_IN } = {}) {
    for (const id of IDS) els[id] = node(id);
    els.backPayPeriod = selectNode('backPayPeriod');
    // The radios carry the VALUE `_bpMode()` reads off them — without it the mode is always ''
    // (i.e. compute) and manual mode is untestable while looking tested.
    els.bpModeCompute.value = 'compute';
    els.bpModeManual.value = 'manual';
    // ONE radio group, as the page's: ticking one unticks the other. Two independent `checked` flags let
    // `applyBpMode('compute')` leave Manual ticked too, so the card's fall-back from manual could not be seen.
    linkRadios(els.bpModeCompute, els.bpModeManual);
    _ls.clear();
    _ls.set(SK.grade, 'cea');
    _bankHolidays = [];
    _members.length = 0;
    who.signInAs('Z. Member');
    els.periodSelect.value = String(viewed.num);
    els.backPayPeriod.options = PERIODS.map(/** @param {any} x */ x => ({ value: String(x.num), selected: false }));
    els.backPayPeriod.value = paidIn == null ? '' : String(paidIn);
    els.bpModeCompute.checked = mode === 'compute';
    els.bpModeManual.checked = mode === 'manual';
    // Deliberately WRONG figures in the four rate boxes. A settled award is on record, so `calcBackPay` must overwrite
    // them — if it ever priced off what the page happened to hold, the totals below would be built from these.
    els.oldRate.value = '1.00';
    els.newRateInput.value = '2.00';
    els.oldLondon.value = '3.00';
    els.newLondon.value = '4.00';
}

// The card's listeners are wired once, as the page wires them at its start, so each test here runs alone as it runs with the rest.
before(() => { openCard(); restoreBpState(); });
beforeEach(() => openCard());

// THE FIGURE

describe('the lump a member is actually shown', () => {
    test('the real card, end to end, produces the window priced at the rates on record', () => {
        const exp = expectedLump();
        assert.ok(exp.total > 100, 'the fixture window accrues almost nothing — nothing below would mean anything');

        const out = calcBackPay();

        assert.equal(out.bpPNum, PAID_IN, 'the lump was put on the wrong payslip');
        assert.ok(Math.abs(out.bpAmount - exp.total) < 0.005,
            `the card returned £${out.bpAmount.toFixed(2)} for a window worth £${exp.total.toFixed(2)}`);
        assert.equal(out.bpIsEstimate, false, 'the 2026/27 award is confirmed — it must not be labelled an estimate');
        assert.equal(out.bpIncluded, false, 'the opt-in tick is off, so the lump must not be marked as included');

        // ONE FIGURE WORKED BY HAND (test audit, 22 Dec 2026). `expectedLump` prices the window with the card's own
        // accrual, so a fault in that accrual moves both sides of the comparison above together. The 2026/27 CEA
        // award is SETTLED — £20.74 → £21.486 an hour, London Allowance £276.16 → £286.10 — so this is history, and
        // is not retyped at the next award. A payslip with no hours saved is owed 140 × £0.746 + £9.94 = £114.38; the
        // year's first (10 April) counts 4 of its 28 days, £16.34; four whole payslips follow before the award was
        // applied on 28 August: £16.34 + 4 × £114.38 = £473.86.
        assert.equal(WINDOW.length, 5, 'premise: 10 Apr, 8 May, 5 Jun, 3 Jul and 31 Jul 2026');
        assert.equal(out.bpAmount.toFixed(2), '473.86');

        // The hero states the same figure it returned. They are written from one variable today, and
        // the reason to assert both is that the member reads one and the take-home uses the other.
        assert.match(els.backPayTotalAmt.textContent, new RegExp(`^£${exp.total.toFixed(2).replace('.', '\\.')}`),
            `the hero read "${els.backPayTotalAmt.textContent}"`);
        assert.equal(els.backPayTotal.style.display, 'block', 'the total was computed and then not shown');
        assert.equal(els.backPayTotalLabel.textContent, 'Lump sum · Paid 28 Aug', 'and it names the payslip that pays it');
        assert.equal(els.backPayTotalQ.hidden, false, 'an estimate lost the word that says it is one');
    });

    // BANK-HOLIDAY HOURS, THROUGH THE CARD (gap-closing, 22 Dec 2026). The two bank-holiday boxes count only on a
    // payslip whose four weeks hold a bank holiday, and the card decides that per payslip. This file's calendar held
    // no bank holiday at all, so the card could decode EVERY payslip's hours against the window's first payslip
    // (`hours(window[0], d)` in accrueAwardWindow) with every pay suite green. By hand, at the settled 2026/27 rise
    // of £0.746 an hour: 8 rostered bank-holiday hours are contracted hours paid at time and a quarter, so only the
    // quarter is new — 8 × £0.746 × 0.25 = £1.49; 4 hours of bank-holiday overtime are on top of the contract at
    // 1.25 — 4 × £0.746 × 1.25 = £3.73. That payslip is owed £114.38 + £1.49 + £3.73 = £119.60, and the lump is
    // £473.86 + £5.22 = £479.08.
    test('bank-holiday hours are in the lump on the payslip that holds the bank holiday, and on no other', () => {
        const JUNE = WINDOW[2], JULY = WINDOW[3];
        _bankHolidays = [new Date(2026, 4, 25)];             // the Spring bank holiday, Monday 25 May 2026
        assert.deepEqual([fd(JUNE.payday), fd(JULY.payday)], ['5 Jun', '3 Jul'], 'premise: the two payslips, of 2026');
        assert.ok(JUNE.start <= _bankHolidays[0] && _bankHolidays[0] <= JUNE.cutoff, 'premise: 25 May is worked for the 5 June payslip');
        const hours = JSON.stringify({ bhH: 8, bhM: 0, bhOtH: 4, bhOtM: 0 });

        _ls.set(periodKey(JUNE.num), hours);
        const out = calcBackPay();
        assert.equal(out.bpAmount.toFixed(2), '479.08');
        assert.equal(els.backPayTotalAmt.textContent, '£479.08', 'and the card shows the figure it returned');
        const row = els.backPayRows.innerHTML.split('</div>').find((/** @type {string} */ r) => r.includes(fd(JUNE.payday)));
        assert.match(row ?? '', /£119\.60/, 'the 5 June row carries the bank holiday’s arrears');

        // THE CONTROL: the same hours saved on the 3 July payslip, whose four weeks hold no bank holiday. Its two
        // boxes are hidden, and what a hidden box holds is not pay.
        _ls.delete(periodKey(JUNE.num));
        _ls.set(periodKey(JULY.num), hours);
        assert.equal(calcBackPay().bpAmount.toFixed(2), '473.86');
    });

    // THE OWNER'S DECISION (from their own phone screenshots; docs/PAYCALC_BACKPAY.md → "The back-pay card says each fact
    // ONCE"). Ask Gareth before the four boxes come back beside figures nobody can edit. The other half, the boxes shown
    // while a figure is not on record, is in "a tax year with no award on record locks nothing" below.
    test('the owner’s decision: with every rate on record the Old → New boxes give way to one read-only line', () => {
        for (const id of ['bpRateField', 'bpLondonField', 'bpRatesLine']) els[id].style.display = 'block';
        calcBackPay();
        assert.deepEqual(['bpRateField', 'bpLondonField'].map(id => els[id].style.display), ['none', 'none'], 'the rates are stated twice');
        assert.notEqual(els.bpRatesLine.style.display, 'none');
        assert.match(els.bpRatesLine.innerHTML, /On record — hourly rate <strong>£[\d.]+ → £[\d.]+<\/strong> · London Allowance <strong>£[\d.]+ → £[\d.]+<\/strong>/);
    });

    test('a settled award OVERWRITES the rate boxes rather than pricing off whatever is in them', () => {
        // The fixture puts £1.00 → £2.00 in the boxes. A card that trusted them would return a lump
        // built from a £1 rise, which is a plausible-looking number nobody could trace.
        const exp = expectedLump();
        const out = calcBackPay();
        assert.equal(Number(els.oldRate.value), awardRatesFor('cea', TY.label).pre);
        assert.equal(Number(els.newRateInput.value), awardRatesFor('cea', TY.label).rate);
        assert.equal(els.oldRate.readOnly, true, 'a figure on record must be locked as well as written');
        // What the card WOULD have returned had it priced off the boxes as it found them: a £1.00
        // rise and a £1.00 London step. Both figures are plausible lumps; only one is the member's.
        const fromTheBoxes = expectedLump({ rates: { rateDiff: 1, londonDiff: 1 } }).total;
        assert.ok(Math.abs(out.bpAmount - exp.total) < 0.005);
        assert.ok(Math.abs(out.bpAmount - fromTheBoxes) > 50,
            `pricing off the fixture’s own boxes gives £${fromTheBoxes.toFixed(2)}, too close to £${out.bpAmount.toFixed(2)} to prove anything`);
    });

    test('one row per payslip, and the rows sum EXACTLY to the headline', () => {
        // The member cross-checks the breakdown against the hero by hand, so the headline is summed from PENNY-ROUNDED
        // rows, not the raw accruals. The fixture deliberately carries untidy minutes on several payslips: with whole
        // hours every accrual lands on an exact penny and the rounding is invisible, which is how a total a penny
        // adrift from its rows could ship. Equality, not a tolerance — a tolerance is the thing being tested.
        for (const [i, p] of WINDOW.entries()) {
            _ls.set(periodKey(p.num), JSON.stringify({ otH: 3, otM: 7 + i, sunH: 2, sunM: 23 }));
        }
        const out = calcBackPay();
        const printed = [...els.backPayRows.innerHTML.matchAll(/class="bp-val">£([\d,]+\.\d\d)</g)]
            .map(m => Number(m[1].replace(/,/g, '')));
        assert.equal(printed.length, WINDOW.length, 'the breakdown does not list one row per payslip in the window');

        const summed = printed.reduce((a, b) => a + b, 0);
        assert.ok(Math.abs(summed - out.bpAmount) < 1e-6,
            `the rows add up to £${summed.toFixed(4)} under a headline of £${out.bpAmount.toFixed(4)}`);
        // Guard on the guard: the accruals must actually have sub-penny tails, or an unrounded sum
        // would equal the rounded one and this case would pass on arithmetic rather than on the rule.
        const raw = expectedLump({ round: false }).total;
        assert.ok(Math.abs(raw - summed) > 1e-9,
            'every accrual in the fixture is already an exact penny — the rounding is not being exercised');

        // Part 2's basis counts the window's payslips with hours entered, as the premium tile counts its year's.
        assert.match(els.backPayTotalBasis.textContent, new RegExp(`^From your payslips · ${WINDOW.length} of ${WINDOW.length} entered · 🔒 rates on record$`),
            `the basis line read "${els.backPayTotalBasis.textContent}"`);
    });
});

// THE WINDOW

// THE LOWER END OF THE WINDOW IS HELD BY ONE LINE, AND IT IS NOT THE ONE THAT LOOKS LIKE IT. Two things appear to
// bound the window from below — the tax-year fence inside `awardWindow` (`periodsInTaxYear`, which also starts it at
// the year's first payslip) and `awardWindowFactor`. Through the card, removing the fence leaves every case here
// green: `awardWindowFactor` returns 0 for a period whose cut-off falls before the backdate, so a March payslip
// accrues £0 and is never rowed. The fence is worth keeping — it stops the loop rather than pricing it to nothing,
// and `awardGrade` and the premium's lump split have no factor behind it — so it is pinned on `awardWindow` itself,
// below; the money property is the factor's, which the first case here pins. Recorded rather than hidden behind
// cases invented to make each guard look protected.
describe('which payslips the window contains', () => {
    test('the FIRST payslip of the award year is a fraction of the others', () => {
        // Invariant 14 (VAL-PAY-001). A period is 28 days of shifts and the award backdates to 1 April, so the year's
        // first payslip is mostly March work and owes only the days from the 1st. Counting it whole made the app 19%
        // high against the real payslip. The line that does it: `windowFactor: awardWindowFactor(p, backdate)` (paycalc-backpay-accrual.js).
        const exp = expectedLump();
        const flat = expectedLump({ windowFactor: false });
        assert.ok(flat.total - exp.total > 50,
            `the first period’s fraction is worth only £${(flat.total - exp.total).toFixed(2)} here — too little to prove anything`);

        const out = calcBackPay();
        assert.ok(Math.abs(out.bpAmount - exp.total) < 0.005);
        assert.ok(Math.abs(out.bpAmount - flat.total) > 50,
            'the card priced the first payslip of the year as a whole period');

        // …and the fraction is visible in the breakdown, which is where a member would see it: the
        // first row is a small part of the second.
        const printed = [...els.backPayRows.innerHTML.matchAll(/class="bp-val">£([\d,]+\.\d\d)</g)]
            .map(m => Number(m[1].replace(/,/g, '')));
        assert.ok(printed.length >= 2, 'need at least two rows to compare');
        assert.ok(printed[0] < printed[1] / 2, `first row £${printed[0]} is not a fraction of £${printed[1]}`);
    });

    test('the breakdown is exactly the award window — nothing from last year, nothing on or after the award date', () => {
        // AFTER THE AWARD DATE, TWO filters keep a payslip out, and while every award in `TAX_YEARS` has a payment
        // date on record they are REDUNDANT with each other, so neither can be pinned alone:
        //   · `_estimate`'s `cap`, `Math.min(pNum - 1, todaysPeriodNum())` — in the month the lump lands you are already
        //     paid at the new rate, so the paid-in payslip owes nothing;
        //   · `awardWindow`'s award-date test (`p.payday >= awardFrom`) — a payslip already paid at the new rate
        //     owes no arrears.
        // A decided award DERIVES its paid-in payslip as the first payday on or after the award date, so the two
        // name the same last payslip, always; they would only separate for an award with no payment date on
        // record, and none exists in the table today.
        // BEFORE THE AWARD YEAR, two more: the tax-year fence in `awardWindow`, and `awardWindowFactor`, which is 0
        // for a period wholly before 1 April. Deleting either leaves this file's card cases green, recorded rather
        // than papered over; the fence is pinned on its own in "the award window" below.
        // What this holds is the property they jointly deliver, which is what a member would feel: arrears
        // claimed for a payslip that already carried the rise, or for last year's.
        const lastRow = WINDOW[WINDOW.length - 1];
        assert.ok(lastRow.payday < AWARD_FROM && lastRow.num < PAID_IN, 'premise: the window ends before the paid-in payslip');
        assert.ok(YEAR_PERIODS.some(/** @param {any} p */ p => p.payday >= AWARD_FROM), 'premise: payslips after the award');
        assert.ok(PERIODS.some(/** @param {any} p */ p => p.num < YEAR_PERIODS[0].num), 'premise: the grid holds earlier periods');
        const out = calcBackPay();
        // Read AFTER the card has run, and by DATE: the printed payslip number restarts every April, so last
        // year's P4 and this year's P4 print alike.
        const printed = [...els.backPayRows.innerHTML.matchAll(/class="bp-lbl">([^<]+)</g)].map(m => m[1]);
        assert.deepEqual(printed, WINDOW.map(/** @param {any} p */ p => `${fd(p.payday)} · P${payslipPeriodNum(p)}`),
            'the breakdown is exactly the award window, one row per payslip, in order');
        assert.ok(out.bpAmount > 0);
    });

    test('an entered payslip raises the lump by exactly its premium hours\' arrears', () => {
        // The window periods have no saved hours in the fixture, so they accrue contracted arrears only — a normal
        // week is owed the rise whether or not the member has filled it in. Saving premium hours into one must move the
        // figure by what those hours are owed, or the loop is not reading storage (or reads the wrong payslip).
        const hours = { otH: 20, otM: 0, sunH: 12, sunM: 0 };
        const before = calcBackPay().bpAmount;
        _ls.set(periodKey(WINDOW[2].num), JSON.stringify(hours));
        const after = calcBackPay().bpAmount;
        const exp = expectedLump({ saved: { [WINDOW[2].num]: hours } }).total;
        assert.ok(exp - expectedLump().total > 5, 'premise: the hours are owed something');
        assert.ok(Math.abs(before - expectedLump().total) < 0.005, 'premise: no hours, the floor');
        assert.ok(Math.abs(after - exp) < 0.005, `saved premium hours moved the lump to £${after.toFixed(2)}, not £${exp.toFixed(2)}`);
    });
});

// THE AWARD WINDOW, ONE DEFINITION (Nov 2026 debt pass). calcBackPay, awardGrade and the premium's lump split each
// pass `awardWindow` their own cap. These pin the function on its own, because through the card two of its three
// edges are redundant with something else (the cases above).
describe('the award window', () => {
    const LAST_YEAR = PERIODS.filter(/** @param {any} p */ p => p.num < YEAR_PERIODS[0].num);

    test('is the award year\'s payslips paid before the award date, and nothing else', () => {
        assert.deepEqual(awardWindow(PERIODS, TY), WINDOW);
        assert.ok(LAST_YEAR.length > 0 && YEAR_PERIODS.some(/** @param {any} p */ p => p.payday >= AWARD_FROM),
            'premise: the grid holds payslips either side of the window');
    });

    test('an award with no date yet covers its whole year', () => {
        assert.deepEqual(awardWindow(PERIODS, TY, { awardFrom: null }), YEAR_PERIODS);
    });

    test('stops at the cap it is given, and only then', () => {
        const cap = WINDOW[2].num;
        assert.deepEqual(awardWindow(PERIODS, TY, { capNum: cap }), WINDOW.slice(0, 3));
        assert.deepEqual(awardWindow(PERIODS, TY, { capNum: Infinity }), WINDOW, 'Infinity is no cap');
        assert.deepEqual(awardWindow(PERIODS, TY, { capNum: 0 }), [], 'a cap of 0 is a cap: callers that mean none pass Infinity');
    });

    test('no tax year, no window', () => {
        assert.deepEqual(awardWindow(PERIODS, null), []);
    });
});

// THE PAYSLIP IT LANDS ON

describe('the lump is never claimed without a payslip to put it on', () => {
    test('no paid-in period → the figure is computed and reported as landing nowhere', () => {
        // The paid-in payslip gates both returned money fields. The coordinator adds `bpAmount` to whichever payslip `bpPNum`
        // names, so a non-zero amount with a zero period is money on an arbitrary payslip. The card still SHOWS the
        // total — the estimate stays discoverable — so the on-screen figure is asserted to be non-zero too.
        openCard({ paidIn: null });
        els.backPayPeriod.options.length = 0;   // a card whose selector was never populated
        const out = calcBackPay();
        assert.equal(out.bpPNum, 0);
        assert.equal(out.bpAmount, 0, 'a lump was returned for no payslip');
        assert.equal(els.backPayTotal.style.display, 'block', 'the estimate was hidden with it');
        assert.equal(els.backPayTotalAmt.textContent, `£${expectedLump().total.toFixed(2)}`);
    });

    test('a decided award DERIVES its paid-in payslip and ignores a stale saved one', () => {
        // The 3.6% award moved from the 31 Jul payslip to the 28 Aug one. A saved selection pinning
        // the lump to the old payslip would put the green "includes back pay" banner on a payslip the
        // member can no longer choose, with no control on screen to correct it.
        openCard({ paidIn: YEAR_PERIODS[3].num });
        assert.notEqual(YEAR_PERIODS[3].num, PAID_IN, 'the fixture did not actually set a stale value');
        const out = calcBackPay();
        assert.equal(out.bpPNum, PAID_IN);
        assert.equal(Number(els.backPayPeriod.value), PAID_IN, 'the selector was left naming the stale payslip');
    });
});

// ENTER-THE-FIGURE-FROM-YOUR-PAYSLIP

describe('manual mode returns what the member typed, and nothing else', () => {
    test('the typed figure is the lump, with no accrual behind it', () => {
        openCard({ mode: 'manual' });
        els.bpManualAmt.value = '1,234.56';
        const out = calcBackPay();
        assert.equal(out.bpAmount, 1234.56);
        assert.equal(out.bpIsEstimate, false);
        assert.equal(out.bpPNum, PAID_IN);
        assert.equal(els.backPayRows.innerHTML, '', 'compute-mode breakdown rows lingered under a typed figure');
        assert.match(els.backPayTotalAmt.textContent, /^£1,234\.56/);
        assert.equal(els.backPayTotalQ.hidden, true, 'a figure read off the payslip was hedged as an estimate');
    });

    test('an empty box reports nothing rather than a stale accrual', () => {
        openCard({ mode: 'manual' });
        els.bpManualAmt.value = '';
        const out = calcBackPay();
        assert.equal(out.bpAmount, 0);
        assert.equal(out.bpPNum, 0);
        // Said once (polish pass 2, L3): the story asks for the figure, and the notice under the box stays empty.
        assert.match(els.bpAwardScope.innerHTML, /Enter your figure from that payslip below\./);
        assert.equal(els.backPayNotice.hidden, true, 'the notice said the story\'s instruction again');
        assert.equal(els.backPayNotice.textContent, '');
    });

    test('text that is no figure keeps the last one the box was left with, priced and saved; a blank clears it', () => {
        openCard({ mode: 'manual' });
        restoreBpState();                                     // wires the card's listeners, as the page does at start
        const leave = (/** @type {string} */ v) => { els.bpManualAmt.value = v; cardEvent('input', true); cardEvent('change', true); return calcBackPay().bpAmount; };
        const saved = () => JSON.parse(_ls.get(bpKey(TY)) ?? '{}').manual;
        assert.equal(leave('402.75'), 402.75);
        els.bpManualAmt.value = '900';                        // a figure on the way: priced, but not left yet
        cardEvent('input', true);
        assert.equal(calcBackPay().bpAmount, 900);
        for (const junk of ['900abc', '.', '4o2']) {
            assert.equal(leave(junk), 402.75, junk);
            assert.equal(saved(), '402.75', junk);
        }
        assert.equal(leave(''), 0);
        assert.equal(saved(), '');
        // Another card's figure is never kept for this one: a restored card brings its own, or none.
        leave('402.75');
        _ls.set(bpKey(TY), JSON.stringify({ year: TY.label, grade: 'cea', mode: 'manual', manual: '', paidIn: String(PAID_IN), inc: '' }));
        restoreBpState();
        assert.equal(leave('abc'), 0);
    });

    test('a typed figure with no payslip to put it on is reported as landing nowhere', () => {
        // The manual branch is where the figure is a number the member typed, not one the app computed, so a gate that
        // stopped reading would put a stated £ on whatever payslip is open. No payslip means none in the member's hand,
        // so "Enter the amount from your payslip" is closed and the card falls back to working it out: that gate
        // (`_offerManual`) is the ONLY one — the manual branch relies on it for its paid-in payslip.
        openCard({ mode: 'manual', paidIn: null });
        els.backPayPeriod.options.length = 0;
        els.bpManualAmt.value = '1,234.56';
        const out = calcBackPay();
        assert.equal(out.bpPNum, 0);
        assert.equal(out.bpAmount, 0, 'a typed lump was handed back for no payslip');
        assert.equal(els.bpModeCompute.checked, true, 'the closed manual choice was not put back to compute');
        assert.equal(els.bpModeManual.disabled, true);
        assert.doesNotMatch(els.backPayTotalAmt.textContent, /1,234\.56/, 'the typed figure was offered as the lump');
    });
});

// WHEN THE PAYSLIP'S FIGURE CAN BE COPIED (paycalc-2-3). The clock moves only inside the case: the gate is ABOUT the
// date.
describe('"Enter the amount from your payslip" opens once that payslip can be in hand', () => {
    const PAID = /** @type {any} */ (PERIODS.find(/** @param {any} p */ p => p.num === PAID_IN));

    test('locked before the paid-in payslip\'s cut-off, open from it — days before its payday', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(PAID.cutoff.getTime() - 2 * 3600e3) });
        openCard();
        calcBackPay();
        assert.equal(els.bpModeManual.disabled, true, 'no printed figure exists before the cut-off');

        t.mock.timers.setTime(PAID.cutoff.getTime() + 2 * 3600e3);
        assert.ok(new Date() < PAID.payday, 'precondition: payday is still ahead, so the payday proxy would lock it');
        calcBackPay();
        assert.equal(els.bpModeManual.disabled, false,
            'payslips are issued before they pay: from the cut-off the member may hold it (payslipMayBeInHand)');
    });
});

// AN AWARD FLAGGED AS ACCEPTED (paycalc-2-23). The "accepted, not yet paid" branch is dormant: no year carries
// `rateUnconfirmed`. When the next one does, the percentage it opens with must be THAT year's. The old free-standing
// constant still held 2026/27's 3.6% after it was paid, so flagging any later year offered last year's rise as an
// accepted award and priced a lump from it.
describe('a year flagged as accepted opens with no percentage until one is on record for it', () => {
    test('a flagged year with no percentage on record opens blank and prices nothing', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: IN_2026_27 });   // the card opens on the year being earned
        TY.rateUnconfirmed = true;   // the shape a year is in once flagged (restored below)
        try {
            openCard();
            for (const id of ['oldRate', 'newRateInput', 'oldLondon', 'newLondon', 'bpRisePct']) els[id].value = '';
            prefillBackPay();
            assert.equal(els.bpRisePct.value, '', 'no percentage is on record for this year, so none may be offered');
            // The OLD boxes open from the record (test audit, 22 Dec 2026): the rate paid BEFORE this award — £20.74,
            // never the £21.486 the year settles on, which prices the rise from the wrong base — and the year's
            // London Allowance. Either fill could be deleted with every pay suite green.
            assert.equal(els.oldRate.value, '20.74');
            assert.equal(awardRatesFor('cea', TY.label).pre, 20.74, 'premise: that is the record’s own figure');
            assert.equal(els.oldLondon.value, TY.londonAllow.toFixed(2));
            // …and what the coordinator's own "Pay rise %" step then does with whatever was offered — the
            // exported function it runs, which re-prices the card and adopts the answer (bpState).
            applyBpRisePct();
            assert.equal(bpState().amount, 0, 'a lump was priced from a rise nobody has announced');
            assert.notEqual(els.backPayTotal.style.display, 'block', 'a lump was shown from a rise nobody has announced');
            assert.equal(bpState().state, 'rates-unknown', 'an old rate with no new one yet was called a pair typed the wrong way round');
            // Filled again within the year (a change of payslip), a figure the member corrected is kept.
            els.oldRate.value = '20.50'; els.oldLondon.value = '250.00';
            prefillBackPay();
            assert.deepEqual([els.oldRate.value, els.oldLondon.value], ['20.50', '250.00'], 'a corrected figure was written over');
        } finally {
            delete TY.rateUnconfirmed;
        }
    });

    // The rate before the NEXT award is one paid to a tenth of a penny (VAL-PAY-012): at £21.49 each payslip's rise is 56p short.
    test('the old rate opens at what is PAID, never at the rounded rate a payslip prints', () => {
        const record = /** @type {any} */ (awardRatesFor('cea', TY.label)), was = record.pre;
        TY.rateUnconfirmed = true;
        try {
            openCard();
            for (const [pre, shown] of [[21.486, '21.486'], [null, String(record.rate)]]) {
                record.pre = pre; els.oldRate.value = '';
                prefillBackPay();
                assert.equal(els.oldRate.value, shown, pre == null ? 'no rate before it on record: the settled one' : 'the record’s own');
            }
        } finally {
            record.pre = was; delete TY.rateUnconfirmed;
        }
    });
});

// VIEWING IS NOT ENTERING (paycalc-2-6). Every recompute used to save the card, so merely opening the page wrote
// back-pay state, and every "does this device hold pay data?" question answered yes about data nobody entered. ORDER
// MATTERS in this block: the module remembers a member's change for the rest of the page view, as it should.
describe('merely viewing writes nothing; the member\'s first change does', () => {
    test('a first visit computes the default lump and saves NOTHING', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: IN_2026_27 });   // "the default" is worked out only for today's award
        openCard();
        assert.equal(restoreBpState(), false, 'precondition: nothing saved for this year');
        const out = prefillBackPay();
        calcBackPay();                                        // the coordinator's second pass, same tick
        assert.ok(out.bpAmount > 0, 'the default estimate is still computed, closed card or not');
        assert.equal(_ls.has(bpKey(TY)), false, 'opening the page wrote back-pay state');
    });

    test('the app announcing a paid-in it set is not the member changing the card', () => {
        openCard();
        restoreBpState();                                     // the coordinator's first call: starts the watch
        assert.ok(_cardListeners.input?.length, 'precondition: the card is being watched');
        cardEvent('input', false);                            // _setSelectPeriod's own, non-bubbling
        calcBackPay();
        assert.equal(_ls.has(bpKey(TY)), false);
    });

    test('the member\'s first change saves the card — the banner\'s tick included', () => {
        openCard();
        prefillBackPay();
        els.bpIncludeTick.checked = true;
        cardEvent('change', true);                            // the tick, as the coordinator proxies it
        calcBackPay();
        assert.ok(_ls.has(bpKey(TY)), 'a choice the member made must survive a reload');
        assert.equal(JSON.parse(_ls.get(bpKey(TY))).inc, '1');
    });
});

// A DAMAGED SAVED STATE IS RESET ALOUD (paycalc-2-10)
describe('a damaged saved card state is reset ALOUD, until the member re-checks it', () => {
    test('the warning survives the second render of the same tick, and every render after', () => {
        openCard();
        _ls.set(bpKey(TY), '{"mode":"manual","manual":"612.40","paidIn":"55","inc":"1"');   // truncated
        assert.equal(restoreBpState(), false);
        prefillBackPay();                                     // render 1: the coordinator's prefill
        calcBackPay();                                        // render 2: its "Pay rise %" pass, same tick
        assert.match(els.backPayNotice.innerHTML, /couldn’t be read and were reset/,
            'wiped by the second render before anybody could see it');
        // Gone, or replaced by a readable state (this year was changed earlier in the page view, so
        // its card saves) — but never the damaged text, which would reset it again on the next load.
        const kept = _ls.get(bpKey(TY));
        assert.ok(kept == null || typeof JSON.parse(kept) === 'object', 'the damaged text was left in storage');
        calcBackPay();                                        // opening the card renders again
        assert.match(els.backPayNotice.innerHTML, /couldn’t be read and were reset/);
        // "The tick above" is on the lump's own payslip alone; this card is read from any payslip of the year.
        assert.notEqual(els.periodSelect.value, String(PAID_IN), 'premise: another payslip is on screen');
        assert.match(els.backPayNotice.innerHTML, /tick it again on the payslip it’s paid on\./);

        cardEvent('change', true);                            // the member re-checks a figure
        calcBackPay();
        assert.doesNotMatch(els.backPayNotice.innerHTML, /couldn’t be read/);
    });

    test('two years’ damaged cards: each says so on its own card, until that card is changed', () => {
        openCard();
        const [earlier, later] = [PERIOD_CONFIG.TAX_YEARS.find((/** @type {any} */ x) => x.label === '2025/26'), TY].map(ty => ({ ty: /** @type {any} */ (ty),
            show() { els.periodSelect.value = String(48 + this.ty.first + 8); if (!restoreBpState()) prefillBackPay(); calcBackPay(); return els.backPayNotice.innerHTML; } }));
        for (const { ty } of [earlier, later]) _ls.set(bpKey(ty), '{"mode":"manual"');   // truncated
        assert.match(earlier.show(), /couldn’t be read and were reset/, 'premise');
        assert.match(later.show(), /couldn’t be read and were reset/, 'premise');
        assert.match(earlier.show(), /couldn’t be read and were reset/, 'the second year’s reset took the first one’s warning down');
        cardEvent('change', true);                            // the member re-checks the earlier year's
        assert.doesNotMatch(earlier.show(), /couldn’t be read/);
        assert.match(later.show(), /couldn’t be read and were reset/, 'and only that year’s warning goes');
        cardEvent('change', true);                            // leave the module as later cases expect
    });

    test('a saved state that is not an object is damage, never a deliberate all-blank clear', () => {
        openCard();
        _ls.set(bpKey(TY), '"hello"');
        assert.equal(restoreBpState(), false, 'a string read as "a saved state, all blank"');
        calcBackPay();
        assert.match(els.backPayNotice.innerHTML, /couldn’t be read and were reset/);
        // …and SHOWN where the card has nothing else to say: a typed-figure card with no figure yet hides its notice.
        els.bpModeCompute.checked = false; els.bpModeManual.checked = true; els.bpManualAmt.value = '';
        assert.equal(calcBackPay().state, 'manual-empty');
        assert.equal(els.backPayNotice.hidden, false, 'the reset was written where nobody can see it');
        cardEvent('change', true);                            // leave the module as later cases expect
    });
});

// …and on a card with no figures the reset is ALL it says. That exit hid the notice
// without clearing it, so the warning was appended to whatever an earlier render had left there. The
// state is a year flagged as accepted with nothing on record, the one way a card has no figures.
describe('a reset warning on a card with no figures follows nothing an earlier render left', () => {
    test('the no-figures card clears the notice before the warning joins it', () => {
        TY.rateUnconfirmed = true;   // restored below
        try {
            openCard();
            for (const id of ['oldRate', 'newRateInput', 'oldLondon', 'newLondon', 'bpRisePct']) els[id].value = '';
            _ls.set(bpKey(TY), '"hello"');                     // damaged, so the reset is said aloud
            assert.equal(restoreBpState(), false);
            els.backPayNotice.innerHTML = 'ℹ️ Words an earlier render left.';
            const out = calcBackPay();
            assert.equal(out.bpAmount, 0, 'premise: a card with no figures prices nothing');
            assert.match(els.backPayNotice.innerHTML, /couldn’t be read and were reset/, 'premise: the reset is said');
            assert.doesNotMatch(els.backPayNotice.innerHTML, /earlier render/, 'the warning landed after stale words');
            cardEvent('change', true);                           // leave the module as later cases expect
        } finally {
            delete TY.rateUnconfirmed;
        }
    });
});

// A GRADE CHANGE NEVER PRICES ONE GRADE'S FIGURE IN ANOTHER'S BOX (paycalc-2-9). The CES 2025/26 award has no old rate
// on record, so that box keeps what it holds — and after a change from CEA it held CEA's £20.06, unlocked, against
// CES's £21.81: "Yours is roughly £1,569.85" for a rise nobody was given. The grade is switched the way the Settings
// card switches it, and put back, because the settings module caches it for the whole file.
const { saveSettings } = await import('../paycalc-settings.js');
const TY25 = /** @type {any} */ (PERIOD_CONFIG.TAX_YEARS.find(/** @param {any} t */ t => t.label === '2025/26'));
const VIEW_25 = /** @type {any} */ (PERIODS.find(/** @param {any} p */ p => p.num === 48 + TY25.first + 6));
function setGrade(/** @type {string} */ g) {
    for (const id of ['gradeSelect', 'taxCode', 'studentLoan', 'pgLoanCheck', 'pensionAmt', 'ytdPay', 'ytdTax']) els[id] ??= node(id);
    els.gradeSelect.value = g;
    saveSettings();
}

describe('a grade change never prices one grade\'s figure in another\'s box', () => {
    test('a blob saved under CEA, restored under CES: the box CES has no record for comes back BLANK', () => {
        try {
            openCard({ viewed: VIEW_25 });
            // Saved under CEA before blobs carried their grade: its locked boxes hold CEA's record.
            _ls.set(bpKey(TY25), JSON.stringify({ year: '2025/26', mode: 'compute', pct: '', oldR: '20.06',
                newR: '20.74', oldL: '267.08', newL: '276.16', manual: '', paidIn: '', inc: '' }));
            setGrade('ces');
            assert.equal(restoreBpState(), true);
            calcBackPay();
            assert.equal(els.oldRate.value, '', 'CEA’s old rate was carried into the box CES has no record for');
            assert.equal(els.oldRate.readOnly, false, 'and the box stays the member’s to complete');
            assert.notEqual(els.backPayTotal.style.display, 'block', 'a lump was priced from CEA’s figure');
        } finally { setGrade('cea'); }
    });

    test('changing the grade while the card shows the old grade\'s figure blanks that box', () => {
        try {
            openCard({ viewed: VIEW_25 });
            calcBackPay();                                    // under CEA the old rate is on record and locked
            assert.equal(Number(els.oldRate.value), awardRatesFor('cea', '2025/26')?.pre);
            setGrade('ces');
            calcBackPay();                                    // what the grade listener runs
            assert.equal(els.oldRate.value, '', 'CEA’s record stayed in the box CES has none for');
        } finally { setGrade('cea'); }
    });

    test('with the old rate missing, there is NO total — never the London Allowance alone as "yours" (paycalc-2-5)', () => {
        try {
            openCard({ viewed: VIEW_25, mode: 'compute' });   // (it stores CEA, so the grade is set after)
            setGrade('ces');
            els.oldRate.value = '';                           // not on record for CES 2025/26, not typed yet
            const out = calcBackPay();
            assert.equal(awardRatesFor('ces', '2025/26')?.pre, null, 'precondition: the old rate is not on record');
            assert.equal(out.bpAmount, 0, 'the London arrears alone were offered as the lump');
            assert.equal(els.backPayTotal.style.display, 'none');
            assert.equal(out.state, 'needs-rate');
            assert.doesNotMatch(els.bpAwardScope.innerHTML, /£/, 'the story carries no figure');
            assert.match(els.bpAwardScope.innerHTML, /Fill in both hourly rates below to work yours out/);
            // The notice says why there is no figure, never the story's instruction again (polish pass 2, L3).
            assert.match(els.backPayNotice.textContent, /^ℹ️ No figure yet: the London Allowance part alone would leave out most of your lump sum\.$/);
            assert.doesNotMatch(els.backPayNotice.textContent, /Fill in|hourly rates/);

            els.oldRate.value = '21.09';                      // …and the box can be completed by hand
            const typed = calcBackPay();
            assert.ok(typed.bpAmount > 100, 'a completed pair prices the whole lump');
            assert.equal(typed.state, 'computed');
            assert.equal(els.backPayTotal.style.display, 'block', 'the worked-out lump is shown in the tile');
        } finally { setGrade('cea'); }
    });

    test('with both rates typed but the old one NOT lower, there is NO total — never the London Allowance alone as "yours"', () => {
        // A one-digit typo (22.81 for 21.81) or swapped boxes: both rates are present, so a guard on
        // PRESENCE let the loop run with no rate difference and offered the London arrears alone
        // (£56.10) as "Yours is roughly" — against a real lump of well over £1,000.
        try {
            openCard({ viewed: VIEW_25, mode: 'compute' });
            setGrade('ces');
            els.oldRate.value = '22.81';                      // higher than the new rate CES is on record at
            assert.ok(Number(els.newRateInput.value) < 22.81, 'precondition: the new rate is the lower box');
            assert.ok(Number(els.newLondon.value) > Number(els.oldLondon.value), 'precondition: the London pair is on record');
            const out = calcBackPay();
            assert.equal(out.bpAmount, 0, 'the London arrears alone were offered as the lump');
            assert.equal(out.bpPNum, 0);
            assert.equal(els.backPayTotal.style.display, 'none');
            assert.equal(out.state, 'rate-order');
            assert.doesNotMatch(els.bpAwardScope.innerHTML, /£/, 'the story carries no figure');
            assert.match(els.bpAwardScope.innerHTML, /Check the two hourly rates below to work yours out/);
            assert.match(els.backPayNotice.textContent, /the new rate must be higher than the old one/);
            assert.doesNotMatch(els.backPayNotice.textContent, /Check the two/, 'the story\'s instruction, said again');

            els.oldRate.value = '21.09';                      // corrected: the whole lump is priced again
            assert.ok(calcBackPay().bpAmount > 100, 'a corrected pair prices the whole lump');
        } finally { setGrade('cea'); }
    });

    test('a CES member\'s card opens filled from CES\'s record, so the box CES has none for opens blank', () => {
        // The card as the page opens it: prefillBackPay fills the boxes, then calcBackPay re-checks them against the
        // record of the grade the award's months were worked under (awardGrade). Opened from CEA's record, the old
        // rate CES has none for showed CEA's £20.06, unlocked, and priced a rise from it as the member's own. (The
        // prefill's own grade is only a first fill: broken alone, calcBackPay's re-check still blanks that box.)
        try {
            openCard({ viewed: VIEW_25 });
            setGrade('ces');
            for (const id of ['oldRate', 'newRateInput', 'oldLondon', 'newLondon', 'bpRisePct']) els[id].value = '';
            assert.equal(awardRatesFor('ces', '2025/26')?.pre, null, 'precondition: CES has no old rate on record');
            prefillBackPay();
            assert.equal(els.oldRate.value, '', 'the old-rate box opened on another grade’s record');
            assert.equal(Number(els.newRateInput.value), awardRatesFor('ces', '2025/26')?.rate, 'the new rate is CES’s own');
        } finally { setGrade('cea'); }
    });

    test('a CES member\'s own typed old rate survives a reload', () => {
        try {
            openCard({ viewed: VIEW_25 });
            setGrade('ces');
            _ls.set(bpKey(TY25), JSON.stringify({ year: '2025/26', grade: 'ces', mode: 'compute', pct: '',
                oldR: '21.09', newR: '21.81', oldL: '267.08', newL: '276.16', manual: '', paidIn: '', inc: '' }));
            assert.equal(restoreBpState(), true);
            calcBackPay();
            assert.equal(els.oldRate.value, '21.09');
        } finally { setGrade('cea'); }
    });
});

// RELEASE 2: THE CARD'S FOUR PARTS, THROUGH THE REAL calcBackPay.
// The evolution plan's Release 2 (Appendix B, "2, back pay"). April's row says how many of its days count (C9),
// from the SAME count that scales its £; a figure typed from the payslip keeps the ESTIMATE beside it (C6) — the
// one accrual, never the typed figure, and never one with no rate pair to price it (invariant 1); and the card
// reports what it shows (`state`) on every path, kept in `_bp`, for the result card's "Coming up" row to read.
describe('April’s row says how many of its days the estimate counts (C9)', () => {
    test('the first row only, and its count is the one that scales its £', () => {
        calcBackPay();
        const rows = els.backPayRows.innerHTML.split('class="bp-row"').slice(1);
        assert.equal(rows.length, WINDOW.length);
        const backdate = _awardBackdateDate(TY);
        const days = awardWindowDays(WINDOW[0], backdate);
        assert.ok(days != null && days > 0 && days < PERIOD_CONFIG.PERIOD_DAYS, `premise: the first period is a fraction (${days} days)`);
        assert.equal(days / PERIOD_CONFIG.PERIOD_DAYS, awardWindowFactor(WINDOW[0], backdate), 'the words and the £ come from one count');
        assert.match(rows[0], new RegExp(`<span class="bp-row-note">This estimate counts the ${days} days from 1 April</span>`));
        for (const r of rows.slice(1)) assert.doesNotMatch(r, /bp-row-note/, 'a whole period carries no note');
    });
});

describe('a figure typed from the payslip keeps the estimate beside it (C6)', () => {
    test('one the device would not keep is marked so, until a save of it lands', () => {
        els.bpModeCompute.checked = false; els.bpModeManual.checked = true; els.bpManualAmt.value = '402.75'; els.bpManualAmt.dataset = {}; cardEvent('input', true);
        const marked = () => els.bpManualAmt.dataset.notKept;
        _dropWrites.add(bpKey(TY));
        try { calcBackPay(); assert.equal(marked(), '1'); } finally { _dropWrites.delete(bpKey(TY)); }
        calcBackPay();
        assert.equal(marked(), undefined);
    });
    test('the estimate is the one accrual — the lump compute mode shows — and the typed figure is still the lump', () => {
        const worked = calcBackPay();
        assert.equal(worked.state, 'computed');
        assert.equal(els.bpLedger.hidden, true, 'compute mode shows no part 4 rows');
        const exp = expectedLump().total;
        assert.ok(Math.abs(worked.bpAmount - exp) < 0.005);

        els.bpModeCompute.checked = false;
        els.bpModeManual.checked = true;
        els.bpManualAmt.value = '402.75';
        const typed = calcBackPay();
        assert.equal(typed.state, 'manual');
        assert.equal(typed.bpAmount, 402.75, 'the typed figure is the lump the take-home adds, exactly as before');
        assert.equal(els.bpLedger.hidden, false);
        const fmt2 = (/** @type {number} */ n) => `£${n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        assert.equal(els.bpLedgerEst.textContent, fmt2(exp), 'the estimate row is not the window’s accrual');
        assert.equal(els.bpLedgerPayslip.textContent, '£402.75');
        const gap = Math.round((exp - 402.75) * 100) / 100;
        assert.ok(gap > 0, 'premise: the typed figure is below the estimate');
        assert.equal(els.bpLedgerDiff.textContent, `${fmt2(gap)} less`);
        assert.equal(els.bpLedgerHint.textContent,
            `Your payslip’s back pay is ${fmt2(gap)} less than the estimate. Check you added every back-pay line. If you did, and the gap is more than a few pounds, ask Resources or your manager.`
            + ` ${WINDOW.length} payslips have no hours saved, so the estimate counts only the rise on their basic pay and London Allowance, and may be low.`);
        assert.match(els.bpManualHint.textContent, /^Add together every back-pay line on your 28 August 2026 payslip\. It may be split across basic pay, overtime, RDW and London Allowance\.$/);
        assert.equal(els.backPayRows.innerHTML, '', 'compute-mode breakdown rows lingered under a typed figure');
        runCalcBackPay();
        assert.equal(bpState().state, 'manual', '_bp did not keep the state');
        assert.equal(bpState().amount, 402.75);
        assert.deepEqual([bpState().fromPayslip, bpState().missing], [true, 0], 'a payslip’s own figure is not told to fill in hours');
    });

    test('with no rate pair to price it (needs-rate), the estimate row reads "—" and no difference is worked out', () => {
        try {
            openCard({ viewed: VIEW_25, mode: 'manual' });
            setGrade('ces');
            els.oldRate.value = '';                           // CES 2025/26's old rate: not on record, not typed
            els.bpManualAmt.value = '1,500.00';
            const out = calcBackPay();
            assert.equal(out.state, 'manual', 'premise: the 2025/26 payslip is in hand, so the typed figure is the lump');
            assert.equal(out.bpAmount, 1500);
            assert.equal(els.bpLedger.hidden, false);
            assert.equal(els.bpLedgerEst.textContent, '—', 'an estimate was shown with no hourly-rate pair to price it');
            assert.equal(els.bpLedgerDiff.textContent, '—');
            assert.equal(els.bpLedgerHint.textContent, 'There’s no estimate to compare it with.');
        } finally { setGrade('cea'); }
    });

    test('an estimate missing payslips says it may be low — counted on basic pay alone, or not read at all', () => {
        // No hours saved on any window payslip: every one counts the rise on basic pay and London Allowance only.
        openCard({ mode: 'manual' });
        els.bpManualAmt.value = '900.00';
        calcBackPay();
        assert.match(els.bpLedgerHint.textContent, new RegExp(`${WINDOW.length} payslips have no hours saved, so the estimate counts only the rise on their basic pay and London Allowance, and may be low\\.$`));
        // One payslip's hours entered except one; and one damaged, so it cannot be read.
        for (const p of WINDOW) _ls.set(periodKey(p.num), JSON.stringify({ otH: 1 }));
        _ls.delete(periodKey(WINDOW[1].num));
        _ls.set(periodKey(WINDOW[2].num), '{not json');
        calcBackPay();
        assert.match(els.bpLedgerHint.textContent, /1 payslip has no hours saved, so the estimate counts only the rise on its basic pay and London Allowance, and may be low\. The estimate may be too low: 1 saved payslip couldn’t be read\.$/);
        // Every payslip entered and read: no caution.
        _ls.set(periodKey(WINDOW[1].num), JSON.stringify({ otH: 1 }));
        _ls.set(periodKey(WINDOW[2].num), JSON.stringify({ otH: 1 }));
        calcBackPay();
        assert.doesNotMatch(els.bpLedgerHint.textContent, /may be low|too low/);
    });

    test('nothing typed: no rows', () => {
        openCard({ mode: 'manual' });
        els.bpManualAmt.value = '';
        const out = calcBackPay();
        assert.equal(out.state, 'manual-empty');
        assert.equal(els.bpLedger.hidden, true);
    });

    test('the difference in words — never a bare minus sign', () => {
        assert.deepEqual(bpDifference(551.21, 402.75)?.short, '£148.46 less');
        assert.equal(bpDifference(400, 412)?.short, '£12.00 more');
        assert.doesNotMatch(/** @type {any} */ (bpDifference(400, 412)).sentence, /Check you added|Resources/, 'only a lower figure suggests a missed line');
        assert.equal(bpDifference(400, 400.004)?.short, 'the same');
        assert.equal(bpDifference(null, 400), null);
        assert.equal(bpDifference(0, 400), null);
    });

    // NO ESTIMATE IS NEVER £0 (the ledger's header): a window that accrued nothing has none, so its row reads "—".
    test('a window that accrued nothing has no estimate, never one of £0.00', () => {
        const nothing = { rows: [], total: 0, inWindow: 5, employed: 0, entered: 0, missing: [], skipped: [], unread: 0 };
        assert.equal(ledgerEstimate(nothing).estimate, null);
        assert.equal(ledgerEstimate({ ...nothing, total: 16.42 }).estimate, 16.42);
        assert.equal(ledgerEstimate(null).estimate, null);
    });

    // Promoted out of a grade with rates part-way through the award: the estimate leaves those payslips out, and part 4 says so as part 2 does.
    test('payslips the estimate leaves out for want of a rate are said beside the difference', () => {
        const est = { rows: [], total: 300, inWindow: 5, employed: 5, entered: 5, missing: [], skipped: [], unread: 0, unpriced: 1 };
        const payday = WINDOW[0].payday;
        renderBpLedger({ ...ledgerEstimate(est), payslip: 402.75, payday });
        assert.equal(els.bpLedgerHint.textContent, 'Your payslip’s back pay is £102.75 more than the estimate. The estimate leaves out 1 payslip worked in a grade this calculator has no rates for.');
        renderBpLedger({ ...ledgerEstimate({ ...est, unpriced: 0 }), payslip: 402.75, payday });
        assert.doesNotMatch(els.bpLedgerHint.textContent, /leaves out/);
    });
});

describe('the card reports what it shows on every path, and keeps it (state)', () => {
    test('an empty window is its own state, never "computed" — the "Coming up" row reads it', (t) => {
        // Before the award year's first payslip is paid, nothing is owed yet: today caps the window.
        t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 2, 1, 9) });
        openCard();
        const out = calcBackPay();
        assert.equal(out.state, 'empty-window');
        assert.deepEqual([out.bpAmount, out.bpPNum, out.missing], [0, 0, 0], 'no lump lands on any payslip, and none is named');
        assert.match(els.backPayNotice.textContent, /^ℹ️ Nothing to backdate yet/, 'told they started after the award: they did not');
        assert.equal(els.backPayNotice.hidden, false, 'and it is on the screen');
        assert.equal(els.backPayTotal.style.display, 'none');
        runCalcBackPay();
        assert.equal(bpState().state, 'empty-window', '_bp did not keep the state');
    });

    test('computed, with the payslips the card names as missing hours counted for the banner (C11)', () => {
        const none = calcBackPay();
        assert.equal(none.missing, WINDOW.length, 'no hours saved: every window payslip is named');
        assert.match(els.backPayTotalBasis.textContent, / entered · payslips with no hours count basic pay and London Allowance only · /);
        // A payslip opened and saved with NOTHING in it holds no hours either: still named, never "entered".
        _ls.set(periodKey(WINDOW[1].num), JSON.stringify({ otH: 0, otM: 0, pension: 147.36 }));
        assert.equal(calcBackPay().missing, WINDOW.length, 'a payslip saved with no hours was counted as entered');
        // The sentence agrees with how many payslips it names, and is not written once every one has hours.
        const says = () => { calcBackPay(); return els.backPayNotice.innerHTML; };
        for (const p of WINDOW.slice(2)) _ls.set(periodKey(p.num), JSON.stringify({ otH: 1 }));
        assert.match(says(), /— those payslips count the rise .* weekends on them, fill them in on the calculator/, 'two are named');
        _ls.set(periodKey(WINDOW[1].num), JSON.stringify({ otH: 1 }));
        assert.match(says(), /— that payslip counts the rise .* weekends on it, fill it in on the calculator/, 'one payslip read as a list');
        _ls.set(periodKey(WINDOW[0].num), JSON.stringify({ otH: 1 }));
        const all = calcBackPay();
        assert.equal(all.missing, 0);
        assert.doesNotMatch(els.backPayNotice.innerHTML, /No hours are saved|Couldn’t read/, 'a warning about payslips, with none to name');
        assert.match(els.backPayTotalBasis.textContent, new RegExp(`^From your payslips · ${WINDOW.length} of ${WINDOW.length} entered`));
        runCalcBackPay();
        assert.equal(bpState().state, 'computed');
        assert.equal(bpState().missing, 0);
    });

    test('the tax sentence says "as pay on that one payslip", never "in full" (C8)', () => {
        calcBackPay();
        assert.equal(els.backPayNotice.hidden, false, 'written, and nobody can see it');
        assert.doesNotMatch(els.backPayNotice.innerHTML, /in full/);
        assert.match(els.backPayNotice.innerHTML, /taxed as pay on that one payslip, so its tax depends on your pay for the year so far\. <a class="bp-ytd-link" href="\.\/paycalc\.html\?payday=2026-08-28#payslipCard">Year to Date ›<\/a>/);
    });
});

// A MEMBER WHO STARTED AFTER THE AWARD'S WINDOW (paycalc-2-17)
describe('a member who started after the award\'s window is told so, not "your payslip … yet"', () => {
    // @guards contracted-hours-pro-rated
    test('every window payslip before their start: the joined-after state', () => {
        openCard();
        _members.push({ name: 'Z. Member', role: 'CEA', startDate: new Date(AWARD_FROM.getTime() + 23 * 864e5) });
        const out = calcBackPay();
        assert.equal(out.bpAmount, 0);
        const story = els.bpAwardScope.innerHTML;
        assert.equal(out.state, 'joined-after');
        assert.match(story, /paid on the <strong>/, 'they had no such payslip — it is "the", not "your"');
        assert.doesNotMatch(story, /backdated months/, 'the exclusion is not theirs to know: nothing is backdated for them');
        assert.doesNotMatch(story, /your <strong>/);
        assert.match(story, /You started after the period it covers, so there is nothing to backdate for you\./);
        assert.doesNotMatch(story, /\byet\b/, '"yet" promises a lump that will never come');
        assert.match(els.backPayNotice.textContent, /You started after the period this award covers/);
    });

    test('a member who started INSIDE the window is priced as usual (the control)', () => {
        openCard();
        _members.push({ name: 'Z. Member', role: 'CEA', startDate: new Date(WINDOW[2].start.getTime() + 2 * 864e5) });
        const out = calcBackPay();
        assert.ok(out.bpAmount > 0);
        assert.equal(out.state, 'computed');
        assert.match(els.bpAwardScope.innerHTML, /your <strong>.*not one of the backdated months/s);
    });
});

// THE ROLE AT THE TIME (owner decision). The page admits a member by the grade held on the days it shows, so a member
// can reach this card whose award months were all under a role with no rates. The card once priced a manager's "back
// pay" at the CEA award — a guess. `awardGrade` now refuses (and `awardRatesFor` answers null for an unknown grade).
describe('an award whose months were all under a role with no rates is refused, never priced as CEA\'s', () => {
    test('no lump, nothing offered for the take-home, and the card says why', () => {
        openCard();
        _members.push({ name: 'Z. Member', role: 'Management' });   // even with CEA chosen by hand (openCard)
        const out = calcBackPay();
        assert.deepEqual(out, { bpAmount: 0, bpPNum: 0, bpIsEstimate: false, bpIncluded: false, state: 'no-figures', missing: 0 });
        assert.equal(els.backPayTotal.style.display, 'none', 'no total shown');
        assert.equal(els.backPayPeriodWrap.style.display, 'none', 'no payslip of theirs to choose');
        assert.match(els.backPayNotice.textContent, /No back pay estimate: in the months the 2026\/27 award covers, the roster lists you in a grade this calculator has no rates for\./);
    });
    test('a card last drawn for a priced year keeps no rate and no £ once it shows the unpriced one', () => {
        // The route the member takes: the card was drawn for a CEA year (story £, rates on record,
        // the estimate note), then the payslip on screen moves to a year whose award months were
        // under a role with no rates. Every surface that states a rate or a £ must be rewritten or
        // hidden — the total alone was, and CEA's rate and "Yours is roughly £…" stayed (invariant 13).
        openCard();
        _members.push({ name: 'Z. Member', role: 'CEA' });
        assert.ok(calcBackPay().bpAmount > 100, 'precondition: the CEA year is priced');
        assert.equal(els.backPayTotal.style.display, 'block', 'precondition: the tile showed the CEA £');
        assert.notEqual(els.bpRatesLine.style.display, 'none', 'precondition: the rates on record were shown');
        els.bpEstimateNote.style.display = 'block';
        for (const id of ['bpRateField', 'bpLondonField', 'bpRisePctField', 'bpOrderWarn']) els[id].style.display = '';

        _members[0].role = 'Management';
        const out = calcBackPay();
        assert.equal(out.bpAmount, 0);
        assert.doesNotMatch(els.bpAwardScope.innerHTML, /£/, 'the story carried a £');
        assert.equal(els.backPayTotal.style.display, 'none', 'the tile still showed the CEA £');
        assert.match(els.bpAwardScope.innerHTML, /2026\/27 pay award/, 'the award facts alone remain');
        for (const id of ['bpRatesLine', 'bpEstimateNote', 'bpRateField', 'bpLondonField', 'bpRisePctField', 'bpOrderWarn']) {
            assert.equal(els[id].style.display, 'none', `#${id} still showed another grade’s rate or estimate`);
        }
    });

    test('…and no choice of where the figure comes from, nor a box for it: a figure typed there would reach nothing', () => {
        openCard({ mode: 'manual' });
        _members.push({ name: 'Z. Member', role: 'Management' });
        calcBackPay();
        const shown = () => ({ choice: !els.bpModeRow.hidden, box: !els.bpManualWrap.hidden, rates: els.bpComputeFields.style.display !== 'none' });
        assert.deepEqual(shown(), { choice: false, box: false, rates: false });
        _members[0].role = 'CEA';                                 // a year of theirs the card can price
        calcBackPay();
        assert.deepEqual(shown(), { choice: true, box: true, rates: false }, 'back, in the mode they were in');
    });
});

// BACK PAY NEVER REACHES THE HOLIDAY PREMIUM (invariant 5; contracts-b-6 part b).
// The premium estimate prices every payslip of the year at the SETTLED rate, which already carries
// the award; the lump's premium share is that same uplift, so feeding it in as well would count it
// twice (by 7.69% of the lump's premium share). The only guard was structural — `calcHPP()` takes no argument —
// and nothing failed if a back-pay figure reached the estimate. This runs the REAL card first, with a
// lump that HAS a premium share, ticked into the take-home and saved, then the REAL estimate.
const { calcHPP } = await import('../paycalc-hpp.js');
const { _varPayForPeriod } = await import('../paycalc-hpp-reads.js');
const { HPP_FRACTION } = await import('../paycalc-calc.js');
const { hppEstKey } = await import('../paycalc-migrations.js');
const { settledRateFor } = await import('../paycalc-settings.js');

describe('back pay never reaches the holiday premium (invariant 5)', () => {
    test('a computed, ticked and saved lump leaves the premium estimate exactly where the hours put it', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: IN_2026_27 });   // a first visit works the lump out only for today's award
        openCard();
        const hours = { otH: 10, otM: 0 };                    // premium hours, so the lump has a premium share
        for (const p of WINDOW) _ls.set(periodKey(p.num), JSON.stringify(hours));
        const expected = (WINDOW.reduce((/** @type {number} */ s, /** @type {any} */ p) =>
            s + _varPayForPeriod(p, hours, settledRateFor(p, TY)), 0) * HPP_FRACTION).toFixed(2);

        calcHPP();
        assert.equal(_ls.get(hppEstKey(TY)), expected, 'precondition: with no back pay, the estimate is the hours\' own');

        prefillBackPay();
        els.bpIncludeTick.checked = true;
        cardEvent('change', true);                            // the member ticks it into the take-home
        const out = calcBackPay();
        // The lump's premium share, priced by the card's own pure accrual (calcBackPay no longer returns it).
        const auth = resolveAuthoritativeRates(TY, awardRatesFor('cea', TY.label));
        const premiumShare = WINDOW.reduce((/** @type {number} */ s, /** @type {any} */ p) => s + _accrueBackPayPeriod({
            effContr: getEffectiveContr(p), proRateFactor: getProRateFactor(p), peer: 0,
            rateDiff: /** @type {number} */ (auth.newRateInput) - /** @type {number} */ (auth.oldRate),
            londonDiff: /** @type {number} */ (auth.newLondon) - /** @type {number} */ (auth.oldLondon),
            windowFactor: awardWindowFactor(p, _awardBackdateDate(TY)), hours: _decodeHours(p, hours),
        }).varPay, 0);
        assert.ok(premiumShare > 0 && out.bpAmount > 0, 'precondition: the lump carries a premium share that could leak');
        assert.ok(out.bpIncluded && _ls.has(bpKey(TY)), 'precondition: ticked, and saved');

        calcHPP();
        assert.equal(_ls.get(hppEstKey(TY)), expected, 'the premium estimate took in the back-pay lump');
    });
});

// A SAVED CARD STORAGE WOULD NOT READ IS NOT "NOTHING SAVED" (paycalc-unread.js rule 1).
// `restoreBpState` read the year's saved card with a plain `lsGet`, which answers null for a refused read
// exactly as for nothing saved. So `syncBackPayForViewedYear` — what the coordinator runs on every change of
// payslip — prefilled the DEFAULT card, and the recompute after it, its own read of the key now working,
// found the saved card there and stored the default figures and an UNTICKED lump over it: the member's own
// figure and their tick into the take-home, gone. Driven through that entry point, with storage refusing
// the one read and then working, and every write recorded.
describe('a saved card storage would not read is held, never prefilled and saved over', () => {
    const MINE = { year: TY.label, grade: 'cea', mode: 'manual', pct: '', oldR: '', newR: '', oldL: '', newL: '',
        manual: '612.40', paidIn: String(PAID_IN), inc: '1' };

    test('the refused read writes nothing and tells the coordinator; the next sync restores the member\'s card', () => {
        openCard();
        const blob = JSON.stringify(MINE);
        _ls.set(bpKey(TY), blob);
        cardEvent('change', true);                            // this year has been changed in the page view, as a member would
        _writes.length = 0;
        _refuseOnce.add(bpKey(TY));                          // storage refuses the restore's read, then works
        assert.equal(syncBackPayForViewedYear(), false, 'the refusal was taken for "nothing saved"');
        assert.equal(_ls.get(bpKey(TY)), blob, 'the default card was saved over the member’s own');
        assert.deepEqual(_writes.filter(([k]) => k === bpKey(TY)), [], 'nothing is written for a card nobody read');
        calcBackPay();                                        // a recompute while unread (opening the card, an edit)
        assert.equal(_ls.get(bpKey(TY)), blob, 'a later recompute saved the card over the unread one');

        assert.equal(syncBackPayForViewedYear(), true, 'Try again: the read works');
        assert.equal(els.bpManualAmt.value, '612.40', 'the member’s own figure is back on the card');
        assert.equal(els.bpIncludeTick.checked, true, 'and their tick into the take-home');
        const st = bpState();
        assert.equal(st.amount, 612.40);
        assert.equal(st.included, true);
    });
});

// THE LINE-BY-LINE CHECK. Each case below is a guard the audit mutated with every paycalc suite staying green. Each
// names the mutation it kills; a case that cannot see its own premise says so first.

describe('a saved payslip\'s peer days are read as a NUMBER, as every other reader reads them (B1)', () => {
    test('text that is not a figure keeps that payslip\'s whole arrears in the lump', () => {
        // A backup made elsewhere can hold text. `"two" × 2 × rate` made the row NaN, `backPay > 0` dropped
        // it, and the payslip was in neither the skip warning nor the "No hours are saved" list: £114.38 of
        // the 2026/27 lump gone without a word (the audit's probe).
        const victim = WINDOW[2];
        _ls.set(periodKey(victim.num), JSON.stringify({ peer: 'two' }));
        const out = calcBackPay();
        const exp = expectedLump();
        assert.ok(Math.abs(out.bpAmount - exp.total) < 0.005,
            `the card returned £${out.bpAmount.toFixed(2)} for a window worth £${exp.total.toFixed(2)}`);
        assert.ok(els.backPayRows.innerHTML.includes(fd(victim.payday)), 'that payslip’s row is missing from the breakdown');
    });

    // …and a figure IS counted (test audit, 22 Dec 2026). The rule was pinned on the pure accrual alone; the line
    // that hands it the saved days could answer 0 with every pay suite green, and a member's Peer Training
    // arrears were then missing from the lump with nothing on the card to say so.
    test('saved Peer Training days are in the lump: 2 hours a day at the rise', () => {
        const without = calcBackPay().bpAmount;
        _ls.set(periodKey(WINDOW[2].num), JSON.stringify({ peer: 2 }));
        const out = calcBackPay();
        // 2 days × 2 hours × the £0.746 rise = £2.98, on a whole payslip of the window.
        assert.equal((out.bpAmount - without).toFixed(2), '2.98', `the two days added £${(out.bpAmount - without).toFixed(2)}`);
    });
});

describe('a payslip whose saved hours cannot be read is NAMED, never dropped silently (N5)', () => {
    test('damaged text: the lump says it may be too low, and which payslip', () => {
        const victim = WINDOW[3];
        _ls.set(periodKey(victim.num), '{"otH": 4, ');          // damaged
        const out = calcBackPay();
        assert.ok(out.bpAmount > 0, 'premise: the rest of the window still prices');
        assert.match(els.backPayNotice.innerHTML, /Couldn’t read 1 saved payslip \(/);
        assert.ok(els.backPayNotice.innerHTML.includes(fd(victim.payday)), 'the unreadable payslip is not named');
        assert.match(els.backPayNotice.innerHTML, /may be too low.* Open that payslip on the calculator and enter the hours again/);
        // A read the phone REFUSED: the hours are still there, so nobody is told to type them again.
        _ls.delete(periodKey(victim.num));
        _refuseOnce.add(periodKey(victim.num));
        calcBackPay();
        assert.match(els.backPayNotice.innerHTML, /Couldn’t read 1 saved payslip.* Open that payslip on the calculator to load it again, then check again\./);
    });
});

describe('"No hours are saved" names only the member\'s own payslips (M06)', () => {
    test('a joiner is never asked to fill payslips from before they started', () => {
        _members.push({ name: 'Z. Member', role: 'CEA', startDate: new Date(WINDOW[2].start.getTime() + 2 * 864e5) });
        calcBackPay();
        const notice = els.backPayNotice.innerHTML;
        assert.match(notice, /No hours are saved for/, 'premise: the window is empty, so the line is written');
        assert.ok(notice.includes(fd(WINDOW[2].payday)), 'the joining payslip is theirs, and empty');
        for (const before of [WINDOW[0], WINDOW[1]]) {
            assert.ok(!notice.includes(fd(before.payday)), `asked to fill the ${fd(before.payday)} payslip, from before they started`);
        }
    });
});

// THE ORDER WARNING (B4, M07). The card says each fact once: an inverted RATE pair is said by the story and
// the notice ('rate-order'), so `#bpOrderWarn` is only for an inverted LONDON pair beside a good rate pair —
// the one case where the lump is priced, without its London part, and nothing else says so. A settled award
// locks London, so the case is a year flagged as accepted (restored below).
describe('the order warning is for a London pair typed the wrong way round, and says nothing twice (B4)', () => {
    /** Price a flagged year from four typed boxes. @param {string[]} four old/new rate, old/new London */
    function typed([oR, nR, oL, nL]) {
        TY.rateUnconfirmed = true;
        try {
            Object.assign(els.oldRate, { value: oR }); Object.assign(els.newRateInput, { value: nR });
            Object.assign(els.oldLondon, { value: oL }); Object.assign(els.newLondon, { value: nL });
            els.bpRisePct.value = '';
            return calcBackPay();
        } finally { delete TY.rateUnconfirmed; }
    }

    test('London inverted, rates fine: the lump is priced and the warning says London is left out', () => {
        const out = typed(['20.00', '21.00', '280.00', '270.00']);
        // Priced on the £1.00 rise alone — the inverted London pair contributes nothing, never a negative step.
        const rateOnly = expectedLump({ rates: { rateDiff: 1, londonDiff: 0 } }).total;
        assert.ok(rateOnly > 100, 'premise: the rate pair prices a lump');
        assert.ok(Math.abs(out.bpAmount - rateOnly) < 0.005, `£${out.bpAmount.toFixed(2)}, not the rate's own £${rateOnly.toFixed(2)}`);
        assert.equal(els.bpOrderWarn.style.display, 'block', 'the London part dropped out with nothing said');
    });

    test('rates inverted: the story and the notice say it, and the warning does not say it again', () => {
        const out = typed(['21.00', '20.00', '270.00', '280.00']);
        assert.equal(out.bpAmount, 0);
        assert.match(els.backPayNotice.textContent, /the new rate must be higher than the old one/);
        assert.equal(els.bpOrderWarn.style.display, 'none', 'the same fact, said three times');
    });

    test('both inverted: the rate fact is said once, by the story and the notice', () => {
        typed(['21.00', '20.00', '280.00', '270.00']);
        assert.equal(els.bpOrderWarn.style.display, 'none');
    });

    test('EQUAL rates are no rise, so the London part alone is never the lump; a blank or equal London pair adds nothing', () => {
        const same = typed(['21.00', '21.00', '270.00', '280.00']);
        assert.deepEqual([same.bpAmount, same.state], [0, 'rate-order'], 'the London arrears alone were offered as the lump');
        assert.equal(els.backPayNotice.textContent, '⚠ No figure yet: the new rate must be higher than the old one, and the London Allowance part alone would leave out most of your lump sum.');
        typed(['21.00', '21.00', '280.00', '270.00']);
        assert.equal(els.bpOrderWarn.style.display, 'none', 'no lump is priced, so nothing was left out of one');
        const rateOnly = expectedLump({ rates: { rateDiff: 1, londonDiff: 0 } }).total;
        for (const [oL, nL] of [['', '280.00'], ['280.00', ''], ['280.00', '280.00']]) {
            const out = typed(['20.00', '21.00', oL, nL]);
            assert.ok(Math.abs(out.bpAmount - rateOnly) < 0.005, `London ${oL || 'blank'} → ${nL || 'blank'}: £${out.bpAmount.toFixed(2)}, not the rate’s own £${rateOnly.toFixed(2)}`);
            assert.doesNotMatch(els.backPayTotalBasis.textContent, /London Allowance £/, 'the tile named a London rise there is none of');
            assert.equal(els.bpOrderWarn.style.display, 'none', 'a blank or equal pair was called swapped');
        }
    });

    test('both the right way round: no warning — nor for an equal London pair, which leaves nothing out', () => {
        typed(['20.00', '21.00', '270.00', '280.00']);
        assert.equal(els.bpOrderWarn.style.display, 'none');
        typed(['20.00', '21.00', '280.00', '280.00']);
        assert.equal(els.bpOrderWarn.style.display, 'none', 'an award that leaves London alone was called swapped');
    });
});

// ONE CLOCK FOR "IS THE LUMP ON THE PAYSLIP" (D7). The result card's banner says "is on this payslip" from
// the payslip's CUT-OFF (`payslipMayBeInHand`); the card's notice said tax "come[s] off" it until payday.
describe('the notice\'s tense follows the payslip in the member\'s hand, as the banner does (D7)', () => {
    const PAID = /** @type {any} */ (PERIODS.find(/** @param {any} p */ p => p.num === PAID_IN));
    const BETWEEN = new Date(PAID.cutoff.getTime() + 3600e3);   // after the cut-off, before payday

    test('premise: there is time between that payslip\'s cut-off and its payday', () => {
        assert.ok(BETWEEN < PAID.payday);
    });

    test('worked out: from the cut-off, the lump WAS taxed on that payslip', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: BETWEEN });
        openCard();
        calcBackPay();
        assert.match(els.backPayNotice.innerHTML, /The lump was taxed as pay on that one payslip, so its tax depends on your pay for the year so far\./);
        assert.match(els.bpAwardScope.innerHTML, /was paid on .* came as one lump on that payslip\. That payslip already paid the new rate/,
            'the story above the notice still spoke in the future tense on the payday clock');
    });

    test('typed from the payslip: the same', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: BETWEEN });
        openCard({ mode: 'manual' });
        els.bpManualAmt.value = '600.00';
        const out = calcBackPay();
        assert.equal(out.bpAmount, 600, 'premise: the payslip is in hand, so the typed figure is the lump');
        assert.match(els.backPayNotice.innerHTML, /The lump was taxed as pay on that one payslip/);
        assert.equal(out.state, 'manual');
        assert.match(els.backPayTotalAmt.textContent, /^£600\.00$/, 'the tile shows the typed figure');
        assert.match(els.backPayTotalBasis.textContent, /^From your 28 August 2026 payslip$/);
    });

    test('before the cut-off it is still to come', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(PAID.cutoff.getTime() - 864e5) });
        openCard();
        calcBackPay();
        assert.match(els.backPayNotice.innerHTML, /The lump is taxed as pay on that one payslip/);
        assert.match(els.bpAwardScope.innerHTML, /is paid on .* comes as one lump on that payslip\. That payslip already pays the new rate, so it is not one of the backdated months\./);
    });
});

describe('a saved manual choice for a payslip not yet in hand works the lump out instead (M15)', () => {
    test('the choice falls back to compute, and the lump is priced rather than left at £0', (t) => {
        const PAID = /** @type {any} */ (PERIODS.find(/** @param {any} p */ p => p.num === PAID_IN));
        t.mock.timers.enable({ apis: ['Date'], now: new Date(PAID.cutoff.getTime() - 864e5) });
        openCard({ mode: 'manual' });
        const out = calcBackPay();
        assert.equal(els.bpModeCompute.checked, true, 'a manual choice stayed on a payslip nobody holds');
        assert.ok(Math.abs(out.bpAmount - expectedLump().total) < 0.005,
            `the lump was £${out.bpAmount.toFixed(2)} behind a disabled choice, not the window's £${expectedLump().total.toFixed(2)}`);
    });
});

describe('a damaged saved card is reset ALOUD in manual mode too (M10)', () => {
    test('the "enter from your payslip" path carries the warning', () => {
        openCard({ mode: 'manual' });
        els.bpManualAmt.value = '600.00';
        _ls.set(bpKey(TY), '"hello"');
        assert.equal(restoreBpState(), false);
        const out = calcBackPay();
        assert.equal(out.bpAmount, 600, 'premise: the manual path ran');
        assert.match(els.backPayNotice.innerHTML, /couldn’t be read and were reset/);
        cardEvent('change', true);                            // leave the module as later cases expect
    });
});

// TWO TABS ON ONE CARD (B3). A tab recomputes without anybody touching it (its storage listener re-prices
// when another tab saves an hour), and every recompute saved the whole card from its own screen — so the
// tick a member put on in tab B was written back off by tab A, untouched.
describe('another tab\'s newer save of the card is adopted, never written over (B3)', () => {
    const BASE = { year: TY.label, grade: 'cea', mode: 'compute', pct: '', oldR: '', newR: '', oldL: '', newL: '',
        manual: '', paidIn: '', inc: '' };

    test('a recompute in the untouched tab keeps the other tab\'s tick — on screen, in the take-home and in storage', () => {
        _ls.set(bpKey(TY), JSON.stringify(BASE));
        syncBackPayForViewedYear();                            // this tab loads: tick off
        assert.equal(bpState().included, false, 'premise');
        _ls.set(bpKey(TY), JSON.stringify({ ...BASE, inc: '1' }));   // the OTHER tab ticks it
        runCalcBackPay();                                      // this tab's storage listener re-prices
        assert.equal(JSON.parse(_ls.get(bpKey(TY))).inc, '1', 'the untouched tab wrote the tick back off');
        assert.equal(els.bpIncludeTick.checked, true, 'the newer save was not adopted on screen');
        assert.equal(bpState().included, true, 'the take-home still left out the lump the member opted into');
    });

    test('CONTROL: a change made in THIS tab after the other tab\'s save is the latest act, and is saved', () => {
        _ls.set(bpKey(TY), JSON.stringify({ ...BASE, inc: '1' }));
        syncBackPayForViewedYear();
        _ls.set(bpKey(TY), JSON.stringify({ ...BASE, inc: '1', paidIn: String(PAID_IN) }));   // the other tab
        els.bpIncludeTick.checked = false;                     // this tab's member unticks it
        cardEvent('change', true);
        calcBackPay();
        assert.equal(JSON.parse(_ls.get(bpKey(TY))).inc, '', 'this tab’s own untick was thrown away');
        assert.equal(els.bpIncludeTick.checked, false);
    });

    test('a save REMOVED in another tab is not written back by a mere recompute', () => {
        _ls.set(bpKey(TY), JSON.stringify({ ...BASE, inc: '1' }));
        syncBackPayForViewedYear();
        cardEvent('change', true);                             // touched earlier in this page view…
        calcBackPay();                                         // …and saved
        _ls.delete(bpKey(TY));                                 // the other tab clears the pay data
        calcBackPay();
        assert.equal(_ls.has(bpKey(TY)), false, 'the cleared card came back from a tab nobody touched');
    });

    // The save was recorded as seen without being read back, so a write storage did not keep left the
    // OLDER card there, and the next recompute adopted it as another tab's — the tick, and the lump, came back.
    test('a save storage did not keep is not taken for another tab\'s: the member\'s untick stays', () => {
        _ls.set(bpKey(TY), JSON.stringify({ ...BASE, inc: '1' }));
        syncBackPayForViewedYear();
        assert.equal(bpState().included, true, 'premise');
        _dropWrites.add(bpKey(TY));                            // storage stops keeping this key
        try {
            els.bpIncludeTick.checked = false;                 // the member unticks it
            cardEvent('change', true);
            runCalcBackPay();
            runCalcBackPay();                                  // any later recompute (an hours autosave)
            assert.equal(els.bpIncludeTick.checked, false, 'the tick came back by itself');
            assert.equal(bpState().included, false, 'the lump rejoined the take-home with nothing said');
        } finally { _dropWrites.clear(); }
        runCalcBackPay();                                      // storage works again: the untick is saved
        assert.equal(JSON.parse(_ls.get(bpKey(TY))).inc, '');
    });
});

// A CHANGE OF YEAR ON SCREEN (test audit, 22 Dec 2026). The tick is ONE checkbox shared by every award year, and the
// amount source one pair of radios. A year with nothing saved must not inherit the last year's tick — a lump never
// opted into — and a PRIOR award opens on "Enter the amount from your payslip" (owner decision, `_defaultBpMode`),
// claiming nothing until a figure is typed. Both lines could be deleted with every pay suite green. Through
// `syncBackPayForViewedYear`, which is what the coordinator runs on every change of payslip.
describe('changing the tax year on screen starts the card from THAT year', () => {
    const TY25 = PERIOD_CONFIG.TAX_YEARS.find(/** @param {any} t */ t => t.label === '2025/26');
    const LAST25 = /** @type {any} */ (PERIODS.filter(/** @param {any} p */ p => p.num - 48 >= TY25.first && p.num - 48 <= TY25.last).pop());

    test('a year with nothing saved is not ticked into the take-home, and a past award asks for the payslip’s figure', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 10, 10) });   // 10 Nov 2026: 2026/27 is today's
        _ls.set(bpKey(TY), JSON.stringify({ year: TY.label, grade: 'cea', mode: 'compute', pct: '', oldR: '', newR: '',
            oldL: '', newL: '', manual: '612.40', paidIn: '', inc: '1' }));
        assert.equal(syncBackPayForViewedYear(), true);
        assert.equal(els.bpIncludeTick.checked, true, 'premise: 2026/27 is ticked into the take-home');
        assert.equal(bpState().included, true);

        els.periodSelect.value = String(LAST25.num);          // the member opens a 2025/26 payslip
        assert.equal(syncBackPayForViewedYear(), true);
        assert.equal(els.bpIncludeTick.checked, false, '2025/26 inherited the tick 2026/27 was given');
        assert.equal(bpState().included, false);
        assert.equal(els.bpModeManual.checked, true, 'an award already paid opens on the payslip’s own figure');
        assert.equal(bpState().amount, 0, 'nothing typed, so nothing claimed');
        els.bpManualAmt.value = '4o2';                        // no figure, so the kept one: none, never 2026/27's
        cardEvent('input', true); cardEvent('change', true);
        assert.equal(calcBackPay().bpAmount, 0, '2025/26 kept the figure typed for 2026/27');
        els.bpManualAmt.value = '';
        cardEvent('input', true); cardEvent('change', true); calcBackPay();

        els.periodSelect.value = String(YEAR_PERIODS[6].num); // …and back
        syncBackPayForViewedYear();
        assert.equal(els.bpIncludeTick.checked, true, '2026/27’s own saved tick comes back');
        assert.equal(els.bpModeCompute.checked, true);
    });

    test('back to a year with nothing saved, from one saved and ticked: neither the tick nor the figure comes too', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 10, 10) });
        openCard();
        _ls.set(bpKey(TY25), JSON.stringify({ year: '2025/26', grade: 'cea', mode: 'manual', pct: '', oldR: '', newR: '', oldL: '', newL: '', manual: '612.40', paidIn: '', inc: '1' }));
        prefillBackPay();                                     // the boxes are 2026/27's
        els.periodSelect.value = String(LAST25.num); syncBackPayForViewedYear();
        assert.deepEqual([bpState().amount, bpState().included], [612.4, true], 'premise: 2025/26 is their own, ticked');
        els.periodSelect.value = String(YEAR_PERIODS[6].num); syncBackPayForViewedYear();
        assert.deepEqual([bpState().included, els.bpManualAmt.value], [false, ''], '£612.40 of last year went into this year’s take-home');
    });

    test('a year with no award on record is not priced from the rates of the year before', (t) => {
        const TY27 = /** @type {any} */ (PERIOD_CONFIG.TAX_YEARS.find((/** @type {any} */ x) => x.label === '2027/28'));
        const aug27 = /** @type {any} */ (PERIODS.find((/** @type {any} */ p) => p.num === 48 + TY27.first + 6));
        t.mock.timers.enable({ apis: ['Date'], now: aug27.payday.getTime() - 864e5 });
        openCard();
        syncBackPayForViewedYear();
        assert.ok(els.oldRate.value && els.newRateInput.value, 'premise: 2026/27’s own rates are in the boxes');
        els.periodSelect.value = String(aug27.num);
        syncBackPayForViewedYear();
        els.backPayPeriod.value = String(aug27.num); calcBackPay();   // the fake list is not rebuilt as the page's is
        // Once 2027/28's award is on record its own rates stand there instead.
        if (!awardRatesFor('cea', TY27.label)) assert.deepEqual([els.oldRate.value, els.newRateInput.value, bpState().amount], ['', '', 0]);
        else assert.notEqual(els.newRateInput.value, String(awardRatesFor('cea', TY.label)?.rate));
    });
});

// THE TAKE-HOME FOLLOWS THE £ (test audit, 22 Dec 2026). `_applyBpState` re-prices when the card's answer changed —
// and of its seven comparisons the AMOUNT's was the one no test moved alone: with it deleted, hours entered on a
// window payslip changed the card's lump and left the take-home on the old one.
describe('a lump that changes by pounds alone reaches the take-home', () => {
    test('the take-home is re-priced when the card’s answer changes, by pence or by the tick alone, and only then', () => {
        let told = 0;
        onBackPayChange(() => { told++; });
        try {
            for (const p of WINDOW) _ls.set(periodKey(p.num), JSON.stringify({ otH: 1 }));
            runCalcBackPay();
            const before = bpState().amount; told = 0;
            runCalcBackPay();
            assert.equal(told, 0, 'an unchanged card re-priced the take-home');
            _ls.set(periodKey(WINDOW[2].num), JSON.stringify({ otH: 2 }));   // one more hour of overtime: under £1
            runCalcBackPay();
            assert.ok(bpState().amount > before && bpState().amount - before < 1, 'premise: the lump moved by pence');
            assert.equal(told, 1, 'a change of pence never reached the take-home');
            els.bpIncludeTick.checked = true;
            runCalcBackPay();
            assert.deepEqual([told, bpState().included], [2, true], 'the tick alone never reached the take-home');
        } finally { onBackPayChange(() => {}); }
    });

    test('four more hours of overtime on one window payslip: £3.73 more, on the card and in the state', () => {
        for (const p of WINDOW) _ls.set(periodKey(p.num), JSON.stringify({ otH: 1 }));
        runCalcBackPay();
        const before = bpState();
        _ls.set(periodKey(WINDOW[2].num), JSON.stringify({ otH: 5 }));
        runCalcBackPay();
        const after = bpState();
        assert.deepEqual({ ...after, amount: 0 }, { ...before, amount: 0 }, 'premise: nothing but the £ changed');
        // 4 hours × the £0.746 rise × 1.25 = £3.73.
        assert.equal((after.amount - before.amount).toFixed(2), '3.73');
    });
});

// THE LUMP'S NON-PREMIUM SHARE (M25, M24). The rough Year to Date premium takes `awardLumpNonPremium` out of
// Taxable Pay; its header promises that with no premium pay it equals the card's lump TO THE PENNY, because
// both sum penny-rounded rows. And it refuses a rate pair the wrong way round rather than price it.
const { awardLumpNonPremium, accrueAwardWindow } = await import('../paycalc-backpay-accrual.js');
describe('the lump\'s non-premium share is the card\'s lump to the penny, with no premium pay', () => {
    const args = () => ({
        window: WINDOW, auth: resolveAuthoritativeRates(TY, awardRatesFor('cea', TY.label)), backdate: _awardBackdateDate(TY),
        effContr: getEffectiveContr, proRateFactor: getProRateFactor, peerDays: () => 0,
    });

    test('equal to the card\'s lump, and summed from penny-rounded rows', () => {
        // A joiner part-way through a payslip: their share of it accrues to a fraction of a penny, which
        // is what makes the rounding visible (a whole window of plain pay lands on exact pennies).
        _members.push({ name: 'Z. Member', role: 'CEA', startDate: new Date(WINDOW[3].start.getTime() + 5 * 864e5) });
        const share = awardLumpNonPremium(args());
        const out = calcBackPay();
        assert.ok(share != null && Math.abs(share - out.bpAmount) < 1e-6,
            `the share £${share} is not the card’s lump £${out.bpAmount}`);
        const raw = expectedLump({ round: false }).total;
        assert.ok(Math.abs(raw - out.bpAmount) > 1e-9, 'premise: the unrounded sum differs, or the rounding is not exercised');
    });

    // Invariant 13 on the one money surface without it: such a payslip counted at a CEA's hours times the rise.
    test('a payslip worked under a role with no rates is left out of the lump, and the card says so', () => {
        _members.push({ name: 'Z. Member', role: 'CEA' });
        const whole = calcBackPay().bpAmount;
        const { rows } = expectedLump();
        const after = (/** @type {number} */ from) => rows.slice(from).reduce((sum, r) => sum + r.row, 0);
        assert.ok(Math.abs(whole - after(0)) < 1e-6, 'premise: a CEA throughout');
        _members.pop();
        _members.push({ name: 'Z. Member', role: 'CEA', roleHistory: [{ role: 'Dispatcher', until: new Date(WINDOW[1].cutoff.getFullYear(), WINDOW[1].cutoff.getMonth(), WINDOW[1].cutoff.getDate()) }] });
        assert.ok(Math.abs(calcBackPay().bpAmount - after(2)) < 1e-6, 'two payslips as a Dispatcher were priced as a CEA\'s');
        assert.match(els.backPayNotice.innerHTML, /leave out 2 payslips worked in a grade this calculator has no rates for/);
    });

    test('a rate or London pair the wrong way round is refused, never priced', () => {
        const a = args();
        assert.equal(awardLumpNonPremium({ ...a, auth: { oldRate: 21, newRateInput: 20, oldLondon: 270, newLondon: 280 } }), null);
        assert.equal(awardLumpNonPremium({ ...a, auth: { oldRate: 20, newRateInput: 21, oldLondon: 280, newLondon: 270 } }), null);
        assert.ok(Number(awardLumpNonPremium({ ...a, auth: { oldRate: 20, newRateInput: 21, oldLondon: 270, newLondon: 270 } })) > 0, 'London left as it was is not the wrong way round');
    });

    // The premium and the year so far leave such a payslip out; back pay alone priced hours saved on it (27 Dec 2026).
    test('hours saved on a payslip from before the member started are owed no back pay', () => {
        const [before, first] = WINDOW;
        const run = (/** @type {any[]} */ window) => accrueAwardWindow({ window, rateDiff: 1, londonDiff: 0, backdate: null, proRateFactor: p => (p === before ? 0 : 1), priced: () => true,
            read: () => ({ data: { sunH: 8, sunM: 0 } }), effContr: p => (p === before ? 0 : 140), hours: () => ({ sunHrs: 8 }), now: new Date(2099, 0, 1) });
        const both = run([before, first]), one = run([first]);
        assert.ok(one.total > 0, 'premise: the employed payslip accrues');
        assert.deepEqual([both.total, both.rows.length, both.entered, both.employed, both.inWindow], [one.total, 1, 1, 1, 2]);
    });

    test('a payslip that cannot be priced is NAMED, and one storage refused is told apart from a damaged one', () => {
        // The two are put right differently: open it again, or enter its hours again (paycalc-unread.js → `skippedAdvice`).
        const [refused, damaged, broken] = WINDOW, warn = console.warn; console.warn = () => {};
        try {
            const out = accrueAwardWindow({ window: [refused, damaged, broken], rateDiff: 1, londonDiff: 0, backdate: null, proRateFactor: () => 1, priced: () => true,
                read: p => (p === broken ? { data: {} } : { error: true, unread: p === refused }), effContr: () => 140, hours: () => { throw new Error('not hours'); } });
            assert.deepEqual([out.skipped, out.total], [[refused.payday, damaged.payday, broken.payday], 0]);
            assert.equal(out.unread, 2, 'the one that was read and would not price is intact too: never "enter its hours again"');
        } finally { console.warn = warn; }
    });
});

// AN AWARD ANNOUNCED BUT NOT YET ON A PAYSLIP (M12, M13, M16, M17). Nothing reaches this path while no year
// carries `rateUnconfirmed`, so these are written now, against a year flagged for the case (restored), rather
// than on the day staff first see it (docs/PAYCALC_REFERENCE.md → "When the NEXT award is announced").
describe('a year flagged as accepted is priced as an ESTIMATE, from figures the member can correct', () => {
    /** Run `fn` with the 2026/27 award flagged as accepted and not yet paid. @param {() => void} fn */
    const flagged = (fn) => { TY.rateUnconfirmed = true; try { fn(); } finally { delete TY.rateUnconfirmed; } };

    test('the lump is returned as an estimate, with the "Pay rise %" field and the estimate note shown', () => flagged(() => {
        Object.assign(els.oldRate, { value: '20.00' }); Object.assign(els.newRateInput, { value: '21.00' });
        Object.assign(els.oldLondon, { value: '270.00' }); Object.assign(els.newLondon, { value: '280.00' });
        const out = calcBackPay();
        assert.ok(out.bpAmount > 0, 'premise: typed figures price a lump');
        assert.equal(out.bpIsEstimate, true, 'an unconfirmed award’s lump was handed on as a settled figure');
        assert.equal(els.bpRisePctField.style.display, '', 'the "Pay rise %" field is hidden for an unconfirmed award');
        assert.equal(els.bpEstimateNote.style.display, 'block', 'the estimate note is hidden for an unconfirmed award');
    }));

    test('CONTROL: a settled year hides both, and is not an estimate', () => {
        const out = calcBackPay();
        assert.equal(out.bpIsEstimate, false);
        assert.equal(els.bpRisePctField.style.display, 'none');
        assert.equal(els.bpEstimateNote.style.display, 'none');
    });

    test('…and still refreshes its own figure after another tab saves the same year’s card', () => flagged(() => {
        syncBackPayForViewedYear();                               // the card is on this year, whichever test came before
        Object.assign(els.oldRate, { value: '20.00' }); Object.assign(els.newRateInput, { value: '' });
        els.bpRisePct.value = '3';
        cardEvent('input', true);
        applyBpRisePct();                                         // saves the card, 20.60 in it
        const saved = JSON.parse(String(_ls.get(bpKey(TY))));
        assert.equal(saved.newR, '20.60', 'premise');
        _ls.set(bpKey(TY), JSON.stringify({ ...saved, inc: '1' }));   // the lump ticked in the other tab
        runCalcBackPay();
        assert.equal(els.bpIncludeTick.checked, true, 'premise: the other tab’s card was taken up');
        els.bpRisePct.value = '4';
        applyBpRisePct();
        assert.equal(els.newRateInput.value, '20.80');
    }));

    test('"Pay rise %" fills a blank New box, and never overwrites one the member corrected', () => flagged(() => {
        Object.assign(els.oldRate, { value: '20.00' }); Object.assign(els.newRateInput, { value: '' });
        Object.assign(els.oldLondon, { value: '270.00' }); Object.assign(els.newLondon, { value: '' });
        els.bpRisePct.value = '3';
        applyBpRisePct();
        assert.equal(els.newRateInput.value, '20.60', 'premise: the % fills the blank box');
        els.bpRisePct.value = '4';
        applyBpRisePct();
        assert.equal(els.newRateInput.value, '20.80', 'a second % is not taken: the lump is still priced at the first');
        els.newRateInput.value = '21.10';                         // the member corrects it by hand
        applyBpRisePct();
        assert.equal(els.newRateInput.value, '21.10', 'the member’s correction was overwritten');
        assert.equal(els.newLondon.value, '280.80', 'a box still holding the auto figure follows the new %');
        Object.assign(els.newRateInput, { value: '' }); els.bpRisePct.value = '1';
        applyBpRisePct();
        assert.equal(els.newRateInput.value, '20.20', 'a rise of exactly 1% was taken for none');
    }));

    test('opened again from its saved card, "Pay rise %" still refreshes the figures it filled, and never one the member typed', () => flagged(() => {
        /** Leave the year, come back to `saved`, then change the % to 4. @param {Record<string, string>} saved */
        const reopened = (saved) => {
            els.periodSelect.value = String(VIEW_25.num); syncBackPayForViewedYear();            // away: nothing of this year is remembered
            _ls.set(bpKey(TY), JSON.stringify({ year: TY.label, grade: 'cea', mode: 'compute', manual: '', paidIn: '', inc: '', ...saved }));
            els.periodSelect.value = String(YEAR_PERIODS[6].num); syncBackPayForViewedYear();    // …and back, from the saved card
            els.bpRisePct.value = '4';
            applyBpRisePct();
            return [els.newRateInput.value, els.newLondon.value];
        };
        assert.deepEqual(reopened({ pct: '3', oldR: '20.00', newR: '20.60', oldL: '270.00', newL: '278.10' }), ['20.80', '280.80'], 'a figure the % filled stopped following it');
        assert.deepEqual(reopened({ pct: '3', oldR: '20.00', newR: '21.10', oldL: '270.00', newL: '279.00' }), ['21.10', '279.00'], 'a figure the member typed was written over');
    }));
});

// A YEAR THE ROLLOVER ADDED (22 Dec 2026): a `TAX_YEARS` row with `londonAllow` the CURRENT figure and no award
// fields (PAYCALC_REFERENCE.md → "The tax year rollover") — 2026/27 put into that shape here, and restored.
describe('a tax year with no award on record locks nothing, and its lump is an estimate', () => {
    /** @param {() => void} fn */
    const rolledOver = (fn) => {
        const { londonAllowFrom, londonAllowPre } = TY;
        delete TY.londonAllowFrom; delete TY.londonAllowPre;
        try { fn(); } finally { Object.assign(TY, { londonAllowFrom, londonAllowPre }); }
    };
    const type = () => {
        Object.assign(els.oldRate, { value: '20.00' }); Object.assign(els.newRateInput, { value: '21.00' });
        Object.assign(els.oldLondon, { value: '270.00' }); Object.assign(els.newLondon, { value: '280.00' });
    };

    test('the figures typed are kept and priced, no box is padlocked, and the lump is hedged', () => rolledOver(() => {
        type();
        const out = calcBackPay();
        assert.equal(els.newLondon.value, '280.00', 'last year’s London Allowance was written over the figure typed');
        assert.deepEqual(['oldRate', 'newRateInput', 'oldLondon', 'newLondon'].filter(id => els[id].readOnly), [], 'a box was padlocked with nothing on record');
        assert.equal(els.bpOrderWarn.style.display, 'none', 'a pair typed the right way round was called swapped');
        const exp = expectedLump({ rates: { rateDiff: 1, londonDiff: 10 } }).total;
        assert.ok(exp > 100 && Math.abs(out.bpAmount - exp) < 0.005, `£${out.bpAmount.toFixed(2)}, not £${exp.toFixed(2)}`);
        assert.equal(out.bpIsEstimate, true, 'a lump from typed rates was handed on as a settled figure');
        // The tile names the rates it used, and never calls typed ones "on record" (invariant 1).
        assert.match(els.backPayTotalBasis.textContent, / · rate £20\.00 → £21\.00 · London Allowance £270\.00 → £280\.00$/);
        assert.doesNotMatch(els.backPayTotalBasis.textContent, /on record/);
    }));

    // The other half of the owner's one-line decision (docs/PAYCALC_BACKPAY.md → "The back-pay card says each fact ONCE").
    test('its four boxes are on the page to be typed in, and nothing says the rates are on record', () => rolledOver(() => {
        for (const id of ['bpRateField', 'bpLondonField']) els[id].style.display = 'none';
        calcBackPay();
        assert.deepEqual(['bpRateField', 'bpLondonField'].map(id => els[id].style.display), ['', '']);
        assert.equal(els.bpRatesLine.style.display, 'none');
    }));

    test('the payslip still being earned is never named as missing hours — only the paid ones', (t) => rolledOver(() => {
        const EARNING = YEAR_PERIODS[3];
        t.mock.timers.enable({ apis: ['Date'], now: new Date(EARNING.payday.getTime() - 864e5) });
        openCard({ paidIn: YEAR_PERIODS[6].num });
        type();
        assert.equal(calcBackPay().missing, 3, 'the three paid payslips, and not the one being earned');
        assert.ok(!els.backPayNotice.innerHTML.includes(fd(EARNING.payday)), 'asked to fill a payslip not yet worked');
        assert.match(els.backPayTotalBasis.textContent, /0 of 4 entered/, 'premise: it is in the window, on basic pay alone');
        t.mock.timers.setTime(EARNING.payday.getTime() + 3600e3);
        assert.equal(calcBackPay().missing, 4, 'once paid, it is named');
    }));

    // In April the paid-in payslip defaults to the year's first, so the window is empty BECAUSE of it. With the selector
    // hidden there, and the default saved with the typed rates, the card stayed at nothing all year.
    test('an empty window keeps the paid-in selector, and a later payslip chosen there gives the lump', () => rolledOver(() => {
        openCard({ paidIn: YEAR_PERIODS[0].num });
        type();
        els.backPayPeriodWrap.style.display = 'none';
        assert.equal(calcBackPay().state, 'empty-window');
        assert.equal(els.backPayPeriodWrap.style.display, 'block', 'the one control that corrects it is hidden');
        els.backPayPeriod.value = String(YEAR_PERIODS[5].num);
        assert.equal(calcBackPay().state, 'computed');
    }));
    // 2027/28 opened with no rates on record: the paid-in payslip defaulted to one not yet in hand, "Enter the amount from
    // your payslip" was locked because of it, and the selector that unlocks it was hidden until both rates were typed.
    test('no rates typed yet: the selector is there, and the payslip in hand chosen in it unlocks the amount', (t) => rolledOver(() => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(YEAR_PERIODS[4].payday.getTime() + 864e5) });
        openCard({ paidIn: YEAR_PERIODS[6].num });
        for (const id of ['oldRate', 'newRateInput', 'oldLondon', 'newLondon']) els[id].value = '';
        els.backPayPeriodWrap.style.display = 'none';
        assert.equal(calcBackPay().state, 'rates-unknown');
        assert.match(els.bpAwardScope.innerHTML, /Once you know the new hourly rate, fill in both hourly rates below/, 'blank boxes, with nothing said about them');
        assert.equal(els.bpModeManual.disabled, true, 'premise: that payslip is not in hand');
        assert.equal(els.backPayPeriodWrap.style.display, 'block', 'the control that unlocks the amount is hidden');
        els.backPayPeriod.value = String(YEAR_PERIODS[4].num);
        calcBackPay();
        assert.equal(els.bpModeManual.disabled, false);
    }));
    // While an award is undecided the card SUGGESTS today's payslip: saved as if chosen, it went on naming a payslip nobody
    // had confirmed. A figure typed off a payslip names that payslip as surely as the selector does.
    test('the suggested payslip moves on with today; one the member chose, or typed a figure from, stays', (t) => rolledOver(() => {
        t.mock.timers.enable({ apis: ['Date'], now: 0 });
        /** The payslip `i` is the one being earned, and may be in hand. @param {number} i */
        const earning = (i) => t.mock.timers.setTime(YEAR_PERIODS[i].payday.getTime() - 864e5);
        const [MAY, OCTOBER] = [YEAR_PERIODS[2].num, YEAR_PERIODS[7].num].map(String);
        for (const [what, edit, later] of /** @type {[string, () => void, string][]} */ ([
            ['rates', () => { type(); cardEvent('input', true, 'oldRate'); }, OCTOBER],
            ['the selector', () => { els.backPayPeriod.value = MAY; cardEvent('change', true, 'backPayPeriod'); }, MAY],
            ['the tick, which adds it to THAT payslip', () => { type(); els.bpIncludeTick.checked = true; cardEvent('change', true, 'bpIncludeTick'); }, MAY],
            ['the payslip’s figure', () => { els.bpModeManual.checked = true; els.bpManualAmt.value = '402.75'; cardEvent('change', true, 'bpManualAmt'); }, MAY],
        ])) {
            earning(2);
            openCard({ paidIn: null });
            syncBackPayForViewedYear();
            assert.equal(els.backPayPeriod.value, MAY, 'premise: today’s is suggested');
            edit();
            runCalcBackPay();
            const saved = /** @type {string} */ (_ls.get(bpKey(TY)));
            earning(7);
            openCard({ paidIn: null });                       // opened again five payslips later
            _ls.set(bpKey(TY), saved);
            syncBackPayForViewedYear();
            assert.equal(els.backPayPeriod.value, later, what);
            assert.equal(JSON.parse(_ls.get(bpKey(TY)) ?? '{}').paidIn, later === MAY ? MAY : '', `${what}: and saved again so`);
        }
    }));
    // With no London pair typed the rates were never looked at: both boxes full, no figure, and not a word why (24 Dec 2026).
    test('both rates typed the wrong way round and no London Allowance: said, never a silent card', () => rolledOver(() => {
        openCard({ paidIn: YEAR_PERIODS[6].num });
        type(); calcBackPay();
        assert.match(els.backPayRows.innerHTML, /£/, 'premise: a lump was on the card before');
        Object.assign(els.oldRate, { value: '21.49' }); Object.assign(els.newRateInput, { value: '2.20' });
        els.oldLondon.value = els.newLondon.value = '';
        assert.equal(calcBackPay().state, 'rate-order');
        assert.match(els.bpAwardScope.innerHTML, /Check the two hourly rates below/);
        assert.equal(els.backPayNotice.textContent, '⚠ No figure yet: the new rate must be higher than the old one.');
        assert.equal(els.backPayRows.innerHTML, '', 'the earlier lump’s £ stayed under "no figure yet"');
    }));
    test('…and a decided award, whose payslip is on record, still hides it', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 2, 1, 9) });
        openCard();
        assert.equal(calcBackPay().state, 'empty-window');
        assert.equal(els.backPayPeriodWrap.style.display, 'none');
    });
});

// THE PURE RULES UNDER THE ASSEMBLY, beside the assembly's tests (paycalc-backpay.js, paycalc-backpay-accrual.js).

// paycalc-backpay.js — raiseByPercent (the "Pay rise %" shortcut maths)

describe('raiseByPercent', () => {
    test('applies a 3.6% rise to the CEA hourly rate', () => {
        assert.ok(Math.abs(raiseByPercent(20.74, 3.6) - 21.48664) < 1e-5);
        assert.ok(Math.abs(raiseByPercent(20, 1) - 20.2) < 1e-9, 'a rise of exactly 1% was taken for none');
    });

    test('returns 0 when the percentage is missing or non-positive', () => {
        assert.equal(raiseByPercent(20.74, 0), 0);
        assert.equal(raiseByPercent(20.74, -1), 0);
        assert.equal(raiseByPercent(20.74, NaN), 0);
    });
});

// THE AWARD WINDOW — the first period is a FRACTION (VAL-PAY-001 settled). The defect was found by comparing the card
// with a real payslip, not by any test: the app estimated £977.69 where payroll paid £821.68, 19% high. A period is 28
// days of SHIFTS paid six days after its cut-off, so a tax year's first period covers work done largely in MARCH — and
// the award is backdated to 1 April. The accrual counted that period whole.
//
// These cases lead with the London Allowance because it makes this checkable to the penny: its uplift is a flat
// per-period amount with no hours in it, so it isolates the WINDOW from the hours, the caps and the multipliers.
describe('awardWindowFactor — how much of a period the award actually covers', () => {
    // The REAL 2026/27 grid, from getPeriods(): p50 paid 10 Apr covers shifts 8 Mar – 4 Apr, and p51 paid 8 May covers
    // 5 Apr – 2 May. Written out, not derived, so the case still describes a concrete payslip if the anchor moves.
    const APRIL_1  = _awardBackdateDate({ label: '2026/27' });
    const P50 = { start: new Date(2026, 2, 8, 12), cutoff: new Date(2026, 3, 4, 12) };
    const P51 = { start: new Date(2026, 3, 5, 12), cutoff: new Date(2026, 4, 2, 12) };
    const P49 = { start: new Date(2026, 1, 8, 12), cutoff: new Date(2026, 2, 7, 12) };

    test('the backdate is 1 April of the award year, at noon', () => {
        // Noon because every period date is noon: a midnight date would make the day count off by
        // a fraction across the March DST change, which is the exact period this is used on.
        assert.equal(APRIL_1.getFullYear(), 2026);
        assert.equal(APRIL_1.getMonth(), 3);
        assert.equal(APRIL_1.getDate(), 1);
        assert.equal(APRIL_1.getHours(), 12);
    });

    test('the FIRST period counts only its days on or after 1 April', () => {
        // 1–4 April inclusive = 4 days of 28. This is the whole defect in one number.
        assert.equal(awardWindowFactor(P50, APRIL_1, 28), 4 / 28);
    });

    test('...and that number reproduces the real payslip exactly', () => {
        // The London arrears inside the 28 Aug 2026 payslip's £327.28 line are £41.18 — that line
        // carries the new £286.10 rate plus the arrears, with no separate itemisation. Four whole
        // periods plus this fraction, at the £9.94 uplift:
        const uplift = 286.10 - 276.16;
        const total  = (4 + awardWindowFactor(P50, APRIL_1, 28)) * uplift;
        assert.equal(Math.round(total * 100) / 100, 41.18);
    });

    test('every LATER period counts whole — the fraction is a one-off, not a taper', () => {
        assert.equal(awardWindowFactor(P51, APRIL_1, 28), 1);
    });

    test('a period wholly before the award counts nothing', () => {
        assert.equal(awardWindowFactor(P49, APRIL_1, 28), 0);
    });

    test('no backdate in hand changes nothing', () => {
        // Fails towards the OLD behaviour on purpose: a malformed tax-year label must not silently
        // zero somebody's entire lump, which is what a 0 default would do.
        assert.equal(awardWindowFactor(P50, null, 28), 1);
        assert.equal(awardWindowFactor(null, APRIL_1, 28), 1);
        assert.equal(_awardBackdateDate({ label: 'nonsense' }), null);
        assert.equal(awardWindowFactor(P50, _awardBackdateDate({}), 28), 1);
    });
});

// paycalc-backpay-accrual.js — _accrueBackPayPeriod (pure per-period back-pay arithmetic)
describe('_accrueBackPayPeriod', () => {
    // Real 2025/26 CEA award figures: rate £20.06 → £20.74, London £267.08 → £276.16.
    const RATE_DIFF   = 20.74 - 20.06;   // 0.68/hr
    const LONDON_DIFF = 276.16 - 267.08; // 9.08/period
    const approx = (actual, expected, msg, tol = 1e-9) =>
        assert.ok(Math.abs(actual - expected) <= tol, `${msg}: got ${actual}, want ${expected}`);
    const base = { effContr: 140, proRateFactor: 1, rateDiff: RATE_DIFF, londonDiff: LONDON_DIFF };

    test('contracted-only period (no hours entered): contracted + London in the lump, none accrues HPP', () => {
        const { backPay, varPay } = _accrueBackPayPeriod({ ...base, hours: {} });
        approx(backPay, 140 * RATE_DIFF + LONDON_DIFF, 'backPay'); // £104.28 — matches the rendered rows
        approx(varPay, 0, 'varPay excludes contracted basic AND London (London does not accrue HPP)');
    });

    test('premium buckets scale by their multipliers (overtime, BH overtime, RDW 1.25 · Sun 1.5 · Boxing 3.0)', () => {
        // Each bucket at its own hours, so a multiplier swapped between two of them is a different total.
        const { backPay, varPay } = _accrueBackPayPeriod({
            ...base, hours: { otHrs: 3, bhOtHrs: 5, rdwHrs: 8, sunHrs: 7, boxHrs: 2 },
        });
        const premium = (3 + 5 + 8) * RATE_DIFF * 1.25 + 7 * RATE_DIFF * 1.5 + 2 * RATE_DIFF * 3;
        approx(backPay, 140 * RATE_DIFF + premium + LONDON_DIFF, 'backPay');
        approx(varPay, premium, 'varPay = premiums only (excludes London — London does not accrue HPP)');
    });

    test('windowFactor scales the WHOLE period — premiums included — and defaults to 1', () => {
        // Premiums are scaled too, deliberately. Payroll paid the part-week's premiums in full, but hours here are
        // stored per PERIOD with nothing finer to apportion, so this approximates by a few pounds on one period a year
        // rather than inventing a weekly split. The default of 1 keeps every case above describing the ordinary period.
        const hours = { rdwHrs: 8, sunHrs: 8 };
        const full = _accrueBackPayPeriod({ ...base, hours });
        const part = _accrueBackPayPeriod({ ...base, hours, windowFactor: 4 / 28 });
        approx(part.backPay, full.backPay * (4 / 28), 'backPay scales');
        approx(part.varPay,  full.varPay  * (4 / 28), 'varPay scales with it, so HPP cannot inherit the old figure');
        approx(_accrueBackPayPeriod({ ...base, hours }).backPay, full.backPay, 'omitted → unchanged');
    });

    test('Saturday hours cap at contracted; BH caps at the remaining normal hours', () => {
        // 150 Sat hours on a 140h contract → capped 140, leaving 0 normal hours, so BH caps to 0.
        const { backPay } = _accrueBackPayPeriod({ ...base, hours: { satHrs: 150, bhHrs: 10 } });
        approx(backPay, 140 * RATE_DIFF + 140 * RATE_DIFF * 0.25 + LONDON_DIFF, 'sat capped, bh squeezed out');
    });

    // Saturday and bank-holiday hours are CONTRACTED hours paid at time and a quarter: their basic arrears are
    // already in the 140, so only the quarter on top is added. The bank-holiday line had no case that reached it —
    // the one above squeezes it to nothing — and priced at the whole 1.25 it left every pay suite green
    // (test audit, 22 Dec 2026). 8 × £0.68 × 0.25 = £1.36, each.
    test('hours on a bank holiday, or a Saturday, are owed the quarter on top and no more', () => {
        const plain = 140 * RATE_DIFF + LONDON_DIFF;             // £104.28
        const bh = _accrueBackPayPeriod({ ...base, hours: { bhHrs: 8 } });
        approx(bh.backPay, plain + 1.36, 'bank holiday', 1e-9);
        approx(bh.varPay, 1.36, 'and the quarter is premium pay', 1e-9);
        approx(_accrueBackPayPeriod({ ...base, hours: { satHrs: 8 } }).backPay, plain + 1.36, 'Saturday', 1e-9);
    });

    test('peer-training days add to backPay (2h/day at basic) but NOT to varPay', () => {
        const withPeer = _accrueBackPayPeriod({ ...base, peer: 2, hours: {} });
        const without  = _accrueBackPayPeriod({ ...base, hours: {} });
        approx(withPeer.backPay - without.backPay, 2 * 2 * RATE_DIFF, 'peer adds 2h/day of rate diff');
        approx(withPeer.varPay, without.varPay, 'varPay unchanged by peer');
    });

    test('pre-start period (effContr 0, factor 0) accrues nothing', () => {
        const { backPay, varPay } = _accrueBackPayPeriod({
            effContr: 0, proRateFactor: 0, rateDiff: RATE_DIFF, londonDiff: LONDON_DIFF, hours: {},
        });
        assert.equal(backPay, 0);
        assert.equal(varPay, 0);
    });

    test('London-only award (no rate change): the lump is pro-rated London arrears, but NONE of it accrues HPP', () => {
        const { backPay, varPay } = _accrueBackPayPeriod({
            effContr: 70, proRateFactor: 0.5, rateDiff: 0, londonDiff: LONDON_DIFF, hours: { rdwHrs: 8 },
        });
        approx(backPay, LONDON_DIFF * 0.5, 'rateDiff 0 zeroes every hours bucket; only London arrears remain');
        approx(varPay, 0, 'varPay = 0 — London does not accrue HPP');
    });
});

// paycalc-backpay-accrual.js — paidInPeriodNum (which payslip carries a decided award's lump)
describe('paidInPeriodNum', () => {
    // Real 2026/27 paydays: P53 = 3 Jul, P54 = 31 Jul, P55 = 28 Aug, P56 = 25 Sep.
    const periods = [
        { num: 53, payday: new Date(2026, 6,  3) },
        { num: 54, payday: new Date(2026, 6, 31) },
        { num: 55, payday: new Date(2026, 7, 28) },
        { num: 56, payday: new Date(2026, 8, 25) },
    ];

    test('the lump lands on the FIRST payslip on/after the award date, a payday exactly ON it qualifies, and an award-date MOVE moves it', () => {
        // The regression: the 3.6% award was deferred from the 31 Jul (P54) to the 28 Aug (P55) payslip, but a
        // paid-in saved as P54 lingered and the "green box" stayed on 31 Jul. The derivation MUST track
        // the award date — P54 when the award is 31 Jul, P55 when it moves to 28 Aug.
        assert.equal(paidInPeriodNum(periods, new Date(2026, 6, 31)), 54, 'award 31 Jul: a payday exactly ON it qualifies (>= boundary)');
        assert.equal(paidInPeriodNum(periods, new Date(2026, 7, 28)), 55, 'award moved to 28 Aug → the 28 Aug payslip');
    });

    test('undecided award (no date) → null (the selector stays visible for a manual pick)', () => {
        assert.equal(paidInPeriodNum(periods, null), null);
        assert.equal(paidInPeriodNum(periods, undefined), null);
    });

    test('no payslip on/after the date → null (never guesses)', () => {
        assert.equal(paidInPeriodNum(periods, new Date(2030, 0, 1)), null);
    });
});

// paycalc-backpay-draw.js — bpStoryHtml (the plain-English story strip)
describe('bpStoryHtml', () => {
    // The real current case: the 2026/27 award, decided (paid from the 28 Aug 2026 payslip),
    // viewed before that payday. Part 1 of the card: when, and for what — the figure is part 2's.
    const decided = {
        label: '2026/27', fromDate: new Date(2026, 7, 28),
        payday: new Date(2026, 7, 28), pNum: 24,
        now: new Date(2026, 6, 22),
    };

    test('decided future award: payslip date-first, April year, and the paid-in payslip excluded in words', () => {
        const h = bpStoryHtml({ ...decided, state: 'computed' });
        assert.match(h, /2026\/27 pay award/);
        assert.match(h, /28 August 2026 payslip<\/strong> \(P24\)/); // date-first payslip identity
        assert.match(h, /<strong>1 April 2026<\/strong>/);         // April derives from the label
        assert.match(h, /is paid on/);                            // future tense (payday ahead)
        assert.match(h, /That payslip already pays the new rate, so it is not one of the backdated months\.$/, 'a worked-out lump adds no second sentence');
        assert.ok(!/£/.test(h), 'the figure is the tile’s, never the story’s');
    });

    test('decided PAST award reads in the past tense', () => {
        const h = bpStoryHtml({
            label: '2025/26', fromDate: new Date(2025, 9, 24),
            payday: new Date(2025, 9, 24), pNum: 32,
            state: 'computed', now: new Date(2026, 6, 22),
        });
        assert.match(h, /was paid on/);
        assert.match(h, /came as one lump on that payslip/);
        assert.match(h, /That payslip already paid the new rate, so it was not one of the backdated months\./);
        assert.match(h, /1 April 2025/);
    });

    test('undecided award: no payslip named, future-facts sentence', () => {
        const h = bpStoryHtml({ label: '2027/28', fromDate: null, payday: null, pNum: 0, state: 'no-figures' });
        assert.match(h, /hasn’t been paid yet/);
        assert.match(h, /1 April 2027/);
        assert.match(h, /will already pay the new rate, so it is not one of the backdated months/);
        assert.ok(!/\(P\d/.test(h), 'no P-number without a payslip');
    });

    test('manual mode adds nothing to the story — the typed figure is the tile’s; empty manual prompts for it', () => {
        const typed = bpStoryHtml({ ...decided, state: 'manual' });
        assert.ok(!/£|roughly|entered/.test(typed), 'the story repeats no figure');
        assert.match(bpStoryHtml({ ...decided, state: 'manual-empty' }), /Enter your figure/);
    });

    test('empty accrual window says so; no-figures state is the award facts alone', () => {
        assert.match(bpStoryHtml({ ...decided, state: 'empty-window' }), /Nothing to backdate/);
        const bare = bpStoryHtml({ ...decided, state: 'no-figures' });
        assert.ok(!/£/.test(bare), 'no amount sentence without figures');
    });
});
