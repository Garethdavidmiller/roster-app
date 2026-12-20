// @lane hygiene
/**
 * trains-journey.test.mjs — "Aylesbury, after 17:15": the Trains page's one lookup, read and answered.
 * Run with: node scripts/run-tests.mjs test/trains-journey.test.mjs   (no mocks; part of test:hygiene)
 *
 * The pure half (trains-question.js, trains-journey.js and trains-render-journey.js → `renderJourney`) on the REAL timetables, so a
 * regenerated `trains-data.js` that changes an answer fails here with the train named. The wiring — the box,
 * the day tabs, the clock — is e2e/trains.spec.js → "Find a train".
 *
 * The guards that matter most, each proven by deleting or inverting its line (scripts/mutate.mjs):
 *   - the time filter: a train that leaves before the time asked is never the answer;
 *   - the timetable switch: a date from 13 December is answered from the new timetable, and the day after the
 *     last train of the old one from the new one too;
 *   - the alternatives: the next two trains, in the order they leave, after the first;
 *   - leave by, arrive by, or either (external review, v27.70): "departing before 17:15" leaves by 17:15, "get to London at
 *     9am" arrives by 09:00, and a bare "before 17:15" is answered as arriving by with both readings offered as chips.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { parseQuestion, questionText, findStation } from '../trains-question.js';
import { journey, dayDate, journeyDate, journeyDateAt, dayWord, timetableOn, legs, viaMatters, railwayDateAsked, dayKindOf, dayKindAsked, isoDate, addDays, christmasTrain, runsIntoChristmas } from '../trains-journey.js';
import { holidayOf } from '../trains-service-day.js';
import { CONFIG, getBankHolidays } from '../roster-data.js';
import { renderJourney, renderChoice, renderNoStation, renderWhichStation, timeHint, DAY_WORDS, NO_TRAINS_CHRISTMAS } from '../trains-render-journey.js';
import { londonNow, railwayToday, serviceMinutes } from '../trains-change.js';
import { lookupAnswer, followsClock, renderOverview, phase } from '../trains-cards.js';
import { domFrom, installDom } from './fake-dom.mjs';
import { busiestStations } from '../trains-station-search.js';
import { TIMETABLES, STATIONS, DEC_VALID_UNTIL, LEAF_FALL, TIMETABLE_DATES as dates } from '../trains-data.js';

/** A local date at midday, as the page makes them. @param {number} m 1–12 @param {number} d */
const day = (m, d, y = 2026) => new Date(y, m - 1, d, 12);
/** @param {string} crs @param {string|null} at @param {Date} date */
const ask = (crs, at, date) => journey({ crs, at, date, timetables: TIMETABLES, dates });
const deps = (/** @type {{ dep: string }[]} */ ts) => ts.map(t => t.dep);
/** A line's place and time, as `parseQuestion` reads them with no clock. @param {string} text */
const placeAndTime = (text) => { const { place, timeText, time } = parseQuestion(text); return { place, timeText, time }; };
/**
 * The trains leaving Marylebone at or after `from` that stop at `crs` on `date`, in the order they leave.
 * @param {import('../trains-change.js').TrainRow[]} rows @param {string} crs @param {Date} date @param {string} from
 */
const departures = (rows, crs, date, from) => legs(rows, crs, date, 'out').filter(t => serviceMinutes(/** @type {string} */ (t.dep)) >= serviceMinutes(from))
    .sort((a, b) => serviceMinutes(/** @type {string} */ (a.dep)) - serviceMinutes(/** @type {string} */ (b.dep)));
/** Tags out, entities in: the words a reader sees. @param {string} html */
const words = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

describe('parseQuestion — a place and a time typed as one line', () => {
    test('the owner\'s example and its variants', () => {
        assert.deepEqual(placeAndTime('Aylesbury, after 17:15'), { place: 'Aylesbury', timeText: '17:15', time: '17:15' });
        assert.deepEqual(placeAndTime('aylesbury 5.15pm'), { place: 'aylesbury', timeText: '5.15pm', time: '17:15' });
        assert.deepEqual(placeAndTime('High Wycombe'), { place: 'High Wycombe', timeText: '', time: null });
        assert.deepEqual(placeAndTime('Aylesbury'), { place: 'Aylesbury', timeText: '', time: null });
    });

    test('a time alone is a time, read by the time box\'s own parser', () => {
        for (const [typed, time] of [['17:15', '17:15'], ['1715', '17:15'], ['5.15pm', '17:15'], ['5.15 pm', '17:15'], ['515', '05:15'], ['12am', '00:00']]) {
            assert.deepEqual(placeAndTime(typed), { place: '', timeText: typed, time }, typed);
        }
        // Never a guess: a bare hour is no time, as it never was.
        assert.deepEqual(placeAndTime('5'), { place: '', timeText: '5', time: null });
    });

    test('the joining words go from either end of the place, never from inside it', () => {
        assert.equal(placeAndTime('after 5 pm to wycombe').place, 'wycombe');
        assert.equal(placeAndTime('after 5 pm to wycombe').time, '17:00');
        assert.equal(placeAndTime('to Harrow on the Hill at 9am').place, 'Harrow on the Hill');
        assert.equal(placeAndTime('17:15 to Gerrards Cross').place, 'Gerrards Cross');
        assert.equal(placeAndTime('Chalfont and Latimer, from 0800').place, 'Chalfont and Latimer');
        assert.equal(placeAndTime('   ').place, '');
    });

    test('a station with a time that is not one keeps the station and says the time is unread', () => {
        assert.deepEqual(placeAndTime('aylesbury 25:00'), { place: 'aylesbury', timeText: '25:00', time: null });
        assert.deepEqual(placeAndTime('aylesbury 5'), { place: 'aylesbury', timeText: '5', time: null });
    });
});

describe('findStation — the Stations tab\'s own search', () => {
    test('its short forms, codes and partial names find the station', () => {
        for (const [typed, crs] of [['gerrards x', 'GER'], ['moor st', 'BMO'], ['HWY', 'HWY'], ['wycombe', 'HWY'], ['aylesbury', 'AYS'],
            ['stratford-upon-avon parkway', 'STY'], ['GERRARDS CROSS!', 'GER']]) {
            assert.equal(findStation(typed, STATIONS).crs, crs, typed);
        }
        assert.deepEqual(findStation('aylesbury', STATIONS).others, ['AVP'], 'the other Aylesbury is offered');
    });

    test('an unknown station is not guessed: it is not found, with the closest the search knows', () => {
        const slip = findStation('aylsbury', STATIONS);
        assert.equal(slip.crs, null);
        assert.ok(slip.closest.includes('AYS'), `closest: ${slip.closest}`);
        assert.deepEqual(findStation('zzzz', STATIONS), { crs: null, others: [], closest: [] });
        assert.equal(findStation('marylebone', STATIONS).crs, null, 'every train starts at Marylebone; it is never the destination');
    });

    test('a town with two stations is asked, never chosen — the same on either timetable', () => {
        for (const prefer of [busiestStations(TIMETABLES.now.SX.dep, Infinity), busiestStations(TIMETABLES.dec.SX.dep, Infinity)]) {
            assert.deepEqual(findStation('bicester', STATIONS, prefer), { crs: null, others: [], closest: [], which: ['BCS', 'BIT'], town: 'bicester' });
            assert.deepEqual(findStation('Bicester please', STATIONS, prefer).which, ['BCS', 'BIT']);
            assert.equal(findStation('Bicester North', STATIONS, prefer).crs, 'BCS', 'a station named in full is that station');
            assert.equal(findStation('aylesbury', STATIONS, prefer).crs, 'AYS', 'a town that is a station\'s whole name is that station');
        }
        const html = words(renderWhichStation('bham', ['BMO', 'BSW'], STATIONS));
        assert.equal(html, 'Birmingham has two stations. Which one? Choose the station Birmingham Moor Street Birmingham Snow Hill');
        assert.match(renderWhichStation('bicester via x', ['BCS', 'BIT'], STATIONS, 'via x'), /“via x” is not part of this answer/);
    });
});

describe('dayKindAsked — the day a question is about', () => {
    test('a day named, "today" and "tonight" turn it whatever tab is pressed; else the tab', () => {
        const tue = new Date(2026, 11, 1, 10);                       // Tuesday 1 December
        assert.equal(dayKindAsked('today', tue, 'SO'), 'SX', 'the Saturdays tab, and "today" on a Tuesday');
        assert.equal(dayKindAsked('tonight', new Date(2026, 11, 5, 0, 30), 'SU'), 'SX', 'at 00:30 on a Saturday, tonight is Friday night');
        assert.equal(dayKindAsked('sunday', tue, 'SX'), 'SU');
        assert.equal(dayKindAsked('', tue, 'SO'), 'SO');
    });
});

