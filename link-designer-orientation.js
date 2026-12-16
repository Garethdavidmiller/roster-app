// @ts-check
/**
 * link-designer-orientation.js — the Link Designer's About panel and its orientation panel ("How this workspace
 * works"), and the header logo's way back to the calendar.
 *
 * Owns About for this page (with the Operations link, admin only), the header logo's leave through the shared
 * unsaved-work question, and the orientation panel — opened on a device's FIRST visit and from its row in About for
 * ever after, archived to App Notices once, on its first close.
 * Does NOT own whether there is unsaved work (`isDirty`, handed in), the leave question's words (page-session.js →
 * `leaveAfterAsking`), About's lifecycle (about-lightbox.js) or the one-time-notice rules (overlay.js →
 * `openNoticeIfClear`).
 * link-designer.md → The page binds it: the orientation panel NEVER expires — its audience is whoever arrives next —
 * and `#linksHowBtn` closes About before opening it (two overlays share one Escape). Do not add an expiry.
 */

import { archiveNotice } from './notice-archive.js';
import { createLightbox, openNoticeIfClear } from './overlay.js';
import { initAboutLightbox, wireHeaderLogo } from './about-lightbox.js';
import { lsGet, lsSet, lsAvailable } from './ls.js';
import { leaveAfterAsking } from './page-session.js';
import { MONTH_ABB } from './date-format.js';

/** What About calls this page — here and on the paused page (link-designer-paused.js), one spelling. */
export const LINKS_APP_LABEL = 'Marylebone Roster — Link Designer';

/**
 * Wire About and the header logo. The page wires its `?` panels between this and `initLinksWelcome`, as it always has.
 * @param {{ currentUser: string|null, isAdmin: boolean, isDirty: () => boolean }} deps
 * @returns {{ open: (() => void)|null, close: (() => void)|null }} About's open, for the drawer's logo, and its close,
 *   which the orientation panel's row asks first; both null where the page has no About panel
 */
export function initLinksAbout({ currentUser, isAdmin, isDirty }) {
    const about = initAboutLightbox({
        appLabel: LINKS_APP_LABEL,
        getUserName: () => currentUser,
    });

    // Operations is the admin's: for anybody else the link is a dead end (operations.html sends them to Admin).
    const opsLink = document.getElementById('linksOpsLink');
    if (opsLink && isAdmin) opsLink.hidden = false;

    // Header logo: back to the calendar, through the shared leave question — it opens on "Keep editing", and its
    // answer stands the unload warning aside (page-session.js), as the drawer's links do.
    wireHeaderLogo(() => leaveAfterAsking(isDirty, () => { window.location.href = './'; }));
    return { open: about ? about.open : null, close: about ? about.close : null };
}

/**
 * Wire the orientation panel: opened on a device's first visit, and from its row in About.
 * @param {{ closeAbout: (() => void)|null }} deps  About's close — "How this workspace works" dismisses it first
 */
export function initLinksWelcome({ closeAbout }) {
    // ORIENTATION: the three things a newcomer cannot work out from the screen — nothing here touches the live roster,
    // the checks report rather than approve, and designs are shared. So it NEVER expires (as an expiring notice it was
    // marked seen unshown). The ANNOUNCEMENT half is archived once, on the first close, and listed in App Notices for
    // 180 days FROM THAT CLOSE: dated to the launch (2 Aug 2026), a newcomer's copy was listed under a day they never
    // read it on, and from 29 Jan 2027 pruned the moment it was filed. The old beta key stays on devices, inert.
    (function () {
        const WELCOME_KEY   = 'myb_links_welcome_seen';
        const lb = document.getElementById('linksWelcomeLb');
        if (!lb) return;

        const welcome = createLightbox({
            overlay:  lb,
            content:  /** @type {HTMLElement} */ (document.getElementById('linksWelcomeContent')),
            closeBtn: /** @type {HTMLElement} */ (document.getElementById('linksWelcomeClose')),
            onClose() {
                // Archived once: a manual reopen would file it again under a date nobody read it on.
                if (lsGet(WELCOME_KEY)) return;
                lsSet(WELCOME_KEY, '1');
                const today = new Date();
                archiveNotice({
                    id:      'links-workspace-2026',
                    title:   'Link Designer',
                    section: 'Link Designer',
                    date:    `${today.getDate()} ${MONTH_ABB[today.getMonth()]} ${today.getFullYear()}`,   // "D Mon YYYY", the archive's key
                    body:    'Changes in the Link Designer only affect the designs saved here, never the live roster. The Design checks report which ORR fatigue factors a pattern features — they do not pass or fail a design. Designs are shared, and a deleted one stays in Recently deleted until someone removes it for good.',
                });
            },
        });

        // Never gated on the seen flag. About closes FIRST: two overlays open together share one Escape, and the buried
        // one was archived unseen. 500ms is `dismissOverlay`'s fallback, as about-lightbox.js's print button waits.
        document.getElementById('linksHowBtn')?.addEventListener('click', () => {
            closeAbout?.();
            setTimeout(() => welcome.open(), 500);
        });

        // Not where storage will not keep the flag: it would open on every load (calendar-notices.js says why).
        if (lsGet(WELCOME_KEY) || !lsAvailable()) return;
        // Never stacked on another overlay: deferred, it is unopened AND unflagged, and gets its turn on the next load.
        openNoticeIfClear(welcome);
    })();
}
