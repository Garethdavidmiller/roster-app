// @ts-check
/**
 * links-selector-tips.js — CARD_TIPS for links-selector.html's one `?` panel: what the page is and how to read it
 * (owner decision). Pure data, no DOM, in the shape `tips-lightbox.js` renders and `tips-content.test.mjs` pins. The
 * SAME panel is the first-visit orientation (links-selector-app.js), so the words have one home.
 *
 * ── RULES AN EDIT CAN BREAK ──
 * 1. **The order is the one a newcomer needs** (staff-copy.md: discover → understand → act → deep dive). Never lead
 *    with a gesture.
 * 2. **No date, length or count is typed**, not even how many proposals there are: the start comes from `startDate()`
 *    and the line count from `ROTATING_LINES`, so no sentence here can go stale.
 * 3. **The cover-week and Sunday lines are the day panel's own words**, and New CEA Link's: one constant each
 *    (shift-words.js → COVER_WEEK_WORDS, SUNDAY_OVERTIME_WORDS).
 * 4. **No link out of the panel**: the page's own 🔁 button is the way to New CEA Link, and the panel names it.
 * 5. **The panel speaks of the new link** by the name the page reads (newlink-config.js → `chosenProposal`; owner
 *    decision: "Winner only"), so the two never name different designs.
 * 6. **The words are built as the panel OPENS** (the getter below), never once as the page loads: an installed app stays
 *    open for days, and would go on asking for a preferred week after its last day, or saying "not on your roster yet"
 *    after the link has started.
 */

import { ROTATING_LINES, proposalDisplayName } from './newlink-proposals.js';
import { startDate, preferenceAsk, WEEK_WHY } from './links-selector-core.js';
import { STARTS, linkStarted, startQualifier, chosenProposal, weeksDecided } from './newlink-config.js';
import { formatISO, formatDayMonthYear, DAY_NAMES_FULL } from './date-format.js';
import { COVER_WEEK_WORDS, SUNDAY_OVERTIME_WORDS } from './shift-words.js';

const START = startDate();
const START_WORDS = `${DAY_NAMES_FULL[START.getDay()]} ${formatDayMonthYear(START)}`;

/** The panel's words on a day. @param {Date} now */
function selectorTips(now) {
    const started = linkStarted(STARTS, formatISO(now)), decided = weeksDecided();
    const ask = preferenceAsk(now);   // '' after its last day
    return {
        title: 'How to read the Links Selector',
        icon: '🗓️',
        sections: [
            { heading: 'What it is', items: [
                { icon: '🗓️', html: `The <strong>new CEA link</strong>, ${proposalDisplayName(chosenProposal())}, drawn on dates the way the Calendar draws your roster, so you can see what your months will look like.` },
                { icon: '🔁', html: `A <strong>link</strong> is the set of weeks everyone works through in turn, numbered 1 to ${ROTATING_LINES}. A week here is a week on the New CEA Link page, and a line on the printed sheet.` },
                { icon: '🛡️', html: started ? '<strong>The new link has started.</strong> Your own shifts are on the Calendar. Nothing you choose here is saved anywhere but this device.'
                    : `<strong>${decided ? 'Not started yet.' : 'Not on your roster yet.'}</strong> Your own roster carries on as it is until the new link starts, and nothing you choose here is saved anywhere but this device.` },
            ] },
            { heading: 'How to use it', items: [
                { icon: '1️⃣', html: started ? `Choose the <strong>week</strong> you started on, on ${START_WORDS}, or any other to see it.`
                    : decided ? `Choose the <strong>week</strong> you start on, on ${START_WORDS}, or any other to see it. ${WEEK_WHY}`
                    : `Choose the <strong>week</strong> you’d start on, from ${START_WORDS}${startQualifier()}. ${WEEK_WHY}<ul><li>Who starts on which week is decided later, so try a few.</li>${ask && `<li>${ask}</li>`}</ul>` },
                { icon: '⬇️', html: `Each Sunday you move on to the next week, and after week ${ROTATING_LINES} comes week 1. Swipe, or use the ‹ › arrows beside the month, or tap the month’s name to choose one.` },
                { icon: '👆', html: 'Select a day to see its shift, its week and what it means. The 🚩 button goes back to the month the link starts.' },
                { icon: '🔗', html: 'In a browser, the page’s address keeps your choice: a colleague you send it to opens the same week and month. <strong>With mine</strong> shows them their own roster.' },
            ] },
            { heading: 'What the days show', items: [
                { icon: '⬜', html: started ? 'Days before the link started show the roster you worked then, where you had one, quietly inside a dashed edge.'
                    : 'Days before the link starts show your roster today, where you have one, quietly inside a dashed edge: you work it until then.' },
                { icon: '📋', kind: 'spare', html: `A <strong>cover week</strong> shows as Spare: ${COVER_WEEK_WORDS}` },
                { icon: '💼', kind: 'rdw', html: SUNDAY_OVERTIME_WORDS },
                { icon: '🎄', kind: 'al', html: 'On Christmas Day and Boxing Day, a day you’d be due at work is annual leave that doesn’t come off the&nbsp;allowance.' },
                { icon: '🚫', html: 'No leave, absence or changed shift is shown: only the link itself.' },
            ] },
            { heading: 'The totals', items: [
                { icon: '🔢', html: 'Under each month, and each year, is what it adds up to: <strong>earlies, lates, rest days and full weekends off</strong>, then nights, spare days, Sunday shifts and Christmas leave where there are any.' },
                { icon: '👤', html: 'In <strong>With mine</strong> they are rows at the bottom, one number for each column.' },
                { icon: '🛋️', html: 'A <strong>full weekend off</strong> is a Saturday and the Sunday after it, both rest days.' },
                { icon: '💼', kind: 'rdw', html: 'Sunday shifts are counted on their own, because they are overtime, not among the earlies and lates.' },
                { icon: '📋', kind: 'spare', html: 'Every day of a cover week counts as a spare day, though only four of them become shifts, set nearer the time.' },
                { icon: '🔍', html: 'They count only the week you chose to start on, and only the days from the start of the link, so try a few weeks.' },
            ] },
            { heading: 'Other ways to see it', items: [
                { icon: '📆', html: '<strong>Year</strong>, among the views (at the foot of the screen on a phone), shows the whole year, a small month at a time, each day coloured by what it is. Select a month to see it day by day. <strong>Month</strong> goes back.' },
                { icon: '👤', html: `<strong>With mine</strong>, offered if you have a line on the roster, puts ${started ? 'the roster you had before beside the new link: that pattern' : 'your roster today beside the new link: your current pattern'} on the same dates, without leave or changed shifts.${started ? '' : ' Your roster carries on as it is until the new link starts.'}` },
                { icon: '🔁', html: 'The New CEA Link page explains it in words and figures: what gets better, what gets harder, and what it means for the way you work. The 🔁 button at the top opens it.' },
            ] },
        ],
    };
}

/** Rule 6. */
export const CARD_TIPS = Object.freeze({ get selector() { return selectorTips(new Date()); } });
