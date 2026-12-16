// @ts-check
/**
 * calendar-notices.js — the Calendar page's one-time notices, in one place. `/new-notice` additions for
 * index.html land HERE (`.claude/skills/new-notice/` holds the template and the "Current notices" table;
 * history is git and that table).
 *
 * Two rules, each a shipped bug once: a notice OPENS through `openNoticeIfClear`, never `open()` (one Escape
 * flagged a buried notice seen for good), and it waits for `calendarAccessReady` (on a locked Calendar it
 * covered the sign-in card).
 *
 * AND EVERY NOTICE DECLARES AN AUDIENCE: `noticeAudienceAllows` (calendar-access-core.js, pure and tested).
 * Since the staff PIN was retired (owner, 23 Nov 2026) the only audience is `'members'`; the rule refuses any
 * other. Open through `_openWhenAudienceAllows`, which FORWARDS the declared audience, so a later notice
 * cannot skip the check.
 *
 * WHERE STORAGE WILL NOT KEEP A FLAG, NO NOTICE OPENS (24 Nov 2026): a silently failing `lsSet` made a
 * "one-time" notice open on every load. Asked once by write-and-read-back (`lsAvailable`) before anything is
 * wired.
 */

import { lsGet, lsSet, lsAvailable } from './ls.js';
import { archiveNotice, reviseArchivedNotice, isNoticeExpired, noticeReadsAgain, READ_AGAIN_PARAM } from './notice-archive.js';
import { createLightbox, openNoticeIfClear, followLinkOutOf, whenHistorySettled } from './overlay.js';
import { calendarAccessReady, getAccessType } from './calendar-access.js';
import { noticeAudienceAllows } from './calendar-access-core.js';
import { getSession } from './session.js';
import { teamMembers, isOtherStaff } from './roster-data.js';
import { payCalculatorPrices } from './pay-audience.js';   // the Pay page's own audience question
import { installRoute, onPagesMirror, promptInstall, yieldToInstallNotice, releaseInstallNoticeYield, retireInstallStrip } from './install-prompt.js';
import { canOpenNewlink, canOpenSelector } from './auth-policy.js';   // the New link and Links Selector notices' audiences — each drawer pill's own question
import { TIMETABLE_SOON_RECORD, TIMETABLE_COUNTDOWN_RECORD, TIMETABLE_LAUNCH_RECORD, timetableCountdownWords, timetableLaunchWords,
    postedWords, localDayKey } from './timetable-notice-words.js';   // the timetable notices' words, pure
import { mirrorClosingWords } from './mirror-move-words.js';   // the Pages copy's closing notice: the day's words, pure

/**
 * Open a notice once access is decided AND this device is in its audience — checked here, the first moment
 * the access type exists. A device outside it is left untouched: not opened, NOT flagged, so the notice
 * arrives intact when it is signed in.
 * The 1500ms defer (the skill's) keeps a notice off the Huddle viewer's auto-open; `openNoticeIfClear` stops
 * one Escape flagging a buried notice.
 * `alsoWhen`: ONE further condition about a reader knowable only now (e.g. whose Pay Calculator this is),
 * read once after access; a refusal leaves it untouched and unflagged.
 * `whenDecided` / `whenRefused`: for a notice making the same ask as something on the page (the install
 * notice takes the install strip down at once); the undo gives it back if the notice then does not open, so
 * no visit is left with no ask.
 * @param {{ open: () => void }} lb
 * @param {'members'} audience  the only one there is (calendar-access-core.js → `noticeAudienceAllows`)
 * @param {() => boolean} [alsoWhen]
 * @param {() => void} [whenDecided]
 * @param {() => void} [whenRefused]
 * @param {number} [deferMs]  1500 for the queue; 0 for a notice the reader ASKED to see again (`readNoticeAgain`),
 *   which is answered at once — still through this gate, so it is still refused to a locked Calendar
 */
function _openWhenAudienceAllows(lb, audience, alsoWhen = () => true, whenDecided = () => {}, whenRefused = () => {}, deferMs = 1500) {
    // Access first, then whatever the coordinator asked us to queue behind (v23.21: the forced
    // set-password overlay a front-door sign-in may put up — see calendar-app.js). `_after` never
    // rejects and never hangs (the coordinator bounds it), so this cannot silence a notice.
    // The one audience question, asked at the decision AND again at the open (below).
    const addressed = () => noticeAudienceAllows(audience, getAccessType());
    calendarAccessReady.then(() => _after).then(() => {
        if (!addressed()) return;
        if (!alsoWhen()) return;
        whenDecided();
        // ASKED AGAIN AT THE OPEN. Access can be taken back inside
        // the defer — a member granted on a cached answer and re-locked half a second later ("Calendar
        // access has expired. Sign in again to carry on.") — and the lock cards set no scroll lock,
        // so `openNoticeIfClear` would open the notice over the very card this module waits for
        // access to keep it off. Refused here, it is refused like any other: not opened, not flagged.
        setTimeout(() => {
            if (!addressed() || !openNoticeIfClear(lb)) whenRefused();
        }, deferMs);
    });
}

/**
 * The last day the two October notices were offered — Saturday 31 October 2026, all of it (owner, 22 Oct
 * 2026). Both are retired; the date stays because the install notice still follows them, through
 * `FOLLOWED_ENDS`.
 * A DATE, NOT A DAY COUNT FROM POSTING: the clocks went back on 25 October, so "N days after posting" was N
 * days and an hour of wall clock. `isNoticeExpired(day, 1)` counts one day from that day's own local
 * midnight, and 31 Oct to 1 Nov holds no clock change, so it ends at midnight exactly.
 */
const OCTOBER_LAST_DAY = '31 Oct 2026';

/**
 * What App Notices keeps of the FIRST New link notice, retired on 26 Nov for the one below. Still revised
 * on every load, because a device that archived it keeps the record for 180 days. It used to add "Nothing is decided
 * yet", which the record would go on saying after the choice is made; the page itself says where things stand. Its route
 * names the drawer pill by its label (`NAV_PAGES`, nav-destinations.js — "🔁 New CEA Link" since v27.15), which
 * calendar-notices.test.mjs block 14 holds it to.
 */
const NEWLINK_RECORD = {
    id: 'newlink-2026', section: 'New CEA Link', date: '9 Nov 2026',
    title: 'See the three proposals for the new link',
    body: 'The three proposals for the new link, which starts in January 2027, are on the New CEA Link page — open it '
        + 'from the menu: ☰\u00a0then 🔁\u00a0New\u00a0CEA\u00a0Link.',
};

/**
 * What App Notices keeps of the "starts soon" vote notice (26 Nov 2026; RETIRED 4 Dec 2026, replaced by "vote now"). Its
 * code is gone; this record stays because a device that archived it keeps it for 180 days, and it is corrected on every
 * load. It never said "starts soon" (the notice's title did): it says what to do BEFORE the vote, which stays true.
 */
const NEWLINK_VOTE_RECORD = {
    id: 'newlink-vote-2026', section: 'New CEA Link', date: '26 Nov 2026',
    title: 'Before the vote on the new link',
    body: 'Before the vote on which of the three proposals goes forward, each one is on the New CEA Link page — open it '
        + 'from the menu: ☰\u00a0then 🔁\u00a0New\u00a0CEA\u00a0Link.',
};

/**
 * What App Notices keeps of the "vote now" notice (owner, 4 Dec 2026; RETIRED 7 Dec 2026, replaced by the result on 8 Dec). Listed
 * for 180 days, long after the vote has closed, so it never says "now" or "soon" (the notice's words did): it says when
 * voting opened and where to look, which stay true. Revised on every load, as the earlier New link records are.
 */
const NEWLINK_VOTE_OPEN_RECORD = {
    id: 'newlink-vote-open-2026', section: 'New CEA Link', date: '4 Dec 2026',
    title: 'Voting on the new CEA link',
    body: 'Voting on which of the three proposals becomes the new link opened on 4\u00a0December 2026 — for how to vote, '
        + 'see Nathan’s email. Each proposal is on the New CEA Link page — open it from the menu: '
        + '☰\u00a0then 🔁\u00a0New\u00a0CEA\u00a0Link.',
};

/**
 * What App Notices keeps of the result notice (8 Dec 2026): which design was chosen, from when, and where to see it. Listed
 * for 180 days, long after the link has started, so nothing in it is "new", "now" or "starts".
 */
const NEWLINK_RESULT_RECORD = {
    id: 'newlink-result-2026', section: 'New CEA Link', date: '8 Dec 2026',
    title: 'The new CEA link: Balanced V6',
    body: 'Balanced V6 was chosen as the new CEA link, from January 2027. Its weeks are on the New CEA Link page — open it from '
        + 'the menu: ☰\u00a0then 🔁\u00a0New\u00a0CEA\u00a0Link.',
};

/**
 * What App Notices keeps of the "move to the main address" notice. It stays true for the 180 days the
 * record is kept: the main address, and — for a member the Pay page prices, and nobody else (external review of
 * v26.92) — that Pay figures are moved by hand. Built as it opens, as the install notice's record is.
 * @param {boolean} pay  does the Pay Calculator price this member (`payCalcIsTheirs`)
 */
const moveRecord = (pay) => ({
    id: 'move-to-main-2026', section: 'General', date: '26 Nov 2026',
    title: 'Move to the app’s main address',
    body: 'Marylebone Roster’s main address is myb-roster.web.app.'
        + (pay ? ' Pay Calculator figures move with 💾\u00a0Move Your Pay\u00a0Data on the Pay page: save a copy on the '
            + 'old address, then restore it at myb-roster.web.app.' : ''),
});

