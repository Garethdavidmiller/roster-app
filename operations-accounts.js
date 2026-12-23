// @ts-check
/**
 * operations-accounts.js — the Account status and Password Reset Requests cards on operations.html.
 *
 * Owns: Account status — every sign-in member's work email (Set / Edit / Remove) and password posture, with the
 *   break-glass Reset — and the reset-request queue behind the sign-in's "ask the admin to reset your password".
 * Does NOT own: what a Reset asks and says (operations-reset.js), Set up accounts and the sign-in audit
 *   (operations-account-setup.js), the Needs-attention strip (operations-attention.js), or the cards' collapse
 *   toggles and deep links (operations-app.js, which wires these two).
 * Edit here for: either card's lists, their saves and their focus. ONE row — what it draws, and the ledger of what is
 *   on its way or was last said about a member — is operations-account-row.js.
 *
 * Every read waits for `sessionReady` and goes through `withClaimRetry`: just after "Set up accounts" the token may
 * not carry the `admin` claim yet, and one refresh picks it up. Every write says when the server is slow to answer
 * (slow-save.js), and an UNKNOWN outcome says so and stays off (AUTH_AND_SESSIONS 21/22).
 */
import { CONFIG, signInMembers, getMembersForGrade } from './roster-data.js';
import { escapeHtml } from './html-utils.js';
import { CONTACT_EMAIL_MAX, contactEmailProblem, workEmailFrom, emailMayBeAnyDomain } from './email-utils.js';
import { getAllStaffContacts, saveStaffContact, deleteStaffContact, getAllPasswordStatus, resetMemberPassword,
         getResetRequests, clearResetRequest, withClaimRetry } from './firebase-client.js';
import { isPasswordMigrated } from './auth-identity.js';
import { isUnknownOutcome, writeFailureLine } from './claim-retry.js';
import { cardLoadError, relativeTime, keepPlace } from './operations-reports.js';
import { enhanceSelect } from './select-sheet.js';
import { resetQuestion, resetFailure, resetOutcome } from './operations-reset.js';
import { twoTap, disarmConfirm } from './two-tap.js';
import { sessionReady } from './session.js';
import { confirmDialog, confirmWithOption, createLightbox } from './overlay.js';
import { withSlowSaveNotice } from './slow-save.js';
import { createRowLedger, buildAccountRow, paintReset, paintRemove, say, sayEmail } from './operations-account-row.js';
import { reportWork } from './unsaved-work.js';

/**
 * Account status: one per-member table joining getAllStaffContacts + getAllPasswordStatus (both admin-only) — the
 * work email (Set/Edit/Remove) and the password posture with a break-glass Reset. AUTH_AND_SESSIONS.md → "Password
 * migration status". A failed load offers Try again, which runs this again.
 *
 * Returns `refresh`, which reads the password statuses again and redraws the rows: Set up accounts can take an account
 * back to the surname default, and rows read once at load would go on saying "Own" until a reload. It always reaches
 * the card that is drawn now, a Try again's included, and leaves an open email form alone (the admin may be typing in
 * it).
 * @returns {Promise<{ refresh: () => Promise<void> }>}
 */