describe('journey — the first train there, then the next', () => {
    test('Aylesbury after 17:15 on a weekday: the 17:30 via Amersham, then the 17:41 and the 17:59', () => {
        const j = ask('AYS', '17:15', day(11, 27));     // Friday 27 November: today's timetable
        assert.deepEqual(deps(j.trains), ['17:30', '17:41', '17:59']);
        assert.deepEqual(j.trains[0], { ...j.trains[0], dep: '17:30', to: 'AVP', via: 'A', arrives: '18:21' });
        assert.equal(j.trains[1].to, 'AYS');
        assert.equal(j.via, true, 'Aylesbury is reached two ways, so the route is said');
        assert.equal(j.timetable.label, 'Timetable until Saturday 12 December');
        assert.equal(j.next, null);
    });

    test('the time filter: a train that leaves at the time asked counts, one a minute before never does', () => {
        assert.equal(ask('AYS', '17:30', day(11, 27)).trains[0].dep, '17:30');
        assert.equal(ask('AYS', '17:31', day(11, 27)).trains[0].dep, '17:41');
        // Every answer, at every minute of a weekday evening, leaves at or after the time asked, in order.
        for (let m = 0; m < 240; m += 7) {
            const at = `${String(17 + Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
            const got = deps(ask('HWY', at, day(11, 27)).trains);
            assert.ok(got.every(t => t >= at), `${at}: ${got}`);
            assert.deepEqual(got, [...got].sort(), `${at}: in the order they leave`);
        }
    });

    test('the trains are in the order they leave, by the railway day, whatever order the rows come in', () => {
        /** @type {import('../trains-change.js').TrainRow[]} */
        const rows = [['00:10', 'HWY', '', '', 'HWY0045'], ['18:00', 'HWY', '', '', 'HWY1830'], ['17:00', 'HWY', '', '', 'HWY1730'], ['16:00', 'OXF', '', '', 'OXF1700']];
        assert.deepEqual(deps(departures(rows, 'HWY', day(11, 28), '16:30')), ['17:00', '18:00', '00:10']);
        assert.deepEqual(departures(rows, 'HWY', day(11, 28), '23:00').map(t => `${t.dep} ${t.arrives}`), ['00:10 00:45']);
    });

    test('the next alternatives are the next trains to leave — on a Sunday, one via High Wycombe and a later one that gets there first', () => {
        const j = ask('AYS', '17:45', day(11, 29));     // Sunday 29 November
        assert.deepEqual(j.trains.map(t => `${t.dep} ${t.via} ${t.arrives}`), ['17:53 H 19:16', '17:57 A 18:55', '18:27 A 19:26']);
        const html = words(renderJourney(j, { crs: 'AYS', stations: STATIONS, asked: 'time', now: day(11, 29) }));
        assert.match(html, /First train to Aylesbury leaving after 17:45 17:53 to Aylesbury , via High Wycombe Gets there at 19:16/);
        assert.match(html, /Then 17:57 to Aylesbury Vale Parkway , via Amersham Gets to Aylesbury at 18:55, before the 17:53/);
        assert.doesNotMatch(html, /18:27[^]*before the/, 'a train that gets there later says nothing of it');
    });

    test('a station only one route reaches says no route — a via-High-Wycombe train\'s code is not a route to Gerrards Cross', () => {
        assert.equal(viaMatters(TIMETABLES.now.SX.dep, 'GER'), false);
        assert.equal(viaMatters(TIMETABLES.now.SX.dep, 'AYS'), true);
        const j = ask('GER', '07:00', day(11, 27));
        assert.doesNotMatch(renderJourney(j, { crs: 'GER', stations: STATIONS, asked: 'time', now: day(11, 27) }), /via (High Wycombe|Amersham)/);
    });

    test('a weekday is answered from that weekday\'s trains: Banbury after 17:30 is the 17:37 on a Monday, the 17:33 on a Tuesday', () => {
        assert.equal(ask('BAN', '17:30', day(11, 30)).trains[0].dep, '17:37');   // Monday 30 November: Mondays and Fridays only
        assert.equal(ask('BAN', '17:30', day(12, 1)).trains[0].dep, '17:33');    // Tuesday 1 December: not Mondays and Fridays
    });

    test('from 13 December the new timetable answers: the Sunday 15:38 to Birmingham Moor Street is new then', () => {
        assert.equal(timetableOn(day(12, 12), dates).side, 'now');
        assert.equal(timetableOn(day(12, 13), dates).side, 'dec');
        assert.equal(timetableOn(day(12, 13), dates).label, 'Timetable from Sunday 13 December');
        assert.notEqual(ask('BMO', '15:30', day(12, 6)).trains[0].dep, '15:38', 'premise: the old Sunday has no 15:38');
        assert.equal(ask('BMO', '15:30', day(12, 13)).trains[0].dep, '15:38');
        assert.match(renderJourney(ask('BMO', '15:30', day(12, 13)), { crs: 'BMO', stations: STATIONS, asked: 'time', now: day(12, 13) }),
            /Sunday 13 December.*Timetable from Sunday 13 December.*Scheduled/);
    });

    test('past the last train: said, with the first one the next day — from the next day\'s own timetable', () => {
        // 23:59 still reaches the 00:10 (the railway day runs to 03:00).
        assert.equal(ask('BCF', '23:59', day(12, 12)).trains[0].dep, '00:10');
        const j = ask('BCF', '00:30', day(12, 12));     // Saturday 12 December, after the last train of the old timetable
        assert.deepEqual(j.trains, []);
        assert.ok(j.total > 0);
        assert.ok(j.next);
        assert.equal(isoDate(j.next.date), '2026-12-13');
        assert.equal(j.next.timetable.side, 'dec', 'the morning after is the new timetable\'s');
        assert.equal(j.next.trains[0].dep, departures(TIMETABLES.dec.SU.dep, 'BCF', day(12, 13), '03:00')[0].dep);
        const html = words(renderJourney(j, { crs: 'BCF', stations: STATIONS, asked: 'time', now: day(12, 12) }));
        assert.match(html, /^Saturday 12 December Timetable until Saturday 12 December Scheduled No more trains to Beaconsfield tonight leaving after 00:30\. First train tomorrow Sunday 13 December Timetable from Sunday 13 December Scheduled Christmas and New Year times, and some other days from 13&nbsp;December to 10&nbsp;January, are not on this page\. [^]*? 07:42 to /);
        // Asked from the clock, the sentence names no minute, so it does not change (and is not read out) each minute.
        assert.match(words(renderJourney(j, { crs: 'BCF', stations: STATIONS, asked: 'now', now: day(12, 12) })), /No more trains to Beaconsfield today\. First train tomorrow/);
        // On another day than today, the day is named.
        assert.match(words(renderJourney(j, { crs: 'BCF', stations: STATIONS, asked: 'time', now: day(12, 1) })), /on Saturday 12 December leaving after 00:30\. First train the day after/);
    });

    test('no train either day: said, and the journey planner offered', () => {
        const none = { ...ask('BCF', '00:30', day(12, 12)) };
        none.next = { ...(/** @type {NonNullable<typeof none.next>} */ (none.next)), trains: [] };
        assert.match(renderJourney(none, { crs: 'BCF', stations: STATIONS, asked: 'time', now: day(12, 12) }), /None tomorrow either\. For a journey with a change of train, check <a href="https:\/\/www\.nationalrail\.co\.uk\/journey-planner\/"/);
    });

    test('the whole day, when no time is given on another day', () => {
        const j = ask('AYS', null, day(11, 28));
        assert.equal(j.trains[0].dep, departures(TIMETABLES.now.SO.dep, 'AYS', day(11, 28), '03:00')[0].dep);
        assert.match(words(renderJourney(j, { crs: 'AYS', stations: STATIONS, asked: 'day', now: day(11, 20) })), /^Saturday 28 November .* First train to Aylesbury \d\d:\d\d/);
    });

    test('the date asked: today while the day chosen is today\'s kind, else the next of that kind', () => {
        const fri = day(11, 27);
        assert.equal(isoDate(journeyDate(fri, 'SX')), '2026-11-27');
        assert.equal(isoDate(journeyDate(fri, 'SO')), '2026-11-28');
        assert.equal(isoDate(journeyDate(fri, 'SU')), '2026-11-29');
        assert.equal(isoDate(journeyDate(day(11, 29), 'SX')), '2026-11-30');
        assert.equal(dayKindOf(addDays(fri, 1)), 'SO');
    });
});

describe('renderJourney and renderNoStation — the words', () => {
    test('the answer names its date, its timetable and "Scheduled", and the stops are on tap', () => {
        const html = renderJourney(ask('AYS', '17:15', day(11, 27)), { crs: 'AYS', stations: STATIONS, asked: 'time', now: day(11, 27), others: ['AVP'] });
        assert.match(html, /^<p class="tr-jr-meta"><span>Friday 27 November<\/span>.*Timetable until Saturday 12 December.*<span class="tr-jr-sched">Scheduled<\/span><\/p>/);
        // The gap parts the three, not a "·": a wrap left the dot dangling at a line's end (trains.css → .tr-jr-meta).
        assert.equal(html.match(/^<p class="tr-jr-meta">.*?<\/p>/)?.[0], '<p class="tr-jr-meta"><span>Friday 27 November</span>'
            + '<span>Timetable until Saturday 12 December</span><span class="tr-jr-sched">Scheduled</span></p>');
        assert.match(html, /<details class="tr-jr-stops"><summary>Where it stops<span class="sr-only">, the 17:30<\/span><\/summary><ol class="tr-jr-stoplist"><li><span class="tr-near-time">17:30<\/span> London Marylebone<\/li>/);
        assert.match(html, /<li class="tr-jr-here"><span class="tr-near-time">18:21<\/span> <strong>Aylesbury<\/strong>/);
        assert.match(html, /data-station="AYS"[^]*All trains to and from Aylesbury/);
        assert.match(html, /Or did you mean<\/p><button type="button" class="tr-pick" data-journey="AVP">Aylesbury Vale Parkway<\/button>/);
        assert.doesNotMatch(html, /!/, 'no exclamation marks');
    });

    test('next train, from the clock, says "Next"; a typed time says "after"', () => {
        const j = ask('AYS', '17:15', day(11, 27));
        assert.match(renderJourney(j, { crs: 'AYS', stations: STATIONS, asked: 'now', now: day(11, 27) }), /<p class="tr-jr-ask">Next train to Aylesbury<\/p>/);
    });

    test('a station it cannot find: said, with the closest to choose from and how to ask', () => {
        const html = renderNoStation('aylsbury', ['AYS', 'AVP'], STATIONS);
        assert.match(html, /No station matches “aylsbury”\./);
        assert.match(html, /Closest matches<\/p><button type="button" class="tr-pick" data-journey="AYS">Aylesbury<\/button>/);
        assert.match(html, /Type a station, a time like 17:15, 1715 or 5\.15pm, or both: Aylesbury, after 17:15\./);
        assert.match(renderNoStation('<b>x</b>', [], STATIONS), /“&lt;b&gt;x&lt;\/b&gt;”/, 'what was typed is escaped');
        // The box answers trains coming back too (v27.61), so Marylebone is where every train starts OR ends, with both ways to ask.
        assert.equal(words(renderNoStation('Marylebone', [], STATIONS)), 'Every train on this page starts or ends at London Marylebone. Type the other station: '
            + '“Aylesbury, after 17:15” for a train there, or “from Aylesbury, after 17:15” for one coming back.');
    });
});

// ── The small hours, the calendar's words, Christmas, and what the box reads (Nov 2026) ──────────────────────────
// Between 00:00 and 03:00 the railway day is still yesterday's, so a morning time typed then was answered from a day
// that had gone, and "today"/"tomorrow" counted from it. Each guard below was proven by breaking its line.

/** A local clock time. @param {number} m @param {number} d @param {number} h @param {number} [min] */
const clock = (m, d, h, min = 0, y = 2026) => new Date(y, m - 1, d, h, min);

describe('journeyDateAt — a time typed in the small hours is the next one to come', () => {
    test('01:00 on Sunday 13 December, "Aylesbury, after 08:00": Sunday\'s new-timetable trains, not Saturday\'s gone ones', () => {
        const date = journeyDateAt(clock(12, 13, 1), 'SO', '08:00');   // the page opens on Saturday's tab: it is Saturday's railway day
        assert.equal(isoDate(date), '2026-12-13');
        const j = ask('AYS', '08:00', date);
        assert.equal(j.timetable.side, 'dec');
        assert.deepEqual(deps(j.trains), ['08:53', '08:57', '09:53']);
        assert.equal(ask('AYS', '08:00', day(12, 12)).trains[0].dep, '08:27', 'premise: Saturday\'s answer is the gone 08:27');
    });

    test('every Friday night: 01:00 on a Saturday, "after 08:00" is that Saturday morning', () => {
        assert.equal(isoDate(journeyDateAt(clock(11, 28, 1), 'SX', '08:00')), '2026-11-28');
        assert.equal(isoDate(journeyDateAt(clock(11, 28, 1), 'SO', '08:00')), '2026-11-28');
        assert.equal(isoDate(journeyDateAt(clock(11, 28, 1), 'SU', '08:00')), '2026-11-29', 'another day tab still chooses its own day');
    });

    test('a small-hours time to leave at is tonight\'s, gone or not; a small-hours deadline gone tonight is the next night\'s', () => {
        assert.equal(isoDate(journeyDateAt(clock(12, 13, 1), 'SO', '02:00')), '2026-12-12', 'still to come tonight');
        assert.equal(isoDate(journeyDateAt(clock(12, 13, 1), 'SO', '01:00')), '2026-12-12', 'this minute has not passed');
        // Moved to the next night, its answer skipped the whole day between (external review, 2 Dec 2026).
        assert.equal(isoDate(journeyDateAt(clock(12, 13, 1), 'SO', '00:30')), '2026-12-12', 'gone tonight: still tonight\'s, as a daytime time is');
        assert.equal(isoDate(journeyDateAt(clock(12, 13, 1), 'SO', '00:30', true)), '2026-12-13', 'a deadline gone tonight is the next night\'s');
    });

    test('outside the small hours, and with no time typed, nothing moves', () => {
        assert.equal(isoDate(journeyDateAt(clock(11, 27, 18), 'SX', '17:15')), '2026-11-27', 'a time gone this evening is still this evening\'s');
        assert.equal(isoDate(journeyDateAt(clock(11, 27, 3), 'SX', '02:00')), '2026-11-27');
        assert.equal(isoDate(journeyDateAt(clock(12, 13, 1), 'SO', null)), '2026-12-12', 'the next train from now is tonight\'s');
    });
});

describe('dayWord and renderJourney — "today" and "tomorrow" are the calendar\'s', () => {
    test('00:30 on Tuesday 1 December, "Aylesbury": none left tonight, and the first train is today\'s', () => {
        const now = clock(12, 1, 0, 30);
        const j = ask('AYS', '00:30', journeyDateAt(now, 'SX', null));
        assert.equal(isoDate(j.date), '2026-11-30', 'premise: the railway day is still Monday\'s');
        assert.deepEqual(j.trains, []);
        const html = words(renderJourney(j, { crs: 'AYS', stations: STATIONS, asked: 'now', now }));
        assert.match(html, /No more trains to Aylesbury tonight\. First train today Tuesday 1 December Timetable until Saturday 12 December Scheduled 06:35 to /);
        assert.doesNotMatch(html, /tomorrow/);
    });

    test('the words: today, tomorrow and tonight by the calendar, else none', () => {
        const now = clock(12, 1, 0, 30);
        assert.equal(dayWord(day(12, 1), now), 'today');
        assert.equal(dayWord(day(12, 2), now), 'tomorrow');
        assert.equal(dayWord(day(11, 30), now), 'tonight');
        assert.equal(dayWord(day(11, 30), clock(12, 1, 9)), null, 'after 03:00 yesterday is not tonight');
        assert.equal(dayWord(day(12, 5), now), null);
    });
});

describe('renderJourney — a date Chiltern is still changing carries the page\'s Christmas line', () => {
    const line = /Christmas and New Year times, and some other days (?:until|from) [^,]+, are not on this page\./;
    test('Christmas Eve, 13 December and 10 January carry it; 12 December and 11 January do not', () => {
        const html = (/** @type {Date} */ d) => renderJourney(ask('AYS', '17:15', d), { crs: 'AYS', stations: STATIONS, asked: 'time', now: d });
        for (const d of [day(12, 24), day(12, 13), day(1, 10, 2027)]) assert.match(html(d), line, isoDate(d));
        for (const d of [day(12, 12), day(1, 11, 2027)]) assert.doesNotMatch(html(d), line, isoDate(d));
        assert.equal((html(day(12, 24)).match(/Christmas and New Year times/g) ?? []).length, 1, 'said once');
        assert.equal(timetableOn(day(12, 24), dates).festive, true);
    });
    // Short, with the planner a tap away; not where a holiday's own line already sends the reader there (polish pass 2,
    // 19 Dec 2026: Boxing Day said "check the journey planner" twice, back to back).
    test('short, with the planner; and on Boxing Day, whose own line sends the reader there, not at all', () => {
        const html = (/** @type {Date} */ d) => renderJourney(ask('AYS', '17:15', d), { crs: 'AYS', stations: STATIONS, asked: 'time', now: d });
        assert.match(words(html(day(12, 22))), /Christmas and New Year times, and some other days until 10&nbsp;January, are not on this page\. Check the journey planner ?\./);
        const boxing = html(day(12, 26));
        assert.match(words(boxing), /Boxing Day’s trains are not on this page/);
        assert.doesNotMatch(boxing, line);
        assert.equal((boxing.match(/>the journey planner</g) ?? []).length, 1, 'the planner once');
    });
    // Worded for TODAY, as Next out's line is: asked before the change, a date in those weeks reads "from 13 December to
    // 10 January" (polish pass 2's review: it said "Until 10 January" while Next out said "From 13 December…").
    test('asked before the change, the line names both dates, as Next out\'s does', () => {
        const d = day(12, 22);
        const asked = (/** @type {Date} */ now) => words(renderJourney(ask('AYS', '17:15', d), { crs: 'AYS', stations: STATIONS, asked: 'time', now }));
        assert.match(asked(new Date(2026, 11, 1, 12)), /and some other days from 13&nbsp;December to 10&nbsp;January, are not on this page\. Check the journey planner/);
        assert.match(asked(new Date(2026, 11, 19, 12)), /and some other days until 10&nbsp;January, are not on this page\. Check the journey planner/);
    });
});

describe('parseJourney and findStation — the gaps', () => {
    test('noon, midday and midnight are times, alone or after a 12', () => {
        assert.deepEqual(placeAndTime('Aylesbury noon'), { place: 'Aylesbury', timeText: 'noon', time: '12:00' });
        assert.equal(placeAndTime('Aylesbury midday').time, '12:00');
        assert.equal(placeAndTime('after midnight to Banbury').time, '00:00');
        assert.equal(placeAndTime('Banbury after midnight').place, 'Banbury');
        assert.equal(placeAndTime('Aylesbury 12 noon').time, '12:00');
        assert.equal(placeAndTime('Aylesbury 3 noon').time, null, 'never a guess');
        assert.equal(placeAndTime('Noonhill').place, 'Noonhill', 'a word that only starts with it is not it');
    });

    test('a name run into its time is split', () => {
        assert.deepEqual(placeAndTime('Aylesbury17:15'), { place: 'Aylesbury', timeText: '17:15', time: '17:15' });
        assert.deepEqual(placeAndTime('aylesbury5.15pm'), { place: 'aylesbury', timeText: '5.15pm', time: '17:15' });
    });

    test('a station\'s full name, then words the box does not read: the station, with those words said', () => {
        assert.deepEqual(findStation(placeAndTime('Aylesbury at the weekend').place, STATIONS), { crs: 'AYS', others: ['AVP'], closest: [], unused: 'at the weekend' });
        const via = placeAndTime('Aylesbury after 17:15 via Amersham');
        assert.equal(via.time, '17:15');
        assert.equal(findStation(via.place, STATIONS).unused, 'via Amersham');
        assert.equal(findStation('AYS tomorrow', STATIONS).crs, 'AYS');
        assert.equal(findStation('west ruislop', STATIONS).crs, null, 'only a full name: a slip is not taken for a station');
        const j = ask('AYS', null, day(11, 27));
        const html = words(renderJourney(j, { crs: 'AYS', stations: STATIONS, asked: 'day', now: day(11, 27), unused: 'at the weekend' }));
        assert.ok(html.startsWith('This box reads a station and a time, so “at the weekend” is not part of this answer. For another day, type “tomorrow” or the day, such as “Saturday”, or press “Weekdays”, “Saturdays” or “Sundays” under Day, below. '
            + '“Weekdays” answers for today, or the next weekday at a weekend; “Saturdays” and “Sundays” for the next one. For any other date, check the journey planner . Friday 27 November'), html);
        assert.doesNotMatch(renderJourney(j, { crs: 'AYS', stations: STATIONS, asked: 'day', now: day(11, 27) }), /This box reads/);
    });

    test('the day sentences only for words that name a day; the route sentence only where each train says its route', () => {
        const unread = (/** @type {string} */ crs, /** @type {string} */ unused) => {
            const html = words(renderJourney(ask(crs, '17:15', day(11, 27)), { crs, stations: STATIONS, asked: 'time', now: day(11, 27), unused }));
            return html.slice(0, html.indexOf('Friday 27 November'));
        };
        assert.equal(unread('AYS', 'via Amersham'), 'This box reads a station and a time, so “via Amersham” is not part of this answer. '
            + 'This answer takes trains by either route, and each one says which it takes. ');
        assert.equal(unread('GER', 'via Amersham'), 'This box reads a station and a time, so “via Amersham” is not part of this answer. ',
            'Gerrards Cross\'s trains say no route, so the sentence would not be true');
        assert.equal(unread('AYS', 'please hurry'), 'This box reads a station and a time, so “please hurry” is not part of this answer. ');
        assert.match(unread('AYS', 'on Saturdays and Sundays'), /For another day, type “tomorrow” or the day, such as “Saturday”, or press/);
        for (const w of ['tomorrow', 'Monday', 'sat', 'weekend', 'Sundays', 'thurs']) assert.match(w, DAY_WORDS, w);
        for (const w of ['via Amersham', 'Sunbury', 'satnav', 'monument']) assert.doesNotMatch(w, DAY_WORDS, w);
    });
});

describe('renderJourney — 25 and 26 December are an ordinary day\'s trains, never "Scheduled"', () => {
    const html = (/** @type {Date} */ d) => renderJourney(ask('AYS', '08:00', d), { crs: 'AYS', stations: STATIONS, asked: 'time', now: d });
    test('Christmas Day: no Chiltern train runs, so none is offered — only the sentence and the planner for Boxing Day', () => {
        const h = html(day(12, 25));
        assert.doesNotMatch(h, /Scheduled/);
        assert.doesNotMatch(h, /tr-jr-first|08:27|an ordinary Friday/);
        assert.match(words(h), /^Friday 25 December Timetable from Sunday 13 December No Chiltern trains run on Christmas Day\. For Boxing Day’s trains, check the journey planner \./);
        assert.match(h, /check <a href="https:\/\/www\.nationalrail\.co\.uk\/journey-planner\/"/);
        assert.equal(NO_TRAINS_CHRISTMAS, 'No Chiltern trains run on Christmas Day.');
    });
    test('Boxing Day the same, as an ordinary Saturday; Christmas Eve and 27 December keep "Scheduled"', () => {
        assert.match(words(html(day(12, 26))), /Boxing Day’s trains are not on this page — these are an ordinary Saturday’s\./);
        assert.doesNotMatch(html(day(12, 26)), /Scheduled/);
        for (const d of [day(12, 24), day(12, 27)]) {
            assert.match(html(d), /<span class="tr-jr-sched">Scheduled<\/span>/, isoDate(d));
            assert.doesNotMatch(html(d), /trains are not on this page —/, isoDate(d));
        }
        assert.equal(holidayOf(day(12, 25)), 'Christmas Day');
        assert.equal(holidayOf(day(1, 25, 2027)), null);
    });
    test('the Christmas weeks\' other bank holidays: Monday 28 December (Boxing Day\'s, which fell on a Saturday) and New Year\'s Day', () => {
        // Both were answered as an ordinary weekday's "Scheduled" trains until v28.17: holidayOf knew only the 25th and 26th.
        // The substitute comes from the roster's own bank-holiday list (`isBankHoliday`), as every bank holiday now does.
        assert.match(words(html(day(12, 28))), /The Christmas bank holiday’s trains are not on this page — these are an ordinary Monday’s\./);
        assert.match(words(html(day(1, 1, 2027))), /New Year’s Day’s trains are not on this page — these are an ordinary Friday’s\./);
        for (const d of [day(12, 28), day(1, 1, 2027)]) assert.doesNotMatch(html(d), /Scheduled/, isoDate(d));
        for (const d of [day(12, 29), day(12, 31), day(1, 2, 2027), day(1, 4, 2027)]) {
            assert.equal(holidayOf(d), null, `${isoDate(d)} is an ordinary day`);
            assert.match(html(d), /<span class="tr-jr-sched">Scheduled<\/span>/, isoDate(d));
        }
        // A year whose New Year's Day falls on a Saturday has its bank holiday on Monday 3 January.
        assert.equal(holidayOf(day(1, 3, 2028)), 'the New Year bank holiday');
        assert.equal(holidayOf(day(12, 27, 2027)), 'the Christmas bank holiday', 'Christmas Day 2027 is a Saturday');
        assert.equal(holidayOf(day(12, 28, 2027)), 'the Christmas bank holiday', 'and Boxing Day a Sunday');
    });
    test('a bank holiday is an ordinary day\'s trains too: no "Scheduled", and the journey planner', () => {
        // Good Friday, Easter Monday and the early May bank holiday 2027 fall inside December's books, after the
        // Christmas changes, and the books hold an ordinary weekday's trains for each. The day before keeps "Scheduled".
        assert.match(words(html(day(3, 26, 2027))), /Good Friday’s trains are not on this page — these are an ordinary Friday’s\./);
        assert.match(words(html(day(3, 29, 2027))), /Easter Monday’s trains are not on this page — these are an ordinary Monday’s\./);
        assert.match(words(html(day(5, 3, 2027))), /The early May bank holiday’s trains are not on this page — these are an ordinary Monday’s\./);
        for (const d of [day(3, 26, 2027), day(3, 29, 2027), day(5, 3, 2027)]) assert.doesNotMatch(html(d), /Scheduled/, isoDate(d));
        assert.match(html(day(3, 25, 2027)), /<span class="tr-jr-sched">Scheduled<\/span>/, 'the day before is an ordinary day');
        assert.equal(holidayOf(day(3, 29, 2027)), 'Easter Monday');
    });
    test('every bank holiday the roster knows is named, in every year it covers: a new issue of the timetable cannot miss one', () => {
        // ONE list (Trains check, 18 Dec 2026): the timetable data's own, typed by hand, had to be checked with each issue.
        for (let y = CONFIG.MIN_YEAR; y <= CONFIG.MAX_YEAR; y++) {
            for (const d of getBankHolidays(y)) {
                const name = holidayOf(d);
                assert.ok(name && name !== 'a bank holiday', `${isoDate(d)}: named ${name}`);
            }
        }
        assert.equal(holidayOf(day(5, 31, 2027)), 'the spring bank holiday', 'the next books\' first');
        assert.equal(holidayOf(day(8, 30, 2027)), 'the summer bank holiday');
        assert.equal(holidayOf(day(5, 24, 2027)), null, 'a Monday in May that is not one');
    });
    test('a question late on Christmas Eve says no train runs the next day, and offers none', () => {
        // A station with no train left after 23:00 on Christmas Eve, so the answer is about the next day — which offers no
        // train either, since none leaves on Christmas Day (`christmasTrain`).
        const crs = Object.keys(STATIONS).find(c => { const j = ask(c, '23:00', day(12, 24)); return j.total && !j.trains.length && j.next && isoDate(j.next.date) === '2026-12-25'; });
        assert.ok(crs, 'premise: some station has no train after 23:00');
        const h = renderJourney(ask(/** @type {string} */ (crs), '23:00', day(12, 24)), { crs: /** @type {string} */ (crs), stations: STATIONS, asked: 'time', now: day(12, 24) });
        assert.match(words(h), /No Chiltern trains run on Christmas Day\. For Boxing Day’s trains, check the journey planner/);
        assert.doesNotMatch(h, /First train tomorrow|tr-jr-first/);
        assert.equal((h.match(/class="tr-jr-sched"/g) ?? []).length, 1, 'Christmas Eve\'s own line keeps "Scheduled"');
    });
});

describe('timeHint — a time the box cannot read', () => {
    test('a bare hour says why, and the ways to write it; anything else, the example', () => {
        const w = (/** @type {string} */ t) => words(timeHint(t));
        assert.equal(w('9'), '“9” is not a time this box reads — add the minutes or am/pm: 09:00, 9am or 9pm.');
        assert.equal(w('12'), '“12” is not a time this box reads — add the minutes or am/pm: 12:00, 12am or 12pm.');
        // From 13 to 23 a bare hour is read as that hour (owner, 15 Dec 2026: `parseQuestion`), so it never reaches the hint.
        assert.equal(parseQuestion('Aylesbury 17').time, '17:00');
        for (const t of ['17', '25:00', '0', '24', '99', '5.7', '']) assert.equal(w(t), 'Type a time like 17:15, 1715 or 5.15pm.', t);
        assert.equal(placeAndTime('Gerrards Cross for 9').timeText, '9', 'the station\'s time, as the box passes it');
    });
});

// ── The question as asked (external review, v27.61) ──────────────────────────────────────────────────────────────────
// "Aylesbury by 17:15" and "From Aylesbury at 17:15" were both answered with the 17:30 FROM Marylebone, arriving 18:21:
// "by" and "from" were dropped as joining words. Each guard below was proven by breaking its line (scripts/mutate.mjs).

/**
 * Find a train's answer to one typed line, by the page's own path (trains-cards.js → `lookupAnswer`, which the box calls):
 * asked at 04:30 on `date` unless `now` says otherwise — the morning of its railway day, before its first train — with the
 * day tab on that date's kind, as the page opens. `j` is the journey the words were drawn from.
 * @param {string} typed @param {Date} date @param {{ timetables?: typeof TIMETABLES, now?: Date }} [o]
 */
function answer(typed, date, { timetables = TIMETABLES, now = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 4, 30) } = {}) {
    const { html, journey: j } = lookupAnswer(typed, dayKindOf(date), now, timetables);
    assert.ok(j, `${typed}: answered with a journey`);
    return { j, html, text: words(html) };
}

describe('parseQuestion — which way, and what the time is', () => {
    const read = (/** @type {string} */ t) => { const q = parseQuestion(t); return `${q.place} | ${q.time} | ${q.dir} | ${q.cue}`; };
    test('the two reported questions: "by" is a deadline, "from" a place is a train coming back', () => {
        assert.equal(read('Aylesbury by 17:15'), 'Aylesbury | 17:15 | out | by');
        assert.equal(read('From Aylesbury at 17:15'), 'Aylesbury | 17:15 | in | guess');
    });
    test('every way of saying a deadline', () => {
        for (const t of ['Aylesbury, arriving by 17:15', 'arrive Aylesbury by 17:15', 'Aylesbury arrive by 17:15', 'Aylesbury arriving 17:15',
            'arriving Aylesbury at 17:15', 'be in Aylesbury by 5.15pm', 'get there by 17:15 Aylesbury']) {
            assert.equal(parseQuestion(t).cue, 'by', t);
            assert.equal(parseQuestion(t).dir, 'out', t);
        }
    });
    test('every way of saying a train coming back, and the London end said in words', () => {
        assert.equal(read('from Aylesbury'), 'Aylesbury | null | in | ');
        assert.equal(read('from Aylesbury, after 17:15'), 'Aylesbury | 17:15 | in | after');
        assert.equal(read('from Aylesbury, arriving by 17:15'), 'Aylesbury | 17:15 | in | by');
        assert.equal(read('Aylesbury to Marylebone 17:15'), 'Aylesbury | 17:15 | in | guess');
        assert.equal(read('Aylesbury to London by 9am'), 'Aylesbury | 09:00 | in | by');
        assert.equal(read('coming back from Aylesbury after 17:15'), 'Aylesbury | 17:15 | in | after');
        assert.equal(read('leaving Aylesbury at 17:15'), 'Aylesbury | 17:15 | in | after', 'a leaving word says which (owner, 15 Dec 2026)');
        // The usual way, in words: the London end taken out, the other station kept.
        assert.equal(read('Marylebone to Aylesbury after 17:15'), 'Aylesbury | 17:15 | out | after');
        assert.equal(read('from London Marylebone to High Wycombe'), 'High Wycombe | null | out | ');
        // Marylebone alone stays the place, for the box to say what it is.
        assert.equal(read('Marylebone'), 'Marylebone | null | out | ');
    });
    test('the box\'s old readings are kept: "from" before a TIME is a time, and "the 17:15 to" names a departure', () => {
        assert.equal(read('Aylesbury, after 17:15'), 'Aylesbury | 17:15 | out | after');
        assert.equal(read('Chalfont and Latimer, from 0800'), 'Chalfont and Latimer | 08:00 | out | after');
        assert.equal(read('17:15 to Gerrards Cross'), 'Gerrards Cross | 17:15 | out | after');
        assert.equal(read('after 5 pm to wycombe'), 'wycombe | 17:00 | out | after');
        assert.equal(read('Aylesbury 17:15 onwards'), 'Aylesbury | 17:15 | out | after');
    });
    test('a time no word explains is a guess, which the answer will say', () => {
        for (const t of ['Aylesbury 17:15', 'aylesbury 5.15pm', 'Aylesbury at 17:15', 'Aylesbury noon', 'Aylesbury17:15', 'Aylesbury around 17:15']) {
            assert.equal(parseQuestion(t).cue, 'guess', t);
        }
        assert.equal(parseQuestion('Aylesbury').cue, '', 'no time, nothing to guess');
    });
    test('parseJourney keeps its three fields, and a chip writes the question back with its way and its cue', () => {
        assert.deepEqual(placeAndTime('from Aylesbury by 17:15'), { place: 'Aylesbury', timeText: '17:15', time: '17:15' });
        assert.equal(questionText('Aylesbury', parseQuestion('aylsbury after 17:15')), 'Aylesbury, after 17:15');
        assert.equal(questionText('Aylesbury', parseQuestion('aylsbury by 17:15')), 'Aylesbury, arriving by 17:15');
        assert.equal(questionText('Aylesbury', parseQuestion('from aylsbury 17:15')), 'from Aylesbury, after 17:15');
        assert.equal(questionText('Aylesbury', parseQuestion('from aylsbury')), 'from Aylesbury');
    });
});

describe('journey — "Aylesbury by 17:15": the last train that gets there by then', () => {
    const fri = day(11, 27);
    test('the reported question: never the 17:30 that arrives 18:21; the 16:11, arriving 17:10, then the trains before it', () => {
        const { j, text } = answer('Aylesbury by 17:15', fri);
        assert.equal(j.by, true);
        assert.deepEqual(j.trains.map(t => `${t.dep} ${t.arrives}`), ['16:11 17:10', '15:57 16:56', '15:27 16:26']);
        assert.ok(!text.includes('17:30'), text);
        assert.match(text, /Last train to Aylesbury arriving by 17:15 16:11 to Aylesbury Vale Parkway , via Amersham Arrives at Aylesbury at 17:10 /);
        assert.match(text, /Earlier trains 15:57 to Aylesbury , via Amersham Arrives at Aylesbury at 16:56/);
        assert.doesNotMatch(text, /Answering for|before the/);
    });
    test('every train offered gets there by the time, and the first is the LAST to leave that does — every quarter hour of a day', () => {
        for (let m = 6 * 60; m < 24 * 60; m += 15) {
            const at = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
            const j = journey({ crs: 'AYS', at, date: fri, timetables: TIMETABLES, dates, by: true });
            const can = legs(TIMETABLES.now.SX.dep, 'AYS', fri, 'out').filter(t => t.arrives && serviceMinutes(t.arrives) <= serviceMinutes(at));
            assert.ok(j.trains.every(t => serviceMinutes(/** @type {string} */ (t.arrives)) <= serviceMinutes(at)), `${at}: one gets there late`);
            const latest = can.map(t => serviceMinutes(/** @type {string} */ (t.dep))).sort((a, b) => b - a)[0];
            assert.equal(j.trains.length ? serviceMinutes(/** @type {string} */ (j.trains[0].dep)) : undefined, latest, `${at}: not the last to leave`);
        }
    });
    test('none gets there by the time: said, with the day\'s first train and when it gets there', () => {
        // Asked that morning, the trains still to leave today; asked the evening before, the day's trains.
        const { j, text } = answer('Aylesbury by 05:00', fri);
        assert.deepEqual(j.trains, []);
        assert.equal(j.next?.trains[0].dep, '06:35');
        assert.match(text, /No train to Aylesbury still to leave today arrives by 05:00\. Next train to Aylesbury 06:35 to Aylesbury Vale Parkway , via Amersham Arrives at Aylesbury at 07:34/);
        assert.equal((text.match(/Friday 27 November/g) ?? []).length, 1, 'the date is said once');
        assert.match(answer('Aylesbury by 05:00 tomorrow', fri, { now: new Date(2026, 10, 26, 20) }).text,
            /No train to Aylesbury arrives by 05:00 tomorrow\. First train tomorrow 06:35 to Aylesbury Vale Parkway , via Amersham Arrives at Aylesbury at 07:34/);
    });
});

describe('journey — "from Aylesbury": trains coming back to Marylebone', () => {
    const fri = day(11, 27);
    test('the reported question: the 17:45 FROM Aylesbury, getting to Marylebone at 18:49 — never the 17:30 out', () => {
        const { j, text } = answer('From Aylesbury at 17:15', fri);
        assert.equal(j.dir, 'in');
        assert.deepEqual(j.trains.map(t => `${t.dep} ${t.to} ${t.arrives}`), ['17:45 MYB 18:49', '18:15 MYB 19:19', '18:42 MYB 19:49']);
        assert.ok(!text.includes('17:30'), text);
        assert.match(text, /First train from Aylesbury to London Marylebone leaving after 17:15 17:45 from Aylesbury to London Marylebone , via Amersham Gets to London Marylebone at 18:49/);
        // Where it stops: from where it starts, to Marylebone.
        assert.match(text, /Where it stops , the 17:45 17:35 Aylesbury Vale Parkway 17:45 Aylesbury , the station asked about .* 18:49 London Marylebone Then/);
    });
    test('the trains are the books\' trains TO Marylebone, each leaving at or after the time asked, in order', () => {
        for (const at of ['06:00', '09:30', '17:15', '22:00']) {
            const j = journey({ crs: 'HWY', at, date: fri, timetables: TIMETABLES, dates, dir: 'in' });
            const toLondon = new Set(TIMETABLES.now.SX.arr.map(r => r[0]));
            assert.ok(j.trains.length, at);
            assert.ok(j.trains.every(t => t.to === 'MYB' && toLondon.has(/** @type {string} */ (t.arrives))), `${at}: a train not to Marylebone`);
            const deps = j.trains.map(t => serviceMinutes(/** @type {string} */ (t.dep)));
            assert.ok(deps.every(d => d >= serviceMinutes(at)), `${at}: leaves before the time`);
            assert.deepEqual(deps, [...deps].sort((a, b) => a - b), `${at}: in order`);
        }
    });
    test('coming back by a time: the last to leave that gets to Marylebone by then', () => {
        const { j, text } = answer('from Aylesbury by 17:15', fri);
        assert.equal(j.trains[0].dep, '15:52');
        assert.ok(j.trains.every(t => serviceMinutes(/** @type {string} */ (t.arrives)) <= serviceMinutes('17:15')));
        assert.match(text, /Last train from Aylesbury to London Marylebone arriving by 17:15 15:52 from Aylesbury to London Marylebone , via High Wycombe Arrives at London Marylebone at 17:10/);
    });
    test('past the last train back: said, and the first one the day after', () => {
        const { j, text } = answer('from Aylesbury after 23:59', fri);
        assert.deepEqual(j.trains, []);
        assert.match(text, /No more trains from Aylesbury to London Marylebone today leaving after 23:59\. First train tomorrow Saturday 28 November/);
    });
    test('on the Amersham line before leaf fall ends, the new timetable\'s answer says a train may leave earlier', () => {
        const leaf = /Until Sunday 10 January, trains via Amersham towards London can leave up to 3 min earlier than these times/;
        assert.match(answer('from Amersham after 17:00', day(12, 14)).text, leaf);
        assert.doesNotMatch(answer('from Amersham after 17:00', day(1, 11, 2027)).text, leaf, 'after leaf fall');
        assert.doesNotMatch(answer('from Amersham after 17:00', day(12, 7)).text, leaf, 'today\'s books already carry it');
        assert.doesNotMatch(answer('Amersham after 17:00', day(12, 14)).text, leaf, 'going out is not moved');
        assert.doesNotMatch(answer('from High Wycombe after 17:00', day(12, 14)).text, leaf, 'not on the Amersham line');
    });
});

describe('the answer says what it took a time to mean, when no word said', () => {
    test('"Aylesbury 17:15": answered as leaving at or after, with how to ask the other two ways', () => {
        const { text } = answer('Aylesbury 17:15', day(11, 27));
        assert.ok(text.startsWith('Answering for trains from London Marylebone to Aylesbury, leaving at 17:15 or later. '
            + 'If the customer means arriving by 17:15, type “Aylesbury, arriving by 17:15”. For a train coming back, type “from Aylesbury, after 17:15”. Friday 27 November'), text);
        assert.match(answer('From Aylesbury at 17:15', day(11, 27)).text, /^Answering for trains from Aylesbury to London Marylebone, leaving Aylesbury at 17:15 or later\. If the customer means arriving at London Marylebone by 17:15, type “from Aylesbury, arriving by 17:15”\./);
    });
    test('a question that said what its time is gets no such line', () => {
        for (const t of ['Aylesbury, after 17:15', 'Aylesbury by 17:15', 'from Aylesbury after 17:15', 'Aylesbury']) {
            assert.doesNotMatch(answer(t, day(11, 27)).html, /tr-reading/, t);
        }
    });
});

describe('the books cannot answer: said, with where to look — never another question\'s trains', () => {
    /** The real timetables with each day's trains changed by `f`. @param {(d: { dep: any[], arr: any[] }) => object} f */
    const books = (f) => /** @type {typeof TIMETABLES} */ (/** @type {unknown} */ (Object.fromEntries(Object.entries(TIMETABLES).map(([side, t]) =>
        [side, Object.fromEntries(Object.entries(t).map(([k, d]) => [k, f(d)]))]))));
    const stopless = (/** @type {any[]} */ rows) => rows.map(r => [r[0], r[1], r[2], r[3], '']);
    test('no trains coming back in the books: "from Aylesbury" says so, and offers no train', () => {
        const { j, html, text } = answer('From Aylesbury at 17:15', day(11, 27), { timetables: books(d => ({ dep: d.dep })) });
        assert.equal(j.missing, 'direction');
        assert.deepEqual(j.trains, []);
        assert.doesNotMatch(html, /tr-jr-first|17:30/);
        assert.match(text, /This page cannot answer trains from Aylesbury to London Marylebone: its timetable for Friday 27 November has only trains leaving London Marylebone\. Check the journey planner/);
        assert.match(html, /data-station="AYS"[^]*All trains to and from Aylesbury/);
    });
    test('no times at the station: a deadline, and a train coming back, say they cannot be answered', () => {
        const by = answer('Aylesbury by 17:15', day(11, 27), { timetables: books(d => ({ dep: stopless(d.dep), arr: d.arr })) });
        assert.equal(by.j.missing, 'times');
        assert.doesNotMatch(by.html, /tr-jr-first/);
        assert.match(by.text, /This page does not have the time every train gets to Aylesbury, so it cannot say which one arrives by 17:15\. Check the journey planner/);
        const back = answer('from Aylesbury after 17:15', day(11, 27), { timetables: books(d => ({ dep: d.dep, arr: stopless(d.arr) })) });
        assert.equal(back.j.missing, 'times');
        assert.doesNotMatch(back.html, /tr-jr-first/);
        assert.match(back.text, /This page does not have the time every train leaves Aylesbury for London Marylebone, so it cannot say which one to catch\./);
        // The question it can still answer is answered: going out after a time needs only when a train leaves Marylebone.
        assert.equal(answer('Aylesbury after 17:15', day(11, 27), { timetables: books(d => ({ dep: stopless(d.dep), arr: d.arr })) }).j.trains[0].dep, '17:30');
    });
});

describe('every train offered is on a date the books cover (the 15 May 2027 boundary)', () => {
    test('late on Saturday 15 May, the last day: no train left, and Sunday is beyond the books — not a "Scheduled" 08:00', () => {
        const { j, html, text } = answer('Banbury after 23:59', day(5, 15, 2027), { now: new Date(2027, 4, 15, 23, 59) });
        assert.equal(isoDate(j.date), DEC_VALID_UNTIL);
        assert.deepEqual(j.trains, []);
        assert.equal(j.next?.beyond, true);
        assert.deepEqual(j.next?.trains, []);
        assert.match(text, /No more trains to Banbury today leaving after 23:59\. The timetables on this page end on Saturday 15 May, so they have no trains for Sunday 16 May\. Check the journey planner/);
        assert.equal((html.match(/class="tr-jr-sched"/g) ?? []).length, 1, 'only the 15th, which the books cover, says "Scheduled"');
        assert.doesNotMatch(html, /tr-jr-first/);
    });
    test('the last day itself is still answered; the day after is not, for any question', () => {
        assert.equal(answer('Banbury after 23:30', day(5, 15, 2027)).j.trains[0].dep, '23:42');
        for (const t of ['Banbury', 'Banbury by 17:15', 'from Banbury after 08:00']) {
            const { j, html, text } = answer(t, day(5, 16, 2027));
            assert.equal(j.beyond, true, t);
            assert.doesNotMatch(html, /tr-jr-first|Scheduled/, t);
            assert.match(text, /^The timetables on this page end on Saturday 15 May, so they have no trains for Sunday 16 May\. Check the journey planner/, t);
        }
    });
});

// ── Find a train, as the PAGE answers it ─────────────────────────────────────────────────────────────────────────────
// trains-cards.js → `lookupAnswer`, the production path from the box to the words, which the box itself calls: the question
// read, the date from London's clock (`journeyDateAt`), the trains still to leave (`leaving`), the words drawn. The clock
// is a UTC instant read as London's (`londonNow`), so the answer is London's on any machine.

/**
 * Type `typed` into Find a train at `instant` and press Enter; the answer's words, and whether the page would redraw it
 * each minute (`followsClock`, which `lookupFollowsClock` asks). The day tab is the one the page opens on, the railway
 * day's, unless `day` is given.
 * @param {string} typed @param {string} instant UTC @param {'SX'|'SO'|'SU'} [day]
 */
function onPage(typed, instant, day) {
    const now = londonNow(Date.parse(instant));
    const { html } = lookupAnswer(typed, day ?? dayKindOf(railwayToday(now)), now);
    assert.ok(html, `${typed}: the page answered`);
    return { html, text: words(html), follows: followsClock(parseQuestion(typed, now), now) };
}

// ONE DECISION WITH NEXT OUT (an outside review of v29.65, 17 Dec 2026): at midnight on Good Friday Next out called the
// 00:01 to Oxford a reference time, and Find a train gave it as the next "Scheduled" train with no word of Good Friday —
// it is filed under Thursday's railway day, and the answer judged the day, not the date the train leaves on. Both now ask
// the one rule (`referenceOf`, trains-service-day.js).
describe('Find a train and Next out agree on a train that leaves on a holiday (trains-service-day.js)', () => {
    test('"Oxford" at 00:00 on Good Friday: the 00:01, not "Scheduled", under Good Friday\'s note', async () => {
        const { html, text } = onPage('Oxford', '2027-03-26T00:00:00Z');
        assert.match(text, /00:01 to Oxford/, 'premise: the 00:01 is the answer');
        assert.match(text, /^Thursday 25 March .*Good Friday’s trains are not on this page — these are an ordinary Thursday’s\./, text);
        assert.doesNotMatch(html, /tr-jr-sched/, 'a time that leaves on Good Friday was called "Scheduled"');
        const { nextOut } = await import('../trains-next.js');
        const next = nextOut(londonNow(Date.parse('2027-03-26T00:00:00Z')), { timetables: TIMETABLES, dates });
        assert.equal(next.trains.find(x => x.dep === '00:01')?.reference, 'Good Friday', 'and Next out says the same of it');
    });
    test('an ordinary midnight keeps "Scheduled": the rule is the holiday, not the hour', () => {
        const { html } = onPage('Oxford', '2026-12-16T00:00:00Z');
        assert.match(html, /tr-jr-sched/);
    });
    test('the asked day\'s trains decide, not tomorrow\'s: "Oxford" at 23:50 on New Year\'s Eve lists the 00:01 too, and says so', () => {
        const { html, text } = onPage('Oxford', '2026-12-31T23:50:00Z');
        assert.match(text, /New Year’s Day’s trains are not on this page/, text);
        assert.doesNotMatch(html, /tr-jr-sched/);
    });
});

// A time alone with no day typed: "00:05" at 23:50 on New Year's Eve said nothing of New Year's Day, while "today 00:05"
// and "Banbury 00:05" did — the bare time was dated only when its railway day was itself a holiday (24h review, 20 Dec 2026).
describe('a time alone whose train leaves on a holiday says so, as "today" with it does', () => {
    for (const [iso, holiday] of [['2026-12-31T23:50:00Z', 'New Year’s Day'], ['2027-01-01T00:02:00Z', 'New Year’s Day'], ['2026-12-27T23:50:00Z', 'Christmas bank holiday']]) {
        test(`"00:05" at ${iso}`, () => {
            const { text } = onPage('00:05', iso);
            assert.match(text, new RegExp(`${holiday}.*trains are not on this page`), text);
            assert.equal(text.match(/trains are not on this page/g)?.length, onPage('today 00:05', iso).text.match(/trains are not on this page/g)?.length, 'the same note as "today 00:05"');
        });
    }
    test('an ordinary midnight says nothing of a holiday', () => {
        assert.doesNotMatch(onPage('00:05', '2026-12-16T23:50:00Z').text, /trains are not on this page/);
    });
});

describe('a deadline from 03:00 to 04:59 is the end of tonight, never tomorrow\'s start (Trains audit, 4 Dec 2026)', () => {
    // "by 4am" asked at 23:00 answered "No train to Aylesbury arrives by 04:00 tomorrow", though the 00:10 arrives at
    // 01:28; only an exact 03:00 was read as the night's end. "By 3am tonight" was read as Tuesday night.
    for (const typed of ['Aylesbury by 4am', 'Aylesbury arriving by 3.30am', 'Aylesbury by 4am tonight', 'Aylesbury by 3am tonight', 'Aylesbury by 3am']) {
        test(`at 23:00 on Monday, "${typed}" is tonight's last train`, () => {
            const { text } = onPage(typed, '2026-11-30T23:00:00Z');
            assert.match(text, /^Monday 30 November .* Last train to Aylesbury arriving by 0[34]:[03]0: it leaves after midnight, early on Tuesday 1 December 00:10 to Aylesbury , via High Wycombe Arrives at Aylesbury at 01:28/, text);
            assert.doesNotMatch(text, /has passed|No train/);
        });
    }
    test('a deadline after the night, "by 5am", is still the morning\'s', () => {
        assert.match((onPage('Aylesbury by 5am', '2026-11-30T23:00:00Z')).text, /Tuesday 1 December/);
    });
});

