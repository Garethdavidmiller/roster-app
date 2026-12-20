// @ts-check
/**
 * trains-tips.js — CARD_TIPS for trains.html's `?` panels.
 *
 * Data, no DOM, in the shape `tips-lightbox.js` renders and `tips-content.test.mjs` pins.
 *
 * ── THE CAVEATS LIVE HERE ───────────────────────────────────────────────────────────────────────
 * Every page keeps the depth of its limits behind its cards' `?`, and so does this one: none stands beneath
 * the tabs (owner, 2 Nov 2026; trains-change.js → JOURNEY_PLANNER_URL). The journey planner's link is the
 * overview panel's, still one tap from the page. Live running is named ONE way in every panel: Next out's
 * <strong>Live departures on Realtime Trains</strong> (trains.html → #trNextLive; owner, 15 Dec 2026) — the panels once
 * sent staff to "the live departure boards" in the About panel instead. (The About panel keeps its own live links; the
 * panels no longer point to them.)
 *
 * ── EVERY LINE HOLDS ON BOTH SIDES OF THE CHANGE ────────────────────────────────────────────────
 * These panels are built once, at import, with no phase, so a sentence true only before the change ("December
 * times can still change", "today's leaf-fall timetable") would be said for the four months after. Name the
 * columns and dates rather than "today", and quote a chip in both of its tenses.
 *
 * ── WHAT TURNS, AND WHEN ────────────────────────────────────────────────────────────────────────
 * Two things cannot hold on both sides, so `tipsOn` gives the panels as they read on a railway day, and
 * trains-app.js asks it as each panel opens — a page left open across 03:00 opens it in that day's words. The
 * changes panel's title is the name of a view that turns at the change. And an item dated `until` describes
 * weeks that end on that day (Chiltern's further changes, the leaf-fall timetable), so it goes from the next
 * railway day, as the page's own notes for those weeks do.
 *
 * ── NOTHING HERE IS TYPED TWICE ─────────────────────────────────────────────────────────────────
 * Every date, window and threshold is read from where the page's own code reads it — the change date, the
 * books' validity, the daytime hours, the 20-minute "same train" rule, the lookup's 15 minutes — so changing
 * one cannot leave these panels saying the old with every test green. What can go stale is the prose; when
 * the timetable data or the page's rules change, read it.
 */

import { CHANGE_DATE, FURTHER_CHANGES_UNTIL, DEC_VALID_UNTIL, LEAF_FALL } from './trains-data.js';
import { MAX_SHIFT_MIN, NEAR_WINDOW_MIN, dateWords, daysUntil, JOURNEY_PLANNER_URL } from './trains-change.js';
import { DAYTIME, renderFurtherChanges, changesTitle } from './trains-render.js';
import { NEXT_COUNT } from './trains-next.js';

/** How many trains Next out lists, in words. */
const NEXT_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][NEXT_COUNT] ?? String(NEXT_COUNT);

/** @typedef {{ icon: string, html: string, until?: string }} TipItem  until — the last railway day it holds, 'YYYY-MM-DD' */
/** @typedef {{ heading?: string, items: TipItem[] }} TipSection */
/** @typedef {{ title: string, sections: TipSection[] }} TipPanel */

// The strings below name only what is imported here — tips-content.test.mjs evaluates them with the
// real values, so a constant used without being imported fails there rather than reading "undefined".

