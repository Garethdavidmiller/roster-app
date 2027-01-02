// @lane unit
/**
 * admin-override-store.test.mjs — WHAT ADMIN HAS, AND WHETHER IT REALLY HAS IT.
 * Run with: node --experimental-test-module-mocks scripts/run-tests.mjs test/admin-override-store.test.mjs
 *
 * WHY THIS FILE EXISTS
 * The pure half of this feature is already tested hard: `admin-override-coverage.test.mjs` pins what
 * the cache may CLAIM, and `override-utils.test.mjs` pins what a row MEANS. Neither can see the part
 * that has actually gone wrong in production, because that part is not a calculation — it is the
 * ORDER several asynchronous reads write the cache in, and which of them was allowed to run at all.
 * A perfect `hasAuthorityFor` still answers about a member whose read the store silently skipped.
 *
 * ORGANISED BY WHAT A WRONG ANSWER COSTS
 * Not by function. Every function here is trivially right on its own; the defects are in how they
 * combine, so a per-function suite would pass on exactly the code that produced them.
 *
 *   1. THE LOAD NEVER HAPPENS. The shipped defect: one shared in-flight promise handed to a caller
 *      asking a DIFFERENT question. Nothing errors. The week grid sits on "Loading…" for ever and
 *      the Saved Changes card states the member has none — which is indistinguishable from a member
 *      who genuinely has none, and is the answer a manager acts on.
 *   2. THE CACHE CLAIMS TO KNOW WHAT IT NEVER READ. Silent, and it corrupts the roster: a write gate
 *      that asks the cache gets a confident yes about a member whose documents never arrived.
 *   3. THE CACHE KEEPS WHAT HAS BEEN DELETED. A member read is authoritative, so a row it does not
 *      contain is gone; surviving in the cache makes a deleted booking real again.
 *   4. THE SCREEN SAYS SOMETHING UNTRUE. Staged pills painted over, or a stopped load still saying
 *      "Loading…". Both fail in the patient direction, which is why nobody reports them as errors.
 *
 * THE HARNESS
 * `firebase-client.js` is the shared pretend one (it pulls the gstatic SDK, which cannot load in Node) and each test
 * imports the store under its own query string, because the cache and the coverage record are
 * module-level state with no public reset — a shared instance would make these tests order-dependent,
 * which is the one thing a concurrency suite must not be.
 *
 * `getDocs` is driven by a per-test handler that can HOLD a read open, which is the whole point: the
 * interleavings below cannot be produced by any ordering of real calls.
 */

