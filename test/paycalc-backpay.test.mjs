// @lane unit
/**
 * paycalc-backpay.test.mjs — the back-pay lump sum, ASSEMBLED.
 *
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/paycalc-backpay.test.mjs   (`npm run test:unit`)
 *
 * ── WHY THIS FILE EXISTS ────────────────────────────────────────────────────────────────────────
 *
 * The RULES under `calcBackPay` were extracted and tested years ago — `_accrueBackPayPeriod` does the
 * money, `awardWindowFactor` scales the first period, `resolveAuthoritativeRates` decides which
 * figures are on record, `paidInPeriodNum` finds the payslip. Every one of them is pure and pinned.
 * The ASSEMBLY had nothing: one 300-line DOM-bound function reading eleven inputs off the page,
 * filtering the period grid four ways and handing the result back to the coordinator, with no test
 * of any kind. That is the "rule tested, the wiring not" risk CLAUDE.md names, on the app's largest
 * single money figure, and a v23.63 mutation sweep found two probes inside it that survived.
 *
 * It is testable at all because `calcBackPay` needs only `document.getElementById`,
 * `document.querySelector` and localStorage — no layout, no events, no Firebase. A fake `document`
 * of about twenty stub elements drives the real function to its real return value.
 *
 * ── ORGANISED BY WHAT A WRONG ANSWER COSTS ──────────────────────────────────────────────────────
 *
 * This figure is money the member is owed, arriving once a year on one payslip, and the app is their
 * only way to check it before it lands. The directions are not symmetrical:
 *
 *   · TOO HIGH is the one with history. Counting the first period of the award window WHOLE made the
 *     lump 19% high — £977.69 against the £821.68 actually paid (VAL-PAY-001). A member who has been
 *     shown £977 has a grievance the payroll office cannot settle, and nothing about the number looks
 *     wrong. Every filter in the loop can produce it: a period past the award date, the paid-in
 *     payslip itself, a period from another tax year.
 *   · TOO LOW is quieter but not harmless: the member is told they are owed less than they are and
 *     has no reason to query the payslip.
 *   · CLAIMED WITHOUT A PAYSLIP TO PUT IT ON is the third, and it is the one that reaches the
 *     take-home figure: `calcBackPay`'s return feeds the opt-in tick, so a non-zero lump with no
 *     paid-in period would land the money on whatever payslip happened to be on screen.
 *
 * THE EXPECTED FIGURES ARE DERIVED, never written down: the award window is rebuilt from the tax-year
 * table and the award date, and priced with the same pure accrual the loop calls. A hardcoded £ would
 * have to be re-typed on every pay award, which is exactly when this file most needs to be true.
 *
 * ── WHY THE CLOCK IS NOT MOCKED ─────────────────────────────────────────────────────────────────
 *
 * `calcBackPay` reads `todaysPeriodNum()`, which reads the real clock, in `Math.min(bpPNum - 1,
 * todaysPeriodNum())`. Every case here uses the 2026/27 award, whose paid-in payslip is 28 Aug 2026
 * — so `bpPNum - 1` is the smaller of the two for any date after that, and time only moves forward.
 * The cap is therefore deterministic without a clock seam, and `the window is closed by the award
 * date` asserts the assumption rather than resting on it.
 */
