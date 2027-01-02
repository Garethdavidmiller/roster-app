// @ts-check
// @lane hygiene
/**
 * paycalc-fill-year.test.mjs — the bulk fill, organised by what a bulk write against PAY DATA can
 * destroy. The four rules in the module header each get their violation shown to fail:
 *
 *  - OVERWRITING ENTERED DATA is the catastrophic direction — hand-typed pay figures replaced by
 *    an estimate, silently, in periods nobody is looking at. Rule 1's cases pin that an entered
 *    period is untouchable even when everything else about it qualifies.
 *  - OVERWRITING A CORRUPT PERIOD destroys the evidence the corrupt-period banner exists to
 *    surface. Rule 2.
 *  - A BASE-ONLY FILL puts confident numbers into an invisible period while the recorded shift
 *    changes that would correct them sit unfetched. Rule 3: skipped and NAMED.
 *  - AN UNMARKED FILL looks hand-entered — the gold provenance is what tells the member (and the
 *    result card's chip) that these hours are the calendar's guess. Rule 4.
 *
 * The deps are fakes; emptiness and the write SHAPE are the real isDataEmpty/emptyPeriodData —
 * a restated schema here would pass against a drifted one. Part of test:hygiene.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { fillablePeriods, fillYearFromCalendar, fillYearReceipt } from '../paycalc-fill-year.js';
import { emptyPeriodData } from '../paycalc-form-data.js';
import { isDataEmpty, HM_PAIRS } from '../paycalc-format.js';

const NOW = new Date(2026, 8, 1);
const P = (num, payday, over = {}) => ({ num, payday, ...over });
const PERIODS = [
    P(1, new Date(2026, 3, 10)),   // paid
    P(2, new Date(2026, 4, 8)),    // paid
    P(3, new Date(2026, 5, 5)),    // paid
    P(4, new Date(2026, 11, 25)),  // future — never touched
];

/** A deps bundle over an in-memory store. @param {Record<number, any>} saved */
function makeDeps(saved = {}, { overrideState = 'loaded', suggestions = {} } = {}) {
    const writes = /** @type {{pNum: number, data: any, snap: any}[]} */ ([]);
    const fetched = /** @type {number[]} */ ([]);
    return {
        writes, fetched,
        deps: {
            proRateFactor: () => 1,
            priced: () => true,
            readSaved: (/** @type {number} */ n) => saved[n] ?? { data: null },
            fetchOverrides: async (/** @type {any} */ p) => { fetched.push(p.num); return typeof overrideState === 'function' ? overrideState(p) : overrideState; },
            suggest: (/** @type {any} */ p) => suggestions[p.num] ?? null,
            write: (/** @type {number} */ pNum, /** @type {any} */ data, /** @type {any} */ snap) => writes.push({ pNum, data, snap }),
        },
    };
}

describe('rule 8, and a payslip changed while the fill runs', () => {
    test('typed while the fill waited, and not yet stored: storage reads empty, so it is left alone and named', async () => {
        const { deps, writes } = makeDeps({}, { suggestions: { 1: { satH: 4 }, 2: { satH: 4 }, 3: { satH: 4 } } });
        let typed = false;
        deps.fetchOverrides = async (/** @type {any} */ p) => { if (p.num === 2) typed = true; return 'loaded'; };
        const r = await fillYearFromCalendar({ periods: PERIODS, member: { name: 'G. Miller' }, now: NOW, deps: { ...deps, unsaved: n => typed && n === 2 } });
        assert.deepEqual([writes.map(w => w.pNum), r.typed.map(p => p.num)], [[1, 3], [2]]);
        assert.match(fillYearReceipt(r, d => String(d.getDate())).join(' '), /Left alone: 8 — what you typed there isn’t saved yet\./);
    });
    test('opening another payslip cancels the read in hand: it is asked again, never named as unreached; a calendar that keeps cancelling is', async () => {
        const { deps, writes } = makeDeps({}, { suggestions: { 1: { satH: 4 } } });
        const answers = ['cancelled', 'loaded'];
        deps.fetchOverrides = async () => answers.shift() ?? 'loaded';
        const r = await fillYearFromCalendar({ periods: PERIODS.slice(0, 1), member: { name: 'G. Miller' }, now: NOW, deps });
        assert.deepEqual([writes.map(w => w.pNum), r.unreached.length], [[1], 0]);
        const never = makeDeps({}, { overrideState: 'cancelled' });
        const n = await fillYearFromCalendar({ periods: PERIODS.slice(0, 1), member: { name: 'G. Miller' }, now: NOW, deps: never.deps });
        assert.deepEqual([never.fetched.length, n.unreached.map(p => p.num), never.writes.length], [4, [1], 0]);
    });
});

