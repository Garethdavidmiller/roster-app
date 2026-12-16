// @ts-check
/**
 * operations-account-row.js — ONE member's row on Operations → Account status, drawn from the state it is given, and
 * the ledger of what is still on its way or was last said about each member.
 *
 * Owns: the row's elements and their words (`buildAccountRow`), every row button's label and accessible name (`say`
 *   and the `say*` helpers), and the per-member ledger (`createRowLedger`): what is BUSY and what the last answer SAID.
 * Does NOT own: the list, the grade filter, the email form or any write — operations-accounts.js runs those and calls
 *   back into it; what a Reset asks and says is operations-reset.js's.
 * Edit here for: what a row shows, or what it remembers across a redraw.
 * Split out of operations-accounts.js on 16 Dec 2026 (an audit): `initAccountStatus` was one 510-line closure, and the
 * row's rules could be tested only through a hand-built page.
 *
 * ── A ROW IS DRAWN FROM THE LEDGER, NEVER FROM WHAT A BUTTON SAID ────────────────────────────────────────────────────
 *
 * The list is rebuilt from the maps on every redraw — the grade filter, a re-read after Set up accounts, another write
 * about the member — and a rebuilt row knows only what it is given. Two things went missing that way:
 *  - WHAT IS STILL ON ITS WAY (`busy`, a slow-save audit, 14 Dec 2026). A row rebuilt mid-reset drew Reset ready to
 *    press, so a second reset could go, and the answer then landed on a button that had gone.
 *  - WHAT THE LAST ANSWER SAID (`said`, an audit, 16 Dec 2026). A Reset or Remove whose answer landed while the grade
 *    filter hid the member wrote "Try again", "Reset ✓" or "Couldn't remove" onto a row no longer on the page; back on
 *    All grades the row was rebuilt plain, as if nothing had been pressed, so the admin could not tell whether a
 *    password had changed. The answer is now kept here and every drawing of the row shows it, until that button is
 *    next pressed (or, for a removal, until the member's email is saved). An answer that landed with the row off the
 *    page is UNSEEN until a drawing shows it, and the card's note under the counts names whose is waiting, as it does
 *    for a parked email form.
 */

/** @typedef {{ reset?: boolean, remove?: boolean }} Busy */
/**
 * What the last answer said about a member, kept until it is superseded.
 * `reset`: 'done' for "Reset ✓", 'retry' for "Try again". `removeError`: the removal's failure line, and `removeUnknown`
 * when its outcome is not known (the Remove stays off — AUTH_AND_SESSIONS 21/22). `unseen`: it landed with the row off
 * the page, and no drawing has shown it yet.
 * @typedef {{ reset?: 'done'|'retry', removeError?: string, removeUnknown?: boolean, unseen?: boolean }} Said
 */

/**
 * The per-member ledger a redraw draws from (the header).
 */
export function createRowLedger() {
    /** @type {Map<string, Busy>} */ const busy = new Map();
    /** @type {Map<string, Said>} */ const said = new Map();
    return {
        /** @param {string} name @returns {Busy} */
        busy: (name) => busy.get(name) ?? {},
        /** @param {string} name @param {'reset'|'remove'} what @param {boolean} on */
        setBusy(name, what, on) {
            const b = { ...busy.get(name), [what]: on };
            if (b.reset || b.remove) busy.set(name, b); else busy.delete(name);
        },
        /** Anything still on its way, for anyone. */
        anyBusy: () => busy.size > 0,
        /** @param {string} name @returns {Said} */
        said: (name) => said.get(name) ?? {},
        /**
         * Change what is said about a member. A key given as `undefined` is taken away; `unseen` is set by the caller.
         * @param {string} name @param {Said} patch
         */
        setSaid(name, patch) {
            /** @type {Record<string, unknown>} */ const next = { ...said.get(name), ...patch };
            for (const k of Object.keys(next)) if (next[k] === undefined || next[k] === false) delete next[k];
            if (!next.reset && !next.removeError) said.delete(name); else said.set(name, /** @type {Said} */ (next));
        },
        /** A drawing has shown it. @param {string} name */
        markSeen(name) { const s = said.get(name); if (s) delete s.unseen; },
        /** Members whose last answer no drawing has shown yet, in the order they landed. */
        unseen: () => [...said].filter(([, s]) => s.unseen).map(([name]) => name),
    };
}
/** @typedef {ReturnType<typeof createRowLedger>} RowLedger */

/**
 * A row button's words and its name change TOGETHER, and the name LEADS with the words (WCAG 2.5.3: a voice user
 * says what they see). @param {Element} btn @param {string} text @param {string} name
 */
export const say = (btn, text, name) => { btn.textContent = text; btn.setAttribute('aria-label', name); };
/** @param {Element} btn @param {string} nm @param {boolean} hasEmail */
export const sayEmail = (btn, nm, hasEmail) => (hasEmail ? say(btn, 'Edit', `Edit email for ${nm}`) : say(btn, 'Set email', `Set email for ${nm}`));
/** @param {Element} btn @param {string} nm */
export const sayReset = (btn, nm) => say(btn, 'Reset', `Reset ${nm}’s password to their surname default`);
/** @param {Element} btn @param {string} nm */
export const sayRemove = (btn, nm) => say(btn, 'Remove', `Remove email for ${nm}`);

