// @ts-check
// @lane unit
/**
 * paycalc-check-card.test.mjs — the payslip check on the page (paycalc-check-card.js), against the page's own markup.
 * Run: node scripts/run-tests.mjs test/paycalc-check-card.test.mjs
 *
 * What a browser cannot be made to do on cue: a pass landing in the middle of a tap or a half-typed figure, and the
 * calendar's days arriving late. The taps and what they write are e2e/paycalc-check.spec.js's. Figures invented.
 */
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { domFrom, installDom } from './fake-dom.mjs';
import { createPayslipCheck } from '../paycalc-check-card.js';
import { giveRow } from '../paycalc-row-owner.js';
import { readTaxCode } from '../paycalc-calc.js';

const BODY = /<body[^>]*>([\s\S]*)<\/body>/.exec(readFileSync(new URL('../paycalc.html', import.meta.url), 'utf8'))?.[1] ?? '';
const HOURS = { basic: 132, sat: 8, bh: 0, bhOt: 0, box: 0, ot: 6.5, rdw: 8, sun: 0 };
const MONEY = { basic: 2836.68, sat: 214.9, bh: 0, bhOt: 0, box: 0, london: 286.1, ot: 174.61, rdw: 214.9, sun: 0, bp: 0, hpp: 0, other: 0, pension: -151.86, total: 3575.33, tax: 521.4, ni: 209.8, sl: 0, net: 2844.13 };
const RDW = { date: new Date(2026, 11, 3, 12), type: 'rdw', mins: 480, guessed: false };

/** @type {Document} */ let doc;
/** @type {any} */ let win;
/** @type {() => void} */ let restore;
/** @type {ReturnType<typeof createPayslipCheck>} */ let card;
/** @type {number[]} */ let went;
/** What "Any other payslip adjustment" holds. */ let other = 0;
/** Each save of the check's own fields ALONE (the page's `persistSetting`), as the card asked for it: the fields, in order. Recorded, or a test could not tell it from the page's whole-form save. @type {string[][]} */ let narrow;
/** The whole-form saves: an `input` on one of the check's hidden boxes is the page's `autosave`. @type {string[]} */ let whole;
const OWN_BOXES = ['actualNetInput', 'actualGrossInput', 'actualPensionInput', 'actualTaxInput', 'actualNiInput', 'askAboutInput', 'matchedInput'];
/** The last pass, as it was asked for: a save prices the page again, and paints it with the same. @type {Record<string, any>} */ let last = {};
/** @param {Record<string, any>} [o] */
const pass = (o = {}) => { last = o; card.paint(/** @type {any} */ ({ key: '2026-12-18', inHand: true, day: '18 Dec', due: true, last: null, payslip: '18 December', next: '15 January', hasBh: false, hasBox: false, premium: null, hasBp: false, rough: false, code: '1257L', recognised: true,
    ytd: { copy: '', from: '', next: false }, lumps: [], days: null, owed: [], since: {}, daysOf: () => null, figuresOn: () => ({ money: MONEY, hours: HOURS }), ...o })); };
const el = (/** @type {string} */ sel) => /** @type {any} */ (doc.querySelector(`#payCheck ${sel}`));
const press = (/** @type {string} */ sel) => { const b = el(sel); assert.ok(b, `${sel} is on the page`); b.dispatchEvent(new win.Event('click', { bubbles: true })); };
const type = (/** @type {string} */ text) => { const box = el('#payCheckIn'); box.value = text; box.dispatchEvent(new win.Event('input', { bubbles: true })); return box; };

beforeEach(() => {
    const d = domFrom(BODY); doc = d.document; win = d.window; restore = installDom(d.document, d.window);
    /** @type {any} */ (globalThis).matchMedia = () => ({ matches: false });
    /** @type {any} */ (globalThis).getComputedStyle = () => ({ scrollMarginTop: '' });
    Object.assign(win.HTMLElement.prototype, { scrollIntoView() {}, getClientRects: () => [{}], getBoundingClientRect: () => ({ top: 0, bottom: 0 }) });   // linkedom lays nothing out
    /** @type {any} */ (globalThis).window = win;
    went = [];
    other = 0; last = {};
    narrow = []; whole = [];
    for (const id of OWN_BOXES) /** @type {any} */ (doc.getElementById(id)).addEventListener('input', () => { whole.push(id); });
    card = createPayslipCheck({ setOther: v => { other = v; live(); }, goTo: num => { went.push(num); pass(); }, agree: () => null, keepOnly: fields => { narrow.push(fields); pass(last); } });
});
afterEach(() => { delete (/** @type {any} */ (globalThis)).window; restore(); });

/** A pass priced on the page's own boxes: £10 an hour for rest days and overtime, half of everything reaching the bank. */
const live = () => pass({ figuresOn: (/** @type {Record<string, number>} */ slip) => {
    const at = (/** @type {string} */ k) => (k in slip ? slip[k] / 60 : +(/** @type {any} */ (doc.getElementById(`${k}H`)).value || 0) + +(/** @type {any} */ (doc.getElementById(`${k}M`)).value || 0) / 60);
    const hours = { ...HOURS, ot: at('ot'), rdw: at('rdw') }, code = /** @type {any} */ (doc.getElementById('taxCode')).value === '1257L' ? 0 : 30;
    const money = { ...MONEY, ot: hours.ot * 10, rdw: hours.rdw * 10, other };
    const total = 3000 + money.ot + money.rdw + other;
    return { money: { ...money, total, net: total / 2 - code }, hours };
} });
/** The page, holding 8h of rest days and 2h of overtime, and re-priced by every box typed in. */
const openPage = () => {
    for (const [id, v] of [['rdwH', '8'], ['otH', '2'], ['taxCode', '1257L']]) /** @type {any} */ (doc.getElementById(id)).value = v;
    doc.addEventListener('input', e => { if (!/** @type {any} */ (e.target).closest('#payCheck')) live(); });
    live();
};
const onPage = (/** @type {string} */ id, /** @type {string} */ v) => { const box = /** @type {any} */ (doc.getElementById(id)); box.value = v; box.dispatchEvent(new win.Event('input', { bubbles: true })); };
const DIFF = '[data-say="diff"]', SAME = '[data-say="same"]', now = (/** @type {string} */ s) => `.pck-line--now ${s}`;
/** The payslip with an Hours column, wherever the card asks which theirs is. */
const hoursKind = () => { if (el('[data-do="plain"]') && el('[data-do="hours"]')) press('[data-do="hours"]'); };
/** From the bank to a pay line, the ones before it the same. @param {string} line */
const walkTo = line => { press(DIFF); hoursKind(); if (el(now(DIFF))?.dataset.k === 'total') press(DIFF);
    if (el(`[data-open="${line}"]`)) press(`[data-open="${line}"]`);
    for (let i = 0; i < 12 && el('.pck-line--now') && el('.pck-line--now').dataset.line !== line; i++) press(now(SAME)); };
const ending = () => el('.pck-tile').textContent.replace(/\s+/g, ' ');

/** To the rest day worked, said to differ. */
const toRdw = () => { press('[data-say="diff"]'); hoursKind(); press('[data-say="diff"]'); for (let i = 0; i < 4; i++) press('.pck-line--now [data-say="same"]'); press('.pck-line--now [data-say="diff"]'); };

/** What 18 December was said to be short of, as this payslip's pass is told. @param {Record<string, any>} [o] @returns {any} */
const owes = (o = {}) => ({ id: '2026-12-18/rdw', num: 59, payslip: '18 December', cat: 'rdw', mins: 480, own: 480, shown: 0, kind: 'hours', unseen: null, ...o });

