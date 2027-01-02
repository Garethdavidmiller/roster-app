// @ts-check
// @lane unit
/**
 * paycalc-price-and-paint.test.mjs — the pricing pass (paycalc-price-and-paint.js → createCalculate) on the page's own markup.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/paycalc-price-and-paint.test.mjs
 *
 * The RULES the pass prices by are pure and tested beside their modules, and the rendered £ is the browser specs'.
 * This holds what only the pass itself can lose: a stored answer it reads while pricing is read CHECKED, so storage
 * that refuses is "could not read" — the page goes unread — and never "nothing stored", priced on in silence
 * (paycalc-unread.js rule 1; review, 22 Dec 2026). The REAL ls.js over memory storage that can refuse a read;
 * only the Firebase leaves are stubbed. Figures invented.
 */
import { test, describe, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';
import { inventedRow, serveInventedRows } from '../test-fixtures/invented-members.mjs';
import { fakeSession } from './lib/fake-session.mjs';
import { domFrom, installDom } from './fake-dom.mjs';

const { store: _ls, refuse: { read: _failRead } } = installMemoryStorage();
// session.js and paycalc-roster-suggestions.js reach firebase-client.js, which Node cannot load (paycalc-year-card.test.mjs).
/** How often the pass asked who is signed in. */ let _whoAsked = 0;
const who = fakeSession(mock, { answers: { getSession: () => { _whoAsked++; return who.session; } } });
mock.module('../paycalc-roster-suggestions.js', {
    namedExports: { getOverridesFetchState: () => 'loaded', resetOverrides: () => {}, getRosterSuggestion: () => null,
        fetchOverridesForPeriod: async () => 'loaded' },
});

const BODY = /<body[^>]*>([\s\S]*)<\/body>/.exec(readFileSync(new URL('../paycalc.html', import.meta.url), 'utf8'))?.[1] ?? '';
const { createCalculate } = await import('../paycalc-price-and-paint.js');
const { SK, periodKey, ytdSrcKey, hppActualKey, hppEstKey, hppIncKey } = await import('../paycalc-migrations.js');
const { TAX_YEARS, firstPNumOf } = await import('../paycalc-calc.js');
const { teamMembers } = await import('../roster-member-data.js');
const { setUnread, unreadNow } = await import('../paycalc-store.js');

const TY26 = /** @type {any} */ (TAX_YEARS.find((/** @type {any} */ t) => t.label === '2026/27'));
const TY25 = /** @type {any} */ (TAX_YEARS.find((/** @type {any} */ t) => t.label === '2025/26'));
/** @type {Document} */ let doc;
/** @type {() => void} */ let restore;
/** @type {string[]} */ let unread;
/** @type {() => boolean} */ let calculate;
/** What the last pass handed the payslip check. */ let check = /** @type {any} */ (null);
const paintCheck = (/** @type {any} */ pass) => { check = pass; };
const net = () => doc.getElementById('netDisplay')?.textContent ?? '';

beforeEach(() => {
    _ls.clear(); _failRead.clear(); setUnread(null); unread = [];
    const d = domFrom(BODY); doc = d.document; restore = installDom(d.document, d.window);
    // Two answers a browser gives that linkedom does not: a name's elements, and a select's chosen options.
    /** @type {any} */ (doc).getElementsByName = (/** @type {string} */ n) => doc.querySelectorAll(`[name="${n}"]`);
    Object.defineProperty(doc.getElementById('studentLoan'), 'selectedOptions',
        { get() { return [...this.options].filter(o => o.value === this.value); } });
    _ls.set(SK.grade, 'cea');
    /** @type {HTMLElement} */ (doc.getElementById('periodSelect')).innerHTML = `<option value="${firstPNumOf(TY26) + 8}" selected>x</option>`;
    // The coordinator's answer to a read refused while pricing (paycalc-payslip-saving.js → becomeUnread): unread, then the pass again.
    check = null;
    calculate = createCalculate({ adjNegative: () => false, ytdRead: () => true, paintCheck,
        becomeUnread: (part) => { unread.push(part); setUnread(part); calculate(); } });
});
afterEach(() => { setUnread(null); restore(); });

// Every payslip of every year asks whose it is, several times over; asked of storage each time, a key pressed on a phone
// cost some 700 reads before a figure moved (24 Dec 2026).
test('one pass asks storage who is signed in once, however many payslips it prices', () => {
    _whoAsked = 0;
    assert.equal(calculate(), true);
    assert.equal(_whoAsked, 1);
});

// THE FORM REACHES THE FIGURE. payslipGross is tested on its own (paycalc-calc.test.mjs); what only the pass can lose is
// what it hands over: a row, the payslip's own bank holiday or Boxing Day, the rate, or a joiner's share. £21.486 an hour,
// £286.10 London Allowance, worked by hand.
describe('the pass prices what is on the form, for the payslip on screen and the member signed in', () => {
    const type = (/** @type {Record<string, string>} */ boxes) => {
        for (const [id, v] of Object.entries(boxes)) /** @type {HTMLInputElement} */ (doc.getElementById(id)).value = v;
    };
    const show = (/** @type {number} */ nth) => {
        /** @type {HTMLElement} */ (doc.getElementById('periodSelect')).innerHTML = `<option value="${firstPNumOf(TY26) + nth}" selected>x</option>`;
    };
    const grossShown = () => doc.querySelector('#summary [data-row="sum-total"] .val')?.textContent;
    const EVERY_ROW = { satH: '5', bhH: '7', bhOtH: '3', otH: '2', rdwH: '8', sunH: '6', boxH: '9', otherAdj: '25' };

    test('every row, Peer Training and a deduction, on the payslip holding Christmas', () => {
        show(10); type(EVERY_ROW);
        /** @type {HTMLElement} */ (doc.getElementById('peerVal')).textContent = '2';
        const minus = createCalculate({ adjNegative: () => true, ytdRead: () => true, becomeUnread: () => {}, paintCheck });
        assert.equal(minus(), true);
        // 128h basic + 5, 7, 3, 2 and 8h × 1.25 + 6h × 1.5 + 9h × 3 + 2 days × 2h = 199.25h × £21.486, + £286.10 − £25.
        assert.equal(grossShown(), '£4,542.19');
    });

    test('on paper, a row with a 0 typed in it is not “Left empty”; a blank one is', () => {
        show(9); type({ sunH: '0' });
        assert.equal(calculate(), true);
        const left = doc.querySelector('#bdRows [data-row="bd-note-not-entered"]')?.textContent ?? '';
        assert.match(left, /^Left empty: Rostered Saturday,/);
        assert.doesNotMatch(left, /Sunday/);
    });

    test('the £ an hour beside each hours row is this payslip’s own rate times the row’s multiplier', () => {
        const badge = (/** @type {string} */ row) => doc.getElementById(`badge-${row}`)?.textContent;
        assert.equal(calculate(), true);
        // £21.486 an hour, by hand: × 1.25 = £26.86 (26.8575), × 1.5 = £32.23 (32.229), × 3 = £64.46 (64.458).
        const time = '1.25×  ·  £26.86/hr';
        assert.deepEqual(['sat', 'bh', 'bhot', 'ot', 'rdw', 'sun', 'box'].map(badge),
            [time, time, time, time, time, '1.5×  ·  £32.23/hr', '3×  ·  £64.46/hr']);
        show(0);                                                      // before the year's award: £20.74 an hour
        assert.equal(calculate(), true);
        assert.equal(badge('box'), '3×  ·  £62.22/hr', 'the rate of the payslip on screen, never the last one’s');
    });

    test('the same rows on the payslip before it: no bank holiday or Boxing Day, so those hours pay nothing', () => {
        show(9); type(EVERY_ROW);
        assert.equal(calculate(), true);
        // 135h basic + 5, 2 and 8h × 1.25 + 6h × 1.5 = 162.75h × £21.486, + £286.10 + £25.
        assert.equal(grossShown(), '£3,807.95');
    });

    test('a pension copied with its minus takes the usual pension off, never £0; a typed 0 takes none', () => {
        const off = () => doc.querySelector('#summary [data-row="sum-pension"] .val')?.textContent;
        show(9);
        for (const [typed, want] of [['−£100.00', '−£151.86'], ['100', '−£100.00'], ['0', undefined], ['', '−£151.86']]) {
            type({ pensionAmt: /** @type {string} */ (typed) });
            assert.equal(calculate(), true);
            assert.equal(off(), want, typed);
        }
    });

    // Payroll taxes the Taxable Pay it prints. 5h 30m of overtime is £147.71625, so this payslip's pay after the pension is
    // £3,289.99625: £3,290.00 on the page. On 0T that is £2,900 at 20% and £390 at 40%, £736.00; the fraction of a penny
    // left in took a whole pound off the taxable pay, and 40p off the tax.
    test('the tax is worked on the Taxable Pay the page shows, not on the fraction of a penny behind it', () => {
        const row = (/** @type {string} */ key) => doc.querySelector(`#summary [data-row="${key}"] .val`)?.textContent;
        show(9); type({ otH: '5', otM: '30', taxCode: '0T' });
        assert.equal(calculate(), true);
        assert.deepEqual([row('sum-after-pension'), row('sum-tax')], ['£3,290.00', '−£736.00']);
    });

    test('somebody who started on the Monday halfway through the payslip is priced on half of it', () => {
        const joiner = inventedRow({ name: 'I. Nvented', startDate: new Date(2026, 10, 30) });
        const takeOut = serveInventedRows(teamMembers, [joiner]); who.signInAs(joiner.name);
        try {
            show(9);
            assert.equal(calculate(), true);
            assert.equal(grossShown(), '£1,647.07');   // 14 days of 28 (calcProRateFactor)
        } finally { takeOut(); who.signOut(); }
    });
});

// THE PAYSLIP CHECK IS PRICED BY THIS PASS (paycalc-check.js): its figures are the page's own, on whichever hours it asks.
describe('what the payslip check is handed', () => {
    const type = (/** @type {Record<string, string>} */ boxes) => { for (const [id, v] of Object.entries(boxes)) /** @type {HTMLInputElement} */ (doc.getElementById(id)).value = v; };
    test('its bank and its totals are the take-home and the Taxable Pay on the page; with the payslip’s hours in a line’s place, that line alone and what follows from it move', () => {
        type({ satH: '7', satM: '30', otH: '6', otM: '30', rdwH: '8' });
        assert.equal(calculate(), true);
        const mine = check.figuresOn({}), slip = check.figuresOn({ rdw: 0 });
        assert.equal(`£${mine.money.net.toLocaleString('en-GB', { minimumFractionDigits: 2 })}`, net());
        assert.match(doc.querySelector('#summary [data-row="sum-after-pension"]')?.textContent ?? '', new RegExp(mine.money.total.toLocaleString('en-GB', { minimumFractionDigits: 2 })));
        for (const [k, row] of [['tax', 'sum-tax'], ['ni', 'sum-ni'], ['pension', 'sum-pension']])
            assert.ok(doc.querySelector(`#summary [data-row="${row}"]`)?.textContent?.includes(Math.abs(mine.money[k]).toFixed(2)), `${k} is the page’s own ${row}`);
        assert.deepEqual([mine.hours.sat, mine.hours.ot, mine.hours.rdw, slip.hours.rdw], [7.5, 6.5, 8, 0]);
        assert.equal(Math.round((mine.money.total - slip.money.total) * 100), Math.round(8 * 21.486 * 1.25 * 100));
        for (const k of ['basic', 'sat', 'london', 'ot', 'pension']) assert.equal(slip.money[k], mine.money[k], k);
        assert.ok(slip.money.net < mine.money.net && slip.money.tax < mine.money.tax);
        assert.equal(net(), `£${mine.money.net.toLocaleString('en-GB', { minimumFractionDigits: 2 })}`, 'and asking moved nothing on the page');
    });
    // THE AUDIT, 29 DEC 2026: the card's own tests price with a hand-written `figuresOn`, so the REAL pricing of an earlier payslip's hours was asked for by no
    // test. Six breaks of those two lines stayed green, each one changing a £ a member is shown.
    test('AN EARLIER PAYSLIP’S HOURS are priced on top of this payslip’s own, on a row this payslip may have none of; its premium in pounds; and another grade’s rate where the payslip paid that', () => {
        type({ otH: '2', rdwH: '8' });
        assert.equal(calculate(), true);
        const mine = check.figuresOn({}), R = 21.486, pence = (/** @type {number} */ v) => Math.round(v * 100);
        assert.deepEqual([check.hasBh, check.hasBox, mine.money.hpp], [false, false, 0], 'premise: a payslip with no bank holiday, Boxing Day or premium of its own');
        // 8h of rest days from an earlier payslip, on top of this one's 8h…
        const late = check.figuresOn({}, { rdw: 480 });
        assert.equal(late.hours.rdw, 16);
        assert.equal(pence(late.money.rdw - mine.money.rdw), pence(8 * R * 1.25));
        // …while what the payslip is SAID to show for the line is the whole line: the late hours are in it, never on top of it too.
        assert.equal(check.figuresOn({ rdw: 300 }, { rdw: 480 }).hours.rdw, 5);
        // A bank holiday and a Boxing Day worked before, paid on a payslip that has neither: priced, never £0.
        const days = check.figuresOn({}, { bh: 420, box: 60 });
        assert.deepEqual([pence(days.money.bh), pence(days.money.box)], [pence(7 * R * 1.25), pence(R * 3)]);
        // A premium is kept in pence and counted in pounds.
        const premium = check.figuresOn({}, { hpp: 24000 });
        assert.equal(premium.money.hpp, 240);
        assert.equal(pence(premium.money.total - mine.money.total), 24000);
        // The payslip paid another grade's rate: every hour is priced at that.
        const other = check.figuresOn({}, {}, 22.6);
        assert.equal(pence(other.money.rdw), pence(8 * 22.6 * 1.25));
        assert.ok(other.money.basic > mine.money.basic);
    });
    test('the payslip by its payday, its code as priced, and the Year to Date figures it counts from', () => {
        assert.equal(calculate(), true);
        assert.match(check.payslip, /^\d{1,2} [A-Z][a-z]+$/);
        assert.deepEqual([check.code, check.recognised, check.ytd.from, check.lumps], ['1257L', true, '', []]);
        assert.match(check.key, /^\d{4}-\d\d-\d\d$/);
        type({ taxCode: 'OT' }); calculate();
        assert.deepEqual([check.code, check.recognised, check.ytd.copy], ['OT', false, ''], 'a wrong code is never sent to the Year to Date figures');
    });
    test('from midday on payday, the next payslip is handed the last one to check, until that one has been', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 18, 15) });
        const show = (/** @type {number} */ num) => { /** @type {HTMLElement} */ (doc.getElementById('periodSelect')).innerHTML = `<option value="${num}" selected>x</option>`; };
        show(60);
        assert.equal(calculate(), true);
        assert.deepEqual([check.inHand, check.due, check.last], [false, false, { num: 59, day: '18 Dec', ask: [], owed: [] }]);
        show(59); calculate();
        assert.deepEqual([check.inHand, check.due, check.last], [true, true, null], 'on its own page it is the one to check');
        show(58); calculate();
        assert.deepEqual([check.inHand, check.due, check.last], [true, false, null], 'an older one is neither');
        show(61); calculate();
        assert.equal(check.last, null, 'nor does a later one ask: only the payslip the page opens on');
        _ls.set(periodKey(59), JSON.stringify({ actualNet: 2000 }));
        show(60); calculate();
        assert.equal(check.last, null, 'checked: nothing to offer');
        _ls.set(periodKey(59), JSON.stringify({ actualGross: 3000 })); calculate();
        assert.equal(check.last, null, 'its pay before tax alone is an answer too');
        for (const [matched, asks] of /** @type {[string, boolean][]} */ ([['bank:2000.00', false], ['total:3000.00', false], ['pension:151.86', true]])) {
            _ls.set(periodKey(59), JSON.stringify({ matched })); calculate();
            assert.equal(check.last !== null, asks, `${matched}: a match is the same answer, on the totals alone`);
        }
        // Checked or not, what is still to be asked about is said here until the week is out (owner, 27 Dec 2026).
        const kept = (/** @type {object} */ o) => { _ls.set(periodKey(59), JSON.stringify({ actualNet: 2000, askAbout: 'hours rdw:0 ot:300', ...o })); calculate(); return check.last?.ask ?? null; };
        assert.deepEqual(kept({ rdwH: 8, otH: 5, otM: 0 }), ['rdw'], 'the overtime on that page is the payslip’s own now');
        assert.equal(kept({ otH: 5 }), null, 'and with both put right there is nothing left to say');
        assert.equal(kept({ askAbout: 'hpp:0' }), null, 'nor is a premium asked about where none is due');
    });
    test('one worked in a grade with no rates is never offered: there is no check to go to', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 18, 15) });
        /** @type {HTMLElement} */ (doc.getElementById('periodSelect')).innerHTML = '<option value="60" selected>x</option>';
        // A Dispatcher to 12 Dec 2026, the cut-off of the 18 Dec payslip, and a CEA since; then the same colleague, a CEA throughout.
        const joined = inventedRow({ name: 'I. Nvented', roleHistory: [{ role: 'Dispatcher', until: new Date(2026, 11, 12) }] });
        const takeOut = serveInventedRows(teamMembers, [joined]); who.signInAs(joined.name);
        try {
            assert.equal(calculate(), true);
            assert.equal(check.last, null, 'sent to a payslip this page cannot price');
            delete joined.roleHistory;
            assert.equal(calculate(), true);
            assert.deepEqual(check.last, { num: 59, day: '18 Dec', ask: [], owed: [] }, 'premise: a payslip with rates is offered');
        } finally { takeOut(); who.signOut(); }
    });
    test('the January payslip asks for the premium it has no figure for, until the member records what it paid — £0 included', () => {
        /** @type {HTMLElement} */ (doc.getElementById('periodSelect')).innerHTML = '<option value="60" selected>x</option>';
        assert.equal(calculate(), true);
        assert.deepEqual([check.premium, check.lumps], [{ estimate: 0, actual: null }, []], 'no figure yet: asked for, with nothing to add');
        for (let n = firstPNumOf(TY25); n < firstPNumOf(TY26); n++) _ls.set(periodKey(n), JSON.stringify({ otH: 10, otM: 0 }));
        calculate();
        const est = Number(_ls.get(hppEstKey(TY25)));
        assert.ok(est > 10, `premise: a year of overtime has a premium: ${est}`);
        assert.deepEqual([check.premium, check.lumps], [{ estimate: est, actual: null }, []], 'an estimate is said as one, and never offered as the payslip’s own');
        _ls.set(hppIncKey(TY25), '1'); calculate();
        const [on, off] = [check.figuresOn({}), check.figuresOn({ hpp: 0 })];
        assert.deepEqual([on.money.hpp, off.money.hpp], [est, 0], 'said not to be on the payslip, it is priced without');
        assert.equal(Math.round((on.money.total - off.money.total) * 100), Math.round(est * 100));
        _ls.delete(hppIncKey(TY25));
        _ls.set(hppActualKey(TY25), '0.00'); calculate();
        assert.deepEqual(check.premium, { estimate: 0, actual: 0 }, 'what it paid is no estimate');
        assert.deepEqual(check.lumps, [], 'told a premium was missing, on a payslip they have said paid none');
        _ls.set(hppActualKey(TY25), '843.00'); calculate();
        assert.deepEqual(check.premium, { estimate: 0, actual: 843 });
        assert.deepEqual(check.lumps, [{ k: 'hpp', amount: 843 }], 'a figure not ticked in is offered, by its amount');
        _ls.set(hppIncKey(TY25), '1'); calculate();
        assert.deepEqual(check.lumps, [], 'ticked in: the estimate has it');
    });
    test('the tax is rough without Year to Date figures: after payday too, but never for a year’s first payslip, a code they cannot move, or with them in use', (t) => {
        const at = (/** @type {number} */ num, code = '1257L', when = new Date(2026, 11, 14, 9)) => {
            t.mock.timers.reset(); t.mock.timers.enable({ apis: ['Date'], now: when });
            /** @type {HTMLElement} */ (doc.getElementById('periodSelect')).innerHTML = `<option value="${num}" selected>x</option>`; type({ taxCode: code });
            assert.equal(calculate(), true); return check.rough;
        };
        assert.deepEqual([at(59), at(59, '1257L', new Date(2026, 11, 19, 9)), at(firstPNumOf(TY26)), at(59, 'BR'), at(59, '1257L M1')], [true, true, false, false, false]);
        _ls.set(ytdSrcKey(TY26), '58'); type({ ytdPay: '25200.00', ytdTax: '3298.00' });
        assert.equal(at(59), false, 'premise: they fit the code and are used');
        type({ ytdPay: '', ytdTax: '' });
    });
    test('no figure, no check: nothing is handed over while anything is unread', () => {
        setUnread('entries');
        assert.equal(calculate(), false);
        assert.equal(check, null);
    });
});