import { test, describe, mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { fakeFirestore } from './lib/fake-firestore.mjs';

// The store reads the page for the selected member and paints into the table. Elements are created
// on demand so `innerHTML`/`textContent` writes land somewhere inspectable.
/** @type {Record<string, any>} */
let _els = {};
function el(id) {
    if (!_els[id]) _els[id] = {
        id, value: '', innerHTML: '', textContent: '',
        /** @type {Record<string, Function[]>} */ _on: {},
        addEventListener(/** @type {string} */ t, /** @type {Function} */ fn) { (this._on[t] ??= []).push(fn); },
    };
    return _els[id];
}
/** Fire a listener the module attached. The retry affordance is only real if pressing it does
 *  something, and only a fired event can show that. */
function fire(/** @type {string} */ id, /** @type {string} */ type, /** @type {any} */ ev = {}) {
    (_els[id]?._on?.[type] ?? []).forEach((/** @type {Function} */ fn) => fn(ev));
}
/** Press the list's Try again: the button says what to read again, and the list's listener asks for that
 *  (admin-saved-changes.test.mjs block 9 presses the real one). @param {any} store */
function tryAgain(store) {
    const what = /data-retry="(\w+)"/.exec(el('overrideTableBody').innerHTML)?.[1];
    assert.ok(what, 'premise: the list offers Try again');
    store.loadOverrides({ everyone: what === 'everyone', member: el('fieldMember').value });
}
/** Let every queued microtask run, so a load that has been STARTED has reached its first await. */
const tick = () => new Promise(res => setTimeout(res, 0));
global.document = { getElementById: (/** @type {string} */ id) => _els[id] ?? null };

// THE FAKE FIRESTORE (test/lib/fake-firestore.mjs)
// WHAT THE PAGE READS is each test's handler, kept apart from what the server holds: a handler can hold a read open,
// and is told whose records were asked for — a member read or a collection read, which every test below turns on.
/** @type {(q: { member: string|null, cap: number|null }) => Promise<any[]>} */
let _handler = async () => [];
/** The stored allowances' reads (al-allowance-read.js), kept APART from the override reads every test below
 *  counts: each load reads the figures beside the member, and they are no part of WHICH member is read.
 *  `_allowanceHandler` answers them; recorded (`fs.queries`), so a test can say they were asked. */
/** @type {(q: any) => Promise<any[]>} */
let _allowanceHandler = async () => [];
/** A read as these tests name one. @param {import('./lib/fake-firestore.mjs').Query} q */
const asked = q => ({ member: q.wheres[0]?.value ?? null, cap: q.limit });
// A row a handler answers may carry `_pending: { createdAt }`: a save this device has not sent yet, which the SDK reads
// with no stamp and flags `hasPendingWrites` (block 8b). `fromCache` on the rows is Firestore's own mark on a read the
// SERVER did not answer.
// THE SERVER'S TRANSACTIONS (v25.89) are Firestore's own rule — the whole fix is about a document read inside one that
// CHANGES before it commits: the SDK runs the function again, and the re-run meets the change. THIS DEVICE'S OWN QUEUE
// (v25.95) is what a checked write waits on first, asked with the records the commit touches (24 Nov 2026): recorded,
// so a test can say the store named every one. A BATCH (v25.90) is what an ordinary save commits OFFLINE — no reads,
// no check, applied as it stands.
const fs = fakeFirestore(mock, { collections: ['overrides', 'alAllowances'],
    uses: ['collection', 'where', 'orderBy', 'limit', 'query', 'getDocs', 'doc', 'getDoc', 'runTransaction', 'whenOwnWritesSentFor', 'writeBatch'],
    answers: { overrides: q => _handler(asked(q)), alAllowances: q => _allowanceHandler(asked(q)) } });
/** The override reads, in the order they were asked. */
const reads = () => fs.queries.filter(q => q.collection === 'overrides').map(asked);
/** THE SERVER'S COPY of single documents (Oct 2026): what a delete re-reads before it runs. */
const _server = fs.col('overrides');
/** A write that lands on the server — a colleague's, or a committed transaction's. Null deletes. */
const serverWrite = (/** @type {string} */ id, /** @type {any} */ data) => fs.serverWrite(`overrides/${id}`, data);
/** A reference as the store's own `doc()` makes one, for a write a test hands over itself. */
const refOf = (/** @type {string} */ id) => fs.ref(`overrides/${id}`);
/** What the transactions that committed deleted. */
const txDeleted = () => fs.commits.filter(u => u.kind === 'tx').flatMap(u => u.ops).filter(o => o.op === 'delete').map(o => o.id);
/** Batches committed — the offline path's only trace. Counted, so a test can say which kind of commit carried a save. */
const batchCommits = () => fs.units.filter(u => u.kind === 'batch' && u.state !== 'open').length;

// THE SESSION (Nov 2026). Every read waits for `sessionReady`. It is a one-shot promise in the app, so the
// mock hands out a THENABLE that defers to whichever promise a test set: settled for everybody, held for
// the one test that is about the wait — and no test depends on the order the others ran in.
/** @type {Promise<boolean>} */ let _session = Promise.resolve(true);
mock.module('../session.js', {
    namedExports: { sessionReady: { then: (/** @type {any} */ ok, /** @type {any} */ no) => _session.then(ok, no) } },
});

/** A read held open until the test releases it. The only way to express "a second load arrived
 *  while the first was still out", which is where every defect in block 1 lives. */
function gate() {
    /** @type {(rows: any[]) => void} */ let release = () => {};
    const promise = new Promise(res => { release = rows => res(rows); });
    return { promise, release };
}

let _n = 0;
/** The banner's words for each state are al-allowance-state.js's, shared with the Calendar's leave panel. */
const sheetLine = await import('../al-allowance-state.js');

/** A store with its own cache and coverage record, plus the renderer spies it was initialised with. */
async function freshStore() {
    // What the page knows of the allowances is kept in al-allowance-state.js, one account per page: a fresh store is a fresh page.
    sheetLine.resetAllowanceKnowledge();
    const store = await import(`../admin-override-store.js?n=${++_n}`);
    const calls = { table: 0, grid: 0, after: 0 };
    let staged = false;
    store.initOverrideStore({
        renderTable:    () => { calls.table += 1; },
        renderWeekGrid: () => { calls.grid  += 1; },
        holdsWork: () => staged,
        onAfterLoad:    () => { calls.after += 1; },
    });
    return { store, calls, stage: (/** @type {boolean} */ v) => { staged = v; } };
}

beforeEach(() => {
    _allowanceHandler = async () => [];
    _els = {};
    fs.reset();
    _handler = async () => [];
    _session = Promise.resolve(true);
});

const row = (/** @type {string} */ id, /** @type {string} */ member, /** @type {string} */ date) =>
    ({ id, memberName: member, date, type: 'shift', value: '09:00-17:00' });


describe('1 · the load never happens', () => {
    test('a member selected while another member is loading is still fetched', async () => {
        const { store } = await freshStore();
        const first = gate();
        _handler = async q => (q.member === 'A. One' ? first.promise : [row('b1', 'B. Two', '2026-09-01')]);

        // The shipped defect handed loadA's in-flight promise to the second caller, so B's query
        // never ran — and nothing anywhere reported that. Only the READ LIST can see it: the
        // returned promises are indistinguishable either way, because `loadOverrides` is `async`
        // and so wraps whatever it returns in a fresh promise.
        const loadA = store.loadOverrides({ member: 'A. One' });
        const loadB = store.loadOverrides({ member: 'B. Two' });

        first.release([row('a1', 'A. One', '2026-09-01')]);
        await Promise.all([loadA, loadB]);

        assert.deepEqual(reads().map(r => r.member), ['A. One', 'B. Two']);
        assert.equal(store.hasOverrideAuthorityFor('B. Two'), true);
        assert.equal(store.getAllOverrides().length, 2);
    });

    test('a repeat of the SAME query shares the flight rather than reading twice', async () => {
        const { store } = await freshStore();
        const held = gate();
        _handler = async () => held.promise;

        const one = store.loadOverrides({ member: 'A. One' });
        const two = store.loadOverrides({ member: 'A. One' });
        await tick();
        assert.equal(reads().length, 1, 'the second caller joins the flight rather than re-reading');

        held.release([row('a1', 'A. One', '2026-09-01')]);
        await Promise.all([one, two]);
        assert.equal(reads().length, 1, 'and no catch-up read follows it');
    });

    test('a queued load runs AFTER the one it is behind, never on top of it', async () => {
        const { store } = await freshStore();
        const all = gate();
        _handler = async q => (q.member ? [row('a2', 'A. One', '2026-09-02')] : all.promise);

        const loadAll    = store.loadOverrides({ everyone: true });
        const loadMember = store.loadOverrides({ everyone: false, member: 'A. One' });
        await tick();
        // The collection read is still out, so the member read must not have started yet — a member
        // slice written first and then buried under a wholesale read is the Calendar's eviction bug.
        assert.equal(reads().length, 1, 'the queued load waits rather than racing');

        all.release([row('a1', 'A. One', '2026-09-01'), row('c1', 'C. Three', '2026-09-01')]);
        await Promise.all([loadAll, loadMember]);

        assert.deepEqual(reads().map(r => r.member), [null, 'A. One']);
        // A. One's slice is the LATER read's, and the collection read's other member survived.
        assert.deepEqual(store.getAllOverrides().map(o => o.id).sort(), ['a2', 'c1']);
    });

    test('a failed load does not wedge the next one', async () => {
        const { store } = await freshStore();
        _handler = async () => { throw new Error('offline'); };
        await store.loadOverrides({ member: 'A. One' });

        _handler = async () => [row('a1', 'A. One', '2026-09-01')];
        await store.loadOverrides({ member: 'A. One' });
        assert.equal(reads().length, 2);
        assert.equal(store.getAllOverrides().length, 1);
    });

    // The boot read went out before the silent sign-in had landed — with no credential, which the rules
    // refuse — and nothing read again once it had. See loadOverrides' own comment.
    test('no read goes out until the session is there, and the first load reads once it is', async () => {
        const { store } = await freshStore();
        /** @type {(v: boolean) => void} */ let signedIn = () => {};
        _session = new Promise(res => { signedIn = res; });
        _handler = async () => [row('a1', 'A. One', '2026-09-01')];

        const boot = store.loadOverrides({ member: 'A. One' });
        await tick(); await tick();
        assert.equal(reads().length, 0, 'no read while the sign-in is still out');

        signedIn(true);
        await boot;
        assert.deepEqual(reads().map(r => r.member), ['A. One'], 'the held read runs, once, when the session lands');
        assert.equal(store.hasOverrideAuthorityFor('A. One'), true);
    });
});


describe('2 · the cache claims to know what it never read', () => {
    test('a member read grants authority over that member and nobody else', async () => {
        const { store } = await freshStore();
        _handler = async () => [row('a1', 'A. One', '2026-09-01')];
        await store.loadOverrides({ member: 'A. One' });

        assert.equal(store.hasOverrideAuthorityFor('A. One'), true);
        assert.equal(store.hasOverrideAuthorityFor('B. Two'), false);
        assert.equal(store.coversAllStaff(), false);
    });

    test('a member\'s read is of THEIR records, and the all-staff read is of the newest first — what each asks Firestore', async () => {
        // A filter on another field answers somebody else's records, or none, under this member's name; the all-staff read
        // is capped, so sorted the other way it lists the oldest and leaves out this month.
        const { store } = await freshStore();
        await store.loadOverrides({ everyone: false, member: 'A. One' });
        await store.loadOverrides({ everyone: true });
        // THE QUERY IS KEPT AS ASKED (24 Dec 2026): the field, the comparison and the sort were thrown away, so a member
        // read filtered on the wrong field, or an all-staff read of the OLDEST records first, passed every test here.
        assert.deepEqual(fs.queries.filter(q => q.collection === 'overrides').map(q => [q.collection, ...q.wheres.map(w => `${w.field} ${w.op}`),
            ...q.order.map(o => `${o.field} ${o.dir}`)]), [['overrides', 'memberName =='], ['overrides', 'date desc']]);
        assert.deepEqual(reads(), [{ member: 'A. One', cap: null }, { member: null, cap: store.OVERRIDES_QUERY_CAP + 1 }]);
    });

    test('a member with no overrides is still authoritatively known', async () => {
        // An empty slice and an unfetched member look identical in the data, which is exactly why
        // authority is answered from what was REQUESTED.
        const { store } = await freshStore();
        _handler = async () => [];
        await store.loadOverrides({ member: 'A. One' });
        assert.equal(store.hasOverrideAuthorityFor('A. One'), true);
    });

    test('a TRUNCATED collection read covers the list but not a write', async () => {
        const { store } = await freshStore();
        const cap = store.OVERRIDES_QUERY_CAP;
        _handler = async () => Array.from({ length: cap + 1 }, (_, i) => row(`x${i}`, 'A. One', '2026-09-01'));
        await store.loadOverrides({ everyone: true });

        assert.equal(store.isTruncated(), true);
        assert.equal(store.getAllOverrides().length, cap, 'the +1 probe row is dropped');
        assert.equal(store.coversAllStaff(), true, 'the LIST is covered');
        assert.equal(store.hasOverrideAuthorityFor('A. One'), false, 'a capped read is not a complete one');
    });

    test('a TRUNCATED read keeps a covered member\'s history from beyond the cap (review A12)', async () => {
        // The member stays authoritative after a capped read (withAll keeps `members`), so the rows
        // the capped read could not return must stay too — replacing the cache dropped them.
        const { store } = await freshStore();
        _handler = async () => [row('old', 'A. One', '2020-01-01'), row('a1', 'A. One', '2026-09-01')];
        await store.loadOverrides({ member: 'A. One' });
        const cap = store.OVERRIDES_QUERY_CAP;
        _handler = async () => Array.from({ length: cap + 1 }, (_, i) => row(`x${i}`, 'B. Two', '2026-09-01'));
        await store.loadOverrides({ everyone: true });

        assert.equal(store.hasOverrideAuthorityFor('A. One'), true);
        assert.ok(store.getAllOverrides().some(o => o.id === 'old'), 'the covered member\'s old leave is still counted');
    });

    test('a collection read at exactly the cap is complete, not truncated', async () => {
        const { store } = await freshStore();
        const cap = store.OVERRIDES_QUERY_CAP;
        _handler = async () => Array.from({ length: cap }, (_, i) => row(`x${i}`, 'A. One', '2026-09-01'));
        await store.loadOverrides({ everyone: true });

        assert.equal(store.isTruncated(), false);
        assert.equal(store.hasOverrideAuthorityFor('Z. Nine'), true);
    });

    test('a FAILED member load grants nothing and is reported as failed, not as empty', async () => {
        const { store } = await freshStore();
        _handler = async () => { throw new Error('offline'); };
        await store.loadOverrides({ member: 'A. One' });

        assert.equal(store.loadFailedFor('A. One'), 'error');
        assert.equal(store.hasOverrideAuthorityFor('A. One'), false);

        _handler = async () => [row('a1', 'A. One', '2026-09-01')];
        await store.loadOverrides({ member: 'A. One' });
        assert.equal(store.loadFailedFor('A. One'), '', 'a success clears the failure');
    });

    test('a COMPLETE All-staff read clears a member\'s failed read; a capped one does not', async () => {
        // The failure and the authority must not disagree: covered by a complete read is not "couldn't load".
        const { store } = await freshStore();
        const cap = store.OVERRIDES_QUERY_CAP;
        _handler = async () => { throw new Error('offline'); };
        await store.loadOverrides({ member: 'A. One' });
        _handler = async () => Array.from({ length: cap + 1 }, (_, i) => row(`x${i}`, 'B. Two', '2026-09-01'));
        await store.loadOverrides({ everyone: true });
        assert.equal(store.loadFailedFor('A. One'), 'error', 'a capped read does not answer for A. One');

        _handler = async () => [row('a1', 'A. One', '2026-09-01')];
        await store.loadOverrides({ everyone: true });
        assert.equal(store.hasOverrideAuthorityFor('A. One'), true, 'premise: the complete read covers A. One');
        assert.equal(store.loadFailedFor('A. One'), '', 'covered by a complete read, yet still reported as failed');
    });

    // RETRY AFTER A CAPPED "ALL STAFF" READ (whole-app check, Nov 2026). Left to its default, a Retry asked
    // for everybody again — the capped collection, which never covers the member — so it redrew the same
    // failure for ever. Only switching away and back, or a reload, got out.
    test('Retry after a capped All-staff read fetches the member whose own read failed', async () => {
        const { store } = await freshStore();
        const cap = store.OVERRIDES_QUERY_CAP;
        el('overrideTableBody');
        _handler = async () => Array.from({ length: cap + 1 }, (_, i) => row(`x${i}`, 'B. Two', '2026-09-01'));
        await store.loadOverrides({ everyone: true });
        el('fieldMember').value = 'A. One';   // then the manager picks somebody, and their read is dropped
        _handler = async q => { if (q.member) throw new Error('dropped'); return []; };
        await store.ensureMemberLoaded('A. One');
        assert.equal(store.loadFailedFor('A. One'), 'error', 'premise: the member read failed');

        fs.queries.length = 0;
        _handler = async q => (q.member ? [row('a1', 'A. One', '2026-09-01')] : Array.from({ length: cap + 1 }, (_, i) => row(`x${i}`, 'B. Two', '2026-09-01')));
        tryAgain(store);
        await store.whenLoadSettled();
        assert.deepEqual(reads(), [{ member: 'A. One', cap: null }], 'Retry reads the member, not the capped collection');
        assert.equal(store.hasOverrideAuthorityFor('A. One'), true);
        assert.equal(store.loadFailedFor('A. One'), '');
    });

    // …and its cousin: a member on screen whom only an earlier COMPLETE read covered loses cover when a later
    // refresh comes back capped. Nothing was failing, so nothing offered a Retry: "Loading…" for ever.
    test('a refresh that comes back capped reads the member on screen it no longer covers', async () => {
        const { store } = await freshStore();
        const cap = store.OVERRIDES_QUERY_CAP;
        el('fieldMember').value = 'B. Two'; el('fieldDate').value = '2026-09-07';
        _handler = async () => [row('a1', 'A. One', '2026-09-01')];
        await store.loadOverrides({ everyone: true });
        assert.equal(store.hasOverrideAuthorityFor('B. Two'), true, 'premise: a complete read covers everybody');

        fs.queries.length = 0;
        _handler = async q => (q.member ? [row('b1', 'B. Two', '2026-09-03')] : Array.from({ length: cap + 1 }, (_, i) => row(`x${i}`, 'A. One', '2026-09-01')));
        await store.loadOverrides();   // the return-to-page refresh: everybody, as the cache claims
        await store.whenLoadSettled();
        assert.deepEqual(reads(), [{ member: null, cap: cap + 1 }, { member: 'B. Two', cap: null }]);
        assert.equal(store.hasOverrideAuthorityFor('B. Two'), true);
    });

    test('a delete drops rows without widening what the cache claims', async () => {
        const { store } = await freshStore();
        _handler = async () => [row('a1', 'A. One', '2026-09-01'), row('a2', 'A. One', '2026-09-02')];
        await store.loadOverrides({ member: 'A. One' });

        store.landWrite([], ['a1'], () => {});
        assert.deepEqual(store.getAllOverrides().map(o => o.id), ['a2']);
        assert.equal(store.coversAllStaff(), false, 'removing a row learns nothing about anybody');
        assert.equal(store.hasOverrideAuthorityFor('B. Two'), false, 'a delete must not make the cache claim it holds another member');
    });

    test('a post-write cache mutation learns nothing either', async () => {
        const { store } = await freshStore();
        _handler = async () => [row('a1', 'A. One', '2026-09-01')];
        await store.loadOverrides({ member: 'A. One' });

        store.landWrite([row('a9', 'A. One', '2026-09-09')], ['a1'], () => {});
        store.landWrite([row('a9', 'A. One', '2026-09-09'), row('a10', 'A. One', '2026-10-01')], [], () => {});   // a9 again, as after a load
        assert.deepEqual(store.getAllOverrides().map(o => o.id), ['a10', 'a9'], 'each record once, newest first, the replaced one gone');
        assert.equal(store.coversAllStaff(), false);
    });
});


describe('2a · a write that lands while a read is running (landWrite)', () => {
    // Every save and every delete on the page comes through here. The read's snapshot was taken before the write, so
    // landing last it brings a deleted record back, or drops a saved one, until a reload.
    test('the older snapshot is corrected: what was deleted stays gone, what was saved stays, and the read draws them so', async () => {
        const { store } = await freshStore();
        _handler = async () => [row('a1', 'A. One', '2026-09-01'), row('a2', 'A. One', '2026-09-02')];
        await store.loadOverrides({ member: 'A. One' });
        const held = gate();
        _handler = async () => held.promise;
        const reading = store.loadOverrides({ everyone: true });
        await tick();
        /** @type {string[][]} */ const drawn = [];
        const draw = () => { drawn.push(store.getAllOverrides().map(o => o.id)); };
        store.initOverrideStore({ renderTable: draw, renderWeekGrid: () => {}, holdsWork: () => false, onAfterLoad: () => {} });
        assert.equal(store.landWrite([row('a3', 'A. One', '2026-09-03')], ['a1']), undefined, 'there is nothing for a caller to wait for');
        assert.deepEqual(drawn, [['a3', 'a2']], 'drawn at once: the reader does not wait for the read');
        held.release([row('a1', 'A. One', '2026-09-01'), row('a2', 'A. One', '2026-09-02'), row('b1', 'B. Two', '2026-08-01')]);
        await reading;
        assert.deepEqual(drawn.slice(1), [['a3', 'a2', 'b1']], 'the read drew the deleted record back, or lost the saved one, even for a moment');
    });

    // Back on the page after five minutes, the person on screen is read again; “All staff” is pressed, and queues. A booking made then was put back only
    // once the LAST read landed, so the first one's answer took it off the page between the two.
    test('with two reads queued, the first to land keeps it too; and a read asked for after it landed is believed over it', async () => {
        const { store } = await freshStore();
        const first = gate(), second = gate();
        _handler = async () => first.promise;
        const one = store.loadOverrides({ member: 'A. One' });
        await tick();
        _handler = async () => second.promise;
        const two = store.loadOverrides({ everyone: true });
        store.landWrite([row('a3', 'A. One', '2026-09-03')], []);
        first.release([row('a1', 'A. One', '2026-09-01')]);
        await one;
        assert.deepEqual(store.getAllOverrides().map(o => o.id), ['a3', 'a1'], 'gone from the page until the second read landed');
        second.release([row('a1', 'A. One', '2026-09-01')]);   // a colleague has deleted a3 since
        await two;
        assert.deepEqual(store.getAllOverrides().map(o => o.id), ['a1'], 'this read began after the save landed, so it is the newer of the two');
    });

    test('every landed write takes the last one\'s Undo away, before anything is drawn (admin-undo.js)', async () => {
        const { store } = await freshStore();
        /** @type {string[]} */ const order = [];
        store.initOverrideStore({ renderTable: () => {}, renderWeekGrid: () => {}, holdsWork: () => false, onAfterLoad: () => {}, onLanded: () => { order.push('undo gone'); } });
        store.landWrite([row('a3', 'A. One', '2026-09-03')], [], () => { order.push('drawn'); });
        store.landWrite([], ['a3'], () => { order.push('drawn'); });
        assert.deepEqual(order, ['undo gone', 'drawn', 'undo gone', 'drawn']);
    });

    // The line beside Save reads the days round the week, so a change no row shows can turn it (review, 2 Jan 2027).
    test('what the staged week comes to is said again on every change of records: a landed write, and a read that may not redraw the week', async () => {
        const { store } = await freshStore();
        Object.assign(_els, { fieldMember: { value: 'A. One' }, fieldDate: { value: '2026-09-01' } });
        /** @type {string[]} */ let said = []; let busy = true;
        store.initOverrideStore({ renderTable: () => {}, renderWeekGrid: () => { said.push('drawn'); }, recount: () => { said.push(store.getAllOverrides().map(o => o.id).join()); }, holdsWork: () => busy, onAfterLoad: () => {}, onLanded: () => {} });
        store.landWrite([row('a3', 'A. One', '2026-08-29')], []);
        store.landWrite([], ['a3']);
        assert.deepEqual(said, ['a3', ''], 'after the change, never before it');
        for (busy of [true, false]) {
            said = []; _handler = async () => [row('a1', 'A. One', '2026-08-30')];
            await store.loadOverrides({ member: 'A. One' });
            assert.equal(said.at(-1), busy ? 'a1' : 'drawn', 'a week drawn afresh counts itself');
        }
    });

    test('the read draws the list, the week and the leave figures on what was saved, and never the week over staged work', async () => {
        const { store } = await freshStore();
        _handler = async () => [row('a1', 'A. One', '2026-09-01')];
        /** @type {string[]} */ let order = []; let busy = false;
        Object.assign(_els, { fieldMember: { value: 'A. One' }, fieldDate: { value: '2026-09-01' } });
        const has = () => store.getAllOverrides().some(o => o.id === 'a3');
        store.initOverrideStore({ renderTable: () => { order.push(`list ${has()}`); }, renderWeekGrid: () => { order.push(`week ${has()}`); }, holdsWork: () => busy,
            onAfterLoad: () => { order.push(`leave ${has()}`); }, onLanded: () => {} });
        for (busy of [false, true]) {
            await store.loadOverrides({ member: 'A. One' });
            const held = gate();
            _handler = async () => held.promise;
            const reading = store.loadOverrides({ everyone: true });
            await tick();
            order = [];
            store.landWrite([row('a3', 'A. One', '2026-09-03')], []);
            assert.deepEqual(order, ['list true'], 'the list at once; the week is its writer\'s (syncWeekAfterOwnWrite)');
            held.release([row('a1', 'A. One', '2026-09-01')]);
            await reading;
            assert.deepEqual(order.slice(1), busy ? ['list true', 'leave true'] : ['list true', 'week true', 'leave true']);
            _handler = async () => [row('a1', 'A. One', '2026-09-01')];
        }
    });

    test('a read that FAILS leaves what was saved as it is, and the next read starts afresh', async () => {
        const { store } = await freshStore();
        await store.loadOverrides({ member: 'A. One' });
        const held = gate();
        _handler = async () => held.promise;
        const reading = store.loadOverrides({ everyone: true });
        await tick();
        store.landWrite([row('a3', 'A. One', '2026-09-03')], []);
        held.release(/** @type {any} */ (Promise.reject(new Error('dropped'))));
        await reading;
        assert.deepEqual(store.getAllOverrides().map(o => o.id), ['a3']);
        _handler = async () => [];
        await store.loadOverrides({ everyone: true });
        assert.deepEqual(store.getAllOverrides(), [], 'the list of what landed was kept past the reads it was for');
    });
});


describe('2b · the cache is newest first, whichever read filled it (whole-app check, Nov 2026)', () => {
    test('a member read, which Firestore answers in document-id order, is held newest first', async () => {
        // No `orderBy` on the member query (it needs no index), so ids decide the order: a roster import's
        // random id among the `m_<date>_…` manual ones. The Saved Changes list draws the cache as it stands.
        const { store } = await freshStore();
        _handler = async () => [row('m_2026-09-01_A', 'A. One', '2026-09-01'), row('Zx81', 'A. One', '2026-09-20'),
            row('m_2026-09-10_A', 'A. One', '2026-09-10'), row('aB3', 'A. One', '2026-08-30')];
        await store.loadOverrides({ member: 'A. One' });
        assert.deepEqual(store.getAllOverrides().map(o => o.date), ['2026-09-20', '2026-09-10', '2026-09-01', '2026-08-30']);
    });
});

describe('3 · the cache keeps what has been deleted', () => {
    test('a member read REPLACES that member’s slice', async () => {
        const { store } = await freshStore();
        _handler = async () => [row('a1', 'A. One', '2026-09-01'), row('a2', 'A. One', '2026-09-02')];
        await store.loadOverrides({ member: 'A. One' });

        // a1 was deleted by somebody else; the authoritative re-read no longer contains it.
        _handler = async () => [row('a2', 'A. One', '2026-09-02')];
        await store.loadOverrides({ member: 'A. One' });
        assert.deepEqual(store.getAllOverrides().map(o => o.id), ['a2']);
    });

    test('it leaves every other member alone', async () => {
        const { store } = await freshStore();
        _handler = async () => [row('a1', 'A. One', '2026-09-01'), row('b1', 'B. Two', '2026-09-01')];
        await store.loadOverrides({ everyone: true });

        // `everyone` must be said out loud here: it DEFAULTS to whatever the cache already claims,
        // so after an All-staff read a bare `{ member }` is still a collection read (deliberate —
        // it stops a later resync silently narrowing the list under an admin who opened All staff).
        _handler = async () => [];
        await store.loadOverrides({ everyone: false, member: 'A. One' });
        assert.deepEqual(store.getAllOverrides().map(o => o.id), ['b1']);
    });
});


describe('4 · the screen says something untrue', () => {
    test('a successful load does not paint over staged edits', async () => {
        const { store, calls, stage } = await freshStore();
        el('fieldMember').value = 'A. One';
        el('fieldDate').value   = '2026-09-01';
        stage(true);
        _handler = async () => [row('a1', 'A. One', '2026-09-01')];

        await store.loadOverrides({ member: 'A. One' });
        assert.equal(calls.table, 1, 'the list still refreshes');
        assert.equal(calls.grid, 0, 'the week grid is left alone while edits are staged');

        stage(false);
        await store.loadOverrides({ member: 'A. One' });
        assert.equal(calls.grid, 1, 'and is repainted once nothing is staged');
    });

    test('a refresh leaves a member’s list standing until it lands; the first read of a member draws the skeleton', async () => {
        const { store } = await freshStore();
        const body = el('overrideTableBody');
        const load = async (/** @type {string} */ member) => {
            const g = gate(); _handler = () => g.promise;
            body.innerHTML = 'THE LIST';
            const done = store.loadOverrides({ everyone: false, member });
            await tick();
            const during = body.innerHTML;
            g.release([]); await done;
            return during;
        };
        assert.notEqual(await load('A. One'), 'THE LIST', 'premise: the first read shows it is loading');
        assert.equal(await load('A. One'), 'THE LIST', 'the ticks were wiped before the list could keep them');
        assert.notEqual(await load('B. Two'), 'THE LIST', 'somebody else\'s rows never stand for a member not read');
    });

    test('a failed load repaints the week grid into its OWN failed state', async () => {
        const { store, calls } = await freshStore();
        el('overrideTableBody');
        el('listCount');
        _handler = async () => { throw new Error('offline'); };

        el('fieldMember').value = 'A. One';
        await store.loadOverrides({ everyone: false, member: 'A. One' });
        assert.equal(calls.grid, 1, 'a stopped load must not keep saying "Loading…"');
        assert.equal(calls.after, 1, 'and a leave preview waiting on it is told, or it says "Loading…" for ever');
        assert.match(_els.overrideTableBody.innerHTML, /Try again/);
        assert.equal(_els.listCount.textContent, 'Error');

        // RETRY, NOT RELOAD — it must re-run the query, and re-resolve the member FROM THE PAGE, or
        // an admin who has moved on since the failure re-fetches the member they have left.
        _handler = async () => [row('b1', 'B. Two', '2026-09-01')];
        el('fieldMember').value = 'B. Two';
        tryAgain(store);
        await store.whenLoadSettled();
        assert.deepEqual(reads().map(r => r.member), ['A. One', 'B. Two']);
    });

    // THE LIST IS THE PERSON ON SCREEN'S (27 Dec 2026). A read that STARTED for somebody they had moved off drew its
    // skeleton over the list on screen, and when it failed nothing drew that list again: "Loading saved changes…" for good.
    test('a read for somebody no longer on screen leaves the list on screen alone, whether it lands or fails', async () => {
        for (const fails of [false, true]) {
            const { store } = await freshStore();
            el('fieldMember').value = 'A. One';
            el('overrideTableBody').innerHTML = 'A. One’s changes';
            _handler = async () => { if (fails) throw new Error('network'); return []; };
            await store.loadOverrides({ everyone: false, member: 'B. Two' });
            assert.equal(el('overrideTableBody').innerHTML, 'A. One’s changes', fails ? 'the read failed' : 'the read landed');
        }
    });

    // A MANUAL RETRY THAT WORKED ANSWERS THE AUTOMATIC ONE (external review of v26.79). Offline, a failed
    // load leaves one retry waiting for the signal. Retry pressed once the signal was back worked, and the
    // later "online" event read the same thing a third time, for nothing.
    describe('the retry that waits for the signal', () => {
        /** @type {Array<[string, Function]>} */ let listeners = [];
        const realWindow = global.window;
        beforeEach(() => {
            listeners = [];
            global.window = /** @type {any} */ ({
                addEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => { listeners.push([t, fn]); },
                removeEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => { listeners = listeners.filter(([u, g]) => u !== t || g !== fn); },
            });
        });
        afterEach(() => { global.window = realWindow; });
        const goOnline = () => { const due = listeners.filter(([t]) => t === 'online'); listeners = listeners.filter(([t]) => t !== 'online'); due.forEach(([, fn]) => fn()); };
        /** Offline, as Firestore answers it: no error, but this device's own copy — here with a row, so it could be believed. */
        const offlineRead = async () => Object.assign([row('held', 'A. One', '2026-01-01')], { fromCache: true });

        for (const everyone of [false, true]) test(`Retry that succeeds cancels it: two reads, not three (${everyone ? 'all staff' : 'one member'})`, async () => {
            const { store } = await freshStore();
            el('overrideTableBody'); el('listCount');
            el('fieldMember').value = 'A. One';
            _handler = offlineRead;
            await store.loadOverrides({ everyone, member: 'A. One' });
            _handler = async () => [row('a1', 'A. One', '2026-09-01')];
            tryAgain(store);
            await store.whenLoadSettled();
            goOnline();
            await store.whenLoadSettled();
            assert.equal(reads().length, 2, 'the signal returning read again what Retry had already read');
        });

        test('with no manual retry, the signal returning still reads again by itself', async () => {
            const { store } = await freshStore();
            el('overrideTableBody'); el('listCount');
            el('fieldMember').value = 'A. One';
            _handler = offlineRead;
            await store.loadOverrides({ everyone: false, member: 'A. One' });
            _handler = async () => [row('a1', 'A. One', '2026-09-01')];
            goOnline();
            await store.whenLoadSettled();
            assert.equal(reads().length, 2);
            assert.equal(store.getAllOverrides().length, 1);
        });

        // BACK AFTER FIVE MINUTES: the list was swapped for a skeleton while it was read again, and with no signal for “can't be checked”, over records the page held.
        test('a list already read stays on screen while it is read again, and when that fails — the signal returning still reads', async () => {
            const { store, calls } = await freshStore();
            const body = el('overrideTableBody'), count = el('listCount');
            el('fieldMember').value = 'A. One';
            _handler = async () => [row('a1', 'A. One', '2026-09-01')];
            await store.loadOverrides({ everyone: false, member: 'A. One' });
            body.innerHTML = 'THE ROWS'; count.textContent = '1 saved change';
            /** @type {(v?: any) => void} */ let answer = () => {};
            _handler = async () => { await new Promise(r => { answer = r; }); return offlineRead(); };
            const again = store.loadOverrides({ everyone: false, member: 'A. One' });
            await new Promise(r => setImmediate(r));
            assert.deepEqual([body.innerHTML, count.textContent], ['THE ROWS', '1 saved change'], 'the reader lost their place');
            const drawn = calls.table;
            answer(); await again;
            assert.deepEqual([body.innerHTML, calls.table > drawn, listeners.length], ['THE ROWS', true, 1]);
            // Any other failure is not tried again by itself: one member's list says so as it is drawn (admin-saved-changes.test.mjs), All staff's here.
            /** @type {string[]} */ const over = [];
            body.insertAdjacentHTML = (/** @type {string} */ at, /** @type {string} */ html) => { over.push(at, html); };
            _handler = async () => { throw new Error('down'); };
            await store.loadOverrides({ everyone: false, member: 'A. One' });
            assert.deepEqual([body.innerHTML, over, store.loadFailedFor('A. One')], ['THE ROWS', [], 'error']);
            _handler = async () => [row('a1', 'A. One', '2026-09-01')];
            await store.loadOverrides({ everyone: true });
            body.innerHTML = 'THE ROWS'; _handler = async () => { throw new Error('down'); };
            await store.loadOverrides({ everyone: true });
            assert.equal(over[0], 'afterbegin');
            assert.match(over[1], /may be out of date.*data-retry="everyone"/s);
        });

        test('Try again says “Loading…” at once, in the list and in the week, not “Couldn’t load” until the answer', async () => {
            const { store, calls } = await freshStore();
            el('overrideTableBody'); const count = el('listCount');
            el('fieldMember').value = 'A. One';
            _handler = async () => { throw new Error('down'); };
            await store.loadOverrides({ everyone: false, member: 'A. One' });
            assert.deepEqual([count.textContent, store.loadFailedFor('A. One')], ['Error', 'error'], 'premise: it failed, and both say so');
            /** @type {(v?: any) => void} */ let answer = () => {};
            _handler = async () => { await new Promise(r => { answer = r; }); return []; };
            const week = calls.grid, again = store.loadOverrides({ everyone: false, member: 'A. One' });
            await new Promise(r => setImmediate(r));
            assert.deepEqual([count.textContent, !!store.loadFailedFor('A. One'), calls.grid > week], ['Loading…', false, true]);
            answer(); await again;
        });

        test('two failed reads leave ONE retry waiting, the latest — not one each', async () => {
            const { store } = await freshStore();
            el('overrideTableBody'); el('listCount');
            el('fieldMember').value = 'A. One';
            _handler = offlineRead;
            await store.loadOverrides({ everyone: false, member: 'A. One' });
            await store.loadOverrides({ everyone: true });
            assert.equal(listeners.length, 1);
            fs.queries.length = 0;
            _handler = async () => [row('a1', 'A. One', '2026-09-01')];
            goOnline();
            await store.whenLoadSettled();
            assert.deepEqual(reads().map(r => r.member), [null], 'the signal returning read twice');
        });

        test('what the device had kept is not taken for the records: nobody is covered, and the list says it is offline', async () => {
            for (const everyone of [false, true]) {
                _els = {};
                const { store } = await freshStore();
                el('overrideTableBody'); el('listCount');
                el('fieldMember').value = 'A. One';
                _handler = offlineRead;
                await store.loadOverrides({ everyone, member: 'A. One' });
                assert.deepEqual([store.hasOverrideAuthorityFor('A. One'), store.coversAllStaff(), store.getAllOverrides().length], [false, false, 0], `everyone: ${everyone}`);
                assert.match(_els.overrideTableBody.innerHTML, /You’re offline — saved changes can’t be checked until you reconnect\./);
            }
        });

        test('a member read does not answer a whole-collection retry', async () => {
            const { store } = await freshStore();
            el('overrideTableBody'); el('listCount');
            el('fieldMember').value = 'A. One';
            _handler = offlineRead;
            await store.loadOverrides({ everyone: true });
            _handler = async () => [row('a1', 'A. One', '2026-09-01')];
            await store.loadOverrides({ everyone: false, member: 'A. One' });
            goOnline();
            await store.whenLoadSettled();
            assert.deepEqual(reads().map(r => r.member), [null, 'A. One', null], 'everybody is still to be read');
        });
    });

    test('a failed REFRESH does not repaint over staged edits (review A10)', async () => {
        const { store, calls, stage } = await freshStore();
        el('overrideTableBody'); el('listCount');
        el('fieldMember').value = 'A. One';
        el('fieldDate').value   = '2026-09-01';
        stage(true);
        _handler = async () => { throw new Error('offline'); };
        await store.loadOverrides({ everyone: true });
        assert.equal(calls.grid, 0, 'the staged rows belong to a member already loaded — keep them');
    });

    test('nobody selected runs no query at all, and still settles', async () => {
        const { store, calls } = await freshStore();
        _handler = async () => { throw new Error('should not be called'); };

        await store.loadOverrides({ everyone: false, member: '' });
        assert.equal(reads().length, 0, 'pretending to have loaded would grant authority over nobody read');
        assert.equal(store.hasOverrideAuthorityFor(''), false);
        assert.equal(calls.table, 1, 'the list is left on "Loading…" for ever, rather than saying nobody is chosen');
        await store.whenOverridesReady();          // resolves, so a write gate cannot hang
    });

    // Pick B, go back to A, and B's read fails: A's loaded list was replaced by "Couldn't load saved changes" (Admin
    // audit, 27 Dec 2026).
    test('a read that fails says so in the list only for the person on screen, or for everybody', async () => {
        for (const [on, opts, says] of /** @type {Array<[string, any, boolean]>} */ ([
            ['A. One', { everyone: false, member: 'B. Two' }, false], ['B. Two', { everyone: false, member: 'B. Two' }, true],
            ['A. One', { everyone: true, member: '' }, true],
        ])) {
            const { store } = await freshStore();
            el('fieldMember').value = on;
            el('overrideTableBody').innerHTML = 'their list'; el('listCount').textContent = '4 saved changes';
            _handler = async () => { throw new Error('down'); };
            await store.loadOverrides(opts);
            assert.equal(/Couldn’t load/.test(el('overrideTableBody').innerHTML), says, `on ${on}: the list`);
            assert.equal(el('listCount').textContent === 'Error', says, `on ${on}: the count`);
            if (opts.member) assert.equal(store.loadFailedFor(opts.member), 'error', 'the failure itself is kept, for when they are chosen');
        }
    });

    test('the selected member is read from the page when the caller names nobody', async () => {
        const { store } = await freshStore();
        el('fieldMember').value = 'B. Two';
        _handler = async () => [row('b1', 'B. Two', '2026-09-01')];

        await store.loadOverrides();
        assert.deepEqual(reads().map(r => r.member), ['B. Two']);
    });

    test('ensureMemberLoaded is a no-op for a member already covered', async () => {
        const { store } = await freshStore();
        _handler = async () => [row('a1', 'A. One', '2026-09-01')];
        await store.loadOverrides({ member: 'A. One' });
        await store.ensureMemberLoaded('A. One');
        assert.equal(reads().length, 1, 'switching back to a loaded member must not flash a loading state');

        await store.ensureMemberLoaded('B. Two');
        assert.equal(reads().length, 2);
    });
});

// 5 · a delete takes the copies it hides, and nothing it does not
// The REAL `withManualDuplicates` — admin-saved-changes.test.mjs mocks this module, so until v24.53
// nothing exercised it through a seeded cache. The defect it pins: deleting the STALE copy of a day
// with two manual records also deleted the one on screen, under a receipt that called it "older".
describe('5 · withManualDuplicates widens a delete only to what it outranks', () => {
    const at = (/** @type {number} */ ms) => ({ toMillis: () => ms });
    const manual = (/** @type {string} */ id, /** @type {number} */ ms) => ({ ...row(id, 'G. Miller', '2026-06-16'), createdAt: at(ms) });
    const seed = async (/** @type {any[]} */ rows) => { const { store } = await freshStore(); store.setAllOverrides(rows); return store; };

    test('deleting the copy ON SCREEN takes the older one with it, or the older one resurfaces', async () => {
        const store = await seed([manual('old', 1000), manual('new', 2000)]);
        assert.deepEqual([...store.withManualDuplicates(['new'])].sort(), ['new', 'old']);
    });

    test('deleting the STALE copy leaves the one on screen alone', async () => {
        const store = await seed([manual('old', 1000), manual('new', 2000)]);
        assert.deepEqual([...store.withManualDuplicates(['old'])], ['old'],
            'the newer record is what the day shows — deleting the leftover must not take it');
    });

    test('an exact TIE is broken one way, so deleting one copy never takes both (v24.57)', async () => {
        const store = await seed([manual('a', 1000), manual('b', 1000)]);
        const fromA = [...store.withManualDuplicates(['a'])].sort();
        const fromB = [...store.withManualDuplicates(['b'])].sort();
        assert.ok(!(fromA.length === 2 && fromB.length === 2), 'one of the two must be deletable alone');
        assert.equal(fromA.length + fromB.length, 3, 'and the other still takes its leftover with it');
    });

    test('never another member, another date, or a roster import', async () => {
        const store = await seed([
            manual('mine', 2000),
            { ...row('other-member', 'S. Siexample', '2026-06-16'), createdAt: at(1000) },
            { ...row('other-date', 'G. Miller', '2026-06-17'), createdAt: at(1000) },
            { ...row('import', 'G. Miller', '2026-06-16'), source: 'roster_import', createdAt: at(1000) },
        ]);
        assert.deepEqual([...store.withManualDuplicates(['mine'])], ['mine']);
        assert.deepEqual([...store.withManualDuplicates(['import'])], ['import'], 'an import is deleted alone');
    });
});

// 5b · a bulk delete's chunks never split a day (v25.89, review)
// Each chunk is its own transaction, so a colleague's edit can stop a bulk delete between two of them.
// The older copies used to follow every ticked row, so a ticked row could land in one chunk and the copy
// it hides in the next: stopped there, the copy resurfaced as the day's value under "Deleted N".
describe('5b · deleteChunks keeps each ticked row with the copies it hides', () => {
    const at = (/** @type {number} */ ms) => ({ toMillis: () => ms });
    const manual = (/** @type {string} */ id, /** @type {string} */ date, /** @type {number} */ ms) => ({ ...row(id, 'G. Miller', date), createdAt: at(ms) });
    const seed = async (/** @type {any[]} */ rows) => { const { store } = await freshStore(); store.setAllOverrides(rows); return store; };

    test('a ticked row and its older copy share a chunk, even where the copy would have spilled into the next', async () => {
        const store = await seed([manual('a', '2026-06-15', 2000), manual('b', '2026-06-16', 2000), manual('b-old', '2026-06-16', 1000)]);
        assert.deepEqual(store.deleteChunks(['a', 'b'], 2), [['a'], ['b', 'b-old']], 'b was split from the copy it hides');
    });

    test('every id once, chunks no larger than the limit, nothing lost', async () => {
        const rows = Array.from({ length: 7 }, (_, i) => manual(`r${i}`, `2026-06-${10 + i}`, 2000));
        const store = await seed(rows);
        const chunks = store.deleteChunks(rows.map(r => r.id), 3);
        assert.deepEqual(chunks.map((/** @type {string[]} */ c) => c.length), [3, 3, 1]);
        assert.deepEqual(chunks.flat().sort(), rows.map(r => r.id).sort());
    });

    test('a copy that was itself ticked is deleted once, with the row that hides it', async () => {
        const store = await seed([manual('new', '2026-06-16', 2000), manual('old', '2026-06-16', 1000)]);
        assert.deepEqual(store.deleteChunks(['new', 'old'], 200), [['new', 'old']]);
    });
});

// 6 · a delete may not destroy a colleague's newer edit (Oct 2026; ONE transaction, v25.89)
// Admin's cache never refreshes on its own, and a manual record has one id per member and day, so a
// delete aimed at what a manager saw this morning removed what a colleague had written since. The
// external review (Nov 2026) found the two gaps left after the first fix, and both are pinned here:
// the comparison was a separate read before a separate batch (a colleague's edit could land between),
// and it compared three fields (a January day moved to the other allowance compared equal).
describe('6 · a delete compares what it removes with what the page showed, in ONE transaction', () => {
    const seed = async (/** @type {any[]} */ rows) => { const { store } = await freshStore(); store.setAllOverrides(rows.map(r => ({ ...r }))); return store; };
    const al = { id: 'm_2026-06-16_G.%20Miller', memberName: 'G. Miller', date: '2026-06-16', type: 'annual_leave',
        value: 'AL', note: '', source: 'manual', changedBy: 'G. Miller', createdAt: { toMillis: () => 1_000 } };
    const refused = (/** @type {any} */ store) => (/** @type {any} */ e) => e.code === store.DELETE_REFUSED && e.line === store.CHANGED_ELSEWHERE_LINE;

    test('unchanged on the server → deleted, in one transaction', async () => {
        const store = await seed([al]);
        serverWrite(al.id, { ...al });
        await store.deleteIfUnchanged(store.asShown([al.id]));
        assert.deepEqual(txDeleted(), [al.id]);
        assert.equal(_server.has(al.id), false);
    });

    test('a colleague changed the day BEFORE the delete read it → refused, nothing deleted', async () => {
        const store = await seed([al]);
        serverWrite(al.id, { ...al, type: 'rdw', value: '09:00-17:00', createdAt: { toMillis: () => 2_000 } });
        await assert.rejects(store.deleteIfUnchanged(store.asShown([al.id])), refused(store));
        assert.deepEqual(txDeleted(), []);
    });

    test('a colleague changed it AFTER the read and before the commit → run again, refused, and the colleague\'s edit survives', async () => {
        // The review's reproduction: Editor A checks the leave, Editor B replaces it with a worked shift,
        // A's delete commits and removes B's shift. Inside a transaction the stale read makes Firestore
        // run the function again, and the second run meets the shift.
        const store = await seed([al]);
        serverWrite(al.id, { ...al });
        fs.betweenReadAndCommit = () => serverWrite(al.id, { ...al, type: 'rdw', value: '09:00-17:00', changedBy: 'S. Manager', createdAt: { toMillis: () => 2_000 } });
        await assert.rejects(store.deleteIfUnchanged(store.asShown([al.id])), refused(store));
        assert.equal(_server.get(al.id)?.type, 'rdw', 'the shift a colleague saved is still there');
        assert.equal(fs.txRuns, 2, 'the transaction ran again because what it had read had changed');
        assert.deepEqual(txDeleted(), []);
    });

    test('only the ALLOWANCE changed — the same AL, the same value — is still a change (the review\'s second finding)', async () => {
        const store = await seed([al]);
        serverWrite(al.id, { ...al, leaveYear: 2026, createdAt: { toMillis: () => 2_000 } });
        await assert.rejects(store.deleteIfUnchanged(store.asShown([al.id])), refused(store));
        // …and not only through the revision: the same stamp with the allowance moved is refused too.
        serverWrite(al.id, { ...al, leaveYear: 2026 });
        await assert.rejects(store.deleteIfUnchanged(store.asShown([al.id])), refused(store));
    });

    test('re-saved with the very same values is still a change: its revision moved', async () => {
        const store = await seed([al]);
        serverWrite(al.id, { ...al, createdAt: { toMillis: () => 5_000 } });
        await assert.rejects(store.deleteIfUnchanged(store.asShown([al.id])), refused(store));
    });

    test('already gone on the server → no difference; nothing is refused, and it is named, so an Undo leaves it gone', async () => {
        const store = await seed([al]);
        assert.deepEqual([...await store.deleteIfUnchanged(store.asShown([al.id]))], [al.id], 'an Undo would bring back what a colleague had cancelled');
        assert.equal(_server.has(al.id), false);
        serverWrite(al.id, { ...al });
        assert.deepEqual([...await store.deleteIfUnchanged(store.asShown([al.id]))], [], 'this one was deleted here');
    });

    test('an id the page does not hold, with a record under it on the server → refused: nobody was shown it', async () => {
        const store = await seed([]);
        serverWrite(al.id, { ...al });
        await assert.rejects(store.deleteIfUnchanged([al.id]), refused(store));
        assert.ok(_server.has(al.id));
    });

    test('what the person SAW is compared — not what a later load put in the cache', async () => {
        const store = await seed([al]);
        serverWrite(al.id, { ...al });
        const shown = store.asShown([al.id]);                                  // at the press
        const newer = { ...al, leaveYear: 2026, createdAt: { toMillis: () => 3_000 } };
        serverWrite(al.id, newer);
        store.setAllOverrides([{ ...newer }]);                                  // a load lands before the delete runs
        await assert.rejects(store.deleteIfUnchanged(shown), refused(store));
        assert.ok(_server.has(al.id), 'the newer record a load brought in was not deleted on the strength of the old one');
    });

    test('a row as shown WINS over the same id given bare — the week save hands both', async () => {
        // executeSave passes the rows it captured at the press and then every id it deletes; were the bare
        // id to win, the comparison would be with whatever a later load put in the cache.
        const store = await seed([al]);
        serverWrite(al.id, { ...al });
        const shown = store.asShown([al.id])[0];
        const newer = { ...al, leaveYear: 2026, createdAt: { toMillis: () => 3_000 } };
        serverWrite(al.id, newer);
        store.setAllOverrides([{ ...newer }]);
        await assert.rejects(store.commitIfUnchanged([shown, al.id], () => {}), refused(store));
        await assert.rejects(store.commitIfUnchanged([al.id, shown], () => {}), refused(store), 'in either order');
    });

    test('a rewrite that DEPENDS on a record refuses when it has gone, in its own words', async () => {
        const store = await seed([al]);
        await assert.rejects(store.commitIfUnchanged([al], () => { throw new Error('the write must not run'); },
            { mustExist: [al.id], line: 'gone since' }), (/** @type {any} */ e) => e.code === store.DELETE_REFUSED && e.line === 'gone since');
    });

    test('a transaction that cannot reach the server says so — not turned into a refusal — and deletes nothing', async () => {
        const store = await seed([al]);
        serverWrite(al.id, { ...al });
        fs.failTransactions({ error: Object.assign(new Error('offline'), { code: 'unavailable' }) });
        await assert.rejects(store.deleteIfUnchanged(store.asShown([al.id])), (/** @type {any} */ e) => e.code === 'unavailable');
        assert.ok(_server.has(al.id));
    });

    test('the PRE-CHECK a long bulk delete runs first sees the allowance change too', async () => {
        const store = await seed([al]);
        serverWrite(al.id, { ...al });
        assert.equal(await store.staleDeleteVerdict([al.id]), null);
        serverWrite(al.id, { ...al, leaveYear: 2026 });
        assert.equal(await store.staleDeleteVerdict([al.id]), store.CHANGED_ELSEWHERE_LINE);
    });

    // "Gone is not a difference" was held for the transaction alone (above). The pre-check has its own line for it
    // (findChangedSince); with it deleted every suite stayed green, and a long bulk delete listing one row a colleague
    // had already removed was refused whole (test audit, 22 Dec 2026).
    test('…and calls a row that has ALREADY GONE no difference, as the transaction does: a long delete is not refused over it', async () => {
        const store = await seed([al]);
        assert.equal(_server.has(al.id), false, 'premise: nothing on the server under the listed row\'s id');
        assert.equal(await store.staleDeleteVerdict([al.id]), null);
    });

    test('…and asks about EVERY row of a long list: a change on the 23rd of 25 refuses it, as one on the 1st would', async () => {
        // The rows are read twenty at a time; reading the first twenty again for the rest passed every test here (24 Dec 2026).
        const rows = Array.from({ length: 25 }, (_, i) => ({ ...al, id: `r${i}`, memberName: `M. ${i}` }));
        const store = await seed(rows);
        for (const r of rows) serverWrite(r.id, { ...r });
        assert.equal(await store.staleDeleteVerdict(rows.map(r => r.id)), null, 'premise: nothing has changed');
        serverWrite('r22', { ...rows[22], leaveYear: 2026 });
        assert.equal(await store.staleDeleteVerdict(rows.map(r => r.id)), store.CHANGED_ELSEWHERE_LINE);
    });

    test('an offline-cache answer, or no answer, refuses the pre-check — it could not be made', async () => {
        const store = await seed([al]);
        serverWrite(al.id, { ...al });
        fs.cacheReads({ via: 'getDoc' });
        assert.equal(await store.staleDeleteVerdict([al.id]), store.UNCHECKED_DELETE_LINE);
        fs.cacheReads(null); fs.failReads({ via: 'getDoc' });
        assert.equal(await store.staleDeleteVerdict([al.id]), store.UNCHECKED_DELETE_LINE);
    });
    // A COMMIT WHOSE ANSWER WAS LOST (v25.89, review)
    // Firestore re-runs the function after `unavailable` on the commit, and the commit may have landed.
    test('a delete re-run after its own commit landed finds its rows gone — no difference, no refusal', async () => {
        const store = await seed([al]);
        serverWrite(al.id, { ...al });
        fs.landsUnanswered = 1;
        await store.deleteIfUnchanged(store.asShown([al.id]));
        assert.equal(_server.has(al.id), false);
        assert.equal(fs.txRuns, 2, 'premise: the function ran again after the commit landed');
    });

    test('a REWRITE re-run after its own commit landed is refused — unless `alreadyDone` recognises it, and then nothing more is written', async () => {
        const moved = { ...al, leaveYear: 2026, createdAt: { toMillis: () => 9_000 } };
        /** @param {any} store @param {any} [opts] */
        const run = (store, opts = {}) => {
            let writes = 0;
            const p = store.commitIfUnchanged([al], (/** @type {any} */ tx) => { writes++; tx.set(refOf(al.id), moved); }, { mustExist: [al.id], ...opts });
            return { p, writes: () => writes };
        };
        let store = await seed([al]);
        serverWrite(al.id, { ...al }); fs.landsUnanswered = 1;
        const bare = run(store);
        await assert.rejects(bare.p, refused(store), 'premise: without the predicate the re-run calls its own write a colleague\'s');
        assert.equal(_server.get(al.id)?.leaveYear, 2026, 'premise: and yet it had saved');

        store = await seed([al]);
        serverWrite(al.id, { ...al }); fs.landsUnanswered = 1;
        const known = run(store, { alreadyDone: (/** @type {Map<string, any>} */ latest) => latest.get(al.id)?.leaveYear === 2026 });
        const res = await known.p;
        assert.equal(res.done, true, 'a save that landed reported as refused');
        assert.equal(known.writes(), 1, 'the re-run wrote again');
        assert.equal(res.latest.get(al.id)?.leaveYear, 2026, 'and the caller is handed the server\'s copy');
    });

    // A SAVE THAT KEEPS ITS OWN RECORD (`record`; the confirmed leave of a line move, al-line-move-save.js). The record is
    // written with the days, so finding it on the re-run IS the answer. No test in this lane passed one (24 Dec 2026).
    test('a save that writes a record of itself is known by it on the re-run: done, and written once', async () => {
        const store = await seed([al]);
        serverWrite(al.id, { ...al });
        fs.landsUnanswered = 1;
        const ref = refOf('move-1');
        let writes = 0;
        const res = await store.commitIfUnchanged([al], (/** @type {any} */ tx) => { writes++;
            tx.set(refOf(al.id), { ...al, leaveYear: 2026, createdAt: { toMillis: () => 9_000 } }); tx.set(ref, { savedBy: 'A. Manager' }); },
            { mustExist: [al.id], record: { ref, landed: (/** @type {any} */ now) => now !== null } });
        assert.deepEqual([res.done, writes, fs.txRuns], [true, 1, 2], 'its own landed save was refused as a colleague\'s, or written again');
        assert.equal(_server.get('move-1')?.savedBy, 'A. Manager');
        // CONTROL: no record there yet, and the day has changed: refused, as ever.
        serverWrite('move-1', null);
        await assert.rejects(store.commitIfUnchanged([al], () => { writes++; }, { mustExist: [al.id],
            record: { ref, landed: (/** @type {any} */ now) => now !== null } }), refused(store));
        assert.equal(writes, 1);
    });

    test('`alreadyDone` is asked only on the re-run, where the record differs', async () => {
        const moved = { ...al, leaveYear: 2026, createdAt: { toMillis: () => 9_000 } };
        const store = await seed([al]);
        serverWrite(al.id, { ...al }); fs.landsUnanswered = 1;
        let asked = 0;
        const res = await store.commitIfUnchanged([al], (/** @type {any} */ tx) => tx.set(refOf(al.id), moved), { mustExist: [al.id],
            alreadyDone: (/** @type {Map<string, any>} */ latest) => { asked++; return latest.get(al.id)?.leaveYear === 2026; } });
        assert.deepEqual([res.done, asked, fs.txRuns], [true, 1, 2]);
    });

    // GONE ON THE FIRST ATTEMPT CAN BE A COLLEAGUE'S DELETE (`mustExistFirst`, 29 Nov 2026)
    test('`mustExistFirst`: a row gone on the FIRST attempt is a colleague’s delete — refused by its date, nothing written', async () => {
        const store = await seed([al]);
        let writes = 0;
        await assert.rejects(store.commitIfUnchanged([al], () => { writes++; }, { mustExistFirst: [al.id] }),
            (/** @type {any} */ e) => e.code === store.DELETE_REFUSED && JSON.stringify(e.dates) === JSON.stringify([al.date]));
        assert.equal(writes, 0);
        // Without it, gone stays "no difference", as for every other caller.
        await store.commitIfUnchanged([al], () => { writes++; });
        assert.equal(writes, 1);
    });

    test('`mustExistFirst`: a re-run after its own delete landed with the answer lost still finds gone as gone — not refused', async () => {
        const store = await seed([al]);
        serverWrite(al.id, { ...al });
        fs.landsUnanswered = 1;
        await store.commitIfUnchanged([al], (/** @type {any} */ tx) => tx.delete(refOf(al.id)), { mustExistFirst: [al.id] });
        assert.equal(_server.has(al.id), false);
        assert.equal(fs.txRuns, 2, 'premise: the re-run met its own delete');
    });

    test('`alreadyDone` is asked only when something differs — an unchanged day is simply written', async () => {
        const store = await seed([al]);
        serverWrite(al.id, { ...al });
        let asked = 0;
        const res = await store.commitIfUnchanged([al], (/** @type {any} */ tx) => tx.delete(refOf(al.id)), { alreadyDone: () => { asked++; return true; } });
        assert.equal(res.done, false);
        assert.equal(asked, 0);
        assert.equal(_server.has(al.id), false);
    });
});


// 7 · AN ORDINARY SAVE IS CHECKED TOO, WHENEVER THE SERVER CAN BE ASKED (v25.90)
// Until v25.90 only a save that deleted was checked, so of two managers saving one day the later simply
// won. `commitChecked` reads each day a save writes in the same transaction as the write, and refuses
// unless the day still holds what the page showed; offline it is a batch, held and unchecked, as before.
describe('7 · an ordinary save is checked too, whenever the server can be asked (v25.90)', () => {
    const FIXED = 'm_2026-06-16_G.%20Miller', DAY = '2026-06-16';
    const rec = (/** @type {any} */ over = {}) => ({ memberName: 'G. Miller', date: DAY, type: 'shift', value: '07:00-15:00',
        note: '', source: 'manual', changedBy: 'A. Manager', ...over });
    /** A save of the day, shaped as the week grid's: `replaces` deleted, the record set at the fixed id. */
    const saveDay = (/** @type {string[]} */ replaces = []) => (/** @type {any} */ w) => {
        replaces.forEach(id => w.delete(refOf(id)));
        w.set(refOf(FIXED), { ...rec(), createdAt: null });
    };
    const seed = async (/** @type {any[]} */ rows) => { const { store } = await freshStore(); store.setAllOverrides(rows.map(r => ({ ...r }))); return store; };
    /** @type {string[][]} */ let named = [];
    const line = (/** @type {string[]} */ dates) => { named.push(dates); return `changed: ${dates.join(', ')}`; };
    const refused = (/** @type {any} */ store) => (/** @type {any} */ e) => e.code === store.DELETE_REFUSED && /^changed: /.test(e.line);
    /** Run `fn` on a device that says it is OFFLINE, then put navigator back. @template T @param {() => Promise<T>} fn */
    async function offline(fn) {
        const was = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
        Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true });
        try { return await fn(); } finally {
            if (was) Object.defineProperty(globalThis, 'navigator', was); else delete (/** @type {any} */ (globalThis)).navigator;
        }
    }
    beforeEach(() => { named = []; });

    test('a day that showed nothing and still holds nothing → written, in ONE transaction, never a batch', async () => {
        const store = await seed([]);
        const res = await store.commitChecked(saveDay(), { shownFor: () => null, line });
        assert.deepEqual(res, { checked: true, done: false, goneFirst: new Set() });
        assert.equal(fs.txRuns, 1);
        assert.equal(batchCommits(), 0, 'an online save went out unchecked');
        assert.equal(_server.get(FIXED)?.value, '07:00-15:00');
    });

    test('a colleague saved the day since → refused, nothing written, and the refusal is handed the DAY', async () => {
        const store = await seed([]);
        serverWrite(FIXED, rec({ type: 'annual_leave', value: 'AL', changedBy: 'S. Siexample' }));
        await assert.rejects(store.commitChecked(saveDay(), { shownFor: () => null, line }), refused(store));
        assert.equal(_server.get(FIXED)?.type, 'annual_leave', "the colleague's leave was overwritten");
        assert.deepEqual(named, [[DAY]]);
    });

    test('the record the day showed has CHANGED since → refused', async () => {
        const shown = { id: FIXED, ...rec({ type: 'annual_leave', value: 'AL' }), createdAt: { toMillis: () => 1_000 } };
        const store = await seed([shown]);
        serverWrite(FIXED, { ...shown, type: 'sick', value: 'SICK', createdAt: { toMillis: () => 2_000 } });
        await assert.rejects(store.commitChecked(saveDay(), { shownFor: () => shown, line }), refused(store));
        assert.equal(_server.get(FIXED)?.type, 'sick');
    });

    test('the record the day showed has GONE since → refused, not quietly put back as something else', async () => {
        const shown = { id: FIXED, ...rec({ type: 'annual_leave', value: 'AL' }), createdAt: { toMillis: () => 1_000 } };
        const store = await seed([shown]);   // and the server no longer holds it: a colleague cancelled the leave
        await assert.rejects(store.commitChecked(saveDay(), { shownFor: () => shown, line }), refused(store));
        assert.equal(_server.has(FIXED), false);
    });

    // (A roster PDF's entry is never what a save replaces, since v31.05: `idsReplacedBy`.)
    test('a day that showed an OLDER hand-made record, unchanged → written, and the one it replaces deleted', async () => {
        const older = { id: 'older-1', memberName: 'G. Miller', date: DAY, type: 'shift', value: '06:20-14:20', note: '', source: 'manual', createdAt: { toMillis: () => 1 } };
        const store = await seed([older]);
        serverWrite('older-1', { ...older });
        const res = await store.commitChecked(saveDay(['older-1']), { shownFor: () => older, line });
        assert.equal(res.checked, true);
        assert.equal(_server.has('older-1'), false);
        assert.equal(_server.get(FIXED)?.value, '07:00-15:00');
    });

    test('what the ROW showed decides — a colleague\'s record a later read put in the cache is still a change', async () => {
        const theirs = { id: FIXED, ...rec({ type: 'rdw', value: '14:00-22:00', changedBy: 'S. Siexample' }), createdAt: { toMillis: () => 2_000 } };
        const store = await seed([theirs]);           // the cache holds it now…
        serverWrite(FIXED, { ...theirs });
        await assert.rejects(store.commitChecked(saveDay(), { shownFor: () => null, line }), refused(store), '…but the row was drawn before it, showing nothing');
        assert.equal(_server.get(FIXED)?.type, 'rdw');
    });

    test('a commit whose answer was lost is recognised as this save: done, not refused, not written twice', async () => {
        const store = await seed([]);
        fs.landsUnanswered = 1;
        const res = await store.commitChecked(saveDay(), { shownFor: () => null, line });
        assert.deepEqual(res, { checked: true, done: true, goneFirst: new Set() });
        assert.equal(fs.txRuns, 2, 'premise: the function ran again after the commit landed');
        assert.deepEqual(named, [], 'a save that landed was reported as a colleague\'s change');
    });

    test('a record exactly like this save but carrying the leave sheet Save’s mark is that Save’s — refused, never taken for this one (v26.15)', async () => {
        // The admin's own save of a day the leave sheet's Save has just written, field for field, from a row
        // drawn before it landed. Called "done", the day would stay the Save's, and its Undo would take back
        // leave the admin believes was booked here (al-leave-log.js → the mark).
        const store = await seed([]);
        serverWrite(FIXED, { ...rec(), uploadId: 'LeaveSheetSave000001', createdAt: null });
        await assert.rejects(store.commitChecked(saveDay(), { shownFor: () => null, line }), refused(store));
        assert.equal(_server.get(FIXED)?.uploadId, 'LeaveSheetSave000001', 'the Save’s record was left as it was');
        assert.deepEqual(named, [[DAY]]);
    });

    test('a colleague\'s IDENTICAL save is still a colleague\'s — refused, never taken for this one', async () => {
        const store = await seed([]);
        serverWrite(FIXED, { ...rec({ changedBy: 'S. Siexample' }), createdAt: null });
        await assert.rejects(store.commitChecked(saveDay(), { shownFor: () => null, line }), refused(store));
        assert.equal(_server.get(FIXED)?.changedBy, 'S. Siexample');
    });

    test('"already done" needs EVERY day of the save on the server — one of two matching is somebody else\'s write', async () => {
        // An invented member's save of two days, and the server holds a record exactly like ONE of them that no
        // row showed. A transaction lands whole or not at all, so that is not this save: refused. Called done
        // (one day matching), the other day would never have been written, with the save reported a success.
        const store = await seed([]);
        const day = (/** @type {string} */ date) => ({ id: `m_${date}_Q.%20Example`, data: { memberName: 'Q. Example', date,
            type: 'shift', value: '07:00-15:00', note: '', source: 'manual', changedBy: 'A. Manager' } });
        const a = day('2026-06-16'), b = day('2026-06-17');
        serverWrite(a.id, { ...a.data, createdAt: null });
        const write = (/** @type {any} */ w) => { for (const d of [a, b]) w.set(refOf(d.id), { ...d.data, createdAt: null }); };
        await assert.rejects(store.commitChecked(write, { shownFor: () => null, line }), refused(store));
        assert.equal(_server.has(b.id), false, 'nothing was written');
        assert.deepEqual(named, [['2026-06-16']]);
    });

    test('a save that writes no day is never "done" — an empty comparison would call every refusal success', async () => {
        const shown = { id: 'k1', ...rec({ date: '2026-06-17', type: 'annual_leave', value: 'AL' }), createdAt: { toMillis: () => 1_000 } };
        const store = await seed([shown]);
        serverWrite('k1', { ...shown, value: 'SICK', type: 'sick', createdAt: { toMillis: () => 2_000 } });
        // Nothing set and nothing deleted, so every comparison `alreadyDone` could make is over an empty list.
        await assert.rejects(store.commitChecked(() => {}, { shownFor: () => null, removed: [shown], line, holdOffline: false }), refused(store));
        await assert.rejects(store.commitChecked((/** @type {any} */ w) => w.delete(refOf('k1')), { shownFor: () => null, removed: [shown], line, holdOffline: false }), refused(store));
        assert.equal(_server.get('k1')?.type, 'sick', 'the colleague\'s change was deleted');
    });

    test('"already done" needs the copies it replaces GONE too — the same record beside a live older one is a change', async () => {
        // The record this save would write is on the server — but so is the older one it was to replace, so it
        // did not land as this save; something else wrote it. Refused, rather than reported done over a day
        // still holding the copy the page meant to remove.
        const older = { id: 'older-1', memberName: 'G. Miller', date: DAY, type: 'shift', value: '06:20-14:20', note: '', source: 'manual', createdAt: { toMillis: () => 1 } };
        const store = await seed([older]);
        serverWrite('older-1', { ...older });
        serverWrite(FIXED, { ...rec(), createdAt: null });
        await assert.rejects(store.commitChecked(saveDay(['older-1']), { shownFor: () => older, line }), refused(store));
        assert.equal(_server.has('older-1'), true);
    });

    test('`mustBeAbsent` yields to a ROW given for the same id — the record the page showed is what is expected', async () => {
        const shown = { id: FIXED, ...rec({ type: 'annual_leave', value: 'AL' }), createdAt: { toMillis: () => 1_000 } };
        const store = await seed([shown]);
        serverWrite(FIXED, { ...shown });
        const res = await store.commitIfUnchanged([shown], (/** @type {any} */ tx) => tx.delete(refOf(FIXED)), { mustBeAbsent: [FIXED] });
        assert.equal(res.done, false);
        assert.equal(_server.has(FIXED), false, 'an unchanged record the page showed was refused as a change');
    });

    test('OFFLINE → a batch, held on the device and unchecked, as every save was before', async () => {
        const store = await seed([]);
        serverWrite(FIXED, rec({ type: 'annual_leave', value: 'AL', changedBy: 'S. Siexample' }));
        const res = await offline(() => store.commitChecked(saveDay(), { shownFor: () => null, line }));
        assert.deepEqual(res, { checked: false, done: false, goneFirst: new Set() });
        assert.equal(fs.txRuns, 0, 'a transaction never queues on the device');
        assert.equal(batchCommits(), 1);
        assert.equal(_server.get(FIXED)?.value, '07:00-15:00', 'the trade, stated: offline cannot ask, so the later save stands');
    });

    // A queued delete reads as no record, so the next online save's "records first" check could not see
    // it, and it would land after that save (24-hour check, 27 Nov 2026). It travels with a set, or not at all.
    test('offline, a save that only removes is refused, never held — and one that sets beside its removals is held', async () => {
        const store = await seed([]);
        const onlyRemoves = (/** @type {any} */ w) => { w.delete(refOf('old-1')); };
        await assert.rejects(offline(() => store.commitChecked(onlyRemoves, { shownFor: () => null, line })),
            (/** @type {any} */ e) => e.code === 'unavailable');
        assert.equal(batchCommits(), 0, 'a lone delete was queued');
        const res = await offline(() => store.commitChecked(saveDay(['old-1']), { shownFor: () => null, line }));
        assert.deepEqual(res, { checked: false, done: false, goneFirst: new Set() });
        assert.equal(batchCommits(), 1);
    });

    test('"online" with no server (unavailable) → held as a batch, not lost', async () => {
        const store = await seed([]);
        fs.failTransactions({ error: Object.assign(new Error('Failed to get document because the client is offline.'), { code: 'unavailable' }) });
        const res = await store.commitChecked(saveDay(), { shownFor: () => null, line });
        assert.deepEqual(res, { checked: false, done: false, goneFirst: new Set() });
        assert.equal(batchCommits(), 1);
        assert.equal(_server.get(FIXED)?.value, '07:00-15:00');
    });

    test('`holdOffline: false` — a save that removes a day — is never a batch: offline it still asks the server, and no server is an error', async () => {
        const store = await seed([]);
        fs.failTransactions({ error: Object.assign(new Error('Failed to get document because the client is offline.'), { code: 'unavailable' }) });
        await assert.rejects(offline(() => store.commitChecked(saveDay(), { shownFor: () => null, line, holdOffline: false })),
            (/** @type {any} */ e) => e.code === 'unavailable');
        assert.equal(batchCommits(), 0);
        assert.equal(_server.has(FIXED), false);
    });

    // @guards held-save-awaited
    test('any other failure is the caller\'s to report — never turned into an unchecked batch', async () => {
        const store = await seed([]);
        fs.failTransactions({ error: Object.assign(new Error('Missing or insufficient permissions'), { code: 'permission-denied' }) });
        await assert.rejects(store.commitChecked(saveDay(), { shownFor: () => null, line }), (/** @type {any} */ e) => e.code === 'permission-denied');
        assert.equal(batchCommits(), 0);
        // …and a save HELD offline is not answered until the server has it: the page would say "Saved" of a day still on
        // the phone, and never hear that it was refused when the signal came back.
        /** @type {(e: Error) => void} */ let refuse = () => {}; let answered = false;
        const answer = new Promise((_, no) => { refuse = no; });
        fs.onCommit = () => answer;
        try {
            const held = offline(() => store.commitChecked(saveDay(), { shownFor: () => null, line })).finally(() => { answered = true; });
            await new Promise(ok => setImmediate(ok));
            assert.deepEqual([batchCommits(), answered], [1, false]);
            refuse(Object.assign(new Error('Missing or insufficient permissions'), { code: 'permission-denied' }));
            await assert.rejects(held, (/** @type {any} */ e) => e.code === 'permission-denied');
        } finally { fs.onCommit = null; }
    });
});

