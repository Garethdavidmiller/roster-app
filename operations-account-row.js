// @ts-check
/**
 * operations-account-row.js — ONE member's row on Operations → Account status, and the ledger of what is still on its
 * way or was last said about each member.
 *
 * Owns: the row's elements and words (`buildAccountRow`), every row button's label and accessible name (`say*`), and
 * the per-member ledger (`createRowLedger`).
 * Does NOT own: the list, the grade filter or any write about it (operations-accounts.js); the email form and its save
 * (operations-email-form.js); what a one-time code or a Reset asks and says (operations-code.js, operations-reset.js).
 *
 * ── A PERSON IS ONE ROW, AND OPENS TO WHAT CAN BE DONE ABOUT THEM (owner, 26 Dec 2026) ──
 * Closed, it says who they are and how their account stands; the buttons are inside, because the admin comes for one
 * person at a time and three on every row was some 130 in a list of fifty. The one that gets somebody back in leads:
 * "Give a code", with the older Reset a quieter choice inside its question. So it says what the LAST of the two did, and
 * a failure's "Try again" goes back to the one that failed (`nextAct`).
 *
 * ── A ROW IS DRAWN FROM THE LEDGER, NEVER FROM WHAT A BUTTON SAID ──
 * The list is rebuilt on every redraw — the grade filter, a re-read, another write about the member — and a rebuilt
 * row knows only what it is given. So the ledger keeps:
 * - WHAT IS STILL ON ITS WAY (`busy`). Else a row rebuilt mid-reset draws its button ready to press, a second reset can
 *   go, and the answer lands on a button that has gone.
 * - WHAT THE LAST ANSWER SAID (`said`). Else an answer landing while the filter hides the member is lost, and the
 *   admin cannot tell whether a password changed. It shows until that button is next pressed (or, for a removal,
 *   until the member's email is saved). One that landed with the row off the page is UNSEEN until a drawing shows it,
 *   and the card's note under the counts names whose is waiting.
 * - WHOSE ROW IS OPEN. Either of the two above opens it: an answer inside a closed row has been said to nobody.
 */

/** @typedef {{ code?: boolean, reset?: boolean, remove?: boolean }} Busy */
/**
 * `code` and `reset`: 'done' for "Code given ✓" and "Reset ✓", 'retry' for "Try again". `removeError`: the removal's failure line; `removeUnknown`
 * when its outcome is not known (the Remove stays off — AUTH_AND_SESSIONS 21/22). `unseen`: no drawing has shown it
 * yet.
 * @typedef {{ code?: 'done'|'retry', reset?: 'done'|'retry', removeError?: string, removeUnknown?: boolean, unseen?: boolean }} Said
 */

