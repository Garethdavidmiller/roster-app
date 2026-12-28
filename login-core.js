// @ts-check
/**
 * login-core.js — the sign-in card's DOM-FREE rules: one sign-in attempt (`runNamedSignIn`), the links its
 * explanation may carry, what a failed reset request says, the set-password step's marker held across an attempt, and
 * a page's own sign-in explanation (`signInAboutFor`).
 *
 * login-overlay.js keeps the markup and wiring and re-exports these. No session state is imported: `runNamedSignIn`
 * is handed everything it touches. The marker is localStorage only.
 */

import { isCredentialRejection, credentialCandidatesFor, surnamePassword, PW_FORCE_ASK } from './auth-identity.js';
import { serverAnswer } from './fetch-timeout.js';
// own-password.js imports only auth-identity.js, so these rules load without Firebase.
import { withTimeout } from './own-password.js';
import { lsGet, lsSet, lsDel } from './ls.js';
import { PW_FORCE_PENDING_PREFIX } from './storage-keys.js';

/**
 * How long one sign-in may take before the APP ends it. Not `AUTH_RESTORE_TIMEOUT_MS` (8 seconds, for finding a SAVED
 * identity): on patchy station Wi-Fi that would report a failure while Firebase signs the colleague in a moment
 * later. At 8 seconds the card only says it is taking longer than usual. Past this, an answer that still arrives
 * opens the page (`late`, below; `awaitLateSignIn`) — for a member whose session this device already holds. A FIRST
 * sign-in's late answer is signed back out: on a shared device nothing stays signed in behind a card that said it
 * failed.
 */
export const SIGN_IN_GIVE_UP_MS = 30_000;

/**
 * The DOM-free core of a sign-in attempt. Establishes the member's named Firebase session, time-boxed, and commits
 * the LOCAL session ONLY if auth genuinely resolves, so a hung auth never leaves a "half signed-in" state
 * (AUTH_AND_SESSIONS.md → "The login freeze"). Resolved but NOT named is a failure: there is no anonymous session to
 * accept.
 * @param {object} deps
 * @param {() => Promise<boolean>} deps.ensureNamedSession  pre-bound to the member name
 * @param {() => boolean} deps.saveSession                  pre-bound to the member name; false if storage is blocked
 * @param {() => void} deps.clearSession
 * @param {() => (string|null|undefined)} deps.getAuthError
 * @param {(code: any) => boolean} deps.isTransient
 * @param {(code: any) => boolean} [deps.isCredential]  a DEFINITIVE credential rejection
 * @param {() => boolean} [deps.keepsLocalSession]  true when this device already holds a session for the SAME member
 *   — a failed attempt then leaves it alone
 * @param {() => void} [deps.releaseEndedHold]  runs just before a failure clears the session: releases this device's
 *   push record when the session is ANOTHER member's — not awaited
 * @param {number} [deps.timeoutMs]
 * @returns {Promise<{ ok: boolean, error?: string, kind?: 'timeout'|'ratelimit'|'transient'|'credential'|'other'|'storage', late?: Promise<boolean> }>}
 *   ok=true ⇒ local session saved; caller runs onSuccess. `kind` names a failure's cause (only 'credential' counts
 *   towards the lockout). A 'timeout' carries `late`: the attempt itself, true only for a named session it still
 *   made.
 */
