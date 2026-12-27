// @ts-check
/**
 * operations-code.js — what "Give a code" asks, every sentence about its answer, and the pop-up that shows the code.
 *
 * A ONE-TIME CODE (`issueRecoveryCode`; AUTH_AND_SESSIONS.md 27) is the admin's first answer to "I can't get in": the
 * member types it on the sign-in card (login-code.js) and chooses their own password. The older Reset, back to the
 * surname, is the question's quieter second choice (owner, 26 Dec 2026), and its words stay in operations-reset.js.
 *
 * ── THE CODE IS SEEN ONCE, AND HELD NOWHERE ELSE ──
 * The server keeps a hash, so the answer is the only copy. It is never logged, stored or put in the row; the pop-up's
 * node is removed as it closes. A tap beside the card does not close it, because that would throw the code away: Done,
 * Escape and Back do, each a press that means it.
 *
 * ── A FAILURE SAYS WHAT IS KNOWN OF THE ACCOUNT, NOT ONLY OF THE CODE ──
 * An ordinary code changes nothing until it is used, so any failure may be tried again: a code nobody saw is replaced
 * by the next one. A LOST PHONE'S shuts the account out first, so an answer that never came may hide a password that
 * has already stopped working, and the words say so.
 */
import { createLightbox, arriving } from './overlay.js';
import { isFetchTimeout, serverRefusal, serverAnswer } from './fetch-timeout.js';
import { RESET_NOT_SENT } from './account-calls.js';
import { LOST_PHONE, isMarkup, endpointSentence, isSignInRefusal } from './operations-reset.js';
import { londonClock, londonDate, formatWeekdayDate } from './date-format.js';
import { HAVE_CODE_LABEL } from './login-markup.js';

/** How many codes this page has shown, for their titles' ids. */
let _shownCodes = 0;

/** @param {string} name @param {boolean} [lostDevice]  the box starts ticked: the last question's own answer (operations-accounts.js) */
export function codeQuestion(name, lostDevice = false) {
    return {
        title: `Give ${name} a one-time code?`,
        message: 'They type it on the sign-in card and choose their own password. It works once, and lasts 24 hours. Their current password still works until they use it.',
        confirmLabel: 'Give a code',
        option: {
            label: LOST_PHONE.label,
            hint: 'Their password stops working now, they are signed out everywhere, and their notifications stop on every device.',
            checked: lostDevice,
        },
        other: { label: 'Reset to their surname instead' },
    };
}

/**
 * What the admin is told when no code came back, and whether the row's button may offer another try (header).
 * @param {string} name
 * @param {unknown} err  what `issueRecoveryCode` threw, or null for an answer that held no code
 * @param {{ lostDevice?: boolean }} [asked]  what the dialog asked for
 * @returns {{ retry: boolean, note: { title: string, message: string } }}
 */
export function codeFailure(name, err, { lostDevice = false } = {}) {
    const threw = /** @type {{ code?: string, signedOut?: boolean, message?: string, cause?: unknown }|null} */ (err);
    if (threw?.code === RESET_NOT_SENT) {
        return threw.signedOut
            // Another tab signed out: no signal is not the cause, and trying again would fail the same way.
            ? { retry: false, note: { title: 'No code was made',
                message: `This page is no longer signed in as the admin, so nothing was sent and nothing has changed for ${name}.\n\nReload the page, sign in again, then give ${name} a code.` } }
            : { retry: true, note: { title: 'No code was made',
                message: `This device couldn’t renew your admin sign-in — usually because there is no signal — so nothing was sent and nothing has changed for ${name}.\n\nCheck the connection, then select Try again.` } };
    }
    const refused = serverRefusal(threw);
    if (isSignInRefusal(refused)) {
        return { retry: false, note: { title: 'No code was made',
            message: `This page is no longer signed in as the admin, so nothing has changed for ${name}.\n\nSign out, sign back in, then give ${name} a code.` } };
    }
    if (refused) {
        return { retry: false, note: { title: 'No code was made', message: isMarkup(refused.reason)
            ? `The server answered ${refused.status} without a reason this page can show. Nothing has changed for ${name}.` : refused.reason } };
    }
    const answered = serverAnswer(err);
    // 500 and 503 are the endpoint's own words; any other failure is the platform's, and settles nothing.
    const line = answered && [500, 503].includes(answered.status) ? endpointSentence(answered.body) : '';
    if (line) return { retry: true, note: { title: 'There is no code to give yet', message: line } };
    return { retry: true, note: {
        title: 'Couldn’t get the code',
        message: [
            isFetchTimeout(threw?.cause) ? 'The server didn’t answer in time, so there is no code to show.' : 'No answer came back that this page can read, so there is no code to show.',
            'One may have been made, but nobody has seen it, and the next one replaces it.',
            ...(lostDevice ? [`\n\n${name}’s old password may already have stopped working, and they may already be signed out everywhere.`] : []),
            `\n\nCheck the connection, then select Try again${lostDevice ? '. The box will still be ticked' : ''}.`,
        ].join(' ').replace(/ \n/g, '\n'),
    } };
}

