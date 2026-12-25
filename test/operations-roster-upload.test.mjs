// @lane unit
/**
 * operations-roster-upload.test.mjs — the roster import, from the parsed cell to what a Save writes.
 *
 * It began as tests for `shiftValueToOverrideType` (the parsed-value → Firestore override `type`
 * classification, hoisted to module scope + exported at v15.34 so it is unit-testable) and has
 * grown with the pipeline it guards: the review state machine (`computeCellStates`, since v23.52
 * in roster-review-states.js and re-exported from here), the chunked save and its stale-claim
 * retry, the review table's pure formatters, and the day-drift gate — `detectShiftedRow`, the
 * circuit breaker, and the words each of them puts on screen.
 * Run with: node --experimental-test-module-mocks scripts/run-tests.mjs test/operations-roster-upload.test.mjs
 *
 * The blocks written since v22.16 are organised by what a WRONG ANSWER COSTS rather than by
 * function, and the costs here are not symmetrical. Writing a week onto the wrong days, or
 * dropping a shift somebody actually worked, is SILENT: the review renders a perfectly ordinary
 * roster and nobody has a reason to look twice. Refusing a good read, or asking about a cell that
 * needed no question, costs a re-upload or a tap. Each block leans hard on the first and keeps
 * only enough of the second to stop its gate becoming one nobody can get past.
 *
 * firebase-client.js is mocked via mock.module() because it imports Firebase
 * from CDN URLs that are unreachable in Node. roster-data.js, override-utils.js and
 * roster-alignment.js are pure and imported for real.
 */

