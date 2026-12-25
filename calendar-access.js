// @ts-check
/**
 * calendar-access.js — the Calendar's access gate: decide, hold the answer, and re-lock.
 *
 * Owns: the boot decision, the `calendarAccessReady` promise every subsystem waits on, the sign-in cards' grant
 * (`finishSignIn`), and re-locking. Not the RULES (calendar-access-core.js, pure), fetching (calendar-overrides.js),
 * rendering, or who the member is (session.js). Whether access is HELD lives in calendar-access-state.js, which this
 * WRITES (`grant`, `handleAccessLost`).
 *
 * THE POINT: NOTHING may put roster data on screen before a grant. The danger is the LOCAL FIRESTORE CACHE:
 * `getDocsFromCache` never consults the rules, and yesterday's grant left every override there. So there are two
 * gates. Until first granted, `calendar-app.js` does not initialise the Calendar AT ALL, and a re-lock hides the
 * workspace and empties the grid: a call-order property an edit could break. `calendar-overrides.js` independently
 * refuses the cache: a hard refusal it could not.
 *
 * ONLY A NAMED SIGN-IN OPENS IT: THE STAFF PIN IS RETIRED (owner decision). Nothing held → the SIGN-IN card
 * (`showSignInPanel`); a session whose identity did not restore → that member's way back (`showMemberPanel`), or,
 * when its silent sign-in got NO ANSWER, the card that blames the connection and asks for no password
 * (`showHeldCard`). A leftover `#staff-pin` means nothing. The cards share ONE slot (`calendar-lock-slot.js`).
 */

import { auth, onAuthStateChanged, currentUserAfterBoot } from './firebase-client.js';
import { getSession, reconcileExpiredIdentity, ensureNamedSession, ACCESS_DECISION_BUDGET_MS } from './session.js';
import { decideAccess, heldLockReason, noAnswerKind } from './calendar-access-core.js';
import { getAuthSnapshot } from './auth-state.js';
import { lockCardId, armSkeleton, showBootSkeleton, setWorkspaceHidden, unmountLockCard } from './calendar-lock-slot.js';
// The cards DRAW; this file DECIDES. `initLockCards` below hands them this file's own functions, which they could not
// import back without a cycle.
import { initLockCards, showSignInPanel, showNoConnectionPanel,
         showMemberPanel, dismissSignInForm, signInInFlight, afterSignInSettles } from './calendar-lock-cards.js';
import { hasCalendarAccess, setCalendarAccess } from './calendar-access-state.js';

// ACCESS_DECISION_BUDGET_MS (session.js) is the WHOLE decision's deadline, not a per-step one. Past it the answer is
// `none`: a card, which is recoverable, and the late-identity watcher corrects it when an identity lands.

/**
 * WHICH access the grant in force is — only `named` now. Whether access is HELD is `hasCalendarAccess()`, asked
 * every time by `getAccessType`; never store `'none'` here (a second copy). Null until the first grant, and again
 * once a lock card is up for a lost access, which is what `handleAccessLost` goes by: a refused month read shuts the
 * state BEFORE calling it.
 * @type {'named'|null}
 */
let _grantedAs = null;
/** @type {(() => void)|null} */
let _resolveAccess = null;
/** @type {(() => void)|null} */
let _onGranted = null;
/** Runs on EVERY grant, where `_onGranted` runs once. @type {(() => void)|null} */
let _onEveryGrant = null;
/** Told when a card that needs typing, or the no-connection card, is up (calendar-app.js → the speed recorder).
 *  @type {(() => void)|null} */
let _onAwaitingInput = null;
/** Told when the answer is NO, never for NO ANSWER: the page deletes the stored roster. @type {(() => void)|null} */
let _onRefused = null;
/** Stops the late-identity watcher; ANY grant does. @type {(() => void)|null} */
let _stopWatcher = null;
/** Runs when a card's sign-in is granted IN PLACE, before the grant (`finishSignIn`): rebuilds what the page built at
 *  load for nobody. @type {(() => void)|null} */
let _onSignedInInPlace = null;
/** Has this page EVER been granted? A page built for one grant is not rebuilt in place for a sign-in
 *  (`finishSignIn`), so only `initCalendarAccess` resets it, before any grant. */
