// @ts-check
/**
 * session.js — Shared auth/session helpers for every protected page and the Calendar.
 *
 * Owns: the session constants, localStorage session read/write/clear, the Firebase Auth sign-in lifecycle
 * (ensureNamedSession → ensureFirebaseSession), and the expired-identity teardown.
 * Does NOT own: the sign-in UI (login-overlay.js), what a page does when its session fails (page-session.js), page
 * access (auth-policy.js), Firestore writes, or account email/surname derivation (auth-identity.js — its header
 * carries the lock-out warning).
 */

import { auth, authReady, currentUserAfterBoot, nameToEmail, signInWithEmailAndPassword, signOut as firebaseSignOut, probeResetAtMs } from './firebase-client.js';
import { surnamePassword, credentialCandidatesFor, isCredentialRejection, sessionPredatesReset } from './auth-identity.js';
import { noDefaultKey, planSilentAttempt, afterRecheck, throttledNote, remembersRefusal, sessionStartMs, renewedExpiry, AUTH_RESTORE_TIMEOUT_MS } from './silent-sign-in.js';
import { lsGet, lsSet, lsDel } from './ls.js';
import { CALENDAR_SNAPSHOT, SELECTED_MEMBER, TEAM_VIEW, VIEWED_MONTH_AT } from './storage-keys.js';
import { CONFIG } from './roster-data.js';
import { dispatchAuth } from './auth-state.js';
import { isStandalone } from './display-mode.js';

// A DEFINITIVE credential rejection resolves to 'none' + a re-sign-in prompt, NEVER an anonymous fallback
// (AUTH_AND_SESSIONS.md → "A credential rejection never falls back"): the rules would silently deny every write an
// anonymous session made.

/**
 * Feed the auth STORE, wrapped so a store error can NEVER break the auth path. @param {{ type: string, member?:
 * string|null, error?: string|null }} event
 */
function _feedAuth(event) {
    try { dispatchAuth(event); } catch (e) { console.error('[Auth] store feed failed', e); }
}

/** The resolved Firebase identity as a terminal store event. */
function _syncAuthTerminal(/** @type {string} */ name) {
    const ev = terminalAuthEvent({ named: getFirebaseIdentity() === 'named', stalled: _authStartStalled, error: getFirebaseAuthError() ?? null });
    _feedAuth(ev.type === 'NAMED' ? { ...ev, member: name } : ev);
}

/**
 * The store event a resolved sign-in ends on. Pure, so its one rule can be pinned:
 *
 * A STALLED START-UP IS NOT A SIGN-OUT. When Firebase Auth's start-up outruns `AUTH_READY_TIMEOUT_MS` nothing is
 * known about the member, and `NONE` would clear the 60-day session. `TRANSIENT` keeps it, shows the sign-in WITHOUT
 * clearing, and reloads into the identity if it lands late. A genuine refusal is still `NONE`.
 * @param {{ named: boolean, stalled: boolean, error: string|null }} r
 * @returns {{ type: 'NAMED' } | { type: 'TRANSIENT', error: string } | { type: 'NONE', error: string|null }}
 */
export function terminalAuthEvent({ named, stalled, error }) {
    if (named)   return { type: 'NAMED' };
    if (stalled) return { type: 'TRANSIENT', error: error ?? 'auth/timeout' };
    // NOR IS A FAILURE THAT NEVER REACHED AN ANSWER (network, internal error, rate limit): AUTH_AND_SESSIONS.md 23,
    // "destroys nothing". The same codes the retry treats as transient, so the two cannot disagree.
    if (isTransientAuthError(error ?? undefined)) return { type: 'TRANSIENT', error: /** @type {string} */ (error) };
    return { type: 'NONE', error };
}

export const AUTH_KEY    = 'myb_admin_session';
export const SESSION_MS  = 60 * 24 * 60 * 60 * 1000; // 60 days — the ONE session lifetime
export const SESSION_VER = 2; // bump to force all existing sessions to re-login

// 60 DAYS (owner), and NO idle cutoff (AUTH_AND_SESSIONS.md 2) — renewed on each open in the INSTALLED app only
// (owner decision). The bound is not what protects an account: every genuine revocation is immediate. No idle clock
// is kept: a dormant policy gets "restored" by someone who assumes it was load-bearing.

