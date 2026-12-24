// @ts-check
// @lane hygiene
// The browser suites' Firebase stub (test-fixtures/e2e-firebase-stub.js) answers as the real SDK does
// where the app branches on the answer. A stub that answers wrongly makes a spec seed around it — the
// latest-Newsletter seeder once seeded null for "none uploaded", because an empty row list came back
// `empty: false` with no documents and the app read the first of them.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const stub = await import('../test-fixtures/e2e-firebase-stub.js');
const G = /** @type {any} */ (globalThis);

describe('the e2e Firebase stub', () => {
    beforeEach(() => { G.__E2E = {}; });

    test('an EMPTY seeded collection reads as empty, with no documents', async () => {
        G.__E2E = { docsByQuery: { newsletters: [] } };
        const snap = await stub.getDocs(stub.query(stub.collection({}, 'newsletters')));
        assert.equal(snap.empty, true);
        assert.equal(snap.size, 0);
        assert.deepEqual(snap.docs, []);
    });

    test('…through every seed: docs, docsByPath and the offline cache', async () => {
        G.__E2E = { docs: [] };
        assert.equal((await stub.getDocs(stub.collection({}, 'overrides'))).empty, true);
        G.__E2E = { docsByPath: { linkTargetSets: [] } };
        assert.equal((await stub.getDocs(stub.collection({}, 'linkTargetSets'))).empty, true);
        G.__E2E = { cacheDocs: [] };
        assert.equal((await stub.getDocsFromCache()).empty, true);
    });

    test('a seeded row is a non-empty snapshot that carries it', async () => {
        G.__E2E = { docsByQuery: { newsletters: [{ id: '2026-11-01', date: '2026-11-01' }] } };
        const snap = await stub.getDocs(stub.query(stub.collection({}, 'newsletters')));
        assert.equal(snap.empty, false);
        assert.equal(snap.docs[0].data().date, '2026-11-01');
        G.__E2E = { cacheDocs: [{ id: 'a' }] };
        assert.equal((await stub.getDocsFromCache()).empty, false);
    });

    test('nothing seeded is an empty snapshot', async () => {
        assert.equal((await stub.getDocs(stub.collection({}, 'anything'))).empty, true);
        assert.equal((await stub.getDocsFromCache()).empty, true);
    });

    test('what the real SDK refuses is refused: undefined, an empty list, a transaction\'s read after its write', async () => {
        const at = stub.doc({}, 'overrides', 'a'), bad = { type: 'shift', at: { by: undefined } }, no = { code: 'invalid-argument' };
        for (const write of [() => stub.setDoc(at, bad), () => stub.updateDoc(at, bad), () => stub.addDoc(stub.collection({}, 'overrides'), bad),
            () => stub.writeBatch().set(at, bad), () => stub.writeBatch().update(at, bad), () => stub.where('date', '==', undefined), () => stub.where('date', 'in', [])]) assert.throws(write, no, String(write));
        for (const body of ['set', 'update', 'delete']) await assert.rejects(stub.runTransaction({}, async (/** @type {any} */ tx) => { tx[body](at, {}); await tx.get(at); }), no, body);
        await assert.rejects(stub.runTransaction({}, async (/** @type {any} */ tx) => { tx.set(at, bad); }), no);
        await stub.runTransaction({}, async (/** @type {any} */ tx) => { await tx.get(at); tx.set(at, { by: null, when: stub.serverTimestamp(), n: stub.increment(), none: stub.deleteField() }); });
    });
});