export async function initAccountStatus() {
    const handle = { refresh: () => refreshDrawnStatus() };
    const contentEl = document.getElementById('accountStatusContent');
    if (!contentEl) return handle;
    const content = /** @type {HTMLElement} */ (contentEl);
    // Eligible = everybody who can sign in, grade by grade (`signInMembers`): the roster, the managers and
    // Other Staff, who are off the calendar but login-capable; no leavers. Everyone listed has Settings too,
    // so this card is a convenience for them, not the only route.
    const eligible = signInMembers();
    /** @type {Map<string, string>} name → work email */
    let emailMap = new Map();
    /** @type {Map<string, any>} name → passwordStatus doc */
    let statusMap = new Map();

    /** Migrated ⇔ passwordSetAt present AND at least as new as any admin resetAt (AUTH_AND_SESSIONS.md →
     *  "Password migration status").
     *  isPasswordMigrated (auth-identity.js) is the single, unit-tested source. */
    const migrated = (/** @type {string} */ name) => isPasswordMigrated(statusMap.get(name));

    /** @type {HTMLSelectElement} */ let filterSelect;
    /** Focus the grade filter when a re-render has taken away the row the admin was on. NOT
     *  `filterSelect.focus()` — the enhanced select is 1px and `aria-hidden`, so that sends a
     *  keyboard user off the page; the trigger is what they see. Rule: select-sheet-parity. Without
     *  scrolling: the filter is at the top of a long list, and the page jumped there. */
    const focusGradeFilter = () =>
        /** @type {HTMLElement|null} */ (document.getElementById('acctGradeFilterTrigger') ?? filterSelect)?.focus({ preventScroll: true });
    /** After a work email is saved or removed the list is redrawn, so focus goes back to the member's own
     *  Set email / Edit button in the NEW row — where the admin was, with the page left where it is — and to
     *  the grade filter only if the row is gone. @param {string} name */
    const focusEmailBtnOf = (name) => {
        const btn = emailBtnOf(name);
        if (btn) btn.focus({ preventScroll: true }); else focusGradeFilter();
    };
    /** @type {HTMLElement} */ let summaryEl;
    /** @type {HTMLElement} */ let listEl;
    /** @type {HTMLElement|null} */ let parkedEl = null;   // whose email form the filter is hiding (`parked`)

    /**
     * Where an email form is, as its `data-state` says: 'editing' —
     * open, and the admin's to close, or any other form's opening closes it; 'saving' — its save is out, so it stays open
     * and its row's Cancel is held; 'failed' — its save was REFUSED, so it stays, address and failure, until the admin
     * cancels it or tries again; 'unconfirmed' — its OUTCOME IS UNKNOWN (signed out mid-save, `isUnknownOutcome`): it may
     * have saved, so nothing may say it did not, and Save stays off (AUTH_AND_SESSIONS 21/22). Saved, it is gone: the row
     * is redrawn with the address.
     * @param {HTMLElement} f @returns {'editing'|'saving'|'failed'|'unconfirmed'}
     */
    const formState = (f) => /** @type {'editing'|'saving'|'failed'|'unconfirmed'|undefined} */ (f.dataset.state) ?? 'editing';
    /** A member's Set email / Edit (Cancel while their form is open), with the email map's word for it. @param {Element} btn @param {string} nm */
    const sayEmailOf = (btn, nm) => sayEmail(btn, nm, emailMap.has(nm));

    // Close every open email form and restore each Set/Edit button to its resting label — except a form whose save is
    // still out, or whose save FAILED: each stays where it is, the one so its answer has somewhere to be said, the
    // other because its address was never saved and is the admin's work, which opening another colleague's form must
    // not throw away, parked or shown. Only the admin's Cancel or Escape, or a save that lands, closes one
    // (`formState`). Opening another member's form beside it is fine; the two never touch.
    function closeAllEmailForms() {
        for (const [name, f] of parked) if (formState(f) === 'editing') parked.delete(name);
        sayParked();
        listEl.querySelectorAll('.email-set-form').forEach(f => {
            if (formState(/** @type {HTMLElement} */ (f)) !== 'editing') return;
            const r = /** @type {HTMLElement|null} */ (f.closest('.acct-row'));
            f.remove();
            const b = r?.querySelector('.email-set-btn:not(.email-set-btn--remove)');
            if (r && b) sayEmailOf(b, r.dataset.member || '');
        });
    }

    /** The members a grade's filter lists — a grade's logins as the sign-in card lists them (`getMembersForGrade`),
     *  never a second rule of "which grade". @param {string} grade */
    function poolFor(grade) {
        const inGrade = new Set(getMembersForGrade(grade).map(m => m.name));
        return grade ? eligible.filter(m => inGrade.has(m.name)) : eligible;
    }

    /** The counts over the list. @param {any[]} pool */
    function renderSummary(pool) {
        const withEmail = pool.filter(m => emailMap.has(m.name)).length;
        const withPw    = pool.filter(m => migrated(m.name)).length;
        summaryEl.innerHTML =
            `<span class="acct-stat"><span class="acct-stat-num">${withEmail}</span>/${pool.length} work email</span>` +
            `<span class="acct-stat"><span class="acct-stat-num">${withPw}</span>/${pool.length} own password</span>`;
    }

    /**
     * What is still on its way, by member, and what the last answer said — a reset or an email removal. A redraw
     * rebuilds a row from the maps, so a row is drawn from THIS (operations-account-row.js's header), and each answer
     * finds the row as it is NOW, or leaves its word here for the row's next drawing.
     */
    const ledger = createRowLedger();

    /**
     * Carry an email form from a row being replaced into its new row, typing, caret and all: a form whose save is out
     * must stay where its answer — a failure included — can be said, and a half-typed address is the admin's work.
     * Returns what puts the caret back, to run once the new row is in the page.
     * @param {HTMLElement|null|undefined} keep the form, from the row going or from `parked` @param {HTMLElement} row @param {string} name
     * @returns {() => void}
     */
    function carryForm(keep, row, name) {
        if (!keep) return () => {};
        parked.delete(name);
        // Moving a box takes the focus out of it, so a box being typed in gets it back, where the typing was.
        const typing = keep.contains(document.activeElement) ? /** @type {HTMLInputElement} */ (document.activeElement) : null;
        const at = typing && 'selectionStart' in typing ? [typing.selectionStart, typing.selectionEnd] : null;
        row.querySelector('.acct-row-email')?.after(keep);
        const b = /** @type {HTMLButtonElement|null} */ (row.querySelector('.email-set-btn:not(.email-set-btn--remove)'));
        if (b) { say(b, 'Cancel', `Cancel editing the email for ${name}`); b.disabled = formState(keep) === 'saving'; }
        return () => {
            if (!typing) return;
            typing.focus({ preventScroll: true });
            if (at) try { typing.setSelectionRange(at[0], at[1]); } catch { /* a type="email" box may refuse a selection */ }
        };
    }

    /**
     * The open email forms of members the filter has stopped listing, by member. A grade filter that leaves a colleague
     * out must not throw their form away with their row — a half-typed address, or a save still out whose failure would
     * go to a form nobody can see. Parked, the form goes on working (its save still answers into it), comes back
     * with the row, and the note under the counts says whose is waiting.
     * @type {Map<string, HTMLElement>}
     */
    const parked = new Map();

    // ── WHAT LEAVING WOULD LOSE (unsaved-work.js) ──
    // The forms are this card's work, so the card reports them, and every way off the page asks (unsaved-work.js →
    // `workAtRisk`): an address refused or unconfirmed, one still saving, or one typed that differs from what is stored.
    // Without it a refused address would be lost to the drawer's Calendar link without a word. A form opened and
    // left as it was holds nothing. Shown and parked forms alike; the worst is reported.
    /** @type {import('./unsaved-work.js').WorkState[]} */
    const WORST_FIRST = ['unconfirmed', 'failed', 'saving', 'editing'];
    reportWork('a work email', () => {
        const forms = new Set([...(listEl?.querySelectorAll('.email-set-form') ?? []), ...parked.values()]);
        const held = [...forms].map(f => {
            const state = formState(/** @type {HTMLElement} */ (f));
            if (state !== 'editing') return state;
            const typed = /** @type {HTMLInputElement|null} */ (f.querySelector('.email-set-input'))?.value.trim() ?? '';
            return typed !== (emailMap.get(/** @type {HTMLElement} */ (f).dataset.member ?? '') ?? '') ? 'editing' : null;
        });
        return WORST_FIRST.find(w => held.includes(w)) ?? null;
    });
    // A Reset's answer is on this card and nowhere else ("no reset notice reached their devices"), so while one is out it is
    // work an update's reload would lose.
    reportWork('a password reset', () => (ledger.anyBusy() ? 'saving' : null));
    function sayParked() {
        if (!parkedEl) return;
        const names = [...parked.keys()];
        // A form whose save failed says so in as many words: "any answer is waiting in it" would leave the admin to
        // guess that the answer was a failure.
        const stateOf = (/** @type {string} */ n) => formState(/** @type {HTMLElement} */ (parked.get(n)));
        const failed = names.filter(n => stateOf(n) === 'failed');
        // …and one whose outcome is unknown says THAT, never "wasn't saved": it may have been.
        const unknown = names.filter(n => stateOf(n) === 'unconfirmed');
        const open = names.filter(n => !failed.includes(n) && !unknown.includes(n));
        // …and an answer to a Reset or a Remove that landed with the member's row off the page (the ledger's `unseen`).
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
        renderSummary(pool);
        // The rows going, by member, so an open form — one being saved above all — comes across (`carryForm`), and the
        // form of a member this grade does not list is parked until their row is back (`parked`).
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
     * Redraw ONE member's row, and the counts, once a write about them has landed — never the whole list: the admin may
     * have opened another colleague's form while this save was out, and redrawing every row would take that half-typed
     * address away. A form still open on THIS member's row (one opened again after its save started, or the Edit form
     * under a removal) is carried into the new row, typing and all.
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

    /** This member's row as the list holds it NOW — the one lookup every later answer uses. @param {string} name */
    const rowOf = (name) => /** @type {HTMLElement|undefined} */ ([...listEl.querySelectorAll('.acct-row')]
        .find(r => /** @type {HTMLElement} */ (r).dataset.member === name));
    /** Their Set email / Edit as the list holds it NOW. @param {string} name */
    const emailBtnOf = (name) => /** @type {HTMLButtonElement|null|undefined} */ (rowOf(name)?.querySelector('.email-set-btn:not(.email-set-btn--remove)'));
    /** Their Reset as the list holds it NOW — a redraw replaces the row's button. @param {string} name */
    const resetBtnOf = (name) => /** @type {HTMLButtonElement|null|undefined} */ (rowOf(name)?.querySelector('.btn-acct-reset'));

    /** Focus may follow a landed write to the member's new row only from where the write left it: the page, or a button or
     *  form of that row now gone. Never out of a box the admin has moved on to — that is where they are typing.
     *  Asked AFTER the redraw, when what has gone is gone. @param {Element|null} was  the focused element as the write landed */
    const focusWasHere = (was) => !was || was === document.body || !was.isConnected;

    /** One member's row, drawn from the maps and the ledger (operations-account-row.js). @param {{ name: string }} m */
    const buildRow = (m) => buildAccountRow(m, {
        ownPassword: migrated(m.name), email: emailMap.get(m.name), ledger,
        onReset: doReset, onEmail: toggleEmailForm, onRemove: removeEmail,
    });

    // The inline email Set/Edit form — shared by both the "no email" (Set) and "has email" (Edit)
    // buttons; injected after the email line inside the member's row.
    function toggleEmailForm(
        /** @type {HTMLElement} */ row,
        /** @type {HTMLElement} */ emailLine,
        /** @type {any} */ m,
        /** @type {HTMLButtonElement} */ setBtn,
    ) {
        const own = /** @type {HTMLElement|null} */ (row.querySelector('.email-set-form'));
        // Toggle: it was open, so this press was Cancel — the admin's own word, which closes this form, a failed one too,
        // and no other: a colleague's form opened beside a failed one is the admin's typing. Held while a save is out.
        if (own) {
            if (formState(own) !== 'saving') { own.remove(); sayEmailOf(setBtn, m.name); }
            return;
        }
        closeAllEmailForms();
        say(setBtn, 'Cancel', `Cancel editing the email for ${m.name}`);

        const form = document.createElement('div');
        form.className = 'email-set-form';
        form.dataset.state = 'editing';
        form.dataset.member = m.name;   // whose address it holds, for what leaving would lose (`reportWork`, above)
        form.setAttribute('role', 'group');
        form.setAttribute('aria-label', `Work email for ${m.name}`);

        // AN OTHER STAFF LOGIN'S ADDRESS MAY BE ON ANY DOMAIN (owner decision), as the staffContact rule
        // allows for their record alone: the whole address is typed, and nothing completes it to Chiltern's.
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
        // Completed by the one rule Settings and the save use (`workEmailFrom`), which leaves an address
        // whose `@` was deleted as it is, rather than adding the domain a second time.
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
        // `role="alert"` alone, as the removal's and the Clear's lines are: it is assertive by definition, and an
        // `aria-live="polite"` beside it would contradict it.
        errorEl.setAttribute('role', 'alert');

        form.append(input, saveBtn, errorEl);
        emailLine.after(form);
        input.select();

        saveBtn.addEventListener('click', async () => {
            // The one completion rule Settings uses too (`workEmailFrom`, email-utils.js).
            const email = full(input.value);
            if (email) input.value = email;
            // ONE DECISION, worded here (contactEmailProblem, email-utils.js): the one Settings asks, and the rule's.
            const problem = contactEmailProblem(email, m.name);
            if (problem) {
                errorEl.textContent = problem === 'not-chiltern' ? `Use a Chiltern work email (@${CONFIG.WORK_EMAIL_DOMAIN})`
                    : problem === 'too-long' ? `Too long — an email address can be up to ${CONTACT_EMAIL_MAX} characters`
                    : 'Please enter a valid email address';
                input.focus(); return;
            }
            // The box is held while the save is out: the row is redrawn when it lands,
            // so a correction typed meanwhile would vanish under the address that was saved.
            saveBtn.disabled = true; saveBtn.textContent = 'Saving…'; errorEl.textContent = ''; input.readOnly = true;
            // While it is out the form stays open whatever else is opened (`closeAllEmailForms`), and its row's Cancel
            // is held: a save cannot be called back.
            form.dataset.state = 'saving';
            const heldBtn = emailBtnOf(m.name);
            if (heldBtn) heldBtn.disabled = true;
            try {
                // Every write here says when the server is slow to answer (slow-save.js).
                await withSlowSaveNotice(saveStaffContact(m.name, email));
                emailMap.set(m.name, email);
                // A saved address supersedes a removal that failed: the row drawn next says what is true now.
                ledger.setSaid(m.name, { removeError: undefined, removeUnknown: undefined });
                const was = document.activeElement;
                form.remove();
                if (parked.get(m.name) === form) { parked.delete(m.name); sayParked(); }
                redrawMember(m.name);
                if (focusWasHere(was)) focusEmailBtnOf(m.name);
            } catch (e) {
                console.error('[AccountStatus] email save failed', e);
                // An UNKNOWN outcome says so and Save stays off — the gate would refuse a second (AUTH_AND_SESSIONS 21/22).
                const unknown = isUnknownOutcome(e);
                errorEl.textContent = writeFailureLine(e, { failed: 'Couldn’t save', what: 'this save', whereToCheck: 'this list' });
                saveBtn.disabled = unknown; saveBtn.textContent = 'Save'; input.readOnly = false;
                form.dataset.state = unknown ? 'unconfirmed' : 'failed';
                // A form parked by the grade filter: the note under the counts now says what became of it.
                if (parked.get(m.name) === form) sayParked();
                const btn = emailBtnOf(m.name);
                if (btn) btn.disabled = false;
            }
        });

        input.addEventListener('keydown', e => {   // not the Enter that accepts an input method's suggestion, which saved half-typed text
            if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); saveBtn.click(); }
            // Focus back to the button that opened the form, not to the page.
            // The row's button as it is NOW: the row may have been redrawn around this form (`redrawMember`).
            if (e.key === 'Escape' && formState(form) !== 'saving') {
                const btn = emailBtnOf(m.name) ?? setBtn;
                form.remove(); sayEmailOf(btn, m.name); btn.focus();
            }
        });
    }

    async function removeEmail(/** @type {any} */ m, /** @type {HTMLButtonElement} */ removeBtn) {
        // Admin's two-tap (no dialog — keeps the inline row flow), and a double tap is not a yes.
        if (!twoTap(removeBtn, 'Remove?', 'Remove', `Remove? Press again to remove the email for ${m.name}`)) return;
        // Disarmed as the delete starts, or leaving it would put "Remove" back over "Removing…".
        disarmConfirm(removeBtn, 'Remove');
        // Pressed again: what the last removal said is superseded, and the row says it is under way.
        ledger.setBusy(m.name, 'remove', true);
        ledger.setSaid(m.name, { removeError: undefined, removeUnknown: undefined });
        const pressedRow = rowOf(m.name) ?? /** @type {HTMLElement|null} */ (removeBtn.closest('.acct-row'));
        if (pressedRow) paintRemove(pressedRow, m.name, ledger);
        try {
            await withSlowSaveNotice(deleteStaffContact(m.name));
            ledger.setBusy(m.name, 'remove', false);
            emailMap.delete(m.name);
            const was = document.activeElement;
            redrawMember(m.name);
            if (focusWasHere(was)) focusEmailBtnOf(m.name);
        } catch (e) {
            console.error('[AccountStatus] email remove failed', e);
            ledger.setBusy(m.name, 'remove', false);
            // Never silent: it says which kind of failure, KEPT in the ledger, so every drawing of the member's row says
            // it — the row as the list holds it NOW (a redraw while it was out replaced the row it started from), or, with
            // the grade filter hiding them, the row when it is back, and the note under the counts meanwhile.
            const row = rowOf(m.name);
            ledger.setSaid(m.name, { unseen: !row, removeUnknown: isUnknownOutcome(e),
                removeError: writeFailureLine(e, { failed: 'Couldn’t remove', what: 'this removal', whereToCheck: 'this list' }) });
            if (row) paintRemove(row, m.name, ledger);
            sayParked();
        }
    }

    /**
     * Tell the admin what became of a reset, AFTER it: a report with one button, "OK" — a "Cancel" beside it
     * would read as a way to undo a reset that has already happened. Once it is read, focus goes back to the
     * member's Reset: the dialog hands it to the button that opened it, which the list's re-draw has usually
     * replaced by then, so it would fall to the page — or, as the report closes, still sit on its hidden OK
     * button.
     * @param {string} name @param {{ title?: string, message: string }} note
     */
    const report = (name, note) => confirmDialog({ ...note, confirmLabel: 'OK', cancelLabel: null })
        .then(() => {
            const at = document.activeElement;
            if (!at || at === document.body || at.closest('.dialog-overlay:not(.visible)')) resetBtnOf(name)?.focus();
        })
        // Fire-and-forget: nobody awaits a report, and the reset it describes has already happened, so a
        // failure here (the dialog, or handing focus back) is logged and nothing else — never a rejection
        // left unhandled in the console with no line to say what it was.
        .catch((/** @type {{ message?: string }|null|undefined} */ err) => console.warn('[Operations] The reset report could not be shown or closed:', err?.message));

    async function doReset(/** @type {string} */ name, /** @type {HTMLButtonElement} */ btn) {
        // Every word the admin reads about a reset — the question, its lost-phone box, each failure and
        // each outcome — is operations-reset.js's, beside the reasoning for what each one may claim.
        const { confirmed, option: lostDevice } = await confirmWithOption(resetQuestion(name));
        if (!confirmed) return;
        // Pressed again: what the last reset said is superseded.
        ledger.setBusy(name, 'reset', true);
        ledger.setSaid(name, { reset: undefined });
        paintReset(resetBtnOf(name) ?? btn, name, ledger);
        /** @type {any} */ let result;
        try {
            result = await resetMemberPassword(name, { lostDevice });
        } catch (e) {
            console.warn('[Operations] resetMemberPassword failed:', e);
            ledger.setBusy(name, 'reset', false);
            // A timeout or a refusal offers no Retry: one may have landed, the other cannot change. KEPT in the ledger, so
            // the row's Reset says it as the list holds it NOW, or when the grade filter shows the row again.
            const { retry, note } = resetFailure(name, e);
            const live = resetBtnOf(name);
            ledger.setSaid(name, { reset: retry ? 'retry' : undefined, unseen: retry && !live });
            if (live) paintReset(live, name, ledger);
            sayParked();
            report(name, note);
            return;
        }
        ledger.setBusy(name, 'reset', false);
        // Built from the stages the answer reports — null when the row's receipt below says it all.
        const outcome = resetOutcome(name, result, { lostDevice });
        if (outcome) {
            console.warn('[Operations] resetMemberPassword partial for', name,
                         { revoked: result?.revoked, stamped: result?.stamped, notified: result?.notified, lostDevice: result?.lostDevice });
            report(name, outcome);   // informational; the reset itself already succeeded
        }
        // Reset SUCCEEDED, and the row says so ("Reset ✓") wherever it is next drawn — the receipt is KEPT, so a row the
        // grade filter hid shows it when it is back. The status re-read is best-effort: if it fails, never show "Retry" (a
        // redundant second reset) — show done, and let the next load reconcile the table.
        ledger.setSaid(name, { reset: 'done', unseen: !resetBtnOf(name) });
        try {
            const fresh = await withClaimRetry(getAllPasswordStatus);
            statusMap = new Map(fresh.map(/** @param {any} s */ s => [s.memberName, s]));
            // The re-draw destroys this button; focus that was on it (or had already fallen to the
            // page, as it does from a disabled button) follows the row rather than vanishing.
            const follow = document.activeElement === btn || document.activeElement === document.body;
            // This member's row alone, as for an email (`redrawMember`): another row may hold a form being typed in.
            redrawMember(name);   // and a row on its default looks just as it did, so it says so
            if (follow) resetBtnOf(name)?.focus();
        } catch (e) {
            console.warn('[Operations] status refresh after reset failed (reset itself succeeded):', e);
            const live = resetBtnOf(name);
            if (live) paintReset(live, name, ledger);
        }
        sayParked();
    }

    try {
        await sessionReady;
        const [contacts, statuses] = await Promise.all([
            withClaimRetry(getAllStaffContacts),
            withClaimRetry(getAllPasswordStatus),
        ]);
        emailMap  = new Map(contacts.filter(/** @param {any} c */ c => c.workEmail).map(/** @param {any} c */ c => [c.memberName, c.workEmail]));
        statusMap = new Map(statuses.map(/** @param {any} s */ s => [s.memberName, s]));
        content.removeAttribute('aria-busy');

        // Build the static chrome once (filter + summary + list), then render rows.
        content.innerHTML = '';
        const filterRow = document.createElement('div');
        filterRow.className = 'email-filter-row';
        filterSelect = document.createElement('select');
        filterSelect.id = 'acctGradeFilter';
        filterSelect.className = 'email-filter-select';
        filterSelect.setAttribute('aria-label', 'Filter by grade');
        // Every grade the sign-in groups by (`CONFIG.GRADE_ORDER`), so a new grade is a filter as soon as it exists.
        [['', 'All grades'], ...CONFIG.GRADE_ORDER.map((/** @type {string} */ g) => [g, g])].forEach(([val, lbl]) => {
            const opt = document.createElement('option'); opt.value = val; opt.textContent = lbl; filterSelect.appendChild(opt);
        });
        filterRow.appendChild(filterSelect);
        content.appendChild(filterRow);
        // Enhanced HERE, not in the page's `initSelectSheets` call: this select does not exist
        // at boot, so an id there would be skipped silently and for ever. Enhance where built.
        enhanceSelect(filterSelect, { title: 'Filter by grade', createLightbox });

        summaryEl = document.createElement('div');
        summaryEl.className = 'acct-summary';
        summaryEl.setAttribute('aria-live', 'polite');
        content.appendChild(summaryEl);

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
                const fresh = await withClaimRetry(getAllPasswordStatus);
                statusMap = new Map(fresh.map(s => [s.memberName, s]));
                // Not under an open email form, nor while a reset or a removal is out: the next draw shows the new map. The
                // LEDGER, not a disabled button: a Remove whose outcome is unknown stays off for good, and a page that
                // read "anything disabled" as "anything out" never redrew again until a reload.
                if (listEl.querySelector('.email-set-form') || ledger.anyBusy()) return;
                const putBack = keepPlace(listEl);
                renderForGrade(filterSelect.value);
                putBack();
            } catch (e) {
                console.warn('[Operations] account status refresh failed:', e);   // best-effort: the rows stay as read
            }
        };
    } catch {
        content.removeAttribute('aria-busy');   // announce "finished" even on a failed load (a11y)
        cardLoadError(content, 'Couldn’t load the account status — check your connection.', () => initAccountStatus());
    }
    return handle;
}

