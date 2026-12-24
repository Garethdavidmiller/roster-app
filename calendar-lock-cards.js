// @ts-check
/**
 * calendar-lock-cards.js — the cards that can stand where the Calendar goes: the member SIGN-IN card (the front door),
 * the COME BACK card for a session that outlived its identity, the NO CONNECTION card for a held session whose sign-in
 * got no answer, and the front door's fallback when its form cannot load. `calendar-access.js` DECIDES and grants
 * (injected), `login-overlay.js` signs in, this DRAWS. The staff PIN and its cards are retired (owner decision).
 *
 * THE THREE THINGS AN EDIT CAN SILENTLY BREAK:
 *   1. A CARD REPLACES, IT NEVER STACKS (`mountLockCard` unmounts first). "A panel is already up" is never a reason to
 *      leave the WRONG one.
 *   2. THE SIGN-IN CARD MUST NOT MOUNT OVER A GRANTED CALENDAR: after its dynamic import it re-reads `getAccessType()`
 *      and gives up if access arrived meanwhile.
 *   3. THE FRONT DOOR ALWAYS LEAVES A WAY FORWARD: if its form cannot load, a short card offers a reload
 *      (`showSignInUnavailable`), never an empty slot.
 * Tests: `calendar-access.test.mjs` (via `initCalendarAccess`), `e2e/calendar-access.spec.js`.
 */

import { mountLockCard, unmountLockCard } from './calendar-lock-slot.js';
import { speakAfterMount } from './status-text.js';
import { lazyImport } from './sw-register.js';

/**
 * Wire the cards to their collaborators, ONCE at module scope in `calendar-access.js`. Injected because the gate
 * imports this module (`import-graph.test.mjs` refuses the cycle).
 * @param {object} deps
 * @param {() => string} deps.getAccessType  Asked LIVE, never captured — see rule 2 in the header.
 * @param {(hidden: boolean) => void} deps.setWorkspaceHidden  The gate's own workspace switch.
 * @param {() => void} [deps.onAwaitingInput]  Told when a card that waits on a person appears, so the speed figures
 *   leave that time out (perf-reporter.js `markAwaitingInput`).
 * @param {() => unknown} deps.finishSignIn  A sign-in on either card succeeded: grant in place, or reload.
 */
export function initLockCards(deps) { _deps = deps; }

/** @type {any} */
let _deps = null;

/** The sign-in form's module once prefetched, so "Sign in →" can open the form inside the tap (`showMemberPanel`).
 *  @type {typeof import('./login-overlay.js')|null} */
let _signInForm = null;

/** Take whatever card is up off the page. */
export function hideLockPanel() {
    unmountLockCard();
}

/**
 * Is a sign-in form's OWN attempt in flight? The form marks its Back link busy for exactly that window
 * (login-overlay.js), and its success grants for itself (`finishSignIn`), so anything else that would grant meanwhile
 * stands down.
 * @returns {boolean}
 */
export function signInInFlight() {
    const form = document.getElementById('loginOverlay');
    return !!form && !!form.querySelector('.login-back--busy');
}

/** A backstop for a form that never clears: the attempt waited on is itself bounded (`SIGN_IN_GIVE_UP_MS`). */
const SIGN_IN_SETTLE_LIMIT_MS = 60_000;

/**
 * Run `fn` once, after the form's own sign-in has settled either way. For a grant that stood down for it: standing down
 * FOR GOOD would leave a live identity locked out when the sign-in fails, with no further auth event to look again.
 * `fn` re-checks for itself: on a success the sign-in has already granted.
 * @param {() => void} fn
 */
export function afterSignInSettles(fn) {
    const started = Date.now();
    const look = () => {
        if (signInInFlight() && Date.now() - started < SIGN_IN_SETTLE_LIMIT_MS) { setTimeout(look, 200); return; }
        fn();
    };
    setTimeout(look, 200);
}

