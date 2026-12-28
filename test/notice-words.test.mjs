// @lane unit
// @ts-nocheck
/**
 * notice-words.test.mjs — WHAT EVERY ONE-TIME NOTICE SAYS: the house rules asked of each one on every page, the facts each
 * rests on, and the names it borrows from the page it points at.
 *
 * A NEW NOTICE JOINS "every notice" BY BEING IN ITS LIST. Give it a row in `SAYS` when it states a fact somebody could
 * get wrong by rewording it: what it must go on saying, and what its sources do not carry.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import '../test-fixtures/firebase-in-node.mjs';
import { CALENDAR_NOTICES, REVISED_RECORDS } from '../calendar-notice-list.js';
import { NOTICE_HPP_KEY } from '../paycalc-migrations.js';
import { HPP_FRACTION } from '../paycalc-calc.js';
import { noticeCardHtml, runsOf } from '../notice-card.js';
import { installNoticeFor } from '../install-notice.js';
import { READ_AGAIN_IDS } from '../notice-archive.js';
import { SECTION_MODS, NAV_PAGES } from '../nav-destinations.js';
import { CHOSEN, STARTS, PREFERENCE_LAST_DAY, chosenProposal } from '../newlink-config.js';
import { NOTICE_FLAGS } from '../e2e/notice-flags.js';
import { formatDayMonthYear } from '../date-format.js';
import { readable } from '../test-fixtures/notice-page.mjs';

const { LEAVE_NOTICE } = await import('../admin-notice.js');   // after firebase-in-node.mjs has run
const { PREMIUM_NOTICE } = await import('../paycalc-notice.js');

const ROOT = new URL('../', import.meta.url);
const read = file => readFileSync(new URL(file, ROOT), 'utf8');

/** The install notice, as each browser and each member meets it. */
const INSTALLS = ['prompt', 'ios', 'menu'].flatMap(how => [true, false].flatMap(pay => [null, { pay: true }, { pay: false }].map(old => ({ how, pay, old }))));
const INSTALL = CALENDAR_NOTICES.find(n => n.record.id === 'install-app-2026');
/** Every notice, on every page, as it can be shown. */
const LISTS = { 'calendar-notice-list.js': CALENDAR_NOTICES, 'admin-notice.js': [LEAVE_NOTICE], 'paycalc-notice.js': [PREMIUM_NOTICE] };
const EVERY = Object.values(LISTS).flat();
/** …and each time it runs: a second run is the same notice on its own dates and flag. */
const RUNS = EVERY.flatMap(runsOf);
const SHOWN = [...EVERY.filter(n => n !== INSTALL), ...INSTALLS.map(m => ({ ...INSTALL, ...installNoticeFor(INSTALL, m) }))];
const card = id => noticeCardHtml(CALENDAR_NOTICES.find(n => n.record.id === id));
const DAY = /^\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4}$/;
const pill = id => NAV_PAGES.find(p => p.id === id);