import { test, describe, mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

// ── Mock-controllable state for the roster-upload save-path tests ───────────────
let   _idTokenRefreshes = 0;
let   _refreshShouldFail = false;     // model getIdToken(true) failing (offline/flaky)
let   _commitBehavior   = () => {};   // called on each batch.commit(); may throw
const _batchOps         = [];         // one ops-array per writeBatch() BUILT, and per transaction COMMITTED
// The import's checked save (v25.92). What a transaction READS is the SERVER's copy, which may differ
// from what the review loaded — that difference is the whole point, so it has a seam of its own.
const _serverDocs       = new Map();  // id → the record as the server holds it now
const _txAttempts       = [];         // every attempt's ops, a re-run Firestore discarded included
const _txReads          = [];         // every id a transaction read
let   _txRerunOnce      = false;      // run the function twice, as Firestore does when a read record changed
let   _minted           = 0;          // new ids are DISTINCT, so a second copy of a row would show
// This device's own queued saves (v25.95): what a deleting part waits on before its transaction.
let   _ownWritesSent    = () => Promise.resolve(true);   // true: drained; false: not in time
let   _ownWritesAsked   = 0;
/** @type {string[][]} the ids each wait was asked about */
const _ownWritesFor = [];
// getDocs impl the fetchOverridesForWeek tests swap in (default: empty result set).
let   _getDocsImpl      = async () => ({ docs: [] });

/** A permission-denied error shaped like Firestore's (writeWithClaimRetry keys on .code). */
function _denied() {
    const e = new Error('Missing or insufficient permissions.');
    /** @type {any} */ (e).code = 'permission-denied';
    return e;
}

// mock.module must be called before the module under test is imported.
// overlay.js needs a page. The question it asks here is operations-roster-upload-wiring.test.mjs's.
mock.module('../overlay.js', { namedExports: { confirmDialog: async () => true } });
mock.module('../firebase-client.js', {
    namedExports: {
        db: null,
        collection: () => ({}),
        query: () => null,
        where: () => null,
        getDocs: async (/** @type {any} */ ...args) => _getDocsImpl(...args),
        // The ref RECORDS its id (test audit, 7 Nov 2026). `doc: () => ({})` and a delete that kept
        // nothing meant a delete pointed at the wrong document — the date, the member — passed every
        // test, and the stale import it was meant to remove stayed on the Calendar.
        doc: (/** @type {any} */ _db, /** @type {any} */ _col, /** @type {any} */ id) => ({ id: id ?? `(new-${++_minted})` }),
        writeBatch: () => {
            const ops = [];
            _batchOps.push(ops);
            return {
                set:    (/** @type {any} */ ref, /** @type {any} */ data) => ops.push({ op: 'set', id: ref?.id, data }),
                delete: (/** @type {any} */ ref) => ops.push({ op: 'delete', id: ref?.id }),
                commit: async () => { _commitBehavior(); },
            };
        },
        // A transaction: its function runs against the server's copies (`_serverDocs`), and only the
        // attempt that finishes counts as committed — an earlier one is discarded, as Firestore does.
        runTransaction: async (/** @type {any} */ _db, /** @type {Function} */ fn) => {
            const attempt = async () => {
                const ops = [];
                _txAttempts.push(ops);
                await fn({
                    get: async (/** @type {any} */ ref) => { _txReads.push(ref.id); return { exists: () => _serverDocs.has(ref.id), data: () => _serverDocs.get(ref.id) }; },
                    set: (/** @type {any} */ ref, /** @type {any} */ data) => ops.push({ op: 'set', id: ref?.id, data }),
                    delete: (/** @type {any} */ ref) => ops.push({ op: 'delete', id: ref?.id }),
                });
                return ops;
            };
            if (_txRerunOnce) { _txRerunOnce = false; await attempt(); }
            const ops = await attempt();
            _commitBehavior();
            _batchOps.push(ops);
        },
        serverTimestamp: () => 'TS',
        // Asked through `whenOwnWritesSentFor` since 24 Nov 2026, with every record the part touches —
        // recorded, because the fallback asks exactly those, and a set left off would let an older
        // queued write of this account's land over the import's.
        whenOwnWritesSentFor: async (/** @type {Iterable<any>} */ refs) => { _ownWritesAsked++; _ownWritesFor.push([...refs].map(r => r.id)); return _ownWritesSent(); },
        // Faithful mini-implementation of the real helper: run the thunk; on permission-denied,
        // "force a token refresh" (counter) and retry once; any other error rethrows immediately.
        writeWithClaimRetry: async (/** @type {Function} */ fn) => {
            try { return await fn(); }
            catch (err) {
                if (/** @type {any} */ (err)?.code === 'permission-denied') {
                    // Model getIdToken(true): it may fail (offline/flaky). When it does, the ORIGINAL
                    // permission-denied is preserved and NOT replaced by the refresh's own error — the
                    // caller keys its user-facing message on err.code (matches firebase-client.js).
                    try {
                        // A SIMULATED refresh failure, not a wrap of `err` — it has no cause to carry.
                        // eslint-disable-next-line preserve-caught-error
                        if (_refreshShouldFail) throw new Error('token refresh failed (network)');
                        _idTokenRefreshes++;
                    } catch { throw err; }
                    return await fn();   // retry once with the fresh token
                }
                throw err;
            }
        },
        COLLECTIONS: { overrides: 'overrides' },
    },
});

const { fetchOverridesForWeek, shiftDisplay, manualShiftDisplay, PARSE_ABORT_MS, PARSE_EXPECTED_MS, parseFailureLine,
        statusFailureLine } = await import('../operations-roster-upload.js');
const { saveRosterWrites } = await import('../roster-import-save.js');
const { shiftValueToOverrideType, isZeroLengthRange } = await import('../roster-cell-rules.js');
const { teamMembers, getBaseShift } = await import('../roster-data.js');
const { isBeforeMemberStart } = await import('../override-utils.js');
const { computeCellStates, guardedWrites, replacedFromState, collectRosterWrites, carryReviewAnswers } = await import('../roster-review-states.js');
// The alignment rules moved OUT of the coordinator at v22.16 (roster-alignment.js) — a Firebase-free
// module, so this import needs none of the mocking above.
const { detectShiftedRow, assessRosterAlignment, ALIGNMENT_BLOCK_THRESHOLD, driftCopy, stopCopy, geometryCopy } = await import('../roster-alignment.js');

// 2026-06-21 is a Sunday; 2026-06-15 is a Monday.
const SUN = '2026-06-21';
const MON = '2026-06-15';

describe('shiftValueToOverrideType — existing vocabulary (regression)', () => {
    test('AL, SICK, SPARE, RD / OFF and RDW map to their override types', () => {
        for (const [value, type, why] of [
            ['AL', 'annual_leave', 'AL → annual_leave'], ['SICK', 'sick', 'SICK → sick'], ['SPARE', 'spare_shift', 'SPARE → spare_shift'],
            ['RD', 'correction', 'RD → correction'], ['OFF', 'correction', 'OFF → correction'],
            ['RDW|14:30-22:00', 'rdw', 'pipe-encoded RDW → rdw'], ['RDW', 'rdw', 'bare RDW → rdw'],
        ]) assert.equal(shiftValueToOverrideType(value, MON), type, why);
    });

    test('plain time → shift on a weekday, rdw on a Sunday (Sundays uncontracted)', () => {
        assert.equal(shiftValueToOverrideType('06:30-14:30', MON), 'shift');
        assert.equal(shiftValueToOverrideType('06:30-14:30', SUN), 'rdw');
    });
});

describe('shiftValueToOverrideType — training (OTHER_DAYS.md)', () => {
    test('every training grammar form → training', () => {
        for (const v of ['TRG', 'IND', 'ASSESS', 'MEET', 'TRG RDW', 'IND RDW', 'ASSESS RDW', 'MEET RDW',
                         'TRG 08:00-16:00', 'TRG RDW 08:00-16:00']) {
            assert.equal(shiftValueToOverrideType(v, MON), 'other', v);
        }
    });

    test('Sunday training → correction (layer 4 of the Sunday block — never written as training)', () => {
        for (const v of ['TRG', 'TRG RDW', 'IND', 'ASSESS']) {
            assert.equal(shiftValueToOverrideType(v, SUN), 'correction', v);
        }
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// saveRosterWrites — stale-claim retry parity (v15.70; the v15.48/v15.69
// review fix — roster-import saves now self-heal a stale admin/manager claim,
// like every other Admin write path).
// ─────────────────────────────────────────────────────────────────────────────

describe('saveRosterWrites — stale-claim retry parity', () => {
    beforeEach(() => { _idTokenRefreshes = 0; _refreshShouldFail = false; _batchOps.length = 0; _commitBehavior = () => {}; });

    const one = [{ memberName: 'G. Miller', date: MON, value: '06:30-14:30', baseShift: 'RD' }];

    // @guards import-write-source
    test('happy path — one batch, one commit, no token refresh, roster_import payload', async () => {
        await saveRosterWrites(one, 'G. Miller');
        assert.equal(_batchOps.length, 1);
        const sets = _batchOps[0].filter(o => o.op === 'set');
        assert.equal(sets.length, 1);
        assert.equal(sets[0].data.source, 'roster_import');
        assert.equal(sets[0].data.type, 'shift');       // weekday plain time → shift
        assert.equal(sets[0].data.value, '06:30-14:30');
        assert.equal(sets[0].data.changedBy, 'G. Miller');
        assert.equal(_idTokenRefreshes, 0);
    });

    test('returns how many rows it REFUSED, so the receipt counts only what was written (v24.38)', async () => {
        const refused = await saveRosterWrites([...one, { memberName: 'G. Miller', date: MON, value: '06:00-06:00', baseShift: 'RD' }], 'G. Miller');
        assert.equal(refused, 1);
        assert.equal(_batchOps[0].filter(o => o.op === 'set').length, 1, 'and only the real shift was set');
        assert.equal(await saveRosterWrites(one, 'G. Miller'), 0);
    });

    test('an import over a January leave day MOVED to last year\'s allowance keeps the year (v25.18)', async () => {
        // A write is delete-then-set: without the carry-forward a re-import over a moved day would
        // quietly put it back on its own year, the trap the owner was told this release would avoid.
        const JAN = '2027-01-05';
        const movedLeave = { type: 'annual_leave', replacedType: null, leaveYear: 2026 };
        await saveRosterWrites([{ memberName: 'G. Miller', date: JAN, value: 'AL', baseShift: '15:15-23:55',
            replaceId: 'manual-1', replacedFrom: movedLeave }], 'G. Miller');
        const set = _batchOps[0].find(o => o.op === 'set');
        assert.equal(set?.data.type, 'annual_leave');
        assert.equal(set?.data.leaveYear, 2026);
        // …and an import that makes the day a SHIFT drops it: the day is no longer leave.
        _batchOps.length = 0;
        await saveRosterWrites([{ memberName: 'G. Miller', date: JAN, value: '15:15-23:55', baseShift: '15:15-23:55',
            replaceId: 'manual-1', replacedFrom: movedLeave }], 'G. Miller');
        assert.ok(!('leaveYear' in _batchOps[0].find(o => o.op === 'set').data));
    });

    test('the review row hands the save the replaced record\'s year — one builder for every site', () => {
        assert.deepEqual(replacedFromState({ manualId: 'm1', manualType: 'annual_leave', manualReplacedType: null, manualLeaveYear: 2026 }),
            { type: 'annual_leave', replacedType: null, leaveYear: 2026 });
        assert.deepEqual(replacedFromState({ manualId: 'm1', manualType: 'shift', manualReplacedType: 'sick', manualLeaveYear: null }),
            { type: 'shift', replacedType: 'sick' }, 'no year: the key is absent, as the builders expect');
        assert.equal(replacedFromState({ manualId: null, manualType: 'shift' }), null);
        // No save site may build the object by hand again — that is how a field reaches four of five.
        // Both files: the save sites moved to roster-review-states.js with collectRosterWrites (7 Nov 2026).
        for (const f of ['./operations-roster-upload.js', './roster-review-states.js']) {
            const src = readFileSync(new URL(f, REPO_ROOT_URL), 'utf8');
            assert.doesNotMatch(src, /replacedFrom:\s*(state|s)\.manualId\s*\?/, f);
        }
    });

    test('weekday RDW import (RDW-encoded value from computeCellStates) saves type rdw, not shift', async () => {
        // Regression: a weekday rest-day-worked import used to save the BARE time → type 'shift'
        // (RDW overtime dropped from the calendar badge + paycalc RDW pre-fill). computeCellStates
        // now hands saveRosterWrites the RDW-encoded value; the save must write {type:'rdw'}
        // with the plain time (the RDW| encoding stripped).
        await saveRosterWrites(
            [{ memberName: 'G. Miller', date: MON, value: 'RDW|14:30-22:00', baseShift: 'RD' }], 'G. Miller');
        const sets = _batchOps[0].filter(o => o.op === 'set');
        assert.equal(sets.length, 1);
        assert.equal(sets[0].data.type, 'rdw');
        assert.equal(sets[0].data.value, '14:30-22:00');
    });

    test('the older manual copies of a day are deleted with it — and not for a refused row (Oct 2026)', async () => {
        await saveRosterWrites([
            { memberName: 'G. Miller', date: MON, value: '06:30-14:30', baseShift: 'RD', replaceId: 'win', alsoDelete: ['dup1', 'dup2'] },
            { memberName: 'G. Miller', date: SUN, value: '06:00-06:00', baseShift: 'RD', replaceId: 'w2', alsoDelete: ['dup3'] },
        ], 'G. Miller');
        assert.equal(_batchOps[0].filter(o => o.op === 'delete').length, 3, 'the winner and its two copies; the refused row touches nothing');
    });

    test('an OFF day over a worked base saves as a rest-day correction whose value is RD (test audit, Nov 2026)', async () => {
        // Bilingual and CES rosters print OFF. It maps to a `correction`, and the rules allow a
        // correction ONLY with the value 'RD' — so without the normalisation the whole batch is refused.
        await saveRosterWrites([{ memberName: 'G. Miller', date: MON, value: 'OFF', baseShift: '06:30-14:30' }], 'G. Miller');
        const sets = _batchOps[0].filter(o => o.op === 'set');
        assert.equal(sets.length, 1);
        assert.equal(sets[0].data.type, 'correction');
        assert.equal(sets[0].data.value, 'RD', 'a correction carrying OFF is refused by the rules — the whole batch with it');
    });

    test('the deletes name the RIGHT documents — the record replaced, and its copies, by id', async () => {
        // Both delete sites: the stale import removed with nothing written (REMOVE_IMPORT, "Rest day —
        // leave it"), and the record a new value replaces.
        await saveRosterWrites([
            { memberName: 'G. Miller', date: MON, value: null, baseShift: 'RD', replaceId: 'stale-import', deleteOnly: true, alsoDelete: ['dupA'] },
            { memberName: 'G. Miller', date: SUN, value: '06:30-14:30', baseShift: 'RD', replaceId: 'old-record', alsoDelete: [] },
        ], 'G. Miller');
        const deleted = _batchOps[0].filter(o => o.op === 'delete').map(o => o.id);
        assert.deepEqual(deleted, ['stale-import', 'dupA', 'old-record']);
        const sets = _batchOps[0].filter(o => o.op === 'set');
        assert.equal(sets.length, 1, 'the delete-only row writes nothing');
        assert.match(sets[0].id, /^\(new-/, 'the new value lands on a new document, not on the one deleted');
    });

    test('a chunk is built by OPERATIONS, so the copies cannot push a batch past 500', async () => {
        const many = Array.from({ length: 200 }, () =>
            ({ memberName: 'G. Miller', date: MON, value: '06:30-14:30', baseShift: 'RD', replaceId: 'w', alsoDelete: ['a', 'b'] }));
        await saveRosterWrites(many, 'G. Miller');
        assert.ok(_batchOps.length > 1, 'split');
        for (const ops of _batchOps) assert.ok(ops.length <= 450, `a batch of ${ops.length} operations`);
        assert.equal(_batchOps.flat().filter(o => o.op === 'set').length, 200, 'every row still written');
    });

    test('a replaced doc\'s type survives into replacedType — swap evidence is not destroyed (v21.56)', async () => {
        // The import deletes the doc it replaces like every other write path, and it was the one
        // path not stamping what it destroyed: a re-import resolving a DIFF/CONFLICT over a
        // swapped-in day (a `shift` on a base rest day) erased the only evidence the member was
        // contracted to work it, and leave booked there afterwards went free.
        await saveRosterWrites(
            [{ memberName: 'G. Miller', date: MON, value: '06:30-14:30', baseShift: 'RD',
               replaceId: 'old1', replacedFrom: { type: 'rdw', replacedType: null } }], 'G. Miller');
        const sets = _batchOps[0].filter(o => o.op === 'set');
        assert.equal(sets[0].data.replacedType, 'rdw');
        assert.equal(_batchOps[0].filter(o => o.op === 'delete').length, 1);
    });

    test('a rest day answered "swapped" (v24.42) is recorded as covering a swapped-in working day', async () => {
        // Without replacedType the absence is HIDDEN on a rest-day base (isOverrideDisplaySuppressed)
        // and the leave is charged nothing — the swap answer would be written and then ignored.
        await saveRosterWrites(
            [{ memberName: 'G. Miller', date: MON, value: 'SICK', baseShift: 'RD', replaceId: null, replacedFrom: null, swapped: true },
             { memberName: 'G. Miller', date: MON, value: 'AL',   baseShift: 'RD', replaceId: null, replacedFrom: null, swapped: true }], 'G. Miller');
        const sets = _batchOps[0].filter(o => o.op === 'set');
        assert.deepEqual(sets.map(o => [o.data.type, o.data.replacedType]), [['sick', 'shift'], ['annual_leave', 'shift']]);
    });

    test('replacing nothing writes NO replacedType key — the rules refuse a null', async () => {
        await saveRosterWrites(
            [{ memberName: 'G. Miller', date: MON, value: '06:30-14:30', baseShift: 'RD',
               replaceId: null, replacedFrom: null }], 'G. Miller');
        const sets = _batchOps[0].filter(o => o.op === 'set');
        assert.ok(!('replacedType' in sets[0].data));
    });

    test('permission-denied once → force token refresh → batch REBUILT → success', async () => {
        let n = 0;
        _commitBehavior = () => { if (n++ === 0) throw _denied(); };   // first commit denied, second ok
        await saveRosterWrites(one, 'G. Miller');                  // must NOT throw
        assert.equal(_idTokenRefreshes, 1, 'forced exactly one token refresh');
        assert.equal(_batchOps.length, 2, 'a fresh batch was built for the retry (not reused)');
    });

    test('persistent permission-denied → rejects after one retry (feedback stays error)', async () => {
        _commitBehavior = () => { throw _denied(); };
        await assert.rejects(saveRosterWrites(one, 'G. Miller'), /permission/i);
        assert.equal(_idTokenRefreshes, 1, 'refreshed once');
        assert.equal(_batchOps.length, 2, 'tried the original + one retry, then gave up');
    });

    test('token refresh itself FAILS → original permission-denied preserved, no retry', async () => {
        // Offline/flaky getIdToken(true): the caller must still see a permission-denied (an
        // authorisation problem), NOT the refresh's network error — and there is no second attempt.
        _refreshShouldFail = true;
        _commitBehavior = () => { throw _denied(); };
        await assert.rejects(saveRosterWrites(one, 'G. Miller'), /permission/i);
        assert.equal(_idTokenRefreshes, 0, 'refresh failed → not counted as a successful refresh');
        assert.equal(_batchOps.length, 1, 'no retry attempted after a failed refresh');
    });

    test('a non-auth error is NOT retried', async () => {
        _commitBehavior = () => { throw new Error('network down'); };
        await assert.rejects(saveRosterWrites(one, 'G. Miller'), /network/);
        assert.equal(_idTokenRefreshes, 0);
        assert.equal(_batchOps.length, 1);
    });

    test('deleteOnly (REMOVE_IMPORT) writes a delete and no set', async () => {
        await saveRosterWrites(
            [{ memberName: 'G. Miller', date: MON, value: 'RD', baseShift: '06:00-14:00', replaceId: 'stale1', deleteOnly: true }],
            'G. Miller');
        assert.equal(_batchOps[0].filter(o => o.op === 'set').length, 0);
        assert.equal(_batchOps[0].filter(o => o.op === 'delete').length, 1);
    });

    test('replaceId on a normal write emits a delete + a set (replace in place)', async () => {
        await saveRosterWrites(
            [{ memberName: 'G. Miller', date: MON, value: '06:30-14:30', baseShift: 'RD', replaceId: 'old1' }],
            'G. Miller');
        assert.equal(_batchOps[0].filter(o => o.op === 'delete').length, 1);
        assert.equal(_batchOps[0].filter(o => o.op === 'set').length, 1);
    });
});

// ── The Save is checked against what the review LOADED (v25.92) ─────────────────────────────────
//
// Between the read and the Save a manager can change one of the same days. A record the import ADDS
// cannot hide theirs (a manual record outranks an import); a record it DELETES can destroy their newer
// version. So a part that deletes is one transaction that re-reads what it deletes (roster-import-save.js).

const { IMPORT_CHANGED_CODE, refusalLine, UNSENT_SAVES_DETAIL } = await import('../roster-import-save.js');

describe('the import\'s Save is checked against what the review loaded (v25.92)', () => {
    beforeEach(() => {
        _batchOps.length = 0; _txAttempts.length = 0; _txReads.length = 0; _serverDocs.clear();
        _txRerunOnce = false; _commitBehavior = () => {}; _idTokenRefreshes = 0; _refreshShouldFail = false;
        _ownWritesSent = () => Promise.resolve(true); _ownWritesAsked = 0; _ownWritesFor.length = 0;
    });
    const TUE = '2026-06-16';
    /** A record as the review loaded it — and, unless a test says otherwise, as the server still holds it. */
    const rec = (/** @type {string} */ id, /** @type {any} */ extra = {}) => ({ id, memberName: 'G. Miller', date: MON, type: 'shift',
        value: '23:00-06:00', note: '', source: 'manual', changedBy: 'S. Siexample', createdAt: 1_700_000_000_000, ...extra });
    const shownOf = (/** @type {any[]} */ ...rows) => new Map(rows.map(r => [r.id, r]));
    const useNew = (/** @type {string} */ replaceId, /** @type {any} */ extra = {}) =>
        ({ memberName: 'G. Miller', date: MON, value: '13:00-21:00', baseShift: 'RD', replaceId, alsoDelete: [], ...extra });

    test('a part that only ADDS is a plain batch, as before — no transaction, so it is still held offline', async () => {
        await saveRosterWrites([{ memberName: 'G. Miller', date: MON, value: '06:30-14:30', baseShift: 'RD' }], 'G. Miller');
        assert.equal(_txAttempts.length, 0, 'no transaction for a part that deletes nothing');
        assert.equal(_batchOps.length, 1);
    });

    test('a part that deletes is ONE transaction that reads every record it deletes, and writes when each is unchanged', async () => {
        const m1 = rec('m1'), dup = rec('dupA', { value: '22:00-06:00' });
        _serverDocs.set('m1', m1).set('dupA', dup);
        await saveRosterWrites([useNew('m1', { alsoDelete: ['dupA'] })], 'G. Miller', shownOf(m1, dup));
        assert.deepEqual(_txReads.sort(), ['dupA', 'm1']);
        assert.equal(_txAttempts.length, 1);
        assert.deepEqual(_batchOps[0].filter(o => o.op === 'delete').map(o => o.id), ['m1', 'dupA']);
        assert.equal(_batchOps[0].filter(o => o.op === 'set').length, 1);
    });

    test('a record a colleague REWROTE after the read refuses the part — nothing written, the day named', async () => {
        const m1 = rec('m1');
        _serverDocs.set('m1', { ...m1, value: '14:00-22:00', changedBy: 'B. Khan', createdAt: 1_700_000_500_000 });
        const err = await saveRosterWrites([useNew('m1'), useNew(null, { date: TUE })], 'G. Miller', shownOf(m1)).catch(e => e);
        assert.equal(err?.code, IMPORT_CHANGED_CODE);
        assert.deepEqual(err.days, [{ memberName: 'G. Miller', date: MON }], 'only the changed day is named');
        assert.equal(err.savedEarlier, false);
        assert.equal(err.partialCommit, undefined, 'a refusal is not an unknown outcome');
        assert.equal(_batchOps.length, 0, 'nothing in the part was written — not even the other day');
    });

    test('a colleague who saved the SAME values still made a different record — refused', async () => {
        const m1 = rec('m1');
        _serverDocs.set('m1', { ...m1, createdAt: 1_700_000_900_000 });   // re-saved: same day, same value, a new revision
        const err = await saveRosterWrites([useNew('m1')], 'G. Miller', shownOf(m1)).catch(e => e);
        assert.equal(err?.code, IMPORT_CHANGED_CODE);
    });

    test('a record already GONE is no difference — deleting what is not there harms nobody', async () => {
        await saveRosterWrites([useNew('m1')], 'G. Miller', shownOf(rec('m1')));
        assert.deepEqual(_batchOps[0].map(o => o.op), ['delete', 'set']);
    });

    test('a record the review never LOADED is refused, never deleted on trust', async () => {
        _serverDocs.set('m1', rec('m1'));
        const err = await saveRosterWrites([useNew('m1')], 'G. Miller', new Map()).catch(e => e);
        assert.equal(err?.code, IMPORT_CHANGED_CODE);
        assert.equal(_batchOps.length, 0);
    });

    test('new ids are minted ONCE: a re-run of the transaction writes the same documents, never a second copy', async () => {
        const m1 = rec('m1');
        _serverDocs.set('m1', m1);
        _txRerunOnce = true;
        await saveRosterWrites([useNew('m1'), useNew(null, { date: TUE })], 'G. Miller', shownOf(m1));
        assert.equal(_txAttempts.length, 2, 'Firestore ran the function twice');
        const ids = _txAttempts.map(ops => ops.filter(o => o.op === 'set').map(o => o.id));
        assert.deepEqual(ids[0], ids[1], 'the second attempt wrote the very documents the first would have');
        assert.equal(new Set(ids[1]).size, 2);
    });

    test('a later part refused after an earlier one landed says so — savedEarlier — and names only its own days', async () => {
        // 300 rows of two operations: 225 to a part (chunkByWrites' 450), so two parts.
        const rows = Array.from({ length: 300 }, (_, i) => useNew(`w${i}`, { date: `2026-07-${String(1 + (i % 28)).padStart(2, '0')}` }));
        const shown = new Map(rows.map(r => [r.replaceId, rec(r.replaceId, { date: r.date })]));
        for (const [id, r] of shown) _serverDocs.set(id, r);
        _serverDocs.set('w280', { ...shown.get('w280'), value: 'AL', type: 'annual_leave' });
        const err = await saveRosterWrites(rows, 'G. Miller', shown).catch(e => e);
        assert.equal(err?.code, IMPORT_CHANGED_CODE);
        assert.equal(err.savedEarlier, true);
        assert.deepEqual(err.days, [{ memberName: 'G. Miller', date: shown.get('w280').date }]);
        assert.equal(_batchOps.length, 1, 'the first part landed; the refused one wrote nothing');
        assert.equal(err.partialCommit, undefined, 'what landed is KNOWN: said by savedEarlier, never as an unknown outcome');
    });

    test('several changed records are named once a day, in date order', async () => {
        const m1 = rec('m1'), dupA = rec('dupA', { value: '22:00-06:00' }), m2 = rec('m2', { date: TUE });
        for (const r of [m1, dupA, m2]) _serverDocs.set(r.id, { ...r, createdAt: 1_700_000_777_000 });
        const err = await saveRosterWrites([useNew('m2', { date: TUE }), useNew('m1', { alsoDelete: ['dupA'] })],
            'G. Miller', shownOf(m1, dupA, m2)).catch(e => e);
        assert.deepEqual(err?.days, [{ memberName: 'G. Miller', date: MON }, { memberName: 'G. Miller', date: TUE }]);
    });

    test('a deleting part that never reaches the server is an UNKNOWN outcome — marked partialCommit even first', async () => {
        _serverDocs.set('m1', rec('m1'));
        _commitBehavior = () => { throw Object.assign(new Error('offline'), { code: 'unavailable' }); };
        const err = await saveRosterWrites([useNew('m1')], 'G. Miller', shownOf(rec('m1'))).catch(e => e);
        assert.equal(err?.partialCommit, true, 'its commit may have landed with the answer lost');
        // …whereas a part that only adds is a batch the device keeps sending: its first failure is not one.
        _commitBehavior = () => { throw Object.assign(new Error('offline'), { code: 'unavailable' }); };
        const err2 = await saveRosterWrites([useNew(null)], 'G. Miller').catch(e => e);
        assert.equal(err2?.partialCommit, undefined);
    });

    test('a zero-length shift is refused unwritten, and its console line names nobody — the device may be shared', async () => {
        /** @type {string[]} */ const warned = [];
        const w = console.warn; console.warn = (/** @type {any[]} */ ...a) => { warned.push(a.join(' ')); };
        let refused;
        try {
            refused = await saveRosterWrites([{ memberName: 'A. Person', date: MON, value: '08:00-08:00', baseShift: 'RD' }], 'Q. Example');
        } finally { console.warn = w; }
        assert.equal(refused, 1);
        assert.ok(warned.some(l => l.includes('zero-length')), 'premise: the refusal was logged');
        assert.deepEqual(warned.filter(l => l.includes('A. Person')), [], 'a member\'s name went to the console');
    });

    test('a deadline that ran out is the same unknown outcome — and an answer from the server is not one', async () => {
        _serverDocs.set('m1', rec('m1'));
        _commitBehavior = () => { throw Object.assign(new Error('slow'), { code: 'deadline-exceeded' }); };
        const late = await saveRosterWrites([useNew('m1')], 'G. Miller', shownOf(rec('m1'))).catch(e => e);
        assert.equal(late?.partialCommit, true, 'a transaction whose deadline passed may have committed all the same');
        // The control: the server ANSWERED, refusing it, so nothing of this first part can have landed.
        _commitBehavior = () => { throw Object.assign(new Error('refused'), { code: 'invalid-argument' }); };
        const refused = await saveRosterWrites([useNew('m1')], 'G. Miller', shownOf(rec('m1'))).catch(e => e);
        assert.equal(refused?.code, 'invalid-argument');
        assert.equal(refused.partialCommit, undefined);
    });

    // THE QUEUED-SAVE RACE (v25.95): a transaction reads the SERVER, so a Change a Shift this device saved offline is not
    // there yet — its record would be deleted as already gone, and the queued save would then land
    // and stand over the import's. A deleting part waits for the device's own queue first.
    test('a deleting part waits for this device\'s own unsent saves before its transaction starts', async () => {
        _serverDocs.set('m1', rec('m1'));
        /** @type {(sent: boolean) => void} */ let drained = () => {};
        _ownWritesSent = () => new Promise(r => { drained = r; });
        const saving = saveRosterWrites([useNew('m1')], 'G. Miller', shownOf(rec('m1')));
        await new Promise(r => setTimeout(r, 0));
        assert.equal(_txAttempts.length, 0, 'the transaction read the server before this device\'s own saves had reached it');
        drained(true);
        await saving;
        assert.equal(_txAttempts.length, 1);
        assert.equal(_ownWritesAsked, 1);
    });

    test('the wait is told every record the part deletes AND writes — the fallback asks exactly those', async () => {
        _serverDocs.set('m1', rec('m1'));
        await saveRosterWrites([useNew('m1')], 'G. Miller', shownOf(rec('m1')));
        const committed = _txAttempts.at(-1) ?? [];
        const touched = [...new Set(committed.map((/** @type {any} */ o) => o.id))].sort();
        assert.ok(committed.some((/** @type {any} */ o) => o.op === 'set'), 'the fixture must write as well as delete, or this proves half of it');
        assert.deepEqual([...(_ownWritesFor[0] ?? [])].sort(), touched);
    });

    test('…and when they have not reached the server in time, nothing is sent and the review stays open', async () => {
        _serverDocs.set('m1', rec('m1'));
        _ownWritesSent = () => Promise.resolve(false);
        const err = await saveRosterWrites([useNew('m1')], 'G. Miller', shownOf(rec('m1'))).catch(e => e);
        assert.equal(err?.code, 'unavailable');
        assert.equal(err.partialCommit, undefined, 'no transaction started, so nothing can have landed: the review must not close as "may be saved"');
        assert.equal(err.message, UNSENT_SAVES_DETAIL, 'the admin reads this after "Couldn’t save — "');
        assert.equal(_txAttempts.length, 0);
        assert.equal(_batchOps.length, 0);
    });

    test('a part that only ADDS does not wait — its batch joins the queue behind them', async () => {
        _ownWritesSent = () => Promise.resolve(false);
        await saveRosterWrites([useNew(null)], 'G. Miller');
        assert.equal(_ownWritesAsked, 0);
        assert.equal(_batchOps.length, 1);
    });

    test('a LATER deleting part that gives up after an earlier part landed is still "part of it may be saved"', async () => {
        // 230 rows that only add, then 5 that delete: the first part (225 rows) is a batch that lands.
        const adds = Array.from({ length: 230 }, (_, i) => useNew(null, { date: `2026-07-${String(1 + (i % 28)).padStart(2, '0')}` }));
        const dels = Array.from({ length: 5 }, (_, i) => useNew(`d${i}`));
        const shown = new Map(dels.map(r => [r.replaceId, rec(r.replaceId)]));
        _ownWritesSent = () => Promise.resolve(false);
        const err = await saveRosterWrites([...adds, ...dels], 'G. Miller', shown).catch(e => e);
        assert.equal(err?.code, 'unavailable');
        assert.equal(err.partialCommit, true);
        assert.equal(_batchOps.length, 1);
    });

    test('the refusal names the days, in the app\'s date style, and says what to do next', () => {
        const one = [{ memberName: 'G. Miller', date: '2026-08-04' }];
        assert.equal(refusalLine(one, { redrawn: true }),
            'Nothing was saved: G. Miller on Tue 4 Aug changed after the roster was read. The review now shows that day as it is — check, then save again.');
        assert.equal(refusalLine(one),
            'Nothing was saved: G. Miller on Tue 4 Aug changed after the roster was read. Read the roster again to see the latest, then save again.');
        const two = [...one, { memberName: 'S. Siexample', date: '2026-08-05' }];
        assert.match(refusalLine(two, { savedEarlier: true, redrawn: true }),
            /^Part of the roster was saved, but not the rest: G\. Miller on Tue 4 Aug and S\. Siexample on Wed 5 Aug changed .* those days as they are/);
        const six = Array.from({ length: 6 }, (_, i) => ({ memberName: 'G. Miller', date: `2026-08-0${i + 2}` }));
        assert.match(refusalLine(six), /Sun 2 Aug, G\. Miller on Mon 3 Aug, G\. Miller on Tue 4 Aug, G\. Miller on Wed 5 Aug and 2 more changed/);
        // ONE OVER THE FOUR NAMED, AND EXACTLY FOUR (test audit, 22 Dec 2026): a fifth day counted from "2 more" was
        // dropped without a word — four named, as if they were all of them.
        assert.match(refusalLine(six.slice(0, 5)), /: G\. Miller on Sun 2 Aug, G\. Miller on Mon 3 Aug, G\. Miller on Tue 4 Aug, G\. Miller on Wed 5 Aug and 1 more changed/);
        assert.match(refusalLine(six.slice(0, 4)), /: G\. Miller on Sun 2 Aug, G\. Miller on Mon 3 Aug, G\. Miller on Tue 4 Aug and G\. Miller on Wed 5 Aug changed/);
    });
});

// ── THE ROSTER'S LEAVE ON A REST DAY COUNTS, AND THE LATER UPLOAD WINS (owner, 30 Nov 2026) ─────────
// Through the REAL review and the REAL save: what the PDF says, what the review collects, and the payload
// written. An invented member on the fixed Mon–Fri line, put on the roster for the test and taken off again.
describe('leave on a rest day, and an earlier upload under it, through the review to the payload', () => {
    const who = { name: 'F. Fixture', role: 'CEA', rosterType: 'fixed', currentWeek: 1 };
    const SAT = '2026-06-20', FRI = '2026-06-19';   // a rest Saturday and a working Friday on this line
    /** Review `shifts` over `existing`, collect, save; the sets written. */
    const through = async (/** @type {Record<string, string>} */ shifts, /** @type {any[]} */ existing = [], /** @type {(m: Map<string, any>) => void} */ choose = () => {}) => {
        const states = computeCellStates({ parsed: [{ memberName: who.name, shifts }], dates: Object.keys(shifts) }, existing);
        choose(states);
        await saveRosterWrites(collectRosterWrites(states), 'A. Admin', new Map(existing.map(o => [o.id, o])));
        return { states, ops: _batchOps.flat() };
    };
    beforeEach(() => {
        _batchOps.length = 0; _txAttempts.length = 0; _txReads.length = 0; _serverDocs.clear();
        _txRerunOnce = false; _commitBehavior = () => {}; _idTokenRefreshes = 0; _refreshShouldFail = false;
        _ownWritesSent = () => Promise.resolve(true); _ownWritesAsked = 0; _ownWritesFor.length = 0;
        teamMembers.push(/** @type {any} */ (who));
    });
    afterEach(() => { teamMembers.splice(teamMembers.indexOf(/** @type {any} */ (who)), 1); });

    test('the premise: a rest Saturday and a working Friday', () => {
        assert.equal(getBaseShift(who, new Date(SAT + 'T12:00:00')), 'RD');
        assert.ok(!['RD', 'OFF'].includes(getBaseShift(who, new Date(FRI + 'T12:00:00'))));
    });

    test('AL the PDF shows on a base rest day is written as leave that COUNTS — unasked', async () => {
        const { states, ops } = await through({ [SAT]: 'AL' });
        assert.deepEqual([states.get(`${who.name}|${SAT}`).state, states.get(`${who.name}|${SAT}`).chosen], ['DIFF', true]);
        const sets = ops.filter(o => o.op === 'set');
        assert.deepEqual(sets.map(o => [o.data.date, o.data.type, o.data.value, o.data.replacedType, o.data.source]),
            [[SAT, 'annual_leave', 'AL', 'shift', 'roster_import']], '`shift` under the leave is what makes it cost a day');
    });

    test('a LATER upload showing that day as a rest day removes the import\'s leave, and writes nothing', async () => {
        const imported = { id: 'imp-al', memberName: who.name, date: SAT, type: 'annual_leave', value: 'AL', replacedType: 'shift', source: 'roster_import' };
        const { states, ops } = await through({ [SAT]: 'RD' }, [imported]);
        assert.deepEqual([states.get(`${who.name}|${SAT}`).state, states.get(`${who.name}|${SAT}`).chosen], ['REMOVE_IMPORT', true]);
        assert.deepEqual(ops.map(o => o.op), ['delete'], 'the leave is cancelled; no rest-day record is written over a base rest day');
    });

    test('AL over an EARLIER UPLOAD\'s rest day on a base WORKING day counts: the earlier record is no evidence', async () => {
        const earlier = { id: 'imp-rd', memberName: who.name, date: FRI, type: 'correction', value: 'RD', source: 'roster_import' };
        const { states, ops } = await through({ [FRI]: 'AL' }, [earlier]);
        assert.equal(states.get(`${who.name}|${FRI}`).state, 'DIFF');
        const set = ops.find(o => o.op === 'set');
        assert.equal(set?.data.replacedType, 'shift', 'carried, `correction` made the leave free');
        assert.ok(ops.some(o => o.op === 'delete'), 'the earlier upload\'s record is replaced');
    });

    test('AL over an earlier upload\'s RDW on a base rest day counts too', async () => {
        const earlier = { id: 'imp-rdw', memberName: who.name, date: SAT, type: 'rdw', value: '06:00-14:00', source: 'roster_import' };
        const { ops } = await through({ [SAT]: 'AL' }, [earlier]);
        assert.equal(ops.find(o => o.op === 'set')?.data.replacedType, 'shift');
    });

    test('CONTROL: over a HAND-MADE rest day, "Use new roster" carries what the hand recorded, as leave over it always has', async () => {
        const manual = { id: 'man-rd', memberName: who.name, date: FRI, type: 'correction', value: 'RD', source: 'manual' };
        const { ops } = await through({ [FRI]: 'AL' }, [manual], st => { st.get(`${who.name}|${FRI}`).chosen = 'pdf'; });
        assert.equal(ops.find(o => o.op === 'set')?.data.replacedType, 'correction', 'hand-made evidence is not superseded');
    });

    test('CONTROL: over a HAND-MADE Rest Day Working on a base rest day, "Use new roster" leaves the leave free, as leave over RDW is', async () => {
        // Owner, 10 Nov 2026 ("Free, like plain RDW"), and rule 5 of 30 Nov 2026: hand-made evidence stands.
        const manual = { id: 'man-rdw', memberName: who.name, date: SAT, type: 'rdw', value: '06:00-14:00', source: 'manual' };
        const { states, ops } = await through({ [SAT]: 'AL' }, [manual], st => { st.get(`${who.name}|${SAT}`).chosen = 'pdf'; });
        assert.equal(states.get(`${who.name}|${SAT}`).state, 'CONFLICT', 'a hand-made record is reviewed, never overwritten by default');
        assert.equal(ops.find(o => o.op === 'set')?.data.replacedType, 'rdw');
    });

    test('…but a hand-made ABSENCE says nothing about the contract, so the roster\'s leave over it on a rest day counts', async () => {
        const manual = { id: 'man-sick', memberName: who.name, date: SAT, type: 'sick', value: 'SICK', source: 'manual' };
        const { ops } = await through({ [SAT]: 'AL' }, [manual], st => { st.get(`${who.name}|${SAT}`).chosen = 'pdf'; });
        assert.equal(ops.find(o => o.op === 'set')?.data.replacedType, 'shift');
    });

    test('leaveYear is carried from an earlier upload\'s leave as before — only its evidence is dropped', async () => {
        const JAN = '2027-01-05';   // a Tuesday on this line
        const earlier = { id: 'imp-jan', memberName: who.name, date: JAN, type: 'annual_leave', value: 'AL', replacedType: 'correction', leaveYear: 2026, source: 'roster_import' };
        await saveRosterWrites([{ memberName: who.name, date: JAN, value: 'AL', baseShift: '06:00-14:00', replaceId: 'imp-jan',
            replacedFrom: { type: 'annual_leave', replacedType: 'correction', leaveYear: 2026, source: 'roster_import' } }], 'A. Admin', new Map([['imp-jan', earlier]]));
        const set = _batchOps.flat().find(o => o.op === 'set');
        assert.deepEqual([set?.data.leaveYear, set?.data.replacedType], [2026, 'shift']);
    });
});

// ── Roster Upload conflict-read FAIL-CLOSED (regression for the v16.24 Tier-1 bug) ──
// The existing-overrides read gates the review classification. If it fails, the upload must
// NOT proceed as "no existing overrides" — that let the review mark rows safe while blind to
// manual AL/absence/shift changes, so Save could silently overwrite/duplicate them. The fix:
// fetchOverridesForWeek THROWS a tagged `conflictReadFailed` error (never returns []) so the
// parse handler stops, hides the review, clears _cellStates, and shows the fail-closed message.
describe('fetchOverridesForWeek — fail-closed conflict read (v16.25 regression)', () => {
    beforeEach(() => { _getDocsImpl = async () => ({ docs: [] }); });

    test('a getDocs rejection throws a tagged conflictReadFailed error — NOT []', async () => {
        _getDocsImpl = async () => { throw new Error('unavailable'); };
        await assert.rejects(
            () => fetchOverridesForWeek(['2026-06-15', '2026-06-16']),
            (/** @type {any} */ err) => {
                // The tag is what routes the parse handler to fail-closed (hide review, clear
                // _cellStates, show "Couldn't check the changes already saved"). Without it the
                // handler would treat the failure as a generic error, and a [] return would have
                // let the review apply blind — the exact Tier-1 bug.
                assert.equal(err.conflictReadFailed, true);
                assert.equal(err.message, 'CONFLICT_READ_FAILED');
                return true;
            });
    });

    test('an answer served from the OFFLINE CACHE fails closed too (Oct 2026 review)', async () => {
        // persistentLocalCache: offline, getDocs RESOLVES from the device — often empty for this
        // week. Accepting it hid every prior import and manual change from the review.
        _getDocsImpl = async () => ({ docs: [], metadata: { fromCache: true } });
        await assert.rejects(() => fetchOverridesForWeek(['2026-06-15']),
            (/** @type {any} */ err) => err.conflictReadFailed === true);
    });

    test('a permission-denied rejection also fails closed (does not swallow to [])', async () => {
        _getDocsImpl = async () => { throw _denied(); };
        await assert.rejects(
            () => fetchOverridesForWeek(['2026-06-15']),
            (/** @type {any} */ err) => err.conflictReadFailed === true);
    });

    test('happy path returns the mapped overrides (id + data spread), never throws', async () => {
        _getDocsImpl = async () => ({
            docs: [
                { id: 'o1', data: () => ({ memberName: 'G. Miller', date: '2026-06-15', value: 'AL', source: 'manual' }) },
                { id: 'o2', data: () => ({ memberName: 'S. Boyexample',  date: '2026-06-16', value: 'SICK', source: 'manual' }) },
            ],
        });
        const rows = await fetchOverridesForWeek(['2026-06-15', '2026-06-16']);
        assert.equal(rows.length, 2);
        assert.deepEqual(rows[0], { id: 'o1', memberName: 'G. Miller', date: '2026-06-15', value: 'AL', source: 'manual' });
        assert.equal(rows[1].id, 'o2');
    });

    // The import's Save compares every record it deletes with this read (v25.92). Read with no stamp, a
    // record this device saved but had not yet sent could never match the server's copy once it landed,
    // so the Save refused the device's own record as a colleague's change (override-compare.js, v25.96).
    test('a record this device saved but has not sent yet comes back as its own copy (v25.96)', async () => {
        const written = new Date('2026-06-01T09:30:00Z');
        const fields = { memberName: 'G. Miller', date: '2026-06-15', value: 'AL', source: 'manual', createdAt: null };
        _getDocsImpl = async () => ({ docs: [{ id: 'o1', metadata: { hasPendingWrites: true },
            data: (/** @type {any} */ o) => (o?.serverTimestamps === 'estimate' ? { ...fields, createdAt: { toDate: () => written } } : fields) }] });
        const [row] = await fetchOverridesForWeek(['2026-06-15']);
        assert.ok(row.createdAt instanceof Date, 'read with no stamp, it can never match the save once it lands');
        assert.equal(row.createdAt.getTime(), written.getTime());
    });
});

// ── computeCellStates — the review state machine (hoisted to module scope + exported v16.37) ──
// Uses a real main-roster member and reads the actual base shift at setup, so the expectations
// track the real getBaseShift source rather than a brittle mock.
describe('computeCellStates — review state machine', () => {
    const member = teamMembers.find(/** @param {any} m */ m => !m.hidden && !m.managerOnly && m.rosterType === 'main');
    const mname  = member.name;
    const WD     = '2026-06-15';   // a Monday (non-Sunday)
    const base   = getBaseShift(member, new Date(WD + 'T12:00:00'));
    const differ = (base === 'RD' || base === 'OFF') ? '07:00-15:00' : 'RD';   // guaranteed != base

    /** @param {string} shiftVal @param {any[]} [existing] */
    const run = (shiftVal, existing = []) =>
        computeCellStates(
            { parsed: [{ memberName: mname, shifts: { [WD]: shiftVal } }], dates: [WD] },
            existing,
        ).get(`${mname}|${WD}`);

    test('parsed == base, no override → MATCH', () => {
        assert.equal(run(base).state, 'MATCH');
    });

    test('parsed differs from base, no override → DIFF (pre-approved)', () => {
        const c = run(differ);
        assert.equal(c.state, 'DIFF');
        assert.equal(c.chosen, true);
    });

    test('manual override already equals the PDF → COVERED', () => {
        const c = run(differ, [{ memberName: mname, date: WD, value: differ, type: 'shift', source: 'manual', id: 'm1' }]);
        assert.equal(c.state, 'COVERED');
    });

    test('manual override differs from the PDF → CONFLICT', () => {
        const c = run(differ, [{ memberName: mname, date: WD, value: '23:00-06:00', type: 'shift', source: 'manual', id: 'm2' }]);
        assert.equal(c.state, 'CONFLICT');
    });

    // Whole-app review, Oct 2026: a pre-v24.48 duplicate manual record the winner outranks still
    // outranks an import, so "Use new roster" replacing only the winner left it to resurface. An
    // import under it is taken too since Nov 2026 (below) — this test used to pin it as left alone.
    test('a CONFLICT carries every other record of its day — the older manual copy and the import — never the winner', () => {
        const c = run(differ, [
            { memberName: mname, date: WD, value: '23:00-06:00', type: 'shift', source: 'manual', id: 'newer', createdAt: new Date(2000) },
            { memberName: mname, date: WD, value: '22:00-06:00', type: 'shift', source: 'manual', id: 'older', createdAt: new Date(1000) },
            { memberName: mname, date: WD, value: differ, type: 'shift', source: 'roster_import', id: 'imp', createdAt: new Date(500) },
        ]);
        assert.equal(c.state, 'CONFLICT');
        assert.equal(c.manualId, 'newer');
        assert.deepEqual(c.otherRecordIds, ['older', 'imp']);
    });

    // Whole-app fix, Nov 2026: two IMPORT copies of one day — two devices importing the same week, or a
    // save pressed twice while the first was sending — and a replace or "Back to normal" took only the
    // newer, so the older one came back on the Calendar until the roster was uploaded again.
    test('two import copies of a day: a replace, and a "Back to normal", take BOTH', () => {
        const held = base === '10:00-18:00' ? '09:00-17:00' : '10:00-18:00';   // never the base itself
        const copies = [
            { memberName: mname, date: WD, value: held, type: 'shift', source: 'roster_import', id: 'copyA', createdAt: new Date(1000) },
            { memberName: mname, date: WD, value: held, type: 'shift', source: 'roster_import', id: 'copyB', createdAt: new Date(2000) },
        ];
        const gone = (/** @type {string} */ parsed) => {
            const states = computeCellStates({ parsed: [{ memberName: mname, shifts: { [WD]: parsed } }], dates: [WD] }, copies);
            return collectRosterWrites(states).flatMap(w => [w.replaceId, ...w.alsoDelete]).sort();
        };
        assert.deepEqual(gone(base), ['copyA', 'copyB'], 'back to the base roster: both cleared');
        const other = base === '11:00-19:00' ? '12:00-20:00' : '11:00-19:00';
        assert.deepEqual(gone(other), ['copyA', 'copyB'], 'a new value: both replaced');
    });

    // Whole-app fix, Nov 2026: a day the response does not carry fell back to 'RD' on ANY day — on a
    // worked base day a pre-ticked rest day, against the rule that a blank weekday is a question.
    // Today's server always sends seven days; this is the fallback for a reply that does not.
    test('a day the reply does not carry is a question, never a rest day', () => {
        for (const missing of [undefined, '']) {
            const states = computeCellStates({ parsed: [{ memberName: mname, shifts: missing === undefined ? {} : { [WD]: missing } }], dates: [WD] }, []);
            const c = states.get(`${mname}|${WD}`);
            assert.deepEqual([c.state, c.chosen], ['UNREADABLE', null], JSON.stringify(missing));
            assert.deepEqual(collectRosterWrites(states), [], 'nothing is written until it is answered');
        }
    });

    test('stale roster_import, PDF now matches base → REMOVE_IMPORT (delete, write nothing)', () => {
        const c = run(base, [{ memberName: mname, date: WD, value: differ, type: 'shift', source: 'roster_import', id: 'i1' }]);
        assert.equal(c.state, 'REMOVE_IMPORT');
    });

    // A LEAVER IS NEVER REVIEWED (test audit, 7 Nov 2026). `hidden` is how a leaver is recorded, and
    // the server reads names from its own generated copy, which lags until somebody regenerates it —
    // so a leaver still printed on the sheet can come back. Without the filter their week became
    // pre-ticked rows, saved with everybody else's. Nothing tested it.
    test('a leaver on the sheet gets no review row, and Save writes nothing for them', () => {
        const leaver = teamMembers.find(/** @param {any} m */ m => m.hidden && !m.managerOnly);
        assert.ok(leaver, 'needs a leaver on the roster');
        const lBase = getBaseShift(leaver, new Date(WD + 'T12:00:00'));
        const lDiffer = (lBase === 'RD' || lBase === 'OFF') ? '07:00-15:00' : 'RD';   // a change, were they current
        const states = computeCellStates({ parsed: [
            { memberName: leaver.name, shifts: { [WD]: lDiffer } },
            { memberName: mname,       shifts: { [WD]: differ } },
        ], dates: [WD] }, []);
        assert.deepEqual([...states.keys()], [`${mname}|${WD}`], 'only the member still here is reviewed');
        assert.deepEqual(collectRosterWrites(states).map(w => w.memberName), [mname], 'and only they are saved');
    });

    // A DAY BEFORE THE MEMBER STARTED (review, 16 Nov 2026). Nothing in the import read `startDate`,
    // so a starter's row printed early was a pre-ticked change on days before they joined. An INVENTED
    // starter is put on the roster for the test and taken off again.
    test('a day before the start date is shown as GUARDED and writes nothing; the start day is ordinary', async () => {
        const { guardCopy } = await import('../roster-review-states.js');
        const starter = { name: 'V. Invented', currentWeek: 1, rosterType: 'main', role: 'CEA', startDate: new Date(2026, 5, 17) };
        teamMembers.push(starter);
        try {
            const MON = '2026-06-15', TUE = '2026-06-16', SUN = '2026-06-14', WED = '2026-06-17';
            const startBase = getBaseShift(starter, new Date(WED + 'T12:00:00'));
            const startDiffer = (startBase === 'RD' || startBase === 'OFF') ? '07:00-15:00' : 'RD';
            const held = { memberName: starter.name, date: TUE, value: '08:00-16:00', type: 'shift', source: 'roster_import', id: 'early' };
            const states = computeCellStates({ parsed: [{ memberName: starter.name,
                shifts: { [SUN]: 'RD', [MON]: '07:00-15:00', [TUE]: 'AL', [WED]: startDiffer } }],
                dates: [SUN, MON, TUE, WED] }, [held]);
            const st = (/** @type {string} */ d) => states.get(`${starter.name}|${d}`);
            assert.deepEqual([st(MON).state, st(MON).guarded, st(MON).chosen], ['GUARDED', 'before-start', null], 'a shift printed before the start');
            assert.deepEqual([st(TUE).state, st(TUE).guarded], ['GUARDED', 'before-start'], 'leave over a record held before the start');
            assert.equal(st(SUN).state, 'MATCH', 'a rest day with nothing saved: nothing to say');
            assert.equal(st(WED).state, 'DIFF', 'the start day itself is reviewed as any other day');
            const writes = collectRosterWrites(states);
            assert.deepEqual(writes.map(w => w.date), [WED], 'only the start day is written');
            assert.equal(guardCopy('before-start'), 'Before this member’s start date, so nothing is recorded.');
        } finally {
            teamMembers.splice(teamMembers.indexOf(starter), 1);
        }
    });

    // ── THE APP DECIDED SOMETHING; IT MAY NOT REPORT THAT AS A MATCH (v23.97) ────────────────
    //
    // Leave or an absence on a base rest day is normalised to RD before the state is chosen, so
    // `RD === RD` and the cell came out MATCH — a state whose own definition is "PDF matches base
    // roster, nothing to do". The PDF said leave. The base says rest. Those do not match, and
    // MATCH rows are not RENDERED, so the day left the review entirely.
    //
    // The write behaviour is unchanged for an ABSENCE and these tests pin that too: nothing is written,
    // because the v16.19 overpay guard is right. What changed is that the admin is told. ANNUAL LEAVE is
    // no longer guarded (owner, 30 Nov 2026): the roster's leave on a base rest day is leave, and counts.
    describe('a value the guards refuse to record is GUARDED, not MATCH', () => {
        const restMember = teamMembers.find(/** @param {any} m */ m =>
            !m.hidden && !m.managerOnly && getBaseShift(m, new Date(WD + 'T12:00:00')) === 'RD');
        /** @param {string} v */
        const onRestDay = (v) => computeCellStates(
            { parsed: [{ memberName: restMember.name, shifts: { [WD]: v } }], dates: [WD] }, [],
        ).get(`${restMember.name}|${WD}`);

        for (const v of ['SICK']) {
            test(`${v} on a base rest day → GUARDED, reason 'rest-day', writes nothing`, () => {
                assert.ok(restMember, 'no member has a base rest day on the fixed test date');
                const c = onRestDay(v);
                assert.equal(c.state, 'GUARDED',
                    `${v} over a base rest day came back as ${c.state}. MATCH means "PDF agrees with `
                    + 'the base roster"; here the app OVERRODE the PDF, and a MATCH row is never drawn, '
                    + 'so the day would vanish from the review.');
                assert.equal(c.guarded, 'rest-day');
                assert.equal(c.chosen, null, 'a GUARDED row must never carry a write');
            });
        }

        // OWNER, 30 Nov 2026: "If an original roster upload has an annual leave on a rest day then that should
        // be treated as annual leave." Not GUARDED, not asked: a pre-ticked DIFF that writes the leave.
        test('AL on a base rest day → a ticked DIFF that writes the leave, asking nothing', async () => {
            const { swapQuestionApplies } = await import('../roster-review-states.js');
            assert.ok(restMember, 'no member has a base rest day on the fixed test date');
            const c = onRestDay('AL');
            assert.deepEqual([c.state, c.guarded, c.chosen, c.displayShift], ['DIFF', null, true, 'AL']);
            assert.equal(swapQuestionApplies(c), false, 'nothing is asked');
            const writes = collectRosterWrites(new Map([[`${restMember.name}|${WD}`, c]]));
            assert.deepEqual(writes.map(w => [w.date, w.value, w.baseShift]), [[WD, 'AL', 'RD']]);
        });

        test('a Sunday value the Sunday rule strips → GUARDED, reason \'sunday\'', () => {
            const SUN = '2026-06-14';   // the Sunday before WD
            const c = computeCellStates(
                { parsed: [{ memberName: mname, shifts: { [SUN]: 'AL' } }], dates: [SUN] }, [],
            ).get(`${mname}|${SUN}`);
            assert.equal(c.state, 'GUARDED');
            assert.equal(c.guarded, 'sunday');
            assert.equal(c.chosen, null);
        });

        // ── …and the rest-day ones ASK whether the day was swapped (v24.42, owner) ──
        test('the swap question: a rest-day absence only — never leave, never Sunday, never a blocked read', async () => {
            const { swapQuestionApplies } = await import('../roster-review-states.js');
            assert.ok(restMember);
            assert.equal(swapQuestionApplies(onRestDay('SICK')), true);
            assert.equal(swapQuestionApplies(onRestDay('AL')), false, 'leave is recorded, not asked about (30 Nov 2026)');
            assert.equal(swapQuestionApplies({ ...onRestDay('SICK'), parsedShift: 'AL' }), false, 'even a GUARDED leave row asks nothing');
            assert.equal(swapQuestionApplies({ ...onRestDay('SICK'), guarded: 'sunday' }), false);
            assert.equal(swapQuestionApplies({ ...onRestDay('SICK'), rosterBlocked: true }), false);
            assert.equal(swapQuestionApplies(run(base)), false, 'a MATCH row asks nothing');
            assert.equal(swapQuestionApplies(undefined), false);
        });

        test('the swap answer: only "swapped" writes, and it writes the ROSTER\'s value', async () => {
            const { guardedWriteValue } = await import('../roster-review-states.js');
            for (const v of ['SICK']) {
                const c = onRestDay(v);
                assert.equal(guardedWriteValue(c), null, 'unanswered writes nothing — asked, never defaulted');
                assert.equal(guardedWriteValue({ ...c, chosen: 'free' }), null, '"rest day" writes nothing');
                assert.equal(guardedWriteValue({ ...c, chosen: 'swapped' }), v);
                assert.equal(guardedWriteValue({ ...c, chosen: 'swapped', guarded: 'sunday' }), null);
            }
        });

        test('the row offers both answers, and says "Will record" only once answered swapped', async () => {
            const { guardedRowHtml } = await import('../roster-review-rows.js');
            const c = onRestDay('SICK');
            const html = (/** @type {any} */ s) => guardedRowHtml({ key: 'k', s, dayName: 'Mon', dateStr: '15 Jun', badgeHtml: 'B', esc: String });
            const open = html(c);
            assert.match(open, /data-swap="yes"/);
            assert.match(open, /data-swap="no"/);
            assert.match(open, /Not recorded/);
            assert.doesNotMatch(open, /Change a Shift/, 'the row answers in place now');
            const done = html({ ...c, chosen: 'swapped' });
            assert.match(done, /Will record/);
            assert.match(done, /data-swap="yes" aria-pressed="true"/);
            assert.doesNotMatch(html({ ...c, guarded: 'sunday' }), /data-swap/, 'a Sunday asks nothing');
        });

        test('an OLD IMPORT under the row is shown, with what each answer does to it (same-day bug check)', async () => {
            // "Rest day — leave it" deletes it and leaving the row keeps it, and the row used to show
            // neither: the tag said "Not recorded" either way.
            const { guardedRowHtml } = await import('../roster-review-rows.js');
            const c = { ...onRestDay('SICK'), manualId: 'imp1', manualValue: '07:00-15:00', manualSource: 'roster_import' };
            const html = (/** @type {any} */ s) => guardedRowHtml({ key: 'k', s, dayName: 'Mon', dateStr: '15 Jun', badgeHtml: 'B', esc: String });
            assert.match(html(c), /Saved now<\/span><span class="roster-guard-val">07:00-15:00/);
            assert.match(html(c), /Kept as saved/);
            assert.match(html({ ...c, chosen: 'free' }), /Will clear/);
            assert.match(html({ ...c, chosen: 'swapped' }), /Will record/);
            assert.doesNotMatch(html(onRestDay('SICK')), /Saved now/, 'nothing saved, nothing shown');
        });

        test('a value the guards leave ALONE is still MATCH — this does not fire on agreement', () => {
            // The control. Without it the rule above could be satisfied by calling everything
            // GUARDED, which would bury the real changes in notices.
            assert.equal(run(base).state, 'MATCH');
            assert.equal(run(base).guarded, null);
        });

        // REVERSED Oct 2026 (production review). This test used to pin REMOVE_IMPORT — ticked, so the
        // default Save DELETED the old import and asked nothing. That is the mechanism that deleted
        // confirmed leave: an answered swap is itself a roster_import, and the next upload of the
        // SAME PDF treated it as stale. A different old import on the day now asks the question;
        // the same one is COVERED. Neither is a default delete.
        test('a different old import under a guarded absence day ASKS — it is never a default delete', () => {
            assert.ok(restMember);
            const c = computeCellStates(
                { parsed: [{ memberName: restMember.name, shifts: { [WD]: 'SICK' } }], dates: [WD] },
                [{ memberName: restMember.name, date: WD, value: '07:00-15:00', type: 'shift', source: 'roster_import', id: 'i9' }],
            ).get(`${restMember.name}|${WD}`);
            assert.equal(c.state, 'GUARDED');
            assert.equal(c.chosen, null, 'nothing is pre-ticked');
            assert.equal(c.manualId, 'i9', 'the answer must be able to replace or remove the old import');
        });

        // LATER UPLOAD WINS (owner, 30 Nov 2026): the roster's leave over an earlier upload's record on a rest
        // day REPLACES it — a ticked DIFF carrying the old import's id, never a delete of the leave.
        test('leave over a different old import on a rest day replaces it: a ticked DIFF, the old id replaced', () => {
            assert.ok(restMember);
            const c = computeCellStates(
                { parsed: [{ memberName: restMember.name, shifts: { [WD]: 'AL' } }], dates: [WD] },
                [{ memberName: restMember.name, date: WD, value: '07:00-15:00', type: 'shift', source: 'roster_import', id: 'i9' }],
            ).get(`${restMember.name}|${WD}`);
            assert.deepEqual([c.state, c.chosen, c.manualId, c.manualSource], ['DIFF', true, 'i9', 'roster_import']);
            const [w] = collectRosterWrites(new Map([[`${restMember.name}|${WD}`, c]]));
            assert.equal(w.replaceId, 'i9');
            assert.deepEqual(w.replacedFrom, { type: 'shift', replacedType: null, source: 'roster_import' },
                'the save is told an UPLOAD wrote the record it replaces');
        });

        test('re-uploading the SAME PDF after the leave or absence was recorded leaves it alone', () => {
            assert.ok(restMember);
            for (const v of ['AL', 'SICK']) {
                const first = computeCellStates(
                    { parsed: [{ memberName: restMember.name, shifts: { [WD]: v } }], dates: [WD] }, [],
                ).get(`${restMember.name}|${WD}`);
                assert.equal(first.state, v === 'AL' ? 'DIFF' : 'GUARDED', 'leave is recorded unasked; an absence is asked');
                const again = computeCellStates(
                    { parsed: [{ memberName: restMember.name, shifts: { [WD]: v } }], dates: [WD] },
                    [{ memberName: restMember.name, date: WD, value: v, type: v === 'AL' ? 'annual_leave' : 'sick',
                       source: 'roster_import', replacedType: 'shift', id: 'imp1' }],
                ).get(`${restMember.name}|${WD}`);
                assert.equal(again.state, 'COVERED', `${v}: the confirmed record was offered for deletion`);
                assert.notEqual(again.chosen, true);
            }
        });

        test('a stale import under a SUNDAY value still REMOVE_IMPORTs — a Sunday can never hold leave', () => {
            const SUN = '2026-06-14';
            const sundayRest = teamMembers.find(/** @param {any} m */ m =>
                !m.hidden && !m.managerOnly && getBaseShift(m, new Date(SUN + 'T12:00:00')) === 'RD');
            assert.ok(sundayRest, 'fixture: somebody rests that Sunday');
            const c = computeCellStates(
                { parsed: [{ memberName: sundayRest.name, shifts: { [SUN]: 'AL' } }], dates: [SUN] },
                [{ memberName: sundayRest.name, date: SUN, value: '07:00-15:00', type: 'shift', source: 'roster_import', id: 'i8' }],
            ).get(`${sundayRest.name}|${SUN}`);
            assert.equal(c.state, 'REMOVE_IMPORT');
        });

        test('what a guarded row SAVES: swapped replaces the old import, rest day removes it, unanswered writes nothing', () => {
            const base = { state: 'GUARDED', guarded: 'rest-day', parsedShift: 'SICK', baseShift: 'RD', manualId: 'i9', manualType: 'shift', manualReplacedType: null, manualSource: 'roster_import' };
            assert.deepEqual(guardedWrites({ ...base, chosen: null }, 'X', WD), []);
            const sw = guardedWrites({ ...base, chosen: 'swapped' }, 'X', WD);
            assert.equal(sw.length, 1);
            assert.equal(sw[0].value, 'SICK');
            assert.equal(sw[0].swapped, true);
            assert.equal(sw[0].replaceId, 'i9', 'the old import would survive beside the new leave');
            const free = guardedWrites({ ...base, chosen: 'free' }, 'X', WD);
            assert.deepEqual(free.map(w => [w.deleteOnly, w.replaceId]), [[true, 'i9']]);
            // No previous import: unchanged from v24.42 — rest day writes nothing.
            assert.deepEqual(guardedWrites({ ...base, manualId: null, chosen: 'free' }, 'X', WD), []);
            assert.deepEqual(guardedWrites({ ...base, chosen: 'swapped', rosterBlocked: true }, 'X', WD), []);
            // ONE gate, the question's own: a row that asks nothing writes nothing, whichever answer it
            // carries — a Sunday, Christmas, a refused read, a reading that is not leave or an absence.
            for (const asksNothing of [{ guarded: 'sunday' }, { christmas: true }, { rosterBlocked: true }, { parsedShift: 'RD' }, { parsedShift: 'AL' }]) {
                for (const chosen of ['swapped', 'free']) {
                    assert.deepEqual(guardedWrites({ ...base, ...asksNothing, chosen }, 'X', WD), [], `${JSON.stringify(asksNothing)} ${chosen}`);
                }
            }
            assert.deepEqual(guardedWrites(undefined, 'X', WD), [], 'no state, no write — and no throw');
        });
    });

    test('bare "RDW" (AI omitted the time) → UNREADABLE, never written (chosen stays null)', () => {
        const c = run('RDW');
        assert.equal(c.state, 'UNREADABLE');
        assert.equal(c.chosen, null);
    });

    // ── Resolving a flagged cell from the review table (v19.32) ──────────────────────────────
    // Owner: "when something is flagged for review there is no way to choose the correct option
    // from the results screen." The server now sends both readings; these pin what the client does
    // with them — above all that a PICK cannot bypass a guard the parsed path enforces.

    // A weekday this member is ROSTERED TO WORK, and one they are not. Both guards below normalise
    // AL away on a rest day, so the "offers both readings" case is only observable on a worked day —
    // finding it by scanning beats hardcoding a date that a roster-data edit could silently flip.
    const scan = /** @param {(v: string) => boolean} pred */ pred => {
        for (let d = 1; d <= 28; d++) {
            const iso = `2026-06-${String(d).padStart(2, '0')}`;
            const dt  = new Date(iso + 'T12:00:00');
            if (dt.getDay() === 0) continue;                       // Sundays have their own rule
            if (pred(getBaseShift(member, dt))) return iso;
        }
        throw new Error('no suitable date found for the choice tests');
    };
    const WORKDAY = scan(/** @param {string} v */ v => /^\d{2}:\d{2}-/.test(v));
    const RESTDAY = scan(/** @param {string} v */ v => v === 'RD' || v === 'OFF');

    /** @param {string} shiftVal @param {string[]} cand @param {string} [date] */
    const runChoice = (shiftVal, cand, date = WORKDAY) =>
        computeCellStates(
            {
                parsed:  [{ memberName: mname, shifts: { [date]: shiftVal } }],
                dates:   [date],
                choices: { [`${mname}|${date}`]: cand },
            }, [],
        ).get(`${mname}|${date}`);

    test('a flagged cell with two known readings offers both, and still defaults to writing nothing', () => {
        const c = runChoice('UNKNOWN|AL or Rest day? (PDF unclear)', ['AL', 'RD']);
        assert.equal(c.state, 'UNREADABLE');
        assert.equal(c.chosen, null, 'untouched must still write nothing — the pre-v19.32 behaviour');
        assert.equal(c.options.length, 2);
        assert.deepEqual(c.options.map(/** @param {any} o */ o => o.value), ['AL', 'RD']);
    });

    // A BARE 'RDW' IS NEVER OFFERED AS A PICK (whole-app review, Oct 2026). Picking it built
    // {type:'rdw', value:'RDW'}, which firestore.rules refuses (an rdw needs HH:MM-HH:MM), and the
    // refusal failed the WHOLE save batch with a message about the session. Beside a reading that
    // carries a time it means "rest day worked, at that time"; with no time anywhere it is dropped.
    test('a bare RDW beside a timed reading is offered as RDW at that time', () => {
        const c = runChoice('UNKNOWN|14:30-22:00 or RDW? (PDF unclear)', ['14:30-22:00', 'RDW']);
        assert.ok(c.options, 'still two readings to choose between');
        const shown = c.options.map(/** @param {any} o */ o => o.display);
        assert.ok(!shown.includes('RDW'), `a bare RDW was offered: ${shown.join(' | ')}`);
        assert.deepEqual(shown, ['14:30-22:00', 'RDW|14:30-22:00'],
            'an ordinary turn and a rest day worked are two different writes, so both are asked');
    });

    test('a bare RDW with no time anywhere is dropped, leaving nothing to pick', () => {
        const c = runChoice('UNKNOWN|RDW or Rest day? (PDF unclear)', ['RDW', 'RD']);
        assert.equal(c.state, 'UNREADABLE');
        assert.equal(c.options, null, 'one writable reading is not a choice — the row stays skip-only');
    });

    test('a flagged cell over a MANUAL override records that a saved entry is at stake', () => {
        // Picking a reading writes with replaceId = the existing doc, so it REPLACES whatever is
        // there. For a previous import that is correct and routine. For a MANUAL entry it is the one
        // thing the review table otherwise guarantees never happens silently — a readable PDF value
        // in this situation becomes a CONFLICT row that shows "Saved: X" and asks. The flagged row
        // has to carry the same information, so the renderer can show it.
        const c = computeCellStates(
            {
                parsed:  [{ memberName: mname, shifts: { [WORKDAY]: 'UNKNOWN|AL or Rest day? (PDF unclear)' } }],
                dates:   [WORKDAY],
                choices: { [`${mname}|${WORKDAY}`]: ['AL', 'RD'] },
            },
            [{ memberName: mname, date: WORKDAY, value: '23:00-06:00', type: 'shift', source: 'manual', id: 'm9' }],
        ).get(`${mname}|${WORKDAY}`);
        assert.equal(c.state, 'UNREADABLE');
        assert.ok(c.options, 'still offers the two readings');
        assert.equal(c.isManual, true, 'the row must know a MANUAL entry would be replaced');
        assert.equal(c.manualValue, '23:00-06:00');
        const picked = collectRosterWrites(new Map([[`${mname}|${WORKDAY}`, { ...c, chosen: 0 }]]));
        assert.deepEqual(picked.map(w => [w.value, w.baseShift, w.replaceId, w.replacedFrom?.type]), [['AL', c.baseShift, 'm9', 'shift']],
            'picked, it goes in place of what was there, never beside it, and says what that was');
    });

    test('a write over saved leave carries what that leave says: the day it replaced, the year that paid, and who wrote it', () => {
        const saved = { memberName: mname, date: WORKDAY, value: 'AL', type: 'annual_leave', source: 'roster_import', id: 'i7', replacedType: 'shift', leaveYear: 2025 };
        const writes = collectRosterWrites(computeCellStates({ parsed: [{ memberName: mname, shifts: { [WORKDAY]: 'SICK' } }], dates: [WORKDAY] }, [saved]));
        assert.deepEqual(writes.map(w => [w.value, w.replaceId, w.replacedFrom]), [['SICK', 'i7', { type: 'annual_leave', replacedType: 'shift', leaveYear: 2025, source: 'roster_import' }]]);
    });

    test('a flagged cell over a previous IMPORT is not flagged as manual', () => {
        const c = computeCellStates(
            {
                parsed:  [{ memberName: mname, shifts: { [WORKDAY]: 'UNKNOWN|AL or Rest day? (PDF unclear)' } }],
                dates:   [WORKDAY],
                choices: { [`${mname}|${WORKDAY}`]: ['AL', 'RD'] },
            },
            [{ memberName: mname, date: WORKDAY, value: '23:00-06:00', type: 'shift', source: 'roster_import', id: 'i9' }],
        ).get(`${mname}|${WORKDAY}`);
        assert.equal(c.isManual, false, 'replacing a previous import is routine, not a warning');
    });

    test('no candidates from the server → the old skip-only row, not a broken picker', () => {
        const c = run('UNKNOWN|garbled (PDF unclear)');
        assert.equal(c.state, 'UNREADABLE');
        assert.equal(c.options, null, 'fails open to skip-only when the server sent no readings');
    });

    test('a SUNDAY choice cannot smuggle AL past the Sunday guard', () => {
        // The whole point of routing options through normaliseCellValue. On a Sunday both readings
        // normalise to RD, so there is no longer a question to ask — and crucially no AL to pick.
        const c = runChoice('UNKNOWN|AL or Rest day? (PDF unclear)', ['AL', 'RD'], SUN);
        assert.equal(c.options, null, 'both readings collapse to RD — nothing to choose between');
    });

    test('a choice on a base REST DAY offers the leave as leave — picked or parsed, the same rule', () => {
        // The other axis of the guard (v16.19) is gone for leave (owner, 30 Nov 2026: the roster's AL on a
        // rest day "should be treated as annual leave"), and a picked reading gets the rule a parsed one
        // does: AL stays AL, and the save records it as counting. An absence there is still not a pick.
        const c = runChoice('UNKNOWN|AL or Rest day? (PDF unclear)', ['AL', 'RD'], RESTDAY);
        assert.deepEqual(c.options?.map((/** @type {any} */ o) => o.display), ['AL', 'RD'], 'the leave is a reading to pick');
        const sick = runChoice('UNKNOWN|Absent or Rest day? (PDF unclear)', ['SICK', 'RD'], RESTDAY);
        assert.equal(sick.options, null, 'an absence on a base rest day normalises to RD, so both readings agree');
    });

    // ── RDW-parity is part of COVERED (v16.23; pinned v23.52) ────────────────────────────────
    // Found by MUTATION during the roster-review-states.js extraction: removing the type-parity
    // term from `rdwMatches` left every assertion in this file green. The rule was argued at length
    // beside the code and protected by nothing — which is the exact asymmetry CLAUDE.md names, and
    // it costs REAL MONEY in one direction: a stored {type:'shift'} and an incoming RDW| compare
    // equal on the bare time, so without the check a shift→rest-day-working reclassification is
    // swallowed as COVERED and the overtime is never recorded. Both directions are pinned, plus the
    // two neighbouring cases that must NOT alarm.
    const TIME = '14:30-22:00';
    /** @param {string} parsedVal @param {any} ex @param {string} [date] */
    const runOver = (parsedVal, ex, date = WORKDAY) =>
        computeCellStates(
            { parsed: [{ memberName: mname, shifts: { [date]: parsedVal } }], dates: [date] },
            [{ memberName: mname, date, value: TIME, source: 'roster_import', id: 'i1', ...ex }],
        ).get(`${mname}|${date}`);

    test('a stored plain SHIFT vs an incoming RDW is not COVERED — the overtime must not be swallowed', () => {
        const c = runOver(`RDW|${TIME}`, { type: 'shift' });
        assert.notEqual(c.state, 'COVERED',
            'same time, different type: approving this is what records the rest-day working');
    });

    test('a stored RDW vs an incoming plain shift is not COVERED either — the reverse stuck too', () => {
        const c = runOver(TIME, { type: 'rdw' });
        assert.notEqual(c.state, 'COVERED');
    });

    test('a MANUAL rest-day-working the PDF now shows as an ordinary shift is a CONFLICT, not COVERED', () => {
        // The same rule on the manual branch, where the cost is higher: silently keeping the manual
        // entry would leave the admin no way to see the two disagree.
        const c = runOver(TIME, { type: 'rdw', source: 'manual', id: 'm1' });
        assert.equal(c.state, 'CONFLICT');
    });

    test('matching types on both sides ARE covered — the check must not manufacture work', () => {
        const c = runOver(`RDW|${TIME}`, { type: 'rdw' });
        assert.equal(c.state, 'COVERED');
    });

    test('a SUNDAY is exempt — a worked Sunday stores as rdw and arrives as a plain time', () => {
        // Without the exemption this false-CONFLICTs every worked Sunday on every re-upload, because
        // the save path promotes a Sunday time to rdw and the PDF never carries the marker.
        const c = runOver(TIME, { type: 'rdw' }, SUN);
        assert.equal(c.state, 'COVERED');
    });

    // …AND AGAINST THE BASE ROSTER (whole-app fix, Nov 2026). A weekday marked RDW at the member's own
    // base hours compared equal on the bare time: MATCH, not shown, and the marker lost from the
    // Calendar and the Pay Calculator's RDW count — or, over an earlier plain import, a ticked "Clear
    // old" that deleted it. Found from the roster, not named: a member working a timed base weekday.
    describe('a weekday RDW at the base shift\'s own hours is a change, not a match', () => {
        const MONDAY = '2026-11-16';
        const at = new Date(MONDAY + 'T12:00:00');
        const who = teamMembers.find(/** @param {any} x */ x => !x.hidden && !x.managerOnly && !x.startDate
            && /^\d{2}:\d{2}-\d{2}:\d{2}$/.test(getBaseShift(x, at)));
        const base = getBaseShift(who, at);
        const st = (/** @type {string} */ value, /** @type {any[]} */ existing = []) => computeCellStates(
            { parsed: [{ memberName: who.name, shifts: { [MONDAY]: value } }], dates: [MONDAY] }, existing).get(`${who.name}|${MONDAY}`);
        const record = (/** @type {any} */ ex) => [{ id: 'r1', memberName: who.name, date: MONDAY, value: base, ...ex }];

        test('with nothing saved, it is a ticked Update that writes rest-day working', () => {
            const c = st(`RDW|${base}`);
            assert.deepEqual([c.state, c.chosen], ['DIFF', true]);
            assert.equal(shiftValueToOverrideType(collectRosterWrites(new Map([[`${who.name}|${MONDAY}`, c]]))[0].value, MONDAY), 'rdw');
        });
        test('over an earlier PLAIN import it replaces it rather than clearing it; over an RDW one it is covered', () => {
            assert.equal(st(`RDW|${base}`, record({ type: 'shift', source: 'roster_import' })).state, 'DIFF');
            assert.equal(st(`RDW|${base}`, record({ type: 'rdw', source: 'roster_import' })).state, 'COVERED');
            assert.equal(st(`RDW|${base}`, record({ type: 'shift', source: 'manual' })).state, 'CONFLICT');
        });
        test('the plain base time is still a match, and a Sunday is still exempt', () => {
            assert.equal(st(base).state, 'MATCH');
            const other = base === '10:00-18:00' ? '11:00-19:00' : '10:00-18:00';
            assert.equal(st(base, record({ type: 'shift', source: 'roster_import', value: other })).state, 'REMOVE_IMPORT');
            // Sunday work is rest-day working whatever it is marked, so a marked Sunday at the base
            // Sunday's hours changes nothing (the save promotes a Sunday time to rdw anyway).
            const SUNDAY = '2026-11-15';
            const sun = teamMembers.find(/** @param {any} x */ x => !x.hidden && !x.managerOnly && !x.startDate
                && /^\d{2}:\d{2}-\d{2}:\d{2}$/.test(getBaseShift(x, new Date(SUNDAY + 'T12:00:00'))));
            assert.ok(sun, 'a member rostered on the fixture Sunday');
            const sunBase = getBaseShift(sun, new Date(SUNDAY + 'T12:00:00'));
            assert.equal(computeCellStates({ parsed: [{ memberName: sun.name, shifts: { [SUNDAY]: `RDW|${sunBase}` } }], dates: [SUNDAY] }, [])
                .get(`${sun.name}|${SUNDAY}`).state, 'MATCH');
        });
    });

    test('a Sunday "AL" is normalised to RD — never written as AL', () => {
        // SUN (2026-06-21) is the module-level Sunday constant.
        const c = computeCellStates(
            { parsed: [{ memberName: mname, shifts: { [SUN]: 'AL' } }], dates: [SUN] }, [],
        ).get(`${mname}|${SUN}`);
        assert.equal(c.displayShift, 'RD');   // the invariant: Sunday AL never surfaces/saves as AL
    });
});

// ── WHAT ONE SAVE WRITES (test audit, 7 Nov 2026) ───────────────────────────────────────────────
// Until this audit the collector was inline in the Save click handler, which imports Firebase from a
// CDN, so a regex over its source was the only thing that could pin it — and most of its rules had
// nothing on them at all: DIFF and CONFLICT write the DISPLAYED value, an unticked or unanswered row
// writes nothing, a picked reading writes its own display, and a write takes the day's duplicate
// manual records with it. It is now `collectRosterWrites`, held here by what it returns.
describe('collectRosterWrites — what one Save writes', () => {
    const D = '2026-06-16';
    /** One cell, keyed X|D, carrying the fields every state has. */
    const one = (/** @type {any} */ s) => collectRosterWrites(new Map([[`X|${D}`,
        { baseShift: '06:00-14:00', manualId: null, otherRecordIds: [], ...s }]]));

    test('a ticked DIFF writes the value the row DISPLAYED, never the parsed one', () => {
        const ws = one({ state: 'DIFF', chosen: true, parsedShift: 'SICK', displayShift: 'RD' });
        assert.equal(ws.length, 1);
        assert.equal(ws[0].value, 'RD', 'what the admin approved is what is written');
        assert.deepEqual([ws[0].memberName, ws[0].date, ws[0].baseShift], ['X', D, '06:00-14:00']);
        assert.ok(!ws[0].deleteOnly);
        assert.equal(one({ state: 'DIFF', chosen: true, parsedShift: '07:00-15:00' })[0].value, '07:00-15:00',
            'with nothing normalised, the parsed value is the one displayed');
    });

    test('an unticked DIFF or REMOVE_IMPORT writes nothing', () => {
        assert.deepEqual(one({ state: 'DIFF', chosen: false, parsedShift: '07:00-15:00', displayShift: '07:00-15:00' }), []);
        assert.deepEqual(one({ state: 'REMOVE_IMPORT', chosen: false, manualId: 'i1' }), []);
    });

    test('a ticked REMOVE_IMPORT deletes the old import and writes nothing in its place', () => {
        assert.deepEqual(one({ state: 'REMOVE_IMPORT', chosen: true, manualId: 'i1' }).map(w => [w.deleteOnly, w.replaceId, w.value]),
            [[true, 'i1', null]]);
    });

    test('a CONFLICT writes only on "Use new roster", and then the DISPLAYED value over the saved record', () => {
        const c = { state: 'CONFLICT', parsedShift: 'SICK', displayShift: 'RD', manualId: 'm1', manualType: 'shift', manualReplacedType: null };
        assert.deepEqual(one({ ...c, chosen: null }), [], 'unanswered');
        assert.deepEqual(one({ ...c, chosen: 'manual' }), [], 'Keep saved, which Skip all also sets');
        const ws = one({ ...c, chosen: 'pdf' });
        assert.equal(ws.length, 1);
        assert.equal(ws[0].value, 'RD', 'the raw SICK would land as the rest-day absence the review showed as Rest');
        assert.equal(ws[0].replaceId, 'm1', 'or both records survive for the day');
        assert.deepEqual(ws[0].replacedFrom, { type: 'shift', replacedType: null }, 'what the replaced record said is carried');
    });

    test('an UNREADABLE row writes only once answered: typed in place, or one of its readings picked', () => {
        const u = { state: 'UNREADABLE', parsedShift: 'UNKNOWN|x', options: [{ display: '07:00-15:00' }, { display: 'RDW|14:30-22:00' }] };
        assert.deepEqual(one({ ...u, chosen: null }), [], 'untouched');
        assert.deepEqual(one({ ...u, chosen: 'entered', entered: null }), [], 'an entry that never finished');
        assert.deepEqual(one({ ...u, chosen: 5 }), [], 'an index with no reading behind it');
        assert.equal(one({ ...u, chosen: 1 })[0].value, 'RDW|14:30-22:00', 'the picked reading, marker and all');
        assert.equal(one({ ...u, chosen: 0 })[0].value, '07:00-15:00', 'index 0 is a pick, not "no pick"');
        const typed = one({ ...u, chosen: 'entered', entered: { display: 'AL', swapped: true } });
        assert.deepEqual([typed[0].value, typed[0].swapped], ['AL', true]);
        assert.equal(one({ ...u, chosen: 'entered', entered: { display: 'AL' } })[0].swapped, false);
    });

    test('MATCH, COVERED and an unanswered GUARDED row write nothing', () => {
        for (const state of ['MATCH', 'COVERED']) assert.deepEqual(one({ state, chosen: null, parsedShift: '06:00-14:00' }), [], state);
        assert.deepEqual(one({ state: 'GUARDED', guarded: 'rest-day', parsedShift: 'AL', chosen: null }), []);
    });

    test('THE HARD GATE (v22.16): a cell from a refused read writes nothing, whatever it says it chose', () => {
        // Every state that CAN write, set to the answer that writes. The control proves each one
        // writes when the read stands, so a refusal below is the gate and not a fixture that never
        // wrote anything. The tick handler keeps `chosen` from becoming true on such a cell, which
        // is why no browser test can reach this line (see the wiring test under "a shifted read").
        const writers = [
            { state: 'DIFF', chosen: true, parsedShift: '07:00-15:00' },
            { state: 'REMOVE_IMPORT', chosen: true, manualId: 'i1' },
            { state: 'CONFLICT', chosen: 'pdf', parsedShift: '07:00-15:00', manualId: 'm1' },
            { state: 'UNREADABLE', chosen: 0, options: [{ display: '07:00-15:00' }] },
            { state: 'UNREADABLE', chosen: 'entered', entered: { display: 'AL' } },
            { state: 'GUARDED', guarded: 'rest-day', parsedShift: 'SICK', chosen: 'swapped' },
        ];
        for (const s of writers) {
            const what = `${s.state} ${String(s.chosen)}`;
            assert.equal(one(s).length, 1, `control: ${what} writes when the read stands`);
            assert.deepEqual(one({ ...s, rosterBlocked: true }), [], `${what} on a refused read`);
        }
    });

    test('every write takes the day\'s other manual records with it — as a list, never undefined', () => {
        const ws = one({ state: 'CONFLICT', chosen: 'pdf', parsedShift: '07:00-15:00', manualId: 'm2', otherRecordIds: ['m1', 'm0'] });
        assert.deepEqual(ws[0].alsoDelete, ['m1', 'm0']);
        assert.deepEqual(one({ state: 'DIFF', chosen: true, parsedShift: '07:00-15:00' })[0].alsoDelete, []);
        const bare = collectRosterWrites(new Map([[`X|${D}`, { state: 'DIFF', chosen: true, parsedShift: '07:00-15:00', baseShift: 'RD' }]]));
        assert.deepEqual(bare[0].alsoDelete, [], 'a state with no duplicates field takes nothing');
    });

    test('through the real state machine: a fresh change, a previous import, an import back to base, two saved records', () => {
        const at = new Date(D + 'T12:00:00');
        const m = teamMembers.find(/** @param {any} x */ x => !x.hidden && !x.managerOnly && !x.startDate
            && /^\d{2}:\d{2}-\d{2}:\d{2}$/.test(getBaseShift(x, at)));
        assert.ok(m, 'a member rostered to work the fixture day');
        const base = getBaseShift(m, at);
        const other = base === '10:00-18:00' ? '11:00-19:00' : '10:00-18:00';
        const states = (/** @type {string} */ parsed, /** @type {any[]} */ existing) =>
            computeCellStates({ parsed: [{ memberName: m.name, shifts: { [D]: parsed } }], dates: [D] }, existing);
        const save = (/** @type {string} */ parsed, /** @type {any[]} */ existing) =>
            collectRosterWrites(states(parsed, existing)).map(w => [w.value, w.replaceId ?? null, !!w.deleteOnly]);
        const imp = { id: 'imp1', memberName: m.name, date: D, type: 'shift', value: '09:00-17:00', source: 'roster_import' };

        assert.deepEqual(save(other, []), [[other, null, false]], 'a fresh change, pre-ticked');
        assert.deepEqual(save(other, [imp]), [[other, 'imp1', false]], 'replacing the previous import');
        assert.deepEqual(save(base, [imp]), [[null, 'imp1', true]], 'an import whose day is back to base is removed');
        assert.deepEqual(save(base, []), [], 'the PDF agrees with the pattern: nothing to write');

        const twoSaved = [{ id: 'm1', memberName: m.name, date: D, type: 'annual_leave', value: 'AL' },
                          { id: 'm2', memberName: m.name, date: D, type: 'annual_leave', value: 'AL' }];
        assert.deepEqual(save(other, twoSaved), [], 'a hand-recorded day is asked about, never pre-ticked');
        const asked = states(other, twoSaved);
        for (const s of asked.values()) s.chosen = 'pdf';
        const [w, ...rest] = collectRosterWrites(asked);
        assert.equal(rest.length, 0);
        assert.equal(w.value, other);
        assert.deepEqual([w.replaceId, ...w.alsoDelete].sort(), ['m1', 'm2'], 'neither saved record outlives the new one');
    });
});

// ── LEAVE OR AN ABSENCE ON A BASE REST DAY IS NOT A "REST" BUTTON (whole-app fix, Nov 2026) ──────
// Two readings "Absent or 06:00-14:00" on a base rest day were offered as "Rest" and the time: the
// rest-day guard had rewritten the absence, so the row never said Absent and never asked the swapped-
// day question every other route asks. And picking "Rest" — or entering Rest Day — wrote a correction
// over a day the base already rests, the redundant record REMOVE_IMPORT exists to avoid.
describe('an unreadable cell on a base rest day', async () => {
    const ec = await import('../roster-entry-control.js');
    const rs = await import('../roster-review-states.js');
    const WEEK = ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21'];
    /** @type {any} */ let who = null; let day = '';
    for (const x of teamMembers) {
        if (x.hidden || x.managerOnly || x.startDate) continue;
        const d = WEEK.find(w => getBaseShift(x, new Date(w + 'T12:00:00')) === 'RD');
        if (d) { who = x; day = d; break; }
    }
    const key = () => `${who.name}|${day}`;
    const read = (/** @type {string[]} */ choices, /** @type {any[]} */ existing = []) => computeCellStates({
        parsed: [{ memberName: who.name, shifts: { [day]: `UNKNOWN|${choices.join(' or ')}? (PDF unclear)` } }],
        dates: [day], choices: { [key()]: choices } }, existing);
    const record = (/** @type {any} */ ex) => [{ id: 'r1', memberName: who.name, date: day, ...ex }];

    test('a reading the rest-day guard would rewrite offers no picks — the row shows what was read', () => {
        assert.ok(who, 'a member resting on a weekday of the fixture week');
        // An absence only: leave on a base rest day is leave (owner, 30 Nov 2026), so it is offered as a pick.
        assert.notEqual(read(['AL', '06:00-14:00']).get(key()).options, null, 'leave is a reading to pick');
        for (const absence of ['SICK']) {
            const s = read([absence, '06:00-14:00']).get(key());
            assert.equal(s.state, 'UNREADABLE');
            assert.equal(s.options, null, `${absence}: never a "Rest" button`);
            assert.match(s.parsedShift, /06:00-14:00/, 'the readings stay on the row');
        }
    });

    test('…and entering that absence asks the swapped-day question, as everywhere else', () => {
        const st = read(['SICK', '06:00-14:00']);
        const s = st.get(key());
        s.draft = { type: 'sick', from: '', to: '', open: true };
        ec.commitEntry(s);
        assert.equal(s.entered, null, 'unanswered writes nothing');
        assert.match(ec.entryControlHtml(key(), s, day), /Was it a swapped working day\?/);
    });

    test('a rest day picked or entered over a base rest day writes nothing new — and clears what was there', () => {
        const pickRest = (/** @type {any[]} */ existing) => {
            const st = read(['RD', '06:00-14:00'], existing);
            const s = st.get(key());
            s.chosen = s.options.findIndex((/** @type {any} */ o) => o.display === 'RD');
            return collectRosterWrites(st).map(w => [w.value, w.replaceId ?? null, !!w.deleteOnly]);
        };
        assert.deepEqual(pickRest([]), [], 'nothing saved there: nothing to write');
        assert.deepEqual(pickRest(record({ type: 'shift', value: '06:00-14:00', source: 'roster_import' })), [[null, 'r1', true]],
            'an earlier import there is cleared, not covered by a correction');
        const enterRest = (/** @type {any[]} */ existing) => {
            const st = computeCellStates({ parsed: [{ memberName: who.name, shifts: { [day]: 'UNKNOWN|SEE CEM' } }], dates: [day] }, existing);
            const s = st.get(key());
            s.draft = { type: 'correction', from: '', to: '', open: true };
            ec.commitEntry(s);
            return { s, writes: collectRosterWrites(st) };
        };
        const { s, writes } = enterRest([]);
        assert.deepEqual(writes, []);
        assert.match(ec.entryControlHtml(key(), s, day), /nothing new is recorded/, 'and the hint does not say "will be saved"');
        assert.equal(rs.reviewOutcome(new Map([[key(), s]])).unreadable, 0, 'an answer, not a cell nobody read');
        assert.deepEqual(enterRest(record({ type: 'shift', value: '06:00-14:00', source: 'manual' })).writes.map(w => [w.deleteOnly, w.replaceId]),
            [[true, 'r1']], 'over a hand-recorded entry the day goes back to its rest day');
    });

    test('on a WORKED base day nothing changes: the readings are offered, and Rest Day is a correction', () => {
        const worked = WEEK.find(d => /^\d{2}:/.test(getBaseShift(who, new Date(d + 'T12:00:00'))));
        assert.ok(worked, 'the fixture member works a day that week');
        const k = `${who.name}|${worked}`;
        const st = computeCellStates({ parsed: [{ memberName: who.name, shifts: { [worked]: 'UNKNOWN|Absent or 06:00-14:00? (PDF unclear)' } }],
            dates: [worked], choices: { [k]: ['SICK', '06:00-14:00'] } }, []);
        const s = st.get(k);
        assert.deepEqual(s.options.map((/** @type {any} */ o) => o.display), ['SICK', '06:00-14:00']);
        s.chosen = null; s.draft = { type: 'correction', from: '', to: '', open: true };
        ec.commitEntry(s);
        assert.deepEqual(collectRosterWrites(st).map(w => w.value), ['RD']);
    });
});

// ── A ROW NOBODY READ (decided default, whole-app fix, Nov 2026) ─────────────────────────────────
// A blank weekday is a question and a blank Sunday a rest day — so for a member printed on a second
// sheet who works most of the week elsewhere, every weekday was asked about while the Sunday was taken
// as an answer and PRE-TICKED: "Update → Rest" over a rostered Sunday, or "Back to normal" over Sunday work
// an earlier upload had recorded. When Monday to Saturday are all unread, the Sunday is unread too.
describe('a row whose Monday to Saturday were all unread', () => {
    const SUNDAY = '2026-11-15';
    const DATES = ['2026-11-15', '2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21'];
    const LABELS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const who = teamMembers.find(/** @param {any} x */ x => !x.hidden && !x.managerOnly && !x.startDate
        && /^\d{2}:\d{2}-\d{2}:\d{2}$/.test(getBaseShift(x, new Date(SUNDAY + 'T12:00:00'))));
    const blankWeek = (/** @type {string} */ sunday) => Object.fromEntries(DATES.map((d, i) =>
        [d, i === 0 ? sunday : `UNKNOWN|no ${LABELS[i]} cell was read — check the PDF`]));
    const sunday = (/** @type {Record<string,string>} */ shifts, /** @type {any[]} */ existing = []) => {
        const states = computeCellStates({ parsed: [{ memberName: who.name, shifts }], dates: DATES }, existing);
        return { s: states.get(`${who.name}|${SUNDAY}`), writes: collectRosterWrites(states) };
    };

    test('its blank Sunday is a question too — never a ticked "Update → Rest" over a rostered Sunday', () => {
        assert.ok(who, 'a member rostered on the fixture Sunday');
        const { s, writes } = sunday(blankWeek('RD'));
        assert.deepEqual([s.state, s.chosen], ['UNREADABLE', null]);
        assert.match(s.parsedShift, /^UNKNOWN\|Sunday \(rest day\) — nothing else on this row was read/);
        assert.deepEqual(writes, []);
    });

    test('…nor a ticked "Back to normal" over Sunday work an earlier upload recorded', () => {
        const imp = [{ id: 'i1', memberName: who.name, date: SUNDAY, type: 'rdw', value: '10:00-14:00', source: 'roster_import' }];
        const { s, writes } = sunday(blankWeek('RD'), imp);
        assert.equal(s.state, 'UNREADABLE');
        assert.deepEqual(writes, []);
    });

    test('a Sunday time on such a row is held for an answer as well, and says what was read', () => {
        const { s } = sunday(blankWeek('10:00-14:00'));
        assert.equal(s.state, 'UNREADABLE');
        assert.match(s.parsedShift, /Sunday \(10:00-14:00\)/);
    });

    // O1 (owner, 16 Dec 2026). ONE weekday read used to be enough to make the Sunday an answer — and the
    // measured second-roster person (one Saturday read, the rest blank) then had a TICKED "Early → Rest" over
    // the worked Sunday the main sheet's import had just written. A partly read row's Sunday rest day is a
    // question wherever it would REMOVE WORK; a fully read row's is still the answer the blank-cell rule says.
    const baseOf = (/** @type {string} */ d) => getBaseShift(who, new Date(d + 'T12:00:00'));
    const fullWeek = (/** @type {string} */ sunday) => Object.fromEntries(DATES.map((d, i) => [d, i === 0 ? sunday : baseOf(d)]));

    test('a PARTLY read row: its Sunday rest day over a rostered Sunday is a question, never a ticked change', () => {
        const shifts = { ...blankWeek('RD'), [DATES[6]]: baseOf(DATES[6]) };   // only the Saturday read
        const { s, writes } = sunday(shifts);
        assert.deepEqual([s.state, s.chosen], ['UNREADABLE', null]);
        assert.match(s.parsedShift, /^UNKNOWN\|Sunday \(rest day\) — part of this row wasn’t read; check the PDF$/);
        assert.deepEqual(writes.filter(w => w.date === SUNDAY), []);
        assert.equal(sunday({ ...shifts, [SUNDAY]: '10:00-14:00' }).s.state, 'DIFF', 'a Sunday TIME takes no work away: an answer');
        // Its other days are answers, as on any row: a rest day read over a worked weekday is a ticked change.
        const day = DATES.slice(1, 6).find(d => /^\d/.test(baseOf(d))) ?? '';
        const weekday = computeCellStates({ parsed: [{ memberName: who.name, shifts: { ...shifts, [day]: 'RD' } }], dates: DATES }, []).get(`${who.name}|${day}`);
        assert.deepEqual([weekday.state, weekday.parsedShift, weekday.chosen], ['DIFF', 'RD', true]);
    });

    test('…nor over Sunday work the MAIN sheet\'s import recorded (the audit\'s p6)', () => {
        const imp = [{ id: 'p', memberName: who.name, date: SUNDAY, type: 'rdw', value: baseOf(SUNDAY), source: 'roster_import' }];
        const { s, writes } = sunday({ ...blankWeek('RD'), [DATES[6]]: '08:00-16:00' }, imp);
        assert.equal(s.state, 'UNREADABLE');
        assert.deepEqual(writes.filter(w => w.date === SUNDAY), [], 'the main sheet’s import was replaced by a rest day');
    });

    test('a partly read row whose Sunday rest takes NO work away stays an answer', () => {
        const rester = teamMembers.find(/** @param {any} x */ x => !x.hidden && !x.managerOnly && !x.startDate
            && ['RD', 'OFF'].includes(getBaseShift(x, new Date(SUNDAY + 'T12:00:00'))));
        assert.ok(rester, 'premise: a member who rests on the fixture Sunday');
        const shifts = { ...blankWeek('RD'), [DATES[6]]: '08:00-16:00' };
        const at = (/** @type {any[]} */ existing) => computeCellStates({ parsed: [{ memberName: rester.name, shifts }], dates: DATES }, existing)
            .get(`${rester.name}|${SUNDAY}`);
        assert.equal(at([]).state, 'MATCH', 'a rest Sunday read as rest, nothing saved: nothing to ask');
        // …but worked Sunday a saved record holds is work the rest day would remove.
        const worked = [{ id: 'w', memberName: rester.name, date: SUNDAY, type: 'rdw', value: '10:00-14:00', source: 'roster_import' }];
        assert.equal(at(worked).state, 'UNREADABLE', 'a saved worked Sunday is taken away by the rest day');
    });

    test('EVERY weekday read: the Sunday is the answer the blank-cell rule says — a ticked change', () => {
        const { s } = sunday(fullWeek('RD'));
        assert.deepEqual([s.state, s.chosen], ['DIFF', true], 'a rostered Sunday read as rest is a ticked change');
    });
});

// ── THE SUMMARY AND THE SAVE BUTTON COUNT THE SAVE'S OWN WRITES (whole-app fix, Nov 2026) ─────────
// They were a second pass over the same state, in the coordinator, held to the collector only by a
// browser test asserting what was written. `reviewOutcome` counts what `collectRosterWrites` returns.
describe('reviewOutcome — what the summary and the Save button say', () => {
    const D = '2026-06-16';
    const states = (/** @type {any[]} */ list) => new Map(list.map((s, i) => [`P${i}|${D}`,
        { baseShift: '06:00-14:00', manualId: null, otherRecordIds: [], ...s }]));

    test('every write the collector returns is counted, a delete as a clear — and nothing else is', async () => {
        const { reviewOutcome } = await import('../roster-review-states.js');
        const m = states([
            { state: 'DIFF', chosen: true, parsedShift: '07:00-15:00' },
            { state: 'DIFF', chosen: false, parsedShift: '07:00-15:00' },
            { state: 'REMOVE_IMPORT', chosen: true, manualId: 'i1' },
            // "Rest day — leave it" over an old import DELETES it: a clear, not a shift updated.
            { state: 'GUARDED', guarded: 'rest-day', parsedShift: 'SICK', chosen: 'free', manualId: 'i2', manualValue: '10:00-18:00', manualSource: 'roster_import' },
            { state: 'GUARDED', guarded: 'rest-day', parsedShift: 'SICK', chosen: 'swapped' },
            { state: 'CONFLICT', chosen: 'pdf', parsedShift: '07:00-15:00', manualId: 'm1' },
            { state: 'CONFLICT', chosen: null, parsedShift: '07:00-15:00', manualId: 'm2' },
            { state: 'CONFLICT', chosen: 'manual', parsedShift: '07:00-15:00', manualId: 'm3' },
            { state: 'UNREADABLE', chosen: 0, options: [{ display: '07:00-15:00' }], entered: { display: '23:00-07:00' } },
        ]);
        const o = reviewOutcome(m);
        const writes = collectRosterWrites(m);
        assert.equal(writes.at(-1)?.value, '07:00-15:00', 'the reading PICKED is written, never an entry typed before it');
        assert.equal(o.updates + o.clears, writes.length, 'the button promises exactly what Save writes');
        assert.equal(o.clears, writes.filter(w => w.deleteOnly).length);
        assert.deepEqual([o.updates, o.clears, o.conflictsTotal, o.conflictsSwitched], [4, 2, 3, 1]);
        assert.equal(o.blocked, false);
    });

    test('an unread cell is one nobody has answered — a reading, an entry, or "nothing to record"', async () => {
        const { reviewOutcome } = await import('../roster-review-states.js');
        const u = { state: 'UNREADABLE', parsedShift: 'UNKNOWN|x' };
        const m = states([{ ...u, chosen: null }, { ...u, chosen: 'entered', entered: { display: '07:00-15:00' } },
            { ...u, chosen: null, leftAsRest: true }, { ...u, chosen: 0, options: [{ display: '07:00-15:00' }] }]);
        assert.equal(reviewOutcome(m).unreadable, 2, 'without the entry control, an answered rest day still looks unread');
        assert.equal(reviewOutcome(m, (/** @type {any} */ st) => !!st.leftAsRest).unreadable, 1,
            'the entry control says which rows were answered "nothing to record"');
    });

    test('held back counts only drifted rows still unticked, and a refused read is reported as one', async () => {
        const { reviewOutcome } = await import('../roster-review-states.js');
        const o = reviewOutcome(states([{ state: 'DIFF', chosen: false, drift: 'left', parsedShift: '07:00-15:00' },
            { state: 'DIFF', chosen: true, drift: 'left', parsedShift: '07:00-15:00' }, { state: 'REMOVE_IMPORT', chosen: false, drift: 'left', manualId: 'i1' },
            { state: 'DIFF', chosen: true, parsedShift: '07:00-15:00' }]));
        assert.deepEqual([o.heldBack, o.updates, o.anySuspect], [2, 2, true], 'an old entry not cleared is held back too, and one suspect person is enough to say so');
        assert.equal(reviewOutcome(states([{ state: 'DIFF', chosen: true, rosterBlocked: true }])).blocked, true);
    });

    test('the summary words: one line per kind, the hint only when something saves, nothing when empty', async () => {
        const { reviewOutcome, outcomeHtml } = await import('../roster-review-states.js');
        const zero = { blocked: false, updates: 0, clears: 0, conflictsTotal: 0, conflictsSwitched: 0, unreadable: 0, heldBack: 0, anySuspect: false };
        assert.equal(outcomeHtml(zero), '', 'nothing to say is no summary at all');
        const html = outcomeHtml({ ...zero, updates: 1, clears: 2, conflictsTotal: 2, conflictsSwitched: 1, unreadable: 1, heldBack: 3, anySuspect: true });
        for (const words of ['<strong>1</strong> day will be updated', '<strong>2</strong> old entries will be cleared',
            '<strong>2</strong> days need your choice — 1 switched to the new roster, 1 kept as you saved',
            '<strong>1</strong> cell couldn’t be read — nothing saved',
            '<strong>3</strong> days held back — the week may be a day out', 'Ticked rows will save',
            'Rows flagged as possibly a day out start unticked']) {
            assert.ok(html.includes(words), `missing: ${words}`);
        }
        // An h3, straight under the card's h2: an h4 skipped a level (axe heading-order; drawing audit B8).
        assert.match(html, /^<h3 class="ro-h">When you tap “Save changes”<\/h3>/);
        assert.ok(!outcomeHtml({ ...zero, unreadable: 2 }).includes('Ticked rows will save'), 'no hint when nothing saves');
        assert.match(outcomeHtml(reviewOutcome(states([{ state: 'DIFF', chosen: true, parsedShift: '07:00-15:00' }]))),
            /<strong>1<\/strong> day will be updated.*Ticked rows will save/, 'through the counts, one day alone included');
        assert.match(outcomeHtml({ ...zero, clears: 1 }), /<strong>1<\/strong> old entry will be cleared.*Ticked rows will save/);
    });
});

// ── A MEETING PRINTED WITH ITS TIMES ON A SUNDAY (6 Nov 2026 review) ────────────────────────────
// v25.38 began reading `MTG` over `10:00-14:00` as `MEET 10:00-14:00`, and the Sunday guard made any
// Other day a rest day — so on a rest Sunday nothing was written, a re-upload of a week imported
// before v25.38 pre-ticked DELETING its rest-day working, and on a ROSTERED Sunday it pre-ticked a
// correction that turned a worked day into rest. Through the real state machine, the three cases.
describe('computeCellStates — a timed meeting on a Sunday is Sunday work, never rest', () => {
    const SUNDAY = '2026-11-15';
    const sundayOf = (/** @type {boolean} */ worked) => teamMembers.find(/** @param {any} m */ m => !m.hidden && !m.managerOnly
        && !m.startDate && ((g => g !== 'RD' && g !== 'OFF')(getBaseShift(m, new Date(SUNDAY + 'T12:00:00'))) === worked));
    const stateFor = (/** @type {any} */ m, /** @type {any[]} */ existing = []) => computeCellStates(
        { parsed: [{ memberName: m.name, shifts: { [SUNDAY]: 'MEET 10:00-14:00' } }], dates: [SUNDAY] }, existing,
    ).get(`${m.name}|${SUNDAY}`);

    test('a rest Sunday: recorded, as rest-day working at the meeting\'s times', () => {
        const m = sundayOf(false);
        assert.ok(m, 'needs a member resting that Sunday');
        const st = stateFor(m);
        assert.equal(st.state, 'DIFF');
        assert.equal(st.chosen, true);
        assert.equal(shiftValueToOverrideType(st.displayShift, SUNDAY), 'rdw');
    });

    test('a ROSTERED Sunday: the meeting\'s times, never a correction that makes it a rest day', () => {
        const m = sundayOf(true);
        assert.ok(m, 'needs a member rostered that Sunday');
        const st = stateFor(m);
        assert.notEqual(st.displayShift, 'RD');
        assert.equal(shiftValueToOverrideType(st.displayShift, SUNDAY), 'rdw');
    });

    test('a re-upload over a week imported before v25.38 keeps its rest-day working', () => {
        const m = sundayOf(false);
        const earlier = [{ id: 'old', memberName: m.name, date: SUNDAY, type: 'rdw', value: '10:00-14:00', source: 'roster_import' }];
        assert.equal(stateFor(m, earlier).state, 'COVERED', 'not REMOVE_IMPORT, which would delete it');
    });
});

// ── A TRAINING OR MEETING DAY CAN'T BE ON A SUNDAY (owner, 7 Nov 2026) ───────────────────────────
// Printed WITHOUT times, the Sunday guard made it RD and the state machine compared that with the
// base: on a ROSTERED Sunday it was a ticked DIFF writing a correction that turned a worked day into
// rest, and a saved record there became a CONFLICT whose "use new roster" did the same. The contract
// said the row was held. It is now, whatever the base, a saved record or an earlier import says.
describe('computeCellStates — a bare training or meeting day on a Sunday is never written', () => {
    const SUNDAY = '2026-11-15';
    const sundayOf = (/** @type {boolean} */ worked) => teamMembers.find(/** @param {any} m */ m => !m.hidden && !m.managerOnly
        && !m.startDate && ((g => g !== 'RD' && g !== 'OFF')(getBaseShift(m, new Date(SUNDAY + 'T12:00:00'))) === worked));
    const stateFor = (/** @type {any} */ m, /** @type {string} */ value, /** @type {any[]} */ existing = []) => computeCellStates(
        { parsed: [{ memberName: m.name, shifts: { [SUNDAY]: value } }], dates: [SUNDAY] }, existing,
    ).get(`${m.name}|${SUNDAY}`);

    for (const value of ['MEET', 'TRG', 'TEAM RDW']) {
        test(`${value} on a ROSTERED Sunday is held and unticked — never a correction to rest`, () => {
            const m = sundayOf(true);
            assert.ok(m, 'needs a member rostered that Sunday');
            const st = stateFor(m, value);
            assert.equal(st.state, 'GUARDED');
            assert.equal(st.chosen, null);
            assert.equal(st.guarded, 'sunday-other');
            assert.deepEqual(guardedWrites(st, m.name, SUNDAY), [], 'nothing written, nothing deleted');
        });
        test(`${value} on a rest Sunday is held too`, () => {
            const m = sundayOf(false);
            assert.ok(m, 'needs a member resting that Sunday');
            assert.equal(stateFor(m, value).state, 'GUARDED');
        });
    }

    test('a saved record on that Sunday is kept: no CONFLICT offering to overwrite it', () => {
        const m = sundayOf(true);
        const manual = [{ id: 'man', memberName: m.name, date: SUNDAY, type: 'rdw', value: '14:00-22:00', source: 'manual' }];
        const st = stateFor(m, 'MEET', manual);
        assert.equal(st.state, 'GUARDED');
        assert.deepEqual(guardedWrites(st, m.name, SUNDAY), []);
        // NOR BY A "REST DAY" ANSWER (test audit, 7 Nov 2026). That answer deletes the saved record on
        // a rest-day row; a Sunday row never offers it, but the delete must not rest on the renderer
        // alone — without `swapQuestionApplies` in guardedWrites, a 'free' carried onto this row
        // deleted the very record it exists to keep, and every suite stayed green.
        assert.deepEqual(guardedWrites({ ...st, chosen: 'free' }, m.name, SUNDAY), []);
        assert.deepEqual(collectRosterWrites(new Map([[`${m.name}|${SUNDAY}`, { ...st, chosen: 'free' }]])), []);
    });

    test('an earlier import on that Sunday is kept: no REMOVE_IMPORT', () => {
        const m = sundayOf(false);
        const earlier = [{ id: 'old', memberName: m.name, date: SUNDAY, type: 'rdw', value: '10:00-14:00', source: 'roster_import' }];
        const st = stateFor(m, 'MEET', earlier);
        assert.equal(st.state, 'GUARDED');
        assert.deepEqual(guardedWrites({ ...st, chosen: 'free' }, m.name, SUNDAY), [], 'not deleted by a "rest day" answer either');
    });

    test('leave on a rostered Sunday is unchanged: layer 4 still records the rest day', () => {
        const st = stateFor(sundayOf(true), 'AL');
        assert.equal(st.state, 'DIFF');
        assert.equal(st.displayShift, 'RD');
    });

    test('the row says why, in the admin\'s words', async () => {
        const { guardCopy } = await import('../roster-review-states.js');
        assert.equal(guardCopy('sunday-other'),
            'Training and meetings can’t be on a Sunday, so nothing is recorded and the day stays as it is.');
    });
});

// ── TWO READINGS OF ONE SUNDAY CELL (7 Nov 2026 review) ─────────────────────────────────────────
describe('computeCellStates — two readings of a Sunday cell', () => {
    const SUNDAY = '2026-11-15';
    const m = teamMembers.find(/** @param {any} x */ x => !x.hidden && !x.managerOnly && !x.startDate
        && !['RD', 'OFF'].includes(getBaseShift(x, new Date(SUNDAY + 'T12:00:00'))));
    const run = (/** @type {string[]} */ cand) => computeCellStates({
        parsed:  [{ memberName: m.name, shifts: { [SUNDAY]: 'UNKNOWN|one or the other? (PDF unclear)' } }],
        dates:   [SUNDAY],
        choices: { [`${m.name}|${SUNDAY}`]: cand },
    }, []).get(`${m.name}|${SUNDAY}`);

    test('a timed meeting and its bare time are the same hours, so they are ONE pick, not none', () => {
        const c = run(['MEET 10:00-14:00', '10:00-14:00']);
        assert.equal(c.state, 'UNREADABLE');
        assert.equal(c.chosen, null, 'offered, never defaulted');
        assert.deepEqual(c.options.map(/** @param {any} o */ o => o.display), ['10:00-14:00']);
    });

    test('a bare meeting reading is never offered: it would be a Rest button over the Sunday', () => {
        const c = run(['MEET', '10:00-14:00']);
        assert.deepEqual(c.options.map(/** @param {any} o */ o => o.display), ['10:00-14:00']);
    });

    test('a lone rest day is still not offered: on a rostered Sunday it would take the shift away', () => {
        assert.equal(run(['AL', 'RD']).options, null);
    });
});

// ── AN ABSENCE ALREADY ON RECORD MUST NOT SWALLOW A WORKED SHIFT ───────────────────────────────
//
// The manual branch of `computeCellStates` has one exemption: a hand-recorded AL or absence on a
// day the member's BASE roster has as a rest day, where the PDF also shows rest, is COVERED rather
// than CONFLICT. It exists because "Use new roster" on such a CONFLICT writes correction/RD and
// DELETES the annual leave (v16.19) — so a question nobody needed to be asked is one careless tap
// from destroying a real leave day.
//
// The exemption is three conjuncts wide, and the third — `normParsed === 'RD'` — is the one that
// keeps it from applying when the PDF disagrees. Found by MUTATION: delete it and every test in
// this file stays green, while a manual AL on a rest day with `RDW|09:00-17:00` in the PDF moves
// from CONFLICT to COVERED. The comment beside the line states the rule exactly — "If the PDF
// instead shows a worked shift (an RDW on the rest day), fall through to CONFLICT so the genuine
// shift isn't dropped" — and that sentence was documented and not protected.
//
// The two costs, and they are not the same size:
//
//   DROPPING THE SHIFT is silent and it is money. The row renders COVERED, which on this surface
//     means "nothing to do", so there is nothing to approve and nothing to notice. The rest-day
//     working never reaches the calendar badge or paycalc's RDW pre-fill, and the day goes on
//     reading as leave for somebody who came in and worked it.
//
//   ASKING WHEN NOTHING CHANGED is the v16.19 defect and is not free either — but it is a row on
//     screen, with "Saved: AL" beside it, that an admin can answer. So both directions are pinned.
describe('an absence already on record must not swallow a worked shift', () => {
    const member = teamMembers.find(/** @param {any} m */ m => !m.hidden && !m.managerOnly && m.rosterType === 'main');
    const mname  = member.name;

    /**
     * A non-Sunday date this member's BASE roster has as a rest day.
     *
     * FOUND rather than named. The guard needs all three of its conditions to be genuinely in play,
     * and two of them are facts about the roster on a particular date; a hardcoded member and day
     * would hold until the next rota edit and then start passing for the wrong reason — the branch
     * would simply stop being reached, and an unreached branch is green. (Sundays are excluded
     * because they have their own rule: `normaliseCellValue` rewrites a Sunday absence to RD
     * before this branch can see it, so the test would be about the Sunday layer instead.)
     */
    const RESTDAY = (() => {
        for (let d = 1; d <= 28; d++) {
            const iso = `2026-06-${String(d).padStart(2, '0')}`;
            const dt  = new Date(iso + 'T12:00:00');
            if (dt.getDay() === 0) continue;
            const b = getBaseShift(member, dt);
            if (b === 'RD' || b === 'OFF') return iso;
        }
        throw new Error('no non-Sunday base rest day found for the absence-guard tests');
    })();

    /** @param {string} parsedVal @param {string} manualVal */
    const run = (parsedVal, manualVal) => computeCellStates(
        { parsed: [{ memberName: mname, shifts: { [RESTDAY]: parsedVal } }], dates: [RESTDAY] },
        [{
            memberName: mname, date: RESTDAY, value: manualVal, id: 'm1', source: 'manual',
            type: manualVal === 'AL' ? 'annual_leave' : 'sick',
        }],
    ).get(`${mname}|${RESTDAY}`);

    // Both values take the exemption, so both have to be checked: fixing one and not the other is
    // how a guard ends up half-applied, and AL and absence sit on the same line.
    for (const manual of ['AL', 'SICK']) {
        test(`a manual ${manual} on a rest day, with a REST-DAY WORKING in the PDF, is a CONFLICT`, () => {
            const c = run('RDW|09:00-17:00', manual);
            assert.equal(c.state, 'CONFLICT',
                'the PDF says they worked it — COVERED here would drop the shift with nothing on screen');
            assert.equal(c.manualValue, manual, 'and the row must still show what is on record');
        });

        test(`a manual ${manual} on a rest day, with a plain worked TIME in the PDF, is a CONFLICT too`, () => {
            // Same disagreement without the RDW marker — a swapped day rather than overtime. The
            // exemption must key on the PDF showing REST, not on the shape of what it shows instead.
            assert.equal(run('09:00-17:00', manual).state, 'CONFLICT');
        });

        test(`a manual ${manual} on a rest day the PDF also shows as rest stays COVERED — untouched`, () => {
            // The other direction, and the reason the exemption exists at all: turning this into a
            // CONFLICT puts a real leave day one "Use new roster" away from being deleted.
            assert.equal(run('RD', manual).state, 'COVERED');
        });
    }

    test('the exemption is about a REST DAY — the same disagreement on a worked day was never exempt', () => {
        // A guard on the guard. If the fixture above ever stopped finding a true base rest day,
        // every CONFLICT assertion in this block would pass for the wrong reason: the exemption
        // would not be reachable at all. This pins the neighbouring case explicitly, so the two
        // together say the branch is live.
        const WORKDAY = (() => {
            for (let d = 1; d <= 28; d++) {
                const iso = `2026-06-${String(d).padStart(2, '0')}`;
                const dt  = new Date(iso + 'T12:00:00');
                if (dt.getDay() === 0) continue;
                if (/^\d{2}:\d{2}-/.test(getBaseShift(member, dt))) return iso;
            }
            throw new Error('no non-Sunday base WORK day found');
        })();
        assert.notEqual(getBaseShift(member, new Date(RESTDAY + 'T12:00:00')),
            getBaseShift(member, new Date(WORKDAY + 'T12:00:00')),
            'fixture: the two dates must genuinely differ, or neither case proves anything');
        const c = computeCellStates(
            { parsed: [{ memberName: mname, shifts: { [WORKDAY]: 'RD' } }], dates: [WORKDAY] },
            [{ memberName: mname, date: WORKDAY, value: 'AL', type: 'annual_leave', source: 'manual', id: 'm2' }],
        ).get(`${mname}|${WORKDAY}`);
        assert.equal(c.state, 'CONFLICT');
    });
});

// ── detectShiftedRow — the base-roster day-drift detector ─────────────────────
// The independent (non-AI) signal: a parsed week that correlates with the member's
// own base pattern ONE DAY out is very probably a drifted AI row read.

describe('detectShiftedRow', () => {
    const MEMBER = teamMembers.find(m => m.name === 'G. Miller');
    const DATES  = ['2026-08-02', '2026-08-03', '2026-08-04', '2026-08-05', '2026-08-06', '2026-08-07', '2026-08-08'];
    const base   = (/** @type {string} */ d, off = 0) => {
        const dt = new Date(d + 'T12:00:00'); dt.setDate(dt.getDate() + off);
        return getBaseShift(MEMBER, dt);
    };
    const rowOf = (/** @type {number} */ off) =>
        Object.fromEntries(DATES.map(d => [d, base(d, off)]));

    test('a row whose values belong one day EARLIER (right drift) → "right"', () => {
        assert.equal(detectShiftedRow(MEMBER, rowOf(-1), DATES), 'right');
    });

    test('a genuine override-heavy week (sparse changes from base) → null, no false alarm', () => {
        const row = rowOf(0);
        row[DATES[1]] = 'AL';
        row[DATES[4]] = 'RDW|09:00-17:00';
        assert.equal(detectShiftedRow(MEMBER, row, DATES), null);
    });

    test('UNKNOWN cells carry no signal but the drift is still detected from the rest', () => {
        const row = rowOf(1);
        row[DATES[2]] = 'UNKNOWN|smudge';
        row[DATES[6]] = 'UNKNOWN|smudge';
        assert.equal(detectShiftedRow(MEMBER, row, DATES), 'left');
    });

    test('guards: missing member / short dates / empty shifts → null', () => {
        assert.equal(detectShiftedRow(null, rowOf(1), DATES), null);
        assert.equal(detectShiftedRow(MEMBER, rowOf(1), DATES.slice(0, 5)), null);
        assert.equal(detectShiftedRow(MEMBER, {}, DATES), null);
    });
});

// ── HOW MUCH DRIFT IT TAKES TO BE SUSPECT — the detector's SENSITIVITY ─────────────────────────
//
// `detectShiftedRow` calls a row drifted only when the ±1 alignment matches at least THREE MORE
// days than the honest one. That three is the entire sensitivity of the app's only AI-independent
// witness, and it was the one number in the function nothing was checking: `ALIGNMENT_BLOCK_THRESHOLD`
// is pinned by the breaker tests below, and the 5-of-7 floor beside this bar by its own block below
// ("THE 5-OF-7 FLOOR"), while the bar that actually decides how much gets seen could be moved by one,
// in either direction, with the whole suite green. Found by mutation, not by reading.
//
// What each direction costs:
//
//   RAISING IT halves the witness, silently. MEASURED over the real roster with every member's week
//     left-shifted (24 Dec 2026): 23 of 45 rows are detected at a bar of three, and 12 at four. The breaker needs
//     THREE suspects to refuse a read, so roughly halving per-member detection roughly halves the
//     chance a genuinely misread week is refused at all — and every row of an unrefused read stays
//     TICKED, so the default action on it is to save a week onto the wrong days for real staff.
//
//   LOWERING IT starts refusing honest reads. At two, 32 of those 45 would be called suspect on a
//     week that was read perfectly, and there is deliberately no per-row override and no "save
//     anyway": the roster would be three coincidences away from an import nobody can complete.
//
// So the assertion with teeth is the BOUNDARY, from both sides — exactly three is suspect, exactly
// two is not. One synthetic drifted row proves neither: the fixtures in the block above improve by
// six or seven, so they survive a bar of four, five OR six unchanged, which is precisely how this
// stayed unguarded while looking well covered.
describe('detectShiftedRow — the improvement bar, from both sides', () => {
    const DATES  = ['2026-08-02', '2026-08-03', '2026-08-04', '2026-08-05', '2026-08-06', '2026-08-07', '2026-08-08'];
    const ROSTER = teamMembers.filter(/** @param {any} m */ m => !m.hidden && !m.managerOnly);
    const norm   = /** @param {string} v */ v => (v === 'OFF' ? 'RD' : v);
    const baseOf = (/** @type {any} */ m, /** @type {string} */ d, off = 0) => {
        const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + off);
        return getBaseShift(m, x);
    };
    /** `m`'s own base pattern read `off` days out — the shape a collapsed column produces. */
    const shiftedRead = (/** @type {any} */ m, /** @type {number} */ off) =>
        Object.fromEntries(DATES.map(d => [d, baseOf(m, d, off)]));

    /**
     * How many days better such a read lines up at ±1 than at 0.
     *
     * FIXTURE ARITHMETIC, not a second copy of the rule. The row IS this member's base pattern at
     * ±1, so the shifted alignment matches all seven days by construction; the improvement over the
     * honest alignment is therefore just seven minus the days on which their week already looks the
     * same as the neighbouring one. Nothing here knows or restates what the detector DOES with that
     * number — which is the whole point: a helper that re-derived the verdict would agree with any
     * bar the detector happened to be using, including a mutated one.
     */
    const improvement = (/** @type {any} */ m, /** @type {number} */ off) =>
        7 - DATES.filter(d => norm(baseOf(m, d, off)) === norm(baseOf(m, d, 0))).length;

    /** Everyone on the real roster whose week moves by exactly `n` days under an `off` shift. */
    const cohort = (/** @type {number} */ off, /** @type {number} */ n) =>
        ROSTER.filter(m => improvement(m, off) === n);

    // The bar is written TWICE in the function — once per direction — so a mutation of one line
    // would survive a test of the other. Both are driven.
    for (const [off, verdict] of /** @type {[number, 'left'|'right'][]} */ ([[1, 'left'], [-1, 'right']])) {
        describe(`${verdict} drift`, () => {
            test('a week that lines up exactly THREE days better IS suspect', () => {
                const at3 = cohort(off, 3);
                assert.ok(at3.length > 0,
                    'fixture: the roster must contain members whose shifted week improves by exactly 3 — '
                    + 'without them this pins nothing. If it ever reads zero, the rota shape changed and '
                    + 'the boundary needs re-finding, not deleting.');
                for (const m of at3) {
                    assert.equal(detectShiftedRow(m, shiftedRead(m, off), DATES), verdict,
                        `${m.name} lines up 3 days better one day out and must be flagged — this is the `
                        + 'case a bar of four throws away, and it is about half of everything the detector sees');
                }
            });

            test('a week that lines up only TWO days better is NOT', () => {
                const at2 = cohort(off, 2);
                assert.ok(at2.length > 0, 'fixture: the roster must contain members who improve by exactly 2');
                for (const m of at2) {
                    // These all match seven of seven at ±1, so the `>= 5` floor is not what refuses
                    // them — the improvement bar is, and only the bar. That is what gives this case
                    // teeth against a bar of two, which would call 32 of 45 honest rows suspect.
                    assert.equal(detectShiftedRow(m, shiftedRead(m, off), DATES), null,
                        `${m.name} improves by only 2 — a pattern that simply resembles its neighbour `
                        + 'is not evidence of a misread, and treating it as such refuses good reads');
                }
            });
        });
    }

    test('the bar leaves the witness covering most of the roster, not a third of it', () => {
        // The SENSITIVITY itself, rather than one row. Stated as a SHARE so a new starter or a rota
        // edit cannot fail it on arithmetic: on 24 Dec 2026 it is 23 of 45 (51%) at a bar of three,
        // 12 of 45 (27%) at four, 32 of 45 (71%) at two. The floor sits between the first two: a
        // bar of four cannot reach it, and today's bar clears it.
        const detected = ROSTER.filter(m => detectShiftedRow(m, shiftedRead(m, 1), DATES)).length;
        assert.ok(detected / ROSTER.length >= 0.4,
            `only ${detected} of ${ROSTER.length} left-shifted weeks are detected. The breaker needs `
            + 'three suspects in one upload; at this coverage a genuinely misread roster can pass.');
    });
});

// ── THE 5-OF-7 FLOOR, FROM BOTH SIDES (test audit, 7 Nov 2026) ──────────────────────────────────
//
// Beside the improvement bar sits a second number: the ±1 alignment must match at least FIVE days.
// It was once thought pinned; it was only for raising the LEFT one, and only incidentally. Raising the right floor to six left every suite green — measured on a realistic right
// slide over the real roster, the detector's catches fell from 314 rows to 133 — and removing either
// floor, or lowering the left one to four, survived too.
//
// The fixture: a member's own week read one day out (it matches all seven days at ±1 by
// construction), with every day blanked to UNKNOWN except `keep` days whose value DIFFERS from the
// honest alignment. UNKNOWN carries no signal, so the ±1 score is exactly `keep` and the honest score
// is zero — which leaves the floor, and only the floor, to decide.
describe('detectShiftedRow — the 5-of-7 floor, from both sides', () => {
    const DATES  = ['2026-08-02', '2026-08-03', '2026-08-04', '2026-08-05', '2026-08-06', '2026-08-07', '2026-08-08'];
    const ROSTER = teamMembers.filter(/** @param {any} m */ m => !m.hidden && !m.managerOnly);
    const norm   = /** @param {string} v */ v => (v === 'OFF' ? 'RD' : v);
    const baseOf = (/** @type {any} */ m, /** @type {string} */ d, off = 0) => {
        const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + off);
        return getBaseShift(m, x);
    };
    /** The read, or null when this member's week cannot give `keep` days that differ. */
    function sparseShiftedRead(/** @type {any} */ m, /** @type {number} */ off, /** @type {number} */ keep) {
        const differs = DATES.filter(d => norm(baseOf(m, d, off)) !== norm(baseOf(m, d, 0)));
        if (differs.length < keep) return null;
        const kept = new Set(differs.slice(0, keep));
        // The OTHER direction must not also line up on every kept day, or a right slide would be
        // read as a left one (the left test runs first). Fixture choice, not the rule restated.
        const other = [...kept].filter(d => norm(baseOf(m, d, off)) === norm(baseOf(m, d, -off))).length;
        if (other >= keep) return null;
        return Object.fromEntries(DATES.map(d => [d, kept.has(d) ? baseOf(m, d, off) : 'UNKNOWN|smudge']));
    }
    /** The first member on the real roster whose week can make this read. */
    function caseFor(/** @type {number} */ off, /** @type {number} */ keep) {
        for (const m of ROSTER) {
            const row = sparseShiftedRead(m, off, keep);
            if (row) return { m, row };
        }
        return null;
    }

    for (const [off, verdict] of /** @type {[number, 'left'|'right'][]} */ ([[1, 'left'], [-1, 'right']])) {
        describe(`${verdict} drift`, () => {
            test('five readable days lining up one day out IS suspect', () => {
                const c = caseFor(off, 5);
                assert.ok(c, 'fixture: some member must have five days that differ from their neighbours');
                assert.equal(detectShiftedRow(c.m, c.row, DATES), verdict,
                    `${c.m.name}: five of seven at ±1 and none at 0 is the floor itself, and must be flagged`);
                const [day, time] = Object.entries(c.row).find(([, v]) => /^\d/.test(v)) ?? [];
                assert.equal(detectShiftedRow(c.m, { ...c.row, [String(day)]: `RDW|${time}` }, DATES), verdict, 'a turn printed as Rest Day Working is evidence too');
            });

            test('four readable days is NOT, however clean the alignment', () => {
                const c = caseFor(off, 4);
                assert.ok(c, 'fixture: some member must have four days that differ from their neighbours');
                assert.equal(detectShiftedRow(c.m, c.row, DATES), null,
                    `${c.m.name}: four matching days is too little evidence to untick a member's week`);
            });
        });
    }
});

// ── A TIE IS A LEFT SLIDE, AT BOTH LEVELS (review, Nov 2026) ───────────────────────────────────
//
// Where both one-day-out alignments fit a row equally, or as many rows slide each way, the answer
// is LEFT — the slide a skipped blank Sunday column produces, the failure this breaker was built for.
// It decides which side of the breaker's count a tied row joins, and which cause the stop banner
// names. Neither choice was pinned: either `>=` could become `>` with every test green.
describe('detectShiftedRow / assessRosterAlignment — a tie is read as the left slide', () => {
    const DATES = ['2026-08-02', '2026-08-03', '2026-08-04', '2026-08-05', '2026-08-06', '2026-08-07', '2026-08-08'];
    const baseOf = (/** @type {any} */ m, /** @type {string} */ d, off = 0) => {
        const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + off);
        const v = getBaseShift(m, x);
        return v === 'OFF' ? 'RD' : v;
    };

    test('a row that fits a day early exactly as well as a day late is called left', () => {
        // An invented member on a real line: the CES pattern's week 2 has the shape a tie needs.
        const member = { name: 'A. Person', rosterType: 'ces', currentWeek: 2, role: 'CES' };
        const read = ['RD', 'RD', '14:30-23:45', 'RD', '14:30-23:45', '15:30-00:30', 'RD'];
        const row = Object.fromEntries(DATES.map((d, i) => [d, read[i]]));
        // FIXTURE PREMISE, by plain counting — not the rule restated: equal at ±1, at least five, and
        // three better than the honest alignment, so only the tie-break decides.
        const score = (/** @type {number} */ off) => DATES.filter((d, i) => read[i] === baseOf(member, d, off)).length;
        assert.deepEqual([score(0), score(1), score(-1)], [2, 5, 5], 'the line changed shape — find another tie, do not delete this');
        assert.equal(detectShiftedRow(member, row, DATES), 'left');
    });

    test('three slide left and three slide right: the read is refused, and named as the left slide', () => {
        const ROSTER = teamMembers.filter(/** @param {any} m */ m => !m.hidden && !m.managerOnly);
        const shifted = (/** @type {any} */ m, /** @type {number} */ off) => Object.fromEntries(DATES.map(d => [d, baseOf(m, d, off)]));
        const left = ROSTER.filter(m => detectShiftedRow(m, shifted(m, 1), DATES) === 'left').slice(0, 3);
        const right = ROSTER.filter(m => !left.includes(m) && detectShiftedRow(m, shifted(m, -1), DATES) === 'right').slice(0, 3);
        assert.deepEqual([left.length, right.length], [3, 3], 'fixture: the roster must have three of each');
        const later = right.map(m => ({ memberName: m.name, shifts: shifted(m, -1) }));
        const a = assessRosterAlignment({ dates: DATES, parsed: [...left.map(m => ({ memberName: m.name, shifts: shifted(m, 1) })), ...later] });
        assert.equal(a.blocked, true);
        assert.equal(a.direction, 'left');
        assert.deepEqual(a.suspects, left.map(m => m.name));
        // Three who slid right alone are refused the same way, and the stop says a day LATER.
        const r = assessRosterAlignment({ dates: DATES, parsed: later });
        assert.deepEqual([r.blocked, r.direction, r.suspects], [true, 'right', right.map(m => m.name)]);
        assert.match(stopCopy(r, 'three people'), /shifted a day later — three people\..* a sign a cell was misread/);
    });
});

// ── shiftDisplay / manualShiftDisplay — the review table's pure formatters (v18.85) ─────────────
// Both were module-private and reachable only through the DOM-heavy review table, so their
// branches (unreadable sentinel, RDW re-encoding, Other-family detail, Sunday promotion) went
// unpinned. They are pure, so they are worth asserting directly.

describe('shiftDisplay', () => {
    test('an UNREADABLE cell shows the raw text, escaped, and no badge', () => {
        // Upper case, as the server sends what it could not read (`normaliseShift` upper-cases it).
        const html = shiftDisplay('UNKNOWN|<B>7A</B>');
        assert.match(html, /review-shift-unreadable/);
        assert.match(html, /couldn’t read/);
        assert.ok(!html.includes('<B>'), 'raw PDF text must be escaped, never injected as markup');
        assert.match(html, /&lt;B&gt;7A&lt;\/B&gt;/);
    });

    test('a sentence the IMPORT wrote is shown as its own words, never quoted as the PDF\'s (review, Nov 2026)', async () => {
        // Built by the server's own code, so a reworded sentence is still a sentence here.
        const { createRequire } = await import('node:module');
        const require = createRequire(REPO_ROOT_URL);
        const { normaliseShift } = require('./functions/roster-parse-helpers.js');
        const { blankCellMeaning } = require('./functions/cell-day-rules.js');
        const quiet = (/** @type {() => any} */ fn) => { const w = console.warn; console.warn = () => {}; try { return fn(); } finally { console.warn = w; } };
        const unread = quiet(() => normaliseShift('see cem <i>x</i>'));
        assert.match(shiftDisplay(unread), /couldn’t read “SEE CEM &lt;I&gt;X&lt;\/I&gt;”/, 'what the PDF said is still quoted, escaped');
        for (const sentence of [blankCellMeaning(1, 'Monday'), 'UNKNOWN|06:00-14:00 was read here, but this cell is empty on the PDF — the row may be a day out',
            'UNKNOWN|Rest day or 10:00-18:00? (PDF unclear)']) {
            const html = shiftDisplay(sentence);
            assert.doesNotMatch(html, /couldn’t read/, `the import's words were dressed as the PDF's: ${html}`);
            assert.ok(html.includes(sentence.slice('UNKNOWN|'.length)), 'and they are shown whole');
        }
    });

    test('an RDW-encoded value shows the RDW badge plus the plain time', () => {
        const html = shiftDisplay('RDW|08:00-16:00');
        assert.match(html, /08:00-16:00/);
        assert.ok(!html.includes('RDW|'), 'the pipe encoding must never reach the rendered output');
    });

    test('a worked SUNDAY is displayed as RDW — Sundays are uncontracted, so any work is overtime', () => {
        const sun = shiftDisplay('08:00-16:00', SUN);
        const mon = shiftDisplay('08:00-16:00', MON);
        assert.notEqual(sun, mon, 'the Sunday badge must differ from the weekday one');
        assert.match(sun, /08:00-16:00/, 'the time is still shown');
    });

    test('an Other-family value shows its RDW marker and times, not the badge alone', () => {
        // TRG vs TRG RDW decides between "nothing to pay" and the 8h RDW default, so the review
        // must surface the difference.
        assert.match(shiftDisplay('TRG RDW'), /RDW/);
        assert.match(shiftDisplay('IND 09:00-17:00'), /09:00-17:00/);
        const bare = shiftDisplay('TRG');
        assert.ok(!/review-shift-time/.test(bare), 'a bare flavour has no time detail to show');
    });

    test('a non-time value (RD/AL) renders the badge alone', () => {
        assert.ok(!/review-shift-time/.test(shiftDisplay('RD')));
        assert.ok(!/review-shift-time/.test(shiftDisplay('AL')));
    });
});

describe('manualShiftDisplay', () => {
    test('a saved RDW override is re-encoded so it shows the RDW badge, not an ordinary shift', () => {
        // RDW-ness lives in `type`, not the value — without the re-encode the admin could not tell
        // a saved RDW from a normal shift when resolving a CONFLICT (v16.19).
        const asRdw    = manualShiftDisplay({ manualValue: '08:00-16:00', manualType: 'rdw' });
        const asNormal = manualShiftDisplay({ manualValue: '08:00-16:00', manualType: 'shift' });
        assert.notEqual(asRdw, asNormal, 'an RDW override must not render identically to a plain shift');
        assert.equal(asRdw, shiftDisplay('RDW|08:00-16:00'));
    });

    test('a non-rdw type passes the value straight through', () => {
        assert.equal(manualShiftDisplay({ manualValue: 'AL', manualType: 'annual_leave' }), shiftDisplay('AL'));
    });

    test('an rdw type with a non-time value is not re-encoded', () => {
        assert.equal(manualShiftDisplay({ manualValue: 'RD', manualType: 'rdw' }), shiftDisplay('RD'));
    });
});

// ── ZERO-LENGTH RANGES CANNOT REACH FIRESTORE (v20.39, audit §24) ──────────────────────────────
//
// The server refuses equal start/end in `normaliseShift`. This is the second lock on the same door,
// and it is not redundant: the review table's CONFLICT picker lets an admin choose between two
// candidate readings, and a hand-edited cell takes this path without passing the server normaliser
// again. Skipping is the safe failure — the day keeps what it had rather than gaining a shift that
// every duration helper would read as 24 hours.
describe('isZeroLengthRange', () => {
    test('catches equal times, in both the bare and RDW-encoded forms', () => {
        for (const v of ['08:00-08:00', '00:00-00:00', '23:59-23:59', 'RDW|08:00-08:00']) {
            assert.equal(isZeroLengthRange(v), true, `${v} should be refused`);
        }
    });

    test('leaves genuine overnight and ordinary ranges alone', () => {
        // Equality, not "end < start" — an overnight shift is ordinary on this roster and a guard
        // that caught it would silently drop real night work.
        for (const v of ['22:00-06:00', '00:00-08:00', '08:00-16:00', 'RDW|22:00-06:00', '08:00-08:01']) {
            assert.equal(isZeroLengthRange(v), false, `${v} is legitimate and must be written`);
        }
    });

    test('ignores non-time values rather than guessing at them', () => {
        // AL / SICK / SPARE / the Other family all pass through this path; a loose regex here would
        // start dropping them.
        for (const v of ['AL', 'SICK', 'SPARE', 'RD', 'TRG RDW', 'UNKNOWN|08:00', '']) {
            assert.equal(isZeroLengthRange(v), false, `${v} must not be treated as a zero-length range`);
        }
    });
});

// …and the ENTRY control is the third place a time is authored, so it must refuse there too, at the
// point of typing. Before, 06:00–06:00 was accepted, counted, reported "Done", and then dropped by
// `saveRosterWrites` without a word — the admin was told a day was saved that was not.
describe('the review entry control refuses equal start and end', () => {
    test('a Shift or RDW entry whose times are equal is not committed, and the hint says why', async () => {
        const { commitEntry, entryControlHtml } = await import('../roster-entry-control.js');
        for (const type of ['shift', 'rdw']) {
            const s = { draft: { type, from: '06:00', to: '06:00', open: true }, baseShift: '06:00-14:00', date: MON };
            commitEntry(s);
            assert.equal(s.chosen, undefined, `${type}: nothing is chosen`);
            assert.equal(s.entered, null, `${type}: nothing is entered`);
            assert.match(entryControlHtml(`G. Miller|${MON}`, s, MON), /Start and end times are the same/);
        }
        const ok = { draft: { type: 'shift', from: '22:00', to: '06:00', open: true }, baseShift: '06:00-14:00', date: MON };
        commitEntry(ok);
        assert.equal(ok.chosen, 'entered', 'an overnight range is ordinary and still commits');
    });
});

// ── ONE "COULDN'T READ" CHIP FOR BOTH UNREADABLE ROWS (polish round 2, owner-approved) ─────────
//
// Both unreadable row shapes say "Couldn't read" until answered. The one offering two readings
// wore the DECISION style (`act-choice`) from the start, so the identical words looked like two
// different problems. The style is now `act-read` until something will be written. Presentation
// only: the helper reads `chosen` and never sets it. The render and the in-place patches are
// driven through the real table by e2e/operations-roster.spec.js; this pins the rule every one of them calls.
describe('unreadableTagClass — the chip style on an unreadable row', () => {
    const options = [{ value: '06:00-14:00', display: '06:00-14:00' }, { value: 'RD', display: 'RD' }];
    test('unanswered is "couldn\'t read" on BOTH shapes', async () => {
        const { unreadableTagClass } = await import('../roster-review-states.js');
        assert.equal(unreadableTagClass({ chosen: null }), 'act-read', 'garbled, nothing offered');
        assert.equal(unreadableTagClass({ chosen: null, options }), 'act-read',
            'two readings offered and none picked must look like the garbled row, not like a decision');
    });
    test('answered — a picked reading or a finished entry — is the decision style', async () => {
        const { unreadableTagClass } = await import('../roster-review-states.js');
        assert.equal(unreadableTagClass({ chosen: 0, options }), 'act-choice');
        assert.equal(unreadableTagClass({ chosen: 1, options }), 'act-choice');
        assert.equal(unreadableTagClass({ chosen: 'entered', entered: '06:00-14:00' }), 'act-choice');
        assert.equal(unreadableTagClass({ chosen: 'entered', entered: '06:00-14:00', options }), 'act-choice');
    });
    test('an answer that would write nothing is still unanswered', async () => {
        const { unreadableTagClass } = await import('../roster-review-states.js');
        assert.equal(unreadableTagClass({ chosen: 'entered', entered: null, options }), 'act-read',
            'an entry that composed to nothing writes nothing');
        assert.equal(unreadableTagClass({ chosen: 5, options }), 'act-read', 'an index with no reading behind it');
        assert.equal(unreadableTagClass(undefined), 'act-read');
    });
    test('patchEntryRow applies the same rule while an entry is typed', async () => {
        const { patchEntryRow } = await import('../roster-entry-control.js');
        /** A row holding only the tag — the part of the DOM `patchEntryRow` restyles. */
        const rowWith = (/** @type {string} */ cls) => {
            const set = new Set(['roster-act', cls]);
            const act = { textContent: '', classList: { toggle: (/** @type {string} */ c, /** @type {boolean} */ on) => { if (on) set.add(c); else set.delete(c); } }, set };
            const rowClasses = new Set(['roster-change-row']);
            return { act, rowClasses, row: {
                querySelector: (/** @type {string} */ q) => (q === '.roster-act' ? act : null),
                classList: { toggle: (/** @type {string} */ c, /** @type {boolean} */ on) => { if (on) rowClasses.add(c); else rowClasses.delete(c); } },
            } };
        };
        const unanswered = rowWith('act-choice');                 // what an options row used to wear
        patchEntryRow(/** @type {any} */ (unanswered.row), false, { chosen: null, options });
        assert.ok(unanswered.act.set.has('act-read') && !unanswered.act.set.has('act-choice'));
        assert.equal(unanswered.act.textContent, 'Couldn’t read');
        assert.ok(unanswered.rowClasses.has('roster-change-unreadable'), 'the row tint follows the chip');

        const picked = rowWith('act-choice');                     // a reading picked, entry half-done
        patchEntryRow(/** @type {any} */ (picked.row), false, { chosen: 0, options });
        assert.ok(picked.act.set.has('act-choice') && !picked.act.set.has('act-read'));
        assert.equal(picked.act.textContent, 'Your choice');
        assert.ok(!picked.rowClasses.has('roster-change-unreadable'));

        const entered = rowWith('act-read');
        patchEntryRow(/** @type {any} */ (entered.row), true, { chosen: 'entered', entered: '06:00-14:00' });
        assert.ok(entered.act.set.has('act-choice') && !entered.act.set.has('act-read'));
        assert.equal(entered.act.textContent, 'Your entry');
    });
});


// ── FAILING CLOSED ON A SHIFTED READ (v22.16, external review) ────────────────────────────────
//
// ORGANISED BY WHAT EACH WRONG ANSWER COSTS, and the two directions are not remotely symmetric.
//
//   ACCEPTING A SHIFTED READ writes an entire week onto the wrong days for real staff — silently,
//     because a shifted row still looks like a perfectly ordinary roster. It is then acted on:
//     people come in on the wrong day and pay is calculated from it. That is the shipped defect,
//     and it survived because the last line of defence was a WARNING above a fully-ticked list.
//
//   REFUSING A GOOD READ costs the admin a re-upload. Annoying, visible, and instantly correctable.
//
// So these tests lean hard on the first and keep only enough of the second to stop the gate
// becoming one nobody can get past.
//
// Driven through `computeCellStates` — the ENTRY POINT — not through `detectShiftedRow`, which is
// already tested above and was already correct. The defect was never the detector; it was what the
// pipeline DID with what the detector said. A perfect helper whose answer is discarded is exactly
// the failure shape this repo names in CLAUDE.md.

// ── THE SAFETY RULE THAT DISARMED THE SAFETY NET (v22.19) ───────────────────────────────────────
//
// v22.16 flagged every plain-time Sunday on the SERVER as UNREADABLE, reasoning that a genuinely
// worked Sunday carries an RDW marker. Three real rosters disproved the premise (21 worked Sundays,
// none marked). But the sharper problem is what it did to THIS detector.
//
// `detectShiftedRow` scores only cells that are not UNKNOWN. On a left-shifted row the Sunday cell
// holds MONDAY's real value — which matches the base roster at offset +1, so it is a positive
// contributor to exactly the score that identifies the drift. Flagging it deleted that.
//
// MEASURED over the whole roster, every row left-shifted (24 Dec 2026): 23 members are detected
// without the flag and 16 with it. With a batch threshold of three, losing any can take a read
// from REFUSED to accepted — which is the hazard, and it is why the fix was to remove the
// preprocessing rather than to loosen the detector.
describe('a flagged Sunday is drift evidence deleted', () => {
    const DATES = ['2026-08-02', '2026-08-03', '2026-08-04', '2026-08-05', '2026-08-06', '2026-08-07', '2026-08-08'];
    /** `m`'s own base pattern read one day out — the shape a collapsed blank Sunday produces. */
    const leftShifted = (/** @type {any} */ m) => Object.fromEntries(DATES.map(d => {
        const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + 1);
        return [d, getBaseShift(m, x)];
    }));

    test('the Sunday cell is what makes a left drift detectable at all, for some members', () => {
        // Not "for every member" — most rows have margin. The point is that some do not, and those
        // are the ones a threshold of three is counting.
        const roster = teamMembers.filter(/** @param {any} m */ m => !m.hidden && !m.managerOnly);
        let withCell = 0, withoutCell = 0;
        for (const m of roster) {
            const row = leftShifted(m);
            if (detectShiftedRow(m, row, DATES)) withCell++;
            const blinded = { ...row, [DATES[0]]: 'UNKNOWN|flagged' };
            if (detectShiftedRow(m, blinded, DATES)) withoutCell++;
        }
        assert.ok(withCell > 0, 'the fixture must actually produce detectable drift');
        assert.ok(withoutCell < withCell,
            `blinding the Sunday must LOSE detections — it lost ${withCell - withoutCell} of ${withCell}. `
            + 'If this ever reads zero, either the detector stopped scoring Sunday or the roster '
            + 'changed shape; both are worth knowing before anyone re-adds a Sunday preprocessing rule.');
    });

    test('an UNKNOWN cell contributes nothing to the score — the mechanism, stated once', () => {
        // WHICH member loses its detection depends on the week, so the fixture FINDS one rather
        // than naming one. A hardcoded name here passed on the week it was written against and
        // would have gone quietly wrong on the next — the same class of staleness the roster
        // fixtures elsewhere in this file are built from the real detector to avoid.
        const roster = teamMembers.filter(/** @param {any} m */ m => !m.hidden && !m.managerOnly);
        const victim = roster.find(/** @param {any} m */ (m) => {
            const row = leftShifted(m);
            return detectShiftedRow(m, row, DATES)
                && !detectShiftedRow(m, { ...row, [DATES[0]]: 'UNKNOWN|flagged' }, DATES);
        });
        assert.ok(victim, 'at least one member must lose its detection when the Sunday is blinded');
        const row = leftShifted(victim);
        assert.equal(detectShiftedRow(victim, row, DATES), 'left', 'detectable with all seven cells');
        assert.equal(detectShiftedRow(victim, { ...row, [DATES[0]]: 'UNKNOWN|flagged' }, DATES), null,
            `and silent with the Sunday blinded (${victim.name})`);
    });
});

// ── The PDF's own grid, folded into the same verdict (v22.31) ──────────────────────────────────
//
// The server (functions/roster-geometry.js) refuses a row whose AI-read day lands in a physically
// EMPTY cell and returns those names as `geometryRefused`. These pin that the client treats such a
// row exactly as it treats a base-roster drift — unticked, explained, counted by the breaker —
// through ONE wiring, and that the words never borrow a direction geometry does not have.
describe('a row the PDF\'s own grid refused fails closed the same way', () => {
    const MEMBER = teamMembers.find(/** @param {any} m */ m => m.name === 'G. Miller');
    const DATES  = ['2026-08-02', '2026-08-03', '2026-08-04', '2026-08-05', '2026-08-06', '2026-08-07', '2026-08-08'];
    /** An HONEST week — the base pattern read on the right days — so the base-roster detector is silent. */
    const honest = (/** @type {any} */ m) => Object.fromEntries(DATES.map(d => [d, getBaseShift(m, new Date(d + 'T12:00:00'))]));
    const others = teamMembers.filter(/** @param {any} m */ m => !m.hidden && !m.managerOnly && m.rosterType === 'main' && m.name !== 'G. Miller');
    const states = (/** @type {any} */ parsedResult) => computeCellStates(parsedResult, []);
    // ('REMOVE_INPUT' stood here beside REMOVE_IMPORT — no such state exists; test audit, 7 Nov 2026.)
    const writable = (/** @type {Map<string,any>} */ st) =>
        [...st.values()].filter(c => (c.state === 'DIFF' || c.state === 'REMOVE_IMPORT') && c.chosen !== false);

    test('a geometry-refused member\'s rows start UNTICKED even though the base roster sees no drift', () => {
        const parsed = [{ memberName: 'G. Miller', shifts: { ...honest(MEMBER), [DATES[1]]: '22:00-06:00' } }];
        assert.equal(assessRosterAlignment({ parsed, dates: DATES }).byMember.get('G. Miller'), undefined, 'fixture: the detector must be silent');
        const st = states({ parsed, dates: DATES, geometryRefused: ['G. Miller'] });
        assert.equal(writable(st).length, 0, 'nothing selected');
        assert.ok([...st.values()].filter(c => c.state === 'DIFF').every(c => c.drift === 'geometry'), 'and every cell says which witness');
    });

    test('without the field, the same read is saved as before — the fold-in is inert when the server says nothing', () => {
        const parsed = [{ memberName: 'G. Miller', shifts: { ...honest(MEMBER), [DATES[1]]: '22:00-06:00' } }];
        const st = states({ parsed, dates: DATES });
        assert.ok(writable(st).length > 0);
    });

    test('a base-roster verdict keeps its DIRECTION when geometry also refuses the row', () => {
        const rowFor = (/** @type {any} */ m, off) => Object.fromEntries(DATES.map(d => {
            const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + off); return [d, getBaseShift(m, x)]; }));
        const drifter = teamMembers.find(/** @param {any} m */ m => !m.hidden && !m.managerOnly && m.rosterType === 'main'
            && detectShiftedRow(m, rowFor(m, 1), DATES) === 'left');
        const a = assessRosterAlignment({ parsed: [{ memberName: drifter.name, shifts: rowFor(drifter, 1) }], dates: DATES, geometryRefused: [drifter.name] });
        assert.equal(a.byMember.get(drifter.name), 'left', 'the more specific verdict wins');
        assert.deepEqual(a.geometryRefused, [drifter.name], 'but the refusal is still recorded');
    });

    test('geometry refusals count toward the breaker, and three of them REFUSE the whole read', () => {
        const names = [MEMBER, ...others.slice(0, ALIGNMENT_BLOCK_THRESHOLD - 1)];
        const parsed = names.map(m => ({ memberName: m.name, shifts: honest(m) }));
        const a = assessRosterAlignment({ parsed, dates: DATES, geometryRefused: names.map(m => m.name) });
        assert.equal(a.blocked, true);
        assert.equal(a.direction, null, 'no directional evidence → no direction claimed');
        assert.deepEqual([...a.suspects].sort(), names.map(m => m.name).sort());
        const st = states({ parsed, dates: DATES, geometryRefused: names.map(m => m.name) });
        assert.ok([...st.values()].every(c => c.rosterBlocked));
    });

    // Whole-app fix, Nov 2026: the hard gate in `collectRosterWrites` reads `rosterBlocked` off each
    // cell, and the UNREADABLE branch never stamped it — so an answered unreadable cell on a refused
    // read was the one row the gate could not see. The HARD GATE test builds its states by hand, so it
    // could not notice; this one builds them from the real state machine.
    test('an unreadable cell of a refused read is refused too: answered or picked, it writes nothing', () => {
        const names = [MEMBER, ...others.slice(0, ALIGNMENT_BLOCK_THRESHOLD - 1)];
        const parsed = names.map(m => ({ memberName: m.name, shifts: honest(m) }));
        const day = DATES.find(d => /^\d{2}:\d{2}-/.test(getBaseShift(MEMBER, new Date(d + 'T12:00:00'))));
        parsed[0].shifts[day] = 'UNKNOWN|07:00-15:00 or Absent? (PDF unclear)';
        const st = states({ parsed, dates: DATES, geometryRefused: names.map(m => m.name),
            choices: { [`${MEMBER.name}|${day}`]: ['07:00-15:00', 'SICK'] } });
        const cell = st.get(`${MEMBER.name}|${day}`);
        assert.deepEqual([cell.state, cell.rosterBlocked, cell.drift], ['UNREADABLE', true, 'geometry']);
        cell.chosen = 'entered'; cell.entered = { display: '07:00-15:00' };
        assert.deepEqual(collectRosterWrites(st), [], 'an answered unreadable cell on a refused read');
        cell.chosen = 0;
        assert.ok(cell.options?.[0], 'fixture: a reading to pick');
        assert.deepEqual(collectRosterWrites(st), [], 'a picked reading on a refused read');
    });

    test('two refusals plus one drift the breaker can see is also three', () => {
        const rowFor = (/** @type {any} */ m, off) => Object.fromEntries(DATES.map(d => {
            const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + off); return [d, getBaseShift(m, x)]; }));
        const drifter = others.find(/** @param {any} m */ m => detectShiftedRow(m, rowFor(m, 1), DATES) === 'left');
        const [g1, g2] = others.filter(m => m !== drifter);
        const a = assessRosterAlignment({
            parsed: [{ memberName: drifter.name, shifts: rowFor(drifter, 1) }, { memberName: g1.name, shifts: honest(g1) }, { memberName: g2.name, shifts: honest(g2) }],
            dates: DATES, geometryRefused: [g1.name, g2.name],
        });
        assert.equal(a.blocked, true);
        assert.equal(a.direction, 'left', 'the one directional verdict names the direction');
    });

    test('a name the server refused that is not on this roster is ignored, not counted', () => {
        const a = assessRosterAlignment({ parsed: [{ memberName: 'G. Miller', shifts: honest(MEMBER) }], dates: DATES, geometryRefused: ['Nobody Here', 'G. Miller'] });
        assert.deepEqual(a.suspects, ['G. Miller']);
    });

    // Whole-app fix, Nov 2026: a LEAVER the server still prints (its generated name list lags the
    // `hidden` flag) has a row in the read but none on the review. Refused by the grid, they counted
    // toward the three, so two real refusals blocked the whole read under a banner naming somebody the
    // admin could not see — and there is no "save anyway". Same test as a drifted row: on the review.
    test('a hidden member\'s refused row is not counted either — they have no row on the review', () => {
        const leaver = teamMembers.find(/** @param {any} m */ m => m.hidden && !m.managerOnly);
        assert.ok(leaver, 'needs a leaver on the roster');
        const real = [MEMBER, others[0]];
        const parsed = [...real, leaver].map(m => ({ memberName: m.name, shifts: honest(m) }));
        const a = assessRosterAlignment({ parsed, dates: DATES, geometryRefused: [...real, leaver].map(m => m.name) });
        assert.equal(a.blocked, false, 'two real refusals are not three');
        assert.deepEqual([...a.suspects].sort(), real.map(m => m.name).sort());
        assert.ok(!a.geometryRefused.includes(leaver.name));
    });

    // The detector's coverage is NOT uniform, and the repo described it as "the one AI-independent
    // witness" without ever saying so. A flat Mon–Fri line gives a one-day shift only two moved
    // cells, never the three the threshold needs — so the signal is genuinely absent rather than
    // missed. Pinned in BOTH directions: the blindness is real and must not be mistaken for a bug,
    // and the rotating links must keep working, because the tempting "fix" is to lower the
    // threshold and that would trade this silence for false refusals everywhere else.
    describe('coverage is uneven — a flat pattern carries no drift signal', () => {
        const flatWeek = (v) => ['RD', v, v, v, v, v, 'RD'];

        test('a flat Mon–Fri week cannot show a one-day shift, in either direction', () => {
            // A member on fixed pattern 2 — the real 09:00–16:00 Monday-to-Friday line.
            const flat = { name: 'X', rosterType: 'fixed', currentWeek: 2, role: 'CEA' };
            const baseAt = (/** @type {string} */ d, off = 0) => {
                const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + off);
                return getBaseShift(flat, x);
            };
            assert.deepEqual(DATES.map(d => baseAt(d)), flatWeek('09:00-16:00'),
                'premise: fixed pattern 2 is the flat Monday-to-Friday line');
            for (const off of [-1, 1]) {
                // The member's OWN week read a day out — what a dropped or inserted cell produces.
                const parsed = Object.fromEntries(DATES.map(d => [d, baseAt(d, off)]));
                const differing = DATES.filter(d => parsed[d] !== baseAt(d)).length;
                assert.ok(differing <= 2, `premise: a one-day shift on a flat line moves ${differing} cells`);
                // THE REAL DETECTOR (test audit, 7 Nov 2026). This test used to stop at the arithmetic
                // and never called it, so a detector that flagged EVERY row passed it.
                assert.equal(detectShiftedRow(flat, parsed, DATES), null,
                    `a flat line shifted ${off > 0 ? 'left' : 'right'} carries no signal, and must not be called drifted`);
            }
        });

        test('a real rotating line DOES carry the signal — the threshold is not simply too high', () => {
            const member = MEMBER;   // a real main-roster member from the fixture
            const shiftedRead = Object.fromEntries(DATES.map(d => {
                const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + 1);
                return [d, getBaseShift(member, x)];
            }));
            assert.ok(detectShiftedRow(member, shiftedRead, DATES),
                'a shifted week on a varied rotating line must still be caught');
        });
    });

    // ── did the witness run at all? ──
    // Organised by what each wrong answer COSTS, and the two directions are not symmetrical.
    // SAYING NOTHING when the check did not run is the shipped defect: it is silent, it is
    // indistinguishable from the check having agreed with every cell, and the admin then saves a
    // week believing two independent readings matched. SAYING SOMETHING when it ran on everybody
    // is noise on the surface whose whole discipline is that no warning means no exception.
    describe('geometryCopy — the fail-open check must be visible when it fails open', () => {
        test('a complete run says nothing at all', () => {
            assert.equal(geometryCopy({ status: 'complete', checked: 15, total: 15 }), '');
        });

        test('an unavailable run says the check did not happen', () => {
            const c = geometryCopy({ status: 'unavailable', checked: 0, total: 15 });
            assert.match(c, /couldn\u2019t run/);
            assert.match(c, /one method only/, 'it must say WHY that matters, not merely that it happened');
            assert.match(c, /before saving/);
        });

        test('a MISSING geometry field reads as did-not-run, never as passed', () => {
            // The direction that matters. An older server, a response shape change, a field lost
            // in a refactor — every one of those must land on "we could not check", because the
            // alternative is a review that silently claims a witness it never had.
            for (const g of [undefined, null, {}, { status: undefined }, { status: 'weird' }]) {
                assert.match(geometryCopy(/** @type {any} */ (g)), /couldn\u2019t run/,
                    `${JSON.stringify(g)} must not read as a clean run`);
            }
        });

        test('a partial run states the arithmetic, which no row can state for itself', () => {
            const c = geometryCopy({ status: 'partial', checked: 12, total: 15 });
            assert.match(c, /12 of 15/);
            assert.match(c, /not checked/);
            // Never a bare "3 rows" — the admin has to know which side the number is on.
            assert.doesNotMatch(c, /couldn\u2019t run/);
        });

        test('a partial run with unusable counts still warns rather than printing NaN', () => {
            const c = geometryCopy(/** @type {any} */ ({ status: 'partial' }));
            assert.doesNotMatch(c, /NaN|undefined/);
            assert.match(c, /0 of 0/);
        });
    });

    // ── the words ──
    test('the per-row warning for a geometry refusal never claims "shifted a day later"', () => {
        const g = driftCopy('geometry', 'G. Miller');
        assert.match(g, /empty cell/);
        assert.doesNotMatch(g, /shifted a day (earlier|later)/);
        assert.match(driftCopy('left', 'G. Miller'), /shifted a day earlier/);
        assert.match(driftCopy('right', 'G. Miller'), /shifted a day later/);
        for (const d of /** @type {const} */ (['left', 'right', 'geometry'])) {
            assert.match(driftCopy(d, 'X'), /nothing here is selected/, d);
            assert.match(driftCopy(d, 'X'), /read the roster again/, d);
        }
    });

    test('the stop banner with NO direction speaks of the PDF\'s own table, not of a shift', () => {
        const none = stopCopy({ direction: null, suspects: ['A', 'B', 'C'], geometryRefused: ['A', 'B', 'C'] }, 'A, B, C');
        assert.match(none, /empty cell/);
        assert.doesNotMatch(none, /shifted a day/);
        assert.match(none, /has not been saved/);
        // Two rows that line up shifted and one only the grid refused: the count says which is which
        // (whole-app fix, Nov 2026 — it said "3 staff line up … shifted").
        const left = stopCopy({ direction: 'left', suspects: ['A', 'B', 'C'], geometryRefused: ['C'] }, 'A, B, C');
        assert.match(left, /2 staff line up with their usual pattern shifted a day earlier, and on 1 more row a day was read where the PDF’s own table has an empty cell/);
        assert.match(left, /blank Sunday/);
        assert.doesNotMatch(stopCopy({ direction: 'right', suspects: ['A'], geometryRefused: [] }, 'A'), /blank Sunday|of the shifted rows/);
    });

    test('the stop banner counts as shifted only the rows that ARE shifted — from the real verdict', () => {
        const rowFor = (/** @type {any} */ m, /** @type {number} */ off) => Object.fromEntries(DATES.map(d => {
            const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + off); return [d, getBaseShift(m, x)]; }));
        const drifter = others.find(/** @param {any} m */ m => detectShiftedRow(m, rowFor(m, 1), DATES) === 'left');
        const [g1, g2] = others.filter(m => m !== drifter);
        const verdict = assessRosterAlignment({ dates: DATES, geometryRefused: [g1.name, g2.name],
            parsed: [{ memberName: drifter.name, shifts: rowFor(drifter, 1) }, ...[g1, g2].map(m => ({ memberName: m.name, shifts: honest(m) }))] });
        assert.deepEqual([verdict.blocked, verdict.direction], [true, 'left'], 'fixture: one drift and two refusals block the read');
        const copy = stopCopy(verdict, 'who');
        assert.match(copy, /1 person’s week lines up with their usual pattern shifted a day earlier, and on 2 more rows/);
        assert.doesNotMatch(copy, /3 staff line up/);
        // …and a row that is BOTH shifted and refused is counted once, as shifted, with the grid's word added.
        const both = assessRosterAlignment({ dates: DATES, geometryRefused: [drifter.name, g1.name, g2.name],
            parsed: [{ memberName: drifter.name, shifts: rowFor(drifter, 1) }, ...[g1, g2].map(m => ({ memberName: m.name, shifts: honest(m) }))] });
        assert.match(stopCopy(both, 'who'), /1 person’s week lines up .* and on 2 more rows .* On 1 of the shifted rows the PDF’s own table also shows an empty cell/);
    });
});