/**
 * Take the come-back card's FULL-SCREEN sign-in form down, for a grant. It is appended to <body>, not the slot, so a
 * grant that lands while it is open would leave it asking for a password over an open Calendar. The front door's INLINE
 * card goes with the slot. A form whose OWN sign-in is in flight is left, unless that sign-in is the one granting
 * (`evenMidSignIn`, from `finishSignIn`): its success decides what follows.
 * @param {{ evenMidSignIn?: boolean }} [opts]
 */
export function dismissSignInForm({ evenMidSignIn = false } = {}) {
    const form = document.getElementById('loginOverlay');
    if (!form || form.classList.contains('login-overlay--inline') || (!evenMidSignIn && signInInFlight())) return;
    _signInForm?.dismissLoginOverlay();
}

/**
 * The FRONT DOOR: the shared `login-overlay.js` card mounted INLINE in the lock slot, minus the modal behaviours (no
 * scroll lock, focus trap or Escape: the drawer must stay reachable). One sign-in mounted two ways, never a second
 * card.
 * @param {string} [notice]  One line saying why the card is up, when it is not "you have not signed in".
 */
export async function showSignInPanel(notice = '') {
    // Hide the workspace NOW, but take nothing else down until the card can replace it: emptying the slot BEFORE the
    // fetch would show a slow first visit a blank page.
    document.body.classList.add('calendar-locked');
    _deps.setWorkspaceHidden(true);
    /** @type {typeof import('./login-overlay.js')} */ let mod;
    // No module (a connection that drops mid-boot) must still leave a DOOR — rule 3.
    try { mod = await lazyImport(() => import('./login-overlay.js')); }
    catch { if (_deps.getAccessType() === 'none') showSignInUnavailable(); return; }
    // Access may have arrived while the module loaded — rule 2.
    if (_deps.getAccessType() !== 'none') return;
    const panel = mountLockCard({ labelledBy: 'loginSubtitle' });
    if (!panel) return;
    const { initLoginOverlay } = mod;
    initLoginOverlay({
        pageLabel: 'Calendar',
        onSuccess: () => { _deps.finishSignIn(); },
        host: panel,
        // The roster IS this page: "← Back to calendar" would only reload the card it sits on.
        showBackLink: false,
        notice,
    });
}

/** The fallback card's words, declared once so the tests read them. */
export const SIGN_IN_UNAVAILABLE_LINE = 'The sign-in form could not load. Check your connection and try again.';

/**
 * The front door's FALLBACK: the sign-in form's module could not load (rule 3). It offers a reload, because a failed
 * dynamic import can stay failed for the life of the page.
 */
function showSignInUnavailable() {
    document.body.classList.add('calendar-locked');
    _deps.setWorkspaceHidden(true);
    const panel = mountLockCard({ id: 'calendarSignInUnavailable', labelledBy: 'calLockUnavailableTitle', html: `
        <div class="cal-lock-card">
            <img src="./icon-v2-192.png" alt="" loading="eager">
            <div class="login-app-name">Marylebone Roster</div>
            <div class="login-subtitle" id="calLockUnavailableTitle">Calendar · Sign in</div>
            <p class="login-hint" id="calLockUnavailableWhy" role="status"></p>
            <button id="calLockSubmit" type="button">Try again</button>
        </div>` });
    if (!panel) return;
    const why = /** @type {HTMLElement|null} */ (panel.querySelector('#calLockUnavailableWhy'));
    // A live region mounted in this task: its words wait for it to be drawn, or nobody hears them.
    speakAfterMount(why, () => { if (why) why.textContent = SIGN_IN_UNAVAILABLE_LINE; });
    panel.querySelector('#calLockSubmit')?.addEventListener('click', () => { window.location.reload(); });
}

/** The no-connection card's words, declared once so the tests read them. The TITLE names the state and the line only
 *  explains. "No connection" is said only when there is none (offline, or the attempt failed on the network); "Still
 *  connecting" while an attempt is merely slow (`noAnswerKind`, calendar-access-core.js). */