/** @type {(value: any) => void} */
let _sessionResolve;
/**
 * Resolves once this page's Firebase Auth session is settled: true (active), false (failed or non-auth path).
 * @type {Promise<boolean>}
 */
export const sessionReady = /** @type {Promise<boolean>} */ (new Promise(r => (_sessionResolve = r)));
/**
 * Call once per page-load from the page coordinator. Pages call ensureNamedSession(), never ensureFirebaseSession().
 * @param {boolean | Promise<boolean>} result - ensureNamedSession()'s promise, or false on the non-auth path
 * @returns {void}
 */
export function resolveSession(result) { _sessionResolve(result); }

/**
 * The Firebase Auth identity `ensureFirebaseSession` last established: 'named' (email === nameToEmail(name)) or
 * 'none'. There is NO anonymous third value (AUTH_AND_SESSIONS.md 9). The Calendar's own access decision reads the
 * restored user instead.
 * @type {'named' | 'none'}
 */
let _fbIdentity = 'none';

/** @type {string | undefined} The auth error code behind the last non-'named' outcome. */
let _fbAuthError;

/** How long a page waits for Firebase Auth to start before treating it as a (transient) failure. */
const AUTH_READY_TIMEOUT_MS = 20000;
/**
 * Monotonic auth-attempt generation (stale-completion guard). A timed-out attempt cannot be CANCELLED and can resolve
 * LATE, after a newer one won; a superseded attempt drops ALL its terminal writes.
 */
let _authGen = 0;
/** The generation an explicit clearSession() took — see `landedUnwanted`. */
let _clearedGen = -1;
/** The attempt whose surname recheck got no answer — see `weighResetProbe`. */
let _recheckUnansweredGen = -1;
/** The member the CURRENT generation is signing in — see `landedUnwanted`. @type {string|null} */
let _genName = null;

/** Exported for session.test.mjs only. @returns {'named' | 'none'} */
export function getFirebaseIdentity() { return _fbIdentity; }

/** Is the session the member's own named account? @returns {boolean} */
export function firebaseSessionIsNamed() { return _fbIdentity === 'named'; }

/** Is this Firebase user the member's own named account? @param {{ isAnonymous?: boolean, email?: string|null }|null|undefined} user @param {string} name */
const isAccountOf = (user, name) => !!user && !user.isAnonymous && user.email === nameToEmail(name);

/**
 * Is the LIVE Firebase user (`auth.currentUser`, ground truth — never `_fbIdentity`) this member's account? The
 * sign-in card asks before opening the page on a late answer: after a sign-out, in any tab, it opens nothing.
 * @param {string} name
 * @returns {boolean}
 */
export function signedInAs(name) {
    return isAccountOf(auth.currentUser, name);
}

/** The auth error code behind the last non-'named' outcome, or undefined. @returns {string | undefined} */
export function getFirebaseAuthError() { return _fbAuthError; }

/** Defined in silent-sign-in.js, which says why there. */
export { AUTH_RESTORE_TIMEOUT_MS };

/**
 * Who the IndexedDB restore found: the one boot answer (`authBootstrap`, firebase-client.js), read as GROUND TRUTH,
 * so a member who signed out after boot reads as signed out.
 *
 * BOUNDED, and **resolves `null` on timeout rather than rejecting**: every caller treats null as "nobody is signed
 * in", and a rejection would go unhandled.
 * @param {number} [timeoutMs] override, for tests
 * @returns {Promise<any>} the restored user, or null
 */
export function restoreFirstAuthUser(timeoutMs = AUTH_RESTORE_TIMEOUT_MS) {
    return currentUserAfterBoot(timeoutMs);
}

/** Pre-warmed restore promise from primeAuth(), consumed exactly once. @type {Promise<any>|null} */
let _primedAuthUser = null;
let _authPrimed     = false;

/** @returns {Promise<any>|null} null when not primed */
function _consumePrimedAuthUser() {
    const p = _primedAuthUser;
    _primedAuthUser = null;
    return p;
}

/**
 * Pre-warm Firebase Auth restoration when the login overlay mounts, so the restore overlaps the user's typing.
 * Best-effort, one-shot per page, no security change.
 * @returns {void}
 */