describe('Find a train, as a member asks it (Trains audit, 4 Dec 2026)', () => {
    test('"first train … by 9am" at 08:10 answers, rather than asking which, when both readings give the same train', () => {
        const { text } = onPage('first train to Aylesbury by 9am', '2026-11-30T08:10:00Z');
        assert.doesNotMatch(text, /Which did you mean/);
        assert.match(text, /08:27/);
        // …and still asks where they differ: at 05:00 the day's first is not the last there by 09:00.
        assert.match((onPage('first train to Aylesbury by 9am', '2026-11-30T05:00:00Z')).text, /Which did you mean/);
    });
    test('after midnight, "first train" is this morning\'s, never "the 06:35 has left"', () => {
        const { text } = onPage('first train to Aylesbury', '2026-12-01T00:30:00Z');
        assert.match(text, /^Tuesday 1 December .* First train to Aylesbury 06:35 /);
        assert.doesNotMatch(text, /has left/);
    });
    test('after midnight, a last train leaving after midnight says which morning it leaves on', () => {
        const { text } = onPage('last train to Aylesbury', '2026-12-01T00:30:00Z');
        assert.match(text, /Last train today: it leaves after midnight, early on Wednesday 2 December .* 00:10 /);
    });
    test('"five to midnight" is 23:55 and "half past midnight" 00:30; "quarter to noon" 11:45 and "half past noon" 12:30', () => {
        const at = (/** @type {string} */ typed, /** @type {Date} */ now) => parseQuestion(typed, now).time;
        const evening = new Date(2026, 10, 30, 22, 0), morning = new Date(2026, 10, 30, 8, 0);
        assert.equal(at('Aylesbury five to midnight', evening), '23:55');
        assert.equal(at('Aylesbury half past midnight', evening), '00:30');
        assert.equal(at('Aylesbury quarter to noon', morning), '11:45');
        assert.equal(at('Aylesbury half past noon', morning), '12:30');
        assert.equal(parseQuestion('Aylesbury five to midnight', evening).unread, '', 'nothing is left over');
    });
    test('"first Aylesbury train", "last Aylesbury train" and "final train" are read', () => {
        const now = new Date(2026, 10, 30, 12, 0);
        assert.equal(parseQuestion('first Aylesbury train', now).first, true);
        assert.equal(parseQuestion('last Aylesbury train', now).last, true);
        assert.equal(parseQuestion('final train to Aylesbury', now).last, true);
        assert.equal(parseQuestion('first Aylesbury train', now).place.toLowerCase(), 'aylesbury');
    });
    test('"Aylesbury and back" goes out first; "Aylesbury coming back" still comes back', () => {
        const now = new Date(2026, 10, 30, 12, 0);
        assert.equal(parseQuestion('Aylesbury and back after 17:00', now).dir, 'out');
        assert.equal(parseQuestion('Aylesbury coming back after 17:00', now).dir, 'in');
    });
    test('"in 20 minutes" is asked for a clock time, never steered to 20:00', () => {
        const { text } = onPage('Banbury in 20 minutes', '2026-11-30T12:00:00Z');
        assert.match(text, /^“in 20 minutes” is a wait, not a time this box reads — type the clock time you mean, such as 17:15\.$/);
        assert.doesNotMatch(text, /20:00/);
        assert.match((onPage('Banbury 9', '2026-11-30T12:00:00Z')).text, /09:00, 9am or 9pm/, 'a bare hour keeps its own hint');
    });
});