// 8 · THIS DEVICE'S OWN UNSENT SAVES GO FIRST (v25.95; a KNOWN_LIMITATIONS entry at v25.94)
// A save made offline waits in the device's queue and the page shows it as saved; a transaction reads
// the server, which does not hold it yet. In the second after the signal returned, a delete of such a
// record met nothing, called it already gone, said "Deleted" — and the queued save then landed and put
// the record back. Every checked write now waits for the queue first (`whenOwnWritesSentFor`).
describe('8 · a checked write waits for the saves this device has not sent yet (v25.95)', () => {
    const ID = 'm_2026-08-24_G.%20Miller', DAY = '2026-08-24';
    const leave = { id: ID, memberName: 'G. Miller', date: DAY, type: 'annual_leave', value: 'AL', note: '',
        source: 'manual', changedBy: 'A. Manager', createdAt: { toMillis: () => 1_000 } };
    const { id: _omit, ...leaveData } = leave;
    const seed = async (/** @type {any[]} */ rows) => { const { store } = await freshStore(); store.setAllOverrides(rows.map(r => ({ ...r }))); return store; };
    const tick = () => new Promise(r => setTimeout(r, 0));
    const offline = (/** @type {any} */ e) => e.code === 'unavailable' && e.unsent === true;

    test('a delete of a record saved offline waits for it to land, so it stays deleted', async () => {
        const store = await seed([leave]);           // the page shows the leave…
        fs.queued = [[`overrides/${ID}`, { ...leaveData }]];          // …which is this device's save, still in the queue
        /** @type {(sent: boolean) => void} */ let signal = () => {};
        fs.ownWritesSent = new Promise(r => { signal = r; });
        const deleting = store.deleteIfUnchanged(store.asShown([ID]));
        await tick();
        assert.equal(fs.txRuns, 0, 'the transaction read the server before this device\'s own save had reached it');
        signal(true);                                // the signal returns; the queued save lands first
        await deleting;
        fs.drain();                                    // whatever is still queued lands now, as it would
        assert.equal(_server.has(ID), false, 'the queued save put the deleted leave back');
        assert.deepEqual(txDeleted(), [ID]);
        assert.equal(fs.ownWritesAsked.length, 1);
    });

    test('a queue that has not drained in time → refused as offline, and no transaction is started', async () => {
        const store = await seed([leave]);
        fs.queued = [[`overrides/${ID}`, { ...leaveData }]];
        fs.ownWritesSent = Promise.resolve(false);
        await assert.rejects(store.deleteIfUnchanged(store.asShown([ID])), offline);
        assert.equal(fs.txRuns, 0);
        assert.deepEqual(txDeleted(), []);
    });

    test('a save that only WRITES is held behind the queue instead — in the order the device made them', async () => {
        const store = await seed([]);
        fs.ownWritesSent = Promise.resolve(false);
        const save = (/** @type {any} */ w) => w.set(refOf(ID), { ...leaveData, createdAt: null });
        const res = await store.commitChecked(save, { shownFor: () => null, line: 'changed' });
        assert.deepEqual(res, { checked: false, done: false, goneFirst: new Set() });
        assert.equal(fs.txRuns, 0, 'it was checked against a server that has not got this device\'s earlier saves');
        assert.equal(batchCommits(), 1);
    });

    test('a save that REMOVES a day is refused instead, writing nothing', async () => {
        const store = await seed([leave]);
        fs.ownWritesSent = Promise.resolve(false);
        const save = (/** @type {any} */ w) => w.delete(refOf(ID));
        await assert.rejects(store.commitChecked(save, { shownFor: () => null, removed: [leave], line: 'changed', holdOffline: false }), offline);
        assert.equal(batchCommits(), 0);
        assert.equal(fs.txRuns, 0);
    });

    // 24 Nov 2026: when the wait runs out, `whenOwnWritesSentFor` asks the records it is GIVEN, so a
    // record left off this list could carry this account's queued write past the check. Every id the
    // commit reads or writes must be on it: the shown record, the day's fixed id, and what it deletes.
    test('the wait is told every record the commit reads or writes — the fallback asks exactly those', async () => {
        const OLD = 'legacy-auto-id';                 // the day was drawn from an older copy at another id
        const store = await seed([{ ...leave, id: OLD }]);
        serverWrite(OLD, { ...leaveData });
        const save = (/** @type {any} */ w) => { w.delete(refOf(OLD)); w.set(refOf(ID), { ...leaveData, type: 'sick', value: 'SICK', createdAt: null }); };
        await store.commitChecked(save, { shownFor: () => ({ ...leave, id: OLD }), line: 'changed' });
        assert.deepEqual(fs.ownWritesAsked.map(refs => refs.map(r => r.id).sort()), [[ID, OLD].sort()]);
        fs.ownWritesAsked.length = 0;
        const shownLeave = await seed([leave]);       // a delete of the one record a page shows
        serverWrite(ID, { ...leaveData });
        await shownLeave.deleteIfUnchanged(shownLeave.asShown([ID]));
        assert.deepEqual(fs.ownWritesAsked.map(refs => refs.map(r => r.id).sort()), [[ID]]);
    });

    test('nothing queued → the wait answers at once, once, and the check runs as it always has', async () => {
        const store = await seed([leave]);
        serverWrite(ID, { ...leaveData });
        await store.deleteIfUnchanged(store.asShown([ID]));
        assert.equal(fs.ownWritesAsked.length, 1);
        assert.equal(fs.txRuns, 1);
        assert.equal(_server.has(ID), false);
    });
});

