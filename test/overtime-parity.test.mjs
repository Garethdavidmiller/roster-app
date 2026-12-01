// @lane hygiene
/**
 * overtime-parity.test.mjs — the client and the server must agree about a submission's history.
 * Run: node scripts/run-tests.mjs test/overtime-parity.test.mjs   (part of `npm run test:hygiene`)
 *
 * `deriveHistory` exists TWICE: in `functions/overtime-core.js` (CommonJS, for the endpoints) and in
 * `overtime-format.js` (ESM, for the Manager view). Cloud Functions cannot import a browser module,
 * which is the same boundary `normaliseSurname` and the payday cutoffs already sit on — and those
 * both have a parity test for the same reason this one exists.
 *
 * ── WHY DRIFT HERE IS SILENT ────────────────────────────────────────────────────────────────────
 *
 * The consequences are all ABSENCES. If the client's copy diverges, the Manager view stops showing
 * "Changed since initial deadline" — and a flag that is absent is indistinguishable from a change
 * that never happened. Nothing errors, nothing looks wrong, and the clerk plans a roster against a
 * version of somebody's availability that was superseded.
 *
 * So this compares BEHAVIOUR over a table of cases rather than source text. A source-equivalence
 * check would fail on a comment and pass on a rewritten comparison.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { deriveHistory as clientDerive, isWithdrawn as clientWithdrawn } from '../overtime-format.js';
import { canRestoreNow as clientCanRestore } from '../overtime-clock.js';
import { phaseAt as clientPhase } from '../overtime-phase.js';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const require = createRequire(REPO_ROOT_URL);
const { deriveHistory: serverDerive, isWithdrawn: serverWithdrawn,
    canRestoreParticipant: serverCanRestore, phaseFor: serverPhase } = require('./functions/overtime-core.js');

const A = { '2026-08-30': { mode: 'all_day' }, '2026-08-31': { mode: 'unavailable' } };
const B = { '2026-08-30': { mode: 'unavailable' }, '2026-08-31': { mode: 'unavailable' } };
const DEADLINE = 1000;
const rev = (n, days, at) => ({ revision: n, days, acceptedAt: at });

/** Every case is a state a real submission can be in, not a permutation for its own sake. */
const CASES = [
    ['nothing submitted',                     [], null],
    ['one revision, before the deadline',     [rev(1, A, 100)], A],
    ['one revision, after the deadline',      [rev(1, A, 5000)], A],
    ['exactly ON the deadline',               [rev(1, A, DEADLINE)], A],
    ['one millisecond before it',             [rev(1, A, DEADLINE - 1)], A],
    // Two revisions with the SAME answer. Without this the per-day freshness map is never asked to
    // dedupe on either side, so both copies could count a no-op resubmission as a change and still
    // agree — found by mutation, which is the point of having this file at all.
    ['resubmitted unchanged',                 [rev(1, A, 100), rev(2, A, 5000)], A],
    ['changed, then one day reverted',        [rev(1, A, 100), rev(2, B, 200), rev(3, A, 5000)], A],
    ['changed after the deadline',            [rev(1, A, 100), rev(2, B, 5000)], B],
    ['changed and changed back',              [rev(1, A, 100), rev(2, B, 5000), rev(3, A, 6000)], A],
    ['several before the deadline',           [rev(1, A, 100), rev(2, B, 500)], B],
    ['revisions out of order',                [rev(3, A, 6000), rev(1, A, 100), rev(2, B, 500)], A],
    ['a head with no revisions at all',       [], A],
    ['reordered day keys, same content',      [rev(1, A, 100)], { '2026-08-31': { mode: 'unavailable' }, '2026-08-30': { mode: 'all_day' } }],
];

