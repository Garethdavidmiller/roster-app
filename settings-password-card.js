// @ts-check
/**
 * settings-password-card.js — the Settings page's Password card (AUTH_AND_SESSIONS.md → "Chosen passwords" —
 * self-service chosen password + migration status).
 *
 * One subject with its own reads, form and save. The coordinator hands it the member, the page's
 * `reportSetting` and the collapse-handle table, and reads back one thing: whether a save is on its way
 * (`passwordSaving`), which holds a release's reload and makes signing out ask first (settings-app.js →
 * `_busy`, `beforeSignOut`).
 *
 * The rules a member is held to are not here: the new password's validity is `validateNewPassword`
 * (auth-identity.js, shared with the forced change), the save's sequence and deadline are `runPasswordSave`
 * (own-password.js), and "has this member set their own password" is `isPasswordMigrated`. This module wires
 * them to the card. Behaviour-tested in e2e/settings.spec.js.
 */

import { getPasswordStatus, reauthenticateWithPassword, changeOwnPassword, withClaimRetry } from './firebase-client.js';
import { isPasswordMigrated, validateNewPassword, newPasswordProblemField, passwordChangeFailure } from './auth-identity.js';
import { sessionReady } from './session.js';
import { initCardCollapse } from './overlay.js';
import { setStatus, markFault } from './status-text.js';
import { trackBackgroundWrite } from './claim-retry.js';
import { runPasswordSave } from './own-password.js';

/** True from a password save's first write until its outcome is known — the two writes (re-auth,
 *  then the update) must never have a release's reload land between them. */
let _passwordSaving = false;

/**
 * Is a password save on its way? True from the re-authentication until the outcome is known. The
 * re-authentication writes nothing, so `writesInFlight` (slow-save.js) cannot see it: the page's
 * reload hold and its sign-out question read this as well.
 * @returns {boolean}
 */
export function passwordSaving() { return _passwordSaving; }

/** Is anything typed in the card's three boxes? A reload for an update would take it without a word. @returns {boolean} */
export const passwordTyped = () => ['pwCurrent', 'pwNew', 'pwConfirm']
    .some(id => !!/** @type {HTMLInputElement|null} */ (document.getElementById(id))?.value);

/**
 * Wire the Password card: the migration status (chip, nudge, the settled state behind its door) and
 * the change-password form.
 *
 * @param {object} deps
 * @param {string|null} deps.member the signed-in member — whose password this card changes
 * @param {(id: string, state: import('./settings-status.js').CardState, chip?: string) => void} deps.reportSetting
 *   the page's report (settings-app.js): every path, a missing form included, must report, or the
 *   summary waits on "Checking…" for good
 * @param {Record<string, { setOpen(open: boolean): void }>} deps.cardHandles the page's collapse handles;
 *   this card adds its own under `'password'`, so a report can open it
 */
