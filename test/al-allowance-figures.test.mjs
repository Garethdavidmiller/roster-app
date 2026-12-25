// @ts-check
// @lane unit
/**
 * al-allowance-figures.test.mjs — a year's allowance stored from the clerks' sheet (owner, 30 Nov 2026):
 * what it replaces and what it never does (al-contract.js header), how the lines that explain an allowance
 * read with one (al-entitlement.js), how the leave sheet's comparison offers one and plans it
 * (al-leave-compare.js → `allowanceSet`, al-leave-plan.js), and the reader every surface loads it through,
 * offline included (al-allowance-read.js).
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/al-allowance-figures.test.mjs   (part of `npm run test:unit`)
 *
 * Every person is INVENTED, on a real roster pattern where a test needs one; no real name or figure appears.
 * Only Firebase is faked: every figure goes through the real `getALEntitlement` and `entitlementFor`.
 */
import { test, describe, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';

// ── THE FAKE FIRESTORE, for the reader alone ────────────────────────────────────────────────────
/** @type {any[]} */ let rows = [];
/** @type {any} */ let failWith = null;
let fromCache = false;
/** @type {Promise<void>|null} */ let held = null;
/** @type {any[]} */ let asked = [];
mock.module('../firebase-client.js', {
    namedExports: {
        db: {},
        COLLECTIONS: { alAllowances: 'alAllowances' },
        collection: (/** @type {any} */ _db, /** @type {string} */ col) => ({ col }),
        where: (/** @type {string} */ f, /** @type {string} */ op, /** @type {any} */ v) => ({ f, op, v }),
        query: (/** @type {any} */ c, /** @type {any[]} */ ...wheres) => ({ col: c.col, wheres }),
        getDocs: async (/** @type {any} */ q) => {
            asked.push(q);
            if (held) await held;
            if (failWith) throw failWith;
            const out = rows.filter(r => q.wheres.every((/** @type {any} */ w) => (w.op === '==' ? r[w.f] === w.v : w.op === 'in' ? w.v.includes(r[w.f]) : false)));
            return { metadata: { fromCache }, forEach: (/** @type {any} */ fn) => out.forEach(r => fn({ id: `${r.year}_${r.memberName}`, data: () => ({ ...r }) })) };
        },
    },
});

const { getALEntitlement, gradeAllowance } = await import('../al-contract.js');
const { entitlementFor, dispatcherBreakdown, entitlementNote, alPosition } = await import('../al-entitlement.js');
const { storedAllowance, setAllowanceFigures, clearAllowanceFigures, withStoredAllowance, allowanceRow, allowanceDocId,
    allowanceEntry, parseAllowanceEntry, undoAllowanceStep } = await import('../al-allowance-figures.js');
const { loadAllowanceFigures, readAllowanceRows, ALLOWANCES_CACHED } = await import('../al-allowance-read.js');
const { comparePerson } = await import('../al-leave-compare.js');
const { planPerson } = await import('../al-leave-plan.js');
const { logLists, landedAllowances, changedDays } = await import('../al-leave-log.js');
const { teamMembers, getPatternShift } = await import('../roster-data.js');

/** A stored figure as the leave sheet's Save writes it. @param {string} name @param {number} year @param {number} allowance */
const fig = (name, year, allowance) => ({ memberName: name, year, allowance, source: 'leave_sheet', fileDigest: 'sha256:' + 'a'.repeat(64),
    setBy: 'C. Admin' });
/** Hold `allowance` for `name`'s `year`, as a page that read it would. @param {string} name @param {number} year @param {number} allowance */
const hold = (name, year, allowance) => setAllowanceFigures([fig(name, year, allowance)], { names: [name] });

/** Invented members, each on a real line. */
const DISPATCHER = { name: 'P. Invented', role: 'Dispatcher', rosterType: 'fixed', currentWeek: 2 };
const CEA = { name: 'Q. Invented', role: 'CEA', rosterType: 'main', currentWeek: 1 };
const JOINER = { name: 'R. Invented', role: 'CEA', rosterType: 'main', currentWeek: 1, startDate: new Date(2026, 8, 21), proRatedAL: { 2026: 9 } };
const MANAGER = { name: 'S. Invented', role: 'Management', rosterType: 'main', currentWeek: 1 };
/** A Dispatcher whose PATTERN has them at work on Boxing Day 2026 — a real line, an invented name. */
const DUE = teamMembers.find(m => m.role === 'Dispatcher' && !m.hidden && !m.proRatedAL && !m.lieuDays && !m.startDate
    && !['RD', 'OFF', 'SPARE'].includes(getPatternShift(m, new Date(2026, 11, 26))));
const DISP_DUE = { ...DUE, name: 'T. Invented', lieuDays: undefined, proRatedAL: undefined };
let clock = 1_790_000_000;
/** @param {any} m @param {string} date @param {string} type @param {string} value */
const ov = (m, date, type, value) => ({ memberName: m.name, date, type, value, source: 'manual', createdAt: { seconds: ++clock } });

beforeEach(() => {
    clearAllowanceFigures();
    rows = []; failWith = null; fromCache = false; held = null; asked = [];
});

describe('a stored figure replaces the code’s, and nothing else', () => {
    test('premise: a Dispatcher due at work on Boxing Day 2026 exists on the real roster', () => {
        assert.ok(DUE, 'needs a Dispatcher line at work on 26 Dec 2026');
    });

    test('a Dispatcher: 22 in the code, the sheet’s 24 once it is held — the days in lieu with it', () => {
        assert.equal(getALEntitlement(DISPATCHER, 2026), 22);
        hold(DISPATCHER.name, 2026, 24);
        assert.equal(getALEntitlement(DISPATCHER, 2026), 24);
        assert.equal(entitlementFor(DISPATCHER, 2026, []), 24);
        assert.equal(getALEntitlement(DISPATCHER, 2027), 22, 'another year is the code’s');
        assert.equal(getALEntitlement({ ...DISPATCHER, lieuDays: { 2026: 5 } }, 2026), 24, 'the code’s lieuDays are replaced, not added');
    });

    test('a joiner: the stored figure replaces `proRatedAL`', () => {
        assert.equal(getALEntitlement(JOINER, 2026), 9);
        hold(JOINER.name, 2026, 11);
        assert.equal(entitlementFor(JOINER, 2026, []), 11);
    });

    test('a CEA: the grade’s 32, or the clerks’ 30', () => {
        assert.equal(entitlementFor(CEA, 2026, []), 32);
        hold(CEA.name, 2026, 30);
        assert.equal(entitlementFor(CEA, 2026, []), 30);
        assert.equal(alPosition({ overrides: [], member: CEA, year: 2026, todayStr: '2026-11-30' }).remaining, 30, 'the balance follows');
    });

    test('a year before the start date stays null, and so does a grade with no leave on record, figure or not', () => {
        hold(JOINER.name, 2025, 20);
        assert.equal(getALEntitlement(JOINER, 2025), null);
        assert.equal(entitlementFor(JOINER, 2025, []), null);
        hold(MANAGER.name, 2026, 30);
        assert.equal(getALEntitlement(MANAGER, 2026), null);
    });

    test('the Boxing Day’s day in lieu still goes on top of a stored figure', () => {
        const worked = [ov(DISP_DUE, '2026-12-26', 'rdw', '06:00-14:00')];
        assert.equal(entitlementFor(DISP_DUE, 2027, worked), 23, 'premise: 22 and the day');
        hold(DISP_DUE.name, 2027, 24);
        assert.equal(entitlementFor(DISP_DUE, 2027, worked), 25, '24 from the sheet, and the app’s own day');
        // …and the line that explains it keeps that day apart, whatever the figure (break-it report, 25 Dec 2026: no
        // test held a stored figure and a Boxing Day together, so ADDING the day to the base passed).
        const parts = (/** @type {any} */ m) => dispatcherBreakdown({ member: m, year: 2027, overrides: [ov(m, '2026-12-26', 'rdw', '06:00-14:00')] });
        assert.deepEqual(parts(DISP_DUE), { base: 22, lieu: 2, boxingDay: 1, boxingDayYears: [2026], proRated: false, fromSheet: true });
        hold(DISP_DUE.name, 2027, 20);
        assert.deepEqual(parts(DISP_DUE), { base: 20, lieu: 0, boxingDay: 1, boxingDayYears: [2026], proRated: false, fromSheet: true },
            'a figure below the 22 is all base');
        const proRated = { ...DISP_DUE, name: 'N. Invented', proRatedAL: { 2027: 12 } };
        hold(proRated.name, 2027, 13);
        assert.deepEqual(parts(proRated), { base: 13, lieu: 0, boxingDay: 1, boxingDayYears: [2026], proRated: true, fromSheet: true },
            'a pro-rated year’s figure is never split');
    });
});

describe('the line that explains an allowance', () => {
    test('a Dispatcher’s stored 24 still reads as 22 and 2 days in lieu, and its parts add up', () => {
        hold(DISPATCHER.name, 2026, 24);
        const split = dispatcherBreakdown({ member: DISPATCHER, year: 2026, overrides: [] });
        assert.deepEqual(split, { base: 22, lieu: 2, boxingDay: 0, boxingDayYears: [], proRated: false, fromSheet: true });
        assert.equal(entitlementNote({ member: DISPATCHER, year: 2026, overrides: [] }), '22 + 2 days in lieu for bank holidays worked');
        // Review, 1 Dec 2026: the Dispatcher's line returned before the "when last checked" words, so a figure the latest
        // read could not refresh read as the sheet's figure now.
        assert.equal(entitlementNote({ member: DISPATCHER, year: 2026, overrides: [], sheetLastChecked: true }),
            '22 + 2 days in lieu for bank holidays worked, from the clerks’ leave sheet when last checked');
    });

    test('a Dispatcher’s days in lieu from the member table, not the sheet, say nothing of it, checked or not', () => {
        const credited = { ...DISPATCHER, name: 'W. Invented', lieuDays: { 2026: 2 } };
        assert.equal(entitlementNote({ member: credited, year: 2026, overrides: [], sheetLastChecked: true }),
            '22 + 2 days in lieu for bank holidays worked');
    });

    test('a Dispatcher’s stored figure BELOW 22 has no days in lieu to show, and says where it came from', () => {
        hold(DISPATCHER.name, 2026, 20);
        const split = /** @type {any} */ (dispatcherBreakdown({ member: DISPATCHER, year: 2026, overrides: [] }));
        assert.equal(split.lieu, 0);
        assert.equal(split.base + split.lieu + split.boxingDay, 20);
        assert.equal(entitlementNote({ member: DISPATCHER, year: 2026, overrides: [] }), 'From the clerks’ leave sheet');
    });

    test('a Dispatcher JOINER’s stored figure above the code’s pro-rating is the clerks’ joiner figure, never days in lieu', () => {
        // The reported case: started 1 June 2026, the code pro-rates to 12, the clerks' sheet says 13. The
        // caption read "12 (pro-rated) + 1 day in lieu for bank holidays worked" — a lieu day nobody credited.
        const joiner = { name: 'U. Invented', role: 'Dispatcher', rosterType: 'fixed', currentWeek: 2,
            startDate: new Date(2026, 5, 1), proRatedAL: { 2026: 12 } };
        hold(joiner.name, 2026, 13);
        const split = /** @type {any} */ (dispatcherBreakdown({ member: joiner, year: 2026, overrides: [] }));
        assert.equal(split.lieu, 0, 'no day in lieu is invented from the gap');
        assert.equal(split.base + split.lieu + split.boxingDay, 13, 'the parts still add up to the whole');
        assert.equal(split.proRated, true);
        assert.equal(entitlementNote({ member: joiner, year: 2026, overrides: [] }),
            'Pro-rated for starting part way through 2026, from the clerks’ leave sheet');
        // …and one BELOW the code's pro-rating reads the same way.
        hold(joiner.name, 2026, 11);
        assert.equal(entitlementNote({ member: joiner, year: 2026, overrides: [] }),
            'Pro-rated for starting part way through 2026, from the clerks’ leave sheet');
        // A joining year is one the member table pro-rates, whether or not it carries the start date.
        const undated = { ...joiner, name: 'V. Invented', startDate: undefined };
        hold(undated.name, 2026, 13);
        assert.equal(entitlementNote({ member: undated, year: 2026, overrides: [] }),
            'Pro-rated for starting part way through 2026, from the clerks’ leave sheet');
        // The year after is not a joining year: a stored 24 there is 22 and 2 days in lieu, as before.
        hold(joiner.name, 2027, 24);
        assert.equal(entitlementNote({ member: joiner, year: 2027, overrides: [] }), '22 + 2 days in lieu for bank holidays worked');
    });

    test('a CEA whose stored figure differs from the grade’s says so, briefly; one that equals it says nothing', () => {
        hold(CEA.name, 2026, 30);
        assert.equal(entitlementNote({ member: CEA, year: 2026, overrides: [] }), 'From the clerks’ leave sheet');
        hold(CEA.name, 2026, 32);
        assert.equal(entitlementNote({ member: CEA, year: 2026, overrides: [] }), null);
        assert.equal(gradeAllowance(CEA, 2026), 32);
        // …BY CONTRACT (audit test gap, 16 Dec 2026: a flat 32 for every CEA survived): a bilingual contract's grade is
        // 34, so its stored 34 says nothing and a stored 32 is a figure that differs.
        const bilingual = { ...CEA, name: 'X. Invented', bilingualContract: true };
        hold(bilingual.name, 2026, 34);
        assert.equal(entitlementNote({ member: bilingual, year: 2026, overrides: [] }), null);
        hold(bilingual.name, 2026, 32);
        assert.equal(entitlementNote({ member: bilingual, year: 2026, overrides: [] }), 'From the clerks’ leave sheet');
        // …and a CES's is 34: its stored 34 says nothing, a stored 32 differs.
        const ces = { name: 'Y. Invented', role: 'CES', rosterType: 'ces', currentWeek: 1 };
        hold(ces.name, 2026, 34);
        assert.equal(entitlementNote({ member: ces, year: 2026, overrides: [] }), null);
        hold(ces.name, 2026, 32);
        assert.equal(entitlementNote({ member: ces, year: 2026, overrides: [] }), 'From the clerks’ leave sheet');
    });

    test('a joiner’s stored figure says it is pro-rated, from the sheet — not the code’s pro-rata', () => {
        assert.equal(entitlementNote({ member: JOINER, year: 2026, overrides: [] }), 'Pro-rated for starting part way through 2026');
        hold(JOINER.name, 2026, 11);
        assert.equal(entitlementNote({ member: JOINER, year: 2026, overrides: [] }), 'Pro-rated for starting part way through 2026, from the clerks’ leave sheet');
        // A joining year is the START DATE's year too, where the member table carries no pro-rated figure of its own.
        const untyped = { ...JOINER, name: 'Z. Invented', proRatedAL: undefined };
        hold(untyped.name, 2026, 11);
        assert.equal(entitlementNote({ member: untyped, year: 2026, overrides: [] }), 'Pro-rated for starting part way through 2026, from the clerks’ leave sheet');
        // "Pro-rated" is said only of a figure BELOW the grade's: a joiner the sheet gives more than 32 was not pro-rated.
        hold(JOINER.name, 2026, 33);
        assert.equal(entitlementNote({ member: JOINER, year: 2026, overrides: [] }), 'From the clerks’ leave sheet');
    });

    // External review of v27.70: a figure the latest read could not refresh is the sheet's as LAST CHECKED.
    test('a held figure the latest read could not refresh says “when last checked”, never the sheet’s figure now', () => {
        hold(CEA.name, 2026, 30);
        assert.equal(entitlementNote({ member: CEA, year: 2026, overrides: [], sheetLastChecked: true }), 'From the clerks’ leave sheet when last checked');
        hold(JOINER.name, 2026, 11);
        assert.equal(entitlementNote({ member: JOINER, year: 2026, overrides: [], sheetLastChecked: true }),
            'Pro-rated for starting part way through 2026, from the clerks’ leave sheet when last checked');
        // No stored figure: nothing from the sheet is claimed, so there is nothing to qualify.
        assert.equal(entitlementNote({ member: { ...CEA, name: 'N. Nostored' }, year: 2026, overrides: [], sheetLastChecked: true }), null);
    });
});

describe('the figures held', () => {
    test('only a figure shaped as the rules accept it is held', () => {
        assert.ok(allowanceRow(fig('A. Example', 2026, 24)));
        for (const bad of [{ ...fig('A. Example', 2026, 24), source: 'manual' }, fig('A. Example', 2024, 24), fig('A. Example', 2026, 61),
            fig('A. Example', 2026, 2.5), { memberName: 'A. Example', date: '2026-01-02', type: 'annual_leave' }, null,
            fig('A. Example', 2036, 24), fig('A. Example', 2026, -1), fig('AB', 2026, 24)]) {
            assert.equal(allowanceRow(bad), null, JSON.stringify(bad));
        }
        // The bounds themselves are figures: the first and last year, no days and the most.
        for (const ok of [fig('A. Example', 2025, 0), fig('A. Example', 2035, 60), fig('Abc', 2026, 24)]) assert.ok(allowanceRow(ok), JSON.stringify(ok));
        assert.equal(allowanceDocId(2026, 'A. Example'), '2026_A. Example');
    });

    test('a read replaces what it asked about, so a figure removed since is not kept, and leaves the rest', () => {
        setAllowanceFigures([fig('A. Example', 2026, 24), fig('B. Example', 2026, 30), fig('A. Example', 2027, 25)], { years: [2026, 2027] });
        assert.equal(setAllowanceFigures([fig('B. Example', 2026, 30)], { years: [2026] }), true, 'a change');
        assert.equal(storedAllowance('A. Example', 2026), null, 'gone from the year read');
        assert.equal(storedAllowance('A. Example', 2027), 25, 'another year kept');
        assert.equal(setAllowanceFigures([fig('B. Example', 2026, 30)], { years: [2026] }), false, 'the same answer changes nothing');
        setAllowanceFigures([], { names: ['A. Example'] });
        assert.equal(storedAllowance('A. Example', 2027), null);
        assert.equal(storedAllowance('B. Example', 2026), 30, 'another member kept');
        // A row the read did not ask about is not taken: another member's, or another year's.
        assert.equal(setAllowanceFigures([fig('A. Example', 2026, 24), fig('C. Example', 2026, 26)], { names: ['A. Example'] }), true);
        assert.deepEqual([storedAllowance('A. Example', 2026), storedAllowance('C. Example', 2026)], [24, null]);
        setAllowanceFigures([fig('C. Example', 2028, 26)], { years: [2029] });
        assert.equal(storedAllowance('C. Example', 2028), null);
        // And a read that asked about nothing changes nothing: it neither takes a row nor drops what is held.
        assert.equal(setAllowanceFigures([fig('C. Example', 2026, 26)], {}), false);
        assert.deepEqual([storedAllowance('C. Example', 2026), storedAllowance('B. Example', 2026)], [null, 30]);
    });

    test('`withStoredAllowance` shows the figure as if set, then puts the held ones back', () => {
        hold(CEA.name, 2026, 30);
        assert.equal(withStoredAllowance(CEA.name, 2026, 34, () => entitlementFor(CEA, 2026, [])), 34);
        assert.equal(withStoredAllowance(CEA.name, 2026, null, () => entitlementFor(CEA, 2026, [])), 32);
        assert.equal(entitlementFor(CEA, 2026, []), 30);
    });

    test('a log’s entry round-trips, and the Undo puts back only the Save’s own figure', () => {
        const e = /** @type {any} */ (parseAllowanceEntry(allowanceEntry('A. Example', { year: 2026, old: null, next: 24 })));
        assert.deepEqual(e, { name: 'A. Example', year: 2026, old: null, next: 24 });
        assert.deepEqual(parseAllowanceEntry('A. Example|2026|22|24'), { name: 'A. Example', year: 2026, old: 22, next: 24 });
        assert.equal(parseAllowanceEntry('A. Example|2026|x|24'), null);
        const log = { fileDigest: 'sha256:' + 'a'.repeat(64), savedBy: 'C. Admin' };
        assert.equal(undoAllowanceStep(e, fig('A. Example', 2026, 24), log), 'put-back');
        assert.equal(undoAllowanceStep(e, { ...fig('A. Example', 2026, 24), setBy: 'D. Admin' }, log), 'kept', 'set again since, by somebody else');
        assert.equal(undoAllowanceStep(e, fig('A. Example', 2026, 26), log), 'kept', 'changed since');
        assert.equal(undoAllowanceStep(e, { ...fig('A. Example', 2026, 24), fileDigest: 'sha256:' + 'b'.repeat(64) }, log), 'kept',
            'the same figure set since from another file is that Save’s');
        assert.equal(undoAllowanceStep(e, null, log), 'already', 'nothing there: put back already');
        assert.equal(undoAllowanceStep({ old: 22, next: 24 }, fig('A. Example', 2026, 22), log), 'already');
    });
});

describe('the reader: Firestore is an enhancement', () => {
    test('a member’s figures load, by name', async () => {
        rows = [fig(CEA.name, 2026, 30), fig('A. Example', 2026, 24)];
        assert.equal(await loadAllowanceFigures({ name: CEA.name }), 'loaded');
        assert.deepEqual(asked[0].wheres, [{ f: 'memberName', op: '==', v: CEA.name }]);
        assert.equal(entitlementFor(CEA, 2026, []), 30);
        assert.equal(storedAllowance('A. Example', 2026), null, 'not read, not held');
    });

    test('offline: a failed read falls back to the code’s figure, silently', async () => {
        hold(CEA.name, 2026, 30);
        failWith = Object.assign(new Error('unavailable'), { code: 'unavailable' });
        assert.equal(await loadAllowanceFigures({ name: CEA.name }), 'failed');
        assert.equal(entitlementFor(CEA, 2026, []), 30, 'what was held stays');
        clearAllowanceFigures();
        assert.equal(await loadAllowanceFigures({ name: CEA.name }), 'failed');
        assert.equal(entitlementFor(CEA, 2026, []), 32, 'nothing held: the code’s figure');
    });

    test('an answer from this device’s cache is no read', async () => {
        rows = [fig(CEA.name, 2026, 30)];
        fromCache = true;
        await assert.rejects(readAllowanceRows({ name: CEA.name }), { code: ALLOWANCES_CACHED });
        assert.equal(await loadAllowanceFigures({ name: CEA.name }), 'failed');
        assert.equal(entitlementFor(CEA, 2026, []), 32);
    });

    test('a slow read lets the surface draw, and a late answer redraws it', async () => {
        rows = [fig(CEA.name, 2026, 30)];
        /** @type {() => void} */ let release = () => {};
        held = new Promise(r => { release = r; });
        let late = 0;
        assert.equal(await loadAllowanceFigures({ name: CEA.name }, { waitMs: 5, onLate: () => { late++; } }), 'slow');
        assert.equal(entitlementFor(CEA, 2026, []), 32, 'drawn with the code’s figure meanwhile');
        release();
        await new Promise(r => setTimeout(r, 10));
        assert.equal(late, 1);
        assert.equal(entitlementFor(CEA, 2026, []), 30);
    });

    // Review, 30 Nov 2026: a surface that drew the code's figure while the read was slow says it is being checked,
    // so it must hear how the read ENDED — a late failure, and a late answer that changed nothing, included. Only a
    // changed figure was reported, so "checking…" stayed for ever over a figure the sheet agreed with, and a failure
    // after the wait went unsaid.
    test('a slow read reports how it ended: a late failure, and a late answer that changed nothing', async () => {
        /** @type {string[]} */ const states = [];
        /** @type {() => void} */ let release = () => {};
        held = new Promise(r => { release = r; });
        assert.equal(await loadAllowanceFigures({ name: CEA.name }, { waitMs: 5, onLate: s => { states.push(s); } }), 'slow');
        release();
        await new Promise(r => setTimeout(r, 10));
        assert.deepEqual(states, ['loaded'], 'nothing stored, nothing changed — and still reported');
        held = new Promise(r => { release = r; });
        failWith = Object.assign(new Error('unavailable'), { code: 'unavailable' });
        assert.equal(await loadAllowanceFigures({ name: CEA.name }, { waitMs: 5, onLate: s => { states.push(s); } }), 'slow');
        release();
        await new Promise(r => setTimeout(r, 10));
        assert.deepEqual(states, ['loaded', 'failed']);
        // …and a read settled WITHIN the wait reports through its answer alone.
        failWith = null; held = null;
        assert.equal(await loadAllowanceFigures({ name: CEA.name }, { waitMs: 50, onLate: s => { states.push(s); } }), 'loaded');
        assert.deepEqual(states, ['loaded', 'failed']);
    });
});

describe('the leave sheet offers a figure that differs, and plans it', () => {
    /** A sheet row for an invented person. @param {any} m @param {{ allowance?: number, joinerReduction?: number, carriedForward?: number }} [o] */
    const person = (m, o = {}) => {
        const { allowance = 22, joinerReduction = 0, carriedForward = 0 } = o;
        const printed = { carriedForward, allowance, used: 0, columnE: joinerReduction, remaining: carriedForward + allowance - joinerReduction };
        return { name: m.name, grade: m.role === 'Dispatcher' ? 'DISP' : 'CEA', sheetRows: [{ row: 10, spelt: 'Invented . X', grade: 'DISP', used: true, printed }],
            columnE: { datedDays: 0, joinerReduction, lump: 0, unexplained: 0 }, corrected: { remaining: printed.remaining, because: [] } };
    };
    /** @param {any} m @param {any} p @param {number} [year] @param {any[]} [records] */
    const compare = (m, p, year = 2026, records = []) => comparePerson({ person: p, days: [], member: m, records, year, todayStr: '2026-11-30',
        firstDate: `${year}-01-01`, lastDate: `${year + 1}-01-31`, clerksLastSaved: '2026-11-27T10:00:00Z' });

    test('a Dispatcher’s 24 on the sheet against the app’s 22: offered, with its days in lieu — and once stored, no longer different', () => {
        const p = compare(DISPATCHER, person(DISPATCHER, { allowance: 24 }));
        assert.equal(p.allowanceDiffers, true);
        assert.deepEqual(p.allowanceSet, { year: 2026, sheet: 24, app: 22, stored: null, reason: 'lieu', lieu: 2, blocked: null });
        // Planned from it, the figure to replace is what is STORED — nothing — never the app's own 22: the Save
        // sets it only while the document still holds `old`, so a 22 there would refuse every first set.
        assert.deepEqual(planPerson({ person: p, records: [], confirmed: true, changedBy: 'C. Admin', fileDigest: 'sha256:x' }).allowance,
            { year: 2026, old: null, next: 24, app: 22, reason: 'lieu', lieu: 2, fileDigest: 'sha256:x', setBy: 'C. Admin' });
        hold(DISPATCHER.name, 2026, 24);
        const after = compare(DISPATCHER, person(DISPATCHER, { allowance: 24 }));
        assert.equal(after.allowanceDiffers, false, 'the stored figure makes the same sheet agree');
        assert.equal(after.allowanceSet, null);
    });

    test('a joiner’s reduction comes off the sheet’s figure, and the figure is the contract alone, never the carry', () => {
        const p = compare(CEA, person(CEA, { allowance: 32, joinerReduction: 23 }));
        assert.equal(p.allowanceSet?.sheet, 9);
        assert.equal(p.allowanceSet?.reason, 'joiner');
        const carry = compare(CEA, person(CEA, { allowance: 30, carriedForward: 1 }));
        assert.equal(carry.allowanceSet?.sheet, 30, 'the day carried forward is not stored');
        // Figures that AGREE in total offer nothing to set (break-it report, 25 Dec 2026: offered whenever a row had
        // figures, nothing failed, and a confirmed Save would have stored the 30 as the year's allowance).
        const agreed = compare(CEA, person(CEA, { allowance: 30, carriedForward: 2 }));
        assert.deepEqual([agreed.allowanceDiffers, agreed.allowanceSet], [false, null]);
        assert.equal(planPerson({ person: agreed, records: [], confirmed: true, changedBy: 'C. Admin', fileDigest: 'sha256:x' }).allowance, null);
    });

    test('where the year holds a worked Boxing Day’s day in lieu, it is shown and never offered', () => {
        const worked = [ov(DISP_DUE, '2026-12-26', 'rdw', '06:00-14:00')];
        const p = compare(DISP_DUE, person(DISP_DUE, { allowance: 24 }), 2027, worked);
        assert.equal(p.allowanceSet?.app, 22, 'the app’s contract figure, its own day left out');
        assert.equal(p.allowanceSet?.blocked, 'boxing-day');
        assert.equal(planPerson({ person: p, records: worked, confirmed: true, changedBy: 'C. Admin', fileDigest: 'sha256:x' }).allowance, null);
        // And a sheet that already counts that day agrees with the app, so nothing is shown at all.
        const counted = compare(DISP_DUE, person(DISP_DUE, { allowance: 23 }), 2027, worked);
        assert.deepEqual([counted.app.entitlement, counted.allowanceDiffers, counted.allowanceSet], [23, false, null]);
    });

    test('no totals row: nothing to set', () => {
        const p = compare(DISPATCHER, { name: DISPATCHER.name, grade: 'DISP', sheetRows: [], columnE: null, corrected: null });
        assert.equal(p.allowanceSet, null);
    });

    test('the plan sets it only for a confirmed person, and its log entry is what landed', () => {
        hold(DISPATCHER.name, 2026, 23);
        const p = compare(DISPATCHER, person(DISPATCHER, { allowance: 24 }));
        assert.equal(p.allowanceSet?.stored, 23);
        const args = { person: p, records: [], changedBy: 'C. Admin', fileDigest: 'sha256:' + 'a'.repeat(64) };
        assert.equal(planPerson({ ...args, confirmed: false }).allowance, null);
        const plan = planPerson({ ...args, confirmed: true });
        assert.deepEqual(plan.allowance, { year: 2026, old: 23, next: 24, app: 23, reason: 'lieu', lieu: 2, fileDigest: args.fileDigest, setBy: 'C. Admin' });
        const landed = [fig(DISPATCHER.name, 2026, 24)];
        const attempted = new Map([[DISPATCHER.name, []]]);
        assert.deepEqual(landedAllowances({ plans: [plan], allowanceRows: landed, savedBy: 'C. Admin', attempted }), [DISPATCHER.name]);
        assert.deepEqual(landedAllowances({ plans: [plan], allowanceRows: landed, savedBy: 'C. Admin', attempted: new Map() }), [], 'never tried, never landed');
        assert.deepEqual(landedAllowances({ plans: [plan], allowanceRows: [{ ...landed[0], setBy: 'D. Admin' }], savedBy: 'C. Admin', attempted }), []);
        // Nor another figure, the same figure from another file, another year's, or another person's.
        for (const [why, row] of /** @type {Array<[string, any]>} */ ([['another figure', { ...landed[0], allowance: 25 }],
            ['another file', { ...landed[0], fileDigest: 'sha256:' + 'b'.repeat(64) }], ['another year', { ...landed[0], year: 2027 }],
            ['another person', { ...landed[0], memberName: CEA.name }]])) {
            assert.deepEqual(landedAllowances({ plans: [plan], allowanceRows: [row], savedBy: 'C. Admin', attempted }), [], why);
        }
        // Its own row is found among others, whichever comes first.
        const others = [fig(DISPATCHER.name, 2027, 24), fig(CEA.name, 2026, 24)];
        assert.deepEqual(landedAllowances({ plans: [plan], allowanceRows: [...others, landed[0]], savedBy: 'C. Admin', attempted }), [DISPATCHER.name]);
        // A figure from anything but a leave sheet is not this Save's (the rules force the source, so this is the layer behind them).
        assert.deepEqual(landedAllowances({ plans: [plan], allowanceRows: [{ ...landed[0], source: 'manual' }], savedBy: 'C. Admin', attempted }), []);
        const lists = logLists({ after: [], plans: [plan], recordsByName: new Map(), savedBy: 'C. Admin', uploadId: 'u1', attempted, allowanceRows: landed });
        assert.deepEqual(lists.allowances, [`${DISPATCHER.name}|2026|23|24`]);
        assert.equal(changedDays(lists), 1, 'a Save that only set an allowance has an Undo');
    });
});
