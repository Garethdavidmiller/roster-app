// @ts-check
/**
 * operations-email-form.js — the small form on Operations → Account status that sets or changes a colleague's work email.
 *
 * Owns: its box, its Save and its error line; the check before a save, the save itself, and what is said of it; and where
 * a form is (`formState`) and whether it holds anything not saved (`unsavedIn`).
 * Does NOT own: the row it stands in, its Cancel, or what a redraw, a filter or another form does with it
 * (operations-accounts.js); which addresses are allowed (email-utils.js, the one decision Settings and the rules share).
 *
 * Tests: operations-accounts-wiring.test.mjs, e2e/operations-accounts.spec.js.
 */
import { contactEmailProblem, contactEmailProblemWords, workEmailFrom, emailMayBeAnyDomain } from './email-utils.js';
import { saveStaffContact } from './firebase-client.js';
import { isUnknownOutcome, writeFailureLine } from './claim-retry.js';
import { withSlowSaveNotice } from './slow-save.js';
import { setStatus, markFault } from './status-text.js';

/** How many forms this page has opened, for their error lines' ids. */
let _opened = 0;

/** Focus may follow a write only from the page (a button disabled while it was out drops it there) or from what a redraw
 *  removed — never out of a box the admin has moved on to. Ask AFTER the redraw. @param {Element|null} was  what had it */
export const focusWasHere = (was) => !was || was === document.body || !was.isConnected;

/**
 * Where a form is (`data-state`): 'editing' — another form's opening closes it if nothing was typed in it;
 * 'saving' — its save is out, so it stays open and its Cancel is held; 'failed' — REFUSED, so it stays until the admin
 * cancels or tries again; 'unconfirmed' — its OUTCOME IS UNKNOWN (signed out mid-save, `isUnknownOutcome`): nothing may
 * say it did not save, and Save stays off (AUTH_AND_SESSIONS 21/22).
 * @typedef {'editing'|'saving'|'failed'|'unconfirmed'} FormState
 */

/** @param {HTMLElement} form @returns {FormState} */
export const formState = (form) => /** @type {FormState|undefined} */ (form.dataset.state) ?? 'editing';

/**
 * What a form holds that is not saved, or null for one opened and left as it was.
 * @param {HTMLElement} form @param {string} [saved]  the address stored for this member now
 * @returns {FormState|null}
 */
export function unsavedIn(form, saved = '') {
    const state = formState(form);
    if (state !== 'editing') return state;
    const typed = /** @type {HTMLInputElement|null} */ (form.querySelector('.email-set-input'))?.value.trim() ?? '';
    return typed !== saved ? 'editing' : null;
}

/**
 * The form for one colleague, for both Set and Edit. The caller puts it in the row.
 * @param {string} name
 * @param {{ saved?: string, onSaving: () => void, onSaved: (email: string) => void, onNotSaved: () => void, onEscape: () => void }} card
 *   `saved`: the address stored now. `onSaved` takes the form away; `onNotSaved` finds it still there, its state saying
 *   whether the save was refused or its outcome is unknown; `onEscape` is never called while a save is out.
 * @returns {{ form: HTMLElement, input: HTMLInputElement }}
 */
export function createEmailForm(name, { saved = '', onSaving, onSaved, onNotSaved, onEscape }) {
    const form = document.createElement('div');
    form.className = 'email-set-form';
    form.dataset.state = 'editing';
    form.dataset.member = name;
    form.setAttribute('role', 'group');
    form.setAttribute('aria-label', `Work email for ${name}`);

    // AN OTHER STAFF LOGIN'S ADDRESS MAY BE ON ANY DOMAIN (owner decision), as the staffContact rule allows for
    // their record alone, so nothing completes it to Chiltern's.
    const anyDomain = emailMayBeAnyDomain(name);
    const full = (/** @type {string} */ v) => (anyDomain ? v.trim() : workEmailFrom(v));
    const input = document.createElement('input');
    input.type = 'email';
    input.className = 'email-set-input';
    input.placeholder = anyDomain ? 'name@theircompany.co.uk' : 'firstname.surname';
    input.autocomplete = 'off';
    input.autocapitalize = 'off';
    input.spellcheck = false;
    input.value = saved;
    input.setAttribute('aria-label', `Work email address for ${name}`);
    input.enterKeyHint = 'done';
    // `workEmailFrom` is the one completion rule, Settings' too: it leaves an address whose `@` was deleted as it
    // is.
    input.addEventListener('blur', () => {
        const v = input.value.trim();
        if (v) input.value = full(v);
    });

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'email-set-save';
    saveBtn.textContent = 'Save';

    const errorEl = document.createElement('span');
    errorEl.className = 'email-set-error';
    errorEl.id = `emailSetError${++_opened}`;   // one per form: a hidden one keeps its own
    // `role="alert"` alone: an `aria-live="polite"` beside it would contradict it.
    errorEl.setAttribute('role', 'alert');

    /** @param {string} msg @param {HTMLElement|null} [at]  the box, where it is what is wrong */
    const sayError = (msg, at = null) => { setStatus(errorEl, msg && `⚠ ${msg}`); markFault([input], errorEl.id, at); };

    form.append(input, saveBtn, errorEl);

    saveBtn.addEventListener('click', async () => {
        const email = full(input.value);
        if (email) input.value = email;
        // The one decision (contactEmailProblem, email-utils.js) Settings and the rules share.
        const problem = contactEmailProblem(email, name);
        if (problem) {
            sayError(contactEmailProblemWords(problem, { empty: 'Enter their work email address, or select Cancel.', whose: 'a' }), input);
            input.focus(); return;
        }
        const hadFocus = document.activeElement === saveBtn;
        // Held while the save is out: the row is redrawn as it lands, over anything typed meanwhile.
        saveBtn.disabled = true; saveBtn.textContent = 'Saving…'; sayError(''); input.readOnly = true;
        form.dataset.state = 'saving';
        onSaving();
        try {
            await withSlowSaveNotice(saveStaffContact(name, email));
            onSaved(email);
        } catch (e) {
            console.error('[AccountStatus] email save failed', e);
            // An UNKNOWN outcome keeps Save off: the gate would refuse a second (AUTH_AND_SESSIONS 21/22).
            const unknown = isUnknownOutcome(e);
            sayError(writeFailureLine(e, { failed: 'Couldn’t save', what: 'this save', whereToCheck: 'this list' }));
            saveBtn.disabled = unknown; saveBtn.textContent = 'Save'; input.readOnly = false;
            form.dataset.state = unknown ? 'unconfirmed' : 'failed';
            onNotSaved();
            if (hadFocus && focusWasHere(document.activeElement)) (unknown ? input : saveBtn).focus({ preventScroll: true });
        }
    });

    input.addEventListener('keydown', e => {   // isComposing: the Enter that accepts an input method's suggestion must not save half-typed text
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); saveBtn.click(); }
        if (e.key === 'Escape' && formState(form) !== 'saving') onEscape();
    });
    return { form, input };
}