import { test, describe, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';

const _ls = new Map();
/** @type {any} */
let _session = { name: 'Z. Member' };
/** @type {any[]} */
const _members = [];

mock.module('../firebase-client.js', { namedExports: {
    auth: {}, authReady: Promise.resolve(), onAuthStateChanged: () => () => {},
    signInWithEmailAndPassword: async () => {}, createUserWithEmailAndPassword: async () => {},
    signInAnonymously: async () => {}, signOut: async () => {}, db: null,
    collection: () => {}, query: () => {}, where: () => {},
    getDocs: async () => ({ forEach: () => {}, docs: [] }),
    COLLECTIONS: { overrides: 'overrides', clientErrors: 'clientErrors' },
    nameToEmail: (/** @type {string} */ n) => n + '@test', normaliseSurname: (/** @type {string} */ n) => n,
} });
mock.module('../session.js', { namedExports: {
    AUTH_KEY: 'myb_admin_session', SESSION_MS: 1,
    getSession: () => _session, saveSession: () => {}, clearSession: async () => {},
    ensureFirebaseSession: async () => {}, sessionReady: Promise.resolve(),
    resolveSession: () => {},
} });
/** Keys whose NEXT read storage refuses, once (`lsGetChecked` answers `ok: false`, `lsGet` null, as
 *  ls.js's do under a transient SecurityError) — the read after it works. */
const _refuseOnce = new Set();
/** @param {string} k @returns {boolean} true (and used up) when this read of `k` is refused */
const _refused = (k) => _refuseOnce.delete(k);
/** Every pay-data write the module makes through ls.js, in order — so a case can see what was written. */
const _writes = /** @type {Array<[string, string]>} */ ([]);
mock.module('../ls.js', { namedExports: {
    lsGet: (/** @type {string} */ k) => (!_refused(k) && _ls.has(k) ? _ls.get(k) : null),
    lsSet: (/** @type {string} */ k, /** @type {any} */ v) => { _writes.push([k, String(v)]); _ls.set(k, String(v)); },
    lsDel: (/** @type {string} */ k) => { _ls.delete(k); }, lsDelVerified: (/** @type {string} */ k) => { _ls.delete(k); return true; },
    lsKeys: () => [..._ls.keys()], lsGetChecked: (/** @type {string} */ k) => (_refused(k) ? { ok: false, value: null } : { ok: true, value: _ls.has(k) ? _ls.get(k) : null }), lsKeysChecked: () => ({ ok: true, keys: [..._ls.keys()] }),
    lsSetVerified: (/** @type {string} */ k, /** @type {any} */ v) => { _ls.set(k, String(v)); return true; },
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
    teamMembers: _members, APP_VERSION: '13.00',
    getBankHolidays: () => [],   // No bank holidays (paycalc-periods.js reads them here).
    CONFIG: { ADMIN_NAMES: [], LINKS_DESIGNERS: [], MAX_YEAR: 2027, MIN_YEAR: 2025 },
} });
mock.module('../paycalc-roster-suggestions.js', { namedExports: {
    getRosterSuggestion: async () => ({}), fetchOverridesForPeriod: async () => {},
} });

// ── a fake document ─────────────────────────────────────────────────────────────────────────────
// Everything `calcBackPay` touches and nothing it does not. The stubs RECORD what was written —
// `textContent`, `innerHTML`, `value`, `readOnly` — because half of what this function does is say
// what it did, and a harness that discarded those could not tell a £476 lump from a £0 one.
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
        id, ownerDocument: doc, value: '', checked: false, readOnly: false, disabled: false, hidden: false,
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
    'bpManualWrap', 'periodSelect', 'bpRisePct',
];
globalThis.document = /** @type {any} */ (doc);

/** The card itself, made ONCE and never replaced by `openCard`: the module wires its member-edit
 *  tracking to it on first use, so a card rebuilt per test would leave the listeners on a stale node.
 *  @type {Record<string, Function[]>} */
const _cardListeners = {};
els.backPayCard = { addEventListener: (/** @type {string} */ type, /** @type {Function} */ fn) => { (_cardListeners[type] ??= []).push(fn); } };
/** An event reaching the card as the member's own does (`bubbles`), or as the app's own
 *  `_setSelectPeriod` announces a paid-in it set (non-bubbling `input`). */
function cardEvent(/** @type {string} */ type, /** @type {boolean} */ bubbles) {
    for (const fn of _cardListeners[type] ?? []) fn({ type, bubbles });
}

const { SK, periodKey, bpKey } = await import('../paycalc-migrations.js');
const { getPeriods, CONFIG: PERIOD_CONFIG, payslipPeriodNum } = await import('../paycalc-periods.js');
const { awardRatesFor, awardFromForYear } = await import('../paycalc-calc.js');
const { resolveAuthoritativeRates } = await import('../paycalc-backpay-state.js');
const { calcBackPay, prefillBackPay, restoreBpState, raiseByPercent, syncBackPayForViewedYear, bpState } = await import('../paycalc-backpay.js');
const { _accrueBackPayPeriod, awardWindowFactor, _awardBackdateDate, paidInPeriodNum, awardWindow } =
    await import('../paycalc-backpay-accrual.js');
const { getEffectiveContr, getProRateFactor } = await import('../paycalc-settings.js');
const { _decodeHours } = await import('../paycalc-hpp-reads.js');
const { fdShort: fd } = await import('../paycalc-format.js');

// ── the 2026/27 award ───────────────────────────────────────────────────────────────────────────
const TY = PERIOD_CONFIG.TAX_YEARS.find(/** @param {any} t */ t => t.label === '2026/27');
const AWARD_FROM = awardFromForYear(TY.label);
const PERIODS = getPeriods();
const YEAR_PERIODS = PERIODS.filter(/** @param {any} p */ p => p.num - 48 >= TY.first && p.num - 48 <= TY.last);
/** The payslip the lump lands on — derived the way the card derives it. */
const PAID_IN = paidInPeriodNum(PERIODS, AWARD_FROM);
/**
 * The window, stated INDEPENDENTLY of the loop's own filters: every payslip of the award's tax year
 * paid before the award was applied. The loop reaches the same set by three separate tests; if it
 * stops doing so, the totals below move.
 */
