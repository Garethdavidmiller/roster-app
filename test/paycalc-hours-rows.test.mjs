// @ts-check
// @lane unit
/**
 * paycalc-hours-rows.test.mjs — the seven Hours rows of the payslip on screen (paycalc-hours-rows.js), on the page's own markup: what a row holds, whose
 * it is, the gold that only shows it, the note that tells it again, and that NO OTHER FILE touches one of their boxes. What the listeners do with a
 * keystroke is paycalc-hours-inputs.test.mjs's, each save's and window's part paycalc-payslip-saving.test.mjs's, and the calendar's side
 * paycalc-roster-hint.test.mjs's; e2e/paycalc-random-steps.spec.js drives the lot. Figures invented.
 */
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';
import { domFrom, installDom } from './fake-dom.mjs';

const { store } = installMemoryStorage();
const { anyRowHours, capRow, edgeRows, fillRow, forgetOwners, giveRow, holdMinutes, isCalendars, isTouched, noneFromCalendar, noteSavedOwners, ownersNow, paintRowWarnings,
    previewSplit, putOwners, readOwners, rowFigure, rowHasText, rowHours, rowSaysNone, rowText, showRow, snapKey, splitRow, typeRow } = await import('../paycalc-hours-rows.js');
const { HM_PAIRS } = await import('../paycalc-format.js');
const { HOURS_UNREADABLE, MINUTES_UNREADABLE } = await import('../paycalc-inputs.js');
const { periodKey } = await import('../paycalc-migrations.js');

const ROOT = new URL('../', import.meta.url), read = (/** @type {string} */ f) => readFileSync(new URL(f, ROOT), 'utf8');
const BODY = /<body[^>]*>([\s\S]*)<\/body>/.exec(read('paycalc.html'))?.[1] ?? '';
/** @type {Document} */ let doc; /** @type {() => void} */ let restore;
const $ = (/** @type {string} */ id) => /** @type {any} */ (doc.getElementById(id));
const IDS = HM_PAIRS.flatMap(hm => [hm.hId, hm.mId]), CATS = HM_PAIRS.map(hm => hm.cat);
const golds = () => IDS.filter(id => $(id).classList.contains('roster-suggested'));
const show = (/** @type {Record<string, string>} */ o) => { for (const [id, v] of Object.entries(o)) $(id).value = v; };
const row = (/** @type {string} */ h, m = '', cat = 'rdw') => show({ [`${cat}H`]: h, [`${cat}M`]: m });
beforeEach(() => {
    store.clear();
    const d = domFrom(BODY); doc = d.document; restore = installDom(d.document, d.window);
    for (const id of IDS) $(id).value = '';
    forgetOwners();
});
afterEach(() => restore());

