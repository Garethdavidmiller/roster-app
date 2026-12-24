// @ts-check
/**
 * print-notice.js — on a page that prints a NOTE instead of itself (Admin, Settings, Operations), the print key says so
 * instead of opening a print preview of that note (owner decision).
 *
 * The three pages are interactive and print no content by decision. The browser's Print MENU, and a phone's share
 * sheet, cannot be stopped by a page, so each carries a `.print-notice` that its print rules show in the page's place
 * (the end of shared-cards.css). Its KEYBOARD shortcut can be: Ctrl+P, or ⌘P on a Mac, reaches the page first.
 *
 * ONE SET OF WORDS: the dialog reads the page's `.print-notice`, so the shortcut and the paper cannot drift apart. A
 * page with no note is left alone. Idempotent: Operations runs its start-up again after an in-place sign-in.
 */

const WIRED = 'printNoticeKey';

/**
 * Is this keydown the print shortcut? Never with Shift or Alt: Ctrl+Shift+P is a browser's own "print using the system
 * dialog", and is left to it.
 * @param {Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>} e
 * @returns {boolean}
 */
export function isPrintKey(e) {
    return (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && typeof e.key === 'string' && e.key.toLowerCase() === 'p';
}

/** @param {Element|null|undefined} el */
const words = (el) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

/**
 * What the dialog says, read from the page's note; null where the page has none.
 * @param {ParentNode} doc
 * @returns {{ title: string, message: string, toCalendar: boolean } | null}
 */
export function noticeWords(doc) {
    const notice = doc.querySelector('.print-notice');
    if (!notice) return null;
    const page = words(notice.querySelector('.print-notice-page')) || 'This page';
    const what = words(notice.querySelector('.print-notice-what'));
    const act = notice.querySelector('.print-notice-act');
    return {
        title: `${page} doesn’t print`,
        message: [what, words(act)].filter(Boolean).join(' '),
        toCalendar: !!act?.classList.contains('print-notice-act--go'),
    };
}

/** @typedef {{ title: string, message: string, confirmLabel?: string, cancelLabel?: string|null }} DialogAsk */
/** @typedef {Pick<Window, 'addEventListener'> & { location: Pick<Location, 'assign'> }} KeyWindow */

/**
 * Catch the print shortcut on this page and say what the note says instead.
 * @param {{ confirmDialog: (o: DialogAsk) => Promise<unknown>, doc?: Document, win?: KeyWindow }} deps
 */
export function refusePrintKey({ confirmDialog, doc = document, win = window }) {
    const said = noticeWords(doc);
    if (!said || doc.documentElement.dataset[WIRED]) return;
    doc.documentElement.dataset[WIRED] = '1';
    let open = false;
    win.addEventListener('keydown', (/** @type {Event} */ e) => {
        if (!isPrintKey(/** @type {KeyboardEvent} */ (e))) return;
        e.preventDefault();
        if (open) return;   // held down, or pressed again while it is up
        open = true;
        const done = () => { open = false; };
        // LEAVE ONCE THE DIALOG HAS GONE, never from inside its press: closing it steps back through the history, and a
        // Back issued over a page change on its way cancels it.
        (said.toCalendar
            ? confirmDialog({ title: said.title, message: said.message, confirmLabel: 'Open the Calendar', cancelLabel: 'Close' })
                .then(yes => { if (yes) win.location.assign('./'); })
            : confirmDialog({ title: said.title, message: said.message, confirmLabel: 'OK', cancelLabel: null })
        ).then(done, done);
    }, true);
}