describe('a shifted read fails closed', () => {
    const MEMBER = teamMembers.find(/** @param {any} m */ m => m.name === 'G. Miller');
    const DATES  = ['2026-08-02', '2026-08-03', '2026-08-04', '2026-08-05', '2026-08-06', '2026-08-07', '2026-08-08'];
    const baseAt = (/** @type {string} */ d, off = 0) => {
        const dt = new Date(d + 'T12:00:00'); dt.setDate(dt.getDate() + off);
        return getBaseShift(MEMBER, dt);
    };
    /** A week for `name` whose values are their own base pattern read `off` days out. */
    const rowFor = (/** @type {any} */ m, off) => {
        const dts = DATES.map(d => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + off); return x; });
        return Object.fromEntries(DATES.map((d, i) => [d, getBaseShift(m, dts[i])]));
    };
    /**
     * The members whose drift is DETECTABLE at all — most of the main-roster lines, never all of them.
     *
     * Not cherry-picking: `detectShiftedRow` is deliberately conservative, because a member whose
     * pattern looks similar on adjacent days scores the same at every offset and must stay silent
     * rather than false-alarm. Building the scenario out of members the detector can actually see
     * is what makes these tests about the GATE. A fixture that quietly included a silent member
     * would fail for a reason that has nothing to do with what is under test — which is exactly
     * what the first version of this block did.
     */
    const DRIFTABLE = teamMembers.filter(/** @param {any} m */ m =>
        !m.hidden && !m.managerOnly && m.rosterType === 'main'
        && detectShiftedRow(m, rowFor(m, 1), DATES) === 'left');

    /** The same, for the OTHER direction. Detectability is per-direction and per-member — a member
     *  the detector sees drifting left is not automatically one it sees drifting right, which the
     *  first version of the opposite-directions case below assumed and got wrong. */
    const RIGHT_DRIFTABLE = teamMembers.filter(/** @param {any} m */ m =>
        !m.hidden && !m.managerOnly && m.rosterType === 'main'
        && detectShiftedRow(m, rowFor(m, -1), DATES) === 'right');

    const states = (/** @type {any[]} */ parsed) => computeCellStates({ parsed, dates: DATES }, []);
    /** Only the cells that would actually be written. */
    const writable = (/** @type {Map<string,any>} */ st) =>
        [...st.values()].filter(c => (c.state === 'DIFF' || c.state === 'REMOVE_IMPORT') && c.chosen !== false);

    // ── ACCEPTING A SHIFTED READ ───────────────────────────────────────────────────────────────

    test('a drifted member\'s rows are NOT selected for saving', () => {
        const st = states([{ memberName: 'G. Miller', shifts: rowFor(MEMBER, 1) }]);
        assert.equal(writable(st).length, 0, 'a week that looks a day out must not default to save');
        assert.ok([...st.values()].every(c => c.drift === 'left'), 'and every cell must say why');
    });

    test('three members drifting the same way REFUSE the whole read', () => {
        const three = DRIFTABLE.slice(0, ALIGNMENT_BLOCK_THRESHOLD);
        assert.equal(three.length, ALIGNMENT_BLOCK_THRESHOLD, 'fixture must match the threshold it is testing');
        const st = states(three.map(m => ({ memberName: m.name, shifts: rowFor(m, 1) })));
        assert.ok([...st.values()].every(c => c.rosterBlocked), 'every cell of a refused read is marked');
        assert.equal(writable(st).length, 0);
    });

    test('a refused read blocks EVERY member, including one that reads perfectly', () => {
        // THE CASE THE REVIEWER INSISTED ON, and the one a per-row gate would miss. A systematic
        // misread makes the whole read untrustworthy — and a shifted row is at its most invisible
        // exactly where it happens to agree with the base pattern.
        const three = DRIFTABLE.slice(0, ALIGNMENT_BLOCK_THRESHOLD);
        const clean = DRIFTABLE[ALIGNMENT_BLOCK_THRESHOLD];
        const parsed = three.map(m => ({ memberName: m.name, shifts: rowFor(m, 1) }));
        // One true change in the clean week: found, and not ticked either.
        const week = rowFor(clean, 0), day = Object.keys(week).slice(1).find(d => /^\d/.test(week[d])) ?? '';
        parsed.push({ memberName: clean.name, shifts: { ...week, [day]: 'RD' } });
        const st = states(parsed);
        assert.deepEqual([st.get(`${clean.name}|${day}`).state, st.get(`${clean.name}|${day}`).chosen], ['DIFF', false]);
        const cleanCells = [...st.entries()].filter(([k]) => k.startsWith(`${clean.name}|`)).map(([, v]) => v);
        assert.ok(cleanCells.length > 0);
        assert.ok(cleanCells.every(c => c.rosterBlocked), 'the clean member is blocked too');
        assert.equal(writable(st).length, 0);
    });

    test('drift in OPPOSITE directions is noise, not a systematic misread', () => {
        // A parser that drops a leading blank moves every row the SAME way. Counting bare drift
        // totals rather than per-direction would refuse reads over unrelated coincidences.
        const rightward = RIGHT_DRIFTABLE.find(/** @param {any} m */ m =>
            m.name !== DRIFTABLE[0].name && m.name !== DRIFTABLE[1].name);
        assert.ok(rightward, 'fixture needs a member the detector can see drifting RIGHT');
        const parsed = [
            { memberName: DRIFTABLE[0].name, shifts: rowFor(DRIFTABLE[0], 1) },
            { memberName: DRIFTABLE[1].name, shifts: rowFor(DRIFTABLE[1], 1) },
            { memberName: rightward.name,    shifts: rowFor(rightward, -1) },
        ];
        const a = assessRosterAlignment({ parsed, dates: DATES });
        assert.equal(a.blocked, false, 'two left and one right is not three in one direction');
        assert.equal(a.byMember.size, 3, 'but all three are still individually suspect');
    });

    // ── REFUSING A GOOD READ ───────────────────────────────────────────────────────────────────

    test('an ordinary aligned week is untouched — ticked, unblocked, no drift', () => {
        const parsed = DRIFTABLE.slice(0, 4).map(m => ({ memberName: m.name, shifts: rowFor(m, 0) }));
        const st = states(parsed);
        assert.ok([...st.values()].every(c => !c.rosterBlocked && c.drift === null));
        assert.equal(assessRosterAlignment({ parsed, dates: DATES }).blocked, false);
    });

    test('ONE drifted member does not refuse the read for everybody else', () => {
        // One person can genuinely have an unusual week. The gate is per-row until the batch
        // signature appears; conflating the two would make a single odd rota unimportable.
        const other = DRIFTABLE[1];
        const st = states([
            { memberName: DRIFTABLE[0].name, shifts: rowFor(DRIFTABLE[0], 1) },
            { memberName: other.name,        shifts: rowFor(other, 0) },
        ]);
        assert.ok([...st.values()].every(c => !c.rosterBlocked), 'one suspect row is not a refused read');
        const otherCells = [...st.entries()].filter(([k]) => k.startsWith(`${other.name}|`)).map(([, v]) => v);
        assert.ok(otherCells.every(c => c.drift === null));
    });

    test('an unknown name contributes nothing to the verdict', () => {
        const a = assessRosterAlignment({ parsed: [{ memberName: 'Nobody At All', shifts: {} }], dates: DATES });
        assert.equal(a.byMember.size, 0);
        assert.equal(a.blocked, false);
    });

    test('the Save button takes its writes from the collector, and nothing else adds one (wiring)', () => {
        // There are TWO guards on a refused read and they protect different futures: the tick
        // handler ignores a click (`s.rosterBlocked` → return), and the save collector skips the
        // cell. The e2e proves the first — clicking every tick leaves them all off. It CANNOT reach
        // the second, because with the first in place `chosen` can never become true, so deleting
        // the collector's guard leaves the whole browser suite green. That was found by mutation.
        //
        // THE HARD GATE test in its own describe holds `collectRosterWrites` by what it returns. What only the
        // source can show is that the one save here is handed that answer and nothing else: a handler that built
        // its own list again would bypass the gate with every browser test green. Comments are stripped first, so
        // a commented-out line cannot satisfy it.
        const src = readFileSync(new URL('./operations-roster-upload.js', REPO_ROOT_URL), 'utf8')
            .replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/[^\n]*/g, '$1 ');
        /** What this module calls an import: its own name, or the one it is imported under. @param {string} name */
        const local = (name) => new RegExp(`\\bimport\\s*\\{[^}]*\\b${name}\\s+as\\s+([\\w$]+)`).exec(src)?.[1] ?? name;
        const saves = [...src.matchAll(new RegExp(`\\b${local('saveRosterWrites')}\\s*\\(\\s*([^,)]*)`, 'g'))].map(m => m[1].trim());
        assert.equal(saves.length, 1, `one save, found ${saves.length}`);
        const [list] = saves;
        assert.match(list, /^[\w$]+$/, `the save is handed "${list}", not the collector's own list`);
        assert.match(src, new RegExp(`\\bconst\\s+${list}\\s*=\\s*${local('collectRosterWrites')}\\(\\s*[\\w$]+\\s*\\)\\s*;`),
            'the Save button must take what it writes from collectRosterWrites');
        assert.doesNotMatch(src, new RegExp(`\\b${list}\\s*\\.\\s*(?:push|unshift|splice)\\s*\\(`), 'no write the collector did not decide may be added to its list');
    });

    test('an empty or malformed result is not a refusal', () => {
        // The breaker must fail OPEN on absence of evidence — refusing a read nobody has parsed
        // yet would be a gate that fires on nothing.
        for (const bad of [{}, { parsed: [], dates: [] }, { parsed: null, dates: null }]) {
            const a = assessRosterAlignment(/** @type {any} */ (bad));
            assert.equal(a.blocked, false);
            assert.equal(a.suspects.length, 0);
        }
    });
});

