// @ts-check
/**
 * login-overlay.js — the single shared in-place sign-in overlay for every protected page (grep for the
 * import), and the Calendar's front door, where it is mounted inline.
 *
 * WHY THIS EXISTS: one identical, in-place login for every page — no page carries its own copy, and no page
 * redirects elsewhere to authenticate. It injects its own markup (like nav-panel.js), so a consuming page
 * needs NO login HTML.
 *
 * Owns: the overlay UI, grade/name dropdowns, passing the TYPED password to Firebase (the authority — no
 * local surname pre-check: AUTH_AND_SESSIONS.md → "The gated dual-attempt"), the client-side wrong-password
 * lockout, and the Firebase named-session establishment (B1: ensureNamedSession + the failure messaging).
 * Does NOT own: what happens AFTER a confirmed sign-in — the caller passes onSuccess (typically a page's
 * in-place init, with a reload only as the fallback).
 *
 * ── TWO WAYS TO MOUNT IT ────────────────────────────────────────────────────────────────────────
 *
 * By default a fixed full-screen OVERLAY: a modal dialog over a page the member is not yet allowed to use,
 * with a scroll lock, a focus trap, Escape back to the calendar and a "← Back to calendar" link — right on the
 * sub-pages, where there IS a calendar to go back to.
 *
 * Passing `host` mounts the SAME card INLINE inside the element given — the Calendar's front door
 * (calendar-access.js → `showSignInPanel`). There every modal behaviour is wrong: nothing is behind the card
 * to lock or trap, the drawer and guides must stay reachable, "back to calendar" is this page, and Escape
 * would reload it under a form being typed into. So in host mode none are installed, the wrapper is not a
 * dialog, and the back link is replaced by the caller's `alternative` (the come-back card's "← Back"). The
 * FORM and everything behind it (the sign-in core, the lockout, the reset request, the status line) is
 * identical in both modes on purpose: one sign-in, mounted two ways, rather than a second card that drifts.
 */

import { CONFIG, getMembersForGrade } from './roster-data.js';
import { saveSession, clearSession, getSession, ensureNamedSession, isTransientAuthError, getFirebaseAuthError, primeAuth, releasePushForEndingHold, signedInAs, AUTH_RESTORE_TIMEOUT_MS } from './session.js';
import { isCredentialRejection } from './auth-identity.js';
// The card's DOM-free rules — the sign-in core, which links its explanation may carry, and what a failed
// reset request says — are login-core.js's, re-exported so every caller and test keeps importing them here.
import { runNamedSignIn, isAboutLinkAllowed, resetRequestFailureLine, signInAboutFor, holdPasswordMarker, releasePasswordMarker } from './login-core.js';
export { runNamedSignIn, isAboutLinkAllowed, resetRequestFailureLine };
import { lsGet, lsSet } from './ls.js';
import { PW_FORCE_PENDING_PREFIX } from './storage-keys.js';
import { lockBodyScroll, unlockBodyScroll, trapFocus, createLightbox } from './overlay.js';
import { enhanceSelect } from './select-sheet.js';
import { markLoginStart, clearLoginStart, markAwaitingInput, whenPageDrawn } from './perf-reporter.js';

import { setStatus, speakAfterMount } from './status-text.js';
import { mirrorCardLine } from './mirror-move.js';
// Full grade order — Management last. The login lists every grade; per-page ACCESS control
// (admin-only Operations, designer-only Link Designer) is enforced by the caller after sign-in, not here.
/** What the card says once a sign-in has been out for 8 seconds (owner's wording, 24 Nov 2026): slow, not
 *  failed — the attempt runs on to its answer or to `SIGN_IN_GIVE_UP_MS` (login-core.js). */
const SIGN_IN_SLOW_LINE = 'Sign-in is taking longer than usual…';
const GRADE_ORDER = CONFIG.GRADE_ORDER;   // single source (roster-data CONFIG) — shared with admin-app's selector
const GRADE_KEY   = 'myb_login_grade';
/**
 * Canonical label for the reset-request control — restored after every send, success or failure. MARKUP, not
 * text: the question and the request are each one `.login-reset-clause` span, so the only place the line can
 * break is BETWEEN them (`text-wrap: balance` alone split it in the wrong place). The accessible name and
 * `textContent` are unchanged. A constant with no interpolation, so writing it as HTML carries nothing from
 * outside.
 */
const RESET_BTN_LABEL = '<span class="login-reset-clause">Can’t get in?</span> '
    + '<span class="login-reset-clause">Ask the admin to reset your password</span>';

/**
 * The sign-in core's dependencies for one attempt, bound to the member and the password they typed — what the
 * card's submit passes to `runNamedSignIn`. Exported so the unit suite drives this exact wiring through the
 * real session.js (login-overlay.test.mjs).
 * @param {string} name     the member picked in the card
 * @param {string} typedPw  the password as typed — never normalised (AUTH_AND_SESSIONS.md → "The gated dual-attempt")
 */
export function signInDeps(name, typedPw) {
    return {
        ensureNamedSession: () => ensureNamedSession(name, { password: typedPw }),
        saveSession:        () => saveSession(name),
        clearSession,
        getAuthError:       getFirebaseAuthError,
        isTransient:        isTransientAuthError,
        isCredential:       isCredentialRejection,
        keepsLocalSession:  () => getSession()?.name === name,
        // A session this failure clears is ANOTHER member's: their targeted notices stop here too.
        releaseEndedHold:   () => { if (getSession()) releasePushForEndingHold(); },
    };
}

/**
 * Tear down the in-place login overlay (AUTH_AND_SESSIONS.md → "In-place sign-in"). A coordinator whose
 * `onSuccess` initialises the page in place calls this to reveal the now-rendered page. Safe to call with no
 * overlay present, so coordinators can call it unconditionally on their authorised path. Unlocks body scroll
 * only when a MODAL card existed — the one that locked it: an inline card (the Calendar's front door) never
 * did, and releasing for it would release somebody else's lock (a drawer's or lightbox's still open).
 * @returns {void}
 */
