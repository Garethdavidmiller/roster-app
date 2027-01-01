// @lane unit
/**
 * Unit tests for calendar-overrides.js — the Firestore override cache: what each read asks for, who may write what it
 * brought back, what a month is known to be, and the legend's shift types.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/calendar-overrides.test.mjs
 *
 * `fresh()` runs before every test. The access GATE is calendar-access-gate.test.mjs's: here it is open, unless a test
 * shuts it.
 */
import { test, describe, mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';

// Controllable getDocs mock — tests set _mockDocs before each async call.
let _mockDocs = [];
let _getBaseShiftFn = () => 'RD';
let _getPatternShiftFn = () => 'RD';
// When true, getDocs rejects — lets the failure-path tests simulate a Firestore fetch error.
let _getDocsThrows = false;
// When true, getDocs answers as Firestore does on a dead signal: from the CACHE (`metadata.fromCache`).
let _getDocsFromCacheFlag = false;
// Phase-1 (local cache) mock state — see getDocsFromCache below.
let _mockCacheDocs = [];
let _cacheThrows   = false;
// Every cache read, as the query it was issued with: a test counts them, and sees whether one was narrowed to a member.
/** @type {any[]} */
let _cacheQueries  = [];
// DEFERRED READS — the only way to interleave two in-flight fetches deterministically. When on, every getDocs call
// SNAPSHOTS the docs at issue time and then parks until the test releases it by index, so a test can land the second
// read first and the first one late — the entire subject of the cache-ownership tests.
let _deferGetDocs = false;
// Each parked read is released by calling its entry: with nothing it ANSWERS, with an error it
// REJECTS — a read that fails after another has landed is half of the ordering tests.
/** @type {((err?: any) => void)[]} */
const _releases = [];
// The same lever for the phase-1 CACHE read.
let _deferCacheDocs = false;
/** @type {(() => void)[]} */
const _cacheReleases = [];
const _tick = async (n = 3) => { for (let i = 0; i < n; i++) await Promise.resolve(); };

/** Build a fake Firestore document. */
const makeDoc = (/** @type {string} */ id, /** @type {any} */ data) => ({ id, data: () => data });
/** A day's leave as a saved document. */
const AL = (/** @type {string} */ date, memberName = 'A. Smith', more = {}) => makeDoc(`al-${memberName}-${date}`,
    { memberName, date, value: 'AL', type: 'annual_leave', note: '', source: 'manual', createdAt: { seconds: 1000 }, ...more });
/** The older record of the same day that a device's cache may still hold. */
const OLD_REST = (/** @type {string} */ date) => AL(date, 'A. Smith', { value: 'RD', type: 'correction', createdAt: { seconds: 1 } });
/** What the shared cache holds for that member's day. */
const held = (/** @type {string} */ date, member = 'A. Smith') => rosterOverridesCache.get(`${member}|${date}`)?.value;
const OFFLINE = () => Object.assign(new Error('offline'), { code: 'unavailable' });
const DENIED  = () => Object.assign(new Error('denied'), { code: 'permission-denied' });

// EVERY query this module builds, as it was built: what was ASKED FOR, not only what came back.
/** @type {string[]} */
let collections = [];
/** @type {Array<{ collection: string|null, wheres: Array<[string, string, any]> }>} */
let queries = [];

mock.module('../firebase-client.js', {
    namedExports: {
        db:         {},
        collection: (/** @type {any} */ _db, /** @type {any} */ name) => { collections.push(name); return { _collection: name }; },
        query:      (/** @type {any} */ ...args) => {
            const coll = args.find(a => a && a._collection)?._collection ?? null;
            queries.push({ collection: coll, wheres: args.filter(a => Array.isArray(a?._where)).map(a => a._where) });
            return args;
        },
        where:      (/** @type {any} */ f, /** @type {any} */ op, /** @type {any} */ v) => ({ _where: [f, op, v] }),
        getDocs:    async () => {
            if (_getDocsThrows) throw new Error('simulated Firestore fetch failure');
            const docs = _mockDocs;   // captured at ISSUE — a later test mutation must not reach it
            const fromCache = _getDocsFromCacheFlag;   // …and so is who answers: a parked read keeps the answer it was issued with
            if (_deferGetDocs) await new Promise((res, rej) => _releases.push((/** @type {any} */ err) => err ? rej(err) : res(undefined)));
            return { size: docs.length, forEach: cb => docs.forEach(cb), metadata: { fromCache } };
        },
        // Phase 1 of the two-phase load (AUTH_AND_SESSIONS.md → "The two-phase load (E1)"). An EMPTY cache unless a test fills it.
        getDocsFromCache: async (/** @type {any} */ q) => {
            _cacheQueries.push(q);
            if (_cacheThrows) throw new Error('simulated cache miss');
            const docs = _mockCacheDocs;
            if (_deferCacheDocs) await new Promise(r => _cacheReleases.push(() => r(undefined)));
            return { size: docs.length, empty: docs.length === 0, forEach: cb => docs.forEach(cb) };
        },
        COLLECTIONS: { overrides: 'overrides' },
    },
});
// The shipped module (`?real` is another URL, so not intercepted), with the pattern a seam: a test decides who was due.
const realRosterData = await import('../roster-data.js?real');
mock.module('../roster-data.js', {
    namedExports: {
        ...realRosterData,
        getBaseShift: (...args) => _getBaseShiftFn(...args),
        getPatternShift: (...args) => _getPatternShiftFn(...args),
        CONFIG:       { MIN_YEAR: 2024, MAX_YEAR: 2030 },
        teamMembers:  [],
    },
});

// Not `_initialFetchInProgress`: destructured it would be a copy, so it is read as the live binding, `overrides._…`.
const overrides = await import('../calendar-overrides.js');
const {
    rosterOverridesCache, setInitialFetchInProgress, addFetchedMonths, clearFetchedMonth,
    _monthSlices, fetchOverridesForRange, fetchOverridesForRangeFromCache,
    ensureOverridesCached, getShiftTypesInMonth, releaseStaleMonths, oweRecheck, SERVED_FROM_CACHE,
    READ_SUPERSEDED, issueReadTicket, answerStillWanted, setOverrideAccessLostHandler,
    releaseFirstLoadMonths, monthAnsweredAt, hasOverrideAccess,
} = overrides;
// THE ONE WRITE of whether access is held, as the access layer opens and shuts it.
const { setCalendarAccess } = await import('../calendar-access-state.js');
// The REAL knowledge module: this suite is where a read's outcome becomes a claim about a month.
const { monthKey, knowledgeOf, noteKnowledge, decideDisplay, forget: forgetKnowledge } = await import('../calendar-data-state.js');
const { initInitialFetch } = await import('../calendar-initial-fetch.js');

// THIS DEVICE'S RECORD OF THE MONTHS IT HAS READ WHOLE (`WHOLE_MONTHS`). A device with no record names no month (owner
// decision), so a test about a SAVED COPY says which months this device once read whole: `holdWhole`.
const WHOLE = 'myb_cal_whole_months';
const { store: _storage } = installMemoryStorage();
/** @param {...string} keys */
const holdWhole = (...keys) => { _storage.set(WHOLE, JSON.stringify([...new Set([...wholeMonths(), ...keys])])); };
const wholeMonths = () => JSON.parse(_storage.get(WHOLE) ?? '[]');

/** A page just granted access: nothing cached, claimed, known, parked or recorded, and every read answered at once. */
function fresh() {
    _mockDocs = []; _mockCacheDocs = []; _getDocsThrows = false; _getDocsFromCacheFlag = false; _cacheThrows = false;
    _deferGetDocs = false; _releases.length = 0; _deferCacheDocs = false; _cacheReleases.length = 0;
    collections = []; queries = []; _cacheQueries = [];
    _getBaseShiftFn = () => 'RD'; _getPatternShiftFn = () => 'RD';
    rosterOverridesCache.clear(); _storage.clear();
    setInitialFetchInProgress(false);
    forgetKnowledge();
    setCalendarAccess(true);   // a grant: no month claimed, owned or owed
}
beforeEach(fresh);

// monthKey

describe('monthKey', () => {
    test('formats year/month as YYYY-MM with zero-padding', () => {
        assert.equal(monthKey(2026, 0),  '2026-01');
        assert.equal(monthKey(2026, 11), '2026-12');
        assert.equal(monthKey(2026, 5),  '2026-06');
        assert.equal(monthKey(2024, 8),  '2024-09');
    });
});

test('a claimed month is not fetched again until clearFetchedMonth releases it', async () => {
    const key = monthKey(2099, 6);   // '2099-07'
    let fetches = 0;
    addFetchedMonths([key]);
    _mockDocs = [AL('2099-07-01')];
    await ensureOverridesCached(2099, 6, () => { fetches++; });
    assert.deepEqual([fetches, held('2099-07-01')], [0, undefined]);
    clearFetchedMonth(key);
    await ensureOverridesCached(2099, 6, () => { fetches++; });
    assert.deepEqual([fetches, held('2099-07-01')], [1, 'AL']);
});

// WHAT WAS ACTUALLY ASKED FOR. An UNBOUNDED read is silent, and the expensive one: the per-month slice below `getDocs`
// keeps the cache and the grid correct, while the app asks Firestore for every override it has ever held on each month
// navigation. A read too TIGHT loses overrides off the end of the month. (The member scope: calendar-access-gate.test.mjs.)
describe('the QUESTION, not the answer — every read is bounded to the range it was asked for', () => {
    const bounds = (/** @type {string} */ from, /** @type {string} */ to) => [['date', '>=', from], ['date', '<=', to]];

    test('the authoritative read asks for the overrides collection, and only the range', async () => {
        await fetchOverridesForRange('2026-06-01', '2026-06-30');
        assert.deepEqual(collections, ['overrides'], 'the read went to another collection');
        assert.equal(queries.length, 1, 'one read, one query');
        assert.deepEqual(queries[0].wheres, bounds('2026-06-01', '2026-06-30'), 'the server read was not bounded to the range it was handed');
    });

    test('the CACHE read carries the same bounds — it is the same range, without the network', async () => {
        await fetchOverridesForRangeFromCache('2026-06-01', '2026-06-30');
        assert.deepEqual(collections, ['overrides']);
        assert.deepEqual(queries[0].wheres, bounds('2026-06-01', '2026-06-30'), 'the local cache read was unbounded — it deserialises the whole collection out of IndexedDB');
    });

    test('a different month asks a different question — the bounds are the argument, not a constant', async () => {
        await ensureOverridesCached(2027, 1, () => {});      // February 2027
        assert.equal(queries.length, 1);
        assert.deepEqual(queries[0].wheres, bounds('2027-02-01', '2027-02-28'), 'the month asked for is not the month the caller named');
    });

    test('the range spans WHOLE months — a 3-month fetch is one query, first to last', async () => {
        await fetchOverridesForRange('2026-05-01', '2026-07-31');
        assert.equal(queries.length, 1, 'a multi-month range was split into separate reads');
        assert.deepEqual(queries[0].wheres, bounds('2026-05-01', '2026-07-31'));
    });
});

// fetchOverridesForRange — duplicate resolution

describe('fetchOverridesForRange duplicate resolution', () => {
    test('a manual entry beats roster_import in either order; within one source the newer createdAt wins', async () => {
        const doc = (/** @type {string} */ id, /** @type {string} */ name, /** @type {string} */ date, /** @type {string} */ value,
            /** @type {string} */ source, /** @type {number} */ seconds) =>
            makeDoc(id, { memberName: name, date, value, type: 'shift', source, note: '', createdAt: { seconds } });
        const cases = /** @type {const} */ ([
            ['roster_import followed by manual — manual wins', 'A. Smith', '2026-06-01', '10:00-18:00',
                [['09:00-17:00', 'roster_import', 1000], ['10:00-18:00', 'manual', 2000]]],
            ['manual followed by roster_import — manual still wins regardless of order', 'A. Smith', '2026-06-02', '10:00-18:00',
                [['10:00-18:00', 'manual', 2000], ['09:00-17:00', 'roster_import', 1000]]],
            ['two manual entries — newer createdAt wins', 'A. Smith', '2026-06-03', '09:00-17:00',
                [['07:00-15:00', 'manual', 1000], ['09:00-17:00', 'manual', 2000]]],
            ['two roster_import entries — newer createdAt wins', 'B. Jones', '2026-06-04', '06:00-14:00',
                [['06:00-14:00', 'roster_import', 3000], ['08:00-16:00', 'roster_import', 1000]]],
        ]);
        for (const [label, name, date, want, rows] of cases) {
            _mockDocs = rows.map(([value, source, seconds], i) => doc(`id${i + 1}`, name, date, value, source, seconds));
            await fetchOverridesForRange(date, '2026-06-30');
            assert.equal(rosterOverridesCache.get(`${name}|${date}`)?.value, want, label);
        }
    });

    test('skips documents with missing required fields', async () => {
        _mockDocs = [makeDoc('bad', { memberName: 'A. Smith', date: '2026-06-05' /* missing value */ })];
        await fetchOverridesForRange('2026-06-05', '2026-06-30');
        assert.equal(held('2026-06-05'), undefined);
    });
});

// getShiftTypesInMonth. Uses unique member names per test to bypass the internal shiftTypesMonthCache (keyed
// "memberName|year|month") and ensure each test computes fresh.

describe('getShiftTypesInMonth', () => {
    const lights = (/** @type {string} */ name, /** @type {number} */ year, /** @type {number} */ month, /** @type {string} */ key) => getShiftTypesInMonth({ name }, year, month).has(key);
    const saved = (/** @type {string} */ name, /** @type {string} */ date, /** @type {string} */ type, /** @type {string} */ value) => rosterOverridesCache.set(`${name}|${date}`, { type, value, source: 'manual' });

    test('Christmas leave lights AL in December 2026, where nothing is recorded', () => {
        // A rest day for everybody by `getBaseShift`; a member whose PATTERN had them at work is on leave there.
        _getPatternShiftFn = () => '06:00-14:00';
        assert.equal(lights('XmasDue', 2026, 11, 'AL'), true);
        _getPatternShiftFn = () => 'RD';
        assert.equal(lights('XmasRest', 2026, 11, 'AL'), false);
        // …and before 2026 the days stay Rest, as they always were.
        _getPatternShiftFn = () => '06:00-14:00';
        assert.equal(lights('Xmas2025', 2025, 11, 'AL'), false);
    });

    test('a Spare turn saved on Boxing Day does not light Spare — the grid never draws one at Christmas', () => {
        // The only Spare in the month is the suppressed one.
        saved('BoxingSpare', '2026-12-26', 'spare_shift', 'SPARE');
        assert.equal(lights('BoxingSpare', 2026, 11, 'SPARE'), false);
        // …and the same record on an ordinary day does light it, so the case above is about the date.
        saved('OrdinarySpare', '2026-12-22', 'spare_shift', 'SPARE');
        assert.equal(lights('OrdinarySpare', 2026, 11, 'SPARE'), true);
    });

    test('returns empty set when all days are RD with no overrides', () => {
        const types = getShiftTypesInMonth({ name: 'NoOverride' }, 2025, 1);
        assert.equal(types.size, 0);
    });

    test('a changed night lights NIGHT; an evening turn, or a night worked as RDW, does not', () => {
        _getBaseShiftFn = () => '14:00-22:00';
        saved('NightCea', '2025-01-02', 'shift', '22:00-06:30');
        assert.equal(lights('NightCea', 2025, 0, 'NIGHT'), true);
        assert.equal(lights('EveningOnly', 2025, 0, 'NIGHT'), false, '14:00-22:00 starts before 21:00');
        saved('NightRdw', '2025-01-04', 'rdw', '22:00-06:30');
        assert.equal(lights('NightRdw', 2025, 0, 'NIGHT'), false, 'an RDW night is drawn as RDW');
    });

    test('each recorded kind lights its key on a weekday the member was due at work (2025-01-02, a Thursday)', () => {
        _getBaseShiftFn = () => '06:00-14:00';
        for (const [name, type, value, key] of [
            ['ALTest', 'annual_leave', 'AL', 'AL'], ['SpareTest', 'spare_shift', 'SPARE', 'SPARE'],
            ['RdwTest', 'rdw', 'RDW', 'RDW'], ['SickWeekday', 'sick', 'SICK', 'SICK'], ['TrainingTest', 'other', 'TRG', 'OTHER'],
        ]) {
            saved(name, '2025-01-02', type, value);
            assert.equal(lights(name, 2025, 0, key), true, `${type} did not light ${key}`);
        }
    });

    // The member's own stored copy, drawn before the live answer (CALENDAR_DATA.md 17): its key is read from the copy
    // the grid draws, and never kept — the live month must not open on what the copy said.
    test('a month drawn from the stored copy is read from the copy, and leaves nothing behind for the live month', () => {
        _getBaseShiftFn = () => '06:00-14:00';
        const member = { name: 'CopyReader' };
        saved('CopyReader', '2025-01-03', 'rdw', 'RDW');
        const copy = new Map([['2025-01-02', { type: 'annual_leave', value: 'AL', source: 'manual' }]]);
        const drawn = () => [...getShiftTypesInMonth(member, 2025, 0, copy)];
        assert.deepEqual(drawn(), ['AL'], 'the key is of the copy on screen, not of the live cache behind it');
        assert.deepEqual([...getShiftTypesInMonth(member, 2025, 0)], ['RDW'], 'the live month opened on the copy\'s key');
        assert.deepEqual(drawn(), ['AL'], 'nor does the copy take the live month\'s');
    });

    test('a kind recorded only on the month\'s first or last day lights its key, and a neighbouring month\'s day does not', () => {
        _getBaseShiftFn = () => '06:00-14:00';
        for (const [name, date] of [['FirstDay', '2025-01-01'], ['LastDay', '2025-01-31'], ['LastOfFeb', '2025-02-28'],
                                    ['DayBefore', '2024-12-31'], ['DayAfter', '2025-02-01']]) saved(name, date, 'annual_leave', 'AL');
        assert.equal(lights('FirstDay', 2025, 0, 'AL'), true, 'Wednesday 1 January');
        assert.equal(lights('LastDay', 2025, 0, 'AL'), true, 'Friday 31 January');
        assert.equal(lights('LastOfFeb', 2025, 1, 'AL'), true, 'Friday 28 February, a shorter month\'s last day');
        assert.equal(lights('DayBefore', 2025, 0, 'AL'), false, '31 December is not January\'s');
        assert.equal(lights('DayAfter', 2025, 0, 'AL'), false, '1 February is not January\'s');
    });

    // @guards day-shown-sunday, day-shown-before-start
    test('a record the grid does not draw lights nothing: an absence on a Sunday or a rest day, anything before the start date', () => {
        // Each is the grid's own suppression, through the shared `dayShown` (the Sunday rule's layer 5).
        _getBaseShiftFn = (/** @type {any} */ _m, /** @type {Date} */ d) => (d.getDate() === 2 ? 'RD' : '06:00-14:00');
        saved('SickSunday', '2025-01-05', 'sick', 'SICK');   // a Sunday
        assert.equal(lights('SickSunday', 2025, 0, 'SICK'), false, 'an absence on a Sunday');
        saved('SickRd', '2025-01-02', 'sick', 'SICK');       // a rest day here
        assert.equal(lights('SickRd', 2025, 0, 'SICK'), false, 'an absence on a rest day');
        saved('Joiner', '2025-01-15', 'annual_leave', 'AL');
        assert.equal(getShiftTypesInMonth({ name: 'Joiner', startDate: new Date(2025, 1, 1) }, 2025, 0).has('AL'), false,
            'leave before the member started');
    });
});

describe('fetchOverridesForRange deletion reconciliation', () => {
    test('an entry in the range whose document has gone is EVICTED; one still there, and one outside the range, are kept', async () => {
        for (const date of ['2026-05-20', '2026-06-10', '2026-06-12']) rosterOverridesCache.set(`A. Smith|${date}`, AL(date).data());
        _mockDocs = [AL('2026-06-12')];   // the 10th was deleted elsewhere
        await fetchOverridesForRange('2026-06-01', '2026-06-30');
        assert.deepEqual([held('2026-05-20'), held('2026-06-10'), held('2026-06-12')], ['AL', undefined, 'AL']);
    });

    test('a MALFORMED doc in the snapshot does not protect its cached entry (server copy is broken)', async () => {
        rosterOverridesCache.set('A. Smith|2026-06-15', AL('2026-06-15').data());
        _mockDocs = [makeDoc('bad', { memberName: 'A. Smith', date: '2026-06-15' /* value missing → skipped */ })];
        await fetchOverridesForRange('2026-06-01', '2026-06-30');
        assert.equal(held('2026-06-15'), undefined);
    });
});

// WHO OWNS A MONTH'S CACHE ENTRY. `reconcileRangeIntoCache` EVICTS what its snapshot omits, so a stale snapshot landing
// after a fresh one silently removed the fresh data: the screen correct at that instant and wrong on the next render.
// A partial month keeps the range's ends: were the parts more or less than the whole, slicing would change what is evicted.
test('_monthSlices splits a range into whole months, clamped to the range, across a year', () => {
    const slices = (/** @type {string} */ from, /** @type {string} */ to) => _monthSlices(from, to).map(s => `${s.key} ${s.from} ${s.to}`);
    assert.deepEqual(slices('2035-01-01', '2035-03-31'), ['2035-01 2035-01-01 2035-01-31', '2035-02 2035-02-01 2035-02-28', '2035-03 2035-03-01 2035-03-31']);
    assert.deepEqual(slices('2035-01-10', '2035-02-05'), ['2035-01 2035-01-10 2035-01-31', '2035-02 2035-02-01 2035-02-05']);
    assert.deepEqual(slices('2035-05-04', '2035-05-04'), ['2035-05 2035-05-04 2035-05-04']);
    assert.deepEqual(slices('2035-12-01', '2036-01-31'), ['2035-12 2035-12-01 2035-12-31', '2036-01 2036-01-01 2036-01-31']);
});

describe('a late, superseded read must not write', () => {
    test('the exact reported sequence: A issued, B issued, B lands, A lands stale', async () => {
        _deferGetDocs = true;
        // A sees an EMPTY snapshot (its read left the server before the leave was booked).
        _mockDocs = [];
        const pA = fetchOverridesForRange('2035-03-01', '2035-03-31');
        await _tick();
        // B sees the current one.
        _mockDocs = [AL('2035-03-10')];
        const pB = fetchOverridesForRange('2035-03-01', '2035-03-31');
        await _tick();
        assert.equal(_releases.length, 2, 'both reads must be in flight before either lands');

        _releases[1](); await pB;   // the newer read lands FIRST
        assert.equal(held('2035-03-10'), 'AL');

        _releases[0](); await pA;   // …and the older one lands after it
        assert.equal(held('2035-03-10'), 'AL',
            'the stale snapshot evicted the newer read\'s data — this is the regression');
    });

    test('the ORDINARY order still applies both, newest last', async () => {
        // The guard must not become "first write wins", which would be the same bug reversed.
        _deferGetDocs = true;
        _mockDocs = [];
        const pA = fetchOverridesForRange('2035-04-01', '2035-04-30');
        await _tick();
        _mockDocs = [AL('2035-04-10')];
        const pB = fetchOverridesForRange('2035-04-01', '2035-04-30');
        await _tick();

        _releases[0](); await pA;   // older lands first — nothing to see
        assert.equal(held('2035-04-10'), undefined);
        _releases[1](); await pB;   // newer lands after, and MUST be applied
        assert.equal(held('2035-04-10'), 'AL',
            'a newer read landing later must still write — ownership orders, it does not freeze');
    });

    test('a month superseded for ONE month still writes the others', async () => {
        // A three-month boot read beaten for its middle month still holds the only data anybody has for the outer two.
        _deferGetDocs = true;
        _mockDocs = [AL('2035-06-10'), AL('2035-07-10'), AL('2035-08-10')];
        const pWide = fetchOverridesForRange('2035-06-01', '2035-08-31');
        await _tick();
        _mockDocs = [];   // July is now genuinely empty — the newer read for July alone
        const pJuly = fetchOverridesForRange('2035-07-01', '2035-07-31');
        await _tick();

        _releases[1](); await pJuly;    // newer, July only
        _releases[0](); await pWide;    // older, all three — must apply to June and August ONLY

        assert.equal(held('2035-06-10'), 'AL', 'June is unopposed');
        assert.equal(held('2035-08-10'), 'AL', 'August is unopposed');
        assert.equal(held('2035-07-10'), undefined,
            'July was answered by a newer read and must not be overwritten by the older one');
    });

    test('a local-cache snapshot never writes a month a server read already owns', async () => {
        // Additive merging cannot evict, but it stores every winner it is handed, unranked against what is cached.
        _mockDocs = [AL('2035-09-10')];
        await fetchOverridesForRange('2035-09-01', '2035-09-30');
        assert.equal(held('2035-09-10'), 'AL');

        _mockCacheDocs = [OLD_REST('2035-09-10')];
        const changed = await fetchOverridesForRangeFromCache('2035-09-01', '2035-09-30');
        assert.equal(changed, false, 'nothing should have been written');
        assert.equal(held('2035-09-10'), 'AL',
            'a cache snapshot overwrote an authoritative answer');
    });

    test('a month read the CACHE answered never writes a month a server read already owns', async () => {
        // On a dead signal `getDocs` resolves from this device's cache, and that branch merges what it is handed.
        _mockDocs = [AL('2035-11-10')];
        await fetchOverridesForRange('2035-11-01', '2035-11-30');
        assert.equal(held('2035-11-10'), 'AL');

        _getDocsFromCacheFlag = true;
        _mockDocs = [OLD_REST('2035-11-10')];
        await assert.rejects(() => fetchOverridesForRange('2035-11-01', '2035-11-30'),
            (/** @type {any} */ e) => e.code === SERVED_FROM_CACHE, 'guard: this read must take the cache-served branch');
        assert.equal(held('2035-11-10'), 'AL',
            'a cache-served answer overwrote what the server had already said for the month');
    });
});

// A month fetched once must not stay fetched for the life of the page, or a resumed iPhone app shows the morning's roster
// as current hours later. `releaseStaleMonths` is what the page calls on resume.
const HOUR = 3_600_000;
describe('a settled month is re-read once it is old', () => {
    test('a month older than the limit is released, and the next render reads it again', async () => {
        let renders = 0;
        await ensureOverridesCached(2041, 2, () => { renders++; });
        await ensureOverridesCached(2041, 2, () => { renders++; });
        assert.equal(renders, 1, 'while fresh, the claim stands');
        assert.ok(releaseStaleMonths(HOUR, Date.now() + 2 * HOUR).includes('2041-03'));
        await ensureOverridesCached(2041, 2, () => { renders++; });
        assert.equal(renders, 2, 'released, so the resume render re-reads it');
    });

    // What a back/forward-cache restore asks for (calendar-initial-fetch.js): every settled month,
    // however fresh, because the page it came back from may have just written one.
    test('an age limit of 0 releases a month read a moment ago, and the next render reads it again', async () => {
        let renders = 0;
        await ensureOverridesCached(2045, 2, () => { renders++; });
        const readAt = Date.now();
        assert.ok(!releaseStaleMonths(10 * 60_000, readAt + 3 * 60_000).includes('2045-03'), 'premise: three minutes on, the ten-minute rule keeps it');
        assert.ok(releaseStaleMonths(0, readAt).includes('2045-03'), 'a month settled this instant was kept');
        await ensureOverridesCached(2045, 2, () => { renders++; });
        assert.equal(renders, 2, 'released, so the render after the restore re-reads it');
    });

    test('while the first load is out its own months are kept, claimed or owed a re-check, and any other month ages as usual', () => {
        const later = Date.now() + 10 * HOUR;
        addFetchedMonths(['2044-03', '2044-08']);
        setInitialFetchInProgress(true, ['2044-03', '2044-04']);
        for (const key of ['2044-04', '2044-09']) noteKnowledge(key, 'cached');   // a saved copy is what is owed one
        oweRecheck(['2044-04', '2044-09']);
        assert.deepEqual(releaseStaleMonths(0, later).sort(), ['2044-08', '2044-09'], 'the load’s own two wait for it');
        setInitialFetchInProgress(false);
        assert.deepEqual(releaseStaleMonths(0, later).sort(), ['2044-03', '2044-04'], 'and once it settles, they age like any other');
    });
});

// A re-lock and a fresh sign-in must not come back to months still CLAIMED by the old grant: every read is a no-op against
// that claim, every month stands on "Checking this month", and Try again cannot win.
describe('a GRANT is a fresh start', () => {
    test('re-granting access releases months claimed before it was lost', async () => {
        let renders = 0;
        await ensureOverridesCached(2031, 4, () => { renders++; });   // claims 2031-05
        assert.equal(renders, 1, 'first read settles and repaints');

        await ensureOverridesCached(2031, 4, () => { renders++; });
        assert.equal(renders, 1, 'a no-op while the claim stands');

        setCalendarAccess(false); setCalendarAccess(true);   // a re-lock and a fresh sign-in
        await ensureOverridesCached(2031, 4, () => { renders++; });
        assert.equal(renders, 2, 'the re-granted session must be able to read the month again');
    });

    test('a shut gate reads nothing at all — whether or not the month was claimed before it shut', async () => {
        let renders = 0;
        await ensureOverridesCached(2032, 4, () => { renders++; });
        setCalendarAccess(false);
        await ensureOverridesCached(2032, 4, () => { renders++; });
        await ensureOverridesCached(2032, 5, () => { renders++; });   // …nor a month nobody has claimed
        assert.equal(renders, 1, 'a shut gate read a month');
    });
});

// A RE-CHECK THAT FAILS. A month read once and re-read later with no signal must not stay `authoritative`, or the morning's
// grid goes on being drawn as current, "As rostered" included, and the "Saved copy — couldn't check for changes" label is
// never reached. The real `ensureOverridesCached` into the real knowledge module: the defect lived between the two.
describe('a re-check that fails keeps the grid as the saved copy, never as current', () => {
    /** The month is read and settled, then old enough for the page's return to release it. */
    async function readThenExpire(/** @type {number} */ year, /** @type {number} */ month, /** @type {Function} */ paint = () => {}) {
        const key = monthKey(year, month);
        _mockDocs = [AL(`${key}-10`)];
        await ensureOverridesCached(year, month, paint);
        assert.equal(knowledgeOf(key), 'authoritative', 'premise: the first read settled');
        assert.ok(releaseStaleMonths(HOUR, Date.now() + 2 * HOUR).includes(key), 'premise: old enough to be re-read');
        return key;
    }

    test('the re-read is answered by the offline CACHE: the saved copy, the leave kept, one repaint', async () => {
        let paints = 0;
        const key = await readThenExpire(2051, 2, () => { paints++; });
        _getDocsFromCacheFlag = true; _mockDocs = [];   // no signal: an empty subset from this device's cache
        await ensureOverridesCached(2051, 2, () => { paints++; });
        assert.equal(knowledgeOf(key), 'cached', 'the month is no longer current');
        assert.equal(decideDisplay(knowledgeOf(key)), 'stale', 'the grid is kept — as the labelled saved copy');
        assert.equal(held('2051-03-10'), 'AL', 'and the leave already held is still there');
        assert.equal(paints, 2, 'the failure repaints once, or the label never reaches the screen');
    });

    test('the network REJECTS the re-read: the same saved copy, not the failure panel', async () => {
        const key = await readThenExpire(2052, 2);
        _getDocsThrows = true;
        await ensureOverridesCached(2052, 2, () => {});
        assert.equal(knowledgeOf(key), 'cached');
        assert.equal(held('2052-03-10'), 'AL');
    });

    test('the next read that succeeds makes the month current again', async () => {
        const key = await readThenExpire(2053, 2);
        _getDocsThrows = true;
        await ensureOverridesCached(2053, 2, () => {});
        assert.equal(knowledgeOf(key), 'cached', 'premise: the re-check failed');
        _getDocsThrows = false; _mockDocs = [];
        let paints = 0;
        await ensureOverridesCached(2053, 2, () => { paints++; });
        assert.equal(knowledgeOf(key), 'authoritative');
        assert.equal(paints, 1, 'and the grid is redrawn without its label');
        assert.equal(held('2053-03-10'), undefined, 'the server\'s answer is applied: the leave was cancelled meanwhile');
    });

    test('a failure OLDER than the latest answer does not un-confirm it', async () => {
        // The re-read is slow; another read (the chip's retry covers the same month) is issued after it and lands first.
        const key = await readThenExpire(2054, 2);
        _deferGetDocs = true;
        const slow = ensureOverridesCached(2054, 2, () => {});
        await _tick();
        assert.equal(_releases.length, 1, 'premise: the re-read is out');
        _deferGetDocs = false;
        _mockDocs = [AL('2054-03-12')];
        await fetchOverridesForRange('2054-03-01', '2054-03-31');   // newer, and it lands
        _releases[0](new Error('simulated: the slow read fails'));
        await slow;
        assert.equal(knowledgeOf(key), 'authoritative', 'a superseded failure walked a freshly confirmed month backwards');
        assert.equal(held('2054-03-12'), 'AL');
    });

    test('…and when it has spent the one repaint, the NEXT failure still takes "current" away on screen', async () => {
        // The superseded failure above records nothing, but it releases the month and spends its ONE failure repaint, whose
        // render re-reads the month. When that fails too it is the newest news, and needs a repaint of its own to say so.
        const key = await readThenExpire(2060, 2);
        _deferGetDocs = true;
        let paints = 0;
        const slow = ensureOverridesCached(2060, 2, () => { paints++; });
        await _tick();
        assert.equal(_releases.length, 1, 'premise: the re-read is out');
        _deferGetDocs = false;
        _mockDocs = [AL('2060-03-12')];
        await fetchOverridesForRange('2060-03-01', '2060-03-31');   // newer, and it lands
        _getDocsThrows = true;                                       // the signal is still poor
        _releases[0](new Error('simulated: the slow read fails'));
        await slow;
        assert.equal(knowledgeOf(key), 'authoritative', 'premise: the superseded failure was old news');
        assert.equal(paints, 1, 'premise: it repainted, and released the month for a re-read');
        await ensureOverridesCached(2060, 2, () => { paints++; });   // that repaint's render: the re-read, which fails
        assert.equal(knowledgeOf(key), 'cached', 'premise: the newest check failed, so the month is not current');
        assert.equal(paints, 2, 'the failure that took "current" away was never drawn — the month stayed on screen as current');
    });

    test('a failure that changes nothing is still told only once — the repaint cannot become a loop', async () => {
        const key = await readThenExpire(2061, 2);
        _getDocsThrows = true;
        let paints = 0;
        await ensureOverridesCached(2061, 2, () => { paints++; });   // authoritative → cached: told
        await ensureOverridesCached(2061, 2, () => { paints++; });   // cached → cached: not told again
        await ensureOverridesCached(2061, 2, () => { paints++; });
        assert.equal(knowledgeOf(key), 'cached');
        assert.equal(paints, 1, 'failures that change nothing repainted again — the fetch↔render loop');
    });

    test('"Try again" while still offline gives the saved copy back, not the failure panel', async () => {
        // The page's retry forgets the month first, so the press visibly does something.
        const key = await readThenExpire(2055, 2);
        _getDocsThrows = true;
        await ensureOverridesCached(2055, 2, () => {});
        clearFetchedMonth(key); forgetKnowledge(key);            // what retryMonth does (calendar-app.js)
        assert.equal(knowledgeOf(key), 'unknown', 'premise: forgotten for the retry');
        let paints = 0;
        await ensureOverridesCached(2055, 2, () => { paints++; });
        assert.equal(knowledgeOf(key), 'cached', 'the server\'s earlier answer is still in hand');
        assert.equal(paints, 1, 'and the retry reports its outcome');
    });

    test('a month this device has NEVER read fails as a failure: no copy to label, nothing to re-check on return', async () => {
        // `cached` would draw the bare base roster under a label saying it was once checked, and a re-check on every
        // return to the page would stand beside a sync chip that goes on saying the load failed.
        _getDocsThrows = true;
        await ensureOverridesCached(2056, 2, () => {});
        assert.equal(knowledgeOf('2056-03'), 'error');
        assert.ok(!releaseStaleMonths(HOUR, Date.now()).includes('2056-03'));
    });

    test('the month is asked for again when the page comes back — however recent the failure', async () => {
        // It is already unclaimed, so any render re-reads it; but nothing renders when a phone is simply picked up again.
        const key = await readThenExpire(2057, 2);
        _getDocsThrows = true;
        await ensureOverridesCached(2057, 2, () => {});
        assert.ok(releaseStaleMonths(HOUR, Date.now()).includes(key), 'owed a re-check on return');
        assert.ok(!releaseStaleMonths(HOUR, Date.now()).includes(key), 'handed back once, not on every return');
        _getDocsThrows = false; _mockDocs = [];
        await ensureOverridesCached(2057, 2, () => {});
        assert.equal(knowledgeOf(key), 'authoritative', 'premise: the re-check worked');
        assert.ok(!releaseStaleMonths(HOUR, Date.now()).includes(key), 'a month that is current again is owed nothing');
    });

    test('the read that re-checks a month settles the debt', async () => {
        const key = await readThenExpire(2059, 2);
        _getDocsThrows = true;
        await ensureOverridesCached(2059, 2, () => {});          // the re-check fails: owed
        _getDocsThrows = false;
        await ensureOverridesCached(2059, 2, () => {});          // and this one is the re-check
        clearFetchedMonth(key);                                  // Try again, pressed after: the month is unclaimed…
        assert.ok(!releaseStaleMonths(HOUR, Date.now()).includes(key), '…and is not handed back for a debt already paid');
    });

    // The copy need not be the SERVER's: a phone opened in a signal gap draws the month from this device's cache.
    test('a month whose FIRST check failed over this device\'s own copy is owed a re-check too', async () => {
        holdWhole('2068-03');   // read whole online once, so the cache's rows are this device's copy
        _getDocsFromCacheFlag = true; _mockDocs = [AL('2068-03-10')];   // no signal: the device's cache answers
        await ensureOverridesCached(2068, 2, () => {});
        const key = monthKey(2068, 2);
        assert.equal(knowledgeOf(key), 'cached', 'premise: drawn as the saved copy');
        assert.ok(releaseStaleMonths(HOUR, Date.now()).includes(key),
            'a phone picked up once the signal was back never asked for the month again');
    });

    test('the first load owes a re-check only to its months that hold a copy (oweRecheck)', () => {
        noteKnowledge('2069-01', 'cached'); noteKnowledge('2069-02', 'error');
        oweRecheck(['2069-01', '2069-02', '2069-03']);
        assert.deepEqual(releaseStaleMonths(HOUR, Date.now()), ['2069-01'], 'a month with no copy keeps its failure panel and Try again');
    });
});

// AN ANSWER BELONGS TO THE GRANT THAT ASKED. The gate is checked when a read is ISSUED, and a read takes time: committed all
// the same once access had been lost (or lost and granted again), it wrote rows behind the lock card and marked a month
// current over the new grant's own failed read.
describe('an answer belongs to the grant that asked for it', () => {
    test('the reported sequence: A is out, access is lost and regained, the new read FAILS, then A lands', async () => {
        const key = monthKey(2061, 2);
        _deferGetDocs = true; _mockDocs = [AL('2061-03-10')];
        let paintsA = 0;
        const a = ensureOverridesCached(2061, 2, () => { paintsA++; });
        await _tick();
        assert.equal(_releases.length, 1, 'premise: A is out');
        setCalendarAccess(false); setCalendarAccess(true);   // re-locked (the shut forgets), then a fresh sign-in
        _deferGetDocs = false; _getDocsThrows = true;
        await ensureOverridesCached(2061, 2, () => {});
        assert.equal(knowledgeOf(key), 'error', 'premise: the new grant\'s own read failed');

        _releases[0](); await a;
        assert.equal(knowledgeOf(key), 'error', 'the earlier grant\'s answer marked the month current over a failed check');
        assert.equal(held('2061-03-10'), undefined, 'and wrote its rows');
        assert.equal(paintsA, 0, 'and repainted for a session that had gone');
    });

    test('A lands while the Calendar is still LOCKED: nothing written, nothing known, nothing painted', async () => {
        const key = monthKey(2062, 2);
        _deferGetDocs = true; _mockDocs = [AL('2062-03-10')];
        let paints = 0;
        const a = ensureOverridesCached(2062, 2, () => { paints++; });
        await _tick();
        setCalendarAccess(false);   // access lost — and nobody has signed in again
        _releases[0](); await a;
        assert.equal(rosterOverridesCache.size, 0, 'rows were written behind the lock card');
        assert.equal(knowledgeOf(key), 'unknown', 'a discarded answer is not a failure either — it is nothing');
        assert.equal(paints, 0);

        // And the claim it held does not strand the next grant: the month is read again, and lands.
        _deferGetDocs = false;
        setCalendarAccess(true);
        await ensureOverridesCached(2062, 2, () => { paints++; });
        assert.equal(knowledgeOf(key), 'authoritative');
        assert.equal(paints, 1);
    });

    test('a discarded answer is REPORTED as discarded, so no caller can record it as a success', async () => {
        // The first load and the chip's retry call this directly, and mark their months current when it returns.
        _deferGetDocs = true; _mockDocs = [AL('2063-03-10')];
        const read = fetchOverridesForRange('2063-03-01', '2063-03-31');
        await _tick();
        setCalendarAccess(false);
        _releases[0]();
        await assert.rejects(read, (/** @type {any} */ e) => e.code === READ_SUPERSEDED);
        assert.equal(rosterOverridesCache.size, 0);
    });

    test('an answer the CACHE gave is discarded the same way — that branch merges too', async () => {
        _deferGetDocs = true; _getDocsFromCacheFlag = true; _mockDocs = [AL('2064-03-10')];
        const read = fetchOverridesForRange('2064-03-01', '2064-03-31');
        _getDocsFromCacheFlag = false;
        await _tick();
        setCalendarAccess(false);
        _releases[0]();
        await assert.rejects(read, (/** @type {any} */ e) => e.code === READ_SUPERSEDED,
            'guard: discarded BEFORE the cache-served branch, which would have merged the rows and thrown its own code');
        assert.equal(rosterOverridesCache.size, 0);
    });

    test('a local-CACHE read out when the Calendar locks paints nothing', async () => {
        // Invariant 3's read: a cache hit consults no rule, so this refusal is the only one there is.
        _deferCacheDocs = true; _mockCacheDocs = [AL('2065-03-10')];
        /** @type {string[]} */ const months = [];
        const read = fetchOverridesForRangeFromCache('2065-03-01', '2065-03-31', months);
        await _tick();
        assert.equal(_cacheReleases.length, 1, 'premise: the cache read is out');
        setCalendarAccess(false);
        _cacheReleases[0]();
        assert.equal(await read, false, 'it must report that nothing was painted');
        assert.equal(rosterOverridesCache.size, 0, 'yesterday\'s rows were written behind the lock card');
        assert.deepEqual(months, [], 'and no month may be called known on the strength of them');
    });

    test('…nor does one that lands under a NEWER grant', async () => {
        _deferCacheDocs = true; _mockCacheDocs = [AL('2066-03-10')];
        const read = fetchOverridesForRangeFromCache('2066-03-01', '2066-03-31');
        await _tick();
        setCalendarAccess(false); setCalendarAccess(true);
        _cacheReleases[0]();
        assert.equal(await read, false);
        assert.equal(rosterOverridesCache.size, 0);
    });

    test('the check refuses only what outlived its grant — an answer under its own grant is committed', async () => {
        // The guard for the guard: a check that refused everything would pass every test above.
        _deferGetDocs = true; _mockDocs = [AL('2067-03-10')];
        const a = ensureOverridesCached(2067, 2, () => {});
        await _tick();
        _releases[0](); await a;
        assert.equal(knowledgeOf(monthKey(2067, 2)), 'authoritative');
        assert.equal(held('2067-03-10'), 'AL');

        _deferGetDocs = false; _deferCacheDocs = true; _mockCacheDocs = [AL('2068-03-10')];
        const cached = fetchOverridesForRangeFromCache('2068-03-01', '2068-03-31');
        await _tick();
        _cacheReleases[0]();
        assert.equal(await cached, true);
        assert.equal(held('2068-03-10'), 'AL');
    });

    // THE READ TICKET: the one rule every outcome asks. calendar-initial-fetch.test.mjs restates it in its stand-in for
    // this module, so these hold that restatement to the real thing.
    test('the read ticket: wanted under the grant it was issued in, unless the read itself says it was superseded', () => {
        const t = issueReadTicket();
        assert.equal(answerStillWanted(t), true);
        assert.equal(answerStillWanted(t, OFFLINE()), true, 'an ordinary failure is news about the access still held');
        assert.equal(answerStillWanted(t, { code: READ_SUPERSEDED }), false);
        assert.ok(issueReadTicket().seq > t.seq, 'numbered in the order reads are issued');
    });

    // Not once access is shut, before anybody is back in: calendar-access-state.test.mjs ("a read's ticket").
    test('the read ticket: once no, always no — a new grant revives no ticket from before it', () => {
        const t = issueReadTicket();
        setCalendarAccess(false); setCalendarAccess(true);
        assert.equal(answerStillWanted(t), false, 'an old ticket came back to life with the new grant');
        assert.equal(answerStillWanted(issueReadTicket()), true, 'while a ticket of the new grant is wanted');
        const u = issueReadTicket();
        setCalendarAccess(true);   // granted again with no shut between: still a new grant
        assert.equal(answerStillWanted(u), false);
    });

    test('a month read that FAILS after a lock records nothing, repaints nothing and reports no second lock', async () => {
        // Checked against the grant number alone, a read that failed after a lock (nobody yet back in, so the same grant)
        // recorded a failed month, and the next grant drew "Couldn't check this month" while its own read was out.
        const key = monthKey(2071, 2);
        let lost = 0;
        setOverrideAccessLostHandler(() => { lost++; });
        try {
            for (const err of [OFFLINE(), DENIED()]) {
                fresh();
                _deferGetDocs = true;
                let paints = 0;
                const a = ensureOverridesCached(2071, 2, () => { paints++; });
                await _tick();
                setCalendarAccess(false);                  // locked; nobody has signed in again
                _releases[0](err); await a;
                assert.equal(knowledgeOf(key), 'unknown', `${err.code}: a failed month was recorded against the locked Calendar`);
                assert.equal(paints, 0, `${err.code}: a locked Calendar was asked to repaint`);
            }
            assert.equal(lost, 0, 'the lock had already been reported by whoever shut it');

            // …and the next grant reads the month for itself.
            _deferGetDocs = false; setCalendarAccess(true);
            let paints = 0;
            await ensureOverridesCached(2071, 2, () => { paints++; });
            assert.equal(knowledgeOf(key), 'authoritative');
            assert.equal(paints, 1);
        } finally {
            setOverrideAccessLostHandler(null);
        }
    });
});

// A month read the SERVER did not answer. Offline, `getDocs` resolves from this device's cache — a subset, possibly empty —
// and reconciling it as authoritative evicts leave the device already holds and marks the month current.
describe('ensureOverridesCached — a read answered by the offline cache', () => {
    beforeEach(() => { _getDocsFromCacheFlag = true; });

    test('an EMPTY cache answer keeps the leave already held, and the month is not current', async () => {
        holdWhole('2097-03');   // or it is no saved copy for THAT reason, whatever the answer held (1 Jan 2027)
        rosterOverridesCache.set('A. Smith|2097-03-10', AL('2097-03-10').data());
        await ensureOverridesCached(2097, 2, () => {});
        assert.equal(held('2097-03-10'), 'AL', 'absence from a cached subset is not a delete');
        // `error`, exactly (invariant 16): `cached` would draw the base roster under the "saved copy" label.
        assert.equal(knowledgeOf(monthKey(2097, 2)), 'error',
            'a cache answer holding nothing for the month is a failure, not a saved copy');
    });

    // A month the server has answered since is the server's, whatever a wider read's cache still holds of it: the first load's Try again on a dead signal.
    test('a wider read the cache answered never writes over a month the server has answered by itself', async () => {
        _getDocsFromCacheFlag = false; _mockDocs = [AL('2094-05-12')];
        await ensureOverridesCached(2094, 4, () => {});
        assert.equal(held('2094-05-12'), 'AL', 'premise: May is the server\'s');
        _getDocsFromCacheFlag = true;
        const old = AL('2094-05-12'); _mockDocs = [{ ...old, data: () => ({ ...old.data(), type: 'shift', value: '06:20-14:20' }) }];
        await assert.rejects(fetchOverridesForRange('2094-04-01', '2094-06-30'));
        assert.equal(held('2094-05-12'), 'AL', 'a stale row took the place of the newer answer');
    });

    test('a cache answer HOLDING records paints them as the labelled last-known grid, and asks again next time', async () => {
        holdWhole('2096-04');
        _mockDocs = [AL('2096-04-02', 'B. Jones')];
        await ensureOverridesCached(2096, 3, () => {});
        assert.equal(held('2096-04-02', 'B. Jones'), 'AL');
        assert.equal(knowledgeOf(monthKey(2096, 3)), 'cached');
        // Released: the next visit reaches the server, which here answers properly.
        _getDocsFromCacheFlag = false; _mockDocs = [];
        await ensureOverridesCached(2096, 3, () => {});
        assert.equal(knowledgeOf(monthKey(2096, 3)), 'authoritative');
        assert.equal(held('2096-04-02', 'B. Jones'), undefined, 'the SERVER may evict');
    });

    test('a cache answer whose only record is on the FIRST or the LAST day of its month is merged, and is a saved copy', async () => {
        for (const [date, m] of /** @type {Array<[string, number]>} */ ([['2095-06-01', 5], ['2095-07-31', 6]])) {
            holdWhole(monthKey(2095, m));
            _mockDocs = [AL(date)];
            await ensureOverridesCached(2095, m, () => {});
            assert.equal(held(date), 'AL', `leave on ${date} was left out of the saved copy`);
            assert.equal(knowledgeOf(monthKey(2095, m)), 'cached', `a month whose only saved record is on ${date} was called a failure`);
        }
    });
});

// A month's failed read: no partial paint, no cache poisoning. Team Week View deliberately has NO override-load status
// (.claude/rules/calendar.md → Team Week View); the MONTH grid does label a failed re-check (CALENDAR_DATA.md 18).
describe('ensureOverridesCached fetch failure', () => {
    test('a failure reaches the screen ONCE, however often its repaint asks again, and leaves the cache untouched', async () => {
        // The loop is invisible from either end: renderCalendar calls ensureOverridesCached on every render, the catch
        // releases the month so a later navigation can retry it, and the repaint IS a later render. Unguarded that is
        // fetch → fail → paint → fetch against Firestore for as long as the month is on screen.
        rosterOverridesCache.set('A. Smith|2027-01-10', AL('2027-01-10').data());
        _getDocsThrows = true;
        let renders = 0;
        const paint = () => { renders++; };
        await ensureOverridesCached(2098, 5, paint);
        assert.equal(renders, 1, 'the failure has to reach the screen');
        await ensureOverridesCached(2098, 5, paint);   // the repaint's own render, re-fetching
        await ensureOverridesCached(2098, 5, paint);
        assert.equal(renders, 1, 'a month may announce its failure once per claim, not per attempt');
        assert.equal(held('2027-01-10'), 'AL', 'a failed read must not clear what is already held');
    });

    test('clearFetchedMonth re-arms it — a fresh attempt may report its own outcome', async () => {
        // "Try again" goes through clearFetchedMonth: whoever asks for another attempt is told how THAT one went.
        _getDocsThrows = true;
        let renders = 0;
        await ensureOverridesCached(2097, 5, () => { renders++; });
        assert.equal(renders, 1);
        clearFetchedMonth(monthKey(2097, 5));
        await ensureOverridesCached(2097, 5, () => { renders++; });
        assert.equal(renders, 2, 'the re-armed attempt reports its own failure');
    });

});

// Phase 1 of the two-phase load (AUTH_AND_SESSIONS.md → "The two-phase load (E1)"). It MERGES and never EVICTS: a
// local-cache snapshot is a possibly-stale subset, so treating an absent key as a delete would make it a second
// authoritative reconciler racing the server read. And it never throws: a cache miss is the normal first visit.
describe('fetchOverridesForRangeFromCache', () => {
    test('merges what the cache holds, and does NOT evict an in-range day a later snapshot omits', async () => {
        const read = () => fetchOverridesForRangeFromCache('2026-08-01', '2026-08-31');
        _mockCacheDocs = [AL('2026-08-10')];
        assert.equal(await read(), true);
        assert.equal(held('2026-08-10'), 'AL');
        _mockCacheDocs = [AL('2026-08-12', 'B. Jones')];   // a staler snapshot, no longer carrying the 10th
        await read();
        assert.deepEqual([held('2026-08-10'), held('2026-08-12', 'B. Jones')], ['AL', 'AL'],
            'a cache subset must never delete live data — only the server read may evict');
    });

    test('an empty cache, or one that cannot be read, reports no change and never throws', async () => {
        for (const throws of [false, true]) {
            _cacheThrows = throws;
            assert.equal(await fetchOverridesForRangeFromCache('2026-08-01', '2026-08-31'), false);
        }
    });

    // The boot window is three months and the boolean answers for all of them: one cached month must not mark a month this
    // device never loaded as known, drawn from the bare base roster with its leave missing.
    test('it names WHICH months held cached rows', async () => {
        holdWhole('2041-07', '2041-08', '2041-09');   // every month whole: only the rows decide
        _mockCacheDocs = [AL('2041-08-10')];
        const months = /** @type {string[]} */ ([]);
        await fetchOverridesForRangeFromCache('2041-07-01', '2041-09-30', months);
        assert.deepEqual(months, ['2041-08'], 'only the month that held a row is known from the cache');
    });
});

// A SAVED COPY IS A MONTH THIS DEVICE ONCE HELD WHOLE. Offline, the device's Firestore cache answers a range read from every
// document it holds that matches, including the rows the leave panel, Admin and the Pay Calculator read one MEMBER at a
// time: called a saved copy, a month with one member's rows is drawn for everybody, a colleague's leave missing.
describe('a saved copy is only a month this device once held whole', () => {
    test('one member\'s cached rows are not a saved copy, whether the record names another month, is absent, or cannot be read', async () => {
        for (const record of ['["2070-01"]', null, '{"not a list']) {
            fresh();
            if (record !== null) _storage.set(WHOLE, record);
            _mockDocs = _mockCacheDocs = [AL('2070-03-10')];
            /** @type {string[]} */ const months = [];
            await fetchOverridesForRangeFromCache('2070-03-01', '2070-03-31', months);
            assert.deepEqual(months, [], `record ${record}: the first load's cache paint called the month known`);
            _getDocsFromCacheFlag = true;                                  // offline
            await ensureOverridesCached(2070, 2, () => {});
            assert.equal(knowledgeOf('2070-03'), 'error', `record ${record}: one member's rows were called a saved copy of the month for everybody`);
        }
        setCalendarAccess(true); forgetKnowledge(); _getDocsFromCacheFlag = false;
        await ensureOverridesCached(2070, 2, () => {});                    // online: every member's March
        assert.deepEqual(wholeMonths(), ['2070-03'], 'the next whole read did not rewrite the record that could not be read');
    });

    test('a month the Calendar HAS read whole stays a saved copy offline, on a later open', async () => {
        _mockDocs = [AL('2070-04-10'), AL('2070-04-12', 'B. Jones')];
        await ensureOverridesCached(2070, 3, () => {});                 // online: every member's April
        assert.deepEqual(wholeMonths(), ['2070-04'], 'the whole read was not recorded');
        setCalendarAccess(true); forgetKnowledge();                     // a later open: nothing in this page's memory
        /** @type {string[]} */ const months = [];
        _mockCacheDocs = _mockDocs;
        await fetchOverridesForRangeFromCache('2070-04-01', '2070-04-30', months);
        assert.deepEqual(months, ['2070-04'], 'the cache paint refused a month this device holds whole');
        _getDocsFromCacheFlag = true;
        await ensureOverridesCached(2070, 3, () => {});
        assert.equal(knowledgeOf(monthKey(2070, 3)), 'cached', 'offline, the saved copy was refused');
    });

    test('only a WHOLE month a SERVER answered is recorded — not part of one, not a cache answer', async () => {
        await fetchOverridesForRange('2070-05-10', '2070-05-20');
        await fetchOverridesForRange('2070-09-01', '2070-09-20');   // …nor a part that starts on the 1st,
        await fetchOverridesForRange('2070-10-10', '2070-10-31');   // nor one that ends on the last day
        _getDocsFromCacheFlag = true; _mockDocs = [AL('2070-06-10')];
        await ensureOverridesCached(2070, 5, () => {});
        assert.deepEqual(wholeMonths(), [], 'part of a month (May, September, October), or a cache answer (June), was recorded as a whole read');
    });
});

// THE FIRST LOAD: the real calendar-initial-fetch, calendar-overrides and calendar-data-state, with only Firestore faked. The
// header its chip is put in is rebuilt on every render, as `buildCalendarContainer` rebuilds it.
describe('the first load', () => {
    const g = /** @type {any} */ (globalThis);
    const now = new Date(), y = now.getFullYear(), m = now.getMonth(), thisMonth = monthKey(y, m);
    // A month the member navigates to, well outside the first load's three.
    const far = new Date(y, m + 4, 1), farMonth = monthKey(far.getFullYear(), far.getMonth());
    /** @type {any} */ let saved, header;
    /** @type {Function[]} */ let observers = [];
    /** @type {Record<string, Function[]>} */ let listeners = {};
    const rebuildHeader = () => {
        for (const k of header?.kids ?? []) k.isConnected = false;
        header = { kids: /** @type {any[]} */ ([]), appendChild(/** @type {any} */ c) { this.kids.push(c); c.isConnected = true; return c; } };
        for (const cb of [...observers]) cb();
    };
    const chip = () => header.kids.find((/** @type {any} */ k) => k.tag === 'button' && k.isConnected);
    const renderCalendar = () => { rebuildHeader(); if (!overrides._initialFetchInProgress) ensureOverridesCached(y, m, renderCalendar); };
    const start = (more = {}) => initInitialFetch({ isTeamViewMode: () => false, draw: () => {}, authReady: Promise.resolve(), ...more });

    beforeEach(() => {
        saved = { document: g.document, MutationObserver: g.MutationObserver };
        observers = []; header = null; listeners = {};
        g.document = {
            getElementById: () => null,
            querySelector: (/** @type {string} */ sel) => (sel === '.calendar-header' ? header : null),
            createElement: (/** @type {string} */ tag) => ({ tag, type: '', className: '', textContent: '', disabled: false, onclick: null,
                isConnected: false, setAttribute() {}, remove() { this.isConnected = false; }, focus() {} }),
            addEventListener: (/** @type {string} */ type, /** @type {Function} */ fn) => { (listeners[type] ||= []).push(fn); },
            hidden: false, body: { appendChild() {} },
        };
        g.MutationObserver = class {
            /** @param {Function} cb */ constructor(cb) { this.cb = cb; }
            observe() { observers.push(this.cb); }
            disconnect() { observers = observers.filter(c => c !== this.cb); }
        };
        rebuildHeader();
        mock.timers.enable({ apis: ['setTimeout'] });
        _deferGetDocs = true;          // the server's answers land when a test says so
    });
    afterEach(() => { mock.timers.reset(); Object.assign(g, saved); });

    test('ONE cache read, unscoped — every member\'s cached rows are loaded, not one member\'s', async () => {
        _mockCacheDocs = [AL(`${thisMonth}-10`), AL(`${thisMonth}-10`, 'B. Jones')];
        holdWhole(thisMonth);
        assert.equal(await start().cacheSettled, true);
        await _tick(10);
        assert.equal(_cacheQueries.length, 1, 'a boot made more than one cache read');
        const scoped = _cacheQueries[0].filter((/** @type {any} */ a) => Array.isArray(a?._where) && a._where[0] === 'memberName');
        assert.deepEqual(scoped, [], 'the boot\'s cache read was narrowed to one member');
        assert.equal(held(`${thisMonth}-10`, 'B. Jones'), 'AL');
        assert.equal(knowledgeOf(thisMonth), 'cached');
    });

    // `handleAccessLost` (calendar-access.js) is modelled by the one step of it that touches this state, the shut.
    test('losing access through the chip\'s retry forgets what the old grant knew: the new grant\'s failed read is a failure', async () => {
        _mockCacheDocs = [AL(`${thisMonth}-10`)];   // the device holds this month: phase 1 paints it
        holdWhole(thisMonth);
        start({ onAccessLost: () => setCalendarAccess(false) });
        await _tick(30);
        assert.equal(knowledgeOf(thisMonth), 'cached', 'premise: the first load painted the saved copy');
        _releases.shift()?.(OFFLINE());   // …and its server read failed on the network
        await _tick(30);
        assert.ok(chip()?.className.includes('sync-chip-error'), 'premise: the chip offers the retry');

        _mockDocs = [AL(`${farMonth}-10`)];   // the member moves on to a month that loads
        const nav = ensureOverridesCached(far.getFullYear(), far.getMonth(), () => {});
        await _tick(); _releases.shift()?.(); await nav;
        assert.equal(knowledgeOf(farMonth), 'authoritative', 'premise: that month is current');

        chip().onclick();                     // the sign-in has been revoked; somebody presses the chip
        await _tick(30);
        _releases.shift()?.(DENIED());
        await _tick(30);
        assert.equal(hasOverrideAccess(), false, 'premise: the refusal re-locked the Calendar');
        assert.deepEqual([knowledgeOf(thisMonth), knowledgeOf(farMonth)], ['unknown', 'unknown'],
            'what the old grant knew survived the lock');

        setCalendarAccess(true);              // a fresh sign-in
        _mockDocs = [];
        const again = ensureOverridesCached(far.getFullYear(), far.getMonth(), () => {});
        await _tick(); _releases.shift()?.(OFFLINE()); await again;
        assert.equal(knowledgeOf(farMonth), 'error',
            'the old grant\'s month was drawn as current by the new one, over its own failed read');
    });

    // The failure render re-reads the month on screen. When that read works, the grid is current, and the header watcher
    // must not put "Couldn't update — try again" back above it after every render.
    test('the first load fails once, the failure render\'s own read of the month works: no chip above it', async () => {
        start({ draw: renderCalendar });
        renderCalendar();                     // the boot's own first render
        await _tick(30);
        _releases.shift()?.(OFFLINE());       // the three-month read fails — a blip
        await _tick(30);
        assert.ok(chip()?.className.includes('sync-chip-error'), 'premise: the failure is on the chip');
        assert.equal(_releases.length, 1, 'premise: the failure render asked for the month on screen again');
        _releases.shift()?.();                // …and that read works
        await _tick(30);
        assert.equal(knowledgeOf(thisMonth), 'authoritative', 'premise: the month on screen is current');
        assert.equal(chip(), undefined, '"Couldn\'t update — try again" stood above a grid the server had just answered for');
        renderCalendar(); await _tick(30);
        assert.equal(chip(), undefined, 'and the next render does not put it back');
    });

    test('opened in a signal gap, shown again with a signal: the month is asked for, and is current', async () => {
        _mockDocs = _mockCacheDocs = [AL(`${thisMonth}-10`)];
        _getDocsFromCacheFlag = true;         // no signal: the server reads are answered by the cache
        holdWhole(thisMonth);                 // …from a month this device read whole on an earlier open
        start({ draw: renderCalendar });
        renderCalendar();
        await _tick(30);
        while (_releases.length) { _releases.shift()?.(); await _tick(30); }   // every read the boot makes
        assert.equal(knowledgeOf(thisMonth), 'cached', 'premise: the saved copy is on screen');
        assert.ok(chip()?.className.includes('sync-chip-error'), 'premise: "Couldn\'t update" above it');
        _getDocsFromCacheFlag = false;        // the signal is back

        for (const fn of listeners.visibilitychange || []) fn();   // the phone is taken out again
        await _tick(30);
        assert.equal(_releases.length, 1, 'coming back to the page asked the server for nothing');
        _releases.shift()?.();
        await _tick(30);
        assert.equal(knowledgeOf(thisMonth), 'authoritative', 'the month is current again');
        assert.equal(chip(), undefined, 'and nothing says it could not update');
    });
});

describe('the cache\'s own bookkeeping', () => {
    // A legend worked out while the month was loading (base roster only) must not be reused after a read lands: an AL cell
    // with no AL key.
    test('every read that changes the cache clears the legend\'s memo — the server, the cache paint, and a cache-served answer', async () => {
        const member = { name: 'MemoMember' };
        const legendHasAL = (/** @type {number} */ m) => getShiftTypesInMonth(/** @type {any} */ (member), 2071, m).has('AL');

        assert.equal(legendHasAL(0), false, 'premise: the base roster alone has no leave');
        _mockDocs = [AL('2071-01-12', member.name)];
        await fetchOverridesForRange('2071-01-01', '2071-01-31');
        assert.equal(legendHasAL(0), true, 'the server read landed and the legend kept its loading-time answer');

        assert.equal(legendHasAL(1), false, 'premise');
        _mockCacheDocs = [AL('2071-02-12', member.name)];
        await fetchOverridesForRangeFromCache('2071-02-01', '2071-02-28');
        assert.equal(legendHasAL(1), true, 'the cache paint landed and the legend kept its loading-time answer');

        // A cache-served "server" answer on a device that never read March whole: not a saved copy (`painted`
        // false), yet its rows are merged — so the memo goes on what CHANGED (T2), not on `painted`.
        assert.equal(legendHasAL(2), false, 'premise');
        _getDocsFromCacheFlag = true; _mockDocs = [AL('2071-03-12', member.name)];
        await assert.rejects(fetchOverridesForRange('2071-03-01', '2071-03-31'), (/** @type {any} */ e) => e.code === SERVED_FROM_CACHE && e.painted === false);
        assert.equal(legendHasAL(2), true, 'a cache-served answer merged rows and the legend kept its loading-time answer');
    });

    // Kept oldest-first, a few years on every new month's saved copy would be refused.
    test('the record of months read whole keeps the newest months, not the oldest', async () => {
        const old = Array.from({ length: 48 }, (_, i) => `20${String(30 + Math.floor(i / 12)).padStart(2, '0')}-${String(1 + (i % 12)).padStart(2, '0')}`);
        holdWhole(...old);
        await fetchOverridesForRange('2072-05-01', '2072-05-31');
        const whole = wholeMonths();
        assert.equal(whole.length, 48);
        assert.ok(whole.includes('2072-05'), 'the month just read whole was dropped — the record kept the oldest');
        assert.ok(!whole.includes(old[0]), 'the oldest month should have made room');
    });

    // A read's settle removes ONLY its own waiter set, or a caller joining the newer read is never repainted.
    test('an old read of a re-granted month does not take the new read\'s waiters away', async () => {
        _deferGetDocs = true;
        const old = ensureOverridesCached(2073, 0, () => {});               // read A, under grant 1
        await _tick();
        setCalendarAccess(true);                                           // a new grant: a fresh start
        let joined = 0;
        const newer = ensureOverridesCached(2073, 0, () => {});           // read B, under grant 2
        await _tick();
        _releases.shift()?.();                                             // A lands: superseded, it settles
        await old;
        ensureOverridesCached(2073, 0, () => { joined++; });               // a caller joins B
        _releases.shift()?.();                                             // B lands
        await newer;
        assert.equal(joined, 1, 'the caller that joined the new read was never repainted');
    });

    test('a month read has several waiters: one that throws does not keep the rest from being told', async (t) => {
        const logged = t.mock.method(console, 'error', () => {});
        _deferGetDocs = true;
        let told = 0;
        const read = ensureOverridesCached(2077, 0, () => { throw new Error('a render failed'); });
        await _tick();
        ensureOverridesCached(2077, 0, () => { told++; });
        _releases.shift()?.(); await read;
        assert.equal(told, 1, 'the page went on waiting for a month that had loaded');
        assert.equal(knowledgeOf(monthKey(2077, 0)), 'authoritative', 'a render that failed is not a read that failed');
        assert.equal(logged.mock.callCount(), 1);
    });

    // Reachable: the first load's retry re-claims its window (stamping the claim) over a month a navigation is reading.
    test('a month whose read is out is not released as stale, nor by the first load\'s failure', async () => {
        _deferGetDocs = true;
        const read = ensureOverridesCached(2074, 0, () => {});
        await _tick();
        const key = monthKey(2074, 0);
        assert.ok(!releaseStaleMonths(0, Date.now() + 10 * HOUR).includes(key), 'released under its own read');
        addFetchedMonths([key]);                                           // the chip's retry claims its window
        assert.ok(!releaseStaleMonths(0, Date.now() + 10 * HOUR).includes(key), 'released while its read was out');
        releaseFirstLoadMonths([key]);                                     // the retry fails
        _deferGetDocs = false;
        await ensureOverridesCached(2074, 0, () => {});                    // the next render
        assert.equal(queries.length, 1, 'a second read of the month was started while the first was out');
        _releases.shift()?.(); await read;
        assert.equal(knowledgeOf(key), 'authoritative');
    });

    test('a month both stale and owed a re-check is released once', async () => {
        await ensureOverridesCached(2075, 0, () => {});
        const key = monthKey(2075, 0);
        oweRecheck([key]);
        const released = releaseStaleMonths(HOUR, Date.now() + 2 * HOUR);
        assert.deepEqual(released.filter(k => k === key), [key], `listed ${released.filter(k => k === key).length} times`);
    });

    // What the member's stored copy is dated by.
    test('monthAnsweredAt: set when the server answers, not by a cache answer, forgotten by a grant', async () => {
        const before = Date.now();
        await fetchOverridesForRange('2076-01-01', '2076-01-31');
        const at = monthAnsweredAt('2076-01');
        assert.ok(typeof at === 'number' && at >= before, 'the server\'s answer was not dated');
        _getDocsFromCacheFlag = true; _mockDocs = [AL('2076-02-03')];
        await assert.rejects(fetchOverridesForRange('2076-02-01', '2076-02-29'));
        assert.equal(monthAnsweredAt('2076-02'), undefined, 'a cache-served answer was dated as the server\'s');
        setCalendarAccess(true);
        assert.equal(monthAnsweredAt('2076-01'), undefined, 'a grant kept the old grant\'s answer times');
    });

    // Or a Calendar re-granted under a first load still out reads nothing until that load's late answer.
    test('a grant takes the first load\'s hold on its months away', () => {
        setInitialFetchInProgress(true);
        setCalendarAccess(false); setCalendarAccess(true);
        assert.equal(overrides._initialFetchInProgress, false, 'the re-granted Calendar is still held by the old grant\'s first load');
    });
});