/**
 * Put the ledger's state on a member's Reset: still being sent, the last answer, or ready.
 * @param {HTMLButtonElement} btn @param {string} name @param {RowLedger} ledger
 */
export function paintReset(btn, name, ledger) {
    if (ledger.busy(name).reset) { btn.disabled = true; say(btn, 'Resetting…', `Resetting ${name}’s password`); return; }
    btn.disabled = false;
    const was = ledger.said(name).reset;
    if (was === 'done') say(btn, 'Reset ✓', `Reset done for ${name} — press to reset their password again`);
    else if (was === 'retry') say(btn, 'Try again', `Try again: reset ${name}’s password`);
    else sayReset(btn, name);
}

/**
 * Put the ledger's state on a member's Remove, and its failure line on their row — ITS OWN line only: the row's
 * first error may be an open edit form's (a 48-hour review, Nov 2026).
 * @param {HTMLElement} row @param {string} name @param {RowLedger} ledger
 */
export function paintRemove(row, name, ledger) {
    const btn = /** @type {HTMLButtonElement|null} */ (row.querySelector('.email-set-btn--remove'));
    const { removeError, removeUnknown } = ledger.said(name);
    if (btn) {
        if (ledger.busy(name).remove) { btn.disabled = true; say(btn, 'Removing…', `Removing the email for ${name}`); }
        else { btn.disabled = removeUnknown === true; sayRemove(btn, name); }
    }
    row.querySelectorAll('.email-set-error').forEach(e => { if ('removeError' in /** @type {HTMLElement} */ (e).dataset) e.remove(); });
    if (!removeError) return;
    const msg = Object.assign(document.createElement('span'), { className: 'email-set-error', textContent: removeError });
    msg.setAttribute('role', 'alert'); msg.dataset.removeError = '';
    row.append(msg);
}

/**
 * One member's row: name · password posture · Reset, then the email line and its buttons, drawn from the ledger.
 * Drawing it counts as SEEING what the ledger says about them (the header).
 * @param {{ name: string }} m
 * @param {{ ownPassword: boolean, email: string|undefined, ledger: RowLedger,
 *   onReset: (name: string, btn: HTMLButtonElement) => void,
 *   onEmail: (row: HTMLElement, emailLine: HTMLElement, m: { name: string }, btn: HTMLButtonElement) => void,
 *   onRemove: (m: { name: string }, btn: HTMLButtonElement) => void }} deps
 * @returns {HTMLElement}
 */
export function buildAccountRow(m, { ownPassword, email, ledger, onReset, onEmail, onRemove }) {
    const row = document.createElement('div');
    row.className = 'acct-row';
    row.dataset.member = m.name;

    // Head line: name · password posture · Reset, ALWAYS. The migration flag is not a security
    // control: its stamp can be lost after a real password change, and a row reading "Default"
    // must still offer the only in-app break-glass. Resetting a true default is harmless (and
    // still signs their other devices out).
    const head = document.createElement('div');
    head.className = 'acct-row-head';
    const nameEl = document.createElement('span');
    nameEl.className = 'acct-name';
    nameEl.textContent = m.name;
    // The NAME identifies the row, so at 375px it WRAPS rather than being cut — the short chip below
    // gives back the room, and no phone shows a `title` on long-press.
    const pwEl = document.createElement('span');
    pwEl.className = 'acct-pw' + (ownPassword ? '' : ' acct-pw--warn');
    // "Default", not "Surname default": the card's key and its `?` panel say what the default IS.
    // The ✓ is decoration; "Own" is the whole statement.
    pwEl.innerHTML = ownPassword ? '<span aria-hidden="true">✓</span> Own' : 'Default';
    head.append(nameEl, pwEl);
    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'btn-acct-reset';
    paintReset(resetBtn, m.name, ledger);
    resetBtn.addEventListener('click', () => onReset(m.name, resetBtn));
    head.appendChild(resetBtn);
    row.appendChild(head);

    // Email line: 📧 address + Edit/Remove, OR 📧 "No work email" + Set email.
    const emailLine = document.createElement('div');
    emailLine.className = 'acct-row-email';
    const has = email !== undefined;
    const emailText = document.createElement('span');
    emailText.className = 'acct-email' + (has ? '' : ' acct-email--none');
    // The whole address, wrapping where it must (operations.css → .acct-email): the 📧 held to it by a
    // no-break space, so it is never left alone on a line, and a break offered after the @ before any other.
    const addr = has ? String(email) : '', at = addr.indexOf('@') + 1;
    if (!has) emailText.textContent = '📧 No work email';
    else emailText.append(`📧\u00a0${addr.slice(0, at || addr.length)}`, ...(at ? [document.createElement('wbr'), addr.slice(at)] : []));
    emailLine.appendChild(emailText);

    const setBtn = document.createElement('button');
    setBtn.type = 'button';
    setBtn.className = 'email-set-btn';
    sayEmail(setBtn, m.name, has);
    setBtn.addEventListener('click', () => onEmail(row, emailLine, m, setBtn));
    emailLine.appendChild(setBtn);

    if (has) {
        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'email-set-btn email-set-btn--remove';
        removeBtn.addEventListener('click', () => onRemove(m, removeBtn));
        emailLine.appendChild(removeBtn);
    }
    row.appendChild(emailLine);
    paintRemove(row, m.name, ledger);
    ledger.markSeen(m.name);
    return row;
}
