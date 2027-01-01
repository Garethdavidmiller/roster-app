// @ts-check
/**
 * login-overlay.js — the single shared in-place sign-in for every protected page, and the Calendar's front door,
 * where it is mounted inline. No page carries its own copy or redirects elsewhere to authenticate. It injects its own
 * markup.
 *
 * Owns: the card's UI, passing the TYPED password to Firebase (the authority — no local surname pre-check:
 * AUTH_AND_SESSIONS.md → "The gated dual-attempt"), and the client-side wrong-password lockout.
 * Does NOT own: what happens AFTER a confirmed sign-in — the caller passes onSuccess; nor the card's other face, a
 * one-time code and a new password (login-code.js), which ends in this card's own attempt.
 *
 * ── TWO WAYS TO MOUNT IT ──
 * By default a fixed full-screen OVERLAY: a modal dialog with a scroll lock, a focus trap, and Escape and a link back
 * to the calendar.
 *
 * Passing `host` mounts the SAME card INLINE — the Calendar's front door (calendar-access.js → `showSignInPanel`).
 * There every modal behaviour is wrong: nothing is behind the card to lock or trap, the drawer and guides must stay
 * reachable, and Escape would reload the page under a form being typed into. So none are installed and the wrapper is
 * not a dialog. The FORM and everything behind it is identical in both modes on purpose: one sign-in, mounted two
 * ways.
 */

import { CONFIG, getMembersForGrade } from './roster-data.js';
import { saveSession, clearSession, getSession, ensureNamedSession, isTransientAuthError, getFirebaseAuthError, primeAuth, releasePushForEndingHold, signedInAs, AUTH_RESTORE_TIMEOUT_MS } from './session.js';
import { isCredentialRejection } from './auth-identity.js';
// The card's DOM-free rules, re-exported so every caller keeps importing them here.
import { runNamedSignIn, isAboutLinkAllowed, resetRequestFailureLine, signInAboutFor, holdPasswordMarker, releasePasswordMarker } from './login-core.js';
export { runNamedSignIn, isAboutLinkAllowed, resetRequestFailureLine };
import { lsGet, lsSet } from './ls.js';
import { overlayHtml, RESET_BTN_LABEL } from './login-markup.js';   // the card's markup: drawn by the unit suites too
import { lockBodyScroll, unlockBodyScroll, trapFocus, holdPageBehind, createLightbox } from './overlay.js';
import { enhanceSelect } from './select-sheet.js';
import { markLoginStart, clearLoginStart, markAwaitingInput, whenPageDrawn } from './perf-reporter.js';

import { setStatus, setArrowLabel, speakAfterMount, markFault } from './status-text.js';
import { warmSignInConnections } from './warm-connections.js';
import { focusStillWith } from './two-tap.js';
import { wireCodeMode } from './login-code.js';
/** Said once a sign-in has been out for 8 seconds (owner's wording): slow, not failed. */
const SIGN_IN_SLOW_LINE = 'Sign-in is taking longer than usual…';
// Every grade is listed; per-page ACCESS is the caller's, after sign-in.
const GRADE_ORDER = CONFIG.GRADE_ORDER;   // single source (roster-data CONFIG) — shared with admin-app's selector
const GRADE_KEY   = 'myb_login_grade';

/**
 * The sign-in core's dependencies for one attempt, bound to the member and the password. Exported so the unit suite
 * drives this exact wiring through the real session.js.
 * @param {string} name     the member picked in the card
 * @param {string} typedPw  the password as typed — never normalised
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
        // A session this failure clears is ANOTHER member's: their targeted notices stop here.
        releaseEndedHold:   () => { if (getSession()) releasePushForEndingHold(); },
    };
}

/** Lets the page behind a MODAL card back; an inline card holds nothing. */
let _letPageBack = () => {};

/**
 * Tear down the login overlay to reveal the page (AUTH_AND_SESSIONS.md → "In-place sign-in"). Safe with no overlay
 * present. Unlocks body scroll only for a MODAL card, the one that locked it: an inline card releasing it would
 * release a drawer's or lightbox's lock.
 * @returns {void}
 */
export function dismissLoginOverlay() {
    const el = document.getElementById('loginOverlay');
    if (!el) return;
    const lockedScroll = !el.classList.contains('login-overlay--inline');
    el.remove();
    _letPageBack();
    if (lockedScroll) unlockBodyScroll();
}


/**
 * A page's own explanation on its sign-in card: what the page is and who it is for, so a visitor it will not serve
 * learns that here rather than from a failed sign-in.
 * @typedef {{ lines: readonly string[], link?: Readonly<{ href: string, label: string }>, footnote?: string }} LoginAbout
 */

