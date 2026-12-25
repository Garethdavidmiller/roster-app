// @ts-check
// @lane unit
/**
 * al-leave-save.test.mjs — the Annual Leave sheet's Save, its upload log and its Undo (al-leave-save.js;
 * al-leave-save.js's header), run against a fake Firestore.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/al-leave-save.test.mjs   (part of `npm run test:unit`)
 *
 * ── THE CHECK IS THE REAL ONE ───────────────────────────────────────────────────────────────────
 *
 * Only Firebase is faked. The commit is the real `commitChecked` (admin-override-store.js), the plan the
 * real `planPerson` over the real comparison, so these tests run the production path from a sheet day
 * to the document that lands: what is written, what is refused and what an Undo takes back.
 *
 * THE FAKE TRANSACTION BEHAVES LIKE FIRESTORE'S where the Save depends on it, modelled as the store's own
 * test models it (admin-override-store.test.mjs): every document has a version, a transaction whose reads
 * went stale before it committed runs its function AGAIN, and a commit can land with its answer lost, when
 * the function also runs again and meets its own write. A fake that ran once could test the comparison,
 * never the race the comparison exists for.
 *
 * Every person is INVENTED, on a real roster pattern; every date is found from that pattern.
 */
import { test, describe, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getBaseShift, isBankHoliday } from '../roster-data.js';
import { parseISODate, isSunday } from '../date-format.js';
import { comparePerson } from '../al-leave-compare.js';
import { planPerson, dayKey } from '../al-leave-plan.js';
import { logFields, logLists } from '../al-leave-log.js';
import { oldestSaveableYear } from '../al-leave-plan.js';
import { manualOverrideId } from '../override-id.js';
import { buildOverrideWrite } from '../override-utils.js';
import { SIGNED_OUT_CODE, UNCONFIRMED_CODE } from '../claim-retry.js';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

// ── THE FAKE SERVER ─────────────────────────────────────────────────────────────────────────────
/** @type {Map<string, any>} "collection/id" → data */ const server = new Map();
/** @type {Map<string, number>} */ const versions = new Map();
const SERVER_TS = Object.freeze({ __serverTimestamp: true });
let clock = 1_800_000_000_000;
/** A field the server stamps arrives as a Timestamp-like with the server's clock. @param {Record<string, any>} data */
function land(data) {
    const ms = ++clock;
    return Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v === SERVER_TS ? { toMillis: () => ms } : v]));
}
/** A write that lands: a committed one, or a colleague's. Null deletes. @param {string} key @param {any} data */
function serverWrite(key, data) {
    if (data === null) server.delete(key); else server.set(key, data);
    versions.set(key, (versions.get(key) ?? 0) + 1);
}
let txRuns = 0;
/** Each committed transaction's operations, as "set overrides/<id>". @type {string[][]} */ let commits = [];
/** Runs ONCE, after a transaction has read and before it commits. @type {(() => void)|null} */ let betweenReadAndCommit = null;
/** Commits that land with their answer lost. */ let landsUnanswered = 0;
/** @type {any} */ let txFails = null;
/** @type {any} */ let writeFails = null;
let cached = false;
/** A transaction that READ a document of `col` fails with `code` before it commits — after `skip` such
 *  transactions have gone through, for `times` of them. @type {{ col: string, code: string, skip?: number, times: number }|null} */
let txFailOn = null;
/** Batch commits that fail with this code, the batch then spent as Firestore spends one. @type {{ code: string, times: number }|null} */
let batchFails = null;
/** @type {any[]} */ let reads = [];
/** Every update a transaction was handed, payload and all, whether or not it then committed — RECORDED, so a
 *  test can see a field the fake server's missing rules would let through. @type {Array<{ key: string, data: any }>} */
let txUpdates = [];
/** Every document a write batch was handed through `set()`. There must be none, in any test here (`afterEach`): a
 *  batch checks nothing, so it may only delete old records. @type {string[]} */
let batchSets = [];
/** How each write told the slow-save line about itself. @type {any[]} */ let notices = [];
let autoIds = 0;
/** The clean-ups' clock (firebase-client.js → trustedNow). @type {number|null} */
let serverNow = Date.now();

/** @param {Function} fn */
async function runTx(fn) {
    if (txFails) throw txFails;
    for (let attempt = 0; attempt < 5; attempt++) {
        txRuns++;
        /** @type {Map<string, number>} */ const readAt = new Map();
        /** @type {Array<[string, string, any]>} */ const ops = [];
        const result = await fn({
            get: async (/** @type {any} */ ref) => {
                readAt.set(ref.key, versions.get(ref.key) ?? 0);
                const data = server.get(ref.key);
                return { exists: () => server.has(ref.key), data: () => (data ? { ...data } : undefined) };
            },
            set: (/** @type {any} */ ref, /** @type {any} */ data) => { ops.push(['set', ref.key, data]); },
            update: (/** @type {any} */ ref, /** @type {any} */ data) => { txUpdates.push({ key: ref.key, data: { ...data } }); ops.push(['update', ref.key, data]); },
            delete: (/** @type {any} */ ref) => { ops.push(['delete', ref.key, null]); },
        });   // a refusal thrown inside rejects the whole transaction, as the real one does
        if (txFailOn && txFailOn.times > 0 && [...readAt.keys()].some(k => k.startsWith(`${txFailOn.col}/`))) {
            if ((txFailOn.skip ?? 0) > 0) txFailOn.skip = /** @type {number} */ (txFailOn.skip) - 1;
            else { txFailOn.times--; throw Object.assign(new Error('never reached the server'), { code: txFailOn.code }); }
        }
        const between = betweenReadAndCommit; betweenReadAndCommit = null; between?.();
        if ([...readAt].some(([k, v]) => (versions.get(k) ?? 0) !== v)) continue;   // stale: run it again
        for (const [kind, k, data] of ops) {
            if (kind === 'update') {
                if (!server.has(k)) throw Object.assign(new Error('no document to update'), { code: 'not-found' });
                serverWrite(k, { ...server.get(k), ...land(data) });
            } else serverWrite(k, kind === 'set' ? land(data) : null);
        }
        if (ops.length) commits.push(ops.map(([kind, k]) => `${kind} ${k}`));
        if (landsUnanswered > 0) { landsUnanswered--; continue; }   // landed, answer lost: run it again
        return result;
    }
    throw Object.assign(new Error('transaction contention'), { code: 'aborted' });
}

mock.module('../firebase-client.js', {
    namedExports: {
        db: {},
        COLLECTIONS: { overrides: 'overrides', alUploads: 'alUploads', alAllowances: 'alAllowances', leaveMoves: 'leaveMoves' },
        collection: (/** @type {any} */ _db, /** @type {string} */ col) => ({ col }),
        where: (/** @type {string} */ f, /** @type {string} */ op, /** @type {any} */ v) => ({ f, op, v }),
        orderBy: () => ({}),
        limit: () => ({}),
        query: (/** @type {any} */ c, /** @type {any[]} */ ...wheres) => ({ col: c.col, wheres }),
        doc: (/** @type {any} */ a, /** @type {string} */ col, /** @type {string} */ id) => {
            if (a?.col && col === undefined) { const auto = `auto${++autoIds}`; return { id: auto, key: `${a.col}/${auto}` }; }
            return { id, key: `${col}/${id}` };
        },
        getDocs: async (/** @type {any} */ q) => {
            reads.push(q);
            const rows = [...server].filter(([k]) => k.startsWith(`${q.col}/`))
                .map(([k, d]) => ({ id: k.slice(q.col.length + 1), data: d }))
                .filter(r => (q.wheres ?? []).every((/** @type {any} */ w) => (w.op === '==' ? r.data[w.f] === w.v : w.op === '<' ? r.data[w.f] < w.v : w.op === '>=' ? r.data[w.f] >= w.v
                    : w.op === 'in' ? w.v.includes(r.data[w.f]) : false)));
            return { metadata: { fromCache: cached },
                forEach: (/** @type {any} */ fn) => rows.forEach(r => fn({ id: r.id, metadata: { hasPendingWrites: false }, data: () => ({ ...r.data }) })) };
        },
        getDoc: async () => ({ exists: () => false, data: () => undefined, metadata: { fromCache: false } }),
        runTransaction: async (/** @type {any} */ _db, /** @type {Function} */ fn) => runTx(fn),
        writeBatch: () => {
            /** @type {string[]} */ const dels = [];
            let spent = false;
            return { set: (/** @type {any} */ ref) => { batchSets.push(ref.key); },
                delete: (/** @type {any} */ ref) => { dels.push(ref.key); },
                commit: async () => {
                    // As Firestore's: a batch commits once, and a commit that FAILED has spent it too.
                    if (spent) throw new Error('A write batch can no longer be used after commit() has been called.');
                    spent = true;
                    if (batchFails && batchFails.times > 0) { batchFails.times--; throw Object.assign(new Error('refused'), { code: batchFails.code }); }
                    for (const k of dels) serverWrite(k, null); if (dels.length) commits.push(dels.map(k => `delete ${k}`));
                } };
        },
        serverTimestamp: () => SERVER_TS,
        // As the real one (claim-retry.js): a stale-claim refusal is retried once, by calling `fn` again.
        writeWithClaimRetry: async (/** @type {() => Promise<any>} */ fn) => {
            if (writeFails) throw writeFails;
            try { return await fn(); } catch (err) { if (/** @type {any} */ (err)?.code !== 'permission-denied') throw err; return fn(); }
        },
        whenOwnWritesSentFor: async () => true,
        trustedNow: async () => serverNow,
    },
});
mock.module('../session.js', { namedExports: { sessionReady: Promise.resolve(true) } });
mock.module('../slow-save.js', { namedExports: { withSlowSaveNotice: (/** @type {Promise<any>} */ p, /** @type {any} */ opts) => { notices.push(opts); return p; } } });

const { saveLeavePlans, readMemberRecords, readUploadLogs, writeUploadLog, newUploadLogId, pruneUploadLogs, undoUpload,
    CACHED_READ, LOG_UNREAD } = await import('../al-leave-save.js');
const { planMove, saveMove, undoMove, readMoveRecords } = await import('../al-line-move-save.js');

// ── INVENTED PEOPLE, REAL PATTERNS ──────────────────────────────────────────────────────────────
const YEAR = 2026;
const ADMIN = 'A. Clerkson';
/** The id the Save under test marks its records with, where a test does not mint its own as the card does. */
const SAVE_ID = 'SaveUnderTest0000001';
/** @type {any} */ const CEA = { name: 'C. Specimen', role: 'CEA', rosterType: 'main', currentWeek: 1 };
/** @type {any} */ const CES = { name: 'D. Placeholder', role: 'CES', rosterType: 'ces', currentWeek: 1 };
const DAY = 86_400_000;
/** @param {string} d @param {number} n */
const plus = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
/** @param {any} m @param {string} d */
const pat = (m, d) => getBaseShift(m, parseISODate(d));
const timed = (/** @type {string} */ s) => /^\d\d:\d\d-\d\d:\d\d$/.test(s);
const resting = (/** @type {string} */ s) => s === 'RD' || s === 'OFF';
const ordinary = (/** @type {string} */ d) => !isSunday(d) && !/-12-2[56]$/.test(d) && !isBankHoliday(parseISODate(d));
/** @param {any} m @param {string} from @param {(s: string) => boolean} want @param {string[]} [not] */
function find(m, from, want, not = []) {
    for (let d = from, i = 0; i < 400; d = plus(d, 1), i++) if (ordinary(d) && !not.includes(d) && want(pat(m, d))) return d;
    throw new Error(`no such day for ${m.name} from ${from}`);
}
const WORK = find(CEA, '2026-03-02', timed);
const WORK2 = find(CEA, plus(WORK, 1), timed);
const REST = find(CEA, '2026-03-02', resting);
const NEXT_JAN = find(CEA, '2027-01-04', timed);
const CES_WORK = find(CES, '2026-05-04', timed);

/** @param {any} m @param {string} date */
const leave = (m, date) => ({ name: m.name, date, kind: 'leave', foundIn: 'grid', countedBySheet: true });
/** @param {any} m */
function sheetPerson(m) {
    const printed = { carriedForward: 0, allowance: 32, used: 0, columnE: 0, remaining: 32 };
    return { name: m.name, grade: m.role, sheetRows: [{ row: 10, spelt: 'Specimen . X', grade: m.role, used: true, printed }],
        columnE: { datedDays: 0, joinerReduction: 0, lump: 0, unexplained: 0 }, corrected: { remaining: 32, because: [] } };
}
/** A record on the server, as a manager saved it. @param {any} m @param {string} date @param {string} id @param {Record<string, any>} [f] */
function seed(m, date, id, f = {}) {
    const ms = ++clock;
    serverWrite(`overrides/${id}`, { memberName: m.name, date, type: 'annual_leave', value: 'AL', note: '', source: 'manual',
        changedBy: 'E. Manager', createdAt: { toMillis: () => ms }, ...f });
}
/** A member compared with their sheet days over `records`, as the card compares them.
 *  @param {any} m @param {string[]} dates @param {any[]} records */