/**
 * The closing notice's record (owner, 16 Dec 2026): the first's words after the closing DATE — a date, not a tense, so
 * true whenever read. The 9 December re-post's id ("closes in January 2027"): a copy filed under either date is corrected.
 * @param {boolean} pay  does the Pay Calculator price this member (`payCalcIsTheirs`)
 */
const mirrorClosingRecord = (pay) => ({
    ...moveRecord(pay), id: 'mirror-closing-2026', date: '16 Dec 2026', title: 'The app’s old address closes on 17 December 2026',
    body: 'The copy of Marylebone Roster at garethdavidmiller.github.io closes on 17 December 2026. ' + moveRecord(pay).body,
});

/**
 * What App Notices keeps of the Team View notice. Nothing in it dates: Team View, where it is, and what
 * it is for stay true for the 180 days the record is listed.
 */
const TEAM_RECORD = {
    id: 'team-view-2026', section: 'Calendar', date: '27 Nov 2026',
    title: 'See who you’re on duty with',
    body: 'Select 👥\u00a0Team on the Calendar to see everyone on your grade side by side, a week at a time: who is on '
        + 'with you, and who is on a rest day when you might swap.',
};

/**
 * What App Notices keeps of the Links Selector notice. Nothing in it dates — no count of proposals, no vote — so it stays
 * true for the 180 days the record is listed; since the vote's result (8 Dec 2026) it names the new link, which the page now
 * shows alone. Its route names the drawer pill by its label (`NAV_PAGES`, nav-destinations.js), which the test holds it to.
 */
const SELECTOR_RECORD = {
    id: 'links-selector-2026', section: 'Links Selector', date: '28 Nov 2026',
    title: 'See the new link as a calendar',
    body: 'The Links Selector shows the new CEA link as a calendar, so you can see your shifts and rest days '
        + 'month by month. Open it from the menu: ☰\u00a0then 🗓️\u00a0Links\u00a0Selector.',
};

/**
 * What App Notices keeps of the Balcombe Street notice. History, so it stays true for the 180 days the record is
 * listed, whenever it is read: what happened, when, and where — no "this week", no anniversary count, and nobody named.
 */
const HISTORY_RECORD = {
    id: 'balcombe-street-2026', section: 'History', date: '2 Dec 2026',
    title: 'The siege beside the station',
    body: 'The Balcombe Street siege, 6\u00a0to 12\u00a0December 1975, in a flat beside Marylebone station — televised and '
        + 'watched by millions.',
};

/**
 * What App Notices keeps of the Great Central notice. History, so it stays true whenever it is read: what the line was
 * and when it closed — no "this month", no anniversary.
 */
const GREAT_CENTRAL_RECORD = {
    id: 'great-central-2026', section: 'History', date: '4 Dec 2026',
    title: 'When Marylebone ran to Manchester',
    body: 'Marylebone opened in 1899 as the London end of the Great Central main line, with trains to Leicester, '
        + 'Nottingham, Sheffield and Manchester. The line beyond Aylesbury closed to passengers on 3\u00a0September 1966.',
};

/**
 * What App Notices keeps of the Beatles notice. History, so it stays true whenever it is read: what was filmed here,
 * when and where — no "this week", no anniversary.
 */
const BEATLES_RECORD = {
    id: 'beatles-2026', section: 'History', date: '6 Dec 2026',
    title: 'The Beatles at Marylebone',
    body: 'The opening of A Hard Day’s Night, the Beatles running from fans to catch a train, was filmed at Marylebone on '
        + 'Sundays in April 1964; the chase beside the long brick wall is Boston Place.',
};

/**
 * What App Notices keeps of the Watkin's Tower notice. History, so it stays true whenever it is read: what was planned,
 * how far it got and what stands there now — no "this week", no anniversary.
 */
const WATKIN_RECORD = {
    id: 'watkins-tower-2026', section: 'History', date: '8 Dec 2026',
    title: 'Wembley’s tower that never was',
    body: 'Sir Edward Watkin, the railway chairman behind the line into Marylebone, began a tower at Wembley Park to outdo '
        + 'the Eiffel Tower. Only its first stage was built; it was blown up by 1907, and Wembley Stadium stands on the site.',
};

/**
 * What App Notices keeps of the closure notice, and of the rebuilding one after it. History, so each stays true
 * whenever it is read: what was planned, when it was dropped, what was rebuilt — no "this week", no anniversary.
 */
const CLOSURE_RECORD = {
    id: 'marylebone-closure-2026', section: 'History', date: '10 Dec 2026',
    title: 'The station that nearly closed',
    body: 'In 1984 British Rail announced plans to close Marylebone, and studies looked at turning its line into a road for '
        + 'coaches. After two years of opposition the plan was dropped, on 30\u00a0April 1986.',
};
const REVAMP_RECORD = {
    id: 'marylebone-revamp-2026', section: 'History', date: '12 Dec 2026',
    title: 'How the line was rebuilt',
    body: 'After its reprieve the Chiltern line was rebuilt as a whole: new track, new signalling and, from 1991, new Class '
        + '165 trains. Platforms 2 and 3 were built on the station’s old cab road.',
};

/**
 * What App Notices keeps of the platforms notice: what was planned and why it was cut, in words that stay true.
 */
const PLATFORMS_RECORD = {
    id: 'marylebone-platforms-2026', section: 'History', date: '14 Dec 2026',
    title: 'The station meant to be twice the size',
    body: 'Marylebone opened in 1899 with four of the eight platforms the Great Central planned: the line to London had cost '
        + 'nearly four times its estimate. Offices later filled the land kept for the rest.',
};

/** What App Notices keeps of the West Hampstead notice: the plan and its end, in words that stay true. */
const WEST_HAMPSTEAD_RECORD = {
    id: 'west-hampstead-2026', section: 'History', date: '16 Dec 2026',
    title: 'The interchange that never was',
    body: 'Chiltern proposed platforms at West Hampstead in 2001 and 2003, linking our line with the Jubilee line, '
        + 'Thameslink and the Overground. The scheme was deferred in 2007, and nobody was found to fund it.',
};

/** What App Notices keeps of the bank job notice: what happened and where, naming no one. */
const BANK_JOB_RECORD = {
    id: 'baker-street-bank-2026', section: 'History', date: '18 Dec 2026',
    title: 'The Baker Street bank job',
    body: 'One weekend in September 1971 a gang tunnelled into the vault of the Lloyds Bank on the corner of Baker Street '
        + 'and Marylebone Road. A radio amateur overheard them, but the police could not find which bank in time.',
};

/** What App Notices keeps of the Adrian Shooter notice: what he did for Chiltern. */
const SHOOTER_RECORD = {
    id: 'adrian-shooter-2026', section: 'History', date: '20 Dec 2026',
    title: 'The founder of Chiltern Railways',
    body: 'Adrian Shooter led Chiltern from 1994, took it over from British Rail in 1996 and won it a 20-year franchise to '
        + 'rebuild the line. His bust stands beside platform 1 at Marylebone.',
};

/** What App Notices keeps of the Project Evergreen notice: what Chiltern rebuilt, 1998 to 2016. */
const EVERGREEN_RECORD = {
    id: 'project-evergreen-2026', section: 'History', date: '22 Dec 2026',
    title: 'Project Evergreen',
    body: 'Project Evergreen was Chiltern rebuilding its own railway: the second track back from 1998, platforms 5 and 6 '
        + 'at Marylebone in 2006, 100 mph running from 2011, and Oxford in 2016.',
};

/** What App Notices keeps of the Christmas message: its thought, unsigned. */
const CHRISTMAS_RECORD = {
    id: 'christmas-2026', section: 'General', date: '22 Dec 2026', until: '27 Dec 2026',   // leaves App Notices with it
    title: 'A thought for Christmas',
    body: 'Most of the people we help on their way at Christmas we will never see again. Seneca wrote that wherever '
        + 'there is a human being, there is a chance for kindness. Happy Christmas.',
};

/** What App Notices keeps of the New Year message: its thought, unsigned, until the 3rd. */
const NEW_YEAR_RECORD = {
    id: 'new-year-2027', section: 'General', date: '31 Dec 2026', until: '3 Jan 2027',   // leaves App Notices with it
    title: 'A thought for the New Year',
    body: 'Every town once kept its own time, until Britain gave up its own noons so that people could meet. Every '
        + 'departure is a promise that someone will be met: may the year ahead keep its promises to you.',
};

/** What App Notices keeps of the Christmas Carol notice: where it was written, and how it sold. */
const CAROL_RECORD = {
    id: 'christmas-carol-2026', section: 'History', date: '24 Dec 2026',
    title: 'Dickens and A Christmas Carol',
    body: 'Charles Dickens wrote A Christmas Carol in 1843 at his house on the corner of Marylebone Road and Marylebone '
        + 'High Street. Published on 19 December, its 6,000 copies sold out by Christmas Eve.',
};

/** What every notice waits for after access — set once by `initCalendarNotices`. @type {Promise<any>} */
let _after = Promise.resolve();

/**
 * THE NOTICES APP NOTICES CAN SHOW AGAIN, by their record's id — each one's own lightbox, built by its IIFE whether
 * or not it is still offered, so "Read in full" opens the notice ITSELF: its photo, its links and its buttons, wired
 * as they were the first time. Which ids is notice-archive.js's `READ_AGAIN_IDS` (the drawer reads it on every page),
 * and calendar-notices.test.mjs holds the two equal. Opening one again changes nothing: its `onOpen` files a record
 * the archive already has (idempotent), and its close sets a done flag already set.
 * @type {Map<string, { open: () => void }>}
 */