/** The 15 January page, 8h of rest days and 2h of overtime of its own, £10 an hour, half of it reaching the bank, and what `slip` and `late` say on top. */
describe('an earlier payslip was short: this one is asked whether it was put right', () => {
    /** @type {any[]} */ let owed; /** @type {any} */ let more; let agreed = /** @type {any[]} */ ([]), stuck = false, changedSince = false, refuses = false;
    const jan = () => pass({ key: '2027-01-15', day: '15 Jan', payslip: '15 January', owed, ...more, figuresOn: (/** @type {Record<string, number>} */ slip, late = {}) => {
        const own = (/** @type {string} */ k) => +(/** @type {any} */ (doc.getElementById(`${k}H`)).value || 0) + +(/** @type {any} */ (doc.getElementById(`${k}M`)).value || 0) / 60;
        const at = (/** @type {string} */ k) => (k in slip ? slip[k] / 60 : own(k) + (/** @type {any} */ (late)[k] ?? 0) / 60);
        const hours = { ...HOURS, ot: at('ot'), rdw: at('rdw') }, hpp = (/** @type {any} */ (late).hpp ?? 0) / 100, total = 3000 + hours.ot * 10 + hours.rdw * 10 + hpp + other;
        return { money: { ...MONEY, ot: hours.ot * 10, rdw: hours.rdw * 10, hpp, other, total, net: total / 2 }, hours };
    } });
    const kept = () => /** @type {any} */ (doc.getElementById('askAboutInput')).value;
    beforeEach(() => {
        owed = [owes()]; more = {}; agreed = []; stuck = false; changedSince = false; refuses = false;
        card = createPayslipCheck({ setOther: v => { other = v; jan(); }, goTo: num => { went.push(num); }, keepOnly: fields => { narrow.push(fields); jan(); },
            // The way back as paycalc-check-saved.js gives it: asked to `look`, it only says whether it still would; `changedSince`, that payslip was written again and it will not;
            // `refuses`, that payslip is as it was left and the device will not write it back.
            agree: (num, cat) => { agreed.push([num, cat]); if (stuck) return null; owed = []; jan(); return (look = false) => { if (changedSince || (refuses && !look)) return false; if (!look) { owed = [owes()]; jan(); } return true; }; } });
        for (const [id, v] of [['rdwH', '8'], ['otH', '2'], ['taxCode', '1257L']]) /** @type {any} */ (doc.getElementById(id)).value = v;
        doc.addEventListener('input', e => { if (!/** @type {any} */ (e.target).closest('#payCheck')) jan(); });
        jan();
    });
    test('the answer’s heading is said, and taken back when they start again: a screen reader can still reach the line it was said in', async () => {
        const heard = async () => { await new Promise(r => setTimeout(r, 5)); return el('#payCheckSay').textContent; };
        press('[data-do="owed-all"]');
        assert.equal(await heard(), 'It’s been put right', 'premise: said, without its tick');
        press('[data-do="restart"]');
        assert.deepEqual([!!el('[data-do="owed-all"]'), await heard()], [true, ''], 'asked again, with nothing left saying it was put right');
    });
    test('the two figures are this payslip’s with the hours and without; each answers the whole check, and is kept as what it was', () => {
        assert.deepEqual(['owed-all', 'owed-none'].map(a => el(`[data-do="${a}"]`).firstChild.textContent), ['£1,590.00', '£1,550.00']);
        press('[data-do="owed-all"]');
        assert.match(ending(), /It’s been put right/); assert.equal(kept(), '2026-12-18/rdw:480');
        assert.equal(/** @type {any} */ (doc.getElementById('matchedInput')).value, 'bank:1590.00', 'matched on the figure they picked');
        press('[data-do="restart"]'); assert.equal(kept(), ''); assert.ok(el('[data-do="owed-all"]'), 'started again, it is asked again');
        press('[data-do="owed-none"]');
        assert.match(ending(), /^Ask Resources or your manager about Rest Day Working/); assert.equal(kept(), '2026-12-18/rdw:0');
        assert.equal(el('#payCheckHint').textContent, 'Ask Resources or your manager about Rest Day Working');
    });
    test('neither, then found: the figure it makes is one they turned down, so the check goes on to the lines, the late hours counted in theirs', () => {
        press('[data-do="neither"]');
        assert.match(el('.pck-line--now').textContent, /8h from 18 December/); assert.equal(el('.pck-line--now .pck-amt').textContent, '£80.00');
        press('[data-do="there"]'); press('[data-do="undo"]');
        assert.ok(el('[data-do="there"]'), 'the answer can be taken back'); assert.equal(kept().includes('2026-12-18'), false);
        press('[data-do="there"]'); hoursKind();
        assert.equal(el(now(DIFF)).dataset.k, 'total', 'never the bank’s figure they have just said is not theirs');
        walkTo('rdw'); assert.equal(el('.pck-line--now .pck-amt').textContent, '£160.00');
    });
    // An independent read of v31.77 (29 Dec 2026): the guard behind this could be taken out and no test failed. A line taken as the payslip's is out as well, so the rest does not match.
    test('hours still missing and a line taken as the payslip’s (“Use £…”): both are asked about, and “The rest of it matches” is not said', () => {
        press('[data-do="owed-none"]');
        assert.match(ending(), /^Ask Resources or your manager about Rest Day WorkingThe 8h missing from your 18 December payslip isn’t on this one either\. The rest of it matches\.Hello\./, 'CONTROL: with nothing else out, it is said');
        press('[data-do="restart"]');
        press('[data-do="neither"]'); press('[data-do="notthere"]'); hoursKind();
        walkTo('basic'); press(now(DIFF)); type('2590.32'); press('[data-do="move"]'); press(now(SAME));
        assert.match(ending(), /^Ask Resources or your manager about Basic Pay and Rest Day WorkingBasic Pay is £246\.36 less on your payslip than this page works out\. If you know why, you don’t need to ask about it\.The 8h of Rest Day Working missing from your 18 December payslip isn’t on this one either\.Hello\./);
        assert.doesNotMatch(ending(), /The rest of|matches/);
    });
    test('neither, then not there: the bank’s other figure was turned down too', () => {
        press('[data-do="neither"]'); press('[data-do="notthere"]'); hoursKind();
        assert.equal(el(now(DIFF)).dataset.k, 'total'); assert.match(kept(), /2026-12-18\/rdw:0/);
    });
    test('said not to be short after all: that payslip is put right, this check asks nothing of it, and Undo asks again', () => {
        press('[data-do="wasnt"]');
        assert.deepEqual(agreed, [[59, 'rdw']]); assert.equal(el('[data-do="owed-all"]'), null); assert.equal(el(now(DIFF)).dataset.k, 'bank');
        assert.match(el('#payCheckBody').textContent, /Rest Day Working on your 18 December payslip is now none, not 8h/);
        press('[data-do="undo"]'); assert.ok(el('[data-do="owed-all"]'));
    });
    test('…and where the device would not keep it, it says so, and asks still', () => {
        stuck = true; press('[data-do="wasnt"]');
        assert.ok(el('[data-do="owed-all"]')); assert.equal(el('[data-do="undo"]'), null, 'nothing changed, so nothing to undo'); assert.doesNotMatch(el('#payCheckBody').textContent, /is now none/);
    });
    // THE AUDIT, 29 DEC 2026: the screen said "Not saved" while a screen reader was left with the last thing spoken, "Rest Day Working on your 18 December payslip is now
    // none, not 8h." Told the opposite of what happened, about hours somebody is owed.
    test('…ALOUD too: what is heard is that it was not saved, never that the change was made', async () => {
        stuck = true; press('[data-do="wasnt"]');
        await new Promise(r => setTimeout(r, 5));
        assert.match(el('#payCheckBody').textContent, /⚠ Not saved — this device didn’t keep it\. Try again\./, 'premise: the screen says so');
        assert.equal(el('#payCheckSay').textContent, 'Not saved — this device didn’t keep it. Try again.', 'without its mark');
    });
    // THE AUDIT, 29 DEC 2026: Undo said "Undone" while 18 December stayed as the payslip printed it, because something had been saved there since.
    test('THAT PAYSLIP CHANGED SINCE: Undo would leave it as it is, so it is no longer offered, and its words go with it', () => {
        press('[data-do="wasnt"]');
        assert.ok(el('[data-do="undo"]'), 'premise: offered while it can still be put back');
        changedSince = true; jan();
        assert.equal(el('[data-do="undo"]'), null);
        assert.doesNotMatch(el('#payCheckBody').textContent, /is now none, not 8h/);
    });
    test('THE DEVICE WOULD NOT WRITE IT BACK: Undo says so, on screen and aloud, never “Undone”, and stays for another try', async () => {
        press('[data-do="wasnt"]');
        refuses = true; press('[data-do="undo"]'); await new Promise(r => setTimeout(r, 5));
        assert.match(el('#payCheckBody').textContent, /⚠ Not saved — this device didn’t keep it\. Try again\./);
        assert.equal(el('#payCheckSay').textContent, 'Not saved — this device didn’t keep it. Try again.');
        assert.equal(el('[data-do="owed-all"]'), null, 'and the question is not asked again over a payslip that was not put back');
        refuses = false; press('[data-do="undo"]'); await new Promise(r => setTimeout(r, 5));
        assert.ok(el('[data-do="owed-all"]'), 'the second try puts it back');
        assert.equal(el('#payCheckSay').textContent, 'Undone');
    });
    test('…and pressed before a pass has seen that payslip change, it goes as it would have gone: nothing is put back, and nothing says it was', async () => {
        press('[data-do="wasnt"]');
        changedSince = true;   // no pass yet: the button is still on the screen
        press('[data-do="undo"]'); await new Promise(r => setTimeout(r, 5));
        assert.equal(el('[data-do="undo"]'), null);
        assert.equal(el('#payCheckSay').textContent, '');
        assert.doesNotMatch(el('#payCheckBody').textContent, /Undone|Not saved|is now none/);
        assert.equal(el('[data-do="owed-all"]'), null);
    });
    // THE AUDIT, 29 DEC 2026: with the late hours typed into this page's own as well, they were counted twice, and no test noticed.
    test('“Payslip: …” on a line that has an earlier payslip’s hours: the page takes what is left once those are counted, or all of it where they cannot be there', () => {
        const rdw = () => /** @type {any} */ (doc.getElementById('rdwH')).value;
        press('[data-do="neither"]'); press('[data-do="there"]'); hoursKind(); walkTo('rdw'); press(now(DIFF));
        type('18'); press('[data-do="theirs"]');
        assert.match(el('#payCheckBody').textContent, /Rest Day Working is now 10h, not 8h\./, '18h less the 8h from 18 December: this payslip’s own');
        assert.deepEqual([rdw(), kept()], ['10', 'hours 2026-12-18/rdw:480'], 'and the late ones are still counted');
        press('[data-do="undo"]');
        assert.deepEqual([rdw(), kept()], ['8', 'hours 2026-12-18/rdw:480']);
        type('5'); press('[data-do="theirs"]');
        assert.deepEqual([rdw(), kept()], ['5', 'hours 2026-12-18/rdw:0'], 'fewer than this payslip’s own: none of the late ones can be on it, so they are still to ask about');
    });
    test('a line that has some of them: what is typed is shared between this payslip’s own and the late ones', () => {
        press('[data-do="neither"]'); press('[data-do="there"]'); hoursKind(); walkTo('rdw'); press(now(DIFF)); type('11');
        press('[data-do="some"]');
        assert.equal(kept(), 'hours 2026-12-18/rdw:180', '11h, 8 of them its own');
    });
    test('“It’s not there”, and then 3h of it is: counted as that payslip’s, never a mystery on this one', () => {
        press('[data-do="neither"]'); press('[data-do="notthere"]'); hoursKind(); walkTo('rdw'); press(now(DIFF)); type('11');
        assert.match(el('#payCheckWhich').textContent, /Is the extra 3h from your 18.December payslip\?/);
        press('[data-do="some"]');
        assert.equal(kept(), 'hours 2026-12-18/rdw:180'); assert.match(el('#payCheckBody').textContent, /Only 3h of the missing Rest Day Working is counted now/);
        walkTo('rdw'); press('[data-open="rdw"]');
    });
    test('…or all of it', () => {
        press('[data-do="neither"]'); press('[data-do="notthere"]'); hoursKind(); walkTo('rdw'); press(now(DIFF)); type('16'); press('[data-do="some"]');
        assert.equal(kept(), 'hours 2026-12-18/rdw:480'); assert.match(el('#payCheckBody').textContent, /All 8h of the missing Rest Day Working is counted now/);
    });
    test('a line short of this payslip’s own too: none of the late ones are there', () => {
        press('[data-do="neither"]'); press('[data-do="there"]'); hoursKind(); walkTo('rdw'); press(now(DIFF)); type('6');
        press('[data-do="mine"]');
        assert.equal(kept(), 'hours rdw:360 2026-12-18/rdw:0');
    });
    // THE AUDIT, 29 DEC 2026 — the four below. Each was reproduced on the real page first; each sentence here was wrong, or missing, before.
    test('ONE LINE SHORT ON ONE PAYSLIP AND OVER ON ANOTHER, and all of it is here: each is kept as its own, and nothing is left to ask about', () => {
        // 20 November 8h short, 18 December 4h over: 4h more than this payslip's own 8h puts both right. Shared out oldest first, the 4h went to November alone and December's
        // stayed "not there": the card said "All 4h … is counted now" and the end still said to ask.
        owed = [owes({ id: '2026-11-20/rdw', num: 58, payslip: '20 November' }), owes({ mins: -240, own: 480, shown: 720 })]; jan();
        press('[data-do="neither"]'); press('[data-do="notthere"]'); press('[data-do="notthere"]'); hoursKind(); walkTo('rdw'); press(now(DIFF)); type('12');
        assert.match(el('#payCheckWhich').textContent, /Is the extra 4h from your earlier payslips\? They were short of 4h\./);
        press('[data-do="some"]');
        assert.equal(kept(), 'hours 2026-11-20/rdw:480 2026-12-18/rdw:-240');
        assert.match(el('#payCheckBody').textContent, /All 4h of the missing Rest Day Working is counted now/);
        // …and a part of them is still shared out, oldest first: 2h of November's 8h, and none of December's.
        press('[data-do="undo"]'); type('10'); press('[data-do="some"]');
        assert.equal(kept(), 'hours 2026-11-20/rdw:120 2026-12-18/rdw:0');
    });
    test('A LINE PRINTED ONCE A WEEK, ADDED UP A MINUTE OUT, is read as this page’s hours: three weeks of 7.67 come to 23.01 for 23h, and “Which is right?” was asked of a payslip that was', () => {
        owed = []; onPage('rdwH', '23'); press(DIFF); hoursKind(); press(DIFF); walkTo('rdw'); press(now(DIFF));
        const said = () => el('#payCheckWhich').textContent.replace(/\s+/g, ' ');
        type('23.01');
        assert.match(said(), /^That’s only a minute out, which is rounding: each week’s line is rounded on its own\. If the money is only pence out, that’s rounding too\./);
        assert.deepEqual([...el('#payCheckWhich').querySelectorAll('button')].map(b => b.dataset.do), ['count', 'settings'], 'count it as the same; nothing offers to change the hours');
        type('22.99'); assert.match(said(), /^That’s only a minute out/, 'a minute under too');
        type('23'); assert.match(said(), /^That’s the same as this page\./, 'the very same is still said to be');
        type('23.02'); assert.match(said(), /^That’s only a minute out/, 'two hundredths of an hour is a minute too: six lines can be that far out');
        type('23.03'); assert.match(said(), /^Which is right\?.*Payslip: 23h 2m.*Mine: 23h/, 'two minutes is more than rounding makes, and is asked about');
        type('23.01'); press('[data-do="count"]');
        assert.equal(kept(), '', 'nothing to ask about is kept, and the page’s hours are as they were');
        assert.equal(/** @type {any} */ (doc.getElementById('rdwH')).value, '23');
    });
    test('…with an earlier payslip’s hours on the line it is the two together that a minute is read as, and never on a line the payslip prints once', () => {
        press('[data-do="neither"]'); press('[data-do="there"]'); hoursKind(); walkTo('rdw'); press(now(DIFF));
        const said = () => el('#payCheckWhich').textContent.replace(/\s+/g, ' ');
        type('16.01'); assert.match(said(), /^That’s only a minute out/, '8h of its own and 8h from 18 December');
        type('8.01'); assert.match(said(), /^That’s this payslip’s own hours, so the 8h from an earlier payslip isn’t in them\./, 'a minute from its own alone is its own');
        type('15.97'); assert.match(said(), /^That has only 7h 58m of the 8h from an earlier payslip\./, 'two minutes short is not rounding');
        // Saturdays are one line however many there were: its hundredths are the shift's own minutes.
        owed = []; onPage('satH', '8'); jan(); press('[data-do="restart"]'); press(DIFF); hoursKind(); press(DIFF); walkTo('sat'); press(now(DIFF));
        type('8.01'); assert.match(said(), /^Which is right\?.*Payslip: 8h 1m.*Mine: 8h/);
    });
    test('HOURS TAKEN BACK: a minus typed on that line is read — all of them, or some — and one this check cannot place is said not to read, once the box is left', async () => {
        // 18 December paid 4h too many; this payslip takes them back, and the line is asked with them counted: 8h of its own less 4h.
        owed = [owes({ mins: -240, own: 240, shown: 480 })]; onPage('rdwH', '0'); jan();
        press('[data-do="neither"]'); press('[data-do="there"]'); hoursKind(); walkTo('rdw');
        assert.match(el('.pck-line--now').textContent, /-4\.00 hours/, 'premise: the line stands below nothing');
        press(now(DIFF));
        const said = () => el('#payCheckWhich').textContent.replace(/\s+/g, ' ');
        for (const minus of ['-2', '−2', '- 2']) { type(minus); assert.match(said(), /^That has only 2h of the 4h from an earlier payslip\./, minus); }
        type('-4'); assert.match(said(), /^That’s the same as this page\./);
        type('-6'); assert.equal(said(), '', 'more than was extra: nothing to offer while it is typed, and nothing is guessed');
        el('#payCheckIn').dispatchEvent(new win.Event('change', { bubbles: true })); await new Promise(r => setTimeout(r, 5));
        assert.match(said(), /⚠ Type the hours as your payslip prints them/, '…and once the box is left it is said not to read');
        type('-2'); press('[data-do="some"]');
        assert.equal(kept(), 'hours 2026-12-18/rdw:-120');
        assert.match(el('#payCheckBody').textContent, /Only 2h of the extra Rest Day Working is counted now/);
    });
    test('…and hours ADDED to such a line are kept below nothing, read back, and said as hours worked: never “You worked none, and your payslip shows none”', () => {
        owed = [owes({ mins: -240, own: 240, shown: 480 })]; onPage('rdwH', '0'); jan();
        press('[data-do="owed-all"]');                                   // the figure with the 4h taken back is theirs
        press('[data-do="more"]'); press('[data-missing="rdw"]'); type('2.25'); press('[data-do="add-missing"]');
        assert.equal(kept(), 'rdw:-240 2026-12-18/rdw:-240', 'what the payslip shows on the line: the 4h taken back, and none of the 2h 15m');
        assert.match(ending(), /^Ask Resources or your manager about Rest Day WorkingYou worked 2h 15m, and your payslip shows none\. That’s about £11\.25 less in your bank\./);
        // The page shut and opened again: the words kept are all there is to go on.
        card = createPayslipCheck({ setOther: () => {}, goTo: () => {}, agree: () => null, keepOnly: () => {} }); jan();
        assert.match(ending(), /^Ask Resources or your manager about Rest Day WorkingYou worked 2h 15m, and your payslip shows none\. That’s about £11\.25 less in your bank\./);
    });
    test('January’s premium, missing there: asked for by its £ before anything else, and what is typed is kept as late', () => {
        owed = [owes(), owes({ id: '2027-01-15/hpp', num: 60, payslip: '15 January', cat: 'hpp', mins: 1, own: 0 })]; jan();
        assert.match(ending(), /First, your Holiday Pay Premium/);
        type('240'); press('[data-do="premium"]');
        assert.equal(kept(), '2027-01-15/hpp:24000'); assert.equal(el('[data-do="owed-all"]').firstChild.textContent, '£1,710.00', 'the hours are asked about next, on top of it');
    });
    test('…and on that one all along: its figure is to copy, so that page is where it goes', () => {
        owed = [owes({ id: '2027-01-15/hpp', num: 60, payslip: '15 January', cat: 'hpp', mins: 1, own: 0 })]; jan();
        press('[data-do="wasnt"]'); assert.deepEqual([went, agreed], [[60], []]);
    });
    test('a payslip nobody checked is offered, and pressing it goes there', () => {
        owed = [owes({ unseen: { num: 58, payslip: '20 November' } })]; jan(); press('[data-do="owed-none"]');
        press('[data-do="unseen"]'); assert.deepEqual(went, [58]);
    });
    test('an answer about something put right since is dropped, from the box and the page', () => {
        press('[data-do="owed-none"]'); owed = []; jan();
        assert.equal(kept(), ''); assert.doesNotMatch(ending(), /Ask Resources/);
        owed = /** @type {any} */ (null); jan(); assert.doesNotMatch(ending(), /Ask Resources/);
    });
    test('its answers survive the page being opened again', () => {
        press('[data-do="owed-none"]');
        card = createPayslipCheck({ setOther: () => {}, goTo: () => {}, agree: () => null, keepOnly: () => {} }); jan();
        assert.match(ending(), /^Ask Resources or your manager about Rest Day Working/);
    });
});

