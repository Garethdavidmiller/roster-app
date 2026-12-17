// @ts-check
/**
 * calendar-lock-cards.js — the cards that can stand where the Calendar goes: the member SIGN-IN card (the
 * front door), the member's COME BACK card for a session that outlived its identity, the NO CONNECTION card for
 * a held session whose sign-in got no answer, and the front door's fallback when its form cannot load. The DECISION and the grant are `calendar-access.js`'s (injected); the
 * sign-in is `login-overlay.js`'s. The gate DECIDES, this DRAWS. The staff PIN and its cards are retired
 * (owner, 23 Nov 2026).
 *
 * THE THREE THINGS AN EDIT CAN SILENTLY BREAK:
 *   1. A CARD REPLACES, IT NEVER STACKS — guaranteed by the SLOT (`mountLockCard` unmounts first). "A panel
 *      is already up" is never a reason to leave the WRONG one.
 *   2. THE SIGN-IN CARD MUST NOT MOUNT OVER A GRANTED CALENDAR: after its dynamic import it re-reads
 *      `getAccessType()` and gives up if access arrived meanwhile.
 *   3. THE FRONT DOOR ALWAYS LEAVES A WAY FORWARD: if its form cannot load, a short card offers a reload
 *      (`showSignInUnavailable`) — never an empty slot.
 * Tested through `calendar-access.test.mjs` (via `initCalendarAccess`, the real entry point) and
 * `e2e/calendar-access.spec.js`.
 */

import { mountLockCard, unmountLockCard } from './calendar-lock-slot.js';
import { speakAfterMount } from './status-text.js';
import { lazyImport } from './sw-register.js';

/**
 * Wire the cards to their collaborators, ONCE at module scope in `calendar-access.js`. Injected because the
 * gate imports this module (a cycle otherwise; `import-graph.test.mjs`).
 * @param {object} deps
 * @param {() => string} deps.getAccessType  Asked LIVE, never captured — see rule 2 in the header.
 * @param {(hidden: boolean) => void} deps.setWorkspaceHidden  The gate's own workspace switch.
 * @param {() => void} [deps.onAwaitingInput]  Told when a card that asks somebody to type appears,
 *   so the speed figures leave the typing out (perf-reporter.js `markAwaitingInput`). Injected, so
 *   this module imports no telemetry.
 * @param {() => unknown} deps.finishSignIn  What a sign-in on either card does once it has succeeded:
 *   grant in place, or reload (calendar-access.js decides which). Injected for the same reason.
 */
export function initLockCards(deps) { _deps = deps; }

/** @type {any} */
let _deps = null;

/** The sign-in form's module once the member card has fetched it, so "Sign in →" can open the form
 *  inside the tap (`showMemberPanel`). Null until then, and after a failed fetch.
 *  @type {typeof import('./login-overlay.js')|null} */
let _signInForm = null;

/** Take whatever card is up off the page. The slot owns the element and the skeleton timer
 *  (calendar-lock-slot.js). */
export function hideLockPanel() {
    unmountLockCard();
}

/**
 * Is a sign-in form's OWN attempt in flight — the round trip after "Sign in" was pressed? The form
 * marks its Back link busy for exactly that window (login-overlay.js), and its success then calls
 * `finishSignIn`, which grants for itself: anything else that would grant meanwhile stands down.
 * @returns {boolean}
 */
export function signInInFlight() {
    const form = document.getElementById('loginOverlay');
    return !!form && !!form.querySelector('.login-back--busy');
}

/** How long `afterSignInSettles` waits at most. The attempt it waits on is itself bounded (an 8s
 *  sign-in, then `finishSignIn`), so this is only a backstop for a form that never clears. */
const SIGN_IN_SETTLE_LIMIT_MS = 60_000;

/**
 * Run `fn` once, after the form's own sign-in has settled — success or failure. For a grant that
 * stood down for that sign-in (`signInInFlight`): standing down FOR GOOD left a live identity locked
 * out when the sign-in then failed, with no further auth event to look again.
 * `fn` re-checks for itself; on a success the sign-in has already granted, and it does nothing.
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
 * Take the come-back card's FULL-SCREEN sign-in form down, for a grant (cal-data-9, 10 Nov 2026).
 * The form is appended to <body>, not the slot, so a grant that landed while it was open — a slow
 * identity restore, the silent sign-in — took the card away and left the form asking for a password
 * over a Calendar already granted and built. The front door's INLINE card is in the slot and goes
 * with it. A form whose OWN sign-in is in flight is left, unless that sign-in is the one granting
 * (`evenMidSignIn`, from `finishSignIn`): its success decides what follows, and a reload — the other
 * answer — takes the form with the page.
 * @param {{ evenMidSignIn?: boolean }} [opts]
 */
