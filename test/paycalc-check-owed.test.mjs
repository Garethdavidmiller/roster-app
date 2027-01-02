// @ts-check
// @lane unit
/**
 * paycalc-check-owed.test.mjs — what the payslip check REMEMBERS: its rules (paycalc-check-owed.js), its words (paycalc-check-owed-html.js, over
 * paycalc-check-parts.js) and the stored payslips it reads them from (paycalc-check-saved.js).
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/paycalc-check-owed.test.mjs
 *
 * The taps and the £ on the page are e2e/paycalc-check-owed.spec.js's. Figures and people invented.
 */
import { test, describe, beforeEach, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';
import { fakeSession } from './lib/fake-session.mjs';
import { toAsk, lateBy, stillOwed as _stillOwed, putRight, dropLate, allOf, shareOut, owedView } from '../paycalc-check-owed.js';
import { lookLine, owedHtml, owedLinks, rightedWords, whyMore, owingHtml, owingNotes, sinceWords, settledHtml, settledLine } from '../paycalc-check-owed-html.js';
import { claimWords } from '../paycalc-check-parts.js';

const { store: _ls, refuse: { read: _failRead, write: _failWrite } } = installMemoryStorage();
const who = fakeSession(mock);
const { agreeWithPayslip, lastToCheck, nextToAsk, otherPayslips, payslipName } = await import('../paycalc-check-saved.js');
const { isDataEmpty } = await import('../paycalc-format.js');
const { getPeriods, putRightOn } = await import('../paycalc-periods.js');
const { periodKey, hppActualKey, hppEstKey, SK } = await import('../paycalc-migrations.js');
const { TAX_YEARS } = await import('../paycalc-calc.js');
const { teamMembers } = await import('../roster-data.js');

const DEC = '2026-12-18', JAN = '2027-01-15', FEB = '2027-02-12';
const text = (/** @type {string} */ html) => html.replace(/<[^>]+>/g, ' ').replace(/[\s\u00a0]+/g, ' ').replace(/ ([.,:?])/g, '$1').trim();

/** A stored payslip's check. @param {string} key @param {Record<string, number>} slip @param {Record<string, number>} own @param {Record<string, any>} [o] @returns {any} */
const slipOf = (key, slip, own = {}, { late = {}, matched = false, premiumDue = true, kind = 'hours' } = {}) => ({ num: { '2026-11-20': 58, [DEC]: 59, [JAN]: 60, [FEB]: 61 }[key] ?? 62, key,
    payslip: { [DEC]: '18 December', [JAN]: '15 January', [FEB]: '12 February' }[key] ?? '12 March', ask: { slip, kind, late }, own: (/** @type {string} */ c) => own[c] ?? 0, premiumDue, matched });
/** One thing owed. @param {Record<string, any>} [o] @returns {any} */
const owes = (o = {}) => ({ id: `${DEC}/rdw`, num: 59, payslip: '18 December', cat: 'rdw', mins: 480, own: 480, shown: 0, kind: 'hours', unseen: null, ...o });

/** As the payslip after the last of these is asked, or `at`'s. @param {any[]} saved @param {number} [at] */
const stillOwed = (saved, at = 63) => _stillOwed(saved, at);

describe('what is still owed', () => {
    test('the hours a payslip was short of, until they agree; a premium only while one is due', () => {
        assert.deepEqual(toAsk({ rdw: 0, ot: 300, hpp: 0 }, c => (c === 'rdw' ? 480 : 300), true), ['rdw', 'hpp']);
        assert.deepEqual(toAsk({ hpp: 0 }, () => 0, false), []);
        assert.deepEqual(stillOwed([slipOf(DEC, { rdw: 0, ot: 300 }, { rdw: 480, ot: 300 })]), [owes()]);
    });
    test('a later payslip’s answer takes what it has off it: some of it, all of it, or none', () => {
        const dec = slipOf(DEC, { rdw: 0 }, { rdw: 480 }), jan = (/** @type {number} */ n) => slipOf(JAN, {}, {}, { late: { [`${DEC}/rdw`]: n } });
        assert.equal(stillOwed([dec, jan(180)])[0].mins, 300);
        assert.deepEqual(stillOwed([dec, jan(480)]), []);
        assert.equal(stillOwed([dec, jan(0)])[0].mins, 480, 'said not to be there: asked again on the next');
        assert.deepEqual(stillOwed([dec, jan(180), slipOf(FEB, {}, {}, { late: { [`${DEC}/rdw`]: 300 } })]), [], 'and the rest of it on the one after');
    });
    test('paid too many is owed back, the other way', () => {
        const [o] = stillOwed([slipOf(DEC, { sun: 960 }, { sun: 480 })]);
        assert.deepEqual([o.mins, o.own, o.shown], [-480, 480, 960]);
        assert.deepEqual(stillOwed([slipOf(DEC, { sun: 960 }, { sun: 480 }), slipOf(JAN, {}, {}, { late: { [`${DEC}/sun`]: -480 } })]), []);
    });
    test('more than was missing, or the wrong way, is never owed as its opposite', () => {
        assert.deepEqual(stillOwed([slipOf(DEC, { rdw: 0 }, { rdw: 480 }), slipOf(JAN, {}, {}, { late: { [`${DEC}/rdw`]: 600 } })]), []);
    });
    // January is short of its own 6h, and has 8h of December's: what it printed of ITS hours is what is argued about.
    test('a payslip that has late hours and is short of its own is asked about for its own alone', () => {
        const [o, ...more] = stillOwed([slipOf(DEC, { rdw: 0 }, { rdw: 480 }), slipOf(JAN, { rdw: 480 }, { rdw: 360 }, { late: { [`${DEC}/rdw`]: 480 } })]);
        assert.deepEqual([more, o.id, o.mins, o.own, o.shown], [[], `${JAN}/rdw`, 360, 360, 0]);
    });
    test('a premium is one thing owed, until a later payslip has any of it', () => {
        const [o] = stillOwed([slipOf(JAN, { hpp: 0 })]);
        assert.deepEqual([o.id, o.mins], [`${JAN}/hpp`, 1]);
        assert.deepEqual(stillOwed([slipOf(JAN, { hpp: 0 }), slipOf(FEB, {}, {}, { late: { [`${JAN}/hpp`]: 24000 } })]), []);
        assert.equal(stillOwed([slipOf(JAN, { hpp: 0 }), slipOf(FEB, {}, {}, { late: { [`${JAN}/hpp`]: 0 } })]).length, 1);
    });
    // Rule 5: the payslip that paid it could be one nobody opened.
    test('a payslip in between that nobody checked is named; a matched one, or one that answered, is not', () => {
        const dec = slipOf(DEC, { rdw: 0 }, { rdw: 480 });
        assert.deepEqual(stillOwed([dec, slipOf(JAN, {})])[0].unseen, { num: 60, payslip: '15 January' });
        assert.equal(stillOwed([dec, slipOf(JAN, {}, {}, { matched: true })])[0].unseen, null);
        assert.equal(stillOwed([dec, slipOf(JAN, {}, {}, { late: { [`${DEC}/rdw`]: 0 } })])[0].unseen, null);
        assert.equal(stillOwed([slipOf('2026-11-20', {}), dec])[0].unseen, null, 'nor is an older one: nothing is paid late before it was worked');
    });
});

describe('a payslip looked at again, after a later one', () => {
    const dec = slipOf(DEC, { rdw: 0 }, { rdw: 480 }), jan = (/** @type {number} */ n) => slipOf(JAN, {}, {}, { late: { [`${DEC}/rdw`]: n } });
    test('its own answer is what is being asked, so it is never taken off; one after it that has the hours leaves nothing to ask here', () => {
        assert.equal(stillOwed([dec, jan(480)], 60)[0].mins, 480);
        assert.deepEqual(stillOwed([dec, jan(0), slipOf(FEB, {}, {}, { late: { [`${DEC}/rdw`]: 480 } })], 60), [], 'January said “not yet”, and February has them');
        assert.equal(stillOwed([dec, jan(180), slipOf(FEB, {}, {}, { late: { [`${DEC}/rdw`]: 300 } })], 60)[0].mins, 180);
    });
    test('nothing of its own, or a later one’s, is owed to it; nor is a later one the payslip nobody has looked on', () => {
        assert.deepEqual(stillOwed([slipOf(JAN, { rdw: 0 }, { rdw: 480 }), slipOf(FEB, { ot: 0 }, { ot: 60 })], 60), []);
        assert.equal(stillOwed([dec, jan(0), slipOf(FEB, {})], 60)[0].unseen, null);
    });
});

describe('an answer, and what it stands on', () => {
    test('late words come to one figure a line, whichever payslips they are from', () => assert.deepEqual(lateBy({ [`${DEC}/rdw`]: 480, '2026-11-20/rdw': 60, [`${DEC}/sun`]: -30 }), { rdw: 540, sun: -30 }));
    test('all of it here, or none of it', () => {
        assert.deepEqual(allOf([owes(), owes({ id: `${DEC}/ot`, mins: 150 })], true), { [`${DEC}/rdw`]: 480, [`${DEC}/ot`]: 150 });
        assert.deepEqual(allOf([owes()], false), { [`${DEC}/rdw`]: 0 });
    });
    test('some of it goes to the oldest payslip first, and never more than each is owed', () => {
        const two = [owes({ id: 'a', mins: 120 }), owes({ id: 'b', mins: 300 })];
        assert.deepEqual(shareOut(two, 180), { a: 120, b: 60 });
        assert.deepEqual(shareOut(two, 60), { a: 60, b: 0 });
        assert.deepEqual(shareOut([owes({ id: 'a', mins: -120 }), owes({ id: 'b', mins: -60 })], -150), { a: -120, b: -30 });
        assert.deepEqual(shareOut(two, -60), { a: 0, b: 0 }, 'fewer than this payslip’s own: none of theirs');
    });
    test('dropped once that payslip is put right by hand, cleared, or never was that short; kept where it could not be read', () => {
        const left = (/** @type {any} */ owed, n = 480) => { const late = { [`${DEC}/rdw`]: n }; dropLate(late, owed); return late; };
        assert.deepEqual(left([owes()]), { [`${DEC}/rdw`]: 480 });
        assert.deepEqual(left([]), {});
        assert.deepEqual(left([owes({ mins: 240 })]), {}, 'eight hours are not a part of four');
        assert.deepEqual(left([owes({ mins: -480 })]), {}, 'nor hours missing a part of hours paid twice');
        assert.deepEqual(left([owes({ mins: 240 })], 0), { [`${DEC}/rdw`]: 0 }, '“not yet” is as true of four');
        assert.deepEqual(left(null), { [`${DEC}/rdw`]: 480 });
        const premium = { [`${JAN}/hpp`]: 24000 };   // a premium is owed as ONE thing and answered in pence: its £240.00 is not “more than 1”
        dropLate(premium, [owes({ id: `${JAN}/hpp`, cat: 'hpp', mins: 1 })]);
        assert.deepEqual(premium, { [`${JAN}/hpp`]: 24000 });
    });
    test('what later payslips put right, by line, each payslip named; a “not yet” is nothing', () => {
        const got = putRight(DEC, [slipOf(JAN, {}, {}, { late: { [`${DEC}/rdw`]: 180, [`${DEC}/ot`]: 0, '2026-11-20/sun': 60 } }), slipOf(FEB, {}, {}, { late: { [`${DEC}/rdw`]: 300 } })]);
        assert.deepEqual(got, { rdw: { mins: 480, payslips: ['15 January', '12 February'] } });
    });
});

describe('the question it leaves for this payslip', () => {
    const figs = (/** @type {number} */ net) => /** @type {any} */ ({ money: { net, total: net * 1.5 }, hours: {} });
    const view = (/** @type {Record<string, any>} */ o = {}) => owedView({ owed: [owes()], late: {}, look: false, asked: { bank: null, total: null }, rough: false, none: figs(2000), all: figs(2100), room: 2, ...o });
    test('which of two figures is theirs: the bank’s, or pay before tax while the tax is rough', () => {
        assert.deepEqual(view().pick, { k: 'bank', all: 2100, none: 2000 });
        assert.deepEqual(view({ rough: true }).pick, { k: 'total', all: 3150, none: 3000 });
        assert.equal(view().look, null);
    });
    test('neither, a total already answered, or two figures too close to tell apart: the line is looked for instead', () => {
        for (const o of [{ look: true }, { asked: { bank: 'diff', total: null } }, { asked: { bank: null, total: 'same' } }, { all: figs(2004) }]) {
            const v = view(o); assert.deepEqual([v.pick, v.look?.id], [null, `${DEC}/rdw`], JSON.stringify(o));
        }
        assert.ok(view({ all: figs(2004.01) }).pick, 'twice the room, and a penny: only one of them can be near theirs');
    });
    test('a missing premium is asked for first: no figure can match without its £', () => {
        const v = view({ owed: [owes(), owes({ id: `${JAN}/hpp`, cat: 'hpp', mins: 1 })] });
        assert.deepEqual([v.pick, v.look?.cat], [null, 'hpp']);
    });
    test('answered: what is still owed, and what is here', () => {
        const some = view({ late: { [`${DEC}/rdw`]: 180 } });
        assert.deepEqual([some.undecided, some.pick, some.look, some.owing[0].left, some.righted[0].here], [[], null, null, 300, 180]);
        assert.deepEqual([view({ late: { [`${DEC}/rdw`]: 480 } }).owing, view({ late: { [`${DEC}/rdw`]: 0 } }).righted], [[], []]);
        const premium = owes({ id: `${JAN}/hpp`, cat: 'hpp', mins: 1 }), found = view({ owed: [premium], late: { [premium.id]: 24000 } });
        assert.deepEqual([found.owing, found.righted[0].here, view({ owed: [premium], late: { [premium.id]: 0 } }).owing[0].left], [[], 24000, 1], 'a premium found is not still owing; one that is not here is');
        assert.deepEqual(view({ owed: null }), { undecided: [], owing: [], righted: [], pick: null, look: null }, 'not known: nothing is asked');
    });
});

describe('the words', () => {
    const owed = (/** @type {any} */ o = {}) => /** @type {any} */ ({ owed: { undecided: [], owing: [], righted: [], pick: null, look: null, ...o }, step: 'done', halfway: false, disputes: [], settled: [], rows: [] });
    const facts = (/** @type {any} */ o = {}) => /** @type {any} */ ({ kind: 'hours', looked: 214.86, premium: null, since: {}, owedWeeks: () => null, mine: { money: { net: 2100 } }, own: { money: { net: 2000 } }, ...o });
    test('the folded card, for one kind of work, two, and a premium', () => {
        const line = (/** @type {any[]} */ ...xs) => lookLine(xs.map(owes)).replaceAll('\u00a0', ' ');
        assert.equal(line({}), 'Got this payslip? See if it has the Rest Day Working missing from 18 December');
        assert.equal(line({ cat: 'hpp', mins: 1, payslip: '15 January' }), 'Got this payslip? See if it has the Holiday Pay Premium missing from 15 January');
        assert.equal(line({}, { cat: 'ot' }), 'Got this payslip? See if it puts your 18 December one right');
        assert.equal(line({ mins: -60 }), 'Got this payslip? See if it puts your 18 December one right');
        assert.equal(line({}, { payslip: '15 January' }), 'Got this payslip? See if it puts your 18 December and 15 January ones right');
    });
    // Owner, 28 Dec 2026: “some people might have forgotten by the following month”.
    test('where it is remembered from: the payslip, that they checked it, the day it was worked, and what was there of it', () => {
        const weeks = () => [{ week: new Date(2026, 11, 5, 12), days: [new Date(2026, 11, 3, 12)], mins: 480 }, { week: new Date(2026, 11, 12, 12), days: [new Date(2026, 11, 9, 12)], mins: 480 }];
        const says = (/** @type {any[]} */ xs, f = {}) => text(owedHtml(owed({ undecided: xs.map(owes), pick: { k: 'bank', all: 2, none: 1 } }), facts(f), false));
        assert.match(says([{ own: 960, mins: 960 }], { owedWeeks: weeks }), /When you checked your 18 December payslip, it was short of: Rest Day Working 16h You worked it on Thu 3 Dec and Wed 9 Dec\. Which/);
        assert.match(says([{ own: 960, shown: 480 }], { owedWeeks: weeks }), /Rest Day Working 8h It showed 8h, and you worked 16h \(Thu 3 Dec and Wed 9 Dec\)\. Which/);
        assert.match(says([{ own: 960, shown: 480 }]), /It showed 8h, and you worked 16h\. Which/, 'no calendar to say when');
        assert.match(says([{ own: 0, shown: 480, mins: -480 }]), /It showed 8h, and you worked none\. Which/);
        assert.doesNotMatch(says([{}], { owedWeeks: weeks }), /You worked it/, 'the calendar has other hours: it does not argue');
        assert.match(says([{ own: 960, mins: 960 }, { cat: 'ot', mins: 60 }], { owedWeeks: (/** @type {any} */ o) => (o.cat === 'rdw' ? weeks() : null) }), /Overtime 1h Rest Day Working: Thu 3 Dec and Wed 9 Dec\. Which/);
        // Some of it came on a payslip since: what is left is never called what that payslip was short of.
        assert.match(says([{ own: 960, mins: 300 }], { owedWeeks: weeks }), /put right\? Still missing from your 18 December payslip: Rest Day Working 5h You worked 16h \(Thu 3 Dec and Wed 9 Dec\)\. 11h has been put right since\. Which/);
        assert.match(says([{ own: 0, shown: 480, mins: -60 }]), /Still to be taken back from your 18 December payslip: Rest Day Working 1h It showed 8h, and you worked none\. 7h has been put right since\. Which/);
        assert.match(says([{ own: 480, shown: 120, mins: 420 }]), /it was short of: .*It showed 2h, and you worked 8h\. Which/, 'more than it was short of is not “put right since”');
        const looked = (/** @type {boolean} */ after) => text(owedHtml(owed({ look: owes({ own: 960, mins: 960 }), undecided: [] }), facts({ owedWeeks: weeks }), after));
        assert.match(looked(false), /^When you checked your 18 December payslip, it was short of Rest Day Working\. You worked it on Thu 3 Dec and Wed 9 Dec\. Look for the missing hours on this one\./);
        assert.match(looked(true), /^Then look for the missing hours/, 'said already, in the question before');
    });
    test('the pick: what was wrong with which payslip, and where each of theirs prints the figure', () => {
        const pick = { k: 'bank', all: 2100, none: 2000 }, ask = (/** @type {any[]} */ undecided, f = {}, k = 'bank') => text(owedHtml(owed({ undecided, pick: { ...pick, k } }), facts(f), false));
        assert.equal(ask([owes()]), 'First, was this put right? When you checked your 18 December payslip, it was short of: Rest Day Working 8h Which of these is Credited to Bank on this one? It’s at the bottom, in the middle. £2,100.00 Put right £2,000.00 Not yet Up to £2 out is normal rounding.');
        assert.match(ask([owes(), owes({ cat: 'ot', own: 150, mins: 150 })]), /Rest Day Working 8h Overtime 2h 30m .*All put right/);
        assert.match(ask([owes(), owes({ cat: 'ot', own: 150, mins: 150, payslip: '15 January' })]), /When you checked your 18 December and 15 January payslips, they were short of: Rest Day Working 8h, 18 December Overtime 2h 30m, 15 January/);
        assert.match(ask([owes({ mins: -480 })]), /payslip, it paid too much of: Rest Day Working 8h /);
        assert.match(ask([owes(), owes({ cat: 'sun', mins: -60 })]), /had different hours for: Rest Day Working 8h short Sunday Working 1h too many/);
        assert.match(ask([owes()], { premium: { estimate: 0, actual: 5 } }), /^Was this put right/, 'after January’s own premium question it is not the first');
        assert.match(ask([owes()], { kind: '' }), /Which of these is Credited to Bank on this one\? It could be called NET PAY, at the bottom\. /);
        // Each name its own place. "It could be called Payments, bottom left" gave one place for two names, and bottom left on the payslip with an Hours column is the Year to Date box.
        assert.match(ask([owes()], { kind: '' }, 'total'), /Which of these is Pay And Allowance Totals on this one\? It’s in the middle of the page, or it’s called Payments, bottom left\. /);
        assert.match(ask([owes()], { kind: 'plain' }, 'total'), /Which of these is Payments on this one\? It’s at the bottom, on the left\. /);
        assert.match(ask([owes()], {}, 'total'), /A few pence out is normal rounding/);
    });
    test('the line to look for: its hours, whose they are, and its own £', () => {
        const look = (/** @type {any} */ o, looked = true, f = {}) => text(owedHtml(owed({ look: owes(o), undecided: [owes(o)] }), facts(f), looked));
        assert.equal(look({}), 'Then look for the missing hours on this one. They could have a line of their own, or be added to another. RDW 1.25 8h from 18 December £214.86 It’s there It’s not there');
        assert.match(look({ mins: -480 }, false, { looked: -214.86 }), /^When you checked your 18 December payslip, it paid too much of Rest Day Working\. Look for the hours taken back on this one\. They could have a line of their own, as a minus, or be taken off another\./);
        assert.match(look({ cat: 'hpp', payslip: '15 January', mins: 1 }), /First, your Holiday Pay Premium It wasn’t on your 15 January payslip when you checked it\. If it’s on this one, what does it say\?/);
    });
    test('its links: one thing can be said to have been right after all, and several at once cannot', () => {
        const links = (/** @type {any} */ o, begun = false) => owedLinks(owed(o), begun).map(l => text(/** @type {string} */ (l)));
        const pick = { k: 'bank', all: 1, none: 2 };
        assert.deepEqual(links({ undecided: [owes()], pick }), ['Neither', 'It wasn’t short after all']);
        assert.deepEqual(links({ undecided: [owes(), owes()], pick }), ['Neither']);
        assert.deepEqual(links({ undecided: [owes(), owes()], look: owes({ mins: -5 }) }, true), ['Start again', 'It was right after all']);
        assert.deepEqual(links({ look: owes({ cat: 'hpp', mins: 1 }) }), ['It was on that one']);
    });
    test('what is here, all of it or some, and why this payslip pays more than the page', () => {
        const right = (/** @type {any} */ o) => text(rightedWords(owed({ righted: [owes(o)] })).join(' '));
        assert.equal(right({ here: 480 }), 'The 8h of Rest Day Working missing from your 18 December payslip is on this one.');
        assert.equal(right({ here: 180 }), '3h of the 8h of Rest Day Working missing from your 18 December payslip is on this one.');
        assert.equal(right({ here: -480, mins: -480 }), 'The extra 8h of Rest Day Working from your 18 December payslip has been taken back on this one.');
        assert.equal(right({ here: 24000, cat: 'hpp', mins: 1 }), 'The Holiday Pay Premium missing from your 18 December payslip is on this one: £240.00.');
        assert.equal(text(whyMore(facts())), 'It pays £100.00 more than this page’s estimate, which counts only this payslip’s own pay.');
        assert.match(whyMore(facts({ mine: { money: { net: 1900 } } })), /£100\.00 less than/);
        assert.equal(whyMore(facts({ mine: { money: { net: 2000 } } })), '');
    });
    test('what is still owed, and the payslip nobody has looked on', () => {
        const still = (/** @type {any} */ o, named = false, rest = false, v = {}) => text(owingHtml({ ...owed({ owing: [owes({ left: 480, ...o })] }), ...v }, named, rest));
        assert.equal(still({}, false, true), 'The 8h missing from your 18 December payslip isn’t on this one either. The rest of it matches.');
        assert.equal(still({ left: 300 }, true), '5h of Rest Day Working is still missing from your 18 December payslip.');
        assert.equal(still({ left: -480, mins: -480 }), 'The extra 8h from your 18 December payslip hasn’t been taken back on this one.');
        assert.equal(still({ left: -60, mins: -480 }), '1h is still to be taken back from your 18 December payslip.');
        assert.equal(still({ cat: 'hpp', left: 1, mins: 1, payslip: '15 January' }), 'The Holiday Pay Premium missing from your 15 January payslip isn’t on this one either.');
        assert.match(still({}, false, true, { step: 'tax', halfway: true }), /The rest of your pay before tax matches\.$/);
        assert.doesNotMatch(still({}, false, true, { disputes: [{}] }), /matches/, 'never where something else on it is asked about');
        assert.match(still({ unseen: { num: 60, payslip: '15 January' } }), /It could be on your 15 January payslip, which hasn’t been checked here\. Look there before you ask\. Open that payslip$/);
        assert.equal(owingHtml(owed(), false), '');
    });
    test('the note: each payslip’s own hours, what is left of them, and never a £', () => {
        const note = (/** @type {any[]} */ xs, f = {}) => owingNotes(owed({ owing: xs }), facts(f)).join('; ').replace(/\u00a0/g, ' ');
        const weeks = () => [{ week: new Date(2026, 10, 29), days: [new Date(2026, 11, 3, 12)], mins: 480 }];
        assert.equal(note([owes({ left: 480 })], { owedWeeks: weeks }), 'it doesn’t put my 18 December one right. That one shows nothing for RDW 1.25, and I worked 8h of Rest Day Working (Thu 3 Dec)');
        // Part of it has come: the note says so. "Shows nothing … I worked 8h, so 5h is still missing" did not add up for the clerk reading it.
        assert.match(note([owes({ left: 300 })]), /shows nothing for RDW 1\.25, and I worked 8h of Rest Day Working: 3h has been paid since, so 5h is still missing$/);
        assert.match(note([owes({ left: 180, shown: 180, mins: 300 })]), /shows 3\.00 hours for RDW 1\.25, and I worked 8h of Rest Day Working: 2h has been paid since, so 3h is still missing$/);
        assert.match(note([owes({ left: -60, mins: -60, shown: 540, kind: 'plain' })]), /pays me for 9h of .*, and I worked 8h of Rest Day Working$/);
        assert.match(note([owes({ left: -30, mins: -60, shown: 540 })]), /shows 9\.00 hours for RDW 1\.25, and I worked 8h of Rest Day Working: 0h 30m has been taken back since, so 0h 30m is still to be taken back$/);
        assert.match(note([owes({ left: 300 }), owes({ cat: 'ot', left: 60, mins: 60, own: 60 })]), /so 5h is still missing; it shows nothing for Overtime 1\.25, and I worked 1h of Overtime$/, 'and the next line of that payslip still follows it');
        assert.equal(note([owes({ cat: 'hpp', left: 1, mins: 1, payslip: '15 January' })]), 'it doesn’t put my 15 January one right. That one has no Holiday Pay Premium');
        assert.equal(owingNotes(owed({ owing: [owes({ left: 480 }), owes({ cat: 'ot', left: 60, mins: 60, own: 60 }), owes({ payslip: '15 January', left: 480 })] }), facts()).length, 2, 'one sentence a payslip');
        assert.doesNotMatch(note([owes({ left: 480 })]), /£/);
        // The calendar's days only where they come to the hours claimed.
        assert.doesNotMatch(note([owes({ left: 480, own: 540, mins: 540 })], { owedWeeks: weeks }), /Thu/);
        assert.match(claimWords({ line: 'RDW 1.25', name: 'Rest Day Working', theirs: 480, mine: 0, plain: false, weeks: [] }), /and I worked no Rest Day Working$/);
    });
    test('the old payslip’s own end, once a later one has put it right', () => {
        const v = { ...owed(), settled: ['rdw'] }, since = { rdw: { mins: 480, payslips: ['15 January'] } };
        assert.equal(text(settledHtml(v, facts({ since }))), '✓ It’s been put right The missing 8h of Rest Day Working is on your 15 January payslip.');
        assert.equal(settledLine(v, since), '✓ Put right on your 15 January payslip');
        assert.equal(settledLine(v, { rdw: { mins: 480, payslips: ['15 January', '12 February'] } }), '✓ It’s been put right');
        const some = sinceWords({ ...owed(), settled: [] }, facts({ since: { rdw: { mins: 180, payslips: ['15 January', '12 February'] }, hpp: { mins: 24000, payslips: ['12 February'] } } })).map(text);
        assert.deepEqual(some, ['3h of the missing Rest Day Working is on your 15 January and 12 February payslips.'], 'some of it; a premium only once it is settled');
        assert.match(text(sinceWords({ ...owed(), settled: ['sun'] }, facts({ since: { sun: { mins: -60, payslips: ['15 January'] } } }))[0]), /^The extra 1h of Sunday Working was taken back on your 15 January payslip/);
    });
});

describe('the stored payslips', () => {
    const p = (/** @type {number} */ num) => /** @type {any} */ (getPeriods().find((/** @type {any} */ x) => x.num === num));
    const save = (/** @type {number} */ num, /** @type {object|string} */ o) => _ls.set(periodKey(num), typeof o === 'string' ? o : JSON.stringify(o));
    const TY = (/** @type {string} */ label) => /** @type {any} */ (TAX_YEARS.find((/** @type {any} */ t) => t.label === label));
    /** 20 February 2027, all three payslips in hand, unless a test says when. */
    const owedBefore = (/** @type {any} */ x) => otherPayslips(x).owed, putRightSince = (/** @type {any} */ x) => otherPayslips(x).since;
    beforeEach(() => { mock.timers.reset(); mock.timers.enable({ apis: ['Date'], now: new Date(2027, 1, 20, 9) }); _ls.clear(); _failRead.clear(); _failWrite.clear(); _ls.set(SK.grade, 'cea'); });
    after(() => mock.timers.reset());

    test('December’s missing hours are owed to January, by its payday and its name', () => {
        save(59, { rdwH: 8, rdwM: 0, askAbout: 'hours rdw:0' });
        assert.equal(payslipName(p(59)), '18 December');
        assert.deepEqual(owedBefore(p(60)), [owes()]);
        assert.deepEqual(owedBefore(p(59)), [], 'a payslip is owed nothing by itself');
        assert.equal(owedBefore(p(61))?.[0].unseen?.num, 60, 'January was never opened');
    });
    test('paid at another grade’s rate: said on the next payslip’s page while this page has another, and never owed as hours', () => {
        mock.timers.setTime(new Date(2027, 0, 16, 9).getTime());
        save(60, { actualNet: 2000, askAbout: 'hours rate:22600' });      // a CEA's page
        assert.deepEqual([lastToCheck(p(61))?.ask, owedBefore(p(61))], [['rate'], []]);
        save(60, { actualNet: 2000, askAbout: 'hours rate:21486' });
        assert.equal(lastToCheck(p(61)), null, 'the rate this page has: nothing to say');
    });
    test('nobody is sent to look on a payslip this page has no rates for', () => {
        const acting = /** @type {any} */ ({ name: 'A. Sample', currentWeek: 9, rosterType: 'ces', role: 'CES', hidden: true, roleHistory: [{ role: 'CES', until: new Date(2026, 11, 12) }, { role: 'Management', until: new Date(2027, 0, 9) }] });
        teamMembers.push(acting); who.signInAs(acting.name);
        try {
            save(59, { rdwH: 8, askAbout: 'hours rdw:0' });
            assert.deepEqual(owedBefore(p(61))?.map((/** @type {any} */ o) => [o.cat, o.unseen]), [['rdw', null]]);
        } finally { teamMembers.splice(teamMembers.indexOf(acting), 1); who.signOut(); }
    });
    test('January’s answer is read back on both sides of it', () => {
        save(59, { rdwH: 8, askAbout: 'hours rdw:0' }); save(60, { askAbout: `hours ${DEC}/rdw:480`, matched: 'bank:2000.00' });
        assert.deepEqual(owedBefore(p(61)), []);
        assert.deepEqual(putRightSince(p(59)), { rdw: { mins: 480, payslips: ['15 January'] } });
        assert.deepEqual(putRightSince(p(60)), {});
        save(60, { askAbout: `hours ${DEC}/rdw:0` }); save(61, { askAbout: `hours ${DEC}/rdw:480` });
        assert.deepEqual(owedBefore(p(60)), [], 'February has them: January has nothing left to ask');
    });
    // The premium comes once a year: a year on, January asks about its own.
    test('remembered for a year of payslips, and no further', () => {
        const was = p(60).num - 12;
        save(was, { rdwH: 8, askAbout: 'hours rdw:0' }); assert.equal(owedBefore(p(60))?.length, 1);
        _ls.clear(); _ls.set(SK.grade, 'cea'); save(was - 1, { rdwH: 8, askAbout: 'hours rdw:0' }); assert.deepEqual(owedBefore(p(60)), []);
    });
    test('storage that refuses is “not known”, never “nothing owed”', () => {
        save(59, { rdwH: 8, askAbout: 'hours rdw:0' }); _failRead.add(periodKey(59));
        assert.equal(owedBefore(p(60)), null);
        assert.deepEqual(putRightSince(p(57)), {}, 'and says nothing of a later one it could not read');
    });
    test('January’s premium, said not to be on it, is owed until a figure is on record', () => {
        _ls.set(hppEstKey(TY('2025/26')), '250.00');   // what the page worked out for it
        save(60, { askAbout: 'hours hpp:0' });
        assert.deepEqual(owedBefore(p(61))?.map(o => o.id), [`${JAN}/hpp`]);
        _ls.set(hppActualKey(TY('2025/26')), '240.00');
        assert.deepEqual(owedBefore(p(61)), []);
        _ls.delete(hppActualKey(TY('2025/26'))); _failRead.add(hppActualKey(TY('2025/26')));
        assert.equal(owedBefore(p(61)), null, 'and a figure it cannot read is not “none”');
    });
    // OWNER, 29 DEC 2026: a line taken as the payslip's ("Use £…") is one to ask about. Matched, with only that against it, the next payslip's page said nothing.
    test('a line taken as the payslip’s is said on the next payslip’s page, while the adjustment box still holds what it held then', () => {
        mock.timers.setTime(new Date(2027, 0, 16, 9).getTime());
        const taken = 'hours basic:-24636 other:-24636';
        save(60, { actualNet: 2000, otherAdj: -246.36, askAbout: taken });
        assert.deepEqual(lastToCheck(p(61)), { num: 60, day: '15 Jan', ask: ['basic'], owed: [] });
        save(60, { actualNet: 2000, rdwH: 8, otherAdj: -246.36, askAbout: 'hours rdw:0 basic:-24636 london:1250 other:-23386' });
        assert.deepEqual(lastToCheck(p(61))?.ask, ['rdw'], 'the box holds another figure than the words say: nothing in it is known to be a line’s, and the hours are still asked about');
        save(60, { actualNet: 2000, rdwH: 8, otherAdj: -233.86, askAbout: 'hours rdw:0 basic:-24636 london:1250 other:-23386' });
        assert.deepEqual(lastToCheck(p(61))?.ask, ['rdw', 'basic', 'london'], 'beside hours kept against it, and in the payslip’s order');
        for (const [why, o] of /** @type {[string, object][]} */ ([['the box changed by hand since', { otherAdj: -100, askAbout: taken }], ['the box emptied', { askAbout: taken }],
            ['pence are rounding', { otherAdj: -0.05, askAbout: 'hours basic:-5 other:-5' }], ['a line with no figure for the box', { otherAdj: -246.36, askAbout: 'hours basic:-24636' }]])) {
            save(60, { actualNet: 2000, ...o });
            assert.equal(lastToCheck(p(61)), null, why);
        }
        save(60, { otherAdj: -246.36, askAbout: taken });
        assert.deepEqual(lastToCheck(p(61))?.ask, ['basic'], 'and with nothing matched yet it is still said');
        assert.deepEqual(owedBefore(p(61)), [], 'never owed as hours: a £ line is not looked for on a later payslip');
    });
    test('the week after payday the next payslip’s page says what to look for on it, and what to ask about once looked', () => {
        mock.timers.setTime(new Date(2027, 0, 16, 9).getTime());   // the day after 15 January paid: its page is in hand, February's is today's
        save(59, { rdwH: 8, askAbout: 'hours rdw:0' });
        const { owed: due, ...rest } = /** @type {any} */ (lastToCheck(p(61)));
        assert.deepEqual([rest, due.map((/** @type {any} */ o) => [o.cat, o.mins, o.payslip])], [{ num: 60, day: '15 Jan', ask: [] }, [['rdw', 480, '18 December']]]);
        save(60, { actualNet: 2000, askAbout: `hours ${DEC}/rdw:0` });
        assert.deepEqual(lastToCheck(p(61)), { num: 60, day: '15 Jan', ask: ['rdw'], owed: [] }, 'not on it either: still to be asked about');
        save(60, { actualNet: 2000, askAbout: `hours ${DEC}/rdw:180` });
        assert.deepEqual(lastToCheck(p(61))?.ask, ['rdw'], 'and so is a part of it');
        save(60, { actualNet: 2000, askAbout: `hours ${DEC}/rdw:480` });
        assert.equal(lastToCheck(p(61)), null, 'all of it there, and matched: nothing to say');
        assert.equal(lastToCheck(p(60)), null, 'on its own page the card is the check itself');
    });
    // THE AUDIT, 29 DEC 2026: with the earlier payslip's hours left out of this sum nothing failed, and the next page said to ask about a line that was right.
    test('…and a line is weighed WITH the earlier payslip’s hours that are on it: 14h printed for 6h of its own and 8h from before is right; 6h printed is 8h short', () => {
        mock.timers.setTime(new Date(2027, 0, 16, 9).getTime());
        save(59, { rdwH: 8, askAbout: 'hours rdw:0' });
        save(60, { rdwH: 6, actualNet: 2000, askAbout: `hours rdw:840 ${DEC}/rdw:480` });
        assert.equal(lastToCheck(p(61)), null, 'the line is the two together, as printed: nothing to ask about');
        save(60, { rdwH: 6, actualNet: 2000, askAbout: `hours rdw:360 ${DEC}/rdw:480` });
        assert.deepEqual(lastToCheck(p(61))?.ask, ['rdw'], 'its own 6h alone, with the earlier 8h said to be on it');
        save(60, { rdwH: 6, actualNet: 2000, askAbout: `hours ${DEC}/rdw:480` });
        assert.equal(lastToCheck(p(61)), null, 'CONTROL: no figure kept against the line, nothing to ask');
    });

    // Owner, 28 Dec 2026: it comes on the Wednesday, and by then the Friday's money can't be changed.
    test('a mistake is put right on the first payslip not yet in hand, never on one whose Friday is still to come', () => {
        for (const [day, name] of /** @type {[Date, string]} */ (/** @type {any} */ ([[new Date(2026, 11, 28), '15 January'], [new Date(2027, 0, 13), '12 February'], [new Date(2027, 0, 20), '12 February'], [new Date(2027, 1, 10), '12 March']])))
            assert.equal(payslipName(/** @type {any} */ (putRightOn(day))), name, day.toDateString());
    });
    test('…and it is named only where that payslip will ask: not on one more than a year old', () => {
        const on = (/** @type {number} */ num) => nextToAsk(/** @type {any} */ (getPeriods().find(p => p.num === num)));
        assert.deepEqual([on(61), on(50), on(49)], ['12 March', '12 March', '']);
    });

    describe('“It wasn’t short after all”: that payslip is put right, and nothing else on it moves', () => {
        const was = { satH: 6, rdwH: 8, rdwM: 0, otH: 5, otM: 0, otherAdj: -12.5, askAbout: 'hours rdw:210 ot:0' };
        const now = () => JSON.parse(_ls.get(periodKey(59)) ?? '');
        test('its hours become what it printed; what else it is asked about stands', () => {
            save(59, was);
            const back = agreeWithPayslip(59, 'rdw');
            assert.deepEqual(now(), { ...was, rdwH: 3, rdwM: 30, rdwNone: false, askAbout: 'hours ot:0' });
            back?.(); assert.deepEqual(now(), was);
        });
        test('a line taken as the payslip’s on it stands too, with what the adjustment box held', () => {
            save(59, { ...was, askAbout: 'hours rdw:210 basic:-1250 other:-1250' });
            agreeWithPayslip(59, 'rdw');
            assert.equal(now().askAbout, 'hours basic:-1250 other:-1250');
        });
        test('and never as a change made since is lost', () => {
            save(59, was); const back = agreeWithPayslip(59, 'rdw');
            save(59, { ...was, rdwH: 9 }); back?.();
            assert.equal(now().rdwH, 9);
        });
        // All noughts alone is "Not entered yet": one tap took a payslip's whole pay out of "This tax year so far", and the year's fill then put the hours back.
        test('its last hours taken off, it is still entered, with none; the way back is exact, and other entries need no tick', () => {
            const only = { rdwH: 8, rdwM: 0, askAbout: 'hours rdw:0' };
            save(59, only);
            const back = agreeWithPayslip(59, 'rdw');
            assert.deepEqual(now(), { rdwH: 0, rdwM: 0, rdwNone: true, askAbout: null, noSpecialHours: true }, 'a 0 they gave, which the calendar leaves');
            assert.equal(isDataEmpty(now()), false, 'the year so far counts it');
            back?.(); assert.deepEqual(now(), only);
            save(59, { ...only, otherAdj: 5 }); agreeWithPayslip(59, 'rdw');
            assert.equal('noSpecialHours' in now(), false);
        });
        test('hours of another payslip’s printed on it are not its own', () => {
            save(59, { rdwH: 8, askAbout: 'hours rdw:480 2026-11-20/rdw:240' }); agreeWithPayslip(59, 'rdw');
            assert.deepEqual([now().rdwH, now().askAbout], [4, 'hours 2026-11-20/rdw:240']);
        });
        test('nothing kept is nothing said: a device that refuses, or a payslip with no such dispute', () => {
            save(59, was); _failWrite.add(periodKey(59));
            assert.equal(agreeWithPayslip(59, 'rdw'), null); assert.deepEqual(now(), was);
            _failWrite.clear();
            assert.equal(agreeWithPayslip(59, 'sun'), null); assert.equal(agreeWithPayslip(58, 'rdw'), null);
            save(59, '{broken'); assert.equal(agreeWithPayslip(59, 'rdw'), null); assert.equal(_ls.get(periodKey(59)), '{broken');
        });
    });
});