const compareWith = (m, dates, records) => comparePerson({ person: sheetPerson(m), days: dates.map(d => leave(m, d)), member: m,
    records, year: YEAR, todayStr: '2026-11-14', firstDate: '2026-01-01', lastDate: '2027-01-31' });
/** The same admin re-saving a day in Admin — in another tab, say — as Admin's leave card writes it:
 *  the record as it stands, by the same name, a fresh stamp and no mark (override-utils.js → the builder).
 *  @param {any} m @param {string} date */
function resaveInAdmin(m, date) {
    const key = `overrides/${manualOverrideId(m.name, date)}`;
    const { uploadId: _mark, createdAt: _was, ...fields } = server.get(key);
    serverWrite(key, land(buildOverrideWrite(/** @type {any} */ ({ ...fields, changedBy: ADMIN }), SERVER_TS)));
}
/** Read a member as the card does, compare them with their sheet days, and plan them. `clerksLastSaved`
 *  is when the clerks saved the copy: none, as before removal, removes nothing.
 *  @param {any} m @param {string[]} dates @param {{ confirmed?: boolean, answers?: Map<string, string>, clerksLastSaved?: string|null }} [o] */
async function planFor(m, dates, { confirmed = true, answers = new Map(), clerksLastSaved = null } = {}) {
    const records = (await readMemberRecords([m.name])).get(m.name) ?? [];
    const person = comparePerson({ person: sheetPerson(m), days: dates.map(d => leave(m, d)), member: m, records, year: YEAR,
        todayStr: '2026-11-14', firstDate: '2026-01-01', lastDate: '2027-01-31', clerksLastSaved });
    const leaveYears = new Map(dates.map(d => [d, YEAR]));
    return planPerson({ person, records, answers, confirmed, leaveYears, changedBy: ADMIN });
}
/** @param {any} m @param {string} date */
const atFixed = (m, date) => server.get(`overrides/${manualOverrideId(m.name, date)}`);
/** A clerks' copy saved after every stamp the fake server's clock gives, so a seeded shift or absence is one the
 *  sheet could know of, and is asked about (al-leave-compare.js → `newerRecord`). */
const LATER_COPY = '2031-01-01T00:00:00Z';
/** @param {any} m @param {string} date @param {string} type @param {string} value */
const colleague = (m, date, type = 'shift', value = '06:00-14:00') => () =>
    seed(m, date, manualOverrideId(m.name, date), { type, value, changedBy: 'E. Manager' });

beforeEach(() => {
    server.clear(); versions.clear(); commits = []; reads = []; batchSets = []; txUpdates = []; notices = [];
    txRuns = 0; betweenReadAndCommit = null; landsUnanswered = 0; txFails = null; writeFails = null; cached = false;
    txFailOn = null; batchFails = null; serverNow = Date.now();
});

// Asked after EVERY test, whatever it was about.
afterEach(() => {
    assert.deepEqual(batchSets, [], 'a write batch checks nothing: every record goes in a transaction');
    // `held: true` tells the reader the change is on this device and will send by itself. A transaction is not and will not.
    for (const n of notices) assert.deepEqual(n, { batched: true, held: false });
});

test('the premises: the found days are what their names say', () => {
    assert.ok(timed(pat(CEA, WORK)) && timed(pat(CEA, WORK2)) && timed(pat(CEA, NEXT_JAN)) && timed(pat(CES, CES_WORK)));
    assert.ok(resting(pat(CEA, REST)));
    assert.ok(NEXT_JAN.startsWith('2027-01-'));
});

describe('the Save', () => {
    test('a confirmed person’s days go in ONE checked transaction, as the Admin leave card writes them; nobody unconfirmed is touched', async () => {
        const a = await planFor(CEA, [WORK, REST, NEXT_JAN], { answers: new Map([[REST, 'swapped']]) });
        const c = await planFor(CES, [CES_WORK], { confirmed: false });
        const out = await saveLeavePlans([a, c], { uploadId: SAVE_ID });
        assert.equal(out.stopped, null);
        assert.equal(out.partial, false);
        assert.deepEqual([...out.refused], []);
        assert.deepEqual([...out.saved], [[CEA.name, [WORK, REST, NEXT_JAN].sort()]]);
        assert.equal(commits.length, 1, 'one transaction for the person’s whole part');
        const w = atFixed(CEA, WORK);
        assert.deepEqual(Object.keys(w).sort(), ['changedBy', 'createdAt', 'date', 'memberName', 'note', 'source', 'type', 'uploadId', 'value']);
        assert.deepEqual({ ...w, createdAt: undefined }, { memberName: CEA.name, date: WORK, type: 'annual_leave', value: 'AL', note: '',
            source: 'manual', changedBy: ADMIN, createdAt: undefined, uploadId: SAVE_ID });
        for (const d of [REST, NEXT_JAN]) assert.equal(atFixed(CEA, d).uploadId, SAVE_ID, 'every record of the Save carries its id');
        assert.ok(w.createdAt.toMillis() > 0, 'stamped by the server');
        assert.equal(atFixed(CEA, REST).replacedType, 'shift', 'a rest day answered "swapped" costs a day');
        assert.equal(atFixed(CEA, NEXT_JAN).leaveYear, YEAR, 'a next-January day comes out of the sheet’s year');
        assert.equal(atFixed(CES, CES_WORK), undefined, 'an unconfirmed person is not written');
    });

    test('a colleague’s save of the same day after the check is refused by name, nothing of that person is written, and the next person still saves', async () => {
        const a = await planFor(CEA, [WORK, WORK2]);
        const c = await planFor(CES, [CES_WORK]);
        colleague(CEA, WORK)();
        const out = await saveLeavePlans([a, c], { uploadId: SAVE_ID });
        assert.deepEqual([...out.refused], [[CEA.name, [WORK]]]);
        assert.equal(atFixed(CEA, WORK).type, 'shift', 'the colleague’s record stands');
        assert.equal(atFixed(CEA, WORK2), undefined, 'the refused part wrote nothing at all');
        assert.deepEqual([...out.saved], [[CES.name, [CES_WORK]]]);
        assert.equal(atFixed(CES, CES_WORK)?.type, 'annual_leave');
        assert.equal(out.stopped, null);
    });

    test('a change landing between the transaction’s read and its commit is met by the re-run, and refused', async () => {
        const a = await planFor(CEA, [WORK]);
        betweenReadAndCommit = colleague(CEA, WORK);
        const out = await saveLeavePlans([a], { uploadId: SAVE_ID });
        assert.deepEqual([...out.refused], [[CEA.name, [WORK]]]);
        assert.equal(txRuns, 2, 'the stale attempt ran again');
        assert.equal(atFixed(CEA, WORK).type, 'shift');
    });

    test('a commit that landed with its answer lost is recognised on the re-run as its own: not refused, not written twice', async () => {
        const a = await planFor(CEA, [WORK, WORK2]);
        landsUnanswered = 1;
        const out = await saveLeavePlans([a], { uploadId: SAVE_ID });
        assert.deepEqual([...out.refused], []);
        assert.deepEqual([...out.saved], [[CEA.name, [WORK, WORK2]]]);
        assert.equal(commits.length, 1, 'the re-run found the Save already there and wrote nothing');
    });

    test('a record exactly like the Save’s, there on its FIRST attempt, is the admin’s own booking by hand since the check — refused (review, 15 Nov 2026)', async () => {
        // ONE day: the person the sheet had one day missing for, booked in Admin after the check. With a
        // second day still unwritten the part could never read as already saved, so it would test nothing.
        const a = await planFor(CEA, [WORK]);
        assert.equal(atFixed(CEA, WORK), undefined, 'the premise: the check read nothing there');
        // Booked in Admin after the check, as the leave card writes it: the Save's own record, field for field.
        seed(CEA, WORK, manualOverrideId(CEA.name, WORK), { changedBy: ADMIN, replacedType: null, leaveYear: null });
        const out = await saveLeavePlans([a], { uploadId: SAVE_ID });
        assert.deepEqual([...out.refused], [[CEA.name, [WORK]]], 'not taken for the Save’s own, which nothing has sent yet');
        assert.equal(out.saved.has(CEA.name), false);
        assert.equal(commits.length, 0, 'and nothing of that person was written');
    });

    test('…and one met on a RE-RUN is refused too: without the Save’s id it is not the Save’s write, landed (reviews, 15 Nov 2026)', async () => {
        const a = await planFor(CEA, [WORK]);
        // Booked by hand between the first attempt's read and its commit, so the attempt runs again and meets it.
        betweenReadAndCommit = () => seed(CEA, WORK, manualOverrideId(CEA.name, WORK), { changedBy: ADMIN, replacedType: null, leaveYear: null });
        const out = await saveLeavePlans([a], { uploadId: SAVE_ID });
        assert.equal(txRuns, 2, 'the premise: the stale attempt ran again');
        assert.deepEqual([...out.refused], [[CEA.name, [WORK]]], 'not called a write of the Save’s that landed');
        assert.equal(out.saved.has(CEA.name), false);
        assert.equal(atFixed(CEA, WORK).uploadId, undefined, 'the admin’s booking stands');
        assert.equal(commits.length, 0);
    });

    test('a Save given no id to mark its records with sends nothing, and says it never started', async () => {
        const a = await planFor(CEA, [WORK]);
        for (const opts of [undefined, {}, { uploadId: '' }]) {
            const out = await saveLeavePlans([a], /** @type {any} */ (opts));
            assert.equal(out.stopped, 'not-started');
            assert.equal(out.partial, false);
        }
        assert.equal(txRuns, 0);
        assert.equal(atFixed(CEA, WORK), undefined);
    });

    test('a stored day answered "swapped" is rewritten with the swap recorded, and the copy it replaces must still be there', async () => {
        seed(CEA, REST, 'r-booked');
        const a = await planFor(CEA, [REST], { answers: new Map([[REST, 'swapped']]) });
        assert.equal(a.writes[0]?.kind, 'swap');
        const out = await saveLeavePlans([a], { uploadId: SAVE_ID });
        assert.deepEqual([...out.saved], [[CEA.name, [REST]]]);
        assert.equal(server.has('overrides/r-booked'), false, 'the copy it replaces went in the same commit');
        assert.equal(atFixed(CEA, REST).replacedType, 'shift');

        server.clear();
        seed(CEA, REST, 'r-booked');
        const again = await planFor(CEA, [REST], { answers: new Map([[REST, 'swapped']]) });
        serverWrite('overrides/r-booked', null);   // a colleague deleted the leave after the check
        const refused = await saveLeavePlans([again], { uploadId: SAVE_ID });
        assert.deepEqual([...refused.refused], [[CEA.name, [REST]]], 'leave cancelled since is not written back');
        assert.equal(atFixed(CEA, REST), undefined);
    });

    test('a device that knows it is offline writes nothing and tries nothing', async (t) => {
        const a = await planFor(CEA, [WORK]);
        const was = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
        Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true, writable: true });
        t.after(() => { if (was) Object.defineProperty(globalThis, 'navigator', was); else delete (/** @type {any} */ (globalThis)).navigator; });
        const out = await saveLeavePlans([a], { uploadId: SAVE_ID });
        assert.equal(out.stopped, 'offline');
        assert.equal(out.partial, false);
        assert.equal(txRuns, 0);
        assert.equal(atFixed(CEA, WORK), undefined);
    });

    test('a part that never reached the server stops the whole Save, and says whether it may have landed', async () => {
        const a = await planFor(CEA, [WORK]);
        const c = await planFor(CES, [CES_WORK]);
        txFails = Object.assign(new Error('offline'), { code: 'unavailable' });
        const lost = await saveLeavePlans([a, c], { uploadId: SAVE_ID });
        assert.equal(lost.stopped, 'offline');
        assert.equal(lost.code, 'unavailable');
        assert.equal(lost.partial, true, 'the last attempt may have committed, its answer lost');
        assert.deepEqual([...lost.saved], []);
        txFails = Object.assign(new Error('queued saves'), { code: 'unavailable', unsent: true });
        const unsent = await saveLeavePlans([a, c], { uploadId: SAVE_ID });
        assert.equal(unsent.partial, false, 'a transaction that waited for this device’s own saves never started');
        // Any other code short of the server's own refusal (a test of its own, below) may hide a commit too.
        for (const code of ['internal', 'unknown', 'cancelled', 'aborted', undefined]) {
            txFails = Object.assign(new Error('no answer'), { code });
            const out = await saveLeavePlans([a, c], { uploadId: SAVE_ID });
            assert.deepEqual([out.stopped, out.partial, [...out.unconfirmed]], ['failed', true, [[CEA.name, [WORK]]]], String(code));
        }
    });

    test('an account gone mid-write stops everybody, unconfirmed — it may still send once they sign back in', async () => {
        const a = await planFor(CEA, [WORK]);
        writeFails = Object.assign(new Error('signed out'), { code: SIGNED_OUT_CODE });
        const out = await saveLeavePlans([a], { uploadId: SAVE_ID });
        assert.equal(out.stopped, 'unconfirmed');
        assert.equal(out.partial, true);
        // The part it stopped on is named as in doubt, so the log asks for evidence before claiming its removals
        // (al-leave-log.js → `landedWrites`, review 1 Dec 2026).
        assert.deepEqual([...out.unconfirmed], [[CEA.name, [WORK]]]);
        assert.deepEqual([...out.attempted], [[CEA.name, [WORK]]]);
    });

    test('an earlier write still unconfirmed refuses this one BEFORE it starts — unconfirmed, and nothing of it landed', async () => {
        // claim-retry.js's gate: the part was never sent, so the read after the Save has nothing of it to find.
        // Called partial, the card would send the admin to look for days the Save never wrote.
        const a = await planFor(CEA, [WORK]);
        writeFails = Object.assign(new Error('an earlier write is unconfirmed'), { code: UNCONFIRMED_CODE });
        const out = await saveLeavePlans([a], { uploadId: SAVE_ID });
        assert.equal(out.stopped, 'unconfirmed');
        assert.equal(out.code, UNCONFIRMED_CODE);
        assert.equal(out.partial, false);
        assert.equal(atFixed(CEA, WORK), undefined);
    });

    test('a part the server REFUSED outright stops the whole Save as failed: nothing of it landed, and nobody after is tried', async () => {
        // Neither a lost server nor a lost account: the rules said no, twice (the stale-claim retry is the second).
        const a = await planFor(CEA, [WORK]);
        const c = await planFor(CES, [CES_WORK]);
        txFailOn = { col: 'overrides', code: 'permission-denied', times: 2 };
        const out = await saveLeavePlans([a, c], { uploadId: SAVE_ID });
        assert.deepEqual([out.stopped, out.code, out.partial], ['failed', 'permission-denied', false]);
        assert.equal(txFailOn.times, 0, 'the premise: refused, and refused again on the retry');
        assert.deepEqual([...out.attempted], [[CEA.name, [WORK]]], 'the Save stopped at the first person');
        assert.deepEqual([[...out.saved], [...out.refused]], [[], []]);
        assert.equal(atFixed(CEA, WORK) ?? atFixed(CES, CES_WORK), undefined);
    });

    /** One person with 460 days, built by hand: no sheet year holds 451 days of one person's leave, and the parts are this module's. */
    function twoParts() {
        const dates = Array.from({ length: 460 }, (_, i) => plus('2030-01-01', i));
        const fieldsOf = (/** @type {string} */ date) => ({ memberName: CEA.name, date, type: 'annual_leave', value: 'AL', note: '',
            source: 'manual', changedBy: ADMIN, replacedType: null, leaveYear: null });
        /** @type {any} */ const big = { name: CEA.name, writes: dates.map(date => ({ kind: 'add', date, fixedId: manualOverrideId(CEA.name, date),
            shown: null, replaces: [], fields: fieldsOf(date) })) };
        return { dates, big };
    }

    test('a person in two parts: a refusal in the second keeps the first saved, and the next person still saves', async () => {
        const { dates, big } = twoParts();
        const c = await planFor(CES, [CES_WORK]);
        colleague(CEA, dates[455])();
        /** @type {Array<[number, number]>} */ const progress = [];
        const out = await saveLeavePlans([big, c], { uploadId: SAVE_ID, onProgress: (d, n) => progress.push([d, n]) });
        assert.deepEqual(out.saved.get(CEA.name), dates.slice(0, 450));
        assert.deepEqual(out.refused.get(CEA.name), [dates[455]]);
        assert.equal(atFixed(CEA, dates[451]), undefined, 'nothing of the refused part');
        assert.deepEqual(out.saved.get(CES.name), [CES_WORK]);
        assert.deepEqual(progress, [[450, 461], [451, 461]]);
    });

    test('a refusal in a person’s FIRST part stops that person: their later part, planned from the same check, is never sent', async () => {
        const { dates, big } = twoParts();
        colleague(CEA, dates[5])();
        const out = await saveLeavePlans([big], { uploadId: SAVE_ID });
        assert.deepEqual(out.refused.get(CEA.name), [dates[5]]);
        assert.equal(out.saved.has(CEA.name), false);
        assert.equal(atFixed(CEA, dates[455]), undefined, 'the second part was not sent');
        assert.equal(commits.length, 0);
    });
});

