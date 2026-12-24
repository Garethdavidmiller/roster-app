// @ts-check
/**
 * calendar-drawer.js — the Calendar's menu (the shared drawer), built for whoever is signed in WHEN IT IS
 * BUILT, and able to be built again.
 *
 * The drawer is set up as the page loads, BEFORE access is decided, so a locked visitor still has it (the guides,
 * About). `initNavPanel` fixes everything that depends on who is signed in at that moment: the pills, the footer's
 * name, Sign out, the bell, and which opens the usage counters leave out. So a sign-in WITHOUT a reload
 * (`finishSignIn`, calendar-access.js) rebuilds it in place, `resetNavPanel()` then `initNavPanel()`.
 * Who is signed in is read from the SAVED SESSION, never the picker's name: on the station PC the picker is whichever
 * row was chosen last, and the drawer's identity is also the usage counters' admin exclusion (usage-reporter.js).
 * With no session, the drawer has no name, no Sign out and no admin pills.
 */

import { initNavPanel, resetNavPanel } from './nav-panel.js';
import { getSession } from './session.js';
import { navGatesFor } from './auth-policy.js';   // pill gating only — never a boundary

/**
 * The page hooks the drawer is wired to. They do not depend on who is signed in, so a rebuild reuses them.
 * @typedef {object} CalendarDrawerDeps
 * @property {Promise<any>} authReady   the AUTH promise, not the access one: it gates open counters, which are writes
 * @property {() => void} onLogoClick   opens the Calendar's About panel
 * @property {() => void} onSignOut     the page's sign-out (`signOutAndLeave`)
 * @property {() => boolean} canReadDocuments  may the drawer's two document links read?
 * @property {(id: string) => boolean} [onReadNotice]  shows a notice again (calendar-notices.js → `readNoticeAgain`)
 */

/**
 * The drawer a session gets. Pure.
 * @param {{ name?: string }|null|undefined} session  the SAVED session, or none (locked)
 * @param {CalendarDrawerDeps} deps
 * @returns {Parameters<typeof initNavPanel>[0]}
 */
export function calendarDrawerOptions(session, deps) {
    const name = session?.name || null;
    return {
        authReady: deps.authReady,
        currentPage: 'calendar',
        // The SESSION only, never the selected member — see the module header.
        memberName: name,
        ...navGatesFor(name),   // all false with no session
        onLogoClick: deps.onLogoClick,
        // Null renders no member footer at all.
        onSignOut: name ? () => deps.onSignOut() : null,
        canReadDocuments: deps.canReadDocuments,
        onReadNotice: deps.onReadNotice ?? null,
    };
}

/** The hooks the drawer was last wired with, so a rebuild needs nothing passed in. @type {CalendarDrawerDeps|null} */
let _deps = null;

/**
 * Build the drawer for the session saved now. Called once, at load.
 * @param {CalendarDrawerDeps} deps
 */
export function wireCalendarDrawer(deps) {
    _deps = deps;
    initNavPanel(calendarDrawerOptions(getSession(), deps));
}

/**
 * Take the drawer down and build it again for the session saved NOW, after a sign-in that did not reload the page.
 * `resetNavPanel` first closes an open drawer, its lightboxes and their history entry, so this is safe whatever is
 * open. Does nothing before `wireCalendarDrawer` has run.
 * @returns {boolean} whether a drawer was rebuilt
 */
export function rewireCalendarDrawer() {
    if (!_deps) return false;
    resetNavPanel();
    initNavPanel(calendarDrawerOptions(getSession(), _deps));
    return true;
}