const _readAgain = new Map();

/**
 * Show an App Notices record's notice again in full (owner, 4 Dec 2026) — the drawer's "Read in full" on this page,
 * once the drawer has gone (nav-panel.js), and the Calendar's `?notice=` from any other. THROUGH THE ONE GATE, as
 * every notice opens: for a member only (a locked Calendar's drawer still lists this device's archive), and through
 * `openNoticeIfClear` (over another overlay it would share one Escape with it) — but at once, not after the queue's
 * defer, since the reader asked for it.
 * @param {string} id  the record's id
 * @returns {boolean} whether this page holds that notice (it opens once the gate allows)
 */
export function readNoticeAgain(id) {
    const notice = noticeReadsAgain(id) ? _readAgain.get(id) : undefined;
    if (!notice) return false;
    _openWhenAudienceAllows(notice, 'members', undefined, undefined, undefined, 0);
    return true;
}

/**
 * The Calendar asked, by its address, to show a notice again (`?notice=<id>`: "Read in full" on another page,
 * nav-panel.js). Read ONCE and taken off the address at once (`replaceState`), so a reload or a Back to this entry
 * does not open it again; opened once access is decided, for a member, before the queue's 1500ms defer — a request
 * is answered first, and a notice it keeps from the screen stays unflagged for the next load. Asked once the IIFEs
 * have built every lightbox (`initCalendarNotices` queues it after them).
 * @returns {void}
 */
function _openRequestedNotice() {
    /** @type {string|null} */ let id;
    try {
        const url = new URL(location.href);
        id = url.searchParams.get(READ_AGAIN_PARAM);
        if (id === null) return;
        url.searchParams.delete(READ_AGAIN_PARAM);
        history.replaceState(history.state, '', url.pathname + url.search + url.hash);
    } catch { return; }
    readNoticeAgain(id);   // the gate waits for access and asks who this is
}

/**
 * WHEN EACH NOTICE THAT ANOTHER FOLLOWS STOPS BEING OFFERED, by its done key — the arguments its own IIFE
 * passes `isNoticeExpired`. A follower waiting for the followed notice's done flag ALONE would wait for ever
 * once the monthly cleanup deletes that notice's code (the only thing that sets the flag) on a device that
 * never answered it. Here the end outlives the code: an entry stays as long as anything follows its notice,
 * and calendar-notices.test.mjs holds each one to the expiry the live notice declares.
 * @type {Record<string, [day: string, days: number]>}
 */
const FOLLOWED_ENDS = {
    myb_notice_timetable_2026_done:   [OCTOBER_LAST_DAY, 1],
    myb_notice_ytd_figures_2026_done: [OCTOBER_LAST_DAY, 1],
    myb_notice_install_app_2026_done: ['22 Oct 2026', 90],
    myb_notice_timetable_soon_2026_done: ['12 Dec 2026', 1],
    myb_notice_team_view_2026_done: ['27 Nov 2026', 90],
    myb_notice_links_selector_2026_done: ['11 Dec 2026', 1],
    myb_notice_balcombe_street_2026_done: ['31 Jan 2027', 1],
    myb_notice_great_central_2026_done: ['31 Jan 2027', 1],
    myb_notice_beatles_2026_done: ['31 Jan 2027', 1],
    myb_notice_watkins_tower_2026_done: ['31 Jan 2027', 1],
    myb_notice_marylebone_closure_2026_done: ['31 Jan 2027', 1],
    myb_notice_marylebone_revamp_2026_done: ['31 Jan 2027', 1],
    myb_notice_marylebone_platforms_2026_done: ['31 Jan 2027', 1],
    myb_notice_west_hampstead_2026_done: ['31 Jan 2027', 1],
    myb_notice_baker_street_bank_2026_done: ['31 Jan 2027', 1],
    myb_notice_adrian_shooter_2026_done: ['31 Jan 2027', 1],
    myb_notice_project_evergreen_2026_done: ['31 Jan 2027', 1],
};

/**
 * Has the notice behind this done key been dealt with on this device — answered here, or past its
 * own last day, when nothing will offer it again whether or not its code is still here? Read at
 * WIRING time, as a follower's flags always are, so a follower never comes on the load another one
 * is answered. A key with no end recorded waits for its flag alone.
 * @param {string} doneKey
 * @returns {boolean}
 */
function followedDone(doneKey) {
    if (lsGet(doneKey)) return true;
    const end = FOLLOWED_ENDS[doneKey];
    return !!end && isNoticeExpired(end[0], end[1]);
}

/**
 * Wire a notice's link: pressing it answers the notice, and a plain click is followed by REPLACING the
 * notice's history entry with the page it opens (`followLinkOutOf`, overlay.js), as the drawer's links
 * replace the drawer's. Left a plain link, that page stacked on top of the notice's entry,
 * and one Back from it landed on a step of the Calendar that nothing answered. A member's own new tab
 * (a middle or modified click) is left to the browser, with the notice still up for its own close; it is answered either way.
 *
 * A LINK OUT OF THE APP IS THE OTHER CASE (`target="_blank"`, the history notice's article, Dec 2026). Nothing
 * replaces anything: the page opens in a NEW tab and the Calendar stays exactly where it is, so the notice is
 * answered and CLOSED — its own close, which takes its own history entry back as ✕ does — and the click is never
 * prevented, so the browser opens the tab from the member's own tap. Handed to `followLinkOutOf` instead, it would
 * be declined (a new window is not "leaving this document") and the notice would stay up over the Calendar the member
 * comes back to. On the INSTALLED app a `target="_blank"` link opens in the system browser (or its in-app sheet on
 * iOS): intended — the app has no tabs, and the member returns to it as they left it.
 * calendar-notices.test.mjs block 13 holds every notice link to one of the two shapes.
 * @param {string} id  the link's id
 * @param {{ close: () => unknown }} lb  the notice it sits in
 * @param {() => void} answered  what pressing it records
 */
function _wireNoticeLink(id, lb, answered) {
    const link = /** @type {HTMLAnchorElement|null} */ (document.getElementById(id));
    link?.addEventListener('click', (/** @type {MouseEvent} */ e) => {
        answered();
        if (link.target === '_blank') { lb.close(); return; }   // out of the app, in a new tab: this page stays
        followLinkOutOf(lb, e);
    });
}

/**
 * A HISTORY NOTICE'S LIGHTBOX — the shape every 📜 History notice shares (Dec 2026), built once here so a new one is
 * its markup, its record, its dates and one call. Archived on OPEN (its links leave the app, and a member may never
 * come back to close it); ANY close answers it — there is no "Not now"; every link named answers it too and opens
 * outside the app (`_wireNoticeLink`'s out-of-app case); and it is registered for App Notices' "Read in full"
 * (`_readAgain`). Called BEFORE the notice's own checks, so a notice already answered can still be shown again.
 * WHEN it opens stays in each notice — its done key, start, last day and the notice it follows — beside the
 * `_openWhenAudienceAllows` that is the one gate.
 * @param {HTMLElement|null} overlay  the notice's `.lb-overlay` (null: not on this page, and nothing is built)
 * @param {string} prefix  its ids' stem: `${prefix}Content`, `${prefix}Close`
 * @param {{ id: string, section: string, date: string, title: string, body: string }} record  what App Notices keeps
 * @param {string} doneKey  the flag any answer sets
 * @param {string[]} linkIds  its links, each out of the app (`target="_blank"`)
 * @returns {ReturnType<typeof createLightbox>|null}
 */
function _historyLightbox(overlay, prefix, record, doneKey, linkIds) {
    if (!overlay) return null;
    const markDone = () => lsSet(doneKey, '1');
    const lb = createLightbox({
        overlay,
        content:  /** @type {HTMLElement} */ (document.getElementById(`${prefix}Content`)),
        closeBtn: /** @type {HTMLElement} */ (document.getElementById(`${prefix}Close`)),
        onOpen() { archiveNotice(record); },
        onClose() { markDone(); },
    });
    for (const id of linkIds) _wireNoticeLink(id, lb, markDone);
    _readAgain.set(record.id, lb);
    return lb;
}

/**
 * Would the Pay Calculator price THIS member, or show them its refusal card? `payCalculatorPrices`
 * (pay-audience.js) is the Pay page's own test, by the role AT THE TIME: asked here with no payslips,
 * so only TODAY's grade counts — a notice invites work on the payslip being earned — and the page,
 * which also asks today, can never refuse a member this sends there. Read at OPEN time by the notices
 * that ask it: a member signing in at the front door on this very load has no session at wiring time.
 * @returns {boolean}
 */
function payCalcIsTheirs() {
    const name = getSession()?.name;
    return payCalculatorPrices(teamMembers.find(m => m.name === name) ?? null);
}

/**
 * Is whoever is signed in a `teamMembers` row that is not an Other Staff login? A managerOnly login with no line
 * passes, and so does a hidden row. The Team View notice's audience, and so also the history notice's question "is
 * the Team View notice yours to wait for?". Read at OPEN time, as `payCalcIsTheirs` is: a front-door sign-in has no
 * session at wiring time.
 * Deliberately WIDER than `hasTeamGradeLine` (roster-data.js), the shared "has a line on a team grade", pending the
 * owner's decision on whether login-only managers get the Team View notice.
 * @returns {boolean}
 */
