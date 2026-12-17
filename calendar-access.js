// @ts-check
/**
 * calendar-access.js — the Calendar's access gate: decide, hold the answer, and re-lock.
 *
 * Owns: the boot decision, the `calendarAccessReady` promise every subsystem waits on, the sign-in cards'
 * grant (`finishSignIn`), and re-locking. Not the RULES (calendar-access-core.js, pure), fetching
 * (calendar-overrides.js), rendering, or who the member is (session.js). Whether access is HELD is kept ONCE
 * in calendar-access-state.js, which this WRITES (`grant`, `handleAccessLost`).
 *
 * THE POINT: `overrides` needs a real member `name` claim, and that is only safe if NOTHING puts roster data
 * on screen first — the danger is the LOCAL FIRESTORE CACHE (`getDocsFromCache` never consults the rules;
 * yesterday's grant left every override there). So the gate is structural: until first granted,
 * `calendar-app.js` does not initialise the Calendar AT ALL; after a re-lock the workspace is hidden and the
 * grid emptied; and `calendar-overrides.js` independently refuses the cache. Two gates: a call-order property
 * an edit could break, and a hard refusal it could not.
 *
 * ONLY A NAMED SIGN-IN OPENS IT: THE STAFF PIN IS RETIRED (owner, 23 Nov 2026). Nothing held → the member
 * SIGN-IN card (`showSignInPanel`, login-overlay.js inline); a session whose identity did not restore → that
 * member's way back (`showMemberPanel`) — or, when its silent sign-in got NO ANSWER, the card that says the connection
 * is the problem and asks for no password (`showHeldCard`). No second door; a leftover `#staff-pin` means nothing. The cards
 * share ONE slot (`calendar-lock-slot.js`).
 */

import { auth, onAuthStateChanged, currentUserAfterBoot } from './firebase-client.js';
import { getSession, reconcileExpiredIdentity, ensureNamedSession, ACCESS_DECISION_BUDGET_MS } from './session.js';
import { decideAccess, heldLockReason, noAnswerKind } from './calendar-access-core.js';
import { getAuthSnapshot } from './auth-state.js';
import { lockCardId, armSkeleton, showBootSkeleton, setWorkspaceHidden } from './calendar-lock-slot.js';
// The two cards this gate can put where the Calendar goes. They DRAW; this file DECIDES —
// the split is along the line this module's own header already stated. `initLockCards` below hands
// them their dependencies; two are this file's, which they could not import back without a cycle.
import { initLockCards, hideLockPanel, showSignInPanel, showNoConnectionPanel,
         showMemberPanel, dismissSignInForm, signInInFlight, afterSignInSettles } from './calendar-lock-cards.js';
import { hasCalendarAccess, setCalendarAccess } from './calendar-access-state.js';

// ACCESS_DECISION_BUDGET_MS (session.js) is the WHOLE decision's deadline, not a per-step one. Past it the answer
// is `none`, a card, which is recoverable — and the late-identity watcher corrects it when an identity lands.

/**
 * WHICH access the grant in force is — only `named` now, kept as a kind so `=== 'named'` reads as before.
 * Whether access is HELD is `hasCalendarAccess()` (calendar-access-state.js), asked every time by
 * `getAccessType`; a `'none'` never goes here (a second copy). Null until the first grant, and again once a
 * lock card is up for a lost access — what `handleAccessLost` goes by (a refused month read shuts the state
 * BEFORE calling here).
 * @type {'named'|null}
 */
let _grantedAs = null;
/** @type {(() => void)|null} */
let _resolveAccess = null;
/** @type {(() => void)|null} */
let _onGranted = null;
/** Runs on EVERY grant, where `_onGranted` runs once. @type {(() => void)|null} */
let _onEveryGrant = null;
/** Told when a lock card that needs somebody to type is up, or the no-connection card (calendar-app.js → the speed
 *  recorder, which this module does not import). @type {(() => void)|null} */
