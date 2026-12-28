// @ts-check
/**
 * password-force.js — the MANDATORY "set your own password" overlay (AUTH_AND_SESSIONS.md → "The forced password
 * overlay"): compelling an un-migrated member to replace their surname password. Injects its own markup. Not the
 * rules (`validateNewPassword`, auth-identity.js), the save sequence (own-password.js) or the admin reset.
 *
 * ── WHY IT IS SAFE TO BLOCK ── (a dismissible nudge migrated almost nobody)
 *  1. **The roster is not behind this on a sub-page**: the Calendar still shows their shifts. On the Calendar itself,
 *     property 3 keeps it from being a lockout.
 *  2. **It fails open BEFORE showing**: a slow or failed `getPasswordStatus`, a non-`named` identity, or a member
 *     this device knows has their own password → it does not appear, and tries next open.
 *  3. **It fails open AFTER showing too**: on any failure typing cannot fix (`too-many-requests`, network, a
 *     TIMEOUT), and after three failed attempts of any kind, "Continue for now" appears; it stamps nothing, so they
 *     are asked again next open. A HANG is not a rejection — `SAVE_TIMEOUT_MS` (own-password.js) converts it. When
 *     adding any await inside the overlay, time-box it or this property is void.
 *
 * ── WHEN IT ASKS: AFTER A SIGN-IN, AND ON AN ORDINARY OPEN ── The installed app stays signed in, and the owner's
 * condition was "you should still be made to reset the surname password" (owner decision). So it also asks on an
 * ordinary open, for a member this device has not seen confirmed as having their own password
 * (`PW_OWN_KNOWN_PREFIX`), asking for the current password from the start (`askCurrent`).
 *
 * ── WHY IT IS LOGIN-GATED: THE SIGN-IN MARKER ── A one-shot `myb_pw_force_pending_<member>`, written as a typed
 * sign-in starts (login-core.js), says the sign-in was RECENT, so `updatePassword` needs no old password (else
 * `requires-recent-login` asks for it). It is consumed EVEN WHEN not shown, so it never resurfaces on a later load as
 * a sign-in.
 *
 * ── THE SURNAME, TYPED, IS THE PROOF ── a sign-in the surname opened is on the surname, whatever `passwordStatus`
 * says: a phone re-sends an unanswered "I chose my own" note at its next sign-in, dated then, so after a reset the
 * record can say "own" of a surname. The marker says which it was (`PW_FORCE_ASK`), and the member is asked; the
 * password they choose puts the record right too.
 *
 * ── THE CALENDAR RUNS IT TOO ── after a `named` grant, passing `ensureNamedSession` as `ready`: its boot confirms an
 * identity without feeding the auth store, so the gate would otherwise refuse after the marker was consumed, and the
 * member would never be asked.
 */

import { lsGet, lsSet, lsDel } from './ls.js';
import { PW_FORCE_PENDING_PREFIX } from './storage-keys.js';
import { CONFIG } from './roster-data.js';
import { getPasswordStatus, changeOwnPassword, reauthenticateWithPassword } from './firebase-client.js';
import { trackBackgroundWrite } from './claim-retry.js';
import { runPasswordSave } from './own-password.js';
import { isPasswordMigrated, PW_FORCE_ASK, validateNewPassword, MIN_PASSWORD_LENGTH, newPasswordProblemField, passwordChangeFailure, PASSWORD_UNCONFIRMED } from './auth-identity.js';
import { getAuthSnapshot } from './auth-state.js';
import { lockBodyScroll, unlockBodyScroll, holdPageBehind } from './overlay.js';
import { markFault, setArrowLabel } from './status-text.js';

/**
 * "This device has seen the server say `<member>` has their own password": spares members who have moved on a read
 * every open. A sign-in deletes it, because a reset ends in one.
 */
const PW_OWN_KNOWN_PREFIX = 'myb_pw_own_known_';

/** How long to wait for the `passwordStatus` read before giving up for this login. */
const STATUS_READ_TIMEOUT_MS = 4000;

/** Failed save attempts before the escape hatch appears regardless of the error. */
const ESCAPE_AFTER_FAILURES = 3;


/**
 * PURE gate decision. All four conditions are load-bearing:
 *  · `flagOn` — CONFIG.FORCE_PASSWORD_SET, the one-line kill switch.
 *  · `occasion` — a confirmed sign-in, or an ordinary open; never anything else.
 *  · `authStatus` — exactly `'named'`, NOT "an auth user exists": on paycalc (`soft`) a member can be locally signed
 *    in with a FAILED Firebase session, where `updatePassword` cannot succeed and a hard block would trap them.
 *  · `!migrated` — nothing to compel once they have their own password.
 * @param {{ flagOn: boolean, occasion: 'sign-in'|'open'|null, authStatus: string, migrated: boolean }} input
 * @returns {boolean}
 */