describe('client and server derive the same history', () => {
    for (const [name, revisions, headDays] of CASES) {
        test(name, () => {
            const c = clientDerive(revisions, headDays, DEADLINE);
            const s = serverDerive(revisions, headDays, DEADLINE);
            assert.equal(c.lateInitial, s.lateInitial, 'lateInitial');
            assert.equal(c.changedSinceInitial, s.changedSinceInitial, 'changedSinceInitial');
            assert.equal(c.initialRevision?.revision ?? null, s.initialRevision?.revision ?? null, 'initialRevision');
            // The per-day freshness map (v21.26). deepEqual, not a field-by-field check: this one
            // is a MAP, so the ways it can drift are extra keys, missing keys and wrong instants,
            // and only a whole-value comparison covers all three. Its absence here is why a broken
            // server-side dedupe survived mutation when this field was first added.
            assert.deepEqual(c.dayChangedAt, s.dayChangedAt, 'dayChangedAt');
        });
    }

    test('the table exercises BOTH values of both flags — guard the guard', () => {
        // Two implementations that always return false would agree on every case above.
        const results = CASES.map(([, r, h]) => clientDerive(r, h, DEADLINE));
        assert.ok(results.some(r => r.lateInitial),  'no case produces lateInitial: true');
        assert.ok(results.some(r => !r.lateInitial), 'no case produces lateInitial: false');
        assert.ok(results.some(r => r.changedSinceInitial),  'no case produces changedSinceInitial: true');
        assert.ok(results.some(r => !r.changedSinceInitial), 'no case produces changedSinceInitial: false');
        assert.ok(results.some(r => r.initialRevision), 'no case finds an initial revision');
        // …and the same for the freshness map: a table where no case has two revisions would never
        // ask either copy to dedupe, so both could count a no-op resubmission as a change and agree.
        assert.ok(CASES.some(([, r]) => (r || []).length > 1), 'no case has a SECOND revision to dedupe against');
        assert.ok(results.some(r => Object.keys(r.dayChangedAt).length), 'no case produces a freshness map');
    });

    test('a form that OPENED after the initial deadline is measured against no initial deadline', () => {
        // A week created late (the scheduler missed it; a reviewer pressed Create on "first deadline
        // has passed") is legitimate, and nobody in it could have answered before the form existed.
        // Both copies must drop the boundary — or every respondent reads "Submitted after initial
        // deadline" on one side only, and a flag that differs by side is a flag nobody can trust.
        for (const [name, revisions, headDays] of CASES) {
            for (const openedAt of [DEADLINE - 1, DEADLINE, DEADLINE + 1, 0]) {
                const c = clientDerive(revisions, headDays, DEADLINE, openedAt);
                const s = serverDerive(revisions, headDays, DEADLINE, openedAt);
                const at = `${name} · opened ${openedAt}`;
                assert.equal(c.lateInitial, s.lateInitial, `lateInitial — ${at}`);
                assert.equal(c.changedSinceInitial, s.changedSinceInitial, `changedSinceInitial — ${at}`);
                assert.equal(c.initialRevision?.revision ?? null, s.initialRevision?.revision ?? null, `initialRevision — ${at}`);
                assert.deepEqual(c.dayChangedAt, s.dayChangedAt, `dayChangedAt — ${at}`);
            }
        }
        const late = [rev(1, A, 5000)];
        assert.equal(clientDerive(late, A, DEADLINE).lateInitial, true, 'the ordinary late answer is still late');
        assert.equal(clientDerive(late, A, DEADLINE, DEADLINE + 1).lateInitial, false, 'but not when the form opened after the deadline');
        assert.equal(clientDerive(late, A, DEADLINE, DEADLINE - 1).lateInitial, true, 'and a form open before it keeps the rule');
    });

    test('a reordered week is not read as a change, on either side', () => {
        // Firestore does not guarantee key order, so an object-identity or naive-stringify
        // comparison would flag every read as an amendment and fill the Manager view with noise.
        const reordered = { '2026-08-31': { mode: 'unavailable' }, '2026-08-30': { mode: 'all_day' } };
        assert.equal(clientDerive([rev(1, A, 100)], reordered, DEADLINE).changedSinceInitial, false);
        assert.equal(serverDerive([rev(1, A, 100)], reordered, DEADLINE).changedSinceInitial, false);
    });
});

