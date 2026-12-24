// @ts-check
/**
 * paycalc-notice.js — THE PAY PAGE'S ONE NOTICE: check your Holiday Pay Premium estimate (hpp_2526, run 4; owner, 24 Dec 2026).
 *
 * Owns: what it says, who it is for, and what its button does.
 * Does NOT own: the card (notice-card.js), its dates and answers (notice-engine.js), when the page lets a notice open
 *   (paycalc-app.js, last of all), nor the premium card it opens (`showPremiumCard`, paycalc-money-banner.js).
 *
 * WHY IT IS RE-POSTED: the January 2027 payslip carries the 2025/26 premium, and an estimate made before v30.64 read a little
 * high, because that year's Taxable Pay holds the premium paid in January 2026. The card now asks for it (paycalc-hpp-card.js),
 * so everybody who has made a rough estimate has a reason to go back once.
 *
 *  · It is for EVERY member with a 2025/26 payslip (owner decision), an estimate made or not — but one whose premium is
 *    already confirmed off the payslip has nothing left to adjust. Either way it stays shut WITHOUT flagging: the flag
 *    is the DEVICE's, so flagging it for one member would take it from the next one signed in here.
 *  · Run 4 is run 3 with the way to put it right: which payslip, which line, and the box by its own name (owner). A revised
 *    notice is for everybody again, so each run has a flag of its own.
 *  · Two cases, each led by its own question, so a reader finds theirs without reading the other: go back and adjust, or start.
 *  · Its button opens the premium card on THIS payslip, so it waits, unflagged, for one whose card leads with 2025/26: a
 *    2027/28 payslip leads with 2026/27, and neither box it names is there.
 * paycalc-notice-order.test.mjs and paycalc-hpp.test.mjs hold its dates to the payslip grid.
 */
import { openNoticeIfClear } from './overlay.js';
import { noticeCard, noticeIsDue, afterTheClose } from './notice-engine.js';
import { NOTICE_HPP_KEY, hppActualKey } from './paycalc-migrations.js';
import { premiumStillToEstimate } from './paycalc-hpp-reads.js';
import { hppLeadYear } from './paycalc-hpp.js';
import { viewedPeriod } from './paycalc-periods.js';
import { TAX_YEARS } from './paycalc-calc.js';
import { lsGet } from './ls.js';

/** The year whose premium it is about. */
const TAX_YEAR = '2025/26';

// @removeAfter 2027-06-22 the holiday pay premium notice (hpp_2526, run 4, posted 24 Dec 2026), 180 days on — /new-notice's retire checklist
/** A date, and an emoji and its card's name, never break (&nbsp;). @type {import('./notice-card.js').Notice} */
export const PREMIUM_NOTICE = {
    id: 'hppNotice', badge: '💷', tile: 'pay',
    doneKey: NOTICE_HPP_KEY, starts: new Date(2026, 11, 24), lastDay: '15 Jan 2027',   // owner decision: the premium's own payday
    words: [
        'Your Holiday Pay Premium for 2025/26 is paid on <strong>15&nbsp;January&nbsp;2027</strong>. If you’ve made a rough estimate, it may be a little high: last January’s premium is still in it.',
        '<div class="payslip-peek" role="img" aria-label="Your 16 January 2026 payslip, with its Holiday Pay Premium line marked"><p class="payslip-peek-head"><span>Your payslip</span><span>16&nbsp;January&nbsp;2026</span></p>'
        + '<p class="payslip-peek-blank"></p><p class="payslip-peek-line"><span>Holiday Pay Premium</span><span>£&thinsp;?</span></p><p class="payslip-peek-blank"></p></div>',
        'Find this line and type its amount in. The calculator takes it out for you.',
        '<span class="notice-aside">No estimate yet? The same button starts one.</span>',
    ],
    go: { label: 'Put my estimate right&nbsp;&rarr;' },
    title: 'Get your premium estimate right',
    record: {
        id: 'hpp_2526_2', section: 'Pay', date: '24 Dec 2026',   // the same id on a new day replaces the earlier record (notice-archive.js)
        title: 'Get your premium estimate right',
        body: 'Your 15\u00a0January\u00a02027 payslip carries the 2025/26 Holiday Pay Premium. A rough estimate of it may be a '
            + 'little high until last January’s is taken out. On the Pay page (☰\u00a0then 💷\u00a0Pay), open 🏖️\u00a0Holiday Pay '
            + 'Premium and fill in the box called Holiday Pay Premium on your 16\u00a0January\u00a02026 payslip, with the figure from that '
            + 'payslip. Not made one yet? Choose Rough estimate there, and type the Year to Date Taxable Pay from your '
            + '13\u00a0March\u00a02026 payslip first.',   // no name or date breaks
    },
};

/**
 * Open the notice if it is this member's, and nothing else has the screen.
 * @param {{ held: boolean, openPremiumCard: () => void }} deps  `held`: this load is for something else (paycalc-lightboxes.js)
 * @returns {boolean} whether it opened
 */
export function showPremiumNotice({ held, openPremiumCard }) {
    if (!noticeIsDue(PREMIUM_NOTICE) || held) return false;
    const ty = TAX_YEARS.find(t => t.label === TAX_YEAR);
    if (!ty || premiumStillToEstimate(ty) === 'none' || lsGet(hppActualKey(ty)) || hppLeadYear(viewedPeriod())?.label !== TAX_YEAR) return false;
    return openNoticeIfClear(noticeCard(PREMIUM_NOTICE, { go: card => afterTheClose(card, openPremiumCard) }));
}