export function dismissSignInForm({ evenMidSignIn = false } = {}) {
    const form = document.getElementById('loginOverlay');
    if (!form || form.classList.contains('login-overlay--inline') || (!evenMidSignIn && signInInFlight())) return;
    _signInForm?.dismissLoginOverlay();
}

/**
 * The FRONT DOOR: the shared `login-overlay.js` card mounted INLINE in the lock slot — the same form, core,
 * lockout and reset request as the sub-pages, minus the modal behaviours (no scroll lock, focus trap or
 * Escape; the drawer must stay reachable). One sign-in mounted two ways, never a second card to drift.
 * On success, `finishSignIn` (calendar-access.js) grants in place or reloads — the one grant path.
 * `#loginCard` shares `.cal-lock-card`'s recipe (shared.css). It says once that the PIN has been retired, on
 * a device just stripped of a PIN session (login-overlay.js listens).
 * @param {string} [notice]  One line under the subtitle saying why the card is up, when the reason
 *   is not "you have not signed in" — an expired session, say.
 */
export async function showSignInPanel(notice = '') {
    // Hide the workspace NOW (the access-lost path arrives with a Calendar on screen) but take
    // nothing else down until the card can replace it: v23.19 emptied the slot BEFORE the fetch,
    // so a slow first visit saw a blank page. Whatever is up stays up meanwhile — the skeleton (or its
    // armed timer), or the member's stored roster.
    document.body.classList.add('calendar-locked');
    _deps.setWorkspaceHidden(true);
    /** @type {typeof import('./login-overlay.js')} */ let mod;
    // No module (a first visit on a connection that drops mid-boot) must still leave a DOOR — rule 3.
    try { mod = await lazyImport(() => import('./login-overlay.js')); }
    catch { if (_deps.getAccessType() === 'none') showSignInUnavailable(); return; }
    // Access may have arrived while the module loaded (the late-identity watcher, a silent
    // re-auth). A card mounted over a granted Calendar is the one outcome this must not have.
    if (_deps.getAccessType() !== 'none') return;
    const panel = mountLockCard({ labelledBy: 'loginSubtitle' });
    if (!panel) return;
    const { initLoginOverlay } = mod;
    initLoginOverlay({
        pageLabel: 'Calendar',
        onSuccess: () => { _deps.finishSignIn(); },
        host: panel,
        // The roster IS this page: "← Back to calendar" here would only reload the card it sits on.
        // The PIN's button held this slot until the PIN was retired, so nothing showed it before.
        showBackLink: false,
        notice,
    });
}

/** The fallback card's words, declared once so the unit suite reads them rather than a copy. */
export const SIGN_IN_UNAVAILABLE_LINE = 'The sign-in form could not load. Check your connection and try again.';

/**
 * The front door's FALLBACK: the sign-in form's module could not load (rule 3 in the header). Until
 * the staff PIN was retired this showed the PIN card, which needed nothing fetched. Now it says what
 * happened in one line and offers a reload — `Try again` — which fetches the form afresh (a failed
 * dynamic import can stay failed for the life of the page, so retrying the import in place may not).
 * A card in the same family and slot as the others, so it replaces whatever is up and never stacks.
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

/** The no-connection card's words, declared once so the tests read them rather than a copy. The TITLE names the state
 *  (it is the card's heading in both designs, and Satin's door-head title); the line under it only explains, so
 *  nothing is said twice. TWO STATES (calendar audit O3, 16 Dec 2026): "No connection" only when there is none to be
 *  had — the browser says it is offline, or the attempt failed on the network — and "Still connecting" while an
 *  attempt is merely slow, which a working connection also produces (`noAnswerKind`, calendar-access-core.js). */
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

/** How long the card waits between its own quiet tries, in order; the last repeats. A weak signal (a train, station
 *  Wi-Fi with nothing behind it) never fires `online`, so the card must try by itself or "opens by itself" is untrue
 *  (review, 12 Dec 2026). Spaced out, so a phone left on the card is not kept busy. */
export const NO_CONNECTION_RETRY_MS = /** @type {const} */ ([15_000, 30_000, 60_000]);

