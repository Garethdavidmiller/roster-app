// @lane unit
/**
 * Unit tests for admin-overrides.js pure/near-pure exports.
 * Run with: node --experimental-test-module-mocks scripts/run-tests.mjs test/admin-overrides.test.mjs
 *
 * firebase-client.js is mocked — it imports Firebase from CDN URLs unreachable in Node.
 * global.document is stubbed so validateShiftRules' DOM marking no-ops cleanly.
 */

import { test, describe, mock, beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';

// validateShiftRules calls document.getElementById to mark grid rows with .row-error.
// Return null so the optional-chain .querySelector?.(...)?.classList silently no-ops.
// createElement is needed by renderTable() (called inside recordRangeOverrides after commit).
global.document = {
    getElementById: () => null,
    createElement: () => ({ innerHTML: '', dataset: {}, style: {} }),
};

// Shared mock objects referenced by more than one export, hoisted so both the mock and the tests
// can reach them. `auth` is mutated by tests to set currentUser.
const mockAuth = { currentUser: null };

// How many of the NEXT batch.commit() calls should throw `permission-denied` (tests set this to
// simulate a stale-claim manager token). Each mock batch also refuses a second commit on the SAME
// object, so a bug that reused a committed WriteBatch on retry would fail this test.
let _failNextCommits = 0;

// How many of the NEXT getDocs() calls should reject (tests set this to simulate a failed initial
// Saved-Changes load — Finding #2). Mirrors _failNextCommits.
let _failNextGetDocs = 0;

// How many of the NEXT getDocs() calls answer from the OFFLINE CACHE (`metadata.fromCache`) — empty,
// which is what Firestore hands back on a dead signal for a query this device never ran (v24.48).
let _cachedNextGetDocs = 0;

// How many single-document SERVER reads (`getDoc`) have been issued — the re-reads a delete or a
// leave-year move makes before it writes.
let _getDocReads = 0;

// Every MEMBER read's member — `where('memberName', '==', …)` — in order. A collection read records nothing.
/** @type {string[]} */ const _memberReads = [];

// When a number: that many commits land, and every commit after it is refused — a long range whose
// first batch saved and a later one did not (a PARTIAL commit). null leaves every commit alone.
/** @type {number|null} */ let _commitsThatLand = null;

// Lets a test HOLD a getDocs in flight (a load that has started and not yet resolved) and choose the
// rows it eventually returns. That is the only way to exercise the ordering between a save and a
// load, which is a property of WHEN each one writes the cache, not of what either computes.
/** @type {null | { promise: Promise<any>, resolve: (rows: any[]) => void }} */
let _getDocsGate = null;

/** Every payload handed to `batch.set()`, in order — what production would actually write. */
const _batchWrites = [];

/** How many writes each committed batch carried. Firestore refuses a batch of more than 500 WHOLE,
 *  and the mock now does too, so a save that sizes its batches wrongly fails here as it would live. */
const _commitSizes = [];

// A minimal SERVER: committed batches apply their sets and deletes here, by document id (v24.48).
// The concurrency defect was a property of the COLLECTION — two documents for one member and date —
// and a mock that only recorded payloads could not see it, because both payloads were correct.
/** @type {Map<string, any>} */
const _server = new Map();
/** Each server document's version, bumped by every committed write — what a transaction's reads are
 *  held to at its commit, exactly as Firestore holds them (v25.89). @type {Map<string, number>} */
const _versions = new Map();
/** Apply one committed write to the server. @param {string} kind @param {string} id @param {any} data */
function _apply(kind, id, data) {
    if (kind === 'set') _server.set(id, data); else _server.delete(id);
    _versions.set(id, (_versions.get(id) ?? 0) + 1);
}
/** Runs ONCE, after a transaction has read and before it commits — a colleague's save landing in the
 *  gap the external review reproduced (Nov 2026). @type {(() => void)|null} */
let _betweenReadAndCommit = null;
/** How many times a transaction's function has run — a re-run is the proof it saw a change. */
let _txRuns = 0;
/** Commits that LAND but whose answer is lost (`unavailable`): Firestore runs the function again
 *  (transaction_runner.ts), and the re-run reads the commit's own writes (v25.89, review). */
let _landsUnanswered = 0;
/** Transactions that end `unavailable` without reaching the server (v25.90). */
let _txUnreachable = 0;
/**
 * Run `fn` on a device that says it is OFFLINE (`navigator.onLine === false`), then put navigator back.
 * @template T @param {() => Promise<T>} fn @returns {Promise<T>}
 */
async function offline(fn) {
    const was = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true });
    try { return await fn(); } finally {
        if (was) Object.defineProperty(globalThis, 'navigator', was); else delete (/** @type {any} */ (globalThis)).navigator;
    }
}

// Every id the mock `doc()` has handed out, newest last. A save's batch takes the most recent, so a
// test can resolve a late read with the SAME document the write created — which is the whole point:
// the defect is one Firestore id appearing twice, not two different rows landing on one date.
/** @type {string[]} */
const _issuedDocIds = [];
function openGetDocsGate() {
    let resolve = (/** @type {any[]} */ _rows) => {};
    const promise = new Promise(res => { resolve = rows => res({ size: rows.length, forEach: (/** @type {any} */ fn) => rows.forEach((/** @type {any} */ r) => fn({ id: r.id, data: () => r })) }); });
    _getDocsGate = { promise, resolve };
    return _getDocsGate;
}

// Faithful copy of firebase-client.writeWithClaimRetry so recordRangeOverrides exercises the real
// retry wiring in tests (the true function can't be imported — firebase-client.js pulls the CDN).
// Mirrors the real helper's error-preservation: if the token refresh itself fails, the ORIGINAL
// permission-denied is re-thrown (not the refresh error) so callers key their message on err.code.
async function mockWriteWithClaimRetry(writeFn) {
    try {
        return await writeFn();
    } catch (err) {
        const user = mockAuth.currentUser;
        if (/** @type {any} */ (err)?.code === 'permission-denied' && user) {
            try {
                await user.getIdToken(true);
            } catch {
                throw err;                     // preserve the original permission-denied
            }
            return await writeFn();
        }
        throw err;
    }
}

// Must be called before importing the module under test.
mock.module('../firebase-client.js', {
    namedExports: {
        db:              null,
        // The stored allowances' read (al-allowance-read.js) rides with every load, and is answered APART:
        // empty, and never by the counters and the gate below, which are about the override reads.
        collection:      (/** @type {any} */ _db, /** @type {string} */ path) => (path === 'alAllowances' ? { allowances: true } : null),
        query:           (/** @type {any} */ c) => (c?.allowances ? c : null),
        where:           (/** @type {string} */ f, /** @type {string} */ _op, /** @type {string} */ v) => { if (f !== 'year') _memberReads.push(v); return null; },
        orderBy:         () => null,
        limit:           () => null,
        getDocs:         async (/** @type {any} */ q) => {
            if (q?.allowances) return { forEach: () => {}, metadata: { fromCache: false } };
            if (_failNextGetDocs > 0) { _failNextGetDocs--; throw new Error('Firestore unreachable'); }
            if (_getDocsGate) { const g = _getDocsGate; _getDocsGate = null; return g.promise; }
            if (_cachedNextGetDocs > 0) { _cachedNextGetDocs--; return { size: 0, forEach: () => {}, metadata: { fromCache: true } }; }
            return { forEach: () => {} };
        },
        deleteDoc:       async () => {},
        // The server's copy a delete re-reads first (Oct 2026) — the same `_server` the batches commit
        // to, so a colleague's later save is exactly what the re-read finds.
        // COUNTED (test audit, 7 Nov 2026), so a test can say a refusal was reached without asking.
        getDoc:          async (/** @type {any} */ ref) => { _getDocReads++; return { exists: () => _server.has(ref.id), data: () => _server.get(ref.id), metadata: {} }; },
        // An EXPLICIT id (doc(db, col, id)) is honoured — that is how a manual write names its document
        // since v24.48; only an auto-id call mints a fresh one.
        doc:             (() => { let n = 0; return (/** @type {any[]} */ ...a) => { const id = a.length >= 3 ? String(a[2]) : 'mock-doc-' + (++n); _issuedDocIds.push(id); return { id }; }; })(),
        serverTimestamp: () => null,
        // Nothing queued on this device (v25.95): the wait a checked write makes first answers at once.
        // What the wait does is admin-override-store.test.mjs block 8.
        whenOwnWritesSentFor: async () => true,
        writeBatch:      () => {
            let committed = false;
            /** @type {any[]} */ const ops = [];
            return {
                // RECORDED, not discarded (v21.83). `set: () => {}` threw away the only evidence of
                // what a save actually writes, so every assertion here could only reach the summary
                // the function RETURNS — and a field dropped from the payload was invisible. That is
                // how `replacedType` came to be stamped by code nothing checked.
                set: (ref, data) => { _batchWrites.push(data); ops.push(['set', ref?.id, data]); },
                delete: (ref) => { ops.push(['delete', ref?.id]); },
                commit: async () => {
                    if (committed) throw new Error('WriteBatch reused after commit()');
                    committed = true;
                    if (ops.length > 500) {
                        const e = /** @type {any} */ (new Error('Maximum 500 writes allowed per request'));
                        e.code = 'invalid-argument';
                        throw e;
                    }
                    if (_commitsThatLand !== null && _commitsThatLand-- <= 0) {
                        throw Object.assign(new Error('Missing or insufficient permissions'), { code: 'permission-denied' });
                    }
                    _commitSizes.push(ops.length);
                    if (_failNextCommits > 0) {
                        _failNextCommits--;
                        const e = /** @type {any} */ (new Error('Missing or insufficient permissions'));
                        e.code = 'permission-denied';
                        throw e;
                    }
                    for (const [kind, id, data] of ops) _apply(kind, id, data);
                },
            };
        },
        // A TRANSACTION as Firestore runs one (v25.89): reads first, and when a document it read has
        // changed by the commit, the whole function runs again — which is what makes a delete's check and
        // the delete itself inseparable. Its sets are recorded in `_batchWrites` only when they commit.
        runTransaction: async (/** @type {any} */ _db, /** @type {Function} */ fn) => {
            // NO SERVER (v25.90): how a transaction ends when it never reached one — Firestore has
            // already retried it five times by then, so the mock surfaces the last failure directly.
            if (_txUnreachable > 0) { _txUnreachable--; throw Object.assign(new Error('Failed to get document because the client is offline.'), { code: 'unavailable' }); }
            for (let attempt = 0; attempt < 5; attempt++) {
                _txRuns++;
                /** @type {Map<string, number>} */ const readAt = new Map();
                /** @type {any[]} */ const ops = [];
                await fn({
                    get: async (/** @type {any} */ ref) => {
                        _getDocReads++;
                        readAt.set(ref.id, _versions.get(ref.id) ?? 0);
                        const data = _server.get(ref.id);
                        return { exists: () => _server.has(ref.id), data: () => (data ? { ...data } : undefined) };
                    },
                    set: (/** @type {any} */ ref, /** @type {any} */ data) => { ops.push(['set', ref?.id, data]); },
                    delete: (/** @type {any} */ ref) => { ops.push(['delete', ref?.id]); },
                });
                const between = _betweenReadAndCommit; _betweenReadAndCommit = null; between?.();
                if ([...readAt].some(([id, v]) => (_versions.get(id) ?? 0) !== v)) continue;
                // The refusals a batch's commit can meet, met here too (v25.90): an ordinary save is a
                // transaction whenever the server can be reached, so the rules' refusal and Firestore's
                // 500-write cap reach it the same way. Counted like a batch, for the same tests.
                if (ops.length > 500) throw Object.assign(new Error('Maximum 500 writes allowed per request'), { code: 'invalid-argument' });
                if (_commitsThatLand !== null && _commitsThatLand-- <= 0) throw Object.assign(new Error('Missing or insufficient permissions'), { code: 'permission-denied' });
                _commitSizes.push(ops.length);
                if (_failNextCommits > 0) { _failNextCommits--; throw Object.assign(new Error('Missing or insufficient permissions'), { code: 'permission-denied' }); }
                for (const [kind, id, data] of ops) { if (kind === 'set') _batchWrites.push(data); _apply(kind, id, data); }
                if (_landsUnanswered > 0) { _landsUnanswered--; continue; }   // landed, answer lost: run it again
                return;
            }
            throw Object.assign(new Error('transaction contention'), { code: 'aborted' });
        },
        writeWithClaimRetry:           mockWriteWithClaimRetry,
        auth:                          mockAuth,
        authReady:                     Promise.resolve(),
        onAuthStateChanged:            () => () => {},
        nameToEmail:                   () => '',
        normaliseSurname:              s => s,
        signInWithEmailAndPassword:    async () => {},
        createUserWithEmailAndPassword: async () => {},
        signInAnonymously:             async () => {},
        signOut:                       async () => {},
        COLLECTIONS:     { overrides: 'overrides', huddles: 'huddles', circulars: 'circulars', newsletters: 'newsletters', pushSubscriptions: 'pushSubscriptions', staffContact: 'staffContact', clientErrors: 'clientErrors', linkDesigns: 'linkDesigns', alAllowances: 'alAllowances' },
    },
});

// admin-overrides.js imports `sessionReady` from session.js; recordRangeOverrides/executeSave await it
// before the auth.currentUser check (the v14.86 write-race fix). Provide an already-resolved promise so
// those awaits don't hang on the real (never-resolved-in-test) sessionReady.
mock.module('../session.js', { namedExports: { sessionReady: Promise.resolve(true) } });

const {
    getEffectiveShift,
    validateShiftRules,
    buildMemberDateMap,
    isWorkingDate,
    setAllOverrides: _setCacheOnly,
    getAllOverrides,
    recordRangeOverrides,
    executeSave,
    loadOverrides,
    _hasStagedEdits,
} = await import('../admin-overrides.js');
// A test seam the app never asks, so it is imported from its own module, not the Change-a-Shift surface.
const { isOverrideCacheLoaded } = await import('../admin-override-store.js');
const { teamMembers } = await import('../roster-data.js');

/**
 * Seed the page's cache — and the SERVER with the same records wherever it holds no version of its own
 * (v25.90). Every Admin save now compares each day it touches with the server, so a cache the server
 * never held is a page that loaded records which do not exist, and every save would be refused. A
 * test that puts a DIFFERENT version on the server first keeps it: that is a colleague's change.
 * @param {any[]} rows
 */
function setAllOverrides(rows) {
    _setCacheOnly(rows);
    for (const r of rows ?? []) if (r?.id && !_server.has(r.id)) { const { id, ...data } = r; _server.set(id, { ...data }); }
}
// …and each test starts from an empty server, so nothing one test wrote is a "colleague's" record in the next.
beforeEach(() => { _server.clear(); });
// The leave-year save left admin-overrides.js for its own module (v25.18, the ratchet) — same mocks.
const { setLeaveYear } = await import('../admin-leave-year-save.js');
// What a week row was DRAWN from is remembered by the row-state module (v25.89) — the real one, so a test
// can draw a row exactly as the grid does and then let a load change the cache under it.
const { prefillRow } = await import('../admin-week-row-state.js');

// Grab the mocked auth object so we can set currentUser for recordRangeOverrides tests.
const { auth } = await import('../firebase-client.js');

// The worked-override Set is imported from the module that DECLARES it, so the cases below are
// derived from the real rule rather than a copy of it; `isRestShift` is imported for the same
// reason — the assertion that the seeded value is a worked one has to ask the real predicate.
const { WORKED_OVERRIDE_TYPES } = await import('../admin-shift-types.js');
const { isRestShift } = await import('../override-utils.js');

