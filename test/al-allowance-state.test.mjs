// @lane unit
// @ts-check
/**
 * al-allowance-state.test.mjs — what a page knows of the clerks' allowance figures, kept one way
 * (al-allowance-state.js), for Admin's leave banner and the Calendar's leave panel alike.
 *
 * The surfaces' own suites drive it through the real pages (admin-override-store.test.mjs,
 * calendar-al-lightbox.test.mjs). Here the account itself is driven with a stand-in read, settled by hand, so
 * every ORDER of events can be set up: a read that lands late, two reads out at once, one member's read beside
 * another's. Those orders are where the two copies this replaced disagreed.
 */
import { test, describe, mock } from 'node:test';
import { setTimeout as realDelay } from 'node:timers/promises';
import assert from 'node:assert/strict';

// The module reads through al-allowance-read.js, which needs Firestore; every read here is the stand-in below,
// but for the REAL read's block at the end, which answers `getDocs` itself (`_getDocs`).
/** @type {(...a: any[]) => Promise<any>} */ let _getDocs = () => new Promise(() => {});
mock.module('../firebase-client.js', { namedExports: {
    db: {}, COLLECTIONS: { alAllowances: 'alAllowances' },
    collection: () => ({}), query: () => ({}), where: () => ({}), getDocs: (/** @type {any[]} */ ...a) => _getDocs(...a),
} });
const { createAllowanceKnowledge, allowanceSheetLine, scopeKey } = await import('../al-allowance-state.js');
const { storedAllowance, clearAllowanceFigures } = await import('../al-allowance-figures.js');

/** A stand-in for `loadAllowanceFigures`: each read waits until the test settles it, in time or late. */
function standInLoad() {
    /** @type {Array<{ scope: any, opts: any, inTime: (how: 'loaded'|'failed'|'slow') => void, late: (how: 'loaded'|'failed') => void }>} */
    const reads = [];
    /** @param {any} scope @param {{ onLate?: (how: 'loaded'|'failed') => void }} [opts] */
    const load = (scope, opts = {}) => new Promise(resolve => {
        reads.push({ scope, opts, inTime: resolve, late: (how) => opts.onLate?.(how) });
    });
    return { load: /** @type {any} */ (load), reads };
}
const tick = () => new Promise(r => setImmediate(r));
const A = { name: 'A. One' };
const B = { name: 'B. Two' };

