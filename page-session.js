// @ts-check
/**
 * page-session.js — how a signed-in page LEAVES a session, and what it does when the session leaves IT: four
 * routines every protected page once assembled for itself, three of the differences defects (unsaved edits
 * lost at sign-out on a phone; Back after sign-out showing the previous member's page on a shared device; a
 * revoked session leaving a page whose every save failed).
 *
 * `warnOnUnload(isDirty)` — the browser's "Leave site?" for unsaved work; stands down once a sign-out has
 * been ANSWERED, and for an update reload the page has asked about (`reloadKeepingDraft`, which keeps the draft).
 * `askBeforeLeavingByDrawer(isDirty)` — the same question IN the page before a drawer or About link leaves
 * (phones never show the browser's). `leaveAfterAsking` asks it for one control; `LEAVE_ANSWERED` says
 * another surface asked.
 * `keepDraftWhenHidden(isDirty, slot)` — for exits nothing can ask about (iOS discarding a hidden page, a
 * swipe back): a copy kept on hide and offered next load (unsaved-draft.js). An answered leave or sign-out
 * keeps nothing.
 * `onReturnToPage(afterMs, fn)` — a page back in view after `afterMs` (iOS keeps an installed app resident
 * for days).
 * `askBeforeSignOut(isDirty)` — the drawer's `beforeSignOut`, BEFORE anything is released, so Cancel leaves
 * everything as it was.
 * `signOutAndLeave({ to })` — clear the session, then leave WITHOUT this page in the history (`replace`, or a
 * reload); `to: null` stays and shows the page's own sign-in.
 * `reloadIfRestoredForSomeoneElse()` — reload a bfcache-restored page whose member is no longer the signed-in
 * one (on every page: `replace` only removes THIS one), and a page left open in another tab when that session
 * changes. `rebaseRestoreGuard()` marks a page rebuilt in place for the new member (called by `startPage`'s
 * continuation, page-start.js, which installs this guard first).
 * `guardNamedSession({ page, member, established, signIn })` — once Firebase settles: an unconfirmed own
 * session signs in again at once, and one that goes LATER gets the same sign-in. Both release the push
 * record, clear the session and tear down the drawer first (it carries the old member's name, pills and
 * notices). A session that could not be DECIDED (policy `pending`: a stalled start-up or transient failure)
 * clears nothing: the sign-in shows over a kept session, and a late identity reloads the page into itself.
 * NOT owned: the per-page differences (page id, what "sign in again" looks like, where a sign-out lands, what
 * counts as unsaved) — passed in. The Calendar and the Pay Calculator do not use `guardNamedSession` (their
 * headers say why). Access is `auth-policy.js`'s; the Firestore rules are the boundary.
 */

import { auth, onAuthStateChanged } from './firebase-client.js';
import { nameToEmail } from './auth-identity.js';
import { getSession, clearSession, releasePushForEndingHold, AUTH_KEY } from './session.js';
import { requirePage } from './auth-policy.js';
import { getAuthSnapshot } from './auth-state.js';
import { watchIdentityLoss } from './claim-retry.js';
import { resetNavPanel } from './nav-panel.js';
import { huddleOpensAsFile } from './doc-dates.js';
import { confirmDialog, whenHistorySettled } from './overlay.js';
import { writesInFlight } from './slow-save.js';

/** Set once a sign-out or a leave has been answered, so `warnOnUnload` does not ask a second time and
 *  `keepDraftWhenHidden` keeps nothing of the work the member chose to leave. */
let _leaving = false;
/** Set when the page reloads with no leave answered: the IDENTITY changed under it
 *  (`reloadIfRestoredForSomeoneElse`), or an update reload the page has already asked about (`reloadKeepingDraft`).
 *  That reload must not be stoppable — "Stay" kept a page up for somebody who had signed out in another
 *  tab — but nobody answered a leave, so a draft is still kept (`_leaving` is not). */
let _identityReload = false;