describe('reading', () => {
    test('each member is read once, by name; a read answered from the cache is no read', async () => {
        seed(CEA, WORK, 'x1');
        seed(CES, CES_WORK, 'x2');
        const got = await readMemberRecords([CEA.name, CES.name]);
        assert.deepEqual(reads.map(q => q.wheres), [[{ f: 'memberName', op: '==', v: CEA.name }], [{ f: 'memberName', op: '==', v: CES.name }]]);
        assert.deepEqual(got.get(CEA.name)?.map(r => r.id), ['x1']);
        cached = true;
        await assert.rejects(readMemberRecords([CEA.name]), (/** @type {any} */ e) => e.code === CACHED_READ && !String(e.message).includes(CEA.name));
    });

    test('the upload logs are read for a year and the year before, ids included, and never from the cache', async () => {
        // Last year's sheet ran into this January, so its log protects this file's first days too.
        serverWrite('alUploads/L1', { year: 2026, added: [] });
        serverWrite('alUploads/L2', { year: 2025, added: [] });
        serverWrite('alUploads/L3', { year: 2024, added: [] });
        const logs = await readUploadLogs(2026);
        assert.deepEqual(logs.map(l => l.id).sort(), ['L1', 'L2']);
        cached = true;
        await assert.rejects(readUploadLogs(2026), (/** @type {any} */ e) => e.code === CACHED_READ);
    });
});

/** A leave file as the card holds it, for the log's fields. */
const FILE = { year: YEAR, digest: `sha256:${'a'.repeat(64)}`,
    source: { sha256: 'b'.repeat(64), clerksLastSaved: '2026-11-12T09:30:00Z', lastSavedByClerk: true } };

describe('the upload log', () => {
    test('written once, with the server’s clock; the same Save written again writes nothing', async () => {
        const fields = /** @type {any} */ (logFields({ file: FILE, inLine: [dayKey(CEA.name, WORK)], added: [dayKey(CEA.name, WORK)], savedBy: ADMIN, appVersion: '26.12' }));
        const id = newUploadLogId();
        assert.equal(await writeUploadLog(id, fields), 'written');
        assert.equal(await writeUploadLog(id, fields), 'already');
        assert.equal(commits.length, 1);
        assert.ok(server.get(`alUploads/${id}`).savedAt.toMillis() > 0);
    });

    test('a create whose answer was lost finds itself on the re-run — the rules would refuse it sent again, as an update', async () => {
        const fields = /** @type {any} */ (logFields({ file: FILE, inLine: [dayKey(CEA.name, WORK)], added: [], savedBy: ADMIN, appVersion: '26.12' }));
        landsUnanswered = 1;
        const id = newUploadLogId();
        assert.equal(await writeUploadLog(id, fields), 'already');
        assert.equal(commits.length, 1, 'one create, and the re-run read it back');
    });

    test('its fields are exactly the ones the rules accept — the writer pinned to the rule', async () => {
        const rules = readFileSync(new URL('./firestore.rules', REPO_ROOT_URL), 'utf8');
        const block = rules.slice(rules.indexOf('match /alUploads/'));
        const listed = /function logFields\(\)\s*\{\s*return\s*\[([^\]]+)\]/.exec(block)?.[1];
        assert.ok(listed, 'logFields() is still in the rules block');
        const allowed = [...listed.matchAll(/'([^']+)'/g)].map(m => m[1]);
        const id = newUploadLogId();
        await writeUploadLog(id, /** @type {any} */ (logFields({ file: FILE, inLine: ['x|2026-01-05'], added: [], savedBy: ADMIN, appVersion: '26.12',
            startedAt: new Date() })));
        // Exact: every field the rules accept is written on every log, `removed`, `fromAbsence`, `removedReplaced`,
        // `fromShift` and `allowances` as `[]` when there are none. (A field the rules accept a release ahead of the
        // Save — backend-first, CLAUDE.md → Workflows — is excepted here for that release only; `fromAbsence` was, in
        // v27.53, `removedReplaced` and `fromShift` in v27.56, `allowances` in v27.62, and `startedAt` in v27.76.) Empty now:
        // the pin is exact again.
        /** @type {string[]} */ const ACCEPTED_AHEAD = [];
        assert.deepEqual(Object.keys(server.get(`alUploads/${id}`)).sort(), allowed.filter(k => !ACCEPTED_AHEAD.includes(k)).sort());
    });

    test('logs from before the year kept are deleted, and a read from the cache deletes nothing', async () => {
        serverNow = Date.parse('2027-06-01T12:00:00Z');
        for (const [id, year] of [['a', 2024], ['b', 2025], ['c', 2026]]) serverWrite(`alUploads/${id}`, { year });
        cached = true;
        assert.equal(await pruneUploadLogs(), 0);
        assert.equal(server.size, 3);
        cached = false;
        assert.equal(await pruneUploadLogs(), 1);
        assert.deepEqual([...server.keys()].sort(), ['alUploads/b', 'alUploads/c']);
    });

    // The rule analytics-client.js states: a clean-up never deletes by this device's clock (audit, 24 Dec 2026).
    test('a device whose clock is years ahead deletes nothing early, and with no server time nothing goes at all', async (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2030-06-01T12:00:00Z') });
        for (const [id, year] of [['a', 2024], ['b', 2025], ['c', 2026]]) serverWrite(`alUploads/${id}`, { year });
        serverNow = null;
        assert.equal(await pruneUploadLogs(), 0);
        assert.equal(server.size, 3);
        serverNow = Date.parse('2027-06-01T12:00:00Z');
        assert.equal(await pruneUploadLogs(), 1);
        assert.deepEqual([...server.keys()].sort(), ['alUploads/b', 'alUploads/c']);
    });

    test('THE PRUNE THE CARD RUNS KEEPS EVERY LOG THE OLDEST SAVEABLE SHEET READS — the first Save of a new year deleted them (audit, 16 Dec 2026)', async () => {
        // On 10 January 2027 the 2026 sheet can still be saved, and its check reads the 2025 logs, which protect
        // its first January days. Pruned by the saveable year, it lost them.
        const today = '2027-01-10';
        serverNow = Date.parse(`${today}T12:00:00Z`);
        for (const [id, year] of [['y2023', 2023], ['y2024', 2024], ['y2025', 2025], ['y2026', 2026], ['y2027', 2027]]) {
            serverWrite(`alUploads/${id}`, { year });
        }
        assert.equal(await pruneUploadLogs(), 2);
        assert.deepEqual((await readUploadLogs(oldestSaveableYear(today))).map(l => l.id).sort(), ['y2025', 'y2026'],
            'everything the oldest saveable sheet’s check reads is still there');
        assert.deepEqual([...server.keys()].sort(), ['alUploads/y2025', 'alUploads/y2026', 'alUploads/y2027']);
    });

    test('a stale-claim refusal retried sends a FRESH batch: the one that was refused cannot commit again (review, 15 Nov 2026)', async () => {
        serverNow = Date.parse('2027-06-01T12:00:00Z');
        for (const [id, year] of [['a', 2023], ['b', 2024], ['c', 2026]]) serverWrite(`alUploads/${id}`, { year });
        batchFails = { code: 'permission-denied', times: 1 };
        assert.equal(await pruneUploadLogs(), 2);
        assert.deepEqual([...server.keys()], ['alUploads/c']);
        assert.equal(batchFails.times, 0, 'the premise: the first commit was refused');
    });
});

