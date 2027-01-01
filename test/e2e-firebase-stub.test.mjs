// @ts-check
// @lane hygiene
// The browser suites' Firebase stub (test-fixtures/e2e-firebase-stub.js) answers as the real SDK does
// where the app branches on the answer. A stub that answers wrongly makes a spec seed around it — the
// latest-Newsletter seeder once seeded null for "none uploaded", because an empty row list came back
// `empty: false` with no documents and the app read the first of them.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../roster-data.js';
import { nameToEmail } from '../auth-identity.js';

const stub = await import('../test-fixtures/e2e-firebase-stub.js');
const G = /** @type {any} */ (globalThis);
const { restoreAuth, otherTabSignIn } = G.__E2E;   // the seams the stub sets as it loads
const ADMIN = CONFIG.MASTER_ADMIN, MANAGER = CONFIG.MANAGER_NAMES[0], MEMBER = 'Q. Example';
const at = (/** @type {string} */ col, /** @type {string} */ id) => stub.doc({}, col, id);
const all = (/** @type {string} */ col, /** @type {any[]} */ ...cs) => stub.getDocs(cs.length ? stub.query(stub.collection({}, col), ...cs) : stub.collection({}, col));
/** Start again as `name`, whose session this device holds, with these knobs. @param {string|null} name @param {any} [knobs] */
function signedInAs(name, knobs = {}) {
    Object.assign(G.__E2E_AUTH, { accounts: {}, email: null, last: null, session: name });
    G.__E2E_AUTH.subs.clear();
    G.__E2E = { authUser: !!name, ...knobs };
}
const DENIED = { code: 'permission-denied', message: 'Missing or insufficient permissions.' };