describe('client and server agree who is still being asked', () => {
    // `isWithdrawn` is the second rule on this boundary, and it fails in both directions:
    //
    //   client looser than server → a person the endpoints still count as expected disappears from
    //     the reviewer's lists, so nobody chases somebody the counts say is outstanding; and
    //   client stricter → a withdrawn leaver stays in every list while the count beneath them says
    //     one fewer, which is the page disagreeing with itself in the one number a clerk acts on.
    //
    // Neither raises anything. Both are one field test, which is exactly the kind of rule that gets
    // "tidied" into a truthiness check on the side that is being edited that day.
    const SHAPES = [
        ['withdrawn',                   { withdrawn: true }],
        ['a legacy record, no field',   { memberName: 'A. One' }],
        ['an explicit false',           { withdrawn: false }],
        ['a truthy non-boolean',        { withdrawn: 'true' }],
        ['a timestamp in the flag',     { withdrawn: 1_755_000_000_000 }],
        ['an empty string',             { withdrawn: '' }],
        ['restored — fields removed',   { memberName: 'A. One', grade: 'CEA' }],
        ['null',                        null],
        ['undefined',                   undefined],
    ];

    for (const [label, participant] of SHAPES) {
        test(label, () => {
            assert.equal(clientWithdrawn(participant), serverWithdrawn(participant),
                'the two copies disagree about whether this person is still being asked');
        });
    }

    test('and they agree that a truthy non-boolean is NOT withdrawal', () => {
        // Pinned as an outcome rather than only as parity: two copies that drift the same way agree
        // perfectly and are both wrong, and this is the direction that removes a real person from a
        // list somebody rings round from.
        assert.equal(clientWithdrawn({ withdrawn: 'true' }), false);
        assert.equal(serverWithdrawn({ withdrawn: 'true' }), false);
    });
});


describe('may this withdrawal be undone? — the client and the server must agree (v21.26)', () => {
    // The SECOND rule that now exists on both sides of this boundary. The server's copy is the
    // protection; the client's decides whether the reviewer is offered an "Ask again" button at all.
    //
    // Drift is silent in the usual way and points the wrong direction: a client that quietly
    // loosens puts the button back on a case the server refuses, so the reviewer's tap produces a
    // refusal instead of the explanation the panel would otherwise have shown them.
    const DL = 1_000_000;
    const M = { initialDeadlineAt: DL, finalDeadlineAt: DL + 7 * 864e5, retentionUntil: DL + 99 * 864e5 };

    /** Each is a state a real withdrawal can be in, at a real moment in a week's life. */
    const CASES = [
        ['before the deadline, withdrawn earlier',   DL - 5000, DL - 1000],
        ['before the deadline, no stamp at all',     null,      DL - 1000],
        ['after the deadline, withdrawn after it',   DL + 5000, DL + 9000],
        ['after the deadline, withdrawn before it',  DL - 5000, DL + 9000],
        ['after the deadline, withdrawn ON it',      DL,        DL + 9000],
        ['after the deadline, one ms after it',      DL + 1,    DL + 9000],
        ['after the deadline, no stamp at all',      null,      DL + 9000],
        ['after the deadline, unreadable stamp',     NaN,       DL + 9000],
        // A finished week, which the client copy now models itself rather than leaving to the panel's
        // `closed` flag (test audit, 7 Nov 2026) — the first is the case it used to get wrong.
        ['a CLOSED week, withdrawn after the deadline', DL + 5000, M.finalDeadlineAt + 1000],
        ['ON the final deadline',                    DL + 5000, M.finalDeadlineAt],
        ['an EXPIRED week',                          DL + 5000, M.retentionUntil + 1000],
    ];

    for (const [label, withdrawnAt, now] of CASES) {
        test(label, () => {
            assert.equal(clientCanRestore(DL, withdrawnAt, now, M.finalDeadlineAt),
                serverCanRestore(M, withdrawnAt, now).ok,
                'the button and the endpoint disagree about this state');
        });
    }

    test('and the client is allowed to be wrong ONLY by offering less', () => {
        // The one direction that must never occur is the client saying yes where the server says no;
        // the reverse is merely a quiet button. This used to assert the SERVER's refusal on a closed
        // week and never ask the client (test audit, 7 Nov 2026) — which, asked, said yes. Swept over
        // every phase of the week's life, as the panel calls it, final deadline included.
        const nows = [DL - 1000, DL, DL + 9000, M.finalDeadlineAt - 1, M.finalDeadlineAt,
            M.finalDeadlineAt + 1000, M.retentionUntil, M.retentionUntil + 1000];
        let offered = 0;
        for (const now of nows) {
            for (const withdrawnAt of [null, NaN, DL - 5000, DL, DL + 1, now - 10]) {
                if (!clientCanRestore(DL, withdrawnAt, now, M.finalDeadlineAt)) continue;
                offered++;
                assert.equal(serverCanRestore(M, withdrawnAt, now).ok, true,
                    `the client offers a restore the server refuses: now ${now}, withdrawn ${withdrawnAt}`);
            }
        }
        // A client that never offered anything would pass the loop above by checking nothing.
        assert.ok(offered >= 10, `only ${offered} states offered the button — the sweep checked almost nothing`);
    });
});

