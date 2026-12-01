// @ts-check
/**
 * trains-journey.js — PURE: "Aylesbury, after 17:15" — where a customer is going and when, typed as one
 * line, read, and answered with the first train from Marylebone that stops there and the two after it.
 *
 * The question at the barrier (owner, Nov 2026): "a colleague should be able to enter 'Aylesbury, after
 * 17:15' and get the first useful answer: departure time, via Amersham or via High Wycombe, then the
 * next alternative." So this module answers ONE date, the way a departure board does — not the two
 * timetables side by side, which is the time-alone lookup's job (trains-render.js → `renderLookup`),
 * kept for "what happens to the 17:15?".
 *
 * ── NOTHING HERE IS A SECOND COPY ──────────────────────────────────────────────────────────────
 *
 * The time is read by `parseTypedTime` (trains-change.js), the one parser the time box has always used,
 * and the place by `matchStations` (trains-stations.js), the Stations tab's search — its aliases, short
 * forms, initials and codes. This module only splits the line into the two (`parseQuestion`). The
 * timetable a date uses is `timetablePhase`'s, the switch the whole page turns by (`timetableOn`), and
 * which weekday trains run is `runsOn` (trains-weekdays.js): a Monday is answered from Monday's trains,
 * not from "one real day", because this answer is for a date and not a count.
 *
 * ── THE ROUTE IS SAID ONLY WHERE THE DATA TELLS TWO APART ──────────────────────────────────────
 *
 * The books give a route only to Aylesbury's trains — via High Wycombe ('H') or via Amersham ('A'), and a
 * train run on to Aylesbury Vale Parkway takes its line's (`LINES` in trains-change.js) — so a train's
 * route is `LINES[routeKey(row)]?.via ?? row[2]`, as the station cards read it. It is said for a
 * destination that trains of BOTH routes reach (`viaMatters`): Aylesbury today. Said of Gerrards Cross, a
 * via-High-Wycombe Aylesbury train's code would read as a route to a station before High Wycombe. A train
 * "via Amersham" is on Chiltern's route of that name; whether it stops at Amersham is in its stops.
 *
 * ── THE QUESTION AS ASKED: WHICH WAY, AND WHAT THE TIME IS ───────────
 *
 * Four questions, told apart by their words (`parseQuestion`): "Aylesbury, after 17:15", the train leaving
 * Marylebone then or later; "Aylesbury by 17:15", the last train that GETS THERE by then (`by`); "Aylesbury,
 * leaving by 17:15", the last train that LEAVES by then (`leaveBy`); and "from Aylesbury, after 17:15", a train
 * COMING BACK to Marylebone (`dir: 'in'`), from the books' trains to London (`arr`), whose time at the station is
 * when it leaves there. A time no word explains is read the first way, and a bare "before 17:15" the second, and
 * the answer says so (trains-render-journey.js → `renderJourney`). Where the books cannot answer the question
 * asked, the answer says that (`missing`) — it never answers a different question in its place. A deadline today offers
 * only trains still to leave (`journey` → `leaving`), and one already gone today is tomorrow's (`journeyDateAt`).
 *
 * ── EVERY TIME IS WHEN THE TRAIN LEAVES, AND THE DAY IS THE RAILWAY'S ──────────────────────────
 *
 * "After 17:15" is the time the train leaves Marylebone (or, coming back, the station), at or after it. Times are compared in service
 * minutes from 03:00 (`serviceMinutes`), so "after 23:30" reaches the 00:10, and the date is the
 * railway's (`railwayToday`): at 00:30 the trains still to come are the evening's. No train left that
 * day, and the answer is the first one the next day — from that date's own timetable, so Saturday
 * 12 December's late question is answered from the timetable that starts on the Sunday.
 *
 * ── A TIME TYPED IN THE SMALL HOURS IS THE NEXT ONE TO COME ────────────────────────────────────
 *
 * Between 00:00 and 03:00 the railway day is still yesterday's, and every time from 03:00 on in it has
 * gone. Answered from it, "Aylesbury, after 08:00" at 01:00 on Sunday 13 December gave Saturday's 08:27,
 * from the old timetable — a train nobody can catch — when the customer wants Sunday's (Nov 2026). So a
 * time typed then means the next time that clock time comes round (`journeyDateAt`): from 03:00 on, the
 * coming calendar day; before 03:00, tonight while it has not passed, else the next night. And the words
 * "today" and "tomorrow" count from the calendar, not the railway day (`dayWord`), as the countdown's do
 * (`timetablePhase`): at 00:30 on a Tuesday, the morning's first train is "today", not "tomorrow".
 */

import { parseTypedTime, serviceMinutes, timetablePhase, dateWords, routeKey, LINES, railwayToday } from './trains-change.js';
import { callsOf, parseStops, matchStations, townStations } from './trains-stations.js';
import { WEEKDAYS, runsOn } from './trains-weekdays.js';
import { DAY_NAMES_FULL } from './date-format.js';

/** @typedef {import('./trains-change.js').TrainRow} TrainRow */
/** @typedef {'SX'|'SO'|'SU'} DayKind */
/** @typedef {{ change: string, festiveUntil: string, validUntil: string }} TimetableDates  'YYYY-MM-DD' each, as `timetablePhase` takes them */

/**
 * ── THE WORDS THE BOX READS: one row a word, every job it does (`parseQuestion`) ────────────────
 *
 * Every word here JOINS a place to a time — "to Aylesbury", "Aylesbury, after 17:15", "from Aylesbury by 17:15" — and is
 * dropped where it opens or closes the place, never inside it: "Harrow-on-the-Hill" and "Chalfont & Latimer" keep theirs.
 * Dropped, but READ first, for the jobs its row names:
 *   origin  opening a place, the train comes FROM it: "from Aylesbury", "leaving Aylesbury" (and "return from Aylesbury");
 *   into    before Marylebone or London, the train GOES there: "to Marylebone", "into London" — and "arriving
 *           Marylebone", "in London", which were read as a train going OUT, by a time it left Marylebone;
 *   after   straight before a time, when the train LEAVES, at it or later: "after 17:15", "from 08:00", "leaving 17:15";
 *   arrive  the time is when the train must GET THERE by: "arriving 17:15", "arr 17:15", "arrive Aylesbury 17:15";
 *   due     STRAIGHT before the time only, the same: "Aylesbury for 17:15" is there by 17:15, as "be in … for" reads —
 *           but "Aylesbury for the 17:15" names a train, and "for Aylesbury" is only where it goes;
 *   limit   a deadline: "by", "before", "until", "till", "latest" (and "no later than", read as "by"). It says only that
 *           the time is a limit — answered as leaving, "Aylesbury before 17:15" was the first train AFTER 17:15 —
 *           so a `leave` or `arrive` word before it says which; with neither, "by" is arriving by and "before", "until"
 *           and "till" offer both (`EITHER`);
 *   leave   the train LEAVES: before a deadline, "departing before 17:15" is a deadline to leave by;
 *   get     with "to", "into" or "in" after it, an arrival said in two words ("get to London"), as "be in" and "be at" are;
 *   onwards after a time, the time the train leaves at or after: "17:15 onwards";
 *   latest  after a time, the time it must get there by: "17:15 latest", "17:15 at the latest".
 * A word with no job is a joiner only — among them the words a question is put in, "need to be in", "customer wants to
 * get to", "heading to". A new word is a new row, and test/trains-questions.mjs holds every question the box has been
 * asked: a row that changes one of their readings fails there, with the question named.
 * @type {ReadonlyMap<string, ReadonlySet<string>>}
 */