/**
 * What every way off a page with unsaved work asks — the drawer, the About links and the header logos. A move
 * WITHIN the page asks `DISCARD_QUESTION` instead.
 *
 * IT SAYS THE WORK IS LOST, BECAUSE IT IS: an answered leave stands `keepDraftWhenHidden` aside, so nothing
 * is kept or offered back — while elsewhere members are taught that unsaved work comes back (the Restore
 * offer). `danger`, as the same discard through sign-out is. One cancel word, "Keep editing", everywhere.
 */
export const LEAVE_QUESTION = Object.freeze({
    title: 'Leave without saving?',
    message: 'Your unsaved changes on this page will be lost.',
    confirmLabel: 'Leave without saving',
    cancelLabel: 'Keep editing',
    danger: true,
});

/**
 * What a move WITHIN a page asks when it would throw unsaved work away — Admin's unsaved banner (another
 * week, This week, another member, the date field, a jump to a booking).
 *
 * NOT THE LEAVE QUESTION: the member leaves nothing — they stay, and only the changes go. So the question
 * names what is lost, the button says what it does, and the safe answer keeps the leave question's word,
 * "Keep editing", and its place.
 */
export const DISCARD_QUESTION = Object.freeze({
    title: 'Discard your unsaved changes?',
    message: 'They will be lost if you move on now.',
    confirmLabel: 'Discard changes',
    cancelLabel: 'Keep editing',
    danger: true,
});

/**
 * Warn before the tab closes or navigates while there is unsaved work.
 * @param {() => boolean} isDirty
 */
export function warnOnUnload(isDirty) {
    hearAnsweredLeave();
    window.addEventListener('beforeunload', (e) => {
        if (!_leaving && !_identityReload && isDirty()) { e.preventDefault(); e.returnValue = ''; }
    });
}

/** Where the app draws links that leave the page: the drawer, and every page's About panel
 *  (`#iconLightbox`, about-lightbox.js) — Admin's "Calendar" (once "View staff roster") and "Staff & Admin Guide" went
 *  straight past the question for as long as it asked about the drawer alone. */
const LEAVING_ZONES = ['.nav-panel', '#iconLightbox'];

/**
 * Does following this link take the member off the page? Not a fragment of it (Report a bug is
 * `href="#"` until About opens), not mail (it is `mailto:` after), and not a `_blank` link, which
 * leaves this page where it is.
 * @param {HTMLAnchorElement} link
 * @returns {boolean}
 */
function leavesPage(link) {
    const href = link.getAttribute('href') ?? '';
    // The drawer's Daily Huddle row, when the latest Huddle is a FILE: it opens in a new tab and this page stays
    // (nav-panel.js → `huddleOpensAsFile`), so there is no work to lose. Should the read find a Huddle read in the
    // app after all, the hand-over goes through the drawer's own hidden link, which IS asked about.
    if (link.classList.contains('nav-panel-link--huddle') && huddleOpensAsFile()) return false;
    return !!href && !href.startsWith('#') && !/^mailto:/i.test(href) && link.target !== '_blank';
}

/**
 * Does this click send the link somewhere else rather than this tab — a new tab (Ctrl, or Cmd on a Mac), a
 * new window (Shift), a download (Alt), or a button other than the main one? Then the page stays where it is,
 * so there is nothing to ask; and "Leave" could not honour it, because the re-click carries no modifier and
 * would navigate THIS tab. The same test as the drawer's own `plainClick`. A click with no `button` at all
 * (built in code) counts as the main button, so it is still asked about.
 * @param {MouseEvent} e
 * @returns {boolean}
 */
function opensElsewhere(e) {
    return (e.button ?? 0) !== 0 || !!(e.ctrlKey || e.metaKey || e.shiftKey || e.altKey);
}

/**
 * Ask before a DRAWER or ABOUT-PANEL LINK leaves the page with unsaved work: a phone never shows the
 * browser's own unload prompt. Capture phase on `document`, so it runs before the link's own listeners and
 * before the drawer navigates; on "Leave" it clicks the link again with itself stood aside, so whatever the
 * page hangs on that link still runs (Admin's Calendar pill writes the month being edited first).
 * @param {() => boolean} isDirty
 */
