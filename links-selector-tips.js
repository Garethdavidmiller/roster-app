// @ts-check
/**
 * links-selector-tips.js — CARD_TIPS for links-selector.html's one `?` panel: what the page is and how to read it
 * (owner decision).
 *
 * Pure data, no DOM, in the shape `tips-lightbox.js` renders and `tips-content.test.mjs` pins. The SAME panel is the
 * first-visit orientation (links-selector-app.js opens it once, by itself), so a colleague meets these words before they
 * have to find a button — and the words have one home, not a notice's copy beside the panel's.
 *
 * ── RULES AN EDIT CAN BREAK ─────────────────────────────────────────────────────────────────────
 *
 * 1. **The order is the one a newcomer needs** (staff-copy.md: discover → understand → act → deep dive): what it is and
 *    is not, how to use it, what the grid shows, and where to go next. Never lead with a gesture.
 * 2. **No date, length or count is typed** — not even how many proposals there are: the start comes from `startDate()` and the line count from `ROTATING_LINES`, so a
 *    moved start date or a new proposal length cannot leave a stale sentence here.
 * 3. **The cover-week and Sunday lines are the day panel's own words**, and the New CEA Link page's — one constant each
 *    (shift-words.js → COVER_WEEK_WORDS, SUNDAY_OVERTIME_WORDS). The Christmas line is the day panel's rule, said for
 *    both days at once rather than for the one day the panel shows.
 * 4. **No link out of the panel.** A link out of a lightbox must go through `followLinkOutOf` (CLAUDE.md), which the
 *    shared panel does not offer; the New CEA Link page is named, and About carries its link.
 * 5. **The panel speaks of the new link** (newlink-config.js → `chosenProposal`; owner decision: "Winner only"): its
 *    name, as the page reads it, so the panel and the page never name different designs.
 */

import { ROTATING_LINES } from './link-designer-design.js';
import { startDate, preferenceAsk, WEEK_WHY } from './links-selector-core.js';
import { STARTS, linkStarted, startQualifier, chosenProposal } from './newlink-config.js';
import { formatISO, formatDayMonthYear, DAY_NAMES_FULL } from './date-format.js';
import { proposalDisplayName } from './link-designer-proposals.js';
import { COVER_WEEK_WORDS, SUNDAY_OVERTIME_WORDS } from './shift-words.js';

const START = startDate();
const ASK = preferenceAsk();   // '' after its last day
const START_WORDS = `${DAY_NAMES_FULL[START.getDay()]} ${formatDayMonthYear(START)}`;

/** Read once, as the page loads: the panel's words are built then. The note above the month follows the date itself. */
const STARTED = linkStarted(STARTS, formatISO(new Date()));

export const CARD_TIPS = Object.freeze({
    selector: {
        title: 'How to read the Links Selector',
        sections: [
            { heading: 'What it is', items: [
                { icon: '🗓️', html: `The <strong>new CEA link</strong>, ${proposalDisplayName(chosenProposal())}, drawn on dates the way the Calendar draws your roster, so you can see what your months will look like.` },
                { icon: '🔁', html: `A <strong>link</strong> is the set of weeks everyone works through in turn, numbered 1 to ${ROTATING_LINES}. A week here is a week on the New CEA Link page, and a line on the printed sheet.` },
                { icon: '🛡️', html: STARTED ? '<strong>The new link has started.</strong> Your own shifts are on the Calendar. Nothing you choose here is saved anywhere but this device.'
                    : '<strong>Not on your roster yet.</strong> Your own roster carries on as it is until the new link starts, and nothing you choose here is saved anywhere but this device.' },
            ] },
            { heading: 'How to use it', items: [
                { icon: '1️⃣', html: STARTED ? `Choose the <strong>week</strong> you started on, on ${START_WORDS}, or any other to see it.`
                    : `Choose the <strong>week</strong> you’d start on, from ${START_WORDS}${startQualifier()}. ${WEEK_WHY} Who starts on which week is decided later, so try a few.${ASK && ` ${ASK}`}` },
                { icon: '⬇️', html: `Each Sunday you move on to the next week, and after week ${ROTATING_LINES} comes week 1. Swipe, or use the ‹ › arrows beside the month, or tap the month’s name to choose one.` },
                { icon: '👆', html: 'Select a day to see its shift, its week and what it means. The 🚩 button goes back to the month the link starts.' },
                { icon: '🔗', html: 'The address keeps your choice, so you can send a colleague exactly what you see.' },
            ] },
            { heading: 'What the days show', items: [
                { icon: '⬜', html: 'Days before the link starts show your roster today, where you have one, quietly inside a dashed edge: you work it until then.' },
                { icon: '📋', html: `A <strong>cover week</strong> shows as Spare: ${COVER_WEEK_WORDS}` },
                { icon: '💼', html: SUNDAY_OVERTIME_WORDS },
                { icon: '🎄', html: 'On Christmas Day and Boxing Day, a day you’d be due at work is annual leave that does not come off the allowance.' },
                { icon: '🚫', html: 'No leave, absence or changed shift is shown: only the link itself.' },
            ] },
            { heading: 'The totals', items: [
                { icon: '🔢', html: 'Under each month, and each year, is what it adds up to: <strong>earlies, lates, rest days and full weekends off</strong>, then nights, spare days and Sunday shifts where there are any. In With mine they are rows at the bottom, one number for each column.' },
                { icon: '🛋️', html: 'A <strong>full weekend off</strong> is a Saturday and the Sunday after it, both rest days.' },
                { icon: '💼', html: 'Sunday shifts are counted on their own, because they are overtime, not among the earlies and lates.' },
                { icon: '📋', html: 'Every day of a cover week counts as a spare day, though only four of them become shifts, set nearer the time.' },
                { icon: '🔍', html: 'They count only the week you chose to start on, and only the days from the start of the link, so try a few weeks.' },
            ] },
            { heading: 'Other ways to see it', items: [
                { icon: '📆', html: '<strong>Year</strong>, among the views (at the foot of the screen on a phone), shows the whole year, a small month at a time, each day coloured by what it is. Select a month to see it day by day. <strong>Month</strong> goes back.' },
                { icon: '👤', html: `<strong>With mine</strong>, offered if you have a line on the roster, puts your roster today beside the new link: your current pattern on the same dates, without leave or changed shifts.${STARTED ? '' : ' Your roster carries on as it is until the new link starts.'}` },
                { icon: '🔁', html: 'The New CEA Link page explains it in words and figures: what gets better, what gets harder, and what it means for the way you work. The 🔁 button at the top opens it.' },
            ] },
        ],
    },
});