// THE AUDIT, 29 DEC 2026: "put right since" was asked of the card by no test, so the one condition that tells ALL of a shortfall from PART of it could be made always
// true and nothing failed: a payslip still 5h short said "It’s been put right".
describe('a payslip looked at again after a later one: put right in whole, or only in part', () => {
    const hint = () => el('#payCheckHint').textContent;
    beforeEach(() => { /** @type {any} */ (doc.getElementById('askAboutInput')).value = 'hours rdw:0'; });   // kept by an earlier visit: this payslip printed none of its 8h
    test('ALL of it is on a later payslip: the check has ended, and says where it went', () => {
        pass({ since: { rdw: { mins: 480, payslips: ['15 January'] } } });
        assert.equal(hint(), '✓ Put right on your 15 January payslip');
        assert.match(ending(), /^✓ It’s been put right ?The missing 8h of Rest Day Working is on your 15 January payslip\./);
        assert.equal(el('[data-do="copy"]'), null, 'nothing is left to ask anybody about');
    });
    test('ONLY PART of it is: it is still to be asked about, with what has come said beside it', () => {
        pass({ since: { rdw: { mins: 180, payslips: ['15 January'] } } });
        assert.equal(hint(), 'Ask Resources or your manager about Rest Day Working');
        assert.match(ending(), /^Ask Resources or your manager about Rest Day Working.*3h of the missing Rest Day Working is on your 15 January payslip\./);
        assert.ok(el('[data-do="copy"]'), 'the note to copy is still offered');
    });
    test('CONTROL: nothing has come since, and nothing is said to have', () => {
        pass();
        assert.equal(hint(), 'Ask Resources or your manager about Rest Day Working');
        assert.doesNotMatch(ending(), /It’s been put right|of the missing/);
    });
});

describe('a pass lands while somebody is using the check', () => {
    test('the same figures again: nothing is redrawn — the box, its text and the two answers are the very elements a finger is on', () => {
        pass(); toRdw();
        const box = type('8.5'), answer = el('[data-do="theirs"]');
        assert.ok(answer, 'premise: the answers are offered');
        pass();
        assert.equal(el('#payCheckIn') === box, true, 'the box was replaced');
        box.dispatchEvent(new win.Event('change', { bubbles: true }));   // leaving the box, on the way to the answer
        assert.equal(el('[data-do="theirs"]') === answer, true, 'the answer was replaced between a press and its release, and the tap lost');
    });
    test('the calendar’s days arrive: the line gains its weeks, and what is half typed is still there', () => {
        pass(); toRdw(); type('8.');
        assert.equal(el('.pck-weeks'), null, 'premise: nothing from the calendar yet');
        pass({ days: [RDW] });
        assert.match(el('.pck-weeks').textContent, /05\/12Thu\s3\sDec8\.00/);
        assert.equal(el('#payCheckIn').value, '8.');
    });
    test('another payslip starts at its own first question; back again, this one is where it was left', () => {
        pass(); toRdw();
        pass({ key: '2026-11-20' });
        assert.equal(el('.pck-line--now').dataset.line, 'bank');
        pass();
        assert.equal(el('.pck-line--now').dataset.line, 'rdw');
        // THE AUDIT, 29 DEC 2026: a Clear forgot the check of the payslip LAST DRAWN, which is another one where the payslip cleared has no rates and draws no check.
        card.forget('2026-11-20'); pass();
        assert.equal(el('.pck-line--now').dataset.line, 'rdw', 'another payslip cleared: this one’s answers are its own');
        card.forget('2026-12-18'); pass();
        assert.equal(el('.pck-line--now').dataset.line, 'bank', 'cleared, it starts again');
    });
    // THE AUDIT, 29 DEC 2026: two payslips at the same figures and the same question draw the same words, so nothing was drawn again, and the box kept what was typed for the other.
    test('what is half typed is that payslip’s own: another one’s box never opens holding it', () => {
        pass({ key: '2026-11-20' }); toRdw();   // November, at its rest days, nothing typed
        pass(); toRdw(); type('8.');             // December, half a figure
        pass({ key: '2026-11-20' });
        assert.deepEqual([el('.pck-line--now').dataset.line, el('#payCheckIn').value], ['rdw', '']);
    });
    test('not in hand, not shown — unless the last payslip is still to be checked: then it is named, nothing is priced for it, and opening goes there', () => {
        const root = /** @type {any} */ (doc.getElementById('payCheck')), next = { key: '2027-01-15', inHand: false, day: '15 Jan', due: false, figuresOn: () => { throw new Error('priced'); } };
        pass(next);
        assert.equal(root.hidden, true);
        pass({ ...next, last: { num: 59, day: '18 Dec', ask: [], owed: [] } });
        assert.deepEqual([root.hidden, root.dataset.state, el('#payCheckChip').textContent, el('#payCheckBody').innerHTML], [false, 'todo', '18 Dec', '']);
        press('#payCheckChevron');
        assert.deepEqual(went, [59]);
        assert.equal(el('.pck-line--now').dataset.line, 'bank', 'and it is there, open');
        assert.equal(el('#payCheckFold').classList.contains('open'), true);
        pass({ ...next, last: { num: 59, day: '18 Dec', ask: [], owed: [] } });
        assert.equal(el('#payCheckFold').classList.contains('open'), false, 'back on the next one, folded: open, it would show an empty card');
        assert.deepEqual(went, [59], 'and folding goes nowhere');
        pass({ ...next, last: { num: 59, day: '18 Dec', ask: ['rdw'], owed: [] } });
        assert.deepEqual([root.dataset.state, el('#payCheckHint').textContent], ['ask', 'Ask Resources or your manager about Rest Day Working'], 'and what is still to be asked about it is said');
        pass({ ...next, last: { num: 59, day: '18 Dec', ask: ['rdw', 'basic'], owed: [] } });
        assert.equal(el('#payCheckHint').textContent, 'Ask Resources or your manager about Rest Day Working and Basic Pay', 'a line taken as the payslip’s by its own name');
    });
});

// OWNER, 29 DEC 2026: "Use £…" on a line £246 apart ended on a tick and "Your payslip matches", and a reload forgot which line the adjustment box's money was for.
describe('a line taken as the payslip’s (“Use £…”) is asked about, and kept with the payslip', () => {
    const kept = () => /** @type {any} */ (doc.getElementById('askAboutInput')).value;
    const root = () => /** @type {any} */ (doc.getElementById('payCheck'));
    const head = () => [root().dataset.state, el('#payCheckHint').textContent];
    const heard = async () => { await new Promise(r => setTimeout(r, 5)); return el('#payCheckSay').textContent; };
    const toBank = () => { for (let i = 0; i < 4 && el(now(SAME))?.dataset.k !== 'bank'; i++) press('[data-again="bank"]'); };
    /** Basic Pay said to be £246.36 less on the payslip, and the payslip's figure taken. */
    const takeBasic = () => { openPage(); walkTo('basic'); press(now(DIFF)); type('2590.32'); press('[data-do="move"]'); };
    /** The page shut and opened again: a new card, and the page's boxes as they were saved. */
    const reopen = () => { card = createPayslipCheck({ setOther: v => { other = v; live(); }, goTo: () => {}, agree: () => null, keepOnly: fields => { narrow.push(fields); pass(last); } }); live(); };
    const ASKS = /^Ask Resources or your manager about Basic PayBasic Pay is £246\.36 less on your payslip than this page works out, and it’s the only difference\. If you know why, you don’t need to ask\.Hello\. I’ve checked my 18 December payslip: it shows less Basic Pay than I expected\. Could you look into it, please\?Copy this noteThis payslip can’t be changed now\. If it needs putting right, that should be on your next one, 15 January\.$/;

    test('the bank then the same: the card that asks, never a tick — in the card, folded, and aloud; the note has no £', async () => {
        takeBasic();
        assert.deepEqual([other, kept()], [-246.36, 'hours basic:-24636 other:-24636'], 'premise: the money is in the adjustment box, and which line it is for is kept');
        toBank(); press(now(SAME));
        assert.match(ending(), ASKS);
        assert.equal(el('.pck-tile').className, 'pck-tile pck-tile--ask', 'the orange tile, not the green');
        assert.deepEqual(head(), ['ask', 'Ask Resources or your manager about Basic Pay']);
        assert.equal(await heard(), 'Ask Resources or your manager about Basic Pay');
        assert.doesNotMatch(el('#payCheckBody').textContent + el('#payCheckHint').textContent, /✓|matches/);
        assert.doesNotMatch(el('#payCheckNote').textContent, /£|246|\d\.\d/, 'which line and which way, never by how much');
    });
    test('it is the same card when the page is opened again — forgotten, it went back to a tick', () => {
        takeBasic(); toBank(); press(now(SAME)); reopen();
        assert.match(ending(), ASKS);
        assert.deepEqual([head(), kept(), other], [['ask', 'Ask Resources or your manager about Basic Pay'], 'hours basic:-24636 other:-24636', -246.36]);
    });
    test('…and opened again before the bank was answered, the line already shows the payslip’s figure: nothing more can be taken for it', () => {
        takeBasic(); reopen();
        assert.deepEqual(head(), ['ask', 'Ask Resources or your manager about Basic Pay']);
        assert.equal(el('[data-do="restart"]'), null, 'nothing answered, and the line stays through Start again: it is not offered');
        assert.equal(el('[data-do="plain"]').textContent, 'My payslip has no Hours column', 'which payslip it is can still be changed: its names are on the question below');
        walkTo('basic');
        assert.notEqual(el('[data-do="restart"]'), null, 'CONTROL: an answer given, and there is something to start again');
        assert.equal(el('.pck-line--now .pck-amt').textContent, '£2,590.32', 'the payslip’s figure, as it was left');
        press(now(DIFF)); type('2590.32');
        assert.match(el('.pck-help').textContent, /That’s the same as this page\./);
        assert.equal(el('[data-do="move"]') ?? el('[data-do="claim"]'), null, 'never taken twice');
    });
    test('the adjustment box changed by hand since: the line is no longer known to be in it, so it is not asked about, and the check opens again', () => {
        takeBasic(); toBank(); press(now(SAME));
        other = -100; live();
        assert.equal(head()[0], 'todo');
        assert.equal(el('.pck-tile'), null, 'no ending: the bank no longer matches');
        walkTo('basic');
        assert.deepEqual([el('.pck-line--now').dataset.line, el('.pck-line--now .pck-amt').textContent], ['basic', '£2,836.68'], 'this page’s own figure again, and asked afresh');
        // …and the same from the saved words alone.
        reopen();
        assert.equal(head()[0], 'todo');
    });
    // An independent read of v31.77 (29 Dec 2026), repeated in a browser: the ± pressed twice, or one digit deleted and typed back, and the card went from
    // "Ask Resources or your manager about Basic Pay" to "✓ It matches" with the box holding exactly what "Use £…" had left. The line had been forgotten the moment the box differed.
    test('…ASLEEP then, never forgotten: what is kept still names the line, and the box put back is the line taken again — the tick came back over the same difference', () => {
        takeBasic(); toBank(); press(now(SAME));
        for (const touched of [246.36, -246.3, 0, -100]) {   // the sign turned, a digit deleted, emptied, another amount
            other = touched; live();
            assert.notEqual(head()[0], 'ask', `premise: with ${touched} in the box the line is not counted`);
            assert.equal(kept(), 'hours basic:-24636 other:-24636', `kept with ${touched} in the box: the page's next save takes whatever this box holds`);
            other = -246.36; live();
            assert.match(ending(), ASKS, `put back after ${touched}`);
            assert.deepEqual([head(), kept()], [['ask', 'Ask Resources or your manager about Basic Pay'], 'hours basic:-24636 other:-24636']);
            assert.doesNotMatch(el('#payCheckBody').textContent + el('#payCheckHint').textContent, /✓|matches/);
        }
    });
    test('…through the page being opened again, and through Start again, while the box holds something else', () => {
        takeBasic(); toBank(); press(now(SAME));
        other = 246.36; live(); reopen();
        assert.deepEqual([head()[0], kept()], ['todo', 'hours basic:-24636 other:-24636'], 'premise: read back from what is kept, with the sign still turned');
        other = -246.36; live();
        assert.match(ending(), ASKS);
        other = 0; live();
        whole = [];
        press('[data-do="restart"]');
        assert.deepEqual([kept(), whole], ['hours basic:-24636 other:-24636', []], 'Start again keeps a line asleep as it keeps one awake, and vouches for nothing on the page');
        other = -246.36; live();
        assert.deepEqual(head(), ['ask', 'Ask Resources or your manager about Basic Pay']);
        assert.equal(el('.pck-tile--ok'), null);
    });
    test('…until the box is given a new use: a line taken since has the box to itself, and Undo of that taking puts the sleeping line back', () => {
        takeBasic();
        other = -100; live();                                           // by hand: Basic Pay's £246.36 is no longer in it
        walkTo('london'); press(now(DIFF)); type('300');
        assert.match(el('.pck-help').textContent, /This page already takes £100\.00 off in “Any other payslip adjustment”\. Is that for this line\?/, 'premise: all of the box is money no line is known to be');
        press('[data-do="apart"]'); press('[data-do="move"]');
        assert.deepEqual([other, kept()], [-86.1, 'hours london:1390 other:-8610'], 'London Allowance alone: woken beside it, Basic Pay would be counted in the same sum');
        press('[data-do="undo"]');
        assert.deepEqual([other, kept()], [-100, 'hours basic:-24636 other:-24636'], 'undone: the box as it was by hand, and the line still kept');
        other = -246.36; live();
        assert.deepEqual(head(), ['ask', 'Ask Resources or your manager about Basic Pay']);
    });
    test('…and left to stand, that taking has let the first line go for good: the box holding the old figure again is not it taken again', () => {
        takeBasic();
        other = -100; live();
        walkTo('london'); press(now(DIFF)); type('300'); press('[data-do="apart"]'); press('[data-do="move"]');
        other = -246.36; live();
        assert.equal(kept(), 'hours london:1390 other:-8610', 'London Allowance, asleep in its turn');
        assert.doesNotMatch(el('#payCheckHint').textContent + el('#payCheckBody').textContent, /about Basic Pay|Basic Pay is £/);
    });
    test('Undo puts the box back and forgets the line, saving the check’s own field alone', () => {
        takeBasic(); narrow = []; whole = [];
        press('[data-do="undo"]');
        assert.deepEqual([other, kept(), narrow, whole, head()[0]], [0, '', [['askAbout']], [], 'todo']);
    });
    test('Start again forgets what was answered, never the line the adjustment still carries — forgotten, the bank matched at once and the tick came back', () => {
        takeBasic(); toBank(); press(now(SAME));
        whole = [];
        press('[data-do="restart"]');
        assert.deepEqual([other, kept(), head()], [-246.36, 'hours basic:-24636 other:-24636', ['ask', 'Ask Resources or your manager about Basic Pay']]);
        assert.deepEqual(whole, [], 'Start again vouches for nothing on the page');
        // The answers are gone, so the bank is asked again: under what is still to be asked about, as when the page is opened again.
        assert.equal(el(now(SAME)).dataset.k, 'bank');
        assert.match(el('.pck-tile--ask').textContent, /^Ask Resources or your manager about Basic PayBasic Pay is £246\.36 less on your payslip than this page works out\. If you know why, you don’t need to ask\.Hello\./, 'not yet “the only difference”: the bank has not been answered');
        assert.equal(el('.pck-tile--ok'), null);
        assert.equal(el('[data-do="restart"]'), null, 'and nothing is left that Start again would forget, so it is not offered: it did nothing');
        press(now(SAME));
        assert.match(ending(), ASKS);
        assert.doesNotMatch(el('#payCheckBody').textContent + el('#payCheckHint').textContent, /✓|matches/);
        // …and walked to, the line already shows the payslip's figure: nothing more is offered for it.
        press('[data-do="restart"]'); walkTo('basic');
        assert.equal(el('.pck-line--now .pck-amt').textContent, '£2,590.32');
        press(now(DIFF)); type('2590.32');
        assert.equal(el('[data-do="move"]') ?? el('[data-do="claim"]'), null, 'never taken twice');
    });
    test('“Yes” to money typed in the box by hand: which line it is for is kept with the payslip’s saved entries alone, and it is asked about', () => {
        openPage(); other = -246.36; live();
        walkTo('basic'); press(now(DIFF)); type('2590.32');
        assert.match(el('.pck-help').textContent, /This page already takes £246\.36 off in “Any other payslip adjustment”\. Is that for this line\?/);
        narrow = []; whole = [];
        press('[data-do="claim"]');
        assert.deepEqual([other, kept(), head()], [-246.36, 'hours basic:-24636 other:-24636', ['ask', 'Ask Resources or your manager about Basic Pay']]);
        assert.deepEqual([narrow, whole], [[['askAbout']], []], 'kept with the payslip’s saved entries alone: “Yes” vouches for nothing else on the page');
        toBank(); press(now(SAME));
        assert.match(ending(), ASKS);
    });
    // The same read: "Yes" tapped by mistake had no way back. Start again keeps a line taken, and answering the line again took the money out of the box.
    test('“Yes” has an Undo, where every other is: the money is the box’s own again, and the question can be answered the other way', async () => {
        openPage(); other = -246.36; live();
        walkTo('basic'); press(now(DIFF)); type('2590.32'); press('[data-do="claim"]');
        assert.equal(el('.pck-lead').textContent, 'Basic Pay is now £2,590.32. Undo', 'said over the questions, with the way back');
        assert.equal(await heard(), 'Basic Pay is now £2,590.32.');
        assert.equal(el('.pck-line--now').dataset.line, 'sat', 'premise: the box covered all of it, so the next line is asked');
        press(now(SAME));                                              // an answer given since
        narrow = []; whole = [];
        press('[data-do="undo"]');
        assert.deepEqual([other, kept(), narrow, whole], [-246.36, '', [['askAbout']], []], 'the box is untouched, and only the check’s own field is saved');
        assert.deepEqual([head()[0], await heard()], ['todo', 'Undone']);
        assert.deepEqual([el('.pck-line--now').dataset.line, el('.pck-line--now .pck-amt').textContent], ['basic', '£2,836.68'], 'back on the line, at this page’s own figure');
        assert.equal(el('[data-line="sat"]').className, 'pck-line pck-line--same', 'an answer given since stands: nothing it was given for has moved');
        assert.equal(el('[data-do="undo"]'), null, 'undone once');
        type('2590.32');
        assert.match(el('.pck-help').textContent, /Is that for this line\?/, 'asked again');
        press('[data-do="apart"]');
        assert.match(el('[data-do="move"]').textContent, /Use £2,590\.32Takes £246\.36 off/);
    });
    test('…and after a “Yes” that covered only part of it, on the line still in hand; a line that slept before it sleeps again', () => {
        takeBasic();
        other = -100; live();                                           // Basic Pay's money is no longer in the box: asleep
        walkTo('london'); press(now(DIFF)); type('300'); press('[data-do="claim"]');
        assert.deepEqual([kept(), el('.pck-lead').textContent], ['hours london:-10000 other:-10000', 'London Allowance is now £186.10. Undo']);
        assert.equal(el('.pck-line--now').dataset.line, 'london', 'premise: the rest is still to be taken, on the same line');
        press('[data-do="undo"]');
        assert.deepEqual([other, kept()], [-100, 'hours basic:-24636 other:-24636'], 'the line asleep before “Yes” is kept again');
        assert.deepEqual([el('.pck-line--now').dataset.line, el('.pck-line--now .pck-amt').textContent], ['london', '£286.10']);
    });
    // "Yes" that covers the line answers it, and an answered line is no longer one left for later (shut again by its own row). Undo puts that back too.
    test('…and a line that had been left for later is left for later again: asked afresh, the card does not come back to it by itself', () => {
        openPage(); other = -246.36; live();
        walkTo('basic'); press(now(DIFF)); press('[data-open="basic"]');
        assert.equal(el('.pck-line--now').dataset.line, 'sat', 'premise: left for later, and the next line is asked');
        press('[data-open="basic"]'); type('2590.32'); press('[data-do="claim"]');
        assert.equal(el('[data-line="basic"]').className, 'pck-line pck-line--same', 'premise: “Yes” covered it, so it is answered');
        press('[data-do="undo"]');
        assert.equal(el('.pck-line--now').dataset.line, 'basic', 'back on the line');
        press('[data-again="bank"]'); press(DIFF);                       // the bank asked again, and still different
        assert.equal(el('.pck-line--now').dataset.line, 'sat', 'Basic Pay is passed over, as it was before “Yes”');
    });
    test('…which goes, with its note, once the take-home moves by hand: Undo would put back a line the box no longer holds', () => {
        openPage(); other = -246.36; live();
        walkTo('basic'); press(now(DIFF)); type('2590.32'); press('[data-do="claim"]');
        assert.notEqual(el('[data-do="undo"]'), null, 'premise');
        other = -200; live();
        assert.deepEqual([el('[data-do="undo"]'), el('.pck-lead')?.textContent.includes('is now') ?? false], [null, false]);
    });
    test('“Yes” to money that covers only part of it: kept, and the rest is offered on the same line', () => {
        openPage(); other = -246.36; live();
        walkTo('basic'); press(now(DIFF)); type('2500');
        narrow = []; whole = [];
        press('[data-do="claim"]');
        assert.deepEqual([kept(), narrow, whole], ['hours basic:-24636 other:-24636', [['askAbout']], []]);
        assert.equal(el('.pck-line--now').dataset.line, 'basic');
        type('2500');
        assert.match(el('[data-do="move"]').textContent, /Use £2,500\.00Takes £90\.32 off/);
        press('[data-do="move"]');
        assert.deepEqual([other, kept()], [-336.68, 'hours basic:-33668 other:-33668']);
        toBank(); press(now(SAME));
        assert.match(ending(), /Basic Pay is £336\.68 less on your payslip than this page works out, and it’s the only difference\./);
    });
    test('money of their own in the box is theirs: only what was taken for a line is asked about, and what the box held is kept whole', () => {
        openPage(); other = -50; live();
        walkTo('basic'); press(now(DIFF)); type('2786.68'); press('[data-do="apart"]'); press('[data-do="move"]');
        assert.deepEqual([other, kept()], [-100, 'hours basic:-5000 other:-10000']);
        toBank(); press(now(SAME));
        assert.match(ending(), /Basic Pay is £50\.00 less on your payslip than this page works out, and it’s the only difference\./);
        reopen();
        assert.match(ending(), /Basic Pay is £50\.00 less on your payslip than this page works out, and it’s the only difference\./, 'and read back against the whole box');
    });
    test('two lines taken, then hours found missing: each is named in the payslip’s order, and “you don’t need to ask” is said of the lines alone', () => {
        takeBasic(); walkTo('london'); press(now(DIFF)); type('300'); press('[data-do="move"]');
        assert.deepEqual([other, kept()], [-232.46, 'hours basic:-24636 london:1390 other:-23246']);
        toBank(); press(now(SAME));
        assert.deepEqual(head(), ['ask', 'Ask Resources or your manager about Basic Pay and London Allowance']);
        assert.match(ending(), /Basic Pay is £246\.36 less on your payslip than this page works out\. London Allowance is £13\.90 more on your payslip than this page works out\. If you know why, you don’t need to ask\.Hello\./);
        press('[data-do="more"]'); press('[data-missing="ot"]'); type('2'); press('[data-do="add-missing"]');
        assert.equal(kept(), 'hours ot:120 basic:-24636 london:1390 other:-23246');
        assert.match(ending(), /^Ask Resources or your manager about Overtime, Basic Pay and London AllowanceYou worked 4h of Overtime, and your payslip shows 2h\. That’s about £10\.00 less in your bank\.Basic Pay is £246\.36 less .* London Allowance is £13\.90 more on your payslip than this page works out\. If you know why, you don’t need to ask about them\.Hello\./);
        assert.match(el('#payCheckNote').textContent, /and I worked 4h of Overtime; it shows less Basic Pay than I expected; it shows more London Allowance than I expected\. Could you/);
        assert.match(ending(), /so it should be put right on your next one, 15 January\. This check will ask you about Overtime then\.$/);
    });
    test('Undo of the second line keeps the first', () => {
        takeBasic(); walkTo('london'); press(now(DIFF)); type('300'); press('[data-do="move"]');
        press('[data-do="undo"]');
        assert.deepEqual([other, kept(), head()[1]], [-246.36, 'hours basic:-24636 other:-24636', 'Ask Resources or your manager about Basic Pay']);
    });
});