describe('the e2e Firebase stub', () => {
    beforeEach(() => { signedInAs(ADMIN); });

    test('an EMPTY seeded collection reads as empty, through every seed, and a missing document as missing', async () => {
        for (const seed of [{ docsByQuery: { huddles: [] } }, { docsByPath: { huddles: [] } }, { docs: [] }, {}]) {
            signedInAs(ADMIN, seed);
            const snap = await all('huddles', stub.limit(1));
            assert.deepEqual([snap.empty, snap.size, snap.docs], [true, 0, []], JSON.stringify(seed));
        }
        assert.equal((await stub.getDocsFromCache(stub.collection({}, 'overrides'))).empty, true);
        const gone = await stub.getDoc(at('staffContact', MEMBER));
        assert.deepEqual([gone.exists(), gone.data()], [false, undefined]);
    });

    test('a query is filtered, ordered and limited, and a row lends its data no id', async () => {
        const rows = ['2026-11-03', '2026-11-01', '2026-11-02'].map(date => ({ id: 'm' + date, date, memberName: MEMBER, at: Date.parse(date) }));
        for (const seed of ['docs', 'docsByQuery', 'docsByPath']) {
            signedInAs(ADMIN, { [seed]: seed === 'docs' ? rows : { overrides: rows } });
            const dates = async (/** @type {any[]} */ ...cs) => (await all('overrides', ...cs)).docs.map((/** @type {any} */ d) => d.data().date.slice(-2)).join();
            assert.equal(await dates(stub.orderBy('date', 'desc'), stub.limit(1)), '03', 'the latest, whichever was seeded first');
            assert.equal(await dates(stub.where('date', '>', '2026-11-01'), stub.where('date', '<=', '2026-11-02')), '02');
            assert.equal(await dates(stub.where('date', '!=', '2026-11-02')), '01,03');
            assert.equal(await dates(stub.where('at', '<', new Date('2026-11-02T00:00:00Z'))), '01', 'a time is compared by its instant');
            assert.equal(await dates(stub.where('memberName', '==', 'Somebody Else')), '');
            assert.equal(await dates(stub.where('date', 'in', ['2026-11-01'])), '01');
            assert.equal((await all('overrides')).docs[0].data().id, undefined);
        }
    });

    test('a single read answers for the document asked for, and says which was asked', async () => {
        signedInAs(ADMIN, { getDocData: { 'staffContact/': { workEmail: 'a@b.c' }, 'analytics/perf_': { samples: {} } }, docsByPath: { overrides: [{ id: 'x', type: 'sick' }] } });
        const has = async (/** @type {string} */ c, /** @type {string} */ i) => (await stub.getDoc(at(c, i))).data();
        assert.deepEqual([await has('staffContact', MEMBER), await has('passwordStatus', MEMBER), await has('analytics', 'perf_2026-12'), await has('analytics', 'pv_2026-12'), await has('overrides', 'x')],
            [{ workEmail: 'a@b.c' }, undefined, { samples: {} }, undefined, { type: 'sick' }]);
        assert.deepEqual(G.__E2E.docGets.slice(0, 2), [`staffContact/${MEMBER}`, `passwordStatus/${MEMBER}`]);
        G.__E2E.getDocData = { workEmail: 'a@b.c' };
        await assert.rejects(stub.getDoc(at('staffContact', MEMBER)), /keyed by the start of a document/, 'the old one-answer-for-all seed is refused');
    });

    test('a failure carries its CODE, and a lost connection is not a refusal', async () => {
        for (const [knob, code] of /** @type {const} */ ([[true, 'unavailable'], ['permission-denied', 'permission-denied']])) {
            signedInAs(ADMIN, { failGetDocs: knob, failGetDoc: knob });
            await assert.rejects(all('overrides'), { code });
            await assert.rejects(stub.getDoc(at('staffContact', MEMBER)), { code });
        }
        signedInAs(ADMIN, { failGetDocsByQuery: { alUploads: true } });
        await assert.rejects(all('alUploads', stub.where('year', '==', 2026)), { code: 'unavailable' });
        assert.equal((await all('overrides')).empty, true);
        signedInAs(ADMIN, { failGetDocs: 'something failed' });
        assert.throws(() => all('overrides'), /Firestore code/, 'a message is not a code');
    });

    test('who may read and write is decided by the token: nobody, a member, a manager, an admin', async () => {
        const mine = { memberName: MEMBER, date: '2026-12-01' }, theirs = { memberName: 'S. Sample', date: '2026-12-01' };
        const tries = { ownShift: () => stub.setDoc(at('overrides', 'a'), mine), otherShift: () => stub.setDoc(at('overrides', 'b'), theirs),
            takeOver: () => stub.setDoc(at('overrides', 'held'), mine), otherDelete: () => stub.deleteDoc(at('overrides', 'held')),
            ownEmail: () => stub.setDoc(at('staffContact', MEMBER), { memberName: MEMBER }), otherEmail: () => stub.getDoc(at('staffContact', 'S. Sample')),
            newsletter: () => stub.setDoc(at('newsletters', '2026-12-01'), {}), uploadLog: () => all('alUploads'), roster: () => all('overrides'), report: () => stub.addDoc(stub.collection({}, 'clientErrors'), {}) };
        const EVERY = Object.keys(tries).join(' ');
        for (const [who, may] of /** @type {[string|null, string][]} */ ([[null, ''], [MEMBER, 'ownShift ownEmail roster report'],
            [MANAGER, 'ownShift otherShift takeOver otherDelete roster report'], [ADMIN, EVERY]])) {
            const allowed = [];
            for (const [what, attempt] of Object.entries(tries)) {
                signedInAs(who, { docsByPath: { overrides: [{ id: 'held', ...theirs }] } });
                await attempt().then(() => allowed.push(what), (/** @type {any} */ err) => assert.deepEqual({ code: err.code, message: err.message }, DENIED));
                if (!allowed.includes(what)) assert.deepEqual([G.__E2E.setWrites, G.__E2E.deletedPaths], [undefined, undefined], `${what}: a refused write is recorded nowhere`);
            }
            assert.equal(allowed.join(' '), may, `signed in as ${who === MEMBER ? 'a member' : who === MANAGER ? 'a manager' : who ? 'an admin' : 'nobody'}`);
        }
    });

    test('a stale token is refused until it is refreshed by force, and `claims` is what the server holds', async () => {
        signedInAs(MANAGER, { staleToken: true });
        const user = stub.getAuth().currentUser, save = () => stub.setDoc(at('overrides', 'b'), { memberName: MEMBER });
        await assert.rejects(save(), DENIED);
        assert.ok(Date.now() - Date.parse((await user.getIdTokenResult()).issuedAtTime) > 65 * 60_000, 'an old token, unforced, stays old');
        await assert.rejects(save(), DENIED);
        assert.deepEqual((await user.getIdTokenResult(true)).claims, { name: MANAGER, member: MANAGER, manager: true });
        await save();
        signedInAs(ADMIN, { claims: { name: ADMIN, member: ADMIN } });
        assert.equal((await stub.getAuth().currentUser.getIdTokenResult(true)).claims.admin, undefined);
    });

    test('an update of a document that is not there is not-found, and nothing lands', async () => {
        await assert.rejects(stub.updateDoc(at('leaveMoves', 'gone'), { undoneBy: 'x' }), { code: 'not-found', message: /No document to update: .*\/leaveMoves\/gone$/ });
        const batch = stub.writeBatch();
        batch.set(at('overrides', 'a'), { memberName: MEMBER });
        batch.update(at('overrides', 'gone'), { type: 'sick' });
        await assert.rejects(batch.commit(), { code: 'not-found' });
        await assert.rejects(stub.runTransaction({}, async (/** @type {any} */ tx) => { tx.set(at('overrides', 'a'), { memberName: MEMBER }); tx.update(at('overrides', 'gone'), {}); }), { code: 'not-found' });
        await assert.rejects(stub.runTransaction({}, async (/** @type {any} */ tx) => { await tx.get(at('overrides', 'gone')); tx.update(at('overrides', 'gone'), {}); }), { code: 'invalid-argument' });
        assert.deepEqual([G.__E2E.setWrites, G.__E2E.batchWrites, G.__E2E.updateWrites], [undefined, undefined, undefined]);
    });

    test('a batch and a transaction land at their commit, or not at all, and each set records its path and merge flag', async () => {
        signedInAs(ADMIN, { writesLand: true, docsByQuery: { overrides: [{ id: 'old', memberName: MEMBER }] } });
        await assert.rejects(stub.runTransaction({}, async (/** @type {any} */ tx) => { tx.delete(at('overrides', 'old')); tx.set(at('overrides', 'a'), {}); throw new Error('changed its mind'); }), /changed its mind/);
        const batch = stub.writeBatch();
        batch.set(at('overrides', 'b'), { memberName: MEMBER }, { merge: true });
        batch.delete(at('overrides', 'old'));
        assert.deepEqual([(await all('overrides')).docs.map((/** @type {any} */ d) => d.id), G.__E2E.setWrites, G.__E2E.batchDeletes], [['old'], undefined, undefined], 'nothing before the commit');
        await batch.commit();
        assert.deepEqual((await all('overrides')).docs.map((/** @type {any} */ d) => d.id), ['b']);
        assert.deepEqual([G.__E2E.setWrites, G.__E2E.batchDeletes], [[{ path: 'overrides/b', data: { memberName: MEMBER }, merge: true }], ['overrides/old']]);
    });

    test('a landed write is what the server would hold: a merge keeps the rest, an increment adds, a pruned field goes', async () => {
        signedInAs(ADMIN, { writesLand: true, docsByPath: { analytics: [{ id: 'activeAccounts', months: { a: 1 }, daily: { '2026-12-01': 5, '2026-12-02': 6 } }] } });
        const ref = at('analytics', 'activeAccounts');
        await stub.setDoc(ref, { months: { a: stub.increment(2), b: stub.increment(1) }, seenAt: stub.serverTimestamp() }, { merge: true });
        await stub.updateDoc(ref, new stub.FieldPath('daily', '2026-12-01'), stub.deleteField());
        assert.deepEqual(G.__E2E.updateWrites, [{ path: 'analytics/activeAccounts', data: { 'daily.2026-12-01': { __stub: 'deleteField' } } }], 'which bucket was pruned');
        const now = (await stub.getDoc(ref)).data();
        assert.deepEqual([now.months, now.daily], [{ a: 3, b: 1 }, { '2026-12-02': 6 }]);
        assert.ok(Math.abs(now.seenAt.toMillis() - Date.now()) < 5000);
    });

    test('a sign-in and a sign-out change who is signed in and tell the listeners; one that has left hears nothing', async () => {
        signedInAs(null);
        /** @type {string[]} */ const heard = [], /** @type {string[]} */ left = [];
        const who = (/** @type {any} */ u) => u?.email ?? 'nobody', settled = () => new Promise(r => setTimeout(r, 0));
        stub.onAuthStateChanged({}, (/** @type {any} */ u) => heard.push(who(u)));
        const drop = stub.onAuthStateChanged({}, (/** @type {any} */ u) => left.push(who(u)));
        await settled(); drop();
        await stub.signInWithEmailAndPassword({}, nameToEmail(MEMBER), 'pw');
        const { currentUser } = stub.getAuth();
        assert.deepEqual([currentUser.email, stub.getAuth().currentUser === currentUser], [nameToEmail(MEMBER), true], 'one object, the SAME user until it changes');
        await stub.signOut({});
        assert.equal(stub.getAuth().currentUser, null);
        restoreAuth(); otherTabSignIn();
        await settled();
        assert.deepEqual(left, ['nobody']);
        assert.deepEqual([heard[0], heard.at(-1), stub.getAuth().currentUser.email], ['nobody', 'c.example@myb-roster.local', 'c.example@myb-roster.local']);
    });

    test('while the kept sign-in is being restored nobody is signed in, and authStateReady waits for whoever it is', async () => {
        signedInAs(MEMBER);
        G.__E2E_AUTH.restoreDue = Date.now() + 30;
        const auth = stub.getAuth();
        assert.equal(auth.currentUser, null);
        await auth.authStateReady();
        assert.equal(auth.currentUser?.email, nameToEmail(MEMBER));
    });

    test('a document listener is answered from its collection, and one that has been dropped hears nothing', async () => {
        signedInAs(MEMBER, { docsByQuery: { huddles: [{ id: 'a', date: '2026-12-01' }, { id: 'b', date: '2026-12-02' }] } });
        /** @type {string[]} */ const heard = [], newest = stub.query(stub.collection({}, 'huddles'), stub.orderBy('date', 'desc'), stub.limit(1));
        stub.onSnapshot(newest, { includeMetadataChanges: true }, (/** @type {any} */ s) => heard.push(...s.docs.map((/** @type {any} */ d) => d.id)));
        stub.onSnapshot(newest, () => heard.push('dropped'))();
        await new Promise(r => setTimeout(r, 5));
        assert.deepEqual(heard, ['b']);
    });

    test('offline, a write waits for the signal and is this device\'s own until then; a transaction, a sign-in and a token refresh fail', async (t) => {
        /** @type {(() => void)[]} */ const online = [];
        const wire = { navigator: { onLine: false }, addEventListener: (/** @type {string} */ _e, /** @type {() => void} */ f) => online.push(f) };
        for (const [k, value] of Object.entries(wire)) {
            const was = Object.getOwnPropertyDescriptor(G, k);
            Object.defineProperty(G, k, { value, configurable: true });
            t.after(() => { if (was) Object.defineProperty(G, k, was); else delete G[k]; });
        }
        const ref = at('overrides', 'a'), user = stub.getAuth().currentUser;
        let answer = 'waiting';
        const saved = stub.setDoc(ref, { memberName: MEMBER }).then(() => { answer = 'saved'; });
        await new Promise(r => setTimeout(r, 5));
        assert.deepEqual([answer, G.__E2E.setWrites.length, (await stub.getDocFromCache(ref)).metadata.hasPendingWrites, (await all('overrides')).metadata.fromCache], ['waiting', 1, true, true]);
        await assert.rejects(stub.runTransaction({}, async () => {}), { code: 'unavailable' });
        await assert.rejects(stub.getDoc(at('staffContact', MEMBER)), { code: 'unavailable' });
        G.__E2E.docsByPath = { huddles: [{ id: 'a' }] };
        assert.equal((await stub.getDoc(at('huddles', 'a'))).exists(), true, 'premise: this device holds it');
        await assert.rejects(stub.getDocFromServer(at('huddles', 'a')), { code: 'unavailable' }, 'the server was not asked');
        for (const needsServer of [() => user.getIdToken(true), () => stub.signInWithEmailAndPassword({}, 'a@b.c', 'pw')]) await assert.rejects(needsServer(), { code: 'auth/network-request-failed' });
        wire.navigator.onLine = true;
        for (const f of online) f();
        await saved;
        assert.equal(answer, 'saved');
        await assert.rejects(stub.getDocFromCache(ref), { code: 'unavailable' }, 'sent: no longer this device\'s own');
    });

    test('what the real SDK refuses is refused: undefined, an empty list, a transaction\'s read after its write', async () => {
        const ref = at('overrides', 'a'), bad = { type: 'shift', at: { by: undefined } }, no = { code: 'invalid-argument' };
        for (const write of [() => stub.setDoc(ref, bad), () => stub.updateDoc(ref, bad), () => stub.addDoc(stub.collection({}, 'overrides'), bad),
            () => stub.updateDoc(ref, { 'daily.a/b': 1 }), () => stub.updateDoc(ref, { 'daily.': 1 }), () => stub.setDoc(ref, { gone: stub.deleteField() }), () => stub.writeBatch().set(ref, bad), () => stub.writeBatch().update(ref, bad), () => stub.where('date', '==', undefined), () => stub.where('date', 'in', [])]) assert.throws(write, no, String(write));
        for (const body of ['set', 'update', 'delete']) await assert.rejects(stub.runTransaction({}, async (/** @type {any} */ tx) => { tx[body](ref, {}); await tx.get(ref); }), no, body);
        await assert.rejects(stub.runTransaction({}, async (/** @type {any} */ tx) => { tx.set(ref, bad); }), no);
        await stub.runTransaction({}, async (/** @type {any} */ tx) => { await tx.get(ref); tx.set(ref, { by: null, when: stub.serverTimestamp(), n: stub.increment() }); tx.set(ref, { none: stub.deleteField() }, { merge: true }); tx.update(ref, { 'daily.2026-12-01': stub.deleteField() }); });
    });
});
