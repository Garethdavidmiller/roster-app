// @ts-check
/**
 * settings-password-card.js — the Settings page's Password card (AUTH_AND_SESSIONS.md → "Chosen passwords"): one
 * subject with its own reads, form and save.
 *
 * The rules a member is held to are not here: the new password's validity is `validateNewPassword` (auth-identity.js,
 * shared with the forced change), the save's sequence and deadline are `runPasswordSave` (own-password.js), and "has
 * this member set their own password" is `isPasswordMigrated`.
 */

import { getPasswordStatus, reauthenticateWithPassword, changeOwnPassword, withClaimRetry } from './firebase-client.js';
import { isPasswordMigrated, validateNewPassword, newPasswordProblemField, passwordChangeFailure, PASSWORD_UNCONFIRMED } from './auth-identity.js';
import { sessionReady } from './session.js';
import { initCardCollapse } from './overlay.js';
import { setStatus, markFault } from './status-text.js';
import { runPasswordSave } from './own-password.js';
import { reportWork } from './unsaved-work.js';
import { trackBackgroundWrite, isAccessFailure, failureAdvice } from './claim-retry.js';

/**
 * True from a password save's first step until its outcome is known: a release's reload must never land between the
 * re-auth and the update. Reported to the page (unsaved-work.js), because the re-authentication writes nothing, so
 * `writesInFlight` (slow-save.js) cannot see it.
 */
let _passwordSaving = false;

/** Is anything typed in the card's three boxes? An update's reload would take it without a word. @returns {boolean} */
export const passwordTyped = () => ['pwCurrent', 'pwNew', 'pwConfirm']
    .some(id => !!/** @type {HTMLInputElement|null} */ (document.getElementById(id))?.value);

/**
 * Wire the Password card: the migration status (chip, nudge, the settled state behind its door) and the
 * change-password form.
 * @param {object} deps
 * @param {string|null} deps.member the signed-in member — whose password this card changes
 * @param {(id: string, state: import('./settings-status.js').CardState, chip?: string) => void} deps.reportSetting
 *   every path, a missing form included, must report, or the summary waits on "Checking…" for good
 * @param {Record<string, { setOpen(open: boolean): void }>} deps.cardHandles the page's collapse handles; this card
 *   adds its own, so a report can open it
 * @returns {(() => void)|undefined} read the status again, for a page whose first read failed
 */