// A fresh read of v31.24 (26 Dec 2026): each ending named a change the page no longer held, or counted money twice.
describe('the end says only what the check changed, and the page still holds', () => {
    test('hours put back by hand were not the difference, and nobody is sent to alter their calendar', () => {
        openPage(); walkTo('rdw'); press(now(DIFF)); type('5'); press('[data-do="theirs"]');
        assert.equal(/** @type {any} */ (doc.getElementById('rdwH')).value, '5', 'premise: the page took the payslip’s');
        press(now(DIFF));                     // the bank, still different
        onPage('rdwH', '8');
        press(now(SAME));
        assert.match(ending(), /Your payslip matches ?Your payslip and this page both have/);
        assert.doesNotMatch(ending(), /difference|calendar/);
    });
    test('…while one still held is named, and undoing a second change keeps the first', () => {
        openPage(); walkTo('rdw'); press(now(DIFF)); type('5'); press('[data-do="theirs"]');
        walkTo('ot'); press(now(DIFF)); type('4'); press('[data-do="theirs"]');
        press('[data-do="undo"]');
        assert.equal(/** @type {any} */ (doc.getElementById('otH')).value, '2', 'premise: undone');
        for (let i = 0; i < 4 && el(now(SAME))?.dataset.k !== 'bank'; i++) press('[data-again="bank"]');
        press(now(SAME));
        assert.match(ending(), /Rest Day Working was the difference\. It’s now 5h\./);
    });
    test('the extra line is said at its own money, not the money another line shares its box with; claimed for a line, it is gone', () => {
        openPage(); walkTo('none'); press('[data-extra="else"]'); type('20'); press('[data-do="add"]');
        assert.equal(other, 20, 'premise');
        walkTo('london'); press(now(DIFF)); type('300'); press('[data-do="apart"]'); press('[data-do="move"]');
        assert.equal(other, 33.9, 'premise: London’s £13.90 is in the same box');
        walkTo('other'); press(now(DIFF)); type('25'); press('[data-do="plus"]');
        assert.equal(other, 38.9);
        press(now(SAME));
        assert.match(ending(), /^Ask Resources or your manager about London Allowance/, 'a line taken as the payslip’s is asked about (owner, 29 Dec 2026)');
        assert.match(ending(), /London Allowance is £13\.90 more on your payslip than this page works out\. If you know why, you don’t need to ask\./);
        assert.match(ending(), /The extra line was a difference too\. It’s £25\.00 more\./);
        assert.doesNotMatch(ending(), /only difference/);
        press('[data-do="restart"]'); other = 0; live();
        walkTo('none'); press('[data-extra="else"]'); type('20'); press('[data-do="add"]');
        walkTo('london'); press(now(DIFF)); type('306.10'); press('[data-do="claim"]');
        for (let i = 0; i < 4 && el(now(SAME))?.dataset.k !== 'bank'; i++) press('[data-again="bank"]');
        press(now(SAME));
        assert.doesNotMatch(ending(), /extra line/);
        assert.match(ending(), /London Allowance is £20\.00 more on your payslip than this page works out, and it’s the only difference\./);
    });
});

// The whole-app check of v31.68 (28 Dec 2026): 2,000 honest checks run by script. What the check found was lost from an ending that asks.
describe('an ending that asks still says all that was found', () => {
    /** The rest day worked is kept against the payslip, which then shows no other line for it. */
    const kept5 = () => { openPage(); walkTo('rdw'); press(now(DIFF)); type('5'); press('[data-do="mine"]'); };
    test('a line this page has no name for is said with its money and who to ask, and the hours are not “the only difference”', () => {
        kept5(); walkTo('none'); press('[data-extra="else"]'); type('107.44'); press('[data-do="take"]'); press(now(SAME));
        assert.match(ending(), /^Ask Resources or your manager about Rest Day Working/, 'premise');
        assert.match(ending(), /The extra line was a difference too\. It’s £107\.44 less\. If you don’t know what the extra line is for, ask Resources or your manager\./);
        assert.doesNotMatch(ending(), /only difference/);
    });
    test('hours put on another line at the same rate: never “£0.00 more”', () => {
        openPage(); walkTo('rdw'); press(now(DIFF)); type('0'); press('[data-do="mine"]');
        walkTo('ot'); press(now(DIFF)); type('10'); press('[data-do="mine"]');
        press(now(SAME));
        assert.match(ending(), /It comes to the same pay\./);
        assert.doesNotMatch(ending(), /£0\.00/);
    });
    test('hours the payslip has none of become a typed 0: left blank, the calendar would fill them when it is opened again', () => {
        openPage(); walkTo('rdw'); press(now(DIFF)); type('0'); press('[data-do="theirs"]');
        assert.equal(/** @type {any} */ (doc.getElementById('rdwH')).value, '0');
        press('[data-do="undo"]');
        assert.equal(/** @type {any} */ (doc.getElementById('rdwH')).value, '8', 'and Undo puts back what was there');
    });
    test('a half hour the payslip has for the calendar’s own row is kept: its minutes are the payslip’s, and do not go with the calendar’s hours', () => {
        openPage(); giveRow('rdw', 'calendar');
        walkTo('rdw'); press(now(DIFF)); type('0.5'); press('[data-do="theirs"]');
        assert.deepEqual(['rdwH', 'rdwM'].map(id => /** @type {any} */ (doc.getElementById(id)).value), ['0', '30']);
    });
    test('a deduction with no name here is asked about once: hours found missing after it show the note, not that question again', () => {
        openPage(); press(DIFF); hoursKind(); press(SAME); press(now(SAME)); press(now(SAME)); press('[data-extra="else"]');
        assert.match(ending(), /takes off something more.*If you don’t know what it’s for, ask Resources or your manager\./s, 'premise');
        press('[data-do="more"]'); press('[data-do="back"]');
        assert.match(ending(), /takes off something more/, 'gone to look, and back');
        press('[data-do="more"]'); press('[data-missing="ot"]'); type('2'); press('[data-do="add-missing"]');
        assert.ok(el('#payCheckNote'), 'the note just written');
        assert.match(ending(), /about Overtime.*takes off something more/s);
        press('[data-again="total"]'); press(DIFF); walkTo('none');
        assert.ok(el('[data-extra="else"]'), 'the pay half asks its own question, not for the deduction’s £');
    });
});

