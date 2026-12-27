// @ts-check
/**
 * operations-accounts.js — the Account status and Password Reset Requests cards on operations.html.
 *
 * Owns: Account status — every sign-in member's work email (Set / Edit / Remove) and password posture, with "Give a
 * code" and the older Reset — and the reset-request queue behind the sign-in's "ask the admin to reset your password".
 * Does NOT own: what ONE row draws and remembers (operations-account-row.js), what a code or a Reset asks and says
 * (operations-code.js, operations-reset.js), Set up accounts and the sign-in audit (operations-account-setup.js), the Needs-attention
 * strip (operations-attention.js), or the cards' collapse and deep links (operations-app.js).
 *
 * Every read waits for `sessionReady` and goes through `withClaimRetry`: just after "Set up accounts" the token may
 * not carry the `admin` claim yet. Every write says when the server is slow to answer (slow-save.js), and an UNKNOWN
 * outcome says so and stays off (AUTH_AND_SESSIONS 21/22).
 */
import { CONFIG, signInMembers, getMembersForGrade } from './roster-data.js';
import { escapeHtml } from './html-utils.js';
import { contactEmailProblem, contactEmailProblemWords, workEmailFrom, emailMayBeAnyDomain } from './email-utils.js';
import { getAllStaffContacts, saveStaffContact, deleteStaffContact, getAllPasswordStatus, resetMemberPassword, issueRecoveryCode,
         getResetRequests, clearResetRequest, withClaimRetry } from './firebase-client.js';
import { isPasswordMigrated } from './auth-identity.js';
import { isUnknownOutcome, writeFailureLine } from './claim-retry.js';
import { cardLoadError, relativeTime, keepPlace } from './operations-reports.js';
import { enhanceSelect } from './select-sheet.js';
import { resetQuestion, resetFailure, resetOutcome } from './operations-reset.js';
import { codeQuestion, codeFailure, codeGiven, showCode } from './operations-code.js';
import { twoTap, disarmConfirm } from './two-tap.js';
import { sessionReady } from './session.js';
import { confirmDialog, confirmWithOption, createLightbox } from './overlay.js';
import { withSlowSaveNotice } from './slow-save.js';
import { createRowLedger, buildAccountRow, nextAct, paintCode, paintRemove, say, sayEmail, REMOVE_WORDS } from './operations-account-row.js';
import { reportWork } from './unsaved-work.js';
import { setStatus, markFault } from './status-text.js';

/** How many email forms this page has opened, for their error lines' ids. */
let _emailForms = 0;

/** Focus may follow a write only from the page (a button disabled while it was out drops it there) or from what a redraw
 *  removed — never out of a box the admin has moved on to. Ask AFTER the redraw. @param {Element|null} was  what had it */
const focusWasHere = (was) => !was || was === document.body || !was.isConnected;

/**
 * Draw Account status, joining getAllStaffContacts + getAllPasswordStatus (both admin-only). A failed load offers Try
 * again, which runs this again.
 *
 * `refresh` reads both again and redraws: Set up accounts can take an account back to the surname default, a member can
 * save their own work email, and rows read once would go on saying otherwise. It always reaches the card drawn now. An
 * open email form is left alone, and the redraw comes when the last one closes.
 * @param {{ onRequestAnswered?: () => void }} [deps] a code or a reset landed: the server has taken that member's
 *   request off the queue
 * @returns {Promise<{ refresh: () => Promise<void> }>}
 */