describe('what a row holds', () => {
    // "7.5" is split on leaving the box, but every keystroke before that prices, and a save stored 7h (72-hour review). A decimal comma is a decimal point
    // (Oct 2026), a clock time a clock time (Nov 2026), and a separator alone leaves the minutes standing (Dec 2026).
    test('it is read as leaving the box will write it, the minutes replaced', () => {
        for (const [h, m, want] of /** @type {[string, string, [number, number]][]} */ ([['7.5', '', [7, 30]], ['7.5', '15', [7, 30]], ['7.999', '', [8, 0]], ['8', '45', [8, 45]], ['7,5', '', [7, 30]],
            ['7:30', '15', [7, 30]], ['.', '30', [0, 30]], ['8.', '30', [8, 30]], ['8,', '30', [8, 30]], ['8:', '30', [8, 30]], ['0.', '30', [0, 30]], ['', '', [0, 0]], ['-2.5', '', [0, 0]]])) {
            row(h, m);
            assert.deepEqual(rowFigure('rdw'), { h: want[0], m: want[1] }, `"${h}" and "${m}"`);
            assert.equal(rowHours('rdw'), want[0] + want[1] / 60);
        }
    });
    // "7 30", "7h30" and "1e3" fell to parseInt: 7, 7 and 1 hours priced and stored while the box showed the text (owner, 16 Dec 2026).
    test('text that cannot be read prices nothing, never a part of it, and the other box still reads', () => {
        for (const h of ['7 30', '7h30', '1e3', '-5', '7.5.3']) { row(h, '15'); assert.deepEqual(rowFigure('rdw'), { h: 0, m: 15 }, h); }
        for (const m of ['3O', 'O5', '-5', '1.', '1e']) { row('7', m); assert.deepEqual(rowFigure('rdw'), { h: 7, m: 0 }, m); }
    });
    test('a typed 0 says none; a blank row, and the page\'s own "00", say nothing', () => {
        for (const [h, m, none, text] of /** @type {[string, string, boolean, boolean][]} */ ([['0', '', true, true], ['0', '00', true, true], ['', '0', true, true], ['', '', false, false], ['', '00', false, true],
            ['.', '', false, true], ['0', '30', false, true], ['7h', '', false, true], [' ', ' ', false, false]])) {
            row(h, m);
            assert.deepEqual([rowSaysNone('rdw'), rowHasText('rdw')], [none, text], `"${h}" and "${m}"`);
        }
        row('0', '00'); assert.equal(anyRowHours(), false);
        show({ boxM: '15' }); assert.equal(anyRowHours(), true, 'any of the seven');
    });
    test('minutes past 59 are held at 59, and nothing else is written over', () => {
        for (const [typed, held] of [['75', '59'], ['30', '30'], ['05', '05'], ['', '']]) { row('7', typed); holdMinutes('rdw'); assert.equal(rowText('rdw').m, held); }
    });
});

describe('written by the page, both boxes at once', () => {
    test('a calendar figure is the calendar\'s, one it has none for is nobody\'s, and a saved one waits for the note', () => {
        fillRow('rdw', 8, 0);
        assert.deepEqual([rowText('rdw'), isCalendars('rdw')], [{ h: '8', m: '00' }, true]);
        fillRow('rdw', 0, 30);
        assert.deepEqual(rowText('rdw'), { h: '', m: '30' }, 'a 0 in that box is one somebody typed');
        noneFromCalendar('rdw');
        assert.deepEqual([rowText('rdw'), isCalendars('rdw'), isTouched('rdw')], [{ h: '', m: '' }, false, false]);
        for (const [saved, h, m] of /** @type {[any, string, string][]} */ ([[{ rdwH: 8, rdwM: 5 }, '8', '05'], [{ rdwH: 8, rdwM: 0 }, '8', ''], [{ rdwH: 0, rdwM: 0 }, '', ''], [{ rdwH: 0, rdwNone: true }, '0', ''], [{}, '', '']])) {
            showRow('rdw', saved); assert.deepEqual(rowText('rdw'), { h, m }, JSON.stringify(saved));
        }
        giveRow('sat', 'calendar'); capRow('sat', 35);
        assert.deepEqual([rowText('sat'), isCalendars('sat')], [{ h: '35', m: '00' }, true]);
    });
    test('a figure typed by the page meets the keystroke\'s own listeners, with both boxes written first', () => {
        /** @type {any[]} */ const heard = [];
        $('hoursCard').addEventListener('input', (/** @type {any} */ e) => heard.push([e.target.id, rowText('rdw')]));
        row('7', '30'); typeRow('rdw', '0', '');
        assert.deepEqual(heard, [['rdwH', { h: '0', m: '' }]], '0 beside the old 30 minutes was saved on the way');
    });
    test('"7.5" left in the box is 7 hrs 30 mins, and to be saved; a whole number is neither', () => {
        row('7.5'); previewSplit('rdw');
        const hint = $('rdwH').closest('.hhmm-wrap').parentElement.querySelector('.hhmm-dec-hint');
        assert.deepEqual([hint.textContent, hint.hidden], ['= 7h 30m', false]);
        assert.deepEqual([splitRow('rdw'), rowText('rdw'), hint.hidden], [true, { h: '7', m: '30' }, true]);
        row('8:00', '15'); assert.deepEqual([splitRow('rdw'), rowText('rdw')], [true, { h: '8', m: '' }]);
        for (const h of ['8', '', '7h30']) { row(h, '15'); assert.deepEqual([splitRow('rdw'), rowText('rdw')], [false, { h, m: '15' }]); }
        for (const [h, hidden] of /** @type {[string, boolean][]} */ ([['7,5', false], ['7:30', false], ['8', true], ['7.5.3', true]])) { row(h); previewSplit('rdw'); assert.equal(hint.hidden, hidden, h); }
        row('7:05'); previewSplit('rdw'); assert.deepEqual([hint.textContent, hint.getAttribute('aria-hidden')], ['= 7h 05m', 'true'], 'and the boxes say it to a screen reader');
        // None is built for a row that has never needed one, nor where there is nowhere to put it.
        const col = $('otH').closest('.hhmm-wrap').parentElement;
        row('8', '', 'ot'); previewSplit('ot'); row('7.5', '', 'ot'); splitRow('ot'); assert.equal(col.querySelector('.hhmm-dec-hint'), null);
        $('otH').closest('.hhmm-wrap').className = ''; row('7.5', '', 'ot'); assert.doesNotThrow(() => previewSplit('ot'));
    });
});