export async function runNamedSignIn({ ensureNamedSession, saveSession, clearSession, getAuthError, isTransient, isCredential = isCredentialRejection, keepsLocalSession = () => false, releaseEndedHold = () => {}, timeoutMs = SIGN_IN_GIVE_UP_MS }) {
    let named = false, authResolved = true, threw = false;
    const attempt = Promise.resolve().then(ensureNamedSession).catch(() => { threw = true; return false; });
    try {
        named = await withTimeout(attempt, timeoutMs);
    } catch {
        authResolved = false;   // past `timeoutMs` with no answer
    }
    // A sign-in that THREW has failed: worded as the timeout, but with no `late` — nothing is left to arrive.
    if (threw) authResolved = false;
    if (!authResolved || !named) {
        // Never leave a stale session behind a failed sign-in — UNLESS it is this member's own. A returning member
        // can hold a live 60-day session whose Firebase identity has gone; a mistyped password or a timeout must not
        // wipe it, and with it the silent re-sign-in that would work once back online. Somebody else's session still
        // goes, with their push record.
        if (!keepsLocalSession()) { releaseEndedHold(); clearSession(); }
        // `kind` is the CAUSE: only a wrong password may drive the lockout. Messages: AUTH_AND_SESSIONS.md → "Sign-in
        // error copy"; an account matter names "the admin".
        if (!authResolved) return { ok: false, kind: 'timeout', error: 'Couldn’t complete sign-in — check your connection and try again.', ...(threw ? {} : { late: attempt.then(Boolean) }) };
        const code = getAuthError();
        if (code === 'auth/too-many-requests') return { ok: false, kind: 'ratelimit', error: 'Too many attempts — wait a few minutes and try again.' };
        // A browser that could not sign an account OUT is transient to the session (session.js), but no network
        // fault: the card says the 'other' line.
        if (isTransient(code) && !/-shed-failed$/.test(String(code))) return { ok: false, kind: 'transient', error: 'Couldn’t reach sign-in — check your connection and try again.' };
        // A wrong password AND an account never provisioned (whose remedy is set-up, so no reset is promised). ONE
        // sentence for both, so the card never tells a stranger which it was.
        if (isCredential(code)) return { ok: false, kind: 'credential', error: 'Password not recognised — check it and try again. Forgotten it, or new here? Use the button below to ask the admin.' };
        // EVERYTHING ELSE IS NOT A PASSWORD PROBLEM (a site missing from the API key's referrers, a disabled account,
        // sign-in switched off…): not counted towards the lockout, no reset prompt, the typed password kept. The
        // sentence names no cause, so it reads the same for every name.
        return { ok: false, kind: 'other', error: 'Couldn’t sign you in. Try again — if it keeps happening, ask the admin.' };
    }
    // Commit ONLY now that auth has resolved. If storage is blocked (Safari's Block All Cookies), fail cleanly:
    // without the local session every page would loop back to this overlay. clearSession, so no Firebase identity is
    // stranded with no app session.
    if (!saveSession()) {
        clearSession();
        return { ok: false, kind: 'storage', error: 'This device is set to stop websites saving anything, and the app needs that to keep you signed in. On an iPhone: Settings → Apps → Safari (older iPhones: Settings → Safari), turn off Block All Cookies, then sign in again. Anywhere else, ask the admin.' };
    }
    return { ok: true };
}

/**
 * Whether a link may go on the sign-in card's explanation: a same-origin RELATIVE path ("./…") and nothing else — not
 * absolute, not "//host", not `javascript:`. This card is every page's way in. `fillAbout` drops a refused link
 * silently.
 * @param {unknown} href
 * @returns {boolean}
 */
