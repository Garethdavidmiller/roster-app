// @ts-check
/**
 * admin-notice.js — Admin's one-time notice: record your agreed 2027 leave (`leave-2027`; owner, 23 Dec 2026).
 *
 * Owns: who it is for, when it may open, its own words for a colleague moving to the new link, and what its button does.
 * Does NOT own: the card (notice-card.js), its dates and answers (notice-engine.js), nor the leave card it opens
 *   (`openLeaveCard` is admin-app.js's).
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
import { openNoticeIfClear } from './overlay.js';
import { noticeCard, noticeIsDue, afterTheClose } from './notice-engine.js';
import { isNormalCeaContract } from './auth-policy.js';
import { passwordStepMayBeDue } from './password-force.js';
import { entitlementFor } from './al-entitlement.js';
import { NESTED_DEEP_LINKS } from './admin-deep-link.js';
import { teamMembers } from './roster-data.js';

/** For a colleague moving to the new link only (header). */
const CHECK_AGAIN = 'The new link, Balanced&nbsp;V6, will change your rest days. Once your new shifts show on the Calendar, <strong>check each holiday again</strong> and adjust any days that need it.';

// @removeAfter 2027-06-21 the 2027 leave notice (leave-2027, posted 23 Dec 2026), 180 days on — /new-notice's retire checklist
/** @type {import('./notice-card.js').Notice} */
export const LEAVE_NOTICE = {
    id: 'leaveNotice', badge: '📝', tile: 'admin',
    doneKey: 'myb_notice_leave_2027_done', starts: new Date(2026, 11, 23), lastDay: '31 Jan 2027',
    words: [
        'If you have leave agreed for 2027 that isn’t in the app yet, please <strong>record it now</strong>. It then shows on the Calendar and comes off your balance.',
        CHECK_AGAIN,
    ],
    go: { label: 'Record annual leave&nbsp;&rarr;' },
    record: {
        id: 'leave-2027', section: 'Admin', date: '23 Dec 2026',
        title: 'Record your 2027 leave',
        body: 'Agreed leave for 2027 goes in 🏖️\u00a0Record Annual Leave on the Admin page (☰\u00a0then 📝\u00a0Admin). Moving to '
            + 'Balanced\u00a0V6, the new CEA link? Once your new shifts show on the Calendar, check each holiday again, because '
            + 'your rest days will have changed.',
    },
};

/**
 * Open the notice if it is this member's and nothing else has the screen.
 * @param {{ member: string|null|undefined, openLeaveCard: () => void }} deps
 * @returns {boolean} whether it opened
 */
export function showLeaveNotice({ member, openLeaveCard }) {
    if (!member || !noticeIsDue(LEAVE_NOTICE)) return false;
    if (location.hash.slice(1) in NESTED_DEEP_LINKS || passwordStepMayBeDue(member)) return false;
    const row = teamMembers.find(m => m.name === member && !m.hidden);
    if (!row || entitlementFor(row, 2027) === null) return false;
    return openNoticeIfClear(noticeCard(LEAVE_NOTICE, {
        row: () => ({ words: LEAVE_NOTICE.words.filter(w => w !== CHECK_AGAIN || isNormalCeaContract(member)) }),
        go: card => afterTheClose(card, openLeaveCard),
    }));
}