describe('Undo', () => {
    /** Save CEA's three days, then write the log from what landed, as the card does. */
    async function savedAndLogged() {
        const id = newUploadLogId();
        const a = await planFor(CEA, [WORK, WORK2, NEXT_JAN]);
        await saveLeavePlans([a], { uploadId: id });
        const added = [WORK, WORK2, NEXT_JAN].map(d => dayKey(CEA.name, d)).sort();
        await writeUploadLog(id, /** @type {any} */ (logFields({ file: FILE, inLine: added, added, savedBy: ADMIN, appVersion: '26.12' })));
        const [log] = await readUploadLogs(YEAR);
        return { log, added, id };
    }
    const recordsNow = () => readMemberRecords([CEA.name]);

    test('every day the Save added that is still its own is removed, and the log records it once', async () => {
        const { log, added, id } = await savedAndLogged();
        const res = await undoUpload(log, { recordsByName: await recordsNow(), undoneBy: 'F. Example' });
        assert.deepEqual(res.removed, added);
        assert.deepEqual(res.kept, []);
        assert.equal(res.logged, 'written');
        for (const d of [WORK, WORK2, NEXT_JAN]) assert.equal(atFixed(CEA, d), undefined);
        const after = server.get(`alUploads/${id}`);
        assert.deepEqual(after.undone, added);
        assert.equal(after.undoneBy, 'F. Example');
        assert.ok(after.undoneAt.toMillis() > after.savedAt.toMillis());
    });

    test('a day a colleague changed since is kept', async () => {
        const { log, added } = await savedAndLogged();
        colleague(CEA, WORK)();
        const res = await undoUpload(log, { recordsByName: await recordsNow(), undoneBy: ADMIN });
        assert.deepEqual(res.kept, [dayKey(CEA.name, WORK)]);
        assert.deepEqual(res.removed, added.filter(k => k !== dayKey(CEA.name, WORK)));
        assert.equal(atFixed(CEA, WORK).type, 'shift');
    });

    test('THE SAME ADMIN CHANGING A DAY BETWEEN THE SAVE AND ITS LOG: the Undo keeps that day and takes back the rest (external review, 15 Nov 2026)', async () => {
        // As the card runs it (operations-al-save.js): the id first, the Save, the read-back, the log from that read.
        const id = newUploadLogId();
        const dates = [WORK, WORK2, NEXT_JAN];
        const a = await planFor(CEA, dates);
        await saveLeavePlans([a], { uploadId: id });
        const read = await readMemberRecords([CEA.name]);
        resaveInAdmin(CEA, WORK2);   // after the read-back, before the log is written
        const lists = logLists({ after: [compareWith(CEA, dates, read.get(CEA.name) ?? [])], plans: [a], recordsByName: read,
            savedBy: ADMIN, uploadId: id });
        assert.deepEqual(lists.added, dates.map(d => dayKey(CEA.name, d)).sort(), 'the premise: read before the change, all three were the Save’s');
        await writeUploadLog(id, /** @type {any} */ (logFields({ file: FILE, ...lists, savedBy: ADMIN, appVersion: '26.15' })));
        const [log] = await readUploadLogs(YEAR);
        const changed = atFixed(CEA, WORK2);
        assert.ok(changed.changedBy === ADMIN && changed.createdAt.toMillis() < log.savedAt.toMillis(),
            'the premise: by the log’s author and stamped before it, which the date rule took for the Save’s own');
        const res = await undoUpload(log, { recordsByName: await recordsNow(), undoneBy: ADMIN });
        assert.deepEqual(res.kept, [dayKey(CEA.name, WORK2)]);
        assert.deepEqual(res.removed, [dayKey(CEA.name, WORK), dayKey(CEA.name, NEXT_JAN)].sort());
        assert.equal(atFixed(CEA, WORK2)?.type, 'annual_leave', 'the admin’s change stands');
        assert.deepEqual(server.get(`alUploads/${id}`).undone, res.removed, 'and the log says only what was taken back');
    });

    test('…and a change made before the read-back is never logged as the Save’s at all', async () => {
        const id = newUploadLogId();
        const dates = [WORK, WORK2];
        const a = await planFor(CEA, dates);
        await saveLeavePlans([a], { uploadId: id });
        resaveInAdmin(CEA, WORK2);   // between the Save's commit and the card's read
        const read = await readMemberRecords([CEA.name]);
        const lists = logLists({ after: [compareWith(CEA, dates, read.get(CEA.name) ?? [])], plans: [a], recordsByName: read,
            savedBy: ADMIN, uploadId: id });
        assert.deepEqual(lists.added, [dayKey(CEA.name, WORK)]);
        assert.deepEqual(lists.inLine, dates.map(d => dayKey(CEA.name, d)).sort(), 'still in line: the app holds it as leave');
    });

    test('a change landing just before the delete is refused and kept, and the rest of that person’s days still go', async () => {
        const { log, id } = await savedAndLogged();
        const records = await recordsNow();
        betweenReadAndCommit = colleague(CEA, WORK2);
        const res = await undoUpload(log, { recordsByName: records, undoneBy: ADMIN });
        assert.deepEqual(res.kept, [dayKey(CEA.name, WORK2)]);
        assert.deepEqual(res.removed, [dayKey(CEA.name, WORK), dayKey(CEA.name, NEXT_JAN)].sort());
        assert.equal(atFixed(CEA, WORK2).type, 'shift');
        assert.deepEqual(server.get(`alUploads/${id}`).undone, res.removed, 'the log lists only what was taken back');
    });

    test('a log deleted since — an older year’s, cleared by a Save in another tab — is said to be missing: the days still go', async () => {
        const { log, added, id } = await savedAndLogged();
        const recordsByName = await recordsNow();
        serverWrite(`alUploads/${id}`, null);
        const res = await undoUpload(log, { recordsByName, undoneBy: ADMIN });
        assert.deepEqual([res.removed, res.logged], [added, 'missing']);
        assert.equal(server.has(`alUploads/${id}`), false, 'and no log is made up to hold the mark');
    });

    test('nothing removed records nothing, so the log does not claim an undo that never happened', async () => {
        const { log, id } = await savedAndLogged();
        for (const d of [WORK, WORK2, NEXT_JAN]) colleague(CEA, d)();
        const res = await undoUpload(log, { recordsByName: await recordsNow(), undoneBy: ADMIN });
        assert.equal(res.logged, 'nothing');
        assert.equal('undoneAt' in server.get(`alUploads/${id}`), false);
    });

    test('two Undos at once remove the days once, and the log records the first only — the rules allow one', async () => {
        const { log, id } = await savedAndLogged();
        const records = await recordsNow();
        const [one, two] = await Promise.all([undoUpload(log, { recordsByName: records, undoneBy: ADMIN }),
            undoUpload(log, { recordsByName: records, undoneBy: 'F. Example' })]);
        assert.deepEqual([one.logged, two.logged].sort(), ['already', 'written']);
        assert.equal(server.get(`alUploads/${id}`).undoneBy, one.logged === 'written' ? ADMIN : 'F. Example');
        for (const d of [WORK, WORK2, NEXT_JAN]) assert.equal(atFixed(CEA, d), undefined);
    });

    test('a day of the Save’s that is gone since is taken back with the rest: the Undo withdraws the Save’s claim on it', async () => {
        const { log, id } = await savedAndLogged();
        serverWrite(`overrides/${manualOverrideId(CEA.name, WORK)}`, null);   // removed in Admin since
        const res = await undoUpload(log, { recordsByName: await recordsNow(), undoneBy: ADMIN });
        assert.deepEqual(res.removed, [dayKey(CEA.name, WORK2), dayKey(CEA.name, NEXT_JAN)].sort());
        assert.deepEqual(res.gone, [dayKey(CEA.name, WORK)]);
        assert.equal(res.logged, 'written');
        assert.deepEqual(server.get(`alUploads/${id}`).undone, [WORK, WORK2, NEXT_JAN].map(d => dayKey(CEA.name, d)).sort());
    });

    test('an Undo whose deletes landed and whose mark did not is FINISHED by pressing it again (review, 15 Nov 2026)', async () => {
        const { log, id, added } = await savedAndLogged();
        txFailOn = { col: 'alUploads', code: 'unavailable', skip: 1, times: 1 };   // past the Undo's own read of the log: its mark
        await assert.rejects(undoUpload(log, { recordsByName: await recordsNow(), undoneBy: ADMIN }), (/** @type {any} */ e) => e.code === 'unavailable');
        for (const d of [WORK, WORK2, NEXT_JAN]) assert.equal(atFixed(CEA, d), undefined, 'the deletes landed');
        assert.equal('undoneAt' in server.get(`alUploads/${id}`), false, 'the mark did not');
        const again = await undoUpload(log, { recordsByName: await recordsNow(), undoneBy: ADMIN });
        assert.deepEqual(again.removed, [], 'nothing left to remove');
        assert.equal(again.logged, 'written', 'and the Save is marked undone, so it reads as taken back');
        assert.deepEqual(server.get(`alUploads/${id}`).undone, added);
    });

    test('…and one cut short BETWEEN two people takes back the rest on the second press, marking both', async () => {
        const id = newUploadLogId();
        const a = await planFor(CEA, [WORK, WORK2]);
        const c = await planFor(CES, [CES_WORK]);
        await saveLeavePlans([a, c], { uploadId: id });
        const added = [dayKey(CEA.name, WORK), dayKey(CEA.name, WORK2), dayKey(CES.name, CES_WORK)].sort();
        await writeUploadLog(id, /** @type {any} */ (logFields({ file: FILE, inLine: added, added, savedBy: ADMIN, appVersion: '26.12' })));
        const [log] = await readUploadLogs(YEAR);
        const both = () => readMemberRecords([CEA.name, CES.name]);
        txFailOn = { col: 'overrides', code: 'unavailable', skip: 1, times: 1 };   // the first person goes, the second does not
        await assert.rejects(undoUpload(log, { recordsByName: await both(), undoneBy: ADMIN }), (/** @type {any} */ e) => e.code === 'unavailable');
        const left = [WORK, WORK2].filter(d => atFixed(CEA, d)).length + (atFixed(CES, CES_WORK) ? 1 : 0);
        assert.ok(left > 0 && left < 3, 'the premise: one person’s days went and the other’s did not');
        const again = await undoUpload(log, { recordsByName: await both(), undoneBy: ADMIN });
        assert.equal(again.removed.length, left);
        assert.equal(again.logged, 'written');
        assert.deepEqual(server.get(`alUploads/${id}`).undone, added, 'every day of the Save’s, both presses');
        assert.equal(atFixed(CEA, WORK) ?? atFixed(CEA, WORK2) ?? atFixed(CES, CES_WORK), undefined);
    });

    test('a failure other than a refusal stops the Undo and records nothing, so it can be pressed again', async () => {
        const { log, id } = await savedAndLogged();
        const records = await recordsNow();
        txFails = Object.assign(new Error('offline'), { code: 'unavailable' });
        // Offline from the start, the log cannot be read again, so nothing is sent at all (al-leave-save.js → header).
        const before = commits.length;
        await assert.rejects(undoUpload(log, { recordsByName: records, undoneBy: ADMIN }), (/** @type {any} */ e) => e.code === LOG_UNREAD);
        assert.equal(commits.length, before, 'nothing sent');
        assert.equal('undoneAt' in server.get(`alUploads/${id}`), false);
        txFails = null;
        const res = await undoUpload(log, { recordsByName: records, undoneBy: ADMIN });
        assert.equal(res.logged, 'written');
    });
});