let _onAwaitingInput = null;
/** Told when the answer is NO, never for NO ANSWER (audit O1): the page deletes the stored roster. @type {(() => void)|null} */
let _onRefused = null;
/** Stops the late-identity watcher; ANY grant does (audit debt 7). @type {(() => void)|null} */
let _stopWatcher = null;
/** Runs when a sign-in on a card is granted IN PLACE, before the grant (`finishSignIn`): the page's
 *  own things built at load for nobody. @type {(() => void)|null} */
let _onSignedInInPlace = null;
/** Has this page EVER been granted? Reset only as `initCalendarAccess` starts, before any grant: a
 *  page built for one grant is not rebuilt in place for a sign-in (`finishSignIn`). */
let _everGranted = false;
/** Moves on every grant. A grant that WAITED (`grantNamedOnceFree`, a late silent sign-in) lands under
 *  the lock it waited under only: "none" alone cannot tell still-locked from granted-lost-and-locked,
 *  and the wait re-granted, in place, the access the rules had just refused. */
let _accessEpoch = 0;
/** @type {(() => void)|null} */
let _resolveAuth = null;

/** Resolves the FIRST time Calendar access is granted, and never rejects.
 *  Never-rejecting is deliberate: every consumer uses it as a gate, and a rejection would have each
 *  of them needing its own catch — one missed catch would then be an unhandled rejection on the
 *  app's start page. Access that is never granted simply never resolves, and the locked UI is the
 *  user-visible half of that. */
export const calendarAccessReady = /** @type {Promise<void>} */ (new Promise(resolve => { _resolveAccess = () => resolve(); }));

/**
 * Resolves when this browser holds a Firebase identity the app's best-effort WRITES can use.
 * **Two promises.** `calendarAccessReady` answers "may this browser SEE the roster"; the error reporter, the
 * usage counters, the latency sampler, the document-open counters and the push-subscription renewal WRITE to
 * Firestore, which needs an identity. Today they are the same instant (a grant always holds a real user), but
 * the contract is the right one: anything that writes awaits THIS, anything that renders the other. Backwards
 * is silent both ways: a render that waits costs latency nobody attributes, and a write that does not is
 * simply rejected.
 * Like its sibling it never rejects, and while the Calendar is locked it never resolves — a browser never
 * shown the roster has nothing worth recording.
 */
export const calendarAuthReady = /** @type {Promise<void>} */ (new Promise(resolve => { _resolveAuth = () => resolve(); }));

/** TEST-ONLY: a fresh page — never granted, and nothing an earlier test armed may grant into it. */
export function _resetPageForTest() { _everGranted = false; _accessEpoch++; }

/** @returns {'named'|'none'} the access this browser currently holds — `none` the moment the state
 *  shuts, by whichever route (see `_grantedAs`). */
export function getAccessType() { return _grantedAs !== null && hasCalendarAccess() ? _grantedAs : 'none'; }

// ── The decision ────────────────────────────────────────────────────────────────────────────────

/**
 * Resolve what access this browser has, tearing down anything stale first.
 *
 * THE TEARDOWN IS THE PLAIN `reconcileExpiredIdentity()` — the one every protected page runs.
 *
 * @returns {Promise<'named'|'none'>}
 */
async function resolveAccess() {
    // ── ONE BUDGET FOR THE WHOLE DECISION ───────────────────────────────────────────────────────
    // The deadline belongs to the DECISION, and each step gets what is left of it: two sequential
    // bounds waiting on the same first auth emission would ADD. The worst case is the budget.
    const started   = Date.now();
    const remaining = () => Math.max(0, ACCESS_DECISION_BUDGET_MS - (Date.now() - started));
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let reconcileBound;
    try {
        // The race leaves reconcile running in the background if it is merely slow: it is an
        // idempotent teardown, and the decision below reads ground truth either way.
        await Promise.race([
            reconcileExpiredIdentity(),
            new Promise(resolve => { reconcileBound = setTimeout(resolve, remaining()); }),
        ]);
    } catch { /* best effort — the decision below is made from ground truth either way */ }
    finally {
        // Settled: the losing bound has nothing left to decide.
        clearTimeout(reconcileBound);
    }
    // `auth.currentUser` alone MISSES a cold restore, and would put a sign-in card in front of a
    // signed-in member. `currentUserAfterBoot` is the SHARED wait on the boot restore (firebase-client.js).
    const user = await currentUserAfterBoot(remaining());
    return decideAccess({ session: getSession(), firebaseUser: user });
}

