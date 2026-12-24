// @ts-check
/**
 * page-start.js — ONE page start-up for every page that opens the shared sign-in card (the Template Method pattern:
 * this module owns the ORDER and the two decisions; each page supplies only its own parts), so no page can forget a
 * step on one path.
 *
 * ── THE ORDER (nothing a page may reorder) ──
 *   1. THE BACK GUARD FIRST (`reloadIfRestoredForSomeoneElse`), so no decision below can return before it is
 *      installed.
 *   2. DECIDE, from the LOCAL session (`requirePage`, or the page's own `decide`): the auth store is often still
 *      initialising here, and a role-gated page must not read `pending` as `allow`.
 *   3. 'login' → the shared card, whose `onSuccess` is the continuation below.
 *   4. THE CONTINUATION, after an in-place sign-in: no named session by now → RELOAD, never run the page for nobody
 *      (re-entering 'login' would find the card still mounted and lock on "Signed in…"); the page is now theirs
 *      (`rebaseRestoreGuard`); then DECIDE AGAIN for whoever actually signed in, so a login the page is not for gets
 *      the refusal. A throw anywhere in it reloads. Nothing in it is awaited (AUTH_AND_SESSIONS.md → "The login
 *      freeze").
 *   5. 'forbidden' → the card dismissed, the session step (only where the refusal is a page of its own,
 *      `refusalKeepsSession`; otherwise `sessionReady` is settled `false`, a one-shot promise other modules may
 *      await), then the page's `refuse`.
 *   6. 'allow' → the card dismissed, the session step, then the page's `run` (or `true`, so an `again` page carries
 *      on inline).
 *
 * THE SESSION STEP (`establish`, on by default): the member's own Firebase session re-established
 * (`ensureNamedSession` — without it a returning member's every write fails), `sessionReady` fulfilled,
 * `guardNamedSession`, the forced set-password step NOW with the session as its barrier (its one-shot marker is spent
 * as the page opens), and the error reporter and usage count behind `sessionReady` (never bare: AUTH_AND_SESSIONS
 * 13). Registered BEFORE `run`, so the reporter is listening before the page's own work starts.
 *
 * ── TWO WAYS A PAGE HANDS OVER ITS START (exactly one; anything else throws at the first load) ──
 * `run(member, { inPlace })` — the page's start as a function, called after an 'allow', at load and after an in-place
 * sign-in alike.
 * `again` — the page's whole `init`, for a coordinator whose start is the rest of `init` itself (Operations, the Pay
 * Calculator): `if (!startPage({ …, again: init })) return;`. After an in-place sign-in `init` runs again and its
 * `startPage` decides afresh.
 *
 * ── WHAT IT DELIBERATELY DOES NOT OWN (each page argues its own position) ──
 *   - THE DRAWER: Settings wires it once, with the signed-in identity; Admin hangs its Calendar pill's month on it.
 *   - THE SERVICE WORKER: registered BEFORE this call (a signed-out or refused view must still take an update), with
 *     the page's own busy check (page-contract-parity.test.mjs reads it there).
 *   - THE EXPIRED-IDENTITY TEARDOWN (`reconcileExpiredIdentity`), also before this call.
 * The Calendar is not such a page: its lock cards sign in through `finishSignIn` (calendar-access.js). None of this
 * decides ACCESS: `auth-policy.js` does, and the Firestore rules are the boundary.
 *
 * `page:` is written FIRST in every call: page-contract-parity.test.mjs and firestore-contract-parity read the page
 * id from `startPage({ page: '…'`.
 */

import { getSession, ensureNamedSession, resolveSession, sessionReady } from './session.js';
import { reloadIfRestoredForSomeoneElse, rebaseRestoreGuard, guardNamedSession } from './page-session.js';
import { requirePage } from './auth-policy.js';
import { initLoginOverlay, dismissLoginOverlay } from './login-overlay.js';
import { initPasswordForce } from './password-force.js';
import { initErrorReporter } from './error-reporter.js';
import { recordUsage } from './usage-reporter.js';
import { recordPageLatency, markPageDrawn } from './perf-reporter.js';
import { cameFromOldAddress } from './old-address.js';