export function createRowLedger() {
    /** @type {Map<string, Busy>} */ const busy = new Map();
    /** @type {Map<string, Said>} */ const said = new Map();
    /** @type {Set<string>} */ const open = new Set();
    return {
        /** @param {string} name */
        isOpen: (name) => open.has(name),
        /** @param {string} name @param {boolean} on */
        setOpen(name, on) { if (on) open.add(name); else open.delete(name); },
        /** @param {string} name @returns {Busy} */
        busy: (name) => busy.get(name) ?? {},
        /** @param {string} name @param {keyof Busy} what @param {boolean} on */
        setBusy(name, what, on) {
            const b = { ...busy.get(name), [what]: on };
            if (on) open.add(name);
            if (b.code || b.reset || b.remove) busy.set(name, b); else busy.delete(name);
        },
        /** @param {keyof Busy} [what] one kind alone */
        anyBusy: (what) => (what ? [...busy.values()].some(b => b[what]) : busy.size > 0),
        /** @param {string} name @returns {Said} */
        said: (name) => said.get(name) ?? {},
        /**
         * A key given as `undefined` is taken away; `unseen` is set by the caller.
         * @param {string} name @param {Said} patch
         */
        setSaid(name, patch) {
            /** @type {Record<string, unknown>} */ const next = { ...said.get(name), ...patch };
            for (const k of Object.keys(next)) if (next[k] === undefined || next[k] === false) delete next[k];
            if (!next.code && !next.reset && !next.removeError) said.delete(name);
            else { said.set(name, /** @type {Said} */ (next)); open.add(name); }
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
export const sayEmail = (btn, nm, hasEmail) => (hasEmail ? say(btn, 'Edit email', `Edit email for ${nm}`) : say(btn, 'Set email', `Set email for ${nm}`));
/** Beside a person's name, "Remove" alone could mean the person. */
export const REMOVE_WORDS = 'Remove email';
/** @param {Element} btn @param {string} nm */
const sayRemove = (btn, nm) => say(btn, REMOVE_WORDS, `${REMOVE_WORDS} for ${nm}`);

/** What pressing a member's button starts (header). @param {string} name @param {RowLedger} ledger @returns {'code'|'reset'} */
export const nextAct = (name, ledger) => (ledger.said(name).reset === 'retry' ? 'reset' : 'code');

/**
 * Put the ledger's state on a member's "Give a code".
 * @param {HTMLButtonElement} btn @param {string} name @param {RowLedger} ledger
 */
export function paintCode(btn, name, ledger) {
    const { code: making, reset: resetting } = ledger.busy(name);
    const { code, reset } = ledger.said(name);
    btn.disabled = !!(making || resetting);
    btn.classList.toggle('btn-acct-code--done', !btn.disabled && (code === 'done' || reset === 'done'));
    if (making) { say(btn, 'Making a code…', `Making a code for ${name}`); return; }
    if (resetting) { say(btn, 'Resetting…', `Resetting ${name}’s password`); return; }
    if (code === 'done') say(btn, 'Code given ✓', `Code given to ${name} — select to give them another`);
    else if (reset === 'done') say(btn, 'Reset ✓', `Reset done for ${name} — select to give them a code`);
    else if (code === 'retry') say(btn, 'Try again', `Try again: give ${name} a code`);
    else if (reset === 'retry') say(btn, 'Try again', `Try again: reset ${name}’s password`);
    else say(btn, 'Give a code', `Give a code to ${name}`);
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
    row.querySelector('.acct-fold')?.append(msg);
}

/**
 * One member's row, drawn from the ledger. Drawing it counts as SEEING what the ledger says (header).
 * @param {{ name: string }} m
 * @param {{ ownPassword: boolean, email: string|undefined, ledger: RowLedger,
 *   onCode: (name: string, btn: HTMLButtonElement) => void,
 *   onEmail: (row: HTMLElement, acts: HTMLElement, m: { name: string }, btn: HTMLButtonElement) => void,
 *   onRemove: (m: { name: string }, btn: HTMLButtonElement) => void }} deps
 * @returns {HTMLElement}
 */
export function buildAccountRow(m, { ownPassword, email, ledger, onCode, onEmail, onRemove }) {
    const row = document.createElement('div');
    row.className = 'acct-row';
    row.dataset.member = m.name;
    row.dataset.row = m.name;   // `keepPlace`, over a redraw

    /** @param {string} tag @param {string} cls @returns {HTMLElement} */
    const el = (tag, cls) => Object.assign(document.createElement(tag), { className: cls });
    const fold = /** @type {HTMLDetailsElement} */ (el('details', 'acct-fold fold'));
    fold.open = ledger.isOpen(m.name);
    // Not a row already replaced: its last event may arrive after the new one is drawn.
    fold.addEventListener('toggle', () => { if (fold.isConnected) ledger.setOpen(m.name, fold.open); });

    const nameEl = el('span', 'acct-name');
    nameEl.textContent = m.name;
    const pwEl = el('span', 'acct-pw' + (ownPassword ? '' : ' acct-pw--warn'));
    // "Default", not "Surname default": the card's `?` panel says what the default IS.
    pwEl.innerHTML = ownPassword ? '<span aria-hidden="true">✓</span> Own' : 'Default';
    pwEl.append(Object.assign(el('span', 'visually-hidden'), { textContent: ' password' }));   // the row is one button, read out whole
    const has = email !== undefined;
    const emailEl = el('span', 'acct-email' + (has ? '' : ' acct-email--none'));
    // The whole address, wrapping where it must: the 📧 held to it by a no-break space, and a break offered after the @
    // before any other.
    const addr = has ? String(email) : '', at = addr.indexOf('@') + 1;
    emailEl.append(Object.assign(document.createElement('span'), { textContent: '📧', ariaHidden: 'true' }), '\u00a0');
    if (!has) emailEl.append('No work email');
    else emailEl.append(addr.slice(0, at || addr.length), ...(at ? [document.createElement('wbr'), addr.slice(at)] : []));
    const head = el('summary', 'acct-row-head');
    head.append(nameEl, ' ', pwEl, ' ', emailEl);   // the spaces are the spoken name's

    const acts = el('div', 'acct-row-acts');
    /** @param {string} cls @returns {HTMLButtonElement} */
    const button = (cls) => { const b = /** @type {HTMLButtonElement} */ (el('button', `btn-action btn-small ${cls}`)); b.type = 'button'; acts.append(b); return b; };
    // Offered ALWAYS, whatever the pill reads: its stamp can be lost after a real password change, and a member still on
    // their surname can be locked out too.
    const codeBtn = button('btn-primary btn-acct-code');
    paintCode(codeBtn, m.name, ledger);
    codeBtn.addEventListener('click', () => onCode(m.name, codeBtn));
    const setBtn = button('btn-secondary email-set-btn');
    sayEmail(setBtn, m.name, has);
    setBtn.addEventListener('click', () => onEmail(row, acts, m, setBtn));
    if (has) {
        const removeBtn = button('btn-secondary btn-destroys email-set-btn email-set-btn--remove');
        removeBtn.addEventListener('click', () => onRemove(m, removeBtn));
    }
    fold.append(head, acts);
    row.append(fold);
    paintRemove(row, m.name, ledger);
    ledger.markSeen(m.name);
    return row;
}