export function primeAuth() {
    if (_authPrimed) return;
    _authPrimed = true;
    _primedAuthUser = Promise.resolve(authReady)
        .then(() => restoreFirstAuthUser())
        .catch(() => null);
}

// The rules of the sign-in nobody typed are silent-sign-in.js's (pure). This module reads and writes their memory.

/** What a failure calls itself, for the console. @param {unknown} err @returns {string|undefined} */
const codeOrMessage = (err) => /** @type {{ code?: string }|null|undefined} */ (err)?.code ?? /** @type {{ message?: string }|null|undefined} */ (err)?.message;

/**
 * The surname default was definitively REJECTED for an account that exists: remember it, so later implicit attempts
 * stop repeating a doomed request.
 * @param {string} name @param {string} candidate  the password refused @param {string|undefined} code
 */
function rememberRefusedSurname(name, candidate, code) {
    if (candidate === surnamePassword(name) && remembersRefusal(code)) lsSet(noDefaultKey(name), String(Date.now()));
}

/**
 * The ordered password candidates (AUTH_AND_SESSIONS.md → "The gated dual-attempt" and "Re-establishing on page
 * load"): typed → `credentialCandidatesFor`; page load → the surname only, while this device has not seen it refused
 * or a reset recheck is due (silent-sign-in.js has why).
 * @param {string} name @param {string|undefined} password  as typed; absent on a page load @param {number} gen  this attempt
 * @returns {ReturnType<typeof planSilentAttempt>}
 */
function passwordPlan(name, password, gen) {
    if (password != null) return { candidates: credentialCandidatesFor(name, password), recheck: false, held: null };
    return planSilentAttempt({ surname: surnamePassword(name), stored: lsGet(noDefaultKey(name)), now: Date.now(), unansweredThisAttempt: _recheckUnansweredGen === gen, online: navigator.onLine });
}

/**
 * NOT A SESSION THE LAST RESET WAS AIMED AT (AUTH_AND_SESSIONS.md 23): a silent re-sign-in on a session older than
 * the last admin reset is exactly the lost phone the reset meant to sign out. So the silent path probes for the reset
 * BEFORE signing in (the sign-in announces the user, and the Calendar would grant first). The probe's answer:
 *   · predates the reset → `end`: refuse, end the local session, make the holder type a password
 *   · could not be confirmed → `end`: no silent sign-in, but DESTROY NOTHING (treated as unreachable); a rate limit
 *     is remembered, so the next loads do not add to it (silent-sign-in.js)
 *   · the probe says the password is wrong → `stop`: remembered, and never re-sent
 *   · otherwise → `sign-in`.
 * A TYPED sign-in never comes here.
 * @param {Awaited<ReturnType<typeof probeResetAtMs>>} resetAt @param {string} name
 * @param {boolean} recheck  a flagged device asking again @param {number} gen  this attempt
 * @returns {{ next: 'sign-in'|'stop'|'end', error?: string }}
 */
function weighResetProbe(resetAt, name, recheck, gen) {
    if (recheck) {
        const after = afterRecheck(resetAt);
        if (after.note) lsSet(noDefaultKey(name), String(Date.now()));
        if (after.unanswered) _recheckUnansweredGen = gen;
    } else if (resetAt === 'throttled') lsSet(noDefaultKey(name), throttledNote(Date.now()));
    // THE PROBE IS A SIGN-IN, SO ITS REFUSAL IS ONE: going on would send two wrong-password requests from the
    // station's one address and its shared throttle.
    if (resetAt === 'credential') {
        lsSet(noDefaultKey(name), String(Date.now()));
        return { next: 'stop', error: 'auth/invalid-credential' };
    }
    if (resetAt === null || resetAt === 'throttled') {
        console.warn('[Auth] silent sign-in held — could not confirm the last password reset');
        return { next: 'end', error: resetAt === 'throttled' ? 'auth/too-many-requests' : 'auth/reset-check-unavailable' };
    }
    if (!sessionPredatesReset(_sessionCreatedMs(), resetAt)) return { next: 'sign-in' };
    lsDel(AUTH_KEY);
    lsDel(CALENDAR_SNAPSHOT);
    // The device the reset was meant to sign out stops receiving that member's notices too.
    releasePushForEndingHold();
    console.warn('[Auth] silent sign-in refused — this device signed in before the last password reset');
    // Named, so Operations' banner can tell it apart. Not transient: the session is gone, so nothing retries.
    return { next: 'end', error: 'auth/session-predates-reset' };
}