/** The drawn Account status card's re-read — set once a card has drawn, so a Try again's new card replaces it. */
let refreshDrawnStatus = async () => {};

/**
 * The queue behind the sign-in's "ask the admin to reset your password": read-only plus a Clear; the reset is
 * Account status's button. Written ONLY by requestPasswordReset (firestore.rules), its names from the server-owned
 * member list, never the request body.
 *
 * The reset-request queue, given the Needs-attention strip it reports to and its card's collapse handle (which it opens
 * when there is something to action). Returns the load, which a deep link and a return to the tab call again.
 * @param {{ attention: { report(item: string, n: number): void, unchecked(item: string): void },
 *   card: { setOpen(open: boolean): void } }} deps
 * @returns {(opts?: { autoOpen?: boolean }) => Promise<void>}
 */
export function createResetRequests({ attention, card: resetRequestsCard }) {
    let _rrLoading = false;
    let _rrReloadPending = false;
    let _rrPendingOpen = false;   // a queued reload inherits the strongest ask it stood in for
    let _rrRefocus = false;       // a Clear landed: the redraw takes its button away, and focus with it
    /** Put focus on the next Clear, or the list when none is left — only where the redraw dropped it. @param {HTMLElement} content */
    const refocus = (content) => {
        if (!_rrRefocus) return;
        _rrRefocus = false;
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
        // A refresh during a load is QUEUED, never dropped or raced: the last word must belong to a load
        // started AFTER the last Clear, or an older snapshot repaints a cleared row as a ghost.
        if (_rrLoading) { _rrReloadPending = true; _rrPendingOpen = _rrPendingOpen || autoOpen; return; }
        _rrLoading = true;
        content.setAttribute('aria-busy', 'true');
        try {
            // After the session, and through the claim-retry, like the page's other admin reads.
            await sessionReady;
            const requests = await withClaimRetry(getResetRequests);
            content.removeAttribute('aria-busy');
            if (chip) chip.textContent = requests.length ? String(requests.length) : '';
            attention.report('resets', requests.length);
            if (!requests.length) {
                // "All clear" looks the same as the Error Log's, or the quieter one reads as "not loaded yet".
                content.innerHTML = '<p class="email-count-done"><span aria-hidden="true">✓</span> No outstanding requests.</p>';
                refocus(content);
                return;
            }
            // Auto-open when there IS something to action — an outstanding request is time-sensitive
            // (someone is locked out right now) and this card is collapsed by default.
            if (autoOpen) resetRequestsCard.setOpen(true);
            content.innerHTML = `<div class="rr-list">${requests.map(r => {
                // Escaped although the writer is server-validated: that control is three layers away, and
                // a crafted name could break out of data-member and retarget Clear.
                const safeName = escapeHtml(r.memberName);
                const when = r.requestedAt?.toDate?.() ? relativeTime(r.requestedAt.toDate()) : 'recently';
                const again = (Number(r.count) || 1) > 1 ? ` · asked ${Number(r.count)} times` : '';
                // No account (or a DISABLED one, which a reset refuses): the remedy is Set up accounts. The
                // sign-in cannot tell the member (it would leak who is provisioned); here it saves a wasted
                // round trip. An ABSENT `provisioned` means the lookup failed — unknown, so no guess.
                const remedy = r.provisioned === false || r.disabled === true
                    ? `<span class="rr-remedy rr-remedy--setup">${r.disabled === true ? 'Account disabled' : 'No account yet'} — run Set up accounts</span>`
                    : r.provisioned === true
                        ? '<span class="rr-remedy">Reset below in Account status</span>'
                        : '<span class="rr-remedy">Check the account below</span>';
                return `<div class="rr-row">
                    <div class="rr-main"><strong>${safeName}</strong><span class="rr-when">${escapeHtml(when)}${again}</span></div>
                    ${remedy}
                    <button type="button" class="btn-rr-clear" data-member="${safeName}" aria-label="Clear the request from ${safeName}">Clear</button>
                </div>`;
            }).join('')}</div>`;
            content.querySelectorAll('.btn-rr-clear').forEach(btn => {
                btn.addEventListener('click', async () => {
                    const name = /** @type {HTMLElement} */ (btn).dataset.member || '';
                    /** @type {HTMLButtonElement} */ (btn).disabled = true;
                    const row = btn.closest('.rr-row');
                    row?.querySelector('.rr-error')?.remove();
                    try { await withSlowSaveNotice(clearResetRequest(name)); _rrRefocus = true; initResetRequests(); }
                    catch (e) {
                        // An UNKNOWN outcome is said so, and the button stays off: the gate would refuse a second.
                        const unknown = isUnknownOutcome(e);
                        /** @type {HTMLButtonElement} */ (btn).disabled = unknown;
                        const msg = document.createElement('span');
                        msg.className = 'rr-error'; msg.setAttribute('role', 'alert');
                        msg.textContent = writeFailureLine(e, { failed: 'Couldn’t clear', what: 'this clear', whereToCheck: 'this list' });
                        // The list may have been redrawn while the delete was out (a queued reload, a
                        // notification tap): report on the row that is on the page NOW, not the old one.
                        const live = row?.isConnected ? row
                            : [...content.querySelectorAll('.btn-rr-clear')].find(b => /** @type {HTMLElement} */ (b).dataset.member === name)?.closest('.rr-row');
                        if (live && live !== row && unknown) /** @type {HTMLButtonElement|null} */ (live.querySelector('.btn-rr-clear'))?.setAttribute('disabled', '');
                        live?.querySelector('.rr-error')?.remove();
                        live?.append(msg);
                    }
                });
            });
            refocus(content);
        } catch {
            content.removeAttribute('aria-busy');
            if (chip) chip.textContent = '';   // a stale count above an error panel
            // The strip says it couldn't check: an absent item would read as nothing outstanding (owner decision).
            attention.unchecked('resets');
            cardLoadError(content, 'Couldn’t load the password reset requests — check your connection.', () => initResetRequests());
        } finally {
            _rrLoading = false;
            // Run the refresh that arrived mid-load, so a delete during a load is never the one whose
            // result is missing. Not awaited — this IS the tail of the load it was queued behind.
            if (_rrReloadPending) { const open = _rrPendingOpen; _rrReloadPending = false; _rrPendingOpen = false; initResetRequests({ autoOpen: open }); }
        }
    }
    return initResetRequests;
}
