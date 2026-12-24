// @ts-check
/**
 * calendar-notice-list.js — THE CALENDAR'S ONE-TIME NOTICES, one entry each. A new notice is a new entry, and nothing else:
 * its words, its dates, who it is for, its link. The new-notice skill has the steps; `npm run notices` says what is live.
 *
 * DATA ONLY. What an entry may say is `Notice` (notice-card.js, which draws it); when it opens and what answers it is
 * notice-engine.js; the queue, and what each `theirs` asks, is calendar-notices.js.
 *
 * THE ORDER IS THE QUEUE: one opens per visit, the first here that is due and this reader's, so the seasonal messages lead and
 * the history series comes last.
 * An entry's comment holds what its words rest on: the owner's decisions, and the sources of a historical fact.
 */

/** @typedef {import('./notice-card.js').Notice} Notice */

/** @type {readonly Notice[]} */
export const CALENDAR_NOTICES = Object.freeze([
    // ── a thought for Christmas (owner, 5 Dec 2026: "something to make them think, philosophical perhaps,
    // clever"; unsigned). FIRST in the Calendar's queue, for every member, 22 to 27 December 2026 — on any of those days it
    // opens before whatever else is due, the history notice of the day included, which waits for the next load. No photo, no
    // link, no "Not now". Not re-readable from App Notices: it is about this Christmas. Seneca, On the Happy Life (De Vita
    // Beata) 24: "ubicumque homo est, ibi beneficii locus est" — wherever there is a human being, there is room for a
    // kindness; written about AD 58, so "nearly two thousand years ago". ITS OWN LOOK (owner, 5 Dec 2026: "traditional
    // seasonal, classy, mature"): `.notice-lb-content--christmas`, index-panels.css.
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
    // ── a thought for the New Year (owner, 5 Dec 2026: "similarly intelligent classy", the Christmas
    // message's sibling, unsigned). Every member, from 05:00 on 31 December 2026 through the whole of 3 January 2027, second
    // in the Calendar's queue after the Christmas message (whose days are over by then), so it opens before whatever else is
    // due. Its record leaves App Notices after the 3rd (`until`). No photo, link or "Not now". Sources: Wikipedia, "Railway
    // time" and "The Exchange, Bristol" — Bristol "ten minutes behind" London (11 is also given, so "about ten"); the GWR
    // first, in November 1840, the rest "progressively" over seven years, town by town — Bristol, whose Exchange clock still
    // shows both, not until 1852; "a unified standard time for the whole of Great Britain achieved legal status" with the
    // Statutes (Definition of Time) Act, 2 August 1880. New Year's midnight falls in Greenwich Mean Time, the railway's
    // time. Never "tonight": it shows until the 3rd. The turn (owner, 5 Dec 2026: the first draft lacked "the x factor"):
    // what each town GAVE UP, and why — and that staff keep that time for a living, a departure being a promise that someone
    // will be met. ITS OWN LOOK: `.notice-lb-content--newyear`, index-panels.css.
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
    // ── live travel, in the menu (owner, 20 Dec 2026; Travel and its two new links, 21 Dec 2026). Every
    // member, from 20 December 2026 through the whole of 31 January 2027, third in the Calendar's queue behind the two
    // seasonal messages, so it opens before the history series. Plain words: the Trains page has CLOSED, WHERE its
    // replacement is (☰, under Travel), WHAT the websites can see that its timetable could not, and that each opens in a new
    // tab with the way back. No link or "Not now": a button that opened the menu from a notice would be new code for a one-
    // off, and the body names the route.
    // @removeAfter 2027-06-18 the Travel notice (train-sites-2026, posted 20 Dec 2026), 180 days on — /new-notice's retire checklist
    {
        id: 'trainSitesNotice', badge: '📣', tile: 'general',
        doneKey: 'myb_notice_train_sites_2026_done', starts: new Date(2026, 11, 20), lastDay: '31 Jan 2027',
        words: [
            'The Trains page has closed. In its place, six websites show the trains, and the Tube, as they are running '
            + 'today: the Marylebone Board, Realtime Trains, Disruptions, TfL Line Status, a Journey Planner and a Signal Map. '
            + 'Open them from <span class="nav-path"><strong>☰</strong>, under <strong>Travel</strong></span>.',
            'The page showed the printed timetable. These sites can also see delays, cancellations, engineering work and '
            + 'today’s platforms.',
            'Each opens in a new tab. Close it, or press Back, to come back to the roster.',
        ],
        record: {
            id: 'train-sites-2026', section: 'General', date: '20 Dec 2026',
            title: 'Live travel, in the menu',
            body: 'The Trains page has closed. In its place, six websites that show the trains, and the Tube, as they are running '
                + 'today — the Marylebone Board, Realtime Trains, Disruptions, TfL Line Status, a Journey Planner and a Signal Map — '
                + 'are in the menu (☰), under Travel. They can see delays, cancellations, engineering work and today’s platforms. '
                + 'Each opens in a new tab.',
        },
    },
    // ── Put the roster on your home screen (owner decision) ── The whole case for installing, made once (the install strip,
    // install-prompt.js, asks in one line). ONLY WHERE THERE IS SOMETHING TO INSTALL, a phone or tablet in a browser. A refusal
    // leaves it unflagged, so a member who meets the Calendar on a PC first still gets it on their phone. Its words depend on
    // the browser, and on whether the member came in through the old address: install-notice.js writes them as it opens.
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
    // ── Balanced V6 is the new CEA link, and Resources want each member's preferred week (owner, 20 Dec 2026)
    //. It RE-POSTS the vote's result (8 Dec) on a NEW key, in the same place, for the same people (the
    // page's own canOpenNewlink), from 20 to 28 December 2026. Nothing about how the vote was run. Its link opens the chosen
    // design's weeks (`?weeks=`, newlink-app.js).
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
    // ── check a rough Holiday Pay Premium estimate — the short form of the Pay page's own (owner, 23 Dec
    // 2026). For whoever is paid the 2025/26 premium; its link opens the premium card on the Pay page. Its words are the Pay
    // page's own, exactly: which payslip, which line, and the box of the same name (owner, 24 Dec 2026: it never said how to put it right).
    // @removeAfter 2027-06-22 the Calendar's premium notice (hpp_2526, posted 24 Dec 2026), 180 days on — /new-notice's retire checklist
    {
        id: 'premiumNotice', badge: '💷', tile: 'pay',
        doneKey: 'myb_notice_premium_2526_2_done', starts: new Date(2026, 11, 24), lastDay: '15 Jan 2027',
        theirs: 'premium', alsoAnswers: 'myb_pc_hpp_notice_2526_4_shown',   // the Pay page's own (NOTICE_HPP_KEY, which the test holds equal)
        title: 'Get your premium estimate right',
        words: [
            'Your Holiday Pay Premium for 2025/26 is paid on <strong>15&nbsp;January&nbsp;2027</strong>. If you’ve made a rough estimate, it may be a little high: last January’s premium is still in it.',
            '<div class="payslip-peek" role="img" aria-label="Your 16 January 2026 payslip, with its Holiday Pay Premium line marked"><p class="payslip-peek-head"><span>Your payslip</span><span>16&nbsp;January&nbsp;2026</span></p>'
            + '<p class="payslip-peek-blank"></p><p class="payslip-peek-line"><span>Holiday Pay Premium</span><span>£&thinsp;?</span></p><p class="payslip-peek-blank"></p></div>',
            'Find this line and type its amount in. The calculator takes it out for you.',
            '<span class="notice-aside">No estimate yet? The same button starts one.</span>',
        ],
        go: { label: 'Put my estimate right&nbsp;&rarr;', href: './paycalc.html#hppCard' },
        record: {
            id: 'hpp_2526_2', section: 'Pay', date: '24 Dec 2026',
            title: 'Get your premium estimate right',
            body: 'Your 15\u00a0January\u00a02027 payslip carries the 2025/26 Holiday Pay Premium. A rough estimate of it may be a '
                + 'little high until last January’s is taken out. On the Pay page (☰\u00a0then 💷\u00a0Pay), open 🏖️\u00a0Holiday Pay '
                + 'Premium and fill in the box called Holiday Pay Premium on your 16\u00a0January\u00a02026 payslip, with the figure from that payslip.',
        },
    },
    // ── what Team Week View is for — who you are on duty with, and who you could swap with (owner, 27 Nov
    // 2026). For members on the roster; its button opens Team View.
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
    // ── what the Links Selector is, with a link to it (owner, 28 Nov 2026). Last in the
    // Calendar's queue, for whoever the page admits, 28 November to 11 December. Since the vote's result (8 December 2026)
    // it speaks of the new link, which the page now shows alone.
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
    // ── the Balcombe Street siege, beside the station, 6–12 December 1975. In the
    // Calendar's queue for every member, 2 December 2026 to 31 January 2027. Local history, under its own 📜 History badge;
    // it names nobody. The photo is VENDORED (images/notices/, its licence in CREDITS.md there), because the CSP's img-src
    // is the app's own origin; explicit width and height, so the card is measured with its space held. The photo is the
    // WHOLE file, and a tap on it shows all of it (`notice-photo-viewer.js`); `--photo-focus` is the part the card's band
    // keeps. Every link here leaves the APP, so each opens a NEW tab and the Calendar stays where it is. No "Not now"
    // (owner, 4 Dec 2026): the ✕, the backdrop and Back close it, and every close retires it, so the button promised a
    // return that never came.
    // THE 📜 HISTORY SERIES (owner decision), last, one behind another: a vendored photo a tap shows whole, links out of the
    // app, re-readable from App Notices. Every one names nobody (staff-copy rules) but the man whose bust is here.
    // @removeAfter 2027-06-22 the 📜 History series, all twelve together, 180 days on from the last (posted 24 Dec 2026) — /new-notice's retire checklist
    {
        id: 'historyNotice', badge: '📜', tile: 'history', series: '1 of 12',
        doneKey: 'myb_notice_balcombe_street_2026_done', starts: new Date(2026, 11, 2), lastDay: '31 Jan 2027',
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
    // ── the Great Central, the main line Marylebone was built for, to the Beeching closure of 1966 (owner, 4
    // Dec 2026). In the Calendar's queue straight after the Balcombe Street notice, for every member, 4
    // December 2026 to 31 January 2027. The history notice's shape exactly: the 📜 History badge, a vendored photo a tap
    // shows whole, links that leave the app in a new tab, and no "Not now".
    {
        id: 'greatCentralNotice', badge: '📜', tile: 'history', series: '2 of 12',
        doneKey: 'myb_notice_great_central_2026_done', starts: new Date(2026, 11, 4), lastDay: '31 Jan 2027',
        photo: { src: 'great-central-1961.webp', width: 800, height: 514, focus: '70% 38%',
            alt: 'A steam engine at the head of a train under Marylebone’s platform roof in 1961.',
            credit: { place: 'Marylebone, 1961', by: 'Ben Brooksbank', licence: 'CC BY-SA 2.0',
                from: 'https://commons.wikimedia.org/wiki/File:Marylebone_2_railway_station_geograph-2170940-by-Ben-Brooksbank.jpg' } },
        words: [
            'Marylebone opened in 1899 as the London end of the Great Central, the last Victorian main line into London. Its '
            + 'trains ran through Aylesbury, Rugby, Leicester, Nottingham and Sheffield to Manchester.',
            'The line beyond Aylesbury closed to passengers in the Beeching cuts, on 3&nbsp;September 1966.',
            '<a href="https://player.bfi.org.uk/free/film/watch-great-central-railway-1962-online" target="_blank" '
            + 'rel="noopener">Watch: BFI newsreel from 1962, 5&nbsp;minutes</a>',
        ],
        go: { label: 'Read the full story &rarr;', href: 'https://en.wikipedia.org/wiki/Great_Central_Main_Line' },
        record: {
            id: 'great-central-2026', section: 'History', date: '4 Dec 2026',
            title: 'When Marylebone ran to Manchester',
            body: 'Marylebone opened in 1899 as the London end of the Great Central main line, with trains to Leicester, '
                + 'Nottingham, Sheffield and Manchester. The line beyond Aylesbury closed to passengers on 3\u00a0September 1966.',
        },
    },
    // ── the Beatles at Marylebone — the opening of A Hard Day's Night, filmed here in April 1964 (owner, 4
    // Dec 2026). In the Calendar's queue straight after the Great Central notice, for every member, 6
    // December 2026 to 31 January 2027. The history notices' shape exactly. The photo is Boston Place, the street of the
    // chase: every photo of the Beatles there is someone's copyright (images/notices/CREDITS.md). The first filming day is
    // given as 5 or 12 April by different sources, so the words say "Sundays in April 1964".
    {
        id: 'beatlesNotice', badge: '📜', tile: 'history', series: '3 of 12',
        doneKey: 'myb_notice_beatles_2026_done', starts: new Date(2026, 11, 6), lastDay: '31 Jan 2027',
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
    // ── Wembley's tower that never was — Watkin's Tower, the 1890s rival to the Eiffel Tower (owner, 4 Dec
    // 2026). In the Calendar's queue straight after the Beatles notice, for every member, 8 December
    // 2026 to 31 January 2027. The history notices' shape exactly. The photo is a postcard of the first stage, about 1900,
    // photographer unknown, public domain (images/notices/CREDITS.md). The sources disagree on the planned height and the
    // year it was blown up (1904 to 1907), so the words state neither: "blown up by 1907".
    {
        id: 'watkinNotice', badge: '📜', tile: 'history', series: '4 of 12',
        doneKey: 'myb_notice_watkins_tower_2026_done', starts: new Date(2026, 11, 8), lastDay: '31 Jan 2027',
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
    // ── the station that nearly closed — British Rail's closure plan of 1984 and the reprieve of 30 April
    // 1986 (owner, 4 Dec 2026). After the Watkin's Tower notice, for every member, 10 December 2026 to
    // 31 January 2027. Sources: Hansard (15 March 1984 announcement; reprieve announced on Wednesday 30 April 1986, HC Deb 2
    // May 1986) and London Reconnections (2014), the linked article. LEFT OUT on purpose: Network SouthEast saving it (it
    // was launched on 10 June 1986, six weeks after), "closure notices posted at the station" (one source only), and any
    // single person credited. Photo: Barry Lewis, 13 June 1981, CC BY 2.0.
    {
        id: 'closureNotice', badge: '📜', tile: 'history', series: '5 of 12',
        doneKey: 'myb_notice_marylebone_closure_2026_done', starts: new Date(2026, 11, 10), lastDay: '31 Jan 2027',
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
    // ── how the line was rebuilt — the modernisation after the reprieve, about 1988 to 1992 (owner, 4 Dec
    // 2026). After the closure notice, for every member, 12 December 2026 to 31 January 2027. Sources:
    // Hansard (the new signal box and resignalling complete, and the Class 165s from May 1991, HC Deb 13 March 1991),
    // Wikipedia and London Reconnections (platforms 2 and 3 on the old cab road, in 1989; two western platforms given up for
    // development). The land was LATER sold: the Architects' Journal (29 Jan 1998) has the permission still with Railtrack
    // in 1994, and Banque Paribas building its headquarters there, 10 Harewood Avenue, from 1995 to 1997 — so the words say
    // "later sold", never "sold to pay for it". THE ROOF SPAN (owner, 5 Dec 2026): photos from 1966 and 1969 show three
    // spans and a canopy, and 1992 and 2020 two spans and the same canopy (salvaged for platform 4: Great Central Railway
    // Society, Forward 194) — as Wikipedia's "the third span of the train shed" has it; the 1996 listing's "three train
    // sheds" was the one source against. LEFT OUT on purpose: a cost (£75m, £85m and others are given). Photo: Ben
    // Brooksbank, 10 January 1992 — a new Class 165 and a 1960s Class 115 side by side — CC BY-SA 2.0.
    {
        id: 'revampNotice', badge: '📜', tile: 'history', series: '6 of 12',
        doneKey: 'myb_notice_marylebone_revamp_2026_done', starts: new Date(2026, 11, 12), lastDay: '31 Jan 2027',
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
    // ── the station meant to be twice the size — eight platforms planned, four built (owner, 4 Dec 2026)
    //. After the rebuilding notice, for every member, 14 December 2026 to 31 January 2027. Sources:
    // Wikipedia, citing Dow's "Great Central" (1985) — "The original plan was for eight platforms, but half were designated
    // as a 'possible future extension'", "There was never enough money for the extra platforms"; the London Extension's
    // cost, "nearly four times the original estimate" (Wikipedia, Great Central Main Line). The round building beyond
    // platforms 5 and 6 is the 1997 Banque Paribas headquarters, 10 Harewood Avenue, on the site that held Melbury House
    // (Architects' Journal, 1998; Great Central Railway Society, Forward 194). LEFT OUT on purpose: "ten platforms" / "six
    // extra" (poorly sourced), Watkin's retirement as the cause, and that platforms 5 and 6 "completed" the plan. Photo:
    // Robin Webster, 28 January 2020, CC BY-SA 2.0.
    {
        id: 'platformsNotice', badge: '📜', tile: 'history', series: '7 of 12',
        doneKey: 'myb_notice_marylebone_platforms_2026_done', starts: new Date(2026, 11, 14), lastDay: '31 Jan 2027',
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
    // ── the interchange that never was — Chiltern platforms at West Hampstead (owner, 4 Dec 2026; calendar-
    // notices.js). After the platforms notice, for every member, 16 December 2026 to 31 January 2027. Sources: London
    // Transport Users Committee, "There's more to Chiltern than the Chilterns" (January 2001), paras 24–29 — Chiltern's
    // proposal, "single interchange connections to Luton and Gatwick Airports", "journey opportunities avoiding central
    // London interchange"; Wikipedia, "Stations in West Hampstead" (the 2003 scheme); London Assembly answer (2007:
    // deferred); Network Rail, West Midlands and Chilterns RUS (May 2011) §7.3.3.8 — "could potentially help to relieve
    // future congestion at London Marylebone", but "the high capital cost and the impact on passenger capacity at West
    // Hampstead ... a funded promoter for the scheme has currently not been found"; London TravelWatch (October 2011) §3.2
    // for Canary Wharf and the City. The benefits are the promoters' own case, which Network Rail's two lines confirm. LEFT
    // OUT on purpose: relief for Baker Street or the Metropolitan line, any passenger forecast, Chiltern's own commercial
    // motive, and that the idea is dead for good. Photo: London Less Travelled, 22 June 2021, CC BY 2.0.
    {
        id: 'westHampsteadNotice', badge: '📜', tile: 'history', series: '8 of 12',
        doneKey: 'myb_notice_west_hampstead_2026_done', starts: new Date(2026, 11, 16), lastDay: '31 Jan 2027',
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
    // ── the Baker Street bank job — the Lloyds Bank vault at 185 Baker Street, September 1971 (owner, 5 Dec
    // 2026). After the West Hampstead notice, for every member, 18 December 2026 to 31 January 2027.
    // NAMES NO ONE, as the Balcombe Street notice set. Sources: the National Archives, MEPO 26/418 ("Lloyds Bank, 185 Baker
    // Street ... between 10 and 13 September 1971"); Wikipedia, "Baker Street robbery" (the 40-foot tunnel from Le Sac under
    // the Chicken Inn; the radio amateur; police checked hundreds of banks, this one included; four men jailed in 1973). The
    // branch, at the corner of Marylebone Road in Berkeley Court, closed in 2025. LEFT OUT on purpose: any single figure for
    // what was taken (£150,000 to nearly £4m are given), the "D-Notice" and the royal or political secrets in the boxes
    // (disputed or dismissed), and the film's plot. Photo: Oxfordian Kissuth, September 2014, Geograph 4779257, CC BY-SA
    // 2.0.
    {
        id: 'bankJobNotice', badge: '📜', tile: 'history', series: '9 of 12',
        doneKey: 'myb_notice_baker_street_bank_2026_done', starts: new Date(2026, 11, 18), lastDay: '31 Jan 2027',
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
    // ── the founder of Chiltern Railways, Adrian Shooter CBE (owner, 5 Dec 2026). After
    // the bank job notice, for every member, 20 December 2026 to 31 January 2027. WHAT HE DID FOR CHILTERN only (owner): not
    // his garden railway, nor Vivarail. Sources: Wikipedia, "Adrian Shooter" and "M40 Trains" (director of the Chiltern
    // business from 1994 — Chiltern's own tribute says 1994 to 2011; the management buyout, M40 Trains, which took over on
    // 21 July 1996; the Class 168 Clubman, ordered in 1996, which Chiltern calls the first train ordered by a private
    // operator after privatisation); Railway Gazette, "First 20-year franchise" (2002: the SRA's first, tied to investment);
    // Railstaff and Railnews obituaries (passenger numbers doubled; died 13 December 2022, aged 74); Chiltern Railways press
    // release, 30 August 2022 (the bust beside platform 1, by Luke Perry). He was CBE (2010), never "Sir". LEFT OUT on
    // purpose: any passenger figure (no checked 1996 or 2011 number), "most punctual" (sourced for one four-week period in
    // 2010 only), Oxford (it opened after he retired), and the illness he died of. Photo: Mike Peel, 14 April 2024, CC BY-SA
    // 4.0.
    {
        id: 'shooterNotice', badge: '📜', tile: 'history', series: '10 of 12',
        doneKey: 'myb_notice_adrian_shooter_2026_done', starts: new Date(2026, 11, 20), lastDay: '31 Jan 2027',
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
    // ── Project Evergreen, Chiltern rebuilding its own railway, 1998–2016 (owner, 5 Dec 2026; calendar-
    // notices.js). After the Adrian Shooter notice, for every member, 22 December 2026 to 31 January 2027. Sources: Network
    // Rail, 15 January 2010 ("reinstated the double track that had been torn up by British Rail"; Evergreen 1 "completed in
    // 2002"); Wikipedia, "Chiltern Main Line" (singled in 1968; Princes Risborough–Bicester redoubled 1998, Bicester–Aynho
    // 2001–02); Railway Gazette, 1 February 2005 (two platforms "on the site of DMU servicing tracks", freed by a new depot
    // near Wembley) and 1 January 2007 (completed 12 December 2006); Wikipedia, "Chiltern Railways (1996–2026)" (100 mph
    // timetable from 5 September 2011); Network Rail, 26 October 2015 and 12 December 2016 (Oxford Parkway, then Oxford;
    // Chris Grayling: "the first new rail link between a major British city and the capital in 100 years"). The "twice the
    // size" notice (14 Dec) already says the two platforms took the station to six, so this one names them without repeating
    // it. LEFT OUT on purpose: every cost (the sources disagree, and the phases' figures overlap), journey times in minutes
    // (90, 92 and 94 are all given), and how it was paid for (largely private, but the Oxford stage was partly public
    // money). Photo: SP Smiler, December 2006, public domain.
    {
        id: 'evergreenNotice', badge: '📜', tile: 'history', series: '11 of 12',
        doneKey: 'myb_notice_project_evergreen_2026_done', starts: new Date(2026, 11, 22), lastDay: '31 Jan 2027',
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
    // ── Dickens and A Christmas Carol, written at 1 Devonshire Terrace, Marylebone (owner, 5 Dec 2026)
    //. After the Project Evergreen notice, for every member, Christmas Eve 2026 to 31 January 2027 —
    // the last of the twelve. Sources: English Heritage and London Remembers (1 Devonshire Terrace, 1839–1851, at the corner
    // of Marylebone Road and Marylebone High Street); Forster's Life and the Morgan Library ("only six weeks",
    // October–November 1843); Wikipedia, "A Christmas Carol" (published 19 December 1843, five shillings, the first 6,000
    // copies sold out by Christmas Eve); Hansard, 26 February 1957, and English Heritage (the house demolished in 1958);
    // London Remembers (the panel on Ferguson House, signed "Estcourt J Clack FRBS, 1960"). DISTANCE: about 1 km, 14
    // minutes' walk east along Marylebone Road by an OpenStreetMap walking route — so "about 15 minutes' walk", never
    // "beside" or "opposite" the station. LEFT OUT on purpose: what he earned (£230 and £137 are both given), the move-in
    // month (November or December 1839), and the other five books written there (he was often abroad). Photo: Lewis Clarke,
    // 9 August 2011, Geograph 2546540, CC BY-SA 2.0.
    {
        id: 'carolNotice', badge: '📜', tile: 'history', series: '12 of 12',
        doneKey: 'myb_notice_christmas_carol_2026_done', starts: new Date(2026, 11, 24), lastDay: '31 Jan 2027',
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
 * What App Notices keeps of the three retired notices about the new timetable (Sunday 13 December 2026): the timetable
 * notice, its countdown and the launch notice. Their code is gone; the records are corrected on every load for the 180
 * days a device lists them, so remove them from mid-June 2027. Words that stay true after the day (never "today", "soon"
 * or a count of days), a title each, and a body that says where the closed Trains page's replacement is (21 Dec 2026:
 * moved here from timetable-notice-words.js, a module every Calendar open fetched for these three records alone).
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
 * What App Notices keeps of the FIRST New link notice (retired). Still revised on every load, because a device that
 * archived it keeps the record for 180 days. It says nothing about whether anything is decided, which would go stale; the
 * page itself says where things stand. Its route names the drawer pill by its label (`NAV_PAGES`, nav-destinations.js —
 * "🔁 New CEA Link"), which notice-words.test.mjs holds it to.
 */
const NEWLINK_RECORD = {
    id: 'newlink-2026', section: 'New CEA Link', date: '9 Nov 2026',
    title: 'See the three proposals for the new link',
    body: 'The three proposals for the new link, which starts in January 2027, are on the New CEA Link page — open it '
        + 'from the menu: ☰\u00a0then 🔁\u00a0New\u00a0CEA\u00a0Link.',
};

/**
 * What App Notices keeps of the "starts soon" vote notice (retired, replaced by "vote now"). Its code is gone; this
 * record stays because a device that archived it keeps it for 180 days, and it is corrected on every load. It never said "starts soon" (the notice's title did): it says what to do BEFORE the vote, which stays true.
 */
const NEWLINK_VOTE_RECORD = {
    id: 'newlink-vote-2026', section: 'New CEA Link', date: '26 Nov 2026',
    title: 'Before the vote on the new link',
    body: 'Before the vote on which of the three proposals goes forward, each one is on the New CEA Link page — open it '
        + 'from the menu: ☰\u00a0then 🔁\u00a0New\u00a0CEA\u00a0Link.',
};

/**
 * What App Notices keeps of the "vote now" notice (owner decision; retired, replaced by the result). Listed for 180 days,
 * long after the vote has closed, so it never says "now" or "soon": it says when voting opened, what it chose and where to
 * look, which stay true — not how to vote, nor whose email told staff how. Revised on every load, as the earlier New link
 * records are.
 */
const NEWLINK_VOTE_OPEN_RECORD = {
    id: 'newlink-vote-open-2026', section: 'New CEA Link', date: '4 Dec 2026',
    title: 'Voting on the new CEA link',
    body: 'Voting on which of the three proposals becomes the new link opened on 4\u00a0December 2026, and Balanced V6 '
        + 'was chosen on 8\u00a0December. Each proposal is on the New CEA Link page — open it from the menu: '
        + '☰\u00a0then 🔁\u00a0New\u00a0CEA\u00a0Link.',
};

/**
 * Words put right in App Notices on every load (`reviseArchivedNotice`): the retired notices above, and three live ones
 * whose first words went out of date (when Marylebone opened, where the 👥 Team button is, the two links added to Travel).
 */
export const REVISED_RECORDS = Object.freeze([
    TIMETABLE_SOON_RECORD, TIMETABLE_COUNTDOWN_RECORD, TIMETABLE_LAUNCH_RECORD, NEWLINK_RECORD, NEWLINK_VOTE_RECORD, NEWLINK_VOTE_OPEN_RECORD,
    ...CALENDAR_NOTICES.map(n => n.record).filter(r => ['great-central-2026', 'team-view-2026', 'train-sites-2026'].includes(r.id)),
]);