describe('removing leave the sheet lacks (owner, 29 Nov 2026: the workbook is the highest authority)', () => {
    // After every stamp the fake server's clock gives, so each seeded record is older than the copy.
    const CLERKS = '2031-01-01T00:00:00Z';
    /** Seed CEA's leave on WORK twice — the manual record and a past week's roster-upload copy — and plan
     *  a sheet that has only WORK2. */
    async function seededAndPlanned() {
        seed(CEA, WORK, manualOverrideId(CEA.name, WORK));
        seed(CEA, WORK, 'roster-week-copy', { source: 'roster_import' });
        return planFor(CEA, [WORK2], { clerksLastSaved: CLERKS });
    }

    test('every leave record of the day is deleted, in the person’s one checked transaction, beside what is added', async () => {
        const a = await seededAndPlanned();
        assert.deepEqual(a.removing, [WORK]);
        const out = await saveLeavePlans([a], { uploadId: SAVE_ID });
        assert.equal(out.stopped, null);
        assert.deepEqual([...out.saved].map(([n, d]) => [n, [...d].sort()]), [[CEA.name, [WORK, WORK2].sort()]]);
        assert.equal(commits.length, 1);
        assert.deepEqual(commits[0].slice().sort(), [`delete overrides/${manualOverrideId(CEA.name, WORK)}`,
            'delete overrides/roster-week-copy', `set overrides/${manualOverrideId(CEA.name, WORK2)}`].sort());
        assert.equal(atFixed(CEA, WORK), undefined);
        assert.equal(server.has('overrides/roster-week-copy'), false, 'no copy underneath surfaces as leave once the first goes');
        assert.equal(atFixed(CEA, WORK2).uploadId, SAVE_ID);
    });

    test('a copy changed after the check is refused by its date, and nothing of that person is written — as for an add', async () => {
        const a = await seededAndPlanned();
        seed(CEA, WORK, 'roster-week-copy', { source: 'roster_import', note: 'changed since' });
        const out = await saveLeavePlans([a], { uploadId: SAVE_ID });
        assert.deepEqual([...out.refused], [[CEA.name, [WORK]]]);
        assert.equal(atFixed(CEA, WORK)?.type, 'annual_leave', 'nothing of a refused day is deleted');
        assert.equal(server.get('overrides/roster-week-copy').note, 'changed since');
        assert.deepEqual([...out.saved], [], 'the person’s part is one transaction: refused whole, WORK2 included');
        assert.equal(atFixed(CEA, WORK2), undefined);
    });

    test('logged as removed, and its Undo puts the day back as plain leave — by whoever undoes it — and records it', async () => {
        const a = await seededAndPlanned();
        const id = newUploadLogId();
        const out = await saveLeavePlans([a], { uploadId: id });
        assert.deepEqual([...out.attempted].map(([n, d]) => [n, [...d].sort()]), [[CEA.name, [WORK, WORK2].sort()]], 'every day of the part sent');
        const reread = await readMemberRecords([CEA.name]);
        const lists = logLists({ after: [compareWith(CEA, [WORK2], reread.get(CEA.name) ?? [])], plans: [a], recordsByName: reread,
            savedBy: ADMIN, uploadId: id, attempted: out.attempted });
        assert.deepEqual([lists.added, lists.removed], [[dayKey(CEA.name, WORK2)], [dayKey(CEA.name, WORK)]]);
        await writeUploadLog(id, /** @type {any} */ (logFields({ file: FILE, ...lists, savedBy: ADMIN, appVersion: '27.47' })));
        assert.deepEqual(server.get(`alUploads/${id}`).removed, [dayKey(CEA.name, WORK)]);
        const [log] = await readUploadLogs(YEAR);
        const res = await undoUpload(log, { recordsByName: await readMemberRecords([CEA.name]), undoneBy: 'F. Example' });
        assert.deepEqual([res.removed, res.restored, res.kept], [[dayKey(CEA.name, WORK2)], [dayKey(CEA.name, WORK)], []]);
        assert.equal(atFixed(CEA, WORK2), undefined, 'what the Save added is taken back');
        const back = atFixed(CEA, WORK);
        assert.deepEqual({ ...back, createdAt: undefined }, { memberName: CEA.name, date: WORK, type: 'annual_leave', value: 'AL', note: '',
            source: 'manual', changedBy: 'F. Example', createdAt: undefined, uploadId: id },
            'as Admin’s leave card writes it, with the log’s own mark, so a press after one cut short knows it');
        assert.equal(server.has('overrides/roster-week-copy'), false, 'one record comes back, not every copy');
        const after = server.get(`alUploads/${id}`);
        assert.deepEqual([after.undone, after.restored], [[dayKey(CEA.name, WORK2)], [dayKey(CEA.name, WORK)]]);
    });

    test('LEAVE ALREADY CANCELLED IN ADMIN between the check and the Save is refused by its date, never logged as the Save’s removal', async () => {
        const a = await seededAndPlanned();
        serverWrite(`overrides/${manualOverrideId(CEA.name, WORK)}`, null);   // removed in Admin since the check
        const out = await saveLeavePlans([a], { uploadId: SAVE_ID });
        assert.deepEqual([...out.refused], [[CEA.name, [WORK]]]);
        assert.deepEqual([...out.saved], [], 'the person stops, as for any refusal');
        assert.equal(server.has('overrides/roster-week-copy'), true, 'nothing of the refused part is deleted');
        // The read-back excludes the refused day, so the log's `removed` cannot list it and its Undo cannot bring it back.
        const reread = await readMemberRecords([CEA.name]);
        const lists = logLists({ after: [compareWith(CEA, [WORK2], reread.get(CEA.name) ?? [])], plans: [a], recordsByName: reread,
            savedBy: ADMIN, uploadId: SAVE_ID, exclude: out.refused, attempted: out.attempted });
        assert.deepEqual(lists.removed, []);
    });

    test('A REMOVAL THE SAVE NEVER SENT is never logged as its own, though its leave was cancelled in Admin meanwhile (30 Nov 2026)', async () => {
        // Two people, each removing a day: the first person's part never reaches the server, which stops the
        // Save, so the second's is never sent — and a manager cancels the second's leave in Admin meanwhile.
        seed(CEA, WORK, manualOverrideId(CEA.name, WORK));
        seed(CES, CES_WORK, manualOverrideId(CES.name, CES_WORK));
        const a = await planFor(CEA, [], { clerksLastSaved: CLERKS });
        const c = await planFor(CES, [], { clerksLastSaved: CLERKS });
        assert.deepEqual([a.writes.map(w => w.kind), c.writes.map(w => w.kind)], [['remove'], ['remove']], 'premise');
        txFailOn = { col: 'overrides', code: 'unavailable', times: 1 };
        const out = await saveLeavePlans([a, c], { uploadId: SAVE_ID });
        assert.deepEqual([out.stopped, out.partial], ['offline', true], 'the first part may have landed; the Save stopped there');
        assert.deepEqual([...out.attempted], [[CEA.name, [WORK]]], 'only the first person’s part was tried');
        serverWrite(`overrides/${manualOverrideId(CES.name, CES_WORK)}`, null);   // cancelled in Admin, by a manager
        const reread = await readMemberRecords([CEA.name, CES.name]);
        const lists = logLists({ after: [compareWith(CEA, [], reread.get(CEA.name) ?? []), compareWith(CES, [], reread.get(CES.name) ?? [])],
            plans: [a, c], recordsByName: reread, savedBy: ADMIN, uploadId: SAVE_ID, exclude: out.refused, attempted: out.attempted });
        assert.equal(lists.removed.includes(dayKey(CES.name, CES_WORK)), false, 'so its Undo can never bring the cancelled leave back');
    });

    test('…but a re-run after a lost answer that meets the Save’s OWN deletes is not refused: gone is gone after the first attempt', async () => {
        const a = await seededAndPlanned();
        landsUnanswered = 1;
        const out = await saveLeavePlans([a], { uploadId: SAVE_ID });
        assert.deepEqual([out.stopped, [...out.refused]], [null, []]);
        assert.deepEqual([...out.saved].map(([n, d]) => [n, [...d].sort()]), [[CEA.name, [WORK, WORK2].sort()]]);
        assert.equal(commits.length, 1, 'written once');
        // A part that ONLY removes has no record of its own for the re-run to recognise, so only the
        // first-attempt rule keeps its own deletes from reading as a colleague's.
        server.clear(); versions.clear(); commits = [];
        seed(CEA, WORK2, manualOverrideId(CEA.name, WORK2));
        const r = await seededAndPlanned();
        assert.deepEqual(r.writes.map(w => w.kind), ['remove'], 'premise: a part that only removes');
        landsUnanswered = 1;
        const only = await saveLeavePlans([r], { uploadId: SAVE_ID });
        assert.deepEqual([only.stopped, [...only.refused], [...only.saved]], [null, [], [[CEA.name, [WORK]]]]);
    });

    test('only a REMOVAL’s rows must still be there: a stale copy an add replaces may go by any hand, and the add still lands', async () => {
        // A day of stored leave answered "swapped": the rewrite lands at the fixed id (the row shown, which
        // must still be there) and deletes an older manual copy beside it, which nothing depends on.
        seed(CEA, REST, 'older-copy');
        seed(CEA, REST, manualOverrideId(CEA.name, REST));
        const a = await planFor(CEA, [REST], { answers: new Map([[REST, 'swapped']]) });
        assert.deepEqual([a.writes[0]?.kind, a.writes[0]?.replaces.map(r => r.id)], ['swap', ['older-copy']], 'premise');
        serverWrite('overrides/older-copy', null);   // tidied away in Admin after the check
        const out = await saveLeavePlans([a], { uploadId: SAVE_ID });
        assert.deepEqual([[...out.refused], [...out.saved]], [[], [[CEA.name, [REST]]]]);
        assert.equal(atFixed(CEA, REST).replacedType, 'shift');
    });

    test('AN UNDO OF A SAVE THAT ONLY REMOVED, cut short after it put the day back, is finished by pressing it again', async () => {
        // WORK2 is on the sheet and already in the app, so the log has a day in line and the Save adds nothing.
        seed(CEA, WORK2, manualOverrideId(CEA.name, WORK2));
        const a = await seededAndPlanned();
        assert.deepEqual(a.writes.map(w => w.kind), ['remove'], 'premise: a Save that only removes');
        const id = newUploadLogId();
        await saveLeavePlans([a], { uploadId: id });
        await writeUploadLog(id, /** @type {any} */ (logFields({ file: FILE, inLine: [dayKey(CEA.name, WORK2)], added: [],
            removed: [dayKey(CEA.name, WORK)], savedBy: ADMIN, appVersion: '27.52' })));
        const [log] = await readUploadLogs(YEAR);
        txFailOn = { col: 'alUploads', code: 'unavailable', skip: 1, times: 1 };   // past the Undo's own read of the log: its mark
        await assert.rejects(undoUpload(log, { recordsByName: await readMemberRecords([CEA.name]), undoneBy: ADMIN }),
            (/** @type {any} */ e) => e.code === 'unavailable');
        assert.equal(atFixed(CEA, WORK)?.uploadId, id, 'the day is back, carrying the log’s mark');
        assert.equal('undoneAt' in server.get(`alUploads/${id}`), false, 'and the log is not marked');
        const writesBefore = commits.length;
        const again = await undoUpload(log, { recordsByName: await readMemberRecords([CEA.name]), undoneBy: ADMIN });
        assert.deepEqual([again.restored, again.kept, again.logged], [[dayKey(CEA.name, WORK)], [], 'written']);
        assert.equal(commits.length, writesBefore + 1, 'only the mark is written: nothing is put back twice');
        assert.deepEqual(server.get(`alUploads/${id}`).restored, [dayKey(CEA.name, WORK)]);
    });

    test('the Undo’s mark carries `restored` only on a log that has `removed` — the rules refuse it on one written before removals', async () => {
        // A log from before v27.48: no `removed` at all.
        const id = newUploadLogId();
        await saveLeavePlans([await planFor(CEA, [WORK])], { uploadId: id });
        const old = /** @type {any} */ (logFields({ file: FILE, inLine: [dayKey(CEA.name, WORK)], added: [dayKey(CEA.name, WORK)], savedBy: ADMIN, appVersion: '27.40' }));
        delete old.removed;
        await writeUploadLog(id, old);
        const [log] = await readUploadLogs(YEAR);
        assert.equal('removed' in log, false, 'premise: the log has no removed');
        const res = await undoUpload(log, { recordsByName: await readMemberRecords([CEA.name]), undoneBy: ADMIN });
        assert.equal(res.logged, 'written');
        assert.equal(txUpdates.length, 1);
        assert.equal('restored' in txUpdates[0].data, false, 'no `restored` key at all on a log without removed');
        // One written since removals, even one that removed nothing: `restored` goes with the mark.
        server.clear(); txUpdates = [];
        const id2 = newUploadLogId();
        await saveLeavePlans([await planFor(CEA, [WORK])], { uploadId: id2 });
        await writeUploadLog(id2, /** @type {any} */ (logFields({ file: FILE, inLine: [dayKey(CEA.name, WORK)], added: [dayKey(CEA.name, WORK)],
            savedBy: ADMIN, appVersion: '27.52' })));
        const [log2] = await readUploadLogs(YEAR);
        await undoUpload(log2, { recordsByName: await readMemberRecords([CEA.name]), undoneBy: ADMIN });
        assert.equal(txUpdates.length, 1);
        assert.deepEqual(txUpdates[0].data.restored, []);
    });

    test('LEAVE OVER A SWAPPED DAY, answered "remove": deleted, logged in removedReplaced, and its Undo writes it back WITH its replacedType (owner, 29 Nov 2026)', async () => {
        seed(CEA, WORK, manualOverrideId(CEA.name, WORK), { replacedType: 'shift' });
        seed(CEA, WORK, 'roster-week-copy', { source: 'roster_import' });
        const unanswered = await planFor(CEA, [WORK2], { clerksLastSaved: CLERKS });
        assert.deepEqual([unanswered.writes.map(w => w.kind), unanswered.unanswered], [['add'], [WORK]], 'premise: asked, and unanswered removes nothing');
        const a = await planFor(CEA, [WORK2], { clerksLastSaved: CLERKS, answers: new Map([[WORK, 'remove']]) });
        assert.deepEqual(a.writes.map(w => w.kind).sort(), ['add', 'remove']);
        const id = newUploadLogId();
        const out = await saveLeavePlans([a], { uploadId: id });
        assert.equal(out.stopped, null);
        assert.equal(atFixed(CEA, WORK), undefined, 'the leave is gone');
        assert.equal(server.has('overrides/roster-week-copy'), false, 'with every copy of it');
        const reread = await readMemberRecords([CEA.name]);
        const lists = logLists({ after: [compareWith(CEA, [WORK2], reread.get(CEA.name) ?? [])], plans: [a], recordsByName: reread,
            savedBy: ADMIN, uploadId: id, attempted: out.attempted });
        await writeUploadLog(id, /** @type {any} */ (logFields({ file: FILE, ...lists, savedBy: ADMIN, appVersion: '27.57' })));
        const written = server.get(`alUploads/${id}`);
        assert.deepEqual([written.removed, written.removedReplaced], [[dayKey(CEA.name, WORK)], [`${dayKey(CEA.name, WORK)}|shift`]]);
        const [log] = await readUploadLogs(YEAR);
        const res = await undoUpload(log, { recordsByName: await readMemberRecords([CEA.name]), undoneBy: 'F. Example' });
        assert.deepEqual([res.restored, res.kept], [[dayKey(CEA.name, WORK)], []]);
        const back = atFixed(CEA, WORK);
        assert.deepEqual({ ...back, createdAt: undefined }, { memberName: CEA.name, date: WORK, type: 'annual_leave', value: 'AL', note: '',
            source: 'manual', changedBy: 'F. Example', createdAt: undefined, replacedType: 'shift', uploadId: id },
            'put back as it was recorded, over the shift, so the day costs what it cost before the Save');
        assert.deepEqual(server.get(`alUploads/${id}`).restored, [dayKey(CEA.name, WORK)]);
        // A second press from a page still showing the Undo: the log is undone already, so it writes nothing and claims nothing.
        const before = commits.length;
        const again = await undoUpload({ ...log }, { recordsByName: await readMemberRecords([CEA.name]), undoneBy: 'F. Example' });
        assert.deepEqual([again.restored, again.kept, again.logged], [[], [], 'already']);
        assert.equal(commits.length, before, 'nothing written');
    });

    test('AN UNDO FROM A PAGE OUT OF DATE writes nothing once another tab has undone the Save — leave cancelled since stays cancelled (30 Nov 2026)', async () => {
        const a = await seededAndPlanned();
        const id = newUploadLogId();
        await saveLeavePlans([a], { uploadId: id });
        const reread = await readMemberRecords([CEA.name]);
        const lists = logLists({ after: [compareWith(CEA, [WORK2], reread.get(CEA.name) ?? [])], plans: [a], recordsByName: reread,
            savedBy: ADMIN, uploadId: id, attempted: new Map([[CEA.name, [WORK, WORK2]]]) });
        await writeUploadLog(id, /** @type {any} */ (logFields({ file: FILE, ...lists, savedBy: ADMIN, appVersion: '27.58' })));
        const [log] = await readUploadLogs(YEAR);
        // This page's check read the records and the log; then another tab undid the Save, putting WORK's leave back…
        const stale = await readMemberRecords([CEA.name]);
        const other = await undoUpload(log, { recordsByName: await readMemberRecords([CEA.name]), undoneBy: 'F. Example' });
        assert.deepEqual([other.restored, other.logged], [[dayKey(CEA.name, WORK)], 'written'], 'premise');
        // …and a manager cancelled that leave in Admin. This page's Undo, from what it read before, would put it back.
        serverWrite(`overrides/${manualOverrideId(CEA.name, WORK)}`, null);
        const before = commits.length;
        const res = await undoUpload(log, { recordsByName: stale, undoneBy: ADMIN });
        assert.deepEqual([res.removed, res.restored, res.reabsent, res.reshifted, res.kept, res.gone, res.logged],
            [[], [], [], [], [], [], 'already'], 'nothing claimed');
        assert.equal(commits.length, before, 'and nothing written');
        assert.equal(atFixed(CEA, WORK), undefined, 'the cancelled leave stays cancelled');
    });

    test('a removed day somebody has written since is theirs: the Undo keeps it and puts nothing over it', async () => {
        const a = await seededAndPlanned();
        const id = newUploadLogId();
        await saveLeavePlans([a], { uploadId: id });
        await writeUploadLog(id, /** @type {any} */ (logFields({ file: FILE, inLine: [dayKey(CEA.name, WORK2)], added: [dayKey(CEA.name, WORK2)],
            removed: [dayKey(CEA.name, WORK)], savedBy: ADMIN, appVersion: '27.47' })));
        const [log] = await readUploadLogs(YEAR);
        const records = await readMemberRecords([CEA.name]);
        colleague(CEA, WORK)();   // after the Undo read: met by the check on the write itself
        const res = await undoUpload(log, { recordsByName: records, undoneBy: ADMIN });
        assert.deepEqual([res.restored, res.kept], [[], [dayKey(CEA.name, WORK)]]);
        assert.equal(atFixed(CEA, WORK).type, 'shift');
        assert.deepEqual(server.get(`alUploads/${id}`).restored, []);
    });
});