// 8b · A RECORD THIS DEVICE HAS NOT SENT YET IS READ AS THE PAGE'S OWN COPY (v25.96)
// Found by the signed-in lane on the real SDK, the moment block 8's wait was run against a real queue:
// a list read just after the signal returned held a save still in this device's queue, with no stamp.
// Once the wait let the save land, the delete compared that stampless copy with the server's, called
// the stamps different, and refused the member's OWN record as "someone else has changed this". Both
// reads keep it as the page's own copy (`overrideFromSnapshot`, override-compare.js).
describe('8b · a record this device has not sent yet is read as the page\'s own copy (v25.96)', () => {
    const ID = 'm_2026-06-16_G.%20Miller';
    const fields = { memberName: 'G. Miller', date: '2026-06-16', type: 'annual_leave', value: 'AL', note: '',
        source: 'manual', changedBy: 'G. Miller' };
    const written = new Date('2026-06-01T09:30:00Z');
    const queued = { id: ID, ...fields, createdAt: null, _pending: { createdAt: written } };

    for (const everyone of [false, true]) {
        test(`${everyone ? 'the everyone read' : 'a member\'s read'}: stamped as its own, and deleted once the save has landed`, async () => {
            const { store } = await freshStore();
            _handler = async () => [queued];
            await store.loadOverrides(everyone ? { everyone: true } : { member: 'G. Miller' });
            const held = store.getAllOverrides().find((/** @type {any} */ o) => o.id === ID);
            assert.ok(held?.createdAt instanceof Date, 'held as read, with no stamp');
            assert.equal(held.createdAt.getTime(), written.getTime());
            serverWrite(ID, { ...fields, createdAt: { toMillis: () => 9_000 } });   // the save lands, stamped by the server
            await store.deleteIfUnchanged(store.asShown([ID]));
            assert.deepEqual(txDeleted(), [ID], 'the member\'s own record was refused as somebody else\'s change');
        });
    }

    test('a colleague who changed the day once the save had landed is still refused', async () => {
        const { store } = await freshStore();
        _handler = async () => [queued];
        await store.loadOverrides({ member: 'G. Miller' });
        serverWrite(ID, { ...fields, type: 'rdw', value: '09:00-17:00', changedBy: 'S. Manager', createdAt: { toMillis: () => 9_000 } });
        await assert.rejects(store.deleteIfUnchanged(store.asShown([ID])), (/** @type {any} */ e) => e.code === store.DELETE_REFUSED);
        assert.deepEqual(txDeleted(), []);
    });
});