describe('the four states', () => {
    test('unchecked before any read, checking while one is out, loaded when it lands', async () => {
        const { load, reads } = standInLoad();
        const known = createAllowanceKnowledge({ load });
        assert.equal(known.state(A), 'unchecked');
        const read = known.read(A);
        assert.equal(known.state(A), 'checking');
        assert.equal(known.held(A), false);
        reads[0].inTime('loaded');
        assert.equal(await read, 'loaded');
        assert.equal(known.state(A), 'loaded', 'asked straight after the read resolves, the state agrees with it');
        assert.equal(known.held(A), true);
    });

    test('a failure with nothing landed is unchecked; after one landed it is STALE — the figure held, never as current', async () => {
        const { load, reads } = standInLoad();
        const known = createAllowanceKnowledge({ load });
        const first = known.read(A); reads[0].inTime('failed'); await first;
        assert.equal(known.state(A), 'unchecked');
        const second = known.read(A); reads[1].inTime('loaded'); await second;
        assert.equal(known.state(A), 'loaded');
        const third = known.read(A);
        assert.equal(known.state(A), 'loaded', 'the latest SETTLED read decides: a refresh still out does not unsay it');
        reads[2].inTime('failed'); await third;
        assert.equal(known.state(A), 'stale', 'loaded never latches on the first read that landed');
        assert.equal(known.held(A), true, 'the figure the earlier read landed is still held');
        const fourth = known.read(A);
        assert.equal(known.state(A), 'checking', 'a stale figure with a read out is being checked again');
        reads[3].inTime('loaded'); await fourth;
        assert.equal(known.state(A), 'loaded');
    });

    // Review, 1 Dec 2026: an older read failing AFTER a newer one landed made the state stale — every surface then
    // said the figures could not be checked, with the server's own figures held.
    test('OUT OF ORDER: an older read settling after a newer one changes nothing of what the newer one said', async () => {
        const { load, reads } = standInLoad();
        const known = createAllowanceKnowledge({ load });
        const older = known.read(A);
        const newer = known.read(A);
        reads[1].inTime('loaded'); await newer;
        assert.equal(known.state(A), 'loaded', 'premise: the newer read landed, the older one still out');
        reads[0].inTime('failed'); await older;
        assert.equal(known.state(A), 'loaded', 'the newer read landed: the figures are the server’s');
        // The other way round, a landing is the server's figures whenever it comes: the newer failing, the older
        // landing after it, is loaded (the panel's "reopened while an earlier read is still out").
        const old2 = known.read(A);
        const new2 = known.read(A);
        reads[3].inTime('failed'); await new2;
        assert.equal(known.state(A), 'checking', 'premise: the failure was the newer read, the older still out');
        reads[2].inTime('loaded'); await old2;
        assert.equal(known.state(A), 'loaded');
        // And a failure from a read started AFTER the latest landing still demotes: loaded never latches.
        const later = known.read(A); reads[4].inTime('failed'); await later;
        assert.equal(known.state(A), 'stale');
    });

    test('THREE OUT: the newest landing stays the newest, though an older one lands after it', async () => {
        const { load, reads } = standInLoad();
        const known = createAllowanceKnowledge({ load });
        const first = known.read(A), second = known.read(A), third = known.read(A);
        reads[2].inTime('loaded'); await third;
        reads[0].inTime('loaded'); await first;        // an older landing must not wind the mark back to itself
        assert.equal(reads[1].opts.superseded(), true, 'the second read’s rows are older than the third’s, already landed');
        reads[1].inTime('failed'); await second;
        assert.equal(known.state(A), 'loaded', 'the failure is of a read started before the newest landing');
    });

    test('the wait a caller asks for is the read’s own', async () => {
        const { load, reads } = standInLoad();
        const known = createAllowanceKnowledge({ load });
        known.read(A, { waitMs: 250 }); known.read(A);
        assert.deepEqual(reads.map(r => r.opts.waitMs), [250, undefined]);
    });

    test('a slow read is checking until it settles late, and the account is kept before the caller hears', async () => {
        const { load, reads } = standInLoad();
        const known = createAllowanceKnowledge({ load });
        /** @type {string[]} */ const heard = [];
        const read = known.read(A, { onLate: (how) => heard.push(`${how}:${known.state(A)}`) });
        reads[0].inTime('slow');
        assert.equal(await read, 'slow');
        assert.equal(known.state(A), 'checking', 'slow is not an answer: the read is still out');
        reads[0].late('loaded');
        assert.deepEqual(heard, ['loaded:loaded'], 'the late answer is in the account before onLate runs');
    });

    test('each scope keeps its own account: one member landing says nothing about another', async () => {
        const { load, reads } = standInLoad();
        const known = createAllowanceKnowledge({ load });
        const a = known.read(A); reads[0].inTime('loaded'); await a;
        assert.equal(known.state(A), 'loaded');
        assert.equal(known.state(B), 'unchecked');
        assert.equal(known.held(B), false);
        assert.equal(known.state({ years: [2026, 2027] }), 'unchecked');
        assert.notEqual(scopeKey(A), scopeKey(B));
        assert.notEqual(scopeKey({ name: '2026' }), scopeKey({ years: [2026] }), 'a name never shares a key with a year');
    });

    test('reset forgets everything known', async () => {
        const { load, reads } = standInLoad();
        const known = createAllowanceKnowledge({ load });
        const a = known.read(A); reads[0].inTime('loaded'); await a;
        known.reset();
        assert.equal(known.state(A), 'unchecked');
        assert.equal(known.held(A), false);
    });
});

describe('waiting for a read still out (a save asks this)', () => {
    test('resolves at once unless checking', async () => {
        const { load, reads } = standInLoad();
        const known = createAllowanceKnowledge({ load });
        assert.equal(await known.whenKnown(A, 10), 'unchecked');
        const a = known.read(A); reads[0].inTime('loaded'); await a;
        assert.equal(await known.whenKnown(A, 10), 'loaded');
        // AT ONCE, not when the bound runs out: unchecked and stale answer before a wait far longer than this test.
        const b = known.read(B); reads[1].inTime('failed'); await b;
        const c = known.read(A); reads[2].inTime('failed'); await c;
        /** @type {string[]} */ const answers = [];
        known.whenKnown(B, 2000).then(s => answers.push(s));
        known.whenKnown(A, 2000).then(s => answers.push(s));
        await tick();
        assert.deepEqual(answers, ['unchecked', 'stale']);
    });

    test('a read that never settles ends the wait at its bound, still checking', async () => {
        const { load } = standInLoad();
        const known = createAllowanceKnowledge({ load });
        known.read(A);
        const answer = await Promise.race([known.whenKnown(A, 20), realDelay(1500, 'never answered', { ref: false })]);
        assert.equal(answer, 'checking');
    });

    test('two reads out: one failing does not end the wait while the other is still out', async () => {
        const { load, reads } = standInLoad();
        const known = createAllowanceKnowledge({ load });
        known.read(A); known.read(A);
        reads[0].inTime('slow'); reads[1].inTime('slow');
        await tick();
        let answer = '';
        const waiting = known.whenKnown(A, 5000).then(s => { answer = s; });
        reads[0].late('failed');
        await tick();
        assert.equal(answer, '', 'still waiting for the second');
        reads[1].late('loaded');
        await tick();
        assert.equal(answer, 'loaded', 'answered as the last read settles, not when the bound runs out');
        await waiting;
    });
});