describe('rule 1 — never a period with entered data', () => {
    test('an entered period is untouchable; the empty ones around it fill', async () => {
        const { deps, writes } = makeDeps(
            { 2: { data: { ...emptyPeriodData(), satH: 7 } } },
            { suggestions: { 1: { satH: 4, satM: 30 }, 3: { rdwH: 8, rdwM: 0 } } });
        const r = await fillYearFromCalendar({ periods: PERIODS, member: { name: 'G. Miller' }, now: NOW, deps });
        assert.deepEqual(writes.map(w => w.pNum), [1, 3]);
        assert.deepEqual(r.filled.map(p => p.num), [1, 3]);
        // The receipt names what was filled, by payday — and only that.
        assert.deepEqual(fillYearReceipt(r, d => String(d.getDate())), ['Filled 2 payslips from your calendar — 10, 5. '
            + 'Review the suggested hours (shown in gold) before relying on them.']);
    });

    test('eligibility is the SAME test as "Not entered yet": unpaid and pre-start periods are out', () => {
        const { fillable } = fillablePeriods({
            periods: PERIODS, now: NOW,
            proRateFactor: (/** @type {any} */ p) => (p.num === 1 ? 0 : 1),   // joiner: P1 pre-start
            priced: () => true,
            readSaved: () => ({ data: null }),
        });
        assert.deepEqual(fillable.map(p => p.num), [2, 3]);                   // no P1, no future P4
    });

    // PRICED, as "Not entered yet" is (17 Nov 2026): a payslip under a role with no rates is not in that
    // list, and the fill wrote it anyway — filled and named in the receipt, though no surface prices it.
    test('a payslip the page cannot price is out too — written by nothing, named in no receipt', async () => {
        const priced = (/** @type {any} */ p) => p.num !== 3;                 // P3 worked under a role with no rates
        const { fillable } = fillablePeriods({ periods: PERIODS, now: NOW, proRateFactor: () => 1, priced,
            readSaved: () => ({ data: null }) });
        assert.deepEqual(fillable.map(p => p.num), [1, 2]);
        const { deps, writes } = makeDeps({}, { suggestions: { 1: { satH: 4 }, 2: { satH: 4 }, 3: { satH: 4 } } });
        const r = await fillYearFromCalendar({ periods: PERIODS, member: { name: 'A. Person' }, now: NOW, deps: { ...deps, priced } });
        assert.deepEqual(writes.map(w => w.pNum), [1, 2]);
        assert.deepEqual([...r.filled, ...r.checked, ...r.unreached].map(p => p.num).sort(), [1, 2]);
    });

    test('a period holding only a typed 0 is entered: the calendar’s hours are never put over it', () => {
        const { fillable } = fillablePeriods({ periods: [PERIODS[0]], now: NOW, proRateFactor: () => 1, priced: () => true,
            readSaved: () => ({ data: { ...emptyPeriodData(), sunNone: true } }) });
        assert.equal(fillable.length, 0);
    });

    test('a period holding ONLY a non-hours entry (slSkip, an adjustment) still counts as entered', () => {
        const { fillable } = fillablePeriods({
            periods: [PERIODS[0]], now: NOW, proRateFactor: () => 1, priced: () => true,
            readSaved: () => ({ data: { ...emptyPeriodData(), slSkip: true } }),
        });
        assert.equal(fillable.length, 0);
    });
});

