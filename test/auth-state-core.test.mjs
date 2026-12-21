// @lane hygiene
/**
 * Unit tests for auth-state-core.js — the pure identity state machine (Phase 1).
 * Pure logic, no mocks. Run as part of test:hygiene.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { reduceAuthState, INITIAL_STATE, AUTH_STATUSES } from '../auth-state-core.js';

describe('INITIAL_STATE', () => {
    test('is the frozen initialising state with no member or error', () => {
        assert.deepEqual(INITIAL_STATE, { status: 'initialising', member: null, error: null });
        assert.ok(Object.isFrozen(INITIAL_STATE));
    });
    test('AUTH_STATUSES lists exactly the seven identity states', () => {
        assert.deepEqual([...AUTH_STATUSES].sort(), [
            'anonymous', 'degraded', 'error', 'initialising', 'named', 'resolving', 'signedOut',
        ]);
    });
});

describe('reduceAuthState — each event', () => {
    const resolving = (member = 'G. Miller', error = null) => ({ status: 'resolving', member, error });
    // [what it proves, previous state, event, expected state]. Every result must also be frozen.
    const CASES = [
        ['RESOLVE_START with a member → resolving, member set', INITIAL_STATE,
            { type: 'RESOLVE_START', member: 'G. Miller' }, { status: 'resolving', member: 'G. Miller', error: null }],
        ['RESOLVE_START with no member → resolving, member null', INITIAL_STATE,
            { type: 'RESOLVE_START' }, { status: 'resolving', member: null, error: null }],
        ['NAMED → named, member set, error cleared', resolving('G. Miller', 'auth/network-request-failed'),
            { type: 'NAMED', member: 'G. Miller' }, { status: 'named', member: 'G. Miller', error: null }],
        ['NAMED without an explicit member falls back to the member being resolved', resolving('S. Boyexample'),
            { type: 'NAMED' }, { status: 'named', member: 'S. Boyexample', error: null }],
        ['ANONYMOUS → anonymous, member null', resolving(null),
            { type: 'ANONYMOUS' }, { status: 'anonymous', member: null, error: null }],
        ['NONE → signedOut, error recorded', resolving(),
            { type: 'NONE', error: 'auth/invalid-credential' }, { status: 'signedOut', member: null, error: 'auth/invalid-credential' }],
        ['TRANSIENT → degraded, member PRESERVED so RETRY can resume', resolving(),
            { type: 'TRANSIENT', error: 'auth/network-request-failed' }, { status: 'degraded', member: 'G. Miller', error: 'auth/network-request-failed' }],
        ['FATAL → error', resolving(),
            { type: 'FATAL', error: 'auth/internal-error' }, { status: 'error', member: 'G. Miller', error: 'auth/internal-error' }],
        ['SIGN_OUT → signedOut, member + error cleared', { status: 'named', member: 'G. Miller', error: null },
            { type: 'SIGN_OUT' }, { status: 'signedOut', member: null, error: null }],
        ['RETRY from degraded → resolving, member preserved', { status: 'degraded', member: 'G. Miller', error: 'auth/timeout' },
            { type: 'RETRY' }, { status: 'resolving', member: 'G. Miller', error: null }],
    ];
    for (const [title, prev, event, want] of CASES) {
        test(title, () => {
            const before = { ...prev };
            const s = reduceAuthState(prev, event);
            assert.deepEqual(s, want);
            assert.ok(Object.isFrozen(s), `${event.type} result must be frozen`);
            assert.deepEqual(prev, before, 'the previous state is never mutated');
        });
    }
});

describe('reduceAuthState — a transition that is not one returns the SAME reference', () => {
    test('RETRY from a NON-degraded state, an unknown event type, and a null event', () => {
        const named = reduceAuthState(INITIAL_STATE, { type: 'NAMED', member: 'G. Miller' });
        assert.equal(reduceAuthState(named, { type: 'RETRY' }), named, 'RETRY only resumes a degraded resolution');
        assert.equal(reduceAuthState(INITIAL_STATE, { type: 'NONSENSE' }), INITIAL_STATE);
        assert.equal(reduceAuthState(INITIAL_STATE, /** @type {any} */ (null)), INITIAL_STATE);
    });
});

describe('reduceAuthState — a lifecycle', () => {
    // The one sequence whose steps lean on each other: TRANSIENT must keep the member for RETRY to resume.
    test('a transient blip recovers: resolve → degraded → retry → named', () => {
        const s = [
            { type: 'RESOLVE_START', member: 'G. Miller' },
            { type: 'TRANSIENT', error: 'auth/network-request-failed' },
            { type: 'RETRY' },
            { type: 'NAMED' },
        ].reduce(reduceAuthState, INITIAL_STATE);
        assert.deepEqual(s, { status: 'named', member: 'G. Miller', error: null });
    });
});