/** @type {Record<string, TipPanel>} */
export const CARD_TIPS = {
    'next': {
        title: 'Next out of Marylebone',
        sections: [
            {
                items: [
                    { icon: '🕒', html: `The next ${NEXT_WORDS} trains to leave <strong>Marylebone</strong>, from the timetable running today, with how long until each one goes. The list moves on by itself as the clock turns.` },
                    { icon: '🚆', html: 'Each train shows where it ends, its line, and its first stops. Choose a train to see every stop with its time.' },
                    { icon: '🌙', html: 'Just after midnight, a train still belongs to the evening before, as on the departure boards. When the day’s trains run out, the list carries on with the next morning’s, each marked with its day.' },
                    { icon: '⚠️', html: '<strong>These are timetabled times, not live running.</strong> For a delay, a platform or a cancellation, use <strong>Live departures on Realtime Trains</strong> at the foot of the card. It opens Realtime Trains’ page for Marylebone.' },
                    { icon: '🎄', html: `${renderFurtherChanges(CHANGE_DATE, FURTHER_CHANGES_UNTIL)} For those dates, check Realtime Trains or the journey planner.`, until: FURTHER_CHANGES_UNTIL },
                ],
            },
        ],
    },

    'overview': {
        title: 'New timetable',
        sections: [
            {
                items: [
                    { icon: '📅', html: `The page’s first column is Chiltern’s timetable <strong>until ${dateWords(CHANGE_DATE, -1, { weekday: true })}</strong>; the second is the new one, <strong>from ${dateWords(CHANGE_DATE, 0, { weekday: true })}</strong>.` },
                    { icon: '🚆', html: 'The totals count every passenger train <strong>leaving Marylebone</strong> on that kind of day. Two trains coupled together count once, because they leave as one.' },
                    { icon: '🗓️', html: 'In the first column, a few weekday trains run only on <strong>Mondays and Fridays</strong>, or only <strong>Tuesday to Thursday</strong>. Where that changes a figure, the totals give each its own row and a station’s card names the days; the trains themselves are listed with their days.' },
                    { icon: '⚠️', html: `These are Chiltern’s published timetables, not live running: on the day, a train can still be late, altered or cancelled. Before you tell a customer, check <a href="${JOURNEY_PLANNER_URL}" target="_blank" rel="noopener noreferrer">the journey planner</a>, or <strong>Live departures on Realtime Trains</strong> at the foot of Next out, at the top of this page.` },
                    { icon: '🎄', html: `${renderFurtherChanges(CHANGE_DATE, FURTHER_CHANGES_UNTIL)} Amersham-line times may change in those weeks too. For those dates, check the journey planner.`, until: FURTHER_CHANGES_UNTIL },
                ],
            },
            {
                heading: 'Where these times come from',
                items: [
                    { icon: '📄', html: `First column: Chiltern’s public timetables, valid until ${dateWords(CHANGE_DATE, -1, { weekday: true })}.` },
                    { icon: '📄', html: `From ${dateWords(CHANGE_DATE)}: Chiltern’s new public timetables, valid until ${dateWords(DEC_VALID_UNTIL, 0, { weekday: true })} ${DEC_VALID_UNTIL.slice(0, 4)}.` },
                    { icon: '🍂', html: `The first column’s Amersham-line times are Chiltern’s <strong>leaf-fall</strong> ones — its autumn timetable: fallen leaves make the rails slippery, so trains are given more time. Until ${dateWords(LEAF_FALL.until)}, trains to London via Amersham leave up to ${LEAF_FALL.minutes} min earlier than usual. The new timetable does not include that, so a small difference coming back via Amersham may be leaf fall, not a real change.`, until: LEAF_FALL.until },
                ],
            },
        ],
    },

    'last': {
        title: 'Last trains',
        sections: [
            {
                items: [
                    { icon: '🕛', html: 'The <strong>last train from Marylebone</strong> that calls at each station, on the kind of day chosen above — the time it leaves Marylebone, not the time it gets there.' },
                    { icon: '🗓️', html: 'On weekdays the last trains are the same every day, Monday to Friday.' },
                    { icon: '⚠️', html: 'Published times, not live running. For tonight’s actual last train, check <strong>Live departures on Realtime Trains</strong> at the foot of Next out, at the top of this page.' },
                ],
            },
        ],
    },

    'changes': {
        title: 'What’s changing',
        sections: [
            {
                items: [
                    { icon: '📋', html: 'The biggest changes to trains <strong>leaving Marylebone</strong> on the day chosen above, one line per station, biggest first.' },
                    { icon: '👆', html: 'Choose a change to open that station and see everything about it — including every train a few minutes earlier or later, which this list leaves out.' },
                    { icon: '🟢', html: 'The chip on each line names the change: <strong>+6 a day</strong> is six more trains a day, <strong>−2 a day</strong> two fewer. <strong>New route</strong> is a station with direct trains in the new timetable and none before it, and <strong>No direct trains</strong> the other way round. <strong>New times</strong> is the same trains at different times. <strong>More trains</strong> or <strong>Fewer trains</strong> is the same number a day, but more or fewer an hour in the daytime.' },
                    { icon: '☀️', html: `<strong>Daytime</strong> means ${DAYTIME}. It is not a fare: off-peak tickets have their own times.` },
                ],
            },
            {
                heading: 'One line per story',
                items: [
                    { icon: '🔗', html: 'When the same trains are added, or taken away, at several stations, that is one line, named by where the trains go. For trains added, <strong>they also stop at</strong> lists the other stations they call at, and <strong>5 of them also stop at</strong> means only five of those trains call there. For trains taken away, the line names each station instead: <strong>… loses them too</strong>, or <strong>… loses 5 of them too</strong>.' },
                ],
            },
        ],
    },

    'stations': {
        title: 'Stations',
        sections: [
            {
                items: [
                    { icon: '⌨️', html: 'Start typing a station, or choose one of the busiest. Short forms work too: <strong>Moor St</strong>, <strong>Gerrards X</strong>, <strong>Oxford Pkwy</strong>, <strong>Bham</strong>, <strong>Gt Missenden</strong>, or the station’s three-letter code from tickets and departure boards, such as <strong>HWY</strong> for High Wycombe. Press Enter to open the first match. The card answers in one sentence first, then the figures, the old timetable beside the new.' },
                    { icon: '🔢', html: `<strong>Daytime</strong> means ${DAYTIME}. <strong>2 (1 in some hours)</strong> trains an hour means most daytime hours have two trains, and some have only one; <strong>1 to 3</strong> means no one number is true of most hours. <strong>Varies</strong> means daytime trains run, but not at the same minutes every hour.` },
                    { icon: '🕐', html: '<strong>Going there</strong>, every time is when the train leaves <strong>Marylebone</strong>. <strong>Coming back</strong>, it is when the train leaves the station on the card, with the time it gets into Marylebone underneath.' },
                    { icon: '🔁', html: `<strong>Train by train</strong> lists the trains that change, and a button beneath them shows the ones that stay the same; where nothing changes, it lists every train. A train counts as the same train when it leaves within ${MAX_SHIFT_MIN} min of its old time. Beyond that the old one shows as <strong>Will stop running</strong> — from ${dateWords(CHANGE_DATE)}, <strong>No longer runs</strong> — and the new one as <strong>New train</strong>.` },
                    { icon: '🚏', html: `<strong>Will no longer stop here</strong> is a train in both timetables that passes this station in the new one; <strong>Will stop here</strong> is one in both that calls here only in the new one. From ${dateWords(CHANGE_DATE)} they read <strong>No longer stops here</strong> and <strong>Now stops here</strong>. A train that no longer comes this far in the new timetable says where it ends instead — or, coming back, where it starts.` },
                ],
            },
            {
                heading: 'Good to know',
                items: [
                    { icon: '➡️', html: 'Some trains run on past where most of their line stops: <strong>Aylesbury Vale Parkway</strong> trains are Aylesbury trains via Amersham run on, and <strong>Birmingham Snow Hill</strong> and <strong>Stourbridge Junction</strong> trains are Moor Street trains run on.' },
                    { icon: '🗓️', html: 'In the first column, a few weekday trains run at different times on <strong>Mondays and Fridays</strong>. Those are marked under the time. Where they change one of the card’s figures, the card names the days its answer is for, with the other days’ figure in small print: <strong>Mon and Fri: 46</strong>.' },
                ],
            },
        ],
    },

    'pattern': {
        title: 'Where they stop',
        sections: [
            {
                items: [
                    { icon: '🔂', html: `From ${DAYTIME}, most hours repeat the same trains. Each column is one of them: <strong>:06</strong> at the top means it leaves Marylebone at 10:06, 11:06, 12:06 and so on.` },
                    { icon: '⚫', html: 'A dot means that train stops at that station every hour; a <strong>half dot</strong> means only in some hours. <strong>4 of 6 hours</strong> under a time means it does not run every hour.' },
                    { icon: '👆', html: 'Choose a time at the top to show only the stations that train stops at. Choose it again, or <strong>Show every station</strong>, for the whole picture. The rows are in two groups, the main line and the Aylesbury line via Amersham, as Chiltern’s two timetable books divide them.' },
                    { icon: '🔀', html: `<strong>Now</strong> and <strong>From ${dateWords(CHANGE_DATE, 0, { short: true })}</strong>, above the grid, switch it between the two timetables. From ${dateWords(CHANGE_DATE)}, <strong>Now</strong> reads <strong>Until ${dateWords(CHANGE_DATE, -1, { short: true })}</strong>.` },
                    { icon: '🧠', html: 'This grid is the one thing worth learning by heart: know it and you can answer most daytime questions without looking anything up.' },
                ],
            },
            {
                heading: `From ${dateWords(CHANGE_DATE)}`,
                items: [
                    { icon: '🟢', html: 'A ring with a plus is a stop a train gains; a ring struck through is one it loses.' },
                ],
            },
        ],
    },

    'lookup': {
        title: 'Find a train',
        sections: [
            {
                items: [
                    { icon: '⌨️', html: 'Type where the customer is going, and a time if they give one: <strong>Aylesbury, after 17:15</strong>, <strong>aylesbury 5.15pm</strong> or just <strong>High Wycombe</strong>. Short forms work, as on Stations: <strong>Gerrards X</strong>, <strong>Moor St</strong>, or the station’s three-letter code from tickets and departure boards, such as <strong>HWY</strong> for High Wycombe. With no time, it is the next train from now. A time with no am or pm from 1 to 7 o’clock, such as <strong>5.15</strong> or <strong>half five</strong>, is the next one to come: asked at 14:00, <strong>5.15</strong> is 17:15; asked at 20:00, it is 05:15 tomorrow. The answer says which it took. <strong>Last train to Aylesbury</strong> gives the day’s last.' },
                    { icon: '🚆', html: 'The answer is the first train from Marylebone that stops there, at or after that time, then the next two: when each leaves, where it ends and when it gets there. <strong>Where it stops</strong> under a train lists every stop with its time.' },
                    { icon: '⏱️', html: 'For a customer who must <strong>be there by</strong> a time, type <strong>Aylesbury, arriving by 17:15</strong> (or <strong>Aylesbury by 17:15</strong>, or <strong>get to Aylesbury at 17:15</strong>): the answer is the last train still to leave that gets there in time, then the ones before it. If none still to leave can, it says so and gives the next train, with when it gets there. A time that has already passed today is answered for tomorrow, and the answer says so.' },
                    { icon: '🚪', html: 'For a customer who must <strong>leave by</strong> a time, type <strong>Aylesbury, leaving by 17:15</strong> (or <strong>departing before 17:15</strong>): the answer is the last train still to leave by then, then the ones before it.' },
                    { icon: '❓', html: '<strong>Aylesbury before 17:15</strong> could mean leaving by 17:15 or arriving by 17:15, and so can <strong>until</strong> and <strong>till</strong>. The answer is for arriving by, with <strong>Leave by 17:15</strong> and <strong>Arrive by 17:15</strong> to press for the one the customer means.' },
                    { icon: '↩️', html: 'For a train <strong>coming back to Marylebone</strong>, start with <strong>from</strong>: <strong>from Aylesbury, after 17:15</strong>. The time is when it leaves that station, and the answer says when it gets to London Marylebone. To be in London by a time, type <strong>Aylesbury, arriving Marylebone by 09:00</strong> or <strong>get to London at 9am from Aylesbury</strong>.' },
                    { icon: '💬', html: 'A time with no word before it, such as <strong>Aylesbury 17:15</strong> or <strong>at 17:15</strong>, is taken as the time the train leaves Marylebone, and the answer says so first, so you can see if that is not what the customer meant.' },
                    { icon: '🔀', html: 'Aylesbury is reached two ways, so its trains say <strong>via Amersham</strong> or <strong>via High Wycombe</strong>. The two take different times: when a later train gets there first, it says <strong>before the</strong> earlier one.' },
                    { icon: '🗓️', html: `It answers for today, or the day typed — <strong>Aylesbury tomorrow after 9am</strong>, <strong>on Saturday</strong> — or, with another day chosen in the <strong>Day</strong> row below the box (<strong>Weekdays</strong>, <strong>Saturdays</strong> or <strong>Sundays</strong>), the next one of those, and from the timetable that runs on that date: the line above the answer names it, such as <strong>Timetable from ${dateWords(CHANGE_DATE, 0, { weekday: true })}</strong>. <strong>Scheduled</strong> means the published time, not live running. You can type a date too, up to ${dateWords(DEC_VALID_UNTIL, 0, { weekday: true })}, when the timetables on this page end, such as <strong>Oxford 26 December 10am</strong>, <strong>26/12</strong>, <strong>Boxing Day</strong>. For a date after that, check the journey planner. No Chiltern trains run on Christmas Day, and on Boxing Day and bank holidays the answer is an ordinary day’s trains, so it says to check the journey planner.` },
                    { icon: '🎄', html: `${renderFurtherChanges(CHANGE_DATE, FURTHER_CHANGES_UNTIL)} For those dates, check the journey planner.`, until: FURTHER_CHANGES_UNTIL },
                    { icon: '🌙', html: `After the last train of the day, it says so and gives the first train the next day — unless that day is after ${dateWords(DEC_VALID_UNTIL, 0, { weekday: true })}, when the timetables on this page end: then it says so and points to <a href="${JOURNEY_PLANNER_URL}" target="_blank" rel="noopener noreferrer">the journey planner</a>.` },
                    { icon: '🕰️', html: 'Every time on this page is London time, even on a phone set to another country’s clock.' },
                ],
            },
            {
                heading: 'A time on its own',
                items: [
                    { icon: '⌨️', html: 'Type a time the way you would say it: <strong>17:15</strong>, <strong>1715</strong>, <strong>5.15pm</strong> or <strong>515pm</strong> all work. Without am or pm, <strong>515</strong> means 05:15.' },
                    { icon: '💬', html: `If a train leaves at exactly that time on the day chosen, the answer says what happens to it from ${dateWords(CHANGE_DATE)} — and, once the new timetable has started, what it used to be. If no train leaves then but one does in the other timetable, it says what that train is.` },
                    { icon: '↔️', html: `Underneath, every train leaving Marylebone within ${NEAR_WINDOW_MIN} min either side, in both timetables, for the day chosen. Where the two lists differ, a <strong>highlighted</strong> train is in only one of them: a new train, one that stops running, or one whose time or destination is different.` },
                    { icon: '🖥️', html: 'On a wide screen, the busiest stations under the box open that station’s card.' },
                ],
            },
        ],
    },
};

/**
 * The panels as they read on `today`, the RAILWAY day (trains-change.js → `railwayToday`): the changes
 * panel titled as its view is, and every item dated `until` gone once that day has passed — the
 * header's "What turns, and when". Pure: the clock is the caller's.
 * @param {Date} today
 * @returns {Record<string, TipPanel>}
 */
export function tipsOn(today) {
    const holds = (/** @type {TipItem} */ item) => !item.until || daysUntil(today, item.until) >= 0;
    /** @type {Record<string, TipPanel>} */
    const out = {};
    for (const [key, panel] of Object.entries(CARD_TIPS)) {
        const sections = panel.sections.map(s => ({ ...s, items: s.items.filter(holds) })).filter(s => s.items.length);
        out[key] = { ...panel, sections };
    }
    out.changes = { ...out.changes, title: changesTitle(daysUntil(today, CHANGE_DATE) <= 0) };
    return out;
}