function signedInRowIsNotOtherStaff() {
    const m = teamMembers.find(t => t.name === getSession()?.name);
    return !!m && !isOtherStaff(m);
}

/**
 * Put the move notice's App Notices record into the words for THIS reader: a Dispatcher or an Other Staff
 * login must not go on reading about pay figures they have none of. Unlike the two records
 * `initCalendarNotices` revises at wiring time, the right words depend on WHO is reading (`payCalcIsTheirs`),
 * and a front-door sign-in has no session then — so it waits for the gate every notice waits for (access,
 * then `_after`), and revises only for a member whose session names them: with nobody known it leaves the
 * record alone rather than strip a priced member's pay words. The archive is the device's, not the member's,
 * so on a shared device the record follows whoever signs in, as the notice's own `onOpen` filing does.
 * @returns {void}
 */
function _reviseMoveRecordForReader() {
    calendarAccessReady.then(() => _after).then(() => {
        // `'named'` asked directly, not through `noticeAudienceAllows`: this opens nothing, so it is no audience
        // policy (that rule has one call, the gate's) — only "is there a member whose words these are".
        if (getAccessType() !== 'named' || !getSession()?.name) return;
        const pay = payCalcIsTheirs();   // the closing record under BOTH its dates: `reviseArchivedNotice` matches id AND date
        for (const r of [moveRecord(pay), mirrorClosingRecord(pay), { ...mirrorClosingRecord(pay), date: '9 Dec 2026' }]) reviseArchivedNotice(r);
    }).catch(err => console.warn('[Notices] Move record revision failed:', err));
}

/**
 * Wire every one-time notice this page carries. Called once from calendar-app.js.
 * @param {{ after?: Promise<any> }} [opts]  `after` — settle before any notice opens. The coordinator
 *   passes the forced set-password step's promise, so a notice can never race a mandatory overlay
 *   the way the paycalc YTD notice once did (paycalc-notice-order.test.mjs).
 */