describe('leave over a shift (owner, 29 Nov 2026): the Save writes it, the log names it with the shift, the Undo puts the shift back', () => {
    test('a roster upload’s shift answered "leave": written over at the fixed id with the Save’s id, logged in fromShift, and its Undo shows that same shift again', async () => {
        seed(CEA, WORK, 'upload-shift', { type: 'shift', value: '06:20-14:20', source: 'roster_import' });
        const unanswered = await planFor(CEA, [WORK, WORK2], { clerksLastSaved: LATER_COPY });
        assert.deepEqual([unanswered.writes.map(w => w.kind), unanswered.unanswered], [['add'], [WORK]], 'premise: asked, and unanswered writes nothing');
        const a = await planFor(CEA, [WORK, WORK2], { clerksLastSaved: LATER_COPY, answers: new Map([[WORK, 'leave']]) });
        assert.deepEqual(a.writes.map(w => w.kind), ['add-over-shift', 'add']);
        const id = newUploadLogId();
        const out = await saveLeavePlans([a], { uploadId: id });
        assert.equal(out.stopped, null);
        assert.equal(server.has('overrides/upload-shift'), true, 'the upload’s shift stands under the leave');
        assert.deepEqual({ ...atFixed(CEA, WORK), createdAt: undefined }, { memberName: CEA.name, date: WORK, type: 'annual_leave', value: 'AL', note: '',
            source: 'manual', changedBy: ADMIN, replacedType: 'shift', uploadId: id, createdAt: undefined });
        const reread = await readMemberRecords([CEA.name]);
        const lists = logLists({ after: [compareWith(CEA, [WORK, WORK2], reread.get(CEA.name) ?? [])], plans: [a], recordsByName: reread,
            savedBy: ADMIN, uploadId: id });
        await writeUploadLog(id, /** @type {any} */ (logFields({ file: FILE, ...lists, savedBy: ADMIN, appVersion: '27.57' })));
        const written = server.get(`alUploads/${id}`);
        assert.deepEqual([written.added, written.fromShift, written.fromAbsence],
            [[dayKey(CEA.name, WORK), dayKey(CEA.name, WORK2)].sort(), [`${dayKey(CEA.name, WORK)}|06:20-14:20`], []]);
        const [log] = await readUploadLogs(YEAR);
        const res = await undoUpload(log, { recordsByName: await readMemberRecords([CEA.name]), undoneBy: 'F. Example' });
        assert.deepEqual([res.removed, res.reshifted, res.kept], [[dayKey(CEA.name, WORK2)], [dayKey(CEA.name, WORK)], []], 'said as a shift put back');
        assert.deepEqual([atFixed(CEA, WORK), server.get('overrides/upload-shift')?.value], [undefined, '06:20-14:20'],
            'the leave goes and the upload’s own shift is the day again — not a hand-made copy of it, which the next upload would ask about');
        assert.equal(atFixed(CEA, WORK2), undefined, 'the plain add is taken back');
        assert.deepEqual(server.get(`alUploads/${id}`).undone, [dayKey(CEA.name, WORK), dayKey(CEA.name, WORK2)].sort());
    });
});

describe('leave over an absence (owner, 29 Nov 2026): the Save writes it, the log names it, the Undo puts the absence back', () => {
    /** CEA absent on WORK (as Admin's absence card writes one, at the fixed id) and nothing on WORK2; the sheet has
     *  leave on both, and the admin answers WORK "Yes, leave". Saved and logged as the card does.
     *  @param {string[]} [days] the sheet's @param {{ type: string, value: string, replacedType?: string, source?: string }} [was]
     *  @param {string} [at] the record's id */
    async function savedOverAbsence(days = [WORK, WORK2], was = { type: 'sick', value: 'SICK' }, at = manualOverrideId(CEA.name, WORK)) {
        seed(CEA, WORK, at, was);
        const a = await planFor(CEA, days, { clerksLastSaved: LATER_COPY, answers: new Map([[WORK, 'leave']]) });
        assert.deepEqual(a.writes.map(w => w.kind), [was.type === 'sick' ? 'add-over-absence' : 'add-over-shift', 'add'].slice(0, days.length), 'premise');
        const id = newUploadLogId();
        const out = await saveLeavePlans([a], { uploadId: id });
        assert.deepEqual([out.stopped, [...out.refused]], [null, []]);
        const reread = await readMemberRecords([CEA.name]);
        const lists = logLists({ after: [compareWith(CEA, days, reread.get(CEA.name) ?? [])], plans: [a], recordsByName: reread,
            savedBy: ADMIN, uploadId: id });
        await writeUploadLog(id, /** @type {any} */ (logFields({ file: FILE, ...lists, savedBy: ADMIN, appVersion: '27.54' })));
        const [log] = await readUploadLogs(YEAR);
        return { id, log };
    }

    test('written at the fixed id as leave over the absence, carrying the Save’s id — and the log lists it in fromAbsence', async () => {
        const { id } = await savedOverAbsence();
        assert.deepEqual({ ...atFixed(CEA, WORK), createdAt: undefined }, { memberName: CEA.name, date: WORK, type: 'annual_leave', value: 'AL',
            note: '', source: 'manual', replacedType: 'sick', changedBy: ADMIN, createdAt: undefined, uploadId: id },
            'as Admin’s leave card writes leave over an absence: replacedType names it');
        const log = server.get(`alUploads/${id}`);
        assert.deepEqual([log.added, log.fromAbsence], [[dayKey(CEA.name, WORK), dayKey(CEA.name, WORK2)].sort(), [dayKey(CEA.name, WORK)]]);
    });

    test('its Undo REWRITES the day as the absence, checked against the Save’s leave row, and deletes the plain add', async () => {
        const { id, log } = await savedOverAbsence();
        const res = await undoUpload(log, { recordsByName: await readMemberRecords([CEA.name]), undoneBy: 'F. Example' });
        assert.deepEqual([res.removed, res.reabsent, res.kept, res.logged], [[dayKey(CEA.name, WORK2)], [dayKey(CEA.name, WORK)], [], 'written']);
        assert.deepEqual({ ...atFixed(CEA, WORK), createdAt: undefined }, { memberName: CEA.name, date: WORK, type: 'sick', value: 'SICK',
            note: '', source: 'manual', changedBy: 'F. Example', createdAt: undefined },
            'as Admin’s absence card writes one: no mark (the rules take one on leave alone), no replacedType for a plain absence');
        assert.equal(atFixed(CEA, WORK2), undefined);
        assert.deepEqual(server.get(`alUploads/${id}`).undone, [dayKey(CEA.name, WORK), dayKey(CEA.name, WORK2)].sort(),
            'both are taken back from the Save: undone stays within added');
    });

    test('a Save of that one day alone is marked undone by putting it back, as an absence or as a shift', async () => {
        for (const was of [undefined, { type: 'shift', value: '06:20-14:20' }]) {
            server.clear();
            const { log } = await savedOverAbsence([WORK], was);
            const res = await undoUpload(log, { recordsByName: await readMemberRecords([CEA.name]), undoneBy: ADMIN });
            assert.deepEqual([atFixed(CEA, WORK).type, res.logged], [was?.type ?? 'sick', 'written']);
        }
    });

    test('the absence comes back as it was: over a recorded rest day still that, and a roster upload’s own is uncovered', async () => {
        // The leave carries 'shift' so that it uses a day (owner, 25 Dec 2026); the absence never did.
        const rest = await savedOverAbsence([WORK], { type: 'sick', value: 'SICK', replacedType: 'correction' });
        assert.deepEqual([atFixed(CEA, WORK).replacedType, rest.log.fromAbsence], ['shift', [`${dayKey(CEA.name, WORK)}|correction`]]);
        const res = await undoUpload(rest.log, { recordsByName: await readMemberRecords([CEA.name]), undoneBy: ADMIN });
        assert.deepEqual([atFixed(CEA, WORK).type, atFixed(CEA, WORK).replacedType, res.reabsent], ['sick', 'correction', [dayKey(CEA.name, WORK)]]);

        server.clear();
        const upload = await savedOverAbsence([WORK], { type: 'sick', value: 'SICK', source: 'roster_import' }, 'upload-absence');
        const again = await undoUpload(upload.log, { recordsByName: await readMemberRecords([CEA.name]), undoneBy: ADMIN });
        assert.deepEqual([atFixed(CEA, WORK), server.get('overrides/upload-absence')?.type], [undefined, 'sick'], 'no hand-made copy over it');
        assert.deepEqual([again.removed, again.reabsent, again.reshifted], [[], [dayKey(CEA.name, WORK)], []], 'said as an absence put back');
    });

    test('a change landing just before the rewrite is refused and kept, and the rest of that person’s days still go', async () => {
        const { log } = await savedOverAbsence();
        const records = await readMemberRecords([CEA.name]);
        colleague(CEA, WORK)();   // after the Undo read: met by the check on the rewrite itself
        const res = await undoUpload(log, { recordsByName: records, undoneBy: ADMIN });
        assert.deepEqual([res.reabsent, res.kept, res.removed], [[], [dayKey(CEA.name, WORK)], [dayKey(CEA.name, WORK2)]]);
        assert.equal(atFixed(CEA, WORK).type, 'shift', 'the colleague’s change stands');
    });

    test('an Undo cut short after the rewrite is finished by pressing it again: the absence counts as put back, written once', async () => {
        const { id, log } = await savedOverAbsence();
        txFailOn = { col: 'alUploads', code: 'unavailable', skip: 1, times: 1 };   // past the Undo's own read of the log: its mark
        await assert.rejects(undoUpload(log, { recordsByName: await readMemberRecords([CEA.name]), undoneBy: ADMIN }),
            (/** @type {any} */ e) => e.code === 'unavailable');
        assert.equal(atFixed(CEA, WORK).type, 'sick', 'the absence is back');
        assert.equal('undoneAt' in server.get(`alUploads/${id}`), false, 'and the log is not marked');
        const writesBefore = commits.length;
        const again = await undoUpload(log, { recordsByName: await readMemberRecords([CEA.name]), undoneBy: ADMIN });
        assert.deepEqual([again.reabsent, again.kept, again.logged], [[dayKey(CEA.name, WORK)], [], 'written']);
        assert.equal(commits.length, writesBefore + 1, 'only the mark is written');
        assert.deepEqual(server.get(`alUploads/${id}`).undone, [dayKey(CEA.name, WORK), dayKey(CEA.name, WORK2)].sort());
    });
});