describe('rule 2 — a corrupt period is never written', () => {
    test('an unreadable save is skipped, and NAMED on the receipt', async () => {
        const { deps, writes } = makeDeps(
            { 1: { data: null, error: new Error('bad json') } },
            { suggestions: { 1: { satH: 4 }, 2: { satH: 2 }, 3: null } });
        const r = await fillYearFromCalendar({ periods: PERIODS, member: { name: 'G. Miller' }, now: NOW, deps });
        assert.ok(!writes.some(w => w.pNum === 1), 'the corrupt period must not be written');
        assert.deepEqual(r.corrupt.map(p => p.num), [1]);
        assert.match(fillYearReceipt(r, d => String(d.getDate())).join(' '), /Left alone: 10 — what’s saved there couldn’t be read\./);
    });
});

describe('rule 3 — no base-only fills into invisible periods', () => {
    test('a period whose recorded-changes fetch fails is skipped and NAMED, not half-filled', async () => {
        const { deps, writes } = makeDeps({}, {
            overrideState: (/** @type {any} */ p) => (p.num === 2 ? 'base-only' : 'loaded'),
            suggestions: { 1: { satH: 4 }, 2: { satH: 9 }, 3: null },
        });
        const r = await fillYearFromCalendar({ periods: PERIODS, member: { name: 'G. Miller' }, now: NOW, deps });
        // P3 is quiet on a LOADED answer, so it is written as checked (the quiet-payslip cases below).
        assert.deepEqual(writes.map(w => w.pNum), [1, 3]);
        assert.deepEqual(r.unreached.map(p => p.num), [2]);
        assert.deepEqual(r.checked.map(p => p.num), [3]);
        assert.match(fillYearReceipt(r, d => String(d.getDate())).join(' '), /Couldn’t check your recorded shift changes/);
    });

    test('a fetch that THROWS is the same answer as base-only', async () => {
        const { deps, writes } = makeDeps({}, {
            overrideState: () => { throw new Error('offline'); },
            suggestions: { 1: { satH: 4 } },
        });
        const r = await fillYearFromCalendar({ periods: [PERIODS[0]], member: { name: 'G. Miller' }, now: NOW, deps });
        assert.equal(writes.length, 0);
        assert.equal(r.unreached.length, 1);
    });
});

// RULE 3, HARDENED (72-hour review). Two ways the recorded-changes fetch "answers" without the
// server: the persistent Firestore cache answers an offline query as though it were the server
// (`fetchOverridesForPeriod` now reports that as 'cached', never 'loaded'), and a connection that is
// up but not answering can hold the await for as long as it likes, leaving the button on "Filling…".
describe('rule 3 — an answer from this device\'s cache, or no answer at all, is not the calendar', () => {
    test('a CACHE-ONLY answer is unreached, never a base-only fill', async () => {
        const { deps, writes } = makeDeps({}, { overrideState: 'cached', suggestions: { 1: { satH: 4 } } });
        const r = await fillYearFromCalendar({ periods: [PERIODS[0]], member: { name: 'G. Miller' }, now: NOW, deps });
        assert.equal(writes.length, 0);
        assert.deepEqual(r.unreached.map(p => p.num), [1]);
    });

    test('a fetch that never answers is abandoned — the rest of the year still runs', async () => {
        const { deps, writes } = makeDeps({}, { suggestions: { 1: { satH: 4 }, 2: { satH: 2 } } });
        deps.fetchOverrides = async (/** @type {any} */ p) => (p.num === 1 ? new Promise(() => {}) : 'loaded');
        const r = await fillYearFromCalendar({ periods: PERIODS.slice(0, 2), member: { name: 'G. Miller' },
            now: NOW, deps: { ...deps, timeoutMs: 20 } });
        assert.deepEqual(r.unreached.map(p => p.num), [1], 'the silent period is named, not waited on');
        assert.deepEqual(writes.map(w => w.pNum), [2]);
    });
});

