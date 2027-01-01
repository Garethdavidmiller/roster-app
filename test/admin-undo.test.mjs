// @ts-check
// @lane unit
/**
 * admin-undo.test.mjs — what an Undo puts back, when there is none to offer, and what it says (admin-undo.js).
 * The presses, the checked commit and the days on screen are e2e/admin-undo.spec.js.
 */
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { quietFirebase } from './lib/fake-session.mjs';
import { CARD_TIPS } from '../admin-tips.js';
import { SIGNED_OUT_CODE, UNCONFIRMED_CODE } from '../claim-retry.js';

quietFirebase(mock, { answers: { doc: (/** @type {any} */ _db, /** @type {string} */ c, /** @type {string} */ id) => `${c}/${id}`, serverTimestamp: () => 'server time' } });
/** @type {(fill: (w: any) => void, how: any) => Promise<any>} */ let commit = async () => ({});
/** @type {() => string[]} */ let clears = () => [];
mock.module('../admin-override-store.js', { namedExports: { commitChecked: (/** @type {any} */ fill, /** @type {any} */ how) => commit(fill, how), landWrite: (/** @type {any} */ _w, /** @type {any} */ _g, /** @type {() => void} */ draw) => { draw(); }, DELETE_REFUSED: 'changed-elsewhere' } });
const { undoPlan, undoneWords, undoFailure, createUndo } = await import('../admin-undo.js');

const rec = (/** @type {string} */ date, type = 'annual_leave', value = 'AL', /** @type {any} */ more = {}) =>
    ({ id: `m_${date}`, memberName: 'G. Miller', date, type, value, source: 'manual', createdAt: new Date(2027, 0, 1), ...more });
const plan = (/** @type {any} */ landed, mayImport = false) => /** @type {any} */ (undoPlan(landed, mayImport));

test('a day that held nothing is cleared; a day that held a change gets that change back, whole', () => {
    const was = rec('2027-01-12', 'annual_leave', 'AL', { replacedType: 'shift', leaveYear: 2026 });
    const p = plan({ written: [rec('2027-01-13', 'sick', 'SICK'), rec('2027-01-12', 'shift', '07:00-15:00')], before: (/** @type {any} */ _m, /** @type {string} */ d) => (d === was.date ? was : undefined) });
    assert.deepEqual(p.days.map((/** @type {any} */ d) => [d.date, d.was, d.now.type]), [['2027-01-12', was, 'shift'], ['2027-01-13', null, 'sick']]);
});

test('a roster PDF\'s entry under a hand change is not written back: it was never deleted, and shows again by itself', () => {
    const pdf = rec('2027-01-12', 'shift', '10:00-18:00', { id: 'pdf', source: 'roster_import' });
    assert.equal(plan({ written: [rec('2027-01-12')], before: () => pdf }).days[0].was, null);
});

test('a deleted roster PDF entry can be put back by the admin alone, so nobody else is offered an Undo', () => {
    const removed = [rec('2027-01-12'), rec('2027-01-13', 'shift', '10:00-18:00', { source: 'roster_import' })];
    assert.equal(plan({ removed }), null, 'and never one that restores only the other day');
    assert.equal(plan({ removed }, true).days.length, 2);
});

test('of several copies of one deleted day, the one on screen goes back', () => {
    const old = rec('2027-01-12', 'sick', 'SICK', { id: 'old', createdAt: new Date(2026, 0, 1) }), top = rec('2027-01-12');
    for (const removed of [[old, top], [top, old]]) assert.deepEqual(plan({ removed }).days.map((/** @type {any} */ d) => d.was.id), [top.id]);
});

test('no Undo where the server would refuse the old record, where a deleted day is unknown, or for more than one commit holds', () => {
    for (const was of [rec('2027-01-12', 'swap', '07:00-15:00'), rec('2027-01-12', 'shift', '25:00-26:00'), rec('2027-01-12', 'other', 'NONSENSE')]) {
        assert.equal(plan({ written: [rec('2027-01-12')], before: () => was }), null, `${was.type} ${was.value}`);
    }
    assert.equal(plan({ removed: ['an-id-alone'] }), null);
    assert.equal(plan({}), null);
    const many = (/** @type {number} */ n) => plan({ removed: Array.from({ length: n }, (_, i) => rec(`d${String(i).padStart(4, '0')}`)) });
    assert.equal(many(400).days.length, 400);
    assert.equal(many(401), null);
});

