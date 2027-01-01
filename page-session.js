// @ts-check
/**
 * page-session.js — how a signed-in page LEAVES a session, and what it does when the session leaves IT: routines
 * shared by every protected page, so none can lose unsaved edits at sign-out, show the previous member's page on Back
 * after sign-out, or stay on a revoked session whose every save fails.
 *
 * `warnOnUnload(isDirty)` — the browser's "Leave site?" for unsaved work; stands down once a leave or sign-out has
 * been ANSWERED.
 * `askBeforeLeavingByLink(isDirty)` — the same question IN the page before a drawer or About link leaves (phones
 * never show the browser's). `leaveAfterAsking` asks it for one control; `LEAVE_ANSWERED` says another surface asked.
 * `keepDraftWhenHidden(isDirty, slot)` — for exits nothing can ask about: a copy kept on hide and offered next load
 * (unsaved-draft.js).
 * `onReturnToPage(afterMs, fn)` — a page back in view after `afterMs`; `onNewDay(fn)` — the date has turned.
 * `askBeforeSignOut(isDirty, isSending?)` — the drawer's `beforeSignOut`, BEFORE anything is released, so Cancel leaves
 * everything as it was.
 * `signOutAndLeave({ to })` — clear the session, then leave WITHOUT this page in the history.
 * `reloadIfRestoredForSomeoneElse()` — reload a page restored by Back, or left open in another tab, whose member is
 * no longer the signed-in one. `rebaseRestoreGuard()` marks a page rebuilt in place for the new member.
 * `guardNamedSession(…)` — once Firebase settles: an unconfirmed own session signs in again at once, and one that
 * goes LATER gets the same sign-in. Both release the push record, clear the session and tear down the drawer first. A
 * session that could not be DECIDED (policy `pending`) clears nothing: the sign-in shows over a kept session, and a
 * late identity reloads the page into itself.
 * NOT owned: the per-page differences, which are passed in. The Calendar and the Pay Calculator do not use
 * `guardNamedSession` (their headers say why). Access is `auth-policy.js`'s; the Firestore rules are the boundary.
 */

import { auth, onAuthStateChanged } from './firebase-client.js';
import { nameToEmail } from './auth-identity.js';
import { getSession, clearSession, releasePushForEndingHold, AUTH_KEY } from './session.js';
import { requirePage } from './auth-policy.js';
import { getAuthSnapshot } from './auth-state.js';
import { watchIdentityLoss } from './claim-retry.js';
import { resetNavPanel } from './nav-panel.js';
import { huddleOpensAsFile } from './doc-dates.js';
import { formatISO, msToNewDay, londonNow } from './date-format.js';
import { confirmDialog, whenHistorySettled, isPlainClick } from './overlay.js';
import { writesInFlight } from './slow-save.js';
import { signInUnderWay, serverAtWork, workHeld } from './unsaved-work.js';
import { heldLockReason } from './calendar-access-core.js';

/**
 * A sign-out or a leave has been answered: `warnOnUnload` does not ask again, and `keepDraftWhenHidden` keeps
 * nothing.
 */
let _leaving = false;
/**
 * The page is reloading because the IDENTITY changed under it. That must not be stoppable ("Stay" would keep a page
 * up for somebody who has signed out), but nobody answered a leave, so a draft is still kept.
 */
let _identityReload = false;
/**
 * Reload because the IDENTITY changed: never stoppable, or "Stay" leaves a dead sign-in card up. A draft is still
 * kept.
 */
export function reloadForIdentity() { _identityReload = true; window.location.reload(); }

/**
 * What every way off a page with unsaved work asks. A move WITHIN the page asks `DISCARD_QUESTION` instead.
 *
 * IT SAYS THE WORK IS LOST, BECAUSE IT IS: an answered leave keeps no draft. One cancel word, "Keep editing",
 * everywhere.
 */