export function askBeforeLeavingByDrawer(isDirty) {
    let passing = false;
    document.addEventListener('click', (e) => {
        if (passing || !isDirty() || opensElsewhere(e)) return;
        const link = /** @type {HTMLAnchorElement|null} */ (/** @type {Element} */ (e.target)?.closest?.('a[href]'));
        if (!link || !LEAVING_ZONES.some(zone => link.closest(zone)) || !leavesPage(link)) return;
        e.preventDefault();
        e.stopPropagation();
        confirmDialog({ ...LEAVE_QUESTION })
            .then((ok) => {
                if (!ok) return;
                _leaving = true;   // answered: the unload warning must not ask a second time
                passing = true;
                try { link.click(); } finally { passing = false; }
            });
    }, true);
}

/**
 * Ask before ONE control leaves the page with unsaved work, as a drawer link does — the header logos on
 * Operations, Admin and the Link Designer, since a phone never shows the browser's own question. On "Leave" the unload
 * warning stands aside, as it does for the drawer, so leaving a page is one question wherever it starts.
 * @param {() => boolean} isDirty @param {() => void} go what leaving does
 * @returns {Promise<void>}
 */
export async function leaveAfterAsking(isDirty, go) {
    if (isDirty() && !(await confirmDialog({ ...LEAVE_QUESTION }))) return;
    leaveNow(go);
}

/**
 * Leave NOW, the question about the work answered: marked first, so the browser's "Leave site?" does not
 * ask a second time and `keepDraftWhenHidden` keeps nothing of the work the member chose to leave.
 * @param {() => void} go what leaving does
 */
function leaveNow(go) {
    _leaving = true;
    go();
}

/**
 * Reload for an UPDATE the page has just asked about and promised keeps the work (the Link Designer's "Update
 * available → Reload"): the browser's "Leave site?" stands aside, because a second question, in the browser's words
 * and saying the changes "may not be saved", contradicted the first. NOT a leave: nobody chose to throw the work away,
 * so the draft is still kept on the way out — `_identityReload`'s meaning, never `_leaving`'s, and never
 * `LEAVE_ANSWERED`, which would forget the very draft the question promised to keep.
 * @param {() => void} [reload]
 */
export function reloadKeepingDraft(reload = () => window.location.reload()) {
    _identityReload = true;
    reload();
}

/**
 * The event a question asked OUTSIDE this module sends once answered with a leave — a notification's "Open
 * it" or "Reload" (sw-register.js) — so the browser's "Leave site?" does not ask a second time and the next
 * load does not offer back the work the member chose to leave. An EVENT, not an import: sw-register.js is in
 * modules that must never reach the Firebase client (calendar-access-gate.test.mjs), and this module does.
 */
export const LEAVE_ANSWERED = 'myb-leave-answered';
/** Whether this page listens for `LEAVE_ANSWERED` yet — once, from whichever of the two needs it first. */
let _hearingAnsweredLeave = false;
function hearAnsweredLeave() {
    if (_hearingAnsweredLeave) return;
    _hearingAnsweredLeave = true;
    window.addEventListener(LEAVE_ANSWERED, () => { _leaving = true; });
}

/**
 * Keep a copy of unsaved work whenever the page is HIDDEN, for the exits nothing can ask about: iOS discards
 * a page it has put in the background, and a swipe back or away asks nothing. `visibilitychange` is the event
 * iOS sends before it can discard the page; `pagehide` the one a navigation sends. Hidden while dirty keeps
 * the work; hidden while clean forgets it — and so does a leave or sign-out the member has ANSWERED, because
 * "Leave" and "Sign out anyway" were both a discard. What a draft is and how it is offered: unsaved-draft.js.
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
 * Run `fn` when the page comes back into view after at least `afterMs` out of it. An installed app is not
 * reloaded when reopened — iOS keeps it resident for days — so a page that read its data once, or stamped
 * "today", goes on showing that. Time away is measured on the wall clock from the moment the page was hidden
 * (it keeps running while the phone sleeps). A return through the back/forward cache counts too.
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
 * The drawer's `beforeSignOut`: with unsaved work, or a save still on its way, ask first; without either,
 * carry on. Resolves `false` to cancel, in which case nothing has been released.
 *
 * A SAVE STILL SENDING is asked about too, as the service-worker reload waits for one (a range booking
 * commits in chunks): signed out between chunks, the queued remainder reaches the server with no account
 * behind it and is refused, with nothing on screen to say so.
 * @param {() => boolean} isDirty
 * @returns {() => Promise<boolean>}
 */
