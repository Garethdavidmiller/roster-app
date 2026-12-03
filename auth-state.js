// @ts-check
/**
 * auth-state.js — the auth STORE (AUTH_AND_SESSIONS.md → Architecture, the store).
 *
 * Holds the single identity state (reduced by auth-state-core.js) and lets the rest of the app READ it
 * (`getAuthSnapshot`). There is no subscription: every page decides once, from a snapshot, so do not read a
 * page as reacting to a later change of state. The Firebase/localStorage I/O is the existing `session.js`, which
 * FEEDS this store via `dispatchAuth()` — reusing the proven auth path rather than re-wrapping Firebase keeps
 * the dependency graph ACYCLIC:
 *
 *     session.js → auth-state.js → auth-state-core.js
 *
 * `auth-state.js` imports NEITHER `session.js` NOR `firebase-client.js`.
 *
 * `session.js` feeds the store purely as a side-effect (wrapped so a store error can never break auth). The
 * store is CONSUMED via the policy layer: `guardNamedSession` (page-session.js), which every named page runs,
 * and paycalc call `requirePage(getAuthSnapshot(), …)` (auth-policy.js), and the forced password overlay
 * reads it. ONLY the session.js bridge dispatches; everything else reads a snapshot once.
 */
import { reduceAuthState, INITIAL_STATE } from './auth-state-core.js';

/** @typedef {import('./auth-state-core.js').AuthState} AuthState */

/** @type {AuthState} */
let _state = INITIAL_STATE;

/** The current identity snapshot (always a frozen AuthState). @returns {AuthState} */
export function getAuthSnapshot() {
    return _state;
}

/**
 * Feed an event into the store (the session.js bridge is the only production caller). A no-op transition —
 * the reducer returning the SAME state — leaves the snapshot as it was.
 * @param {{ type: string, member?: string|null, error?: string|null }} event
 */
export function dispatchAuth(event) {
    _state = reduceAuthState(_state, event);
}

/** Test-only: reset the store to INITIAL_STATE. Not used in production. */
export function _resetAuthStateForTest() {
    _state = INITIAL_STATE;
}