// RULE 7 (72-hour review). Eligibility is decided BEFORE the loop, but each period's write happens
// after an await — and the member can type into a payslip while the fill is running. The re-read
// that rule 5 does just before the write must also re-ask the eligibility question, or the fill
// replaces what they just typed with the calendar's guess.
describe('rule 7 — a period that changed while the fill ran is left alone', () => {
    test('hours typed into a period DURING the fill survive it', async () => {
        /** @type {Record<number, any>} */ const saved = {};
        const { deps, writes } = makeDeps(saved, { suggestions: { 1: { satH: 8 }, 2: { satH: 8 } } });
        deps.fetchOverrides = async (/** @type {any} */ p) => {
            if (p.num === 1) saved[2] = { data: { ...emptyPeriodData(), otH: 10 } };   // the member types
            return 'loaded';
        };
        const r = await fillYearFromCalendar({ periods: PERIODS.slice(0, 2), member: { name: 'G. Miller' }, now: NOW, deps });
        assert.deepEqual(writes.map(w => w.pNum), [1], 'the typed-into period was overwritten');
        assert.ok(!r.filled.some(p => p.num === 2), 'and must not be claimed as filled');
    });

    test('a period that became UNREADABLE during the fill is counted corrupt, not written', async () => {
        /** @type {Record<number, any>} */ const saved = {};
        const { deps, writes } = makeDeps(saved, { suggestions: { 1: { satH: 8 } } });
        deps.fetchOverrides = async () => { saved[1] = { data: null, error: new Error('bad json') }; return 'loaded'; };
        const r = await fillYearFromCalendar({ periods: [PERIODS[0]], member: { name: 'G. Miller' }, now: NOW, deps });
        assert.equal(writes.length, 0);
        assert.deepEqual(r.corrupt.map(p => p.num), [1]);
    });
});

describe('rule 4 — fills are marked, and the written shape is the schema\'s', () => {
    test('the write carries the full data shape (non-empty by the real test) AND the gold snapshot', async () => {
        const { deps, writes } = makeDeps({}, { suggestions: { 1: { satH: 4, satM: 30, rdwH: 8 } } });
        await fillYearFromCalendar({ periods: [PERIODS[0]], member: { name: 'G. Miller' }, now: NOW, deps });
        const w = writes[0];
        assert.equal(w.data.satH, 4); assert.equal(w.data.satM, 30); assert.equal(w.data.rdwH, 8);
        assert.equal(w.data.sunH, 0, 'unsuggested categories are the schema zero, not absent');
        assert.equal(w.data.actualNet, null, 'the full emptyPeriodData shape rides along');
        assert.equal(isDataEmpty(w.data), false, 'a fill must not write the empty shape');
        assert.equal(w.snap.satH, 4); assert.equal(w.snap.rdwH, 8);
        assert.ok('sunH' in w.snap, 'every row is in the note, a nought the calendar gives included');
    });

});