test('each row\'s own warning: unreadable hours, unreadable minutes, too many hours; Saturday\'s cap has its own words', () => {
    const said = (/** @type {string} */ id) => doc.getElementById(`${id}Unreadable`)?.textContent ?? '';
    row('7h30', '3O'); show({ satH: '730', otH: '730', sunH: '7.5' }); paintRowWarnings();
    assert.deepEqual(['rdwH', 'rdwM', 'satH', 'sunH'].map(said), [HOURS_UNREADABLE, MINUTES_UNREADABLE, '', '']);
    assert.match(said('otH'), /730 hours in four weeks\. For 7 hrs 30 mins, use both boxes/);
    assert.deepEqual([$('rdwH').getAttribute('aria-invalid'), $('otH').getAttribute('aria-invalid')], ['true', null], 'too many is a figure that stands');
    row('7', '30'); show({ otH: '7' }); paintRowWarnings();
    assert.deepEqual(['rdwH', 'rdwM', 'otH'].map(said), ['', '', '']);
});

test('a row has one owner, and both its boxes show it, as they do the edge of one not saved', () => {
    giveRow('sat', 'calendar');
    assert.deepEqual([isCalendars('sat'), isTouched('sat'), golds()], [true, false, ['satH', 'satM']]);
    giveRow('sat', 'member');
    assert.deepEqual([isCalendars('sat'), isTouched('sat'), golds()], [false, true, []]);
    giveRow('sat', null);
    assert.deepEqual([isCalendars('sat'), isTouched('sat')], [false, false]);
    const edged = () => IDS.filter(id => $(id).classList.contains('roster-unsaved'));
    edgeRows(new Set(['sun', 'ot'])); assert.deepEqual(edged(), ['sunH', 'sunM', 'otH', 'otM']);
    edgeRows(new Set(['ot'])); assert.deepEqual(edged(), ['otH', 'otM']);
});

test('owners kept and put back are the whole record, rows emptied by hand included', () => {
    giveRow('sat', 'calendar'); giveRow('ot', 'member');
    const was = ownersNow();
    giveRow('sat', 'member'); giveRow('ot', null); giveRow('sun', 'calendar');
    assert.ok(was.get('sat') === 'calendar', 'a copy, not the record itself');
    putOwners(was);
    assert.deepEqual([isCalendars('sat'), isTouched('ot'), isCalendars('sun'), golds()], [true, true, false, ['satH', 'satM']]);
});