/**
 * Must a sign-in that has just landed be undone? Only a SUPERSEDED attempt's, and only when nobody newer owns the
 * account.
 *
 * LANDED AFTER A SIGN-OUT: a request the overlay gave up on can still land, leaving Firebase signed in with no app
 * session on a shared device. Undo it only when clearSession() is the LAST thing that happened. Likewise when the
 * superseding attempt is for a DIFFERENT member: this late sign-in replaced theirs on the shared `auth` — unless
 * their sign-in has already landed on top.
 * @param {number} gen  the attempt that landed @param {string} name  whose it was @param {string} email
 */
function landedUnwanted(gen, name, email) {
    if (gen === _authGen) return false;
    if (_authGen === _clearedGen) return true;
    const on = auth.currentUser?.email;
    return _genName !== name && !(on && on.toLowerCase() !== email.toLowerCase());
}

/**
 * Guarantee a live Firebase Auth session for a logged-in member. A returning member skips the login handler, so
 * without this no write carries the bound name the rules need (AUTH_AND_SESSIONS.md 4, 9, 19).
 *
 * 1. Restore the persisted session from IndexedDB — free, no network.
 * 2. signInWithEmailAndPassword — the password candidates, in order.
 * 3. Otherwise 'none'. No account self-heal (Operations → Set up accounts provisions) and no anonymous fallback; the
 *    code from step 2 is in getFirebaseAuthError().
 * @param {string} name - Member display name (exact teamMembers match)
 * @param {number} [_gen] - Internal: the caller's auth-attempt generation; a direct call takes a fresh one.
 * @param {string} [password] - as TYPED (`credentialCandidatesFor`). ABSENT on a page load: only the derived surname
 *   is tried, so a MIGRATED member fails cleanly and the page re-shows the login overlay (AUTH_AND_SESSIONS.md →
 *   "Re-establishing on page load").
 * @returns {Promise<boolean>} true if a Firebase Auth session is active afterwards
 */
