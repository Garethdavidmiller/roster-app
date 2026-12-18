// @ts-check
/**
 * links-selector-tips.js — CARD_TIPS for links-selector.html's one `?` panel: what the page is and how to read it
 * (owner, 28 Nov 2026: "There is nothing on Links Selector to say what it is and how to use it").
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
 * 3. **The cover-week and Sunday lines are the day panel's own words**, and the New CEA Link page's — held by
 *    links-selector-core.test.mjs, which reads this file too. The Christmas line is the day panel's rule, said for both
 *    days at once rather than for the one day the panel shows.
 * 4. **No link out of the panel.** A link out of a lightbox must go through `followLinkOutOf` (CLAUDE.md), which the
 *    shared panel does not offer; the New CEA Link page is named, and About carries its link.
 * 5. **Once one is chosen, the panel speaks of the new link** (newlink-config.js → `chosenProposal`; owner, 6 Dec 2026:
 *    "Winner only"): its name, no proposal to pick, no Compare — read once, as the page reads it, so the panel and
 *    the page never disagree about which state they are in.
 */

import { ROTATING_LINES } from './link-designer-design.js';
import { startDate } from './links-selector-core.js';
import { startQualifier } from './newlink-config.js';
import { formatDayMonthYear, DAY_NAMES_FULL } from './date-format.js';
import { chosenProposal } from './newlink-config.js';
import { proposalDisplayName } from './link-designer-proposals.js';

const START = startDate();
const START_WORDS = `${DAY_NAMES_FULL[START.getDay()]} ${formatDayMonthYear(START)}`;
const WINNER = chosenProposal();

/** The panel once one is chosen: the new link, by name; nothing to pick and nothing to compare it with (rule 5). */
const DECIDED_SECTIONS = WINNER ? [
    { heading: 'What it is', items: [
        { icon: '🗓️', html: `The <strong>new CEA link</strong>, ${proposalDisplayName(WINNER)}, drawn on dates the way the Calendar draws your roster, so you can see what your months will look like.` },
        { icon: '🔁', html: `A <strong>link</strong> is the set of weeks everyone works through in turn, numbered 1 to ${ROTATING_LINES}. A week here is a week on the New CEA Link page, and a line on the printed sheet.` },
        { icon: '🛡️', html: '<strong>Not on your roster yet.</strong> Your own roster carries on as it is until the new link starts, and nothing you choose here is saved anywhere but this device.' },
    ] },
    { heading: 'How to use it', items: [
        { icon: '1️⃣', html: `Choose the <strong>week</strong> you’d start on, from ${START_WORDS}${startQualifier()}. Who starts on which week is decided later, so try a few.` },
        { icon: '⬇️', html: `Each Sunday you move on to the next week, and after week ${ROTATING_LINES} comes week 1. Swipe, or use the ‹ › arrows beside the month, or tap the month’s name to choose one.` },
        { icon: '👆', html: 'Select a day to see its shift, its week and what it means. The 🚩 button goes back to the month the link starts.' },
        { icon: '🔗', html: 'The address keeps your choice, so you can send a colleague exactly what you see.' },
    ] },
    { heading: 'What the days show', items: [
        { icon: '⬜', html: 'Days before the link starts show your roster today, where you have one, quietly inside a dashed edge: you work it until then.' },
        { icon: '📋', html: 'A <strong>cover week</strong> shows as Spare: four shifts between Monday and Saturday, set nearer the time, to cover leave and absence.' },
        { icon: '💼', html: 'Sunday shifts are overtime.' },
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
        { icon: '👤', html: '<strong>With mine</strong> puts your roster today beside the new link: your current pattern on the same dates, without leave or changed shifts. Your roster carries on as it is until the new link starts.' },
        { icon: '🔁', html: 'The New CEA Link page sets it out in words and figures, beside the other proposals that were on the shortlist. The 🔁 button at the top opens it.' },
    ] },
] : null;

