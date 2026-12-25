// @ts-check
/**
 * operations-account-row.js — ONE member's row on Operations → Account status, and the ledger of what is still on its
 * way or was last said about each member.
 *
 * Owns: the row's elements and words (`buildAccountRow`), every row button's label and accessible name (`say*`), and
 * the per-member ledger (`createRowLedger`).
 * Does NOT own: the list, the grade filter, the email form or any write (operations-accounts.js); what a Reset asks
 * and says (operations-reset.js).
 *
 * ── A ROW IS DRAWN FROM THE LEDGER, NEVER FROM WHAT A BUTTON SAID ──
 * The list is rebuilt on every redraw — the grade filter, a re-read, another write about the member — and a rebuilt
 * row knows only what it is given. So the ledger keeps:
 * - WHAT IS STILL ON ITS WAY (`busy`). Else a row rebuilt mid-reset draws Reset ready to press, a second reset can
 *   go, and the answer lands on a button that has gone.
 * - WHAT THE LAST ANSWER SAID (`said`). Else an answer landing while the filter hides the member is lost, and the
 *   admin cannot tell whether a password changed. It shows until that button is next pressed (or, for a removal,
 *   until the member's email is saved). One that landed with the row off the page is UNSEEN until a drawing shows it,
 *   and the card's note under the counts names whose is waiting.
 */

/** @typedef {{ reset?: boolean, remove?: boolean }} Busy */
/**
 * `reset`: 'done' for "Reset ✓", 'retry' for "Try again". `removeError`: the removal's failure line; `removeUnknown`
 * when its outcome is not known (the Remove stays off — AUTH_AND_SESSIONS 21/22). `unseen`: no drawing has shown it
 * yet.
 * @typedef {{ reset?: 'done'|'retry', removeError?: string, removeUnknown?: boolean, unseen?: boolean }} Said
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
        anyBusy: () => busy.size > 0,
        /** @param {string} name @returns {Said} */
        said: (name) => said.get(name) ?? {},
        /**
         * A key given as `undefined` is taken away; `unseen` is set by the caller.
         * @param {string} name @param {Said} patch
         */
        setSaid(name, patch) {
            /** @type {Record<string, unknown>} */ const next = { ...said.get(name), ...patch };
            for (const k of Object.keys(next)) if (next[k] === undefined || next[k] === false) delete next[k];
            if (!next.reset && !next.removeError) said.delete(name); else said.set(name, /** @type {Said} */ (next));
        },
        /** @param {string} name */
        markSeen(name) { const s = said.get(name); if (s) delete s.unseen; },
        /** Members whose last answer no drawing has shown yet, in the order they landed. */
        unseen: () => [...said].filter(([, s]) => s.unseen).map(([name]) => name),
    };
}
/** @typedef {ReturnType<typeof createRowLedger>} RowLedger */

/**
 * A row button's words and its name change TOGETHER, and the name LEADS with the words (WCAG 2.5.3: a voice user says
 * what they see).
 * @param {Element} btn @param {string} text @param {string} name
 */
export const say = (btn, text, name) => { btn.textContent = text; btn.setAttribute('aria-label', name); };
/** @param {Element} btn @param {string} nm @param {boolean} hasEmail */
export const sayEmail = (btn, nm, hasEmail) => (hasEmail ? say(btn, 'Edit', `Edit email for ${nm}`) : say(btn, 'Set email', `Set email for ${nm}`));
/** @param {Element} btn @param {string} nm */
const sayReset = (btn, nm) => say(btn, 'Reset', `Reset ${nm}’s password to their surname default`);
/** @param {Element} btn @param {string} nm */
const sayRemove = (btn, nm) => say(btn, 'Remove', `Remove email for ${nm}`);

/**
 * Put the ledger's state on a member's Reset.
 * @param {HTMLButtonElement} btn @param {string} name @param {RowLedger} ledger
 */
export function paintReset(btn, name, ledger) {
    if (ledger.busy(name).reset) { btn.disabled = true; say(btn, 'Resetting…', `Resetting ${name}’s password`); return; }
    btn.disabled = false;
    const was = ledger.said(name).reset;
    if (was === 'done') say(btn, 'Reset ✓', `Reset done for ${name} — select to reset their password again`);
    else if (was === 'retry') say(btn, 'Try again', `Try again: reset ${name}’s password`);
    else sayReset(btn, name);
}

/**
 * Put the ledger's state on a member's Remove, and its failure line on the row — ITS OWN line only: another error
 * there may be an open edit form's.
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
 * One member's row, drawn from the ledger. Drawing it counts as SEEING what the ledger says (header).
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
    row.dataset.row = m.name;   // `keepPlace`, over a redraw

    // Reset is offered ALWAYS. The migration flag is not a security control: its stamp can be lost after a real
    // password change, and a row reading "Default" must still offer the only in-app break-glass. Resetting a true
    // default is harmless.
    const head = document.createElement('div');
    head.className = 'acct-row-head';
    const nameEl = document.createElement('span');
    nameEl.className = 'acct-name';
    nameEl.textContent = m.name;
    // The NAME identifies the row, so at 375px it WRAPS rather than being cut.
    const pwEl = document.createElement('span');
    pwEl.className = 'acct-pw' + (ownPassword ? '' : ' acct-pw--warn');
    // "Default", not "Surname default": the card's key and its `?` panel say what the default IS.
    pwEl.innerHTML = ownPassword ? '<span aria-hidden="true">✓</span> Own' : 'Default';
    head.append(nameEl, pwEl);
    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'btn-acct-reset';
    paintReset(resetBtn, m.name, ledger);
    resetBtn.addEventListener('click', () => onReset(m.name, resetBtn));
    head.appendChild(resetBtn);
    row.appendChild(head);

    const emailLine = document.createElement('div');
    emailLine.className = 'acct-row-email';
    const has = email !== undefined;
    const emailText = document.createElement('span');
    emailText.className = 'acct-email' + (has ? '' : ' acct-email--none');
    // The whole address, wrapping where it must (operations.css → .acct-email): the 📧 held to it by a no-break
    // space, and a break offered after the @ before any other.
    const addr = has ? String(email) : '', at = addr.indexOf('@') + 1;
    if (!has) emailText.textContent = '📧 No work email';
    else emailText.append(`📧\u00a0${addr.slice(0, at || addr.length)}`, ...(at ? [document.createElement('wbr'), addr.slice(at)] : []));
    // Too long to sit beside three buttons on a phone: it takes the row's width, the buttons under it.
    if (Math.max(at - 1, addr.length - at) > 23) row.classList.add('acct-row--long-email');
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