export async function ensureFirebaseSession(name, _gen, password) {
    // A superseded attempt (`_authGen`) drops its terminal writes via `commit`/`recordError`.
    const gen = _gen ?? ++_authGen;
    if (_gen == null) _genName = name;
    const fresh = () => gen === _authGen;
    /**
     * Publish the identity, only if this attempt is still current. @param {'named'|'none'} identity @param {boolean}
     * result @returns {boolean}
     */
    const commit = (identity, result) => { if (fresh()) _fbIdentity = identity; return result; };
    /** @param {string|undefined} code */
    const recordError = (code) => {
        if (!fresh()) return;
        _fbAuthError = code;
    };

    // ONLY while still current: a SUPERSEDED retry would clobber the winner's identity while the store reads 'named'.
    if (fresh()) { _fbIdentity = 'none'; _fbAuthError = undefined; }
    // BOUNDED: with browser storage wedged `authReady` never settles. A timeout is TRANSIENT.
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let _readyTimer;
    const _ready = await Promise.race([
        authReady.then(() => true),
        new Promise(r => { _readyTimer = setTimeout(() => r(false), AUTH_READY_TIMEOUT_MS); }),
    ]);
    clearTimeout(_readyTimer);
    if (!_ready) { recordError('auth/timeout'); if (fresh()) _authStartStalled = true; return commit('none', false); }
    // The primed promise is awaited for its TIMING only and the VALUE read fresh: it may be minutes old, and on a
    // shared device hold the previous member's user.
    await _consumePrimedAuthUser();
    const existing = auth.currentUser || await restoreFirstAuthUser();
    // Gen-guard EVERY shared-auth mutation from here down: a SUPERSEDED attempt would replace the WINNING session on
    // the shared `auth` (silent permission-denied writes).
    // NOT when a password was TYPED: a restored session is no proof the typed password is right, and would renew an
    // expired session with ANY password.
    const sameMember = isAccountOf(existing, name);
    if (password == null && sameMember) return commit('named', true);
    if (!fresh()) return commit('none', false);
    // Reuse a persisted session only when it is the expected member's; otherwise sign out and re-authenticate.
    //
    // THE SAME MEMBER'S RESTORED ACCOUNT IS NOT SIGNED OUT FIRST: one mistyped password would destroy a working
    // sign-in in every tab. The typed password is still SENT, a wrong one still ends 'none', and it never renews an
    // expired local session (AUTH_AND_SESSIONS 1).
    if (existing && !sameMember) {
        // A sign-out the browser cannot complete ENDS this attempt and never rejects it: every write page hands this
        // promise to resolveSession() with no catch. TRANSIENT: the SDK has already dropped the user, so the retry
        // finds nobody to sign out.
        try {
            await firebaseSignOut(auth);
        } catch (err) {
            console.warn('[Auth] could not sign out the account restored here — sign-in attempt ended:', codeOrMessage(err));
            recordError('auth/previous-user-shed-failed');
            return commit('none', false);
        }
        // Re-check AFTER the await: an attempt superseded during it would replace the WINNING session, and
        // writeWithClaimRetry cannot heal a wrong-identity token.
        if (!fresh()) return commit('none', false);
    }

    const email = nameToEmail(name);
    const plan = passwordPlan(name, password, gen);
    if (plan.held) { recordError(plan.held); return commit('none', false); }
    const { candidates, recheck } = plan;
    /** @type {string|undefined} */
    let   lastError;
    let   nonCredentialStop = false;   // true → we stopped on a NON-credential error (network etc.)

    for (const candidate of candidates) {
        if (!fresh()) return commit('none', false);
        if (password == null) {
            const resetAt = await probeResetAtMs(email, candidate, name, 5000);
            if (!fresh()) return commit('none', false);
            const { next, error } = weighResetProbe(resetAt, name, recheck, gen);
            if (next === 'stop') { lastError = error; break; }
            if (next === 'end') { recordError(error); return commit('none', false); }
        }
        try {
            await signInWithEmailAndPassword(auth, email, candidate);
            if (landedUnwanted(gen, name, email)) {
                await firebaseSignOut(auth).catch(() => {});
                return false;
            }
            // The surname default WORKED (again, after an admin reset): re-arm the silent recovery for this device.
            if (candidate === surnamePassword(name)) lsDel(noDefaultKey(name));
            return commit('named', true);
        } catch (e) {
            const _e = /** @type {any} */ (e);
            lastError = _e.code;
            // The code only: the account's email IS the member's name, and a shared PC's console is readable by
            // whoever is next.
            console.warn('[Auth] signIn failed:', _e.code);
            rememberRefusedSurname(name, candidate, _e.code);
            // A definitive rejection → try the next candidate. Anything else is not a password problem: stop.
            if (!isCredentialRejection(_e.code)) { nonCredentialStop = true; break; }
        }
    }

    recordError(lastError);

    // Only a transient code is retried (`ensureNamedSession`).
    console.warn(nonCredentialStop
        ? '[Auth] Named session not established (non-credential failure). Error:'
        : '[Auth] Credential rejected (definitive). Error:', lastError);
    return commit('none', false);
}

/**
 * Auth codes worth a quiet retry. A persistent code (user-not-found / invalid-credential) needs a human. @type
 * {Set<string>}
 */
const _TRANSIENT_AUTH_CODES = new Set([
    'auth/network-request-failed', 'auth/timeout', 'auth/too-many-requests', 'auth/internal-error',
    // The pre-sign-in reset check got no answer. NAMED, so a broken probe shows wherever a sign-in error surfaces.
    'auth/reset-check-unavailable',
    // The account restored here could not be signed out before a member's sign-in: a storage failure.
    'auth/previous-user-shed-failed',
]);

/** @param {string|undefined} code @returns {boolean} */
export function isTransientAuthError(code) { return !!code && _TRANSIENT_AUTH_CODES.has(code); }

/** Firebase Auth's START-UP outran AUTH_READY_TIMEOUT_MS. Not retried: each retry waits on the same start-up. */
let _authStartStalled = false;

/**
 * Transient, AND worth retrying a moment later. Not a rate limit (another request only adds to it, and the station
 * shares one address), nor a stalled start-up.
 */