/**
 * Keep watching after the decision and GRANT the moment a named identity turns up. `resolveAccess`'s bounded
 * wait alone is a CLIFF (a restore a millisecond late leaves a signed-in member on a sign-in card); this
 * makes it a window. A grant still needs exactly what `decideAccess` needs; the listener drops once it fires
 * or access is granted otherwise. Deliberately NOT time-limited. A late leftover staff-PIN session is NOT
 * granted (`decideAccess` answers `none`).
 */
function watchForLateNamedIdentity() {
    let off = /** @type {null | (() => void)} */ (null);
    const stop = () => { if (off) { try { off(); } catch { /* noop */ } off = null; } };
    try {
        off = onAuthStateChanged(auth, (/** @type {import('firebase/auth').User|null} */ u) => {
            // Only ever UPGRADES, and only from locked. A grant that already happened owns the
            // page; re-granting would run the workspace hooks a second time.
            if (getAccessType() !== 'none') { stop(); return; }
            if (decideAccess({ session: getSession(), firebaseUser: u }) !== 'named') return;
            // A sign-in typed on a card may be putting this identity in place: ITS success grants
            // (`finishSignIn`), after the session is saved and the forced set-password step's
            // marker written, so this waits for it (`grantNamedOnceFree`).
            stop();
            console.warn('[CalendarAccess] a named identity restored after the access decision — granting.');
            grantNamedOnceFree();
        }, () => stop());
    } catch { /* an auth layer that cannot be watched simply leaves the panel up */ }
    return stop;
}

/** Commit an access decision exactly once, and let the Calendar start. */
function grant() {
    if (_stopWatcher) { const stop = _stopWatcher; _stopWatcher = null; stop(); }   // its work is done, whoever granted
    _everGranted = true;
    _accessEpoch++;   // a wait decided before this grant is stale from here
    document.body.classList.remove('calendar-locked');
    document.body.classList.add('calendar-unlocked');
    hideLockPanel();
    dismissSignInForm();   // the come-back card's full-screen form is not in the slot (cal-data-9)
    setWorkspaceHidden(false);
    // ── THE ONE WRITE ───────────────────────────────────────────────────────────────────────────
    // The kind, and then the fact: from this line the roster reads and the documents are open
    // together, because both read the state this writes (calendar-access-state.js). Neither is
    // opened from a hook, where the two could be a line apart, or one forgotten.
    //
    // HERE, AND NOT A LINE EARLIER OR LATER. After the card has gone and the workspace is back: a
    // document a locked tap was waiting for opens from inside the write, over the Calendar. And
    // BEFORE both hooks: the first render's month read and a re-grant's repaint must find the gate
    // open, or the month sits on "Checking this month" for the session.
    _grantedAs = 'named';
    setCalendarAccess(true);
    // TWO hooks, because a grant is two different things. Building the workspace must happen ONCE
    // (twice would re-wire the swipe and re-launch the initial fetch); what a re-lock takes away must
    // come back on EVERY grant. (A re-lock followed by an in-place grant was the normal path while the
    // staff PIN rotated; a lapsed member's sign-in reloads instead, `finishSignIn`, but the hook stays
    // the one place a re-grant's repaint belongs.) The gates are the write's to reopen (above).
    if (_onEveryGrant) { try { _onEveryGrant(); } catch (e) { console.error('[CalendarAccess] the every-grant hook failed', e); } }
    if (_onGranted) { const fn = _onGranted; _onGranted = null; try { fn(); } catch (e) { console.error('[CalendarAccess] start failed', e); } }
    if (_resolveAccess) { const r = _resolveAccess; _resolveAccess = null; r(); }
    // The WRITE gate. A named grant already holds a user, so it is the same instant.
    if (_resolveAuth) { const r = _resolveAuth; _resolveAuth = null; r(); }
}

