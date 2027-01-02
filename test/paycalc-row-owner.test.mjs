// @ts-check
// @lane unit
/**
 * paycalc-row-owner.test.mjs — whose the figure in an Hours row is (paycalc-row-owner.js): one owner for a row, the gold that only shows it, and
 * the note that tells it again. What each save and each window does with it is paycalc-payslip-saving.test.mjs's, and the calendar's side
 * paycalc-roster-hint.test.mjs's; e2e/paycalc-random-steps.spec.js drives the lot. Figures invented.
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';

const { store } = installMemoryStorage();
const { forgetOwners, giveRow, isCalendars, isTouched, noteSavedOwners, ownersNow, putOwners, readOwners, snapKey } = await import('../paycalc-row-owner.js');
const { HM_PAIRS } = await import('../paycalc-format.js');
const { periodKey } = await import('../paycalc-migrations.js');

/** @type {Record<string, { value: string, gold: boolean, classList: any }>} */ let boxes = {};
const golds = () => Object.keys(boxes).filter(id => boxes[id].gold);
const show = (/** @type {Record<string, string>} */ o) => { for (const [id, v] of Object.entries(o)) boxes[id].value = v; };
beforeEach(() => {
    store.clear(); boxes = {};
    for (const id of HM_PAIRS.flatMap(hm => [hm.hId, hm.mId])) {
        const b = boxes[id] = { value: '', gold: false, classList: { toggle(/** @type {string} */ c, /** @type {boolean} */ on) { assert.equal(c, 'roster-suggested'); b.gold = on; } } };
    }
    /** @type {any} */ (globalThis).document = { getElementById: (/** @type {string} */ id) => boxes[id] ?? null };
    putOwners(new Map());
});

test('a row has one owner, and both its boxes show it', () => {
    giveRow('sat', 'calendar');
    assert.deepEqual([isCalendars('sat'), isTouched('sat'), golds()], [true, false, ['satH', 'satM']]);
    giveRow('sat', 'member');
    assert.deepEqual([isCalendars('sat'), isTouched('sat'), golds()], [false, true, []]);
    giveRow('sat', null);
    assert.deepEqual([isCalendars('sat'), isTouched('sat')], [false, false]);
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
    giveRow('rdw', 'calendar'); show({ rdwH: '9', satH: '7' });
    noteSavedOwners(58);
    assert.equal(store.has(snapKey(58)), false);
    store.set(periodKey(58), JSON.stringify({ rdwH: 8, rdwM: 5, satH: 7 }));
    noteSavedOwners(58);
    assert.deepEqual(JSON.parse(store.get(snapKey(58)) ?? ''), { rdwH: 8, rdwM: 5 });
});

// @guards pay-row-owner-both-boxes
test('the note is believed of a row only where BOTH its boxes show what it says', () => {
    store.set(snapKey(58), JSON.stringify({ satH: 16, satM: 0, sunH: 0, sunM: 30, rdwH: 8, rdwM: 0, otH: 9, otM: 15, bhH: 0, bhM: 0 }));
    // As `writeFormData` fills them: a saved 0 is a blank box. Rest Day Working had 30 minutes typed over it, and Overtime an hour.
    show({ satH: '16', sunM: '30', rdwH: '8', rdwM: '30', otH: '8', otM: '15' });
    giveRow('bh', 'calendar');
    readOwners(58);
    assert.deepEqual(HM_PAIRS.map(hm => hm.cat).filter(isCalendars).sort(), ['sat', 'sun']);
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

// RULE 2. Each of the three faults of 1 Jan 2027 was a place that read the gold to know whose a figure was, or set it without saying so.
test('no other file the app serves reads or writes the gold', () => {
    const root = new URL('../', import.meta.url);
    const files = readdirSync(root).filter(f => f.endsWith('.js') && readFileSync(new URL(f, root), 'utf8').includes('roster-suggested'));
    assert.deepEqual(files, ['paycalc-row-owner.js']);
});