export const NO_CONNECTION_TITLE = 'No connection';
export const NO_CONNECTION_LINE = 'You’re still signed in, and your roster will open by itself when the connection is back.';
/** …and after a Try again that still found none, so the press is seen to have done something. */
export const STILL_NO_CONNECTION_TITLE = 'Still no connection';
export const STILL_NO_CONNECTION_LINE = 'You don’t need to sign in again. Your roster will open by itself when the connection is back.';
/** The slow case: an attempt still out, the connection neither working nor known to be down. */
export const STILL_CONNECTING_TITLE = 'Still connecting';
export const STILL_CONNECTING_LINE = 'You’re still signed in. The connection is slow to answer, and your roster will open by itself when it does.';
/** …and after a Try again that is still waiting. */
export const STILL_CONNECTING_AGAIN_LINE = 'You don’t need to sign in again. Your roster will open by itself when the connection answers.';

/** The words for a kind of no answer, before and after the member's own Try again.
 *  @param {'offline'|'waiting'} kind @param {boolean} pressed @returns {{ title: string, line: string }} */
export function noConnectionWords(kind, pressed) {
    if (kind === 'waiting') return { title: STILL_CONNECTING_TITLE, line: pressed ? STILL_CONNECTING_AGAIN_LINE : STILL_CONNECTING_LINE };
    return pressed ? { title: STILL_NO_CONNECTION_TITLE, line: STILL_NO_CONNECTION_LINE } : { title: NO_CONNECTION_TITLE, line: NO_CONNECTION_LINE };
}

/** How long the card waits between its own quiet tries; the last repeats. A weak signal never fires `online`, so the
 *  card must try by itself or "opens by itself" is untrue. Spaced out, so a phone left on it is not kept busy. */
export const NO_CONNECTION_RETRY_MS = /** @type {const} */ ([15_000, 30_000, 60_000]);

/**
 * The card for a held session whose silent sign-in got NO ANSWER (`heldLockReason`, calendar-access-core.js). A dropped
 * signal is not a sign-out, so it leads with no password (owner decision). It is the login family's card
 * (`.cal-lock-card`, shared-login.css), with the state as its heading; its head is dressed by page-shell.js →
 * `dressDoorHeads`.
 *
 * It TRIES AGAIN BY ITSELF: on its spaced timer, when the browser comes back online, and when the app is brought back
 * on screen. Those tries are quiet; Try again is the member's own, and says what it found. "Sign in instead" is never
 * more than a tap away, so a card that has the cause wrong is not a dead end. Every timer and listener goes with the
 * card.
 *
 * THE MEMBER'S OWN STORED ROSTER STAYS, UNDER IT (`keepSnapshot`): no answer is not a refusal, and a train with no
 * signal is exactly where the labelled copy helps (CALENDAR_DATA.md 17). It is DELETED only on a refusal, by the gate
 * (`onRefused`).
 *
 * THE SPEED SAMPLE STOPS WHEN IT GOES UP: a wait for signal is the train's time, not the app's.
 * @param {string} name
 * @param {() => Promise<unknown>} retry  Settles once the attempt has; the card is then gone, or still wanted.
 * @param {() => void} signIn  The member's own sign-in card, in this card's place.
 * @param {() => 'offline'|'waiting'} [kind]  Which no answer this is, asked NOW: it picks the words.
 */