export function shouldForcePasswordSet({ flagOn, occasion, authStatus, migrated }) {
    if (!flagOn) return false;
    if (occasion !== 'sign-in' && occasion !== 'open') return false;
    if (authStatus !== 'named') return false;
    return !migrated;
}

/** Built afresh for each showing: a closed one still holds the last showing's typed words and its listeners. */
function _mount() {
    document.getElementById('pwForceOverlay')?.remove();
    const el = document.createElement('div');
    el.id = 'pwForceOverlay';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', 'Set your own password');
    // No ✕, no backdrop-close, no Escape handler — mandatory by construction. A deliberate exception to
    // createLightbox (CLAUDE.md): every dismissal path it provides is one this overlay must not have.
    // "IF you haven't chosen your own": it also opens when the server has lost the record, and must not tell somebody
    // with their own password that it is their surname.
    // THE FORM IS FOR THE PASSWORD MANAGER, as the sign-in card's is (login-markup.js): never submitted anywhere, no
    // submit button, and the escape sits outside it.
    el.innerHTML = `
        <div id="pwForceContent">
            <img src="icon-v2-192.png" alt="" aria-hidden="true">
            <div class="login-app-name">Set your own password</div>
            <div class="login-subtitle">If you haven’t chosen your own password yet, it is your surname, which anyone who knows your name could guess. Choose one only you know — you’ll need it the next time you sign in on any device.</div>
            <form id="pwfForm" class="login-form" action="#" method="post" novalidate>
            <input type="text" id="pwfUsername" name="username" class="visually-hidden" autocomplete="username" tabindex="-1" aria-hidden="true" readonly>
            <div class="login-field">
                <label for="pwfNew">New password</label>
                <div class="login-pw-wrap">
                    <input type="password" id="pwfNew" autocomplete="new-password" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="next" aria-describedby="pwfNewHint">
                    <button type="button" id="pwfToggle" class="login-pw-toggle" aria-label="Show passwords">Show</button>
                </div>
                <div class="login-hint" id="pwfNewHint">At least ${MIN_PASSWORD_LENGTH} characters, and not your surname — even with numbers added. It replaces your old password everywhere you sign in.</div>
            </div>
            <div class="login-field">
                <label for="pwfConfirm">Confirm new password</label>
                <input type="password" id="pwfConfirm" autocomplete="new-password" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="go">
            </div>
            <div class="login-field" id="pwfCurrentWrap" hidden>
                <label for="pwfCurrent">Current password</label>
                <input type="password" id="pwfCurrent" autocomplete="current-password" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="go">
                <div class="login-hint">Your surname, unless you’ve set your own since the admin last reset it.</div>
            </div>
            <div aria-live="polite"><div id="pwfError" class="login-error"></div></div>
            <button type="button" id="pwfSave">Set password <span aria-hidden="true">→</span></button>
            </form>
            <button type="button" id="pwfEscape" class="pwf-escape" hidden>Continue for now</button>
        </div>`;
    document.body.appendChild(el);
    return el;
}

/**
 * Could the set-password step have anything to do for this member on this load? Local storage only, so the Calendar
 * can skip the session step for a member who has moved on.
 * @param {string} member @returns {boolean}
 */
export function passwordStepMayBeDue(member) {
    return !!lsGet(PW_FORCE_PENDING_PREFIX + member) || !lsGet(PW_OWN_KNOWN_PREFIX + member);
}

/**
 * Show the mandatory overlay and resolve when it closes (set or escaped). @param {string} member @param {{
 * askCurrent?: boolean }} [opts] @returns {Promise<void>}
 */
