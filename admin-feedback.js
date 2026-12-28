// @ts-check
/**
 * admin-feedback.js — Change a Shift's feedback: the line under the week editor and the toast at the foot of the
 * page. A success can carry a receipt (one line per changed day, in a fold). What each line says is the caller's;
 * when it fades is decided here:
 *   - a success with NO receipt fades after 7 seconds; a receipt never times out, because its fold is a control and a
 *     timer would drop focus on <body> mid-check;
 *   - the toast fades after 4 seconds. Holding an Undo (admin-undo.js), it stays 10, and then until the page is next
 *     pressed or typed on: the only Undo there is may not go while somebody is still reading it;
 *   - `holdLine` stops a pending fade, so an earlier success line's timer cannot take the over-allowance question
 *     down (admin-confirm-bar.js → `beforeShow`).
 */

import { receiptListNode } from './admin-period-dates.js';
import { setStatus, offerReload } from './status-text.js';
import { scrollMotion } from './card-collapse.js';
import { holdFeedback } from './feedback-line.js';

/**
 * @param {{ doc: Document, line: HTMLElement, onHide: () => void }} deps
 *   line — #formFeedback; onHide — what else clearing the line clears (the week card's over-allowance question)
 * @returns {{ showSuccess: (msg: string, lines?: string[], how?: { nothing?: boolean }) => void, showToast: (msg: string, act?: HTMLElement|null) => void,
 *   showError: (msg: string) => void, hideFeedback: () => void, holdLine: () => void }}
 */
export function createFeedback({ doc, line, onHide }) {
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let _toastTimer;
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let _feedbackTimer;
    /** @type {AbortController|undefined} */ let _untilTouched;
    const holdLine = () => { clearTimeout(_feedbackTimer); holdFeedback(line); };   // an Undo's fade too
    /**
     * @param {string} msg
     * @param {string[]} [lines] one per changed DAY, as an expandable receipt. DOM nodes, never markup: the lines
     *   carry member-entered text.
     * @param {{ nothing?: boolean }} [how] `nothing`: the save had nothing to write, so it is said without the tick or
     *   the green, which mean something was saved
     */
    function showSuccess(msg, lines, { nothing = false } = {}) {
        holdLine();
        const said = nothing ? msg : '✓ ' + msg;
        line.className = `feedback ${nothing ? 'note' : 'success'}`;
        setStatus(line, said);
        if (lines?.length) {
            const details = doc.createElement('details');
            details.className = 'save-receipt fold';
            const summary = doc.createElement('summary');
            summary.textContent = 'What changed, day by day';   // true folded and open
            details.appendChild(summary);
            details.appendChild(receiptListNode(doc, lines));
            line.appendChild(details);
        }
        // A receipt does not time out (header).
        if (!lines?.length) _feedbackTimer = setTimeout(hideFeedback, 7000);

        showToast(said);
    }

    /**
     * The bottom confirmation, visible wherever the page is scrolled: the inline lines sit at the TOP of their cards.
     * @param {string} msg '' takes it down
     * @param {HTMLElement|null} [act] a button beside the words
     */
    function showToast(msg, act = null) {
        const toast = doc.getElementById('saveToast');
        if (!toast) return;
        clearTimeout(_toastTimer);
        _untilTouched?.abort();
        toast.classList.toggle('visible', !!msg);
        toast.classList.toggle('has-act', !!act);
        if (!msg) return;   // its words stay while it fades
        toast.classList.toggle('warns', msg.startsWith('⚠'));
        setStatus(toast, msg.replace(/([A-Z]\.) (?=[A-Z])/g, '$1\u00a0'));   // a name stays on one line
        if (act) toast.appendChild(act);
        const hide = () => toast.classList.remove('visible');
        _toastTimer = setTimeout(act ? untilTouched : hide, act ? 10000 : 4000);

        function untilTouched() {
            _untilTouched = new AbortController();
            /** @param {Event} e */
            const touched = (e) => {
                if (/** @type {Element} */ (toast).contains(/** @type {Node} */ (e.target)) || /** @type {KeyboardEvent} */ (e).key === 'Tab') return;   // on its way to the Undo
                _untilTouched?.abort();
                hide();
            };
            for (const kind of ['pointerdown', 'keydown']) doc.addEventListener(kind, touched, { capture: true, signal: _untilTouched.signal });
        }
    }

    /** Shows an error message in the week editor feedback area.  @param {string} msg */
    function showError(msg) {
        holdLine();
        line.className = 'feedback error';
        setStatus(line, '⚠ ' + msg);
        offerReload(line);
        line.scrollIntoView({ behavior: scrollMotion(), block: 'nearest' });
    }

    /** Clears the words and any receipt too, not only the class: the confirm bar reads the line's text to decide
     *  whether the keyboard can go there. */
    function hideFeedback() {
        line.className = 'feedback';
        line.textContent = '';
        onHide();
    }

    return { showSuccess, showToast, showError, hideFeedback, holdLine };
}