// ── THE REST-DAY GUARD ASKS, ON EVERY ROUTE (whole-app review, Oct 2026) ─────────────────────────
//
// Two routes still answered the swap question in silence after v24.42 made the parsed path ask it.
// Each is pinned here at the rule the save path reads; e2e/operations-roster.spec.js drives both to the write.

/** A member, and a Mon–Sat date on which their base roster is a rest day. */
function restDayFixture() {
    for (const iso of ['2026-06-16', '2026-06-17', '2026-06-18', '2026-06-19', '2026-06-20', '2026-06-15']) {
        const m = teamMembers.find(/** @param {any} x */ x => !x.hidden && !x.managerOnly
            && getBaseShift(x, new Date(iso + 'T12:00:00')) === 'RD');
        if (m) return { name: m.name, date: iso };
    }
    throw new Error('no member has a weekday base rest day in the fixture week');
}

describe('an absence ENTERED on a base rest day asks the swap question (D1); leave is recorded', () => {
    // OWNER, 30 Nov 2026: the roster's leave on a rest day "should be treated as annual leave", so entering it
    // is entering leave — no question, and the save records it as counting (importReplacedType). An absence keeps it.
    test('annual_leave: entered on a base rest day it is the entry, at once, asking nothing', async () => {
        const { commitEntry, entryControlHtml } = await import('../roster-entry-control.js');
        const { date } = restDayFixture();
        const s = { draft: { type: 'annual_leave', from: '', to: '', open: true }, baseShift: 'RD', date };
        commitEntry(s);
        assert.equal(s.chosen, 'entered');
        assert.deepEqual({ value: s.entered.value, guarded: s.entered.guarded }, { value: 'AL', guarded: null });
        assert.doesNotMatch(entryControlHtml(`X|${date}`, s, date), /swapped working day|data-entry-swap/, 'no question on screen');
    });

    for (const type of ['sick']) {
        test(`${type}: unanswered writes nothing and says so; "Swapped" writes the entry, marked as a swap`, async () => {
            const { commitEntry, entryControlHtml, entryClick, entryLeftAsRest } = await import('../roster-entry-control.js');
            const { date } = restDayFixture();
            const s = { draft: { type, from: '', to: '', open: true }, baseShift: 'RD', date };
            commitEntry(s);
            assert.equal(s.entered, null, 'unanswered: nothing is entered — it used to be a silent Rest Day');
            assert.notEqual(s.chosen, 'entered');
            const html = entryControlHtml(`X|${date}`, s, date);
            assert.match(html, /Was it a swapped working day\?/, 'the question is on screen');
            assert.match(html, /data-entry-swap="yes"/);
            assert.match(html, /data-entry-swap="no"/);
            assert.match(html, /nothing is saved for this day until you do/, 'the hint never says "will be saved" over it');
            assert.doesNotMatch(html, /this day will be saved<\/p>/);

            entryClick({ dataset: { entrySwap: 'yes' } }, s);
            const want = 'SICK';
            assert.equal(s.chosen, 'entered');
            assert.deepEqual({ value: s.entered.value, display: s.entered.display, swapped: s.entered.swapped },
                { value: want, display: want, swapped: true }, 'the admin\'s own value, marked as covering a swapped-in day');
            assert.match(entryControlHtml(`X|${date}`, s, date), /saved, as a swapped working day/);

            entryClick({ dataset: { entrySwap: 'no' } }, s);
            assert.equal(s.entered, null, '"Rest day — leave it" writes nothing');
            assert.equal(entryLeftAsRest(s), true, 'and the row can say it was answered, not unread');
        });
    }

    // The line under the boxes is PLAIN text, escaped only where it becomes markup: written as text
    // (patchEntryRow), an escaped copy would show its entities (whole-app review, 24 Nov 2026).
    test('the entry hint reads the same in the markup and when written as text', async () => {
        const { entryControlHtml, patchEntryRow } = await import('../roster-entry-control.js');
        const s = { draft: { type: 'other', flavour: 'TRG', from: '07:00', to: '', open: true }, baseShift: '06:00-14:00', date: MON };
        const said = 'Fill in both times, or leave both blank to use the default hours';
        assert.match(entryControlHtml(`X|${MON}`, s, MON), new RegExp(`<p class="roster-entry-hint">${said}</p>`));
        const hint = { textContent: '' };
        const row = { querySelector: (/** @type {string} */ q) => (q === '.roster-entry-hint' ? hint : null), classList: { toggle() {} } };
        patchEntryRow(/** @type {any} */ (row), false, s);
        assert.equal(hint.textContent, said);
    });

    test('on a working base day the same pill writes as before, with no question', async () => {
        const { commitEntry, entryControlHtml } = await import('../roster-entry-control.js');
        const s = { draft: { type: 'annual_leave', from: '', to: '', open: true }, baseShift: '06:00-14:00', date: MON };
        commitEntry(s);
        assert.equal(s.chosen, 'entered');
        assert.equal(s.entered.value, 'AL');
        assert.ok(!s.entered.swapped);
        assert.doesNotMatch(entryControlHtml(`X|${MON}`, s, MON), /swapped working day/);
    });

    test('a new type takes the swap answer back — a second question is not answered by the first', async () => {
        const { commitEntry, entryClick } = await import('../roster-entry-control.js');
        const { date } = restDayFixture();
        const s = { draft: { type: 'sick', from: '', to: '', open: true, swap: 'yes' }, baseShift: 'RD', date };
        commitEntry(s);
        assert.equal(s.chosen, 'entered');
        entryClick({ dataset: { entryType: 'annual_leave' } }, s);
        assert.equal(s.draft.swap, undefined);
        assert.equal(s.entered?.value, 'AL', 'leave on the same rest day is entered, asking nothing');
        entryClick({ dataset: { entrySwap: 'yes' } }, s);
        entryClick({ dataset: { entryType: 'sick' } }, s);
        assert.equal(s.draft.swap, undefined);
        assert.equal(s.entered, null, 'Absent on the same rest day asks again');
    });

    test('the save path carries the answer: a "swapped" entry is written with swapped=true', async () => {
        // Through the real entry control and the real save collector. This was a regex over the click
        // handler until the collector became a pure function (7 Nov 2026); e2e/operations-roster.spec.js
        // still drives the browser path to the payload.
        const { commitEntry, entryClick } = await import('../roster-entry-control.js');
        const { name, date } = restDayFixture();
        const s = { state: 'UNREADABLE', parsedShift: 'UNKNOWN|x', baseShift: 'RD', date, manualId: null, otherRecordIds: [],
                    chosen: null, entered: null, draft: { type: 'sick', from: '', to: '', open: true } };
        commitEntry(s);
        assert.deepEqual(collectRosterWrites(new Map([[`${name}|${date}`, s]])), [], 'unanswered: nothing is written');
        entryClick({ dataset: { entrySwap: 'yes' } }, s);
        const ws = collectRosterWrites(new Map([[`${name}|${date}`, s]]));
        assert.deepEqual(ws.map(w => [w.memberName, w.date, w.value, w.swapped]), [[name, date, 'SICK', true]]);
        entryClick({ dataset: { entrySwap: 'no' } }, s);
        assert.deepEqual(collectRosterWrites(new Map([[`${name}|${date}`, s]])), [], '"Rest day — leave it" writes nothing');
    });
});