// ── THE ALLOWANCE A SAVE SETS (owner, 30 Nov 2026) ────────────────────────────────────────────────
// A confirmed person's allowance from the sheet goes to `alAllowances` after their days, checked against what
// the check read; the log keeps "Name|YYYY|<old>|<new>", and the Undo puts the old figure back — only where the
// document still holds the Save's own figure.
describe('the allowance a Save sets', () => {
    const DIGEST = 'sha256:' + 'b'.repeat(64);
    const KEY = `alAllowances/${YEAR}_${CEA.name}`;
    /** A plan setting CEA's allowance from `old` to 30, with or without their days. @param {number|null} old @param {boolean} [days] */
    async function allowancePlan(old, days = true) {
        const p = days ? await planFor(CEA, [WORK]) : await planFor(CEA, []);
        return { ...p, allowance: { year: YEAR, old, next: 30, app: old ?? 32, reason: /** @type {'other'} */ ('other'), lieu: 0, fileDigest: DIGEST, setBy: ADMIN } };
    }
    /** The stored figure a colleague, or an earlier Save, left. @param {number} allowance @param {string} [by] */
    const storeFigure = (allowance, by = 'B. Admin') => serverWrite(KEY, { memberName: CEA.name, year: YEAR, allowance, source: 'leave_sheet',
        fileDigest: 'sha256:' + 'c'.repeat(64), setAt: { toMillis: () => ++clock }, setBy: by });
    const FILE_AL = { year: YEAR, digest: DIGEST, source: { sha256: 'f'.repeat(64), clerksLastSaved: '2026-11-06T10:00:00Z', lastSavedByClerk: null } };
    /** Save, read back as the card does, and log it. @param {any[]} plans */
    async function saveAndLog(plans) {
        const id = newUploadLogId();
        const out = await saveLeavePlans(plans, { uploadId: id });
        const recordsByName = await readMemberRecords([CEA.name]);
        const allowanceRows = [...server].filter(([k]) => k.startsWith('alAllowances/')).map(([, d]) => d);
        const after = [compareWith(CEA, [WORK], recordsByName.get(CEA.name) ?? [])];
        const lists = logLists({ after, plans, recordsByName, savedBy: ADMIN, uploadId: id, attempted: out.attempted, allowanceRows });
        await writeUploadLog(id, /** @type {any} */ (logFields({ file: FILE_AL, ...lists, savedBy: ADMIN, appVersion: '27.63' })));
        return { id, out, lists, log: { ...server.get(`alUploads/${id}`), id } };
    }

    test('it is written after the person’s days, as the rules take it, and the log names it with the figure it replaced', async () => {
        const { out, lists, log } = await saveAndLog([await allowancePlan(null)]);
        assert.deepEqual(out.allowancesSet, [CEA.name]);
        assert.equal(atFixed(CEA, WORK)?.type, 'annual_leave', 'the day went too');
        const doc = server.get(KEY);
        // The writer pinned to the rule: exactly the fields its `hasOnly()` lists (firestore.rules → alAllowances).
        const rules = readFileSync(new URL('./firestore.rules', REPO_ROOT_URL), 'utf8');
        const listed = /keys\(\)\.hasOnly\(\[([^\]]+)\]\)/.exec(rules.slice(rules.indexOf('match /alAllowances/')))?.[1];
        assert.ok(listed, 'the alAllowances block still lists its fields');
        assert.deepEqual(Object.keys(doc).sort(), [...listed.matchAll(/'([^']+)'/g)].map(m => m[1]).sort());
        assert.deepEqual({ ...doc, setAt: undefined }, { memberName: CEA.name, year: YEAR, allowance: 30, source: 'leave_sheet', fileDigest: DIGEST,
            setAt: undefined, setBy: ADMIN });
        assert.deepEqual(lists.allowances, [`${CEA.name}|${YEAR}||30`], 'old empty: there was no stored figure');
        assert.deepEqual(log.allowances, lists.allowances, 'and it is on the log');
    });

    test('the Undo deletes a figure where there was none, and rewrites the old one where there was', async () => {
        const first = await saveAndLog([await allowancePlan(null)]);
        const res = await undoUpload(/** @type {any} */ (first.log), { recordsByName: await readMemberRecords([CEA.name]), undoneBy: ADMIN });
        assert.deepEqual(res.allowancesBack, [{ name: CEA.name, year: YEAR, old: null }]);
        assert.equal(server.has(KEY), false, 'no stored figure: the code’s stands again');
        assert.equal(res.logged, 'written');

        storeFigure(22);
        const second = await saveAndLog([await allowancePlan(22)]);
        assert.deepEqual(second.lists.allowances, [`${CEA.name}|${YEAR}|22|30`]);
        const back = await undoUpload(/** @type {any} */ (second.log), { recordsByName: await readMemberRecords([CEA.name]), undoneBy: ADMIN });
        assert.deepEqual(back.allowancesBack, [{ name: CEA.name, year: YEAR, old: 22 }]);
        assert.deepEqual({ ...server.get(KEY), setAt: undefined }, { memberName: CEA.name, year: YEAR, allowance: 22, source: 'leave_sheet',
            fileDigest: '', setAt: undefined, setBy: ADMIN }, 'put back by whoever undid it, naming no file: the log does not say which the old figure came from');
        assert.ok(server.get(KEY).setAt.toMillis() > 0, 'stamped by the server');
    });

    test('an allowance entry of the log that does not parse is left alone, and the rest of the Undo still runs to its mark', async () => {
        const { log, id } = await saveAndLog([await allowancePlan(null)]);
        const odd = { ...log, allowances: ['no figures here', ...log.allowances] };
        const res = await undoUpload(/** @type {any} */ (odd), { recordsByName: await readMemberRecords([CEA.name]), undoneBy: ADMIN });
        assert.deepEqual(res.allowancesBack, [{ name: CEA.name, year: YEAR, old: null }], 'the entry that parses is put back');
        assert.deepEqual([res.removed, res.logged], [[dayKey(CEA.name, WORK)], 'written']);
        assert.ok('undoneAt' in server.get(`alUploads/${id}`));
    });

    test('a figure changed after the check is refused: nothing written, and the person’s days still saved', async () => {
        const plan = await allowancePlan(null);
        storeFigure(28);
        const out = await saveLeavePlans([plan], { uploadId: SAVE_ID });
        assert.deepEqual(out.allowancesRefused, [CEA.name]);
        assert.deepEqual(out.allowancesSet, []);
        assert.equal(server.get(KEY).allowance, 28, 'the colleague’s figure stands');
        assert.equal(atFixed(CEA, WORK)?.type, 'annual_leave');
        assert.equal(out.stopped, null);
    });

    test('…and so is one the check read a stored figure for, set to another since', async () => {
        storeFigure(22);
        const plan = await allowancePlan(22, false);
        storeFigure(25);
        const out = await saveLeavePlans([plan], { uploadId: SAVE_ID });
        assert.deepEqual([out.allowancesRefused, out.allowancesSet, out.stopped], [[CEA.name], [], null]);
        assert.equal(server.get(KEY).allowance, 25, 'the figure set since stands');
    });

    test('an allowance that never reached the server STOPS the Save there: it may have landed, and nobody after is tried', async () => {
        const plan = await allowancePlan(null);
        const c = await planFor(CES, [CES_WORK]);
        txFailOn = { col: 'alAllowances', code: 'unavailable', times: 1 };
        const out = await saveLeavePlans([plan, c], { uploadId: SAVE_ID });
        assert.deepEqual([out.stopped, out.code, out.partial], ['offline', 'unavailable', true]);
        assert.deepEqual([out.allowancesSet, out.allowancesRefused], [[], []], 'neither set nor refused: unknown');
        assert.deepEqual([...out.saved], [[CEA.name, [WORK]]], 'their days had gone before it');
        assert.deepEqual([...out.attempted], [[CEA.name, [WORK]]], 'and the next person was never tried');
        assert.equal(atFixed(CES, CES_WORK), undefined);
    });

    test('A SAVE THAT ONLY SETS AN ALLOWANCE names its person as tried, so the log keeps the figure and its Undo can put it back', async () => {
        const { out, lists, log } = await saveAndLog([await allowancePlan(null, false)]);
        assert.deepEqual([...out.attempted], [[CEA.name, []]], 'tried, with no dates of its own');
        assert.deepEqual([...out.saved], [], 'the premise: no day was written');
        assert.deepEqual(lists.allowances, [`${CEA.name}|${YEAR}||30`]);
        assert.deepEqual(log.allowances, lists.allowances, 'and it is on the log');
    });

    test('a person whose days were refused is not set: the check was wrong about them', async () => {
        const plan = await allowancePlan(null);
        colleague(CEA, WORK)();
        const out = await saveLeavePlans([plan], { uploadId: SAVE_ID });
        assert.deepEqual([...out.refused.keys()], [CEA.name]);
        assert.equal(server.has(KEY), false);
    });

    test('…but the Save’s own figure met on the FIRST attempt is somebody else’s — another tab’s Save of the same file — and is refused (audit, 16 Dec 2026)', async () => {
        // The same figure, from the same file, by the same admin: only a RE-RUN may take it for this write landed
        // with its answer lost. On the first attempt it was set after the check, so the check was wrong.
        const plan = await allowancePlan(null, false);
        serverWrite(KEY, { memberName: CEA.name, year: YEAR, allowance: 30, source: 'leave_sheet', fileDigest: DIGEST,
            setAt: { toMillis: () => ++clock }, setBy: ADMIN });
        const out = await saveLeavePlans([plan], { uploadId: SAVE_ID });
        assert.deepEqual(out.allowancesRefused, [CEA.name]);
        assert.deepEqual(out.allowancesSet, []);
    });

    test('a set that landed with its answer lost is its own on the re-run, not refused', async () => {
        const plan = await allowancePlan(null, false);
        landsUnanswered = 1;
        const out = await saveLeavePlans([plan], { uploadId: SAVE_ID });
        assert.deepEqual(out.allowancesSet, [CEA.name]);
        assert.equal(server.get(KEY).allowance, 30);
    });

    test('the Undo keeps, and names, a figure set again since', async () => {
        const { log } = await saveAndLog([await allowancePlan(null)]);
        storeFigure(31);
        const recordsByName = await readMemberRecords([CEA.name]);
        const res = await undoUpload(/** @type {any} */ (log), { recordsByName, undoneBy: ADMIN });
        assert.deepEqual(res.allowancesKept, [{ name: CEA.name, year: YEAR }]);
        assert.deepEqual(res.allowancesBack, []);
        assert.equal(server.get(KEY).allowance, 31, 'kept');
        assert.equal(atFixed(CEA, WORK), undefined, 'the day it added still went');
    });

    test('an Undo of a Save that only set an allowance puts it back and marks its log; pressed again, it counts it as back', async () => {
        const id = 'OnlyAnAllowance00001';
        serverWrite(KEY, { memberName: CEA.name, year: YEAR, allowance: 30, source: 'leave_sheet', fileDigest: DIGEST, setAt: { toMillis: () => ++clock }, setBy: ADMIN });
        const log = { ...FILE_AL.source, year: YEAR, fileDigest: DIGEST, savedBy: ADMIN, appVersion: '27.63', inLine: [`${CEA.name}|${WORK}`], added: [],
            writesMarked: true, removed: [], fromAbsence: [], removedReplaced: [], fromShift: [], allowances: [`${CEA.name}|${YEAR}|22|30`], id };
        serverWrite(`alUploads/${id}`, { ...log, savedAt: { toMillis: () => ++clock } });
        // The first press is cut short after the figure went back, before the mark: the log's mark fails once.
        txFailOn = { col: 'alUploads', code: 'unavailable', skip: 1, times: 1 };
        await assert.rejects(undoUpload(/** @type {any} */ (log), { recordsByName: new Map(), undoneBy: ADMIN }));
        assert.equal(server.get(KEY).allowance, 22, 'put back before the mark');
        const res = await undoUpload(/** @type {any} */ (log), { recordsByName: new Map(), undoneBy: ADMIN });
        assert.deepEqual(res.allowancesBack, [{ name: CEA.name, year: YEAR, old: 22 }], 'counted as back, not as changed since');
        assert.equal(res.logged, 'written', 'an allowance alone is enough to mark the log');
        assert.deepEqual(server.get(`alUploads/${id}`).undone, []);
    });
});