/**
 * Write the caller's other way in onto its button. @param {HTMLElement} overlay @param {{ label: string, hint?:
 * string }} alternative
 */
function fillAlternative(overlay, alternative) {
    const a = overlay.querySelector('#loginAlternative'); if (a) setArrowLabel(a, alternative.label);
    const h = overlay.querySelector('#loginAlternativeHint'); if (h && alternative.hint) h.textContent = alternative.hint;
}

/**
 * Write the explanation into the card. Nodes and textContent only: the front door is no place to rely on where the
 * words came from. The link must pass `isAboutLinkAllowed`.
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
        setArrowLabel(a, about.link.label);
        box.appendChild(a);
    }
    const foot = overlay.querySelector('#loginFootnote');
    if (foot && about.footnote) foot.textContent = about.footnote;
}

/**
 * The card, with its words in and not yet on the page.
 * @param {{ pageLabel: string, inline: boolean, alternative: { label: string, hint?: string, lead?: boolean }|null,
 *           about: LoginAbout|null, showBackLink: boolean }} o
 * @returns {HTMLElement}
 */
function buildOverlay({ pageLabel, inline, alternative, about, showBackLink }) {
    const overlay = document.createElement('div');
    overlay.id = 'loginOverlay';
    if (inline) {
        // A card in the page, not a dialog: `aria-modal` would tell a screen reader the drawer and the guides are out
        // of reach.
        overlay.classList.add('login-overlay--inline');
        // The page's main landmark is the slot it stands in (calendar-lock-slot.js).
    } else {
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-label', `Sign in to ${pageLabel}`);
        overlay.setAttribute('aria-modal', 'true');
    }
    overlay.innerHTML = overlayHtml(pageLabel, alternative, about, showBackLink);
    // textContent for the caller-supplied strings, never interpolation.
    if (alternative) fillAlternative(overlay, alternative);
    if (about) {
        fillAbout(overlay, about);
        // Static words, not a live region: describing the dialog gets them read with it.
        if (!inline) overlay.setAttribute('aria-describedby', 'loginAbout');
    }
    return overlay;
}

/**
 * WHO IS THIS CARD FOR? The member the caller names, else the last-used grade — only one still offered: an emptied
 * grade would restore a picker showing nothing.
 *
 * The preset's grade is found through `getMembersForGrade`, the list that builds the dropdown, never off the member
 * record: so it can only select a name the picker would have offered, and a hidden member, a leaver or a misspelling
 * takes the ordinary path.
 * @param {string} presetName @param {readonly string[]} offeredGrades
 * @returns {{ grade: string, name: string }}  each '' where the person has still to choose it
 */
function startingChoice(presetName, offeredGrades) {
    const presetGrade = presetName && offeredGrades.find(g => getMembersForGrade(g).some(m => /** @type {import('./roster-data.js').TeamMember} */ (m).name === presetName));
    if (presetGrade) return { grade: presetGrade, name: presetName };
    const savedGrade = lsGet(GRADE_KEY);
    return { grade: savedGrade && offeredGrades.includes(savedGrade) ? savedGrade : '', name: '' };
}

/**
 * Move focus onto a control of the card. Under the loading sheet the card is hidden and takes no focus: ask again
 * once the page shows, unless the reader has put focus somewhere meanwhile.
 * @param {HTMLElement|null} control
 */
function focusOnceDrawn(control) {
    if (!control) return;
    // The size is read to have the card LAID OUT first: Safari judges a control it has not drawn by the style it last
    // worked out, so a card it knew as hidden could refuse the second ask and leave the focus on <body>.
    const ask = () => { void control.offsetWidth; control.focus(); };
    ask();
    if (document.activeElement === control) return;
    whenPageDrawn(() => { const at = document.activeElement; if (!at || at === document.body) ask(); });
}

/** A device with a real keyboard. */
const hasKeyboard = () => !!window.matchMedia && window.matchMedia('(pointer: fine)').matches;

