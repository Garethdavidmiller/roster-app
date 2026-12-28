// @ts-check
/**
 * admin-discard-question.js — Admin's "Discard your unsaved changes?", asked before a move WITHIN the page: another week,
 * member or date.
 *
 * Owns: the card, the move waiting on its answer, and what it says while a save is sending.
 * Does NOT own: what counts as unsaved, or what a discard clears (admin-app.js); the words (`DISCARD_QUESTION`,
 * page-session.js); leaving the page, which page-session.js asks.
 *
 * THE CARD EVERY QUESTION WEARS, BUILT HERE RATHER THAN BY `confirmDialog`, because this one changes under the reader.
 * While a save is sending, Discard is off and the card says why; when the week's own save lands there is nothing left to
 * lose, so it makes the move itself (`moveOn`). Built for each asking and taken away after, as `confirmDialog`'s is: at most
 * one `.dialog-btn-confirm` is ever in the page (shared-overlays.css).
 *
 * THE MOVE IS MADE ONCE THE CARD HAS GONE. Closing puts the page back where it was scrolled to, which would undo a move
 * that scrolls (a Saved Changes ✏️), and a pop-up the move opened would be shut by the close's own Back.
 */

import { createLightbox, whenHistorySettled } from './overlay.js';

/** What the page's saves are doing: `saving` — one is out; `week` — it is the week's own, which moves on as it lands.
 *  @typedef {{ saving: boolean, week: boolean }} Sending */

/**
 * @param {{ words: { title: string, message: string, confirmLabel: string, cancelLabel: string }, onDiscard: () => void }} cfg
 *   onDiscard — the staged work is let go of, just before the move is made
 * @returns {{ ask: (move: () => void) => void, isUp: () => boolean, moveOn: () => void, sync: (sending: Sending) => void }}
 */
export function createDiscardQuestion({ words, onDiscard }) {
    /** The move waiting on the answer. @type {(() => void)|null} */
    let _move = null;
    let _asking = false;
    /** @type {Sending} */
    let _sending = { saving: false, week: false };
    /** Draws the open card from `_sending`; null with none open. @type {(() => void)|null} */
    let _paint = null;
    /** Answers the open card with a move; null until it is open. @type {(() => void)|null} */
    let _answer = null;
    const make = (/** @type {(() => void)|null} */ move) => { if (move) { onDiscard(); move(); } };

    function _open() {
        /** @template {keyof HTMLElementTagNameMap} T @param {T} tag @param {string} cls @param {string} [id] @returns {HTMLElementTagNameMap[T]} */
        const el = (tag, cls, id = '') => { const e = document.createElement(tag); e.className = cls; if (id) e.id = id; return e; };
        const overlay = el('div', 'lb-overlay dialog-overlay', 'unsavedQuestion');
        overlay.setAttribute('role', 'alertdialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-labelledby', 'unsavedQuestionTitle');
        overlay.setAttribute('aria-describedby', 'unsavedQuestionMsg');
        const content = el('div', 'lb-content dialog-lb-content');
        const title = el('h2', 'dialog-title', 'unsavedQuestionTitle');
        const message = el('p', 'dialog-message', 'unsavedQuestionMsg');
        message.setAttribute('aria-live', 'polite');   // it changes when a save ends, with the reader on "Keep editing"
        const actions = el('div', 'dialog-actions');
        const keep = el('button', 'dialog-btn dialog-btn-cancel', 'unsavedKeepBtn');
        const discard = el('button', 'dialog-btn dialog-btn-confirm danger', 'unsavedDiscardBtn');
        keep.type = discard.type = 'button';
        keep.textContent = words.cancelLabel;
        discard.textContent = words.confirmLabel;
        actions.append(keep, discard);
        content.append(title, message, actions);
        overlay.append(content);
        document.body.append(overlay);

        _paint = () => {
            title.textContent = _sending.saving ? 'Still saving' : words.title;
            message.textContent = !_sending.saving ? words.message
                : _sending.week ? 'You’ll move on as soon as it’s done.' : 'Another change is being saved. You can discard these once it’s done.';
            discard.disabled = _sending.saving;
        };
        _paint();

        /** The move the answer let go ahead; a dismissal leaves it null. @type {(() => void)|null} */
        let going = null;
        const lb = createLightbox({
            overlay, content,
            initialFocus: () => keep,   // the safe answer: on the red one a stray Enter threw the work away
            onClose: () => { _asking = false; _paint = null; _answer = null; _move = null; setTimeout(() => overlay.remove(), 500); },
            afterClose: () => make(going),
        });
        _answer = () => { going = _move; lb.close(); };
        discard.addEventListener('click', () => _answer?.());
        keep.addEventListener('click', () => { lb.close(); });
        lb.open();
    }

    return {
        /** Ask, keeping `move` for a discard. Asked again while it is up, the newest move is the one kept. */
        ask(move) {
            _move = move;
            if (_asking) return;
            _asking = true;
            // The picker that chose the week may still be closing: its Back would shut this card instead.
            whenHistorySettled(() => { if (_asking) _open(); });
        },
        isUp: () => _asking,
        /** The page's saves have changed (admin-week-editor.js → `updateSaveBtn`). */
        sync(sending) { _sending = sending; _paint?.(); },
        /** The save landed under the question: nothing is left to lose, so the move is made. */
        moveOn() {
            if (!_asking) return;
            if (_answer) { _answer(); return; }
            const move = _move;
            _asking = false; _move = null;
            make(move);
        },
    };
}