/**
 * A sign-in on a card succeeded: grant IN PLACE, or reload (`.claude/rules/calendar.md` → "A sign-in on a
 * lock card grants IN PLACE").
 * IN PLACE when never granted and the live session decides `named`: the grant builds the Calendar as boot
 * would — `onSignedInInPlace` rebuilds what load built for nobody (menu, Back guard owner), the first grant's
 * `onGranted` runs the forced set-password step (marker already written), and the grant opens a document a
 * locked tap was holding.
 * A RELOAD otherwise: a page granted once holds a Calendar built for that grant, and a non-`named` decision
 * is boot's to make from ground truth.
 * @returns {'in-place'|'reload'}
 */
export function finishSignIn() {
    if (_everGranted || decideAccess({ session: getSession(), firebaseUser: auth.currentUser }) !== 'named') {
        window.location.reload();
        return 'reload';
    }
    dismissSignInForm({ evenMidSignIn: true });   // the come-back card's full-screen form; the front door's goes with the slot
    if (_onSignedInInPlace) { try { _onSignedInInPlace(); } catch (e) { console.error('[CalendarAccess] the signed-in hook failed', e); } }
    grant();
    return 'in-place';
}

// ── The cards ───────────────────────────────────────────────────────────────────────────────────
//
// Wired at module scope, so a card can never be shown before its collaborators exist. Each is a
// function declaration here or an import (the workspace switch is calendar-lock-slot.js's), so
// hoisting and import binding make this safe here.
initLockCards({ getAccessType, setWorkspaceHidden, onAwaitingInput: () => _onAwaitingInput?.(), finishSignIn });

/** How long the decision may take before the page has to say something. Long enough that a normal
 *  boot — where access resolves in the same tick the workspace would have rendered — never flashes
 *  it, short enough that nobody stares at nothing. */
const SKELETON_AFTER_MS = 400;

/** How long the member's silent re-establishment may keep the skeleton up before the sign-in card
 *  goes up anyway (see the boot path) — the bound is for a HANGING attempt (a rejection shows the
 *  card at once). Shorter than `trySilentReauth`'s own 8s ceiling on purpose: the attempt keeps
 *  running behind the card and a late success still grants. */
const SILENT_BEFORE_CARD_MS = 4000;

/** Grant `named` now — or, while a card's own sign-in is in flight, once it has settled, and only if
 *  nothing granted meanwhile: its success grants for itself (`finishSignIn`), after the forced
 *  set-password step's marker is written, and a grant a moment earlier ran the first grant without
 *  it. Called by the late-identity watcher and the late silent sign-in. */
function grantNamedOnceFree() {
    if (!signInInFlight()) { grant(); return; }
    const epoch = _accessEpoch;   // the lock this stood down under: the only one it may grant
    afterSignInSettles(() => {
        if (_accessEpoch === epoch && getAccessType() === 'none'
            && decideAccess({ session: getSession(), firebaseUser: auth.currentUser }) === 'named') grant();
    });
}

/**
 * Re-establish the member's own identity with nothing typed: `ensureNamedSession` with no password tries ONLY
 * the surname (AUTH_AND_SESSIONS.md → "Re-establishing on page load"), so it restores a default-password
 * member and fails cleanly for a migrated one. The RESULT is read from `decideAccess` (the live user), never
 * the boolean — an anonymous identity is never granted.
 * @param {string} name
 * @returns {Promise<boolean>}
 */