// ── cache-load-failure guard (Finding #2) ─────────────────────────────────────
// MUST run before any setAllOverrides()/successful loadOverrides() below — those latch the
// module-level "cache loaded" flag true for the rest of the file (it only ever transitions to true).
describe('cache-load-failure guard (Finding #2)', () => {
    test('a FAILED initial load leaves the cache marked NOT loaded, and range writes refuse', async () => {
        assert.equal(isOverrideCacheLoaded(), false, 'flag starts false before any load');
        _failNextGetDocs = 1;
        // Member-scoped since v21.38 — the fake DOM has no member field, so the member is named here
        // rather than read off it. A bare loadOverrides() with nobody selected is now a no-op by
        // design: granting authority for a query that was never run is the thing coverage prevents.
        await loadOverrides({ member: 'G. Miller' });  // fails internally; resolves readiness, flag stays false
        assert.equal(isOverrideCacheLoaded(), false, 'a failed load must NOT mark the cache loaded');
        auth.currentUser = /** @type {any} */ ({ uid: 'admin' });
        await assert.rejects(
            recordRangeOverrides({ type: 'annual_leave', value: 'AL', memberName: 'G. Miller', dates: ['2026-06-15'], changedBy: 'G. Miller' }),
            /cache\/load-failed/,
            'a range booking must not write against a never-loaded cache',
        );
        auth.currentUser = null;
    });

    // admin-2-11 (whole-app check, 10 Nov 2026): the leave-year save refuses here too, and says WHY —
    // as a bare message, `saveFailureMessage` read it as "check your connection".
    test('…and the leave-year save refuses as well, in words that say why', async () => {
        const { saveFailureMessage } = await import('../claim-retry.js');
        auth.currentUser = /** @type {any} */ ({ uid: 'admin' });
        const err = await setLeaveYear({ memberName: 'G. Miller', date: '2027-01-05', leaveYear: 2026, changedBy: 'G. Miller' }).catch(e => e);
        auth.currentUser = null;
        assert.match(String(err?.message), /cache\/load-failed/);
        // The range card's cure, not a reload, which throws away what is staged in the week grid (Admin audit, 16 Dec 2026).
        assert.equal(saveFailureMessage(err), "This member’s saved changes couldn’t be loaded, so nothing was saved — open Saved Changes and select ↻ Try again.");
    });

    // A READ THE SERVER DID NOT ANSWER IS NOT A LOAD (v24.48, external review). Offline, `getDocs`
    // resolves from this device's cache — empty for a member it never read — and granting authority
    // from that let a save go ahead believing the member had no bookings.
    test('a read served from the OFFLINE CACHE grants nothing, and is reported as a failed load', async () => {
        const { hasOverrideAuthorityFor } = await import('../admin-overrides.js');
        const { loadFailedFor } = await import('../admin-override-store.js');
        _cachedNextGetDocs = 1;
        await loadOverrides({ member: 'G. Miller' });
        assert.equal(hasOverrideAuthorityFor('G. Miller'), false, 'no authority to write from a cached read');
        assert.equal(loadFailedFor('G. Miller'), true, 'the week grid shows its failed state and Retry, not an empty week');
        auth.currentUser = /** @type {any} */ ({ uid: 'admin' });
        await assert.rejects(
            recordRangeOverrides({ type: 'annual_leave', value: 'AL', memberName: 'G. Miller', dates: ['2026-06-15'], changedBy: 'G. Miller' }),
            /cache\/load-failed/,
        );
        auth.currentUser = null;
    });

    test('a SUCCESSFUL load marks the cache loaded (flag latches true)', async () => {
        await loadOverrides({ member: 'G. Miller' });
        assert.equal(isOverrideCacheLoaded(), true);
    });

    // A DELETE MUST NOT WIDEN WHAT THE CACHE CLAIMS (v21.38). `setAllOverrides` asserts the array is
    // the whole cache and grants full coverage; a delete removes rows and learns nothing. Routing
    // the delete through the assertion made the cache claim it held EVERY member the moment anybody
    // deleted a booking — after which "All staff" would render one member's slice and call it
    // everybody. Nothing on screen would say so; the list would simply be short.
    test('removing deleted rows does not grant authority over anyone new', async () => {
        const { removeFromCache, hasOverrideAuthorityFor } = await import('../admin-overrides.js');
        // Coverage here is exactly one member (loaded above); prove a delete leaves it that way.
        assert.equal(hasOverrideAuthorityFor('G. Miller'), true);
        assert.equal(hasOverrideAuthorityFor('S. Silva'), false);
        removeFromCache(['some-deleted-id']);
        assert.equal(hasOverrideAuthorityFor('S. Silva'), false,
            'a delete must not make the cache claim it holds another member');
    });

    // ── THE STAGED LOAD'S OWN INVARIANT (v21.38) ────────────────────────────────────────────────
    // Loading one member must not grant authority over another. This is the whole reason the flag
    // became a coverage record: the cache is now genuinely loaded and genuinely ignorant, at the
    // same time, and a write built on the second while trusting the first is how a roster_import
    // duplicate or an erased worked Sunday gets written with nothing on screen to say so.
    test('one member\'s load does not grant authority over another member', async () => {
        auth.currentUser = /** @type {any} */ ({ uid: 'admin' });
        await assert.rejects(
            recordRangeOverrides({ type: 'annual_leave', value: 'AL', memberName: 'S. Silva', dates: ['2026-06-15'], changedBy: 'G. Miller' }),
            /cache\/load-failed/,
            'G. Miller being loaded says nothing about S. Silva',
        );
        auth.currentUser = null;
    });

    // …and the week grid's save asks it of EVERY member its batch names, not only the one in the
    // dropdown: each entry carries its own `memberName` (test audit, 7 Nov 2026 — narrowing the check
    // to the dropdown member left every suite green). Here only G. Miller has been read.
    test('executeSave refuses a batch that names a member this cache has not read', async () => {
        auth.currentUser = /** @type {any} */ ({ uid: 'admin' });
        const realGet = global.document.getElementById;
        global.document.getElementById = (/** @type {string} */ id) => (id === 'fieldMember' ? { value: 'G. Miller' } : null);
        _batchWrites.length = 0;
        try {
            await executeSave([{ memberName: 'S. Silva', date: '2026-06-15', type: 'rdw', value: '06:20-14:00' }]);
        } finally {
            global.document.getElementById = realGet;
            auth.currentUser = null;
        }
        assert.deepEqual(_batchWrites, [], 'a day was written for a member whose saved changes were never read');
        assert.equal(getAllOverrides().some(o => o.memberName === 'S. Silva'), false);
    });

    // v24.38: a member whose load is still RUNNING is waited for, not refused as a failed load. A
    // Save straight after switching member was told "couldn't load — reload the page".
    test('a member still LOADING is waited for, not reported as a failed load', async () => {
        auth.currentUser = /** @type {any} */ ({ uid: 'admin' });
        const gate = openGetDocsGate();
        const loading = loadOverrides({ member: 'S. Silva' });
        const booking = recordRangeOverrides({ type: 'annual_leave', value: 'AL', memberName: 'S. Silva', dates: ['2026-06-15'], changedBy: 'G. Miller' });
        for (let i = 0; i < 10; i++) await Promise.resolve();
        gate.resolve([]);
        await loading;
        await assert.doesNotReject(booking, 'the load landed, so the booking proceeds');
        auth.currentUser = null;
    });
});

// ── WHAT A SAVE ACTUALLY WRITES (v21.83) ────────────────────────────────────────────────────────
//
// `replacedType` is the only surviving record that a day was contracted work before annual leave
// covered it: a save is delete-then-set, so recording AL over a SWAPPED-IN shift destroys the
// document that said the member was due to work it. Without the stamp, `consumesEntitlement` falls
// back to the base roster, sees a rest day, and charges the member nothing — the leave is free.
//
// The rule is unit-tested in override-utils (nextReplacedType) and al-entitlement (what the stamp
// then means). What was NOT tested is that `recordRangeOverrides` puts it in the payload: deleting
// that line left 183 unit tests and 24 entitlement tests green, measured in the wiring audit of
// 26 Aug 2026. The test harness itself was part of the reason — the mock batch discarded what it
// was handed, so nothing here could see a payload at all.
describe('recordRangeOverrides — the payload, not the summary', () => {
    beforeEach(() => { _batchWrites.length = 0; });

    test('annual leave over a SWAPPED-IN shift records what it replaced', async () => {
        setAllOverrides([{ id: 'ov-swap', memberName: 'G. Miller', date: '2026-06-15', type: 'shift', value: '09:00-17:00' }]);
        auth.currentUser = /** @type {any} */ ({ uid: 'admin' });
        await recordRangeOverrides({
            type: 'annual_leave', value: 'AL', memberName: 'G. Miller',
            dates: ['2026-06-15'], changedBy: 'G. Miller',
        });
        auth.currentUser = null;

        const written = _batchWrites.find(w => w.date === '2026-06-15');
        assert.ok(written, 'the save must write the day');
        assert.equal(written.type, 'annual_leave');
        assert.equal(written.replacedType, 'shift',
            'without this the day reads as a rest day and the leave costs nothing');
    });

    test('annual leave over an ORDINARY working day records no replacement', async () => {
        // The other direction: a stamp invented where nothing was replaced would make a plain
        // rest-day booking look like a swap, and charge entitlement for a day nobody was due to
        // work. Absent is the honest answer, and it is what every pre-v21.55 document carries.
        setAllOverrides([]);
        auth.currentUser = /** @type {any} */ ({ uid: 'admin' });
        await recordRangeOverrides({
            type: 'annual_leave', value: 'AL', memberName: 'G. Miller',
            dates: ['2026-06-16'], changedBy: 'G. Miller',
        });
        auth.currentUser = null;

        const written = _batchWrites.find(w => w.date === '2026-06-16');
        // Required, not `if (written)` (test audit, 7 Nov 2026): a save that wrote nothing at all
        // passed the conditional form, and "no replacement recorded" said nothing then.
        assert.ok(written, 'the save must write the day');
        assert.equal(written.replacedType ?? null, null);
    });
});

// ── A REST DAY IN A LEAVE RANGE IS SKIPPED, even one holding an absence ───────────────────────────────────────
// `recordRangeOverrides` filtered by `isWorkingDate`, which is VALUE-based — an absence's 'SICK' is not a rest
// value, so a rest day holding an absence counted as working, and AL was written over it. The range skips every
// rest day (owner, 30 Nov 2026): nothing is written on one.
describe('recordRangeOverrides — a rest day in the range', () => {
    const REST = '2026-09-25', WORK = '2026-09-21';   // G. Miller: Fri 25 Sep is RD, Mon 21 Sep worked
    const sickOnRest = { id: 'sick-rest', memberName: 'G. Miller', date: REST, type: 'sick', value: 'SICK' };
    beforeEach(() => { _batchWrites.length = 0; });

    test('the premise: the dates are a rest day and a working day on his line', async () => {
        const { getBaseShift } = await import('../roster-data.js');
        const { parseISODate } = await import('../date-format.js');
        const m = teamMembers.find(x => x.name === 'G. Miller');
        assert.ok(isRestShift(getBaseShift(m, parseISODate(REST))));
        assert.ok(!isRestShift(getBaseShift(m, parseISODate(WORK))));
    });

    test('a rest day holding an absence is skipped: the absence on it is left alone', async () => {
        setAllOverrides([sickOnRest]);
        auth.currentUser = /** @type {any} */ ({ uid: 'admin' });
        const res = await recordRangeOverrides({
            type: 'annual_leave', value: 'AL', memberName: 'G. Miller', dates: [WORK, REST], changedBy: 'G. Miller',
        });
        auth.currentUser = null;
        assert.deepEqual(_batchWrites.map(w => w.date), [WORK], 'only the working day is written');
        assert.equal(res.workingCount, 1);
        assert.ok(getAllOverrides().some(o => o.id === 'sick-rest'), 'the absence record survives');
    });

    test('an ABSENCE is not asked about, so an absence range still writes over a rest-day absence as before', async () => {
        setAllOverrides([sickOnRest]);
        auth.currentUser = /** @type {any} */ ({ uid: 'admin' });
        await recordRangeOverrides({
            type: 'sick', value: 'SICK', memberName: 'G. Miller', dates: [REST], changedBy: 'G. Miller',
        });
        auth.currentUser = null;
        assert.deepEqual(_batchWrites.map(w => w.date), [REST]);
    });
});

