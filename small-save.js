// @ts-check
/**
 * small-save.js — one button, one save: the steps every small form and list button shares.
 *
 * Owns: `sendSave` (send it, explain a long wait, and say how it ended), `pressSave` (the same, holding the button while
 *   it is out) and `sendEach` (one press, several records). Does NOT own: the words of a failure (claim-retry.js), the
 *   slow line (slow-save.js), or what a screen does next, which is the caller's.
 * Not for: Admin's saves, which are checked and sent one at a time (admin-overrides.js), nor a password, whose late answer
 *   has rules of its own (own-password.js).
 *
 * WHY ONE COPY: six buttons each ran these steps themselves, and had drifted: of several records that failed, one button
 * asked only the first why, so an outcome nobody knew could be called a failure.
 *
 * AN OUTCOME NOBODY KNOWS IS NEVER A FAILURE (AUTH_AND_SESSIONS 21, 22). It is said as unknown, and the button stays OFF:
 * the write gate would refuse a second press.
 */
import { isUnknownOutcome, writeFailureLine } from './claim-retry.js';
import { withSlowSaveNotice } from './slow-save.js';
import { focusStillWith } from './two-tap.js';

/** @typedef {{ failed: string, what: string, whereToCheck: string }} SaveWords  claim-retry.js → writeFailureLine */

/**
 * How a save ended. `line` is what to tell the reader, '' when it landed.
 * @template T
 * @typedef {{ ok: boolean, unknown: boolean, line: string, value?: T, err?: unknown }} SaveEnd
 */

/**
 * Send one save and say how it ended. Never rejects.
 * @template T
 * @param {() => Promise<T>} send
 * @param {SaveWords} words
 * @param {Promise<any>} [ready]  waited for first and OUTSIDE the slow line, which speaks of a save already sent: the sign-in
 * @returns {Promise<SaveEnd<T>>}
 */
export async function sendSave(send, words, ready) {
    try {
        if (ready) await ready;   // with nothing to wait for, it is sent as the press lands
        return { ok: true, unknown: false, line: '', value: await withSlowSaveNotice(send()) };
    } catch (err) {
        console.warn(`[save] ${words.failed}:`, err);
        return { ok: false, unknown: isUnknownOutcome(err), line: writeFailureLine(err, words), err };
    }
}

/**
 * Send one save from a button: off while it is out, and off for good when nobody knows how it ended.
 * @template T
 * @param {HTMLButtonElement} btn
 * @param {{ send: () => Promise<T>, words: SaveWords, ready?: Promise<any>, busy?: string, hold?: (on: boolean) => void,
 *           hadFocus?: boolean }} save
 *   `busy`: the button's words meanwhile. `hold`: everything that waits with it, the button included. `hadFocus`: read
 *   before a question that takes the focus.
 * @returns {Promise<SaveEnd<T> & { giveBack: (to?: HTMLElement|null) => void }>}
 *   `giveBack` returns the keyboard's place, which disabling the button dropped, unless the reader has moved on. Called
 *   once the screen is redrawn.
 */
export async function pressSave(btn, { send, words, ready, busy, hold = (on) => { btn.disabled = on; }, hadFocus = btn.ownerDocument.activeElement === btn }) {
    const idle = btn.textContent;
    hold(true);
    if (busy) btn.textContent = busy;
    const end = await sendSave(send, words, ready);
    hold(end.unknown);
    if (busy) btn.textContent = idle;
    return { ...end, giveBack: (to = btn) => { if (hadFocus && focusStillWith(btn)) to?.focus({ preventScroll: true }); } };
}

/**
 * Send several records for one press. EVERY failure is asked, not the first: one unknown among them makes the press unknown.
 * @template T
 * @param {T[]} items @param {(item: T) => Promise<any>} send @param {SaveWords} words
 * @returns {Promise<{ landed: T[], failed: T[], unknown: boolean, line: string, err?: unknown }>} `line`: '' when all landed
 */
export async function sendEach(items, send, words) {
    const ends = await Promise.all(items.map(item => sendSave(() => send(item), words)));
    const why = ends.find(e => e.unknown) ?? ends.find(e => !e.ok);
    return { landed: items.filter((_, i) => ends[i].ok), failed: items.filter((_, i) => !ends[i].ok), unknown: !!why?.unknown, line: why?.line ?? '', err: why?.err };
}