test('the note holds the calendar’s rows at the figures SAVED, and a save that is not there writes none', () => {
    fillRow('rdw', 9, 0); show({ satH: '7' });
    noteSavedOwners(58);
    assert.equal(store.has(snapKey(58)), false);
    store.set(periodKey(58), JSON.stringify({ rdwH: 8, rdwM: 5, satH: 7 }));
    noteSavedOwners(58);
    assert.deepEqual(JSON.parse(store.get(snapKey(58)) ?? ''), { rdwH: 8, rdwM: 5 });
});

// @guards pay-row-owner-both-boxes
test('the note is believed of a row only where BOTH its boxes show what it says', () => {
    store.set(snapKey(58), JSON.stringify({ satH: 16, satM: 0, sunH: 0, sunM: 30, rdwH: 8, rdwM: 0, otH: 9, otM: 15, bhH: 0, bhM: 0 }));
    // As a saved payslip fills them: a saved 0 is a blank box. Rest Day Working had 30 minutes typed over it, and Overtime an hour.
    show({ satH: '16', sunM: '30', rdwH: '8', rdwM: '30', otH: '8', otM: '15' });
    giveRow('bh', 'calendar');
    readOwners(58);
    assert.deepEqual(CATS.filter(isCalendars).sort(), ['sat', 'sun']);
    assert.deepEqual(golds().sort(), ['satH', 'satM', 'sunH', 'sunM'], 'half a row gold is a figure with two owners');
    show({ satM: '00', sunH: '0' });   // and as a Fill writes them
    readOwners(58);
    assert.deepEqual([isCalendars('sat'), isCalendars('sun')], [true, true]);
});

test('read again on the same visit, a blank row stays the member’s and a figure is as saved; left, every row is nobody’s', () => {
    for (const cat of ['sat', 'ot', 'sun']) giveRow(cat, 'member');
    show({ satH: '7', sunM: '5' });
    readOwners(58, ['sat', 'ot']);
    assert.deepEqual(['sat', 'ot', 'sun'].map(isTouched), [false, true, true], 'and only the rows asked about are read');
    forgetOwners();
    assert.equal(isTouched('ot'), false);
});

test('a note that cannot be read makes nothing the calendar’s', () => {
    show({ satH: '7' });
    for (const bad of ['{"satH":', 'null', '7']) { store.set(snapKey(58), bad); giveRow('sat', 'calendar'); readOwners(58); assert.equal(isCalendars('sat'), false, bad); }
});

// RULE 5. Every fault of 1 and 2 Jan 2027 in these rows was one file writing, or reading, half of what another thought it knew. This search sees the PLAIN ways
// in, at once and without a browser; an id kept in a variable gets past it. What holds the rule is the browser tests, where each box says who took hold of it
// (e2e/one-file-rule.js).
test('no other file the app serves plainly takes hold of one of these boxes but to listen to it, or names their marks', () => {
    const files = readdirSync(ROOT).filter(f => f.endsWith('.js') && f !== 'paycalc-hours-rows.js');
    const MARK = /roster-(?:suggested|unsaved)/, BOX = /(?:getElementById|querySelector|\$|[bB]ox(?:Of)?|byId|type)\(\s*(?:[\w.]*\b[hm]Id\b|\w+ \+ '[HM]'|`\$\{\w+\}[HM]`|'(?:sat|sun|bh|bhOt|ot|rdw|box)[HM]')/, LIST = /\['(?:sat|sun|bh|bhOt|ot|rdw|box)[HM]'(?:, '\w+')*\]/;
    assert.ok(BOX.test("document.getElementById(hId)") && BOX.test("_box(cat + 'H')") && BOX.test("type('satM'") && BOX.test('$(row.mId)'), 'premise: it sees the plain ways');
    /** @type {string[]} */ const found = [];
    for (const f of files) for (const [i, line] of read(f).split('\n').entries()) if (MARK.test(line) || BOX.test(line) || LIST.test(line)) found.push(`${f}:${i + 1}: ${line.trim()}`);
    assert.deepEqual(found, []);
});