describe('a payslip paid at another grade’s rate, and one with Peer Training in it', () => {
    /** @type {any} */ const RATES = { rate: 20, grade: 'CES', from: '', others: [{ grade: 'CEA', rate: 19 }] };
    const ask = () => /** @type {any} */ (doc.getElementById('askAboutInput')).value;
    /** The page's own figures, everything by the hour at `at`. */
    const paid = (o = {}) => { /** @type {number[]} */ const asked = []; pass({ rates: RATES, figuresOn: (/** @type {any} */ _s, /** @type {any} */ _l, at = 0) => { asked.push(at); const k = at ? at / 20 : 1; return { money: { ...MONEY, basic: MONEY.basic * k, net: MONEY.net * k, total: MONEY.total * k }, hours: HOURS }; }, ...o }); return asked; };
    /** To Basic Pay with the other grade's figure typed; `sat`, the Saturday line is said to be the same first, as the card asks ("start there"). */
    const toBasic = (sat = true) => { press(DIFF); hoursKind(); press(DIFF); if (sat) { press('[data-open="sat"]'); press(now(SAME)); }
        if (el('[data-open="basic"]')) press('[data-open="basic"]'); if (el(now(DIFF))) press(now(DIFF)); type(String(MONEY.basic * 0.95)); };
    const which = () => el('#payCheckWhich').textContent.replace(/\s+/g, ' ');
    test('the payslip’s rate is kept, the rest is worked out at it, and the bank is asked again; Undo and Start again forget it', () => {
        paid(); toBasic();
        assert.match(el('#payCheckWhich').textContent.replace(/\s+/g, ' '), /That’s the CEA rate, and this page has you as a CES/);
        press('[data-do="rate"]');
        assert.equal(ask(), 'hours rate:19000');
        assert.ok(paid().includes(19), 'the engine is asked at the payslip’s rate');
        assert.match(el('#payCheckBody').textContent, /At the CEA rate, yours should say this/);
        press('[data-do="undo"]');
        assert.equal(ask(), ''); assert.ok(paid().every(at => at === 0), 'and at the page’s own again');
        if (el('[data-do="restart"]')) press('[data-do="restart"]');
        toBasic(); press('[data-do="rate"]'); assert.equal(ask(), 'hours rate:19000'); press('[data-do="restart"]');
        assert.equal(ask(), '');
    });
    test('BASIC PAY SAYS NOTHING OF THE RATE while the Saturday line is not yet the same: a Saturday paid as an ordinary day moves it by what the other rate would. The same figure, once it is, asks', () => {
        paid(); toBasic(false);
        assert.doesNotMatch(which(), /rate/);
        assert.equal(el('[data-do="rate"]'), null, 'nothing to press that would price the whole payslip at another grade');
        assert.match(which(), /Use £2,694\.85.*My hours are right/, 'the figure, and the grade as one of two equal answers');
        assert.match(el('.pck-line--now').textContent, /Rostered Saturday hours come out of Basic Pay\. If that line is different too, start there/, 'and where to look first is over them');
        press('.pck-chips [data-open="sat"]'); press(now(SAME));   // the chip under those words; said to be the same, Basic Pay is in hand again
        assert.equal(el('.pck-line--now').dataset.line, 'basic');
        type(String(MONEY.basic * 0.95));
        assert.match(which(), /That’s the CEA rate, and this page has you as a CES/);
        assert.ok(el('[data-do="rate"]'));
    });
    test('the page is given that grade: there is nothing left to ask', () => {
        paid(); toBasic(); press('[data-do="rate"]');
        paid({ rates: { rate: 19, grade: 'CEA', from: '', others: [{ grade: 'CES', rate: 20 }] } });
        assert.equal(ask(), '');
    });
    test('a double tap is one answer: the second half falls on the question the first one drew', async () => {
        const { isSameGesture } = await import('../overlay-tap.js');
        openPage(); isSameGesture({ detail: 1, timeStamp: 1000, clientX: 5, clientY: 5 });
        press(DIFF);
        assert.equal(isSameGesture({ detail: 2, timeStamp: 1100, clientX: 5, clientY: 5 }), true);
        assert.equal(isSameGesture({ detail: 1, timeStamp: 2000, clientX: 5, clientY: 5 }), false, 'the next press is an answer');
    });
});

// THE FIVE FIXES (owner, 27 Dec 2026): what is to be asked about is kept with the payslip, in a box of the page's own.
describe('what is to be asked about, kept', () => {
    const ask = () => /** @type {any} */ (doc.getElementById('askAboutInput')).value;
    test('“Mine” keeps it; Undo and Start again forget it', () => {
        openPage(); walkTo('rdw'); press(now(DIFF));
        assert.equal(ask(), '', 'looking keeps nothing');
        type('5'); press('[data-do="mine"]');
        assert.equal(ask(), 'hours rdw:300');
        press('[data-do="undo"]');
        assert.equal(ask(), '');
        type('5'); press('[data-do="mine"]'); press('[data-do="restart"]');
        assert.equal(ask(), '');
    });
    test('a payslip opened holding one starts by saying it, in the words of the payslip it was said of', () => {
        /** @type {any} */ (doc.getElementById('askAboutInput')).value = 'plain rdw:300';
        openPage();
        assert.match(ending(), /You worked 8h, and your payslip shows 5h\./);
        assert.match(ending(), /it pays me for 5h of RDW 1\.25/, 'it is the one with no Hours column');
    });
    test('the page put right by hand: the box is emptied with no save of its own, for the next one to take', () => {
        openPage(); walkTo('rdw'); press(now(DIFF)); type('5'); press('[data-do="mine"]');
        let saves = 0; /** @type {any} */ (doc.getElementById('askAboutInput')).addEventListener('input', () => { saves++; });
        onPage('rdwH', '5');
        assert.deepEqual([ask(), saves], ['', 0]);
        assert.equal(el('[data-do="copy"]'), null);
    });
    test('more missing from a line already asked about: this page takes the hours, and what the payslip shows stays as it was said', () => {
        openPage(); walkTo('rdw'); press(now(DIFF)); type('5'); press('[data-do="mine"]');
        press(SAME); press('[data-do="more"]'); press('[data-missing="rdw"]'); type('2'); press('[data-do="add-missing"]');
        assert.equal(ask(), 'hours rdw:300');
        assert.equal(Number(/** @type {any} */ (doc.getElementById('rdwH')).value), 10);
        press('[data-do="undo"]');
        assert.deepEqual([ask(), Number(/** @type {any} */ (doc.getElementById('rdwH')).value)], ['hours rdw:300', 8]);
    });
    test('a premium the device would not keep is said, never asked for in a loop', () => {
        pass({ premium: { estimate: 0, actual: null } }); type('240'); press('[data-do="premium"]');
        assert.match(el('#payCheckBody').textContent, /isn’t saved|couldn’t|wasn’t saved|not saved/i);
        assert.equal(el('[data-do="undo"]'), null);
    });
});

// An outside review of v31.37 (27 Dec 2026): "Same" stored this page's estimate as the payslip's own, and it was later read back as theirs.
describe('an answer is kept as what it was', () => {
    const kept = (/** @type {string} */ field) => /** @type {any} */ (doc.getElementById(`${field}Input`)).value;
    test('“Same” keeps the figure it was said of as a match; only a pension typed off the payslip is kept as theirs', () => {
        openPage(); press(SAME);
        assert.deepEqual([kept('matched'), kept('actualNet')], ['bank:1550.00', '']);
        press('[data-do="restart"]');
        assert.equal(kept('matched'), '', 'started again, it is forgotten');
        walkTo('pension'); press(now(DIFF)); type('151.80'); press('[data-do="pension"]');
        assert.deepEqual([kept('matched'), kept('actualPension')], ['', '151.80'], 'the bank and the total were said to differ');
        press('[data-do="undo"]');
        assert.equal(kept('actualPension'), '');
        press(now(SAME));
        assert.deepEqual([kept('matched'), kept('actualPension')], ['pension:151.86', '']);
        press('[data-do="restart"]');
        assert.deepEqual([kept('matched'), kept('actualPension')], ['', '']);
    });
    test('a payslip opened holding a match starts by saying so', () => {
        /** @type {any} */ (doc.getElementById('matchedInput')).value = 'bank:1550.00';
        openPage();
        assert.match(el('#payCheckHint').textContent, /It matches/);
    });
    test('…and “Same” takes the place of a figure kept by an older visit', () => {
        /** @type {any} */ (doc.getElementById('actualNetInput')).value = '1579.10';
        openPage();
        press('[data-again="bank"]'); press(SAME);
        assert.deepEqual([kept('matched'), kept('actualNet')], ['bank:1550.00', '']);
    });
});

// THE AUDIT, 29 DEC 2026 (the taps and what they write). Each of these was a fault a member could meet: an "ask Resources" record wiped by an ordinary tap, the
// calendar's gold hours saved as their own by a tap that only looked again, an Undo that said "Undone" over something it had not put back.
describe('what a tap writes: the check’s own fields alone, unless it vouches for the page', () => {
    const box = (/** @type {string} */ field) => /** @type {any} */ (doc.getElementById(`${field}Input`));
    const kept = (/** @type {string} */ field) => box(field).value;
    /** The saves since the last look, as [whole-form saves, saves of the check's fields alone], and both lists emptied. */
    const saves = () => { const was = [[...whole], narrow.map(f => [...f])]; whole.length = 0; narrow.length = 0; return was; };
    /** The folded card's own line: what the check stands at. */
    const stands = () => el('#payCheckHint').textContent;
    const ASKS = 'Ask Resources or your manager about Rest Day Working';

    test('LOOKING SAVES NOTHING: Different, the kind of payslip, a line opened, Different on it and a figure typed write no field at all', () => {
        openPage(); press(DIFF); hoursKind(); press(DIFF); walkTo('rdw'); press(now(DIFF)); type('5');
        assert.deepEqual(saves(), [[], []], 'a first Different that saved would keep the calendar’s gold figures (paycalc.md invariant 11)');
    });
    test('“Same” and “Mine” vouch for the page, and save with it', () => {
        openPage(); press(SAME);
        assert.deepEqual(saves(), [['matchedInput'], []]);
        press('[data-do="restart"]'); saves();
        walkTo('rdw'); press(now(DIFF)); type('5'); press('[data-do="mine"]');
        assert.equal(kept('askAbout'), 'hours rdw:300');
        assert.deepEqual(saves(), [['askAboutInput'], []]);
    });
    test('A TAP THAT ONLY TAKES AN ANSWER BACK keeps the check’s own fields and nothing else: asking a total again, Start again, and an Undo', () => {
        openPage(); press(DIFF); hoursKind(); press(SAME);
        assert.equal(kept('matched'), 'total:3100.00', 'premise: the pay before tax matched, and that is kept');
        saves(); press('[data-again="total"]');
        assert.equal(kept('matched'), '', 'the match is forgotten…');
        assert.deepEqual(saves(), [[], [['matched']]], '…by a save of that field alone: a whole-form save here kept gold hours nobody had typed');
        press(SAME); saves();
        press('[data-do="restart"]');
        assert.equal(kept('matched'), '');
        assert.deepEqual(saves(), [[], [['matched', 'askAbout']]], 'Start again: what it emptied, and the question kept even where the box held it already');
        walkTo('rdw'); press(now(DIFF)); type('5'); press('[data-do="mine"]'); saves();
        press('[data-do="undo"]');
        assert.equal(kept('askAbout'), '');
        assert.deepEqual(saves(), [[], [['askAbout']]], 'Undo of “Mine”: the question goes, and the page is not saved for it');
    });
    test('…and “Different” over a figure kept by an earlier visit forgets it the same way', () => {
        box('actualPension').value = '151.80';
        openPage(); press(DIFF); hoursKind(); press(DIFF); press('[data-open="pension"]');
        assert.match(el('.pck-line--now').textContent, /different on yours/, 'premise: the figure kept answers for it');
        saves(); press(now(DIFF));
        assert.equal(kept('actualPension'), '');
        assert.deepEqual(saves(), [[], [['actualPension']]]);
    });
    test('NOTHING TO CHANGE WRITES NOTHING: a second Start again, with nothing left to forget, still keeps the question and only that', () => {
        openPage(); press(DIFF); press('[data-do="restart"]');
        assert.deepEqual(saves(), [[], [['askAbout']]]);
    });
    test('THE SAVED WORDS STAND over what this card remembers: the ask box filled again from storage is read again, and the next tap does not write the old words back', () => {
        openPage(); walkTo('rdw'); press(now(DIFF)); type('5'); press('[data-do="mine"]');
        assert.equal(stands(), ASKS, 'premise');
        // Another tab pressed Start again, or the payslip was cleared and filled again: the page fills its boxes from storage and paints. The key has not changed.
        box('askAbout').value = ''; live(); saves();
        assert.doesNotMatch(stands(), /Ask Resources/, 'the card follows what is saved');
        press(DIFF); hoursKind(); press(DIFF);
        assert.equal(kept('askAbout'), '', 'and a tap does not put the withdrawn question back');
        // …and the other way: storage holds a question this card has never heard of.
        box('askAbout').value = 'hours ot:30'; live();
        assert.equal(stands(), 'Ask Resources or your manager about Overtime');
        press(DIFF);   // it is said over the first question, which is asked still
        assert.equal(kept('askAbout'), 'hours ot:30', 'and a tap leaves it be');
        assert.deepEqual(saves(), [[], []]);
    });
    test('…while the card’s OWN write is never taken for somebody else’s: a change writes the page before the box, and the pass in between must not undo it', () => {
        openPage(); walkTo('rdw'); press(now(DIFF)); type('5'); press('[data-do="mine"]');
        live(); live();
        assert.equal(kept('askAbout'), 'hours rdw:300');
        assert.equal(stands(), ASKS);
        // A pass that drops the question (the page put right by hand) empties the box with no save of its own, and that is the card's doing too.
        onPage('rdwH', '5'); saves();
        assert.equal(kept('askAbout'), '');
        onPage('rdwH', '8');
        assert.doesNotMatch(stands(), /Ask Resources/, 'it does not come back by itself');
    });
    test('A PAYSLIP IS FORGOTTEN BY NAME: clearing another one (a payslip with no rates draws no check) leaves this one’s answers alone', () => {
        openPage(); walkTo('rdw'); press(now(DIFF)); type('5'); press('[data-do="mine"]');
        // The page's boxes are emptied by a clear; here they are left holding the question, so only the card's own memory is being asked.
        card.forget('2026-11-20'); live();
        assert.equal(stands(), ASKS);
        assert.match(el('#payCheckBody').textContent, /With 5h of Rest Day Working, yours should say this/, 'and its place in the check, which no box holds');
        card.forget('2026-12-18'); live();
        assert.equal(stands(), ASKS, 'named, its answers go and the box is read afresh');
        assert.doesNotMatch(el('#payCheckBody').textContent, /With 5h of Rest Day Working, yours should say this/);
    });
    test('A HELD ENTER IS ONE PRESS: each repeat would answer the question that had just come under the focus, and “Same” is kept', () => {
        openPage();
        const key = (/** @type {Record<string, any>} */ o, /** @type {any} */ on = el(SAME)) => { const e = Object.assign(new win.Event('keydown', { bubbles: true, cancelable: true }), o); on.dispatchEvent(e); return e.defaultPrevented; };
        assert.equal(key({ key: 'Enter', repeat: true }), true);
        assert.equal(key({ key: 'Enter', repeat: false }), false, 'the first press is the member’s');
        assert.equal(key({ key: ' ', repeat: true }), false, 'a held Space presses once by itself, as it is let go');
        assert.equal(key({ key: 'Enter', repeat: true }, el('#payCheckBody')), false, 'and only on a button');
    });
});