export function dismissLoginOverlay() {
    const el = document.getElementById('loginOverlay');
    if (!el) return;
    const lockedScroll = !el.classList.contains('login-overlay--inline');
    el.remove();
    if (lockedScroll) unlockBodyScroll();
}

/**
 * Build the overlay markup. `pageLabel` sets the subtitle ("Admin" → "Admin · Sign in"). `alternative`
 * replaces the back link with a button the caller wires; `about` reserves the page's own explanation under
 * the subtitle and a footnote at the foot — both filled with textContent by `fillAbout`, never interpolated.
 * EVERY card carries the notice line (WHY the card is up, when not obvious — "access has expired"), empty
 * unless there is one; an empty one takes no room (shared.css).
 *  @param {string} pageLabel
 *  @param {{ label: string, hint?: string }|null} alternative
 *  @param {LoginAbout|null} about
 *  @param {boolean} [showBackLink]  false on the page the link would lead to (the Calendar's own front
 *    door), where "Back to calendar" only reloads the card it is on. The link is still drawn, `hidden`:
 *    the busy class it wears while a sign-in is in flight is what the Calendar reads (`signInInFlight`).
 */
function overlayHtml(pageLabel, alternative, about, showBackLink = true) {
    return `
    <div id="loginCard">
        <img src="icon-192.png" alt="Marylebone Roster">
        <div class="login-app-name">Marylebone Roster</div>
        <div class="login-subtitle" id="loginSubtitle">${pageLabel} · Sign in</div>
        ${about ? '<div class="login-about" id="loginAbout"></div>' : ''}
        <p class="login-hint login-notice" id="loginNotice" role="status"></p>
        <!-- A REAL FORM, for the password manager. With no <form> and no username
             field, Safari, Chrome and Android saved the password with no account attached — so it
             was offered on nobody's name. The username is the member's roster name, set from the
             name picker; the form never submits anywhere (the submit handler prevents it) and is
             display:contents, so the card's layout cannot tell it is there. -->
        <form id="loginForm" class="login-form" action="#" method="post" novalidate>
        <input type="text" id="loginUsername" name="username" class="visually-hidden" autocomplete="username" tabindex="-1" aria-hidden="true" readonly>
        <div class="login-field">
            <label for="loginGrade">Grade</label>
            <select id="loginGrade"><option value="" disabled hidden selected>— Select grade —</option></select>
        </div>
        <div class="login-field">
            <label for="loginName">Your name</label>
            <select id="loginName" disabled><option value="">— Select grade first —</option></select>
        </div>
        <div class="login-field">
            <label for="loginPassword">Password</label>
            <div class="login-pw-wrap">
                <input type="password" id="loginPassword" autocomplete="current-password" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="go" aria-describedby="loginPwHint">
                <button type="button" id="loginPwToggle" class="login-pw-toggle" aria-label="Show password">Show</button>
            </div>
            <div id="loginPwHint" class="login-hint">Your surname in lowercase — or the password you’ve set yourself.</div>
        </div>
        <div aria-live="polite"><div id="loginError" class="login-error"></div></div>
        <button type="submit" id="loginSubmit">Sign in →</button>
        </form>
        <div aria-live="polite"><div id="loginStatus" class="login-status"></div></div>
        <!-- Reset request (AUTH_AND_SESSIONS.md → "The reset-request queue"). ALWAYS VISIBLE since v20.48, and
             BELOW the primary action where a "forgot password" is looked for. It was revealed only
             after two credential failures (v18.93–94), which had the shape of a good idea — don't
             offer a reset to someone who merely mistyped — but got the user wrong: the member who
             KNOWS they have forgotten had to fail twice on purpose to be given the mechanism, and
             until then the card's only advice was the inert "Trouble signing in? Ask the admin",
             which named the remedy without providing it. That footer is gone; this replaces it.
             Filing a request RESETS NOTHING — it records a row and notifies the admin, who decides —
             so a spurious one costs a row the admin clears, while a missing one costs a member their
             access. Those are not the same size of mistake. The repeat throttle and the member-name
             doc id (so the queue can never exceed the roster) are what make the open door safe. -->
        <button type="button" id="loginResetRequest" class="login-reset-request">${RESET_BTN_LABEL}</button>
        <div aria-live="polite"><div id="loginResetStatus" class="login-receipt"></div></div>
        ${alternative
            ? `<button type="button" class="login-back" id="loginAlternative"></button>` +
              (alternative.hint ? `<p class="login-help" id="loginAlternativeHint"></p>` : '')
            : `<a href="./" class="login-back"${showBackLink ? '' : ' hidden'}>← Back to calendar</a>`}
        ${about?.footnote ? '<p class="login-help login-footnote" id="loginFootnote"></p>' : ''}
    </div>`;
}

/**
 * A page's own explanation on its sign-in card (paycalc-role-card.js was first): what the page is and who it
 * is for, so a visitor it will not serve — somebody on the wrong grade — learns that from the card rather
 * than from a failed sign-in.
 * @typedef {{ lines: readonly string[], link?: Readonly<{ href: string, label: string }>, footnote?: string }} LoginAbout
 */

/**
 * Write the explanation into the card. Nodes and textContent only, as for the notice: the words are the app's
 * own today, and the front door is not the place to rely on that. The link must pass `isAboutLinkAllowed`.
 * @param {HTMLElement} overlay
 * @param {LoginAbout} about
 */
function fillAbout(overlay, about) {
    const box = overlay.querySelector('#loginAbout');
    if (!box) return;
    for (const line of about.lines) {
        const p = document.createElement('p');
        p.className = 'login-about-line';
        p.textContent = line;
        box.appendChild(p);
    }
    if (about.link && isAboutLinkAllowed(about.link.href)) {
        const a = document.createElement('a');
        a.className = 'login-about-link';
        a.href = about.link.href;
        a.textContent = about.link.label;
        box.appendChild(a);
    }
    const foot = overlay.querySelector('#loginFootnote');
    if (foot && about.footnote) foot.textContent = about.footnote;
}