// ── AN ABSENCE RANGE LEAVES A REST DAY'S RDW AS IT IS (review, Nov 2026) ─────────────────────────
// The Calendar hides an absence on a rest day unless it replaced contracted work, so an absence written
// over a rest day's Rest Day Working replaced a record that showed with one that never does. The writer's
// own filter (`rangeWriteDates` → `absenceHiddenDates`, al-swapped-days.js) leaves such a day alone; this
// is that filter reached through the REAL writer. The member is INVENTED, and put on the real roster for each
// test (the writer looks a member up by name) and taken off again, as operations-roster-upload.test.mjs does.
const { getBaseShift: baseShiftOf, CONFIG: rosterConfig } = await import('../roster-data.js');
describe('recordRangeOverrides — an absence range over a rest day holding Rest Day Working', () => {
    const getBaseShift = baseShiftOf;
    const iso = (/** @type {Date} */ d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    /** A working weekday followed by a non-Sunday rest day on `m`'s line, in October 2026. @param {any} m */
    const pairOf = (m) => {
        for (let i = 1; i < 60; i++) {
            const a = new Date(2026, 9, i), b = new Date(2026, 9, i + 1);
            if (a.getDay() === 0 || b.getDay() === 0) continue;
            if (!isRestShift(getBaseShift(m, a)) && isRestShift(getBaseShift(m, b))) return { work: iso(a), rest: iso(b) };
        }
        return null;
    };
    /** An invented main-line CEA, on the first week of the line with the case. @type {any} */
    let who = null;
    for (let w = 1; w <= rosterConfig.MAIN_ROSTER_WEEKS && !who; w++) {
        const m = { name: 'Q. Example', currentWeek: w, rosterType: 'main', role: 'CEA' };
        if (pairOf(m)) who = m;
    }
    const pair = who && pairOf(who);
    beforeEach(() => { _batchWrites.length = 0; if (who) teamMembers.push(who); });
    afterEach(() => { if (who) teamMembers.splice(teamMembers.indexOf(who), 1); });

    test('the working day takes the absence; the Rest Day Working stands', async () => {
        assert.ok(pair, 'premise: a working day followed by a rest day on their line');
        const { work, rest } = /** @type {any} */ (pair);
        const rdw = { id: 'rdw-rest', memberName: who.name, date: rest, type: 'rdw', value: '07:00-15:00', source: 'manual' };
        setAllOverrides([rdw]);
        auth.currentUser = /** @type {any} */ ({ uid: 'admin' });
        const res = await recordRangeOverrides({ type: 'sick', value: 'SICK', memberName: who.name, dates: [work, rest], changedBy: 'A. Admin' });
        auth.currentUser = null;
        assert.deepEqual(_batchWrites.map(w => w.date), [work], 'only the working day is written');
        assert.equal(res.workingCount, 1);
        assert.ok(getAllOverrides().some(o => o.id === 'rdw-rest'), 'the Rest Day Working record survives');
    });

    test('CONTROL: leave over the same day is written as before — free, and shown', async () => {
        const { work, rest } = /** @type {any} */ (pair);
        setAllOverrides([{ id: 'rdw-rest', memberName: who.name, date: rest, type: 'rdw', value: '07:00-15:00', source: 'manual' }]);
        auth.currentUser = /** @type {any} */ ({ uid: 'admin' });
        await recordRangeOverrides({ type: 'annual_leave', value: 'AL', memberName: who.name, dates: [work, rest], changedBy: 'A. Admin' });
        auth.currentUser = null;
        assert.deepEqual(_batchWrites.map(w => w.date), [work, rest]);
    });
});

// ── WHICH YEAR'S ALLOWANCE (v25.18) ─────────────────────────────────────────────────────────────
// A January leave day may come out of the previous year's allowance (leave-year.js). Three things a
// save must get right, each of which a test of the RULE cannot see: the move writes the year (and
// moving back removes it); every other rewrite of a moved day KEEPS it, or the day silently goes back
// to its own year; and a stale page may not write a day off back into existence.
describe('the leave-year choice — what is written', () => {
    const MEMBER = 'G. Miller';
    const DAY = '2027-01-05';                       // a worked Tuesday on his line (premise below)
    const FIXED = 'm_2027-01-05_G.%20Miller';
    const leave = (/** @type {any} */ over = {}) => ({ id: FIXED, memberName: MEMBER, date: DAY, type: 'annual_leave',
        value: 'AL', source: 'manual', createdAt: new Date(2026, 10, 1), ...over });
    /** Seed the page's cache AND the server with the same records, as a fresh load would. */
    const seed = (/** @type {any[]} */ rows) => {
        setAllOverrides(rows.map(r => ({ ...r })));
        _server.clear();
        for (const r of rows) { const { id, ...data } = r; _server.set(id, data); }
    };
    beforeEach(() => {
        _batchWrites.length = 0;
        _failNextCommits = 0;
        _betweenReadAndCommit = null;
        _landsUnanswered = 0;
        mockAuth.currentUser = { uid: 'gm', getIdToken: async () => {} };
    });

    test('the premise: the day is worked on his line, so the leave costs a day', async () => {
        const { getBaseShift } = await import('../roster-data.js');
        const { parseISODate } = await import('../date-format.js');
        const m = teamMembers.find(x => x.name === MEMBER);
        assert.ok(!isRestShift(getBaseShift(m, parseISODate(DAY))));
    });

    test('moving it back writes the year, keeps it annual leave, and lands on the fixed id', async () => {
        seed([leave()]);
        await setLeaveYear({ memberName: MEMBER, date: DAY, leaveYear: 2026, changedBy: MEMBER });
        const w = _batchWrites.at(-1);
        assert.equal(w.leaveYear, 2026);
        assert.equal(w.type, 'annual_leave');
        assert.equal(w.value, 'AL');
        assert.equal(w.source, 'manual');
        assert.equal(w.changedBy, MEMBER);
        assert.equal(_server.get(FIXED)?.leaveYear, 2026, 'the server holds the choice');
        const cached = getAllOverrides().filter(o => o.memberName === MEMBER && o.date === DAY);
        assert.equal(cached.length, 1, 'one record for the day, not two');
        assert.equal(cached[0].leaveYear, 2026, 'and the page counts it at once');
    });

    test('moving it forward again REMOVES the year — absent is the default', async () => {
        seed([leave({ leaveYear: 2026 })]);
        await setLeaveYear({ memberName: MEMBER, date: DAY, leaveYear: null, changedBy: MEMBER });
        assert.ok(!('leaveYear' in _batchWrites.at(-1)));
        // The record must still BE there (test audit, 7 Nov 2026): `?? {}` passed a deleted day too.
        assert.ok(_server.get(FIXED), 'moving the year removed the leave itself');
        assert.ok(!('leaveYear' in _server.get(FIXED)));
    });

    test('what the leave replaced travels with it — a swapped-in day still costs after it moves', async () => {
        seed([leave({ replacedType: 'shift' })]);
        await setLeaveYear({ memberName: MEMBER, date: DAY, leaveYear: 2026, changedBy: MEMBER });
        assert.equal(_batchWrites.at(-1).replacedType, 'shift');
    });

    test('an imported leave day becomes the member\'s own record, and the import goes', async () => {
        seed([leave({ id: 'import-1', source: 'roster_import' })]);
        await setLeaveYear({ memberName: MEMBER, date: DAY, leaveYear: 2026, changedBy: MEMBER });
        assert.equal(_server.has('import-1'), false, 'the import it replaces is deleted');
        assert.equal(_server.get(FIXED)?.source, 'manual', 'a member may write only manual records');
    });

    test('REFUSED when a colleague has since moved ANOTHER January day of the year — the last day is not spent twice', async () => {
        // External review of v26.55: two editors each moved a different January day into the previous year's last
        // free day. Each checked only its own day, so both saved and the year went to 33 of 32. The move checks the
        // year's other January leave days as this page loaded them, so the second sees the first and is refused.
        const OTHER = '2027-01-07', OTHER_ID = 'm_2027-01-07_G.%20Miller';
        seed([leave(), leave({ id: OTHER_ID, date: OTHER })]);
        _server.set(OTHER_ID, { ...leave({ date: OTHER }), leaveYear: 2026, changedBy: 'S. Manager' });   // the colleague's move landed
        delete _server.get(OTHER_ID).id;
        await assert.rejects(setLeaveYear({ memberName: MEMBER, date: DAY, leaveYear: 2026, changedBy: MEMBER }),
            (/** @type {any} */ e) => /changed since the page loaded/.test(e.line));
        assert.equal(_batchWrites.length, 0, 'nothing was written');
        assert.ok(!('leaveYear' in _server.get(FIXED)), 'this day stays on its own year');
    });

    test('REFUSED when a colleague has since moved an IMPORTED January day — its import deleted, its fixed id written', async () => {
        // External review of v26.58: a colleague's move of an imported day deletes the import and writes the day at its
        // fixed id (`idsReplacedBy`). The sibling check read only the import's id, found it gone — which counts as no
        // difference — and never read the fixed id, so the second move went ahead and the year went one over.
        const OTHER = '2027-01-07', OTHER_ID = 'import-sib', OTHER_FIXED = 'm_2027-01-07_G.%20Miller';
        seed([leave(), leave({ id: OTHER_ID, date: OTHER, source: 'roster_import' })]);
        _server.delete(OTHER_ID);   // the colleague's move: the import gone…
        _server.set(OTHER_FIXED, { ...leave({ date: OTHER }), leaveYear: 2026, changedBy: 'S. Manager' });   // …the day at its fixed id
        delete _server.get(OTHER_FIXED).id;
        await assert.rejects(setLeaveYear({ memberName: MEMBER, date: DAY, leaveYear: 2026, changedBy: MEMBER }),
            (/** @type {any} */ e) => /changed since the page loaded/.test(e.line));
        assert.equal(_batchWrites.length, 0, 'nothing was written');
        assert.ok(!('leaveYear' in _server.get(FIXED)), 'this day stays on its own year');
    });

    test('a move goes ahead beside an imported January day nobody has touched', async () => {
        seed([leave(), leave({ id: 'import-sib', date: '2027-01-07', source: 'roster_import' })]);
        await setLeaveYear({ memberName: MEMBER, date: DAY, leaveYear: 2026, changedBy: MEMBER });
        assert.equal(_server.get(FIXED)?.leaveYear, 2026);
    });

    test('a move goes ahead when the year\'s other January days are as the page loaded them', async () => {
        const OTHER_ID = 'm_2027-01-07_G.%20Miller';
        seed([leave(), leave({ id: OTHER_ID, date: '2027-01-07' })]);
        await setLeaveYear({ memberName: MEMBER, date: DAY, leaveYear: 2026, changedBy: MEMBER });
        assert.equal(_server.get(FIXED)?.leaveYear, 2026);
    });

    test('REFUSED when the day is no longer leave on the server — a stale page cannot write it back', async () => {
        seed([leave()]);
        _server.set(FIXED, { ...leave(), type: 'shift', value: '07:00-15:00' });   // a manager changed it since
        await assert.rejects(setLeaveYear({ memberName: MEMBER, date: DAY, leaveYear: 2026, changedBy: MEMBER }),
            (/** @type {any} */ e) => /changed since the page loaded/.test(e.line));
        assert.equal(_batchWrites.length, 0, 'nothing was written');
    });

    test('REFUSED when the leave was cancelled elsewhere — it must not reappear', async () => {
        seed([leave()]);
        _server.delete(FIXED);
        await assert.rejects(setLeaveYear({ memberName: MEMBER, date: DAY, leaveYear: 2026, changedBy: MEMBER }),
            (/** @type {any} */ e) => typeof e.line === 'string');
        assert.equal(_server.has(FIXED), false);
    });

    test('REFUSED, without asking the server, when the page does not show the day as leave', async () => {
        // The page's own record is checked FIRST (test audit, 7 Nov 2026 — removing that check left
        // every suite green, because the server re-read refuses too). Not the same refusal, though:
        // offline, the re-read fails, and the admin is told to reconnect about a day that is not
        // even leave. Refused here, nothing is read and the line is the one that is true.
        seed([leave({ type: 'shift', value: '07:00-15:00' })]);
        const reads = _getDocReads;
        await assert.rejects(setLeaveYear({ memberName: MEMBER, date: DAY, leaveYear: 2026, changedBy: MEMBER }),
            (/** @type {any} */ e) => /changed since the page loaded/.test(e.line));
        assert.equal(_getDocReads, reads, 'the server was asked about a day the page already knew was not leave');
        assert.equal(_batchWrites.length, 0, 'nothing was written');
    });

    test('REFUSED when the fixed id holds a record this page never loaded', async () => {
        seed([leave({ id: 'import-1', source: 'roster_import' })]);
        _server.set(FIXED, { ...leave(), type: 'shift', value: '07:00-15:00' });
        await assert.rejects(setLeaveYear({ memberName: MEMBER, date: DAY, leaveYear: 2026, changedBy: MEMBER }),
            (/** @type {any} */ e) => typeof e.line === 'string');
        assert.equal(_batchWrites.length, 0);
    });

    test('REFUSED when a manager saves a shift AFTER the check and before the write — never turned back into leave (v25.89)', async () => {
        // The external review's reproduction: the check said "still leave", a manager saved a worked shift,
        // and the move then wrote a whole annual-leave record over it. Check and write are one transaction now.
        seed([leave()]);
        const runs = _txRuns;
        _betweenReadAndCommit = () => _apply('set', FIXED, { ...leave(), type: 'shift', value: '07:00-15:00', changedBy: 'S. Manager' });
        await assert.rejects(setLeaveYear({ memberName: MEMBER, date: DAY, leaveYear: 2026, changedBy: MEMBER }),
            (/** @type {any} */ e) => /changed since the page loaded/.test(e.line));
        assert.equal(_server.get(FIXED)?.type, 'shift', 'the shift a manager saved was turned back into annual leave');
        assert.equal(_txRuns - runs, 2, 'the transaction ran again and met the shift');
        assert.equal(_batchWrites.length, 0, 'nothing was written');
    });

    test('REFUSED when the day was moved to the other allowance on another device — the same leave, another year', async () => {
        seed([leave()]);
        _server.set(FIXED, { ...leave(), leaveYear: 2026 });
        await assert.rejects(setLeaveYear({ memberName: MEMBER, date: DAY, leaveYear: 2026, changedBy: MEMBER }),
            (/** @type {any} */ e) => /changed since the page loaded/.test(e.line));
        assert.equal(_batchWrites.length, 0);
    });

    test('a commit whose ANSWER was lost is run again, and the move it made counts as made — never "nothing was saved" (v25.89, review)', async () => {
        // Firestore re-runs a transaction after `unavailable` on the commit, and the commit may have landed:
        // the re-run then reads this move's own write — another year, another stamp — which no longer
        // matches the record the page showed. The independent review drove this through the real save.
        seed([leave()]);
        _landsUnanswered = 1;
        const runs = _txRuns;
        await setLeaveYear({ memberName: MEMBER, date: DAY, leaveYear: 2026, changedBy: MEMBER });
        assert.equal(_txRuns - runs, 2, 'premise: the function ran again after its commit landed');
        assert.equal(_server.get(FIXED)?.leaveYear, 2026);
        const cached = getAllOverrides().filter(o => o.memberName === MEMBER && o.date === DAY);
        assert.equal(cached.length, 1, 'one record for the day');
        assert.equal(cached[0].leaveYear, 2026, 'the page went on counting the day in its old year');
    });

    test('…but the same year chosen by SOMEBODY ELSE is still a change the page did not see', async () => {
        seed([leave()]);
        _server.set(FIXED, { ...leave(), leaveYear: 2026, changedBy: 'S. Manager' });
        await assert.rejects(setLeaveYear({ memberName: MEMBER, date: DAY, leaveYear: 2026, changedBy: MEMBER }),
            (/** @type {any} */ e) => /changed since the page loaded/.test(e.line));
    });

    // Admin audit, 16 Dec 2026 (G3): `movedHere` — what lets a re-run call the move already made — had two of its
    // clauses unprotected. Each case below is a day that LOOKS like this editor's move and is not.
    test('…nor is this editor\'s own record in the OTHER year: a move to 2026 is not "already done" by a day left in 2027', async () => {
        seed([leave({ changedBy: 'S. Manager' })]);
        _server.set(FIXED, { ...leave(), changedBy: MEMBER });   // the member's own, another device — still its own year
        await assert.rejects(setLeaveYear({ memberName: MEMBER, date: DAY, leaveYear: 2026, changedBy: MEMBER }),
            (/** @type {any} */ e) => /changed since the page loaded/.test(e.line));
        assert.equal(_server.get(FIXED)?.leaveYear, undefined, 'nothing was written over it');
    });

    test('…nor a move whose replaced import is STILL there: the move is made only once the import has gone', async () => {
        seed([leave({ id: 'import-1', source: 'roster_import' })]);
        _server.set(FIXED, { ...leave(), leaveYear: 2026, changedBy: MEMBER });   // the fixed id looks moved…
        await assert.rejects(setLeaveYear({ memberName: MEMBER, date: DAY, leaveYear: 2026, changedBy: MEMBER }),
            (/** @type {any} */ e) => /changed since the page loaded/.test(e.line));
        assert.equal(_server.has('import-1'), true, '…but the import it replaces was never deleted');
    });

    test('the rest of the day is carried from the SERVER copy: a note survives the move (v25.89)', async () => {
        // It was written as '' — dropping the note while the module promised "nothing else about it changes".
        seed([leave({ note: 'Booked at the October review' })]);
        await setLeaveYear({ memberName: MEMBER, date: DAY, leaveYear: 2026, changedBy: MEMBER });
        assert.equal(_batchWrites.at(-1).note, 'Booked at the October review');
        assert.equal(_server.get(FIXED)?.note, 'Booked at the October review');
    });

    test('a year the rules would refuse, or a day outside January, is refused before anything is read', async () => {
        seed([leave()]);
        await assert.rejects(setLeaveYear({ memberName: MEMBER, date: DAY, leaveYear: 2025, changedBy: MEMBER }), /leave-year\/invalid/);
        await assert.rejects(setLeaveYear({ memberName: MEMBER, date: '2027-02-02', leaveYear: 2026, changedBy: MEMBER }), /leave-year\/invalid/);
        assert.equal(_batchWrites.length, 0);
    });

    test('the range card booking over a moved day KEEPS the year', async () => {
        seed([leave({ leaveYear: 2026 })]);
        await recordRangeOverrides({ type: 'annual_leave', value: 'AL', memberName: MEMBER, dates: [DAY], changedBy: MEMBER });
        assert.equal(_batchWrites.find(w => w.date === DAY)?.leaveYear, 2026);
    });

    test('an absence recorded over a moved day DROPS it — the day is no longer leave', async () => {
        seed([leave({ leaveYear: 2026 })]);
        await recordRangeOverrides({ type: 'sick', value: 'SICK', memberName: MEMBER, dates: [DAY], changedBy: MEMBER });
        // The absence must be WRITTEN (test audit, 7 Nov 2026): `?? {}` passed a save that wrote nothing.
        const written = _batchWrites.find(w => w.date === DAY);
        assert.ok(written, 'the absence was not written');
        assert.equal(written.type, 'sick');
        assert.ok(!('leaveYear' in written));
    });

    test('the week grid re-saving a moved day as leave KEEPS the year', async () => {
        seed([leave({ leaveYear: 2026 })]);
        await executeSave([{ memberName: MEMBER, date: DAY, type: 'annual_leave', value: 'AL', note: '', existingId: FIXED }]);
        assert.equal(_batchWrites.find(w => w.date === DAY)?.leaveYear, 2026);
    });

    test('the week grid changing a moved day to a shift DROPS it', async () => {
        seed([leave({ leaveYear: 2026 })]);
        await executeSave([{ memberName: MEMBER, date: DAY, type: 'shift', value: '07:00-15:00', note: '', existingId: FIXED }]);
        // The shift must be WRITTEN (test audit, 7 Nov 2026): `?? {}` passed a save that wrote nothing.
        const written = _batchWrites.find(w => w.date === DAY);
        assert.ok(written, 'the shift was not written');
        assert.equal(written.type, 'shift');
        assert.ok(!('leaveYear' in written));
    });

    // admin-2-11 (whole-app check, 10 Nov 2026): the save's own refusals carry the words, so the panel
    // does not tell somebody who has been signed out to check their connection.
    test('its own refusals say why, through saveFailureMessage — never "check your connection"', async () => {
        const { saveFailureMessage } = await import('../claim-retry.js');
        seed([leave()]);
        const invalid = await setLeaveYear({ memberName: MEMBER, date: DAY, leaveYear: 2025, changedBy: MEMBER }).catch(e => e);
        assert.equal(saveFailureMessage(invalid), "That year can’t be chosen for this day, so nothing was saved.");
        mockAuth.currentUser = null;
        const signedOut = await setLeaveYear({ memberName: MEMBER, date: DAY, leaveYear: 2026, changedBy: MEMBER }).catch(e => e);
        assert.equal(saveFailureMessage(signedOut), "You’ve been signed out, so nothing was saved — please sign in again.");
        assert.equal(_batchWrites.length, 0, 'nothing was written');
    });
});

// admin-2-4 (whole-app check, 10 Nov 2026): the range cards NAME the Sundays a booking sets as rest
// days, from `rangeSundayCorrections` (admin-al-projection.js), before the write. That is only true
// while the writer below sets exactly those, so the two rules are run side by side on real members'
// worked and rested Sundays — leave and absence, with nothing, a rest day, worked overtime, a worked
// shift or leave already on the Sunday, and a day either side — until the writer reads the shared
// rule itself.
describe('recordRangeOverrides sets as rest days exactly the Sundays the range cards name', () => {
    test('every kind of record already on the day, leave and absence alike', async () => {
        const { rangeSundayCorrections } = await import('../admin-al-projection.js');
        const { getBaseShift } = await import('../roster-data.js');
        const { formatISO, parseISODate } = await import('../date-format.js');
        mockAuth.currentUser = { uid: 'x', getIdToken: async () => {} };
        const already = [null, { type: 'correction', value: 'RD' }, { type: 'rdw', value: '08:00-16:00' },
            { type: 'shift', value: '08:00-16:00' }, { type: 'annual_leave', value: 'AL' }];
        /** Two worked and one rested Sunday for each of the first members who have both. */
        const cases = [];
        for (const m of teamMembers.filter(x => !x.hidden)) {
            const worked = [], rested = [];
            for (let d = new Date(2026, 5, 7); d.getFullYear() < 2028 && (worked.length < 2 || !rested.length); d.setDate(d.getDate() + 7)) {
                (isRestShift(getBaseShift(m, d)) ? rested : worked).push(formatISO(d));
            }
            if (worked.length >= 2 && rested.length) cases.push({ m, sundays: [...worked.slice(0, 2), rested[0]] });
            if (cases.length >= 4) break;
        }
        assert.ok(cases.length >= 2, 'premise: members with worked and rested Sundays');
        /** @type {Record<string, number>} which kinds met a WORKED Sunday — each must, or its half of the rule went unread */
        const met = {};
        for (const { m, sundays } of cases) {
            for (const sun of sundays) {
                const day = (/** @type {number} */ n) => { const t = parseISODate(sun); t.setDate(t.getDate() + n); return formatISO(t); };
                const dates = [day(-1), sun, day(1)];
                for (const kind of already) {
                    for (const type of ['annual_leave', 'sick']) {
                        _server.clear();   // each pass is a fresh page over a server holding what it loaded (v25.90)
                        setAllOverrides(kind ? [{ id: `pre-${sun}`, memberName: m.name, date: sun, source: 'manual', createdAt: new Date(2026, 0, 1), ...kind }] : []);
                        const expected = rangeSundayCorrections({ dates, memberObj: m, ovByDate: buildMemberDateMap(m.name) });
                        _batchWrites.length = 0;
                        const res = await recordRangeOverrides({ type, value: type === 'sick' ? 'SICK' : 'AL', memberName: m.name, dates, changedBy: 'A. Admin' });
                        const written = _batchWrites.filter(w => w.type === 'correction').map(w => w.date);
                        assert.deepEqual(written, res.workingCount ? expected : [], `${m.name}, ${type}, ${kind?.type ?? 'nothing'} on ${sun}`);
                        assert.equal(res.sundayCount, written.length, 'the count the card checks its receipt against');
                        if (res.workingCount && !isRestShift(getBaseShift(m, parseISODate(sun)))) met[kind?.type ?? 'nothing'] = (met[kind?.type ?? 'nothing'] ?? 0) + 1;
                    }
                }
            }
        }
        assert.deepEqual(Object.keys(met).sort(), ['annual_leave', 'correction', 'nothing', 'rdw', 'shift'],
            'premise: every kind of record was met on a worked Sunday, beside a booking that wrote');
        mockAuth.currentUser = null;
    });
});

// ── A SWAPPED REST DAY IS RECORDED AS ONE (test audit, 7 Nov 2026) ─────────────────────────────
// The week grid asks, for leave on a rest day, whether the member swapped working days onto it. The
// answer "Yes, swapped — uses a leave day" must leave `replacedType: 'shift'` on the record: the allowance reads
// that afterwards, and without it the day reads as a free rest day the moment the save lands. No
// test passed `swapped: true` into executeSave, so writing the ordinary replacedType instead left
// every suite green — the v23.75 defect, in which three of one member's days went missing.
describe('executeSave — a day answered "swapped" carries the contracted-work stamp', () => {
    const MEMBER = 'G. Miller';
    const REST_DAY = '2027-01-13';                  // a Wednesday rest day on this line (premise below)
    beforeEach(() => {
        _batchWrites.length = 0;
        _failNextCommits = 0;
        setAllOverrides([]);
        mockAuth.currentUser = { uid: 'gm', getIdToken: async () => {} };
    });

    test('the premise: it is a rest day on this line, so the question is asked at all', async () => {
        const { getBaseShift } = await import('../roster-data.js');
        const { parseISODate } = await import('../date-format.js');
        const m = teamMembers.find(x => x.name === MEMBER);
        assert.ok(isRestShift(getBaseShift(m, parseISODate(REST_DAY))));
    });

    test('"Yes, swapped — uses a leave day" writes replacedType "shift", and the instruction itself is not stored', async () => {
        await executeSave([{ memberName: MEMBER, date: REST_DAY, type: 'annual_leave', value: 'AL', note: '', swapped: true }]);
        const w = _batchWrites.find(x => x.date === REST_DAY);
        assert.ok(w, 'premise: the day was written');
        assert.equal(w.replacedType, 'shift', 'the allowance would read the day as a free rest day');
        assert.ok(!('swapped' in w), 'a stray key reaches hasOnly() in the rules and refuses the whole save');
    });

    test('CONTROL: the same day saved without the answer carries no such stamp', async () => {
        await executeSave([{ memberName: MEMBER, date: REST_DAY, type: 'annual_leave', value: 'AL', note: '' }]);
        const w = _batchWrites.find(x => x.date === REST_DAY);
        assert.ok(w, 'premise: the day was written');
        assert.notEqual(w.replacedType, 'shift');
    });

    // OWNER, 30 Nov 2026: the warning shows over a rest day RECORDED on the day too, and accepting it must count
    // there as well — the `correction` the leave replaces would otherwise be carried, and the leave be free.
    test('accepted over a recorded rest day, the leave writes "shift", not the "correction" it replaced', async () => {
        const WORK_DAY = '2027-01-12';
        const setRest = { id: 'c1', memberName: MEMBER, date: WORK_DAY, type: 'correction', value: 'RD', source: 'manual' };
        setAllOverrides([setRest]);
        await executeSave([{ memberName: MEMBER, date: WORK_DAY, type: 'annual_leave', value: 'AL', note: '', existingId: 'c1', swapped: true }]);
        const w = _batchWrites.find(x => x.date === WORK_DAY && x.type === 'annual_leave');
        assert.ok(w, 'premise: the day was written');
        assert.equal(w.replacedType, 'shift');
    });

    test('CONTROL: over the recorded rest day without the acceptance, the correction is carried, and the leave is free', async () => {
        const WORK_DAY = '2027-01-12';
        const setRest = { id: 'c2', memberName: MEMBER, date: WORK_DAY, type: 'correction', value: 'RD', source: 'manual' };
        setAllOverrides([setRest]);
        await executeSave([{ memberName: MEMBER, date: WORK_DAY, type: 'annual_leave', value: 'AL', note: '', existingId: 'c2' }]);
        const w = _batchWrites.find(x => x.date === WORK_DAY && x.type === 'annual_leave');
        assert.ok(w, 'premise: the day was written');
        assert.equal(w.replacedType, 'correction');
    });
});

// ── getEffectiveShift ─────────────────────────────────────────────────────────

describe('getEffectiveShift', () => {

    beforeEach(() => setAllOverrides([]));

    test('batch entry takes priority over _allOverrides and base roster', () => {
        setAllOverrides([{ memberName: 'G. Miller', date: '2026-06-15', value: 'EXISTING' }]);
        const result = getEffectiveShift('G. Miller', '2026-06-15', [
            { date: '2026-06-15', value: '07:00-15:00' },
        ]);
        assert.equal(result, '07:00-15:00');
    });

    test('falls back to _allOverrides when date is absent from batch', () => {
        setAllOverrides([{ memberName: 'G. Miller', date: '2026-06-15', value: '09:00-17:00' }]);
        assert.equal(getEffectiveShift('G. Miller', '2026-06-15', []), '09:00-17:00');
    });

    test('override for a different member is not returned', () => {
        setAllOverrides([{ memberName: 'G. Miller', date: '2026-06-15', value: '07:00-15:00' }]);
        // C. Reen's base roster on 2026-06-15 (Monday) is 12:00-19:00
        assert.equal(getEffectiveShift('C. Reen', '2026-06-15', []), '12:00-19:00');
    });

    test('falls back to base roster — C. Reen Monday returns 12:00-19:00', () => {
        // C. Reen: fixed Mon–Fri 12:00-19:00. 2026-06-15 is Monday.
        assert.equal(getEffectiveShift('C. Reen', '2026-06-15', []), '12:00-19:00');
    });

    test('falls back to base roster — C. Reen Sunday returns RD', () => {
        // 2026-06-14 is Sunday.
        assert.equal(getEffectiveShift('C. Reen', '2026-06-14', []), 'RD');
    });

    test('returns RD for a member name not in teamMembers', () => {
        assert.equal(getEffectiveShift('Imaginary Person', '2026-06-15', []), 'RD');
    });

    test('an override being DELETED in the same save is ignored (v16.83)', () => {
        // C. Reen Monday base is 12:00-19:00. An override says 20:00-04:00, but this save deletes it.
        setAllOverrides([{ id: 'del-me', memberName: 'C. Reen', date: '2026-06-15', value: '20:00-04:00' }]);
        // Without the toDelete skip this returns the override; with it, it falls back to base roster.
        assert.equal(getEffectiveShift('C. Reen', '2026-06-15', [], ['del-me']), '12:00-19:00');
        // A delete list that doesn't match still returns the override.
        assert.equal(getEffectiveShift('C. Reen', '2026-06-15', [], ['other-id']), '20:00-04:00');
    });
});

// ── buildMemberDateMap ────────────────────────────────────────────────────────

describe('buildMemberDateMap', () => {

    beforeEach(() => setAllOverrides([]));

    test('returns empty Map when _allOverrides is empty', () => {
        assert.equal(buildMemberDateMap('G. Miller').size, 0);
    });

    test('returns empty Map when overrides exist only for other members', () => {
        setAllOverrides([{ memberName: 'C. Reen', date: '2026-06-15', value: '12:00-19:00' }]);
        assert.equal(buildMemberDateMap('G. Miller').size, 0);
    });

    test('includes only overrides for the target member', () => {
        setAllOverrides([
            { memberName: 'G. Miller', date: '2026-06-15', value: '07:00-15:00' },
            { memberName: 'C. Reen',   date: '2026-06-15', value: '12:00-19:00' },
        ]);
        const map = buildMemberDateMap('G. Miller');
        assert.equal(map.size, 1);
        assert.equal(map.get('2026-06-15').value, '07:00-15:00');
    });

    test('includes all dates when member has multiple overrides', () => {
        setAllOverrides([
            { memberName: 'G. Miller', date: '2026-06-15', value: '07:00-15:00' },
            { memberName: 'G. Miller', date: '2026-06-16', value: 'AL' },
        ]);
        const map = buildMemberDateMap('G. Miller');
        assert.equal(map.size, 2);
        assert.ok(map.has('2026-06-15'));
        assert.ok(map.has('2026-06-16'));
    });

    test('map values are the full override objects', () => {
        const entry = { memberName: 'G. Miller', date: '2026-06-15', value: 'AL', type: 'annual_leave' };
        setAllOverrides([entry]);
        const map = buildMemberDateMap('G. Miller');
        assert.deepEqual(map.get('2026-06-15'), entry);
    });

    // Regression: v13.97 — bare .find() returned whichever doc arrived first in
    // the array; buildMemberDateMap must apply shouldReplaceOverride() so a manual
    // override always beats a roster_import doc for the same (member, date).
    test('manual override beats roster_import for the same date (precedence regression)', () => {
        const importDoc = { memberName: 'G. Miller', date: '2026-06-15', value: '09:00-17:00', source: 'roster_import',
            createdAt: { seconds: 1000 } };
        const manualDoc = { memberName: 'G. Miller', date: '2026-06-15', value: 'AL', source: 'manual',
            createdAt: { seconds: 500 } }; // older timestamp but manual → must win
        // Both orderings of the array must yield the manual doc.
        setAllOverrides([importDoc, manualDoc]);
        assert.equal(buildMemberDateMap('G. Miller').get('2026-06-15')?.value, 'AL',
            'manual doc should win even when roster_import arrives first in the array');
        setAllOverrides([manualDoc, importDoc]);
        assert.equal(buildMemberDateMap('G. Miller').get('2026-06-15')?.value, 'AL',
            'manual doc should win even when roster_import arrives second in the array');
    });

    test('among same-source overrides, newer createdAt wins', () => {
        const older = { memberName: 'G. Miller', date: '2026-06-15', value: '07:00-15:00', source: 'manual',
            createdAt: { seconds: 100 } };
        const newer = { memberName: 'G. Miller', date: '2026-06-15', value: '09:00-17:00', source: 'manual',
            createdAt: { seconds: 200 } };
        setAllOverrides([older, newer]);
        assert.equal(buildMemberDateMap('G. Miller').get('2026-06-15')?.value, '09:00-17:00');
        setAllOverrides([newer, older]);
        assert.equal(buildMemberDateMap('G. Miller').get('2026-06-15')?.value, '09:00-17:00');
    });
});

// ── validateShiftRules ────────────────────────────────────────────────────────
//
// Uses 'NONEXISTENT' as memberName throughout — not in teamMembers, so adjacent
// base-roster lookups always return 'RD', keeping rest-gap checks isolated to
// the cases we explicitly control.

describe('validateShiftRules', () => {

    beforeEach(() => setAllOverrides([]));

    test('empty toSave → no errors', () => {
        assert.deepEqual(validateShiftRules([], 'NONEXISTENT'), []);
    });

    test('fixed type annual_leave is skipped — no errors', () => {
        const toSave = [{ date: '2026-06-15', value: 'AL', type: 'annual_leave' }];
        assert.deepEqual(validateShiftRules(toSave, 'NONEXISTENT'), []);
    });

    test('fixed type correction is skipped — no errors', () => {
        const toSave = [{ date: '2026-06-15', value: 'RD', type: 'correction' }];
        assert.deepEqual(validateShiftRules(toSave, 'NONEXISTENT'), []);
    });

    test('fixed type sick is skipped — no errors', () => {
        const toSave = [{ date: '2026-06-15', value: 'SICK', type: 'sick' }];
        assert.deepEqual(validateShiftRules(toSave, 'NONEXISTENT'), []);
    });

    test('training WITHOUT times is skipped — the pay defaults apply, nothing to validate', () => {
        for (const value of ['TRG', 'IND RDW', 'ASSESS']) {
            assert.deepEqual(validateShiftRules([{ date: '2026-06-15', value, type: 'other' }], 'NONEXISTENT'), [], value);
        }
    });

    test('training WITH times validates the time part (13h → max-12h error, not a NaN no-op)', () => {
        const toSave = [{ date: '2026-06-15', value: 'TRG RDW 06:00-19:00', type: 'other' }];
        const errors = validateShiftRules(toSave, 'NONEXISTENT');
        assert.equal(errors.length, 1);
        assert.match(errors[0], /the longest allowed is 12 hours/);
    });

    test('training with valid times passes', () => {
        const toSave = [{ date: '2026-06-15', value: 'TRG 08:00-16:00', type: 'other' }];
        assert.deepEqual(validateShiftRules(toSave, 'NONEXISTENT'), []);
    });

    test('value without hyphen (SPARE) is skipped — no errors', () => {
        const toSave = [{ date: '2026-06-15', value: 'SPARE', type: 'shift' }];
        assert.deepEqual(validateShiftRules(toSave, 'NONEXISTENT'), []);
    });

    test('valid 8h shift with no adjacent worked shifts → no errors', () => {
        const toSave = [{ date: '2026-06-15', value: '07:00-15:00', type: 'shift' }];
        assert.deepEqual(validateShiftRules(toSave, 'NONEXISTENT'), []);
    });

    test('exactly 12h shift is allowed (> not >=)', () => {
        // 07:00-19:00 = 720 mins exactly — should NOT trigger the >12h check
        const toSave = [{ date: '2026-06-15', value: '07:00-19:00', type: 'shift' }];
        assert.deepEqual(validateShiftRules(toSave, 'NONEXISTENT'), []);
    });

    test('shift over 12h produces one error mentioning the duration', () => {
        // 07:00-20:00 = 13h
        const toSave = [{ date: '2026-06-15', value: '07:00-20:00', type: 'shift' }];
        const errors = validateShiftRules(toSave, 'NONEXISTENT');
        assert.equal(errors.length, 1);
        assert.match(errors[0], /13 hours long/);
        assert.match(errors[0], /the longest allowed is 12 hours/);
    });

    test('short rest gap after previous day override → error mentioning gap', () => {
        // Previous day 14:00-22:00: effectiveEnd = 1320.
        // Current 07:00-15:00: startMins = 420. gap = 420+1440-1320 = 540 = 9h.
        setAllOverrides([{ memberName: 'NONEXISTENT', date: '2026-06-14', value: '14:00-22:00' }]);
        const toSave = [{ date: '2026-06-15', value: '07:00-15:00', type: 'shift' }];
        const errors = validateShiftRules(toSave, 'NONEXISTENT');
        assert.equal(errors.length, 1);
        assert.match(errors[0], /only 9 hours’ rest/);
        assert.match(errors[0], /there must be at least 12 hours’ rest$/);
    });

    test('adequate 17h rest after previous day → no errors', () => {
        // Previous day 05:00-14:00: effectiveEnd = 840.
        // Current 07:00-15:00: startMins = 420. gap = 420+1440-840 = 1020 = 17h.
        setAllOverrides([{ memberName: 'NONEXISTENT', date: '2026-06-14', value: '05:00-14:00' }]);
        const toSave = [{ date: '2026-06-15', value: '07:00-15:00', type: 'shift' }];
        assert.deepEqual(validateShiftRules(toSave, 'NONEXISTENT'), []);
    });

    test('short rest gap to next-day shift in same batch → both entries flag an error', () => {
        // 14:00-22:00 then 07:00-15:00 next day = 9h rest → both entries should error
        const toSave = [
            { date: '2026-06-15', value: '14:00-22:00', type: 'shift' },
            { date: '2026-06-16', value: '07:00-15:00', type: 'shift' },
        ];
        const errors = validateShiftRules(toSave, 'NONEXISTENT');
        assert.equal(errors.length, 2);
    });

    test('overnight shift 22:00-06:00 is 8h and passes all checks in isolation', () => {
        // effectiveEnd = 06:00+24h offset = 1800; start = 1320; duration = 480 = 8h
        const toSave = [{ date: '2026-06-15', value: '22:00-06:00', type: 'shift' }];
        assert.deepEqual(validateShiftRules(toSave, 'NONEXISTENT'), []);
    });

    test('rdw type is not fixed — duration and rest checks apply', () => {
        // rdw: fixed=false, so the 13h check runs
        const toSave = [{ date: '2026-06-15', value: '07:00-20:00', type: 'rdw' }];
        const errors = validateShiftRules(toSave, 'NONEXISTENT');
        assert.equal(errors.length, 1);
        assert.match(errors[0], /13 hours long/);
    });
});

// ── recordRangeOverrides — Sunday prohibition (layer 3 of 7) ─────────────────
//
// CLAUDE.md: "Sundays are non-contracted — AL and Absent cannot be recorded on
// Sundays."  The filter in recordRangeOverrides is layer 3 of the SEVEN CLAUDE.md
// numbers (this said five until the test audit, 7 Nov 2026, and six until the leave
// sheet's Save, 15 Nov 2026): the week-grid pills, the bulk-bar skip, this filter, the
// roster-upload normalisation, the display suppression (`isOverrideDisplaySuppressed`),
// the single-row save in admin-app.js and the leave sheet's Save (`writableDate`,
// al-leave-plan.js).
//
// Test date: Mon 15 Jun – Sun 21 Jun 2026.  G. Miller is on main roster Week 1
// (Mon-Sat all SPARE) for 15-20 Jun and Week 2 (sun: '14:30-23:25') for 21 Jun.
// Week 2 Sunday is a worked shift → without the filter it would be a sundayCount
// candidate; with the filter the AL override is never written for 21 Jun.

describe('recordRangeOverrides — Sunday prohibition', () => {

    beforeEach(() => {
        setAllOverrides([]);
        auth.currentUser = { uid: 'test-user', displayName: 'Test' };
    });

    test('Sunday (21 Jun 2026) is excluded from written AL overrides even when base shift is worked', async () => {
        const dates = [
            '2026-06-15', '2026-06-16', '2026-06-17',
            '2026-06-18', '2026-06-19', '2026-06-20',
            '2026-06-21', // Sunday — must be excluded from workingDates
        ];
        const result = await recordRangeOverrides({
            type: 'annual_leave', value: 'AL',
            memberName: 'G. Miller', dates, changedBy: 'G. Miller',
        });

        // Sunday must not appear as an AL override (it may appear as an RD correction)
        const writtenALDates = getAllOverrides()
            .filter(o => o.type === 'annual_leave')
            .map(o => o.date);
        assert.ok(!writtenALDates.includes('2026-06-21'),
            'Sunday 2026-06-21 must not be written as an AL override');

        // workingCount covers Mon-Sat (Week 1 = all SPARE = worked), not Sunday
        assert.equal(result.workingCount, 6, 'Mon-Sat SPARE days → workingCount 6');

        // sundayCount: Jun 21 Week 2 Sunday has shift 14:30-23:25 (worked), no existing override
        assert.equal(result.sundayCount, 1, 'Worked Sunday should trigger an RD correction doc');
    });

    test('Sunday correction doc is type correction / value RD — the AL override is never written', async () => {
        // Sat 20 Jun (SPARE = worked) + Sun 21 Jun (worked base 14:30-23:25):
        // the batch runs (workingCount=1 for Saturday), Sunday correction is also committed.
        const dates = ['2026-06-20', '2026-06-21'];
        await recordRangeOverrides({
            type: 'annual_leave', value: 'AL',
            memberName: 'G. Miller', dates, changedBy: 'G. Miller',
        });
        const docs = getAllOverrides();
        // Saturday is written as AL
        assert.equal(docs.find(o => o.date === '2026-06-20')?.type, 'annual_leave');
        // Sunday is NOT written as AL
        assert.equal(docs.find(o => o.date === '2026-06-21' && o.type === 'annual_leave'), undefined,
            'AL doc must not be written for a Sunday');
        // Sunday is written as an RD correction instead
        const rdDoc = docs.find(o => o.date === '2026-06-21' && o.type === 'correction');
        assert.ok(rdDoc, 'RD correction doc should be written for a worked Sunday');
        assert.equal(rdDoc?.value, 'RD');
    });

    test('a non-worked Sunday (RD base) is silently skipped — no override written at all', async () => {
        // Week 3, Sunday is RD.  G. Miller is on Week 3 on the reference date 8 Feb 2026.
        // 8 Feb 2026 is itself a Sunday — base shift for that date is Week 3 Sunday = 'RD'.
        const dates = ['2026-02-08'];
        const result = await recordRangeOverrides({
            type: 'annual_leave', value: 'AL',
            memberName: 'G. Miller', dates, changedBy: 'G. Miller',
        });
        assert.equal(result.workingCount, 0);
        assert.equal(result.sundayCount, 0, 'RD Sunday must not trigger a correction doc');
        assert.equal(getAllOverrides().length, 0, 'No docs written for an RD Sunday');
    });
});

// ── recordRangeOverrides — stale-claim write retry (B3 safety net, v15.18) ────
//
// A just-provisioned manager can hold a token minted before their `manager` claim existed, so the
// first on-behalf override write fails `permission-denied`. writeWithClaimRetry force-refreshes the
// token once and retries — the batch is REBUILT (a WriteBatch can't be re-committed).

describe('recordRangeOverrides — stale-claim retry', () => {

    beforeEach(() => {
        setAllOverrides([]);
        _failNextCommits = 0;
        mockAuth.currentUser = null;
    });

    test('a permission-denied write force-refreshes the token once and retries, and the save succeeds', async () => {
        const refreshCalls = [];
        mockAuth.currentUser = { uid: 'mgr', getIdToken: async (/** @type {boolean} */ f) => { refreshCalls.push(f); } };
        _failNextCommits = 1;   // first commit throws permission-denied; the retry's fresh batch succeeds

        // Mon 15 Jun 2026 — G. Miller Week 1 is SPARE (worked), so one AL override is written.
        const result = await recordRangeOverrides({
            type: 'annual_leave', value: 'AL',
            memberName: 'G. Miller', dates: ['2026-06-15'], changedBy: 'S. Stewart',
        });

        assert.deepEqual(refreshCalls, [true], 'getIdToken(true) called exactly once, forced');
        assert.equal(result.workingCount, 1, 'the retried save reports the worked day');
        // Exactly ONE AL doc — the failed first attempt's docs are discarded, so no ghost/duplicate
        // row: the cache reflects only the successful retry's rebuilt batch (reviewer point 3).
        assert.equal(getAllOverrides().filter(o => o.type === 'annual_leave' && o.date === '2026-06-15').length, 1,
            'the AL override is written after the retry');
    });

    test('a permission-denied that persists on retry surfaces to the caller, refreshes ONCE, writes nothing', async () => {
        const refreshCalls = [];
        mockAuth.currentUser = { uid: 'mgr', getIdToken: async (/** @type {boolean} */ f) => { refreshCalls.push(f); } };
        _failNextCommits = 2;   // both the first attempt and the retry fail

        // recordRangeOverrides has no try/catch — it rejects so the caller (AL/sick save handler)
        // shows its own error rather than silently reporting success.
        await assert.rejects(
            () => recordRangeOverrides({
                type: 'annual_leave', value: 'AL',
                memberName: 'G. Miller', dates: ['2026-06-15'], changedBy: 'S. Stewart',
            }),
            /** @param {any} err */ err => err?.code === 'permission-denied',
        );
        // One forced refresh only — no retry loop, so a genuine authorisation denial isn't masked.
        assert.deepEqual(refreshCalls, [true], 'exactly one forced token refresh, then the denial stands');
        assert.equal(getAllOverrides().length, 0, 'nothing is written when both attempts fail');
    });

    test('when the token refresh itself fails, the ORIGINAL permission-denied is preserved (not the refresh error) and the write is not retried', async () => {
        let refreshCalls = 0;
        mockAuth.currentUser = {
            uid: 'mgr',
            // Refresh blows up (offline/flaky) — its network error must NOT replace the permission-denied.
            getIdToken: async () => { refreshCalls++; throw new Error('network-request-failed'); },
        };
        // Count commit attempts via _failNextCommits: first commit throws permission-denied; if the
        // helper wrongly retried after a failed refresh, a second commit would run.
        _failNextCommits = 1;
        const _origLen = getAllOverrides().length;
        await assert.rejects(
            () => recordRangeOverrides({
                type: 'annual_leave', value: 'AL',
                memberName: 'G. Miller', dates: ['2026-06-15'], changedBy: 'S. Stewart',
            }),
            /** @param {any} err */ err => err?.code === 'permission-denied' && !/network/.test(err?.message ?? ''),
        );
        assert.equal(refreshCalls, 1, 'exactly one refresh attempt');
        // _failNextCommits stays at 0 (consumed by the single first commit); had it retried, it would
        // have attempted a second commit that (with the counter at 0) would have SUCCEEDED and written.
        assert.equal(getAllOverrides().length, _origLen, 'no write lands — the failed refresh aborts before any retry');
    });
});

// ── executeSave (Change a Shift path) — same stale-claim retry ─────────────────
//
// executeSave is the week-grid "Save changes" write. It has its OWN try/catch, so a persistent
// permission-denied is swallowed into _showError (no throw) and the in-memory cache is NOT mutated.

describe('executeSave — stale-claim retry', () => {

    beforeEach(() => {
        setAllOverrides([]);
        _failNextCommits = 0;
        mockAuth.currentUser = null;
    });

    test('a permission-denied write force-refreshes once, retries, and the shift save lands', async () => {
        const refreshCalls = [];
        mockAuth.currentUser = { uid: 'mgr', getIdToken: async (/** @type {boolean} */ f) => { refreshCalls.push(f); } };
        _failNextCommits = 1;

        await executeSave([{ memberName: 'G. Miller', date: '2026-06-15', type: 'shift', value: '07:00-15:00', note: '' }]);

        assert.deepEqual(refreshCalls, [true], 'getIdToken(true) called exactly once, forced');
        const saved = getAllOverrides().filter(o => o.date === '2026-06-15' && o.value === '07:00-15:00');
        assert.equal(saved.length, 1, 'the shift override is cached after the retry (no ghost row from attempt 1)');
    });

    test('a persistent permission-denied leaves the cache untouched (UI cannot lie)', async () => {
        setAllOverrides([{ id: 'keep-1', memberName: 'G. Miller', date: '2026-05-01', type: 'shift', value: '08:00-16:00' }]);
        mockAuth.currentUser = { uid: 'mgr', getIdToken: async () => {} };
        _failNextCommits = 2;   // both attempts fail — executeSave swallows into _showError

        await executeSave([{ memberName: 'G. Miller', date: '2026-06-15', type: 'shift', value: '07:00-15:00', note: '' }]);

        const all = getAllOverrides();
        assert.equal(all.length, 1, 'no new doc cached when both attempts fail');
        assert.equal(all[0].id, 'keep-1', 'the pre-existing cache entry is unchanged');
    });
});

// ── R-A5: a staged row's existingId is re-read at save time ─────────────────────────────────
// A range booking made while a week-grid row is staged REPLACES that row's document underneath it
// (and the grid is not redrawn over staged edits). The row still names the id that is gone, so
// saving it deleted nothing and left the range's document beside the new one — a hidden duplicate.
describe('executeSave — the replaced document is the one deleted', () => {
    beforeEach(() => {
        _failNextCommits = 0;
        mockAuth.currentUser = { uid: 'mgr', getIdToken: async () => {} };
    });

    test('a stale existingId is re-read from the cache, so the date ends with ONE document', async () => {
        setAllOverrides([{ id: 'range-al', memberName: 'G. Miller', date: '2026-06-16', type: 'annual_leave', value: 'AL',
            source: 'manual', createdAt: new Date(2) }]);
        await executeSave([{ memberName: 'G. Miller', date: '2026-06-16', type: 'shift', value: '07:00-15:00', note: '',
            existingId: 'deleted-by-the-range-write' }]);
        const day = getAllOverrides().filter(o => o.memberName === 'G. Miller' && o.date === '2026-06-16');
        assert.equal(day.length, 1, 'the range document was replaced, not left beside the new one');
        assert.equal(day[0].value, '07:00-15:00');
    });
});

// ── Two editors, one day (v24.48, external review) ───────────────────────────────────────────────
// Each loaded the same record and saved over it. Firestore accepts deleting a document that is already
// gone, so with a random id per write BOTH saves committed and the day held two records — the display
// hid one, every count counted both, and deleting the newer brought the older back. With one fixed id
// per member and date the second save lands on the first's document: last save wins, one record.
describe('two editors saving the same day', () => {
    const MEMBER = 'G. Miller', DAY = '2026-06-16';
    const LOADED = () => [{ id: 'legacy-1', memberName: MEMBER, date: DAY, type: 'shift', value: '06:20-14:20',
        source: 'manual', createdAt: new Date(1) }];
    const docsForDay = () => [..._server.entries()].filter(([, d]) => d.memberName === MEMBER && d.date === DAY);
    beforeEach(() => {
        _server.clear(); _server.set('legacy-1', LOADED()[0]);
        _failNextCommits = 0;
        _betweenReadAndCommit = null;
        mockAuth.currentUser = { uid: 'mgr', getIdToken: async () => {} };
    });

    // THE SECOND EDITOR IS TOLD (v25.90). Until then the later save simply won — one record, by the fixed
    // id, but the editor who loaded first overwrote the other's day without a word. Now the day is read
    // in the same transaction as the write, and a day that no longer holds what this page showed refuses
    // the whole save and NAMES the day.
    test('the week editor: the second editor, who loaded before the first saved, is refused — and told which day', async () => {
        setAllOverrides(LOADED());   // editor A
        await executeSave([{ memberName: MEMBER, date: DAY, type: 'shift', value: '07:00-15:00', note: '' }]);
        _setCacheOnly(LOADED());     // editor B, who loaded before A saved: the server has moved on since
        const errs = /** @type {any[]} */ ([]); const realError = console.error;
        console.error = (/** @type {any[]} */ ...a) => { errs.push(a[1]); };
        try {
            await executeSave([{ memberName: MEMBER, date: DAY, type: 'rdw', value: '14:00-22:00', note: '' }]);
        } finally { console.error = realError; }
        const day = docsForDay();
        assert.equal(day.length, 1, `one record for the day, not ${day.length}`);
        assert.equal(day[0][0], 'm_2026-06-16_G.%20Miller');
        assert.equal(day[0][1].value, '07:00-15:00', "the first editor's save was overwritten");
        assert.equal(errs.find(e => e?.line)?.line,
            'Someone else has changed Tue 16 Jun since the page loaded, so nothing was saved. Reload the page to see the latest, then try again.');
    });

    test('the range writer: a second booking over a day another editor booked since is refused', async () => {
        setAllOverrides(LOADED());
        await recordRangeOverrides({ type: 'annual_leave', value: 'AL', memberName: MEMBER, changedBy: 'S. Silva', dates: [DAY] });
        _setCacheOnly(LOADED());     // the second editor loaded before the first booked
        await assert.rejects(
            recordRangeOverrides({ type: 'annual_leave', value: 'AL', memberName: MEMBER, changedBy: 'M. Robson', dates: [DAY] }),
            (/** @type {any} */ e) => /^Someone else has changed Tue 16 Jun since the page loaded/.test(e.line));
        assert.equal(docsForDay().length, 1);
        assert.equal(docsForDay()[0][1].changedBy, 'S. Silva', "the first booking was overwritten");
    });

    // OFFLINE IS UNCHANGED: a save the device cannot check is held as a batch and lands as it always did —
    // still on the day's one fixed id, so the later of two offline saves is the record, never a second one.
    test('offline, both saves are held unchecked and land on ONE document, the later one winning', async () => {
        setAllOverrides(LOADED());
        await offline(() => executeSave([{ memberName: MEMBER, date: DAY, type: 'shift', value: '07:00-15:00', note: '' }]));
        _setCacheOnly(LOADED());     // editor B, who loaded before A saved
        await offline(() => executeSave([{ memberName: MEMBER, date: DAY, type: 'rdw', value: '14:00-22:00', note: '' }]));
        const day = docsForDay();
        assert.equal(day.length, 1, `one record for the day, not ${day.length}`);
        assert.equal(day[0][1].value, '14:00-22:00');
    });

    test('re-saving a day clears a duplicate a concurrent save left before the fix', async () => {
        const dupe = { id: 'legacy-2', memberName: MEMBER, date: DAY, type: 'annual_leave', value: 'AL', source: 'manual', createdAt: new Date(0) };
        _server.set('legacy-2', dupe);
        setAllOverrides([...LOADED(), dupe]);
        await executeSave([{ memberName: MEMBER, date: DAY, type: 'shift', value: '07:00-15:00', note: '' }]);
        assert.deepEqual(docsForDay().map(([id]) => id), ['m_2026-06-16_G.%20Miller'], 'the older copy cannot resurface later');
    });

    test('CLEARING a day a colleague has since rewritten is refused, and their record stands (Oct 2026)', async () => {
        const fixed = 'm_2026-06-16_G.%20Miller';
        _server.clear();
        const mine = { id: fixed, memberName: MEMBER, date: DAY, type: 'annual_leave', value: 'AL', source: 'manual', createdAt: new Date(1) };
        _server.set(fixed, { ...mine });
        setAllOverrides([mine]);                                   // editor A loads: the day is AL
        _server.set(fixed, { ...mine, type: 'rdw', value: '14:00-22:00' });   // editor B saves over it
        await executeSave([], [fixed]);                            // A clears the row it saw
        assert.equal(_server.get(fixed)?.value, '14:00-22:00', "a colleague's newer edit was deleted");
    });

    test('CLEARING a day a colleague rewrites AFTER the check and before the commit is refused too (v25.89)', async () => {
        // The review's reproduction on the week editor: the check passed, a colleague saved, and the delete
        // then committed over their record. The check and the delete are one transaction now.
        const fixed = 'm_2026-06-16_G.%20Miller';
        _server.clear();
        const mine = { id: fixed, memberName: MEMBER, date: DAY, type: 'annual_leave', value: 'AL', source: 'manual', createdAt: new Date(1) };
        _server.set(fixed, { ...mine });
        setAllOverrides([mine]);
        const runs = _txRuns;
        _betweenReadAndCommit = () => _apply('set', fixed, { ...mine, type: 'rdw', value: '14:00-22:00', changedBy: 'S. Manager' });
        await executeSave([], [fixed]);
        assert.equal(_server.get(fixed)?.value, '14:00-22:00', "a colleague's shift, saved after the check, was deleted");
        assert.equal(_txRuns - runs, 2, 'the transaction ran again and met the change');
    });

    test('a save that clears one day and writes another is ONE commit — refused, it writes neither', async () => {
        const fixed = 'm_2026-06-16_G.%20Miller', next = 'm_2026-06-17_G.%20Miller';
        _server.clear();
        const mine = { id: fixed, memberName: MEMBER, date: DAY, type: 'annual_leave', value: 'AL', source: 'manual', createdAt: new Date(1) };
        _server.set(fixed, { ...mine, type: 'rdw', value: '14:00-22:00' });   // a colleague changed the day being cleared
        setAllOverrides([mine]);
        const errs = /** @type {any[]} */ ([]); const realError = console.error;
        console.error = (/** @type {any[]} */ ...a) => { errs.push(a[1]); };
        try {
            await executeSave([{ memberName: MEMBER, date: '2026-06-17', type: 'shift', value: '07:00-15:00', note: '' }], [fixed]);
        } finally { console.error = realError; }
        assert.equal(_server.has(next), false, 'half of a refused save was written');
        assert.equal(_server.get(fixed)?.value, '14:00-22:00');
        // What it SAYS is what `saveFailureMessage` shows — the refusal's own line. "Nothing was deleted"
        // was true and incomplete: the day it was adding was refused with it (review, v25.89).
        assert.match(errs.find(e => e?.line)?.line ?? '', /so nothing was saved/);
    });

    test('CLEARING a day is compared with the row AS IT WAS DRAWN — not with a newer record a load put in the cache (v25.89, review)', async () => {
        // The independent review's scenario. The manager stages the AL's removal; a colleague saves an RDW
        // on that day; an "All staff" read brings the RDW into the cache, and the grid — holding staged
        // edits — is deliberately not redrawn. Compared with the cache, the RDW matched the server and was
        // deleted under a row that still showed AL.
        const fixed = 'm_2026-06-16_G.%20Miller';
        _server.clear();
        const mine = { id: fixed, memberName: MEMBER, date: DAY, type: 'annual_leave', value: 'AL', source: 'manual', createdAt: new Date(1) };
        _apply('set', fixed, { ...mine });
        setAllOverrides([mine]);
        const row = /** @type {any} */ ({ dataset: {}, style: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
            querySelector: () => null, querySelectorAll: () => [], setAttribute() {}, removeAttribute() {} });
        prefillRow(row, mine);                                                    // the grid draws the AL
        const theirs = { ...mine, type: 'rdw', value: '14:00-22:00', changedBy: 'S. Manager', createdAt: { toMillis: () => 2_000 } };
        _apply('set', fixed, { ...theirs });                                      // a colleague saves an RDW…
        setAllOverrides([{ ...theirs }]);                                         // …and a load brings it into the cache
        const { getElementById } = global.document;
        global.document.getElementById = (/** @type {string} */ id) => (id === 'weekGrid' ? { querySelectorAll: () => [row] } : null);
        try { await executeSave([], [fixed]); } finally { global.document.getElementById = getElementById; }
        assert.equal(_server.get(fixed)?.value, '14:00-22:00', "a colleague's RDW was deleted under a row that showed AL");
    });

    // …AND SO IS WRITING ONE (v25.90). The same scenario, saving instead of clearing: the row showed AL, a
    // colleague has saved an RDW over it, and a load has put the RDW in the cache. Compared with the cache,
    // the RDW matches the server and the shift overwrites it; compared with the ROW, the day has changed.
    test('WRITING a day is compared with the row as it was drawn too — the colleague\'s newer record stands (v25.90)', async () => {
        const fixed = 'm_2026-06-16_G.%20Miller';
        const mine = { id: fixed, memberName: MEMBER, date: DAY, type: 'annual_leave', value: 'AL', source: 'manual', createdAt: new Date(1) };
        const drawnRow = () => {
            const row = /** @type {any} */ ({ dataset: { date: DAY }, style: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
                querySelector: () => null, querySelectorAll: () => [], setAttribute() {}, removeAttribute() {} });
            prefillRow(row, mine);                                                // the grid draws the AL
            return row;
        };
        const saveShift = async (/** @type {any} */ row) => {
            const { getElementById } = global.document;
            global.document.getElementById = (/** @type {string} */ id) => (id === 'weekGrid' ? { querySelectorAll: () => [row] }
                : id === 'fieldMember' ? { value: MEMBER } : null);   // the grid is this member's week
            const realError = console.error; console.error = () => {};
            try { await executeSave([{ memberName: MEMBER, date: DAY, type: 'shift', value: '07:00-15:00', note: '' }]); }
            finally { global.document.getElementById = getElementById; console.error = realError; }
        };
        // CONTROL: nobody else touched the day — the save goes through, over the AL the row showed.
        _server.clear(); _apply('set', fixed, { ...mine }); setAllOverrides([mine]);
        await saveShift(drawnRow());
        assert.equal(_server.get(fixed)?.value, '07:00-15:00', 'premise: an unchanged day saves');

        _server.clear(); _apply('set', fixed, { ...mine }); setAllOverrides([mine]);
        const row = drawnRow();
        const theirs = { ...mine, type: 'rdw', value: '14:00-22:00', changedBy: 'S. Manager', createdAt: { toMillis: () => 2_000 } };
        _apply('set', fixed, { ...theirs });                                      // a colleague saves an RDW…
        setAllOverrides([{ ...theirs }]);                                         // …and a load brings it into the cache
        await saveShift(row);
        assert.equal(_server.get(fixed)?.value, '14:00-22:00', "a colleague's RDW was overwritten under a row that showed AL");
    });

    test('a transaction that RE-RUNS writes the whole save again — nothing from the first run counts as done', async () => {
        // A colleague deletes the cleared day too, between the read and the commit. The read is stale, so it
        // runs again; the day is now already gone (no difference) and the save must go through WHOLE —
        // including the import under the day being saved, which the first run had queued for deletion.
        const cleared = 'm_2026-06-16_G.%20Miller';
        _server.clear();
        const mine = { id: cleared, memberName: MEMBER, date: DAY, type: 'annual_leave', value: 'AL', source: 'manual', createdAt: new Date(1) };
        const imp = { id: 'import-17', memberName: MEMBER, date: '2026-06-17', type: 'shift', value: '06:20-14:20', source: 'roster_import', createdAt: new Date(1) };
        _server.set(cleared, { ...mine }); _server.set('import-17', { ...imp });
        setAllOverrides([mine, imp]);
        const runs = _txRuns;
        _betweenReadAndCommit = () => _apply('delete', cleared);
        await executeSave([{ memberName: MEMBER, date: '2026-06-17', type: 'rdw', value: '14:00-22:00', note: '' }], [cleared]);
        assert.equal(_txRuns - runs, 2, 'the stale read made it run again');
        assert.equal(_server.has('import-17'), false, 'the re-run left the replaced import beside the new record');
        assert.equal(_server.get('m_2026-06-17_G.%20Miller')?.value, '14:00-22:00');
        // …and NOTHING FROM THE FIRST RUN COUNTS in the page either (review): a re-run that kept the first
        // run's records cached the saved day twice, which Saved Changes and the leave totals then count.
        assert.deepEqual(getAllOverrides().filter(o => o.date === '2026-06-17').map(o => o.id), ['m_2026-06-17_G.%20Miller'],
            'the saved day is in the page twice');
    });

    test('online, a save with nothing to clear is ONE transaction that checks the day first (v25.90)', async () => {
        const runs = _txRuns, commits = _commitSizes.length;
        setAllOverrides(LOADED());
        await executeSave([{ memberName: MEMBER, date: DAY, type: 'shift', value: '07:00-15:00', note: '' }]);
        assert.equal(_txRuns - runs, 1, 'an online save that writes was not checked');
        assert.equal(_commitSizes.length - commits, 1);
        assert.equal(_server.get('m_2026-06-16_G.%20Miller')?.value, '07:00-15:00');
    });

    test('offline, the same save is a BATCH — the one shape a phone can hold — and checks nothing', async () => {
        const runs = _txRuns;
        setAllOverrides(LOADED());
        await offline(() => executeSave([{ memberName: MEMBER, date: DAY, type: 'shift', value: '07:00-15:00', note: '' }]));
        assert.equal(_txRuns, runs, 'an offline save ran a transaction, which never queues on the device');
        assert.equal(_server.get('m_2026-06-16_G.%20Miller')?.value, '07:00-15:00');
    });

    test('"online" with no server — the phone with bars and no data — is held as a batch, not lost', async () => {
        setAllOverrides(LOADED());
        _txUnreachable = 1;
        await executeSave([{ memberName: MEMBER, date: DAY, type: 'shift', value: '07:00-15:00', note: '' }]);
        assert.equal(_txUnreachable, 0, 'premise: the check tried the server');
        assert.equal(_server.get('m_2026-06-16_G.%20Miller')?.value, '07:00-15:00', 'the save was dropped instead of held');
    });

    test('a save that REMOVES a day is never held unchecked: with no server it is refused, writing nothing', async () => {
        const fixed = 'm_2026-06-16_G.%20Miller';
        const mine = { id: fixed, memberName: MEMBER, date: DAY, type: 'annual_leave', value: 'AL', source: 'manual', createdAt: new Date(1) };
        _server.clear();
        setAllOverrides([mine]);
        _txUnreachable = 1;
        const errs = /** @type {any[]} */ ([]); const realError = console.error;
        console.error = (/** @type {any[]} */ ...a) => { errs.push(a[1]); };
        try {
            await executeSave([{ memberName: MEMBER, date: '2026-06-17', type: 'shift', value: '07:00-15:00', note: '' }], [fixed]);
        } finally { console.error = realError; _txUnreachable = 0; }
        assert.equal(errs.find(Boolean)?.code, 'unavailable');
        assert.equal(_server.get(fixed)?.value, 'AL', 'the removal was made without the server');
        assert.equal(_server.has('m_2026-06-17_G.%20Miller'), false, 'half of it was held');
    });

    test('an import for the day is still replaced by a manual save, as before', async () => {
        _server.clear();
        const imp = { id: 'import-1', memberName: MEMBER, date: DAY, type: 'shift', value: '06:20-14:20', source: 'roster_import', createdAt: new Date(1) };
        _server.set('import-1', imp);
        setAllOverrides([imp]);
        await executeSave([{ memberName: MEMBER, date: DAY, type: 'rdw', value: '14:00-22:00', note: '' }]);
        assert.deepEqual(docsForDay().map(([id]) => id), ['m_2026-06-16_G.%20Miller']);
    });
});

// ── R-A2: a range write stamps its Sunday corrections with the booking's own instant ────────────
describe('recordRangeOverrides — batches sized by WRITES (Firestore refuses more than 500)', () => {
    test('a long absence over days carrying older manual duplicates saves every day', async () => {
        // C. Reen works every weekday (fixed pattern). Each weekday here carries TWO older manual
        // records with auto ids — the pre-v24.48 duplicates — so replacing it is two deletes plus the
        // new record: three writes. Batched by DATES (200 a batch, two writes assumed) that is 600
        // writes in the first batch, which Firestore rejects whole and the booking is lost.
        const days = [];
        for (let d = new Date(Date.UTC(2026, 1, 2)); days.length < 230; d.setUTCDate(d.getUTCDate() + 1)) {
            const dow = d.getUTCDay();
            if (dow !== 0 && dow !== 6) days.push(d.toISOString().slice(0, 10));
        }
        const dup = (/** @type {string} */ date, /** @type {string} */ tag, /** @type {number} */ secs) =>
            ({ id: `${tag}-${date}`, memberName: 'C. Reen', date, type: 'shift', value: '12:00-19:00', source: 'manual', createdAt: { seconds: secs } });
        setAllOverrides(days.flatMap(date => [dup(date, 'dupA', 100), dup(date, 'dupB', 200)]));
        _commitSizes.length = 0; _batchWrites.length = 0; _failNextCommits = 0;
        auth.currentUser = /** @type {any} */ ({ uid: 'admin' });
        try {
            const res = await recordRangeOverrides({ type: 'sick', value: 'SICK', memberName: 'C. Reen', dates: days, changedBy: 'G. Miller' });
            assert.equal(res.workingCount, days.length, 'premise: every weekday is a working day for C. Reen');
        } finally { auth.currentUser = null; }
        assert.ok(_commitSizes.length >= 2, 'a range this long needs more than one batch');
        assert.ok(_commitSizes.every(n => n <= 500), `a batch carried ${Math.max(..._commitSizes)} writes`);
        assert.equal(_commitSizes.reduce((a, b) => a + b, 0), days.length * 3, 'every day: two deletes and its new record');
        assert.equal(new Set(_batchWrites.filter(w => w.type === 'sick').map(w => w.date)).size, days.length, 'every day was written');
    });

    // A PARTIAL COMMIT RESYNCS THE BOOKED MEMBER (whole-app check, Nov 2026). Left to the store's default, a
    // session that had read "All staff" re-read the collection — capped past 5,000 records, which never
    // covers the member — so the list stayed untruthful and the member's next save was refused.
    test('a range whose later batch fails re-reads the booked member, not the collection', async () => {
        const days = [];
        for (let d = new Date(Date.UTC(2026, 1, 2)); days.length < 230; d.setUTCDate(d.getUTCDate() + 1)) {
            const dow = d.getUTCDay();
            if (dow !== 0 && dow !== 6) days.push(d.toISOString().slice(0, 10));
        }
        const dup = (/** @type {string} */ date, /** @type {string} */ tag, /** @type {number} */ secs) =>
            ({ id: `${tag}-${date}`, memberName: 'C. Reen', date, type: 'shift', value: '12:00-19:00', source: 'manual', createdAt: { seconds: secs } });
        setAllOverrides(days.flatMap(date => [dup(date, 'dupA', 100), dup(date, 'dupB', 200)]));   // the cache claims everybody
        _memberReads.length = 0; _failNextCommits = 0; _commitsThatLand = 1;
        auth.currentUser = /** @type {any} */ ({ uid: 'admin', getIdToken: async () => {} });
        /** @type {any} */ let err;
        try {
            await recordRangeOverrides({ type: 'sick', value: 'SICK', memberName: 'C. Reen', dates: days, changedBy: 'G. Miller' });
        } catch (e) { err = e; } finally { auth.currentUser = null; _commitsThatLand = null; }
        assert.equal(err?.partialCommit, true, 'premise: the first batch landed and a later one did not');
        assert.deepEqual(_memberReads, ['C. Reen'], 'the resync reads the booked member');
    });
});

describe('recordRangeOverrides — the Sunday correction is provably the booking\'s', () => {
    beforeEach(() => {
        setAllOverrides([]);
        _failNextCommits = 0;
        mockAuth.currentUser = { uid: 'test-user', getIdToken: async () => {} };
    });

    test('deleting the listed Mon–Sat period right after booking Mon–Sun takes the Sunday correction with it', async () => {
        const { computePeriodDeleteIds } = await import('../override-utils.js');
        // 15–20 Jun 2026 are worked (Week 1 SPARE), Sunday 21 Jun is worked — so a correction is written.
        await recordRangeOverrides({ type: 'annual_leave', value: 'AL', memberName: 'G. Miller', changedBy: 'G. Miller',
            dates: ['2026-06-15', '2026-06-16', '2026-06-17', '2026-06-18', '2026-06-19', '2026-06-20', '2026-06-21'] });
        const all = getAllOverrides();
        const corr = all.find(o => o.date === '2026-06-21' && o.type === 'correction');
        assert.ok(corr, 'premise: the worked Sunday got its correction');
        const ids = computePeriodDeleteIds(all, { type: 'annual_leave', memberName: 'G. Miller', start: '2026-06-15', end: '2026-06-20' });
        assert.ok(ids.includes(corr.id), 'the edge Sunday shares the booking\'s stamp, so it is the booking\'s');
    });

    // THE WIRING, NOT ONLY THE RULE (records audit M16, 16 Dec 2026): `chunkByWrites` keeps a correction with its
    // leave (override-utils.test.mjs), but nothing checked that `recordRangeOverrides` ASKS it to. Six worked days
    // carrying 74 older manual copies each are 450 writes — the batch is full exactly where the Sunday comes.
    test('a Sunday correction that falls where a batch is full still goes in its leave\'s batch', async () => {
        const { computePeriodDeleteIds } = await import('../override-utils.js');
        const week = ['2026-06-15', '2026-06-16', '2026-06-17', '2026-06-18', '2026-06-19', '2026-06-20'];
        setAllOverrides(week.flatMap(date => Array.from({ length: 74 }, (_, i) =>
            ({ id: `dup${i}-${date}`, memberName: 'G. Miller', date, type: 'shift', value: '12:00-19:00', source: 'manual', createdAt: { seconds: 100 + i } }))));
        _commitSizes.length = 0;
        await recordRangeOverrides({ type: 'annual_leave', value: 'AL', memberName: 'G. Miller', changedBy: 'G. Miller', dates: [...week, '2026-06-21'] });
        assert.deepEqual(_commitSizes, [451], 'the correction was split from its leave into a batch of its own');
        const all = getAllOverrides();
        const corr = all.find(o => o.date === '2026-06-21' && o.type === 'correction');
        assert.ok(corr, 'premise: the worked Sunday got its correction');
        assert.ok(computePeriodDeleteIds(all, { type: 'annual_leave', memberName: 'G. Miller', start: '2026-06-15', end: '2026-06-20' }).includes(corr.id),
            'so the period ✕ takes it with the leave');
    });

    // NO WORKING DAYS → NOTHING (records audit M45): the range cards mock this function, so nothing checked that it
    // refuses, itself, to write a Sunday correction on its own — which would erase a worked Sunday with no booking.
    test('a range of only a worked Sunday writes nothing — no correction without a booking', async () => {
        _commitSizes.length = 0;
        const res = await recordRangeOverrides({ type: 'annual_leave', value: 'AL', memberName: 'G. Miller', changedBy: 'G. Miller', dates: ['2026-06-21'] });
        assert.deepEqual(res, { workingCount: 0, sundayCount: 0, cleared: [] });
        assert.deepEqual(_commitSizes, [], 'a write was made');
        assert.equal(getAllOverrides().length, 0, 'a lone correction was written over a worked Sunday');
    });
});

// ── isWorkingDate (single-source AL/absence working-day rule) ────────────────────
describe('isWorkingDate', () => {
    const reen   = teamMembers.find(m => m.name === 'C. Reen');   // fixed roster: weekdays 12:00-19:00, weekends RD
    const miller = teamMembers.find(m => m.name === 'G. Miller');
    const NO_OV = new Map();

    test('a worked base day with no override is a working day', () => {
        assert.equal(isWorkingDate(miller, '2026-06-15', NO_OV), true);  // Mon
    });
    test('a base rest day (non-Sunday) with no override is NOT a working day', () => {
        assert.equal(isWorkingDate(reen, '2026-06-13', NO_OV), false);   // Sat, base RD
    });
    test('a Sunday is never a working day, even with a worked override', () => {
        assert.equal(isWorkingDate(reen, '2026-06-14', new Map([['2026-06-14', { value: '06:00-14:00' }]])), false);
    });
    test('DRIFT FIX: a base-RD day with a NON-rest override (RDW) IS a working day', () => {
        // The previews previously counted this as a rest day; the booking counted it as worked.
        assert.equal(isWorkingDate(reen, '2026-06-13', new Map([['2026-06-13', { value: '06:00-14:00' }]])), true);
    });
    test('a rest override (RD) on a worked base day makes it NOT a working day', () => {
        assert.equal(isWorkingDate(miller, '2026-06-15', new Map([['2026-06-15', { value: 'RD' }]])), false);
    });
});

// ── _hasStagedEdits (broadened v16.82: also catches staged REMOVALS) ──────────────────────────
// Guards the week grid from being re-rendered over the admin's unsaved work — by loadOverrides
// AND by the Saved-Changes delete paths. A fake weekGrid is injected via document.getElementById.
describe('_hasStagedEdits', () => {
    /** Build a fake `.day-row` element with the dataset + classes the predicate reads. */
    const row = (dataset = {}, classes = []) => ({
        dataset,
        classList: { contains: (c) => classes.includes(c) },
    });
    /** Install a fake #weekGrid whose querySelectorAll('.day-row') returns `rows`. */
    const withGrid = (rows) => {
        global.document.getElementById = (id) =>
            id === 'weekGrid' ? { querySelectorAll: () => rows } : null;
    };
    const clearGrid = () => { global.document.getElementById = () => null; };

    test('false when the grid is absent', () => {
        clearGrid();
        assert.equal(_hasStagedEdits(), false);
    });
    test('false for a clean grid (no rows)', () => {
        withGrid([]);
        assert.equal(_hasStagedEdits(), false);
    });
    test('false for an unchanged prefilled row (existing override, not edited)', () => {
        withGrid([row({ type: 'shift', existingId: 'x' }, ['prefilled-existing'])]);
        assert.equal(_hasStagedEdits(), false);
    });
    test('TRUE for a staged addition/change (a chosen type that is not an unchanged prefill)', () => {
        withGrid([row({ type: 'rdw' }, [])]);
        assert.equal(_hasStagedEdits(), true);
    });
    test('TRUE for a staged REMOVAL (prefilled row unticked → existingId, no type) — the v16.82 case', () => {
        withGrid([row({ existingId: 'y' }, [])]);
        assert.equal(_hasStagedEdits(), true);
    });
    test('TRUE when any one row is staged among clean rows', () => {
        withGrid([row({ type: 'shift', existingId: 'a' }, ['prefilled-existing']), row({ type: 'al' }, [])]);
        assert.equal(_hasStagedEdits(), true);
    });
    // AFTER the tests, as a hook (test audit, 7 Nov 2026). A bare `clearGrid()` here ran while the
    // tests were being COLLECTED — before any of them — so the last fake grid, holding a staged row,
    // stayed installed for every block below.
    after(clearGrid);
});

// ── A SAVE MUST SURVIVE A LOAD THAT WAS ALREADY RUNNING (v21.41) ──────────────────────────────────
//
// The v16.85 fix made `executeSave` await `whenOverridesReady()` so the BOOT load could not resolve
// on top of a just-saved change. That promise is a one-shot latch: once the first load settles it
// resolves instantly for ever, so it says nothing about the loads that come later — a member switch,
// the All-staff toggle, a Retry. `whenLoadSettled()` was written for those and, until this test,
// was called from nowhere; `AI_MAP.md` meanwhile stated the write paths awaited it.
//
// The failure is silent and looks like data loss: the roster document is correctly in Firestore, but
// the Saved Changes list re-renders without it, so the admin's own receipt and the list disagree.
describe('a save is not undone by a load that started before it', () => {
    test('an All-staff read in flight during executeSave does not drop the saved row', async () => {
        setAllOverrides([]);                       // resolve readiness + grant authority
        mockAuth.currentUser = { getIdToken: async () => 'tok' };
        global.document.getElementById = (/** @type {string} */ id) =>
            id === 'fieldMember' ? { value: 'G. Miller' } : null;

        const gate = openGetDocsGate();            // the collection read starts and HANGS
        const loading = loadOverrides({ everyone: true });
        await Promise.resolve();                   // let it reach the awaited getDocs

        // The save is STARTED, not awaited: without the fix it runs to completion here (its batch
        // commits and it mutates the cache); with the fix it commits and then parks on the load.
        // Either way the load resolves LAST, which is the ordering the bug needs.
        const saving = executeSave([{ memberName: 'G. Miller', date: '2026-09-01', type: 'rdw', value: '06:20-14:00' }], []);
        for (let i = 0; i < 20; i++) await Promise.resolve();   // drain the commit's microtasks

        // The server snapshot was taken BEFORE the save, so it does not contain the new row.
        gate.resolve([{ id: 'old-1', memberName: 'G. Miller', date: '2026-08-01', type: 'annual_leave', value: 'AL' }]);
        await loading;
        await saving;

        const dates = getAllOverrides().map(o => o.date);
        assert.ok(dates.includes('2026-09-01'),
            `the just-saved day vanished from the list — cache holds ${JSON.stringify(dates)}`);
    });
});

// ── …AND A WEEK THE READER MOVED TO IN THAT WAIT IS NOT REDRAWN BY THE SAVE (A9) ────────────────────
//
// "Only the view this save came from" was decided once, BEFORE the wait above, so a navigation that
// landed inside the wait was redrawn by the save anyway — over whatever was staged there. The week is
// held still while its own save is sending, so nothing can be staged there now; this is the second lock.
// The store's renderers are not wired in this file, so every redraw seen here is the save's own.
describe('a save redraws only the view it came from (A9)', () => {
    test('a week the reader moved to while the save waited on a running load is left alone', async () => {
        setAllOverrides([]);
        mockAuth.currentUser = { getIdToken: async () => 'tok' };
        const member = { value: 'G. Miller' }, date = { value: '2026-09-07' };
        const label = { textContent: '', setAttribute() {}, classList: { toggle() {} } };
        const el = () => ({ innerHTML: '', dataset: {}, style: {}, className: '',
            classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
            appendChild: (/** @type {any} */ c) => c, insertAdjacentHTML() {}, querySelector: () => null,
            querySelectorAll: () => [], setAttribute() {}, addEventListener() {} });
        const { getElementById, createElement } = global.document;
        global.document.getElementById = (/** @type {string} */ id) =>
            id === 'fieldMember' ? member : id === 'fieldDate' ? date : id === 'weekNavLabel' ? label : null;
        global.document.createElement = el;
        try {
            const gate = openGetDocsGate();
            const loading = loadOverrides({ everyone: true });
            await Promise.resolve();
            const saving = executeSave([{ memberName: 'G. Miller', date: '2026-09-08', type: 'rdw', value: '06:20-14:00' }], []);
            for (let i = 0; i < 20; i++) await Promise.resolve();
            assert.match(label.textContent, /Sep(?: 2026)?$/, 'premise: the save drew its own week as it was committed');
            date.value = '2026-10-12';        // the reader moves to another week while the save waits
            label.textContent = 'moved';      // …which that navigation drew
            gate.resolve([]);
            await loading;
            await saving;
            assert.equal(label.textContent, 'moved', 'the save redrew a week it did not come from');
        } finally {
            global.document.getElementById = getElementById;
            global.document.createElement = createElement;
        }
    });
});

// ── AND NOT DUPLICATED BY ONE THAT FINISHES LATE (v21.42, external review) ────────────────────────
//
// The v21.41 fix above closed one ordering and opened its inverse, which is the shape a "wait for the
// other thing" fix always risks. Waiting means the load's snapshot can now be NEWER than the commit
// — it went to the server after the batch landed — so it already contains the saved document. The
// continuation then appended `newDocs` blindly on top of it and the same Firestore id sat in the
// cache twice.
//
// Nothing is duplicated in Firestore and the effective shift is unharmed (two identical rows resolve
// to one answer). What breaks is everything that COUNTS rows: the Saved Changes list, AL taken and
// booked, the entitlement figures a manager books against. A leave balance that reads one day light
// is the kind of wrong this app exists not to be.
describe('a save is not duplicated by a load that finishes after it', () => {
    test('a late snapshot that ALREADY contains the saved row leaves exactly one copy', async () => {
        setAllOverrides([]);
        mockAuth.currentUser = { getIdToken: async () => 'tok' };
        global.document.getElementById = (/** @type {string} */ id) =>
            id === 'fieldMember' ? { value: 'G. Miller' } : null;

        const gate = openGetDocsGate();
        const loading = loadOverrides({ everyone: true });
        await Promise.resolve();

        const saving = executeSave([{ memberName: 'G. Miller', date: '2026-10-05', type: 'rdw', value: '06:20-14:00' }], []);
        for (let i = 0; i < 20; i++) await Promise.resolve();

        // The id the save's batch actually used — a read reaching the server after the commit returns
        // exactly this document, which is what makes the duplicate a duplicate rather than two rows.
        const savedId = _issuedDocIds[_issuedDocIds.length - 1];
        gate.resolve([{ id: savedId, memberName: 'G. Miller', date: '2026-10-05', type: 'rdw', value: '06:20-14:00' }]);
        await loading;
        await saving;

        const forDate = getAllOverrides().filter(o => o.date === '2026-10-05');
        assert.equal(forDate.length, 1,
            `one Firestore document must appear once — cache holds ${forDate.length}: ${JSON.stringify(forDate.map(o => o.id))}`);
        assert.equal(forDate[0].id, savedId, 'and it must be the document the write created');
    });
});

// ── THE RANGE PATH TAKES BOTH DIRECTIONS TOO ─────────────────────────────────────────────────────
//
// `recordRangeOverrides` is the other writer, and it is the one where a wrong count is a wrong LEAVE
// BALANCE: it writes a whole range, so a dropped row understates annual leave taken and a duplicated
// row overstates it. Both are figures a manager books against. The pair below is the same two
// orderings as above — an early snapshot that predates the write, and a late one that contains it —
// asserted on the path where the arithmetic is consequential.
describe('the AL/absence range path survives a load in either direction', () => {
    /** @param {string[]} snapshotRows dates the gated read will return for this member */
    async function raceRangeBookingAgainst(date, snapshotIds) {
        setAllOverrides([]);
        await loadOverrides({ member: 'G. Miller' });     // authority for the member being written
        mockAuth.currentUser = { getIdToken: async () => 'tok' };
        const gate = openGetDocsGate();
        const loading = loadOverrides({ everyone: true });
        await Promise.resolve();
        const saving = recordRangeOverrides({
            type: 'annual_leave', value: 'AL', memberName: 'G. Miller', dates: [date], changedBy: 'G. Miller',
        });
        for (let i = 0; i < 30; i++) await Promise.resolve();
        gate.resolve(snapshotIds(_issuedDocIds).map(id => ({
            id, memberName: 'G. Miller', date, type: 'annual_leave', value: 'AL',
        })));
        await loading;
        await saving;
        return getAllOverrides().filter(o => o.date === date);
    }

    test('an EARLY snapshot (taken before the write) does not drop the booked day', async () => {
        const rows = await raceRangeBookingAgainst('2026-11-02', () => []);   // read predates the write
        assert.equal(rows.length, 1, `the booked day vanished — cache holds ${JSON.stringify(rows)}`);
    });

    test('a LATE snapshot (already containing the written row) does not double it', async () => {
        const rows = await raceRangeBookingAgainst('2026-11-03', ids => [ids[ids.length - 1]]);
        assert.equal(rows.length, 1,
            `one day booked must count once — cache holds ${rows.length}: ${JSON.stringify(rows.map(o => o.id))}`);
    });
});

// ── the Sunday RD correction must never ERASE a worked override ──────────────
//
// Layer 3 above answers "may AL be written on a Sunday?" (no). This answers the
// question one line further down, and it is the one that destroys a record
// rather than refusing one: a worked Sunday INSIDE an absence range already
// carries an override — real overtime — and the RD correction that hides the
// base roster would write straight over it.
//
// The guard is `WORKED_OVERRIDE_TYPES.has(ov.type)` in recordRangeOverrides, and
// the comment beside it says in terms that omitting a type "clobbered a legacy
// Sunday overtime doc". Dropping 'rdw' from that Set left every suite green — so
// the rule was documented and not protected, on the one path where the loss is
// money already earned and nothing on screen says it went.
//
// The cases are DERIVED from the real Set rather than listed here: a type
// removed from it fails, and a type added to it later is covered without an
// edit. Each seeds a WORKED value on purpose — `isRestShift(ov.value)` is the
// clause immediately before, so a rest value would satisfy the guard for the
// wrong reason and the test would pass with the rule deleted.

describe('a Sunday RD correction never erases a worked override', () => {

    beforeEach(() => {
        auth.currentUser = { uid: 'test-user', displayName: 'Test' };
    });

    // Sun 21 Jun 2026: G. Miller's Week 2 Sunday is '14:30-23:25' — a WORKED base
    // shift, so without an existing override this date does take a correction
    // (the block above asserts exactly that). That is what makes it the right
    // date here: the correction is otherwise due, so only the guard stops it.
    const SUNDAY = '2026-06-21';
    const SATURDAY = '2026-06-20';
    const WORKED_VALUE = '14:30-23:25';

    // ── the half the loop below CANNOT do ────────────────────────────────────
    //
    // The loop derives its cases from the real Set, which is right for a type
    // ADDED later — it is covered with no edit. It is blind to the mutation that
    // actually shipped, a type REMOVED: dropping 'rdw' deletes its own test case
    // and the suite stays green one test lighter, which is indistinguishable
    // from success. Measured, not assumed — that is what the first cut did.
    //
    // So the membership is ALSO pinned as a literal. A literal here is a pin and
    // not a copy: it is the assertion that the rule still says what it said when
    // somebody reasoned about what a correction may overwrite, and every entry
    // costs real money to lose. Adding a type is free; removing one has to be
    // argued for in this file.
    //
    // REMOVED at v25.32: 'allocated', 'overtime' and 'swap'. Every record of those
    // types was converted to `shift` or `rdw` on 4 Nov 2026 (the owner confirmed on
    // 7 Nov that Operations' count read none left), so there is no worked time of those
    // types for a correction to write over — and both of what they became are pinned here.
    test('every override type that records WORKED time is still in the Set', () => {
        for (const t of ['rdw', 'shift', 'spare_shift']) {
            assert.ok(WORKED_OVERRIDE_TYPES.has(t),
                `'${t}' left WORKED_OVERRIDE_TYPES — a Sunday RD correction will now write ` +
                `over a '${t}' day, erasing time the member actually worked`);
        }
    });

    for (const workedType of WORKED_OVERRIDE_TYPES) {
        test(`an existing '${workedType}' override on a worked Sunday is left alone`, async () => {
            assert.ok(!isRestShift(WORKED_VALUE),
                'the seeded value must be a WORKED shift, or the isRestShift clause answers first ' +
                'and this test passes with the worked-type guard deleted');

            setAllOverrides([{
                id: `ov-${workedType}`, memberName: 'G. Miller',
                date: SUNDAY, type: workedType, value: WORKED_VALUE,
            }]);

            const result = await recordRangeOverrides({
                type: 'annual_leave', value: 'AL',
                memberName: 'G. Miller', dates: [SATURDAY, SUNDAY], changedBy: 'G. Miller',
            });

            assert.equal(result.sundayCount, 0,
                `a Sunday already carrying a '${workedType}' override must not be counted for correction`);

            const correction = getAllOverrides()
                .find(o => o.date === SUNDAY && o.type === 'correction');
            assert.equal(correction, undefined,
                `correction/RD was written over a '${workedType}' override — the worked day is erased`);
        });
    }

    test('a NON-worked override on a worked Sunday is still corrected to RD', async () => {
        // The other direction, so the guard cannot be "fixed" by refusing every
        // Sunday that holds any override at all. sick/AL on a Sunday is legacy
        // data that should never have been written, and masking it is the v12.61
        // behaviour this correction exists for.
        setAllOverrides([{
            id: 'ov-legacy-sick', memberName: 'G. Miller',
            date: SUNDAY, type: 'sick', value: 'SICK',
        }]);

        const result = await recordRangeOverrides({
            type: 'annual_leave', value: 'AL',
            memberName: 'G. Miller', dates: [SATURDAY, SUNDAY], changedBy: 'G. Miller',
        });

        assert.equal(result.sundayCount, 1,
            'a non-worked Sunday override must still take the RD correction');
        const correction = getAllOverrides()
            .find(o => o.date === SUNDAY && o.type === 'correction');
        assert.equal(correction?.value, 'RD');
    });
});

// ── THE WEEK FOLLOWS THE PAGE'S OWN BOOKING AND LEAVE-YEAR MOVE (Nov 2026, review) ────────────────────
//
// Both left the week grid alone while a change was staged in it, so a row went on comparing with what
// the day held BEFORE the page's own write, and the week's next Save refused that write as "Someone
// else has changed …". Driven here through the real writers, the real `syncWeekAfterOwnWrite`
// (admin-own-write.js, injected the way `initOverrides` injects it, over a fake grid) and the real row
// state — so what is checked is the record each day's row will compare with, not a call count.
describe('the week grid follows a range booking and a leave-year move', () => {
    /** @type {any} */ let rs, ow, grid, realDocument;
    /** @type {string[]} */ let shownDays = [];
    const container = () => {
        /** @type {any} */ const c = { rows: /** @type {any[]} */ ([]), dataset: {},   // as every element has: a saved-change card carries its kind
            querySelectorAll: (/** @type {string} */ s) => (s === '.day-row' ? c.rows : []),
            querySelector: (/** @type {string} */ s) => c.rows.find((/** @type {any} */ r) => s.includes(`"${r.dataset.date}"`)) ?? null,
            appendChild: (/** @type {any} */ r) => { c.rows.push(r); r.parent = c; return r; } };
        return c;
    };
    /** A row as the grid draws it, from what the page holds for the day now. @param {string} member @param {string} date */
    const drawRow = (member, date) => {
        const classes = new Set(['day-row']), cb = { checked: false };
        /** @type {any} */ const row = { dataset: { date }, cb,
            classList: { add: (/** @type {string[]} */ ...c) => c.forEach(x => classes.add(x)), remove: (/** @type {string[]} */ ...c) => c.forEach(x => classes.delete(x)),
                toggle: (/** @type {string} */ c, /** @type {any} */ on) => ((on ?? !classes.has(c)) ? classes.add(c) : classes.delete(c)),
                contains: (/** @type {string} */ c) => classes.has(c) },
            querySelector: (/** @type {string} */ s) => (s === '.day-cb' ? cb : null), querySelectorAll: () => [], setAttribute() {}, removeAttribute() {},
            replaceWith(/** @type {any} */ next) { row.parent.rows[row.parent.rows.indexOf(row)] = next; next.parent = row.parent; } };
        const saved = buildMemberDateMap(member).get(date);
        if (saved) { row.dataset.existingId = saved.id; rs.prefillRow(row, saved); }
        return row;
    };
    /** `member`'s days on screen, drawn from the page's records, with the sync wired to them. @param {string} member @param {string[]} days */
    const showWeek = (member, days) => {
        shownDays = days; grid = container();
        for (const d of days) grid.appendChild(drawRow(member, d));
        global.document = /** @type {any} */ ({ ...realDocument, createElement: () => container(),
            getElementById: (/** @type {string} */ id) => (id === 'weekGrid' ? grid : id === 'fieldMember' ? { value: member }
                : id === 'fieldDate' ? { value: days[0] } : null) });
        ow.initOwnWrite({ build: (/** @type {any} */ c) => { for (const d of shownDays) c.appendChild(drawRow(member, d)); },
            redraw: () => {}, recount: () => {}, markChanged: () => {},
            holdsWork: () => grid.rows.some((/** @type {any} */ r) => rs.isStagedRow(r)) });
    };
    const rowOf = (/** @type {string} */ date) => grid.querySelector(`"${date}"`);
    /** Stage a change on the day's row, as a pill tap does. @param {string} date @param {string} type */
    const stage = (date, type) => { const r = rowOf(date); r.classList.remove('prefilled-existing'); rs._activateRow(r, r.cb, [], null, null, type); };

    beforeEach(async () => {
        rs = await import('../admin-week-row-state.js');
        ow = await import('../admin-own-write.js');
        realDocument = global.document;
        _failNextCommits = 0; _commitsThatLand = null; _failNextGetDocs = 0;
        mockAuth.currentUser = { uid: 'gm', getIdToken: async () => {} };
    });
    afterEach(() => {
        global.document = realDocument;
        ow.initOwnWrite({ build: () => {}, redraw: () => {}, recount: () => {}, holdsWork: () => false, markChanged: () => {} });
        mockAuth.currentUser = null; _commitsThatLand = null; _failNextGetDocs = 0;
    });

    test('a booking over a day with a staged edit clears it and says which; the row then compares with the booking', async () => {
        const MON = '2026-08-24', TUE = '2026-08-25', FRI = '2026-08-28';   // all worked on his line
        setAllOverrides([]);
        showWeek('G. Miller', [MON, TUE, FRI]);
        stage(TUE, 'sick'); stage(FRI, 'sick');
        const res = await recordRangeOverrides({ type: 'annual_leave', value: 'AL', memberName: 'G. Miller', dates: [MON, TUE], changedBy: 'G. Miller' });
        assert.deepEqual(res.cleared, [TUE], 'the cleared day is handed back for the card to name');
        assert.equal(rs.drawnDays(grid).get(TUE)?.type, 'annual_leave', 'Tuesday still compared with nothing — its Save would refuse the booking');
        assert.equal(rs.drawnDays(grid).get(MON)?.id, 'm_2026-08-24_G.%20Miller');
        assert.equal(rs.isStagedRow(rowOf(TUE)), false, 'the staged absence would be saved over the leave just booked');
        assert.equal(rs.isStagedRow(rowOf(FRI)), true, 'the other staged day was lost');
    });

    test('a booking that stops part way brings the days that DID land into the week — even when the re-read fails', async () => {
        // C. Reen works Mon–Fri; 230 weekdays, each already holding two shift records, need more than one commit.
        const range = [];
        for (let d = new Date(Date.UTC(2026, 1, 2)); range.length < 230; d.setUTCDate(d.getUTCDate() + 1)) {
            const dow = d.getUTCDay();
            if (dow !== 0 && dow !== 6) range.push(d.toISOString().slice(0, 10));
        }
        const dup = (/** @type {string} */ date, /** @type {string} */ tag, /** @type {number} */ secs) =>
            ({ id: `${tag}-${date}`, memberName: 'C. Reen', date, type: 'shift', value: '12:00-19:00', source: 'manual', createdAt: { seconds: secs } });
        setAllOverrides(range.flatMap(date => [dup(date, 'dupA', 100), dup(date, 'dupB', 200)]));
        showWeek('C. Reen', range.slice(0, 5));                       // the first week, inside the first commit
        stage(range[1], 'annual_leave');
        _commitsThatLand = 1; _failNextGetDocs = 1;                   // the second commit refused, and the re-read fails too
        /** @type {any} */ let err;
        const realError = console.error; console.error = () => {};
        try { await recordRangeOverrides({ type: 'sick', value: 'SICK', memberName: 'C. Reen', dates: range, changedBy: 'G. Miller' }); }
        catch (e) { err = e; } finally { console.error = realError; }
        assert.equal(err?.partialCommit, true, 'premise: the first commit landed and a later one did not');
        assert.deepEqual(err.cleared, [range[1]], 'the error carries the day whose staged change it cleared, for the card to name');
        assert.equal(rs.drawnDays(grid).get(range[0])?.type, 'sick', 'a day that landed still compared with the shift it replaced');
        assert.equal(rs.drawnDays(grid).get(range[1])?.type, 'sick');
    });

    test('a leave-year move of a day with a staged edit clears it and hands the day back', async () => {
        const DAY = '2027-01-05', NEXT = '2027-01-06';                // both worked on his line
        setAllOverrides([{ id: 'm_2027-01-05_G.%20Miller', memberName: 'G. Miller', date: DAY, type: 'annual_leave', value: 'AL', note: '',
            source: 'manual', createdAt: new Date(2026, 10, 1) }]);
        showWeek('G. Miller', [DAY, NEXT]);
        stage(DAY, 'sick'); stage(NEXT, 'sick');
        assert.deepEqual(await setLeaveYear({ memberName: 'G. Miller', date: DAY, leaveYear: 2026, changedBy: 'G. Miller' }), [DAY]);
        assert.equal(rs.drawnDays(grid).get(DAY)?.leaveYear, 2026, 'the day still compared with the leave before the move — its Save would be refused');
        assert.equal(rs.isStagedRow(rowOf(NEXT)), true, 'the other staged day was lost');
    });
});

// ── WHO A WEEK-GRID SAVE IS RECORDED AS (mutation sweep, 25 Nov 2026) ─────────────────────────────
// `changedBy` on a week-grid save is the page's signed-in user, which only `initOverrides` hands the
// module. No test here had ever called it, so every week-grid payload above carried `changedBy: ''`
// and a save that recorded the MEMBER as the editor — a manager's change on their behalf filed as
// their own — left every lane green (scripts/mutation-manifest.mjs → week-write-changed-by survived).
// The range card's twin (`changedBy` is its argument) was already pinned. Fictitious names: the
// cache is seeded for them, so nothing here reads the roster.
describe('the week grid records who made the change, not whom it is for', () => {
    const RECORDER = 'Y. Recorder', MEMBER = 'Z. Example', DAY = '2026-06-18';
    test('a manager saving a colleague\'s day is the `changedBy` on the written payload', async () => {
        const { initOverrides } = await import('../admin-overrides.js');
        // The page's real init, as admin-app.js calls it. It wires the week editor's document-level
        // listeners too, which this file's bare `document` has no methods for: lent for the call only.
        const bare = global.document;
        global.document = /** @type {any} */ ({ ...bare, addEventListener: () => {}, removeEventListener: () => {},
            querySelector: () => null, querySelectorAll: () => [] });
        try {
            initOverrides({ currentUser: RECORDER, currentIsAdmin: false, currentIsManager: true,
                showSuccess: () => {}, showError: () => {}, onAfterSave: () => {}, markChanged: () => {}, onEditRow: () => {} });
        } finally { global.document = bare; }
        setAllOverrides([]);
        _failNextCommits = 0;
        mockAuth.currentUser = /** @type {any} */ ({ uid: 'mgr', getIdToken: async () => {} });
        const before = _batchWrites.length;
        await executeSave([{ memberName: MEMBER, date: DAY, type: 'shift', value: '07:00-15:00', note: '' }]);
        const written = _batchWrites.slice(before).find(w => w.memberName === MEMBER && w.date === DAY);
        assert.ok(written, 'the save wrote nothing — the assertion below would prove nothing');
        assert.equal(written.changedBy, RECORDER, 'the editor, not the member, made this change');
    });
});
