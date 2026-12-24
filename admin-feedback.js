// @ts-check
/**
 * admin-feedback.js — Change a Shift's feedback: the line under the week editor and the toast at the foot of the
 * page. A success can carry a receipt (one line per changed day, in a fold). What each line says is the caller's;
 * when it fades is decided here:
 *   - a success with NO receipt fades after 7 seconds; a receipt never times out, because its fold is a control and a
 *     timer would drop focus on <body> mid-check;
 *   - the toast fades after 4 seconds;
 *   - `holdLine` stops a pending fade, so an earlier success line's timer cannot take the over-allowance question
 *     down (admin-confirm-bar.js → `beforeShow`).
 */

import { receiptListNode } from './admin-period-dates.js';
import { setStatus, offerReload } from './status-text.js';
import { scrollMotion } from './card-collapse.js';

/**
 * @param {{ doc: Document, line: HTMLElement, onHide: () => void }} deps
 *   line — #formFeedback; onHide — what else clearing the line clears (the week card's over-allowance question)
 * @returns {{ showSuccess: (msg: string, lines?: string[], how?: { nothing?: boolean }) => void, showToast: (msg: string) => void,
 *   showError: (msg: string) => void, hideFeedback: () => void, holdLine: () => void }}
 */
export function createFeedback({ doc, line, onHide }) {
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let _toastTimer;
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let _feedbackTimer;
    /**
     * @param {string} msg
     * @param {string[]} [lines] one per changed DAY, as an expandable receipt. DOM nodes, never markup: the lines
     *   carry member-entered text.
     * @param {{ nothing?: boolean }} [how] `nothing`: the save had nothing to write, so it is said without the tick or
     *   the green, which mean something was saved
     */
    function showSuccess(msg, lines, { nothing = false } = {}) {
        clearTimeout(_feedbackTimer);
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
     * @param {string} msg
     */
    function showToast(msg) {
        const toast = doc.getElementById('saveToast');
        if (!toast) return;
        clearTimeout(_toastTimer);
        setStatus(toast, msg);
        toast.classList.add('visible');
        _toastTimer = setTimeout(() => toast.classList.remove('visible'), 4000);
    }

    /** Shows an error message in the week editor feedback area.  @param {string} msg */
    function showError(msg) {
        clearTimeout(_feedbackTimer);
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

    return { showSuccess, showToast, showError, hideFeedback, holdLine: () => clearTimeout(_feedbackTimer) };
}
