// @lane unit
// @ts-check
/**
 * operations-line-move-wiring.test.mjs — the "Booked leave on a new line" card DRIVEN, from Check booked leave to the
 * records its Save and Undo leave in the store, in a real DOM cut from operations.html.
 *
 * WHY. The card's rules (al-line-move.test.mjs) and its writes (al-leave-save.test.mjs) are well tested, and each fault it
 * has had sat in the file that joins them: a day unticked came back ticked at Check again (v30.70), again after an Undo,
 * and the clerks' stored allowance was never read (both 24 Dec 2026). Every test here goes in through the card's own
 * controls and comes out at its words or at what the store holds. The people are invented (e2e/line-move-fixture.js).
 *
 * Run with: node --experimental-test-module-mocks scripts/run-tests.mjs test/operations-line-move-wiring.test.mjs
 */
import { test, mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { domFrom, installDom } from './fake-dom.mjs';

// ── The store: every collection a Map, so a write is read back by the card itself ──
/** @type {Map<string, Map<string, any>>} */ const store = new Map();
const col = (/** @type {string} */ name) => store.get(name) ?? /** @type {Map<string, any>} */ (store.set(name, new Map()).get(name));
/** Collections whose read fails, and whose answer comes from this device's copy. */
/** @type {Set<string>} */ const failing = new Set(), /** @type {Set<string>} */ cached = new Set();
let minted = 0;
/** The code a transaction fails with though it landed. @type {string|null} */ let landsThenFails = null;
const snapOf = (/** @type {string} */ id, /** @type {any} */ data) => ({ id, exists: () => data !== undefined, data: () => data, metadata: { hasPendingWrites: false } });
const apply = (/** @type {any[]} */ ops) => { for (const o of ops) { if (o.data) col(o.ref.col).set(o.ref.id, o.data); else col(o.ref.col).delete(o.ref.id); } };
const writer = () => {
    /** @type {any[]} */ const ops = [];
    const set = (/** @type {any} */ ref, /** @type {any} */ data, /** @type {any} */ o) => ops.push({ ref, data: o?.merge ? { ...col(ref.col).get(ref.id), ...data } : data });
    return { ops, set, update: (/** @type {any} */ ref, /** @type {any} */ data) => set(ref, data, { merge: true }), delete: (/** @type {any} */ ref) => ops.push({ ref }) };
};
mock.module('../firebase-client.js', { namedExports: {
    db: null, COLLECTIONS: { overrides: 'overrides', leaveMoves: 'leaveMoves', alAllowances: 'alAllowances', alUploads: 'alUploads' },
    collection: (/** @type {any} */ _db, /** @type {string} */ name) => ({ col: name }),
    doc: (/** @type {any} */ a, /** @type {string} */ name, /** @type {string} */ id) => (a?.col ? { col: a.col, id: name ?? `new-${++minted}` } : { col: name, id }),
    where: (/** @type {string} */ field, /** @type {string} */ op, /** @type {any} */ value) => ({ field, op, value }),
    orderBy: () => assert.fail('the card reads by name, never everybody'), limit: () => assert.fail('…nor a capped list'),
    query: (/** @type {any} */ ref, /** @type {any[]} */ ...w) => ({ ...ref, w }),
    getDocs: async (/** @type {any} */ q) => {
        if (failing.has(q.col)) throw Object.assign(new Error('no answer'), { code: 'unavailable' });
        const docs = [...col(q.col)].filter(([, d]) => (q.w ?? []).every((/** @type {any} */ c) => (c.op === '==' ? d[c.field] === c.value : c.op === 'in' ? c.value.includes(d[c.field])
            : c.op === '>=' ? d[c.field] >= c.value : c.op === '<' ? d[c.field] < c.value : assert.fail(`the card asked ${c.op}`)))).map(([id, d]) => snapOf(id, d));
        return { docs, forEach: (/** @type {(d: any) => void} */ fn) => docs.forEach(fn), empty: !docs.length, metadata: { fromCache: cached.has(q.col) } };
    },
    getDoc: async (/** @type {any} */ ref) => snapOf(ref.id, col(ref.col).get(ref.id)),
    getDocFromServer: async (/** @type {any} */ ref) => snapOf(ref.id, col(ref.col).get(ref.id)),
    writeBatch: () => { const w = writer(); return { ...w, commit: async () => apply(w.ops) }; },
    runTransaction: async (/** @type {any} */ _db, /** @type {Function} */ fn) => {
        const w = writer();
        const out = await fn({ ...w, get: async (/** @type {any} */ ref) => snapOf(ref.id, col(ref.col).get(ref.id)) });
        apply(w.ops);
        if (landsThenFails) throw Object.assign(new Error('?'), { code: landsThenFails });
        return out;
    },
    serverTimestamp: () => { const at = Date.now(); return { toMillis: () => at }; }, deleteField: () => undefined,
    whenOwnWritesSentFor: async () => true, whenOwnWritesSent: async () => true,
    writeWithClaimRetry: async (/** @type {Function} */ fn) => fn(), trustedNow: async () => Date.now(),
} });
mock.module('../session.js', { namedExports: { sessionReady: Promise.resolve(), getSession: () => ({ name: 'G. Miller' }) } });
mock.module('../overlay.js', { namedExports: { confirmDialog: async () => true, isOverlayOpen: () => false } });
mock.timers.enable({ apis: ['Date'], now: new Date('2027-01-04T09:00:00Z') });

const { lineMoveFixture, MOVE_TODAY, MOVE_FROM } = await import('../e2e/line-move-fixture.js');
const { teamMembers } = await import('../roster-data.js');
const { MOVE_WORDS: W, KIND_WORDS, saveWords, savedWords, tileDates, rowWords, movingWords } = await import('../al-line-move-words.js');
const { alPosition } = await import('../al-entitlement.js');
const { lineMoveFor } = await import('../al-line-move.js');
const { formatISO } = await import('../date-format.js');
const { dayLabel } = await import('../al-leave-words.js');
const card = await import('../operations-line-move.js');

const fx = lineMoveFixture(), { both, swapped, settled } = fx, NAME = both.member.name;
const toAdd = both.move.add.map((/** @type {any} */ a) => a.date);
const html = readFileSync(new URL('../operations.html', import.meta.url), 'utf8');
const CARD = html.slice(html.indexOf('<div class="card" id="lineMoveCard"'), html.indexOf('<!-- ==================== PASSWORD RESET REQUESTS'));
const roster = [...teamMembers];

/** @type {Document} */ let doc;
let restoreDom = () => {};
const $ = (/** @type {string} */ sel) => /** @type {any} */ (doc.querySelector(sel));
const settle = async () => { for (let i = 0; i < 30; i++) await new Promise(r => setTimeout(r, 0)); };
const send = async (/** @type {any} */ el, /** @type {string} */ type) => { el.dispatchEvent(new (/** @type {any} */ (globalThis).Event)(type, { bubbles: true })); await settle(); };
const check = () => send($('#lineMoveCheckBtn'), 'click');
const said = () => $('#lineMoveFeedback').textContent;
const person = (name = NAME) => /** @type {any} */ ([...doc.querySelectorAll('.al-sheet-person')].find(p => p.querySelector('.al-sheet-name')?.textContent === name));
/** That day's own box: ticked or not, as the admin sees it. @param {string} date @param {string} [name] */
const box = (date, name) => {
    const label = [...person(name).querySelectorAll('label')].find((/** @type {any} */ l) => l.textContent.trim() === `${W.addDay} ${tileDates([date], false)}`);
    assert.ok(label, `no box asks about ${date}`);
    return label.querySelector('input');
};
const untick = async (/** @type {string} */ date, name = NAME) => { box(date, name).checked = false; await send(box(date, name), 'change'); };
const press = (/** @type {string} */ cls, name = NAME) => send(person(name).querySelector(`.${cls}`), 'click');
const leaveOf = (name = NAME) => [...col('overrides').values()].filter(r => r.memberName === name).map(r => r.date).sort();
const booked = both.records.map((/** @type {any} */ r) => r.date).sort();

beforeEach(() => {
    store.clear(); failing.clear(); cached.clear(); landsThenFails = null;
    for (const { id, createdAt, ...d } of fx.records) col('overrides').set(id, { ...d, createdAt: { toMillis: () => createdAt } });
    teamMembers.splice(0, teamMembers.length, both.member, swapped.member, settled.member);
    ({ document: doc } = domFrom(CARD));
    restoreDom = installDom(doc);
    mock.method(console, 'error', () => {});
    card.initLineMoveCard();
});
afterEach(() => { restoreDom(); mock.restoreAll(); teamMembers.splice(0, teamMembers.length, ...roster); });

test('a day unticked stays unticked through Check again, and the Save writes only the other one', async () => {
    await check();
    await untick(toAdd[0]);
    await check();
    assert.deepEqual(toAdd.map((/** @type {string} */ d) => box(d).checked), [false, true]);
    await press('line-move-save');
    assert.equal(said(), savedWords(NAME, { added: [toAdd[1]], removed: both.move.back, left: [toAdd[0]] }));
    assert.deepEqual(leaveOf(), [...booked.filter((/** @type {string} */ d) => !both.move.back.includes(d)), toAdd[1]].sort());
    assert.deepEqual([...col('leaveMoves').values()].map(r => r.left), [[`${NAME}|${toAdd[0]}`]]);
});

test('leave the new line starts to charge is named to the admin, with what it does to the allowance, and has nothing to press', async () => {
    const m = { ...both.member, name: 'D. Charged' }, leave = (/** @type {string} */ date) => ({ memberName: m.name, date, type: 'annual_leave', value: 'AL', source: 'manual', createdAt: { toMillis: () => 1 } });
    teamMembers.push(m);
    // A rest day of the old line that the new one works, with nothing beside it to mention instead.
    const day = Array.from({ length: 300 }, (_, i) => formatISO(new Date(2027, 2, 1 + i))).find(d => {
        const { costs, beside } = lineMoveFor({ member: m, change: m.rosterChanges[0], records: [leave(d)], todayStr: MOVE_TODAY });
        return costs.length && !beside.length;
    });
    assert.ok(day, 'premise: this line has one');
    col('overrides').set('free', leave(day));
    await check();
    const row = person(m.name), left = alPosition({ overrides: [...col('overrides').values()], member: m, year: 2027, todayStr: MOVE_TODAY }).remaining;
    assert.equal(row.closest('.al-sheet-group').querySelector('.al-sheet-heading').textContent, W.mention);
    const tile = [...row.querySelectorAll('.al-sheet-day')].find((/** @type {any} */ t) => t.querySelector('.al-sheet-app').textContent === KIND_WORDS.costs(1));
    assert.ok(tile?.querySelector('.al-sheet-date').textContent.startsWith(tileDates([day], false)), 'by its date');
    assert.equal(row.querySelector('.al-sheet-figures').textContent, `2027: ${left} days left, was ${left + 1}`);
    assert.equal(row.querySelector('.line-move-save'), null);
    // The days a Save adds are rest days of the old line too, and are not named again afterwards.
    await press('line-move-save');
    assert.equal(person().textContent.includes(KIND_WORDS.costs(toAdd.length)), false);
    assert.match(person().querySelector('.al-sheet-figures').textContent, / left$/);
    assert.ok(leaveOf(m.name).includes(day));
});

test('somebody with a move just made and another ahead has a row for each, and each is saved and undone on its own', async () => {
    const base = both.member, FIRST = '2026-12-20', [ahead] = base.rosterChanges;
    const leave = (/** @type {string} */ date) => ({ id: `e-${date}`, memberName: 'E. Twice', date, type: 'annual_leave', value: 'AL', source: 'manual', createdAt: { toMillis: () => 1 } });
    // Any line whose move to the one `base` is on puts something right in January.
    const twice = Array.from({ length: 20 }, (_, i) => ({ ...base, name: 'E. Twice', currentWeek: i + 1,
        rosterChanges: [{ ...ahead, from: new Date(2026, 11, 20), currentWeek: base.currentWeek }, ahead] })).map(m => ({ m, move: lineMoveFor({ member: m,
        change: m.rosterChanges[0], until: MOVE_FROM, records: ['2027-01-18', '2027-01-19', '2027-01-20'].map(leave), todayStr: MOVE_TODAY }) })).find(x => x.move.back.length);
    assert.ok(twice, 'premise');
    for (const { id, ...r } of [...['2027-01-18', '2027-01-19', '2027-01-20'].map(leave), ...both.records.map((/** @type {any} */ r) => leave(r.date))]) col('overrides').set(id, r);
    teamMembers.splice(0, teamMembers.length, twice.m);
    await check();
    const rows = [FIRST, MOVE_FROM].map(d => rowWords('E. Twice', d));
    assert.deepEqual([...doc.querySelectorAll('.al-sheet-name')].map(n => n.textContent), rows);
    await press('line-move-save', rows[0]);
    assert.deepEqual([...col('leaveMoves').values()].map(r => [r.moveFrom, r.removed]), [[FIRST, twice.move.back.map((/** @type {string} */ d) => `E. Twice|${d}`)]]);
    assert.equal(person(rows[1]).querySelector('.line-move-save').textContent.replace('E. Twice', NAME), saveWords(both.move), 'the one ahead still waits, whole');
    mock.timers.tick(60_000);
    await untick(toAdd[0], rows[1]);
    await press('line-move-save', rows[1]);
    const list = $('.line-move-list').textContent;
    assert.ok(list.startsWith(`E. Twice (new line from ${dayLabel(MOVE_FROM)})\nWrite in: ${dayLabel(toAdd[1])}\nTake off: `), list);
    assert.equal(list.split('E. Twice').length, 2, 'one person on the clerks’ list');
    for (const row of rows) await press('line-move-undo', row);
    assert.deepEqual([...col('leaveMoves').values()].map(r => 'undoneAt' in r), [true, true]);
    assert.ok(twice.move.back.every((/** @type {string} */ d) => leaveOf('E. Twice').includes(d)));
    assert.deepEqual(toAdd.map((/** @type {string} */ d) => box(d, rows[1]).checked), [false, true], 'the day left is asked about in the row it was left in');
    assert.equal(movingWords([{ name: 'E. Twice', from: FIRST }, { name: 'E. Twice', from: MOVE_FROM }]).startsWith('1 person'), true);
});

test('a save that landed with no clear answer is never called "nothing saved": the list says what is there', async () => {
    await check();
    landsThenFails = 'internal';
    await press('line-move-save');
    assert.equal(said(), W.unsure);
    assert.ok(person().querySelector('.line-move-undo'), 'saved, with its Undo');
});

test('…and an Undo asks about it again still unticked, so the next Save cannot book it', async () => {
    await check();
    await untick(toAdd[0]);
    await press('line-move-save');
    await press('line-move-undo');
    assert.deepEqual(leaveOf(), booked, 'their leave is as it was');
    assert.deepEqual(toAdd.map((/** @type {string} */ d) => box(d).checked), [false, true]);
    await press('line-move-save');
    assert.equal(leaveOf().includes(toAdd[0]), false, 'the day they meant to work was booked');
    assert.equal(leaveOf().includes(toAdd[1]), true);
});

test('a day ticked to give back stays ticked through Check again, and through somebody else’s Save', async () => {
    const other = swapped.member.name, back = () => person(other).querySelector('input');
    await check();
    back().checked = true;
    await send(back(), 'change');
    await check();
    assert.equal(back().checked, true, 'Check again');
    await press('line-move-save');
    assert.equal(back().checked, true, 'another person’s Save');
    await press('line-move-save', other);
    assert.deepEqual(leaveOf(other), []);
});

test('an Undo of a day left that was never a day to add leaves nothing "unsaved" behind', async () => {
    const other = swapped.member.name;
    await check();
    await press('line-move-save', other);
    await press('line-move-undo', other);
    assert.equal(person(other).querySelector('.line-move-save').textContent, `Leave 1 day as it is for ${other}`);
    assert.equal(card.lineMoveUnsaved(), false);
});

test('the days left are counted from the clerks’ stored allowance, before anything else on the page has read it', async () => {
    const stored = 11;
    col('alAllowances').set('x', { memberName: NAME, year: 2027, allowance: stored, source: 'leave_sheet' });
    await check();
    const codes = alPosition({ overrides: both.records, member: { ...both.member, rosterChanges: [] }, year: 2027, todayStr: MOVE_TODAY });
    assert.equal(codes.entitlement, stored, 'the figure is in use');
    assert.match(person().querySelector('.al-sheet-figures').textContent, new RegExp(`\\b${stored - both.records.length} days left`));
});

for (const [how, set, words] of /** @type {const} */ ([['fails', failing, W.readFailed], ['is answered from this device', cached, W.offline]])) {
    test(`with the stored allowances unread (the read ${how}), no list is drawn, and an untick waits`, async () => {
        await check();
        await untick(toAdd[0]);
        set.add('alAllowances');
        await check();
        assert.equal($('#lineMoveResult').hidden, true);
        assert.equal(said(), words);
        set.clear();
        await check();
        assert.equal(box(toAdd[0]).checked, false);
        assert.equal(person().querySelector('.line-move-save').textContent.startsWith(saveWords(both.move)), false, 'the button still says a day is left');
    });
}
