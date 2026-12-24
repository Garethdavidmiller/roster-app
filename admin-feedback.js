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
import { setStatus } from './status-text.js';

/**
 * @param {{ doc: Document, line: HTMLElement, onHide: () => void }} deps
 *   line — #formFeedback; onHide — what else clearing the line clears (the week card's over-allowance question)
 * @returns {{ showSuccess: (msg: string, lines?: string[]) => void, showToast: (msg: string) => void,
 *   showError: (msg: string) => void, hideFeedback: () => void, holdLine: () => void }}
 */
export function createFeedback({ doc, line, onHide }) {
    const document = doc;
    const formFeedback = line;
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let _toastTimer;
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let _feedbackTimer;
    /**
     * @param {string} msg
     * @param {string[]} [lines] one per changed DAY, as an expandable receipt. DOM nodes, never markup: the lines
     *   carry member-entered text.
     */
    function showSuccess(msg, lines) {
        clearTimeout(_feedbackTimer);
        formFeedback.className = 'feedback success';
        setStatus(formFeedback, '✓ ' + msg);
        if (lines?.length) {
            const details = document.createElement('details');
            details.className = 'save-receipt';
            const summary = document.createElement('summary');
            summary.textContent = `Show the ${lines.length === 1 ? 'day' : lines.length + ' days'}`;
            details.appendChild(summary);
            details.appendChild(receiptListNode(document, lines));
            formFeedback.appendChild(details);
        }
        // A receipt does not time out (header).
        if (!lines?.length) _feedbackTimer = setTimeout(hideFeedback, 7000);

        showToast('✓ ' + msg);
    }

    /**
     * The bottom confirmation, visible wherever the page is scrolled: the inline lines sit at the TOP of their cards.
     * @param {string} msg
     */
    function showToast(msg) {
        const toast = document.getElementById('saveToast');
        if (!toast) return;
        clearTimeout(_toastTimer);
        setStatus(toast, msg);
        toast.classList.add('visible');
        _toastTimer = setTimeout(() => toast.classList.remove('visible'), 4000);
    }

    /** Shows an error message in the week editor feedback area.  @param {string} msg */
    function showError(msg) {
        clearTimeout(_feedbackTimer);
        formFeedback.className = 'feedback error';
        setStatus(formFeedback, '⚠ ' + msg);
        formFeedback.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    /** Clears the words and any receipt too, not only the class: the confirm bar reads the line's text to decide
     *  whether the keyboard can go there. */
    function hideFeedback() {
        formFeedback.className = 'feedback';
        formFeedback.textContent = '';
        onHide();
    }

    return { showSuccess, showToast, showError, hideFeedback, holdLine: () => clearTimeout(_feedbackTimer) };
}