export async function initAccountStatus({ onRequestAnswered } = {}) {
    const handle = { refresh: () => refreshDrawnStatus() };
    const contentEl = document.getElementById('accountStatusContent');
    if (!contentEl) return handle;
    const content = /** @type {HTMLElement} */ (contentEl);
    // Everybody who can sign in, managers and Other Staff included; no leavers. They all have Settings too, so this
    // card is a convenience, not the only route.
    const eligible = signInMembers();
    /** @type {Map<string, string>} name → work email */
    let emailMap = new Map();
    /** @type {Map<string, any>} name → passwordStatus doc */
    let statusMap = new Map();
    /**
     * Reads numbered as they are ASKED for, because two can be out at once: an older one landing last is not taken, or it
     * would put "✓ Own" back on somebody just reset. This page's own write is newer than every read before it (`wrote`).
     * @param {() => Promise<any[]>} read @param {(rows: any[]) => void} take
     */
    const inOrder = (read, take) => {
        let asked = 0, taken = 0;
        return {
            read: async () => {
                const mine = ++asked;
                const rows = await withClaimRetry(read);
                if (mine > taken) { taken = mine; take(rows); }
            },
            wrote: () => { taken = asked; },
        };
    };
    const contacts = inOrder(getAllStaffContacts, rows => { emailMap = new Map(rows.filter(c => c.workEmail).map(c => [c.memberName, c.workEmail])); });
    const statuses = inOrder(getAllPasswordStatus, rows => { statusMap = new Map(rows.map(s => [s.memberName, s])); });

    /** AUTH_AND_SESSIONS.md → "Password migration status"; isPasswordMigrated (auth-identity.js) is the one source. */
    const migrated = (/** @type {string} */ name) => isPasswordMigrated(statusMap.get(name));

    /** @type {HTMLSelectElement} */ let filterSelect;
    /**
     * Focus the grade filter when a re-render has taken the admin's row away. NOT `filterSelect.focus()`: the
     * enhanced select is 1px and `aria-hidden`, which sends a keyboard user off the page. Without scrolling, or the
     * page jumps to the top of a long list.
     */
    const focusGradeFilter = () =>
        /** @type {HTMLElement|null} */ (document.getElementById('acctGradeFilterTrigger') ?? filterSelect)?.focus({ preventScroll: true });
    /**
     * After an email is saved or removed, focus goes to the member's own button in the NEW row, or the grade filter.
     * @param {string} name
     */
    const focusEmailBtnOf = (name) => {
        const btn = emailBtnOf(name);
        if (btn) btn.focus({ preventScroll: true }); else focusGradeFilter();
    };
    /** @type {HTMLElement} */ let summaryEl;
    /** @type {HTMLElement} */ let listEl;
    /** @type {HTMLElement|null} */ let parkedEl = null;   // whose email form the filter is hiding

    /**
     * Where an email form is (`data-state`): 'editing' — another form's opening closes it if nothing was typed in it;
     * 'saving' — its save is out, so it stays open and its Cancel is held; 'failed' — REFUSED, so it stays until the admin cancels or tries
     * again; 'unconfirmed' — its OUTCOME IS UNKNOWN (signed out mid-save, `isUnknownOutcome`): nothing may say it did
     * not save, and Save stays off (AUTH_AND_SESSIONS 21/22).
     * @param {HTMLElement} f @returns {'editing'|'saving'|'failed'|'unconfirmed'}
     */
    const formState = (f) => /** @type {'editing'|'saving'|'failed'|'unconfirmed'|undefined} */ (f.dataset.state) ?? 'editing';
    /** @param {Element} btn @param {string} nm */
    const sayEmailOf = (btn, nm) => sayEmail(btn, nm, emailMap.has(nm));

    // Close every form with nothing in it to lose, and restore its button. One saving stays so its answer has somewhere
    // to be said, and an address typed or refused is not thrown away because another colleague's form was opened.
    function closeIdleEmailForms() {
        for (const [name, f] of parked) if (!formHolds(f)) parked.delete(name);
        sayParked();
        listEl.querySelectorAll('.email-set-form').forEach(f => {
            if (formHolds(/** @type {HTMLElement} */ (f))) return;
            const r = /** @type {HTMLElement|null} */ (f.closest('.acct-row'));
            f.remove();
            const b = r?.querySelector('.email-set-btn:not(.email-set-btn--remove)');
            if (r && b) sayEmailOf(b, r.dataset.member || '');
        });
    }

    /**
     * The members a grade's filter lists, by the sign-in card's own rule (`getMembersForGrade`), never a second one.
     * @param {string} grade
     */
    function poolFor(grade) {
        const inGrade = new Set(getMembersForGrade(grade).map(m => m.name));
        return grade ? eligible.filter(m => inGrade.has(m.name)) : eligible;
    }

    /** @param {any[]} pool */
    function renderSummary(pool) {
        const withEmail = pool.filter(m => emailMap.has(m.name)).length;
        const withPw    = pool.filter(m => migrated(m.name)).length;
        summaryEl.innerHTML =
            `<span class="acct-stat"><span class="acct-stat-num">${withEmail}</span>/${pool.length} work email</span>` +
            `<span class="acct-stat"><span class="acct-stat-num">${withPw}</span>/${pool.length} own password</span>`;
    }

    /**
     * A redraw rebuilds a row from the maps, so what is on its way and what was last said live here
     * (operations-account-row.js's header).
     */
    const ledger = createRowLedger();

    /**
     * Carry an email form from a row being replaced into its new row, typing, caret and all: a save's answer must
     * have somewhere to be said, and a half-typed address is the admin's work. Returns what puts the caret back, to
     * run once the new row is in the page.
     * @param {HTMLElement|null|undefined} keep the form, from the row going or from `parked` @param {HTMLElement} row
     *   @param {string} name
     * @returns {() => void}
     */
    function carryForm(keep, row, name) {
        if (!keep) return () => {};
        parked.delete(name);
        // Moving a box takes the focus out of it.
        const typing = keep.contains(document.activeElement) ? /** @type {HTMLInputElement} */ (document.activeElement) : null;
        const at = typing && 'selectionStart' in typing ? [typing.selectionStart, typing.selectionEnd] : null;
        row.querySelector('.acct-row-acts')?.after(keep);
        const b = /** @type {HTMLButtonElement|null} */ (row.querySelector('.email-set-btn:not(.email-set-btn--remove)'));
        if (b) { say(b, 'Cancel', `Cancel editing the email for ${name}`); b.disabled = formState(keep) === 'saving'; }
        return () => {
            if (!typing) return;
            typing.focus({ preventScroll: true });
            if (at) try { typing.setSelectionRange(at[0], at[1]); } catch { /* a type="email" box may refuse a selection */ }
        };
    }

    /**
     * Open email forms of members the filter has stopped listing. A filter must not throw away a half-typed address,
     * or a save still out. Parked, a form goes on working, comes back with its row, and the note under the counts
     * says whose is waiting.
     * @type {Map<string, HTMLElement>}
     */
    const parked = new Map();

    // ── WHAT LEAVING WOULD LOSE (unsaved-work.js) ──
    // Every way off the page asks about these forms: an address refused, unconfirmed, still saving, or typed and
    // different from what is stored. Shown and parked alike; the worst is reported.
    /** What a form holds that is not saved, or null for one opened and left as it was. @param {HTMLElement} f */
    const formHolds = (f) => {
        const state = formState(f);
        if (state !== 'editing') return state;
        const typed = /** @type {HTMLInputElement|null} */ (f.querySelector('.email-set-input'))?.value.trim() ?? '';
        return typed !== (emailMap.get(f.dataset.member ?? '') ?? '') ? 'editing' : null;
    };
    /** @type {Array<'editing'|'saving'|'failed'|'unconfirmed'>} */
    const WORST_FIRST = ['unconfirmed', 'failed', 'saving', 'editing'];
    reportWork('a work email', () => {
        const forms = new Set([...(listEl?.querySelectorAll('.email-set-form') ?? []), ...parked.values()]);
        const held = [...forms].map(f => formHolds(/** @type {HTMLElement} */ (f)));
        return WORST_FIRST.find(w => held.includes(w)) ?? null;
    });
    // A code's or a Reset's answer is on this card and nowhere else, so while one is out it is work an update's reload
    // would lose — but the SERVER's work, which goes on without the page, so nobody is told it would be undone. (A code
    // already SHOWN is safe: nothing reloads under an open pop-up — sw-register.js.)
    reportWork('a one-time code', () => (ledger.anyBusy('code') ? 'server' : null));
    reportWork('a password reset', () => (ledger.anyBusy('reset') ? 'server' : null));
    reportWork('a work email being removed', () => (ledger.anyBusy('remove') ? 'saving' : null));
    function sayParked() {
        if (!parkedEl) return;
        const names = [...parked.keys()];
        // A failed save says so in as many words, not "any answer is waiting in it".
        const stateOf = (/** @type {string} */ n) => formState(/** @type {HTMLElement} */ (parked.get(n)));
        const failed = names.filter(n => stateOf(n) === 'failed');
        // An unknown outcome never reads "wasn't saved": it may have been.
        const unknown = names.filter(n => stateOf(n) === 'unconfirmed');
        const open = names.filter(n => !failed.includes(n) && !unknown.includes(n));
        // An answer to a code, Reset or Remove that landed with the member's row off the page.
        const waiting = ledger.unseen();
        parkedEl.hidden = !names.length && !waiting.length;
        parkedEl.textContent = [
            ...(failed.length ? [`The email address for ${failed.join(', ')} wasn’t saved.`] : []),
            ...(unknown.length ? [`We couldn’t confirm whether the email address for ${unknown.join(', ')} was saved.`] : []),
            ...(open.length ? [`The email form for ${open.join(', ')} is kept while this grade is shown, and any answer to its save is waiting in it.`] : []),
            ...(waiting.length ? [`The answer for ${waiting.join(', ')} is waiting on their row.`] : []),
            ...(names.length || waiting.length ? [`Choose All grades to ${failed.length || unknown.length ? 'review' : 'see'} ${names.length + waiting.length > 1 ? 'them' : 'it'}.`] : []),
        ].join(' ');
    }

    function renderForGrade(/** @type {string} */ grade) {
        const pool = poolFor(grade);
        behind = false;
        renderSummary(pool);
        // An open form comes across with its row (`carryForm`), or is parked until the row is back.
        const old = new Map([...listEl.querySelectorAll('.acct-row')].map(r => [/** @type {HTMLElement} */ (r).dataset.member, /** @type {HTMLElement} */ (r)]));
        const listed = new Set(pool.map(m => m.name));
        for (const [name, row] of old) {
            const form = /** @type {HTMLElement|null} */ (row.querySelector('.email-set-form'));
            if (form && name && !listed.has(name)) { form.remove(); parked.set(name, form); }
        }
        listEl.innerHTML = '';
        const restore = pool.map(m => {
            const row = buildRow(m);
            const put = carryForm(old.get(m.name)?.querySelector('.email-set-form') ?? parked.get(m.name), row, m.name);
            listEl.appendChild(row);
            return put;
        });
        sayParked();
        restore.forEach(put => put());
    }

    /**
     * Redraw ONE member's row, and the counts, once a write about them has landed — never the whole list, which would
     * take away another colleague's half-typed address. A form open on THIS row is carried across.
     * @param {string} name
     * @returns {HTMLElement|null}  the new row, or null where the filter does not list them
     */
    function redrawMember(name) {
        renderSummary(poolFor(filterSelect.value));
        const old = rowOf(name), m = eligible.find(e => e.name === name);
        if (!old || !m) return null;
        const row = buildRow(m);
        const put = carryForm(/** @type {HTMLElement|null} */ (old.querySelector('.email-set-form')), row, name);
        old.replaceWith(row);
        put();
        return row;
    }

    /**
     * This member's row as the list holds it NOW: a redraw replaces it, so every later answer looks again.
     * @param {string} name
     */
    const rowOf = (name) => /** @type {HTMLElement|undefined} */ ([...listEl.querySelectorAll('.acct-row')]
        .find(r => /** @type {HTMLElement} */ (r).dataset.member === name));
    /** @param {string} name */
    const emailBtnOf = (name) => /** @type {HTMLButtonElement|null|undefined} */ (rowOf(name)?.querySelector('.email-set-btn:not(.email-set-btn--remove)'));
    /** @param {string} name */
    const codeBtnOf = (name) => /** @type {HTMLButtonElement|null|undefined} */ (rowOf(name)?.querySelector('.btn-acct-code'));

    /** @param {{ name: string }} m */
    const buildRow = (m) => {
        const row = buildAccountRow(m, {
            ownPassword: migrated(m.name), email: emailMap.get(m.name), ledger,
            onCode: giveCode, onEmail: toggleEmailForm, onRemove: removeEmail,
        });
        // CLOSING A ROW NEVER HIDES AN ADDRESS NOT YET SAVED: the row stays open and the box is where the keyboard goes.
        // A form left as it was goes with the row.
        row.querySelector('summary')?.addEventListener('click', e => {
            const form = /** @type {HTMLElement|null} */ (row.querySelector('.email-set-form'));
            if (!form) return;
            if (formHolds(form)) { e.preventDefault(); /** @type {HTMLElement|null} */ (form.querySelector('.email-set-input'))?.focus(); return; }
            closeForm(form, m.name);
        });
        return row;
    };
    /** Say something of a member in the ledger, and open their row to it. @param {string} name @param {import('./operations-account-row.js').Said} patch */
    function tell(name, patch) {
        ledger.setSaid(name, patch);
        const fold = /** @type {HTMLDetailsElement|null|undefined} */ (rowOf(name)?.querySelector('.acct-fold'));
        if (fold) fold.open = ledger.isOpen(name);
    }

    /** The admin put an email form away. @param {HTMLElement} form @param {string} name */
    function closeForm(form, name) {
        form.remove();
        const btn = emailBtnOf(name);
        if (btn) sayEmailOf(btn, name);
        // After the press that closed it: the row's own fold is still answering that press.
        setTimeout(catchUp, 0);
    }

    // The inline email form, for both Set and Edit.
    function toggleEmailForm(
        /** @type {HTMLElement} */ row,
        /** @type {HTMLElement} */ acts,
        /** @type {any} */ m,
        /** @type {HTMLButtonElement} */ setBtn,
    ) {
        const own = /** @type {HTMLElement|null} */ (row.querySelector('.email-set-form'));
        // It was open, so this press was Cancel: it closes this form, a failed one too, and no other. Held while a
        // save is out.
        if (own) {
            if (formState(own) !== 'saving') closeForm(own, m.name);
            return;
        }
        closeIdleEmailForms();
        say(setBtn, 'Cancel', `Cancel editing the email for ${m.name}`);

        const form = document.createElement('div');
        form.className = 'email-set-form';
        form.dataset.state = 'editing';
        form.dataset.member = m.name;   // for `reportWork`, above
        form.setAttribute('role', 'group');
        form.setAttribute('aria-label', `Work email for ${m.name}`);

        // AN OTHER STAFF LOGIN'S ADDRESS MAY BE ON ANY DOMAIN (owner decision), as the staffContact rule allows for
        // their record alone, so nothing completes it to Chiltern's.
        const anyDomain = emailMayBeAnyDomain(m.name);
        const full = (/** @type {string} */ v) => (anyDomain ? v.trim() : workEmailFrom(v));
        const input = document.createElement('input');
        input.type = 'email';
        input.className = 'email-set-input';
        input.placeholder = anyDomain ? 'name@theircompany.co.uk' : 'firstname.surname';
        input.autocomplete = 'off';
        input.autocapitalize = 'off';
        input.spellcheck = false;
        input.value = emailMap.get(m.name) || '';
        input.setAttribute('aria-label', `Work email address for ${m.name}`);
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
        errorEl.id = `emailSetError${++_emailForms}`;   // one per form: a hidden one keeps its own
        // `role="alert"` alone: an `aria-live="polite"` beside it would contradict it.
        errorEl.setAttribute('role', 'alert');

        /** @param {string} msg @param {HTMLElement|null} [at]  the box, where it is what is wrong */
        const sayError = (msg, at = null) => { setStatus(errorEl, msg && `⚠ ${msg}`); markFault([input], errorEl.id, at); };

        form.append(input, saveBtn, errorEl);
        acts.after(form);
        input.select();

        saveBtn.addEventListener('click', async () => {
            const email = full(input.value);
            if (email) input.value = email;
            // The one decision (contactEmailProblem, email-utils.js) Settings and the rules share.
            const problem = contactEmailProblem(email, m.name);
            if (problem) {
                sayError(contactEmailProblemWords(problem, { empty: 'Enter their work email address, or select Cancel.', whose: 'a' }), input);
                input.focus(); return;
            }
            const hadFocus = document.activeElement === saveBtn;
            // Held while the save is out: the row is redrawn as it lands, over anything typed meanwhile.
            saveBtn.disabled = true; saveBtn.textContent = 'Saving…'; sayError(''); input.readOnly = true;
            // A save cannot be called back, so the row's Cancel is held.
            form.dataset.state = 'saving';
            const heldBtn = emailBtnOf(m.name);
            if (heldBtn) heldBtn.disabled = true;
            try {
                await withSlowSaveNotice(saveStaffContact(m.name, email));
                contacts.wrote();
                emailMap.set(m.name, email);
                // A saved address supersedes a removal that failed.
                ledger.setSaid(m.name, { removeError: undefined, removeUnknown: undefined });
                const was = document.activeElement;
                form.remove();
                if (parked.get(m.name) === form) { parked.delete(m.name); sayParked(); }
                redrawMember(m.name);
                if (focusWasHere(was)) focusEmailBtnOf(m.name);
                catchUp();
            } catch (e) {
                console.error('[AccountStatus] email save failed', e);
                // An UNKNOWN outcome keeps Save off: the gate would refuse a second (AUTH_AND_SESSIONS 21/22).
                const unknown = isUnknownOutcome(e);
                sayError(writeFailureLine(e, { failed: 'Couldn’t save', what: 'this save', whereToCheck: 'this list' }));
                saveBtn.disabled = unknown; saveBtn.textContent = 'Save'; input.readOnly = false;
                form.dataset.state = unknown ? 'unconfirmed' : 'failed';
                if (parked.get(m.name) === form) sayParked();
                const btn = emailBtnOf(m.name);
                if (btn) btn.disabled = false;
                if (hadFocus && focusWasHere(document.activeElement)) (unknown ? input : saveBtn).focus({ preventScroll: true });
            }
        });

        input.addEventListener('keydown', e => {   // isComposing: the Enter that accepts an input method's suggestion must not save half-typed text
            if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); saveBtn.click(); }
            // Focus the row's button as it is NOW, not the page: the row may have been redrawn around this form.
            if (e.key === 'Escape' && formState(form) !== 'saving') {
                closeForm(form, m.name);
                (emailBtnOf(m.name) ?? setBtn).focus();
            }
        });
    }

    async function removeEmail(/** @type {any} */ m, /** @type {HTMLButtonElement} */ removeBtn) {
        // Two taps rather than a dialog, which keeps the inline row flow; a double tap is not a yes.
        if (!twoTap(removeBtn, 'Remove?', REMOVE_WORDS, `Remove? Select again to remove the email for ${m.name}`)) return;
        // Disarmed as the delete starts, or leaving it would put the old words back over "Removing…".
        disarmConfirm(removeBtn, REMOVE_WORDS);
        // What the last removal said is superseded.
        ledger.setBusy(m.name, 'remove', true);
        ledger.setSaid(m.name, { removeError: undefined, removeUnknown: undefined });
        const pressedRow = rowOf(m.name) ?? /** @type {HTMLElement|null} */ (removeBtn.closest('.acct-row'));
        if (pressedRow) paintRemove(pressedRow, m.name, ledger);
        try {
            await withSlowSaveNotice(deleteStaffContact(m.name));
            ledger.setBusy(m.name, 'remove', false);
            contacts.wrote();
            emailMap.delete(m.name);
            const was = document.activeElement;
            redrawMember(m.name);
            if (focusWasHere(was)) focusEmailBtnOf(m.name);
            catchUp();
        } catch (e) {
            console.error('[AccountStatus] email remove failed', e);
            ledger.setBusy(m.name, 'remove', false);
            // Never silent: KEPT in the ledger, so the row says it whenever it is next drawn.
            const row = rowOf(m.name);
            tell(m.name, { unseen: !row, removeUnknown: isUnknownOutcome(e),
                removeError: writeFailureLine(e, { failed: 'Couldn’t remove', what: 'this removal', whereToCheck: 'this list' }) });
            if (row) paintRemove(row, m.name, ledger);
            sayParked();
            catchUp();
        }
    }

    /**
     * Put focus back on the member's button after a pop-up about them has closed, where the close dropped it: the button
     * that opened it was disabled meanwhile, or has been redrawn away.
     * @param {string} name
     */
    const focusCodeBtn = (name) => {
        const at = document.activeElement;
        if (!at || at === document.body || at.closest('.dialog-overlay:not(.visible)')) codeBtnOf(name)?.focus();
    };

    /**
     * Tell the admin what became of a reset or a code, AFTER it. "OK" alone: a "Cancel" would read as a way to undo it.
     * @param {string} name @param {{ title?: string, message: string }} note
     */
    const report = (name, note) => confirmDialog({ ...note, confirmLabel: 'OK', cancelLabel: null })
        .then(() => focusCodeBtn(name))
        // Nobody awaits a report, so a failure here is logged, never left unhandled.
        .catch((/** @type {{ message?: string }|null|undefined} */ err) => console.warn('[Operations] The report could not be shown or closed:', err?.message));

    /** A member's code or reset is out: what the last one said is superseded. @param {'code'|'reset'} what @param {string} name @param {HTMLButtonElement} btn */
    function started(what, name, btn) {
        ledger.setBusy(name, what, true);
        ledger.setSaid(name, { code: undefined, reset: undefined });
        paintCode(codeBtnOf(name) ?? btn, name, ledger);
    }

    /** It failed: said in the ledger, on the row and in a pop-up. @param {'code'|'reset'} what @param {string} name @param {{ retry: boolean, note: { title: string, message: string } }} failure */
    function failed(what, name, { retry, note }) {
        ledger.setBusy(name, what, false);
        const live = codeBtnOf(name);
        tell(name, { [what]: retry ? 'retry' : undefined, unseen: retry && !live });
        if (live) paintCode(live, name, ledger);
        sayParked();
        catchUp();
        report(name, note);
    }

    /**
     * It SUCCEEDED, and the receipt is KEPT for a row the filter hid.
     * @param {'code'|'reset'} what @param {string} name @param {HTMLButtonElement} btn
     */
    async function landed(what, name, btn) {
        ledger.setBusy(name, what, false);
        const live = codeBtnOf(name);
        tell(name, { [what]: 'done', unseen: !live });
        if (live) paintCode(live, name, ledger);
        await rereadRow(what, name, btn);
        sayParked();
        catchUp();
    }

    /**
     * Read the password statuses again for one member's row. Best-effort: a failure never shows "Try again".
     * @param {'code'|'reset'} what @param {string} name @param {HTMLButtonElement} btn
     */
    async function rereadRow(what, name, btn) {
        try {
            await statuses.read();
            // Focus that was on this button, or had fallen to the page from it, follows the row.
            const follow = document.activeElement === btn || document.activeElement === document.body;
            redrawMember(name);   // this row alone: another may hold a form being typed in
            if (follow) codeBtnOf(name)?.focus();
        } catch (e) {
            console.warn(`[Operations] status refresh after a ${what} failed (what the ${what} did stands):`, e);
        }
    }

    /** Whose phone the last question was told is lost. The next one (the Reset instead of a code, "Try again") starts with that
     *  tick: missed, it would send the reset notice to that phone. Cancel, or an answer, starts afresh. @type {Set<string>} */
    const lostPhones = new Set();
    /** Ask, and keep the tick for the next question. @param {string} name @param {ReturnType<typeof codeQuestion>|ReturnType<typeof resetQuestion>} question */
    const askAbout = async (name, question) => {
        const answer = await confirmWithOption(question);
        if (answer.option) lostPhones.add(name); else lostPhones.delete(name);
        return answer;
    };

    async function giveCode(/** @type {string} */ name, /** @type {HTMLButtonElement} */ btn) {
        if (nextAct(name, ledger) === 'reset') return doReset(name, btn);   // "Try again" after a reset that failed
        const { confirmed, option: lostDevice, other } = await askAbout(name, codeQuestion(name, lostPhones.has(name)));
        if (other) return doReset(name, btn);
        if (!confirmed) return;
        started('code', name, btn);
        /** @type {import('./account-calls.js').CodeAnswer} */ let result;
        try {
            result = await issueRecoveryCode(name, { lostDevice });
        } catch (e) {
            console.warn('[Operations] issueRecoveryCode failed:', e);
            failed('code', name, codeFailure(name, e, { lostDevice }));
            // A lost phone's code shuts the account out first, so the row may no longer be true.
            if (lostDevice) await rereadRow('code', name, btn);
            return;
        }
        if (typeof result?.code !== 'string' || !result.code) {
            console.warn('[Operations] issueRecoveryCode answered without a code');   // never the answer itself
            failed('code', name, codeFailure(name, null, { lostDevice }));
            return;
        }
        lostPhones.delete(name);
        // SHOWN FIRST: it is the only copy, and nothing after it may stand in its way.
        showCode(result.code, codeGiven(name, result, { lostDevice })).then(() => focusCodeBtn(name));
        onRequestAnswered?.();
        await landed('code', name, btn);
    }

    async function doReset(/** @type {string} */ name, /** @type {HTMLButtonElement} */ btn) {
        // Every word about a reset is operations-reset.js's, beside the reasoning for what each may claim.
        const { confirmed, option: lostDevice } = await askAbout(name, resetQuestion(name, lostPhones.has(name)));
        if (!confirmed) {
            // "Try again" turned down: the button offers a code again, or this person could not be given one until a reload.
            if (ledger.said(name).reset === 'retry') ledger.setSaid(name, { reset: undefined });
            const live = codeBtnOf(name);
            if (live) paintCode(live, name, ledger);
            return;
        }
        started('reset', name, btn);
        /** @type {any} */ let result;
        try {
            result = await resetMemberPassword(name, { lostDevice });
        } catch (e) {
            console.warn('[Operations] resetMemberPassword failed:', e);
            // A timeout or a refusal offers no Retry: one may have landed, the other cannot change.
            failed('reset', name, resetFailure(name, e, { lostDevice }));
            return;
        }
        lostPhones.delete(name);
        // Null when the row's own receipt says it all.
        const outcome = resetOutcome(name, result, { lostDevice });
        if (outcome) {
            console.warn('[Operations] resetMemberPassword partial:',
                         { revoked: result?.revoked, notified: result?.notified, lostDevice: result?.lostDevice });
            report(name, outcome);   // the reset itself already succeeded
        }
        onRequestAnswered?.();
        await landed('reset', name, btn);
    }

    /** The maps have moved on from the list on the page. */
    let behind = false;
    /**
     * Draw what a re-read brought. Not under an open email form, nor while a code, reset or removal is out: each of
     * those asks again as it ends. Ask the LEDGER, never "is anything disabled": a Remove whose outcome is unknown stays
     * disabled for good, and would stop every later redraw.
     */
    function catchUp() {
        if (!behind || listEl.querySelector('.email-set-form') || ledger.anyBusy()) return;
        const putBack = keepPlace(listEl);
        renderForGrade(filterSelect.value);
        putBack();
    }

    try {
        await sessionReady;
        await Promise.all([contacts.read(), statuses.read()]);
        content.removeAttribute('aria-busy');

        content.innerHTML = '';
        const filterRow = document.createElement('div');
        filterRow.className = 'email-filter-row';
        filterSelect = document.createElement('select');
        filterSelect.id = 'acctGradeFilter';
        filterSelect.className = 'email-filter-select';
        filterSelect.setAttribute('aria-label', 'Filter by grade');
        // `CONFIG.GRADE_ORDER`, so a new grade is a filter as soon as it exists.
        [['', 'All grades'], ...CONFIG.GRADE_ORDER.map((/** @type {string} */ g) => [g, g])].forEach(([val, lbl]) => {
            const opt = document.createElement('option'); opt.value = val; opt.textContent = lbl; filterSelect.appendChild(opt);
        });
        filterRow.appendChild(filterSelect);
        content.appendChild(filterRow);
        // Enhanced HERE, not in the page's `initSelectSheets` call: this select does not exist at boot, so an id
        // there would be skipped silently for ever.
        enhanceSelect(filterSelect, { title: 'Show which grade?', subtitle: 'The list below shows only that grade.', createLightbox });

        summaryEl = document.createElement('div');
        summaryEl.className = 'acct-summary';
        summaryEl.setAttribute('aria-live', 'polite');
        filterRow.appendChild(summaryEl);   // beside the filter wherever the card holds both

        parkedEl = document.createElement('p');
        parkedEl.className = 'acct-parked-note note-box note-box--amber';
        parkedEl.setAttribute('role', 'status');
        parkedEl.hidden = true;
        content.appendChild(parkedEl);

        listEl = document.createElement('div');
        listEl.className = 'acct-status-list';
        content.appendChild(listEl);

        filterSelect.addEventListener('change', () => renderForGrade(filterSelect.value));
        renderForGrade('');
        refreshDrawnStatus = async () => {
            try {
                await Promise.all([contacts.read(), statuses.read()]);
                behind = true;
                catchUp();
            } catch (e) {
                console.warn('[Operations] account status refresh failed:', e);   // best-effort: the rows stay as read
            }
        };
    } catch (e) {
        console.error('[AccountStatus] could not be loaded', e);   // or a fault in the drawing would read as the connection's, and leave no trace
        content.removeAttribute('aria-busy');   // finished, even on a failed load (a11y)
        cardLoadError(content, 'Couldn’t load the account status — check your connection.', () => initAccountStatus({ onRequestAnswered }));
    }
    return handle;
}