const WINDOW = YEAR_PERIODS.filter(/** @param {any} p */ p => p.payday < AWARD_FROM);

/** Price the window with the same pure accrual `calcBackPay` calls, at the rates on record. */
function expectedLump({ windowFactor = true, round = true, rates = null } = {}) {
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
            hours: _decodeHours(p, {}),
        });
        if (backPay > 0) {
            const row = round ? Math.round(backPay * 100) / 100 : backPay;
            total += row;
            rows.push({ p, row });
        }
    }
    return { total: Math.round(total * 1e6) / 1e6, rows, rateDiff, londonDiff };
}

/** Reset the fake page and storage to a compute-mode card viewing a 2026/27 payslip. */
function openCard({ mode = 'compute', viewed = YEAR_PERIODS[6], paidIn = PAID_IN } = {}) {
    for (const id of IDS) els[id] = node(id);
    els.backPayPeriod = selectNode('backPayPeriod');
    // The radios carry the VALUE `_bpMode()` reads off them — without it the mode is always ''
    // (i.e. compute) and manual mode is untestable while looking tested.
    els.bpModeCompute.value = 'compute';
    els.bpModeManual.value = 'manual';
    _ls.clear();
    _ls.set(SK.grade, 'cea');
    _members.length = 0;
    _session = { name: 'Z. Member' };
    els.periodSelect.value = String(viewed.num);
    els.backPayPeriod.options = PERIODS.map(/** @param {any} x */ x => ({ value: String(x.num), selected: false }));
    els.backPayPeriod.value = paidIn == null ? '' : String(paidIn);
    els.bpModeCompute.checked = mode === 'compute';
    els.bpModeManual.checked = mode === 'manual';
    // Deliberately WRONG figures in the four rate boxes. A settled award is on record, so
    // `calcBackPay` must overwrite them — if it ever priced off what the page happened to hold, the
    // totals below would be built from these.
    els.oldRate.value = '1.00';
    els.newRateInput.value = '2.00';
    els.oldLondon.value = '3.00';
    els.newLondon.value = '4.00';
}

beforeEach(() => openCard());

// ── THE FIGURE ──────────────────────────────────────────────────────────────────────────────────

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

        // The hero states the same figure it returned. They are written from one variable today, and
        // the reason to assert both is that the member reads one and the take-home uses the other.
        assert.match(els.backPayTotalAmt.textContent, new RegExp(`^£${exp.total.toFixed(2).replace('.', '\\.')}`),
            `the hero read "${els.backPayTotalAmt.textContent}"`);
        assert.equal(els.backPayTotal.style.display, 'block', 'the total was computed and then not shown');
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
            `pricing off the fixture's own boxes gives £${fromTheBoxes.toFixed(2)}, too close to £${out.bpAmount.toFixed(2)} to prove anything`);
    });

    test('one row per payslip, and the rows sum EXACTLY to the headline', () => {
        // The member cross-checks the breakdown against the hero by hand, so the headline is summed
        // from PENNY-ROUNDED rows and not from the raw accruals. The fixture deliberately carries
        // untidy minutes on several payslips: with whole hours every accrual here lands on an exact
        // penny and the rounding is invisible, which is how a total a penny adrift from the rows
        // printed beneath it could ship. Equality, not a tolerance — a tolerance is the thing being
        // tested.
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

        assert.match(els.backPayTotalBasis.textContent, new RegExp(`^${WINDOW.length} payslips? backdated`),
            `the basis line read "${els.backPayTotalBasis.textContent}"`);
    });
});

// ── THE WINDOW ──────────────────────────────────────────────────────────────────────────────────