export function askBeforeSignOut(isDirty) {
    return async () => {
        // A TITLE ON EACH, AND THE CONSEQUENCE STATED (confirm review, Nov 2026): untitled, the dialog's
        // accessible name was its whole message, and "Sign out anyway?" did not say the work is lost.
        if (writesInFlight() > 0) {
            // Both facts when both are true — one question must not hide the other.
            const dirty = isDirty();
            const alsoDirty = dirty ? ' Your unsaved changes on this page will be lost too.' : '';
            return confirmDialog({
                title: 'Sign out now?',
                message: `A change is still saving — if you sign out now it may be lost.${alsoDirty}`,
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

/** Whether the back/forward-cache guard is already installed (a coordinator re-entered by an in-place
 *  sign-in calls it twice). */
let _restoreGuarded = false;
/** Who the page was built for (module state, so `rebaseRestoreGuard` can move it after an in-place
 *  sign-in), and who was signed in when it was last left. @type {string|null} */
let _builtFor = null;
/** @type {string|null} */
let _leftAs = null;

/**
 * Reload a bfcache-restored page shown for anybody but its member (nobody included). A restore passes only
 * when it matches BOTH who the page was BUILT for (another tab may have changed the session) and who was
 * signed in when it was LEFT (an in-place sign-in changes that without a load). The cost is one harmless
 * extra reload, avoided via `rebaseRestoreGuard`; the other direction shows one member's data to another.
 */
export function reloadIfRestoredForSomeoneElse() {
    if (_restoreGuarded) return;
    _restoreGuarded = true;
    _builtFor = getSession()?.name ?? null;
    _leftAs = _builtFor;
    window.addEventListener('pagehide', () => { _leftAs = getSession()?.name ?? null; });
    window.addEventListener('pageshow', (e) => {
        const now = getSession()?.name ?? null;
        if (e.persisted && (now !== _builtFor || now !== _leftAs)) { _identityReload = true; window.location.reload(); }
    });
    // ANOTHER TAB, WHILE THIS ONE IS OPEN. Signing out in one tab of a shared PC would otherwise leave the
    // next tab fully rendered, and a colleague signing in elsewhere would leave this tab showing the first
    // member while every save went out on the colleague's token. `watchIdentityLoss` cannot see either: it
    // acts only when NOBODY is signed in and the session still names this member, and a sign-out elsewhere
    // clears the session first. The browser fires `storage` in every OTHER tab of the origin with the value
    // before and after, so the two names compare directly — a renewal for the same member reloads nothing.
    window.addEventListener('storage', (e) => {
        if (e.key !== AUTH_KEY) return;
        if (sessionName(e.oldValue) !== (getSession()?.name ?? null)) { _identityReload = true; window.location.reload(); }
    });
}

/**
 * The page has just been rebuilt, in place, for whoever is signed in NOW: from here on it is THEIR page.
 * Without this the guard keeps comparing with the identity the page was LOADED for, and a restore for the
 * member who signed in costs a needless reload. It never lets a DIFFERENT member through: only the built-for
 * identity moves, to the current one, and the identity at `pagehide` is still recorded as the page is left.
 * Called before the guard is installed it changes nothing: installing reads the session afresh.
 */
export function rebaseRestoreGuard() {
    _builtFor = getSession()?.name ?? null;
}

/** sessionStorage (one tab's journey): when this page's start-up stalled and the identity then landed
 *  late, the last time it reloaded for that. Local to this module — one reader, one writer. */
const LATE_IDENTITY_RELOAD = 'myb_late_identity_reload';
/**
 * Whether a late-identity reload may run now: `'reload'` when none has in the last two minutes (and it is
 * stamped), `'too-soon'` inside them, and `'no-memory'` when this tab cannot remember one at all.
 * sessionStorage (one tab's journey), read directly in a try/catch — iOS private mode throws.
 *
 * WITHOUT THAT MEMORY, NO AUTOMATIC RELOAD (external review, 23 Nov 2026): "one per page load" is no limit,
 * because a reload IS a page load, and a start-up that stalls every time flashed the sign-in card away in a
 * loop. With nothing to count reloads by, the page asks instead (`guardNamedSession` → the card's Try again),
 * and a reload is the colleague's own tap — which no loop can make.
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

/** What the card says when the identity came back on a tab that cannot reload by itself (above). */
export const LATE_IDENTITY_NOTICE = 'You’re signed in again on this device.';
/** Two minutes: longer than any start-up stall plus the SDK's own 30s lookup timeout, so a second
 *  landing inside it can only be the same stall again. */
export const LATE_RELOAD_GAP_MS = 120_000;

/** The member a stored session value names, or null. @param {string|null|undefined} raw */
function sessionName(raw) {
    try { return (raw && JSON.parse(raw)?.name) || null; } catch { return null; }
}

/** What the shared sign-in says once this page has signed the member out on this device. */
export const SIGNED_OUT_NOTICE = 'You’ve been signed out on this device. Sign in again to carry on.';
/** What the card says when the page's identity got NO ANSWER (`pending`): a dropped signal is not a sign-out, and
 *  the session is kept (owner, 12 Dec 2026: on a train, a page "dropped out to the sign in screen"). It promises only
 *  what the page does — Try again, and one reload when the browser says it is back online (review, 12 Dec 2026). */
export const NO_CONNECTION_NOTICE = 'Can’t connect right now. You’re still signed in, so there’s no need to sign in again: press Try again when you have a signal.';
/** sessionStorage key: when the page last reloaded because the browser came back online. Its own allowance, apart
 *  from the late identity's, so one cannot use up the other. */
const ONLINE_RELOAD = 'myb_online_reload';

/**
 * Once the page's Firebase session settles: sign in again now if unconfirmed, and later if the account goes
 * mid-visit.
 * @param {{ page: string, pageLabel: string, member: string, established: Promise<any>|any,
 *           beforeSignIn?: () => void, about?: import('./login-overlay.js').LoginAbout|null }} opts
 *        The card is the shared in-place sign-in, reloading on success, on EVERY page (external review of
 *        v26.67: Admin and Overtime passed a card of their own, which never heard `back` — so a tab that
 *        could not reload by itself showed them no "signed in again" and no Try again). It is FOR `member`
 *        (their grade and name chosen, the password next) and, once this page has cleared the session, says
 *        so (`SIGNED_OUT_NOTICE`): a blank card asking for grade and name again read like a fault (review,
 *        Nov 2026). `about` is what it says the page is, for a page whose card at load carries one (Trains,
 *        Admin). `beforeSignIn` runs before each card is drawn — what the page must put away first (no page
 *        passes one today; Overtime, archived 4 Dec 2026, cleared the availability it was showing, so Ctrl+P
 *        could not print it from behind the card).
 * @returns {Promise<void>}
 */
export function guardNamedSession({ page, pageLabel, member, established, beforeSignIn = () => {}, about = null }) {
    // Loaded on demand: the Calendar and the Pay Calculator import this module for the sign-out
    // routines and never call this one, and the sign-in is 44 KB they would otherwise load at start.
    // Every page that DOES call it already has the module (it shows its own sign-in at load).
    /** @type {(signedOut: boolean, back?: boolean, noAnswer?: boolean) => void} */
    const showSignIn = (signedOut, back = false, noAnswer = false) => { import('./login-overlay.js')
        .then(({ initLoginOverlay, dismissLoginOverlay }) => {
            // BACK, ON A TAB THAT CANNOT RELOAD BY ITSELF (`lateReloadAllowed` → 'no-memory'): the card is
            // drawn again saying so, with Try again in place of "Back to calendar". Never under a sign-in in
            // flight, which reloads into the page itself when it lands. "In flight" is the card's busy Back
            // link, marked for exactly the round trip (login-overlay.js; the Calendar asks the same,
            // `signInInFlight`) — NOT a disabled button: the 30-second wrong-password lock disables it too.
            if (back) { if (document.querySelector('#loginOverlay .login-back--busy')) return; dismissLoginOverlay(); }
            beforeSignIn();
            initLoginOverlay({ pageLabel, about, presetName: member,
                notice: back ? LATE_IDENTITY_NOTICE : signedOut ? SIGNED_OUT_NOTICE : noAnswer ? NO_CONNECTION_NOTICE : '', onSuccess: () => window.location.reload(),
                alternative: back ? { label: 'Try again', hint: 'Opens the page again, now your sign-in is back.', onSelect: () => window.location.reload() }
                    : noAnswer ? { label: 'Try again', hint: 'Opens the page again once you have a signal.', onSelect: () => window.location.reload() } : null });
        })
        .catch((err) => { console.error('[page-session] sign-in could not load:', err); window.location.reload(); }); };
    // The sign-in waits for the reset's history step to land: it pushes an entry of its own. This device's
    // push record goes FIRST, as at every other end of a member's hold (audit A1) — never awaited. The
    // identity has usually gone already, so the release drops the browser subscription and the next send's
    // 410 deletes the record.
    const relogin = () => { releasePushForEndingHold(); clearSession(); resetNavPanel(); whenHistorySettled(() => showSignIn(true)); };
    // NOTHING IS KNOWN YET, SO NOTHING IS TAKEN AWAY: `pending` means no answer (stalled start-up or a
    // transient failure — `terminalAuthEvent`, session.js), not a refusal. Keep the session and drawer, show
    // the sign-in, and reload into a late identity rather than leave a page whose writes fail.
    // ONE automatic reload per two minutes: a connection that never answers makes the SDK emit the stored
    // user after ~30s on EVERY load, so an uncapped reload loops. A reload mid-sign-in keeps the forced
    // set-password step: the card writes its marker as the attempt starts (login-core.js
    // `holdPasswordMarker`).
    const holdForLateIdentity = () => {
        showSignIn(false, false, true);
        // THE SIGNAL COMING BACK OPENS THE PAGE: a reload re-runs the sign-in the dropped connection stopped. Once per two
        // minutes, on an allowance of its own (`ONLINE_RELOAD`) so it never uses up the late identity's; never over
        // anything typed — a sign-in in flight, or a password half entered, keeps the card. The password box is asked for
        // BY ITS ID, never by `type="password"`: Show makes it a text box, and a password typed in plain sight was thrown
        // away by the reload (an outside review, 12 Dec 2026).
        const onOnline = () => {
            window.removeEventListener('online', onOnline);
            const form = document.getElementById('loginOverlay');
            const typed = /** @type {HTMLInputElement|null} */ (form?.querySelector('#loginPassword'))?.value;
            if (form?.querySelector('.login-back--busy') || typed) return;
            if (lateReloadAllowed(Date.now(), ONLINE_RELOAD) === 'reload') window.location.reload();
        };
        window.addEventListener('online', onOnline);
        const email = nameToEmail(member);
        const stop = onAuthStateChanged(auth, (/** @type {import('firebase/auth').User|null} */ user) => {
            if (!user || user.isAnonymous || user.email !== email) return;
            stop();
            const may = lateReloadAllowed(Date.now());
            if (may === 'reload') window.location.reload();
            else if (may === 'no-memory') showSignIn(false, true);   // asks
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
