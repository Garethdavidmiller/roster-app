// @ts-check
/**
 * calendar-about.js — the Calendar's About panel, opened from its header logo, and Team Week View's ? panel.
 *
 * Owns: what the About panel adds here — content that swaps with the view (Calendar or Team Week), the print
 * button's words, the bug report's "Calendar shown" line — the header logo as the keyboard-operable control that
 * opens it, and the delegated click on Team View's redrawn `#teamHelpBtn`.
 * Does NOT own: the panel's lifecycle, update status, bug link and print machinery (about-lightbox.js), the Tips
 * panel (tips-lightbox.js, calendar-tips.js), or the print paper (calendar-team-chrome.js → `applyTeamPrintPage`).
 * The logo opens About, never navigates: home has no "back" target (nav-drawer.md → Sub-page header logo).
 */

import { initAboutLightbox } from './about-lightbox.js';
import { initTipsLightbox } from './tips-lightbox.js';
import { CARD_TIPS as CALENDAR_TIPS } from './calendar-tips.js';

/**
 * The bug report's line saying whose Calendar was on screen: often a colleague's, so it is separate from who reports.
 * @param {{ accessType: string, firstRun: boolean, memberName: string|null|undefined }} o
 * @returns {string}
 */
export function calendarShownLine({ accessType, firstRun, memberName }) {
    return `Calendar shown: ${accessType === 'none' ? 'None (locked)'
        : firstRun ? 'Not selected' : (memberName || 'Not selected')}`;
}

/**
 * Wire the About panel to the Calendar's header logo.
 * @param {{ isTeamViewMode: () => boolean, sessionName: () => string|null|undefined, accessType: () => string,
 *   isFirstRun: () => boolean, currentMemberName: () => string|null|undefined }} deps
 * @returns {(() => void)|null} the panel's open, for the drawer's logo; null where the page has no logo or panel
 */
export function initCalendarAbout({ isTeamViewMode, sessionName, accessType, isFirstRun, currentMemberName }) {
    const titleIcon = document.querySelector('.title-icon');
    if (!titleIcon) return null;

    const calendarTips  = document.getElementById('calendarTips');
    const teamViewTips  = document.getElementById('teamViewTips');
    const teamViewBadge = document.getElementById('teamViewBadge');
    const printBtn      = document.getElementById('lightboxPrintBtn');
    const printHint     = document.getElementById('lightboxPrintHint');

    const about = initAboutLightbox({
        appLabel: 'Marylebone Roster — Calendar',
        // Who is REPORTING: the signed-in member, never the member on screen, who has a line of their own below.
        getUserName: () => sessionName() || 'Not signed in',
        getReportLines: () => [calendarShownLine({ accessType: accessType(), firstRun: isFirstRun(), memberName: currentMemberName() })],
        onOpen() {
            const inTeam = isTeamViewMode();
            if (calendarTips)  calendarTips.hidden  = inTeam;
            if (teamViewTips)  teamViewTips.hidden  = !inTeam;
            if (teamViewBadge) teamViewBadge.hidden = !inTeam;
            // innerHTML, not textContent: the emoji must keep its aria-hidden span, or a screen reader says "printer".
            if (printBtn)  printBtn.innerHTML    = '<span aria-hidden="true">🖨️</span> ' + (inTeam ? 'Print this week’s roster' : 'Print this calendar');
            if (printHint) printHint.textContent = inTeam ? 'Prints in A4 landscape — select landscape in your print settings if needed' : 'Prints the month on screen';
        },
        // The paper follows the open VIEW (`applyTeamPrintPage`), so Ctrl+P and AirPrint print the same as this button.
        printFn() { window.print(); },
    });
    if (!about) return null;

    // The label describes the ACTION; the <img alt> stays the brand.
    const titleIconEl = /** @type {HTMLElement} */ (titleIcon);
    titleIconEl.setAttribute('role', 'button');
    titleIconEl.setAttribute('aria-label', 'About Marylebone Roster');
    titleIconEl.tabIndex = 0;
    titleIconEl.addEventListener('keydown', (/** @type {KeyboardEvent} */ e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); titleIconEl.click(); } });
    titleIcon.addEventListener('click', (e) => {
        e.stopPropagation();
        about.open();
    });
    return about.open;
}

/** Team Week View's ? opens the app's ONE Tips panel (owner decision; calendar-tips.js says why). Its
 *  button is redrawn on every renderTeamView(), so the click is delegated. */
export function initTeamTips() {
    const tips = initTipsLightbox(CALENDAR_TIPS, { trigger: null });
    document.addEventListener('click', e => {
        // A click's target is not always an Element (the document, a text node), and those have no `closest`.
        const btn = e.target instanceof Element ? e.target.closest('#teamHelpBtn') : null;
        if (btn && tips) tips.open(/** @type {HTMLElement} */ (btn).dataset.card ?? '');
    });
}