function _worthRetrying() {
    const code = getFirebaseAuthError();
    return isTransientAuthError(code) && code !== 'auth/too-many-requests' && !_authStartStalled;
}

/**
 * Ensure the member's OWN named Firebase session. A transient failure is retried a couple of times; a persistent one
 * is not — the caller prompts a re-login.
 * @param {string} name
 * @param {{ retries?: number, delayMs?: number, password?: string }} [opts] - `password` as TYPED in the login
 *   overlay; omit on a page load
 * @returns {Promise<boolean>} true if it is safe to proceed (a named session is active)
 */
export async function ensureNamedSession(name, { retries = 2, delayMs = 300, password } = {}) {
    const gen = ++_authGen;
    _genName = name;
    _feedAuth({ type: 'RESOLVE_START', member: name });   // store: resolving
    _authStartStalled = false;
    let ok = await ensureFirebaseSession(name, gen, password);
    let attempt = 0;
    // A superseded attempt stops retrying (and dispatching stale events).
    while (!ok && attempt < retries && gen === _authGen && _worthRetrying()) {
        _feedAuth({ type: 'TRANSIENT', error: getFirebaseAuthError() ?? null });   // store: degraded
        attempt++;
        await new Promise(r => setTimeout(r, delayMs * attempt));
        _feedAuth({ type: 'RETRY' });   // store: resolving again
        ok = await ensureFirebaseSession(name, gen, password);
    }
    if (gen !== _authGen) {
        // Superseded: MUST NOT publish terminal state, but must not report a SPURIOUS failure either. Success only if
        // this attempt reached named AND the LIVE user is this member.
        return ok && signedInAs(name);
    }
    _syncAuthTerminal(name);
    const named = firebaseSessionIsNamed();
    if (named) {
        refreshClaimsIfStale(CONFIG.CLAIM_EPOCH);   // B3 sweep (fire-and-forget; one-shot per device)
        // THE INSTALLED APP'S RENEWAL, ON EVERY PAGE BUT THE CALENDAR: this attempt makes the page's own reconcile
        // stand down before it renews, so somebody who only opens Pay or Admin would otherwise be signed out after 60
        // days. A typed password is a sign-in, already new.
        const live = getSession();
        if (live && password == null && auth.currentUser) void renewWhenServerVouches(live, auth.currentUser);
    }
    return ok && named;
}

/** The last CONFIG.CLAIM_EPOCH this device refreshed for. */
const CLAIM_EPOCH_KEY = 'myb_claim_epoch';

/**
 * Claim-refresh sweep (AUTH_AND_SESSIONS.md → "Write isolation (B0–B3)"): force one ID-token refresh per device when
 * `CONFIG.CLAIM_EPOCH` advances, so a token minted before a new claim picks it up now. Fire-and-forget.
 * @param {number} epoch  CONFIG.CLAIM_EPOCH
 * @returns {Promise<void>}
 */
export async function refreshClaimsIfStale(epoch) {
    try {
        if (!epoch) return;
        const seen = parseInt(lsGet(CLAIM_EPOCH_KEY) || '0', 10) || 0;
        if (seen >= epoch) return;
        const user = auth.currentUser;
        if (!user) return;
        await user.getIdToken(true);
        lsSet(CLAIM_EPOCH_KEY, String(epoch));
    } catch { /* best-effort — the token self-heals on the ~hourly refresh cycle */ }
}

/**
 * Read and validate the local session: null if missing, past its 60-day expiry or version-stale. PURELY A READ
 * (AUTH_AND_SESSIONS.md 2).
 *
 * ⚠️ Passive expiry clears localStorage only — it does NOT sign Firebase out: this runs synchronously at module eval,
 * and an async sign-out would race the Calendar's `decideAccess`. A lingering Firebase identity is NOT harmless: it
 * keeps real Firestore access on a shared device. `reconcileExpiredIdentity()` is the coordinated teardown, run by
 * the Calendar and every protected page.
 */