export const LEAVE_QUESTION = Object.freeze({
    title: 'Leave without saving?',
    message: 'Your unsaved changes on this page will be lost.',
    confirmLabel: 'Leave without saving',
    cancelLabel: 'Keep editing',
    danger: true,
});

/**
 * …and while a save is still SENDING, which leaving does not stop: somebody who left to be rid of a change would find it
 * saved. (Sign-out has its own, `askBeforeSignOut`: that can lose the save.)
 */
const LEAVE_MID_SAVE_QUESTION = Object.freeze({
    ...LEAVE_QUESTION,
    title: 'Leave now?',
    message: 'A change is still saving, and may be saved even if you leave. Anything you haven’t saved will be lost.',
    confirmLabel: 'Leave now',
});
// …or a CLOUD FUNCTION is at work, which `writesInFlight` does not count: a reset walked away from still happens.
const leaveQuestion = () => (writesInFlight() > 0 || serverAtWork() ? LEAVE_MID_SAVE_QUESTION : LEAVE_QUESTION);

/**
 * What a move WITHIN a page asks when it would throw unsaved work away (Admin: another week, member or date). The
 * member stays and only the changes go, so it names what is lost; the safe answer keeps the leave question's word and
 * place.
 */
export const DISCARD_QUESTION = Object.freeze({
    title: 'Discard your unsaved changes?',
    message: 'They will be lost if you move on now.',
    confirmLabel: 'Discard changes',
    cancelLabel: 'Keep editing',
    danger: true,
});

/** Warn before the tab closes or navigates while there is unsaved work. @param {() => boolean} isDirty */
export function warnOnUnload(isDirty) {
    hearAnsweredLeave();
    window.addEventListener('beforeunload', (e) => {
        if (!_leaving && !_identityReload && isDirty()) { e.preventDefault(); e.returnValue = ''; }
    });
}

/** Where the app draws links that leave the page: the drawer, every page's About and ? panels, and the page itself. */
const LEAVING_ZONES = ['.nav-panel', '#iconLightbox', '#tipsLightbox', 'main'];

/**
 * Does following this link take the member off the page? Not a fragment, not mail, not a download, and not a `_blank` link.
 * @param {HTMLAnchorElement} link
 * @returns {boolean}
 */
function leavesPage(link) {
    const href = link.getAttribute('href') ?? '';
    // The drawer's Daily Huddle row, when the latest Huddle is a FILE: it opens in a new tab, so no work is lost. If
    // it proves to be read in the app after all, the hand-over goes through a link that IS asked about.
    if (link.classList.contains('nav-panel-link--huddle') && huddleOpensAsFile()) return false;
    return !!href && !href.startsWith('#') && !/^mailto:/i.test(href) && !link.download && link.target !== '_blank';
}

/**
 * Ask before a LINK in the drawer, the About panel or the page leaves it with unsaved work. Capture phase on `document`, so it runs
 * before the link's own listeners; on "Leave" it clicks the link again with itself stood aside, so whatever the page
 * hangs on that link still runs. A click that opens somewhere else (`isPlainClick`) is not asked about: this page stays,
 * and "Leave" could not honour it, as the second click carries no modifier.
 * @param {() => boolean} isDirty
 */
export function askBeforeLeavingByLink(isDirty) {
    let passing = false;
    document.addEventListener('click', (e) => {
        if (passing || !isDirty() || !isPlainClick(e)) return;   // a new tab keeps this page, and "Leave" could not honour it
        const link = /** @type {HTMLAnchorElement|null} */ (/** @type {Element} */ (e.target)?.closest?.('a[href]'));
        if (!link || !LEAVING_ZONES.some(zone => link.closest(zone)) || !leavesPage(link)) return;
        e.preventDefault();
        e.stopPropagation();
        confirmDialog({ ...leaveQuestion() })
            .then((ok) => {
                if (!ok) return;
                _leaving = true;
                passing = true;
                try { link.click(); } finally { passing = false; }
            });
    }, true);
}

