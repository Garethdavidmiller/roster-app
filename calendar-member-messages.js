// @ts-check
/**
 * calendar-member-messages.js — what the Calendar says when it cannot show the member a reader expected: the
 * one-time banner for a saved name the roster no longer holds, and the first-run "Choose your name" prompt.
 *
 * Does NOT own: WHETHER either applies (calendar-member.js: `takeStaleMemberName`, one-shot, and `isFirstRun`), nor
 * WHEN they are shown (calendar-app.js: the banner from the pre-branch init block for Team View, from
 * `renderCalendar` for the month; calendar.md → `_staleMemberName`).
 */

import { getSession } from './session.js';

/**
 * The banner's sentence for a saved name the roster no longer holds.
 * @param {{ staleName: string, fallbackName: string|null, inTeamView?: boolean, ownName?: string|null }} o
 *   `fallbackName` the member now shown, null on a first run, which shows nobody; `ownName` the signed-in member's.
 * @returns {string}
 */
export function staleMemberLine({ staleName, fallbackName, inTeamView = false, ownName = null }) {
    // The reader's OWN name (a row hidden after a move into management, say) is said to them, not quoted about
    // them.
    // Team View hides the picker (index.css), so there the line says how to reach it.
    const where = inTeamView ? 'Select 📅 Month, then choose a name from the list.' : 'Choose a name from the list below.';
    // Non-breaking spaces: a name is never split across lines.
    const nb = (/** @type {string} */ s) => s.replace(/ /g, '\u00a0');
    const who = staleName === ownName ? 'Your name' : `“${nb(staleName)}”`;
    return fallbackName
        ? `${who} is no longer in the roster — showing ${nb(fallbackName)}’s calendar. ${where}`
        : `${who} is no longer in the roster. ${where}`;
}

/**
 * Shows the one-time banner. `takeStaleMemberName` is one-shot, so only one of its two callers fires.
 * @param {string} staleName
 * @param {string|null} fallbackName as `staleMemberLine`'s, and so are the rest
 * @param {boolean} [inTeamView]
 * @param {string|null} [ownName]
 */
export function showStaleMemberBanner(staleName, fallbackName, inTeamView = false, ownName = null) {
    const banner = document.getElementById('errorBanner');
    if (!banner) return;
    // A LINE OF ITS OWN: the start-up roster check may already have a warning here that stays until a reload. Only
    // this line times out, and the banner goes only when nothing else is left in it.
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
 * The prompt's words, for the two readers `isFirstRun` (calendar-member.js) lets through. A SIGNED-IN login with no
 * roster row of its own (Other Staff, a hidden manager) is asked whose roster to see: its name is not in the list,
 * and "your name" would send it looking and concluding its account was broken. A signed-in reader WITH a visible
 * row never meets the prompt.
 * `signedOut` stays although the grid draws only after a named grant: a sign-out in another tab can clear the
 * session on this page.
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
 * First run: a prompt to choose a name INSTEAD of the default member's roster, which the reader could mistake for
 * their own. Picking a name re-renders the calendar over it.
 */
export function showFirstRunPrompt() {
    const el = document.getElementById('calendarDisplay');
    if (!el) return;
    const words = getSession()?.name ? FIRST_RUN_WORDS.noRosterOfItsOwn : FIRST_RUN_WORDS.signedOut;
    // Already up: every draw comes here, and the first load alone makes several, each of which would say it again.
    if (el.querySelector('.first-run-prompt h2')?.textContent === words.heading) return;
    el.innerHTML =
        '<div class="first-run-prompt">' +
          '<div class="first-run-emoji" aria-hidden="true">👋</div>' +
          `<h2>${words.heading}</h2>` +
          `<p>${words.body}</p>` +
        '</div>';
    // No real member's name on the print header while nobody is selected.
    document.querySelector('.header')?.removeAttribute('data-member-name');
    // The prompt replaces the grid silently, so screen readers are told.
    const announcer = document.getElementById('ariaAnnouncer');
    if (announcer) {
        announcer.textContent = '';
        requestAnimationFrame(() => {
            announcer.textContent = words.spoken;
        });
    }
}