export function showNoConnectionPanel(name, retry, signIn, kind = () => 'offline') {
    document.body.classList.add('calendar-locked');
    _deps.setWorkspaceHidden(true);
    _deps.onAwaitingInput?.();
    const panel = mountLockCard({ id: 'calendarNoConnection', keepSnapshot: true, onUnmount: () => stop(), labelledBy: 'calNoConnTitle calNoConnWho', html: `
        <div class="cal-lock-card cal-noconn-card">
            <img src="./icon-v2-192.png" alt="" loading="eager">
            <h2 class="login-app-name" id="calNoConnTitle"></h2>
            <div class="login-subtitle" id="calNoConnWho">Calendar</div>
            <p class="login-hint" id="calNoConnWhy" role="status" aria-live="polite"></p>
            <button id="calNoConnRetry" type="button">Try again</button>
            <button id="calNoConnSignIn" class="login-back" type="button">Sign in instead</button>
        </div>` });
    if (!panel) return;
    // textContent: the name is never concatenated into markup.
    const title = /** @type {HTMLElement} */ (panel.querySelector('#calNoConnTitle'));
    /** The kind the words on screen say. */
    let shownKind = kind();
    const first = noConnectionWords(shownKind, false);
    title.textContent = first.title;
    const who = /** @type {HTMLElement} */ (panel.querySelector('#calNoConnWho'));
    who.textContent = `Calendar · ${name}`;
    const why = /** @type {HTMLElement|null} */ (panel.querySelector('#calNoConnWhy'));
    speakAfterMount(why, () => { if (why) why.textContent = first.line; });
    const button = /** @type {HTMLButtonElement} */ (panel.querySelector('#calNoConnRetry'));

    /** @type {ReturnType<typeof setTimeout>|null} */ let timer = null;
    let tries = 0;
    const onOnline = () => attempt(false);
    const onShown = () => { if (document.visibilityState === 'visible') attempt(false); };
    const stop = () => {
        if (timer) clearTimeout(timer);
        timer = null;
        window.removeEventListener('online', onOnline);
        document.removeEventListener('visibilitychange', onShown);
    };
    /** Has the card gone (granted, or swapped for another)? Then stop. */
    const goneNow = () => { if (panel.isConnected) return false; stop(); return true; };
    const schedule = () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => { timer = null; if (!goneNow()) attempt(false); },
            NO_CONNECTION_RETRY_MS[Math.min(tries, NO_CONNECTION_RETRY_MS.length - 1)]);
    };
    // Busy by a flag, the words and `aria-busy`, never `disabled`: a disabled button drops a keyboard user's focus.
    // Only the member's press shows it, or says what it found; a quiet try changes only words whose kind has changed.
    let busy = false;
    /** Is the attempt in flight the member's own? A press while a QUIET try is out ADOPTS that try: no second sign-in,
     *  but "Trying…" now and a report of what it found, so the press always leaves a trace. */
    let pressedInFlight = false;
    const showPressed = () => { button.textContent = 'Trying…'; button.setAttribute('aria-busy', 'true'); };
    /** @param {boolean} pressed */
    function attempt(pressed) {
        if (goneNow()) return;
        if (busy) { if (pressed && !pressedInFlight) { pressedInFlight = true; showPressed(); } return; }
        busy = true;
        pressedInFlight = pressed;
        tries++;
        if (timer) { clearTimeout(timer); timer = null; }
        if (pressed) showPressed();
        Promise.resolve().then(retry).catch(() => {}).finally(() => {
            busy = false;
            const reported = pressedInFlight;
            pressedInFlight = false;
            if (goneNow()) return;   // granted, or swapped for the come-back card
            const nowKind = kind();
            if (reported) {
                button.textContent = 'Try again';
                button.removeAttribute('aria-busy');
            }
            if (reported || nowKind !== shownKind) {
                const words = noConnectionWords(nowKind, reported);
                title.textContent = words.title;
                if (why) why.textContent = words.line;
                shownKind = nowKind;
            }
            schedule();
        });
    }
    button.addEventListener('click', () => attempt(true));
    panel.querySelector('#calNoConnSignIn')?.addEventListener('click', () => { stop(); signIn(); });
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onShown);
    schedule();
}

/**
 * The MEMBER's way back in when a live local session has outlived its Firebase identity (KNOWN_LIMITATIONS → "One
 * interaction to expect on iOS"). The front door would make a known member start again from their grade. The silent
 * attempt has already run, so it renders actionable at once.
 * @param {string} name
 * @param {string} [why]  The explanation line; defaults to the evicted-identity case.
 */