describe('a line said to differ: carried on past, kept against the payslip, or taken from it', () => {
    test('carried on past, then said to be the same after all, it is carried on past no longer: said to differ again, it comes back in hand', () => {
        openPage(); press(DIFF); hoursKind(); press(DIFF); press(now(SAME)); press(now(SAME));   // Basic Pay and the Saturdays are the same
        assert.equal(el('.pck-line--now').dataset.line, 'london', 'premise');
        press(now(DIFF)); press('[data-open="london"]');   // different, and carried on past
        assert.equal(el('.pck-line--now').dataset.line, 'ot', 'premise: the next line is asked');
        press('[data-open="london"]'); press(now(SAME));    // the same after all
        press('[data-open="london"]'); press(now(DIFF));    // …no: different
        press('[data-open="ot"]'); press(now(SAME));
        assert.equal(el('.pck-line--now').dataset.line, 'london', 'a line still said to differ is the one in hand');
    });
    test('“Mine” keeps the line against the payslip and is not asked again; “Payslip: …” later takes the payslip’s, and there is nothing left to ask about', () => {
        const ask = () => /** @type {any} */ (doc.getElementById('askAboutInput')).value;
        openPage(); toRdw(); type('5'); press('[data-do="mine"]');   // every line before it the same
        assert.equal(ask(), 'hours rdw:300', 'premise');
        press(DIFF); if (el(now(DIFF))?.dataset.k === 'total') press(DIFF);
        assert.equal(el('.pck-line--now').dataset.line, 'pension', 'the line after it: Rest Day Working is settled as theirs');
        press('[data-open="rdw"]'); press(now(DIFF)); type('6'); press('[data-do="theirs"]');
        assert.deepEqual([/** @type {any} */ (doc.getElementById('rdwH')).value, ask()], ['6', ''], 'the 5h kept against it has gone with the page’s 8h');
    });
});

// THE AUDIT, 29 DEC 2026: each Undo below could be made to do nothing, or half, and every test stayed green. A member presses Undo to get their own figure back.
describe('Undo puts back exactly what its change wrote, and only that', () => {
    const box = (/** @type {string} */ id) => /** @type {any} */ (doc.getElementById(id));
    const val = (/** @type {string} */ id) => box(id).value;
    const undo = () => press('[data-do="undo"]');

    test('hours taken from the payslip, and hours missing from both: the hours AND the minutes go back', () => {
        openPage(); onPage('rdwM', '30'); walkTo('rdw'); press(now(DIFF)); type('5.25'); press('[data-do="theirs"]');
        assert.deepEqual([val('rdwH'), val('rdwM')], ['5', '15'], 'premise: the page took 5h 15m');
        undo();
        assert.deepEqual([val('rdwH'), val('rdwM')], ['8', '30']);
        assert.deepEqual([el('.pck-line--now').dataset.line, el('#payCheckIn').value], ['rdw', ''], 'and the line that was changed is in hand again, its box empty');
        press('[data-do="restart"]'); onPage('otM', '45'); press(SAME);
        press('[data-do="more"]'); press('[data-missing="ot"]'); type('1.5'); press('[data-do="add-missing"]');
        assert.deepEqual([val('otH'), val('otM')], ['4', '15'], 'premise: 2h 45m and 1h 30m more');
        undo();
        assert.deepEqual([val('otH'), val('otM')], ['2', '45']);
    });
    test('money in “Any other payslip adjustment”: put back to what the box held, which another line’s money can share — never to nothing', () => {
        openPage(); walkTo('none'); press('[data-extra="else"]'); type('20'); press('[data-do="add"]');
        walkTo('london'); press(now(DIFF)); type('300'); press('[data-do="apart"]'); press('[data-do="move"]');
        assert.equal(other, 33.9, 'premise: London’s £13.90 on top of the £20');
        undo();
        assert.equal(other, 20, 'the move alone goes back');
        walkTo('other'); press(now(DIFF)); type('25'); press('[data-do="plus"]');
        assert.equal(other, 25, 'premise: the extra line is now £25');
        undo();
        assert.equal(other, 20);
    });
    test('the pension, in the page’s own box', () => {
        openPage(); box('pensionAmt').value = '151.86'; walkTo('pension'); press(now(DIFF)); type('140'); press('[data-do="pension"]');
        assert.equal(val('pensionAmt'), '140.00', 'premise');
        undo();
        assert.equal(val('pensionAmt'), '151.86');
    });
    test('the student loan: the plan AND its Postgraduate tick, written together and put back together; and “not taken this time”', () => {
        const takes = (/** @type {any} */ _s, /** @type {any} */ _l, /** @type {any} */ _r, /** @type {{ plan: string, pg: boolean }} */ l) => (/** @type {Record<string, number>} */ ({ plan1: 86, plan2: 64 })[l.plan] ?? 0) + (l.pg ? 40 : 0);
        const toLoan = (/** @type {Record<string, any>} */ o = {}) => { pass({ loan: { on: { plan: 'none', pg: false }, stopped: '', takes }, ...o }); press(DIFF); hoursKind(); press(SAME); for (let i = 0; i < 4 && !el('[data-extra="sl"]'); i++) press(now(SAME)); press('[data-extra="sl"]'); };
        /** @type {string[]} */ const left = [];
        toLoan(); box('studentLoan').addEventListener('change', () => left.push(`${val('studentLoan')}${box('pgLoanCheck').checked ? '+pg' : ''}`));
        type('126'); press('[data-do="plan"]');   // Plan 1 and a Postgraduate Loan: 86 and 40
        assert.deepEqual([val('studentLoan'), box('pgLoanCheck').checked], ['plan1', true], 'premise: both are in Your Settings');
        undo();
        assert.deepEqual([val('studentLoan'), box('pgLoanCheck').checked], ['none', false]);
        assert.deepEqual(left, ['plan1+pg', 'none'], 'one save each way, the tick already set when it is made');
    });
    test('…the loan left out of this payslip is ticked out, and put back', () => {
        const takes = (/** @type {any} */ _s, /** @type {any} */ _l, /** @type {any} */ _r, /** @type {{ plan: string, pg: boolean }} */ l) => (l.plan === 'plan1' ? 86 : 0);
        pass({ loan: { on: { plan: 'plan1', pg: false }, stopped: '', takes }, figuresOn: () => ({ money: { ...MONEY, sl: 86, net: MONEY.net - 86 }, hours: HOURS }) });
        press(DIFF); hoursKind(); press(SAME);
        for (let i = 0; i < 6 && el('.pck-line--now')?.dataset.line !== 'sl'; i++) press(now(SAME));
        press(now(DIFF)); type('0');
        press('[data-do="noloan"]');
        assert.equal(box('slSkipCheck').checked, true, 'premise');
        undo();
        assert.equal(box('slSkipCheck').checked, false);
    });
    test('a lump added to the estimate is its green note’s tick, and Undo unticks it', () => {
        pass({ lumps: [{ k: 'hpp', amount: 240 }] });
        press('[data-do="add-hpp"]');
        assert.equal(box('hppBannerTick').checked, true, 'premise');
        undo();
        assert.equal(box('hppBannerTick').checked, false);
    });
    test('the premium a January payslip paid: kept where its own card keeps it AND counted, and Undo takes back both, to how each was', () => {
        /** @type {string[]} */ const left = [];
        box('priorHppActualInput').addEventListener('change', () => left.push(val('priorHppActualInput')));
        const january = () => pass({ premium: { estimate: 0, actual: val('priorHppActualInput') === '' ? null : Number(val('priorHppActualInput')) } });
        doc.addEventListener('change', january);
        january(); type('240'); press('[data-do="premium"]');
        assert.deepEqual([val('priorHppActualInput'), box('hppBannerTick').checked, left], ['240.00', true, ['240.00']], 'kept, and ticked into the estimate: kept alone, it is not counted');
        undo();
        assert.deepEqual([val('priorHppActualInput'), box('hppBannerTick').checked, left], ['', false, ['240.00', '']]);
    });
    test('“It’s not there”, over a figure on record: the record says it WAS there, so the figure is taken off, and Undo puts it back', () => {
        /** @type {string[]} */ const left = [];
        box('priorHppActualInput').value = '180.00';
        box('priorHppActualInput').addEventListener('change', () => left.push(val('priorHppActualInput')));
        pass({ premium: { estimate: 200, actual: 180 }, figuresOn: () => ({ money: { ...MONEY, hpp: 180, total: MONEY.total + 180, net: MONEY.net + 90 }, hours: HOURS }) });
        press(DIFF); hoursKind(); press(DIFF); press('[data-open="hpp"]'); press(now(DIFF));
        press('[data-do="nohpp"]');
        assert.deepEqual([val('priorHppActualInput'), left], ['', ['']]);
        undo();
        assert.deepEqual([val('priorHppActualInput'), left], ['180.00', ['', '180.00']]);
    });
    test('Peer Training: the days are pressed on, as a tap on the page’s own + would, and pressed off again', () => {
        /** @type {string[]} */ const pressed = [];
        for (const id of ['peerPlus', 'peerMinus']) box(id).addEventListener('click', () => pressed.push(id));
        /** @type {any} */ const RATES = { rate: 20, grade: 'CES', from: '', others: [] };
        pass({ rates: RATES }); press(DIFF); hoursKind(); press(DIFF); press('[data-open="sat"]'); press(now(SAME)); press(now(DIFF));
        type(String(MONEY.basic + 80));   // two days of it: two hours a day, at £20
        assert.match(el('#payCheckWhich').textContent, /Did you do 2 days of Peer Training\?/, 'premise');
        press('[data-do="peer"]');
        assert.deepEqual(pressed, ['peerPlus', 'peerPlus']);
        undo();
        assert.deepEqual(pressed, ['peerPlus', 'peerPlus', 'peerMinus', 'peerMinus']);
    });
    test('A HAND EDIT BEFORE A LATER CHANGE is not that change’s: its words and its Undo are there. The edit was read as made since, and both went as they were written', () => {
        openPage(); pass({ ...last, lumps: [{ k: 'hpp', amount: 240 }] });
        press('[data-do="add-hpp"]');                           // 1: a change with nothing to name at the end
        press(DIFF);                                            // 2: the bank said to differ, which takes its words down
        box('hppBannerTick').checked = false; pass(last);       // 3: the tick it made, taken off by hand
        hoursKind(); press(SAME); press(now(DIFF)); press('[data-do="codeno"]'); type('1100L'); press('[data-do="code"]');   // 4: the tax code, put right by the check
        assert.equal(val('taxCode'), '1100L', 'premise');
        assert.match(el('#payCheckBody').textContent, /The tax code is now 1100L\./);
        assert.ok(el('[data-do="undo"]'));
        undo();
        assert.deepEqual([val('taxCode'), box('hppBannerTick').checked], ['1257L', false], 'and it puts the code back, and leaves what was done by hand');
    });
    test('a change is said aloud; once a hand edit takes its words down, they are not left where a screen reader can still reach them', async () => {
        openPage(); walkTo('rdw'); press(now(DIFF)); type('5'); press('[data-do="theirs"]');
        await new Promise(r => setTimeout(r, 5));
        assert.match(el('#payCheckSay').textContent, /^Rest Day Working is now 5h, not 8h\. Is this the same on yours now\?$/, 'premise: heard');
        onPage('rdwH', '6');
        assert.deepEqual([el('#payCheckSay').textContent, el('[data-do="undo"]')], ['', null]);
    });
    test('…and a total answered takes the words and their Undo down: the answer is about the figure as it now is', () => {
        openPage(); walkTo('rdw'); press(now(DIFF)); type('5'); press('[data-do="theirs"]');
        assert.ok(el('[data-do="undo"]'), 'premise');
        press(DIFF);
        assert.equal(el('[data-do="undo"]'), null);
        assert.doesNotMatch(el('#payCheckBody').textContent, /Rest Day Working is now 5h/);
    });
});

describe('Undo is offered only while the page still holds what the check wrote', () => {
    const code = () => /** @type {any} */ (doc.getElementById('taxCode')).value;
    /** The code on the page found wrong by the check, and put right by it. */
    const wrongCode = () => {
        openPage(); press(DIFF); hoursKind(); press(SAME);
        press(now(DIFF)); press('[data-do="codeno"]'); type('1190l'); press('[data-do="code"]');
        assert.equal(code(), '1190L', 'premise');
        assert.match(el('#payCheckBody').textContent, /The tax code is now 1190L/);
    };
    test('nothing touched since: it puts the code back', () => {
        wrongCode(); press('[data-do="undo"]');
        assert.equal(code(), '1257L');
        assert.equal(el('[data-do="undo"]'), null);
    });
    test('the same thing spelt another way, or another box changed, is not a change', () => {
        wrongCode(); onPage('taxCode', ' 1190 L ');
        assert.ok(el('[data-do="undo"]'));
        onPage('priorHppActualInput', '200');
        assert.ok(el('[data-do="undo"]'));
    });
    test('a code typed since at the very same take-home stays theirs: no Undo to lose it by, and no words saying otherwise', () => {
        wrongCode(); onPage('taxCode', '1190T');
        assert.equal(el('[data-do="undo"]'), null);
        assert.doesNotMatch(/** @type {any} */ (doc.getElementById('payCheck')).textContent, /1190L/, 'in what is read out as well');
        assert.equal(code(), '1190T');
    });
    test('after a second change the first is still watched: a code typed since is never told as the check’s', () => {
        wrongCode(); press(DIFF); press('[data-again="total"]'); press(DIFF);
        for (let i = 0; i < 12 && el('.pck-line--now').dataset.line !== 'rdw'; i++) press(now(SAME));
        press(now(DIFF)); type('5'); press('[data-do="theirs"]');
        assert.ok(el('[data-do="undo"]'), 'premise: the hours can be undone');
        onPage('taxCode', '1190T'); press(SAME);
        assert.match(ending(), /matches/, 'premise: at the end');
        assert.doesNotMatch(ending(), /tax code/i, 'the list of what was changed is the check’s own');
    });
});