describe('"get to Aylesbury from London 5pm" asks: leaving London from 17:00, or there by 17:00 (4 Dec 2026)', () => {
    const now = new Date(2026, 10, 30, 12, 0);
    test('read as unclear only where nothing says which', () => {
        assert.equal(parseQuestion('get to Aylesbury from London 5pm', now).unclear, 'leaveOrBy');
        for (const q of ['get to Aylesbury from London by 5pm', 'get to Aylesbury 5pm', 'get to Aylesbury from London 5pm latest',
            'Aylesbury from London at 5pm']) assert.equal(parseQuestion(q, now).unclear, '', q);
    });
    test('the page asks, and each button asks the reading it names', () => {
        const { html, text } = onPage('get to Aylesbury from London 5pm', '2026-11-30T12:00:00Z');
        assert.match(text, /could mean trains leaving London Marylebone from 17:00, or the last one that gets to Aylesbury by 17:00/);
        const asks = [...html.matchAll(/data-ask="([^"]+)">([^<]+)</g)].map(m => [m[2], m[1]]);
        assert.deepEqual(asks.map(a => a[0]), ['Leaving from 17:00', 'Arriving by 17:00']);
        assert.match((onPage(asks[0][1], '2026-11-30T12:00:00Z')).text, /leaving after 17:00 17:11 /, asks[0][1]);
        assert.match((onPage(asks[1][1], '2026-11-30T12:00:00Z')).text, /arriving by 17:00 15:57 /, asks[1][1]);
    });
});

describe('which way a trip back, or a train leaving FOR a place, goes (4 Dec 2026)', () => {
    const now = new Date(2026, 10, 30, 17, 0);
    const dir = (/** @type {string} */ typed) => parseQuestion(typed, now).dir;
    test('"back home to Banbury", "get back to Oxford", "returning home to Banbury" go out to that station', () => {
        for (const q of ['last train back home to Banbury', 'returning home to Banbury', 'how do I get back to Oxford tonight',
            'last train back up to Banbury', 'come back to Aylesbury after 9pm']) assert.equal(dir(q), 'out', q);
    });
    test('"back from", "coming back" and "and back" keep their ways', () => {
        assert.equal(dir('back from Banbury'), 'in');
        assert.equal(dir('Aylesbury coming back after 17:00'), 'in');
        assert.equal(dir('Aylesbury coming back for the football'), 'in');
        assert.equal(dir('Aylesbury and back after 17:00'), 'out');
    });
    test('"leave for Banbury", "depart for Oxford", "leaving for Oxford" go out; "leaving Banbury" comes in', () => {
        for (const q of ['when does the next train leave for Banbury', 'what time does the train leave for Banbury',
            'when does the train depart for Oxford', 'the train leaving for Oxford after 6pm']) assert.equal(dir(q), 'out', q);
        assert.equal(dir('leaving Banbury after 5pm'), 'in');
    });
    test('"from 9 to noon" and "from 11 to midnight" are a span, never read as 11:51 or 23:49', () => {
        assert.equal(parseQuestion('Aylesbury from 9 to noon tomorrow', now).time, null);
        assert.equal(parseQuestion('trains to Aylesbury from 11 to midnight', now).time, null);
        assert.equal(parseQuestion('Aylesbury five to midnight', now).time, '23:55', 'minutes to midnight are still read');
    });
});