const WORDS = new Map(Object.entries({
    from: 'origin after',
    leaving: 'origin after leave', leave: 'origin after leave', leaves: 'origin after leave',
    departing: 'origin after leave', depart: 'origin after leave', departs: 'origin after leave',
    after: 'after',
    arrive: 'arrive into', arrives: 'arrive into', arriving: 'arrive into', reach: 'arrive into', reaching: 'arrive into',
    arr: 'arrive into', arrival: 'arrive',
    by: 'limit', before: 'limit', until: 'limit', till: 'limit', latest: 'limit latest',
    to: 'into', into: 'into', towards: 'into', for: 'into due', in: 'into',
    get: 'get', gets: 'get', getting: 'get',
    onwards: 'onwards', onward: 'onwards',
    at: '', around: '', about: '', next: '', first: '', train: '', trains: '', the: '', and: '', then: '', please: '',
    there: '', be: '', coming: '', going: '', back: '',
    need: '', needs: '', want: '', wants: '', would: '', like: '', can: '', customer: '', customers: '', passenger: '',
    passengers: '', someone: '', i: '', we: '', they: '', he: '', she: '', you: '', heading: '', head: '', headed: '',
    go: '', goes: '', travel: '', travelling: '', catch: '', return: '', returning: '',
}).map(([w, jobs]) => [w, new Set(jobs.split(' '))]));
/** Whether word `w` (lower case) does `job` (the table above). @param {string} w @param {string} job */
const is = (w, job) => !!WORDS.get(w)?.has(job);
/** Whether word `w` says what a time is: when the train leaves, when it gets there, or a deadline. @param {string} w */
const timeWord = (w) => is(w, 'after') || is(w, 'arrive') || is(w, 'limit');
/** The deadline words that, alone, may mean leaving by or arriving by — so the answer offers both (`either`). */
const EITHER = new Set(['before', 'until', 'till']);
/** Whether `a b` is "get to", "get into", "get in", "be in" or "be at" — an arrival said in two words. @param {string} a @param {string} b */
const getsTo = (a, b) => (is(a, 'get') && (b === 'to' || b === 'into' || b === 'in')) || (a === 'be' && (b === 'in' || b === 'at'));
/** Whether a run of words holds an arrival said in two words (`getsTo`). @param {readonly string[]} words */
const saysGetTo = (words) => words.some((w, i) => getsTo(w, words[i + 1] ?? ''));
/** The London end, by name: "Marylebone", "London Marylebone", "London", "MYB". */
const LONDON = new Set(['marylebone', 'myb', 'london']);

/** A token that is part of a time: it holds a digit, or it is the a.m./p.m. after one ("5.15 pm"). */
const HALF_DAY = /^[ap]\.?(?:m\.?)?$/i;

/** The times people say by name, alone or after a 12 ("12 noon"). @type {Readonly<Record<string, string>>} */
const NAMED_TIMES = Object.freeze({ noon: '12:00', midday: '12:00', midnight: '00:00' });
/** A token's named time, or undefined. @param {string} t @returns {string|undefined} */
const namedTime = (t) => NAMED_TIMES[t.toLowerCase().replace(/[^a-z]/g, '')];

/**
 * ── A TIME SAID IN WORDS: "half five", "quarter past 5", "ten past five", "twenty to six", "five o'clock", "five thirty" ─
 *
 * Each is written as the figures it means ("5:30") before the line is read, so every rule below reads it as it reads
 * "5:30" — and it is a 12-hour time, read as the next one to come (`readTime`). The hour is a figure or a word, one to
 * twelve; a word alone ("Aylesbury at five") is no time, as a bare "5" is not. "Quarter" alone is not one: Jewellery
 * Quarter is a station. "Ten past five" was two figures with a word between them, joined as 01:05 — so minutes past or
 * to an hour are read here, and figures parted by any other word are no time (`parseQuestion`).
 */
const HOUR_WORDS = Object.freeze(/** @type {Record<string, number>} */ ({ one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
    seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 }));
/** The minutes said before "past" or "to": a figure, or five, ten, twenty and twenty-five in words. */
const MINUTE_WORDS = Object.freeze(/** @type {Record<string, number>} */ ({ five: 5, ten: 10, twenty: 20, twentyfive: 25 }));
const HOUR = `(?<h>\\d{1,2}|${Object.keys(HOUR_WORDS).join('|')})`;
const WORD_HOUR = `(?<h>${Object.keys(HOUR_WORDS).join('|')})`;
const ENDS = '(?=$|[\\s,;!?]|[ap]\\.?m\\b)';   // the hour ends there, or runs into its a.m./p.m.
/**
 * Each way of saying a time: its pattern, with the hour as `h`, and the hour and minutes it means — or null when the
 * figures cannot be one ("40 past 5"). A minute of -1 is the hour alone, with its a.m. or p.m. still to read.
 * @type {ReadonlyArray<[RegExp, (h: number, g: Record<string, string|undefined>) => [number, number]|null]>}
 */
const SPOKEN = [
    [new RegExp(`(?<![:.\\d])\\b(?<m>\\d{1,2}|five|ten|twenty(?:[\\s-]?five)?)\\s+(?:minutes?\\s+)?(?<way>past|to)\\s+${HOUR}${ENDS}`, 'i'), (h, g) => {
        const m = MINUTE_WORDS[(g.m ?? '').toLowerCase().replace(/[\s-]/g, '')] ?? Number(g.m);
        if (!(m >= 1 && m <= 30)) return null;
        return /^past$/i.test(g.way ?? '') ? [h, m] : m === 30 ? null : [h === 1 ? 12 : h - 1, 60 - m];
    }],
    [new RegExp(`\\bhalf\\s+(?:past\\s+)?${HOUR}${ENDS}`, 'i'), (h) => [h, 30]],
    [new RegExp(`\\bquarter\\s+past\\s+${HOUR}${ENDS}`, 'i'), (h) => [h, 15]],
    [new RegExp(`\\bquarter\\s+to\\s+${HOUR}${ENDS}`, 'i'), (h) => [h === 1 ? 12 : h - 1, 45]],
    [new RegExp(`\\b${HOUR}\\s*o['’]?\\s?clock\\b`, 'i'), (h) => [h, 0]],
    [new RegExp(`\\b${WORD_HOUR}\\s+(?<m>fifteen|thirty|forty[\\s-]?five)${ENDS}`, 'i'),
        (h, g) => [h, /^f[io]f/i.test(g.m ?? '') ? 15 : /^t/i.test(g.m ?? '') ? 30 : 45]],
    [new RegExp(`\\b${WORD_HOUR}(?=\\s*[ap]\\.?m\\b)`, 'i'), (h) => [h, -1]],   // "five pm"
];
/**
 * A time said in words, written as figures: the line with its first spoken time replaced, and the words replaced.
 * @param {string} text @returns {{ text: string, said: string, as: string }}  said — the words, '' when none; as — the figures
 */
