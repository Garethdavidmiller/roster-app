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
 * calendar-notices.test.mjs reads the Calendar's DONE keys from calendar-notices.js and fails when one is missing
 * here, or when a seeder spells a key instead of reading the list.
 */
import { SELECTOR_WELCOME_SEEN } from '../storage-keys.js';

/** The Calendar's notices — each is a notice's own DONE key in calendar-notices.js. */
export const CALENDAR_NOTICE_FLAGS = Object.freeze([
    'myb_notice_timetable_2026_done',
    'myb_notice_ytd_figures_2026_done',
    'myb_notice_install_app_2026_done',
    'myb_notice_timetable_soon_2026_done',    // 16 Nov – 12 Dec 2026
    'myb_notice_timetable_countdown_daily_2026_done', // the countdown to the new timetable, once a day 8–12 Dec 2026, first; it answers the one above too
    'myb_notice_timetable_launch_2026_done',  // the new timetable has started, 13–15 Dec 2026, first
    'myb_notice_newlink_vote_2026_done',      // the New link "starts soon" notice, 26 Nov – 4 Dec 2026 (retired)
    'myb_notice_newlink_vote_open_2026_done', // the New link "vote now" notice, 4 Dec – 18:00 on 7 Dec 2026 (retired 7 Dec 2026)
    'myb_notice_newlink_result_2026_done',    // the New link result notice, 7 Dec 2026 for two weeks
    'myb_notice_mirror_closing_2026_done',    // the GitHub Pages copy closes in January, mirror only, 9 Dec 2026 (replaced 16 Dec 2026 by the one below)
    'myb_notice_mirror_closes_17dec_2026_done', // the GitHub Pages copy closes at the end of 17 Dec 2026, mirror only, EVERY load 16–17 Dec, first; no answer sets it
    'myb_notice_team_view_2026_done',         // the Team View notice, from 27 Nov 2026 for 90 days
    'myb_notice_links_selector_2026_done',    // the Links Selector notice, 28 Nov – 11 Dec 2026
    'myb_notice_balcombe_street_2026_done',   // the Balcombe Street history notice, 2 Dec 2026 – 31 Jan 2027
    'myb_notice_great_central_2026_done',     // the Great Central history notice, 4 Dec 2026 – 31 Jan 2027
    'myb_notice_beatles_2026_done',           // the Beatles history notice, 6 Dec 2026 – 31 Jan 2027
    'myb_notice_watkins_tower_2026_done',     // the Watkin's Tower history notice, 8 Dec 2026 – 31 Jan 2027
    'myb_notice_marylebone_closure_2026_done', // the closure-and-reprieve history notice, 10 Dec 2026 – 31 Jan 2027
    'myb_notice_marylebone_revamp_2026_done',  // the rebuilding history notice, 12 Dec 2026 – 31 Jan 2027
    'myb_notice_marylebone_platforms_2026_done', // the eight-platforms history notice, 14 Dec 2026 – 31 Jan 2027
    'myb_notice_west_hampstead_2026_done',    // the West Hampstead history notice, 16 Dec 2026 – 31 Jan 2027
    'myb_notice_baker_street_bank_2026_done', // the Baker Street bank job history notice, 18 Dec 2026 – 31 Jan 2027
    'myb_notice_adrian_shooter_2026_done',    // the Adrian Shooter history notice, 20 Dec 2026 – 31 Jan 2027
    'myb_notice_project_evergreen_2026_done', // the Project Evergreen history notice, 22 Dec 2026 – 31 Jan 2027
    'myb_notice_christmas_carol_2026_done',   // the Christmas Carol history notice, 24 Dec 2026 – 31 Jan 2027
    'myb_notice_christmas_2026_done',         // a thought for Christmas, 22–27 Dec 2026, first in the queue
    'myb_notice_new_year_2027_done',          // a thought for the New Year, 05:00 31 Dec 2026 – 3 Jan 2027, second
]);

/** The other pages' notices and the panels that open by themselves on a first visit. */
export const PAGE_NOTICE_FLAGS = Object.freeze([
    'myb_pc_ytd_notice_2_shown',              // the Pay page's Year to Date notice
    'myb_pc_hpp_notice_2526_shown',           // the Pay page's premium notice, 16 Nov 2026 – 8 Jan 2027
    'myb_links_welcome_seen',                 // the Link Designer's "How the Link Designer works" panel
    SELECTOR_WELCOME_SEEN,                    // the Links Selector's ? panel (links-selector.spec.js clears it for a first visit)
]);

/** Everything a seeded session marks done. */
export const NOTICE_FLAGS = Object.freeze([...CALENDAR_NOTICE_FLAGS, ...PAGE_NOTICE_FLAGS]);