describe('a payslip with no Hours column', () => {
    /** To the rest day worked, on that payslip, said to differ. */
    const toMoney = () => { openPage(); press(DIFF); press('[data-do="plain"]'); walkTo('rdw'); press(now(DIFF)); };
    test('the £ typed is worked back into hours at that line’s own rate, and the page takes the hours', () => {
        toMoney();                                                      // the page has 8h, at £10 an hour here
        type('55');
        assert.match(el('#payCheckWhich').textContent.replace(/\s+/g, ' '), /Payslip: 5h 30m.*Mine: 8h/);
        press('[data-do="theirs"]');
        assert.deepEqual(['rdwH', 'rdwM'].map(id => Number(/** @type {any} */ (doc.getElementById(id)).value)), [5, 30]);
    });
    test('the page’s own money back again is pence out, not hours: count it as the same', () => {
        toMoney(); type('80.02');
        assert.match(el('#payCheckWhich').textContent, /comes to the same hours as this page.*Count it as the same/s);
    });
    // THE AUDIT, 29 DEC 2026: "-12.50" on an hours line, money taken OFF, was read as £12.50 of pay and offered as 1h 15m to change the page to.
    test('a minus before an hours line’s £ is never read as pay: nothing is offered while it is typed, and it is said not to read once the box is left', async () => {
        toMoney(); type('-12.50');
        assert.equal(el('#payCheckWhich').textContent, '');
        el('#payCheckIn').dispatchEvent(new win.Event('change', { bubbles: true })); await new Promise(r => setTimeout(r, 5));
        assert.match(el('#payCheckWhich').textContent, /⚠ Type the amount/);
        assert.equal(el('[data-do="theirs"]'), null);
        type('12.50');
        assert.match(el('#payCheckWhich').textContent.replace(/\s+/g, ' '), /Payslip: 1h 15m.*Mine: 8h/, 'without it, it is the £ the line paid');
    });
    // THE AUDIT, 29 DEC 2026: "Not there? … If yours has one, choose Same." stood under a line with no Same to choose: one they had just said IS on theirs.
    test('the hint about “Other” stands only beside a Same to choose: never under a line this page has none of', () => {
        openPage(); press(DIFF); press('[data-do="plain"]'); press(now(DIFF));   // the pay before tax differs: each pay line in turn
        for (let i = 0; i < 12 && el(now(SAME)); i++) press(now(SAME));
        assert.match(el('.pck-tile').textContent, /Yours has a line that isn’t here/, 'premise: every line the same, so one is missing from this page');
        press('[data-extra="sun"]');
        assert.deepEqual([el('.pck-line--now').dataset.line, el(now(SAME)), !!el('#payCheckIn')], ['sun', null, true], 'premise: no Same on a line this page has none of');
        assert.doesNotMatch(el('.pck-line--now').textContent, /choose Same|Not there\?/);
        assert.equal(el('#payCheckIn').getAttribute('aria-describedby'), null, 'and the box is not described by a hint that is not there');
    });
    test('…and where this page has the line, the hint and the Same it speaks of are both there', () => {
        toMoney();
        assert.match(el('.pck-line--now').textContent, /Not there\? A full payslip adds some lines together as “Other”\. If yours has one, choose Same\./);
        assert.ok(el(now(SAME)));
    });
    test('it is asked once: the next payslip looked at knows, Start again keeps it, it is changed where it was the wrong answer, and a payslip whose entries are cleared asks again', () => {
        openPage(); press(DIFF);
        assert.ok(el('[data-do="plain"]') && el('[data-do="hours"]'), 'premise: asked');
        press('[data-do="plain"]');
        pass({ key: '2026-11-20' }); press(DIFF);
        assert.equal(el('.pck-line--now').dataset.line, 'total');
        assert.match(el('#payCheckBody').textContent, /NET PAY/);
        // Start again begins the ANSWERS again. Which payslip theirs is has not changed, and is not asked a second time.
        press('[data-do="restart"]'); press(DIFF);
        assert.equal(el('.pck-line--now').dataset.line, 'total');
        assert.match(el('#payCheckBody').textContent, /NET PAY/);
        press('[data-do="hours"]');
        assert.match(el('#payCheckBody').textContent, /Pay And Allowance Totals/, 'and changed where it was the wrong answer');
        card.forget('2026-11-20'); pass({ key: '2026-11-20' }); press(DIFF);
        assert.ok(el('[data-do="plain"]') && el('[data-do="hours"]'), 'cleared, it asks again: on a shared device the next person’s may be the other');
    });
});