export function initPasswordCard({ member, reportSetting, cardHandles }) {
    const curEl   = /** @type {HTMLInputElement|null} */ (document.getElementById('pwCurrent'));
    const newEl   = /** @type {HTMLInputElement|null} */ (document.getElementById('pwNew'));
    const confEl  = /** @type {HTMLInputElement|null} */ (document.getElementById('pwConfirm'));
    const saveBtn = /** @type {HTMLButtonElement|null} */ (document.getElementById('pwSaveBtn'));
    const feedback = document.getElementById('pwFeedback');
    const nudge   = document.getElementById('passwordNudge');
    // A missing form must not silence the summary.
    if (!curEl || !newEl || !confEl || !saveBtn || !feedback) { reportSetting('password', 'error', 'Couldn’t check'); return; }
    cardHandles['password'] = initCardCollapse('passwordToggleHeader', 'passwordBody', 'passwordChevron');
    reportWork('your new password', () => (_passwordSaving ? 'saving' : null));

    // ONE reveal control for all THREE fields (owner): a labelled checkbox states which of its two positions it is
    // in, and reaches Current as well, where a mistyped password most often comes from.
    const pwShow = /** @type {HTMLInputElement|null} */ (document.getElementById('pwShowAll'));
    /** @param {boolean} reveal */
    const setRevealed = (reveal) => {
        curEl.type = newEl.type = confEl.type = reveal ? 'text' : 'password';
        if (pwShow) pwShow.checked = reveal;
    };
    pwShow?.addEventListener('change', () => setRevealed(!!pwShow.checked));

    // The two halves of the card body, and the latch that keeps the form open once opened.
    const settled   = document.getElementById('pwSettled');
    const form      = /** @type {HTMLFormElement|null} */ (document.getElementById('pwForm'));
    const changeBtn = document.getElementById('pwChangeBtn');
    const cancelBtn = /** @type {HTMLButtonElement|null} */ (document.getElementById('pwCancelBtn'));
    let _pwFormOpened = false;
    changeBtn?.addEventListener('click', () => {
        _pwFormOpened = true;
        setFeedback('');   // the last change's "✓", which would stand under three empty boxes
        if (settled) settled.hidden = true;
        if (form)    form.hidden    = false;
        if (cancelBtn) cancelBtn.hidden = false;
        curEl.focus();
    });
    // CANCEL PUTS THE SETTLED STATE BACK. Offered only on that path; it takes what was typed with it and re-masks,
    // for the next person on a shared device, and waits out a save.
    cancelBtn?.addEventListener('click', () => {
        if (_passwordSaving) return;
        _pwFormOpened = false;
        curEl.value = newEl.value = confEl.value = '';
        setRevealed(false);
        setFeedback('');
        cancelBtn.hidden = true;
        if (form)    form.hidden    = true;
        if (settled) settled.hidden = false;
        changeBtn?.focus();
    });
    /**
     * A save is on its way, or no longer. Cancel waits for it, and so do the three boxes: the password SET is the one
     * read at the press, so a correction typed meanwhile would be filed by the password manager (`onWriteConfirmed` →
     * `requestSubmit`) as one the account never had, locking the member out. Read-only, not disabled, so a field
     * neither drops out of that submit nor loses the caret's place. A late answer releases them as it lands
     * (`onIndeterminate`).
     * @param {boolean} on
     */
    const setSaving = (on) => {
        _passwordSaving = on;
        if (cancelBtn) cancelBtn.disabled = on;
        for (const el of [curEl, newEl, confEl]) el.readOnly = on;
    };

    // THE FORM IS FOR THE PASSWORD MANAGER: it files a new password under the username in the SAME form, this
    // member's roster name. Every submit is cancelled, and it is submitted only once a write is CONFIRMED, so a
    // password manager is never offered one the account does not have.
    const userEl = /** @type {HTMLInputElement|null} */ (document.getElementById('pwUsername'));
    if (userEl) userEl.value = member ?? '';
    form?.addEventListener('submit', e => e.preventDefault());
    // The return key does what the keyboard labels it: Next moves on, Done (Confirm's) saves. Never the Enter that
    // accepts an input method's suggestion.
    form?.addEventListener('keydown', e => {
        const next = e.target === curEl ? newEl : e.target === newEl ? confEl : null;
        if (e.key !== 'Enter' || e.isComposing || saveBtn.disabled || (!next && e.target !== confEl)) return;
        e.preventDefault();
        if (next) next.focus(); else saveBtn.click();
    });
    const setFeedback = (/** @type {string} */ msg, /** @type {string} */ state = '', /** @type {HTMLElement|null} */ at = null) => {
        setStatus(feedback, msg);   // a leading ✓ is decoration, not a word to announce (status-text.js)
        feedback.className   = `contact-feedback${state ? ' ' + state : ''}`;
        markFault([curEl, newEl, confEl], 'pwFeedback', at);   // the box the message is about says so too
    };

    // Reflect migration status (header chip and nudge banner). Migrated ⇔ passwordSetAt exists AND is at least as new
    // as any resetAt (AUTH_AND_SESSIONS.md → "Password migration status"). `optimisticMigrated` lets a just-completed
    // save flip the UI without waiting for the serverTimestamp: an immediate cache read returns passwordSetAt:null,
    // which would flash "using surname" under the ✓ message.
    //
    // ── ONLY THE LATEST READ PAINTS, AND A CONFIRMED WRITE IS LATCHED ──
    // The first read can be slower than the one after a change, which is answered from cache, and arriving last it
    // would turn "✓ Password set" back into "Using surname". So only the newest call may paint; and once a password
    // write on this device is confirmed, migrated is held for the page's life: no read made before the write can know
    // about it, and nothing on this page un-sets a password.
    let _statusRead = 0;
    let _writeConfirmed = false;
    let _readSays = '';   // the line a failed read put up; a save's own words are never replaced by a read's
    const sayRead = (/** @type {string} */ msg) => { if (msg !== _readSays && feedback.textContent === _readSays) setFeedback(_readSays = msg, msg ? 'err' : ''); };
    async function refreshStatus(optimisticMigrated = false) {
        // Nothing was learnt, and the summary must be told so rather than wait for ever.
        if (!member) { reportSetting('password', 'error', 'Couldn’t check'); return; }
        if (optimisticMigrated) _writeConfirmed = true;
        const mine = ++_statusRead;
        const paint = (/** @type {boolean} */ migrated) => {
            // Every path into `paint(true)` is real evidence: the server says migrated, or a password write on THIS
            // device just succeeded. Nothing paints migrated on a guess.
            if (nudge) {
                nudge.hidden = migrated;
                // Never "still": after an admin reset, the surname is the password AGAIN.
                if (!migrated) nudge.textContent =
                    'Your password is your surname, which anyone who knows your name could guess. Enter it as your current password, then choose a new one.';
            }
            // THE FORM IS BEHIND A DOOR ONCE THERE IS NOTHING TO FIX (owner): three empty fields read as a form to
            // fill in rather than a setting already right. `_pwFormOpened` makes this ONE-WAY: a later refresh must
            // not fold the form away under someone typing in it.
            if (settled && form) {
                settled.hidden = !migrated || _pwFormOpened;
                form.hidden    = migrated && !_pwFormOpened;
            }
            reportSetting('password', migrated ? 'ok' : 'action',
                migrated ? '✓ Password set' : 'Using surname');
        };
        if (_writeConfirmed) paint(true);
        try {
            // Before auth.currentUser exists the rules reject this owner-only read, which would blank the chip.
            await sessionReady;
            const st = await withClaimRetry(() => getPasswordStatus(member));   // a stale token, refreshed once
            if (mine !== _statusRead) return;   // a newer read was asked for: its answer is the one
            sayRead('');
            paint(isPasswordMigrated(st) || _writeConfirmed);
        } catch (err) {
            if (mine !== _statusRead || _writeConfirmed) return;
            // Leave the nudge as it is, but the SUMMARY must hear about it, or "✓ You’re all set" could appear over a
            // password status nobody actually read. The card opens on it, so it says why.
            sayRead(`Couldn’t check whether you have set your own password — ${isAccessFailure(err) ? failureAdvice(err) : 'check your connection.'}`);
            reportSetting('password', 'error', 'Couldn’t check');
        }
    }
    refreshStatus();
    // The forced overlay (password-force.js) can change the password AFTER this card read passwordStatus. Optimistic,
    // because the serverTimestamp hasn't resolved yet.
    document.addEventListener('myb:password-set', () => refreshStatus(true));

    /** A password write has passed its deadline but may still be in flight. */
    let _pwIndeterminate = false;
    /** The new password no answer came back for (own-password.js). @type {{ next: string|null }} */
    const unanswered = { next: null };

    /**
     * The write completed, in time or late.
     * @param {any} res the changeOwnPassword result ({ stamp }): the password HAS changed
     */
    const onWriteConfirmed = (res) => {
        // Only now tell the password manager, before the fields clear: earlier, a wrong CURRENT password would leave
        // Keychain offering a new password that was never set.
        form?.requestSubmit();
        const done = '✓ Password updated. Use it the next time you sign in.';
        setFeedback(done, 'ok');   // a stamp that then FAILS amends only this line
        // Nothing retries the stamp, so without it the app still believes the surname is in use and the next sign-in
        // may ask for a new password again. The password itself HAS changed.
        res?.stamp?.then((/** @type {boolean} */ ok) => { if (!ok && feedback?.textContent === done)
            setFeedback(`${done} The app couldn’t record the change, so it may ask you to choose a password again.`, 'ok'); });
        curEl.value = newEl.value = confEl.value = '';
        // Re-mask, or the NEXT password typed here, possibly by someone else on a shared device, appears in the
        // clear.
        setRevealed(false);
        // The form folds away on EVERY save, with focus in it, or already dropped to the page by the disabled Save. Left
        // open after a second change, it was three empty boxes whose Cancel took the "✓" away.
        const follow = !!form?.contains(document.activeElement) || document.activeElement === document.body;
        _pwFormOpened = false;
        if (cancelBtn) cancelBtn.hidden = true;
        refreshStatus(true);   // optimistic: show migrated immediately
        if (follow && form?.hidden) changeBtn?.focus();
    };

    /**
     * The write passed its deadline and is still running. Say exactly that, never that it failed: it may be about to
     * succeed, and the member would then be signing in with a password that no longer exists.
     *
     * The fields are deliberately left FILLED: if the write did land, what they typed is now their password, and
     * clearing it would destroy the only copy on screen.
     * @param {Promise<{status:string, value?:any, error?:any}>} settled
     */
    const onIndeterminate = (settled) => {
        _pwIndeterminate = true;
        saveBtn.disabled = true;                  // no racing second write
        saveBtn.textContent = 'Still saving…';
        setFeedback(PASSWORD_UNCONFIRMED, 'err');
        settled.then(late => {
            _pwIndeterminate = false;
            setSaving(false);
            saveBtn.disabled = false; saveBtn.textContent = 'Set password';
            if (late.status === 'ok') onWriteConfirmed(late.value);   // it landed after all
            // Only the change itself can come back late, so the current password was accepted: never "Current
            // password incorrect".
            else setFeedback(passwordChangeFailure(late.error?.code ?? '', true).message, 'err');
        });
    };

    saveBtn.addEventListener('click', async () => {
        if (!member) return;
        const current = curEl.value;
        const next    = newEl.value.trim();
        const confirm = confEl.value.trim();
        if (!current.trim())  { setFeedback('Enter your current password.', 'err', curEl); curEl.focus(); return; }
        // The SHARED validator (auth-identity.js), so this card and the forced overlay can never disagree about what
        // a valid password is.
        const invalid = validateNewPassword(member, next, confirm);
        if (invalid) {
            const at = newPasswordProblemField(next, confirm) === 'confirm' ? confEl : newEl;
            setFeedback(invalid, 'err', at);
            at.focus();
            return;
        }
        // The last attempt's message is never left beside "Saving…".
        setFeedback('');
        const startFocus = document.activeElement;   // see the caret, in `finally`
        saveBtn.disabled = true; saveBtn.textContent = 'Saving…';
        setSaving(true);
        // WHICH stage failed: after reauth succeeded, a failure is NOT "current password wrong".
        let reauthed = false;
        /** Where the caret goes after a refusal — never left on the page. */
        let refocus = /** @type {HTMLElement|null} */ (null);
        try {
            // Wait for the session: an early save could meet a null auth.currentUser ("Not signed in", read as a
            // wrong CORRECT password) or, on a shared device mid-switch, the PREVIOUS member's account.
            await sessionReady;
            // `runPasswordSave` is shared with the forced change; own-password.js says why each call is time-boxed as
            // it is. The write is COUNTED while it runs (`writesInFlight`), so the update reload holds and signing
            // out asks.
            const outcome = await runPasswordSave({ member, current, next,
                reauthenticate: reauthenticateWithPassword, change: changeOwnPassword, track: trackBackgroundWrite, unanswered });
            if (outcome.status === 'pending') { onIndeterminate(outcome.settled); return; }
            if (outcome.status === 'failed')  { reauthed = outcome.reauthed; throw outcome.error; }
            onWriteConfirmed(outcome.value);
        } catch (e) {
            const code = /** @type {{ code?: string }|null|undefined} */ (e)?.code || '';
            refocus = saveBtn;
            // Map by CAUSE and by STAGE. A stale sign-in is this card's own, and only a guard, as it has just
            // re-authenticated: "try again shortly" would send the member to retry something that cannot work.
            if (code === 'auth/requires-recent-login') setFeedback('For your security, sign out and back in, then change your password.', 'err');
            else {
                const f = passwordChangeFailure(code, reauthed);
                const at = f.focus ? (f.focus === 'current' ? curEl : newEl) : null;
                setFeedback(f.message, 'err', at);
                if (at) refocus = at;
            }
        } finally {
            // Not re-enabled while a write may still be in flight: onIndeterminate owns the button until the real
            // outcome arrives.
            if (!_pwIndeterminate) { setSaving(false); saveBtn.disabled = false; saveBtn.textContent = 'Set password'; }
            // A save can wait out the re-auth deadline, and a member who moved on meanwhile keeps their place.
            const here = document.activeElement;
            if (refocus && (here === startFocus || here === saveBtn || here === document.body || !here)) refocus.focus();
        }
    });
    return () => { void refreshStatus(); };
}
