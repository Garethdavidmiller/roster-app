// @ts-check
/**
 * settings-email-card.js — the Settings page's Work Email card: the address saved for account recovery, shown, saved
 * and removed.
 *
 * What an address may be is not here (`contactEmailProblem`, email-utils.js: one decision, which Operations asks too and
 * the staffContact rule holds), nor what the card's state means to the page (settings-status.js).
 */

import { CONFIG } from './roster-data.js';
import { contactEmailProblem, contactEmailProblemWords, workEmailLocalPart, workEmailFrom, emailMayBeAnyDomain } from './email-utils.js';
import { formatDayMonthYear } from './date-format.js';
import { getStaffContact, saveStaffContact, deleteStaffContact, withClaimRetry } from './firebase-client.js';
import { sessionReady } from './session.js';
import { initCardCollapse, confirmDialog } from './overlay.js';
import { setStatus, markFault } from './status-text.js';
import { isUnknownOutcome, writeFailureLine } from './claim-retry.js';
import { watchTyping } from './typed-since.js';
import { reportWork } from './unsaved-work.js';
import { focusStillWith } from './two-tap.js';
import { withSlowSaveNotice } from './slow-save.js';

/**
 * Wire the Work Email card.
 * @param {object} deps
 * @param {string} deps.member the signed-in member — whose address this is
 * @param {(id: string, state: import('./settings-status.js').CardState, chip?: string) => void} deps.reportSetting
 * @param {Record<string, { setOpen(open: boolean): void }>} deps.cardHandles the page's collapse handles; this card
 *   adds its own, so a report can open it
 */