async function trySilentReauth(name) {
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let bound;
    try {
        // Bounded, like every other wait on this path. Timing out does not cancel the sign-in — it
        // just stops the button pretending to work; a late success is picked up by the watcher.
        await Promise.race([
            ensureNamedSession(name),
            new Promise(resolve => { bound = setTimeout(resolve, 8000); }),
        ]);
    } catch { /* a failed re-auth is the expected outcome for a migrated member */ }
    finally { clearTimeout(bound); }   // settled — the 8s bound must not outlive the answer
    try {
        return decideAccess({ session: getSession(), firebaseUser: auth.currentUser }) === 'named';
    } catch { return false; }
}

/** Why the held session is locked, and which no answer it is, asked NOW: the browser's view and the auth store's. */
const lockFacts = () => { const a = getAuthSnapshot(); return { online: globalThis.navigator?.onLine, authStatus: a.status, authError: a.error }; };
const lockReasonNow = () => heldLockReason(lockFacts());
const noAnswerKindNow = () => noAnswerKind(lockFacts());

/** A LATER answer is NO (a retry's, or the silent attempt past its bound): the no-connection card gives way to the
 *  member's sign-in — only that card: one opened by "Sign in instead" is not mounted again — and the page is told.
 *  @param {string} name */
function refusedLater(name) {
    if (lockCardId() === 'calendarNoConnection') showMemberPanel(name);
    tellRefused();
}

/** Tell the page the answer was no; its failure must not stand between the member and their sign-in. */
function tellRefused() { try { _onRefused?.(); } catch (e) { console.error('[CalendarAccess] the refused hook failed', e); } }

/**
 * The card for a held session the silent attempt did not open: the member's own come-back card on a REFUSAL, the
 * no-connection card when NO ANSWER came (owner, 12 Dec 2026: a dropped signal asked for a password).
 * @param {string} name @param {number} lock  The lock the card stands under; a retry may grant under it only.
 */
function showHeldCard(name, lock) {
    if (lockReasonNow() === 'refused') { showMemberPanel(name); tellRefused(); return; }
    // "Sign in instead": the member's own sign-in is never more than a tap away, so a card that has the cause wrong
    // (a captive portal, a reset check that will not answer) is never a dead end (CALENDAR_DATA.md 11) — and not an answer.
    showNoConnectionPanel(name, () => retryHeldSession(name, lock),
        () => { if (_accessEpoch === lock && getAccessType() === 'none') showMemberPanel(name); }, noAnswerKindNow);
}

/**
 * The no-connection card's Try again (and the browser's `online`): the same silent attempt as the boot. A success
 * grants, a refusal swaps in the come-back card, and still no answer leaves the card up.
 * @param {string} name @param {number} lock
 */
async function retryHeldSession(name, lock) {
    const ok = await trySilentReauth(name);
    if (_accessEpoch !== lock || getAccessType() !== 'none') return;
    if (ok) { grantNamedOnceFree(); return; }
    if (lockReasonNow() === 'refused') refusedLater(name);
}

/**
 * Re-lock a Calendar whose access has gone while it was open, and say why. A read failing with
 * `permission-denied` means the session expired or was revoked, NOT a poor network, and needs different
 * words: an endless "couldn't update, try again" against an expired session is a loop the member cannot win.
 * THE ONE CALL FOR EVERY ROUTE THAT LOSES ACCESS. The first load reaches it directly (its read, or its chip's
 * retry); a refused month read reaches it through calendar-overrides.js, which has already shut the state.
 * Either way the state shuts, and only then does a card go up.
 */
