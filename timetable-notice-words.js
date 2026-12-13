// @ts-check
/**
 * timetable-notice-words.js — what the Calendar's notices about the new timetable SAY, and how App Notices keeps them
 * (calendar-notices.js wires them). Pure: no DOM, no storage, no clock of its own — each function is handed the moment
 * it speaks for, so calendar-notices.test.mjs can hold every day of the countdown and the launch.
 *
 * Three notices, one change (Sunday 13 December 2026): the timetable notice (16 Nov – 12 Dec), the countdown that
 * replaced it for its last days — once a day from 9 December (owner, 9 Dec 2026) — and the launch notice (13–15 Dec).
 * Every record is listed in App Notices for 180 days, so its words stay true after the day it was posted: never "today",
 * "soon" or a number of days left.
 */

/**
 * What App Notices keeps of the timetable notice. WORDS THAT STAY TRUE for the 180 days the record is
 * listed (App Notices review, 24 Nov 2026): it said the timetable "starts on Sunday 13 December", which
 * is false from that Sunday while the record has months to run. The route never breaks (`\u00a0`).
 */
export const TIMETABLE_SOON_RECORD = {
    id: 'timetable-soon-2026', section: 'Trains', date: '16 Nov 2026',
    title: 'The new timetable from Sunday 13 December',
    body: 'Chiltern’s new timetable runs from Sunday 13 December 2026. The Trains page shows what changes at every '
        + 'station, and the last trains — open it from the menu: ☰\u00a0then 🚆\u00a0Trains.',
};

/**
 * The countdown notice's title on the day it opens: "5 days until the new timetable" … then "…starts tomorrow". Whole
 * days between local midnights, so the hour never changes the count. @param {number} now  the moment it opens (ms)
 * @param {Date} changeDay  local midnight on the day the new timetable runs
 * @returns {string}
 */
export function timetableCountdownWords(now, changeDay) {
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);
    const days = Math.round((changeDay.getTime() - today.getTime()) / 86_400_000);
    if (days <= 1) return 'The new timetable starts tomorrow';
    return `${days} days until the new timetable`;
}

/**
 * What App Notices keeps of the countdown: listed for 180 days, so it never says how many days are left — and, as the
 * countdown comes once a DAY from 9 December (owner, 9 Dec 2026), never which day a member first saw it. A device that
 * archived the first day's "Five days to the new timetable" has it revised on every load (`reviseArchivedNotice`).
 */
export const TIMETABLE_COUNTDOWN_RECORD = {
    id: 'timetable-countdown-2026', section: 'Trains', date: '8 Dec 2026',
    title: 'The countdown to the new timetable',
    body: 'A notice each day from 8 December until Chiltern’s new timetable, which runs from Sunday 13 December 2026. The '
        + 'Trains page shows what changes at every station, and the last trains — open it from the menu: ☰\u00a0then 🚆\u00a0Trains.',
};

/**
 * What App Notices keeps of the launch notice (owner, 9 Dec 2026): words that stay true for its 180 days, so never
 * "today" or "now".
 */
export const TIMETABLE_LAUNCH_RECORD = {
    id: 'timetable-launch-2026', section: 'Trains', date: '13 Dec 2026',
    title: 'The new timetable from Sunday 13 December',
    body: 'Chiltern’s new timetable runs from Sunday 13 December 2026. The Trains page shows the new times beside the old '
        + 'ones, so you can see what changed at every station — open it from the menu: ☰\u00a0then 🚆\u00a0Trains.',
};

/**
 * The launch notice's title on the day it opens: "…starts today" until the new timetable runs, "…is now running" from
 * then. It runs from the RAILWAY day's turn, 03:00 on Sunday 13 December (trains-change.js → `railwayToday`): before it
 * the night's trains are the old timetable's, and after it "starts today" read as not yet (owner, 13 Dec 2026: "Today
 * the new timetable is live"). @param {number} now  the moment it opens (ms)
 * @param {Date} changeDay  local midnight on the day the new timetable runs
 * @returns {string}
 */
export function timetableLaunchWords(now, changeDay) {
    const railwayDay = new Date(now);
    if (railwayDay.getHours() < 3) railwayDay.setDate(railwayDay.getDate() - 1);   // as railwayToday, which this module does not load
    railwayDay.setHours(0, 0, 0, 0);
    return railwayDay.getTime() < changeDay.getTime() ? 'The new timetable starts today' : 'The new timetable is now running';
}

/** "Posted 9 December 2026" for the day a notice opens — a daily notice is posted each day it comes. @param {number} now @returns {string} */
export function postedWords(now) {
    return `Posted ${new Date(now).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}`;
}

/** A local day as 'YYYY-MM-DD' — what a once-a-day notice stores when it is answered. @param {number} now @returns {string} */
export function localDayKey(now) {
    const d = new Date(now);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