describe('the roster\'s leave or absence over a HAND-RECORDED swap is shown as what it is (D2)', async () => {
    const { name, date } = restDayFixture();
    const key = `${name}|${date}`;
    const run = (/** @type {string} */ parsed, /** @type {any[]} */ existing) =>
        computeCellStates({ parsed: [{ memberName: name, shifts: { [date]: parsed } }], dates: [date] }, existing).get(key);
    const manual = (/** @type {string} */ type, /** @type {string} */ value, extra = {}) =>
        [{ id: 'm1', memberName: name, date, type, value, ...extra }];

    test('PDF AL over a hand-recorded shift is a conflict whose new side is the leave, not "Rest"', () => {
        const c = run('AL', manual('shift', '23:00-06:00'));
        assert.equal(c.state, 'CONFLICT');
        assert.equal(c.displayShift, 'AL', 'it read RD, so the leave was nowhere on screen');
        assert.equal(c.guarded, null);
        // "Use new roster" writes this value; replacing the manual shift, nextReplacedType carries
        // 'shift' forward, so the leave costs a day and displays on the rest-day base.
        assert.equal(shiftValueToOverrideType(c.displayShift, date), 'annual_leave');
    });

    test('PDF Absent over a hand-recorded shift likewise', () => {
        const c = run('SICK', manual('shift', '06:00-14:00'));
        assert.equal(c.state, 'CONFLICT');
        assert.equal(c.displayShift, 'SICK');
    });

    test('a hand-recorded absence on a swapped-in day against PDF leave is a conflict, not hidden', () => {
        const c = run('AL', manual('sick', 'SICK', { replacedType: 'shift' }));
        assert.equal(c.state, 'CONFLICT', 'it was COVERED, so the PDF\'s leave never reached the admin');
        assert.equal(c.displayShift, 'AL');
    });

    test('the same leave already recorded on the swapped-in day is covered', () => {
        assert.equal(run('AL', manual('annual_leave', 'AL', { replacedType: 'shift' })).state, 'COVERED');
    });

    // A DECISION, PINNED (review, 30 Nov 2026): hand-booked leave on a base rest day with no `replacedType` is free,
    // where the roster's own leave there is written to count (v27.61). The review leaves the hand-made record as it
    // is — COVERED, nothing written — rather than a conflict showing "AL" on both sides; the cost is asked by the
    // leave sheet and the week grid instead. The reasoning is beside the COVERED branch in roster-review-states.js.
    test('hand-booked free leave on a rest day under the roster\'s leave: covered, nothing written, the record kept', () => {
        const c = run('AL', manual('annual_leave', 'AL'));
        assert.equal(c.state, 'COVERED');
        assert.equal(c.chosen, null, 'nothing ticked, so nothing written');
        assert.equal(c.manualReplacedType, null, 'premise: the hand-made record says nothing about the contract');
    });

    const { importReplacedType } = await import('../roster-import-save.js');
    const { swapQuestionApplies } = await import('../roster-review-states.js');
    const { guardedRowHtml } = await import('../roster-review-rows.js');
    // THE ROSTER'S ABSENCE OVER A HAND-MADE ENTRY ON A REST DAY IS SHOWN (owner, 23 Dec 2026). It was COVERED, a state with
    // no row, so the admin was never told the two disagreed. The hand-made entry stays unless the answer is "swapped".
    for (const [what, type, value] of [['leave', 'annual_leave', 'AL'], ['a rest day', 'correction', 'RD']]) {
        test(`PDF Absent over ${what} entered by hand on a rest day: shown and asked, and only "swapped" replaces it`, () => {
            const c = run('SICK', manual(type, value));
            assert.deepEqual([c.state, c.guarded, c.chosen, swapQuestionApplies(c)], ['GUARDED', 'rest-day', null, true]);
            const writes = (/** @type {any} */ chosen) => collectRosterWrites(new Map([[key, { ...c, chosen }]]));
            assert.deepEqual(writes(null), [], 'unanswered: the entry is kept');
            assert.deepEqual(writes('free'), [], '"Rest day — leave it" deleted an entry somebody made by hand');
            const [w, ...rest] = writes('swapped');
            assert.deepEqual([rest.length, `${w.memberName}|${w.date}`, w.value, w.baseShift, w.replaceId, w.replacedFrom?.type, w.swapped], [0, key, 'SICK', c.baseShift, 'm1', type, true]);
            assert.equal(importReplacedType({ replacedFrom: w.replacedFrom, type: 'sick', swapped: true, baseShift: c.baseShift }), 'shift',
                'without it the Calendar hides an absence on a rest day');
            const html = (/** @type {any} */ chosen) => guardedRowHtml({ key, s: { ...c, chosen }, dayName: 'Mon', dateStr: '1 Jan', badgeHtml: 'Absent', esc: (/** @type {string} */ v) => v });
            for (const chosen of [null, 'free']) assert.match(html(chosen), />Kept as saved</, `${chosen}: "Will clear" is untrue of it`);
            assert.match(html(null), /Saved now[\s\S]*Entered by hand, so it’s kept/);
            assert.match(html('swapped'), />Will record</);
        });
    }

    // roster-core-5 (owner, 10 Nov 2026): leave over an Other day or a Spare turn on a base rest day is
    // free, like plain RDW — so neither is a swap, and the review treats the roster's leave or absence there
    // as it treats them over an RDW. An absence: the guarded rest day. LEAVE, from 30 Nov 2026: leave, so a
    // conflict with the hand-made record, whose "Use new roster" carries that record's evidence (free, like
    // RDW: importReplacedType).
    for (const [type, value] of [['other', 'TRG'], ['other', 'MEET 10:00-14:00'], ['spare_shift', 'SPARE']]) {
        for (const parsed of ['AL', 'SICK']) {
            test(`PDF ${parsed} over a hand-recorded ${type} (${value}) on a rest day is handled like leave over an RDW`, () => {
                const c = run(parsed, manual(type, value));
                const rdw = run(parsed, manual('rdw', '06:00-14:00'));
                assert.equal(c.guarded, parsed === 'AL' ? null : 'rest-day', 'it was taken for a swapped-in working day');
                if (parsed === 'AL') assert.deepEqual([c.state, c.displayShift], ['CONFLICT', 'AL'], 'the roster\'s leave, shown as leave');
                assert.equal(c.displayShift, rdw.displayShift);
                assert.equal(c.state, rdw.state);
            });
        }
    }

    test('a previous IMPORT under the day: an absence still asks, leave replaces it; a bare manual absence against leave is a conflict', () => {
        const prev = [{ id: 'i1', memberName: name, date, type: 'shift', value: '23:00-06:00', source: 'roster_import' }];
        assert.equal(run('SICK', prev).state, 'GUARDED');
        assert.deepEqual([run('AL', prev).state, run('AL', prev).chosen], ['DIFF', true], 'the later upload wins (30 Nov 2026)');
        assert.equal(run('SICK', manual('sick', 'SICK')).state, 'COVERED', 'the same absence: nothing to do');
        assert.equal(run('AL', manual('sick', 'SICK')).state, 'CONFLICT',
            'leave on a rest day counts now, an absence there does not: the admin decides, the hand-made record kept by default');
    });
});