export function initCalendarNotices({ after } = {}) {
    // Words corrected since a device archived them, put on its record whether or not the notice is still
    // offered — the record outlives the notice by months (`reviseArchivedNotice`).
    // The two New link records name the pill as it has been labelled since v27.15 ("🔁 New CEA Link"); the
    // Great Central record says Marylebone OPENED in 1899, as its notice does (its first day said "built").
    // The team record no longer says where its button is: it is read in either design. The launch record's title says the
    // timetable STARTED (owner, 15 Dec 2026): it shared the timetable notice's title, two rows with one name.
    for (const record of [TIMETABLE_SOON_RECORD, TIMETABLE_COUNTDOWN_RECORD, TIMETABLE_LAUNCH_RECORD, NEWLINK_RECORD, NEWLINK_VOTE_RECORD, NEWLINK_VOTE_OPEN_RECORD, GREAT_CENTRAL_RECORD, TEAM_RECORD]) reviseArchivedNotice(record);
    if (!lsAvailable()) return;
    if (after) _after = Promise.resolve(after).catch(() => {});
    // Asked for by address ("Read in full" on another page) — after the IIFEs below have built each lightbox, which
    // this reaches only once access is decided.
    queueMicrotask(_openRequestedNotice);
    _reviseMoveRecordForReader();
    // Each notice keeps its own IIFE ON PURPOSE: their early `return`s (done, snoozed, expired) in plain
    // blocks would leave THIS function, so one dismissed notice silenced every later one.
    // ── A thought for Christmas (owner, 5 Dec 2026) ── WIRED FIRST: from 22 to 27 December it opens before whatever
    // else is due, waiting for nobody (openNoticeIfClear leaves the rest unflagged for the next load). Every member;
    // no link, no "Not now"; archived as it opens, never offered again in full, and its record LEAVES App Notices once
    // 27 December has passed (`until`, notice-archive.js) — it is about this Christmas.
    (function () {
        const DONE_KEY = 'myb_notice_christmas_2026_done';
        const STARTS   = new Date(2026, 11, 22);   // local midnight, Tuesday 22 December
        const LAST_DAY = '27 Dec 2026';            // offered through the whole of the Sunday

        const overlay = document.getElementById('christmasNoticeLb');
        if (!overlay) return;
        const lb = createLightbox({
            overlay,
            content:  /** @type {HTMLElement} */ (document.getElementById('christmasNoticeContent')),
            closeBtn: /** @type {HTMLElement} */ (document.getElementById('christmasNoticeClose')),
            onOpen() { archiveNotice(CHRISTMAS_RECORD); },
            onClose() { lsSet(DONE_KEY, '1'); },
        });

        if (lsGet(DONE_KEY)) return;
        if (isNoticeExpired(LAST_DAY, 1)) { lsSet(DONE_KEY, '1'); return; }
        if (Date.now() < STARTS.getTime()) return;

        _openWhenAudienceAllows(lb, 'members');
    }());

    // ── A thought for the New Year (owner, 5 Dec 2026) ── The Christmas message's sibling: wired SECOND, behind it
    // (whose days are over by then), ahead of every other notice; from 05:00 on 31 December through the whole of
    // 3 January it waits for nobody. Every member; no link, no "Not now"; archived as it opens, never offered again in
    // full, and its record leaves App Notices once the 3rd has passed (`until`).
    (function () {
        const DONE_KEY = 'myb_notice_new_year_2027_done';
        const STARTS   = new Date(2026, 11, 31, 5, 0);   // 05:00 on Thursday 31 December (owner)
        const LAST_DAY = '3 Jan 2027';                   // offered through the whole of the Sunday

        const overlay = document.getElementById('newYearNoticeLb');
        if (!overlay) return;
        const lb = createLightbox({
            overlay,
            content:  /** @type {HTMLElement} */ (document.getElementById('newYearNoticeContent')),
            closeBtn: /** @type {HTMLElement} */ (document.getElementById('newYearNoticeClose')),
            onOpen() { archiveNotice(NEW_YEAR_RECORD); },
            onClose() { lsSet(DONE_KEY, '1'); },
        });

        if (lsGet(DONE_KEY)) return;
        if (isNoticeExpired(LAST_DAY, 1)) { lsSet(DONE_KEY, '1'); return; }
        if (Date.now() < STARTS.getTime()) return;

        _openWhenAudienceAllows(lb, 'members');
    }());

    // ── The new timetable starts today (owner, 9 Dec 2026: "a new timetable launch notice on Sunday 13th") ── Members,
    // 13–15 December (three days, so a Sunday rest day still hears), a ONE-OFF, FIRST: the countdown is over by the 13th.
    // Its title is the day's: "starts today" on the Sunday, "is now running" after (`timetableLaunchWords`).
    (function () {
        const DONE_KEY    = 'myb_notice_timetable_launch_2026_done';
        const STARTS      = new Date(2026, 11, 13);    // local midnight, Sunday 13 December — the new timetable's first day
        const CHANGE_DAY  = new Date(2026, 11, 13);    // the day it runs from, for its title
        const LAST_DAY    = '15 Dec 2026';             // offered through the whole of the Tuesday

        const overlay = document.getElementById('timetableLaunchNoticeLb');
        if (!overlay) return;
        if (lsGet(DONE_KEY)) return;
        if (isNoticeExpired(LAST_DAY, 1)) { lsSet(DONE_KEY, '1'); return; }
        if (Date.now() < STARTS.getTime()) return;

        const markDone = () => lsSet(DONE_KEY, '1');

        const lb = createLightbox({
            overlay,
            content:  /** @type {HTMLElement} */ (document.getElementById('timetableLaunchNoticeContent')),
            closeBtn: /** @type {HTMLElement} */ (document.getElementById('timetableLaunchNoticeClose')),
            onOpen() {
                const title = document.getElementById('timetableLaunchTitle');
                if (title) title.textContent = timetableLaunchWords(Date.now(), CHANGE_DAY);
                archiveNotice(TIMETABLE_LAUNCH_RECORD);
            },
            onClose() { markDone(); },
        });

        _wireNoticeLink('timetableLaunchNoticeGo', lb, markDone);

        _openWhenAudienceAllows(lb, 'members');
    }());

    // ── The countdown to the new timetable (owner, 8 Dec 2026: "replace the new timetable starts soon one. It must go
    // first…"; 9 Dec 2026: ONCE A DAY — "a 4 days one for today, 3 days one for tomorrow and so on") ── Members, 8–12
    // December, FIRST of those due. An answer stores the DAY (`localDayKey`), so the next count comes the next day; '1'
    // ends it (its days over, or the browser suites' seeders). A NEW key on 9 December: the first day's holds '1' for all
    // who closed "5 days". It REPLACES the one below (`REPLACES`): nobody is told twice, and its queue carries on.
    (function () {
        const DONE_KEY    = 'myb_notice_timetable_countdown_daily_2026_done';   // holds the day last answered, or '1' once over
        const REPLACES    = 'myb_notice_timetable_soon_2026_done';   // the timetable notice below, answered with this one
        const STARTS      = new Date(2026, 11, 8);     // local midnight, Tuesday 8 December — its first day
        const CHANGE_DAY  = new Date(2026, 11, 13);    // local midnight, Sunday 13 December — the new timetable
        const CHANGE_EVE  = '12 Dec 2026';             // offered through the whole of the Saturday; gone on the day itself
        const TODAY       = localDayKey(Date.now());   // the day this load counts from

        const overlay = document.getElementById('timetableCountdownNoticeLb');
        if (!overlay) return;
        const answered = lsGet(DONE_KEY);
        if (answered === '1' || answered === TODAY) return;
        if (isNoticeExpired(CHANGE_EVE, 1)) { lsSet(DONE_KEY, '1'); return; }
        if (Date.now() < STARTS.getTime()) return;

        const markDone = () => { lsSet(DONE_KEY, TODAY); lsSet(REPLACES, '1'); };

        const lb = createLightbox({
            overlay,
            content:  /** @type {HTMLElement} */ (document.getElementById('timetableCountdownNoticeContent')),
            closeBtn: /** @type {HTMLElement} */ (document.getElementById('timetableCountdownNoticeClose')),
            onOpen() {
                const title = document.getElementById('timetableCountdownTitle');
                if (title) title.textContent = timetableCountdownWords(Date.now(), CHANGE_DAY);
                const posted = document.getElementById('timetableCountdownDate');
                if (posted) posted.textContent = postedWords(Date.now());
                archiveNotice(TIMETABLE_COUNTDOWN_RECORD);
            },
            onClose() { markDone(); },
        });

        _wireNoticeLink('timetableCountdownNoticeGo', lb, markDone);

        _openWhenAudienceAllows(lb, 'members');
    }());

    // ── The Pages copy closes at the end of Thursday 17 December (owner, 16 Dec 2026: "close 17 Dec") ── REPLACES the
    // January notice (its markup, record id and place; a NEW key). ONLY ON THE MIRROR (`onPagesMirror`, at open time),
    // every device there, members; first of those due, waiting for nobody. NO "SEEN" FLAG — "The app notice must appear
    // every calendar open today for those affected" (owner): no answer writes anything; '1' only at its end, and from the
    // seeders. The day's words (`mirrorClosingWords`) and pay words (`payCalcIsTheirs`) as it opens; archived on OPEN.
    (function () {
        const DONE_KEY = 'myb_notice_mirror_closes_17dec_2026_done';   // '1' once its days are over — never by an answer
        const STARTS   = new Date(2026, 11, 16);   // local midnight, Wednesday 16 December — its posting day
        const LAST_DAY = '17 Dec 2026';            // offered through the whole of the Thursday; the mirror closes after it

        const overlay = document.getElementById('moveNoticeLb');
        if (!overlay) return;
        if (lsGet(DONE_KEY) === '1') return;
        if (isNoticeExpired(LAST_DAY, 1)) { lsSet(DONE_KEY, '1'); return; }
        if (Date.now() < STARTS.getTime()) return;
        const stayUnseen = () => {};   // an answer marks nothing: it comes back on the next load (above)

        const lb = createLightbox({
            overlay,
            content:  /** @type {HTMLElement} */ (document.getElementById('moveNoticeContent')),
            closeBtn: /** @type {HTMLElement} */ (document.getElementById('moveNoticeClose')),
            onOpen() {
                const { title, closes, after } = mirrorClosingWords(Date.now());   // the title names the dialog
                for (const [id, text] of [['moveNoticeTitle', title], ['moveNoticeWhen', closes], ['moveNoticeAfter', after]]) {
                    const el = document.getElementById(id); if (el) el.textContent = text;
                }
                const pay = payCalcIsTheirs();
                const line = document.getElementById('moveNoticePay');
                if (line) line.hidden = !pay;
                archiveNotice(mirrorClosingRecord(pay));
            },
            onClose() { stayUnseen(); },
        });

        _wireNoticeLink('moveNoticeGo', lb, stayUnseen);

        _openWhenAudienceAllows(lb, 'members', () => onPagesMirror());
    }());

    // WIRED BEFORE THE INSTALL NOTICE: in its final week (6–12 December) this waits for nobody, and the first
    // to ask for the screen takes it (openNoticeIfClear leaves the other unflagged for next load). The
    // time-critical reminder goes first.
    // ── The new timetable starts on Sunday 13 December (owner, 23 Oct 2026; brought forward to 16 Nov 2026)
    // ── Runs to the end of Saturday the 12th; members only; a ONE-OFF (every dismissal marks it done). Its
    // words NAME THE DATE on every line ("this weekend" named the wrong weekend on a Sunday). A
    // Saturday-evening push went too (sendTimetableReminder, retired after the change, 14 Dec 2026).
    // AFTER THE OTHERS UNTIL ITS FINAL WEEK, then FIRST (owner, 16 Nov 2026): until 6 December it waits for
    // the install notice where that is this device's (`installRoute()`) — never for one the device will not get. It
    // waited for the New link "vote now" notice too, until that was retired for the result (8 Dec 2026), which posted in
    // its final week, when it waits for nobody: nothing New link is ahead of it now. Flags are read at
    // WIRING time (never on the load another is answered); who and the route at OPEN time (a front-door
    // sign-in has no session at wiring). From `FINAL_WEEK` it waits for nobody.
    // A NOTICE THAT STARTS ON A DATE: a device arriving early is left UNFLAGGED. calendar-notices.test.mjs
    // reads `STARTS` and keeps a notice out of the matrix until due.
    (function () {
        const DONE_KEY        = 'myb_notice_timetable_soon_2026_done';
        const STARTS          = new Date(2026, 10, 16);    // local midnight, Monday 16 November — its posting day
        const FINAL_WEEK      = new Date(2026, 11, 6);     // local midnight, Sunday 6 December — from then it waits for nobody
        const CHANGE_EVE      = '12 Dec 2026';             // offered through the whole of the Saturday; gone on the day itself
        const FOLLOWS_INSTALL = 'myb_notice_install_app_2026_done';   // …where that notice is this device's

        const overlay = document.getElementById('timetableSoonNoticeLb');
        if (!overlay) return;
        if (lsGet(DONE_KEY)) return;
        if (isNoticeExpired(CHANGE_EVE, 1)) { lsSet(DONE_KEY, '1'); return; }
        if (Date.now() < STARTS.getTime()) return;
        const finalWeek         = Date.now() >= FINAL_WEEK.getTime();
        const installNoticeDone = followedDone(FOLLOWS_INSTALL);

        const markDone = () => lsSet(DONE_KEY, '1');

        const lb = createLightbox({
            overlay,
            content:  /** @type {HTMLElement} */ (document.getElementById('timetableSoonNoticeContent')),
            closeBtn: /** @type {HTMLElement} */ (document.getElementById('timetableSoonNoticeClose')),
            onOpen() { archiveNotice(TIMETABLE_SOON_RECORD); },
            onClose() { markDone(); },
        });

        _wireNoticeLink('timetableSoonNoticeGo', lb, markDone);

        // 'members', as the October notice was — the only audience since the staff PIN was retired
        // A device still waiting for the install notice is left unflagged, so a later load still gets it.
        _openWhenAudienceAllows(lb, 'members',
            () => finalWeek || installNoticeDone || !installRoute());
    }());

    // ── Put the roster on your home screen (owner, 22 Oct 2026) ── The whole case for installing, made once
    // (the install strip, install-prompt.js, asks in one line). A ONE-OFF.
    // ONLY WHERE THERE IS SOMETHING TO INSTALL — a phone or tablet in a browser (`installRoute()`), asked at
    // open time; a refusal leaves it unflagged, so a member who meets the Calendar on a PC first still gets
    // it on their phone. Offered for 90 days, then flagged silently.
    // THIRD IN LINE, never on the load another is dismissed. The two notices it followed are RETIRED; their
    // ends stay in `FOLLOWED_ENDS`, so `followedDone` passes on them for every device.
    // WHAT IT SAYS DEPENDS ON THE BROWSER, chosen as it opens (Chromium's offer can arrive after the gate):
    // one tap where Chromium handed its offer over; Share → Add to Home Screen on iOS; the browser menu
    // elsewhere. On the GitHub Pages mirror it never says install HERE (install-prompt.js's header): it sends
    // them to myb-roster.web.app, warning that Pay Calculator figures do not follow by themselves (the Move
    // Your Pay Data card moves them) — with NO steps, which pushed its button off a phone screen (393×851).
    // ON AN iPHONE IT SAYS WHAT THE INSTALL COSTS: a Home Screen app has its own storage (sign-in, pay
    // figures, notice flags stay behind) — so the iOS route says where Share is on iOS 26 (under •••), that
    // an email or chat app has no Add to Home Screen, and the storage fact with the card that moves the
    // figures. Not said on Android (one shared storage).
    // ONE ASK AT A TIME with the strip: once decided, the strip and the notification ask leave for the visit
    // (and come back if it cannot open); once answered the strip does not ask again here. Archived on OPEN,
    // because two answers leave the page.
    (function () {
        const NOTICE_ID   = 'install-app-2026';
        const NOTICE_DATE = '22 Oct 2026';
        const DONE_KEY    = 'myb_notice_install_app_2026_done';
        const FOLLOWS     = 'myb_notice_timetable_2026_done';
        const FOLLOWS_PAY = 'myb_notice_ytd_figures_2026_done';   // …where that notice is the member's

        const overlay = document.getElementById('installNoticeLb');
        if (!overlay) return;
        if (lsGet(DONE_KEY)) return;
        if (isNoticeExpired(NOTICE_DATE, 90)) { lsSet(DONE_KEY, '1'); return; }
        // Past the end of 31 October both notices it follows are over, so it waits for neither — their
        // own code may since have been removed, and with it the only thing that would set their flags.
        if (!followedDone(FOLLOWS)) return;
        const payNoticeDone = followedDone(FOLLOWS_PAY);

        /** Answered, whichever way: done, and the strip is not to ask again either. */
        const answered = () => { lsSet(DONE_KEY, '1'); retireInstallStrip(); };
        /** The route the gate saw, for the open 1500ms later should the browser stop answering
         *  then — a tablet whose keyboard was attached meanwhile. The mirror must stay the mirror. */
        let decided = /** @type {NonNullable<ReturnType<typeof installRoute>>} */ ({ how: 'menu', mirror: false });

        const lb = createLightbox({
            overlay,
            content:  /** @type {HTMLElement} */ (document.getElementById('installNoticeContent')),
            closeBtn: /** @type {HTMLElement} */ (document.getElementById('installNoticeClose')),
            onOpen() {
                const route = installRoute() ?? decided;
                // PAY WORDS ONLY FOR A MEMBER THE PAY PAGE PRICES (App Notices review, 24 Nov 2026): an Other
                // Staff login has no Pay page since v26.59, and a Dispatcher's is the refusal card, so "the pay
                // figures you save" and "Move Your Pay Data" were about a page they cannot use.
                const pay = payCalcIsTheirs();
                _showInstallRoute({ ...route, pay });
                const how = route.mirror ? 'mirror' : route.how;
                archiveNotice({
                    id: NOTICE_ID, title: 'Put the roster on your home screen', section: 'General',
                    date: NOTICE_DATE,
                    body: 'The roster works better from your phone’s home screen than from its web address: it opens '
                        + 'in one tap and fills the screen'
                        + (pay ? ', and the pay figures you save in the home screen app are far less likely to be cleared. ' : '. ')
                        + INSTALL_HOW[how] + (pay && INSTALL_PAY[how] ? ' ' + INSTALL_PAY[how] : ''),
                });
            },
            onClose() { answered(); },
        });

        document.getElementById('installNoticeInstall')?.addEventListener('click', () => {
            promptInstall();               // first, while the tap still counts as the member's
            answered();
            lb.close();
        });
        _wireNoticeLink('installNoticeGo', lb, answered);   // the mirror's link to the main address

        // 'members' — the only audience since the staff PIN was retired. A desktop, the
        // station PC included, is never asked: `installRoute()` is null there (install-prompt.js says why).
        _openWhenAudienceAllows(lb, 'members',
            () => !!installRoute() && (payNoticeDone || !payCalcIsTheirs()),   // payNoticeDone: always, since 1 Nov
            () => { decided = installRoute() ?? decided; yieldToInstallNotice(); },
            releaseInstallNoticeYield);   // refused at the open: the strip and the ask come back for this visit
    }());

    // ── The new CEA link: Balanced V6 (owner, 6 Dec 2026: "Calendar notice") ── The vote's result. REPLACES "Vote now"
    // (4 Dec) in the same place, for the same people, on a NEW key — a member who closed "Vote now" still gets this. Its
    // words name the design and the start month and nothing about how the vote was run, and its link opens that design's
    // weeks on New CEA Link (`?weeks=`). A ONE-OFF; its body names the menu route, so "Not now" loses nothing.
    // ONLY WHERE THE PAGE WOULD LET THEM IN: the drawer pill's own `canOpenNewlink` (newlink-config.test.mjs holds it
    // to the page's door), asked at OPEN time; refused → unflagged. Not newlink-config.js: newlink-boundary.test.mjs
    // keeps the proposals' modules out of the Calendar, which is why the name is written here and in index.html.
    // IN SEQUENCE: waits for the install notice only where that is this device's (a desktop never gets it, and the
    // managers this is for are mostly on desktops). Nothing waits for it. Wired where "Vote now" was: after the timetable
    // and install notices, so in the timetable notice's final week that one asks for the screen first.
    // From `STARTS` (before it, unflagged) for two weeks (`DAYS`), asked at wiring AND again once access is decided.
    // Archived on OPEN. Never shown again in full from App Notices: "until then" dates (its record is worded to stay true).
    (function () {
        const DONE_KEY        = 'myb_notice_newlink_result_2026_done';   // NOT the "vote now" key: it would hide this from all who closed that
        const STARTS          = new Date(2026, 11, 8);     // local midnight, Tuesday 8 December — its posting day
        const POSTED          = '8 Dec 2026';
        const DAYS            = 14;                       // two weeks
        const FOLLOWS_INSTALL = 'myb_notice_install_app_2026_done';   // …where that notice is this device's

        const overlay = document.getElementById('newlinkNoticeLb');
        if (!overlay) return;
        if (lsGet(DONE_KEY)) return;
        if (isNoticeExpired(POSTED, DAYS)) { lsSet(DONE_KEY, '1'); return; }
        if (Date.now() < STARTS.getTime()) return;
        const installNoticeDone = followedDone(FOLLOWS_INSTALL);

        const markDone = () => lsSet(DONE_KEY, '1');

        const lb = createLightbox({
            overlay,
            content:  /** @type {HTMLElement} */ (document.getElementById('newlinkNoticeContent')),
            closeBtn: /** @type {HTMLElement} */ (document.getElementById('newlinkNoticeClose')),
            onOpen() { archiveNotice(NEWLINK_RESULT_RECORD); },
            onClose() { markDone(); },
        });

        _wireNoticeLink('newlinkNoticeGo', lb, markDone);

        // 'members' — the page is signed-in only (owner, 2 Nov 2026), as every notice now is.
        _openWhenAudienceAllows(lb, 'members',
            () => !isNoticeExpired(POSTED, DAYS) && canOpenNewlink(getSession()?.name) && (installNoticeDone || !installRoute()));
    }());

    // ── See who you're on duty with: Team Week View (owner, 27 Nov 2026) ── Team View answers two questions
    // members ask a manager instead (who am I on with; who is off on the day I want). The body says where the
    // button is, and its own button OPENS Team View.
    // FOR MEMBERS ON THE ROSTER (an Other Staff login has no line), asked at OPEN time; refused → unflagged.
    // IN SEQUENCE: after the timetable notice (`FOLLOWS`) and the install notice where that is this device's
    // (`FOLLOWS_INSTALL`); wired after every other notice but the Links Selector and history ones. Both followed ends are
    // in `FOLLOWED_ENDS`.
    // A ONE-OFF from `STARTS` for 90 days (an explanation, not news). Archived on open.
    (function () {
        const DONE_KEY        = 'myb_notice_team_view_2026_done';
        const STARTS          = new Date(2026, 10, 27);    // local midnight, Friday 27 November — its posting day
        const NOTICE_DATE     = '27 Nov 2026';
        const FOLLOWS         = 'myb_notice_timetable_soon_2026_done';
        const FOLLOWS_INSTALL = 'myb_notice_install_app_2026_done';   // …where that notice is this device's

        const overlay = document.getElementById('teamNoticeLb');
        if (!overlay) return;

        const markDone = () => lsSet(DONE_KEY, '1');

        // BUILT BEFORE THE CHECKS BELOW, so App Notices can show it again once it is answered (`_readAgain`).
        const lb = createLightbox({
            overlay,
            content:  /** @type {HTMLElement} */ (document.getElementById('teamNoticeContent')),
            closeBtn: /** @type {HTMLElement} */ (document.getElementById('teamNoticeClose')),
            onOpen() { archiveNotice(TEAM_RECORD); },
            onClose() { markDone(); },
        });

        // "Open Team Week View": answered, closed, and the page's own 👥 Team button pressed — the button's guards and
        // its announcement are then Team View's own, never a copy. Not pressed when Team View is already showing,
        // which would toggle it back to the month. Pressed once the close's Back has landed (`whenHistorySettled`):
        // pressed at once, Team View's own entry went on top of the notice's, the close's Back took it, and one
        // Back from Team View left the page.
        document.getElementById('teamNoticeShow')?.addEventListener('click', () => {
            markDone();
            lb.close();
            whenHistorySettled(() => {
                if (!document.body?.classList.contains('team-view-active')) document.getElementById('teamViewBtn')?.click();
            });
        });
        _readAgain.set(TEAM_RECORD.id, lb);

        if (lsGet(DONE_KEY)) return;
        if (isNoticeExpired(NOTICE_DATE, 90)) { lsSet(DONE_KEY, '1'); return; }
        if (Date.now() < STARTS.getTime()) return;
        if (!followedDone(FOLLOWS)) return;
        const installNoticeDone = followedDone(FOLLOWS_INSTALL);

        _openWhenAudienceAllows(lb, 'members', () => signedInRowIsNotOtherStaff() && (installNoticeDone || !installRoute()));
    }());

    // ── See the new link as a calendar: the Links Selector (owner, 28 Nov 2026) ── For two weeks: what the
    // page is in the reader's terms, what to choose, that their own roster stays as it is, and the drawer
    // route; the link opens the page, whose first-visit panel explains the rest. Since the vote's result (8 Dec 2026) its
    // words name the new link, which the page shows alone, on the same key: a member who has read it is not asked again.
    // FOR WHOEVER THE PAGE ADMITS (`canOpenSelector`, the pill's own question) — never an invitation the page
    // refuses. Asked at OPEN time; refused → unflagged.
    // IN SEQUENCE, last but for the history notice that follows it: after the Team View notice (`FOLLOWS`, whose
    // audience includes everyone this page admits — calendar-notices.test.mjs holds that) and the install notice
    // where that is this device's (`FOLLOWS_INSTALL`). Both ends in `FOLLOWED_ENDS`.
    // A ONE-OFF from `STARTS` (before it, unflagged) through Friday 11 December (`LAST_DAY`). Archived on
    // OPEN.
    (function () {
        const DONE_KEY        = 'myb_notice_links_selector_2026_done';
        const STARTS          = new Date(2026, 10, 28);    // local midnight, Saturday 28 November — its posting day
        const LAST_DAY        = '11 Dec 2026';             // two weeks: offered through the whole of the Friday
        const FOLLOWS         = 'myb_notice_team_view_2026_done';
        const FOLLOWS_INSTALL = 'myb_notice_install_app_2026_done';   // …where that notice is this device's

        const overlay = document.getElementById('selectorNoticeLb');
        if (!overlay) return;

        const markDone = () => lsSet(DONE_KEY, '1');

        // BUILT BEFORE THE CHECKS BELOW, so App Notices can show it again once it is answered (`_readAgain`).
        const lb = createLightbox({
            overlay,
            content:  /** @type {HTMLElement} */ (document.getElementById('selectorNoticeContent')),
            closeBtn: /** @type {HTMLElement} */ (document.getElementById('selectorNoticeClose')),
            onOpen() { archiveNotice(SELECTOR_RECORD); },
            onClose() { markDone(); },
        });

        _wireNoticeLink('selectorNoticeGo', lb, markDone);
        _readAgain.set(SELECTOR_RECORD.id, lb);

        if (lsGet(DONE_KEY)) return;
        if (isNoticeExpired(LAST_DAY, 1)) { lsSet(DONE_KEY, '1'); return; }
        if (Date.now() < STARTS.getTime()) return;
        if (!followedDone(FOLLOWS)) return;
        const installNoticeDone = followedDone(FOLLOWS_INSTALL);

        _openWhenAudienceAllows(lb, 'members',
            () => canOpenSelector(getSession()?.name) && (installNoticeDone || !installRoute()));
    }());

    // ── The siege beside the station: Balcombe Street, 6–12 December 1975 (owner, 2 Dec 2026) ── The first 📜 History
    // notice (`SECTION_MODS`): what happened and where, naming nobody (staff-copy rules); built by `_historyLightbox`.
    // FOR EVERY MEMBER, an Other Staff login included. IN SEQUENCE, straight after whatever THIS member's queue has before
    // it, never a notice that is not theirs: the timetable notice (`FOLLOWS`, every member's), then Team View
    // (`FOLLOWS_TEAM`, a row that is not Other Staff), the Links Selector (`FOLLOWS_SELECTOR`, `canOpenSelector`) and the
    // install notice (`FOLLOWS_INSTALL`, `installRoute`) only where each is theirs. Flags at WIRING time, who at OPEN
    // time; all four ends in `FOLLOWED_ENDS`. A ONE-OFF from `STARTS` through 31 January 2027 (`LAST_DAY`, extended
    // 4 Dec 2026 to match the notices that follow). No "Not now" (owner, 4 Dec 2026): every close retires it.
    (function () {
        const DONE_KEY        = 'myb_notice_balcombe_street_2026_done';
        const STARTS          = new Date(2026, 11, 2);     // local midnight, Wednesday 2 December — its posting day
        const LAST_DAY        = '31 Jan 2027';             // offered through the whole of the Sunday
        const FOLLOWS          = 'myb_notice_timetable_soon_2026_done';   // every member's
        const FOLLOWS_TEAM     = 'myb_notice_team_view_2026_done';        // …where that notice is the member's
        const FOLLOWS_SELECTOR = 'myb_notice_links_selector_2026_done';   // …where that notice is the member's
        const FOLLOWS_INSTALL  = 'myb_notice_install_app_2026_done';      // …where that notice is this device's

        // Its two links: the article, and the BBC programme told by people who were there.
        const lb = _historyLightbox(document.getElementById('historyNoticeLb'), 'historyNotice', HISTORY_RECORD, DONE_KEY,
            ['historyNoticeGo', 'historyNoticeListen']);
        if (!lb) return;

        if (lsGet(DONE_KEY)) return;
        if (isNoticeExpired(LAST_DAY, 1)) { lsSet(DONE_KEY, '1'); return; }
        if (Date.now() < STARTS.getTime()) return;
        if (!followedDone(FOLLOWS)) return;
        const teamNoticeDone     = followedDone(FOLLOWS_TEAM);
        const selectorNoticeDone = followedDone(FOLLOWS_SELECTOR);
        const installNoticeDone  = followedDone(FOLLOWS_INSTALL);

        _openWhenAudienceAllows(lb, 'members',
            () => (teamNoticeDone || !signedInRowIsNotOtherStaff())
                && (selectorNoticeDone || !canOpenSelector(getSession()?.name))
                && (installNoticeDone || !installRoute()));
    }());

    // THE HISTORY NOTICES AFTER BALCOMBE STREET (owner, 4 Dec 2026), each in its shape (`_historyLightbox`): a vendored
    // photo a tap shows whole, links that open outside the app, no "Not now", re-readable from App Notices. FOR EVERY
    // MEMBER, IN SEQUENCE: each straight after the one before (`FOLLOWS`, read at WIRING time, so two never share a
    // load; each end is in `FOLLOWED_ENDS`), so none needs any other key. A ONE-OFF from `STARTS` (before it,
    // unflagged) through Sunday 31 January 2027 (`LAST_DAY`). What each says, and why, is beside its markup in index.html.

    // ── When Marylebone ran to Manchester: the Great Central, to the Beeching closure of 1966 ── After Balcombe Street.
    (function () {
        const DONE_KEY = 'myb_notice_great_central_2026_done';
        const STARTS   = new Date(2026, 11, 4);   // local midnight, Friday 4 December
        const LAST_DAY = '31 Jan 2027';   // offered through the whole of the Sunday
        const FOLLOWS  = 'myb_notice_balcombe_street_2026_done';

        const lb = _historyLightbox(document.getElementById('greatCentralNoticeLb'), 'greatCentralNotice', GREAT_CENTRAL_RECORD, DONE_KEY, ['greatCentralNoticeGo', 'greatCentralNoticeWatch']);
        if (!lb) return;

        if (lsGet(DONE_KEY)) return;
        if (isNoticeExpired(LAST_DAY, 1)) { lsSet(DONE_KEY, '1'); return; }
        if (Date.now() < STARTS.getTime()) return;
        if (!followedDone(FOLLOWS)) return;

        _openWhenAudienceAllows(lb, 'members');
    }());

    // ── The Beatles at Marylebone: the opening of A Hard Day's Night, April 1964 ── After the Great Central.
    (function () {
        const DONE_KEY = 'myb_notice_beatles_2026_done';
        const STARTS   = new Date(2026, 11, 6);   // local midnight, Sunday 6 December
        const LAST_DAY = '31 Jan 2027';   // offered through the whole of the Sunday
        const FOLLOWS  = 'myb_notice_great_central_2026_done';

        const lb = _historyLightbox(document.getElementById('beatlesNoticeLb'), 'beatlesNotice', BEATLES_RECORD, DONE_KEY, ['beatlesNoticeGo']);
        if (!lb) return;

        if (lsGet(DONE_KEY)) return;
        if (isNoticeExpired(LAST_DAY, 1)) { lsSet(DONE_KEY, '1'); return; }
        if (Date.now() < STARTS.getTime()) return;
        if (!followedDone(FOLLOWS)) return;

        _openWhenAudienceAllows(lb, 'members');
    }());

    // ── Wembley's tower that never was: Watkin's Tower, 1890s–1907 ── After the Beatles.
    (function () {
        const DONE_KEY = 'myb_notice_watkins_tower_2026_done';
        const STARTS   = new Date(2026, 11, 8);   // local midnight, Tuesday 8 December
        const LAST_DAY = '31 Jan 2027';   // offered through the whole of the Sunday
        const FOLLOWS  = 'myb_notice_beatles_2026_done';

        const lb = _historyLightbox(document.getElementById('watkinNoticeLb'), 'watkinNotice', WATKIN_RECORD, DONE_KEY, ['watkinNoticeGo']);
        if (!lb) return;

        if (lsGet(DONE_KEY)) return;
        if (isNoticeExpired(LAST_DAY, 1)) { lsSet(DONE_KEY, '1'); return; }
        if (Date.now() < STARTS.getTime()) return;
        if (!followedDone(FOLLOWS)) return;

        _openWhenAudienceAllows(lb, 'members');
    }());

    // ── The station that nearly closed: the 1984 closure plan and the 30 April 1986 reprieve ── After Watkin's Tower.
    (function () {
        const DONE_KEY = 'myb_notice_marylebone_closure_2026_done';
        const STARTS   = new Date(2026, 11, 10);   // local midnight, Thursday 10 December
        const LAST_DAY = '31 Jan 2027';   // offered through the whole of the Sunday
        const FOLLOWS  = 'myb_notice_watkins_tower_2026_done';

        const lb = _historyLightbox(document.getElementById('closureNoticeLb'), 'closureNotice', CLOSURE_RECORD, DONE_KEY, ['closureNoticeGo']);
        if (!lb) return;

        if (lsGet(DONE_KEY)) return;
        if (isNoticeExpired(LAST_DAY, 1)) { lsSet(DONE_KEY, '1'); return; }
        if (Date.now() < STARTS.getTime()) return;
        if (!followedDone(FOLLOWS)) return;

        _openWhenAudienceAllows(lb, 'members');
    }());

    // ── How the line was rebuilt: the modernisation after the reprieve, about 1988–1992 ── After the closure notice.
    (function () {
        const DONE_KEY = 'myb_notice_marylebone_revamp_2026_done';
        const STARTS   = new Date(2026, 11, 12);   // local midnight, Saturday 12 December
        const LAST_DAY = '31 Jan 2027';   // offered through the whole of the Sunday
        const FOLLOWS  = 'myb_notice_marylebone_closure_2026_done';

        const lb = _historyLightbox(document.getElementById('revampNoticeLb'), 'revampNotice', REVAMP_RECORD, DONE_KEY, ['revampNoticeGo']);
        if (!lb) return;

        if (lsGet(DONE_KEY)) return;
        if (isNoticeExpired(LAST_DAY, 1)) { lsSet(DONE_KEY, '1'); return; }
        if (Date.now() < STARTS.getTime()) return;
        if (!followedDone(FOLLOWS)) return;

        _openWhenAudienceAllows(lb, 'members');
    }());

    // ── The station meant to be twice the size: eight platforms planned, four built ── After the rebuilding notice.
    (function () {
        const DONE_KEY = 'myb_notice_marylebone_platforms_2026_done';
        const STARTS   = new Date(2026, 11, 14);   // local midnight, Monday 14 December
        const LAST_DAY = '31 Jan 2027';   // offered through the whole of the Sunday
        const FOLLOWS  = 'myb_notice_marylebone_revamp_2026_done';

        const lb = _historyLightbox(document.getElementById('platformsNoticeLb'), 'platformsNotice', PLATFORMS_RECORD, DONE_KEY, ['platformsNoticeGo']);
        if (!lb) return;

        if (lsGet(DONE_KEY)) return;
        if (isNoticeExpired(LAST_DAY, 1)) { lsSet(DONE_KEY, '1'); return; }
        if (Date.now() < STARTS.getTime()) return;
        if (!followedDone(FOLLOWS)) return;

        _openWhenAudienceAllows(lb, 'members');
    }());

    // ── The interchange that never was: Chiltern platforms at West Hampstead, 2001–2011 ── After the platforms notice.
    (function () {
        const DONE_KEY = 'myb_notice_west_hampstead_2026_done';
        const STARTS   = new Date(2026, 11, 16);   // local midnight, Wednesday 16 December
        const LAST_DAY = '31 Jan 2027';   // offered through the whole of the Sunday
        const FOLLOWS  = 'myb_notice_marylebone_platforms_2026_done';

        const lb = _historyLightbox(document.getElementById('westHampsteadNoticeLb'), 'westHampsteadNotice', WEST_HAMPSTEAD_RECORD, DONE_KEY, ['westHampsteadNoticeGo']);
        if (!lb) return;

        if (lsGet(DONE_KEY)) return;
        if (isNoticeExpired(LAST_DAY, 1)) { lsSet(DONE_KEY, '1'); return; }
        if (Date.now() < STARTS.getTime()) return;
        if (!followedDone(FOLLOWS)) return;

        _openWhenAudienceAllows(lb, 'members');
    }());

    // ── The Baker Street bank job: the Lloyds Bank vault, September 1971 ── After West Hampstead. Names no one.
    (function () {
        const DONE_KEY = 'myb_notice_baker_street_bank_2026_done';
        const STARTS   = new Date(2026, 11, 18);   // local midnight, Friday 18 December
        const LAST_DAY = '31 Jan 2027';   // offered through the whole of the Sunday
        const FOLLOWS  = 'myb_notice_west_hampstead_2026_done';

        const lb = _historyLightbox(document.getElementById('bankJobNoticeLb'), 'bankJobNotice', BANK_JOB_RECORD, DONE_KEY, ['bankJobNoticeGo']);
        if (!lb) return;

        if (lsGet(DONE_KEY)) return;
        if (isNoticeExpired(LAST_DAY, 1)) { lsSet(DONE_KEY, '1'); return; }
        if (Date.now() < STARTS.getTime()) return;
        if (!followedDone(FOLLOWS)) return;

        _openWhenAudienceAllows(lb, 'members');
    }());

    // ── The founder of Chiltern Railways: Adrian Shooter, what he did for Chiltern ── After the bank job.
    (function () {
        const DONE_KEY = 'myb_notice_adrian_shooter_2026_done';
        const STARTS   = new Date(2026, 11, 20);   // local midnight, Sunday 20 December
        const LAST_DAY = '31 Jan 2027';   // offered through the whole of the Sunday
        const FOLLOWS  = 'myb_notice_baker_street_bank_2026_done';

        const lb = _historyLightbox(document.getElementById('shooterNoticeLb'), 'shooterNotice', SHOOTER_RECORD, DONE_KEY, ['shooterNoticeGo']);
        if (!lb) return;

        if (lsGet(DONE_KEY)) return;
        if (isNoticeExpired(LAST_DAY, 1)) { lsSet(DONE_KEY, '1'); return; }
        if (Date.now() < STARTS.getTime()) return;
        if (!followedDone(FOLLOWS)) return;

        _openWhenAudienceAllows(lb, 'members');
    }());

    // ── Project Evergreen: Chiltern rebuilding its own railway, 1998–2016 ── After the Adrian Shooter notice.
    (function () {
        const DONE_KEY = 'myb_notice_project_evergreen_2026_done';
        const STARTS   = new Date(2026, 11, 22);   // local midnight, Tuesday 22 December
        const LAST_DAY = '31 Jan 2027';   // offered through the whole of the Sunday
        const FOLLOWS  = 'myb_notice_adrian_shooter_2026_done';

        const lb = _historyLightbox(document.getElementById('evergreenNoticeLb'), 'evergreenNotice', EVERGREEN_RECORD, DONE_KEY, ['evergreenNoticeGo']);
        if (!lb) return;

        if (lsGet(DONE_KEY)) return;
        if (isNoticeExpired(LAST_DAY, 1)) { lsSet(DONE_KEY, '1'); return; }
        if (Date.now() < STARTS.getTime()) return;
        if (!followedDone(FOLLOWS)) return;

        _openWhenAudienceAllows(lb, 'members');
    }());

    // ── Dickens and A Christmas Carol: written at 1 Devonshire Terrace, 1843 ── After Project Evergreen; the last of twelve.
    (function () {
        const DONE_KEY = 'myb_notice_christmas_carol_2026_done';
        const STARTS   = new Date(2026, 11, 24);   // local midnight, Thursday 24 December
        const LAST_DAY = '31 Jan 2027';   // offered through the whole of the Sunday
        const FOLLOWS  = 'myb_notice_project_evergreen_2026_done';

        const lb = _historyLightbox(document.getElementById('carolNoticeLb'), 'carolNotice', CAROL_RECORD, DONE_KEY, ['carolNoticeGo']);
        if (!lb) return;

        if (lsGet(DONE_KEY)) return;
        if (isNoticeExpired(LAST_DAY, 1)) { lsSet(DONE_KEY, '1'); return; }
        if (Date.now() < STARTS.getTime()) return;
        if (!followedDone(FOLLOWS)) return;

        _openWhenAudienceAllows(lb, 'members');
    }());
}