export function showMemberPanel(name, why = 'This device needs to sign you in again before it can show your roster. You’ll only need your password.') {
    // REPLACE, never early-return (rule 1).
    hideLockPanel();
    document.body.classList.add('calendar-locked');
    _deps.setWorkspaceHidden(true);
    _deps.onAwaitingInput?.();   // the page now waits for the member

    const panel = mountLockCard({ labelledBy: 'calLockWho', html: `
        <div class="cal-lock-card">
            <img src="./icon-v2-192.png" alt="" loading="eager">
            <div class="login-app-name">Marylebone Roster</div>
            <div class="login-subtitle" id="calLockWho">Calendar</div>
            <p class="login-hint" id="calLockWhy" role="status" aria-live="polite"></p>
            <button id="calLockSubmit" type="button">Sign in →</button>
        </div>` });
    if (!panel) return;

    // The explanation is a plain line, not a .login-error box, which looks exactly like a disabled text field above the
    // button.
    const who    = /** @type {HTMLElement} */ (panel.querySelector('#calLockWho'));
    const submit = /** @type {HTMLButtonElement} */ (panel.querySelector('#calLockSubmit'));

    // textContent, not interpolation: the front door must not rely on where a value came from.
    who.textContent = `Calendar · ${name}`;
    const whyEl = /** @type {HTMLElement|null} */ (panel.querySelector('#calLockWhy'));
    // A live region mounted in this task is spoken only once the card has been drawn (`speakAfterMount`).
    speakAfterMount(whyEl, () => { if (whyEl) whyEl.textContent = why; });

    // THE FORM IS FETCHED NOW, SO THE TAP CAN OPEN IT AT ONCE: iOS raises its keyboard only for a focus made
    // synchronously inside the tap, and behind an `await` of the module it is outside it. A plain `import()`, not
    // `lazyImport`: a failed warm-up is nobody's tap, so it must not reload the page.
    if (!_signInForm) import('./login-overlay.js').then(m => { _signInForm = m; },
        (e) => console.warn('[calendar-lock-cards] The sign-in form did not prefetch; the tap loads it:', e));

    submit.addEventListener('click', async () => {
        // The form pre-selects this member's grade and name; `presetName` never widens who may sign in.
        // ITS WAY BACK IS THIS CARD, IN PLACE. The modal form's link and Escape both go to `./`, the page it is already
        // on, and would reload into this same card. So the form is given an `alternative`, and Escape is caught before
        // the form's own handler and sent to the same place, never while its sign-in is out.
        const back = (/** @type {typeof import('./login-overlay.js')} */ m) => {
            m.dismissLoginOverlay();
            if (submit.isConnected) { try { submit.focus(); } catch { /* noop */ } }
        };
        const open = (/** @type {typeof import('./login-overlay.js')} */ m) => {
            if (document.getElementById('loginOverlay')) return;   // already up — the form never mounts twice
            m.initLoginOverlay({ pageLabel: 'Calendar', onSuccess: () => { _deps.finishSignIn(); }, presetName: name,
                alternative: { label: '← Back', onSelect: () => back(m) } });
            // Capture: it runs before the form's own Escape, and `stopImmediatePropagation` keeps that from following
            // its link.
            document.getElementById('loginOverlay')?.addEventListener('keydown', (/** @type {KeyboardEvent} */ e) => {
                if (e.key !== 'Escape') return;
                e.stopImmediatePropagation();
                if (!signInInFlight()) back(m);
            }, true);
        };
        if (_signInForm) { open(_signInForm); return; }   // inside the tap
        /** @type {typeof import('./login-overlay.js')} */ let mod;
        // A failed load must not leave a dead button. After a release has claimed the page, `lazyImport` reloads onto
        // it.
        try { mod = await lazyImport(() => import('./login-overlay.js')); }
        catch {
            if (whyEl) whyEl.textContent = SIGN_IN_UNAVAILABLE_LINE;
            return;
        }
        _signInForm = mod;   // so a grant can take the form down (`dismissSignInForm`)
        open(mod);
    });
}