/**
 * Mount and show the shared login overlay. Call only when the user is NOT signed in.
 *
 * @param {object} opts
 * @param {string} opts.pageLabel  Subtitle prefix, e.g. 'Admin', 'Settings', 'Operations'.
 * @param {(name: string) => (void | Promise<void>)} opts.onSuccess  Runs after a CONFIRMED named
 *   sign-in: Firebase accepted the typed password, the member's own named session is active, and the
 *   local session is saved. Typically the page's in-place start, with a reload as the fallback.
 * @param {HTMLElement|null} [opts.host]  Mount INLINE inside this element instead of as a fixed
 *   modal over the page (see the module header). No scroll lock, no focus trap, no Escape.
 * @param {{ label: string, hint?: string, onSelect: () => void }|null} [opts.alternative]  Replaces
 *   the "← Back to calendar" link with a button — the other way in, where there is one. Ignored while
 *   a sign-in is in flight, for the same reason the link is.
 * @param {boolean} [opts.showBackLink]  false hides the "← Back to calendar" link: for the Calendar's own
 *   front door, where the roster IS the page and the link would only reload the card. Default true.
 * @param {string} [opts.notice]  One line under the subtitle saying why the card is up, when it is
 *   not obvious — an expired session, say. Empty leaves the card's notice line empty (it takes no room).
 * @param {string} [opts.presetName]  The member this card is FOR, where the caller already knows —
 *   the Calendar's come-back card names them in its heading. Pre-selects their grade and name and
 *   lands focus on the password field, so the only thing left to do is the one thing only they can
 *   do. A name no grade lists (a leaver, a typo) is ignored and the card behaves as if none was
 *   given: the preset is a convenience, never a gate. Empty does nothing.
 * @param {LoginAbout|null} [opts.about]  What the page IS, under the subtitle, with an optional link
 *   to its guide and a footnote at the foot (see `LoginAbout`). It also describes the dialog, so a
 *   screen reader announces it with the card. Absent, the page's entry in login-core.js's
 *   `signInAboutFor` is used (Settings, Operations, Link Designer); with neither, nothing renders.
 * @returns {void}
 */
