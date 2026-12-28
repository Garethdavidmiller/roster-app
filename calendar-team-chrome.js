// @ts-check
/**
 * calendar-team-chrome.js — what changes AROUND the grid when Team Week View opens or closes: the Team button's
 * words and spoken name, the legend, the display's accessible name, the body class index.css hangs the layout on,
 * and the landscape paper rule.
 *
 * Handed the mode, never holding it: calendar-team-view.js owns it, and calls `applyTeamViewChrome` each time it
 * changes.
 */

/**
 * The landscape paper rule, owned by the MODE: installed by a print button, Ctrl+P, File → Print and AirPrint would
 * fall through to the stylesheet's portrait. Present exactly while Team View is, so no `afterprint` (which iOS may
 * never fire) has to remove it.
 */
/** @param {boolean} on */
function applyTeamPrintPage(on) {
    const ID = 'tvPrintPage';
    const existing = document.getElementById(ID);
    if (!on) { existing?.remove(); return; }
    if (existing) return;
    const st = document.createElement('style');
    st.id = ID;
    st.textContent = '@page { size: A4 landscape; margin: 1cm; }';
    document.head.appendChild(st);
}

/** @param {boolean} teamViewMode  whether Team View is on */
export function applyTeamViewChrome(teamViewMode) {
    applyTeamPrintPage(teamViewMode);
    const teamBtn = document.getElementById('teamViewBtn');
    const legend  = document.querySelector('.legend');
    if (teamBtn) {
        // The menu's search presses it only while pressing it OPENS Team View (card-collapse.js → `placeOnPage`).
        teamBtn.dataset[teamViewMode ? 'placeShown' : 'place'] = 'team';
        delete teamBtn.dataset[teamViewMode ? 'place' : 'placeShown'];
        // AN ACTION IN BOTH VIEWS, NOT A TOGGLE: in Team View it names the view it goes BACK to, so no `.active`
        // and no `aria-pressed`. innerHTML, because the icon is a span the compact form hides.
        teamBtn.innerHTML = teamViewMode
            ? '<span class="btn-ico" aria-hidden="true">📅</span> Month'
            : '<span class="btn-ico" aria-hidden="true">👥</span> Team';
        // Each name carries the word the button shows (WCAG 2.5.3): a voice user says "Month", and "monthly" is not
        // that word.
        teamBtn.setAttribute('aria-label', teamViewMode
            ? 'Switch back to the month view'
            : 'Switch to Team Week View');
    }
    // The month's controls row is hidden by `body.team-view-active` in index.css alone: on a desktop its slot is
    // kept, so the toggle does not move under the pointer, which an inline style could not express.
    if (legend)  /** @type {HTMLElement} */ (legend).style.display = teamViewMode ? 'none' : '';
    // The same region holds a team table in Team View, so it must not say "calendar".
    const display = document.getElementById('calendarDisplay');
    if (display) display.setAttribute('aria-label', teamViewMode ? 'Team week roster' : 'Monthly roster calendar');
    document.body.classList.toggle('team-view-active', teamViewMode);
}