describe('the pass prices on nothing it could not read', () => {
    test('CONTROL: with every read answered, the payslip is priced', () => {
        assert.equal(calculate(), true);
        assert.match(net(), /^£[\d,]+\.\d\d$/);
        assert.deepEqual(unread, []);
    });

    for (const [what, key, part] of /** @type {const} */ ([
        ['the Year to Date source', () => ytdSrcKey(TY26), 'ytd'],
        ['the loans\' stop', () => SK.slPaidOff, 'settings'],
    ])) {
        test(`a refused read of ${what} makes the page unread — never priced as if nothing were stored`, () => {
            assert.equal(calculate(), true, 'premise: priced while storage answers');
            _failRead.add(key());
            assert.equal(calculate(), false, 'the payslip was priced on a read storage refused');
            assert.deepEqual(unread, [part]);
            assert.equal(unreadNow(), part);
            assert.doesNotMatch(net(), /\d/, 'no take-home is drawn from figures nobody read');
        });
    }
});

// 2027/28 ON THE REAL PASS (owner, 23 Dec 2026): its own figures, worked by hand from GOV.UK's, and what is not published
// yet is SAID beside the figure it priced. A CEA's ordinary payslip: 140h × £21.486 + £286.10 London = £3,294.14, less
// £151.86 pension = £3,142.28 to be taxed.
describe('2027/28 prices on its own figures, and says where one is last year\'s', () => {
    const TY27 = /** @type {any} */ (TAX_YEARS.find((/** @type {any} */ t) => t.label === '2027/28'));
    const summary = () => (doc.getElementById('summary')?.textContent ?? '').replace(/\s+/g, ' ');
    const priced = (/** @type {string} */ code, /** @type {string} */ plan, ty = TY27) => {
        /** @type {HTMLElement} */ (doc.getElementById('periodSelect')).innerHTML = `<option value="${firstPNumOf(ty)}" selected>x</option>`;
        /** @type {HTMLInputElement} */ (doc.getElementById('taxCode')).value = code;
        /** @type {HTMLInputElement} */ (doc.getElementById('pensionAmt')).value = '151.86';
        const loans = [.../** @type {HTMLSelectElement} */ (doc.getElementById('studentLoan')).options];
        for (const o of loans) o.selected = false;
        for (const o of loans) if (o.value === plan) o.selected = true;   // last: linkedom's select answers with the last one set
        assert.equal(calculate(), true);
        return summary();
    };

    test('the payslip check is told Your Settings’ loan and what ANY plan would take from this pay, whichever is chosen, left out, or stopped', () => {
        priced('1257L', 'plan1', TY26); const own = check.figuresOn({}).money.sl, takes = (/** @type {string} */ plan, pg = false, slip = {}) => check.loan.takes(slip, {}, 0, { plan, pg });
        assert.deepEqual(check.loan.on, { plan: 'plan1', pg: false }); assert.ok(own > 0); assert.equal(takes('plan1'), own);
        assert.ok(takes('plan5') > own && takes('plan2') < own && takes('plan1', true) > own, 'each its own amount'); assert.equal(takes('none'), 0);
        assert.ok(takes('plan1', false, { ot: 600 }) > own, 'on the hours the payslip shows');
        const skip = /** @type {HTMLInputElement} */ (doc.getElementById('slSkipCheck')); skip.checked = true; calculate();
        assert.equal(check.figuresOn({}).money.sl, 0, 'premise: left out of this payslip'); assert.equal(takes('plan1'), own); skip.checked = false;
        priced('1257L', 'none', TY26); assert.equal(check.figuresOn({}).money.sl, 0); assert.equal(takes('plan1'), own, 'the same whichever this page has');
    });
    test('1257L, no loan: £435.00 tax, £174.02 NI, £2,533.26 home, and nothing to explain', () => {
        const s = priced('1257L', 'none');
        assert.match(s, /Income Tax−£435\.00/);
        assert.match(s, /National Insurance−£174\.02/);
        assert.equal(net(), '£2,533.26');
        assert.doesNotMatch(s, /published yet/);
    });

    test('Plan 5 over £26,025 a year takes £102', () => assert.match(priced('1257L', 'plan5'), /Student Loan−£102\.00/));

    for (const [code, plan, says] of /** @type {const} */ ([
        ['S1257L', 'none', 'The 2027/28 Scottish tax bands aren’t published yet, so this uses 2026/27’s.'],
        ['1257L', 'plan4', 'The 2027/28 Plan 4 (Scotland) threshold isn’t published yet, so this uses 2026/27’s.'],
    ])) test(`${code}, ${plan}: priced on last year's figure, and the row says so; a 2026/27 payslip does not`, () => {
        const said = priced(code, plan);
        assert.ok(said.includes(says), said);
        assert.doesNotMatch(priced(code, plan, TY26), /published yet/);
    });
});