// ── THE BROWSER WAITS LONGER THAN THE SERVER MAY RUN (test audit, 7 Nov 2026) ───────────────────────
// The import gave up at 90s while parseRosterPDF may run for 120s, so a slow parse about to succeed
// was reported as a failure — fetch-timeout.js's own table had said 130s for this endpoint all along.
// Both figures are read from the code that uses them, so moving either one re-runs this comparison.
describe('the roster parse is never abandoned before the server could finish', () => {
    const fnSrc = readFileSync(new URL('./functions/index.js', REPO_ROOT_URL), 'utf8');
    const block = fnSrc.slice(fnSrc.search(/\bexports\.parseRosterPDF\s*=/));
    const serverSeconds = Number(/timeoutSeconds:\s*(\d+)/.exec(block.slice(0, 600))?.[1]);

    test('the abort window is above the function\'s own timeout, with headroom', () => {
        assert.ok(serverSeconds > 0, 'parseRosterPDF\'s timeoutSeconds was not found where expected');
        assert.ok(PARSE_ABORT_MS >= serverSeconds * 1000 + 5000,
            `the browser gives up at ${PARSE_ABORT_MS / 1000}s; the server may run for ${serverSeconds}s`);
    });

    test('and it is the window the parse request actually uses', () => {
        const src = readFileSync(new URL('./operations-roster-upload.js', REPO_ROOT_URL), 'utf8');
        const aborts = /\bsetTimeout\(\s*\(\)\s*=>\s*([\w$]+)\.abort\(\s*\)\s*,\s*PARSE_ABORT_MS\s*\)/.exec(src)?.[1];
        assert.ok(aborts, 'nothing here aborts on PARSE_ABORT_MS — the figure above is checking a constant nobody reads');
        assert.match(src, new RegExp(`\\bsignal:\\s*${aborts}\\.signal\\b`), 'the timer aborts something other than the request');
    });
});

// ── A READ CUT OFF IN TRANSIT IS NOT A SLOW READ (7 Nov 2026, iPhone audit) ─────────────────────
// Safari reports EVERY network failure as "Load failed", and the import answered all of them with
// "the PDF may be large" — so a phone that lost its signal two seconds in, or was left for another
// app while the read ran, sent the admin to shrink a PDF that was fine. `parseFailureLine` is
// exported (25 Nov 2026) and imported here; until then it was sliced out of the source by name and run
// through `new Function`, which checked a copy and broke on a reflow. The click handler that feeds it is
// driven in e2e/operations-roster.spec.js.
describe('a roster read that fails in transit says what happened', () => {
    const line = parseFailureLine, expectedMs = PARSE_EXPECTED_MS;

    const DROPPED = /^The connection dropped before it finished\. .*keep this screen open/;
    const SLOW = /^Reading the PDF took longer than expected/;
    const UNREACHABLE = /^Couldn’t reach the server/;
    const seen = (/** @type {Partial<{ online: boolean, elapsedMs: number, wasHidden: boolean }>} */ o = {}) =>
        ({ online: true, elapsedMs: 60_000, wasHidden: false, ...o });
    const loadFailed = () => new TypeError('Load failed');
    const aborted = () => Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' });

    test('the read time the boundaries are measured against is a sane one', () => {
        assert.ok(expectedMs >= 5_000 && expectedMs < PARSE_ABORT_MS, `PARSE_EXPECTED_MS is ${expectedMs}`);
    });

    test('Safari\'s "Load failed" within seconds of starting is a dropped connection, not a slow PDF', () => {
        assert.match(line(loadFailed(), seen({ elapsedMs: 2_000 })), DROPPED);
        assert.match(line(loadFailed(), seen({ elapsedMs: expectedMs - 1 })), DROPPED,
            'a read that failed before it could have finished cannot have taken longer than expected');
    });

    test('…so is any failure while the device is OFFLINE, however long it ran', () => {
        assert.match(line(loadFailed(), seen({ online: false })), DROPPED);
        assert.match(line(new TypeError('Failed to fetch'), seen({ online: false })), DROPPED);
        assert.match(line(aborted(), seen({ online: false })), DROPPED, 'our own timeout, with the connection gone');
    });

    test('…and a network failure after the screen was LEFT during the read', () => {
        // iOS suspends a page put down for another app, and its request with it.
        assert.match(line(loadFailed(), seen({ wasHidden: true })), DROPPED);
        assert.match(line(new TypeError('Failed to fetch'), seen({ wasHidden: true })), DROPPED);
    });

    test('a "Load failed" long into the read keeps the slow-PDF answer — iOS\'s own cut-off', () => {
        assert.match(line(loadFailed(), seen({ elapsedMs: expectedMs })), SLOW);
        assert.match(line(loadFailed(), seen({ elapsedMs: 61_000 })), SLOW);
    });

    test('this page\'s own timeout while online is a slow read, whether or not the screen was left', () => {
        assert.match(line(aborted(), seen({ elapsedMs: PARSE_ABORT_MS })), SLOW);
        assert.match(line(aborted(), seen({ elapsedMs: PARSE_ABORT_MS, wasHidden: true })), SLOW);
    });

    test('Chrome\'s "Failed to fetch" online still says the server could not be reached', () => {
        assert.match(line(new TypeError('Failed to fetch'), seen({ elapsedMs: 1_000 })), UNREACHABLE);
        assert.match(line(new TypeError('NetworkError when attempting to fetch resource.'), seen()), UNREACHABLE);
    });

    test('anything that is not a failure in transit is left to the caller, which carries the server\'s words', () => {
        assert.equal(line(Object.assign(new Error('The AI found no recognisable staff members'), { adminLine: 'x' }), seen()), null);
        assert.equal(line(new SyntaxError('Unexpected token'), seen({ elapsedMs: 1 })), null);
        assert.equal(line(new TypeError('Cannot read properties of undefined'), seen({ elapsedMs: 1 })), null);
    });

    // Whole-app fix, Nov 2026: a refusal whose body carries no words — the platform's, not the
    // handler's — was "Unexpected error — please try again or contact support". The words now come
    // from the status; the browser half (a 504 and a body that stalls) is in e2e/operations-roster.spec.js.
    test('a refusal with no words of its own is worded from its status, and never sends anyone to "support"', async () => {
        assert.match(statusFailureLine(504), /^The server stopped the read because it took too long\. Try again/);
        assert.match(statusFailureLine(408), /took too long/);
        assert.match(statusFailureLine(413), /too large/);
        assert.match(statusFailureLine(500), /^The server could not finish the read \(error 500\)/);
        assert.match(statusFailureLine(503), /\(error 503\)/);
        assert.match(statusFailureLine(429), /^The server refused the read \(error 429\)/);
        for (const s of [400, 413, 429, 500, 502, 503, 504]) assert.doesNotMatch(statusFailureLine(s), /support/i, String(s));
    });
});


// ── CHRISTMAS DAY AND BOXING DAY ARE THE APP'S CHRISTMAS LEAVE'S TO DECIDE (owner, 10 Nov 2026) ───
// The base roster makes both a rest day for everybody, and from 2026 the app SHOWS a member due at work
// there on leave without recording anything (christmas-leave.js). The import knew none of it: a pattern
// shift printed on either day was a pre-ticked DIFF — saved, it put the member at work on Christmas Day
// and added the Boxing Day lieu day — and leave printed there asked "A rest day on the base roster. Was
// it a swapped working day?" of a day the member was rostered to work. The owner's rule: never pre-tick
// either day, say why on the row, ask no swap question there — and a manager can still tick one on
// purpose (a Boxing Day really worked). Driven with the week ending Saturday 26 December 2026.
describe('a Christmas-week import (week ending Sat 26 Dec 2026)', async () => {
    const { getPatternShift } = await import('../roster-data.js');
    const rs = await import('../roster-review-states.js');
    const rows = await import('../roster-review-rows.js');
    const ec = await import('../roster-entry-control.js');
    const DATES = ['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26'];
    const XMAS = '2026-12-25', BOXING = '2026-12-26';
    const at = (/** @type {string} */ d) => new Date(d + 'T12:00:00');
    const TIME = /^\d{2}:\d{2}-\d{2}:\d{2}$/;
    // FOUND, not named: due at work on both days by pattern, and on an ordinary day of the week too.
    const m = teamMembers.find(/** @param {any} x */ x => !x.hidden && !x.managerOnly && !x.startDate
        && [XMAS, BOXING, '2026-12-22'].every(d => TIME.test(getPatternShift(x, at(d)))));
    const shiftsWith = (/** @type {Record<string,string>} */ over) => ({
        ...Object.fromEntries(DATES.map(d => [d, getBaseShift(m, at(d))])), ...over });
    const states = (/** @type {Record<string,string>} */ over, /** @type {any[]} */ existing = []) =>
        computeCellStates({ parsed: [{ memberName: m.name, shifts: shiftsWith(over) }], dates: DATES }, existing);
    const other = (/** @type {string} */ d) => (getBaseShift(m, at(d)) === '10:00-18:00' ? '11:00-19:00' : '10:00-18:00');

    test('the fixture: a member the base roster rests on both days, and the pattern has at work', () => {
        assert.ok(m, 'a member due at work on 25 and 26 December 2026 by pattern');
        assert.equal(getBaseShift(m, at(XMAS)), 'RD');
        assert.equal(getBaseShift(m, at(BOXING)), 'RD');
    });

    test('their pattern shift printed on 25 and 26 December is shown UNTICKED, and the rest of the week is not', () => {
        const st = states({ [XMAS]: getPatternShift(m, at(XMAS)), [BOXING]: getPatternShift(m, at(BOXING)), '2026-12-22': other('2026-12-22') });
        for (const d of [XMAS, BOXING]) {
            const s = st.get(`${m.name}|${d}`);
            assert.deepEqual([s.state, s.chosen, s.christmas], ['DIFF', false, true], `${d} is offered, never pre-ticked`);
        }
        const ordinary = st.get(`${m.name}|2026-12-22`);
        assert.deepEqual([ordinary.state, ordinary.chosen, ordinary.christmas], ['DIFF', true, false], 'an ordinary day keeps its tick');
        assert.deepEqual(collectRosterWrites(st).map(w => w.date), ['2026-12-22'], 'Save writes neither Christmas day');
        const o = rs.reviewOutcome(st);
        assert.deepEqual([o.updates, o.christmasHeld, o.heldBack], [1, 2, 0]);
        assert.ok(rs.outcomeHtml(o).includes('<strong>2</strong> days not selected — the app’s Christmas leave decides 25 and 26 December'),
            'the summary says what is withheld, and why');
    });

    test('a manager can still tick one on purpose — a Boxing Day really worked is written', () => {
        const st = states({ [BOXING]: '13:30-21:00' });
        st.get(`${m.name}|${BOXING}`).chosen = true;
        assert.deepEqual(collectRosterWrites(st).map(w => [w.date, w.value]), [[BOXING, '13:30-21:00']]);
    });

    test('leave printed there asks no swap question and records nothing, whatever the answer says', () => {
        const st = states({ [XMAS]: 'AL', [BOXING]: 'SICK' });
        for (const d of [XMAS, BOXING]) {
            const s = st.get(`${m.name}|${d}`);
            assert.equal(s.state, 'GUARDED', `${d}: shown, not hidden as a MATCH`);
            assert.equal(rs.swapQuestionApplies(s), false, `${d}: nothing is asked`);
            const html = rows.guardedRowHtml({ key: `${m.name}|${d}`, s, dayName: 'Fri', dateStr: d, badgeHtml: 'AL', esc: (/** @type {string} */ v) => v });
            assert.ok(!/swapped working day|data-swap/.test(html), `${d}: no question worded as if they were rostered there`);
            assert.ok(html.includes('Christmas leave decides 25 and 26 December'), `${d}: says who decides`);
            assert.ok(!html.includes('A rest day on the base roster'), `${d}: not called a rest day on their roster`);
            s.chosen = 'swapped';
            assert.deepEqual(rs.guardedWrites(s, m.name, d), [], `${d}: even a forced answer writes nothing`);
        }
    });

    test('a SPARE printed there is shown and records nothing — the days cannot be spare days (owner, 19 Nov 2026)', () => {
        const worked = { id: 'w1', memberName: m.name, date: BOXING, type: 'rdw', value: '13:30-21:00' };
        for (const existing of [[], [worked]]) {
            const st = states({ [XMAS]: 'SPARE', [BOXING]: 'SPARE' }, existing);
            for (const d of [XMAS, BOXING]) {
                const s = st.get(`${m.name}|${d}`);
                assert.deepEqual([s.state, s.guarded], ['GUARDED', 'christmas-spare'], `${d} with ${existing.length} saved`);
                const html = rows.guardedRowHtml({ key: `${m.name}|${d}`, s, dayName: 'Fri', dateStr: d, badgeHtml: 'Spare', esc: (/** @type {string} */ v) => v });
                assert.ok(html.includes('can’t be spare days'), `${d}: says why`);
            }
            assert.deepEqual(collectRosterWrites(st), [], 'nothing written, and a worked Boxing Day is not turned into rest');
        }
    });

    test('a Training or Meeting day printed there is shown and records nothing (review, 21 Nov 2026)', () => {
        const worked = { id: 'w1', memberName: m.name, date: BOXING, type: 'rdw', value: '13:30-21:00' };
        for (const existing of [[], [worked]]) {
            const st = states({ [XMAS]: 'TRG', [BOXING]: 'MEET 10:00-14:00' }, existing);
            for (const d of [XMAS, BOXING]) {
                const s = st.get(`${m.name}|${d}`);
                assert.deepEqual([s.state, s.guarded], ['GUARDED', 'christmas-other'], `${d} with ${existing.length} saved`);
                const html = rows.guardedRowHtml({ key: `${m.name}|${d}`, s, dayName: 'Fri', dateStr: d, badgeHtml: 'Train', esc: (/** @type {string} */ v) => v });
                assert.ok(html.includes('can’t be on Christmas Day or Boxing Day'), `${d}: says why`);
            }
            assert.deepEqual(collectRosterWrites(st), [], 'nothing written, and a worked Boxing Day is left as it is');
        }
        // The entry control does not offer Other there, and does on Christmas Eve.
        const pillOff = (/** @type {string} */ d) => /data-entry-type="other"[^>]*disabled/.test(ec.entryControlHtml(`${m.name}|${d}`, { baseShift: 'RD' }, d));
        assert.deepEqual([pillOff(XMAS), pillOff(BOXING), pillOff('2026-12-24')], [true, true, false]);
    });

    test('a SPARE printed over an EARLIER IMPORT reads as the rest day the owner chose — an unticked "Back to normal" (review, 20 Nov 2026)', () => {
        // A draft's shift, or a pre-v26.38 Spare, left by an earlier upload. Kept GUARDED, it stayed with
        // no control to remove it — stricter than the same sheet printing RD there.
        for (const old of [{ type: 'shift', value: '13:30-21:00' }, { type: 'spare_shift', value: 'SPARE' }]) {
            const imp = { id: 'i1', memberName: m.name, date: BOXING, ...old, source: 'roster_import' };
            const st = states({ [BOXING]: 'SPARE' }, [imp]);
            const s = st.get(`${m.name}|${BOXING}`);
            assert.deepEqual([s.state, s.chosen], ['REMOVE_IMPORT', false], `${old.type}: offered, never ticked`);
            assert.deepEqual(collectRosterWrites(st), [], `${old.type}: nothing happens unless the admin ticks it`);
            s.chosen = true;
            const w = collectRosterWrites(st);
            assert.deepEqual(w.map(x => [x.replaceId, x.value, x.deleteOnly]), [['i1', null, true]],
                `${old.type}: ticked, the old import goes and nothing is written in its place`);
        }
        // Before 2026 the Christmas-leave rule does not untick a row, so this one must, on its own: 2025.
        const d25 = '2025-12-26';
        const days25 = ['2025-12-21', '2025-12-22', '2025-12-23', '2025-12-24', '2025-12-25', d25, '2025-12-27'];
        const imp25 = { id: 'i3', memberName: m.name, date: d25, type: 'shift', value: '13:30-21:00', source: 'roster_import' };
        const s25 = computeCellStates({ parsed: [{ memberName: m.name, shifts: { [d25]: 'SPARE' } }], dates: days25 }, [imp25])
            .get(`${m.name}|${d25}`);
        assert.deepEqual([s25.state, s25.christmas, s25.chosen], ['REMOVE_IMPORT', false, false], '2025: offered, never ticked');
        const rest = { id: 'i2', memberName: m.name, date: XMAS, type: 'correction', value: 'RD', source: 'roster_import' };
        assert.equal(states({ [XMAS]: 'SPARE' }, [rest]).get(`${m.name}|${XMAS}`).state, 'COVERED', 'the same rest day again is left alone');
    });

    test('an unreadable cell there never offers the spare reading — picked, it was a "Rest" over the leave', () => {
        const parsed = { parsed: [{ memberName: m.name, shifts: shiftsWith({ [BOXING]: 'UNKNOWN|SPARE or 13:30-21:00?' }) }],
            dates: DATES, choices: { [`${m.name}|${BOXING}`]: ['SPARE', '13:30-21:00'] } };
        const s = computeCellStates(parsed, []).get(`${m.name}|${BOXING}`);
        assert.equal(s.state, 'UNREADABLE');
        assert.ok(!(s.options ?? []).some((/** @type {any} */ o) => o.value === 'RD'), 'no rest-day reading is offered');
    });

    test('an unreadable cell there never offers a Training or Meeting reading either — it too was a "Rest" over the leave', () => {
        // The twin of the spare test above, for `christmas-other` (review, 22 Nov 2026).
        for (const [d, cand] of [[BOXING, ['TRG', '13:30-21:00']], [XMAS, ['MEET 10:00-14:00', '13:30-21:00']]]) {
            const parsed = { parsed: [{ memberName: m.name, shifts: shiftsWith({ [d]: `UNKNOWN|${cand.join(' or ')}?` }) }],
                dates: DATES, choices: { [`${m.name}|${d}`]: cand } };
            const s = computeCellStates(parsed, []).get(`${m.name}|${d}`);
            assert.equal(s.state, 'UNREADABLE', d);
            assert.ok(!(s.options ?? []).some((/** @type {any} */ o) => o.value === 'RD' || o.guarded === 'christmas-other'),
                `${d}: no rest-day reading stands in for the Other day`);
        }
    });

    test('an Other day printed over an EARLIER IMPORT before 2026 is offered unticked, never pre-ticked (review, 22 Nov 2026)', () => {
        // Before 2026 the Christmas-leave rule does not untick a row, so the Other guard must, on its own.
        const d25 = '2025-12-26';
        const days25 = ['2025-12-21', '2025-12-22', '2025-12-23', '2025-12-24', '2025-12-25', d25, '2025-12-27'];
        const imp25 = { id: 'i4', memberName: m.name, date: d25, type: 'shift', value: '13:30-21:00', source: 'roster_import' };
        for (const v of ['TRG', 'MEET 10:00-14:00']) {
            const s25 = computeCellStates({ parsed: [{ memberName: m.name, shifts: { [d25]: v } }], dates: days25 }, [imp25])
                .get(`${m.name}|${d25}`);
            assert.deepEqual([s25.state, s25.guarded, s25.christmas, s25.chosen], ['REMOVE_IMPORT', 'christmas-other', false, false],
                `${v}, 2025: offered, never ticked`);
        }
    });

    test('a Training or Meeting day on a SUNDAY Boxing Day (2027) is held as a Christmas day, times or not (review, 22 Nov 2026)', () => {
        // The Sunday guard turned a timed Other day into Sunday work before the Christmas guard looked,
        // so a Training day printed with times on Sunday 26 December 2027 was a ticked DIFF of worked hours.
        const SUN = '2027-12-26';
        const days27 = ['2027-12-26', '2027-12-27', '2027-12-28', '2027-12-29', '2027-12-30', '2027-12-31', '2028-01-01'];
        const worked = { id: 'w2', memberName: m.name, date: SUN, type: 'rdw', value: '13:30-21:00' };
        for (const v of ['TRG', 'TRG 09:00-17:00', 'MEET RDW 10:00-14:00']) {
            for (const existing of [[], [worked]]) {
                const shifts = { ...Object.fromEntries(days27.map(d => [d, getBaseShift(m, at(d))])), [SUN]: v };
                const st = computeCellStates({ parsed: [{ memberName: m.name, shifts }], dates: days27 }, existing);
                const s = st.get(`${m.name}|${SUN}`);
                assert.deepEqual([s.state, s.guarded], ['GUARDED', 'christmas-other'], `${v} with ${existing.length} saved`);
                const html = rows.guardedRowHtml({ key: `${m.name}|${SUN}`, s, dayName: 'Sun', dateStr: SUN, badgeHtml: 'Train', esc: (/** @type {string} */ x) => x });
                assert.ok(html.includes('can’t be on Christmas Day or Boxing Day'), `${v}: the row names Christmas as the reason`);
                assert.ok(!html.includes('can’t be on a Sunday'), `${v}: not the Sunday reason`);
                assert.deepEqual(collectRosterWrites(st), [], `${v} with ${existing.length} saved: nothing written`);
            }
        }
    });

    test('an earlier import there is an unticked "Back to normal", never a question — and the same leave again is left alone', () => {
        const imp = { id: 'i1', memberName: m.name, date: BOXING, type: 'rdw', value: '13:30-21:00', source: 'roster_import' };
        const s = states({ [BOXING]: 'AL' }, [imp]).get(`${m.name}|${BOXING}`);
        assert.deepEqual([s.state, s.chosen], ['REMOVE_IMPORT', false]);
        const same = { ...imp, type: 'annual_leave', value: 'AL' };
        assert.equal(states({ [BOXING]: 'AL' }, [same]).get(`${m.name}|${BOXING}`).state, 'COVERED');
        // …and an absence over leave entered by hand is not asked about here, as it is on another rest day (23 Dec 2026).
        const hand = { id: 'h1', memberName: m.name, date: BOXING, type: 'annual_leave', value: 'AL' };
        assert.equal(states({ [BOXING]: 'SICK' }, [hand]).get(`${m.name}|${BOXING}`).state, 'COVERED');
    });

    test('the entry control asks nothing there either, and says why nothing is recorded', () => {
        const key = `${m.name}|${XMAS}`;
        const s = states({ [XMAS]: 'UNKNOWN|SEE CEM' }).get(key);
        assert.deepEqual([s.state, s.christmas], ['UNREADABLE', true]);
        for (const type of ['annual_leave', 'sick']) {
            s.draft = { type, from: '', to: '', open: true, swap: 'yes' };
            ec.commitEntry(s);
            assert.deepEqual([s.entered, s.chosen], [null, null], `${type}: nothing is entered, even with a stale "yes"`);
            const html = ec.entryControlHtml(key, s, XMAS);
            assert.ok(!html.includes('Was it a swapped working day?'), `${type}: no swap question`);
            assert.ok(html.includes('Christmas leave decides 25 and 26 December'), `${type}: the hint says why`);
            assert.equal(ec.entryLeftAsRest(s), true, `${type}: an answer, not a cell nobody could read`);
        }
        s.draft = { type: 'shift', from: '13:30', to: '21:00', open: true };
        ec.commitEntry(s);
        assert.equal(s.chosen, 'entered', 'a shift entered on purpose is written');
    });

    test('other days and other years keep the question — the rule is the two days, from 2026', () => {
        const rest = teamMembers.find(/** @param {any} x */ x => !x.hidden && !x.managerOnly && !x.startDate
            && getBaseShift(x, at('2026-12-24')) === 'RD');
        assert.ok(rest, 'a member resting on Christmas Eve');
        const eve = computeCellStates({ parsed: [{ memberName: rest.name, shifts: { '2026-12-24': 'SICK' } }], dates: ['2026-12-24'] }, [])
            .get(`${rest.name}|2026-12-24`);
        assert.equal(rs.swapQuestionApplies(eve), true, 'Christmas Eve is an ordinary rest day');
        // …and leave there is leave, as on any rest day (owner, 30 Nov 2026), where 25 December's is not.
        const eveLeave = computeCellStates({ parsed: [{ memberName: rest.name, shifts: { '2026-12-24': 'AL' } }], dates: ['2026-12-24'] }, [])
            .get(`${rest.name}|2026-12-24`);
        assert.deepEqual([eveLeave.state, eveLeave.displayShift], ['DIFF', 'AL']);
        const old = computeCellStates({ parsed: [{ memberName: m.name, shifts: { '2025-12-25': 'AL' } }], dates: ['2025-12-25'] }, [])
            .get(`${m.name}|2025-12-25`);
        assert.equal(old.christmas, false, '2025 predates the Christmas leave (CHRISTMAS_LEAVE_FROM_YEAR)');
    });
});

