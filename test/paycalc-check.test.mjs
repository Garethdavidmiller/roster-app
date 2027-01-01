// @ts-check
// @lane hygiene
/**
 * paycalc-check.test.mjs — "Check Your Payslip": the rules (paycalc-check.js) and the words (paycalc-check-html.js).
 * Run: node scripts/run-tests.mjs test/paycalc-check.test.mjs   (part of `npm run test:hygiene`)
 *
 * What the pass hands it is paycalc-price-and-paint.test.mjs's; the taps, the saves and what they change on the page are
 * e2e/paycalc-check.spec.js's. The payslip here is priced by the real engine. Figures invented.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { computeGross, pricePayslip, getThresholds } from '../paycalc-calc.js';
import { answersNow, clearNote, LINES, checkFigures, checkView, answerFor, newCheck, checkFrom, dropStale, asShown, calendarWeeks, hoursAsSlip, askText, readAsk, matchText, readMatch, movedOut } from '../paycalc-check.js';
import { toAsk } from '../paycalc-check-owed.js';
import { basicUnsure, checkHtml, headOf, headOfLast, lumpAdded, whichHtml, missingWhich, noteText, moveBy, minsOf, peerDaysIn } from '../paycalc-check-html.js';
import { paidAt, rateNote } from '../paycalc-check-rate.js';
import { loansTaking, loanWhich, loanHtml, loanAsk, loanKey, loanOf } from '../paycalc-check-loan.js';
import { appStylesheetFiles } from '../scripts/app-pages.mjs';
import { read } from './lib/source-scan.mjs';

/** @typedef {import('../paycalc-check.js').CheckFigures} CheckFigures */
const NOTHING = { bank: null, total: null, pension: null, tax: null, ni: null };