let _everGranted = false;
/** Moves on every grant. A grant that WAITED (`grantNamedOnceFree`, a late silent sign-in) lands only under the lock
 *  it waited under: "none" alone cannot tell still-locked from granted-lost-and-locked, and would re-grant access
 *  the rules had just refused. */
let _accessEpoch = 0;
/** @type {(() => void)|null} */
let _resolveAuth = null;

/** Resolves the FIRST time Calendar access is granted. It never rejects, because one consumer's missed catch would be
 *  an unhandled rejection on the start page; while access is never granted, it simply never resolves. */
export const calendarAccessReady = /** @type {Promise<void>} */ (new Promise(resolve => { _resolveAccess = () => resolve(); }));

/**
 * Resolves when this browser holds a Firebase identity the app's best-effort WRITES can use.
 * **Two promises.** `calendarAccessReady` says this browser may SEE the roster; this one says it may WRITE (the error
 * reporter, usage counters, latency sampler, document-open counters, push renewal). They settle together today, but
 * keep the contract: anything that writes awaits THIS, anything that renders the other. Backwards is silent both
 * ways: the render just takes longer, and the write is simply rejected.
 * Never rejects, and never resolves while the Calendar is locked.
 */
export const calendarAuthReady = /** @type {Promise<void>} */ (new Promise(resolve => { _resolveAuth = () => resolve(); }));

/** TEST-ONLY: a fresh page — never granted, and nothing an earlier test armed may grant into it. */
export function _resetPageForTest() { _everGranted = false; _accessEpoch++; }

/** @returns {'named'|'none'} the access held now — `none` the moment the state shuts, by whichever route. */
export function getAccessType() { return _grantedAs !== null && hasCalendarAccess() ? _grantedAs : 'none'; }

// ── The decision ──

/**
 * Resolve what access this browser has, tearing down anything stale first with the plain `reconcileExpiredIdentity()`
 * every protected page runs.
 * @returns {Promise<'named'|'none'>}
 */
async function resolveAccess() {
    // ONE BUDGET FOR THE WHOLE DECISION: each step gets what is left, or two waits on the same first auth emission
    // would ADD.
    const started   = Date.now();
    const remaining = () => Math.max(0, ACCESS_DECISION_BUDGET_MS - (Date.now() - started));
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let reconcileBound;
    try {
        // A slow reconcile is left running: it is an idempotent teardown.
        await Promise.race([
            reconcileExpiredIdentity(),
            new Promise(resolve => { reconcileBound = setTimeout(resolve, remaining()); }),
        ]);
    } catch { /* best effort — the decision below is made from ground truth either way */ }
    finally {
        clearTimeout(reconcileBound);
    }
    // `auth.currentUser` alone MISSES a cold restore, and would put a sign-in card in front of a signed-in member.
    const user = await currentUserAfterBoot(remaining());
    return decideAccess({ session: getSession(), firebaseUser: user });
}

/**
 * Keep watching after the decision and GRANT the moment a named identity turns up: `resolveAccess`'s bounded wait
 * alone leaves a member whose restore is a millisecond late on a sign-in card. A grant still needs exactly what
 * `decideAccess` needs; the listener drops once it fires or access is granted otherwise. Deliberately NOT
 * time-limited.
 */