// THE LOWER END OF THE WINDOW IS HELD BY ONE LINE, AND IT IS NOT THE ONE THAT LOOKS LIKE IT.
// Two things appear to bound the window from below — the tax-year fence inside `awardWindow`
// (`periodsInTaxYear`, which also starts it at the year's first payslip) and `awardWindowFactor`.
// Through the card, removing the fence leaves every case here green: `awardWindowFactor` returns 0
// for a period whose cut-off falls before the backdate, so a March payslip accrues £0 and is never
// rowed. The fence is cheap and correct and worth keeping — it stops the loop rather than pricing
// it to nothing, and `awardGrade` and the premium's lump split have no factor behind it — so it is
// pinned on `awardWindow` itself, below; the money property is the factor's, and that is the line
// the first case here pins. Recorded rather than hidden behind cases invented to make each guard
// look protected.
describe('which payslips the window contains', () => {
    test('the FIRST payslip of the award year is a fraction of the others', () => {
        // Invariant 14 (VAL-PAY-001). A period is 28 days of shifts and the award backdates to
        // 1 April, so the year's first payslip is mostly March work and owes only the days from the
        // 1st. Counting it whole made the app 19% high against the real payslip — and the line that
        // does it, `windowFactor: awardWindowFactor(p, _backdateDate)`, carries a comment saying
        // deleting it leaves every unit test green. It no longer does.
        const exp = expectedLump();
        const flat = expectedLump({ windowFactor: false });
        assert.ok(flat.total - exp.total > 50,
            `the first period's fraction is worth only £${(flat.total - exp.total).toFixed(2)} here — too little to prove anything`);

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

    test('the window is closed by the award date, and the paid-in payslip is not in it', () => {
        const out = calcBackPay();
        const lastRow = WINDOW[WINDOW.length - 1];
        assert.ok(lastRow.payday < AWARD_FROM);
        assert.ok(lastRow.num < PAID_IN, 'the last window payslip is not before the paid-in one');
        // In the month the lump lands you are already paid at the new rate, so that payslip owes
        // nothing — and every payslip after it likewise. Asserted as a COUNT of rows, because the
        // £ assertions above would also pass if the loop stopped one period early for another reason.
        assert.equal(
            [...els.backPayRows.innerHTML.matchAll(/class="bp-lbl"/g)].length,
            WINDOW.length,
            'the breakdown covers a different set of payslips from the award window',
        );
        assert.ok(out.bpAmount > 0);
    });

    test('nothing on or after the award date accrues — asserted JOINTLY, and here is why', () => {
        // TWO filters do this, and while every award in `TAX_YEARS` has a payment date on record
        // they are REDUNDANT with each other, so neither can be pinned alone:
        //
        //   · `_capPNum = Math.min(bpPNum - 1, todaysPeriodNum())` — the paid-in payslip is excluded
        //     because in the month the lump lands you are already paid at the new rate.
        //   · `awardWindow`'s award-date test (`p.payday >= awardFrom`) — a payslip already paid at
        //     the new rate owes no arrears.
        //
        // A decided award DERIVES its paid-in payslip as the first payday on or after the award date,
        // so `bpPNum - 1` and "before the award date" name the same last payslip, always. Deleting
        // either one on its own leaves this whole file green, and that is recorded rather than
        // papered over with a case that cannot occur: the two would only separate for an award with
        // no payment date on record, where the selector is honoured instead, and no such award exists
        // in the table today. What IS worth holding is the property they jointly deliver, which is
        // the one a member would feel — arrears claimed for a payslip that already carried the rise.
        const out = calcBackPay();
        const labels = [...els.backPayRows.innerHTML.matchAll(/class="bp-lbl">([^<]+)</g)].map(m => m[1]);
        const beyond = YEAR_PERIODS.filter(/** @param {any} p */ p => p.payday >= AWARD_FROM);
        assert.ok(beyond.length > 0, 'the award lands after the last payslip of its year — this case proves nothing');
        for (const p of beyond) {
            assert.ok(!labels.some(l => l.endsWith(`· P${payslipPeriodNum(p)}`)),
                `P${payslipPeriodNum(p)} was paid on/after the award and still accrued arrears`);
        }
        assert.equal(labels.length, WINDOW.length);
        assert.ok(out.bpAmount > 0);
    });

    test('a payslip from the PREVIOUS tax year never joins this award', () => {
        // Without a fence a March payslip — belonging to last year's award — would accrue this year's
        // rise as well as its own. TWO things keep it out, and each is redundant with the other for
        // an earlier year: the tax-year fence in `awardWindow`, and `awardWindowFactor`, which is 0 for
        // a period wholly before 1 April. Deleting either leaves this file's card cases green (test
        // audit, 7 Nov 2026), and that is recorded rather than papered over; the fence is pinned on
        // its own in "the award window" below. What this holds is the property they jointly deliver,
        // which is what a member would feel.
        const march = PERIODS.filter(/** @param {any} p */ p => p.num < YEAR_PERIODS[0].num);
        assert.ok(march.length > 0, 'the grid holds no earlier periods — this case proves nothing');
        calcBackPay();
        // Read AFTER the card has run. This loop used to look at the breakdown BEFORE calcBackPay(),
        // when beforeEach had just emptied it, so it could not fail. And by DATE: the printed payslip
        // number restarts every April, so last year's P4 and this year's P4 print alike.
        const printed = [...els.backPayRows.innerHTML.matchAll(/class="bp-lbl">([^<]+)</g)].map(m => m[1]);
        for (const p of march) {
            assert.ok(!WINDOW.includes(p));
            assert.ok(!printed.some(l => l.startsWith(`${fd(p.payday)} ·`)),
                `the ${fd(p.payday)} payslip, from before the award year, appeared in the breakdown`);
        }
        assert.deepEqual(printed, WINDOW.map(/** @param {any} p */ p => `${fd(p.payday)} · P${payslipPeriodNum(p)}`),
            'the breakdown is exactly the award window, one row per payslip, in order');
    });

    test('an entered payslip raises the lump; the same window with no hours is the floor', () => {
        // The window periods have no saved hours in the fixture, so they accrue contracted arrears
        // only — a normal week is owed the rise whether or not the member has filled it in. Saving
        // premium hours into one of them must move the figure UP, or the loop is not reading storage.
        const before = calcBackPay().bpAmount;
        _ls.set(periodKey(WINDOW[2].num), JSON.stringify({ otH: 20, otM: 0, sunH: 12, sunM: 0 }));
        const after = calcBackPay().bpAmount;
        assert.ok(after > before + 5, `saved premium hours moved the lump by only £${(after - before).toFixed(2)}`);
    });
});

// ── THE AWARD WINDOW, ONE DEFINITION (Nov 2026 debt pass) ───────────────────────────────────────
// calcBackPay, awardGrade and the premium's lump split each wrote the window out; awardWindow is it
// now, and each caller passes the cap it applied before. These pin the function on its own, because
// through the card two of its three edges are redundant with something else (the cases above).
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

// ── THE PAYSLIP IT LANDS ON ─────────────────────────────────────────────────────────────────────

describe('the lump is never claimed without a payslip to put it on', () => {
    test('no paid-in period → the figure is computed and reported as landing nowhere', () => {
        // `newBpPNum` gates both returned money fields. The coordinator adds `bpAmount` to whichever
        // payslip `bpPNum` names, so a non-zero amount with a zero period is money on an arbitrary
        // payslip. The card still SHOWS the total — the estimate stays discoverable — which is why
        // the on-screen figure is asserted to be non-zero in the same breath.
        openCard({ paidIn: null });
        els.backPayPeriod.options.length = 0;   // a card whose selector was never populated
        const out = calcBackPay();
        assert.equal(out.bpPNum, 0);
        assert.equal(out.bpAmount, 0, 'a lump was returned for no payslip');
        assert.equal(out.bpVarAmount, 0);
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

// ── ENTER-THE-FIGURE-FROM-YOUR-PAYSLIP ──────────────────────────────────────────────────────────

describe('manual mode returns what the member typed, and nothing else', () => {
    test('the typed figure is the lump, with no accrual behind it', () => {
        openCard({ mode: 'manual' });
        els.bpManualAmt.value = '1,234.56';
        const out = calcBackPay();
        assert.equal(out.bpAmount, 1234.56);
        assert.equal(out.bpVarAmount, 0, 'manual mode has no variable-pay portion to report');
        assert.equal(out.bpIsEstimate, false);
        assert.equal(out.bpPNum, PAID_IN);
        assert.equal(els.backPayRows.innerHTML, '', 'compute-mode breakdown rows lingered under a typed figure');
        assert.match(els.backPayTotalAmt.textContent, /^£1,234\.56/);
    });

    test('an empty box reports nothing rather than a stale accrual', () => {
        openCard({ mode: 'manual' });
        els.bpManualAmt.value = '';
        const out = calcBackPay();
        assert.equal(out.bpAmount, 0);
        assert.equal(out.bpPNum, 0);
        assert.match(els.backPayNotice.textContent, /Enter the back-pay lump sum/);
    });

    test('a typed figure with no payslip to put it on is reported as landing nowhere', () => {
        // The manual branch has its own copy of the paid-in gate, and it is the branch where the
        // figure is a real number the member typed rather than something the app computed — so a
        // gate that stopped reading would put a stated £ on whatever payslip is open.
        openCard({ mode: 'manual', paidIn: null });
        els.backPayPeriod.options.length = 0;
        els.bpManualAmt.value = '1,234.56';
        const out = calcBackPay();
        assert.equal(out.bpPNum, 0);
        assert.equal(out.bpAmount, 0, 'a typed lump was handed back for no payslip');
        // The card still SHOWS it — the figure is the member's own and must not vanish — and says
        // what is missing. Only the returned amount is withheld.
        assert.match(els.backPayTotalAmt.textContent, /^£1,234\.56/);
        assert.match(els.backPayNotice.textContent, /Select which payslip/);
    });
});

// ── WHEN THE PAYSLIP'S FIGURE CAN BE COPIED (paycalc-2-3) ───────────────────────────────────────
// The one case here that moves the clock, and only inside itself: the gate is ABOUT the date.
describe('"Enter the amount from your payslip" opens once that payslip can be in hand', () => {
    const PAID = /** @type {any} */ (PERIODS.find(/** @param {any} p */ p => p.num === PAID_IN));

    test('locked before the paid-in payslip\'s cut-off, open from it — days before its payday', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(PAID.cutoff.getTime() - 3600e3) });
        openCard();
        calcBackPay();
        assert.equal(els.bpModeManual.disabled, true, 'no printed figure exists before the cut-off');

        t.mock.timers.setTime(PAID.cutoff.getTime() + 3600e3);
        assert.ok(new Date() < PAID.payday, 'precondition: payday is still ahead, so the payday proxy would lock it');
        calcBackPay();
        assert.equal(els.bpModeManual.disabled, false,
            'payslips are issued before they pay: from the cut-off the member may hold it (payslipMayBeInHand)');
    });
});

// ── AN AWARD FLAGGED AS ACCEPTED (paycalc-2-23) ─────────────────────────────────────────────────
// The "accepted, not yet paid" branch is dormant: no year carries `rateUnconfirmed`. When the next
// one does, the percentage it opens with must be THAT year's. The old free-standing constant still
// held 2026/27's 3.6% after it was paid, so flagging any later year offered last year's rise as an
// accepted award and priced a lump from it.
describe('a year flagged as accepted opens with its own offered percentage, or none', () => {
    test('a flagged year with no percentage on record opens blank and prices nothing', () => {
        TY.rateUnconfirmed = true;   // the shape a year is in once flagged (restored below)
        try {
            openCard();
            for (const id of ['oldRate', 'newRateInput', 'oldLondon', 'newLondon', 'bpRisePct']) els[id].value = '';
            prefillBackPay();
            assert.equal(els.bpRisePct.value, '', 'no percentage is on record for this year, so none may be offered');
            // …and what the coordinator's "Pay rise %" step would then do with whatever was offered.
            const pct = parseFloat(els.bpRisePct.value);
            if (pct > 0) {
                els.newRateInput.value = raiseByPercent(parseFloat(els.oldRate.value), pct).toFixed(2);
                els.newLondon.value = raiseByPercent(parseFloat(els.oldLondon.value), pct).toFixed(2);
            }
            const out = calcBackPay();
            assert.equal(out.bpAmount, 0, 'a lump was priced from a rise nobody has announced');
            assert.doesNotMatch(els.bpAwardScope.innerHTML, /Yours is roughly/);
        } finally {
            delete TY.rateUnconfirmed;
        }
    });
});

// ── VIEWING IS NOT ENTERING (paycalc-2-6) ───────────────────────────────────────────────────────
// Every recompute used to save the card, so merely opening the page wrote back-pay state, and every
// "does this device hold pay data?" question answered yes about data nobody entered. ORDER MATTERS
// in this block: the module remembers a member's change for the rest of the page view, as it should.
describe('merely viewing writes nothing; the member\'s first change does', () => {
    test('a first visit computes the default lump and saves NOTHING', () => {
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

// ── A DAMAGED SAVED STATE IS RESET ALOUD (paycalc-2-10) ─────────────────────────────────────────
describe('a damaged saved card state is reset ALOUD, until the member re-checks it', () => {
    test('the warning survives the second render of the same tick, and every render after', () => {
        openCard();
        _ls.set(bpKey(TY), '{"mode":"manual","manual":"612.40","paidIn":"55","inc":"1"');   // truncated
        assert.equal(restoreBpState(), false);
        prefillBackPay();                                     // render 1: the coordinator's prefill
        calcBackPay();                                        // render 2: its "Pay rise %" pass, same tick
        assert.match(els.backPayNotice.innerHTML, /couldn't be read and were reset/,
            'wiped by the second render before anybody could see it');
        // Gone, or replaced by a readable state (this year was changed earlier in the page view, so
        // its card saves) — but never the damaged text, which would reset it again on the next load.
        const kept = _ls.get(bpKey(TY));
        assert.ok(kept == null || typeof JSON.parse(kept) === 'object', 'the damaged text was left in storage');
        calcBackPay();                                        // opening the card renders again
        assert.match(els.backPayNotice.innerHTML, /couldn't be read and were reset/);

        cardEvent('change', true);                            // the member re-checks a figure
        calcBackPay();
        assert.doesNotMatch(els.backPayNotice.innerHTML, /couldn't be read/);
    });

    test('a saved state that is not an object is damage, never a deliberate all-blank clear', () => {
        openCard();
        _ls.set(bpKey(TY), '"hello"');
        assert.equal(restoreBpState(), false, 'a string read as "a saved state, all blank"');
        calcBackPay();
        assert.match(els.backPayNotice.innerHTML, /couldn't be read and were reset/);
        cardEvent('change', true);                            // leave the module as later cases expect
    });
});

// …and on a card with no figures the reset is ALL it says (18 Nov 2026). That exit hid the notice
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
            assert.match(els.backPayNotice.innerHTML, /couldn't be read and were reset/, 'premise: the reset is said');
            assert.doesNotMatch(els.backPayNotice.innerHTML, /earlier render/, 'the warning landed after stale words');
            cardEvent('change', true);                           // leave the module as later cases expect
        } finally {
            delete TY.rateUnconfirmed;
        }
    });
});

// ── A GRADE CHANGE NEVER PRICES ONE GRADE'S FIGURE IN ANOTHER'S BOX (paycalc-2-9) ────────────────
// The CES 2025/26 award has no old rate on record, so that box keeps what it holds — and after a
// change from CEA it held CEA's £20.06, unlocked, against CES's £21.81: "Yours is roughly £1,569.85"
// for a rise nobody was given. The grade is switched the way the Settings card switches it, and put
// back, because the settings module caches it for the whole file.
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
            assert.equal(els.oldRate.value, '', 'CEA\'s old rate was carried into the box CES has no record for');
            assert.equal(els.oldRate.readOnly, false, 'and the box stays the member\'s to complete');
            assert.doesNotMatch(els.bpAwardScope.innerHTML, /Yours is roughly £1,5/);
        } finally { setGrade('cea'); }
    });

    test('changing the grade while the card shows the old grade\'s figure blanks that box', () => {
        try {
            openCard({ viewed: VIEW_25 });
            calcBackPay();                                    // under CEA the old rate is on record and locked
            assert.equal(Number(els.oldRate.value), awardRatesFor('cea', '2025/26')?.pre);
            setGrade('ces');
            calcBackPay();                                    // what the grade listener runs
            assert.equal(els.oldRate.value, '', 'CEA\'s record stayed in the box CES has none for');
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
            assert.doesNotMatch(els.bpAwardScope.innerHTML, /Yours is roughly/);
            assert.match(els.bpAwardScope.innerHTML, /Fill in both hourly rates below to work yours out/);
            assert.match(els.backPayNotice.textContent, /London Allowance part alone would leave out most of it/);

            els.oldRate.value = '21.09';                      // …and the box can be completed by hand
            const typed = calcBackPay();
            assert.ok(typed.bpAmount > 100, 'a completed pair prices the whole lump');
            assert.match(els.bpAwardScope.innerHTML, /Yours is roughly/);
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
            assert.doesNotMatch(els.bpAwardScope.innerHTML, /Yours is roughly/);
            assert.match(els.bpAwardScope.innerHTML, /Check the two hourly rates below to work yours out/);
            assert.match(els.backPayNotice.textContent, /the new rate must be higher than the old one/);

            els.oldRate.value = '21.09';                      // corrected: the whole lump is priced again
            assert.ok(calcBackPay().bpAmount > 100, 'a corrected pair prices the whole lump');
        } finally { setGrade('cea'); }
    });

    test('a CES member\'s card opens filled from CES\'s record, so the box CES has none for opens blank', () => {
        // The card as the page opens it: prefillBackPay fills the boxes, then calcBackPay re-checks
        // them against the record of the grade the award's months were worked under (awardGrade).
        // Opened from CEA's record, the old rate CES has none for showed CEA's £20.06, unlocked, and
        // priced a rise from it as the member's own. (The prefill's own grade is only a first fill:
        // broken alone, calcBackPay's re-check still blanks that box — paycalc-2-9.)
        try {
            openCard({ viewed: VIEW_25 });
            setGrade('ces');
            for (const id of ['oldRate', 'newRateInput', 'oldLondon', 'newLondon', 'bpRisePct']) els[id].value = '';
            assert.equal(awardRatesFor('ces', '2025/26')?.pre, null, 'precondition: CES has no old rate on record');
            prefillBackPay();
            assert.equal(els.oldRate.value, '', 'the old-rate box opened on another grade\'s record');
            assert.equal(Number(els.newRateInput.value), awardRatesFor('ces', '2025/26')?.rate, 'the new rate is CES\'s own');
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

// ── A MEMBER WHO STARTED AFTER THE AWARD'S WINDOW (paycalc-2-17) ────────────────────────────────
describe('a member who started after the award\'s window is told so, not "your payslip … yet"', () => {
    test('every window payslip before their start: the joined-after state', () => {
        openCard();
        _members.push({ name: 'Z. Member', role: 'CEA', startDate: new Date(AWARD_FROM.getTime() + 23 * 864e5) });
        const out = calcBackPay();
        assert.equal(out.bpAmount, 0);
        const story = els.bpAwardScope.innerHTML;
        assert.match(story, /paid from the <strong>/, 'they had no such payslip — it is "the", not "your"');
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
        assert.match(els.bpAwardScope.innerHTML, /your <strong>.*Yours is roughly/s);
    });
});

// ── THE ROLE AT THE TIME (owner, 16 Nov 2026) ─────────────────────────────────────────────────────
// The page admits a member by the grade held on the days it shows, so a member can reach this card
// whose award months were all under a role with no rates. `awardRatesFor` answers CEA's for a grade it
// does not know, so the card used to price a manager's "back pay" at the CEA award — a guess.
describe('an award whose months were all under a role with no rates is refused, never priced as CEA\'s', () => {
    test('no lump, nothing offered for the take-home, and the card says why', () => {
        openCard();
        _members.push({ name: 'Z. Member', role: 'Management' });   // even with CEA chosen by hand (openCard)
        const out = calcBackPay();
        assert.deepEqual(out, { bpAmount: 0, bpVarAmount: 0, bpPNum: 0, bpIsEstimate: false, bpIncluded: false });
        assert.equal(els.backPayTotal.style.display, 'none', 'no total shown');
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
        assert.match(els.bpAwardScope.innerHTML, /Yours is roughly/);
        assert.notEqual(els.bpRatesLine.style.display, 'none', 'precondition: the rates on record were shown');
        els.bpEstimateNote.style.display = 'block';
        for (const id of ['bpRateField', 'bpLondonField', 'bpRisePctField', 'bpOrderWarn']) els[id].style.display = '';

        _members[0].role = 'Management';
        const out = calcBackPay();
        assert.equal(out.bpAmount, 0);
        assert.doesNotMatch(els.bpAwardScope.innerHTML, /Yours is roughly|£/, 'the story still carried the CEA £');
        assert.match(els.bpAwardScope.innerHTML, /2026\/27 pay award/, 'the award facts alone remain');
        for (const id of ['bpRatesLine', 'bpEstimateNote', 'bpRateField', 'bpLondonField', 'bpRisePctField', 'bpOrderWarn']) {
            assert.equal(els[id].style.display, 'none', `#${id} still showed another grade's rate or estimate`);
        }
    });
    test('the control: the same card for a CEA prices the lump', () => {
        openCard();
        _members.push({ name: 'Z. Member', role: 'CEA' });
        assert.ok(calcBackPay().bpAmount > 100);
    });
});

// ── BACK PAY NEVER REACHES THE HOLIDAY PREMIUM (invariant 5; contracts-b-6 part b) ──────────────
// The premium estimate prices every payslip of the year at the SETTLED rate, which already carries
// the award; the lump's premium share is that same uplift, so feeding it in as well would count it
// twice (by 7.69% of `bpVarAmount`). The only guard was structural — `calcHPP()` takes no argument —
// and nothing failed if a back-pay figure reached the estimate. This runs the REAL card first, with a
// lump that HAS a premium share, ticked into the take-home and saved, then the REAL estimate.
const { calcHPP } = await import('../paycalc-hpp.js');
const { _varPayForPeriod } = await import('../paycalc-hpp-reads.js');
const { HPP_FRACTION } = await import('../paycalc-calc.js');
const { hppEstKey } = await import('../paycalc-migrations.js');
const { settledRateFor } = await import('../paycalc-settings.js');

describe('back pay never reaches the holiday premium (invariant 5)', () => {
    test('a computed, ticked and saved lump leaves the premium estimate exactly where the hours put it', () => {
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
        assert.ok(out.bpVarAmount > 0, 'precondition: the lump carries a premium share that could leak');
        assert.ok(out.bpIncluded && _ls.has(bpKey(TY)), 'precondition: ticked, and saved');

        calcHPP();
        assert.equal(_ls.get(hppEstKey(TY)), expected, 'the premium estimate took in the back-pay lump');
    });
});

// ── A SAVED CARD STORAGE WOULD NOT READ IS NOT "NOTHING SAVED" (paycalc-unread.js rule 1) ─────────────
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
        assert.equal(_ls.get(bpKey(TY)), blob, 'the default card was saved over the member\'s own');
        assert.deepEqual(_writes.filter(([k]) => k === bpKey(TY)), [], 'nothing is written for a card nobody read');
        calcBackPay();                                        // a recompute while unread (opening the card, an edit)
        assert.equal(_ls.get(bpKey(TY)), blob, 'a later recompute saved the card over the unread one');

        assert.equal(syncBackPayForViewedYear(), true, 'Try again: the read works');
        assert.equal(els.bpManualAmt.value, '612.40', 'the member\'s own figure is back on the card');
        assert.equal(els.bpIncludeTick.checked, true, 'and their tick into the take-home');
        const st = bpState();
        assert.equal(st.amount, 612.40);
        assert.equal(st.included, true);
    });
});