/** The install notice's archived how-to, per route — what the drawer's App Notices keeps of the lines
 *  this device was shown. A one-tap offer is spent once used, so its record gives the menu route. */
const INSTALL_HOW = {
    prompt: 'To add it later, open your browser’s menu and look for Install app or Add to Home screen.',
    menu:   'Open your browser’s menu and look for Install app or Add to Home screen.',
    ios:    'Tap your browser’s Share button, then Add to Home Screen — on iOS 26 or later, Share is under •••. '
          + 'Opened the roster from an email or a chat? Open it in Safari first. The home screen app keeps its own '
          + 'storage, so you sign in there once.',
    mirror: 'Add it from the app’s main address, myb-roster.web.app.',
};

/** The Pay Calculator half of the archived how-to, for a member the Pay page prices — and nobody else. */
const INSTALL_PAY = /** @type {Record<string, string>} */ ({
    ios:    'Pay Calculator figures saved in the browser do not move across by themselves — copy any first with '
          + 'Move Your Pay Data on the Pay page.',
    mirror: 'If you have saved Pay Calculator figures, move them first with Move Your Pay Data on the Pay page.',
});

/**
 * Show the install notice's lines for one route and hide the rest. Every line it owns is set, shown
 * or hidden, so nothing depends on the markup's starting state. `pay` — the Pay page prices this
 * member — gates every line about Pay Calculator figures; left out, they show, as before it existed.
 * @param {{ how: 'prompt'|'ios'|'menu', mirror: boolean, pay?: boolean }} route
 */