export function getSession() {
    try {
        const raw = lsGet(AUTH_KEY);
        if (!raw) return null;
        const s = JSON.parse(raw);
        // FAIL CLOSED ON AN UNREADABLE EXPIRY: every comparison with undefined/NaN is false, so it would never
        // expire. The Calendar's own-roster copy goes with the session.
        if (!Number.isFinite(s.expiry) || Date.now() > s.expiry) { lsDel(AUTH_KEY); lsDel(CALENDAR_SNAPSHOT); return null; }
        if ((s.ver || 1) < SESSION_VER) { lsDel(AUTH_KEY); lsDel(CALENDAR_SNAPSHOT); return null; }
        // …and so is one with no NAME: every caller derives the account from it.
        if (typeof s.name !== 'string' || !s.name.trim()) { lsDel(AUTH_KEY); lsDel(CALENDAR_SNAPSHOT); return null; }
        // A read never extends `expiry`; only `renewInstalledSession` does.
        return s;
    } catch { return null; }
}

/**
 * When this device's local session was created, or null. An older session derives it from its expiry. @returns
 * {number|null}
 */
function _sessionCreatedMs() {
    try {
        const s = JSON.parse(lsGet(AUTH_KEY) || 'null');
        if (!s) return null;
        if (Number.isFinite(s.createdAt)) return s.createdAt;
        return Number.isFinite(s.expiry) ? s.expiry - SESSION_MS : null;
    } catch { return null; }
}


/**
 * Persist a new session — `SESSION_MS` from sign-in.
 *
 * SOMEBODY THIS DEVICE WAS NOT ALREADY HOLDING STARTS ON THEIR OWN MONTH (owner, 25 Dec 2026): whose calendar was open,
 * Team View and the month browsed to (1 Jan 2027) were the last person's choice. The same person confirming a session still held keeps them.
 * @param {string} name
 * @returns {boolean} false when storage is blocked (lsSet swallows the error). The caller then fails the sign-in
 *   cleanly rather than loop: Firebase signed in, but getSession() for ever null.
 */
export function saveSession(name) {
    if (getSession()?.name !== name) { lsDel(SELECTED_MEMBER); lsDel(TEAM_VIEW); lsDel(VIEWED_MONTH_AT); }
    const now = sessionStartMs(auth.currentUser, nameToEmail(name), Date.now());
    const payload = JSON.stringify({
        name,
        ver:    SESSION_VER,
        expiry: now + SESSION_MS,
        // The server's record where available, never a wrong device clock (`sessionStartMs`): compared with the
        // server's `resetAt` before any silent re-sign-in.
        createdAt: now,
    });
    lsSet(AUTH_KEY, payload);
    return lsGet(AUTH_KEY) === payload;
}

/**
 * What this device holds of whoever is signed in: their session, and the Calendar's copy of their roster, which a shared device must not keep. EVERY sign-out ends
 * here. The menu's does it FIRST, before the two seconds its push record can take on a weak signal: the page closed in those left them signed in (1 Jan 2027).
 * Firebase's own identity is `clearSession`'s to end, or the next load's (`reconcileExpiredIdentity`), which releases that record too.
 */
export function forgetSession() {
    lsDel(AUTH_KEY);
    lsDel(CALENDAR_SNAPSHOT);
}

/** The user-initiated logout: clear localStorage AND sign out of Firebase. The page reloads straight after. */
export function clearSession() {
    // This sign-out SUPERSEDES any in-flight ensureNamedSession, which would otherwise dispatch a late NAMED after
    // it.
    _clearedGen = ++_authGen;
    forgetSession();
    firebaseSignOut(auth).catch((/** @type {unknown} */ err) => console.warn('[Auth] signOut failed:', err));
    _feedAuth({ type: 'SIGN_OUT' });   // store: signedOut
}

/**
 * Sign out a Firebase identity that has OUTLIVED its local app session, AFTER the restore. Runs on the Calendar and
 * at every protected page's init, so a deep link tears it down too. Login-safe: it stands down if a login/logout
 * bumped `_authGen` meanwhile, and re-checks getSession(). Anonymous identities are left alone.
 * @returns {Promise<void>}
 */