describe('the settled announcement', () => {
    test('every settled read is announced with its scope\'s key, landed or failed, and a throwing listener stops none', async () => {
        const { load, reads } = standInLoad();
        const known = createAllowanceKnowledge({ load });
        /** @type {string[]} */ const keys = [];
        const quiet = mock.method(console, 'error', () => {});
        try {
            known.onSettled(() => { throw new Error('a listener that fails'); });
            known.onSettled((key) => keys.push(key));
            const a = known.read(A); reads[0].inTime('failed'); await a;
            const b = known.read(B); reads[1].inTime('slow'); await b;
            reads[1].late('loaded');
            assert.deepEqual(keys, [scopeKey(A), scopeKey(B)]);
        } finally { quiet.mock.restore(); }
    });
});

describe('the words, one line per state (shared by Admin\'s banner and the Calendar\'s leave panel)', () => {
    const line = (/** @type {any} */ state, /** @type {boolean} */ held, entitlement = 30) => allowanceSheetLine({ state, held, entitlement });
    test('every state', () => {
        assert.equal(line('loaded', true), null, 'a figure the latest read landed needs no line');
        assert.equal(line('checking', false), 'Checking the allowance on the clerks’ leave sheet…');
        assert.equal(line('checking', true), 'Checking the allowance on the clerks’ leave sheet again…');
        assert.equal(line('stale', true), 'Couldn’t check the clerks’ leave sheet again — allowance when last checked: 30 days');
        assert.equal(line('stale', true, 1), 'Couldn’t check the clerks’ leave sheet again — allowance when last checked: 1 day');
        assert.equal(line('unchecked', false), 'Couldn’t check the allowance on the clerks’ leave sheet');
    });
});

// ── AN OLDER READ LANDING LATE DOES NOT REPLACE A NEWER ONE'S FIGURES (follow-up to the whole-app check, 19 Dec 2026) ──
// Two reads of one scope out at once (the Calendar's leave panel reopened), and a sheet Save between their server
// answers: the OLDER read landing second replaced the newer one's rows while the state still said 'loaded' — the
// account kept its sequence, but the figures did not. Driven through the REAL read (al-allowance-read.js), so the
// guard is tested where the figures are written.
describe('the figures follow the newest read to land, not the last', () => {
    test('a read started earlier and landing later leaves the newer read\'s figure in place', async () => {
        clearAllowanceFigures();
        /** @type {Array<(rows: any[]) => void>} */ const answer = [];
        _getDocs = () => new Promise(resolve => { answer.push(rows => resolve({ metadata: { fromCache: false },
            forEach: (/** @type {(d: any) => void} */ fn) => rows.forEach(r => fn({ id: `${r.year}_${r.memberName}`, data: () => r })) })); });
        const row = (/** @type {number} */ allowance) => ({ memberName: A.name, year: 2026, allowance, source: 'leave_sheet' });
        try {
            const known = createAllowanceKnowledge();
            const older = known.read(A, { waitMs: 1000 });
            const newer = known.read(A, { waitMs: 1000 });
            await tick();
            assert.equal(answer.length, 2, 'premise: two reads of one scope are out');
            answer[1]([row(30)]);                   // the newer read: the figure after the clerks' Save
            assert.equal(await newer, 'loaded');
            assert.equal(storedAllowance(A.name, 2026), 30);
            answer[0]([row(32)]);                   // the older read, answered before that Save, lands last
            assert.equal(await older, 'loaded');
            assert.equal(storedAllowance(A.name, 2026), 30, 'the older answer replaced the newer one\'s figure');
            assert.equal(known.state(A), 'loaded');
        } finally {
            _getDocs = () => new Promise(() => {});
            clearAllowanceFigures();
        }
    });
});