function _showInstallRoute({ how, mirror, pay = true }) {
    /** @type {Record<string, boolean>} */
    const shown = {
        installNoticePayLead: pay,
        installNoticeMirror:  mirror,
        installNoticeIos:     !mirror && how === 'ios',
        installNoticeSafari:  !mirror && how === 'ios',     // an email or chat app has no Add to Home Screen
        installNoticeMenu:    !mirror && how === 'menu',
        installNoticePay:     pay && mirror,
        // The Home Screen app's storage is its own — Android's is not. The sign-in half is everybody's; only the
        // pay figures' half is gated (review of v26.67: gating the whole line took "you sign in there once" too).
        installNoticeIosStore: !mirror && how === 'ios',
        installNoticePayIos:  pay && !mirror && how === 'ios',
        installNoticeHave:    !mirror && how === 'menu',     // Chromium offers only where it is not installed; the iPhone's line says it itself
        installNoticeActions: mirror || how === 'prompt',
        installNoticeInstall: !mirror && how === 'prompt',   // never an Install button on the mirror, whatever `how` says
        installNoticeGo:      mirror,
    };
    for (const [id, on] of Object.entries(shown)) {
        const el = document.getElementById(id);
        if (el) /** @type {HTMLElement} */ (el).hidden = !on;
    }
}