export function isAboutLinkAllowed(href) {
    return typeof href === 'string' && /^\.\/[\w.\-/#?=&]*$/.test(href);
}

/**
 * What the card says when a reset request fails — PURE. A TIMEOUT may have arrived (told "couldn't send", they ask
 * again and the throttle drops it); a 404 (not on the server's staff list) and a 503 (requests switched off) are
 * ANSWERS that trying again will not change, so each sends them to the admin.
 * @param {any} err  `requestPasswordReset`'s rejection
 * @param {boolean} timedOut
 * @returns {string}
 */
export function resetRequestFailureLine(err, timedOut) {
    if (timedOut) return 'Couldn’t confirm the request reached the admin — it may have gone through. If you don’t hear from them soon, contact the admin directly.';
    const status = serverAnswer(err)?.status;
    if (status === 404) return 'Your name isn’t on the app’s list for reset requests yet — contact the admin directly.';
    if (status === 503) return 'Reset requests aren’t available at the moment — contact the admin directly.';
    return 'Couldn’t send the request — check your connection, or contact the admin directly.';
}

// ── THE SET-PASSWORD STEP'S MARKER IS WRITTEN WHEN A TYPED ATTEMPT STARTS ──
//
// The forced step (password-force.js) runs only where a one-shot marker says a real sign-in has just happened.
// Firebase announces the new user BEFORE the sign-in call returns, and two listeners open the page at once: the
// Calendar's late-identity watcher and page-session's late-identity hold. A marker written after the answer would be
// too late, and a member on their surname default would never be asked to choose a password.
//
// So it is written as the attempt STARTS and held while any typed attempt for that member could still sign them in,
// one the app ended included (`late`). It goes only when every one has answered NO, so a failed sign-in never
// ambushes a later ordinary load (password-force.js → "WHY IT IS LOGIN-GATED"). Counted, not flagged: the first NO
// must not take a second attempt's marker. A marker already there when the first attempt began is another page's, not
// yet consumed, and is left alone.
//
// A LATE ANSWER AFTER A NEWER ATTEMPT THAT FAILED still signs them in, and keeps the marker: it was their own correct
// password, and Firebase holds that account whatever the card does. The card opens the page (`awaitLateSignIn`). One
// that lands while a retry is STILL IN FLIGHT is held (`_heldLateSignIn`) and opens the page if the retry fails, so
// long as the card still shows them and Firebase still holds their account. A card moved to somebody else, a
// sign-out, or a newer attempt for ANOTHER member supersedes it.
//
// Cost: a page closed mid-attempt leaves the marker, and that member's next grant asks `passwordStatus` once.
//
// IT SAYS WHETHER THE PASSWORD TYPED WAS THE SURNAME (`PW_FORCE_ASK`), because the record cannot be trusted to: a
// phone that never heard its "I chose my own" note land sends it again at its next sign-in, dated then, and that can
// be after an admin reset (28 Dec 2026). With two attempts out it says the one that signed them in, else the last.

/**
 * Typed attempts, per member, that could still sign that member in: what each one's marker says, what one that did
 * sign them in said, and the marker found there first. Module-level, so a card rebuilt on the same page shares them.
 * @type {Map<string, { marks: string[], accepted: string|null, was: string|null }>}
 */
const _markerHolds = new Map();
/** What a typed attempt's marker says: the surname, padded or with symbols, asks. @param {string} name @param {string} typed */
const _markFor = (name, typed) => (credentialCandidatesFor(name, typed)[0] === surnamePassword(name) ? PW_FORCE_ASK : '1');

/**
 * A typed attempt for `name` is starting: write the marker before Firebase can announce anybody.
 * @param {string} name @param {string} typed  the password as typed; only whether it is the surname is kept
 */
export function holdPasswordMarker(name, typed) {
    const key = PW_FORCE_PENDING_PREFIX + name, mark = _markFor(name, typed);
    const held = _markerHolds.get(name) ?? { marks: [], accepted: null, was: lsGet(key) };
    held.marks.push(mark);
    _markerHolds.set(name, held);
    lsSet(key, mark);
}

/**
 * A typed attempt for `name` has answered. The marker goes only when this was the last outstanding and none signed
 * them in; one a page has already consumed is never written back.
 * @param {string} name @param {string} typed  as it was held @param {boolean} signedIn
 */
export function releasePasswordMarker(name, typed, signedIn) {
    const key = PW_FORCE_PENDING_PREFIX + name, mark = _markFor(name, typed), held = _markerHolds.get(name);
    if (!held) return;
    held.marks.splice(held.marks.indexOf(mark), 1);
    if (signedIn) held.accepted = mark;
    if (!held.marks.length) _markerHolds.delete(name);
    const says = held.accepted ?? held.marks.at(-1) ?? held.was;
    if (!says) lsDel(key);
    else if (lsGet(key)) lsSet(key, says);
}

// ── WHAT A PAGE IS, ON ITS SIGN-IN CARD (owner decision) ──
// Admin, Pay, New link and the Links Selector pass their own `about`; these pages are read here by label, so the card
// says the same at load AND when a session is lost mid-visit. Each says what the page holds, that you sign in as
// yourself, and the shared-screen footnote (`e2e/auth.spec.js`).
export const SHARED_SCREEN = 'On a shared screen, sign out from the menu when you finish.';
const SIGN_IN_ABOUT_BY_PAGE = Object.freeze({
    Settings: Object.freeze({
        lines: Object.freeze([
            'Your password, your work email for account recovery, and notifications on this device.',
            'They’re yours, so you sign in as yourself.',
        ]),
        footnote: SHARED_SCREEN,
    }),
    Operations: Object.freeze({
        lines: Object.freeze([
            'The admin’s tools: the Daily Huddle and circulars, the weekly roster upload, and staff login accounts.',
            'Only an admin can use it, so you sign in as yourself.',
        ]),
        footnote: SHARED_SCREEN,
    }),
});

/**
 * The sign-in card's explanation for a page that does not pass its own.
 * @param {string} pageLabel
 * @returns {{ lines: readonly string[], footnote: string } | null}
 */
export function signInAboutFor(pageLabel) {
    return Object.hasOwn(SIGN_IN_ABOUT_BY_PAGE, pageLabel) ? SIGN_IN_ABOUT_BY_PAGE[/** @type {keyof typeof SIGN_IN_ABOUT_BY_PAGE} */ (pageLabel)] : null;
}