/** The drawn card's re-read, replaced when a Try again draws a new card. */
let refreshDrawnStatus = async () => {};

/**
 * The reset-request queue: read-only plus a Clear; the code or reset itself is Account status's button. Written ONLY by
 * the server (firestore.rules), its names from the server's member list, never the request body. Given the
 * Needs-attention strip and its card's collapse handle, which it opens when there is something to action. Returns the
 * load, for a deep link and a return to the tab to call again.
 * @param {{ attention: { report(item: string, n: number): void, unchecked(item: string): void },
 *   card: { setOpen(open: boolean): void } }} deps
 * @returns {(opts?: { autoOpen?: boolean }) => Promise<void>}
 */
export function createResetRequests({ attention, card: resetRequestsCard }) {
    let _rrLoading = false;
    let _rrReloadPending = false;
    let _rrPendingOpen = false;   // a queued reload inherits the strongest ask it stood in for
    let _rrRefocus = false;       // a Clear landed: the redraw it asked for takes its button away, and focus with it
    /**
     * Focus the next Clear, or the list when none is left — only where the redraw dropped it.
     * @param {HTMLElement} content
     */
    const refocus = (content) => {
        if (document.activeElement && document.activeElement !== document.body) return;
        const next = /** @type {HTMLElement|null} */ (content.querySelector('.btn-rr-clear:not([disabled])'));
        if (!next) content.tabIndex = -1;
        (next ?? content).focus({ preventScroll: true });
    };
    /** @param {{ autoOpen?: boolean }} [opts] */
    async function initResetRequests({ autoOpen = true } = {}) {
        const content = document.getElementById('resetRequestsContent');
        const chip    = document.getElementById('resetRequestsCountChip');
        if (!content) return;
        // A refresh during a load is QUEUED, never dropped or raced: the last word must belong to a load started
        // AFTER the last Clear, or an older snapshot repaints a cleared row as a ghost.
        if (_rrLoading) { _rrReloadPending = true; _rrPendingOpen = _rrPendingOpen || autoOpen; return; }
        _rrLoading = true;
        // THE PLACE A CLEAR HANDS ON IS ITS OWN READ'S: not one already out, whose list still holds the row, nor one an hour
        // later should its own have failed.
        const afterClear = _rrRefocus;
        _rrRefocus = false;
        content.setAttribute('aria-busy', 'true');
        try {
            await sessionReady;
            const requests = await withClaimRetry(getResetRequests);
            content.removeAttribute('aria-busy');
            if (chip) chip.textContent = requests.length ? String(requests.length) : '';
            attention.report('resets', requests.length);
            if (!requests.length) {
                // The same "all clear" as the Error Log's: a quieter one reads as "not loaded yet".
                content.innerHTML = '<p class="email-count-done"><span aria-hidden="true">✓</span> No outstanding requests.</p>';
                if (afterClear) refocus(content);
                return;
            }
            // Open when there IS a request: somebody is locked out right now, and this card is collapsed by default.
            if (autoOpen) resetRequestsCard.setOpen(true);
            const putBack = keepPlace(content);   // a re-read on return to the tab must not take the keyboard out of its row
            content.innerHTML = `<div class="rr-list">${requests.map(r => {
                // Escaped although the writer is server-validated: a crafted name could retarget Clear.
                const safeName = escapeHtml(r.memberName);
                const when = r.requestedAt?.toDate?.() ? relativeTime(r.requestedAt.toDate()) : 'recently';
                const again = (Number(r.count) || 1) > 1 ? ` · asked ${Number(r.count)} times` : '';
                // No account, or a DISABLED one, which a code and a reset refuse: the remedy is Set up accounts. The sign-in
                // cannot tell the member, which would leak who is provisioned. An ABSENT `provisioned` means the
                // lookup failed — unknown, so no guess.
                const remedy = r.provisioned === false || r.disabled === true
                    ? `<span class="rr-remedy rr-remedy--setup">${r.disabled === true ? 'Account disabled' : 'No account yet'} — run Set up accounts</span>`
                    // Five wrong tries stopped their code. A colleague's slip or somebody guessing: only asking tells.
                    : r.codeStopped === true
                        ? '<span class="rr-remedy">Their code was stopped after five wrong tries. Ask if that was them, then give another below in Account status</span>'
                    : r.provisioned === true
                        ? '<span class="rr-remedy">Give a code below in Account status</span>'
                        : '<span class="rr-remedy">Check the account below</span>';
                return `<div class="rr-row" data-row="${safeName}">
                    <div class="rr-main"><strong>${safeName}</strong><span class="rr-when">${escapeHtml(when)}${again}</span></div>
                    ${remedy}
                    <button type="button" class="btn-rr-clear" data-member="${safeName}" aria-label="Clear the request from ${safeName}">Clear</button>
                </div>`;
            }).join('')}</div>`;
            content.querySelectorAll('.btn-rr-clear').forEach(btn => {
                btn.addEventListener('click', async () => {
                    const name = /** @type {HTMLElement} */ (btn).dataset.member || '', hadFocus = document.activeElement === btn;
                    /** @type {HTMLButtonElement} */ (btn).disabled = true;
                    const row = btn.closest('.rr-row');
                    row?.querySelector('.rr-error')?.remove();
                    try { await withSlowSaveNotice(clearResetRequest(name)); _rrRefocus = true; initResetRequests(); }
                    catch (e) {
                        // An UNKNOWN outcome keeps the button off: the gate would refuse a second.
                        const unknown = isUnknownOutcome(e);
                        /** @type {HTMLButtonElement} */ (btn).disabled = unknown;
                        const msg = document.createElement('span');
                        msg.className = 'rr-error'; msg.setAttribute('role', 'alert');
                        msg.textContent = writeFailureLine(e, { failed: 'Couldn’t clear', what: 'this clear', whereToCheck: 'this list' });
                        // The list may have been redrawn while the delete was out: report on the row on the page NOW.
                        const live = row?.isConnected ? row
                            : [...content.querySelectorAll('.btn-rr-clear')].find(b => /** @type {HTMLElement} */ (b).dataset.member === name)?.closest('.rr-row');
                        if (live && live !== row && unknown) /** @type {HTMLButtonElement|null} */ (live.querySelector('.btn-rr-clear'))?.setAttribute('disabled', '');
                        live?.querySelector('.rr-error')?.remove();
                        live?.append(msg);
                        if (hadFocus && !unknown && focusWasHere(document.activeElement)) /** @type {HTMLElement|null|undefined} */ (live?.querySelector('.btn-rr-clear'))?.focus({ preventScroll: true });
                    }
                });
            });
            putBack();
            if (afterClear) refocus(content);
        } catch (e) {
            console.error('[ResetRequests] could not be loaded', e);
            content.removeAttribute('aria-busy');
            if (chip) chip.textContent = '';   // a stale count above an error panel
            // An absent item would read as nothing outstanding (owner decision).
            attention.unchecked('resets');
            cardLoadError(content, 'Couldn’t load the password reset requests — check your connection.', () => initResetRequests());
        } finally {
            _rrLoading = false;
            // The refresh that arrived mid-load. Not awaited: this IS the tail of the load it was queued behind.
            if (_rrReloadPending) { const open = _rrPendingOpen; _rrReloadPending = false; _rrPendingOpen = false; initResetRequests({ autoOpen: open }); }
        }
    }
    return initResetRequests;
}