/**
 * Ask before ONE control (a header logo) leaves the page with unsaved work, as a drawer link does.
 * @param {() => boolean} isDirty @param {() => void} go what leaving does
 * @returns {Promise<void>}
 */
export async function leaveAfterAsking(isDirty, go) {
    if (isDirty() && !(await confirmDialog({ ...leaveQuestion() }))) return;
    leaveNow(go);
}

/**
 * Leave NOW, the question already answered: marked first, so nothing asks again and no draft is kept.
 * @param {() => void} go what leaving does
 */
function leaveNow(go) {
    _leaving = true;
    go();
}

/**
 * Sent by a question asked OUTSIDE this module once answered with a leave (a notification's "Open it" or "Reload",
 * sw-register.js). An EVENT, not an import: sw-register.js is in modules that must never reach the Firebase client
 * (calendar-access-gate.test.mjs), and this module does.
 */
export const LEAVE_ANSWERED = 'myb-leave-answered';
let _hearingAnsweredLeave = false;
function hearAnsweredLeave() {
    if (_hearingAnsweredLeave) return;
    _hearingAnsweredLeave = true;
    window.addEventListener(LEAVE_ANSWERED, () => { _leaving = true; });
    // BACK can restore the page with that work still on it: the answer was for the visit that ended.
    window.addEventListener('pageshow', (e) => { if (/** @type {PageTransitionEvent} */ (e).persisted) _leaving = false; });
}

/**
 * Keep a copy of unsaved work whenever the page is HIDDEN, for the exits nothing can ask about: iOS discards a
 * background page, and a swipe back asks nothing. `visibilitychange` is what iOS sends before it can discard;
 * `pagehide` what a navigation sends. Hidden while clean forgets the copy — and so does an ANSWERED leave or
 * sign-out, because both were a discard.
 * @param {() => boolean} isDirty
 * @param {{ keep: () => void, forget: () => void }} slot  writes, or deletes, this page's draft
 */
export function keepDraftWhenHidden(isDirty, slot) {
    hearAnsweredLeave();
    const onHide = () => {
        try { if (!_leaving && isDirty()) slot.keep(); else slot.forget(); }
        catch (err) { console.error('[page-session] the unsaved-work draft could not be kept:', err); }
    };
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') onHide(); });
    window.addEventListener('pagehide', onHide);
}

/**
 * Run `fn` when the page comes back into view after at least `afterMs` out of it, by the wall clock. iOS keeps an
 * installed app resident for days, so a page that read its data once goes on showing it. A return through the
 * back/forward cache counts too.
 * @param {number} afterMs
 * @param {(awayMs: number) => void} fn
 */
export function onReturnToPage(afterMs, fn) {
    /** @type {number|null} */ let hiddenAt = document.visibilityState === 'hidden' ? Date.now() : null;
    const back = () => {
        if (hiddenAt === null) return;
        const away = Date.now() - hiddenAt;
        hiddenAt = null;
        if (away >= afterMs) fn(away);
    };
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') hiddenAt ??= Date.now(); else back();
    });
    window.addEventListener('pagehide', () => { hiddenAt ??= Date.now(); });
    window.addEventListener('pageshow', (e) => { if (/** @type {PageTransitionEvent} */ (e).persisted) back(); });
}

/**
 * Run `fn` once the date has turned: on a page LEFT OPEN past midnight (a station PC), or back in view on a later day,
 * where a hidden tab's timer was held back.
 * @param {() => void} fn
 */
export function onNewDay(fn) {
    let day = formatISO(londonNow());
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let timer;
    const check = () => {
        clearTimeout(timer);
        timer = setTimeout(check, msToNewDay());
        const today = formatISO(londonNow());
        if (today !== day) { day = today; fn(); }
    };
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
    check();
}

/**
 * Is anything on the page not yet SENT? What is on its way is the question's own first sentence, never "your unsaved
 * changes" as well. Asked of the parts that report (unsaved-work.js), else of the page. @param {() => boolean} isDirty
 */