// A FAILED DELETE SAYS IT FAILED TO DELETE (25 Nov 2026)
// Three Admin deletes worded their failures three ways, and the Recorded-dates ✕ fell through to the
// SAVE path's words: a manager who had pressed ✕ was told something "Couldn't save". `deleteFailureLine`
// is the one wording; each surface's use of it is driven in admin-saved-changes.test.mjs and
// admin-period-delete.test.mjs.
describe('deleteFailureLine — one wording for every failed delete', () => {
    /** @type {(err: any, what: string) => string} */
    let line;
    beforeEach(async () => { ({ store: { deleteFailureLine: line } } = await freshStore()); });

    test('a refusal shows its own line, which names the days', async () => {
        const { store } = await freshStore();
        const err = Object.assign(new Error('x'), { code: store.DELETE_REFUSED, line: 'Someone else has changed Mon 2 Nov since your list loaded, so nothing was deleted.' });
        assert.equal(line(err, 'Couldn’t delete'), '⚠ Someone else has changed Mon 2 Nov since your list loaded, so nothing was deleted.');
    });

    test('a write refused in words of its own says them; the LINE NUMBER Safari gives every Error is not words (27 Dec 2026)', () => {
        assert.equal(line(Object.assign(new Error('x'), { line: 'Another change is still saving — try again when it has finished.' }), 'Couldn’t delete'),
            '⚠ Another change is still saving — try again when it has finished.');
        assert.equal(line(Object.assign(new Error('network'), { line: 354 }), 'Couldn’t delete'), '⚠ Couldn’t delete — check your connection and try again.');
    });

    test('whose it was is said once somebody else is chosen at the top, and not before (27 Dec 2026)', () => {
        const real = global.document;
        try {
            for (const [chosen, said] of /** @type {Array<[any, string]>} */ ([['Q. One', '⚠ '], ['Q. Two', '⚠ Q. One: '], ['', '⚠ Q. One: ']])) {
                global.document = /** @type {any} */ ({ getElementById: (/** @type {string} */ id) => (id === 'fieldMember' ? { value: chosen } : null) });
                assert.equal(/** @type {any} */ (line)(new Error('network'), 'Couldn’t delete', 'Q. One'), `${said}Couldn’t delete — check your connection and try again.`);
                assert.equal(/** @type {any} */ (line)({ code: 'unavailable' }, 'Couldn’t delete', 'Q. One'), `${said}You appear to be offline — reconnect and try again.`);
            }
        } finally { global.document = real; }
    });

    test('offline is offline, never blamed on anything else', () => {
        assert.equal(line({ code: 'unavailable' }, 'Couldn’t delete'), '⚠ You appear to be offline — reconnect and try again.');
    });

    test('an unknown outcome is never called a failure — it may still land', () => {
        assert.equal(line({ code: 'auth/signed-out-during-request' }, 'Couldn’t delete'),
            '⚠ You were signed out before this delete was confirmed. Sign in again, then check Saved Changes.');
        assert.match(line({ code: 'writes/unconfirmed' }, 'Couldn’t delete those changes'), /^⚠ An earlier change on this page was not confirmed/);
    });

    test('anything else leads with what failed, and says where the fix is', () => {
        assert.equal(line({ code: 'permission-denied' }, 'Couldn’t delete'), '⚠ Couldn’t delete — you may have been signed out. Please sign in again.');
        assert.equal(line(new Error('network'), 'Couldn’t delete those changes'), '⚠ Couldn’t delete those changes — check your connection and try again.');
    });

    test('never "Couldn\'t save", whatever the cause', async () => {
        const { store } = await freshStore();
        for (const err of [{ code: 'permission-denied' }, new Error('x'), { code: 'unavailable' }, { code: 'auth/signed-out-during-request' },
            { code: store.DELETE_REFUSED, line: 'Nothing was deleted.' }, null, undefined]) {
            assert.doesNotMatch(line(err, 'Couldn’t delete'), /couldn.t save|could not save|save failed/i, String(err?.code ?? err));
        }
    });
});