describe('a deadline offers no train that has already gone', () => {
    test('17:00 on Monday 30 November, "Aylesbury by 17:15": none still to leave gets there — the next to leave, with when it arrives', () => {
        const { text } = onPage('Aylesbury by 17:15', '2026-11-30T17:00:00Z');
        for (const gone of ['16:11', '15:57', '15:27']) assert.ok(!text.includes(gone), `the ${gone} has gone: ${text}`);
        assert.match(text, /^Monday 30 November .* No train to Aylesbury still to leave today arrives by 17:15\. Next train to Aylesbury 17:11 to Aylesbury , via Amersham Arrives at Aylesbury at 18:09 /);
    });
    test('17:40, "from High Wycombe by 18:00": not the 17:17, 17:10 or 16:51 — the 17:40, arriving 18:22', () => {
        const { text } = onPage('from High Wycombe by 18:00', '2026-11-30T17:40:00Z');
        for (const gone of ['17:17', '17:10', '16:51']) assert.ok(!text.includes(gone), `the ${gone} has gone: ${text}`);
        assert.match(text, /No train from High Wycombe to London Marylebone still to leave today arrives by 18:00\. Next train from High Wycombe to London Marylebone 17:40 from High Wycombe to London Marylebone Arrives at London Marylebone at 18:22/);
    });
    test('01:00, "Aylesbury by 01:30": not the 00:10 — none tonight, and the first train today', () => {
        const { text } = onPage('Aylesbury by 01:30', '2026-12-01T01:00:00Z');
        assert.ok(!text.includes('00:10'), text);
        assert.match(text, /No train to Aylesbury still to leave tonight arrives by 01:30\. First train today Tuesday 1 December .* 06:35 to Aylesbury Vale Parkway , via Amersham Arrives at Aylesbury at 07:34/);
    });
    test('trains still to leave are offered, and each goes from the answer as it leaves', () => {
        const early = onPage('Aylesbury by 17:15', '2026-11-30T15:26:00Z');
        assert.match(early.text, /Last train to Aylesbury arriving by 17:15 16:11 .* Earlier trains 15:57 .* 15:27 to Aylesbury/);
        const later = onPage('Aylesbury by 17:15', '2026-11-30T15:28:00Z');
        assert.match(later.text, /Last train to Aylesbury arriving by 17:15 16:11 .* Earlier trains 15:57 to Aylesbury/);
        assert.ok(!later.text.includes('15:27'), 'the 15:27 has gone');
        assert.equal(later.follows, true, 'so the page redraws a deadline as the minute turns');
        // A train leaving this minute still counts, as "the next train" does.
        assert.match((onPage('Aylesbury by 17:15', '2026-11-30T15:27:00Z')).text, /15:27 to Aylesbury/);
    });
    test('a deadline gone today is answered for tomorrow, and says so first', () => {
        const { text } = onPage('Aylesbury by 09:00', '2026-11-30T17:40:00Z');
        assert.match(text, /^09:00 has passed today, so this answer is for tomorrow\. For the next train from now, type “Aylesbury”\. Tuesday 1 December .* Last train to Aylesbury arriving by 09:00 07:57 to Aylesbury , via Amersham Arrives at Aylesbury at 08:56/);
        assert.match((onPage('from Aylesbury by 09:00', '2026-11-30T17:40:00Z')).text, /^09:00 has passed today, so this answer is for tomorrow\. For the next train from now, type “from Aylesbury”\./);
        // Not on another day chosen, nor before the deadline: nothing moved, so nothing is said.
        assert.doesNotMatch((onPage('Aylesbury by 09:00', '2026-11-30T17:40:00Z', 'SO')).text, /has passed/);
        assert.doesNotMatch((onPage('Aylesbury by 17:15', '2026-11-30T17:15:00Z')).text, /has passed/);
    });
    test('another day\'s deadline is that whole day\'s: Saturdays, on a Monday, offers Saturday\'s trains from the start', () => {
        const { text } = onPage('Aylesbury by 09:00', '2026-11-30T17:40:00Z', 'SO');
        assert.match(text, /^Saturday 5 December .* Last train to Aylesbury arriving by 09:00 /);
    });
    test('every quarter hour of a day, every deadline: each train offered leaves from now and gets there in time; the first is the last to leave that does', () => {
        const mon = day(11, 30);
        const all = legs(TIMETABLES.now.SX.dep, 'AYS', mon, 'out');
        for (let n = 4 * 60; n < 24 * 60; n += 15) {
            const now = `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
            for (let m = n; m < 24 * 60; m += 30) {
                const at = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
                const j = journey({ crs: 'AYS', at, date: mon, timetables: TIMETABLES, dates, by: true, leaving: now });
                const ok = (/** @type {{ dep: string|null, arrives: string|null }} */ x) => serviceMinutes(/** @type {string} */ (x.dep)) >= serviceMinutes(now)
                    && serviceMinutes(/** @type {string} */ (x.arrives)) <= serviceMinutes(at);
                assert.ok(j.trains.every(ok), `${now}, by ${at}: one offered has gone or gets there late`);
                const latest = all.filter(ok).map(x => serviceMinutes(/** @type {string} */ (x.dep))).sort((a, b) => b - a)[0];
                assert.equal(j.trains.length ? serviceMinutes(/** @type {string} */ (j.trains[0].dep)) : undefined, latest, `${now}, by ${at}`);
                if (!j.trains.length && j.next && isoDate(j.next.date) === isoDate(mon)) {
                    assert.ok(serviceMinutes(/** @type {string} */ (j.next.trains[0].dep)) >= serviceMinutes(now), `${now}, by ${at}: the next has gone`);
                }
            }
        }
    });
});

describe('"arriving Marylebone", "in London": a train coming back, by when it gets to London', () => {
    test('"Aylesbury arriving Marylebone by 9am" on Monday 14 December: the 07:58 from Aylesbury, arriving 08:56', () => {
        const { text } = onPage('Aylesbury arriving Marylebone by 9am', '2026-12-14T05:00:00Z');
        assert.match(text, /Last train from Aylesbury to London Marylebone arriving by 09:00 07:58 from Aylesbury to London Marylebone , via Amersham Arrives at London Marylebone at 08:56/);
        assert.doesNotMatch(text, /Answering for/);
    });
    test('every way of saying it, and the ways that already worked', () => {
        const read = (/** @type {string} */ t) => { const q = parseQuestion(t); return `${q.place} | ${q.time} | ${q.dir} | ${q.cue}`; };
        for (const t of ['Aylesbury arriving Marylebone by 9am', 'Aylesbury reaching Marylebone by 9am', 'Aylesbury in London by 9am',
            'Aylesbury, arriving London 9am', 'Aylesbury to Marylebone by 9am', 'Aylesbury get to Marylebone by 9am', 'Aylesbury arrive London Marylebone by 09:00']) {
            assert.equal(read(t), 'Aylesbury | 09:00 | in | by', t);
        }
        assert.equal(read('Princes Risborough 7.05am arriving London'), 'Princes Risborough | 07:05 | in | by');
        // Leaving London is still the way out, whatever follows.
        assert.equal(read('leaving London arriving Aylesbury by 9am'), 'Aylesbury | 09:00 | out | by');
    });
});

describe('"before", "until" and "no later than" are deadlines — never the first train after', () => {
    test('read as "by"', () => {
        for (const t of ['Aylesbury before 17:15', 'Aylesbury until 17:15', 'Aylesbury no later than 17:15', 'Aylesbury, not later than 5.15pm', 'Aylesbury till 17:15']) {
            const q = parseQuestion(t);
            assert.deepEqual([q.place, q.time, q.cue], ['Aylesbury', '17:15', 'by'], t);
        }
    });
    test('answered as the last train that gets there by then', () => {
        const { text } = onPage('Aylesbury before 17:15', '2026-11-27T12:00:00Z');
        assert.match(text, /Last train to Aylesbury arriving by 17:15 16:11 /);
        assert.doesNotMatch(text, /First train .* leaving after 17:15|17:30/);
    });
});

describe('Marylebone named first, with the other station later in the line', () => {
    const read = (/** @type {string} */ t) => { const q = parseQuestion(t); return `${q.place} | ${q.time} | ${q.dir} | ${q.cue}`; };
    test('"Marylebone 17:15 to Aylesbury" goes out; "London Marylebone from Banbury" and "London from Aylesbury" come back', () => {
        assert.equal(read('Marylebone 17:15 to Aylesbury'), 'Aylesbury | 17:15 | out | after');
        assert.equal(read('Marylebone, after 17:15, to Aylesbury'), 'Aylesbury | 17:15 | out | after');
        assert.equal(read('Marylebone from 17:15 to Aylesbury'), 'Aylesbury | 17:15 | out | after', '"from" before a time is the time\'s');
        assert.equal(read('London Marylebone from Banbury'), 'Banbury | null | in | ');
        assert.equal(read('London from Aylesbury'), 'Aylesbury | null | in | ');
    });
    test('each finds its station and answers', () => {
        assert.match((onPage('Marylebone 17:15 to Aylesbury', '2026-11-27T12:00:00Z')).text, /First train to Aylesbury leaving after 17:15 17:30 to Aylesbury Vale Parkway/);
        assert.match((onPage('London Marylebone from Banbury', '2026-11-27T12:00:00Z')).text, /Next train from Banbury to London Marylebone 12:05 from Banbury/);
        assert.match((onPage('London from Aylesbury', '2026-11-27T12:00:00Z')).text, /Next train from Aylesbury to London Marylebone 12:15 from Aylesbury/);
    });
});

describe('Christmas Day in the overview is the CALENDAR\'s day', () => {
    /** The overview's Christmas note at `instant`, on a page holding it (fake-dom.mjs). @param {import('node:test').TestContext} t @param {string} instant */
    const festive = (t, instant) => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(instant) });
        const { document } = domFrom('<p id="trFestive"></p>');
        const restore = installDom(document);
        try {
            renderOverview(phase());
            return words(/** @type {HTMLElement} */ (document.getElementById('trFestive')).innerHTML);
        } finally {
            restore();
            t.mock.timers.reset();
        }
    };
    test('said from midnight on the 25th, and gone at midnight on the 26th — not three hours late either side', async (t) => {
        for (const [instant, said] of [['2026-12-24T23:59:00Z', false], ['2026-12-25T00:30:00Z', true], ['2026-12-25T02:59:00Z', true],
            ['2026-12-25T12:00:00Z', true], ['2026-12-25T23:59:00Z', true], ['2026-12-26T00:30:00Z', false], ['2026-12-26T02:59:00Z', false]]) {
            const text = festive(t, /** @type {string} */ (instant));
            assert.equal(text.startsWith('No Chiltern trains run today, Christmas Day.'), said, `${instant}: ${text}`);
            assert.match(text, /Christmas and New Year times, and some other days until 10(?:&#160;|&nbsp;|\u00a0| )January, are not on this page/, `${instant}: the festive note itself stays`);
        }
    });
    test('Find a train in those hours still answers for the railway day: Christmas Day, then Boxing Day\'s ordinary trains', () => {
        assert.match((onPage('Aylesbury', '2026-12-26T01:00:00Z')).text, /^Friday 25 December .* No Chiltern trains run on Christmas Day\. For Boxing Day’s trains, check the journey planner/);
        assert.match((onPage('Aylesbury after 08:00', '2026-12-26T01:00:00Z')).text, /^Saturday 26 December .* Boxing Day’s trains are not on this page/);
        assert.match((onPage('Aylesbury', '2026-12-25T01:00:00Z')).text, /No more trains to Aylesbury tonight\. No Chiltern trains run on Christmas Day\./);
    });
});

describe('londonNow — the clock is London\'s, whatever the device is set to', () => {
    /** Run `f` with the process on another zone's clock, as a phone set to Paris is. @param {string} tz @param {() => void} f */
    const inZone = (tz, f) => {
        const was = process.env.TZ;
        process.env.TZ = tz;
        try { f(); } finally { if (was === undefined) delete process.env.TZ; else process.env.TZ = was; }
    };
    const hm = (/** @type {Date} */ d) => `${d.toDateString()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    for (const tz of ['Europe/London', 'Europe/Paris', 'America/New_York', 'Asia/Kolkata']) {
        test(`on a device set to ${tz}: either side of the October clock change, after the March one, and the railway day after midnight`, () => {
            inZone(tz, () => {
                assert.equal(hm(londonNow(Date.UTC(2026, 9, 24, 16, 20))), 'Sat Oct 24 2026 17:20', 'British Summer Time');
                assert.equal(hm(londonNow(Date.UTC(2026, 9, 26, 16, 20))), 'Mon Oct 26 2026 16:20', 'Greenwich Mean Time');
                assert.equal(hm(londonNow(Date.UTC(2026, 10, 28, 2, 30))), 'Sat Nov 28 2026 02:30');
                assert.equal(dayKindOf(railwayToday(londonNow(Date.UTC(2026, 10, 28, 2, 30)))), 'SX', 'still Friday night on the railway');
                assert.equal(hm(londonNow(Date.UTC(2027, 2, 29, 8, 0))), 'Mon Mar 29 2027 09:00', 'after the March change');
            });
        });
    }
    test('premise: the zone a test sets is the one the process reads', () => {
        inZone('Europe/Paris', () => assert.equal(new Date(Date.UTC(2026, 10, 27, 16, 30)).getHours(), 17));
    });
    // The header's one hour a year, pinned where it says it falls: the device's own spring-forward day, at London's 02:00–02:59.
    // Held at the last minute before the device's gap, so the railway day is still the night before's, as London's is
    // (external review, 3 Dec 2026: it read 03:30, and New York's railway day turned to Sunday an hour early).
    test('the hour it cannot hold is the DEVICE\'s spring-forward: Paris on 28 March 2027, New York and Los Angeles on 14 March', () => {
        const at = { us: Date.UTC(2027, 2, 14, 2, 30), uk: Date.UTC(2027, 2, 28, 1, 30) };   // 02:30 GMT; 02:30 BST, just after London's change
        for (const tz of ['America/New_York', 'America/Los_Angeles']) {
            inZone(tz, () => {
                assert.equal(hm(londonNow(at.us)), 'Sun Mar 14 2027 01:59', tz); assert.equal(hm(londonNow(at.uk)), 'Sun Mar 28 2027 02:30', tz);
                assert.equal(dayKindOf(railwayToday(londonNow(at.us))), 'SO', `${tz}: still Saturday night on the railway, as in London`);
            });
        }
        inZone('Europe/Paris', () => {
            assert.equal(hm(londonNow(at.uk)), 'Sun Mar 28 2027 01:59'); assert.equal(hm(londonNow(at.us)), 'Sun Mar 14 2027 02:30');
            assert.equal(dayKindOf(railwayToday(londonNow(at.uk))), 'SO', 'Paris: still Saturday night on the railway');
        });
        inZone('Europe/London', () => assert.equal(dayKindOf(railwayToday(londonNow(at.us))), 'SO', 'London itself'));
        inZone('Europe/London', () => { assert.equal(hm(londonNow(at.uk)), 'Sun Mar 28 2027 02:30'); assert.equal(hm(londonNow(at.us)), 'Sun Mar 14 2027 02:30'); });
    });
});

// ── Leave by, arrive by, or either (external review, v27.70) ─────────────────────────────────────────────────────────
// "Marylebone to Aylesbury departing before 17:15" was answered with the 16:11, the last to ARRIVE by 17:15 — the passenger
// wanted to LEAVE by 17:15, on the 17:11; "get to London at 9am from Aylesbury" was a guess, answered with the 09:18 leaving
// Aylesbury after 09:00, when the 07:58 gets there at 09:00; and a bare "Aylesbury before 17:15" chose one reading silently.

describe('"leaving before", "departing by": a deadline to LEAVE by', () => {
    const read = (/** @type {string} */ t) => { const q = parseQuestion(t); return `${q.place} | ${q.time} | ${q.dir} | ${q.cue}`; };
    test('read as leaving by, either way, and wherever the London end is named', () => {
        for (const t of ['Marylebone to Aylesbury departing before 17:15', 'Aylesbury leaving before 17:15', 'Aylesbury, leaving by 17:15',
            'Aylesbury depart until 17:15', 'Aylesbury, leave by 5.15pm', 'leaving before 17:15 to Aylesbury', 'leaving Marylebone before 17:15 to Aylesbury',
            'Aylesbury departs till 17:15']) {
            assert.equal(read(t), 'Aylesbury | 17:15 | out | leaveBy', t);
            assert.equal(parseQuestion(t).either, '', `${t}: nothing left to choose`);
        }
        for (const t of ['from Aylesbury leaving before 9am', 'leaving Aylesbury before 9am', 'leaving Aylesbury by 9am', 'Aylesbury to London leaving before 9am']) {
            assert.equal(read(t), 'Aylesbury | 09:00 | in | leaveBy', t);
        }
        // An arrival word still wins over the place it opens: "leaving London arriving Aylesbury by 9am" is an arrival.
        assert.equal(read('leaving London arriving Aylesbury by 9am'), 'Aylesbury | 09:00 | out | by');
        assert.equal(read('Aylesbury arriving before 17:15'), 'Aylesbury | 17:15 | out | by');
        // Leaving AT a time is still the time it leaves, as it always was.
        assert.equal(read('Aylesbury, leaving 17:15'), 'Aylesbury | 17:15 | out | after');
        assert.equal(read('leaving Aylesbury at 17:15'), 'Aylesbury | 17:15 | in | after', 'a leaving word says which (owner, 15 Dec 2026)');
    });
    test('the reviewer\'s question on Monday 30 November: the 17:11, then the 16:41 and the 16:11 — never the 16:11 alone', () => {
        for (const typed of ['Marylebone to Aylesbury departing before 17:15', 'Aylesbury leaving before 17:15']) {
            const { text } = onPage(typed, '2026-11-30T12:00:00Z');
            assert.match(text, /^Monday 30 November .* Last train to Aylesbury leaving by 17:15 17:11 to Aylesbury , via Amersham Gets there at 18:09 .*Earlier trains 16:41 to Aylesbury Vale Parkway .* 16:11 to /, typed);
            assert.doesNotMatch(text, /arriving by|Answering for|Leave by 17:15 or arrive/, typed);
        }
    });
    test('coming back: "from Aylesbury leaving before 9am" is the last train to leave Aylesbury by 09:00', () => {
        const { text } = onPage('from Aylesbury leaving before 9am', '2026-11-30T05:00:00Z');
        assert.match(text, /Last train from Aylesbury to London Marylebone leaving by 09:00 08:44 from Aylesbury to London Marylebone .* Gets to London Marylebone at 09:49 .*Earlier trains 08:14 .* 07:58 /);
    });
    test('trains still to leave only; none left by the time, the next to leave; a time gone today, tomorrow\'s', () => {
        const later = onPage('Aylesbury leaving by 17:15', '2026-11-30T16:50:00Z');
        assert.match(later.text, /Last train to Aylesbury leaving by 17:15 17:11 /);
        for (const gone of ['16:41', '16:11']) assert.ok(!later.text.includes(gone), `the ${gone} has gone: ${later.text}`);
        assert.equal(later.follows, true, 'redrawn as the minute turns, as a deadline to arrive by is');
        const none = onPage('Aylesbury leaving by 17:15', '2026-11-30T17:12:00Z');
        assert.match(none.text, /No more trains to Aylesbury leave by 17:15 today\. Next train to Aylesbury 17:30 to /);
        const passed = onPage('Aylesbury leaving by 09:00', '2026-11-30T17:40:00Z');
        assert.match(passed.text, /^09:00 has passed today, so this answer is for tomorrow\. .* Tuesday 1 December .* Last train to Aylesbury leaving by 09:00 /);
    });
    test('every quarter hour, every deadline: each train offered leaves from now and by the time; the first is the last that does', () => {
        const mon = day(11, 30);
        for (const dir of /** @type {const} */ (['out', 'in'])) {
            const all = legs(TIMETABLES.now.SX[dir === 'out' ? 'dep' : 'arr'], 'AYS', mon, dir);
            for (let n = 4 * 60; n < 24 * 60; n += 15) {
                const now = `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
                for (let m = n; m < 24 * 60; m += 30) {
                    const at = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
                    const j = journey({ crs: 'AYS', at, date: mon, timetables: TIMETABLES, dates, dir, leaveBy: true, leaving: now });
                    assert.equal(j.leaveBy, true);
                    assert.equal(j.by, false, 'never read as arriving by');
                    const ok = (/** @type {{ dep: string|null }} */ x) => serviceMinutes(/** @type {string} */ (x.dep)) >= serviceMinutes(now)
                        && serviceMinutes(/** @type {string} */ (x.dep)) <= serviceMinutes(at);
                    assert.ok(j.trains.every(ok), `${dir} ${now}, leaving by ${at}: one offered has gone or leaves late`);
                    const latest = all.filter(ok).map(x => serviceMinutes(/** @type {string} */ (x.dep))).sort((a, b) => b - a)[0];
                    assert.equal(j.trains.length ? serviceMinutes(/** @type {string} */ (j.trains[0].dep)) : undefined, latest, `${dir} ${now}, by ${at}`);
                }
            }
        }
    });
    test('a chip writes it back as leaving by', () => {
        assert.equal(questionText('Aylesbury', parseQuestion('aylsbury leaving before 17:15')), 'Aylesbury, leaving by 17:15');
        assert.equal(read(questionText('Aylesbury', parseQuestion('from aylsbury departing by 9am'))), 'Aylesbury | 09:00 | in | leaveBy');
    });
});

describe('"get to London at 9am", "be in London by 9am": a deadline to ARRIVE by', () => {
    const read = (/** @type {string} */ t) => { const q = parseQuestion(t); return `${q.place} | ${q.time} | ${q.dir} | ${q.cue}`; };
    test('read as arriving by, with no reading to choose', () => {
        for (const t of ['get to London at 9am from Aylesbury', 'get to Marylebone for 9am from Aylesbury', 'be in London by 9am from Aylesbury',
            'be at Marylebone for 9am from Aylesbury', 'from Aylesbury, get into London at 9am', 'Aylesbury get to Marylebone by 9am', 'Aylesbury, be in London before 9am']) {
            assert.equal(read(t), 'Aylesbury | 09:00 | in | by', t);
            assert.equal(parseQuestion(t).either, '', t);
        }
        for (const t of ['get to Aylesbury at 17:15', 'be in Aylesbury for 17:15', 'be at Aylesbury 17:15', 'get to Aylesbury before 17:15']) {
            assert.equal(read(t), 'Aylesbury | 17:15 | out | by', t);
        }
    });
    test('the reviewer\'s question: the 07:58 from Aylesbury, arriving 09:00 on 30 November and 08:56 on 14 December — never the 09:18', () => {
        const nov = onPage('get to London at 9am from Aylesbury', '2026-11-30T05:00:00Z');
        assert.match(nov.text, /Last train from Aylesbury to London Marylebone arriving by 09:00 07:58 from Aylesbury to London Marylebone , via Amersham Arrives at London Marylebone at 09:00/);
        assert.doesNotMatch(nov.text, /09:18|Answering for/);
        const dec = onPage('get to Marylebone for 9am from Aylesbury', '2026-12-14T05:00:00Z');
        assert.match(dec.text, /Last train from Aylesbury to London Marylebone arriving by 09:00 07:58 from Aylesbury to London Marylebone , via Amersham Arrives at London Marylebone at 08:56/);
    });
});

describe('a bare "before", "until" or "till": answered as arriving by, with leaving by offered', () => {
    test('the word is kept; "by", "no later than" and a word that says which are not offered a choice', () => {
        for (const [t, w] of [['Aylesbury before 17:15', 'before'], ['Aylesbury until 17:15', 'until'], ['Aylesbury till 17:15', 'till'], ['from Aylesbury before 9am', 'before']]) {
            const q = parseQuestion(t);
            assert.deepEqual([q.cue, q.either], ['by', w], t);
        }
        for (const t of ['Aylesbury by 17:15', 'Aylesbury no later than 17:15', 'Aylesbury, arriving before 17:15', 'Aylesbury leaving before 17:15', 'Aylesbury, after 17:15']) {
            assert.equal(parseQuestion(t).either, '', t);
        }
        // A station chip keeps the question as it was asked, so the choice is still offered.
        assert.equal(questionText('Aylesbury', parseQuestion('aylsbury before 17:15')), 'Aylesbury, before 17:15');
    });
    test('the answer says how it was taken, and offers both readings as chips that ask again', () => {
        const { html, text } = onPage('Aylesbury before 17:15', '2026-11-30T12:00:00Z');
        assert.match(text, /^Answering for trains arriving at Aylesbury by 17:15\. Leave by 17:15 or arrive by 17:15\? Leave by 17:15 Arrive by 17:15 Monday 30 November .* Last train to Aylesbury arriving by 17:15 16:11 /);
        const asks = [...html.matchAll(/data-ask="([^"]+)"/g)].map(m => m[1]);
        assert.deepEqual(asks, ['Aylesbury, leaving by 17:15', 'Aylesbury, arriving by 17:15']);
        // Each chip's question, asked, is that reading — and asks nothing more.
        const leave = onPage(asks[0], '2026-11-30T12:00:00Z');
        assert.match(leave.text, /^Monday 30 November .* Last train to Aylesbury leaving by 17:15 17:11 /);
        const arrive = onPage(asks[1], '2026-11-30T12:00:00Z');
        assert.match(arrive.text, /^Monday 30 November .* Last train to Aylesbury arriving by 17:15 16:11 /);
        for (const a of [leave, arrive]) assert.ok(!a.html.includes('data-ask'), a.text);
        // Coming back, the chips keep the way.
        const back = onPage('from Aylesbury till 9am', '2026-11-30T05:00:00Z');
        assert.match(back.text, /^Answering for trains arriving at London Marylebone by 09:00\. Leave by 09:00 or arrive by 09:00\?/);
        assert.deepEqual([...back.html.matchAll(/data-ask="([^"]+)"/g)].map(m => m[1]), ['from Aylesbury, leaving by 09:00', 'from Aylesbury, arriving by 09:00']);
        // "By" alone is arriving by, as people say it: no choice.
        assert.ok(!(onPage('Aylesbury by 17:15', '2026-11-30T12:00:00Z')).html.includes('data-ask'));
    });
});

// ── The ways a question is put (owner, 30 Nov 2026), as the PAGE answers them ───────────────────────────────────────
// Each reading is in test/trains-questions.mjs; here the answer the page draws from it: what it says it read, the date
// it answers for, and the train. Each instant is UTC: in November and December, London's own clock.
describe('Find a train — a 12-hour time, a day, "last train", said as read', () => {
    test('"Aylesbury 5.15" is the next 5.15 to come, and the answer says which it took and how to ask for the other', () => {
        const pm = onPage('Aylesbury 5.15', '2026-11-30T14:00:00Z');
        assert.match(pm.text, /^“5\.15” is read as 17:15\. For 05:15, type “05:15”\. Answering for trains .* Monday 30 November .* First train to Aylesbury leaving after 17:15 17:30 /);
        assert.equal(pm.follows, true, 'the reading turns as the clock passes 17:15, so the page redraws it each minute');
        const am = onPage('Aylesbury 5.15', '2026-11-30T04:00:00Z');
        assert.match(am.text, /^“5\.15” is read as 05:15\. For 17:15, type “17:15”\. .* First train to Aylesbury leaving after 05:15 06:35 /);
        // Gone today: the next one is tomorrow morning's, from tomorrow's trains, and said so.
        assert.match((onPage('Aylesbury 5.15', '2026-11-30T23:00:00Z')).text, /^“5\.15” is read as 05:15 tomorrow\. .* Tuesday 1 December /);
        // Exact forms say nothing: a leading zero, a p.m., the 24-hour clock.
        for (const typed of ['Aylesbury 05:15', 'Aylesbury 5.15pm', 'Aylesbury 17:15']) {
            assert.ok(!(onPage(typed, '2026-11-30T14:00:00Z')).html.includes('tr-readas'), typed);
        }
    });
    test('a time in words is read and said back; "tonight" makes it the evening\'s', () => {
        assert.match((onPage('Aylesbury half five', '2026-11-30T12:00:00Z')).text, /^“half five” is read as 17:30\. For 05:30, type “05:30”\. .* 17:30 to Aylesbury/);
        assert.match((onPage('Aylesbury 9.15 tonight', '2026-11-30T12:00:00Z')).text, /^“9\.15” is read as 21:15\. .* First train to Aylesbury leaving after 21:15 21:27 /);
        // "Tonight" is the evening whatever the clock says: at 19:40, "7:30 tonight" is 19:30 — the first train after it
        // tonight — never the next 07:30 tomorrow morning, which the next-one-to-come rule alone would choose.
        const late = onPage('Aylesbury 7:30 tonight', '2026-11-30T19:40:00Z');
        assert.match(late.text, /^“7:30” is read as 19:30\. .* Monday 30 November /);
        assert.doesNotMatch(late.text, /read as 07:30|Tuesday 1 December/);
    });
    test('a spaced dash inside a station\'s own name is not read as "to"', () => {
        // "Aylesbury - Marylebone" is a journey; "Haddenham - Thame Parkway" is one station, dash and all.
        for (const typed of ['Haddenham - Thame Parkway 17:15', 'Haddenham - Thame 17:15']) {
            assert.equal(findStation(parseQuestion(typed).place, STATIONS).crs, 'HDM', typed);
        }
        assert.equal(parseQuestion('Aylesbury - Marylebone 17:15').place.toLowerCase(), 'aylesbury');
    });
    test('a day named is the date answered for, said first — and past the books\' last day, no train', () => {
        const sat = onPage('Aylesbury after 17:15 on Saturday', '2026-11-30T12:00:00Z');
        assert.match(sat.text, /^“on Saturday” is read as Saturday 5 December\. Saturday 5 December .* First train to Aylesbury leaving after 17:15 17:27 /);
        assert.match((onPage('Aylesbury tomorrow', '2026-11-30T12:00:00Z')).text, /^“tomorrow” is read as Tuesday 1 December\. Tuesday 1 December .* First train to Aylesbury 06:35 /);
        const beyond = onPage('Aylesbury on Saturday', '2027-05-17T12:00:00Z');
        assert.match(beyond.text, /^“on Saturday” is read as Saturday 22 May\. The timetables on this page end on Saturday 15 May, so they have no trains for Saturday 22 May\./);
        // The chips for a bare "before" keep the day.
        assert.deepEqual([...(onPage('Aylesbury before 17:15 tomorrow', '2026-11-30T12:00:00Z')).html.matchAll(/data-ask="([^"]+)"/g)].map(m => m[1]),
            ['Aylesbury, leaving by 17:15, tomorrow', 'Aylesbury, arriving by 17:15, tomorrow']);
    });
    test('"last train to Aylesbury" is the day\'s last, then the ones before it', () => {
        const { text } = onPage('last train to Aylesbury', '2026-11-30T12:00:00Z');
        // The 00:10 leaves after midnight, on Tuesday's calendar date: said under the heading, as the next day's line says it
        // (Trains audit, 15 Dec 2026: "Monday 30 November · Last train to Aylesbury · 00:10" read as Monday's ten past midnight).
        assert.match(text, /Monday 30 November .* Last train to Aylesbury: it leaves after midnight, early on Tuesday 1 December 00:10 to Aylesbury , via High Wycombe .* Earlier trains 23:57 .* 23:16 /);
        assert.match((onPage('last train from Aylesbury', '2026-11-30T12:00:00Z')).text, /Last train from Aylesbury to London Marylebone 22:45 /);
        assert.equal(questionText('Aylesbury', parseQuestion('last train from aylsbury')), 'last train from Aylesbury');
    });
});

describe('a day named is the day the colleague means (external review, 2 Dec 2026)', () => {
    test('"Banbury Saturday after 00:01", on Wednesday 2 December: the 00:05 to Banbury, filed under Friday\'s railway day', () => {
        const { text } = onPage('Banbury Saturday after 00:01', '2026-12-02T09:00:00Z');
        assert.match(text, /^“Saturday” is read as Saturday 5 December\. After midnight, trains run in the timetable of the evening before, Friday 4 December\. /);
        assert.match(text, /First train to Banbury leaving after 00:01 00:05 to Banbury/);
        assert.doesNotMatch(text, /No more trains|08:00/);
    });
    test('the small hours of today\'s own weekday, once gone, are next week\'s; "tomorrow" after midnight is tonight\'s railway day', () => {
        const wed = new Date(2026, 11, 2, 9, 0);
        assert.equal(isoDate(/** @type {Date} */ (railwayDateAsked('wednesday', '00:30', wed))), '2026-12-08');
        assert.equal(isoDate(/** @type {Date} */ (railwayDateAsked('tomorrow', '00:30', wed))), '2026-12-02');
        assert.equal(isoDate(/** @type {Date} */ (railwayDateAsked('saturday', '03:00', wed))), '2026-12-05');
        assert.equal(railwayDateAsked('', '00:30', wed), null);
    });
    test('"Friday 17:33": only a Friday\'s trains — never the Tuesday-to-Thursday 17:33 to Birmingham Snow Hill', () => {
        const { text } = onPage('Friday 17:33', '2026-12-02T09:00:00Z');
        assert.doesNotMatch(text, /Tue to Thu/);
        // Nor the other weekdays' story: on a Tuesday to Thursday the 17:33 was the 17:33, so it is new on none of them.
        assert.doesNotMatch(text, /is a new train/);
        assert.match(text, /No Friday train leaves at exactly 17:33 in the current timetable\./);
        assert.match(text, /Friday 4 December, leaving within/);
        assert.match(text, /From 13 December the 17:37 to Birmingham Snow Hill \(Mon and Fri only\) leaves at 17:33 instead\./);
        // On a Wednesday the same train is the answer, as it was.
        assert.match((onPage('Wednesday 17:33', '2026-12-02T09:00:00Z')).text, /^The 17:33 to Birmingham Snow Hill \(Tue to Thu only\):/);
    });
    test('"tomorrow 17:30" on Christmas Eve: no Chiltern trains run — never an ordinary day\'s Aylesbury train', () => {
        const { text, html } = onPage('tomorrow 17:30', '2026-12-24T09:00:00Z');
        assert.match(text, /^No Chiltern trains run on Christmas Day\. For Boxing Day’s trains, check the journey planner ?\.$/);
        assert.doesNotMatch(html, /tr-near/);
        assert.match((onPage('saturday 17:30', '2026-12-24T09:00:00Z')).text,
            /^Boxing Day’s trains are not on this page — these are an ordinary Saturday’s\./);
    });
    test('"Aylesbury after 1:30 tonight", at 09:00: 01:30 after midnight, never 13:30', () => {
        assert.equal(parseQuestion('Aylesbury after 1:30 tonight', new Date(2026, 11, 2, 9, 0)).time, '01:30');
        assert.equal(parseQuestion('Aylesbury after 4:59 tonight', new Date(2026, 11, 2, 9, 0)).time, '04:59');
        assert.equal(parseQuestion('Aylesbury after 5:15 tonight', new Date(2026, 11, 2, 9, 0)).time, '17:15');
        assert.equal(parseQuestion('Aylesbury after 9.15 tonight', new Date(2026, 11, 2, 9, 0)).time, '21:15');
        const { text } = onPage('Aylesbury after 1:30 tonight', '2026-12-02T09:00:00Z');
        // The other half is said with its own day: "13:30 tonight" would disagree with itself (`Question.clash`).
        assert.match(text, /^“1:30” is read as 01:30\. For 13:30, type “13:30 today”\. .* No more trains to Aylesbury tonight leaving after 01:30\./);
        assert.doesNotMatch(text, /13:57/);
    });
    test('"Aylesbury before 17:00 today" on the Saturdays tab: the Leave by chip keeps "today", and answers Wednesday', () => {
        const { html } = onPage('Aylesbury before 17:00 today', '2026-12-02T09:00:00Z', 'SO');
        const asks = [...html.matchAll(/data-ask="([^"]+)"/g)].map(m => m[1]);
        assert.deepEqual(asks, ['Aylesbury, leaving by 17:00, today', 'Aylesbury, arriving by 17:00, today']);
        for (const again of asks) assert.match((onPage(again, '2026-12-02T09:00:00Z', 'SO')).text, /Wednesday 2 December/, again);
        assert.doesNotMatch((onPage(asks[0], '2026-12-02T09:00:00Z', 'SO')).text, /Saturday 5 December/);
    });
});

describe('the Trains page check, 2 December 2026', () => {
    test('a small-hours time to leave at, gone tonight: answered from now, then the coming day\'s first — never a day skipped', () => {
        const { text } = onPage('Banbury after midnight', '2026-12-05T00:30:00Z', 'SX');
        assert.match(text, /^00:00 has passed tonight, so this answer is from now\. Friday 4 December .* No more trains to Banbury tonight\. First train today Saturday 5 December .* 07:02 to /);
        assert.match((onPage('Banbury after 00:30', '2026-12-08T01:00:00Z', 'SX')).text, /First train today Tuesday 8 December .* 06:/);
        // A small-hours time still to come is tonight's, as it was.
        assert.match((onPage('Banbury after 00:01', '2026-12-05T00:00:00Z', 'SX')).text, /First train to Banbury leaving after 00:01 00:05 to Banbury/);
    });
    test('a deadline whose day has no trains: the next is the day after, never "that day"', () => {
        const { text } = onPage('Sudbury Hill Harrow by 09:00', '2026-12-07T12:00:00Z', 'SO');
        assert.doesNotMatch(text, /None that day either/);
    });
    test('"next Wednesday", asked on a Wednesday, is a week on', () => {
        assert.match((onPage('Aylesbury next Wednesday by 9am', '2026-12-02T12:00:00Z')).text, /^“next Wednesday” is read as Wednesday 9 December\./);
        assert.match((onPage('Aylesbury Wednesday by 9am', '2026-12-02T08:00:00Z')).text, /^“Wednesday” is read as Wednesday 2 December\./);
    });
    test('a time alone after midnight names the date it falls on, and says the trains are the evening before\'s', () => {
        const { text } = onPage('Friday 00:05', '2026-12-02T09:00:00Z');
        assert.match(text, /^After midnight, trains run in the timetable of the evening before, Thursday 3 December\. /);
        assert.match(text, /Friday 4 December, leaving within 15 min of 00:05/);
        assert.match((onPage('tomorrow 00:30', '2026-12-02T09:00:00Z')).text, /No Thursday train leaves at exactly 00:30 .* Thursday 3 December, leaving within/);
        assert.doesNotMatch((onPage('Friday 17:33', '2026-12-02T09:00:00Z')).text, /evening before/);
    });
    test('a time alone on Christmas Day, with no day typed: no trains run — by the RAILWAY day, so 00:00–03:00 on the 26th too', () => {
        const none = /^No Chiltern trains run on Christmas Day\. For Boxing Day’s trains, check the journey planner ?\.$/;
        assert.match((onPage('17:30', '2026-12-25T10:00:00Z')).text, none);
        assert.match((onPage('00:05', '2026-12-26T00:02:00Z')).text, none, 'the 26th\'s small hours are still Christmas Day\'s railway day');
        // The 25th's small hours are Christmas Eve's RAILWAY day — but a train then leaves on Christmas Day, so none runs (check
        // 140, 4 Dec 2026: this once listed the 00:05 to Banbury).
        assert.match((onPage('00:05', '2026-12-25T00:02:00Z')).text, none, 'the 25th\'s small hours are Christmas Day\'s calendar date');
        assert.doesNotMatch((onPage('17:30', '2026-12-24T10:00:00Z')).text, /Christmas Day/);
        // Boxing Day: the note, and that Saturday's trains, named by date.
        assert.match((onPage('17:33', '2026-12-26T10:00:00Z')).text, /^Boxing Day’s trains are not on this page — these are an ordinary Saturday’s\. .* Saturday 26 December, leaving within/);
    });
});

describe('the Trains page check, round two (2 December 2026)', () => {
    test('"today" with a time, after midnight, is the date that time next comes round — never the railway day ending', () => {
        assert.match((onPage('today 17:37', '2026-12-08T01:00:00Z')).text, /^The 17:37 to Princes Risborough \(Tue to Thu only\).* Tuesday 8 December, leaving within/);
        assert.match((onPage('today 10:00', '2026-12-19T01:00:00Z')).text, /Saturday 19 December, leaving within/);
        assert.match((onPage('today 17:00', '2026-12-25T01:00:00Z')).text, /^No Chiltern trains run on Christmas Day\./);
        assert.match((onPage('today 17:00', '2026-12-26T01:00:00Z')).text, /^Boxing Day’s trains are not on this page/);
    });
    test('"<day> night 12.30" is that day\'s own night, never the evening before\'s small hours', () => {
        // Saturday nights have no 00:05 to Banbury; Friday and Sunday nights do.
        const sat = (onPage('Banbury Saturday night 12.01', '2026-12-02T12:00:00Z')).text;
        assert.match(sat, /Saturday 5 December .* No more trains to Banbury on Saturday 5 December leaving after 00:01\./);
        assert.match((onPage('Banbury Sunday night 12.01', '2026-12-02T12:00:00Z')).text, /Sunday 6 December .* First train to Banbury leaving after 00:01 00:05 to Banbury/);
        assert.doesNotMatch((onPage('Banbury Saturday night 12.30', '2026-12-05T22:00:00Z')).text, /11 December/);
    });
    test('a station chip keeps the part of the day said', () => {
        const q = parseQuestion('Bicester tomorrow evening 7.30', new Date(2026, 11, 2, 12));
        const again = parseQuestion(questionText('Bicester North', q), new Date(2026, 11, 2, 12));
        assert.equal(questionText('Bicester North', q), 'Bicester North, after 7.30 in the evening, tomorrow');
        assert.deepEqual([again.place, again.time, again.day], ['Bicester North', '19:30', 'tomorrow']);
    });
    test('answered from now: the time said back is the one typed, never the clock', () => {
        const { text } = onPage('Banbury 1.30 tonight', '2026-12-05T02:00:00Z');
        assert.match(text, /^“1\.30” is read as 01:30 tonight\. For 13:30, type “13:30 today”\. 01:30 has passed tonight, so this answer is from now\./);
    });
    test('a small-hours deadline gone: "passed tonight", and the answer\'s date named', () => {
        assert.match((onPage('Banbury by 00:00', '2026-12-05T00:15:00Z')).text, /^00:00 has passed tonight, so this answer is for Saturday 5 December\./);
    });
    test('"by 3am" is the end of the railway day: the last train that gets there before it', () => {
        assert.match((onPage('Banbury by 3am', '2026-12-04T22:00:00Z')).text, /^Friday 4 December .* Last train to Banbury arriving by 03:00: it leaves after midnight, early on Saturday 5 December 00:05 to Banbury Arrives at Banbury at 01:26/);
    });
    test('a time typed in the small hours, on today\'s railway day, is tonight\'s in the words too', () => {
        assert.match((onPage('Aylesbury after 1:30 tonight', '2026-12-02T20:00:00Z')).text, /No more trains to Aylesbury tonight leaving after 01:30\./);
    });
});

describe('the Trains page check, round three (2 December 2026)', () => {
    test('a bare time in the small hours of 25 and 26 December: the same date a station\'s question names', () => {
        assert.match((onPage('17:30', '2026-12-25T01:00:00Z')).text, /^No Chiltern trains run on Christmas Day\./, 'a daytime time typed at 01:00 on the 25th is Christmas Day\'s');
        const boxing = (onPage('17:30', '2026-12-26T01:00:00Z')).text;
        assert.match(boxing, /^Boxing Day’s trains are not on this page .* Saturday 26 December, leaving within/, 'and at 01:00 on the 26th, Boxing Day\'s');
        assert.match((onPage('00:30', '2026-12-26T00:10:00Z')).text, /^No Chiltern trains run on Christmas Day\./, 'a small-hours time on the 26th is still Christmas night\'s');
    });
    test('03:00 as a deadline is the night\'s end: never "passed" in the small hours, and "by 3am tomorrow" is tonight\'s', () => {
        assert.doesNotMatch((onPage('Banbury by 03:00', '2026-12-05T01:00:00Z')).text, /has passed/);
        assert.match((onPage('Banbury by 3am tomorrow', '2026-12-04T14:00:00Z')).text, /Friday 4 December .* Last train to Banbury arriving by 03:00: it leaves after midnight, early on Saturday 5 December 00:05 to Banbury/);
    });
    test('03:00–04:59 said with "tonight" or a "night" is the next morning\'s', () => {
        assert.match((onPage('Banbury tonight 4am', '2026-12-04T14:00:00Z')).text, /Saturday 5 December/);
        assert.match((onPage('Banbury Saturday night 3:30', '2026-12-04T14:00:00Z')).text, /Sunday 6 December/);
    });
    test('"Friday night 1:30", asked at 01:00 on Saturday, is this night — never a week on', () => {
        const { text } = onPage('Banbury Friday night 1:30', '2026-12-05T01:00:00Z');
        assert.doesNotMatch(text, /11 December/);
        assert.match(text, /Friday 4 December/);
    });
    // ONE RULE FOR BOTH FORMS (an outside review of v30.19, 20 Dec 2026): "00:01 on 1 January 2027" said nothing of New
    // Year's Day, because the note was asked of the railway day (31 December), while "Oxford 00:01 on 1 January 2027" said
    // it; and Good Friday the same. And a window across midnight named only one date over trains that leave on two.
    test('a time alone says the holiday its trains leave on, as a station\'s question does, and names both dates across midnight', () => {
        for (const [ask, holiday, dates] of [
            ['00:01 on 1 January 2027', 'New Year’s Day', 'Thursday 31 December into Friday 1 January'],
            ['23:55 on 31 December 2026', 'New Year’s Day', 'Thursday 31 December into Friday 1 January'],
            ['00:01 on 26 March 2027', 'Good Friday', 'Thursday 25 March into Friday 26 March'],
        ]) {
            const note = `${holiday}’s trains are not on this page — these are an ordinary Thursday’s.`;
            assert.ok(onPage(ask, '2026-12-20T12:00:00Z').text.includes(note), `${ask}: the holiday said`);
            assert.ok(onPage(`Oxford ${ask}`, '2026-12-20T12:00:00Z').text.includes(note), `Oxford ${ask}: as the station form says it`);
            assert.match(onPage(ask, '2026-12-20T12:00:00Z').text, new RegExp(`${dates}, leaving within 15 min of`), `${ask}: both dates`);
        }
        const plain = onPage('17:15 on 31 December 2026', '2026-12-20T12:00:00Z').text;
        assert.doesNotMatch(plain, /trains are not on this page/, 'a time that leaves nowhere near midnight is an ordinary day\'s');
        assert.match(plain, /Thursday 31 December, leaving within/, 'one date where every train leaves on it');
        assert.match(onPage('00:20 on 1 January 2027', '2026-12-20T12:00:00Z').text, /\. Friday 1 January, leaving within/,
            'every train after midnight: the date they leave on, alone');
        assert.match(onPage('00:30 on 26 March 2027', '2026-12-20T12:00:00Z').text, /Good Friday’s trains are not on this page/,
            'with no train near it, the time asked still falls on Good Friday');
    });
    // As a station's question says it (`pastBooksAnswer`): the ended books' trains were listed under "Tuesday 1 June" (an
    // outside review of v30.19, 20 Dec 2026). With no date named the comparison stays, opened by "have ended".
    test('a time alone for a date past the books says the timetables have ended, never lists trains as if they covered it', () => {
        for (const [ask, clock, date] of [['tomorrow 17:00', '2027-05-15T13:00:00Z', 'Sunday 16 May'], ['17:15 on 1 June 2027', '2026-12-20T12:00:00Z', 'Tuesday 1 June']]) {
            const text = onPage(ask, clock).text.replace(/ \./g, '.');
            assert.equal(text, `The timetables on this page end on Saturday 15 May, so they have no trains for ${date}. Check the journey planner.`, ask);
            assert.equal(text, onPage(`Oxford ${ask}`, clock).text.replace(/ \./g, '.').replace(/^“[^”]+” is read as [^.]+\. /, '').replace(/ All trains to and from.*$/, ''), `${ask}: as the station form says it`);
        }
        assert.match((onPage('17:00', '2027-06-01T13:00:00Z')).text, /^These times come from timetables that have ended\..*leaving within/, 'no date named: the comparison stays');
    });
    test('twelve o\'clock read as night: the way to ask for midday works', () => {
        assert.match((onPage('Banbury tonight 12.30', '2026-12-04T14:00:00Z')).text, /For 12:30, type “12:30pm today”\./);
        assert.equal(parseQuestion('Banbury 12:30pm today', new Date(2026, 11, 4, 14)).time, '12:30');
        // …and with "tonight" kept, the day and the time disagree: not read, and asked (`Question.clash`).
        assert.equal(parseQuestion('Banbury tonight 12:30pm', new Date(2026, 11, 4, 14)).time, null);
    });
    test('the Leave by / Arrive by chips keep "night"', () => {
        const { html } = onPage('Banbury Saturday night before 12.30', '2026-12-04T14:00:00Z');
        const asks = [...html.matchAll(/data-ask="([^"]+)"/g)].map(m => m[1]);
        assert.ok(asks.length && asks.every(a => / in the night/.test(a)), asks.join(' | '));
        for (const again of asks) assert.match((onPage(again, '2026-12-04T14:00:00Z')).text, /Saturday 5 December/, again);
    });
    test('in the small hours, a time on the NEXT night is named by its date, never "tonight"', () => {
        assert.doesNotMatch((onPage('Banbury after 00:00 tomorrow', '2026-12-05T00:00:00Z')).text, /tonight after 00:00/);
    });
    test('a time alone names the route of a train run on to Aylesbury Vale Parkway, as Find a train does', () => {
        assert.match((onPage('13:55', '2026-12-06T09:00:00Z', 'SU')).text, /13:57 Aylesbury via Amersham on to Aylesbury Vale/);
    });
});

// ── External review, 3 December 2026 ─────────────────────────────────────────────────────────────────────────────────
describe('a half turned in reading is written back as typed: a station chip never reads it twice', () => {
    // "Quarter to twelve pm" is 11:45: counting back from twelve crosses noon, so the reader turns "pm" to "am". Written
    // back with the turned half, a station chip read it a second time, as 23:45, and offered the 00:05.
    const fri7 = new Date(2026, 10, 27, 7, 0);
    for (const [typed, time] of [['quarter to twelve pm', '11:45'], ['quarter to twelve am', '23:45'], ['quarter to twelve p.m.', '11:45'], ['quarter to twelvepm', '11:45']]) {
        test(`“Bicester after ${typed}” is ${time}, typed or through a station chip`, () => {
            const q = parseQuestion(`Bicester after ${typed}`, fri7);
            assert.equal(q.time, time);
            assert.equal(questionText('Bicester North', q), `Bicester North, after ${typed.replace('twelvepm', 'twelve pm')}`, 'the words as typed, once');
            for (const name of ['Bicester North', 'Bicester Village']) {
                const chip = questionText(name, q);
                assert.equal(parseQuestion(chip, fri7).time, time, `${chip}`);
                assert.equal(parseQuestion(questionText(name, parseQuestion(chip, fri7)), fri7).time, time, `${name}: and again`);
            }
        });
    }
});

describe('"first train to Aylesbury": the day\'s first, not the next from now', () => {
    test('read as first, kept by a chip, and not with a time', () => {
        const q = parseQuestion('first train to Aylesbury today');
        assert.deepEqual([q.place, q.first, q.time, q.day], ['Aylesbury', true, null, 'today']);
        assert.equal(questionText('Aylesbury', q), 'first train to Aylesbury, today');
        assert.equal(parseQuestion('first train from Aylesbury').dir, 'in');
        assert.equal(parseQuestion('first train to Aylesbury after 17:15').first, false, 'with a time it is that time\'s first');
        assert.equal(parseQuestion('Aylesbury').first, false);
    });
});

// ── Check 140 (4 Dec 2026): Christmas Eve's after-midnight trains, and a date typed ─────────────────────────────────────
// On Christmas Eve, the books' 00:01 to Oxford, 00:05 to Banbury and 00:10 to Aylesbury leave on CHRISTMAS DAY, when no
// Chiltern train runs — yet were offered as "Scheduled", and "last train to Oxford" was the 00:01. The test above (a question
// late on Christmas Eve) chose a station with no train after midnight, so it never met one. Each guard below was proven by
// breaking its line (scripts/mutate.mjs).

/** The stations with a train from Marylebone after midnight on Christmas Eve's railway day, in the books. */
const lateOnChristmasEve = Object.keys(STATIONS).filter(c => c !== 'MYB'
    && legs(TIMETABLES.dec.SX.dep, c, day(12, 24), 'out').some(t => Number(/** @type {string} */ (t.dep).slice(0, 2)) < 3));

describe('Christmas Eve: no train that leaves on Christmas Day is offered (4 Dec 2026)', () => {
    test('premise: Oxford, Banbury and Aylesbury have a train after midnight in Christmas Eve\'s books', () => {
        for (const crs of ['OXF', 'BAN', 'AYS']) assert.ok(lateOnChristmasEve.includes(crs), crs);
    });
    test('christmasTrain: Christmas Eve\'s small hours and Christmas Day\'s railway day; not the 23rd\'s small hours, nor Christmas Eve\'s evening', () => {
        assert.equal(christmasTrain(day(12, 24), '00:01'), true);
        assert.equal(christmasTrain(day(12, 24), '02:59'), true);
        assert.equal(christmasTrain(day(12, 24), '23:57'), false);
        assert.equal(christmasTrain(day(12, 24), null), false, 'a time not known is the railway day\'s own');
        assert.equal(christmasTrain(day(12, 25), '08:27'), true);
        assert.equal(christmasTrain(day(12, 23), '00:05'), false);
        assert.equal(christmasTrain(day(12, 26), '08:27'), false);
    });
    test('"last train to …" on 24 December is the last before midnight — for every station with a train after it', () => {
        for (const crs of lateOnChristmasEve) {
            const j = journey({ crs, at: null, date: day(12, 24), timetables: TIMETABLES, dates, last: true });
            assert.ok(j.trains.length, `${crs}: a last train before midnight`);
            for (const t of j.trains) assert.ok(Number(/** @type {string} */ (t.dep).slice(0, 2)) >= 3, `${crs}: the ${t.dep} leaves on Christmas Day`);
            const h = renderJourney(j, { crs, stations: STATIONS, asked: 'day', now: day(12, 24) });
            assert.doesNotMatch(words(h), /after midnight|25 December/, crs);
        }
        // The same question on the 23rd still has its after-midnight train: only Christmas Day's are dropped.
        assert.equal(journey({ crs: 'OXF', at: null, date: day(12, 23), timetables: TIMETABLES, dates, last: true }).trains[0].dep, '00:01');
    });
    test('"last train to Oxford" on the page: the 23:11 at noon; asked at 00:30 on the 25th, no train and the Christmas sentence', () => {
        const noon = (onPage('last train to Oxford', '2026-12-24T12:00:00Z')).text;
        assert.match(noon, /Last train to Oxford 23:11 to Banbury/);
        assert.doesNotMatch(noon, /00:01/);
        const late = (onPage('last train to Oxford', '2026-12-25T00:30:00Z')).text;
        assert.match(late, /^Thursday 24 December .* No more trains to Oxford tonight\. No Chiltern trains run on Christmas Day\. For Boxing Day’s trains, check the journey planner/);
        assert.doesNotMatch(late, /after midnight|00:01|tr-jr-first/);
    });
    test('the next train, asked just after midnight on the 25th: none, and the Christmas sentence — never the 00:05 to Banbury', () => {
        for (const [typed, gone] of [['Banbury', '00:05'], ['Oxford', '00:01'], ['Aylesbury', '00:10']]) {
            const { html, text } = onPage(typed, '2026-12-25T00:00:30Z');
            assert.match(text, new RegExp(`No more trains to ${typed} tonight\\. No Chiltern trains run on Christmas Day\\.`), typed);
            assert.doesNotMatch(html, new RegExp(`tr-jr-first|${gone}`), typed);
        }
    });
    test('"Aylesbury after 23:50" on Christmas Eve: the 23:57 — the 00:10 is not listed', () => {
        const { text } = onPage('Aylesbury after 23:50', '2026-12-24T12:00:00Z');
        assert.match(text, /First train to Aylesbury leaving after 23:50 23:57 /);
        assert.doesNotMatch(text, /00:10 to/);
    });
    test('a time alone: after midnight on Christmas Eve is Christmas Day\'s sentence, and "today 23:55" lists none after midnight', () => {
        const none = /^No Chiltern trains run on Christmas Day\. For Boxing Day’s trains, check the journey planner ?\.$/;
        for (const typed of ['00:05', 'today 00:05', 'tomorrow 00:05']) assert.match((onPage(typed, '2026-12-24T12:00:00Z')).text, none, typed);
        const late = (onPage('today 23:55', '2026-12-24T12:00:00Z')).text;
        assert.match(late, /Thursday 24 December, leaving within 15 min of 23:55 .*23:57/);
        assert.doesNotMatch(late, /00:0[15]|00:10/);
        // The 23rd's small hours are an ordinary night's.
        assert.match((onPage('today 23:55', '2026-12-23T12:00:00Z')).text, /00:01 Oxford/);
    });
});

describe('a date typed is not read as a time (4 Dec 2026)', () => {
    test('parseQuestion takes a date out of the time and reads it as the day (owner, 15 Dec 2026); one it cannot read is said unread', () => {
        for (const [typed, place, time, day, dateText] of [
            ['Aylesbury 17:00 on 24 December', 'Aylesbury', '17:00', '12-24', ''], ['Aylesbury 24 Dec 17:00', 'Aylesbury', '17:00', '12-24', ''],
            ['Aylesbury 24/12 17:00', 'Aylesbury', '17:00', '12-24', ''], ['24/12 17:00', '', '17:00', '12-24', ''],
            ['Aylesbury 25 December', 'Aylesbury', null, '12-25', ''], ['Aylesbury on 26/12', 'Aylesbury', null, '12-26', ''],
            ['Aylesbury 13 Dec', 'Aylesbury', null, '12-13', ''], ['Aylesbury 2 January', 'Aylesbury', null, '01-02', ''],
            ['Aylesbury Dec 13 17:00', 'Aylesbury', '17:00', '12-13', ''], ['Aylesbury the 24th of December 9am', 'Aylesbury', '09:00', '12-24', ''],
            ['Aylesbury 24 December 2026', 'Aylesbury', null, '2026-12-24', ''],
            // The days of Christmas and New Year by name.
            ['Aylesbury Christmas Eve', 'Aylesbury', null, '12-24', ''], ['Aylesbury xmas day 9am', 'Aylesbury', '09:00', '12-25', ''],
            ['Aylesbury Boxing Day', 'Aylesbury', null, '12-26', ''], ["Aylesbury New Year's Eve", 'Aylesbury', null, '12-31', ''],
            ['Aylesbury new years day', 'Aylesbury', null, '01-01', ''], ['Aylesbury New Year’s Day after 10:00', 'Aylesbury', '10:00', '01-01', ''],
            // A "20xx" that is not a year to come is the time, typed the way the box teaches "1715" (5 Dec 2026).
            ['Aylesbury 24 Dec 2015', 'Aylesbury', '20:15', '12-24', ''], ['24/12 2015', '', '20:15', '12-24', ''],
            // Not read, and said: an ordinal alone (which month?), two dates, a day the month does not have, and a date with
            // "tomorrow", which names its own.
            ['Aylesbury 26th', 'Aylesbury', null, '', '26th'], ['Aylesbury 24/12 or 26/12', 'Aylesbury', null, '', '24/12 26/12'],
            ['Aylesbury 30/2', 'Aylesbury', null, '', '30/2'], ['Aylesbury tomorrow 26 Dec', 'Aylesbury', null, 'tomorrow', '26 Dec'],
        ]) {
            const q = parseQuestion(/** @type {string} */ (typed));
            assert.deepEqual([q.place, q.time, q.day, q.dateText, q.unread], [place, time, day, dateText, dateText], /** @type {string} */ (typed));
        }
        // With the clock: a weekday said with its date is kept with it; a weekday it is not leaves the date unread; a date with
        // its year gone is unread. "29 February" with no year is the next one (2028).
        const tue = new Date(2026, 11, 15, 14);
        assert.deepEqual(['day', 'dayText'].map(k => parseQuestion('Aylesbury Saturday 26 December', tue)[/** @type {'day'|'dayText'} */ (k)]), ['12-26', 'Saturday 26 December']);
        assert.deepEqual(['day', 'dateText'].map(k => parseQuestion('Aylesbury Friday 26 December', tue)[/** @type {'day'|'dateText'} */ (k)]), ['friday', '26 December']);
        assert.equal(parseQuestion('Aylesbury 13 December 2026', tue).dateText, '13 December 2026');
        assert.equal(parseQuestion('Aylesbury 29 Feb', tue).day, '02-29');
        assert.equal(isoDate(/** @type {Date} */ (dayDate('02-29', tue))), '2028-02-29');
        assert.equal(isoDate(/** @type {Date} */ (dayDate('01-05', tue))), '2027-01-05', 'January asked in December is next year\'s');
        assert.equal(isoDate(/** @type {Date} */ (dayDate('12-15', tue))), '2026-12-15', 'today is today');
        assert.equal(isoDate(/** @type {Date} */ (dayDate('12-13', tue))), '2027-12-13', 'gone this year: next year\'s, past the books');
        // A date's small hours, gone, are the next time it comes round — never a week on, as a weekday's are.
        assert.equal(isoDate(/** @type {Date} */ (railwayDateAsked('12-15', '00:30', tue))), '2027-12-14');
        assert.equal(isoDate(/** @type {Date} */ (railwayDateAsked('12-26', '00:30', tue))), '2026-12-25', 'Boxing Day 00:30 is Christmas Day\'s night');
    });
    test('no date, no change: times, a bad day or month, "1st train" and a time\'s own minutes are never taken for a date', () => {
        for (const typed of ['Aylesbury 17:15', 'the 17:15 to Banbury', 'Aylesbury 32 December', 'Aylesbury 13/13 17:00', 'Aylesbury 1st train',
            'Aylesbury 17:05 dec', 'Aylesbury may 5pm', 'Aylesbury may 5 pm', 'Aylesbury dec 5:30', 'Aylesbury 5 10', 'Aylesbury 25:00']) {
            assert.equal(parseQuestion(typed).dateText, '', typed);
        }
        assert.deepEqual(placeAndTime('aylesbury 25:00'), { place: 'aylesbury', timeText: '25:00', time: null });
    });
    test('on the page: a date typed is the answer\'s date, said first — Christmas\'s own answers too, and one past the books said', () => {
        const at = '2026-12-20T12:00:00Z';
        assert.match((onPage('Aylesbury 17:00 on 24 December', at)).text, /^“on 24 December” is read as Thursday 24 December\. .*Thursday 24 December .*leaving after 17:00/);
        assert.match((onPage('Aylesbury 25 December', at)).text, /^“25 December” is read as Friday 25 December\. Friday 25 December .*No Chiltern trains run on Christmas Day\./);
        assert.match((onPage('Aylesbury Boxing Day', at)).text, /^“Boxing Day” is read as Saturday 26 December\. .*Boxing Day’s trains are not on this page/);
        assert.match((onPage('24/12 17:00', at)).text, /Thursday 24 December, leaving within 15 min of 17:00/, 'a time alone too');
        // Gone this year: next December's, which the books do not hold — said with its year, never this year's trains.
        assert.match((onPage('Aylesbury 13 Dec', at)).text, /^“13 Dec” is read as Monday 13 December 2027\. The timetables on this page end on Saturday 15 May 2027, so they have no trains for Monday 13 December 2027\./);
        // Not read: said, with the ways to ask for another day, and never "Type a time like 17:15".
        const unread = (/** @type {string} */ d) => new RegExp(`^This box reads a station and a time, so “${d}” is not part of this answer\\. For another day, type “tomorrow”`);
        for (const [typed, date] of [['Aylesbury 26th', '26th'], ['Aylesbury 24/12 or 26/12', '24/12 26/12']]) {
            const { text } = onPage(/** @type {string} */ (typed), at);
            assert.match(text, unread(/** @type {string} */ (date)), typed);
            assert.doesNotMatch(text, /Type a time like|add the minutes|is not a time this box reads/, typed);
        }
        // A town with two stations is asked; the date is read, so a station chip keeps it.
        assert.match((onPage('Bicester 24 December', at)).text, /^Bicester has two stations\. Which one\?/);
        assert.equal(questionText('Bicester North', parseQuestion('Bicester 24 December')), 'Bicester North, 24 December');
        // A time that still cannot be read says so — after an unread date's own sentence, so neither is lost.
        assert.match((onPage('Aylesbury 26th 5', at)).text, /^This box reads a station and a time, so “26th” is not part of this answer\. .* “5” is not a time this box reads — add the minutes or am\/pm/);
    });
    test('a question with no date keeps its answer: a bare hour, an unreadable time, a time alone', () => {
        const at = '2026-12-20T12:00:00Z';
        // From 13 to 23 a bare hour is that hour, and said so (owner, 15 Dec 2026) — with no other half to offer.
        assert.match((onPage('Aylesbury 17', at)).text, /^“17” is read as 17:00\. Answering for trains/);
        assert.equal((onPage('Aylesbury 25:00', at)).text, 'Type a time like 17:15, 1715 or 5.15pm.');
        assert.doesNotMatch((onPage('17:00', at)).text, /This box reads/);
    });
    test('"new year\'s day" names a day: the ways to ask for another day are said', () => {
        for (const w of ['new years day', 'New Year’s Day', "new year's eve", 'NYE', 'on 24 December', '24/12', 'the 26th']) assert.match(w, DAY_WORDS, w);
        for (const w of ['newyork', 'year', 'please hurry']) assert.doesNotMatch(w, DAY_WORDS, w);
        assert.match((onPage('Aylesbury new years day', '2026-12-20T12:00:00Z')).text,
            /^“new years day” is read as Friday 1 January\. .*New Year’s Day’s trains are not on this page/);
    });
});

// ── A screen reader's line from the answer on screen (trains-status.js → `lookupLine`) ─────────────────────────────
// `lookupLine` reads the answer's top-level blocks by their classes, so the answer is put on a real parsed page
// (fake-dom.mjs), as the box writes it.

/** What a screen reader is told of `html`, the answer on screen. @param {string} html */
async function spoken(html) {
    const { document } = domFrom(`<div id="trLookupResult">${html}</div>`);
    const restore = installDom(document);
    try {
        const { lookupLine } = await import('../trains-status.js');
        return lookupLine();
    } finally {
        restore();
    }
}

describe('Christmas Eve near midnight, and a date typed with a time alone (5 Dec 2026)', () => {
    test('runsIntoChristmas: Christmas Eve\'s railway day and Christmas Day\'s; not the 23rd\'s, nor Boxing Day\'s', () => {
        assert.equal(runsIntoChristmas(day(12, 24)), true);
        assert.equal(runsIntoChristmas(day(12, 25)), true);
        assert.equal(runsIntoChristmas(day(12, 23)), false);
        assert.equal(runsIntoChristmas(day(12, 26)), false);
    });
    test('a time alone with no day, late on Christmas Eve: dated, and no train that leaves on Christmas Day is listed', () => {
        // "00:05" in the same session is Christmas Day's sentence; "23:50" once listed the 00:01 and the 00:05 as trains near it.
        for (const instant of ['2026-12-24T20:00:00Z', '2026-12-24T12:00:00Z']) {
            const { text } = onPage('23:50', instant);
            assert.match(text, /^No Thursday train leaves at exactly 23:50\. Thursday 24 December, leaving within 15 min of 23:50 .*23:57 /, instant);
            assert.doesNotMatch(text, /00:0[15]|00:10/, instant);
            assert.match((onPage('00:05', instant)).text, /^No Chiltern trains run on Christmas Day\./, instant);
        }
        // The 23rd's night is an ordinary one, and its answer is the kind of day's, undated.
        const ordinary = (onPage('23:50', '2026-12-23T20:00:00Z')).text;
        assert.match(ordinary, /^No weekday train leaves at exactly 23:50\. Weekdays, leaving within 15 min of 23:50 .*00:01 Oxford/);
    });
    test('a station, a day and a time after midnight that falls on Christmas Day: the Christmas answer, as a time alone gives', () => {
        const at = '2026-12-23T14:00:00Z';
        for (const typed of ['Aylesbury Friday 00:05', 'Banbury Friday 00:01', 'Aylesbury 00:05 tomorrow']) {
            const { html, text } = onPage(typed, typed.endsWith('tomorrow') ? '2026-12-24T14:00:00Z' : at);
            assert.match(text, /No Chiltern trains run on Christmas Day\. For Boxing Day’s trains, check the journey planner/, typed);
            assert.doesNotMatch(text, /No more trains|Thursday 24 December Timetable|Answering for trains/, typed);
            assert.doesNotMatch(html, /tr-jr-first|tr-jr-sched/, typed);
        }
        assert.match((onPage('Aylesbury 00:05', '2026-12-24T20:00:00Z')).text, /^No Chiltern trains run on Christmas Day\./, 'no day typed, on Christmas Eve');
        // A deadline can still be met by a train before midnight: "by 00:30" is the 23:27, which gets there at 00:26.
        assert.match((onPage('Aylesbury by 00:30 Friday', at)).text, /Last train to Aylesbury arriving by 00:30 23:27 to Aylesbury/);
        // And a time to arrive after: the 23:27 leaves on Christmas Eve and gets there at 00:26.
        assert.match((onPage('Aylesbury arriving after 00:05 Friday', at)).text, /First train to Aylesbury arriving after 00:05 23:27 to Aylesbury/);
        // The 23rd's small hours are an ordinary night's: "Thursday 00:05" is the 00:10, from Wednesday's timetable.
        assert.match((onPage('Aylesbury Thursday 00:05', '2026-12-22T14:00:00Z')).text, /00:10 to Aylesbury/);
    });
    test('the same rule decides both paths: renderJourney on Christmas Eve\'s railway day, a time typed after midnight', () => {
        const j = journey({ crs: 'AYS', at: '00:05', date: day(12, 24), timetables: TIMETABLES, dates });
        const typed = words(renderJourney(j, { crs: 'AYS', stations: STATIONS, asked: 'time', now: day(12, 23) }));
        assert.match(typed, /^No Chiltern trains run on Christmas Day\./);
        // From the clock, no time typed: tonight's own answer, then Christmas Day's sentence (the Christmas Day block above).
        const fromNow = words(renderJourney(j, { crs: 'AYS', stations: STATIONS, asked: 'now', now: day(12, 24) }));
        assert.match(fromNow, /No more trains to Aylesbury/);
    });
    test('a date and a bare hour with a time alone: the date\'s sentence, then how to write the time', () => {
        const { text } = onPage('24 December 5', '2026-12-20T12:00:00Z');
        assert.equal(text, '“5” is not a time this box reads — add the minutes or am/pm: 05:00, 5am or 5pm.', 'the date is read, the time is not');
        assert.match((onPage('26th 5', '2026-12-20T12:00:00Z')).text, /^This box reads a station and a time, so “26th” is not part of this answer\. .* “5” is not a time this box reads — add the minutes or am\/pm: 05:00, 5am or 5pm\./);
        assert.doesNotMatch((onPage('25 December', '2026-12-20T12:00:00Z')).text, /is not a time this box reads|Type a time like/, 'a date alone has only its own');
    });
    test('"Aylesbury 24 Dec 2015" is the 20:15, never a year', () => {
        assert.match((onPage('Aylesbury 24 Dec 2015', '2026-12-20T12:00:00Z')).text, /^“24 Dec” is read as Thursday 24 December\. .*leaving at 20:15 or later/);
    });
    test('a screen reader hears the answer as well as the note: a date typed with a time alone, no train at exactly that time', async (t) => {
        const { html } = onPage('24/12 17:00', '2026-12-05T12:00:00Z', 'SO');
        const line = await spoken(html);
        // Of the note, its first sentence only: the other ways to ask for a day are on screen, and read out whole they put
        // 75 words before the answer (6 Dec 2026).
        // The date is read now (owner, 15 Dec 2026), so the answer is the date's own, a Thursday's.
        assert.match(line, /^No Thursday train leaves at exactly 17:00\./);
        assert.doesNotMatch(line, /For another day|journey planner/);
        // …and an unread date is still said first, its first sentence only.
        const note = await spoken((onPage('the 24th 17:00', '2026-12-05T12:00:00Z', 'SO')).html);
        assert.match(note, /^This box reads a station and a time, so “the 24th” is not part of this answer\. No Saturday train leaves at exactly 17:00/);
        assert.doesNotMatch(note, /For another day|journey planner/);
    });
});

// ── THE TRAINS PAGE CHECK OF 6 DECEMBER 2026 ────────────────────────────────────────────────────────────────────
// Each through the real page path (`onPage`), on London's clock.
describe('a 12-hour time from 3.00 to 4.59 is the next one to come, on the day it comes', () => {
    test('journeyDateAt: read from the clock it moves on once passed, and only a real deadline is the night\'s end', () => {
        const fri5pm = clock(1, 22, 17, 0, 2027);
        assert.equal(isoDate(journeyDateAt(fri5pm, 'SX', '04:30', true, false)), '2027-01-23', '"half four" at 17:00 is tomorrow morning\'s');
        assert.equal(isoDate(journeyDateAt(fri5pm, 'SX', '04:30', true, true)), '2027-01-22', '"by 4.30" at 17:00 is tonight\'s end');
        assert.equal(isoDate(journeyDateAt(fri5pm, 'SX', '04:30', true)), '2027-01-22', 'a deadline, as it always was, when nothing says otherwise');
        // 01:10 on Saturday, Friday's railway day still running: 03:30 is Saturday's.
        assert.equal(isoDate(journeyDateAt(clock(1, 23, 1, 10, 2027), 'SX', '03:30', true, false)), '2027-01-23');
        assert.equal(isoDate(journeyDateAt(clock(1, 23, 1, 10, 2027), 'SX', '03:30', true, true)), '2027-01-22');
        // Hours the rule never touched are as they were.
        assert.equal(isoDate(journeyDateAt(clock(1, 22, 14, 0, 2027), 'SX', '17:15', true, false)), '2027-01-22');
        assert.equal(isoDate(journeyDateAt(clock(1, 22, 17, 0, 2027), 'SX', '05:15', true, false)), '2027-01-23');
    });
    test('on the page: "Banbury half four" at 17:00 on a Friday is Saturday\'s first trains, and says tomorrow', () => {
        const { text } = onPage('Banbury half four', '2027-01-22T17:00:00Z');
        assert.match(text, /^“half four” is read as 04:30 tomorrow\./);
        assert.match(text, /Saturday 23 January .* First train to Banbury leaving after 04:30 07:02 to Birmingham Moor Street/);
        assert.doesNotMatch(text, /Friday 22 January|06:04/, 'never Friday\'s trains, gone that morning');
        // The same at 01:10 the next morning, the railway day still Friday\'s; and a time to arrive after.
        const night = (onPage('Banbury 3.30', '2027-01-23T01:10:00Z')).text;
        assert.match(night, /Saturday 23 January .* 07:02 to Birmingham Moor Street/);
        assert.doesNotMatch(night, /06:04/);
        assert.match((onPage('Banbury arriving after 4.30', '2027-01-22T17:00:00Z')).text, /Saturday 23 January .* 07:02 to Birmingham Moor Street/);
    });
    test('on the page: a deadline keeps the night\'s end — "by 4.30" at 17:00 is tonight\'s last trains', () => {
        const { text } = onPage('Banbury by 4.30', '2027-01-22T17:00:00Z');
        assert.match(text, /Friday 22 January .* Last train to Banbury arriving by 04:30: it leaves after midnight, early on Saturday 23 January 00:05 to Banbury/);
    });
    test('on the page: on Christmas Eve "4.30" is Christmas Day\'s, when no train runs; on 12 December it is the new timetable\'s', () => {
        const eve = (onPage('Aylesbury 4.30', '2026-12-24T17:00:00Z')).text;
        assert.match(eve, /No Chiltern trains run on Christmas Day\./);
        assert.doesNotMatch(eve, /Thursday 24 December|06:01/);
        const change = (onPage('Aylesbury 4.30', '2026-12-12T17:00:00Z')).text;
        assert.match(change, /Sunday 13 December Timetable from Sunday 13 December/);
        assert.doesNotMatch(change, /Timetable until/);
    });
});

describe('small readings of the box (6 Dec 2026)', () => {
    const at = '2026-12-08T14:00:00Z';
    test('a town named after words the box does not read is still named as the town', () => {
        assert.match((onPage('direct train to bicester', at)).text, /^Bicester has two stations\. Which one\? /);
        assert.match((onPage('fastest train to birmingham', at)).text, /^Birmingham has two stations\. /);
        assert.match((onPage('direct train to sudbury 17:15', at)).text, /^Sudbury has two stations\. /);
        assert.match((onPage('bicester via x', at)).text, /^Bicester has two stations\. .*“via x” is not part of this answer/);
        assert.equal(findStation('direct train to bicester', STATIONS).town, 'bicester');
        assert.equal(findStation('Bicester please', STATIONS).town, 'Bicester');
    });
    test('"1st train" is the first train', () => {
        assert.equal(parseQuestion('1st train to aylesbury').first, true);
        assert.equal(parseQuestion('1st train to aylesbury').place, parseQuestion('first train to aylesbury').place);
        assert.match((onPage('1st train to aylesbury', at)).text, /^The first train to Aylesbury today, the 06:35, has left\./);
    });
    test('a date typed with dots or dashes and a year, or a two-digit year after a month, leaves the time typed with it', () => {
        for (const [typed, date] of [['aylesbury 17:00 24.12.2026', '24.12.2026'], ['aylesbury 17:00 24-12-26', '24-12-26'], ['aylesbury 17:00 24 Dec 26', '24 Dec 26']]) {
            const q = parseQuestion(typed);
            assert.deepEqual([q.dayText, q.day, q.time], [date, '2026-12-24', '17:00'], typed);
            assert.match((onPage(typed, at)).text, /leaving at 17:00 or later/, typed);
        }
        // Without a year the figures are a time's, or no date: read as before. And a year outside 2026–2039 is still a time.
        for (const typed of ['aylesbury 5.15', 'aylesbury 17.15', 'aylesbury 9-5', 'aylesbury 24.12', 'aylesbury 5.15.30']) assert.equal(parseQuestion(typed).dateText, '', typed);
        assert.deepEqual([parseQuestion('aylesbury 24 Dec 2015').dayText, parseQuestion('aylesbury 24 Dec 2015').time], ['24 Dec', '20:15']);
        assert.equal(parseQuestion('aylesbury 24 Dec 17:15').time, '17:15');
    });
    test('"London" alone is Marylebone\'s own line, as "Marylebone" is', () => {
        for (const typed of ['london', 'to london', 'London 17:15', 'marylebone']) assert.match((onPage(typed, at)).text, /^Every train on this page starts or ends at London Marylebone\./, typed);
    });
    test('words with neither a station nor a time are told both ways to ask; a time that cannot be read keeps its own hint', () => {
        for (const typed of ['last train', 'first train', 'tomorrow', 'saturday', '?']) {
            assert.equal((onPage(typed, at)).text, 'Type a station, a time like 17:15, 1715 or 5.15pm, or both: Aylesbury, after 17:15.', typed);
        }
        assert.match((onPage('9', at)).text, /^“9” is not a time this box reads/);
        // A date alone is read, and still names no station: both ways to ask (Christmas Day's own answer: below).
        const dated = (onPage('27 December', at)).text;
        assert.equal(dated, 'Type a station, a time like 17:15, 1715 or 5.15pm, or both: Aylesbury, after 17:15.');
        const unreadDate = (onPage('the 25th', at)).text;
        assert.match(unreadDate, /^This box reads a station and a time, so “the 25th” is not part of this answer\./);
        assert.doesNotMatch(unreadDate, /Type a station/);
    });
    test('a journey\'s places are each kept whole on their line, by their own characters', () => {
        const html = renderJourney(journey({ crs: 'SAV', at: '09:00', date: day(12, 14), timetables: TIMETABLES, dates, by: true }),
            { crs: 'SAV', stations: STATIONS, asked: 'time', now: clock(12, 14, 8) });
        assert.match(html, /<p class="tr-jr-arr">Arrives at <span class="tr-name">Stratford-upon-Avon<\/span> at \d\d:\d\d/);
        assert.match(html, /All trains to and from <span class="tr-name">Stratford-upon-Avon<\/span>/);
        const back = renderJourney(journey({ crs: 'HOH', at: '09:00', date: day(12, 14), timetables: TIMETABLES, dates, dir: 'in' }),
            { crs: 'HOH', stations: STATIONS, asked: 'time', now: clock(12, 14, 8) });
        assert.match(back, / from <span class="tr-name">Harrow-on-the-Hill<\/span> to <span class="tr-name">London Marylebone<\/span>/);
        assert.match(back, /Gets to <span class="tr-name">London Marylebone<\/span> at /);
        for (const h of [html, back]) assert.doesNotMatch(h, /[\u00a0\u2010\u2011\u2060\ufeff]/);
    });
});

// ── THE FIND A TRAIN AUDIT, 15 DECEMBER 2026 ────────────────────────────────────────────────────────────────────
// Each guard the audit found unpinned — a mutation that survived every suite — and each fix, through the real functions. The
// readings themselves are lines in test/trains-questions.mjs.
describe('Find a train audit, 15 December 2026: the answer', () => {
    const tue = day(12, 15);
    /** Every `&` in the answer is an entity, and no text holds a `<` or `>`: a name put in raw would show here. @param {string} html */
    const escaped = (html) => !/&(?!(?:amp|lt|gt|quot|#39|nbsp);)/.test(html) && !/>[^<]*>/.test(html);

    test('every answer escapes every name: the stations with "&" in them, each way and each kind of answer (Bug 6)', () => {
        let checked = 0;
        for (const crs of ['CFO', 'HDM', 'SRG', 'SUD']) {
            for (const [o, asked, at] of /** @type {const} */ ([[{}, 'now', '08:50'], [{ by: true }, 'time', '09:00'], [{ leaveBy: true }, 'time', '09:00'],
                [{ arriveAfter: true }, 'time', '09:00'], [{ last: true }, 'now', null], [{}, 'time', '23:59'], [{ by: true }, 'time', '00:01'], [{ dir: 'in' }, 'time', '09:00']])) {
                for (const leaving of [null, '08:50']) {
                    const j = journey({ crs, at, date: tue, timetables: TIMETABLES, dates, leaving, ...o });
                    const html = renderJourney(j, { crs, stations: STATIONS, asked, now: clock(12, 15, 8, 50), others: ['CFO', 'SUD'], unused: '<b>x</b> & y', either: true, readAs: '9 & 10' });
                    assert.ok(escaped(html), `${crs} ${JSON.stringify(o)} ${at}: ${html.match(/.{0,40}&(?!(?:amp|lt|gt|quot|#39|nbsp);).{0,40}/)?.[0]}`);
                    checked++;
                }
            }
            for (const unclear of /** @type {const} */ (['firstOrBy', 'leaveOrArrive', 'leaveOrBy'])) {
                assert.ok(escaped(renderChoice({ unclear, crs, stations: STATIONS, dir: 'out', at: '09:00', asks: ['a & b', '<i>'], others: [crs], unused: 'x & y' })), unclear);
            }
        }
        assert.ok(escaped(renderWhichStation('<b>Bi</b> & cester', ['BCS', 'SUD'], STATIONS, '& more')));
        assert.ok(escaped(renderNoStation('<b>Banbury</b> & Co', ['CFO', 'HDM'], STATIONS)));
        assert.ok(escaped(timeHint('<9> & 10', 'Oxford <9> & 10')));
        assert.ok(checked >= 64);
        // The heading the audit found: "Next train to Chalfont & Latimer", written raw.
        const next = renderJourney(journey({ crs: 'CFO', at: '09:00', date: tue, timetables: TIMETABLES, dates, by: true, leaving: '08:50' }),
            { crs: 'CFO', stations: STATIONS, asked: 'time', now: clock(12, 15, 8, 50) });
        assert.match(next, /<p class="tr-jr-ask">Next train to Chalfont &amp; Latimer<\/p>/);
    });

    test('a last train after midnight says so under the main heading, as the next day\'s line does (Bug 5)', () => {
        const j = journey({ crs: 'AYS', at: null, date: tue, timetables: TIMETABLES, dates, last: true, leaving: '14:00' });
        const text = words(renderJourney(j, { crs: 'AYS', stations: STATIONS, asked: 'now', now: clock(12, 15, 14) }));
        assert.match(text, /^Tuesday 15 December .* Last train to Aylesbury: it leaves after midnight, early on Wednesday 16 December 00:10 /);
        // A last train before midnight says nothing of it.
        const sat = journey({ crs: 'BAN', at: null, date: day(12, 19), timetables: TIMETABLES, dates, last: true });
        assert.equal(sat.trains[0].dep < '03:00', false);
        assert.doesNotMatch(words(renderJourney(sat, { crs: 'BAN', stations: STATIONS, asked: 'day', now: clock(12, 15, 14) })), /after midnight/);
    });

    test('at exactly 03:00 a deadline is asked at the clock, as at 03:01 — never as if there were no clock (Bug 7)', () => {
        const by = (/** @type {string} */ at, /** @type {string|null} */ leaving) => journey({ crs: 'AYS', at, date: tue, timetables: TIMETABLES, dates, by: true, leaving });
        // "By 4am" asked at 03:00 and at 03:01: half an hour away, and no train makes it.
        assert.deepEqual(by('04:00', '03:00').trains, []);
        assert.deepEqual(by('04:00', '03:01').trains, []);
        // With no clock (another day), "by 4am" is the night's end: tonight's last trains.
        assert.equal(by('04:00', null).trains[0]?.dep, '00:10');
        // 03:00 itself is the night's end even asked at 03:00: the railway day starts then (`deadlineMinutes`).
        assert.equal(by('03:00', '03:00').trains[0]?.dep, '00:10');
    });

    test('a time to leave at, gone today, keeps today\'s trains and says they have left (owner\'s call 1)', () => {
        const at14 = clock(12, 15, 14);
        const say = (/** @type {string} */ crs, /** @type {string} */ at, /** @type {Record<string, unknown>} */ o = {}) => words(renderJourney(
            journey({ crs, at, date: tue, timetables: TIMETABLES, dates, leaving: o.by ? '14:00' : null, ...o }), { crs, stations: STATIONS, asked: 'time', now: at14 }));
        assert.match(say('OXF', '10:00'), /These trains left earlier today\. For the next train from now, type “Oxford”\. .* First train to Oxford leaving after 10:00 10:06 /);
        assert.match(say('OXF', '13:30'), /Some of these trains left earlier today\. For the next train from now, type “Oxford”\./);
        assert.match(say('OXF', '10:00', { dir: 'in' }), /These trains left earlier today\. For the next train from now, type “from Oxford”\./);
        for (const text of [say('OXF', '14:30'), say('OXF', '18:00', { by: true }), say('OXF', '10:00', { arriveAfter: true, leaving: '14:00' })]) {
            assert.doesNotMatch(text, /left earlier/);
        }
        // Another day's trains have not left.
        assert.doesNotMatch(words(renderJourney(journey({ crs: 'OXF', at: '10:00', date: day(12, 16), timetables: TIMETABLES, dates }),
            { crs: 'OXF', stations: STATIONS, asked: 'time', now: at14 })), /left earlier/);
    });

    test('a screen reader is told the trains have left, before the answer (trains-status.js → `lookupLine`)', async () => {
        const html = renderJourney(journey({ crs: 'OXF', at: '10:00', date: tue, timetables: TIMETABLES, dates }),
            { crs: 'OXF', stations: STATIONS, asked: 'time', now: clock(12, 15, 14) });
        assert.match(await spoken(html), /^These trains left earlier today\. .*10:06 to Oxford/);
    });

    test('a date alone that is Christmas Day says no trains run, as a time on it does (trains-cards.js → `renderLookup`)', () => {
        for (const typed of ['25 December', 'Christmas Day', '25/12']) {
            assert.match((onPage(typed, '2026-12-15T10:00:00Z')).text, /^No Chiltern trains run on Christmas Day\./, typed);
        }
        // Another date alone still asks for a station or a time.
        assert.doesNotMatch((onPage('27 December', '2026-12-15T10:00:00Z')).text, /Christmas Day/);
    });

    test('leaf fall is said only where a train offered goes via Amersham (test gap 2)', () => {
        const rows = legs(/** @type {import('../trains-change.js').TrainRow[]} */ (TIMETABLES.dec.SX.arr), 'AYS', tue, 'in').map(t => /** @type {string} */ (t.dep));
        /** The first answer from Aylesbury at each time, and its leaf-fall line. */
        const asked = rows.map(t => journey({ crs: 'AYS', at: t, date: tue, timetables: TIMETABLES, dates, dir: 'in', count: 1, leafFall: LEAF_FALL }));
        const viaH = asked.find(j => j.trains.length && j.trains.every(t => t.via === 'H'));
        const viaA = asked.find(j => j.trains.some(t => t.via !== 'H'));
        assert.ok(viaH && viaA, 'both kinds of answer exist');
        assert.equal(viaH.leafFall, null, 'every train offered goes via High Wycombe: no leaf-fall line');
        assert.deepEqual(viaA.leafFall, { minutes: LEAF_FALL.minutes, until: LEAF_FALL.until });
    });

    test('"last train … after a time", today, looks from the later of the time and now (test gap 3)', () => {
        const last = (/** @type {string} */ at, /** @type {string} */ leaving) => journey({ crs: 'AYS', at, date: tue, timetables: TIMETABLES, dates, last: true, leaving });
        // The time typed is later than now: nothing listed leaves before it.
        assert.ok(last('23:30', '20:00').trains.every(t => serviceMinutes(/** @type {string} */ (t.dep)) >= serviceMinutes('23:30')));
        assert.ok(last('20:00', '20:00').trains.some(t => serviceMinutes(/** @type {string} */ (t.dep)) < serviceMinutes('23:30')));
        // Now is later than the time typed: nothing listed has gone.
        assert.ok(last('20:00', '23:30').trains.every(t => serviceMinutes(/** @type {string} */ (t.dep)) >= serviceMinutes('23:30')));
    });

    test('`journey` itself puts the trains in the order they leave, whatever order the rows come in (test gap 4)', () => {
        const shuffled = /** @type {typeof TIMETABLES} */ (JSON.parse(JSON.stringify(TIMETABLES)));
        for (const side of /** @type {const} */ (['now', 'dec'])) for (const kind of /** @type {const} */ (['SX', 'SO', 'SU'])) shuffled[side][kind].dep.reverse();
        const deps = journey({ crs: 'AYS', at: '17:00', date: tue, timetables: shuffled, dates }).trains.map(t => t.dep);
        assert.deepEqual(deps, journey({ crs: 'AYS', at: '17:00', date: tue, timetables: TIMETABLES, dates }).trains.map(t => t.dep));
        assert.deepEqual(deps, [...deps].sort());
    });

    test('renderChoice says a bare "before" as asked, and a leave-by deadline as leaving (test gap 5)', () => {
        const choice = (/** @type {Record<string, unknown>} */ o) => words(renderChoice({ unclear: 'firstOrBy', crs: 'AYS', stations: STATIONS, dir: 'out', at: '09:00', asks: ['a', 'b'], ...o }));
        assert.match(choice({ either: true }), /or the last one that is there before 09:00\. .* The day’s first train Before 09:00/);
        assert.match(choice({ leaveBy: true }), /or the last one that leaves London Marylebone by 09:00\. .* Leaving by 09:00/);
        assert.match(choice({}), /or the last one that gets there by 09:00\. .* Arriving by 09:00/);
        // A time before "arriving London" (owner's call 6): the train from the station at that time, or there by it.
        assert.match(words(renderChoice({ unclear: 'leaveOrBy', crs: 'PRR', stations: STATIONS, dir: 'in', at: '07:05', asks: ['a', 'b'] })),
            /^This could mean trains leaving Princes Risborough from 07:05, or the last one that gets to London Marylebone by 07:05\./);
        // …and its chip, written back, is asked about again — never one reading of it.
        const q = parseQuestion('Princes Risborough 7.05am arriving London');
        const again = parseQuestion(questionText('Princes Risborough', q));
        assert.deepEqual([again.unclear, again.dir, again.cue, again.time], ['leaveOrBy', 'in', 'by', '07:05']);
    });

    test('the sentences for none left: arriving after, and a time the books do not have (test gap 6)', () => {
        const none = journey({ crs: 'AYS', at: '02:30', date: tue, timetables: TIMETABLES, dates, arriveAfter: true });
        assert.match(words(renderJourney(none, { crs: 'AYS', stations: STATIONS, asked: 'time', now: clock(12, 14, 12) })), /No more trains to Aylesbury arrive after 02:30 on Tuesday 15 December\./);
        const base = journey({ crs: 'AYS', at: '17:15', date: tue, timetables: TIMETABLES, dates, by: true });
        const missing = (/** @type {Record<string, unknown>} */ o) => words(renderJourney({ ...base, by: false, arriveAfter: false, ...o, missing: 'times' },
            { crs: 'AYS', stations: STATIONS, asked: 'time', now: clock(12, 14, 12) }));
        assert.match(missing({ by: true }), /cannot say which one arrives by 17:15\./);
        assert.match(missing({ arriveAfter: true }), /cannot say which one arrives after 17:15\./);
    });

    test('the festive line is said once, under the first date it is about (test gap 7)', () => {
        // None left on the 15th after 02:00; the next day's first is the 16th's, in the same window.
        const j = journey({ crs: 'AYS', at: '02:00', date: tue, timetables: TIMETABLES, dates });
        assert.equal(j.trains.length, 0);
        assert.ok(j.timetable.festive && j.next?.timetable.festive);
        const html = renderJourney(j, { crs: 'AYS', stations: STATIONS, asked: 'time', now: clock(12, 14, 12) });
        assert.equal(html.split('tr-festive').length - 1, 1);
    });

    test('a later word of several stations is asked, with the word as their names print it (test gap 9, owner\'s call 3)', () => {
        assert.deepEqual(findStation('ruislip', STATIONS).which, ['SRU', 'WRU']);
        assert.deepEqual(findStation('Hill', STATIONS).which, ['BSW', 'HOH', 'SDH']);
        assert.deepEqual(findStation('Road', STATIONS), { crs: null, others: [], closest: ['SUD'] });
        assert.equal(findStation('Wycombe', STATIONS).crs, 'HWY');
        assert.equal(findStation('Harrow', STATIONS).crs, 'HOH');
        assert.equal(words(renderWhichStation('Hill', ['BSW', 'HOH', 'SDH'], STATIONS)).split('.')[0], 'Three stations have “Hill” in their name');
        assert.match(words(renderWhichStation('parkway', /** @type {string[]} */ (findStation('parkway', STATIONS).which), STATIONS)), /^Five stations have “Parkway” in their name\. Which one\?/);
        assert.match(words(renderWhichStation('ruislip', ['SRU', 'WRU'], STATIONS)), /^Two stations have “Ruislip” in their name\./);
        assert.match(words(renderWhichStation('bicester', ['BCS', 'BIT'], STATIONS)), /^Bicester has two stations\./);
    });

    test('"tonight" with a daytime time is said to disagree, and asked (owner\'s call 11)', () => {
        const html = timeHint('08:00', 'Oxford tonight 08:00');
        assert.match(words(html), /^“tonight” and “08:00” do not agree: 08:00 is in the morning\. Which did you mean\? 20:00 tonight 08:00 tomorrow$/);
        const asks = [...html.matchAll(/data-ask="([^"]+)"/g)].map(m => m[1]);
        assert.deepEqual(asks, ['Oxford tonight 20:00', 'Oxford tomorrow 08:00']);
        // Each chip reads clearly.
        assert.deepEqual(asks.map(a => [parseQuestion(a).time, parseQuestion(a).day]), [['20:00', 'tonight'], ['08:00', 'tomorrow']]);
        assert.match(words(timeHint('14:00', 'Oxford 14:00 tonight')), /^“tonight” and “14:00” do not agree: 14:00 is in the afternoon\. Did you mean 14:00 today$/);
        assert.match(words(timeHint('08:00', 'Oxford 08:00 in the evening')), /^“evening” and “08:00” do not agree: 08:00 is in the morning\. Type the time you mean on the 24-hour clock, such as 20:00, or the day\.$/);
        assert.match(words(timeHint('20:00', 'Oxford 20:00 in the morning')), /such as 08:00, or the day\.$/);
        // A time "tonight" can be — the evening, or the small hours — is read.
        for (const typed of ['Oxford tonight 20:00', 'Oxford tonight 00:30', 'Oxford tonight 8.30', 'Oxford 8pm tonight']) assert.equal(parseQuestion(typed).clash, '', typed);
    });

    test('a bare hour from 13 to 23 is read and said, with no other half to offer (owner\'s call 2)', () => {
        const j = journey({ crs: 'OXF', at: '21:00', date: tue, timetables: TIMETABLES, dates });
        const text = words(renderJourney(j, { crs: 'OXF', stations: STATIONS, asked: 'time', now: clock(12, 15, 14), readAs: '21' }));
        assert.match(text, /^“21” is read as 21:00\. Tuesday 15 December /);
        assert.equal(parseQuestion('Oxford 9 tonight').readAs, '9');
        assert.equal(parseQuestion('Oxford 5').time, null, 'from 1 to 12 with no part of the day: still no time');
    });

    test('lookup tables have no inherited keys: "constructor" and "__proto__" are words, never a day or a time', () => {
        for (const w of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf']) {
            const q = parseQuestion(`Oxford ${w}`);
            assert.deepEqual([q.day, q.dayText, q.half, q.time], ['', '', '', null], w);
            assert.deepEqual([parseQuestion(`Oxford ${w} 5.15`).half, parseQuestion(`Oxford ${w} past five`).time], ['', null], w);
        }
    });
});
