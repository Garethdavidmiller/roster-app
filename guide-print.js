// @ts-check
// guide-print.js — the ⤓ PDF button on every guide, and the FIP guide's per-country print buttons.
//
// A MODULE, so that it can import the print guard: in a home-screen app on iOS 27 `window.print()` does nothing
// (print-guard.js), so the tap must explain itself instead.
//
// ONE DELEGATED LISTENER, on the document, in the bubble phase, so the FIP guide's own handlers (fip-guide.js) have
// already prepared the page. Nothing here prepares anything; it only decides between printing and explaining.
import { printOrExplain, openInSafari, PRINT_UNAVAILABLE_TEXT, OPEN_IN_SAFARI_LABEL } from './print-guard.js';
import { emojiOnWindows } from './windows-emoji.js';

// THE APP'S EMOJI ON A WINDOWS PC (`html.sp-win`, the end of guide-shell.css): here because every guide loads it.
try { emojiOnWindows(); } catch (err) { console.error('[guide] emoji:', err); }

const NOTICE_ID = 'printUnavailable';

/**
 * Say why the button did nothing, with the one tap that fixes it — under the door that holds the ⤓, or under the header
 * on a page with no door (never straight under a header: Satin's navy corners hang 24px below it).
 *
 * The button is DESCRIBED by the words (`aria-describedby`): a live region inserted with its words already in it is
 * often not announced, and focus then moves to a button that reads only "Open in Safari".
 */
function explain() {
    // A page that PREPARED for this print undoes it now (the FIP guide opened every card): with no print coming, no
    // `afterprint` ever fires.
    document.dispatchEvent(new Event('guide:print-refused'));
    let notice = document.getElementById(NOTICE_ID);
    if (!notice) {
        notice = document.createElement('p');
        notice.id = NOTICE_ID;
        notice.className = 'print-unavailable';
        notice.setAttribute('role', 'status');
        const text = document.createElement('span');
        text.id = `${NOTICE_ID}Text`;
        text.textContent = PRINT_UNAVAILABLE_TEXT + ' ';
        const open = document.createElement('button');
        open.type = 'button';
        open.className = 'print-unavailable-open';
        open.textContent = OPEN_IN_SAFARI_LABEL;
        open.setAttribute('aria-describedby', text.id);
        open.addEventListener('click', () => openInSafari());
        notice.append(text, open);
        const after = document.querySelector('.sp-gdoor') || document.querySelector('.page-header');
        if (after?.parentNode) after.parentNode.insertBefore(notice, after.nextSibling);
        else document.body.prepend(notice);
    }
    notice.scrollIntoView?.({ block: 'nearest' });
    /** @type {HTMLButtonElement|null} */ (notice.querySelector('button'))?.focus();
}

document.addEventListener('click', (e) => {
    const target = /** @type {Element|null} */ (e.target instanceof Element ? e.target : null);
    if (!target?.closest('.btn-print, .btn-print-country')) return;
    printOrExplain({ explain });
});