// ── BOOKED LEAVE ON A NEW LINE (al-line-move-save.js) ── The same fake server and the same real checked commit: what one
// person's confirmation writes, what refuses it, and what its Undo puts back.
describe('booked leave on a new line: one person, one transaction', () => {
    const NAME = 'C. Specimen', ADD = '2027-02-10', BACK = '2027-02-12', JAN = '2027-01-20';
    const at = (/** @type {string} */ d) => server.get(`overrides/${manualOverrideId(NAME, d)}`);
    const rowsOf = async () => (await readMemberRecords([NAME])).get(NAME) ?? [];
    const only = async () => (await readMoveRecords('2027-01-01'))[0];
    /** @type {any} */ const MOVE = { name: NAME, from: '2027-01-17', holidays: [], held: [], beside: [], marked: [BACK], left: [], leaving: [], years: [],
        add: [{ date: ADD, leaveYear: null }], back: [JAN, BACK] };
    /** The leave as booked: a January day last year pays for, and one recorded over a swapped shift, at an id of its own. */
    function booked() {
        seed(CEA, JAN, manualOverrideId(NAME, JAN), { leaveYear: 2026 });
        seed(CEA, BACK, 'old-id', { replacedType: 'shift' });
    }
    const save = async () => saveMove({ move: MOVE, records: await rowsOf(), changedBy: ADMIN });

    test('the leave and its record land together, and the Undo puts back exactly what was there', async () => {
        booked();
        assert.deepEqual(await save(), { ok: true, why: null, dates: [], err: null });
        assert.equal(commits.length, 1, 'one transaction');
        assert.deepEqual(await readMoveRecords('2027-01-18'), [], 'a move before the ones asked for is not read');
        const record = await only();
        assert.deepEqual([at(ADD).type, at(ADD).uploadId, at(ADD).changedBy], ['annual_leave', record.id, ADMIN]);
        assert.deepEqual([at(JAN), server.has('overrides/old-id')], [undefined, false]);
        assert.deepEqual([record.memberName, record.moveFrom, record.savedBy], [NAME, '2027-01-17', ADMIN]);
        assert.deepEqual([record.added, record.removed], [[dayKey(NAME, ADD)], [JAN, BACK].map(d => dayKey(NAME, d))]);
        assert.deepEqual([record.removedReplaced, record.removedYears], [[`${dayKey(NAME, BACK)}|shift`], [`${dayKey(NAME, JAN)}|2026`]]);

        const back = await undoMove({ record, records: await rowsOf(), undoneBy: ADMIN });
        assert.deepEqual([back.ok, back.undone, back.restored, back.kept], [true, record.added, [...record.removed].sort(), []]);
        assert.equal(at(ADD), undefined);
        assert.deepEqual([at(JAN).leaveYear, at(BACK).replacedType], [2026, 'shift'], 'the year that paid, and the swap');
        assert.deepEqual([server.get(`leaveMoves/${record.id}`).undoneBy, commits.length], [ADMIN, 2]);
    });

    test('its fields are exactly the ones the rules accept — the writer pinned to the rule', async () => {
        booked();
        await save();
        const rules = readFileSync(new URL('./firestore.rules', REPO_ROOT_URL), 'utf8');
        const block = rules.slice(rules.indexOf('match /leaveMoves/'));
        const allowed = [...(/keys\(\)\.hasOnly\(\[([^\]]+)\]/.exec(block)?.[1] ?? '').matchAll(/'([^']+)'/g)].map(m => m[1]);
        const { id, ...fields } = await only();
        assert.deepEqual(Object.keys(fields).sort(), allowed.sort());
        await undoMove({ record: { id, ...fields }, records: await rowsOf(), undoneBy: ADMIN });
        const undo = [...(/affectedKeys\(\)\.hasOnly\(\[([^\]]+)\]/.exec(block)?.[1] ?? '').matchAll(/'([^']+)'/g)].map(m => m[1]);
        assert.deepEqual(Object.keys(txUpdates.at(-1)?.data ?? {}).sort(), undo.sort());
    });

    test('anything changed since the check refuses the whole person, naming the day', async () => {
        const changes = /** @type {[string, string, () => void][]} */ ([['leave cancelled', BACK, () => serverWrite('overrides/old-id', null)],
            ['a shift on the day to add', ADD, colleague(CEA, ADD)], ['leave changed to a shift', JAN, colleague(CEA, JAN)]]);
        for (const [what, day, change] of changes) {
            server.clear(); versions.clear(); commits = [];
            booked();
            const records = await rowsOf();
            change();
            const sent = await saveMove({ move: MOVE, records, changedBy: ADMIN });
            assert.deepEqual([sent.ok, sent.why, sent.dates], [false, 'changed', [day]], what);
            assert.deepEqual([commits.length, [...server.keys()].some(k => k.startsWith('leaveMoves/'))], [0, false], `${what}: nothing written, no record`);
        }
    });

    test('an answer lost on the way back is one save, not two and not a refusal', async () => {
        booked();
        landsUnanswered = 1;
        assert.equal((await save()).ok, true);
        assert.equal(commits.length, 1);
        const record = await only();
        landsUnanswered = 1;
        assert.equal((await undoMove({ record, records: await rowsOf(), undoneBy: ADMIN })).ok, true);
        assert.equal(commits.length, 2);
    });

    test('an Undo pressed again, from a page that is behind, writes nothing', async () => {
        booked();
        await save();
        const record = await only(), before = await rowsOf();
        await undoMove({ record, records: before, undoneBy: ADMIN });
        assert.equal((await undoMove({ record, records: before, undoneBy: 'F. Example' })).ok, true);
        assert.deepEqual([commits.length, server.get(`leaveMoves/${record.id}`).undoneBy], [2, ADMIN]);
    });

    test('an Undo leaves a day changed since, and takes back the rest', async () => {
        booked();
        await save();
        resaveInAdmin(CEA, ADD);
        const out = await undoMove({ record: await only(), records: await rowsOf(), undoneBy: ADMIN });
        assert.deepEqual([out.undone, out.kept, out.restored.length], [[], [dayKey(NAME, ADD)], 2]);
        assert.equal(at(ADD).type, 'annual_leave');
    });

    test('…and refuses, naming the day, where leave it added was cancelled after it read: it never claims to have taken that off', async () => {
        booked();
        await save();
        const record = await only(), records = await rowsOf(), before = commits.length;
        serverWrite(`overrides/${manualOverrideId(NAME, ADD)}`, null);
        const out = await undoMove({ record, records, undoneBy: ADMIN });
        assert.deepEqual([out.ok, out.why, out.dates], [false, 'changed', [ADD]]);
        assert.deepEqual([commits.length, 'undoneAt' in server.get(`leaveMoves/${record.id}`)], [before, false]);
    });

    test('a day left as it is changes no leave, is recorded, and its Undo asks about it again', async () => {
        const left = { ...MOVE, add: [], back: [], leaving: [ADD, BACK] };
        booked();
        const before = JSON.stringify(await rowsOf());
        assert.equal((await saveMove({ move: left, records: await rowsOf(), changedBy: ADMIN })).ok, true);
        const record = await only();
        assert.deepEqual([record.added, record.removed, record.left], [[], [], [ADD, BACK].map(d => dayKey(NAME, d))]);
        assert.equal(JSON.stringify(await rowsOf()), before, 'the leave is as it was');
        const out = await undoMove({ record, records: await rowsOf(), undoneBy: ADMIN });
        assert.deepEqual([out.ok, out.undone, out.restored, server.get(`leaveMoves/${record.id}`).undoneBy], [true, [], [], ADMIN]);
        assert.equal(JSON.stringify(await rowsOf()), before);
    });

    test('with every day changed since, the Undo claims nothing and writes nothing', async () => {
        await saveMove({ move: { ...MOVE, back: [] }, records: [], changedBy: ADMIN });
        resaveInAdmin(CEA, ADD);
        const record = await only();
        const out = await undoMove({ record, records: await rowsOf(), undoneBy: ADMIN });
        assert.deepEqual([out.ok, out.undone, out.kept], [true, [], [dayKey(NAME, ADD)]]);
        assert.equal('undoneAt' in server.get(`leaveMoves/${record.id}`), false);
    });

    test('no server, no write: known offline nothing is sent, and a lost server is told from a failure', async () => {
        booked();
        const nav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
        Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true });
        try { assert.deepEqual([(await save()).why, txRuns], ['offline', 0]); } finally {
            if (nav) Object.defineProperty(globalThis, 'navigator', nav);
        }
        txFails = Object.assign(new Error('gone'), { code: 'unavailable' });
        assert.equal((await save()).why, 'offline');
        txFails = Object.assign(new Error('no'), { code: 'permission-denied' });
        assert.equal((await save()).why, 'failed');
        txFails = Object.assign(new Error('?'), { code: 'internal' });
        assert.equal((await save()).why, 'unsure', 'it may have landed, so it is never called "nothing saved"');
        cached = true;
        await assert.rejects(readMoveRecords('2027-01-01'), (/** @type {any} */ e) => e.code === CACHED_READ);
    });

    test('a confirmation clears the records of moves over a year old, and no others', async () => {
        const ago = (/** @type {number} */ n) => plus(new Date().toISOString().slice(0, 10), -n);
        serverWrite('leaveMoves/old', { moveFrom: ago(400) });
        serverWrite('leaveMoves/recent', { moveFrom: ago(300) });
        booked();
        const settled = () => new Promise(r => { setTimeout(r, 0); });
        const records = await rowsOf();
        cached = true;   // the list of old records answered from this device: no read, so nothing is cleared on it
        assert.equal((await saveMove({ move: MOVE, records, changedBy: ADMIN })).ok, true);
        await settled();
        assert.equal(server.has('leaveMoves/old'), true);
        cached = false;
        await saveMove({ move: { ...MOVE, back: [], add: [], leaving: [ADD] }, records: await rowsOf(), changedBy: ADMIN });
        await settled();
        assert.deepEqual([server.has('leaveMoves/old'), server.has('leaveMoves/recent')], [false, true]);
    });

    test('…by the server\'s clock: on a device a year ahead, or with no server time, a recent record and its Undo stay', async () => {
        const real = Date.now(), before = plus(new Date(real).toISOString().slice(0, 10), -500);
        for (const [what, at, gone] of /** @type {const} */ ([['a year behind this device', real - 365 * 86_400_000, false], ['none', null, false], ['the same day', real, true]])) {
            server.clear();
            serverNow = at;
            serverWrite('leaveMoves/one', { moveFrom: before });
            booked();
            assert.equal((await save()).ok, true);
            await new Promise(r => { setTimeout(r, 0); });
            assert.equal(!server.has('leaveMoves/one'), gone, `server time: ${what}`);
        }
    });

    test('a day left as it is must still be as the check read it: two admins never get a receipt for a day the other changed', async () => {
        const left = { ...MOVE, add: [], back: [], leaving: [ADD, BACK] };
        for (const [what, day, change] of /** @type {[string, string, () => void][]} */ ([
            ['the swapped day given back since', BACK, () => { server.delete('overrides/old-id'); }],
            ['the working day booked since', ADD, () => { seed(CEA, ADD, manualOverrideId(NAME, ADD)); }]])) {
            server.clear();
            booked();
            const records = await rowsOf();
            change();
            const sent = await saveMove({ move: left, records, changedBy: ADMIN });
            assert.deepEqual([sent.ok, sent.why, sent.dates], [false, 'changed', [day]], what);
            assert.equal(await only(), undefined, 'and nothing is recorded');
        }
    });

    test('the plan is what the check found, and nothing it only named', () => {
        const { writes, record } = planMove({ move: { ...MOVE, held: ['2027-02-11'], beside: ['2027-02-13'] }, records: [], changedBy: ADMIN });
        assert.deepEqual(writes.map(w => [w.kind, w.date]), [['remove', JAN], ['remove', BACK], ['add', ADD]]);
        assert.deepEqual(record.added, [dayKey(NAME, ADD)]);
    });
});
