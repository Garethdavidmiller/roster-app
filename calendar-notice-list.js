// @ts-check
/**
 * calendar-notice-list.js — THE CALENDAR'S ONE-TIME NOTICES, one entry each. A new notice is a new entry and
 * nothing else; the new-notice skill has the steps, and `npm run notices` says what is live.
 *
 * DATA ONLY. An entry's shape is `Notice` (notice-card.js, which draws it); notice-engine.js decides when it opens
 * and what answers it; calendar-notices.js holds the queue and what each `theirs` asks.
 *
 * THE ORDER IS THE QUEUE: one opens per visit, the first here that is due and this reader's. The seasonal messages
 * lead; the history series comes last.
 * An entry's comment holds what its words rest on: the owner's decisions, and the sources of a historical fact.
 */

import { NOTICE_HPP_KEY } from './storage-keys.js';
/** @typedef {import('./notice-card.js').Notice} Notice */

/** @type {readonly Notice[]} */
export const CALENDAR_NOTICES = Object.freeze([
    // ── A thought for Christmas (owner: "something to make them think, philosophical perhaps, clever"; unsigned)
    // ──
    // FIRST in the queue. No photo, link or "Not now". Not re-readable from App Notices: it is about this
    // Christmas. Source: Seneca, On the Happy Life (De Vita Beata) 24, "ubicumque homo est, ibi beneficii locus
    // est"; written about AD 58, so "nearly two thousand years ago". ITS OWN LOOK (owner: "traditional seasonal,
    // classy, mature"): `.notice-lb-content--christmas`, index-panels.css.
    // Offered again to everybody on 24 Dec (owner), so its flag is a second one.
    // @removeAfter 2027-06-20 the Christmas notice (christmas-2026, posted 22 Dec 2026), 180 days on — /new-notice's retire checklist
    {
        id: 'christmasNotice', badge: '🎄', tile: 'season', section: 'Christmas', look: 'christmas',
        doneKey: 'myb_notice_christmas_2026_2_done', starts: new Date(2026, 11, 22), lastDay: '27 Dec 2026',
        words: [
            'At Christmas, nearly everyone is trying to get somewhere that matters to them. Most of the people we help on '
            + 'their way, we will never see again, and they will never know our names.',
            'Some of them will remember a kind word on a cold platform for years. Nearly two thousand years ago, Seneca '
            + 'wrote that wherever there is a human being, there is a chance for kindness.',
        ],
        greeting: 'Happy Christmas',
        record: {
            id: 'christmas-2026', section: 'General', date: '22 Dec 2026', until: '27 Dec 2026',   // leaves App Notices with it
            title: 'A thought for Christmas',
            body: 'Most of the people we help on their way at Christmas we will never see again. Seneca wrote that wherever '
                + 'there is a human being, there is a chance for kindness. Happy Christmas.',
        },
    },
    // ── A thought for the New Year (owner: "similarly intelligent classy", the Christmas message's sibling,
    // unsigned) ──
    // No photo, link or "Not now". Never "tonight": it shows until the 3rd. ITS OWN LOOK:
    // `.notice-lb-content--newyear`, index-panels.css. The turn is the owner's (the first draft lacked "the x
    // factor"): what each town GAVE UP, and that staff keep that time for a living.
    // Sources: Wikipedia, "Railway time" and "The Exchange, Bristol": Bristol "ten minutes behind" London (11 is
    // also given, so "about ten"); the change was "progressive", town by town; legal standard time from the
    // Statutes (Definition of Time) Act, 2 August 1880.
    // @removeAfter 2027-06-29 the New Year notice (new-year-2027, posted 31 Dec 2026), 180 days on — /new-notice's retire checklist
    {
        id: 'newYearNotice', badge: '🕛', tile: 'season', section: 'New Year', look: 'newyear',
        doneKey: 'myb_notice_new_year_2027_done', starts: new Date(2026, 11, 31, 5, 0), lastDay: '3 Jan 2027',
        words: [
            'Until the railways came, every town kept its own time, and Bristol ran about ten minutes behind London. Trains '
            + 'needed one clock, so town by town Britain gave up its own noon, and in 1880 the law followed: one time, so that '
            + 'people could meet.',
            'We still keep that time for a living. Every departure on the board is a promise that someone, somewhere, will '
            + 'be met. As the country counts down to one shared midnight, may the year ahead keep its promises to you.',
        ],
        greeting: 'Happy New Year',
        record: {
            id: 'new-year-2027', section: 'General', date: '31 Dec 2026', until: '3 Jan 2027',   // leaves App Notices with it
            title: 'A thought for the New Year',
            body: 'Every town once kept its own time, until Britain gave up its own noons so that people could meet. Every '
                + 'departure is a promise that someone will be met: may the year ahead keep its promises to you.',
        },
    },
    // ── A thought for Valentine's Day (owner, 25 Dec 2026: the story of the best man, "mention the actual location and the
    // brother's name"; unsigned) ──
    // IT IS MIKE'S STORY, BY NAME: that nobody else would do is its whole point. The turn is to the reader's OWN love, and
    // fits anybody loved by anybody, so it never says partner, wife or husband. No link or "Not now". ITS OWN LOOK:
    // `.notice-lb-content--valentine`, index-panels.css. No photo (owner: "better without the picture").
    // Sources: Mike McCartney in Disc & Music Echo, 22 March 1969 (the-paulmccartney-project.com, "Paul McCartney marries
    // Linda Eastman"): his train from Birmingham broke down, another witness was standing by, and Paul's words. "An hour
    // late" is that page's; the Daily Mirror said 55 minutes. The register office was in Marylebone Town Hall.
    // Shown on the day alone, then kept in App Notices for its 180 days (owner).
    // @removeAfter 2027-08-13 the Valentine's Day notice and its look (valentines-2027, posted 14 Feb 2027), 180 days on — /new-notice's retire checklist
    {
        id: 'valentineNotice', badge: '💌', tile: 'season', section: 'Valentine’s Day', look: 'valentine',
        doneKey: 'myb_notice_valentines_2027_done', starts: new Date(2027, 1, 14), lastDay: '14 Feb 2027',
        words: [
            'In March 1969 Mike McCartney’s train broke down on the way to Marylebone Town Hall, a few minutes’ walk from our station. '
            + 'He was best man to his brother Paul, who was marrying Linda Eastman. He got there an hour late, sure he’d missed it. '
            + '“No,” said Paul. “We’ve been waiting for you.”',
            'Somebody could have stood in, but nobody else was Mike. The people who love us wait like that, for the end of a late turn, '
            + 'for the key in the door. It can look like lost time. It is love, saying nobody else will do. May there always be somebody '
            + 'waiting for you.',
        ],
        greeting: 'Happy Valentine’s Day',
        record: {
            id: 'valentines-2027', section: 'General', date: '14 Feb 2027',
            title: 'A thought for Valentine’s Day',
            body: 'In 1969 Mike McCartney’s train broke down on the way to his brother Paul’s wedding at Marylebone Town Hall, and '
                + 'Paul waited for him. The people who love us wait for us like that.',
        },
    },
    // ── Live travel, in the menu (owner) ──
    // Plain words: the Trains page has CLOSED, WHERE its replacement is, WHAT the websites can see that its
    // timetable could not, and the way back from a new tab. No link or "Not now": a button that opened the menu
    // would be new code for a one-off.
    // @removeAfter 2027-06-18 the Travel notice (train-sites-2026, posted 20 Dec 2026), 180 days on — /new-notice's retire checklist
    {
        id: 'trainSitesNotice', badge: '📣', tile: 'general',
        doneKey: 'myb_notice_train_sites_2026_done', starts: new Date(2026, 11, 20), lastDay: '31 Jan 2027',
        words: [
            'The Trains page has closed. In its place, six websites show the trains, and the Tube, as they are running '
            + 'today: the Marylebone Board, Realtime Trains, Disruptions, TfL Line Status, a Journey Planner and a Signal Map. '
            + 'Open them from <strong>🚆&nbsp;Travel</strong>, in the bar at the foot of your calendar, or from '
            + '<span class="nav-path"><strong>☰</strong>, under <strong>Travel</strong></span>.',
            'The page showed the printed timetable. These sites can also see delays, cancellations, engineering work and '
            + 'today’s platforms.',
            'Each opens in a new tab. Close it, or press Back, to come back to the roster.',
        ],
        record: {
            id: 'train-sites-2026', section: 'General', date: '20 Dec 2026',
            title: 'Live travel, in the menu',
            body: 'The Trains page has closed. In its place, six websites that show the trains, and the Tube, as they are running '
                + 'today — the Marylebone Board, Realtime Trains, Disruptions, TfL Line Status, a Journey Planner and a Signal Map — '
                + 'open from Travel, in the bar at the foot of your calendar, and from the menu (☰), under Travel. They can see delays, cancellations, engineering work and today’s platforms. '
                + 'Each opens in a new tab.',
        },
    },
    // ── Put the roster on your home screen (owner decision) ──
    // The whole case for installing, made once (the install strip, install-prompt.js, asks in one line). ONLY WHERE
    // THERE IS SOMETHING TO INSTALL, a phone or tablet in a browser: a refusal leaves it unflagged, so a member who
    // meets the Calendar on a PC first still gets it on their phone. install-notice.js writes its words as it
    // opens: they depend on the browser and on the old address.
    // @removeAfter 2027-04-20 the install notice (install-app-2026, posted 22 Oct 2026), 180 days on — /new-notice's retire checklist
    {
        id: 'installNotice', badge: '📣', tile: 'general',
        doneKey: 'myb_notice_install_app_2026_done', starts: new Date(2026, 9, 22), lastDay: '19 Jan 2027',
        theirs: 'install',
        words: [],
        record: {
            id: 'install-app-2026', section: 'General', date: '22 Oct 2026',
            title: 'Put the roster on your home screen', body: '',
        },
    },
    // ── Balanced V6 is the new CEA link, and Resources want each member's preferred week (owner) ──
    // RE-POSTS the vote's result on a NEW key, for the same people (the page's own canOpenNewlink). Nothing about
    // how the vote was run. Its link opens the chosen design's weeks (`?weeks=`, newlink-app.js).
    // @removeAfter 2027-06-18 the preferred-week notice (newlink-week-2026, posted 20 Dec 2026), 180 days on — /new-notice's retire checklist
    {
        id: 'newlinkNotice', badge: '🔁', tile: 'newlink',
        doneKey: 'myb_notice_newlink_week_2026_done', starts: new Date(2026, 11, 20), lastDay: '28 Dec 2026',
        theirs: 'newlink',
        words: [
            'Balanced V6 is the new CEA link from January 2027. Until then, you work today’s link.',
            'Please <strong>email Resources with your preferred week</strong> by Monday 28&nbsp;December. You’ll find every '
            + 'week in <span class="nav-path">☰ then 🔁 New CEA Link</span>.',
        ],
        go: { label: 'See its weeks &rarr;', href: './newlink.html?weeks=MB-26-V6' },
        record: {
            id: 'newlink-week-2026', section: 'New CEA Link', date: '20 Dec 2026',
            title: 'Your preferred week on Balanced V6',
            body: 'Balanced V6 was chosen as the new CEA link, from January 2027, and in December 2026 members were asked to email '
                + 'Resources with their preferred week. Its weeks are on the New CEA Link page — open it from the menu: '
                + '☰\u00a0then 🔁\u00a0New\u00a0CEA\u00a0Link.',
        },
    },
    // ── Check a rough Holiday Pay Premium estimate (owner) ──
    // The short form of the Pay page's own, for whoever is paid the 2025/26 premium; its link opens the premium
    // card there. Its words are the Pay page's exactly: which payslip, which line, and the box of the same name.
    // @removeAfter 2027-06-23 the Calendar's premium notice (hpp_2526_2, posted 25 Dec 2026), 180 days on — /new-notice's retire checklist
    {
        id: 'premiumNotice', badge: '💷', tile: 'pay',
        doneKey: 'myb_notice_premium_2526_3_done', starts: new Date(2026, 11, 25), lastDay: '15 Jan 2027',
        theirs: 'premium', alsoAnswers: NOTICE_HPP_KEY,   // the Pay page's own ask
        title: 'Get your premium estimate right',
        words: [
            'Your Holiday Pay Premium for 2025/26 is paid on <strong>15&nbsp;January&nbsp;2027</strong>. If you’ve made a rough estimate, it’s too high until last January’s premium is taken out: by about £8 for every £100 of that premium.',
            '<div class="payslip-peek" role="img" aria-label="Your 16 January 2026 payslip, with its Holiday Pay Premium line marked"><p class="payslip-peek-head"><span>Your payslip</span><span>16 January 2026</span></p>'
            + '<p class="payslip-peek-blank"></p><p class="payslip-peek-line"><span>Holiday Pay Premium</span><span>£&thinsp;?</span></p><p class="payslip-peek-blank"></p></div>',
            'Find this line and type its amount in. The calculator takes it out for you.',
            '<span class="notice-aside">No estimate yet? The same button starts one.</span>',
        ],
        go: { label: 'Put my estimate right&nbsp;&rarr;', href: './paycalc.html#hppCard' },
        record: {
            id: 'hpp_2526_2', section: 'Pay', date: '25 Dec 2026',
            title: 'Get your premium estimate right',
            body: 'Your 15\u00a0January\u00a02027 payslip carries the 2025/26 Holiday Pay Premium. A rough estimate of it is too '
                + 'high until January\u00a02026’s is taken out, by about £8 for every £100 of that one. On the Pay page (☰\u00a0then 💷\u00a0Pay), open 🏖️\u00a0Holiday Pay '
                + 'Premium and fill in the box called Holiday Pay Premium on your 16\u00a0January\u00a02026 payslip, with the figure from that payslip.',
        },
    },
    // ── What Team Week View is for (owner) ── For members on the roster; its button opens Team View.
    // @removeAfter 2027-05-26 the Team View notice (team-view-2026, posted 27 Nov 2026), 180 days on — /new-notice's retire checklist
    {
        id: 'teamNotice', badge: '📅', tile: 'calendar',
        doneKey: 'myb_notice_team_view_2026_done', starts: new Date(2026, 10, 27), lastDay: '24 Feb 2027',
        theirs: 'team',
        words: [
            '<strong>👥&nbsp;Team</strong>, in the bar at the foot of your calendar, shows everyone on your grade side by '
            + 'side, a week at a time: who is on with you each day, and who is on a rest day.',
            'Thinking of swapping a shift? Look for a colleague on a rest day on the day you’d like off, and working on a '
            + 'day you could work instead. <strong>📅&nbsp;Month</strong> brings your calendar back.',
        ],
        go: { label: 'Open Team Week View &rarr;' },
        record: {
            id: 'team-view-2026', section: 'Calendar', date: '27 Nov 2026',
            title: 'See who you’re on duty with',
            body: 'Select 👥\u00a0Team on the Calendar to see everyone on your grade side by side, a week at a time: who is on '
                + 'with you, and who is on a rest day when you might swap.',
        },
    },
    // ── What the Links Selector is (owner) ── For whoever that page admits. It speaks of the chosen link, which is
    // all the page now shows.
    // @removeAfter 2027-05-27 the Links Selector notice (links-selector-2026, posted 28 Nov 2026), 180 days on — /new-notice's retire checklist
    {
        id: 'selectorNotice', badge: '🗓️', tile: 'selector',
        doneKey: 'myb_notice_links_selector_2026_done', starts: new Date(2026, 10, 28), lastDay: '11 Dec 2026',
        theirs: 'selector',
        words: [
            'The <strong>Links Selector</strong> shows the new link, <strong>Balanced V6</strong>, as a calendar, like this '
            + 'one, so you can see your shifts and rest days month by month.',
            'Choose the week you’d start on. Who starts on which week is decided later, so try a few. Your own roster stays '
            + 'as it is. You’ll find the Links Selector in the menu: ☰&nbsp;then 🗓️&nbsp;Links&nbsp;Selector.',
        ],
        go: { label: 'Open the Links Selector &rarr;', href: './links-selector.html' },
        record: {
            id: 'links-selector-2026', section: 'Links Selector', date: '28 Nov 2026',
            title: 'See the new link as a calendar',
            body: 'The Links Selector shows the new CEA link as a calendar, so you can see your shifts and rest days '
                + 'month by month. Open it from the menu: ☰\u00a0then 🗓️\u00a0Links\u00a0Selector.',
        },
    },
    // ── THE 📜 HISTORY SERIES (owner decision): last in the queue, one behind another, for every member ──
    // Every entry: a VENDORED photo (images/notices/, licences in CREDITS.md there), because the CSP's img-src is
    // the app's own origin, with explicit width and height so the card is measured with its space held. The photo
    // is the WHOLE file and a tap shows all of it (`notice-photo-viewer.js`); `--photo-focus` is the part the
    // card's band keeps. Every link leaves the APP, so it opens a NEW tab. No "Not now" (owner): every close
    // retires the notice, so the button would promise a return that never comes. Re-readable from App Notices.
    // Every one names nobody (staff-copy rules) but the man whose bust is here.
    // TWO RUNS (owner, 28 Dec 2026): all down on 4 January 2027, then one every two weeks from 1 February, each up until the
    // next (`again`), offered to everybody once more. Still last in the queue.
    // @removeAfter 2028-01-01 the 📜 History series, all twelve together, 180 days on from the last (posted again 5 Jul 2027) — /new-notice's retire checklist
    //
    // The Balcombe Street siege, 6–12 December 1975.
    {
        id: 'historyNotice', badge: '📜', tile: 'history', series: '1 of 12',
        doneKey: 'myb_notice_balcombe_street_2026_done', starts: new Date(2026, 11, 2), lastDay: '3 Jan 2027',
        again: { doneKey: 'myb_notice_balcombe_street_2027_done', starts: new Date(2027, 1, 1), lastDay: '14 Feb 2027', date: '1 Feb 2027' },
        photo: { src: 'balcombe-street-full.webp', width: 640, height: 480, focus: '50% 25%',
            alt: 'Balcombe Street: tall brick mansion flats on both sides of a quiet street lined with parked cars.',
            credit: { place: 'Balcombe Street, 2007', by: 'Oxyman', licence: 'CC BY-SA 2.0',
                from: 'https://commons.wikimedia.org/wiki/File:Balcombe_Street_-_geograph.org.uk_-_549626.jpg' } },
        words: [
            'On 6&nbsp;December 1975, four IRA gunmen on the run from police burst into a flat at 22b Balcombe Street, '
            + 'beside Marylebone station, and held the couple living there hostage.',
            'Police sealed off the street, and millions watched the stand-off on television. After six days the men gave '
            + 'themselves up, on 12&nbsp;December, and the couple were freed.',
            '<a href="https://www.bbc.co.uk/programmes/w3ct7474" target="_blank" rel="noopener">Listen: BBC Witness History, '
            + '9&nbsp;minutes</a>',
        ],
        go: { label: 'Read the full story &rarr;', href: 'https://en.wikipedia.org/wiki/Balcombe_Street_siege' },
        record: {
            id: 'balcombe-street-2026', section: 'History', date: '2 Dec 2026',
            title: 'The siege beside the station',
            body: 'The Balcombe Street siege, 6\u00a0to 12\u00a0December 1975, in a flat beside Marylebone station — televised and '
                + 'watched by millions.',
        },
    },
    // The Great Central, the main line Marylebone was built for, to the Beeching cuts (owner). "Its trains … stopped", not
    // "the line closed": Rugby to Nottingham kept local trains until 3 May 1969 (Wikipedia, Rugby Central).
    {
        id: 'greatCentralNotice', badge: '📜', tile: 'history', series: '2 of 12',
        doneKey: 'myb_notice_great_central_2026_done', starts: new Date(2026, 11, 4), lastDay: '3 Jan 2027',
        again: { doneKey: 'myb_notice_great_central_2027_done', starts: new Date(2027, 1, 15), lastDay: '28 Feb 2027', date: '15 Feb 2027' },
        photo: { src: 'great-central-1961.webp', width: 800, height: 514, focus: '70% 38%',
            alt: 'A steam engine at the head of a train under Marylebone’s platform roof in 1961.',
            credit: { place: 'Marylebone, 1961', by: 'Ben Brooksbank', licence: 'CC BY-SA 2.0',
                from: 'https://commons.wikimedia.org/wiki/File:Marylebone_2_railway_station_geograph-2170940-by-Ben-Brooksbank.jpg' } },
        words: [
            'Marylebone opened in 1899 as the London end of the Great Central, the last Victorian main line into London. Its '
            + 'trains ran through Aylesbury, Rugby, Leicester, Nottingham and Sheffield to Manchester.',
            'Its trains beyond Aylesbury stopped in the Beeching cuts, on 3&nbsp;September 1966.',
            '<a href="https://player.bfi.org.uk/free/film/watch-great-central-railway-1962-online" target="_blank" '
            + 'rel="noopener">Watch: BFI newsreel from 1962, 5&nbsp;minutes</a>',
        ],
        go: { label: 'Read the full story &rarr;', href: 'https://en.wikipedia.org/wiki/Great_Central_Main_Line' },
        record: {
            id: 'great-central-2026', section: 'History', date: '4 Dec 2026',
            title: 'When Marylebone ran to Manchester',
            body: 'Marylebone opened in 1899 as the London end of the Great Central main line, with trains to Leicester, '
                + 'Nottingham, Sheffield and Manchester. Its trains beyond Aylesbury stopped on 3\u00a0September 1966.',
        },
    },
    // The opening of A Hard Day's Night, filmed here in April 1964 (owner). The photo is Boston Place, the street
    // of the chase: every photo of the Beatles there is someone's copyright (images/notices/CREDITS.md). Sources
    // give the first filming day as 5 or 12 April, so the words say "Sundays in April 1964".
    {
        id: 'beatlesNotice', badge: '📜', tile: 'history', series: '3 of 12',
        doneKey: 'myb_notice_beatles_2026_done', starts: new Date(2026, 11, 6), lastDay: '3 Jan 2027',
        again: { doneKey: 'myb_notice_beatles_2027_done', starts: new Date(2027, 2, 1), lastDay: '14 Mar 2027', date: '1 Mar 2027' },
        photo: { src: 'boston-place-2011.webp', width: 640, height: 430, focus: '50% 60%',
            alt: 'Boston Place: a long brick wall runs down one side of a quiet street beside Marylebone station.',
            credit: { place: 'Boston Place, 2011', by: 'N Chadwick', licence: 'CC BY-SA 2.0',
                from: 'https://www.geograph.org.uk/photo/2601471' } },
        words: [
            'The opening of <em>A Hard Day’s Night</em>, the Beatles running from screaming fans to catch a train, was '
            + 'filmed here on Sundays in April 1964, while the station was closed.',
            'The chase alongside a long brick wall is Boston Place, the street beside the station. The film came out that '
            + 'July.',
        ],
        go: { label: 'Read the full story &rarr;', href: 'https://www.bfi.org.uk/features/how-beatles-london-looks-today-60-years-hard-days-night' },
        record: {
            id: 'beatles-2026', section: 'History', date: '6 Dec 2026',
            title: 'The Beatles at Marylebone',
            body: 'The opening of A Hard Day’s Night, the Beatles running from fans to catch a train, was filmed at Marylebone on '
                + 'Sundays in April 1964; the chase beside the long brick wall is Boston Place.',
        },
    },
    // Watkin's Tower, the 1890s rival to the Eiffel Tower (owner). The photo is a postcard of the first stage,
    // about 1900, photographer unknown, public domain (images/notices/CREDITS.md). The sources disagree on the
    // planned height and the year it was blown up (1904 to 1907), so the words say only "by 1907".
    {
        id: 'watkinNotice', badge: '📜', tile: 'history', series: '4 of 12',
        doneKey: 'myb_notice_watkins_tower_2026_done', starts: new Date(2026, 11, 8), lastDay: '3 Jan 2027',
        again: { doneKey: 'myb_notice_watkins_tower_2027_done', starts: new Date(2027, 2, 15), lastDay: '28 Mar 2027', date: '15 Mar 2027' },
        photo: { src: 'watkins-tower-1900.webp', width: 500, height: 315, focus: '50% 12%',
            alt: 'An old postcard of Wembley Tower: four iron legs, wider than the trees around them, carry a platform high above '
            + 'a park.',
            credit: { place: 'Wembley Tower, about 1900', by: 'public domain',
                from: 'https://commons.wikimedia.org/wiki/File:Watkin_tower_first_stage.jpg' } },
        words: [
            'Sir Edward Watkin, the railway chairman behind the line into Marylebone, began a tower at Wembley Park in the '
            + '1890s to outdo the Eiffel Tower.',
            'Only its first stage, about 47&nbsp;metres high, was built. The ground sank, the money ran out, and it was '
            + 'blown up by 1907.',
            'Wembley Stadium was built on the site in 1923. Our trains have stopped nearby since 1906, at the station first '
            + 'called Wembley Hill.',
        ],
        go: { label: 'Read the full story &rarr;', href: 'https://en.wikipedia.org/wiki/Watkin%27s_Tower' },
        record: {
            id: 'watkins-tower-2026', section: 'History', date: '8 Dec 2026',
            title: 'Wembley’s tower that never was',
            body: 'Sir Edward Watkin, the railway chairman behind the line into Marylebone, began a tower at Wembley Park to outdo '
                + 'the Eiffel Tower. Only its first stage was built; it was blown up by 1907, and Wembley Stadium stands on the site.',
        },
    },
    // British Rail's closure plan of 1984 and the reprieve of 30 April 1986 (owner). Sources: Hansard (announced 15
    // March 1984; reprieve announced 30 April 1986, HC Deb 2 May 1986); London Reconnections (2014), the linked
    // article. LEFT OUT on purpose: Network SouthEast saving it (launched on 10 June 1986, six weeks after),
    // "closure notices posted at the station" (one source only), and any single person credited. Photo: Barry
    // Lewis, 13 June 1981, CC BY 2.0.
    {
        id: 'closureNotice', badge: '📜', tile: 'history', series: '5 of 12',
        doneKey: 'myb_notice_marylebone_closure_2026_done', starts: new Date(2026, 11, 10), lastDay: '3 Jan 2027',
        again: { doneKey: 'myb_notice_marylebone_closure_2027_done', starts: new Date(2027, 2, 29), lastDay: '11 Apr 2027', date: '29 Mar 2027' },
        photo: { src: 'marylebone-1981.webp', width: 800, height: 532, focus: '50% 55%',
            alt: 'Marylebone in 1981: an empty platform under the old iron train shed, a lone diesel train in the distance and '
            + 'vans parked alongside.',
            credit: { place: 'Marylebone, 1981', by: 'Barry Lewis', licence: 'CC BY 2.0',
                from: 'https://commons.wikimedia.org/wiki/File:Marylebone_Station.jpg' } },
        words: [
            'In March 1984 British Rail announced plans to close Marylebone and the lines into it from Harrow and Northolt. '
            + 'Studies looked at turning the line into a road for coaches, with the station as a coach terminal.',
            'Passengers, councils and MPs fought it for two years. On 30&nbsp;April 1986 the plan was dropped: passenger '
            + 'numbers were growing, and there were doubts Paddington and Baker Street could cope.',
        ],
        go: { label: 'Read the full story &rarr;', href: 'https://archive.londonreconnections.com/2014/near-terminal-case-saving-marylebone-rail-road-conversion/' },
        record: {
            id: 'marylebone-closure-2026', section: 'History', date: '10 Dec 2026',
            title: 'The station that nearly closed',
            body: 'In 1984 British Rail announced plans to close Marylebone, and studies looked at turning its line into a road for '
                + 'coaches. After two years of opposition the plan was dropped, on 30\u00a0April 1986.',
        },
    },
    // The rebuilding after the reprieve, about 1988 to 1992 (owner). Sources: Hansard, HC Deb 13 March 1991 (the
    // signal box and resignalling complete, the Class 165s from May 1991); Wikipedia and London Reconnections
    // (platforms 2 and 3 on the old cab road, in 1989; two western platforms given up). The land was "LATER sold",
    // never "sold to pay for it": Railtrack still held the permission in 1994, and Banque Paribas built there from
    // 1995 to 1997 (Architects' Journal, 29 Jan 1998).
    // THE ROOF SPAN (owner): photos from 1966 and 1969 show three spans and a canopy, 1992 and 2020 two spans and
    // the same canopy (salvaged for platform 4: Great Central Railway Society, Forward 194), as Wikipedia's "third
    // span" has it; only the 1996 listing's "three train sheds" disagrees. LEFT OUT on purpose: a cost (£75m, £85m
    // and others are given). Photo: Ben Brooksbank, 10 January 1992, a new Class 165 beside a 1960s Class 115, CC
    // BY-SA 2.0.
    {
        id: 'revampNotice', badge: '📜', tile: 'history', series: '6 of 12',
        doneKey: 'myb_notice_marylebone_revamp_2026_done', starts: new Date(2026, 11, 12), lastDay: '3 Jan 2027',
        again: { doneKey: 'myb_notice_marylebone_revamp_2027_done', starts: new Date(2027, 3, 12), lastDay: '25 Apr 2027', date: '12 Apr 2027' },
        photo: { src: 'marylebone-1992.webp', width: 800, height: 527, focus: '50% 60%',
            alt: 'Marylebone in 1992, newly refurbished: red columns and benches down a platform, a new Turbo train on one side '
            + 'and an old 1960s diesel on the other.',
            credit: { place: 'Marylebone, 1992', by: 'Ben Brooksbank', licence: 'CC BY-SA 2.0',
                from: 'https://www.geograph.org.uk/photo/3784357' } },
        words: [
            'After the reprieve the Chiltern line was rebuilt as a whole, track, signals and trains together. A new signal '
            + 'box at Marylebone took over in 1990.',
            'Two of the original platforms and one of the three roof spans came down, their land later sold for offices, and '
            + 'today’s platforms 2 and 3 were built on the old cab road down the middle of the station. From 1991 new Class '
            + '165 Turbo trains replaced the 1960s diesels.',
        ],
        go: { label: 'Read the full story &rarr;', href: 'https://en.wikipedia.org/wiki/Marylebone_station' },
        record: {
            id: 'marylebone-revamp-2026', section: 'History', date: '12 Dec 2026',
            title: 'How the line was rebuilt',
            body: 'After its reprieve the Chiltern line was rebuilt as a whole: new track, new signalling and, from 1991, new Class '
                + '165 trains. Platforms 2 and 3 were built on the station’s old cab road.',
        },
    },
    // Eight platforms planned, four built (owner). Sources: Wikipedia, citing Dow's "Great Central" (1985): "The
    // original plan was for eight platforms, but half were designated as a 'possible future extension'", "There was
    // never enough money for the extra platforms"; "nearly four times the original estimate" (Wikipedia, Great
    // Central Main Line). The round building is the 1997 Banque Paribas headquarters, 10 Harewood Avenue
    // (Architects' Journal, 1998; Forward 194). LEFT OUT on purpose: "ten platforms" / "six extra" (poorly
    // sourced), Watkin's retirement as the cause, and that platforms 5 and 6 "completed" the plan. Photo: Robin
    // Webster, 28 January 2020, CC BY-SA 2.0.
    {
        id: 'platformsNotice', badge: '📜', tile: 'history', series: '7 of 12',
        doneKey: 'myb_notice_marylebone_platforms_2026_done', starts: new Date(2026, 11, 14), lastDay: '3 Jan 2027',
        again: { doneKey: 'myb_notice_marylebone_platforms_2027_done', starts: new Date(2027, 3, 26), lastDay: '9 May 2027', date: '26 Apr 2027' },
        photo: { src: 'marylebone-2020.webp', width: 800, height: 600, focus: '50% 45%',
            alt: 'Marylebone\'s six platforms from the bridge at the end of the station, with a round office building rising '
            + 'beyond platforms 5 and 6.',
            credit: { place: 'Marylebone, 2020', by: 'Robin Webster', licence: 'CC BY-SA 2.0',
                from: 'https://www.geograph.org.uk/photo/6380650' } },
        words: [
            'Marylebone opened in 1899 with half the platforms the Great Central planned. The line to London had cost nearly '
            + 'four times its estimate, so only four of eight were built, and land to the west was kept for the rest.',
            'The money never came. Offices later filled the spare land, and the round building beyond platforms 5 and 6 '
            + 'stands there today. Those two platforms, added in 2006 on old sidings, bring the total to six.',
        ],
        go: { label: 'Read the full story &rarr;', href: 'https://en.wikipedia.org/wiki/Marylebone_station' },
        record: {
            id: 'marylebone-platforms-2026', section: 'History', date: '14 Dec 2026',
            title: 'The station meant to be twice the size',
            body: 'Marylebone opened in 1899 with four of the eight platforms the Great Central planned: the line to London had cost '
                + 'nearly four times its estimate. Offices later filled the land kept for the rest.',
        },
    },
    // Chiltern platforms at West Hampstead (owner). Sources: London Transport Users Committee, "There's more to
    // Chiltern than the Chilterns" (January 2001), paras 24–29 (Chiltern's proposal: single-interchange links to
    // Luton and Gatwick, avoiding central London); Wikipedia, "Stations in West Hampstead" (the 2003 scheme);
    // London Assembly answer (deferred, 2007); Network Rail, West Midlands and Chilterns RUS (May 2011) §7.3.3.8
    // ("could potentially help to relieve future congestion at London Marylebone", but high cost, the impact at
    // West Hampstead and no funded promoter); London TravelWatch (October 2011) §3.2 for Canary Wharf and the City.
    // LEFT OUT on purpose: relief for Baker Street or the Metropolitan line, any passenger forecast, Chiltern's own
    // commercial motive, and that the idea is dead for good. Photo: London Less Travelled, 22 June 2021, CC BY 2.0.
    {
        id: 'westHampsteadNotice', badge: '📜', tile: 'history', series: '8 of 12',
        doneKey: 'myb_notice_west_hampstead_2026_done', starts: new Date(2026, 11, 16), lastDay: '3 Jan 2027',
        again: { doneKey: 'myb_notice_west_hampstead_2027_done', starts: new Date(2027, 4, 10), lastDay: '23 May 2027', date: '10 May 2027' },
        photo: { src: 'west-hampstead-2021.webp', width: 680, height: 523, focus: '40% 62%',
            alt: 'A Chiltern train speeds past the Jubilee line platform at West Hampstead without stopping, a blur against the '
            + 'houses behind.',
            credit: { place: 'West Hampstead, 2021', by: 'London Less Travelled', licence: 'CC BY 2.0',
                from: 'https://commons.wikimedia.org/wiki/File:Chiltern_Line_Train_Passes_West_Hampstead_Tube_Station.jpg' } },
        words: [
            'Our trains pass West Hampstead’s Jubilee, Thameslink and Overground stations without stopping. In 2001 and 2003 '
            + 'Chiltern proposed platforms there, putting Canary Wharf, the City, Gatwick and Luton one change away, avoiding '
            + 'central London.',
            'It was deferred in 2007. In 2011 Network Rail said it could relieve Marylebone, but given its cost, and more '
            + 'crowding at an already busy Jubilee line station, no backer was found.',
        ],
        go: { label: 'Read the full story &rarr;', href: 'https://en.wikipedia.org/wiki/Stations_in_West_Hampstead' },
        record: {
            id: 'west-hampstead-2026', section: 'History', date: '16 Dec 2026',
            title: 'The interchange that never was',
            body: 'Chiltern proposed platforms at West Hampstead in 2001 and 2003, linking our line with the Jubilee line, '
                + 'Thameslink and the Overground. The scheme was deferred in 2007, and nobody was found to fund it.',
        },
    },
    // The Lloyds Bank vault at 185 Baker Street, September 1971 (owner). NAMES NO ONE. Sources: the National
    // Archives, MEPO 26/418 ("between 10 and 13 September 1971"); Wikipedia, "Baker Street robbery" (the 40-foot
    // tunnel from Le Sac under the Chicken Inn; the radio amateur; police checked hundreds of banks, this one
    // included; four men jailed in 1973). LEFT OUT on purpose: any single figure for what was taken (£150,000 to
    // nearly £4m are given), the "D-Notice" and the royal or political secrets in the boxes (disputed or
    // dismissed), and the film's plot. Photo: Oxfordian Kissuth, September 2014, Geograph 4779257, CC BY-SA 2.0.
    {
        id: 'bankJobNotice', badge: '📜', tile: 'history', series: '9 of 12',
        doneKey: 'myb_notice_baker_street_bank_2026_done', starts: new Date(2026, 11, 18), lastDay: '3 Jan 2027',
        again: { doneKey: 'myb_notice_baker_street_bank_2027_done', starts: new Date(2027, 4, 24), lastDay: '6 Jun 2027', date: '24 May 2027' },
        photo: { src: 'baker-street-2014.webp', width: 680, height: 510, focus: '25% 80%',
            alt: 'The corner of Baker Street and Marylebone Road in 2014: a Lloyds Bank on the ground floor of a tall block of '
            + 'flats, with traffic and people crossing in front.',
            credit: { place: 'Baker Street, 2014', by: 'Oxfordian Kissuth', licence: 'CC BY-SA 2.0',
                from: 'https://www.geograph.org.uk/photo/4779257' } },
        words: [
            'One weekend in September 1971, a gang tunnelled about 40 feet from a leather-goods shop, under a restaurant, '
            + 'into the vault of the Lloyds Bank on the corner of Baker Street and Marylebone Road, near the station.',
            'A radio amateur overheard their walkie-talkies and told the police, who checked hundreds of banks, that one '
            + 'included, and missed it. Four men were jailed; what was taken has never been known. The story inspired the 2008 '
            + 'film <em>The Bank Job</em>.',
        ],
        go: { label: 'Read the full story &rarr;', href: 'https://en.wikipedia.org/wiki/Baker_Street_robbery' },
        record: {
            id: 'baker-street-bank-2026', section: 'History', date: '18 Dec 2026',
            title: 'The Baker Street bank job',
            body: 'One weekend in September 1971 a gang tunnelled into the vault of the Lloyds Bank on the corner of Baker Street '
                + 'and Marylebone Road. A radio amateur overheard them, but the police could not find which bank in time.',
        },
    },
    // Adrian Shooter CBE, founder of Chiltern Railways (owner). WHAT HE DID FOR CHILTERN only (owner): not his
    // garden railway, nor Vivarail. Never "Sir". Sources: Wikipedia, "Adrian Shooter" and "M40 Trains" (director
    // from 1994; the buyout took over on 21 July 1996; the Class 168 Clubman, ordered in 1996, which Chiltern calls
    // the first train ordered by a private operator after privatisation); Chiltern's tribute (1994 to 2011);
    // Railway Gazette, "First 20-year franchise" (2002); Railstaff and Railnews obituaries (passenger numbers
    // doubled; died 13 December 2022); Chiltern press release, 30 August 2022 (the bust beside platform 1, by Luke
    // Perry). LEFT OUT on purpose: any passenger figure (none checked for 1996 or 2011), "most punctual" (sourced
    // for one four-week period in 2010), Oxford (it opened after he retired), and the illness he died of. Photo:
    // Mike Peel, 14 April 2024, CC BY-SA 4.0.
    {
        id: 'shooterNotice', badge: '📜', tile: 'history', series: '10 of 12',
        doneKey: 'myb_notice_adrian_shooter_2026_done', starts: new Date(2026, 11, 20), lastDay: '3 Jan 2027',
        again: { doneKey: 'myb_notice_adrian_shooter_2027_done', starts: new Date(2027, 5, 7), lastDay: '20 Jun 2027', date: '7 Jun 2027' },
        photo: { src: 'adrian-shooter-bust-2024.webp', width: 680, height: 510, focus: '45% 8%',
            alt: 'The bronze bust of Adrian Shooter at Marylebone station, with the station\'s red-brick wall and glass roof '
            + 'behind.',
            credit: { place: 'Marylebone, 2024', by: 'Mike Peel', licence: 'CC BY-SA 4.0',
                from: 'https://commons.wikimedia.org/wiki/File:Bust_of_Adrian_Shooter,_Marylebone_station_2024_01.jpg' } },
        words: [
            'Adrian Shooter took charge of Chiltern in 1994, and in July 1996 led the managers who took it over from British '
            + 'Rail. Its Clubman trains, ordered that year, were the first new trains ordered after privatisation.',
            'He won Chiltern a 20-year franchise in return for rebuilding the line, and passenger numbers doubled. He '
            + 'retired in 2011. His bust beside platform 1 was unveiled in August 2022, months before he died.',
        ],
        go: { label: 'Read the full story &rarr;', href: 'https://en.wikipedia.org/wiki/Adrian_Shooter' },
        record: {
            id: 'adrian-shooter-2026', section: 'History', date: '20 Dec 2026',
            title: 'The founder of Chiltern Railways',
            body: 'Adrian Shooter led Chiltern from 1994, took it over from British Rail in 1996 and won it a 20-year franchise to '
                + 'rebuild the line. His bust stands beside platform 1 at Marylebone.',
        },
    },
    // Project Evergreen, Chiltern rebuilding its own railway, 1998–2016 (owner). Sources: Network Rail, 15 January
    // 2010 (double track "torn up by British Rail"; Evergreen 1 "completed in 2002"); Wikipedia, "Chiltern Main
    // Line" (singled in 1968; Princes Risborough–Bicester redoubled 1998, Bicester–Aynho 2001–02); Railway Gazette,
    // 1 February 2005 (two platforms "on the site of DMU servicing tracks") and 1 January 2007 (completed 12
    // December 2006); Wikipedia, "Chiltern Railways (1996–2026)" (100 mph timetable from 5 September 2011); Network
    // Rail, 26 October 2015 and 12 December 2016 (Oxford Parkway, then Oxford; "the first new rail link between a
    // major British city and the capital in 100 years"). LEFT OUT on purpose: every cost (the sources disagree and
    // the phases overlap), journey times in minutes (90, 92 and 94 are given), how it was paid for (partly public
    // money at Oxford), and that the station now has six platforms (the platforms notice says it). Photo: SP
    // Smiler, December 2006, public domain.
    {
        id: 'evergreenNotice', badge: '📜', tile: 'history', series: '11 of 12',
        doneKey: 'myb_notice_project_evergreen_2026_done', starts: new Date(2026, 11, 22), lastDay: '3 Jan 2027',
        again: { doneKey: 'myb_notice_project_evergreen_2027_done', starts: new Date(2027, 5, 21), lastDay: '4 Jul 2027', date: '21 Jun 2027' },
        photo: { src: 'marylebone-platforms-5-6-2006.webp', width: 680, height: 510, focus: '55% 55%',
            alt: 'Marylebone\'s new platforms 5 and 6 in December 2006: an island platform under a grey canopy on red columns, '
            + 'with two Chiltern trains alongside and the old train shed behind.',
            credit: { place: 'Marylebone, 2006', by: 'SP Smiler', licence: 'public domain',
                from: 'https://commons.wikimedia.org/wiki/File:Marylebone-stn-plats-5%2B6.jpg' } },
        words: [
            'Project Evergreen was Chiltern rebuilding its own railway. From 1998 to 2002 it put back the second track '
            + 'between Princes Risborough and Aynho Junction, which British Rail had cut to a single line in 1968.',
            'In 2006 it added platforms 5 and 6 at Marylebone, on old train-servicing sidings. From 2011 trains ran at 100 '
            + 'mph, and in 2016 Chiltern reached Oxford, billed as the first new rail link between a major British city and '
            + 'London in 100 years.',
        ],
        go: { label: 'Read the full story &rarr;', href: 'https://en.wikipedia.org/wiki/Chiltern_Railways_(1996%E2%80%932026)' },
        record: {
            id: 'project-evergreen-2026', section: 'History', date: '22 Dec 2026',
            title: 'Project Evergreen',
            body: 'Project Evergreen was Chiltern rebuilding its own railway: the second track back from 1998, platforms 5 and 6 '
                + 'at Marylebone in 2006, 100 mph running from 2011, and Oxford in 2016.',
        },
    },
    // A Christmas Carol, written at 1 Devonshire Terrace, Marylebone (owner). Sources: English Heritage and London
    // Remembers (the house, 1839–1851, at the corner of Marylebone Road and Marylebone High Street); Forster's Life
    // and the Morgan Library ("only six weeks", October–November 1843); Wikipedia, "A Christmas Carol" (published
    // 19 December 1843, the first 6,000 copies sold out by Christmas Eve); Hansard, 26 February 1957, and English
    // Heritage (demolished in 1958); London Remembers (the panel on Ferguson House, 1960). DISTANCE: about 1 km, 14
    // minutes' walk by an OpenStreetMap route, so "about 15 minutes' walk", never "beside" or "opposite" the
    // station. LEFT OUT on purpose: what he earned (£230 and £137 are both given), the move-in month, and the other
    // five books written there (he was often abroad). Photo: Lewis Clarke, 9 August 2011, Geograph 2546540, CC
    // BY-SA 2.0.
    {
        id: 'carolNotice', badge: '📜', tile: 'history', series: '12 of 12',
        doneKey: 'myb_notice_christmas_carol_2026_done', starts: new Date(2026, 11, 24), lastDay: '3 Jan 2027',
        again: { doneKey: 'myb_notice_christmas_carol_2027_done', starts: new Date(2027, 6, 5), lastDay: '18 Jul 2027', date: '5 Jul 2027' },
        photo: { src: 'dickens-panel-2011.webp', width: 680, height: 573, focus: '35% 68%',
            alt: 'A large carved stone panel on a Marylebone Road building: the bearded head of Charles Dickens among his '
            + 'characters, under an inscription saying he wrote six of his principal works in a house on this site.',
            credit: { place: 'Marylebone Road, 2011', by: 'Lewis Clarke', licence: 'CC BY-SA 2.0',
                from: 'https://www.geograph.org.uk/photo/2546540' } },
        words: [
            'Charles Dickens wrote <em>A Christmas Carol</em> in about six weeks in late 1843, at his house on the corner of '
            + 'Marylebone Road and Marylebone High Street, about 15 minutes’ walk from the station.',
            'Published on 19 December, its 6,000 copies sold out by Christmas Eve. The house came down in 1958; a stone '
            + 'panel on the building there today shows Dickens with Scrooge and his other characters.',
        ],
        go: { label: 'Read the full story &rarr;', href: 'https://en.wikipedia.org/wiki/A_Christmas_Carol' },
        record: {
            id: 'christmas-carol-2026', section: 'History', date: '24 Dec 2026',
            title: 'Dickens and A Christmas Carol',
            body: 'Charles Dickens wrote A Christmas Carol in 1843 at his house on the corner of Marylebone Road and Marylebone '
                + 'High Street. Published on 19 December, its 6,000 copies sold out by Christmas Eve.',
        },
    },
]);