describe('the box and the cards it opens', () => {
    test('its hint is its own, not the folded card’s line: one id, twice, read the wrong one out', () => {
        pass(); toRdw();
        const id = el('#payCheckIn').getAttribute('aria-describedby');
        assert.equal(doc.querySelectorAll(`#${id}`).length, 1);
        assert.match(/** @type {any} */ (doc.getElementById(id)).textContent, /Add them together/);
    });
    test('a slipped decimal point is said at once, before the box is left', () => {
        pass(); toRdw(); type('825');
        assert.match(el('#payCheckWhich').textContent, /Type the hours as your payslip prints them, for example 8\.25/);
        assert.equal(el('#payCheckIn').getAttribute('aria-invalid'), 'true');
        type('8.25');
        assert.ok(el('[data-do="theirs"]') && !el('#payCheckIn').hasAttribute('aria-invalid'));
    });
    // WHICH BOX, AND WHY (WCAG 3.3.1). The words under the box were once only words: a screen reader said "invalid entry" and nothing of what to type, and
    // a keyboard was never told they had appeared. A browser cannot say what was heard; e2e/screen-reader.spec.js listens to the same line on the real page.
    /** Leave the box, as a finger or Tab does. */
    const leave = () => el('#payCheckIn').dispatchEvent(new win.Event('change', { bubbles: true }));
    /** What a screen reader has been told, once anything set speaking has been written (status-text.js → speakAfterMount). */
    const heard = async () => { await new Promise(r => setTimeout(r, 5)); return el('#payCheckSay').textContent; };
    const about = () => el('#payCheckIn').getAttribute('aria-describedby');
    const UNREAD = 'Type the hours as your payslip prints them, for example 8.25';
    /** Each time the question in hand is brought into view, from now on. */
    const brought = () => { /** @type {string[]} */ const seen = []; win.HTMLElement.prototype.scrollIntoView = function scrollIntoView() { if (this.ownerDocument === doc) seen.push(this.className); }; return seen; };   // this page's: an earlier test's timer can still be running
    const soon = () => new Promise(r => setTimeout(r, 330));
    // THE AUDIT, 29 DEC 2026: the keyboard goes down and the question comes back into view, 300 ms on. It came back from under somebody who had gone to another box of the page.
    test('the box left, the question it covered comes back into view a moment later', async () => {
        pass(); toRdw(); type('5');
        const seen = brought(); leave();
        assert.deepEqual(seen, [], 'not at once: a tap on an answer leaves the box first');
        await soon();
        assert.equal(seen.length, 1);
    });
    // MEASURED ON SIX PHONES, 29 DEC 2026: after a change the question came to the screen's top edge, and the note over it was just out of sight above, on three of them.
    // The note says what the page has just changed, and has the only Undo.
    test('after a change, the note over the question comes into view WITH it where the two fit the screen; the question alone where they cannot', () => {
        pass(); toRdw(); type('5');
        /** As a browser lays them out: the note above the top of a screen with 640px over the take-home bar, the question's foot at `foot`. @param {number} foot */
        const laid = foot => {
            /** @type {any} */ (globalThis).getComputedStyle = () => ({ scrollMarginTop: '16px' }); win.innerHeight = 692;
            Object.defineProperty(doc.getElementById('stickyTotal'), 'offsetHeight', { value: 52, configurable: true });
            win.HTMLElement.prototype.getBoundingClientRect = function rect() { return this.classList.contains('pck-lead') ? { top: -40, bottom: -4 } : { top: 60, bottom: foot }; };
        };
        laid(584);                                                      // 584 + 40 + 16 = 640: it fits, to the pixel
        let seen = brought(); press('[data-do="theirs"]');
        assert.deepEqual([el('.pck-lead [data-do="undo"]') !== null, seen], [true, ['pck-lead']], 'the note, which brings the question under it');
        press('[data-do="undo"]'); type('5');
        laid(585);                                                      // one pixel more than the screen holds
        seen = brought(); press('[data-do="theirs"]');
        assert.deepEqual([seen.length, seen.includes('pck-lead')], [1, false], 'the question alone, as before: never a question pushed under the bar for its note');
        // A note already on the screen, with its air: nothing is moved for it.
        press('[data-do="undo"]'); type('5'); laid(300);
        win.HTMLElement.prototype.getBoundingClientRect = function rect() { return this.classList.contains('pck-lead') ? { top: 16, bottom: 52 } : { top: 112, bottom: 300 }; };
        seen = brought(); press('[data-do="theirs"]');
        assert.deepEqual([seen.length, seen.includes('pck-lead')], [1, false]);
    });
    test('…never under a finger: an answer pressed in that moment stops it', async () => {
        pass(); toRdw(); type('5'); leave();
        press('[data-do="theirs"]');
        const seen = brought(); await soon();
        assert.deepEqual(seen, []);
    });
    test('…nor once they have gone to another box or button of the page: it would be scrolled out from under them', async () => {
        pass(); toRdw(); type('5');
        const seen = brought(); leave(); /** @type {any} */ (doc.getElementById('otH')).focus();
        await soon();
        assert.deepEqual(seen, [], 'the focus is in another box');
        // Safari gives a pressed button no focus to say so: the press itself does.
        el('#payCheckIn').focus(); leave(); /** @type {any} */ (doc.getElementById('otH')).dispatchEvent(new win.Event('pointerdown', { bubbles: true }));
        await soon();
        assert.deepEqual(seen, [], 'a control of the page was pressed');
        el('#payCheckIn').dispatchEvent(new win.Event('pointerdown', { bubbles: true })); leave();
        await soon();
        assert.equal(seen.length, 1, 'back in the card, it comes into view again');
    });
    test('the focus goes to the box to type in — but never to a box under a finger, where its keyboard would cover the question', () => {
        pass(); toRdw();
        assert.equal(doc.activeElement?.id, 'payCheckIn');
        /** @type {any} */ (globalThis).matchMedia = () => ({ matches: true });   // (pointer: coarse)
        press('[data-do="restart"]'); toRdw();
        assert.equal(doc.activeElement, el(now(DIFF)), 'the answer just given, on the line itself');
    });
    test('a redraw nobody asked for gives the focus back to where it was', () => {
        pass(); toRdw();
        el(now(SAME)).focus();
        pass({ days: [RDW] });   // the calendar's days arrive, and the line is drawn again with its weeks
        assert.ok(el('.pck-weeks'), 'premise: drawn again');
        assert.equal(doc.activeElement, el(now(SAME)));
    });
    test('why a figure cannot be read is the box’s own description, before its hint, and is said aloud once: never by a pass that only draws it again', async () => {
        pass(); toRdw(); type('8..25');
        assert.deepEqual([about(), await heard()], ['payCheckInHint', ''], 'nothing while it is typed');
        leave();
        assert.equal(about(), 'payCheckWhy payCheckInHint');
        assert.equal(doc.querySelectorAll('#payCheckWhy').length, 1);
        assert.equal(el('#payCheckWhich #payCheckWhy').textContent, `⚠ ${UNREAD}`);
        assert.equal(await heard(), UNREAD, 'without its mark');
        el('#payCheckSay').textContent = 'the last thing said';   // anything said again would take its place
        pass({ figuresOn: () => ({ money: { ...MONEY, basic: 2900 }, hours: HOURS }) });   // the page worked out again, and the card is drawn again
        assert.deepEqual([about(), el('#payCheckIn').getAttribute('aria-invalid'), el('#payCheckIn').value], ['payCheckWhy payCheckInHint', 'true', '8..25'], 'the new box says it too');
        assert.equal(await heard(), 'the last thing said');
        type('8.25');
        assert.deepEqual([about(), el('#payCheckIn').hasAttribute('aria-invalid'), el('#payCheckWhy')], ['payCheckInHint', false, null]);
    });
    test('put right, the words are taken back, heard or not yet; and when the text they were about goes, or the box does', async () => {
        openPage(); toRdw(); type('abc'); leave();
        assert.equal(await heard(), UNREAD, 'premise');
        type('8.25');
        assert.equal(await heard(), '', 'a screen reader can still reach the line: it no longer says the box is wrong');
        type('abc'); leave(); type('8.25');
        assert.equal(await heard(), '', 'put right before it was heard: never said');
        type('abc'); leave(); press('[data-do="none"]');
        assert.match(await heard(), /^Which is right\? It’s most often a slip in your calendar or on this page/, '“It’s not there” was the answer: the warning has gone, and what is said is the question its two answers are for');
        type('abc'); leave();
        assert.equal(await heard(), UNREAD, 'premise: said again, once it is there again');
        press(now(SAME));
        assert.deepEqual([el('#payCheckIn'), await heard()], [null, ''], 'the line was the same after all: the box has gone');
    });
    // THE AUDIT, 29 DEC 2026: hours on neither the payslip nor the page were to be typed "as your payslip prints them, for example 8.25", under a hint that gave 8 and 7:30.
    test('hours that are missing altogether are asked for as the hint asks, not as a payslip prints them', async () => {
        openPage(); press(SAME); press('[data-do="more"]'); press('[data-missing="rdw"]');
        assert.match(el('#payCheckInHint').textContent, /For example 8, or 7:30/, 'premise: the hint');
        type('abc'); leave();
        assert.equal(el('#payCheckWhy').textContent, '⚠ Type the missing hours, for example 8, or 7:30');
        assert.equal(await heard(), 'Type the missing hours, for example 8, or 7:30');
    });
    // THE AUDIT, 29 DEC 2026: two answers put the focus on a button BELOW the words they had just brought, and nothing said those words.
    test('“It’s not there” puts the focus on an answer, so the question over the two answers is said', async () => {
        openPage(); toRdw(); press('[data-do="none"]');
        assert.equal(doc.activeElement?.dataset.do, 'mine', 'premise: the focus is past the question');
        assert.equal(await heard(), 'Which is right? It’s most often a slip in your calendar or on this page, so check the days you worked first. If they’re right, choose Mine.');
    });
    test('“Yes, 1257L” puts the focus on the next button, so what the answer means is said', async () => {
        pass({ ytd: { copy: '', from: '', next: true } }); press(DIFF); hoursKind(); press(SAME); press(now(DIFF));
        assert.match(el('.pck-help').textContent, /Is it 1257L\? It can be printed “1257L\s\/\s0”\./, 'premise: asked, and as the payslip prints it');
        press('[data-do="codeyes"]');
        assert.equal(doc.activeElement?.dataset.do, 'ytd', 'premise: the focus is past the words');
        assert.equal(await heard(), 'The code is right, so it’s only how payroll worked your tax out, over your whole year so far. Copy this payslip’s Year to Date figures, and your next estimate will be closer.');
    });
    // THE AUDIT, 29 DEC 2026 (found by e2e/paycalc-ytd.spec.js): what is said is a copy of the screen's words, kept in a line a screen reader can still reach. The payslip
    // the Year to Date figures came from was changed in its own card, the answer on screen became another, and the old one was still there to be read under it.
    test('…and what was said off the screen is taken back once the screen has other words there; drawn again unchanged, it stays', async () => {
        const from = { copy: '', from: '25 Sep', next: false };
        pass({ ytd: from }); press(DIFF); hoursKind(); press(SAME); press(now(DIFF)); press('[data-do="codeyes"]');
        const said = 'The code is right. This estimate counts your Year to Date figures as copied from your 25 Sep payslip, so check they came from that one.';
        assert.equal(await heard(), said, 'premise: said');
        pass({ ytd: from });                                               // a pass that changes nothing on screen: a save, a tick elsewhere on the page
        assert.equal(await heard(), said, 'still what the screen says, so still there');
        pass({ ytd: { copy: '', from: '', next: true } });                 // another payslip chosen for the figures, in their own card
        assert.match(el('.pck-help').textContent, /^The code is right, so it’s only how payroll worked your tax out/, 'premise: the screen has another answer');
        assert.equal(await heard(), '', 'the old answer has gone from the line as well');
    });
    test('…an ending’s heading too: said as it is reached, gone once they start again, and said again when it is reached again', async () => {
        openPage(); press(SAME);
        const head = el('.pck-tile h3').textContent.replace(/^✓ /, '');
        assert.deepEqual([head.length > 10, await heard()], [true, head], 'premise: the ending’s heading is said');
        press('[data-do="restart"]');
        assert.deepEqual([el('.pck-tile h3'), await heard()], [null, ''], 'the ending has gone, and so has what was said of it');
        press(SAME); assert.equal(await heard(), head);
    });
    test('…but only its own words: what was said after them is not taken back with them', async () => {
        openPage(); walkTo('rdw'); press(now(DIFF)); type('5'); press('[data-do="mine"]');
        for (let i = 0; i < 14 && el(now(SAME)); i++) press(now(SAME));
        assert.deepEqual([!!el('[data-do="copy"]'), await heard()], [true, el('.pck-tile h3').textContent], 'premise: the ending that offers the note, its heading said');
        press('[data-do="copy"]');                                         // nothing to copy with here, and it says so
        assert.equal(await heard(), 'Couldn’t copy', 'premise');
        press('[data-do="restart"]');
        assert.deepEqual([el('.pck-tile h3'), await heard()], [null, 'Couldn’t copy'], 'the heading has gone from the screen; the last thing said was not the heading');
    });
    test('…and under the box: the question said goes once what is typed brings another answer there, and not before', async () => {
        openPage(); toRdw(); press('[data-do="none"]');
        const asked = await heard();
        assert.match(asked, /^Which is right\?/, 'premise: said');
        type('5');
        assert.deepEqual([/Which is right\?/.test(el('#payCheckWhich').textContent), await heard()], [true, asked], 'other hours, the same question: still what the screen says');
        type('8');
        assert.deepEqual([/Which is right\?/.test(el('#payCheckWhich').textContent), await heard()], [false, ''], 'the page’s own hours: the question has gone, from the line too');
    });
    test('…and with no payslip in hand the card is emptied, and what was said of it goes with it', async () => {
        openPage(); press(SAME);
        assert.ok((await heard()).length > 10, 'premise: the ending’s heading is said');
        pass({ inHand: false });
        assert.deepEqual([el('#payCheckBody').textContent, await heard()], ['', '']);
    });
    // THE AUDIT, 29 DEC 2026: the owner's order, tax code before Year to Date advice, held on the Tax line and not at the end. Fold the line shut on "Is it 1257L?",
    // answer the next, and the end said to copy the Year to Date figures. With a code that is out, those make the next estimate worse.
    test('the Tax line folded shut on its question: the end sends them back to it, and never to the Year to Date figures first', async () => {
        pass({ ytd: { copy: '', from: '', next: true } }); press(DIFF); hoursKind(); press(SAME); press(now(DIFF));
        assert.ok(el('[data-do="codeyes"]'), 'premise: the code is asked about');
        press('button.pck-row[data-open="tax"]');                          // folded shut, unanswered
        press(now(SAME));                                                   // National Insurance
        assert.match(ending(), /The difference is the tax\. It’s most often the Tax Code, so check that first\./);
        assert.deepEqual([el('[data-do="ytd"]'), /Year to Date/.test(ending())], [null, false], 'nothing about the figures until the code is answered');
        press('[data-do="tocode"]');
        assert.deepEqual([el('.pck-line--now').dataset.line, doc.activeElement?.dataset.do], ['tax', 'codeyes'], 'the Tax line, open at its question, the focus on its first answer');
        assert.equal(await heard(), 'Check the Tax Code first. It’s in the middle of your payslip, under Tax Details. Is it 1257L? It can be printed “1257L / 0”.');
        press('[data-do="codeyes"]'); press('[data-do="next"]');
        assert.match(ending(), /The difference is the tax\. Copy this payslip’s Year to Date figures, and your next estimate will be closer\./, 'answered, the figures are the next step');
        assert.ok(el('[data-do="ytd"]') && !el('[data-do="tocode"]'));
    });
    test('…and a code this page does not recognise is sent there too', () => {
        pass({ code: 'OT', recognised: false, ytd: { copy: '', from: '', next: true } }); press(DIFF); hoursKind(); press(SAME); press(now(DIFF));
        press('button.pck-row[data-open="tax"]'); press(now(SAME));
        assert.match(ending(), /It’s most often the Tax Code, so check that first\./); assert.equal(el('[data-do="ytd"]'), null);
        press('[data-do="tocode"]');
        assert.match(el('.pck-line--now').textContent, /isn’t one the calculator recognises/);
    });
    test('an answer’s own words are said after it, not the box’s', async () => {
        openPage(); toRdw(); type('abc'); leave(); type('5'); press('[data-do="theirs"]');
        assert.match(await heard(), /^Rest Day Working is now 5h, not 8h\./);
    });
    test('…and only its own words: what anything else has said since is not taken back with them', async () => {
        // No button that speaks stands beside a box today: every answer draws the card, which takes the words back, and then speaks. Were one to (Copy does
        // not redraw), its words must outlive the box being put right. So one is stood there.
        openPage(); toRdw(); type('abc'); leave();
        el('#payCheckWhich').insertAdjacentHTML('beforebegin', '<button type="button" data-do="copy">Copy</button>');
        press('[data-do="copy"]'); type('8.25');
        assert.equal(await heard(), 'Couldn’t copy', 'nothing to copy with here: said last, and still said');
    });
    test('a tax code is not called unknown while it is typed: “1257” is four fifths of one. Left unknown, it is said of the box in the page’s plain words', async () => {
        openPage(); press(DIFF); hoursKind(); press(SAME); press(now(DIFF)); press('[data-do="codeno"]');
        assert.equal(el('#payCheckWhich').innerHTML, '', 'an empty box offers nothing: it would read as the standard code');
        for (const half of ['1', '12', '125', '1257']) { type(half); assert.equal(el('#payCheckWhich').innerHTML, '', `“${half}” is on its way to a code`); }
        leave();
        assert.equal(el('#payCheckWhy').textContent, 'That isn’t a tax code this page knows. Most look like 1257L.');
        assert.deepEqual([el('#payCheckWhy').className, el('#payCheckIn').hasAttribute('aria-invalid'), about()], ['', false, 'payCheckWhy'], 'not the red of a typing slip: the page may be the one that does not know it');
        assert.equal(await heard(), 'That isn’t a tax code this page knows. Most look like 1257L.');
        type('1190L');
        assert.ok(el('[data-do="code"]')); assert.deepEqual([el('#payCheckWhy'), about(), await heard()], [null, null, '']);
    });
    /** The page as it hands its code to the check: read by the one reader, so "1257L/0" in Your Settings is 1257L (paycalc-calc.js → computeTax's `code`). @param {string} code what Your Settings hold */
    const pageWithCode = code => {
        const box = /** @type {any} */ (doc.getElementById('taxCode')), read = () => pass({ code: readTaxCode(box.value).code });
        box.value = code; doc.addEventListener('input', e => { if (!/** @type {any} */ (e.target).closest('#payCheck')) read(); }); read();
        press(DIFF); hoursKind(); press(SAME); press(now(DIFF)); press('[data-do="codeno"]');
        return box;
    };
    test('a tax code typed as the payslip prints it, “1257L / 0”, is this page’s own 1257L: said so, nothing offers to change it, and counted as the same the check goes on', () => {
        const box = pageWithCode('1257L');
        for (const [typed, words] of [['1257L / 0', 'That’s the same Tax Code as this page: the “/ 0” after it changes nothing.'], ['1257l', 'That’s the same Tax Code as this page.'], [' 1257L/0 ', 'That’s the same Tax Code as this page: the “/ 0” after it changes nothing.']]) {
            type(typed);
            assert.deepEqual([el('#payCheckWhich p').textContent, el('#payCheckWhich button').textContent, el('#payCheckWhich button').dataset.do, el('[data-do="code"]')], [words, 'Count it as the same', 'codeyes', null], typed);
        }
        press('[data-do="codeyes"]');
        assert.match(el('.pck-line--now').textContent, /The code is right/);
        assert.deepEqual([box.value, el('[data-do="codeyes"]'), el('#payCheckIn'), /The tax code is now/.test(el('#payCheckBody').textContent)], ['1257L', null, null, false], 'nothing was changed, and nothing says it was');
    });
    test('another code typed with the “/ 0” is saved without it, and is not asked about again as a code this page does not have', () => {
        const box = pageWithCode('1190L');
        type('1257L / 0');
        assert.deepEqual([el('[data-do="code"]').textContent, el('[data-do="codeyes"]')], ['Use 1257LChanges the Tax Code in Your Settings', null]);
        press('[data-do="code"]');
        assert.equal(box.value, '1257L', 'Your Settings hold the code, not the payslip’s print of it');
        assert.match(el('#payCheckBody').textContent, /The tax code is now 1257L\./);
        assert.deepEqual([el('[data-do="codeyes"]'), el('[data-do="codeno"]'), /The code is right/.test(el('.pck-line--now').textContent)], [null, null, true], 'the code just typed is the code: “Is it 1257L?” is not asked again');
        press('[data-do="undo"]');
        assert.equal(box.value, '1190L');
    });
    test('a bare “/0” is no code, whatever the standard one is; and a week 1 code typed another way round is still the page’s own', () => {
        const box = pageWithCode('1257L M1');
        for (const none of ['/0', ' / 0 ']) { type(none); assert.equal(el('#payCheckWhich').innerHTML, '', `“${none}” offers nothing`); }
        leave();
        assert.equal(el('#payCheckWhy').textContent, 'That isn’t a tax code this page knows. Most look like 1257L.');
        for (const same of ['1257L M1', '1257l/m1', '1257L-M1']) { type(same); assert.equal(el('#payCheckWhich p').textContent, 'That’s the same Tax Code as this page.', same); }
        type('1257L');
        assert.equal(el('[data-do="code"]').textContent, 'Use 1257LChanges the Tax Code in Your Settings', 'without its week 1 marker it is another code');
        assert.equal(box.value, '1257L M1');
    });
    test('an amount no student loan plan takes is said of its box too, once it is left', async () => {
        const takes = (/** @type {any} */ _s, /** @type {any} */ _l, /** @type {any} */ _r, /** @type {{ plan: string, pg: boolean }} */ l) => (/** @type {Record<string, number>} */ ({ plan1: 86, plan2: 64 })[l.plan] ?? 0) + (l.pg ? 40 : 0);
        pass({ loan: { on: { plan: 'none', pg: false }, stopped: '', takes } }); press(DIFF); hoursKind(); press(SAME);
        for (let i = 0; i < 4 && !el('[data-extra="sl"]'); i++) press(now(SAME));   // tax, then National Insurance
        press('[data-extra="sl"]');
        type('99');
        assert.deepEqual([el('#payCheckWhich').innerHTML, about()], ['', 'payCheckInHint'], 'half an amount is no plan’s');
        leave();
        assert.equal(el('#payCheckWhy').textContent, 'No plan takes that from the pay on this page, so check the amount.');
        assert.deepEqual([about(), el('#payCheckIn').hasAttribute('aria-invalid'), el('#payCheckWhy').className], ['payCheckWhy payCheckInHint', false, '']);
        assert.equal(await heard(), 'No plan takes that from the pay on this page, so check the amount.');
        type('86');
        assert.match(el('#payCheckWhich').textContent, /That’s what Plan.1 takes/); assert.deepEqual([about(), await heard()], ['payCheckInHint', '']);
    });
    test('the folded card’s tick is drawn, not read out, as every other card’s is; a line with no mark is plain words', () => {
        const hint = () => el('#payCheckHint');
        openPage();
        assert.deepEqual([hint().textContent, hint().children.length], ['Got this payslip? See if it matches', 0]);
        press(SAME);
        assert.equal(hint().textContent, '✓ It matches', 'what is drawn is unchanged');
        assert.deepEqual([hint().children.length, hint().firstElementChild.getAttribute('aria-hidden'), hint().firstElementChild.textContent], [1, 'true', '✓']);
        press('[data-do="restart"]');
        assert.deepEqual([hint().textContent, hint().children.length], ['Got this payslip? See if it matches', 0]);
    });
    // THE AUDIT, 29 DEC 2026: "change it there" named nothing, and the button opened Your Settings at Grade.
    test('a pension line on a payslip, and Your Settings say not in the scheme: the tick is named by its own words, and the button opens Your Settings on it', () => {
        const label = /** @type {any} */ (doc.querySelector('label[for="pensionOptOutCheck"], label:has(#pensionOptOutCheck)'));
        assert.match(label.textContent.replace(/\s+/g, ' '), /I’m not in the pension scheme/, 'premise: the page’s own words for the tick');
        /** @type {any} */ (doc.getElementById('pensionAmt')).disabled = true;   // how the page shows it (paycalc-pension.js): the card reads the box
        pass(); press(DIFF); hoursKind(); press(now(DIFF));
        for (let i = 0; i < 12 && el('.pck-line--now') && el('.pck-line--now').dataset.line !== 'pension'; i++) press(now(SAME));
        press(now(DIFF));
        assert.match(el('.pck-line--now').textContent, /Your Settings say you’re not in the pension scheme\. If your payslip has this line, untick “I’m not in the pension scheme” there\./);
        assert.deepEqual([el('.pck-line--now [data-do="optout"]')?.textContent, el('.pck-line--now [data-do="settings"]')], ['Open Your Settings', null], 'its own way in, to the tick (a browser presses it: e2e/paycalc-check.spec.js)');
    });
    test('every card it opens is one on the page, with the focus on a thing that is there', async () => {
        const src = readFileSync(new URL('../paycalc-check-card.js', import.meta.url), 'utf8'), calls = [...src.matchAll(/openCard\('(\w+)', '(\w+)', '(\w+)'(?:, \{ focusId: '(\w+)' \})?\)/g)];
        assert.equal(calls.length, 6);
        for (const [all, card_, body, toggle, focus] of calls) {
            for (const id of [card_, body, toggle]) assert.ok(doc.getElementById(id), id);
            assert.ok(focus && doc.getElementById(focus.replace(/Trigger$/, '')), `${all}: the focus stays behind, and the next Tab jumps back`);
        }
    });
});