// ── THE WEEK THE FORM OFFERS FIRST (owner, 10 Nov 2026) ─────────────────────────────────────────
// The roster is normally uploaded on a Thursday or a Friday for the FOLLOWING week. The field used to
// default to the week in progress on every day but Saturday — a week early on exactly those days —
// and nothing downstream can catch a whole week out: the drift detector compares ±1 day. The owner's
// rule: from Thursday the following week; Sunday to Wednesday the week in progress; and a Saturday
// keeps the next Saturday, as it always did — so Thursday to the next Wednesday all offer one week.
describe('defaultWeekEnding — the week ending the upload form offers first', async () => {
    const { defaultWeekEnding } = await import('../roster-alignment.js');
    const { execFileSync } = await import('node:child_process');
    /** A London wall-clock moment in winter, when London is UTC. */
    const gmt = (/** @type {string} */ day, time = '10:00') => new Date(`${day}T${time}:00Z`);

    test('every weekday of one week: Thursday to the following Wednesday offer the same Saturday', () => {
        const expected = {
            '2026-11-11': '2026-11-14',   // Wed — the week in progress
            '2026-11-12': '2026-11-21',   // Thu — the release day: the FOLLOWING week
            '2026-11-13': '2026-11-21',   // Fri
            '2026-11-14': '2026-11-21',   // Sat — keeps the next Saturday, as it always did
            '2026-11-15': '2026-11-21',   // Sun — the week in progress
            '2026-11-16': '2026-11-21',   // Mon
            '2026-11-17': '2026-11-21',   // Tue
            '2026-11-18': '2026-11-21',   // Wed
            '2026-11-19': '2026-11-28',   // Thu — the next release
        };
        for (const [day, saturday] of Object.entries(expected)) {
            assert.equal(defaultWeekEnding(gmt(day)), saturday, day);
            assert.equal(defaultWeekEnding(gmt(day, '00:05')), saturday, `${day}, just after midnight`);
            assert.equal(defaultWeekEnding(gmt(day, '23:55')), saturday, `${day}, just before midnight`);
        }
    });

    test('across a month end and the 2026→2027 year end', () => {
        const expected = {
            '2026-11-26': '2026-12-05', '2026-11-30': '2026-12-05', '2026-12-01': '2026-12-05', '2026-12-03': '2026-12-12',
            '2026-12-23': '2026-12-26', '2026-12-24': '2027-01-02', '2026-12-25': '2027-01-02', '2026-12-26': '2027-01-02',
            '2026-12-27': '2027-01-02', '2026-12-30': '2027-01-02', '2026-12-31': '2027-01-09', '2027-01-01': '2027-01-09',
        };
        for (const [day, saturday] of Object.entries(expected)) assert.equal(defaultWeekEnding(gmt(day)), saturday, day);
    });

    test('the day is LONDON\'s: in summer, half past midnight on a Thursday is already the release day', () => {
        assert.equal(defaultWeekEnding(new Date('2026-06-17T22:30:00Z')), '2026-06-20', 'Wed 23:30 BST — the week in progress');
        assert.equal(defaultWeekEnding(new Date('2026-06-17T23:30:00Z')), '2026-06-27', 'Thu 00:30 BST — the following week');
        assert.equal(defaultWeekEnding(new Date('2026-10-25T12:00:00Z')), '2026-10-31', 'the Sunday the clocks go back');
        assert.equal(defaultWeekEnding(new Date('2026-03-26T12:00:00Z')), '2026-04-04', 'a Thursday before the clocks go forward');
    });

    test('…whatever zone the device is set to', () => {
        const src = new URL('./roster-alignment.js', REPO_ROOT_URL).href;
        const script = `const { defaultWeekEnding } = await import(${JSON.stringify(src)});
            console.log([defaultWeekEnding(new Date('2026-11-18T20:00:00Z')), defaultWeekEnding(new Date('2026-11-19T03:00:00Z'))].join(','));`;
        for (const TZ of ['Pacific/Auckland', 'America/Los_Angeles', 'UTC']) {
            const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, TZ }, encoding: 'utf8' }).trim();
            // Wed 20:00 London is Thursday in Auckland; Thu 03:00 London is still Wednesday in Los Angeles.
            assert.equal(out, '2026-11-21,2026-11-28', TZ);
        }
    });
});

// ── A REFUSED SAVE KEEPS THE ADMIN'S ANSWERS (v25.94, the 13 Nov review) ─────────────────────────
//
// v25.92's refusal re-read the week and recomputed every row, so every answer went back to its
// default — an unticked row came back ticked and the second Save wrote it, while the message named
// only the changed day. These hold `carryReviewAnswers` to real `computeCellStates` rows, and the
// first one follows the answer through to what the second Save WRITES.
describe('carryReviewAnswers — a refused Save keeps every answer but the changed day\'s', () => {
    const member = teamMembers.find(/** @param {any} m */ m => !m.hidden && !m.managerOnly && m.rosterType === 'main');
    const mname = member.name;
    const [MO, TU, WE] = ['2026-06-15', '2026-06-16', '2026-06-17'];
    /** A value that differs from the member's base shift on `date`. @param {string} date */
    const differ = (date) => { const b = getBaseShift(member, new Date(date + 'T12:00:00')); return (b === 'RD' || b === 'OFF') ? '07:00-15:00' : 'RD'; };
    const parse = { parsed: [{ memberName: mname, shifts: { [MO]: differ(MO), [TU]: differ(TU), [WE]: differ(WE) } }], dates: [MO, TU, WE] };
    const key = (/** @type {string} */ d) => `${mname}|${d}`;
    const m1 = { id: 'm1', memberName: mname, date: TU, value: '23:00-06:00', type: 'shift', source: 'manual' };
    /** The review as the admin leaves it: Monday unticked, "Use new roster" on Tuesday, Wednesday as drawn. */
    const answeredReview = () => {
        const states = computeCellStates(parse, [m1]);
        states.get(key(MO)).chosen = false;
        states.get(key(TU)).chosen = 'pdf';
        return states;
    };

    test('an answer on a row nobody changed is kept, the changed row starts from its default — and the second Save writes accordingly', () => {
        const before = computeCellStates(parse, [m1]);
        assert.deepEqual([before.get(key(MO)).state, before.get(key(TU)).state, before.get(key(WE)).state], ['DIFF', 'CONFLICT', 'DIFF'], 'premise');
        // A manager rewrote Tuesday after the read: that is the day the refusal named.
        const fresh = computeCellStates(parse, [{ ...m1, value: '14:00-22:00' }]);
        const { states, changed } = carryReviewAnswers(answeredReview(), before, fresh);
        assert.deepEqual(changed, [key(TU)]);
        assert.equal(states.get(key(MO)).chosen, false, 'Monday stays unticked');
        assert.equal(states.get(key(WE)).chosen, true, 'Wednesday stays ticked');
        assert.equal(states.get(key(TU)).chosen, null, 'Tuesday is asked again, over what it holds now');
        assert.equal(states.get(key(TU)).manualValue, '14:00-22:00');
        // What the second Save writes: Wednesday only — not the Monday the admin left out, and not Tuesday.
        assert.deepEqual(collectRosterWrites(states).map(w => w.date), [WE]);
    });

    test('a row whose OTHER records moved is asked again too — the whole row is compared, not its id', () => {
        const before = computeCellStates(parse, [m1]);
        // An older import copy of Monday appeared: the record the review showed is the same, the day is not.
        const fresh = computeCellStates(parse, [m1, { id: 'imp', memberName: mname, date: MO, value: differ(MO), type: 'shift', source: 'roster_import' }]);
        const { states, changed } = carryReviewAnswers(answeredReview(), before, fresh);
        assert.ok(changed.includes(key(MO)), `Monday is asked again (changed: ${changed.join(', ')})`);
        assert.notEqual(states.get(key(MO)).chosen, false, 'its untick went with it — the admin answers what the day holds now');
        assert.equal(states.get(key(TU)).chosen, 'pdf', 'Tuesday, untouched, keeps "Use new roster"');
    });

    test('an entered shift and its editor survive, and nothing is invented for a row only one read has', () => {
        const unreadable = { parsed: [{ memberName: mname, shifts: { [MO]: 'UNKNOWN|XZ9 GARBLED', [TU]: differ(TU) } }], dates: [MO, TU] };
        const answered = computeCellStates(unreadable, []);
        assert.equal(answered.get(key(MO)).state, 'UNREADABLE', 'premise');
        Object.assign(answered.get(key(MO)), { chosen: 'entered', entered: '06:00-14:00', draft: { type: 'shift', from: '06:00', to: '14:00', open: false } });
        const fresh = computeCellStates(unreadable, []);
        fresh.set(`${mname}|2026-06-20`, { state: 'DIFF', chosen: true });   // a row the first read never had
        const { states, changed } = carryReviewAnswers(answered, computeCellStates(unreadable, []), fresh);
        assert.deepEqual(changed, []);
        assert.deepEqual([states.get(key(MO)).chosen, states.get(key(MO)).entered, states.get(key(MO)).draft.from], ['entered', '06:00-14:00', '06:00']);
        assert.equal(states.get(`${mname}|2026-06-20`).chosen, true, 'left as drawn');
    });

    test('Skip all is handed back: a skipped person\'s ticks are restored, so pressing it again skips them as before', () => {
        const answered = answeredReview();
        // The admin had unticked Monday, then pressed Skip all — which remembers each tick and clears it.
        for (const d of [MO, WE]) { const s = answered.get(key(d)); s.preSkip = s.chosen !== false; s.chosen = false; }
        const before = computeCellStates(parse, [m1]);
        const kept = carryReviewAnswers(answered, before, computeCellStates(parse, [m1]), [mname]).states;
        assert.deepEqual([kept.get(key(MO)).chosen, kept.get(key(WE)).chosen], [false, true], 'the ticks Restore would put back');
        // Not skipped, the cleared ticks are carried as they are.
        const asIs = carryReviewAnswers(answered, before, computeCellStates(parse, [m1])).states;
        assert.deepEqual([asIs.get(key(MO)).chosen, asIs.get(key(WE)).chosen], [false, false]);
    });
});

// A SUNDAY OFFERS ONLY WHAT A SUNDAY MAY HOLD (test audit, 24 Nov 2026). `SUNDAY_FORBIDDEN_TYPES` was
// pinned only by a test that restates it: taking `other` out of it left every unit test green while the
// review's entry control offered the Other pill on a Sunday again. This asks the CONSUMER, by the owner's
// rule rather than by the list: Sundays are uncontracted, so Sunday work is always RDW, and the only
// other answer is that it was a rest day after all.
describe('the review entry control on a Sunday', () => {
    test('offers RDW and Rest Day, and nothing else — and says so', async () => {
        const { entryControlHtml } = await import('../roster-entry-control.js');
        const SUN = '2026-11-29';
        assert.equal(new Date(SUN + 'T12:00:00').getDay(), 0, 'premise: a Sunday');
        const html = entryControlHtml(`G. Miller|${SUN}`, { baseShift: 'RD', date: SUN }, SUN);
        const pills = [...html.matchAll(/<button[^>]*data-entry-type="(\w+)"[^>]*>/g)]
            .map(m => ({ type: m[1], off: /\sdisabled(?=[\s>])/.test(m[0]) }));
        assert.ok(pills.length >= 6, `premise: every pill is drawn (${pills.length})`);
        assert.deepEqual(pills.filter(p => !p.off).map(p => p.type).sort(), ['correction', 'rdw'],
            'only RDW and Rest Day may be entered on a Sunday');
        assert.match(html, /can be recorded on a Sunday — Sunday work is always Rest Day Working \(RDW\)\./);
        // …and the control: on a weekday every pill is open.
        const MON2 = '2026-11-30';
        const weekday = entryControlHtml(`G. Miller|${MON2}`, { baseShift: '06:00-14:00', date: MON2 }, MON2);
        assert.doesNotMatch(weekday, /data-entry-type="\w+"[^>]*\sdisabled/, 'a weekday offers every type');
    });
});