/**
 * The card for a held session whose silent sign-in got NO ANSWER (`heldLockReason`, calendar-access-core.js). A
 * dropped signal is not a sign-out, so it leads with no password (owner, 12 Dec 2026). It is the login family's card
 * (`.cal-lock-card`, shared-login.css): the state as its heading where the others carry the app's name, who it is for,
 * one line of explanation, the family's full-width navy act, and the family's quiet way out beneath it. In Satin its
 * head is the Calendar's door head (satin-common.js → `dressDoorHeads`): the gold 📅 tile, this title,
 * "Calendar · <name>".
 *
 * It TRIES AGAIN BY ITSELF: on its own spaced timer (`NO_CONNECTION_RETRY_MS`), when the browser comes back online,
 * and when the app is brought back on screen. Those tries are quiet; Try again is the member's own, and says what it
 * found. The gate grants on a success and swaps in the come-back card on a refusal (`retry`, injected: the gate
 * decides, this draws). "Sign in instead" is the member's own sign-in, never more than a tap away, so a card that has
 * the cause wrong is not a dead end. Every timer and listener goes with the card.
 *
 * THE MEMBER'S OWN STORED ROSTER STAYS, UNDER IT (calendar audit O1, 16 Dec 2026): no answer is not a refusal, and a
 * train with no signal is exactly where the labelled copy ("Checking for changes…", CALENDAR_DATA.md 17) helps. The slot
 * keeps it as the card's companion (`keepSnapshot`), so it goes with the card — on a grant, a refusal, or "Sign in
 * instead". The copy is DELETED only on a refusal, by the gate (`onRefused`).
 *
 * THE SPEED SAMPLE STOPS WHEN IT GOES UP (audit O4): nothing on it is typed, but a wait for signal is the train's time,
 * not the app's, so it is told to the speed figures as a card that waits on a person is (`onAwaitingInput`).
 * @param {string} name
 * @param {() => Promise<unknown>} retry  Settles once the attempt has; the card is then gone, or still wanted.
 * @param {() => void} signIn  The member's own sign-in card, in this card's place.
 * @param {() => 'offline'|'waiting'} [kind]  Which no answer this is, asked NOW (`noAnswerKind`): it picks the words.
 */
export function showNoConnectionPanel(name, retry, signIn, kind = () => 'offline') {
    document.body.classList.add('calendar-locked');
    _deps.setWorkspaceHidden(true);
    _deps.onAwaitingInput?.();   // the speed sample stops here (perf-reporter.js), as for a card that waits on typing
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
    // textContent, as the come-back card writes it: the name is this device's own, but never concatenated into markup.
    const title = /** @type {HTMLElement} */ (panel.querySelector('#calNoConnTitle'));
    /** The kind the words on screen say. A quiet try changes them only when the kind itself has changed. */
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
    /** Take everything the card set going with it. */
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
    // Busy by a flag, the words and `aria-busy`, never `disabled`: a disabled button drops the focus a keyboard user
    // pressed it with. Only the member's press shows it, or says what it found; a quiet try changes nothing on screen
    // but words whose kind has changed under it.
    let busy = false;
    /** Is the attempt in flight the member's own? A press while a QUIET try is out ADOPTS that try (audit B2,
     *  16 Dec 2026): it starts no second sign-in (the busy guard), but it shows "Trying…" now and reports what that
     *  try found — before, the press left no trace at all. */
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
 * The MEMBER's way back in when a live local session has outlived its Firebase identity (`decideAccess` needs
 * both; KNOWN_LIMITATIONS → "One interaction to expect on iOS"). The front door would make a known member
 * start again from their grade. The SILENT attempt (`trySilentReauth`) has already run before this card
 * exists, so it renders actionable at once. On a shared PC the preset grade and name can be changed, and the
 * drawer's Sign out is there.
 * @param {string} name
 * @param {string} [why]  The explanation line. Defaults to the evicted-identity case; `handleAccessLost`
 *   passes the expired-session one.
 */