test('one day is said by what it shows again; several by how many, each in the list, with its person where there are two', () => {
    const one = plan({ removed: [rec('2027-01-12')] });
    assert.match(undoneWords(one, () => 'RD', () => 'AL').said, /^✓ Undone: 12 January 2027 shows Annual Leave again for G\. Miller$/);
    const two = plan({ removed: [rec('2027-01-12'), { ...rec('2027-01-13'), memberName: 'A. Example' }] });
    const { said, lines } = undoneWords(two, () => 'RD', () => 'AL');
    assert.equal(said, '✓ Undone: 2 days put back');
    assert.match(lines[1], /^A\. Example, 13 January 2027 — .*Annual Leave$/);
});

test('a refusal is final; no signal, or an answer that never came, keeps the button', () => {
    assert.match(undoFailure({ code: 'unavailable' }).line, /^⚠ You appear to be offline/, 'not “Couldn’t undo”');
    assert.deepEqual(undoFailure({ code: 'changed-elsewhere', line: 'Changed.' }), { line: '⚠ Changed.', again: false });
    for (const err of [{ code: 'unavailable' }, { code: 'deadline-exceeded' }]) {
        const { line, again } = undoFailure(err);
        assert.ok(again);
        assert.doesNotMatch(line, /nothing was undone/, 'the lost answer may have been yes');
    }
});

test('an Undo nobody can confirm is never called a failure, and is not offered again', () => {
    for (const code of [SIGNED_OUT_CODE, UNCONFIRMED_CODE]) {
        const { line, again } = undoFailure({ code });
        assert.doesNotMatch(line, /Couldn’t undo/, code);
        assert.equal(again, false, `${code}: a second press would undo over what the first may have done`);
    }
});

// @guards undo-whole-record, undo-checks-the-day
test('what an Undo writes: the added day goes, the old day comes back whole, and each is checked against what was saved', async (t) => {
    let now = 0;
    t.mock.method(performance, 'now', () => now);
    const doc = /** @type {any} */ ({ activeElement: null, createElement: () => ({ setAttribute() {}, addEventListener(/** @type {string} */ _t, /** @type {any} */ fn) { this.press = fn; } }) });
    /** @type {any[]} */ const foot = [], wrote = [];
    /** @type {any} */ let how, sent = 0;
    const was = rec('2027-01-12', 'annual_leave', 'AL', { replacedType: 'shift', leaveYear: 2026, changedBy: 'A. Example' });
    const saved = [rec('2027-01-12', 'shift', '07:00-15:00'), rec('2027-01-13', 'sick', 'SICK')];
    commit = async (fill, h) => {
        how = h; sent++;
        for (let i = 0; i < 2; i++) { wrote.length = 0; fill({ delete: (/** @type {string} */ at) => wrote.push([at]), set: (/** @type {string} */ at, /** @type {any} */ d) => wrote.push([at, d]) }); }   // the check fills it once, and a re-run again
    };
    /** @type {any[]} */ const drawn = [];
    const undo = createUndo({ doc, members: [], getOverrides: () => [], by: () => 'G. Miller', send: (w) => w(), afterWrite() {}, syncWeek: (d) => { drawn.push(...d); return []; }, mayImport: () => false,
        toast: (m, b = null) => { foot.push(b); } });
    undo.offer(null, { written: saved, before: (/** @type {any} */ _m, /** @type {string} */ d) => (d === was.date ? was : undefined) }, '✓ Saved');
    const b = foot.at(-1);
    b.press();
    assert.equal(sent, 0, 'the second half of a double tap on Save undid the save');
    now += 2000;
    b.press(); b.press();
    await new Promise(r => setImmediate(r));
    commit = async () => ({});
    assert.equal(sent, 1, 'pressed twice, it is sent once');
    assert.deepEqual(wrote.map(([at]) => at), ['overrides/m_2027-01-13', 'overrides/m_2027-01-12_G.%20Miller']);
    const { memberName, date, type, value, replacedType, leaveYear, changedBy, source } = wrote[1][1];
    assert.deepEqual([memberName, date, type, value, replacedType, leaveYear, changedBy, source], ['G. Miller', '2027-01-12', 'annual_leave', 'AL', 'shift', 2026, 'G. Miller', 'manual']);
    assert.deepEqual(saved.map(d => how.shownFor(d.memberName, d.date)?.value), ['07:00-15:00', 'SICK'], 'not checked against what was saved, it writes over a change made since');
    assert.equal(how.holdOffline, false, 'held with no signal, it would land later over a colleague\'s change');
    assert.equal(drawn.length, 2, 'filled twice, each day is drawn once');
});