/**
 * Mount and show the shared login overlay. Call only when the user is NOT signed in.
 *
 * @param {object} opts
 * @param {string} opts.pageLabel  Subtitle prefix, e.g. 'Admin', 'Settings', 'Operations'.
 * @param {(name: string) => (void | Promise<void>)} opts.onSuccess  Runs after a CONFIRMED named sign-in with the
 *   local session saved. Typically the page's in-place start.
 * @param {HTMLElement|null} [opts.host]  Mount INLINE inside this element (module header).
 * @param {{ label: string, hint?: string, lead?: boolean, onSelect: () => void }|null} [opts.alternative]  Replaces
 *   the "← Back to calendar" link with a button, and Escape goes there too. Ignored while a sign-in is in flight.
 *   `lead`: the notice asks for THIS button, not a password, so it stands under the notice and takes the focus (the
 *   password box would raise a phone's keyboard over it), and the link stays.
 * @param {boolean} [opts.showBackLink]  false hides the "← Back to calendar" link: on the Calendar's own front door
 *   it would only reload the card. Default true.
 * @param {string} [opts.notice]  One line saying why the card is up, when it is not obvious — an expired session,
 *   say.
 * @param {string} [opts.presetName]  The member this card is FOR, where the caller knows: pre-selects grade and name
 *   and focuses the password. A name no grade lists is ignored: a convenience, never a gate.
 * @param {LoginAbout|null} [opts.about]  What the page IS. It also describes the dialog, so a screen reader announces
 *   it. Absent, `signInAboutFor` (login-core.js) is used; with neither, nothing renders.
 * @returns {void}
 */