function watchForLateNamedIdentity() {
    let off = /** @type {null | (() => void)} */ (null);
    const stop = () => { if (off) { try { off(); } catch { /* noop */ } off = null; } };
    try {
        off = onAuthStateChanged(auth, (/** @type {import('firebase/auth').User|null} */ u) => {
            // Only ever UPGRADES, and only from locked: a grant that already happened owns the page.
            if (getAccessType() !== 'none') { stop(); return; }
            if (decideAccess({ session: getSession(), firebaseUser: u }) !== 'named') return;
            // A sign-in typed on a card may be putting this identity in place. ITS success grants, after the
            // session is saved and the set-password marker written, so this waits for it (`grantNamedOnceFree`).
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
    unmountLockCard();
    dismissSignInForm();   // the come-back card's full-screen form is not in the slot
    setWorkspaceHidden(false);
    // ── THE ONE WRITE ──
    // The roster reads and the documents open together, because both read the state this writes. Never open either
    // from a hook, where one could be forgotten.
    // The POSITION matters. After the card has gone and the workspace is back: a document a locked tap was waiting
    // for opens from inside the write, over the Calendar. BEFORE both hooks: the first render's month read must
    // find the gate open, or the month sits on "Checking this month" for the session.
    _grantedAs = 'named';
    setCalendarAccess(true);
    // TWO hooks. Building the workspace must happen ONCE (twice would re-wire the swipe and re-launch the initial
    // fetch); what a re-lock takes away must come back on EVERY grant.
    if (_onEveryGrant) { try { _onEveryGrant(); } catch (e) { console.error('[CalendarAccess] the every-grant hook failed', e); } }
    if (_onGranted) { const fn = _onGranted; _onGranted = null; try { fn(); } catch (e) { console.error('[CalendarAccess] start failed', e); } }
    if (_resolveAccess) { const r = _resolveAccess; _resolveAccess = null; r(); }
    // The WRITE gate: a named grant already holds a user.
    if (_resolveAuth) { const r = _resolveAuth; _resolveAuth = null; r(); }
}

/**
 * A sign-in on a card succeeded: grant IN PLACE, or reload (`.claude/rules/calendar.md` → "A sign-in on a
 * lock card grants IN PLACE").
 * IN PLACE when never granted and the live session decides `named`: the grant builds the Calendar as boot would.
 * `onSignedInInPlace` rebuilds what load built for nobody (menu, Back guard owner), and `onGranted` runs the forced
 * set-password step, whose marker is already written.
 * A RELOAD otherwise: a page granted once holds a Calendar built for that grant, and any other decision is boot's to
 * make from ground truth.
 * @returns {'in-place'|'reload'}
 */
export function finishSignIn() {
    if (_everGranted || decideAccess({ session: getSession(), firebaseUser: auth.currentUser }) !== 'named') {
        window.location.reload();
        return 'reload';
    }
    dismissSignInForm({ evenMidSignIn: true });   // the come-back card's full-screen form is not in the slot
    if (_onSignedInInPlace) { try { _onSignedInInPlace(); } catch (e) { console.error('[CalendarAccess] the signed-in hook failed', e); } }
    grant();
    return 'in-place';
}

// ── The cards ──
// Wired at module scope, so a card can never be shown before its collaborators exist. Each is a function declaration
// or an import, so hoisting makes this safe.
initLockCards({ getAccessType, setWorkspaceHidden, onAwaitingInput: () => _onAwaitingInput?.(), finishSignIn });

/** How long the decision may take before the page says something: long enough that a normal boot never flashes it. */
const SKELETON_AFTER_MS = 400;

/** How long the silent re-establishment may keep the skeleton up before a card goes up anyway: for a HANGING attempt
 *  (a rejection shows the card at once). Shorter than `trySilentReauth`'s 8s on purpose: the attempt keeps running
 *  behind the card and a late success still grants. */
const SILENT_BEFORE_CARD_MS = 4000;

/** Grant `named` now — or, while a card's own sign-in is in flight, once it has settled and only if nothing granted
 *  meanwhile. That sign-in's success grants for itself (`finishSignIn`), after the set-password marker is written; a
 *  grant a moment earlier would run the first grant without the marker. */
function grantNamedOnceFree() {
    if (!signInInFlight()) { grant(); return; }
    const epoch = _accessEpoch;   // the lock this stood down under: the only one it may grant
    afterSignInSettles(() => {
        if (_accessEpoch === epoch && getAccessType() === 'none'
            && decideAccess({ session: getSession(), firebaseUser: auth.currentUser }) === 'named') grant();
    });
}

/**
 * Re-establish the member's own identity with nothing typed: `ensureNamedSession` with no password tries ONLY the
 * surname (AUTH_AND_SESSIONS.md → "Re-establishing on page load"), so it fails cleanly for a migrated member. The
 * RESULT is read from `decideAccess` (the live user), never the boolean: an anonymous identity is never granted.
 * @param {string} name
 * @returns {Promise<boolean>}
 */
async function trySilentReauth(name) {
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let bound;
    try {
        // Timing out does not cancel the sign-in: the watcher picks up a late success.
        await Promise.race([
            ensureNamedSession(name),
            new Promise(resolve => { bound = setTimeout(resolve, 8000); }),
        ]);
    } catch { /* a failed re-auth is the expected outcome for a migrated member */ }
    finally { clearTimeout(bound); }
    try {
        return decideAccess({ session: getSession(), firebaseUser: auth.currentUser }) === 'named';
    } catch { return false; }
}

/** Why the held session is locked, and which no answer it is, asked NOW. */
const lockFacts = () => { const a = getAuthSnapshot(); return { online: globalThis.navigator?.onLine, authStatus: a.status, authError: a.error }; };
const lockReasonNow = () => heldLockReason(lockFacts());
const noAnswerKindNow = () => noAnswerKind(lockFacts());

/** A LATER answer is NO: the no-connection card gives way to the member's sign-in — only that card, so one opened by
 *  "Sign in instead" is not mounted again — and the page is told.
 *  @param {string} name */
function refusedLater(name) {
    if (lockCardId() === 'calendarNoConnection') showMemberPanel(name);
    tellRefused();
}

/** Tell the page the answer was no; a hook that fails must not stand between the member and their sign-in. */
function tellRefused() { try { _onRefused?.(); } catch (e) { console.error('[CalendarAccess] the refused hook failed', e); } }

/**
 * The card for a held session the silent attempt did not open: the come-back card on a REFUSAL, the no-connection
 * card when NO ANSWER came (owner decision: a dropped signal must not ask for a password).
 * @param {string} name @param {number} lock  The lock the card stands under; a retry may grant under it only.
 */
function showHeldCard(name, lock) {
    if (lockReasonNow() === 'refused') { showMemberPanel(name); tellRefused(); return; }
    // "Sign in instead" keeps a wrong diagnosis (a captive portal, a reset check that will not answer) from being a
    // dead end (CALENDAR_DATA.md 11). It is not an answer, so `onRefused` is not told.
    showNoConnectionPanel(name, () => retryHeldSession(name, lock),
        () => { if (_accessEpoch === lock && getAccessType() === 'none') showMemberPanel(name); }, noAnswerKindNow);
}

/**
 * The no-connection card's Try again (and the browser's `online`): the boot's silent attempt again. A success grants,
 * a refusal swaps in the come-back card, and still no answer leaves the card up.
 * @param {string} name @param {number} lock
 */
async function retryHeldSession(name, lock) {
    const ok = await trySilentReauth(name);
    if (_accessEpoch !== lock || getAccessType() !== 'none') return;
    if (ok) { grantNamedOnceFree(); return; }
    if (lockReasonNow() === 'refused') refusedLater(name);
}

/**
 * Re-lock a Calendar whose access has gone while it was open, and say why. `permission-denied` means the session
 * expired or was revoked, NOT a poor network: "couldn't update, try again" would be a loop the member cannot win.
 * THE ONE CALL FOR EVERY ROUTE THAT LOSES ACCESS: the first load calls it directly, a refused month read through
 * calendar-overrides.js, which has already shut the state.
 */
export function handleAccessLost() {
    // SHUT FIRST: from this line neither the roster reads nor the documents can serve this device's saved copy
    // behind the card, and everything that must follow a loss is told from inside the write.
    if (hasCalendarAccess()) setCalendarAccess(false);
    // Already locked: the card is up. (`_grantedAs`, not the state: a refused month read shuts the state before it
    // calls here, and its card is still owed.)
    if (_grantedAs === null) return;
    _grantedAs = null;
    document.body.classList.remove('calendar-unlocked');
    // The come-back card while their session is held, the front door once it has gone (CALENDAR_DATA.md 11).
    const why = 'Calendar access has expired. Sign in again to carry on.';
    const held = getSession();
    if (held?.name) showMemberPanel(held.name, why);
    else showSignInPanel(why).catch(() => {});
}

// ── Boot ──

/**
 * Decide access and either start the Calendar or show a sign-in card.
 * @param {{ onGranted: () => void, onEveryGrant?: (() => void)|null, paintBeforeDecision?: (() => boolean)|null, onAwaitingInput?: (() => void)|null, onSignedInInPlace?: (() => void)|null, onRefused?: (() => void)|null }} deps
 *   onGranted runs ONCE, on the first grant: everything `calendar-app.js` builds waits for it, so none of the
 *   Calendar exists while locked, and a second run would duplicate it.
 *   onEveryGrant runs on EVERY grant, before `onGranted`. Anything of the PAGE's that a re-lock takes away comes back
 *   here, or it stays away for the session. (Not the roster reads or documents: `grant` opens those itself.)
 *   paintBeforeDecision puts the member's OWN stored roster in the lock slot while the decision runs, and says
 *   whether it did. It is NOT a grant: no override read opens, and any card replaces it, except the no-connection
 *   card, which keeps it beneath.
 *   onAwaitingInput is told when a card that needs TYPING, or the no-connection card, goes up: the page's speed
 *   sample stops there.
 *   onRefused is told when the answer is NO (nothing held, or refused) — never for no answer.
 *   onSignedInInPlace runs when a card's sign-in is granted without a reload, BEFORE that grant (`finishSignIn`).
 * @returns {Promise<'named'|'none'>}
 */
export async function initCalendarAccess({ onGranted, onEveryGrant = null, paintBeforeDecision = null, onAwaitingInput = null, onSignedInInPlace = null, onRefused = null }) {
    _onGranted = onGranted;
    _onEveryGrant = onEveryGrant;
    _onAwaitingInput = onAwaitingInput;
    _onSignedInInPlace = onSignedInInPlace;
    _onRefused = onRefused;
    _everGranted = false;
    // Hide the workspace SYNCHRONOUSLY, before any await: the browser paints during the decision, and would flash an
    // empty Calendar at somebody about to be shown a sign-in card.
    setWorkspaceHidden(true);
    document.body.classList.add('calendar-locked');

    // Say something if the decision is slow. Every path out disarms it: `grant()` and the cards call
    // `unmountLockCard()`, which owns the timer.
    armSkeleton(SKELETON_AFTER_MS);
    // The member's own roster instead of a skeleton, when this device holds one. Mounting it disarms the timer.
    if (paintBeforeDecision) {
        try { paintBeforeDecision(); } catch (e) { console.warn('[CalendarAccess] early paint failed', e); }
    }

    /** @type {'named'|'none'} */
    let type;
    try { type = await resolveAccess(); }
    catch (e) { console.error('[CalendarAccess] decision failed', e); type = 'none'; }

    // No other outcome opens it: override and document reads need a member claim.
    if (type === 'named') { grant(); return type; }

    // Locked — but the decision is a SNAPSHOT of a restore that may not have finished. So keep listening, and ask
    // WHO: a browser holding a live session is a member whose identity has gone, not an unknown visitor, and gets
    // their own way back rather than the front door.
    _stopWatcher = watchForLateNamedIdentity();
    const held = getSession();
    if (!held?.name) {
        // Nothing held is an answer, and it is no.
        tellRefused();
        await showSignInPanel();
        return 'none';
    }

    // ── THE SILENT ATTEMPT RUNS BEHIND THE SKELETON, NOT BEHIND A SIGN-IN CARD ──
    // A restore that merely misses the boot budget is routine (LATENCY.md → First reading), and a card then reads as
    // "the app keeps asking for my password". The card is DEFERRED, not withheld: it appears the moment silence
    // definitively fails, or at the defer bound if the attempt is hanging. Put the skeleton up NOW unless it already
    // is: the timer may not have fired. `showBootSkeleton` replaces whatever the slot holds.
    if (lockCardId() !== 'calendarBooting') showBootSkeleton();
    const lock = _accessEpoch;
    const silent = trySilentReauth(held.name);
    /** @type {ReturnType<typeof setTimeout>|null} */ let deferTimer = null;
    // THE WAIT MUST NOT STRAND THE MEMBER: a rejection let through here would leave them on the skeleton for good,
    // so it is caught as `false`, which shows the recoverable sign-in card.
    const ok = await Promise.race([
        silent.finally(() => { if (deferTimer) { clearTimeout(deferTimer); deferTimer = null; } }),
        new Promise(resolve => { deferTimer = setTimeout(() => resolve(null), SILENT_BEFORE_CARD_MS); }),
    ]).catch(() => false);
    // The late-identity watcher may have granted while we waited. Granting twice restarts the roster reads, so
    // whichever route arrives second stands down.
    const heldNow = getAccessType();
    if (heldNow !== 'none') return heldNow;
    if (ok) { grant(); return 'named'; }
    showHeldCard(held.name, lock);
    // `null`: the attempt is still out past the defer bound. A late success grants; a late REFUSAL swaps the
    // no-connection card for the come-back card.
    if (ok === null) silent.then(late => {
        if (_accessEpoch !== lock || getAccessType() !== 'none') return;
        if (late) grantNamedOnceFree();
        else if (lockReasonNow() === 'refused') refusedLater(held.name);
    });
    return 'none';
}