/**
 * What the pop-up says beside the code. `warning` is a step of a lost phone's that did not finish: it leads, because it
 * is the one line that asks the admin to do something more.
 * @param {string} name
 * @param {import('./account-calls.js').CodeAnswer|null} result
 * @param {{ lostDevice?: boolean }} [asked]  what the dialog asked for
 * @returns {{ title: string, until: string, warning: string, message: string }}
 */
export function codeGiven(name, result, { lostDevice: askedLost = false } = {}) {
    const lost = result?.lostDevice === true, revoked = result?.revoked === true, pushStuck = result?.pushReleaseFailed === true;
    const ends = Date.parse(result?.expiresAt ?? '');
    const again = 'Give another code with the box ticked to try that again.';
    const warning = askedLost && !lost ? `The lost-phone step didn’t run, so their old password still works. ${again}`
        : lost && !revoked ? `They couldn’t be signed out straight away. Every sign-in ends by itself within the hour. ${again}`
        : lost && pushStuck ? `Their notifications couldn’t be switched off, so the lost phone may still show them. ${again}`
        : '';
    return {
        title: `Code for ${name}`,
        until: Number.isFinite(ends) ? `Works once, until ${londonClock(ends)} on ${formatWeekdayDate(londonDate(ends))}` : 'Works once, and lasts 24 hours',
        warning,
        message: [
            `${lost ? 'Tell them in person or on another phone, never the lost one: their old password no longer works.' : 'Tell them in person or on the phone.'} On the sign-in card they choose their name, then “${HAVE_CODE_LABEL.replace(' ', '\u00a0')}”.`,
            'This is the only time you’ll see it. If it goes astray, give another: only the newest one works.',
        ].join('\n\n'),
    };
}

/**
 * Show a code, once (header). Resolves when the pop-up has closed and landed. ABOVE EVERY OTHER LAYER: it can land under a
 * list opened since the press, and Escape would throw away a code nobody had seen.
 * @param {string} code  as the server grouped it
 * @param {ReturnType<typeof codeGiven>} words
 * @returns {Promise<void>}
 */
export function showCode(code, words) {
    return new Promise(resolve => {
        const titleId = `giveCodeTitle${++_shownCodes}`;
        /** @param {string} tag @param {string} cls @param {string} [text] */
        const el = (tag, cls, text) => { const e = document.createElement(tag); e.className = cls; if (text) e.textContent = text; return e; };
        const button = (/** @type {string} */ cls, /** @type {string} */ text) => { const b = /** @type {HTMLButtonElement} */ (el('button', `dialog-btn ${cls}`, text)); b.type = 'button'; return b; };

        const overlay = el('div', 'lb-overlay dialog-overlay');
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-labelledby', titleId);
        overlay.style.zIndex = 'calc(var(--z-picker) + 1)';
        const content = el('div', 'lb-content dialog-lb-content');
        const title = el('h2', 'dialog-title', words.title);
        title.id = titleId;

        // Drawn for the eye, and spelt letter by letter for a screen reader, which would otherwise read it as a word.
        const well = el('div', 'give-code');
        const shown = el('strong', 'give-code-value', code);
        shown.setAttribute('aria-hidden', 'true');
        well.append(shown, el('span', 'visually-hidden', `The code is ${code.split('-').map(g => [...g].join(' ')).join(', ')}.`),
            el('span', 'give-code-until', words.until));
        content.append(title, well);
        if (words.warning) content.append(el('p', 'note-box note-box--amber give-code-warning', words.warning));
        content.append(el('p', 'dialog-message', words.message));

        const actions = el('div', 'dialog-actions');
        const copy = button('dialog-btn-cancel', 'Copy code');
        copy.setAttribute('aria-live', 'polite');
        copy.addEventListener('click', async () => {
            // `navigator.clipboard` can be missing outright, which throws before any promise does.
            try { await navigator.clipboard.writeText(code); copy.textContent = 'Copied ✓'; } catch { copy.textContent = 'Couldn’t copy'; }
        });
        const done = button('dialog-btn-confirm', 'Done');
        actions.append(copy, done);
        content.append(actions);
        overlay.append(content);
        document.body.append(overlay);

        // Registered before createLightbox's own, so a tap beside the card never reaches it (header).
        overlay.addEventListener('click', e => { if (e.target === overlay) e.stopImmediatePropagation(); });
        const lb = createLightbox({ overlay, content, closeBtn: done,
            onClose: () => { setTimeout(() => overlay.remove(), 500); },
            afterClose: () => resolve() });
        lb.open();
        arriving();   // up to a minute behind the tap that asked: one on its way elsewhere must not press Done on the only copy
    });
}