export function initLoginOverlay({ pageLabel, onSuccess, host = null, alternative = null, showBackLink = true, notice = '', presetName = '', about: pageAbout = null }) {
    const about = pageAbout ?? signInAboutFor(pageLabel);
    // Idempotent — never double-mount.
    if (document.getElementById('loginOverlay')) return;
    const inline = !!host;
    const overlay = buildOverlay({ pageLabel, inline, alternative, about, showBackLink });
    (inline ? /** @type {HTMLElement} */ (host) : document.body).appendChild(overlay);
    // The page is now waiting for a person, so its speed sample must stop (perf-reporter.js → "A sample is time
    // somebody spent waiting").
    markAwaitingInput();
    // Written once the card has been DRAWN: a live region announces only CHANGES made while it is in the
    // accessibility tree (`speakAfterMount`, status-text.js).
    if (notice) { const n = overlay.querySelector('#loginNotice'); speakAfterMount(n, () => { if (n) n.textContent = notice; }); }

    const gradeSelect   = /** @type {HTMLSelectElement} */ (overlay.querySelector('#loginGrade'));
    const nameSelect    = /** @type {HTMLSelectElement} */ (overlay.querySelector('#loginName'));
    // Resolved on each call: the overlay is rebuilt on a re-show, so a held reference would be detached.
    const gradeTrigger = () => /** @type {HTMLButtonElement|null} */ (overlay.querySelector('#loginGradeTrigger'));
    const nameTrigger  = () => /** @type {HTMLButtonElement|null} */ (overlay.querySelector('#loginNameTrigger'));
    /** The three boxes a refusal can be about. */
    const faultBoxes = () => [gradeTrigger(), nameTrigger(), passwordInput];
    const passwordInput = /** @type {HTMLInputElement} */ (overlay.querySelector('#loginPassword'));
    const pwToggle      = /** @type {HTMLButtonElement} */ (overlay.querySelector('#loginPwToggle'));
    const submitBtn     = /** @type {HTMLButtonElement} */ (overlay.querySelector('#loginSubmit'));
    const errorEl       = /** @type {HTMLElement} */ (overlay.querySelector('#loginError'));
    const resetBtn      = /** @type {HTMLButtonElement} */ (overlay.querySelector('#loginResetRequest'));
    // Removed AT MOUNT, not hidden: a feature turned off must not leave a link whose only outcome is an error.
    if (!CONFIG.PASSWORD_RESET_REQUESTS) resetBtn?.remove();
    const resetStatusEl = /** @type {HTMLElement} */ (overlay.querySelector('#loginResetStatus'));
    const statusEl      = /** @type {HTMLElement} */ (overlay.querySelector('#loginStatus'));
    const backLink      = /** @type {HTMLElement} */ (overlay.querySelector('.login-back'));
    const leadBtn       = /** @type {HTMLButtonElement|null} */ (overlay.querySelector('.login-lead'));

    // Show/hide the password. Typing blind on a phone is the main cause of the lockout. It starts masked, and is
    // masked again whenever the person in the card changes.
    // A plain button whose name says what it will do, NOT a toggle: with `aria-pressed` a screen reader reads "Hide
    // password, pressed" (a toggle's label must not change with its state).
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
    if (!inline) { lockBodyScroll(); _letPageBack = holdPageBehind(overlay); }
    // Restore Firebase Auth while the user is still picking and typing (best-effort)…
    primeAuth();
    // …and keep the connections to Google open for the tap (warm-connections.js says why).
    passwordInput.addEventListener('focus', () => warmSignInConnections());
    nameSelect.addEventListener('change', () => warmSignInConnections());

    // MODAL behaviours only — see the module header.
    if (!inline) overlay.addEventListener('keydown', e => {
        // Not while a sign-in is in progress: leaving mid-submit strands the user half signed-in. Keyed on
        // _signingIn, NOT submitBtn.disabled: the button is also disabled for the 30s lockout, when Escape must work.
        if (e.key === 'Escape') {
            if (_signingIn) return;
            if (codeMode.isOpen()) { e.stopPropagation(); codeMode.leave(); return; }   // one step back, not off the page
            // It goes where the back control goes, and is spent there: the page beneath must not answer it too. Over an open About, its own step back
            // took the place of this one, and Escape did nothing (1 Jan 2027).
            e.stopPropagation();
            if (alternative && !leadBtn) alternative.onSelect();
            else window.location.href = backLink.getAttribute('href') || './';
            return;
        }
        trapFocus(overlay, e);
    });

    /** @param {string} grade */
    function populateNames(grade) {
        nameSelect.innerHTML = '';
        if (!grade) {
            nameSelect.appendChild(new Option('Choose your grade first', ''));
            nameSelect.disabled = true;
            return;
        }
        // "Nothing chosen yet", never a row to offer: hidden, or the sheet draws it ticked.
        const placeholder = new Option('Choose your name', '', true, true);
        placeholder.disabled = true; placeholder.hidden = true;
        nameSelect.appendChild(placeholder);
        getMembersForGrade(grade).forEach(m => nameSelect.appendChild(new Option(/** @type {import('./roster-data.js').TeamMember} */ (m).name, /** @type {import('./roster-data.js').TeamMember} */ (m).name)));
        nameSelect.disabled = false;
    }

    // Only a grade somebody holds: an empty one would lead to an empty name list.
    const offeredGrades = GRADE_ORDER.filter(g => getMembersForGrade(g).length > 0);
    offeredGrades.forEach(g => gradeSelect.appendChild(new Option(g, g)));

    // THE APP'S OWN PICKER (CLAUDE.md → "No native <select> POPUP"). `createLightbox` is INJECTED: without it the
    // trigger silently does nothing, so every caller must pass it.
    const refreshGrade = enhanceSelect(gradeSelect, { title: 'Choose your grade', things: ['grade', 'grades'], createLightbox });
    // ── THE PASSWORD BOX IS FOCUSED INSIDE THE TAP ON A NAME ──
    // iOS raises its keyboard only for a focus made synchronously inside the tap, and `change` fires only after the
    // sheet has closed. `focusOnPick` runs IN the tap. It empties the box there too, for a DIFFERENT name, and notes
    // for whom (`_pwClearedFor`): the member can start typing before the pick lands, and the `change` handler must
    // not then wipe it.
    let _pwClearedFor = '';
    const refreshName = enhanceSelect(nameSelect, {
        title: 'Choose your name', things: ['person', 'people'], searchLabel: 'Search names', createLightbox,
        focusOnPick: (value) => {
            if (!value) return null;
            if (value !== nameSelect.value) { passwordInput.value = ''; codeMode.personIs(value); _pwClearedFor = value; }
            return codeMode.firstBox() ?? passwordInput;
        },
    });

    // The name refresher IS captured: `enhanceSelect` repaints from a MutationObserver (a MICROTASK), so while a
    // `change` handler is on the stack the trigger is still `disabled` and cannot take focus — keyboard sign-in would
    // die at the grade step. Repaint explicitly before focusing it.
    const syncName = () => { try { refreshName?.(); } catch { /* a repaint must never block sign-in */ } };
    const syncGrade = () => { try { refreshGrade?.(); } catch { /* the same */ } };

    /**
     * Hold the person in the card still while a sign-in is in flight; live pickers would let the EARLIER person's
     * failure land on the new one. Released by deriving, not remembering: the grade is always choosable, and the name
     * once a grade is. A pick landing after this from a sheet already closing is what the settle check in `attempt`
     * is for.
     * @param {boolean} inert
     */
    function setPickersInert(inert) {
        gradeSelect.disabled = inert;
        nameSelect.disabled = inert || !gradeSelect.value;
        syncGrade();
        syncName();
    }

    const start = startingChoice(presetName, offeredGrades);
    if (start.grade) {
        gradeSelect.value = start.grade;
        // A value set in CODE fires no event, so the trigger would keep saying "Choose your grade". The sheet listens
        // for `input`.
        gradeSelect.dispatchEvent(new Event('input', { bubbles: false }));
    }
    populateNames(start.grade);
    if (start.name) {
        nameSelect.value = start.name;
        // The same, though the sheet's MutationObserver would also repaint: this does not depend on that.
        nameSelect.dispatchEvent(new Event('input', { bubbles: false }));
    }
    syncName();

    // Move focus INTO the dialog, onto the first control still needed: left on <body>, `trapFocus` never engages and
    // keyboard sign-in is broken. Inline, only with a real keyboard: on a phone it would throw the picker up over a
    // card not yet read.
    if (!inline || hasKeyboard()) {
        // The triggers, not the native selects, which are 1px and `aria-hidden`.
        focusOnceDrawn(leadBtn ?? (start.name ? passwordInput : start.grade ? nameTrigger() : gradeTrigger()));
    }

    /**
     * The person in the card just changed, so nothing of the previous person's may stay: their error, their
     * reset-request line, a password they chose to show. The failure streak is counted per person (`_failFor`) rather
     * than reset, because a `change` can fire for the same name re-picked, and the 30-second lock is theirs alone.
     */
    function personChanged() {
        errorEl.classList.remove('visible');
        markFault(faultBoxes(), 'loginError');   // the box is no longer called wrong, nor described by their message
        resetResetRequest();
        setPasswordShown(false);
        codeMode.personIs(nameSelect.value);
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
        // Already emptied in the tap for this name (`focusOnPick`): anything here now was typed for it.
        if (_pwClearedFor !== nameSelect.value) passwordInput.value = '';
        _pwClearedFor = '';
        if (nameSelect.value) (codeMode.firstBox() ?? passwordInput).focus();
    });

    let _failCount   = 0;       // credential failures in a row by `_failFor`, the person they are counted for
    let _failFor     = '';
    /** The 30-second locks after a third failure, by the person who earned each: when it ends. @type {Map<string, number>} */
    const _locks = new Map();
    let _attempting  = false;   // true while an attempt runs, and only then — the lock is `lockHolds`'s
    /** A late answer that signed them in during their retry, held for it (`awaitLateSignIn`). @type {{ name: string, typedPw: string }|null} */
    let _heldLateSignIn = null;
    let _signingIn   = false;   // true ONLY while Firebase auth is genuinely in flight (not lockout)
    let _resetSeq    = 0;       // reset-request sends and changes of person — see the request's click
    // The lockout is a UX measure only: Firebase Auth does the real rate limiting.

    /** Is the person in the card the one locked out, inside the lock's 30 seconds? */
    function lockHolds() { return Date.now() < (_locks.get(nameSelect.value) ?? 0); }

    /**
     * The button as the person now in the card stands: "Try again in 30 seconds" for the lock's holder alone. An
     * attempt in flight owns the button until it settles.
     */
    function showLockFor() {
        if (_signingIn || !_locks.size) return;
        paintLock();
    }
    function paintLock() {
        const held = lockHolds();
        submitBtn.disabled = held;
        if (held) submitBtn.textContent = 'Try again in 30 seconds';
        else setArrowLabel(submitBtn, 'Sign in →');
    }

    /** @param {string} msg @param {HTMLElement|null} [at]  the box it is about */
    function showError(msg, at = null) {
        // Display:none while empty, so NOT the live region: its always-rendered parent is.
        errorEl.classList.add('visible');
        errorEl.textContent = msg;
        markFault(faultBoxes(), 'loginError', at);
    }

    /**
     * Raise the (always visible) reset link's weight for a member visibly stuck. ONLY for a credential failure: a
     * reset fixes nothing about a network or rate-limit one.
     */
    function promptResetRequest() {
        resetBtn?.classList.add('login-reset-request--prompted');
    }

    /**
     * Return the link to its resting state. Called when the person in the card changes, so the click can safely read
     * `nameSelect.value`: the link means "I am the person named above". "Request sent" must not survive a name
     * change, nor the outcome of a send still on its way (`_resetSeq` drops it).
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
     * Write the one outcome line: 'ok' for a receipt, 'fail' for anything the member has to act on. Empty text
     * collapses the box (`:empty`).
     * @param {string} text @param {'ok'|'fail'} [kind]
     */
    function setResetStatus(text, kind) {
        if (!resetStatusEl) return;
        resetStatusEl.textContent = text;
        resetStatusEl.className = 'login-receipt' + (text && kind ? ' login-receipt--' + kind : '');
    }

    resetBtn?.addEventListener('click', async () => {
        const name = nameSelect.value;
        if (!name) { setResetStatus('Choose your name first.', 'fail'); return; }
        // Still the latest thing to have happened to the control? A change of person bumps the count too, so a send
        // that lands after one is never written under the NEW name.
        const seq = ++_resetSeq;
        const hadFocus = document.activeElement === resetBtn;
        const current = () => seq === _resetSeq;
        resetBtn.disabled = true;
        // innerHTML, not textContent: the label carries the spans that place its line break.
        const original = resetBtn.innerHTML;
        resetBtn.textContent = 'Sending…';
        /** @type {(e: any) => boolean} */
        let timedOut = () => false;
        try {
            const [{ requestPasswordReset }, { isFetchTimeout }] = await Promise.all([
                import('./firebase-client.js'), import('./fetch-timeout.js')]);
            timedOut = (e) => isFetchTimeout(e?.cause);
            await requestPasswordReset(name);
            if (!current()) return;
            // Replace the control rather than leave it re-tappable: the request is recorded.
            resetBtn.hidden = true;
            // Hidden, it cannot keep the keyboard focus.
            if (hadFocus && focusStillWith(resetBtn)) (codeMode.firstBox() ?? passwordInput).focus();
            setResetStatus('Request sent. The admin will give you a code to use here, or set your password back to your surname in lowercase. Either way, you then choose a new one. They may not see this until their next shift — you don’t need to ask again. If you need your shifts before then, ask your manager.', 'ok');
        } catch (e) {
            console.warn('[Login] reset request failed:', e);
            if (!current()) return;
            setResetStatus(resetRequestFailureLine(e, timedOut(e)), 'fail');   // a timeout, a 404 and a 503 differ
        } finally {
            // ALWAYS restore, on success too, or a later failure re-reveals a dead "Sending…" button. Not for a stale
            // send: the control is no longer its own.
            if (current()) {
                resetBtn.disabled = false;
                resetBtn.innerHTML = original;
            }
        }
    });

    // Staged reassurance while auth is in flight, so a multi-second wait does not read as a freeze. Calm and
    // non-technical (owner's quiet-app principle).
    /** @type {ReturnType<typeof setTimeout>[]} */
    let _statusTimers = [];
    /** @param {string} msg */
    function setLoginStatus(msg) { setStatus(statusEl, msg); statusEl.classList.toggle('visible', !!msg); }
    function startStatusProgress() {
        setLoginStatus('Checking your sign-in…');
        _statusTimers.push(setTimeout(() => setLoginStatus('Still checking — almost there…'), 1500));
        _statusTimers.push(setTimeout(() => setLoginStatus('Still working — this can happen after an app update or on weak signal.'), 4000));
        _statusTimers.push(setTimeout(() => setLoginStatus(SIGN_IN_SLOW_LINE), AUTH_RESTORE_TIMEOUT_MS));
    }
    function clearStatusProgress() { _statusTimers.forEach(clearTimeout); _statusTimers = []; setLoginStatus(''); }

    /**
     * One more credential failure for `who`, and the 30-second lock at the third. Counted PER PERSON: a newcomer's
     * first mistake is their first. Records only: painting the card is the caller's.
     * @param {string} who
     */
    function countFailureFor(who) {
        if (_failFor !== who) { _failFor = who; _failCount = 0; }
        _failCount++;
        if (_failCount < 3) return;
        _locks.set(who, Date.now() + 30_000);   // nobody locked can fail again, so each lock has the one timer
        setTimeout(() => {
            _locks.delete(who);
            if (_failFor === who) _failCount = 0;   // a newcomer keeps their own streak
            if (!_signingIn) paintLock();           // somebody else's attempt owns the button
        }, 30_000);
    }

    /**
     * A sign-in that succeeded: the card's last state, and the page it opens. Shared by the attempt and a late answer
     * to one the app had ended. @param {string} name
     */
    async function opened(name) {
        _failCount = 0;
        // For a card that stays up after a success (`onSuccess` failing, below).
        resetResetRequest();
        // Confirm success before the page opens, so there is no silent gap.
        clearStatusProgress();
        submitBtn.textContent = `Signed in — opening ${pageLabel}…`;
        try {
            await onSuccess(name);
        } catch (e) {
            // onSuccess CAN reject, which would strand the button on "Signed in — opening …". The session IS saved,
            // so let the user retry.
            console.warn('[Login] onSuccess failed after a successful sign-in:', e);
            clearLoginStart();   // drop the perf marker — a later open must not log an inflated loginTotal
            submitBtn.disabled = false;
            setArrowLabel(submitBtn, 'Sign in →');
            showError('Signed in, but the page couldn’t open — try again.');
        }
    }

    /**
     * An attempt the app ended that answers anyway: if it signed the colleague in, and the card is still up, for
     * them, with nothing else in flight, it opens the page. A newer attempt of theirs that FAILED does not withdraw
     * it, and one answered DURING a retry is held for it (login-core.js → "A LATE ANSWER AFTER A NEWER ATTEMPT"):
     * dropped, it would leave "Password not recognised" over a colleague Firebase had signed in. The marker's hold is
     * released first.
     * @param {string} name @param {string} typedPw @param {Promise<boolean>} late
     */
    function awaitLateSignIn(name, typedPw, late) {
        late.then((named) => { releasePasswordMarker(name, typedPw, named); return named; }).then(async (named) => {
            if (!named || !overlay.isConnected || nameSelect.value !== name) return;
            if (_attempting) { _heldLateSignIn = { name, typedPw }; return; }
            await openOnLateSignIn(name, typedPw);
        }).catch(() => {});
    }

    /**
     * Commit a late answer through `runNamedSignIn`, the one path that writes the session, and open the page. @param
     * {string} name @param {string} typedPw
     */
    async function openOnLateSignIn(name, typedPw) {
        const r = await runNamedSignIn({ ...signInDeps(name, typedPw), ensureNamedSession: async () => true });
        if (!r.ok) { showError(/** @type {string} */ (r.error)); return; }
        errorEl.classList.remove('visible');
        submitBtn.disabled = true;
        await opened(name);
    }

    /**
     * A retry for `name` FAILED: open the page on a held late answer — only while the card still shows them and
     * Firebase still holds their account. Where this device held no session of theirs, that failure has just signed
     * Firebase out (`keepsLocalSession`), and `currentUser` may not say so yet, so the session is asked about as well.
     * Taken either way. @param {string} name @returns {Promise<boolean>} whether it opened the page
     */
    async function openOnHeldLateSignIn(name) {
        const held = _heldLateSignIn;
        _heldLateSignIn = null;
        if (!held || held.name !== name || nameSelect.value !== name || !overlay.isConnected || getSession()?.name !== name || !signedInAs(name)) return false;
        await openOnLateSignIn(name, held.typedPw);
        return true;
    }

    /**
     * Keep the card still while something of its is in flight: the pickers, the Back link and the guide link, so neither
     * a mid-submit tap nor a pick can strand somebody half signed in.
     * @param {boolean} on
     */
    function setUnderWay(on) {
        _signingIn = on;
        setPickersInert(on);
        backLink.classList.toggle('login-back--busy', on);
        for (const link of [backLink, overlay.querySelector('.login-about-link')]) {
            if (on) link?.setAttribute('aria-disabled', 'true'); else link?.removeAttribute('aria-disabled');
        }
    }

    const codeMode = wireCodeMode({
        overlay,
        person: () => ({ grade: gradeSelect.value, name: nameSelect.value }),
        triggers: { grade: gradeTrigger, name: nameTrigger },
        busy: () => _attempting || _signingIn,
        hold: setUnderWay,
        say: setLoginStatus,
        offerAsk: () => { resetResetRequest(); promptResetRequest(); },
        // The password has just been set, so a lock earned with the old one has nothing left to protect.
        signIn: async (name, password, sure) => {
            _locks.delete(name);
            if (_failFor === name) _failCount = 0;
            passwordInput.value = password;
            const failed = await attempt();
            if (!failed || !overlay.isConnected || nameSelect.value !== name) return failed;
            if (sure || failed === 'storage') {
                setResetStatus('Your new password is set, so use it from now on.', 'ok');
                if (focusStillWith(submitBtn)) submitBtn.focus();   // the button that sent the code has gone
            } else {   // the code's face says how it went; a password nobody typed here is not called wrong here
                passwordInput.value = '';
                errorEl.classList.remove('visible');
                markFault(faultBoxes(), 'loginError');
            }
            return failed;
        },
    });

    /** @returns {Promise<string>} '' once it opened the page, else why not: `runNamedSignIn`'s kind, `other` for one turned away at once */
    async function attempt() {
        if (_attempting || lockHolds()) return 'other';
        _attempting = true;
        let repaintForCard = false;   // set when an attempt settles for somebody no longer in the card
        try {
            const name = nameSelect.value;
            usernameInput.value = name;   // a preset name is set in code and raises no change event
            // The RAW typed password, NOT normalised or trimmed: Firebase is the authority, and the gated surname
            // fallback is applied inside ensureFirebaseSession (credentialCandidatesFor).
            const typedPw = passwordInput.value;
            errorEl.classList.remove('visible');
            markFault(faultBoxes(), 'loginError');

            if (!gradeSelect.value)   { showError('Choose your grade first.', gradeTrigger()); gradeTrigger()?.focus(); return 'other'; }
            if (!name)                { showError('Choose your name first.', nameTrigger()); nameTrigger()?.focus(); return 'other'; }
            if (!typedPw.trim())      { showError('Enter your password.', passwordInput); passwordInput.focus(); return 'other'; }

            lsSet(GRADE_KEY, gradeSelect.value);
            // Visible in-progress state: the button must not look idle and swallow taps.
            const hadFocus = document.activeElement === submitBtn;   // a disabled button lets go of the keyboard
            submitBtn.disabled = true;
            submitBtn.textContent = 'Signing in…';
            setUnderWay(true);
            startStatusProgress();
            // Start the login-to-usable timer, read once on the destination page (perf-reporter.js).
            markLoginStart();

            holdPasswordMarker(name, typedPw);   // before Firebase can announce anybody (login-core.js says why)
            const _result = await runNamedSignIn(signInDeps(name, typedPw)).catch((e) => { releasePasswordMarker(name, typedPw, false); throw e; });
            if (_result.ok || !_result.late) releasePasswordMarker(name, typedPw, _result.ok);   // a late answer releases its own
            if (!_result.ok) {
                clearStatusProgress();
                clearLoginStart();   // failed sign-in — drop the timer so a later load can't log a stale time
                // The late answer is waited for FIRST: it holds the set-password marker, so returning earlier would
                // let the hold outlive the page.
                if (_result.late) awaitLateSignIn(name, typedPw, _result.late);
                if (await openOnHeldLateSignIn(name)) return '';   // an earlier attempt of theirs signed them in meanwhile
                const kind = _result.kind ?? 'other';
                // A pick from a sheet already closing when Enter was pressed can still land. Then this failure is the
                // EARLIER person's: counted for them, and nothing of it painted in front of somebody else.
                if (nameSelect.value !== name) {
                    if (kind === 'credential') countFailureFor(name);
                    submitBtn.disabled = false;
                    setArrowLabel(submitBtn, 'Sign in →');
                    repaintForCard = true;   // once `_signingIn` is down
                    return kind;
                }
                // The lockout is ONLY for a genuine wrong password, never a connectivity problem or `'other'`, which
                // no password could fix.
                if (kind === 'credential') {
                    countFailureFor(name);
                    // From the SECOND failure: the first is the mistype case, whose remedy is to try again.
                    if (_failCount >= 2) promptResetRequest();
                    if (_failCount >= 3) {
                        submitBtn.disabled = true;
                        submitBtn.textContent = 'Try again in 30 seconds';
                        showError(/** @type {string} */ (_result.error), passwordInput);
                        passwordInput.value = '';
                        passwordInput.focus();
                        return kind;
                    }
                    passwordInput.value = '';
                    passwordInput.focus();
                }
                submitBtn.disabled = false;
                setArrowLabel(submitBtn, 'Sign in →');
                if (hadFocus && focusStillWith(submitBtn)) submitBtn.focus();   // to try again; a wrong password went to its box
                showError(/** @type {string} */ (_result.error), kind === 'credential' ? passwordInput : null);
                return kind;
            }
            _heldLateSignIn = null;   // this attempt signed them in itself
            await opened(name);
            return '';
        } finally {
            // Release the mutex every time — not latched for the 30-second lock, which would keep the NEXT person out
            // too. No handler may also reset `_attempting`: an early-returned call would clear it mid-flight and let
            // a concurrent attempt start.
            _attempting = false;
            // An UNEXPECTED throw would leave the button stuck; every intended exit has changed its text already.
            if (submitBtn.textContent === 'Signing in…') {
                submitBtn.disabled = false;
                setArrowLabel(submitBtn, 'Sign in →');
            }
            setUnderWay(false);
            if (repaintForCard) showLockFor();
            clearStatusProgress();   // no progress timer outlives an attempt
        }
    }

    // Gated on `_signingIn`, NOT submitBtn.disabled, so a 30s lockout still lets the user leave. The same guard
    // covers the caller's alternative: switching cards mid-submit would tear this one down under a sign-in that may
    // then succeed.
    backLink.addEventListener('click', e => {
        if (_signingIn) { e.preventDefault(); return; }
        if (alternative && !leadBtn) alternative.onSelect();
    });
    leadBtn?.addEventListener('click', () => { if (!_signingIn) alternative?.onSelect(); });
    // The guide link is a second way OFF this card, so it takes the same guard.
    overlay.querySelector('.login-about-link')?.addEventListener('click', e => { if (_signingIn) e.preventDefault(); });

    // One route in, for both the button and Enter. Never navigates: `action="#"` exists for the password manager.
    /** @type {HTMLFormElement} */ (overlay.querySelector('#loginForm')).addEventListener('submit', e => {
        e.preventDefault();
        attempt().catch(() => {});   // attempt() shows and logs its own failures; this only stops an unhandled rejection
    });
}
