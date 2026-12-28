// @ts-check
/**
 * notice-flags.js — every one-time notice and first-visit panel the browser suites mark DONE, in ONE list.
 *
 * A notice opens ~1.5s after load and its dialog intercepts pointer events, so a spec that clicks after that is
 * racing it unless the notice is marked done first. Every seeder in helpers.js, the visual harness and the
 * Calendar access spec's own seed read these lists, never a copy: when they were five hand-kept copies, a notice
 * re-posted on a new key broke the specs still setting the old one, and a seeder that missed a key let the notice
 * open over its journeys. A spec ABOUT a notice re-enables it with `clearNoticeFlags` (helpers.js), which runs
 * later and so wins.
 *
 * notice-words.test.mjs holds it to the notices themselves: a missing one fails, and so does one whose notice has gone, or a
 * seeder that does not read this list.
 */
import { SELECTOR_WELCOME_SEEN } from '../storage-keys.js';

/** The Calendar's notices — each is a `doneKey` in calendar-notice-list.js. */
export const CALENDAR_NOTICE_FLAGS = Object.freeze([
    'myb_notice_install_app_2026_done',
    'myb_notice_newlink_week_2026_done',      // the New link preferred-week notice, 20–28 Dec 2026 (re-posts the 8 Dec result)
    'myb_notice_team_view_2026_done',         // the Team View notice, from 27 Nov 2026 for 90 days
    'myb_notice_links_selector_2026_done',    // the Links Selector notice, 28 Nov – 11 Dec 2026
    // The twelve history notices, 2 Dec 2026 – 3 Jan 2027; then again, one every two weeks from 1 Feb to 18 Jul 2027 (`again`).
    'myb_notice_balcombe_street_2026_done', 'myb_notice_great_central_2026_done', 'myb_notice_beatles_2026_done',
    'myb_notice_watkins_tower_2026_done', 'myb_notice_marylebone_closure_2026_done', 'myb_notice_marylebone_revamp_2026_done',
    'myb_notice_marylebone_platforms_2026_done', 'myb_notice_west_hampstead_2026_done', 'myb_notice_baker_street_bank_2026_done',
    'myb_notice_adrian_shooter_2026_done', 'myb_notice_project_evergreen_2026_done', 'myb_notice_christmas_carol_2026_done',
    'myb_notice_balcombe_street_2027_done', 'myb_notice_great_central_2027_done', 'myb_notice_beatles_2027_done',
    'myb_notice_watkins_tower_2027_done', 'myb_notice_marylebone_closure_2027_done', 'myb_notice_marylebone_revamp_2027_done',
    'myb_notice_marylebone_platforms_2027_done', 'myb_notice_west_hampstead_2027_done', 'myb_notice_baker_street_bank_2027_done',
    'myb_notice_adrian_shooter_2027_done', 'myb_notice_project_evergreen_2027_done', 'myb_notice_christmas_carol_2027_done',
    'myb_notice_christmas_2026_2_done',         // a thought for Christmas, 22–27 Dec 2026, first in the queue
    'myb_notice_new_year_2027_done',          // a thought for the New Year, 05:00 31 Dec 2026 – 3 Jan 2027, second
    'myb_notice_valentines_2027_done',        // a thought for Valentine's Day, 14 Feb 2027 alone, third
    'myb_notice_premium_2526_3_done',           // check your premium estimate, 25 Dec 2026 – 15 Jan 2027 (the Pay page's, in short)
    'myb_notice_train_sites_2026_done',       // Trains, now in the menu, 20 Dec 2026 – 31 Jan 2027, fourth
]);

/** The other pages' notices and the panels that open by themselves on a first visit. */
export const PAGE_NOTICE_FLAGS = Object.freeze([
    'myb_pc_hpp_notice_2526_5_shown',           // the Pay page's premium notice, 25 Dec 2026 – 15 Jan 2027 (run 5)
    'myb_notice_leave_2027_done',             // Admin's 2027 leave notice, 23 Dec 2026 – 31 Jan 2027 (admin-notice.js)
    SELECTOR_WELCOME_SEEN,                    // the Links Selector's ? panel (links-selector.spec.js clears it for a first visit)
]);

/** Everything a seeded session marks done. */
export const NOTICE_FLAGS = Object.freeze([...CALENDAR_NOTICE_FLAGS, ...PAGE_NOTICE_FLAGS]);
