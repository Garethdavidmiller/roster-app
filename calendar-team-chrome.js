// @ts-check
/**
 * calendar-team-chrome.js — what changes AROUND the grid when Team Week View opens or closes: the Team
 * button's words and spoken name, the month legend, the display's accessible name, the body class
 * index.css hangs the layout on, and the landscape paper rule.
 *
 * Handed the mode, never holding it: calendar-team-view.js owns whether Team View is on and calls
 * `applyTeamViewChrome` each time that changes (the toggle, a relaunch into the grid, "Who’s on with me").
 * It left that file (Nov 2026) because none of it reads the week, the grade or the shared cache.
 */

/**
 * The landscape paper rule, owned by the MODE (v23.20).
 *
 * It used to be installed by the About lightbox's own print button, which meant the paper the
 * roster landed on depended on WHICH ROUTE you printed by: the button gave A4 landscape, while
 * Ctrl+P, the browser's File → Print and AirPrint all fell through to the stylesheet's portrait
 * — measured, by rendering the same page both ways (297×210 against 210×297). (The `p` key does
 * not print here: `calendar-app.js` stops Team View's keys before it.) A seven-column grid of
 * shift times is a landscape document whichever control the reader happened to use.
 *
 * Owning it here also retires the leak it used to guard against. The rule is present exactly
 * while team view is, so it cannot linger into a later portrait calendar print; the old
 * "clear a leaked @page from a PRIOR print first" dance existed only because an `afterprint`
 * that iOS may never fire was the thing removing it.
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

/** Applies/removes all non-content DOM changes for team view mode.
 *  @param {boolean} teamViewMode  whether Team View is on */
export function applyTeamViewChrome(teamViewMode) {
    applyTeamPrintPage(teamViewMode);
    const teamBtn = document.getElementById('teamViewBtn');
    const legend  = document.querySelector('.legend');
    if (teamBtn) {
        // AN ACTION IN BOTH VIEWS, NOT A TOGGLE (desktop audit, Nov 2026). In Team view it names
        // the view it goes BACK to, so it is neither chosen nor pressed: it wore the chosen gold
        // and announced "pressed" while saying "Month". No `.active`, no `aria-pressed`.
        // innerHTML, not textContent (v22.87): the icon is a span the compact form hides, and a
        // plain string here would put the raw emoji back the moment the view toggled. Static
        // markup, no data — nothing here comes from a user or a document.
        teamBtn.innerHTML = teamViewMode
            ? '<span class="btn-ico" aria-hidden="true">📅</span> Month'
            : '<span class="btn-ico" aria-hidden="true">👥</span> Team';
        // Each name carries the word the button shows (WCAG 2.5.3 Label in Name — a voice user
        // says "Month"), as #prevMonth's "Prev month" does; "monthly" is not the word "Month".
        teamBtn.setAttribute('aria-label', teamViewMode
            ? 'Switch back to the month view'
            : 'Switch to Team Week View');
    }
    // The month's Prev · name · Next row is hidden by `body.team-view-active` in index.css, and
    // only there: below 1024px it goes, on a desktop its slot is kept so the toggle does not move
    // under the pointer. One rule per width, which an inline style here could not express.
    if (legend)  /** @type {HTMLElement} */ (legend).style.display = teamViewMode ? 'none' : '';
    // The same #calendarDisplay region holds a 7-day team table in team view — keep its
    // accessible name honest for screen-reader users instead of always saying "calendar".
    const display = document.getElementById('calendarDisplay');
    if (display) display.setAttribute('aria-label', teamViewMode ? 'Team week roster' : 'Monthly roster calendar');
    document.body.classList.toggle('team-view-active', teamViewMode);
}
