// @lane hygiene
/**
 * Unit tests for auth-state.js — the auth STORE (Phase 2). The reducer's every transition is
 * auth-state-core.test.mjs's; this proves only that the store threads its state through it.
 * Pure (the store imports only the pure reducer); no mocks. Part of test:hygiene.
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { getAuthSnapshot, dispatchAuth, _resetAuthStateForTest } from '../auth-state.js';
import { INITIAL_STATE } from '../auth-state-core.js';

beforeEach(() => _resetAuthStateForTest());

test('the store starts at INITIAL_STATE, carries each dispatch forward, and resets', () => {
    assert.equal(getAuthSnapshot(), INITIAL_STATE);
    dispatchAuth({ type: 'RESOLVE_START', member: 'G. Miller' });
    assert.equal(getAuthSnapshot().status, 'resolving');
    dispatchAuth({ type: 'NAMED' });   // no member: the reducer must have been handed the CURRENT state
    assert.deepEqual(getAuthSnapshot(), { status: 'named', member: 'G. Miller', error: null });
    const named = getAuthSnapshot();
    dispatchAuth({ type: 'RETRY' });   // a no-op transition leaves the very same snapshot
    assert.equal(getAuthSnapshot(), named);
    _resetAuthStateForTest();
    assert.equal(getAuthSnapshot(), INITIAL_STATE);
});