function notSentYet(isDirty) {
    const held = workHeld();
    return held.length ? held.some(w => w.state === 'editing' || w.state === 'failed') : isDirty();
}

/**
 * The drawer's `beforeSignOut`: ask first with unsaved work, or a SAVE STILL SENDING (a range booking commits in
 * chunks; signed out between them, the rest is refused with nothing on screen to say so), or a CLOUD FUNCTION at work,
 * which signing out does not stop. Resolves `false` to cancel, in which case nothing has been released.
 * @param {() => boolean} isDirty
 * @param {() => boolean} [isSending]  for a page whose save can be under way with no write out yet (it reads first)
 * @returns {() => Promise<boolean>}
 */
export function askBeforeSignOut(isDirty, isSending = () => writesInFlight() > 0) {
    return async () => {
        // A TITLE ON EACH (untitled, the dialog's accessible name is its whole message), AND THE CONSEQUENCE STATED.
        if (isSending()) {
            // Both facts when both are true.
            const dirty = notSentYet(isDirty);
            const alsoDirty = dirty ? ' Your unsaved changes on this page will be lost too.' : '';
            return confirmDialog({
                title: 'Sign out now?',
                message: `A change is still saving — if you sign out now it may be lost.${alsoDirty}`,
                confirmLabel: 'Sign out', cancelLabel: dirty ? 'Keep editing' : 'Stay signed in', danger: true,
            });
        }
        // NOT "it may be lost": the server finishes it, and what goes is the answer (a one-time code is shown only once).
        if (serverAtWork()) {
            const dirty = notSentYet(isDirty);
            return confirmDialog({
                title: 'Sign out now?',
                message: `A change is still being made. It carries on if you sign out, but you won’t see whether it worked.${dirty ? ' Your unsaved changes on this page will be lost.' : ''}`,
                confirmLabel: 'Sign out', cancelLabel: dirty ? 'Keep editing' : 'Stay signed in', danger: true,
            });
        }
        return !isDirty() || await confirmDialog({
            title: 'Sign out without saving?',
            message: 'You have unsaved changes. If you sign out now they will be lost.',
            confirmLabel: 'Sign out', cancelLabel: 'Keep editing', danger: true,
        });
    };
}

/**
 * Clear the session and leave, keeping this page out of the history.
 * @param {{ to?: string|null }} [opts] `null` (the default) stays here and shows this page's sign-in.
 */
export function signOutAndLeave({ to = null } = {}) {
    _leaving = true;
    clearSession();
    if (to === null) window.location.reload();
    else window.location.replace(to);
}

/** Already installed? (A coordinator re-entered by an in-place sign-in calls it twice.) */
let _restoreGuarded = false;
/** Who the page was built for, and who was signed in when it was last left. @type {string|null} */
let _builtFor = null;
/** @type {string|null} */
let _leftAs = null;

/**
 * Reload a restored page shown for anybody but its member (nobody included). A restore passes only when it matches
 * BOTH who the page was BUILT for (another tab may have changed the session) and who was signed in when it was LEFT
 * (an in-place sign-in changes that without a load). Erring this way costs a harmless reload; the other shows one
 * member's data to another.
 */
export function reloadIfRestoredForSomeoneElse() {
    if (_restoreGuarded) return;
    _restoreGuarded = true;
    _builtFor = getSession()?.name ?? null;
    _leftAs = _builtFor;
    window.addEventListener('pagehide', () => { _leftAs = getSession()?.name ?? null; });
    window.addEventListener('pageshow', (e) => {
        const now = getSession()?.name ?? null;
        if (e.persisted && (now !== _builtFor || now !== _leftAs)) reloadForIdentity();
    });
    // ANOTHER TAB, WHILE THIS ONE IS OPEN: a sign-out there would leave this page fully rendered, and a colleague
    // signing in would send every save here on their token. `watchIdentityLoss` sees neither. `storage` fires in
    // every OTHER tab; the names are compared, so a renewal for the same member reloads nothing.
    window.addEventListener('storage', (e) => {
        if (e.key !== AUTH_KEY) return;
        if (sessionName(e.oldValue) !== (getSession()?.name ?? null)) reloadForIdentity();
    });
}