/** @typedef {import('./auth-policy.js').AuthDecision} AuthDecision */
/** @typedef {{ inPlace: boolean }} StartContext */
/**
 * @typedef {object} PageStart
 * @property {string} page    the policy id (`PAGE_POLICIES`) — also the usage and latency id
 * @property {string} label   the card's and the lost-session card's `pageLabel`, e.g. 'Admin'
 * @property {import('./login-overlay.js').LoginAbout|null} [about]  what the page is, on both cards (absent: login-core.js's entry for `label`)
 * @property {(session: any, byPolicy: () => AuthDecision) => AuthDecision} [decide]  the page's own decision, given the policy's
 * @property {(member: string, ctx: StartContext) => void} [run]  the page's start, after an 'allow'
 * @property {() => void} [again]  the page's whole init, run again after an in-place sign-in (instead of `run`)
 * @property {(decision: AuthDecision, ctx: StartContext & { member: string|null }) => void} refuse  the page for a login it is not for
 * @property {boolean} [establish]  false: the page owns its auth chain (the Pay Calculator's SOFT policy) and the skeleton touches no session
 * @property {boolean} [refusalKeepsSession]  the refusal is a page of its own for a signed-in member, so it gets the session step too
 */

/** The decisions that run the page. 'soft-allow' is a Pay Calculator member whose session is unconfirmed. */
const RUNS = new Set(['allow', 'soft-allow']);

/** True while the continuation re-enters an `again` page. */
let _resuming = false;

/**
 * Start a page that opens the shared sign-in card (the header has the order).
 * @param {PageStart} spec
 * @returns {boolean} whether the CALLER carries on with its start now — only ever true for an `again` page that was
 *   allowed.
 */
export function startPage(spec) {
    if (!spec.run === !spec.again) throw new TypeError(`[page-start] ${spec.page}: pass exactly one of run and again`);
    reloadIfRestoredForSomeoneElse();                       // 1. before any branch below can return
    cameFromOldAddress();                                   // kept for the Calendar's notice, and out of the address
    // A microtask runs after the page, the card, the refusal or the caller's own start has drawn, and before the next
    // frame, so the loading sheet lifts on the page as drawn, never on bare headings.
    queueMicrotask(markPageDrawn);
    return decideAndRoute(spec, _resuming);
}

/**
 * Steps 2, 5 and 6 — at load, and (for a `run` page) again inside the continuation.
 * @param {PageStart} spec @param {boolean} inPlace @returns {boolean}
 */
function decideAndRoute(spec, inPlace) {
    const { page, establish = true, refusalKeepsSession = false } = spec;
    const session = getSession();
    const member = session?.name ?? null;
    const byPolicy = () => requirePage({ status: member ? 'named' : 'signedOut', member }, page);
    const answer = spec.decide ? spec.decide(session, byPolicy) : byPolicy();
    if (answer.decision !== 'forbidden' && !RUNS.has(answer.decision)) {
        // After a sign-in this would re-open the card over itself, so a fresh load asks instead.
        if (inPlace) window.location.reload();
        else openCard(spec);
        return false;
    }
    dismissLoginOverlay();                                  // the card, if the continuation got here; a no-op at load
    if (answer.decision === 'forbidden') {
        if (establish) {
            if (refusalKeepsSession && member) startSession(spec, member, false);
            else resolveSession(false);                     // one-shot: never left pending for whatever is wired later
        }
        spec.refuse(answer, { member, inPlace });
        return false;
    }
    if (establish && member) startSession(spec, member, true);
    if (spec.run) { spec.run(/** @type {string} */ (member), { inPlace }); return false; }
    return true;
}

/** Step 3: the shared card. @param {PageStart} spec */
function openCard(spec) {
    initLoginOverlay({ pageLabel: spec.label, about: spec.about ?? null, onSuccess: continuation(spec) });
}

/** Step 4: the card's `onSuccess`. @param {PageStart} spec @returns {() => void} */
function continuation(spec) {
    return () => {
        try {
            if (!getSession()?.name) { window.location.reload(); return; }
            rebaseRestoreGuard();
            if (spec.again) {
                _resuming = true;
                try { spec.again(); } finally { _resuming = false; }
                return;
            }
            decideAndRoute(spec, true);
        } catch { window.location.reload(); }
    };
}

/** The session step. @param {PageStart} spec @param {string} member @param {boolean} withLatency */
function startSession(spec, member, withLatency) {
    const established = ensureNamedSession(member);
    resolveSession(established);
    guardNamedSession({ page: spec.page, pageLabel: spec.label, member, established, about: spec.about ?? null });
    // It fails open by itself; this only stops an unhandled rejection.
    initPasswordForce(member, { ready: sessionReady }).catch(() => {});
    sessionReady.then(() => {
        initErrorReporter();
        recordUsage(spec.page, member);
        if (withLatency) recordPageLatency(spec.page, member);
    });
}