function spokenTime(text) {
    for (const [re, hm] of SPOKEN) {
        const m = text.match(re);
        const g = m?.groups ?? {};
        const h = m ? HOUR_WORDS[(g.h ?? '').toLowerCase()] ?? Number(g.h) : 0;
        const read = m && h >= 1 && h <= 12 ? hm(h, g) : null;
        if (!m || !read) continue;
        const [hh, mm] = read;
        const as = mm < 0 ? String(hh) : `${hh}:${String(mm).padStart(2, '0')}`;
        return { text: text.replace(re, ` ${as} `), said: m[0].trim(), as };
    }
    return { text, said: '', as: '' };
}

/**
 * ── A DAY NAMED: "tomorrow", "on Saturday", "next Tuesday", "today", "tonight" ─────────────────────────────────
 *
 * Read, and taken out of the place, so "Aylesbury tomorrow after 9am" is Aylesbury, on tomorrow's trains — it was
 * answered from today's, which on another kind of day are different trains. The date is `dayDate`'s, counted on the
 * calendar as "today" and "tomorrow" are (`dayWord`); the timetables answer any date they cover, and say so of one
 * they do not (`journey` → `beyond`). "Today" and "tonight" are the date the box answers anyway.
 */
/** The weekday names, Sunday first, as `Date.getDay` counts them (date-format.js's, in lower case). */
const WEEKDAY_NAMES = DAY_NAMES_FULL.map(d => d.toLowerCase());
/** Each word that names a day, and the day it names: also what trains-render-journey.js's `DAY_WORDS` is built from. */
export const NAMED_DAYS = Object.freeze(/** @type {Record<string, string>} */ ({ today: 'today', tonight: 'tonight', tomorrow: 'tomorrow',
    tmrw: 'tomorrow', tmr: 'tomorrow', ...Object.fromEntries(WEEKDAY_NAMES.flatMap(d => [[d, d], [`${d}s`, d], [d.slice(0, 3), d]])),
    tue: 'tuesday', tues: 'tuesday', weds: 'wednesday', thur: 'thursday', thurs: 'thursday' }));

/**
 * The date a question's day names, or null when it names none, or today's ("today", "tonight", whose kind of day is
 * `dayKindAsked`'s): "tomorrow" is the calendar's next date, and a weekday the next date that is one — today, when today is.
 * @param {string} day  `Question.day`
 * @param {Date} now
 * @returns {Date|null}
 */
export function dayDate(day, now) {
    if (day === 'tomorrow') return addDays(now, 1);
    const k = WEEKDAY_NAMES.indexOf(day);
    return k < 0 ? null : addDays(now, (k - now.getDay() + 7) % 7);
}

/**
 * ── A 12-HOUR TIME IS THE NEXT ONE TO COME (owner, 30 Nov 2026) ───────────────────────────────────────────────
 *
 * "Aylesbury 5.15", asked at 14:00, was the 05:15 — gone nine hours — when the customer meant 17:15. A time from 1:00 to
 * 7:59 typed with no a.m. or p.m. and no leading zero ("5.15", "5:15", "half five") is read as the next time it comes
 * round from now, within twelve hours: at 14:00 "5.15" is 17:15, at 04:00 it is 05:15 — and the answer says which it
 * took (trains-render-journey.js → `renderJourney`, `readAs`), so a wrong guess shows. Only for a station's journey,
 * and only today's: a time alone is the time lookup's "what happens to the 05:15?", and "tomorrow at 5.15" has no now.
 *
 * NOT FROM 8:00 TO 12:59: "by 8:30", "9:00" and "till 9:00" are the commuter's morning, and every question in the list
 * (test/trains-questions.mjs) read them so — read as the next to come, at midday they would have been 20:30 and 21:00.
 * There a time said in words is still said back ("half nine" read as 09:30), and "tonight" makes it the evening's.
 * "05:15", "17:15" and "5.15pm" are exact, as they always were.
 * @param {string} time  the time as read exactly, 'HH:MM'
 * @param {''|'figures'|'words'} twelve  how it was typed on a 12-hour clock with no a.m. or p.m. ("5.15", "half five"); '' otherwise
 * @param {string} day    `Question.day`
 * @param {Date|null} now  null: no clock, so the exact reading
 * @returns {{ time: string, clock: boolean, said: boolean }}  clock — the clock chooses it; said — the answer says how it was read
 */