/**
 * The page has just been rebuilt, in place, for whoever is signed in NOW; without this a restore for them costs a
 * needless reload. It never lets a DIFFERENT member through: the identity at `pagehide` is still recorded.
 */
export function rebaseRestoreGuard() {
    _builtFor = getSession()?.name ?? null;
}

/** sessionStorage: when this tab last reloaded into an identity that landed late. */
const LATE_IDENTITY_RELOAD = 'myb_late_identity_reload';
/**
 * Whether an automatic reload may run now: `'reload'` when none has in the last two minutes (and it is stamped),
 * `'too-soon'` inside them, `'no-memory'` when this tab cannot remember one (iOS private mode throws).
 *
 * WITHOUT THAT MEMORY, NO AUTOMATIC RELOAD: a start-up that stalls every time would loop. The page asks instead (the
 * card's Try again), and a tap cannot loop.
 * @param {number} now @param {string} [key]  whose allowance: the late identity's (default) or the online event's
 * @returns {'reload'|'too-soon'|'no-memory'}
 */
export function lateReloadAllowed(now, key = LATE_IDENTITY_RELOAD) {
    try {
        const last = parseInt(sessionStorage.getItem(key) || '0', 10) || 0;
        if (now - last < LATE_RELOAD_GAP_MS) return 'too-soon';
        sessionStorage.setItem(key, String(now));
        return 'reload';
    } catch {
        return 'no-memory';
    }
}

/** The identity came back on a tab that cannot reload by itself. */
export const LATE_IDENTITY_NOTICE = 'You’re signed in again on this device.';
/**
 * Longer than any start-up stall plus the SDK's own 30s lookup timeout, so a second landing inside it can only be the
 * same stall again.
 */
export const LATE_RELOAD_GAP_MS = 120_000;

/** The member a stored session value names, or null. @param {string|null|undefined} raw */
function sessionName(raw) {
    try { return (raw && JSON.parse(raw)?.name) || null; } catch { return null; }
}

/** Once this page has signed the member out on this device. */
export const SIGNED_OUT_NOTICE = 'You’ve been signed out on this device. Sign in again to carry on.';
/**
 * The page's identity got NO ANSWER: a dropped signal is not a sign-out, and the session is kept (owner decision). It
 * promises only what the page does.
 */
export const NO_CONNECTION_NOTICE = 'Can’t connect right now. You’re still signed in, so there’s no need to sign in again: select Try again when you have a signal.';
/**
 * The sign-in could not be confirmed though the connection is there (`heldLockReason`): "no signal" would be untrue,
 * and each Try again would extend a rate limit.
 */
export const SIGN_IN_AGAIN_NOTICE = 'This device needs to sign you in again. You’ll only need your password.';
/**
 * sessionStorage: the last reload because the browser came back online. Its own allowance, so neither uses up the
 * other.
 */
const ONLINE_RELOAD = 'myb_online_reload';

const CARD_NOTICE = Object.freeze({ 'signed-out': SIGNED_OUT_NOTICE, back: LATE_IDENTITY_NOTICE, 'no-answer': NO_CONNECTION_NOTICE, unconfirmed: SIGN_IN_AGAIN_NOTICE });

/**
 * Once the page's Firebase session settles: sign in again now if unconfirmed, and later if the account goes
 * mid-visit.
 * @param {{ page: string, pageLabel: string, member: string, established: Promise<any>|any,
 *           about?: import('./login-overlay.js').LoginAbout|null }} opts
 *   The card is the shared sign-in, reloading on success, on EVERY page: a page's own card never hears `back`, so a
 *   tab that cannot reload by itself would show no Try again. It is FOR `member`, and says so once this page has
 *   cleared the session: a blank card asking for grade and name again reads like a fault. `about` is what it says the
 *   page is.
 * @returns {Promise<void>}
 */