export function handleAccessLost() {
    // SHUT FIRST, and before anything below can run: from this line neither the roster reads nor the
    // documents can serve this device's saved copy behind the card, and everything that must follow
    // a loss is told from inside the write. So a caller passes this function bare.
    if (hasCalendarAccess()) setCalendarAccess(false);
    // Already locked: the card is up and the reason has been said. (`_grantedAs`, not the state —
    // a refused month read shuts the state before it calls here, and its card is still owed.)
    if (_grantedAs === null) return;
    _grantedAs = null;
    document.body.classList.remove('calendar-unlocked');
    // The way back in is the member's own (CALENDAR_DATA.md 11): their come-back card while their
    // session is held, the front door with the reason on it once the session itself has gone.
    const why = 'Calendar access has expired. Sign in again to carry on.';
    const held = getSession();
    if (held?.name) showMemberPanel(held.name, why);
    else showSignInPanel(why).catch(() => {});
}

// ── Boot ────────────────────────────────────────────────────────────────────────────────────────

/**
 * Decide access and either start the Calendar or show a sign-in card.
 * @param {{ onGranted: () => void, onEveryGrant?: (() => void)|null, paintBeforeDecision?: (() => boolean)|null, onAwaitingInput?: (() => void)|null, onSignedInInPlace?: (() => void)|null, onRefused?: (() => void)|null }} deps
 *   onGranted runs ONCE, the first time access is granted. It is how `calendar-app.js` defers every
 *   piece of Calendar initialisation — the member dropdown, the render, the fetch, the swipe handler
 *   — so that none of it exists while locked. Running it twice would duplicate all of that.
 *   onEveryGrant runs on EVERY grant, including one that follows a re-lock, and before `onGranted`.
 *   Anything of the PAGE's that a re-lock takes away comes back here rather than in `onGranted`, or
 *   it stays away for the rest of the session — see the note in `grant`. The roster reads and the
 *   documents are not among them: `grant` opens both itself, before either hook runs.
 *   paintBeforeDecision puts the member's OWN stored roster in the lock slot while the
 *   decision runs, and says whether it did. It is NOT a grant: no override read opens, `onGranted`
 *   is not spent, and any card the decision puts up replaces it — but the no-connection card keeps it beneath.
 *   onAwaitingInput is told when a card that needs somebody to TYPE goes up — the sign-in card or
 *   the member's come-back card — or the no-connection card: the page's speed sample stops there.
 *   onRefused is told when the answer is NO (nothing held, or refused) — never for no answer.
 *   onSignedInInPlace runs when a sign-in on a card is granted without a reload, BEFORE that grant:
 *   what the page built at load for whoever was signed in then is rebuilt here (`finishSignIn`).
 * @returns {Promise<'named'|'none'>}
 */