/**
 * What App Notices keeps of the three retired notices about the new timetable (Sunday 13 December 2026). The
 * records are corrected on every load for the 180 days a device lists them, so they go in mid-June 2027.
 * @removeAfter 2027-06-15 — these retired timetable notices' records, here and in `REVISED_RECORDS`
 * Words that stay true after the day (never "today", "soon" or a count of days), and a body that says where the
 * closed Trains page's replacement is. Kept here, not in a module of their own that every Calendar open would
 * fetch.
 */
const TRAINS_PAGE_CLOSED = 'The Trains page has since closed: live times, delays and platforms are under Travel in the menu (☰).';
const TIMETABLE_SOON_RECORD = {
    id: 'timetable-soon-2026', section: 'Trains', date: '16 Nov 2026', title: 'The new timetable from Sunday 13 December',
    body: `Chiltern’s new timetable runs from Sunday 13 December 2026. ${TRAINS_PAGE_CLOSED}`,
};
const TIMETABLE_COUNTDOWN_RECORD = {
    id: 'timetable-countdown-2026', section: 'Trains', date: '8 Dec 2026', title: 'The countdown to the new timetable',
    body: `A notice each day from 8 December until Chiltern’s new timetable, which runs from Sunday 13 December 2026. ${TRAINS_PAGE_CLOSED}`,
};
const TIMETABLE_LAUNCH_RECORD = {
    id: 'timetable-launch-2026', section: 'Trains', date: '13 Dec 2026', title: 'The new timetable started on Sunday 13 December',
    body: `Chiltern’s new timetable started on Sunday 13 December 2026. ${TRAINS_PAGE_CLOSED}`,
};