/** A 2026/27 payslip's figures, from the engine. @param {Record<string, any>} [o] @returns {CheckFigures} */
function figures({ sat = 8, bh = 0, bhOt = 0, ot = 6.5, rdw = 8, sun = 7.25, box = 0, peer = 0, other = 0, pension = 151.86, bp = 0, hpp = 0, plan = 'none' } = {}) {
    const parts = /** @type {any} */ ({ ...computeGross({ effContr: 140, rate: 21.49, satHrs: sat, bhHrs: bh, bhOtHrs: bhOt, oHrs: ot, rHrs: rdw, sHrs: sun,
        bHrs: box, peerDays: peer, otherAdj: other, london: 286.10 }), london: 286.10, bhOtHrs: bhOt, oHrs: ot, rHrs: rdw, sHrs: sun, bHrs: box });
    const grossWithBp = parts.gross + bp + hpp;
    const priced = pricePayslip({ gross: grossWithBp, pension, taxCode: '1257L', thresholds: getThresholds('2026/27'), plan, pgLoan: false });
    return checkFigures({ parts, inputs: /** @type {any} */ ({ pension, grossWithBp, bpThisPeriod: bp, hppForPeriod: hpp }), priced, peerDays: peer, other });
}
/** An ordinary payslip, but for its figures and what is known of it. */
const VIEW = { hasBh: false, hasBox: false, premium: null, hasBp: false, rough: false, kind: /** @type {const} */ ('hours') };
/** @param {CheckFigures} f @param {import('../paycalc-check.js').Check} [check] @param {Record<string, number|null>} [kept] */
const view = (f, check = newCheck(), kept = NOTHING, days = {}) => checkView({ ...VIEW, figures: f, check, kept, ...days });
/** Answer the question in hand. @param {import('../paycalc-check.js').Check} check @param {CheckFigures} f @param {...('same'|'diff')} said */
function say(check, f, ...said) { return sayOn({}, check, f, ...said); }
/** …on a payslip with these about it. @param {Record<string, any>} days @param {import('../paycalc-check.js').Check} check @param {CheckFigures} f @param {...('same'|'diff')} said */
function sayOn(days, check, f, ...said) {
    for (const s of said) {
        const v = view(f, check, NOTHING, days), k = v.step === 'lines' ? v.now ?? '' : v.step;
        check.said[k] = { said: s, fig: k === 'bank' ? v.net : k === 'total' ? v.total : f.money[k] };
    }
    return view(f, check, NOTHING, days);
}
/** `dropStale` against this page's own figures, at a take-home. @param {import('../paycalc-check.js').Check} check @param {{ mine: CheckFigures, net: number, premiumKnown?: boolean, byHand?: boolean, settling?: boolean }} now */
const drop = (check, { mine, net, ...now }) => dropStale(check, { priced: () => ({ ...mine, money: { ...mine.money, net } }), ...now });
const words = (/** @type {string} */ html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
/** Your Settings' loan, and what any other would take from this pay, by the engine. @param {string} [on] @param {{ pay?: number, year?: string, stopped?: string }} [o] @returns {import('../paycalc-check-loan.js').LoanFacts} */
const loanFacts = (on = 'none', { pay = 3587.33, year = '2026/27', stopped = '' } = {}) => ({ on: loanOf(on), stopped,
    takes: l => pricePayslip({ gross: pay, pension: 151.86, taxCode: '1257L', thresholds: getThresholds(year), plan: l.plan, pgLoan: l.pg }).sl });
/** @param {Partial<import('../paycalc-check-html.js').CheckFacts>} [o] @returns {import('../paycalc-check-html.js').CheckFacts} */
const facts = (o = {}) => ({ payslip: '18 December', next: '15 January', kind: 'hours', mine: figures(), own: o.mine ?? figures(), late: {}, looked: 0, since: {}, owedWeeks: () => [], code: { shown: '1257L', recognised: true }, ytd: { copy: '', from: '', next: false },
    lumps: [], premium: null, inScheme: true, loanOff: false, loan: loanFacts(), weeks: () => [], rates: null, rate: 0, ...o });

describe('the lines are the payslip’s, and they add up to it', () => {
    test('every pay line, the pension as a minus, makes Pay And Allowance Totals; that less the deductions is Credited to Bank', () => {
        const f = figures({ sat: 16 + 5 / 6, bh: 8, bhOt: 3, box: 8, peer: 2, other: -12.34, bp: 200, hpp: 150, plan: 'plan2' }), m = f.money;
        const sum = (/** @type {'pay'|'ded'} */ half) => LINES.filter(l => l.half === half).reduce((n, l) => n + m[l.k], 0);
        assert.ok(LINES.every(l => l.k in m), 'a line with no figure');
        assert.ok(LINES.filter(l => l.k !== 'other').every(l => l.k === 'pension' ? m[l.k] < 0 : m[l.k] > 0), 'premise: every line carries money');
        assert.ok(Math.abs(sum('pay') - m.total) < 0.06, `${sum('pay')} against ${m.total}`);
        assert.ok(Math.abs(m.total - sum('ded') - m.net) < 0.005);
    });
    test('Peer Training prints as extra Basic Pay, hours and money', () => {
        const none = figures(), two = figures({ peer: 2 });
        assert.equal(two.hours.basic - none.hours.basic, 4);
        assert.equal(Math.round((two.money.basic - none.money.basic) * 100), Math.round(4 * 21.49 * 100));
    });
    test('a pension larger than the pay is shown as all of it', () => assert.equal(figures({ pension: 99999 }).money.total, 0));
});

describe('the bank first, then the half that differs', () => {
    const f = figures();
    test('the same bank ends it in one answer', () => assert.equal(say(newCheck(), f, 'same').step, 'done'));
    test('different: the totals say which half — the pay lines, or the deductions', () => {
        assert.equal(say(newCheck(), f, 'diff').step, 'total');
        const pay = say(newCheck(), f, 'diff', 'diff'), ded = say(newCheck(), f, 'diff', 'same');
        assert.deepEqual([pay.half, pay.now, ded.half, ded.now], ['pay', 'basic', 'ded', 'tax']);
        assert.deepEqual(pay.rows.map(r => r.line.k), ['basic', 'sat', 'london', 'ot', 'rdw', 'sun', 'pension'], 'only lines with something on them');
        assert.deepEqual(ded.rows.map(r => r.line.k), ['tax', 'ni']);
    });
    test('down the half a line at a time; past the last, nothing is asked and the lines it has none of are offered', () => {
        const check = newCheck();
        assert.equal(say(check, f, 'diff', 'diff', 'same', 'same').now, 'london');
        const end = say(check, f, 'same', 'same', 'same', 'same', 'same');
        assert.equal(end.now, null);
        assert.deepEqual(end.absent.map(l => l.k), [], 'no bank holiday, Boxing Day, premium or pay rise’s lump in this payslip, so none is offered');
        assert.deepEqual(view(figures({ ot: 0 }), check, NOTHING, { hasBh: true, hasBox: true }).absent.map(l => l.k), ['bh', 'bhOt', 'box', 'ot']);
        // Their cards fill in ONE payslip: typed from any other, the figure landed on that one (audit, 26 Dec 2026).
        assert.deepEqual(view(f, check, { ...NOTHING, hpp: 843 }, { premium: { estimate: 0, actual: 843 }, hasBp: true }).absent.map(l => l.k), ['bp', 'hpp']);
    });
    test('a different line stays in hand until it is carried on past; one opened by hand is the one asked', () => {
        const check = newCheck();
        assert.equal(say(check, f, 'diff', 'diff', 'diff').now, 'basic');
        check.skip.basic = true;
        assert.equal(view(f, check).now, 'sat');
        check.open = 'basic';
        assert.equal(view(f, check).now, 'basic');
    });
});

describe('an answer belongs to the figure it was given for', () => {
    test('hours changed: the lines that moved are asked again, and the rest stand', () => {
        const check = newCheck(), before = figures(), after = figures({ ot: 8.25 });
        say(check, before, 'diff', 'diff', 'same', 'same', 'same', 'same');
        const v = view(after, check);
        assert.equal(v.step, 'bank', 'the bank moved, so it is asked again');
        assert.equal(answerFor('sat', after.money.sat, check, NOTHING), 'same');
        assert.equal(answerFor('ot', after.money.ot, check, NOTHING), null);
        assert.equal(view(before, check).step, 'lines', 'put back, and so are the answers');
    });
    test('what the payslip says is kept, and answers by itself: £2 on the bank and the tax, a penny on the pension', () => {
        const none = newCheck();
        for (const [k, held, fig, want] of /** @type {[string, number, number, string][]} */ ([
            ['bank', 2700, 2702, 'same'], ['bank', 2700, 2702.01, 'diff'], ['bank', 2700, 2697.99, 'diff'], ['tax', 400, 401.99, 'same'],
            ['total', 3000, 3000.05, 'same'], ['total', 3000, 3000.2, 'diff'], ['ni', 200, 200.2, 'diff'],
            ['pension', 151.86, -151.86, 'same'], ['pension', 151.86, -151.87, 'diff']])) {
            assert.equal(answerFor(k, fig, none, { ...NOTHING, [k]: held }), want, `${k}: ${held} kept, ${fig} shown`);
        }
        assert.equal(answerFor('bank', 0, none, { ...NOTHING, bank: 0 }), 'same', 'a kept £0 is a figure');
        const f = figures();
        assert.equal(view(f, none, { ...NOTHING, bank: f.money.net - 1.5 }).step, 'done', 'a take-home typed in the older box');
        assert.equal(view(f, none, { ...NOTHING, bank: f.money.net - 40 }).step, 'total');
    });
    // "Same" is said of a figure up to £2 out, so the payslip's own can be that far from it (an outside review of v31.37).
    test('what matched before is this page’s figure then: as near is the same, twice as far is asked again, and beyond that it differs', () => {
        for (const [k, at, fig, want] of /** @type {[string, number, number, string|null][]} */ ([
            ['bank', 2700, 2700, 'same'], ['bank', 2700, 2698, 'same'], ['bank', 2700, 2702.01, null], ['bank', 2700, 2696, null], ['bank', 2700, 2704.01, 'diff'],
            ['tax', 400, 403, null], ['total', 3000, 3000.05, 'same'], ['total', 3000, 3000.1, null], ['ni', 200, 200.2, 'diff'], ['pension', 151.86, -151.87, null], ['pension', 151.86, -151.88, 'diff']])) {
            assert.equal(answerFor(k, fig, newCheck(), NOTHING, { [k]: at }), want, `${k}: matched at ${at}, ${fig} shown`);
        }
        assert.equal(answerFor('bank', 2703, newCheck(), { ...NOTHING, bank: 2700 }, { bank: 2703 }), 'diff', 'an amount typed off the payslip outranks it');
        const f = figures();
        assert.equal(checkView({ ...VIEW, figures: f, check: newCheck(), kept: NOTHING, matched: { bank: f.money.net - 1.5 } }).step, 'done');
        assert.equal(checkView({ ...VIEW, figures: f, check: newCheck(), kept: NOTHING, matched: { bank: f.money.net - 3 } }).step, 'bank', 'asked again');
    });
    test('neither a match nor a figure of an older visit is ever called theirs', () => {
        const f = figures(), at = (/** @type {Record<string, number|null>} */ kept, /** @type {Record<string, number>} */ matched) => words(checkHtml(checkView({ ...VIEW, figures: f, check: newCheck(), kept: { ...NOTHING, ...kept }, matched }), facts(), newCheck()));
        assert.match(at({}, { bank: 3301.93 }), /It matched at £3,301\.93/);
        assert.match(at({ bank: 3301.93 }, {}), /£3,301\.93 when you last checked/);
        for (const html of [at({}, { bank: 3301.93 }), at({ bank: 3301.93 }, {})]) assert.doesNotMatch(html, /£3,301\.93 on yours/);
        assert.doesNotMatch(at({}, { bank: f.money.net }), /It matched at/, 'and the very figure shown is not said twice');
    });
    test('what matched is written and read back by question, and anything else in the field is nothing', () => {
        const all = { bank: 3301.93, total: 4000, pension: 151.86, tax: 0, ni: 209.8 };
        assert.equal(matchText(all), 'bank:3301.93 total:4000.00 pension:151.86 tax:0.00 ni:209.80');
        assert.deepEqual(readMatch(matchText(all)), all);
        for (const [text, want] of /** @type {[unknown, Record<string, number>][]} */ ([[null, {}], ['', {}], [12, {}], ['bank:abc tax:4.00', { tax: 4 }], ['rdw:8.00 toString:1.00 bank:-5.00 bank:5', {}]])) {
            assert.deepEqual(readMatch(text), want, `${text}`);
        }
    });
    test('what was said on this visit outranks what is kept', () => {
        const check = newCheck(), f = figures();
        check.said.bank = { said: 'diff', fig: f.money.net };
        assert.equal(view(f, check, { ...NOTHING, bank: f.money.net }).step, 'total');
    });
});

describe('hours the member keeps against the payslip', () => {
    test('the form’s hours are read as the payslip’s for that line alone, a figure of none included', () => {
        const read = hoursAsSlip(cat => (cat === 'sat' ? 7.5 : 3), { rdw: 0, ot: 330 });
        const onTop = hoursAsSlip(() => 3, { ot: 330 }, { rdw: 480, ot: 60 });
        assert.deepEqual([onTop('rdwH'), onTop('otH'), onTop('satH')], [11, 5.5, 3], 'an earlier payslip’s hours come on top of this page’s own, never on top of the payslip’s');
        assert.deepEqual([read('satH', 'satM'), read('rdwH', 'rdwM'), read('otH', 'otM'), read('sunH', 'sunM')], [7.5, 0, 5.5, 3]);
    });
    test('the disputed line stays on the list at none, and the end asks the manager: the hours, the £ and the dates, never a £ in the note', () => {
        const check = newCheck(), slip = figures({ rdw: 0 }), day = new Date(2026, 11, 3, 12);
        check.slip.rdw = 0; check.said.rdw = { said: 'diff', fig: 0 }; check.skip.rdw = true;
        assert.ok(say(check, slip, 'diff', 'diff').rows.some(r => r.line.k === 'rdw' && r.answer === 'diff'));
        const f = facts({ weeks: cat => (cat === 'rdw' ? [{ week: new Date(2026, 11, 5, 12), days: [day], mins: 480 }] : []) });
        check.said.bank = { said: 'same', fig: slip.money.net };
        const v = view(slip, check), html = words(checkHtml(v, f, check)), less = (figures().money.net - slip.money.net).toFixed(2);
        assert.match(html, new RegExp(`Ask Resources or your manager about Rest Day Working You worked 8h , and your payslip shows none \\. That’s about £${less} less in your bank, and it’s the only difference\\.`));
        assert.equal(noteText(v, f, check), 'Hello. I’ve checked my 18 December payslip: it shows nothing for RDW 1.25, and I worked 8h of Rest Day Working (Thu 3 Dec). Could you look into it, please?');
        assert.doesNotMatch(noteText(v, facts(), check), /\(/, 'no dates where the calendar has none');
        assert.doesNotMatch(noteText(v, facts({ weeks: () => [{ week: day, days: [day], mins: 300 }] }), check), /\(/, 'nor where its hours are not the hours claimed');
    });
    test('two of them are both in the note, and neither is "the only difference"', () => {
        const check = newCheck(), slip = figures({ rdw: 0, ot: 5 });
        Object.assign(check.slip, { rdw: 0, ot: 300 }); check.said.bank = { said: 'same', fig: slip.money.net };
        const html = words(checkHtml(view(slip, check), facts(), check));
        assert.match(html, /Ask Resources or your manager about Rest Day Working and Overtime/);
        assert.doesNotMatch(html, /only difference/);
        assert.match(html, /it shows nothing for RDW 1\.25, and I worked 8h of Rest Day Working; it shows 5\.00 hours for Overtime 1\.25, and I worked 6h 30m of Overtime/);
    });
});

describe('the page changed by hand', () => {
    test('a dispute the page now agrees with is dropped; one it does not stands', () => {
        const check = newCheck();
        Object.assign(check.slip, { rdw: 0, ot: 300 });
        drop(check, { mine: figures({ rdw: 0 }), net: 1 });
        assert.deepEqual(check.slip, { ot: 300 });
    });
    test('money moved onto a line shows there, and goes once the adjustment box no longer carries it', () => {
        const check = newCheck(), f = figures({ other: -100 });
        check.moved.basic = -100; check.carried = -100;
        const shown = asShown(f, check.moved).money;
        assert.deepEqual([Math.round((f.money.basic - shown.basic) * 100), shown.other, shown.total], [10000, 0, f.money.total]);
        drop(check, { mine: f, net: 1 });
        assert.deepEqual([check.moved, check.asleep], [{ basic: -100 }, null], 'still carried');
        drop(check, { mine: figures(), net: 1 });
        assert.deepEqual(check.moved, {});
    });
    // An independent read of v31.77 (29 Dec 2026): the ± pressed twice, or a digit deleted and typed back, left the box as "Use £…" had and the line forgotten, so the tick came back.
    test('…and is ASLEEP then, never dropped: counted nowhere while the box holds something else, and the payslip’s again once it holds what it held', () => {
        const check = Object.assign(newCheck(), { moved: { basic: -246.36, london: 13.9 }, carried: -232.46 });
        const boxes = [100, 232.46, 0, -232.45, -232.47];   // another amount, the sign turned, emptied, and a penny either side
        for (const other of boxes) {
            drop(check, { mine: figures({ other }), net: 1 });
            assert.deepEqual([check.moved, check.asleep], [{}, { moved: { basic: -246.36, london: 13.9 }, carried: -232.46 }], `the box holding ${other}`);
            assert.deepEqual(movedOut(check.moved), [], 'nothing is asked about a line the page no longer shows as the payslip’s');
        }
        drop(check, { mine: figures({ other: -232.46 }), net: 1 });
        assert.deepEqual([check.moved, check.carried, check.asleep], [{ basic: -246.36, london: 13.9 }, -232.46, null], 'put back: taken again, both lines');
        assert.deepEqual(movedOut(check.moved).map(o => o.k), ['basic', 'london']);
        // What the box held then is the test, not what it was last seen to hold: a line taken since has its own.
        Object.assign(check, { asleep: { moved: { basic: -50 }, carried: -50 }, moved: {}, carried: 20 });
        drop(check, { mine: figures({ other: 20 }), net: 1 });
        assert.deepEqual([check.moved, check.asleep?.carried], [{}, -50], 'the box holds what it was given since, not what the sleeping line had');
        drop(check, { mine: figures({ other: -50 }), net: 1 });
        assert.deepEqual([check.moved, check.carried, check.asleep], [{ basic: -50 }, -50, null]);
    });
    test('a new check has no line asleep, and one read back from what is kept has none either: the first look at the box says', () => {
        assert.deepEqual([newCheck().asleep, checkFrom({}, {}, 0, { basic: -246.36 }, -246.36).asleep], [null, null]);
    });
    test('words about a take-home that has moved on go with their undo', () => {
        const check = newCheck();
        Object.assign(check, { note: 'Overtime is now 8h.', at: 2700, undo: () => {}, changes: [{ name: 'Overtime', from: 390, now: 'It’s now 8h.' }] });
        drop(check, { mine: figures(), net: 2700 });
        assert.ok(check.note && check.undo);
        drop(check, { mine: figures(), net: 2701 });
        assert.deepEqual([check.note, check.undo, check.changes], ['', null, []]);
        // "Different" at the bank takes the words down first; the change was then named for good, put back or not.
        Object.assign(check, { at: 2700, changes: [{ name: 'Overtime', from: 390, now: 'It’s now 8h.' }] });
        drop(check, { mine: figures(), net: 2700 });
        assert.equal(check.changes.length, 1);
        drop(check, { mine: figures(), net: 2701 });
        assert.deepEqual(check.changes, []);
    });
    test('…and with a box the check wrote in, changed since at the very same take-home', () => {
        const check = newCheck();
        Object.assign(check, { note: 'The tax code is now 1190L.', at: 2700, undo: () => {}, wrote: { taxCode: '1190L' }, changes: [{ name: 'The tax code', from: '1257L', now: 'It’s now 1190L.' }] });
        drop(check, { mine: figures(), net: 2700, byHand: true });
        assert.deepEqual([check.note, check.undo, check.changes, check.wrote], ['', null, [], {}]);
    });
    test('…and with NOTHING SAID left to drop: a box left in `wrote` after its words had gone made the next change look changed by hand, and its note and Undo went as they were written', () => {
        const check = Object.assign(newCheck(), { wrote: { taxCode: '1190L' } });
        drop(check, { mine: figures(), net: 2700, byHand: true });
        assert.deepEqual(check.wrote, {});
    });
    test('a take-home still waiting for the calendar has not moved on: a payslip come back to is priced once without its gold hours, and the words and their Undo stay', () => {
        const undo = Object.assign(() => true, { stands: () => true }), said = { note: 'Overtime is now 8h.', at: 2700, undo, changes: [{ name: 'Overtime', from: 390, now: 'It’s now 8h.' }] };
        const check = Object.assign(newCheck(), said);
        drop(check, { mine: figures(), net: 2640, settling: true });
        assert.deepEqual([check.note, check.undo, check.changes.length], [said.note, undo, 1]);
        drop(check, { mine: figures(), net: 2640 });
        assert.deepEqual([check.note, check.undo, check.changes], ['', null, []], 'read, and still not that take-home: they go');
    });
});

describe('calendarWeeks — one entry for each line the payslip prints', () => {
    const day = (/** @type {number} */ d, type = 'rdw', guessed = false) => ({ date: new Date(2026, 11, d, 12), type, mins: 480, guessed });
    test('by the Saturday the week ended: a Sunday starts the next one', () => {
        const got = calendarWeeks([day(1), day(5), day(6), day(12, 'sat')], 'rdw').map(w => [w.week.getDate(), w.days.map(d => d.getDate()), w.mins]);
        assert.deepEqual(got, [[5, [1, 5], 960], [12, [6], 480]]);
    });
    test('nothing at all where a day’s hours are only the calendar’s default: nobody is sent to look for them', () => {
        assert.equal(calendarWeeks([day(1), day(8, 'rdw', true)], 'rdw'), null);
        assert.equal(calendarWeeks([day(1), day(8, 'bh', true)], 'rdw')?.length, 1, 'another kind’s default does not matter');
    });
});

describe('what the check says', () => {
    const walk = (/** @type {('same'|'diff')[]} */ said, o = {}, more = {}) => {
        const check = Object.assign(newCheck(), more), f = figures();
        return checkHtml(say(check, f, ...said), facts({ mine: f, ...o }), check);
    };
    test('it never says anything in red, and never a £ of someone’s in the group’s name without its line', () => {
        for (const html of [walk([]), walk(['diff']), walk(['diff', 'diff', 'diff']), walk(['diff', 'same', 'diff']), walk(['same'])]) {
            assert.doesNotMatch(html, /error|wrong|mistake/i);
            for (const [, name] of html.matchAll(/role="group" aria-label="([^"]+)"/g)) assert.match(name, /^[A-Z].*, .*£[\d,.]+\. Is it the same on your payslip\?$/);
        }
    });
    test('an hours line lists the calendar’s weeks before it is answered — only where they are the hours on this page', () => {
        const week = (/** @type {number} */ mins) => () => [{ week: new Date(2026, 11, 5, 12), days: [new Date(2026, 11, 3, 12)], mins }];
        const toRdw = /** @type {('same'|'diff')[]} */ (['diff', 'diff', 'same', 'same', 'same', 'same']), at = (/** @type {number} */ mins, o = {}) => words(walk(toRdw, { weeks: week(mins), ...o }));
        assert.match(at(480), /Each line is dated the Saturday its week ended 05\/12 Thu 3 Dec 8\.00 Same Different/);
        assert.match(at(300), /a rest day you came in on\. Each week has a line of its own\. Same Different/);
        assert.match(words(walk([...toRdw, 'diff'], { weeks: week(300) })), /Your calendar has these instead 05\/12 Thu 3 Dec 5\.00 Hours on your payslip It’s not there More than one line\? Add them together\./);
        // One line for the whole payslip: rostered Saturdays with an Hours column, and every line without one (seen 27 Dec 2026). Nobody is sent to look for a line a week.
        const sat = (o = {}) => words(walk(['diff', 'diff', 'same'], { weeks: week(480), ...o }));
        for (const html of [sat(), sat({ kind: 'plain' }), at(480, { kind: 'plain' })]) {
            assert.match(html, /Your calendar’s days, by the Saturday each week ended 05\/12 Thu 3 Dec/);
            assert.doesNotMatch(html, /Each week has a line|Each line is dated/);
        }
    });
    test('the tax: the code first, then how payroll works it out, each naming the payslip its figures come from', () => {
        const at = (o = {}, more = {}) => words(walk(['diff', 'same', 'diff'], o, more));
        assert.match(at(), /Check the Tax Code first\. .*Is it 1257L \? It can be printed “1257L \/ 0”\. Yes, 1257L No, different/, 'as the payslip prints it, or “No, different” is the natural answer to a code that is the same');
        assert.doesNotMatch(at({ code: { shown: '1257L M1', recognised: true } }), /It can be printed/, 'nobody has seen how a week 1 code is printed');
        assert.match(at({ code: { shown: 'BR', recognised: true } }), /Is it BR \? It can be printed “BR \/ 0”\./);
        assert.doesNotMatch(at({ ytd: { copy: '20 Nov', from: '', next: true } }), /Year to Date/, 'never before the code');
        const yes = { codeOk: '1257L' };
        assert.match(at({ ytd: { copy: '20 Nov', from: '', next: true } }, yes), /Copy the Year to Date figures from your 20 Nov payslip, and this estimate will too\. Open Year to Date Figures/);
        assert.match(at({ ytd: { copy: '', from: '20 Nov', next: true } }, yes), /as copied from your 20 Nov payslip, so check they came from that one/);
        assert.match(at({ ytd: { copy: '', from: '', next: true } }, yes), /Copy this payslip’s Year to Date figures, and your next estimate will be closer/);
        assert.doesNotMatch(at({}, yes), /Year to Date/, 'a code they cannot move');
        assert.match(at({ code: { shown: 'OT', recognised: false } }), /The Tax Code in Your Settings, OT , isn’t one the calculator recognises/);
        assert.match(at({ code: { shown: '1190L', recognised: true } }, yes), /Is it 1190L/, 'another code is asked about again');
    });
    test('a tax code that could not be quoted on the page is described, and the loan left out of this payslip is offered back', () => {
        assert.match(words(walk(['diff', 'same', 'diff'], { code: { shown: '', recognised: false } })), /The Tax Code in Your Settings isn’t one the calculator recognises/);
        const missing = (/** @type {boolean} */ loanOff) => words(walk(['diff', 'same', 'same', 'same'], { loanOff }, { extra: 'sl', open: 'sl' }));
        assert.match(missing(true), /This page says no student loan was taken this time\. It was taken Puts it back/);
        assert.match(missing(false), /Not on this estimate .* Your Settings have no student loan\. Student Loans on your payslip \(£\) The amount tells this page which plan it is\./);
    });
    test('THE STUDENT LOAN: the amount on the payslip names the plan, whichever this page has, over every pay from £2,300 to £6,000; two at the very most', () => {
        const every = ['plan1', 'plan2', 'plan4', 'plan5'].flatMap(p => [p, `${p}+pg`]).concat('none+pg'); let two = 0, asked = 0;
        for (let pay = 2300; pay <= 6000; pay += 9.37) for (const took of every) {
            const loan = loanFacts('none', { pay }), v = loan.takes(loanOf(took)); if (!v) continue;
            const found = loansTaking(v, loan).map(loanKey), told = loan.takes({ ...loanOf(took), pg: false }) > 0 ? took : 'none+pg';
            assert.ok(found.includes(told), `£${pay}: ${took} takes £${v}, and it says ${found}`); assert.ok(found.length <= 2, `£${pay}: ${found}`);
            asked++; if (found.length > 1) two++;
        }
        assert.ok(asked > 2500 && two > 0 && two / asked < 0.06, `${two} of ${asked} could be either`);
        assert.deepEqual(loansTaking(99, loanFacts()), [], 'no plan’s: none is guessed');
        assert.deepEqual(loansTaking(loanFacts('none', { pay: 3000 }).takes(loanOf('none+pg')), loanFacts('plan4', { pay: 2700 })).map(loanKey), [], 'and nothing near it');
        const low = loanFacts('plan4', { pay: 2700 }); assert.equal(low.takes(loanOf('plan4')), 0, 'premise: too little for Plan 4');
        assert.deepEqual(loansTaking(low.takes(loanOf('plan4+pg')), low).map(loanKey), ['plan4+pg'], 'their own plan is kept beside a Postgraduate Loan, though it takes nothing');
        const before = loanFacts('plan1', { year: '2025/26' }); assert.equal(before.takes(loanOf('plan5')), 0); assert.ok(loansTaking(before.takes(loanOf('plan2')), before).every(l => l.plan === 'plan2'), 'nobody repaid Plan 5 then');
    });
    test('…£1 out is a penny of rounding, but only where no plan takes it exactly; and this page’s own is counted as the same', () => {
        const loan = loanFacts('plan1'), at = (/** @type {number} */ v, on = 'plan1', left = true) => words(loanWhich(v, on === 'none' ? 0 : loan.takes(loanOf(on)), loanFacts(on), left));
        const [one, two] = [loan.takes(loanOf('plan1')), loan.takes(loanOf('plan2'))];
        assert.deepEqual(loansTaking(two + 1, loan).map(loanKey), ['plan2']); assert.deepEqual(loansTaking(two + 2, loan), []);
        assert.equal(at(one), 'That’s the same as this page. Count it as the same'); assert.equal(at(one - 1), 'That’s only £1 out, which is rounding. Count it as the same');
        assert.equal(at(two), 'That’s what Plan 2 takes , and this page has Plan 1. Which is right? Plan 2 is right So change Your Settings Plan 1 is right So ask about it');
        assert.equal(at(two, 'none'), 'That’s what Plan 2 takes , and this page has no loan. Which is right? Use Plan 2 Adds it to Your Settings I don’t have a loan So ask about it');
        assert.match(at(loan.takes(loanOf('plan1+pg'))), /That’s what Plan 1 with a Postgraduate Loan takes .* Plan 1 \+ Postgraduate is right/);
        assert.equal(at(99, 'plan1', false), '', 'half an amount is no plan’s'); assert.match(at(99), /^No plan takes that from the pay on this page, so check the amount\. Open Your Settings/);
        assert.equal(loanWhich(null, one, loan, true) + loanWhich(0, one, loan, true), '');
        const both = loanFacts('plan1', { pay: 3700 }), v = both.takes(loanOf('plan2')); assert.equal(v, both.takes(loanOf('none+pg')), 'premise: these two take the same here');
        const html = loanWhich(v, both.takes(loanOf('plan1')), both, true);
        assert.match(words(html), /^That could be a Postgraduate Loan or Plan 2 : they take the same from this pay\. This page has Plan 1\. Which is right\? Postgraduate .* Plan 2 .* Plan 1 is right So ask about it$/);
        assert.deepEqual([...html.matchAll(/data-do="plan" data-at="([^"]+)"/g)].map(m => m[1]), ['none+pg', 'plan2']);
        // £1 out counts, so a figure between two that are £2 apart finds both: "the same" was untrue of those.
        const apart = { on: loanOf('none'), stopped: '', takes: (/** @type {{ plan: string, pg: boolean }} */ l) => (l.plan === 'plan2' ? 42 : 0) + (l.pg ? 40 : 0) };
        assert.deepEqual(loansTaking(41, apart).map(l => apart.takes(l)), [40, 42], 'premise: £41 is £1 from each');
        assert.match(words(loanWhich(41, 0, apart, true)), /^That could be a Postgraduate Loan or Plan 2 : they take nearly the same from this pay\. This page has no loan\./);
    });
    test('…one Your Settings say has stopped is sent there; and left different, the end says whom to ask, theirs or none', () => {
        assert.match(words(loanHtml('Student Loans', 0, false, loanFacts('plan1', { stopped: '20 Nov' }))), /^Your Settings say your student loan stopped from your 20 Nov payslip\. If yours still has one, change that there\. Open Your Settings/);
        assert.equal(loanAsk(loanFacts('none+pg')), 'If a Postgraduate\u00a0Loan is right, ask Resources or your manager about it.');
        const f = figures({ plan: 'plan1' }), end = (/** @type {CheckFigures} */ mine, /** @type {any} */ said, loan = loanFacts()) => { const check = newCheck(); say(check, mine, 'diff', 'same', 'same', 'same'); check.said.sl = said; check.skip.sl = true;
            return words(checkHtml(view(mine, check), facts({ mine, loan }), check)); };
        assert.match(end(f, { said: 'diff', fig: f.money.sl }, loanFacts('plan1')), /The only difference is the student loan\. If Plan 1 is right, ask Resources or your manager about it\./);
        assert.match(end(figures(), { said: 'diff', fig: 0 }), /Student Loans Not on this estimate .* The only difference is the student loan\. If you don’t have a student loan, ask Resources or your manager about it\./, 'the line stays, though this page has none');
    });
    test('…and with the tax out as well, an end with no loan on the page asks whether there is one, and never calls the tax the only difference', () => {
        const at = (/** @type {CheckFigures} */ mine) => { const check = newCheck(); say(check, mine, 'diff', 'same', 'diff'); check.skip.tax = true; say(check, mine, 'same'); if (mine.money.sl) say(check, mine, 'same'); return words(checkHtml(view(mine, check), facts({ mine }), check)); };
        assert.match(at(figures()), /The difference is the tax\..* Does yours take off a student loan too\? This page has none\. Student Loans/);
        assert.match(at(figures({ plan: 'plan2' })), /The only difference is the tax\./); assert.doesNotMatch(at(figures({ plan: 'plan2' })), /a student loan too/);
    });
    test('Basic Pay different: a Saturday or a bank holiday comes out of it, so it says to start there, by the payslip’s own names; once those are the same it does not', () => {
        const chips = (/** @type {string} */ html) => [...html.matchAll(/data-line="(\w+)" data-(open|extra)="\1">([^<]+)</g)].map(m => `${m[2]} ${m[1]} ${m[3]}`);
        const at = (/** @type {boolean} */ hasBh, /** @type {('same'|'diff')[]} */ ...said) => { const check = Object.assign(newCheck(), { open: 'basic' }), f = figures(); return checkHtml(sayOn({ hasBh }, check, f, 'diff', 'diff', ...said), facts({ mine: f }), check); };
        assert.match(words(at(true, 'diff')), /Rostered Saturday and bank holiday hours come out of Basic Pay\. If one of those lines is different too, start there: Basic Pay at the higher rate Bank Holiday Rostered 1\.25 Basic Pay on your payslip/);
        assert.deepEqual(chips(at(true, 'diff')).slice(0, 2), ['open sat Basic Pay at the higher rate', 'extra bh Bank Holiday Rostered 1.25']);
        assert.match(words(at(false, 'diff')), /Rostered Saturday hours come out of Basic Pay\. If that line is different too, start there: Basic Pay at the higher rate Basic Pay on your payslip/, 'no bank holiday in this payslip’s weeks');
        const check = newCheck(), f = figures(); sayOn({}, check, f, 'diff', 'diff', 'diff'); check.said.sat = { said: 'same', fig: f.money.sat };
        assert.doesNotMatch(words(checkHtml(view(f, check), facts({ mine: f }), check)), /come out of Basic Pay/, 'the Saturdays are the same, so they are not the reason');
    });
    test('the question in hand is no button: it has nothing to fold back to', () => {
        const html = walk(['diff', 'diff']);
        assert.doesNotMatch(html, /data-open="basic"/);
        assert.match(html, /data-open="sat"/);
    });
    test('the pay right and a deduction out is good news, said so; every deduction the same, it asks what else is taken off', () => {
        assert.match(words(walk(['diff', 'same', 'diff'], {}, { skip: { tax: true } })), /NI - A/);
        const f = figures(), end = (/** @type {Record<string, any>} */ o = {}, /** @type {Record<string, any>} */ fx = {}) => { const check = Object.assign(newCheck(), { skip: { tax: true }, codeOk: '1257L' }, o);
            return checkHtml(say(check, f, 'diff', 'same', 'diff', 'same'), facts({ ytd: { copy: '', from: '', next: true }, ...fx }), check); };
        assert.match(words(end()), /Your pay before tax matches The difference is the tax\. Copy this payslip’s Year to Date figures, and your next estimate will be closer\. Open Year to Date Figures/);
        // An earlier payslip's figures to copy: the button used to stand there bare, its reason left behind in the Tax line's help.
        assert.match(words(end({}, { ytd: { copy: '20 November', from: '', next: true } })), /The difference is the tax\. Copy the Year to Date figures from your 20 November payslip, and this estimate will work your tax out as payroll does\. Open Year to Date Figures/);
        assert.doesNotMatch(words(end({}, { ytd: { copy: '', from: '20 November', next: false } })), /Year to Date/, 'figures already in use, and nothing more to copy: no button with no reason');
        assert.match(words(walk(['diff', 'same', 'same', 'same'])), /Yours takes off something that isn’t here .* Student Loans Something else/);
    });
    // THE AUDIT, 29 DEC 2026. The Tax line folds shut, or is left for another, with "Is it 1257L?" unanswered, and the end then said to copy the Year to Date figures: the
    // one order the owner said must always hold. With a code that is out, those figures make the next estimate worse.
    test('the tax code comes before the Year to Date advice at the END too: unanswered, the end sends them back to it and says nothing of the figures', () => {
        const f = figures(), end = (/** @type {Record<string, any>} */ o = {}, /** @type {Record<string, any>} */ fx = {}) => { const check = Object.assign(newCheck(), { skip: { tax: true } }, o);
            return checkHtml(say(check, f, 'diff', 'same', 'diff', 'same'), facts({ ytd: { copy: '', from: '', next: true }, ...fx }), check); };
        for (const html of [end(), end({ codeOk: 'no' }), end({ codeOk: '1190L' }), end({}, { ytd: { copy: '20 November', from: '', next: true } }), end({ codeOk: '1257L' }, { code: { shown: 'OT', recognised: false } })]) {
            assert.match(words(html), /Your pay before tax matches The difference is the tax\. It’s most often the Tax Code, so check that first\. Check the Tax Code/);
            assert.doesNotMatch(html, /Year to Date|data-do="ytd"/);
            assert.match(html, /<button type="button" class="btn-action btn-secondary" data-do="tocode">Check the Tax Code<\/button>/);
        }
        assert.match(end({ codeOk: '1257L' }), /data-do="ytd"/, 'premise: answered, the figures are offered');
    });
    test('…more than one deduction out is “differences”; National Insurance alone says whom to ask, as any line still out does', () => {
        const f = figures(), end = (/** @type {('same'|'diff')[]} */ said, /** @type {string[]} */ skip) => { const check = Object.assign(newCheck(), { skip: Object.fromEntries(skip.map(k => [k, true])), codeOk: '1257L' });
            return words(checkHtml(say(check, f, 'diff', 'same', ...said), facts(), check)); };
        assert.match(end(['diff', 'diff'], ['tax', 'ni']), /Your pay before tax matches The differences are the tax and the National Insurance\. Does yours take off a student loan too/);
        // …and with the code unanswered, "it" would be either of the two: the tax is named.
        const both = Object.assign(newCheck(), { skip: { tax: true, ni: true } });
        assert.match(words(checkHtml(say(both, f, 'diff', 'same', 'diff', 'diff'), facts(), both)), /The differences are the tax and the National Insurance\. A difference in the tax is most often the Tax Code, so check that first\. Check the Tax Code/);
        assert.doesNotMatch(end(['diff', 'diff'], ['tax', 'ni']), /difference is|If you don’t know why/);
        assert.match(end(['same', 'diff'], ['ni']), /The difference is the National Insurance\. If you don’t know why, ask Resources or your manager\. Does yours take off/);
        assert.doesNotMatch(end(['diff', 'same'], ['tax']), /If you don’t know why/, 'the tax has a next step of its own');
    });
    test('the folded card says how the check stands: to do only for the payslip to check now, then whether it matches, or what to ask about', () => {
        const f = figures(), at = (/** @type {('same'|'diff')[]} */ said, due = true) => headOf(say(newCheck(), f, ...said), newCheck(), due, {});
        assert.deepEqual(at([]), { state: 'todo', hint: 'Got this payslip? See if it matches' });
        assert.equal(at(['diff']).state, 'todo', 'part way through is still to do');
        assert.deepEqual(at([], false), { state: '', hint: 'Got this payslip? See if it matches' }, 'an older one asks for nothing');
        assert.deepEqual(at(['same'], false), { state: 'ok', hint: '✓ It matches' });
        const check = newCheck(), slip = figures({ rdw: 0 });
        check.slip.rdw = 0; check.said.bank = { said: 'same', fig: slip.money.net };
        assert.deepEqual(headOf(view(slip, check), check, true, {}), { state: 'ask', hint: 'Ask Resources or your manager about Rest Day Working' });
    });
    test('…and every pay line the same is an end too, whatever the deductions say', () => {
        const f = figures(), check = Object.assign(newCheck(), { skip: { tax: true } });
        const v = say(check, f, 'diff', 'same', 'diff', 'same');
        assert.deepEqual(headOf(v, check, true, {}), { state: 'ok', hint: '✓ Your pay before tax matches' });
        const walked = newCheck(), all = say(walked, f, 'diff', 'same', 'same', 'same');
        assert.equal(headOf(all, walked, true, {}).state, 'todo', 'something is still to be found');
        assert.equal(headOf(all, Object.assign(walked, { extra: 'else' }), true, {}).state, 'ok');
    });
    test('a lump the estimate leaves out is offered before the first question: added here, by its amount', () => {
        assert.match(words(walk([], { lumps: [{ k: 'hpp', amount: 232.13 }] })), /should have your Holiday Pay Premium on it, and this estimate leaves it out\. Add it first, so the two can match\. Add £232\.13 Is this/);
        assert.match(words(walk([], { lumps: [{ k: 'hpp', amount: 232.13 }, { k: 'bp', amount: 90 }] })), /Holiday Pay Premium and pay rise back pay on it, and this estimate leaves them out\. Add them first, so the two can match\. Add £232\.13 ?Your Holiday Pay Premium Add £90\.00 ?Your pay rise back pay/);
        assert.equal(lumpAdded('bp'), 'Your pay rise back pay is added');
    });
    test('the end names what the check changed: one with its figure, several together', () => {
        const changes = [{ name: 'Overtime', now: 'It’s now 8h 15m.' }, { name: 'The tax code', now: 'It’s now 1190L.' }];
        assert.match(words(walk(['same'], {}, { changes: changes.slice(0, 1) })), /Your payslip matches Overtime was the difference\. It’s now 8h 15m\./);
        assert.match(words(walk(['same'], {}, { changes })), /The differences were Overtime and the tax code\./);
        // Two of the names begin "Your": inside the list they are lowered too, as "The" is.
        const yours = [{ name: 'Your Holiday Pay Premium', now: 'It’s £240.00.' }, { name: 'Your student loan', now: 'It’s now Plan 1.' }];
        assert.match(words(walk(['same'], {}, { changes: yours })), /The differences were your Holiday Pay Premium and your student loan\./);
        assert.match(words(walk(['same'], {}, { changes: yours.slice(0, 1) })), /Your Holiday Pay Premium was the difference\. It’s £240\.00\./, 'first in its sentence, it keeps its capital');
    });
    test('where the payslip was right, the calendar is behind: said, with the way to it — never where it agrees or cannot say', () => {
        const at = (/** @type {number|null} */ mins) => words(walk(['same'], { weeks: () => (mins === null ? null : mins ? [{ week: new Date(), days: [], mins }] : []) },
            { changes: [{ name: 'Overtime', from: 390, now: 'It’s now 8h 15m.', cat: 'ot', mins: 495 }] }));
        for (const mins of [390, 0]) assert.match(at(mins), /Your calendar still has different hours for Overtime\. Put them right with Change a Shift, so the two agree\. Open your calendar/);
        for (const mins of [495, null]) assert.doesNotMatch(at(mins), /calendar/);
    });
    // OWNER, 29 DEC 2026: it ended on a tick, "Your payslip matches", over a line £100 apart, with the asking left to a sentence under it.
    describe('a line taken as the payslip’s (“Use £…”) and still more than pence out is one to ask about', () => {
        /** The links under an ended check that asks. */
        const FOOT = ' Start again Something else is missing';
        /** The bank said to be the same, with these lines carried in the adjustment box. @param {Record<string, number>} moved @param {Partial<import('../paycalc-check.js').Check>} [o]
         *  @param {Partial<import('../paycalc-check-html.js').CheckFacts>} [known] @param {Record<string, number>} [mineHas] the page's own hours, where the payslip's differ */
        const taken = (moved, o = {}, known = {}, mineHas = {}) => {
            const carried = Object.values(moved).reduce((n, by) => n + by, 0), check = Object.assign(newCheck(), { moved, carried }, o);
            const f = figures({ other: carried, ...Object.fromEntries(Object.entries(check.slip).map(([k, mins]) => [k, mins / 60])) });
            check.said.bank = { said: 'same', fig: f.money.net };
            const v = view(f, check), fx = facts({ mine: asShown(figures({ other: carried, ...mineHas }), check.moved), ...known });
            return { check, v, fx, html: words(checkHtml(v, fx, check)), head: headOf(v, check, true, {}) };
        };
        test('it ends on the card that asks, never a tick: the line, how far out, that they may know why, and a note with no £', () => {
            const { html, head, v, fx, check } = taken({ basic: -100 });
            assert.match(html, /^Ask Resources or your manager about Basic Pay Basic Pay is £100\.00 less on your payslip than this page works out, and it’s the only difference\. If you know why, you don’t need to ask\. Hello\./);
            assert.doesNotMatch(html, /✓|matches|If you don’t know why/);
            assert.deepEqual(head, { state: 'ask', hint: 'Ask Resources or your manager about Basic Pay' }, 'and the folded card says the same');
            assert.equal(noteText(v, fx, check), 'Hello. I’ve checked my 18 December payslip: it shows less Basic Pay than I expected. Could you look into it, please?');
            assert.match(html, /Copy this note/);
        });
        test('nobody has said which of the two is right, so next month is an “if” — and it is never promised a question the next check does not ask', () => {
            const { html } = taken({ basic: -100 });
            assert.ok(html.endsWith(`Copy this note This payslip can’t be changed now. If it needs putting right, that should be on your next one, 15 January.${FOOT}`), html);
            assert.doesNotMatch(html, /This check will ask|so it should be put right/);
        });
        test('more as well as less, and London Allowance as well as Basic Pay: each by its own name, in the payslip’s order', () => {
            const { html, head, v, fx, check } = taken({ london: 12.5, basic: -100 });
            assert.equal(head.hint, 'Ask Resources or your manager about Basic Pay and London Allowance');
            assert.match(html, /Basic Pay is £100\.00 less on your payslip than this page works out\. London Allowance is £12\.50 more on your payslip than this page works out\. If you know why, you don’t need to ask\./);
            assert.doesNotMatch(html, /only difference/);
            assert.match(noteText(v, fx, check), /: it shows less Basic Pay than I expected; it shows more London Allowance than I expected\. Could you/);
            assert.doesNotMatch(noteText(v, fx, check), /£|\d\.\d\d/);
        });
        test('pence are rounding: nothing to ask, and the tick stands', () => {
            for (const by of [0.05, -0.05, 0.01]) {
                const { html, head, v } = taken({ basic: by });
                assert.deepEqual([v.out, head], [[], { state: 'ok', hint: '✓ It matches' }], String(by));
                assert.match(html, /^✓ Your payslip matches/); assert.doesNotMatch(html, /Ask Resources|Basic Pay is/);
            }
            assert.deepEqual(taken({ basic: -0.06 }).v.out, [{ k: 'basic', by: -0.06 }], 'six pence is past it');
        });
        test('with hours kept against the payslip too: both are named, the hours first, and only the hours are promised a question next month', () => {
            const { html, head, v, fx, check } = taken({ basic: -100 }, { slip: { ot: 180 }, skip: { ot: true } }, { weeks: () => null }, { ot: 6.5 });
            assert.equal(head.hint, 'Ask Resources or your manager about Overtime and Basic Pay');
            assert.match(html, /^Ask Resources or your manager about Overtime and Basic Pay You worked 6h 30m of Overtime, and your payslip shows 3h \. That’s about £[\d.]+ less in your bank\. Basic Pay is £100\.00 less on your payslip than this page works out\. If you know why, you don’t need to ask about it\. Hello\./, 'about IT: the hours are still to be asked about');
            assert.doesNotMatch(html, /only difference/);
            assert.match(noteText(v, fx, check), /: it shows 3\.00 hours for Overtime 1\.25, and I worked 6h 30m of Overtime; it shows less Basic Pay than I expected\. Could you/);
            assert.ok(html.endsWith(`This payslip can’t be changed now, so it should be put right on your next one, 15 January. This check will ask you about Overtime then.${FOOT}`), html);
        });
        test('with the rate asked about too: the rate is put right next month, and nothing is promised a question', () => {
            const CES = { rate: 22.60, grade: 'CES', from: '', others: [{ grade: 'CEA', rate: 21.49 }] };
            const { html, head } = taken({ basic: -100 }, { rate: 21.49 }, { rates: CES, rate: 21.49 });
            assert.equal(head.hint, 'Ask Resources or your manager about your hourly rate and Basic Pay');
            assert.match(html, /^Ask Resources or your manager about your hourly rate and Basic Pay Your payslip pays you at the CEA rate, and you are a CES \. .* Basic Pay is £100\.00 less on your payslip than this page works out\. If you know why, you don’t need to ask about it\./);
            assert.ok(html.endsWith(`This payslip can’t be changed now, so it should be put right on your next one, 15 January.${FOOT}`), html);
        });
        test('a payslip too old to be put right on the next says nothing of it', () => {
            assert.ok(taken({ basic: -100 }, {}, { next: '' }).html.endsWith(`Copy this note${FOOT}`));
        });
    });
});

// THE TWO PAYSLIPS (owner, 27 Dec 2026): the same lines under a few different names. The check quoted a mix of the two, so on either one somebody
// was sent to look for a line that was not there.
describe('which of the two payslips it is', () => {
    const html = (/** @type {'hours'|'plain'|''} */ kind, /** @type {('same'|'diff')[]} */ said, o = {}, f = figures()) => { const check = newCheck(); return words(checkHtml(say(check, f, ...said), facts({ kind, mine: f, ...o }), check)); };
    test('asked once the bank differs, and never before: most people are done in one tap', () => {
        const f = figures(), at = (/** @type {('same'|'diff')[]} */ ...said) => { const c = newCheck(), of_ = () => view(f, c, NOTHING, { kind: '' }); for (const a of said) c.said.bank = { said: a, fig: f.money.net }; return of_().step; };
        assert.deepEqual([at(), at('same'), at('diff')], ['bank', 'done', 'kind']);
        assert.match(html('', []), /Credited to Bank Or NET PAY, at the bottom/);
        const c = newCheck(); c.said.bank = { said: 'diff', fig: f.money.net };
        assert.match(words(checkHtml(view(f, c, NOTHING, { kind: '' }), facts({ kind: '' }), c)), /Does yours have an Hours column\? .* Yes, it does .* No, just Cash/);
    });
    test('each name and place is that payslip’s own, and the other’s is nowhere on the screen', () => {
        const only = { hours: /Payments|NET PAY|Ord Basic Pay|\(Back Pay\)/, plain: /Credited to Bank|Totals|Tax Details|higher rate/ };
        for (const kind of /** @type {const} */ (['hours', 'plain'])) for (const said of /** @type {('same'|'diff')[][]} */ ([['diff'], ['diff', 'diff'], ['diff', 'diff', 'same'], ['diff', 'diff', 'same', 'same'], ['diff', 'same', 'diff'], ['diff', 'same', 'same', 'same'], ['same']])) {
            assert.doesNotMatch(html(kind, said).replace(/With Ord Basic Pay @ 1\.0|My payslip has an? .*$/, ''), only[kind], `${kind}: ${said}`);
        }
        assert.match(html('plain', ['diff']), /NET PAY £3,013\.27 .* Payments At the bottom, on the left £3,809\.03/);
        assert.match(html('hours', ['diff']), /Pay And Allowance Totals In the middle of the page £3,809\.03/);
        assert.match(html('plain', ['diff', 'diff']), /Basic Pay With Ord Basic Pay @ 1\.0 £2,836\.68 .* add Basic Pay and Ord Basic Pay @ 1\.0 together\. Basic Pay is often a minus, so take it off/);
        assert.match(html('plain', ['diff', 'same', 'diff']), /near the top of your payslip, on the right/);
        assert.match(html('hours', ['diff', 'same', 'diff']), /in the middle of your payslip, under Tax Details/);
    });
    test('two lines both called Basic Pay are told apart, to a screen reader and on a button too', () => {
        const check = newCheck(), v = say(check, figures(), 'diff', 'diff', 'same');
        assert.match(checkHtml(v, facts(), check), /aria-label="Basic Pay at the higher rate, £214\.90\. Is it the same on your payslip\?"/);
        assert.match(words(checkHtml(v, facts(), check)), /Basic Pay Saturdays: 8\.00 hours/);
        assert.match(checkHtml(v, facts({ kind: 'plain' }), check), /aria-label="Ord Basic Pay @1\.25, £214\.90\./);
    });
    test('no Hours column, no hours to copy: the box asks for the money, and the note says what it pays for', () => {
        const line = (/** @type {'hours'|'plain'} */ kind) => html(kind, ['diff', 'diff', 'same', 'same', 'same', 'diff']);
        assert.match(line('plain'), /Overtime 1\.25 on your payslip \(£\)/);
        assert.doesNotMatch(line('plain'), /Hours on your payslip/);
        assert.match(line('hours'), /Hours on your payslip/);
        const check = newCheck(), slip = figures({ ot: 5 }); check.slip.ot = 300; check.said.bank = { said: 'same', fig: slip.money.net };
        const note = (/** @type {'hours'|'plain'} */ kind) => noteText(view(slip, check, NOTHING, { kind }), facts({ kind }), check);
        assert.match(note('plain'), /it pays me for 5h of Overtime 1\.25, and I worked 6h 30m of Overtime/);
        assert.match(note('hours'), /it shows 5\.00 hours for Overtime 1\.25, and I worked/);
        assert.doesNotMatch(note('plain') + note('hours'), /£/, 'a £ never leaves in the note');
    });
    test('the wrong answer is one tap to put right, from any question but the first', () => {
        assert.match(html('hours', ['diff']), /Start again My payslip has no Hours column$/);
        assert.match(html('plain', ['diff', 'diff']), /My payslip has an Hours column$/);
        assert.doesNotMatch(html('plain', []) + html('plain', ['same']), /Hours column/);
    });
});

// THE PAY AUDIT, 27 DEC 2026: with the tax different too, every one of these ended on "Your pay is right" and dropped what the pay half found.
describe('a deduction that differs never hides what the pay half found', () => {
    const f = figures({ ot: 3 }), mine = figures({ ot: 5.5 });
    /** The bank different, the totals now the same, the tax different and carried on past. @param {Partial<import('../paycalc-check.js').Check>} [o] */
    const ended = (o = {}) => { const check = Object.assign(newCheck(), o, { skip: { tax: true }, codeOk: '1257L' }); return { check, v: say(check, f, 'diff', 'same', 'diff', 'same') }; };
    test('hours kept against the payslip: the manager is still to be asked, with the note, and the folded card says so', () => {
        const { check, v } = ended({ slip: { ot: 180 } }), html = words(checkHtml(v, facts({ mine, ytd: { copy: '', from: '', next: true }, weeks: () => null }), check));
        assert.match(html, /Ask Resources or your manager about Overtime You worked 5h 30m , and your payslip shows 3h \. That’s about £[\d.]+ less in your bank\. Hello\./);
        assert.match(html, /Copy this note The other difference is the tax\. Copy this payslip’s Year to Date figures, .* Open Year to Date Figures/);
        assert.match(html, /Your pay before tax matches, so it’s one of these/);
        assert.doesNotMatch(html, /the only difference/);
        assert.deepEqual(headOf(v, check, true, {}), { state: 'ask', hint: 'Ask Resources or your manager about Overtime' });
        const more = Object.assign(newCheck(), { slip: { ot: 180 }, extra: 'else' });
        assert.match(words(checkHtml(say(more, f, 'diff', 'same', 'same', 'same'), facts({ mine }), more)), /Ask Resources or your manager about Overtime .* Your payslip takes off something more/);
    });
    test('hours the payslip was right about: named, with the calendar still to put right', () => {
        const { check, v } = ended({ changes: [{ name: 'Overtime', from: 330, now: 'It’s now 3h.', cat: 'ot', mins: 180 }] });
        assert.match(words(checkHtml(v, facts({ mine: f, weeks: () => [{ week: new Date(), days: [], mins: 330 }] }), check)),
            /Your pay before tax matches Overtime was the difference\. It’s now 3h\. Your calendar still has different hours for Overtime\. .* Open your calendar The other difference is the tax\./);
    });
    test('one row the payslip was right about, another kept against it: the calendar is still to put right, however the check ends', () => {
        const o = { slip: { ot: 180 }, changes: [{ name: 'Rostered Saturday', from: 480, now: 'It’s now 5h.', cat: 'sat', mins: 300 }] };
        const weeks = (/** @type {string} */ cat) => (cat === 'sat' ? [{ week: new Date(), days: [], mins: 480 }] : null);
        const { check, v } = ended(o), same = Object.assign(newCheck(), o);
        for (const [view_, c] of /** @type {const} */ ([[v, check], [say(same, f, 'same'), same]])) assert.match(words(checkHtml(view_, facts({ mine, weeks }), c)),
            /about Overtime .* Copy this note Your calendar still has different hours for Rostered Saturday\. Put them right with Change a Shift, so the two agree\. Open your calendar/);
    });
    test('a line still out by pounds is asked about, with its note; one out by pence is not', () => {
        const at = (/** @type {number} */ by) => { const { check, v } = ended({ moved: { basic: by } }); return { html: words(checkHtml(v, facts({ mine: f }), check)), head: headOf(v, check, true, {}) }; };
        assert.match(at(-100).html, / Ask Resources or your manager about Basic Pay Basic Pay is £100\.00 less on your payslip than this page works out\. If you know why, you don’t need to ask\. Hello\. .* it shows less Basic Pay than I expected\. .* Copy this note The other difference is the tax/);
        assert.doesNotMatch(at(-100).html, /only difference|Your pay before tax matches Basic/, 'the tax differs too');
        assert.deepEqual(at(-100).head, { state: 'ask', hint: 'Ask Resources or your manager about Basic Pay' });
        assert.match(at(0.01).html, /Your pay before tax matches The difference is the tax/);
        assert.equal(at(0.01).head.hint, '✓ Your pay before tax matches');
    });
});
test('a few pence is rounding, said wherever a figure is compared to the penny: the totals, and the lines under them', () => {
    for (const said of /** @type {('same'|'diff')[][]} */ ([['diff'], ['diff', 'diff']])) assert.match(words(checkHtml(say(newCheck(), figures(), ...said), facts(), newCheck())), /A few pence out is rounding, so count it as the same\./);
});

describe('whichHtml — what the typed figure can do', () => {
    const f = figures(), row = (/** @type {string} */ k) => /** @type {any} */ ({ line: LINES.find(l => l.k === k), money: f.money[k], hours: f.hours[k] ?? null });
    const at = (/** @type {string} */ k, /** @type {number|null} */ v, text = '', readsCode = true, o = {}) => words(whichHtml(k, v, text, { row: row(k), readsCode, mine: Math.round((f.hours[k] ?? 0) * 60), spare: 0, ...o }));
    test('hours as the payslip prints them: which is right, as hours and minutes — their own side is looked at first, as the likelier, and the two answers stay equal', () => {
        assert.equal(at('ot', 8.25), 'Which is right? It’s most often a slip in your calendar or on this page, so check the days you worked first. If they’re right, choose Mine. Payslip: 8h 15m Changes this page Mine: 6h 30m We’ll help you ask');
        assert.match(at('ot', 0), /Payslip: none .* Mine: 6h/);
        assert.match(at('ot', 6.5), /That’s the same as this page\. If the money is only pence out, that’s rounding\. If it’s more, it’s the rate: .* Count it as the same Open Your Settings/);
        assert.match(at('sun', 7.25), /the same/);
        for (const v of [null, -1]) assert.equal(at('ot', v), '');
    });
    test('more than this page, with an earlier payslip short of it: “It’s not there” was said of 8h and 5h of it came, so that is asked first', () => {
        const due = (/** @type {number} */ mins, o = {}) => /** @type {any} */ ({ id: 'x', num: 59, payslip: '18 December', cat: 'ot', mins, ...o });
        const typed = (/** @type {number} */ v, /** @type {any[]} */ owing, late = 0) => at('ot', v, '', true, { owing, late, mine: 390 + late });   // 6h 30m of its own
        assert.match(typed(11.5, [due(480)]), /^Is the extra 5h from your 18 December payslip\? It was short of 8h\. Yes, count it 5h of the 8h If not, which is right\? .* Payslip: 11h 30m .* Mine: 6h 30m/);
        assert.match(typed(14.5, [due(480)]), /^Is the extra 8h from your 18 December payslip\? .* Yes, count it All of it /);
        assert.match(typed(14.5, [due(480), due(240)]), /^Is the extra 8h from your earlier payslips\? They were short of 12h\. Yes, count it 8h of the 12h /);
        assert.match(typed(4.5, [due(-480)]), /^Is that 2h less from your 18 December payslip\? It paid you for an extra 8h\. Yes, count it 2h of the 8h /);
        for (const [v, owing] of /** @type {[number, any[]][]} */ ([[15, [due(480)]], [5, [due(480)]], [8, [due(-480)]], [8, []]])) assert.match(typed(v, owing), /^Which is right\?/, `${v}: more than it was short of, or the other way`);
        assert.match(typed(11.5, [due(480)], 180), /^Is the extra 5h/, 'and with 3h of it counted already');
    });
    test('a line already kept against the payslip, typed again: “Mine” is still the member’s own, never what the payslip was said to show', () => {
        const again = (/** @type {number} */ v) => at('ot', v, '', true, { mine: 480 });   // 6h 30m said to be the payslip's; 8h their own
        assert.match(again(7), /Payslip: 7h .* Mine: 8h/);
        assert.match(again(8), /That’s the same as yours, so there’s nothing to ask about here\. Count it as the same/);
        assert.match(again(6.5), /That’s what you said before\. Carry on/);
    });
    test('money already in the adjustment box is asked about before a line takes any more: the same difference is never taken twice', () => {
        const at50 = (/** @type {number} */ v, spare = -50) => at('basic', v, '', true, { spare });
        assert.equal(at50(f.money.basic - 50), 'This page already takes £50.00 off in “Any other payslip adjustment”. Is that for this line? Yes No, something else');
        assert.match(at50(f.money.basic + 20, 20), /already adds £20\.00 in/);
        assert.match(at50(f.money.basic), /the same as this page/, 'nothing to move, nothing to ask');
        assert.match(at50(f.money.basic - 50, 0), /Use £[\d,.]+ Takes £50\.00 off/, 'said not to be for it');
    });
    test('the line added before: which way it goes is asked every time, as a wrong ± is what it gets wrong', () => {
        assert.match(at('other', 50), /It’s extra pay Adds £50\.00 It’s a minus Takes £50\.00 off/);
        assert.match(at('other', 0), /It’s not there Takes it out/);
    });
    test('a £ line: use the payslip’s, and what that does to the estimate', () => {
        assert.match(at('london', 276.10), /Use £276\.10 Takes £10\.00 off/);
        assert.match(at('basic', f.money.basic + 20), /Adds £20\.00 My hours are right So check your grade/);
        for (const by of [-0.05, 0.02]) assert.equal(at('basic', f.money.basic + by), 'That’s only pence out, which is rounding. Count it as the same');
        assert.match(at('basic', f.money.basic + 0.06), /Use £/);
        assert.match(at('pension', 155.2), /Use £155\.20 Changes the pension on this payslip/);
        assert.match(at('pension', 151.86), /the same/);
        assert.deepEqual([moveBy(286.1, 276.1), moveBy(276.1, 286.1)], [-10, 10]);
    });
    test('a line with no name here: added, or taken off; a tax code only once it is one', () => {
        assert.match(at('else', 35), /It’s extra pay Adds £35\.00 It’s a minus Takes £35\.00 off/);
        assert.equal(at('else', 0), '');
        assert.match(at('tax', null, '1190L'), /Use 1190L Changes the Tax Code in Your Settings/);
        for (const half of ['1', '119', '1190', 'S125']) assert.equal(at('tax', null, half, false), '', `“${half}” is still being typed: nothing is said of it until the box is left`);
        assert.equal(at('tax', null, '1190', false, { left: true }), 'That isn’t a tax code this page knows. Most look like 1257L.');
        for (const reads of [true, false]) for (const left of [true, false]) assert.equal(at('tax', null, '', reads, { left }), '', 'an empty box is no code: it reads as the standard one, and “Use ” would change the Settings to nothing');
        assert.equal(at('tax', null, 'L', true), '', 'nor is one letter');
        assert.match(at('tax', null, '1190L', true, { left: true }), /^Use 1190L/, 'and a code that reads is offered, left or not');
        // The page's own code typed back: a payslip prints "1257L / 0", and somebody asked "Is it 1257L?" answers No to that. Nothing would change, so nothing says it does.
        assert.equal(at('tax', null, '1257L', true, { sameCode: true }), 'That’s the same Tax Code as this page. Count it as the same');
        assert.equal(at('tax', null, '1257L', true, { sameCode: true, slash: true, left: true }), 'That’s the same Tax Code as this page: the “/ 0” after it changes nothing. Count it as the same');
        assert.match(whichHtml('tax', null, '1257L', { row: undefined, readsCode: true, sameCode: true, mine: 0, spare: 0 }), /data-do="codeyes"/, 'the answer the question’s own Yes gives');
        assert.doesNotMatch(at('tax', null, '1257L', true, { sameCode: true }), /Use |Changes the Tax Code/);
        assert.match(at('tax', null, '1190L', true, { slash: true }), /^Use 1190L Changes/, 'another code typed with it is still another code');
    });
    test('minutes off the payslip’s two decimals are the shift’s own, for every minute of the hour', () => {
        for (let m = 0; m < 60; m++) assert.equal(minsOf(Number((7 + m / 60).toFixed(2))), 420 + m);
    });
});

// "NEVER RED" IS THE OWNER'S DECISION (26 Dec 2026; .claude/rules/paycalc.md → Design decisions). Ask Gareth before a difference
// wears the error red: the payslip or this page may be the wrong one, so it is something to look at, not a fault. NOT covered,
// because it is no difference: text the box cannot read as a figure keeps the app's own red fault (`unreadHtml`; owner, 27 Dec 2026).
describe('a payslip that is right is not asked about; hours taken back are said as they are (the audit of 29 Dec 2026)', () => {
    const f = figures(), row = (/** @type {string} */ k) => /** @type {any} */ ({ line: LINES.find(l => l.k === k), money: f.money[k], hours: f.hours[k] ?? null });
    const at = (/** @type {string} */ k, /** @type {number|null} */ v, o = {}) => words(whichHtml(k, v, '', { row: row(k), readsCode: true, mine: Math.round((f.hours[k] ?? 0) * 60), spare: 0, ...o }));
    /** 4h being taken back on a line with `own` hours of its own: what the page shows, and what is typed against it. */
    const back = (/** @type {number} */ own) => /** @type {any} */ ({ line: LINES.find(l => l.k === 'rdw'), money: (own - 4) * 26.86, hours: own - 4 });
    const typed = (/** @type {number} */ v, own = 0, o = {}) => words(whichHtml('rdw', v, '', { row: back(own), readsCode: true, mine: (own - 4) * 60, late: -240, spare: 0, ...o }));

    test('BASIC PAY SAYS NOTHING OF THE RATE while a Saturday or bank-holiday line on this page is not yet the same: 6h 30m of Saturday paid as an ordinary day is the CES rate’s Basic Pay, to within its pence', () => {
        /** @type {import('../paycalc-check-rate.js').Rates} */ const CEA = { rate: 21.486, grade: 'CEA', from: '', others: [{ grade: 'CES', rate: 22.6 }] };
        // 14h of rostered Saturdays on the page, 126h of Basic Pay; the payslip paid one Saturday, 6h 30m, as an ordinary day: nothing to do with the rate.
        const basic = /** @type {any} */ ({ line: LINES.find(l => l.k === 'basic'), money: 2707.24, hours: 126 }), theirs = 2846.89;
        assert.ok(Math.abs((126 + 6.5) * 21.486 - theirs) < 0.01, 'the payslip’s Basic Pay is this page’s rate on 6h 30m more');
        assert.equal(paidAt('basic', theirs, basic, CEA)?.grade, 'CES', '…and it is the other grade’s figure, within Basic Pay’s pence');
        const said = (/** @type {boolean} */ unsure) => words(whichHtml('basic', theirs, '', { row: basic, readsCode: true, mine: 0, spare: 0, rates: CEA, paid: theirs, unsure }));
        assert.match(said(false), /^That’s the CES rate , and this page has you as a CEA\. Which is right\?/, 'every such line the same, it is the rate');
        assert.equal(said(true), 'Use £2,846.89 Adds £139.65 My hours are right So check your grade', 'not yet: the figure, and the grade as one of two equal answers');
        assert.doesNotMatch(whichHtml('basic', theirs, '', { row: basic, readsCode: true, mine: 0, spare: 0, rates: CEA, paid: theirs, unsure: true }), /data-do="rate"/, 'nothing to press that prices the payslip at it');
        // Which views those are: a line whose hours come out of Basic Pay is ON THE PAGE and not yet the same. One the page has none of is no reason, or nobody with only Basic Pay could ever be told.
        const check = newCheck(), withSat = figures({ sat: 14 }), bh = figures({ sat: 0, bh: 8 });
        assert.equal(basicUnsure(view(withSat, check)), true);
        check.said.sat = { said: 'diff', fig: withSat.money.sat };
        assert.equal(basicUnsure(view(withSat, check)), true, 'said to differ is not the same either');
        check.said.sat = { said: 'same', fig: withSat.money.sat };
        assert.equal(basicUnsure(view(withSat, check)), false);
        assert.equal(basicUnsure(view(bh, newCheck(), NOTHING, { hasBh: true })), true, 'a bank holiday is one too');
        assert.equal(basicUnsure(view(figures({ sat: 0 }), newCheck())), false, 'none on the page');
    });
    test('A LINE PRINTED ONCE A WEEK, ADDED UP: a minute out is each week’s rounding, said so, with the same two things to look at as hours that agree', () => {
        assert.match(at('ot', 6.5, { near: true }), /^That’s only a minute out, which is rounding: each week’s line is rounded on its own\. If the money is only pence out, that’s rounding too\. If it’s more, it’s the rate: check your grade in Your Settings\. Count it as the same Open Your Settings$/);
        /** @type {import('../paycalc-check-rate.js').Rates} */ const CES = { rate: 22.60, grade: 'CES', from: '', others: [{ grade: 'CEA', rate: 21.49 }] };
        assert.match(at('ot', 6.5, { near: true, rates: CES }), /^That’s only a minute out, which is rounding: each week’s line is rounded on its own\. If the money is only pence out, that’s rounding too\. Count it as the same Is the money £[\d.]+\? That’s the CEA rate/);
        assert.match(at('ot', 6.5), /^That’s the same as this page\. If the money is only pence out, that’s rounding\. /, 'the very same hours are still said to be');
    });
    test('HOURS TAKEN BACK: a minus typed on a line that counts some is all of them, some or none; more than that, nothing here can say, so nothing is offered', () => {
        assert.equal(typed(-2), 'That has only 2h of the 4h from an earlier payslip. Count it like that');
        assert.match(typed(-4), /^That’s the same as this page\./);
        assert.equal(typed(0), 'That’s this payslip’s own hours, so the 4h from an earlier payslip isn’t in them. Leave it out');
        assert.equal(typed(-6), '', 'more taken back than was extra');
        assert.equal(typed(-1, 2), 'That has only 3h of the 4h from an earlier payslip. Count it like that', '2h of its own beside them: 1h below nothing is 3h taken back');
        assert.equal(typed(-3, 2), '', '…and 3h below nothing is more than the 4h');
        assert.match(typed(0.5, 2), /^That has only 1h 30m of the 4h from an earlier payslip\./, 'a figure above nothing that has some of it');
        // What is not a minus to read: a line that counts none, or only hours paid late.
        assert.equal(at('ot', -1), '');
        assert.equal(at('ot', -1, { late: 180, mine: 570 }), '');
        assert.deepEqual([-2, -2.25, -0.02, 0, 8.25, null].map(minsOf), [-120, -135, -1, 0, 495, null], 'minutes, signed');
    });
    test('…and above nothing where the page is below it, the hours taken back are not there: “Mine” is the member’s own hours, never “none” for an hour they worked', () => {
        assert.match(typed(2), /Payslip: 2h Changes this page Mine: none We’ll help you ask$/, 'none of their own');
        assert.match(typed(2, 1), /Payslip: 2h Changes this page Mine: 1h We’ll help you ask$/, '1h of their own, 4h taken back: the page shows 3h below nothing');
        assert.match(typed(1, 6), /Payslip: 1h Changes this page Mine: 2h We’ll help you ask$/, 'above nothing, the figure is the line’s own, as it is drawn');
    });
    test('HOURS ADDED TO A LINE WHOSE HOURS WERE BEING TAKEN BACK are said as the hours worked and what the payslip shows of them: never “You worked none, and your payslip shows none”', () => {
        // 4h taken back and nothing of its own; 2h 15m found missing and added. This page's line is 1h 45m below nothing, and the payslip showed the 4h taken back alone.
        const check = Object.assign(newCheck(), { slip: { rdw: -240 }, late: { '2026-12-18/rdw': -240 } }), theirs = figures({ rdw: -4 });
        const said = facts({ mine: figures({ rdw: -1.75 }), own: figures({ rdw: 2.25 }), late: { rdw: -240 }, weeks: () => [{ week: new Date(2027, 0, 9, 12), days: [new Date(2027, 0, 7, 12)], mins: 135 }] });
        const v = sayOn({}, check, theirs, 'same'), html = words(checkHtml(v, said, check));
        assert.match(html, /^Ask Resources or your manager about Rest Day Working You worked 2h 15m , and your payslip shows none \. That’s about £[\d.]+ less in your bank/);
        assert.match(noteText(v, said, check), /it shows nothing for RDW 1\.25, and I worked 2h 15m of Rest Day Working \(Thu 7 Jan\)/, 'the day is the calendar’s, which has this payslip’s own hours');
        assert.doesNotMatch(html, /Your calendar still has different hours/, 'and it agrees with them');
    });
    test('…and with an earlier payslip’s hours on the line too, the calendar is still asked about THIS payslip’s own: it was called different for ever, and the days were left out of the note', () => {
        // 8h of its own and 4h paid late, counted; the payslip shows 13h.
        const check = Object.assign(newCheck(), { slip: { rdw: 780 }, late: { '2026-11-20/rdw': 240 } }), theirs = figures({ rdw: 13 });
        const said = (/** @type {number} */ mins) => facts({ mine: figures({ rdw: 12 }), own: figures({ rdw: 8 }), late: { rdw: 240 }, weeks: () => [{ week: new Date(2026, 11, 5, 12), days: [new Date(2026, 11, 3, 12)], mins }] });
        const v = sayOn({}, check, theirs, 'same');
        assert.match(words(checkHtml(v, said(480), check)), /You worked 12h , and your payslip shows 13h \./, 'the line’s figures as they are drawn');
        assert.doesNotMatch(words(checkHtml(v, said(480), check)), /Your calendar still has different hours/);
        assert.match(noteText(v, said(480), check), /I worked 12h of Rest Day Working \(Thu 3 Dec\)/);
        assert.match(words(checkHtml(v, said(420), check)), /Your calendar still has different hours for Rest Day Working/, 'one that is behind is still said');
    });
    test('THREE LOAN PLANS within £1 of the amount, and none exact: each is named, and each has a button of its own', () => {
        /** @type {import('../paycalc-check-loan.js').LoanFacts} */
        const loan = { on: loanOf('none'), stopped: '', takes: l => (l.pg ? 0 : /** @type {Record<string, number>} */ ({ plan1: 51, plan2: 51, plan4: 52 })[l.plan] ?? 0) };
        const html = loanWhich(51.5, 0, loan, true);
        assert.match(words(html), /^That could be Plan 1, Plan 2 or Plan 4 : they take nearly the same from this pay\. This page has no loan\. Which is right\? Plan 1 Adds it to Your Settings Plan 2 Adds it to Your Settings Plan 4 Adds it to Your Settings I don’t have a loan So ask about it$/);
        assert.deepEqual([...html.matchAll(/data-do="plan" data-at="(\w+)"/g)].map(m => m[1]), ['plan1', 'plan2', 'plan4']);
        const two = loanWhich(51.5, 0, { ...loan, takes: l => (l.pg ? 0 : /** @type {Record<string, number>} */ ({ plan1: 51, plan4: 52 })[l.plan] ?? 0) }, true);
        assert.match(words(two), /^That could be Plan 1 or Plan 4 : they take nearly the same/);
        assert.equal([...two.matchAll(/data-do="plan"/g)].length, 2, 'two are still a pair');
    });
});

describe('a difference is never red (the owner’s decision)', () => {
    /** Every rule a stylesheet has for the check, its comments gone. */
    const rules = appStylesheetFiles().flatMap(f => [...read(f).replace(/\/\*[\s\S]*?\*\//g, ' ').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
        .map(m => ({ f, sel: m[1].trim(), body: m[2] }))).filter(r => /\.pck-|#payCheck|\.pay-check/.test(r.sel));

    test('no rule of the card’s uses an error colour, and what differs or is asked about is orange', () => {
        for (const sel of ['.pck-line--diff .pck-mark', '.pck-tile--ask', '[data-state="ask"]']) {
            assert.ok(rules.some(r => r.sel.includes(sel) && r.body.includes('var(--orange)')), `${sel}: no rule draws it in orange`);
        }
        assert.deepEqual(rules.filter(r => /--error-|\b(?:dark)?red\b|crimson/.test(r.body)).map(r => `${r.f}: ${r.sel}`), []);
    });
    test('nor is one drawn with the app’s fault mark, line by line or at the end', () => {
        const f = figures(), check = newCheck(), v = say(check, f, 'diff', 'diff', 'diff');
        const during = checkHtml(v, facts(), check);
        assert.match(during, /pck-line--diff/, 'premise: a line that differs is on the list');
        // …and the ending that sends them to Resources or their manager: hours of theirs the payslip does not pay.
        const kept = newCheck(), slip = figures({ rdw: 0 });
        kept.slip.rdw = 0; kept.said.rdw = { said: 'diff', fig: 0 }; kept.skip.rdw = true; kept.said.bank = { said: 'same', fig: slip.money.net };
        const end = checkHtml(view(slip, kept), facts(), kept);
        assert.match(end, /pck-tile--ask/, 'premise: the check ends by saying whom to ask');
        for (const html of [during, end]) assert.doesNotMatch(html, /is-fault|val-warn/);
    });
});

// THE FIVE FIXES (owner, 27 Dec 2026), before the January payslips.
describe('a January payslip asks for its premium first', () => {
    const f = figures(), due = { premium: { estimate: 232.13, actual: null } };
    test('before anything is compared, with this page’s estimate where there is one; recorded, or said not to be there, it is asked no more', () => {
        const at = (/** @type {any} */ premium, slip = {}) => view(f, Object.assign(newCheck(), { slip }), NOTHING, { premium }).step;
        assert.deepEqual([at(due.premium), at({ estimate: 0, actual: null }), at({ estimate: 0, actual: 240 }), at({ estimate: 0, actual: 0 }), at(due.premium, { hpp: 0 }), at(null)], ['hpp', 'hpp', 'bank', 'bank', 'bank', 'bank']);
        const says = (/** @type {number} */ estimate) => words(checkHtml(view(f, newCheck(), NOTHING, { premium: { estimate, actual: null } }), facts({ premium: { estimate, actual: null } }), newCheck()));
        assert.match(says(232.13), /^First, your Holiday Pay Premium Extra pay each January .* This page’s estimate is £232\.13 \. What does your payslip say\? Holiday Pay Premium on your payslip \(£\) It’s not there$/);
        assert.doesNotMatch(says(0), /estimate/, 'never an estimate of £0.00');
    });
    test('what the box can do: use it, say it is not there, or nothing where it is the figure already', () => {
        const at = (/** @type {number} */ v, /** @type {any} */ row = undefined) => words(whichHtml('hpp', v, '', { row, readsCode: true, mine: 0, spare: -50 }));
        assert.equal(at(240), 'Use £240.00 Puts it on this page', 'never asked whether the adjustment box is for it');
        assert.equal(at(0), 'It’s not there');
        const row = { line: LINES.find(l => l.k === 'hpp'), money: 240, hours: null };
        assert.match(at(240, row), /the same as this page/);
        assert.match(at(250, row), /Use £250\.00/);
    });
    test('not on the payslip, with an estimate of one: something to ask about, by name, its £ in the tile and never in the note', () => {
        const check = Object.assign(newCheck(), { slip: { hpp: 0 } }), v = sayOn(due, check, f, 'same'), all = facts({ mine: f, ...due });
        assert.deepEqual([v.step, v.disputes], ['done', ['hpp']]);
        const html = words(checkHtml(v, all, check));
        assert.match(html, /^Ask Resources or your manager about your Holiday Pay Premium Your Holiday Pay Premium isn’t on your payslip, and it’s paid each January\. This page’s estimate of it is £232\.13 , before tax\. Hello\./);
        assert.doesNotMatch(html, /You worked/);
        assert.equal(noteText(v, all, check), 'Hello. I’ve checked my 18 December payslip: my Holiday Pay Premium isn’t on it. Could you look into it, please?');
        assert.deepEqual(headOf(v, check, true, {}), { state: 'ask', hint: 'Ask Resources or your manager about your Holiday Pay Premium' });
    });
    test('…with no estimate it may be right, so the check still ends well: when it is due is said', () => {
        const none = { premium: { estimate: 0, actual: null } }, check = Object.assign(newCheck(), { slip: { hpp: 0 } }), v = sayOn(none, check, f, 'same');
        assert.deepEqual(v.disputes, []);
        assert.match(words(checkHtml(v, facts({ mine: f, ...none }), check)), /^✓ Your payslip matches There’s no Holiday Pay Premium on it\. It’s paid each January for overtime and rest days in the tax year before, so if you worked any, ask Resources or your manager\./);
        // …and beside hours to ask about: found on the way, it is in the ending whichever way the check ends.
        const short = Object.assign(newCheck(), { slip: { hpp: 0, ot: 180 } }), asks = sayOn(none, short, figures({ ot: 3 }), 'same');
        assert.match(words(checkHtml(asks, facts({ mine: f, ...none }), short)), /^Ask Resources or your manager about Overtime .* in your bank\. There’s no Holiday Pay Premium on it\./);
    });
    test('the premium recorded later is on the payslip after all', () => {
        const check = Object.assign(newCheck(), { slip: { hpp: 0, rdw: 0 } });
        drop(check, { mine: f, net: 1 });
        assert.deepEqual(check.slip, { hpp: 0, rdw: 0 });
        drop(check, { mine: f, net: 1, premiumKnown: true });
        assert.deepEqual(check.slip, { rdw: 0 });
    });
});

describe('with no Year to Date figures in use, the pay before tax comes first', () => {
    const f = figures(), rough = { rough: true };
    const html = (/** @type {('same'|'diff')[]} */ ...said) => { const check = newCheck(); return words(checkHtml(sayOn(rough, check, f, ...said), facts({ mine: f }), check)); };
    test('the same is an end of its own, said so on the folded card, with the bank still to ask; different goes straight to the pay lines', () => {
        const at = (/** @type {('same'|'diff')[]} */ ...said) => { const v = sayOn(rough, newCheck(), f, ...said); return [v.step, v.now, v.halfway]; };
        assert.deepEqual(at(), ['total', null, false]);
        assert.deepEqual(at('same'), ['bank', null, true]);
        assert.deepEqual(at('same', 'same'), ['done', null, false]);
        assert.deepEqual(at('same', 'diff'), ['lines', 'tax', false]);
        assert.deepEqual(at('diff'), ['lines', 'basic', false]);
        const check = newCheck();
        assert.deepEqual(headOf(sayOn(rough, check, f, 'same'), check, true, {}), { state: 'ok', hint: '✓ Your pay before tax matches' });
        assert.equal(view(f, newCheck(), { ...NOTHING, bank: f.money.net }, rough).step, 'done', 'a take-home already kept still answers it all');
    });
    test('why is said: before the first question, and again over the bank, which may not match', () => {
        assert.match(html(), /^Start with your pay before tax\. This page isn’t using Year to Date figures, so its tax is only rough\. A few pence out is rounding/);
        assert.match(html('same'), /^✓ Your pay before tax matches .* Now what went into your bank\. It may not match, as this page isn’t using Year to Date figures for the tax\. Credited to Bank/);
        assert.doesNotMatch(html('diff'), /Credited to Bank/, 'a question not asked yet is not listed as answered');
        assert.match(html('same', 'diff'), /^Pay And Allowance Totals .* Credited to Bank .* Your pay before tax matches, so it’s one of these\. It’s most often the tax code\. Tax/);
    });
    // THE AUDIT, 29 DEC 2026. Asked before it is known which payslip they hold, the total has two names, and EACH ITS OWN PLACE: "Or Payments, bottom left" alone
    // gave one place for both, and bottom left on the payslip with an Hours column is the Year to Date box, whose Taxable Pay is the whole year's.
    test('the total asked before the kind of payslip is known: both names, each with where it is', () => {
        const of = (/** @type {''|'hours'|'plain'} */ kind) => words(checkHtml(view(f, newCheck(), NOTHING, { ...rough, kind }), facts({ kind }), newCheck()));
        assert.match(of(''), /Pay And Allowance Totals In the middle of the page\. Or Payments, bottom left £/);
        assert.match(of('hours'), /Pay And Allowance Totals In the middle of the page £/);
        assert.match(of('plain'), /Payments At the bottom, on the left £/);
    });
    test('everyone else is asked the bank first, as before', () => {
        assert.match(words(checkHtml(view(f), facts(), newCheck())), /^Is this the same on yours\? Up to £2 out is normal rounding, so count it as the same\. Credited to Bank/);
        const v = view(f, newCheck(), { ...NOTHING, total: f.money.total });
        assert.deepEqual([v.step, v.halfway, headOf(v, newCheck(), true, {}).state], ['bank', true, 'ok'], 'the page opened again: what they found is still said, over the bank');
        const said = newCheck(); said.said.bank = { said: 'diff', fig: f.money.net };
        assert.equal(view(f, said, { ...NOTHING, total: f.money.total }).halfway, false, 'but not once the bank has been said to differ: their tax is no guess, so that is looked into');
    });
});

describe('a match is not an all-clear', () => {
    test('every good end lists what was counted and asks what is not: the hours, Peer Training, a lump, an adjustment', () => {
        const f = figures({ peer: 2, other: -12.34, hpp: 240, bp: 90 }), check = newCheck(), end = words(checkHtml(say(check, f, 'same'), facts({ mine: f }), check));
        assert.match(end, /^✓ Your payslip matches Your payslip and this page both have your contracted hours and these: Rostered Saturday 8h Sunday Working 7h 15m Overtime 6h 30m Rest Day Working 8h Peer Training 2 days Holiday Pay Premium £240\.00 Pay rise back pay £90\.00 Any other payslip adjustment −£12\.34 Did you work anything that isn’t here\? Yes, I did/);
        const bare = figures({ sat: 0, ot: 0, rdw: 0, sun: 0 }), c = newCheck();
        assert.match(words(checkHtml(say(c, bare, 'same'), facts({ mine: bare }), c)), /both have your contracted hours and no extras\. Did you work/);
        const ded = Object.assign(newCheck(), { skip: { tax: true } });
        assert.match(words(checkHtml(say(ded, f, 'diff', 'same', 'diff', 'same'), facts({ mine: f }), ded)), /Did you work anything that isn’t here\?/, 'the pay right and the tax out is a good end too');
    });
    test('what is missing: only the kinds this payslip can have, then how many hours more', () => {
        const f = figures(), at = (/** @type {string} */ missing, days = {}) => { const check = Object.assign(newCheck(), { missing }); return words(checkHtml(sayOn(days, check, f, 'same'), facts({ mine: f }), check)); };
        assert.equal(at(''), 'What’s missing? Which kind of work was it? Rostered Saturday Overtime Rest Day Working Sunday Working Peer Training? Add its days in Your Hours This Period. Back');
        assert.match(at('', { hasBh: true, hasBox: true }), /Bank Holiday Rostered Bank Holiday Overtime Boxing Day Working/);
        assert.match(at('ot'), /^Overtime This page has 6h 30m How many hours are missing\?/);
        assert.equal(words(missingWhich('ot', 1.5)), 'Add 1h 30m To Overtime. We’ll help you ask');
        for (const v of [null, 0]) assert.equal(missingWhich('ot', v), '');
    });
    test('added here and still short on the payslip: what to ask, in this page’s own names where theirs was never asked for', () => {
        const slip = figures(), mine = figures({ rdw: 16 }), check = Object.assign(newCheck(), { slip: { rdw: 480 } }), all = facts({ mine, kind: '' });
        const v = sayOn({ kind: '' }, check, slip, 'same');
        assert.match(noteText(v, all, check), /it pays me for 8h of Rest Day Working, and I worked 16h of Rest Day Working\./);
        const behind = words(checkHtml(v, facts({ mine, kind: '', weeks: () => [{ week: new Date(), days: [], mins: 480 }] }), check));
        // Its bank still to ask, the note just written is said over that question, under what was done.
        const half = Object.assign(newCheck(), { slip: { rdw: 480 } }), h = sayOn({ rough: true }, half, slip, 'same');
        const told = (/** @type {boolean} */ first) => words(checkHtml(h, facts({ mine }), Object.assign(half, { note: 'Rest Day Working is now 16h on this page.', first })));
        assert.match(told(true), /^Rest Day Working is now 16h on this page\. Ask Resources or your manager about .* Now what went into your bank/);
        assert.doesNotMatch(told(false), /Ask Resources/, 'a change asked about at once is only asked about');
        assert.match(behind, /Your calendar still has different hours for Rest Day Working\. .* Start again Something else is missing$/);
    });
});

describe('what is to be asked about is kept', () => {
    test('as the kind of payslip and the minutes it shows, read back the same; anything else is not there', () => {
        for (const [slip, kind, text] of /** @type {[Record<string, number>, ''|'hours'|'plain', string][]} */ ([[{}, 'hours', ''], [{ rdw: 0, ot: 300 }, 'hours', 'hours rdw:0 ot:300'], [{ bhOt: 90 }, '', 'bhOt:90'], [{ hpp: 0 }, 'plain', 'plain hpp:0']])) {
            assert.equal(askText(slip, kind), text);
            if (text) assert.deepEqual(readAsk(text), { slip, kind, late: {}, rate: 0, moved: {}, carried: 0 });
        }
        assert.deepEqual(readAsk('plain nonsense:4 ot:1.5 rdw: __proto__:1 ot:--3 ot:- ot:-123456 sat:60'), { slip: { sat: 60 }, kind: 'plain', late: {}, rate: 0, moved: {}, carried: 0 });
        // A LINE BELOW NOTHING is read back as it was kept: hours being taken back, with fewer of its own. Its minus unread, hours added to such a line were kept, then forgotten
        // when the page was opened again, and the next payslip never asked about them.
        const below = askText({ rdw: -240 }, 'hours', { '2026-12-18/rdw': -240 });
        assert.equal(below, 'hours rdw:-240 2026-12-18/rdw:-240');
        assert.deepEqual(readAsk(below), { slip: { rdw: -240 }, kind: 'hours', late: { '2026-12-18/rdw': -240 }, rate: 0, moved: {}, carried: 0 });
        for (const v of [null, undefined, 7, {}, '']) assert.deepEqual(readAsk(v), { slip: {}, kind: '', late: {}, rate: 0, moved: {}, carried: 0 });
    });
    // OWNER, 29 DEC 2026: forgotten on a reload, a line £246 apart went back to a tick.
    test('a line taken as the payslip’s is kept as pence, with what the adjustment box held, and read back the same', () => {
        const text = askText({ rdw: 0 }, 'hours', {}, 0, { basic: -246.36, london: 12.5 }, -233.86);
        assert.equal(text, 'hours rdw:0 basic:-24636 london:1250 other:-23386');
        assert.deepEqual(readAsk(text), { slip: { rdw: 0 }, kind: 'hours', late: {}, rate: 0, moved: { basic: -246.36, london: 12.5 }, carried: -233.86 });
        assert.equal(askText({}, 'plain', {}, 0, { basic: 50 }, 0), 'plain basic:5000 other:0', 'the box emptied by another line is still what it held');
        assert.deepEqual(readAsk('plain basic:5000 other:0'), { slip: {}, kind: 'plain', late: {}, rate: 0, moved: { basic: 50 }, carried: 0 });
        assert.deepEqual([askText({}, 'hours', {}, 0, {}, 80), askText({}, 'hours', {}, 0, { basic: 0 }, 80), askText({}, 'hours', {}, 0, { basic: 0.004 }, 80)], ['', '', ''], 'nothing taken, nothing kept: the box’s own money is the box’s');
        const check = checkFrom({}, {}, 0, { basic: -246.36 }, -246.36);
        assert.deepEqual([check.moved, check.carried, checkFrom({ rdw: 0 }).moved, checkFrom({ rdw: 0 }).carried], [{ basic: -246.36 }, -246.36, {}, 0]);
    });
    test('…and only as a whole: a line this page cannot move, one without the box’s figure, or one dated, is not there', () => {
        for (const [bad, why] of [['hours basic:-24636', 'no figure for the box: nothing can say it still carries the money'], ['hours tax:-500 pension:-100 sat:60 other:-600', 'never a deduction, nor a line with a box of its own'],
            ['hours 2026-12-18/basic:-24636 other:-24636', 'a taken line is this payslip’s own'], ['hours basic:0 other:-24636', 'nothing taken'], ['hours basic:1.5 other:2', 'not pence'], ['hours basic:-123456789 other:5', 'too long to be pay']]) {
            assert.deepEqual(readAsk(bad).moved, {}, why);
        }
        assert.deepEqual(readAsk('hours tax:-500 pension:-100 sat:60 other:-600').slip, { sat: 60 }, 'and the hours beside it are still read');
        assert.equal(readAsk('hours basic:-24636 2026-12-18/other:-24636').carried, 0, 'a dated box is not this payslip’s');
    });
    test('a version before this one reads the same words and passes over them: its hours, rate and late hours are as they were', () => {
        /** `readAsk` as v31.75 shipped it. @param {string} text */
        const before = text => { const slip = /** @type {Record<string, number>} */ ({}); for (const w of text.split(' ')) { const [, day = '', k = '', n = ''] = /^(\d{4}-\d\d-\d\d\/)?([a-zA-Z]+):(-?\d{1,7})$/.exec(w) ?? []; if (!day && ['sat', 'sun', 'bh', 'bhOt', 'ot', 'rdw', 'box', 'hpp'].includes(k) && /^-?\d{1,5}$/.test(n)) slip[k] = Number(n); } return slip; };
        assert.deepEqual(before(askText({ rdw: 0, box: 480 }, 'hours', {}, 21.486, { basic: -246.36 }, -246.36)), { rdw: 0, box: 480 });
    });
    test('no longer something to ask: the page’s own hours agree, or the premium is on record', () => {
        const slip = { rdw: 0, ot: 300, hpp: 0 }, own = (/** @type {string} */ k) => (k === 'ot' ? 300 : 480);
        assert.deepEqual(toAsk(slip, own, true), ['rdw', 'hpp']);
        assert.deepEqual(toAsk(slip, own, false), ['rdw']);
    });
    test('opened again it is said first, over the first question, and its line is asked no more; the next payslip’s folded card says it too', () => {
        const slip = figures({ rdw: 0 }), check = checkFrom({ rdw: 0 }), v = view(slip, check);
        assert.match(words(checkHtml(v, facts({ weeks: () => null }), check)), /^Ask Resources or your manager about Rest Day Working .* Copy this note This payslip can’t be changed now, so it should be put right on your next one, 15 January\. This check will ask you about it then\. Is this the same on yours\?/);
        assert.doesNotMatch(words(checkHtml(v, facts({ weeks: () => null, next: '' }), check)), /next one|ask you about it then/, 'too old to be asked about on it');
        assert.equal(headOf(v, check, false, {}).state, 'ask');
        const on = say(check, slip, 'diff', 'diff');
        assert.deepEqual([on.rows.find(r => r.line.k === 'rdw')?.answer, on.now], ['diff', 'basic']);
        const all = checkFrom({ rdw: 0 });
        assert.equal(say(all, slip, 'diff', 'diff', ...on.rows.filter(r => r.line.k !== 'rdw').map(() => /** @type {const} */ ('same'))).now, null, 'the walk passes it by');
        assert.deepEqual(headOfLast({ ask: ['rdw', 'hpp'], owed: [] }), { state: 'ask', hint: 'Ask Resources or your manager about Rest Day Working and your Holiday Pay Premium' });
        assert.equal(headOfLast({ ask: [], owed: [] }).state, 'todo');
    });
});

test('annual leave has no line of its own, so Basic Pay says it is in there, on both payslips (owner, 27 Dec 2026)', () => {
    for (const kind of /** @type {const} */ (['hours', 'plain'])) { const check = newCheck(); assert.match(words(checkHtml(say(check, figures(), 'diff', 'diff'), facts({ kind }), check)), /Select the line that’s different\. .* Your contracted hours, annual leave included/); }
});

describe('paid at another grade’s rate (paycalc-check-rate.js)', () => {
    /** @type {import('../paycalc-check-rate.js').Rates} */
    const CES = { rate: 22.60, grade: 'CES', from: '', others: [{ grade: 'CEA', rate: 21.49 }] }, SPLIT = { rate: 22.32, grade: 'CES', from: '1 December', others: [{ grade: 'CEA', rate: 21.49 }, { grade: 'CES', rate: 22.60 }] };
    const ot = /** @type {any} */ ({ line: LINES.find(l => l.k === 'ot'), money: 226, hours: 8 }), basic = /** @type {any} */ ({ line: LINES.find(l => l.k === 'basic'), money: 3164, hours: 140 });
    const which = (/** @type {any} */ row, /** @type {number} */ v, o = {}) => words(whichHtml(row.line.k, v, '', { row, readsCode: true, mine: 480, spare: 0, rates: CES, ...o }));
    test('asked only where a line comes to the other grade’s figure to the penny, both ways round, and once', () => {
        assert.equal(paidAt('ot', 214.90, ot, CES)?.grade, 'CEA');
        for (const v of [214.86, 214.95, 226, 220, null]) assert.equal(paidAt('ot', v, ot, CES), null, `${v} is nobody’s rate`);
        assert.equal(paidAt('ot', 214.90, { ...ot, money: 0 }, CES), null, 'a line with nothing on it');
        assert.equal(paidAt('london', 214.90, /** @type {any} */ ({ line: { k: 'london' }, money: 226 }), CES), null, 'only what is paid by the hour');
        assert.equal(paidAt('basic', 3009.10, basic, CES)?.grade, 'CEA', 'Basic Pay, whose printed rate is rounded: a pound out in 3,000');
        assert.equal(paidAt('basic', 3012, basic, CES), null);
        assert.equal(paidAt('basic', 3009.10, basic, null), null, 'nothing to ask once the payslip’s rate is known');
    });
    test('either could be right, in two equal answers; only the payslip’s carries its rate', () => {
        assert.equal(which(basic, 3009.10, { paid: 3009.10 }), 'That’s the CEA rate , and this page has you as a CES. Which is right? CEA is right So change your grade CES is right We’ll help you ask');
        assert.match(whichHtml('basic', 3009.10, '', { row: basic, readsCode: true, mine: 0, spare: 0, rates: CES, paid: 3009.10 }), /data-do="rate" data-at="21.49"/);
        assert.match(which(ot, 214.90, { paid: 214.90, plain: true }), /^That’s the CEA rate /, 'the payslip with no Hours column, whose £ would be hours nobody worked');
        assert.match(which(basic, 3009.10, { paid: 3009.10, rates: SPLIT, row: { ...basic, money: 3124.80 } }), /^That’s the CEA rate all the way through , and this page has you as a CES from 1 December\. Which is right\? All CEA is right So change your grade CES from 1 December is right/);
        assert.doesNotMatch(which(basic, 3009.10, { paid: 3009.10, rates: null }), /rate/, 'asked once');
    });
    test('the hours agree: pence are rounding, and what the money would be at the other rate is said; two others, and the grade is what to look at', () => {
        assert.equal(which(ot, 8), 'That’s the same as this page. If the money is only pence out, that’s rounding. Count it as the same Is the money £214.90? That’s the CEA rate, and this page has you as a CES. Which is right? CEA is right So change your grade CES is right We’ll help you ask');
        assert.match(which(ot, 8, { rates: SPLIT }), /If it’s more, it’s the rate: check your grade in Your Settings\. Count it as the same Open Your Settings$/);
    });
    test('kept beside the hours as one word, read back, and never a line of the payslip', () => {
        assert.equal(askText({}, 'hours', {}, 21.486), 'hours rate:21486');
        assert.deepEqual(readAsk('hours rate:21486 rdw:0'), { slip: { rdw: 0 }, kind: 'hours', late: {}, rate: 21.486, moved: {}, carried: 0 });
        for (const bad of ['hours rate:0', 'hours rate:-5', 'hours 2026-12-18/rate:21486']) assert.equal(readAsk(bad).rate, 0, bad);
        assert.deepEqual([checkFrom({}, {}, 21.486).rate, newCheck().rate], [21.486, 0]);
    });
    test('it is said first, in the card, the note and the folded card; alone, it is not promised a question next month', () => {
        const f = figures(), only = checkFrom({}, {}, 21.49), v = view(f, only), seen = words(checkHtml(v, facts({ rates: CES, rate: 21.49 }), only));
        assert.match(seen, /^Ask Resources or your manager about your hourly rate Your payslip pays you at the CEA rate, and you are a CES \./);
        assert.match(seen, /so it should be put right on your next one, 15 January\. (?!This check will ask)/);
        assert.equal(headOf(v, only, false, {}).hint, 'Ask Resources or your manager about your hourly rate');
        const both = checkFrom({ rdw: 0 }, {}, 21.49), w = view(figures({ rdw: 0 }), both), fx = facts({ rates: CES, rate: 21.49 });
        assert.match(words(checkHtml(w, fx, both)), /about your hourly rate and Rest Day Working .* This check will ask you about it then\./);
        assert.match(noteText(w, fx, both), /it paid me at the CEA rate, and I am a CES/); assert.doesNotMatch(noteText(w, fx, both), /£/);
        assert.match(rateNote(21.49, SPLIT), /^it paid me at the CEA rate, and I became a CES on 1 December$/);
    });
});

describe('Peer Training is paid in Basic Pay, two hours a day', () => {
    const f = figures(), row = /** @type {any} */ ({ line: LINES.find(l => l.k === 'basic'), money: f.money.basic, hours: f.hours.basic }), CEA = { rate: 21.49, grade: 'CEA', from: '', others: [] };
    const more = (/** @type {number} */ by, o = {}) => words(whichHtml('basic', f.money.basic + by, '', { row, readsCode: true, mine: 0, spare: 0, rates: CEA, paid: f.money.basic + by, ...o }));
    test('whole days of it are asked about first, by how many this page has', () => {
        assert.match(more(3 * 42.98), /Did you do 3 days of Peer Training\? That’s training a colleague: it’s paid in Basic Pay, and this page has none\. Yes, add them If not: .*So check your grade$/);
        assert.match(more(42.98, { peer: 2 }), /Did you do 1 more day of Peer Training\? .* this page has only 2\. Yes, add it/);
        assert.match(words(checkHtml(say(newCheck(), f, 'diff', 'diff'), facts(), newCheck())), /any Peer Training/, 'and the line says it is in there');
    });
    // IT CAN BE EVERY SHIFT (owner, 1 Jan 2027: "could do every day"): the count stopped at 10 until then.
    test('never for less, for part of a day, for more days than a payslip has, or with no rate to work it out', () => {
        assert.deepEqual([peerDaysIn(-42.98, CEA, 0), peerDaysIn(21.49, CEA, 0), peerDaysIn(29 * 42.98, CEA, 0), peerDaysIn(42.98, CEA, 28), peerDaysIn(42.98, null, 0)], [0, 0, 0, 0, 0]);
        assert.deepEqual([peerDaysIn(11 * 42.98, CEA, 0), peerDaysIn(28 * 42.98, CEA, 0), peerDaysIn(9 * 42.98, CEA, 11)], [11, 28, 9]);
        assert.match(more(18 * 42.98), /Did you do 18 days of Peer Training\?/);
    });
    // THE AUDIT, 29 DEC 2026: with the room made £5, nothing failed. A difference that is a day's pay and a few pounds is something else, and is never offered as a day.
    test('a day’s worth to within pence is a day; a few pounds either side of one is not', () => {
        assert.deepEqual([peerDaysIn(42.98 + 0.04, CEA, 0), peerDaysIn(42.98 - 0.04, CEA, 0), peerDaysIn(2 * 42.98 + 0.05, CEA, 0)], [1, 1, 2]);
        assert.deepEqual([peerDaysIn(42.98 + 0.06, CEA, 0), peerDaysIn(42.98 + 3, CEA, 0), peerDaysIn(42.98 - 3, CEA, 0), peerDaysIn(2 * 42.98 - 4.9, CEA, 0)], [0, 0, 0, 0]);
        assert.doesNotMatch(more(42.98 + 3), /Peer Training\?/, 'and the question is not put');
    });
});

// THE AUDIT, 29 DEC 2026. Four rule lines about an earlier payslip's hours that only the card's tests reached, and never with a figure that could tell them apart: each
// was broken on purpose and nothing failed.
describe('an earlier payslip’s hours in the rules: which question comes next, and which line is still kept against the payslip', () => {
    const f = figures();
    /** One thing an earlier payslip was short of. @param {Record<string, any>} [o] @returns {any} */
    const owe = (o = {}) => ({ id: '2026-11-20/rdw', num: 58, payslip: '20 November', cat: 'rdw', mins: 480, own: 480, shown: 0, kind: 'hours', unseen: null, ...o });
    const saidAt = (/** @type {Record<string, ['same'|'diff', number]>} */ said) => { const c = newCheck(); for (const [k, [a, fig]] of Object.entries(said)) c.said[k] = { said: a, fig }; return c; };

    test('ALL there was to ask about has been put right since: the check has ended with the bank unanswered. With one line still out, it has not', () => {
        const all = view(f, Object.assign(newCheck(), { slip: { rdw: 0 } }), NOTHING, { settled: ['rdw'] });
        assert.deepEqual([all.step, all.settled, all.disputes], ['done', ['rdw'], []]);
        const part = view(f, Object.assign(newCheck(), { slip: { rdw: 0, ot: 120 } }), NOTHING, { settled: ['rdw'] });
        assert.deepEqual([part.step, part.settled, part.disputes], ['bank', ['rdw'], ['ot']]);
        assert.equal(view(f, Object.assign(newCheck(), { slip: { rdw: 0 } })).step, 'bank', 'CONTROL: not put right, it is asked as any payslip is');
    });
    test('an earlier payslip’s hours are asked about first, but never once the pay before tax has matched without them', () => {
        const owed = [owe()];
        assert.equal(view(f, newCheck(), NOTHING, { owed }).step, 'owed');
        assert.equal(view(f, saidAt({ bank: ['diff', f.money.net] }), NOTHING, { owed }).step, 'owed', 'the bank differs and the total is not answered: they may be why');
        const matched = view(f, saidAt({ bank: ['diff', f.money.net], total: ['same', f.money.total] }), NOTHING, { owed });
        assert.deepEqual([matched.step, matched.half], ['lines', 'ded'], 'the pay before tax is the same with none of them on it: it is a deduction that differs');
    });
    test('“Your pay before tax matches” stands over the bank asked AGAIN only while something is still to be asked about', () => {
        const kept = { ...NOTHING, total: f.money.total }, moved = () => saidAt({ bank: ['diff', f.money.net - 50] });   // said of another take-home: asked afresh
        const plain = view(f, moved(), kept);
        assert.deepEqual([plain.step, plain.halfway], ['bank', false], 'nothing kept against the payslip: the bank is simply asked');
        const disputed = view(f, Object.assign(moved(), { slip: { rdw: 0 } }), kept);
        assert.deepEqual([disputed.step, disputed.halfway], ['bank', true], 'hours kept against the payslip');
        const owing = view(f, Object.assign(moved(), { late: { '2026-11-20/rdw': 180 } }), kept, { owed: [owe()] });
        assert.deepEqual([owing.step, owing.halfway, owing.owed.owing[0].left], ['bank', true, 300], 'and what an earlier payslip is still short of');
        const taken = view(f, Object.assign(moved(), { moved: { basic: -246.36 }, carried: -246.36 }), kept);
        assert.deepEqual([taken.step, taken.halfway], ['bank', true], 'and a line taken as the payslip’s that is still out by pounds (owner, 29 Dec 2026)');
        const pence = view(f, Object.assign(moved(), { moved: { basic: -0.03 }, carried: -0.03 }), kept);
        assert.deepEqual([pence.step, pence.halfway], ['bank', false], 'but not one out by pence: that is rounding, and nothing to ask');
    });
    test('a line kept against the payslip is let go when this page’s hours WITH the earlier payslip’s come to it, and kept when only its own do', () => {
        const priced = (/** @type {Record<string, number>} */ slip, /** @type {Record<string, number>} */ late) => figures({ rdw: (slip.rdw ?? 480 + (late.rdw ?? 0)) / 60 });
        const late = () => ({ '2026-11-20/rdw': 480 });
        const agrees = Object.assign(newCheck(), { slip: { rdw: 960 }, late: late() });
        dropStale(agrees, { priced, owed: [owe()] });
        assert.deepEqual([agrees.slip, agrees.late], [{}, late()], '16h on the payslip is this payslip’s 8h and the earlier 8h: nothing to ask');
        const differs = Object.assign(newCheck(), { slip: { rdw: 480 }, late: late() });
        dropStale(differs, { priced, owed: [owe()] });
        assert.deepEqual(differs.slip, { rdw: 480 }, '8h on the payslip is this payslip’s own alone: the earlier 8h is still out, and it is still asked about');
        const cleared = Object.assign(newCheck(), { late: late() });
        dropStale(cleared, { priced, owed: [] });
        assert.deepEqual(cleared.late, {}, 'the earlier payslip was put right by hand: its hours would go on being added to this one');
    });
});

// Undo kept a hand-written list of fifteen answers, so a new one left off it was lost without a word (1 Jan 2027).
// @guards check-undo-whole-record
describe('what an Undo puts back', () => {
    /** The question on screen: gone once it is answered, so never brought back. A new field goes here or is put back. */
    const ON_SCREEN = ['draft', 'extra', 'first', 'left', 'missing', 'note', 'open', 'undo'];

    test('every answer, but what belongs to the question on screen', () => {
        const kept = Object.keys(answersNow(newCheck()));
        assert.deepEqual(Object.keys(newCheck()).filter(k => !kept.includes(k)).sort(), ON_SCREEN);
    });

    test('as it stood: what is answered since is not in it', () => {
        const check = Object.assign(newCheck(), { slip: { rdw: 60 }, changes: [{ name: 'The pension', from: 1, now: '' }], undo: () => true });
        const was = answersNow(check);
        check.slip.rdw = 0; check.said.bank = { said: 'same', fig: 1 }; check.changes.pop();
        assert.deepEqual([was.slip, was.said, was.changes.length], [{ rdw: 60 }, {}, 1]);
    });

    test('a message goes with its Undo, and nothing else does', () => {
        const check = Object.assign(newCheck(), { note: 'The pension is now £1.00.', undo: () => true, draft: '8', rate: 21 });
        assert.equal(clearNote(check), check);
        assert.deepEqual(check, { ...newCheck(), draft: '8', rate: 21 });
    });
});