describe('which phase a week is in — the reviewer\'s workspace and the server must agree', () => {
    // The overview never sends `phase`, so the workspace derives it (`phaseAt`). A client that
    // disagrees at a boundary offers Stop-asking on a week the server has closed, or stays silent
    // about a reminder the server says is overdue.
    const M = { initialDeadlineAt: 1000, finalDeadlineAt: 2000 };
    for (const now of [0, 999, 1000, 1001, 1999, 2000, 2001]) {
        test(`at ${now}`, () => assert.equal(clientPhase(M, now), serverPhase(M, now)));
    }
});

// ── THE TWO SURFACES STAY APART (v21.88) ────────────────────────────────────────────────────────
//
// `overtime.html` carries both a member's form and the reviewer's workspace, deliberately: they are
// the same subject seen from two sides, and a second page would double every contract the feature
// has. That is an argument about the PAGE. It was never an argument for one coordinator holding
// both, and for eight releases it did — until the reviewer's eight pieces of state left for
// `overtime-review-controller.js`.
//
// The failure this guards is not dramatic, which is why it needs a guard: the next reviewer feature
// is added to the coordinator because that is where the tabs are, its state joins the member's, and
// nothing fails. The eight fields only have to agree with EACH OTHER, and that is only true while
// they live together.
describe('the reviewer\'s state has one owner', () => {
    const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const app  = strip(readFileSync(new URL('./overtime-app.js', REPO_ROOT_URL), 'utf8'));
    const ctrl = strip(readFileSync(new URL('./overtime-review-controller.js', REPO_ROOT_URL), 'utf8'));

    // Named individually rather than pattern-matched: a list is what a reader checks against, and
    // each of these was a real declaration in the coordinator before the split.
    const REVIEWER_STATE = [
        'horizonGeneration', 'detailGeneration', 'selectedWeek', 'horizonByWeek',
        'reviewGrade', 'reviewDay', 'pendingWeek', 'detailFetchedAt',
    ];

    for (const field of REVIEWER_STATE) {
        test(`${field} is declared in the controller, not the coordinator`, () => {
            assert.match(ctrl, new RegExp(`(let|const)\\s+${field}\\b`),
                `${field} is no longer declared in overtime-review-controller.js`);
            assert.ok(!new RegExp(`(let|const)\\s+${field}\\b`).test(app),
                `${field} is declared in overtime-app.js again — the eight fields only hold ` +
                `together while they live together`);
        });
    }

    test('the coordinator reaches the reviewer through its published entry points only', () => {
        // A coordinator poking at the workspace directly would be the same coupling by another
        // route: it would need one of the eight fields to know what to poke. `standDown` is how the
        // page says the reviewer's side has left the screen — a tab switch, a lost session.
        const calls = [...app.matchAll(/review\.(\w+)/g)].map(m => m[1]);
        const allowed = new Set(['loadHorizon', 'selectWeek', 'wireConfirmBar', 'refreshIfStale', 'standDown']);
        const unexpected = [...new Set(calls)].filter(c => !allowed.has(c));
        assert.deepEqual(unexpected, [],
            'overtime-app.js uses a review-controller member outside its published surface');
    });

    test('the controller holds no session or identity logic', () => {
        // The split that keeps it testable and keeps auth in one place. `canReview` is the
        // coordinator's answer; the controller never re-derives it.
        for (const forbidden of ['getSession', 'ensureNamedSession', 'requirePage', 'isOvertimeReviewer', 'canReview']) {
            assert.ok(!ctrl.includes(forbidden),
                `overtime-review-controller.js references ${forbidden} — identity is the page's`);
        }
    });
});