export function guardNamedSession({ page, pageLabel, member, established, about = null }) {
    // Loaded on demand: the Calendar and the Pay Calculator import this module and never call this.
    /** @type {(why: 'signed-out'|'back'|'no-answer'|'unconfirmed') => void} */
    const showSignIn = (why) => { import('./login-overlay.js')
        .then(({ initLoginOverlay, dismissLoginOverlay }) => {
            // BACK, ON A TAB THAT CANNOT RELOAD BY ITSELF: the card is drawn again saying so. Never under a sign-in
            // in flight — read off the card's busy Back link, NOT a disabled button, which the 30-second lock
            // disables too.
            if (why === 'back') { if (document.querySelector('#loginOverlay .login-back--busy')) return; dismissLoginOverlay(); }
            initLoginOverlay({ pageLabel, about, presetName: member,
                notice: CARD_NOTICE[why], onSuccess: reloadForIdentity,
                // Its notice says to press this, so it LEADS.
                alternative: why === 'back' || why === 'no-answer' ? { label: 'Try again', lead: true, onSelect: reloadForIdentity } : null });
        })
        .catch((err) => { console.error('[page-session] sign-in could not load:', err); reloadForIdentity(); }); };
    // The push record goes FIRST, as at every end of a member's hold — never awaited. The sign-in waits for the
    // reset's history step to land, because it pushes an entry of its own.
    const relogin = () => { releasePushForEndingHold(); clearSession(); resetNavPanel(); whenHistorySettled(() => showSignIn('signed-out')); };
    // NOTHING IS KNOWN YET, SO NOTHING IS TAKEN AWAY: `pending` means no answer (`terminalAuthEvent`, session.js),
    // not a refusal. Keep the session and drawer, show the sign-in, and reload into a late identity rather than leave
    // a page whose writes fail. ONE automatic reload per two minutes: a connection that never answers makes the SDK
    // emit the stored user after ~30s on EVERY load, so an uncapped reload loops. A reload mid-sign-in keeps the
    // set-password step (login-core.js `holdPasswordMarker`).
    const holdForLateIdentity = () => {
        const { status, error } = getAuthSnapshot();
        showSignIn(heldLockReason({ online: navigator.onLine, authStatus: status, authError: error }) === 'no-answer' ? 'no-answer' : 'unconfirmed');
        // THE SIGNAL COMING BACK OPENS THE PAGE, on an allowance of its own, and never over a sign-in under way.
        const onOnline = () => {
            if (signInUnderWay()) return;   // still listening: one that fails leaves the next return to open the page
            window.removeEventListener('online', onOnline);
            if (lateReloadAllowed(Date.now(), ONLINE_RELOAD) === 'reload') reloadForIdentity();
        };
        window.addEventListener('online', onOnline);
        const email = nameToEmail(member);
        const stop = onAuthStateChanged(auth, (/** @type {import('firebase/auth').User|null} */ user) => {
            if (!user || user.isAnonymous || user.email !== email) return;
            stop();
            const may = lateReloadAllowed(Date.now());
            if (may === 'reload') reloadForIdentity();
            else if (may === 'no-memory') showSignIn('back');
        });
    };
    return Promise.resolve(established).then(() => {
        const { decision } = requirePage(getAuthSnapshot(), page);
        if (decision === 'login')   { relogin(); return; }
        if (decision === 'pending') { holdForLateIdentity(); return; }
        watchIdentityLoss({
            uid: auth.currentUser?.uid,
            watch: (cb) => onAuthStateChanged(auth, cb),
            stillLost: () => !auth.currentUser && getSession()?.name === member,
            onLost: relogin,
        });
    });
}
