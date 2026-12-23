// @ts-check
/**
 * paycalc-notice.js — THE PAY PAGE'S ONE NOTICE: check your Holiday Pay Premium estimate (hpp_2526, run 3; owner, 23 Dec 2026).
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
 *  · Run 3 is run 2 the same day, revised, so it has a flag of its own (owner: a revised notice is for everybody again).
 *  · Two cases, each led by its own tile, so a reader finds theirs without reading the other: go back and adjust, or start.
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

// @removeAfter 2027-06-21 the holiday pay premium notice (hpp_2526, run 3, posted 23 Dec 2026), 180 days on — /new-notice's retire checklist
/** A date, and an emoji and its card's name, never break (&nbsp;). @type {import('./notice-card.js').Notice} */
export const PREMIUM_NOTICE = {
    id: 'hppNotice', badge: '💷', tile: 'pay',
    doneKey: NOTICE_HPP_KEY, starts: new Date(2026, 11, 23), lastDay: '15 Jan 2027',   // owner decision: the premium's own payday
    words: [
        'On <strong>15&nbsp;January&nbsp;2027</strong> you’re paid the premium for <strong>2025/26</strong>. It makes up for annual leave being paid at your basic rate.',
        '<div class="tips-lb-item"><span class="tips-lb-icon tips-lb-icon--due" aria-hidden="true">🔍</span><span><strong>Already made a rough estimate?</strong> It may be a little high: it counts the premium you were paid last January. Type that <strong>Holiday Pay Premium</strong> in, from your <strong>16&nbsp;January&nbsp;2026</strong> payslip, and it’s taken out.</span></div>',
        '<div class="tips-lb-item"><span class="tips-lb-icon" aria-hidden="true">✏️</span><span><strong>Not made one yet?</strong> Start with the <strong>Taxable Pay</strong> in the Year to Date box on your <strong>13&nbsp;March&nbsp;2026</strong> payslip.</span></div>',
    ],
    go: { label: 'Open 🏖️&nbsp;Holiday Pay Premium&nbsp;&rarr;' },
    title: 'Check your Holiday&nbsp;Pay&nbsp;Premium estimate',
    record: {
        id: 'hpp_2526_2', section: 'Pay', date: '23 Dec 2026',
        title: 'Check your Holiday Pay Premium estimate',
        body: 'Your 15\u00a0January\u00a02027 payslip carries the 2025/26 Holiday Pay Premium. A rough estimate of it may be a '
            + 'little high until the premium on your 16\u00a0January\u00a02026 payslip is taken out: on the Pay page '
            + '(☰\u00a0then 💷\u00a0Pay), open 🏖️\u00a0Holiday Pay Premium and type it in. Not made one yet? Type the '
            + 'Year to Date Taxable Pay from your 13\u00a0March\u00a02026 payslip there first.',   // no name or date breaks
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