function _show(member, { askCurrent = false } = {}) {
    const overlay  = _mount();
    const newEl    = /** @type {HTMLInputElement} */ (document.getElementById('pwfNew'));
    const confEl   = /** @type {HTMLInputElement} */ (document.getElementById('pwfConfirm'));
    const curWrap  = /** @type {HTMLElement} */ (document.getElementById('pwfCurrentWrap'));
    const curEl    = /** @type {HTMLInputElement} */ (document.getElementById('pwfCurrent'));
    const toggle   = /** @type {HTMLButtonElement} */ (document.getElementById('pwfToggle'));
    const errorEl  = /** @type {HTMLElement} */ (document.getElementById('pwfError'));
    const saveBtn  = /** @type {HTMLButtonElement} */ (document.getElementById('pwfSave'));
    const escBtn   = /** @type {HTMLButtonElement} */ (document.getElementById('pwfEscape'));
    const form     = /** @type {HTMLFormElement|null} */ (document.getElementById('pwfForm'));
    const userEl   = /** @type {HTMLInputElement|null} */ (document.getElementById('pwfUsername'));
    // For the password manager: the roster name the sign-in card files it under.
    if (userEl) userEl.value = member;
    // On an ordinary open the last sign-in may be weeks old: ask for the current password from the start rather than
    // after a refusal.
    if (askCurrent) showCurrent();
    /** The last box to fill, so Confirm's key says Next, and does it (`keydown`, below). */
    function showCurrent() {
        curWrap.hidden = false;
        confEl.setAttribute('enterkeyhint', 'next');
    }

    // Hide a login overlay still mounted behind from assistive tech.
    const loginOverlay = document.getElementById('loginOverlay');
    loginOverlay?.setAttribute('aria-hidden', 'true');

    return /** @type {Promise<void>} */ (new Promise(resolve => {
        let failures = 0;
        /** True while a password write has passed its deadline but may still be in flight. */
        let _indeterminate = false;
        /** The new password no answer came back for (own-password.js). @type {{ next: string|null }} */
        const unanswered = { next: null };
        let closed   = false;
        let letPageBack = () => {};

        function close() {
            if (closed) return;                 // lockBodyScroll is depth-counted — unlock exactly once
            closed = true;
            loginOverlay?.removeAttribute('aria-hidden');
            overlay.classList.remove('visible');
            letPageBack();
            unlockBodyScroll();
            resolve();
        }

        /** Reveal the escape hatch — see property 3 in the header. Never stamps anything. */
        function offerEscape() {
            escBtn.hidden = false;
        }

        // `.visible` is NOT decoration: shared-login.css shows only `.login-error.visible`, so textContent alone
        // leaves the message INVISIBLE, and a test asserting textContent passes right through that. Display:none
        // while empty, so NOT the live region: its always-rendered parent is.
        const setError = (/** @type {string} */ msg, /** @type {HTMLElement|null} */ at = null) => {
            errorEl.classList.toggle('visible', !!msg);
            errorEl.textContent = msg;
            markFault([newEl, confEl, curEl], 'pwfError', at);
        };

        // NEVER SUBMITTED ANYWHERE, AND A SUBMIT NEVER CLOSES IT: the form is for the password manager.
        form?.addEventListener('submit', e => e.preventDefault());

        // The Go key is wired explicitly, because the form deliberately has no submit button; it is submitted only
        // once the write is CONFIRMED. FROM THE FIELDS ONLY: on the whole overlay it would also catch Enter on
        // "Continue for now" and re-submit the write (property 3). The key does what the keyboard LABELS it: "next"
        // moves on, "go" saves.
        overlay.addEventListener('keydown', e => {
            // Not the Enter that confirms an input method's composition.
            if (e.key !== 'Enter' || e.isComposing || saveBtn.disabled || ![newEl, confEl, curEl].includes(/** @type {any} */ (e.target))) return;
            e.preventDefault();
            const next = e.target === newEl ? confEl : e.target === confEl && !curWrap.hidden && !curEl.value ? curEl : null;
            if (next) next.focus(); else saveBtn.click();
        });

        // A plain button, not a toggle (login-overlay.js `setPasswordShown` says why).
        toggle.addEventListener('click', () => {
            const show = newEl.type === 'password';
            newEl.type = confEl.type = show ? 'text' : 'password';
            toggle.textContent = show ? 'Hide' : 'Show';
            toggle.setAttribute('aria-label', show ? 'Hide passwords' : 'Show passwords');
        });

        escBtn.addEventListener('click', close);

        saveBtn.addEventListener('click', async () => {
            setError('');
            const next    = newEl.value.trim();
            const confirm = confEl.value.trim();
            const invalid = validateNewPassword(member, next, confirm);
            if (invalid) {
                const at = newPasswordProblemField(next, confirm) === 'confirm' ? confEl : newEl;
                setError(invalid, at);
                at.focus();
                return;
            }
            const startFocus = document.activeElement;   // for the caret, in `finally`
            saveBtn.disabled = true;
            saveBtn.textContent = 'Saving…';
            holdFields(true);
            /** @type {HTMLElement|null} */
            let refocus = null;
            try {
                // Re-authenticates first only if the current-password field is showing. The WRITE is timed alone and
                // may come back PENDING — "we don't know", never "it failed" — and it is COUNTED while it runs, so a
                // release's reload waits for it.
                const res = await runPasswordSave({ member, current: curWrap.hidden ? null : curEl.value, next,
                    reauthenticate: reauthenticateWithPassword, change: changeOwnPassword, track: trackBackgroundWrite, unanswered });
                if (res.status === 'pending') { onIndeterminate(res.settled); return; }
                // The password IS changed. A missing migration stamp is never a failure — do not re-prompt.
                if (res.status === 'ok') { onWriteConfirmed(); return; }
                failures++;
                const reauthed = res.reauthed;
                const code = /** @type {any} */ (res.error)?.code || '';
                if (code === 'auth/requires-recent-login') {
                    // Not recent enough after all: ask for the current password rather than dead-ending.
                    showCurrent();
                    setError('For your security, confirm your current password as well.', curEl);
                    refocus = curEl;
                } else {
                    // The ladder Settings → Password reads too.
                    const f = passwordChangeFailure(code, reauthed);
                    refocus = f.focus === 'current' ? curEl : f.focus === 'new' ? newEl : null;
                    setError(f.message, refocus);
                    // A rate limit or a hang cannot be typed past, so the member must not be trapped behind either.
                    if (f.escape) offerEscape();
                }
                if (failures >= ESCAPE_AFTER_FAILURES) offerEscape();
                // No field to point at: the way out if one is offered, else Save — never nowhere.
                refocus ??= escBtn.hidden ? saveBtn : escBtn;
            } finally {
                // NOT re-enabled after an indeterminate write: a second save racing one that may still land would
                // re-authenticate with a password already replaced. onIndeterminate owns the button.
                if (!_indeterminate) {
                    saveBtn.disabled = false;
                    setArrowLabel(saveBtn, 'Set password →');
                    holdFields(false);
                }
                // Only where the member left it: a field they have moved to keeps them.
                const here = document.activeElement;
                if (refocus && (here === startFocus || here === saveBtn || here === document.body || !here)) refocus.focus();
            }
        });

        /**
         * Hold the three boxes while a save is out: a correction typed meanwhile would be filed by the password
         * manager as a password the account never had. Read-only, not disabled, so they still go with that submit.
         * @param {boolean} on
         */
        function holdFields(on) { for (const el of [curEl, newEl, confEl]) if (el) el.readOnly = on; }

        /** Shared by the in-time and the LATE success paths. */
        function onWriteConfirmed() {
            lsSet(PW_OWN_KNOWN_PREFIX + member, '1');
            // Only now tell the password manager, through the form it watches and before the overlay closes: a
            // refused write must never leave Keychain holding a password the account does not have.
            form?.requestSubmit();
            // Let the host page refresh anything showing migration state (Settings' Password card).
            document.dispatchEvent(new CustomEvent('myb:password-set'));
            close();
        }

        /**
         * The write passed its deadline but is STILL RUNNING: say we do not know, and keep watching. The member is
         * told to KEEP the new password and try it first, safe under both outcomes. The escape is offered at once: a
         * compulsory overlay must never hold someone on an outcome nobody can resolve.
         * @param {Promise<{status:string, error?:any}>} settled
         */
        function onIndeterminate(settled) {
            _indeterminate = true;
            saveBtn.disabled = true;                 // no racing second write
            saveBtn.textContent = 'Still saving…';
            setError(PASSWORD_UNCONFIRMED);
            offerEscape();
            // Save is held, so the keyboard goes to the way out, unless the member has moved on.
            const here = document.activeElement;
            if (!here || here === document.body || here === saveBtn) escBtn.focus();
            settled.then(late => {
                // "Continue for now" only hides this step, so a late success is still recorded.
                if (late.status === 'ok') {
                    _indeterminate = false;
                    onWriteConfirmed();              // it landed after all — finish normally
                    return;
                }
                // It answered, so a retry is safe, and they get the real reason.
                _indeterminate = false;
                saveBtn.disabled = false;
                setArrowLabel(saveBtn, 'Set password →');
                holdFields(false);
                setError(passwordChangeFailure(late.error?.code ?? '', true).message);
            });
        }

        // Its own focus trap, not overlay.js's: the focusable set CHANGES at runtime here, so it is recomputed on
        // each Tab.
        overlay.addEventListener('keydown', e => {
            if (e.key !== 'Tab') return;
            // `tabindex="-1"` is out: the hidden username field is laid out (clipped, not display:none), so it would
            // be the trap's FIRST stop and Shift+Tab from New password would leave the overlay.
            const focusable = /** @type {HTMLElement[]} */ (Array.from(overlay.querySelectorAll(
                'button:not([disabled]), input:not([tabindex="-1"])',
            ))).filter(el => !el.closest('[hidden]') && !el.hasAttribute('hidden') && el.offsetParent !== null);
            if (!focusable.length) return;
            const first = focusable[0], last = focusable[focusable.length - 1];
            if (e.shiftKey && document.activeElement === first)  { e.preventDefault(); last.focus(); }
            if (!e.shiftKey && document.activeElement === last)  { e.preventDefault(); first.focus(); }
        });

        lockBodyScroll();
        overlay.classList.add('visible');
        letPageBack = holdPageBehind(overlay);
        // Focus SYNCHRONOUSLY: a deferring timer would yank focus back to the first input mid-typing.
        if (!overlay.contains(document.activeElement)) newEl.focus();
    }));
}

