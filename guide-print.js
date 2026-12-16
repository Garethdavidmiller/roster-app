// @ts-check
// guide-print.js — the ⤓ PDF button on every guide, and the FIP guide's per-country print buttons.
//
// A MODULE since v24.61 (it was a classic `<script defer>` for the three guides that then loaded it;
// the Railcard and Rangers guides each carried their own two-line copy). It became one so that it
// could import the print guard: in a home-screen web app on iOS 27 `window.print()` does nothing
// (print-guard.js has the reference), and a button that silently does nothing is the worst kind of
// broken. All five guides now load this one file as `<script type="module">`.
//
// ONE DELEGATED LISTENER, on the document, in the bubble phase. The FIP guide's per-country buttons
// are created at runtime and prepare the page in their own handlers (fip-guide.js) — bound on the
// button itself, so they run first — and then this prints. The ⤓ button's capture-phase
// prepare in fip-guide.js runs before this for the same reason. Nothing here prepares anything;
// it only decides between printing and explaining.
import { printOrExplain, openInSafari, PRINT_UNAVAILABLE_TEXT, OPEN_IN_SAFARI_LABEL } from './print-guard.js';
import { emojiOnWindows } from './windows-emoji.js';

// SATIN'S EMOJI ON A WINDOWS PC (moved here with the guides' move to Satin only, docs/SATIN_ONLY_PLAN.md 2.7, v29.24): Windows
// draws its own flat emoji, so there the guides, as every page, take the app's Noto set (`html.sp-win`, the emoji block at the
// end of guide-shell.css). satin-dress-guides.js did this while it dressed each guide; a guide's own module does it now,
// because it is a question only the browser can answer. guide-print.js because every guide loads it as a module.
try { emojiOnWindows(); } catch (err) { console.error('[guide] emoji:', err); }

const NOTICE_ID = 'printUnavailable';

/**
 * Say why the button did nothing, once, with the one tap that fixes it — under the door that holds the ⤓ (under the
 * header on a page with no door).
 *
 * TWO THINGS SO A SCREEN READER HEARS IT (guides check, 16 Dec 2026). A live region inserted with its words already in
 * it is often not announced, and focus then moves to the button, which read only "Open in Safari, button". So the
 * button is DESCRIBED by the words (`aria-describedby`), which a reader announces on focus whatever the region did.
 * And not straight under the header: Satin's navy corners hang 24px below it, over the strip's first line.
 */
function explain() {
    // A page that PREPARED for this print undoes it now (whole-app review, Oct 2026): the FIP guide
    // opens every country card before deciding, and with no print coming neither `afterprint` nor a
    // return to the page ever fires, so every card stayed open on an installed iOS 27 app.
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