describe('every notice', () => {
    test('has an id, a flag and a record of its own, a posting day that is its first, and an end it can read', () => {
        for (const [of, key] of [[EVERY, n => n.id], [RUNS, n => n.doneKey], [EVERY, n => `${n.record.id}, ${n.badge}`]]) {
            const all = of.map(key).filter(k => k !== 'hpp_2526_2, 💷');   // the premium ask is one record on two pages
            assert.equal(new Set(all).size, all.length, all.join(' '));
        }
        for (const n of RUNS) {
            assert.match(n.record.date, DAY, n.id); assert.match(n.lastDay, DAY, n.id);
            assert.equal(new Date(n.starts).setHours(0, 0), new Date(n.record.date).getTime(), `${n.id}: posted the day it starts`);
            assert.ok(new Date(n.lastDay) >= new Date(n.record.date), n.id);
            assert.equal(formatDayMonthYear(new Date(n.record.date)), readable(noticeCardHtml(n)).match(/Posted (\d+ \w+ \d{4})/)?.[1], n.id);
        }
    });
    test('is calm, in curly quotes, and offers one answer: no exclamation mark, no "Not now"', () => {
        for (const n of SHOWN) {
            const text = `${readable(noticeCardHtml(n))} ${n.record.title} ${n.record.body}`;
            assert.doesNotMatch(text, /!|\w'\w|Not now/, n.id);
            assert.doesNotMatch(text, /undefined|null|\bNaN\b/, n.id);
        }
    });
    test('files words that stay true for 180 days', () => {
        for (const n of [...SHOWN.map(x => x.record), ...REVISED_RECORDS]) {
            assert.doesNotMatch(`${n.title} ${n.body}`, /\btoday\b(?!’s| —)|\bsoon\b|\btomorrow\b|\bthis (week|month)\b|\banniversary\b|\byears? ago\b|\bstarts on\b|\blast (january|month|year)\b/i, n.id);
            assert.ok(n.body.length > 40, n.id);
        }
    });
    test('files under a section App Notices has a colour for', () => {
        const css = read('shared-cards.css');
        for (const { section } of EVERY.map(n => n.record)) {
            if (section === 'General') continue;   // deliberately neutral
            const mod = SECTION_MODS[section];
            assert.ok(mod, section);
            assert.match(css, new RegExp(`\\.notices-item-section--${mod}(?![\\w-])[^{}]*\\{[^}]*color:`), section);
        }
    });
    test('links to a page the app has, or to a safe address outside it, in a new tab', () => {
        let inside = 0, outside = 0;
        for (const n of SHOWN) for (const [tag, href] of noticeCardHtml(n).matchAll(/<a href="([^"]+)"[^>]*>/g)) {
            if (/^https:\/\//.test(href)) { outside++; assert.match(tag, /target="_blank" rel="noopener"/, `${n.id}: ${href}`); continue; }
            inside++;
            assert.doesNotMatch(tag, /target=/, `${n.id}: ${href}`);
            assert.ok(existsSync(new URL(href.split(/[?#]/)[0], ROOT)), `${n.id}: ${href}`);
        }
        assert.ok(inside > 2 && outside > 20, 'premise: both kinds are read');
    });
    test('names a menu route as the drawer labels it', () => {
        const labels = NAV_PAGES.map(p => p.label);
        const routes = [...SHOWN.flatMap(n => [readable(noticeCardHtml(n)), n.record.body]), ...REVISED_RECORDS.map(r => r.body)]
            .flatMap(t => [...t.replace(/\u00a0/g, ' ').matchAll(/☰ then ([^.<),]+)/g)].map(m => m[1].trim()));
        assert.ok(routes.length > 5, 'premise: some do');
        for (const route of routes) assert.ok(labels.includes(route), `"☰ then ${route}" names no pill in the drawer`);
    });
    test('has a clean-up date beside it (`@removeAfter`, which fails the suite when it comes)', () => {
        for (const [file, list] of Object.entries(LISTS)) {
            const src = read(file);
            for (const n of list) {
                const above = src.slice(0, src.indexOf(`id: '${n.id}'`));
                const tag = /@removeAfter (\d{4}-\d\d-\d\d)/.exec(above.slice(above.lastIndexOf('@removeAfter')))?.[1];
                // The history series goes together, so its one tag counts from the last of the twelve.
                const posted = runsOf(n.series ? list.filter(x => x.series).at(-1) : n).at(-1);
                const days = Math.round((new Date(tag) - new Date(posted.record.date)) / 86_400_000);
                assert.equal(days, 180, `${n.id}: ${tag}`);
            }
        }
    });
    // A notice opens over the page 1.5 seconds in, so a browser test that does not mark it done is racing it.
    test('is marked done by the browser suites, and no notice that has gone is', () => {
        assert.deepEqual(RUNS.map(n => n.doneKey).filter(k => !NOTICE_FLAGS.includes(k)), []);
        // …bar the Links Selector's ? panel, which opens itself on a first visit and is no notice.
        assert.deepEqual(NOTICE_FLAGS.filter(k => !RUNS.some(n => n.doneKey === k)), ['myb_links_selector_welcome_seen']);
        const helpers = read('e2e/helpers.js');
        const seeders = ['seedSession', 'seedSessionOnce', 'seedMember', 'seedMemberSession', 'seedCalendarMember'];
        for (const [fn, hands] of [['seedDevice', '[...NOTICE_FLAGS]'], ['suppressCalendarNotices', '[...CALENDAR_NOTICE_FLAGS]'], ...seeders.map(fn => [fn, 'return seedDevice(page, {'])]) {
            const from = helpers.indexOf(`function ${fn}(`);
            assert.ok(from >= 0 && helpers.slice(from, helpers.indexOf('\n\n', from)).includes(hands), `${fn} must hand its init script the notices' flags: ${hands}`);
        }
        for (const file of ['e2e/visual-harness.js', 'e2e/calendar-access.spec.js', 'e2e/signed-in.spec.js']) assert.ok(read(file).includes('[...NOTICE_FLAGS'), file);
    });
    test('can be read again only if it neither acts nor dates', () => {
        const again = CALENDAR_NOTICES.filter(n => READ_AGAIN_IDS.includes(n.record.id));
        assert.equal(again.length, READ_AGAIN_IDS.length, 'the drawer offers a notice this page does not hold');
        assert.deepEqual(CALENDAR_NOTICES.filter(n => !again.includes(n)).map(n => n.record.id),
            ['christmas-2026', 'new-year-2027', 'train-sites-2026', 'install-app-2026', 'newlink-week-2026', 'hpp_2526_2']);
    });
});

describe('every photo', () => {
    const credits = read('images/notices/CREDITS.md'), shown = CALENDAR_NOTICES.filter(n => n.photo);
    test('one to each history notice, and to no other', () => assert.deepEqual(shown, CALENDAR_NOTICES.filter(n => n.tile === 'history')));
    for (const { id, photo } of shown) {
        test(`${id}: the app's own small WebP, its real size, described, credited to its page and recorded with its licence`, () => {
            const bytes = readFileSync(new URL(`images/notices/${photo.src}`, ROOT));
            assert.deepEqual([bytes.toString('latin1', 0, 4), bytes.toString('latin1', 8, 16)], ['RIFF', 'WEBPVP8 '], 'a simple lossy WebP');
            assert.ok(bytes.length < 80_000, `${bytes.length} bytes`);
            assert.deepEqual([bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff], [photo.width, photo.height]);
            assert.ok(photo.alt.length > 30, 'its words describe it');
            assert.match(photo.credit.place, /, (about )?\d{4}$/, 'the photo says where and when');
            assert.match(photo.credit.from, /^https:\/\/(commons\.wikimedia\.org\/wiki\/File:|www\.geograph\.org\.uk\/photo\/\d+$)/);
            const kept = credits.slice(credits.indexOf(`## ${photo.src}`)).split(/\n## /)[0];
            assert.ok(kept.startsWith(`## ${photo.src}`), 'CREDITS.md has a section for it');
            const licence = photo.credit.licence ?? photo.credit.by;
            assert.match(licence, /^(CC BY(-SA)? \d\.\d|public domain)$/);
            assert.match(kept, new RegExp(`\\*\\*Licence:\\*\\*[^\\n]*${licence.replace(/[.]/g, '\\.')}`));
        });
    }
    test('the viewer that shows one whole is on the Calendar once, with the standard ✕', () => {
        assert.equal(read('index.html').split('<div id="photoViewerLb" class="lb-overlay photo-viewer" role="dialog" aria-label="Photo" aria-modal="true">').length, 2);
        assert.match(read('index.html'), /<button id="photoViewerClose" class="lb-close" type="button" aria-label="Close">✕<\/button>/);
    });
});

/** What a notice must go on saying, as a reader meets it, and what its sources do not carry (each entry's own comment gives them). */
const SAYS = {
    'christmas-2026': [[/nearly everyone is trying to get somewhere that matters to them/, /Nearly two thousand years ago, Seneca wrote that wherever there is a human being, there is a chance for kindness\. Happy Christmas$/], /notice-actions|Gareth|the admin/],
    'new-year-2027': [[/Bristol ran about ten minutes behind London\./, /in 1880 the law followed/, /Every departure on the board is a promise that someone, somewhere, will be met\./, /Happy New Year$/], /\btonight\b|Corn Exchange/i],
    'valentines-2027': [[/In March 1969 Mike McCartney’s train broke down on the way to Marylebone Town Hall, a few minutes’ walk from our station\. He was best man to his brother Paul, who was marrying Linda Eastman\./, /“No,” said Paul\. “We’ve been waiting for you\.”/, /nobody else was Mike\./, /May there always be somebody waiting for you\. Happy Valentine’s Day$/], /\b(?:partner|wife|husband|couple|marriage)\b|British Rail/i],
    'balcombe-street-2026': [[/On 6 December 1975, four IRA gunmen .* 22b Balcombe Street, beside Marylebone station, .* hostage\./, /millions watched the stand-off on television\./, /on 12 December, and the couple were freed\./], /Matthews|O’Connell|Duggan|Butler|Doherty|today/],
    'great-central-2026': [[/Marylebone opened in 1899 as the London end of the Great Central/, /Its trains beyond Aylesbury stopped in the Beeching cuts, on 3 September 1966\./], /built in 1899/],
    'beatles-2026': [[/The opening of A Hard Day’s Night, the Beatles running from screaming fans to catch a train, was filmed here on Sundays in April 1964, while the station was closed\./, /The chase alongside a long brick wall is Boston Place, the street beside the station\./], /\b(?:5|12)(?:th)? April\b/],
    'watkins-tower-2026': [[/Sir Edward Watkin, the railway chairman behind the line into Marylebone, began a tower at Wembley Park in the 1890s to outdo the Eiffel Tower\./, /Only its first stage, about 47 metres high, was built\./, /blown up by 1907\./, /Wembley Stadium was built on the site in 1923\. Our trains have stopped nearby since 1906, at the station first called Wembley Hill\./], /\b(?:358|366|1,?175|1,?200)\b|\b(?:in|from) 1904\b/],
    'marylebone-closure-2026': [[/In March 1984 British Rail announced plans to close Marylebone and the lines into it from Harrow and Northolt\./, /Studies looked at turning the line into a road for coaches, with the station as a coach terminal\./, /Passengers, councils and MPs fought it for two years\. On 30 April 1986 the plan was dropped/], /Network ?SouthEast|NSE|notices? (were )?posted|Chris Green|saved by/],
    'marylebone-revamp-2026': [[/After the reprieve the Chiltern line was rebuilt as a whole, track, signals and trains together\./, /A new signal box at Marylebone took over in 1990\./, /today’s platforms 2 and 3 were built on the old cab road down the middle of the station/, /From 1991 new Class 165 Turbo trains replaced the 1960s diesels\./, /Two of the original platforms and one of the three roof spans came down, their land later sold for offices/], /£|\bmillion\b|help pay/],
    'marylebone-platforms-2026': [[/Marylebone opened in 1899 with half the platforms the Great Central planned\./, /nearly four times its estimate, so only four of eight were built/, /Offices later filled the spare land, and the round building beyond platforms 5 and 6 stands there today\./, /Those two platforms, added in 2006 on old sidings, bring the total to six\./], /\bten\b|six extra|Watkin|complet/i],
    'west-hampstead-2026': [[/Our trains pass West Hampstead’s Jubilee, Thameslink and Overground stations without stopping\./, /In 2001 and 2003 Chiltern proposed platforms there, putting Canary Wharf, the City, Gatwick and Luton one change away, avoiding central London\./, /It was deferred in 2007\. In 2011 Network Rail said it could relieve Marylebone, but given its cost, and more crowding at an already busy Jubilee line station, no backer was found\./], /Baker Street|Metropolitan|passengers a (day|year)|profit|never will/],
    'baker-street-bank-2026': [[/One weekend in September 1971, a gang tunnelled about 40 feet from a leather-goods shop, under a restaurant, into the vault of the Lloyds Bank on the corner of Baker Street and Marylebone Road, near the station\./, /A radio amateur overheard their walkie-talkies and told the police, who checked hundreds of banks, that one included, and missed it\. Four men were jailed; what was taken has never been known\. The story inspired the 2008 film The Bank Job\./], /Wolfe|Stephens?|Tucker|Gavin|Rowlands?|D-Notice|Princess|Margaret|royal|minister|£|\d+ million/i],
    'adrian-shooter-2026': [[/Adrian Shooter took charge of Chiltern in 1994, and in July 1996 led the managers who took it over from British Rail\. Its Clubman trains, ordered that year, were the first new trains ordered after privatisation\./, /He won Chiltern a 20-year franchise in return for rebuilding the line, and passenger numbers doubled\. He retired in 2011\. His bust beside platform 1 was unveiled in August 2022, months before he died\./], /\bSir\b|Darjeeling|garden|Beeches|Vivarail|Oxford|punctual|million|motor neurone/i],
    'project-evergreen-2026': [[/From 1998 to 2002 it put back the second track between Princes Risborough and Aynho Junction, which British Rail had cut to a single line in 1968\./, /In 2006 it added platforms 5 and 6 at Marylebone, on old train-servicing sidings\. From 2011 trains ran at 100 mph, and in 2016 Chiltern reached Oxford, billed as the first new rail link between a major British city and London in 100 years\./], /£|\d+ million|\bminutes\b|six platforms|taxpayer/i],
    'christmas-carol-2026': [[/Charles Dickens wrote A Christmas Carol in about six weeks in late 1843, at his house on the corner of Marylebone Road and Marylebone High Street, about 15 minutes’ walk from the station\./, /Published on 19 December, its 6,000 copies sold out by Christmas Eve\. The house came down in 1958; a stone panel on the building there today shows Dickens with Scrooge and his other characters\./], /£|opposite|beside the station|next to the station/i],
    'team-view-2026': [[/👥 Team, in the bar at the foot of your calendar,/, /📅 Month brings your calendar back/, /Open Team Week View →$/], /above your calendar|resting/],
    'links-selector-2026': [[/the week you’d start on/, /Who starts on which week is decided later, so try a few\./, /Your own roster stays as it is\./], /\bline\b/i],
};
describe('the facts each one rests on', () => {
    for (const [id, [says, never]] of Object.entries(SAYS)) test(id, () => {
        const html = card(id), text = readable(html);
        for (const said of says) assert.match(text, said);
        assert.doesNotMatch(html, never, 'a claim its sources do not carry');
    });
    test('the siege names nobody: every capital is a place, a month, the start of a sentence or the programme', () => {
        const { words } = CALENDAR_NOTICES.find(n => n.record.id === 'balcombe-street-2026');
        const known = ['After', 'Balcombe', 'December', 'History', 'Listen', 'London', 'Marylebone', 'On', 'Police', 'Street', 'Witness'];
        assert.deepEqual([...new Set(readable(words.join(' ')).match(/\b[A-Z][a-z]+\b/g))].filter(w => !known.includes(w)), []);
    });
});

describe('the words a notice borrows from where it points', () => {
    test('the preferred-week notice: the chosen design, the month it starts, the day the Links Selector asks until, and no vote', () => {
        const notice = CALENDAR_NOTICES.find(n => n.record.id === 'newlink-week-2026'), text = readable(noticeCardHtml(notice));
        const [y, mo] = STARTS.split('-').map(Number), last = new Date(`${PREFERENCE_LAST_DAY}T12:00`);
        assert.match(text, new RegExp(`Your preferred week on ${CHOSEN} `));
        assert.match(text, new RegExp(`${CHOSEN} is the new CEA link from ${new Date(y, mo - 1, 1).toLocaleString('en-GB', { month: 'long' })} ${y}\\. Until then, you work today’s link\\.`));
        const day = last.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '');
        assert.ok(text.includes(`Please email Resources with your preferred week by ${day}.`));
        assert.equal(new Date(notice.lastDay).toDateString(), last.toDateString(), 'its last day is the last day to ask');
        assert.equal(notice.go.href, `./newlink.html?weeks=${chosenProposal().code}`);
        assert.doesNotMatch(text, /\bvot(?:e|ed|ing)\b|ballot|\bwon\b|\bwinner\b|\badmin\b|\bnothing is decided\b|\bto be (?:decided|chosen)\b|Level Crossing|Middle Ground/i);
        assert.ok(notice.record.body.startsWith(`${CHOSEN} was chosen`));
    });
    test('the Travel notice, and its place in App Notices, names both ways in: the bar\'s button and the menu', () => {
        const { words, record } = CALENDAR_NOTICES.find(n => n.id === 'trainSitesNotice');
        assert.match(read('index.html'), /id="travelBtn"[^>]*><span class="btn-ico" aria-hidden="true">🚆<\/span> Travel<\/button>/);
        for (const said of [readable(words[0]), record.body]) assert.match(said, /Travel, in the bar at the foot of your calendar, (?:or|and) from (?:the menu \()?☰\)?, under Travel/);
    });
    test('the Links Selector notice says what that page says', () => {
        assert.match(read('links-selector-tips.js'), /Who starts on which week is decided later/);
        assert.equal(CALENDAR_NOTICES.find(n => n.id === 'selectorNotice').go.href, pill('selector').url);
    });
    test('a page\'s notice wears that page\'s tile', () => {
        for (const [id, page] of [['newlinkNotice', 'newlink'], ['selectorNotice', 'selector'], ['premiumNotice', 'paycalc'], ['hppNotice', 'paycalc'], ['leaveNotice', 'admin']]) {
            assert.ok(pill(page).label.startsWith(EVERY.find(n => n.id === id).badge), id);
        }
    });
    test('the premium ask is one ask: one place in App Notices, one title, one flag between the Calendar and the Pay page, and a card it can open', () => {
        const short = CALENDAR_NOTICES.find(n => n.id === 'premiumNotice');
        const same = n => [n.record.id, n.record.section, n.record.date, n.record.title, n.title, n.lastDay];   // the Pay page's says a little more
        assert.deepEqual(same(short), same(PREMIUM_NOTICE));
        assert.deepEqual(short.words, PREMIUM_NOTICE.words, 'one set of words, on both pages');
        // How far out a rough estimate is: £1,500 left in is £115, which is not "a little" (owner decision).
        const each = `about £${Math.round(HPP_FRACTION * 100)} for every £100 of that`;
        for (const said of [short.words[0], short.record.body, PREMIUM_NOTICE.record.body]) assert.ok(said.includes(`by ${each}`) && !/a little/.test(said), said);
        // The payslip it draws is the one the card's box asks about, and marks the line the box is named after.
        assert.match(short.words[1], /<span>16&nbsp;January&nbsp;2026<\/span>[\s\S]*payslip-peek-line"><span>Holiday Pay Premium<\/span>/);
        assert.match(read('paycalc-hpp-view.js'), /label: `Holiday Pay Premium on \$\{on\}`/);
        assert.equal(short.alsoAnswers, NOTICE_HPP_KEY);
        assert.equal(short.go.href, './paycalc.html#hppCard');
        assert.match(read('paycalc-app.js'), /openCardNamedByHash\('hppCard', 'hppCardBody', 'hppCardToggle', premiumBoxWaiting\);/);
    });
});

describe('the install notice, on every browser', () => {
    const say = m => readable(noticeCardHtml({ ...INSTALL, ...installNoticeFor(INSTALL, m) }));
    const filed = m => installNoticeFor(INSTALL, m).record.body;
    test('one tap where the browser offers it; else the way there, and what to do if it is there already', () => {
        assert.match(say({ how: 'prompt', pay: true, old: null }), /cleared\. Install the app$/);
        assert.match(say({ how: 'menu', pay: true, old: null }), /Open your browser’s menu\. Look for Install or Add to Home screen\. Already on your home screen\? Open it from there instead\.$/);
    });
    test('an iPhone: where Share is, Safari first, where notifications work, and what stays behind', () => {
        const ios = say({ how: 'ios', pay: true, old: null });
        for (const said of [/Tap Share — on iOS 26 or later, it is under •••\. Tap Add to Home Screen\. Already there\? Open it from your home screen: notifications work only there\./,
            /From an email or a chat\? Open it in Safari first: those apps cannot add it\./,
            /keeps its own storage: you sign in there once, and Pay Calculator figures saved in this browser stay behind — copy them first with 💾 Move Your Pay Data on the Pay page\.$/]) assert.match(ios, said);
        assert.match(read('paycalc.html'), /Move Your Pay Data/);
        for (const how of ['menu', 'prompt']) assert.doesNotMatch(say({ how, pay: true, old: null }) + filed({ how, pay: true, old: null }), /•••|Safari|sign in there once/, `Android shares one storage: ${how}`);
    });
    // The opposite was true on an iPhone: figures already saved stay in the browser, which clears them.
    test('the promise is about what is saved in the installed app, and only for a member with a Pay page', () => {
        for (const m of INSTALLS) {
            const both = say(m) + filed(m);
            assert.doesNotMatch(both, /your saved pay figures are/i);
            assert.equal(/pay figures you save in the home screen app are far less likely to be cleared/.test(filed(m)), m.pay);
            if (!m.pay) assert.doesNotMatch(both, /\bpay\b/i, JSON.stringify(m));
        }
    });
    test('through the old address: that first, and saving the figures left there BEFORE the old app is deleted', () => {
        const left = say({ how: 'ios', pay: true, old: { pay: true } });
        assert.match(left, /You came in through the old address, which closes on Thursday 31 December\..*Are your Pay Calculator figures still at the old address\? Open it and tap Save my pay figures by 31 December, before you delete the old app\./);
        // Somebody who restored them and comes in that way again, by habit, was told they had not moved.
        assert.doesNotMatch(left, /haven’t moved/, 'the page cannot know that');
        assert.doesNotMatch(left, /copy them first/, 'the figures are told of once');
        for (const m of [{ how: 'ios', pay: true, old: { pay: false } }, { how: 'ios', pay: false, old: { pay: true } }]) assert.doesNotMatch(say(m), /Save my pay figures/);
    });
    test('App Notices keeps whole sentences, on every route', () => {
        const LEAD = 'The roster works better from your phone’s home screen than from its web address: it opens in one tap and fills the screen';
        const KEPT = ', and the pay figures you save in the home screen app are far less likely to be cleared. ';
        const MENU = 'pen your browser’s menu and look for Install or Add to Home screen.';
        const IOS = 'Tap your browser’s Share button, then Add to Home Screen — on iOS 26 or later, Share is under •••. '
            + 'Opened the roster from an email or a chat? Open it in Safari first. The home screen app keeps its own storage, so you sign in there once.';
        const MOVE = ' Pay Calculator figures saved in the browser do not move across by themselves — copy any first with Move Your Pay Data on the Pay page.';
        for (const [how, pay, body] of [['ios', true, LEAD + KEPT + IOS + MOVE], ['menu', true, `${LEAD}${KEPT}O${MENU}`], ['prompt', true, `${LEAD}${KEPT}To add it later, o${MENU}`],
            ['ios', false, `${LEAD}. ${IOS}`], ['menu', false, `${LEAD}. O${MENU}`]]) assert.equal(filed({ how, pay, old: null }), body, `${how}, ${pay}`);
    });
});

test('no notice is written into a page: every one is a row, and its card is built when it opens', () => {
    for (const file of readdirSync(ROOT).filter(f => f.endsWith('.html'))) assert.doesNotMatch(read(file), /id="\w+Notice(Lb|Content)"/, file);
});