export const CARD_TIPS = Object.freeze({
    selector: {
        title: 'How to read the Links Selector',
        sections: DECIDED_SECTIONS ?? [
            { heading: 'What it is', items: [
                { icon: '🗓️', html: 'A <strong>proposal</strong> for the new CEA link, drawn on dates the way the Calendar draws your roster, so you can see what your months would look like.' },
                { icon: '🔁', html: `A <strong>link</strong> is the set of weeks everyone works through in turn, numbered 1 to ${ROTATING_LINES}. A week here is a week on the New CEA Link page, and a line on the printed proposal sheets.` },
                { icon: '🛡️', html: '<strong>A proposal, not your roster.</strong> Your own roster carries on as it is, and nothing you choose here is saved anywhere but this device.' },
            ] },
            { heading: 'How to use it', items: [
                { icon: '1️⃣', html: 'Choose a <strong>proposal</strong> at the top.' },
                { icon: '2️⃣', html: `Choose the <strong>week</strong> you’d start on, from ${START_WORDS}${startQualifier()}. Who starts on which week is decided later, so try a few.` },
                { icon: '⬇️', html: `Each Sunday you move on to the next week, and after week ${ROTATING_LINES} comes week 1. Swipe, or use the ‹ › arrows beside the month, or tap the month’s name to choose one.` },
                { icon: '👆', html: 'Select a day to see its shift, its week and what it means. The 🚩 button goes back to the month the link starts.' },
                { icon: '🔗', html: 'The address keeps your choice, so you can send a colleague exactly what you see.' },
            ] },
            { heading: 'What the days show', items: [
                { icon: '⬜', html: 'Days before the link starts show your roster today, where you have one, quietly inside a dashed edge: you work it until then.' },
                { icon: '📋', html: 'A <strong>cover week</strong> shows as Spare: four shifts between Monday and Saturday, set nearer the time, to cover leave and absence.' },
                { icon: '💼', html: 'Sunday shifts are overtime.' },
                { icon: '🎄', html: 'On Christmas Day and Boxing Day, a day you’d be due at work is annual leave that does not come off the allowance.' },
                { icon: '🚫', html: 'No leave, absence or changed shift is shown: a proposal has none.' },
            ] },
            { heading: 'The totals', items: [
                { icon: '🔢', html: 'Under each month, and each year, is what it adds up to: <strong>earlies, lates, rest days and full weekends off</strong>, then nights, spare days and Sunday shifts where there are any. In Compare and With mine they are rows at the bottom, one number for each column.' },
                { icon: '🛋️', html: 'A <strong>full weekend off</strong> is a Saturday and the Sunday after it, both rest days.' },
                { icon: '💼', html: 'Sunday shifts are counted on their own, because they are overtime, not among the earlies and lates.' },
                { icon: '📋', html: 'Every day of a cover week counts as a spare day, though only four of them become shifts, set nearer the time.' },
                { icon: '🔍', html: 'They count only the week you chose to start on, and only the days from the start of the link, so try a few weeks before you decide.' },
            ] },
            { heading: 'To compare them', items: [
                { icon: '📆', html: '<strong>Year</strong>, among the views (at the foot of the screen on a phone), shows the proposal’s whole year, a small month at a time, each day coloured by what it is. Select a month to see it day by day. <strong>Month</strong> goes back.' },
                { icon: '⚖️', html: '<strong>Compare</strong> sets every proposal side by side: a row for each day, a column for each proposal, all from the week you chose. <strong>Month</strong> goes back.' },
                { icon: '👤', html: '<strong>With mine</strong> puts your roster today beside the proposal you chose: your current pattern on the same dates, without leave or changed shifts. Your roster carries on as it is until the new link starts.' },
                { icon: '🔁', html: 'The New CEA Link page sets them out in words and figures. The 🔁 button at the top opens it on the proposal you are looking at.' },
            ] },
        ],
    },
});
