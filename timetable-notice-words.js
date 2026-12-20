// @ts-check
/**
 * timetable-notice-words.js — what App Notices keeps of the Calendar's three notices about the new timetable (Sunday
 * 13 December 2026): the timetable notice (16 Nov – 12 Dec), the countdown that replaced it for its last days (8–12 Dec)
 * and the launch notice (13–15 Dec). Pure data: no DOM, no storage, no clock.
 *
 * THE NOTICES THEMSELVES ARE RETIRED (owner decision): their markup and wiring went, and with them the words that
 * changed by the day (the count, the launch title, the posted date). These RECORDS stay, because App Notices lists each
 * for 180 days from the day a device archived it and calendar-notices.js corrects them on every load
 * (`reviseArchivedNotice`). Each says what stays true after its day — never "today", "soon" or a number of days left —
 * and no two share a title, or App Notices lists two rows a reader cannot tell apart. Remove a record once 180 days
 * have passed since its notice last opened (15 December 2026 for the last of them: so from mid-June 2027).
 *
 * THE TRAINS PAGE THEY POINTED TO CLOSED on 20 Dec 2026, so each body now says where its replacement is: the four
 * websites under Trains in the menu (NAV_TRAIN_SITES, nav-destinations.js).
 */

/**
 * What App Notices keeps of the timetable notice. WORDS THAT STAY TRUE for the 180 days the record is
 * listed: never "starts on Sunday 13 December", which is false from that Sunday while the record has
 * months to run.
 */
export const TIMETABLE_SOON_RECORD = {
    id: 'timetable-soon-2026', section: 'Trains', date: '16 Nov 2026',
    title: 'The new timetable from Sunday 13 December',
    body: 'Chiltern’s new timetable runs from Sunday 13 December 2026. '
        + 'The Trains page has since closed: live times, delays and platforms are under Trains in the menu (☰).',
};

/**
 * What App Notices keeps of the countdown: listed for 180 days, so it never says how many days are left — and, as the
 * countdown comes once a DAY (owner decision), never which day a member first saw it. A device that
 * archived the first day's "Five days to the new timetable" has it revised on every load (`reviseArchivedNotice`).
 */
export const TIMETABLE_COUNTDOWN_RECORD = {
    id: 'timetable-countdown-2026', section: 'Trains', date: '8 Dec 2026',
    title: 'The countdown to the new timetable',
    body: 'A notice each day from 8 December until Chiltern’s new timetable, which runs from Sunday 13 December 2026. '
        + 'The Trains page has since closed: live times, delays and platforms are under Trains in the menu (☰).',
};

/**
 * What App Notices keeps of the launch notice (owner decision): words that stay true for its 180 days, so never
 * "today" or "now". Its title says the timetable STARTED (owner decision), so it differs from the timetable notice's
 * and App Notices never lists two rows with one name. A device that archived the old title has it corrected on every load
 * (calendar-notices.js → `reviseArchivedNotice`).
 */
export const TIMETABLE_LAUNCH_RECORD = {
    id: 'timetable-launch-2026', section: 'Trains', date: '13 Dec 2026',
    title: 'The new timetable started on Sunday 13 December',
    body: 'Chiltern’s new timetable started on Sunday 13 December 2026. '
        + 'The Trains page has since closed: live times, delays and platforms are under Trains in the menu (☰).',
};