export function initPasswordCard({ member, reportSetting, cardHandles }) {
    const curEl   = /** @type {HTMLInputElement|null} */ (document.getElementById('pwCurrent'));
    const newEl   = /** @type {HTMLInputElement|null} */ (document.getElementById('pwNew'));
    const confEl  = /** @type {HTMLInputElement|null} */ (document.getElementById('pwConfirm'));
    const saveBtn = /** @type {HTMLButtonElement|null} */ (document.getElementById('pwSaveBtn'));
    const feedback = document.getElementById('pwFeedback');
    const nudge   = document.getElementById('passwordNudge');
    // Same rule as the Work Email card's (settings-app.js) — a missing form must not silence the summary.
    if (!curEl || !newEl || !confEl || !saveBtn || !feedback) { reportSetting('password', 'error', 'Couldn’t check'); return; }
    cardHandles['password'] = initCardCollapse('passwordToggleHeader', 'passwordBody', 'passwordChevron');

    // ONE reveal control, covering all THREE fields (owner review): a labelled checkbox states which of its
    // two positions it is in, and reaches Current as well, where a mistyped password most often comes from.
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
        if (settled) settled.hidden = true;
        if (form)    form.hidden    = false;
        if (cancelBtn) cancelBtn.hidden = false;
        curEl.focus();
    });
    // CANCEL PUTS THE SETTLED STATE BACK, so Change password is not a door with no way back but a reload.
    // It is offered only on that path, takes what was typed with it
    // (re-masked, as a save does, for the next person on a shared device), and waits out a save.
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
    /** A save is on its way, or no longer — Cancel waits for it, and so do the three boxes: the password SET is the
     *  one read at the press, so a correction typed while it was out would be filed by the password manager
     *  (`onWriteConfirmed` → `requestSubmit`) as one the account never had — locking the member out. Held read-only,
     *  not disabled, so a field neither drops out of that submit nor loses the caret's place. A late answer lets go
     *  of them as it lands (`onIndeterminate`). @param {boolean} on */
    const setSaving = (on) => {
        _passwordSaving = on;
        if (cancelBtn) cancelBtn.disabled = on;
        for (const el of [curEl, newEl, confEl]) el.readOnly = on;
    };

    // THE FORM IS FOR THE PASSWORD MANAGER (the sign-in card's shape): it files a new password under the
    // username in the SAME form — this member's roster name. It never goes anywhere: every submit is
    // cancelled, and it is submitted only once a write is CONFIRMED (`onWriteConfirmed`), so a password
    // manager is never offered one the account does not have.
    const userEl = /** @type {HTMLInputElement|null} */ (document.getElementById('pwUsername'));
    if (userEl) userEl.value = member ?? '';
    form?.addEventListener('submit', e => e.preventDefault());
    // The return key does what the keyboard labels it: Next moves on, Done (Confirm's) saves — never the Enter that accepts an input method's suggestion (password-force.js's rule).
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

    // Reflect migration status (header chip + nudge banner). Best-effort — a failed read leaves both blank.
    // Migrated ⇔ passwordSetAt exists AND is at least as new as any resetAt (AUTH_AND_SESSIONS.md → "Password
    // migration status"). `optimisticMigrated` lets a just-completed save flip the UI to migrated without
    // waiting for the serverTimestamp (an immediate cache read returns passwordSetAt:null, which would flash
    // "using surname" under the ✓ message).
    //
    // ── ONLY THE LATEST READ PAINTS, AND A CONFIRMED WRITE IS LATCHED ──
    // The first read can be the slow one while the read after a change is answered at once from cache, so
    // painting each as it landed let the FIRST read, arriving last, turn "✓ Password set" back into "Using
    // surname". So every call is numbered and only the newest may paint; and once a password write on this
    // device is confirmed (`optimisticMigrated` — the card's own save, or the forced overlay's event)
    // migrated is held for the page's life: no read made before the write can know about it, and nothing on
    // this page un-sets a password.
    let _statusRead = 0;
    let _writeConfirmed = false;
    async function refreshStatus(optimisticMigrated = false) {
        // No identity to ask about — nothing was learnt, and the summary must be told that
        // rather than waiting for an answer that is never coming.
        if (!member) { reportSetting('password', 'error', 'Couldn’t check'); return; }
        if (optimisticMigrated) _writeConfirmed = true;
        const mine = ++_statusRead;
        const paint = (/** @type {boolean} */ migrated) => {
            // Every path into `paint(true)` is real evidence: the server says migrated, or a password write
            // on THIS device just succeeded (`optimisticMigrated` — the card's own save, and the forced
            // overlay's `myb:password-set`). Nothing paints migrated on a guess. The chip is written once, by
            // `reportSetting` below, with its colour.
            if (nudge) {
                nudge.hidden = migrated;
                // "Still" was wrong after an admin reset, when the surname is the password AGAIN (settings review).
                if (!migrated) nudge.textContent =
                    'Your password is your surname — anyone who knows your name could guess it. Set one only you know below.';
            }
            // THE FORM IS BEHIND A DOOR ONCE THERE IS NOTHING TO FIX (owner review): three empty fields on
            // every visit read as a form to fill in rather than a setting already right. `_pwFormOpened`
            // makes this ONE-WAY: once Change password has been pressed, a later refresh (the optimistic
            // repaint after a save) must not fold the form away under someone typing in it.
            if (settled && form) {
                settled.hidden = !migrated || _pwFormOpened;
                form.hidden    = migrated && !_pwFormOpened;
            }
            reportSetting('password', migrated ? 'ok' : 'action',
                migrated ? '✓ Password set' : 'Using surname');
        };
        if (_writeConfirmed) paint(true);
        try {
            // Gate the owner-only read on the Firebase session (like initContactCard) — a cold-load
            // read before auth.currentUser exists is rejected by the rules and would blank the chip.
            await sessionReady;
            const st = await withClaimRetry(() => getPasswordStatus(member));   // a stale token, refreshed once (the work email's reason)
            if (mine !== _statusRead) return;   // a newer read was asked for: its answer is the one
            // isPasswordMigrated (auth-identity.js) is the single, unit-tested source
            // (AUTH_AND_SESSIONS.md → "Password migration status").
            paint(isPasswordMigrated(st) || _writeConfirmed);
        } catch {
            if (mine !== _statusRead) return;
            // Leave the chip/nudge as the optimistic paint left them — but the SUMMARY must
            // hear about it. Silence here would let "✓ You’re all set" appear over a password
            // status nobody actually read, which is the one thing that line must never do.
            if (!_writeConfirmed) reportSetting('password', 'error', 'Couldn’t check');
        }
    }
    refreshStatus();
    // The forced overlay (password-force.js) can change the password AFTER this card read passwordStatus,
    // leaving the chip on "using surname" until a reload. It dispatches this on success; optimistic because
    // the serverTimestamp hasn't resolved yet.
    document.addEventListener('myb:password-set', () => refreshStatus(true));

    /** True while a password write has passed its deadline but may still be in flight. */
    let _pwIndeterminate = false;

    /** The write completed. Shared by the in-time and the LATE success paths.
     *  @param {any} res the changeOwnPassword result ({ stamp }): the password HAS changed */
    const onWriteConfirmed = (res) => {
        // Only now tell the password manager, before the fields clear: earlier, a wrong CURRENT password
        // would leave Keychain offering a new password that was never set (the submit itself is cancelled).
        form?.requestSubmit();
        const done = '✓ Password updated. Use it the next time you sign in.';
        setFeedback(done, 'ok');   // a stamp that then FAILS is a soft note, and amends only this line
        // …and says what is true: nothing retries the stamp, so without it the app still believes the surname
        // is in use and the next sign-in may ask for a new password again. The password itself HAS changed.
        res?.stamp?.then((/** @type {boolean} */ ok) => { if (!ok && feedback?.textContent === done)
            setFeedback('✓ Password updated — use it next time you sign in. The app couldn’t record the change, so it may ask you to choose a password again.', 'ok'); });
        curEl.value = newEl.value = confEl.value = '';
        // Re-mask on success: else the NEXT password typed into this card — possibly by someone
        // else on a shared device — would appear in the clear with no warning.
        setRevealed(false);
        // A first save folds the form away with focus in it, or already dropped to the page by the
        // disabled Save: it goes to Change password, which brings the form back.
        const follow = !!form?.contains(document.activeElement) || document.activeElement === document.body;
        refreshStatus(true);   // optimistic: the password changed, so show migrated immediately
        if (follow && form?.hidden) changeBtn?.focus();
    };

    /**
     * The write passed its deadline and is still running. Say exactly that — never that it failed: it may be
     * about to succeed, and the member would then be signing in with a password that no longer exists.
     *
     * The fields are deliberately left FILLED: if the write did land, what they typed is now their password,
     * and clearing it would destroy the only copy on screen.
     * @param {Promise<{status:string, value?:any, error?:any}>} settled
     */
    const onIndeterminate = (settled) => {
        _pwIndeterminate = true;
        saveBtn.disabled = true;                  // no racing second write
        saveBtn.textContent = 'Still saving…';
        setFeedback('We couldn’t confirm whether your password was updated. Remember the new password you just entered: try it first the next time you sign in, and your old one if it doesn’t work.', 'err');
        settled.then(late => {
            _pwIndeterminate = false;
            setSaving(false);
            saveBtn.disabled = false; saveBtn.textContent = 'Set password';
            if (late.status === 'ok') onWriteConfirmed(late.value);   // it landed after all
            // The real reason, from the ladder the click's own failure reads (auth-identity.js). Only the change itself can
            // come back late, so the current password was accepted: never "Current password incorrect".
            else setFeedback(passwordChangeFailure(late.error?.code ?? '', true).message, 'err');
        });
    };

    saveBtn.addEventListener('click', async () => {
        if (!member) return;
        const current = curEl.value;
        const next    = newEl.value.trim();
        const confirm = confEl.value.trim();
        if (!current.trim())  { setFeedback('Enter your current password.', 'err', curEl); curEl.focus(); return; }
        // Length / match / surname-block come from the SHARED validator (auth-identity.js), so this card and
        // the forced overlay can never disagree about what a valid password is.
        const invalid = validateNewPassword(member, next, confirm);
        if (invalid) {
            const at = newPasswordProblemField(next, confirm) === 'confirm' ? confEl : newEl;
            setFeedback(invalid, 'err', at);
            at.focus();
            return;
        }
        // The last attempt's message goes as this one starts, never left beside "Saving…".
        setFeedback('');
        const startFocus = document.activeElement;   // see the caret, in `finally`
        saveBtn.disabled = true; saveBtn.textContent = 'Saving…';
        setSaving(true);
        // Track WHICH stage failed: a failure AFTER reauth succeeded is NOT "current password wrong",
        // else a network blip during the update tells the member their correct password is incorrect.
        let reauthed = false;
        /** Where the caret goes after a refusal — never left on the page. */
        let refocus = /** @type {HTMLElement|null} */ (null);
        try {
            // Wait for the session like every other write here: initApp() runs while ensureNamedSession is in
            // flight, so an early save could meet a null auth.currentUser ("Not signed in", read as a wrong
            // CORRECT password) or, on a shared device mid-switch, the PREVIOUS member's account.
            await sessionReady;
            // The sequence is own-password.js's (`runPasswordSave`, shared with the forced change, whose
            // header says why each call is time-boxed as it is). The write is COUNTED while it runs, so
            // `writesInFlight` sees it: the update reload holds and signing out asks.
            const outcome = await runPasswordSave({ member, current, next,
                reauthenticate: reauthenticateWithPassword, change: changeOwnPassword, track: trackBackgroundWrite });
            if (outcome.status === 'pending') { onIndeterminate(outcome.settled); return; }
            if (outcome.status === 'failed')  { reauthed = outcome.reauthed; throw outcome.error; }
            onWriteConfirmed(outcome.value);
        } catch (e) {
            const code = /** @type {{ code?: string }|null|undefined} */ (e)?.code || '';
            refocus = saveBtn;
            // Map by CAUSE and by STAGE — the ladder the forced change reads too (auth-identity.js). A stale
            // sign-in is this card's own: its remedy here is to sign out and back in. Effectively unreachable
            // today (the card re-authenticates just above, which makes a sign-in "recent"), but kept as a
            // guard: if that step were ever skipped or reordered, the generic "try again shortly" line would
            // send the member to retry something only signing out and back in can fix.
            if (code === 'auth/requires-recent-login') setFeedback('For your security, sign out and back in, then change your password.', 'err');
            else {
                const f = passwordChangeFailure(code, reauthed);
                const at = f.focus ? (f.focus === 'current' ? curEl : newEl) : null;
                setFeedback(f.message, 'err', at);
                if (at) refocus = at;
            }
        } finally {
            // Not re-enabled while a write may still be in flight — onIndeterminate owns the
            // button until the real outcome arrives, so a second save can't race the first.
            if (!_pwIndeterminate) { setSaving(false); saveBtn.disabled = false; saveBtn.textContent = 'Set password'; }
            // Only where the member left it: a save can wait out the re-auth
            // deadline, and one who moved on meanwhile — a field, the drawer — keeps their place.
            const here = document.activeElement;
            if (refocus && (here === startFocus || here === saveBtn || here === document.body || !here)) refocus.focus();
        }
    });
}
