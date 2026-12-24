// @ts-check
/**
 * auth-state-core.js — the PURE identity state machine (AUTH_AND_SESSIONS.md → Architecture, Layer 1).
 *
 * No DOM, Firebase, localStorage, redirects or overlays: only `reduceAuthState(prevState, event) → nextState`.
 * session.js turns real signals into events and owns the single in-flight resolution; `auth-state.js` holds the
 * state. No global here for concurrent calls to race.
 *
 * **Identity states are facts about who the user is.** They are NOT page-authorisation outcomes: the same `named`
 * user is allowed on Admin and forbidden on Operations, so `login` / `forbidden` are POLICY decisions
 * (`requirePageAuth`), never states here.
 *
 * Outcomes (pinned by `session.test.mjs`): a named sign-in → `named`; a transient blip → `degraded` (retryable); any
 * other named failure → `signedOut`.
 *
 * `anonymous` and `error` have NO live producer. They stay on purpose: the policy layer answers both with `login`,
 * still right if either reappears.
 */

/** @typedef {'initialising'|'resolving'|'named'|'anonymous'|'signedOut'|'degraded'|'error'} AuthStatus */
/** @typedef {{ status: AuthStatus, member: string|null, error: string|null }} AuthState */

/** Every valid identity status. */
export const AUTH_STATUSES = Object.freeze(
    /** @type {AuthStatus[]} */ (['initialising', 'resolving', 'named', 'anonymous', 'signedOut', 'degraded', 'error']),
);

/** The state before anything has been checked. @type {AuthState} */
export const INITIAL_STATE = Object.freeze({ status: 'initialising', member: null, error: null });

/** @returns {AuthState} */
function make(/** @type {AuthStatus} */ status, /** @type {string|null} */ member, /** @type {string|null} */ error) {
    return Object.freeze({ status, member, error });
}

/**
 * Pure transition. Always returns a NEW frozen object, except that an unknown event type returns `state` unchanged.
 *
 * Events:
 *  - `RESOLVE_START { member }` — begin establishing `member`'s named identity (session.js's `ensureNamedSession`).
 *  - `NAMED { member }`         — the member's named session is confirmed.
 *  - `ANONYMOUS`                — an anonymous session is active (no live producer).
 *  - `NONE { error }`           — no session could be established; recoverable → `signedOut`.
 *  - `TRANSIENT { error }`      — a retryable blip mid-resolution → `degraded` (member preserved).
 *  - `RETRY`                    — resume from `degraded` → `resolving` (no-op from any other state).
 *  - `FATAL { error }`          — non-recoverable → `error`.
 *  - `SIGN_OUT`                 — explicit logout → `signedOut`.
 *
 * STALE events (a result from a superseded resolution) are the shell's job to prevent, not this reducer's.
 * @param {AuthState} state
 * @param {{ type: string, member?: string|null, error?: string|null }} event
 * @returns {AuthState}
 */
export function reduceAuthState(state, event) {
    const e = event || {};
    switch (e.type) {
        case 'RESOLVE_START': return make('resolving', e.member ?? null, null);
        case 'NAMED':         return make('named', e.member ?? state.member, null);
        case 'ANONYMOUS':     return make('anonymous', null, null);
        case 'NONE':          return make('signedOut', null, e.error ?? null);
        case 'TRANSIENT':     return make('degraded', state.member, e.error ?? null);
        case 'RETRY':         return state.status === 'degraded' ? make('resolving', state.member, null) : state;
        case 'FATAL':         return make('error', state.member, e.error ?? null);
        case 'SIGN_OUT':      return make('signedOut', null, null);
        default:              return state;
    }
}
