// @ts-check
/**
 * calendar-about.js — the Calendar's About panel, opened from its header logo, and Team Week View's ? panel.
 *
 * Owns: what the About panel adds on this page — its content swapping with the view (Calendar or Team Week),
 * the print button's words, the bug report's "Calendar shown" line (`calendarShownLine`, pure and
 * unit-tested) — the header logo as the keyboard-operable control that opens it, and the delegated click that
 * opens the shared Tips panel from Team View's redrawn `#teamHelpBtn`.
 * Does NOT own: the About panel's lifecycle, update status, bug link and print machinery (about-lightbox.js),
 * the Tips panel (tips-lightbox.js, its content calendar-tips.js), or the paper a print uses — the VIEW
 * decides that (calendar-team-chrome.js → `applyTeamPrintPage`).
 * Edit here for: the Calendar's About panel or Team View's ?. The Calendar's header logo opens About, never
 * navigates: home has no "back" target (nav-drawer.md → Sub-page header logo).
 */

import { initAboutLightbox } from './about-lightbox.js';
import { initTipsLightbox } from './tips-lightbox.js';
import { CARD_TIPS as CALENDAR_TIPS } from './calendar-tips.js';

/**
 * The bug report's line saying whose Calendar was on screen — the member shown is a colleague's as often as
 * the reader's own, so it is a line of its own beside who is reporting.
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

    // Elements that swap depending on whether the calendar or team view is active
    const calendarTips  = document.getElementById('calendarTips');
    const teamViewTips  = document.getElementById('teamViewTips');
    const teamViewBadge = document.getElementById('teamViewBadge');
    const printBtn      = document.getElementById('lightboxPrintBtn');
    const printHint     = document.getElementById('lightboxPrintHint');

    const about = initAboutLightbox({
        appLabel: 'Marylebone Roster — Calendar',
        // WHO IS REPORTING, as every other page says it: the signed-in member, or how the
        // Calendar was opened without one. The member on screen is a colleague's calendar as
        // often as the reader's own, so it has a line of its own.
        getUserName: () => sessionName() || 'Not signed in',
        getReportLines: () => [calendarShownLine({ accessType: accessType(), firstRun: isFirstRun(), memberName: currentMemberName() })],
        onOpen() {
            // Swap content based on current view mode
            const inTeam = isTeamViewMode();
            if (calendarTips)  calendarTips.hidden  = inTeam;
            if (teamViewTips)  teamViewTips.hidden  = !inTeam;
            if (teamViewBadge) teamViewBadge.hidden = !inTeam;
            // The emoji keeps its own aria-hidden span, as the markup gives it: `textContent`
            // would wipe it, and a screen reader would then say "printer".
            if (printBtn)  printBtn.innerHTML    = '<span aria-hidden="true">🖨️</span> ' + (inTeam ? 'Print this week’s roster' : 'Print this calendar');
            if (printHint) printHint.textContent = inTeam ? 'Prints in A4 landscape — select landscape in your print settings if needed' : 'Prints the current month’s calendar';
        },
        // Just print. The paper is decided by which VIEW is open, not by which control
        // reached the printer — `calendar-team-chrome.js`'s `applyTeamPrintPage` installs the
        // landscape @page while team view is active and removes it on the way out, so Ctrl+P,
        // File → Print and AirPrint print the same as this button.
        printFn() { window.print(); },
    });
    if (!about) return null;

    // The logo opens the About panel — a keyboard-operable control. Its own label describes
    // the ACTION (the <img alt> stays the brand). About is also reachable via the drawer brand.
    const titleIconEl = /** @type {HTMLElement} */ (titleIcon);
    titleIconEl.setAttribute('role', 'button');
    titleIconEl.setAttribute('aria-label', 'About Marylebone Roster');
    titleIconEl.tabIndex = 0;
    titleIconEl.addEventListener('keydown', (/** @type {KeyboardEvent} */ e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); titleIconEl.click(); } });
    titleIcon.addEventListener('click', (e) => {
        e.stopPropagation();
        about.open(); // Content adjusts based on teamViewMode inside onOpen()
    });
    // Calendar keeps its header logo opening About (no "back" target on home). Also exposed so the
    // nav-panel drawer logo opens the same panel.
    return about.open;
}

/** Team Week View's ? opens the app's ONE Tips panel (owner, 25 Nov 2026; calendar-tips.js says why). Its
 *  button is redrawn on every renderTeamView(), so the click is delegated here rather than wired once. */
export function initTeamTips() {
    const tips = initTipsLightbox(CALENDAR_TIPS, { trigger: null });
    document.addEventListener('click', e => {
        // A click's target is not always an Element: one dispatched on the document itself (or a text node's, in
        // an older engine) has no `closest`, and threw here (panels audit D8).
        const btn = e.target instanceof Element ? e.target.closest('#teamHelpBtn') : null;
        if (btn && tips) tips.open(/** @type {HTMLElement} */ (btn).dataset.card ?? '');
    });
}
