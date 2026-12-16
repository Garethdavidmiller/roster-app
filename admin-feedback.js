// @ts-check
/**
 * admin-feedback.js — Change a Shift's feedback: the line under the week editor and the toast at the foot of the
 * page. A success can carry a receipt (one line per changed day, in a fold); an error scrolls into view;
 * clearing the line also takes the week card's over-allowance question down (`onHide`).
 *
 * Moved verbatim out of admin-app.js on 4 December 2026, its handles handed in, as the save flow and the
 * allowance banner were. What each line says is the caller's; when a line fades is decided here:
 *   - a success with NO receipt fades after 7 seconds; a receipt never times out, because its fold is a control
 *     and a timer would drop focus on <body> mid-check;
 *   - the toast fades after 4 seconds;
 *   - `holdLine` stops a pending fade: the over-allowance question must not be taken down by an earlier
 *     success line's timer (admin-confirm-bar.js → `beforeShow`).
 */

import { receiptListNode } from './admin-period-dates.js';
import { setStatus } from './status-text.js';

/**
 * @param {{ doc: Document, line: HTMLElement, onHide: () => void }} deps
 *   line — the feedback line (#formFeedback); onHide — what else clearing the line clears
 * @returns {{ showSuccess: (msg: string, lines?: string[], o?: { toast?: boolean }) => void, showToast: (msg: string) => void,
 *   showError: (msg: string) => void, hideFeedback: () => void, holdLine: () => void }}
 */
export function createFeedback({ doc, line, onHide }) {
    const document = doc;
    const formFeedback = line;
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let _toastTimer;
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let _feedbackTimer;
    /**
     * @param {string} msg
     * @param {string[]} [lines] one per changed DAY — rendered as an expandable receipt. Built with DOM
     *   nodes rather than markup: the lines carry member-entered times and notes, and textContent
     *   cannot be made to mean anything but text.
     * @param {{ toast?: boolean }} [o] `toast: false` for STAGED days (Apply): the toast confirms a SAVE, and it covered the Unsaved bar.
     */
    function showSuccess(msg, lines, { toast = true } = {}) {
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
        // A RECEIPT DOES NOT TIME OUT: the fold is an interactive control, and a timer would drop focus
        // on <body> mid-check. It stays until the next save, error or member change replaces it.
        if (!lines?.length) _feedbackTimer = setTimeout(hideFeedback, 7000);

        // Also show a bottom-anchored toast so confirmation is visible regardless of scroll position
        if (toast) showToast('✓ ' + msg);
    }

    /**
     * The bottom-anchored confirmation, visible wherever the page is scrolled: the inline lines sit at
     * the TOP of their cards, a screen's height above the control used. Save and a recorded-dates delete.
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

    /** Clears the week editor feedback area — its words and any receipt too, not only the class that shows it: the
     *  confirm bar reads the line's text to decide whether it is a place to send the keyboard (admin-confirm-bar.js). */
    function hideFeedback() {
        formFeedback.className = 'feedback';
        formFeedback.textContent = '';
        onHide();
    }

    return { showSuccess, showToast, showError, hideFeedback, holdLine: () => clearTimeout(_feedbackTimer) };
}