// The week card's line is left unheard by a save, which the foot says (admin-feedback.js); a refused Undo is said ONLY there.
// The admin's Undo of a deleted roster PDF entry puts it back as ITSELF: under another id the next upload of that week would add a second copy.
test('a deleted roster PDF entry goes back under its own id', async (t) => {
    let now = 0;
    t.mock.method(performance, 'now', () => now);
    const doc = /** @type {any} */ ({ activeElement: null, createElement: () => ({ setAttribute() {}, addEventListener(/** @type {string} */ _t, /** @type {any} */ fn) { this.press = fn; } }) });
    /** @type {any[]} */ const foot = [], wrote = [];
    commit = async (fill) => { fill({ delete() {}, set: (/** @type {string} */ at, /** @type {any} */ d) => wrote.push([at, d.source]) }); };
    const undo = createUndo({ doc, members: [], getOverrides: () => [], by: () => 'G. Miller', send: (w) => w(), afterWrite() {}, syncWeek: () => [], mayImport: () => true, toast: (_m, b = null) => { foot.push(b); } });
    undo.offer(null, { removed: [rec('2027-01-12', 'shift', '10:00-18:00', { id: 'pdf', source: 'roster_import' })] }, '✓ Deleted');
    now += 2000;
    foot.at(-1).press();
    await new Promise(r => setImmediate(r));
    commit = async () => ({});
    assert.deepEqual(wrote, [['overrides/pdf', 'roster_import']]);
});

test('a screen reader hears an Undo once, from the foot, and a refused one from the card, which alone says it', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let now = 0;
    t.mock.method(performance, 'now', () => now);
    /** @returns {any} */
    const node = () => ({ className: '', textContent: '', attrs: /** @type {Record<string, string>} */ ({}), press: () => {}, classList: { contains: () => false },
        setAttribute(/** @type {string} */ k, /** @type {string} */ v) { this.attrs[k] = v; }, addEventListener(/** @type {string} */ _t, /** @type {any} */ fn) { this.press = fn; },
        appendChild(/** @type {any} */ k) { this.textContent += k.textContent ?? k; }, ownerDocument: doc });
    const doc = /** @type {any} */ ({ createElement: () => node(), createTextNode: (/** @type {string} */ s) => ({ textContent: s }), activeElement: null });
    const line = node();
    /** @type {any[]} */ const foot = [];
    const undo = createUndo({ doc, members: [], getOverrides: () => [], by: () => 'G. Miller', send: (w) => w(), afterWrite() {}, syncWeek: () => clears(), mayImport: () => false,
        toast: (m, b = null) => { foot.push([m, b]); } });
    undo.offer(line, { removed: [rec('2027-01-12')] }, '✓ Deleted');
    for (const [card, near] of [['change-shift', 'Save changes'], ['saved-changes', '(Delete)']]) {   // the tips call it what it is called, right after what it undoes
        const tips = CARD_TIPS[card].sections.flatMap((/** @type {any} */ s) => s.items).map((/** @type {any} */ i) => i.html);
        const at = tips.findIndex((/** @type {string} */ h) => h.includes(`<strong>${foot.at(-1)[1].textContent}</strong>`));
        assert.ok(at > 0 && tips[at - 1].includes(near), `${card}: no tip says a mistake can be undone`);
    }
    const press = async () => {
        line.attrs['aria-live'] = 'off';   // as a save of the week leaves it
        undo.offer(line, { removed: [rec('2027-01-12')] }, '✓ Deleted');
        const [, b] = foot.at(-1);
        now += 2000;
        b.press();
        await new Promise(r => setImmediate(r));
        return line.attrs['aria-live'];
    };
    assert.equal(await press(), 'off');
    assert.match(foot.at(-1)[0], /^✓ Undone: 12 January 2027/, 'premise: the foot says it');
    clears = () => ['2027-01-12'];
    assert.equal(await press(), 'polite', 'the foot does not name a change it cleared');
    commit = async () => { throw Object.assign(new Error('x'), { code: 'changed-elsewhere', line: 'Tue 12 Jan has been changed since, so nothing was undone.' }); };
    t.mock.method(console, 'error', () => {});
    assert.equal(await press(), 'polite', 'a refused Undo was silent');
    assert.match(line.textContent, /nothing was undone/);
    assert.equal(foot.at(-1)[0], '', 'premise: the foot is empty');
    line.checkVisibility = () => false;   // the card folded since the save
    await press();
    assert.match(foot.at(-1)[0], /nothing was undone/, 'refused on a card nobody can see, and the message at the foot only went');
});
