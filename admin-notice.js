// @ts-check
/**
 * admin-notice.js — Admin's one-time notice: record your agreed 2027 leave (`leave-2027`; owner, 23 Dec 2026).
 *
 * Owns: who it is for, when it may open, its own words for a colleague moving to the new link, and what its button does.
 * Does NOT own: the card's markup (admin.html) or the leave card it opens (`openLeaveCard` is admin-app.js's).
 *
 *  · FOR WHOEVER HAS AN ALLOWANCE FOR 2027, asked of `entitlementFor`, the leave card's own question. Refused → unflagged:
 *    the flag is the DEVICE's, and the next person signed in here may be somebody it is for.
 *  · ONLY A COLLEAGUE THE NEW LINK IS FOR IS TOLD TO CHECK AGAIN (`isNormalCeaContract`). CESs, Dispatchers and
 *    bilingual contracts keep their own links, so for them nothing moves and the line would only worry them.
 *  · ITS WORDS SAY "AGREED", because the app records leave and asks nobody for it. And they say "once your new shifts show
 *    on the Calendar", not "when the link starts": the start day is not agreed, leave is judged against the new line from
 *    the release that brings the moves in, and it is something the reader can see for themselves.
 *  · IT GIVES WAY to anything the page must ask first. The coordinator calls it after the records are read and the
 *    unsaved-changes offer is answered; a set-password step that may still be coming holds it to a later load.
 *  · A link to a list INSIDE a card (the Calendar's "Leave dates") is not covered. A link to the leave card is: that is the
 *    reader this is for, and closing it leaves them on the card.
 */
import { createLightbox, openNoticeIfClear } from './overlay.js';
import { archiveNotice, isNoticeExpired } from './notice-archive.js';
import { lsAvailable, lsGet, lsSet } from './ls.js';
import { isNormalCeaContract } from './auth-policy.js';
import { passwordStepMayBeDue } from './password-force.js';
import { entitlementFor } from './al-entitlement.js';
import { NESTED_DEEP_LINKS } from './admin-deep-link.js';
import { teamMembers } from './roster-data.js';

// @removeAfter 2027-06-21 the 2027 leave notice (leave-2027, posted 23 Dec 2026), 180 days on — /new-notice's retire checklist
const DONE_KEY = 'myb_notice_leave_2027_done';
const STARTS   = new Date(2026, 11, 23);   // local midnight, its posting day
const LAST_DAY = '31 Jan 2027';            // offered through the whole of it

/** What App Notices keeps, for 180 days: true before the new link starts and after it. */
const LEAVE_2027_RECORD = {
    id: 'leave-2027', section: 'Admin', date: '23 Dec 2026',
    title: 'Record your 2027 leave',
    body: 'Agreed leave for 2027 goes in 🏖️\u00a0Record Annual Leave on the Admin page (☰\u00a0then 📝\u00a0Admin). Moving to '
        + 'Balanced\u00a0V6, the new CEA link? Once your new shifts show on the Calendar, check each holiday again, because '
        + 'your rest days will have changed.',
};

/**
 * Open the notice if it is this member's and nothing else has the screen.
 * @param {{ member: string|null|undefined, openLeaveCard: () => void }} deps
 * @returns {boolean} whether it opened
 */
export function showLeaveNotice({ member, openLeaveCard }) {
    const overlay = document.getElementById('leaveNoticeLb');
    if (!overlay || !member || !lsAvailable() || lsGet(DONE_KEY)) return false;   // storage that keeps no flag: never asked
    if (isNoticeExpired(LAST_DAY, 1)) { lsSet(DONE_KEY, '1'); return false; }
    if (Date.now() < STARTS.getTime()) return false;
    if (location.hash.slice(1) in NESTED_DEEP_LINKS || passwordStepMayBeDue(member)) return false;
    const row = teamMembers.find(m => m.name === member && !m.hidden);
    if (!row || entitlementFor(row, 2027) === null) return false;

    const moving = document.getElementById('leaveNoticeMoving');
    if (moving) moving.hidden = !isNormalCeaContract(member);

    const lb = createLightbox({
        overlay,
        content:  /** @type {HTMLElement} */ (document.getElementById('leaveNoticeContent')),
        closeBtn: /** @type {HTMLElement} */ (document.getElementById('leaveNoticeClose')),
        onOpen:  () => archiveNotice(LEAVE_2027_RECORD),
        onClose: () => lsSet(DONE_KEY, '1'),
    });
    // Two frames after the close has landed, or the browser's own scroll restore stops the card's (paycalc-lightboxes.js).
    document.getElementById('leaveNoticeGo')?.addEventListener('click', () => {
        lb.close().then(() => requestAnimationFrame(() => requestAnimationFrame(openLeaveCard)));
    });
    return openNoticeIfClear(lb);
}