/**
 * Compel a member still on the surname to set their own password: after a confirmed sign-in, and on an ordinary open
 * unless this device has seen the server confirm their own (owner decision). Fire-and-forget; never awaited on the
 * login path.
 * @param {string|null|undefined} member
 * @param {{ ready?: Promise<any> }} [opts]  `ready` resolves once the Firebase session is settled. Named pages call
 *   this as they open and pass `sessionReady`, so the marker is spent at once; the Calendar passes its own
 *   `ensureNamedSession` (header); paycalc calls it after auth and passes nothing. Timed, so a barrier that never
 *   resolves degrades to "don't show".
 * @returns {Promise<boolean>} whether the overlay was shown. It settles only once the overlay has closed (or was
 *   never shown), so the Calendar and the Pay Calculator queue their notices behind it.
 */
export async function initPasswordForce(member, { ready } = {}) {
    if (!member) return false;
    const pendingKey = PW_FORCE_PENDING_PREFIX + member;
    const knownKey = PW_OWN_KNOWN_PREFIX + member;
    const marker = lsGet(pendingKey), afterSignIn = !!marker;
    // One-shot: consume BEFORE any await. A sign-in also forgets what this device knew, before the read: a reset ends
    // in a sign-in on the surname, and if that read then failed the old "own password" would skip every later open
    // for good.
    if (afterSignIn) { lsDel(pendingKey); lsDel(knownKey); }
    // Checked AFTER consuming the marker, deliberately: checked first, a flag-OFF deployment would leave markers
    // behind, and every one of those members would be ambushed the day the flag went on.
    if (!CONFIG.FORCE_PASSWORD_SET) return false;
    // Only a member not known to have their own password pays a read.
    if (!afterSignIn && lsGet(knownKey)) return false;

    if (ready) {
        try {
            await Promise.race([
                ready,
                new Promise(res => setTimeout(res, STATUS_READ_TIMEOUT_MS)),
            ]);
        } catch { /* a rejected barrier is just "not settled" — the identity check below decides */ }
    }
    // Checked after the barrier, so the store reflects the terminal state, not the in-flight one.
    const authStatus = getAuthSnapshot().status;

    /** @type {any} */
    let status;
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let readTimer;
    try {
        status = await Promise.race([
            // Never this device's offline copy: it can say "surname" after a change made on another device.
            getPasswordStatus(member, { refuseCached: true }),
            new Promise((_, reject) => { readTimer = setTimeout(() => reject(new Error('passwordStatus read timed out')), STATUS_READ_TIMEOUT_MS); }),
        ]);
    } catch {
        return false;      // fail open: never block on a read we couldn't complete
    } finally {
        clearTimeout(readTimer);
    }

    // The password just TYPED outranks the record (header: "THE SURNAME, TYPED, IS THE PROOF").
    const migrated = marker !== PW_FORCE_ASK && isPasswordMigrated(status);
    // What the server said, kept for the next open. Only a sign-in forgets it (above), so nothing is held here when it says no.
    if (migrated) lsSet(knownKey, '1');
    if (!shouldForcePasswordSet({
        flagOn:     CONFIG.FORCE_PASSWORD_SET,
        occasion:   afterSignIn ? 'sign-in' : 'open',
        authStatus,
        migrated,
    })) return false;
    // Up already: they are being asked, and a second showing would take what they have typed.
    if (document.getElementById('pwForceOverlay')?.classList.contains('visible')) return false;

    try {
        // NOTE for whoever adds a second post-login overlay: anything that must happen when this one OPENS has to
        // fire before this await. It settles only when the member CLOSES the overlay, and people navigate away from a
        // modal with no ✕, so "on close" never runs for them.
        await _show(member, { askCurrent: !afterSignIn });
    } catch (e) {
        console.warn('[Auth] forced password overlay failed to run:', e);
        return false;
    }
    return true;
}