export async function reconcileExpiredIdentity() {
    const gen = _authGen;
    try { await authReady; } catch { return; }
    // On a COLD restore auth.currentUser is still null, so resolve the first emission.
    const u = auth.currentUser || (gen === _authGen ? await restoreFirstAuthUser().catch(() => null) : null);
    if (gen !== _authGen) return;                    // a login/logout now owns the identity — stand down
    if (!u || u.isAnonymous) return;                 // no lingering NAMED identity
    const live = getSession();
    // A valid session is never ended here. In the installed app it is RENEWED — only now, with the member's own
    // account restored (silent-sign-in.js → "The installed app stays signed in").
    if (live) { void renewWhenServerVouches(live, u); return; }
    // The push record FIRST, while the expired member is still the identity: only they can delete it.
    await releasePushForEndingHold();
    // …or anybody else did, by a route that moves no generation: the sign-out below signs out whoever is current.
    if (gen !== _authGen || getSession() || auth.currentUser !== u) return;
    try {
        await firebaseSignOut(auth);
        console.warn('[Auth] Signed out a Firebase identity whose local session had expired (Finding #9).');
    } catch (err) {
        console.warn('[Auth] expired-identity signOut failed:', /** @type {{ message?: string }|null|undefined} */ (err)?.message);
    }
}

/**
 * Running from the home screen of a phone or tablet: the personal device (silent-sign-in.js says why). An app
 * installed on a computer keeps the fixed lifetime.
 */
function installedApp() {
    try {
        return isStandalone() && globalThis.matchMedia?.('(pointer: coarse)')?.matches === true;
    } catch { return false; }
}

/** How recently the server must have issued the account's token for a renewal. */
const TOKEN_FRESH_MS = 65 * 60_000;

/**
 * Renew only once the SERVER has vouched for the account (a token issued within the hour): the restored user comes
 * from this device's storage, and a disabled account is refused only at its next token refresh. So a leaver's phone
 * stops renewing within the hour. Fire-and-forget; never throws.
 * @param {{ name: string, expiry: number }} live @param {import('firebase/auth').User} u
 * @returns {Promise<boolean>} whether the session was renewed
 */
export async function renewWhenServerVouches(live, u) {
    try {
        if (!installedApp()) return false;   // a tab or a desktop: no token work at all
        const r = await u.getIdTokenResult();
        if (!(Date.now() - Date.parse(r?.issuedAtTime ?? '') < TOKEN_FRESH_MS)) return false;
        if (auth.currentUser !== u || getSession()?.name !== live.name) return false;   // somebody else since
        return renewInstalledSession(live, u, { installed: true });
    } catch { return false; }
}

/**
 * In the installed app, move a live session's expiry to `SESSION_MS` from now — at most daily, and only for the
 * member's OWN restored account. Its START is kept, since the reset check compares it (`sessionPredatesReset`).
 * Exported for its test. Never throws.
 * @param {{ name: string, expiry: number }} session  the live session, as `getSession()` returned it
 * @param {{ email?: string|null, isAnonymous?: boolean }|null|undefined} user  the restored Firebase user
 * @param {{ installed?: boolean, now?: number }} [opts]  for tests
 * @returns {boolean} whether the session was renewed
 */
export function renewInstalledSession(session, user, { installed = installedApp(), now = Date.now() } = {}) {
    try {
        if (!user || user.isAnonymous || user.email !== nameToEmail(session.name)) return false;
        const next = renewedExpiry({ expiry: session.expiry, installed, now, sessionMs: SESSION_MS });
        if (next === null) return false;
        const createdAt = _sessionCreatedMs();
        const payload = JSON.stringify({ ...session, expiry: next, ...(createdAt === null ? {} : { createdAt }) });
        lsSet(AUTH_KEY, payload);
        return lsGet(AUTH_KEY) === payload;
    } catch { return false; }
}

/**
 * Release this device's push record when a member's hold ends WITHOUT a sign-out, else a station PC keeps receiving
 * the departed member's targeted notices. Loaded on demand; never throws.
 * @returns {Promise<void>}
 */
export async function releasePushForEndingHold() {
    try {
        const { releaseDevicePush } = await import('./notif.js');
        await releaseDevicePush();
    } catch (err) {
        console.warn('[Auth] could not release this device\'s push record:', /** @type {{ message?: string }|null|undefined} */ (err)?.message);
    }
}

/** The whole access decision's deadline, in ms — the Calendar's (`resolveAccess`). */
export const ACCESS_DECISION_BUDGET_MS = 6500;
