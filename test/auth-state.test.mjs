// @lane hygiene
/**
 * Unit tests for auth-state.js — the auth STORE (Phase 2).
 * Pure (the store imports only the pure reducer); no mocks. Part of test:hygiene.
 */
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { getAuthSnapshot, dispatchAuth, _resetAuthStateForTest } from '../auth-state.js';

beforeEach(() => _resetAuthStateForTest());

describe('getAuthSnapshot / dispatchAuth', () => {
    test('starts at the initialising state', () => {
        assert.deepEqual(getAuthSnapshot(), { status: 'initialising', member: null, error: null });
    });
    test('dispatch updates the snapshot via the reducer', () => {
        dispatchAuth({ type: 'RESOLVE_START', member: 'G. Miller' });
        assert.equal(getAuthSnapshot().status, 'resolving');
        dispatchAuth({ type: 'NAMED', member: 'G. Miller' });
        assert.deepEqual(getAuthSnapshot(), { status: 'named', member: 'G. Miller', error: null });
    });
    test('the snapshot is always a frozen object', () => {
        dispatchAuth({ type: 'NAMED', member: 'G. Miller' });
        assert.ok(Object.isFrozen(getAuthSnapshot()));
    });
});

describe('a no-op transition', () => {
    test('leaves the very same snapshot (unknown event, or RETRY from a state that is not degraded)', () => {
        const before = getAuthSnapshot();
        dispatchAuth({ type: 'NONSENSE' });
        dispatchAuth({ type: 'RETRY' });
        assert.equal(getAuthSnapshot(), before);
    });
});

describe('_resetAuthStateForTest', () => {
    test('resets the state', () => {
        dispatchAuth({ type: 'NAMED', member: 'X' });
        _resetAuthStateForTest();
        assert.deepEqual(getAuthSnapshot(), { status: 'initialising', member: null, error: null });
    });
});
