// @ts-check
/**
 * print-guard.js — can `window.print()` do anything HERE, and what to say when it cannot. No imports, so the guide
 * pages (no overlay machinery) and the app pages share one rule.
 *
 * ── THE FACT ──
 * In a home-screen web app on iOS 27, `window.print()` does nothing: no sheet, no error, no `beforeprint`. The same tap
 * in a Safari tab prints. WebKit bug 325259 places the fault outside WebKit; not fixed in 27.0.1; no page can fix it.
 *
 * ── THE RULE ──
 * `printIsBlocked()` is true for `navigator.standalone === true`, which exists on iOS alone and only for a page
 * launched from the Home Screen (`display-mode: standalone` is also true on an installed Android app, which prints).
 * NO iOS VERSION IS READ: WebKit freezes the version in the user agent (`iPhone OS 18_7` on iOS 27 too), so a version
 * check stood down on the very devices it was for. Every home-screen launch is treated as blocked: the cost is a dialog
 * on an older install that could have printed, against a button that does nothing. This stays until an installed iPhone
 * is seen to print; there is no version number to raise.
 *
 * ── WHAT IT SAYS ──
 * The fix the member can make, as one tap: `openInSafari` opens THIS url in a new context, which from a home-screen app
 * is Safari (or its in-app sheet, whose share menu also prints). The text is here so the guides' inline notice and the
 * app's dialog cannot drift apart.
 */

/** @type {string} */
export const PRINT_UNAVAILABLE_TEXT =
    'Printing isn’t available from the installed app on iPhone or iPad. Open this page in Safari to print it or save it as a PDF.';
/** @type {string} */
export const OPEN_IN_SAFARI_LABEL = 'Open in Safari';

/**
 * Would `window.print()` silently do nothing here? (See the header.)
 * @param {{ standalone?: boolean }} [env]  defaults read the live page; tests pass it.
 * @returns {boolean}
 */
export function printIsBlocked({
    standalone = typeof navigator !== 'undefined' && /** @type {any} */ (navigator).standalone === true,
} = {}) {
    return standalone === true;
}

/**
 * Open this page where printing works. Must run inside a user gesture.
 * @param {string} [url]
 */
export function openInSafari(url = window.location.href) {
    window.open(url, '_blank', 'noopener');
}

/**
 * Print, or explain why not. Every print control goes through here.
 * @param {{ print?: () => void, explain: () => void }} opts  `print` defaults to `window.print()`.
 * @returns {boolean} true when a print was attempted
 */
export function printOrExplain({ print = () => window.print(), explain }) {
    if (printIsBlocked()) { explain(); return false; }
    print();
    return true;
}

/**
 * The app pages' explanation: the shared dialog, passed in so this module stays import-free. Safari opens from INSIDE
 * the confirm tap (`onConfirm`), never after the await: the dialog settles only after its close fade and Back echo,
 * when the gesture is spent and the open is pop-up-blocked.
 * @param {(opts: { title?: string, message: string, confirmLabel?: string, cancelLabel?: string, onConfirm?: () => void }) => Promise<boolean>} confirmDialog
 * @returns {Promise<void>}
 */
export async function explainNoPrint(confirmDialog) {
    await confirmDialog({
        title: 'Printing isn’t available here',
        message: PRINT_UNAVAILABLE_TEXT,
        confirmLabel: OPEN_IN_SAFARI_LABEL,
        cancelLabel: 'Close',
        onConfirm: () => openInSafari(),
    });
}
