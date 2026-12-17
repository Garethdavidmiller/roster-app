// @ts-check
/**
 * calendar-member-messages.js — what the Calendar says when it cannot show the member a reader expected: the
 * one-time banner for a saved name the roster no longer holds, and the first-run "Choose your name" prompt
 * drawn in the grid's place (in its own words for a signed-in login with no roster row of its own).
 *
 * Owns: the banner's words (`staleMemberLine`, pure and unit-tested) and the line it adds and later takes
 * away (`showStaleMemberBanner`), and the first-run prompt's markup and announcement (`showFirstRunPrompt`).
 * Does NOT own: WHETHER either applies — the saved name's flag and the first run are calendar-member.js's
 * (`takeStaleMemberName`, one-shot, and `isFirstRun`) — nor WHEN they are shown: calendar-app.js calls the
 * banner from the pre-branch init block for team-view users and from `renderCalendar` for calendar-view
 * users, and the prompt from `renderCalendar` (calendar.md → `_staleMemberName`).
 * Edit here for: either message. calendar-member-messages.test.mjs holds the words.
 */

import { getSession } from './session.js';

/**
 * The banner's sentence for a saved name the roster no longer holds.
 * @param {{ staleName: string, fallbackName: string|null, inTeamView?: boolean, ownName?: string|null }} o
 *   `fallbackName` the member now shown — null on a first run, which shows nobody, so the line names no one;
 *   `inTeamView` the page opens in Team View, where the name picker is hidden; `ownName` the signed-in member's.
 * @returns {string}
 */
export function staleMemberLine({ staleName, fallbackName, inTeamView = false, ownName = null }) {
    // The signed-in member's OWN name (a row hidden after a move into management, say) is said to
    // them, not about them in quotes.
    // Team View hides the picker (index.css), so there the line says how to reach it.
    const where = inTeamView ? 'Select 📅 Month, then choose a name from the list.' : 'Choose a name from the list below.';
    // A name is never split across lines ("G. / Miller"): its spaces are non-breaking.
    const nb = (/** @type {string} */ s) => s.replace(/ /g, '\u00a0');
    const who = staleName === ownName ? 'Your name' : `“${nb(staleName)}”`;
    return fallbackName
        ? `${who} is no longer in the roster — showing ${nb(fallbackName)}’s calendar. ${where}`
        : `${who} is no longer in the roster. ${where}`;
}

/**
 * Shows the one-time "stale member removed from roster" error banner.
 * Called from the pre-branch init block (team-view path) and from renderCalendar()
 * (calendar-view path). takeStaleMemberName() is one-shot so only one path fires.
 * @param {string} staleName  The name that was no longer found in the roster.
 * @param {string|null} fallbackName  The member now being shown — null on a first run, which shows
 *   nobody (the "choose your name" prompt), so the line names no one.
 * @param {boolean} [inTeamView]  The page opens in Team View, where the name picker is hidden.
 * @param {string|null} [ownName]  The signed-in member's name, said to them as "Your name".
 */
export function showStaleMemberBanner(staleName, fallbackName, inTeamView = false, ownName = null) {
    const banner = document.getElementById('errorBanner');
    if (!banner) return;
    // A LINE OF ITS OWN, BESIDE WHATEVER THE BANNER ALREADY SAYS. The start-up roster check may have
    // written its warning here first, to stay until a reload; only this line times out, and the
    // banner goes with it only when nothing else is left in it.
    const line = document.createElement('div');
    line.textContent = staleMemberLine({ staleName, fallbackName, inTeamView, ownName });
    banner.appendChild(line);
    banner.classList.add('visible');
    setTimeout(() => {
        line.remove();
        if (!banner.textContent?.trim()) banner.classList.remove('visible');
    }, 30000);
}

/**
 * The first-run prompt's words, for the two readers `isFirstRun` (calendar-member.js) lets through.
 * A brand-new visitor, signed out, is asked for their own name. A SIGNED-IN login with no roster row of
 * its own (Other Staff, a hidden manager) is asked whose roster to see instead: its name is not in the
 * list (`populateTeamMemberDropdown` leaves hidden rows out), and "your name" sent it looking for itself
 * and concluding its account was broken (5 Dec 2026). A signed-in reader WITH a visible row never meets the
 * prompt — `isFirstRun` selects their own calendar — so any session name here means "no row of its own".
 * `signedOut` stays although the grid draws only after a NAMED grant since the staff PIN retired (23 Nov 2026):
 * the prompt reads the session as it is drawn, and a session cleared on this page by a sign-out in another tab is
 * still asked for a name in words that do not assume it is signed in (calendar audit, debt 3).
 */
const FIRST_RUN_WORDS = {
    signedOut: {
        heading: 'Choose your name to see your shifts',
        body:    'Pick your name from the list above, and your roster will appear.',
        spoken:  'Choose your name from the list above to see your shifts.',
    },
    noRosterOfItsOwn: {
        heading: 'Choose whose roster to see',
        body:    'Your sign-in has no roster of its own. Pick a colleague from the list above to see their shifts.',
        spoken:  'Choose a colleague from the list above to see their shifts.',
    },
};

/**
 * First run (H1): nobody has chosen a roster to show — a new visitor, or a signed-in login with no roster
 * row of its own (Other Staff, a hidden manager; `isFirstRun`). A prompt to choose a name INSTEAD of the
 * default member's roster, which the reader could mistake for their own; its words are chosen by whether
 * anybody is signed in (`FIRST_RUN_WORDS`). Picking a name → saveSelectedMember → renderCalendar, which
 * replaces it.
 */
export function showFirstRunPrompt() {
    const el = document.getElementById('calendarDisplay');
    if (!el) return;
    const words = getSession()?.name ? FIRST_RUN_WORDS.noRosterOfItsOwn : FIRST_RUN_WORDS.signedOut;
    el.innerHTML =
        '<div class="first-run-prompt">' +
          '<div class="first-run-emoji" aria-hidden="true">👋</div>' +
          `<h2>${words.heading}</h2>` +
          `<p>${words.body}</p>` +
        '</div>';
    // Don't leave a real member's name on the print header while no one is selected.
    document.querySelector('.header')?.removeAttribute('data-member-name');
    // Announce to screen readers — the prompt replaces the calendar grid silently otherwise.
    const announcer = document.getElementById('ariaAnnouncer');
    if (announcer) {
        announcer.textContent = '';
        requestAnimationFrame(() => {
            announcer.textContent = words.spoken;
        });
    }
}