function readTime(time, twelve, day, now) {
    const h = Number(time.slice(0, 2)), m = Number(time.slice(3));
    const hhmm = (/** @type {number} */ t) => `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    if (!twelve || h < 1 || h > 12) return { time, clock: false, said: false };
    if (day === 'tonight' && h >= 8) return { time: hhmm(((h + 12) % 24) * 60), clock: false, said: true };
    if (h > 7 || !['', 'today', 'tonight'].includes(day)) return { time, clock: false, said: twelve === 'words' || h <= 7 };
    if (!now) return { time, clock: true, said: true };
    const from = now.getHours() * 60 + now.getMinutes();
    const ahead = (/** @type {number} */ t) => (t - from + 1440) % 1440;
    return { time: hhmm(ahead(h * 60 + m) <= ahead(h * 60 + m + 720) ? h * 60 : h * 60 + 720), clock: true, said: true };
}

/**
 * @typedef {object} Question
 * @property {string} place      '' when only a time was typed
 * @property {string} timeText   the time as typed, '' when none
 * @property {string|null} time  'HH:MM', or null when no time was typed or what was typed is not one
 * @property {'out'|'in'} dir    'out' — leaving London Marylebone for the place; 'in' — from the place to London Marylebone
 * @property {'after'|'by'|'leaveBy'|'guess'|''} cue  what the time is: 'after' — the train leaves then or later, as typed;
 *   'by' — it must get there by then; 'leaveBy' — it must leave by then; 'guess' — no word said which, so it is read as
 *   'after' and the answer says so; '' — no time
 * @property {''|'before'|'until'|'till'} either  the deadline word, when it stood alone: "Aylesbury before 17:15" may mean
 *   leaving by 17:15 or arriving by it, so it is read as arriving (`cue: 'by'`) and the answer offers both; '' otherwise
 * @property {boolean} last      "last train to Aylesbury": the day's last train, the way asked (never with a deadline,
 *   whose answer is already the last that makes it)
 * @property {string} day        the day named: 'today', 'tonight', 'tomorrow', a weekday ('saturday'), or '' (`dayDate`)
 * @property {string} dayText    the day's words as typed ("on Saturday"), '' when none
 * @property {string} readAs     a time the answer says how it read ("5.15", "half five"), as typed; '' otherwise (`readTime`)
 * @property {boolean} clock     the time is a 12-hour one read as the next to come from the clock (`readTime`): its date
 *   is the next one it comes round on, and its reading turns as the clock passes it
 */

/**
 * One typed line, read as a question: the place, the time, which way the train goes, and what the time means.
 *
 * ── THE QUESTIONS IT TELLS APART ─────────────────────────────────────
 *
 * "Aylesbury by 17:15" and "From Aylesbury at 17:15" were both answered with the 17:30 FROM Marylebone, arriving 18:21:
 * "by" and "from" were joining words, dropped and forgotten, and a colleague would have repeated that to a passenger. So:
 *   - "by", "arriving" or "arrive" before the time — or "arrive" before the place — make it a DEADLINE: the last train
 *     that gets there by then (`cue: 'by'`);
 *   - "from" or "leaving" before the PLACE, or "to Marylebone" / "to London" after it, make it a train COMING BACK to
 *     Marylebone (`dir: 'in'`); "from Marylebone" and "Marylebone to Aylesbury" say the usual way out in words, and
 *     "Marylebone 17:15 to Aylesbury" too; "London Marylebone from Banbury" is a train coming back;
 *   - "arriving", "reaching" or "in" before Marylebone or London — "Aylesbury, arriving Marylebone by 9am", "Aylesbury in
 *     London by 9am" — make it a train coming back whose time is when it gets to London (`cue: 'by'`). They were read as a
 *     train going OUT, leaving Marylebone by 09:00;
 *   - "before", "until" and "no later than" before the time are "by": "Aylesbury before 17:15" was answered with the
 *     first train after 17:15, the opposite question. But "before", "until" and "till" ALONE say only that the time is a
 *     limit, not whether to leave or arrive by it, so the answer offers the other reading too (`either`); "by" alone stays arriving by, as people say it, and "no later than" is "by";
 *   - "leaving", "departing", "leave" or "depart" before "before", "by", "until" or "till" make it a deadline to LEAVE by
 *     (`cue: 'leaveBy'`): "Marylebone to Aylesbury departing before 17:15" was answered with the 16:11, arriving by 17:15,
 *     when the passenger wanted to leave by then, on the 17:11 — the deadline word nearest the time decided alone. So do a
 *     place opened by "leaving" ("leaving Aylesbury before 9am") and "leaving Marylebone", with no word of arriving;
 *   - "get to", "be in" or "be at" before a place, or before London, make the time a deadline to arrive by: "get to
 *     London at 9am from Aylesbury" was a guess, answered with the 09:18, the first to leave Aylesbury after 09:00;
 *   - "after", "from" or "leaving" before the time make it the time the train leaves, as the box always read it. Any
 *     other time — "Aylesbury 17:15", "Aylesbury at 17:15" — is read the same way as a GUESS (`cue: 'guess'`), and the
 *     answer says what it took the question to mean (trains-render-journey.js → `renderJourney`), so a wrong reading shows.
 * "From" straight before the TIME is still a time ("Chalfont and Latimer, from 0800"): only opening a place is it where
 * the train comes from.
 *
 * ── AND THE WAYS A QUESTION IS PUT (owner, 30 Nov 2026) ──────────────────────────────────────────
 *
 *   - "for 17:15", "arr 17:15" and "17:15 latest" are there by 17:15 (`WORDS`: `due`, `arrive`, `latest`);
 *   - a dash between two places is "to": "Aylesbury - Marylebone" comes back, "Marylebone - Aylesbury" goes out. A dash
 *     inside a name ("Harrow-on-the-Hill") or beside a time is not one;
 *   - "last train to Aylesbury" is the day's last train (`last`); "last" without "train" is not read;
 *   - the words a question is put in — "need to be in", "customer wants to get to", "heading to", "return from" — are
 *     joiners, and "get to … before" is arriving by, as it always was;
 *   - a time in words ("half five"), a 12-hour time (`readTime`) and a day (`dayDate`), each above.
 * @param {string} text
 * @param {Date|null} [now]  the clock, London's: a 12-hour time is read as the next to come from it (`readTime`); without
 *   one it is read exactly, as "5.15" is 05:15
 * @returns {Question}
 */
export function parseQuestion(text, now = null) {
    // "No later than" is "by", said at length, and "at the latest" is "latest": one word each, so none is left in the place.
    const spoken = spokenTime(String(text ?? '').replace(/\bnot? later than\b/gi, ' by ').replace(/\bat the latest\b/gi, ' latest '));
    // Brackets, quotes and a question's end are not part of a word or a time: "(after 17:15)", "17:15?", "17:15." read as 17:15.
    let tokens = spoken.text.replace(/(\p{L})(?=\d)/gu, '$1 ').trim().split(/[\s,;]+/)
        .map(t => t.replace(/^[(["“]+/, '').replace(/[)\]?!"”]+$/, '').replace(/(\d)\.$/, '$1')).filter(Boolean);
    const lc = (/** @type {string|undefined} */ t) => (t ?? '').toLowerCase();
    /** Whether token `i` is part of a time (`timeAt`, below). @param {number} i */
    const isTime = (i) => /\d/.test(tokens[i] ?? '') || !!namedTime(tokens[i] ?? '') || (HALF_DAY.test(tokens[i] ?? '') && /\d/.test(tokens[i - 1] ?? ''));
    // "Last train": the day's last, and "train" stays a joiner. "Last" alone is not read.
    const lastAt = tokens.findIndex((t, i) => /^(?:last|latest)$/i.test(t) && /^trains?$/i.test(tokens[i + 1] ?? ''));
    if (lastAt >= 0) tokens.splice(lastAt, 1);
    const lastTrain = lastAt >= 0;
    // A day named, with an "on", "this" or "next" before it, taken out of the place and kept (`dayDate`).
    const dayAt = tokens.findIndex(t => NAMED_DAYS[lc(t)]);
    const day = dayAt < 0 ? '' : NAMED_DAYS[lc(tokens[dayAt])];
    const dayFrom = dayAt > 0 && /^(?:on|this|next)$/i.test(tokens[dayAt - 1]) ? dayAt - 1 : dayAt;
    const dayText = dayAt < 0 ? '' : tokens.splice(dayFrom, dayAt - dayFrom + 1).join(' ');
    // A dash between two places is "to"; one joining a name to London ("Aylesbury-Marylebone") is split there.
    const word = (/** @type {string|undefined} */ t) => !!t && !WORDS.has(lc(t)) && !/\d/.test(t) && !namedTime(t);
    // A dash on one side only, "Banbury -Marylebone", is the same dash.
    tokens = tokens.flatMap((t, i) => /^[-–—]+$/.test(t) && word(tokens[i - 1]) && word(tokens[i + 1]) ? ['to']
        : (/^([^-–—]*)[-–—]+([^-–—]*)$/.exec(t) ?? []).slice(1).some(p => LONDON.has(lc(p))) ? t.split(/[-–—]+/).flatMap((p, k) => k ? ['to', p] : [p]).filter(Boolean)
        : [t]);
    // The London end named: which way it says the train goes; then taken out, so the place is the other station.
    let london = /** @type {'to'|'from'|null} */ (null);
    let arriveLondon = false;   // "arriving Marylebone", "get to London": the time is when the train gets there
    let leaveLondon = false;    // "leaving Marylebone": with a deadline word alone, the time is when the train leaves
    const at = tokens.findIndex(t => LONDON.has(lc(t)));
    if (at >= 0) {
        const end = lc(tokens[at]) === 'london' && lc(tokens[at + 1]) === 'marylebone' ? at + 2 : at + 1;
        const before = lc(tokens[at - 1]);
        const gets = getsTo(lc(tokens[at - 2]), before);   // "get to London", "be in London", "be at Marylebone"
        // The first word after the London end that is not its time: "Marylebone 17:15 to Aylesbury", "Marylebone, after 17:15,
        // to Aylesbury" — the train goes OUT; "London Marylebone from Banbury" — it comes IN. A cue word with a time after it
        // is the time's ("Marylebone from 17:15 to Aylesbury" is a time, then where the train goes).
        let k = end;
        while (k < tokens.length && (isTime(k) || ((timeWord(lc(tokens[k])) || lc(tokens[k]) === 'at') && isTime(k + 1)))) k++;
        const after = lc(tokens[k]);
        /** @type {['to'|'from', number]|null} */
        const span = is(before, 'into') || gets ? ['to', at - 1] : is(before, 'origin') ? ['from', at - 1]
            : after === 'to' ? ['from', at] : is(after, 'origin') ? ['to', at] : null;
        const rest = span ? [...tokens.slice(0, span[1]), ...tokens.slice(end)] : tokens;
        // Only while another station is left: "Marylebone" alone, or "to Marylebone 17:15", stays the place, and the box
        // says it is where every train here starts or ends (trains-render-journey.js → `renderNoStation`).
        if (span && rest.some(t => !WORDS.has(lc(t)) && !/\d/.test(t) && !namedTime(t))) {
            london = span[0];
            arriveLondon = span[0] === 'to' && (is(before, 'arrive') || is(before, 'limit') || gets);
            leaveLondon = span[0] === 'from' && is(before, 'leave');
            tokens = rest;
        }
    }
    // An hour and its minutes parted by a space, "5 10", are "5:10" — a 12-hour time like any other (`readTime`).
    const pair = tokens.findIndex((t, i) => /^\d{1,2}$/.test(t) && /^\d\d$/.test(tokens[i + 1] ?? ''));
    if (pair >= 0 && Number(tokens[pair]) <= 23 && Number(tokens[pair + 1]) <= 59) tokens.splice(pair, 2, `${tokens[pair]}:${tokens[pair + 1]}`);
    const timeAt = tokens.map((_, i) => isTime(i));
    const timeFigures = tokens.filter((_, i) => timeAt[i]);
    // A time is one run of tokens: figures parted by other words ("10 something 5") are no time, never joined into one.
    const parted = timeAt.slice(timeAt.indexOf(true), timeAt.lastIndexOf(true) + 1).includes(false);
    // A time said in words is said back as typed: "half five", not the "5:30" it was read as.
    const timeText = timeFigures.map(t => spoken.said && t === spoken.as ? spoken.said : t).join(' ');
    const firstTime = timeAt.indexOf(true), lastTime = timeAt.lastIndexOf(true);
    /** One side of the time: its joining words off each end, kept — `lead` before the place, `tail` after it. */
    const trim = (/** @type {string[]} */ words) => {
        let a = 0, b = words.length;
        while (a < b && WORDS.has(lc(words[a]))) a++;
        while (b > a && WORDS.has(lc(words[b - 1]))) b--;
        return { lead: words.slice(0, a).map(lc), place: words.slice(a, b), tail: words.slice(b).map(lc) };
    };
    const sides = (firstTime === -1 ? [tokens] : [tokens.slice(0, firstTime), tokens.slice(lastTime + 1)]).map(trim);
    const place = sides.filter(s => s.place.length).map(s => s.place.join(' ')).join(' ');
    // A named time stands alone, or after a 12 that says the same ("12 noon"); with any other figure it is no time.
    const named = tokens.map(namedTime).find(Boolean);
    const figures = tokens.filter((t, i) => timeAt[i] && !namedTime(t)).join(' ');
    const exact = parted ? null : named ? (!figures || /^12(?:[:.]?00)?$/.test(figures) ? named : null) : timeText ? parseTypedTime(timeFigures.join(' ')) : null;
    // On a 12-hour clock with no a.m. or p.m.: "5.15", "half five" — read as the next to come, for a journey (`readTime`).
    const bare = figures.replace(/\s+/g, '');
    const twelve = named || !exact || /[ap]/i.test(bare) ? '' : spoken.said ? 'words' : /^(?:[1-9]|1[0-2])[:.]\d\d$/.test(bare) ? 'figures' : '';
    const read = exact && place ? readTime(exact, twelve, day, now) : { time: exact, clock: false, said: false };
    const time = read.time;
    // Which way: a place opened by "from" is where the train comes from, as is one with "to Marylebone" after it.
    const lead = sides.find(s => s.place.length)?.lead ?? [];
    const dir = london === 'to' || (london !== 'from' && lead.some(w => is(w, 'origin'))) ? 'in' : 'out';
    // What the time is: the cue word nearest before it decides; then "for" straight before it; then "onwards" or "latest"
    // after it; then "arrive" before the place.
    /** @type {Question['cue']} */
    let cue = '';
    /** @type {Question['either']} */
    let either = '';
    if (timeText) {
        const near = sides[0].place.length ? sides[0].tail : sides[0].lead;   // the words between the place and the time
        let k = near.length - 1;
        while (k >= 0 && !timeWord(near[k])) k--;
        const said = near[k];
        const next = sides[1]?.lead ?? [];
        // An arrival said elsewhere in the question: "arrive Aylesbury", "arriving Marylebone", "get to London", "be in Aylesbury".
        const arrives = arriveLondon || lead.some(w => is(w, 'arrive')) || saysGetTo(lead) || saysGetTo(near);
        if (said && is(said, 'limit')) {
            // A deadline word says the time is a limit, not which kind: the nearest word before it that says decides —
            // "departing before 17:15", "arriving before 17:15" — then the rest of the question; else it is arriving by.
            let w = k - 1;
            while (w >= 0 && !is(near[w], 'leave') && !is(near[w], 'arrive')) w--;
            const how = near[w];
            cue = how ? (is(how, 'leave') ? 'leaveBy' : 'by')
                : arrives ? 'by'
                : leaveLondon || lead.some(x => is(x, 'leave')) ? 'leaveBy'
                : 'by';
            // "Before", "until" or "till" with nothing to say which: read as arriving by, and the answer offers leaving by.
            if (cue === 'by' && !how && !arrives && EITHER.has(said)) either = /** @type {Question['either']} */ (said);
        } else {
            cue = said ? (is(said, 'arrive') ? 'by' : 'after')
                : is(near[near.length - 1] ?? '', 'due') ? 'by'
                : is(next[0] ?? '', 'onwards') ? 'after'
                : next.some(w => is(w, 'latest')) ? 'by'
                : arrives ? 'by'
                // "17:15 to Gerrards Cross", "the 17:15 to…": a train named by the time it leaves.
                : !sides[0].place.length && next[0] === 'to' ? 'after'
                : 'guess';
        }
    }
    const last = lastTrain && cue !== 'by' && cue !== 'leaveBy';
    return { place, timeText, time, dir, cue, either, last, day, dayText, readAs: read.said ? timeText : '', clock: read.clock };
}

/**
 * The question written back the way the box reads it best, for a station chip ("Or did you mean") to put in the box:
 * the station, which way, and the time with its cue — so choosing a station keeps the question, not only the time.
 * @param {string} name  the station's name
 * @param {Pick<Question, 'dir'|'cue'|'timeText'> & Partial<Pick<Question, 'either'|'last'|'dayText'>>} q
 * @returns {string}
 */
export function questionText(name, q) {
    const where = q.last ? `last train ${q.dir === 'in' ? 'from' : 'to'} ${name}` : q.dir === 'in' ? `from ${name}` : name;
    // A bare "before 17:15" stays bare, so the answer still offers both readings (`either`).
    const how = q.either || (q.cue === 'by' ? 'arriving by' : q.cue === 'leaveBy' ? 'leaving by' : 'after');
    const day = q.dayText ? `, ${q.dayText}` : '';
    return q.timeText ? `${where}, ${how} ${q.timeText}${day}` : `${where}${day}`;
}

/** A name as words to compare whole: lower case, "&" as "and", no apostrophes, full stops or hyphens. @param {string} s */
const nameWords = (s) => s.toLowerCase().replace(/&/g, ' and ').replace(/['’.]/g, '').split(/[\s-]+/).filter(Boolean).join(' ');

/**
 * The station a place names, by the Stations tab's search (`matchStations`): its first match, which is what
 * Enter opens there, and the other matches, for "or did you mean".
 *
 * A STATION'S FULL NAME, THEN WORDS THE BOX DOES NOT READ — "Aylesbury tomorrow", "Aylesbury, after 17:15 via
 * Amersham" — is that station, and the words after it are `unused`, so the answer can say it has not used them
 * (trains-render-journey.js → `renderJourney`). Only a name typed in FULL, or a code: "west ruislop" is not taken for
 * whichever West the search ranks first.
 *
 * A TOWN WITH TWO STATIONS IS ASKED, NEVER CHOSEN (owner, 1 December 2026): "bicester" is no station, but Bicester North
 * and Bicester Village (`townStations`), offered as `which` for the colleague to choose. Ranked equal, the search chose by
 * how busy each is, and the busiest turned with the timetable.
 *
 * When nothing matches, the CLOSEST: the matches of the longest beginning of what was typed, three letters or
 * more, that finds any — "aylsbury" finds nothing, "ayl" finds both Aylesburys — so a slip in the middle of a
 * word still offers the station. Never Marylebone, which the search leaves out: every train here leaves from it.
 * @param {string} place
 * @param {Readonly<Record<string, string>>} stations
 * @param {readonly string[]} [prefer]  station codes, busiest first (the page passes the running timetable's: `searchOrder`)
 * @returns {{ crs: string|null, others: string[], closest: string[], which?: string[], unused?: string }}  which — the
 *   stations a town's name names, to choose from; unused — the words after a station's (or town's) full name
 */
export function findStation(place, stations, prefer = []) {
    const town = townStations(stations, place);
    if (town.length) return { crs: null, others: [], closest: [], which: town };
    const found = matchStations(stations, place, 4, prefer);
    if (found.length) return { crs: found[0], others: found.slice(1), closest: [] };
    const typed = place.trim().split(/\s+/);
    for (let n = typed.length - 1; n >= 1; n--) {
        const name = typed.slice(0, n).join(' ');
        const which = townStations(stations, name);
        if (which.length) return { crs: null, others: [], closest: [], which, unused: typed.slice(n).join(' ') };
        const near = matchStations(stations, name, 4, prefer);
        const crs = near.find(c => nameWords(stations[c] ?? '') === nameWords(name) || c.toLowerCase() === name.toLowerCase());
        if (crs) return { crs, others: near.filter(c => c !== crs), closest: [], unused: typed.slice(n).join(' ') };
    }
    const q = place.trim();
    for (let n = q.length - 1; n >= 3; n--) {   // three letters at least: "no" of "noon" is the start of every North
        const near = matchStations(stations, q.slice(0, n), 4, prefer);
        if (near.length) return { crs: null, others: [], closest: near };
    }
    return { crs: null, others: [], closest: [] };
}

/** The kind of day a date is, as the day tabs name it. @param {Date} date @returns {DayKind} */
export const dayKindOf = (date) => { const dow = date.getDay(); return dow === 6 ? 'SO' : dow === 0 ? 'SU' : 'SX'; };

/**
 * The kind of day a question is about: the day it names (`dayDate`), else the day tab chosen. "Today" and "tonight" are
 * the railway day's kind whatever tab is pressed: with the Saturdays tab pressed, "Aylesbury today" on a Tuesday was
 * answered from Saturday's trains. A time alone ("Sunday 9am") is asked of this kind too.
 * @param {string} day  `Question.day`
 * @param {Date} now
 * @param {DayKind} chosen  the day tab
 * @returns {DayKind}
 */
export function dayKindAsked(day, now, chosen) {
    const named = dayDate(day, now);
    return named ? dayKindOf(named) : day === 'today' || day === 'tonight' ? dayKindOf(railwayToday(now)) : chosen;
}

/** A date as 'YYYY-MM-DD', on the local calendar — what `dateWords` takes. @param {Date} date */
export const isoDate = (date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** The same date `days` later, at midday, so no clock change can move it. @param {Date} date @param {number} days */
export const addDays = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, 12);

/**
 * The date a journey is answered for: `today` (the railway day) when it is the kind of day chosen, else the
 * next date of that kind — the Saturdays tab, on a Friday, asks about tomorrow; on a Sunday, about six days on.
 * @param {Date} today
 * @param {DayKind} kind
 * @returns {Date}
 */
export function journeyDate(today, kind) {
    for (let i = 0; i < 7; i++) {
        const d = addDays(today, i);
        if (dayKindOf(d) === kind) return d;
    }
    return addDays(today, 0);
}

/** A clock time as 'HH:MM'. @param {Date} d */
const clockOf = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/**
 * The date a journey is answered for, from the clock and the time typed (the header's "small hours"). Outside
 * 00:00–03:00, and with no time typed, it is `journeyDate` on the railway day. In the small hours a typed time
 * that has passed on the railway day — every time from 03:00, and a small-hours time before now — means its
 * next time round: the coming calendar day's. The day tab still chooses the kind of day; the tab of the railway
 * day's own kind, which the page opens on, means "the next one" rather than a week on, so "after 08:00" at 01:00
 * on a Saturday is that Saturday morning's trains. The minute now has not passed: a train leaving now still counts.
 *
 * A DEADLINE THAT HAS PASSED IS THE NEXT ONE, AT ANY HOUR (`by`): no train still to leave today can get there — or
 * leave — by a time already gone, so "Aylesbury by 09:00" asked at 17:40 is tomorrow morning's question, and the answer
 * says it moved (trains-render-journey.js → `renderJourney`, `passed`). A time to leave at keeps today's trains, as the box always
 * gave them.
 * @param {Date} now
 * @param {DayKind} kind  the day tab chosen
 * @param {string|null} at  the time typed, 'HH:MM', or null
 * @param {boolean} [by]  `at` is a deadline: when the train must get there, or leave by
 * @returns {Date}
 */
export function journeyDateAt(now, kind, at, by = false) {
    const today = railwayToday(now);
    if (!at || (isoDate(today) === isoDate(now) && !by) || serviceMinutes(at) >= serviceMinutes(clockOf(now))) return journeyDate(today, kind);
    const coming = addDays(today, 1);
    return kind === dayKindOf(today) ? coming : journeyDate(coming, kind);
}

/**
 * A date in the words a member reads against the calendar (the header): 'today', 'tomorrow', or 'tonight' for the
 * railway day still running after midnight — else null, for the caller to name the date. Never from the railway
 * day: at 00:30 on Tuesday 1 December the first train, at 06:35, is today's.
 * @param {Date} date
 * @param {Date} now  the clock, whose calendar date the words count from
 * @returns {'today'|'tomorrow'|'tonight'|null}
 */
export function dayWord(date, now) {
    const at = isoDate(date);
    if (at === isoDate(now)) return 'today';
    if (at === isoDate(addDays(now, 1))) return 'tomorrow';
    return at === isoDate(railwayToday(now)) ? 'tonight' : null;
}

/**
 * The timetable a date runs on, by the page's own switch (`timetablePhase`): today's until the change, the new
 * one from it. Its label names it by its date, which is how a colleague tells a customer which one it is. And
 * `festive`: the date falls in the weeks after the change that Chiltern says it is still changing — the page's
 * own `#trFestive` window, from the same switch — so an answer for one carries that caveat (`renderJourney`).
 * @param {Date} date
 * @param {TimetableDates} dates
 * @returns {{ side: 'now'|'dec', ended: boolean, festive: boolean, label: string }}  ended — both timetables' books have run out
 */
export function timetableOn(date, dates) {
    const p = timetablePhase(date, dates);
    return {
        side: p.started ? 'dec' : 'now',
        ended: p.phase === 'ended',
        festive: p.started && p.festive,
        label: p.started ? `Timetable from ${dateWords(dates.change, 0, { weekday: true })}`
            : `Timetable until ${dateWords(dates.change, -1, { weekday: true })}`,
    };
}

/** A train's route as the station cards read it (the header). @param {TrainRow} row */
const viaOf = (row) => LINES[routeKey(row)]?.via ?? row[2];

/**
 * One train, as the passenger asking makes the journey.
 * @typedef {object} Departure
 * @property {string|null} dep   when it leaves where the passenger gets on, 'HH:MM': London Marylebone going out, the
 *   station asked about coming back — null only coming back, when its stops are not known
 * @property {string} to         where it ends ('MYB' coming back)
 * @property {string} from       where it starts ('MYB' going out)
 * @property {string} via        its Aylesbury route, 'A', 'H' or ''
 * @property {string|null} arrives  when it gets where the passenger is going: the station asked about going out (null
 *   when its stops are not known), London Marylebone coming back
 * @property {ReadonlyArray<Readonly<{ crs: string, time: string }>>} stops  every stop after Marylebone going out, before
 *   it coming back; empty when not known
 */

/**
 * Every train on `date` that calls at `crs`, the way asked, as the passenger makes the journey (`Departure`), in the
 * books' order. Coming back, the station's own time in a train's stops is when it leaves there — "the time … must be on
 * the train coming back" (trains-data.js) — and the row's own time is when it reaches Marylebone.
 * @param {TrainRow[]} rows  the date's kind of day, from the date's timetable: `dep` going out, `arr` coming back
 * @param {string} crs
 * @param {Date} date        for its weekday: a Monday runs Monday's trains
 * @param {'out'|'in'} dir
 * @returns {Departure[]}
 */
export function legs(rows, crs, date, dir) {
    const weekday = dayKindOf(date) === 'SX' ? WEEKDAYS[date.getDay() - 1] : null;
    return rows.filter(r => (!weekday || runsOn(r[3], weekday)) && callsOf(r).includes(crs)).map((r) => {
        const stops = parseStops(r);
        const here = stops.find(s => s.crs === crs)?.time ?? null;
        return dir === 'out' ? { dep: r[0], to: r[1], from: 'MYB', via: viaOf(r), arrives: here, stops }
            : { dep: here, to: 'MYB', from: r[1], via: viaOf(r), arrives: r[0], stops };
    });
}

/** Minutes into the railway day of a time a train is known to have. @param {string|null} t */
const mins = (t) => serviceMinutes(/** @type {string} */ (t));

/**
 * Whether the route is worth saying for `crs`: trains of both Aylesbury routes reach it (the header).
 * @param {TrainRow[]} rows
 * @param {string} crs
 */
export function viaMatters(rows, crs) {
    const vias = new Set(rows.filter(r => callsOf(r).includes(crs)).map(viaOf));
    return vias.has('A') && vias.has('H');
}

/** How many trains an answer lists: the first, then the next alternatives. */
export const JOURNEY_TRAINS = 3;

/**
 * @typedef {object} JourneyDay
 * @property {Date} date
 * @property {{ side: 'now'|'dec', ended: boolean, festive: boolean, label: string }} timetable
 * @property {Departure[]} trains  the first, then up to two more
 * @property {number} total        trains that stop there, the way asked, that whole day
 * @property {boolean} via         whether to say each train's route (`viaMatters`)
 * @property {boolean} beyond      the date is after the last day the timetables cover: no train is offered for it
 * @property {'direction'|'times'|null} missing  why the books cannot answer: no trains the way asked at all
 *   ('direction'), or not the time at this station that the question turns on ('times') — no train is offered then
 * @property {{ minutes: number, until: string }|null} leafFall  coming back on the Amersham line, a date whose trains
 *   may leave up to this many minutes earlier than the new timetable says (trains-data.js → `LEAF_FALL`)
 */

/**
 * "Aylesbury, after 17:15": the first train at or after `at` that stops at `crs` on `date`, then the next ones — leaving
 * Marylebone (`dir: 'out'`), or leaving `crs` for Marylebone (`dir: 'in'`). With `by`, "Aylesbury by 17:15": the trains
 * that GET THERE by `at`, the last to leave first, then the ones before it — the latest a customer can travel and still
 * be there in time.
 *
 * A DEADLINE OFFERS NO TRAIN THAT HAS GONE (`leaving`): at 17:00, "Aylesbury by 17:15" was answered with the 16:11, the
 * 15:57 and the 15:27, all gone and each marked "Scheduled". On today's railway day the page passes the clock as
 * `leaving`, and a deadline's trains are those leaving then or later that still get there in time.
 *
 * With `leaveBy`, "Aylesbury, leaving by 17:15": the trains that LEAVE by `at` — from Marylebone going out, from `crs`
 * coming back — the last first, then the ones before it. "Departing before 17:15" was answered with the 16:11, the last
 * to ARRIVE by 17:15, when the passenger could still catch the 17:11. Still to leave, as `by`.
 *
 * With `last`, "last train to Aylesbury": the day's last trains, the last first, then the ones before it — on today's
 * railway day still to leave (`leaving`), and at or after `at` when one is given.
 *
 * With none left that day, `next` is the first train the day after (with `last`, its last), from that day's own timetable; with none that gets
 * there (or leaves) by the time, the day's first train — or, with `leaving`, the next to leave — which is later (the day
 * after's first, when none is left to leave that day); otherwise null.
 *
 * EVERY TRAIN OFFERED IS ON A DATE THE BOOKS COVER: late on Saturday 15 May 2027, the last day,
 * Sunday's 08:00 to Banbury was offered as "Scheduled" — the question's date was checked, not the train's. A day past
 * the books' end is `beyond`, with no trains, and so is a `next` that falls there.
 *
 * NEVER ANOTHER QUESTION'S ANSWER: a day whose books hold no trains the way asked, or not the times the question turns
 * on, is `missing` and offers no train — never the trains leaving Marylebone in their place.
 * @param {{ crs: string, at: string|null, date: Date,
 *   timetables: Record<'now'|'dec', Record<DayKind, { dep: TrainRow[], arr?: TrainRow[] }>>,
 *   dates: TimetableDates, count?: number, dir?: 'out'|'in', by?: boolean, leaveBy?: boolean, last?: boolean, leaving?: string|null,
 *   leafFall?: { until: string, minutes: number, stations: readonly string[] } }} o
 *   at — 'HH:MM', or null for the whole day · by — `at` is when the train must get there (ignored with no `at`) ·
 *   leaveBy — `at` is when the train must leave by (ignored with no `at`, and with `by`) ·
 *   last — the day's last trains (ignored with a deadline) ·
 *   leaving — 'HH:MM', with a deadline or `last`: the earliest a train may leave, the clock now on today's railway day; null on another day
 * @returns {JourneyDay & { at: string|null, dir: 'out'|'in', by: boolean, leaveBy: boolean, last: boolean, leaving: string|null, next: JourneyDay|null }}
 */
export function journey({ crs, at, date, timetables, dates, count = JOURNEY_TRAINS, dir = 'out', by = false, leaveBy = false, last = false, leaving = null, leafFall }) {
    const deadline = (by || leaveBy) && at ? at : null;
    const leaves = !by && leaveBy;   // the deadline is when the train leaves, not when it gets there
    const latest = last && !deadline;   // the day's last trains: the last first
    const start = (deadline || latest) && leaving ? leaving : '03:00';
    /** @returns {JourneyDay} */
    const on = (/** @type {Date} */ d, /** @type {string} */ from, /** @type {number} */ n, /** @type {string|null} */ until, desc = false) => {
        const timetable = timetableOn(d, dates);
        const rows = timetables[timetable.side][dayKindOf(d)][dir === 'out' ? 'dep' : 'arr'];
        const base = { date: d, timetable, beyond: timetable.ended };
        if (!rows?.length) return { ...base, trains: [], total: 0, via: false, missing: 'direction', leafFall: null };
        const all = legs(rows, crs, d, dir);
        // The time the question turns on, for every train that stops there: when it leaves, coming back; when it gets
        // there, for a deadline to arrive by. One not known, and the answer could be a train this page cannot see.
        const missing = all.some(t => !t.dep || (until && !leaves && !t.arrives)) ? 'times' : null;
        const done = (/** @type {Departure} */ t) => mins(leaves ? t.dep : t.arrives) <= mins(until);   // within the deadline
        const trains = missing || timetable.ended ? []
            : until || desc ? all.filter(t => mins(t.dep) >= serviceMinutes(from) && (!until || done(t))).sort((a, b) => mins(b.dep) - mins(a.dep)).slice(0, n)
            : all.filter(t => mins(t.dep) >= serviceMinutes(from)).sort((a, b) => mins(a.dep) - mins(b.dep)).slice(0, n);
        const leaf = leafFall && dir === 'in' && timetable.side === 'dec' && leafFall.stations.includes(crs)
            && isoDate(d) <= leafFall.until && trains.some(t => t.via !== 'H') ? { minutes: leafFall.minutes, until: leafFall.until } : null;
        return { ...base, trains, total: all.length, via: viaMatters(rows, crs), missing, leafFall: leaf };
    };
    // The last trains leave at or after the time asked and, today, from now: the later of the two.
    const from = deadline ? start : latest && at && serviceMinutes(at) > serviceMinutes(start) ? at : latest ? start : at ?? '03:00';
    const day = on(date, from, count, deadline, latest);
    const later = deadline && day.total ? on(date, start, 1, null) : null;   // a deadline missed: the next train to leave that day
    const next = day.trains.length || day.missing || day.beyond ? null
        : later?.trains.length ? later
        : on(addDays(date, 1), '03:00', 1, null, latest);
    return { ...day, at, dir, by: !!deadline && !leaves, leaveBy: !!deadline && leaves, last: latest, leaving: deadline || latest ? leaving : null, next };
}