export function initLoginOverlay({ pageLabel, onSuccess, host = null, alternative = null, showBackLink = true, notice = '', presetName = '', about: pageAbout = null }) {
    // A page that passes no explanation of its own gets the one login-core.js keeps for it, if any.
    const about = pageAbout ?? signInAboutFor(pageLabel);
    // Inject the overlay (idempotent — never double-mount).
    if (document.getElementById('loginOverlay')) return;
    const inline = !!host;
    const overlay = document.createElement('div');
    overlay.id = 'loginOverlay';
    if (inline) {
        // A card in the page, not a dialog: the drawer, the guides and the rest of the page are
        // meant to stay reachable around it, and `aria-modal` would tell a screen reader they are not.
        overlay.classList.add('login-overlay--inline');
    } else {
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-label', `Sign in to ${pageLabel}`);
        overlay.setAttribute('aria-modal', 'true');
    }
    overlay.innerHTML = overlayHtml(pageLabel, alternative, about, showBackLink);
    // textContent for the three caller-supplied strings, never interpolation: they are the app's own words
    // today, but the front door is not the place to rely on where a value came from.
    if (alternative) {
        const a = overlay.querySelector('#loginAlternative'); if (a) a.textContent = alternative.label;
        const h = overlay.querySelector('#loginAlternativeHint'); if (h && alternative.hint) h.textContent = alternative.hint;
    }
    // A desktop at the Pages mirror: where the app lives now, under the card's title (mirror-move.js) —
    // on a card over the page only. A card IN the page (the Calendar's front door) has the page's strip above it.
    const mirrorLine = inline ? null : mirrorCardLine(document);
    if (mirrorLine) overlay.querySelector('#loginSubtitle')?.insertAdjacentElement('afterend', mirrorLine);
    if (about) {
        fillAbout(overlay, about);
        // Static words, not a live region: describing the dialog is what gets them read with it.
        if (!inline) overlay.setAttribute('aria-describedby', 'loginAbout');
    }
    (inline ? /** @type {HTMLElement} */ (host) : document.body).appendChild(overlay);
    // From here the page is waiting for a person, so its speed sample must stop (perf-reporter.js → "A sample
    // is time somebody spent waiting"); sign-in has a figure of its own.
    markAwaitingInput();
    // The notice is written once the card has been DRAWN: a `role="status"` live region announces only
    // CHANGES made while it is in the accessibility tree, which catches up between tasks. `speakAfterMount`
    // (status-text.js) waits a frame and a task.
    if (notice) { const n = overlay.querySelector('#loginNotice'); speakAfterMount(n, () => { if (n) n.textContent = notice; }); }

    const gradeSelect   = /** @type {HTMLSelectElement} */ (overlay.querySelector('#loginGrade'));
    const nameSelect    = /** @type {HTMLSelectElement} */ (overlay.querySelector('#loginName'));
    /* The visible controls once enhanced. Resolved on each call rather than captured: the overlay
       is rebuilt on a re-show, so a held reference would point at a detached button. */
    const gradeTrigger = () => /** @type {HTMLButtonElement|null} */ (overlay.querySelector('#loginGradeTrigger'));
    const nameTrigger  = () => /** @type {HTMLButtonElement|null} */ (overlay.querySelector('#loginNameTrigger'));
    const passwordInput = /** @type {HTMLInputElement} */ (overlay.querySelector('#loginPassword'));
    const pwToggle      = /** @type {HTMLButtonElement} */ (overlay.querySelector('#loginPwToggle'));
    const submitBtn     = /** @type {HTMLButtonElement} */ (overlay.querySelector('#loginSubmit'));
    const errorEl       = /** @type {HTMLElement} */ (overlay.querySelector('#loginError'));
    const resetBtn      = /** @type {HTMLButtonElement} */ (overlay.querySelector('#loginResetRequest'));
    // The flag removes the reset link AT MOUNT, because it renders with the card: a feature turned off must
    // not leave a link whose only outcome is an error. Removed rather than hidden — an element that must
    // never come back should not be one attribute away.
    if (!CONFIG.PASSWORD_RESET_REQUESTS) resetBtn?.remove();
    const resetStatusEl = /** @type {HTMLElement} */ (overlay.querySelector('#loginResetStatus'));
    const statusEl      = /** @type {HTMLElement} */ (overlay.querySelector('#loginStatus'));
    const backLink      = /** @type {HTMLElement} */ (overlay.querySelector('.login-back'));

    // Show/hide the password. Typing it blind on a phone is the main cause of the 3-strikes 30s lockout. It
    // IS a secret, so it starts masked, shows only when asked, and is masked again whenever the person in the
    // card changes (`personChanged`).
    // A plain button whose name says what it will do, NOT a toggle: with `aria-pressed` a screen reader read
    // "Hide password, pressed" — a toggle's label must not change with its state (WAI-ARIA APG, Button), and
    // the visible "Show"/"Hide" has to stay in its name.
    /** @param {boolean} shown */
    function setPasswordShown(shown) {
        passwordInput.type = shown ? 'text' : 'password';
        pwToggle.textContent = shown ? 'Hide' : 'Show';
        pwToggle.setAttribute('aria-label', shown ? 'Hide password' : 'Show password');
    }
    pwToggle?.addEventListener('click', () => {
        setPasswordShown(passwordInput.type === 'password');
        passwordInput.focus();
    });

    overlay.classList.add('visible');
    if (!inline) lockBodyScroll();
    // Pre-warm Firebase Auth restoration while the user is still picking and typing, so the sign-in click
    // pays only for the network sign-in. Best-effort and side-effect-free (primeAuth in session.js).
    primeAuth();

    // MODAL behaviours only. Inline, Escape has nowhere to go (the roster is this page) and a focus
    // trap on a card the drawer sits beside is a cage — see the module header.
    if (!inline) overlay.addEventListener('keydown', e => {
        // Ignore Escape while a sign-in is in progress — navigating mid-submit would leave the user neither
        // signed in nor on the calendar. Keyed on _signingIn, NOT submitBtn.disabled: the button is also
        // disabled for the whole 30s lockout, when Escape must still work (the back link uses the same
        // guard).
        if (e.key === 'Escape') { if (!_signingIn) window.location.href = backLink.getAttribute('href') || './'; return; }
        trapFocus(overlay, e);
    });

    /** @param {string} grade */
    function populateNames(grade) {
        nameSelect.innerHTML = '';
        if (!grade) {
            nameSelect.appendChild(new Option('— Select grade first —', ''));
            nameSelect.disabled = true;
            return;
        }
        // A value holder for "nothing chosen yet", never a row to offer: the sheet drew it ticked (select-sheet.js `readGroups`).
        const placeholder = new Option('— Select your name —', '', true, true);
        placeholder.disabled = true; placeholder.hidden = true;
        nameSelect.appendChild(placeholder);
        getMembersForGrade(grade).forEach(m => nameSelect.appendChild(new Option(/** @type {import('./roster-data.js').TeamMember} */ (m).name, /** @type {import('./roster-data.js').TeamMember} */ (m).name)));
        nameSelect.disabled = false;
    }

    // Only a grade somebody holds: a grade with nobody on it (Other Staff, until its first login is added) would
    // otherwise be offered and lead to an empty name list.
    GRADE_ORDER.filter(g => getMembersForGrade(g).length > 0).forEach(g => gradeSelect.appendChild(new Option(g, g)));

    // THE SIGN-IN CASCADE GOES THROUGH THE APP'S OWN PICKER (CLAUDE.md → "No native <select> POPUP").
    //
    // `createLightbox` is INJECTED, not imported by select-sheet.js — without it `openOptionSheet` returns
    // null and the trigger silently does nothing. Every caller must pass it.
    const refreshGrade = enhanceSelect(gradeSelect, { title: 'Select your grade', createLightbox });
    // ── THE PASSWORD BOX IS FOCUSED INSIDE THE TAP ON A NAME (iPhone audit) ──────────────────────
    //
    // The `change` handler below fires only after the sheet's close has LANDED (select-sheet.js →
    // `openOptionSheet`), and iOS raises its keyboard only for a focus made synchronously inside the tap.
    // `focusOnPick` runs IN the tap, after the sheet has handed focus back to the name control. It empties
    // the box there too, for a DIFFERENT name, and notes for whom (`_pwClearedFor`), because the member can
    // start typing before the pick lands and the handler must not then wipe it. The same name picked again
    // keeps the box.
    let _pwClearedFor = '';
    const refreshName = enhanceSelect(nameSelect, {
        title: 'Select your name', createLightbox,
        focusOnPick: (value) => {
            if (!value) return null;
            if (value !== nameSelect.value) { passwordInput.value = ''; _pwClearedFor = value; }
            return passwordInput;
        },
    });

    // The name refresher IS captured, because this cascade repaints and then immediately acts on the result.
    // `enhanceSelect` repaints from a MutationObserver (a MICROTASK), so while the `change` handler is on the
    // stack the trigger is still `disabled` and cannot take focus — keyboard sign-in would die silently at
    // the grade step. Repainting explicitly orders the two; the observer stays for everything we do NOT
    // drive.
    const syncName = () => { try { refreshName?.(); } catch { /* a repaint must never block sign-in */ } };
    const syncGrade = () => { try { refreshGrade?.(); } catch { /* the same */ } };

    /**
     * Hold the person in the card still while a sign-in is in flight; live pickers let the EARLIER person's
     * failure land on the new one (the reset link raised, the lock applied, the password wiped). Disabling
     * the selects is what the triggers mirror; the explicit repaint makes it immediate. Released by deriving,
     * not remembering: the grade is always choosable, and the name once a grade is — `populateNames`'s own
     * rule. A pick that lands after this from a sheet already closing is what the settle check in `attempt`
     * is for.
     *  @param {boolean} inert
     */
    function setPickersInert(inert) {
        gradeSelect.disabled = inert;
        nameSelect.disabled = inert || !gradeSelect.value;
        syncGrade();
        syncName();
    }

    // ── WHO IS THIS CARD FOR? ───────────────────────────────────────────────────────────────────
    //
    // The Calendar's come-back card already names the member in its heading, so the card is preset to them
    // rather than making them pick grade and name from the whole roster.
    //
    // The grade is found by asking each grade's OWN list whether it holds the name — the same
    // `getMembersForGrade` that builds the dropdown — never by reading a role off the member record. So the
    // preset can only select a name the picker would have offered: a hidden member, a leaver or a misspelling
    // falls through to the ordinary path.
    const presetGrade = presetName
        ? (GRADE_ORDER.find(g => getMembersForGrade(g).some(m => /** @type {import('./roster-data.js').TeamMember} */ (m).name === presetName)) || '')
        : '';
    const namePreset = !!presetGrade;

    // Restore last-used grade so returning users go straight to name → password.
    const savedGrade = lsGet(GRADE_KEY);
    const gradeRestored = namePreset || !!(savedGrade && GRADE_ORDER.includes(savedGrade));
    if (gradeRestored) {
        const grade = /** @type {string} */ (namePreset ? presetGrade : savedGrade);
        gradeSelect.value = grade;
        // Restoring the grade in CODE fires no event and mutates no attribute, so the trigger would keep
        // saying "Select grade". `input` is what the sheet listens for.
        gradeSelect.dispatchEvent(new Event('input', { bubbles: false }));
        populateNames(grade);
        if (namePreset) {
            nameSelect.value = presetName;
            // The same rule one control down — a value set in code must SAY so — though here BELT AND BRACES:
            // `populateNames` has just rewritten the options, and the sheet's MutationObserver repaints on
            // childList after this line. The dispatch stays so the face does not depend on that ordering.
            nameSelect.dispatchEvent(new Event('input', { bubbles: false }));
        }
    } else {
        populateNames('');
    }
    syncName();

    // Move focus INTO the dialog, onto the first control the user still needs. Otherwise focus stays on
    // <body> behind the opaque overlay, where `trapFocus` never engages, and keyboard sign-in is broken on
    // every protected page (axe can't see focus movement).
    //
    // Inline, only on a device with a real keyboard: autofocusing a select on a phone throws the picker up
    // over a card the member has not read yet.
    if (!inline || (window.matchMedia && window.matchMedia('(pointer: fine)').matches)) {
        // The native selects are 1px and `aria-hidden`; focusing one puts the caret nowhere.
        // `select-sheet.js` names each trigger `<selectId>Trigger`. With the name preset, focus goes straight
        // to the one field the member has to type in.
        const first = namePreset ? passwordInput : gradeRestored ? nameTrigger() : gradeTrigger();
        first?.focus();
        // Under Satin's loading sheet the card is still hidden, and a hidden control takes no focus: ask again once
        // the page shows (perf-reporter.js → whenPageDrawn), unless the reader has put focus somewhere meanwhile.
        if (first && document.activeElement !== first) {
            whenPageDrawn(() => { const at = document.activeElement; if (!at || at === document.body) first.focus(); });
        }
    }

    /**
     * The person in the card just changed — a different grade or name — so nothing of the previous person's
     * may stay: their error, their reset-request line or emphasis (`resetResetRequest`), and a password they
     * chose to show. Their failure streak is not reset here but counted per person (`_failFor`), because a
     * `change` can fire for the same name re-picked — and the 30-second lock is theirs alone (`showLockFor`),
     * never the next colleague's at a shared PC.
     */
    function personChanged() {
        errorEl.classList.remove('visible');
        resetResetRequest();
        setPasswordShown(false);
        showLockFor();
    }

    gradeSelect.addEventListener('change', () => {
        passwordInput.value = '';
        nameSelect.value = '';
        personChanged();                  // after the name is cleared: the lock is judged for who is in the card
        populateNames(gradeSelect.value);
        syncName();                       // enable the trigger BEFORE trying to focus it
        if (gradeSelect.value) nameTrigger()?.focus();
    });

    const usernameInput = /** @type {HTMLInputElement} */ (overlay.querySelector('#loginUsername'));
    nameSelect.addEventListener('change', () => { usernameInput.value = nameSelect.value; });
    nameSelect.addEventListener('change', () => {
        personChanged();
        // Already emptied in the tap for this name (`focusOnPick`, above): anything here now was
        // typed for it, after the pick. Any other change — a test's `selectOption` — clears as before.
        if (_pwClearedFor !== nameSelect.value) passwordInput.value = '';
        _pwClearedFor = '';
        if (nameSelect.value) passwordInput.focus();
    });

    let _failCount   = 0;       // credential failures in a row by `_failFor`, the person they are counted for
    let _failFor     = '';
    let _lockedUntil = 0;       // the 30-second lock after a third failure…
    let _lockedFor   = '';      // …and the person who earned it: the lock is theirs, and nobody else's
    /** @type {ReturnType<typeof setTimeout>|undefined} */
    let _lockTimer;
    let _attempting  = false;   // true while an attempt runs, and only then — the lock is `lockHolds`'s
    /** A late answer that signed them in during their retry, held for it (`awaitLateSignIn`). @type {{ name: string, typedPw: string }|null} */
    let _heldLateSignIn = null;
    let _signingIn   = false;   // true ONLY while Firebase auth is genuinely in flight (not lockout)
    let _resetSeq    = 0;       // reset-request sends and changes of person — see the request's click
    // This client-side lockout is a UX measure only — it resets on page reload. Real rate
    // limiting is enforced server-side by Firebase Auth.

    /** Is the person in the card the one locked out, inside the lock's 30 seconds? */
    function lockHolds() { return Date.now() < _lockedUntil && nameSelect.value === _lockedFor; }

    /** The button as the person now in the card stands: "Try again in 30 seconds" for the lock's holder alone.
     *  An attempt in flight owns the button until it settles; with no lock running there is nothing to do. */
    function showLockFor() {
        if (_signingIn || !_lockedUntil) return;
        const held = lockHolds();
        submitBtn.disabled = held;
        submitBtn.textContent = held ? 'Try again in 30 seconds' : 'Sign in →';
    }

    /** @param {string} msg */
    function showError(msg) {
        // The box is display:none while empty, so it is NOT the live region: its always-rendered parent
        // is (calendar-lock-cards.js `say` has the reasoning).
        errorEl.classList.add('visible');
        errorEl.textContent = msg;
    }

    /**
     * Draw the eye to the reset route after repeated credential failures. The link is ALWAYS on screen — this
     * only raises its weight when the member is visibly stuck.
     *
     * ONLY for a credential failure: a network or rate-limit failure is not a forgotten password, and a reset
     * request for one fixes nothing.
     */
    function promptResetRequest() {
        resetBtn?.classList.add('login-reset-request--prompted');
    }

    /**
     * Return the link to its resting state: quiet again, tappable again, no stale status.
     *
     * Called when the identity in the card changes, which is what makes the click-time read of
     * `nameSelect.value` safe: the link means "I am the person named above and I cannot get in", so the
     * dropdown IS the referent (tying it to a failure once let A's failure file a request for B). The
     * *status* must not survive a name change — "Request sent" under a different name would be false — nor
     * the outcome of a send still on its way, which `_resetSeq` drops when it lands.
     */
    function resetResetRequest() {
        _resetSeq++;
        if (resetBtn) {
            resetBtn.hidden = false;
            resetBtn.disabled = false;
            resetBtn.innerHTML = RESET_BTN_LABEL;
            resetBtn.classList.remove('login-reset-request--prompted');
        }
        setResetStatus('');
    }

    /**
     * Write the one outcome line. `kind` picks the tint: 'ok' for a receipt, 'fail' for anything the member
     * has to act on. Empty text collapses the box entirely (`:empty`).
     *  @param {string} text @param {'ok'|'fail'} [kind]
     */
    function setResetStatus(text, kind) {
        if (!resetStatusEl) return;
        resetStatusEl.textContent = text;
        resetStatusEl.className = 'login-receipt' + (text && kind ? ' login-receipt--' + kind : '');
    }

    resetBtn?.addEventListener('click', async () => {
        const name = nameSelect.value;
        if (!name) { setResetStatus('Choose your name first.', 'fail'); return; }
        // Is this send still the latest thing to have happened to the control? A change of person bumps the
        // count too (`resetResetRequest`), so a send that lands after one is not written under the NEW name:
        // "Request sent" would tell somebody who filed nothing that they had. `personChanged` has already put
        // the control back to rest for them.
        const seq = ++_resetSeq;
        const current = () => seq === _resetSeq;
        resetBtn.disabled = true;
        // innerHTML, not textContent: the label carries the span that places its line break, and a
        // textContent round trip would restore it flattened — balanced in the wrong place again.
        const original = resetBtn.innerHTML;
        resetBtn.textContent = 'Sending…';
        /** @type {(e: any) => boolean} */
        let timedOut = () => false;
        try {
            // fetch-timeout.js is already loaded by firebase-client.js, so the second import is free.
            const [{ requestPasswordReset }, { isFetchTimeout }] = await Promise.all([
                import('./firebase-client.js'), import('./fetch-timeout.js')]);
            timedOut = (e) => isFetchTimeout(e?.cause);
            await requestPasswordReset(name);
            if (!current()) return;
            // Replace the control rather than leaving a re-tappable button: the request is recorded
            // (the endpoint throttles repeats anyway) and there is nothing more for them to do here.
            resetBtn.hidden = true;
            setResetStatus('Request sent. Once the admin has reset it, sign in with your surname in lowercase and choose a new password. The admin may not see it until their next shift — you don’t need to ask again. If you need your shifts before then, ask your manager.', 'ok');
        } catch (e) {
            console.warn('[Login] reset request failed:', e);
            if (!current()) return;
            setResetStatus(resetRequestFailureLine(e, timedOut(e)), 'fail');   // a timeout, a 404 and a 503 differ
        } finally {
            // ALWAYS restore, including on success: otherwise the button stays disabled on "Sending…" behind
            // `hidden`, and a later credential failure re-reveals a dead control. Not for a stale send: the
            // control is no longer its own.
            if (current()) {
                resetBtn.disabled = false;
                resetBtn.innerHTML = original;
            }
        }
    });

    // Staged "still working" reassurance under the button while auth is in flight, so a multi-second wait
    // (app update / weak signal) reads as progress, not a freeze. Cleared the moment the attempt settles.
    // Calm and non-technical (no "Firebase"/"token") per the owner's quiet-app principle.
    /** @type {ReturnType<typeof setTimeout>[]} */
    let _statusTimers = [];
    /** @param {string} msg */
    // Named for its surface, not generically: `setStatus` is the shared helper in status-text.js, and
    // two functions of that name doing nearly the same job is how one gets called by accident.
    function setLoginStatus(msg) { setStatus(statusEl, msg); statusEl.classList.toggle('visible', !!msg); }
    function startStatusProgress() {
        setLoginStatus('Checking your sign-in…');
        _statusTimers.push(setTimeout(() => setLoginStatus('Still checking — almost there…'), 1500));
        _statusTimers.push(setTimeout(() => setLoginStatus('Still working — this can happen after an app update or on weak signal.'), 4000));
        // 8 SECONDS IS "LONGER THAN USUAL", NOT A FAILURE: the attempt goes on to an answer, or to
        // `SIGN_IN_GIVE_UP_MS` (login-core.js). The owner's wording.
        _statusTimers.push(setTimeout(() => setLoginStatus(SIGN_IN_SLOW_LINE), AUTH_RESTORE_TIMEOUT_MS));
    }
    function clearStatusProgress() { _statusTimers.forEach(clearTimeout); _statusTimers = []; setLoginStatus(''); }

    /**
     * One more credential failure for `who`, and the 30-second lock at the third. Counted PER PERSON: a
     * newcomer's first mistake is their first, not the previous person's third. Records only: painting the
     * card is the caller's, and only for the person the card is showing.
     *  @param {string} who
     */
    function countFailureFor(who) {
        if (_failFor !== who) { _failFor = who; _failCount = 0; }
        _failCount++;
        if (_failCount < 3) return;
        _lockedUntil = Date.now() + 30_000;
        _lockedFor = who;
        clearTimeout(_lockTimer);
        _lockTimer = setTimeout(() => {
            if (_failFor === _lockedFor) _failCount = 0;   // the holder starts afresh; a newcomer keeps their own streak
            _lockedUntil = 0;
            _lockedFor = '';
            if (!_signingIn) {                             // somebody else's attempt owns the button
                submitBtn.disabled = false;
                submitBtn.textContent = 'Sign in →';
            }
        }, 30_000);
    }

    /** A sign-in that succeeded: the card's last state, and the page it opens (`onSuccess`). Shared by the
     *  attempt and by a late answer to one the app had already ended (`awaitLateSignIn`). @param {string} name */
    async function opened(name) {
        _failCount = 0;   // a successful sign-in clears the wrong-password streak
        // …and with it the stuck-member emphasis, for a card that stays up after a success (`onSuccess`
        // failing, below, asks the member to try again on this one).
        resetResetRequest();
        // One-shot "a real sign-in just happened" marker for the forced set-password overlay
        // (password-force.js, AUTH_AND_SESSIONS.md → "The forced password overlay"), written in the one place
        // every protected page's sign-in passes through. Set BEFORE onSuccess, which on the reload path never
        // returns — and held since the attempt began (`holdPasswordMarker`).
        lsSet(PW_FORCE_PENDING_PREFIX + name, '1');
        // Confirm success before the (usually slow) reload kicks in, so there is no silent
        // "did it work?" gap between the click and the destination page appearing.
        clearStatusProgress();
        submitBtn.textContent = `Signed in — opening ${pageLabel}…`;
        try {
            await onSuccess(name);
            // onSuccess reloads/navigates; the resets below are harmless (the page is leaving).
        } catch (e) {
            // onSuccess CAN reject (the admin path does inline work before reloading). Swallowed, it would
            // strand the button on "Signed in — opening …" for ever. The session IS saved, so recover the UI
            // and let the user retry.
            console.warn('[Login] onSuccess failed after a successful sign-in:', e);
            clearLoginStart();   // drop the perf marker — a later open must not log an inflated loginTotal
            submitBtn.disabled = false;
            submitBtn.textContent = 'Sign in →';
            showError('Signed in, but the page couldn’t open — try again.');
        }
    }

    /**
     * An attempt the app ended (`SIGN_IN_GIVE_UP_MS`) that answers anyway: if it signed the colleague in and
     * the card is still up, for them, with nothing else in flight, it opens the page — the saved session the
     * failure kept is confirmed. Committed through `runNamedSignIn` with the answer in hand, so the local
     * session is written by the one path that writes it.
     * A newer attempt of theirs that FAILED does not withdraw it: it was their own correct password, and
     * Firebase holds that account whatever this card does (login-core.js → "A LATE ANSWER AFTER A NEWER
     * ATTEMPT"). The marker's hold is released first. One answered DURING the retry is held for it, and opens
     * the page if the retry fails (`openOnHeldLateSignIn`) — dropped, it would leave "Password not
     * recognised" over a colleague Firebase had signed in.
     * @param {string} name @param {string} typedPw @param {Promise<boolean>} late
     */
    function awaitLateSignIn(name, typedPw, late) {
        late.then((named) => { releasePasswordMarker(name, named); return named; }).then(async (named) => {
            if (!named || !overlay.isConnected || nameSelect.value !== name) return;
            if (_attempting) { _heldLateSignIn = { name, typedPw }; return; }
            await openOnLateSignIn(name, typedPw);
        }).catch(() => {});
    }

    /** Commit a late answer through `runNamedSignIn`, the one path that writes the session, and open the page.
     *  @param {string} name @param {string} typedPw */
    async function openOnLateSignIn(name, typedPw) {
        const r = await runNamedSignIn({ ...signInDeps(name, typedPw), ensureNamedSession: async () => true });
        if (!r.ok) { showError(/** @type {string} */ (r.error)); return; }
        errorEl.classList.remove('visible');
        submitBtn.disabled = true;
        await opened(name);
    }

    /** A retry for `name` FAILED: open the page on a held late answer — only while the card still shows them and
     *  Firebase still holds their account (`signedInAs`); a switch or a sign-out since wins. Taken either way.
     *  @param {string} name @returns {Promise<boolean>} whether it opened the page */
    async function openOnHeldLateSignIn(name) {
        const held = _heldLateSignIn;
        _heldLateSignIn = null;
        if (!held || held.name !== name || nameSelect.value !== name || !overlay.isConnected || !signedInAs(name)) return false;
        await openOnLateSignIn(name, held.typedPw);
        return true;
    }

    async function attempt() {
        if (_attempting || lockHolds()) return;
        _attempting = true;
        let repaintForCard = false;   // set when an attempt settles for somebody no longer in the card
        try {
            const name = nameSelect.value;
            usernameInput.value = name;   // a preset name is set in code and raises no change event
            // The RAW typed password — NOT normalised: a chosen password keeps its case/digits/symbols. The
            // surname fallback is applied (gated) inside ensureFirebaseSession via credentialCandidatesFor;
            // Firebase is the authority (AUTH_AND_SESSIONS.md → "The gated dual-attempt"). Whitespace-trim
            // only for the empty-field guard.
            const typedPw = passwordInput.value;
            errorEl.classList.remove('visible');

            if (!gradeSelect.value)   { showError('Choose your grade first.'); gradeTrigger()?.focus(); return; }
            if (!name)                { showError('Choose your name first.'); nameTrigger()?.focus(); return; }
            if (!typedPw.trim())      { showError('Enter your password.'); passwordInput.focus(); return; }

            lsSet(GRADE_KEY, gradeSelect.value);
            // Visible in-progress state — the button must not look idle and silently swallow taps. The Back
            // link is inert for this window too (the .login-back guard below), so a mid-submit tap can't
            // strand the user half signed-in.
            submitBtn.disabled = true;
            submitBtn.textContent = 'Signing in…';
            _signingIn = true;
            setPickersInert(true);
            backLink.classList.add('login-back--busy');
            backLink.setAttribute('aria-disabled', 'true');
            overlay.querySelector('.login-about-link')?.setAttribute('aria-disabled', 'true');
            startStatusProgress();
            // Start the login-to-usable timer (perf telemetry) — the moment the user commits to signing
            // in. Read once on the destination page; cleared on failure below. (See perf-reporter.js.)
            markLoginStart();

            // DOM-free core: time-boxes auth and commits the local session ONLY on success, so a slow/hung
            // Firebase Auth can never leave a "half signed-in" state (AUTH_AND_SESSIONS.md → "The login
            // freeze"). On failure, restore the button and show its message; on success, hand off to
            // onSuccess.
            holdPasswordMarker(name);   // before Firebase can announce anybody (login-core.js says why)
            const _result = await runNamedSignIn(signInDeps(name, typedPw)).catch((e) => { releasePasswordMarker(name, false); throw e; });
            if (_result.ok || !_result.late) releasePasswordMarker(name, _result.ok);   // a late answer releases its own
            if (!_result.ok) {
                clearStatusProgress();
                clearLoginStart();   // failed sign-in — drop the timer so a later load can't log a stale time
                // This attempt's own late answer is waited for FIRST, whatever happens next: it holds the
                // set-password marker until it answers, so returning earlier would let the hold outlive the
                // page.
                if (_result.late) awaitLateSignIn(name, typedPw, _result.late);
                if (await openOnHeldLateSignIn(name)) return;   // an earlier attempt of theirs signed them in meanwhile
                // Is the card still showing the person this attempt was for? A pick from a sheet already
                // closing when Enter was pressed can still land. Then this failure is the EARLIER person's:
                // counted for them (the streak and the lock are per person), and nothing of it painted in
                // front of somebody else.
                if (nameSelect.value !== name) {
                    if (_result.kind === 'credential') countFailureFor(name);
                    submitBtn.disabled = false;
                    submitBtn.textContent = 'Sign in →';
                    repaintForCard = true;   // once `_signingIn` is down, the button as the new person stands
                    return;
                }
                // Client 3-strikes → 30s lockout — ONLY on a genuine wrong password (`kind:'credential'`),
                // never a network/timeout/rate-limit failure (punishing a connectivity problem) or `'other'`
                // (which no password could fix). Firebase does the real rate-limiting; this is a UX brake.
                if (_result.kind === 'credential') {
                    countFailureFor(name);
                    // From the SECOND failure: failure #1 is precisely the mistype case, whose remedy is
                    // to try again.
                    if (_failCount >= 2) promptResetRequest();
                    if (_failCount >= 3) {
                        submitBtn.disabled = true;
                        submitBtn.textContent = 'Try again in 30 seconds';
                        showError(/** @type {string} */ (_result.error));
                        passwordInput.value = '';
                        passwordInput.focus();
                        return;
                    }
                    passwordInput.value = '';
                    passwordInput.focus();
                }
                submitBtn.disabled = false;
                submitBtn.textContent = 'Sign in →';
                showError(/** @type {string} */ (_result.error));
                return;
            }
            _heldLateSignIn = null;   // this attempt signed them in itself
            await opened(name);
        } finally {
            // Release the in-flight mutex on completion, every time — not latched for the 30-second lock,
            // which would keep the NEXT person out too (the lock is `lockHolds`'s to enforce, for its holder
            // alone). The handlers below must NOT also reset `_attempting`: an early-returned call would
            // clear the flag mid-flight and let a concurrent attempt start. It is owned solely here and at
            // the top of this function.
            _attempting = false;
            // Belt-and-braces: an UNEXPECTED throw after "Signing in…" but before any branch restored the
            // button would leave it stuck. Every intended exit restores it, so acting ONLY on the
            // still-"Signing in…" text touches nothing but the stuck case.
            if (submitBtn.textContent === 'Signing in…') {
                submitBtn.disabled = false;
                submitBtn.textContent = 'Sign in →';
            }
            // Auth is no longer in flight once attempt() settles (the success path has already left
            // the page, so re-enabling Back here is moot for it but correct for every other exit).
            _signingIn = false;
            setPickersInert(false);
            if (repaintForCard) showLockFor();
            backLink.classList.remove('login-back--busy');
            backLink.removeAttribute('aria-disabled');
            overlay.querySelector('.login-about-link')?.removeAttribute('aria-disabled');
            clearStatusProgress();   // belt-and-braces: no progress timer outlives an attempt
        }
    }

    // Don't abandon an in-flight sign-in via the Back link (as the Escape guard). Gated on `_signingIn` (true
    // ONLY during the round trip), NOT submitBtn.disabled, so a 30s lockout still lets the user leave. The
    // same guard covers the caller's alternative (host mode): switching cards mid-submit would tear this one
    // down under a sign-in that may then succeed into a page that has moved on.
    backLink.addEventListener('click', e => {
        if (_signingIn) { e.preventDefault(); return; }
        if (alternative) alternative.onSelect();
    });
    // The explanation's guide link is a second way OFF this card, so it takes the same guard: a guide
    // opened mid-submit is the half signed-in escape the Back link was made inert to close.
    overlay.querySelector('.login-about-link')?.addEventListener('click', e => { if (_signingIn) e.preventDefault(); });

    // One route in: the form's submit, which both the button and Enter in the password field raise.
    // Never let it navigate — `action="#"` exists for the password manager, not for the browser.
    /** @type {HTMLFormElement} */ (overlay.querySelector('#loginForm')).addEventListener('submit', e => {
        e.preventDefault();
        attempt().catch(() => {});   // attempt() shows and logs its own failures; this only stops an unhandled rejection
    });
}