export function initEmailCard({ member, reportSetting, cardHandles }) {
    const emailInput = /** @type {HTMLInputElement} */ (document.getElementById('workEmailInput'));
    const saveBtn    = /** @type {HTMLButtonElement} */ (document.getElementById('workEmailSaveBtn'));
    const removeBtn  = /** @type {HTMLButtonElement|null} */ (document.getElementById('workEmailRemoveBtn'));
    const feedback   = /** @type {HTMLElement} */ (document.getElementById('contactFeedback'));
    // REPORT BEFORE BAILING. `unknown` outranks every other state, so a card that never reports holds the whole
    // summary on "Checking your settings…", hiding a genuine to-do on a DIFFERENT card. Nothing was learnt:
    // `error`, not `n/a`.
    if (!emailInput || !saveBtn || !feedback) { reportSetting('work-email', 'error', 'Couldn’t check'); return; }

    cardHandles['work-email'] = initCardCollapse('contactToggleHeader', 'contactBody', 'contactChevron');

    // AN OTHER STAFF LOGIN TYPES THE WHOLE ADDRESS, on any domain (owner decision): they need not have a Chiltern
    // mailbox. For them the field is a plain email box, and the save asks only that it is an address. Everyone
    // else is held to Chiltern's, as the staffContact rule holds them (emailMayBeAnyDomain, email-utils.js).
    const anyDomain = emailMayBeAnyDomain(member);
    /** What the field shows of a saved address. @param {string} v */
    const shown = v => (anyDomain ? v : workEmailLocalPart(v));
    /** The address to save from what is typed. @param {string} v */
    const full  = v => (anyDomain ? v.trim() : workEmailFrom(v));

    // The domain, beside the field rather than appended in silence on blur. Removed, not hidden, for an address
    // on any domain, so the field is the row's last child and takes back its own right corners.
    const domainEl = document.getElementById('workEmailDomain');
    if (domainEl && anyDomain) domainEl.remove();
    else if (domainEl) domainEl.textContent = '@' + CONFIG.WORK_EMAIL_DOMAIN;
    if (anyDomain) emailInput.placeholder = 'name@yourcompany.co.uk';

    // Guard against a slow Firestore load overwriting typed text. Both events: Chrome on Android can fire
    // 'change' but not 'input' when autofilling.
    let userHasTyped = false;
    let userSaved    = false;   // a completed save outranks the slow initial load
    const markUserTyped = () => { userHasTyped = true; };
    emailInput.addEventListener('input',  markUserTyped);
    emailInput.addEventListener('change', markUserTyped);
    // The field owns the LOCAL PART only. Autofill and a pasted address arrive complete, so strip our own domain
    // back off. 'change' as well as 'blur' because autofill fires change.
    const stripDomain = () => { emailInput.value = shown(emailInput.value); };
    emailInput.addEventListener('change', stripDomain);
    emailInput.addEventListener('blur', stripDomain);
    // "✓ SAVED" ANSWERS THE ADDRESS IT WAS SAID ABOUT: typing a different one clears it.
    let savedEmail = '';   // the full address the card last saw saved; '' when none is
    /** Is this the address in the box? An empty box holds ''. @param {string} email */
    const boxHolds = email => (emailInput.value.trim() ? full(emailInput.value) : '').toLowerCase() === email.toLowerCase();
    const boxIsSaved = () => boxHolds(savedEmail);
    /** The address a save took, and what is known of it: a write on its way carries that one, not "typed and not sent".
     *  @type {{ email: string, state: 'saving'|'unconfirmed' }|null} */
    let sent = null;
    // Only what the MEMBER typed: the box is also filled from what is saved, and emptied by a removal.
    reportWork('your work email', () => (!userHasTyped || boxIsSaved() ? null : sent && boxHolds(sent.email) ? sent.state : 'editing'));
    emailInput.addEventListener('input', () => {
        if (feedback.classList.contains('ok') && !boxIsSaved()) setFeedback('', '');
        // …and "not saved yet" is untrue once the box is typed back to the saved address.
        else if (feedback.classList.contains('pending') && boxIsSaved()) setFeedback('', '');
    });

    function setFeedback(/** @type {string} */ msg, /** @type {string} */ state, /** @type {HTMLElement|null} */ at = null) {
        setStatus(feedback, msg);   // a leading ✓ is decoration, not a word to announce (status-text.js)
        feedback.className   = `contact-feedback${state ? ' ' + state : ''}`;
        markFault([emailInput], 'contactFeedback', at);   // the box says it is at fault too
    }
    function formatDate(/** @type {{ toDate?: () => Date }|null|undefined} */ ts) {
        try {
            const d = ts?.toDate?.();
            if (!d || isNaN(d.getTime())) return null;
            return formatDayMonthYear(d);
        } catch { return null; }
    }

    // Before saving, the subtitle says WHY to save an address; after, WHICH address is saved, which a collapsed
    // card has to answer.
    const hintEl = document.getElementById('contactHint');
    const WHY_HINT = `Save your ${anyDomain ? '' : 'Chiltern '}work email for account recovery — getting back in if you forget your password`;
    if (hintEl && anyDomain) hintEl.textContent = WHY_HINT;   // the markup's words name Chiltern's domain

    // Takes the FULL address explicitly: the field holds only the local part, so reading it back would put a
    // half-address on the collapsed card.
    function showSavedState(/** @type {string|null} */ dateStr, /** @type {string} */ fullEmail) {
        userSaved = true;
        setFeedback(dateStr ? `✓ Saved — last updated ${dateStr}` : '✓ Saved', 'ok');
        markSaved(fullEmail);
    }

    /**
     * An address IS saved: the card offers to remove it, its subtitle names it, and the summary counts it done.
     * @param {string} fullEmail
     */
    function markSaved(fullEmail) {
        savedEmail = fullEmail || '';
        if (removeBtn) removeBtn.hidden = false;
        if (hintEl && fullEmail) hintEl.textContent = fullEmail;
        reportSetting('work-email', 'ok', '✓ Saved');
    }

    /** Nothing is saved. @param {boolean} [quiet] leave the feedback line as it is */
    function clearSavedState(quiet = false) {
        savedEmail = '';
        if (!quiet) setFeedback('', '');
        if (removeBtn) removeBtn.hidden = true;
        if (hintEl) hintEl.textContent = WHY_HINT;
        reportSetting('work-email', 'action', 'Not saved');
    }

    const CHECKING = 'Checking for a saved email…';
    setFeedback(CHECKING, '');
    // THE ANSWER TO A SAVE OUTRANKS THIS READ'S: a Save pressed while it is out has put its own words on the line (why it
    // was refused, or that its outcome is not known), and the read landing must not wipe them.
    const saveHasSpoken = () => feedback.textContent !== CHECKING;
    // Through the claim retry: a token minted before this member's `name` claim existed is refused until it
    // refreshes, which would say "Couldn’t check" for a saved email.
    sessionReady.then(() => withClaimRetry(() => getStaffContact(member))).then(data => {
        // A save can beat this slow initial load, whose stale result must not wipe "✓ Saved" or re-hide the
        // Remove button.
        if (userSaved) return;
        if (data?.workEmail && !userHasTyped) {
            emailInput.value = shown(data.workEmail);
            showSavedState(formatDate(data.updatedAt), data.workEmail);
        } else if (data?.workEmail && userHasTyped) {
            // Typing began before the load finished: keep it, and give no "✓ Saved", which would answer a Save
            // they have not pressed. But an address IS saved, so the card says which and offers Remove.
            if (!saveHasSpoken()) setFeedback('', '');
            markSaved(data.workEmail);
        } else {
            clearSavedState(saveHasSpoken());
        }
    }).catch(err => {
        console.warn('[staffContact] Load failed:', err);
        // As above: a save made while this read was out is newer than its failure.
        if (userSaved) return;
        if (!saveHasSpoken()) setFeedback('Couldn’t check your saved email — check your connection.', 'err');
        // NOT 'action': nothing was learnt, so it is neither a to-do nor done. `error` opens the card and holds
        // back "all set".
        reportSetting('work-email', 'error', 'Couldn’t check');
    });

    emailInput.addEventListener('keydown', e => {   // not the Enter that accepts an input method's suggestion, which would save half-typed text
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); saveBtn.click(); }
    });

    saveBtn.addEventListener('click', async () => {
        let saveUnknown = false;   // the save's outcome is not known: the button stays off (below)
        const pressedFromKeys = document.activeElement === saveBtn;
        const email = full(emailInput.value);
        setFeedback('', '');

        // The one decision (contactEmailProblem, email-utils.js) Operations and the rules share.
        const problem = contactEmailProblem(email, member);
        if (problem) {
            setFeedback(contactEmailProblemWords(problem, { empty: 'Enter your work email address.', whose: 'your' }), 'err', emailInput);
            emailInput.focus(); return;
        }

        saveBtn.disabled    = true;
        saveBtn.textContent = 'Saving…';
        sent = { email, state: 'saving' };
        // A CORRECTION TYPED WHILE THE SAVE IS OUT IS KEPT, never overwritten by the saved address under "✓
        // Saved", and the card says it is not saved yet.
        const typedSince = watchTyping(emailInput);   // the same address retyped is nothing new (typed-since.js)
        try {
            await sessionReady;
            // Offline, a Firestore write settles only when the server answers, and "Saving…" alone reads as a
            // freeze.
            await withSlowSaveNotice(saveStaffContact(member, email));
            const today = formatDayMonthYear(new Date());
            const kept = typedSince(now => full(now).toLowerCase() === email.toLowerCase());
            if (!kept) emailInput.value = shown(email);
            showSavedState(today, email);
            if (kept) setFeedback(`Saved ${email}. The change you made since is not saved yet — select Save email to save it.`, 'pending');
        } catch (err) {
            console.warn('[staffContact] Save failed:', err);
            // The app never verifies an email, so the check is the member's: is it SAVED.
            saveUnknown = isUnknownOutcome(err);
            setFeedback(writeFailureLine(err, { failed: 'Couldn’t save', what: 'the save', whereToCheck: 'that your email is saved' }), 'err');
        } finally {
            sent = saveUnknown ? { email, state: 'unconfirmed' } : null;
            // A write whose outcome is unknown keeps the control off until reload (AUTH_AND_SESSIONS 22): pressed
            // again, it could only be refused.
            saveBtn.disabled    = saveUnknown;
            saveBtn.textContent = 'Save email';
            // Disabling it dropped the focus; back to it, unless the member has moved on.
            if (pressedFromKeys && focusStillWith(saveBtn)) saveBtn.focus();
        }
    });

    if (removeBtn) {
        removeBtn.addEventListener('click', async () => {
            let removeUnknown = false;
            const pressedFromKeys = document.activeElement === removeBtn;
            if (!await confirmDialog({ title: 'Remove your work email?', message: 'Only you and the admins can see it. You can save it again at any time.',
                confirmLabel: 'Remove', danger: true })) return;
            removeBtn.disabled = true;
            const typedSince = watchTyping(emailInput);   // a replacement typed meanwhile is kept; an emptied box is nothing new
            try {
                await sessionReady;
                await withSlowSaveNotice(deleteStaffContact(member));
                const kept = typedSince(now => now.trim() === '');
                if (!kept) emailInput.value = '';
                clearSavedState();
                if (kept) setFeedback('Your saved email is removed. The address you typed since is not saved yet — select Save email to save it.', 'pending');
            } catch (err) {
                console.warn('[staffContact] Remove failed:', err);
                removeUnknown = isUnknownOutcome(err);
                setFeedback(writeFailureLine(err, { failed: 'Couldn’t remove', what: 'the removal', whereToCheck: 'it is gone' }), 'err');
            } finally {
                removeBtn.disabled = removeUnknown;
                if (pressedFromKeys && focusStillWith(removeBtn)) (removeBtn.offsetParent ? removeBtn : emailInput).focus();   // a removal hides its own button
            }
        });
    }
}