// A QUIET PAYSLIP IS AN ANSWER (18 Nov 2026)
//
// This block used to pin the opposite: a payslip with no premium shifts "writes nothing and is
// reported as nothing-to-add". Every hours box is a special rate and basic pay needs nothing typed,
// so such a payslip was left "Not entered yet" for good — a Monday-to-Friday line's whole year, out
// of the year so far, the Holiday Pay Premium and back pay — with the button still offering a fill
// that would never take. On the calendar's COMPLETE answer it is now written as checked.
describe('a quiet payslip on the calendar\'s complete answer is written as checked', () => {
    test('loaded, no special-rate day: written with the tick, every hour a zero, counted as entered', async () => {
        const { deps, writes } = makeDeps({}, { suggestions: {} });
        const r = await fillYearFromCalendar({ periods: [PERIODS[0]], member: { name: 'A. Person' }, now: NOW, deps });
        assert.equal(writes.length, 1, 'the quiet payslip must be written, or it stays "Not entered yet" for ever');
        const { data, snap } = writes[0];
        assert.equal(data.noSpecialHours, true);
        for (const { hId, mId } of HM_PAIRS) {
            assert.equal(data[hId], 0, `${hId} is a confirmed zero`); assert.equal(data[mId], 0, `${mId} is a confirmed zero`);
            assert.equal(snap[hId], 0); assert.equal(snap[mId], 0);
        }
        assert.equal(isDataEmpty(data), false, 'a checked payslip counts as entered');
        assert.deepEqual(r.checked.map(p => p.num), [1]);
        assert.equal(r.filled.length, 0, 'no hours were filled, and the receipt must not say so');
        const words = fillYearReceipt(r, () => '10 Apr').join(' ');
        assert.match(words, /No special-rate hours on your calendar for 10 Apr, so that payslip now counts as entered/);
        assert.match(words, /type them in on that payslip/, 'and the member is told what to do if the calendar is wrong');
        assert.doesNotMatch(words, /^Filled/);
    });

    test('…and is then out of the fill: a second press finds nothing to do', async () => {
        /** @type {Record<number, any>} */ const saved = {};
        const { deps } = makeDeps(saved, { suggestions: {} });
        deps.write = (/** @type {number} */ pNum, /** @type {any} */ data) => { saved[pNum] = { data }; return true; };
        await fillYearFromCalendar({ periods: PERIODS, member: { name: 'A. Person' }, now: NOW, deps });
        assert.deepEqual(fillablePeriods({ periods: PERIODS, now: NOW, ...deps }).fillable, [],
            'a checked payslip is entered, so the "Not entered yet" list and the button leave it');
    });

    for (const state of ['cached', 'base-only', 'timeout']) {
        test(`on a ${state} answer a quiet payslip is NOT checked — the calendar has not said "none" (rule 3)`, async () => {
            const { deps, writes } = makeDeps({}, { overrideState: state, suggestions: {} });
            const r = await fillYearFromCalendar({ periods: [PERIODS[0]], member: { name: 'A. Person' }, now: NOW, deps });
            assert.equal(writes.length, 0, 'a missing record may be exactly the special-rate day');
            assert.deepEqual(r.unreached.map(p => p.num), [1]);
            assert.equal(r.checked.length, 0);
        });
    }

    test('a checked payslip keeps every figure the calendar does not own (rule 5)', async () => {
        const kept = { actualNet: 2400.12, actualTax: 300.5, pension: 99.01 };
        const { deps, writes } = makeDeps({ 1: { data: { ...emptyPeriodData(), ...kept } } }, { suggestions: {} });
        await fillYearFromCalendar({ periods: [PERIODS[0]], member: { name: 'A. Person' }, now: NOW, deps });
        for (const [k, v] of Object.entries(kept)) assert.equal(writes[0].data[k], v, `${k} must survive the check`);
    });

    test('a tick set while the fill waited is the member\'s, and is left alone (rule 7)', async () => {
        /** @type {Record<number, any>} */ const saved = {};
        const { deps, writes } = makeDeps(saved, { suggestions: {} });
        deps.fetchOverrides = async () => { saved[1] = { data: { ...emptyPeriodData(), noSpecialHours: true } }; return 'loaded'; };
        const r = await fillYearFromCalendar({ periods: [PERIODS[0]], member: { name: 'A. Person' }, now: NOW, deps });
        assert.equal(writes.length, 0);
        assert.equal(r.checked.length, 0, 'and the receipt does not claim it');
    });

    test('several checked payslips are spoken of in the plural', () => {
        const p = { payday: new Date(2026, 3, 10) };
        const words = fillYearReceipt({ filled: [], unreached: [], checked: [p, p], corrupt: [] }, () => '10 Apr').join(' ');
        assert.match(words, /so those payslips now count as entered\. If you did work extra hours on one,/);
    });
});

test('the all-clear receipt exists — a tap with nothing eligible must say so, not go quiet', () => {
    assert.match(fillYearReceipt({ filled: [], unreached: [], checked: [], corrupt: [] }, d => '')[0],
        /already has entries — nothing to fill/);
});