// THE ALLOWANCES FROM THE CLERKS' SHEET (owner, 30 Nov 2026)
// Every Admin load reads the stored allowances beside the member (al-allowance-read.js), so the banner,
// the projection and the over-allowance check — all `entitlementFor` — read the clerks' figure. Offline-first:
// a figures read that fails changes nothing, and the load and its redraw go on.
describe('the stored allowances ride with every load', () => {
    const stored = { memberName: 'A. One', year: 2026, allowance: 24, source: 'leave_sheet', fileDigest: 'sha256:x', setBy: 'C. Admin' };

    test('a member load reads them, and they are held before the banners are redrawn', async () => {
        const figures = await import('../al-allowance-figures.js');
        figures.clearAllowanceFigures();
        // The figures answer AFTER the member's records: the load must wait for them, briefly, before it redraws.
        const figuresGate = gate();
        _allowanceHandler = async () => figuresGate.promise;
        const { store } = await freshStore();
        /** @type {Array<number|null>} */ const seen = [];
        store.initOverrideStore({ renderTable: () => {}, renderWeekGrid: () => {}, holdsWork: () => false,
            onAfterLoad: () => { seen.push(figures.storedAllowance('A. One', 2026)); } });
        _handler = async () => [row('a1', 'A. One', '2026-09-01')];
        const load = store.loadOverrides({ member: 'A. One' });
        for (let i = 0; i < 5; i++) await tick();
        figuresGate.release([stored]);
        await load;
        assert.equal(fs.queries.filter(q => q.collection === 'alAllowances').length, 1, 'the figures are read with the load');
        assert.deepEqual(seen, [24], 'held when the banners redraw, not after');
        assert.deepEqual(reads().map(r => r.member), ['A. One'], 'and the member read is unchanged');
        _allowanceHandler = async () => [];
    });

    // Review, 30 Nov 2026: a failed or slow figures read left the code's figure standing IN SILENCE, and a save checked
    // against it — so the store says what it knows, and a save can wait for a read still out.
    test('what the store knows: unchecked after a failure, loaded once a read lands, stale once a later one fails, loaded again when one lands', async () => {
        const { store } = await freshStore();
        assert.equal(store.allowanceFiguresState(), 'unchecked', 'nothing read yet');
        assert.equal(store.allowanceFiguresHeld(), false);
        _handler = async () => [row('a1', 'A. One', '2026-09-01')];
        _allowanceHandler = async () => { throw Object.assign(new Error('offline'), { code: 'unavailable' }); };
        await store.loadOverrides({ member: 'A. One' });
        assert.equal(store.allowanceFiguresState(), 'unchecked', 'a failed read is no figure checked');
        assert.equal(await store.whenAllowanceFigures(10), 'unchecked', 'and nothing is out to wait for');
        _allowanceHandler = async () => [stored];
        await store.loadOverrides({ member: 'B. Two' });
        assert.equal(store.allowanceFiguresState(), 'loaded');
        _allowanceHandler = async () => { throw Object.assign(new Error('offline'), { code: 'unavailable' }); };
        await store.loadOverrides({ member: 'C. Three' });
        assert.equal(store.allowanceFiguresState(), 'stale', 'the figures held are the LAST the server gave, not its answer now');
        assert.equal(store.allowanceFiguresHeld(), true, 'and the page still holds them');
        assert.equal(await store.whenAllowanceFigures(10), 'stale', 'nothing out to wait for');
        _allowanceHandler = async () => [stored];
        await store.loadOverrides({ member: 'D. Four' });
        assert.equal(store.allowanceFiguresState(), 'loaded', 'a later read that lands clears it');
        _allowanceHandler = async () => [];
    });

    // External review of v27.70: once ANY read had landed, `allowanceFiguresState` answered 'loaded' for the rest of
    // the visit. Load a figure of 30, lower it to 26 on the server, and fail the next read: the banner went on showing
    // 30 as the clerks' figure, and the over-allowance check trusted it — no warning, against days the member no
    // longer has. The reviewer's sequence, through the store and the check it feeds.
    test('the reviewer’s sequence: 30 loaded, lowered to 26, the refresh fails — the 30 is kept but no longer trusted', async () => {
        const figures = await import('../al-allowance-figures.js');
        const { projectAlBooking, projectAlOverage, overridesAfterSave } = await import('../admin-al-projection.js');
        const { entitlementFor } = await import('../al-entitlement.js');
        figures.clearAllowanceFigures();
        const member = { name: 'F. Fixture', role: 'CEA', rosterType: 'fixed', currentWeek: 1 };
        const sheet = { memberName: 'F. Fixture', year: 2026, allowance: 30, source: 'leave_sheet', fileDigest: 'sha256:x', setBy: 'C. Admin' };
        const { store } = await freshStore();
        _handler = async () => [];
        _allowanceHandler = async () => [sheet];
        await store.loadOverrides({ member: 'F. Fixture' });
        assert.equal(store.allowanceFiguresState(), 'loaded', 'premise: the 30 landed');
        assert.equal(entitlementFor(member, 2026, []), 30, 'premise: and it is the allowance');
        // The clerks lower it to 26; the next read fails while the rest of Admin refreshes.
        sheet.allowance = 26;
        _allowanceHandler = async () => { throw Object.assign(new Error('offline'), { code: 'unavailable' }); };
        await store.loadOverrides({ everyone: true });
        const state = store.allowanceFiguresState();
        assert.notEqual(state, 'loaded', 'a failed refresh is not a checked figure');
        assert.equal(state, 'stale');
        assert.equal(figures.storedAllowance('F. Fixture', 2026), 30, 'the last known figure is kept, offline-first');
        // A booking that spends a day is checked the way admin-app.js and admin-al.js check it: it must warn.
        const booking = projectAlBooking({ member, dates: ['2026-06-15'], ovByDate: new Map() });
        const overage = /** @type {any} */ (projectAlOverage({ member, memberName: 'F. Fixture', overrides: [], consuming: booking.consuming,
            after: overridesAfterSave([], { memberName: 'F. Fixture', writes: booking.writes }),
            figuresUnchecked: state !== 'loaded', figuresLastChecked: store.allowanceFiguresHeld() }));
        assert.ok(overage, 'a booking checked against a figure that could not be refreshed must not pass in silence');
        assert.equal(overage.unchecked, true);
        assert.equal(overage.detail, 'By the allowance when last checked: 1 day used of 30 allowed in 2026. The sheet may have changed since.',
            'and it names the last known figure as that, never as the app’s own');
        // …and the banner says the same: the 30 kept, as last checked.
        assert.equal(sheetLine.allowanceSheetLine({ state, held: store.allowanceFiguresHeld(), entitlement: 30 }),
            'Couldn’t check the clerks’ leave sheet again — allowance when last checked: 30 days');
        _allowanceHandler = async () => [];
        figures.clearAllowanceFigures();
    });

    test('a later read that lands clears stale, and each settle is announced — the over-allowance bar’s re-check', async () => {
        const { store } = await freshStore();
        /** @type {string[]} */ const announced = [];
        store.onAllowanceFiguresSettled(() => { announced.push(store.allowanceFiguresState()); });
        _handler = async () => [row('a1', 'A. One', '2026-09-01')];
        _allowanceHandler = async () => [stored];
        await store.loadOverrides({ member: 'A. One' });
        _allowanceHandler = async () => { throw Object.assign(new Error('offline'), { code: 'unavailable' }); };
        await store.loadOverrides({ member: 'B. Two' });
        _allowanceHandler = async () => [stored];
        await store.loadOverrides({ member: 'C. Three' });
        assert.deepEqual(announced, ['loaded', 'stale', 'loaded']);
        _allowanceHandler = async () => [];
    });

    test('two reads out: one failing does not end a save’s wait while the other is still out', async (t) => {
        const { store } = await freshStore();
        _handler = async () => [row('a1', 'A. One', '2026-09-01')];
        const failing = gate(), landing = gate();
        _allowanceHandler = async () => failing.promise;
        // Loads run one at a time, but a figures read outlives its load's brief wait (1.5 s): the first is still out.
        t.mock.timers.enable({ apis: ['setTimeout'] });
        const first = store.loadOverrides({ member: 'A. One' });
        for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r));
        t.mock.timers.tick(1500);
        await first;
        t.mock.timers.reset();
        assert.equal(store.allowanceFiguresState(), 'checking', 'premise: the first read is still out');
        _allowanceHandler = async () => landing.promise;
        const second = store.loadOverrides({ member: 'B. Two' });
        for (let i = 0; i < 5; i++) await tick();
        const waiting = store.whenAllowanceFigures(3_000);
        /** @type {any} */ (failing).release(Promise.reject(Object.assign(new Error('offline'), { code: 'unavailable' })));
        const early = await Promise.race([waiting, new Promise(r => setTimeout(() => r('still waiting'), 30))]);
        assert.equal(early, 'still waiting', 'the other read is still out: nothing is known yet');
        landing.release([stored]);
        assert.equal(await waiting, 'loaded');
        await second;
        _allowanceHandler = async () => [];
    });

    test('a save’s wait does not return at once on a stale figure with a read out: it waits for the read', async () => {
        const { store } = await freshStore();
        _handler = async () => [row('a1', 'A. One', '2026-09-01')];
        _allowanceHandler = async () => [stored];
        await store.loadOverrides({ member: 'A. One' });
        _allowanceHandler = async () => { throw Object.assign(new Error('offline'), { code: 'unavailable' }); };
        await store.loadOverrides({ member: 'B. Two' });
        assert.equal(store.allowanceFiguresState(), 'stale', 'premise');
        const figuresGate = gate();
        _allowanceHandler = async () => figuresGate.promise;
        const load = store.loadOverrides({ member: 'C. Three' });
        for (let i = 0; i < 5; i++) await tick();
        assert.equal(store.allowanceFiguresState(), 'checking', 'a read is out');
        assert.equal(store.allowanceFiguresHeld(), true, 'with a figure from before');
        const waiting = store.whenAllowanceFigures(3_000);
        const first = await Promise.race([waiting, new Promise(r => setTimeout(() => r('still waiting'), 30))]);
        assert.equal(first, 'still waiting', 'it does not answer at once on the figure from before');
        figuresGate.release([stored]);
        assert.equal(await waiting, 'loaded', 'it answered when the read landed');
        await load;
        _allowanceHandler = async () => [];
    });

    test('figures already held do not hold up the next member: their records are drawn while the new read is out', async () => {
        const { store, calls } = await freshStore();
        _handler = async (/** @type {any} */ q) => [row(`${q.member}1`, q.member, '2026-09-01')];
        _allowanceHandler = async () => [stored];
        await store.loadOverrides({ member: 'A. One' });
        const figuresGate = gate();
        _allowanceHandler = async () => figuresGate.promise;
        const drawn = store.loadOverrides({ member: 'B. Two' }).then(() => 'drawn');
        assert.equal(await Promise.race([drawn, new Promise(r => setTimeout(() => r('still waiting'), 300))]), 'drawn');
        assert.equal(store.hasOverrideAuthorityFor('B. Two'), true);
        const before = calls.after;
        figuresGate.release([stored]);
        await tick();
        assert.equal(calls.after, before + 1, 'and the banners are drawn again on the figures that came late');
        _allowanceHandler = async () => [];
    });

    test('the records drawn before the figures land: a save’s wait answers "checking" at its bound, "loaded" once they land, and the settle is announced', async (t) => {
        const { store } = await freshStore();
        /** @type {string[]} */ const announced = [];
        store.onAllowanceFiguresSettled(() => { announced.push(store.allowanceFiguresState()); });
        const figuresGate = gate();
        _allowanceHandler = async () => figuresGate.promise;
        _handler = async () => [row('a1', 'A. One', '2026-09-01')];
        t.mock.timers.enable({ apis: ['setTimeout'] });
        const load = store.loadOverrides({ member: 'A. One' });
        for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r));
        // THE CACHE AND THE SCREEN CHANGE TOGETHER: known only once it is drawn, so no row can be pressed that the page has dropped.
        assert.deepEqual([store.hasOverrideAuthorityFor('A. One'), store.getAllOverrides().length], [false, 0], 'known before it is drawn');
        t.mock.timers.tick(1500);
        await load;
        t.mock.timers.reset();
        assert.equal(store.hasOverrideAuthorityFor('A. One'), true, 'premise: the member is granted while the figures are out');
        assert.equal(store.allowanceFiguresState(), 'checking');
        assert.equal(await store.whenAllowanceFigures(5), 'checking', 'bounded: a save never waits for ever');
        const waiting = store.whenAllowanceFigures(3_000);
        figuresGate.release([stored]);
        const first = await Promise.race([waiting, new Promise(r => setTimeout(() => r('still waiting'), 300))]);
        assert.equal(first, 'loaded', 'the wait ends when they land, not at its bound');
        assert.deepEqual(announced, ['loaded']);
        _allowanceHandler = async () => [];
    });

    test('a figures read that fails changes nothing: the load lands, the code’s figures stand', async () => {
        const figures = await import('../al-allowance-figures.js');
        figures.clearAllowanceFigures();
        _allowanceHandler = async () => { throw Object.assign(new Error('offline'), { code: 'unavailable' }); };
        const { store, calls } = await freshStore();
        _handler = async () => [row('a1', 'A. One', '2026-09-01')];
        await store.loadOverrides({ member: 'A. One' });
        assert.equal(store.hasOverrideAuthorityFor('A. One'), true);
        assert.equal(calls.after, 1);
        assert.equal(figures.storedAllowance('A. One', 2026), null);
        _allowanceHandler = async () => [];
    });
});