// UPLOAD TO REVIEW, FOR THE TWO CELLS THAT LOOKED LIKE ANSWERS (external review of v26.67). A Monday cell of only `|`
// became a rest day, and "06:00-10:00 / 14:00-18:00" became 06:00-10:00 — each a valid-looking duty out of a cell nobody
// could read with certainty. Through the server's real `buildSafeEntries` and the review's real `computeCellStates`:
// each is a row the admin sees as "check the PDF", and nothing is written for either.
describe('upload to review: an uncertain weekday cell is shown as "check the PDF", and never saved', () => {
    test('a Monday of only a line, and a Tuesday of two times, reach the admin unreadable — on a rest-day base too', async () => {
        const { createRequire } = await import('node:module');
        const require = createRequire(REPO_ROOT_URL);
        const { buildSafeEntries } = require('./functions/roster-parse-helpers.js');
        // A member whose base rests on both days, so an RD read would have been a silent MATCH — one already
        // started: a day before the start is a rest day too, but its own guarded row (`before-start`).
        const m = teamMembers.find((/** @type {any} */ x) => !x.hidden && !isBeforeMemberStart(x, new Date('2026-11-29T12:00:00')) && ['RD', 'OFF'].includes(getBaseShift(x, new Date('2026-11-30T12:00:00')))
            && ['RD', 'OFF'].includes(getBaseShift(x, new Date('2026-12-01T12:00:00'))));
        assert.ok(m, 'premise: a member who rests on Monday 30 November and Tuesday 1 December');
        const dates = ['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'];
        const headers = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        const w = console.warn; console.warn = () => {};
        let parsed;
        try {
            parsed = buildSafeEntries([{ memberName: m.name, Sun: 'RD', Mon: '|', Tue: '06:00-10:00 / 14:00-18:00',
                // …and a second range joined by a word or an em dash, which a list of separators missed (review of v26.69).
                Wed: '06:00-10:00 / 14:00 to 18:00', Thu: '06:00-10:00 / 14:00—18:00', Fri: 'RD', Sat: 'RD' }], headers, dates);
        } finally { console.warn = w; }
        const states = computeCellStates({ parsed, dates }, []);
        for (const date of ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03']) {
            const st = states.get(`${m.name}|${date}`);
            assert.equal(st?.state, 'UNREADABLE', `${date} reached the review as ${st?.state}, not a row to check`);
            assert.match(String(st?.parsedShift), /check the PDF$/, `${date}: the review does not say to check the PDF`);
        }
        assert.deepEqual(collectRosterWrites(states).filter((/** @type {any} */ wr) => ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03'].includes(wr.date)), [],
            'an uncertain cell was saved');
    });
});

// ── ONE PERSON'S SECTION, AND ONE ROW'S MARKUP (25 Nov 2026) ─────────────────────────────────────
// Both were inline in the render loop, reachable only through a page. `personSummary`
// (roster-review-states.js) decides which days get a row, what the badge counts and whether Skip all is
// offered; `reviewRow` (roster-review-rows.js) draws a row per state. Driven with cell states shaped as
// computeCellStates makes them, and this module's real `shiftDisplay`.
const { personSummary } = await import('../roster-review-states.js');
const { guardedRowHtml: guardedRowHtmlForRows } = await import('../roster-review-rows.js');
const { reviewRow } = await import('../roster-review-rows.js');
const { escapeHtml: escapeForRows } = await import('../html-utils.js');
describe('a person\'s section and its rows', () => {
    const WHO = 'Q. Tester';
    const states = (/** @type {Record<string, any>} */ byDate) => new Map(Object.entries(byDate).map(([d, s]) => [`${WHO}|${d}`, s]));
    const restAsk = { state: 'GUARDED', guarded: 'rest-day', parsedShift: 'SICK', chosen: null };
    const draw = (/** @type {any} */ s, date = '2026-06-15') =>
        reviewRow({ key: `${WHO}|${date}`, s, date, dayName: 'Mon', dateStr: '15 Jun', shiftDisplay, manualShiftDisplay });

    test('the badge counts changes, not notices; a matching day gets no row', () => {
        const p = personSummary(WHO, ['2026-06-14', '2026-06-15', '2026-06-16'],
            states({ '2026-06-14': { state: 'MATCH' }, '2026-06-15': { state: 'DIFF' }, '2026-06-16': { state: 'GUARDED', guarded: 'sunday' } }));
        assert.deepEqual(p.changedDates, ['2026-06-15', '2026-06-16'], 'in date order, the MATCH day left out');
        assert.equal(p.pendingCount, 1, 'a GUARDED row is a notice, not a change to approve');
        assert.equal(p.canWrite, true);
    });

    test('Skip all is offered for a person whose only rows ask the rest-day question — an answer writes', () => {
        const asks = personSummary(WHO, ['2026-06-15'], states({ '2026-06-15': restAsk }));
        assert.equal(asks.pendingCount, 0);
        assert.equal(asks.canWrite, true);
        assert.equal(personSummary(WHO, ['2026-06-14', '2026-06-15'], states({ '2026-06-14': { state: 'GUARDED', guarded: 'sunday' }, '2026-06-15': restAsk })).canWrite, true, 'beside a notice too');
        const notices = personSummary(WHO, ['2026-06-15'], states({ '2026-06-15': { state: 'GUARDED', guarded: 'sunday' } }));
        assert.equal(notices.canWrite, false, 'all notices: nothing to skip');
        assert.deepEqual(personSummary(WHO, ['2026-06-15'], states({})).changedDates, [], 'no cells: no section');
    });

    test('a DIFF row draws its tick as `chosen` says — an unticked row is drawn unticked, and skipped', () => {
        const on = draw({ state: 'DIFF', chosen: true, baseShift: 'RD', parsedShift: '06:00-14:00' });
        assert.equal(on.className, 'roster-change-row roster-change-diff');
        assert.match(on.html, /class="roster-tick" data-key="Q\. Tester\|2026-06-15" aria-pressed="true"/);
        assert.match(on.html, /act-update">Update</);
        const off = draw({ state: 'DIFF', chosen: false, baseShift: 'RD', parsedShift: '06:00-14:00' });
        assert.equal(off.className, 'roster-change-row roster-change-diff is-skipped');
        assert.match(off.html, /class="roster-tick off"[^>]*aria-pressed="false"/);
    });

    test('a CONFLICT starts on "Keep saved"; a REMOVE_IMPORT says the earlier upload’s hours give way to the normal shift', () => {
        const c = draw({ state: 'CONFLICT', chosen: 'manual', manualValue: '07:00-15:00', parsedShift: '06:00-14:00' });
        assert.equal(c.className, 'roster-change-row roster-change-conflict');
        assert.match(c.html, /data-pick="manual" aria-pressed="true">Keep saved/);
        assert.match(c.html, /data-pick="pdf" aria-pressed="false">Use new roster/);
        const r = draw({ state: 'REMOVE_IMPORT', chosen: true, manualValue: '07:00-15:00', baseShift: 'RD' });
        assert.match(r.html, /Earlier upload’s entry — this roster shows the normal day/);
        assert.doesNotMatch(r.html, /no longer on the roster/, 'under a name it read as the person having left (owner, 26 Nov 2026)');
        assert.match(r.html, /act-clear">Back to normal/);
    });

    test('an UNREADABLE row with readings starts on NEITHER; one without readings offers the entry', () => {
        const pick = draw({ state: 'UNREADABLE', chosen: null, parsedShift: 'UNKNOWN|X', options: [{ display: '06:00-14:00' }, { display: 'RD' }] });
        assert.equal(pick.className, 'roster-change-row roster-change-unreadable', 'unanswered: the unreadable style');
        assert.doesNotMatch(pick.html, /data-opt="0" aria-pressed="true"/);
        assert.match(pick.html, /data-opt="skip" aria-pressed="true">Skip/, 'Skip is what an unanswered row means');
        const bare = draw({ state: 'UNREADABLE', chosen: null, parsedShift: 'UNKNOWN|X' });
        assert.equal(bare.className, 'roster-change-row roster-change-unreadable roster-change-row--stacked');
        assert.match(bare.html, />Enter the shift</);
    });

    test('a GUARDED row is guardedRowHtml\'s, with the roster\'s own badge', () => {
        const g = draw(restAsk);
        assert.equal(g.className, 'roster-change-row roster-change-guarded');
        assert.equal(g.html, guardedRowHtmlForRows({ key: `${WHO}|2026-06-15`, s: restAsk, dayName: 'Mon', dateStr: '15 Jun',
            badgeHtml: shiftDisplay('SICK', '2026-06-15'), esc: escapeForRows, heldDisplay: manualShiftDisplay }));
    });

    // "Saved now" printed the stored value as text (5 Dec 2026): a saved RDW's value is the bare time, so it
    // read as an ordinary shift, and codes such as RD or TRG were shown raw. It wears the badge a CONFLICT's
    // saved value wears (`manualShiftDisplay`).
    test('a GUARDED row’s "Saved now" wears the saved value’s badge — a saved RDW keeps its 💼', () => {
        const SUN = '2026-06-14';
        const held = (/** @type {any} */ extra) => draw({ state: 'GUARDED', guarded: 'sunday-other', parsedShift: 'TRG', chosen: null,
            manualId: 'm1', ...extra }, SUN).html.match(/Saved now<\/span><span class="roster-guard-val">([\s\S]*?)<\/span><\/div>/)?.[1];
        const rdw = held({ manualValue: '10:00-14:00', manualType: 'rdw' });
        assert.equal(rdw, manualShiftDisplay({ manualValue: '10:00-14:00', manualType: 'rdw' }));
        assert.match(String(rdw), /RDW/, 'a saved rest-day-working shift read as an ordinary one');
        assert.equal(held({ manualValue: 'SICK', manualType: 'sick' }), manualShiftDisplay({ manualValue: 'SICK' }), 'an absence wears the Absent badge');
        assert.equal(held({ manualValue: 'RD', manualType: 'rd' }), manualShiftDisplay({ manualValue: 'RD' }), 'not the bare code');
    });
});

// ── A read once sent holds its week (5 Dec 2026) ────────────────────────────────────────────────
// v28.19 asks for the default week again on every press of Read roster, so a page left open across
// Thursday offers the new one. A RETRY is not a new upload: it sends the same file, so it must send the
// same week, or a read sent at 23:55 on a Wednesday and retried at 00:05 went with the FOLLOWING week —
// refused (409) for a PDF with a text layer, and written seven days late for a scanned one. Driven
// through the real card with a small fake DOM; the request's own `X-Week-Ending` is what is asserted.
describe('the Weekly Roster card: a retry sends the week the first read was sent with', () => {
    /** A stand-in element: value, state, and listeners that `fire` runs and awaits. */
    function fakeEl() {
        /** @type {Record<string, Function[]>} */ const on = {};
        const classes = new Set();
        const node = /** @type {any} */ ({
            value: '', disabled: false, textContent: '', inert: false, files: /** @type {any[]} */ ([]),
            style: {}, dataset: {}, innerHTML: '',
            get className() { return [...classes].join(' '); },
            set className(v) { classes.clear(); String(v).split(/\s+/).filter(Boolean).forEach(c => classes.add(c)); },
            classList: { add: (/** @type {string[]} */ ...c) => c.forEach(x => classes.add(x)),
                remove: (/** @type {string[]} */ ...c) => c.forEach(x => classes.delete(x)),
                contains: (/** @type {string} */ c) => classes.has(c), toggle: () => {} },
            addEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => { (on[t] ??= []).push(fn); },
            removeEventListener: () => {},
            querySelector: () => null, querySelectorAll: () => [], append: () => {}, appendChild: () => {},
            replaceChildren: () => {}, setAttribute: () => {}, removeAttribute: () => {},
            dispatchEvent: (/** @type {{ type: string }} */ ev) => { for (const fn of on[ev.type] ?? []) fn(ev); return true; },
            fire: async (/** @type {string} */ t) => { for (const fn of on[t] ?? []) await fn({ type: t }); },
            click: () => node.fire('click'),
        });
        return node;
    }

    const IDS = ['rosterUploadCard', 'rosterType', 'rosterWeekEnding', 'rosterFileInput', 'rosterFileName',
        'rosterParseBtn', 'rosterParseFeedback', 'rosterReviewSection', 'rosterOutcome', 'rosterReviewLabel',
        'rosterChangeList', 'rosterApplyBtn', 'rosterCancelBtn', 'rosterApplyFeedback'];
    /** @type {Record<string, any>} */ let els;
    /** @type {string[]} */ let sentWeeks;
    /** @type {Record<string, any>} */ const saved = {};
    let now = 0;
    const realNow = Date.now;

    beforeEach(async () => {
        els = Object.fromEntries(IDS.map(id => [id, fakeEl()]));
        els.rosterType.value = 'main';
        sentWeeks = [];
        for (const k of ['document', 'FileReader', 'fetch']) saved[k] = /** @type {any} */ (globalThis)[k];
        Object.assign(globalThis, {
            document: { getElementById: (/** @type {string} */ id) => els[id] ?? null, visibilityState: 'visible',
                addEventListener: () => {}, removeEventListener: () => {}, createElement: () => fakeEl(), body: fakeEl() },
            FileReader: class { /** @type {any} */ result = null; onload = () => {}; onerror = () => {};
                readAsDataURL() { this.result = 'data:application/pdf;base64,AAAA'; queueMicrotask(() => this.onload()); } },
            // The server refuses each read, as a breaker or a dropped connection would leave it: a retry follows.
            fetch: async (/** @type {string} */ _url, /** @type {{ headers: Record<string, string> }} */ init) => {
                sentWeeks.push(init.headers['X-Week-Ending']);
                return { ok: false, status: 503, json: async () => ({ error: 'The roster reader is busy. Try again.' }) };
            },
        });
        Date.now = () => now;
        const { initRosterUpload } = await import('../operations-roster-upload.js');
        now = Date.parse('2026-11-11T23:55:00Z');                  // Wednesday 23:55 in London (GMT)
        initRosterUpload({ currentUser: 'A. Test', parseUrl: 'https://example.invalid/parse', getIdToken: async () => 't' });
        els.rosterFileInput.files = [{ name: 'roster.pdf', size: 1000 }];
        await els.rosterFileInput.fire('change');
    });
    afterEach(() => {
        Date.now = realNow;
        for (const [k, v] of Object.entries(saved)) /** @type {any} */ (globalThis)[k] = v;
    });

    test('Read roster pressed again after midnight into Thursday sends the same week', async () => {
        assert.equal(els.rosterWeekEnding.value, '2026-11-14', 'premise: on a Wednesday the form offers the week in progress');
        await els.rosterParseBtn.click();
        now = Date.parse('2026-11-12T00:05:00Z');               // Thursday 00:05: the default is now the 21st
        await els.rosterParseBtn.click();
        assert.deepEqual(sentWeeks, ['2026-11-14', '2026-11-14'], 'the retry moved the week the file was read for');
        assert.equal(els.rosterWeekEnding.value, '2026-11-14', 'the form shows the week that was sent');
    });

    test('so does the picker opening between the two presses', async () => {
        await els.rosterParseBtn.click();
        now = Date.parse('2026-11-12T00:05:00Z');
        els.rosterWeekEnding.dispatchEvent({ type: 'date-picker-opening' });
        assert.equal(els.rosterWeekEnding.value, '2026-11-14');
    });

    test('another file asks the week again, so a page left open across Thursday still moves on', async () => {
        await els.rosterParseBtn.click();
        now = Date.parse('2026-11-12T10:00:00Z');
        els.rosterFileInput.files = [{ name: 'next-week.pdf', size: 1000 }];
        await els.rosterFileInput.fire('change');
        await els.rosterParseBtn.click();
        assert.deepEqual(sentWeeks, ['2026-11-14', '2026-11-21']);
    });

    test('and an untouched form with nothing sent follows the day, as v28.19 made it', async () => {
        now = Date.parse('2026-11-12T00:05:00Z');
        await els.rosterParseBtn.click();
        assert.deepEqual(sentWeeks, ['2026-11-21']);
    });
});

// ── THE OPERATIONS AUDIT, ROSTER SLICE (16 Dec 2026) ─────────────────────────────────────────────
// Each block holds one finding of the line-by-line audit: B = a bug, O = the owner's call taken, D = debt
// whose fix is a rule a test can hold. Real roster patterns, names never printed.
const rs16 = await import('../roster-review-states.js');
const ec16 = await import('../roster-entry-control.js');
const cr16 = await import('../roster-cell-rules.js');
const WEEK16 = ['2026-06-14', '2026-06-15', '2026-06-16', '2026-06-17', '2026-06-18', '2026-06-19', '2026-06-20'];
/** A main-roster member with no start date, who works the Tuesday of WEEK16. */
const worker16 = teamMembers.find((/** @type {any} */ x) => !x.hidden && !x.managerOnly && !x.startDate && x.rosterType === 'main'
    && /^\d{2}:\d{2}-\d{2}:\d{2}$/.test(getBaseShift(x, new Date('2026-06-16T12:00:00'))));
const base16 = (/** @type {string} */ d) => getBaseShift(worker16, new Date(d + 'T12:00:00'));
const asBase16 = () => Object.fromEntries(WEEK16.map(d => [d, base16(d)]));
const TUE16 = '2026-06-16';

describe('O2 — an answer equal to the base roster writes no record (rule 5)', () => {
    test('premise: a member who works the Tuesday', () => assert.ok(worker16));

    test('a CONFLICT answered "Use new roster" where the new roster prints the base deletes the hand-made record, and writes nothing', () => {
        const manual = { id: 'man1', memberName: worker16.name, date: TUE16, type: 'correction', value: 'RD' };
        const states = computeCellStates({ parsed: [{ memberName: worker16.name, shifts: asBase16() }], dates: WEEK16 }, [manual]);
        const s = states.get(`${worker16.name}|${TUE16}`);
        assert.equal(s.state, 'CONFLICT');
        s.chosen = 'pdf';
        const w = collectRosterWrites(states);
        assert.deepEqual(w.map(x => [x.value, x.replaceId, !!x.deleteOnly]), [[null, 'man1', true]],
            'a record equal to the base was written — it would hide a later base change');
        const o = rs16.reviewOutcome(states);
        assert.deepEqual([o.updates, o.clears], [0, 1], 'the summary calls it a clear');
    });

    test('a reading PICKED equal to the base writes nothing over nothing, and clears an earlier upload', () => {
        const shifts = { ...asBase16(), [TUE16]: 'UNKNOWN|X' };
        const choices = { [`${worker16.name}|${TUE16}`]: [base16(TUE16), '23:00-07:00'] };
        const pick = (/** @type {any[]} */ existing) => {
            const states = computeCellStates({ parsed: [{ memberName: worker16.name, shifts }], dates: WEEK16, choices }, existing);
            const s = states.get(`${worker16.name}|${TUE16}`);
            s.chosen = s.options.findIndex((/** @type {any} */ o) => o.display === base16(TUE16));
            assert.ok(s.chosen >= 0, 'premise: the base reading is offered');
            return collectRosterWrites(states).map(x => [x.value, x.replaceId ?? null, !!x.deleteOnly]);
        };
        assert.deepEqual(pick([]), []);
        assert.deepEqual(pick([{ id: 'imp', memberName: worker16.name, date: TUE16, type: 'shift', value: '23:00-07:00', source: 'roster_import' }]),
            [[null, 'imp', true]]);
    });

    test('a value ENTERED equal to the base writes nothing, and the entry says why', () => {
        const states = computeCellStates({ parsed: [{ memberName: worker16.name, shifts: { ...asBase16(), [TUE16]: 'UNKNOWN|X' } }], dates: WEEK16 }, []);
        const s = states.get(`${worker16.name}|${TUE16}`);
        const [from, to] = base16(TUE16).split('-');
        s.draft = { type: 'shift', from, to, open: true };
        ec16.commitEntry(s);
        assert.equal(s.chosen, 'entered');
        assert.deepEqual(collectRosterWrites(states), []);
        assert.match(ec16.entryControlHtml(`${worker16.name}|${TUE16}`, s, TUE16), /The same as the base roster — nothing new is recorded/);
    });

    test('answerIsBase is the MATCH comparison: a weekday RDW marker at the base hours is still a change; a Sunday is not', () => {
        assert.equal(rs16.answerIsBase('06:00-14:00', '06:00-14:00', '2026-06-15'), true);
        assert.equal(rs16.answerIsBase('RDW|06:00-14:00', '06:00-14:00', '2026-06-15'), false, 'the overtime would be lost');
        assert.equal(rs16.answerIsBase('RDW|06:00-14:00', '06:00-14:00', '2026-06-14'), true, 'Sunday work is always RDW');
        assert.equal(rs16.answerIsBase('OFF', 'RD', '2026-06-15'), true, 'a rest day either way');
        const sunday = { state: 'UNREADABLE', chosen: 0, options: [{ display: 'RDW|06:00-14:00' }], baseShift: '06:00-14:00', manualId: null };
        assert.deepEqual(collectRosterWrites(new Map([['Q. Tester|2026-06-14', /** @type {any} */ (sunday)]])), [], 'and the Save asks it that way round');
        assert.equal(rs16.answerIsBase('AL', 'RD', '2026-06-15'), false, 'leave on a rest day counts (30 Nov 2026)');
        assert.equal(rs16.answerIsBase(null, 'RD', '2026-06-15'), false);
    });
});

describe('B4 / O4 — a blank before the start date is no row', () => {
    const starter = { name: 'V. Invented', currentWeek: 1, rosterType: 'main', role: 'CEA', startDate: new Date(2026, 5, 18) };
    const run = (/** @type {Record<string, string>} */ shifts, /** @type {any[]} */ existing = []) => {
        teamMembers.push(starter);
        try {
            const states = computeCellStates({ parsed: [{ memberName: starter.name, shifts }], dates: WEEK16 }, existing);
            return { states, at: (/** @type {string} */ d) => states.get(`${starter.name}|${d}`) };
        } finally { teamMembers.splice(teamMembers.indexOf(starter), 1); }
    };
    const blank = (/** @type {string} */ d) => `UNKNOWN|no ${d} cell was read — check the PDF`;

    test('a starter blank for the whole week ahead of the start gets no rows — not seven notices', () => {
        const shifts = Object.fromEntries(WEEK16.map((d, i) => [d, i === 0 ? 'RD' : blank(d)]));
        const { states, at } = run(shifts);
        assert.deepEqual(rs16.personSummary(starter.name, WEEK16.slice(0, 4), states).changedDates, [],
            'a blank before the start drew "check the PDF" above "so nothing is recorded"');
        assert.equal(at(WEEK16[0]).state, 'MATCH', 'the Sunday is not turned into a question before the start');
    });

    test('before the start, a printed shift, and a blank over a saved record, still get their notice', () => {
        const shifts = { [WEEK16[0]]: 'RD', [WEEK16[1]]: '07:00-15:00', [WEEK16[2]]: blank('Tuesday') };
        const held = [{ id: 'h', memberName: starter.name, date: WEEK16[2], type: 'shift', value: '08:00-16:00', source: 'roster_import' }];
        const { at } = run(shifts, held);
        assert.deepEqual([at(WEEK16[1]).state, at(WEEK16[1]).guarded], ['GUARDED', 'before-start']);
        assert.deepEqual([at(WEEK16[2]).state, at(WEEK16[2]).guarded], ['GUARDED', 'before-start']);
    });

    test('a bilingual OFF printed before the start is nothing to say, as RD is', () => {
        const { at } = run({ [WEEK16[1]]: 'OFF', [WEEK16[2]]: 'RD' });
        assert.equal(at(WEEK16[1]).state, 'MATCH', 'OFF became a before-start notice');
        assert.equal(at(WEEK16[2]).state, 'MATCH');
    });
});

describe('B3 — an unreadable row is drawn as the keystroke patch paints it', () => {
    const KEY = `${worker16?.name}|${TUE16}`;
    const options = [{ value: '06:00-14:00', display: '06:00-14:00', guarded: null }, { value: '07:00-15:00', display: '07:00-15:00', guarded: null }];
    const draw = (/** @type {any} */ s) => reviewRow({ key: KEY, s, date: TUE16, dayName: 'Tue', dateStr: '16 Jun', shiftDisplay, manualShiftDisplay });
    const tagOf = (/** @type {string} */ html) => html.match(/class="roster-act ([^"]*)">([^<]*)</)?.slice(1);
    const base = { state: 'UNREADABLE', parsedShift: 'UNKNOWN|X', baseShift: '06:20-13:45', date: TUE16, christmas: false, draft: { type: 'shift', from: '05:00', to: '13:00' } };

    for (const shape of ['no readings', 'readings']) {
        test(`${shape}: an ENTERED row redrawn (after a refused Save) is not tinted, and reads "Your entry"`, () => {
            const s = { ...base, options: shape === 'readings' ? options : null, chosen: 'entered', entered: { value: '05:00-13:00', display: '05:00-13:00', guarded: null } };
            const d = draw(s);
            assert.ok(!d.className.includes('roster-change-unreadable'), 'an answered row came back tinted as unanswered');
            assert.deepEqual(tagOf(d.html), ['act-choice', 'Your entry']);
            assert.deepEqual(ec16.unreadableTag(s), { text: 'Your entry', cls: 'act-choice' }, 'the patch says the same');
        });
        test(`${shape}: an unanswered row is tinted and reads "Couldn’t read"`, () => {
            const d = draw({ ...base, options: shape === 'readings' ? options : null, chosen: null, entered: null });
            assert.ok(d.className.includes('roster-change-unreadable'));
            assert.deepEqual(tagOf(d.html), ['act-read', 'Couldn’t read']);
        });
    }

    test('a picked reading reads "Your choice", untinted; an entry left as a rest day reads "Not recorded" on both shapes', () => {
        const picked = draw({ ...base, options, chosen: 1, entered: null });
        assert.deepEqual(tagOf(picked.html), ['act-choice', 'Your choice']);
        assert.ok(!picked.className.includes('roster-change-unreadable'));
        // An absence entered on a base rest day, answered "Rest day — leave it".
        const left = { ...base, baseShift: 'RD', chosen: null, entered: null, draft: { type: 'sick', swap: 'no' } };
        assert.ok(ec16.entryLeftAsRest(/** @type {any} */ (left)), 'premise: the entry was left as a rest day');
        for (const opts of [null, options]) {
            const d = draw({ ...left, options: opts });
            assert.deepEqual(tagOf(d.html), ['act-none', 'Not recorded']);
            assert.ok(!d.className.includes('roster-change-unreadable'));
        }
    });
});

describe('B5 / O3 — a review value is drawn dated, and "from" is what the day holds now', () => {
    const KEY = 'Q. Tester|2026-06-14';
    const draw = (/** @type {any} */ s, date = '2026-06-14') =>
        reviewRow({ key: KEY, s, date, dayName: 'Sun', dateStr: '14 Jun', shiftDisplay, manualShiftDisplay }).html;
    const from = (/** @type {string} */ html) => html.match(/roster-from-val">([\s\S]*?)<\/span>\s*<span class="roster-to-val/)?.[1];

    test('a worked base Sunday is RDW as the "from" of a change, as it is as the "to" of Back to normal', () => {
        const diff = draw({ state: 'DIFF', chosen: true, baseShift: '08:30-16:30', parsedShift: 'RD', displayShift: 'RD' });
        assert.equal(from(diff), shiftDisplay('08:30-16:30', '2026-06-14'));
        assert.match(String(from(diff)), /badge-rdw/, 'the same Sunday read "Early" on one row and "RDW" on another');
        assert.match(manualShiftDisplay({ manualValue: '08:30-16:30', manualType: 'shift' }, '2026-06-14'), /badge-rdw/);
    });

    test('a change over an EARLIER UPLOAD shows that upload’s entry as "from", and says it is replaced', () => {
        const html = draw({ state: 'DIFF', chosen: true, baseShift: '06:00-14:00', parsedShift: '09:00-17:00', displayShift: '09:00-17:00',
            manualId: 'imp', manualValue: '08:00-16:00', manualType: 'shift', manualSource: 'roster_import' }, '2026-06-15');
        assert.equal(from(html), shiftDisplay('08:00-16:00', '2026-06-15'), 'the base was shown, not what the Calendar shows');
        assert.match(html, /Replaces an earlier upload’s entry/);
        const fresh = draw({ state: 'DIFF', chosen: true, baseShift: '06:00-14:00', parsedShift: '09:00-17:00', displayShift: '09:00-17:00' }, '2026-06-15');
        assert.equal(from(fresh), shiftDisplay('06:00-14:00', '2026-06-15'));
        assert.doesNotMatch(fresh, /earlier upload/);
    });

    test('an unreadable row over an earlier upload shows it as Saved, as one over a hand-made record does', () => {
        for (const options of [null, [{ value: '06:00-14:00', display: '06:00-14:00' }, { value: 'RD', display: 'RD' }]]) {
            const html = draw({ state: 'UNREADABLE', chosen: null, parsedShift: 'UNKNOWN|X', baseShift: 'RD', options, isManual: false,
                manualId: 'imp', manualValue: '08:00-16:00', manualType: 'shift', manualSource: 'roster_import', draft: {} }, '2026-06-15');
            assert.match(html, /roster-cb-lab">Saved<\/span>\s*<span class="roster-cv-manual">[^]*08:00-16:00/, 'the entry a pick deletes was not shown');
        }
    });
});

describe('D4 — the page draws its banner from the verdict the ticks were decided with', () => {
    test('alignmentOf hands back the states’ own verdict, and refuses a map it did not make', () => {
        const states = computeCellStates({ parsed: [{ memberName: worker16.name, shifts: asBase16() }], dates: WEEK16 }, []);
        const v = rs16.alignmentOf(states);
        assert.equal(v.blocked, false);
        assert.ok(v.byMember instanceof Map);
        assert.equal(rs16.alignmentOf(states), v, 'one verdict, asked twice');
        assert.throws(() => rs16.alignmentOf(new Map()), TypeError);
    });
    test('a refusal carried onto a redrawn review keeps it — carryReviewAnswers returns the fresh states', () => {
        const parsed = { parsed: [{ memberName: worker16.name, shifts: asBase16() }], dates: WEEK16 };
        const fresh = computeCellStates(parsed, []);
        const { states } = carryReviewAnswers(computeCellStates(parsed, []), computeCellStates(parsed, []), fresh);
        assert.equal(rs16.alignmentOf(states), rs16.alignmentOf(fresh));
    });
});

describe('D6 — what each review control does to its row', () => {
    const diff = (/** @type {any} */ extra = {}) => ({ state: 'DIFF', chosen: true, rosterBlocked: false, ...extra });

    test('a tick flips a DIFF or REMOVE_IMPORT row, and does nothing on a refused read', () => {
        for (const s of [diff(), diff({ state: 'REMOVE_IMPORT' })]) {
            assert.equal(rs16.pressTick(s), false); assert.equal(s.chosen, false);
            assert.equal(rs16.pressTick(s), true); assert.equal(s.chosen, true);
        }
        const blocked = diff({ rosterBlocked: true });
        assert.equal(rs16.pressTick(blocked), null);
        assert.equal(blocked.chosen, true, 'a refused read’s tick is the escape hatch the breaker closes');
        assert.equal(rs16.pressTick(/** @type {any} */ ({ state: 'CONFLICT', chosen: 'manual' })), null);
    });

    test('Skip all unticks, and Restore hands back what each row HAD — an unticked row stays unticked', () => {
        const on = diff(), off = diff({ chosen: false }), clear = diff({ state: 'REMOVE_IMPORT' });   // an old entry to clear is a tick too
        for (const s of [on, off, clear]) assert.equal(rs16.skipRow(s, true), 'tick');
        assert.deepEqual([on.chosen, off.chosen, clear.chosen], [false, false, false]);
        for (const s of [on, off, clear]) rs16.skipRow(s, false);
        assert.deepEqual([on.chosen, off.chosen, clear.chosen], [true, false, true], 'Restore re-ticked a row the admin (or the drift check) had unticked');
    });

    test('Skip all takes back a conflict’s "Use new roster", a rest-day answer, and an unreadable row’s pick and entry', () => {
        const c = { state: 'CONFLICT', chosen: 'pdf' };
        assert.equal(rs16.skipRow(/** @type {any} */ (c), true), 'conflict'); assert.equal(c.chosen, 'manual');
        c.chosen = 'pdf'; rs16.skipRow(/** @type {any} */ (c), false);
        assert.equal(c.chosen, 'manual', 'O5: Restore does not re-pick the new roster');
        const g = { state: 'GUARDED', chosen: 'swapped' };
        assert.equal(rs16.skipRow(/** @type {any} */ (g), false), null); assert.equal(g.chosen, 'swapped', 'Restore leaves an answer as it is');
        assert.equal(rs16.skipRow(/** @type {any} */ (g), true), 'guarded'); assert.equal(g.chosen, null);
        assert.equal(rs16.skipRow(/** @type {any} */ ({ state: 'GUARDED', chosen: null }), true), null, 'nothing to take back');
        const u = { state: 'UNREADABLE', chosen: 'entered', entered: { value: 'x' }, draft: { type: 'shift', from: '06:00', to: '14:00', open: true } };
        assert.equal(rs16.skipRow(/** @type {any} */ (u), true), 'unreadable');
        assert.deepEqual([u.chosen, u.entered, u.draft.open, u.draft.type], [null, null, false, null]);
        const u2 = { state: 'UNREADABLE', chosen: 0 };
        assert.equal(rs16.skipRow(/** @type {any} */ (u2), false), null); assert.equal(u2.chosen, 0, 'Restore does not touch an unreadable row');
    });

    test('a skipped section writes nothing — through the collector', () => {
        const states = computeCellStates({ parsed: [{ memberName: worker16.name, shifts: { ...asBase16(), [TUE16]: 'RD' } }], dates: WEEK16 }, []);
        assert.equal(collectRosterWrites(states).length, 1, 'premise: one ticked change');
        for (const s of states.values()) rs16.skipRow(s, true);
        assert.deepEqual(collectRosterWrites(states), []);
        for (const s of states.values()) rs16.skipRow(s, false);
        assert.equal(collectRosterWrites(states).length, 1);
    });

    test('the swap question is answered only where it is asked', () => {
        const asks = { state: 'GUARDED', guarded: 'rest-day', parsedShift: 'SICK', chosen: null, rosterBlocked: false, christmas: false };
        assert.equal(rs16.answerSwap(/** @type {any} */ (asks), true), true); assert.equal(asks.chosen, 'swapped');
        rs16.answerSwap(/** @type {any} */ (asks), false); assert.equal(asks.chosen, 'free');
        const sunday = { state: 'GUARDED', guarded: 'sunday', parsedShift: 'SICK', chosen: null };
        assert.equal(rs16.answerSwap(/** @type {any} */ (sunday), true), false); assert.equal(sunday.chosen, null);
    });

    test('a reading or Skip closes the entry; shutting the editor keeps it; a conflict pick is manual unless "pdf"', () => {
        const u = { state: 'UNREADABLE', chosen: 'entered', entered: { value: 'x' }, draft: { type: 'shift', from: '06:00', to: '14:00', open: true } };
        rs16.pickReading(/** @type {any} */ (u), '1');
        assert.deepEqual([u.chosen, u.entered, u.draft.open], [1, null, false]);
        rs16.pickReading(/** @type {any} */ (u), 'skip'); assert.equal(u.chosen, null);
        const e = { state: 'UNREADABLE', chosen: 'entered', entered: { value: 'x' }, draft: { type: 'shift', from: '06:00', to: '14:00', open: true } };
        assert.equal(rs16.toggleEntryOpen(/** @type {any} */ (e)), false);
        assert.deepEqual([e.chosen, e.draft.type, e.draft.from], ['entered', 'shift', '06:00'], 'a disclosure discarded a committed entry');
        assert.equal(rs16.toggleEntryOpen(/** @type {any} */ (e)), true);
        const c = { state: 'CONFLICT', chosen: null };
        assert.equal(rs16.pickConflict(/** @type {any} */ (c), 'pdf'), true);
        assert.equal(rs16.pickConflict(/** @type {any} */ (c), 'something else'), false); assert.equal(c.chosen, 'manual');
    });

    test('unsavedWork: a write to make, or an entry begun — never a refused read', () => {
        const states = computeCellStates({ parsed: [{ memberName: worker16.name, shifts: { ...asBase16(), [TUE16]: 'UNKNOWN|X' } }], dates: WEEK16 }, []);
        assert.equal(rs16.unsavedWork(states), false, 'an unanswered question is not work');
        const s = states.get(`${worker16.name}|${TUE16}`);
        s.draft = { type: 'shift', from: '06', to: '' };
        assert.equal(rs16.unsavedWork(states), true, 'a half-typed entry is work');
        s.rosterBlocked = true;
        assert.equal(rs16.unsavedWork(states), false, 'a refused read writes nothing and takes no entry');
        const diffs = computeCellStates({ parsed: [{ memberName: worker16.name, shifts: { ...asBase16(), [TUE16]: 'RD' } }], dates: WEEK16 }, []);
        assert.equal(rs16.unsavedWork(diffs), true, 'a ticked change Save would write');
        // Reading another roster asks only when an answer would be lost — and ONE answer among several is enough.
        const drawn = () => new Map(['14', '15'].map(d => [`Q. Tester|2026-06-${d}`, /** @type {any} */ ({ state: 'DIFF', chosen: true })])), one = drawn();
        assert.equal(rs16.reviewAnswered(one, drawn()), false, 'the ticks the review drew are not the admin’s');
        one.get('Q. Tester|2026-06-15').chosen = false;
        assert.equal(rs16.reviewAnswered(one, drawn()), true, 'one row un-ticked');
    });
});

describe('the audit’s test gaps — guards whose mutation stayed green', () => {
    test('a row that fits BOTH a day early and a day late, better late, is called right', async () => {
        // No real week clears both bars at once (searched: every member, twenty weeks), so the guard is pinned
        // on a pattern built for it: fixed pattern 1 lent, for this test only, an A/B alternation. Then the
        // day before and the day after agree on five days, and the read below fits a day late on six.
        const { fixedRoster } = await import('../roster-data.js');
        const saved = fixedRoster[1];
        const A = '09:00-17:00', B = '10:00-18:00';
        fixedRoster[1] = { sun: A, mon: B, tue: A, wed: B, thu: A, fri: B, sat: A };
        try {
            const m = { name: 'Q. Fixed', rosterType: 'fixed', currentWeek: 1, role: 'CEA' };
            const shifts = Object.fromEntries(WEEK16.map((d, i) => [d, i === 0 ? 'AL' : i === 6 ? B : (i % 2 ? A : B)]));
            const at = (/** @type {string} */ d, /** @type {number} */ off) => { const t = new Date(d + 'T12:00:00'); t.setDate(t.getDate() + off); return getBaseShift(/** @type {any} */ (m), t); };
            const score = (/** @type {number} */ off) => WEEK16.filter(d => shifts[d] === at(d, off)).length;
            assert.deepEqual([score(0), score(1), score(-1)], [0, 5, 6], 'premise: both bars clear, a day late the better');
            assert.equal(detectShiftedRow(/** @type {any} */ (m), shifts, WEEK16), 'right', 'a clear right-shift was called left');
        } finally { fixedRoster[1] = saved; }
    });

    test('a drifted Christmas row is held back once — never also "not selected"', () => {
        const xmas = { state: 'DIFF', christmas: true, drift: 'left', chosen: false, rosterBlocked: false };
        const o = rs16.reviewOutcome(new Map([['A|2026-12-25', /** @type {any} */ (xmas)]]));
        assert.deepEqual([o.heldBack, o.christmasHeld], [1, 0]);
        const plain = { ...xmas, drift: null };
        const p = rs16.reviewOutcome(new Map([['A|2026-12-25', /** @type {any} */ (plain)]]));
        assert.deepEqual([p.heldBack, p.christmasHeld], [0, 1]);
        const two = rs16.reviewOutcome(new Map([['A|2026-12-25', /** @type {any} */ ({ ...plain, state: 'REMOVE_IMPORT' })], ['A|2026-12-26', /** @type {any} */ ({ ...plain, chosen: true, parsedShift: 'RD' })]]));
        assert.equal(two.christmasHeld, 1, 'an old entry left unticked is counted, a day ticked on purpose is not');
    });
});

describe('the small shared readings (D2, D3, D7)', () => {
    test('normRest, isTimeRange and findTimeRange', () => {
        assert.equal(cr16.normRest('OFF'), 'RD'); assert.equal(cr16.normRest('AL'), 'AL');
        assert.equal(cr16.isTimeRange('06:00-14:00'), true);
        assert.equal(cr16.isTimeRange('6:00-14:00'), true, 'a hand-made record may hold a one-digit hour');
        assert.equal(cr16.isTimeRange('RDW|06:00-14:00'), false);
        assert.equal(cr16.isTimeRange(null), false);
        assert.equal(cr16.findTimeRange('RDW 14:30-22:00 or Absent'), '14:30-22:00');
        assert.equal(cr16.findTimeRange('SICK'), null);
        assert.equal(isZeroLengthRange('6:00-06:00'), true, 'the same clock time, however it is written');
        assert.equal(isZeroLengthRange('06:00-06:01'), false);
    });
    test('one test of "on the review" — known and not hidden', async () => {
        const { memberOnReview } = await import('../roster-alignment.js');
        assert.equal(memberOnReview(worker16.name), worker16);
        assert.equal(memberOnReview('Nobody At All'), undefined);
        const hidden = teamMembers.find((/** @type {any} */ x) => x.hidden);
        assert.ok(hidden, 'needs a hidden member on the roster, or "not hidden" is not asked');
        assert.equal(memberOnReview(hidden.name), undefined);
    });
    test('the drift warning uses the typographic apostrophe the sentences around it use', () => {
        assert.match(driftCopy('left', 'A. Name'), /A\. Name’s week lines up/);
        assert.doesNotMatch(driftCopy('right', 'A. Name'), /'/);
    });
});

// ── THE CARD, DRIVEN: what leaving would lose, a failed Save's words, and a stale receipt ────────────
// `rosterUploadWork` is what operations-app.js reports for the card (unsaved-work.js), asked before sign-out, the
// logo, the drawer and an unload,
// so it is tested through the real card — a read in flight, a review drawn, a Save that fails — with a fake
// DOM just large enough for the review to draw. Firestore is this file's mock (`_getDocsImpl`, `_commitBehavior`).
describe('the Weekly Roster card: rosterUploadWork, a failed Save (B6), and a stale receipt (B7)', () => {
    /** A stand-in element, rich enough for `renderReviewTable`. */
    function el() {
        /** @type {Record<string, Function[]>} */ const on = {};
        const classes = new Set();
        const node = /** @type {any} */ ({
            value: '', disabled: false, hidden: false, textContent: '', inert: false, files: /** @type {any[]} */ ([]),
            style: {}, dataset: {}, innerHTML: '', tabIndex: 0, children: /** @type {any[]} */ ([]), parentNode: null,
            get className() { return [...classes].join(' '); },
            set className(v) { classes.clear(); String(v).split(/\s+/).filter(Boolean).forEach(c => classes.add(c)); },
            classList: { add: (/** @type {string[]} */ ...c) => c.forEach(x => classes.add(x)),
                remove: (/** @type {string[]} */ ...c) => c.forEach(x => classes.delete(x)),
                contains: (/** @type {string} */ c) => classes.has(c),
                toggle: (/** @type {string} */ c, /** @type {boolean|undefined} */ f) => { const want = f ?? !classes.has(c); if (want) classes.add(c); else classes.delete(c); return want; } },
            addEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => { (on[t] ??= []).push(fn); },
            removeEventListener: () => {},
            querySelector: () => null, querySelectorAll: () => [], append: () => {},
            appendChild: (/** @type {any} */ c) => { node.children.push(c); c.parentNode = node; return c; },
            insertAdjacentHTML: (/** @type {string} */ _w, /** @type {string} */ h) => { node.innerHTML += h; },
            cloneNode: () => { const c = el(); c.innerHTML = node.innerHTML; c.children = [...node.children]; return c; },
            replaceChild: (/** @type {any} */ n) => { n.parentNode = node; },
            replaceChildren: () => {}, setAttribute: () => {}, removeAttribute: () => {}, focus: () => {},
            dispatchEvent: (/** @type {{ type: string }} */ ev) => { for (const fn of on[ev.type] ?? []) fn(ev); return true; },
            fire: async (/** @type {string} */ t) => { for (const fn of on[t] ?? []) await fn({ type: t }); },
            click: () => node.fire('click'),
        });
        return node;
    }
    const IDS = ['rosterUploadCard', 'rosterType', 'rosterWeekEnding', 'rosterFileInput', 'rosterFileName',
        'rosterParseBtn', 'rosterParseFeedback', 'rosterReviewSection', 'rosterOutcome', 'rosterReviewLabel',
        'rosterChangeList', 'rosterApplyBtn', 'rosterCancelBtn', 'rosterApplyFeedback'];
    /** One ticked change: the worker's Tuesday read as a rest day. */
    const PARSE = () => ({ weekEnding: WEEK16[6], dates: WEEK16, geometry: { status: 'complete' },
        parsed: [{ memberName: worker16.name, shifts: { ...asBase16(), [TUE16]: 'RD' } }] });
    /** @type {Record<string, any>} */ let els;
    /** @type {Record<string, any>} */ const saved = {};
    /** @type {(r: any) => void} */ let release = () => {};
    let card = /** @type {any} */ (null);

    beforeEach(async () => {
        els = Object.fromEntries(IDS.map(id => [id, el()]));
        els.rosterChangeList.parentNode = el();
        els.rosterType.value = 'main';
        els.rosterWeekEnding.value = WEEK16[6];
        _batchOps.length = 0; _commitBehavior = () => {}; _getDocsImpl = async () => ({ docs: [] });
        for (const k of ['document', 'FileReader', 'fetch', 'CSS']) saved[k] = /** @type {any} */ (globalThis)[k];
        Object.assign(globalThis, {
            document: { getElementById: (/** @type {string} */ id) => els[id] ?? null, visibilityState: 'visible',
                addEventListener: () => {}, removeEventListener: () => {}, createElement: () => el(), body: el() },
            FileReader: class { /** @type {any} */ result = null; onload = () => {}; onerror = () => {};
                readAsDataURL() { this.result = 'data:application/pdf;base64,AAAA'; queueMicrotask(() => this.onload()); } },
            // Held until the test releases it, so "a read in flight" is a state the test can look at.
            fetch: () => new Promise(r => { release = r; }),
            CSS: { escape: String },
        });
        card = await import('../operations-roster-upload.js');
        card.initRosterUpload({ currentUser: 'A. Test', parseUrl: 'https://example.invalid/parse', getIdToken: async () => 't' });
        els.rosterFileInput.files = [{ name: 'roster.pdf', size: 1000 }];
        await els.rosterFileInput.fire('change');
    });
    afterEach(() => { for (const [k, v] of Object.entries(saved)) /** @type {any} */ (globalThis)[k] = v; _commitBehavior = () => {}; });

    /** Press Read roster, let the server answer with `body`, and wait for the review. */
    async function read(body = PARSE(), ok = true) {
        const pressed = els.rosterParseBtn.click();
        for (let i = 0; i < 20 && release.length === 0; i++) await new Promise(r => setTimeout(r, 0));
        await new Promise(r => setTimeout(r, 0));
        const during = card.rosterUploadWork();
        release({ ok, status: ok ? 200 : 503, json: async () => (ok ? body : { error: 'The roster reader is busy. Try again.' }) });
        await pressed;
        return during;
    }

    // The state, not a yes/no (unsaved-work.js): a review on screen is work not yet sent, never "saving" — the
    // first question worded by state would have told the admin an unsent review was saving (operations-2 audit).
    test('saving while the PDF is read; nothing when the read fails; editing while a review holds a change; nothing once cancelled', async () => {
        assert.equal(card.rosterUploadWork(), null, 'nothing begun');
        assert.equal(await read(PARSE(), false), 'saving', 'a read in flight is work leaving would lose');
        assert.equal(card.rosterUploadWork(), null, 'a failed read left nothing');
        assert.equal(await read(), 'saving');
        assert.ok(els.rosterReviewSection.classList.contains('visible'), 'premise: the review is drawn');
        assert.equal(card.rosterUploadWork(), 'editing', 'a drawn review with a ticked change, unsaved and unsent');
        await els.rosterCancelBtn.click();
        assert.equal(card.rosterUploadWork(), null, 'cancelled: nothing left to lose');
    });

    test('a later read that fails hides the earlier review, and leaves nothing to lose', async () => {
        await read();
        assert.equal(card.rosterUploadWork(), 'editing', 'premise');
        await read(PARSE(), false);
        assert.ok(!els.rosterReviewSection.classList.contains('visible'));
        assert.equal(card.rosterUploadWork(), null, 'the hidden review’s states were still counted as work');
    });

    test('saving while a Save is sending, and nothing once it has landed', async () => {
        await read();
        let during = null;
        _commitBehavior = () => { during = card.rosterUploadWork(); };
        await els.rosterApplyBtn.click();
        assert.equal(during, 'saving', 'a Save in flight');
        assert.match(els.rosterApplyFeedback.textContent, /^Done — 1 change applied/);
        assert.equal(card.rosterUploadWork(), null);
    });

    test('a Save that fails with Firestore’s own words shows the plain sentence, and the button gets its count back', async () => {
        await read();
        assert.equal(els.rosterApplyBtn.textContent, 'Save 1 change', 'premise');
        _commitBehavior = () => { throw Object.assign(new Error('Transaction too big. Decrease transaction size.'), { code: 'invalid-argument' }); };
        await els.rosterApplyBtn.click();
        assert.equal(els.rosterApplyFeedback.textContent,
            'Couldn’t save — something unexpected went wrong. Read the roster again to see what was saved, then try again.');
        assert.doesNotMatch(els.rosterApplyFeedback.textContent, /Transaction too big/);
        assert.equal(els.rosterApplyBtn.textContent, 'Save 1 change', 'the count was lost until another press');
        assert.equal(els.rosterApplyBtn.disabled, false);
    });

    test('the one error this import words itself — saves not yet sent — keeps its words', async () => {
        const { UNSENT_SAVES_DETAIL } = await import('../roster-import-save.js');
        await read();
        _commitBehavior = () => { throw Object.assign(new Error(UNSENT_SAVES_DETAIL), { code: 'unavailable', unsent: true }); };
        await els.rosterApplyBtn.click();
        assert.equal(els.rosterApplyFeedback.textContent, `Couldn’t save — ${UNSENT_SAVES_DETAIL}`);
    });

    test('B7: Read roster clears the last Save’s receipt, so a failed read is not shown beside "Done"', async () => {
        await read();
        await els.rosterApplyBtn.click();
        assert.match(els.rosterApplyFeedback.textContent, /^Done/, 'premise');
        els.rosterFileInput.files = [{ name: 'roster.pdf', size: 1000 }];
        await els.rosterFileInput.fire('change');
        await read(PARSE(), false);
        assert.match(els.rosterParseFeedback.textContent, /^Couldn’t read the roster/);
        assert.equal(els.rosterApplyFeedback.textContent, '', 'the old receipt outlived a failed read');
    });
});