/**
 * What App Notices keeps of the FIRST New link notice (retired), revised on every load while a device lists it. It
 * never says whether anything is decided, which would go stale. Its route names the drawer pill by its label
 * (`NAV_PAGES`, nav-destinations.js), which notice-words.test.mjs holds it to.
 */
const NEWLINK_RECORD = {
    id: 'newlink-2026', section: 'New CEA Link', date: '9 Nov 2026',
    title: 'See the three proposals for the new link',
    body: 'The three proposals for the new link, which starts in January 2027, are on the New CEA Link page — open it '
        + 'from the menu: ☰\u00a0then 🔁\u00a0New\u00a0CEA\u00a0Link.',
};

/**
 * What App Notices keeps of the "starts soon" vote notice (retired). It says what to do BEFORE the vote, which
 * stays true.
 */
const NEWLINK_VOTE_RECORD = {
    id: 'newlink-vote-2026', section: 'New CEA Link', date: '26 Nov 2026',
    title: 'Before the vote on the new link',
    body: 'Before the vote on which of the three proposals goes forward, each one is on the New CEA Link page — open it '
        + 'from the menu: ☰\u00a0then 🔁\u00a0New\u00a0CEA\u00a0Link.',
};

/**
 * What App Notices keeps of the "vote now" notice (owner decision; retired). Never "now" or "soon": it says when
 * voting opened, what it chose and where to look, not how to vote, nor whose email told staff how.
 */
const NEWLINK_VOTE_OPEN_RECORD = {
    id: 'newlink-vote-open-2026', section: 'New CEA Link', date: '4 Dec 2026',
    title: 'Voting on the new CEA link',
    body: 'Voting on which of the three proposals becomes the new link opened on 4\u00a0December 2026, and Balanced V6 '
        + 'was chosen on 8\u00a0December. Each proposal is on the New CEA Link page — open it from the menu: '
        + '☰\u00a0then 🔁\u00a0New\u00a0CEA\u00a0Link.',
};

/**
 * Words put right in App Notices on every load (`reviseArchivedNotice`): the retired notices above, and three live
 * ones whose first words went out of date (when Marylebone opened, where 👥 Team is, the links added to Travel).
 */
export const REVISED_RECORDS = Object.freeze([
    TIMETABLE_SOON_RECORD, TIMETABLE_COUNTDOWN_RECORD, TIMETABLE_LAUNCH_RECORD, NEWLINK_RECORD, NEWLINK_VOTE_RECORD, NEWLINK_VOTE_OPEN_RECORD,
    ...CALENDAR_NOTICES.map(n => n.record).filter(r => ['great-central-2026', 'team-view-2026', 'train-sites-2026'].includes(r.id)),
]);