export async function initCalendarAccess({ onGranted, onEveryGrant = null, paintBeforeDecision = null, onAwaitingInput = null, onSignedInInPlace = null, onRefused = null }) {
    _onGranted = onGranted;
    _onEveryGrant = onEveryGrant;
    _onAwaitingInput = onAwaitingInput;
    _onSignedInInPlace = onSignedInInPlace;
    _onRefused = onRefused;
    _everGranted = false;   // a page starts never granted; the boot calls this once, before any grant
    // Hide the workspace SYNCHRONOUSLY, before any await. The decision below is asynchronous, and
    // between here and there the browser paints — so leaving the workspace visible would flash an
    // empty Calendar shell at a member who is about to be shown their roster, and worse, would show
    // it to somebody who is about to be shown a sign-in card.
    setWorkspaceHidden(true);
    document.body.classList.add('calendar-locked');

    // Say something if the decision is slow. Scheduled BEFORE the await, cleared by every
    // path out of it — `grant()` and both cards call `hideLockPanel()`, which owns the timer.
    armSkeleton(SKELETON_AFTER_MS);
    // The member's own roster instead of a skeleton, when this device holds one. Mounting it
    // disarms the skeleton timer, and the skeleton will not replace it (calendar-lock-slot.js).
    if (paintBeforeDecision) {
        try { paintBeforeDecision(); } catch (e) { console.warn('[CalendarAccess] early paint failed', e); }
    }

    /** @type {'named'|'none'} */
    let type;
    try { type = await resolveAccess(); }
    catch (e) { console.error('[CalendarAccess] decision failed', e); type = 'none'; }

    // There is no other "open" outcome: override and document reads need a member claim, so an
    // anonymous identity or a leftover PIN viewer could read nothing. Rollback is reverting a release.
    if (type === 'named') { grant(); return type; }

    // Locked. Two things happen before the card goes up, and both exist because the decision above
    // is a SNAPSHOT of a restore that is not always finished.
    //
    //   · Keep listening. A named identity that lands after the bound now grants instead of being
    //     ignored until the member thinks to reload.
    //   · Ask WHO. A browser holding a live local session is not an unknown visitor at a shared PC;
    //     it is a member whose identity has gone, and the answer for them is their own way back, not
    //     the front door. See `showMemberPanel`.
    _stopWatcher = watchForLateNamedIdentity();
    const held = getSession();
    if (!held?.name) {
        // Nothing held: the front door, the sign-in card — the only one there is. An answer, and it is no.
        tellRefused();
        await showSignInPanel();
        return 'none';
    }

    // ── THE SILENT ATTEMPT RUNS BEHIND THE SKELETON, NOT BEHIND A SIGN-IN CARD ─────────────────
    //
    // Behind a card, every member whose restore merely missed the boot budget SAW A SIGN-IN SCREEN —
    // routine, not an edge case (LATENCY.md → First reading), and what staff meant by "the app keeps
    // asking for my password". The card is DEFERRED, not withheld: it appears the moment silence
    // definitively fails (a rejection returns in well under a second — instantly for a member this
    // device knows is migrated, silent-sign-in.js), or at the defer bound if the attempt is hanging.
    // Put the skeleton up NOW unless it already is — the timer may not have fired when the decision
    // was quick, and whatever else the slot might hold is stale for this boot. `showBootSkeleton`
    // replaces rather than stacks, and its `hideLockPanel` disarms the pending timer.
    if (lockCardId() !== 'calendarBooting') showBootSkeleton();
    const lock = _accessEpoch;   // a late success may grant under THIS lock only
    const silent = trySilentReauth(held.name);
    /** @type {ReturnType<typeof setTimeout>|null} */ let deferTimer = null;
    // ── THE WAIT MAY NOT BE ABLE TO STRAND THE MEMBER ───────────────────────────────────────────
    // `trySilentReauth` catches everything today, but a rejection let through here would build no
    // card and leave the member on the skeleton. So it is caught here: `false` shows the sign-in
    // card, which is the recoverable state.
    const ok = await Promise.race([
        // `finally` clears the defer timer whenever the attempt settles — before the bound (the
        // normal case, where the pending timer would otherwise just linger) or after it (harmless:
        // resolving a settled promise is a no-op).
        silent.finally(() => { if (deferTimer) { clearTimeout(deferTimer); deferTimer = null; } }),
        new Promise(resolve => { deferTimer = setTimeout(() => resolve(null), SILENT_BEFORE_CARD_MS); }),
    ]).catch(() => false);
    // The late-identity watcher may have granted while we waited — granting twice is not harmless
    // (every grant starts the roster reads afresh), so whichever route arrives second stands down.
    const heldNow = getAccessType();
    if (heldNow !== 'none') return heldNow;
    if (ok) { grant(); return 'named'; }
    // A REFUSAL gets the member's own sign-in; NO ANSWER the card that says so, asking for no password.
    showHeldCard(held.name, lock);
    // `null`: the attempt is still out past the defer bound. A late success grants as the watcher's late restore
    // does; a late REFUSAL swaps the no-connection card for the come-back card (`refusedLater`).
    if (ok === null) silent.then(late => {
        if (_accessEpoch !== lock || getAccessType() !== 'none') return;
        if (late) grantNamedOnceFree();
        else if (lockReasonNow() === 'refused') refusedLater(held.name);
    });
    return 'none';
}