test('ONE payslip is spoken of in the singular (paycalc-2-20)', () => {
    // "15 Jan — open each of those payslips" read as though some were left out of the list.
    const p = { payday: new Date(2026, 0, 15) };
    const one = fillYearReceipt({ filled: [], unreached: [p], checked: [], corrupt: [], unsaved: [p] }, () => '15 Jan').join(' ');
    assert.match(one, /open that payslip and use/);
    assert.match(one, /refused to store it \(/);
    assert.doesNotMatch(one, /each of those|store them/);
    const two = fillYearReceipt({ filled: [], unreached: [p, p], checked: [], corrupt: [], unsaved: [p, p] }, () => '15 Jan').join(' ');
    assert.match(two, /open each of those payslips/);
    assert.match(two, /refused to store them/);
});

// RULE 5 — THE FILL OWNS THE CALENDAR'S FIELDS AND NOTHING ELSE (v22.13)
//
// The bug this pins, reported by an external review and reproduced against the shipped code:
// `isDataEmpty` deliberately means "has no CALCULATION INPUTS", and it is right to — a period
// holding only a payslip figure genuinely cannot produce an estimate. But the fill read that as
// "has nothing worth keeping" and then wrote a FRESH `emptyPeriodData()`. So a historical period
// holding actual gross/net/tax/NI, or a custom pension, and no premium hours was judged empty,
// overwritten, and the member's own typed figures were gone with no message.
//
// Two features, each correct alone — v22.06 (bulk fill) and v22.07 (the payslip actuals) — met over
// one saved object with nothing stating who owns which field.
//
// The fix is NOT to widen `isDataEmpty`: other callers correctly need "can this be calculated?".
// It is for the fill to PRESERVE the saved period and replace only what the calendar owns.
describe('rule 5 — a fill preserves every field the calendar does not own', () => {
    /** A period holding only payslip actuals + a custom pension: no hours at all. */
    const actualsOnly = () => ({
        ...emptyPeriodData(),
        actualGross: 3800.44, actualNet: 2900.12, actualTax: 512.30, actualNi: 205.10,
        actualPension: 151.86, pension: 123.45, askAbout: 'hours rdw:0', matched: 'bank:2900.12',
    });

    test('a period with payslip figures and no hours is still FILLABLE', () => {
        // It has no calculation inputs, so filling it is right — it is the WRITE that must not destroy.
        const { fillable } = fillablePeriods({
            periods: [PERIODS[0]], now: NOW, proRateFactor: () => 1, priced: () => true,
            readSaved: () => ({ data: actualsOnly() }),
        });
        assert.equal(fillable.length, 1);
    });

    test('actuals-only: the fill adds hours and KEEPS every payslip figure', async () => {
        const { deps, writes } = makeDeps(
            { 1: { data: actualsOnly() } },
            { suggestions: { 1: { satH: 8, satM: 0 } } },
        );
        await fillYearFromCalendar({ periods: [PERIODS[0]], member: { name: 'G. Miller' }, now: NOW, deps });
        assert.equal(writes.length, 1, 'the period should have been filled');
        const d = writes[0].data;
        assert.equal(d.satH, 8, 'the calendar-owned field is written');
        for (const [k, v] of Object.entries({
            actualGross: 3800.44, actualNet: 2900.12, actualTax: 512.30,
            actualNi: 205.10, actualPension: 151.86, pension: 123.45, askAbout: 'hours rdw:0', matched: 'bank:2900.12',
        })) {
            assert.equal(d[k], v, `${k} is the member’s own figure and must survive the fill`);
        }
    });

    test('a custom pension alone survives a fill', async () => {
        const { deps, writes } = makeDeps(
            { 1: { data: { ...emptyPeriodData(), pension: 99.01 } } },
            { suggestions: { 1: { sunH: 7, sunM: 30 } } },
        );
        await fillYearFromCalendar({ periods: [PERIODS[0]], member: { name: 'G. Miller' }, now: NOW, deps });
        assert.equal(writes[0].data.pension, 99.01);
        assert.equal(writes[0].data.sunH, 7);
    });

    test('a period with NOTHING saved still fills against the full empty schema', async () => {
        // The preserve must not depend on there BEING a saved object to preserve.
        const { deps, writes } = makeDeps({}, { suggestions: { 1: { satH: 4, satM: 0 } } });
        await fillYearFromCalendar({ periods: [PERIODS[0]], member: { name: 'G. Miller' }, now: NOW, deps });
        assert.equal(writes[0].data.satH, 4);
        assert.equal(writes[0].data.actualNet, null, 'absent actuals stay null, not undefined');
        for (const k of Object.keys(emptyPeriodData())) {
            assert.ok(k in writes[0].data, `${k} must be present so a later read cannot see a hole`);
        }
    });

    test('every calendar-owned field is one isDataEmpty checks — the merge\'s safety condition', () => {
        // WHY THIS AND NOT A BEHAVIOURAL CASE. The obvious other-direction test — "a stale hour the
        // suggestion no longer reports is zeroed" — is UNREACHABLE: every HM_PAIRS field is one
        // `isDataEmpty` looks at, so a period holding one is not fillable and never reaches the
        // write. That relationship is exactly what makes `{...empty, ...saved}` safe rather than a
        // way of preserving stale hours. For the hours it holds because both read HM_PAIRS; the
        // quiet payslip's `noSpecialHours` (written by the fill too, 18 Nov 2026) is named by hand in each.
        //
        // So it is asserted structurally. Add a calendar-owned field that `isDataEmpty` ignores — a flag
        // like `noSpecialHours`, or an `isDataEmpty` that stops reading HM_PAIRS — and the merge would
        // silently start carrying a stale value forward: this fails first.
        const owned = [...HM_PAIRS.flatMap(({ hId, mId }) => [[hId, 1], [mId, 1]]), ['noSpecialHours', true]];
        for (const [id, v] of owned) {
            const withOne = { ...emptyPeriodData(), [id]: v };
            assert.equal(isDataEmpty(withOne), false,
                `${id} is written by the fill, so isDataEmpty must count it — otherwise a period `
                + 'holding it is judged fillable and the saved value is carried forward stale');
        }
    });
});

// RULE 6 — A RECEIPT COUNTS ONLY A VERIFIED WRITE (v22.13)
//
// `lsSet` swallows a storage exception on purpose: iOS private mode, a full quota and a
// locked-down browser all throw, and a preference that fails to save is not worth crashing a page
// over. A BULK write onto pay data reads that silence as success — so the fill could say
// "Filled 5 payslips" having stored three, and the member would believe the other two were done.
// The same shape as the migration defect `lsSetVerified` was written for.
describe('rule 6 — a write that did not persist is never counted as filled', () => {
    test('a refused write lands in `unsaved`, not `filled`', async () => {
        const { deps } = makeDeps({}, { suggestions: { 1: { satH: 8, satM: 0 }, 3: { sunH: 4, sunM: 0 } } });
        deps.write = (/** @type {number} */ pNum) => pNum !== 1;      // period 1's storage refuses
        const r = await fillYearFromCalendar({ periods: PERIODS, member: { name: 'G. Miller' }, now: NOW, deps });
        assert.deepEqual(r.unsaved.map((/** @type {any} */ p) => p.num), [1]);
        assert.ok(!r.filled.some((/** @type {any} */ p) => p.num === 1), 'a refused write must not be reported as filled');
        assert.deepEqual(r.filled.map((/** @type {any} */ p) => p.num), [3]);
    });

    test('the receipt NAMES what could not be saved, and does not claim it', async () => {
        const { deps } = makeDeps({}, { suggestions: { 1: { satH: 8, satM: 0 } } });
        deps.write = () => false;                                     // storage refuses everything
        const r = await fillYearFromCalendar({ periods: PERIODS, member: { name: 'G. Miller' }, now: NOW, deps });
        const text = fillYearReceipt(r, (/** @type {Date} */ d) => `D${d.getDate()}`).join(' ');
        assert.match(text, /Couldn’t save/, 'the failure must be stated, not swallowed');
        assert.doesNotMatch(text, /^Filled/, 'nothing was filled, so nothing may be claimed');
        assert.match(text, /Nothing was lost/, 'and the member needs to know the old data survived');
    });

    // This said "a period with nothing to add is never written, so never unsaved" until a quiet payslip
    // became an answer (18 Nov 2026): it is now WRITTEN as checked, so a refused write is unsaved like
    // any other, and must never be claimed as checked.
    test('a refused write of a quiet payslip is unsaved — never claimed as checked', async () => {
        const { deps } = makeDeps({}, { suggestions: {} });           // no suggestions anywhere
        deps.write = () => false;
        const r = await fillYearFromCalendar({ periods: PERIODS, member: { name: 'A. Person' }, now: NOW, deps });
        assert.deepEqual(r.unsaved.map((/** @type {any} */ p) => p.num), [1, 2, 3], 'every paid payslip was attempted and refused');
        assert.equal(r.checked.length, 0, 'a payslip the device refused to store is not entered');
        const text = fillYearReceipt(r, (/** @type {Date} */ d) => `D${d.getDate()}`).join(' ');
        assert.match(text, /Couldn’t save/);
        assert.doesNotMatch(text, /now count as entered/);
    });
});