export function showMemberPanel(name, why = 'This device needs to sign you in again before it can show your roster. Enter your password to see it.') {
    // REPLACE, never early-return. The cards are alternatives for the same slot, and "a panel is
    // already up" is not a reason to leave the WRONG one there — the sign-in → member direction is
    // exactly what a re-lock followed by a fresh decision produces.
    hideLockPanel();
    document.body.classList.add('calendar-locked');
    _deps.setWorkspaceHidden(true);
    _deps.onAwaitingInput?.();   // the page now waits for the member to sign in again (perf-reporter.js)

    // The login family's card (`.cal-lock-card`, shared.css), and its primary button's id.
    const panel = mountLockCard({ labelledBy: 'calLockWho', html: `
        <div class="cal-lock-card">
            <img src="./icon-v2-192.png" alt="" loading="eager">
            <div class="login-app-name">Marylebone Roster</div>
            <div class="login-subtitle" id="calLockWho">Calendar</div>
            <p class="login-hint" id="calLockWhy" role="status" aria-live="polite"></p>
            <button id="calLockSubmit" type="button">Sign in →</button>
        </div>` });
    if (!panel) return;

    // NOTE: the explanation keeps its `role="status"` live region even though the card now renders
    // in its final state (v21.62 — the waiting the two-state version represented happens behind the
    // skeleton before this card exists). A .login-error box was tried here once and looked exactly
    // like a disabled text field sitting above the button — on a card whose whole job is "sign in",
    // a faux input is the one thing it must not appear to have.
    const who    = /** @type {HTMLElement} */ (panel.querySelector('#calLockWho'));
    const submit = /** @type {HTMLButtonElement} */ (panel.querySelector('#calLockSubmit'));

    // textContent, not interpolation. The name comes from this device's own storage rather than any
    // remote source, so this is not a live injection route — but a panel built by string
    // concatenation on the app's front door is not the place to rely on where a value came from.
    who.textContent = `Calendar · ${name}`;
    const whyEl = /** @type {HTMLElement|null} */ (panel.querySelector('#calLockWhy'));
    // The reason is a live region mounted in this task, so it is written once the card has been drawn
    // (`speakAfterMount`): written here and now, it was never spoken.
    speakAfterMount(whyEl, () => { if (whyEl) whyEl.textContent = why; });

    // ── THE FORM IS FETCHED NOW, SO THE TAP CAN OPEN IT AT ONCE ─────────
    //
    // The form lands focus on the password box, and iOS raises its keyboard only for a focus made
    // synchronously inside the tap. Behind an `await` of the module it was outside it: the member
    // tapped "Sign in →", got a focused box, and had to tap the box again for a keyboard. So the
    // module is fetched while they read this card, and a tap that finds it here opens the form inside
    // the tap. A plain `import()` for the warm-up, not `lazyImport`: a failure here is nobody's tap,
    // so it must not reload the page — the tap's own load below still does, exactly as before.
    if (!_signInForm) import('./login-overlay.js').then(m => { _signInForm = m; },
        (e) => console.warn('[calendar-lock-cards] The sign-in form did not prefetch; the tap loads it:', e));

    submit.addEventListener('click', async () => {
        // The card's heading already names them; the form should not ask again. The
        // overlay pre-selects grade and name and lands on the password field. `presetName` is a
        // convenience the overlay is free to ignore — it never widens who may sign in.
        //
        // ── ITS WAY BACK IS THIS CARD, IN PLACE ──────────────────────────────────────
        // The modal form's way back is "← Back to calendar", a link to `./`, and its Escape follows the
        // link — on the Calendar, the page it is already on: both reloaded into this same card. So the
        // form is given an `alternative` (login-overlay.js replaces the link with a button that runs
        // it, and refuses it mid-sign-in), and Escape is caught on the way DOWN to the form's own
        // handler and sent to the same place — never while the form's own sign-in is out, as the
        // form refuses its own Escape then. The form goes; this card, which never left, takes focus.
        const back = (/** @type {typeof import('./login-overlay.js')} */ m) => {
            m.dismissLoginOverlay();
            if (submit.isConnected) { try { submit.focus(); } catch { /* noop */ } }
        };
        const open = (/** @type {typeof import('./login-overlay.js')} */ m) => {
            if (document.getElementById('loginOverlay')) return;   // already up — the form never mounts twice
            m.initLoginOverlay({ pageLabel: 'Calendar', onSuccess: () => { _deps.finishSignIn(); }, presetName: name,
                alternative: { label: '← Back', onSelect: () => back(m) } });
            // Capture, on the form itself: it runs before the form's own Escape (a bubbling listener on
            // the same element), and `stopImmediatePropagation` keeps that one from following its link.
            document.getElementById('loginOverlay')?.addEventListener('keydown', (/** @type {KeyboardEvent} */ e) => {
                if (e.key !== 'Escape') return;
                e.stopImmediatePropagation();
                if (!signInInFlight()) back(m);
            }, true);
        };
        if (_signInForm) { open(_signInForm); return; }   // inside the tap — see the block above
        /** @type {typeof import('./login-overlay.js')} */ let mod;
        // A failed load must not leave a dead button: say so and keep the button live. After a
        // release has claimed the page, `lazyImport` reloads onto it instead.
        try { mod = await lazyImport(() => import('./login-overlay.js')); }
        catch {
            if (whyEl) whyEl.textContent = SIGN_IN_UNAVAILABLE_LINE;
            return;
        }
        _signInForm = mod;   // so a grant can take the form down (`dismissSignInForm`)
        open(mod);
    });
}
