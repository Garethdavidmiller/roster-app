// @ts-check
/**
 * auth-state.js — the auth STORE (AUTH_AND_SESSIONS.md → Architecture, the store).
 *
 * Holds the single identity state (reduced by auth-state-core.js) for the rest of the app to READ
 * (`getAuthSnapshot`). There is no subscription: every page decides once, from a snapshot, so do not read a page as
 * reacting to a later change. `session.js` does the Firebase/localStorage I/O and is the ONLY thing that dispatches
 * (wrapped, so a store error can never break auth). The policy layer (`requirePage`) and the forced password overlay
 * read.
 *
 * The dependency graph stays ACYCLIC — this imports NEITHER `session.js` NOR `firebase-client.js`:
 *
 *     session.js → auth-state.js → auth-state-core.js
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
 * Feed an event into the store (session.js is the only production caller).
 * @param {{ type: string, member?: string|null, error?: string|null }} event
 */
export function dispatchAuth(event) {
    _state = reduceAuthState(_state, event);
}

/** Test-only: reset the store to INITIAL_STATE. Not used in production. */
export function _resetAuthStateForTest() {
    _state = INITIAL_STATE;
}
